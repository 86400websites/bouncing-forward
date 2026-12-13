import {
  CAMPAIGN,
  RETIRED_TAGS,
  SETTINGS,
  type CampaignDefinition,
  type CampaignSession,
} from "./campaign";
import { zonedParts } from "./timing";

/**
 * Reads and validates the campaign's deployment settings on every request
 * (no build-time snapshot), so a deployment with none of the new settings
 * still builds and serves every existing page.
 *
 * - The first session's start setting missing or empty → "dormant": every
 *   new route answers 404 before doing any work.
 * - Present but anything wrong → "invalid": fail closed. Problems name the
 *   setting and the rule only — never a value.
 *
 * Server-side only: the result holds the meeting address. Pass only
 * derived, public values (BF links, labels, times) to client components.
 */

export type Env = Readonly<Record<string, string | undefined>>;

export type ResolvedSession = {
  readonly id: string;
  readonly seatTag: string;
  readonly startsAt: Date;
  readonly endsAt: Date;
  /** Validated https meeting address — server-only, used by the join redirect. */
  readonly meetingUrl: string;
};

export type ResolvedOffer = {
  readonly endsAt: Date;
  readonly code: string | null;
};

export type ResolvedCampaign = {
  readonly definition: CampaignDefinition;
  /** In start order. */
  readonly sessions: readonly ResolvedSession[];
  /** Last session start: the landing page closes here. */
  readonly closesAt: Date;
  readonly replayUrl: string | null;
  readonly offer: ResolvedOffer | null;
};

export type CampaignConfig =
  | { readonly kind: "dormant" }
  | { readonly kind: "invalid"; readonly problems: readonly string[] }
  | { readonly kind: "ready"; readonly campaign: ResolvedCampaign };

const ISO_WITH_OFFSET =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|([+-])(\d{2}):(\d{2}))$/;

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Strict ISO 8601 date-time with an explicit offset ("Z" or ±HH:MM), e.g.
 * 2027-01-27T19:00:00+02:00. Rejects impossible calendar dates instead of
 * rolling them over, and offsets beyond ±14:00.
 */
export function parseOffsetDateTime(value: string | undefined): Date | null {
  if (typeof value !== "string") return null;
  const match = ISO_WITH_OFFSET.exec(value.trim());
  if (!match) return null;
  const [, y, mo, d, h, mi, s, ms, zone, sign, oh, om] = match;
  const year = Number(y);
  const month = Number(mo);
  const day = Number(d);
  const hour = Number(h);
  const minute = Number(mi);
  const second = s === undefined ? 0 : Number(s);
  const millis = ms === undefined ? 0 : Number(ms.padEnd(3, "0"));
  if (month < 1 || month > 12) return null;
  if (day < 1 || day > daysInMonth(year, month)) return null;
  if (hour > 23 || minute > 59 || second > 59) return null;
  let offsetMinutes = 0;
  if (zone !== "Z") {
    const offH = Number(oh);
    const offM = Number(om);
    if (offM > 59 || offH * 60 + offM > 14 * 60) return null;
    offsetMinutes = (sign === "-" ? -1 : 1) * (offH * 60 + offM);
  }
  const utc =
    Date.UTC(year, month - 1, day, hour, minute, second, millis) -
    offsetMinutes * 60_000;
  return Number.isFinite(utc) ? new Date(utc) : null;
}

/**
 * An https address on an allowed host (or one of its subdomains), on the
 * default port, with no user info and no whitespace. Returns the normalised
 * address, or null.
 */
export function parseAllowedHttpsUrl(
  value: string | undefined,
  hosts: readonly string[],
): string | null {
  if (typeof value !== "string") return null;
  const raw = value.trim();
  if (!raw || raw.length > 2048 || /\s/.test(raw)) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  if (url.port !== "" && url.port !== "443") return null;
  const host = url.hostname.toLowerCase();
  const allowed = hosts.some((h) => host === h || host.endsWith(`.${h}`));
  return allowed ? url.toString() : null;
}

/** The promo code's longest form (the manager's form shows it too). */
export const OFFER_CODE_MAX = 50;
/**
 * A promo code as Stripe takes it (W4): letters, digits and dashes, with at
 * least one letter or digit, such as BF-Webinar. Stripe's own rule for a
 * promotion code: "Valid characters are lower case letters (a-z), upper case
 * letters (A-Z), digits (0-9), and dashes (-)." Stripe takes up to 500
 * characters; the shorter limit here only keeps the code readable on the
 * replay page and in the emails
 * (https://docs.stripe.com/api/promotion_codes/create, read 12 Dec 2026).
 */
export const OFFER_CODE_PATTERN = /^(?=.*[A-Za-z0-9])[A-Za-z0-9-]{1,50}$/;
const SESSION_ID_PATTERN = /^[a-z0-9]{1,16}$/;
const TAG_PATTERN = /^[a-z0-9][a-z0-9-]{0,99}$/;

/** A shared Zoom joining link: /j/<id> (meetings) or /w/<id> (webinars). */
const JOIN_PATH = /^\/[jw]\/\d+\/?$/;
/** Zoom's registration page for a meeting or a webinar. */
const REGISTRATION_PATH =
  /^\/(?:meeting|webinar)\/register\/[A-Za-z0-9_-]+\/?$/;

/**
 * Why a meeting address does not suit the meeting mode, or null when it
 * does. A personal joining link (its `tk` token identifies one registrant)
 * is never acceptable: /conversation/join hands the address to everyone.
 */
export function meetingUrlProblem(
  meetingUrl: string,
  mode: CampaignDefinition["meetingMode"],
): string | null {
  const url = new URL(meetingUrl);
  if (url.searchParams.has("tk")) {
    return "is a personal joining link (it carries a tk token)";
  }
  if (mode === "join" && !JOIN_PATH.test(url.pathname)) {
    return "must be a shared Zoom joining link (/j/… or /w/…) in join mode";
  }
  if (mode === "registration" && !REGISTRATION_PATH.test(url.pathname)) {
    return "must be a Zoom registration link (/meeting/register/… or /webinar/register/…) in registration mode";
  }
  return null;
}

/** A session's local start time in event.ts: HHMM, 0000–2359. */
const LOCAL_TIME_PATTERN = /^([01]\d|2[0-3])([0-5]\d)$/;
/** The documented event ID form, `webinar-YYYY-MM-DD` (the first date). */
const EVENT_DATE_PATTERN = /^webinar-(\d{4})-(\d{2})-(\d{2})$/;

/**
 * A start setting must show its session's own local time from event.ts in
 * the campaign's zone, and the first session must fall on the date in the
 * event ID. So a wrong hour, a wrong offset (say +05:30 for +02:00) or a
 * wrong day typed into Vercel is refused instead of going live. The message
 * quotes event.ts's own facts, never the setting's value.
 */
function wallClockProblem(
  startsAt: Date,
  session: CampaignSession,
  definition: CampaignDefinition,
  isFirst: boolean,
): string | null {
  const local = zonedParts(startsAt, definition.timeZone);
  const time = LOCAL_TIME_PATTERN.exec(session.localTime);
  if (
    time &&
    (local.hour !== Number(time[1]) || local.minute !== Number(time[2]))
  ) {
    return `must start at ${time[1]}:${time[2]} ${definition.timeZoneLabel}, the session time in event.ts`;
  }
  const date = isFirst ? EVENT_DATE_PATTERN.exec(definition.id) : null;
  if (
    date &&
    (local.year !== Number(date[1]) ||
      local.month !== Number(date[2]) ||
      local.day !== Number(date[3]))
  ) {
    return `must start on ${date[1]}-${date[2]}-${date[3]} (${definition.timeZoneLabel}), the date in the event ID`;
  }
  return null;
}

function definitionProblems(definition: CampaignDefinition): string[] {
  const problems: string[] = [];
  if (!definition.approved) {
    problems.push("campaign definition: event facts are pending approval");
  }
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: definition.timeZone });
  } catch {
    problems.push("campaign definition: unknown time zone");
  }
  const d = definition.durationMinutes;
  if (!Number.isInteger(d) || d < 15 || d > 480 || d % 5 !== 0) {
    problems.push("campaign definition: duration must be 15–480 minutes");
  }
  if (definition.sessions.length === 0) {
    problems.push("campaign definition: no sessions");
  }
  const ids = definition.sessions.map((s) => s.id);
  if (
    new Set(ids).size !== ids.length ||
    !ids.every((id) => SESSION_ID_PATTERN.test(id))
  ) {
    problems.push("campaign definition: session ids must be unique a-z0-9");
  }
  if (!definition.sessions.every((s) => LOCAL_TIME_PATTERN.test(s.localTime))) {
    problems.push(
      "campaign definition: session times must be HHMM (0000–2359)",
    );
  }
  const tags = [
    ...definition.sessions.map((s) => s.seatTag),
    definition.noOfferTag,
  ];
  const everyTag = [...tags, definition.exclusionTag, ...definition.buyerTags];
  if (
    new Set(everyTag).size !== everyTag.length ||
    !everyTag.every((t) => TAG_PATTERN.test(t)) ||
    tags.some((t) => RETIRED_TAGS.includes(t))
  ) {
    problems.push(
      "campaign definition: tags must be unique, lower-case and never retired",
    );
  }
  return problems;
}

export function readCampaignConfig(
  env: Env = process.env,
  definition: CampaignDefinition = CAMPAIGN,
): CampaignConfig {
  const first = definition.sessions[0];
  if (!first || !(env[first.startsAtSetting] ?? "").trim()) {
    return { kind: "dormant" };
  }

  const problems = definitionProblems(definition);
  const durationMs = definition.durationMinutes * 60_000;
  const sessions: ResolvedSession[] = [];

  for (const session of definition.sessions) {
    const startsAt = parseOffsetDateTime(env[session.startsAtSetting]);
    if (!startsAt) {
      problems.push(
        `${session.startsAtSetting}: missing or not an ISO 8601 date-time with an offset`,
      );
    } else if (startsAt.getTime() % (15 * 60_000) !== 0) {
      problems.push(`${session.startsAtSetting}: must fall on a quarter hour`);
    }
    if (startsAt) {
      const clock = wallClockProblem(
        startsAt,
        session,
        definition,
        session === first,
      );
      if (clock) problems.push(`${session.startsAtSetting}: ${clock}`);
    }
    const meetingUrl = parseAllowedHttpsUrl(
      env[session.meetingUrlSetting],
      definition.meetingHosts,
    );
    if (!meetingUrl) {
      problems.push(
        `${session.meetingUrlSetting}: missing or not an https address on an allowed meeting host`,
      );
    } else {
      const unsuitable = meetingUrlProblem(meetingUrl, definition.meetingMode);
      if (unsuitable)
        problems.push(`${session.meetingUrlSetting}: ${unsuitable}`);
    }
    if (startsAt && meetingUrl) {
      sessions.push({
        id: session.id,
        seatTag: session.seatTag,
        startsAt,
        endsAt: new Date(startsAt.getTime() + durationMs),
        meetingUrl,
      });
    }
  }

  for (let i = 1; i < sessions.length; i++) {
    if (sessions[i].startsAt.getTime() <= sessions[i - 1].startsAt.getTime()) {
      problems.push("sessions: each session must start after the previous one");
      break;
    }
  }

  const replayRaw = (env[SETTINGS.replayUrl] ?? "").trim();
  const replayUrl = replayRaw
    ? parseAllowedHttpsUrl(replayRaw, definition.replayHosts)
    : null;
  if (replayRaw && !replayUrl) {
    problems.push(
      `${SETTINGS.replayUrl}: not an https address on an allowed replay host`,
    );
  }

  const offerEndsRaw = (env[SETTINGS.offerEndsAt] ?? "").trim();
  const offerCodeRaw = (env[SETTINGS.offerCode] ?? "").trim();
  let offer: ResolvedOffer | null = null;
  if (offerEndsRaw) {
    const endsAt = parseOffsetDateTime(offerEndsRaw);
    const lastEnd = sessions.at(-1)?.endsAt;
    if (!endsAt) {
      problems.push(
        `${SETTINGS.offerEndsAt}: not an ISO 8601 date-time with an offset`,
      );
    } else if (lastEnd && endsAt.getTime() <= lastEnd.getTime()) {
      problems.push(
        `${SETTINGS.offerEndsAt}: must be after the last session ends`,
      );
    }
    if (offerCodeRaw && !OFFER_CODE_PATTERN.test(offerCodeRaw)) {
      problems.push(
        `${SETTINGS.offerCode}: must be letters, digits or dashes, at most ${OFFER_CODE_MAX}`,
      );
    }
    if (endsAt) offer = { endsAt, code: offerCodeRaw || null };
  } else if (offerCodeRaw) {
    problems.push(`${SETTINGS.offerCode}: set without ${SETTINGS.offerEndsAt}`);
  }

  if (problems.length > 0 || sessions.length !== definition.sessions.length) {
    return { kind: "invalid", problems };
  }

  return {
    kind: "ready",
    campaign: {
      definition,
      sessions,
      closesAt: sessions[sessions.length - 1].startsAt,
      replayUrl,
      offer,
    },
  };
}

/** Session for a `?session=` value; with one session, absent means that one. */
export function findSession(
  campaign: ResolvedCampaign,
  sessionId: string | null | undefined,
): ResolvedSession | null {
  if (sessionId === null || sessionId === undefined || sessionId === "") {
    return campaign.sessions.length === 1 ? campaign.sessions[0] : null;
  }
  return campaign.sessions.find((s) => s.id === sessionId) ?? null;
}
