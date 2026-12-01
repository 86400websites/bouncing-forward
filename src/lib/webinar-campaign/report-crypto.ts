import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import { isReportPassword, isReportSecret } from "./report-settings";
import { normaliseEmail } from "./validation";

/**
 * W2 webinar report — the keyed hashes behind the report: HMAC-SHA256 with
 * keys derived from BF_REPORT_SECRET, one per purpose (domain separation),
 * so nothing made for one purpose is ever valid for another:
 *
 *   k(purpose) = HMAC(secret, "bf-webinar-report:v1:" + purpose)
 *   purposes:  person, session, password-binding, password-check
 *
 * - personCode: one person in one campaign, pseudonymous —
 *   hex HMAC(k(person), campaignId + "\n" + trimmed lower-case email),
 *   64 lower-case hex characters. The address is never stored.
 * - checkPassword: compares HMAC(k(password-check), …) digests of the
 *   setting and the typed password (trimmed, like the setting) with
 *   timingSafeEqual; both digests are 32 bytes, so the time taken never
 *   depends on how much of the password matched.
 * - Sessions: "v1.<expires ms>.<nonce>.<mac>", the nonce 16 random bytes as
 *   base64url (22 characters), mac = base64url HMAC(k(session),
 *   "v1.<expires>.<nonce>." + hex HMAC(k(password-binding), password)).
 *   Checked on the server on every request: strict format, expiry in the
 *   future and no later than now + the maximum age + 60 s (clock skew), and
 *   a constant-time comparison of the MAC text (so a re-encoded MAC that
 *   decodes to the same bytes is refused too).
 * - The cookie: HttpOnly, Secure, SameSite=Lax, Path=/report, 8 hours.
 *
 * Rotation: a new secret OR a new password ends every session at once. A
 * new secret also changes every person code, so de-duplication restarts: a
 * person who registered before the change and again after it counts twice.
 *
 * personCode and issueSession throw when the secret (or the password) fails
 * its setting's rule, and issueSession on a malformed nonce or clock; that
 * is a programming error, because callers pass the values that
 * readCollectionState/readReportAccess returned. sessionCookie throws on
 * anything that is not a session token, so no header can be injected.
 * checkPassword and verifySession never throw: anything unexpected is false.
 *
 * Server-side only (node:crypto, and the inputs are secrets): never import
 * this module from a client component. Nothing here logs.
 */

export const SESSION_COOKIE = "bf_report_session";
export const SESSION_MAX_AGE_SECONDS = 28_800; // 8 h

type Purpose = "person" | "session" | "password-binding" | "password-check";

const KEY_CONTEXT = "bf-webinar-report:v1:";
const SESSION_VERSION = "v1";
const CLOCK_SKEW_MS = 60_000;
const NONCE_BYTES = 16;
const NONCE_PATTERN = /^[A-Za-z0-9_-]{22}$/;
/** v1 . expiry (ms, no leading zero) . nonce (22) . mac (43 = 32 bytes). */
const TOKEN_PATTERN =
  /^v1\.([1-9][0-9]{0,15})\.([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{43})$/;
const MAX_TOKEN_LENGTH = 128;

function derivedKey(secret: string, purpose: Purpose): Buffer {
  return createHmac("sha256", secret)
    .update(KEY_CONTEXT + purpose, "utf8")
    .digest();
}

function mac(secret: string, purpose: Purpose, message: string): Buffer {
  return createHmac("sha256", derivedKey(secret, purpose))
    .update(message, "utf8")
    .digest();
}

function requireSecret(secret: string): void {
  if (!isReportSecret(secret)) {
    throw new Error("report secret does not meet its rule");
  }
}

// ── People ──────────────────────────────────────────────────────────────

/** The person's pseudonymous code in one campaign: 64 lower-case hex. */
export function personCode(
  secret: string,
  campaignId: string,
  email: string,
): string {
  requireSecret(secret);
  return mac(
    secret,
    "person",
    `${campaignId}\n${normaliseEmail(email)}`,
  ).toString("hex");
}

// ── Password ────────────────────────────────────────────────────────────

/**
 * True when the typed password (trimmed) equals the setting. False for a
 * setting that is not a usable password (so an empty setting can never
 * match an empty attempt) and for anything unexpected; never throws.
 */
export function checkPassword(
  secret: string,
  expected: string,
  candidate: string,
): boolean {
  try {
    if (
      !isReportSecret(secret) ||
      typeof expected !== "string" ||
      typeof candidate !== "string"
    ) {
      return false;
    }
    const wanted = expected.trim();
    const typed = candidate.trim();
    const usable = isReportPassword(wanted) && isReportPassword(typed);
    const same = timingSafeEqual(
      mac(secret, "password-check", wanted),
      mac(secret, "password-check", typed),
    );
    return same && usable;
  } catch {
    return false;
  }
}

// ── Sessions ────────────────────────────────────────────────────────────

function sessionMac(secret: string, password: string, payload: string): string {
  const binding = mac(secret, "password-binding", password).toString("hex");
  return mac(secret, "session", `${payload}.${binding}`).toString("base64url");
}

/**
 * A new session token, valid for SESSION_MAX_AGE_SECONDS from `now`. The
 * nonce is random unless given (tests only: exactly 22 base64url
 * characters).
 */
export function issueSession(
  secret: string,
  password: string,
  now: Date,
  nonce?: string,
): string {
  requireSecret(secret);
  if (!isReportPassword(password)) {
    throw new Error("report password does not meet its rule");
  }
  const nowMs = now.getTime();
  if (!Number.isSafeInteger(nowMs) || nowMs < 0) {
    throw new Error("session clock is not a valid time");
  }
  const value =
    nonce === undefined
      ? randomBytes(NONCE_BYTES).toString("base64url")
      : nonce;
  if (!NONCE_PATTERN.test(value)) {
    throw new Error("session nonce must be 22 base64url characters");
  }
  const expires = nowMs + SESSION_MAX_AGE_SECONDS * 1000;
  const payload = `${SESSION_VERSION}.${expires}.${value}`;
  return `${payload}.${sessionMac(secret, password, payload)}`;
}

/**
 * True only for a well-formed token, made with this secret and this
 * password, whose expiry is after `now` and no later than now + the maximum
 * age + 60 s. Never throws.
 */
export function verifySession(
  secret: string,
  password: string,
  token: string | null | undefined,
  now: Date,
): boolean {
  try {
    if (typeof token !== "string" || token.length > MAX_TOKEN_LENGTH) {
      return false;
    }
    if (!isReportSecret(secret) || !isReportPassword(password)) return false;
    const match = TOKEN_PATTERN.exec(token);
    if (!match) return false;
    const expires = Number(match[1]);
    const nowMs = now.getTime();
    if (!Number.isSafeInteger(expires) || !Number.isFinite(nowMs)) {
      return false;
    }
    if (expires <= nowMs) return false;
    if (expires > nowMs + SESSION_MAX_AGE_SECONDS * 1000 + CLOCK_SKEW_MS) {
      return false;
    }
    const payload = `${SESSION_VERSION}.${match[1]}.${match[2]}`;
    const expected = Buffer.from(sessionMac(secret, password, payload), "utf8");
    const given = Buffer.from(match[3], "utf8");
    return expected.length === given.length && timingSafeEqual(expected, given);
  } catch {
    return false;
  }
}

/** Set-Cookie value for a session token from issueSession. */
export function sessionCookie(token: string): string {
  if (
    typeof token !== "string" ||
    token.length > MAX_TOKEN_LENGTH ||
    !TOKEN_PATTERN.test(token)
  ) {
    throw new Error("not a session token");
  }
  return `${SESSION_COOKIE}=${token}; Path=/report; Max-Age=${SESSION_MAX_AGE_SECONDS}; HttpOnly; Secure; SameSite=Lax`;
}

/** Set-Cookie value that removes the session cookie. */
export function clearedSessionCookie(): string {
  return `${SESSION_COOKIE}=; Path=/report; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;
}
