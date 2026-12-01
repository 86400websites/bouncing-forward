import type { CampaignDefinition } from "./campaign";
import { buildIcs, icsFilename, siteOrigin } from "./calendar";
import {
  findSession,
  readCampaignConfig,
  type Env,
  type ResolvedCampaign,
  type ResolvedSession,
} from "./config";
import { COPY } from "./copy";
import type { Clock } from "./timing";

/**
 * GET /conversation/join and GET /conversation/calendar.ics as plain
 * functions of the request and injected settings, so they can be tested
 * without Next.js. The route files only wire process.env, the clock and
 * SITE_URL. Every answer is uncached and noindex.
 *
 * Order: dormant (no start setting) → 404 before any other work; invalid →
 * 503 (the log names settings and rules, never values); unknown or missing
 * `?session=` → 404; then the answer.
 *
 * Join: a 307 to the session's meeting address, taken from validated server
 * config only — nothing in the request can change the destination — before,
 * during and after the start, so late arrivals can still join.
 *
 * Server-side only: never import this module from a client component.
 */

export type PublicRouteDeps = {
  readonly env: Env;
  /** The current time, as a Date or a clock. The join link ignores it. */
  readonly now?: Date | Clock;
  /** Defaults to CAMPAIGN; tests pass an approved fixture. */
  readonly definition?: CampaignDefinition;
};

export type CalendarRouteDeps = PublicRouteDeps & {
  /** Stamps the file (DTSTAMP). */
  readonly now: Date | Clock;
  /** Canonical site origin (SITE_URL) for the stable BF joining link. */
  readonly siteUrl: string;
};

const NO_INDEX = "noindex, nofollow";

function plainText(status: number, message: string): Response {
  return new Response(message, {
    status,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": NO_INDEX,
    },
  });
}

function notFound(): Response {
  return plainText(404, COPY.api.not_found);
}

function notConfigured(): Response {
  return plainText(503, `${COPY.unavailable.heading} ${COPY.unavailable.body}`);
}

type Lookup =
  | { readonly ok: false; readonly response: Response }
  | {
      readonly ok: true;
      readonly campaign: ResolvedCampaign;
      readonly session: ResolvedSession;
    };

function lookupSession(
  request: Request,
  deps: PublicRouteDeps,
  route: string,
): Lookup {
  const config = readCampaignConfig(deps.env, deps.definition);
  if (config.kind === "dormant") return { ok: false, response: notFound() };
  if (config.kind === "invalid") {
    console.error(`[${route}] not configured:`, config.problems.join("; "));
    return { ok: false, response: notConfigured() };
  }
  const sessionId = new URL(request.url).searchParams.get("session");
  const session = findSession(config.campaign, sessionId);
  if (!session) return { ok: false, response: notFound() };
  return { ok: true, campaign: config.campaign, session };
}

/**
 * Any method other than GET or HEAD on a public campaign route: 404 while
 * the campaign is dormant (every new route answers 404 while switched off,
 * whatever the method), otherwise 405 with `Allow: GET, HEAD`. Without
 * these exports, Next.js would answer OPTIONS with 204 and other methods
 * with a bare 405 while switched off. (The 404 bodies differ from the
 * site's HTML not-found page — a route handler cannot render it — so the
 * routes answer 404 but are not indistinguishable from unknown paths.)
 */
export function handlePublicOtherMethod(deps: PublicRouteDeps): Response {
  const config = readCampaignConfig(deps.env, deps.definition);
  if (config.kind === "dormant") return notFound();
  return new Response(COPY.api.method_not_allowed, {
    status: 405,
    headers: {
      Allow: "GET, HEAD",
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": NO_INDEX,
    },
  });
}

/** How long after a session's planned end the join link still opens the meeting. */
export const JOIN_GRACE_MS = 2 * 60 * 60 * 1000;

/** The replay page, where the join link leads once a session is long over. */
export const REPLAY_PATH = "/conversation/replay";

/**
 * GET /conversation/join — the stable joining link in every email and
 * calendar: the session's meeting address before, during and up to two
 * hours after the session (late arrivals, overruns); after that the replay
 * page, so the meeting address (which may carry a passcode) is not handed
 * out for the weeks the campaign stays on for the replay and the offer.
 */
export function handleJoin(request: Request, deps: PublicRouteDeps): Response {
  const lookup = lookupSession(request, deps, "conversation/join");
  if (!lookup.ok) return lookup.response;
  const now =
    deps.now === undefined
      ? new Date()
      : typeof deps.now === "function"
        ? deps.now()
        : deps.now;
  const over = now.getTime() >= lookup.session.endsAt.getTime() + JOIN_GRACE_MS;
  return new Response(null, {
    status: 307,
    headers: {
      Location: over ? REPLAY_PATH : lookup.session.meetingUrl,
      "Cache-Control": "no-store, max-age=0",
      "X-Robots-Tag": NO_INDEX,
      "Referrer-Policy": "no-referrer",
    },
  });
}

/** GET /conversation/calendar.ics — the session's calendar file. */
export function handleCalendar(
  request: Request,
  deps: CalendarRouteDeps,
): Response {
  const lookup = lookupSession(request, deps, "conversation/calendar");
  if (!lookup.ok) return lookup.response;
  if (!siteOrigin(deps.siteUrl)) {
    console.error(
      "[conversation/calendar] not configured: SITE_URL is not an http(s) origin",
    );
    return notConfigured();
  }
  const { campaign, session } = lookup;
  const now = typeof deps.now === "function" ? deps.now() : deps.now;
  const body = buildIcs({ campaign, session, siteUrl: deps.siteUrl, now });
  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="${icsFilename(campaign, session)}"`,
      "Cache-Control": "no-store",
      "X-Robots-Tag": NO_INDEX,
    },
  });
}
