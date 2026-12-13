import { CAMPAIGN, campaignFor, isPendingWords, SETTINGS } from "./campaign";
import {
  meetingUrlProblem,
  OFFER_CODE_MAX,
  OFFER_CODE_PATTERN,
  parseAllowedHttpsUrl,
  parseOffsetDateTime,
  readCampaignConfig,
  type Env,
} from "./config";
import { fill } from "./copy";
import type { WebinarEvent } from "./event";
import {
  hasHiddenCharacter,
  normaliseOwnHtml,
  OWN_EMAIL_FIELDS,
  OWN_EMAIL_IDS,
  OWN_EMAIL_TEXT,
  OWN_SUBJECT_MAX,
  ownEmailField,
  tooBigProblem,
  type OwnEmail,
  type OwnEmails,
} from "./own-emails";
import { zonedParts, type EmailId } from "./timing";

/**
 * W3 Webinar Manager — one webinar as the owner edits it in the private
 * manager (/report/webinar): its date, start time, length, Zoom link,
 * replay link, offer deadline and promo code, the owner's own send times for
 * emails 02, 05, 06 and 07, every page and offer word, and any emails the
 * owner wrote (own-emails.ts). Drafts are stored as JSON
 * (supabase/sql/004_webinar_manager.up.sql, through manager-store.ts);
 * publishing copies a draft to the live copy the site serves
 * (event-source.ts).
 *
 * - toWebinarEvent and toSettings turn a draft into exactly what W1 reads
 *   from event.ts and the BF_WEBINAR_* settings, so every W1/W2 rule, view
 *   and handler runs a manager webinar unchanged.
 * - validateDraft checks a draft's shape and limits, then runs W1's own
 *   campaign check (readCampaignConfig) on what toWebinarEvent and
 *   toSettings make of it; W1's problems are reported against the closest
 *   form field. It is the only gate: the store runs it before every write
 *   and again on every read, so nothing it refuses is stored or served.
 * - Its rules are time-independent on purpose: a published draft is
 *   re-validated on every read and must never turn invalid as time passes
 *   (after the webinar, the replay page keeps running on it). `now` only
 *   dates the examples in the date messages.
 * - A problem names a form field (DRAFT_FIELDS, or VERSION_FIELD or
 *   FORM_FIELD) and says in plain English what is wrong. It never quotes a
 *   typed value: the Zoom link is not a secret, but it is never echoed.
 * - Lengths count UTF-16 code units, as JavaScript and a form's maxlength
 *   do.
 *
 * Pure and browser-safe in itself (no Node APIs, settings, secrets,
 * network or clock of its own), but it loads W1's campaign.ts and config.ts
 * for that final check, and the W2 static check keeps those out of client
 * bundles: a "use client" file imports this module's types only
 * (`import type`) and gets WORD_LIMITS and the like as props.
 */

export const MANAGER_VERSION = 1;

/** The one session of every manager webinar (join mode only in v1). */
export const MANAGER_SESSION_ID = "main";
/** The offer button always leads to this site's existing offer page. */
export const MANAGER_OFFER_HREF = "/premium";
/** SAST: South Africa keeps no daylight saving, so it is always UTC+2. */
const SAST_OFFSET = "+02:00";

type PageWords = WebinarEvent["page"];
/** The two lists: "" items left out, and an empty list is a section left out. */
type PageListKey = "get" | "cover";
type PageWordKey = Exclude<keyof PageWords, PageListKey>;
type OfferWordKey = "heading" | "body" | "cta";

export type ManagerDraft = {
  version: 1;
  /** "YYYY-MM-DD": the session's SAST date (it names the webinar). */
  date: string;
  /** "HH:MM": the SAST start, on a quarter hour. */
  time: string;
  /** 15–480, a multiple of 5. */
  durationMinutes: number;
  /** The shared Zoom joining link (/j/… or /w/…; join mode only in v1). */
  zoomUrl: string;
  /** "" while the replay is not ready yet. */
  replayUrl: string;
  /** "" or "YYYY-MM-DD" (SAST); set together with offerEndsTime. */
  offerEndsDate: string;
  /** "" or "HH:MM" (SAST); set together with offerEndsDate. */
  offerEndsTime: string;
  /** "" or up to 50 letters, digits and dashes; needs an offer end. */
  offerCode: string;
  /** "" = email 02 at its planned time; else "YYYY-MM-DDTHH:MM" (SAST). */
  email02At: string;
  /**
   * "" = email 05 at its planned time; else "YYYY-MM-DDTHH:MM" (SAST).
   * Either way it waits for the replay link.
   */
  email05At: string;
  /**
   * "" = email 06 at its planned time; else "YYYY-MM-DDTHH:MM" (SAST).
   * Only while an offer is set.
   */
  email06At: string;
  /**
   * "" = email 07 at its planned time; else "YYYY-MM-DDTHH:MM" (SAST).
   * Only while an offer is set.
   */
  email07At: string;
  words: {
    /** The same fields as event.ts. */
    page: WebinarEvent["page"];
    /** The offer's href is always MANAGER_OFFER_HREF. */
    offer: { heading: string; body: string; cta: string };
  };
  /**
   * The emails the owner wrote for this webinar (own-emails.ts): only those,
   * and absent when there are none, so every other email is the standard
   * one. validateDraft checks their shape and size only; what they say is
   * checked when they are saved and when the emails are made.
   */
  emails?: OwnEmails;
};

/** `field` names a form field; `message` is plain English for the owner. */
export type DraftProblem = { field: string; message: string };

export type DraftValidation =
  { ok: true; draft: ManagerDraft } | { ok: false; problems: DraftProblem[] };

/** The page words in event.ts's order (the order problems are listed in). */
const PAGE_KEYS = [
  "eyebrow",
  "headline",
  "subheadline",
  "host",
  "hostLine",
  "getHeading",
  "get",
  "coverHeading",
  "cover",
  "formHeading",
  "submit",
  "closingHeading",
  "closingBody",
] as const satisfies readonly (keyof PageWords)[];
/**
 * The page words every webinar needs: the headline (also the emails' and the
 * calendar's title), the host (also in the emails), the form's heading and
 * its button. Every other page word is optional (W4, owner decision
 * 12 December 2026): left empty, that line or section is not on the page.
 */
export const REQUIRED_PAGE_WORDS: readonly PageWordKey[] = [
  "headline",
  "host",
  "formHeading",
  "submit",
];
const OFFER_KEYS = ["heading", "body", "cta"] as const;

/** Length limits, in UTF-16 code units (the form's counters show them). */
export const WORD_LIMITS: {
  readonly page: Readonly<Record<PageWordKey, number>>;
  /** Each item of the two lists (what people get, what it covers). */
  readonly listItem: number;
  /** None is allowed: the section is then not on the page. */
  readonly listItems: { readonly max: number };
  readonly offer: Readonly<Record<OfferWordKey, number>>;
} = {
  page: {
    eyebrow: 200,
    headline: 90,
    subheadline: 240,
    // A person's name. It also fills email 07's subject ("One last note from
    // {host}"), which Mailchimp's guard caps at 150 characters.
    host: 80,
    hostLine: 200,
    getHeading: 200,
    coverHeading: 200,
    formHeading: 200,
    submit: 200,
    closingHeading: 200,
    closingBody: 200,
  },
  listItem: 160,
  listItems: { max: 6 },
  offer: { heading: 200, body: 400, cta: 200 },
};

/** A problem with the whole draft rather than one field. */
export const FORM_FIELD = "form";
/** A draft from another version of the manager. */
export const VERSION_FIELD = "version";

/** Every form field a problem can name, in form order. */
export const DRAFT_FIELDS: readonly string[] = [
  "date",
  "time",
  "durationMinutes",
  "zoomUrl",
  "replayUrl",
  "offerEndsDate",
  "offerEndsTime",
  "offerCode",
  "email02At",
  "email05At",
  "email06At",
  "email07At",
  ...PAGE_KEYS.map((key) => `words.page.${key}`),
  ...OFFER_KEYS.map((key) => `words.offer.${key}`),
  ...OWN_EMAIL_FIELDS,
];

/**
 * Every problem message, `{placeholders}` filled with fill(). Proposed
 * wording (the owner reviews the manager's own words).
 */
export const DRAFT_PROBLEM_TEXT = {
  form: "The webinar details could not be read. Reload the page and try again.",
  version:
    "These details were saved by a different version of the manager. Reload the page and try again.",
  required: "Fill this in.",
  notText: "This must be text.",
  control: "Remove line breaks, tabs and other hidden control characters.",
  placeholder: "Replace the placeholder with the real words.",
  tooLong: "Keep this to {max} characters or fewer (it has {count}).",
  date: "Enter the date as YYYY-MM-DD, for example {example}.",
  dateYear: "Check the year: it must be 2000 or later.",
  dateReal: "This date does not exist. Check the day and the month.",
  time: "Enter the start time as HH:MM on the 24-hour clock, for example 08:00.",
  timeQuarter:
    "Start on the hour, or at a quarter past, half past or a quarter to.",
  duration:
    "Enter the length in minutes: a whole number from 15 to 480, in steps of 5.",
  zoomRequired: "Enter the meeting’s Zoom joining link.",
  zoomHost:
    "The Zoom link must be an https link on zoom.us. Copy it from the meeting’s invitation in Zoom.",
  zoomPersonal:
    "This is a personal joining link (it carries a tk= token). Use the meeting’s shared joining link instead.",
  zoomPath:
    "Use the meeting’s shared joining link: https://zoom.us/j/ followed by the meeting number.",
  replayHost:
    "The replay link must be an https link on YouTube, Vimeo or Zoom.",
  replayIsJoinLink:
    "That’s a Zoom joining link, not the recording. Paste the recording’s share link (Zoom → Recordings → Share), or a YouTube or Vimeo link.",
  offerPair:
    "Enter both the offer’s end date and its end time, or leave both empty.",
  offerDate: "Enter the offer’s end date as YYYY-MM-DD, for example {example}.",
  offerTime:
    "Enter the offer’s end time as HH:MM on the 24-hour clock, for example 23:59.",
  offerAfterSession: "The offer must end after the webinar ends.",
  offerEnd: "Check the offer’s end date and time.",
  offerWords: "Fill this in: the offer is shown while an offer end is set.",
  codePattern: `Use letters, digits and dashes only, with no spaces, up to ${OFFER_CODE_MAX} characters. For example: BF-Webinar.`,
  codeNeedsOffer: "A promo code needs an offer end date and time.",
  email02Format:
    "Enter email 02’s time as YYYY-MM-DDTHH:MM (for example {example}T18:00), or leave it empty to send it at its planned time.",
  email02Quarter:
    "Email 02 must go out on the hour or at :15, :30 or :45 (Mailchimp schedules in quarter hours).",
  email02Day:
    "Email 02 says “see you tomorrow”, so it must go out on the day before the webinar (SAST).",
  email02Before03:
    "Email 02 must go out before email 03, which goes one hour before the start.",
  sendFormat:
    "Enter email {email}’s time as YYYY-MM-DDTHH:MM (for example {example}T09:00), or leave it empty to send it at its planned time.",
  sendQuarter:
    "Email {email} must go out on the hour or at :15, :30 or :45 (Mailchimp schedules in quarter hours).",
  sendNeedsOffer:
    "Email {email} goes out only when there is an offer: clear this time, or set the offer’s end date and time.",
  email05AfterEnd:
    "Email 05 says “your replay is ready”, so it must go out after the webinar ends ({end}): choose a later time.",
  sendBeforeOfferEnd:
    "Email {email} must go out before the offer ends ({end}): choose an earlier time.",
  sendAfterPlanned:
    "Email {email} must go out after email {previous} (planned for {when}): choose a later time, or set a time for email {previous} too.",
  sendAfterChosen:
    "Email {email} must go out after email {previous}: choose a later time, or an earlier one for email {previous}.",
  sendBeforePlanned:
    "Email {email} must go out before email {next} (planned for {when}): choose an earlier time, or set a later time for email {next} too.",
  plannedAfterOfferEnd:
    "Email {email}’s planned time ({when}) isn’t before the offer ends ({end}): choose a time for email {email} before the offer ends.",
  plannedNotAfterPrevious:
    "Email {email}’s planned time ({when}) isn’t after email {previous}’s ({previousWhen}): choose a later time for email {email}.",
  plannedNotAfterChosen:
    "Email {email}’s planned time ({when}) isn’t after the time you chose for email {previous}: choose a later time for email {email}.",
  listNotList: "This must be a list of items.",
  listTooMany: "Keep this list to {max} items or fewer.",
  listItemNotText: "Item {item} must be text.",
  listItemControl:
    "Item {item} has a line break or another hidden control character.",
  listItemPlaceholder:
    "Item {item} is still a placeholder: replace it with the real words.",
  listItemTooLong:
    "Item {item} is longer than {max} characters (it has {count}).",
  listItemRepeat: "Item {item} repeats an earlier item.",
  start: "Check the date and the start time.",
  tags: "This date cannot be used: its Mailchimp tags would clash with an earlier webinar’s.",
  other: "The site’s webinar check found a problem: {problem}",
} as const;

const TEXT = DRAFT_PROBLEM_TEXT;

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
/** HH:MM on the 24-hour clock, 00:00–23:59. */
const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;
/** An email's own send time: "YYYY-MM-DDTHH:MM" (SAST). */
const SEND_AT_PATTERN = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/;
const EVENT_ID_PATTERN = /^webinar-(\d{4}-\d{2}-\d{2})$/;
/** "[Offer heading — pending approval]", as the ops tool finds them. */
const PENDING_BRACKET = /\[[^\]]*\bpending\b[^\]]*\]/i;
/** "[…]" or "[...]" anywhere. */
const ELLIPSIS_BRACKET = /\[\s*(?:…|\.{3})\s*\]/;
const MIN_YEAR = 2000;
/** More list inputs than this are refused outright. */
const MAX_LIST_INPUTS = 20;
/** The example when `now` is not a usable instant. */
const FALLBACK_EXAMPLE = "2027-01-27";

// ── Small helpers ───────────────────────────────────────────────────────

const pad2 = (value: number): string => String(value).padStart(2, "0");

/** A plain object: never an array, null, a scalar or a class instance. */
function isRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * A C0 control character (line breaks and tabs included), DEL, a C1
 * control character, a line or paragraph separator, a bidirectional
 * embedding, override or isolate, or an unpaired UTF-16 surrogate.
 */
function hasControlCharacter(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) return true;
    if (code === 0x2028 || code === 0x2029) return true;
    if (
      (code >= 0x202a && code <= 0x202e) ||
      (code >= 0x2066 && code <= 0x2069)
    ) {
      return true;
    }
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(i + 1); // NaN past the end
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      i++; // a valid pair: skip its low half
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

/** Placeholder words that still await the real ones. */
function isPlaceholder(text: string): boolean {
  return (
    isPendingWords(text) ||
    PENDING_BRACKET.test(text) ||
    ELLIPSIS_BRACKET.test(text)
  );
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

type DateCheck = "ok" | "format" | "year" | "real";

/** "YYYY-MM-DD", from the year 2000, and a day that exists. */
function checkDate(value: string): DateCheck {
  const match = DATE_PATTERN.exec(value);
  if (!match) return "format";
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < MIN_YEAR) return "year";
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
    return "real";
  }
  return "ok";
}

/** The calendar day before a valid "YYYY-MM-DD". */
function dayBefore(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  const previous = new Date(Date.UTC(year, month - 1, day - 1));
  return `${String(previous.getUTCFullYear()).padStart(4, "0")}-${pad2(
    previous.getUTCMonth() + 1,
  )}-${pad2(previous.getUTCDate())}`;
}

/** Minutes since the epoch of a SAST wall time (one fixed offset). */
function wallMinutes(date: string, time: string): number {
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  return Date.UTC(year, month - 1, day, hour, minute) / 60_000;
}

const DAY_MINUTES = 24 * 60;
const SHORT_WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** 09:00 on the SAST day `days` after the day of a wallMinutes value. */
function nineOnDayAfter(minutes: number, days: number): number {
  return minutes - (minutes % DAY_MINUTES) + days * DAY_MINUTES + 9 * 60;
}

/** The last 09:00 before a deadline (timing.ts emailPlan's rule for 07). */
function lastNineBefore(deadline: number): number {
  const nine = nineOnDayAfter(deadline, 0);
  return nine < deadline ? nine : nineOnDayAfter(deadline, -1);
}

/** "Sat 5 Dec at 09:00 SAST": a wallMinutes value, for the problem messages. */
function wallLabel(minutes: number): string {
  const at = new Date(minutes * 60_000);
  return `${SHORT_WEEKDAYS[at.getUTCDay()]} ${at.getUTCDate()} ${
    SHORT_MONTHS[at.getUTCMonth()]
  } at ${pad2(at.getUTCHours())}:${pad2(at.getUTCMinutes())} ${
    CAMPAIGN.timeZoneLabel
  }`;
}

/** `${date}T${time}:00+02:00`: a SAST wall time as W1's settings hold it. */
function sastDateTime(date: string, time: string): string {
  return `${date}T${time}:00${SAST_OFFSET}`;
}

/** Today's SAST date, for the examples in the date messages. */
function exampleDate(now: Date): string {
  const time = now instanceof Date ? now.getTime() : Number.NaN;
  if (!Number.isFinite(time)) return FALLBACK_EXAMPLE;
  const local = zonedParts(new Date(time), CAMPAIGN.timeZone);
  return `${String(local.year).padStart(4, "0")}-${pad2(local.month)}-${pad2(local.day)}`;
}

/** A setting's value, trimmed; "" when missing. */
function settingText(env: Env, name: string): string {
  const value = env[name];
  return typeof value === "string" ? value.trim() : "";
}

// ── The webinar's id, event and settings ────────────────────────────────

/** `webinar-${date}`: the event id, Mailchimp tag namespace and report key. */
export function eventIdOf(draft: Pick<ManagerDraft, "date">): string {
  return `webinar-${draft.date}`;
}

/**
 * The draft as event.ts would hold it: approved (publishing is the owner's
 * approval), one session "main" at the draft's time, join mode, and the
 * offer leading to MANAGER_OFFER_HREF. Built field by field.
 */
export function toWebinarEvent(draft: ManagerDraft): WebinarEvent {
  const { page, offer } = draft.words;
  return {
    approved: true,
    id: eventIdOf(draft),
    durationMinutes: draft.durationMinutes,
    meetingMode: "join",
    sessions: [{ id: MANAGER_SESSION_ID, time: draft.time.replace(":", "") }],
    page: {
      eyebrow: page.eyebrow,
      headline: page.headline,
      subheadline: page.subheadline,
      host: page.host,
      hostLine: page.hostLine,
      getHeading: page.getHeading,
      get: [...page.get],
      coverHeading: page.coverHeading,
      cover: [...page.cover],
      formHeading: page.formHeading,
      submit: page.submit,
      closingHeading: page.closingHeading,
      closingBody: page.closingBody,
    },
    offer: {
      heading: offer.heading,
      body: offer.body,
      cta: offer.cta,
      href: MANAGER_OFFER_HREF,
    },
  };
}

/**
 * The draft as the BF_WEBINAR_* settings W1 reads: the start and the offer
 * end as SAST date-times with +02:00; an empty optional value is undefined
 * (not set).
 */
export function toSettings(
  draft: ManagerDraft,
): Record<string, string | undefined> {
  const offerSet = draft.offerEndsDate !== "" || draft.offerEndsTime !== "";
  return {
    [SETTINGS.startsAt]: sastDateTime(draft.date, draft.time),
    [SETTINGS.meetingUrl]: draft.zoomUrl,
    [SETTINGS.replayUrl]: draft.replayUrl === "" ? undefined : draft.replayUrl,
    [SETTINGS.offerEndsAt]: offerSet
      ? sastDateTime(draft.offerEndsDate, draft.offerEndsTime)
      : undefined,
    [SETTINGS.offerCode]: draft.offerCode === "" ? undefined : draft.offerCode,
  };
}

/**
 * A draft seeded from an event (event.ts) and its settings, as they are:
 * the date from the event id, the first session's time, the length, the
 * Zoom and replay links, the offer end (as a SAST date and time, to the
 * minute) and code, and every word. Emails 02, 05, 06 and 07 keep their
 * planned times. Not validated: validateDraft says what still needs fixing.
 */
export function draftFromEvent(
  event: WebinarEvent,
  settings: Env,
): ManagerDraft {
  const first = event.sessions[0];
  const offerEnds = parseOffsetDateTime(
    settingText(settings, SETTINGS.offerEndsAt),
  );
  const offerLocal = offerEnds
    ? zonedParts(offerEnds, CAMPAIGN.timeZone)
    : null;
  const { page, offer } = event;
  return {
    version: MANAGER_VERSION,
    date: EVENT_ID_PATTERN.exec(event.id)?.[1] ?? "",
    time:
      first && /^\d{4}$/.test(first.time)
        ? `${first.time.slice(0, 2)}:${first.time.slice(2)}`
        : "",
    durationMinutes: event.durationMinutes,
    zoomUrl: settingText(settings, SETTINGS.meetingUrl),
    replayUrl: settingText(settings, SETTINGS.replayUrl),
    offerEndsDate: offerLocal
      ? `${String(offerLocal.year).padStart(4, "0")}-${pad2(offerLocal.month)}-${pad2(offerLocal.day)}`
      : "",
    offerEndsTime: offerLocal
      ? `${pad2(offerLocal.hour)}:${pad2(offerLocal.minute)}`
      : "",
    offerCode: settingText(settings, SETTINGS.offerCode),
    email02At: "",
    email05At: "",
    email06At: "",
    email07At: "",
    words: {
      page: {
        eyebrow: page.eyebrow,
        headline: page.headline,
        subheadline: page.subheadline,
        host: page.host,
        hostLine: page.hostLine,
        getHeading: page.getHeading,
        get: [...page.get],
        coverHeading: page.coverHeading,
        cover: [...page.cover],
        formHeading: page.formHeading,
        submit: page.submit,
        closingHeading: page.closingHeading,
        closingBody: page.closingBody,
      },
      offer: { heading: offer.heading, body: offer.body, cta: offer.cta },
    },
  };
}

// ── Validation ──────────────────────────────────────────────────────────

type Collector = {
  readonly problems: DraftProblem[];
  /** Today's SAST date, for the examples. */
  readonly example: string;
};

/** Records a problem; null, so a reader can `return add(…)`. */
function add(c: Collector, field: string, message: string): null {
  c.problems.push({ field, message });
  return null;
}

/**
 * A plain value (date, time, link, code), trimmed: "" when absent, null
 * after a problem (not text, or a control character).
 */
function readPlain(c: Collector, value: unknown, field: string): string | null {
  if (value === undefined) return "";
  if (typeof value !== "string") return add(c, field, TEXT.notText);
  const text = value.trim();
  if (hasControlCharacter(text)) return add(c, field, TEXT.control);
  return text;
}

/** A required "YYYY-MM-DD" date (the session's, or the offer's end). */
function readDate(
  c: Collector,
  raw: string,
  field: string,
  formatMessage: string,
): string | null {
  switch (checkDate(raw)) {
    case "ok":
      return raw;
    case "year":
      return add(c, field, TEXT.dateYear);
    case "real":
      return add(c, field, TEXT.dateReal);
    default:
      return add(c, field, fill(formatMessage, { example: c.example }));
  }
}

function readSessionDate(c: Collector, value: unknown): string | null {
  const raw = readPlain(c, value, "date");
  if (raw === null) return null;
  if (raw === "") return add(c, "date", TEXT.required);
  return readDate(c, raw, "date", TEXT.date);
}

function readStartTime(c: Collector, value: unknown): string | null {
  const raw = readPlain(c, value, "time");
  if (raw === null) return null;
  if (raw === "") return add(c, "time", TEXT.required);
  const match = TIME_PATTERN.exec(raw);
  if (!match) return add(c, "time", TEXT.time);
  if (Number(match[2]) % 15 !== 0) return add(c, "time", TEXT.timeQuarter);
  return raw;
}

/** A whole number of minutes; a form's digits are accepted as well. */
function readDuration(c: Collector, value: unknown): number | null {
  const field = "durationMinutes";
  let minutes: number;
  if (typeof value === "number") {
    minutes = value;
  } else if (typeof value === "string" && /^\d{1,4}$/.test(value.trim())) {
    minutes = Number(value.trim());
  } else if (
    value === undefined ||
    (typeof value === "string" && value.trim() === "")
  ) {
    return add(c, field, TEXT.required);
  } else {
    return add(c, field, TEXT.duration);
  }
  if (
    !Number.isInteger(minutes) ||
    minutes < 15 ||
    minutes > 480 ||
    minutes % 5 !== 0
  ) {
    return add(c, field, TEXT.duration);
  }
  return minutes;
}

/** The shared Zoom joining link, normalised as W1 reads it. */
function readZoomUrl(c: Collector, value: unknown): string | null {
  const field = "zoomUrl";
  const raw = readPlain(c, value, field);
  if (raw === null) return null;
  if (raw === "") return add(c, field, TEXT.zoomRequired);
  const url = parseAllowedHttpsUrl(raw, CAMPAIGN.meetingHosts);
  if (url === null) return add(c, field, TEXT.zoomHost);
  if (meetingUrlProblem(url, "join") !== null) {
    return add(
      c,
      field,
      new URL(url).searchParams.has("tk") ? TEXT.zoomPersonal : TEXT.zoomPath,
    );
  }
  return url;
}

/** A meeting's joining path on Zoom: /j/, /w/, /s/, /wc/ or a personal /my/ room. */
const MEETING_JOIN_PATH = /^\/(?:j|w|s|wc|my)\//i;

/**
 * A link that joins a meeting (a meeting host with a joining path): it may
 * carry the passcode, so it must never become the replay link, which the
 * public replay page prints.
 */
function isMeetingJoinLink(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  const host = parsed.hostname.toLowerCase();
  return (
    CAMPAIGN.meetingHosts.some(
      (allowed) => host === allowed || host.endsWith(`.${allowed}`),
    ) && MEETING_JOIN_PATH.test(parsed.pathname)
  );
}

/**
 * The replay link ("" while not ready), normalised as W1 reads it; never a
 * meeting's joining link (the Zoom link itself, or any /j/-style link).
 */
function readReplayUrl(
  c: Collector,
  value: unknown,
  zoomUrl: string | null,
): string | null {
  const field = "replayUrl";
  const raw = readPlain(c, value, field);
  if (raw === null || raw === "") return raw;
  const url = parseAllowedHttpsUrl(raw, CAMPAIGN.replayHosts);
  if (url === null) return add(c, field, TEXT.replayHost);
  if (isMeetingJoinLink(url) || (zoomUrl !== null && url === zoomUrl)) {
    return add(c, field, TEXT.replayIsJoinLink);
  }
  return url;
}

type OfferFields = { endsDate: string; endsTime: string; code: string };

/** The offer end (both or neither) and the code (only with an offer end). */
function readOffer(
  c: Collector,
  draft: Record<string, unknown>,
): OfferFields | null {
  const endsDate = readPlain(c, draft.offerEndsDate, "offerEndsDate");
  const endsTime = readPlain(c, draft.offerEndsTime, "offerEndsTime");
  const code = readPlain(c, draft.offerCode, "offerCode");
  if (endsDate === null || endsTime === null || code === null) return null;
  const before = c.problems.length;
  if (endsDate !== "") {
    readDate(c, endsDate, "offerEndsDate", TEXT.offerDate);
  }
  if (endsTime !== "" && !TIME_PATTERN.test(endsTime)) {
    add(c, "offerEndsTime", TEXT.offerTime);
  }
  if ((endsDate === "") !== (endsTime === "")) {
    add(c, endsDate === "" ? "offerEndsDate" : "offerEndsTime", TEXT.offerPair);
  }
  if (code !== "") {
    if (endsDate === "" && endsTime === "") {
      add(c, "offerCode", TEXT.codeNeedsOffer);
    } else if (!OFFER_CODE_PATTERN.test(code)) {
      add(c, "offerCode", TEXT.codePattern);
    }
  }
  return c.problems.length === before ? { endsDate, endsTime, code } : null;
}

/**
 * The custom time for email 02 ("" = its planned time): a quarter hour on
 * the SAST day before the webinar, before email 03 (one hour before the
 * start). Its window is checked only once the date and time are valid.
 */
function readEmail02(
  c: Collector,
  value: unknown,
  date: string | null,
  time: string | null,
): string | null {
  const field = "email02At";
  const raw = readPlain(c, value, field);
  if (raw === null || raw === "") return raw;
  const match = SEND_AT_PATTERN.exec(raw);
  if (!match || checkDate(match[1]) !== "ok" || !TIME_PATTERN.test(match[2])) {
    return add(c, field, fill(TEXT.email02Format, { example: c.example }));
  }
  const [, sendDate, sendTime] = match;
  if (Number(sendTime.slice(3)) % 15 !== 0) {
    return add(c, field, TEXT.email02Quarter);
  }
  if (date !== null && time !== null) {
    if (sendDate !== dayBefore(date)) return add(c, field, TEXT.email02Day);
    if (wallMinutes(sendDate, sendTime) >= wallMinutes(date, time) - 60) {
      return add(c, field, TEXT.email02Before03);
    }
  }
  return raw;
}

/** The emails after the webinar whose send time the owner may choose. */
type LaterEmail = "05" | "06" | "07";

/** An own send time as typed: planned (""), set, or a problem. */
type SendTime =
  | { readonly kind: "planned" }
  | { readonly kind: "set"; readonly text: string; readonly at: number }
  | { readonly kind: "problem"; readonly message: string };

/**
 * An own send time, read as readPlain reads a value (trimmed; "" when
 * absent): "" is the planned time; else "YYYY-MM-DDTHH:MM", a real date,
 * on a quarter hour (`at` in wallMinutes).
 */
function parseSendTime(
  value: unknown,
  email: LaterEmail,
  example: string,
): SendTime {
  if (value === undefined) return { kind: "planned" };
  if (typeof value !== "string") {
    return { kind: "problem", message: TEXT.notText };
  }
  const text = value.trim();
  if (hasControlCharacter(text)) {
    return { kind: "problem", message: TEXT.control };
  }
  if (text === "") return { kind: "planned" };
  const match = SEND_AT_PATTERN.exec(text);
  if (!match || checkDate(match[1]) !== "ok" || !TIME_PATTERN.test(match[2])) {
    return {
      kind: "problem",
      message: fill(TEXT.sendFormat, { email, example }),
    };
  }
  if (Number(match[2].slice(3)) % 15 !== 0) {
    return { kind: "problem", message: fill(TEXT.sendQuarter, { email }) };
  }
  return { kind: "set", text, at: wallMinutes(match[1], match[2]) };
}

/** What the later emails' windows depend on, in wallMinutes (null: unknown). */
type LaterFacts = {
  /** The start, once the date and time are valid. */
  readonly start: number | null;
  /** The end (the start plus the length), once the length is valid too. */
  readonly end: number | null;
  /** An offer end is typed (valid or not). */
  readonly offerSet: boolean;
  /**
   * The offer end, once it is valid and after the end (until then the offer
   * fields, or W1's check, say what is wrong).
   */
  readonly offerEnd: number | null;
};

type LaterSends = Pick<ManagerDraft, "email05At" | "email06At" | "email07At">;

/**
 * The owner's own times for emails 05, 06 and 07 ("" = the planned time),
 * each reported against its own field, in form order. On the SAST wall
 * clock, and only once the facts a rule needs are valid:
 * - 05 after the webinar ends; 06 and 07 only while an offer is set;
 * - each before the offer ends;
 * - each after the email before it, and before the next one while that one
 *   keeps its planned time (05, then 06, then 07);
 * - with an offer end, an email left empty is held to the same deadline and
 *   order at its planned time, so an early offer end asks for a time here.
 * An email left empty goes at its planned time (timing.ts emailPlan): 05 at
 * 09:00 the day after the start, 06 at 09:00 four days after it, 07 at the
 * last 09:00 before the offer ends. These are the schedule's own rules
 * (mailchimp-manager.ts slotFindings), so a time accepted here is not
 * refused there for its window or its order. Times are never compared with
 * the clock: the schedule reports a time that has passed.
 */
function readLaterSends(
  c: Collector,
  draft: Record<string, unknown>,
  facts: LaterFacts,
): LaterSends | null {
  const { start, end, offerSet, offerEnd } = facts;
  const emails = {
    "05": {
      field: "email05At",
      time: parseSendTime(draft.email05At, "05", c.example),
      planned: start === null ? null : nineOnDayAfter(start, 1),
    },
    "06": {
      field: "email06At",
      time: parseSendTime(draft.email06At, "06", c.example),
      planned: start === null ? null : nineOnDayAfter(start, 4),
    },
    "07": {
      field: "email07At",
      time: parseSendTime(draft.email07At, "07", c.example),
      planned: offerEnd === null ? null : lastNineBefore(offerEnd),
    },
  } as const;
  const order: readonly LaterEmail[] = ["05", "06", "07"];

  /** The first rule a set time breaks, or null. */
  const broken = (email: LaterEmail, at: number): string | null => {
    if (email === "05") {
      if (end !== null && at <= end) {
        return fill(TEXT.email05AfterEnd, { end: wallLabel(end) });
      }
    } else if (!offerSet) {
      return fill(TEXT.sendNeedsOffer, { email });
    }
    if (offerEnd !== null && at >= offerEnd) {
      return fill(TEXT.sendBeforeOfferEnd, { email, end: wallLabel(offerEnd) });
    }
    const index = order.indexOf(email);
    // The email before it; an earlier PLANNED email at or past the offer's
    // end is stepped over, as plannedBroken does (that one has its own
    // message, and following "choose a later time" against its impossible
    // planned time could never work: verification, 2 Dec 2026).
    for (let i = index - 1; i >= 0; i -= 1) {
      const previous = order[i];
      const { time, planned } = emails[previous];
      if (time.kind === "set") {
        if (at <= time.at) {
          return fill(TEXT.sendAfterChosen, { email, previous });
        }
        break;
      }
      if (time.kind !== "planned" || planned === null) break;
      if (offerEnd !== null && planned >= offerEnd) continue;
      if (at <= planned) {
        return fill(TEXT.sendAfterPlanned, {
          email,
          previous,
          when: wallLabel(planned),
        });
      }
      break;
    }
    const next = index < order.length - 1 ? order[index + 1] : null;
    if (next !== null && offerEnd !== null) {
      const { time, planned } = emails[next];
      if (time.kind === "planned" && planned !== null && at >= planned) {
        return fill(TEXT.sendBeforePlanned, {
          email,
          next,
          when: wallLabel(planned),
        });
      }
    }
    return null;
  };

  /**
   * The first rule a PLANNED time breaks once an offer end is set (review,
   * 2 Dec): an offer that ends early can put a planned 05, 06 or 07 at or
   * after it, or a planned email at or before an earlier one; Schedule would
   * then refuse the whole run. So the field asks for a time now.
   * - The immediate neighbour, when SET, is checked by `broken` on it ("before
   *   the next planned one"), so the pair is never named twice.
   * - An earlier PLANNED email already at or past the deadline has its own
   *   message and is stepped over: this one is compared with the email before
   *   it (so a 07 not after 05 is named in the same save, not the next one).
   */
  const plannedBroken = (email: LaterEmail): string | null => {
    const { planned } = emails[email];
    if (planned === null || offerEnd === null) return null;
    if (planned >= offerEnd) {
      return fill(TEXT.plannedAfterOfferEnd, {
        email,
        when: wallLabel(planned),
        end: wallLabel(offerEnd),
      });
    }
    const index = order.indexOf(email);
    for (let i = index - 1; i >= 0; i -= 1) {
      const previous = order[i];
      const earlier = emails[previous];
      if (earlier.time.kind === "problem") return null;
      if (earlier.time.kind === "set") {
        if (i === index - 1) return null;
        return planned <= earlier.time.at
          ? fill(TEXT.plannedNotAfterChosen, {
              email,
              when: wallLabel(planned),
              previous,
            })
          : null;
      }
      if (earlier.planned === null) return null;
      if (earlier.planned >= offerEnd) continue;
      return planned <= earlier.planned
        ? fill(TEXT.plannedNotAfterPrevious, {
            email,
            when: wallLabel(planned),
            previous,
            previousWhen: wallLabel(earlier.planned),
          })
        : null;
    }
    return null;
  };

  const before = c.problems.length;
  for (const email of order) {
    const { field, time } = emails[email];
    if (time.kind === "problem") {
      add(c, field, time.message);
    } else if (time.kind === "set") {
      const message = broken(email, time.at);
      if (message !== null) add(c, field, message);
    } else {
      const message = plannedBroken(email);
      if (message !== null) add(c, field, message);
    }
  }
  if (c.problems.length > before) return null;
  const textOf = (email: LaterEmail): string => {
    const { time } = emails[email];
    return time.kind === "set" ? time.text : "";
  };
  return {
    email05At: textOf("05"),
    email06At: textOf("06"),
    email07At: textOf("07"),
  };
}

/** One word: trimmed, no control character, no placeholder, within `max`. */
function readWord(
  c: Collector,
  value: unknown,
  field: string,
  max: number,
  missing: string | null,
): string | null {
  if (value === undefined || (typeof value === "string" && !value.trim())) {
    return missing === null ? "" : add(c, field, missing);
  }
  if (typeof value !== "string") return add(c, field, TEXT.notText);
  const text = value.trim();
  if (hasControlCharacter(text)) return add(c, field, TEXT.control);
  if (isPlaceholder(text)) return add(c, field, TEXT.placeholder);
  if (text.length > max) {
    return add(
      c,
      field,
      fill(TEXT.tooLong, { max: String(max), count: String(text.length) }),
    );
  }
  return text;
}

/**
 * One list (what people get, what it covers): up to 6 items once empty
 * inputs are left out, each within the item limit and none repeated (each
 * item is also the page's React key). Items are numbered as the form showed
 * them. None at all is fine: the page then leaves the section out.
 */
function readList(
  c: Collector,
  value: unknown,
  field: string,
): string[] | null {
  const { max } = WORD_LIMITS.listItems;
  if (value === undefined) return [];
  if (!Array.isArray(value)) return add(c, field, TEXT.listNotList);
  if (value.length > MAX_LIST_INPUTS) {
    return add(c, field, fill(TEXT.listTooMany, { max: String(max) }));
  }
  const before = c.problems.length;
  const items: string[] = [];
  for (let index = 0; index < value.length; index++) {
    const raw: unknown = value[index];
    const item = String(index + 1);
    if (typeof raw !== "string") {
      add(c, field, fill(TEXT.listItemNotText, { item }));
      continue;
    }
    const text = raw.trim();
    if (text === "") continue; // an empty input is left out
    if (hasControlCharacter(text)) {
      add(c, field, fill(TEXT.listItemControl, { item }));
    } else if (isPlaceholder(text)) {
      add(c, field, fill(TEXT.listItemPlaceholder, { item }));
    } else if (text.length > WORD_LIMITS.listItem) {
      add(
        c,
        field,
        fill(TEXT.listItemTooLong, {
          item,
          max: String(WORD_LIMITS.listItem),
          count: String(text.length),
        }),
      );
    } else if (items.includes(text)) {
      add(c, field, fill(TEXT.listItemRepeat, { item }));
    } else {
      items.push(text);
    }
  }
  if (c.problems.length > before) return null;
  if (items.length > max) {
    return add(c, field, fill(TEXT.listTooMany, { max: String(max) }));
  }
  return items;
}

/** The page words: REQUIRED_PAGE_WORDS must be filled in, the rest may be "". */
function readPage(
  c: Collector,
  page: Record<string, unknown>,
): PageWords | null {
  const before = c.problems.length;
  const words: Partial<Record<PageWordKey, string>> = {};
  const lists: Partial<Record<PageListKey, string[]>> = {};
  for (const key of PAGE_KEYS) {
    const field = `words.page.${key}`;
    if (key === "get" || key === "cover") {
      const items = readList(c, page[key], field);
      if (items !== null) lists[key] = items;
    } else {
      const text = readWord(
        c,
        page[key],
        field,
        WORD_LIMITS.page[key],
        REQUIRED_PAGE_WORDS.includes(key) ? TEXT.required : null,
      );
      if (text !== null) words[key] = text;
    }
  }
  if (c.problems.length > before) return null;
  const word = (key: PageWordKey): string => words[key] ?? "";
  return {
    eyebrow: word("eyebrow"),
    headline: word("headline"),
    subheadline: word("subheadline"),
    host: word("host"),
    hostLine: word("hostLine"),
    getHeading: word("getHeading"),
    get: lists.get ?? [],
    coverHeading: word("coverHeading"),
    cover: lists.cover ?? [],
    formHeading: word("formHeading"),
    submit: word("submit"),
    closingHeading: word("closingHeading"),
    closingBody: word("closingBody"),
  };
}

/** The offer words: required while an offer end is set, else optional. */
function readOfferWords(
  c: Collector,
  offer: Record<string, unknown>,
  offerSet: boolean,
): ManagerDraft["words"]["offer"] | null {
  const before = c.problems.length;
  const words: Partial<Record<OfferWordKey, string>> = {};
  for (const key of OFFER_KEYS) {
    const text = readWord(
      c,
      offer[key],
      `words.offer.${key}`,
      WORD_LIMITS.offer[key],
      offerSet ? TEXT.offerWords : null,
    );
    if (text !== null) words[key] = text;
  }
  if (c.problems.length > before) return null;
  return {
    heading: words.heading ?? "",
    body: words.body ?? "",
    cta: words.cta ?? "",
  };
}

/**
 * An own email's subject ("" = the standard one). It may open with a square
 * bracket ("[Replay] …"), so only a whole "[… pending …]" or "[…]" and a
 * template's {{NAME}} count as placeholders.
 */
function readOwnSubject(
  c: Collector,
  value: unknown,
  field: string,
): string | null {
  if (value === undefined) return "";
  if (typeof value !== "string") return add(c, field, TEXT.notText);
  const text = value.trim();
  if (hasControlCharacter(text)) return add(c, field, TEXT.control);
  if (
    text.includes("{{") ||
    PENDING_BRACKET.test(text) ||
    ELLIPSIS_BRACKET.test(text)
  ) {
    return add(c, field, TEXT.placeholder);
  }
  if (text.length > OWN_SUBJECT_MAX) {
    return add(
      c,
      field,
      fill(TEXT.tooLong, {
        max: String(OWN_SUBJECT_MAX),
        count: String(text.length),
      }),
    );
  }
  return text;
}

/** An own email's HTML ("" = the standard one): text of a sane size. */
function readOwnHtml(
  c: Collector,
  value: unknown,
  field: string,
): string | null {
  if (value === undefined) return "";
  if (typeof value !== "string") return add(c, field, TEXT.notText);
  const html = normaliseOwnHtml(value);
  const tooBig = tooBigProblem(html);
  if (tooBig !== null) return add(c, field, tooBig);
  if (hasHiddenCharacter(html)) {
    return add(c, field, OWN_EMAIL_TEXT.characters);
  }
  return html;
}

/**
 * The emails the owner wrote, in email order; one with neither a subject nor
 * HTML is left out. Their shape and size only: what an email says is never
 * checked here, because every stored draft passes through on every read.
 */
function readOwnEmails(c: Collector, value: unknown): OwnEmails | null {
  if (value === undefined) return {};
  if (!isRecord(value)) return add(c, FORM_FIELD, TEXT.form);
  const before = c.problems.length;
  const emails: Partial<Record<EmailId, OwnEmail>> = {};
  for (const id of OWN_EMAIL_IDS) {
    const raw = value[id];
    if (raw === undefined) continue;
    if (!isRecord(raw)) {
      add(c, ownEmailField(id, "html"), TEXT.notText);
      continue;
    }
    const subject = readOwnSubject(
      c,
      raw.subject,
      ownEmailField(id, "subject"),
    );
    const html = readOwnHtml(c, raw.html, ownEmailField(id, "html"));
    if (subject === null || html === null) continue;
    if (subject !== "" || html !== "") emails[id] = { subject, html };
  }
  return c.problems.length > before ? null : emails;
}

/** A problem W1's readCampaignConfig found, against the closest field. */
function fromW1Problem(problem: string): DraftProblem {
  const colon = problem.indexOf(": ");
  const name = colon < 0 ? problem : problem.slice(0, colon);
  const rule = colon < 0 ? "" : problem.slice(colon + 2);
  switch (name) {
    case SETTINGS.startsAt:
      if (/quarter hour/.test(rule)) {
        return { field: "time", message: TEXT.timeQuarter };
      }
      return {
        field: /session time/.test(rule) ? "time" : "date",
        message: TEXT.start,
      };
    case SETTINGS.meetingUrl:
      return { field: "zoomUrl", message: TEXT.zoomPath };
    case SETTINGS.replayUrl:
      return { field: "replayUrl", message: TEXT.replayHost };
    case SETTINGS.offerEndsAt:
      return {
        field: "offerEndsDate",
        message: /after the last session ends/.test(rule)
          ? TEXT.offerAfterSession
          : TEXT.offerEnd,
      };
    case SETTINGS.offerCode:
      return {
        field: "offerCode",
        message: /without/.test(rule) ? TEXT.codeNeedsOffer : TEXT.codePattern,
      };
    case "campaign definition":
      if (/duration/.test(rule)) {
        return { field: "durationMinutes", message: TEXT.duration };
      }
      if (/session times/.test(rule)) {
        return { field: "time", message: TEXT.time };
      }
      if (/tags/.test(rule)) return { field: "date", message: TEXT.tags };
      break;
    default:
      break;
  }
  // W1's problems name a setting and a rule, never a value.
  return { field: FORM_FIELD, message: fill(TEXT.other, { problem }) };
}

/** W1's own campaign check on the event and settings the draft makes. */
function w1Problems(draft: ManagerDraft): DraftProblem[] {
  const config = readCampaignConfig(
    toSettings(draft),
    campaignFor(toWebinarEvent(draft)),
  );
  if (config.kind === "ready") return [];
  if (config.kind === "dormant")
    return [{ field: "date", message: TEXT.start }];
  const problems: DraftProblem[] = [];
  for (const found of config.problems.map(fromW1Problem)) {
    if (
      !problems.some(
        (p) => p.field === found.field && p.message === found.message,
      )
    ) {
      problems.push(found);
    }
  }
  return problems.length > 0
    ? problems
    : [{ field: FORM_FIELD, message: TEXT.start }];
}

/**
 * The draft checked and normalised (every string trimmed, links as W1
 * reads them, empty list inputs left out), or every problem found. Shape
 * and limits first; only a well-formed draft goes on to W1's campaign
 * check. Unknown keys are dropped: the result is built field by field.
 */
export function validateDraft(draft: unknown, now: Date): DraftValidation {
  const c: Collector = { problems: [], example: exampleDate(now) };
  const unreadable: DraftValidation = {
    ok: false,
    problems: [{ field: FORM_FIELD, message: TEXT.form }],
  };
  if (!isRecord(draft) || !isRecord(draft.words)) return unreadable;
  const rawPage = draft.words.page;
  const rawOffer = draft.words.offer;
  if (!isRecord(rawPage) || !isRecord(rawOffer)) return unreadable;
  if (draft.version !== MANAGER_VERSION) add(c, VERSION_FIELD, TEXT.version);

  const date = readSessionDate(c, draft.date);
  const time = readStartTime(c, draft.time);
  const durationMinutes = readDuration(c, draft.durationMinutes);
  const zoomUrl = readZoomUrl(c, draft.zoomUrl);
  const replayUrl = readReplayUrl(c, draft.replayUrl, zoomUrl);
  const offer = readOffer(c, draft);
  const email02At = readEmail02(c, draft.email02At, date, time);
  const offerSet = [draft.offerEndsDate, draft.offerEndsTime].some(
    (value) => typeof value === "string" && value.trim() !== "",
  );
  const start = date !== null && time !== null ? wallMinutes(date, time) : null;
  const end =
    start !== null && durationMinutes !== null ? start + durationMinutes : null;
  const offerEnd =
    offer !== null && offer.endsDate !== ""
      ? wallMinutes(offer.endsDate, offer.endsTime)
      : null;
  const later = readLaterSends(c, draft, {
    start,
    end,
    offerSet,
    offerEnd:
      offerEnd !== null && end !== null && offerEnd > end ? offerEnd : null,
  });
  const page = readPage(c, rawPage);
  const offerWords = readOfferWords(c, rawOffer, offerSet);
  const emails = readOwnEmails(c, draft.emails);

  if (
    c.problems.length > 0 ||
    date === null ||
    time === null ||
    durationMinutes === null ||
    zoomUrl === null ||
    replayUrl === null ||
    offer === null ||
    email02At === null ||
    later === null ||
    page === null ||
    offerWords === null ||
    emails === null
  ) {
    return { ok: false, problems: c.problems };
  }

  const checked: ManagerDraft = {
    version: MANAGER_VERSION,
    date,
    time,
    durationMinutes,
    zoomUrl,
    replayUrl,
    offerEndsDate: offer.endsDate,
    offerEndsTime: offer.endsTime,
    offerCode: offer.code,
    email02At,
    email05At: later.email05At,
    email06At: later.email06At,
    email07At: later.email07At,
    words: { page, offer: offerWords },
    ...(Object.keys(emails).length > 0 ? { emails } : {}),
  };
  const w1 = w1Problems(checked);
  return w1.length > 0
    ? { ok: false, problems: w1 }
    : { ok: true, draft: checked };
}
