import { isSourceKey, SOURCE_KEYS, type SourceKey } from "./attribution";
import { isStoreSettings, type StoreSettings } from "./report-settings";

/**
 * W2 webinar report — the only code that reads or writes the report's tables
 * (supabase/sql/003_webinar_report.up.sql), through four PostgREST RPC
 * functions, with plain fetch (the injected one, never the global) and the
 * service-role key from SUPABASE_SECRET_KEY:
 *
 *   addVisit     webinar_report_add_visit   {p_campaign, p_source}    1.5 s
 *   addSignup    webinar_report_add_signup  {p_campaign, p_person_code,
 *                                p_source, p_registered: true}        1.5 s
 *   readCounts   webinar_report_summary     {p_campaign}              5 s
 *   resetPeriod  webinar_report_reset       {p_campaign, p_marker}    5 s
 *
 * Every call: POST <origin>/rest/v1/rpc/<function> with `apikey: <key>`,
 * `Authorization: Bearer <key>`, JSON in and out, `redirect: "error"` (the
 * key never follows a redirect), `cache: "no-store"`, and one deadline for
 * the whole exchange, body included (`timeoutMs` overrides the default, up
 * to 30 s): an AbortController aborts the request, and the call answers at
 * the deadline even if the transport ignores the abort.
 *
 * The inputs are checked before any request (store settings, campaign id,
 * source key, person code, marker), and every answer strictly:
 * - the two writes (void functions) must answer with no body or JSON null;
 * - the summary must be exactly {visits, registrations, people, marker}:
 *   visits and registrations are objects whose keys are source keys (a
 *   source that is missing counts 0) and whose values are non-negative
 *   integers; people is a non-negative integer; marker matches
 *   MARKER_PATTERN;
 * - the reset must be exactly {"result":"stale"} or
 *   {"result":"reset","visits":n,"people":m}.
 * Any non-2xx answer, timeout, network error, oversized, non-UTF-8 or
 * unexpected body is a failure — never a guessed zero.
 *
 * Never throws. Logs `[report] <step> failed: <HTTP status or error type>`
 * only — never a value, a body, a header, a key or a person code.
 *
 * UNVERIFIED against the deployed PostgREST version: whether a void
 * function answers 204 with no body, or 200 with an empty body or `null`;
 * all three are accepted as "stored".
 *
 * Server-side only: the store settings hold the service-role key. Never
 * import this module from a client component.
 */

export type StoreDeps = {
  store: StoreSettings;
  fetch: typeof fetch;
  timeoutMs?: number;
};

export type ReportCounts = {
  readonly visits: Readonly<Record<SourceKey, number>>;
  readonly registrations: Readonly<Record<SourceKey, number>>;
  readonly people: number;
  readonly marker: string;
};

export type CountsResult =
  { kind: "ok"; counts: ReportCounts } | { kind: "failed" };

export type ResetResult =
  | { kind: "reset"; visits: number; people: number }
  | { kind: "stale" }
  | { kind: "failed" };

/** The period marker: last stamp . visits . people . registered. */
export const MARKER_PATTERN = /^\d{1,19}\.\d{1,19}\.\d{1,19}\.\d{1,19}$/;

/** The same rule as the tables' check constraint. */
const CAMPAIGN_PATTERN = /^[a-z0-9][a-z0-9-]{0,99}$/;
const PERSON_CODE_PATTERN = /^[0-9a-f]{64}$/;
const WRITE_TIMEOUT_MS = 1500;
const READ_TIMEOUT_MS = 5000;
const MAX_TIMEOUT_MS = 30_000;
const MAX_RESPONSE_BYTES = 16_384;

type RpcName =
  | "webinar_report_add_visit"
  | "webinar_report_add_signup"
  | "webinar_report_summary"
  | "webinar_report_reset";

/** An answer's parsed JSON body; `undefined` when the body was empty. */
type Reply =
  | { readonly kind: "ok"; readonly body: unknown }
  | { readonly kind: "failed"; readonly reason: string };

// ── Transport ───────────────────────────────────────────────────────────

function timeoutFrom(timeoutMs: number | undefined, fallback: number): number {
  if (
    typeof timeoutMs !== "number" ||
    !Number.isFinite(timeoutMs) ||
    timeoutMs < 1
  ) {
    return fallback;
  }
  return Math.min(Math.floor(timeoutMs), MAX_TIMEOUT_MS);
}

/** One RPC call within its deadline; never throws, never logs. */
async function callRpc(
  deps: StoreDeps,
  fn: RpcName,
  args: Readonly<Record<string, string | boolean>>,
  defaultTimeoutMs: number,
): Promise<Reply> {
  const { store } = deps;
  const send = deps.fetch;
  if (!isStoreSettings(store) || typeof send !== "function") {
    return { kind: "failed", reason: "unusable store settings" };
  }
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<Reply>((resolve) => {
    timer = setTimeout(
      () => {
        resolve({ kind: "failed", reason: "timeout" });
        controller.abort();
      },
      timeoutFrom(deps.timeoutMs, defaultTimeoutMs),
    );
  });
  try {
    return await Promise.race([
      exchange(send, store, fn, args, controller.signal),
      deadline,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function exchange(
  send: typeof fetch,
  store: StoreSettings,
  fn: RpcName,
  args: Readonly<Record<string, string | boolean>>,
  signal: AbortSignal,
): Promise<Reply> {
  let response: Response;
  try {
    response = await send(`${store.origin}/rest/v1/rpc/${fn}`, {
      method: "POST",
      headers: {
        apikey: store.key,
        Authorization: `Bearer ${store.key}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(args),
      // Never carry the key to wherever a redirect points.
      redirect: "error",
      cache: "no-store",
      signal,
    });
  } catch {
    return {
      kind: "failed",
      reason: signal.aborted ? "timeout" : "network error",
    };
  }
  if (
    typeof response !== "object" ||
    response === null ||
    typeof response.ok !== "boolean"
  ) {
    return { kind: "failed", reason: "unexpected response" };
  }
  if (!response.ok) {
    discardBody(response);
    return { kind: "failed", reason: `HTTP ${Number(response.status)}` };
  }
  let body: BodyText;
  try {
    body = await readBody(response);
  } catch {
    return {
      kind: "failed",
      reason: signal.aborted ? "timeout" : "unreadable body",
    };
  }
  if (!body.ok) return { kind: "failed", reason: body.reason };
  if (body.text.trim() === "") return { kind: "ok", body: undefined };
  try {
    return { kind: "ok", body: JSON.parse(body.text) as unknown };
  } catch {
    return { kind: "failed", reason: "invalid JSON" };
  }
}

type BodyText =
  | { readonly ok: true; readonly text: string }
  | { readonly ok: false; readonly reason: string };

function stopReading(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  reason: string,
): BodyText {
  void reader.cancel().catch(() => undefined);
  return { ok: false, reason };
}

/**
 * The body as UTF-8 text, read up to MAX_RESPONSE_BYTES and no further.
 * Throws on a stream error or invalid UTF-8 (the caller turns that into a
 * failure).
 */
async function readBody(response: Response): Promise<BodyText> {
  const stream = response.body;
  if (stream === null || stream === undefined) return { ok: true, text: "" };
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!ArrayBuffer.isView(value)) {
      return stopReading(reader, "unexpected body");
    }
    size += value.byteLength;
    if (size > MAX_RESPONSE_BYTES) {
      return stopReading(reader, "response too large");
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
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  return { ok: true, text };
}

/** Release the connection without reading an error body. */
function discardBody(response: Response): void {
  try {
    response.body?.cancel().catch(() => undefined);
  } catch {
    // Nothing to release.
  }
}

function logFailure(step: string, reason: string): void {
  console.error(`[report] ${step} failed: ${reason}`);
}

// ── Answers ─────────────────────────────────────────────────────────────

function hasOwn(value: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

/** A plain JSON object: never an array, null, a scalar or a class instance. */
function isRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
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

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

/** Per-source counts with every key present (missing → 0), or null. */
function readSourceCounts(value: unknown): Record<SourceKey, number> | null {
  if (!isRecord(value)) return null;
  for (const key of Object.keys(value)) {
    if (!isSourceKey(key) || !isCount(value[key])) return null;
  }
  const counts = {} as Record<SourceKey, number>;
  for (const key of SOURCE_KEYS) {
    const count = hasOwn(value, key) ? value[key] : 0;
    counts[key] = isCount(count) ? count : 0;
  }
  return counts;
}

const SUMMARY_KEYS = ["visits", "registrations", "people", "marker"];

function readSummary(body: unknown): ReportCounts | null {
  if (!isRecord(body) || !hasExactKeys(body, SUMMARY_KEYS)) return null;
  const visits = readSourceCounts(body.visits);
  const registrations = readSourceCounts(body.registrations);
  const people = body.people;
  const marker = body.marker;
  if (
    visits === null ||
    registrations === null ||
    !isCount(people) ||
    typeof marker !== "string" ||
    !MARKER_PATTERN.test(marker)
  ) {
    return null;
  }
  return { visits, registrations, people, marker };
}

function readReset(
  body: unknown,
): Exclude<ResetResult, { kind: "failed" }> | null {
  if (!isRecord(body)) return null;
  if (body.result === "stale" && hasExactKeys(body, ["result"])) {
    return { kind: "stale" };
  }
  const visits = body.visits;
  const people = body.people;
  if (
    body.result === "reset" &&
    hasExactKeys(body, ["result", "visits", "people"]) &&
    isCount(visits) &&
    isCount(people)
  ) {
    return { kind: "reset", visits, people };
  }
  return null;
}

/** A void function's answer: no body, or JSON null. */
function finishWrite(step: string, reply: Reply): "stored" | "failed" {
  if (reply.kind === "failed") return writeFailed(step, reply.reason);
  if (reply.body === undefined || reply.body === null) return "stored";
  return writeFailed(step, "unexpected response");
}

function writeFailed(step: string, reason: string): "failed" {
  logFailure(step, reason);
  return "failed";
}

function failed(step: string, reason: string): { kind: "failed" } {
  logFailure(step, reason);
  return { kind: "failed" };
}

function isCampaignId(value: unknown): value is string {
  return typeof value === "string" && CAMPAIGN_PATTERN.test(value);
}

// ── The four calls ──────────────────────────────────────────────────────

/** One counted visit for the campaign, under its source key. */
export async function addVisit(
  deps: StoreDeps,
  campaignId: string,
  source: SourceKey,
): Promise<"stored" | "failed"> {
  const step = "add visit";
  try {
    if (!isCampaignId(campaignId) || !isSourceKey(source)) {
      return writeFailed(step, "invalid input");
    }
    const reply = await callRpc(
      deps,
      "webinar_report_add_visit",
      { p_campaign: campaignId, p_source: source },
      WRITE_TIMEOUT_MS,
    );
    return finishWrite(step, reply);
  } catch {
    return writeFailed(step, "unexpected error");
  }
}

/**
 * One accepted seat sign-up: the first one for this person in this campaign
 * keeps its source for good; a repeat changes nothing (the SQL decides).
 */
export async function addSignup(
  deps: StoreDeps,
  campaignId: string,
  personCode: string,
  source: SourceKey,
): Promise<"stored" | "failed"> {
  const step = "add sign-up";
  try {
    if (
      !isCampaignId(campaignId) ||
      typeof personCode !== "string" ||
      !PERSON_CODE_PATTERN.test(personCode) ||
      !isSourceKey(source)
    ) {
      return writeFailed(step, "invalid input");
    }
    const reply = await callRpc(
      deps,
      "webinar_report_add_signup",
      {
        p_campaign: campaignId,
        p_person_code: personCode,
        p_source: source,
        p_registered: true,
      },
      WRITE_TIMEOUT_MS,
    );
    return finishWrite(step, reply);
  } catch {
    return writeFailed(step, "unexpected error");
  }
}

/** The campaign's counts per source and its period marker. */
export async function readCounts(
  deps: StoreDeps,
  campaignId: string,
): Promise<CountsResult> {
  const step = "read counts";
  try {
    if (!isCampaignId(campaignId)) return failed(step, "invalid input");
    const reply = await callRpc(
      deps,
      "webinar_report_summary",
      { p_campaign: campaignId },
      READ_TIMEOUT_MS,
    );
    if (reply.kind === "failed") return failed(step, reply.reason);
    const counts = readSummary(reply.body);
    if (counts === null) return failed(step, "unexpected response");
    return { kind: "ok", counts };
  } catch {
    return failed(step, "unexpected error");
  }
}

/**
 * Clears the campaign's visits and people, only while its marker still
 * equals the one the operator saw ("stale" otherwise, nothing deleted).
 */
export async function resetPeriod(
  deps: StoreDeps,
  campaignId: string,
  marker: string,
): Promise<ResetResult> {
  const step = "reset";
  try {
    if (
      !isCampaignId(campaignId) ||
      typeof marker !== "string" ||
      !MARKER_PATTERN.test(marker)
    ) {
      return failed(step, "invalid input");
    }
    const reply = await callRpc(
      deps,
      "webinar_report_reset",
      { p_campaign: campaignId, p_marker: marker },
      READ_TIMEOUT_MS,
    );
    if (reply.kind === "failed") return failed(step, reply.reason);
    const result = readReset(reply.body);
    if (result === null) return failed(step, "unexpected response");
    return result;
  } catch {
    return failed(step, "unexpected error");
  }
}
