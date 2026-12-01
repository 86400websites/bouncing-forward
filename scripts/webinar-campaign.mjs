#!/usr/bin/env node
/**
 * Bouncing Forward webinar campaign: the operations tool (sprint W1).
 *
 *   node scripts/webinar-campaign.mjs <mode> [options]      (--help lists them)
 *
 * Modes: config-check, plan, setup, drafts, check, launch-check, self-test and
 * cleanup. The operator runbook is docs/WEBINAR-CAMPAIGN.md (sections 4 and 6).
 *
 * Safety rules, enforced in code rather than by convention:
 * - Settings come only from this process's environment (MAILCHIMP_API_KEY,
 *   MAILCHIMP_AUDIENCE_ID, optional MAILCHIMP_SERVER_PREFIX, BF_WEBINAR_*),
 *   never from a file. Output carries names, counts, ids and yes/no answers,
 *   never a value; a last-resort filter masks any setting value that would
 *   reach the terminal anyway.
 * - Every Mailchimp request passes one guard (createGuardedFetch). It throws
 *   on any send, test, schedule, unschedule, pause, resume, replicate or
 *   cancel-send action and on any method and path that is not on its
 *   allow-list. Each mode gets only the routes it needs, writes happen only
 *   with --confirm, and only in the audience named by MAILCHIMP_AUDIENCE_ID.
 * - setup and drafts inspect first, create only what is missing, one write
 *   at a time, and treat a duplicate name or a differing definition as an
 *   error before any write. Nothing is ever changed or deleted, except that
 *   cleanup archives test addresses this tool recorded itself.
 *
 * Plain Node ESM for Node 20 or later. No dependencies beyond Node built-ins
 * and the repo's own `typescript`, which loads the campaign modules from
 * src/lib/webinar-campaign/ the same way the unit tests do. Unit tests can
 * import this file (the command line runs only when the file is invoked
 * directly) and drive runCli() with a fake fetch such as
 * createFakeMailchimp().fetch.
 *
 * Mailchimp Marketing API references (read 1 December 2026):
 * - API root, GET / -> account_timezone, pricing_plan_type (monthly |
 *   pay_as_you_go | forever_free):
 *   https://mailchimp.com/developer/marketing/api/root/list-api-root-resources/
 * - List segments, GET /lists/{list_id}/segments: count (max 1000), offset;
 *   items carry id, name, type (saved | static | fuzzy), options.match and
 *   options.conditions; plus total_items. The `type` filter's values are not
 *   documented, so the tool lists every segment and sorts them itself:
 *   https://mailchimp.com/developer/marketing/api/list-segments/list-segments/
 * - Get one segment, GET /lists/{list_id}/segments/{segment_id}:
 *   https://mailchimp.com/developer/marketing/api/list-segments/get-segment-info/
 * - Add segment, POST /lists/{list_id}/segments: `static_segment: []`
 *   creates an empty static segment, which is a tag; `options: { match:
 *   "any" | "all", conditions }` creates a saved segment; the two fields
 *   cannot be combined:
 *   https://mailchimp.com/developer/marketing/api/list-segments/add-segment/
 *   Tags are the API's static segments:
 *   https://mailchimp.com/developer/marketing/guides/organize-contacts-with-tags/
 * - Tag condition ("Static Segment Member"): condition_type "StaticSegment",
 *   field "static_segment", op "static_is" | "static_not", value = the tag's
 *   numeric id (add-segment page above, and
 *   https://mailchimp.com/developer/marketing/docs/alternative-schemas/).
 * - Add campaign, POST /campaigns: type "regular", recipients.list_id,
 *   recipients.segment_opts.saved_segment_id, settings (title,
 *   subject_line, preview_text, from_name, reply_to). reply_to is "required
 *   for sending", not for creating; a new campaign has status "save":
 *   https://mailchimp.com/developer/marketing/api/campaigns/add-campaign/
 * - List campaigns, GET /campaigns: list_id filter, count (max 1000),
 *   offset; status save | paused | schedule | sending | sent | canceled |
 *   canceling | archived:
 *   https://mailchimp.com/developer/marketing/api/campaigns/list-campaigns/
 * - Campaign content, GET /campaigns/{campaign_id}/content -> html,
 *   plain_text:
 *   https://mailchimp.com/developer/marketing/api/campaign-content/get-campaign-content/
 * - Archive a member, DELETE /lists/{list_id}/members/{subscriber_hash}
 *   -> 204:
 *   https://mailchimp.com/developer/marketing/api/list-members/archive-list-member/
 * - Members of a saved segment, GET
 *   /lists/{list_id}/segments/{segment_id}/members: count (max 1000),
 *   offset; members[].id is the subscriber hash:
 *   https://mailchimp.com/developer/marketing/api/list-segment-members/list-members-in-segment/
 *
 * UNVERIFIED against official documentation (confirm on the first real run):
 * - A tag's id as recipients.segment_opts.saved_segment_id, used only by the
 *   per-session 04-06 drafts when there are several sessions. The docs call
 *   it "the id for an existing saved segment".
 * - That GET /campaigns returns a scheduled campaign's planned time in
 *   send_time (launch-check compares it with the plan).
 * - That Mailchimp returns a saved segment's conditions as they were sent.
 *   If it rewrites them, setup's next run reports "a different rule" and
 *   writes nothing: it fails closed.
 * - That DELETE on an already archived member answers 405, as the e2e
 *   harness records (tests/e2e/harness/mailchimp.ts).
 * - That the Free plan cannot schedule campaigns: from Mailchimp's pricing
 *   pages (https://mailchimp.com/pricing/), not the API reference.
 */

import { createHash, randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { compileFunction } from "node:vm";

// ── Constants ─────────────────────────────────────────────────────────────

const ROOT_URL = new URL("../", import.meta.url);
const SRC_URL = new URL("src/", ROOT_URL);

export const MODES = Object.freeze([
  "config-check",
  "plan",
  "setup",
  "drafts",
  "check",
  "launch-check",
  "self-test",
  "cleanup",
]);

/** Every link in a campaign email points here: never a Preview, never Zoom. */
export const EMAIL_LINK_ORIGIN = "https://www.bouncing-forward.com";
const EMAIL_LINK_HOST = new URL(EMAIL_LINK_ORIGIN).hostname;
const BF_MAIL_DOMAIN = "bouncing-forward.com";

/** The mark every test address carries (tests/e2e/harness/identities.ts). */
export const TEST_ADDRESS_MARK = "+bf-e2e-";

export const FORBIDDEN_ACTIONS = Object.freeze([
  "send",
  "test",
  "schedule",
  "unschedule",
  "pause",
  "resume",
  "replicate",
  "cancel-send",
]);
export const FORBIDDEN_ACTION =
  /\/actions\/(?:send|test|schedule|unschedule|pause|resume|replicate|cancel-send)(?:\/|$)/i;

/** Test addresses recorded by this tool; qa-evidence/ is gitignored. */
export const DEFAULT_RUNS_FILE = new URL(
  "qa-evidence/webinar-campaign/runs.json",
  ROOT_URL,
);

export const SHORT_NAMES = Object.freeze({
  "03": "Invitation",
  "04": "Reminder",
  "05": "Joining instructions",
  "06": "We're live",
  "07": "Replay and offer",
  "08": "Offer questions",
  "09": "Last day",
});

const PREVIEW_HOSTS = Object.freeze(["vercel.app"]);
/** Zoom also links from zoom.com; the definition lists zoom.us. */
const EXTRA_MEETING_HOSTS = Object.freeze(["zoom.com"]);
const PAGE_SIZE = 1000;
const MAX_PAGES = 50;
const MEMBER_PAGES = 20;
const REQUEST_TIMEOUT_MS = 15_000;
const RUNS_VERSION = 1;
const TAG_NAME = /^[a-z0-9][a-z0-9-]{0,99}$/;
const EVENT_ID = /^[a-z0-9][a-z0-9-]{0,59}$/;
const LIVE_STATUSES = new Set(["schedule", "sending", "sent"]);
const FINAL_RUN_STATES = new Set(["archived", "gone"]);

const MESSAGES = Object.freeze({
  pendingBody: "the body still holds a [PENDING ...] placeholder",
  typedName:
    "the body has a typed name placeholder that Mailchimp will not fill: use *|FNAME|*",
  meeting: "the body carries a meeting (Zoom) address: use the BF join link",
  preview:
    "the body carries a Preview (vercel.app) address: use www.bouncing-forward.com",
  greeting: "it greets the reader without the *|FNAME|* merge tag",
  empty: "the body is empty",
});

// ── Small helpers ─────────────────────────────────────────────────────────

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value) {
  return typeof value === "string" ? value : "";
}

/** C0 controls and DEL, without a control-character regular expression. */
function hasControlCharacter(value) {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

/** Mailchimp's member id: the MD5 of the trimmed, lower-case address. */
export function subscriberHash(email) {
  return createHash("md5")
    .update(String(email).toLowerCase().trim())
    .digest("hex");
}

/** Lets cleanup match a run to an audience without storing the id. */
function audienceFingerprint(audienceId) {
  return createHash("sha256")
    .update(`bf-webinar-ops:${audienceId}`)
    .digest("hex")
    .slice(0, 16);
}

function sameMultiset(a, b) {
  if (a.length !== b.length) return false;
  const left = [...a].sort();
  const right = [...b].sort();
  return left.every((value, index) => value === right[index]);
}

function utcText(date) {
  return `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

function sameMinute(a, b) {
  return Math.floor(a.getTime() / 60_000) === Math.floor(b.getTime() / 60_000);
}

function parseTime(value) {
  if (typeof value !== "string" || !value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? new Date(ms) : null;
}

// ── Errors ────────────────────────────────────────────────────────────────

/** Thrown by the guard: the request never left this process. */
export class RefusedRequestError extends Error {
  constructor(reason) {
    super(`refused a Mailchimp request: ${reason}`);
    this.name = "RefusedRequestError";
  }
}

/** Mailchimp answered unexpectedly or could not be reached. */
export class ProviderError extends Error {
  constructor(message, status = null) {
    super(message);
    this.name = "ProviderError";
    this.status = status;
  }
}

/** Wrong use of the tool, or something missing on this computer. */
export class UsageError extends Error {
  constructor(message) {
    super(message);
    this.name = "UsageError";
  }
}

function describeError(error) {
  if (
    error instanceof UsageError ||
    error instanceof RefusedRequestError ||
    error instanceof ProviderError
  ) {
    return error.message;
  }
  // Unknown errors print their type and code location only: a message can
  // quote data (JSON.parse does), and data never reaches the terminal.
  const name = error instanceof Error ? error.name : "error";
  const frame =
    error instanceof Error && typeof error.stack === "string"
      ? (error.stack.split("\n")[1] ?? "").trim()
      : "";
  return `unexpected ${name}${frame ? ` ${frame}` : ""}`;
}

// ── Campaign modules: TypeScript, loaded the way the unit tests load them ─

const nodeRequire = createRequire(import.meta.url);
let typescriptCompiler = null;

function typescript() {
  if (!typescriptCompiler) {
    try {
      typescriptCompiler = createRequire(new URL("package.json", ROOT_URL))(
        "typescript",
      );
    } catch {
      throw new UsageError(
        "the repo's typescript package is not installed: run `pnpm install` once in the project folder",
      );
    }
  }
  return typescriptCompiler;
}

function resolveSource(specifier, fromUrl) {
  let base = null;
  if (specifier.startsWith("@/")) {
    base = new URL(specifier.slice(2), SRC_URL);
  } else if (specifier.startsWith("./") || specifier.startsWith("../")) {
    base = new URL(specifier, fromUrl);
  }
  if (!base) return null;
  for (const extension of [".ts", ".tsx", "/index.ts"]) {
    const candidate = new URL(`${base.href}${extension}`);
    if (existsSync(candidate)) return candidate;
  }
  throw new UsageError(`campaign module not found: ${specifier}`);
}

const SILENT_CONSOLE = Object.freeze({
  log() {},
  info() {},
  warn() {},
  error() {},
});

/**
 * Loads TypeScript files under src/ with the repo's own compiler: CommonJS
 * output run in a function scope where `process` is `{ env: {} }` (settings
 * are always passed in explicitly), `fetch` throws and `console` is the given
 * sink. Relative and "@/" imports load more source files; anything else must
 * be a Node built-in.
 */
export function createModuleLoader({ console: sink = SILENT_CONSOLE } = {}) {
  const ts = typescript();
  const cache = new Map();
  const isolatedProcess = Object.freeze({ env: Object.freeze({}) });
  const noNetwork = () => {
    throw new Error(
      "campaign modules may not make network requests on their own",
    );
  };
  const load = (url) => {
    const cached = cache.get(url.href);
    if (cached) return cached.exports;
    const filename = fileURLToPath(url);
    const { outputText } = ts.transpileModule(readFileSync(url, "utf8"), {
      fileName: filename,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    });
    const record = { exports: {} };
    cache.set(url.href, record);
    const evaluate = compileFunction(
      outputText,
      ["require", "module", "exports", "process", "fetch", "console"],
      { filename },
    );
    evaluate(
      (specifier) => {
        const target = resolveSource(specifier, url);
        if (target) return load(target);
        if (specifier.startsWith("node:")) return nodeRequire(specifier);
        throw new UsageError(
          `campaign modules may import only each other and Node built-ins (${specifier})`,
        );
      },
      record,
      record.exports,
      isolatedProcess,
      noNetwork,
      sink,
    );
    return record.exports;
  };
  return (relativePath) => load(new URL(relativePath, SRC_URL));
}

/**
 * campaign.ts, config.ts and timing.ts load at once; audience.ts and
 * calendar.ts load only for the modes that use them.
 */
export function loadCampaignModules(options = {}) {
  const load = createModuleLoader(options);
  const lazy = (path) => {
    let exports = null;
    return () => (exports ??= load(path));
  };
  return {
    campaign: load("lib/webinar-campaign/campaign.ts"),
    config: load("lib/webinar-campaign/config.ts"),
    timing: load("lib/webinar-campaign/timing.ts"),
    audience: lazy("lib/webinar-campaign/audience.ts"),
    calendar: lazy("lib/webinar-campaign/calendar.ts"),
  };
}

// ── Output: names, counts, ids and yes/no answers only ────────────────────

const SECRET_SETTING = /^(?:BF_WEBINAR_|MAILCHIMP_|UPSTASH_|E2E_MAILCHIMP_)/;

function secretValues(env, extra) {
  const values = new Set();
  const add = (value) => {
    const candidate = typeof value === "string" ? value.trim() : "";
    if (candidate.length >= 6) values.add(candidate);
  };
  for (const [name, value] of Object.entries(env ?? {})) {
    if (!SECRET_SETTING.test(name)) continue;
    add(value);
    if (name.endsWith("MAILCHIMP_API_KEY") && typeof value === "string") {
      add(value.slice(0, Math.max(0, value.lastIndexOf("-"))));
    }
  }
  for (const value of extra) add(value);
  return [...values].sort((a, b) => b.length - a.length);
}

/**
 * The only way this tool writes to the terminal. The code never prints a
 * setting value; as a last resort, any line that contains one (or the
 * --address value) has it replaced with "[redacted]".
 */
export function createOutput({ env = {}, stdout, stderr, extraSecrets = [] }) {
  const secrets = secretValues(env, extraSecrets);
  let redactions = 0;
  const clean = (value) => {
    let line = String(value);
    for (const secret of secrets) {
      if (line.includes(secret)) {
        line = line.split(secret).join("[redacted]");
        redactions += 1;
      }
    }
    return line;
  };
  return {
    line(value = "") {
      stdout(`${clean(value)}\n`);
    },
    error(value = "") {
      stderr(`${clean(value)}\n`);
    },
    get redactions() {
      return redactions;
    },
  };
}

function moduleConsole(out) {
  const join = (parts) => parts.map((part) => String(part)).join(" ");
  return {
    log: (...parts) => out.line(join(parts)),
    info: (...parts) => out.line(join(parts)),
    warn: (...parts) => out.error(join(parts)),
    error: (...parts) => out.error(join(parts)),
  };
}

// ── Command line ──────────────────────────────────────────────────────────

const WRITE_MODES = new Set(["setup", "drafts", "cleanup"]);

export const USAGE = `Bouncing Forward webinar campaign tool (sprint W1). Runbook: docs/WEBINAR-CAMPAIGN.md

Usage: node scripts/webinar-campaign.mjs <mode> [options]

Modes
  config-check  check the BF_WEBINAR_* settings in this terminal; contacts nothing
  plan          print the nine-email plan in SAST and UTC; contacts nothing
  setup         create the event's missing tags and segments in Mailchimp
  drafts        create the seven empty, unscheduled campaign drafts (03-09)
  check         read-only report: account, tags, segments, drafts and their bodies
  launch-check  strict check before announcing: exits 1 on any problem
  self-test     run setup, drafts, check and cleanup against a built-in fake Mailchimp;
                --live --confirm --address <you+bf-e2e-...@...> signs up one test address for real
  cleanup       archive the test addresses this tool recorded itself

Options
  --confirm     carry out the writes; without it, setup, drafts, cleanup and
                self-test --live only print what they would do
  --fake        self-test against the built-in fake (the default)
  --live        self-test against the real audience (needs --confirm and --address)
  --address     your own test address for self-test --live (must contain +bf-e2e-)
  -h, --help    show this text

Settings come only from this terminal's environment: MAILCHIMP_API_KEY,
MAILCHIMP_AUDIENCE_ID, optional MAILCHIMP_SERVER_PREFIX and BF_WEBINAR_*.
The tool prints names, counts, ids and yes/no answers, never a value. It cannot
send, test-send, schedule, unschedule, pause or resume anything.
Exit codes: 0 done, 1 problems found or refused, 2 wrong usage.`;

/** Throws UsageError; messages never repeat what was typed. */
export function parseCliArgs(argv) {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...argv],
      options: {
        confirm: { type: "boolean" },
        fake: { type: "boolean" },
        live: { type: "boolean" },
        address: { type: "string" },
        help: { type: "boolean", short: "h" },
      },
      allowPositionals: true,
      strict: true,
    });
  } catch {
    throw new UsageError("unknown or incomplete option (see --help)");
  }
  const { values, positionals } = parsed;
  if (values.help) {
    return {
      help: true,
      mode: null,
      confirm: false,
      live: false,
      address: null,
    };
  }
  if (positionals.length !== 1) {
    throw new UsageError(
      positionals.length === 0
        ? "choose a mode (see --help)"
        : "give exactly one mode (see --help)",
    );
  }
  const mode = positionals[0];
  if (!MODES.includes(mode)) {
    throw new UsageError(`unknown mode; choose one of: ${MODES.join(", ")}`);
  }
  const confirm = values.confirm === true;
  const live = values.live === true;
  const fake = values.fake === true;
  const address = values.address ?? null;
  if ((live || fake) && mode !== "self-test") {
    throw new UsageError("--fake and --live belong to self-test");
  }
  if (live && fake) {
    throw new UsageError("choose --fake or --live, not both");
  }
  if (address !== null && !(mode === "self-test" && live)) {
    throw new UsageError("--address belongs to self-test --live");
  }
  if (confirm && !WRITE_MODES.has(mode) && !(mode === "self-test" && live)) {
    throw new UsageError(
      `${mode === "self-test" ? "self-test --fake" : mode} never writes to Mailchimp, so it takes no --confirm`,
    );
  }
  return { help: false, mode, confirm, live, address };
}

// ── The Mailchimp guard: one allow-list for every request ─────────────────

function route(name, method, pattern, extra = {}) {
  return Object.freeze({
    name,
    method,
    pattern,
    query: Object.freeze(extra.query ?? []),
    listFilter: extra.listFilter === true,
    body: extra.body ?? null,
  });
}

function refuse(reason) {
  throw new RefusedRequestError(reason);
}

const PAGING = ["count", "offset", "fields"];

/** Every request the tool can make, by name. Nothing else is ever sent. */
const ROUTES = Object.freeze([
  route("account", "GET", /^\/$/, { query: ["fields"] }),
  route("audience", "GET", /^\/lists\/(?<list>[^/]+)$/, { query: ["fields"] }),
  route("segments", "GET", /^\/lists\/(?<list>[^/]+)\/segments$/, {
    query: PAGING,
  }),
  route("segment", "GET", /^\/lists\/(?<list>[^/]+)\/segments\/\d{1,12}$/, {
    query: ["fields"],
  }),
  route(
    "segment-members",
    "GET",
    /^\/lists\/(?<list>[^/]+)\/segments\/\d{1,12}\/members$/,
    { query: PAGING },
  ),
  route("segment-create", "POST", /^\/lists\/(?<list>[^/]+)\/segments$/, {
    body: checkSegmentBody,
  }),
  route("campaigns", "GET", /^\/campaigns$/, {
    query: ["count", "offset", "fields", "list_id"],
    listFilter: true,
  }),
  route("campaign", "GET", /^\/campaigns\/[A-Za-z0-9]{1,64}$/, {
    query: ["fields"],
  }),
  route(
    "campaign-content",
    "GET",
    /^\/campaigns\/[A-Za-z0-9]{1,64}\/content$/,
    { query: ["fields"] },
  ),
  route("campaign-create", "POST", /^\/campaigns$/, {
    body: checkCampaignBody,
  }),
  route(
    "member-read",
    "GET",
    /^\/lists\/(?<list>[^/]+)\/members\/(?<member>[0-9a-f]{32})$/,
    { query: ["fields"] },
  ),
  route(
    "member-archive",
    "DELETE",
    /^\/lists\/(?<list>[^/]+)\/members\/(?<member>[0-9a-f]{32})$/,
  ),
  // The three member writes below exist only for self-test --live, where
  // the site's own audience adapter signs up one authorised test address.
  route("member-create", "POST", /^\/lists\/(?<list>[^/]+)\/members$/, {
    body: checkMemberCreateBody,
  }),
  route(
    "member-update",
    "PUT",
    /^\/lists\/(?<list>[^/]+)\/members\/(?<member>[0-9a-f]{32})$/,
    { body: checkMemberUpdateBody },
  ),
  route(
    "member-tags",
    "POST",
    /^\/lists\/(?<list>[^/]+)\/members\/(?<member>[0-9a-f]{32})\/tags$/,
    { body: checkMemberTagsBody },
  ),
]);

const READ_ROUTES = Object.freeze([
  "account",
  "audience",
  "segments",
  "segment",
  "campaigns",
  "campaign",
  "campaign-content",
]);

/** The routes each mode may use. */
export const PROFILES = Object.freeze({
  read: READ_ROUTES,
  setup: Object.freeze([...READ_ROUTES, "segment-create"]),
  drafts: Object.freeze([...READ_ROUTES, "campaign-create"]),
  "cleanup-read": Object.freeze(["member-read"]),
  cleanup: Object.freeze(["member-read", "member-archive"]),
  "live-self-test": Object.freeze([
    ...READ_ROUTES,
    "segment-members",
    "member-read",
    "member-create",
    "member-update",
    "member-tags",
  ]),
});

/** A path for messages: the audience id and member hashes are never shown. */
function describePath(path, audienceId) {
  return path
    .split("/")
    .map((part) => {
      if (part === "") return part;
      if (part === audienceId) return "{audience}";
      if (/^[0-9a-f]{32}$/.test(part)) return "{member}";
      return /^[A-Za-z0-9_-]{1,40}$/.test(part) ? part : "{...}";
    })
    .join("/");
}

function checkSegmentBody(body, { shown }) {
  if (!isRecord(body)) refuse(`${shown}: a segment needs a JSON object`);
  const keys = Object.keys(body);
  if (
    !keys.every((key) => ["name", "static_segment", "options"].includes(key))
  ) {
    refuse(`${shown}: unexpected segment fields`);
  }
  if (
    typeof body.name !== "string" ||
    !body.name.trim() ||
    body.name.length > 100
  ) {
    refuse(`${shown}: a segment needs a name`);
  }
  const isTag = "static_segment" in body;
  const isSaved = "options" in body;
  if (isTag === isSaved) {
    refuse(`${shown}: a segment is either a tag or a saved segment`);
  }
  if (
    isTag &&
    !(Array.isArray(body.static_segment) && body.static_segment.length === 0)
  ) {
    refuse(`${shown}: a new tag starts empty; the tool never tags contacts`);
  }
  if (isSaved) {
    const { options } = body;
    const valid =
      isRecord(options) &&
      Object.keys(options).every(
        (key) => key === "match" || key === "conditions",
      ) &&
      (options.match === "any" || options.match === "all") &&
      Array.isArray(options.conditions) &&
      options.conditions.length > 0 &&
      options.conditions.length <= 20 &&
      options.conditions.every(
        (condition) =>
          isRecord(condition) &&
          Object.keys(condition).length === 4 &&
          condition.condition_type === "StaticSegment" &&
          condition.field === "static_segment" &&
          (condition.op === "static_is" || condition.op === "static_not") &&
          Number.isSafeInteger(condition.value) &&
          condition.value > 0,
      );
    if (!valid) refuse(`${shown}: a saved segment may only test tags`);
  }
}

function checkCampaignBody(body, { settings, shown }) {
  const recipients = isRecord(body) ? body.recipients : null;
  const segmentOpts = isRecord(recipients) ? recipients.segment_opts : null;
  const draftSettings = isRecord(body) ? body.settings : null;
  const valid =
    isRecord(body) &&
    Object.keys(body).every((key) =>
      ["type", "recipients", "settings"].includes(key),
    ) &&
    body.type === "regular" &&
    isRecord(recipients) &&
    Object.keys(recipients).every(
      (key) => key === "list_id" || key === "segment_opts",
    ) &&
    recipients.list_id === settings.audienceId &&
    isRecord(segmentOpts) &&
    Object.keys(segmentOpts).length === 1 &&
    Number.isSafeInteger(segmentOpts.saved_segment_id) &&
    segmentOpts.saved_segment_id > 0 &&
    isRecord(draftSettings) &&
    Object.entries(draftSettings).every(
      ([key, value]) =>
        ["title", "subject_line", "preview_text", "from_name"].includes(key) &&
        typeof value === "string",
    );
  if (!valid) {
    refuse(
      `${shown}: only an empty regular draft for this audience and one segment may be created`,
    );
  }
}

function tagNamesAllowed(names, memberTags) {
  return (
    Array.isArray(names) &&
    names.length > 0 &&
    names.every(
      (name) =>
        typeof name === "string" && (!memberTags || memberTags.has(name)),
    )
  );
}

function checkMemberCreateBody(body, { memberHashes, memberTags, shown }) {
  const valid =
    isRecord(body) &&
    Object.keys(body).every((key) =>
      ["email_address", "status", "merge_fields", "tags"].includes(key),
    ) &&
    typeof body.email_address === "string" &&
    memberHashes.has(subscriberHash(body.email_address)) &&
    body.status === "subscribed" &&
    (body.tags === undefined || tagNamesAllowed(body.tags, memberTags));
  if (!valid) {
    refuse(
      `${shown}: only the authorised test address may be added, with the event's own tags`,
    );
  }
}

function checkMemberUpdateBody(body, { groups, shown }) {
  const valid =
    isRecord(body) &&
    Object.keys(body).every((key) =>
      ["email_address", "status", "status_if_new", "merge_fields"].includes(
        key,
      ),
    ) &&
    typeof body.email_address === "string" &&
    subscriberHash(body.email_address) === groups.member &&
    (body.status === undefined || body.status === "subscribed") &&
    (body.status_if_new === undefined || body.status_if_new === "subscribed");
  if (!valid) refuse(`${shown}: only the authorised test address may change`);
}

function checkMemberTagsBody(body, { memberTags, shown }) {
  const valid =
    isRecord(body) &&
    Object.keys(body).length === 1 &&
    Array.isArray(body.tags) &&
    body.tags.length > 0 &&
    body.tags.every(
      (tag) =>
        isRecord(tag) &&
        Object.keys(tag).length === 2 &&
        tag.status === "active" &&
        tagNamesAllowed([tag.name], memberTags),
    );
  if (!valid) {
    refuse(`${shown}: only the event's own tags may be added, never removed`);
  }
}

/**
 * Checks one request against the allow-list; returns the route name or
 * throws RefusedRequestError. `routes` is the mode's profile; member routes
 * also need `memberHashes`, the only members this run may touch.
 */
export function authoriseRequest(
  input,
  init,
  { settings, routes, memberHashes = null, memberTags = null },
) {
  const method = String(init?.method ?? "GET").toUpperCase();
  if (typeof input !== "string" && !(input instanceof URL)) {
    refuse("only plain addresses are accepted");
  }
  const raw = String(input);
  if (hasControlCharacter(raw) || /[\s\\]/.test(raw)) {
    refuse("unexpected characters in the address");
  }
  let url = null;
  try {
    url = new URL(raw);
  } catch {
    refuse("malformed address");
  }
  const origin = `https://${settings.server}.api.mailchimp.com`;
  if (
    url.origin !== origin ||
    url.username ||
    url.password ||
    url.hash ||
    !raw.startsWith(`${origin}/`)
  ) {
    refuse("not the Mailchimp API address for these settings");
  }
  const rawPath = raw.slice(origin.length).split("?")[0];
  if (
    rawPath !== url.pathname ||
    url.pathname.includes("%") ||
    url.pathname.includes("//")
  ) {
    refuse("the address is not in plain form");
  }
  if (!url.pathname.startsWith("/3.0/")) {
    refuse("not a Marketing API 3.0 address");
  }
  const path = url.pathname.slice("/3.0".length);
  const shown = `${method} ${describePath(path, settings.audienceId)}`;
  if (FORBIDDEN_ACTION.test(path)) {
    refuse(
      `${shown}: sending, test-sending, scheduling, unscheduling, pausing, resuming, replicating and cancelling are never allowed`,
    );
  }
  if (/\/actions(?:\/|$)/i.test(path)) {
    refuse(`${shown}: provider actions are never allowed`);
  }
  const matched = ROUTES.find(
    (candidate) => candidate.method === method && candidate.pattern.test(path),
  );
  if (!matched) refuse(`${shown} is not on the allow-list`);
  if (!routes.includes(matched.name)) {
    refuse(`${shown} is not allowed in this mode`);
  }
  const groups = matched.pattern.exec(path).groups ?? {};
  if (groups.list !== undefined && groups.list !== settings.audienceId) {
    refuse(`${shown}: only the audience named by MAILCHIMP_AUDIENCE_ID`);
  }
  for (const key of url.searchParams.keys()) {
    if (!matched.query.includes(key)) {
      refuse(`${shown}: query parameter not allowed`);
    }
  }
  for (const key of ["count", "offset"]) {
    const value = url.searchParams.get(key);
    if (value !== null && !/^\d{1,6}$/.test(value)) {
      refuse(`${shown}: ${key} must be a whole number`);
    }
  }
  if (
    matched.listFilter &&
    url.searchParams.get("list_id") !== settings.audienceId
  ) {
    refuse(`${shown}: listings must be filtered to MAILCHIMP_AUDIENCE_ID`);
  }
  if (groups.member !== undefined || matched.name === "member-create") {
    if (!memberHashes) {
      refuse(`${shown}: member requests need the members this run may touch`);
    }
    if (groups.member !== undefined && !memberHashes.has(groups.member)) {
      refuse(`${shown}: not a member this run may touch`);
    }
  }
  const hasBody = init?.body !== undefined && init?.body !== null;
  if (matched.body) {
    let body;
    try {
      body = JSON.parse(String(init?.body));
    } catch {
      refuse(`${shown}: the body is not JSON`);
    }
    matched.body(body, { settings, groups, memberHashes, memberTags, shown });
  } else if (hasBody) {
    refuse(`${shown}: this request takes no body`);
  }
  return matched.name;
}

/**
 * Wraps a fetch so that every request passes authoriseRequest() first; a
 * refused request throws before anything is sent. `refused` lists the
 * reasons, for reports (the audience adapter reports any thrown fetch as a
 * network failure).
 */
export function createGuardedFetch({
  fetch: transport,
  settings,
  routes,
  memberHashes = null,
  memberTags = null,
}) {
  if (typeof transport !== "function") {
    throw new TypeError("createGuardedFetch needs a fetch function");
  }
  const allowed = Object.freeze([...routes]);
  const hashes = memberHashes ? new Set(memberHashes) : null;
  const tags = memberTags ? new Set(memberTags) : null;
  const refused = [];
  const guardedFetch = async (input, init = {}) => {
    try {
      authoriseRequest(input, init, {
        settings,
        routes: allowed,
        memberHashes: hashes,
        memberTags: tags,
      });
    } catch (error) {
      if (error instanceof RefusedRequestError) refused.push(error.message);
      throw error;
    }
    return transport(String(input), {
      ...init,
      method: String(init.method ?? "GET").toUpperCase(),
      redirect: "error",
    });
  };
  guardedFetch.refused = refused;
  return guardedFetch;
}

async function readJson(response) {
  try {
    const body = await response.text();
    return body ? JSON.parse(body) : null;
  } catch {
    return null;
  }
}

/** Mailchimp's error title and field names only: never `detail`. */
function problemSummary(problem) {
  if (!isRecord(problem)) return "";
  const title =
    typeof problem.title === "string" &&
    /^[A-Za-z][A-Za-z ]{0,59}$/.test(problem.title)
      ? ` (${problem.title})`
      : "";
  const fields = Array.isArray(problem.errors)
    ? problem.errors.flatMap((item) =>
        isRecord(item) &&
        typeof item.field === "string" &&
        /^[A-Za-z0-9_.[\]-]{1,64}$/.test(item.field)
          ? [item.field]
          : [],
      )
    : [];
  return `${title}${fields.length ? `; fields: ${fields.slice(0, 5).join(", ")}` : ""}`;
}

function failureKind(error) {
  const name = error instanceof Error ? error.name : "";
  if (name === "TimeoutError") return "no answer in time";
  if (name === "AbortError") return "the request was aborted";
  const code = isRecord(error?.cause) ? error.cause.code : undefined;
  return `could not reach Mailchimp${
    typeof code === "string" && /^[A-Z0-9_]{2,40}$/.test(code)
      ? ` (${code})`
      : ""
  }`;
}

/**
 * A small Marketing API client on top of a guarded fetch. Statuses listed
 * in `allow` come back as answers; any other failure throws ProviderError.
 */
export function createMailchimpClient({
  settings,
  fetch: guardedFetch,
  timeoutMs = REQUEST_TIMEOUT_MS,
}) {
  const base = `https://${settings.server}.api.mailchimp.com/3.0`;
  const authorization = `Basic ${Buffer.from(`anystring:${settings.apiKey}`).toString("base64")}`;
  const counters = { requests: 0, writes: 0 };

  async function request(method, path, { query = {}, body, allow = [] } = {}) {
    const url = new URL(`${base}${path}`);
    for (const [key, value] of Object.entries(query)) {
      url.searchParams.set(key, String(value));
    }
    const shown = `${method} ${describePath(path, settings.audienceId)}`;
    const headers = {
      Authorization: authorization,
      Accept: "application/json",
    };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const count = () => {
      counters.requests += 1;
      if (method !== "GET") counters.writes += 1;
    };
    let response;
    try {
      response = await guardedFetch(url.href, {
        method,
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        cache: "no-store",
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      if (error instanceof RefusedRequestError) throw error;
      count();
      throw new ProviderError(`${shown}: ${failureKind(error)}`);
    }
    count();
    if (response.ok || allow.includes(response.status)) {
      const data = response.status === 204 ? null : await readJson(response);
      return { status: response.status, data };
    }
    const problem = await readJson(response);
    throw new ProviderError(
      `${shown}: Mailchimp answered HTTP ${response.status}${problemSummary(problem)}`,
      response.status,
    );
  }

  return {
    counters,
    request,
    get: (path, query = {}, allow = []) =>
      request("GET", path, { query, allow }),
    post: (path, body) => request("POST", path, { body }),
    remove: (path, allow = []) => request("DELETE", path, { allow }),
  };
}

async function listAll(client, path, key, query = {}) {
  const items = [];
  const seen = new Set();
  let offset = 0;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const { data } = await client.get(path, {
      ...query,
      count: PAGE_SIZE,
      offset,
    });
    const batch = isRecord(data) ? data[key] : undefined;
    if (!Array.isArray(batch)) {
      throw new ProviderError(`unexpected answer while listing ${key}`);
    }
    for (const item of batch) {
      const id = isRecord(item) ? String(item.id) : "";
      if (!seen.has(id)) {
        seen.add(id);
        items.push(item);
      }
    }
    offset += batch.length;
    const total =
      isRecord(data) && Number.isSafeInteger(data.total_items)
        ? data.total_items
        : null;
    if (batch.length < PAGE_SIZE || (total !== null && offset >= total)) {
      return items;
    }
  }
  throw new ProviderError(`more than ${MAX_PAGES * PAGE_SIZE} ${key}`);
}

function normaliseSegment(item) {
  const id = isRecord(item) ? Number(item.id) : NaN;
  if (
    !Number.isSafeInteger(id) ||
    id <= 0 ||
    typeof item.name !== "string" ||
    typeof item.type !== "string"
  ) {
    throw new ProviderError("Mailchimp returned a segment in an unknown shape");
  }
  const options = isRecord(item.options) ? item.options : {};
  return {
    id,
    name: item.name,
    type: item.type,
    match: typeof options.match === "string" ? options.match : null,
    conditions: Array.isArray(options.conditions)
      ? options.conditions.filter(isRecord).map((condition) => ({
          condition_type: condition.condition_type,
          field: condition.field,
          op: condition.op,
          value: condition.value,
        }))
      : [],
  };
}

function normaliseCampaign(item) {
  if (!isRecord(item) || typeof item.id !== "string" || !item.id) {
    throw new ProviderError(
      "Mailchimp returned a campaign in an unknown shape",
    );
  }
  const settings = isRecord(item.settings) ? item.settings : {};
  const recipients = isRecord(item.recipients) ? item.recipients : {};
  const segmentOpts = isRecord(recipients.segment_opts)
    ? recipients.segment_opts
    : {};
  const savedId = segmentOpts.saved_segment_id;
  return {
    id: item.id,
    type: text(item.type),
    status: text(item.status),
    sendTime: parseTime(item.send_time),
    listId: text(recipients.list_id),
    savedSegmentId:
      savedId === undefined || savedId === null || savedId === ""
        ? null
        : String(savedId),
    title: text(settings.title),
    subject: text(settings.subject_line),
    preview: text(settings.preview_text),
    fromName: text(settings.from_name),
    replyTo: text(settings.reply_to),
    timewarp: settings.timewarp === true,
  };
}

async function inspectAudience(client, audienceId) {
  const list = await client.get(
    `/lists/${audienceId}`,
    { fields: "id,stats.member_count" },
    [404],
  );
  if (list.status === 404) {
    throw new ProviderError(
      "the audience named by MAILCHIMP_AUDIENCE_ID does not exist for this API key",
      404,
    );
  }
  const memberCount =
    isRecord(list.data) &&
    isRecord(list.data.stats) &&
    Number.isSafeInteger(list.data.stats.member_count)
      ? list.data.stats.member_count
      : null;
  const segments = (
    await listAll(client, `/lists/${audienceId}/segments`, "segments")
  ).map(normaliseSegment);
  const campaigns = (
    await listAll(client, "/campaigns", "campaigns", { list_id: audienceId })
  ).map(normaliseCampaign);
  return { memberCount, segments, campaigns };
}

// ── What the event needs in Mailchimp (pure) ──────────────────────────────

export function draftTitle(campaignId, emailId, sessionId = null) {
  return `${campaignId} · ${emailId}${sessionId ? ` (${sessionId})` : ""} · ${SHORT_NAMES[emailId]}`;
}

function draftLabel(draft) {
  return `${draft.emailId}${draft.sessionId ? ` (${draft.sessionId})` : ""} ${SHORT_NAMES[draft.emailId]}`;
}

function ruleText(segment) {
  return `${segment.match === "any" ? "any of" : "all of"}: ${segment.conditions
    .map(
      (condition) =>
        `${condition.op === "static_is" ? "has" : "not"} ${condition.tag}`,
    )
    .join(", ")}`;
}

/**
 * Tags, segments and drafts for one event definition.
 *
 * One session: three saved segments. Several sessions: Mailchimp's saved
 * segments take one flat list of conditions under a single any/all match,
 * so "(any seat tag) and not a buyer and not no-offer" cannot be one segment.
 * The non-buyers then become one segment per session k: seat tag k, none of
 * the earlier sessions' seat tags, no buyer tag, no no-offer tag. Together
 * they cover every registered non-buyer exactly once, and 08 and 09 get one
 * draft per such segment, so nobody receives them twice. 04-06 go to each
 * session's own seat tag.
 */
export function campaignLayout(definition) {
  const id = definition.id;
  const sessions = definition.sessions;
  const several = sessions.length > 1;
  const seatTags = sessions.map((session) => session.seatTag);
  const has = (tag) => ({ op: "static_is", tag });
  const not = (tag) => ({ op: "static_not", tag });
  const exclusions = [
    ...definition.buyerTags.map(not),
    not(definition.noOfferTag),
  ];

  const tags = [
    ...sessions.map((session) => ({
      name: session.seatTag,
      role: `seat tag, session ${session.id}`,
    })),
    { name: definition.toolkitTag, role: "toolkit tag" },
    { name: definition.noOfferTag, role: "no-offer tag" },
  ];
  const requiredTags = [
    { name: definition.exclusionTag, role: "standing exclusion tag" },
    ...definition.buyerTags.map((name) => ({ name, role: "buyer tag" })),
  ];

  const segments = [
    {
      key: "registered",
      name: `${id}: registered`,
      match: "any",
      conditions: seatTags.map(has),
    },
    {
      key: "toolkit-only",
      name: `${id}: toolkit only`,
      match: "all",
      conditions: [has(definition.toolkitTag), ...seatTags.map(not)],
    },
  ];
  if (several) {
    sessions.forEach((session, index) => {
      segments.push({
        key: `registered-non-buyers:${session.id}`,
        name: `${id}: registered non-buyers (${session.id})`,
        match: "all",
        conditions: [
          has(session.seatTag),
          ...seatTags.slice(0, index).map(not),
          ...exclusions,
        ],
      });
    });
  } else {
    segments.push({
      key: "registered-non-buyers",
      name: `${id}: registered non-buyers`,
      match: "all",
      conditions: [has(seatTags[0]), ...exclusions],
    });
  }
  for (const segment of segments) segment.rule = ruleText(segment);

  const drafts = [];
  const draft = (emailId, sessionId, target) =>
    drafts.push({
      emailId,
      sessionId,
      title: draftTitle(id, emailId, sessionId),
      target,
    });
  draft("03", null, { segment: "toolkit-only" });
  for (const session of several ? sessions : [null]) {
    for (const emailId of ["04", "05", "06"]) {
      draft(
        emailId,
        session ? session.id : null,
        session ? { tag: session.seatTag } : { segment: "registered" },
      );
    }
  }
  draft("07", null, { segment: "registered" });
  for (const emailId of ["08", "09"]) {
    if (several) {
      for (const session of sessions) {
        draft(emailId, session.id, {
          segment: `registered-non-buyers:${session.id}`,
        });
      }
    } else {
      draft(emailId, null, { segment: "registered-non-buyers" });
    }
  }
  return { several, tags, requiredTags, segments, drafts };
}

function sameRule(existing, expected, tagIds) {
  if (existing.match !== expected.match) return false;
  const wanted = expected.conditions.map((condition) =>
    tagIds.has(condition.tag)
      ? `StaticSegment|static_segment|${condition.op}|${tagIds.get(condition.tag)}`
      : null,
  );
  if (wanted.includes(null)) return false;
  const present = existing.conditions.map(
    (condition) =>
      `${condition.condition_type}|${condition.field}|${condition.op}|${String(condition.value)}`,
  );
  return sameMultiset(wanted, present);
}

/**
 * What setup would create, given an inspection. `errors` block every
 * write: a name that exists more than once, an existing object of the wrong
 * kind or with a different rule, a missing standing tag (setup never
 * creates `webinar` or `premium`; their absence suggests the wrong audience).
 */
export function planSetup(layout, snapshot) {
  const errors = [];
  const present = [];
  const tagsToCreate = [];
  const segmentsToCreate = [];
  const tagIds = new Map();
  const named = (name) =>
    snapshot.segments.filter((segment) => segment.name === name);
  const caseTwin = (name) =>
    snapshot.segments.some(
      (segment) =>
        segment.name !== name &&
        segment.name.toLowerCase() === name.toLowerCase(),
    );

  for (const tag of layout.requiredTags) {
    const found = named(tag.name);
    if (found.length === 0) {
      errors.push(
        `the ${tag.role} ${tag.name} is missing; setup never creates it (is MAILCHIMP_AUDIENCE_ID BF's audience?)`,
      );
    } else if (found.length > 1) {
      errors.push(`${tag.name} exists ${found.length} times`);
    } else if (found[0].type !== "static") {
      errors.push(`${tag.name} exists but is not a tag`);
    } else {
      tagIds.set(tag.name, found[0].id);
      present.push(`${tag.role} ${tag.name}`);
    }
  }
  for (const tag of layout.tags) {
    const found = named(tag.name);
    if (found.length === 0) {
      if (caseTwin(tag.name)) {
        errors.push(
          `a tag or segment differing from ${tag.name} only in letter case exists`,
        );
      } else {
        tagsToCreate.push(tag);
      }
    } else if (found.length > 1) {
      errors.push(`${tag.name} exists ${found.length} times`);
    } else if (found[0].type !== "static") {
      errors.push(`${tag.name} exists but is not a tag`);
    } else {
      tagIds.set(tag.name, found[0].id);
      present.push(`${tag.role} ${tag.name}`);
    }
  }
  for (const segment of layout.segments) {
    const found = named(segment.name);
    if (found.length === 0) {
      if (caseTwin(segment.name)) {
        errors.push(
          `a segment differing from "${segment.name}" only in letter case exists`,
        );
      } else {
        segmentsToCreate.push(segment);
      }
    } else if (found.length > 1) {
      errors.push(`"${segment.name}" exists ${found.length} times`);
    } else if (found[0].type !== "saved") {
      errors.push(`"${segment.name}" exists but is not a saved segment`);
    } else if (!sameRule(found[0], segment, tagIds)) {
      errors.push(
        `"${segment.name}" exists with a different rule (expected ${segment.rule})`,
      );
    } else {
      present.push(`segment "${segment.name}"`);
    }
  }
  return { errors, present, tagsToCreate, segmentsToCreate, tagIds };
}

function resolveTargetId(draft, layout, snapshot) {
  if (draft.target.tag) {
    const tags = snapshot.segments.filter(
      (segment) =>
        segment.name === draft.target.tag && segment.type === "static",
    );
    return tags.length === 1 ? tags[0].id : null;
  }
  const wanted = layout.segments.find(
    (segment) => segment.key === draft.target.segment,
  );
  const found = wanted
    ? snapshot.segments.filter(
        (segment) => segment.name === wanted.name && segment.type === "saved",
      )
    : [];
  return found.length === 1 ? found[0].id : null;
}

function targetLabel(draft, layout) {
  if (draft.target.tag) return `tag ${draft.target.tag}`;
  const segment = layout.segments.find(
    (item) => item.key === draft.target.segment,
  );
  return `segment "${segment ? segment.name : draft.target.segment}"`;
}

function recipientIssues(campaign, targetId, audienceId) {
  const issues = [];
  if (campaign.type !== "regular") issues.push("is not a regular campaign");
  if (campaign.listId !== audienceId) {
    issues.push("is addressed to another audience");
  }
  if (targetId === null || campaign.savedSegmentId !== String(targetId)) {
    issues.push("is not addressed to its segment");
  }
  return issues;
}

/** What drafts would create; `errors` block every write. */
export function planDrafts(layout, snapshot, audienceId) {
  const setup = planSetup(layout, snapshot);
  const errors = [...setup.errors];
  if (setup.tagsToCreate.length > 0 || setup.segmentsToCreate.length > 0) {
    errors.push(
      "the event's tags and segments are not all in place: run setup --confirm first",
    );
  }
  const present = [];
  const toCreate = [];
  for (const draft of layout.drafts) {
    const found = snapshot.campaigns.filter(
      (campaign) => campaign.title === draft.title,
    );
    const targetId = resolveTargetId(draft, layout, snapshot);
    if (found.length > 1) {
      errors.push(`"${draft.title}" exists ${found.length} times`);
    } else if (found.length === 1) {
      const issues = recipientIssues(found[0], targetId, audienceId);
      if (issues.length > 0) {
        errors.push(`"${draft.title}" exists but ${issues.join(" and ")}`);
      } else {
        present.push({ draft, campaign: found[0] });
      }
    } else if (targetId !== null) {
      toCreate.push({ draft, targetId });
    }
  }
  return { errors, present, toCreate };
}

/** An empty, unscheduled regular campaign with placeholders to replace. */
export function draftBody(draft, targetId, audienceId) {
  return {
    type: "regular",
    recipients: {
      list_id: audienceId,
      segment_opts: { saved_segment_id: targetId },
    },
    settings: {
      title: draft.title,
      subject_line: `[PENDING subject: ${draft.emailId} ${SHORT_NAMES[draft.emailId]}]`,
      preview_text: "[PENDING preview text]",
      from_name: "[PENDING sender name]",
    },
  };
}

// ── Draft bodies (pure) ───────────────────────────────────────────────────

const PENDING = /\[\s*pending\b/i;
const TYPED_NAME =
  /<<\s*first[\s_]*name\s*>>|\{\{\s*first[\s_]*name\s*\}\}|\[\s*first[\s_]*name\s*\]|\*\|\s*(?:first_?name|name)\s*\|\*/i;
const FNAME_TAG = /\*\|FNAME\|\*/i;
const GREETING = /(?:^|[\s>("'“])(?:hi|hello|hey|dear)\b/i;
const MERGE_TAGS = /\*\|[^|*\s]{1,60}\|\*/g;
const MERGE_TAG_ONLY = /^\*\|[^|*\s]{1,60}\|\*$/;
const TEXT_URLS = /\bhttps?:\/\/[^\s"'<>]+/gi;
const ANCHORS =
  /<(?:a|area)\b[^>]*?\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi;
const NAMED_ENTITIES = Object.freeze({
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
});

function decodeEntities(value) {
  return value.replace(
    /&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi,
    (whole, name) => {
      if (name[0] === "#") {
        const code =
          name[1] === "x" || name[1] === "X"
            ? Number.parseInt(name.slice(2), 16)
            : Number.parseInt(name.slice(1), 10);
        return Number.isInteger(code) && code > 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : whole;
      }
      return NAMED_ENTITIES[name.toLowerCase()] ?? whole;
    },
  );
}

function visibleText(html) {
  return decodeEntities(
    html
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<(script|style|head)\b[\s\S]*?<\/\1\s*>/gi, " ")
      .replace(/<[^>]*>/g, " "),
  )
    .replace(/\s+/g, " ")
    .trim();
}

function anchorHrefs(html) {
  return [...html.matchAll(ANCHORS)].map((match) =>
    decodeEntities(match[1] ?? match[2] ?? match[3] ?? "").trim(),
  );
}

function textUrls(value) {
  return [...value.matchAll(TEXT_URLS)].map((match) =>
    match[0].replace(/[.,;:!?)\]}'"]+$/, ""),
  );
}

function isUnder(host, roots) {
  return roots.some((root) => host === root || host.endsWith(`.${root}`));
}

/** True when `root` (or a subdomain) appears as a host name in the text. */
function mentionsHost(value, root) {
  const haystack = value.toLowerCase();
  const hostCharacter = /[a-z0-9-]/;
  let index = haystack.indexOf(root);
  while (index !== -1) {
    const before = index === 0 ? "" : haystack[index - 1];
    const after = haystack[index + root.length] ?? "";
    if (
      !hostCharacter.test(after) &&
      (before === "" || before === "." || !hostCharacter.test(before))
    ) {
      return true;
    }
    index = haystack.indexOf(root, index + 1);
  }
  return false;
}

function linkHint(definition, draft, path) {
  if (definition.sessions.length === 1) return path;
  return `${path}?session=${draft.sessionId ?? "<session>"}`;
}

function expectedLinks(definition, draft, path) {
  if (definition.sessions.length === 1) {
    return new Set([`${EMAIL_LINK_ORIGIN}${path}`]);
  }
  const ids = draft.sessionId
    ? [draft.sessionId]
    : definition.sessions.map((session) => session.id);
  return new Set(
    ids.map(
      (id) => `${EMAIL_LINK_ORIGIN}${path}?session=${encodeURIComponent(id)}`,
    ),
  );
}

/**
 * The expectations for one draft's links. `joinPath` and `calendarPath` are
 * JOIN_PATH and CALENDAR_PATH from src/lib/webinar-campaign/calendar.ts;
 * `replayHosts` holds the configured replay address's host, if any.
 */
export function contentContext(
  definition,
  draft,
  { strict = false, replayHosts = [], joinPath, calendarPath },
) {
  if (typeof joinPath !== "string" || typeof calendarPath !== "string") {
    throw new TypeError("contentContext needs joinPath and calendarPath");
  }
  return {
    strict,
    meetingHosts: [...definition.meetingHosts, ...EXTRA_MEETING_HOSTS],
    replayHosts: new Set(replayHosts),
    joinPath,
    calendarPath,
    joinUrls: expectedLinks(definition, draft, joinPath),
    calendarUrls: expectedLinks(definition, draft, calendarPath),
    joinHint: linkHint(definition, draft, joinPath),
    calendarHint: linkHint(definition, draft, calendarPath),
  };
}

function classifyLink(raw, context) {
  const href = raw.trim();
  if (!href || href.startsWith("#") || href.startsWith("*|")) return null;
  if (MERGE_TAG_ONLY.test(href)) return null;
  if (/^mailto:/i.test(href)) {
    const address = href.slice("mailto:".length).split("?")[0];
    const domain = (address.split("@").pop() ?? "").toLowerCase();
    return domain === BF_MAIL_DOMAIN || domain.endsWith(`.${BF_MAIL_DOMAIN}`)
      ? null
      : {
          level: "problem",
          message: `a mailto link to an address outside ${BF_MAIL_DOMAIN}`,
        };
  }
  let url;
  try {
    url = new URL(href.startsWith("//") ? `https:${href}` : href);
  } catch {
    return {
      level: "problem",
      message: "a link that is not a full https:// address",
    };
  }
  const host = url.hostname.toLowerCase();
  if (isUnder(host, context.meetingHosts)) {
    return { level: "problem", message: MESSAGES.meeting };
  }
  if (isUnder(host, PREVIEW_HOSTS)) {
    return { level: "problem", message: MESSAGES.preview };
  }
  if (url.protocol !== "https:") {
    return {
      level: "problem",
      message:
        url.protocol === "http:"
          ? "an http:// link: use https://"
          : "a link that is not a web address",
    };
  }
  if (host !== EMAIL_LINK_HOST) {
    return context.replayHosts.has(host)
      ? null
      : { level: "problem", message: `a link to another site (${host})` };
  }
  const path = url.pathname.toLowerCase();
  const exact = `${url.origin}${url.pathname}${url.search}`;
  if (/^\/webinar(?:\/|$)/.test(path)) {
    return {
      level: "problem",
      message: "a link to the ended October page (/webinar)",
    };
  }
  if (path.startsWith(context.joinPath) || /(?:^|\/)join(?:\/|$)/.test(path)) {
    if (url.hash || !context.joinUrls.has(exact)) {
      return {
        level: "problem",
        message: `a joining link that is not the stable BF join link (${context.joinHint})`,
      };
    }
  } else if (path.startsWith(context.calendarPath)) {
    if (url.hash || !context.calendarUrls.has(exact)) {
      return {
        level: "problem",
        message: `a calendar link that is not the BF calendar file (${context.calendarHint})`,
      };
    }
  }
  return null;
}

/**
 * Scans one draft body (Mailchimp's html and plain_text) and returns
 * findings `{ level: "problem" | "warning" | "info", message }`. Messages
 * name hosts at most, never a full address.
 */
export function scanDraftContent(content, context) {
  const findings = [];
  const add = (level, message) => {
    if (!findings.some((finding) => finding.message === message)) {
      findings.push({ level, message });
    }
  };
  const html = text(content?.html);
  const plain = text(content?.plainText);
  const everything = `${decodeEntities(html)}\n${plain}`;
  const visible = visibleText(html);

  if (PENDING.test(everything)) add("problem", MESSAGES.pendingBody);
  if (TYPED_NAME.test(everything)) add("problem", MESSAGES.typedName);
  for (const root of context.meetingHosts) {
    if (mentionsHost(everything, root)) add("problem", MESSAGES.meeting);
  }
  for (const root of PREVIEW_HOSTS) {
    if (mentionsHost(everything, root)) add("problem", MESSAGES.preview);
  }
  const links = [
    ...anchorHrefs(html),
    ...textUrls(visible),
    ...textUrls(plain),
  ];
  for (const link of links) {
    const finding = classifyLink(link, context);
    if (finding) add(finding.level, finding.message);
  }
  const words = `${visible} ${plain}`.replace(MERGE_TAGS, " ").trim();
  if (!words) {
    add(context.strict ? "problem" : "info", MESSAGES.empty);
  } else if (
    context.strict &&
    GREETING.test(`${visible}\n${plain}`) &&
    !FNAME_TAG.test(everything)
  ) {
    add("problem", MESSAGES.greeting);
  }
  return findings;
}

// ── Mode helpers ──────────────────────────────────────────────────────────

function createFindings(out) {
  const labels = {
    ok: "ok     ",
    info: "info   ",
    warning: "WARNING",
    problem: "PROBLEM",
  };
  const counts = { ok: 0, info: 0, warning: 0, problem: 0 };
  const list = [];
  const add = (level, subject, message, area = subject) => {
    counts[level] += 1;
    list.push({ level, subject, message, area });
    out.line(`  ${labels[level]}  ${subject}: ${message}`);
  };
  return {
    add,
    ok: (subject, message, area) => add("ok", subject, message, area),
    info: (subject, message, area) => add("info", subject, message, area),
    warn: (subject, message, area) => add("warning", subject, message, area),
    problem: (subject, message, area) => add("problem", subject, message, area),
    counts,
    list,
  };
}

function requireMailchimp(ctx) {
  const settings = ctx.mods.audience().readMailchimpSettings(ctx.env);
  if (!settings) {
    ctx.out.line(
      "Mailchimp settings are missing or malformed: set MAILCHIMP_API_KEY and MAILCHIMP_AUDIENCE_ID in this terminal (and MAILCHIMP_SERVER_PREFIX when the key has no data-centre suffix). Values are never printed.",
    );
  }
  return settings;
}

function openClient(ctx, settings, profile, extra = {}) {
  const guardedFetch = createGuardedFetch({
    fetch: ctx.fetch,
    settings,
    routes: PROFILES[profile],
    memberHashes: extra.memberHashes ?? null,
    memberTags: extra.memberTags ?? null,
  });
  return {
    client: createMailchimpClient({ settings, fetch: guardedFetch }),
    guardedFetch,
  };
}

/**
 * Problems with the definition itself (tags, session ids, duration...),
 * from config.ts's own rules: they are checked with stand-in settings, and
 * only the "campaign definition:" problems are kept. Approval is separate.
 */
function definitionIssues(mods, definition) {
  const issues = [];
  if (!EVENT_ID.test(definition.id)) {
    issues.push(
      "campaign definition: the event ID must be lower-case letters, digits and dashes",
    );
  }
  if (definition.sessions.length === 0) {
    return [...issues, "campaign definition: no sessions"];
  }
  const env = {};
  const host = definition.meetingHosts[0] ?? "zoom.us";
  definition.sessions.forEach((session, index) => {
    env[session.startsAtSetting] = new Date(
      Date.UTC(2100, 0, 1 + index, 8, 0),
    ).toISOString();
    env[session.meetingUrlSetting] = `https://${host}/j/0`;
  });
  const result = mods.config.readCampaignConfig(env, {
    ...definition,
    approved: true,
  });
  if (result.kind === "invalid") {
    issues.push(
      ...result.problems.filter((problem) =>
        problem.startsWith("campaign definition:"),
      ),
    );
  }
  return issues;
}

function writeRefusal(definition) {
  return definition.approved
    ? null
    : "the event facts are pending approval (CAMPAIGN.approved is false in src/lib/webinar-campaign/campaign.ts)";
}

function settingNames(definition, SETTINGS) {
  const names = [];
  for (const session of definition.sessions) {
    names.push(session.startsAtSetting, session.meetingUrlSetting);
  }
  names.push(SETTINGS.replayUrl, SETTINGS.offerEndsAt, SETTINGS.offerCode);
  return [...new Set(names)];
}

function firstStartSetting(definition) {
  return definition.sessions[0]?.startsAtSetting ?? "the start setting";
}

function formatter(mods, definition) {
  const { timing } = mods;
  const zone = definition.timeZone;
  const label = definition.timeZoneLabel;
  return (date) =>
    `${timing.formatLocalDate(date, zone)} ${timing.formatLocalTime(date, zone)} ${label} (${utcText(date)})`;
}

// ── config-check and plan: no network ─────────────────────────────────────

function reportPlanProblems(ctx, campaign, label) {
  const { timing } = ctx.mods;
  const plan = timing.emailPlan(campaign);
  const problems = timing.planProblems(campaign, plan, ctx.now());
  ctx.out.line(
    `  ${label}: ${plan.length} emails, ${problems.length ? `${problems.length} problem(s)` : "no problems"}`,
  );
  for (const problem of problems) ctx.out.line(`  - ${problem}`);
  return problems;
}

function modeConfigCheck(ctx) {
  const { out, mods, env, definition } = ctx;
  out.line(
    "config-check: reads this terminal's settings, contacts nothing, prints setting names only",
  );
  for (const name of settingNames(definition, mods.campaign.SETTINGS)) {
    out.line(`  ${name}: ${text(env[name]).trim() ? "set" : "not set"}`);
  }
  const config = mods.config.readCampaignConfig(env, definition);
  if (config.kind === "dormant") {
    out.line(
      `config-check: dormant - ${firstStartSetting(definition)} is not set, so the campaign is off (every new address answers 404)`,
    );
    return { code: 0 };
  }
  if (config.kind === "invalid") {
    out.line("config-check: invalid");
    for (const problem of config.problems) out.line(`  - ${problem}`);
    if (!definition.approved) {
      const preview = mods.config.readCampaignConfig(env, {
        ...definition,
        approved: true,
      });
      if (preview.kind === "ready") {
        out.line(
          "  Apart from the pending approval, these settings are valid.",
        );
        reportPlanProblems(ctx, preview.campaign, "email plan (preview)");
      }
    }
    return { code: 1 };
  }
  out.line("config-check: ready");
  const problems = reportPlanProblems(ctx, config.campaign, "email plan");
  return { code: problems.length > 0 ? 1 : 0 };
}

function audienceText(email, definition) {
  const id = definition.id;
  switch (email.audience) {
    case "session-seat": {
      const session = definition.sessions.find(
        (item) => item.id === email.sessionId,
      );
      return `the tag ${session ? session.seatTag : "(unknown)"}`;
    }
    case "registered":
      return `segment "${id}: registered"`;
    case "toolkit-only":
      return `segment "${id}: toolkit only"`;
    case "registered-non-buyers":
      return definition.sessions.length > 1
        ? `segments "${id}: registered non-buyers (<session>)", one draft each`
        : `segment "${id}: registered non-buyers"`;
    default:
      return String(email.audience);
  }
}

function modePlan(ctx) {
  const { out, mods, env, definition } = ctx;
  const config = mods.config.readCampaignConfig(env, definition);
  let campaign = config.kind === "ready" ? config.campaign : null;
  let preview = false;
  if (!campaign && config.kind === "invalid" && !definition.approved) {
    const candidate = mods.config.readCampaignConfig(env, {
      ...definition,
      approved: true,
    });
    if (candidate.kind === "ready") {
      campaign = candidate.campaign;
      preview = true;
    }
  }
  if (!campaign) {
    if (config.kind === "dormant") {
      out.line(
        `plan: nothing to plan - ${firstStartSetting(definition)} is not set in this terminal (see config-check)`,
      );
    } else {
      out.line("plan: the settings in this terminal are invalid:");
      for (const problem of config.problems) out.line(`  - ${problem}`);
    }
    return { code: 1 };
  }
  const { timing } = mods;
  const when = formatter(mods, definition);
  const zone = definition.timeZone;
  out.line(
    `plan: event ${definition.id}, ${campaign.sessions.length === 1 ? "one session" : `${campaign.sessions.length} sessions`}, times in ${definition.timeZoneLabel} (${zone}) with UTC in brackets`,
  );
  if (preview) {
    out.line(
      "PREVIEW: the event facts are pending approval, so these are the code's placeholder names and the campaign cannot switch on yet",
    );
  }
  for (const session of campaign.sessions) {
    out.line(
      `session ${session.id}: starts ${when(session.startsAt)}, ends ${timing.formatLocalTime(session.endsAt, zone)} ${definition.timeZoneLabel}`,
    );
  }
  const plan = timing.emailPlan(campaign);
  for (const email of plan) {
    const id = `${email.id}${email.sessionId ? ` (${email.sessionId})` : ""}`;
    if (email.kind === "flow") {
      out.line(
        `${id.padEnd(9)} journey   immediately when the tag ${email.triggerTag} is first added (you build this journey in Mailchimp)`,
      );
      continue;
    }
    const rule = `${email.rule.charAt(0).toLowerCase()}${email.rule.slice(1)}`;
    out.line(
      `${id.padEnd(9)} campaign  ${when(email.sendAt)}${email.holdUntilReplay ? ", held until the replay is ready" : ""}`,
    );
    out.line(
      `${"".padEnd(20)}to ${audienceText(email, definition)}; rule: ${rule}`,
    );
  }
  if (!campaign.offer) {
    out.line(
      `08, 09    not planned: there is no offer (${mods.campaign.SETTINGS.offerEndsAt} is not set)`,
    );
  }
  const problems = timing.planProblems(campaign, plan, ctx.now());
  out.line(`plan problems now: ${problems.length ? problems.length : "none"}`);
  for (const problem of problems) out.line(`  - ${problem}`);
  return { code: 0 };
}

// ── setup and drafts: inspect, then create only what is missing ───────────

function stopForDefinition(ctx, mode) {
  const issues = definitionIssues(ctx.mods, ctx.definition);
  for (const issue of issues) ctx.out.line(`  PROBLEM  ${issue}`);
  if (issues.length > 0) {
    ctx.out.line(
      `${mode}: stopped - the event definition in the code is not usable; nothing was written`,
    );
  }
  return issues.length > 0;
}

async function modeSetup(ctx) {
  const { out, args, definition } = ctx;
  out.line(
    `setup: ${args.confirm ? "creating what is missing" : "dry run, nothing is written (add --confirm to create)"}`,
  );
  if (stopForDefinition(ctx, "setup")) return { code: 1 };
  const refusal = writeRefusal(definition);
  if (refusal) {
    out.line(
      `  WARNING  ${refusal}: the names below are placeholders and --confirm is refused`,
    );
  }
  const settings = requireMailchimp(ctx);
  if (!settings) return { code: 1 };
  const writing = args.confirm && !refusal;
  const { client } = openClient(ctx, settings, writing ? "setup" : "read");
  const audienceId = settings.audienceId;
  const layout = campaignLayout(definition);
  const plan = planSetup(layout, await inspectAudience(client, audienceId));

  for (const line of plan.present) out.line(`  ok       ${line}`);
  const verb = writing ? "create      " : "would create";
  for (const tag of plan.tagsToCreate) {
    out.line(`  ${verb} tag ${tag.name} (${tag.role})`);
  }
  for (const segment of plan.segmentsToCreate) {
    out.line(`  ${verb} segment "${segment.name}" (${segment.rule})`);
  }
  if (layout.several) {
    out.line(
      `  note     with ${definition.sessions.length} sessions, "registered non-buyers" is one segment per session (seat tag, no earlier session's seat tag, no buyer or no-offer tag), so every registered non-buyer is in exactly one`,
    );
  }
  for (const error of plan.errors) out.line(`  PROBLEM  ${error}`);
  if (plan.errors.length > 0) {
    out.line(
      "setup: stopped before writing - fix the problems above in Mailchimp, then run setup again; nothing was written",
    );
    return { code: 1 };
  }
  const tagCount = plan.tagsToCreate.length;
  const segmentCount = plan.segmentsToCreate.length;
  if (!args.confirm) {
    out.line(
      `setup: dry run - would create ${tagCount} tag(s) and ${segmentCount} segment(s); writes: 0`,
    );
    return { code: 0 };
  }
  if (refusal) {
    out.line(`setup: refused - ${refusal}; nothing was written`);
    return { code: 1 };
  }
  if (tagCount + segmentCount === 0) {
    out.line("setup: everything is already in place; writes: 0");
    return { code: 0 };
  }

  const tagIds = new Map(plan.tagIds);
  for (const tag of plan.tagsToCreate) {
    const { data } = await client.post(`/lists/${audienceId}/segments`, {
      name: tag.name,
      static_segment: [],
    });
    const created = normaliseSegment(data);
    if (created.name !== tag.name || created.type !== "static") {
      throw new ProviderError(`Mailchimp did not confirm the tag ${tag.name}`);
    }
    tagIds.set(tag.name, created.id);
    out.line(`  created  tag ${tag.name}`);
  }
  for (const segment of plan.segmentsToCreate) {
    const conditions = segment.conditions.map((condition) => ({
      condition_type: "StaticSegment",
      field: "static_segment",
      op: condition.op,
      value: tagIds.get(condition.tag),
    }));
    if (
      !conditions.every((condition) => Number.isSafeInteger(condition.value))
    ) {
      throw new ProviderError(`a tag used by "${segment.name}" has no id`);
    }
    const { data } = await client.post(`/lists/${audienceId}/segments`, {
      name: segment.name,
      options: { match: segment.match, conditions },
    });
    const created = normaliseSegment(data);
    if (created.name !== segment.name || created.type !== "saved") {
      throw new ProviderError(
        `Mailchimp did not confirm the segment "${segment.name}"`,
      );
    }
    out.line(`  created  segment "${segment.name}"`);
  }

  const after = planSetup(layout, await inspectAudience(client, audienceId));
  for (const error of after.errors)
    out.line(`  PROBLEM  after writing: ${error}`);
  const missing = after.tagsToCreate.length + after.segmentsToCreate.length;
  if (missing > 0)
    out.line(`  PROBLEM  after writing: ${missing} object(s) still missing`);
  if (after.errors.length > 0 || missing > 0) {
    out.line(
      `setup: the re-inspection found problems; writes: ${client.counters.writes}`,
    );
    return { code: 1 };
  }
  out.line(
    `setup: done - created ${tagCount} tag(s) and ${segmentCount} segment(s), re-inspected, no duplicates; writes: ${client.counters.writes}`,
  );
  return { code: 0 };
}

async function modeDrafts(ctx) {
  const { out, args, definition } = ctx;
  out.line(
    `drafts: ${args.confirm ? "creating the missing drafts" : "dry run, nothing is written (add --confirm to create)"}`,
  );
  if (stopForDefinition(ctx, "drafts")) return { code: 1 };
  const refusal = writeRefusal(definition);
  if (refusal) {
    out.line(
      `  WARNING  ${refusal}: the titles below are placeholders and --confirm is refused`,
    );
  }
  const settings = requireMailchimp(ctx);
  if (!settings) return { code: 1 };
  const writing = args.confirm && !refusal;
  const { client } = openClient(ctx, settings, writing ? "drafts" : "read");
  const audienceId = settings.audienceId;
  const layout = campaignLayout(definition);
  const plan = planDrafts(
    layout,
    await inspectAudience(client, audienceId),
    audienceId,
  );

  for (const { draft, campaign } of plan.present) {
    out.line(
      `  ok       ${draft.title}: already there (campaign ${campaign.id}, status ${campaign.status}), left untouched`,
    );
  }
  const verb = writing ? "create      " : "would create";
  for (const { draft } of plan.toCreate) {
    out.line(`  ${verb} ${draft.title} -> ${targetLabel(draft, layout)}`);
  }
  for (const error of plan.errors) out.line(`  PROBLEM  ${error}`);
  if (plan.errors.length > 0) {
    out.line(
      "drafts: stopped before writing - fix the problems above, then run drafts again; nothing was written",
    );
    return { code: 1 };
  }
  if (!args.confirm) {
    out.line(
      `drafts: dry run - would create ${plan.toCreate.length} empty, unscheduled draft(s); writes: 0`,
    );
    return { code: 0 };
  }
  if (refusal) {
    out.line(`drafts: refused - ${refusal}; nothing was written`);
    return { code: 1 };
  }
  if (plan.toCreate.length === 0) {
    out.line("drafts: every draft is already there; writes: 0");
    return { code: 0 };
  }
  for (const { draft, targetId } of plan.toCreate) {
    const { data } = await client.post(
      "/campaigns",
      draftBody(draft, targetId, audienceId),
    );
    const created = normaliseCampaign(data);
    if (created.title !== draft.title || created.status !== "save") {
      throw new ProviderError(
        `Mailchimp did not confirm the draft ${draft.title}`,
      );
    }
    out.line(`  created  ${draft.title} (campaign ${created.id}, unscheduled)`);
  }
  const after = planDrafts(
    layout,
    await inspectAudience(client, audienceId),
    audienceId,
  );
  for (const error of after.errors)
    out.line(`  PROBLEM  after writing: ${error}`);
  if (after.errors.length > 0 || after.toCreate.length > 0) {
    out.line(
      `drafts: the re-inspection found problems; writes: ${client.counters.writes}`,
    );
    return { code: 1 };
  }
  out.line(
    `drafts: done - created ${plan.toCreate.length} empty draft(s); nothing was scheduled or sent; writes: ${client.counters.writes}`,
  );
  return { code: 0 };
}

// ── check and launch-check: read-only ─────────────────────────────────────

function offsetMinutes(timing, instant, zone) {
  const whole = Math.floor(instant.getTime() / 1000) * 1000;
  const parts = timing.zonedParts(new Date(whole), zone);
  const wall = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  return Math.round((wall - whole) / 60_000);
}

function sameOffsets(timing, zoneA, zoneB, instants) {
  try {
    return instants.every(
      (instant) =>
        offsetMinutes(timing, instant, zoneA) ===
        offsetMinutes(timing, instant, zoneB),
    );
  } catch {
    return false;
  }
}

function accountFindings(findings, account, context) {
  const { definition, strict, timing, instants } = context;
  const zone = isRecord(account) ? text(account.account_timezone) : "";
  const planType = isRecord(account) ? text(account.pricing_plan_type) : "";
  const shownZone = /^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){0,2}$/.test(zone)
    ? zone
    : "an unrecognised zone";
  const label = definition.timeZoneLabel;
  if (!zone) {
    findings.warn(
      "account",
      "Mailchimp did not say which time zone the account uses",
    );
  } else if (zone === definition.timeZone) {
    findings.ok("account", `time zone ${zone}, the event's own (${label})`);
  } else if (sameOffsets(timing, zone, definition.timeZone, instants)) {
    findings.warn(
      "account",
      `time zone ${shownZone}, not ${definition.timeZone}: the clock matches ${label} on the planned dates, but check before scheduling`,
    );
  } else {
    findings.warn(
      "account",
      `time zone ${shownZone}, not ${definition.timeZone}: Mailchimp shows times in that zone, so convert from ${label} when scheduling`,
    );
  }
  if (planType === "monthly") {
    findings.ok("account", "plan type monthly (can schedule campaigns)");
  } else if (planType === "pay_as_you_go") {
    findings.info(
      "account",
      "plan type pay as you go: confirm in Mailchimp that it can schedule campaigns",
    );
  } else if (planType === "forever_free") {
    findings[strict ? "problem" : "warn"](
      "account",
      "plan type Free: the Free plan cannot schedule campaigns",
    );
  } else {
    findings.warn(
      "account",
      "plan type unknown: confirm in Mailchimp that it can schedule campaigns",
    );
  }
}

function settingsFindings(findings, subject, campaign, strict) {
  const fields = [
    ["subject", campaign.subject, true],
    ["preview text", campaign.preview, false],
    ["sender name", campaign.fromName, true],
  ];
  for (const [label, value, required] of fields) {
    if (PENDING.test(value)) {
      findings.problem(
        subject,
        `the ${label} still holds a [PENDING ...] placeholder`,
        "settings",
      );
    } else if (!value.trim()) {
      findings[strict && required ? "problem" : "warn"](
        subject,
        `the ${label} is empty`,
        "settings",
      );
    }
  }
  if (!campaign.replyTo.trim()) {
    findings[strict ? "problem" : "warn"](
      subject,
      "no reply-to address (Mailchimp needs one to send)",
      "settings",
    );
  } else if (
    !campaign.replyTo.trim().toLowerCase().endsWith(`@${BF_MAIL_DOMAIN}`)
  ) {
    findings.warn(
      subject,
      `the reply-to address is not on ${BF_MAIL_DOMAIN}`,
      "settings",
    );
  }
  if (campaign.timewarp) {
    findings.problem(
      subject,
      "Timewarp is on: it would send at each reader's local time, not the planned time",
      "settings",
    );
  }
}

function plannedSendFor(plan, draft) {
  const campaigns = plan.filter((email) => email.kind === "campaign");
  const exact = campaigns.find(
    (email) =>
      email.id === draft.emailId && email.sessionId === draft.sessionId,
  );
  const shared = campaigns.find(
    (email) => email.id === draft.emailId && email.sessionId === null,
  );
  return (exact ?? shared)?.sendAt ?? null;
}

function scheduleFindings(findings, subject, draft, campaign, context) {
  const { plan, resolved, strict, when } = context;
  const live = LIVE_STATUSES.has(campaign.status);
  if (!plan) {
    findings.info(
      subject,
      campaign.status === "save"
        ? "not scheduled"
        : `status ${campaign.status}${campaign.sendTime ? ` for ${when(campaign.sendTime)}` : ""}`,
      "schedule",
    );
    return;
  }
  const planned = plannedSendFor(plan, draft);
  if (!planned) {
    if (live) {
      findings.problem(
        subject,
        `status ${campaign.status}, but the plan has no such email (there is no offer)`,
        "schedule",
      );
    } else {
      findings.ok(
        subject,
        "not scheduled: the plan has no such email (there is no offer)",
        "schedule",
      );
    }
    return;
  }
  if (campaign.status === "save") {
    if (draft.emailId === "07" && !resolved.replayUrl) {
      findings.warn(
        subject,
        `held until the replay is ready (H2); planned for ${when(planned)}`,
        "schedule",
      );
    } else {
      findings[strict ? "problem" : "info"](
        subject,
        `not scheduled yet; planned for ${when(planned)}`,
        "schedule",
      );
    }
    return;
  }
  if (!live) {
    findings.problem(subject, `status ${campaign.status}`, "schedule");
    return;
  }
  if (!campaign.sendTime) {
    findings.problem(
      subject,
      `status ${campaign.status} without a send time`,
      "schedule",
    );
    return;
  }
  if (sameMinute(campaign.sendTime, planned)) {
    findings.ok(
      subject,
      `${campaign.status} for ${when(planned)}, as planned`,
      "schedule",
    );
  } else if (draft.emailId === "07" && campaign.sendTime > planned) {
    findings.warn(
      subject,
      `${campaign.status} for ${when(campaign.sendTime)}, later than planned (${when(planned)}): allowed when the replay came late, if it still goes before 08`,
      "schedule",
    );
  } else {
    findings.problem(
      subject,
      `${campaign.status} for ${when(campaign.sendTime)}, but planned for ${when(planned)}`,
      "schedule",
    );
  }
}

async function modeCheck(ctx, strict) {
  const { out, mods, definition } = ctx;
  const name = strict ? "launch-check" : "check";
  out.line(
    `${name}: read-only${strict ? ", strict: any problem fails it" : ""}`,
  );
  const findings = createFindings(out);
  const { timing } = mods;
  const layout = campaignLayout(definition);
  const when = (date) => formatter(mods, definition)(date);
  const done = (code) => ({ code, findings: findings.list });

  if (!definition.approved) {
    findings.warn(
      "event",
      "the event facts are pending approval: the names below are the code's placeholders",
    );
  }
  for (const issue of definitionIssues(mods, definition)) {
    findings.problem("event", issue);
  }

  const config = mods.config.readCampaignConfig(ctx.env, definition);
  let resolved = null;
  let plan = null;
  if (config.kind === "ready") {
    resolved = config.campaign;
    plan = timing.emailPlan(resolved);
    const problems = timing.planProblems(resolved, plan, ctx.now());
    if (problems.length === 0) {
      findings.ok("settings", "ready, and the email plan has no problems");
    }
    for (const problem of problems) {
      findings[strict ? "problem" : "warn"]("email plan", problem);
    }
  } else if (config.kind === "dormant") {
    findings[strict ? "problem" : "info"](
      "settings",
      `dormant: ${firstStartSetting(definition)} is not set in this terminal, so the campaign counts as off`,
    );
  } else {
    for (const problem of config.problems) {
      findings[strict ? "problem" : "warn"]("settings", problem);
    }
  }

  const settings = requireMailchimp(ctx);
  if (!settings) return done(1);
  const { client } = openClient(ctx, settings, "read");
  const audienceId = settings.audienceId;

  const root = await client.get("/", {
    fields: "account_timezone,pricing_plan_type",
  });
  const instants = plan
    ? plan.filter((email) => email.sendAt).map((email) => email.sendAt)
    : [ctx.now()];
  accountFindings(findings, root.data, {
    definition,
    strict,
    timing,
    instants,
  });

  const snapshot = await inspectAudience(client, audienceId);
  findings.ok(
    "audience",
    `found${snapshot.memberCount === null ? "" : `, ${snapshot.memberCount} subscribed contacts`}`,
  );

  const setup = planSetup(layout, snapshot);
  for (const line of setup.present) findings.ok("setup", line);
  for (const tag of setup.tagsToCreate) {
    findings.problem("tags", `${tag.name} (${tag.role}) is missing: run setup`);
  }
  for (const segment of setup.segmentsToCreate) {
    findings.problem("segments", `"${segment.name}" is missing: run setup`);
  }
  for (const error of setup.errors) findings.problem("setup", error);

  const calendar = mods.calendar();
  if (
    typeof calendar.JOIN_PATH !== "string" ||
    typeof calendar.CALENDAR_PATH !== "string"
  ) {
    throw new UsageError(
      "calendar.ts no longer exports JOIN_PATH and CALENDAR_PATH",
    );
  }
  const replayHosts = resolved?.replayUrl
    ? [new URL(resolved.replayUrl).hostname.toLowerCase()]
    : [];
  const scheduled = [];
  for (const draft of layout.drafts) {
    const subject = draftLabel(draft);
    const found = snapshot.campaigns.filter(
      (campaign) => campaign.title === draft.title,
    );
    if (found.length !== 1) {
      findings.problem(
        subject,
        found.length === 0
          ? "no draft with its title: run drafts"
          : `${found.length} campaigns share its title`,
        "recipients",
      );
      continue;
    }
    const campaign = found[0];
    const issues = recipientIssues(
      campaign,
      resolveTargetId(draft, layout, snapshot),
      audienceId,
    );
    for (const issue of issues) findings.problem(subject, issue, "recipients");
    if (issues.length === 0) {
      findings.ok(
        subject,
        `campaign ${campaign.id}, to ${targetLabel(draft, layout)}`,
        "recipients",
      );
    }
    settingsFindings(findings, subject, campaign, strict);
    scheduleFindings(findings, subject, draft, campaign, {
      plan,
      resolved,
      strict,
      when,
    });
    if (LIVE_STATUSES.has(campaign.status) && campaign.sendTime) {
      scheduled.push({ draft, at: campaign.sendTime });
    }

    let content;
    try {
      const answer = await client.get(`/campaigns/${campaign.id}/content`, {
        fields: "html,plain_text",
      });
      content = isRecord(answer.data) ? answer.data : {};
    } catch (error) {
      if (!(error instanceof ProviderError)) throw error;
      findings.problem(
        subject,
        `its body could not be read (${error.status ? `HTTP ${error.status}` : "no answer"})`,
        "content",
      );
      continue;
    }
    const scan = scanDraftContent(
      { html: content.html, plainText: content.plain_text },
      contentContext(definition, draft, {
        strict,
        replayHosts,
        joinPath: calendar.JOIN_PATH,
        calendarPath: calendar.CALENDAR_PATH,
      }),
    );
    if (scan.length === 0) {
      findings.ok(subject, "the body and its links pass the checks", "content");
    }
    for (const finding of scan) {
      findings.add(finding.level, subject, finding.message, "content");
    }
  }

  const replay = scheduled.find((item) => item.draft.emailId === "07");
  const offers = scheduled.filter((item) => item.draft.emailId === "08");
  if (replay && offers.some((item) => item.at <= replay.at)) {
    findings.problem(
      "07 Replay and offer",
      "it is scheduled at or after 08: move 08 after it (H2)",
      "schedule",
    );
  }

  const titles = new Set(layout.drafts.map((draft) => draft.title));
  for (const campaign of snapshot.campaigns) {
    if (
      campaign.title.startsWith(`${definition.id} · `) &&
      !titles.has(campaign.title)
    ) {
      findings.warn(
        "drafts",
        `campaign ${campaign.id} carries this event's prefix but is not one of the tool's drafts`,
      );
    }
  }
  const names = new Set(layout.segments.map((segment) => segment.name));
  for (const segment of snapshot.segments) {
    if (
      segment.name.startsWith(`${definition.id}: `) &&
      !names.has(segment.name)
    ) {
      findings.warn(
        "segments",
        `segment ${segment.id} carries this event's prefix but is not one of the tool's segments`,
      );
    }
  }
  findings.info(
    "journeys",
    "journeys 01 and 02 cannot be read through the API: check them by hand (runbook 6.4)",
  );

  const { problem, warning } = findings.counts;
  if (strict) {
    out.line(
      `launch-check: ${problem ? "FAIL" : "PASS"} - ${problem} problem(s), ${warning} warning(s)`,
    );
    return done(problem ? 1 : 0);
  }
  out.line(
    `check: ${problem} problem(s), ${warning} warning(s); read-only, nothing was changed`,
  );
  return done(0);
}

// ── Run records and cleanup ───────────────────────────────────────────────

/** Run records in memory (self-test and unit tests). */
export function memoryRunStore(initial = { version: RUNS_VERSION, runs: [] }) {
  let data = structuredClone(initial);
  return {
    load: () => structuredClone(data),
    save: (next) => {
      data = structuredClone(next);
    },
  };
}

/** Run records on disk, written atomically (temporary file, then rename). */
export function fileRunStore(fileUrl = DEFAULT_RUNS_FILE) {
  return {
    load() {
      if (!existsSync(fileUrl)) return { version: RUNS_VERSION, runs: [] };
      try {
        return JSON.parse(readFileSync(fileUrl, "utf8"));
      } catch {
        throw new UsageError(
          "the run record (qa-evidence/webinar-campaign/runs.json) cannot be read",
        );
      }
    },
    save(data) {
      mkdirSync(new URL("./", fileUrl), { recursive: true });
      const temporary = new URL(`./.runs-${randomUUID()}.tmp`, fileUrl);
      writeFileSync(temporary, `${JSON.stringify(data, null, 2)}\n`, {
        encoding: "utf8",
        mode: 0o600,
      });
      renameSync(temporary, fileUrl);
    },
  };
}

function loadRuns(store) {
  const data = store.load();
  if (!isRecord(data) || !Array.isArray(data.runs)) {
    throw new UsageError(
      "the run record (qa-evidence/webinar-campaign/runs.json) is not in the expected shape",
    );
  }
  return data;
}

function recordedMembers(data) {
  const items = [];
  let invalid = 0;
  for (const run of data.runs) {
    const valid =
      isRecord(run) &&
      typeof run.id === "string" &&
      typeof run.eventTag === "string" &&
      TAG_NAME.test(run.eventTag) &&
      typeof run.audience === "string" &&
      /^[0-9a-f]{16}$/.test(run.audience) &&
      Array.isArray(run.members);
    if (!valid) {
      invalid += 1;
      continue;
    }
    for (const member of run.members) {
      if (
        isRecord(member) &&
        typeof member.hash === "string" &&
        /^[0-9a-f]{32}$/.test(member.hash) &&
        typeof member.state === "string"
      ) {
        items.push({ run, member });
      } else {
        invalid += 1;
      }
    }
  }
  return { items, invalid };
}

function isFixtureAddress(address, env) {
  const lower = address.trim().toLowerCase();
  const local = lower.split("@")[0] ?? "";
  if (local.endsWith("+bf-e2e-free") || local.endsWith("+bf-e2e-premium")) {
    return true;
  }
  return ["E2E_FREE_USER_EMAIL", "E2E_PREMIUM_USER_EMAIL"].some(
    (name) => text(env?.[name]).trim().toLowerCase() === lower,
  );
}

/** Why an address cannot be used by self-test --live, or null. */
export function testAddressProblem(address, env = {}) {
  const value = typeof address === "string" ? address.trim() : "";
  if (!value) return "is missing";
  if (
    value.length > 254 ||
    hasControlCharacter(value) ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
  ) {
    return "is not an email address";
  }
  const local = value.toLowerCase().split("@")[0] ?? "";
  if (!local.includes(TEST_ADDRESS_MARK)) {
    return `must contain "${TEST_ADDRESS_MARK}" before the @`;
  }
  if (isFixtureAddress(value, env)) {
    return "is one of the test suite's fixture accounts, which this tool never uses";
  }
  return null;
}

function readMember(data) {
  if (!isRecord(data) || typeof data.status !== "string") return null;
  return {
    email: text(data.email_address),
    status: data.status,
    tags: Array.isArray(data.tags)
      ? data.tags.flatMap((tag) =>
          isRecord(tag) && typeof tag.name === "string" ? [tag.name] : [],
        )
      : [],
  };
}

function ownershipProblem(member, hash, eventTag, env) {
  if (!member.email || subscriberHash(member.email) !== hash) {
    return "the address on file does not match the record";
  }
  const local = member.email.trim().toLowerCase().split("@")[0] ?? "";
  if (!local.includes(TEST_ADDRESS_MARK)) {
    return `the address is not a ${TEST_ADDRESS_MARK} test address`;
  }
  if (isFixtureAddress(member.email, env)) {
    return "the address is a test-suite fixture account";
  }
  if (!member.tags.includes(eventTag)) {
    return "the contact does not carry the run's event tag";
  }
  return null;
}

async function modeCleanup(ctx) {
  const { out, args } = ctx;
  out.line(
    `cleanup: ${args.confirm ? "archiving recorded test addresses" : "dry run, nothing is archived (add --confirm)"}`,
  );
  const data = loadRuns(ctx.runStore);
  const { items, invalid } = recordedMembers(data);
  const waiting = items.filter(
    ({ member }) => !FINAL_RUN_STATES.has(member.state),
  );
  const counts = {
    recorded: items.length,
    waiting: waiting.length,
    archived: 0,
    wouldArchive: 0,
    alreadyGone: 0,
    refused: 0,
    otherAudience: 0,
    invalid,
  };
  const report = () =>
    out.line(
      `cleanup: ${counts.recorded} recorded, ${counts.waiting} waiting, ${
        args.confirm
          ? `${counts.archived} archived`
          : `${counts.wouldArchive} would be archived`
      }, ${counts.alreadyGone} already gone, ${counts.refused} refused, ${counts.otherAudience} for another audience${
        invalid
          ? `, ${invalid} unreadable entr${invalid === 1 ? "y" : "ies"}`
          : ""
      }`,
    );
  if (waiting.length === 0) {
    report();
    return { code: invalid ? 1 : 0, counts };
  }
  const settings = requireMailchimp(ctx);
  if (!settings) return { code: 1, counts };
  const fingerprint = audienceFingerprint(settings.audienceId);
  const mine = waiting.filter(({ run }) => run.audience === fingerprint);
  counts.otherAudience = waiting.length - mine.length;
  const { client } = openClient(
    ctx,
    settings,
    args.confirm ? "cleanup" : "cleanup-read",
    { memberHashes: mine.map(({ member }) => member.hash) },
  );
  let changed = false;
  try {
    for (const { run, member } of mine) {
      const path = `/lists/${settings.audienceId}/members/${member.hash}`;
      const read = await client.get(
        path,
        { fields: "email_address,status,tags" },
        [404],
      );
      if (read.status === 404) {
        counts.alreadyGone += 1;
        if (args.confirm) {
          member.state = "gone";
          changed = true;
        }
        continue;
      }
      const found = readMember(read.data);
      if (!found) {
        counts.refused += 1;
        out.line(
          "  refused  a recorded entry: Mailchimp's answer could not be read",
        );
        continue;
      }
      if (found.status === "archived") {
        counts.alreadyGone += 1;
        if (args.confirm) {
          member.state = "archived";
          changed = true;
        }
        continue;
      }
      const reason = ownershipProblem(
        found,
        member.hash,
        run.eventTag,
        ctx.env,
      );
      if (reason) {
        counts.refused += 1;
        out.line(`  refused  a recorded entry: ${reason}`);
        continue;
      }
      if (!args.confirm) {
        counts.wouldArchive += 1;
        continue;
      }
      const removed = await client.remove(path, [404, 405]);
      member.state = removed.status === 404 ? "gone" : "archived";
      member.cleanedAt = ctx.now().toISOString();
      changed = true;
      if (removed.status >= 200 && removed.status < 300) counts.archived += 1;
      else counts.alreadyGone += 1;
    }
  } finally {
    // Saved even when a request fails halfway, so finished work is kept.
    if (changed) ctx.runStore.save(data);
  }
  report();
  return { code: counts.refused || invalid ? 1 : 0, counts };
}

// ── self-test --live: one owner-authorised test address ───────────────────

async function segmentHasMember(client, audienceId, segmentId, hash) {
  if (segmentId === null) return null;
  let offset = 0;
  for (let page = 0; page < MEMBER_PAGES; page += 1) {
    const { data } = await client.get(
      `/lists/${audienceId}/segments/${segmentId}/members`,
      { count: PAGE_SIZE, offset, fields: "members.id,total_items" },
    );
    const members =
      isRecord(data) && Array.isArray(data.members) ? data.members : null;
    if (!members)
      throw new ProviderError("unexpected answer listing segment members");
    if (members.some((member) => isRecord(member) && member.id === hash))
      return true;
    offset += members.length;
    if (members.length < PAGE_SIZE) return false;
  }
  return null;
}

async function selfTestLive(ctx) {
  const { out, args, definition, mods } = ctx;
  out.line(
    `self-test --live: ${args.confirm ? "signs up one test address in the real audience" : "dry run, nothing is written"}`,
  );
  const addressIssue = testAddressProblem(args.address, ctx.env);
  if (!args.confirm) {
    out.line(
      "  would    check that --address is a fresh +bf-e2e- test address, record it for cleanup, sign it up with the toolkit tag through the site's own audience adapter, then read back its status, tags and segments",
    );
    if (args.address !== null && addressIssue)
      out.line(`  WARNING  --address ${addressIssue}`);
    out.line(
      "self-test --live: dry run - writes: 0 (add --confirm and --address)",
    );
    return { code: 0 };
  }
  if (addressIssue) {
    out.line(
      `self-test --live: refused - --address ${addressIssue}; nothing was written`,
    );
    return { code: 1 };
  }
  if (stopForDefinition(ctx, "self-test --live")) return { code: 1 };
  const refusal = writeRefusal(definition);
  if (refusal) {
    out.line(`self-test --live: refused - ${refusal}; nothing was written`);
    return { code: 1 };
  }
  const settings = requireMailchimp(ctx);
  if (!settings) return { code: 1 };
  const audienceId = settings.audienceId;
  const email = args.address.trim();
  const hash = subscriberHash(email);
  const { client, guardedFetch } = openClient(ctx, settings, "live-self-test", {
    memberHashes: [hash],
    memberTags: [definition.toolkitTag, definition.exclusionTag],
  });

  const before = await client.get(
    `/lists/${audienceId}/members/${hash}`,
    { fields: "status" },
    [404],
  );
  if (before.status !== 404) {
    out.line(
      "self-test --live: refused - that address is already in the audience; use a fresh +bf-e2e- address (nothing was written)",
    );
    return { code: 1 };
  }
  const layout = campaignLayout(definition);
  const snapshot = await inspectAudience(client, audienceId);
  const setup = planSetup(layout, snapshot);
  if (
    setup.errors.length > 0 ||
    setup.tagsToCreate.length > 0 ||
    setup.segmentsToCreate.length > 0
  ) {
    out.line(
      "self-test --live: refused - the event's tags and segments are not all in place: run setup first (nothing was written)",
    );
    return { code: 1 };
  }

  // Recorded before the write, so cleanup finds the address even if this
  // run stops halfway.
  const runs = loadRuns(ctx.runStore);
  const startedAt = ctx.now().toISOString();
  const run = {
    id: `${startedAt}-${randomUUID().slice(0, 8)}`,
    kind: "self-test-live",
    startedAt,
    campaignId: definition.id,
    eventTag: definition.toolkitTag,
    audience: audienceFingerprint(audienceId),
    members: [{ hash, state: "recorded" }],
  };
  runs.runs.push(run);
  ctx.runStore.save(runs);

  const outcome = await mods.audience().upsertEventContact(
    {
      email,
      firstName: null,
      lastName: null,
      country: null,
      eventTag: definition.toolkitTag,
      exclusionTag: definition.exclusionTag,
    },
    { settings, fetch: guardedFetch },
  );
  run.outcome = typeof outcome?.kind === "string" ? outcome.kind : "unknown";
  run.members[0].state = run.outcome === "emailable" ? "created" : "recorded";
  ctx.runStore.save(runs);

  let failed = 0;
  const expect = (label, ok) => {
    if (!ok) failed += 1;
    out.line(`  ${ok ? "PASS" : "FAIL"}  ${label}`);
  };
  expect(
    "the site's audience adapter added it as a new contact",
    outcome?.kind === "emailable" && outcome.created === true,
  );
  const after = await client.get(
    `/lists/${audienceId}/members/${hash}`,
    { fields: "email_address,status,tags" },
    [404],
  );
  const member = after.status === 404 ? null : readMember(after.data);
  expect("Mailchimp has it as subscribed", member?.status === "subscribed");
  expect(
    `it carries the toolkit tag ${definition.toolkitTag}`,
    Boolean(member?.tags.includes(definition.toolkitTag)),
  );
  expect(
    `it carries the exclusion tag ${definition.exclusionTag}`,
    Boolean(member?.tags.includes(definition.exclusionTag)),
  );
  const segmentId = (key) =>
    resolveTargetId({ target: { segment: key } }, layout, snapshot);
  const inToolkitOnly = await segmentHasMember(
    client,
    audienceId,
    segmentId("toolkit-only"),
    hash,
  );
  const inRegistered = await segmentHasMember(
    client,
    audienceId,
    segmentId("registered"),
    hash,
  );
  expect(`it is in "${definition.id}: toolkit only"`, inToolkitOnly === true);
  expect(`it is not in "${definition.id}: registered"`, inRegistered === false);
  if (guardedFetch.refused.length > 0) {
    out.line(
      `  note     the guard refused ${guardedFetch.refused.length} request(s)`,
    );
  }
  out.line(
    `self-test --live: ${failed ? "FAIL" : "PASS"} - 1 test address recorded for cleanup (run cleanup, then cleanup --confirm)`,
  );
  return { code: failed ? 1 : 0 };
}

// ── In-process fake Mailchimp (self-test and unit tests) ──────────────────

export const FAKE_SETTINGS = Object.freeze({
  apiKey: "selftest-not-a-real-key-us0",
  audienceId: "selftest0",
  server: "us0",
});

/** Settings that point the tool at a fake (never at a real account). */
export function fakeEnv(settings = FAKE_SETTINGS) {
  return {
    MAILCHIMP_API_KEY: settings.apiKey,
    MAILCHIMP_AUDIENCE_ID: settings.audienceId,
  };
}

/**
 * A stateful stand-in for the allow-listed Marketing API endpoints. It
 * records every call, counts writes, and lists anything unexpected
 * (including any /actions/ path) in `state.unexpected`.
 */
export function createFakeMailchimp({
  settings = FAKE_SETTINGS,
  account = {
    account_timezone: "Africa/Johannesburg",
    pricing_plan_type: "monthly",
  },
} = {}) {
  const origin = `https://${settings.server}.api.mailchimp.com`;
  const authorization = `Basic ${Buffer.from(`anystring:${settings.apiKey}`).toString("base64")}`;
  const list = `/lists/${settings.audienceId}`;
  const stamp = "2026-12-01T00:00:00+00:00";
  const state = {
    account: { ...account },
    segments: [],
    campaigns: [],
    members: new Map(),
    calls: [],
    writes: 0,
    unexpected: [],
  };
  let nextSegmentId = 101;
  let nextCampaign = 1;

  const reply = (status, body) =>
    body === undefined
      ? new Response(null, { status })
      : new Response(JSON.stringify(body), {
          status,
          headers: { "content-type": "application/json" },
        });
  const fail = (status, title, detail = title) =>
    reply(status, {
      type: "https://mailchimp.com/developer/marketing/docs/errors/",
      title,
      status,
      detail,
      instance: "fake",
    });

  const tagNamed = (name) =>
    state.segments.find(
      (segment) => segment.type === "static" && segment.name === name,
    );
  const addSegment = ({ name, type, match = null, conditions = [] }) => {
    const segment = {
      id: nextSegmentId,
      name,
      type,
      match,
      conditions: conditions.map((condition) => ({ ...condition })),
    };
    nextSegmentId += 1;
    state.segments.push(segment);
    return segment;
  };
  const ensureTag = (name) =>
    tagNamed(name) ?? addSegment({ name, type: "static" });
  const matches = (segment, member) => {
    if (segment.type === "static") return member.tags.has(segment.name);
    if (segment.type !== "saved") return false;
    const results = segment.conditions.map((condition) => {
      const tag = state.segments.find(
        (item) => item.type === "static" && item.id === Number(condition.value),
      );
      const has = Boolean(tag) && member.tags.has(tag.name);
      return condition.op === "static_is" ? has : !has;
    });
    return segment.match === "any"
      ? results.some(Boolean)
      : results.every(Boolean);
  };
  const membersOf = (segment) =>
    [...state.members].filter(
      ([, member]) =>
        member.status === "subscribed" && matches(segment, member),
    );
  const page = (items, url) => {
    const count = Math.min(
      Math.max(Number(url.searchParams.get("count") ?? "10") || 10, 1),
      1000,
    );
    const offset = Math.max(
      Number(url.searchParams.get("offset") ?? "0") || 0,
      0,
    );
    return items.slice(offset, offset + count);
  };
  const segmentView = (segment) => ({
    id: segment.id,
    name: segment.name,
    member_count: membersOf(segment).length,
    type: segment.type,
    created_at: stamp,
    updated_at: stamp,
    options:
      segment.type === "saved"
        ? {
            match: segment.match,
            conditions: segment.conditions.map((condition) => ({
              ...condition,
            })),
          }
        : { match: "any", conditions: [] },
    list_id: settings.audienceId,
  });
  const campaignView = (campaign) => ({
    id: campaign.id,
    web_id: campaign.webId,
    type: campaign.type,
    create_time: stamp,
    status: campaign.status,
    send_time: campaign.sendTime,
    content_type: "template",
    recipients: {
      list_id: campaign.listId,
      segment_opts:
        campaign.segmentId === null
          ? {}
          : { saved_segment_id: campaign.segmentId },
    },
    settings: { ...campaign.settings },
  });
  const memberView = (hash, member) => ({
    id: hash,
    email_address: member.email,
    status: member.status,
    merge_fields: { ...member.mergeFields },
    tags: [...member.tags].map((name) => ({
      id: tagNamed(name)?.id ?? 0,
      name,
    })),
  });
  const addMember = (email, status, tags = [], mergeFields = {}) => {
    const member = {
      email: String(email).trim(),
      status,
      tags: new Set(),
      mergeFields: { ...mergeFields },
    };
    for (const name of tags) {
      member.tags.add(name);
      ensureTag(name);
    }
    state.members.set(subscriberHash(email), member);
    return member;
  };
  const addCampaign = (fields) => {
    const campaign = {
      id: `fake${String(nextCampaign).padStart(6, "0")}`,
      webId: nextCampaign,
      type: fields.type ?? "regular",
      status: fields.status ?? "save",
      sendTime: fields.sendTime ?? "",
      listId: fields.listId ?? settings.audienceId,
      segmentId: fields.segmentId ?? null,
      settings: { ...(fields.settings ?? {}) },
      html: fields.html ?? "",
      plainText: fields.plainText ?? "",
    };
    nextCampaign += 1;
    state.campaigns.push(campaign);
    return campaign;
  };

  async function fakeFetch(input, init = {}) {
    const url = new URL(String(input));
    const method = String(init.method ?? "GET").toUpperCase();
    const headers = new Headers(init.headers ?? {});
    const shownPath = url.pathname
      .split(settings.audienceId)
      .join("{audience}");
    state.calls.push({ method, path: shownPath });
    if (method !== "GET") state.writes += 1;
    if (url.origin !== origin || !url.pathname.startsWith("/3.0/")) {
      state.unexpected.push(`${method} another address`);
      return fail(404, "Resource Not Found");
    }
    if (headers.get("authorization") !== authorization) {
      return fail(401, "API Key Invalid");
    }
    const path = url.pathname.slice("/3.0".length);
    if (path.includes("/actions/")) {
      state.unexpected.push(`${method} ${shownPath}`);
      return fail(400, "Invalid Action");
    }
    let body;
    if (init.body !== undefined && init.body !== null) {
      try {
        body = JSON.parse(String(init.body));
      } catch {
        return fail(400, "Invalid Resource");
      }
    }
    let m;
    if (method === "GET" && path === "/") {
      return reply(200, { account_id: "fake", ...state.account });
    }
    if (method === "GET" && path === list) {
      const subscribed = [...state.members.values()].filter(
        (member) => member.status === "subscribed",
      ).length;
      return reply(200, {
        id: settings.audienceId,
        stats: { member_count: subscribed },
      });
    }
    if (path === "/campaigns" && method === "GET") {
      const listId = url.searchParams.get("list_id");
      const items = state.campaigns.filter(
        (campaign) => !listId || campaign.listId === listId,
      );
      return reply(200, {
        campaigns: page(items, url).map(campaignView),
        total_items: items.length,
      });
    }
    if (path === "/campaigns" && method === "POST") {
      if (
        !isRecord(body) ||
        body.type !== "regular" ||
        !isRecord(body.recipients) ||
        body.recipients.list_id !== settings.audienceId
      ) {
        return fail(400, "Invalid Resource");
      }
      const segmentId = isRecord(body.recipients.segment_opts)
        ? (body.recipients.segment_opts.saved_segment_id ?? null)
        : null;
      return reply(
        200,
        campaignView(addCampaign({ segmentId, settings: body.settings })),
      );
    }
    if (
      method === "GET" &&
      (m = /^\/campaigns\/([A-Za-z0-9]+)(\/content)?$/.exec(path))
    ) {
      const campaign = state.campaigns.find((item) => item.id === m[1]);
      if (!campaign) return fail(404, "Resource Not Found");
      return reply(
        200,
        m[2]
          ? { html: campaign.html, plain_text: campaign.plainText }
          : campaignView(campaign),
      );
    }
    if (path.startsWith(`${list}/`)) {
      const rest = path.slice(list.length);
      if (rest === "/segments" && method === "GET") {
        return reply(200, {
          segments: page(state.segments, url).map(segmentView),
          list_id: settings.audienceId,
          total_items: state.segments.length,
        });
      }
      if (rest === "/segments" && method === "POST") {
        if (!isRecord(body) || typeof body.name !== "string")
          return fail(400, "Invalid Resource");
        const clash = state.segments.some(
          (segment) => segment.name.toLowerCase() === body.name.toLowerCase(),
        );
        if (clash)
          return fail(400, "Invalid Resource", "That name is already in use.");
        if (Array.isArray(body.static_segment) && body.options === undefined) {
          return reply(
            200,
            segmentView(addSegment({ name: body.name, type: "static" })),
          );
        }
        if (isRecord(body.options) && body.static_segment === undefined) {
          return reply(
            200,
            segmentView(
              addSegment({
                name: body.name,
                type: "saved",
                match: body.options.match,
                conditions: body.options.conditions,
              }),
            ),
          );
        }
        return fail(400, "Invalid Resource");
      }
      if (
        method === "GET" &&
        (m = /^\/segments\/(\d+)(\/members)?$/.exec(rest))
      ) {
        const segment = state.segments.find((item) => item.id === Number(m[1]));
        if (!segment) return fail(404, "Resource Not Found");
        if (!m[2]) return reply(200, segmentView(segment));
        const members = membersOf(segment).map(([hash, member]) => ({
          id: hash,
          email_address: member.email,
          status: member.status,
        }));
        return reply(200, {
          members: page(members, url),
          total_items: members.length,
        });
      }
      if (rest === "/members" && method === "POST") {
        if (!isRecord(body) || typeof body.email_address !== "string") {
          return fail(400, "Invalid Resource");
        }
        const hash = subscriberHash(body.email_address);
        if (state.members.has(hash))
          return fail(400, "Member Exists", "Already a list member.");
        return reply(
          200,
          memberView(
            hash,
            addMember(
              body.email_address,
              body.status,
              body.tags ?? [],
              body.merge_fields,
            ),
          ),
        );
      }
      if ((m = /^\/members\/([0-9a-f]{32})$/.exec(rest))) {
        const member = state.members.get(m[1]);
        if (method === "GET") {
          return member
            ? reply(200, memberView(m[1], member))
            : fail(404, "Resource Not Found");
        }
        if (method === "PUT" && isRecord(body)) {
          if (member) {
            if (typeof body.status === "string") member.status = body.status;
            Object.assign(
              member.mergeFields,
              isRecord(body.merge_fields) ? body.merge_fields : {},
            );
            return reply(200, memberView(m[1], member));
          }
          const created = addMember(
            body.email_address,
            body.status_if_new ?? "subscribed",
            [],
            body.merge_fields,
          );
          return reply(200, memberView(m[1], created));
        }
        if (method === "DELETE") {
          if (!member) return fail(404, "Resource Not Found");
          if (member.status === "archived")
            return fail(405, "Method Not Allowed");
          member.status = "archived";
          return reply(204);
        }
      }
      if (
        method === "POST" &&
        (m = /^\/members\/([0-9a-f]{32})\/tags$/.exec(rest))
      ) {
        const member = state.members.get(m[1]);
        if (!member) return fail(404, "Resource Not Found");
        for (const tag of isRecord(body) && Array.isArray(body.tags)
          ? body.tags
          : []) {
          if (!isRecord(tag) || typeof tag.name !== "string") continue;
          if (tag.status === "active") {
            member.tags.add(tag.name);
            ensureTag(tag.name);
          } else {
            member.tags.delete(tag.name);
          }
        }
        return reply(204);
      }
    }
    state.unexpected.push(`${method} ${shownPath}`);
    return fail(404, "Resource Not Found");
  }

  return {
    fetch: fakeFetch,
    settings,
    state,
    seedTag: (name) => addSegment({ name, type: "static" }),
    /** conditions: [{ op: "static_is" | "static_not", tag: <name> }] */
    seedSegment: ({ name, match, conditions }) =>
      addSegment({
        name,
        type: "saved",
        match,
        conditions: conditions.map((condition) => ({
          condition_type: "StaticSegment",
          field: "static_segment",
          op: condition.op,
          value: tagNamed(condition.tag)?.id ?? 0,
        })),
      }),
    seedCampaign: (fields) => addCampaign(fields),
    seedMember: (email, status, tags = []) => addMember(email, status, tags),
    member: (email) => state.members.get(subscriberHash(email)) ?? null,
    campaignsTitled: (title) =>
      state.campaigns.filter((campaign) => campaign.settings.title === title),
    setContent: (id, html, plainText = "") => {
      const campaign = state.campaigns.find((item) => item.id === id);
      if (campaign) {
        campaign.html = html;
        campaign.plainText = plainText;
      }
    },
    setSettings: (id, values) => {
      const campaign = state.campaigns.find((item) => item.id === id);
      if (campaign) Object.assign(campaign.settings, values);
    },
    /** Stands in for the owner scheduling a campaign in Mailchimp's own screens. */
    schedule: (id, date) => {
      const campaign = state.campaigns.find((item) => item.id === id);
      if (campaign) {
        campaign.status = "schedule";
        campaign.sendTime = date.toISOString().replace(".000Z", "+00:00");
      }
    },
  };
}

// ── self-test (fake): every write mode, against the fake ──────────────────

const SEEDED_FAULTY_BODY = [
  "<p>Hi *|FNAME|*,</p>",
  "<p>[PENDING body copy]</p>",
  '<p><a href="https://us06web.zoom.us/j/1234567890">Join on Zoom</a></p>',
  '<p><a href="https://bouncing-forward-git-w1.vercel.app/conversation">Preview</a></p>',
  '<p><a href="https://www.bouncing-forward.com/conversation/join?session=wrong">Join here</a></p>',
].join("");

function twoSessionExample(definition) {
  return {
    ...definition,
    approved: true,
    id: "webinar-2099-01-01",
    sessions: [
      {
        id: "am",
        startsAtSetting: "BF_WEBINAR_EXAMPLE_AM_STARTS_AT",
        meetingUrlSetting: "BF_WEBINAR_EXAMPLE_AM_ZOOM_URL",
        seatTag: "webinar-2099-01-01-1000",
      },
      {
        id: "pm",
        startsAtSetting: "BF_WEBINAR_EXAMPLE_PM_STARTS_AT",
        meetingUrlSetting: "BF_WEBINAR_EXAMPLE_PM_ZOOM_URL",
        seatTag: "webinar-2099-01-01-1900",
      },
    ],
    toolkitTag: "webinar-2099-01-01-toolkit",
    noOfferTag: "webinar-2099-01-01-no-offer",
  };
}

async function fakeScenario(ctx, definition, expect) {
  const fake = createFakeMailchimp();
  const layout = campaignLayout(definition);
  const standing = [
    definition.exclusionTag,
    ...definition.buyerTags,
    ...definition.broadConsentTags,
    ...ctx.mods.campaign.RETIRED_TAGS,
  ];
  for (const name of new Set(standing)) fake.seedTag(name);
  fake.seedSegment({
    name: "Unrelated saved segment",
    match: "all",
    conditions: [{ op: "static_is", tag: definition.exclusionTag }],
  });
  fake.seedCampaign({
    settings: { title: "Unrelated draft" },
    html: "<p>Unrelated</p>",
  });
  const seededSegments = fake.state.segments.length;
  const seededCampaigns = fake.state.campaigns.length;
  const others = () =>
    JSON.stringify({
      segments: fake.state.segments.slice(0, seededSegments),
      campaigns: fake.state.campaigns.slice(0, seededCampaigns),
    });
  const before = others();

  const sub = {
    ...ctx,
    env: fakeEnv(fake.settings),
    fetch: fake.fetch,
    definition,
    runStore: memoryRunStore(),
    out: createOutput({ stdout: () => {}, stderr: () => {} }),
  };
  const step = async (mode, flags = {}) => {
    const writes = fake.state.writes;
    let result;
    try {
      result = await runMode({
        ...sub,
        args: {
          help: false,
          mode,
          confirm: false,
          live: false,
          address: null,
          ...flags,
        },
      });
    } catch (error) {
      result = { code: 1, error: describeError(error) };
    }
    return { ...result, writes: fake.state.writes - writes };
  };
  const inspection = async () => {
    const { client } = openClient(sub, fake.settings, "read");
    return inspectAudience(client, fake.settings.audienceId);
  };

  const tags = layout.tags.length;
  const segments = layout.segments.length;
  const draftCount = layout.drafts.length;

  let result = await step("setup");
  expect(
    "setup without --confirm writes nothing",
    result.code === 0 && result.writes === 0,
  );
  result = await step("setup", { confirm: true });
  const afterSetup = planSetup(layout, await inspection());
  expect(
    `setup creates the ${tags} missing tags and ${segments} segments, and nothing else`,
    result.code === 0 &&
      result.writes === tags + segments &&
      afterSetup.errors.length === 0 &&
      afterSetup.tagsToCreate.length === 0 &&
      afterSetup.segmentsToCreate.length === 0,
  );
  result = await step("setup", { confirm: true });
  expect(
    "setup run again writes nothing",
    result.code === 0 && result.writes === 0,
  );

  result = await step("drafts");
  expect(
    "drafts without --confirm writes nothing",
    result.code === 0 && result.writes === 0,
  );
  result = await step("drafts", { confirm: true });
  const drafts = layout.drafts.map((draft) =>
    fake.campaignsTitled(draft.title),
  );
  expect(
    `drafts creates the ${draftCount} drafts once, empty and unscheduled`,
    result.code === 0 &&
      result.writes === draftCount &&
      drafts.every(
        (found) =>
          found.length === 1 &&
          found[0].status === "save" &&
          found[0].sendTime === "" &&
          found[0].html === "",
      ),
  );
  const ownerBody = "<p>Hi *|FNAME|*, the owner's own words.</p>";
  const first = drafts[0][0];
  if (first) fake.setContent(first.id, ownerBody);
  result = await step("drafts", { confirm: true });
  expect(
    "drafts run again writes nothing and keeps the bodies",
    result.code === 0 && result.writes === 0 && first?.html === ownerBody,
  );

  const faulty = layout.drafts[1];
  const faultyCampaign = drafts[1]?.[0];
  if (faultyCampaign) fake.setContent(faultyCampaign.id, SEEDED_FAULTY_BODY);
  result = await step("check");
  const findings = result.findings ?? [];
  const structural = findings.filter(
    (finding) =>
      finding.level === "problem" &&
      ["recipients", "tags", "segments", "setup"].includes(finding.area),
  );
  expect(
    "check is read-only and finds every tag, segment and recipient list correct",
    result.code === 0 && result.writes === 0 && structural.length === 0,
  );
  const flagged = findings
    .filter(
      (finding) =>
        finding.level === "problem" &&
        finding.area === "content" &&
        finding.subject === draftLabel(faulty),
    )
    .map((finding) => finding.message);
  expect(
    "check flags the seeded [PENDING placeholder, Zoom link, Preview link and wrong join link",
    [MESSAGES.pendingBody, MESSAGES.meeting, MESSAGES.preview].every(
      (message) => flagged.includes(message),
    ) && flagged.some((message) => message.startsWith("a joining link")),
  );

  const address = `owner${TEST_ADDRESS_MARK}selftest@example.com`;
  result = await step("self-test", { live: true, confirm: true, address });
  const tester = fake.member(address);
  const recorded = recordedMembers(loadRuns(sub.runStore)).items.length;
  expect(
    "the live path (on the fake) signs up one test address, checks it and records it",
    result.code === 0 &&
      tester?.status === "subscribed" &&
      tester.tags.has(definition.toolkitTag) &&
      tester.tags.has(definition.exclusionTag) &&
      recorded === 1,
  );

  const unrecordedTester = `someone${TEST_ADDRESS_MARK}unrecorded@example.com`;
  const realPerson = "real.person@example.com";
  fake.seedMember(unrecordedTester, "subscribed", [definition.toolkitTag]);
  fake.seedMember(realPerson, "subscribed", [definition.toolkitTag]);
  const runs = loadRuns(sub.runStore);
  runs.runs.push({
    id: "tampered-record",
    kind: "self-test-live",
    startedAt: ctx.now().toISOString(),
    campaignId: definition.id,
    eventTag: definition.toolkitTag,
    audience: audienceFingerprint(fake.settings.audienceId),
    members: [{ hash: subscriberHash(realPerson), state: "recorded" }],
  });
  sub.runStore.save(runs);

  result = await step("cleanup");
  expect(
    "cleanup without --confirm archives nothing",
    result.writes === 0 &&
      result.counts?.wouldArchive === 1 &&
      result.counts?.refused === 1,
  );
  result = await step("cleanup", { confirm: true });
  expect(
    "cleanup archives only the recorded test address and refuses a record naming anyone else",
    result.code === 1 &&
      result.counts?.archived === 1 &&
      result.counts?.refused === 1 &&
      fake.member(address)?.status === "archived" &&
      fake.member(unrecordedTester)?.status === "subscribed" &&
      fake.member(realPerson)?.status === "subscribed",
  );
  expect("nothing outside the event was changed", others() === before);

  const { client } = openClient(sub, fake.settings, "read");
  const refusedAll = async (attempts) => {
    for (const attempt of attempts) {
      try {
        await attempt();
        return false;
      } catch (error) {
        if (!(error instanceof RefusedRequestError)) return false;
      }
    }
    return true;
  };
  const campaignId = first ? first.id : "fake000001";
  expect(
    "the guard refuses send, test, schedule, unschedule, pause, resume, replicate and cancel-send",
    await refusedAll(
      FORBIDDEN_ACTIONS.map(
        (action) => () =>
          client.post(`/campaigns/${campaignId}/actions/${action}`, {}),
      ),
    ),
  );
  const audience = fake.settings.audienceId;
  expect(
    "the guard refuses requests off the allow-list, in another mode, or for another audience",
    await refusedAll([
      () => client.request("PATCH", `/campaigns/${campaignId}`, { body: {} }),
      () => client.request("DELETE", `/campaigns/${campaignId}`),
      () =>
        client.request("PUT", `/campaigns/${campaignId}/content`, { body: {} }),
      () => client.get("/lists"),
      () => client.get("/campaigns"),
      () => client.get("/lists/someoneelse0/segments"),
      () =>
        client.post(`/lists/${audience}/segments`, {
          name: "x",
          static_segment: [],
        }),
      () =>
        client.get(`/lists/${audience}/members/${subscriberHash(realPerson)}`),
      () =>
        client.remove(
          `/lists/${audience}/members/${subscriberHash(realPerson)}`,
        ),
    ]),
  );
  expect(
    "no forbidden or unknown request reached the fake",
    fake.state.unexpected.length === 0,
  );
}

async function selfTestFake(ctx) {
  const { out } = ctx;
  out.line(
    "self-test: against a fake Mailchimp inside this process (no network, no settings needed)",
  );
  let passed = 0;
  let failed = 0;
  const expect = (label, ok) => {
    if (ok) passed += 1;
    else failed += 1;
    out.line(`  ${ok ? "PASS" : "FAIL"}  ${label}`);
  };
  const scenarios = [
    {
      label: "the event in the code",
      definition: { ...ctx.definition, approved: true },
    },
    {
      label: "a two-session example",
      definition: twoSessionExample(ctx.definition),
    },
  ];
  for (const scenario of scenarios) {
    out.line(
      `${scenario.label}: ${scenario.definition.id}, ${scenario.definition.sessions.length} session(s)${
        scenario.definition === scenarios[0].definition &&
        !ctx.definition.approved
          ? " (approval assumed for the fake only)"
          : ""
      }`,
    );
    try {
      await fakeScenario(ctx, scenario.definition, expect);
    } catch (error) {
      expect(`the scenario ran to the end (${describeError(error)})`, false);
    }
  }
  out.line(
    failed
      ? `self-test: FAIL - ${failed} of ${passed + failed} checks failed`
      : `self-test: PASS - ${passed} checks`,
  );
  return { code: failed ? 1 : 0, passed, failed };
}

// ── Entry points ──────────────────────────────────────────────────────────

async function runMode(ctx) {
  switch (ctx.args.mode) {
    case "config-check":
      return modeConfigCheck(ctx);
    case "plan":
      return modePlan(ctx);
    case "setup":
      return modeSetup(ctx);
    case "drafts":
      return modeDrafts(ctx);
    case "check":
      return modeCheck(ctx, false);
    case "launch-check":
      return modeCheck(ctx, true);
    case "self-test":
      return ctx.args.live ? selfTestLive(ctx) : selfTestFake(ctx);
    case "cleanup":
      return modeCleanup(ctx);
    default:
      throw new UsageError("unknown mode");
  }
}

/**
 * Runs one command and returns its exit code. `deps.fetch` is required: the
 * command line passes the real fetch; tests pass a fake. Tests may also pass
 * `env`, `now` (a clock), `stdout`/`stderr` (string sinks), `runStore`,
 * `modules` and `definition` (the CLI always uses CAMPAIGN from the code).
 */
export async function runCli(argv, deps = {}) {
  const env = deps.env ?? {};
  const stdout = deps.stdout ?? ((value) => process.stdout.write(value));
  const stderr = deps.stderr ?? ((value) => process.stderr.write(value));
  let args;
  try {
    args = parseCliArgs(argv);
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    createOutput({ env, stdout, stderr }).error(
      `webinar-campaign: ${error.message}`,
    );
    return 2;
  }
  const out = createOutput({
    env,
    stdout,
    stderr,
    extraSecrets: args.address ? [args.address] : [],
  });
  if (args.help) {
    out.line(USAGE);
    return 0;
  }
  if (typeof deps.fetch !== "function") {
    throw new TypeError("runCli needs deps.fetch: the real fetch or a fake");
  }
  try {
    const mods =
      deps.modules ?? loadCampaignModules({ console: moduleConsole(out) });
    const ctx = {
      env,
      out,
      args,
      mods,
      fetch: deps.fetch,
      now: deps.now ?? (() => new Date()),
      definition: deps.definition ?? mods.campaign.CAMPAIGN,
      runStore: deps.runStore ?? fileRunStore(),
    };
    const result = await runMode(ctx);
    return result.code;
  } catch (error) {
    out.error(`webinar-campaign: ${describeError(error)}`);
    return 1;
  }
}

function invokedDirectly() {
  const entry = process.argv[1];
  if (!entry) return false;
  if (import.meta.url === pathToFileURL(entry).href) return true;
  try {
    const self = realpathSync(fileURLToPath(import.meta.url));
    const target = realpathSync(entry);
    return process.platform === "win32"
      ? self.toLowerCase() === target.toLowerCase()
      : self === target;
  } catch {
    return false;
  }
}

if (invokedDirectly()) {
  process.exitCode = await runCli(process.argv.slice(2), {
    env: process.env,
    fetch,
  });
}
