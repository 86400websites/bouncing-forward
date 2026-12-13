import { campaignFor, SETTINGS } from "./campaign";
import {
  OFFER_CODE_MAX,
  parseOffsetDateTime,
  readCampaignConfig,
  type Env,
} from "./config";
import { COPY, fill } from "./copy";
import {
  emailLinks,
  framedEmail,
  ownEmailProblems,
  ownSubjectProblems,
  renderEmails,
  type RenderedEmail,
} from "./email-render";
import { EVENT, type WebinarEvent } from "./event";
import { clearCampaignCache, isManagerMode } from "./event-source";
import * as mailchimp from "./mailchimp-manager";
import { MANAGER_COPY } from "./manager-copy";
import {
  draftFromEvent,
  eventIdOf,
  MANAGER_VERSION,
  toSettings,
  toWebinarEvent,
  validateDraft,
  WORD_LIMITS,
  type ManagerDraft,
} from "./manager-model";
import {
  createEvent,
  listEvents,
  markPrepared,
  ownEmailsFit,
  publishEvent,
  readEvent,
  readLive,
  saveDraft,
  switchOff,
  type ManagerStoreDeps,
} from "./manager-store";
import { ownEmailNotes } from "./own-email-help";
import {
  normaliseOwnHtml,
  OWN_EMAIL_IDS,
  OWN_EMAIL_TEXT,
  OWN_HTML_MAX_KB,
  OWN_SUBJECT_MAX,
  ownEmailField,
  utf8Bytes,
  wordList,
  type OwnEmail,
  type OwnEmailPart,
  type OwnEmails,
} from "./own-emails";
import { REPORT_COPY } from "./report-copy";
import { SESSION_COOKIE, verifySession } from "./report-crypto";
import { readReportAccess, readStoreSettings } from "./report-settings";
import { MARKER_PATTERN, readCounts, resetPeriod } from "./report-store";
import { buildReportTable, formatCount } from "./report-view";
import {
  EMAIL_NAMES,
  formatLocalDate,
  formatLocalTime,
  type EmailId,
} from "./timing";
import { buildLandingView, type LandingView } from "./view";

/**
 * W3 Webinar Manager — what the private page /report/webinar shows and every
 * change it can make, as plain functions of injected settings, fetch and
 * clock (`deps: { env, fetch, now }`), so they can be tested without
 * Next.js. The page and its server actions (src/app/report/webinar/) only
 * check the session, wire process.env, fetch and the clock, and show what
 * these return.
 *
 * Sessions: these functions check nothing about them. Every server action
 * checks the report session itself (readManagerAccess) before it calls one.
 *
 * The rules (docs: SPEC-W3 §3f):
 * - Only drafts that pass validateDraft are ever stored, published or used
 *   for Mailchimp (the store re-validates every stored draft it reads).
 * - An email the owner wrote (own-emails.ts, W4) is saved only when it holds
 *   what every webinar email must and leads nowhere else (ownEmailFindings).
 *   It replaces the standard one in the preview, in Mailchimp and in the file
 *   for email 01. A new webinar starts without any: last time's words and
 *   dates must never go out again by themselves.
 * - Every draft write names the revision the page showed: a newer save
 *   elsewhere makes it "stale" and nothing is written.
 * - The date names the webinar (`webinar-YYYY-MM-DD`, also the Mailchimp
 *   tag namespace), so it never changes in place: a new date is a new
 *   webinar. The start time can change until Mailchimp is prepared; from
 *   then on it is locked too.
 * - Publishing needs the owner's tick and the revision the page showed; it
 *   makes the webinar the live one, and this server instance forgets its
 *   cached campaign at once (other instances within 30 s). Mailchimp never
 *   hears of it: the answer names what this publish changed in the emails and
 *   what to do about it there (afterPublish, W4).
 * - Mailchimp is used only where it is allowed (VERCEL_ENV "production", or
 *   BF_MANAGER_MAILCHIMP "on"). Prepare and schedule work only for the live
 *   webinar, in manager mode, from its published words, with no unpublished
 *   changes; prepare locks the start time in the database before anything
 *   reaches Mailchimp; schedule needs that lock. Unschedule and the status
 *   check need only a published webinar.
 * - "Clear the previous webinar's numbers" is W2's reset, for an earlier
 *   published webinar only, with the period marker the page showed.
 *
 * Answers are fixed words from manager-copy.ts. Problems name fields and
 * rules, never a value. Logs name a step and an error type only.
 *
 * Server-side only: this module reads the report's password, secret and
 * database key through report-settings.ts. Never import it from a client
 * component (client components import its types only).
 */

// ── Paths and settings ───────────────────────────────────────────────────

export const MANAGER_PATH = "/report/webinar";
export const MANAGER_PREVIEW_PATH = "/report/webinar/preview";
export const REPORT_PAGE_PATH = "/report";
/** The public landing page. */
const LANDING_PATH = "/conversation";

/** SAST: the webinar's own zone. IST: India Standard Time, shown beside it. */
export const SAST_ZONE = "Africa/Johannesburg";
export const IST_ZONE = "Asia/Kolkata";

const EVENT_ID_PATTERN = /^webinar-\d{4}-\d{2}-\d{2}$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;
const REVISION_PATTERN = /^[1-9]\d{0,15}$/;
/** A Cookie header longer than this is not searched for a session (as W2). */
const MAX_COOKIE_HEADER_LENGTH = 65_536;
/** At most this many session cookies are checked (as W2). */
const MAX_SESSION_CANDIDATES = 4;
/** More values than this for one field are never read. */
const MAX_VALUES_PER_FIELD = 50;
/** The words' limits, from manager-model.ts (the form's counters). */
const LIMITS = WORD_LIMITS;

/** Form field names: the draft's own keys, words as dotted paths. */
export const FIELD = {
  event: "event",
  revision: "revision",
  confirm: "confirm",
  marker: "marker",
  working: "working",
  emails: "emails",
  source: "source",
  date: "date",
  time: "time",
  durationMinutes: "durationMinutes",
  zoomUrl: "zoomUrl",
  replayUrl: "replayUrl",
  offerEndsDate: "offerEndsDate",
  offerEndsTime: "offerEndsTime",
  offerCode: "offerCode",
  email02At: "email02At",
  email05At: "email05At",
  email06At: "email06At",
  email07At: "email07At",
} as const;

/** "source" value of the "bring in the current webinar" button. */
export const SITE_SOURCE = "site";

const PAGE_TEXT_KEYS = [
  "eyebrow",
  "headline",
  "subheadline",
  "host",
  "hostLine",
  "getHeading",
  "coverHeading",
  "formHeading",
  "submit",
  "closingHeading",
  "closingBody",
] as const;
const PAGE_LIST_KEYS = ["get", "cover"] as const;
const OFFER_KEYS = ["heading", "body", "cta"] as const;

export function pageWordField(key: string): string {
  return `words.page.${key}`;
}

export function offerWordField(key: string): string {
  return `words.offer.${key}`;
}

/** The one line about links that each own email's box carries. */
const LINK_NOTES: Readonly<Record<EmailId, string>> = {
  "01": MANAGER_COPY.emails.linksJoinCalendar,
  "02": MANAGER_COPY.emails.linksJoinCalendar,
  "03": MANAGER_COPY.emails.linksJoin,
  "04": MANAGER_COPY.emails.linksJoin,
  "05": MANAGER_COPY.emails.linksReplayOffer,
  "06": MANAGER_COPY.emails.linksOfferReplay,
  "07": MANAGER_COPY.emails.linksOfferReplay,
};
/** These go out only while an offer is set (timing.ts emailPlan). */
const OFFER_EMAILS: ReadonlySet<EmailId> = new Set(["06", "07"]);

// ── Deps, mode and permissions ────────────────────────────────────────────

export type ManagerDeps = {
  readonly env: Env;
  readonly fetch: typeof fetch;
  readonly now: () => Date;
};

export type ManagerMode = "classic" | "manager";

/** Manager mode only when BF_WEBINAR_MANAGER is "on" (event-source.ts's rule). */
export function managerModeOf(env: Env): ManagerMode {
  return isManagerMode(env) ? "manager" : "classic";
}

/**
 * Whether this deployment may use Mailchimp (mailchimp-manager.ts's rule):
 * Production, or BF_MANAGER_MAILCHIMP "on", so a Preview never writes to
 * the shared live audience by accident.
 */
export function mailchimpAllowed(env: Env): boolean {
  return mailchimp.mailchimpAvailability(env).allowed;
}

function managerStore(deps: ManagerDeps): ManagerStoreDeps | null {
  const store = readStoreSettings(deps.env);
  return store === null ? null : { store, fetch: deps.fetch };
}

/**
 * The settings a webinar runs with in manager mode, as event-source.ts
 * builds them: this process's settings without its BF_WEBINAR_* values
 * (the BF_WEBINAR_MANAGER switch stays), plus the draft's own (toSettings).
 */
export function settingsForDraft(env: Env, draft: ManagerDraft): Env {
  const settings: Record<string, string | undefined> = {};
  for (const [name, value] of Object.entries(env)) {
    if (name.startsWith("BF_WEBINAR_") && name !== SETTINGS.manager) continue;
    settings[name] = value;
  }
  for (const [name, value] of Object.entries(toSettings(draft))) {
    if (value !== undefined) settings[name] = value;
  }
  return settings;
}

// ── Sessions ──────────────────────────────────────────────────────────────

export type ManagerAccess =
  | { readonly kind: "off" }
  | { readonly kind: "signed-out" }
  | { readonly kind: "signed-in" };

/** Every bf_report_session value in a Cookie header, at most a few (as W2). */
function sessionTokens(cookieHeader: string | null | undefined): string[] {
  if (
    typeof cookieHeader !== "string" ||
    cookieHeader.length > MAX_COOKIE_HEADER_LENGTH
  ) {
    return [];
  }
  const tokens: string[] = [];
  for (const part of cookieHeader.split(";")) {
    const equals = part.indexOf("=");
    if (equals < 0 || part.slice(0, equals).trim() !== SESSION_COOKIE) {
      continue;
    }
    tokens.push(part.slice(equals + 1).trim());
    if (tokens.length >= MAX_SESSION_CANDIDATES) break;
  }
  return tokens;
}

/**
 * The /report session, checked exactly as W2 checks it: "off" when a report
 * setting is missing or weak (nothing read), "signed-in" only for a cookie
 * made with this secret and this password that has not expired.
 */
export function readManagerAccess(
  env: Env,
  cookieHeader: string | null | undefined,
  now: Date,
): ManagerAccess {
  const access = readReportAccess(env);
  if (access.kind !== "ready") return { kind: "off" };
  const valid = sessionTokens(cookieHeader).some((token) =>
    verifySession(access.secret, access.password, token, now),
  );
  return valid ? { kind: "signed-in" } : { kind: "signed-out" };
}

// ── Answers ───────────────────────────────────────────────────────────────

export type Tone = "success" | "error" | "info";

/** A problem shown next to its form field (or in the list when none fits). */
export type FieldProblem = { readonly field: string; readonly message: string };

/** One line of a Mailchimp step-by-step report. */
export type ReportLine = {
  readonly tone: "ok" | "warn" | "problem" | "info";
  readonly text: string;
};

/** What every action answers; the page shows it in a live region. */
export type ActionResult = {
  readonly ok: boolean;
  readonly tone: Tone;
  readonly message: string;
  /** Problems next to their fields (save draft, new webinar). */
  readonly problems?: readonly FieldProblem[];
  /** The draft's new revision after a save. */
  readonly revision?: number;
  /** The webinar an action created (new webinar, bring in). */
  readonly eventId?: string;
  /** Where to open it. */
  readonly href?: string;
  /** Mailchimp: what happened, step by step. */
  readonly lines?: readonly ReportLine[];
  /** Mailchimp: each email's state, by email id ("02" … "07"). */
  readonly statuses?: Readonly<Record<string, string>>;
};

function success(
  message: string,
  extra: Omit<ActionResult, "ok" | "tone" | "message"> = {},
): ActionResult {
  return { ok: true, tone: "success", message, ...extra };
}

function failure(
  message: string,
  extra: Omit<ActionResult, "ok" | "tone" | "message"> = {},
): ActionResult {
  return { ok: false, tone: "error", message, ...extra };
}

/** The answer when the session check in the action fails. */
export function signedOutResult(): ActionResult {
  return failure(MANAGER_COPY.errors.signedOut);
}

const storeReadFailed = () => failure(MANAGER_COPY.errors.storeRead);
const storeWriteFailed = () => failure(MANAGER_COPY.errors.storeWrite);
const invalidRequest = () => failure(MANAGER_COPY.errors.invalidRequest);
const missingEvent = () => failure(MANAGER_COPY.errors.missing);
const confirmNeeded = () =>
  failure(MANAGER_COPY.errors.confirm, {
    problems: [{ field: FIELD.confirm, message: MANAGER_COPY.errors.confirm }],
  });

function errorType(error: unknown): string {
  return error instanceof Error ? error.name : typeof error;
}

/** Runs one action; anything unexpected is a calm error, logged by type. */
async function guarded(
  step: string,
  work: () => Promise<ActionResult>,
): Promise<ActionResult> {
  try {
    return await work();
  } catch (error) {
    console.error(`[manager] ${step} unexpected error:`, errorType(error));
    return failure(MANAGER_COPY.errors.unexpected);
  }
}

// ── Form fields ───────────────────────────────────────────────────────────

/**
 * A submitted form as plain data: each name → its values in order (a
 * FormData's getAll). The actions build it; tests pass objects.
 */
export type FormFields = Readonly<
  Record<string, string | readonly string[] | undefined>
>;

function valuesOf(fields: FormFields, name: string): string[] {
  if (!Object.prototype.hasOwnProperty.call(fields, name)) return [];
  const value: unknown = fields[name];
  if (typeof value === "string") return [value];
  if (!Array.isArray(value)) return [];
  return value
    .slice(0, MAX_VALUES_PER_FIELD)
    .filter((item): item is string => typeof item === "string");
}

function one(fields: FormFields, name: string): string {
  return valuesOf(fields, name)[0] ?? "";
}

function present(fields: FormFields, name: string): boolean {
  return valuesOf(fields, name).length > 0;
}

function confirmed(fields: FormFields): boolean {
  return one(fields, FIELD.confirm) === "yes";
}

function eventIdIn(fields: FormFields, name: string = FIELD.event) {
  const value = one(fields, name).trim();
  return EVENT_ID_PATTERN.test(value) ? value : null;
}

function revisionIn(fields: FormFields): number | null {
  const value = one(fields, FIELD.revision).trim();
  if (!REVISION_PATTERN.test(value)) return null;
  const revision = Number(value);
  return Number.isSafeInteger(revision) ? revision : null;
}

/**
 * The emails the owner wrote, as the form holds them: normalised, and an
 * empty one left out. A form without their boxes (a page opened before this
 * version of the site) keeps the saved ones.
 */
function ownEmailsFromFields(
  fields: FormFields,
  base: ManagerDraft,
): OwnEmails {
  const emails: Partial<Record<EmailId, OwnEmail>> = {};
  for (const id of OWN_EMAIL_IDS) {
    const read = (part: OwnEmailPart): string => {
      const name = ownEmailField(id, part);
      return present(fields, name)
        ? one(fields, name)
        : (base.emails?.[id]?.[part] ?? "");
    };
    const subject = read("subject").trim();
    const html = normaliseOwnHtml(read("html"));
    if (subject !== "" || html !== "") emails[id] = { subject, html };
  }
  return emails;
}

/**
 * The draft the form describes, before validation (validateDraft trims,
 * reads the length's digits and leaves empty list inputs out, numbering
 * list items as the form showed them). The date always comes from the
 * stored draft (it names the webinar); the time too while it is locked.
 */
function draftFromFields(
  fields: FormFields,
  base: ManagerDraft,
  timeLocked: boolean,
): Readonly<Record<string, unknown>> & { readonly emails: OwnEmails } {
  const page: Record<string, unknown> = {};
  for (const key of PAGE_TEXT_KEYS) page[key] = one(fields, pageWordField(key));
  for (const key of PAGE_LIST_KEYS) {
    page[key] = valuesOf(fields, pageWordField(key));
  }
  const offer: Record<string, unknown> = {};
  for (const key of OFFER_KEYS) offer[key] = one(fields, offerWordField(key));
  return {
    version: MANAGER_VERSION,
    date: base.date,
    time: timeLocked ? base.time : one(fields, FIELD.time),
    durationMinutes: one(fields, FIELD.durationMinutes),
    // The saved link is never sent to the page, so its box comes back empty:
    // empty keeps the saved link; a typed one replaces it.
    zoomUrl: one(fields, FIELD.zoomUrl).trim() || base.zoomUrl,
    replayUrl: one(fields, FIELD.replayUrl),
    offerEndsDate: one(fields, FIELD.offerEndsDate),
    offerEndsTime: one(fields, FIELD.offerEndsTime),
    offerCode: one(fields, FIELD.offerCode),
    email02At: one(fields, FIELD.email02At),
    email05At: one(fields, FIELD.email05At),
    email06At: one(fields, FIELD.email06At),
    email07At: one(fields, FIELD.email07At),
    words: { page, offer },
    emails: ownEmailsFromFields(fields, base),
  };
}

// ── Small helpers ─────────────────────────────────────────────────────────

/** A JSON value with every object's keys sorted (key order never matters). */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (typeof value === "object" && value !== null) {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      sorted[key] = canonical((value as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return value;
}

/** True when two drafts say exactly the same. */
export function sameDraft(
  a: ManagerDraft | null | undefined,
  b: ManagerDraft | null | undefined,
): boolean {
  if (!a || !b) return false;
  return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
}

/** The SAST instant of a date ("YYYY-MM-DD") and a time ("HH:MM"). */
export function sastInstant(date: string, time: string): Date | null {
  if (!DATE_PATTERN.test(date) || !TIME_PATTERN.test(time)) return null;
  return parseOffsetDateTime(`${date}T${time}:00+02:00`);
}

/** A database time stamp (timestamptz as PostgREST writes it), or null. */
function parseStamp(value: string | null | undefined): Date | null {
  if (typeof value !== "string") return null;
  const match =
    /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}(?::?\d{2})?)$/.exec(
      value.trim(),
    );
  if (!match) return null;
  const [, date, clock, seconds = "00", zone] = match;
  const offset =
    zone === "Z"
      ? "Z"
      : zone.length === 3
        ? `${zone}:00`
        : zone.includes(":")
          ? zone
          : `${zone.slice(0, 3)}:${zone.slice(3)}`;
  return parseOffsetDateTime(`${date}T${clock}:${seconds}${offset}`);
}

function sastLabel(instant: Date): string {
  return fill(MANAGER_COPY.time.sast, {
    date: formatLocalDate(instant, SAST_ZONE),
    time: formatLocalTime(instant, SAST_ZONE),
  });
}

function istLabel(instant: Date): string {
  return fill(MANAGER_COPY.time.ist, {
    date: formatLocalDate(instant, IST_ZONE),
    time: formatLocalTime(instant, IST_ZONE),
  });
}

/** The seat tag that starts journey 01: `<event id>-HHMM`. */
function seatTagOf(draft: ManagerDraft): string {
  const definition = campaignFor(toWebinarEvent(draft));
  return definition.sessions[0]?.seatTag ?? eventIdOf(draft);
}

/** The manager's page on one webinar. */
export function managerHref(eventId: string): string {
  return `${MANAGER_PATH}?event=${eventId}`;
}

function previewHref(eventId: string): string {
  return `${MANAGER_PREVIEW_PATH}?event=${eventId}`;
}

function countPhrase(count: number, singular: string, plural: string): string {
  return count === 1 ? singular : fill(plural, { count: formatCount(count) });
}

// ── The page ──────────────────────────────────────────────────────────────

export type ListItemModel = {
  readonly eventId: string;
  readonly live: boolean;
  readonly published: boolean;
  readonly prepared: boolean;
  /** The webinar the page is showing. */
  readonly shown: boolean;
  readonly href: string;
};

export type InputKind =
  "text" | "textarea" | "url" | "time" | "number" | "date" | "datetime";

export type TextFieldModel = {
  readonly kind: InputKind;
  readonly name: string;
  readonly id: string;
  readonly label: string;
  readonly hint: string | null;
  readonly value: string;
  /** A character limit, shown with a counter; null for none. */
  readonly max: number | null;
  /** Show the IST equivalent of this SAST time under it. */
  readonly ist: boolean;
  /**
   * Show this SAST time, with the date in the box before it, in GMT: the
   * owner's emails give the offer's end in GMT.
   */
  readonly gmt: boolean;
};

export type FieldModel =
  | TextFieldModel
  | {
      readonly kind: "list";
      readonly name: string;
      readonly id: string;
      readonly label: string;
      readonly hint: string | null;
      readonly max: number;
      readonly items: readonly {
        readonly id: string;
        readonly label: string;
        readonly value: string;
      }[];
    };

export type FieldGroupModel = {
  readonly id: string;
  readonly heading: string;
  readonly intro: string | null;
  readonly fields: readonly FieldModel[];
};

/** The boxes for one of the seven emails (W4). */
export type OwnEmailModel = {
  readonly id: string;
  /** "Email 01: You’re in". */
  readonly title: string;
  /** Which links the email must have, in one line. */
  readonly links: string;
  /** What else the owner must do before it goes out, or null. */
  readonly note: string | null;
  readonly subject: TextFieldModel;
  readonly html: TextFieldModel;
};

export type OwnEmailsModel = {
  readonly id: string;
  readonly heading: string;
  readonly intro: string;
  /** The most one email's HTML may hold, in KB (1,000 bytes). */
  readonly maxKb: number;
  readonly emails: readonly OwnEmailModel[];
};

export type DraftFormModel = {
  readonly eventId: string;
  readonly revision: number;
  readonly intro: string;
  /** "2026-12-04", for the start time in other zones. */
  readonly date: string;
  /** "Friday 4 December 2026": shown, never edited. */
  readonly dateText: string;
  /** Set while the start time is locked (the words to show instead of the field). */
  readonly timeLocked: string | null;
  readonly details: readonly FieldModel[];
  readonly words: readonly FieldGroupModel[];
  readonly emails: OwnEmailsModel;
};

export type PublishModel = {
  readonly eventId: string;
  readonly revision: number;
  readonly state: "never" | "up-to-date" | "changes";
  readonly stateText: string;
  /** A warning when another webinar is live and publishing replaces it. */
  readonly replaces: string | null;
  /** What has to be ready before this webinar goes live, or null. */
  readonly reminder: string | null;
  readonly previewHref: string;
};

export type EmailRowModel = {
  readonly id: string;
  readonly label: string;
  readonly subject: string;
  readonly audience: string;
  readonly sast: string;
  readonly ist: string;
  readonly journey: boolean;
  /** "Waits for the replay link", or null. */
  readonly note: string | null;
};

export type MailchimpModel = {
  readonly eventId: string;
  /** Why Mailchimp can't be used at all here, or null. */
  readonly unavailable: string | null;
  /** Why prepare and schedule can't run now, or null. */
  readonly blocked: string | null;
  /** Why unschedule and the check can't run now, or null. */
  readonly readBlocked: string | null;
  readonly caption: string;
  readonly rows: readonly EmailRowModel[];
  /** Problems building the emails from the published words. */
  readonly problems: readonly string[];
  /**
   * What can be unscheduled: always all six campaign emails once there is a
   * published webinar, because 06 and 07 can still be scheduled in Mailchimp
   * after the offer they belong to was taken away.
   */
  readonly unschedule: readonly {
    readonly id: string;
    readonly label: string;
  }[];
  /** When the published words were published ("" for never). */
  readonly publishedAt: string;
};

export type Email01Model =
  | {
      readonly kind: "ready";
      readonly subject: string;
      readonly tag: string;
      readonly flowName: string;
      readonly html: string;
      readonly fileName: string;
      readonly downloadHref: string;
      /** The saved draft differs from the published words. */
      readonly fromDraft: boolean;
    }
  | { readonly kind: "problems"; readonly problems: readonly string[] };

export type WorkingModel = {
  readonly eventId: string;
  readonly draftForm: DraftFormModel;
  readonly publish: PublishModel;
  readonly mailchimp: MailchimpModel;
  readonly email01: Email01Model;
};

export type StatusModel = {
  readonly mode: ManagerMode;
  readonly modeText: string;
  readonly stateText: string;
  readonly sinceText: string | null;
  readonly publicUrl: string;
  /** A webinar is current in the manager, so it can be switched off. */
  readonly canSwitchOff: boolean;
  readonly switchOffNote: string | null;
  readonly list: readonly ListItemModel[];
};

export type NewWebinarModel = {
  /** "site" (no webinar yet: words from the site) or the shown webinar's id. */
  readonly source: string;
  readonly first: boolean;
  readonly body: string;
  readonly time: string;
  /**
   * The Zoom box's hint. The box starts empty: no Zoom link is ever sent to
   * the page, and an empty box keeps the shown webinar's (or the site's).
   */
  readonly zoomHint: string;
};

export type ClearModel =
  | { readonly kind: "none"; readonly text: string }
  | { readonly kind: "failed"; readonly text: string }
  | {
      readonly kind: "ready";
      readonly eventId: string;
      readonly working: string;
      readonly marker: string;
      readonly summary: string;
      readonly confirmLabel: string;
    };

export type ManagerView =
  /** The store settings are missing (the report would be off too). */
  | { readonly kind: "unavailable" }
  /** The store did not answer usably: nothing to show. */
  | { readonly kind: "failed" }
  | {
      readonly kind: "ready";
      readonly mode: ManagerMode;
      readonly status: StatusModel;
      /** null: no webinar in the manager yet. */
      readonly working: WorkingModel | null;
      readonly newWebinar: NewWebinarModel;
      readonly clear: ClearModel;
    };

export type ManagerViewOptions = {
  /** `?event=` from the address; ignored unless it names a listed webinar. */
  readonly eventId?: string | null;
  /** The site's address (SITE_URL), for the public page link. */
  readonly siteUrl: string;
};

type Row = {
  readonly eventId: string;
  readonly draft: ManagerDraft;
  readonly published: ManagerDraft | null;
  readonly revision: number;
  readonly preparedAt: string | null;
  readonly publishedAt: string | null;
};

type Summary = {
  readonly eventId: string;
  readonly hasPublished: boolean;
  readonly preparedAt: string | null;
  readonly current: boolean;
};

/** The listed webinars, newest first, or null when the store failed. */
async function readList(store: ManagerStoreDeps): Promise<Summary[] | null> {
  const listed = await listEvents(store);
  if (listed.kind !== "ok") return null;
  return listed.events.map((item) => ({
    eventId: item.eventId,
    hasPublished: item.hasPublished,
    preparedAt: item.preparedAt,
    current: item.current,
  }));
}

function pickShown(list: readonly Summary[], requested: string | null) {
  if (requested && list.some((item) => item.eventId === requested)) {
    return requested;
  }
  return list[0]?.eventId ?? null;
}

function textField(
  name: string,
  label: string,
  value: string,
  options: {
    kind?: InputKind;
    hint?: string | null;
    max?: number | null;
    ist?: boolean;
    gmt?: boolean;
  } = {},
): TextFieldModel {
  return {
    kind: options.kind ?? "text",
    name,
    id: `manager-${name.replace(/\./g, "-")}`,
    label,
    hint: options.hint ?? null,
    value,
    max: options.max ?? null,
    ist: options.ist ?? false,
    gmt: options.gmt ?? false,
  };
}

function listField(
  key: (typeof PAGE_LIST_KEYS)[number],
  label: string,
  itemLabel: string,
  items: readonly string[],
): FieldModel {
  const name = pageWordField(key);
  const id = `manager-${name.replace(/\./g, "-")}`;
  return {
    kind: "list",
    name,
    id,
    label,
    hint: MANAGER_COPY.words.listHint,
    max: LIMITS.listItem,
    items: Array.from({ length: LIMITS.listItems.max }, (_, index) => ({
      id: `${id}-${index + 1}`,
      label: fill(itemLabel, { n: String(index + 1) }),
      value: items[index] ?? "",
    })),
  };
}

/**
 * The boxes for the seven emails: what the owner wrote (empty: the standard
 * email), the standard subject in each subject's hint, and the one line about
 * links, filled with the site's own addresses.
 */
function ownEmailsModel(
  deps: ManagerDeps,
  draft: ManagerDraft,
  now: Date,
): OwnEmailsModel {
  const e = MANAGER_COPY.emails;
  const event = toWebinarEvent(draft);
  const links = emailLinks(event);
  const standard = renderEmails(event, settingsForDraft(deps.env, draft), now);
  const subjectOf = (id: EmailId): string | undefined =>
    standard.ok
      ? standard.emails.find((email) => email.id === id)?.subject
      : undefined;
  return {
    id: "manager-emails",
    heading: e.heading,
    intro: e.intro,
    maxKb: OWN_HTML_MAX_KB,
    emails: OWN_EMAIL_IDS.map((id) => {
      const subject = subjectOf(id);
      return {
        id,
        title: fill(MANAGER_COPY.preview.emailTitle, {
          id,
          name: EMAIL_NAMES[id],
        }),
        links: fill(LINK_NOTES[id], links),
        note:
          id === "01"
            ? e.byHand
            : OFFER_EMAILS.has(id) && draft.offerEndsDate === ""
              ? e.offerOnly
              : null,
        subject: textField(
          ownEmailField(id, "subject"),
          e.subject,
          draft.emails?.[id]?.subject ?? "",
          {
            hint: subject
              ? fill(e.subjectHint, { subject })
              : e.subjectHintPlain,
            max: OWN_SUBJECT_MAX,
          },
        ),
        html: textField(
          ownEmailField(id, "html"),
          e.html,
          draft.emails?.[id]?.html ?? "",
          { kind: "textarea", hint: e.htmlHint },
        ),
      };
    }),
  };
}

function draftFormModel(
  deps: ManagerDeps,
  row: Row,
  now: Date,
): DraftFormModel {
  const { draft } = row;
  const d = MANAGER_COPY.details;
  const w = MANAGER_COPY.words;
  const locked = row.preparedAt !== null;
  const start = sastInstant(draft.date, draft.time);
  const details: FieldModel[] = [];
  if (!locked) {
    details.push(
      textField(FIELD.time, d.time, draft.time, {
        kind: "time",
        hint: row.published === null ? d.timeHint : d.timeHintPublished,
        ist: true,
      }),
    );
  }
  details.push(
    textField(
      FIELD.durationMinutes,
      d.duration,
      String(draft.durationMinutes),
      {
        kind: "number",
        hint: d.durationHint,
      },
    ),
    // Never the saved link itself: the page only says that one is saved.
    textField(FIELD.zoomUrl, d.zoom, "", {
      kind: "url",
      hint: draft.zoomUrl ? d.zoomSavedHint : d.zoomHint,
    }),
    textField(FIELD.replayUrl, d.replay, draft.replayUrl, {
      kind: "url",
      hint: d.replayHint,
    }),
    textField(FIELD.offerEndsDate, d.offerEndsDate, draft.offerEndsDate, {
      kind: "date",
    }),
    textField(FIELD.offerEndsTime, d.offerEndsTime, draft.offerEndsTime, {
      kind: "time",
      hint: d.offerHint,
      gmt: true,
    }),
    textField(FIELD.offerCode, d.offerCode, draft.offerCode, {
      hint: d.offerCodeHint,
      max: OFFER_CODE_MAX,
    }),
    textField(FIELD.email02At, d.emailTwo, draft.email02At, {
      kind: "datetime",
      hint: d.emailTwoHint,
    }),
    textField(FIELD.email05At, d.emailFive, draft.email05At, {
      kind: "datetime",
      hint: d.emailFiveHint,
    }),
    textField(FIELD.email06At, d.emailSix, draft.email06At, {
      kind: "datetime",
      hint: d.emailSixHint,
    }),
    textField(FIELD.email07At, d.emailSeven, draft.email07At, {
      kind: "datetime",
      hint: d.emailSevenHint,
    }),
  );
  const page = draft.words.page;
  const offer = draft.words.offer;
  const pageField = (
    key: (typeof PAGE_TEXT_KEYS)[number],
    label: string,
    kind: InputKind = "text",
    hint: string | null = null,
  ) =>
    textField(pageWordField(key), label, page[key], {
      max: LIMITS.page[key],
      kind,
      hint,
    });
  // An empty heading over filled-in points is the standard one (view.ts).
  const headingHint = (heading: string) => fill(w.headingHint, { heading });
  const offerField = (
    key: (typeof OFFER_KEYS)[number],
    label: string,
    kind: InputKind = "text",
  ) =>
    textField(offerWordField(key), label, offer[key], {
      max: LIMITS.offer[key],
      kind,
    });
  return {
    eventId: row.eventId,
    revision: row.revision,
    intro: fill(d.intro, { id: row.eventId }),
    date: draft.date,
    dateText: start ? formatLocalDate(start, SAST_ZONE) : draft.date,
    timeLocked: locked ? fill(d.timeLocked, { time: draft.time }) : null,
    details,
    words: [
      {
        id: "manager-words-page",
        heading: w.pageHeading,
        intro: null,
        fields: [
          pageField("eyebrow", w.eyebrow),
          pageField("headline", w.headline),
          pageField("subheadline", w.subheadline, "textarea"),
          pageField("host", w.host),
          pageField("hostLine", w.hostLine),
          pageField(
            "getHeading",
            w.getHeading,
            "text",
            headingHint(COPY.landing.getHeading),
          ),
          listField("get", w.getList, w.getItem, page.get),
          pageField(
            "coverHeading",
            w.coverHeading,
            "text",
            headingHint(COPY.landing.coverHeading),
          ),
          listField("cover", w.coverList, w.coverItem, page.cover),
          pageField("formHeading", w.formHeading),
          pageField("submit", w.submit),
          pageField("closingHeading", w.closingHeading),
          pageField("closingBody", w.closingBody, "textarea"),
        ],
      },
      {
        id: "manager-words-offer",
        heading: w.offerHeading,
        intro: w.offerIntro,
        fields: [
          offerField("heading", w.offerTitle),
          offerField("body", w.offerBody, "textarea"),
          offerField("cta", w.offerCta),
        ],
      },
    ],
    emails: ownEmailsModel(deps, draft, now),
  };
}

function publishModel(
  row: Row,
  mode: ManagerMode,
  liveId: string | null,
): PublishModel {
  const p = MANAGER_COPY.publish;
  const publishedAt = parseStamp(row.publishedAt);
  let state: PublishModel["state"];
  let stateText: string;
  if (row.published === null) {
    state = "never";
    stateText = p.never;
  } else if (sameDraft(row.draft, row.published)) {
    state = "up-to-date";
    stateText = publishedAt
      ? fill(p.upToDate, {
          date: formatLocalDate(publishedAt, SAST_ZONE),
          time: formatLocalTime(publishedAt, SAST_ZONE),
        })
      : p.changes;
  } else {
    state = "changes";
    stateText = p.changes;
  }
  return {
    eventId: row.eventId,
    revision: row.revision,
    state,
    stateText,
    replaces:
      liveId !== null && liveId !== row.eventId
        ? fill(p.replacesLive, { live: liveId })
        : null,
    reminder:
      mode === "manager" && liveId !== row.eventId ? p.flowReminder : null,
    previewHref: previewHref(row.eventId),
  };
}

/** The owner's own send time for an email ("" = its planned time). */
function ownSendTime(draft: ManagerDraft, id: string): string {
  switch (id) {
    case "02":
      return draft.email02At;
    case "05":
      return draft.email05At;
    case "06":
      return draft.email06At;
    case "07":
      return draft.email07At;
    default:
      return "";
  }
}

/**
 * The planned send of a campaign email: the owner's own time when set
 * (02, 05, 06 and 07 can be moved; 03 and 04 never).
 */
function plannedSend(email: RenderedEmail, draft: ManagerDraft): Date | null {
  const own = ownSendTime(draft, email.id);
  if (own) return parseOffsetDateTime(`${own}:00+02:00`) ?? email.sendAt;
  return email.sendAt;
}

function audienceOf(email: RenderedEmail, tag: string): string {
  const m = MANAGER_COPY.mailchimp;
  if (email.kind === "journey") return fill(m.audienceJourney, { tag });
  return email.segment === "non-buyers"
    ? m.audienceNonBuyers
    : m.audienceRegistered;
}

/** "02 · See you tomorrow". */
function emailLabel(id: EmailId): string {
  return `${id} · ${EMAIL_NAMES[id]}`;
}

function emailRows(
  emails: readonly RenderedEmail[],
  draft: ManagerDraft,
): EmailRowModel[] {
  const m = MANAGER_COPY.mailchimp;
  const tag = seatTagOf(draft);
  return emails.map((email) => {
    const journey = email.kind === "journey";
    const at = journey ? null : plannedSend(email, draft);
    return {
      id: email.id,
      label: emailLabel(email.id),
      subject: email.subject,
      audience: audienceOf(email, tag),
      sast: at ? sastLabel(at) : m.straightAway,
      ist: at ? istLabel(at) : m.straightAway,
      journey,
      note: email.heldForReplay ? m.waitsForReplay : null,
    };
  });
}

function mailchimpModel(
  deps: ManagerDeps,
  row: Row,
  mode: ManagerMode,
  liveId: string | null,
  now: Date,
): MailchimpModel {
  const m = MANAGER_COPY.mailchimp;
  const unavailable = mailchimpAllowed(deps.env) ? null : m.notAvailable;
  const caption = fill(m.tableCaption, { id: row.eventId });
  if (row.published === null) {
    return {
      eventId: row.eventId,
      unavailable,
      blocked: m.publishFirst,
      readBlocked: m.publishFirst,
      caption,
      rows: [],
      problems: [],
      unschedule: [],
      publishedAt: "",
    };
  }
  const published = row.published;
  const rendered = renderEmails(
    toWebinarEvent(published),
    settingsForDraft(deps.env, published),
    now,
    published.emails,
  );
  const blocked =
    mode !== "manager"
      ? m.classic
      : liveId !== row.eventId
        ? m.notLive
        : !sameDraft(row.draft, published)
          ? m.publishChanges
          : null;
  return {
    eventId: row.eventId,
    unavailable,
    blocked,
    readBlocked: null,
    caption,
    rows: rendered.ok ? emailRows(rendered.emails, published) : [],
    problems: rendered.ok ? [] : [...rendered.problems],
    unschedule: mailchimp.CAMPAIGN_EMAIL_IDS.map((id) => ({
      id,
      label: emailLabel(id),
    })),
    publishedAt: row.publishedAt ?? "",
  };
}

function email01Model(deps: ManagerDeps, row: Row, now: Date): Email01Model {
  const draft = row.draft;
  const rendered = renderEmails(
    toWebinarEvent(draft),
    settingsForDraft(deps.env, draft),
    now,
    draft.emails,
  );
  if (!rendered.ok)
    return { kind: "problems", problems: [...rendered.problems] };
  const email = rendered.emails.find((item) => item.id === "01");
  if (!email) return { kind: "problems", problems: [] };
  return {
    kind: "ready",
    subject: email.subject,
    tag: seatTagOf(draft),
    flowName: fill(MANAGER_COPY.journey.flowName, { id: row.eventId }),
    html: email.html,
    fileName: `${row.eventId}-01-youre-in.html`,
    downloadHref: `data:text/html;charset=utf-8,${encodeURIComponent(email.html)}`,
    fromDraft: row.published !== null && !sameDraft(draft, row.published),
  };
}

function statusModel(
  mode: ManagerMode,
  live: { eventId: string; publishedAt: string } | null,
  list: readonly Summary[],
  shown: string | null,
  siteUrl: string,
): StatusModel {
  const s = MANAGER_COPY.status;
  const since = live ? parseStamp(live.publishedAt) : null;
  const stateText =
    mode === "manager"
      ? live
        ? fill(s.live, { id: live.eventId })
        : s.off
      : live
        ? fill(s.classicPublished, { id: live.eventId })
        : s.classicNone;
  let publicUrl = LANDING_PATH;
  try {
    publicUrl = new URL(LANDING_PATH, siteUrl).toString();
  } catch {
    // A relative link still opens the page on this site.
  }
  return {
    mode,
    modeText:
      mode === "manager"
        ? MANAGER_COPY.page.modeManager
        : MANAGER_COPY.page.modeClassic,
    stateText,
    sinceText: since
      ? fill(s.liveSince, {
          date: formatLocalDate(since, SAST_ZONE),
          time: formatLocalTime(since, SAST_ZONE),
        })
      : null,
    publicUrl,
    canSwitchOff: live !== null,
    switchOffNote: mode === "manager" ? null : s.switchOffClassic,
    list: list.map((item) => ({
      eventId: item.eventId,
      live: live !== null && item.eventId === live.eventId,
      published: item.hasPublished,
      prepared: item.preparedAt !== null,
      shown: item.eventId === shown,
      href: managerHref(item.eventId),
    })),
  };
}

/**
 * "The previous" webinar: the newest published webinar EARLIER than the
 * shown one (event IDs are webinar-YYYY-MM-DD, so they sort by date). While
 * the next webinar is being prepared that is usually the live one, which is
 * the reset the owner asked for. Showing an older webinar (?event=) never
 * offers a later one.
 */
function previousOf(list: readonly Summary[], shown: string | null) {
  if (shown === null) return null;
  return (
    list.find((item) => item.hasPublished && item.eventId < shown)?.eventId ??
    null
  );
}

async function clearModel(
  deps: ManagerDeps,
  list: readonly Summary[],
  shown: string | null,
): Promise<ClearModel> {
  const c = MANAGER_COPY.clear;
  const previous = previousOf(list, shown);
  if (previous === null || shown === null) {
    return { kind: "none", text: c.none };
  }
  const store = readStoreSettings(deps.env);
  const counts = store
    ? await readCounts({ store, fetch: deps.fetch }, previous)
    : ({ kind: "failed" } as const);
  if (counts.kind !== "ok") {
    return { kind: "failed", text: fill(c.loadFailed, { id: previous }) };
  }
  const { total } = buildReportTable(counts.counts);
  return {
    kind: "ready",
    eventId: previous,
    working: shown,
    marker: counts.counts.marker,
    summary: fill(c.body, {
      visits: countPhrase(
        total.visits,
        REPORT_COPY.counts.visitOne,
        REPORT_COPY.counts.visitMany,
      ),
      registrations: countPhrase(
        total.registrations,
        REPORT_COPY.counts.registrationOne,
        REPORT_COPY.counts.registrationMany,
      ),
      id: previous,
    }),
    confirmLabel: fill(c.confirm, { id: previous }),
  };
}

/**
 * Everything the manager page shows, read fresh on every request: the
 * mode, the live webinar, the list, the webinar shown (the one `?event=`
 * names, else the newest), its form, publish state, Mailchimp table and
 * email 01, the new-webinar form and the previous webinar's numbers.
 */
export async function loadManagerView(
  deps: ManagerDeps,
  options: ManagerViewOptions,
): Promise<ManagerView> {
  try {
    const store = managerStore(deps);
    if (store === null) return { kind: "unavailable" };
    const now = deps.now();
    const mode = managerModeOf(deps.env);
    const [liveRead, list] = await Promise.all([
      readLive(store),
      readList(store),
    ]);
    if (liveRead.kind !== "ok" || list === null) return { kind: "failed" };
    const live = liveRead.live
      ? {
          eventId: liveRead.live.eventId,
          publishedAt: liveRead.live.publishedAt,
        }
      : null;
    const requested =
      typeof options.eventId === "string" &&
      EVENT_ID_PATTERN.test(options.eventId)
        ? options.eventId
        : null;
    const shown = pickShown(list, requested);
    let working: WorkingModel | null = null;
    let row: Row | null = null;
    if (shown !== null) {
      const read = await readEvent(store, shown);
      if (read.kind !== "ok") return { kind: "failed" };
      row = read.row;
    }
    if (row !== null) {
      working = {
        eventId: row.eventId,
        draftForm: draftFormModel(deps, row, now),
        publish: publishModel(row, mode, live?.eventId ?? null),
        mailchimp: mailchimpModel(deps, row, mode, live?.eventId ?? null, now),
        email01: email01Model(deps, row, now),
      };
    }
    const shownId = row?.eventId ?? null;
    return {
      kind: "ready",
      mode,
      status: statusModel(mode, live, list, shownId, options.siteUrl),
      working,
      newWebinar: {
        source: shownId ?? SITE_SOURCE,
        first: shownId === null,
        body: shownId
          ? fill(MANAGER_COPY.newWebinar.body, { id: shownId })
          : MANAGER_COPY.newWebinar.bodyFirst,
        time: row?.draft.time ?? "",
        zoomHint: shownId
          ? fill(MANAGER_COPY.newWebinar.zoomHint, { id: shownId })
          : MANAGER_COPY.newWebinar.zoomHintFirst,
      },
      clear: await clearModel(deps, list, shownId),
    };
  } catch (error) {
    console.error("[manager] load unexpected error:", errorType(error));
    return { kind: "failed" };
  }
}

// ── The preview ───────────────────────────────────────────────────────────

export type OpenLandingView = Extract<LandingView, { kind: "open" }>;

export type PreviewEmailModel = {
  readonly id: string;
  readonly title: string;
  readonly frameTitle: string;
  readonly subject: string;
  readonly preview: string;
  readonly audience: string;
  readonly sends: string;
  /** Whose email it is: the standard one, or the owner's own HTML. */
  readonly source: string;
  /** Advice about the owner's own HTML (own-email-help.ts). */
  readonly notes: readonly string[];
  readonly html: string;
  /** The same email for the preview's frame, where no link opens. */
  readonly frame: string;
};

export type ManagerPreview =
  | { readonly kind: "failed" }
  | { readonly kind: "none" }
  | {
      readonly kind: "ready";
      readonly eventId: string;
      readonly bannerText: string;
      /** The session has started: the open page is shown as it was before. */
      readonly started: boolean;
      readonly landing: OpenLandingView | null;
      readonly landingProblems: readonly string[];
      readonly emails: readonly PreviewEmailModel[];
      readonly emailProblems: readonly string[];
    };

/**
 * The saved draft of the webinar `?event=` names (else the newest) as the
 * landing page would show it while registration is open, and its emails.
 * Reads the store only; nothing here can be sent or counted.
 */
export async function loadPreview(
  deps: ManagerDeps,
  options: ManagerViewOptions,
): Promise<ManagerPreview> {
  try {
    const store = managerStore(deps);
    if (store === null) return { kind: "failed" };
    const list = await readList(store);
    if (list === null) return { kind: "failed" };
    const requested =
      typeof options.eventId === "string" &&
      EVENT_ID_PATTERN.test(options.eventId)
        ? options.eventId
        : null;
    const shown = pickShown(list, requested);
    if (shown === null) return { kind: "none" };
    const read = await readEvent(store, shown);
    if (read.kind !== "ok") return { kind: "failed" };
    if (read.row === null) return { kind: "none" };
    const { draft } = read.row;
    const now = deps.now();
    const event = toWebinarEvent(draft);
    const settings = settingsForDraft(deps.env, draft);
    const config = readCampaignConfig(settings, campaignFor(event));
    let landing: OpenLandingView | null = null;
    let landingProblems: string[] = [];
    let started = false;
    if (config.kind === "ready") {
      const start = config.campaign.closesAt;
      started = now.getTime() >= start.getTime();
      // Before the start the page is open; from then on, show it as it was
      // a minute before the start.
      const at = started ? new Date(start.getTime() - 60_000) : now;
      const view = buildLandingView(config, {
        now: at,
        siteUrl: options.siteUrl,
        event,
      });
      if (view.kind === "open") landing = view;
    } else {
      // A stored draft always passes W1's check (validateDraft runs it), so
      // this is a safety net only.
      landingProblems =
        config.kind === "invalid"
          ? [...config.problems]
          : [MANAGER_COPY.errors.unexpected];
    }
    const rendered = renderEmails(event, settings, now, draft.emails);
    const p = MANAGER_COPY.preview;
    const tag = seatTagOf(draft);
    const emails: PreviewEmailModel[] = rendered.ok
      ? rendered.emails.map((email) => {
          const at =
            email.kind === "journey" ? null : plannedSend(email, draft);
          const own = draft.emails?.[email.id]?.html ?? "";
          return {
            id: email.id,
            title: fill(p.emailTitle, { id: email.id, name: email.name }),
            frameTitle: fill(p.frameTitle, { id: email.id, name: email.name }),
            subject: fill(p.subject, { subject: email.subject }),
            preview: fill(p.previewLine, { preview: email.preview }),
            audience: fill(p.audience, { audience: audienceOf(email, tag) }),
            sends: fill(p.sends, {
              when: at
                ? `${sastLabel(at)} (${istLabel(at)})`
                : MANAGER_COPY.mailchimp.straightAway,
            }),
            source: own ? p.sourceOwn : p.sourceStandard,
            notes: ownEmailNotes(email.id, own, draft.offerCode),
            html: email.html,
            frame: framedEmail(email.html),
          };
        })
      : [];
    return {
      kind: "ready",
      eventId: read.row.eventId,
      bannerText: fill(p.bannerBody, { id: read.row.eventId }),
      started,
      landing,
      landingProblems,
      emails,
      emailProblems: rendered.ok ? [] : [...rendered.problems],
    };
  } catch (error) {
    console.error("[manager] preview unexpected error:", errorType(error));
    return { kind: "failed" };
  }
}

// ── Actions: the draft ────────────────────────────────────────────────────

/**
 * What is wrong with the emails the owner wrote, each against its own box: a
 * subject with an open Mailchimp tag, the same HTML used for two emails, what
 * an email holds (email-render.ts ownSubjectProblems and ownEmailProblems),
 * and markup the read-back from Mailchimp could not compare
 * (mailchimp-manager.ts unreadableLine). A box validateDraft already reported
 * is left to that message.
 */
function ownEmailFindings(
  emails: OwnEmails,
  event: WebinarEvent,
  reported: readonly FieldProblem[],
): FieldProblem[] {
  const problems: FieldProblem[] = [];
  const known = (field: string) =>
    reported.some((problem) => problem.field === field);
  const seen = new Map<string, EmailId>();
  for (const id of OWN_EMAIL_IDS) {
    const subjectField = ownEmailField(id, "subject");
    if (!known(subjectField)) {
      for (const message of ownSubjectProblems(emails[id]?.subject ?? "")) {
        problems.push({ field: subjectField, message });
      }
    }
    const html = emails[id]?.html ?? "";
    const field = ownEmailField(id, "html");
    if (html === "" || known(field)) continue;
    const twin = seen.get(html);
    if (twin !== undefined) {
      problems.push({
        field,
        message: fill(OWN_EMAIL_TEXT.twin, { email: twin }),
      });
      continue;
    }
    seen.set(html, id);
    for (const message of ownEmailProblems(id, html, event)) {
      problems.push({ field, message });
    }
    const line = mailchimp.unreadableLine(html);
    if (line !== null) {
      problems.push({
        field,
        message: fill(OWN_EMAIL_TEXT.unreadable, { line: String(line) }),
      });
    }
  }
  return problems;
}

/** The own email with the most HTML (asked only when there is one). */
function largestOwnEmail(emails: OwnEmails | undefined): EmailId {
  const size = (id: EmailId) => utf8Bytes(emails?.[id]?.html ?? "");
  return OWN_EMAIL_IDS.reduce<EmailId>(
    (largest, id) => (size(id) > size(largest) ? id : largest),
    OWN_EMAIL_IDS[0],
  );
}

/**
 * Saves the form as the webinar's draft: only a draft that passes
 * validateDraft, with no finding in the emails the owner wrote
 * (ownEmailFindings), only while the revision is still the one the page
 * showed, never with another date, and never with another start time once
 * Mailchimp is prepared.
 */
export function saveDraftAction(
  deps: ManagerDeps,
  fields: FormFields,
): Promise<ActionResult> {
  return guarded("save draft", async () => {
    const store = managerStore(deps);
    if (store === null) return storeReadFailed();
    const eventId = eventIdIn(fields);
    const revision = revisionIn(fields);
    if (eventId === null || revision === null) return invalidRequest();
    const read = await readEvent(store, eventId);
    if (read.kind !== "ok") return storeReadFailed();
    if (read.row === null) return missingEvent();
    const row = read.row;
    const locked = row.preparedAt !== null;
    const problems: FieldProblem[] = [];
    if (
      present(fields, FIELD.date) &&
      one(fields, FIELD.date).trim() !== row.draft.date
    ) {
      problems.push({
        field: FIELD.date,
        message: MANAGER_COPY.save.dateFixed,
      });
    }
    if (
      locked &&
      present(fields, FIELD.time) &&
      one(fields, FIELD.time).trim() !== row.draft.time
    ) {
      problems.push({
        field: FIELD.time,
        message: MANAGER_COPY.save.timeLocked,
      });
    }
    const typed = draftFromFields(fields, row.draft, locked);
    const checked = validateDraft(typed, deps.now());
    if (!checked.ok) problems.push(...checked.problems);
    problems.push(
      ...ownEmailFindings(typed.emails, toWebinarEvent(row.draft), problems),
    );
    if (!checked.ok || problems.length > 0) {
      return failure(MANAGER_COPY.save.invalid, { problems });
    }
    if (!ownEmailsFit(checked.draft.emails)) {
      const largest = largestOwnEmail(checked.draft.emails);
      return failure(MANAGER_COPY.save.invalid, {
        problems: [
          {
            field: ownEmailField(largest, "html"),
            message: OWN_EMAIL_TEXT.together,
          },
        ],
      });
    }
    if (eventIdOf(checked.draft) !== eventId) {
      return failure(MANAGER_COPY.save.invalid, {
        problems: [{ field: FIELD.date, message: MANAGER_COPY.save.dateFixed }],
      });
    }
    const saved = await saveDraft(store, eventId, checked.draft, revision);
    switch (saved.kind) {
      case "saved":
        return success(MANAGER_COPY.save.saved, {
          revision: saved.revision,
          eventId,
        });
      case "stale":
        // The same draft is stored already: an earlier press of this button
        // saved it, and only its answer was lost on the way.
        if (row.revision > revision && sameDraft(checked.draft, row.draft)) {
          return success(MANAGER_COPY.save.saved, {
            revision: row.revision,
            eventId,
          });
        }
        return failure(MANAGER_COPY.save.stale);
      case "locked":
        // Mailchimp was prepared after this page was read: the database
        // kept the start time (and saved nothing).
        return failure(MANAGER_COPY.save.timeLockedNow);
      case "missing":
        return missingEvent();
      default:
        return storeWriteFailed();
    }
  });
}

/**
 * What publishing these words leaves to do in Mailchimp, which never hears of
 * a publish: it keeps the words it was given, and sends them. Compared with
 * the words that were live until now; nothing for a first publish.
 *
 * Email 01's flow is set up by hand before the first publish, so a change to
 * it counts from then on. The lines about the other emails start with the
 * first Prepare. Their last one sends the owner to "Check Mailchimp", which
 * compares the emails themselves: this answer knows only the last publish,
 * not what an earlier one left undone. Nothing can compare email 01's flow
 * (Mailchimp doesn't show it to us), so that line says to look at it.
 */
function afterPublish(deps: ManagerDeps, row: Row): ReportLine[] {
  const before = row.published;
  const now = row.draft;
  if (before === null) return [];
  const p = MANAGER_COPY.publish;
  const at = deps.now();
  // What Mailchimp holds of each email, and when the email goes out.
  const emailsOf = (draft: ManagerDraft) => {
    const rendered = renderEmails(
      toWebinarEvent(draft),
      settingsForDraft(deps.env, draft),
      at,
      draft.emails,
    );
    return rendered.ok
      ? new Map(
          rendered.emails.map((email) => {
            const { id, subject, preview, html, segment } = email;
            const sendAt = plannedSend(email, draft);
            const held = [subject, preview, html, segment, sendAt];
            return [id, { held: JSON.stringify(held), sendAt }] as const;
          }),
        )
      : null;
  };
  const current = emailsOf(now);
  const prepared = row.preparedAt !== null;
  const answer = (todo: readonly (string | false)[]): ReportLine[] => [
    ...todo
      .filter((text) => text !== false)
      .map((text) => ({ tone: "warn" as const, text })),
    ...(prepared ? [{ tone: "info" as const, text: p.checkMailchimp }] : []),
  ];
  const tag = seatTagOf(now);
  const newTag = tag !== seatTagOf(before) && fill(p.emailOneTag, { tag });
  // Section 5 already names what is wrong with the emails.
  if (current === null) return answer([newTag]);
  const old: typeof current = emailsOf(before) ?? new Map();
  const changed = (id: EmailId) => current.get(id)?.held !== old.get(id)?.held;
  // One that is about to go out, or has gone, is past changing.
  const inTime = (id: mailchimp.CampaignEmailId) =>
    mailchimp.changeInTime(
      id,
      old.get(id)?.sendAt ?? null,
      current.get(id)?.sendAt ?? null,
      at,
    );
  const campaigns = mailchimp.CAMPAIGN_EMAIL_IDS.filter(
    (id) => current.has(id) && changed(id) && inTime(id),
  );
  // Taken back now, one whose new time can't be met would go to nobody.
  const late = campaigns.filter((id) =>
    mailchimp.timeGone(id, current.get(id)?.sendAt ?? null, at),
  );
  const again = campaigns.filter((id) => !late.includes(id));
  const gone = [...old.keys()].filter((id) => !current.has(id));
  const waiting = (["05", "06", "07"] as const).filter((id) => current.has(id));
  const emails = (ids: readonly string[]) => ({ emails: wordList(ids) });
  return answer([
    prepared && again.length > 0 && fill(p.emailsChanged, emails(again)),
    prepared && late.length > 0 && fill(p.emailsTooLate, emails(late)),
    changed("01") && p.emailOneChanged,
    newTag,
    prepared && gone.length > 0 && fill(p.emailsGone, emails(gone)),
    prepared &&
      before.replayUrl === "" &&
      now.replayUrl !== "" &&
      fill(p.replayAdded, emails(waiting)),
    prepared &&
      before.replayUrl !== "" &&
      now.replayUrl === "" &&
      fill(p.replayRemoved, emails(waiting)),
  ]);
}

/**
 * Publishes the webinar's saved draft (the owner's approval: the tick) at
 * the revision the page showed; it becomes the live webinar. This server
 * instance forgets its cached campaign at once. The answer adds what is
 * left to do in Mailchimp (afterPublish).
 */
export function publishAction(
  deps: ManagerDeps,
  fields: FormFields,
): Promise<ActionResult> {
  return guarded("publish", async () => {
    if (!confirmed(fields)) return confirmNeeded();
    const store = managerStore(deps);
    if (store === null) return storeReadFailed();
    const eventId = eventIdIn(fields);
    const revision = revisionIn(fields);
    if (eventId === null || revision === null) return invalidRequest();
    // The stored draft is re-validated on this read: an invalid one is a
    // failure here and is never published.
    const read = await readEvent(store, eventId);
    if (read.kind !== "ok") return storeReadFailed();
    if (read.row === null) return missingEvent();
    if (read.row.revision !== revision) {
      return failure(MANAGER_COPY.publish.stale);
    }
    const result = await publishEvent(store, eventId, revision);
    switch (result) {
      case "published": {
        clearCampaignCache();
        if (managerModeOf(deps.env) !== "manager") {
          return success(MANAGER_COPY.publish.doneClassic, { eventId });
        }
        const lines = afterPublish(deps, read.row);
        return success(MANAGER_COPY.publish.done, {
          eventId,
          ...(lines.length > 0 ? { lines } : {}),
        });
      }
      case "stale":
        return failure(MANAGER_COPY.publish.stale);
      case "missing":
        return missingEvent();
      default:
        return storeWriteFailed();
    }
  });
}

/**
 * Starts a new webinar as a draft (never live until published):
 * - `source` "site" with no date: brings in the site's current webinar
 *   (event.ts and its settings) as it is, only while the manager is empty,
 *   with the Zoom link typed on the form when there is one;
 * - otherwise a date and a start time in the future, and a Zoom link: the
 *   words (and length) are copied from the webinar `source` names (or from
 *   the site's when the manager is empty); the replay link, the offer, the
 *   code, the owner's own times for emails 02, 05, 06 and 07 and the emails
 *   the owner wrote start empty.
 */
export function startNewWebinarAction(
  deps: ManagerDeps,
  fields: FormFields,
): Promise<ActionResult> {
  return guarded("new webinar", async () => {
    const store = managerStore(deps);
    if (store === null) return storeReadFailed();
    const n = MANAGER_COPY.newWebinar;
    const now = deps.now();
    const list = await readList(store);
    if (list === null) return storeReadFailed();
    const source = one(fields, FIELD.source).trim();
    const bringIn = source === SITE_SOURCE && !present(fields, FIELD.date);

    let candidate: unknown;
    if (bringIn) {
      if (list.length > 0) return invalidRequest();
      // A Zoom link typed on the form wins; empty keeps the site's own
      // setting. Production has none before its first webinar, so the
      // form asks for one there (validateDraft names the field if missing).
      const site = draftFromEvent(EVENT, deps.env);
      const zoom = one(fields, FIELD.zoomUrl).trim();
      candidate = zoom ? { ...site, zoomUrl: zoom } : site;
    } else {
      const date = one(fields, FIELD.date).trim();
      const time = one(fields, FIELD.time).trim();
      const problems: FieldProblem[] = [];
      if (!DATE_PATTERN.test(date)) {
        problems.push({ field: FIELD.date, message: n.dateFormat });
      }
      if (!TIME_PATTERN.test(time)) {
        problems.push({ field: FIELD.time, message: n.timeFormat });
      }
      const start = problems.length === 0 ? sastInstant(date, time) : null;
      if (problems.length === 0 && start === null) {
        problems.push({ field: FIELD.date, message: n.dateFormat });
      }
      if (start !== null && start.getTime() <= now.getTime()) {
        problems.push({ field: FIELD.date, message: n.past });
      }
      if (problems.length > 0) return failure(n.problems, { problems });

      let base: ManagerDraft;
      if (source === SITE_SOURCE) {
        if (list.length > 0) return invalidRequest();
        base = draftFromEvent(EVENT, deps.env);
      } else {
        if (
          !EVENT_ID_PATTERN.test(source) ||
          !list.some((item) => item.eventId === source)
        ) {
          return invalidRequest();
        }
        const read = await readEvent(store, source);
        if (read.kind !== "ok") return storeReadFailed();
        if (read.row === null) return missingEvent();
        base = read.row.draft;
      }
      const zoom = one(fields, FIELD.zoomUrl).trim();
      candidate = {
        ...base,
        version: MANAGER_VERSION,
        date,
        time,
        zoomUrl: zoom || base.zoomUrl,
        replayUrl: "",
        offerEndsDate: "",
        offerEndsTime: "",
        offerCode: "",
        email02At: "",
        email05At: "",
        email06At: "",
        email07At: "",
        emails: undefined,
      };
    }

    const checked = validateDraft(candidate, now);
    if (!checked.ok) return failure(n.problems, { problems: checked.problems });
    const eventId = eventIdOf(checked.draft);
    const created = await createEvent(store, eventId, checked.draft);
    switch (created) {
      case "created":
        return success(
          fill(bringIn ? MANAGER_COPY.start.done : n.created, { id: eventId }),
          { eventId, href: managerHref(eventId) },
        );
      case "exists":
        return failure(n.problems, {
          problems: [{ field: FIELD.date, message: n.exists }],
        });
      default:
        return storeWriteFailed();
    }
  });
}

/** Switches the webinar page off (no current webinar): the owner's tick. */
export function switchOffAction(
  deps: ManagerDeps,
  fields: FormFields,
): Promise<ActionResult> {
  return guarded("switch off", async () => {
    if (!confirmed(fields)) return confirmNeeded();
    const store = managerStore(deps);
    if (store === null) return storeReadFailed();
    const result = await switchOff(store);
    if (result !== "ok") return storeWriteFailed();
    clearCampaignCache();
    return success(
      managerModeOf(deps.env) === "manager"
        ? MANAGER_COPY.status.switchedOff
        : MANAGER_COPY.status.switchedOffClassic,
    );
  });
}

/**
 * W2's reset for an earlier webinar: the owner's tick, exactly the webinar
 * the page offers (previousOf the shown one, which must itself be a listed
 * webinar: the server never trusts the form's own pairing), and the period
 * marker the page showed (a newer visit or sign-up since makes it "stale").
 */
export function clearPreviousNumbersAction(
  deps: ManagerDeps,
  fields: FormFields,
): Promise<ActionResult> {
  return guarded("clear numbers", async () => {
    const c = MANAGER_COPY.clear;
    if (!confirmed(fields)) return confirmNeeded();
    const store = managerStore(deps);
    if (store === null) return storeReadFailed();
    const eventId = eventIdIn(fields);
    const working = eventIdIn(fields, FIELD.working);
    const marker = one(fields, FIELD.marker).trim();
    if (
      eventId === null ||
      working === null ||
      eventId >= working ||
      !MARKER_PATTERN.test(marker)
    ) {
      return invalidRequest();
    }
    const list = await readList(store);
    if (list === null) return storeReadFailed();
    // The shown webinar must be a real one, and the webinar cleared must be
    // the one the page offers for it: the newest published webinar earlier
    // than it, never a pairing taken from the form. That is the live webinar
    // when a newer one is listed (the reset the owner asked for); with
    // nothing newer listed, the live webinar can't be cleared here at all.
    if (
      !list.some((item) => item.eventId === working) ||
      previousOf(list, working) !== eventId
    ) {
      return invalidRequest();
    }
    const result = await resetPeriod(
      { store: store.store, fetch: deps.fetch },
      eventId,
      marker,
    );
    switch (result.kind) {
      case "reset":
        console.info("[manager] previous numbers cleared");
        return success(fill(c.done, { id: eventId }));
      case "stale":
        return failure(c.stale);
      default:
        return failure(c.failed);
    }
  });
}

// ── Actions: Mailchimp ────────────────────────────────────────────────────

type Gate =
  | {
      readonly kind: "ok";
      readonly eventId: string;
      readonly row: Row;
      readonly published: ManagerDraft;
      readonly settings: Env;
    }
  | { readonly kind: "refused"; readonly result: ActionResult };

const refused = (message: string): Gate => ({
  kind: "refused",
  result: failure(message),
});

/**
 * The checks every Mailchimp action makes before any Mailchimp request:
 * allowed here; a published webinar; and for writes that plan sends
 * (prepare, schedule) manager mode, the live webinar and no unpublished
 * changes.
 */
async function mailchimpGate(
  deps: ManagerDeps,
  fields: FormFields,
  planning: boolean,
): Promise<Gate> {
  const m = MANAGER_COPY.mailchimp;
  if (!mailchimpAllowed(deps.env)) return refused(m.notAvailable);
  const store = managerStore(deps);
  if (store === null) return refused(MANAGER_COPY.errors.storeRead);
  const eventId = eventIdIn(fields);
  if (eventId === null) return refused(MANAGER_COPY.errors.invalidRequest);
  const read = await readEvent(store, eventId);
  if (read.kind !== "ok") return refused(MANAGER_COPY.errors.storeRead);
  if (read.row === null) return refused(MANAGER_COPY.errors.missing);
  const row = read.row;
  if (row.published === null) return refused(m.publishFirst);
  if (planning) {
    if (managerModeOf(deps.env) !== "manager") return refused(m.classic);
    const live = await readLive(store);
    if (live.kind !== "ok") return refused(MANAGER_COPY.errors.storeRead);
    if (live.live?.eventId !== eventId) return refused(m.notLive);
    if (!sameDraft(row.draft, row.published)) return refused(m.publishChanges);
  }
  return {
    kind: "ok",
    eventId,
    row,
    published: row.published,
    settings: settingsForDraft(deps.env, row.published),
  };
}

/**
 * Prepares emails 02–07 in Mailchimp from the live webinar's published
 * words. The start time is locked in the database first, at the revision
 * the gate read: when that fails, or the draft changed since (another tab
 * saved it), nothing reaches Mailchimp.
 */
export function prepareMailchimpAction(
  deps: ManagerDeps,
  fields: FormFields,
): Promise<ActionResult> {
  return guarded("mailchimp prepare", async () => {
    const gate = await mailchimpGate(deps, fields, true);
    if (gate.kind === "refused") return gate.result;
    const store = managerStore(deps);
    if (store === null) return storeReadFailed();
    const locked = await markPrepared(store, gate.eventId, gate.row.revision);
    if (locked === "stale") return failure(MANAGER_COPY.mailchimp.changed);
    if (locked === "missing") return missingEvent();
    if (locked !== "ok") return failure(MANAGER_COPY.mailchimp.lockFailed);
    const report = await mailchimp.prepare(
      toWebinarEvent(gate.published),
      gate.settings,
      mailchimpDeps(deps, gate.published),
    );
    return mailchimpAnswer(report, deps.now());
  });
}

/** Schedules the prepared emails at their planned times (live webinar only). */
export function scheduleMailchimpAction(
  deps: ManagerDeps,
  fields: FormFields,
): Promise<ActionResult> {
  return guarded("mailchimp schedule", async () => {
    const gate = await mailchimpGate(deps, fields, true);
    if (gate.kind === "refused") return gate.result;
    if (gate.row.preparedAt === null) {
      return failure(MANAGER_COPY.mailchimp.prepareFirst);
    }
    const report = await mailchimp.schedule(
      toWebinarEvent(gate.published),
      gate.settings,
      mailchimpDeps(deps, gate.published),
      deps.now(),
    );
    return mailchimpAnswer(report, deps.now());
  });
}

/** Unschedules the chosen emails (02–07): they go back to drafts. */
export function unscheduleMailchimpAction(
  deps: ManagerDeps,
  fields: FormFields,
): Promise<ActionResult> {
  return guarded("mailchimp unschedule", async () => {
    const known: readonly string[] = mailchimp.CAMPAIGN_EMAIL_IDS;
    const wanted = valuesOf(fields, FIELD.emails);
    if (wanted.some((id) => !known.includes(id))) return invalidRequest();
    const ids = mailchimp.CAMPAIGN_EMAIL_IDS.filter((id) =>
      wanted.includes(id),
    );
    if (ids.length === 0) {
      return failure(MANAGER_COPY.mailchimp.chooseEmails, {
        problems: [
          { field: FIELD.emails, message: MANAGER_COPY.mailchimp.chooseEmails },
        ],
      });
    }
    const gate = await mailchimpGate(deps, fields, false);
    if (gate.kind === "refused") return gate.result;
    const report = await mailchimp.unschedule(
      toWebinarEvent(gate.published),
      gate.settings,
      mailchimpDeps(deps, gate.published),
      ids,
    );
    return mailchimpAnswer(report, deps.now());
  });
}

/** Reads each email's state in Mailchimp; changes nothing. */
export function mailchimpStatusAction(
  deps: ManagerDeps,
  fields: FormFields,
): Promise<ActionResult> {
  return guarded("mailchimp status", async () => {
    const gate = await mailchimpGate(deps, fields, false);
    if (gate.kind === "refused") return gate.result;
    const report = await mailchimp.status(
      toWebinarEvent(gate.published),
      gate.settings,
      mailchimpDeps(deps, gate.published),
    );
    return mailchimpAnswer(report, deps.now());
  });
}

// ── Mailchimp adapter ─────────────────────────────────────────────────────

/**
 * The guarded client's deps: the clock, and the owner's own times for
 * emails 02, 05, 06 and 07 and own emails from the published webinar.
 */
function mailchimpDeps(
  deps: ManagerDeps,
  published: ManagerDraft,
): mailchimp.MailchimpManagerDeps {
  return {
    fetch: deps.fetch,
    now: deps.now,
    email02At: published.email02At,
    email05At: published.email05At,
    email06At: published.email06At,
    email07At: published.email07At,
    ownEmails: published.emails,
  };
}

/**
 * A Mailchimp state as plain words (never echoing an unknown value).
 * `inTime` is false when a scheduled email goes out too soon to change it;
 * `elsewhere` is true when it is scheduled for another time than planned.
 * `trouble`, of a scheduled email too: it would go to the wrong people, or it
 * was moved to a time that has passed.
 */
export function statusWords(
  status: string,
  sendAt: Date | null,
  upToDate: boolean | null = null,
  inTime = true,
  elsewhere = false,
  trouble: "people" | "time" | null = null,
): string {
  const m = MANAGER_COPY.mailchimp;
  switch (status) {
    case "save":
      return upToDate === false ? m.statusDraftOld : m.statusDraft;
    case "schedule":
      if (trouble === "people") return m.statusScheduledWrong;
      if (upToDate === false) {
        if (!inTime && sendAt !== null) {
          return fill(m.statusScheduledLate, { when: sastLabel(sendAt) });
        }
        return trouble === "time"
          ? m.statusScheduledMissed
          : m.statusScheduledOld;
      }
      return sendAt
        ? fill(elsewhere ? m.statusScheduledElsewhere : m.statusScheduledAt, {
            when: sastLabel(sendAt),
          })
        : m.statusScheduled;
    case "sending":
      return m.statusSending;
    case "sent":
      return m.statusSent;
    case "paused":
      return m.statusPaused;
    case "canceled":
    case "canceling":
      return m.statusCanceled;
    case "archived":
      return m.statusArchived;
    case "missing":
      return m.statusMissing;
    default:
      return m.statusUnknown;
  }
}

/**
 * The page's answer for a Mailchimp report: its steps as lines (they name
 * emails, titles, segments, states and times only — never a key, the
 * audience id, an address or a body) and, from status, each email's state.
 * "refused" and "unavailable" changed nothing; "failed" may have changed
 * something, so it never claims either way.
 */
function mailchimpAnswer(
  report: mailchimp.MailchimpReport,
  now: Date,
): ActionResult {
  const m = MANAGER_COPY.mailchimp;
  const lines: ReportLine[] = report.steps.map((step) => ({
    tone: step.level,
    text: step.text,
  }));
  const statuses: Record<string, string> = {};
  for (const email of report.emails ?? []) {
    statuses[email.id] = statusWords(
      email.status,
      email.sendAt,
      email.upToDate,
      email.sendAt === null ||
        mailchimp.changeInTime(email.id, email.sendAt, email.plannedAt, now),
      email.elsewhere,
      email.wrongPeople
        ? "people"
        : mailchimp.timeGone(email.id, email.plannedAt, now)
          ? "time"
          : null,
    );
  }
  const extra = { lines, statuses };
  switch (report.outcome) {
    case "done":
      return success(m.done, extra);
    case "refused":
    case "unavailable":
      return failure(m.refused, extra);
    default:
      return failure(m.failed, extra);
  }
}
