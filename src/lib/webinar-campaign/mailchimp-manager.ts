import { createHash } from "node:crypto";
import { readMailchimpSettings, type MailchimpSettings } from "./audience";
import { campaignFor, type CampaignDefinition } from "./campaign";
import { readCampaignConfig, type Env, type ResolvedCampaign } from "./config";
import { renderEmails, type RenderedEmail } from "./email-render";
import type { WebinarEvent } from "./event";
import type { OwnEmails } from "./own-emails";
import {
  addDays,
  atLocalTime,
  EMAIL_NAMES,
  emailPlan,
  formatLocalDate,
  formatLocalTime,
  localDateOf,
  zonedParts,
  zonedTimeToInstant,
} from "./timing";

/**
 * W3 Webinar Manager — Mailchimp. Prepares, schedules, unschedules and
 * reports the webinar's campaign emails 02–07 for the private Webinar
 * Manager page, through one guarded client modelled on the operations
 * tool's (scripts/webinar-campaign.mjs: its setup and drafts modes, guard,
 * client and checks are the reference). Email 01 is a Mailchimp journey and
 * cannot be built through the API: the page shows it for the owner to set up.
 *
 * Where: Mailchimp is used only when VERCEL_ENV is "production" or
 * BF_MANAGER_MAILCHIMP is "on" (trimmed, any letter case), so a Preview
 * never writes to the shared live audience by accident. Anywhere else every
 * operation answers "unavailable" with that reason, and nothing is requested.
 *
 * The guard: every request passes authoriseRequest() first, an explicit
 * allow-list of method and path (GET the account, the audience, its
 * segments, its campaigns, one campaign and its content; POST a segment;
 * POST a campaign; PATCH a campaign; PUT a campaign's content; POST a
 * campaign's schedule and unschedule actions). Each operation gets only the
 * routes it needs; a write may touch only a campaign this run found or
 * created under one of the event's exact titles, and creates only the
 * event's own tags, segments and titles, addressed to this audience, with
 * the BF sender. Anything else — send, test, delete, replicate, cancel-send,
 * pause, resume, member writes, any other path or body — throws
 * RefusedRequestError before the transport is called. Each request has a
 * deadline (default 10 s), never follows a redirect, is never cached, and
 * reads at most 16 MB. Nothing is logged; reports carry email names,
 * titles, segment names, statuses and times only, never a key, the
 * audience id, an address or an email's body.
 *
 * Operations (each idempotent; each returns a step-by-step report):
 * - prepare: the seat and no-offer tags, the segments "<id>: registered"
 *   (any of: has the seat tag) and "<id>: registered non-buyers" (all of: has
 *   the seat tag, not premium, not the no-offer tag), exactly as the tool's
 *   setup; then the campaigns 02–05, and 06–07 only with an offer, titled
 *   exactly as the tool's drafts ("<id> · NN · Name"), each addressed to its
 *   segment with { title, subject_line, preview_text: "", from_name:
 *   "Bouncing Forward", reply_to: "info@bouncing-forward.com" } and the
 *   rendered email as its content. A draft (status "save") with the same
 *   title is updated where it differs; a scheduled, sending or sent one is
 *   never touched (reported). A duplicated title, tag or segment, a segment
 *   with another rule, or a missing standing tag is a problem: nothing is
 *   written.
 * - schedule: refuses unless every planned campaign is in place with the
 *   current words; schedules each unscheduled one at its planned time
 *   (timing.ts emailPlan, with the owner's own times for 02, 05, 06 and 07
 *   when set) under the tool's hard rules; 05 waits for the replay link,
 *   06 and 07 wait for 05; an email whose time has passed is reported and
 *   left unscheduled (with the hint to choose a later time, while one can
 *   still work), except 05, which goes at the first quarter hour at least
 *   15 minutes later when the replay came late: a 06 or 07 not yet scheduled whose time is not after
 *   05's new time is then held, with what to do (or, when no later time
 *   fits before the offer ends, that it will not go out), and one already
 *   scheduled at or before it refuses the run (the order would break). A
 *   later email that has already gone out does not hold an earlier one back
 *   (a warning). An email already scheduled at another time than planned is
 *   named with how to move it, even when the run is refused. A campaign
 *   Mailchimp still reports as scheduled for a time that passed less than
 *   15 minutes ago is going out now.
 * - unschedule: back to drafts, for the emails named; a warning when 06 or
 *   07 is left scheduled after 05 was unscheduled.
 * - status: read-only; one row per email for the page's table, and the
 *   schedule's order and window checks over what Mailchimp holds.
 *
 * Own emails (W4): an email the owner wrote for the webinar is sent in place
 * of the standard one, under the same title, segment, sender and times, and
 * is read back and checked like any other (deps.ownEmails).
 *
 * Content check: the HTML sent to Mailchimp is the rendered email, without
 * Mailchimp's own editing marks (withoutEditMarks), with one HTML comment
 * before </body> holding the SHA-256 of the rendered email (campaignHtml), a
 * marker for people only. A campaign carries the current
 * words when its stored HTML equals what was sent (line endings aside), or,
 * with any fingerprint comment set aside (one standing on its own: inside a
 * tag it is part of that tag), reads as the same email: the same visible
 * words, every tag with all its attributes (links, images, styles and
 * classes among them), the same <style> rules, <title> words and comments
 * (Outlook's conditional parts), each in its own place among the words
 * (substanceOf); and holds the same merge tags, written alike and in the
 * same order (mergeTagsOf), because Mailchimp's merge pass acts on the raw
 * HTML before any mail program reads it, wherever a merge tag stands. Only
 * formatting is set aside (Codex W3 round 4): quotes, attribute order
 * within a tag, letter case of names, entity spelling, line endings,
 * indentation and other runs of white space, and the white space CSS
 * ignores in a style. So a copy changed in anything a reader sees or can
 * click (a button hidden, recoloured or wrapped in another element, a
 * <style> rule, an Outlook part moved, two links exchanged) never passes,
 * whatever fingerprint it still carries; nor does a copy holding markup
 * that a mail program could read differently. Whether Mailchimp keeps the
 * HTML as sent, or changes no more than that formatting, is UNVERIFIED: if
 * it changes more (a tag of its own in <head>, say), Prepare's read-back
 * reports it and Schedule refuses, so the check fails closed.
 *
 * Mailchimp Marketing API references (read 2 December 2026), in addition to
 * the operations tool's list:
 * - Update campaign settings, PATCH /campaigns/{campaign_id}: optional
 *   recipients and settings; answers 200 with the campaign:
 *   https://mailchimp.com/developer/marketing/api/campaigns/update-campaign-settings/
 * - Set campaign content, PUT /campaigns/{campaign_id}/content: `html`, the
 *   raw HTML; plain_text is generated when left out; answers 200 with the
 *   content, html included:
 *   https://mailchimp.com/developer/marketing/api/campaign-content/set-campaign-content/
 * - Schedule campaign, POST /campaigns/{campaign_id}/actions/schedule:
 *   `schedule_time`, UTC ISO 8601, only on the quarter hour; optional
 *   `timewarp` (sent as false) and batch_delivery (never sent); answers 204:
 *   https://mailchimp.com/developer/marketing/api/campaigns/schedule-campaign/
 * - Unschedule campaign, POST /campaigns/{campaign_id}/actions/unschedule:
 *   "Unschedule a scheduled campaign that hasn't started sending."; no body;
 *   answers 204:
 *   https://mailchimp.com/developer/marketing/api/campaigns/unschedule-campaign/
 *
 * UNVERIFIED against official documentation (as in the operations tool):
 * that a scheduled campaign's send_time holds its planned time (a scheduled
 * campaign without one is reported, and its time is not checked), and that
 * Mailchimp returns a saved segment's conditions as they were sent (if not,
 * prepare reports "a different rule" and writes nothing: it fails closed).
 *
 * Server-side only: the settings hold the Mailchimp API key. Never import
 * this module from a client component.
 */

// ── Public types ─────────────────────────────────────────────────────────

export const CAMPAIGN_EMAIL_IDS = ["02", "03", "04", "05", "06", "07"] as const;
export type CampaignEmailId = (typeof CAMPAIGN_EMAIL_IDS)[number];

export type ManagerOperation = "prepare" | "schedule" | "unschedule" | "status";

export type MailchimpManagerDeps = {
  readonly fetch: typeof fetch;
  /** Per Mailchimp request, in milliseconds (default 10 s, at most 30 s). */
  readonly timeoutMs?: number;
  /** The clock for rendering the emails (default: the system clock). */
  readonly now?: () => Date;
  /**
   * The owner's own send time for email 02 (the draft's `email02At`): "" or
   * absent for the planned time, else "YYYY-MM-DDTHH:MM" in SAST.
   */
  readonly email02At?: string;
  /** The same for email 05 (`email05At`); it still waits for the replay link. */
  readonly email05At?: string;
  /** The same for email 06 (`email06At`); used only while an offer is set. */
  readonly email06At?: string;
  /** The same for email 07 (`email07At`); used only while an offer is set. */
  readonly email07At?: string;
  /** The emails the owner wrote (the draft's `emails`); the rest are standard. */
  readonly ownEmails?: OwnEmails;
};

export type StepLevel = "ok" | "info" | "warn" | "problem";

export type MailchimpStep = {
  readonly level: StepLevel;
  /** One plain-English line for the owner; never a key, the audience id, an address or a body. */
  readonly text: string;
};

/**
 * done: finished, and (after any change) Mailchimp was read back and holds
 * what was intended. refused: a problem was found before anything was
 * written. unavailable: Mailchimp may not be used here, or its settings are
 * missing. failed: Mailchimp failed, or the read-back found a problem.
 */
export type MailchimpOutcome = "done" | "refused" | "unavailable" | "failed";

export type MailchimpEmailRow = {
  readonly id: CampaignEmailId;
  readonly name: string;
  /** The Mailchimp campaign's title, e.g. "webinar-2026-12-04 · 02 · See you tomorrow". */
  readonly title: string;
  /** The rendered subject; null when the emails cannot be rendered. */
  readonly subject: string | null;
  readonly audience: "registered" | "non-buyers";
  readonly segmentName: string;
  /** In the plan: 02–05 always, 06 and 07 only while an offer is set. */
  readonly planned: boolean;
  /** When the plan sends it (the owner's own time, when set); null when not planned or unknown. */
  readonly plannedAt: Date | null;
  /** What it waits for: 05 for the replay link, 06 and 07 for 05. */
  readonly heldFor: "replay" | "05" | null;
  /**
   * Mailchimp's status: save, schedule, sending (or going out now, which
   * Mailchimp may still call schedule), sent, paused, canceled, canceling or
   * archived; "missing" when no campaign carries the title; "unknown" when
   * Mailchimp was not read.
   */
  readonly status: string;
  /** Mailchimp's send_time: when it is scheduled to go, or went; else null. */
  readonly sendAt: Date | null;
  /** Campaigns carrying the title (more than one is a problem); null when not read. */
  readonly copies: number | null;
  readonly campaignId: string | null;
  /** Settings, audience and words match the current webinar; null when unknown. */
  readonly upToDate: boolean | null;
  /** Scheduled, but not for its planned time (scheduledElsewhere). */
  readonly elsewhere: boolean;
  /** Scheduled to go to other people than planned (recipientsCurrent). */
  readonly wrongPeople: boolean;
};

/** What every operation answers; `emails` is filled by status only. */
export type MailchimpReport = {
  readonly operation: ManagerOperation;
  readonly outcome: MailchimpOutcome;
  /** True exactly when the outcome is "done". */
  readonly ok: boolean;
  readonly steps: readonly MailchimpStep[];
  /** Changes sent to Mailchimp by this run (POST, PATCH and PUT requests). */
  readonly writes: number;
  /** status: one row per campaign email, 02–07 (always set by status). */
  readonly emails?: readonly MailchimpEmailRow[];
};

/** status's answer: a report whose rows are always set. */
export type MailchimpStatus = MailchimpReport & {
  readonly emails: readonly MailchimpEmailRow[];
};

export type MailchimpAvailability =
  | { readonly allowed: true }
  | { readonly allowed: false; readonly reason: string };

// ── Constants ────────────────────────────────────────────────────────────

/** The sender of every campaign (docs/WEBINAR-CAMPAIGN.md, section 10). */
export const SENDER_NAME = "Bouncing Forward";
export const REPLY_TO = "info@bouncing-forward.com";
/** Lets a non-production deployment use Mailchimp: "on". */
export const MANAGER_MAILCHIMP_SETTING = "BF_MANAGER_MAILCHIMP";

const OFFER_EMAIL_IDS: ReadonlySet<CampaignEmailId> = new Set(["06", "07"]);
/** Reports show every time in SAST and, beside it, India Standard Time. */
const SECOND_ZONE = "Asia/Kolkata";
const SECOND_ZONE_LABEL = "IST";

const DEFAULT_TIMEOUT_MS = 10_000;
const MAX_TIMEOUT_MS = 30_000;
const PAGE_SIZE = 1000;
const MAX_PAGES = 10;
const MAX_RESPONSE_BYTES = 16 * 1024 * 1024;
const MAX_HTML_LENGTH = 1_000_000;
const MAX_SUBJECT_LENGTH = 150;
/** Mailchimp's limit for one saved segment (the operations tool's). */
const MAX_SEGMENT_CONDITIONS = 10;
const CONTENT_READS_AT_ONCE = 4;

const LIVE_STATUSES: ReadonlySet<string> = new Set([
  "schedule",
  "sending",
  "sent",
]);
const MINUTE_MS = 60_000;
const QUARTER_MS = 15 * MINUTE_MS;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
/** A send time is scheduled only when it is at least this far ahead. */
export const SCHEDULE_LEAD_MS = 5 * MINUTE_MS;
/** 05 after a late replay: the first quarter hour at least this far ahead. */
export const LATE_REPLAY_LEAD_MS = 15 * MINUTE_MS;
/**
 * A campaign Mailchimp still reports as scheduled for a time that passed
 * less than this long ago is going out now (it may not show "sending" yet).
 */
export const GOING_OUT_MS = 15 * MINUTE_MS;
/**
 * New words need three steps in Mailchimp (unschedule, prepare, schedule):
 * they are advised only while an email goes out at least this far ahead.
 */
export const CHANGE_LEAD_MS = 15 * MINUTE_MS;

const FINGERPRINT_LABEL = "bf-webinar-manager content";
/**
 * The words inside the fingerprint comment campaignHtml writes. The content
 * check sets aside only a comment of its own that holds them, never the
 * same characters inside a tag (round 3 polish).
 */
const FINGERPRINT = /^\s*bf-webinar-manager content [0-9a-f]{64}\s*$/;

const MISSING_SETTINGS =
  "Mailchimp's settings are missing or malformed here (MAILCHIMP_API_KEY and MAILCHIMP_AUDIENCE_ID, and MAILCHIMP_SERVER_PREFIX when the key has no data-centre suffix): nothing was requested";

// ── Small helpers ────────────────────────────────────────────────────────

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOwn(value: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function hasExactKeys(
  value: Record<string, unknown>,
  keys: readonly string[],
): boolean {
  return (
    Object.keys(value).length === keys.length &&
    keys.every((key) => hasOwn(value, key))
  );
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** C0 controls and DEL, without a control-character regular expression. */
function hasControlCharacter(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

function sameMultiset(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const left = [...a].sort();
  const right = [...b].sort();
  return left.every((value, index) => value === right[index]);
}

function sameMinute(a: Date, b: Date): boolean {
  return (
    Math.floor(a.getTime() / MINUTE_MS) === Math.floor(b.getTime() / MINUTE_MS)
  );
}

function parseTime(value: unknown): Date | null {
  if (typeof value !== "string" || !value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? new Date(ms) : null;
}

function label(id: CampaignEmailId): string {
  return `${id} ${EMAIL_NAMES[id]}`;
}

/** "Thursday 3 December 2026 08:00 SAST (11:30 IST)". */
function when(date: Date, definition: CampaignDefinition): string {
  const zone = definition.timeZone;
  const day = formatLocalDate(date, zone);
  const other = formatLocalDate(date, SECOND_ZONE);
  return `${day} ${formatLocalTime(date, zone)} ${definition.timeZoneLabel} (${other === day ? "" : `${other} `}${formatLocalTime(date, SECOND_ZONE)} ${SECOND_ZONE_LABEL})`;
}

/** The UTC form Mailchimp takes for schedule_time: 2026-12-03T06:00:00+00:00. */
function mailchimpTime(date: Date): string {
  return `${date.toISOString().slice(0, 19)}+00:00`;
}

function nextQuarterHour(ms: number): Date {
  return new Date(Math.ceil(ms / QUARTER_MS) * QUARTER_MS);
}

// ── Where Mailchimp may be used ──────────────────────────────────────────

/**
 * Mailchimp is used only on the production deployment (VERCEL_ENV is
 * "production") or where BF_MANAGER_MAILCHIMP is "on", so a Preview never
 * writes to the shared live audience by accident.
 */
export function mailchimpAvailability(settings: Env): MailchimpAvailability {
  if ((settings.VERCEL_ENV ?? "").trim() === "production") {
    return { allowed: true };
  }
  if (
    (settings[MANAGER_MAILCHIMP_SETTING] ?? "").trim().toLowerCase() === "on"
  ) {
    return { allowed: true };
  }
  return {
    allowed: false,
    reason:
      "Mailchimp is not available here: the Webinar Manager uses Mailchimp only on the live site (production), or where BF_MANAGER_MAILCHIMP is on, so a Preview never changes the live audience. Nothing was requested.",
  };
}

// ── Names, payloads and the content fingerprint ──────────────────────────

/** A campaign's title, exactly as the operations tool's drafts: "<id> · NN · Name". */
export function campaignTitle(
  eventId: string,
  emailId: CampaignEmailId,
): string {
  return `${eventId} · ${emailId} · ${EMAIL_NAMES[emailId]}`;
}

/** The two saved segments' names, exactly as the operations tool's setup. */
export function segmentNamesFor(eventId: string): {
  readonly registered: string;
  readonly nonBuyers: string;
} {
  return {
    registered: `${eventId}: registered`,
    nonBuyers: `${eventId}: registered non-buyers`,
  };
}

/** A campaign's settings, exactly as created and updated. */
export function campaignSettings(
  title: string,
  subject: string,
): {
  readonly title: string;
  readonly subject_line: string;
  readonly preview_text: "";
  readonly from_name: string;
  readonly reply_to: string;
} {
  return {
    title,
    subject_line: subject,
    preview_text: "",
    from_name: SENDER_NAME,
    reply_to: REPLY_TO,
  };
}

/** The SHA-256 of a rendered email, as lower-case hex. */
export function contentFingerprint(html: string): string {
  return createHash("sha256").update(html, "utf8").digest("hex");
}

/**
 * The HTML sent to Mailchimp for a rendered email: the email without
 * Mailchimp's editing marks (withoutEditMarks) and with one comment, its
 * fingerprint, on its own line before the last </body>.
 */
export function campaignHtml(html: string): string {
  const mark = `<!-- ${FINGERPRINT_LABEL} ${contentFingerprint(html)} -->\n`;
  const sent = withoutEditMarks(html);
  // Looked for in the email as written: a lower-case copy can be longer
  // ("İ" becomes two characters), and its positions would be wrong here.
  const at = [...sent.matchAll(/<\/body\s*>/gi)].at(-1)?.index ?? -1;
  return at === -1
    ? `${sent}\n${mark}`
    : `${sent.slice(0, at)}${mark}${sent.slice(at)}`;
}

/**
 * Named entities decoded by the content check; any other stays as written,
 * so a copy that uses one makes the email read as changed. Beyond the
 * markup's own, the typographic ones a mail program may write in place of a
 * character: "→" is in the words of all seven emails, so a copy that spells
 * it &rarr; must still count as current (round 3 polish). Each code point is
 * the one the HTML standard's table of named character references gives.
 */
const NAMED_ENTITIES: ReadonlyMap<string, string> = new Map([
  ["amp", "&"],
  ["lt", "<"],
  ["gt", ">"],
  ["quot", '"'],
  ["apos", "'"],
  ["nbsp", " "],
  ["zwnj", "‌"],
  ["zwj", "‍"],
  ["shy", "­"],
  ["lsquo", "‘"],
  ["rsquo", "’"],
  ["ldquo", "“"],
  ["rdquo", "”"],
  ["ndash", "–"],
  ["mdash", "—"],
  ["hellip", "…"],
  ["middot", "·"],
  ["bull", "•"],
  ["copy", "©"],
  ["reg", "®"],
  ["trade", "™"],
  ["larr", "←"],
  ["uarr", "↑"],
  ["rarr", "→"],
  ["darr", "↓"],
  ["harr", "↔"],
  ["laquo", "«"],
  ["raquo", "»"],
  ["lsaquo", "‹"],
  ["rsaquo", "›"],
  ["sbquo", "‚"],
  ["bdquo", "„"],
  // Three spaces that look alike: U+2002, U+2003 and U+2009, in this order.
  ["ensp", " "],
  ["emsp", " "],
  ["thinsp", " "],
  ["euro", "€"],
  ["pound", "£"],
  ["deg", "°"],
  ["times", "×"],
]);

function decodeEntities(value: string): string {
  return value.replace(
    /&(#[xX][0-9a-fA-F]+|#[0-9]+|[A-Za-z][A-Za-z0-9]*);/g,
    (whole: string, name: string) => {
      if (name[0] !== "#") return NAMED_ENTITIES.get(name) ?? whole;
      const code =
        name[1] === "x" || name[1] === "X"
          ? Number.parseInt(name.slice(2), 16)
          : Number.parseInt(name.slice(1), 10);
      return Number.isSafeInteger(code) &&
        code <= 0x10ffff &&
        (code < 0xd800 || code > 0xdfff)
        ? String.fromCodePoint(code)
        : whole;
    },
  );
}

/**
 * The visible words with their white space collapsed as a reader's browser
 * lays them out (Codex W3 round 4): each run of tabs, line feeds, carriage
 * returns and spaces is one space, and none counts at either end. Nothing
 * else is white space here. JavaScript's \s also takes a no-break space, a
 * wide space and the zero-width no-break space (U+FEFF), which can stand in
 * for a space, join two words or push the join button off the screen, and
 * Chromium draws a form feed in the words as a character of its own.
 */
const collapse = (value: string) =>
  value.replace(/[\t\n\r ]+/g, " ").replace(/^ | $/g, "");
/**
 * An attribute's value with its white space collapsed the way the HTML
 * parser counts it: tab, line feed, form feed, carriage return and space
 * only. JavaScript's \s also takes a no-break space, which a mail program
 * keeps as part of a link.
 */
const tidy = (value: string) =>
  value.replace(/[\t\n\f\r ]+/g, " ").replace(/^ | $/g, "");
/** A name as the HTML parser folds it: ASCII capitals only. */
const asciiLower = (value: string) =>
  value.replace(/[A-Z]/g, (letter) => letter.toLowerCase());
/**
 * The next comment (its words in group 1), tag (quoted attribute values,
 * which may hold ">", "<!--" or "<style>", included) or a "<" that starts
 * neither, read from left to right as the parser reads them: a comment or
 * a <style> written inside an attribute's value stays part of that tag.
 */
const TOKEN = /<!--([\s\S]*?)-->|<(?:[^>"']|"[^"]*"|'[^']*')*>|</g;
/**
 * A tag that every reader parses alike, browsers and mail programs: a
 * doctype, or a name (group 2) after an optional slash (group 1), then its
 * attributes (group 3), each after white space, each value in double
 * quotes, single quotes or none (then without white space, quotes, "=",
 * "<", ">" or a backtick), and an optional slash before ">". White space is
 * the parser's own (tab, line feed, form feed, carriage return, space), so a
 * no-break space stays part of a name, as a mail program reads it. Any
 * other tag can be read in more than one way (Codex W3 round 3): an
 * attribute after a slash or run into a quoted value, an unquoted value
 * holding "=", a quote inside a name.
 */
const CANONICAL_TAG =
  /^<(?:!doctype[\t\n\f\r ][^>]*|(\/?)([A-Za-z][^\t\n\f\r />"'<=`]*)((?:[\t\n\f\r ]+[^\t\n\f\r />"'<=`]+(?:[\t\n\f\r ]*=[\t\n\f\r ]*(?:"[^"]*"|'[^']*'|[^\t\n\f\r "'<=>`]+))?)*)[\t\n\f\r ]*\/?)>$/i;
/**
 * The attributes of Mailchimp's template language that mark what its editor
 * may change. Any other mc:… attribute is sent, and compared, as written.
 */
const EDIT_MARK = /^mc:(?:edit|hideable|label|repeatable|variant)$/i;
/** One attribute of a canonical tag: its name, then its value in one of three forms. */
const ATTRIBUTE =
  /[\t\n\f\r ]+([^\t\n\f\r />"'<=`]+)(?:[\t\n\f\r ]*=[\t\n\f\r ]*(?:"([^"]*)"|'([^']*)'|([^\t\n\f\r "'<=>`]+)))?/g;
/**
 * A style attribute's value without the white space CSS ignores around each
 * ":" and ";" and at either end, and without its last ";" (Codex W3 round
 * 4). Nothing else changes: the declarations keep their order and their
 * values as written, white space inside them included (a font's quoted
 * name, say). The templates' styles hold no ":" or ";" inside a quoted name
 * or a url(), where white space would count. It runs in time linear in the
 * value's length, however much white space a stored copy holds: each piece
 * between the ":" and ";" is trimmed by a scan from each end, not by a
 * pattern that would try every start in a long run of white space.
 */
const styleValue = (value: string) =>
  value
    .split(/([:;])/)
    .map(trimParserSpace)
    .join("")
    .replace(/;$/, "");
/** A piece without the parser's white space at either end (styleValue). */
function trimParserSpace(piece: string): string {
  const space = (index: number) => "\t\n\f\r ".includes(piece.charAt(index));
  let start = 0;
  let end = piece.length;
  while (start < end && space(start)) start += 1;
  while (end > start && space(end - 1)) end -= 1;
  return piece.slice(start, end);
}
/** Elements whose words no reader sees, each up to its own end tag. */
const UNSEEN_ELEMENTS: ReadonlyMap<string, RegExp> = new Map([
  ["style", /<\/style(?=[\t\n\f\r />])/gi],
  ["title", /<\/title(?=[\t\n\f\r />])/gi],
]);
/**
 * Elements the rendered emails never use that change how what follows them
 * is read, or that a browser and a mail program read differently: a script
 * and the others whose words a browser does not read as markup (noscript,
 * frames, a text area, xmp, plaintext), SVG and MathML (read by other
 * rules), a template (never shown). A copy holding one is never current.
 */
const UNREAD_ELEMENTS: ReadonlySet<string> = new Set([
  "script",
  "noscript",
  "iframe",
  "noembed",
  "noframes",
  "textarea",
  "xmp",
  "plaintext",
  "svg",
  "math",
  "template",
]);

/**
 * The HTML without Mailchimp's own editing marks (EDIT_MARK) on its tags
 * (W4). They say which parts its template editor may change, and no mail
 * program reads them. What Mailchimp does with them in HTML set through its
 * API is not documented, so they are never sent, and a copy that still holds
 * them reads as the same email. Only whole attributes of a tag go: the
 * attributes are read one after another, so the same characters inside a
 * value, the words, a comment or a <style> stay.
 */
function withoutEditMarks(html: string): string {
  return html.replace(TOKEN, (token: string, comment?: string) =>
    comment !== undefined || !CANONICAL_TAG.test(token)
      ? token
      : token.replace(ATTRIBUTE, (attribute: string, name: string) =>
          EDIT_MARK.test(name) ? "" : attribute,
        ),
  );
}

/**
 * What an email shows and where it points, read the way a mail program reads
 * it, whatever Mailchimp does to the formatting: every tag and every HTML
 * comment, in document order, and the visible words (entities decoded,
 * white space collapsed as a browser lays it out: collapse) in runs cut at
 * each of them, so nothing moves among the words unnoticed (Codex W3 round
 * 4). A tag is its name (lower case, with the slash of a closing tag) and
 * all its attributes, each as its name (lower case) and value (decoded;
 * white space collapsed, or a style's as styleValue gives it), sorted
 * within the tag only, so a value never leaves its element; a <style> also
 * holds its rules (white space collapsed), which can hide or restyle
 * anything, and a <title> its words (decoded, white space collapsed), which
 * Mailchimp's merge pass reads as it reads the rest; the doctype counts
 * too, letter case aside. A comment counts as written, its runs of white
 * space collapsed but kept (Outlook's conditional parts, with their own
 * buttons and links, live in comments), except a fingerprint comment
 * (FINGERPRINT): one standing on its own is set aside as if it were not
 * there, while the same characters inside a tag stay part of its value.
 * Merge tags are compared apart from this, as Mailchimp finds them
 * (mergeTagsOf).
 *
 * So a link exchanged or moved to other words (Codex W3 round 3), a style,
 * class or other attribute changed, a tag added, deleted or moved (a button
 * wrapped in <details>, say), a <style> rule or a <title>'s words added or
 * changed, or a comment moved changes it; quotes, attribute order within a
 * tag, letter case of names, entity spelling, line endings, indentation and
 * other runs of white space, the white space CSS ignores in a style, and a
 * fingerprint comment do not. White space is the parser's own (tab, line
 * feed, form feed, carriage return, space), and in the words a browser's
 * (the same but the form feed), so a no-break, wide or zero-width space
 * written into a tag, an Outlook part or the words still counts.
 *
 * Null when the HTML holds anything a mail program could read differently
 * from this: a tag that is not canonical (CANONICAL_TAG), a "<" that starts
 * neither a comment nor a tag, an element in UNREAD_ELEMENTS, a <style> or
 * <title> left open, or a comment that a parser ends elsewhere ("<!-->",
 * "<!--->" or "--!>" inside). `stopped` is then told where (unreadableLine).
 */
function substanceOf(
  html: string,
  stopped?: (index: number) => void,
): {
  readonly words: readonly string[];
  readonly tags: readonly string[];
} | null {
  const stop = (index: number): null => {
    stopped?.(index);
    return null;
  };
  const words: string[] = [];
  const tags: string[] = [];
  const token = new RegExp(TOKEN);
  let run = "";
  let from = 0;
  for (let found = token.exec(html); found; found = token.exec(html)) {
    // Each stretch of words is decoded on its own: a comment set aside still
    // ends an entity, as it does for a reader.
    run += decodeEntities(html.slice(from, found.index));
    from = token.lastIndex;
    if (found[1] !== undefined) {
      if (/^-?>|--!>/.test(found[1])) return stop(found.index);
      // The fingerprint is set aside only here, standing as a comment of its
      // own, as if it were not there: the words on either side meet, as a
      // reader sees them. Written inside a tag (into a link's address, say),
      // it is part of that tag's value and compared with it: the link is
      // broken.
      if (FINGERPRINT.test(found[1])) continue;
      // Any other comment counts in its place, its runs of white space
      // collapsed, never dropped at the edges: a space after "<!--" counts,
      // as Outlook's parts open "<!--[if".
      words.push(collapse(run));
      tags.push(
        JSON.stringify(["!--", found[1].replace(/[\t\n\f\r ]+/g, " ")]),
      );
      run = "";
      continue;
    }
    const tag = CANONICAL_TAG.exec(found[0]);
    if (tag === null) return stop(found.index);
    const name = asciiLower(tag[2] ?? "");
    if (UNREAD_ELEMENTS.has(name)) return stop(found.index);
    // The words of a <style> or <title> are not markup: they run to its own
    // end tag, where reading goes on. They count with its tag: a <style>'s
    // rules as written, a <title>'s words decoded, as a parser reads each.
    // Mailchimp's merge pass reads a <title> too: a merge tag moved into one,
    // and spelled with "&#124;" where it stood, must count as a change.
    const rules: string[] = [];
    const end = tag[1] === "" ? UNSEEN_ELEMENTS.get(name) : undefined;
    if (end !== undefined) {
      end.lastIndex = from;
      const close = end.exec(html);
      if (close === null) return stop(found.index);
      const inside = html.slice(from, close.index);
      rules.push(tidy(name === "style" ? inside : decodeEntities(inside)));
      from = close.index;
      token.lastIndex = close.index;
    }
    const values = [...(tag[3] ?? "").matchAll(ATTRIBUTE)].map((attribute) => {
      const key = asciiLower(attribute[1]);
      const value = decodeEntities(
        attribute[2] ?? attribute[3] ?? attribute[4] ?? "",
      );
      return `${key}=${key === "style" ? styleValue(value) : tidy(value)}`;
    });
    words.push(collapse(run));
    // The doctype has no name: another one, or none, can change how a mail
    // program lays the email out.
    tags.push(
      JSON.stringify(
        tag[2] === undefined
          ? [asciiLower(tidy(found[0]))]
          : [`${tag[1]}${name}`, ...values.sort(), ...rules],
      ),
    );
    run = "";
  }
  words.push(collapse(`${run}${decodeEntities(html.slice(from))}`));
  return { words, tags };
}

/**
 * The line (from 1) of the first thing in an email's HTML that a mail program
 * could read in more than one way, or null when there is none (substanceOf).
 * The manager checks an email the owner wrote with it before saving: the
 * read-back from Mailchimp could not be compared with such an email unless
 * Mailchimp returned every character as sent.
 */
export function unreadableLine(html: string): number | null {
  let at = 0;
  const read = substanceOf(html, (index) => {
    at = index;
  });
  return read === null ? html.slice(0, at).split("\n").length : null;
}

/**
 * A Mailchimp merge tag as Mailchimp's merge pass finds it in the raw HTML:
 * "*|" up to the next "|*". A bar written %7C, as a link's address may
 * carry it, counts too: whether Mailchimp reads that form is UNVERIFIED,
 * and counting it can only make a copy read as changed.
 */
const MERGE_TAG = /\*(?:\||%7[cC])[\s\S]*?(?:\||%7[cC])\*/g;

/**
 * Every merge tag in an email's HTML, in order, exactly as written (Codex
 * W3 round 3 polish). Mailchimp replaces them in the raw HTML before any
 * mail program reads it, wherever they stand, a <title> included. A
 * conditional block, from *|IF:...|* or *|IFNOT:...|* to *|END:IF|*,
 * removes everything between, tags included, so a copy that reads as the
 * same email could still reach readers with its join button gone or
 * leading to the unsubscribe link. A merge tag spelled with an entity (the
 * bar as &#124;) is no merge tag to Mailchimp, which leaves it as written,
 * while substanceOf decodes it into one, and substanceOf collapses white
 * space. Each merge tag also keeps its place: substanceOf compares every
 * place one can stand, decoded where a parser decodes (the words, attribute
 * values and a <title>'s words, the last since Codex W3 round 4) and as
 * written elsewhere (comments, <style> rules, the doctype), so none can
 * move to another place while its old one spells it with an entity.
 */
function mergeTagsOf(html: string): readonly string[] {
  return html.match(MERGE_TAG) ?? [];
}

/**
 * True when Mailchimp's stored HTML is the rendered email this run would
 * send: exactly what was sent (line endings aside), or, once Mailchimp's own
 * editing marks (withoutEditMarks) and any
 * fingerprint comment standing on its own are set aside (substanceOf: one
 * inside a tag stays part of it), the same words, tags (every attribute
 * included), <style> rules, <title> words and comments, each in its place,
 * with the same merge tags in the same order (mergeTagsOf), so a copy
 * formatted otherwise still counts. A copy with anything else changed never
 * counts, whatever fingerprint it carries, and neither does one holding
 * markup a mail program could read differently (substanceOf is null).
 */
function contentCurrent(
  stored: string | null | undefined,
  html: string,
): boolean {
  if (typeof stored !== "string") return false;
  const normalised = withoutEditMarks(stored.replace(/\r\n?/g, "\n"));
  if (normalised === campaignHtml(html)) return true;
  const wanted = withoutEditMarks(html);
  const kept = substanceOf(normalised);
  const sent = substanceOf(wanted);
  return (
    kept !== null &&
    sent !== null &&
    sameList(mergeTagsOf(normalised), mergeTagsOf(wanted)) &&
    sameList(kept.words, sent.words) &&
    sameList(kept.tags, sent.tags)
  );
}

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((item, index) => item === b[index]);
}

// ── Errors ───────────────────────────────────────────────────────────────

/** Thrown by the guard: the request never left this process. */
export class RefusedRequestError extends Error {
  constructor(reason: string) {
    super(`refused a Mailchimp request: ${reason}`);
    this.name = "RefusedRequestError";
  }
}

/** Mailchimp answered unexpectedly or could not be reached. */
export class ProviderError extends Error {
  readonly status: number | null;
  constructor(message: string, status: number | null = null) {
    super(message);
    this.name = "ProviderError";
    this.status = status;
  }
}

function refuse(reason: string): never {
  throw new RefusedRequestError(reason);
}

// ── The guard: one allow-list for every request ──────────────────────────

export type RouteName =
  | "account"
  | "audience"
  | "segments"
  | "campaigns"
  | "campaign"
  | "campaign-content"
  | "segment-create"
  | "campaign-create"
  | "campaign-update"
  | "campaign-content-set"
  | "campaign-schedule"
  | "campaign-unschedule";

export type GuardPolicy = {
  readonly settings: MailchimpSettings;
  /** The operation's routes (PROFILES). */
  readonly routes: readonly RouteName[];
  /** The campaigns this run may change: update, content, schedule, unschedule. */
  readonly campaignIds: ReadonlySet<string>;
  /** The titles a created or updated campaign may carry. */
  readonly titles: ReadonlySet<string>;
  /** The names a created tag or segment may carry. */
  readonly segmentNames: ReadonlySet<string>;
};

type BodyCheck = (
  body: unknown,
  context: { readonly policy: GuardPolicy; readonly shown: string },
) => void;

type Route = {
  readonly name: RouteName;
  readonly method: "GET" | "POST" | "PATCH" | "PUT";
  readonly pattern: RegExp;
  readonly query: readonly string[];
  /** The capture group that must be this audience's id, or 0. */
  readonly listGroup: number;
  /** The capture group that must be a campaign this run may change, or 0. */
  readonly campaignGroup: number;
  /** Listings must be filtered to this audience (list_id). */
  readonly listFilter: boolean;
  readonly body: BodyCheck | null;
};

function route(
  name: RouteName,
  method: Route["method"],
  pattern: RegExp,
  extra: Partial<Omit<Route, "name" | "method" | "pattern">> = {},
): Route {
  return {
    name,
    method,
    pattern,
    query: extra.query ?? [],
    listGroup: extra.listGroup ?? 0,
    campaignGroup: extra.campaignGroup ?? 0,
    listFilter: extra.listFilter ?? false,
    body: extra.body ?? null,
  };
}

const PAGING = ["count", "offset", "fields"];
const CAMPAIGN_ID = "([A-Za-z0-9]{1,64})";
const QUARTER_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:(?:00|15|30|45):00\+00:00$/;
/** Provider actions that are never allowed, by name. */
const FORBIDDEN_ACTION =
  /\/actions\/(?:send|test|pause|resume|replicate|cancel-send|create-resend)(?:\/|$)/i;

function checkSegmentBody(
  body: unknown,
  { policy, shown }: { readonly policy: GuardPolicy; readonly shown: string },
): void {
  if (!isRecord(body)) refuse(`${shown}: a segment needs a JSON object`);
  if (
    !Object.keys(body).every((key) =>
      ["name", "static_segment", "options"].includes(key),
    )
  ) {
    refuse(`${shown}: unexpected segment fields`);
  }
  if (typeof body.name !== "string" || !policy.segmentNames.has(body.name)) {
    refuse(
      `${shown}: only this webinar's own tags and segments may be created`,
    );
  }
  const isTag = hasOwn(body, "static_segment");
  const isSaved = hasOwn(body, "options");
  if (isTag === isSaved) {
    refuse(`${shown}: a segment is either a tag or a saved segment`);
  }
  if (
    isTag &&
    !(Array.isArray(body.static_segment) && body.static_segment.length === 0)
  ) {
    refuse(`${shown}: a new tag starts empty; the Manager never tags contacts`);
  }
  if (isSaved) {
    const options = body.options;
    const valid =
      isRecord(options) &&
      Object.keys(options).every(
        (key) => key === "match" || key === "conditions",
      ) &&
      (options.match === "any" || options.match === "all") &&
      Array.isArray(options.conditions) &&
      options.conditions.length > 0 &&
      options.conditions.length <= MAX_SEGMENT_CONDITIONS &&
      options.conditions.every(
        (condition: unknown) =>
          isRecord(condition) &&
          Object.keys(condition).length === 4 &&
          condition.condition_type === "StaticSegment" &&
          condition.field === "static_segment" &&
          (condition.op === "static_is" || condition.op === "static_not") &&
          typeof condition.value === "number" &&
          Number.isSafeInteger(condition.value) &&
          condition.value > 0,
      );
    if (!valid) {
      refuse(
        `${shown}: a saved segment may only test tags, with 1 to ${MAX_SEGMENT_CONDITIONS} conditions`,
      );
    }
  }
}

function validRecipients(value: unknown, policy: GuardPolicy): boolean {
  if (!isRecord(value) || !hasExactKeys(value, ["list_id", "segment_opts"])) {
    return false;
  }
  const options = value.segment_opts;
  return (
    value.list_id === policy.settings.audienceId &&
    isRecord(options) &&
    hasExactKeys(options, ["saved_segment_id"]) &&
    typeof options.saved_segment_id === "number" &&
    Number.isSafeInteger(options.saved_segment_id) &&
    options.saved_segment_id > 0
  );
}

function validSettings(value: unknown, policy: GuardPolicy): boolean {
  return (
    isRecord(value) &&
    hasExactKeys(value, [
      "title",
      "subject_line",
      "preview_text",
      "from_name",
      "reply_to",
    ]) &&
    typeof value.title === "string" &&
    policy.titles.has(value.title) &&
    typeof value.subject_line === "string" &&
    value.subject_line.trim() !== "" &&
    value.subject_line.length <= MAX_SUBJECT_LENGTH &&
    value.preview_text === "" &&
    value.from_name === SENDER_NAME &&
    value.reply_to === REPLY_TO
  );
}

function checkCampaignCreateBody(
  body: unknown,
  { policy, shown }: { readonly policy: GuardPolicy; readonly shown: string },
): void {
  const valid =
    isRecord(body) &&
    hasExactKeys(body, ["type", "recipients", "settings"]) &&
    body.type === "regular" &&
    validRecipients(body.recipients, policy) &&
    validSettings(body.settings, policy);
  if (!valid) {
    refuse(
      `${shown}: only a regular email for this audience and one of this webinar's segments, with its own title and the BF sender, may be created`,
    );
  }
}

function checkCampaignUpdateBody(
  body: unknown,
  { policy, shown }: { readonly policy: GuardPolicy; readonly shown: string },
): void {
  const valid =
    isRecord(body) &&
    hasExactKeys(body, ["recipients", "settings"]) &&
    validRecipients(body.recipients, policy) &&
    validSettings(body.settings, policy);
  if (!valid) {
    refuse(
      `${shown}: only the audience, segment, title, subject and BF sender of this webinar's own emails may change`,
    );
  }
}

function checkContentBody(
  body: unknown,
  { shown }: { readonly policy: GuardPolicy; readonly shown: string },
): void {
  const valid =
    isRecord(body) &&
    hasExactKeys(body, ["html"]) &&
    typeof body.html === "string" &&
    body.html.trim() !== "" &&
    body.html.length <= MAX_HTML_LENGTH;
  if (!valid) refuse(`${shown}: only an email's HTML may be set`);
}

function checkScheduleBody(
  body: unknown,
  { shown }: { readonly policy: GuardPolicy; readonly shown: string },
): void {
  const valid =
    isRecord(body) &&
    hasExactKeys(body, ["schedule_time", "timewarp"]) &&
    body.timewarp === false &&
    typeof body.schedule_time === "string" &&
    QUARTER_UTC.test(body.schedule_time) &&
    Number.isFinite(Date.parse(body.schedule_time));
  if (!valid) {
    refuse(
      `${shown}: only a quarter-hour UTC time without Timewarp or batch delivery may be scheduled`,
    );
  }
}

/** Every request the Manager can make, by name. Nothing else is ever sent. */
const ROUTES: readonly Route[] = [
  route("account", "GET", /^\/$/, { query: ["fields"] }),
  route("audience", "GET", /^\/lists\/([^/]+)$/, {
    query: ["fields"],
    listGroup: 1,
  }),
  route("segments", "GET", /^\/lists\/([^/]+)\/segments$/, {
    query: PAGING,
    listGroup: 1,
  }),
  route("campaigns", "GET", /^\/campaigns$/, {
    query: ["count", "offset", "fields", "list_id"],
    listFilter: true,
  }),
  route("campaign", "GET", new RegExp(`^/campaigns/${CAMPAIGN_ID}$`), {
    query: ["fields"],
  }),
  route(
    "campaign-content",
    "GET",
    new RegExp(`^/campaigns/${CAMPAIGN_ID}/content$`),
    { query: ["fields"] },
  ),
  route("segment-create", "POST", /^\/lists\/([^/]+)\/segments$/, {
    listGroup: 1,
    body: checkSegmentBody,
  }),
  route("campaign-create", "POST", /^\/campaigns$/, {
    body: checkCampaignCreateBody,
  }),
  route("campaign-update", "PATCH", new RegExp(`^/campaigns/${CAMPAIGN_ID}$`), {
    campaignGroup: 1,
    body: checkCampaignUpdateBody,
  }),
  route(
    "campaign-content-set",
    "PUT",
    new RegExp(`^/campaigns/${CAMPAIGN_ID}/content$`),
    { campaignGroup: 1, body: checkContentBody },
  ),
  route(
    "campaign-schedule",
    "POST",
    new RegExp(`^/campaigns/${CAMPAIGN_ID}/actions/schedule$`),
    { campaignGroup: 1, body: checkScheduleBody },
  ),
  route(
    "campaign-unschedule",
    "POST",
    new RegExp(`^/campaigns/${CAMPAIGN_ID}/actions/unschedule$`),
    { campaignGroup: 1 },
  ),
];

const READ_ROUTES: readonly RouteName[] = [
  "account",
  "audience",
  "segments",
  "campaigns",
  "campaign",
  "campaign-content",
];

/** The routes each operation may use. */
export const PROFILES: Readonly<
  Record<ManagerOperation, readonly RouteName[]>
> = {
  status: READ_ROUTES,
  prepare: [
    ...READ_ROUTES,
    "segment-create",
    "campaign-create",
    "campaign-update",
    "campaign-content-set",
  ],
  schedule: [...READ_ROUTES, "campaign-schedule"],
  unschedule: [...READ_ROUTES, "campaign-unschedule"],
};

/** A path for messages: the audience id is never shown. */
function describePath(path: string, audienceId: string): string {
  return path
    .split("/")
    .map((part) => {
      if (part === "") return part;
      if (part === audienceId) return "{audience}";
      return /^[A-Za-z0-9_-]{1,40}$/.test(part) ? part : "{...}";
    })
    .join("/");
}

/**
 * Checks one request against the allow-list and the policy; returns the
 * route's name or throws RefusedRequestError. Pure: it sends nothing.
 */
export function authoriseRequest(
  input: unknown,
  init: RequestInit | undefined,
  policy: GuardPolicy,
): RouteName {
  const method = String(init?.method ?? "GET").toUpperCase();
  if (typeof input !== "string" && !(input instanceof URL)) {
    refuse("only plain addresses are accepted");
  }
  const raw = String(input);
  if (hasControlCharacter(raw) || /[\s\\]/.test(raw)) {
    refuse("unexpected characters in the address");
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    refuse("malformed address");
  }
  const origin = `https://${policy.settings.server}.api.mailchimp.com`;
  if (
    url.origin !== origin ||
    url.username ||
    url.password ||
    url.hash ||
    !raw.startsWith(`${origin}/`)
  ) {
    refuse("not the Mailchimp API address for these settings");
  }
  const rawPath = raw.slice(origin.length).split("?")[0];
  if (
    rawPath !== url.pathname ||
    url.pathname.includes("%") ||
    url.pathname.includes("//")
  ) {
    refuse("the address is not in plain form");
  }
  if (!url.pathname.startsWith("/3.0/")) {
    refuse("not a Marketing API 3.0 address");
  }
  const path = url.pathname.slice("/3.0".length);
  const shown = `${method} ${describePath(path, policy.settings.audienceId)}`;
  if (FORBIDDEN_ACTION.test(path)) {
    refuse(
      `${shown}: sending, test-sending, pausing, resuming, replicating and cancelling are never allowed`,
    );
  }
  const matched = ROUTES.find(
    (candidate) => candidate.method === method && candidate.pattern.test(path),
  );
  if (!matched) {
    refuse(
      /\/actions(?:\/|$)/i.test(path)
        ? `${shown}: provider actions other than schedule and unschedule are never allowed`
        : `${shown} is not on the allow-list`,
    );
  }
  if (!policy.routes.includes(matched.name)) {
    refuse(`${shown} is not allowed in this operation`);
  }
  const groups = matched.pattern.exec(path) ?? [];
  if (
    matched.listGroup &&
    groups[matched.listGroup] !== policy.settings.audienceId
  ) {
    refuse(`${shown}: only the audience named by MAILCHIMP_AUDIENCE_ID`);
  }
  if (
    matched.campaignGroup &&
    !policy.campaignIds.has(groups[matched.campaignGroup] ?? "")
  ) {
    refuse(`${shown}: not one of the campaigns this run may change`);
  }
  for (const key of url.searchParams.keys()) {
    if (!matched.query.includes(key)) {
      refuse(`${shown}: query parameter not allowed`);
    }
  }
  for (const key of ["count", "offset"]) {
    const value = url.searchParams.get(key);
    if (value !== null && !/^\d{1,6}$/.test(value)) {
      refuse(`${shown}: ${key} must be a whole number`);
    }
  }
  if (
    matched.listFilter &&
    url.searchParams.get("list_id") !== policy.settings.audienceId
  ) {
    refuse(`${shown}: listings must be filtered to MAILCHIMP_AUDIENCE_ID`);
  }
  const rawBody = init?.body;
  if (matched.body) {
    if (typeof rawBody !== "string")
      refuse(`${shown}: the body must be JSON text`);
    let body: unknown;
    try {
      body = JSON.parse(rawBody);
    } catch {
      refuse(`${shown}: the body is not JSON`);
    }
    matched.body(body, { policy, shown });
  } else if (rawBody !== undefined && rawBody !== null) {
    refuse(`${shown}: this request takes no body`);
  }
  return matched.name;
}

export type GuardedFetch = ((
  input: string | URL,
  init?: RequestInit,
) => Promise<Response>) & {
  /** The guard's refusals, in order (for reports and tests). */
  readonly refused: readonly string[];
};

/**
 * Wraps a fetch so that every request passes authoriseRequest() first: a
 * refused request rejects with RefusedRequestError and the transport is
 * never called. Every request it lets through gets `redirect: "error"`.
 * `campaignIds` may grow while the run goes on (campaigns it creates).
 */
export function createGuardedFetch(options: {
  readonly fetch: typeof fetch;
  readonly settings: MailchimpSettings;
  readonly routes: readonly RouteName[];
  readonly campaignIds?: ReadonlySet<string>;
  readonly titles?: ReadonlySet<string>;
  readonly segmentNames?: ReadonlySet<string>;
}): GuardedFetch {
  const transport = options.fetch;
  if (typeof transport !== "function") {
    throw new TypeError("createGuardedFetch needs a fetch function");
  }
  const policy: GuardPolicy = {
    settings: options.settings,
    routes: [...options.routes],
    campaignIds: options.campaignIds ?? new Set<string>(),
    titles: options.titles ?? new Set<string>(),
    segmentNames: options.segmentNames ?? new Set<string>(),
  };
  const refused: string[] = [];
  const guarded = async (
    input: string | URL,
    init: RequestInit = {},
  ): Promise<Response> => {
    try {
      authoriseRequest(input, init, policy);
    } catch (error) {
      if (error instanceof RefusedRequestError) refused.push(error.message);
      throw error;
    }
    return transport(String(input), {
      ...init,
      method: String(init.method ?? "GET").toUpperCase(),
      redirect: "error",
    });
  };
  return Object.assign(guarded, { refused });
}

// ── The client ───────────────────────────────────────────────────────────

type Answer = { readonly status: number; readonly data: unknown };

type Client = {
  readonly counters: { requests: number; writes: number };
  get(
    path: string,
    query?: Readonly<Record<string, string | number>>,
    allow?: readonly number[],
  ): Promise<Answer>;
  send(
    method: "POST" | "PATCH" | "PUT",
    path: string,
    body?: unknown,
  ): Promise<Answer>;
};

function timeoutFrom(timeoutMs: number | undefined): number {
  if (
    typeof timeoutMs !== "number" ||
    !Number.isFinite(timeoutMs) ||
    timeoutMs < 1
  ) {
    return DEFAULT_TIMEOUT_MS;
  }
  return Math.min(Math.floor(timeoutMs), MAX_TIMEOUT_MS);
}

/** The body as UTF-8 text, read up to MAX_RESPONSE_BYTES; null when unreadable. */
async function readText(response: Response): Promise<string | null> {
  const stream = response.body;
  if (stream === null || stream === undefined) return "";
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!ArrayBuffer.isView(value)) {
        void reader.cancel().catch(() => undefined);
        return null;
      }
      size += value.byteLength;
      if (size > MAX_RESPONSE_BYTES) {
        void reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(
        new Uint8Array(value.buffer, value.byteOffset, value.byteLength),
      );
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

async function readJson(response: Response): Promise<unknown> {
  const body = await readText(response);
  if (body === null || body.trim() === "") return null;
  try {
    return JSON.parse(body) as unknown;
  } catch {
    return null;
  }
}

/** Mailchimp's error title and field names only: never `detail`. */
function problemSummary(problem: unknown): string {
  if (!isRecord(problem)) return "";
  const title =
    typeof problem.title === "string" &&
    /^[A-Za-z][A-Za-z ]{0,59}$/.test(problem.title)
      ? ` (${problem.title})`
      : "";
  const fields = Array.isArray(problem.errors)
    ? problem.errors.flatMap((item: unknown) =>
        isRecord(item) &&
        typeof item.field === "string" &&
        /^[A-Za-z0-9_.[\]-]{1,64}$/.test(item.field)
          ? [item.field]
          : [],
      )
    : [];
  return `${title}${fields.length ? `; fields: ${fields.slice(0, 5).join(", ")}` : ""}`;
}

function failureKind(error: unknown): string {
  const name = error instanceof Error ? error.name : "";
  if (name === "TimeoutError" || name === "AbortError") {
    return "no answer in time";
  }
  const cause =
    error instanceof Error && isRecord(error.cause) ? error.cause : null;
  const code = cause ? cause.code : undefined;
  return `could not reach Mailchimp${
    typeof code === "string" && /^[A-Z0-9_]{2,40}$/.test(code)
      ? ` (${code})`
      : ""
  }`;
}

/**
 * A small Marketing API client on top of a guarded fetch. Statuses listed
 * in `allow` come back as answers; any other failure throws ProviderError
 * (a refusal by the guard throws RefusedRequestError).
 */
function createClient(
  settings: MailchimpSettings,
  guarded: GuardedFetch,
  timeoutMs: number,
): Client {
  const base = `https://${settings.server}.api.mailchimp.com/3.0`;
  const authorization = `Basic ${Buffer.from(`anystring:${settings.apiKey}`).toString("base64")}`;
  const counters = { requests: 0, writes: 0 };

  async function exchange(
    method: string,
    url: URL,
    body: unknown,
    allow: readonly number[],
    shown: string,
    signal: AbortSignal,
  ): Promise<Answer> {
    const headers: Record<string, string> = {
      Authorization: authorization,
      Accept: "application/json",
    };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    counters.requests += 1;
    if (method !== "GET") counters.writes += 1;
    let response: Response;
    try {
      response = await guarded(url.href, {
        method,
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        cache: "no-store",
        signal,
      });
    } catch (error) {
      if (error instanceof RefusedRequestError) {
        counters.requests -= 1;
        if (method !== "GET") counters.writes -= 1;
        throw error;
      }
      throw new ProviderError(`${shown}: ${failureKind(error)}`);
    }
    if (
      typeof response !== "object" ||
      response === null ||
      typeof response.status !== "number"
    ) {
      throw new ProviderError(`${shown}: an unexpected answer`);
    }
    if (response.ok || allow.includes(response.status)) {
      const data = response.status === 204 ? null : await readJson(response);
      return { status: response.status, data };
    }
    const problem = await readJson(response);
    throw new ProviderError(
      `${shown}: Mailchimp answered HTTP ${response.status}${problemSummary(problem)}`,
      response.status,
    );
  }

  async function request(
    method: "GET" | "POST" | "PATCH" | "PUT",
    path: string,
    options: {
      readonly query?: Readonly<Record<string, string | number>>;
      readonly body?: unknown;
      readonly allow?: readonly number[];
    } = {},
  ): Promise<Answer> {
    const url = new URL(`${base}${path}`);
    for (const [key, value] of Object.entries(options.query ?? {})) {
      url.searchParams.set(key, String(value));
    }
    const shown = `${method} ${describePath(path, settings.audienceId)}`;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new ProviderError(`${shown}: no answer in time`));
      }, timeoutMs);
    });
    try {
      return await Promise.race([
        exchange(
          method,
          url,
          options.body,
          options.allow ?? [],
          shown,
          controller.signal,
        ),
        deadline,
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    counters,
    get: (path, query = {}, allow = []) =>
      request("GET", path, { query, allow }),
    send: (method, path, body) => request(method, path, { body }),
  };
}

async function listAll(
  client: Client,
  path: string,
  key: string,
  query: Readonly<Record<string, string>> = {},
): Promise<unknown[]> {
  const items: unknown[] = [];
  const seen = new Set<string>();
  let offset = 0;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const { data } = await client.get(path, {
      ...query,
      count: PAGE_SIZE,
      offset,
    });
    const batch = isRecord(data) ? data[key] : undefined;
    if (!Array.isArray(batch)) {
      throw new ProviderError(`an unexpected answer while listing ${key}`);
    }
    for (const item of batch) {
      const id = isRecord(item) ? String(item.id) : "";
      if (!seen.has(id)) {
        seen.add(id);
        items.push(item);
      }
    }
    offset += batch.length;
    const total =
      isRecord(data) &&
      typeof data.total_items === "number" &&
      Number.isSafeInteger(data.total_items)
        ? data.total_items
        : null;
    if (batch.length < PAGE_SIZE || (total !== null && offset >= total)) {
      return items;
    }
  }
  throw new ProviderError(`more than ${MAX_PAGES * PAGE_SIZE} ${key}`);
}

type SegmentInfo = {
  readonly id: number;
  readonly name: string;
  readonly type: string;
  readonly match: string | null;
  readonly conditions: readonly {
    readonly condition_type: unknown;
    readonly field: unknown;
    readonly op: unknown;
    readonly value: unknown;
  }[];
};

type CampaignInfo = {
  readonly id: string;
  readonly type: string;
  readonly status: string;
  readonly sendTime: Date | null;
  readonly listId: string;
  readonly savedSegmentId: string | null;
  readonly title: string;
  readonly subject: string;
  readonly preview: string;
  readonly fromName: string;
  readonly replyTo: string;
};

function normaliseSegment(item: unknown): SegmentInfo {
  const id = isRecord(item) ? Number(item.id) : NaN;
  if (
    !isRecord(item) ||
    !Number.isSafeInteger(id) ||
    id <= 0 ||
    typeof item.name !== "string" ||
    typeof item.type !== "string"
  ) {
    throw new ProviderError("Mailchimp returned a segment in an unknown shape");
  }
  const options = isRecord(item.options) ? item.options : {};
  return {
    id,
    name: item.name,
    type: item.type,
    match: typeof options.match === "string" ? options.match : null,
    conditions: Array.isArray(options.conditions)
      ? options.conditions.filter(isRecord).map((condition) => ({
          condition_type: condition.condition_type,
          field: condition.field,
          op: condition.op,
          value: condition.value,
        }))
      : [],
  };
}

function normaliseCampaign(item: unknown): CampaignInfo {
  if (!isRecord(item) || typeof item.id !== "string" || !item.id) {
    throw new ProviderError(
      "Mailchimp returned a campaign in an unknown shape",
    );
  }
  const settings = isRecord(item.settings) ? item.settings : {};
  const recipients = isRecord(item.recipients) ? item.recipients : {};
  const segmentOpts = isRecord(recipients.segment_opts)
    ? recipients.segment_opts
    : {};
  const savedId = segmentOpts.saved_segment_id;
  return {
    id: item.id,
    type: text(item.type),
    status: text(item.status),
    sendTime: parseTime(item.send_time),
    listId: text(recipients.list_id),
    savedSegmentId:
      savedId === undefined || savedId === null || savedId === ""
        ? null
        : String(savedId),
    title: text(settings.title),
    subject: text(settings.subject_line),
    preview: text(settings.preview_text),
    fromName: text(settings.from_name),
    replyTo: text(settings.reply_to),
  };
}

type Snapshot = {
  readonly segments: readonly SegmentInfo[];
  readonly campaigns: readonly CampaignInfo[];
};

/** The audience (it must exist), its segments and its campaigns. */
async function readSnapshot(
  client: Client,
  audienceId: string,
  { segments = true }: { readonly segments?: boolean } = {},
): Promise<Snapshot> {
  const list = await client.get(
    `/lists/${audienceId}`,
    { fields: "id" },
    [404],
  );
  if (list.status === 404) {
    throw new ProviderError(
      "the audience named by MAILCHIMP_AUDIENCE_ID does not exist for this API key",
      404,
    );
  }
  return {
    segments: segments
      ? (
          await listAll(client, `/lists/${audienceId}/segments`, "segments")
        ).map(normaliseSegment)
      : [],
    campaigns: (
      await listAll(client, "/campaigns", "campaigns", { list_id: audienceId })
    ).map(normaliseCampaign),
  };
}

/**
 * The stored HTML of each campaign, read a few at a time. With `tolerant`,
 * a campaign whose content cannot be read maps to null instead of failing.
 */
async function readContents(
  client: Client,
  campaigns: readonly CampaignInfo[],
  tolerant: boolean,
): Promise<Map<string, string | null>> {
  const contents = new Map<string, string | null>();
  const queue = [...new Set(campaigns.map((campaign) => campaign.id))];
  const worker = async () => {
    for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
      try {
        const { data } = await client.get(`/campaigns/${id}/content`, {
          fields: "html",
        });
        contents.set(
          id,
          isRecord(data) && typeof data.html === "string" ? data.html : null,
        );
      } catch (error) {
        if (!tolerant || !(error instanceof ProviderError)) throw error;
        contents.set(id, null);
      }
    }
  };
  await Promise.all(
    Array.from(
      { length: Math.min(CONTENT_READS_AT_ONCE, queue.length) },
      worker,
    ),
  );
  return contents;
}

// ── What the webinar needs in Mailchimp (one session) ────────────────────

type Condition = {
  readonly op: "static_is" | "static_not";
  readonly tag: string;
};

type SegmentPlan = {
  readonly key: "registered" | "non-buyers";
  readonly name: string;
  readonly match: "any" | "all";
  readonly conditions: readonly Condition[];
  readonly rule: string;
};

type Layout = {
  readonly eventId: string;
  /** Created when missing: the seat tag and the no-offer tag. */
  readonly tags: readonly { readonly name: string; readonly role: string }[];
  /** Never created: the standing exclusion tag and the buyer tags. */
  readonly requiredTags: readonly {
    readonly name: string;
    readonly role: string;
  }[];
  readonly segments: readonly SegmentPlan[];
};

function ruleText(
  match: "any" | "all",
  conditions: readonly Condition[],
): string {
  return `${match === "any" ? "any of" : "all of"}: ${conditions
    .map(
      (condition) =>
        `${condition.op === "static_is" ? "has" : "not"} ${condition.tag}`,
    )
    .join(", ")}`;
}

/** The tool's campaignLayout for one session. */
function layoutFor(definition: CampaignDefinition): Layout {
  const seatTag = definition.sessions[0].seatTag;
  const names = segmentNamesFor(definition.id);
  const registered: Condition[] = [{ op: "static_is", tag: seatTag }];
  const nonBuyers: Condition[] = [
    { op: "static_is", tag: seatTag },
    ...definition.buyerTags.map((tag): Condition => ({
      op: "static_not",
      tag,
    })),
    { op: "static_not", tag: definition.noOfferTag },
  ];
  return {
    eventId: definition.id,
    tags: [
      { name: seatTag, role: "seat tag" },
      { name: definition.noOfferTag, role: "no-offer tag" },
    ],
    requiredTags: [
      { name: definition.exclusionTag, role: "standing exclusion tag" },
      ...definition.buyerTags.map((name) => ({ name, role: "buyer tag" })),
    ],
    segments: [
      {
        key: "registered",
        name: names.registered,
        match: "any",
        conditions: registered,
        rule: ruleText("any", registered),
      },
      {
        key: "non-buyers",
        name: names.nonBuyers,
        match: "all",
        conditions: nonBuyers,
        rule: ruleText("all", nonBuyers),
      },
    ],
  };
}

function sameRule(
  existing: SegmentInfo,
  expected: SegmentPlan,
  tagIds: ReadonlyMap<string, number>,
): boolean {
  if (existing.match !== expected.match) return false;
  const wanted = expected.conditions.map((condition) =>
    tagIds.has(condition.tag)
      ? `StaticSegment|static_segment|${condition.op}|${tagIds.get(condition.tag)}`
      : null,
  );
  if (wanted.some((item) => item === null)) return false;
  const present = existing.conditions.map(
    (condition) =>
      `${String(condition.condition_type)}|${String(condition.field)}|${String(condition.op)}|${String(condition.value)}`,
  );
  return sameMultiset(wanted as string[], present);
}

type SetupPlan = {
  readonly errors: string[];
  readonly present: string[];
  readonly tagsToCreate: { readonly name: string; readonly role: string }[];
  readonly segmentsToCreate: SegmentPlan[];
  readonly tagIds: Map<string, number>;
  readonly segmentIds: Map<SegmentPlan["key"], number>;
};

/**
 * The tool's planSetup: what is in place, what to create, and the errors
 * that block every write (a name that exists more than once, a twin that
 * differs only in letter case, the wrong kind, a different rule, a missing
 * standing tag: the Manager never creates `webinar` or `premium`).
 */
function setupPlan(layout: Layout, snapshot: Snapshot): SetupPlan {
  const errors: string[] = [];
  const present: string[] = [];
  const tagsToCreate: { name: string; role: string }[] = [];
  const segmentsToCreate: SegmentPlan[] = [];
  const tagIds = new Map<string, number>();
  const segmentIds = new Map<SegmentPlan["key"], number>();
  const named = (name: string) =>
    snapshot.segments.filter((segment) => segment.name === name);
  const caseTwin = (name: string) =>
    snapshot.segments.some(
      (segment) =>
        segment.name !== name &&
        segment.name.toLowerCase() === name.toLowerCase(),
    );

  for (const tag of layout.requiredTags) {
    const found = named(tag.name);
    if (found.length === 0) {
      errors.push(
        `the ${tag.role} ${tag.name} is missing in Mailchimp; the Manager never creates it (is MAILCHIMP_AUDIENCE_ID BF's audience?)`,
      );
    } else if (found.length > 1) {
      errors.push(
        `the tag ${tag.name} exists ${found.length} times in Mailchimp`,
      );
    } else if (found[0].type !== "static") {
      errors.push(`${tag.name} exists in Mailchimp but is not a tag`);
    } else {
      tagIds.set(tag.name, found[0].id);
      present.push(`the ${tag.role} ${tag.name} is in place`);
    }
  }
  for (const tag of layout.tags) {
    const found = named(tag.name);
    if (found.length === 0) {
      if (caseTwin(tag.name)) {
        errors.push(
          `a tag or segment differing from ${tag.name} only in letter case exists in Mailchimp`,
        );
      } else {
        tagsToCreate.push(tag);
      }
    } else if (found.length > 1) {
      errors.push(
        `the tag ${tag.name} exists ${found.length} times in Mailchimp`,
      );
    } else if (found[0].type !== "static") {
      errors.push(`${tag.name} exists in Mailchimp but is not a tag`);
    } else {
      tagIds.set(tag.name, found[0].id);
      present.push(`the ${tag.role} ${tag.name} is in place`);
    }
  }
  for (const segment of layout.segments) {
    const found = named(segment.name);
    if (found.length === 0) {
      if (caseTwin(segment.name)) {
        errors.push(
          `a segment differing from "${segment.name}" only in letter case exists in Mailchimp`,
        );
      } else {
        segmentsToCreate.push(segment);
      }
    } else if (found.length > 1) {
      errors.push(
        `the segment "${segment.name}" exists ${found.length} times in Mailchimp`,
      );
    } else if (found[0].type !== "saved") {
      errors.push(
        `"${segment.name}" exists in Mailchimp but is not a saved segment`,
      );
    } else if (!sameRule(found[0], segment, tagIds)) {
      errors.push(
        `the segment "${segment.name}" exists in Mailchimp with a different rule (expected ${segment.rule})`,
      );
    } else {
      segmentIds.set(segment.key, found[0].id);
      present.push(`the segment "${segment.name}" is in place`);
    }
  }
  return {
    errors,
    present,
    tagsToCreate,
    segmentsToCreate,
    tagIds,
    segmentIds,
  };
}

/** What one campaign should hold. */
type Expectation = {
  readonly id: CampaignEmailId;
  readonly title: string;
  readonly subject: string;
  readonly html: string;
  readonly segment: SegmentPlan;
};

/** The campaigns found under each of the six titles. */
function campaignsByEmail(
  eventId: string,
  snapshot: Snapshot,
): Map<CampaignEmailId, CampaignInfo[]> {
  const found = new Map<CampaignEmailId, CampaignInfo[]>();
  for (const id of CAMPAIGN_EMAIL_IDS) {
    const title = campaignTitle(eventId, id);
    found.set(
      id,
      snapshot.campaigns.filter((campaign) => campaign.title === title),
    );
  }
  return found;
}

function settingsCurrent(
  campaign: CampaignInfo,
  expected: Expectation,
): boolean {
  return (
    campaign.title === expected.title &&
    campaign.subject === expected.subject &&
    campaign.preview === "" &&
    campaign.fromName === SENDER_NAME &&
    campaign.replyTo === REPLY_TO
  );
}

function recipientsCurrent(
  campaign: CampaignInfo,
  segmentId: number | null,
  audienceId: string,
): boolean {
  return (
    campaign.type === "regular" &&
    campaign.listId === audienceId &&
    segmentId !== null &&
    campaign.savedSegmentId === String(segmentId)
  );
}

function statusWords(
  campaign: CampaignInfo,
  definition: CampaignDefinition,
): string {
  const at = campaign.sendTime
    ? ` for ${when(campaign.sendTime, definition)}`
    : "";
  switch (campaign.status) {
    case "schedule":
      return `scheduled${at}`;
    case "sending":
      return "sending now";
    case "sent":
      return `already sent${campaign.sendTime ? ` (${when(campaign.sendTime, definition)})` : ""}`;
    case "save":
      return "a draft";
    default:
      return /^[a-z_-]{1,20}$/.test(campaign.status)
        ? `in the status "${campaign.status}"`
        : "in an unknown status";
  }
}

/** The emails whose send time the owner may choose (03 and 04 never move). */
const CUSTOM_TIME_EMAIL_IDS = ["02", "05", "06", "07"] as const;
type CustomTimeEmailId = (typeof CUSTOM_TIME_EMAIL_IDS)[number];

/** The owner's own time for one email, as the deps carry it. */
function customTimeValue(
  deps: MailchimpManagerDeps | undefined,
  id: CustomTimeEmailId,
): string | undefined {
  if (!deps) return undefined;
  switch (id) {
    case "02":
      return deps.email02At;
    case "05":
      return deps.email05At;
    case "06":
      return deps.email06At;
    default:
      return deps.email07At;
  }
}

/** An owner's own send time ("YYYY-MM-DDTHH:MM"), parsed in the event's zone. */
function customTime(
  value: string | undefined,
  definition: CampaignDefinition,
): { readonly ok: true; readonly at: Date | null } | { readonly ok: false } {
  const raw = (value ?? "").trim();
  if (!raw) return { ok: true, at: null };
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(raw);
  if (!match) return { ok: false };
  const [year, month, day, hour, minute] = match.slice(1).map(Number);
  if (month < 1 || month > 12 || hour > 23 || minute > 59) return { ok: false };
  if (day < 1 || day > new Date(Date.UTC(year, month, 0)).getUTCDate()) {
    return { ok: false };
  }
  const at = zonedTimeToInstant(
    { year, month, day, hour, minute, second: 0 },
    definition.timeZone,
  );
  const back = zonedParts(at, definition.timeZone);
  if (
    back.year !== year ||
    back.month !== month ||
    back.day !== day ||
    back.hour !== hour ||
    back.minute !== minute
  ) {
    return { ok: false };
  }
  return { ok: true, at };
}

/**
 * The owner's own send times in the deps, parsed: `at` holds each one set;
 * `unreadable` names each email whose value is not a date and time.
 */
function customTimes(
  deps: MailchimpManagerDeps | undefined,
  definition: CampaignDefinition,
): {
  readonly at: ReadonlyMap<CampaignEmailId, Date>;
  readonly unreadable: readonly CampaignEmailId[];
} {
  const at = new Map<CampaignEmailId, Date>();
  const unreadable: CampaignEmailId[] = [];
  for (const id of CUSTOM_TIME_EMAIL_IDS) {
    const parsed = customTime(customTimeValue(deps, id), definition);
    if (!parsed.ok) unreadable.push(id);
    else if (parsed.at) at.set(id, parsed.at);
  }
  return { at, unreadable };
}

/** The refusal for an own time that cannot be read (it names no value). */
function customTimeProblem(id: CampaignEmailId): string {
  return `the time chosen for email ${id} is not a date and time (YYYY-MM-DDTHH:MM, SAST): correct it in Details, publish, then try again`;
}

/**
 * Each planned campaign email's send time, with the owner's own times: an
 * own time replaces a planned one only (06 and 07 are planned only while an
 * offer is set).
 */
function plannedTimes(
  campaign: ResolvedCampaign,
  custom: ReadonlyMap<CampaignEmailId, Date>,
): Map<CampaignEmailId, Date> {
  const times = new Map<CampaignEmailId, Date>();
  for (const email of emailPlan(campaign)) {
    if (email.kind !== "campaign" || !email.sendAt) continue;
    times.set(email.id as CampaignEmailId, email.sendAt);
  }
  for (const [id, at] of custom) {
    if (times.has(id)) times.set(id, at);
  }
  return times;
}

// ── Running an operation ─────────────────────────────────────────────────

type Steps = {
  readonly list: MailchimpStep[];
  ok(line: string): void;
  info(line: string): void;
  warn(line: string): void;
  problem(line: string): void;
  count(level: StepLevel): number;
};

function createSteps(): Steps {
  const list: MailchimpStep[] = [];
  const add = (level: StepLevel) => (line: string) => {
    list.push({ level, text: line });
  };
  return {
    list,
    ok: add("ok"),
    info: add("info"),
    warn: add("warn"),
    problem: add("problem"),
    count: (level) => list.filter((step) => step.level === level).length,
  };
}

type OperationContext = {
  readonly steps: Steps;
  readonly audienceId: string;
  readonly client: Client;
  /** Campaigns this run may change (the guard reads it on every request). */
  readonly campaignIds: Set<string>;
  /** Titles a created or updated campaign may carry. */
  readonly titles: Set<string>;
  /** Names a created tag or segment may carry. */
  readonly segmentNames: Set<string>;
};

/** A failure as one line for the owner: never a value or a provider body. */
function describeFailure(error: unknown): string {
  if (error instanceof RefusedRequestError) {
    return `the Manager stopped one of its own Mailchimp requests before sending it (${error.message}); nothing more was sent`;
  }
  if (error instanceof ProviderError) {
    return `Mailchimp: ${error.message}`;
  }
  return `an unexpected error (${error instanceof Error ? error.name : "unknown"}) stopped the run`;
}

/**
 * The frame every operation shares: availability, the Mailchimp settings,
 * the guarded client with the operation's routes, and failures turned into
 * a report.
 */
async function runOperation(
  operation: ManagerOperation,
  settings: Env,
  deps: MailchimpManagerDeps,
  work: (context: OperationContext) => Promise<MailchimpOutcome>,
): Promise<MailchimpReport> {
  const steps = createSteps();
  const finish = (
    outcome: MailchimpOutcome,
    writes: number,
  ): MailchimpReport => ({
    operation,
    outcome,
    ok: outcome === "done",
    steps: steps.list,
    writes,
  });
  const availability = mailchimpAvailability(settings);
  if (!availability.allowed) {
    steps.info(availability.reason);
    return finish("unavailable", 0);
  }
  const mailchimp = readMailchimpSettings(settings);
  if (!mailchimp) {
    steps.problem(MISSING_SETTINGS);
    return finish("unavailable", 0);
  }
  if (!deps || typeof deps.fetch !== "function") {
    steps.problem("the Manager was called without a way to reach Mailchimp");
    return finish("failed", 0);
  }
  const campaignIds = new Set<string>();
  const titles = new Set<string>();
  const segmentNames = new Set<string>();
  const guarded = createGuardedFetch({
    fetch: deps.fetch,
    settings: mailchimp,
    routes: PROFILES[operation],
    campaignIds,
    titles,
    segmentNames,
  });
  const client = createClient(mailchimp, guarded, timeoutFrom(deps.timeoutMs));
  try {
    const outcome = await work({
      steps,
      audienceId: mailchimp.audienceId,
      client,
      campaignIds,
      titles,
      segmentNames,
    });
    return finish(outcome, client.counters.writes);
  } catch (error) {
    steps.problem(describeFailure(error));
    if (client.counters.writes > 0) {
      steps.warn(
        `${client.counters.writes} change(s) had already been sent to Mailchimp when this stopped: check the status before trying again`,
      );
    }
    return finish("failed", client.counters.writes);
  }
}

/**
 * The event's definition, refused when the Manager cannot handle it: not
 * approved, or more than one session.
 */
function checkedDefinition(
  event: WebinarEvent,
  steps: Steps,
): CampaignDefinition | null {
  const definition = campaignFor(event);
  if (!definition.approved) {
    steps.problem(
      "the webinar's facts and words are not approved yet (published), so nothing was done in Mailchimp",
    );
    return null;
  }
  if (definition.sessions.length !== 1) {
    steps.problem(
      `the Webinar Manager handles one session per webinar, and this one has ${definition.sessions.length}: use the operations tool`,
    );
    return null;
  }
  return definition;
}

/** The rendered emails and the ready campaign, or null after reporting why not. */
function renderedCampaign(
  event: WebinarEvent,
  settings: Env,
  definition: CampaignDefinition,
  now: Date,
  steps: Steps,
  ownEmails: OwnEmails | undefined,
): { emails: readonly RenderedEmail[]; campaign: ResolvedCampaign } | null {
  const rendered = renderEmails(event, settings, now, ownEmails);
  if (!rendered.ok) {
    for (const problem of rendered.problems) {
      steps.problem(`the emails cannot be made: ${problem}`);
    }
    return null;
  }
  const config = readCampaignConfig(settings, definition);
  if (config.kind !== "ready") {
    steps.problem("the webinar's settings are not ready");
    return null;
  }
  return { emails: rendered.emails, campaign: config.campaign };
}

function expectationsFor(
  definition: CampaignDefinition,
  layout: Layout,
  emails: readonly RenderedEmail[],
): Map<CampaignEmailId, Expectation> {
  const expected = new Map<CampaignEmailId, Expectation>();
  for (const email of emails) {
    if (email.kind !== "campaign") continue;
    const id = email.id as CampaignEmailId;
    const segment = layout.segments.find(
      (item) =>
        item.key ===
        (email.segment === "non-buyers" ? "non-buyers" : "registered"),
    );
    if (!segment) continue;
    expected.set(id, {
      id,
      title: campaignTitle(definition.id, id),
      subject: email.subject,
      html: email.html,
      segment,
    });
  }
  return expected;
}

// ── prepare ──────────────────────────────────────────────────────────────

type DraftAction =
  | { readonly kind: "create"; readonly expected: Expectation }
  | {
      readonly kind: "update";
      readonly expected: Expectation;
      readonly campaign: CampaignInfo;
      readonly settings: boolean;
      readonly content: boolean;
    }
  | { readonly kind: "keep"; readonly expected: Expectation }
  | {
      readonly kind: "live";
      readonly expected: Expectation;
      readonly campaign: CampaignInfo;
      readonly wrongPeople: boolean;
      readonly current: boolean;
    };

/**
 * Creates what is missing in Mailchimp and brings this webinar's drafts up
 * to date: tags, segments, then campaigns 02–05 (and 06–07 with an offer)
 * with their settings and words. Nothing is scheduled or sent. Problems
 * found while inspecting stop it before any write.
 */
export async function prepare(
  event: WebinarEvent,
  settings: Env,
  deps: MailchimpManagerDeps,
): Promise<MailchimpReport> {
  return runOperation("prepare", settings, deps, async (context) => {
    const { steps, client, audienceId } = context;
    const definition = checkedDefinition(event, steps);
    if (!definition) return "refused";
    const now = deps.now ? deps.now() : new Date();
    const ready = renderedCampaign(
      event,
      settings,
      definition,
      now,
      steps,
      deps.ownEmails,
    );
    if (!ready) return "refused";
    const { campaign } = ready;
    const planned = plannedTimes(campaign, customTimes(deps, definition).at);
    const layout = layoutFor(definition);
    const expected = expectationsFor(definition, layout, ready.emails);
    const withOffer = campaign.offer !== null && definition.offerWordsReady;
    for (const item of expected.values()) context.titles.add(item.title);
    for (const tag of layout.tags) context.segmentNames.add(tag.name);
    for (const segment of layout.segments) {
      context.segmentNames.add(segment.name);
    }

    const snapshot = await readSnapshot(client, audienceId);
    const setup = setupPlan(layout, snapshot);
    const found = campaignsByEmail(definition.id, snapshot);
    const ours = [...expected.keys()].flatMap((id) => found.get(id) ?? []);
    const contents = await readContents(client, ours, false);

    const errors = [...setup.errors];
    const notes: (() => void)[] = [];
    const actions: DraftAction[] = [];
    for (const id of CAMPAIGN_EMAIL_IDS) {
      const title = campaignTitle(definition.id, id);
      const copies = found.get(id) ?? [];
      const item = expected.get(id);
      if (!item) {
        // 06 and 07 without an offer: never created, never changed.
        for (const copy of copies) {
          if (copy.status === "schedule" || copy.status === "sending") {
            notes.push(() =>
              steps.warn(
                `${label(id)}: "${title}" is ${statusWords(copy, definition)}, but there is no offer: it must not go out, so unschedule it`,
              ),
            );
          } else {
            notes.push(() =>
              steps.info(
                `${label(id)}: not needed without an offer; "${title}" is left untouched`,
              ),
            );
          }
        }
        continue;
      }
      if (copies.length > 1) {
        errors.push(
          `${label(id)}: ${copies.length} campaigns in Mailchimp share the title "${title}": keep one (delete or rename the others in Mailchimp), then prepare again`,
        );
        continue;
      }
      if (copies.length === 0) {
        actions.push({ kind: "create", expected: item });
        continue;
      }
      const copy = copies[0];
      if (copy.type !== "regular") {
        errors.push(`${label(id)}: "${title}" is not a regular email campaign`);
      } else if (copy.listId !== audienceId) {
        errors.push(
          `${label(id)}: "${title}" is addressed to another audience`,
        );
      } else if (copy.status === "save") {
        const segmentId = setup.segmentIds.get(item.segment.key) ?? null;
        const settingsDiffer =
          !settingsCurrent(copy, item) ||
          !recipientsCurrent(copy, segmentId, audienceId);
        const contentDiffers = !contentCurrent(
          contents.get(copy.id),
          item.html,
        );
        actions.push(
          settingsDiffer || contentDiffers
            ? {
                kind: "update",
                expected: item,
                campaign: copy,
                settings: settingsDiffer,
                content: contentDiffers,
              }
            : { kind: "keep", expected: item },
        );
      } else if (LIVE_STATUSES.has(copy.status)) {
        const segmentId = setup.segmentIds.get(item.segment.key) ?? null;
        const peopleOk = recipientsCurrent(copy, segmentId, audienceId);
        actions.push({
          kind: "live",
          expected: item,
          campaign: copy,
          wrongPeople: copy.status === "schedule" && !peopleOk,
          current:
            settingsCurrent(copy, item) &&
            peopleOk &&
            contentCurrent(contents.get(copy.id), item.html),
        });
      } else {
        errors.push(
          `${label(id)}: "${title}" is ${statusWords(copy, definition)} in Mailchimp, so the Manager cannot update it`,
        );
      }
    }

    for (const line of setup.present) steps.ok(line);
    if (errors.length > 0) {
      for (const error of errors) steps.problem(error);
      for (const note of notes) note();
      steps.info(
        "nothing was changed in Mailchimp: fix the problems above, then prepare again",
      );
      return "refused";
    }

    // Writes: tags, then segments, then each campaign in order.
    const tagIds = new Map(setup.tagIds);
    for (const tag of setup.tagsToCreate) {
      const { data } = await client.send(
        "POST",
        `/lists/${audienceId}/segments`,
        {
          name: tag.name,
          static_segment: [],
        },
      );
      const created = normaliseSegment(data);
      if (created.name !== tag.name || created.type !== "static") {
        throw new ProviderError(
          `Mailchimp did not confirm the tag ${tag.name}`,
        );
      }
      tagIds.set(tag.name, created.id);
      steps.ok(`created the ${tag.role} ${tag.name}`);
    }
    const segmentIds = new Map(setup.segmentIds);
    for (const segment of setup.segmentsToCreate) {
      const conditions = segment.conditions.map((condition) => ({
        condition_type: "StaticSegment",
        field: "static_segment",
        op: condition.op,
        value: tagIds.get(condition.tag),
      }));
      if (
        !conditions.every(
          (condition) =>
            typeof condition.value === "number" &&
            Number.isSafeInteger(condition.value),
        )
      ) {
        throw new ProviderError(`a tag used by "${segment.name}" has no id`);
      }
      const { data } = await client.send(
        "POST",
        `/lists/${audienceId}/segments`,
        {
          name: segment.name,
          options: { match: segment.match, conditions },
        },
      );
      const created = normaliseSegment(data);
      if (created.name !== segment.name || created.type !== "saved") {
        throw new ProviderError(
          `Mailchimp did not confirm the segment "${segment.name}"`,
        );
      }
      segmentIds.set(segment.key, created.id);
      steps.ok(`created the segment "${segment.name}" (${segment.rule})`);
    }

    const counts = { created: 0, updated: 0, kept: 0 };
    for (const action of actions) {
      const item = action.expected;
      const segmentId = segmentIds.get(item.segment.key);
      if (action.kind === "keep") {
        counts.kept += 1;
        steps.ok(
          `${label(item.id)}: the draft "${item.title}" is already up to date`,
        );
        continue;
      }
      if (action.kind === "live") {
        steps.info(
          `${label(item.id)}: "${item.title}" is ${statusWords(action.campaign, definition)} in Mailchimp, so it is left untouched`,
        );
        if (action.wrongPeople) {
          steps.problem(wrongPeopleLine(item, action.campaign, definition));
        } else if (!action.current) {
          const advice = olderWordsAdvice(
            item.id,
            action.campaign,
            planned.get(item.id) ?? null,
            now,
          );
          steps.warn(
            action.campaign.status === "schedule"
              ? `${label(item.id)}: it carries older words or settings: ${advice.inTime ? "to change it, " : ""}${advice.text}`
              : `${label(item.id)}: it went out with older words or settings; nothing can change it now`,
          );
        }
        continue;
      }
      if (segmentId === undefined) {
        throw new ProviderError(`the segment "${item.segment.name}" has no id`);
      }
      const recipients = {
        list_id: audienceId,
        segment_opts: { saved_segment_id: segmentId },
      };
      const campaignSettingsBody = campaignSettings(item.title, item.subject);
      let campaignId: string;
      let changed: string[];
      if (action.kind === "create") {
        const { data } = await client.send("POST", "/campaigns", {
          type: "regular",
          recipients,
          settings: campaignSettingsBody,
        });
        const created = normaliseCampaign(data);
        if (created.title !== item.title || created.status !== "save") {
          throw new ProviderError(
            `Mailchimp did not confirm the draft "${item.title}"`,
          );
        }
        campaignId = created.id;
        context.campaignIds.add(campaignId);
        changed = ["created"];
      } else {
        campaignId = action.campaign.id;
        context.campaignIds.add(campaignId);
        changed = [];
        if (action.settings) {
          const { data } = await client.send(
            "PATCH",
            `/campaigns/${campaignId}`,
            {
              recipients,
              settings: campaignSettingsBody,
            },
          );
          const updated = normaliseCampaign(data);
          if (updated.id !== campaignId || updated.title !== item.title) {
            throw new ProviderError(
              `Mailchimp did not confirm the settings of "${item.title}"`,
            );
          }
          changed.push("its subject, sender and audience");
        }
      }
      if (action.kind === "create" || action.content) {
        await client.send("PUT", `/campaigns/${campaignId}/content`, {
          html: campaignHtml(item.html),
        });
        if (action.kind !== "create") changed.push("its words");
      }
      if (action.kind === "create") {
        counts.created += 1;
        steps.ok(
          `${label(item.id)}: created the draft "${item.title}" for the segment "${item.segment.name}", with its subject, sender and words`,
        );
      } else {
        counts.updated += 1;
        steps.ok(
          `${label(item.id)}: updated the draft "${item.title}" (${changed.join(", and ")})`,
        );
      }
    }
    for (const note of notes) note();
    if (!withOffer) {
      steps.info("06 and 07 are not prepared: there is no offer");
    }

    if (client.counters.writes === 0) {
      steps.ok(
        `prepare: everything was already in place (${counts.kept} draft(s) up to date); nothing was changed, scheduled or sent`,
      );
      return "done";
    }

    // Read everything back: the result must be exactly what was intended.
    const after = await readSnapshot(client, audienceId);
    const check = setupPlan(layout, after);
    const problems = [...check.errors];
    const missing = check.tagsToCreate.length + check.segmentsToCreate.length;
    if (missing > 0)
      problems.push(`${missing} tag(s) or segment(s) are still missing`);
    const afterFound = campaignsByEmail(definition.id, after);
    const drafts = [...expected.values()].flatMap((item) => {
      const copies = afterFound.get(item.id) ?? [];
      if (copies.length !== 1) {
        problems.push(
          `${label(item.id)}: ${copies.length} campaigns now carry the title "${item.title}"`,
        );
        return [];
      }
      return copies[0].status === "save" ? [{ item, copy: copies[0] }] : [];
    });
    const stored = await readContents(
      client,
      drafts.map((draft) => draft.copy),
      false,
    );
    for (const { item, copy } of drafts) {
      const segmentId = check.segmentIds.get(item.segment.key) ?? null;
      if (
        !settingsCurrent(copy, item) ||
        !recipientsCurrent(copy, segmentId, audienceId)
      ) {
        problems.push(
          `${label(item.id)}: Mailchimp does not show the intended subject, sender or segment`,
        );
      } else if (!contentCurrent(stored.get(copy.id), item.html)) {
        problems.push(
          `${label(item.id)}: Mailchimp did not keep the email's words as sent; check it in Mailchimp`,
        );
      }
    }
    if (problems.length > 0) {
      for (const problem of problems)
        steps.problem(`after the changes: ${problem}`);
      return "failed";
    }
    steps.ok(
      `prepare: done - ${counts.created} created, ${counts.updated} updated, ${counts.kept} already up to date; read back from Mailchimp and confirmed; ${client.counters.writes} change(s) sent; nothing was scheduled or sent`,
    );
    return "done";
  });
}

// ── schedule ─────────────────────────────────────────────────────────────

type Slot = {
  readonly id: CampaignEmailId;
  readonly at: Date;
  readonly source: "new" | "schedule" | "sending" | "sent";
  readonly campaignId: string;
};

const SEND_ORDER: readonly CampaignEmailId[] = CAMPAIGN_EMAIL_IDS;

/**
 * True when Mailchimp still reports the campaign as scheduled for a time
 * that passed less than 15 minutes ago: it is going out now.
 */
function goingOutNow(copy: CampaignInfo, now: Date): boolean {
  if (copy.status !== "schedule" || !copy.sendTime) return false;
  const passed = now.getTime() - copy.sendTime.getTime();
  return passed >= 0 && passed < GOING_OUT_MS;
}

/**
 * Whether an email Mailchimp sends at `sendAt` can still be given new words
 * first. Taken back any later, its time could pass before it is scheduled
 * again, and then nobody would get it: older words are better than none. Two
 * emails have longer: one whose time was moved, until the new one
 * (`plannedAt`), and 05, which past its time still goes, a little later.
 */
export function changeInTime(
  id: CampaignEmailId,
  sendAt: Date | null,
  plannedAt: Date | null,
  now: Date,
): boolean {
  return (
    id === "05" ||
    [sendAt, plannedAt].some(
      (at) => at !== null && at.getTime() - now.getTime() >= CHANGE_LEAD_MS,
    )
  );
}

/** True when a planned time can't be met any more: scheduling takes a while. */
function missed(plannedAt: Date, now: Date): boolean {
  return plannedAt.getTime() <= now.getTime() + SCHEDULE_LEAD_MS;
}

/**
 * True when an email's planned time can't be met any more: taken back now, it
 * would go to nobody until it has a later one. Not 05, which past its time
 * still goes, a little later.
 */
export function timeGone(
  id: CampaignEmailId,
  plannedAt: Date | null,
  now: Date,
): boolean {
  return id !== "05" && plannedAt !== null && missed(plannedAt, now);
}

/**
 * The line for an email that Mailchimp will send to other people than planned
 * (another segment, the whole audience, or a segment that is gone). It must
 * never go out like that, however soon it is due: nobody getting it is better.
 */
function wrongPeopleLine(
  item: Expectation,
  copy: CampaignInfo,
  definition: CampaignDefinition,
): string {
  return `${label(item.id)}: "${item.title}" is ${statusWords(copy, definition)}, but not for the people it is meant for (the segment "${item.segment.name}"): unschedule it now, even shortly before it goes, then prepare again and schedule`;
}

/** What to do about a scheduled email whose words or settings are older. */
function olderWordsAdvice(
  id: CampaignEmailId,
  copy: CampaignInfo,
  plannedAt: Date | null,
  now: Date,
): { readonly inTime: boolean; readonly text: string } {
  const inTime =
    copy.sendTime === null ||
    (!goingOutNow(copy, now) &&
      changeInTime(id, copy.sendTime, plannedAt, now));
  if (!inTime) {
    return {
      inTime,
      text: "too late to change it in time, so leave it as it is",
    };
  }
  return {
    inTime,
    text: `${timeGone(id, plannedAt, now) ? "choose a later time for it in Details and publish, then " : ""}unschedule it, prepare again, then schedule`,
  };
}

/**
 * The timeline slot of a campaign Mailchimp holds as scheduled, sending or
 * sent (one going out now counts as sending); null without a send time.
 */
function liveSlot(
  id: CampaignEmailId,
  copy: CampaignInfo,
  now: Date,
): Slot | null {
  if (!LIVE_STATUSES.has(copy.status) || !copy.sendTime) return null;
  return {
    id,
    at: copy.sendTime,
    source: goingOutNow(copy, now)
      ? "sending"
      : (copy.status as Slot["source"]),
    campaignId: copy.id,
  };
}

/**
 * True when Mailchimp holds the campaign as scheduled (not going out yet)
 * for another time than its planned one: moving it means unscheduling it,
 * then scheduling again. A 05 that goes later because its planned time has
 * passed is not that: the replay came late.
 */
function scheduledElsewhere(
  slot: Pick<Slot, "id" | "at" | "source">,
  plannedAt: Date | null,
  now: Date,
): boolean {
  if (slot.source !== "schedule") return false;
  if (!plannedAt) return true;
  if (sameMinute(slot.at, plannedAt)) return false;
  return !(slot.id === "05" && slot.at > plannedAt && missed(plannedAt, now));
}

/**
 * How to move a campaign that is scheduled elsewhere. Once its planned time
 * can't be met any more, taking it back would leave it unsent: it needs a
 * later time first.
 */
function moveAdvice(plannedAt: Date | null, now: Date): string {
  return plannedAt !== null && missed(plannedAt, now)
    ? "that time can't be met any more, so to move it choose a later time in Details, publish, unschedule it, then schedule again"
    : "to move it, unschedule it, then schedule again";
}

/**
 * The line for a 06 or 07 that is not scheduled because its time is not
 * after 05's (`moved`: 05 goes later than planned, as after a late replay):
 * choose a later time in Details, or, when no quarter hour after 05's time
 * is still before the offer ends, it will not go out.
 */
function notAfter05Line(
  id: CampaignEmailId,
  at: Date,
  at05: Date,
  moved: boolean,
  campaign: ResolvedCampaign,
  now: Date,
): string {
  const definition = campaign.definition;
  const head = `${label(id)}: not scheduled: its time (${when(at, definition)}) is not after 05's ${moved ? "new " : ""}time (${when(at05, definition)})`;
  const ends = campaign.offer ? campaign.offer.endsAt : null;
  // The first quarter hour a new time could take: after 05's time AND at
  // least the scheduling lead from now (verification, 2 Dec: measured from
  // 05 alone, it still advised a later time once the offer had ended).
  const firstLater =
    Math.floor(
      Math.max(at05.getTime(), now.getTime() + SCHEDULE_LEAD_MS) / QUARTER_MS,
    ) *
      QUARTER_MS +
    QUARTER_MS;
  if (ends && firstLater >= ends.getTime()) {
    return ends.getTime() <= now.getTime()
      ? `${head}, and the offer has ended (${when(ends, definition)}), so it will not go out`
      : `${head}, and no later time fits before the offer ends (${when(ends, definition)}), so it will not go out`;
  }
  return `${head}: choose a later time for ${id} in Details, publish, then schedule again`;
}

/**
 * The warning for a 05 that goes out once the offer has ended (a very late
 * replay), or null: people still get the replay they were promised, but the
 * email's words about the offer are out of date by then.
 */
function endedOfferLine(at05: Date, campaign: ResolvedCampaign): string | null {
  const ends = campaign.offer ? campaign.offer.endsAt : null;
  if (!ends || at05.getTime() < ends.getTime()) return null;
  return `${label("05")}: it goes out after the offer ended (${when(ends, campaign.definition)}), so its words about the offer are out of date: to leave them out, unschedule it, clear the offer end in Details (and take the offer out of your own HTML), publish, prepare again, then schedule`;
}

/**
 * The tool's hard rules for the times the emails go out (orderFindings,
 * windowFindings and followUpFindings): 02 < 03 < 04 < 05 < 06 < 07; 02 on
 * the day before the session (in its zone); 03 in the 3 hours before the
 * start; 04 from 5 minutes before to 30 minutes after it; 05 after the
 * session ends and only with the replay link; 06 and 07 before the offer
 * ends and after 05; new times on the quarter hour; nothing scheduled in the
 * past (one going out now counts as sending: liveSlot). A rule an email that
 * has gone (sending or sent) breaks is a warning; so is a later email that
 * has gone before an earlier one that has not (nothing can change it, and
 * it does not hold the earlier one back: the next email must still follow
 * the earlier one); 06 or 07 already scheduled without 05 before it is a
 * warning until 24 hours before it goes, a problem from then on; every
 * other break is a problem. When 05 has a time that is not before a 06 or
 * 07, the words say what to do: choose a later time for it in Details (and
 * unschedule it first when it is scheduled). An order break with an email
 * Mailchimp holds as scheduled at another time than planned (`planned`;
 * scheduledElsewhere) says so, with how to move it.
 */
function slotFindings(
  slots: readonly Slot[],
  campaign: ResolvedCampaign,
  planned: ReadonlyMap<CampaignEmailId, Date>,
  now: Date,
): { level: "warn" | "problem"; id: CampaignEmailId; message: string }[] {
  const findings: {
    level: "warn" | "problem";
    id: CampaignEmailId;
    message: string;
  }[] = [];
  const definition = campaign.definition;
  const zone = definition.timeZone;
  const session = campaign.sessions[0];
  const start = session.startsAt.getTime();
  const end = session.endsAt.getTime();
  const fmt = (date: Date) => when(date, definition);
  const gone = (slot: Slot) =>
    slot.source === "sending" || slot.source === "sent";
  const add = (slot: Slot, message: string, level?: "warn" | "problem") => {
    findings.push({
      level: level ?? (gone(slot) ? "warn" : "problem"),
      id: slot.id,
      message: gone(slot)
        ? `${message} (it has gone out, so nothing can change it now)`
        : message,
    });
  };
  const slot05 = slots.find((slot) => slot.id === "05");
  for (const slot of slots) {
    const at = slot.at.getTime();
    if (slot.source === "new" && at % QUARTER_MS !== 0) {
      add(
        slot,
        `${fmt(slot.at)} is not on a quarter hour (Mailchimp schedules at :00, :15, :30 and :45 only)`,
      );
    }
    if (slot.source === "schedule" && at <= now.getTime()) {
      add(slot, `it is scheduled for ${fmt(slot.at)}, which has passed`);
    }
    if (slot.id === "02") {
      const day = localDateOf(slot.at, zone);
      const wanted = addDays(localDateOf(session.startsAt, zone), -1);
      if (
        day.year !== wanted.year ||
        day.month !== wanted.month ||
        day.day !== wanted.day
      ) {
        add(
          slot,
          `it says “see you tomorrow”, so it must go out on the day before the session, ${formatLocalDate(atLocalTime(wanted, 12, 0, zone), zone)} (${definition.timeZoneLabel}), not ${fmt(slot.at)}`,
        );
      }
    } else if (slot.id === "03") {
      if (at >= start || at < start - 3 * HOUR_MS) {
        add(
          slot,
          `it must go out in the 3 hours before the session starts (from ${fmt(new Date(start - 3 * HOUR_MS))}, and before ${fmt(session.startsAt)}), not ${fmt(slot.at)}`,
        );
      }
    } else if (slot.id === "04") {
      if (at < start - 5 * MINUTE_MS || at > start + 30 * MINUTE_MS) {
        add(
          slot,
          `it must go out as the session starts (from ${fmt(new Date(start - 5 * MINUTE_MS))} to ${fmt(new Date(start + 30 * MINUTE_MS))}), not ${fmt(slot.at)}`,
        );
      }
    } else if (slot.id === "05") {
      if (at <= end) {
        add(
          slot,
          `it must go out after the session ends (${fmt(session.endsAt)}), not ${fmt(slot.at)}`,
        );
      }
      if (campaign.replayUrl === null && !gone(slot)) {
        add(
          slot,
          "the replay link is not saved, yet it is scheduled: unschedule it until the replay works",
        );
      }
    } else {
      if (!campaign.offer) {
        add(slot, "there is no offer, so it must not go out: unschedule it");
      } else if (at >= campaign.offer.endsAt.getTime()) {
        add(
          slot,
          `it must go out before the offer ends (${fmt(campaign.offer.endsAt)}), not ${fmt(slot.at)}`,
        );
      }
      if (!slot05 || slot05.at.getTime() >= at) {
        const firstOffer = Math.min(
          ...slots
            .filter((item) => OFFER_EMAIL_IDS.has(item.id))
            .map((item) => item.at.getTime()),
        );
        const early = now.getTime() < firstOffer - DAY_MS;
        // No 05: schedule 05 first, or unschedule this one (once this one
        // has gone, only scheduling 05 is left). 05 at or after this one:
        // this one needs a later time (unscheduled first when it is
        // scheduled; nothing to do once it has gone).
        let advice = gone(slot)
          ? ": schedule 05 now (it needs the replay link)"
          : ": schedule 05 first (it needs the replay link), or unschedule it";
        if (slot05) {
          advice = `, but 05's time is ${fmt(slot05.at)}`;
          if (slot.source === "new") {
            advice += `: choose a later time for ${slot.id} in Details, publish, then schedule again`;
          } else if (slot.source === "schedule") {
            advice += `: unschedule it, choose a later time for ${slot.id} in Details, publish, then schedule again`;
          }
        }
        add(
          slot,
          `it follows up on 05's replay and offer, so 05 must go out before it${advice}${
            early && slot.source === "schedule"
              ? ` (a warning until ${fmt(new Date(firstOffer - DAY_MS))}, 24 hours before the offer emails, a problem from then on)`
              : ""
          }`,
          early && slot.source === "schedule" ? "warn" : undefined,
        );
      }
    }
  }
  const ordered = SEND_ORDER.map((id) =>
    slots.find((slot) => slot.id === id),
  ).filter((slot): slot is Slot => slot !== undefined);
  const elsewhere = (slot: Slot) =>
    scheduledElsewhere(slot, planned.get(slot.id) ?? null, now);
  let before: Slot | null = null;
  for (const after of ordered) {
    if (before !== null && after.at.getTime() <= before.at.getTime()) {
      if (gone(after) && !gone(before)) {
        // It went out first and nothing can change it now; it does not hold
        // the earlier one back, and the next email must still follow the
        // earlier one. Only an earlier one Mailchimp already holds as
        // scheduled is said to "still go" at its time: a new one is
        // scheduled only if the run is not refused for another reason.
        findings.push({
          level: "warn",
          id: before.id,
          message:
            before.source === "schedule"
              ? `${label(after.id)} already went out at ${fmt(after.at)}, before ${label(before.id)}; ${before.id} still goes at ${fmt(before.at)}`
              : `${label(after.id)} already went out at ${fmt(after.at)}, before ${label(before.id)}; that does not hold ${before.id} back`,
        });
        continue;
      }
      // Held at another time in Mailchimp: moving it back mends the order.
      const moved = [after, before].filter(elsewhere);
      const held = moved
        .map(
          (slot) =>
            `${slot === after ? "it" : slot.id} is already scheduled in Mailchimp for ${fmt(slot.at)}`,
        )
        .join(", and ");
      findings.push({
        level: gone(before) && gone(after) ? "warn" : "problem",
        id: after.id,
        message: `${label(after.id)} (${fmt(after.at)}) would not go after ${label(before.id)} (${fmt(before.at)}): keep the order 02, 03, 04, 05, 06, 07${
          moved.length > 0
            ? `: ${held}; unschedule ${moved.length > 1 ? "them" : "it"} in section 5, then schedule again`
            : ""
        }`,
      });
    }
    before = after;
  }
  return findings;
}

/**
 * Schedules every planned campaign email that is ready and still
 * unscheduled, at its planned time (the owner's own time for 02, 05, 06 or
 * 07 when set; an unreadable one refuses the run): refused unless each is in
 * Mailchimp with the current words, and the tags and segments pass prepare's
 * checks (each once, of the right kind, with its rule unchanged). One that
 * goes out too soon to be given the current words is only reported: the
 * others must still go out (changeInTime). One scheduled to go to other people
 * always refuses the run (wrongPeopleLine). 05 waits
 * for the replay link and 06 and
 * 07 for 05; an email whose time has passed (or is less than 5 minutes away)
 * is reported and left unscheduled (02, 06 and 07 with the hint to choose a
 * later time in Details while one can still work), except 05, which then
 * goes at the first quarter hour at least 15 minutes ahead (a late replay).
 * While 05 goes later than planned after its time passed, a 06 or 07 not yet
 * scheduled whose time is not after 05's is held with what to do (or, when
 * no quarter hour after 05's time is before the offer ends, with the words
 * that it will not go out; the rest still go); one already scheduled at or
 * before 05's time refuses the run. Already scheduled at its planned time:
 * fine; at another time: reported, even when the run is refused (unschedule
 * it first to move it); still reported as scheduled for a time that passed
 * less than 15 minutes ago: going out now.
 */
export async function schedule(
  event: WebinarEvent,
  settings: Env,
  deps: MailchimpManagerDeps,
  now: Date,
): Promise<MailchimpReport> {
  return runOperation("schedule", settings, deps, async (context) => {
    const { steps, client, audienceId } = context;
    const definition = checkedDefinition(event, steps);
    if (!definition) return "refused";
    const ready = renderedCampaign(
      event,
      settings,
      definition,
      now,
      steps,
      deps.ownEmails,
    );
    if (!ready) return "refused";
    const { campaign } = ready;
    const custom = customTimes(deps, definition);
    if (custom.unreadable.length > 0) {
      for (const id of custom.unreadable) steps.problem(customTimeProblem(id));
      return "refused";
    }
    const layout = layoutFor(definition);
    const expected = expectationsFor(definition, layout, ready.emails);
    const planned = plannedTimes(campaign, custom.at);
    const fmt = (date: Date) => when(date, definition);

    const root = await client.get("/", { fields: "pricing_plan_type" });
    const planType = isRecord(root.data)
      ? text(root.data.pricing_plan_type)
      : "";
    const problems: string[] = [];
    if (planType === "forever_free") {
      problems.push(
        "this Mailchimp account is on the Free plan, which cannot schedule campaigns",
      );
    }
    const snapshot = await readSnapshot(client, audienceId);
    // The same checks as prepare: a tag or segment that is missing, doubled,
    // of the wrong kind or with a changed rule refuses the run, so an email
    // never goes to a segment whose rule was edited after prepare.
    const setup = setupPlan(layout, snapshot);
    problems.push(...setup.errors);
    for (const tag of setup.tagsToCreate) {
      problems.push(
        `the ${tag.role} ${tag.name} is not in Mailchimp: prepare first`,
      );
    }
    for (const segment of setup.segmentsToCreate) {
      problems.push(
        `the segment "${segment.name}" is not in Mailchimp: prepare first`,
      );
    }
    const found = campaignsByEmail(definition.id, snapshot);
    const segmentIds = setup.segmentIds;
    const candidates = [...expected.values()].flatMap((item) => {
      const copies = found.get(item.id) ?? [];
      return copies.length === 1 ? [copies[0]] : [];
    });
    const contents = await readContents(
      client,
      candidates.filter(
        (copy) => copy.status === "save" || copy.status === "schedule",
      ),
      false,
    );

    const states = new Map<CampaignEmailId, CampaignInfo>();
    for (const id of CAMPAIGN_EMAIL_IDS) {
      const title = campaignTitle(definition.id, id);
      const copies = found.get(id) ?? [];
      const item = expected.get(id);
      if (!item) {
        for (const copy of copies) {
          if (copy.status === "schedule" || copy.status === "sending") {
            problems.push(
              `${label(id)}: "${title}" is ${statusWords(copy, definition)}, but there is no offer: unschedule it`,
            );
          }
        }
        continue;
      }
      if (copies.length === 0) {
        problems.push(
          `${label(id)}: "${title}" is not in Mailchimp: prepare first`,
        );
        continue;
      }
      if (copies.length > 1) {
        problems.push(
          `${label(id)}: ${copies.length} campaigns share the title "${title}": keep one, then prepare again`,
        );
        continue;
      }
      const copy = copies[0];
      const segmentId = segmentIds.get(item.segment.key) ?? null;
      const peopleOk = recipientsCurrent(copy, segmentId, audienceId);
      const settingsOk = settingsCurrent(copy, item) && peopleOk;
      if (copy.status === "schedule" && !peopleOk) {
        problems.push(wrongPeopleLine(item, copy, definition));
        continue;
      }
      if (copy.status === "save") {
        if (!settingsOk || !contentCurrent(contents.get(copy.id), item.html)) {
          problems.push(
            `${label(id)}: the draft "${title}" does not carry the current words, subject, sender or segment: prepare first`,
          );
          continue;
        }
      } else if (copy.status === "schedule") {
        if (!settingsOk || !contentCurrent(contents.get(copy.id), item.html)) {
          const plannedAt = planned.get(id) ?? null;
          const advice = olderWordsAdvice(id, copy, plannedAt, now);
          const line = `${label(id)}: "${title}" is ${statusWords(copy, definition)} with older words or settings: ${advice.text}`;
          if (advice.inTime) {
            problems.push(line);
            continue;
          }
          steps.warn(line);
        }
      } else if (!LIVE_STATUSES.has(copy.status)) {
        problems.push(
          `${label(id)}: "${title}" is ${statusWords(copy, definition)} in Mailchimp, so the Manager cannot schedule it`,
        );
        continue;
      }
      states.set(id, copy);
    }
    if (problems.length > 0) {
      for (const problem of problems) steps.problem(problem);
      steps.info(
        "nothing was scheduled: fix the problems above, then schedule again",
      );
      return "refused";
    }

    // The final timeline: what Mailchimp already holds, plus new times.
    const slots: Slot[] = [];
    const additions: Slot[] = [];
    const lines: (() => void)[] = [];
    // Emails Mailchimp already holds at another time than planned: said even
    // when the run is refused, since moving one may be the way out.
    const elsewhere: string[] = [];
    const lead = now.getTime() + SCHEDULE_LEAD_MS;
    // A later time for 02 helps only while the day before the session runs.
    const sessionDayStarts = atLocalTime(
      localDateOf(campaign.sessions[0].startsAt, definition.timeZone),
      0,
      0,
      definition.timeZone,
    );
    const later02Possible = lead < sessionDayStarts.getTime();
    // An email whose time has passed: how to send it, while a later time can
    // still work (02 on the day before the session; 06 and 07 before the
    // offer ends).
    const laterTimeHint = (id: CampaignEmailId): string => {
      if (id === "02") {
        return later02Possible
          ? "; to send it, choose a later time for email 02 (on the day before the session) in Details, publish, then schedule again"
          : "";
      }
      // 05 never gets here: it goes a little later instead.
      return OFFER_EMAIL_IDS.has(id) &&
        campaign.offer !== null &&
        lead < campaign.offer.endsAt.getTime()
        ? `; to send it, choose a later time for email ${id} (before the offer ends) in Details, publish, then schedule again`
        : "";
    };
    // 05 goes later than planned because its time passed (a late replay):
    // a 06 or 07 not yet scheduled must then follow 05's new time.
    const planned05 = planned.get("05") ?? null;
    const late05 = (slot05: Slot) =>
      planned05 !== null &&
      planned05.getTime() <= lead &&
      slot05.at.getTime() > planned05.getTime();
    for (const id of CAMPAIGN_EMAIL_IDS) {
      const copy = states.get(id);
      if (!copy) continue;
      const plannedAt = planned.get(id) ?? null;
      if (LIVE_STATUSES.has(copy.status)) {
        const live = liveSlot(id, copy, now);
        if (!live) {
          lines.push(() =>
            steps.warn(
              `${label(id)}: ${statusWords(copy, definition)}, but Mailchimp did not say when, so its time was not checked`,
            ),
          );
          continue;
        }
        slots.push(live);
        const sendTime = live.at;
        if (scheduledElsewhere(live, plannedAt, now)) {
          const line = `${label(id)}: already scheduled for ${fmt(sendTime)}, not the planned ${plannedAt ? fmt(plannedAt) : "time"}: left as it is; ${moveAdvice(plannedAt, now)}`;
          elsewhere.push(line);
          lines.push(() => steps.warn(line));
          continue;
        }
        lines.push(() => {
          if (copy.status !== "schedule") {
            steps.info(`${label(id)}: ${statusWords(copy, definition)}`);
          } else if (goingOutNow(copy, now)) {
            steps.info(
              `${label(id)}: going out now (scheduled for ${fmt(sendTime)})`,
            );
          } else if (plannedAt && sameMinute(sendTime, plannedAt)) {
            steps.ok(
              `${label(id)}: already scheduled for ${fmt(sendTime)}, as planned`,
            );
          } else if (id === "05" && plannedAt && sendTime > plannedAt) {
            steps.info(
              `${label(id)}: already scheduled for ${fmt(sendTime)}, later than planned (${fmt(plannedAt)}) because the replay came late`,
            );
          }
        });
        continue;
      }
      if (!plannedAt) continue;
      if (id === "05" && campaign.replayUrl === null) {
        lines.push(() =>
          steps.info(
            `${label(id)}: held until the replay link is saved (planned for ${fmt(plannedAt)}): when the recording is ready, save its link in Details, publish, then schedule the emails again`,
          ),
        );
        continue;
      }
      if (OFFER_EMAIL_IDS.has(id)) {
        const slot05 = slots.find((slot) => slot.id === "05");
        if (!slot05) {
          lines.push(() =>
            steps.info(
              `${label(id)}: held until 05 is scheduled (05 waits for the replay link; planned for ${fmt(plannedAt)})`,
            ),
          );
          continue;
        }
        if (late05(slot05) && plannedAt.getTime() <= slot05.at.getTime()) {
          // Held, so 05 and every email that still fits go out in order.
          lines.push(() =>
            steps.warn(
              notAfter05Line(id, plannedAt, slot05.at, true, campaign, now),
            ),
          );
          continue;
        }
      }
      let at = plannedAt;
      if (plannedAt.getTime() <= lead) {
        if (id !== "05") {
          lines.push(() =>
            steps.warn(
              `${label(id)}: not scheduled: its time (${fmt(plannedAt)}) has passed or is less than 5 minutes away, so it will not go out${laterTimeHint(id)}`,
            ),
          );
          continue;
        }
        at = nextQuarterHour(now.getTime() + LATE_REPLAY_LEAD_MS);
        const lateAt = at;
        lines.push(() =>
          steps.info(
            `${label(id)}: its planned time (${fmt(plannedAt)}) has passed, so it goes at ${fmt(lateAt)}, as the replay came late`,
          ),
        );
        const ended = endedOfferLine(lateAt, campaign);
        if (ended) lines.push(() => steps.warn(ended));
      }
      const slot: Slot = { id, at, source: "new", campaignId: copy.id };
      slots.push(slot);
      additions.push(slot);
    }

    const findings = slotFindings(slots, campaign, planned, now);
    const blocking = findings.filter((finding) => finding.level === "problem");
    if (blocking.length > 0) {
      for (const finding of blocking) {
        steps.problem(`${label(finding.id)}: ${finding.message}`);
      }
      for (const finding of findings.filter((item) => item.level === "warn")) {
        steps.warn(`${label(finding.id)}: ${finding.message}`);
      }
      for (const line of elsewhere) steps.warn(line);
      steps.info(
        "nothing was scheduled: fix the problems above, then schedule again",
      );
      return "refused";
    }
    for (const line of lines) line();
    for (const finding of findings)
      steps.warn(`${label(finding.id)}: ${finding.message}`);

    for (const slot of additions) {
      context.campaignIds.add(slot.campaignId);
      await client.send(
        "POST",
        `/campaigns/${slot.campaignId}/actions/schedule`,
        {
          schedule_time: mailchimpTime(slot.at),
          timewarp: false,
        },
      );
      steps.ok(`${label(slot.id)}: scheduled for ${fmt(slot.at)}`);
    }
    if (additions.length === 0) {
      steps.ok("schedule: nothing new to schedule; nothing was changed");
      return "done";
    }

    // Read back: each one scheduled, at the intended minute.
    const after = await readSnapshot(client, audienceId, { segments: false });
    const afterFound = campaignsByEmail(definition.id, after);
    const failures: string[] = [];
    for (const slot of additions) {
      const copy = (afterFound.get(slot.id) ?? []).find(
        (item) => item.id === slot.campaignId,
      );
      if (!copy || !LIVE_STATUSES.has(copy.status)) {
        failures.push(
          `${label(slot.id)}: Mailchimp does not show it as scheduled`,
        );
      } else if (copy.sendTime && !sameMinute(copy.sendTime, slot.at)) {
        failures.push(
          `${label(slot.id)}: Mailchimp shows ${fmt(copy.sendTime)}, not ${fmt(slot.at)}`,
        );
      }
    }
    if (failures.length > 0) {
      for (const failure of failures)
        steps.problem(`after scheduling: ${failure}`);
      return "failed";
    }
    steps.ok(
      `schedule: done - ${additions.length} email(s) scheduled and confirmed by Mailchimp; ${client.counters.writes} change(s) sent`,
    );
    return "done";
  });
}

// ── unschedule ───────────────────────────────────────────────────────────

/**
 * When 05 was chosen and is no longer scheduled, sending or sent, while 06
 * or 07 is still scheduled: the warning that they would go without it; else
 * null. `found` is what Mailchimp holds after the run.
 */
function withoutReplayWarning(
  chosen: readonly CampaignEmailId[],
  found: ReadonlyMap<CampaignEmailId, readonly CampaignInfo[]>,
): string | null {
  if (!chosen.includes("05")) return null;
  const live05 = (found.get("05") ?? []).some((copy) =>
    LIVE_STATUSES.has(copy.status),
  );
  if (live05) return null;
  const still = (["06", "07"] as const).filter((id) =>
    (found.get(id) ?? []).some((copy) => copy.status === "schedule"),
  );
  if (still.length === 0) return null;
  return still.length === 1
    ? `${still[0]} is still scheduled and would go without 05: unschedule it too, or schedule 05 again`
    : `${still.join(" and ")} are still scheduled and would go without 05: unschedule them too, or schedule 05 again`;
}

/**
 * Turns the named emails ("02"–"07") back into drafts when they are
 * scheduled and have not started sending. Every scheduled campaign under
 * the email's title is unscheduled; sending and sent ones are reported.
 * When 05 is among them and 06 or 07 stays scheduled, a warning says they
 * would go without 05 (nothing else is unscheduled).
 */
export async function unschedule(
  event: WebinarEvent,
  settings: Env,
  deps: MailchimpManagerDeps,
  ids: readonly string[],
): Promise<MailchimpReport> {
  return runOperation("unschedule", settings, deps, async (context) => {
    const { steps, client, audienceId } = context;
    const definition = campaignFor(event);
    if (definition.sessions.length !== 1) {
      steps.problem(
        `the Webinar Manager handles one session per webinar, and this one has ${definition.sessions.length}: use the operations tool`,
      );
      return "refused";
    }
    const wanted = [...new Set(ids)];
    const known = new Set<string>(CAMPAIGN_EMAIL_IDS);
    if (wanted.length === 0 || !wanted.every((id) => known.has(id))) {
      steps.problem("choose the emails to unschedule, from 02 to 07");
      return "refused";
    }
    const chosen = CAMPAIGN_EMAIL_IDS.filter((id) => wanted.includes(id));
    const fmt = (date: Date) => when(date, definition);

    const snapshot = await readSnapshot(client, audienceId, {
      segments: false,
    });
    const found = campaignsByEmail(definition.id, snapshot);
    const targets: { id: CampaignEmailId; copy: CampaignInfo }[] = [];
    for (const id of chosen) {
      const title = campaignTitle(definition.id, id);
      const copies = found.get(id) ?? [];
      if (copies.length === 0) {
        steps.info(
          `${label(id)}: "${title}" is not in Mailchimp: nothing to unschedule`,
        );
        continue;
      }
      for (const copy of copies) {
        if (copy.status === "schedule") targets.push({ id, copy });
        else if (copy.status === "save") {
          steps.info(`${label(id)}: not scheduled; nothing to do`);
        } else if (copy.status === "sending") {
          steps.warn(
            `${label(id)}: sending now; Mailchimp cannot unschedule an email that has started sending`,
          );
        } else {
          steps.info(
            `${label(id)}: ${statusWords(copy, definition)}; nothing to do`,
          );
        }
      }
    }
    for (const { id, copy } of targets) {
      context.campaignIds.add(copy.id);
      await client.send("POST", `/campaigns/${copy.id}/actions/unschedule`);
      steps.ok(
        `${label(id)}: unscheduled${copy.sendTime ? ` (it was set for ${fmt(copy.sendTime)})` : ""}; it is a draft again`,
      );
    }
    if (targets.length === 0) {
      steps.ok(
        "unschedule: nothing was scheduled among the emails chosen; nothing was changed",
      );
      const warning = withoutReplayWarning(chosen, found);
      if (warning) steps.warn(warning);
      return "done";
    }
    const after = await readSnapshot(client, audienceId, { segments: false });
    const failures = targets.filter(({ copy }) => {
      const now = after.campaigns.find((item) => item.id === copy.id);
      return !now || now.status !== "save";
    });
    const warning = withoutReplayWarning(
      chosen,
      campaignsByEmail(definition.id, after),
    );
    if (failures.length > 0) {
      for (const { id } of failures) {
        steps.problem(
          `after unscheduling: ${label(id)}: Mailchimp does not show it as a draft`,
        );
      }
      if (warning) steps.warn(warning);
      return "failed";
    }
    steps.ok(
      `unschedule: done - ${targets.length} email(s) are drafts again, confirmed by Mailchimp; ${client.counters.writes} change(s) sent`,
    );
    if (warning) steps.warn(warning);
    return "done";
  });
}

// ── status ───────────────────────────────────────────────────────────────

/**
 * status's checks: the schedule's order and window rules (slotFindings)
 * over the planned emails Mailchimp holds as scheduled, sending or sent, so
 * a 06 or 07 left scheduled without 05, an email that would go before an
 * earlier one, or 05 scheduled without the replay link shows up. So does one
 * still scheduled for another time than planned: a publish that moves an
 * email's time never reaches Mailchimp by itself. For the rest, the plan: a
 * 06 or 07 draft whose planned time is not after 05's would not be scheduled,
 * so it is named with what to do (notAfter05Line, the schedule's own words). Every other draft says what it waits for
 * (draftLine): a draft never goes out by itself.
 */
function timelineSteps(
  steps: Steps,
  campaign: ResolvedCampaign,
  expected: ReadonlyMap<CampaignEmailId, Expectation>,
  found: ReadonlyMap<CampaignEmailId, readonly CampaignInfo[]>,
  planned: ReadonlyMap<CampaignEmailId, Date>,
  now: Date,
): void {
  const definition = campaign.definition;
  const slots: Slot[] = [];
  for (const id of CAMPAIGN_EMAIL_IDS) {
    // 06 and 07 without an offer: reported on their own above.
    if (!expected.has(id)) continue;
    for (const copy of found.get(id) ?? []) {
      if (!LIVE_STATUSES.has(copy.status)) continue;
      const slot = liveSlot(id, copy, now);
      if (slot) slots.push(slot);
      else {
        steps.warn(
          `${label(id)}: ${statusWords(copy, definition)}, but Mailchimp did not say when, so its time was not checked`,
        );
      }
    }
  }
  for (const finding of slotFindings(slots, campaign, planned, now)) {
    const line = `${label(finding.id)}: ${finding.message}`;
    if (finding.level === "problem") steps.problem(line);
    else steps.warn(line);
  }
  for (const slot of slots) {
    const plannedAt = planned.get(slot.id) ?? null;
    if (!plannedAt || !scheduledElsewhere(slot, plannedAt, now)) continue;
    steps.warn(
      `${label(slot.id)}: scheduled for ${when(slot.at, definition)}, not the planned ${when(plannedAt, definition)}: ${moveAdvice(plannedAt, now)}`,
    );
  }
  const slot05 = slots.find((slot) => slot.id === "05") ?? null;
  const planned05 = planned.get("05") ?? null;
  const ended =
    slot05 && slot05.source === "schedule"
      ? endedOfferLine(slot05.at, campaign)
      : null;
  if (ended) steps.warn(ended);
  for (const id of CAMPAIGN_EMAIL_IDS) {
    const copies = found.get(id) ?? [];
    const plannedAt = planned.get(id) ?? null;
    if (
      !expected.has(id) ||
      plannedAt === null ||
      copies.length !== 1 ||
      copies[0].status !== "save"
    ) {
      continue;
    }
    if (
      slot05 &&
      OFFER_EMAIL_IDS.has(id) &&
      plannedAt.getTime() <= slot05.at.getTime()
    ) {
      steps.warn(
        notAfter05Line(
          id,
          plannedAt,
          slot05.at,
          planned05 !== null && slot05.at.getTime() > planned05.getTime(),
          campaign,
          now,
        ),
      );
      continue;
    }
    const line = draftLine(id, plannedAt, campaign, slot05 !== null, now);
    if (line.waits) steps.info(line.text);
    else steps.warn(line.text);
  }
}

/**
 * What a planned email that is still a draft waits for, or what to do now
 * that nothing holds it: nothing else would say that it never goes out.
 */
function draftLine(
  id: CampaignEmailId,
  plannedAt: Date,
  campaign: ResolvedCampaign,
  live05: boolean,
  now: Date,
): { readonly waits: boolean; readonly text: string } {
  const time = when(plannedAt, campaign.definition);
  const late = plannedAt.getTime() <= now.getTime() + SCHEDULE_LEAD_MS;
  if (id === "05" && campaign.replayUrl === null) {
    return {
      waits: !late,
      text: `${label(id)}: ${late ? "its planned time has passed, and it still waits" : "it waits"} for the replay link (planned for ${time}): save the link in Details, publish, then schedule the emails again`,
    };
  }
  if (OFFER_EMAIL_IDS.has(id) && !live05) {
    return {
      waits: true,
      text: `${label(id)}: it waits for 05 to be scheduled (planned for ${time})`,
    };
  }
  if (!late) {
    return {
      waits: false,
      text: `${label(id)}: not scheduled, so it would not go out: schedule the emails (planned for ${time})`,
    };
  }
  return {
    waits: false,
    text:
      id === "05"
        ? `${label(id)}: its planned time (${time}) has passed: schedule the emails now, and it goes at the first quarter hour at least 15 minutes later`
        : `${label(id)}: not scheduled, and its time (${time}) has passed or is less than 5 minutes away, so it will not go out`,
  };
}

/** What Mailchimp holds for one email (status's rows). */
type MailchimpState = {
  readonly status: string;
  readonly sendAt: Date | null;
  readonly copies: number;
  readonly campaignId: string | null;
  readonly upToDate: boolean | null;
  readonly wrongPeople: boolean;
};

/**
 * Read-only: one row per campaign email (02–07) for the page's table — its
 * subject, audience, planned time, what it waits for and what Mailchimp
 * holds — and the findings as steps, the schedule's order and window checks
 * over what Mailchimp holds included (timelineSteps). Where Mailchimp may
 * not be used (or cannot be read), the rows still show the plan, with
 * status "unknown".
 * The answer is a MailchimpStatus (its `emails` are always set), declared
 * as MailchimpReport so every operation's answer has one type.
 */
export async function status(
  event: WebinarEvent,
  settings: Env,
  deps: MailchimpManagerDeps,
): Promise<MailchimpReport> {
  const definition = campaignFor(event);
  const layout =
    definition.sessions.length === 1 ? layoutFor(definition) : null;
  const names = segmentNamesFor(definition.id);
  const notes = createSteps();
  const now = deps && deps.now ? deps.now() : new Date();
  let emails: readonly RenderedEmail[] = [];
  let campaign: ResolvedCampaign | null = null;
  if (layout && definition.approved) {
    const rendered = renderEmails(event, settings, now, deps?.ownEmails);
    if (rendered.ok) {
      emails = rendered.emails;
      const config = readCampaignConfig(settings, definition);
      if (config.kind === "ready") campaign = config.campaign;
    } else {
      for (const problem of rendered.problems) {
        notes.warn(`the emails cannot be made: ${problem}`);
      }
    }
  }
  const custom = campaign ? customTimes(deps, definition) : null;
  for (const id of custom ? custom.unreadable : []) {
    notes.problem(customTimeProblem(id));
  }
  const planned =
    campaign && custom
      ? plannedTimes(campaign, custom.at)
      : new Map<CampaignEmailId, Date>();
  const withOffer =
    campaign !== null && campaign.offer !== null && definition.offerWordsReady;
  const replaySet = campaign !== null && campaign.replayUrl !== null;
  const expected = layout
    ? expectationsFor(definition, layout, emails)
    : new Map<CampaignEmailId, Expectation>();

  // Filled in by the read below (a holder, so the closure's write is seen).
  const read: { rows: Map<CampaignEmailId, MailchimpState> | null } = {
    rows: null,
  };
  const report = await runOperation(
    "status",
    settings,
    deps,
    async (context) => {
      const { steps, client, audienceId } = context;
      if (!layout) {
        steps.problem(
          `the Webinar Manager handles one session per webinar, and this one has ${definition.sessions.length}: use the operations tool`,
        );
        return "refused";
      }
      const root = await client.get("/", { fields: "pricing_plan_type" });
      const planType = isRecord(root.data)
        ? text(root.data.pricing_plan_type)
        : "";
      if (planType === "forever_free") {
        steps.problem(
          "this Mailchimp account is on the Free plan, which can neither schedule campaigns nor run journey 01",
        );
      }
      const snapshot = await readSnapshot(client, audienceId);
      const setup = setupPlan(layout, snapshot);
      for (const line of setup.present) steps.ok(line);
      for (const tag of setup.tagsToCreate) {
        steps.info(
          `the ${tag.role} ${tag.name} is not in Mailchimp yet: prepare creates it`,
        );
      }
      for (const segment of setup.segmentsToCreate) {
        steps.info(
          `the segment "${segment.name}" is not in Mailchimp yet: prepare creates it`,
        );
      }
      for (const error of setup.errors) steps.problem(error);
      const found = campaignsByEmail(definition.id, snapshot);
      const all = CAMPAIGN_EMAIL_IDS.flatMap((id) => found.get(id) ?? []);
      const contents = await readContents(client, all, true);
      const rows = new Map<CampaignEmailId, MailchimpState>();
      for (const id of CAMPAIGN_EMAIL_IDS) {
        const title = campaignTitle(definition.id, id);
        const copies = found.get(id) ?? [];
        const copy = copies[0] ?? null;
        const item = expected.get(id) ?? null;
        let upToDate: boolean | null = null;
        let wrongPeople = false;
        if (copy && item) {
          const stored = contents.get(copy.id);
          const segmentId = setup.segmentIds.get(item.segment.key) ?? null;
          const peopleOk = recipientsCurrent(copy, segmentId, audienceId);
          wrongPeople = copy.status === "schedule" && !peopleOk;
          upToDate =
            stored === null || stored === undefined
              ? null
              : settingsCurrent(copy, item) &&
                peopleOk &&
                contentCurrent(stored, item.html);
        }
        const goingOut = copy !== null && goingOutNow(copy, now);
        rows.set(id, {
          status:
            copy === null ? "missing" : goingOut ? "sending" : copy.status,
          sendAt: copy ? copy.sendTime : null,
          copies: copies.length,
          campaignId: copy ? copy.id : null,
          upToDate,
          wrongPeople,
        });
        if (copies.length > 1) {
          steps.problem(
            `${label(id)}: ${copies.length} campaigns share the title "${title}": keep one`,
          );
        }
        const inPlan = expected.has(id);
        if (campaign === null) {
          // The emails can't be made (said above), so there is no plan to
          // compare with: only what Mailchimp holds.
          if (copy) {
            steps.info(`${label(id)}: ${statusWords(copy, definition)}`);
          }
        } else if (
          !inPlan &&
          copy &&
          (copy.status === "schedule" || copy.status === "sending")
        ) {
          steps.problem(
            `${label(id)}: "${title}" is ${statusWords(copy, definition)}, but there is no offer: unschedule it`,
          );
        } else if (inPlan && !copy) {
          steps.info(`${label(id)}: not in Mailchimp yet: prepare creates it`);
        } else if (inPlan && item && copy) {
          if (wrongPeople) {
            steps.problem(wrongPeopleLine(item, copy, definition));
          } else if (upToDate === false) {
            const plannedAt = planned.get(id) ?? null;
            steps.warn(
              copy.status === "save"
                ? `${label(id)}: the draft does not carry the current words or settings: prepare again`
                : copy.status === "schedule" && !goingOut
                  ? `${label(id)}: ${statusWords(copy, definition)} with older words or settings: ${olderWordsAdvice(id, copy, plannedAt, now).text}`
                  : `${label(id)}: ${statusWords(copy, definition)} with older words or settings; nothing can change it now`,
            );
          } else if (upToDate === null && copies.length === 1) {
            steps.warn(
              `${label(id)}: its words could not be read from Mailchimp`,
            );
          }
          steps.info(`${label(id)}: ${statusWords(copy, definition)}`);
        }
      }
      if (campaign) {
        timelineSteps(steps, campaign, expected, found, planned, now);
      }
      read.rows = rows;
      steps.ok("status: read from Mailchimp; nothing was changed");
      return "done";
    },
  );

  const rowsRead = read.rows;
  const stateOf = (id: CampaignEmailId): MailchimpState | null =>
    rowsRead ? (rowsRead.get(id) ?? null) : null;
  const live = (id: CampaignEmailId) => {
    const state = stateOf(id);
    return state !== null && LIVE_STATUSES.has(state.status);
  };
  const rows: MailchimpEmailRow[] = CAMPAIGN_EMAIL_IDS.map((id) => {
    const item = expected.get(id) ?? null;
    const state = stateOf(id);
    const isPlanned =
      campaign !== null && (!OFFER_EMAIL_IDS.has(id) || withOffer);
    const plannedAt = isPlanned ? (planned.get(id) ?? null) : null;
    let heldFor: MailchimpEmailRow["heldFor"] = null;
    if (isPlanned && !live(id)) {
      if (id === "05" && !replaySet) heldFor = "replay";
      else if (OFFER_EMAIL_IDS.has(id) && !live("05")) heldFor = "05";
    }
    return {
      id,
      name: EMAIL_NAMES[id],
      title: campaignTitle(definition.id, id),
      subject: item ? item.subject : null,
      audience: OFFER_EMAIL_IDS.has(id) ? "non-buyers" : "registered",
      segmentName: OFFER_EMAIL_IDS.has(id) ? names.nonBuyers : names.registered,
      planned: isPlanned,
      plannedAt,
      heldFor,
      status: state ? state.status : "unknown",
      sendAt: state ? state.sendAt : null,
      copies: state ? state.copies : null,
      campaignId: state ? state.campaignId : null,
      upToDate: state ? state.upToDate : null,
      elsewhere:
        plannedAt !== null &&
        state?.status === "schedule" &&
        state.sendAt !== null &&
        scheduledElsewhere(
          { id, at: state.sendAt, source: "schedule" },
          plannedAt,
          now,
        ),
      wrongPeople: state?.status === "schedule" && state.wrongPeople,
    };
  });
  const answer: MailchimpStatus = {
    ...report,
    steps: [...notes.list, ...report.steps],
    emails: rows,
  };
  return answer;
}
