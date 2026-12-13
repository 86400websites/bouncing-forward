/**
 * THE WEBINAR — the one code file that changes for each new webinar.
 *
 * Everything else (the page layout, the form, the rules, the checks and the
 * operator tool) reads its facts and words from here. To prepare the next
 * webinar, run the project skill `/webinar` (.claude/skills/webinar): it asks
 * a few questions, rewrites this file and its mirror in
 * docs/content/page-copy/webinar-campaign.md, and checks everything.
 *
 * The date and time live HERE: the event ID carries the first session's
 * date, and each session has its SAST start time. Each start setting in
 * Vercel (BF_WEBINAR_STARTS_AT…) must match them exactly, or the campaign is
 * refused as invalid (the pages say "not available"; the sign-up, joining
 * and calendar links answer 503), so moving the webinar needs a new event.ts.
 * Only the Zoom link, the replay link and the offer deadline and code are
 * deployment settings (BF_WEBINAR_*) that can change in Vercel without a
 * code change. The event ID is also the Mailchimp tag namespace and must be
 * new for every webinar — never reuse an earlier one (people who signed up
 * before already carry its tags, so its emails would never start for them).
 *
 * `approved` stays false until the owner approves the facts and the page
 * words below; while it is false the campaign cannot switch on (every route
 * answers "not available"), even when all the settings are present. The
 * offer words may stay "[… pending approval]" placeholders a little longer:
 * until they are real words the offer stays hidden everywhere, even when its
 * deadline setting is present.
 *
 * Server-side only: client components receive these words as props.
 */

export type EventSession = {
  /** Stable id used in links (`?session=`): lowercase letters and digits. */
  readonly id: string;
  /** Local start time as HHMM (SAST); part of the session's seat tag. */
  readonly time: string;
};

export type WebinarEvent = {
  /** False until the owner approves these facts and words. */
  readonly approved: boolean;
  /** `webinar-YYYY-MM-DD` (the first session's date): the tag namespace. */
  readonly id: string;
  readonly durationMinutes: number;
  /**
   * "join": /conversation/join leads straight into the meeting (one shared
   * Zoom link). "registration": it leads to Zoom's registration page, and
   * Zoom emails each person their own joining link.
   */
  readonly meetingMode: "join" | "registration";
  /** One entry per session, in start order (most webinars have one). */
  readonly sessions: readonly EventSession[];
  /**
   * Every word on the landing page that is specific to this webinar. The
   * headline, the host, the form heading and the button are needed; any other
   * word may be "" and any list empty, and the page then leaves it out.
   */
  readonly page: {
    readonly eyebrow: string;
    readonly headline: string;
    readonly subheadline: string;
    readonly host: string;
    readonly hostLine: string;
    readonly getHeading: string;
    readonly get: readonly string[];
    readonly coverHeading: string;
    readonly cover: readonly string[];
    readonly formHeading: string;
    readonly submit: string;
    readonly closingHeading: string;
    readonly closingBody: string;
  };
  /** The replay page's offer block (shown only while an offer is set). */
  readonly offer: {
    readonly heading: string;
    readonly body: string;
    readonly cta: string;
    /** An existing page on this site. */
    readonly href: string;
  };
};

export const EVENT: WebinarEvent = {
  approved: true, // the owner approved the facts and page words, 1 Dec 2026
  id: "webinar-2026-12-04",
  durationMinutes: 60,
  meetingMode: "join",
  sessions: [{ id: "main", time: "0800" }],
  page: {
    // APPROVED by the owner, 1 Dec 2026 (test webinar, Fri 4 Dec 2026, 08:00 SAST)
    eyebrow: "Free live webinar · Bouncing Forward",
    headline: "Everyone thinks you’re fine. Are you?",
    subheadline:
      "A free 60-minute live conversation for anyone carrying more than they let on — and a simple way to start putting some of it down.",
    host: "Heather Meyer",
    hostLine: "Hosted by Heather Meyer",
    getHeading: "What you’ll get",
    get: [
      "One honest hour, live with Heather: no performance, no pressure to share.",
      "A five-line plan you can start the same evening.",
      "The replay in your inbox the next morning.",
      "Your questions answered live.",
    ],
    coverHeading: "What we’ll cover",
    cover: [
      "Why “I’m fine” becomes the hardest sentence to say.",
      "The four steps of the Bouncing Forward path: accept, reflect, set goals, take action.",
      "How to ask for help without feeling like a burden.",
      "One small step for the week ahead.",
    ],
    formHeading: "Save your free seat",
    submit: "Save my free seat",
    closingHeading: "Ready when you are.",
    closingBody: "One hour. Camera off if you like. Bring a pen.",
  },
  offer: {
    // APPROVED by the owner, 1 Dec 2026: the Book Package at its normal
    // price, no code, offer section open until Wed 9 Dec 2026 23:59 SAST.
    heading: "Take the whole journey with you",
    body: "The Book Package gives you the complete book, the companion workbook, and everything in All In, all attached to your account for life. One price, $9.99.",
    cta: "See the Book Package →",
    href: "/premium",
  },
};
