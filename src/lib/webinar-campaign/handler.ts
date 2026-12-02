import {
  readMailchimpSettings,
  upsertEventContact,
  type AudienceRequest,
} from "./audience";
import { SETTINGS, type CampaignDefinition } from "./campaign";
import { findSession, readCampaignConfig, type Env } from "./config";
import { COPY } from "./copy";
import { isSameOriginRequest } from "./origin";
import { recordAcceptedSignup } from "./report-hook";
import {
  checkThrottle,
  clientIp,
  readThrottleSettings,
  type ThrottleDecision,
} from "./throttling";
import { isSessionOpen, sessionBinding } from "./timing";
import {
  MAX_BODY_BYTES,
  normaliseEmail,
  parseSubmission,
  type Submission,
} from "./validation";

/**
 * POST /api/conversation — seat sign-ups for the W1 campaign
 * (decision sheet A6), as plain functions of the request and injected
 * settings, clock and fetch, so they can be tested without Next.js. The
 * route file only wires process.env, the clock and fetch.
 *
 * Every answer is JSON `{ ok, code?, message, … }` with
 * `Cache-Control: no-store`; each message comes from COPY.api. The checks
 * run in this order, and each one answers before any later work:
 *
 *  1. dormant (no start setting) → 404 not_found; the body is never read;
 *  2. invalid settings → 503 not_configured (the log names settings and
 *     rules, never values);
 *  3. not sent by a page on this very site → 403 forbidden;
 *  4. not application/json → 415 unsupported_media_type;
 *  5. more than MAX_BODY_BYTES, declared or received → 400 invalid_request;
 *  6. not one JSON object → 400 invalid_request;
 *  7. no usable rate-limit store → 503 not_configured;
 *  8. the per-address rate limit, the first provider call, counting every
 *     attempt → 429 rate_limited with Retry-After, or 503 unavailable when
 *     the store cannot answer;
 *  9. the form rules → 400 with the code and the field; a filled honeypot
 *     answers invalid_request with no field, so the trap is never named;
 * 10. a form that showed another webinar than the current one (its
 *     `webinar` value differs from the chosen session's, or is missing in
 *     manager mode: W3) → 409 changed; then, at or after the chosen
 *     session's start → 409 closed;
 * 11. no usable Mailchimp settings → 503 not_configured;
 * 12. the per-email and global limits, counting only valid sign-ups about
 *     to reach Mailchimp → 429 rate_limited or 503 unavailable (so one
 *     client can never use up the shared global window);
 * 13. Mailchimp, with the tags the server chose → 200 (accepted, and
 *     whether the address can be emailed), 400 invalid_email, 429
 *     provider_limited or 502 upstream. Before either 200 (emailable or
 *     not), W2's report hook (report-hook.ts) records the accepted
 *     sign-up: awaited, bounded by REPORT_WRITE_BUDGET_MS (plus a small
 *     margin), never throwing, and skipped without any request when
 *     collection is off or the address is a test address. It never changes
 *     the answer, and no refusal records anything.
 *
 * No answer carries a provider message, the meeting address or the
 * submitted address, and none says whether the address had already saved a
 * seat: the 200 is the same for a first and a repeat sign-up, so the form
 * cannot be used to check whether someone else registered. Logs name a
 * step, a setting or an error type only.
 *
 * Slowest answer: the two rate-limit checks (1.5 s each, plus 1.5 s each
 * for a rare expiry repair), Mailchimp's sign-up calls within their 9 s
 * budget, then at most three compensating Mailchimp calls of 4 s each,
 * which run outside that budget (audience.ts) — 24 s, or 27 s with both
 * repairs, inside the route's maxDuration of 30 s, so even the slowest
 * sign-up answers 502 JSON, never a platform timeout.
 *
 * Server-side only: never import this module from a client component.
 */

export type ConversationDeps = {
  env: Env;
  /** The injectable clock: decides 409 from the exact start. */
  now: () => Date;
  /** Used for the rate-limit store and Mailchimp; never the global fetch. */
  fetch: typeof fetch;
  /** Defaults to CAMPAIGN; tests pass an approved fixture. */
  definition?: CampaignDefinition;
  /**
   * W3, manager mode: a sign-up must say which webinar its form showed
   * (`webinar`); one without it is refused like a changed one (409
   * "changed"). Classic mode leaves it off, so a page built before W3 keeps
   * working there; a `webinar` that is sent is always checked.
   */
  requireWebinar?: boolean;
};

/** Every refusal code; each has its message in COPY.api. */
type RefusalCode = Exclude<keyof typeof COPY.api, "accepted">;

type RefusalOptions = {
  /** The body key a 400 is about; null when there is none to name. */
  readonly field?: string | null;
  readonly headers?: Readonly<Record<string, string>>;
};

function json(
  status: number,
  body: Readonly<Record<string, unknown>>,
  headers?: Readonly<Record<string, string>>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...headers,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function refuse(
  status: number,
  code: RefusalCode,
  options: RefusalOptions = {},
): Response {
  return json(
    status,
    {
      ok: false,
      code,
      message: COPY.api[code],
      ...(options.field === undefined ? {} : { field: options.field }),
    },
    options.headers,
  );
}

/**
 * 200: the seat is saved. `emailable` says whether Mailchimp can email the
 * address (the page then shows its honest "we can't email this address"
 * line). Nothing says whether the seat was saved before: the page shows one
 * neutral confirmation for every emailable sign-up.
 */
function accepted(submission: Submission, emailable: boolean): Response {
  return json(200, {
    ok: true,
    accepted: true,
    emailable,
    intent: submission.intent,
    session: submission.sessionId,
    message: COPY.api.accepted,
  });
}

/**
 * W2: records an accepted sign-up for the private report, before the 200.
 * The hook is bounded and never throws; the guard only makes certain that
 * no report problem can ever reach the sign-up's answer.
 */
async function recordForReport(
  deps: ConversationDeps,
  campaignId: string,
  submission: Submission,
): Promise<void> {
  try {
    await recordAcceptedSignup({
      env: deps.env,
      fetch: deps.fetch,
      campaignId,
      email: submission.email,
      source: submission.source ?? "other",
    });
  } catch {
    // Never reached: the hook never throws.
  }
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
  return /^\d{1,10}$/.test(length) && Number(length) <= MAX_BODY_BYTES;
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
 * The body as text, read up to MAX_BODY_BYTES and no further: a larger
 * body sent without a Content-Length (chunked) is refused without being
 * buffered whole. JSON travels as UTF-8 (RFC 8259 §8.1), so invalid UTF-8
 * is malformed; a leading byte-order mark is dropped, as Request.text()
 * would drop it.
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
      if (size > MAX_BODY_BYTES) return stopReading(reader);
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

/** One JSON object, as the forms send: never an array, null or a scalar. */
function parseJsonObject(text: string): object | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value
    : null;
}

/** Whole seconds, at least one. */
function retryAfter(seconds: number): string {
  const whole = Math.ceil(seconds);
  return String(Number.isFinite(whole) && whole > 0 ? whole : 1);
}

function errorType(error: unknown): string {
  return error instanceof Error ? error.name : typeof error;
}

/** A rate-limit refusal, or null when the attempt may go on. */
function throttleRefusal(decision: ThrottleDecision): Response | null {
  switch (decision.kind) {
    case "allowed":
      return null;
    case "limited":
      return refuse(429, "rate_limited", {
        headers: { "Retry-After": retryAfter(decision.retryAfterSeconds) },
      });
    case "unconfigured":
      return refuse(503, "not_configured");
    default:
      return refuse(503, "unavailable");
  }
}

async function signUp(
  request: Request,
  deps: ConversationDeps,
): Promise<Response> {
  // 1–2. The campaign's state, worked out on every request.
  const config = readCampaignConfig(deps.env, deps.definition);
  if (config.kind === "dormant") return refuse(404, "not_found");
  if (config.kind === "invalid") {
    console.error("[conversation] not configured:", config.problems.join("; "));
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
  const body = parseJsonObject(text.text);
  if (body === null) return refuse(400, "invalid_request");

  // 7–8. The rate limits, failing closed: only "allowed" goes further.
  if (readThrottleSettings(deps.env) === null) {
    console.error(
      `[conversation] not configured: ${SETTINGS.rateLimitUrl} or ${SETTINGS.rateLimitToken} is missing or invalid`,
    );
    return refuse(503, "not_configured");
  }
  const addressLimit = throttleRefusal(
    await checkThrottle({
      env: deps.env,
      fetch: deps.fetch,
      campaignId: campaign.definition.id,
      scope: "address",
      ip: clientIp(headers),
      email: null,
      intent: null,
    }),
  );
  if (addressLimit) return addressLimit;

  // 9. The form rules. The honeypot is refused like any malformed form.
  const parsed = parseSubmission(body, campaign);
  if (!parsed.ok) {
    return parsed.error === "bot"
      ? refuse(400, "invalid_request", { field: null })
      : refuse(400, parsed.error, { field: parsed.field });
  }
  const { submission } = parsed;

  // 10. Closed from the exact start; the server chooses the tag.
  const now = deps.now();
  const session = findSession(campaign, submission.sessionId);
  if (!session) {
    return refuse(400, "invalid_session", { field: "session" });
  }
  // The webinar the form showed must still be this one (a page left open
  // while the webinar changed), before anything reaches Mailchimp.
  if (
    (submission.webinar !== undefined || deps.requireWebinar === true) &&
    submission.webinar !== sessionBinding(campaign, session)
  ) {
    return refuse(409, "changed");
  }
  if (!isSessionOpen(session, now)) return refuse(409, "closed");
  const eventTag = session.seatTag;

  // 11. Mailchimp's settings.
  const settings = readMailchimpSettings(deps.env);
  if (settings === null) {
    console.error(
      `[conversation] not configured: ${SETTINGS.mailchimpApiKey}, ${SETTINGS.mailchimpAudienceId} or the data centre (${SETTINGS.mailchimpServerPrefix}, else the key's suffix) is missing or invalid`,
    );
    return refuse(503, "not_configured");
  }

  // 12. The per-email and global limits, for a valid sign-up only.
  const submissionLimit = throttleRefusal(
    await checkThrottle({
      env: deps.env,
      fetch: deps.fetch,
      campaignId: campaign.definition.id,
      scope: "submission",
      ip: null,
      email: normaliseEmail(submission.email),
      intent: submission.intent,
    }),
  );
  if (submissionLimit) return submissionLimit;

  // 13. The sign-up itself.
  const contact: AudienceRequest = {
    email: submission.email,
    firstName: submission.firstName,
    lastName: submission.lastName,
    country: submission.country,
    eventTag,
    exclusionTag: campaign.definition.exclusionTag,
  };
  const outcome = await upsertEventContact(contact, {
    settings,
    fetch: deps.fetch,
  });
  switch (outcome.kind) {
    case "emailable":
      await recordForReport(deps, campaign.definition.id, submission);
      return accepted(submission, true);
    case "not_emailable":
      await recordForReport(deps, campaign.definition.id, submission);
      return accepted(submission, false);
    case "invalid_email":
      return refuse(400, "invalid_email", { field: "email" });
    case "provider_limited":
      return refuse(429, "provider_limited");
    default:
      return refuse(502, "upstream");
  }
}

/** POST /api/conversation: one seat sign-up. */
export async function handleConversationPost(
  request: Request,
  deps: ConversationDeps,
): Promise<Response> {
  try {
    return await signUp(request, deps);
  } catch (error) {
    // A safety net: every step answers for itself. The error's message is
    // never logged, because it could quote the request.
    console.error("[conversation] unexpected error:", errorType(error));
    return refuse(500, "upstream");
  }
}

/**
 * Any other method: 404 while the campaign is dormant, like every other
 * campaign route; otherwise 405 with `Allow: POST`.
 */
export function handleConversationOtherMethod(
  deps: ConversationDeps,
): Response {
  const config = readCampaignConfig(deps.env, deps.definition);
  if (config.kind === "dormant") return refuse(404, "not_found");
  return refuse(405, "method_not_allowed", { headers: { Allow: "POST" } });
}
