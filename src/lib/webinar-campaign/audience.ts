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
 * what puts the person on the list (new or restored). A contact the read
 * found subscribed without it never gets it; one the read found with it
 * gets it again in the seat tag's call, so `webinar` taken off by hand
 * between the read and that call comes back (less mail, never more).
 *
 * A contact found by the read is only ever updated, never created: if it is
 * gone by the time the update lands, Mailchimp answers 404, nothing more is
 * written and the answer is "upstream"; the retry finds nobody and creates
 * the contact with the exclusion in the same call (Codex W1 round 4).
 *
 * A contact archived at the read is never restored by a sign-up: Mailchimp
 * does not promise that the exclusion tag survives an unarchive, so nothing
 * is written and the answer is the honest "can't email" one, which still
 * gives the visitor the joining link (leaveArchived).
 *
 * A sign-up never replaces details a contact already has: an existing
 * contact gets only the name and country fields it has empty, so a form
 * filled in with someone else's address cannot rename them.
 *
 * Compensating calls — the ones that keep a restored contact from being
 * left subscribed without the exclusion, or take back the exclusion from a
 * contact Mailchimp refused for compliance or deletion — each have their own
 * fixed timeout (COMPENSATION_TIMEOUT_MS) outside the sign-up's budget, so a
 * slow Mailchimp can never use up the time they need. At most three of them
 * run, after the sign-up's own calls: the slowest sign-up takes about
 * DEFAULT_BUDGET_MS + 3 × COMPENSATION_TIMEOUT_MS (9 s + 12 s = 21 s).
 *
 * Retrying the whole function is safe: member updates are idempotent, a
 * create never duplicates a contact, and tag writes only add. Logs name a
 * step and an HTTP status or failure kind only — never an address, a name,
 * a request body or a provider body.
 *
 * Server-side only: never import this module from a client component.
 *
 * Mailchimp Marketing API references (read 1 Dec 2026):
 * - Get member info — GET /lists/{list_id}/members/{subscriber_hash}; the
 *   `fields` parameter picks the fields returned; `merge_fields` is "a
 *   dictionary of merge fields where the keys are the merge tags"; the
 *   `tags` field lists at most 50 tags:
 *   https://mailchimp.com/developer/marketing/api/list-members/get-member-info/
 * - Add member — POST /lists/{list_id}/members; `tags` is a list of names:
 *   https://mailchimp.com/developer/marketing/api/list-members/add-member-to-list/
 * - Update list member — PATCH /lists/{list_id}/members/{subscriber_hash}
 *   (read 3 Dec 2026): "Update information for a specific list member";
 *   subscriber_hash is the MD5 of the lower-case address; it takes `status`
 *   and `merge_fields` and has no `status_if_new`, the create-only field of
 *   "Add or update" (PUT), which creates a missing address and is never
 *   used here:
 *   https://mailchimp.com/developer/marketing/api/list-members/update-list-member/
 * - Add or remove member tags — POST …/members/{subscriber_hash}/tags with
 *   `{ tags: [{ name, status: "active" }] }`; answers 204 with no body:
 *   https://mailchimp.com/developer/marketing/api/list-member-tags/add-or-remove-member-tags/
 * - Errors — 400 "Invalid Resource" may carry an `errors` list, 404
 *   "Resource Not Found" when no object exists with the ID in the path, 429
 *   beyond 10 simultaneous requests per user:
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
 * The PATCH page does not itself say that an address with no member
 * answers 404 rather than being created; that follows from the errors page.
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

/**
 * What one sign-up did. It never says whether the contact already carried
 * the event tag: the answer to the visitor must not reveal whether an
 * address had registered before.
 */
export type AudienceOutcome =
  | {
      kind: "emailable";
      /** This sign-up created the contact. */
      created: boolean;
      /**
       * This sign-up restored an unsubscribed or transactional contact (one
       * archived at the read is never restored: leaveArchived).
       */
      restored: boolean;
      /**
       * The contact carries the exclusion tag. For a contact that was already
       * subscribed this reflects the tags Mailchimp returned (at most 50).
       */
      excluded: boolean;
    }
  | { kind: "not_emailable"; reason: NotEmailableReason }
  | { kind: "invalid_email" }
  | { kind: "provider_limited" }
  | { kind: "upstream" };

export type AudienceDeps = {
  settings: MailchimpSettings;
  fetch: typeof fetch;
  /** Per sign-up call; capped by what is left of the budget. */
  timeoutMs?: number;
  /**
   * For the sign-up's own calls; once spent, the outcome is "upstream".
   * Compensating calls run outside it (COMPENSATION_TIMEOUT_MS each).
   */
  budgetMs?: number;
  /** Milliseconds clock for the budget (default Date.now). */
  now?: () => number;
};

export const DEFAULT_TIMEOUT_MS = 4000;
export const DEFAULT_BUDGET_MS = 9000;
/**
 * The fixed timeout of each compensating call, outside the budget: a fresh
 * read of the member, the exclusion after an uncertain restore, putting a
 * restored contact back to unsubscribed, or taking an exclusion back.
 */
export const COMPENSATION_TIMEOUT_MS = 4000;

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
/**
 * Mailchimp's wording for an address it will not take, including the
 * reported "The username/domain portion of the email address is invalid".
 */
const BAD_ADDRESS =
  /looks fake|invalid email|valid email|portion of the email address is invalid/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Classifies a failed member write (POST /members or PATCH /members/{hash})
 * from its HTTP status and parsed JSON body. Only a 400 is ever more than
 * "upstream"; 404 (the contact is gone), 429, 5xx and anything unexpected
 * are "upstream" (retry is safe). "country_rejected" means: repeat the call
 * once without COUNTRY.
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
    (BAD_ADDRESS.test(detail) || fields.includes("email_address"))
  ) {
    return "invalid_email";
  }
  return "upstream";
}

// ── Transport ────────────────────────────────────────────────────────────

type Method = "GET" | "POST" | "PATCH";

type Sent =
  | { readonly kind: "response"; readonly response: Response }
  | {
      readonly kind: "failed";
      readonly why: "budget" | "timeout" | "network";
    };

type Send = (method: Method, path: string, body?: unknown) => Promise<Sent>;

type Senders = {
  /** The sign-up's own calls: each capped by what is left of the budget. */
  readonly send: Send;
  /** Compensating calls: a fixed timeout each, outside the budget. */
  readonly compensate: Send;
};

function positiveOr(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : fallback;
}

function isTimeoutError(error: unknown): boolean {
  return isRecord(error) && error.name === "TimeoutError";
}

function createSenders(deps: AudienceDeps): Senders {
  const { settings } = deps;
  const doFetch = deps.fetch;
  const clock = deps.now ?? Date.now;
  const timeoutMs = positiveOr(deps.timeoutMs, DEFAULT_TIMEOUT_MS);
  const budgetMs = positiveOr(deps.budgetMs, DEFAULT_BUDGET_MS);
  const startedAt = clock();
  const base = `https://${settings.server}.api.mailchimp.com/3.0/lists/${settings.audienceId}`;
  const authorization = `Basic ${Buffer.from(`anystring:${settings.apiKey}`).toString("base64")}`;

  const call = async (
    method: Method,
    path: string,
    body: unknown,
    timeout: number,
  ): Promise<Sent> => {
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

  return {
    send: async (method, path, body) => {
      const left = budgetMs - (clock() - startedAt);
      if (!(left > 0)) return { kind: "failed", why: "budget" };
      const timeout = Math.max(1, Math.floor(Math.min(timeoutMs, left)));
      return call(method, path, body, timeout);
    },
    compensate: (method, path, body) =>
      call(method, path, body, COMPENSATION_TIMEOUT_MS),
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

/**
 * Neither the exclusion nor the undo went through, so a restored contact
 * may be subscribed without the exclusion tag. An error for the operator to
 * act on; like every log here, it never names the contact.
 */
function reportUnprotected(): void {
  console.error(
    "[conversation] mailchimp: a restored contact may be subscribed without the exclusion tag (Mailchimp did not answer the compensating calls); check contacts restored in the last hour",
  );
}

// ── The sign-up ──────────────────────────────────────────────────────────

/** The merge fields a sign-up can fill. */
type MergeTag = "FNAME" | "LNAME" | "COUNTRY";

const MERGE_TAGS: readonly MergeTag[] = ["FNAME", "LNAME", "COUNTRY"];

type Signup = {
  readonly request: AudienceRequest;
  /** Trimmed display-case address, sent as `email_address`. */
  readonly email: string;
  /** `/members/{subscriber hash}` */
  readonly member: string;
  /** The sign-up's own calls, within the budget. */
  readonly send: Send;
  /** Compensating calls, each with its own timeout outside the budget. */
  readonly compensate: Send;
  /** Turned off once the audience refuses COUNTRY during this sign-up. */
  sendCountry: boolean;
};

type ExistingMember = {
  readonly status: string;
  readonly tags: readonly string[];
  /**
   * The merge fields the contact has empty: the only ones a sign-up may
   * fill. None when Mailchimp's answer did not show them.
   */
  readonly fillable: ReadonlySet<MergeTag>;
};

type Lookup =
  | { readonly kind: "missing" }
  | ({ readonly kind: "found" } & ExistingMember)
  | { readonly kind: "failed" };

type WriteFailure = Exclude<MemberWriteFailure, "country_rejected">;

type MemberWrite =
  | { readonly ok: true; readonly response: Response }
  | {
      readonly ok: false;
      readonly failure: WriteFailure;
      /**
       * Mailchimp may have applied the write after all: no answer (timeout
       * or network failure), 429 or 5xx. A call never sent (budget spent)
       * and every other refusal are certain.
       */
      readonly uncertain: boolean;
    };

type TagWrite =
  | { readonly ok: true }
  | { readonly ok: false; readonly status: number | null };

/**
 * The merge fields to send. A new contact (`fillable` null) gets every
 * detail typed; an existing contact only those it has empty, so a sign-up
 * never replaces a name or country a contact already has.
 */
function mergeFields(
  request: AudienceRequest,
  withCountry: boolean,
  fillable: ReadonlySet<MergeTag> | null,
): Record<string, string> {
  const typed: Readonly<Record<MergeTag, string | null>> = {
    FNAME: request.firstName,
    LNAME: request.lastName,
    COUNTRY: withCountry ? request.country : null,
  };
  const fields: Record<string, string> = {};
  for (const tag of MERGE_TAGS) {
    const value = typed[tag];
    if (value && (fillable === null || fillable.has(tag))) fields[tag] = value;
  }
  return fields;
}

/** No value yet: absent, null or only whitespace. */
function isBlank(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    (typeof value === "string" && value.trim() === "")
  );
}

/**
 * The merge fields a contact has empty, from the merge_fields Mailchimp
 * returned. A field the audience does not have is absent there and counts
 * as empty (there is nothing to replace). No readable merge_fields → none:
 * a value we cannot see is never overwritten.
 */
function fillableFields(value: unknown): ReadonlySet<MergeTag> {
  if (!isRecord(value)) return new Set();
  return new Set(MERGE_TAGS.filter((tag) => isBlank(value[tag])));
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

/**
 * Reads the member's status, tags and merge fields. `send` is the
 * sign-up's own sender, or the compensating one for a fresh read before a
 * compensating write.
 */
async function readMember(
  signup: Signup,
  step: string,
  send: Send,
): Promise<Lookup> {
  const sent = await send(
    "GET",
    `${signup.member}?fields=status,tags,merge_fields`,
  );
  if (sent.kind === "failed") {
    note(step, sent.why);
    return { kind: "failed" };
  }
  const { response } = sent;
  if (response.status === 404) {
    discard(response);
    return { kind: "missing" };
  }
  if (!response.ok) {
    discard(response);
    note(step, response.status);
    return { kind: "failed" };
  }
  const body = await readJson(response);
  if (!isRecord(body) || typeof body.status !== "string") {
    note(step, "unreadable member");
    return { kind: "failed" };
  }
  const tags = Array.isArray(body.tags)
    ? body.tags.flatMap((tag) =>
        isRecord(tag) && typeof tag.name === "string" ? [tag.name] : [],
      )
    : [];
  return {
    kind: "found",
    status: body.status,
    tags,
    fillable: fillableFields(body.merge_fields),
  };
}

/**
 * One member write. `fillable` limits the merge fields to those an
 * existing contact has empty (null for a new contact: everything typed).
 * When COUNTRY was sent and the 400 names a merge-field problem, the same
 * call is repeated once without COUNTRY (later writes in this sign-up then
 * leave it out too).
 */
async function writeMember(
  signup: Signup,
  step: string,
  method: "POST" | "PATCH",
  path: string,
  fillable: ReadonlySet<MergeTag> | null,
  body: (fields: Record<string, string>) => Record<string, unknown>,
): Promise<MemberWrite> {
  const fields = mergeFields(signup.request, signup.sendCountry, fillable);
  const countrySent = "COUNTRY" in fields;
  const sent = await signup.send(method, path, body(fields));
  if (sent.kind === "failed") {
    note(step, sent.why);
    return {
      ok: false,
      failure: "upstream",
      uncertain: sent.why !== "budget",
    };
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
    return writeMember(signup, step, method, path, fillable, body);
  }
  note(step, `${response.status} ${failure}`);
  return {
    ok: false,
    failure,
    uncertain: response.status === 429 || response.status >= 500,
  };
}

async function addTags(
  signup: Signup,
  step: string,
  names: readonly string[],
  send: Send = signup.send,
): Promise<TagWrite> {
  const sent = await send("POST", `${signup.member}/tags`, {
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
    null,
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
  return { kind: "emailable", created: true, restored: false, excluded: true };
}

/** The honest "can't email" reason for a status other than subscribed. */
function notEmailableReason(status: string): NotEmailableReason {
  return status === "cleaned" || status === "pending"
    ? status
    : "not_subscribed";
}

/**
 * Already subscribed: fill in only the details the contact has empty,
 * without touching the status, then add the event tag. This sign-up did
 * not put the person on the list, so the exclusion tag is never added to a
 * contact the read showed without it (A9). One the read showed with it gets
 * it again in the event tag's own call, as the restore does: a contact back
 * without its tags by then (archived and unarchived in between) never ends
 * with the seat tag but not the exclusion, and `excluded` stays true.
 *
 * The update only updates (PATCH): a contact removed after the read is a
 * 404, so no tag and "upstream", and the retry finds nobody and creates the
 * contact with the exclusion in one call (Codex W1 round 4).
 *
 * The status that counts is the one in Mailchimp's answer to the update,
 * not the one read before it: an opt-out can land in between (the person
 * unsubscribing from an earlier email while this sign-up runs). Such a
 * contact gets no tag and the honest "can't email" answer, instead of being
 * told that the joining details are on their way (Codex W1 round 3 #3).
 */
async function refreshSubscribed(
  signup: Signup,
  member: ExistingMember,
): Promise<AudienceOutcome> {
  const write = await writeMember(
    signup,
    "update",
    "PATCH",
    signup.member,
    member.fillable,
    (fields) => ({ merge_fields: fields }),
  );
  if (!write.ok) return failureOutcome(write.failure);
  const updated = await readJson(write.response);
  if (!isRecord(updated) || typeof updated.status !== "string") {
    // No tag without knowing the contact is still subscribed. A retry is
    // safe: it reads the member again, and the update only fills in details
    // the contact has empty.
    note("update", "unreadable member");
    return { kind: "upstream" };
  }
  if (updated.status !== "subscribed") {
    note("update", "no longer subscribed");
    return {
      kind: "not_emailable",
      reason: notEmailableReason(updated.status),
    };
  }
  const { eventTag, exclusionTag } = signup.request;
  const excluded = member.tags.includes(exclusionTag);
  const tagged = await addTags(
    signup,
    "tag",
    excluded ? [exclusionTag, eventTag] : [eventTag],
  );
  if (!tagged.ok) return { kind: "upstream" };
  return { kind: "emailable", created: false, restored: false, excluded };
}

/** Compensation: takes the exclusion tag off again (best effort). */
async function removeExclusion(signup: Signup): Promise<void> {
  const sent = await signup.compensate("POST", `${signup.member}/tags`, {
    tags: [{ name: signup.request.exclusionTag, status: "inactive" }],
  });
  if (sent.kind === "failed") {
    note("un-mark", sent.why);
    return;
  }
  discard(sent.response);
  if (!sent.response.ok) note("un-mark", sent.response.status);
}

/**
 * Compensation: puts a contact this sign-up re-subscribed back to
 * unsubscribed, with an update that never creates one. True when Mailchimp
 * accepted it, or answered 404: a contact that no longer exists is not
 * subscribed, so it is not left subscribed without the exclusion either
 * (Codex W1 round 4).
 */
async function undoRestore(signup: Signup): Promise<boolean> {
  const sent = await signup.compensate("PATCH", signup.member, {
    status: "unsubscribed",
  });
  if (sent.kind === "failed") {
    note("undo-restore", sent.why);
    return false;
  }
  discard(sent.response);
  if (sent.response.ok) return true;
  note("undo-restore", sent.response.status);
  return sent.response.status === 404;
}

/**
 * Mailchimp refused the contact itself (blocked for compliance, or deleted
 * on request): the exclusion this sign-up added comes off again (WB-010),
 * but only if a fresh read shows the contact still not subscribed. If the
 * read fails, the exclusion stays: on a contact that is not subscribed it
 * changes nothing. Never used for any other refusal (see restore()).
 */
async function takeBackExclusion(signup: Signup): Promise<void> {
  const now = await readMember(signup, "recheck", signup.compensate);
  if (now.kind === "found" && now.status !== "subscribed") {
    await removeExclusion(signup);
  }
}

/**
 * The restoring PATCH may have taken effect without our knowing (no answer,
 * 429, 5xx, or a success we cannot read). Before answering "upstream", make
 * sure the person is not left subscribed without the exclusion: a fresh
 * read; subscribed without it → add it, and should that fail, put the
 * contact back to unsubscribed. If that read fails too, nothing more is
 * written: (a) put the exclusion on the contact before the PATCH, and it
 * holds whatever the PATCH did, unless the contact was archived after the
 * read (the PATCH may then have unarchived it).
 */
async function settleUncertainRestore(signup: Signup): Promise<void> {
  const { exclusionTag } = signup.request;
  note("restore", "outcome unknown: reading the member again");
  const now = await readMember(signup, "recheck", signup.compensate);
  if (
    now.kind !== "found" ||
    now.status !== "subscribed" ||
    now.tags.includes(exclusionTag)
  ) {
    return;
  }
  const excluded = await addTags(
    signup,
    "re-mark",
    [exclusionTag],
    signup.compensate,
  );
  if (excluded.ok) return;
  if (!(await undoRestore(signup))) reportUnprotected();
}

/**
 * Unsubscribed or transactional: an explicit sign-up restores the
 * subscription (A8). The rule throughout: the person is never subscribed
 * without the exclusion tag, so a retry after any partial failure — which
 * finds them subscribed and takes the "already subscribed" path — still
 * leaves them excluded from broad mail. Nothing is restored until Mailchimp
 * has accepted the exclusion. Every call that protects the rule after a
 * failure is a compensating call, with its own timeout outside the budget.
 * A contact archived at the read never comes here (leaveArchived).
 */
async function restore(
  signup: Signup,
  member: ExistingMember,
): Promise<AudienceOutcome> {
  const { eventTag, exclusionTag } = signup.request;
  const hadExclusion = member.tags.includes(exclusionTag);

  // (a) Exclusion first. It never triggers a journey. Unless Mailchimp
  // accepts it, the contact is not restored: it stays unsubscribed or
  // transactional and the answer is "upstream" (try again). No restore can
  // then end subscribed without the exclusion because a later write failed.
  const marked = await addTags(signup, "pre-mark", [exclusionTag]);
  if (!marked.ok) return { kind: "upstream" };
  const addedExclusion = !hadExclusion;

  // Only a refusal of the contact itself — blocked for compliance, or
  // deleted on request — takes back the exclusion this sign-up added
  // (WB-010: such a contact keeps nothing from the attempt). Mailchimp
  // refuses every sign-up for such a contact, so no parallel sign-up can
  // have restored it. Any other refusal (a temporary restriction, an answer
  // that is not "subscribed", "upstream") keeps the exclusion: it changes
  // nothing on a contact that is not subscribed, and a parallel sign-up for
  // the same address that does restore the contact may rely on it — a
  // take-back landing after that restore's last tag write would leave the
  // contact subscribed without it.
  const refused = async (
    outcome: AudienceOutcome,
  ): Promise<AudienceOutcome> => {
    if (
      addedExclusion &&
      outcome.kind === "not_emailable" &&
      (outcome.reason === "compliance" || outcome.reason === "forgotten")
    ) {
      await takeBackExclusion(signup);
    }
    return outcome;
  };

  // (b) Restore. Only Mailchimp's own answer proves it worked; without one
  // to trust, the member is read again before answering. An update only
  // (PATCH): a contact removed since the read is a 404, a certain refusal,
  // so nothing more is written and the answer is "upstream"; the retry
  // creates it with the exclusion in one call (Codex W1 round 4).
  const write = await writeMember(
    signup,
    "restore",
    "PATCH",
    signup.member,
    member.fillable,
    (fields) => ({ status: "subscribed", merge_fields: fields }),
  );
  if (!write.ok) {
    if (!write.uncertain) return refused(failureOutcome(write.failure));
    await settleUncertainRestore(signup);
    return { kind: "upstream" };
  }
  const restored = await readJson(write.response);
  if (!isRecord(restored) || typeof restored.status !== "string") {
    note("restore", "unreadable member");
    await settleUncertainRestore(signup);
    return { kind: "upstream" };
  }
  if (restored.status !== "subscribed") {
    note("restore", "still not subscribed");
    return refused({ kind: "not_emailable", reason: "not_subscribed" });
  }

  // (c) The trigger, with the exclusion again in the same call. A parallel
  // sign-up for the same address that Mailchimp refused for compliance or
  // deletion may have taken the exclusion back before this restore; adding
  // both tags together means a contact this path subscribed ends excluded.
  const tagged = await addTags(signup, "tag", [exclusionTag, eventTag]);
  if (!tagged.ok) return { kind: "upstream" };
  return { kind: "emailable", created: false, restored: true, excluded: true };
}

/**
 * Archived: no write at all, and the honest "can't email" answer, which
 * still gives the visitor the joining link and the calendar file. Restoring
 * the contact would mean unarchiving it, and Mailchimp does not promise that
 * the exclusion tag survives an unarchive: were it lost, and the calls that
 * put it back failed too, the person would be subscribed without it and
 * open to broad mail (Codex W1 round 3 #1). No retry changes this, so the
 * answer is never "try again".
 *
 * The contact stays archived. Mailchimp brings a contact unarchived by hand
 * back with its most recent status, so one archived while subscribed comes
 * back subscribed, and a later sign-up then adds only the seat tag (A9):
 * whoever unarchives it adds the exclusion tag at the same time
 * (docs/WEBINAR-CAMPAIGN.md, "What a sign-up writes"). The warning, like
 * every log here, never names the contact.
 */
function leaveArchived(): AudienceOutcome {
  console.warn(
    "[conversation] mailchimp: an archived contact signed up and was left archived, because Mailchimp does not promise that the exclusion tag survives an unarchive; the visitor was told we cannot email them and shown the joining link. Whoever unarchives it by hand in Mailchimp adds the exclusion tag at the same time",
  );
  return { kind: "not_emailable", reason: "not_subscribed" };
}

function continueExisting(
  signup: Signup,
  member: ExistingMember,
): Promise<AudienceOutcome> | AudienceOutcome {
  switch (member.status) {
    case "subscribed":
      return refreshSubscribed(signup, member);
    case "unsubscribed":
    case "transactional":
      return restore(signup, member);
    case "archived":
      return leaveArchived();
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
 * - not found → create subscribed with the exclusion tag and every detail
 *   typed, then add the event tag (a "Member Exists" race reads once more
 *   and continues as existing);
 * - subscribed → fill in only the details it has empty, then add the event
 *   tag (with the exclusion again when the read showed it) while
 *   Mailchimp's answer still says subscribed (else not emailable);
 * - unsubscribed, transactional → restore (A8): exclusion (no restore until
 *   Mailchimp accepts it), subscribe (filling in only empty details), event
 *   tag — with compensating calls so a failure never leaves the person
 *   subscribed without the exclusion;
 * - archived → not emailable, no writes (leaveArchived);
 * - cleaned, pending → not emailable, no writes.
 * A contact found by the read is only updated, never created: one gone by
 * the update → "upstream", and nothing more is written.
 */
export async function upsertEventContact(
  request: AudienceRequest,
  deps: AudienceDeps,
): Promise<AudienceOutcome> {
  if (!usableSettings(deps.settings)) return { kind: "upstream" };
  const email = request.email.trim();
  const { send, compensate } = createSenders(deps);
  const signup: Signup = {
    request,
    email,
    member: `/members/${subscriberHash(email)}`,
    send,
    compensate,
    sendCountry: true,
  };

  const found = await readMember(signup, "read", signup.send);
  if (found.kind === "failed") return { kind: "upstream" };
  if (found.kind === "found") return continueExisting(signup, found);

  const created = await createMember(signup);
  if (created !== "exists") return created;
  const again = await readMember(signup, "read", signup.send);
  return again.kind === "found"
    ? continueExisting(signup, again)
    : { kind: "upstream" };
}
