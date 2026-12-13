#!/usr/bin/env node
/**
 * Bouncing Forward webinar campaign: the operations tool (sprint W1).
 *
 *   node scripts/webinar-campaign.mjs <mode> [options]      (--help lists them)
 *
 * Modes: config-check, plan, emails, copy-file, setup, drafts, check,
 * launch-check, self-test and cleanup. The operator runbook is
 * docs/WEBINAR-CAMPAIGN.md. The webinar itself is described in
 * src/lib/webinar-campaign/event.ts (EVENT); the campaign definition the tool
 * works from is campaignFor(EVENT) from campaign.ts, and the seven-email plan
 * and the emails' names come from timing.ts (emailPlan, EMAIL_NAMES).
 *
 * - emails renders the planned emails from docs/content/webinar-emails/ into
 *   qa-evidence/webinar-emails/<event id>/ (gitignored), with index.md.
 * - copy-file regenerates docs/content/page-copy/webinar-campaign.md from
 *   event.ts and copy.ts; copy-file --check only compares.
 * Both read and write local files only; neither contacts anything.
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
 * - No Mailchimp write happens while EVENT.approved is false.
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
 * - A segment holds at most 10 conditions under one and/or (any/all)
 *   operator ("each segment can include up to 10 conditions, and a single
 *   and/or logic operator"): setup refuses a larger one before any write:
 *   https://mailchimp.com/help/create-and-send-to-a-segment/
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
 * - Plans (pricing_plan_type above). The Free plan (forever_free) has no
 *   "Email Scheduling" and no "Marketing Automation Flows" (the Customer
 *   Journey Builder, renamed in June 2025), so it can neither schedule
 *   campaigns nor run journey 01; Essentials and above have both:
 *   https://mailchimp.com/pricing/marketing/compare-plans/
 *   "The Pay As You Go plan comes with the same set of features as our
 *   Essentials plan" (scheduled emails, automation flows with up to 4 steps):
 *   https://mailchimp.com/help/about-mailchimp-pricing-plans/
 *
 * UNVERIFIED against official documentation (confirm on the first real run):
 * - That GET /campaigns returns a scheduled campaign's planned time in
 *   send_time (launch-check compares it with the plan).
 * - That Mailchimp returns a saved segment's conditions as they were sent.
 *   If it rewrites them, setup's next run reports "a different rule" and
 *   writes nothing: it fails closed.
 * - That DELETE on an already archived member answers 405, as the e2e
 *   harness records (tests/e2e/harness/mailchimp.ts). cleanup believes a
 *   405 only when a fresh read of the member then says "archived".
 */

import { createHash, randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { isAbsolute, relative, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { compileFunction } from "node:vm";

// ── Constants ─────────────────────────────────────────────────────────────

const ROOT_URL = new URL("../", import.meta.url);
const SRC_URL = new URL("src/", ROOT_URL);

export const MODES = Object.freeze([
  "config-check",
  "plan",
  "emails",
  "copy-file",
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
/** The sender of journey 01 and every campaign (docs/WEBINAR-CAMPAIGN.md). */
const SENDER_NAME = "Bouncing Forward";
const SENDER_ADDRESS = `info@${BF_MAIL_DOMAIN}`;

/** The landing page (the other paths come from the campaign modules). */
const LANDING_PATH = "/conversation";

/**
 * BF's logo as already hosted in Mailchimp and used by BF's live launch
 * email: an image source in the emails, never a link.
 */
export const EMAIL_LOGO_URL =
  "https://mcusercontent.com/44c6260e44554e7b992e09185/images/4c84196e-9e0d-480b-4061-8659c2397b6a.png";
/** Hosts an email may load images from (Mailchimp's content CDN, BF). */
const EMAIL_IMAGE_HOSTS = Object.freeze(["mcusercontent.com", EMAIL_LINK_HOST]);
/** The Google Fonts stylesheet in the email head (as in BF's launch email). */
const EMAIL_FONT_HOSTS = Object.freeze([
  "fonts.googleapis.com",
  "fonts.gstatic.com",
]);

/** The template behind each email (docs/content/webinar-emails/). */
export const TEMPLATE_FILES = Object.freeze({
  "01": "01-youre-in.html",
  "02": "02-see-you-tomorrow.html",
  "03": "03-starting-in-one-hour.html",
  "04": "04-were-live.html",
  "05": "05-replay-and-offer.html",
  "06": "06-your-questions-answered.html",
  "07": "07-last-day.html",
});

/**
 * The BF pages each email must link to, as its approved template does:
 * launch-check fails a draft without a clickable link to each (check
 * warns), so a button that points anywhere else cannot go out unnoticed.
 */
export const EMAIL_DESTINATIONS = Object.freeze({
  "01": Object.freeze(["join", "calendar"]),
  "02": Object.freeze(["join", "calendar"]),
  "03": Object.freeze(["join"]),
  "04": Object.freeze(["join"]),
  "05": Object.freeze(["replay"]),
  "06": Object.freeze(["replay"]),
  "07": Object.freeze(["replay"]),
});

/** Every placeholder a template may use (docs/content/webinar-emails/README.md). */
export const EMAIL_PLACEHOLDERS = Object.freeze([
  "HEADLINE",
  "SUBHEADLINE",
  "HOST",
  "DATE",
  "TIME",
  "ZONE",
  "DURATION",
  "JOIN_URL",
  "CALENDAR_URL",
  "LANDING_URL",
  "REPLAY_PAGE_URL",
  "OFFER_HEADING",
  "OFFER_BODY",
  "OFFER_CTA",
  "OFFER_URL",
  "OFFER_CODE",
  "OFFER_DEADLINE",
  "LOGO_URL",
  "SITE_URL",
]);
const OFFER_PLACEHOLDERS = Object.freeze(
  EMAIL_PLACEHOLDERS.filter((name) => name.startsWith("OFFER_")),
);
/** Optional blocks: <!-- IF NAME --> ... <!-- END IF NAME -->. */
const EMAIL_BLOCKS = Object.freeze(["OFFER", "CODE", "SUBHEADLINE"]);
const TEMPLATE_HEADER_KEYS = Object.freeze([
  "EMAIL",
  "SUBJECT",
  "PREVIEW",
  "SEND",
]);

/** The scheduled campaign emails; 01 is a journey (Customer Journey). */
const CAMPAIGN_EMAIL_IDS = Object.freeze(["02", "03", "04", "05", "06", "07"]);
/** Sent only while an offer is set (BF_WEBINAR_OFFER_ENDS_AT). */
const OFFER_EMAIL_IDS = new Set(["06", "07"]);
/** One per session when there are several sessions. */
const SESSION_EMAIL_IDS = new Set(["02", "03", "04"]);

/** Local files the tool reads and writes (overridable for tests). */
export const DEFAULT_PATHS = Object.freeze({
  templates: new URL("docs/content/webinar-emails/", ROOT_URL),
  emails: new URL("qa-evidence/webinar-emails/", ROOT_URL),
  copyFile: new URL("docs/content/page-copy/webinar-campaign.md", ROOT_URL),
});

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

const PREVIEW_HOSTS = Object.freeze(["vercel.app"]);
/** Zoom also links from zoom.com; the definition lists zoom.us. */
const EXTRA_MEETING_HOSTS = Object.freeze(["zoom.com"]);
/** Mailchimp's limit for one saved segment (see the references above). */
export const MAX_SEGMENT_CONDITIONS = 10;
const PAGE_SIZE = 1000;
const MAX_PAGES = 50;
const MEMBER_PAGES = 20;
const REQUEST_TIMEOUT_MS = 15_000;
const RUNS_VERSION = 1;
const TAG_NAME = /^[a-z0-9][a-z0-9-]{0,99}$/;
const EVENT_ID = /^[a-z0-9][a-z0-9-]{0,59}$/;
const LIVE_STATUSES = new Set(["schedule", "sending", "sent"]);
const FINAL_RUN_STATES = new Set(["archived", "gone"]);
const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

const MESSAGES = Object.freeze({
  pendingBody: "the body still holds a [PENDING ...] placeholder",
  typedName:
    "the body has a typed name placeholder that Mailchimp will not fill: use *|FNAME|*",
  meeting: "the body carries a meeting (Zoom) address: use the BF join link",
  preview:
    "the body carries a Preview (vercel.app) address: use www.bouncing-forward.com",
  greeting: "it greets the reader without the *|FNAME|* merge tag",
  empty: "the body is empty",
  mailto:
    "a mailto: link: emails link only to www.bouncing-forward.com pages and Mailchimp's merge-tag links",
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
/** Resolves the repo's own dev dependencies (typescript, prettier). */
const repoRequire = createRequire(new URL("package.json", ROOT_URL));
let typescriptCompiler = null;
let prettierFormatter = null;

function typescript() {
  if (!typescriptCompiler) {
    try {
      typescriptCompiler = repoRequire("typescript");
    } catch {
      throw new UsageError(
        "the repo's typescript package is not installed: run `pnpm install` once in the project folder",
      );
    }
  }
  return typescriptCompiler;
}

function prettier() {
  if (!prettierFormatter) {
    try {
      prettierFormatter = repoRequire("prettier");
    } catch {
      throw new UsageError(
        "the repo's prettier package is not installed: run `pnpm install` once in the project folder",
      );
    }
  }
  return prettierFormatter;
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
 * event.ts (EVENT), campaign.ts (campaignFor, CAMPAIGN = campaignFor(EVENT)),
 * config.ts and timing.ts load at once; copy.ts, audience.ts, calendar.ts
 * and public-routes.ts load only for the modes that use them.
 */
export function loadCampaignModules(options = {}) {
  const load = createModuleLoader(options);
  const lazy = (path) => {
    let exports = null;
    return () => (exports ??= load(path));
  };
  return {
    event: load("lib/webinar-campaign/event.ts"),
    campaign: load("lib/webinar-campaign/campaign.ts"),
    config: load("lib/webinar-campaign/config.ts"),
    timing: load("lib/webinar-campaign/timing.ts"),
    copy: lazy("lib/webinar-campaign/copy.ts"),
    audience: lazy("lib/webinar-campaign/audience.ts"),
    calendar: lazy("lib/webinar-campaign/calendar.ts"),
    routes: lazy("lib/webinar-campaign/public-routes.ts"),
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

Modes that contact nothing
  config-check  check the BF_WEBINAR_* settings in this terminal
  plan          print the seven-email plan with SAST and UTC times
  emails        render the planned emails from docs/content/webinar-emails/ into
                qa-evidence/webinar-emails/<event id>/, with index.md (audiences,
                send times, subjects and previews)
  copy-file     regenerate docs/content/page-copy/webinar-campaign.md from
                event.ts and copy.ts (--check: compare only)
  self-test     run setup, drafts, check, launch-check and cleanup against a
                built-in fake Mailchimp (the default, --fake)

Modes that use Mailchimp (MAILCHIMP_API_KEY and MAILCHIMP_AUDIENCE_ID)
  setup         create the event's missing tags and segments
  drafts        create the missing empty, unscheduled campaign drafts: 02-05, and
                06-07 when BF_WEBINAR_OFFER_ENDS_AT is set and the offer words in
                event.ts are approved
  check         read-only report: account, tags, segments, drafts and their bodies
  launch-check  strict check before announcing: any problem fails it
  self-test --live --confirm --address <you+bf-e2e-...@...>
                sign up one test address for real, with the first session's seat tag
  cleanup       archive the test addresses this tool recorded itself

Options
  --confirm           carry out the writes; without it setup, drafts, cleanup and
                      self-test --live only print what they would do
  --check             copy-file: compare only, write nothing
  --skip NN           check, launch-check: accept that email NN (02-07) will not be
                      sent because its planned time has passed and its draft is
                      unscheduled (repeat it, or write 02,03, for several)
  --allow-test-times NN
                      check, launch-check: you scheduled email NN (02-07) at a time
                      you chose (a test run), so that time is a warning, not a
                      problem (repeat it, or write 02,05, for several). Name every
                      email you moved: all the others must keep their planned
                      times. These always count: the order 02 < 03 < 04 < 05 < 06
                      < 07; 02 on the day before its session; 03 in the 3 hours
                      before its session starts; 04 from 5 minutes before to 30
                      minutes after the start; 05 after the session ends; 06 and
                      07 before the offer deadline; nothing scheduled in the past
  --fake              self-test against the built-in fake (the default)
  --live              self-test against the real audience (needs --confirm and --address)
  --address           your own test address for self-test --live (must contain +bf-e2e-)
  -h, --help          show this text

Settings come only from this terminal's environment: MAILCHIMP_API_KEY,
MAILCHIMP_AUDIENCE_ID, optional MAILCHIMP_SERVER_PREFIX and BF_WEBINAR_*.
The tool prints names, counts, ids and yes/no answers, never a value. It cannot
send, test-send, schedule, unschedule, pause or resume anything, and it writes
nothing to Mailchimp while EVENT.approved is false.

check and launch-check also report 06 or 07 scheduled while the replay is not
set (BF_WEBINAR_REPLAY_URL) or before 05 has gone: the replay page shows no
offer until the replay is set. That is a warning until 24 hours before 06 goes
out and a problem from then on. When the Mailchimp account's time zone is not
the event's (SAST), they show every time in the account's zone too.

Exit codes
  0  finished with nothing to fix. config-check also exits 0 when the campaign
     is off (dormant). check exits 0 whenever it ran, even when it lists
     problems: read its last line.
  1  something needs your attention: a problem was found (config-check, setup,
     drafts, launch-check, emails, copy-file, self-test; for drafts, also an
     offer deadline while the offer words in event.ts await approval, after
     creating 02-05), a write or a recorded test address was refused, settings
     are missing or invalid (plan, emails, setup, drafts, check), or Mailchimp
     failed or could not be reached.
  2  wrong usage: an unknown mode or option, or an option without its value
     (--allow-test-times needs the emails it applies to, e.g. --allow-test-times 02).`;

/** Emails --skip and --allow-test-times may name: the scheduled campaigns. */
const SKIPPABLE = new Set(CAMPAIGN_EMAIL_IDS);

const SKIP_USAGE =
  "--skip takes an email number from 02 to 07, e.g. --skip 02 (repeat it for several)";
const TEST_TIMES_USAGE =
  "--allow-test-times takes the numbers (02 to 07) of the emails you scheduled at a time you chose, e.g. --allow-test-times 02, or 02,05 for several; every other email must keep its planned time";
const BARE_TEST_TIMES =
  "--allow-test-times needs the emails whose send times you chose, e.g. --allow-test-times 02 (or 02,05 for several): it no longer accepts every email's time at once, so every email you do not name must keep its planned time";

/** "02,05" and repeated options as a sorted list; throws `usage` otherwise. */
function parseEmailIds(values, usage) {
  const ids = new Set();
  for (const value of values) {
    for (const part of value.split(",")) {
      const id = part.trim();
      if (!SKIPPABLE.has(id)) throw new UsageError(usage);
      ids.add(id);
    }
  }
  return [...ids].sort();
}

/**
 * True when --allow-test-times stands without its list of emails: nothing
 * after it, another option, or a mode (an older command line such as
 * `launch-check --allow-test-times`). Refused, so nobody loosens every
 * email's time by accident.
 */
function bareTestTimes(argv) {
  for (let index = 0; index < argv.length; index += 1) {
    const arg = String(argv[index]);
    if (arg === "--") return false;
    if (arg !== "--allow-test-times") continue;
    const next = argv[index + 1];
    if (
      next === undefined ||
      String(next).startsWith("-") ||
      MODES.includes(String(next))
    ) {
      return true;
    }
  }
  return false;
}

/** Throws UsageError; messages never repeat what was typed. */
export function parseCliArgs(argv) {
  if (bareTestTimes(argv)) throw new UsageError(BARE_TEST_TIMES);
  let parsed;
  try {
    parsed = parseArgs({
      args: [...argv],
      options: {
        confirm: { type: "boolean" },
        fake: { type: "boolean" },
        live: { type: "boolean" },
        address: { type: "string" },
        check: { type: "boolean" },
        skip: { type: "string", multiple: true },
        "allow-test-times": { type: "string", multiple: true },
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
      check: false,
      skip: [],
      allowTestTimes: [],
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
  const check = values.check === true;
  const testTimeValues = values["allow-test-times"] ?? [];
  const skipValues = values.skip ?? [];
  if ((live || fake) && mode !== "self-test") {
    throw new UsageError("--fake and --live belong to self-test");
  }
  if (live && fake) {
    throw new UsageError("choose --fake or --live, not both");
  }
  if (address !== null && !(mode === "self-test" && live)) {
    throw new UsageError("--address belongs to self-test --live");
  }
  if (check && mode !== "copy-file") {
    throw new UsageError("--check belongs to copy-file");
  }
  if (
    (skipValues.length > 0 || testTimeValues.length > 0) &&
    mode !== "check" &&
    mode !== "launch-check"
  ) {
    throw new UsageError(
      "--skip and --allow-test-times belong to check and launch-check",
    );
  }
  const skip = parseEmailIds(skipValues, SKIP_USAGE);
  const allowTestTimes = parseEmailIds(testTimeValues, TEST_TIMES_USAGE);
  if (confirm && !WRITE_MODES.has(mode) && !(mode === "self-test" && live)) {
    throw new UsageError(
      `${mode === "self-test" ? "self-test --fake" : mode} never writes to Mailchimp, so it takes no --confirm`,
    );
  }
  return {
    help: false,
    mode,
    confirm,
    live,
    address,
    check,
    skip,
    allowTestTimes,
  };
}

/**
 * The arguments of one mode with every option off (self-test, tests).
 * `allowTestTimes` is a list of email numbers, e.g. ["02"].
 */
export function modeArgs(mode, flags = {}) {
  return {
    help: false,
    mode,
    confirm: false,
    live: false,
    address: null,
    check: false,
    skip: [],
    allowTestTimes: [],
    ...flags,
  };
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
      options.conditions.length <= MAX_SEGMENT_CONDITIONS &&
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
    if (!valid) {
      refuse(
        `${shown}: a saved segment may only test tags, with 1 to ${MAX_SEGMENT_CONDITIONS} conditions`,
      );
    }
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

function emailName(names, emailId) {
  const name = isRecord(names) ? names[emailId] : undefined;
  if (typeof name !== "string" || !name.trim()) {
    throw new TypeError(
      `no name for email ${emailId}: pass EMAIL_NAMES from timing.ts`,
    );
  }
  return name;
}

/**
 * A draft's Mailchimp title, e.g. "webinar-2026-12-04 · 02 · See you
 * tomorrow"; `names` is EMAIL_NAMES from timing.ts.
 */
export function draftTitle(campaignId, emailId, sessionId, names) {
  return `${campaignId} · ${emailId}${sessionId ? ` (${sessionId})` : ""} · ${emailName(names, emailId)}`;
}

function draftLabel(draft) {
  return `${draft.emailId}${draft.sessionId ? ` (${draft.sessionId})` : ""} ${draft.name}`;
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
 * Tags, segments and drafts for one event definition. `names` is
 * EMAIL_NAMES from timing.ts (the drafts' titles).
 *
 * Segments: "<id>: registered" (any seat tag) and "<id>: registered
 * non-buyers". Several sessions: Mailchimp's saved segments take one flat
 * list of conditions under a single any/all match, so "(any seat tag) and not
 * a buyer and not no-offer" cannot be one segment. The non-buyers then
 * become one segment per session k: seat tag k, none of the earlier
 * sessions' seat tags, no buyer tag, no no-offer tag. Together they cover
 * every registered non-buyer exactly once, and 06 and 07 get one draft per
 * such segment, so nobody receives them twice. Each session also gets
 * "<id>: registered (<session>)" (its seat tag), the saved segment its own
 * 02-04 go to: a draft is addressed to a saved segment, never to a tag.
 *
 * Drafts: 02-05 always (02-04 once per session, to that session's own
 * segment, when there are several); 06 and 07 are marked `offerOnly`: the
 * plan uses them only while an offer is set. 01 is a journey, built in
 * Mailchimp.
 *
 * `problems` lists segments that would need more conditions than a
 * Mailchimp segment holds (MAX_SEGMENT_CONDITIONS): planSetup reports them
 * before any write.
 */
export function campaignLayout(definition, { names } = {}) {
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
  ];
  if (several) {
    for (const session of sessions) {
      segments.push({
        key: `registered:${session.id}`,
        name: `${id}: registered (${session.id})`,
        match: "all",
        conditions: [has(session.seatTag)],
      });
    }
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
  const problems = [];
  for (const segment of segments) {
    segment.rule = ruleText(segment);
    if (segment.conditions.length > MAX_SEGMENT_CONDITIONS) {
      problems.push(
        `"${segment.name}" would need ${segment.conditions.length} conditions, but a Mailchimp segment holds at most ${MAX_SEGMENT_CONDITIONS}: the event has too many sessions for the tool's segments`,
      );
    }
  }

  const drafts = [];
  const draft = (emailId, sessionId, target) =>
    drafts.push({
      emailId,
      sessionId,
      name: emailName(names, emailId),
      title: draftTitle(id, emailId, sessionId, names),
      offerOnly: OFFER_EMAIL_IDS.has(emailId),
      target,
    });
  for (const session of several ? sessions : [null]) {
    for (const emailId of ["02", "03", "04"]) {
      draft(emailId, session ? session.id : null, {
        segment: session ? `registered:${session.id}` : "registered",
      });
    }
  }
  draft("05", null, { segment: "registered" });
  for (const emailId of ["06", "07"]) {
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
  return { several, tags, requiredTags, segments, drafts, problems };
}

/** The drafts the plan uses: 06 and 07 only while an offer is set. */
export function usedDrafts(layout, withOffer) {
  return layout.drafts.filter((draft) => withOffer || !draft.offerOnly);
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
 * write: a segment with more conditions than Mailchimp allows, a name that
 * exists more than once, an existing object of the wrong kind or with a
 * different rule, a missing standing tag (setup never creates `webinar` or
 * `premium`; their absence suggests the wrong audience).
 */
export function planSetup(layout, snapshot) {
  const errors = [...(layout.problems ?? [])];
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

/** The id of a draft's saved segment in the inspection, or null. */
function resolveTargetId(draft, layout, snapshot) {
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

/**
 * What drafts would create; `errors` block every write. Drafts the plan does
 * not use (06 and 07 when `withOffer` is false: no offer, or offer words
 * that still await approval) are never created; existing ones are listed in
 * `unused`, untouched.
 */
export function planDrafts(layout, snapshot, audienceId, { withOffer } = {}) {
  if (typeof withOffer !== "boolean") {
    throw new TypeError("planDrafts needs withOffer (true or false)");
  }
  const setup = planSetup(layout, snapshot);
  const errors = [...setup.errors];
  if (setup.tagsToCreate.length > 0 || setup.segmentsToCreate.length > 0) {
    errors.push(
      "the event's tags and segments are not all in place: run setup --confirm first",
    );
  }
  const present = [];
  const toCreate = [];
  const unused = [];
  for (const draft of layout.drafts) {
    const found = snapshot.campaigns.filter(
      (campaign) => campaign.title === draft.title,
    );
    if (draft.offerOnly && !withOffer) {
      for (const campaign of found) unused.push({ draft, campaign });
      continue;
    }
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
  return { errors, present, toCreate, unused };
}

/**
 * An empty, unscheduled regular campaign with placeholders to replace (the
 * subject and preview text are in qa-evidence/webinar-emails/<id>/index.md
 * after `emails`). No reply-to: the owner sets it in Mailchimp.
 */
export function draftBody(draft, targetId, audienceId) {
  return {
    type: "regular",
    recipients: {
      list_id: audienceId,
      segment_opts: { saved_segment_id: targetId },
    },
    settings: {
      title: draft.title,
      subject_line: `[PENDING subject: ${draft.emailId} ${draft.name}]`,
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
/**
 * Every link's href, wherever it sits (comments included): <a>, <area> and
 * Outlook's VML shapes such as <v:roundrect href>, the button Outlook for
 * Windows shows instead of the web one.
 */
const ANCHORS =
  /<(?:a|area|v:[a-z]+)\b[^>]*?\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi;
/**
 * `&nbsp;` is the no-break space (U+00A0), as in HTML, not a plain space: a
 * browser keeps it at the end of a link's address, where it drops a plain
 * space, so "…/join&nbsp;" leads to another page.
 */
const NAMED_ENTITIES = Object.freeze({
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u{a0}",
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

/**
 * A link's address as a browser's URL parser takes it: without the C0
 * controls and spaces (U+0000–U+0020) at either end, and nothing else.
 * JavaScript's trim() also drops a no-break space, a BOM, an ideographic
 * space and the like, which a browser keeps: "…/join" followed by a
 * no-break space opens "/conversation/join%C2%A0", which is another page.
 */
function trimUrl(value) {
  let start = 0;
  let end = value.length;
  while (start < end && value.charCodeAt(start) <= 0x20) start += 1;
  while (end > start && value.charCodeAt(end - 1) <= 0x20) end -= 1;
  return value.slice(start, end);
}

function anchorHrefs(html) {
  return [...html.matchAll(ANCHORS)].map((match) =>
    trimUrl(decodeEntities(match[1] ?? match[2] ?? match[3] ?? "")),
  );
}

/**
 * Elements whose content is text up to their own end tag, never markup, so
 * a link written inside one is never a link. `plaintext` never ends.
 */
const RAW_TEXT_ELEMENTS = new Set([
  "script",
  "style",
  "title",
  "textarea",
  "xmp",
  "iframe",
  "noembed",
  "noframes",
]);
/** Elements read as markup but never shown. */
const UNSHOWN_ELEMENTS = new Set(["head", "template"]);
/** Elements with no content and no end tag. */
const VOID_ELEMENTS = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "source",
  "track",
  "wbr",
]);
/** Elements a browser never closes: hidden, they hide the rest of the email. */
const UNCLOSED_ELEMENTS = new Set(["html", "body"]);
/**
 * Table parts: a browser ends a table cell (or caption) at any of their
 * tags, and with it a link opened inside that cell.
 */
const CELL_EDGES = new Set([
  "table",
  "caption",
  "colgroup",
  "col",
  "thead",
  "tbody",
  "tfoot",
  "tr",
  "td",
  "th",
]);
/** A comment, ended as a browser ends it: <!-->, <!--->, --> or --!>. */
const COMMENT = /<!--(?:-?>|[\s\S]*?--!?>)/y;
/** An Outlook conditional comment's start: <!--[if mso]> or <![if mso]>. */
const CONDITION = /<!(?:--)?\[if\b([^\]]*)\]>/iy;
/** Its end: <![endif]--> or <![endif]>. */
const END_CONDITION = /<!\[endif\](?:--)?>?/gi;
/**
 * Characters that show nothing: the soft hyphen, the grapheme joiner, the
 * Mongolian vowel separator, the zero-width spaces, joiners and direction
 * marks, the word joiner, the invisible maths operators (function
 * application, times, separator, plus), the BOM.
 */
const INVISIBLE_CODES = new Set([
  0xad, 0x34f, 0x180e, 0x200b, 0x200c, 0x200d, 0x200e, 0x200f, 0x2060, 0x2061,
  0x2062, 0x2063, 0x2064, 0xfeff,
]);
/**
 * Their HTML names, which decodeEntities leaves as they are. HTML names are
 * case-sensitive: a browser shows "&ZWNJ;" or "&zerowidthspace;" as text,
 * so only the exact names count as nothing.
 */
const INVISIBLE_ENTITIES =
  /&(?:shy|zwnj|zwj|lrm|rlm|ZeroWidthSpace|NegativeVeryThinSpace|NegativeThinSpace|NegativeMediumSpace|NegativeThickSpace|NoBreak|ApplyFunction|af|InvisibleTimes|it|InvisibleComma|ic);/g;

/** White space inside a tag, as the HTML tokenizer has it (a CR counts). */
function isTagSpace(character) {
  return (
    character === " " ||
    character === "\n" ||
    character === "\t" ||
    character === "\f" ||
    character === "\r"
  );
}

/**
 * The start or end tag whose "<" is at `at`, read as a browser's HTML
 * tokenizer reads it: `{ name, closing, selfClosing, attributes, end }`,
 * names in lower case, values decoded (of two same-named attributes the
 * first wins) and `end` just past the tag's ">". A quote opens a value only
 * right after "=": a value missing its closing quote runs on to the next
 * quote of its kind, swallowing any ">" and "<a …>" on the way, and a quote
 * anywhere else is a plain character. Values are never trimmed, as in a
 * browser (a link's address is trimmed later, as its URL parser does:
 * trimUrl), and a NUL in one becomes U+FFFD. Null when the tag never ends:
 * a browser then drops it and the rest of the email with it.
 */
function readTag(html, at) {
  const closing = html[at + 1] === "/";
  let name = "";
  const attributes = new Map();
  let key = null;
  let value = "";
  const keep = () => {
    if (key !== null && !attributes.has(key)) {
      attributes.set(key, decodeEntities(value));
    }
    key = null;
    value = "";
  };
  // The tokenizer turns a NUL in a value into U+FFFD, which the URL parser
  // then keeps, where it would drop a NUL at a link's end.
  const addToValue = (character) => {
    value += character === "\u{0}" ? "\u{fffd}" : character;
  };
  const tag = (end, selfClosing) => {
    keep();
    return { name: name.toLowerCase(), closing, selfClosing, attributes, end };
  };
  let state = "name";
  let i = at + (closing ? 2 : 1);
  // `continue` reads the same character again in the new state.
  while (i < html.length) {
    const character = html[i];
    const space = isTagSpace(character);
    switch (state) {
      case "name":
        if (space) state = "before";
        else if (character === "/") state = "slash";
        else if (character === ">") return tag(i + 1, false);
        else name += character;
        break;
      case "before": // before an attribute's name
        if (space) break;
        if (character === "/" || character === ">") {
          state = "afterKey";
          continue;
        }
        keep();
        state = "key";
        if (character === "=") {
          // Here "=" is the first character of a name, not a value's start.
          key = "=";
          break;
        }
        key = "";
        continue;
      case "key":
        if (space || character === "/" || character === ">") {
          state = "afterKey";
          continue;
        }
        if (character === "=") state = "beforeValue";
        else key += character.toLowerCase();
        break;
      case "afterKey":
        if (space) break;
        if (character === "/") state = "slash";
        else if (character === "=") state = "beforeValue";
        else if (character === ">") return tag(i + 1, false);
        else {
          keep();
          key = "";
          state = "key";
          continue;
        }
        break;
      case "beforeValue":
        if (space) break;
        if (character === '"') state = "double";
        else if (character === "'") state = "single";
        else if (character === ">") return tag(i + 1, false);
        else {
          state = "unquoted";
          continue;
        }
        break;
      case "double":
      case "single":
        if (character === (state === "double" ? '"' : "'")) {
          state = "afterValue";
        } else {
          addToValue(character);
        }
        break;
      case "unquoted":
        if (space) state = "before";
        else if (character === ">") return tag(i + 1, false);
        else addToValue(character);
        break;
      case "afterValue":
        if (space) state = "before";
        else if (character === "/") state = "slash";
        else if (character === ">") return tag(i + 1, false);
        else {
          state = "before";
          continue;
        }
        break;
      case "slash":
        if (character === ">") return tag(i + 1, true);
        state = "before";
        continue;
    }
    i += 1;
  }
  return null;
}

/** Where a bogus comment (<!x…>, <?…>, </1…>) ends: just past its first ">". */
function bogusCommentEnd(html, at) {
  const close = html.indexOf(">", at + 2);
  return close === -1 ? -1 : close + 1;
}

/**
 * Whether Outlook for Windows shows a conditional block: "mso" or
 * "gte mso 9", alone or as one choice of several ("mso | IE"). Anything
 * else, "!mso" included, counts as not shown: the safe side for a check of
 * what Outlook readers can click.
 */
function outlookShows(condition) {
  return condition
    .toLowerCase()
    .replace(/[()]/g, " ")
    .split("|")
    .some((choice) => /^\s*(?:gte\s+mso\s+9|mso)\s*$/.test(choice));
}

/**
 * The piece of markup whose "<" is at `at`, as a browser reads it: null
 * when that "<" is only text, else `{ end, tag }`, `end` just past it (-1
 * when it runs to the end of the email) and `tag` a start or end tag
 * (readTag), or null for a comment, a <!DOCTYPE>, <?…> and the like. With
 * `outlook`, conditional comments are read as Outlook for Windows reads
 * them: a block it shows (outlookShows) is markup like any other, and any
 * other block is skipped up to its <![endif]>.
 */
function readMarkup(html, at, outlook) {
  const next = html[at + 1] ?? "";
  if (next === "!") {
    if (outlook) {
      CONDITION.lastIndex = at;
      const condition = CONDITION.exec(html);
      if (condition) {
        if (outlookShows(condition[1])) {
          return { end: CONDITION.lastIndex, tag: null };
        }
        END_CONDITION.lastIndex = CONDITION.lastIndex;
        const found = END_CONDITION.exec(html);
        return { end: found ? END_CONDITION.lastIndex : -1, tag: null };
      }
    }
    if (html.startsWith("<!--", at)) {
      COMMENT.lastIndex = at;
      return { end: COMMENT.exec(html) ? COMMENT.lastIndex : -1, tag: null };
    }
    return { end: bogusCommentEnd(html, at), tag: null };
  }
  if (next === "?") return { end: bogusCommentEnd(html, at), tag: null };
  if (next === "/") {
    const first = html[at + 2] ?? "";
    if (first === "") return null;
    if (first === ">") return { end: at + 3, tag: null };
    if (!/^[A-Za-z]$/.test(first)) {
      return { end: bogusCommentEnd(html, at), tag: null };
    }
  } else if (!/^[A-Za-z]$/.test(next)) {
    return null;
  }
  const tag = readTag(html, at);
  return { end: tag ? tag.end : -1, tag };
}

/**
 * True when an element's own tag hides it: the hidden attribute, or an
 * inline display:none or visibility:hidden; for Outlook for Windows also
 * mso-hide:all, with which the approved emails hide their web buttons
 * there, because Outlook shows their VML buttons instead.
 */
function hiddenByTag(attributes, outlook) {
  if (attributes.has("hidden")) return true;
  const style = (attributes.get("style") ?? "").replace(
    /\/\*[\s\S]*?\*\//g,
    "",
  );
  return style.split(";").some((declaration) => {
    const [property, ...rest] = declaration.split(":");
    const value = rest
      .join(":")
      .replace(/!\s*important\s*$/i, "")
      .trim()
      .toLowerCase();
    switch (property.trim().toLowerCase()) {
      case "display":
        return value === "none";
      case "visibility":
        return value === "hidden" || value === "collapse";
      case "mso-hide":
        return outlook && value === "all";
      default:
        return false;
    }
  });
}

/** Words a reader would see: more than spaces, invisible marks or merge tags. */
function hasWords(fragment) {
  const text = decodeEntities(fragment)
    .replace(MERGE_TAGS, "")
    .replace(INVISIBLE_ENTITIES, "");
  return [...text].some(
    (character) =>
      !/\s/.test(character) && !INVISIBLE_CODES.has(character.codePointAt(0)),
  );
}

/**
 * The hrefs of the links a reader can click in an email's html, read the
 * way a browser reads it (readMarkup, readTag) or, with `outlook`, the way
 * Outlook for Windows does: there an <!--[if mso]> block shows and an
 * <!--[if !mso]> block does not, mso-hide:all hides, and a VML shape's href
 * (the Outlook button) is a link.
 *
 * A link counts only where it is shown: never inside a comment, the head, a
 * script, style, title, template or textarea, or an element its own tag
 * hides (hiddenByTag). Such a part ends only at its own end tag once every
 * element opened inside it has closed; before that a browser may ignore
 * that end tag (a table cell, or another element still open, makes it), so
 * the part keeps hiding, and one never closed hides the rest of the email:
 * the safe side for a launch check. An <a> must also have something to
 * click, words or an image, and ends with the table cell it opened in.
 *
 * An image map's <area> never counts: a reader can click one only over a
 * shown image that names its map, and none of the approved emails has one,
 * so an email whose only link to a destination is an <area> fails the
 * check (the safe side). The links list in scanDraftContent still checks
 * every href, comments and <area> included.
 */
function clickableHrefs(html, { outlook = false } = {}) {
  const hrefs = [];
  /** The element hiding what follows, and the elements open inside it. */
  let hidden = null;
  /**
   * The open <a>: its href, whether it has anything to click yet, and how
   * many tables opened inside it are still open.
   */
  let anchor = null;
  const closeAnchor = () => {
    if (anchor?.clickable) hrefs.push(anchor.href);
    anchor = null;
  };
  /** Where the text since the last piece of markup starts. */
  let from = 0;
  const readWords = (to) => {
    if (anchor && !hidden && hasWords(html.slice(from, to))) {
      anchor.clickable = true;
    }
  };
  let at = html.indexOf("<");
  while (at !== -1) {
    const piece = readMarkup(html, at, outlook);
    if (piece === null) {
      at = html.indexOf("<", at + 1);
      continue;
    }
    readWords(at);
    if (piece.end === -1) {
      // A tag or comment that never ends: a browser shows nothing after it.
      from = html.length;
      break;
    }
    from = piece.end;
    at = html.indexOf("<", from);
    const { tag } = piece;
    if (!tag) continue;
    const { name, attributes } = tag;
    // A table opened inside a link is part of it; any other table part ends
    // the cell the link opened in, and the link with it.
    if (anchor && CELL_EDGES.has(name)) {
      if (name !== "table") {
        if (anchor.tables === 0) closeAnchor();
      } else if (!tag.closing) {
        anchor.tables += 1;
      } else if (anchor.tables > 0) {
        anchor.tables -= 1;
      } else {
        closeAnchor();
      }
    }
    // Links never nest: any <a> or </a> ends the one before.
    if (name === "a") closeAnchor();
    if (tag.closing) {
      if (hidden) {
        const { open } = hidden;
        if (open.length > 0) {
          if (open[open.length - 1] === name) open.pop();
        } else if (name === hidden.name && !UNCLOSED_ELEMENTS.has(name)) {
          hidden = null;
        }
      }
      continue;
    }
    if (name === "plaintext") {
      from = html.length;
      break;
    }
    if (RAW_TEXT_ELEMENTS.has(name)) {
      const end = new RegExp(`</${name}(?=[\\t\\n\\f\\r />])`, "gi");
      end.lastIndex = from;
      const found = end.exec(html);
      const close = found ? readTag(html, found.index) : null;
      if (!close) {
        from = html.length;
        break;
      }
      from = close.end;
      at = html.indexOf("<", from);
      continue;
    }
    // Outlook reads "<x/>" as an element that is already closed.
    const opens = !VOID_ELEMENTS.has(name) && !(outlook && tag.selfClosing);
    if (hidden) {
      if (opens) hidden.open.push(name);
      continue;
    }
    if (UNSHOWN_ELEMENTS.has(name) || hiddenByTag(attributes, outlook)) {
      // Nothing inside counts, the element itself included.
      if (opens) hidden = { name, open: [] };
      continue;
    }
    if (name === "a") {
      if (attributes.has("href")) {
        anchor = { href: attributes.get("href"), clickable: false, tables: 0 };
      }
    } else if (outlook && name.startsWith("v:")) {
      if (attributes.has("href")) hrefs.push(attributes.get("href"));
    } else if (name === "img" && anchor) {
      anchor.clickable = true;
    }
  }
  readWords(html.length);
  closeAnchor();
  return hrefs;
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
 * The expectations for one email's links. `joinPath` and `calendarPath` are
 * JOIN_PATH and CALENDAR_PATH from src/lib/webinar-campaign/calendar.ts,
 * `replayPath` REPLAY_PATH from public-routes.ts (needed for an email that
 * must link to the replay page). Emails link only to www.bouncing-forward.com
 * pages and Mailchimp's merge-tag links: never the meeting, never the replay
 * host (the BF replay page links out to it), never a Preview. `required`
 * lists the destinations the draft's email must link to (EMAIL_DESTINATIONS).
 */
export function contentContext(
  definition,
  draft,
  { strict = false, joinPath, calendarPath, replayPath = null },
) {
  if (typeof joinPath !== "string" || typeof calendarPath !== "string") {
    throw new TypeError("contentContext needs joinPath and calendarPath");
  }
  const required = EMAIL_DESTINATIONS[draft.emailId] ?? [];
  if (required.includes("replay") && typeof replayPath !== "string") {
    throw new TypeError("contentContext needs replayPath for this email");
  }
  return {
    strict,
    meetingHosts: [...definition.meetingHosts, ...EXTRA_MEETING_HOSTS],
    replayHosts: [...definition.replayHosts],
    joinPath,
    calendarPath,
    joinUrls: expectedLinks(definition, draft, joinPath),
    calendarUrls: expectedLinks(definition, draft, calendarPath),
    joinHint: linkHint(definition, draft, joinPath),
    calendarHint: linkHint(definition, draft, calendarPath),
    replayUrls: new Set(
      typeof replayPath === "string"
        ? [`${EMAIL_LINK_ORIGIN}${replayPath}`]
        : [],
    ),
    replayHint: replayPath,
    required,
  };
}

/** A www.bouncing-forward.com link's problem, or null. */
function siteLinkProblem(url, context) {
  const path = url.pathname.toLowerCase();
  const exact = `${url.origin}${url.pathname}${url.search}`;
  if (/^\/webinar(?:\/|$)/.test(path)) {
    return "a link to the ended October page (/webinar)";
  }
  if (path.startsWith(context.joinPath) || /(?:^|\/)join(?:\/|$)/.test(path)) {
    if (url.hash || !context.joinUrls.has(exact)) {
      return `a joining link that is not the stable BF join link (${context.joinHint})`;
    }
  } else if (path.startsWith(context.calendarPath)) {
    if (url.hash || !context.calendarUrls.has(exact)) {
      return `a calendar link that is not the BF calendar file (${context.calendarHint})`;
    }
  }
  return null;
}

/**
 * One clickable link's problem, or null. Allowed: https://www.bouncing-forward.com
 * pages (join and calendar links exactly as expected) and a whole Mailchimp
 * merge tag such as *|UNSUB|*. `lenient` (the draft checks) also lets an
 * empty or in-page "#" link pass. `raw` is trimmed only as a browser trims
 * it (trimUrl). Messages name hosts at most.
 */
function linkProblem(raw, context, { lenient = false } = {}) {
  const href = trimUrl(raw);
  if (MERGE_TAG_ONLY.test(href)) return null;
  if (lenient && (!href || href.startsWith("#"))) return null;
  if (!href) return "an empty link";
  if (/^mailto:/i.test(href)) return MESSAGES.mailto;
  let url;
  try {
    url = new URL(href.startsWith("//") ? `https:${href}` : href);
  } catch {
    return "a link that is not a full https:// address";
  }
  const host = url.hostname.toLowerCase();
  if (isUnder(host, context.meetingHosts)) return MESSAGES.meeting;
  if (isUnder(host, PREVIEW_HOSTS)) return MESSAGES.preview;
  if (isUnder(host, context.replayHosts)) {
    return `a link to the replay host (${host}): link to the BF replay page (/conversation/replay) instead`;
  }
  if (url.protocol !== "https:") {
    return url.protocol === "http:"
      ? "an http:// link: use https://"
      : "a link that is not a web address";
  }
  if (host !== EMAIL_LINK_HOST) {
    return isUnder(host, [BF_MAIL_DOMAIN])
      ? `a link to ${host}: use ${EMAIL_LINK_ORIGIN}`
      : `a link to another site (${host})`;
  }
  if (url.port || url.username || url.password) {
    return `a ${EMAIL_LINK_HOST} link with a port or a user name: use the plain address`;
  }
  return siteLinkProblem(url, context);
}

function classifyLink(raw, context) {
  const message = linkProblem(raw, context, { lenient: true });
  return message ? { level: "problem", message } : null;
}

/**
 * The destination ("join", "calendar" or "replay") a clickable link reaches
 * exactly as expected for this email, or null.
 */
function destinationOf(raw, context) {
  const href = trimUrl(raw);
  if (!href || linkProblem(href, context) !== null) return null;
  let url;
  try {
    url = new URL(href.startsWith("//") ? `https:${href}` : href);
  } catch {
    return null;
  }
  if (url.hash) return null;
  const exact = `${url.origin}${url.pathname}${url.search}`;
  if (context.joinUrls.has(exact)) return "join";
  if (context.calendarUrls.has(exact)) return "calendar";
  if (context.replayUrls?.has(exact)) return "replay";
  return null;
}

/** The finding for an email without a link to one of its destinations. */
function missingDestination(destination, context) {
  switch (destination) {
    case "join":
      return `no link to the stable BF join link (${context.joinHint}): its join button must point there`;
    case "calendar":
      return `no link to the BF calendar file (${context.calendarHint}): its calendar link must point there`;
    default:
      return `no link to the BF replay page (${context.replayHint}): its replay link must point there`;
  }
}

/**
 * The finding for an email whose web link reaches a destination while
 * Outlook for Windows readers have no link there: Outlook hides the web
 * button and shows its VML twin, whose address can drift on its own.
 */
function missingOutlookDestination(destination, context) {
  switch (destination) {
    case "join":
      return `no link to the stable BF join link (${context.joinHint}) in Outlook for Windows: its Outlook (VML) button must point there too`;
    case "calendar":
      return `no link to the BF calendar file (${context.calendarHint}) in Outlook for Windows: its Outlook (VML) link must point there too`;
    default:
      return `no link to the BF replay page (${context.replayHint}) in Outlook for Windows: its Outlook (VML) button must point there too`;
  }
}

/**
 * Scans one draft body (Mailchimp's html and plain_text) and returns
 * findings `{ level: "problem" | "warning" | "info", message }`. A body with
 * words must carry a clickable link to each destination its email needs
 * (context.required): a problem when strict (launch-check), else a warning.
 * Only a link a reader can click counts (clickableHrefs): not one inside a
 * comment or a hidden part, not one with nothing to click and not an image
 * map's <area> (Codex W1 round 3 #2). That holds in Outlook for Windows
 * too, where the VML button stands in for the web one. Messages name hosts
 * at most, never a full address.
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
  if (words) {
    const reached = (outlook) =>
      new Set(
        clickableHrefs(html, { outlook }).map((href) =>
          destinationOf(href, context),
        ),
      );
    const inBrowsers = reached(false);
    const inOutlook = reached(true);
    const level = context.strict ? "problem" : "warning";
    for (const destination of context.required ?? []) {
      if (!inBrowsers.has(destination)) {
        add(level, missingDestination(destination, context));
      } else if (!inOutlook.has(destination)) {
        add(level, missingOutlookDestination(destination, context));
      }
    }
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
    : "the event facts are pending approval (EVENT.approved is false in src/lib/webinar-campaign/event.ts)";
}

/**
 * Whether an offer is set in this terminal, by the same rule as config.ts:
 * BF_WEBINAR_OFFER_ENDS_AT set means an offer (06 and 07 are planned).
 * `known` is false when it is set but not a valid date-time.
 */
function offerSetting(ctx) {
  const name = ctx.mods.campaign.SETTINGS.offerEndsAt;
  const raw = text(ctx.env[name]).trim();
  if (!raw) return { name, known: true, withOffer: false };
  return ctx.mods.config.parseOffsetDateTime(raw)
    ? { name, known: true, withOffer: true }
    : { name, known: false, withOffer: false };
}

/** True when BF_WEBINAR_OFFER_ENDS_AT holds anything in this terminal. */
function offerDeadlineSet(ctx) {
  return Boolean(text(ctx.env[ctx.mods.campaign.SETTINGS.offerEndsAt]).trim());
}

/**
 * The problem when an offer deadline is set while the offer words in
 * event.ts still await approval (campaign.ts offerWordsReady is not true):
 * the site then hides the offer, so 06 and 07 must not go out either. Null
 * otherwise. Names the setting, never its value.
 */
function offerWordsProblem(definition, settingName, deadlineSet) {
  if (!deadlineSet || definition.offerWordsReady === true) return null;
  return `the offer words in event.ts still await approval, so the offer stays hidden; approve them or remove the deadline setting ${settingName}`;
}

/**
 * The campaign the settings in this terminal describe. While the event is
 * pending approval, the same settings are read as if it were approved, so
 * plan and emails can still show a preview (`preview: true`).
 */
function resolveForPreview(ctx) {
  const { mods, env, definition } = ctx;
  const config = mods.config.readCampaignConfig(env, definition);
  if (config.kind === "ready") {
    return { config, campaign: config.campaign, preview: false };
  }
  if (config.kind === "invalid" && !definition.approved) {
    const candidate = mods.config.readCampaignConfig(env, {
      ...definition,
      approved: true,
    });
    if (candidate.kind === "ready") {
      return { config, campaign: candidate.campaign, preview: true };
    }
  }
  return { config, campaign: null, preview: false };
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

/**
 * "Friday 4 December 2026 07:00 SAST (2026-12-04 05:00 UTC)". With
 * `accountZone` (the Mailchimp account's zone, when it is not the event's)
 * the clock Mailchimp's scheduler shows is added: "...; 10:30 Asia/Kolkata",
 * with its date when that differs.
 */
function formatter(mods, definition, accountZone = null) {
  const { timing } = mods;
  const zone = definition.timeZone;
  const label = definition.timeZoneLabel;
  return (date) => {
    const day = timing.formatLocalDate(date, zone);
    const local = `${day} ${timing.formatLocalTime(date, zone)} ${label}`;
    if (!accountZone) return `${local} (${utcText(date)})`;
    const otherDay = timing.formatLocalDate(date, accountZone);
    return `${local} (${utcText(date)}; ${otherDay === day ? "" : `${otherDay} `}${timing.formatLocalTime(date, accountZone)} ${accountZone})`;
  };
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
  // Checked whenever the campaign is not off, like every other setting.
  const wordsProblem = offerWordsProblem(
    definition,
    mods.campaign.SETTINGS.offerEndsAt,
    offerDeadlineSet(ctx),
  );
  if (config.kind === "invalid") {
    out.line("config-check: invalid");
    for (const problem of config.problems) out.line(`  - ${problem}`);
    if (wordsProblem) out.line(`  PROBLEM  ${wordsProblem}`);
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
  if (wordsProblem) out.line(`  PROBLEM  ${wordsProblem}`);
  return { code: problems.length > 0 || wordsProblem ? 1 : 0 };
}

function audienceText(email, definition) {
  const id = definition.id;
  switch (email.audience) {
    case "session-seat":
      return `segment "${id}: registered (${email.sessionId ?? "(unknown)"})"`;
    case "registered":
      return `segment "${id}: registered"`;
    case "registered-non-buyers":
      return definition.sessions.length > 1
        ? `segments "${id}: registered non-buyers (<session>)", one draft each`
        : `segment "${id}: registered non-buyers"`;
    default:
      return String(email.audience);
  }
}

function modePlan(ctx) {
  const { out, mods, definition } = ctx;
  const { config, campaign, preview } = resolveForPreview(ctx);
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
      "PREVIEW: the event facts are pending approval, so these are the code's proposed names and the campaign cannot switch on yet",
    );
  }
  for (const session of campaign.sessions) {
    out.line(
      `session ${session.id}: starts ${when(session.startsAt)}, ends ${timing.formatLocalTime(session.endsAt, zone)} ${definition.timeZoneLabel}`,
    );
  }
  const plan = timing.emailPlan(campaign);
  const several = campaign.sessions.length > 1;
  for (const email of plan) {
    const id = `${email.id}${several && email.sessionId ? ` (${email.sessionId})` : ""}`;
    const name = emailName(timing.EMAIL_NAMES, email.id);
    if (email.kind === "flow") {
      out.line(
        `${id.padEnd(9)} journey   ${name}: immediately when the tag ${email.triggerTag} is first added (you build this journey in Mailchimp)`,
      );
      continue;
    }
    const rule = `${email.rule.charAt(0).toLowerCase()}${email.rule.slice(1)}`;
    out.line(
      `${id.padEnd(9)} campaign  ${name}: ${when(email.sendAt)}${email.holdUntilReplay ? ", held until the replay is ready" : ""}`,
    );
    out.line(
      `${"".padEnd(20)}to ${audienceText(email, definition)}; rule: ${rule}`,
    );
  }
  if (!campaign.offer) {
    out.line(
      `06, 07    not planned: there is no offer (${mods.campaign.SETTINGS.offerEndsAt} is not set)`,
    );
  }
  const wordsProblem = offerWordsProblem(
    definition,
    mods.campaign.SETTINGS.offerEndsAt,
    campaign.offer !== null,
  );
  if (wordsProblem) out.line(`  PROBLEM  ${wordsProblem}`);
  const problems = timing.planProblems(campaign, plan, ctx.now());
  out.line(`plan problems now: ${problems.length ? problems.length : "none"}`);
  for (const problem of problems) out.line(`  - ${problem}`);
  return { code: 0 };
}

// ── emails and copy-file: local files only ─────────────────────────────────

/** A path for messages: relative to the repo when inside it, "/" separators. */
function displayPath(url) {
  const absolute = fileURLToPath(url);
  const fromRoot = relative(fileURLToPath(ROOT_URL), absolute);
  const inside =
    fromRoot !== "" && !fromRoot.startsWith("..") && !isAbsolute(fromRoot);
  const shown = (inside ? fromRoot : absolute).split(sep).join("/");
  return url.href.endsWith("/") && !shown.endsWith("/") ? `${shown}/` : shown;
}

function toFileUrl(value, directory) {
  const url = value instanceof URL ? value : pathToFileURL(String(value));
  return directory && !url.href.endsWith("/") ? new URL(`${url.href}/`) : url;
}

/** The local files a run uses; tests and rehearsals may point elsewhere. */
export function resolvePaths(paths = {}) {
  return {
    templates: toFileUrl(paths.templates ?? DEFAULT_PATHS.templates, true),
    emails: toFileUrl(paths.emails ?? DEFAULT_PATHS.emails, true),
    copyFile: toFileUrl(paths.copyFile ?? DEFAULT_PATHS.copyFile, false),
  };
}

/** Written next to the target, then renamed over it. */
function writeFileAtomic(url, contents) {
  mkdirSync(new URL("./", url), { recursive: true });
  const temporary = new URL(`./.webinar-campaign-${randomUUID()}.tmp`, url);
  writeFileSync(temporary, contents, "utf8");
  renameSync(temporary, url);
}

const TEMPLATE_PLACEHOLDER = /\{\{([^{}]*)\}\}/g;
const HTML_COMMENT = /<!--([\s\S]*?)-->/g;
const HTML_TAG = /<([a-zA-Z][\w:-]*)\b((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
const HTML_ATTRIBUTE =
  /([^\s"'=<>/]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
const CSS_URL = /url\(\s*(["']?)([^"')]*)\1\s*\)/gi;
const RESOURCE_ATTRIBUTES = new Set([
  "src",
  "srcset",
  "background",
  "poster",
  "lowsrc",
  "dynsrc",
  "data",
]);
const LINK_ATTRIBUTES = new Set(["href", "action", "formaction", "xlink:href"]);
/** "[Offer heading — pending approval]" and the like, from event.ts. */
const PENDING_WORDS = /\[[^\]]*\bpending\b[^\]]*\]/i;
const SITE_PATH = /^\/(?!\/)[^\s\\]*$/;

function shownPlaceholder(name) {
  return /^[A-Za-z0-9_ ]{1,40}$/.test(name) ? `{{${name}}}` : "{{...}}";
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * The template's status comment, <!-- STATUS: ... --> on the line right
 * under the header: it is for the people editing the template and never
 * reaches a rendered email.
 */
const TEMPLATE_STATUS = /^<!--[ \t]*STATUS:[^\n]*?-->[ \t]*\n?/;

/**
 * Splits a template into its header comment (EMAIL, SUBJECT, PREVIEW,
 * SEND) and its HTML. A header line may wrap onto the next line. The status
 * line directly under the header is dropped; every other comment stays.
 */
export function parseEmailTemplate(source, emailId) {
  const problems = [];
  const raw = String(source);
  // A byte-order mark (U+FEFF) some editors write first is not content.
  const normalised = (
    raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw
  ).replace(/\r\n?/g, "\n");
  const match = /^\s*<!--([\s\S]*?)-->[ \t]*\n?/.exec(normalised);
  if (!match) {
    return {
      problems: [
        "it does not start with the header comment (EMAIL, SUBJECT, PREVIEW, SEND)",
      ],
      subject: "",
      preview: "",
      send: "",
      body: "",
    };
  }
  const header = new Map();
  let last = null;
  for (const raw of match[1].split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    const field = /^([A-Z][A-Z_]*):\s*(.*)$/.exec(line);
    if (field) {
      const [, key, value] = field;
      if (!TEMPLATE_HEADER_KEYS.includes(key)) {
        problems.push(
          `its header has an unknown line "${key}:" (the header holds EMAIL, SUBJECT, PREVIEW and SEND)`,
        );
        last = null;
      } else if (header.has(key)) {
        problems.push(`its header has ${key}: twice`);
        last = null;
      } else {
        header.set(key, value.trim());
        last = key;
      }
    } else if (last) {
      header.set(last, `${header.get(last)} ${line}`.trim());
    } else {
      problems.push("its header comment has a line that is not KEY: value");
    }
  }
  if (header.get("EMAIL") !== emailId) {
    problems.push(`its header does not say EMAIL: ${emailId}`);
  }
  if (!header.get("SUBJECT")) problems.push("its header has no SUBJECT");
  if (!header.get("PREVIEW")) problems.push("its header has no PREVIEW");
  const rest = normalised.slice(match[0].length).replace(/^\s+/, "");
  const body = rest.replace(TEMPLATE_STATUS, "").replace(/^\s+/, "");
  if (!body.trim()) problems.push("it has no HTML after the header");
  return {
    problems,
    subject: header.get("SUBJECT") ?? "",
    preview: header.get("PREVIEW") ?? "",
    send: header.get("SEND") ?? "",
    body,
  };
}

/** The IF/END IF blocks of a body, checked: known names, balanced, flat. */
function templateBlocks(body) {
  const problems = [];
  const markers = [];
  for (const match of body.matchAll(HTML_COMMENT)) {
    const content = match[1].trim();
    const open = /^IF\s+([A-Z][A-Z_]*)$/.exec(content);
    const close = /^END\s+IF\s+([A-Z][A-Z_]*)$/.exec(content);
    if (!open && !close) {
      if (
        /^(?:END\s*)?IF\b/.test(content) ||
        /^end\s*if\b/i.test(content) ||
        /^if\s+(?:offer|code|subheadline)\b/i.test(content)
      ) {
        problems.push(
          "a block marker is not written as <!-- IF NAME --> or <!-- END IF NAME --> (the blocks are OFFER, CODE and SUBHEADLINE)",
        );
      }
      continue;
    }
    const name = (open ?? close)[1];
    if (!EMAIL_BLOCKS.includes(name)) {
      problems.push(
        `unknown block ${open ? "IF" : "END IF"} ${name} (the blocks are OFFER, CODE and SUBHEADLINE)`,
      );
      continue;
    }
    markers.push({
      kind: open ? "open" : "close",
      name,
      start: match.index,
      end: match.index + match[0].length,
    });
  }
  const blocks = [];
  let current = null;
  for (const marker of markers) {
    if (marker.kind === "open") {
      if (current) {
        problems.push(
          `blocks do not nest: IF ${marker.name} is inside IF ${current.name}`,
        );
        return { blocks: [], problems };
      }
      current = marker;
    } else if (!current) {
      problems.push(`END IF ${marker.name} has no IF ${marker.name} before it`);
      return { blocks: [], problems };
    } else if (current.name !== marker.name) {
      problems.push(`END IF ${marker.name} closes IF ${current.name}`);
      return { blocks: [], problems };
    } else {
      blocks.push({ name: marker.name, open: current, close: marker });
      current = null;
    }
  }
  if (current) problems.push(`IF ${current.name} is never closed`);
  return { blocks, problems };
}

/** A marker's span, widened to its whole line when it stands on its own. */
function markerSpan(body, marker) {
  const lineStart = body.lastIndexOf("\n", marker.start - 1) + 1;
  const newline = body.indexOf("\n", marker.end);
  const lineEnd = newline === -1 ? body.length : newline + 1;
  const before = body.slice(lineStart, marker.start);
  const after = body.slice(marker.end, newline === -1 ? body.length : newline);
  return /^[ \t]*$/.test(before) && /^[ \t]*$/.test(after)
    ? [lineStart, lineEnd]
    : [marker.start, marker.end];
}

/**
 * Keeps a block's inside, without its marker lines, when its condition
 * holds, and removes the whole block otherwise.
 */
function applyBlocks(body, blocks, conditions) {
  const cuts = [];
  for (const block of blocks) {
    const open = markerSpan(body, block.open);
    const close = markerSpan(body, block.close);
    if (conditions[block.name]) cuts.push(open, close);
    else cuts.push([open[0], close[1]]);
  }
  cuts.sort((a, b) => a[0] - b[0]);
  let result = "";
  let at = 0;
  for (const [from, to] of cuts) {
    if (from > at) result += body.slice(at, from);
    at = Math.max(at, to);
  }
  return result + body.slice(at);
}

/**
 * The longest promo code the site took before W4. Emails prepared back then
 * hold it as it is, and must still read as current.
 */
const OLD_CODE_MAX = 30;

/** The promo code in an email: a longer one may break, to fit a phone. */
function codeHtml(code) {
  const shown = escapeHtml(code);
  return code.length > OLD_CODE_MAX
    ? `<span style="display:inline-block;word-break:break-all;">${shown}</span>`
    : shown;
}

/**
 * Renders one parsed template: the IF blocks first, then
 * every placeholder (HTML-escaped in the body, as written in the subject
 * and preview). `values` holds the placeholders that have a value for this
 * email; `unavailable` says why the others have none. The html is empty
 * whenever there is a problem.
 */
export function renderEmailTemplate(
  template,
  { values, unavailable = {}, conditions },
) {
  const problems = [...template.problems];
  const notes = [];
  const add = (message) => {
    if (!problems.includes(message)) problems.push(message);
  };
  const failed = () => ({
    html: "",
    subject: "",
    preview: "",
    problems,
    notes,
  });
  if (problems.length > 0) return failed();
  const parts = [
    ["the subject", template.subject],
    ["the preview", template.preview],
    ["the body", template.body],
  ];
  for (const [part, value] of parts) {
    for (const match of value.matchAll(TEMPLATE_PLACEHOLDER)) {
      if (!EMAIL_PLACEHOLDERS.includes(match[1])) {
        add(`${part} has an unknown placeholder ${shownPlaceholder(match[1])}`);
      }
    }
    if (value.replace(TEMPLATE_PLACEHOLDER, "").includes("{{")) {
      add(`${part} has a {{ that does not form a placeholder`);
    }
  }
  const { blocks, problems: blockProblems } = templateBlocks(template.body);
  for (const problem of blockProblems) add(problem);
  if (problems.length > 0) return failed();

  const body = applyBlocks(template.body, blocks, conditions);
  if (conditions.OFFER && !conditions.CODE) {
    for (const [part, value] of [
      ["the subject", template.subject],
      ["the preview", template.preview],
      ["the body", body],
    ]) {
      if (value.includes("{{OFFER_CODE}}")) {
        notes.push(
          `${part} uses {{OFFER_CODE}} outside <!-- IF CODE -->, and no code is set: it is left empty there`,
        );
      }
    }
  }
  const fill = (value, part, escape) =>
    value.replace(TEMPLATE_PLACEHOLDER, (whole, name) => {
      if (
        Object.prototype.hasOwnProperty.call(values, name) &&
        typeof values[name] === "string"
      ) {
        if (!escape) return values[name];
        return (name === "OFFER_CODE" ? codeHtml : escapeHtml)(values[name]);
      }
      add(
        `${part}: {{${name}}} has no value here (${unavailable[name] ?? "no value is defined for it"})`,
      );
      return whole;
    });
  const subject = fill(template.subject, "the subject", false);
  const preview = fill(template.preview, "the preview", false);
  const html = fill(body, "the body", true);
  for (const [part, value] of [
    ["the subject", subject],
    ["the preview", preview],
    ["the body", html],
  ]) {
    if (value.includes("{{")) add(`${part} still holds {{ after filling`);
  }
  if (!subject.trim()) add("the subject is empty after filling");
  if (problems.length > 0) return failed();
  return { html, subject, preview, problems, notes };
}

/**
 * The placeholder values for one planned email (unescaped). Session values
 * (DATE, TIME, JOIN_URL, CALENDAR_URL) come from the email's own session; an
 * email that goes to every session may use one only while all sessions share
 * it. The OFFER_* values exist only while an offer is set.
 */
export function emailValues({
  event,
  campaign,
  email,
  timing,
  calendar,
  replayPath,
  offerSettingName = "BF_WEBINAR_OFFER_ENDS_AT",
}) {
  const { definition } = campaign;
  const zone = definition.timeZone;
  const label = definition.timeZoneLabel;
  const values = {
    HEADLINE: event.page.headline,
    SUBHEADLINE: event.page.subheadline,
    HOST: event.page.host,
    ZONE: label,
    DURATION: String(definition.durationMinutes),
    LANDING_URL: `${EMAIL_LINK_ORIGIN}${LANDING_PATH}`,
    REPLAY_PAGE_URL: `${EMAIL_LINK_ORIGIN}${replayPath}`,
    LOGO_URL: EMAIL_LOGO_URL,
    SITE_URL: EMAIL_LINK_ORIGIN,
  };
  const unavailable = {};
  const sessions = email.sessionId
    ? campaign.sessions.filter((session) => session.id === email.sessionId)
    : campaign.sessions;
  const perSession = {
    DATE: (session) => timing.formatLocalDate(session.startsAt, zone),
    TIME: (session) => timing.formatLocalTime(session.startsAt, zone),
    JOIN_URL: (session) =>
      `${EMAIL_LINK_ORIGIN}${calendar.joinPath(campaign, session.id)}`,
    CALENDAR_URL: (session) =>
      `${EMAIL_LINK_ORIGIN}${calendar.icsPath(campaign, session.id)}`,
  };
  for (const [name, compute] of Object.entries(perSession)) {
    const distinct = [...new Set(sessions.map(compute))];
    if (distinct.length === 1) values[name] = distinct[0];
    else {
      unavailable[name] =
        "it differs between the sessions, and this email goes to every session";
    }
  }
  if (campaign.offer) {
    const endsAt = campaign.offer.endsAt;
    values.OFFER_HEADING = event.offer.heading;
    values.OFFER_BODY = event.offer.body;
    values.OFFER_CTA = event.offer.cta;
    values.OFFER_URL = `${EMAIL_LINK_ORIGIN}${event.offer.href}`;
    values.OFFER_CODE = campaign.offer.code ?? "";
    values.OFFER_DEADLINE = `${timing.formatLocalDate(endsAt, zone)} at ${timing.formatLocalTime(endsAt, zone)} ${label}`;
  } else {
    for (const name of OFFER_PLACEHOLDERS) {
      unavailable[name] =
        `there is no offer (${offerSettingName} is not set): keep it inside <!-- IF OFFER -->`;
    }
  }
  return { values, unavailable };
}

function resourceProblem(value, hosts, what) {
  if (!value || MERGE_TAG_ONLY.test(value)) return null;
  let url;
  try {
    url = new URL(value.startsWith("//") ? `https:${value}` : value);
  } catch {
    return `${what} that is not a full https:// address`;
  }
  if (url.protocol !== "https:")
    return `${what} that is not loaded over https://`;
  const host = url.hostname.toLowerCase();
  return isUnder(host, hosts) ? null : `${what} from another host (${host})`;
}

/**
 * Problems with a rendered email: every clickable link must be an
 * https://www.bouncing-forward.com page (join and calendar links exactly as
 * expected for its session) or a whole Mailchimp merge tag such as
 * *|UNSUB|*; images come only from Mailchimp's CDN or BF; the head's
 * stylesheet only from Google Fonts; no <script>, <base> or <form>; no
 * meeting or Preview address anywhere; a greeting uses *|FNAME|*. Outlook's
 * VML buttons count as links. Messages name hosts at most.
 */
export function emailContentProblems(html, context) {
  const problems = [];
  const add = (message) => {
    if (message && !problems.includes(message)) problems.push(message);
  };
  if (/<script\b/i.test(html))
    add("a <script> element: emails never carry scripts");
  for (const tag of html.matchAll(HTML_TAG)) {
    const element = tag[1].toLowerCase();
    if (element === "base") {
      add("a <base> element: emails must not change where links point");
    }
    if (element === "form") add("a <form> element: emails do not collect data");
    for (const attribute of tag[2].matchAll(HTML_ATTRIBUTE)) {
      const name = attribute[1].toLowerCase();
      const raw = decodeEntities(
        attribute[2] ?? attribute[3] ?? attribute[4] ?? "",
      );
      const value = raw.trim();
      if (LINK_ATTRIBUTES.has(name)) {
        // A clickable link is trimmed only as a browser trims it (trimUrl,
        // inside linkProblem): a no-break space at its end is kept.
        add(
          element === "link"
            ? resourceProblem(value, EMAIL_FONT_HOSTS, "a stylesheet")
            : linkProblem(raw, context),
        );
      } else if (RESOURCE_ATTRIBUTES.has(name)) {
        const urls =
          name === "srcset"
            ? value
                .split(",")
                .map((part) => part.trim().split(/\s+/)[0])
                .filter(Boolean)
            : [value];
        for (const url of urls) {
          add(resourceProblem(url, EMAIL_IMAGE_HOSTS, "an image"));
        }
      }
    }
  }
  for (const match of html.matchAll(CSS_URL)) {
    add(
      resourceProblem(
        decodeEntities(match[2]).trim(),
        [...EMAIL_IMAGE_HOSTS, ...EMAIL_FONT_HOSTS],
        "a style image or font",
      ),
    );
  }
  const decoded = decodeEntities(html);
  for (const root of context.meetingHosts) {
    if (mentionsHost(decoded, root)) add(MESSAGES.meeting);
  }
  for (const root of PREVIEW_HOSTS) {
    if (mentionsHost(decoded, root)) add(MESSAGES.preview);
  }
  const visible = visibleText(html);
  for (const url of textUrls(visible)) add(linkProblem(url, context));
  if (GREETING.test(visible) && !FNAME_TAG.test(html)) add(MESSAGES.greeting);
  return problems;
}

function readTemplate(directory, emailId) {
  const url = new URL(TEMPLATE_FILES[emailId], directory);
  const shown = displayPath(url);
  if (!existsSync(url)) return { missing: true, shown, parsed: null };
  return {
    missing: false,
    shown,
    parsed: parseEmailTemplate(readFileSync(url, "utf8"), emailId),
  };
}

function markdownCell(value) {
  return String(value).replace(/\s+/g, " ").replace(/\|/g, "\\|").trim();
}

function emailIndex(context) {
  const { definition, campaign, rendered, layout, names, timing } = context;
  const zone = definition.timeZone;
  const label = definition.timeZoneLabel;
  const lines = [`# Rendered emails — ${definition.id}`, ""];
  if (context.preview) {
    lines.push(
      "> **PREVIEW** — the event’s words are pending approval (`EVENT.approved` is `false`).",
      "",
    );
  }
  lines.push(
    `Rendered ${utcText(context.now)} by \`node scripts/webinar-campaign.mjs emails\` from \`${context.templates}\`. Paste each file into its Mailchimp email as it is, and type its subject into that email’s settings. For journey 01 and every campaign:`,
    "",
    `- From: ${SENDER_NAME} <${SENDER_ADDRESS}>, reply-to ${SENDER_ADDRESS}`,
    "- Leave Mailchimp’s preview text field empty: each email already carries its preview line.",
    "",
    `Times are in ${label}, with UTC beside them. Mailchimp schedules in its account’s time zone: if that is not ${label}, convert each time, or read \`check\`, which shows every planned time in the account’s zone too.`,
    "",
  );
  if (!campaign.offer) {
    lines.push(
      `There is no offer (\`${context.offerSettingName}\` is not set), so 06 and 07 are not planned and the offer blocks are left out.`,
      "",
    );
  }
  lines.push(
    `| Email | Kind | Audience | Send (${label}) | Send (UTC) | Subject | Preview | File |`,
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
  );
  for (const item of rendered) {
    const { email } = item;
    const title = `${item.label} ${emailName(names, email.id)}`;
    let kind;
    let audience;
    let local;
    let utc;
    if (email.kind === "flow") {
      kind = "Journey (Customer Journey)";
      audience = `the tag \`${email.triggerTag}\``;
      local = "Immediately, when the tag is first added";
      utc = "—";
    } else {
      kind = "Campaign";
      audience = layout.drafts
        .filter(
          (draft) =>
            draft.emailId === email.id &&
            (email.sessionId === null || draft.sessionId === email.sessionId),
        )
        .map((draft) => targetLabel(draft, layout))
        .join("; ");
      local = `${timing.formatLocalDate(email.sendAt, zone)} ${timing.formatLocalTime(email.sendAt, zone)}${email.holdUntilReplay ? " — held until the replay works" : ""}`;
      utc = utcText(email.sendAt);
    }
    lines.push(
      `| ${[
        title,
        kind,
        audience,
        local,
        utc,
        item.subject,
        item.preview,
        `[${item.file}](${item.file})`,
      ]
        .map(markdownCell)
        .join(" | ")} |`,
    );
  }
  return `${lines.join("\n")}\n`;
}

const RENDERED_FILE = /^(?:\d{2}(?:-[a-z0-9]+)?\.html|index\.md)$/;

/**
 * emails: renders every planned email (timing.ts emailPlan) from its
 * template with the settings in this terminal, checks it, and only when
 * every email is clean writes them with index.md into
 * qa-evidence/webinar-emails/<event id>/ (gitignored). Prints names, paths
 * and counts only; the offer code reaches the files, never the terminal.
 */
async function modeEmails(ctx) {
  const { out, mods, definition, event } = ctx;
  out.line(
    "emails: renders the planned emails into local files; contacts nothing, prints names, paths and counts only",
  );
  const issues = definitionIssues(mods, definition);
  for (const issue of issues) out.line(`  PROBLEM  ${issue}`);
  if (issues.length > 0) {
    out.line(
      "emails: stopped - the event definition in the code is not usable; nothing was written",
    );
    return { code: 1 };
  }
  const { config, campaign, preview } = resolveForPreview(ctx);
  if (!campaign) {
    if (config.kind === "dormant") {
      out.line(
        `emails: nothing to render - ${firstStartSetting(definition)} is not set in this terminal (the emails need the date and time; see config-check)`,
      );
    } else {
      out.line("emails: the settings in this terminal are invalid:");
      for (const problem of config.problems) out.line(`  - ${problem}`);
    }
    return { code: 1 };
  }
  if (preview) {
    out.line(
      "  PREVIEW  the event's words are pending approval (EVENT.approved is false): the files show the proposed words",
    );
  }
  const { timing } = mods;
  const calendar = mods.calendar();
  const replayPath = mods.routes().REPLAY_PATH;
  if (
    typeof replayPath !== "string" ||
    typeof calendar.JOIN_PATH !== "string" ||
    typeof calendar.CALENDAR_PATH !== "string"
  ) {
    throw new UsageError(
      "calendar.ts or public-routes.ts no longer exports the paths the emails link to",
    );
  }
  const offerSettingName = mods.campaign.SETTINGS.offerEndsAt;
  const names = timing.EMAIL_NAMES;
  const layout = campaignLayout(definition, { names });
  const plan = timing.emailPlan(campaign);
  const several = campaign.sessions.length > 1;
  const problems = [];
  const notes = [];
  const addProblem = (message) => {
    if (!problems.includes(message)) problems.push(message);
  };
  if (!SITE_PATH.test(String(event.offer?.href ?? ""))) {
    addProblem(
      "EVENT.offer.href must be a path on this site, such as /premium",
    );
  }
  const templates = new Map();
  const rendered = [];
  for (const email of plan) {
    const label = `${email.id}${several && email.sessionId ? ` (${email.sessionId})` : ""}`;
    if (!templates.has(email.id)) {
      templates.set(email.id, readTemplate(ctx.paths.templates, email.id));
    }
    const template = templates.get(email.id);
    if (template.missing) {
      addProblem(`${email.id}: the template ${template.shown} is missing`);
      continue;
    }
    const { values, unavailable } = emailValues({
      event,
      campaign,
      email,
      timing,
      calendar,
      replayPath,
      offerSettingName,
    });
    const result = renderEmailTemplate(template.parsed, {
      values,
      unavailable,
      conditions: {
        OFFER: campaign.offer !== null,
        CODE: Boolean(campaign.offer?.code),
        SUBHEADLINE: event.page.subheadline.trim() !== "",
      },
    });
    for (const problem of result.problems) addProblem(`${label}: ${problem}`);
    for (const note of result.notes) notes.push(`${label}: ${note}`);
    if (result.problems.length > 0) continue;
    const context = contentContext(
      definition,
      { sessionId: several ? email.sessionId : null },
      { joinPath: calendar.JOIN_PATH, calendarPath: calendar.CALENDAR_PATH },
    );
    for (const problem of emailContentProblems(result.html, context)) {
      addProblem(`${label}: ${problem}`);
    }
    const words = [
      visibleText(result.html),
      result.subject,
      result.preview,
    ].join("\n");
    if (PENDING_WORDS.test(words) || PENDING.test(words)) {
      const message = `${label}: the words still hold a "[... pending ...]" placeholder (event.ts or the template)`;
      if (preview) notes.push(message);
      else addProblem(message);
    }
    rendered.push({
      email,
      label,
      file: `${email.id}${several && email.sessionId ? `-${email.sessionId}` : ""}.html`,
      html: result.html,
      subject: result.subject,
      preview: result.preview,
    });
  }

  for (const note of notes) out.line(`  note     ${note}`);
  for (const problem of problems) out.line(`  PROBLEM  ${problem}`);
  const outDir = new URL(`${definition.id}/`, ctx.paths.emails);
  const shownDir = displayPath(outDir);
  if (problems.length > 0) {
    out.line(
      `emails: stopped - ${problems.length} problem(s), so nothing was written${
        existsSync(outDir)
          ? ` (${shownDir} still holds the files of an earlier run)`
          : ""
      }`,
    );
    return { code: 1 };
  }
  mkdirSync(outDir, { recursive: true });
  const written = new Set();
  for (const item of rendered) {
    writeFileSync(new URL(item.file, outDir), item.html, "utf8");
    written.add(item.file);
    out.line(
      `  wrote    ${shownDir}${item.file} (${item.label} ${emailName(names, item.email.id)})`,
    );
  }
  writeFileSync(
    new URL("index.md", outDir),
    emailIndex({
      definition,
      campaign,
      rendered,
      layout,
      names,
      timing,
      preview,
      now: ctx.now(),
      templates: displayPath(ctx.paths.templates),
      offerSettingName,
    }),
    "utf8",
  );
  written.add("index.md");
  out.line(`  wrote    ${shownDir}index.md`);
  let removed = 0;
  for (const name of readdirSync(outDir)) {
    if (!written.has(name) && RENDERED_FILE.test(name)) {
      unlinkSync(new URL(name, outDir));
      removed += 1;
    }
  }
  if (removed > 0) {
    out.line(`  removed  ${removed} file(s) left over from an earlier run`);
  }
  out.line(
    `emails: done - ${rendered.length} email(s) rendered into ${shownDir}${preview ? " (PREVIEW: words pending approval)" : ""}; index.md lists each one's audience, send time, subject and preview`,
  );
  return { code: 0 };
}

// copy-file: docs/content/page-copy/webinar-campaign.md mirrors event.ts and
// copy.ts word for word. The status paragraph follows EVENT.approved: while
// it is false the file says PROPOSED; once it is true, a status paragraph
// written by hand ("**STATUS: APPROVED ...", with the date) is kept as it is,
// but only while it names the current event ID: the next webinar's file
// never inherits this webinar's approval. Otherwise the file gets the
// generic APPROVED paragraph, which names the event ID itself.

const COPY_FILE_TITLE = "# Webinar campaign copy — `/conversation` (W1)";
const COPY_STATUS_PROPOSED = [
  "**STATUS: PROPOSED — awaiting the owner’s approval.** Nothing here is approved",
  "yet. While `EVENT.approved` in `src/lib/webinar-campaign/event.ts` is",
  "`false` the campaign cannot switch on, so none of these words can reach a",
  "visitor. When the owner approves, set `approved: true` and change this status",
  "line, with the date.",
].join("\n");

/** The generic approved status for one event; it names the event ID. */
function copyStatusApproved(eventId) {
  return wrapWords(
    `**STATUS: APPROVED for event \`${eventId}\`.** The owner approved these words: \`EVENT.approved\` in \`src/lib/webinar-campaign/event.ts\` is \`true\`. Add the approval date and what was approved to this paragraph, and keep the event ID in it: copy-file keeps a hand-written status only while it names the current event.`,
    80,
  );
}
const COPY_FILE_PARTS = [
  "**How this file works.** It has two parts:",
  "",
  "1. **This webinar** — the words that change for every webinar (headline, host,",
  "   what people get, what it covers, the offer). They mirror",
  "   `src/lib/webinar-campaign/event.ts` one for one; an optional word left empty",
  "   there is not listed here. The `/webinar` project skill rewrites both together",
  "   for each new webinar.",
  "2. **Strings for every webinar** — form labels, messages, confirmations, the",
  "   closed and replay pages, the calendar entry and the API answers. They mirror",
  "   `src/lib/webinar-campaign/copy.ts` one for one.",
].join("\n");
const WEEKDAY_NAMES = Object.freeze([
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
]);
const MONTH_NAMES = Object.freeze([
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
]);

/** Greedy word wrap: lines of at most `width` characters where possible. */
function wrapWords(sentence, width = 80) {
  const lines = [];
  let line = "";
  for (const word of sentence.split(" ").filter(Boolean)) {
    if (line && line.length + 1 + word.length > width) {
      lines.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) lines.push(line);
  return lines.join("\n");
}

/**
 * The examples the guide quotes for {date} and {time}, from the event
 * itself: the date in its ID (webinar-YYYY-MM-DD, the first session's date,
 * written like timing.ts's formatLocalDate) and the first session's local
 * time (HHMM in event.ts). Null for what the event does not say.
 */
function guideExamples(event) {
  let date = null;
  const day = /^webinar-(\d{4})-(\d{2})-(\d{2})$/.exec(String(event.id));
  if (day) {
    const [year, month, dayOfMonth] = day.slice(1).map(Number);
    const value = new Date(Date.UTC(year, month - 1, dayOfMonth));
    if (
      value.getUTCFullYear() === year &&
      value.getUTCMonth() === month - 1 &&
      value.getUTCDate() === dayOfMonth
    ) {
      date = `${WEEKDAY_NAMES[value.getUTCDay()]} ${dayOfMonth} ${MONTH_NAMES[month - 1]} ${year}`;
    }
  }
  const time = /^([01]\d|2[0-3])([0-5]\d)$/.exec(
    String(event.sessions?.[0]?.time ?? ""),
  );
  return { date, time: time ? `${time[1]}:${time[2]}` : null };
}

/**
 * "How this file works": the two parts, then what the braces stand for,
 * with this webinar's own date and time as the examples, so the file never
 * contradicts event.ts.
 */
function copyFileGuide(event) {
  const { date, time } = guideExamples(event);
  const braces = [
    "A string changes here first, then in the code; the unit tests fail if the two",
    "ever differ. Words in braces are filled in by the site:",
    `\`{date}\` (${date ? `“${date}”` : "the session’s date"}),`,
    `\`{time}\` (${time ? `“${time}”` : "its start time"}), \`{zone}\` (“SAST”),`,
    "`{minutes}`, `{name}` and `{email}` (what the visitor typed), `{headline}`",
    "and `{joinUrl}` (the BF joining link, never the Zoom address). The seven",
    "emails come from `docs/content/webinar-emails/`, or from the HTML added in",
    "the Webinar Manager, not from this file.",
  ].join(" ");
  return `${COPY_FILE_PARTS}\n\n${wrapWords(braces, 80)}`;
}
const COPY_FILE_ASSETS = [
  "## Asset references",
  "",
  "- Email header logo: `public/assets/email/bf-logo-email.png` (BF sprout and wordmark).",
  "- Page artwork: none — the one-page design uses type and brand colours only.",
].join("\n");

/**
 * True when `value` names the event ID as a whole: not as part of a longer
 * name such as its seat tag (webinar-2026-12-04-0800) or another ID.
 */
function namesEvent(value, eventId) {
  const id = String(eventId);
  if (!id) return false;
  const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![A-Za-z0-9_-])${escaped}(?![A-Za-z0-9_-])`).test(
    value,
  );
}

/**
 * PROPOSED while the event is not approved. Approved: the hand-written
 * "**STATUS: APPROVED ..." paragraph of `existing` when it names this
 * event's ID, otherwise the generic approved text for this event.
 */
function copyStatusParagraph(event, existing) {
  if (!event.approved) return COPY_STATUS_PROPOSED;
  const kept = /^\*\*STATUS: APPROVED.*(?:\n.+)*/m.exec(
    existing ? existing.replace(/\r\n?/g, "\n") : "",
  );
  return kept && namesEvent(kept[0], event.id)
    ? kept[0]
    : copyStatusApproved(event.id);
}

/**
 * The landing-page words every webinar needs. Any other page word may be
 * empty in event.ts (W4). The same four as manager-model.ts's
 * REQUIRED_PAGE_WORDS; a unit test keeps the two lists equal.
 */
export const REQUIRED_PAGE_WORDS = Object.freeze([
  "headline",
  "host",
  "formHeading",
  "submit",
]);

/** EVENT.page as the copy file lists it: without the empty optional words. */
function listedPageWords(event) {
  return Object.entries(event.page).filter(
    ([key, value]) => value.length > 0 || REQUIRED_PAGE_WORDS.includes(key),
  );
}

/**
 * The copy file's text before Prettier: the status, the guide, "This
 * webinar" (EVENT.page and EVENT.offer, lists as "- " bullets, strings as
 * quotes), "Strings for every webinar" (COPY by group) and the asset
 * references. `existing` is the current file (for an approved status).
 */
export function buildCopyFile({ event, copy, existing = null }) {
  const problems = [];
  const block = (heading, key, value) => {
    const lines = [heading, ""];
    if (Array.isArray(value)) {
      if (
        value.length === 0 ||
        !value.every(
          (item) =>
            typeof item === "string" && item.trim() && !item.includes("\n"),
        )
      ) {
        problems.push(`${key}: a list of one-line strings is expected`);
      } else {
        lines.push(...value.map((item) => `- ${item}`));
      }
    } else if (typeof value === "string" && value.trim()) {
      lines.push(...value.split("\n").map((line) => `> ${line}`));
    } else {
      problems.push(`${key}: a non-empty string is expected`);
    }
    lines.push("");
    return lines;
  };
  const lines = [
    COPY_FILE_TITLE,
    "",
    copyStatusParagraph(event, existing),
    "",
    copyFileGuide(event),
    "",
    "## This webinar",
    "",
    `Event ID \`${event.id}\` · ${event.sessions.length} session(s) · ${event.durationMinutes} minutes · meeting mode \`${event.meetingMode}\`.`,
    "",
  ];
  for (const [key, value] of listedPageWords(event)) {
    lines.push(...block(`### page.${key}`, `page.${key}`, value));
  }
  for (const [key, value] of Object.entries(event.offer)) {
    lines.push(...block(`### offer.${key}`, `offer.${key}`, value));
  }
  lines.push("## Strings for every webinar", "");
  for (const [group, strings] of Object.entries(copy)) {
    lines.push(`### ${group}`, "");
    for (const [key, value] of Object.entries(strings)) {
      lines.push(...block(`#### ${group}.${key}`, `${group}.${key}`, value));
    }
  }
  lines.push(COPY_FILE_ASSETS, "");
  return { text: lines.join("\n"), problems };
}

/** Reads the copy file back the way the unit test does. */
export function parseCopyFile(markdown) {
  const blocks = new Map();
  const pattern = /^#{3,4} ([a-zA-Z_]+\.[a-zA-Z_]+)\n\n((?:(?:> |- ).*\n?)+)/gm;
  for (const match of markdown.replace(/\r\n/g, "\n").matchAll(pattern)) {
    const lines = match[2].trim().split("\n");
    blocks.set(
      match[1],
      lines[0].startsWith("- ")
        ? lines.map((line) => line.slice(2))
        : lines.map((line) => line.replace(/^> ?/, "")).join("\n"),
    );
  }
  return blocks;
}

/** Keys whose words would not read back exactly from the given file text. */
export function copyMirrorProblems(markdown, event, copy) {
  const blocks = parseCopyFile(markdown);
  const expected = new Map();
  for (const [key, value] of listedPageWords(event)) {
    expected.set(`page.${key}`, value);
  }
  for (const [key, value] of Object.entries(event.offer)) {
    expected.set(`offer.${key}`, value);
  }
  for (const [group, strings] of Object.entries(copy)) {
    for (const [key, value] of Object.entries(strings)) {
      expected.set(`${group}.${key}`, value);
    }
  }
  const problems = [];
  for (const [key, value] of expected) {
    if (!blocks.has(key)) {
      problems.push(`${key} is missing from the file`);
    } else if (JSON.stringify(blocks.get(key)) !== JSON.stringify(value)) {
      problems.push(
        `${key} does not read back word for word (Prettier or the quote format changes it)`,
      );
    }
  }
  for (const key of blocks.keys()) {
    if (!expected.has(key))
      problems.push(`${key} is in the file but not in the code`);
  }
  return problems;
}

/** Prettier with the repo's own settings, as `pnpm exec prettier --write`. */
async function formatMarkdown(source, fileUrl) {
  const formatter = prettier();
  const filepath = fileURLToPath(fileUrl);
  const config = (await formatter.resolveConfig(filepath)) ?? {};
  const plugins = (config.plugins ?? []).map((plugin) => {
    if (typeof plugin !== "string") return plugin;
    try {
      return repoRequire.resolve(plugin);
    } catch {
      throw new UsageError(
        `the Prettier plugin ${plugin} is not installed: run \`pnpm install\` once in the project folder`,
      );
    }
  });
  return formatter.format(source, { ...config, plugins, filepath });
}

function firstDifference(current, wanted) {
  const left = current.split("\n");
  const right = wanted.split("\n");
  let index = 0;
  while (
    index < left.length &&
    index < right.length &&
    left[index] === right[index]
  ) {
    index += 1;
  }
  let heading = null;
  for (let line = Math.min(index, right.length - 1); line >= 0; line -= 1) {
    if (/^#{1,4} \S/.test(right[line])) {
      heading = right[line].slice(0, 80);
      break;
    }
  }
  return { line: index + 1, heading };
}

async function modeCopyFile(ctx) {
  const { out, mods, args, event } = ctx;
  const target = ctx.paths.copyFile;
  const shown = displayPath(target);
  out.line(
    `copy-file: ${args.check ? `compares ${shown} with` : `regenerates ${shown} from`} event.ts and copy.ts; contacts nothing`,
  );
  const existing = existsSync(target) ? readFileSync(target, "utf8") : null;
  const { COPY } = mods.copy();
  const built = buildCopyFile({ event, copy: COPY, existing });
  for (const problem of built.problems) out.line(`  PROBLEM  ${problem}`);
  if (built.problems.length > 0) {
    out.line(
      "copy-file: stopped - fix the words in the code; nothing was written",
    );
    return { code: 1 };
  }
  const wanted = await formatMarkdown(built.text, target);
  const mirror = copyMirrorProblems(wanted, event, COPY);
  for (const problem of mirror) out.line(`  PROBLEM  ${problem}`);
  if (mirror.length > 0) {
    out.line(
      "copy-file: stopped - the file could not mirror the code word for word; nothing was written",
    );
    return { code: 1 };
  }
  const keys = parseCopyFile(wanted).size;
  const current = existing === null ? null : existing.replace(/\r\n?/g, "\n");
  if (current === wanted) {
    out.line(
      `copy-file${args.check ? " --check" : ""}: ${shown} matches event.ts and copy.ts (${keys} strings)${args.check ? "" : "; nothing written"}`,
    );
    return { code: 0 };
  }
  if (args.check) {
    if (current === null) {
      out.line(`copy-file --check: ${shown} does not exist; run copy-file`);
    } else {
      const { line, heading } = firstDifference(current, wanted);
      out.line(
        `copy-file --check: ${shown} differs from event.ts and copy.ts from line ${line}${heading ? ` (under "${heading}")` : ""}; run copy-file to regenerate it`,
      );
    }
    return { code: 1 };
  }
  writeFileAtomic(target, wanted);
  out.line(
    `copy-file: wrote ${shown} (${keys} strings); review the change with git diff`,
  );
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
  const layout = campaignLayout(definition, {
    names: ctx.mods.timing.EMAIL_NAMES,
  });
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
      `  note     with ${definition.sessions.length} sessions, each session gets "registered (<session>)" (its seat tag), the segment its own 02-04 go to, and "registered non-buyers" is one segment per session (seat tag, no earlier session's seat tag, no buyer or no-offer tag), so every registered non-buyer is in exactly one`,
    );
  }
  for (const error of plan.errors) out.line(`  PROBLEM  ${error}`);
  if (plan.errors.length > 0) {
    out.line(
      layout.problems.length > 0
        ? "setup: stopped before writing - fix the problems above, then run setup again; nothing was written"
        : "setup: stopped before writing - fix the problems above in Mailchimp, then run setup again; nothing was written",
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
  const offer = offerSetting(ctx);
  if (!offer.known) {
    out.line(
      `  PROBLEM  ${offer.name} is set but is not a date-time with an offset, so it is unclear whether 06 and 07 are planned (see config-check)`,
    );
    out.line(
      "drafts: stopped before writing - fix the setting, then run drafts again; nothing was written",
    );
    return { code: 1 };
  }
  // A deadline with offer words that still await approval: the site hides
  // the offer, so 06 and 07 get no drafts (02-05 still do).
  const wordsProblem = offerWordsProblem(
    definition,
    offer.name,
    offer.withOffer,
  );
  const withOffer = offer.withOffer && !wordsProblem;
  if (wordsProblem) {
    out.line(`  PROBLEM  ${wordsProblem}; until then 06 and 07 get no drafts`);
  } else {
    out.line(
      withOffer
        ? `  offer    ${offer.name} is set in this terminal: 06 and 07 are planned`
        : `  offer    ${offer.name} is not set in this terminal: 06 and 07 are not planned, so they get no drafts`,
    );
  }
  const unplannedReason = wordsProblem
    ? "while the offer words await approval"
    : "without an offer";
  // Exit 1 whenever the problem stands, after whatever else was done.
  const finish = (line) => {
    out.line(
      wordsProblem
        ? `${line}; 06 and 07 are left out until the offer words are approved`
        : line,
    );
    return { code: wordsProblem ? 1 : 0 };
  };
  const settings = requireMailchimp(ctx);
  if (!settings) return { code: 1 };
  const writing = args.confirm && !refusal;
  const { client } = openClient(ctx, settings, writing ? "drafts" : "read");
  const audienceId = settings.audienceId;
  const layout = campaignLayout(definition, {
    names: ctx.mods.timing.EMAIL_NAMES,
  });
  const plan = planDrafts(
    layout,
    await inspectAudience(client, audienceId),
    audienceId,
    { withOffer },
  );

  for (const { draft, campaign } of plan.present) {
    out.line(
      `  ok       ${draft.title}: already there (campaign ${campaign.id}, status ${campaign.status}), left untouched`,
    );
  }
  for (const { draft, campaign } of plan.unused) {
    out.line(
      `  note     ${draft.title}: exists (campaign ${campaign.id}) but is not planned ${unplannedReason}; left untouched, and it must stay unscheduled`,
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
    return finish(
      `drafts: dry run - would create ${plan.toCreate.length} empty, unscheduled draft(s); writes: 0`,
    );
  }
  if (refusal) {
    out.line(`drafts: refused - ${refusal}; nothing was written`);
    return { code: 1 };
  }
  if (plan.toCreate.length === 0) {
    return finish("drafts: every draft is already there; writes: 0");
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
    { withOffer },
  );
  for (const error of after.errors)
    out.line(`  PROBLEM  after writing: ${error}`);
  if (after.errors.length > 0 || after.toCreate.length > 0) {
    out.line(
      `drafts: the re-inspection found problems; writes: ${client.counters.writes}`,
    );
    return { code: 1 };
  }
  return finish(
    `drafts: done - created ${plan.toCreate.length} empty draft(s); nothing was scheduled or sent; writes: ${client.counters.writes}`,
  );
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

/** A zone name this computer's clock knows, or null. */
function knownZone(timing, zone) {
  if (!/^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){0,2}$/.test(zone)) return null;
  try {
    timing.zonedParts(new Date(0), zone);
    return zone;
  } catch {
    return null;
  }
}

/**
 * The account's time zone and plan type. Returns the account's zone when it
 * is a known zone other than the event's (every time is then shown in it
 * too: Mailchimp's scheduler shows that clock), else null.
 */
function accountFindings(findings, account, context) {
  const { definition, strict, timing, instants } = context;
  const zone = isRecord(account) ? text(account.account_timezone) : "";
  const planType = isRecord(account) ? text(account.pricing_plan_type) : "";
  const known =
    zone && zone !== definition.timeZone ? knownZone(timing, zone) : null;
  const shownZone = /^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){0,2}$/.test(zone)
    ? zone
    : "an unrecognised zone";
  const label = definition.timeZoneLabel;
  const shown = known
    ? `; every time below also shows the ${known} clock, which Mailchimp's scheduler uses`
    : "";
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
      `time zone ${shownZone}, not ${definition.timeZone}: the clock matches ${label} on the planned dates, but check before scheduling${shown}`,
    );
  } else {
    findings.warn(
      "account",
      `time zone ${shownZone}, not ${definition.timeZone}: Mailchimp shows times in that zone, so convert from ${label} when scheduling${shown}`,
    );
  }
  // Plan facts: see "Plans" in the references at the top of this file.
  if (planType === "monthly") {
    findings.ok(
      "account",
      "plan type monthly: can schedule campaigns and run journey 01",
    );
  } else if (planType === "pay_as_you_go") {
    findings.ok(
      "account",
      "plan type pay as you go: Essentials features: can schedule campaigns and run journey 01",
    );
  } else if (planType === "forever_free") {
    findings[strict ? "problem" : "warn"](
      "account",
      "plan type Free: the Free plan can neither schedule campaigns nor run journey 01",
    );
  } else {
    findings.warn(
      "account",
      "plan type unknown: confirm in Mailchimp that it can schedule campaigns and run journey 01",
    );
  }
  return known;
}

/**
 * Each planned campaign send in the event's zone and in the account's
 * (when that differs): the clock to type into Mailchimp's scheduler.
 */
function accountTimeFindings(findings, plan, context) {
  const { accountZone, definition, timing, several } = context;
  if (!accountZone || !plan) return;
  for (const email of plan) {
    if (email.kind !== "campaign" || !email.sendAt) continue;
    const id = `${email.id}${several && email.sessionId ? ` (${email.sessionId})` : ""}`;
    findings.info(
      "account",
      `${id} ${emailName(timing.EMAIL_NAMES, email.id)}: planned for ${timing.formatLocalDate(email.sendAt, definition.timeZone)} ${timing.formatLocalTime(email.sendAt, definition.timeZone)} ${definition.timeZoneLabel}, which Mailchimp (${accountZone}) shows as ${timing.formatLocalDate(email.sendAt, accountZone)} ${timing.formatLocalTime(email.sendAt, accountZone)}${email.holdUntilReplay ? "; held until the replay works" : ""}`,
    );
  }
}

/**
 * Subject, preview text, sender, reply-to and Timewarp. The preview text
 * field stays empty: every rendered email carries its own preview line
 * (index.md says so), so a filled field may show the line twice.
 */
function settingsFindings(findings, subject, campaign, strict) {
  const fields = [
    ["subject", campaign.subject],
    ["sender name", campaign.fromName],
  ];
  for (const [label, value] of fields) {
    if (PENDING.test(value)) {
      findings.problem(
        subject,
        `the ${label} still holds a [PENDING ...] placeholder`,
        "settings",
      );
    } else if (!value.trim()) {
      findings[strict ? "problem" : "warn"](
        subject,
        `the ${label} is empty`,
        "settings",
      );
    }
  }
  if (PENDING.test(campaign.preview)) {
    findings.problem(
      subject,
      "the preview text still holds a [PENDING ...] placeholder: empty that field (each email already carries its preview line)",
      "settings",
    );
  } else if (campaign.preview.trim()) {
    findings.warn(
      subject,
      "Mailchimp's preview text field is filled, but each email already carries its preview line: leave the field empty, or inboxes may show the line twice",
      "settings",
    );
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

function plannedEntryFor(plan, draft) {
  const campaigns = plan.filter((email) => email.kind === "campaign");
  const exact = campaigns.find(
    (email) =>
      email.id === draft.emailId && email.sessionId === draft.sessionId,
  );
  const shared = campaigns.find(
    (email) => email.id === draft.emailId && email.sessionId === null,
  );
  return exact ?? shared ?? null;
}

function plannedSendFor(plan, draft) {
  return plannedEntryFor(plan, draft)?.sendAt ?? null;
}

/** timing.ts planProblems' wording for a planned send in the past. */
const PASSED_PROBLEM = /^(\d{2})(?: \(([a-z0-9]+)\))?: send time has passed$/;

function planKey(emailId, sessionId) {
  return `${emailId}|${sessionId ?? ""}`;
}

/**
 * The schedule findings for one draft the plan uses. `context.severe` is
 * "problem" in launch-check and "warn" in check.
 * - 05 must not be scheduled, sending or sent while the replay is not set.
 * - A scheduled time must be the planned one (05 may go later when the
 *   replay came late), unless --allow-test-times names this email: then a
 *   different time is a warning (orderFindings and windowFindings still
 *   check the order, the windows and the deadlines).
 * - An unscheduled draft whose planned time has passed is a problem unless
 *   --skip names it (then a warning: it will not be sent).
 * - Nothing may stay scheduled for a time that has passed.
 */
function scheduleFindings(findings, subject, draft, campaign, context) {
  const { plan, strict, when, now, replaySet, severe } = context;
  const chosen = context.testTimes.has(draft.emailId);
  const status = campaign.status;
  const live = LIVE_STATUSES.has(status);
  const add = (level, message) => findings[level](subject, message, "schedule");
  const at = campaign.sendTime ? ` for ${when(campaign.sendTime)}` : "";
  const heldForReplay = draft.emailId === "05" && !replaySet;

  if (heldForReplay && live) {
    add(
      severe,
      `${status}${at} while ${context.replaySetting} is not set: unschedule it until the replay works`,
    );
  }
  if (
    status === "schedule" &&
    campaign.sendTime &&
    campaign.sendTime.getTime() <= now.getTime()
  ) {
    add("problem", `scheduled${at}, which has passed`);
    return;
  }
  if (!plan) {
    add("info", status === "save" ? "not scheduled" : `status ${status}${at}`);
    return;
  }
  const planned = plannedSendFor(plan, draft);
  if (!planned) {
    add(
      live ? "problem" : "ok",
      live
        ? `status ${status}, but the plan has no such email`
        : "not scheduled: the plan has no such email",
    );
    return;
  }
  const passed = planned.getTime() <= now.getTime();
  if (status === "save") {
    if (heldForReplay) {
      add(
        "warn",
        passed
          ? `held until the replay is ready; its planned time (${when(planned)}) has passed, so schedule it as soon as the replay works (05 may go later than planned, as long as it goes before 06)`
          : `held until the replay is ready; planned for ${when(planned)}`,
      );
    } else if (passed && context.skip.has(draft.emailId)) {
      context.skipped.add(draft.emailId);
      add(
        "warn",
        `skipped with --skip ${draft.emailId}: its planned time (${when(planned)}) has passed and it stays unscheduled, so it will not be sent`,
      );
    } else if (passed && draft.emailId === "05") {
      add(
        severe,
        `not scheduled, and its planned time (${when(planned)}) has passed: schedule it now (05 may go later than planned when the replay came late, as long as it goes before 06), or skip it with --skip 05`,
      );
    } else if (passed) {
      add(
        severe,
        chosen
          ? `not scheduled, and its planned time (${when(planned)}) has passed: schedule it at a time you choose that keeps the order, or skip it with --skip ${draft.emailId}`
          : `not scheduled, and its planned time (${when(planned)}) has passed: skip it with --skip ${draft.emailId}, or choose a new time and check with --allow-test-times ${draft.emailId}`,
      );
    } else {
      add(
        strict ? "problem" : "info",
        `not scheduled yet; planned for ${when(planned)}`,
      );
    }
    return;
  }
  if (!live) {
    add("problem", `status ${status}`);
    return;
  }
  if (!campaign.sendTime) {
    add("problem", `status ${status} without a send time`);
    return;
  }
  if (sameMinute(campaign.sendTime, planned)) {
    add("ok", `${status} for ${when(planned)}, as planned`);
  } else if (chosen) {
    add(
      "warn",
      `${status}${at}, not the planned ${when(planned)}: a time you chose (--allow-test-times)`,
    );
  } else if (draft.emailId === "05" && campaign.sendTime > planned) {
    add(
      "warn",
      `${status}${at}, later than planned (${when(planned)}): allowed when the replay came late, as long as it goes before 06`,
    );
  } else {
    add(
      "problem",
      `${status}${at}, but planned for ${when(planned)}: move it to the planned time, or, if you chose this time for a test, name it with --allow-test-times ${draft.emailId}`,
    );
  }
}

const SEND_ORDER = Object.freeze(["02", "03", "04", "05", "06", "07"]);

/**
 * Rules for the times the drafts are actually scheduled (or were sent),
 * whatever was planned: 02 < 03 < 04 < 05 < 06 < 07 (per session for
 * 02-04), 05 after the last session ends, 06 and 07 before the offer ends.
 */
function orderFindings(findings, scheduled, context) {
  const { layout, definition, resolved, when } = context;
  const reported = new Set();
  const problem = (item, message) => {
    const subject = draftLabel(item.draft);
    if (reported.has(`${subject}|${message}`)) return;
    reported.add(`${subject}|${message}`);
    findings.problem(subject, message, "schedule");
  };
  const chains = layout.several
    ? definition.sessions.map((session) => session.id)
    : [null];
  for (const sessionId of chains) {
    const groups = SEND_ORDER.map((emailId) =>
      scheduled.filter(
        (item) =>
          item.draft.emailId === emailId &&
          (!layout.several ||
            !SESSION_EMAIL_IDS.has(emailId) ||
            item.draft.sessionId === sessionId),
      ),
    ).filter((group) => group.length > 0);
    for (let index = 1; index < groups.length; index += 1) {
      const latest = groups[index - 1].reduce((a, b) => (b.at > a.at ? b : a));
      const earliest = groups[index].reduce((a, b) => (b.at < a.at ? b : a));
      if (earliest.at.getTime() <= latest.at.getTime()) {
        problem(
          earliest,
          `${earliest.status} for ${when(earliest.at)}, not after ${draftLabel(latest.draft)} (${when(latest.at)}): keep the order 02, 03, 04, 05, 06, 07`,
        );
      }
    }
  }
  if (!resolved) return;
  const lastEnd = resolved.sessions[resolved.sessions.length - 1].endsAt;
  for (const item of scheduled) {
    if (item.draft.emailId === "05" && item.at.getTime() <= lastEnd.getTime()) {
      problem(
        item,
        `${item.status} for ${when(item.at)}, before the last session ends (${when(lastEnd)})`,
      );
    }
    if (
      resolved.offer &&
      OFFER_EMAIL_IDS.has(item.draft.emailId) &&
      item.at.getTime() >= resolved.offer.endsAt.getTime()
    ) {
      problem(
        item,
        `${item.status} for ${when(item.at)}, not before the offer ends (${when(resolved.offer.endsAt)})`,
      );
    }
  }
}

/**
 * The words of 02-04 fit only a window around their own session's start,
 * so these hold whatever --allow-test-times names (a time typed in another
 * zone's clock, or one after the session, is caught): 02 ("see you
 * tomorrow") on the calendar day before its session in the event's zone;
 * 03 ("starting in one hour") before its session starts and at most 3
 * hours before; 04 ("we're live") from 5 minutes before to 30 minutes
 * after the start. Scheduled or sending outside its window is a problem;
 * already sent, a warning (it has gone; nothing can change it). 02 after 03
 * and 05 before the session ends are orderFindings' problems.
 */
function windowFindings(findings, scheduled, context) {
  const { definition, resolved, when, timing } = context;
  if (!resolved) return;
  const zone = definition.timeZone;
  for (const item of scheduled) {
    const { draft } = item;
    if (!SESSION_EMAIL_IDS.has(draft.emailId)) continue;
    const session =
      draft.sessionId === null
        ? resolved.sessions[0]
        : resolved.sessions.find((entry) => entry.id === draft.sessionId);
    if (!session) continue;
    const start = session.startsAt.getTime();
    const at = item.at.getTime();
    let rule = null;
    if (draft.emailId === "02") {
      const day = timing.localDateOf(item.at, zone);
      const wanted = timing.addDays(
        timing.localDateOf(session.startsAt, zone),
        -1,
      );
      if (
        day.year !== wanted.year ||
        day.month !== wanted.month ||
        day.day !== wanted.day
      ) {
        rule = `it says “see you tomorrow”, so it must go out on the day before its session, ${timing.formatLocalDate(timing.atLocalTime(wanted, 12, 0, zone), zone)} (${definition.timeZoneLabel})`;
      }
    } else if (draft.emailId === "03") {
      if (at >= start || at < start - 3 * HOUR_MS) {
        rule = `it must go out in the 3 hours before its session starts: from ${when(new Date(start - 3 * HOUR_MS))}, and before ${when(session.startsAt)}`;
      }
    } else if (at < start - 5 * MINUTE_MS || at > start + 30 * MINUTE_MS) {
      rule = `it must go out as its session starts: from ${when(new Date(start - 5 * MINUTE_MS))} to ${when(new Date(start + 30 * MINUTE_MS))}`;
    }
    if (!rule) continue;
    if (item.status === "sent") {
      findings.warn(
        draftLabel(draft),
        `sent for ${when(item.at)}, outside its window (${rule}); it has gone, so nothing can change it now`,
        "schedule",
      );
    } else {
      findings.problem(
        draftLabel(draft),
        `${item.status} for ${when(item.at)}, outside its window: ${rule}`,
        "schedule",
      );
    }
  }
}

/**
 * 06 and 07 send readers to the replay page for the recording and the
 * offer, and that page shows no offer until the replay is set (view.ts).
 * 06 or 07 scheduled or sending while BF_WEBINAR_REPLAY_URL is not set, or
 * while 05 is neither sent nor scheduled before it: a warning until 24
 * hours before 06 goes out (the earliest 06 or 07 send), a problem from
 * then on. So the launch-check before the webinar passes, and the one on
 * the day before 06 fails until the replay is set and 05 goes first.
 */
function followUpFindings(findings, states, context) {
  const { now, when, replaySet, replaySetting } = context;
  const offerSends = states.filter(
    (item) =>
      OFFER_EMAIL_IDS.has(item.draft.emailId) &&
      LIVE_STATUSES.has(item.status) &&
      item.at,
  );
  const waiting = offerSends.filter((item) => item.status !== "sent");
  if (waiting.length === 0) return;
  const first = Math.min(...offerSends.map((item) => item.at.getTime()));
  const from = new Date(first - DAY_MS);
  const level = now.getTime() >= from.getTime() ? "problem" : "warn";
  const replayEmails = states.filter((item) => item.draft.emailId === "05");
  for (const item of waiting) {
    const replayFirst = replayEmails.some(
      (replay) =>
        replay.status === "sent" ||
        ((replay.status === "schedule" || replay.status === "sending") &&
          replay.at !== null &&
          replay.at.getTime() < item.at.getTime()),
    );
    const reasons = [];
    if (!replaySet) reasons.push(`${replaySetting} is not set`);
    if (!replayFirst)
      reasons.push("05 is neither sent nor scheduled before it");
    if (reasons.length === 0) continue;
    const why = replaySet
      ? "06 and 07 follow up on 05's replay and offer, so 05 must go out first. Schedule 05 before it, or unschedule 06 and 07"
      : "the replay page shows no offer until the replay is set, yet this email sends readers there. Set the replay (and send 05) first, or unschedule 06 and 07";
    findings[level](
      draftLabel(item.draft),
      `${item.status} for ${when(item.at)} while ${reasons.join(" and ")}: ${why}${
        level === "warn"
          ? ` (a warning until ${when(from)}, 24 hours before 06 goes out; a problem from then on)`
          : ""
      }`,
      "schedule",
    );
  }
}

/** The emails --allow-test-times names, as a set; refuses anything else. */
function chosenTimes(args) {
  const value = args.allowTestTimes ?? [];
  if (value === false) return new Set();
  if (!Array.isArray(value) || !value.every((id) => SKIPPABLE.has(id))) {
    // An old `allowTestTimes: true` would loosen every email: refused.
    throw new UsageError(TEST_TIMES_USAGE);
  }
  return new Set(value);
}

/** The emails a timing.ts plan problem is about ("06: ... email 05"). */
function planProblemEmails(problem) {
  const ids = new Set();
  const lead = /^(\d{2})\b/.exec(problem);
  if (lead) ids.add(lead[1]);
  for (const match of problem.matchAll(/\bemail (\d{2})\b/g)) {
    ids.add(match[1]);
  }
  return [...ids];
}

async function modeCheck(ctx, strict) {
  const { out, mods, definition, args } = ctx;
  const name = strict ? "launch-check" : "check";
  const skip = new Set(args.skip ?? []);
  const testTimes = chosenTimes(args);
  const chosenList = [...testTimes].sort().join(",");
  out.line(
    `${name}: read-only${strict ? ", strict: any problem fails it" : ""}${
      testTimes.size
        ? `; --allow-test-times ${chosenList}: a time you chose for ${chosenList} is a warning, every other email must keep its planned time`
        : ""
    }${skip.size ? `; --skip ${[...skip].join(", ")}` : ""}`,
  );
  const findings = createFindings(out);
  const { timing } = mods;
  const SETTINGS = mods.campaign.SETTINGS;
  const layout = campaignLayout(definition, { names: timing.EMAIL_NAMES });
  const now = ctx.now();
  const severe = strict ? "problem" : "warn";
  const skipped = new Set();
  // "send time has passed" plan problems wait for the drafts: a sent, held
  // or skipped email resolves them; the rest are reported at the end.
  const passedPlan = new Map();
  const coveredPlan = new Set();
  const reportPassed = () => {
    for (const [key, { emailId, problem }] of passedPlan) {
      if (!coveredPlan.has(key)) {
        findings[testTimes.has(emailId) ? "warn" : severe](
          "email plan",
          problem,
        );
      }
    }
    passedPlan.clear();
  };
  const done = (code) => ({ code, findings: findings.list });

  if (!definition.approved) {
    findings.warn(
      "event",
      "the event facts are pending approval: the names below are the code's proposed ones",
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
    const problems = timing.planProblems(resolved, plan, now);
    findings.ok(
      "settings",
      problems.length === 0
        ? "ready, and the email plan has no problems"
        : "ready",
    );
    for (const problem of problems) {
      const passed = PASSED_PROBLEM.exec(problem);
      if (passed) {
        passedPlan.set(planKey(passed[1], passed[2] ?? null), {
          emailId: passed[1],
          problem,
        });
      } else if (planProblemEmails(problem).some((id) => testTimes.has(id))) {
        findings.warn(
          "email plan",
          `${problem} (the planned times; --allow-test-times checks the times you chose instead)`,
        );
      } else {
        findings[severe]("email plan", problem);
      }
    }
  } else if (config.kind === "dormant") {
    findings[strict ? "problem" : "info"](
      "settings",
      `dormant: ${firstStartSetting(definition)} is not set in this terminal, so the campaign counts as off`,
    );
  } else {
    for (const problem of config.problems) {
      findings[severe]("settings", problem);
    }
  }
  const offer = resolved
    ? { known: true, withOffer: resolved.offer !== null }
    : offerSetting(ctx);
  // A deadline whose offer words still await approval: the site hides the
  // offer, so 06 and 07 must not go out (checked as unplanned below).
  const wordsProblem = offerWordsProblem(
    definition,
    SETTINGS.offerEndsAt,
    offerDeadlineSet(ctx),
  );
  if (wordsProblem) findings.problem("offer", wordsProblem);
  // An unreadable offer setting is reported above; check 06 and 07 anyway.
  const withOffer = !wordsProblem && (offer.withOffer || !offer.known);
  const unplannedReason = wordsProblem
    ? "the offer words await approval"
    : "there is no offer";
  const replaySet = resolved
    ? resolved.replayUrl !== null
    : Boolean(text(ctx.env[SETTINGS.replayUrl]).trim());

  const settings = requireMailchimp(ctx);
  if (!settings) {
    reportPassed();
    return done(1);
  }
  const { client } = openClient(ctx, settings, "read");
  const audienceId = settings.audienceId;

  const root = await client.get("/", {
    fields: "account_timezone,pricing_plan_type",
  });
  const instants = plan
    ? plan.filter((email) => email.sendAt).map((email) => email.sendAt)
    : [now];
  // Mailchimp's scheduler shows the account's clock: when that is not the
  // event's zone, every time below shows it too, and so does the plan.
  const accountZone = accountFindings(findings, root.data, {
    definition,
    strict,
    timing,
    instants,
  });
  const when = formatter(mods, definition, accountZone);
  accountTimeFindings(findings, plan, {
    accountZone,
    definition,
    timing,
    several: layout.several,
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
  const replayPath = mods.routes().REPLAY_PATH;
  if (typeof replayPath !== "string") {
    throw new UsageError("public-routes.ts no longer exports REPLAY_PATH");
  }
  const scheduled = [];
  // Every planned draft found once, with its status (followUpFindings).
  const states = [];
  for (const draft of layout.drafts) {
    const subject = draftLabel(draft);
    const found = snapshot.campaigns.filter(
      (campaign) => campaign.title === draft.title,
    );
    if (draft.offerOnly && !withOffer) {
      // (d) Not planned without an offer, or not to be sent while the offer
      // words await approval: only "must not be scheduled".
      if (wordsProblem && plan) {
        // Its plan entry will not go out, so "send time has passed" is moot.
        const entry = plannedEntryFor(plan, draft);
        if (entry) coveredPlan.add(planKey(entry.id, entry.sessionId));
      }
      if (found.length === 0) {
        findings.info(
          subject,
          `not planned (${unplannedReason}), and it has no draft: nothing to check`,
          "schedule",
        );
      }
      for (const campaign of found) {
        if (LIVE_STATUSES.has(campaign.status)) {
          findings.problem(
            subject,
            wordsProblem
              ? `${campaign.status}${campaign.sendTime ? ` for ${when(campaign.sendTime)}` : ""}, but it must not go out while the offer words await approval: unschedule it`
              : `${campaign.status}${campaign.sendTime ? ` for ${when(campaign.sendTime)}` : ""}, but the plan has no such email (there is no offer): unschedule it`,
            "schedule",
          );
        } else {
          findings.ok(
            subject,
            `not planned (${unplannedReason}) and not scheduled${found.length > 1 ? ` (campaign ${campaign.id})` : ""}`,
            "schedule",
          );
        }
      }
      continue;
    }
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
    if (plan) {
      const entry = plannedEntryFor(plan, draft);
      if (entry) coveredPlan.add(planKey(entry.id, entry.sessionId));
    }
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
      strict,
      severe,
      when,
      now,
      skip,
      skipped,
      testTimes,
      replaySet,
      replaySetting: SETTINGS.replayUrl,
    });
    if (LIVE_STATUSES.has(campaign.status) && campaign.sendTime) {
      scheduled.push({ draft, at: campaign.sendTime, status: campaign.status });
    }
    states.push({ draft, at: campaign.sendTime, status: campaign.status });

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
        joinPath: calendar.JOIN_PATH,
        calendarPath: calendar.CALENDAR_PATH,
        replayPath,
      }),
    );
    if (scan.length === 0) {
      findings.ok(subject, "the body and its links pass the checks", "content");
    }
    for (const finding of scan) {
      findings.add(finding.level, subject, finding.message, "content");
    }
  }

  reportPassed();
  orderFindings(findings, scheduled, { layout, definition, resolved, when });
  windowFindings(findings, scheduled, { definition, resolved, when, timing });
  followUpFindings(findings, states, {
    now,
    when,
    replaySet,
    replaySetting: SETTINGS.replayUrl,
  });
  for (const emailId of skip) {
    if (!skipped.has(emailId)) {
      findings.warn(
        "--skip",
        `--skip ${emailId} changed nothing: it applies only to a planned email whose time has passed and whose draft is unscheduled`,
      );
    }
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
    "journey 01 (one per session) cannot be read through the API: check its email, trigger tag and status by hand (docs/WEBINAR-CAMPAIGN.md)",
  );

  const { problem, warning } = findings.counts;
  const skippedText = skipped.size
    ? `; skipped with --skip: ${[...skipped].sort().join(", ")}`
    : "";
  if (strict) {
    out.line(
      `launch-check: ${problem ? "FAIL" : "PASS"} - ${problem} problem(s), ${warning} warning(s)${skippedText}`,
    );
    return done(problem ? 1 : 0);
  }
  out.line(
    `check: ${problem} problem(s), ${warning} warning(s)${skippedText}; read-only, nothing was changed`,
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
      if (removed.status === 405) {
        // 405 is how Mailchimp refuses to archive; it is believed only when
        // a fresh read says the contact is archived. Otherwise the entry
        // stays recorded, waiting for the next cleanup.
        const again = await client.get(path, { fields: "status" }, [404]);
        const status =
          again.status === 404
            ? null
            : (readMember(again.data)?.status ?? null);
        if (status !== "archived") {
          counts.refused += 1;
          out.line(
            "  refused  a recorded entry: Mailchimp answered HTTP 405 and the contact is not archived; it stays recorded for the next cleanup",
          );
          continue;
        }
      }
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
  const seat = definition.sessions[0];
  if (!args.confirm) {
    out.line(
      `  would    check that --address is a fresh +bf-e2e- test address, record it for cleanup, sign it up for session ${seat ? seat.id : "(none)"} with its seat tag through the site's own audience adapter, then read back its status, tags and segments`,
    );
    out.line(
      "  note     the seat tag starts journey 01 for that address when the journey is on, and the address gets this event's scheduled emails until cleanup archives it",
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
    memberTags: [seat.seatTag, definition.exclusionTag],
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
  const layout = campaignLayout(definition, { names: mods.timing.EMAIL_NAMES });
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
    eventTag: seat.seatTag,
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
      eventTag: seat.seatTag,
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
    `it carries the seat tag ${seat.seatTag}`,
    Boolean(member?.tags.includes(seat.seatTag)),
  );
  expect(
    `it carries the exclusion tag ${definition.exclusionTag}`,
    Boolean(member?.tags.includes(definition.exclusionTag)),
  );
  const segmentFor = (key) => {
    const segment = layout.segments.find((item) => item.key === key);
    return {
      name: segment ? segment.name : key,
      id: resolveTargetId({ target: { segment: key } }, layout, snapshot),
    };
  };
  const wanted = [
    segmentFor("registered"),
    // With several sessions, the segment its session's 02-04 go to.
    ...(layout.several ? [segmentFor(`registered:${seat.id}`)] : []),
    segmentFor(
      layout.several
        ? `registered-non-buyers:${seat.id}`
        : "registered-non-buyers",
    ),
  ];
  for (const segment of wanted) {
    const inside = await segmentHasMember(client, audienceId, segment.id, hash);
    expect(`it is in "${segment.name}"`, inside === true);
  }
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
    /** Stands in for the owner unscheduling a campaign in Mailchimp. */
    unschedule: (id) => {
      const campaign = state.campaigns.find((item) => item.id === id);
      if (campaign) {
        campaign.status = "save";
        campaign.sendTime = "";
      }
    },
    /** Stands in for Mailchimp having sent a scheduled campaign. */
    markSent: (id) => {
      const campaign = state.campaigns.find((item) => item.id === id);
      if (campaign) campaign.status = "sent";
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
  '<p><a href="https://www.youtube.com/watch?v=replay">Watch the replay</a></p>',
].join("");

/**
 * A body that passes every check (the launch rehearsal): it links to every
 * destination an email may need (EMAIL_DESTINATIONS).
 */
function rehearsalBody(definition, draft) {
  const query =
    definition.sessions.length > 1
      ? `?session=${draft.sessionId ?? definition.sessions[0].id}`
      : "";
  return [
    "<p>*|IF:FNAME|*Hello *|FNAME|*,*|ELSE:|*Hello,*|END:IF|*</p>",
    `<p><a href="${EMAIL_LINK_ORIGIN}/conversation/join${query}">Join the conversation</a></p>`,
    `<p><a href="${EMAIL_LINK_ORIGIN}/conversation/calendar.ics${query}">Add to calendar</a></p>`,
    `<p><a href="${EMAIL_LINK_ORIGIN}/conversation/replay">The replay page</a></p>`,
    '<p><a href="*|UNSUB|*">Unsubscribe</a></p>',
  ].join("");
}

/**
 * A draft's settings as the owner fills them in Mailchimp (the rehearsals):
 * the sender from index.md, and the preview text field left empty, because
 * every email carries its own preview line.
 */
function rehearsalSettings(draft) {
  return {
    subject_line: `Rehearsal ${draft.emailId}`,
    preview_text: "",
    from_name: SENDER_NAME,
    reply_to: SENDER_ADDRESS,
  };
}

/** Offer words for the examples: they stay inside the fake, never sent. */
const EXAMPLE_OFFER_WORDS = Object.freeze({
  heading: "Example offer heading",
  body: "Example offer words, used only inside the self-test.",
  cta: "See the example offer →",
});
/** Offer words that still await approval, as event.ts writes them. */
const PENDING_OFFER_WORDS = Object.freeze({
  heading: "[Offer heading — pending approval]",
  body: "[Offer description — pending approval]",
  cta: "[Offer button — pending approval]",
});

/**
 * An approved example event built the way campaign.ts builds the real one,
 * with its own offer words (so it does not depend on whether the offer
 * words in event.ts are approved yet).
 */
function exampleDefinition(ctx, id, sessions, offer = EXAMPLE_OFFER_WORDS) {
  return ctx.mods.campaign.campaignFor({
    ...ctx.event,
    approved: true,
    id,
    sessions,
    offer: { ...ctx.event.offer, ...offer },
  });
}

/** "+02:00" for an offset in minutes. */
function offsetText(minutes) {
  const size = Math.abs(minutes);
  return `${minutes < 0 ? "-" : "+"}${String(Math.floor(size / 60)).padStart(2, "0")}:${String(size % 60).padStart(2, "0")}`;
}

/**
 * Start settings that follow the event itself, the only ones config.ts's
 * wall-clock rule accepts: the date in the event ID (webinar-YYYY-MM-DD) at
 * each session's own local time (HHMM in event.ts) in the campaign's zone,
 * written with that zone's offset, e.g. 2026-12-04T08:00:00+02:00 for a
 * session at 0800 in webinar-2026-12-04. A session that would not start
 * after the one before moves to the next day. An ID without a date uses
 * `fallbackDate`. Null when a session's time is not HHMM. For fixtures and
 * rehearsals only: the real settings live in Vercel.
 */
export function eventStartSettings(
  timing,
  definition,
  fallbackDate = { year: 2099, month: 1, day: 27 },
) {
  const id = /^webinar-(\d{4})-(\d{2})-(\d{2})$/.exec(definition.id);
  let date = id
    ? { year: Number(id[1]), month: Number(id[2]), day: Number(id[3]) }
    : { ...fallbackDate };
  const zone = definition.timeZone;
  const pad = (value, width = 2) => String(value).padStart(width, "0");
  const starts = [];
  let previous = null;
  for (const session of definition.sessions) {
    const time = /^([01]\d|2[0-3])([0-5]\d)$/.exec(
      String(session.localTime ?? ""),
    );
    if (!time) return null;
    const at = () =>
      timing.atLocalTime(date, Number(time[1]), Number(time[2]), zone);
    let instant = at();
    if (previous && instant.getTime() <= previous.getTime()) {
      date = timing.addDays(date, 1);
      instant = at();
    }
    const local = timing.zonedParts(instant, zone);
    starts.push(
      `${pad(local.year, 4)}-${pad(local.month)}-${pad(local.day)}T${pad(local.hour)}:${pad(local.minute)}:00${offsetText(offsetMinutes(timing, instant, zone))}`,
    );
    previous = instant;
  }
  return starts;
}

function silentOutput() {
  return createOutput({ stdout: () => {}, stderr: () => {} });
}

/** An output that keeps what it would print, for the self-test to read. */
function capturingOutput() {
  let printed = "";
  const keep = (chunk) => {
    printed += chunk;
  };
  return {
    out: createOutput({ stdout: keep, stderr: keep }),
    printed: () => printed,
  };
}

/** Runs one mode against a fake; returns its result and the writes it made. */
async function runStep(sub, fake, mode, flags = {}) {
  const writes = fake.state.writes;
  let result;
  try {
    result = await runMode({ ...sub, args: modeArgs(mode, flags) });
  } catch (error) {
    result = { code: 1, error: describeError(error) };
  }
  return { ...result, writes: fake.state.writes - writes };
}

function hasFinding(result, level, subjectStart, part) {
  return (result.findings ?? []).some(
    (finding) =>
      finding.level === level &&
      finding.subject.startsWith(subjectStart) &&
      finding.message.includes(part),
  );
}

async function fakeScenario(ctx, definition, expect, { env: extraEnv = {} }) {
  const fake = createFakeMailchimp();
  const layout = campaignLayout(definition, {
    names: ctx.mods.timing.EMAIL_NAMES,
  });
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
    env: { ...fakeEnv(fake.settings), ...extraEnv },
    fetch: fake.fetch,
    definition,
    runStore: memoryRunStore(),
    out: silentOutput(),
  };
  const step = (mode, flags) => runStep(sub, fake, mode, flags);
  const inspection = async () => {
    const { client } = openClient(sub, fake.settings, "read");
    return inspectAudience(client, fake.settings.audienceId);
  };

  const withOffer = offerSetting(sub).withOffer;
  const planned = usedDrafts(layout, withOffer);
  const unplanned = layout.drafts.filter((draft) => !planned.includes(draft));
  const tags = layout.tags.length;
  const segments = layout.segments.length;
  const seat = definition.sessions[0].seatTag;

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
  const drafts = planned.map((draft) => fake.campaignsTitled(draft.title));
  expect(
    withOffer
      ? `drafts creates the ${planned.length} drafts for 02-07 once, empty and unscheduled`
      : `drafts creates the ${planned.length} drafts for 02-05 once, empty and unscheduled, and none for 06 and 07 (no offer)`,
    result.code === 0 &&
      result.writes === planned.length &&
      drafts.every(
        (found) =>
          found.length === 1 &&
          found[0].status === "save" &&
          found[0].sendTime === "" &&
          found[0].html === "",
      ) &&
      unplanned.every(
        (draft) => fake.campaignsTitled(draft.title).length === 0,
      ),
  );
  // Mailchimp addresses a campaign to "an existing saved segment".
  const segmentOf = (campaign) =>
    fake.state.segments.find((segment) => segment.id === campaign?.segmentId);
  expect(
    "each draft is addressed to a saved segment, never to a tag",
    drafts.every((found) =>
      found.every((campaign) => segmentOf(campaign)?.type === "saved"),
    ),
  );
  if (layout.several) {
    const onlySeat = (draft) => {
      const segment = segmentOf(fake.campaignsTitled(draft.title)[0]);
      const seatTag = definition.sessions.find(
        (session) => session.id === draft.sessionId,
      )?.seatTag;
      const tag = fake.state.segments.find(
        (item) => item.type === "static" && item.name === seatTag,
      );
      return (
        Boolean(tag) &&
        segment?.conditions.length === 1 &&
        segment.conditions[0].op === "static_is" &&
        segment.conditions[0].value === tag.id
      );
    };
    expect(
      "each session's 02-04 go only to that session's registrants",
      planned
        .filter((draft) => SESSION_EMAIL_IDS.has(draft.emailId))
        .every(onlySeat),
    );
  }
  const ownerBody = "<p>Hi *|FNAME|*, the owner's own words.</p>";
  const first = drafts[0][0];
  if (first) fake.setContent(first.id, ownerBody);
  result = await step("drafts", { confirm: true });
  expect(
    "drafts run again writes nothing and keeps the bodies",
    result.code === 0 && result.writes === 0 && first?.html === ownerBody,
  );

  const faulty = planned[1];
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
    "check flags the seeded [PENDING placeholder, Zoom link, Preview link, wrong join link and replay-host link",
    [MESSAGES.pendingBody, MESSAGES.meeting, MESSAGES.preview].every(
      (message) => flagged.includes(message),
    ) &&
      flagged.some((message) => message.startsWith("a joining link")) &&
      flagged.some((message) =>
        message.startsWith("a link to the replay host"),
      ),
  );

  const address = `owner${TEST_ADDRESS_MARK}selftest@example.com`;
  result = await step("self-test", { live: true, confirm: true, address });
  const tester = fake.member(address);
  const recorded = recordedMembers(loadRuns(sub.runStore)).items.length;
  expect(
    "the live path (on the fake) signs up one test address with the seat tag, checks it and records it",
    result.code === 0 &&
      tester?.status === "subscribed" &&
      tester.tags.has(seat) &&
      tester.tags.has(definition.exclusionTag) &&
      recorded === 1,
  );

  const unrecordedTester = `someone${TEST_ADDRESS_MARK}unrecorded@example.com`;
  const realPerson = "real.person@example.com";
  fake.seedMember(unrecordedTester, "subscribed", [seat]);
  fake.seedMember(realPerson, "subscribed", [seat]);
  const runs = loadRuns(sub.runStore);
  runs.runs.push({
    id: "tampered-record",
    kind: "self-test-live",
    startedAt: ctx.now().toISOString(),
    campaignId: definition.id,
    eventTag: seat,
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

/**
 * The rehearsal runs on its own clock, a week before the start the event
 * itself gives (eventStartSettings), so it never depends on today's date.
 */
const REHEARSAL_LEAD_MS = 7 * 86_400_000;
const REHEARSAL_MEETING = {
  join: "https://us06web.zoom.us/j/1234567890",
  registration: "https://us06web.zoom.us/meeting/register/AbC_123",
};

/** Settings for a rehearsal of `definition`: its own start and a meeting link. */
function rehearsalEnv(ctx, definition, fake, extra = {}) {
  const starts = eventStartSettings(ctx.mods.timing, definition);
  const env = { ...fakeEnv(fake.settings), ...extra };
  definition.sessions.forEach((session, index) => {
    if (starts) env[session.startsAtSetting] = starts[index];
    env[session.meetingUrlSetting] =
      REHEARSAL_MEETING[definition.meetingMode] ?? REHEARSAL_MEETING.join;
  });
  return env;
}

/**
 * launch-check on a complete one-session campaign without an offer, at the
 * date and time the event itself gives, then each rule changed one at a
 * time: the preview text field, 05 scheduled before the replay is set, an
 * unused 06 scheduled, a send time of the owner's choosing with and without
 * --allow-test-times naming it, a send out of order, 02-04 outside their
 * windows (an India-time slip, after the session, on the wrong day), an
 * account in another time zone, a planned time that has passed with and
 * without --skip, and a send scheduled in the past.
 */
async function launchScenario(ctx, expect) {
  const { mods } = ctx;
  const base = ctx.definition.sessions[0];
  const definition = { ...ctx.definition, approved: true, sessions: [base] };
  const fake = createFakeMailchimp();
  for (const name of new Set([
    definition.exclusionTag,
    ...definition.buyerTags,
  ])) {
    fake.seedTag(name);
  }
  const env = rehearsalEnv(ctx, definition, fake);
  const startsAt = mods.config.parseOffsetDateTime(env[base.startsAtSetting]);
  let now = new Date((startsAt ? startsAt.getTime() : 0) - REHEARSAL_LEAD_MS);
  const sub = {
    ...ctx,
    env,
    fetch: fake.fetch,
    definition,
    now: () => now,
    runStore: memoryRunStore(),
    out: silentOutput(),
  };
  const step = (mode, flags) => runStep(sub, fake, mode, flags);
  const layout = campaignLayout(definition, { names: mods.timing.EMAIL_NAMES });
  const config = mods.config.readCampaignConfig(env, definition);
  expect(
    "a start setting taken from the event's own date and session time is valid (the wall-clock rule accepts it)",
    config.kind === "ready",
  );
  if (config.kind !== "ready") return;
  const plan = mods.timing.emailPlan(config.campaign);
  const draftFor = (emailId) =>
    layout.drafts.find((draft) => draft.emailId === emailId);
  const campaignFor = (emailId) =>
    fake.campaignsTitled(draftFor(emailId).title)[0];
  const plannedAt = (emailId) => plannedSendFor(plan, draftFor(emailId));

  await step("setup", { confirm: true });
  await step("drafts", { confirm: true });
  const writesBefore = fake.state.writes;
  for (const draft of usedDrafts(layout, false)) {
    const campaign = fake.campaignsTitled(draft.title)[0];
    if (!campaign) continue;
    fake.setContent(campaign.id, rehearsalBody(definition, draft));
    fake.setSettings(campaign.id, rehearsalSettings(draft));
    if (draft.emailId !== "05") {
      fake.schedule(campaign.id, plannedSendFor(plan, draft));
    }
  }

  let result = await step("launch-check");
  expect(
    "launch-check passes a complete campaign without an offer (no 06 or 07 drafts; 05 held until the replay is set; an empty preview text field is fine)",
    result.code === 0 &&
      result.writes === 0 &&
      hasFinding(result, "warning", "05", "held until the replay") &&
      !(result.findings ?? []).some((finding) =>
        finding.message.includes("preview text"),
      ) &&
      layout.drafts
        .filter((draft) => draft.offerOnly)
        .every((draft) => fake.campaignsTitled(draft.title).length === 0),
  );

  const greeting = campaignFor("02");
  fake.setSettings(greeting.id, { preview_text: "A preview line typed in" });
  const filled = await step("launch-check");
  fake.setSettings(greeting.id, { preview_text: "[PENDING preview text]" });
  const placeholder = await step("launch-check");
  fake.setSettings(greeting.id, { preview_text: "" });
  expect(
    "Mailchimp's preview text field stays empty (each email carries its own preview line): filled is a warning, a [PENDING placeholder fails",
    filled.code === 0 &&
      hasFinding(filled, "warning", "02", "preview text field is filled") &&
      placeholder.code === 1 &&
      hasFinding(placeholder, "problem", "02", "empty that field"),
  );

  // Each email needs its own destination (Codex W1 #3): a "Join now" button
  // pointing only at the privacy page, a 02 without its calendar link, a 05
  // whose replay link points at the landing page.
  const hello = "<p>*|IF:FNAME|*Hello *|FNAME|*,*|ELSE:|*Hello,*|END:IF|*</p>";
  const elsewhere = {
    "04": `${hello}<p><a href="${EMAIL_LINK_ORIGIN}/privacy">Join now</a></p>`,
    "02": rehearsalBody(definition, draftFor("02")).replace(
      `<p><a href="${EMAIL_LINK_ORIGIN}/conversation/calendar.ics">Add to calendar</a></p>`,
      "",
    ),
    "05": `${hello}<p><a href="${EMAIL_LINK_ORIGIN}${LANDING_PATH}">Watch the replay</a></p>`,
  };
  const destinations = {};
  for (const [emailId, body] of Object.entries(elsewhere)) {
    const campaign = campaignFor(emailId);
    fake.setContent(campaign.id, body);
    destinations[emailId] = {
      strict: await step("launch-check"),
      loose: await step("check"),
    };
    fake.setContent(campaign.id, rehearsalBody(definition, draftFor(emailId)));
  }
  const needs = {
    "04": "no link to the stable BF join link",
    "02": "no link to the BF calendar file",
    "05": "no link to the BF replay page",
  };
  expect(
    "an email without its own destination fails launch-check and is a warning in check: a Join now button pointing only at the privacy page, a 02 without its calendar link, a 05 whose replay link points elsewhere",
    Object.entries(needs).every(
      ([emailId, part]) =>
        destinations[emailId].strict.code === 1 &&
        hasFinding(destinations[emailId].strict, "problem", emailId, part) &&
        hasFinding(destinations[emailId].loose, "warning", emailId, part),
    ),
  );

  // Only a link a reader can click counts (Codex W1 round 3 #2): 04's Join
  // now button points at the privacy page, and the right link sits only
  // inside an HTML comment.
  const joinDraft = campaignFor("04");
  fake.setContent(
    joinDraft.id,
    `${elsewhere["04"]}<!-- <p><a href="${EMAIL_LINK_ORIGIN}/conversation/join">Join now</a></p> -->`,
  );
  const commented = {
    strict: await step("launch-check"),
    loose: await step("check"),
  };
  fake.setContent(joinDraft.id, rehearsalBody(definition, draftFor("04")));
  expect(
    "a join link a reader cannot click does not count: a Join now button pointing at the privacy page, with the right link only inside an HTML comment, fails launch-check and is a warning in check",
    commented.strict.code === 1 &&
      hasFinding(commented.strict, "problem", "04", needs["04"]) &&
      hasFinding(commented.loose, "warning", "04", needs["04"]),
  );

  const replayDraft = campaignFor("05");
  fake.schedule(replayDraft.id, plannedAt("05"));
  result = await step("launch-check");
  const loose = await step("check");
  expect(
    "05 scheduled while the replay is not set fails launch-check, and is a warning in check",
    result.code === 1 &&
      hasFinding(result, "problem", "05", "is not set") &&
      loose.code === 0 &&
      hasFinding(loose, "warning", "05", "is not set"),
  );
  fake.unschedule(replayDraft.id);

  const unused = fake.seedCampaign({
    settings: { title: draftFor("06").title },
  });
  const quiet = await step("launch-check");
  fake.schedule(unused.id, new Date(plannedAt("05").getTime() + 86_400_000));
  result = await step("launch-check");
  expect(
    "an unused 06 draft (no offer) is only checked for not being scheduled",
    quiet.code === 0 &&
      result.code === 1 &&
      hasFinding(result, "problem", "06", "there is no offer"),
  );
  fake.state.campaigns.splice(fake.state.campaigns.indexOf(unused), 1);

  const reminder = campaignFor("03");
  fake.schedule(reminder.id, new Date(plannedAt("03").getTime() + 1_800_000));
  const strictTimes = await step("launch-check");
  const testTimes = await step("launch-check", { allowTestTimes: ["03"] });
  const otherEmail = await step("launch-check", { allowTestTimes: ["02"] });
  expect(
    "a send time you chose fails launch-check, and passes as a warning only with --allow-test-times naming that email (03, not 02)",
    strictTimes.code === 1 &&
      testTimes.code === 0 &&
      hasFinding(testTimes, "warning", "03", "--allow-test-times") &&
      otherEmail.code === 1 &&
      hasFinding(otherEmail, "problem", "03", "but planned for"),
  );
  fake.schedule(reminder.id, new Date(plannedAt("04").getTime() + 900_000));
  result = await step("launch-check", { allowTestTimes: ["03"] });
  expect(
    "--allow-test-times still fails a send out of order",
    result.code === 1 && hasFinding(result, "problem", "04", "keep the order"),
  );
  fake.schedule(reminder.id, plannedAt("03"));

  // An India-time slip: 03 and 04 typed as SAST times into a scheduler that
  // shows India time land 3 h 30 min early. Their windows fail them, and an
  // 03 at the start or an 04 after the session, whatever the flag names.
  const { timing } = mods;
  const zone = definition.timeZone;
  const start = config.campaign.sessions[0].startsAt;
  const slip = 3 * HOUR_MS + 30 * MINUTE_MS;
  const live = campaignFor("04");
  fake.schedule(reminder.id, new Date(plannedAt("03").getTime() - slip));
  const early03 = await step("launch-check", { allowTestTimes: ["03"] });
  fake.schedule(reminder.id, plannedAt("03"));
  fake.schedule(live.id, new Date(plannedAt("04").getTime() - slip));
  const early04 = await step("launch-check", { allowTestTimes: ["04"] });
  fake.schedule(reminder.id, start);
  fake.schedule(live.id, new Date(start.getTime() + 2 * HOUR_MS));
  const late34 = await step("launch-check", { allowTestTimes: ["03", "04"] });
  fake.schedule(reminder.id, plannedAt("03"));
  fake.schedule(live.id, plannedAt("04"));
  expect(
    "03 and 04 must fit their windows whatever --allow-test-times names: 3 h 30 min early (an India-time slip), 03 at the start and 04 after the session all fail",
    early03.code === 1 &&
      hasFinding(early03, "problem", "03", "outside its window") &&
      early04.code === 1 &&
      hasFinding(early04, "problem", "04", "outside its window") &&
      late34.code === 1 &&
      hasFinding(late34, "problem", "03", "outside its window") &&
      hasFinding(late34, "problem", "04", "outside its window"),
  );

  const dayBefore = campaignFor("02");
  const sessionDay = timing.localDateOf(start, zone);
  const evening = [18, 17]
    .map((hour) =>
      timing.atLocalTime(timing.addDays(sessionDay, -1), hour, 0, zone),
    )
    .find((instant) => !sameMinute(instant, plannedAt("02")));
  fake.schedule(dayBefore.id, evening);
  const eveningStrict = await step("launch-check");
  const eveningChosen = await step("launch-check", { allowTestTimes: ["02"] });
  fake.schedule(dayBefore.id, timing.atLocalTime(sessionDay, 0, 0, zone));
  const sameDay = await step("launch-check", { allowTestTimes: ["02"] });
  fake.schedule(dayBefore.id, plannedAt("02"));
  expect(
    "02 in the evening before the session passes only with --allow-test-times 02; on the session's own day it fails even with it",
    eveningStrict.code === 1 &&
      eveningChosen.code === 0 &&
      hasFinding(eveningChosen, "warning", "02", "--allow-test-times") &&
      sameDay.code === 1 &&
      hasFinding(sameDay, "problem", "02", "the day before its session"),
  );

  fake.state.account.account_timezone = "Asia/Kolkata";
  const india = await step("check");
  fake.state.account.account_timezone = zone;
  const indiaTime = (instant) =>
    `${timing.formatLocalDate(instant, "Asia/Kolkata")} ${timing.formatLocalTime(instant, "Asia/Kolkata")}`;
  expect(
    "an account in another time zone (India): check shows every planned send in that zone too",
    india.code === 0 &&
      hasFinding(india, "warning", "account", "Asia/Kolkata") &&
      usedDrafts(layout, false).every((draft) =>
        (india.findings ?? []).some(
          (finding) =>
            finding.level === "info" &&
            finding.subject === "account" &&
            finding.message.startsWith(`${draft.emailId} `) &&
            finding.message.includes(
              `shows as ${indiaTime(plannedAt(draft.emailId))}`,
            ),
        ),
      ),
  );

  let bare = null;
  try {
    parseCliArgs(["launch-check", "--allow-test-times"]);
  } catch (error) {
    bare = error;
  }
  const listed = parseCliArgs(["launch-check", "--allow-test-times", "05,02"]);
  const legacy = await step("launch-check", { allowTestTimes: true });
  expect(
    "a bare --allow-test-times (and an old true) is refused with a clear message: it names the emails it applies to",
    bare instanceof UsageError &&
      bare.message.includes("--allow-test-times 02") &&
      listed.allowTestTimes.join(",") === "02,05" &&
      legacy.code === 1 &&
      String(legacy.error).includes("--allow-test-times takes"),
  );

  fake.unschedule(dayBefore.id);
  now = new Date(plannedAt("02").getTime() + 3_600_000);
  const late = await step("launch-check");
  const skipped = await step("launch-check", { skip: ["02"] });
  expect(
    "02 left unscheduled after its time fails launch-check, and passes with --skip 02 (reported as skipped)",
    late.code === 1 &&
      skipped.code === 0 &&
      hasFinding(skipped, "warning", "02", "skipped with --skip 02"),
  );
  fake.schedule(dayBefore.id, plannedAt("02"));
  const stale = await step("launch-check", { allowTestTimes: ["02"] });
  fake.markSent(dayBefore.id);
  const sent = await step("launch-check");
  expect(
    "a send still scheduled for a time that has passed fails even with --allow-test-times; once sent as planned it passes",
    stale.code === 1 &&
      hasFinding(stale, "problem", "02", "which has passed") &&
      sent.code === 0,
  );
  expect(
    "check and launch-check wrote nothing, and no forbidden or unknown request reached the fake",
    fake.state.writes === writesBefore && fake.state.unexpected.length === 0,
  );
}

/** The follow-up rehearsal's offer end and replay (inside the fake only). */
const FOLLOW_UP_OFFER_ENDS = "2099-05-10T23:59:00+02:00";
const FOLLOW_UP_REPLAY = "https://www.youtube.com/watch?v=selftestReplay";

/**
 * 06 and 07 send readers to the replay page, which shows no offer until the
 * replay is set. With 06 and 07 scheduled at launch, 05 held and no replay,
 * launch-check passes a week ahead (a warning) and fails from 24 hours
 * before 06, also once only the replay is set (05 must go first); with the
 * replay set and 05 scheduled before 06 it passes again.
 */
async function followUpScenario(ctx, expect, definition) {
  const { mods } = ctx;
  const SETTINGS = mods.campaign.SETTINGS;
  const fake = createFakeMailchimp();
  for (const name of new Set([
    definition.exclusionTag,
    ...definition.buyerTags,
  ])) {
    fake.seedTag(name);
  }
  const env = rehearsalEnv(ctx, definition, fake, {
    [SETTINGS.offerEndsAt]: FOLLOW_UP_OFFER_ENDS,
  });
  const config = mods.config.readCampaignConfig(env, definition);
  expect(
    "the follow-up rehearsal's settings are valid, with an offer",
    config.kind === "ready" && config.campaign.offer !== null,
  );
  if (config.kind !== "ready" || !config.campaign.offer) return;
  const start = config.campaign.sessions[0].startsAt;
  let now = new Date(start.getTime() - REHEARSAL_LEAD_MS);
  const sub = {
    ...ctx,
    env,
    fetch: fake.fetch,
    definition,
    now: () => now,
    runStore: memoryRunStore(),
    out: silentOutput(),
  };
  const step = (mode, flags) => runStep(sub, fake, mode, flags);
  const layout = campaignLayout(definition, { names: mods.timing.EMAIL_NAMES });
  const plan = mods.timing.emailPlan(config.campaign);
  const draftFor = (emailId) =>
    layout.drafts.find((draft) => draft.emailId === emailId);
  const campaignFor = (emailId) =>
    fake.campaignsTitled(draftFor(emailId).title)[0];
  const plannedAt = (emailId) => plannedSendFor(plan, draftFor(emailId));

  await step("setup", { confirm: true });
  await step("drafts", { confirm: true });
  const writesBefore = fake.state.writes;
  for (const draft of usedDrafts(layout, true)) {
    const campaign = fake.campaignsTitled(draft.title)[0];
    if (!campaign) continue;
    fake.setContent(campaign.id, rehearsalBody(definition, draft));
    fake.setSettings(campaign.id, rehearsalSettings(draft));
    if (draft.emailId !== "05") {
      fake.schedule(campaign.id, plannedSendFor(plan, draft));
    }
  }
  const ahead = await step("launch-check");
  // The day before 06: 02-04 have gone, 05 is still held, no replay yet.
  for (const emailId of ["02", "03", "04"]) {
    fake.markSent(campaignFor(emailId).id);
  }
  now = new Date(plannedAt("06").getTime() - 23 * HOUR_MS);
  const dayBefore = await step("launch-check");
  const loose = await step("check");
  expect(
    "06 and 07 scheduled while no replay is set and 05 is held: a warning a week ahead (launch-check passes), a problem from 24 hours before 06 (launch-check fails, check reports it)",
    ahead.code === 0 &&
      hasFinding(ahead, "warning", "06", "shows no offer") &&
      hasFinding(ahead, "warning", "07", "shows no offer") &&
      dayBefore.code === 1 &&
      hasFinding(dayBefore, "problem", "06", "shows no offer") &&
      hasFinding(dayBefore, "problem", "07", "shows no offer") &&
      loose.code === 0 &&
      hasFinding(loose, "problem", "06", "shows no offer"),
  );
  sub.env = { ...env, [SETTINGS.replayUrl]: FOLLOW_UP_REPLAY };
  const replayOnly = await step("launch-check");
  const quarter = 15 * MINUTE_MS;
  fake.schedule(
    campaignFor("05").id,
    new Date(Math.ceil((now.getTime() + 1) / quarter) * quarter),
  );
  const ready = await step("launch-check");
  expect(
    "with the replay set, 06 and 07 still wait for 05; once 05 is scheduled before 06, launch-check passes",
    replayOnly.code === 1 &&
      hasFinding(replayOnly, "problem", "06", "05 is neither sent nor") &&
      ready.code === 0 &&
      !hasFinding(ready, "warning", "06", "shows no offer"),
  );
  expect(
    "check and launch-check wrote nothing, and no forbidden or unknown request reached the fake",
    fake.state.writes === writesBefore && fake.state.unexpected.length === 0,
  );
}

/**
 * An offer deadline while the offer words still await approval (the site
 * then hides the offer): drafts makes 02-05 but never 06 or 07 and exits 1,
 * and config-check, plan and check report the same problem.
 */
async function offerWordsScenario(ctx, expect, definition) {
  const fake = createFakeMailchimp();
  for (const name of new Set([
    definition.exclusionTag,
    ...definition.buyerTags,
  ])) {
    fake.seedTag(name);
  }
  const env = rehearsalEnv(ctx, definition, fake, {
    [ctx.mods.campaign.SETTINGS.offerEndsAt]: "2099-03-10T23:59:00+02:00",
  });
  const startsAt = ctx.mods.config.parseOffsetDateTime(
    env[definition.sessions[0].startsAtSetting],
  );
  const now = new Date((startsAt ? startsAt.getTime() : 0) - REHEARSAL_LEAD_MS);
  const sub = {
    ...ctx,
    env,
    fetch: fake.fetch,
    definition,
    now: () => now,
    runStore: memoryRunStore(),
  };
  const run = async (mode, flags) => {
    const capture = capturingOutput();
    const result = await runStep(
      { ...sub, out: capture.out },
      fake,
      mode,
      flags,
    );
    return { ...result, printed: capture.printed() };
  };
  const reported = (result) =>
    result.printed
      .split("\n")
      .some(
        (line) =>
          line.startsWith("  PROBLEM  ") &&
          line.includes("the offer words in event.ts still await approval"),
      );
  const layout = campaignLayout(definition, {
    names: ctx.mods.timing.EMAIL_NAMES,
  });
  const planned = usedDrafts(layout, false);

  await run("setup", { confirm: true });
  const drafts = await run("drafts", { confirm: true });
  expect(
    "an offer deadline with offer words awaiting approval: drafts creates 02-05 only, reports the problem and exits 1",
    drafts.code === 1 &&
      drafts.writes === planned.length &&
      reported(drafts) &&
      planned.every(
        (draft) => fake.campaignsTitled(draft.title).length === 1,
      ) &&
      layout.drafts
        .filter((draft) => draft.offerOnly)
        .every((draft) => fake.campaignsTitled(draft.title).length === 0),
  );
  const configCheck = await run("config-check");
  const plan = await run("plan");
  const check = await run("check");
  expect(
    "config-check (exit 1), plan and check report the same problem, and check asks for no 06 or 07 draft",
    configCheck.code === 1 &&
      reported(configCheck) &&
      plan.code === 0 &&
      reported(plan) &&
      check.code === 0 &&
      hasFinding(check, "problem", "offer", "still await approval") &&
      !["06", "07"].some((emailId) =>
        hasFinding(check, "problem", emailId, "no draft with its title"),
      ),
  );
}

/**
 * Mailchimp's limit of 10 conditions per segment: with nine sessions the
 * last session's non-buyer segment would need 11, so setup stops before any
 * write, and the guard refuses such a segment outright.
 */
async function segmentLimitScenario(ctx, expect, definition) {
  const fake = createFakeMailchimp();
  for (const name of new Set([
    definition.exclusionTag,
    ...definition.buyerTags,
  ])) {
    fake.seedTag(name);
  }
  const sub = {
    ...ctx,
    env: fakeEnv(fake.settings),
    fetch: fake.fetch,
    definition,
    runStore: memoryRunStore(),
    out: silentOutput(),
  };
  const layout = campaignLayout(definition, {
    names: ctx.mods.timing.EMAIL_NAMES,
  });
  const result = await runStep(sub, fake, "setup", { confirm: true });
  expect(
    `a segment that would need more than ${MAX_SEGMENT_CONDITIONS} conditions stops setup before any write`,
    layout.problems.length > 0 && result.code === 1 && result.writes === 0,
  );
  const { client } = openClient(sub, fake.settings, "setup");
  const tagId = fake.state.segments[0]?.id ?? 1;
  let refused = false;
  try {
    await client.post(`/lists/${fake.settings.audienceId}/segments`, {
      name: "Too many conditions",
      options: {
        match: "all",
        conditions: Array.from({ length: MAX_SEGMENT_CONDITIONS + 1 }, () => ({
          condition_type: "StaticSegment",
          field: "static_segment",
          op: "static_is",
          value: tagId,
        })),
      },
    });
  } catch (error) {
    refused = error instanceof RefusedRequestError;
  }
  expect(
    `the guard refuses a saved segment with more than ${MAX_SEGMENT_CONDITIONS} conditions`,
    refused && fake.state.writes === 0 && fake.state.unexpected.length === 0,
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
  const offerEnds = ctx.mods.campaign.SETTINGS.offerEndsAt;
  const assumed = ctx.definition.approved
    ? ""
    : " (approval assumed for the fake only)";
  const twoSessions = exampleDefinition(ctx, "webinar-2099-01-01", [
    { id: "am", time: "1000" },
    { id: "pm", time: "1900" },
  ]);
  const pendingWords = exampleDefinition(
    ctx,
    "webinar-2099-03-03",
    [{ id: "main", time: "1900" }],
    PENDING_OFFER_WORDS,
  );
  const nineSessions = exampleDefinition(
    ctx,
    "webinar-2099-04-04",
    Array.from({ length: 9 }, (_, index) => ({
      id: `s${index + 1}`,
      time: `${10 + index}00`,
    })),
  );
  const followUp = exampleDefinition(ctx, "webinar-2099-05-05", [
    { id: "main", time: "0800" },
  ]);
  const scenarios = [
    {
      label: `the event in the code, without an offer${assumed}`,
      shown: `${ctx.definition.id}, ${ctx.definition.sessions.length} session(s)`,
      run: () =>
        fakeScenario(ctx, { ...ctx.definition, approved: true }, expect, {
          env: {},
        }),
    },
    {
      label: "a two-session example with an offer",
      shown: `${twoSessions.id}, 2 session(s)`,
      run: () =>
        fakeScenario(ctx, twoSessions, expect, {
          env: { [offerEnds]: "2099-02-03T23:59:00+02:00" },
        }),
    },
    {
      label: `a launch-check rehearsal of the event in the code${assumed}`,
      shown: `${ctx.definition.id}, its first session at its own date and time, no offer`,
      run: () => launchScenario(ctx, expect),
    },
    {
      label:
        "a launch-check rehearsal with an offer: 06 and 07 wait for the replay",
      shown: `${followUp.id}, 1 session(s), an offer`,
      run: () => followUpScenario(ctx, expect, followUp),
    },
    {
      label:
        "an example whose offer words await approval, with an offer deadline",
      shown: `${pendingWords.id}, 1 session(s)`,
      run: () => offerWordsScenario(ctx, expect, pendingWords),
    },
    {
      label: "a nine-session example, against Mailchimp's segment limit",
      shown: `${nineSessions.id}, 9 session(s)`,
      run: () => segmentLimitScenario(ctx, expect, nineSessions),
    },
  ];
  for (const scenario of scenarios) {
    out.line(`${scenario.label}: ${scenario.shown}`);
    try {
      await scenario.run();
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
    case "emails":
      return modeEmails(ctx);
    case "copy-file":
      return modeCopyFile(ctx);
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
 * `modules`, `event` (an event in event.ts's shape: the definition is then
 * campaignFor(event)), `definition` (overrides the definition only) and
 * `paths` ({ templates, emails, copyFile }: local folders and files). The
 * command line always uses EVENT and CAMPAIGN = campaignFor(EVENT).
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
    const event = deps.event ?? mods.event.EVENT;
    const ctx = {
      env,
      out,
      args,
      mods,
      event,
      fetch: deps.fetch,
      now: deps.now ?? (() => new Date()),
      definition:
        deps.definition ??
        (deps.event
          ? mods.campaign.campaignFor(deps.event)
          : mods.campaign.CAMPAIGN),
      runStore: deps.runStore ?? fileRunStore(),
      paths: resolvePaths(deps.paths),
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
