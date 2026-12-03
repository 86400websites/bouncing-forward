import { CAMPAIGN, SETTINGS, type CampaignDefinition } from "./campaign";
import { readCampaignConfig, type Env } from "./config";
import { isSameOriginRequest } from "./origin";
import {
  checkPassword,
  clearedSessionCookie,
  issueSession,
  SESSION_COOKIE,
  sessionCookie,
  verifySession,
} from "./report-crypto";
import { REPORT_COPY } from "./report-copy";
import {
  readCollectionState,
  readReportAccess,
  REPORT_SETTINGS,
  type ReportAccess,
} from "./report-settings";
import {
  MARKER_PATTERN,
  readCounts,
  resetPeriod,
  type ReportCounts,
} from "./report-store";
import {
  sessionLines,
  type ReportNoticeCode,
  type StartAgainNoticeCode,
} from "./report-view";
import { checkThrottle, clientIp, type ThrottleDecision } from "./throttling";

/**
 * W2 webinar report — the server side of /report, as plain functions of the
 * request and injected settings, clock and fetch, so they can be tested
 * without Next.js. The route files and pages only wire process.env, the
 * clock and fetch.
 *
 * loadReport (both pages): the report's settings → "off" (nothing read;
 * the problems logged by name, once per request); no valid session cookie
 * → "signed-out" (nothing read); only then the store → "loaded", with
 * whether counting is on, or "failed" (never zeroes).
 *
 * POST /report/login, in this order (each step answers before any later
 * work):
 *  1. not sent by a page on this very site → 403;
 *  2. not application/x-www-form-urlencoded → 415;
 *  3. more than MAX_FORM_BYTES, declared or received, or not UTF-8 → 400;
 *  4. the report is off (a setting missing or weak, logged by name) → 303
 *     /report;
 *  5. the password-attempt limits, failing closed, in two steps (like W1's
 *     "address" then "submission"): the client address's own window
 *     (scope "report"), and only for an attempt it allowed, the
 *     campaign-wide window (scope "report-global"), so one client can never
 *     lock everyone else out → 303 /report?m=limited, or
 *     /report?m=unavailable when the limiter is missing or not answering;
 *  6. the wrong password (constant-time check) → 303 /report?m=wrong;
 *  7. → 303 /report with a new signed, expiring session cookie.
 *
 * POST /report/logout: step 1, then 303 /report?m=signed-out clearing the
 * cookie (the body is never read).
 *
 * POST /report/reset: steps 1–4, then no valid session → 303
 * /report?m=expired; the limits as for sign-in; then the form, each answer a
 * 303 to /report/start-again: confirm not "yes" → ?m=confirm; the wrong
 * password → ?m=wrong; a campaign that is not the server's own or a
 * malformed marker → ?m=stale; then the store resets the server's campaign
 * only while its marker still matches: done → /report?m=reset-done; changed
 * since the page opened → ?m=stale; no answer → ?m=failed.
 *
 * W3: reportSessionGate, reportLoginGate and reportResetGate are those
 * first checks on their own, without the body, for the pages and routes to
 * run before they load the webinar: in manager mode that load reads the
 * webinar store, so a request from another site, or (pages and reset) one
 * that is not signed in, never reaches it (Codex W3 round 3). The handlers
 * and loadReport then check everything again, in their own order.
 *
 * Every answer carries `Cache-Control: private, no-store` and
 * `X-Robots-Tag: noindex, nofollow`. Redirects go to fixed relative paths
 * with fixed `m` codes, never echoing input. Text bodies come from
 * REPORT_COPY.responses. Logs name a step, a setting or an error type only:
 * never a password, a cookie, a token, a key or a body.
 *
 * Server-side only: never import this module from a client component.
 */

export type ReportDeps = {
  env: Env;
  /** The injectable clock: session issue and expiry. */
  now: () => Date;
  /** Used for the rate-limit store and the report store; never the global fetch. */
  fetch: typeof fetch;
  /** Defaults to CAMPAIGN; tests pass a fixture. */
  definition?: CampaignDefinition;
};

/** The report page, and where every sign-in and sign-out lands. */
export const REPORT_PATH = "/report";
/** The confirmation page for starting again. */
export const START_AGAIN_PATH = "/report/start-again";
/**
 * Largest accepted form body, in bytes (sign-in and reset). The longest
 * password the setting allows is 256 characters, and form encoding can make
 * one character 9 bytes (a three-byte UTF-8 character, percent-encoded): at
 * most 2,304 bytes, plus the reset form's other fields (about 250 bytes).
 * 8,192 holds any valid password with room to spare.
 */
export const MAX_FORM_BYTES = 8192;

/** A Cookie header longer than this is not searched for a session. */
const MAX_COOKIE_HEADER_LENGTH = 65_536;
/** At most this many session cookies are checked (cookie tossing). */
const MAX_SESSION_CANDIDATES = 4;

const PRIVATE_HEADERS: Readonly<Record<string, string>> = {
  "Cache-Control": "private, no-store",
  "X-Robots-Tag": "noindex, nofollow",
};

type ReadyAccess = Extract<ReportAccess, { kind: "ready" }>;

// ── Answers ─────────────────────────────────────────────────────────────

function reportLocation(code?: ReportNoticeCode): string {
  return code === undefined ? REPORT_PATH : `${REPORT_PATH}?m=${code}`;
}

function startAgainLocation(code: StartAgainNoticeCode): string {
  return `${START_AGAIN_PATH}?m=${code}`;
}

/** 303 See Other to a fixed relative path, optionally setting a cookie. */
function seeOther(location: string, cookie?: string): Response {
  const headers = new Headers(PRIVATE_HEADERS);
  headers.set("Location", location);
  if (cookie !== undefined) headers.append("Set-Cookie", cookie);
  return new Response(null, { status: 303, headers });
}

function plain(
  status: number,
  body: string,
  extra?: Readonly<Record<string, string>>,
): Response {
  return new Response(body, {
    status,
    headers: {
      ...extra,
      ...PRIVATE_HEADERS,
      "Content-Type": "text/plain; charset=utf-8",
    },
  });
}

function forbidden(): Response {
  return plain(403, REPORT_COPY.responses.forbidden);
}

function errorType(error: unknown): string {
  return error instanceof Error ? error.name : typeof error;
}

/**
 * Says why the report is off, once for the request. Names and rules only:
 * report-settings.ts never puts a value in a problem. When collection is
 * switched on but cannot work (it needs the same secret and store), the
 * line also says that nothing is being recorded.
 */
function logOff(
  access: Extract<ReportAccess, { kind: "off" }>,
  env: Env,
): void {
  const notRecording =
    readCollectionState(env).kind === "misconfigured"
      ? `; collection (${REPORT_SETTINGS.collect}) records nothing until these are fixed`
      : "";
  console.error(
    "[report] not available:",
    `${access.problems.join("; ")}${notRecording}`,
  );
}

// ── The form ────────────────────────────────────────────────────────────

/** "application/x-www-form-urlencoded" in any case, with or without parameters. */
function isFormContentType(value: string | null): boolean {
  if (value === null) return false;
  const semicolon = value.indexOf(";");
  const essence = semicolon < 0 ? value : value.slice(0, semicolon);
  return essence.trim().toLowerCase() === "application/x-www-form-urlencoded";
}

/** A Content-Length, when sent, must be a byte count within the limit. */
function declaredLengthFits(value: string | null): boolean {
  if (value === null) return true;
  const length = value.trim();
  return /^\d{1,10}$/.test(length) && Number(length) <= MAX_FORM_BYTES;
}

/** Stops reading, so the rest of the body is never buffered. */
function stopReading(reader: ReadableStreamDefaultReader<Uint8Array>): null {
  void reader.cancel().catch(() => undefined);
  return null;
}

/**
 * The body as UTF-8 text, read up to MAX_FORM_BYTES and no further (a
 * larger chunked body is refused without being buffered whole); null when
 * it is too large, unreadable or not UTF-8.
 */
async function readLimitedBody(request: Request): Promise<string | null> {
  const stream = request.body;
  if (stream === null) return "";
  try {
    const reader = stream.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!ArrayBuffer.isView(value)) return stopReading(reader);
      size += value.byteLength;
      if (size > MAX_FORM_BYTES) return stopReading(reader);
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

type FormRead =
  | { readonly kind: "ok"; readonly fields: URLSearchParams }
  | { readonly kind: "refused"; readonly response: Response };

/** Steps 2–3: the form's type and size. */
async function readForm(request: Request): Promise<FormRead> {
  const { headers } = request;
  if (!isFormContentType(headers.get("content-type"))) {
    return {
      kind: "refused",
      response: plain(415, REPORT_COPY.responses.unsupportedMediaType),
    };
  }
  const invalid: FormRead = {
    kind: "refused",
    response: plain(400, REPORT_COPY.responses.invalidRequest),
  };
  if (!declaredLengthFits(headers.get("content-length"))) return invalid;
  const text = await readLimitedBody(request);
  if (text === null) return invalid;
  return { kind: "ok", fields: new URLSearchParams(text) };
}

/** A field's one value; null when it is missing or sent more than once. */
function field(fields: URLSearchParams, name: string): string | null {
  const values = fields.getAll(name);
  return values.length === 1 ? values[0] : null;
}

// ── Session and limit ───────────────────────────────────────────────────

/** Every bf_report_session value in a Cookie header, at most a few. */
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
 * True when the Cookie header holds a session made with this secret and
 * this password that has not expired. Every candidate is checked, so a
 * cookie planted under a more specific path cannot hide the real one.
 */
function hasValidSession(
  access: ReadyAccess,
  cookieHeader: string | null | undefined,
  now: Date,
): boolean {
  return sessionTokens(cookieHeader).some((token) =>
    verifySession(access.secret, access.password, token, now),
  );
}

type LimitOutcome = "allowed" | "limited" | "unavailable";

/**
 * The password-attempt limits (sign-in and reset share them), failing
 * closed: only "allowed" goes on. Two steps, like W1's "address" then
 * "submission": the client address's own window first, and only an attempt
 * it allowed counts against the campaign-wide window, so one client
 * hammering the forms can never use that window up and lock the operator
 * out.
 */
async function attemptLimit(
  request: Request,
  deps: ReportDeps,
  definition: CampaignDefinition,
): Promise<LimitOutcome> {
  const check = async (
    scope: "report" | "report-global",
    ip: string | null,
  ): Promise<LimitOutcome> =>
    limitOutcome(
      await checkThrottle({
        env: deps.env,
        fetch: deps.fetch,
        campaignId: definition.id,
        scope,
        ip,
        email: null,
        intent: null,
      }),
    );
  const own = await check("report", clientIp(request.headers));
  if (own !== "allowed") return own;
  return check("report-global", null);
}

function limitOutcome(decision: ThrottleDecision): LimitOutcome {
  switch (decision.kind) {
    case "allowed":
      return "allowed";
    case "limited":
      return "limited";
    case "unconfigured":
      console.error(
        `[report] not configured: ${SETTINGS.rateLimitUrl} or ${SETTINGS.rateLimitToken} is missing or invalid`,
      );
      return "unavailable";
    default:
      return "unavailable";
  }
}

// ── Sign in ─────────────────────────────────────────────────────────────

async function signIn(request: Request, deps: ReportDeps): Promise<Response> {
  if (!isSameOriginRequest(request.headers)) return forbidden();
  const form = await readForm(request);
  if (form.kind === "refused") return form.response;

  const access = readReportAccess(deps.env);
  if (access.kind !== "ready") {
    logOff(access, deps.env);
    return seeOther(reportLocation());
  }

  const definition = deps.definition ?? CAMPAIGN;
  const limit = await attemptLimit(request, deps, definition);
  if (limit !== "allowed") return seeOther(reportLocation(limit));

  const password = field(form.fields, "password") ?? "";
  if (!checkPassword(access.secret, access.password, password)) {
    return seeOther(reportLocation("wrong"));
  }
  const token = issueSession(access.secret, access.password, deps.now());
  return seeOther(reportLocation(), sessionCookie(token));
}

/** POST /report/login: the report password → a session cookie. */
export async function handleReportLogin(
  request: Request,
  deps: ReportDeps,
): Promise<Response> {
  try {
    return await signIn(request, deps);
  } catch (error) {
    // A safety net: every step answers for itself. The error's message is
    // never logged, because it could quote the request.
    console.error("[report] sign-in unexpected error:", errorType(error));
    return seeOther(reportLocation("unavailable"));
  }
}

/**
 * POST /report/login's first step on its own, for the route to run before
 * it loads the webinar: another site's request → 403, as handleReportLogin
 * answers; null otherwise. Only this step, so every answer keeps sign-in's
 * order (the form's type and size come before the report's settings).
 * Every other POST, whatever its body, still loads the live webinar before
 * the form's type and size, the report's settings, the attempt limits and
 * the password are checked (its campaign keys the attempt limits). This
 * step reads headers only, which a client other than a browser can send to
 * match. The load reads only the published record that an anonymous visit
 * to /conversation reads, through the same cache, and nothing with the
 * report off.
 */
export function reportLoginGate(request: Request): Response | null {
  return isSameOriginRequest(request.headers) ? null : forbidden();
}

// ── Sign out ────────────────────────────────────────────────────────────

/** POST /report/logout: clears the session cookie. */
export function handleReportLogout(request: Request): Response {
  if (!isSameOriginRequest(request.headers)) return forbidden();
  return seeOther(reportLocation("signed-out"), clearedSessionCookie());
}

// ── Start again ─────────────────────────────────────────────────────────

async function startAgain(
  request: Request,
  deps: ReportDeps,
): Promise<Response> {
  if (!isSameOriginRequest(request.headers)) return forbidden();
  const form = await readForm(request);
  if (form.kind === "refused") return form.response;

  const access = readReportAccess(deps.env);
  if (access.kind !== "ready") {
    logOff(access, deps.env);
    return seeOther(reportLocation());
  }
  if (!hasValidSession(access, request.headers.get("cookie"), deps.now())) {
    return seeOther(reportLocation("expired"));
  }

  const definition = deps.definition ?? CAMPAIGN;
  const limit = await attemptLimit(request, deps, definition);
  if (limit !== "allowed") return seeOther(reportLocation(limit));

  const { fields } = form;
  if (field(fields, "confirm") !== "yes") {
    return seeOther(startAgainLocation("confirm"));
  }
  const password = field(fields, "password") ?? "";
  if (!checkPassword(access.secret, access.password, password)) {
    return seeOther(startAgainLocation("wrong"));
  }
  // The period shown must belong to the server's own campaign.
  const campaign = field(fields, "campaign");
  const marker = field(fields, "marker");
  if (
    campaign !== definition.id ||
    marker === null ||
    !MARKER_PATTERN.test(marker)
  ) {
    return seeOther(startAgainLocation("stale"));
  }

  const result = await resetPeriod(
    { store: access.store, fetch: deps.fetch },
    definition.id,
    marker,
  );
  switch (result.kind) {
    case "reset":
      // A fixed line, for the record: never the counts, campaign or marker.
      console.info("[report] reset done");
      return seeOther(reportLocation("reset-done"));
    case "stale":
      return seeOther(startAgainLocation("stale"));
    default:
      return seeOther(startAgainLocation("failed"));
  }
}

/** POST /report/reset: clears the shown period of the server's campaign. */
export async function handleReportReset(
  request: Request,
  deps: ReportDeps,
): Promise<Response> {
  try {
    return await startAgain(request, deps);
  } catch (error) {
    console.error("[report] reset unexpected error:", errorType(error));
    return seeOther(startAgainLocation("failed"));
  }
}

/**
 * POST /report/reset's checks that need no body, with handleReportReset's
 * answers: another site → 403; the report off → 303 /report (its problems
 * logged by name); no valid session → 303 /report?m=expired; null when all
 * pass. The route runs it in manager mode before it loads the webinar, so
 * a refused request never reaches the store. It never reads the body, so
 * it puts the session before the form's type and size: classic mode, which
 * reads no store, keeps the handler's own order.
 */
export function reportResetGate(
  request: Request,
  env: Env,
  now: Date,
): Response | null {
  if (!isSameOriginRequest(request.headers)) return forbidden();
  const access = readReportAccess(env);
  if (access.kind !== "ready") {
    logOff(access, env);
    return seeOther(reportLocation());
  }
  if (!hasValidSession(access, request.headers.get("cookie"), now)) {
    return seeOther(reportLocation("expired"));
  }
  return null;
}

// ── Other methods ───────────────────────────────────────────────────────

/** Any method but POST on the report's form handlers. */
export function handleReportOtherMethod(): Response {
  return plain(405, REPORT_COPY.responses.methodNotAllowed, { Allow: "POST" });
}

// ── The pages ───────────────────────────────────────────────────────────

export type ReportEvent = {
  /** The server's campaign: the only one the report reads or resets. */
  readonly campaignId: string;
  /** The webinar's headline, as on /conversation. */
  readonly title: string;
  /** "{date} · {time} {zone}" per session; empty unless the settings are ready. */
  readonly sessionLines: readonly string[];
};

export type ReportState =
  /** A report setting is missing or weak: nothing was read. */
  | { readonly kind: "off" }
  /** No valid session: nothing was read. */
  | { readonly kind: "signed-out" }
  /** The store did not answer usably: show an error, never zeroes. */
  | {
      readonly kind: "failed";
      readonly event: ReportEvent;
      readonly storeHost: string;
    }
  | {
      readonly kind: "loaded";
      readonly event: ReportEvent;
      readonly storeHost: string;
      readonly counts: ReportCounts;
      /**
       * Whether new visits and registrations are being recorded now
       * (collection "on"; misconfigured counts as off). A yes/no only.
       */
      readonly collecting: boolean;
    };

/** Whether a request may see the report: loadReport's first two answers. */
export type ReportSession = "off" | "signed-out" | "signed-in";

/**
 * The report's settings and the session cookie, before anything is read:
 * "off" (the problems logged by name, as loadReport logs them), "signed-out"
 * or "signed-in". The pages run it before they load the webinar, so a
 * request that is not signed in never reaches the store; loadReport checks
 * both again (the same settings: none of them is a BF_WEBINAR_* value).
 */
export function reportSessionGate(
  env: Env,
  cookieHeader: string | null | undefined,
  now: Date,
): ReportSession {
  const access = readReportAccess(env);
  if (access.kind !== "ready") {
    logOff(access, env);
    return "off";
  }
  return hasValidSession(access, cookieHeader, now)
    ? "signed-in"
    : "signed-out";
}

/** The store's host name (and port, locally), for the "data from" line. */
function hostOf(origin: string): string {
  try {
    return new URL(origin).host;
  } catch {
    return "";
  }
}

/**
 * What /report and /report/start-again show for this request's Cookie
 * header. The settings and the session are checked first; the store is
 * read only for a valid session. Each page calls it once per request, so
 * "off" logs its problems once per request.
 */
export async function loadReport(
  deps: ReportDeps,
  cookieHeader: string | null | undefined,
): Promise<ReportState> {
  const access = readReportAccess(deps.env);
  if (access.kind !== "ready") {
    logOff(access, deps.env);
    return { kind: "off" };
  }
  if (!hasValidSession(access, cookieHeader, deps.now())) {
    return { kind: "signed-out" };
  }

  const definition = deps.definition ?? CAMPAIGN;
  const event: ReportEvent = {
    campaignId: definition.id,
    title: definition.title,
    sessionLines: sessionLines(readCampaignConfig(deps.env, definition)),
  };
  const storeHost = hostOf(access.store.origin);
  const result = await readCounts(
    { store: access.store, fetch: deps.fetch },
    definition.id,
  );
  if (result.kind !== "ok") return { kind: "failed", event, storeHost };
  return {
    kind: "loaded",
    event,
    storeHost,
    counts: result.counts,
    collecting: readCollectionState(deps.env).kind === "on",
  };
}
