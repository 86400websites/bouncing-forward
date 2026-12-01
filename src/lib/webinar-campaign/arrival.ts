import { isAutomatedAgent, isSourceKey, type SourceKey } from "./attribution";
import { SETTINGS, type CampaignDefinition } from "./campaign";
import { readCampaignConfig, type Env } from "./config";
import { isSameOriginRequest } from "./origin";
import { readCollectionState } from "./report-settings";
import { addVisit } from "./report-store";
import {
  checkThrottle,
  clientIp,
  readThrottleSettings,
  type ThrottleDecision,
} from "./throttling";
import { isRegistrationOpen } from "./timing";

/**
 * POST /api/conversation/arrival — one counted visit to the open
 * /conversation page for the W2 report, sent by the page's arrival counter
 * as `{ "source": <key> }`. Plain functions of the request and injected
 * settings, clock and fetch, like W1's handler.ts, so they can be tested
 * without Next.js; the route file only wires process.env, the clock and
 * fetch.
 *
 * A refusal is JSON `{ ok: false, code }` and a counted (or quietly
 * ignored) visit is 204 with no body; every answer has
 * `Cache-Control: no-store`. The checks run in this order, and each one
 * answers before any later work:
 *
 *  1. the W1 campaign dormant, or collection off → 404 not_found; the body
 *     is never read;
 *  2. the W1 settings invalid, or collection on but misconfigured → 503
 *     not_configured (the log names settings and rules, never values);
 *  3. not sent by a page on this very site → 403 forbidden;
 *  4. not application/json → 415 unsupported_media_type;
 *  5. more than 256 bytes, declared or received → 400 invalid_request;
 *  6. anything but exactly `{ "source": <one of the eight keys> }` (a plain
 *     object with that one key) → 400 invalid_request;
 *  7. registration closed (from the last session's exact start) → 409
 *     closed;
 *  8. a robot's user agent, or a prefetch (Sec-Purpose or Purpose) → 204,
 *     with nothing stored and no limiter call;
 *  9. no usable rate-limit store → 503 not_configured; then the arrival
 *     limits, failing closed, in two steps (like W1's "address" then
 *     "submission"): the client address's own window (60 per 10 minutes),
 *     and only for a visit that window allowed, the campaign-wide cap
 *     (3,000 per 10 minutes), so one client can never use the cap up →
 *     429 rate_limited with Retry-After, or 503 unavailable;
 * 10. the store: stored → 204; failed → 503 unavailable.
 * An unexpected error answers 500 unavailable.
 *
 * The campaign is always the server's own (CAMPAIGN through the W1 config,
 * or the injected definition): the client sends only a source key. Nothing
 * else about the request is kept — no address, agent, referrer or page
 * address. Logs name a step, a setting or an error type only.
 *
 * Server-side only: never import this module from a client component.
 */

export type ArrivalDeps = {
  env: Env;
  /** The injectable clock: decides 409 from the exact close. */
  now: () => Date;
  /** Used for the rate-limit store and the report store; never the global fetch. */
  fetch: typeof fetch;
  /** Defaults to CAMPAIGN; tests pass an approved fixture. */
  definition?: CampaignDefinition;
};

/** Largest accepted body, in UTF-8 bytes (`{"source":"linkedin_ads"}` is 25). */
const MAX_ARRIVAL_BODY_BYTES = 256;

type ArrivalCode =
  | "not_found"
  | "not_configured"
  | "forbidden"
  | "unsupported_media_type"
  | "invalid_request"
  | "closed"
  | "rate_limited"
  | "unavailable"
  | "method_not_allowed";

function refuse(
  status: number,
  code: ArrivalCode,
  headers?: Readonly<Record<string, string>>,
): Response {
  return new Response(JSON.stringify({ ok: false, code }), {
    status,
    headers: {
      ...headers,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

/** 204: counted, or a robot or prefetch quietly ignored. */
function noContent(): Response {
  return new Response(null, {
    status: 204,
    headers: { "Cache-Control": "no-store" },
  });
}

/** "application/json" in any case, with or without parameters (charset). */
function isJsonContentType(value: string | null): boolean {
  if (value === null) return false;
  const semicolon = value.indexOf(";");
  const essence = semicolon < 0 ? value : value.slice(0, semicolon);
  return essence.trim().toLowerCase() === "application/json";
}

/** A Content-Length, when sent, must be a byte count within the limit. */
function declaredLengthFits(value: string | null): boolean {
  if (value === null) return true;
  const length = value.trim();
  return /^\d{1,10}$/.test(length) && Number(length) <= MAX_ARRIVAL_BODY_BYTES;
}

type BodyText =
  { readonly ok: true; readonly text: string } | { readonly ok: false };

/** Stops reading, so the rest of the body is never buffered. */
function stopReading(
  reader: ReadableStreamDefaultReader<Uint8Array>,
): BodyText {
  void reader.cancel().catch(() => undefined);
  return { ok: false };
}

/**
 * The body as text, read up to MAX_ARRIVAL_BODY_BYTES and no further (a
 * larger chunked body is refused without being buffered whole). Invalid
 * UTF-8 is malformed; a leading byte-order mark is dropped.
 */
async function readLimitedBody(request: Request): Promise<BodyText> {
  const stream = request.body;
  if (stream === null) return { ok: true, text: "" };
  try {
    const reader = stream.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!ArrayBuffer.isView(value)) return stopReading(reader);
      size += value.byteLength;
      if (size > MAX_ARRIVAL_BODY_BYTES) return stopReading(reader);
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
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return { ok: true, text };
  } catch {
    return { ok: false };
  }
}

/** The key from exactly `{ "source": <key> }`, or null for anything else. */
function readSource(text: string): SourceKey | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return null;
  const keys = Object.keys(value);
  if (keys.length !== 1 || keys[0] !== "source") return null;
  const source: unknown = (value as { source?: unknown }).source;
  return isSourceKey(source) ? source : null;
}

/** A speculative load (Sec-Purpose or Purpose naming a prefetch). */
function isPrefetch(headers: Headers): boolean {
  for (const name of ["sec-purpose", "purpose"]) {
    const value = headers.get(name);
    if (value !== null && value.toLowerCase().includes("prefetch")) {
      return true;
    }
  }
  return false;
}

/** Whole seconds, at least one. */
function retryAfter(seconds: number): string {
  const whole = Math.ceil(seconds);
  return String(Number.isFinite(whole) && whole > 0 ? whole : 1);
}

function errorType(error: unknown): string {
  return error instanceof Error ? error.name : typeof error;
}

/** A rate-limit refusal, or null when the visit may be stored. */
function throttleRefusal(decision: ThrottleDecision): Response | null {
  switch (decision.kind) {
    case "allowed":
      return null;
    case "limited":
      return refuse(429, "rate_limited", {
        "Retry-After": retryAfter(decision.retryAfterSeconds),
      });
    case "unconfigured":
      return refuse(503, "not_configured");
    default:
      return refuse(503, "unavailable");
  }
}

async function countArrival(
  request: Request,
  deps: ArrivalDeps,
): Promise<Response> {
  // 1–2. The campaign's and the collection's state, on every request.
  const config = readCampaignConfig(deps.env, deps.definition);
  if (config.kind === "dormant") return refuse(404, "not_found");
  const collection = readCollectionState(deps.env);
  if (collection.kind === "off") return refuse(404, "not_found");
  if (config.kind === "invalid") {
    console.error("[arrival] not configured:", config.problems.join("; "));
    return refuse(503, "not_configured");
  }
  if (collection.kind === "misconfigured") {
    console.error("[arrival] not configured:", collection.problems.join("; "));
    return refuse(503, "not_configured");
  }
  const { campaign } = config;
  const { headers } = request;

  // 3–6. The request itself, before any provider call.
  if (!isSameOriginRequest(headers)) return refuse(403, "forbidden");
  if (!isJsonContentType(headers.get("content-type"))) {
    return refuse(415, "unsupported_media_type");
  }
  if (!declaredLengthFits(headers.get("content-length"))) {
    return refuse(400, "invalid_request");
  }
  const text = await readLimitedBody(request);
  if (!text.ok) return refuse(400, "invalid_request");
  const source = readSource(text.text);
  if (source === null) return refuse(400, "invalid_request");

  // 7. Visits count only while registration is open.
  if (!isRegistrationOpen(campaign, deps.now())) return refuse(409, "closed");

  // 8. Robots and prefetches: a quiet 204 that stores nothing.
  if (isAutomatedAgent(headers.get("user-agent")) || isPrefetch(headers)) {
    return noContent();
  }

  // 9. The arrival limits, failing closed: only "allowed" goes further.
  if (readThrottleSettings(deps.env) === null) {
    console.error(
      `[arrival] not configured: ${SETTINGS.rateLimitUrl} or ${SETTINGS.rateLimitToken} is missing or invalid`,
    );
    return refuse(503, "not_configured");
  }
  const addressLimit = throttleRefusal(
    await checkThrottle({
      env: deps.env,
      fetch: deps.fetch,
      campaignId: campaign.definition.id,
      scope: "arrival",
      ip: clientIp(headers),
      email: null,
      intent: null,
    }),
  );
  if (addressLimit) return addressLimit;
  // Only a visit its own address allowed counts against the campaign's cap.
  const campaignLimit = throttleRefusal(
    await checkThrottle({
      env: deps.env,
      fetch: deps.fetch,
      campaignId: campaign.definition.id,
      scope: "arrival-global",
      ip: null,
      email: null,
      intent: null,
    }),
  );
  if (campaignLimit) return campaignLimit;

  // 10. The visit itself (the store logs its own failures).
  const stored = await addVisit(
    { store: collection.store, fetch: deps.fetch },
    campaign.definition.id,
    source,
  );
  return stored === "stored" ? noContent() : refuse(503, "unavailable");
}

/** POST /api/conversation/arrival: one counted visit. */
export async function handleArrivalPost(
  request: Request,
  deps: ArrivalDeps,
): Promise<Response> {
  try {
    return await countArrival(request, deps);
  } catch (error) {
    // A safety net: every step answers for itself. The error's message is
    // never logged, because it could quote the request.
    console.error("[arrival] unexpected error:", errorType(error));
    return refuse(500, "unavailable");
  }
}

/**
 * Any other method: 404 while the campaign is dormant or collection is off,
 * like a missing route; otherwise 405 with `Allow: POST`.
 */
export function handleArrivalOtherMethod(deps: ArrivalDeps): Response {
  const config = readCampaignConfig(deps.env, deps.definition);
  if (
    config.kind === "dormant" ||
    readCollectionState(deps.env).kind === "off"
  ) {
    return refuse(404, "not_found");
  }
  return refuse(405, "method_not_allowed", { Allow: "POST" });
}
