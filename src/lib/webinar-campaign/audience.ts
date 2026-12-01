import { createHash } from "node:crypto";
import { SETTINGS } from "./campaign";
import type { Env } from "./config";

/**
 * W1 audience adapter (decision sheet A7–A9): puts one explicit event
 * sign-up into BF's Mailchimp audience with tags the server chose.
 *
 * Separate from src/lib/mailchimp.ts (shared by the newsletter and the
 * Stripe webhook, left unchanged): every call here has a timeout and the
 * whole sign-up has a time budget; the member is read before any write; and
 * the standing exclusion tag (`webinar`) is added only when this sign-up is
 * what puts the person on the list (new or restored), never to people who
 * were already subscribed.
 *
 * Retrying the whole function is safe: member writes are idempotent upserts
 * and tag writes only add. Logs name a step and an HTTP status or failure
 * kind only — never an address, a name, a request body or a provider body.
 *
 * Server-side only: never import this module from a client component.
 *
 * Mailchimp Marketing API references (read 1 Dec 2026):
 * - Get member info — GET /lists/{list_id}/members/{subscriber_hash}; the
 *   `tags` field lists at most 50 tags:
 *   https://mailchimp.com/developer/marketing/api/list-members/get-member-info/
 * - Add member — POST /lists/{list_id}/members; `tags` is a list of names:
 *   https://mailchimp.com/developer/marketing/api/list-members/add-member-to-list/
 * - Add or update member — PUT /lists/{list_id}/members/{subscriber_hash};
 *   subscriber_hash is the MD5 of the lower-case address; `status_if_new`
 *   applies only to a new address, `status` changes an existing one:
 *   https://mailchimp.com/developer/marketing/api/list-members/add-or-update-list-member/
 * - Add or remove member tags — POST …/members/{subscriber_hash}/tags with
 *   `{ tags: [{ name, status: "active" }] }`; answers 204 with no body:
 *   https://mailchimp.com/developer/marketing/api/list-member-tags/add-or-remove-member-tags/
 * - Errors — 400 "Invalid Resource" may carry an `errors` list, 404
 *   "Resource Not Found", 429 beyond 10 simultaneous requests per user:
 *   https://mailchimp.com/developer/marketing/docs/errors/
 * - Merge-field failure — 400 "Invalid Resource", detail "Your merge fields
 *   were invalid.", `errors: [{ field: "<MERGE TAG>", message }]`:
 *   https://mailchimp.com/developer/marketing/docs/merge-fields/
 *
 * UNVERIFIED against official documentation: the 400 titles "Member
 * Exists", "Member In Compliance State" and "Forgotten Email Not Subscribed"
 * are not in Mailchimp's error glossary; they come from public developer
 * reports. The per-address restriction text was observed on BF's own
 * audience on 11 Sep 2026 (docs/test-reports/2026-09-11-critical-fixes.md).
 */

// ── Settings ─────────────────────────────────────────────────────────────

export type MailchimpSettings = {
  apiKey: string;
  audienceId: string;
  server: string;
};

const SERVER_PATTERN = /^[a-z]{2,}[0-9]+$/;
const AUDIENCE_PATTERN = /^[A-Za-z0-9]+$/;

function usableSettings(settings: MailchimpSettings): boolean {
  return (
    settings.apiKey.length > 0 &&
    SERVER_PATTERN.test(settings.server) &&
    AUDIENCE_PATTERN.test(settings.audienceId)
  );
}

/**
 * Same derivation as src/lib/mailchimp.ts: the data centre is
 * MAILCHIMP_SERVER_PREFIX, else the API key's suffix after its last "-".
 * The shape checks keep a malformed setting out of the host name and the
 * path; a key with no "-" has no suffix here (mailchimp.ts would use the
 * whole key as the host). Null means not configured.
 */
export function readMailchimpSettings(env: Env): MailchimpSettings | null {
  const apiKey = env[SETTINGS.mailchimpApiKey] ?? "";
  const audienceId = env[SETTINGS.mailchimpAudienceId] ?? "";
  const dash = apiKey.lastIndexOf("-");
  const suffix = dash === -1 ? "" : apiKey.slice(dash + 1);
  const server = env[SETTINGS.mailchimpServerPrefix] || suffix;
  const settings = { apiKey, audienceId, server };
  return usableSettings(settings) ? settings : null;
}

/** Mailchimp's member id: MD5 of the trimmed, lower-case address. */
export function subscriberHash(email: string): string {
  return createHash("md5").update(email.toLowerCase().trim()).digest("hex");
}

// ── Public contract ──────────────────────────────────────────────────────

export type AudienceRequest = {
  /** Trimmed and as typed: Mailchimp keeps the display case. */
  email: string;
  firstName: string | null;
  lastName: string | null;
  country: string | null;
  /** Journey trigger chosen by the server: the session's seat tag. */
  eventTag: string;
  /** The standing broad-mail exclusion; never a journey trigger. */
  exclusionTag: string;
};

export type NotEmailableReason =
  "cleaned" | "pending" | "compliance" | "forgotten" | "not_subscribed";

export type AudienceOutcome =
  | {
      kind: "emailable";
      /** This sign-up created the contact. */
      created: boolean;
      /** This sign-up restored an unsubscribed, archived or transactional contact. */
      restored: boolean;
      /**
       * The contact carries the exclusion tag. For a contact that was already
       * subscribed this reflects the tags Mailchimp returned (at most 50).
       */
      excluded: boolean;
      /**
       * The contact already carried this event tag before this sign-up, so
       * the confirmation journey will not start again (contacts enter once):
       * the page must not promise a new email. Read from the tags Mailchimp
       * returned (at most 50).
       */
      alreadyTagged: boolean;
    }
  | { kind: "not_emailable"; reason: NotEmailableReason }
  | { kind: "invalid_email" }
  | { kind: "provider_limited" }
  | { kind: "upstream" };

export type AudienceDeps = {
  settings: MailchimpSettings;
  fetch: typeof fetch;
  /** Per call; capped by what is left of the budget. */
  timeoutMs?: number;
  /** For the whole sign-up; once spent, the outcome is "upstream". */
  budgetMs?: number;
  /** Milliseconds clock for the budget (default Date.now). */
  now?: () => number;
};

export const DEFAULT_TIMEOUT_MS = 4000;
export const DEFAULT_BUDGET_MS = 9000;

// ── Error classification ─────────────────────────────────────────────────

export type MemberWriteFailure =
  | "country_rejected"
  | "member_exists"
  | "provider_limited"
  | "forgotten"
  | "compliance"
  | "invalid_email"
  | "upstream";

/** Observed on BF's audience, 11 Sep 2026 (HTTP 400, "Invalid Resource"). */
const SIGNUP_RESTRICTION = "has signed up to a lot of lists very recently";
const BAD_ADDRESS = /looks fake|invalid email|valid email/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Classifies a failed member write (POST /members or PUT /members/{hash})
 * from its HTTP status and parsed JSON body. Only a 400 is ever more than
 * "upstream"; 429, 5xx and anything unexpected are "upstream" (retry is
 * safe). "country_rejected" means: repeat the call once without COUNTRY.
 */
export function classifyMemberWriteFailure(
  status: number,
  body: unknown,
  countrySent: boolean,
): MemberWriteFailure {
  if (status !== 400 || !isRecord(body)) return "upstream";
  const title = typeof body.title === "string" ? body.title : "";
  const detail = typeof body.detail === "string" ? body.detail : "";
  const fields = Array.isArray(body.errors)
    ? body.errors.flatMap((item) =>
        isRecord(item) && typeof item.field === "string" ? [item.field] : [],
      )
    : [];
  const mergeFieldProblem =
    fields.some((field) => field.toUpperCase().includes("COUNTRY")) ||
    /merge field/i.test(detail);

  if (detail.includes(SIGNUP_RESTRICTION)) return "provider_limited";
  if (countrySent && mergeFieldProblem) return "country_rejected";
  if (title === "Forgotten Email Not Subscribed") return "forgotten";
  // The detail check also catches the compliance text reported under
  // another title ("Member Exists"), which would otherwise send us round
  // the read-again path to the same refusal.
  if (
    title === "Member In Compliance State" ||
    /compliance state/i.test(detail)
  ) {
    return "compliance";
  }
  if (title === "Member Exists") return "member_exists";
  if (
    title === "Invalid Resource" &&
    !mergeFieldProblem &&
    BAD_ADDRESS.test(detail)
  ) {
    return "invalid_email";
  }
  return "upstream";
}

// ── Transport ────────────────────────────────────────────────────────────

type Method = "GET" | "POST" | "PUT";

type Sent =
  | { readonly kind: "response"; readonly response: Response }
  | {
      readonly kind: "failed";
      readonly why: "budget" | "timeout" | "network";
    };

type Send = (method: Method, path: string, body?: unknown) => Promise<Sent>;

function positiveOr(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : fallback;
}

function isTimeoutError(error: unknown): boolean {
  return isRecord(error) && error.name === "TimeoutError";
}

function createSender(deps: AudienceDeps): Send {
  const { settings } = deps;
  const doFetch = deps.fetch;
  const clock = deps.now ?? Date.now;
  const timeoutMs = positiveOr(deps.timeoutMs, DEFAULT_TIMEOUT_MS);
  const budgetMs = positiveOr(deps.budgetMs, DEFAULT_BUDGET_MS);
  const startedAt = clock();
  const base = `https://${settings.server}.api.mailchimp.com/3.0/lists/${settings.audienceId}`;
  const authorization = `Basic ${Buffer.from(`anystring:${settings.apiKey}`).toString("base64")}`;

  return async (method, path, body) => {
    const left = budgetMs - (clock() - startedAt);
    if (!(left > 0)) return { kind: "failed", why: "budget" };
    const timeout = Math.max(1, Math.floor(Math.min(timeoutMs, left)));
    try {
      const response = await doFetch(`${base}${path}`, {
        method,
        headers:
          body === undefined
            ? { Authorization: authorization }
            : {
                Authorization: authorization,
                "Content-Type": "application/json",
              },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        cache: "no-store",
        signal: AbortSignal.timeout(timeout),
      });
      return { kind: "response", response };
    } catch (error) {
      return {
        kind: "failed",
        why: isTimeoutError(error) ? "timeout" : "network",
      };
    }
  };
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

/** Releases an unread body so the connection can be reused. */
function discard(response: Response): void {
  void response.body?.cancel().catch(() => undefined);
}

function note(step: string, what: string | number): void {
  console.warn("[conversation] mailchimp:", step, String(what));
}

// ── The sign-up ──────────────────────────────────────────────────────────

type Signup = {
  readonly request: AudienceRequest;
  /** Trimmed display-case address, sent as `email_address`. */
  readonly email: string;
  /** `/members/{subscriber hash}` */
  readonly member: string;
  readonly send: Send;
  /** Turned off once the audience refuses COUNTRY during this sign-up. */
  sendCountry: boolean;
};

type ExistingMember = {
  readonly status: string;
  readonly tags: readonly string[];
};

type Lookup =
  | { readonly kind: "missing" }
  | ({ readonly kind: "found" } & ExistingMember)
  | { readonly kind: "failed" };

type WriteFailure = Exclude<MemberWriteFailure, "country_rejected">;

type MemberWrite =
  | { readonly ok: true; readonly response: Response }
  | { readonly ok: false; readonly failure: WriteFailure };

type TagWrite =
  | { readonly ok: true }
  | { readonly ok: false; readonly status: number | null };

function mergeFields(
  request: AudienceRequest,
  withCountry: boolean,
): Record<string, string> {
  return {
    ...(request.firstName ? { FNAME: request.firstName } : {}),
    ...(request.lastName ? { LNAME: request.lastName } : {}),
    ...(withCountry && request.country ? { COUNTRY: request.country } : {}),
  };
}

function failureOutcome(failure: WriteFailure): AudienceOutcome {
  switch (failure) {
    case "provider_limited":
      return { kind: "provider_limited" };
    case "invalid_email":
      return { kind: "invalid_email" };
    case "forgotten":
      return { kind: "not_emailable", reason: "forgotten" };
    case "compliance":
      return { kind: "not_emailable", reason: "compliance" };
    default:
      // "upstream", and "member_exists" anywhere but the create call.
      return { kind: "upstream" };
  }
}

async function readMember(signup: Signup): Promise<Lookup> {
  const sent = await signup.send("GET", `${signup.member}?fields=status,tags`);
  if (sent.kind === "failed") {
    note("read", sent.why);
    return { kind: "failed" };
  }
  const { response } = sent;
  if (response.status === 404) {
    discard(response);
    return { kind: "missing" };
  }
  if (!response.ok) {
    discard(response);
    note("read", response.status);
    return { kind: "failed" };
  }
  const body = await readJson(response);
  if (!isRecord(body) || typeof body.status !== "string") {
    note("read", "unreadable member");
    return { kind: "failed" };
  }
  const tags = Array.isArray(body.tags)
    ? body.tags.flatMap((tag) =>
        isRecord(tag) && typeof tag.name === "string" ? [tag.name] : [],
      )
    : [];
  return { kind: "found", status: body.status, tags };
}

/**
 * One member write. When COUNTRY was sent and the 400 names a merge-field
 * problem, the same call is repeated once without COUNTRY (later writes in
 * this sign-up then leave it out too).
 */
async function writeMember(
  signup: Signup,
  step: string,
  method: "POST" | "PUT",
  path: string,
  body: (fields: Record<string, string>) => Record<string, unknown>,
): Promise<MemberWrite> {
  const countrySent = signup.sendCountry && Boolean(signup.request.country);
  const sent = await signup.send(
    method,
    path,
    body(mergeFields(signup.request, countrySent)),
  );
  if (sent.kind === "failed") {
    note(step, sent.why);
    return { ok: false, failure: "upstream" };
  }
  const { response } = sent;
  if (response.ok) return { ok: true, response };
  const failure = classifyMemberWriteFailure(
    response.status,
    await readJson(response),
    countrySent,
  );
  if (failure === "country_rejected") {
    signup.sendCountry = false;
    note(step, "retrying without COUNTRY");
    return writeMember(signup, step, method, path, body);
  }
  note(step, `${response.status} ${failure}`);
  return { ok: false, failure };
}

async function addTags(
  signup: Signup,
  step: string,
  names: readonly string[],
): Promise<TagWrite> {
  const sent = await signup.send("POST", `${signup.member}/tags`, {
    tags: names.map((name) => ({ name, status: "active" })),
  });
  if (sent.kind === "failed") {
    note(step, sent.why);
    return { ok: false, status: null };
  }
  discard(sent.response);
  if (sent.response.ok) return { ok: true };
  note(step, sent.response.status);
  return { ok: false, status: sent.response.status };
}

/**
 * New contact: created subscribed WITH the exclusion tag in the same call
 * (so it can never be subscribed without it), then the journey trigger is
 * added through the tags endpoint — the path BF's live journeys are proven
 * to start from (src/lib/mailchimp.ts). If that second call fails, the
 * answer is "upstream" and a retry finds the person subscribed and already
 * excluded, and adds the trigger.
 */
async function createMember(
  signup: Signup,
): Promise<AudienceOutcome | "exists"> {
  const { request } = signup;
  const write = await writeMember(
    signup,
    "create",
    "POST",
    "/members",
    (fields) => ({
      email_address: signup.email,
      status: "subscribed",
      merge_fields: fields,
      tags: [request.exclusionTag],
    }),
  );
  if (!write.ok) {
    return write.failure === "member_exists"
      ? "exists"
      : failureOutcome(write.failure);
  }
  discard(write.response);
  const tagged = await addTags(signup, "tag", [request.eventTag]);
  if (!tagged.ok) return { kind: "upstream" };
  return {
    kind: "emailable",
    created: true,
    restored: false,
    excluded: true,
    alreadyTagged: false,
  };
}

/**
 * Already subscribed: refresh the details without touching the status, then
 * add the event tag only. This sign-up did not put the person on the list,
 * so the exclusion tag is not added (A9).
 */
async function refreshSubscribed(
  signup: Signup,
  existingTags: readonly string[],
): Promise<AudienceOutcome> {
  const write = await writeMember(
    signup,
    "update",
    "PUT",
    signup.member,
    (fields) => ({
      email_address: signup.email,
      status_if_new: "subscribed",
      merge_fields: fields,
    }),
  );
  if (!write.ok) return failureOutcome(write.failure);
  discard(write.response);
  const tagged = await addTags(signup, "tag", [signup.request.eventTag]);
  if (!tagged.ok) return { kind: "upstream" };
  return {
    kind: "emailable",
    created: false,
    restored: false,
    excluded: existingTags.includes(signup.request.exclusionTag),
    alreadyTagged: existingTags.includes(signup.request.eventTag),
  };
}

/** Best effort: takes back an exclusion tag this sign-up added (step name only is logged). */
async function removeExclusion(signup: Signup): Promise<void> {
  const sent = await signup.send("POST", `${signup.member}/tags`, {
    tags: [{ name: signup.request.exclusionTag, status: "inactive" }],
  });
  if (sent.kind === "failed") {
    note("un-mark", sent.why);
    return;
  }
  discard(sent.response);
  if (!sent.response.ok) note("un-mark", sent.response.status);
}

/** Best effort: puts a contact this sign-up re-subscribed back to unsubscribed. */
async function undoRestore(signup: Signup): Promise<void> {
  const sent = await signup.send("PUT", signup.member, {
    email_address: signup.email,
    status_if_new: "unsubscribed",
    status: "unsubscribed",
  });
  if (sent.kind === "failed") {
    note("undo-restore", sent.why);
    return;
  }
  discard(sent.response);
  if (!sent.response.ok) note("undo-restore", sent.response.status);
}

/**
 * Unsubscribed, archived or transactional: an explicit sign-up restores the
 * subscription (A8). The rule throughout: the person is never subscribed
 * without the exclusion tag, so a retry after any partial failure — which
 * finds them subscribed and takes the "already subscribed" path — still
 * leaves them excluded from broad mail.
 */
async function restore(
  signup: Signup,
  member: ExistingMember,
): Promise<AudienceOutcome> {
  const { eventTag, exclusionTag } = signup.request;
  const archived = member.status === "archived";
  const hadExclusion = member.tags.includes(exclusionTag);

  // (a) Exclusion first. It never triggers a journey. An archived contact
  // may refuse tags (4xx); that alone does not stop the restore — step (c)
  // then adds it before anything else. A 429 is throttling, not that refusal.
  const marked = await addTags(signup, "pre-mark", [exclusionTag]);
  if (!marked.ok) {
    const tolerated =
      archived &&
      marked.status !== null &&
      marked.status >= 400 &&
      marked.status < 500 &&
      marked.status !== 429;
    if (!tolerated) return { kind: "upstream" };
  }
  const addedExclusion = marked.ok && !hadExclusion;

  // A definite refusal means this sign-up did not put the person on the
  // list, so an exclusion it added is taken back (A9). "upstream" keeps it:
  // the retry contract needs it.
  const refused = async (
    outcome: AudienceOutcome,
  ): Promise<AudienceOutcome> => {
    if (addedExclusion && outcome.kind !== "upstream") {
      await removeExclusion(signup);
    }
    return outcome;
  };

  // (b) Restore. Only Mailchimp's own answer proves it worked.
  const write = await writeMember(
    signup,
    "restore",
    "PUT",
    signup.member,
    (fields) => ({
      email_address: signup.email,
      status_if_new: "subscribed",
      status: "subscribed",
      merge_fields: fields,
    }),
  );
  if (!write.ok) return refused(failureOutcome(write.failure));
  const restored = await readJson(write.response);
  if (!isRecord(restored) || typeof restored.status !== "string") {
    note("restore", "unreadable member");
    return { kind: "upstream" };
  }
  if (restored.status !== "subscribed") {
    note("restore", "still not subscribed");
    return refused({ kind: "not_emailable", reason: "not_subscribed" });
  }

  // (c) If (a) was refused, the exclusion now, on its own and before the
  // trigger. Should that fail, the contact goes back to unsubscribed, so
  // nobody is left subscribed without it.
  if (!marked.ok) {
    const excluded = await addTags(signup, "mark", [exclusionTag]);
    if (!excluded.ok) {
      await undoRestore(signup);
      return { kind: "upstream" };
    }
  }

  // (d) The trigger.
  const tagged = await addTags(signup, "tag", [eventTag]);
  if (!tagged.ok) return { kind: "upstream" };
  return {
    kind: "emailable",
    created: false,
    restored: true,
    excluded: true,
    alreadyTagged: member.tags.includes(eventTag),
  };
}

function continueExisting(
  signup: Signup,
  member: ExistingMember,
): Promise<AudienceOutcome> | AudienceOutcome {
  switch (member.status) {
    case "subscribed":
      return refreshSubscribed(signup, member.tags);
    case "unsubscribed":
    case "archived":
    case "transactional":
      return restore(signup, member);
    case "cleaned":
      return { kind: "not_emailable", reason: "cleaned" };
    case "pending":
      return { kind: "not_emailable", reason: "pending" };
    default:
      note("read", "unknown member status");
      return { kind: "upstream" };
  }
}

/**
 * Adds or updates one person for one event sign-up. Reads the member first:
 * - not found → create subscribed with the exclusion tag, then add the
 *   event tag (a "Member Exists" race reads once more and continues as
 *   existing);
 * - subscribed → refresh details, add the event tag;
 * - unsubscribed, archived, transactional → restore (A8): exclusion,
 *   subscribe, event tag;
 * - cleaned, pending → not emailable, no writes.
 */
export async function upsertEventContact(
  request: AudienceRequest,
  deps: AudienceDeps,
): Promise<AudienceOutcome> {
  if (!usableSettings(deps.settings)) return { kind: "upstream" };
  const email = request.email.trim();
  const signup: Signup = {
    request,
    email,
    member: `/members/${subscriberHash(email)}`,
    send: createSender(deps),
    sendCountry: true,
  };

  const found = await readMember(signup);
  if (found.kind === "failed") return { kind: "upstream" };
  if (found.kind === "found") return continueExisting(signup, found);

  const created = await createMember(signup);
  if (created !== "exists") return created;
  const again = await readMember(signup);
  return again.kind === "found"
    ? continueExisting(signup, again)
    : { kind: "upstream" };
}
