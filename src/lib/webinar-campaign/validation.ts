import { isSourceKey, type SourceKey } from "./attribution";
import type { ResolvedCampaign } from "./config";

/**
 * W1 webinar campaign — the rules for one public sign-up body
 * (POST /api/conversation): `intent` "seat" saves a seat for a session.
 * The body never carries a tag, list or any other provider value: only the
 * server chooses tags (A7).
 *
 * W2 adds one optional key, `source`: where the visitor came from, for the
 * private report. A string like every other key; one of the report's eight
 * keys (any case, surrounding space ignored), and any other text counts as
 * "other". It never refuses a sign-up and never reaches Mailchimp. A body
 * without it gives exactly W1's submission (no `source`).
 *
 * W3 adds one more optional key, `webinar`: the webinar the form showed
 * (timing.ts sessionBinding, never a tag), passed on as sent (trimmed) for
 * the handler to compare with the current session. A body without it gives
 * a submission without `webinar`.
 *
 * W4: the form no longer asks for a last name or a country. Both keys are
 * still accepted, for a page opened before W4.
 *
 * Pure. Its only value import is attribution.ts (the source keys), itself
 * pure, browser-safe and import-free; the others are type-only. So the
 * client form imports the constants and isValidEmail()/isValidName() to run
 * exactly these checks without pulling a server module into the browser.
 * Keep it that way, and keep it browser-safe (no Object.hasOwn, no
 * Array.prototype.at).
 */

/** Largest accepted body, in UTF-8 bytes (the handler enforces it). */
export const MAX_BODY_BYTES = 4096;

/**
 * Honeypot field: hidden from people and always sent ("" from the form).
 * A meaningless name, so browsers and password managers never autofill it.
 */
export const HONEYPOT_FIELD = "bf_trap";

/** Longest accepted email address, in characters. */
export const EMAIL_MAX_LENGTH = 254;

/** Longest accepted name, in UTF-16 code units (what `maxLength` counts). */
export const NAME_MAX_LENGTH = 80;

export type Intent = "seat";

export type SeatSubmission = {
  intent: "seat";
  email: string;
  firstName: string;
  /** Asked by a page opened before W4; null when left empty or not sent. */
  lastName: string | null;
  /** The same. */
  country: string | null;
  sessionId: string;
  /**
   * W2: the source key, present only when the body sent `source` (unknown
   * text → "other"). Absent for a W1 client; the report counts that as
   * "other".
   */
  source?: SourceKey;
  /**
   * W3: the webinar the form showed (`webinar`, trimmed), present only when
   * the body sent it; the handler compares it with the current session.
   */
  webinar?: string;
};

export type Submission = SeatSubmission;

export type SubmissionError =
  | "invalid_request"
  | "invalid_email"
  | "invalid_name"
  | "invalid_country"
  | "invalid_session"
  | "bot";

export type ParseResult =
  | { ok: true; submission: Submission }
  | { ok: false; error: SubmissionError; field: string | null };

/**
 * Every key the form may send; any other key is refused. `source` is the
 * report's attribution key (a string, like every key; see parseSubmission).
 * W1 alone accepts it too, so a page built with W2 keeps working if the site
 * is ever rolled back to W1. `webinar` (W3) is the webinar the form showed.
 */
const ALLOWED_KEYS: readonly string[] = [
  "intent",
  "email",
  "first_name",
  "last_name",
  "country",
  "session",
  HONEYPOT_FIELD,
  "source",
  "webinar",
];

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Text that reads as a link or an address: a scheme ("://"), "www.", an
 * "@", or a domain-like token (letters, digits or hyphens, a dot, then two
 * or more letters, as in "example.com"). Email 01 greets people by the name
 * typed here and goes at once to whatever address was typed, so a name
 * must never carry a link a mail client would make clickable. Ordinary
 * names pass: "Mary-Ann", "O’Brien", "J. R.", "Zoë", "St. John".
 */
const LINK_LIKE = /:\/\/|www\.|@|[a-z0-9-]+\.[a-z]{2,}/i;

/** An unknown key is named in a refusal only when it is a plain identifier. */
const NAMEABLE_KEY = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * True when the string holds a C0 control character (U+0000–U+001F), DEL
 * (U+007F) or an unpaired UTF-16 surrogate, which no form can produce and
 * which would not reach Mailchimp intact.
 */
function hasUnsafeCharacter(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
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

/**
 * The email rule, for the server and the form alike: after trimming,
 * 1–254 characters, no control characters, and name@domain.tld with no
 * whitespace and exactly one "@". The length is checked before the
 * pattern, which bounds the pattern's cost.
 */
export function isValidEmail(value: string): boolean {
  const email = value.trim();
  return (
    email.length > 0 &&
    email.length <= EMAIL_MAX_LENGTH &&
    !hasUnsafeCharacter(email) &&
    EMAIL_PATTERN.test(email)
  );
}

/**
 * The name rule: after trimming, at most 80 characters, no control
 * characters, and nothing that reads as a link or an address (LINK_LIKE).
 * Empty passes only when the name is optional. The length is checked
 * before the pattern, which bounds the pattern's cost.
 */
export function isValidName(value: string, required: boolean): boolean {
  const name = value.trim();
  if (name === "") return !required;
  return (
    name.length <= NAME_MAX_LENGTH &&
    !hasUnsafeCharacter(name) &&
    !LINK_LIKE.test(name)
  );
}

/** Trimmed and lower-cased: the form used for hashing and rate-limit keys. */
export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** W2: a sent `source` as one of the report's keys; anything else → "other". */
function sourceKeyOf(value: string): SourceKey {
  const key = value.trim().toLowerCase();
  return isSourceKey(key) ? key : "other";
}

type Fields = ReadonlyMap<string, unknown>;

/**
 * A snapshot of a plain object's own enumerable properties (what
 * JSON.parse makes of `{…}`), or null for anything else: arrays, null,
 * primitives, class instances, or a value whose inspection throws.
 */
function readFields(body: unknown): Fields | null {
  try {
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      return null;
    }
    const proto: unknown = Object.getPrototypeOf(body);
    if (proto !== null && Object.getPrototypeOf(proto) !== null) return null;
    const fields = new Map<string, unknown>();
    for (const key of Object.keys(body)) {
      fields.set(key, (body as Record<string, unknown>)[key]);
    }
    return fields;
  } catch {
    return null;
  }
}

function refuse(error: SubmissionError, field: string | null): ParseResult {
  return { ok: false, error, field };
}

/**
 * Validates one form body against the campaign. On success the values are
 * trimmed; the email keeps its case (Mailchimp shows it as typed, hashing
 * uses normaliseEmail). On failure: the first problem and its body key.
 *
 * Order: shape and intent → unknown keys and non-string values → honeypot
 * → email → first name → last name → country → session. A filled honeypot
 * answers "bot" before any field rule, and no refusal ever names the
 * honeypot field (`field` is null), so the trap is never revealed. The
 * optional `source` (W2) and `webinar` (W3) are refused only when they are
 * not strings.
 */
export function parseSubmission(
  body: unknown,
  campaign: ResolvedCampaign,
): ParseResult {
  const fields = readFields(body);
  if (!fields) return refuse("invalid_request", null);

  const intent = fields.get("intent");
  if (intent !== "seat") return refuse("invalid_request", "intent");

  for (const [key, value] of fields) {
    if (!ALLOWED_KEYS.includes(key) || typeof value !== "string") {
      const nameable = key !== HONEYPOT_FIELD && NAMEABLE_KEY.test(key);
      return refuse("invalid_request", nameable ? key : null);
    }
  }

  // Every present value is a string now; an absent key reads as "".
  const text = (key: string): string => {
    const value = fields.get(key);
    return typeof value === "string" ? value.trim() : "";
  };

  if (text(HONEYPOT_FIELD) !== "") return refuse("bot", null);

  const email = text("email");
  if (!isValidEmail(email)) return refuse("invalid_email", "email");

  const firstName = text("first_name");
  if (!isValidName(firstName, true)) {
    return refuse("invalid_name", "first_name");
  }
  const lastName = text("last_name");
  if (!isValidName(lastName, false)) {
    return refuse("invalid_name", "last_name");
  }

  const country = text("country");
  if (country !== "" && !campaign.definition.countries.includes(country)) {
    return refuse("invalid_country", "country");
  }

  // With one session an absent or empty choice means that session.
  const sessionValue = text("session");
  const sessions = campaign.sessions;
  const session =
    sessionValue === ""
      ? sessions.length === 1
        ? sessions[0]
        : undefined
      : sessions.find((s) => s.id === sessionValue);
  if (!session) return refuse("invalid_session", "session");

  return {
    ok: true,
    submission: {
      intent,
      email,
      firstName,
      lastName: lastName === "" ? null : lastName,
      country: country === "" ? null : country,
      sessionId: session.id,
      // W2: only when sent, so a W1 client's submission stays exactly W1's.
      ...(fields.has("source") ? { source: sourceKeyOf(text("source")) } : {}),
      // W3: only when sent; the handler compares it with the current session.
      ...(fields.has("webinar") ? { webinar: text("webinar") } : {}),
    },
  };
}
