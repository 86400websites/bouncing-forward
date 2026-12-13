import {
  brotliCompressSync,
  brotliDecompressSync,
  constants as zlib,
} from "node:zlib";
import { eventIdOf, validateDraft, type ManagerDraft } from "./manager-model";
import type { OwnEmails } from "./own-emails";
import { isStoreSettings, type StoreSettings } from "./report-settings";

/**
 * W3 Webinar Manager — the only code that reads or writes the manager's
 * tables (supabase/sql/004_webinar_manager.up.sql), through eight PostgREST
 * RPC functions, with plain fetch (the injected one, never the global) and
 * the service-role key from SUPABASE_SECRET_KEY:
 *
 *   readLive       webinar_manager_live          {}                       2 s
 *   readEvent      webinar_manager_get           {p_event_id}             5 s
 *   listEvents     webinar_manager_list          {}                       5 s
 *   createEvent    webinar_manager_create        {p_event_id, p_draft}    5 s
 *   saveDraft      webinar_manager_save          {p_event_id, p_draft,
 *                                                 p_revision}            5 s
 *   publishEvent   webinar_manager_publish       {p_event_id, p_revision} 5 s
 *   markPrepared   webinar_manager_mark_prepared {p_event_id,
 *                                                 p_revision}            5 s
 *   switchOff      webinar_manager_switch_off    {}                       5 s
 *
 * readLive serves every public webinar page and route (event-source.ts
 * caches it), so its deadline is short: it keeps the slowest sign-up inside
 * its route's 30 s. The transport is report-store.ts's: POST
 * <origin>/rest/v1/rpc/<function> with `apikey: <key>`,
 * `Authorization: Bearer <key>`, JSON in and out, `redirect: "error"` (the
 * key never follows a redirect), `cache: "no-store"`, and one deadline for
 * the whole exchange, body included (`timeoutMs` overrides the default, up
 * to 30 s).
 *
 * The inputs are checked before any request: the store settings, the event
 * id (`webinar-YYYY-MM-DD`), the revision (a whole number from 1), and
 * every draft, which must pass validateDraft and name the same event (its
 * date is the id's). The validated draft is what is sent. Every answer is
 * checked strictly, and every stored draft again with validateDraft: one
 * that fails, or that names another event, makes the read a failure, so an
 * invalid draft is never served. Any non-2xx answer, timeout, network
 * error, oversized (over 256 KB), non-UTF-8 or unexpected body is a
 * failure too — never a guessed value.
 *
 * The owner's own emails (ManagerDraft.emails, W4) are the one part stored in
 * another form: compressed into one text value (packEmails), because seven
 * whole emails would not fit the column's 64 KB limit as they are. They are
 * unpacked again on a read. readLive leaves them out: the public pages never
 * use them, so nothing about them can take the live webinar down.
 *
 * Never throws. Logs `[manager] <step> failed: <HTTP status or reason>`
 * only — never a value, a body, a header, a key, a link or a word.
 *
 * Server-side only: the store settings hold the service-role key. Never
 * import this module from a client component.
 */

export type ManagerStoreDeps = {
  store: StoreSettings;
  fetch: typeof fetch;
  timeoutMs?: number;
};

/** The live webinar: the current event's published copy. */
export type LiveEvent = {
  eventId: string;
  /** Without the owner's own emails (readEvent has them). */
  published: ManagerDraft;
  /** ISO 8601 (UTC). */
  publishedAt: string;
};

export type ManagerEventRow = {
  eventId: string;
  draft: ManagerDraft;
  published: ManagerDraft | null;
  /** The draft's revision: a save or a publish must name it. */
  revision: number;
  /** ISO 8601 (UTC); set once Mailchimp was prepared. */
  preparedAt: string | null;
  /** ISO 8601 (UTC); the last publish. */
  publishedAt: string | null;
};

export type ManagerEventSummary = {
  eventId: string;
  hasPublished: boolean;
  preparedAt: string | null;
  publishedAt: string | null;
  updatedAt: string;
  /** The live webinar (at most one). */
  current: boolean;
};

export type LiveResult =
  { kind: "ok"; live: LiveEvent | null } | { kind: "failed" };

export type EventResult =
  { kind: "ok"; row: ManagerEventRow | null } | { kind: "failed" };

export type ListResult =
  { kind: "ok"; events: ManagerEventSummary[] } | { kind: "failed" };

export type SaveResult =
  | { kind: "saved"; revision: number }
  | { kind: "stale" }
  /** Mailchimp was prepared and the draft's start time differs: refused. */
  | { kind: "locked" }
  | { kind: "missing" }
  | { kind: "failed" };

/** The same rule as the events table's id constraint. */
export const MANAGER_EVENT_ID_PATTERN = /^webinar-[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
/** At most this many webinars are listed (newest first). */
export const MAX_LISTED_EVENTS = 50;

const LIVE_TIMEOUT_MS = 2000;
const DEFAULT_TIMEOUT_MS = 5000;
const MAX_TIMEOUT_MS = 30_000;
/** Two drafts of at most 64 KB each (the tables' limit), with room. */
const MAX_RESPONSE_BYTES = 262_144;
/** The form of the packed emails: Brotli, then Base64. */
const PACKED_PREFIX = "br1:";
/**
 * The packed emails' longest form, in characters (each one byte). The rest of
 * a draft at its own limits fits beside it in the column's 65,535 bytes. Seven
 * emails of 15 KB each pack into about 6,000.
 */
const MAX_PACKED_LENGTH = 44_000;
/** More than seven emails at their size limit; a longer answer is refused. */
const MAX_UNPACKED_BYTES = 2_000_000;

type RpcName =
  | "webinar_manager_live"
  | "webinar_manager_get"
  | "webinar_manager_list"
  | "webinar_manager_create"
  | "webinar_manager_save"
  | "webinar_manager_publish"
  | "webinar_manager_mark_prepared"
  | "webinar_manager_switch_off";

/** An answer's parsed JSON body; `undefined` when the body was empty. */
type Reply =
  | { readonly kind: "ok"; readonly body: unknown }
  | { readonly kind: "failed"; readonly reason: string };

// ── Transport (as report-store.ts) ──────────────────────────────────────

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
  deps: ManagerStoreDeps,
  fn: RpcName,
  args: Readonly<Record<string, unknown>>,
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
  args: Readonly<Record<string, unknown>>,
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
  console.error(`[manager] ${step} failed: ${reason}`);
}

function failed(step: string, reason: string): { kind: "failed" } {
  logFailure(step, reason);
  return { kind: "failed" };
}

function failedWord(step: string, reason: string): "failed" {
  logFailure(step, reason);
  return "failed";
}

// ── The owner's own emails ──────────────────────────────────────────────

function packEmails(emails: OwnEmails): string {
  const packed = brotliCompressSync(
    Buffer.from(JSON.stringify(emails), "utf8"),
    {
      params: {
        [zlib.BROTLI_PARAM_MODE]: zlib.BROTLI_MODE_TEXT,
        [zlib.BROTLI_PARAM_QUALITY]: 9,
      },
    },
  );
  return `${PACKED_PREFIX}${packed.toString("base64")}`;
}

/**
 * The emails as they were packed, or null when the value is anything else:
 * validateDraft then refuses the draft, so nothing is ever lost unnoticed.
 */
function unpackEmails(value: unknown): unknown {
  if (typeof value !== "string" || !value.startsWith(PACKED_PREFIX)) {
    return null;
  }
  try {
    const bytes = brotliDecompressSync(
      Buffer.from(value.slice(PACKED_PREFIX.length), "base64"),
      { maxOutputLength: MAX_UNPACKED_BYTES },
    );
    return JSON.parse(bytes.toString("utf8")) as unknown;
  } catch {
    return null;
  }
}

/** Whether a draft's own emails fit the column once they are packed. */
export function ownEmailsFit(emails: OwnEmails | undefined): boolean {
  return emails === undefined || packEmails(emails).length <= MAX_PACKED_LENGTH;
}

/** A validated draft as the column holds it: its own emails packed. */
function storedForm(draft: ManagerDraft): Readonly<Record<string, unknown>> {
  const { emails, ...rest } = draft;
  return emails === undefined ? rest : { ...rest, emails: packEmails(emails) };
}

// ── Inputs ──────────────────────────────────────────────────────────────

function isEventId(value: unknown): value is string {
  return typeof value === "string" && MANAGER_EVENT_ID_PATTERN.test(value);
}

function isRevision(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1;
}

/**
 * A draft fit to store under `eventId`, in its stored form: valid, naming
 * that event, and with own emails that fit. The clock does not matter:
 * validateDraft's rules are time-independent.
 */
function draftFor(
  draft: unknown,
  eventId: string,
): Readonly<Record<string, unknown>> | null {
  const checked = validateDraft(draft, new Date());
  return checked.ok &&
    eventIdOf(checked.draft) === eventId &&
    ownEmailsFit(checked.draft.emails)
    ? storedForm(checked.draft)
    : null;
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

/**
 * A timestamptz as PostgREST writes it ("2026-12-02T06:15:30.123456+00:00";
 * also "Z", "+00" or "+0000"), as ISO 8601 in UTC; null for anything else.
 */
const TIMESTAMP =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,6}))?(Z|([+-])(\d{2})(?::?(\d{2}))?)$/;

function readTimestamp(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const match = TIMESTAMP.exec(value);
  if (!match) return null;
  const [, y, mo, d, h, mi, s, fraction, zone, sign, oh, om] = match;
  const year = Number(y);
  const month = Number(mo);
  const day = Number(d);
  const hour = Number(h);
  const minute = Number(mi);
  const second = Number(s);
  if (month < 1 || month > 12 || day < 1) return null;
  if (day > new Date(Date.UTC(year, month, 0)).getUTCDate()) return null;
  if (hour > 23 || minute > 59 || second > 59) return null;
  const millis =
    fraction === undefined ? 0 : Number(fraction.slice(0, 3).padEnd(3, "0"));
  let offsetMinutes = 0;
  if (zone !== "Z") {
    const offH = Number(oh);
    const offM = om === undefined ? 0 : Number(om);
    if (offM > 59 || offH * 60 + offM > 14 * 60) return null;
    offsetMinutes = (sign === "-" ? -1 : 1) * (offH * 60 + offM);
  }
  const utc =
    Date.UTC(year, month - 1, day, hour, minute, second, millis) -
    offsetMinutes * 60_000;
  return Number.isFinite(utc) && year >= 1000
    ? new Date(utc).toISOString()
    : null;
}

/** null stays null; anything else must be a timestamp (undefined if not). */
function readOptionalTimestamp(value: unknown): string | null | undefined {
  if (value === null) return null;
  return readTimestamp(value) ?? undefined;
}

type Parsed<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly reason: string };

const UNEXPECTED: Parsed<never> = { ok: false, reason: "unexpected response" };
const INVALID_DRAFT: Parsed<never> = {
  ok: false,
  reason: "invalid stored draft",
};

/**
 * A stored draft, re-validated, that must name `eventId`. Its own emails are
 * unpacked, or left out unread where they are not needed (`emails` false).
 */
function storedDraft(
  value: unknown,
  eventId: string,
  emails = true,
): Parsed<ManagerDraft> {
  let draft = value;
  if (isRecord(value) && hasOwn(value, "emails")) {
    const { emails: packed, ...rest } = value;
    draft = emails ? { ...rest, emails: unpackEmails(packed) } : rest;
  }
  const checked = validateDraft(draft, new Date());
  if (!checked.ok || eventIdOf(checked.draft) !== eventId) {
    return INVALID_DRAFT;
  }
  return { ok: true, value: checked.draft };
}

const LIVE_KEYS = ["event_id", "published", "published_at"];

function readLiveBody(body: unknown): Parsed<LiveEvent | null> {
  if (body === null) return { ok: true, value: null };
  if (!isRecord(body) || !hasExactKeys(body, LIVE_KEYS)) return UNEXPECTED;
  const eventId = body.event_id;
  const publishedAt = readTimestamp(body.published_at);
  if (!isEventId(eventId) || publishedAt === null) return UNEXPECTED;
  const published = storedDraft(body.published, eventId, false);
  if (!published.ok) return published;
  return {
    ok: true,
    value: { eventId, published: published.value, publishedAt },
  };
}

const ROW_KEYS = [
  "event_id",
  "draft",
  "published",
  "revision",
  "prepared_at",
  "published_at",
  "created_at",
  "updated_at",
];

function readRowBody(
  body: unknown,
  eventId: string,
): Parsed<ManagerEventRow | null> {
  if (body === null) return { ok: true, value: null };
  if (!isRecord(body) || !hasExactKeys(body, ROW_KEYS)) return UNEXPECTED;
  const revision = body.revision;
  const preparedAt = readOptionalTimestamp(body.prepared_at);
  const publishedAt = readOptionalTimestamp(body.published_at);
  if (
    body.event_id !== eventId ||
    !isRevision(revision) ||
    preparedAt === undefined ||
    publishedAt === undefined ||
    readTimestamp(body.created_at) === null ||
    readTimestamp(body.updated_at) === null ||
    (body.published === null) !== (publishedAt === null)
  ) {
    return UNEXPECTED;
  }
  const draft = storedDraft(body.draft, eventId);
  if (!draft.ok) return draft;
  let published: ManagerDraft | null = null;
  if (body.published !== null) {
    const checked = storedDraft(body.published, eventId);
    if (!checked.ok) return checked;
    published = checked.value;
  }
  return {
    ok: true,
    value: {
      eventId,
      draft: draft.value,
      published,
      revision,
      preparedAt,
      publishedAt,
    },
  };
}

const SUMMARY_KEYS = [
  "event_id",
  "has_published",
  "prepared_at",
  "published_at",
  "updated_at",
  "current",
];

function readListBody(body: unknown): Parsed<ManagerEventSummary[]> {
  if (!Array.isArray(body) || body.length > MAX_LISTED_EVENTS) {
    return UNEXPECTED;
  }
  const events: ManagerEventSummary[] = [];
  for (const item of body as unknown[]) {
    if (!isRecord(item) || !hasExactKeys(item, SUMMARY_KEYS)) return UNEXPECTED;
    const eventId = item.event_id;
    const hasPublished = item.has_published;
    const current = item.current;
    const preparedAt = readOptionalTimestamp(item.prepared_at);
    const publishedAt = readOptionalTimestamp(item.published_at);
    const updatedAt = readTimestamp(item.updated_at);
    if (
      !isEventId(eventId) ||
      typeof hasPublished !== "boolean" ||
      typeof current !== "boolean" ||
      preparedAt === undefined ||
      publishedAt === undefined ||
      updatedAt === null ||
      hasPublished !== (publishedAt !== null) ||
      events.some((seen) => seen.eventId === eventId)
    ) {
      return UNEXPECTED;
    }
    events.push({
      eventId,
      hasPublished,
      preparedAt,
      publishedAt,
      updatedAt,
      current,
    });
  }
  if (events.filter((event) => event.current).length > 1) return UNEXPECTED;
  return { ok: true, value: events };
}

/** A void function's answer: no body, or JSON null. */
function finishVoid(step: string, reply: Reply): "ok" | "failed" {
  if (reply.kind === "failed") return failedWord(step, reply.reason);
  if (reply.body === undefined || reply.body === null) return "ok";
  return failedWord(step, "unexpected response");
}

/** `{"result": <word>}` and nothing else, as one of `words`; else null. */
function resultWord<T extends string>(
  body: unknown,
  words: readonly T[],
): T | null {
  if (!isRecord(body) || !hasExactKeys(body, ["result"])) return null;
  const result = body.result;
  return typeof result === "string" &&
    (words as readonly string[]).includes(result)
    ? (result as T)
    : null;
}

// ── The calls ───────────────────────────────────────────────────────────

/**
 * The live webinar (the current event, once published), or null when the
 * webinar pages are switched off or the current event was never published.
 */
export async function readLive(deps: ManagerStoreDeps): Promise<LiveResult> {
  const step = "read live";
  try {
    const reply = await callRpc(
      deps,
      "webinar_manager_live",
      {},
      LIVE_TIMEOUT_MS,
    );
    if (reply.kind === "failed") return failed(step, reply.reason);
    const parsed = readLiveBody(reply.body);
    if (!parsed.ok) return failed(step, parsed.reason);
    return { kind: "ok", live: parsed.value };
  } catch {
    return failed(step, "unexpected error");
  }
}

/** One webinar's row (draft, published copy, revision, times), or null. */
export async function readEvent(
  deps: ManagerStoreDeps,
  eventId: string,
): Promise<EventResult> {
  const step = "read event";
  try {
    if (!isEventId(eventId)) return failed(step, "invalid input");
    const reply = await callRpc(
      deps,
      "webinar_manager_get",
      { p_event_id: eventId },
      DEFAULT_TIMEOUT_MS,
    );
    if (reply.kind === "failed") return failed(step, reply.reason);
    const parsed = readRowBody(reply.body, eventId);
    if (!parsed.ok) return failed(step, parsed.reason);
    return { kind: "ok", row: parsed.value };
  } catch {
    return failed(step, "unexpected error");
  }
}

/** The webinars, newest first (by date), at most MAX_LISTED_EVENTS. */
export async function listEvents(deps: ManagerStoreDeps): Promise<ListResult> {
  const step = "list events";
  try {
    const reply = await callRpc(
      deps,
      "webinar_manager_list",
      {},
      DEFAULT_TIMEOUT_MS,
    );
    if (reply.kind === "failed") return failed(step, reply.reason);
    const parsed = readListBody(reply.body);
    if (!parsed.ok) return failed(step, parsed.reason);
    return { kind: "ok", events: parsed.value };
  } catch {
    return failed(step, "unexpected error");
  }
}

/** A new webinar's first draft (revision 1); "exists" changes nothing. */
export async function createEvent(
  deps: ManagerStoreDeps,
  eventId: string,
  draft: ManagerDraft,
): Promise<"created" | "exists" | "failed"> {
  const step = "create event";
  try {
    const checked = isEventId(eventId) ? draftFor(draft, eventId) : null;
    if (checked === null) return failedWord(step, "invalid input");
    const reply = await callRpc(
      deps,
      "webinar_manager_create",
      { p_event_id: eventId, p_draft: checked },
      DEFAULT_TIMEOUT_MS,
    );
    if (reply.kind === "failed") return failedWord(step, reply.reason);
    const body = reply.body;
    if (
      isRecord(body) &&
      body.result === "created" &&
      hasExactKeys(body, ["result", "revision"]) &&
      body.revision === 1
    ) {
      return "created";
    }
    if (resultWord(body, ["exists"]) === "exists") return "exists";
    return failedWord(step, "unexpected response");
  } catch {
    return failedWord(step, "unexpected error");
  }
}

/**
 * Saves the draft only while the stored revision is still `revision` (the
 * one the owner's page showed): then "saved" with the next revision; else
 * "stale" (someone saved since) or "missing", and nothing changes.
 */
export async function saveDraft(
  deps: ManagerStoreDeps,
  eventId: string,
  draft: ManagerDraft,
  revision: number,
): Promise<SaveResult> {
  const step = "save draft";
  try {
    const checked = isEventId(eventId) ? draftFor(draft, eventId) : null;
    if (checked === null || !isRevision(revision)) {
      return failed(step, "invalid input");
    }
    const reply = await callRpc(
      deps,
      "webinar_manager_save",
      { p_event_id: eventId, p_draft: checked, p_revision: revision },
      DEFAULT_TIMEOUT_MS,
    );
    if (reply.kind === "failed") return failed(step, reply.reason);
    const body = reply.body;
    if (
      isRecord(body) &&
      body.result === "saved" &&
      hasExactKeys(body, ["result", "revision"]) &&
      body.revision === revision + 1
    ) {
      return { kind: "saved", revision: revision + 1 };
    }
    const word = resultWord(body, ["stale", "locked", "missing"]);
    if (word !== null) return { kind: word };
    return failed(step, "unexpected response");
  } catch {
    return failed(step, "unexpected error");
  }
}

/**
 * Publishes the draft at `revision` (copies it to the live copy) and makes
 * the webinar the current one; "stale" when the draft changed since, and
 * nothing changes. The site serves it within event-source.ts's 30 s.
 */
export async function publishEvent(
  deps: ManagerStoreDeps,
  eventId: string,
  revision: number,
): Promise<"published" | "stale" | "missing" | "failed"> {
  const step = "publish";
  try {
    if (!isEventId(eventId) || !isRevision(revision)) {
      return failedWord(step, "invalid input");
    }
    const reply = await callRpc(
      deps,
      "webinar_manager_publish",
      { p_event_id: eventId, p_revision: revision },
      DEFAULT_TIMEOUT_MS,
    );
    if (reply.kind === "failed") return failedWord(step, reply.reason);
    const word = resultWord(reply.body, ["published", "stale", "missing"]);
    return word ?? failedWord(step, "unexpected response");
  } catch {
    return failedWord(step, "unexpected error");
  }
}

/**
 * Records that Mailchimp is being prepared (once; the first time stays),
 * only while the draft is still at `revision` (the one the page read):
 * "stale" when it changed since, and nothing changes. From then on the
 * database refuses another start time (saveDraft answers "locked").
 */
export async function markPrepared(
  deps: ManagerStoreDeps,
  eventId: string,
  revision: number,
): Promise<"ok" | "stale" | "missing" | "failed"> {
  const step = "mark prepared";
  try {
    if (!isEventId(eventId) || !isRevision(revision)) {
      return failedWord(step, "invalid input");
    }
    const reply = await callRpc(
      deps,
      "webinar_manager_mark_prepared",
      { p_event_id: eventId, p_revision: revision },
      DEFAULT_TIMEOUT_MS,
    );
    if (reply.kind === "failed") return failedWord(step, reply.reason);
    const word = resultWord(reply.body, ["marked", "stale", "missing"]);
    if (word === "marked") return "ok";
    return word ?? failedWord(step, "unexpected response");
  } catch {
    return failedWord(step, "unexpected error");
  }
}

/** No current webinar: the webinar pages go dormant (404). */
export async function switchOff(
  deps: ManagerStoreDeps,
): Promise<"ok" | "failed"> {
  const step = "switch off";
  try {
    const reply = await callRpc(
      deps,
      "webinar_manager_switch_off",
      {},
      DEFAULT_TIMEOUT_MS,
    );
    return finishVoid(step, reply);
  } catch {
    return failedWord(step, "unexpected error");
  }
}
