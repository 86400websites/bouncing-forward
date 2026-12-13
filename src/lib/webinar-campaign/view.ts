import type { Metadata } from "next";
import type { MeetingMode } from "./campaign";
import { googleCalendarUrl, icsPath, joinPath, siteOrigin } from "./calendar";
import type {
  CampaignConfig,
  ResolvedCampaign,
  ResolvedSession,
} from "./config";
import { COPY, fill } from "./copy";
import { EVENT, type WebinarEvent } from "./event";
import { REPLAY_PATH } from "./public-routes";
import {
  formatLocalDate,
  formatLocalTime,
  isRegistrationOpen,
  isSessionOpen,
  offerState,
  replayState,
  sessionBinding,
} from "./timing";

/**
 * W1 webinar campaign — what the /conversation pages show, worked out on
 * the server from the campaign config, the event's words (event.ts) and
 * the current time (A3: on every request, so the page changes state at the
 * exact second with no rebuild).
 *
 * Every value in a view is safe to send to the browser: words, labels, BF
 * paths, the Google Calendar link (which carries the stable BF joining
 * link) and, on the replay page, the replay address. The meeting address
 * never appears: views are built field by field and never copy a
 * ResolvedSession, whose meetingUrl only the join redirect may read.
 *
 * Pure: the caller passes the config, the current time, the site URL and
 * (in tests) the event. Server-side only; client components import its
 * types, never its values.
 */

export { REPLAY_PATH };

/** Element id of the seat form; every "save my seat" button jumps here. */
export const SEAT_FORM_ID = "save-your-seat";

export type SessionView = {
  readonly id: string;
  /** "Friday 4 December 2026 · 19:00 SAST" (seat.sessionOption). */
  readonly label: string;
  /** "Friday 4 December 2026", for "See you on {date}." */
  readonly date: string;
  /** A seat can still be saved: true until the exact start. */
  readonly open: boolean;
  /** The stable BF joining link — never the meeting address. */
  readonly joinPath: string;
  readonly icsPath: string;
  /** Google Calendar "add event" link; null when the site URL is unusable. */
  readonly googleCalendarUrl: string | null;
  /**
   * The webinar this form shows (timing.ts sessionBinding), sent back as
   * `webinar` so the sign-up refuses a page left open while it changed.
   */
  readonly binding: string;
};

/** The headline block; the eyebrow, subheadline and host line may be "". */
export type HeroView = {
  readonly eyebrow: string;
  readonly headline: string;
  readonly subheadline: string;
  readonly hostLine: string;
  /** One line per session, in start order: "{date} · {time} {zone}". */
  readonly sessionLines: readonly string[];
  /** "60 minutes · Live on Zoom · Free". */
  readonly facts: string;
};

export type ListView = {
  readonly heading: string;
  readonly items: readonly string[];
};

export type SeatFormView = {
  /** Element id of the form's section (every jump button links here). */
  readonly elementId: string;
  /**
   * W2: the campaign id (already public: the calendar file's name and UID),
   * which names the tab's stored source key (arrival-tab.ts).
   */
  readonly campaignId: string;
  readonly heading: string;
  readonly submit: string;
  /** The sessions still open, in start order; never empty while open. */
  readonly sessions: readonly SessionView[];
  /** Several sessions in the campaign: the visitor picks one. */
  readonly chooseSession: boolean;
  /** "registration": the confirmation names Zoom's registration step. */
  readonly meetingMode: MeetingMode;
};

export type LandingView =
  | { readonly kind: "dormant" }
  | { readonly kind: "unavailable" }
  | {
      readonly kind: "open";
      readonly hero: HeroView;
      /** null: this webinar has no points for it, so the section is left out. */
      readonly get: ListView | null;
      readonly cover: ListView | null;
      /** Either word may be ""; null when both are: the section is left out. */
      readonly closing: {
        readonly heading: string;
        readonly body: string;
      } | null;
      readonly seat: SeatFormView;
    }
  | {
      readonly kind: "closed";
      readonly hero: HeroView;
      /**
       * The joining link of the session that starts last, while that session
       * is running (from the close until its end); null once it has ended,
       * so the page stops saying "we're live" after the event.
       */
      readonly joinPath: string | null;
      /** The replay page once the replay is ready; null while it is pending. */
      readonly replayPath: string | null;
      readonly meetingMode: MeetingMode;
    };

export type OfferView =
  | {
      readonly state: "open";
      readonly heading: string;
      readonly body: string;
      readonly cta: string;
      /** Shown only while the offer is open; null when no code is set. */
      readonly code: string | null;
      /** "Open until {date} at {time} {zone}." in the event's zone. */
      readonly deadline: string;
      readonly href: string;
    }
  | { readonly state: "ended" };

export type ReplayView =
  | { readonly kind: "dormant" }
  | { readonly kind: "unavailable" }
  | {
      readonly kind: "replay";
      readonly eyebrow: string;
      readonly headline: string;
      /** The configured replay address; null while the replay is pending. */
      readonly replayUrl: string | null;
      /** null: no offer block (no offer, or open while the replay is pending). */
      readonly offer: OfferView | null;
    };

function sessionLine(
  template: string,
  campaign: ResolvedCampaign,
  session: ResolvedSession,
): string {
  const { timeZone, timeZoneLabel } = campaign.definition;
  return fill(template, {
    date: formatLocalDate(session.startsAt, timeZone),
    time: formatLocalTime(session.startsAt, timeZone),
    zone: timeZoneLabel,
  });
}

function sessionView(
  campaign: ResolvedCampaign,
  session: ResolvedSession,
  now: Date,
  siteUrl: string,
): SessionView {
  return {
    id: session.id,
    label: sessionLine(COPY.seat.sessionOption, campaign, session),
    date: formatLocalDate(session.startsAt, campaign.definition.timeZone),
    open: isSessionOpen(session, now),
    joinPath: joinPath(campaign, session.id),
    icsPath: icsPath(campaign, session.id),
    googleCalendarUrl: siteOrigin(siteUrl)
      ? googleCalendarUrl({ campaign, session, siteUrl })
      : null,
    binding: sessionBinding(campaign, session),
  };
}

function heroView(campaign: ResolvedCampaign, event: WebinarEvent): HeroView {
  return {
    eyebrow: event.page.eyebrow,
    headline: event.page.headline,
    subheadline: event.page.subheadline,
    hostLine: event.page.hostLine,
    sessionLines: campaign.sessions.map((session) =>
      sessionLine(COPY.landing.sessionLine, campaign, session),
    ),
    facts: fill(COPY.landing.facts, {
      minutes: String(campaign.definition.durationMinutes),
    }),
  };
}

/**
 * One list section, or null when it has no points (a heading on its own is
 * never shown). Points without a heading get the standard one.
 */
function listView(
  heading: string,
  items: readonly string[],
  standardHeading: string,
): ListView | null {
  return items.length > 0
    ? { heading: heading || standardHeading, items }
    : null;
}

/**
 * The landing page: dormant (404), unavailable (invalid config), open
 * (before the last session's exact start: the event, the seat form listing
 * only sessions not yet started, and the sections this webinar has words
 * for: what people get, what it covers, the closing call) or closed (from
 * that instant: the joining link while the last session runs, then the
 * replay line).
 */
export function buildLandingView(
  config: CampaignConfig,
  input: {
    readonly now: Date;
    readonly siteUrl: string;
    readonly event?: WebinarEvent;
  },
): LandingView {
  if (config.kind === "dormant") return { kind: "dormant" };
  if (config.kind === "invalid") return { kind: "unavailable" };
  const { campaign } = config;
  const { now, siteUrl } = input;
  const event = input.event ?? EVENT;
  const hero = heroView(campaign, event);
  const { definition } = campaign;

  if (!isRegistrationOpen(campaign, now)) {
    const last = campaign.sessions[campaign.sessions.length - 1];
    const live = now.getTime() < last.endsAt.getTime();
    return {
      kind: "closed",
      hero,
      joinPath: live ? joinPath(campaign, last.id) : null,
      replayPath: replayState(campaign) === "ready" ? REPLAY_PATH : null,
      meetingMode: definition.meetingMode,
    };
  }

  return {
    kind: "open",
    hero,
    get: listView(
      event.page.getHeading,
      event.page.get,
      COPY.landing.getHeading,
    ),
    cover: listView(
      event.page.coverHeading,
      event.page.cover,
      COPY.landing.coverHeading,
    ),
    closing:
      event.page.closingHeading || event.page.closingBody
        ? { heading: event.page.closingHeading, body: event.page.closingBody }
        : null,
    seat: {
      elementId: SEAT_FORM_ID,
      campaignId: definition.id,
      heading: event.page.formHeading,
      submit: event.page.submit,
      sessions: campaign.sessions
        .map((session) => sessionView(campaign, session, now, siteUrl))
        .filter((session) => session.open),
      chooseSession: campaign.sessions.length > 1,
      meetingMode: definition.meetingMode,
    },
  };
}

/**
 * The offer block: open only while the replay is ready and before the exact
 * deadline (the code appears in this state only); "ended" from the deadline
 * on; null when there is no offer, or while the replay is pending.
 */
function offerView(
  campaign: ResolvedCampaign,
  event: WebinarEvent,
  now: Date,
  replayReady: boolean,
): OfferView | null {
  const offer = campaign.offer;
  // Placeholder offer words never reach a visitor: no offer block at all.
  if (!offer || !campaign.definition.offerWordsReady) return null;
  if (offerState(campaign, now) === "ended") return { state: "ended" };
  if (!replayReady) return null;
  const { timeZone, timeZoneLabel, offerHref } = campaign.definition;
  return {
    state: "open",
    heading: event.offer.heading,
    body: event.offer.body,
    cta: event.offer.cta,
    code: offer.code,
    deadline: fill(COPY.replay.offerDeadline, {
      date: formatLocalDate(offer.endsAt, timeZone),
      time: formatLocalTime(offer.endsAt, timeZone),
      zone: timeZoneLabel,
    }),
    href: offerHref,
  };
}

/** The replay page: pending or ready, with the offer block when it applies. */
export function buildReplayView(
  config: CampaignConfig,
  input: { readonly now: Date; readonly event?: WebinarEvent },
): ReplayView {
  if (config.kind === "dormant") return { kind: "dormant" };
  if (config.kind === "invalid") return { kind: "unavailable" };
  const { campaign } = config;
  const event = input.event ?? EVENT;
  const replayUrl =
    replayState(campaign) === "ready" ? campaign.replayUrl : null;
  return {
    kind: "replay",
    eyebrow: event.page.eyebrow,
    headline: campaign.definition.title,
    replayUrl,
    offer: offerView(campaign, event, input.now, replayUrl !== null),
  };
}

/** Every campaign page is kept out of search results, in every state. */
function noIndex(): NonNullable<Metadata["robots"]> {
  return { index: false, follow: false };
}

/** Dormant: the page answers 404. Invalid: the neutral "not available" page. */
function neutralMetadata(config: CampaignConfig): Metadata {
  return config.kind === "invalid"
    ? { title: { absolute: COPY.meta.unavailableTitle }, robots: noIndex() }
    : { robots: noIndex() };
}

export function landingMetadata(
  config: CampaignConfig,
  event: WebinarEvent = EVENT,
): Metadata {
  if (config.kind !== "ready") return neutralMetadata(config);
  return {
    title: {
      absolute: fill(COPY.meta.landingTitle, {
        headline: config.campaign.definition.title,
      }),
    },
    // No subheadline: the site's own description (layout.tsx) stands.
    ...(event.page.subheadline ? { description: event.page.subheadline } : {}),
    robots: noIndex(),
  };
}

export function replayMetadata(config: CampaignConfig): Metadata {
  if (config.kind !== "ready") return neutralMetadata(config);
  return {
    title: {
      absolute: fill(COPY.meta.replayTitle, {
        headline: config.campaign.definition.title,
      }),
    },
    robots: noIndex(),
  };
}
