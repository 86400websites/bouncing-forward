import type { Env } from "./config";

/**
 * W2 webinar report — its deployment settings, by name only (the values live
 * in Vercel), read and checked on every request (no build-time snapshot), so
 * a deployment without any of them still builds and serves every page.
 *
 * - Collection (the arrival counter and the sign-up hook) is "on" only when
 *   BF_REPORT_COLLECT is "on" AND the secret AND the store are usable. "on"
 *   with a missing or weak secret or store is "misconfigured": callers fail
 *   closed (no read, no write) and may log the problems.
 * - The report (/report) is "ready" only when the password AND the secret
 *   AND the store are usable; otherwise "off", before any read.
 * - Problems name the setting and its rule, never a value.
 * - A missing or weak setting only switches collection or the report off:
 *   it never affects the rest of the site or the W1 sign-up result.
 *
 * The rules (every value is trimmed first):
 *   BF_REPORT_PASSWORD        12–256 characters (UTF-16 code units, as JS
 *                             and a form's maxlength count) with no control
 *                             character (C0, DEL, C1) and no unpaired
 *                             surrogate
 *   BF_REPORT_SECRET          40–1024 visible ASCII characters (HMAC root)
 *   BF_REPORT_COLLECT         "on" in any case switches collection on;
 *                             anything else, or nothing, leaves it off
 *   NEXT_PUBLIC_SUPABASE_URL  exactly https://<20 × a-z0-9>.supabase.co,
 *                             one trailing "/" allowed, nothing else; off
 *                             Vercel only (VERCEL_ENV unset or empty) also
 *                             http://localhost:<port> or
 *                             http://127.0.0.1:<port>, for a local fake store
 *   SUPABASE_SECRET_KEY       20–2048 visible ASCII characters
 *
 * Server-side only: the results hold the report password, the HMAC secret
 * and the database's secret key. Never import this module from a client
 * component, and never pass a result, or any part of one, to the browser.
 */

export const REPORT_SETTINGS = {
  password: "BF_REPORT_PASSWORD",
  secret: "BF_REPORT_SECRET",
  collect: "BF_REPORT_COLLECT",
  storeUrl: "NEXT_PUBLIC_SUPABASE_URL",
  storeKey: "SUPABASE_SECRET_KEY",
} as const;

export type StoreSettings = { readonly origin: string; readonly key: string };

export type CollectionState =
  | { readonly kind: "off" }
  | { readonly kind: "misconfigured"; readonly problems: readonly string[] }
  | {
      readonly kind: "on";
      readonly store: StoreSettings;
      readonly secret: string;
    };

export type ReportAccess =
  | { readonly kind: "off"; readonly problems: readonly string[] }
  | {
      readonly kind: "ready";
      readonly password: string;
      readonly secret: string;
      readonly store: StoreSettings;
    };

const PASSWORD_MIN_LENGTH = 12;
const PASSWORD_MAX_LENGTH = 256;
const SECRET_PATTERN = /^[\x21-\x7e]{40,1024}$/;
const STORE_KEY_PATTERN = /^[\x21-\x7e]{20,2048}$/;
/** A hosted Supabase project: its 20-character reference, nothing else. */
const HOSTED_STORE = /^https:\/\/([a-z0-9]{20})\.supabase\.co\/?$/;
/** A local fake store for runtime checks (off Vercel only). */
const LOCAL_STORE = /^http:\/\/(localhost|127\.0\.0\.1):([1-9][0-9]{0,4})\/?$/;
const MAX_PORT = 65_535;

const PROBLEMS = {
  password: `${REPORT_SETTINGS.password}: missing, or not 12–256 characters without control characters`,
  secret: `${REPORT_SETTINGS.secret}: missing, or not 40–1024 visible ASCII characters`,
  storeUrl: `${REPORT_SETTINGS.storeUrl}: missing, or not https://<project ref>.supabase.co (off Vercel also http://localhost:<port>)`,
  storeKey: `${REPORT_SETTINGS.storeKey}: missing, or not 20–2048 visible ASCII characters`,
} as const;

// ── Rules ───────────────────────────────────────────────────────────────

/** A setting's value, trimmed; "" when missing or not a string. */
function setting(env: Env, name: string): string {
  const value = env[name];
  return typeof value === "string" ? value.trim() : "";
}

/**
 * A C0 control character (U+0000–U+001F), DEL, a C1 control character
 * (U+0080–U+009F) or an unpaired UTF-16 surrogate.
 */
function hasUnsafeCharacter(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) return true;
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
 * A usable report password exactly as the setting is used: already trimmed,
 * 12–256 characters, no control character and no unpaired surrogate.
 */
export function isReportPassword(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length >= PASSWORD_MIN_LENGTH &&
    value.length <= PASSWORD_MAX_LENGTH &&
    value === value.trim() &&
    !hasUnsafeCharacter(value)
  );
}

/** A usable HMAC root secret: 40–1024 visible ASCII characters. */
export function isReportSecret(value: unknown): value is string {
  return typeof value === "string" && SECRET_PATTERN.test(value);
}

/** The canonical store origin (no trailing "/"), or null. */
function storeOrigin(raw: string, allowLocal: boolean): string | null {
  const hosted = HOSTED_STORE.exec(raw);
  if (hosted) return `https://${hosted[1]}.supabase.co`;
  if (!allowLocal) return null;
  const local = LOCAL_STORE.exec(raw);
  if (!local || Number(local[2]) > MAX_PORT) return null;
  return `http://${local[1]}:${local[2]}`;
}

/** Off Vercel: VERCEL_ENV unset or empty (as isTrustedHost decides). */
function isOffVercel(env: Env): boolean {
  return (env.VERCEL_ENV ?? "") === "";
}

/**
 * True when `value` has the shape readStoreSettings returns: a canonical
 * hosted or local origin and a usable key. Shape only — whether a local
 * origin is allowed depends on VERCEL_ENV, which readStoreSettings checks.
 * report-store.ts re-checks every request's settings with it.
 */
export function isStoreSettings(value: unknown): value is StoreSettings {
  if (typeof value !== "object" || value === null) return false;
  const { origin, key } = value as { origin?: unknown; key?: unknown };
  return (
    typeof origin === "string" &&
    typeof key === "string" &&
    storeOrigin(origin, true) === origin &&
    STORE_KEY_PATTERN.test(key)
  );
}

// ── Readers ─────────────────────────────────────────────────────────────

function readPassword(env: Env): string | null {
  const password = setting(env, REPORT_SETTINGS.password);
  return isReportPassword(password) ? password : null;
}

function readSecret(env: Env): string | null {
  const secret = setting(env, REPORT_SETTINGS.secret);
  return isReportSecret(secret) ? secret : null;
}

function readStoreOrigin(env: Env): string | null {
  return storeOrigin(setting(env, REPORT_SETTINGS.storeUrl), isOffVercel(env));
}

function readStoreKey(env: Env): string | null {
  const key = setting(env, REPORT_SETTINGS.storeKey);
  return STORE_KEY_PATTERN.test(key) ? key : null;
}

function storeProblems(env: Env): string[] {
  const problems: string[] = [];
  if (readStoreOrigin(env) === null) problems.push(PROBLEMS.storeUrl);
  if (readStoreKey(env) === null) problems.push(PROBLEMS.storeKey);
  return problems;
}

/** The report store's origin and service-role key, or null when unusable. */
export function readStoreSettings(env: Env): StoreSettings | null {
  const origin = readStoreOrigin(env);
  const key = readStoreKey(env);
  return origin !== null && key !== null ? { origin, key } : null;
}

/**
 * Whether the arrival counter and the sign-up hook may write: "off" unless
 * BF_REPORT_COLLECT is "on"; then "on" with the store and the secret, or
 * "misconfigured" with the problems (names and rules only).
 */
export function readCollectionState(env: Env): CollectionState {
  if (setting(env, REPORT_SETTINGS.collect).toLowerCase() !== "on") {
    return { kind: "off" };
  }
  const secret = readSecret(env);
  const store = readStoreSettings(env);
  if (secret !== null && store !== null) return { kind: "on", store, secret };
  const problems: string[] = [];
  if (secret === null) problems.push(PROBLEMS.secret);
  problems.push(...storeProblems(env));
  return { kind: "misconfigured", problems };
}

/**
 * Whether /report may open: "ready" with the password, the secret and the
 * store, or "off" with the problems (names and rules only).
 */
export function readReportAccess(env: Env): ReportAccess {
  const password = readPassword(env);
  const secret = readSecret(env);
  const store = readStoreSettings(env);
  if (password !== null && secret !== null && store !== null) {
    return { kind: "ready", password, secret, store };
  }
  const problems: string[] = [];
  if (password === null) problems.push(PROBLEMS.password);
  if (secret === null) problems.push(PROBLEMS.secret);
  problems.push(...storeProblems(env));
  return { kind: "off", problems };
}
