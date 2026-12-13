import { EVENT, type WebinarEvent } from "./event";

/**
 * W1 webinar campaign — the typed definition the rest of the campaign reads:
 * the current webinar's facts (from event.ts) plus the rules that stay the
 * same for every webinar (docs/WEBINAR-CAMPAIGN.md).
 *
 * While the event is not approved the campaign can never switch on:
 * readCampaignConfig() reports it as invalid even when every setting is
 * present, so the API and join link refuse with 503 and the pages show the
 * neutral "not available" state.
 *
 * Server-side only: never import this module from a client component.
 */

export type MeetingMode = WebinarEvent["meetingMode"];

export type CampaignSession = {
  /** Stable id used in links (`?session=`): lowercase letters and digits. */
  readonly id: string;
  /** Setting holding this session's start (ISO 8601 with an offset). */
  readonly startsAtSetting: string;
  /** Setting holding this session's meeting address (server-only). */
  readonly meetingUrlSetting: string;
  /** Mailchimp tag that starts this session's confirmation email (01). */
  readonly seatTag: string;
  /**
   * Local start time as HHMM in the campaign's zone (event.ts). The start
   * setting must fall at exactly this time, so a wrong hour or offset typed
   * into Vercel is refused instead of going live.
   */
  readonly localTime: string;
};

export type CampaignDefinition = {
  /** False until the owner approves the event's facts and words. */
  readonly approved: boolean;
  /** Event ID, also the tag namespace: `webinar-YYYY-MM-DD`. */
  readonly id: string;
  /** The event's headline: page titles and calendar entries. */
  readonly title: string;
  /** IANA zone for every calendar rule and every displayed time. */
  readonly timeZone: string;
  readonly timeZoneLabel: string;
  readonly durationMinutes: number;
  readonly meetingMode: MeetingMode;
  /** In start order; the first session's start setting is the on/off switch. */
  readonly sessions: readonly CampaignSession[];
  /** Standing broad-mail exclusion; never a journey trigger. */
  readonly exclusionTag: string;
  /** Operator-applied exclusion for reconciled buyers; never a trigger. */
  readonly noOfferTag: string;
  /** Existing buyer tags excluded from the offer follow-ups (06–07). */
  readonly buyerTags: readonly string[];
  /** Existing broad-mail consent tags (read-only checks and reports). */
  readonly broadConsentTags: readonly string[];
  /** Meeting provider hosts (and their subdomains) the join link may target. */
  readonly meetingHosts: readonly string[];
  /** Replay hosts (and their subdomains) the replay link may target. */
  readonly replayHosts: readonly string[];
  /** Existing offer destination (site path). */
  readonly offerHref: string;
  /**
   * False while any offer word in event.ts is still a "[… pending approval]"
   * placeholder: the offer then stays hidden everywhere, even when its
   * deadline setting is present, so a placeholder can never reach a visitor.
   */
  readonly offerWordsReady: boolean;
  /** Countries a sign-up may name: only a page opened before W4 sends one. */
  readonly countries: readonly string[];
};

/**
 * True for a word that still awaits approval: a "[…]" placeholder, or any
 * text saying "pending approval".
 */
export function isPendingWords(text: string): boolean {
  return /^\s*\[/.test(text) || /pending approval/i.test(text);
}

/** Deployment settings, by name only — values live in Vercel. */
export const SETTINGS = {
  startsAt: "BF_WEBINAR_STARTS_AT",
  meetingUrl: "BF_WEBINAR_ZOOM_URL",
  replayUrl: "BF_WEBINAR_REPLAY_URL",
  offerEndsAt: "BF_WEBINAR_OFFER_ENDS_AT",
  offerCode: "BF_WEBINAR_OFFER_CODE",
  /**
   * W3: "on" = the webinar comes from the Webinar Manager's database, and
   * every other BF_WEBINAR_* setting is ignored (event-source.ts).
   */
  manager: "BF_WEBINAR_MANAGER",
  rateLimitUrl: "UPSTASH_REDIS_REST_URL",
  rateLimitToken: "UPSTASH_REDIS_REST_TOKEN",
  mailchimpApiKey: "MAILCHIMP_API_KEY",
  mailchimpAudienceId: "MAILCHIMP_AUDIENCE_ID",
  mailchimpServerPrefix: "MAILCHIMP_SERVER_PREFIX",
} as const;

/** Tags that belong to earlier events and must never be reused. */
export const RETIRED_TAGS: readonly string[] = [
  "webinar-oct21-1000",
  "webinar-oct21-1900",
  "webinar-nov05",
];

/**
 * The definition for one event. The first session uses the plain settings
 * (BF_WEBINAR_STARTS_AT / BF_WEBINAR_ZOOM_URL); any further session uses the
 * same names with its id in capitals appended, e.g. BF_WEBINAR_STARTS_AT_PM.
 */
export function campaignFor(event: WebinarEvent): CampaignDefinition {
  return {
    approved: event.approved,
    id: event.id,
    title: event.page.headline,
    timeZone: "Africa/Johannesburg",
    timeZoneLabel: "SAST",
    durationMinutes: event.durationMinutes,
    meetingMode: event.meetingMode,
    sessions: event.sessions.map((session, index) => {
      const suffix = index === 0 ? "" : `_${session.id.toUpperCase()}`;
      return {
        id: session.id,
        startsAtSetting: `${SETTINGS.startsAt}${suffix}`,
        meetingUrlSetting: `${SETTINGS.meetingUrl}${suffix}`,
        seatTag: `${event.id}-${session.time}`,
        localTime: session.time,
      };
    }),
    exclusionTag: "webinar",
    noOfferTag: `${event.id}-no-offer`,
    buyerTags: ["premium"],
    broadConsentTags: ["newsletter", "full-assessment", "premium"],
    meetingHosts: ["zoom.us"],
    replayHosts: ["youtube.com", "youtu.be", "vimeo.com", "zoom.us"],
    offerHref: event.offer.href,
    offerWordsReady: ![
      event.offer.heading,
      event.offer.body,
      event.offer.cta,
    ].some(isPendingWords),
    countries: [
      "South Africa",
      "Botswana",
      "Namibia",
      "Zimbabwe",
      "Kenya",
      "Nigeria",
      "United Kingdom",
      "United States",
      "Australia",
      "Jordan",
      "United Arab Emirates",
      "Other",
    ],
  };
}

export const CAMPAIGN: CampaignDefinition = campaignFor(EVENT);
