import { createHash, createHmac } from "node:crypto";

import { SETTINGS } from "./campaign";
import type { Env } from "./config";

/**
 * Rate limits for POST /api/conversation (decision A5): fixed windows kept
 * in Upstash Redis through its REST API, called with the injected fetch (no
 * SDK, no new dependency). The caller fails closed on every outcome except
 * "allowed".
 *
 * Each check sends ONE atomic transaction. For every key it starts a window
 * if none is running (SET key 0 PX window NX), counts this attempt (INCR)
 * and reads the time left (PTTL). The handler checks two scopes:
 *
 *   - "address", before the body is validated — every attempt counts:
 *     `ip`           the client address (IPv6: its /64), both forms together
 *   - "submission", only for a valid sign-up about to reach Mailchimp:
 *     `email-{form}` the email address per form
 *     `global`       every such submission for the campaign
 *
 * Splitting the scopes keeps one client from exhausting the shared global
 * window: an address that is over its own limit is refused before it can
 * count against anyone else, and junk never reaches the global count.
 *
 * W2 adds four scopes with windows of their own, so a visit or a report
 * attempt never counts against a sign-up window, or the reverse. Each pair
 * is checked in two steps, like "address" then "submission": the caller
 * checks the campaign-wide scope only after the client's own scope answered
 * "allowed", so a client over its own limit never counts against everyone
 * else's window:
 *   - POST /api/conversation/arrival (one counted visit):
 *     "arrival"         `arrival-ip`      the client address
 *     "arrival-global"  `arrival-global`  every counted visit for the campaign
 *   - POST /report/login and /report/reset (a password attempt):
 *     "report"          `report-ip`       the client address
 *     "report-global"   `report-global`   every report attempt for the campaign
 * None of them takes an email address or a form (null); the "-global"
 * scopes take no client address either (null).
 *
 * A window key found without an expiry (PTTL -1 — never true for a window
 * this check opened, but possible after a manual write) is repaired with a
 * second request (PEXPIRE) instead of refusing every sign-up until someone
 * deletes the key by hand.
 *
 * Keys carry an HMAC digest, never a raw IP address or email address. The
 * HMAC key derives from the database token, so rotating the token also
 * starts every window afresh.
 *
 * Upstash REST API, https://upstash.com/docs/redis/features/restapi
 * (sections "Transactions" and "Pipelining", checked 1 Dec 2026): POST
 * /multi-exec takes the same two-dimensional JSON array as /pipeline, one
 * inner array per command, with `Authorization: Bearer <token>`. The answer
 * is a JSON array holding one `{ "result": … }` or `{ "error": "…" }` per
 * command, in order (a failing command does not stop the others); a
 * transaction discarded as a whole answers a single `{ "error": "…" }`
 * object instead. Integer replies are JSON numbers. Anything else is
 * treated as "unavailable".
 *
 * Never throws. Logs a fixed reason only — never a key, address, token, URL
 * or provider body. Server-side only: never import this module from a
 * client component.
 */

export const LIMITS = {
  /** Both forms together, per client address (IPv6: per /64). */
  perIp: { max: 10, windowMs: 600_000 },
  /** Per email address, counted separately for each form (intent). */
  perEmail: { max: 3, windowMs: 3_600_000 },
  /** Every attempt for the campaign. */
  global: { max: 300, windowMs: 600_000 },
  /** W2: counted visits, per client address (IPv6: per /64). */
  arrivalPerIp: { max: 60, windowMs: 600_000 },
  /** W2: every counted visit for the campaign that its address allowed. */
  arrivalGlobal: { max: 3000, windowMs: 600_000 },
  /** W2: report password attempts (login and reset), per client address. */
  reportPerIp: { max: 10, windowMs: 900_000 },
  /** W2: every report password attempt for the campaign that its address allowed. */
  reportGlobal: { max: 60, windowMs: 900_000 },
} as const;

export type ThrottleSettings = { url: string; token: string };

export type ThrottleDecision =
  | { kind: "allowed" }
  | { kind: "limited"; retryAfterSeconds: number }
  | { kind: "unconfigured" }
  | { kind: "unavailable" };

export type ThrottleScope =
  | "address"
  | "submission"
  | "arrival"
  | "arrival-global"
  | "report"
  | "report-global";

export type ThrottleInput = {
  env: Env;
  fetch: typeof fetch;
  campaignId: string;
  /**
   * "address": the per-IP window only (every attempt, before validation).
   * "submission": the per-email and global windows (a valid sign-up about to
   * reach Mailchimp).
   * "arrival" (W2): the per-IP window for counted visits.
   * "arrival-global" (W2): the campaign-wide window for counted visits,
   * checked only after "arrival" allowed the visit.
   * "report" (W2): the report's per-IP window (login, reset).
   * "report-global" (W2): the report's campaign-wide window, checked only
   * after "report" allowed the attempt.
   */
  scope: ThrottleScope;
  /**
   * From clientIp(), for "address", "arrival" and "report"; null counts
   * under the shared value "unknown". Null for every other scope.
   */
  ip: string | null;
  /** "submission" only; null for every other scope. */
  email: string | null;
  /** "submission" only; null for every other scope. */
  intent: "seat" | null;
  timeoutMs?: number;
};

type ThrottleKey = {
  readonly name: string;
  readonly max: number;
  readonly windowMs: number;
};

const DEFAULT_TIMEOUT_MS = 1500;
const MAX_TIMEOUT_MS = 30_000;
const MAX_URL_LENGTH = 2048;
const MAX_TOKEN_LENGTH = 512;
/** upstash.io itself, or a subdomain made of non-empty DNS labels. */
const UPSTASH_HOST = /^(?:[a-z0-9-]+\.)*upstash\.io$/;
/** Visible ASCII only: no whitespace and nothing a header cannot carry. */
const TOKEN_PATTERN = /^[\x21-\x7e]+$/;
const DIGEST_CONTEXT = "\u0000bf-webinar-ratelimit:v1";
const ENV_SCOPE_PATTERN = /^[a-z0-9-]{1,32}$/;
const IPV4 =
  /^(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
/** Longest IPv6 text form: 6 hex groups plus a dotted IPv4 address. */
const MAX_IPV6_LENGTH = 45;

// ── Settings ─────────────────────────────────────────────────────────────

/**
 * The limiter's REST address and token, or null (unconfigured) when either
 * is missing or unsafe. The address must be https on upstash.io or one of
 * its subdomains, on the default port, with no user info, path, query or
 * fragment; it is returned as its bare origin. The token must be 1–512
 * visible ASCII characters (no whitespace). Surrounding whitespace is
 * ignored, as for the other campaign settings.
 */
export function readThrottleSettings(env: Env): ThrottleSettings | null {
  const raw = (env[SETTINGS.rateLimitUrl] ?? "").trim();
  const token = (env[SETTINGS.rateLimitToken] ?? "").trim();
  if (!raw || raw.length > MAX_URL_LENGTH || /[\s?#@]/.test(raw)) return null;
  if (token.length > MAX_TOKEN_LENGTH || !TOKEN_PATTERN.test(token)) {
    return null;
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  const safe =
    url.protocol === "https:" &&
    url.username === "" &&
    url.password === "" &&
    url.port === "" &&
    url.pathname === "/" &&
    UPSTASH_HOST.test(url.hostname);
  return safe ? { url: url.origin, token } : null;
}

// ── Client address ───────────────────────────────────────────────────────

/**
 * The client address for the per-IP limit: `x-real-ip`, else the first item
 * of `x-forwarded-for` (on Vercel both hold the connecting client and any
 * client-sent value is overwritten). Returns a dotted IPv4 address (an
 * IPv4-mapped IPv6 address counts as its IPv4 address) or an IPv6 /64
 * prefix such as "2001:db8:1:2::/64", so one household or device counts
 * once. Anything that is not a bare IP address (a port, brackets, a zone
 * id, "unknown") gives null.
 */
export function clientIp(headers: Headers): string | null {
  let candidate = (headers.get("x-real-ip") ?? "").trim();
  if (!candidate) {
    const forwarded = headers.get("x-forwarded-for") ?? "";
    const comma = forwarded.indexOf(",");
    candidate = (comma < 0 ? forwarded : forwarded.slice(0, comma)).trim();
  }
  return candidate ? normaliseIp(candidate) : null;
}

function normaliseIp(text: string): string | null {
  if (IPV4.test(text)) return text;
  const groups = ipv6Groups(text);
  if (!groups) return null;
  if (groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff) {
    return [
      groups[6] >> 8,
      groups[6] & 0xff,
      groups[7] >> 8,
      groups[7] & 0xff,
    ].join(".");
  }
  // RFC 5952 text of the prefix: the trailing zero groups are always the
  // longest zero run, so "::" replaces exactly those.
  const prefix = groups.slice(0, 4);
  let end = prefix.length;
  while (end > 0 && prefix[end - 1] === 0) end--;
  const head = prefix.slice(0, end).map((g) => g.toString(16));
  return `${head.join(":")}::/64`;
}

/** The eight 16-bit groups of an IPv6 address, or null. */
function ipv6Groups(text: string): number[] | null {
  if (text.length > MAX_IPV6_LENGTH || !/^[0-9a-f:.]+$/i.test(text)) {
    return null;
  }
  let hex = text.toLowerCase();
  if (hex.includes(".")) {
    // A trailing dotted IPv4 address stands for the last two groups.
    const at = hex.lastIndexOf(":");
    const dotted = at < 0 ? "" : hex.slice(at + 1);
    if (!IPV4.test(dotted)) return null;
    const [a, b, c, d] = dotted.split(".").map(Number);
    hex = `${hex.slice(0, at + 1)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const halves = hex.split("::");
  if (halves.length > 2) return null;
  const head = hexGroups(halves[0]);
  const tail = halves.length === 2 ? hexGroups(halves[1]) : [];
  if (!head || !tail) return null;
  if (halves.length === 1) return head.length === 8 ? head : null;
  const zeros = 8 - head.length - tail.length;
  if (zeros < 1) return null;
  return [...head, ...new Array<number>(zeros).fill(0), ...tail];
}

function hexGroups(part: string): number[] | null {
  if (part === "") return [];
  const groups: number[] = [];
  for (const group of part.split(":")) {
    if (!/^[0-9a-f]{1,4}$/.test(group)) return null;
    groups.push(parseInt(group, 16));
  }
  return groups;
}

// ── The check ────────────────────────────────────────────────────────────

function throttleKeys(input: ThrottleInput, token: string): ThrottleKey[] {
  const hmacKey = createHash("sha256")
    .update(token + DIGEST_CONTEXT)
    .digest();
  const digest = (value: string): string =>
    createHmac("sha256", hmacKey).update(value).digest("hex").slice(0, 32);

  const vercelEnv = (input.env.VERCEL_ENV ?? "").trim();
  const scope = ENV_SCOPE_PATTERN.test(vercelEnv) ? vercelEnv : "local";
  const prefix = `bf:wbn:${scope}:${input.campaignId}`;
  const ip = (input.ip ?? "").trim() || "unknown";
  const email = (input.email ?? "").trim().toLowerCase();
  const intent = input.intent === "seat" ? input.intent : null;

  if (input.scope === "address") {
    return [{ name: `${prefix}:ip:${digest(ip)}`, ...LIMITS.perIp }];
  }
  if (input.scope === "arrival") {
    return [
      { name: `${prefix}:arrival-ip:${digest(ip)}`, ...LIMITS.arrivalPerIp },
    ];
  }
  if (input.scope === "arrival-global") {
    return [{ name: `${prefix}:arrival-global:all`, ...LIMITS.arrivalGlobal }];
  }
  if (input.scope === "report") {
    return [
      { name: `${prefix}:report-ip:${digest(ip)}`, ...LIMITS.reportPerIp },
    ];
  }
  if (input.scope === "report-global") {
    return [{ name: `${prefix}:report-global:all`, ...LIMITS.reportGlobal }];
  }
  const keys: ThrottleKey[] = [];
  if (email && intent) {
    keys.push({
      name: `${prefix}:email-${intent}:${digest(email)}`,
      ...LIMITS.perEmail,
    });
  }
  keys.push({ name: `${prefix}:global:all`, ...LIMITS.global });
  return keys;
}

/**
 * Windows this server instance already knows are over their limit (key →
 * end of window, epoch ms). A client hammering past its limit is refused
 * here without spending Upstash commands, so it cannot run the store's
 * allowance down and switch every sign-up to "unavailable" (fail closed).
 * Per instance and best effort: Upstash stays the source of truth.
 */
const knownLimited = new Map<string, number>();
const KNOWN_LIMITED_MAX = 2000;

function rememberLimited(key: string, untilMs: number): void {
  knownLimited.delete(key);
  knownLimited.set(key, untilMs);
  while (knownLimited.size > KNOWN_LIMITED_MAX) {
    const oldest = knownLimited.keys().next().value;
    if (oldest === undefined) break;
    knownLimited.delete(oldest);
  }
}

/** Seconds left on a window this instance knows is exhausted, or 0. */
function knownLimitedSeconds(keys: readonly ThrottleKey[]): number {
  const now = Date.now();
  let seconds = 0;
  for (const key of keys) {
    const until = knownLimited.get(key.name);
    if (until === undefined) continue;
    if (until <= now) {
      knownLimited.delete(key.name);
      continue;
    }
    seconds = Math.max(seconds, Math.ceil((until - now) / 1000), 1);
  }
  return seconds;
}

/**
 * Counts this attempt against every applicable limit in one atomic
 * transaction. "unconfigured" makes no network call; a window this instance
 * already knows is exhausted answers "limited" without one either. Any
 * provider failure, timeout or unexpected answer is "unavailable";
 * otherwise "limited" when any count is over its maximum (Retry-After: the
 * longest remaining window among the exceeded keys, at least one second),
 * else "allowed".
 */
export async function checkThrottle(
  input: ThrottleInput,
): Promise<ThrottleDecision> {
  try {
    const settings = readThrottleSettings(input.env);
    if (!settings) return { kind: "unconfigured" };
    const keys = throttleKeys(input, settings.token);
    const remembered = knownLimitedSeconds(keys);
    if (remembered > 0) {
      return { kind: "limited", retryAfterSeconds: remembered };
    }
    const commands: string[][] = [];
    for (const key of keys) {
      commands.push(["SET", key.name, "0", "PX", String(key.windowMs), "NX"]);
      commands.push(["INCR", key.name]);
      commands.push(["PTTL", key.name]);
    }

    const sent = await transaction(settings, commands, input);
    if (sent.kind === "failed") return unavailable(sent.reason);
    const read = readCounts(keys, sent.results);
    if (read.kind === "failed") return unavailable(read.reason);

    // Repair any window that has lost its expiry, then count it as a fresh
    // window: refusing would block every sign-up until a manual fix.
    const unexpiring = keys.filter((_, i) => read.ttls[i] === -1);
    if (unexpiring.length > 0) {
      const repair = await transaction(
        settings,
        unexpiring.map((key) => ["PEXPIRE", key.name, String(key.windowMs)]),
        input,
      );
      if (repair.kind === "failed") return unavailable(repair.reason);
      const repaired = repair.results.every((result) => result === 1);
      if (!repaired) return unavailable("expiry repair failed");
      console.error(
        `[conversation] rate limiter repaired ${unexpiring.length} window(s) without an expiry`,
      );
    }

    let retryAfterSeconds = 0;
    keys.forEach((key, i) => {
      const ttl = read.ttls[i] === -1 ? key.windowMs : read.ttls[i];
      if (read.counts[i] > key.max) {
        rememberLimited(key.name, Date.now() + ttl);
        retryAfterSeconds = Math.max(
          retryAfterSeconds,
          Math.ceil(ttl / 1000),
          1,
        );
      }
    });
    return retryAfterSeconds > 0
      ? { kind: "limited", retryAfterSeconds }
      : { kind: "allowed" };
  } catch {
    return unavailable("unexpected error");
  }
}

type TransactionResult =
  { kind: "ok"; results: unknown[] } | { kind: "failed"; reason: string };

/** One atomic Upstash transaction; never throws. */
async function transaction(
  settings: ThrottleSettings,
  commands: readonly string[][],
  input: ThrottleInput,
): Promise<TransactionResult> {
  const send = input.fetch;
  let response: Response;
  try {
    response = await send(`${settings.url}/multi-exec`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${settings.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(commands),
      cache: "no-store",
      // Never carry the token to wherever a redirect points.
      redirect: "error",
      signal: AbortSignal.timeout(timeoutFrom(input.timeoutMs)),
    });
  } catch (error) {
    return {
      kind: "failed",
      reason: isTimeout(error) ? "timeout" : "network error",
    };
  }
  if (!response.ok) {
    discardBody(response);
    return { kind: "failed", reason: `HTTP ${response.status}` };
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch (error) {
    return {
      kind: "failed",
      reason: isTimeout(error) ? "timeout" : "invalid JSON",
    };
  }
  if (!Array.isArray(payload) || payload.length !== commands.length) {
    return { kind: "failed", reason: "unexpected response shape" };
  }
  const results: unknown[] = [];
  for (const item of payload as unknown[]) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) {
      return { kind: "failed", reason: "unexpected response shape" };
    }
    if (hasOwn(item, "error"))
      return { kind: "failed", reason: "command error" };
    if (!hasOwn(item, "result")) {
      return { kind: "failed", reason: "unexpected response shape" };
    }
    results.push((item as { result: unknown }).result);
  }
  return { kind: "ok", results };
}

type CountsRead =
  | { kind: "ok"; counts: number[]; ttls: number[] }
  | { kind: "failed"; reason: string };

/** The INCR and PTTL replies per key (SET's own reply is not checked). */
function readCounts(
  keys: readonly ThrottleKey[],
  results: readonly unknown[],
): CountsRead {
  const counts: number[] = [];
  const ttls: number[] = [];
  for (let i = 0; i < keys.length; i++) {
    const count = results[i * 3 + 1];
    const ttl = results[i * 3 + 2];
    if (!isInteger(count) || count < 1) {
      return { kind: "failed", reason: "unexpected count" };
    }
    // -1: no expiry (repaired by the caller); -2 or anything else: no key.
    if (!isInteger(ttl) || (ttl < 0 && ttl !== -1)) {
      return { kind: "failed", reason: "unexpected expiry" };
    }
    counts.push(count);
    ttls.push(ttl);
  }
  return { kind: "ok", counts, ttls };
}

function unavailable(reason: string): ThrottleDecision {
  console.error(`[conversation] rate limiter unavailable: ${reason}`);
  return { kind: "unavailable" };
}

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

function isTimeout(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { name?: unknown }).name === "TimeoutError"
  );
}

/** Release the connection without reading an error body. */
function discardBody(response: Response): void {
  try {
    response.body?.cancel().catch(() => undefined);
  } catch {
    // Nothing to release.
  }
}

function isInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value);
}

function hasOwn(value: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}
