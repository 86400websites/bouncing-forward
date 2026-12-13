import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { compileFunction } from "node:vm";
import { brotliCompressSync, brotliDecompressSync } from "node:zlib";
import ts from "typescript";
import { ownEmailHtml } from "./own-email-fixture.mjs";

// W3 Webinar Manager — unit tests for SPEC-W3 §4: the 004 SQL (static
// shape), manager-store.ts (requests, strict answers, failures, stored
// drafts re-validated), manager-model.ts (every validation rule, W1's own
// check surfacing), event-source.ts (classic identical, manager live,
// dormant and invalid, the cache, outages), the wiring of every entry point
// (static, and in manager mode against a fake store), every manager.ts
// action and view, the server actions' session gate, the manager's pages,
// the copy mirror, and a final leak check.
//
// Like tests/unit/webinar-report.test.mjs, whose loader is copied here (not
// imported): the real TypeScript sources are transpiled and run with
// injected `process.env`, `fetch` and `console`. Every provider is a fake —
// a model of the 004 functions (and W2's report functions) behind
// PostgREST, Upstash, Mailchimp's member API, and a stand-in for
// mailchimp-manager.ts where an action only needs its answer. No env files,
// no network, no new dependencies; Node 20 compatible. The webinar used here
// is a fixture dated 2099, so nothing depends on event.ts's current words.
//
// The last test reads every answer, page and log line produced in this file
// and fails on the report password, a secret, the store key, the limiter
// token, the Mailchimp key, a person code or the whole Zoom link. The
// private manager page shows the Zoom link to the owner (to edit it), so its
// pages and views are checked for secrets only.

const require = createRequire(import.meta.url);
const SRC = new URL("../../src/", import.meta.url);
const ROOT = new URL("../../", import.meta.url);
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

// ── Loader (copied from tests/unit/webinar-report.test.mjs) ────────────────

function resolveSource(spec, fromUrl) {
  let base = null;
  if (spec.startsWith("@/")) base = new URL(spec.slice(2), SRC);
  else if (spec.startsWith("./") || spec.startsWith("../")) {
    base = new URL(spec, fromUrl);
  }
  if (!base) return null;
  for (const ext of [".ts", ".tsx", "/index.ts"]) {
    const candidate = new URL(base.href + ext);
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

/** Every public answer, page and action result produced here (leak check). */
const OUTPUTS = [];
/** The private manager's views and page: they show the Zoom link to the owner. */
const PRIVATE = [];
/** Every line the modules logged here (leak check). */
const LOGS = [];

const toLogs = (...args) => {
  LOGS.push(args.map(String).join(" "));
};
const logged = {
  log: toLogs,
  info: toLogs,
  warn: toLogs,
  error: toLogs,
  debug: toLogs,
};

/** Each source is transpiled once per run (the files never change mid-run). */
const transpiled = new Map();

/** A fresh module graph per call (module-level state never leaks between tests). */
function loader({ env = {}, fetch, mocks = {}, console: con = logged } = {}) {
  const cache = new Map();
  const load = (url) => {
    if (cache.has(url.href)) return cache.get(url.href).exports;
    let output = transpiled.get(url.href);
    if (output === undefined) {
      output = ts.transpileModule(readFileSync(url, "utf8"), {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
          jsx: ts.JsxEmit.ReactJSX,
          esModuleInterop: true,
        },
      }).outputText;
      transpiled.set(url.href, output);
    }
    const mod = { exports: {} };
    cache.set(url.href, mod);
    compileFunction(output, [
      "require",
      "module",
      "exports",
      "process",
      "fetch",
      "console",
    ])(
      (id) => {
        if (Object.prototype.hasOwnProperty.call(mocks, id)) return mocks[id];
        const target = resolveSource(id, url);
        if (target) return load(target);
        assert.ok(
          !id.startsWith("@/") && !id.startsWith("."),
          `Unresolved import ${id}`,
        );
        return require(id);
      },
      mod,
      mod.exports,
      { env },
      fetch ??
        (() => {
          throw new Error("Unexpected network request");
        }),
      con,
    );
    return mod.exports;
  };
  return (path) => load(new URL(path, SRC));
}

// ── Helpers ─────────────────────────────────────────────────────────────────

/** A console a test can read; every line also joins LOGS. */
function capture() {
  const lines = [];
  const push = (...args) => {
    const line = args.map(String).join(" ");
    lines.push(line);
    LOGS.push(line);
  };
  return {
    lines,
    console: { log: push, info: push, warn: push, error: push, debug: push },
  };
}

/**
 * A response as plain data; kept for the leak check. A join redirect's
 * Location is the meeting address by design, so `meeting` leaves it out of
 * the record (the test checks it itself).
 */
async function snap(response, { meeting = false } = {}) {
  const out = {
    status: response.status,
    headers: [...response.headers],
    location: response.headers.get("location"),
    setCookie: response.headers.getSetCookie(),
    body: await response.text(),
  };
  OUTPUTS.push(
    JSON.stringify(
      meeting
        ? {
            ...out,
            headers: out.headers.filter(([key]) => key !== "location"),
            location: null,
          }
        : out,
    ),
  );
  return out;
}

function header(out, name) {
  const found = out.headers.find(([key]) => key === name);
  return found ? found[1] : null;
}

const sourceText = (path) => readFileSync(new URL(path, SRC), "utf8");

/** The module as JavaScript without comments or types (type imports erased). */
const codeOnly = (path) =>
  ts.transpileModule(sourceText(path), {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.Preserve,
      removeComments: true,
    },
  }).outputText;

/** Module specifiers of `import … from "x"`, `export … from "x"` and `import "x"`. */
function valueImports(code) {
  const found = [];
  const re =
    /(?:^|\n)\s*(?:(?:import|export)\b[^"';]*?\bfrom\s*["']([^"']+)["']|import\s*["']([^"']+)["'])/g;
  let m;
  while ((m = re.exec(code))) found.push(m[1] ?? m[2]);
  return found;
}

/** Every .ts and .tsx file under a directory URL (ending in "/"). */
function sourceFiles(dir) {
  const found = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      found.push(...sourceFiles(new URL(`${entry.name}/`, dir)));
    } else if (/\.tsx?$/.test(entry.name)) {
      found.push(new URL(entry.name, dir));
    }
  }
  return found;
}

/** The project modules a file loads at run time (type-only imports erased). */
function runtimeGraph(entry) {
  const seen = new Map();
  const visit = (url) => {
    if (seen.has(url.href)) return;
    seen.set(url.href, url);
    const code = ts.transpileModule(readFileSync(url, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.Preserve,
        removeComments: true,
      },
    }).outputText;
    for (const spec of valueImports(code)) {
      const target = resolveSource(spec, url);
      if (target) visit(target);
    }
  };
  visit(entry);
  return [...seen.values()];
}

const USE_CLIENT = /^(?:\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*["']use client["']/;

const clone = (value) => JSON.parse(JSON.stringify(value));

function deepFreeze(value) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const inner of Object.values(value)) deepFreeze(inner);
  }
  return value;
}

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Text of rendered HTML, for word checks. */
const textOf = (html) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ");

/** A start tag with every given attribute, in any order. */
function hasTag(html, tag, attrs) {
  const tags = html.match(new RegExp(`<${tag}(?=[\\s/>])[^>]*>`, "gi")) ?? [];
  return tags.some((found) =>
    Object.entries(attrs).every(([name, value]) =>
      found
        .toLowerCase()
        .includes(` ${name.toLowerCase()}="${value.toLowerCase()}"`),
    ),
  );
}

// ── Fixtures (made-up values; never a real account) ────────────────────────

const SITE = "https://www.bouncing-forward.com";
const HOST = "www.bouncing-forward.com";
const REF = "abcdefghijklmnopqrst"; // 20 × a-z0-9
const STORE_URL = `https://${REF}.supabase.co`;
const STORE_KEY = `sb_secret_w3_${"k".repeat(30)}`;
const STORE = { origin: STORE_URL, key: STORE_KEY };
const PASSWORD = "w3 manager report password";
const SECRET = `w3-unit-secret-${"s".repeat(40)}`;
const LIMITER_URL = "https://w3-unit.upstash.io";
const LIMITER_TOKEN = "w3-limiter-token-0123456789";
const MAILCHIMP_KEY = "w3-unit-key-us6";
/** The manager webinar's shared Zoom link: server-only, never in a public answer or a log. */
const ZOOM_NUMBER = "98765432101";
const ZOOM_PASS = "W3zoomPass";
const ZOOM = `https://us06web.zoom.us/j/${ZOOM_NUMBER}?pwd=${ZOOM_PASS}`;
/** The classic BF_WEBINAR_ZOOM_URL: manager mode must ignore it. */
const CLASSIC_ZOOM = "https://zoom.us/j/55501234567?pwd=ClassicPass";
const HOUR = 3_600_000;
/** Mon 5 Jan 2099 08:00 SAST: two days before the fixture webinar. */
const NOW = new Date("2099-01-05T06:00:00.000Z");

const REPORT_ENV = {
  BF_REPORT_PASSWORD: PASSWORD,
  BF_REPORT_SECRET: SECRET,
  NEXT_PUBLIC_SUPABASE_URL: STORE_URL,
  SUPABASE_SECRET_KEY: STORE_KEY,
  NEXT_PUBLIC_SITE_URL: SITE,
};
const LIMITER_ENV = {
  UPSTASH_REDIS_REST_URL: LIMITER_URL,
  UPSTASH_REDIS_REST_TOKEN: LIMITER_TOKEN,
};
const MAILCHIMP_ENV = {
  MAILCHIMP_API_KEY: MAILCHIMP_KEY,
  MAILCHIMP_AUDIENCE_ID: "aud1",
};

/** The fixture webinar's words (plain words: no placeholder, no control character). */
const WORDS = {
  page: {
    eyebrow: "Free live webinar · Bouncing Forward",
    headline: "A manager test headline for one calm hour",
    subheadline:
      "A free 60-minute live conversation, and a simple way to start putting some of it down.",
    host: "Heather Meyer",
    hostLine: "Hosted by Heather Meyer",
    getHeading: "What you’ll get",
    get: [
      "One honest hour, live with Heather.",
      "A five-line plan you can start the same evening.",
      "The replay in your inbox the next morning.",
    ],
    coverHeading: "What we’ll cover",
    cover: [
      "Why “I’m fine” becomes the hardest sentence to say.",
      "The four steps: accept, reflect, set goals, take action.",
      "One small step for the week ahead.",
    ],
    formHeading: "Save your free seat",
    submit: "Save my free seat",
    closingHeading: "Ready when you are.",
    closingBody: "One hour. Camera off if you like. Bring a pen.",
  },
  offer: {
    heading: "Take the whole journey with you",
    body: "The Book Package gives you the book, the workbook and more, for life.",
    cta: "See the Book Package →",
  },
};

/** event.ts's shape for the fixture: Wed 7 Jan 2099, 08:00 SAST, one hour. */
const EVENT_FX = deepFreeze({
  approved: true,
  id: "webinar-2099-01-07",
  durationMinutes: 60,
  meetingMode: "join",
  sessions: [{ id: "main", time: "0800" }],
  page: WORDS.page,
  offer: { ...WORDS.offer, href: "/premium" },
});
/** The fixture's classic settings (what "bring in" copies). */
const FX_SETTINGS = {
  BF_WEBINAR_STARTS_AT: "2099-01-07T08:00:00+02:00",
  BF_WEBINAR_ZOOM_URL: ZOOM,
  BF_WEBINAR_OFFER_ENDS_AT: "2099-01-13T23:59:00+02:00",
};
/** Classic BF_WEBINAR_* values that manager mode must ignore, every one. */
const CLASSIC_SETTINGS = {
  BF_WEBINAR_STARTS_AT: "2099-03-04T19:00:00+02:00",
  BF_WEBINAR_ZOOM_URL: CLASSIC_ZOOM,
  BF_WEBINAR_REPLAY_URL: "https://www.youtube.com/watch?v=classicReplay",
  BF_WEBINAR_OFFER_ENDS_AT: "2099-03-10T23:59:00+02:00",
  BF_WEBINAR_OFFER_CODE: "CLASSIC77",
  BF_WEBINAR_STARTS_AT_PM: "2099-03-04T21:00:00+02:00",
  BF_WEBINAR_ZOOM_URL_PM: CLASSIC_ZOOM,
  BF_WEBINAR_SOMETHING_NEW: "x",
};
/** Manager mode for event-source and the routes: the classic values are present and ignored. */
const MANAGER_ENV = {
  ...REPORT_ENV,
  ...LIMITER_ENV,
  ...CLASSIC_SETTINGS,
  BF_WEBINAR_MANAGER: " On ",
};
/** The manager's actions on the live site: manager mode, Mailchimp allowed. */
const FULL_ENV = {
  ...REPORT_ENV,
  ...FX_SETTINGS,
  ...MAILCHIMP_ENV,
  BF_WEBINAR_MANAGER: " On ",
  VERCEL_ENV: "production",
};

const L0 = loader();
const model = L0("lib/webinar-campaign/manager-model.ts");
const storeLib = L0("lib/webinar-campaign/manager-store.ts");
const config = L0("lib/webinar-campaign/config.ts");
const { campaignFor, CAMPAIGN, SETTINGS } = L0(
  "lib/webinar-campaign/campaign.ts",
);
const { EVENT } = L0("lib/webinar-campaign/event.ts");
const reportCrypto = L0("lib/webinar-campaign/report-crypto.ts");
const { MANAGER_COPY, SEAT_PREVIEW_NOTE } = L0(
  "lib/webinar-campaign/manager-copy.ts",
);
const { COPY, fill } = L0("lib/webinar-campaign/copy.ts");
const realMailchimp = L0("lib/webinar-campaign/mailchimp-manager.ts");

/** The fixture as a manager draft (draftFromEvent of the fixture and its settings). */
const DRAFT = deepFreeze(model.draftFromEvent(EVENT_FX, FX_SETTINGS));
const DRAFT_ID = "webinar-2099-01-07";
const SEAT_TAG = "webinar-2099-01-07-0800";
const NEXT_ID = "webinar-2099-02-03";

const withDraft = (change, base = DRAFT) => {
  const draft = clone(base);
  change(draft);
  return draft;
};
/** validateDraft's problems (none: []); every answer joins the leak check. */
const problemsOf = (draft, now = NOW) => {
  const result = model.validateDraft(draft, now);
  OUTPUTS.push(JSON.stringify(result.ok ? { ok: true } : result));
  return result.ok ? [] : result.problems;
};
const fieldsOf = (draft) => problemsOf(draft).map((p) => p.field);

const sessionToken = (when = NOW, password = PASSWORD, secret = SECRET) =>
  reportCrypto.issueSession(secret, password, when);
const cookieHeader = (token = sessionToken()) =>
  `${reportCrypto.SESSION_COOKIE}=${token}`;
/** The pages use the real clock, so their sessions are issued now. */
const liveCookie = () => cookieHeader(sessionToken(new Date()));

/** Every address submitted anywhere in this file, for the leak check. */
const EMAIL = "Ann@Example.com";
const SUBMITTED = [EMAIL, "ann@example.com"];

/** Instagram's in-app browser: a person, so a visit counts. */
const PERSON_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 340.0.0.22.109";

/** The person code W2 derives (independent implementation, for the leak check). */
function personCode(email, campaignId, secret = SECRET) {
  const key = createHmac("sha256", secret)
    .update("bf-webinar-report:v1:person")
    .digest();
  return createHmac("sha256", key)
    .update(`${campaignId}\n${email.trim().toLowerCase()}`)
    .digest("hex");
}

// ── Fake providers ──────────────────────────────────────────────────────────

const RPC_PREFIX = "/rest/v1/rpc/";
/** The 004 id rule (the SQL tests check it is the table's and the functions'). */
const SQL_EVENT_ID = /^webinar-[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
/** The JSON keys the 004 functions build (the SQL tests read them from the file). */
const LIVE_KEYS = ["event_id", "published", "published_at"];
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
const LIST_KEYS = [
  "event_id",
  "has_published",
  "prepared_at",
  "published_at",
  "updated_at",
  "current",
];
const ZERO_SUMMARY = {
  visits: {},
  registrations: {},
  people: 0,
  marker: "0.0.0.0",
};

/** A timestamptz as PostgREST writes it: microseconds and "+00:00". */
const pgStamp = (ms) => new Date(ms).toISOString().replace("Z", "456+00:00");

const isObject = (value) =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * A model of supabase/sql/004_webinar_manager.up.sql behind PostgREST (the
 * eight functions with the tables' rules: the id pattern, a draft's date is
 * its id's, optimistic revisions, publish copies the draft and makes it
 * current, prepared_at set once, switch off), plus W2's summary, reset and
 * the two collection writes. Only the service-role key gets in. A void
 * function answers 204 (or `voidAnswer`: "empty", "null"). `fail(fn, f)`
 * queues one answer `f(body)` (a Response, a promise of one, or a throw).
 */
function fakeStore({
  key = STORE_KEY,
  voidAnswer = "204",
  summaries = {},
} = {}) {
  const events = new Map();
  const state = { current: null, singleton: true, down: false, hang: false };
  const calls = [];
  const visits = [];
  const signups = [];
  const reports = new Map(Object.entries(summaries));
  const queued = new Map();
  let clock = Date.UTC(2099, 0, 4, 6, 0, 0);
  const stamp = () => pgStamp((clock += 1000));
  const json = (body, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  const pgError = (status, code) =>
    json({ code, message: "error", details: null, hint: null }, status);
  const voidReply = () =>
    voidAnswer === "null"
      ? json(null)
      : voidAnswer === "empty"
        ? new Response("", { status: 200 })
        : new Response(null, { status: 204 });
  const goodId = (id) => typeof id === "string" && SQL_EVENT_ID.test(id);
  const goodRevision = (r) => Number.isInteger(r) && r >= 1;
  const dateOf = (id) => id.slice("webinar-".length);
  const rowJson = (row) => ({
    event_id: row.event_id,
    draft: row.draft,
    published: row.published,
    revision: row.revision,
    prepared_at: row.prepared_at,
    published_at: row.published_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
  });
  const fns = {
    webinar_manager_live() {
      const row = state.current === null ? null : events.get(state.current);
      return json(
        row && row.published !== null
          ? {
              event_id: row.event_id,
              published: row.published,
              published_at: row.published_at,
            }
          : null,
      );
    },
    webinar_manager_get({ p_event_id }) {
      const row = events.get(p_event_id);
      return json(row ? rowJson(row) : null);
    },
    webinar_manager_list() {
      const rows = [...events.values()]
        .sort((a, b) =>
          a.event_id < b.event_id ? 1 : a.event_id > b.event_id ? -1 : 0,
        )
        .slice(0, 50);
      return json(
        rows.map((row) => ({
          event_id: row.event_id,
          has_published: row.published !== null,
          prepared_at: row.prepared_at,
          published_at: row.published_at,
          updated_at: row.updated_at,
          current: row.event_id === state.current,
        })),
      );
    },
    webinar_manager_create({ p_event_id, p_draft }) {
      if (!goodId(p_event_id) || !isObject(p_draft)) {
        return pgError(400, "22023");
      }
      if (p_draft.date !== dateOf(p_event_id)) return pgError(400, "23514");
      if (events.has(p_event_id)) return json({ result: "exists" });
      const at = stamp();
      events.set(p_event_id, {
        event_id: p_event_id,
        draft: clone(p_draft),
        published: null,
        revision: 1,
        prepared_at: null,
        published_at: null,
        created_at: at,
        updated_at: at,
      });
      return json({ result: "created", revision: 1 });
    },
    webinar_manager_save({ p_event_id, p_draft, p_revision }) {
      if (!goodId(p_event_id) || !isObject(p_draft)) {
        return pgError(400, "22023");
      }
      if (!goodRevision(p_revision)) return pgError(400, "22023");
      const row = events.get(p_event_id);
      if (!row) return json({ result: "missing" });
      if (row.revision !== p_revision) return json({ result: "stale" });
      // 004: once prepared, another start time is refused (nothing changes).
      if (row.prepared_at !== null && p_draft.time !== row.draft.time) {
        return json({ result: "locked" });
      }
      if (p_draft.date !== dateOf(p_event_id)) return pgError(400, "23514");
      row.draft = clone(p_draft);
      row.revision += 1;
      row.updated_at = stamp();
      return json({ result: "saved", revision: row.revision });
    },
    webinar_manager_publish({ p_event_id, p_revision }) {
      if (!goodId(p_event_id) || !goodRevision(p_revision)) {
        return pgError(400, "22023");
      }
      const row = events.get(p_event_id);
      if (!row) return json({ result: "missing" });
      if (row.revision !== p_revision) return json({ result: "stale" });
      if (!state.singleton) return pgError(500, "P0002");
      row.published = clone(row.draft);
      row.published_at = stamp();
      row.updated_at = row.published_at;
      state.current = p_event_id;
      return json({ result: "published" });
    },
    webinar_manager_mark_prepared({ p_event_id, p_revision }) {
      if (!goodId(p_event_id) || !goodRevision(p_revision)) {
        return pgError(400, "22023");
      }
      const row = events.get(p_event_id);
      if (!row) return json({ result: "missing" });
      if (row.revision !== p_revision) return json({ result: "stale" });
      if (row.prepared_at === null) {
        row.prepared_at = stamp();
        row.updated_at = row.prepared_at;
      }
      return json({ result: "marked" });
    },
    webinar_manager_switch_off() {
      if (!state.singleton) return pgError(500, "P0002");
      state.current = null;
      return voidReply();
    },
    webinar_report_summary({ p_campaign }) {
      return json(reports.get(p_campaign) ?? ZERO_SUMMARY);
    },
    webinar_report_reset({ p_campaign, p_marker }) {
      const found = reports.get(p_campaign);
      if ((found ? found.marker : ZERO_SUMMARY.marker) !== p_marker) {
        return json({ result: "stale" });
      }
      reports.delete(p_campaign);
      const visitCount = found
        ? Object.values(found.visits).reduce((a, b) => a + b, 0)
        : 0;
      return json({
        result: "reset",
        visits: visitCount,
        people: found ? found.people : 0,
      });
    },
    webinar_report_add_visit(body) {
      visits.push(body);
      return new Response(null, { status: 204 });
    },
    webinar_report_add_signup(body) {
      signups.push(body);
      return new Response(null, { status: 204 });
    },
  };
  const answer = (fn, body) => fns[fn](body ?? {});
  const handle = async (url, init = {}) => {
    const path = new URL(String(url)).pathname;
    const fn = path.startsWith(RPC_PREFIX)
      ? path.slice(RPC_PREFIX.length)
      : null;
    let body;
    try {
      body = typeof init.body === "string" ? JSON.parse(init.body) : undefined;
    } catch {
      body = undefined;
    }
    calls.push({ url: String(url), fn, body, init });
    if (state.hang) {
      return new Promise((resolve, reject) => {
        init.signal?.addEventListener("abort", () =>
          reject(new DOMException("aborted", "AbortError")),
        );
      });
    }
    const waiting = queued.get(fn);
    if (waiting && waiting.length > 0) return waiting.shift()(body);
    if (state.down) return new Response("upstream body", { status: 503 });
    const headers = new Headers(init.headers);
    if (
      headers.get("apikey") !== key ||
      headers.get("authorization") !== `Bearer ${key}`
    ) {
      return json({ message: "Invalid API key" }, 401);
    }
    if (
      init.method !== "POST" ||
      fn === null ||
      !Object.prototype.hasOwnProperty.call(fns, fn)
    ) {
      return json({ code: "PGRST202", message: "not found" }, 404);
    }
    return answer(fn, body);
  };
  /** A webinar created with `draft` (revision 1), optionally published and prepared. */
  function seed(draft, { publish = true, prepared = false } = {}) {
    const id = `webinar-${draft.date}`;
    fns.webinar_manager_create({ p_event_id: id, p_draft: clone(draft) });
    if (publish) fns.webinar_manager_publish({ p_event_id: id, p_revision: 1 });
    if (prepared) {
      fns.webinar_manager_mark_prepared({ p_event_id: id, p_revision: 1 });
    }
    return id;
  }
  const WRITES = new Set([
    "webinar_manager_create",
    "webinar_manager_save",
    "webinar_manager_publish",
    "webinar_manager_mark_prepared",
    "webinar_manager_switch_off",
    "webinar_report_reset",
  ]);
  return {
    calls,
    events,
    state,
    visits,
    signups,
    reports,
    handle,
    answer,
    seed,
    fail(fn, respond) {
      if (!queued.has(fn)) queued.set(fn, []);
      queued.get(fn).push(respond);
    },
    fns: () => calls.map((call) => call.fn),
    count: (fn) => calls.filter((call) => call.fn === fn).length,
    writes: () => calls.filter((call) => WRITES.has(call.fn)).map((c) => c.fn),
  };
}

/** Upstash REST fake: fixed windows with expiries, per-key counters (W2's). */
function fakeUpstash() {
  const keys = new Map();
  const calls = [];
  const handle = async (url, init) => {
    const commands = JSON.parse(init.body);
    calls.push(commands);
    const now = Date.now();
    const results = commands.map(([op, name, ...args]) => {
      const entry = keys.get(name);
      const live = entry && (entry.expiresAt === null || entry.expiresAt > now);
      if (!live) keys.delete(name);
      if (op === "SET") {
        if (live) return { result: null };
        keys.set(name, { count: 0, expiresAt: now + Number(args[2]) });
        return { result: "OK" };
      }
      if (op === "INCR") {
        const current = keys.get(name) ?? { count: 0, expiresAt: null };
        current.count += 1;
        keys.set(name, current);
        return { result: current.count };
      }
      if (op === "PTTL") {
        const current = keys.get(name);
        if (!current) return { result: -2 };
        return {
          result: current.expiresAt === null ? -1 : current.expiresAt - now,
        };
      }
      if (op === "PEXPIRE") {
        const current = keys.get(name);
        if (!current) return { result: 0 };
        current.expiresAt = now + Number(args[0]);
        return { result: 1 };
      }
      return { error: `unknown ${op}` };
    });
    return Response.json(results);
  };
  return { keys, calls, handle, names: () => calls.flat().map((c) => c[1]) };
}

/** Mailchimp's member API (W2's fake): members by hash, with status and tags. */
function fakeMailchimp() {
  const store = new Map();
  const calls = [];
  const handle = async (url, init = {}) => {
    const method = init.method ?? "GET";
    const path = new URL(String(url)).pathname.replace("/3.0/lists/aud1", "");
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ method, path, body });
    const hash = path.match(/\/members\/([0-9a-f]{32})/)?.[1];
    if (method === "GET") {
      const member = store.get(hash);
      if (!member) {
        return Response.json({ title: "Resource Not Found" }, { status: 404 });
      }
      return Response.json({
        status: member.status,
        tags: member.tags.map((name) => ({ id: 1, name })),
        merge_fields: member.merge_fields,
      });
    }
    if (method === "POST" && path === "/members") {
      const created = createHashFor(body.email_address);
      if (store.has(created)) {
        return Response.json(
          { title: "Member Exists", detail: "exists" },
          { status: 400 },
        );
      }
      store.set(created, {
        status: body.status,
        tags: [...(body.tags ?? [])],
        merge_fields: body.merge_fields ?? {},
      });
      return Response.json({ status: body.status });
    }
    if (method === "PUT") {
      const member = store.get(hash) ?? {
        status: body.status_if_new,
        tags: [],
        merge_fields: {},
      };
      if (body.status) member.status = body.status;
      member.merge_fields = {
        ...member.merge_fields,
        ...(body.merge_fields ?? {}),
      };
      store.set(hash, member);
      return Response.json({ status: member.status });
    }
    if (method === "POST" && path.endsWith("/tags")) {
      const member = store.get(hash);
      if (!member) {
        return Response.json({ title: "Resource Not Found" }, { status: 404 });
      }
      for (const tag of body.tags) {
        if (tag.status === "active" && !member.tags.includes(tag.name)) {
          member.tags.push(tag.name);
        }
        if (tag.status === "inactive") {
          member.tags = member.tags.filter((t) => t !== tag.name);
        }
      }
      return new Response(null, { status: 204 });
    }
    return Response.json({ title: "Unexpected" }, { status: 500 });
  };
  return { store, calls, handle };
}

function createHashFor(email) {
  return require("node:crypto")
    .createHash("md5")
    .update(email.trim().toLowerCase())
    .digest("hex");
}

/** One fetch for every provider, by host; anything else is refused and recorded. */
function providers({
  store = fakeStore(),
  upstash = fakeUpstash(),
  mailchimp = fakeMailchimp(),
} = {}) {
  const strangers = [];
  const fetch = async (url, init) => {
    const host = new URL(String(url)).hostname;
    if (host.endsWith(".supabase.co")) return store.handle(url, init);
    if (host.endsWith(".upstash.io")) return upstash.handle(url, init);
    if (host.endsWith(".api.mailchimp.com")) return mailchimp.handle(url, init);
    strangers.push(String(url));
    throw new TypeError("unexpected host");
  };
  return { store, upstash, mailchimp, fetch, strangers };
}

/**
 * mailchimp-manager.ts with its four operations replaced by recorders (the
 * rest, availability rule included, is the real module). Its own tests live
 * elsewhere; the manager's actions only need its answers.
 */
function fakeMailchimpModule(order) {
  const calls = [];
  const report = (operation, extra = {}) => ({
    operation,
    outcome: "done",
    ok: true,
    steps: [{ level: "ok", text: `${operation}: as planned` }],
    writes: 0,
    ...extra,
  });
  const record = (op, args) => {
    calls.push({ op, ...args });
    order.push(`mc:${op}`);
  };
  return {
    calls,
    module: {
      ...realMailchimp,
      async prepare(event, settings, deps) {
        record("prepare", { event, settings, deps });
        return report("prepare", { writes: 6 });
      },
      async schedule(event, settings, deps, now) {
        record("schedule", { event, settings, deps, now });
        return report("schedule");
      },
      async unschedule(event, settings, deps, ids) {
        record("unschedule", { event, settings, deps, ids });
        return report("unschedule");
      },
      async status(event, settings, deps) {
        record("status", { event, settings, deps });
        return report("status", {
          emails: [
            {
              id: "02",
              status: "schedule",
              sendAt: new Date("2099-01-06T06:00:00Z"),
              plannedAt: new Date("2099-01-06T06:00:00Z"),
              upToDate: true,
              elsewhere: false,
            },
            ...[
              ["03", "save", false],
              ["04", "missing", null],
              ["05", "weird<script>", null],
            ].map(([id, status, upToDate]) => ({
              id,
              status,
              sendAt: null,
              plannedAt: null,
              upToDate,
              elsewhere: false,
            })),
            {
              id: "06",
              status: "schedule",
              sendAt: new Date("2099-01-11T07:00:00Z"),
              plannedAt: new Date("2099-01-11T10:00:00Z"),
              upToDate: true,
              elsewhere: true,
            },
            // Older words, 10 minutes before it goes; its new time is later.
            {
              id: "07",
              status: "schedule",
              sendAt: new Date(NOW.getTime() + 10 * 60_000),
              plannedAt: new Date("2099-01-12T07:00:00Z"),
              upToDate: false,
              elsewhere: true,
            },
          ],
        });
      },
    },
  };
}

// ── §2 the 004 SQL (static) ─────────────────────────────────────────────────

const sqlText = (name) =>
  readFileSync(new URL(`supabase/sql/${name}`, ROOT), "utf8").replace(
    /\r\n/g,
    "\n",
  );
/** The SQL without its comment lines. */
const sqlCode = (name) =>
  sqlText(name)
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("--"))
    .join("\n");
const UP_SQL = "004_webinar_manager.up.sql";
const DOWN_SQL = "004_webinar_manager.down.sql";

/** The spec's eight functions: parameters, return type, language, volatility. */
const SQL_FUNCTIONS = {
  webinar_manager_live: {
    params: [],
    returns: "jsonb",
    language: "sql",
    volatility: "stable",
  },
  webinar_manager_get: {
    params: [["p_event_id", "text"]],
    returns: "jsonb",
    language: "sql",
    volatility: "stable",
  },
  webinar_manager_list: {
    params: [],
    returns: "jsonb",
    language: "sql",
    volatility: "stable",
  },
  webinar_manager_create: {
    params: [
      ["p_event_id", "text"],
      ["p_draft", "jsonb"],
    ],
    returns: "jsonb",
    language: "plpgsql",
    volatility: "volatile",
  },
  webinar_manager_save: {
    params: [
      ["p_event_id", "text"],
      ["p_draft", "jsonb"],
      ["p_revision", "bigint"],
    ],
    returns: "jsonb",
    language: "plpgsql",
    volatility: "volatile",
  },
  webinar_manager_publish: {
    params: [
      ["p_event_id", "text"],
      ["p_revision", "bigint"],
    ],
    returns: "jsonb",
    language: "plpgsql",
    volatility: "volatile",
  },
  webinar_manager_mark_prepared: {
    params: [
      ["p_event_id", "text"],
      ["p_revision", "bigint"],
    ],
    returns: "jsonb",
    language: "plpgsql",
    volatility: "volatile",
  },
  webinar_manager_switch_off: {
    params: [],
    returns: "void",
    language: "plpgsql",
    volatility: "volatile",
  },
};
const sqlSignature = (fn) =>
  `${fn}(${SQL_FUNCTIONS[fn].params.map(([, type]) => type).join(", ")})`;

/** Each "create function" of a file: name, parameters, head and body. */
function declaredFunctions(code) {
  return code
    .split(/(?=create function public\.)/)
    .slice(1)
    .map((chunk) => {
      const open = chunk.indexOf("as $$");
      const start = open + "as $$".length;
      const found = /^create function public\.(\w+)\(([^)]*)\)/.exec(chunk);
      return {
        name: found[1],
        params: found[2]
          .split(",")
          .map((part) => part.trim())
          .filter(Boolean)
          .map((part) => part.split(/\s+/)),
        head: chunk.slice(0, open),
        body: chunk.slice(start, chunk.indexOf("$$;", start)),
      };
    });
}

/** A table's definition, whitespace collapsed. */
function tableBody(code, name) {
  const found = new RegExp(
    `create table public\\.${name} \\(([\\s\\S]*?)\\n\\);`,
  ).exec(code);
  assert.ok(found, `table ${name}`);
  return found[1].replace(/\s+/g, " ").trim();
}

/** The comment block before the first statement. */
function commentHeader(text) {
  const lines = text.split("\n");
  const end = lines.findIndex(
    (line) => line.trim() !== "" && !line.trimStart().startsWith("--"),
  );
  return lines.slice(0, end).join("\n");
}

test("W3 §2 SQL: one transaction; the two tables with the spec's columns, keys and checks; the singleton row; nothing else created", () => {
  const up = sqlCode(UP_SQL);
  assert.equal((up.match(/^begin;$/gm) ?? []).length, 1);
  assert.match(up, /notify pgrst, 'reload schema';\s*commit;\s*$/);
  assert.deepEqual(
    [...up.matchAll(/create table (\S+)/g)].map((m) => m[1]),
    ["public.webinar_manager_events", "public.webinar_manager_current"],
  );
  assert.doesNotMatch(
    up,
    /create (?:or replace )?(?:sequence|view|trigger|policy|extension|schema|index|type|role)\b/i,
  );
  assert.doesNotMatch(up, /alter default privileges/i);
  assert.doesNotMatch(
    up,
    /create or replace/i,
    "a second run must fail, not replace",
  );

  const events = tableBody(up, "webinar_manager_events");
  for (const part of [
    "event_id text primary key constraint webinar_manager_events_id_check check (event_id ~ '",
    "draft jsonb not null constraint webinar_manager_events_draft_size check (pg_column_size(draft) < 65536),",
    "published jsonb constraint webinar_manager_events_published_size check (published is null or pg_column_size(published) < 65536),",
    "revision bigint not null default 1 constraint webinar_manager_events_revision_check check (revision >= 1),",
    "prepared_at timestamptz,",
    "published_at timestamptz,",
    "created_at timestamptz not null default now(),",
    "updated_at timestamptz not null default now(),",
    "check (jsonb_typeof(draft) = 'object' and (draft ->> 'date') is not distinct from substring(event_id from 9))",
    "check (published is null or (jsonb_typeof(published) = 'object' and (published ->> 'date') is not distinct from substring(event_id from 9)))",
    "check ((published is null) = (published_at is null))",
  ]) {
    assert.ok(events.includes(part), part);
  }
  // SQL's substring is 1-based: "from 9" is the date after "webinar-".
  assert.equal("webinar-".length + 1, 9);
  assert.equal(DRAFT_ID.substring(9 - 1), DRAFT.date);
  // One id rule everywhere: the table's, each writer's, the store's.
  const tableRule = /\bevent_id ~ '([^']+)'/.exec(up)[1];
  const writerRules = [...up.matchAll(/p_event_id !~ '([^']+)'/g)].map(
    (m) => m[1],
  );
  assert.equal(writerRules.length, 4, "create, save, publish, mark_prepared");
  for (const rule of writerRules) assert.equal(rule, tableRule);
  assert.equal(storeLib.MANAGER_EVENT_ID_PATTERN.source, tableRule);
  const sql = new RegExp(tableRule);
  for (const id of [
    DRAFT_ID,
    "webinar-2026-12-04",
    "webinar-2099-1-07",
    "Webinar-2099-01-07",
    " webinar-2099-01-07",
    "webinar-2099-01-07 ",
    "webinar-2099-01-07-0800",
    "webinar-209a-01-07",
    "webinar-٢٠٩٩-01-07",
    "",
  ]) {
    assert.equal(sql.test(id), SQL_EVENT_ID.test(id), id);
    assert.equal(
      storeLib.MANAGER_EVENT_ID_PATTERN.test(id),
      SQL_EVENT_ID.test(id),
      id,
    );
  }

  const current = tableBody(up, "webinar_manager_current");
  for (const part of [
    "singleton boolean primary key default true constraint webinar_manager_current_singleton_check check (singleton),",
    "event_id text references public.webinar_manager_events (event_id),",
    "updated_at timestamptz not null default now()",
  ]) {
    assert.ok(current.includes(part), part);
  }
  assert.match(
    up,
    /insert into public\.webinar_manager_current \(singleton, event_id\)\s+values \(true, null\);/,
  );
  // Every name is qualified (constraint names aside); strings set apart.
  const stripped = up.replace(/'(?:[^']|'')*'/g, "''");
  for (const found of stripped.matchAll(/\bwebinar_manager_\w+/g)) {
    const before = stripped.slice(Math.max(0, found.index - 24), found.index);
    assert.ok(
      before.endsWith("public.") || /constraint\s+$/.test(before),
      `unqualified ${found[0]}`,
    );
  }
});

test("W3 §2 SQL: RLS on with no policy; every right taken from PUBLIC, anon and authenticated; service_role gets only what the functions use (no delete)", () => {
  const up = sqlCode(UP_SQL);
  for (const table of ["webinar_manager_events", "webinar_manager_current"]) {
    assert.match(
      up,
      new RegExp(`alter table public\\.${table} enable row level security;`),
    );
  }
  assert.doesNotMatch(up, /create policy/i, "no policies");
  assert.doesNotMatch(up, /disable row level security|no force/i);
  assert.match(
    up,
    /revoke all on table public\.webinar_manager_events, public\.webinar_manager_current\s+from public, anon, authenticated, service_role;/,
  );
  const grants = [...up.matchAll(/\bgrant ([^;]*?)\s+to ([a-z_, ]+);/g)].map(
    (m) => [m[1].replace(/\s+/g, " ").trim(), m[2].trim()],
  );
  assert.equal(grants.length, 3);
  assert.ok(
    grants.every(([, to]) => to === "service_role"),
    grants.map(([, to]) => to).join(" | "),
  );
  assert.deepEqual(
    grants.filter(([what]) => what.includes(" on table ")).map(([w]) => w),
    [
      "select, insert, update on table public.webinar_manager_events",
      "select, update on table public.webinar_manager_current",
    ],
  );
  for (const [what] of grants) {
    assert.doesNotMatch(
      what,
      /\b(delete|truncate|all|references|trigger|usage)\b/,
      what,
    );
  }
  assert.doesNotMatch(up, /security definer/i);
  assert.doesNotMatch(up, /\bto (?:public|anon|authenticated)\b/);
});

test("W3 §2 SQL: exactly the eight RPCs, each SECURITY INVOKER with an empty search_path and qualified tables; the store sends exactly their parameters; EXECUTE for service_role only; every object commented", async () => {
  const up = sqlCode(UP_SQL);
  const declared = declaredFunctions(up);
  assert.deepEqual(
    declared.map((fn) => fn.name),
    Object.keys(SQL_FUNCTIONS),
  );
  for (const fn of declared) {
    const spec = SQL_FUNCTIONS[fn.name];
    assert.deepEqual(fn.params, spec.params, fn.name);
    assert.match(fn.head, new RegExp(`returns ${spec.returns}\\b`), fn.name);
    assert.match(fn.head, new RegExp(`language ${spec.language}\\b`), fn.name);
    assert.match(fn.head, new RegExp(`\\b${spec.volatility}\\b`), fn.name);
    assert.match(fn.head, /security invoker/, fn.name);
    assert.match(fn.head, /set search_path = ''/, fn.name);
    assert.doesNotMatch(fn.head, /security definer/i, fn.name);
    const relations = [
      ...fn.body.matchAll(
        /\b(?:from|join|update|insert into)\s+([a-z_][\w.]*)/g,
      ),
    ].map((m) => m[1]);
    assert.ok(relations.length > 0, `${fn.name} reads or writes a table`);
    for (const relation of relations) {
      assert.match(
        relation,
        /^public\.webinar_manager_(?:events|current)$/,
        `${fn.name}: ${relation}`,
      );
    }
  }
  // What the store really sends, function by function.
  const db = fakeStore();
  const d = { store: STORE, fetch: db.handle };
  await storeLib.readLive(d);
  await storeLib.readEvent(d, DRAFT_ID);
  await storeLib.listEvents(d);
  await storeLib.createEvent(d, DRAFT_ID, DRAFT);
  await storeLib.saveDraft(d, DRAFT_ID, DRAFT, 1);
  await storeLib.publishEvent(d, DRAFT_ID, 2);
  await storeLib.markPrepared(d, DRAFT_ID, 2);
  await storeLib.switchOff(d);
  assert.deepEqual(db.fns(), Object.keys(SQL_FUNCTIONS));
  for (const call of db.calls) {
    assert.deepEqual(
      Object.keys(call.body),
      SQL_FUNCTIONS[call.fn].params.map(([name]) => name),
      `${call.fn}: the store's keys are the SQL's parameters`,
    );
  }
  // EXECUTE: taken from everyone, given to service_role, for exactly these.
  const signatures = Object.keys(SQL_FUNCTIONS).map(sqlSignature);
  const listed = (re) => {
    const found = re.exec(up);
    assert.ok(found, String(re));
    return [
      ...found[1].matchAll(/public\.(webinar_manager_\w+\([^)]*\))/g),
    ].map((m) => m[1]);
  };
  assert.deepEqual(
    listed(
      /revoke execute on function([^;]*)from public, anon, authenticated;/,
    ),
    signatures,
  );
  assert.deepEqual(
    listed(/grant execute on function([^;]*)to service_role;/),
    signatures,
  );
  for (const signature of signatures) {
    assert.ok(
      up.includes(`comment on function public.${signature} is`),
      `comment on ${signature}`,
    );
  }
  for (const table of ["webinar_manager_events", "webinar_manager_current"]) {
    assert.ok(up.includes(`comment on table public.${table} is`), table);
  }
});

test("W3 §2 SQL: the functions' JSON is exactly what the store accepts; revisions, publish, the set-once prepare, switch off and the 50 newest", async () => {
  const up = sqlCode(UP_SQL);
  const bodies = Object.fromEntries(
    declaredFunctions(up).map((fn) => [fn.name, fn.body]),
  );
  const keysOf = (body) =>
    [...body.matchAll(/'([a-z_]+)',\s+[a-z(]/g)].map((m) => m[1]);
  assert.deepEqual(keysOf(bodies.webinar_manager_live), LIVE_KEYS);
  assert.deepEqual(keysOf(bodies.webinar_manager_get), ROW_KEYS);
  assert.deepEqual(keysOf(bodies.webinar_manager_list), LIST_KEYS);
  const resultsOf = (body) =>
    [
      ...body.matchAll(
        /jsonb_build_object\('result', '(\w+)'(, 'revision', v_revision)?\)/g,
      ),
    ]
      .map((m) => m[1] + (m[2] ? "+revision" : ""))
      .sort();
  assert.deepEqual(resultsOf(bodies.webinar_manager_create), [
    "created+revision",
    "exists",
  ]);
  assert.deepEqual(resultsOf(bodies.webinar_manager_save), [
    "locked",
    "missing",
    "saved+revision",
    "stale",
  ]);
  assert.deepEqual(resultsOf(bodies.webinar_manager_mark_prepared), [
    "marked",
    "missing",
    "stale",
  ]);
  assert.deepEqual(resultsOf(bodies.webinar_manager_publish), [
    "missing",
    "published",
    "stale",
  ]);
  assert.match(
    bodies.webinar_manager_live,
    /where c\.singleton\s+and e\.published is not null/,
  );
  assert.equal(
    Number(/limit (\d+)/.exec(bodies.webinar_manager_list)[1]),
    storeLib.MAX_LISTED_EVENTS,
  );
  assert.equal(storeLib.MAX_LISTED_EVENTS, 50);
  assert.equal(
    (bodies.webinar_manager_list.match(/order by \w\.event_id desc/g) ?? [])
      .length,
    2,
    "newest (latest date) first, in the page and in the answer",
  );
  assert.match(bodies.webinar_manager_list, /'\[\]'::jsonb/);
  assert.match(
    bodies.webinar_manager_create,
    /on conflict \(event_id\) do nothing/,
  );
  for (const fn of [
    "webinar_manager_save",
    "webinar_manager_publish",
    "webinar_manager_mark_prepared",
  ]) {
    assert.match(
      bodies[fn],
      /where event_id = p_event_id\s+and revision = p_revision/,
      fn,
    );
  }
  // The start-time lock, in the same statement as the revision check.
  assert.match(
    bodies.webinar_manager_save,
    /and revision = p_revision\s+and \(prepared_at is null\s+or \(p_draft -> 'time'\) is not distinct from \(draft -> 'time'\)\)\s+returning revision into v_revision/,
  );
  assert.match(bodies.webinar_manager_save, /revision = revision \+ 1/);
  assert.doesNotMatch(bodies.webinar_manager_publish, /revision = revision/);
  assert.match(
    bodies.webinar_manager_publish,
    /set published = draft,\s+published_at = now\(\)/,
  );
  assert.match(
    bodies.webinar_manager_publish,
    /update public\.webinar_manager_current\s+set event_id = p_event_id/,
  );
  assert.match(
    bodies.webinar_manager_mark_prepared,
    /set prepared_at = coalesce\(prepared_at, now\(\)\)/,
  );
  assert.doesNotMatch(
    bodies.webinar_manager_mark_prepared,
    /revision = revision/,
    "marking never changes the draft's revision",
  );
  assert.match(
    bodies.webinar_manager_switch_off,
    /update public\.webinar_manager_current\s+set event_id = null/,
  );
  assert.doesNotMatch(up, /\bdelete from\b/i, "nothing ever deletes a webinar");

  // The store takes exactly these keys: one fewer or one more fails.
  const published = model.validateDraft(DRAFT, NOW).draft;
  const at = "2099-01-04T06:00:01.000456+00:00";
  const values = {
    event_id: DRAFT_ID,
    published,
    published_at: at,
    draft: published,
    revision: 1,
    prepared_at: null,
    created_at: at,
    updated_at: at,
    has_published: true,
    current: true,
  };
  const pick = (keys) => Object.fromEntries(keys.map((k) => [k, values[k]]));
  const reads = [
    [LIVE_KEYS, (f) => storeLib.readLive(f)],
    [ROW_KEYS, (f) => storeLib.readEvent(f, DRAFT_ID)],
    [LIST_KEYS, (f) => storeLib.listEvents(f), true],
  ];
  for (const [keys, read, list] of reads) {
    const answering = (body) => ({
      store: STORE,
      fetch: async () => Response.json(list ? [body] : body),
    });
    const full = pick(keys);
    assert.notEqual((await read(answering(full))).kind, "failed", keys[0]);
    for (const key of keys) {
      const fewer = { ...full };
      delete fewer[key];
      assert.equal((await read(answering(fewer))).kind, "failed", `-${key}`);
    }
    assert.equal(
      (await read(answering({ ...full, extra: 1 }))).kind,
      "failed",
      "+extra",
    );
  }
});

test("W3 §2 SQL: the down file drops exactly what the up file made (functions first, then the tables, the current row's first), with no IF EXISTS or CASCADE, in one transaction", () => {
  const down = sqlCode(DOWN_SQL);
  assert.equal((down.match(/^begin;$/gm) ?? []).length, 1);
  assert.match(down, /notify pgrst, 'reload schema';\s*commit;\s*$/);
  const drops = [...down.matchAll(/^drop (function|table) ([^;]+);$/gm)].map(
    (m) => `${m[1]} ${m[2]}`,
  );
  assert.deepEqual(drops, [
    ...Object.keys(SQL_FUNCTIONS)
      .reverse()
      .map((fn) => `function public.${sqlSignature(fn)}`),
    "table public.webinar_manager_current",
    "table public.webinar_manager_events",
  ]);
  assert.doesNotMatch(down, /if exists|cascade/i);
  assert.doesNotMatch(down, /\b(?:create|grant|insert|update|alter)\b/i);
});

test("W3 §2 SQL headers: apply order (TEST first, then PROD before the switch), the app rollback and the change record; a loud warning in the down file", () => {
  const up = commentHeader(sqlText(UP_SQL));
  assert.match(up, /SQL Editor/);
  assert.match(up, /TEST project first/);
  assert.match(up, /PROD project before BF_WEBINAR_MANAGER is switched on/);
  assert.match(up, /Rollback: 004_webinar_manager\.down\.sql/);
  assert.match(
    up,
    /Rolling the app back \(Vercel\) does NOT roll the database back/,
  );
  assert.match(up, /docs\/database-changes\/W3-webinar-manager\.md/);
  const down = commentHeader(sqlText(DOWN_SQL));
  assert.match(down, /THIS DESTROYS DATA/);
  assert.match(down, /Writers and readers have stopped/);
  assert.match(down, /backup/i);
  assert.match(down, /rehearsed on TEST/);
});

test("W3 §2 README: the 004 row and a role-denial probe for every table operation and function, as anon and as authenticated", () => {
  const readme = sqlText("README.md");
  assert.match(readme, /^\| 004 \| `004_webinar_manager\.up\.sql`/m);
  assert.match(readme, /^## Verifying 004/m);
  const probes = readme
    .split("\n")
    .filter((line) =>
      /^begin; set local role (anon|authenticated); .* rollback;$/.test(line),
    );
  for (const role of ["anon", "authenticated"]) {
    const mine = probes.filter((line) =>
      line.includes(`set local role ${role};`),
    );
    for (const table of ["webinar_manager_events", "webinar_manager_current"]) {
      for (const op of [
        "select count(*) from",
        "insert into",
        "update",
        "delete from",
      ]) {
        assert.ok(
          mine.some((line) => line.includes(`${op} public.${table}`)),
          `${role}: ${op} ${table}`,
        );
      }
    }
    for (const fn of Object.keys(SQL_FUNCTIONS)) {
      assert.ok(
        mine.some((line) => line.includes(`select public.${fn}(`)),
        `${role}: ${fn}`,
      );
    }
  }
});

// ── §3a manager-model.ts ────────────────────────────────────────────────────

const TEXT = model.DRAFT_PROBLEM_TEXT;
/** Every message validateDraft may give: a DRAFT_PROBLEM_TEXT entry, filled. */
const PROBLEM_TEMPLATES = Object.values(TEXT).map(
  (template) =>
    new RegExp(
      `^${escapeRegExp(template).replace(/\\\{[a-zA-Z]+\\\}/g, ".+")}$`,
    ),
);
const KNOWN_FIELDS = new Set([...model.DRAFT_FIELDS, "form", "version"]);

/** The field names and the messages are always the model's own. */
function assertWellFormed(problems, label) {
  for (const { field, message } of problems) {
    assert.ok(KNOWN_FIELDS.has(field), `${label}: unknown field ${field}`);
    assert.ok(
      PROBLEM_TEMPLATES.some((re) => re.test(message)),
      `${label}: unexpected message ${message}`,
    );
  }
}

const PAGE_WORD_KEYS = [
  "eyebrow",
  "headline",
  "subheadline",
  "host",
  "hostLine",
  "getHeading",
  "coverHeading",
  "formHeading",
  "submit",
  "closingHeading",
  "closingBody",
];
/** W4: the only page words a webinar needs; any other may be empty. */
const NEEDED_PAGE_WORDS = ["headline", "host", "formHeading", "submit"];

test("W3 §3a constants: version 1, one session 'main', the offer at /premium; the spec's word limits; the form fields in form order", () => {
  assert.equal(model.MANAGER_VERSION, 1);
  assert.equal(model.MANAGER_SESSION_ID, "main");
  assert.equal(model.MANAGER_OFFER_HREF, "/premium");
  assert.equal(model.FORM_FIELD, "form");
  assert.equal(model.VERSION_FIELD, "version");
  const { page, listItem, listItems, offer } = model.WORD_LIMITS;
  assert.deepEqual(Object.keys(page).sort(), [...PAGE_WORD_KEYS].sort());
  assert.equal(page.headline, 90);
  assert.equal(page.subheadline, 240);
  // The host's name also fills email 07's subject ("One last note from
  // {host}"), capped at 150 characters (review, 2 Dec 2026).
  assert.equal(page.host, 80);
  for (const key of PAGE_WORD_KEYS) {
    if (key !== "headline" && key !== "subheadline" && key !== "host") {
      assert.equal(page[key], 200, key);
    }
  }
  assert.equal(listItem, 160);
  assert.deepEqual({ ...listItems }, { max: 6 });
  assert.deepEqual([...model.REQUIRED_PAGE_WORDS], NEEDED_PAGE_WORDS);
  assert.deepEqual({ ...offer }, { heading: 200, body: 400, cta: 200 });
  assert.deepEqual(
    [...model.DRAFT_FIELDS],
    [
      "date",
      "time",
      "durationMinutes",
      "zoomUrl",
      "replayUrl",
      "offerEndsDate",
      "offerEndsTime",
      "offerCode",
      "email02At",
      "email05At",
      "email06At",
      "email07At",
      ...[
        "eyebrow",
        "headline",
        "subheadline",
        "host",
        "hostLine",
        "getHeading",
        "get",
        "coverHeading",
        "cover",
        "formHeading",
        "submit",
        "closingHeading",
        "closingBody",
      ].map((key) => `words.page.${key}`),
      "words.offer.heading",
      "words.offer.body",
      "words.offer.cta",
      // W4: the owner's own emails, a subject and the HTML for each.
      ...["01", "02", "03", "04", "05", "06", "07"].flatMap((id) => [
        `emails.${id}.subject`,
        `emails.${id}.html`,
      ]),
    ],
  );
});

test("W3 §3a eventIdOf, toWebinarEvent and toSettings: exactly what W1 reads (approved, one session 'main', join, /premium; SAST +02:00; an empty optional setting unset)", () => {
  assert.deepEqual(model.validateDraft(DRAFT, NOW), { ok: true, draft: DRAFT });
  assert.equal(model.eventIdOf(DRAFT), DRAFT_ID);
  assert.equal(model.eventIdOf({ date: "2027-01-27" }), "webinar-2027-01-27");
  const event = model.toWebinarEvent(DRAFT);
  assert.deepEqual(event, EVENT_FX);
  assert.notEqual(event.page.get, DRAFT.words.page.get, "lists are copied");
  assert.notEqual(event.page.cover, DRAFT.words.page.cover);
  const settings = model.toSettings(DRAFT);
  assert.deepEqual(Object.keys(settings), [
    SETTINGS.startsAt,
    SETTINGS.meetingUrl,
    SETTINGS.replayUrl,
    SETTINGS.offerEndsAt,
    SETTINGS.offerCode,
  ]);
  assert.deepEqual(settings, {
    BF_WEBINAR_STARTS_AT: "2099-01-07T08:00:00+02:00",
    BF_WEBINAR_ZOOM_URL: ZOOM,
    BF_WEBINAR_REPLAY_URL: undefined,
    BF_WEBINAR_OFFER_ENDS_AT: "2099-01-13T23:59:00+02:00",
    BF_WEBINAR_OFFER_CODE: undefined,
  });
  const full = withDraft((d) => {
    d.time = "19:15";
    d.replayUrl = "https://youtu.be/abc";
    d.offerCode = "CODE77";
  });
  assert.deepEqual(model.toSettings(full), {
    BF_WEBINAR_STARTS_AT: "2099-01-07T19:15:00+02:00",
    BF_WEBINAR_ZOOM_URL: ZOOM,
    BF_WEBINAR_REPLAY_URL: "https://youtu.be/abc",
    BF_WEBINAR_OFFER_ENDS_AT: "2099-01-13T23:59:00+02:00",
    BF_WEBINAR_OFFER_CODE: "CODE77",
  });
  assert.equal(model.toWebinarEvent(full).sessions[0].time, "1915");
  const noOffer = withDraft((d) => {
    d.offerEndsDate = "";
    d.offerEndsTime = "";
  });
  assert.equal(model.toSettings(noOffer).BF_WEBINAR_OFFER_ENDS_AT, undefined);
  // W1 reads the manager's webinar exactly as the same webinar in event.ts.
  const ready = config.readCampaignConfig(settings, campaignFor(event));
  assert.equal(ready.kind, "ready");
  assert.deepEqual(
    ready,
    config.readCampaignConfig(FX_SETTINGS, campaignFor(EVENT_FX)),
  );
  const [session] = ready.campaign.sessions;
  assert.equal(session.seatTag, SEAT_TAG);
  assert.equal(session.startsAt.toISOString(), "2099-01-07T06:00:00.000Z");
  assert.equal(session.endsAt.toISOString(), "2099-01-07T07:00:00.000Z");
  assert.equal(session.meetingUrl, ZOOM);
  assert.equal(
    ready.campaign.offer.endsAt.toISOString(),
    "2099-01-13T21:59:00.000Z",
  );
  assert.equal(ready.campaign.offer.code, null);
});

test("W3 §3a draftFromEvent seeds from an event and its settings as they are: the offer end in SAST to the minute, values trimmed, 02 at its planned time, nothing validated", () => {
  const seeded = model.draftFromEvent(EVENT_FX, {
    ...FX_SETTINGS,
    BF_WEBINAR_ZOOM_URL: `  ${ZOOM}  `,
    BF_WEBINAR_OFFER_ENDS_AT: "2099-01-13T21:59:00Z",
    BF_WEBINAR_REPLAY_URL: "  https://youtu.be/abc  ",
    BF_WEBINAR_OFFER_CODE: " CODE77 ",
  });
  assert.deepEqual(seeded, {
    ...clone(DRAFT),
    replayUrl: "https://youtu.be/abc",
    offerCode: "CODE77",
  });
  assert.equal(seeded.email02At, "");
  assert.equal(seeded.version, 1);
  // No settings: the links and the offer start empty; the Zoom link is needed.
  const bare = model.draftFromEvent(EVENT_FX, {});
  assert.deepEqual(
    [bare.zoomUrl, bare.replayUrl, bare.offerEndsDate, bare.offerEndsTime],
    ["", "", "", ""],
  );
  assert.deepEqual(fieldsOf(bare), ["zoomUrl"]);
  // Odd inputs are carried as empty values, never guessed.
  assert.equal(
    model.draftFromEvent({ ...EVENT_FX, id: "webinar-dec-04" }, FX_SETTINGS)
      .date,
    "",
  );
  assert.equal(
    model.draftFromEvent(
      { ...EVENT_FX, sessions: [{ id: "main", time: "8am" }] },
      FX_SETTINGS,
    ).time,
    "",
  );
  const unparsed = model.draftFromEvent(EVENT_FX, {
    ...FX_SETTINGS,
    BF_WEBINAR_OFFER_ENDS_AT: "next week",
  });
  assert.deepEqual([unparsed.offerEndsDate, unparsed.offerEndsTime], ["", ""]);
  // Not validated: a placeholder comes in, and validateDraft names it.
  const pending = model.draftFromEvent(
    {
      ...EVENT_FX,
      offer: {
        ...EVENT_FX.offer,
        heading: "[Offer heading — pending approval]",
      },
    },
    FX_SETTINGS,
  );
  assert.equal(
    pending.words.offer.heading,
    "[Offer heading — pending approval]",
  );
  assert.deepEqual(problemsOf(pending), [
    { field: "words.offer.heading", message: TEXT.placeholder },
  ]);
});

const COMMITTED_ELIGIBLE =
  EVENT.approved === true &&
  EVENT.sessions.length === 1 &&
  /^\d{4}$/.test(EVENT.sessions[0].time) &&
  EVENT.meetingMode === "join" &&
  EVENT.offer.href === "/premium" &&
  CAMPAIGN.offerWordsReady;

test(
  "W3 §3a the committed event.ts comes in through draftFromEvent and goes back out unchanged (the bring-in path)",
  {
    skip: COMMITTED_ELIGIBLE
      ? false
      : "event.ts is not one approved join session with real offer words",
  },
  () => {
    const time = EVENT.sessions[0].time;
    const settings = {
      BF_WEBINAR_STARTS_AT: `${EVENT.id.slice(8)}T${time.slice(0, 2)}:${time.slice(2)}:00+02:00`,
      BF_WEBINAR_ZOOM_URL: ZOOM,
    };
    const checked = model.validateDraft(
      model.draftFromEvent(EVENT, settings),
      NOW,
    );
    assert.equal(checked.ok, true, JSON.stringify(checked.problems));
    assert.equal(model.eventIdOf(checked.draft), EVENT.id);
    assert.deepEqual(model.toWebinarEvent(checked.draft), clone(EVENT));
    const viaModel = config.readCampaignConfig(
      model.toSettings(checked.draft),
      campaignFor(model.toWebinarEvent(checked.draft)),
    );
    const classic = config.readCampaignConfig(settings, CAMPAIGN);
    assert.equal(viaModel.kind, "ready");
    assert.equal(classic.kind, "ready");
    assert.equal(
      viaModel.campaign.sessions[0].startsAt.getTime(),
      classic.campaign.sessions[0].startsAt.getTime(),
    );
    assert.equal(
      viaModel.campaign.sessions[0].seatTag,
      classic.campaign.sessions[0].seatTag,
    );
  },
);

test("W3 §3a normalisation: every string trimmed, links as W1 reads them, empty list inputs left out, unknown keys dropped, the length's digits read; idempotent", () => {
  const messy = withDraft((d) => {
    d.date = ` ${d.date} `;
    d.time = "  08:00 ";
    d.durationMinutes = " 60 ";
    d.zoomUrl = `  HTTPS://US06WEB.ZOOM.US/j/${ZOOM_NUMBER}?pwd=${ZOOM_PASS} `;
    d.offerEndsTime = " 23:59";
    d.words.page.headline = `  ${d.words.page.headline}  `;
    d.words.page.get = ["", ...d.words.page.get, "   "];
    d.words.offer.cta = ` ${d.words.offer.cta} `;
    d.extra = "dropped";
    d.words.extra = "dropped";
    d.words.page.extra = "dropped";
  });
  const checked = model.validateDraft(messy, NOW);
  assert.equal(checked.ok, true, JSON.stringify(checked));
  assert.deepEqual(checked.draft, clone(DRAFT));
  assert.equal(checked.draft.durationMinutes, 60);
  assert.deepEqual(model.validateDraft(checked.draft, NOW), checked);
  const nullProto = Object.assign(Object.create(null), clone(DRAFT));
  assert.equal(model.validateDraft(nullProto, NOW).ok, true);
});

test("W3 §3a every shape rule names its field, with the model's own words", () => {
  const offered = (change) =>
    withDraft((d) => {
      d.offerEndsDate = "";
      d.offerEndsTime = "";
      change(d);
    });
  const cases = [
    [null, "form"],
    [[], "form"],
    ["draft", "form"],
    [42, "form"],
    [new Date(0), "form"],
    [withDraft((d) => delete d.words), "form"],
    [withDraft((d) => (d.words = [])), "form"],
    [withDraft((d) => (d.words.page = null)), "form"],
    [withDraft((d) => (d.words.offer = "x")), "form"],
    [withDraft((d) => (d.version = 2)), "version"],
    [withDraft((d) => (d.version = "1")), "version"],
    [withDraft((d) => delete d.version), "version"],
    [withDraft((d) => (d.date = "")), "date"],
    [withDraft((d) => delete d.date), "date"],
    [withDraft((d) => (d.date = "99-01-07")), "date"],
    [withDraft((d) => (d.date = "2099-1-07")), "date"],
    [withDraft((d) => (d.date = "2099-02-30")), "date"],
    [withDraft((d) => (d.date = "2027-02-29")), "date"],
    [withDraft((d) => (d.date = "2099-13-01")), "date"],
    [withDraft((d) => (d.date = "1999-12-31")), "date"],
    [withDraft((d) => (d.date = 20990107)), "date"],
    [withDraft((d) => (d.time = "")), "time"],
    [withDraft((d) => (d.time = "8:00")), "time"],
    [withDraft((d) => (d.time = "08:10")), "time"],
    [withDraft((d) => (d.time = "24:00")), "time"],
    [withDraft((d) => (d.time = "08:60")), "time"],
    [withDraft((d) => (d.time = "0800")), "time"],
    [withDraft((d) => (d.time = "08:00:00")), "time"],
    [withDraft((d) => (d.time = 800)), "time"],
    [withDraft((d) => delete d.durationMinutes), "durationMinutes"],
    [withDraft((d) => (d.durationMinutes = "")), "durationMinutes"],
    [withDraft((d) => (d.durationMinutes = 14)), "durationMinutes"],
    [withDraft((d) => (d.durationMinutes = 485)), "durationMinutes"],
    [withDraft((d) => (d.durationMinutes = 62)), "durationMinutes"],
    [withDraft((d) => (d.durationMinutes = 60.5)), "durationMinutes"],
    [withDraft((d) => (d.durationMinutes = -60)), "durationMinutes"],
    [withDraft((d) => (d.durationMinutes = Number.NaN)), "durationMinutes"],
    [withDraft((d) => (d.durationMinutes = "an hour")), "durationMinutes"],
    [withDraft((d) => (d.durationMinutes = "1e2")), "durationMinutes"],
    [withDraft((d) => (d.durationMinutes = null)), "durationMinutes"],
    [withDraft((d) => (d.zoomUrl = "")), "zoomUrl"],
    [withDraft((d) => (d.zoomUrl = "http://zoom.us/j/1")), "zoomUrl"],
    [
      withDraft((d) => (d.zoomUrl = "https://zoom.us.evil.example/j/1")),
      "zoomUrl",
    ],
    [withDraft((d) => (d.zoomUrl = "https://example.com/j/1")), "zoomUrl"],
    [
      withDraft((d) => (d.zoomUrl = "https://zoom.us/j/1?tk=personal")),
      "zoomUrl",
    ],
    [
      withDraft((d) => (d.zoomUrl = "https://zoom.us/meeting/register/abc")),
      "zoomUrl",
    ],
    [withDraft((d) => (d.zoomUrl = "https://zoom.us/j/1\u0000")), "zoomUrl"],
    [withDraft((d) => (d.zoomUrl = "https://user:pw@zoom.us/j/1")), "zoomUrl"],
    [withDraft((d) => (d.zoomUrl = "https://zoom.us:8443/j/1")), "zoomUrl"],
    [withDraft((d) => (d.zoomUrl = 42)), "zoomUrl"],
    [
      withDraft((d) => (d.replayUrl = "https://example.com/replay")),
      "replayUrl",
    ],
    [
      withDraft((d) => (d.replayUrl = "http://www.youtube.com/watch?v=x")),
      "replayUrl",
    ],
    [withDraft((d) => (d.replayUrl = "javascript:alert(1)")), "replayUrl"],
    [withDraft((d) => (d.offerEndsTime = "")), "offerEndsTime"],
    [withDraft((d) => (d.offerEndsDate = "")), "offerEndsDate"],
    [withDraft((d) => (d.offerEndsTime = "24:30")), "offerEndsTime"],
    [withDraft((d) => (d.offerEndsTime = "9:00")), "offerEndsTime"],
    [withDraft((d) => (d.offerEndsDate = "2099-13-01")), "offerEndsDate"],
    [withDraft((d) => (d.offerEndsDate = "13/01/2099")), "offerEndsDate"],
    [withDraft((d) => (d.offerEndsDate = "1999-01-01")), "offerEndsDate"],
    [withDraft((d) => (d.offerCode = "--")), "offerCode"],
    [withDraft((d) => (d.offerCode = "x".repeat(51))), "offerCode"],
    [withDraft((d) => (d.offerCode = "CODE_77")), "offerCode"],
    [withDraft((d) => (d.offerCode = "CODE–77")), "offerCode"],
    [withDraft((d) => (d.offerCode = "with space")), "offerCode"],
    [withDraft((d) => (d.offerCode = "ÇODE77")), "offerCode"],
    [offered((d) => (d.offerCode = "CODE77")), "offerCode"],
    [withDraft((d) => (d.email02At = "2099-01-06 18:00")), "email02At"],
    [withDraft((d) => (d.email02At = "2099-01-06T18:00:00")), "email02At"],
    [withDraft((d) => (d.email02At = "2099-01-06T1800")), "email02At"],
    [withDraft((d) => (d.email02At = "2099-02-30T18:00")), "email02At"],
    [withDraft((d) => (d.email02At = "2099-01-06T24:00")), "email02At"],
    [withDraft((d) => (d.email02At = "2099-01-06T18:10")), "email02At"],
    [withDraft((d) => (d.email02At = "2099-01-05T18:00")), "email02At"],
    [withDraft((d) => (d.email02At = "2099-01-07T06:00")), "email02At"],
    [
      withDraft((d) => (d.words.page.headline = "x".repeat(91))),
      "words.page.headline",
    ],
    [
      withDraft((d) => (d.words.page.subheadline = "x".repeat(241))),
      "words.page.subheadline",
    ],
    [
      withDraft((d) => (d.words.page.eyebrow = "x".repeat(201))),
      "words.page.eyebrow",
    ],
    [withDraft((d) => (d.words.page.host = "")), "words.page.host"],
    [withDraft((d) => delete d.words.page.host), "words.page.host"],
    [withDraft((d) => (d.words.page.hostLine = 7)), "words.page.hostLine"],
    [withDraft((d) => (d.words.page.headline = " ")), "words.page.headline"],
    [
      withDraft((d) => (d.words.page.formHeading = "")),
      "words.page.formHeading",
    ],
    [withDraft((d) => (d.words.page.submit = "")), "words.page.submit"],
    [withDraft((d) => (d.words.page.submit = 7)), "words.page.submit"],
    [
      withDraft((d) => (d.words.page.closingBody = "line\nbreak")),
      "words.page.closingBody",
    ],
    [
      withDraft((d) => (d.words.page.formHeading = "evil‮override")),
      "words.page.formHeading",
    ],
    [
      withDraft(
        (d) => (d.words.page.headline = "[Headline — pending approval]"),
      ),
      "words.page.headline",
    ],
    [
      withDraft((d) => (d.words.page.closingHeading = "Join us […] tonight")),
      "words.page.closingHeading",
    ],
    [withDraft((d) => (d.words.page.get = null)), "words.page.get"],
    [withDraft((d) => (d.words.page.get = "one item")), "words.page.get"],
    [
      withDraft(
        (d) => (d.words.page.get = ["a", "b", "c", "d", "e", "f", "g"]),
      ),
      "words.page.get",
    ],
    [
      withDraft((d) => (d.words.page.cover = ["ok", "y".repeat(161)])),
      "words.page.cover",
    ],
    [
      withDraft((d) => (d.words.page.cover = ["same", "same"])),
      "words.page.cover",
    ],
    [withDraft((d) => (d.words.page.cover = ["ok", 3])), "words.page.cover"],
    [
      withDraft((d) => (d.words.page.cover = ["ok", "[…]"])),
      "words.page.cover",
    ],
    [
      withDraft((d) => (d.words.page.cover = ["ok", "tab\there"])),
      "words.page.cover",
    ],
    [
      withDraft((d) => (d.words.offer.body = "z".repeat(401))),
      "words.offer.body",
    ],
    [withDraft((d) => (d.words.offer.heading = "")), "words.offer.heading"],
    [
      withDraft((d) => (d.words.offer.cta = "[CTA pending]")),
      "words.offer.cta",
    ],
  ];
  for (const [draft, field] of cases) {
    const problems = problemsOf(draft);
    const fields = problems.map((p) => p.field);
    assert.ok(
      fields.includes(field),
      `${field}: got ${JSON.stringify(fields)}`,
    );
    assertWellFormed(problems, field);
  }
  // The item number is the form's; counts are shown, never the words.
  assert.deepEqual(
    problemsOf(
      withDraft((d) => (d.words.page.cover = ["ok", "y".repeat(161)])),
    ),
    [
      {
        field: "words.page.cover",
        message: "Item 2 is longer than 160 characters (it has 161).",
      },
    ],
  );
  assert.deepEqual(
    problemsOf(withDraft((d) => (d.words.page.headline = "x".repeat(91)))),
    [
      {
        field: "words.page.headline",
        message: "Keep this to 90 characters or fewer (it has 91).",
      },
    ],
  );
  // The examples carry today's SAST date (`now`), never a typed value.
  assert.deepEqual(problemsOf(withDraft((d) => (d.date = "07/01/2099"))), [
    { field: "date", message: fill(TEXT.date, { example: "2099-01-05" }) },
  ]);
  // Several problems at once, each next to its own field, in form order.
  assert.deepEqual(
    fieldsOf(
      withDraft((d) => {
        d.time = "8";
        d.zoomUrl = "";
        d.words.page.headline = "";
        d.words.offer.body = "";
      }),
    ),
    ["time", "zoomUrl", "words.page.headline", "words.offer.body"],
  );
  // The model's own rules speak even beside another problem (W1's check,
  // which repeats some of them, runs only once the shape is right).
  assert.deepEqual(
    problemsOf(
      withDraft((d) => {
        d.time = "08:10";
        d.words.page.host = "";
      }),
    ),
    [
      { field: "time", message: TEXT.timeQuarter },
      { field: "words.page.host", message: TEXT.required },
    ],
  );
  assert.deepEqual(
    problemsOf(
      withDraft((d) => {
        d.offerEndsDate = "";
        d.offerEndsTime = "";
        d.offerCode = "CODE77";
        d.words.page.host = "";
      }),
    ),
    [
      { field: "offerCode", message: TEXT.codeNeedsOffer },
      { field: "words.page.host", message: TEXT.required },
    ],
  );
  // An invalid date leaves 02's day unchecked (it cannot be known).
  assert.deepEqual(
    fieldsOf(
      withDraft((d) => {
        d.date = "2099-02-30";
        d.email02At = "2099-01-06T18:00";
      }),
    ),
    ["date"],
  );
});

test("W3 §3a limits: at the limit accepted, one over refused with the counts; lists of up to 6 with 20 inputs at most; lengths in UTF-16 units", () => {
  for (const key of PAGE_WORD_KEYS) {
    const max = model.WORD_LIMITS.page[key];
    assert.deepEqual(
      problemsOf(withDraft((d) => (d.words.page[key] = "x".repeat(max)))),
      [],
      `${key} at ${max}`,
    );
    assert.deepEqual(
      problemsOf(withDraft((d) => (d.words.page[key] = "x".repeat(max + 1)))),
      [
        {
          field: `words.page.${key}`,
          message: fill(TEXT.tooLong, {
            max: String(max),
            count: String(max + 1),
          }),
        },
      ],
      `${key} over`,
    );
  }
  for (const [key, max] of Object.entries(model.WORD_LIMITS.offer)) {
    assert.deepEqual(
      problemsOf(withDraft((d) => (d.words.offer[key] = "x".repeat(max)))),
      [],
    );
    assert.deepEqual(
      fieldsOf(withDraft((d) => (d.words.offer[key] = "x".repeat(max + 1)))),
      [`words.offer.${key}`],
    );
  }
  // An emoji is two UTF-16 units, as a form's maxlength counts it.
  assert.deepEqual(
    problemsOf(withDraft((d) => (d.words.page.headline = "🙂".repeat(45)))),
    [],
  );
  assert.deepEqual(
    problemsOf(
      withDraft((d) => (d.words.page.headline = `${"🙂".repeat(45)}x`)),
    ),
    [
      {
        field: "words.page.headline",
        message: fill(TEXT.tooLong, { max: "90", count: "91" }),
      },
    ],
  );
  const items = (n, length) =>
    Array.from(
      { length: n },
      (_, i) => `${String(i + 1).padStart(2, "0")} ${"y".repeat(length - 3)}`,
    );
  const six = items(6, 160);
  const checked = model.validateDraft(
    withDraft((d) => (d.words.page.get = six)),
    NOW,
  );
  assert.equal(checked.ok, true);
  assert.deepEqual(checked.draft.words.page.get, six);
  assert.deepEqual(
    problemsOf(withDraft((d) => (d.words.page.get = items(7, 20)))),
    [
      {
        field: "words.page.get",
        message: fill(TEXT.listTooMany, { max: "6" }),
      },
    ],
  );
  const padded = [...Array(14).fill(""), ...items(6, 20)];
  const kept = model.validateDraft(
    withDraft((d) => (d.words.page.cover = padded)),
    NOW,
  );
  assert.equal(kept.ok, true, "20 inputs, empties left out");
  assert.deepEqual(kept.draft.words.page.cover, items(6, 20));
  assert.deepEqual(
    fieldsOf(
      withDraft((d) => (d.words.page.cover = [...Array(20).fill(""), "one"])),
    ),
    ["words.page.cover"],
    "more than 20 inputs are refused outright",
  );
  assert.deepEqual(problemsOf(withDraft((d) => (d.words.page.get = "one"))), [
    { field: "words.page.get", message: TEXT.listNotList },
  ]);
  assert.deepEqual(
    problemsOf(withDraft((d) => (d.words.page.get = ["one", "two", "one"]))),
    [
      {
        field: "words.page.get",
        message: fill(TEXT.listItemRepeat, { item: "3" }),
      },
    ],
  );
});

test("W4 only the headline, the host, the form's heading and its button are needed: every other page word and both lists may be empty or absent, and the webinar still runs", () => {
  const optional = PAGE_WORD_KEYS.filter(
    (key) => !NEEDED_PAGE_WORDS.includes(key),
  );
  assert.equal(optional.length, PAGE_WORD_KEYS.length - 4);
  // Empty, blank or absent: accepted, and stored as "".
  for (const key of optional) {
    for (const change of [
      (page) => (page[key] = ""),
      (page) => (page[key] = "   "),
      (page) => delete page[key],
    ]) {
      const checked = model.validateDraft(
        withDraft((d) => change(d.words.page)),
        NOW,
      );
      assert.equal(checked.ok, true, `${key}: ${JSON.stringify(checked)}`);
      assert.equal(checked.draft.words.page[key], "", key);
    }
  }
  for (const list of ["get", "cover"]) {
    for (const change of [
      (page) => (page[list] = []),
      (page) => (page[list] = ["", "  "]),
      (page) => delete page[list],
    ]) {
      const checked = model.validateDraft(
        withDraft((d) => change(d.words.page)),
        NOW,
      );
      assert.equal(checked.ok, true, list);
      assert.deepEqual(checked.draft.words.page[list], [], list);
    }
  }
  // A needed word left empty is named, whatever else is empty.
  const bare = withDraft((d) => {
    for (const key of PAGE_WORD_KEYS) d.words.page[key] = "";
    d.words.page.get = [];
    d.words.page.cover = [];
  });
  assert.deepEqual(
    problemsOf(bare),
    NEEDED_PAGE_WORDS.map((key) => ({
      field: `words.page.${key}`,
      message: TEXT.required,
    })),
  );
  // Only those four: W1 reads the webinar as ready, and it reads back.
  const least = withDraft((d) => {
    for (const key of optional) d.words.page[key] = "";
    d.words.page.get = [];
    d.words.page.cover = [];
  });
  const checked = model.validateDraft(least, NOW);
  assert.equal(checked.ok, true, JSON.stringify(checked));
  assert.deepEqual(model.validateDraft(checked.draft, NOW), checked);
  const event = model.toWebinarEvent(checked.draft);
  assert.equal(
    config.readCampaignConfig(
      model.toSettings(checked.draft),
      campaignFor(event),
    ).kind,
    "ready",
  );
  // A draft saved before W4 still holds the line under the form heading: it
  // is dropped, and the draft stays valid.
  const older = withDraft((d) => (d.words.page.formHelper = "20 seconds."));
  const read = model.validateDraft(older, NOW);
  assert.equal(read.ok, true);
  assert.ok(!("formHelper" in read.draft.words.page));
});

test("W3 §3a accepted values: lengths, times, dates, links (normalised) and codes on the right side of every rule", () => {
  const accepted = (change, label) => {
    const checked = model.validateDraft(withDraft(change), NOW);
    assert.equal(
      checked.ok,
      true,
      `${label}: ${JSON.stringify(checked.problems)}`,
    );
    return checked.draft;
  };
  for (const minutes of [15, 480, 300, "60", " 60 "]) {
    accepted((d) => (d.durationMinutes = minutes), String(minutes));
  }
  for (const time of ["00:00", "08:15", "19:30", "23:45"]) {
    accepted((d) => (d.time = time), time);
  }
  accepted((d) => (d.date = "2028-02-29"), "a leap day");
  accepted((d) => (d.date = "2000-01-01"), "the year 2000");
  for (const [url, normal] of [
    ["https://zoom.us/j/123", "https://zoom.us/j/123"],
    [
      "https://us06web.zoom.us/w/123?pwd=x",
      "https://us06web.zoom.us/w/123?pwd=x",
    ],
    ["HTTPS://ZOOM.US/j/123/", "https://zoom.us/j/123/"],
  ]) {
    assert.equal(accepted((d) => (d.zoomUrl = url), url).zoomUrl, normal);
  }
  for (const url of [
    "https://www.youtube.com/watch?v=x",
    "https://youtu.be/x",
    "https://vimeo.com/1",
    "https://us06web.zoom.us/rec/share/x",
  ]) {
    assert.equal(accepted((d) => (d.replayUrl = url), url).replayUrl, url);
  }
  for (const code of ["BF-Webinar", "A", "ab", "x".repeat(50), "Code2099"]) {
    assert.equal(accepted((d) => (d.offerCode = code), code).offerCode, code);
  }
  assert.equal(
    accepted((d) => (d.offerCode = "  CODE77  "), "trimmed").offerCode,
    "CODE77",
  );
  accepted((d) => (d.offerEndsTime = "21:07"), "an offer end at any minute");
  for (const at of [
    "2099-01-06T18:00",
    "2099-01-06T00:00",
    "2099-01-06T23:45",
  ]) {
    assert.equal(accepted((d) => (d.email02At = at), at).email02At, at);
  }
  // No offer: its words may be empty (nothing shows them).
  const noOffer = accepted((d) => {
    d.offerEndsDate = "";
    d.offerEndsTime = "";
    d.words.offer = { heading: "", body: "", cta: "" };
  }, "no offer");
  assert.deepEqual(noOffer.words.offer, { heading: "", body: "", cta: "" });
  // With an offer every offer word is needed.
  assert.deepEqual(
    problemsOf(withDraft((d) => (d.words.offer.heading = "  "))),
    [{ field: "words.offer.heading", message: TEXT.offerWords }],
  );
});

test("W3 §3a hidden characters and placeholder words are refused wherever words are typed", () => {
  const hidden = [
    "\u0000",
    "\t",
    "\n",
    "\r",
    "\u001f",
    "\u007f",
    "\u0085",
    "\u009f",
    " ",
    " ",
    "‪",
    "‮",
    "⁦",
    "⁩",
    "\ud800",
    "\udc00",
  ];
  for (const ch of hidden) {
    const label = `U+${ch.charCodeAt(0).toString(16)}`;
    assert.deepEqual(
      problemsOf(withDraft((d) => (d.words.page.headline = `Head${ch}line`))),
      [{ field: "words.page.headline", message: TEXT.control }],
      label,
    );
    assert.deepEqual(
      problemsOf(withDraft((d) => (d.words.page.get = ["ok", `a${ch}b`]))),
      [
        {
          field: "words.page.get",
          message: fill(TEXT.listItemControl, { item: "2" }),
        },
      ],
      label,
    );
    assert.deepEqual(
      fieldsOf(withDraft((d) => (d.offerCode = `CO${ch}DE`))),
      ["offerCode"],
      label,
    );
  }
  for (const fine of ["Café · “quoted” — 🙂", "Non breaking"]) {
    assert.deepEqual(
      problemsOf(withDraft((d) => (d.words.page.headline = fine))),
      [],
      fine,
    );
  }
  for (const placeholder of [
    "[Headline — pending approval]",
    "[Headline]",
    "Words pending approval",
    "PENDING APPROVAL soon",
    "Join us […] tonight",
    "Join us [...] tonight",
    "Join us [ … ] tonight",
    "Note [draft, pending] here",
  ]) {
    assert.deepEqual(
      problemsOf(withDraft((d) => (d.words.page.headline = placeholder))),
      [{ field: "words.page.headline", message: TEXT.placeholder }],
      placeholder,
    );
    assert.deepEqual(
      problemsOf(withDraft((d) => (d.words.page.get = [placeholder]))),
      [
        {
          field: "words.page.get",
          message: fill(TEXT.listItemPlaceholder, { item: "1" }),
        },
      ],
      placeholder,
    );
  }
  // An offer word is checked even while no offer is set.
  assert.deepEqual(
    fieldsOf(
      withDraft((d) => {
        d.offerEndsDate = "";
        d.offerEndsTime = "";
        d.words.offer.heading = "[Offer heading — pending approval]";
      }),
    ),
    ["words.offer.heading"],
  );
  for (const fine of [
    "Spending time with people",
    "A [bracket] in the middle",
    "Pending: nothing here",
  ]) {
    assert.deepEqual(
      problemsOf(withDraft((d) => (d.words.page.headline = fine))),
      [],
      fine,
    );
  }
});

test("W3 §3a offer pairs and the code: both end values or neither; a code needs an offer end; email 02 on the day before, on a quarter hour, before email 03", () => {
  assert.deepEqual(problemsOf(withDraft((d) => (d.offerEndsTime = ""))), [
    { field: "offerEndsTime", message: TEXT.offerPair },
  ]);
  assert.deepEqual(problemsOf(withDraft((d) => (d.offerEndsDate = ""))), [
    { field: "offerEndsDate", message: TEXT.offerPair },
  ]);
  assert.deepEqual(problemsOf(withDraft((d) => (d.offerEndsTime = "24:30"))), [
    { field: "offerEndsTime", message: TEXT.offerTime },
  ]);
  assert.deepEqual(
    problemsOf(
      withDraft((d) => {
        d.offerEndsDate = "";
        d.offerEndsTime = "";
        d.offerCode = "CODE77";
      }),
    ),
    [{ field: "offerCode", message: TEXT.codeNeedsOffer }],
  );
  assert.deepEqual(problemsOf(withDraft((d) => (d.offerCode = "BF Webinar"))), [
    { field: "offerCode", message: TEXT.codePattern },
  ]);
  assert.equal(
    TEXT.codePattern,
    "Use letters, digits and dashes only, with no spaces, up to 50 characters. For example: BF-Webinar.",
  );
  assert.deepEqual(
    problemsOf(withDraft((d) => (d.email02At = "2099-01-06T18:10"))),
    [{ field: "email02At", message: TEXT.email02Quarter }],
  );
  for (const at of ["2099-01-05T18:00", "2099-01-07T06:00"]) {
    assert.deepEqual(problemsOf(withDraft((d) => (d.email02At = at))), [
      { field: "email02At", message: TEXT.email02Day },
    ]);
  }
  assert.deepEqual(
    problemsOf(withDraft((d) => (d.email02At = "2099-01-06 18:00"))),
    [
      {
        field: "email02At",
        message: fill(TEXT.email02Format, { example: "2099-01-05" }),
      },
    ],
  );
  // A session at 00:30: 03 goes at 23:30 the day before, so 02 must be earlier.
  assert.deepEqual(
    problemsOf(
      withDraft((d) => {
        d.time = "00:30";
        d.email02At = "2099-01-06T23:30";
      }),
    ),
    [{ field: "email02At", message: TEXT.email02Before03 }],
  );
  assert.deepEqual(
    problemsOf(
      withDraft((d) => {
        d.time = "00:30";
        d.email02At = "2099-01-06T23:15";
      }),
    ),
    [],
  );
});

test("W3 §3a emails 05, 06 and 07 at the owner's own times (empty = planned): quarter hours; 05 after the webinar ends; 06 and 07 only with an offer; each before the offer ends and in order, an empty one counted at its planned time", () => {
  // The fixture runs Wed 7 Jan 2099 08:00–09:00 SAST; its offer ends Tue 13
  // Jan at 23:59. Planned: 05 Thu 8 Jan, 06 Sun 11 Jan, 07 Tue 13 Jan, 09:00.
  const set = (times, base = DRAFT) =>
    withDraft((d) => Object.assign(d, times), base);
  const noOffer = (times) =>
    set({ offerEndsDate: "", offerEndsTime: "", ...times });
  const only = (field, message) => [{ field, message }];
  const OFFER_END = "Tue 13 Jan at 23:59 SAST";
  const FIELDS = [
    ["email05At", "05"],
    ["email06At", "06"],
    ["email07At", "07"],
  ];

  // A compressed day, like the owner's test webinar: accepted, kept as typed.
  const compressed = {
    email05At: "2099-01-07T11:00",
    email06At: "2099-01-07T13:00",
    email07At: " 2099-01-07T15:00 ",
  };
  const checked = model.validateDraft(set(compressed), NOW);
  assert.equal(checked.ok, true, JSON.stringify(checked.problems));
  assert.deepEqual(
    [checked.draft.email05At, checked.draft.email06At, checked.draft.email07At],
    ["2099-01-07T11:00", "2099-01-07T13:00", "2099-01-07T15:00"],
  );
  assert.equal(
    model.validateDraft(set(compressed), new Date("2099-06-01T00:00:00Z")).ok,
    true,
    "never compared with the clock",
  );

  // The format and the quarter hour, for each field.
  for (const [field, email] of FIELDS) {
    for (const bad of [
      "2099-01-07 11:00",
      "2099-01-07T11:00:00",
      "2099-01-07T1100",
      "2099-02-30T11:00",
      "2099-01-07T24:00",
      "tomorrow",
    ]) {
      assert.deepEqual(
        problemsOf(set({ [field]: bad })),
        only(field, fill(TEXT.sendFormat, { email, example: "2099-01-05" })),
        `${field} ${bad}`,
      );
    }
    assert.deepEqual(
      problemsOf(set({ [field]: "2099-01-07T11:10" })),
      only(field, fill(TEXT.sendQuarter, { email })),
    );
    assert.deepEqual(
      problemsOf(set({ [field]: 42 })),
      only(field, TEXT.notText),
    );
    assert.deepEqual(
      problemsOf(set({ [field]: "2099-01-07T11:00\u0000" })),
      only(field, TEXT.control),
    );
  }

  // 05 after the webinar ends (the end itself is refused, as the schedule
  // refuses it), and before the offer ends.
  for (const at of [
    "2099-01-06T18:00",
    "2099-01-07T08:45",
    "2099-01-07T09:00",
  ]) {
    assert.deepEqual(
      problemsOf(set({ email05At: at })),
      only(
        "email05At",
        fill(TEXT.email05AfterEnd, { end: "Wed 7 Jan at 09:00 SAST" }),
      ),
      at,
    );
  }
  assert.deepEqual(problemsOf(set({ email05At: "2099-01-07T09:15" })), []);
  for (const at of ["2099-01-14T00:00", "2099-01-20T09:00"]) {
    assert.deepEqual(
      problemsOf(set({ email05At: at })),
      only(
        "email05At",
        fill(TEXT.sendBeforeOfferEnd, { email: "05", end: OFFER_END }),
      ),
      at,
    );
  }
  assert.deepEqual(
    problemsOf(noOffer({ email05At: "2099-01-20T09:00" })),
    [],
    "no offer: any time after the webinar",
  );

  // 06 and 07 only while an offer is set.
  assert.deepEqual(problemsOf(noOffer({})), []);
  for (const [field, email] of FIELDS.slice(1)) {
    assert.deepEqual(
      problemsOf(noOffer({ [field]: "2099-01-09T09:00" })),
      only(field, fill(TEXT.sendNeedsOffer, { email })),
    );
    assert.deepEqual(
      problemsOf(set({ [field]: "2099-01-14T09:00" })),
      only(field, fill(TEXT.sendBeforeOfferEnd, { email, end: OFFER_END })),
    );
  }

  // 06 after 05: an empty 05 counts at its planned time, Thu 8 Jan 09:00.
  assert.deepEqual(
    problemsOf(set({ email06At: "2099-01-08T09:00" })),
    only(
      "email06At",
      fill(TEXT.sendAfterPlanned, {
        email: "06",
        previous: "05",
        when: "Thu 8 Jan at 09:00 SAST",
      }),
    ),
  );
  assert.deepEqual(problemsOf(set({ email06At: "2099-01-08T09:15" })), []);
  assert.deepEqual(
    problemsOf(
      set({ email05At: "2099-01-07T11:00", email06At: "2099-01-07T11:00" }),
    ),
    only(
      "email06At",
      fill(TEXT.sendAfterChosen, { email: "06", previous: "05" }),
    ),
  );
  assert.deepEqual(
    problemsOf(
      set({ email05At: "2099-01-07T11:00", email06At: "2099-01-07T11:15" }),
    ),
    [],
  );
  // 07 after 06 (planned Sun 11 Jan 09:00, or the owner's own time).
  assert.deepEqual(
    problemsOf(set({ email07At: "2099-01-11T09:00" })),
    only(
      "email07At",
      fill(TEXT.sendAfterPlanned, {
        email: "07",
        previous: "06",
        when: "Sun 11 Jan at 09:00 SAST",
      }),
    ),
  );
  assert.deepEqual(
    problemsOf(
      set({ email06At: "2099-01-12T09:00", email07At: "2099-01-12T08:00" }),
    ),
    only(
      "email07At",
      fill(TEXT.sendAfterChosen, { email: "07", previous: "06" }),
    ),
  );
  // ... and before the next one while that one keeps its planned time.
  assert.deepEqual(
    problemsOf(set({ email05At: "2099-01-11T09:00" })),
    only(
      "email05At",
      fill(TEXT.sendBeforePlanned, {
        email: "05",
        next: "06",
        when: "Sun 11 Jan at 09:00 SAST",
      }),
    ),
  );
  assert.deepEqual(
    problemsOf(set({ email06At: "2099-01-13T09:00" })),
    only(
      "email06At",
      fill(TEXT.sendBeforePlanned, {
        email: "06",
        next: "07",
        when: "Tue 13 Jan at 09:00 SAST",
      }),
    ),
  );
  assert.deepEqual(
    problemsOf(
      set({ email05At: "2099-01-11T09:00", email06At: "2099-01-12T09:00" }),
    ),
    [],
  );
  // 07 is planned at the last 09:00 before the offer ends: a deadline at
  // midnight, in the early hours or at 09:00 counts the day before.
  for (const offerEndsTime of ["00:00", "01:59", "09:00"]) {
    assert.deepEqual(
      problemsOf(
        set({
          offerEndsDate: "2099-01-14",
          offerEndsTime,
          email06At: "2099-01-13T09:00",
        }),
      ),
      only(
        "email06At",
        fill(TEXT.sendBeforePlanned, {
          email: "06",
          next: "07",
          when: "Tue 13 Jan at 09:00 SAST",
        }),
      ),
      offerEndsTime,
    );
    // 07 left empty fits such a deadline by itself.
    assert.deepEqual(
      problemsOf(set({ offerEndsDate: "2099-01-14", offerEndsTime })),
      [],
      offerEndsTime,
    );
  }

  // Several at once, each against its own field, in form order.
  const several = problemsOf(
    set({
      email05At: "2099-01-07T09:00",
      email06At: "soon",
      email07At: "2099-01-07T15:10",
    }),
  );
  assert.deepEqual(
    several.map((p) => p.field),
    ["email05At", "email06At", "email07At"],
  );
  assertWellFormed(several, "05-07");
  // A window is checked only once its facts are valid: no start, no window;
  // an offer that ends with the webinar is named at the offer (W1's check).
  assert.deepEqual(
    fieldsOf(set({ time: "8", email05At: "2099-01-07T08:00" })),
    ["time"],
  );
  assert.deepEqual(
    problemsOf(
      set({
        offerEndsDate: "2099-01-07",
        offerEndsTime: "09:00",
        email05At: "2099-01-07T10:00",
      }),
    ),
    [{ field: "offerEndsDate", message: TEXT.offerAfterSession }],
  );
  // With an offer end, an email left empty is held to the deadline and the
  // order at its planned time too (review, 2 Dec 2026: otherwise Schedule
  // refused the whole run, 05 included). An offer ending on Fri 9 Jan puts
  // 06's planned Sun 11 Jan after it: 06 asks for a time. 07 (planned for
  // the 9th) is not named as well: setting 06 settles it.
  assert.deepEqual(
    problemsOf(set({ offerEndsDate: "2099-01-09", offerEndsTime: "23:59" })),
    [
      {
        field: "email06At",
        message: fill(TEXT.plannedAfterOfferEnd, {
          email: "06",
          when: "Sun 11 Jan at 09:00 SAST",
          end: "Fri 9 Jan at 23:59 SAST",
        }),
      },
    ],
  );
  assert.deepEqual(
    problemsOf(
      set({
        offerEndsDate: "2099-01-09",
        offerEndsTime: "23:59",
        email06At: "2099-01-08T12:00",
      }),
    ),
    [],
    "06 after 05's planned 09:00 on the 8th and before the end; 07 at its planned 09:00 on the 9th",
  );
  // Two planned emails out of order: an offer ending at 23:59 on the 11th
  // makes the 11th 07's planned day, the same 09:00 as 06's.
  assert.deepEqual(
    problemsOf(set({ offerEndsDate: "2099-01-11", offerEndsTime: "23:59" })),
    [
      {
        field: "email07At",
        message: fill(TEXT.plannedNotAfterPrevious, {
          email: "07",
          when: "Sun 11 Jan at 09:00 SAST",
          previous: "06",
          previousWhen: "Sun 11 Jan at 09:00 SAST",
        }),
      },
    ],
  );
  // A morning deadline plans 07 for the day before (W4), here 06's own day.
  // Exactly 09:00 is not before the deadline (verification, 2 Dec 2026).
  for (const offerEndsTime of ["08:00", "09:00"]) {
    assert.deepEqual(
      problemsOf(set({ offerEndsDate: "2099-01-12", offerEndsTime })),
      [
        {
          field: "email07At",
          message: fill(TEXT.plannedNotAfterPrevious, {
            email: "07",
            when: "Sun 11 Jan at 09:00 SAST",
            previous: "06",
            previousWhen: "Sun 11 Jan at 09:00 SAST",
          }),
        },
      ],
      offerEndsTime,
    );
  }
  // An offer ending the next evening: 06's planned Sunday is past it, and
  // 07's planned 09:00 on Thursday is not after 05's planned 09:00 on
  // Thursday. Both are named in the same save (verification, 2 Dec 2026: 07
  // used to surface only after 06 had a time).
  assert.deepEqual(
    problemsOf(set({ offerEndsDate: "2099-01-08", offerEndsTime: "23:59" })),
    [
      {
        field: "email06At",
        message: fill(TEXT.plannedAfterOfferEnd, {
          email: "06",
          when: "Sun 11 Jan at 09:00 SAST",
          end: "Thu 8 Jan at 23:59 SAST",
        }),
      },
      {
        field: "email07At",
        message: fill(TEXT.plannedNotAfterPrevious, {
          email: "07",
          when: "Thu 8 Jan at 09:00 SAST",
          previous: "05",
          previousWhen: "Thu 8 Jan at 09:00 SAST",
        }),
      },
    ],
  );
  // The same with 05 at the owner's own 10:00: 07 is named against it,
  // without quoting the typed time.
  assert.deepEqual(
    problemsOf(
      set({
        offerEndsDate: "2099-01-08",
        offerEndsTime: "23:59",
        email05At: "2099-01-08T10:00",
      }),
    ),
    [
      {
        field: "email06At",
        message: fill(TEXT.plannedAfterOfferEnd, {
          email: "06",
          when: "Sun 11 Jan at 09:00 SAST",
          end: "Thu 8 Jan at 23:59 SAST",
        }),
      },
      {
        field: "email07At",
        message: fill(TEXT.plannedNotAfterChosen, {
          email: "07",
          when: "Thu 8 Jan at 09:00 SAST",
          previous: "05",
        }),
      },
    ],
  );
  // Following both messages at once is accepted.
  assert.deepEqual(
    problemsOf(
      set({
        offerEndsDate: "2099-01-08",
        offerEndsTime: "23:59",
        email06At: "2099-01-08T12:00",
        email07At: "2099-01-08T18:00",
      }),
    ),
    [],
  );
  // An offer ending the same evening, 05 left empty and 06 set at 13:00:
  // 05's planned next morning is past the offer, so 05 asks for a time; 06 is
  // NOT told to go after that impossible planned 05 (verification, 2 Dec
  // 2026: "choose a later time" could never work), only to go before 07's
  // planned 09:00. Following both is accepted.
  assert.deepEqual(
    problemsOf(
      set({
        offerEndsDate: "2099-01-07",
        offerEndsTime: "23:59",
        email06At: "2099-01-07T13:00",
      }),
    ),
    [
      {
        field: "email05At",
        message: fill(TEXT.plannedAfterOfferEnd, {
          email: "05",
          when: "Thu 8 Jan at 09:00 SAST",
          end: "Wed 7 Jan at 23:59 SAST",
        }),
      },
      {
        field: "email06At",
        message: fill(TEXT.sendBeforePlanned, {
          email: "06",
          next: "07",
          when: "Wed 7 Jan at 09:00 SAST",
        }),
      },
    ],
  );
  assert.deepEqual(
    problemsOf(
      set({
        offerEndsDate: "2099-01-07",
        offerEndsTime: "23:59",
        email05At: "2099-01-07T10:00",
        email06At: "2099-01-07T13:00",
        email07At: "2099-01-07T15:00",
      }),
    ),
    [],
  );

  // A draft saved before these fields existed reads them as planned ("").
  const older = clone(DRAFT);
  delete older.email05At;
  delete older.email06At;
  delete older.email07At;
  assert.deepEqual(model.validateDraft(older, NOW), { ok: true, draft: DRAFT });
  assert.deepEqual(
    [DRAFT.email05At, DRAFT.email06At, DRAFT.email07At],
    ["", "", ""],
    "draftFromEvent: the planned times",
  );
});

test("W3 §3a the replay link is never a meeting's joining link (security review, 2 Dec 2026): the Zoom link itself and any /j/, /w/, /s/, /wc/ or /my/ link are refused; a recording's share link is fine", () => {
  // The public replay page prints the replay link, and a joining link may
  // carry the meeting's passcode.
  for (const replayUrl of [
    ZOOM,
    "https://us02web.zoom.us/j/12345678901?pwd=abc",
    "https://zoom.us/w/12345678901",
    "https://zoom.us/s/12345678901",
    "https://zoom.us/wc/join/12345678901",
    "https://zoom.us/my/heather",
  ]) {
    assert.deepEqual(
      problemsOf(
        withDraft((d) => {
          d.replayUrl = replayUrl;
        }),
      ),
      [{ field: "replayUrl", message: TEXT.replayIsJoinLink }],
      replayUrl,
    );
  }
  for (const replayUrl of [
    "https://zoom.us/rec/share/AbC123xyz",
    "https://us02web.zoom.us/rec/play/AbC123xyz",
    "https://www.youtube.com/watch?v=abc123",
    "https://vimeo.com/123456",
  ]) {
    assert.deepEqual(
      problemsOf(
        withDraft((d) => {
          d.replayUrl = replayUrl;
        }),
      ),
      [],
      replayUrl,
    );
  }
});

test("W3 §3a W1's own check surfaces: an offer that ends before the webinar ends is named at the offer's end date", () => {
  // The session runs 08:00–09:00 SAST on 7 January 2099.
  for (const [date, time] of [
    ["2099-01-07", "09:00"],
    ["2099-01-07", "08:30"],
    ["2099-01-06", "23:59"],
  ]) {
    assert.deepEqual(
      problemsOf(
        withDraft((d) => {
          d.offerEndsDate = date;
          d.offerEndsTime = time;
        }),
      ),
      [{ field: "offerEndsDate", message: TEXT.offerAfterSession }],
      `${date} ${time}`,
    );
  }
  // One minute after the end: W1's check passes. The planned 05 (the next
  // morning) and 06 now fall after this offer's end, so they ask for times
  // (review, 2 Dec 2026); 07 is settled by fixing 06.
  assert.deepEqual(
    problemsOf(
      withDraft((d) => {
        d.offerEndsDate = "2099-01-07";
        d.offerEndsTime = "09:01";
      }),
    ).map((problem) => problem.field),
    ["email05At", "email06At"],
  );
});

test("W3 §3a every W1 problem maps to the closest field with the model's words; duplicates collapse; nothing reaches W1 until the shape is right", () => {
  let forced = null;
  let w1Calls = 0;
  const forcing = loader({
    mocks: {
      "./config": {
        ...config,
        readCampaignConfig: (...args) => {
          w1Calls += 1;
          return forced ?? config.readCampaignConfig(...args);
        },
      },
    },
  })("lib/webinar-campaign/manager-model.ts");
  const invalid = (...problems) => ({ kind: "invalid", problems });
  const cases = [
    [
      invalid("BF_WEBINAR_STARTS_AT: must fall on a quarter hour"),
      [{ field: "time", message: TEXT.timeQuarter }],
    ],
    [
      invalid(
        "BF_WEBINAR_STARTS_AT: must start at 08:00 SAST, the session time in event.ts",
      ),
      [{ field: "time", message: TEXT.start }],
    ],
    [
      invalid(
        "BF_WEBINAR_STARTS_AT: must start on 2099-01-07 (SAST), the date in the event ID",
      ),
      [{ field: "date", message: TEXT.start }],
    ],
    [
      invalid(
        "BF_WEBINAR_STARTS_AT: missing or not an ISO 8601 date-time with an offset",
      ),
      [{ field: "date", message: TEXT.start }],
    ],
    [
      invalid(
        "BF_WEBINAR_ZOOM_URL: must be a shared Zoom joining link (/j/… or /w/…) in join mode",
      ),
      [{ field: "zoomUrl", message: TEXT.zoomPath }],
    ],
    [
      invalid(
        "BF_WEBINAR_REPLAY_URL: not an https address on an allowed replay host",
      ),
      [{ field: "replayUrl", message: TEXT.replayHost }],
    ],
    [
      invalid("BF_WEBINAR_OFFER_ENDS_AT: must be after the last session ends"),
      [{ field: "offerEndsDate", message: TEXT.offerAfterSession }],
    ],
    [
      invalid(
        "BF_WEBINAR_OFFER_ENDS_AT: not an ISO 8601 date-time with an offset",
      ),
      [{ field: "offerEndsDate", message: TEXT.offerEnd }],
    ],
    [
      invalid("BF_WEBINAR_OFFER_CODE: set without BF_WEBINAR_OFFER_ENDS_AT"),
      [{ field: "offerCode", message: TEXT.codeNeedsOffer }],
    ],
    [
      invalid(
        "BF_WEBINAR_OFFER_CODE: must be letters, digits or dashes, at most 50",
      ),
      [{ field: "offerCode", message: TEXT.codePattern }],
    ],
    [
      invalid("campaign definition: duration must be 15–480 minutes"),
      [{ field: "durationMinutes", message: TEXT.duration }],
    ],
    [
      invalid("campaign definition: session times must be HHMM (0000–2359)"),
      [{ field: "time", message: TEXT.time }],
    ],
    [
      invalid(
        "campaign definition: tags must be unique, lower-case and never retired",
      ),
      [{ field: "date", message: TEXT.tags }],
    ],
    [
      invalid("campaign definition: event facts are pending approval"),
      [
        {
          field: "form",
          message: fill(TEXT.other, {
            problem: "campaign definition: event facts are pending approval",
          }),
        },
      ],
    ],
    [
      invalid(
        "BF_WEBINAR_STARTS_AT: must fall on a quarter hour",
        "BF_WEBINAR_STARTS_AT: must fall on a quarter hour",
        "BF_WEBINAR_ZOOM_URL: is a personal joining link (it carries a tk token)",
      ),
      [
        { field: "time", message: TEXT.timeQuarter },
        { field: "zoomUrl", message: TEXT.zoomPath },
      ],
    ],
    [{ kind: "dormant" }, [{ field: "date", message: TEXT.start }]],
    [invalid(), [{ field: "form", message: TEXT.start }]],
  ];
  for (const [result, expected] of cases) {
    forced = result;
    const checked = forcing.validateDraft(clone(DRAFT), NOW);
    OUTPUTS.push(JSON.stringify(checked));
    assert.deepEqual(
      checked,
      { ok: false, problems: expected },
      JSON.stringify(result),
    );
  }
  forced = null;
  assert.equal(forcing.validateDraft(clone(DRAFT), NOW).ok, true);
  // A draft with a shape problem never reaches W1's check.
  const before = w1Calls;
  assert.equal(
    forcing.validateDraft(
      withDraft((d) => (d.time = "8")),
      NOW,
    ).ok,
    false,
  );
  assert.equal(w1Calls, before);
});

test("W3 §3a no problem ever quotes a value: not the Zoom link, the code, the words or an address", () => {
  const secretish = [
    "https://zoom.us/j/1?tk=personaltoken123",
    "http://zoom.us/j/424242",
    "https://zoom.us/meeting/register/abcdef9",
    `https://evil.example/j/${ZOOM_NUMBER}?pwd=${ZOOM_PASS}`,
  ];
  for (const zoomUrl of secretish) {
    const text = JSON.stringify(
      problemsOf(withDraft((d) => (d.zoomUrl = zoomUrl))),
    );
    for (const part of [
      "personaltoken123",
      "424242",
      "abcdef9",
      ZOOM_PASS,
      ZOOM_NUMBER,
    ]) {
      assert.ok(!text.includes(part), part);
    }
  }
  const code = JSON.stringify(
    problemsOf(withDraft((d) => (d.offerCode = "c@de!"))),
  );
  assert.ok(!code.includes("c@de!"));
  const words = JSON.stringify(
    problemsOf(
      withDraft(
        (d) => (d.words.page.headline = `Secretword ${"x".repeat(90)}`),
      ),
    ),
  );
  assert.ok(!words.includes("Secretword"));
  const replay = JSON.stringify(
    problemsOf(withDraft((d) => (d.replayUrl = "https://ann@example.com/r"))),
  );
  assert.ok(!replay.includes("ann@example.com"));
});

test("W3 §3a the rules are time-independent: the clock only dates the examples (SAST), so a published draft never turns invalid", () => {
  for (const now of [
    new Date(0),
    new Date("2026-12-02T06:00:00Z"),
    new Date("2100-06-01T00:00:00Z"),
    new Date(Number.NaN),
    undefined,
  ]) {
    assert.deepEqual(model.validateDraft(DRAFT, now), {
      ok: true,
      draft: DRAFT,
    });
  }
  const example = (now) =>
    model.validateDraft(
      withDraft((d) => (d.date = "x")),
      now,
    ).problems[0].message;
  assert.equal(example(NOW), fill(TEXT.date, { example: "2099-01-05" }));
  assert.equal(
    example(new Date("2099-01-05T22:30:00Z")),
    fill(TEXT.date, { example: "2099-01-06" }),
    "00:30 SAST is the next day",
  );
  assert.equal(
    example(new Date(Number.NaN)),
    fill(TEXT.date, { example: "2027-01-27" }),
  );
});

// ── §3b manager-store.ts ────────────────────────────────────────────────────

/** The store module with a console the test can read. */
function storeModule() {
  const log = capture();
  const S = loader({ console: log.console })(
    "lib/webinar-campaign/manager-store.ts",
  );
  return { S, log };
}
const storeDeps = (db, extra = {}) => ({
  store: STORE,
  fetch: db.handle,
  ...extra,
});
const FAILED = { kind: "failed" };
const STORE_LOG_LINE =
  /^\[manager\] (read live|read event|list events|create event|save draft|publish|mark prepared|switch off) failed: (HTTP \d{3}|timeout|network error|unreadable body|invalid JSON|unexpected response|unexpected body|invalid stored draft|invalid input|unusable store settings|response too large|unexpected error)$/;

/** A fetch that answers `respond(url, init, n)` and records each call. */
function scripted(respond) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return respond(url, init, calls.length);
  };
  return { calls, fetch };
}

/**
 * The delays the code under test passes to setTimeout while `run` runs
 * (zero-delay scheduling by the runtime itself is left out).
 */
async function delaysOf(run) {
  const real = globalThis.setTimeout;
  const delays = [];
  globalThis.setTimeout = (fn, ms, ...rest) => {
    if (typeof ms === "number" && ms > 0) delays.push(ms);
    return real(fn, ms, ...rest);
  };
  try {
    await run();
  } finally {
    globalThis.setTimeout = real;
  }
  return delays;
}

test("W3 §3b every call: the RPC address, POST, both key headers, JSON, no redirect, no cache, an abort signal; the validated draft is what is sent; never the global fetch", async () => {
  let globalTouched = 0;
  const S = loader({
    fetch: () => {
      globalTouched += 1;
      throw new Error("the global fetch must never be used");
    },
  })("lib/webinar-campaign/manager-store.ts");
  const db = fakeStore();
  const d = storeDeps(db);
  await S.readLive(d);
  await S.readEvent(d, DRAFT_ID);
  await S.listEvents(d);
  await S.createEvent(d, DRAFT_ID, DRAFT);
  await S.saveDraft(d, DRAFT_ID, DRAFT, 1);
  await S.publishEvent(d, DRAFT_ID, 2);
  await S.markPrepared(d, DRAFT_ID, 2);
  await S.switchOff(d);
  assert.equal(globalTouched, 0, "only the injected fetch");
  assert.equal(db.calls.length, 8);
  for (const call of db.calls) {
    assert.equal(call.url, `${STORE_URL}${RPC_PREFIX}${call.fn}`);
    assert.equal(call.init.method, "POST");
    assert.equal(call.init.redirect, "error");
    assert.equal(call.init.cache, "no-store");
    assert.ok(call.init.signal instanceof AbortSignal);
    assert.deepEqual(call.init.headers, {
      apikey: STORE_KEY,
      Authorization: `Bearer ${STORE_KEY}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    });
    assert.equal(typeof call.init.body, "string");
  }
  const sent = (fn) => db.calls.find((call) => call.fn === fn).body;
  assert.deepEqual(sent("webinar_manager_get"), { p_event_id: DRAFT_ID });
  assert.deepEqual(sent("webinar_manager_create"), {
    p_event_id: DRAFT_ID,
    p_draft: clone(DRAFT),
  });
  assert.deepEqual(sent("webinar_manager_save"), {
    p_event_id: DRAFT_ID,
    p_draft: clone(DRAFT),
    p_revision: 1,
  });
  assert.deepEqual(sent("webinar_manager_publish"), {
    p_event_id: DRAFT_ID,
    p_revision: 2,
  });
  assert.deepEqual(sent("webinar_manager_live"), {});
  assert.deepEqual(sent("webinar_manager_switch_off"), {});
  // The normalised draft travels, never the raw one.
  const db2 = fakeStore();
  assert.equal(
    await S.createEvent(
      storeDeps(db2),
      DRAFT_ID,
      withDraft((x) => {
        x.extra = "dropped";
        x.words.page.headline = `  ${x.words.page.headline} `;
        x.words.page.get = [...x.words.page.get, ""];
      }),
    ),
    "created",
  );
  assert.deepEqual(db2.calls[0].body.p_draft, clone(DRAFT));
});

test("W3 §3b invalid input is refused before any request: the store settings, the id, the revision, a draft that fails validateDraft or names another date", async () => {
  const { S, log } = storeModule();
  const db = fakeStore();
  const d = storeDeps(db);
  for (const id of ["webinar-2099-1-7", ` ${DRAFT_ID}`, "", "../etc", null]) {
    assert.deepEqual(await S.readEvent(d, id), FAILED, String(id));
    assert.equal(await S.markPrepared(d, id, 1), "failed", String(id));
    assert.equal(await S.publishEvent(d, id, 1), "failed", String(id));
  }
  assert.equal(await S.createEvent(d, "webinar-2099-01-08", DRAFT), "failed");
  assert.equal(
    await S.createEvent(
      d,
      DRAFT_ID,
      withDraft((x) => (x.time = "08:05")),
    ),
    "failed",
  );
  assert.equal(await S.createEvent(d, DRAFT_ID, null), "failed");
  for (const revision of [0, -1, 1.5, "1", Number.NaN, 2 ** 53, null]) {
    assert.deepEqual(
      await S.saveDraft(d, DRAFT_ID, DRAFT, revision),
      FAILED,
      String(revision),
    );
    assert.equal(
      await S.publishEvent(d, DRAFT_ID, revision),
      "failed",
      String(revision),
    );
    assert.equal(
      await S.markPrepared(d, DRAFT_ID, revision),
      "failed",
      String(revision),
    );
  }
  assert.deepEqual(
    await S.saveDraft(
      d,
      DRAFT_ID,
      withDraft((x) => (x.zoomUrl = "")),
      1,
    ),
    FAILED,
  );
  assert.deepEqual(
    await S.saveDraft(d, NEXT_ID, DRAFT, 1),
    FAILED,
    "a draft for another date",
  );
  for (const store of [
    { origin: "http://evil.example", key: STORE_KEY },
    { origin: `${STORE_URL}/`, key: STORE_KEY },
    { origin: STORE_URL, key: "short" },
    { origin: STORE_URL, key: `${STORE_KEY} space` },
    null,
  ]) {
    assert.deepEqual(await S.readLive({ store, fetch: db.handle }), FAILED);
    assert.equal(await S.switchOff({ store, fetch: db.handle }), "failed");
  }
  assert.deepEqual(await S.readLive({ store: STORE, fetch: "fetch" }), FAILED);
  assert.equal(db.calls.length, 0, "no request at all");
  assert.ok(log.lines.length > 0);
  for (const line of log.lines) assert.match(line, STORE_LOG_LINE);
  assert.ok(log.lines.includes("[manager] read event failed: invalid input"));
  assert.ok(
    log.lines.includes("[manager] read live failed: unusable store settings"),
  );
});

test("W3 §3b the 004 round trip: create, exists, save, stale, missing, publish, live, get, list, set-once prepare, switch off", async () => {
  const { S } = storeModule();
  const db = fakeStore();
  const d = storeDeps(db);
  assert.deepEqual(await S.readLive(d), { kind: "ok", live: null });
  assert.deepEqual(await S.listEvents(d), { kind: "ok", events: [] });
  assert.deepEqual(await S.readEvent(d, DRAFT_ID), { kind: "ok", row: null });
  assert.equal(await S.createEvent(d, DRAFT_ID, DRAFT), "created");
  assert.equal(await S.createEvent(d, DRAFT_ID, DRAFT), "exists");
  const edited = withDraft(
    (x) => (x.words.page.closingBody = "See you there."),
  );
  assert.deepEqual(await S.saveDraft(d, DRAFT_ID, edited, 1), {
    kind: "saved",
    revision: 2,
  });
  assert.deepEqual(await S.saveDraft(d, DRAFT_ID, edited, 1), {
    kind: "stale",
  });
  const next = withDraft((x) => {
    x.date = "2099-02-03";
    x.offerEndsDate = "2099-02-09";
  });
  assert.deepEqual(await S.saveDraft(d, NEXT_ID, next, 1), { kind: "missing" });
  assert.equal(await S.publishEvent(d, DRAFT_ID, 1), "stale");
  assert.equal(await S.publishEvent(d, NEXT_ID, 1), "missing");
  assert.deepEqual(await S.readLive(d), { kind: "ok", live: null }, "not yet");
  assert.equal(await S.publishEvent(d, DRAFT_ID, 2), "published");
  const live = await S.readLive(d);
  assert.equal(live.kind, "ok");
  assert.equal(live.live.eventId, DRAFT_ID);
  assert.deepEqual(live.live.published, edited);
  assert.match(
    live.live.publishedAt,
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/,
  );
  const row = await S.readEvent(d, DRAFT_ID);
  assert.deepEqual(row, {
    kind: "ok",
    row: {
      eventId: DRAFT_ID,
      draft: edited,
      published: edited,
      revision: 2,
      preparedAt: null,
      publishedAt: live.live.publishedAt,
    },
  });
  assert.equal(await S.markPrepared(d, DRAFT_ID, 1), "stale", "not the read");
  assert.equal((await S.readEvent(d, DRAFT_ID)).row.preparedAt, null);
  assert.equal(await S.markPrepared(d, DRAFT_ID, 2), "ok");
  const prepared = (await S.readEvent(d, DRAFT_ID)).row.preparedAt;
  assert.match(prepared, /Z$/);
  assert.equal(await S.markPrepared(d, DRAFT_ID, 2), "ok");
  assert.equal(
    (await S.readEvent(d, DRAFT_ID)).row.preparedAt,
    prepared,
    "set once",
  );
  assert.equal(await S.markPrepared(d, NEXT_ID, 1), "missing");
  // Prepared: another start time is locked out; the words still save.
  assert.deepEqual(
    await S.saveDraft(
      d,
      DRAFT_ID,
      withDraft((x) => {
        x.words.page.closingBody = "See you there.";
        x.time = "09:00";
      }),
      2,
    ),
    { kind: "locked" },
  );
  assert.deepEqual(await S.saveDraft(d, DRAFT_ID, edited, 2), {
    kind: "saved",
    revision: 3,
  });
  assert.equal(await S.markPrepared(d, DRAFT_ID, 3), "ok", "kept, not moved");
  assert.equal((await S.readEvent(d, DRAFT_ID)).row.preparedAt, prepared);
  assert.equal(await S.createEvent(d, NEXT_ID, next), "created");
  const listed = await S.listEvents(d);
  assert.deepEqual(
    listed.events.map((e) => [
      e.eventId,
      e.hasPublished,
      e.current,
      e.preparedAt !== null,
    ]),
    [
      [NEXT_ID, false, false, false],
      [DRAFT_ID, true, true, true],
    ],
    "newest (latest date) first",
  );
  assert.equal(await S.switchOff(d), "ok");
  assert.deepEqual(await S.readLive(d), { kind: "ok", live: null });
  assert.ok((await S.listEvents(d)).events.every((e) => !e.current));
  assert.ok(
    (await S.readEvent(d, DRAFT_ID)).row.published,
    "switching off keeps the webinar",
  );
});

test("W3 §3b strict answers: anything unexpected is a failure, never a guess", async () => {
  const { S, log } = storeModule();
  const published = clone(DRAFT);
  const liveBody = {
    event_id: DRAFT_ID,
    published,
    published_at: "2099-01-04T06:15:30.123456+00:00",
  };
  const answering = (respond) => ({
    store: STORE,
    fetch: scripted(respond).fetch,
  });
  assert.equal(
    (await S.readLive(answering(() => Response.json(liveBody)))).kind,
    "ok",
  );
  for (const respond of [
    () => Response.json({ ...liveBody, extra: 1 }),
    () => Response.json({ ...liveBody, event_id: "webinar-2099-01-08" }),
    () => Response.json({ ...liveBody, event_id: "Webinar-2099-01-07" }),
    () =>
      Response.json({
        ...liveBody,
        published: { ...published, time: "08:05" },
      }),
    () => Response.json({ ...liveBody, published: null }),
    () => Response.json({ ...liveBody, published_at: "yesterday" }),
    () => Response.json({ ...liveBody, published_at: null }),
    () => Response.json([liveBody]),
    () => Response.json("null"),
    () => new Response(null, { status: 204 }),
    () => new Response("{", { status: 200 }),
    () => new Response("boom", { status: 500 }),
    () => new Response("moved", { status: 302 }),
    () => new Response(new Uint8Array([0x7b, 0xff, 0xfe, 0x7d])),
    () => new Response("x".repeat(300_000)),
    () => {
      throw new TypeError("network");
    },
  ]) {
    assert.deepEqual(await S.readLive(answering(respond)), FAILED);
  }
  // A JSON null is "no live webinar"; an empty 200 body is not.
  assert.deepEqual(await S.readLive(answering(() => Response.json(null))), {
    kind: "ok",
    live: null,
  });
  assert.deepEqual(
    await S.readLive(answering(() => new Response("", { status: 200 }))),
    FAILED,
  );
  for (const [answer, expected] of [
    [{ result: "saved", revision: 5 }, FAILED],
    [{ result: "saved", revision: 2, extra: true }, FAILED],
    [{ result: "saved" }, FAILED],
    [{ result: "stale", revision: 2 }, FAILED],
    [{ result: "Stale" }, FAILED],
    [{ result: "published" }, FAILED],
    [[{ result: "saved", revision: 2 }], FAILED],
    [{ result: "stale" }, { kind: "stale" }],
    [{ result: "missing" }, { kind: "missing" }],
    [
      { result: "saved", revision: 2 },
      { kind: "saved", revision: 2 },
    ],
  ]) {
    assert.deepEqual(
      await S.saveDraft(
        answering(() => Response.json(answer)),
        DRAFT_ID,
        DRAFT,
        1,
      ),
      expected,
      JSON.stringify(answer),
    );
  }
  for (const [answer, expected] of [
    [{ result: "created", revision: 1 }, "created"],
    [{ result: "exists" }, "exists"],
    [{ result: "created", revision: 2 }, "failed"],
    [{ result: "created" }, "failed"],
    [{ result: "exists", revision: 1 }, "failed"],
    [{ result: "saved", revision: 1 }, "failed"],
    [null, "failed"],
  ]) {
    assert.equal(
      await S.createEvent(
        answering(() => Response.json(answer)),
        DRAFT_ID,
        DRAFT,
      ),
      expected,
      JSON.stringify(answer),
    );
  }
  for (const [answer, expected] of [
    [{ result: "published" }, "published"],
    [{ result: "stale" }, "stale"],
    [{ result: "missing" }, "missing"],
    [{ result: "PUBLISHED" }, "failed"],
    [{ result: "published", at: 1 }, "failed"],
    [{ result: "saved", revision: 2 }, "failed"],
    [[], "failed"],
  ]) {
    assert.equal(
      await S.publishEvent(
        answering(() => Response.json(answer)),
        DRAFT_ID,
        1,
      ),
      expected,
      JSON.stringify(answer),
    );
  }
  // Void functions: no body, an empty body or JSON null; anything else fails.
  for (const respond of [
    () => new Response(null, { status: 204 }),
    () => new Response("", { status: 200 }),
    () => Response.json(null),
  ]) {
    assert.equal(await S.switchOff(answering(respond)), "ok");
    assert.equal(
      await S.markPrepared(answering(respond), DRAFT_ID, 1),
      "failed",
      "the lock answers a result word",
    );
  }
  for (const respond of [
    () => Response.json({ result: "ok" }),
    () => Response.json(""),
    () => new Response("nope", { status: 404 }),
  ]) {
    assert.equal(await S.switchOff(answering(respond)), "failed");
    assert.equal(
      await S.markPrepared(answering(respond), DRAFT_ID, 1),
      "failed",
    );
  }
  for (const [word, expected] of [
    ["marked", "ok"],
    ["stale", "stale"],
    ["missing", "missing"],
    ["locked", "failed"],
    ["published", "failed"],
  ]) {
    assert.equal(
      await S.markPrepared(
        answering(() => Response.json({ result: word })),
        DRAFT_ID,
        1,
      ),
      expected,
      word,
    );
  }
  assert.equal(
    await S.markPrepared(
      answering(() => Response.json({ result: "marked", extra: 1 })),
      DRAFT_ID,
      1,
    ),
    "failed",
    "exact keys only",
  );
  for (const line of log.lines) assert.match(line, STORE_LOG_LINE);
  assert.ok(log.lines.includes("[manager] read live failed: HTTP 500"));
  assert.ok(log.lines.includes("[manager] read live failed: invalid JSON"));
  assert.ok(
    log.lines.includes("[manager] read live failed: response too large"),
  );
  assert.ok(log.lines.includes("[manager] read live failed: network error"));
  assert.ok(log.lines.includes("[manager] read live failed: unreadable body"));
});

test("W3 §3b deadlines: 2 s for the live read, 5 s for every other call, timeoutMs overrides up to 30 s; a hung store answers at its deadline", async () => {
  const { S, log } = storeModule();
  const db = fakeStore();
  db.seed(DRAFT);
  const d = storeDeps(db);
  assert.deepEqual(await delaysOf(() => S.readLive(d)), [2000]);
  for (const [name, run] of [
    ["get", () => S.readEvent(d, DRAFT_ID)],
    ["list", () => S.listEvents(d)],
    ["create", () => S.createEvent(d, DRAFT_ID, DRAFT)],
    ["save", () => S.saveDraft(d, DRAFT_ID, DRAFT, 1)],
    ["publish", () => S.publishEvent(d, DRAFT_ID, 2)],
    ["prepared", () => S.markPrepared(d, DRAFT_ID, 1)],
    ["switch off", () => S.switchOff(d)],
  ]) {
    assert.deepEqual(await delaysOf(run), [5000], name);
  }
  for (const [timeoutMs, expected] of [
    [60, 60],
    [1500.7, 1500],
    [99_999, 30_000],
    [0, 2000],
    [-5, 2000],
    [Number.NaN, 2000],
    [Number.POSITIVE_INFINITY, 2000],
    ["100", 2000],
  ]) {
    assert.deepEqual(
      await delaysOf(() => S.readLive(storeDeps(db, { timeoutMs }))),
      [expected],
      String(timeoutMs),
    );
  }
  const hung = fakeStore();
  hung.state.hang = true;
  const started = performance.now();
  assert.deepEqual(
    await S.readLive(storeDeps(hung, { timeoutMs: 50 })),
    FAILED,
  );
  assert.equal(
    await S.publishEvent(storeDeps(hung, { timeoutMs: 50 }), DRAFT_ID, 1),
    "failed",
  );
  assert.ok(performance.now() - started < 2000, "answered at the deadline");
  assert.ok(
    hung.calls.every((call) => call.init.signal.aborted),
    "aborted",
  );
  assert.ok(log.lines.includes("[manager] read live failed: timeout"));
  assert.ok(log.lines.includes("[manager] publish failed: timeout"));
});

test("W3 §3b timestamps come back as ISO 8601 UTC for every PostgREST spelling of an offset; impossible ones fail", async () => {
  const { S } = storeModule();
  const answerAt = (published_at) => ({
    store: STORE,
    fetch: async () =>
      Response.json({
        event_id: DRAFT_ID,
        published: clone(DRAFT),
        published_at,
      }),
  });
  for (const [stamp, iso] of [
    ["2099-01-04T06:15:30.123456+00:00", "2099-01-04T06:15:30.123Z"],
    ["2099-01-04T06:15:30+00:00", "2099-01-04T06:15:30.000Z"],
    ["2099-01-04T06:15:30Z", "2099-01-04T06:15:30.000Z"],
    ["2099-01-04T06:15:30.5+00", "2099-01-04T06:15:30.500Z"],
    ["2099-01-04T08:15:30+0200", "2099-01-04T06:15:30.000Z"],
    ["2099-01-04T00:45:30-05:30", "2099-01-04T06:15:30.000Z"],
  ]) {
    const read = await S.readLive(answerAt(stamp));
    assert.equal(read.kind, "ok", stamp);
    assert.equal(read.live.publishedAt, iso, stamp);
  }
  for (const stamp of [
    "2099-02-30T00:00:00+00:00",
    "2099-01-04T24:00:00+00:00",
    "2099-01-04 06:15:30+00:00",
    "2099-01-04T06:15:30+15:00",
    "2099-01-04T06:15:30",
    "0999-01-04T06:15:30Z",
    1700000000,
  ]) {
    assert.deepEqual(await S.readLive(answerAt(stamp)), FAILED, String(stamp));
  }
});

test("W3 §3b stored drafts are re-validated on every read: an invalid draft or published copy, or one naming another date, fails and is never served; a valid one comes back normalised", async () => {
  const { S, log } = storeModule();
  const at = "2099-01-04T06:00:01.000456+00:00";
  const rowWith = (draft, published = null) => ({
    event_id: DRAFT_ID,
    draft,
    published,
    revision: 3,
    prepared_at: null,
    published_at: published === null ? null : at,
    created_at: at,
    updated_at: at,
  });
  const answering = (body) => ({
    store: STORE,
    fetch: async () => Response.json(body),
  });
  const invalid = [
    withDraft((x) => (x.words.page.headline = "[Headline — pending approval]")),
    withDraft((x) => (x.zoomUrl = "https://zoom.us/j/1?tk=personal")),
    withDraft((x) => (x.words.page.closingBody = "line\nbreak")),
    withDraft((x) => (x.version = 2)),
    withDraft((x) => (x.date = "2099-01-08")),
    withDraft((x) => {
      x.offerEndsDate = "2099-01-06";
      x.offerEndsTime = "23:59";
    }),
    "a string",
    [],
  ];
  for (const bad of invalid) {
    assert.deepEqual(
      await S.readEvent(answering(rowWith(bad)), DRAFT_ID),
      FAILED,
    );
    assert.deepEqual(
      await S.readEvent(answering(rowWith(clone(DRAFT), bad)), DRAFT_ID),
      FAILED,
      "the published copy too",
    );
    assert.deepEqual(
      await S.readLive(
        answering({ event_id: DRAFT_ID, published: bad, published_at: at }),
      ),
      FAILED,
    );
  }
  assert.ok(
    log.lines.includes("[manager] read event failed: invalid stored draft"),
  );
  assert.ok(
    log.lines.includes("[manager] read live failed: invalid stored draft"),
  );
  // Shape of the row: the pair, the revision, the id.
  for (const row of [
    { ...rowWith(clone(DRAFT)), published_at: at },
    { ...rowWith(clone(DRAFT), clone(DRAFT)), published_at: null },
    { ...rowWith(clone(DRAFT)), revision: 0 },
    { ...rowWith(clone(DRAFT)), revision: "3" },
    { ...rowWith(clone(DRAFT)), event_id: NEXT_ID },
    { ...rowWith(clone(DRAFT)), created_at: null },
  ]) {
    assert.deepEqual(await S.readEvent(answering(row), DRAFT_ID), FAILED);
  }
  // A stored draft with extra keys or loose spacing is served normalised.
  const loose = withDraft((x) => {
    x.extra = "dropped";
    x.words.page.headline = ` ${x.words.page.headline}  `;
  });
  const read = await S.readEvent(answering(rowWith(loose, loose)), DRAFT_ID);
  assert.equal(read.kind, "ok");
  assert.deepEqual(read.row.draft, clone(DRAFT));
  assert.deepEqual(read.row.published, clone(DRAFT));
});

test("W3 §3b the list: at most 50, at most one current, no repeated id, has_published agrees with published_at", async () => {
  const { S } = storeModule();
  const at = "2099-01-04T06:00:01+00:00";
  const item = (n, extra = {}) => ({
    event_id: `webinar-2099-01-${String(n).padStart(2, "0")}`,
    has_published: false,
    prepared_at: null,
    published_at: null,
    updated_at: at,
    current: false,
    ...extra,
  });
  const answering = (body) => ({
    store: STORE,
    fetch: async () => Response.json(body),
  });
  const fifty = Array.from({ length: 50 }, (_, i) =>
    item((i % 28) + 1, {
      event_id: `webinar-${2099 - Math.floor(i / 28)}-01-${String((i % 28) + 1).padStart(2, "0")}`,
    }),
  );
  assert.equal((await S.listEvents(answering(fifty))).events.length, 50);
  const one = await S.listEvents(
    answering([
      item(7, {
        has_published: true,
        published_at: at,
        prepared_at: "2099-01-04T07:00:00+00:00",
        current: true,
      }),
    ]),
  );
  assert.deepEqual(one, {
    kind: "ok",
    events: [
      {
        eventId: "webinar-2099-01-07",
        hasPublished: true,
        preparedAt: "2099-01-04T07:00:00.000Z",
        publishedAt: "2099-01-04T06:00:01.000Z",
        updatedAt: "2099-01-04T06:00:01.000Z",
        current: true,
      },
    ],
  });
  for (const body of [
    [...fifty, item(29)],
    [item(7), item(7)],
    [item(7, { current: true }), item(8, { current: true })],
    [item(7, { has_published: true })],
    [item(7, { published_at: at })],
    [item(7, { current: "yes" })],
    [item(7, { event_id: "webinar-7" })],
    [{ ...item(7), extra: 1 }],
    { events: [] },
    null,
  ]) {
    assert.deepEqual(await S.listEvents(answering(body)), FAILED);
  }
});

// ── §3c event-source.ts ─────────────────────────────────────────────────────

/** event-source.ts in its own module graph (one server instance), on a fake clock. */
function sourceWorld({ env = MANAGER_ENV, db = fakeStore(), mocks = {} } = {}) {
  const log = capture();
  const L = loader({ env, fetch: db.handle, console: log.console, mocks });
  const es = L("lib/webinar-campaign/event-source.ts");
  let clock = NOW.getTime();
  return {
    L,
    es,
    db,
    log,
    env,
    EVENT: L("lib/webinar-campaign/event.ts").EVENT,
    CAMPAIGN: L("lib/webinar-campaign/campaign.ts").CAMPAIGN,
    readCampaignConfig: L("lib/webinar-campaign/config.ts").readCampaignConfig,
    deps: (extra = {}) => ({
      env,
      fetch: db.handle,
      now: () => new Date(clock),
      ...extra,
    }),
    tick(ms) {
      clock += ms;
    },
    load(extra) {
      return es.loadCampaignContext(this.deps(extra));
    },
  };
}

const liveReads = (db) => db.count("webinar_manager_live");
const UNAVAILABLE = {
  kind: "invalid",
  problems: ["webinar manager: the store is unavailable"],
};

test("W3 §3c the switch: BF_WEBINAR_MANAGER 'on' (trimmed, any case) is manager mode, anything else classic; the cache's windows are the spec's", () => {
  const es = L0("lib/webinar-campaign/event-source.ts");
  for (const value of ["on", " On ", "ON", "on\n", "\toN "]) {
    assert.equal(es.isManagerMode({ BF_WEBINAR_MANAGER: value }), true, value);
  }
  for (const value of [
    undefined,
    "",
    "off",
    "true",
    "1",
    "yes",
    "onn",
    "o n",
  ]) {
    assert.equal(
      es.isManagerMode(
        value === undefined ? {} : { BF_WEBINAR_MANAGER: value },
      ),
      false,
      String(value),
    );
  }
  assert.equal(SETTINGS.manager, "BF_WEBINAR_MANAGER");
  assert.equal(es.CONTEXT_FRESH_MS, 30_000);
  assert.equal(es.CONTEXT_STALE_MS, 600_000);
  assert.equal(es.STORE_UNAVAILABLE, UNAVAILABLE.problems[0]);
});

test("W3 §3c classic mode is W1/W2 exactly: event.ts, CAMPAIGN and the environment object itself, W1's own config; no read, no clock, no log, and synchronous", async () => {
  const time = EVENT.sessions[0]?.time ?? "0800";
  const start = `${EVENT.id.slice(8)}T${time.slice(0, 2)}:${time.slice(2)}:00+02:00`;
  const bases = [
    { ...REPORT_ENV },
    { ...REPORT_ENV, BF_WEBINAR_STARTS_AT: start, BF_WEBINAR_ZOOM_URL: ZOOM },
    {
      ...REPORT_ENV,
      BF_WEBINAR_STARTS_AT: start,
      BF_WEBINAR_ZOOM_URL: "http://evil.example/j/1",
    },
  ];
  const kinds = new Set();
  for (const base of bases) {
    for (const flag of [undefined, "", "off", "yes", "onn"]) {
      const env =
        flag === undefined ? base : { ...base, BF_WEBINAR_MANAGER: flag };
      const w = sourceWorld({ env });
      const untouched = {
        now: () => {
          throw new Error("classic mode reads no clock");
        },
        fetch: () => {
          throw new Error("classic mode reads no store");
        },
      };
      const ctx = await w.load(untouched);
      assert.equal(ctx.mode, "classic");
      assert.equal(ctx.event, w.EVENT);
      assert.equal(ctx.definition, w.CAMPAIGN);
      assert.equal(ctx.settings, env, "the very same settings object");
      assert.deepEqual(ctx.config, w.readCampaignConfig(env, w.CAMPAIGN));
      kinds.add(ctx.config.kind);
      const sync = w.es.withCampaignContext(w.deps(untouched), (c) => c);
      assert.ok(!(sync instanceof Promise), "no promise in classic mode");
      assert.deepEqual(sync.config, ctx.config);
      assert.equal(w.db.calls.length, 0);
      assert.deepEqual(w.log.lines, []);
    }
  }
  assert.ok(kinds.has("dormant") && kinds.has("invalid"), [...kinds].join());
});

test("W3 §3c manager mode, live: the published webinar only; every BF_WEBINAR_* value in the environment ignored (the switch stays); other settings kept", async () => {
  const w = sourceWorld();
  w.db.seed(DRAFT);
  const ctx = await w.load();
  assert.equal(ctx.mode, "manager");
  assert.equal(ctx.config.kind, "ready", JSON.stringify(ctx.config));
  assert.deepEqual(ctx.event, EVENT_FX);
  assert.deepEqual(ctx.definition, campaignFor(EVENT_FX));
  const s = ctx.settings;
  assert.equal(s.BF_WEBINAR_STARTS_AT, "2099-01-07T08:00:00+02:00");
  assert.equal(s.BF_WEBINAR_ZOOM_URL, ZOOM);
  assert.equal(s.BF_WEBINAR_OFFER_ENDS_AT, "2099-01-13T23:59:00+02:00");
  assert.equal(s.BF_WEBINAR_REPLAY_URL, undefined, "the env's replay link");
  assert.equal(s.BF_WEBINAR_OFFER_CODE, undefined, "the env's code");
  assert.deepEqual(
    Object.keys(s)
      .filter((name) => name.startsWith("BF_WEBINAR_"))
      .sort(),
    [
      "BF_WEBINAR_MANAGER",
      "BF_WEBINAR_OFFER_CODE",
      "BF_WEBINAR_OFFER_ENDS_AT",
      "BF_WEBINAR_REPLAY_URL",
      "BF_WEBINAR_STARTS_AT",
      "BF_WEBINAR_ZOOM_URL",
    ],
  );
  assert.equal(s.BF_WEBINAR_MANAGER, " On ", "the switch itself stays");
  for (const name of [
    ...Object.keys(REPORT_ENV),
    ...Object.keys(LIMITER_ENV),
  ]) {
    assert.equal(s[name], MANAGER_ENV[name], name);
  }
  assert.equal(
    w.readCampaignConfig(s, ctx.definition).kind,
    "ready",
    "the handlers reach the same state",
  );
  const { campaign } = ctx.config;
  assert.equal(campaign.sessions[0].meetingUrl, ZOOM);
  assert.equal(campaign.replayUrl, null);
  assert.equal(campaign.offer.code, null);
  const pending = w.es.withCampaignContext(w.deps(), (c) => c.event.id);
  assert.ok(pending instanceof Promise, "manager mode awaits the store");
  assert.equal(await pending, DRAFT_ID);
  assert.deepEqual(w.log.lines, []);
  // The published copy's own replay link and code are the ones used.
  const w2 = sourceWorld();
  w2.db.seed(
    withDraft((d) => {
      d.replayUrl = "https://youtu.be/managerReplay";
      d.offerCode = "MANAGER9";
    }),
  );
  const ctx2 = await w2.load();
  assert.equal(
    ctx2.settings.BF_WEBINAR_REPLAY_URL,
    "https://youtu.be/managerReplay",
  );
  assert.equal(
    ctx2.config.campaign.replayUrl,
    "https://youtu.be/managerReplay",
  );
  assert.equal(ctx2.config.campaign.offer.code, "MANAGER9");
});

test("W3 §3c manager mode, dormant: nothing current, never published, or switched off; the environment's start setting cannot wake it", async () => {
  const unpublished = sourceWorld();
  unpublished.db.seed(DRAFT, { publish: false });
  const empty = sourceWorld();
  const off = sourceWorld();
  off.db.seed(DRAFT);
  off.db.state.current = null;
  for (const w of [unpublished, empty, off]) {
    const ctx = await w.load();
    assert.equal(ctx.mode, "manager");
    assert.deepEqual(ctx.config, { kind: "dormant" });
    assert.equal(ctx.event, w.EVENT, "event.ts, for shapes only");
    assert.equal(ctx.definition, w.CAMPAIGN);
    assert.ok(!("BF_WEBINAR_STARTS_AT" in ctx.settings));
    assert.equal(
      w.readCampaignConfig(ctx.settings, ctx.definition).kind,
      "dormant",
    );
    assert.equal(liveReads(w.db), 1);
    assert.deepEqual(w.log.lines, []);
  }
});

test("W3 §3c manager mode, invalid: the report's store or access settings missing or weak → a named problem, never classic, no read; the handlers reach 'invalid' too", async () => {
  for (const [name, value] of [
    ["SUPABASE_SECRET_KEY", undefined],
    ["NEXT_PUBLIC_SUPABASE_URL", undefined],
    ["NEXT_PUBLIC_SUPABASE_URL", "https://evil.example"],
    ["BF_REPORT_PASSWORD", undefined],
    ["BF_REPORT_PASSWORD", "short pw"],
    ["BF_REPORT_SECRET", undefined],
    ["BF_REPORT_SECRET", "too-short-secret"],
  ]) {
    const env = { ...MANAGER_ENV };
    if (value === undefined) delete env[name];
    else env[name] = value;
    const w = sourceWorld({ env });
    w.db.seed(DRAFT);
    const ctx = await w.load();
    assert.equal(ctx.mode, "manager");
    assert.equal(ctx.config.kind, "invalid", name);
    assert.ok(
      ctx.config.problems.some((p) =>
        p.startsWith(`webinar manager: ${name}:`),
      ),
      JSON.stringify(ctx.config.problems),
    );
    assert.equal(ctx.event, w.EVENT);
    assert.equal(
      w.readCampaignConfig(ctx.settings, ctx.definition).kind,
      "invalid",
    );
    assert.equal(w.db.calls.length, 0, "no read");
    assert.equal(w.log.lines.length, 1);
    assert.match(
      w.log.lines[0],
      /^\[manager\] not available: webinar manager: /,
    );
    if (value !== undefined)
      assert.ok(!w.log.lines[0].includes(value), "no value");
  }
});

test("W3 §3c the cache: fresh for 30 s; on a store failure the last good answer serves up to 10 min, then invalid (never classic); recovery; clearCampaignCache reads again", async () => {
  const w = sourceWorld();
  w.db.seed(DRAFT);
  assert.equal((await w.load()).config.kind, "ready");
  w.tick(29_999);
  assert.equal((await w.load()).config.kind, "ready");
  assert.equal(liveReads(w.db), 1, "fresh: no second read");
  w.tick(1);
  w.db.state.down = true;
  assert.equal((await w.load()).config.kind, "ready", "stale served at 30 s");
  assert.equal(liveReads(w.db), 2, "read again at 30 s");
  w.tick(600_000 - 30_000);
  assert.equal(
    (await w.load()).config.kind,
    "ready",
    "stale at exactly 10 min",
  );
  w.tick(1);
  const expired = await w.load();
  assert.deepEqual(expired.config, UNAVAILABLE);
  assert.equal(expired.mode, "manager");
  assert.equal(
    w.readCampaignConfig(expired.settings, expired.definition).kind,
    "invalid",
  );
  w.db.state.down = false;
  assert.equal((await w.load()).config.kind, "ready", "recovers");
  const reads = liveReads(w.db);
  await w.load();
  assert.equal(liveReads(w.db), reads, "fresh again");
  w.es.clearCampaignCache();
  await w.load();
  assert.equal(liveReads(w.db), reads + 1, "cleared: read again at once");
  // A switch-off reaches this instance at its next read.
  w.db.state.current = null;
  w.tick(30_000);
  assert.deepEqual((await w.load()).config, { kind: "dormant" });
  // The clock going backwards never serves a "fresh" answer from the future.
  const before = liveReads(w.db);
  w.tick(-1000);
  await w.load();
  assert.equal(liveReads(w.db), before + 1);
  assert.ok(w.log.lines.includes("[manager] read live failed: HTTP 503"));
  assert.ok(
    w.log.lines.includes(
      "[manager] not available: webinar manager: the store is unavailable",
    ),
  );
});

test("W3 §3c an outage with nothing cached is invalid (never classic); concurrent loads share one read; an invalid stored draft is never served", async () => {
  for (const fail of [
    () => new Response("down", { status: 503 }),
    () => {
      throw new TypeError("fetch failed");
    },
    () => Response.json({ unexpected: true }),
  ]) {
    const w = sourceWorld();
    w.db.seed(DRAFT);
    w.db.fail("webinar_manager_live", fail);
    const ctx = await w.load();
    assert.deepEqual(ctx.config, UNAVAILABLE);
    assert.equal(ctx.mode, "manager");
    assert.equal(ctx.event, w.EVENT);
    assert.ok(w.log.lines.every((line) => line.startsWith("[manager] ")));
  }
  const w = sourceWorld();
  w.db.seed(DRAFT);
  const both = await Promise.all([w.load(), w.load(), w.load()]);
  assert.deepEqual(
    both.map((c) => c.config.kind),
    ["ready", "ready", "ready"],
  );
  assert.equal(liveReads(w.db), 1, "one read for three loads");
  const broken = sourceWorld();
  const id = broken.db.seed(DRAFT);
  broken.db.events.get(id).published.zoomUrl =
    "https://zoom.us/j/1?tk=personal";
  const served = await broken.load();
  assert.deepEqual(served.config, UNAVAILABLE);
  assert.ok(
    broken.log.lines.includes(
      "[manager] read live failed: invalid stored draft",
    ),
  );
});

test("W3 §3c a read begun before clearCampaignCache is used once but never kept; one store's answer is never served for another; never throws", async () => {
  const w = sourceWorld();
  w.db.seed(DRAFT);
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  w.db.fail("webinar_manager_live", async (body) => {
    await gate;
    return w.db.answer("webinar_manager_live", body);
  });
  const pending = w.load();
  w.es.clearCampaignCache();
  release();
  assert.equal((await pending).config.kind, "ready", "the request is answered");
  const reads = liveReads(w.db);
  assert.equal((await w.load()).config.kind, "ready");
  assert.equal(liveReads(w.db), reads + 1, "not remembered: read again");
  // Another key (another project, or a rotated key) is another store.
  const otherKey = `sb_secret_other_${"o".repeat(30)}`;
  const other = await w.load({
    env: { ...MANAGER_ENV, SUPABASE_SECRET_KEY: otherKey },
  });
  assert.deepEqual(
    other.config,
    UNAVAILABLE,
    "401 there; the cache is not borrowed",
  );
  // Anything unexpected is an invalid campaign, never a thrown error.
  const thrown = await w.load({
    now: () => {
      throw new Error("clock broke");
    },
  });
  assert.deepEqual(thrown.config, {
    kind: "invalid",
    problems: ["webinar manager: unexpected error"],
  });
  assert.equal(thrown.mode, "manager");
  assert.ok(
    w.log.lines.includes(
      "[manager] not available: webinar manager: unexpected error",
    ),
  );
  for (const line of w.log.lines) {
    assert.ok(!line.includes(otherKey) && !line.includes(STORE_KEY), line);
  }
});

test("W3 §3c a publish on another instance reaches this one within 30 s; the context's settings always lead W1 to its config's kind", async () => {
  const w = sourceWorld();
  w.db.seed(DRAFT);
  assert.equal((await w.load()).event.page.headline, DRAFT.words.page.headline);
  const next = withDraft((d) => (d.words.page.headline = "A newer headline"));
  w.db.events.get(DRAFT_ID).draft = next;
  w.db.events.get(DRAFT_ID).revision = 2;
  assert.equal(
    await storeLib.publishEvent(storeDeps(w.db), DRAFT_ID, 2),
    "published",
  );
  w.tick(29_999);
  assert.equal((await w.load()).event.page.headline, DRAFT.words.page.headline);
  w.tick(1);
  assert.equal((await w.load()).event.page.headline, "A newer headline");
  // The invariant, in every state.
  const states = [];
  const live = sourceWorld();
  live.db.seed(DRAFT);
  states.push(await live.load());
  states.push(await sourceWorld().load());
  const down = sourceWorld();
  down.db.state.down = true;
  states.push(await down.load());
  const noKey = { ...MANAGER_ENV };
  delete noKey.SUPABASE_SECRET_KEY;
  states.push(await sourceWorld({ env: noKey }).load());
  states.push(await sourceWorld({ env: REPORT_ENV }).load());
  assert.deepEqual(
    states.map((ctx) => `${ctx.mode}:${ctx.config.kind}`),
    [
      "manager:ready",
      "manager:dormant",
      "manager:invalid",
      "manager:invalid",
      "classic:dormant",
    ],
  );
  for (const ctx of states) {
    assert.equal(
      config.readCampaignConfig(ctx.settings, ctx.definition).kind,
      ctx.config.kind,
      `${ctx.mode}:${ctx.config.kind}`,
    );
  }
});

// ── §3c the wiring: static ──────────────────────────────────────────────────

const CONTEXT_CALLS = new Set(["loadCampaignContext", "withCampaignContext"]);

/**
 * For each export of a page or route file, how many context loads one
 * request makes: calls to loadCampaignContext / withCampaignContext in its
 * body, following calls to the file's own functions (TypeScript's parser).
 */
function contextCallsPerExport(path) {
  const file = ts.createSourceFile(
    path,
    sourceText(path),
    ts.ScriptTarget.Latest,
    true,
    path.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const has = (node, kind) =>
    (ts.getModifiers(node) ?? []).some((modifier) => modifier.kind === kind);
  const functions = new Map();
  const exported = new Map();
  for (const statement of file.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name) {
      functions.set(statement.name.text, statement);
      if (has(statement, ts.SyntaxKind.ExportKeyword)) {
        exported.set(
          has(statement, ts.SyntaxKind.DefaultKeyword)
            ? "default"
            : statement.name.text,
          statement.name.text,
        );
      }
    } else if (
      ts.isVariableStatement(statement) &&
      has(statement, ts.SyntaxKind.ExportKeyword)
    ) {
      for (const declaration of statement.declarationList.declarations) {
        if (
          ts.isIdentifier(declaration.name) &&
          declaration.initializer &&
          ts.isIdentifier(declaration.initializer)
        ) {
          exported.set(declaration.name.text, declaration.initializer.text);
        }
      }
    }
  }
  const count = (name, seen = new Set()) => {
    if (seen.has(name) || !functions.has(name)) return 0;
    seen.add(name);
    let calls = 0;
    const visit = (node) => {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
        const callee = node.expression.text;
        if (CONTEXT_CALLS.has(callee)) calls += 1;
        else calls += count(callee, seen);
      }
      ts.forEachChild(node, visit);
    };
    visit(functions.get(name).body);
    return calls;
  };
  const result = {};
  for (const [name, local] of exported) result[name] = count(local);
  return result;
}

const EVERY_METHOD = (n) => ({
  GET: n,
  POST: n,
  PUT: n,
  PATCH: n,
  DELETE: n,
  OPTIONS: n,
});
/** SPEC-W3 §3c's entry points; the report's 405 answers and sign-out need no campaign. */
const ENTRY_POINTS = {
  "app/conversation/page.tsx": { generateMetadata: 1, default: 1 },
  "app/conversation/replay/page.tsx": { generateMetadata: 1, default: 1 },
  "app/conversation/join/route.ts": EVERY_METHOD(1),
  "app/conversation/calendar.ics/route.ts": EVERY_METHOD(1),
  "app/api/conversation/route.ts": EVERY_METHOD(1),
  "app/api/conversation/arrival/route.ts": EVERY_METHOD(1),
  "app/report/page.tsx": { default: 1 },
  "app/report/start-again/page.tsx": { default: 1 },
  "app/report/login/route.ts": { ...EVERY_METHOD(0), POST: 1 },
  "app/report/reset/route.ts": { ...EVERY_METHOD(0), POST: 1 },
  "app/report/logout/route.ts": EVERY_METHOD(0),
};

test("W3 §3c wiring (static): each entry point loads the campaign context exactly once per request, from event-source.ts only, and hands its settings and definition on", () => {
  // The counter sees through local helpers (so a second load would show).
  for (const [path, expected] of Object.entries(ENTRY_POINTS)) {
    assert.deepEqual(contextCallsPerExport(path), expected, path);
    const code = codeOnly(path);
    const imports = valueImports(code);
    for (const spec of [
      "@/lib/webinar-campaign/config",
      "@/lib/webinar-campaign/campaign",
      "@/lib/webinar-campaign/event",
      "@/lib/webinar-campaign/manager-store",
    ]) {
      assert.ok(!imports.includes(spec), `${path} imports ${spec}`);
    }
    assert.doesNotMatch(
      code,
      /readCampaignConfig|\bCAMPAIGN\b|\bEVENT\b/,
      path,
    );
    if (path.endsWith("logout/route.ts")) {
      assert.ok(!imports.includes("@/lib/webinar-campaign/event-source"));
      assert.doesNotMatch(code, /process\.env/, "sign-out needs no setting");
      continue;
    }
    assert.ok(imports.includes("@/lib/webinar-campaign/event-source"), path);
    // process.env only builds the context's deps (and the page's collect flag).
    assert.equal(
      (code.match(/env: process\.env/g) ?? []).length,
      1,
      `${path}: one place builds the deps`,
    );
    const rest = code
      .replace(/env: process\.env/g, "")
      .replace(/readCollectionState\(process\.env\)/g, "");
    assert.doesNotMatch(rest, /process\.env/, path);
    if (path.startsWith("app/conversation/page") || path.includes("replay/")) {
      assert.match(code, /context\.config/, path);
      assert.match(code, /event: context\.event/, path);
    } else {
      assert.match(code, /env: context\.settings/, path);
      assert.match(code, /definition: context\.definition/, path);
    }
  }
  assert.equal(
    (
      codeOnly("app/conversation/page.tsx").match(
        /readCollectionState\(process\.env\)/g,
      ) ?? []
    ).length,
    1,
    "the collect flag keeps reading process.env",
  );
});

test("W3 §3c wiring (static): the new server modules say so, and no client file can reach them or name a secret setting", () => {
  for (const file of [
    "event-source.ts",
    "manager-store.ts",
    "manager.ts",
    "mailchimp-manager.ts",
    "email-render.ts",
  ]) {
    assert.match(
      sourceText(`lib/webinar-campaign/${file}`),
      /Server-side only|server-only/i,
      file,
    );
  }
  assert.match(sourceText("app/report/webinar/actions.ts"), /^"use server";/);
  const SERVER_ONLY =
    /\/lib\/webinar-campaign\/(event-source|manager-store|manager|mailchimp-manager|email-render|email-templates|manager-model|report-settings|report-store|config|campaign)\.ts$/;
  const clientFiles = sourceFiles(SRC).filter((url) =>
    USE_CLIENT.test(readFileSync(url, "utf8")),
  );
  for (const expected of [
    "/app/report/webinar/editor.tsx",
    "/app/report/webinar/mailchimp-panel.tsx",
    "/app/report/webinar/new-webinar-form.tsx",
    "/app/report/webinar/action-form.tsx",
    "/app/conversation/seat-form.tsx",
  ]) {
    assert.ok(
      clientFiles.some((url) => url.href.endsWith(expected)),
      `${expected} is a client file`,
    );
  }
  for (const entry of clientFiles) {
    for (const url of runtimeGraph(entry)) {
      const where = `${entry.pathname} → ${url.pathname}`;
      assert.doesNotMatch(url.href, SERVER_ONLY, where);
      const text = readFileSync(url, "utf8");
      for (const name of [
        "SUPABASE_SECRET_KEY",
        "BF_REPORT_PASSWORD",
        "BF_REPORT_SECRET",
        "MAILCHIMP_API_KEY",
        "UPSTASH_REDIS_REST_TOKEN",
      ]) {
        assert.ok(!text.includes(name), `${where} names ${name}`);
      }
    }
  }
  for (const url of sourceFiles(SRC)) {
    assert.doesNotMatch(
      readFileSync(url, "utf8"),
      /NEXT_PUBLIC_(BF_WEBINAR|BF_MANAGER|SUPABASE_SECRET|MAILCHIMP)/,
      url.pathname,
    );
  }
});

// ── §3c the wiring: behaviour ───────────────────────────────────────────────

/** Manager mode with collection on: the classic BF_WEBINAR_* values are present and ignored. */
const WIRE_ENV = { ...MANAGER_ENV, ...MAILCHIMP_ENV, BF_REPORT_COLLECT: "on" };

/**
 * The app's entry points in one module graph (one server instance) against
 * fakes, with event-source.ts wrapped to count each request's context loads.
 */
function routeWorld({ env = WIRE_ENV, store = fakeStore(), mocks = {} } = {}) {
  const p = providers({ store });
  const log = capture();
  const wrapper = {};
  const L = loader({
    env,
    fetch: p.fetch,
    console: log.console,
    mocks: { "@/lib/webinar-campaign/event-source": wrapper, ...mocks },
  });
  const real = L("lib/webinar-campaign/event-source.ts");
  const counts = { load: 0, with: 0 };
  Object.assign(wrapper, real, {
    loadCampaignContext: (deps) => {
      counts.load += 1;
      return real.loadCampaignContext(deps);
    },
    withCampaignContext: (deps, answer) => {
      counts.with += 1;
      return real.withCampaignContext(deps, answer);
    },
  });
  return {
    ...p,
    L,
    log,
    counts,
    real,
    /**
     * One request on a cold cache: `loads` context loads (one, or none for
     * a request the report refuses first), and `reads` store reads.
     */
    async request(run, { reads = 1, loads = 1 } = {}) {
      real.clearCampaignCache();
      counts.load = 0;
      counts.with = 0;
      const before = store.count("webinar_manager_live");
      const result = await run();
      assert.equal(counts.load + counts.with, loads, "context loads");
      assert.equal(
        store.count("webinar_manager_live") - before,
        reads,
        "store reads",
      );
      return result;
    },
  };
}

const passThrough = ({ children }) => children ?? null;

function pageMocks(seen) {
  const unavailable = {
    Unavailable: () => {
      seen.push(["unavailable"]);
      return null;
    },
  };
  return {
    "./arrival-counter": {
      ArrivalCounter: (props) => {
        seen.push(["counter", props]);
        return null;
      },
    },
    "./seat-form": {
      SeatForm: (props) => {
        seen.push(["form", props.view.campaignId]);
        return null;
      },
    },
    "./unavailable": unavailable,
    "../unavailable": unavailable,
    "@/components/motion/primitives": {
      FadeIn: passThrough,
      SlideUp: passThrough,
      Stagger: passThrough,
      StaggerItem: passThrough,
    },
    "@/components/site/begin-your-crossing": {
      SecondaryCta: () => null,
      PrimaryCta: () => null,
      ExternalCta: () => null,
    },
    "next/navigation": {
      notFound: () => {
        throw Object.assign(new Error("NEXT_NOT_FOUND"), { notFound: true });
      },
    },
  };
}

const SEAT_BODY = {
  intent: "seat",
  email: EMAIL,
  first_name: "Ann",
  session: "",
  bf_trap: "",
};
/** The fixture's session as its seat form shows it (sessionBinding). */
const BINDING = `${DRAFT_ID}@2099-01-07T06:00:00.000Z`;
const BOUND_BODY = { ...SEAT_BODY, webinar: BINDING };
const jsonRequest = (path, body, extra = {}) =>
  new Request(`${SITE}${path}`, {
    method: "POST",
    headers: {
      host: HOST,
      origin: SITE,
      "sec-fetch-site": "same-origin",
      "content-type": "application/json",
      "user-agent": PERSON_UA,
      "x-real-ip": "203.0.113.20",
      ...extra,
    },
    body: JSON.stringify(body),
  });

function formRequest(path, body, { cookie, ip = "203.0.113.7" } = {}) {
  const headers = new Headers({
    host: HOST,
    origin: SITE,
    "sec-fetch-site": "same-origin",
    "content-type": "application/x-www-form-urlencoded",
    "x-real-ip": ip,
  });
  if (cookie !== undefined) headers.set("cookie", cookie);
  return new Request(`${SITE}${path}`, { method: "POST", headers, body });
}
const form = (fields) => new URLSearchParams(fields).toString();
const OTHER_METHODS = ["PUT", "PATCH", "DELETE", "OPTIONS"];

test("W3 §3c wiring, manager mode: /conversation/join, its calendar file and their other methods load the context once and answer for the published webinar", async () => {
  const w = routeWorld();
  w.store.seed(DRAFT);
  const join = w.L("app/conversation/join/route.ts");
  const ics = w.L("app/conversation/calendar.ics/route.ts");
  const joinGet = () => join.GET(new Request(`${SITE}/conversation/join`));
  const icsGet = () =>
    ics.GET(new Request(`${SITE}/conversation/calendar.ics`));
  const out = await snap(await w.request(joinGet), { meeting: true });
  assert.equal(out.status, 307);
  assert.equal(
    out.location,
    ZOOM,
    "the published link, never the environment's",
  );
  const file = await snap(await w.request(icsGet));
  assert.equal(file.status, 200);
  assert.match(file.body, /DTSTART:20990107T060000Z/);
  assert.match(file.body, /DTEND:20990107T070000Z/);
  assert.match(
    header(file, "content-disposition"),
    /webinar-2099-01-07-main\.ics/,
  );
  assert.ok(file.body.includes(`${SITE}/conversation/join`));
  assert.ok(!file.body.includes("zoom.us"), "never the meeting address");
  for (const route of [join, ics]) {
    for (const method of ["POST", ...OTHER_METHODS]) {
      const other = await snap(
        await w.request(() => {
          const res = route[method]();
          assert.ok(res instanceof Promise, "manager mode awaits the context");
          return res;
        }),
      );
      assert.equal(other.status, 405, method);
      assert.equal(header(other, "allow"), "GET, HEAD");
    }
  }
  // Switched off: 404 everywhere, whatever the environment says.
  w.store.state.current = null;
  for (const run of [joinGet, icsGet, () => join.POST(), () => ics.OPTIONS()]) {
    assert.equal((await snap(await w.request(run))).status, 404);
  }
  // The store down with nothing cached: 503 (never the classic settings).
  w.store.state.down = true;
  for (const run of [joinGet, icsGet]) {
    assert.equal((await snap(await w.request(run))).status, 503);
  }
  w.store.state.down = false;
  assert.deepEqual(w.strangers, []);
});

test("W3 §3c wiring, manager mode: a sign-up and a counted visit are the published webinar's (its seat tag in Mailchimp, its limits, its report rows)", async () => {
  const w = routeWorld();
  w.store.seed(DRAFT);
  const api = w.L("app/api/conversation/route.ts");
  const arrival = w.L("app/api/conversation/arrival/route.ts");
  // A form that showed another webinar, or does not say (a page built
  // before W3): 409 changed, before anything reaches Mailchimp.
  for (const [label, body] of [
    ["no webinar", SEAT_BODY],
    ["empty", { ...SEAT_BODY, webinar: "" }],
    [
      "an older webinar",
      { ...SEAT_BODY, webinar: "webinar-2099-01-06@2099-01-06T06:00:00.000Z" },
    ],
    [
      "the start moved",
      { ...SEAT_BODY, webinar: `${DRAFT_ID}@2099-01-07T07:00:00.000Z` },
    ],
  ]) {
    const refused = await snap(
      await w.request(() => api.POST(jsonRequest("/api/conversation", body))),
    );
    assert.equal(refused.status, 409, label);
    assert.deepEqual(
      JSON.parse(refused.body),
      { ok: false, code: "changed", message: COPY.api.changed },
      label,
    );
  }
  assert.equal(w.mailchimp.store.size, 0, "nothing reached Mailchimp");
  assert.equal(w.store.signups.length, 0, "nothing recorded");
  const signup = await snap(
    await w.request(() =>
      api.POST(jsonRequest("/api/conversation", BOUND_BODY)),
    ),
  );
  assert.equal(signup.status, 200, signup.body);
  assert.equal(JSON.parse(signup.body).ok, true);
  const member = w.mailchimp.store.get(createHashFor(EMAIL));
  assert.ok(member, "the member was saved");
  assert.ok(member.tags.includes(SEAT_TAG), JSON.stringify(member.tags));
  assert.ok(
    !member.tags.some((tag) => tag.startsWith("webinar-2099-03-04")),
    "never the classic webinar's tag",
  );
  const limits = w.upstash.names();
  assert.ok(limits.length > 0);
  assert.ok(
    limits.every((name) => name.includes(`:${DRAFT_ID}:`)),
    "every limit is the published webinar's",
  );
  assert.equal(w.store.signups.length, 1);
  assert.equal(w.store.signups[0].p_campaign, DRAFT_ID);
  assert.equal(
    w.store.signups[0].p_person_code,
    personCode(EMAIL, DRAFT_ID),
    "the leak check's oracle is W2's derivation",
  );
  const visit = await snap(
    await w.request(() =>
      arrival.POST(
        jsonRequest(
          "/api/conversation/arrival",
          { source: "linkedin" },
          {
            "x-real-ip": "203.0.113.30",
          },
        ),
      ),
    ),
  );
  assert.equal(visit.status, 204);
  assert.deepEqual(w.store.visits, [
    { p_campaign: DRAFT_ID, p_source: "linkedin" },
  ]);
  for (const route of [api, arrival]) {
    for (const method of ["GET", ...OTHER_METHODS]) {
      const other = await snap(await w.request(() => route[method]()));
      assert.equal(other.status, 405, method);
    }
  }
  // Switched off → 404 before any other step; the store down → 503.
  w.store.state.current = null;
  const upstashCalls = w.upstash.calls.length;
  assert.equal(
    (
      await snap(
        await w.request(() =>
          api.POST(jsonRequest("/api/conversation", SEAT_BODY)),
        ),
      )
    ).status,
    404,
  );
  assert.equal(
    (
      await snap(
        await w.request(() =>
          arrival.POST(
            jsonRequest("/api/conversation/arrival", { source: "linkedin" }),
          ),
        ),
      )
    ).status,
    404,
  );
  assert.equal(w.upstash.calls.length, upstashCalls, "nothing limited or sent");
  w.store.state.down = true;
  const down = await snap(
    await w.request(() =>
      api.POST(jsonRequest("/api/conversation", SEAT_BODY)),
    ),
  );
  assert.equal(down.status, 503);
  assert.equal(JSON.parse(down.body).code, "not_configured");
  assert.equal(
    (
      await snap(
        await w.request(() =>
          arrival.POST(
            jsonRequest("/api/conversation/arrival", { source: "linkedin" }),
          ),
        ),
      )
    ).status,
    503,
  );
  w.store.state.down = false;
  assert.equal(w.store.signups.length, 1, "no other sign-up recorded");
  assert.deepEqual(w.strangers, []);
});

test("W3 §3c wiring, manager mode: /conversation, /conversation/replay and their metadata come from the published webinar; switched off → 404; the store down → the neutral page", async () => {
  const seen = [];
  const w = routeWorld({ mocks: pageMocks(seen) });
  const headline = "Manager headline for the wiring check";
  w.store.seed(withDraft((d) => (d.words.page.headline = headline)));
  const page = w.L("app/conversation/page.tsx");
  const replay = w.L("app/conversation/replay/page.tsx");
  const element = await w.request(() => {
    const out = page.default();
    assert.ok(out instanceof Promise, "manager mode awaits the store");
    return out;
  });
  const html = renderToStaticMarkup(element);
  OUTPUTS.push(html);
  assert.ok(html.includes(headline));
  assert.ok(html.includes(WORDS.page.subheadline));
  assert.match(textOf(html), /7 January 2099/);
  assert.ok(!html.includes("zoom.us"), "no meeting address");
  assert.deepEqual(seen.splice(0), [
    ["counter", { campaignId: DRAFT_ID, collect: true }],
    ["form", DRAFT_ID],
  ]);
  const meta = await w.request(() => page.generateMetadata());
  OUTPUTS.push(JSON.stringify(meta));
  assert.equal(meta.title.absolute, fill(COPY.meta.landingTitle, { headline }));
  assert.equal(meta.description, WORDS.page.subheadline);
  const replayHtml = renderToStaticMarkup(
    await w.request(() => replay.default()),
  );
  OUTPUTS.push(replayHtml);
  assert.ok(replayHtml.includes(headline));
  assert.ok(
    replayHtml.includes(COPY.replay.pendingHeading),
    "no replay link yet",
  );
  const replayMeta = await w.request(() => replay.generateMetadata());
  assert.equal(
    replayMeta.title.absolute,
    fill(COPY.meta.replayTitle, { headline }),
  );
  // Switched off: page not found; the store down: the neutral page.
  w.store.state.current = null;
  for (const target of [page, replay]) {
    await w.request(() =>
      assert.rejects(target.default(), (error) => error.notFound === true),
    );
  }
  w.store.state.down = true;
  for (const target of [page, replay]) {
    renderToStaticMarkup(await w.request(() => target.default()));
    const neutral = await w.request(() => target.generateMetadata());
    assert.equal(neutral.title.absolute, COPY.meta.unavailableTitle);
  }
  assert.deepEqual(seen, [["unavailable"], ["unavailable"]]);
  w.store.state.down = false;
});

test("W4 the replay page shows the owner's promo code exactly as typed, and no empty line when the webinar has no line above its title", async () => {
  // Not <div>: the two buttons are stand-ins here, so their boxes are empty.
  const EMPTY = /<(p|h1|h2|span)\b[^>]*><\/\1>/;
  const replayHtml = async (change) => {
    const w = routeWorld({ mocks: pageMocks([]) });
    w.store.seed(
      withDraft((d) => {
        d.replayUrl = "https://youtu.be/abc";
        change(d);
      }),
    );
    const replay = w.L("app/conversation/replay/page.tsx");
    const html = renderToStaticMarkup(await w.request(() => replay.default()));
    OUTPUTS.push(html);
    return html;
  };
  const html = await replayHtml((d) => {
    d.offerCode = "BF-Webinar";
    d.words.page.eyebrow = "";
  });
  assert.ok(html.includes(COPY.replay.readyHeading));
  assert.ok(!html.includes(WORDS.page.eyebrow));
  const code = /<span class="([^"]*)">BF-Webinar<\/span>/.exec(html);
  assert.ok(code, "the code in a box of its own");
  assert.match(code[1], /\bselect-all\b/, "one click selects all of it");
  assert.doesNotMatch(code[1], /\b(?:upper|lower|capital)/, "never re-cased");
  assert.ok(textOf(html).includes(COPY.replay.offerCodeHint));
  assert.doesNotMatch(html, EMPTY, "nothing empty");

  // No code: the offer without the code's two lines; the eyebrow is back.
  const plain = await replayHtml(() => {});
  assert.ok(plain.includes(WORDS.page.eyebrow));
  assert.ok(plain.includes(WORDS.offer.heading));
  assert.ok(!plain.includes(COPY.replay.offerCodeLabel));
  assert.ok(!textOf(plain).includes(COPY.replay.offerCodeHint));
  assert.doesNotMatch(plain, EMPTY, "nothing empty");
});

test("W3 §3c wiring, manager mode: /report and /report/start-again read the published webinar's numbers; sign-in limits and the reset are keyed to it; sign-out reads nothing", async () => {
  const MARKER = "17.4.2.2";
  const store = fakeStore({
    summaries: {
      [DRAFT_ID]: {
        visits: { instagram: 3, linkedin: 1 },
        registrations: { instagram: 2 },
        people: 2,
        marker: MARKER,
      },
    },
  });
  let cookie;
  const w = routeWorld({
    store,
    mocks: {
      "next/headers": {
        headers: async () =>
          new Headers(cookie === undefined ? {} : { cookie }),
      },
      "next/navigation": {
        redirect: (to) => {
          throw Object.assign(new Error("NEXT_REDIRECT"), { redirectTo: to });
        },
      },
    },
  });
  const headline = "Manager headline for the report";
  store.seed(withDraft((d) => (d.words.page.headline = headline)));
  const params = { searchParams: Promise.resolve({}) };
  const reportPage = w.L("app/report/page.tsx");
  cookie = liveCookie();
  const html = renderToStaticMarkup(
    await w.request(() => reportPage.default(params)),
  );
  OUTPUTS.push(html);
  assert.ok(html.includes(`>${headline}</h1>`));
  assert.ok(textOf(html).includes("Wednesday 7 January 2099 · 08:00 SAST"));
  assert.deepEqual(
    store.calls
      .filter((c) => c.fn === "webinar_report_summary")
      .map((c) => c.body),
    [{ p_campaign: DRAFT_ID }],
  );
  assert.ok(
    hasTag(html, "a", { href: "/report/webinar" }),
    "Manage the webinar →",
  );
  assert.ok(textOf(html).includes(MANAGER_COPY.report.manageLink));
  cookie = undefined;
  // Signed out, the webinar is never loaded (Codex W3 round 3).
  const signedOut = renderToStaticMarkup(
    await w.request(() => reportPage.default(params), { loads: 0, reads: 0 }),
  );
  OUTPUTS.push(signedOut);
  assert.ok(
    hasTag(signedOut, "form", { method: "post", action: "/report/login" }),
  );
  assert.ok(
    !signedOut.includes("/report/webinar"),
    "no manager link signed out",
  );
  cookie = liveCookie();
  const startPage = w.L("app/report/start-again/page.tsx");
  const again = renderToStaticMarkup(
    await w.request(() => startPage.default(params)),
  );
  OUTPUTS.push(again);
  assert.ok(
    hasTag(again, "input", {
      type: "hidden",
      name: "campaign",
      value: DRAFT_ID,
    }),
  );
  assert.ok(
    hasTag(again, "input", { type: "hidden", name: "marker", value: MARKER }),
  );
  const login = w.L("app/report/login/route.ts");
  const signedIn = await snap(
    await w.request(() =>
      login.POST(formRequest("/report/login", form({ password: PASSWORD }))),
    ),
  );
  assert.equal(signedIn.status, 303);
  assert.equal(signedIn.location, "/report");
  assert.equal(signedIn.setCookie.length, 1);
  assert.ok(
    w.upstash.names().includes(`bf:wbn:local:${DRAFT_ID}:report-global:all`),
  );
  assert.ok(w.upstash.names().every((name) => name.includes(`:${DRAFT_ID}:`)));
  const resetRoute = w.L("app/report/reset/route.ts");
  const resetWith = (campaign) =>
    w.request(() =>
      resetRoute.POST(
        formRequest(
          "/report/reset",
          form({
            confirm: "yes",
            password: PASSWORD,
            campaign,
            marker: MARKER,
          }),
          { cookie: liveCookie() },
        ),
      ),
    );
  const stale = await snap(await resetWith(CAMPAIGN.id));
  assert.equal(
    stale.location,
    "/report/start-again?m=stale",
    "event.ts's campaign is not the server's",
  );
  assert.equal(store.count("webinar_report_reset"), 0);
  const done = await snap(await resetWith(DRAFT_ID));
  assert.equal(done.location, "/report?m=reset-done");
  assert.deepEqual(
    store.calls
      .filter((c) => c.fn === "webinar_report_reset")
      .map((c) => c.body),
    [{ p_campaign: DRAFT_ID, p_marker: MARKER }],
  );
  // Sign-out and the report routes' 405 answers: synchronous, nothing read.
  const logout = w.L("app/report/logout/route.ts");
  const calls = store.calls.length;
  w.counts.load = 0;
  w.counts.with = 0;
  const bye = logout.POST(formRequest("/report/logout", ""));
  assert.ok(bye instanceof Response);
  assert.equal((await snap(bye)).location, "/report?m=signed-out");
  for (const route of [login, resetRoute, logout]) {
    for (const method of ["GET", ...OTHER_METHODS]) {
      const res = route[method]();
      assert.ok(res instanceof Response, `${method}: synchronous`);
      assert.equal((await snap(res)).status, 405);
    }
  }
  assert.equal(store.calls.length, calls);
  assert.equal(w.counts.load + w.counts.with, 0);
});

test("W3 §3c wiring, manager mode with NO live webinar (regression, review 2 Dec 2026): /report says so and reads no numbers; start again goes back to /report; the reset is refused; sign-in still works", async () => {
  // Before the fix, a switched-off manager's context carried event.ts's
  // campaign "for shapes only", and /report read and could reset THAT
  // webinar's numbers under a headline the owner could not tell apart.
  const store = fakeStore({
    summaries: {
      [CAMPAIGN.id]: {
        visits: { instagram: 3 },
        registrations: { instagram: 2 },
        people: 2,
        marker: "17.4.2.2",
      },
    },
  });
  let cookie;
  const w = routeWorld({
    store,
    mocks: {
      "next/headers": {
        headers: async () =>
          new Headers(cookie === undefined ? {} : { cookie }),
      },
      "next/navigation": {
        redirect: (to) => {
          throw Object.assign(new Error("NEXT_REDIRECT"), { redirectTo: to });
        },
      },
    },
  });
  assert.equal(store.state.current, null, "nothing published: no live webinar");
  const params = { searchParams: Promise.resolve({}) };
  const reportPage = w.L("app/report/page.tsx");

  cookie = liveCookie();
  const html = renderToStaticMarkup(
    await w.request(() => reportPage.default(params)),
  );
  OUTPUTS.push(html);
  assert.ok(textOf(html).includes(MANAGER_COPY.report.noLiveHeading));
  assert.ok(textOf(html).includes(MANAGER_COPY.report.noLiveBody));
  assert.ok(hasTag(html, "a", { href: "/report/webinar" }));
  assert.ok(hasTag(html, "form", { method: "post", action: "/report/logout" }));
  assert.ok(!html.includes(EVENT.page.headline), "not event.ts's webinar");
  assert.equal(store.count("webinar_report_summary"), 0, "no numbers read");

  cookie = undefined;
  const signedOut = renderToStaticMarkup(
    await w.request(() => reportPage.default(params), { loads: 0, reads: 0 }),
  );
  assert.ok(
    hasTag(signedOut, "form", { method: "post", action: "/report/login" }),
    "the sign-in still shows, so the owner can reach the manager",
  );

  cookie = liveCookie();
  const startPage = w.L("app/report/start-again/page.tsx");
  await assert.rejects(
    w.request(() => startPage.default(params)),
    (error) => error.redirectTo === "/report",
  );
  const resetRoute = w.L("app/report/reset/route.ts");
  const refused = await snap(
    await w.request(() =>
      resetRoute.POST(
        formRequest(
          "/report/reset",
          form({
            confirm: "yes",
            password: PASSWORD,
            campaign: CAMPAIGN.id,
            marker: "17.4.2.2",
          }),
          { cookie: liveCookie() },
        ),
      ),
    ),
  );
  assert.equal(refused.status, 303);
  assert.equal(refused.location, "/report");
  assert.equal(store.count("webinar_report_reset"), 0, "nothing reset");
  assert.ok(store.reports.has(CAMPAIGN.id), "event.ts's numbers untouched");
});

test("W3 §3c wiring, manager mode, the webinar database unreadable (verification, 2 Dec 2026): /report says it couldn't reach the database — never 'no webinar is live … publish one' — reads no numbers, and start again / the reset still refuse", async () => {
  const store = fakeStore({
    summaries: {
      [DRAFT_ID]: {
        visits: { instagram: 3 },
        registrations: { instagram: 2 },
        people: 2,
        marker: "17.4.2.2",
      },
      [CAMPAIGN.id]: {
        visits: { instagram: 1 },
        registrations: {},
        people: 0,
        marker: "5.1.0.0",
      },
    },
  });
  store.seed(DRAFT);
  for (let i = 0; i < 6; i += 1) {
    store.fail(
      "webinar_manager_live",
      () => new Response("down", { status: 503 }),
    );
  }
  let cookie;
  const w = routeWorld({
    store,
    mocks: {
      "next/headers": {
        headers: async () =>
          new Headers(cookie === undefined ? {} : { cookie }),
      },
      "next/navigation": {
        redirect: (to) => {
          throw Object.assign(new Error("NEXT_REDIRECT"), { redirectTo: to });
        },
      },
    },
  });
  const params = { searchParams: Promise.resolve({}) };
  cookie = liveCookie();
  const reportPage = w.L("app/report/page.tsx");
  const html = renderToStaticMarkup(
    await w.request(() => reportPage.default(params)),
  );
  OUTPUTS.push(html);
  assert.ok(textOf(html).includes(MANAGER_COPY.failed.heading));
  assert.ok(textOf(html).includes(MANAGER_COPY.failed.body));
  assert.ok(
    !textOf(html).includes(MANAGER_COPY.report.noLiveHeading),
    "not 'no webinar is live'",
  );
  assert.ok(hasTag(html, "a", { href: "/report/webinar" }));
  assert.equal(store.count("webinar_report_summary"), 0, "no numbers read");

  const startPage = w.L("app/report/start-again/page.tsx");
  await assert.rejects(
    w.request(() => startPage.default(params)),
    (error) => error.redirectTo === "/report",
  );
  const resetRoute = w.L("app/report/reset/route.ts");
  const refused = await snap(
    await w.request(() =>
      resetRoute.POST(
        formRequest(
          "/report/reset",
          form({
            confirm: "yes",
            password: PASSWORD,
            campaign: CAMPAIGN.id,
            marker: "5.1.0.0",
          }),
          { cookie: liveCookie() },
        ),
      ),
    ),
  );
  assert.equal(refused.status, 303);
  assert.equal(refused.location, "/report");
  assert.equal(store.count("webinar_report_reset"), 0, "nothing reset");
  assert.ok(store.reports.has(DRAFT_ID) && store.reports.has(CAMPAIGN.id));
});

/** A form post from another site (a valid session cookie may ride along). */
function crossSiteForm(path, body, { cookie } = {}) {
  const headers = new Headers({
    host: HOST,
    origin: "https://elsewhere.example",
    "sec-fetch-site": "cross-site",
    "content-type": "application/x-www-form-urlencoded",
    "x-real-ip": "203.0.113.9",
  });
  if (cookie !== undefined) headers.set("cookie", cookie);
  return new Request(`${SITE}${path}`, { method: "POST", headers, body });
}

test("Codex W3 round 3 #2: the report's own settings and session come before the webinar store: on a cold cache, /report signed out or switched off, /report/start-again signed out, and POST /report/reset or /report/login from another site, or the reset without a session, never load the webinar or call the store (a live webinar or none); signed in, /report still reads the webinar once and shows its numbers", async () => {
  const MARKER = "17.4.2.2";
  const store = fakeStore({
    summaries: {
      [DRAFT_ID]: {
        visits: { instagram: 3 },
        registrations: { instagram: 2 },
        people: 2,
        marker: MARKER,
      },
    },
  });
  let cookie;
  const mocks = {
    "next/headers": {
      headers: async () => new Headers(cookie === undefined ? {} : { cookie }),
    },
    "next/navigation": {
      redirect: (to) => {
        throw Object.assign(new Error("NEXT_REDIRECT"), { redirectTo: to });
      },
    },
  };
  const w = routeWorld({ store, mocks });
  const { REPORT_COPY } = w.L("lib/webinar-campaign/report-copy.ts");
  const headline = "Manager headline for the store-order check";
  store.seed(withDraft((d) => (d.words.page.headline = headline)));
  const params = { searchParams: Promise.resolve({}) };
  const reportPage = w.L("app/report/page.tsx");
  const startPage = w.L("app/report/start-again/page.tsx");
  const resetRoute = w.L("app/report/reset/route.ts");
  const loginRoute = w.L("app/report/login/route.ts");
  const resetForm = form({
    confirm: "yes",
    password: PASSWORD,
    campaign: DRAFT_ID,
    marker: MARKER,
  });

  /** A refused request on a cold cache: the webinar never loaded, no store call. */
  const coldRefusal = async (label, run, target = w) => {
    target.real.clearCampaignCache();
    const before = target.store.calls.length;
    const loads = target.counts.load + target.counts.with;
    const result = await run();
    assert.deepEqual(
      target.store.calls.slice(before).map((call) => call.fn),
      [],
      `${label}: no store call`,
    );
    assert.equal(
      target.counts.load + target.counts.with,
      loads,
      `${label}: the webinar is not loaded`,
    );
    return result;
  };
  const refusals = async (live) => {
    const when = live ? "a live webinar" : "no live webinar";
    cookie = undefined;
    const signedOut = renderToStaticMarkup(
      await coldRefusal(`/report signed out, ${when}`, () =>
        reportPage.default(params),
      ),
    );
    OUTPUTS.push(signedOut);
    assert.ok(
      hasTag(signedOut, "form", { method: "post", action: "/report/login" }),
    );
    assert.ok(!signedOut.includes(headline), "no webinar words");
    await coldRefusal(`/report/start-again signed out, ${when}`, () =>
      assert.rejects(
        startPage.default(params),
        (error) => error.redirectTo === "/report",
      ),
    );
    const crossReset = await snap(
      await coldRefusal(`POST /report/reset from another site, ${when}`, () =>
        resetRoute.POST(
          crossSiteForm("/report/reset", resetForm, { cookie: liveCookie() }),
        ),
      ),
    );
    assert.equal(crossReset.status, 403, when);
    assert.equal(header(crossReset, "cache-control"), "private, no-store");
    const expired = await snap(
      await coldRefusal(`POST /report/reset without a session, ${when}`, () =>
        resetRoute.POST(formRequest("/report/reset", resetForm)),
      ),
    );
    assert.equal(expired.status, 303, when);
    assert.equal(expired.location, "/report?m=expired", when);
    const crossLogin = await snap(
      await coldRefusal(`POST /report/login from another site, ${when}`, () =>
        loginRoute.POST(
          crossSiteForm("/report/login", form({ password: PASSWORD })),
        ),
      ),
    );
    assert.equal(crossLogin.status, 403, when);
    assert.deepEqual(crossLogin.setCookie, [], "no session");
  };
  await refusals(true);
  assert.equal(store.count("webinar_report_reset"), 0, "nothing reset");
  assert.equal(w.upstash.calls.length, 0, "no attempt counted");

  // Switched off (a report setting missing): the notice, nothing loaded.
  const offEnv = { ...WIRE_ENV };
  delete offEnv.BF_REPORT_SECRET;
  const off = routeWorld({ env: offEnv, store: fakeStore(), mocks });
  off.store.seed(DRAFT);
  cookie = liveCookie();
  const offHtml = renderToStaticMarkup(
    await coldRefusal(
      "/report switched off",
      () => off.L("app/report/page.tsx").default(params),
      off,
    ),
  );
  OUTPUTS.push(offHtml);
  assert.ok(textOf(offHtml).includes(REPORT_COPY.off.heading));
  // Switched off, POST /report/reset still answers another site first (403,
  // as when it is on), and this site's request without a session goes back
  // to /report: nothing loaded, nothing read.
  const offReset = off.L("app/report/reset/route.ts");
  const offCross = await snap(
    await coldRefusal(
      "POST /report/reset from another site, switched off",
      () =>
        offReset.POST(
          crossSiteForm("/report/reset", resetForm, { cookie: liveCookie() }),
        ),
      off,
    ),
  );
  assert.equal(offCross.status, 403, "another site, switched off");
  assert.equal(header(offCross, "cache-control"), "private, no-store");
  const offSignedOut = await snap(
    await coldRefusal(
      "POST /report/reset without a session, switched off",
      () => offReset.POST(formRequest("/report/reset", resetForm)),
      off,
    ),
  );
  assert.equal(offSignedOut.status, 303, "this site, switched off");
  assert.equal(offSignedOut.location, "/report");
  assert.equal(off.upstash.calls.length, 0, "no attempt counted");

  // Signed in, /report reads the webinar once and shows its numbers.
  cookie = liveCookie();
  const shown = renderToStaticMarkup(
    await w.request(() => reportPage.default(params)),
  );
  OUTPUTS.push(shown);
  assert.ok(shown.includes(`>${headline}</h1>`));
  assert.deepEqual(
    store.calls
      .filter((call) => call.fn === "webinar_report_summary")
      .map((call) => call.body),
    [{ p_campaign: DRAFT_ID }],
  );

  // With no live webinar the same requests are refused the same way (the
  // reset no longer answers "back to /report" before its own checks).
  store.state.current = null;
  await refusals(false);
});

test("Codex W3 round 3 #2, the order of answers: classic mode's POST /report/reset keeps W2's order (a body that is not a form → 415 before the session) and reads no store; manager mode answers the missing session first, without the body or the store", async () => {
  const jsonReset = () =>
    new Request(`${SITE}/report/reset`, {
      method: "POST",
      headers: {
        host: HOST,
        origin: SITE,
        "sec-fetch-site": "same-origin",
        "content-type": "application/json",
      },
      body: "{}",
    });
  const classic = providers();
  const classicReset = loader({
    env: { ...REPORT_ENV, ...LIMITER_ENV },
    fetch: classic.fetch,
  })("app/report/reset/route.ts");
  const unsupported = await snap(await classicReset.POST(jsonReset()));
  assert.equal(unsupported.status, 415, "classic: W2's order");
  assert.equal(classic.store.calls.length + classic.upstash.calls.length, 0);
  const w = routeWorld();
  w.store.seed(DRAFT);
  const resetRoute = w.L("app/report/reset/route.ts");
  const expired = await snap(
    await w.request(() => resetRoute.POST(jsonReset()), {
      loads: 0,
      reads: 0,
    }),
  );
  assert.equal(expired.status, 303, "manager: the session first");
  assert.equal(expired.location, "/report?m=expired");
  assert.equal(w.store.calls.length + w.upstash.calls.length, 0);
});

test("W3 §3c wiring, classic mode: the same entry points answer from the environment as before — other methods and pages synchronously — and never read the store", async () => {
  const noNetwork = () => {
    throw new Error("no network in classic mode");
  };
  const dormant = loader({
    env: { ...REPORT_ENV, ...LIMITER_ENV, BF_WEBINAR_MANAGER: "off" },
    fetch: noNetwork,
    mocks: pageMocks([]),
  });
  for (const path of [
    "app/conversation/join/route.ts",
    "app/conversation/calendar.ics/route.ts",
    "app/api/conversation/route.ts",
    "app/api/conversation/arrival/route.ts",
  ]) {
    const route = dormant(path);
    for (const method of ["GET", "POST", ...OTHER_METHODS]) {
      if (typeof route[method] !== "function") continue;
      const isRequestHandler =
        (path.includes("/api/") && method === "POST") ||
        (!path.includes("/api/") && method === "GET");
      if (isRequestHandler) continue;
      const res = route[method]();
      assert.ok(res instanceof Response, `${path} ${method}: synchronous`);
      assert.equal(res.status, 404, `${path} ${method}: dormant`);
    }
  }
  for (const path of [
    "app/conversation/page.tsx",
    "app/conversation/replay/page.tsx",
  ]) {
    const page = dormant(path);
    assert.throws(
      () => page.default(),
      (error) => error.notFound === true,
    );
    const meta = page.generateMetadata();
    assert.ok(!(meta instanceof Promise), `${path}: metadata synchronous`);
  }
  // Ready from the environment (the fixture as event.ts): no store, ever.
  const seen = [];
  const ready = loader({
    env: { ...REPORT_ENV, ...FX_SETTINGS },
    fetch: noNetwork,
    mocks: { ...pageMocks(seen), "./event": { EVENT: EVENT_FX } },
  });
  const join = ready("app/conversation/join/route.ts");
  const out = await snap(
    await join.GET(new Request(`${SITE}/conversation/join`)),
    {
      meeting: true,
    },
  );
  assert.equal(out.status, 307);
  assert.equal(out.location, ZOOM);
  const other = join.POST();
  assert.ok(other instanceof Response);
  assert.equal(other.status, 405);
  const element = ready("app/conversation/page.tsx").default();
  assert.ok(!(element instanceof Promise), "the page renders synchronously");
  OUTPUTS.push(renderToStaticMarkup(element));
  assert.deepEqual(seen, [
    ["counter", { campaignId: DRAFT_ID, collect: false }],
    ["form", DRAFT_ID],
  ]);
});

test("W3 §3c classic mode: a sign-up without `webinar` (a page built before W3) still saves its seat; one that names another webinar is refused with 409 changed before Mailchimp; the right one saves", async () => {
  const w = routeWorld({
    env: { ...REPORT_ENV, ...LIMITER_ENV, ...MAILCHIMP_ENV, ...FX_SETTINGS },
    mocks: { "./event": { EVENT: EVENT_FX } },
  });
  const api = w.L("app/api/conversation/route.ts");
  const post = async (body, ip) =>
    snap(
      await w.request(
        () =>
          api.POST(jsonRequest("/api/conversation", body, { "x-real-ip": ip })),
        { reads: 0 },
      ),
    );
  const before = await post(SEAT_BODY, "203.0.113.41");
  assert.equal(before.status, 200, before.body);
  const stale = await post(
    {
      ...SEAT_BODY,
      email: "bea@example.com",
      webinar: "webinar-2099-01-06@2099-01-06T06:00:00.000Z",
    },
    "203.0.113.42",
  );
  assert.equal(stale.status, 409);
  assert.equal(JSON.parse(stale.body).code, "changed");
  assert.equal(
    w.mailchimp.store.get(createHashFor("bea@example.com")),
    undefined,
    "nothing reached Mailchimp",
  );
  const bound = await post(
    { ...BOUND_BODY, email: "cy@example.com" },
    "203.0.113.43",
  );
  assert.equal(bound.status, 200, bound.body);
  const member = w.mailchimp.store.get(createHashFor("cy@example.com"));
  assert.ok(member.tags.includes(SEAT_TAG), JSON.stringify(member.tags));
  assert.deepEqual(w.strangers, []);
});

test("W3 §3c the seat form reads 409 'changed' as 'reload the page' (never 'closed'); any other 409 is still closed; the view's binding is the session's id and exact start, never its tag", () => {
  const parts = L0("app/conversation/form-parts.tsx");
  assert.deepEqual(
    parts.readSignupResponse(409, {
      ok: false,
      code: "changed",
      message: COPY.api.changed,
    }),
    { kind: "failed", message: COPY.errors.changed },
  );
  for (const body of [{ ok: false, code: "closed" }, null, { code: 7 }]) {
    assert.deepEqual(parts.readSignupResponse(409, body), { kind: "closed" });
  }
  const timing = L0("lib/webinar-campaign/timing.ts");
  const campaign = {
    definition: { id: DRAFT_ID },
    sessions: [],
  };
  const session = {
    id: "main",
    seatTag: SEAT_TAG,
    startsAt: new Date("2099-01-07T06:00:00Z"),
  };
  assert.equal(timing.sessionBinding(campaign, session), BINDING);
  assert.ok(!BINDING.includes(SEAT_TAG), "never the seat tag");
});

// ── §3f manager.ts: the gate, the views, saving and publishing ──────────────

/**
 * manager.ts in its own module graph (one server instance): the 004 store
 * fake, a stand-in Mailchimp module (or the real one behind `mailchimpFetch`),
 * the fixture as event.ts, a fake clock. `site()` is what this instance's
 * webinar pages see (the same event-source.ts that manager.ts clears).
 */
function managerWorld(
  env,
  { store = fakeStore(), realMailchimpModule = false, mailchimpFetch } = {},
) {
  const order = [];
  const mc = fakeMailchimpModule(order);
  const log = capture();
  const asked = [];
  const fetch = async (url, init) => {
    const target = new URL(String(url));
    if (target.hostname.endsWith(".supabase.co")) {
      order.push(`db:${target.pathname.slice(RPC_PREFIX.length)}`);
      return store.handle(url, init);
    }
    if (target.hostname.endsWith(".api.mailchimp.com") && mailchimpFetch) {
      asked.push({ url: String(url), method: init?.method ?? "GET" });
      order.push("mc:http");
      return mailchimpFetch(url, init);
    }
    throw new TypeError("unexpected host");
  };
  const mocks = { "./event": { EVENT: EVENT_FX } };
  if (!realMailchimpModule) mocks["./mailchimp-manager"] = mc.module;
  const L = loader({ env, fetch, console: log.console, mocks });
  const manager = L("lib/webinar-campaign/manager.ts");
  const source = L("lib/webinar-campaign/event-source.ts");
  let clock = NOW.getTime();
  const deps = { env, fetch, now: () => new Date(clock) };
  return {
    L,
    manager,
    source,
    deps,
    store,
    mc,
    order,
    log,
    asked,
    fetch,
    tick(ms) {
      clock += ms;
    },
    async run(name, fields, depsOverride = deps) {
      const result = await manager[name](depsOverride, fields);
      OUTPUTS.push(JSON.stringify(result));
      return result;
    },
    async view(options = {}) {
      const view = await manager.loadManagerView(deps, {
        siteUrl: SITE,
        ...options,
      });
      PRIVATE.push(JSON.stringify(view));
      return view;
    },
    site() {
      return source.loadCampaignContext(deps);
    },
  };
}

/** Another server instance of the site, on its own clock and cache. */
function otherInstance(w) {
  const es = loader({
    env: w.deps.env,
    fetch: w.fetch,
    mocks: { "./event": { EVENT: EVENT_FX } },
  })("lib/webinar-campaign/event-source.ts");
  let clock = NOW.getTime();
  return {
    load: () =>
      es.loadCampaignContext({
        env: w.deps.env,
        fetch: w.fetch,
        now: () => new Date(clock),
      }),
    tick(ms) {
      clock += ms;
    },
  };
}

/** The draft form's fields as the page posts them. */
function formFields(model, overrides = {}) {
  const fields = { event: model.eventId, revision: String(model.revision) };
  const add = (field) => {
    fields[field.name] =
      field.kind === "list"
        ? field.items.map((item) => item.value)
        : field.value;
  };
  model.details.forEach(add);
  for (const group of model.words) group.fields.forEach(add);
  for (const email of model.emails.emails) {
    add(email.subject);
    add(email.html);
  }
  return { ...fields, ...overrides };
}

/** A world with the fixture brought in (a draft, not live). */
async function seeded(env = FULL_ENV, options = {}) {
  const w = managerWorld(env, options);
  const brought = await w.run("startNewWebinarAction", { source: "site" });
  assert.equal(brought.ok, true, JSON.stringify(brought));
  const view = await w.view();
  assert.equal(view.kind, "ready");
  return { w, view };
}

/** Brought in and published (live in manager mode). */
async function published(env = FULL_ENV, options = {}) {
  const { w } = await seeded(env, options);
  const result = await w.run("publishAction", {
    event: DRAFT_ID,
    revision: "1",
    confirm: "yes",
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  return w;
}

const M = MANAGER_COPY;
const refusedWith = (message, extra = {}) => ({
  ok: false,
  tone: "error",
  message,
  ...extra,
});

test("W3 §3f the manager's gate is /report's: off without the report settings; signed in only with a live cookie made with this secret and password", () => {
  const { manager } = managerWorld(FULL_ENV);
  const env = FULL_ENV;
  const cookie = cookieHeader(sessionToken(NOW));
  for (const name of [
    "BF_REPORT_PASSWORD",
    "BF_REPORT_SECRET",
    "SUPABASE_SECRET_KEY",
    "NEXT_PUBLIC_SUPABASE_URL",
  ]) {
    assert.equal(
      manager.readManagerAccess({ ...env, [name]: "" }, cookie, NOW).kind,
      "off",
      name,
    );
  }
  assert.equal(manager.readManagerAccess(env, null, NOW).kind, "signed-out");
  assert.equal(manager.readManagerAccess(env, "", NOW).kind, "signed-out");
  assert.equal(
    manager.readManagerAccess(
      env,
      `${reportCrypto.SESSION_COOKIE}=v1.1.x.y`,
      NOW,
    ).kind,
    "signed-out",
  );
  assert.equal(
    manager.readManagerAccess(env, cookie, new Date(NOW.getTime() + 9 * HOUR))
      .kind,
    "signed-out",
    "expired",
  );
  assert.equal(manager.readManagerAccess(env, cookie, NOW).kind, "signed-in");
  assert.equal(
    manager.readManagerAccess(env, `other=1; ${cookie}`, NOW).kind,
    "signed-in",
  );
  assert.equal(
    manager.readManagerAccess(
      { ...env, BF_REPORT_PASSWORD: "a brand new report password" },
      cookie,
      NOW,
    ).kind,
    "signed-out",
    "a new password ends the session",
  );
  assert.equal(
    manager.readManagerAccess(
      { ...env, BF_REPORT_SECRET: `w3-other-secret-${"t".repeat(40)}` },
      cookie,
      NOW,
    ).kind,
    "signed-out",
    "a new secret ends the session",
  );
  const bad = `${reportCrypto.SESSION_COOKIE}=bad`;
  assert.equal(
    manager.readManagerAccess(
      env,
      `${[bad, bad, bad, bad].join("; ")}; ${cookie}`,
      NOW,
    ).kind,
    "signed-out",
    "at most four session cookies are tried (as W2)",
  );
  assert.equal(
    manager.readManagerAccess(env, `${"x=1; ".repeat(14_000)}${cookie}`, NOW)
      .kind,
    "signed-out",
    "an oversized Cookie header is not searched",
  );
  assert.deepEqual(manager.signedOutResult(), refusedWith(M.errors.signedOut));
});

test("W3 §3f an empty manager offers 'bring in'; it copies the site's current webinar (event.ts and its settings) as a draft that is not live; only once", async () => {
  const w = managerWorld(FULL_ENV);
  const view = await w.view();
  assert.equal(view.kind, "ready");
  assert.equal(view.mode, "manager");
  assert.equal(view.working, null);
  assert.deepEqual(view.newWebinar, {
    source: "site",
    first: true,
    body: M.newWebinar.bodyFirst,
    time: "",
    zoomHint: M.newWebinar.zoomHintFirst,
  });
  assert.deepEqual(view.clear, { kind: "none", text: M.clear.none });
  assert.equal(view.status.canSwitchOff, false);
  assert.equal(view.status.stateText, M.status.off);
  assert.deepEqual(view.status.list, []);
  const brought = await w.run("startNewWebinarAction", { source: "site" });
  assert.deepEqual(brought, {
    ok: true,
    tone: "success",
    message: fill(M.start.done, { id: DRAFT_ID }),
    eventId: DRAFT_ID,
    href: `/report/webinar?event=${DRAFT_ID}`,
  });
  const row = w.store.events.get(DRAFT_ID);
  assert.equal(row.revision, 1);
  assert.equal(row.published, null);
  assert.deepEqual(
    row.draft,
    clone(DRAFT),
    "event.ts and its settings, as they are",
  );
  assert.equal(w.store.state.current, null, "not live");
  assert.deepEqual((await w.site()).config, { kind: "dormant" });
  for (const fields of [
    { source: "site" },
    { source: "site", date: "2099-02-03", time: "08:00", zoomUrl: ZOOM },
  ]) {
    assert.deepEqual(
      await w.run("startNewWebinarAction", fields),
      refusedWith(M.errors.invalidRequest),
      "only while the manager is empty",
    );
  }
  assert.equal(w.store.events.size, 1);
});

test("W3 §3f bring in on a site without a Zoom link (Production before its first webinar): the form's Zoom box supplies it; empty is refused next to that box; a typed link also wins over the site's", async () => {
  const noZoomEnv = { ...FULL_ENV };
  delete noZoomEnv.BF_WEBINAR_ZOOM_URL;
  const w = managerWorld(noZoomEnv);
  assert.equal(
    (await w.view()).newWebinar.zoomHint,
    M.newWebinar.zoomHintFirst,
  );
  for (const fields of [{ source: "site" }, { source: "site", zoomUrl: " " }]) {
    assert.deepEqual(
      await w.run("startNewWebinarAction", fields),
      refusedWith(M.newWebinar.problems, {
        problems: [{ field: "zoomUrl", message: TEXT.zoomRequired }],
      }),
      JSON.stringify(fields),
    );
  }
  assert.equal(w.store.events.size, 0, "nothing stored");
  const brought = await w.run("startNewWebinarAction", {
    source: "site",
    zoomUrl: ` ${ZOOM} `,
  });
  assert.equal(brought.ok, true);
  assert.equal(brought.message, fill(M.start.done, { id: DRAFT_ID }));
  assert.deepEqual(
    w.store.events.get(DRAFT_ID).draft,
    clone(DRAFT),
    "the site's webinar, with the typed (trimmed) Zoom link",
  );
  assert.equal(w.store.state.current, null, "not live");

  // With a site link too, the typed one wins; still only while empty.
  const both = managerWorld(FULL_ENV);
  const other = "https://zoom.us/j/99988877766";
  assert.equal(
    (
      await both.run("startNewWebinarAction", {
        source: "site",
        zoomUrl: other,
      })
    ).ok,
    true,
  );
  assert.equal(both.store.events.get(DRAFT_ID).draft.zoomUrl, other);

  // The form posts the box under the action's field name, next to its hint.
  const formSource = readFileSync(
    new URL("app/report/webinar/new-webinar-form.tsx", SRC),
    "utf8",
  );
  const bringIn = formSource.slice(
    formSource.indexOf("export function BringInForm"),
  );
  assert.match(bringIn, /name="zoomUrl"/);
  assert.match(bringIn, /\{s\.zoomHint\}/);
});

test("W3 §3f the view of a webinar: its form (date shown, never edited; the start time with its IST equivalent), the publish state, the Mailchimp gate, email 01's box, the list", async () => {
  const { w, view } = await seeded(FULL_ENV);
  const { working } = view;
  assert.equal(working.eventId, DRAFT_ID);
  const form = working.draftForm;
  assert.equal(form.eventId, DRAFT_ID);
  assert.equal(form.revision, 1);
  assert.equal(form.date, "2099-01-07");
  assert.equal(form.dateText, "Wednesday 7 January 2099");
  assert.equal(form.timeLocked, null);
  assert.equal(form.intro, fill(M.details.intro, { id: DRAFT_ID }));
  assert.deepEqual(
    form.details.map((field) => field.name),
    [
      "time",
      "durationMinutes",
      "zoomUrl",
      "replayUrl",
      "offerEndsDate",
      "offerEndsTime",
      "offerCode",
      "email02At",
      "email05At",
      "email06At",
      "email07At",
    ],
  );
  // The owner's own send times: optional datetime fields, empty = planned.
  for (const [name, label, hint] of [
    ["email02At", M.details.emailTwo, M.details.emailTwoHint],
    ["email05At", M.details.emailFive, M.details.emailFiveHint],
    ["email06At", M.details.emailSix, M.details.emailSixHint],
    ["email07At", M.details.emailSeven, M.details.emailSevenHint],
  ]) {
    const field = form.details.find((f) => f.name === name);
    assert.deepEqual(
      [field.kind, field.label, field.hint, field.value, field.id, field.max],
      ["datetime", label, hint, "", `manager-${name}`, null],
      name,
    );
  }
  const [time, ...others] = form.details;
  assert.deepEqual(
    [time.kind, time.value, time.ist, time.id],
    ["time", "08:00", true, "manager-time"],
  );
  assert.ok(
    others.every((field) => field.ist === false),
    "IST only for the start",
  );
  assert.deepEqual(
    form.details.filter((field) => field.gmt).map((field) => field.name),
    ["offerEndsTime"],
    "GMT only for the offer's end",
  );
  // The saved Zoom link is never sent to the page: an empty box, a note.
  const zoomField = form.details.find((f) => f.name === "zoomUrl");
  assert.deepEqual(
    [zoomField.value, zoomField.hint],
    ["", M.details.zoomSavedHint],
  );
  assert.equal(form.details.find((f) => f.name === "offerCode").max, 50);
  const words = form.words.flatMap((group) => group.fields);
  assert.deepEqual(
    words.map((field) => field.name),
    model.DRAFT_FIELDS.filter((name) => name.startsWith("words.")),
  );
  const byName = (name) => words.find((field) => field.name === name);
  assert.equal(byName("words.page.headline").max, 90);
  // Emptying the heading over a list doesn't take it away: the hint says so.
  assert.deepEqual(
    words.filter((field) => field.hint).map(({ name, hint }) => [name, hint]),
    [
      ["words.page.getHeading", "What you’ll get"],
      ["words.page.get", null],
      ["words.page.coverHeading", "What we’ll cover"],
      ["words.page.cover", null],
    ].map(([name, heading]) => [
      name,
      heading ? fill(M.words.headingHint, { heading }) : M.words.listHint,
    ]),
  );
  assert.equal(byName("words.page.subheadline").kind, "textarea");
  assert.equal(byName("words.offer.body").max, 400);
  const get = byName("words.page.get");
  assert.equal(get.kind, "list");
  assert.equal(get.max, 160);
  assert.deepEqual(
    get.items.map((item) => item.value),
    [...WORDS.page.get, "", "", ""],
    "six inputs, the rest empty",
  );
  // The start time's IST equivalent (India keeps no daylight saving).
  const { istText, gmtText } = w.L("app/report/webinar/action-form.tsx");
  for (const [sast, ist] of [
    ["08:00", "That’s 11:30 IST."],
    ["20:15", "That’s 23:45 IST."],
    ["20:30", "That’s 00:00 IST on Thursday 8 January 2099."],
    ["23:45", "That’s 03:15 IST on Thursday 8 January 2099."],
  ]) {
    assert.equal(istText("2099-01-07", sast), ist);
  }
  // The offer's end, as the owner's emails give it: the 20 January 2027
  // webinar's closes on 25 January at 23:59 GMT, two hours behind SAST.
  for (const [date, time, gmt] of [
    ["2027-01-26", "01:59", "That’s Monday 25 January 2027, 23:59 GMT."],
    ["2027-01-25", "23:59", "That’s Monday 25 January 2027, 21:59 GMT."],
    ["2027-07-01", "00:00", "That’s Wednesday 30 June 2027, 22:00 GMT."],
  ]) {
    assert.equal(gmtText(date, time), gmt);
  }
  for (const [date, time] of [
    ["2099-01-07", "8:00"],
    ["2099-01-07", ""],
    ["2099-01-07", "24:00"],
    ["2099-01-07", "08:00 "],
    ["", "08:00"],
    ["2099-13-07", "08:00"],
    ["7 January 2099", "08:00"],
  ]) {
    assert.equal(istText(date, time), null, `${date} ${time}`);
    assert.equal(gmtText(date, time), null, `${date} ${time}`);
  }
  const istClock = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  for (const sast of ["00:00", "08:00", "19:15", "20:30", "23:45"]) {
    const instant = new Date(`2099-01-07T${sast}:00+02:00`);
    assert.ok(
      istText("2099-01-07", sast).includes(istClock.format(instant)),
      sast,
    );
  }
  // Publish state, Mailchimp and email 01 before the first publish.
  assert.deepEqual(working.publish, {
    eventId: DRAFT_ID,
    revision: 1,
    state: "never",
    stateText: M.publish.never,
    replaces: null,
    // Nobody who registers before email 01's flow is on ever gets it.
    reminder: M.publish.flowReminder,
    previewHref: `/report/webinar/preview?event=${DRAFT_ID}`,
  });
  assert.equal(working.mailchimp.unavailable, null, "production");
  assert.equal(working.mailchimp.blocked, M.mailchimp.publishFirst);
  assert.equal(working.mailchimp.readBlocked, M.mailchimp.publishFirst);
  assert.deepEqual(working.mailchimp.rows, []);
  const email01 = working.email01;
  assert.equal(email01.kind, "ready");
  assert.equal(email01.tag, SEAT_TAG);
  assert.equal(email01.flowName, fill(M.journey.flowName, { id: DRAFT_ID }));
  assert.equal(email01.fileName, `${DRAFT_ID}-01-youre-in.html`);
  const prefix = "data:text/html;charset=utf-8,";
  assert.ok(email01.downloadHref.startsWith(prefix));
  assert.equal(
    decodeURIComponent(email01.downloadHref.slice(prefix.length)),
    email01.html,
  );
  assert.ok(
    email01.html.includes(`${SITE}/conversation/join`),
    "the site's own joining link",
  );
  assert.ok(!email01.html.includes("zoom.us"), "never the meeting address");
  assert.equal(email01.fromDraft, false);
  assert.equal(typeof email01.subject, "string");
  assert.ok(email01.subject.length > 0);
  // Status, the list, the new-webinar form.
  assert.equal(view.status.publicUrl, `${SITE}/conversation`);
  assert.equal(view.status.modeText, M.page.modeManager);
  assert.deepEqual(view.status.list, [
    {
      eventId: DRAFT_ID,
      live: false,
      published: false,
      prepared: false,
      shown: true,
      href: `/report/webinar?event=${DRAFT_ID}`,
    },
  ]);
  assert.deepEqual(view.newWebinar, {
    source: DRAFT_ID,
    first: false,
    body: fill(M.newWebinar.body, { id: DRAFT_ID }),
    time: "08:00",
    zoomHint: fill(M.newWebinar.zoomHint, { id: DRAFT_ID }),
  });
  // Classic mode says so.
  const classic = await seeded({ ...REPORT_ENV, ...FX_SETTINGS });
  assert.equal(classic.view.mode, "classic");
  assert.equal(classic.view.status.modeText, M.page.modeClassic);
  assert.equal(classic.view.status.switchOffNote, M.status.switchOffClassic);
  assert.equal(
    classic.view.working.mailchimp.unavailable,
    M.mailchimp.notAvailable,
  );
  assert.equal(classic.view.working.publish.reminder, null);
});

test("W3 §3f save draft: problems next to their fields and nothing written; the date never changes in place; a stale revision (another tab) is refused; a valid save bumps the revision", async () => {
  const { w, view } = await seeded(FULL_ENV);
  const form = view.working.draftForm;
  const long = await w.run(
    "saveDraftAction",
    formFields(form, { "words.page.headline": "x".repeat(91) }),
  );
  assert.equal(long.ok, false);
  assert.equal(long.message, M.save.invalid);
  assert.deepEqual(long.problems, [
    {
      field: "words.page.headline",
      message: fill(model.DRAFT_PROBLEM_TEXT.tooLong, {
        max: "90",
        count: "91",
      }),
    },
  ]);
  const moved = await w.run(
    "saveDraftAction",
    formFields(form, { date: "2099-01-08" }),
  );
  assert.deepEqual(
    moved,
    refusedWith(M.save.invalid, {
      problems: [{ field: "date", message: M.save.dateFixed }],
    }),
  );
  const badZoom = await w.run(
    "saveDraftAction",
    formFields(form, { zoomUrl: "https://example.com/j/1?pwd=typed" }),
  );
  assert.deepEqual(
    badZoom.problems.map((p) => p.field),
    ["zoomUrl"],
  );
  assert.ok(
    !JSON.stringify(badZoom).includes("example.com"),
    "never echoes the link",
  );
  assert.equal(w.store.events.get(DRAFT_ID).revision, 1, "nothing written");
  assert.equal(w.store.count("webinar_manager_save"), 0);
  const stale = await w.run(
    "saveDraftAction",
    formFields(form, { revision: "7" }),
  );
  assert.deepEqual(stale, refusedWith(M.save.stale));
  const items = formFields(form)["words.page.get"];
  const saved = await w.run(
    "saveDraftAction",
    formFields(form, {
      date: DRAFT.date,
      "words.page.headline": "  A new headline  ",
      "words.page.get": ["", ...items.slice(0, 5)],
      time: "09:15",
    }),
  );
  assert.deepEqual(saved, {
    ok: true,
    tone: "success",
    message: M.save.saved,
    revision: 2,
    eventId: DRAFT_ID,
  });
  const row = w.store.events.get(DRAFT_ID);
  assert.equal(row.draft.words.page.headline, "A new headline");
  assert.equal(row.draft.time, "09:15", "the time may change until prepared");
  assert.deepEqual(
    row.draft.words.page.get,
    WORDS.page.get,
    "empty inputs left out",
  );
  // Two tabs: the first save wins; the second is stale and changes nothing.
  const tabA = await w.run(
    "saveDraftAction",
    formFields(form, { revision: "2", "words.page.host": "Tab A" }),
  );
  assert.equal(tabA.ok, true);
  const tabB = await w.run(
    "saveDraftAction",
    formFields(form, { revision: "2", "words.page.host": "Tab B" }),
  );
  assert.deepEqual(tabB, refusedWith(M.save.stale));
  assert.equal(w.store.events.get(DRAFT_ID).draft.words.page.host, "Tab A");
  // W4: the same save again. Its first answer was lost on the way, so the
  // page still names the old revision: nothing was saved somewhere else.
  const again = await w.run(
    "saveDraftAction",
    formFields(form, { revision: "2", "words.page.host": " Tab A " }),
  );
  assert.deepEqual(again, {
    ok: true,
    tone: "success",
    message: M.save.saved,
    revision: 3,
    eventId: DRAFT_ID,
  });
  assert.equal(w.store.events.get(DRAFT_ID).revision, 3, "nothing written");
  // A page that names a revision the store never had is not such a page.
  assert.deepEqual(
    await w.run(
      "saveDraftAction",
      formFields(form, { revision: "4", "words.page.host": "Tab A" }),
    ),
    refusedWith(M.save.stale),
  );
  // A webinar that does not exist, and forms that cannot be read.
  assert.deepEqual(
    await w.run("saveDraftAction", formFields(form, { event: NEXT_ID })),
    refusedWith(M.errors.missing),
  );
  for (const junk of [
    { event: "../etc", revision: "1" },
    { event: DRAFT_ID, revision: "0" },
    { event: DRAFT_ID, revision: "01" },
    { event: DRAFT_ID, revision: "1.0" },
    { event: DRAFT_ID },
    {},
  ]) {
    assert.deepEqual(
      await w.run("saveDraftAction", junk),
      refusedWith(M.errors.invalidRequest),
      JSON.stringify(junk),
    );
  }
  // Anything unexpected is a calm answer, logged by its type only.
  const broken = await w.run(
    "saveDraftAction",
    formFields(form, { revision: "3" }),
    {
      ...w.deps,
      now: () => {
        throw new Error("clock broke");
      },
    },
  );
  assert.deepEqual(broken, refusedWith(M.errors.unexpected));
  assert.ok(
    w.log.lines.includes("[manager] save draft unexpected error: Error"),
  );
});

test("W3 §3f the saved Zoom link never reaches the page: its box is empty with a note that one is saved; saving with the box empty keeps it, a typed link replaces it (and is not shown either)", async () => {
  const { w, view } = await seeded(FULL_ENV);
  const viewText = JSON.stringify(view);
  for (const part of [ZOOM, ZOOM_NUMBER, ZOOM_PASS]) {
    assert.ok(!viewText.includes(part), "the view never holds the Zoom link");
  }
  const form = view.working.draftForm;
  const zoomField = form.details.find((f) => f.name === "zoomUrl");
  assert.deepEqual(
    [zoomField.value, zoomField.hint],
    ["", M.details.zoomSavedHint],
  );
  // Saved as the page posts it (the box empty): the link stays.
  const kept = await w.run(
    "saveDraftAction",
    formFields(form, { "words.page.headline": "Kept the Zoom link" }),
  );
  assert.equal(kept.ok, true, JSON.stringify(kept));
  assert.equal(w.store.events.get(DRAFT_ID).draft.zoomUrl, ZOOM);
  assert.equal(
    w.store.events.get(DRAFT_ID).draft.words.page.headline,
    "Kept the Zoom link",
  );
  // A typed link (trimmed) replaces it; the page still shows an empty box.
  const next = (await w.view()).working.draftForm;
  const other = "https://zoom.us/j/99988877766";
  const replaced = await w.run(
    "saveDraftAction",
    formFields(next, { zoomUrl: ` ${other} ` }),
  );
  assert.equal(replaced.ok, true, JSON.stringify(replaced));
  assert.equal(w.store.events.get(DRAFT_ID).draft.zoomUrl, other);
  const after = await w.view();
  assert.ok(!JSON.stringify(after).includes(other), "nor the new one");
  assert.equal(
    after.working.draftForm.details.find((f) => f.name === "zoomUrl").value,
    "",
  );
  // Blank space only is an empty box: the saved link stays.
  const blank = await w.run(
    "saveDraftAction",
    formFields(after.working.draftForm, { zoomUrl: "   " }),
  );
  assert.equal(blank.ok, true, JSON.stringify(blank));
  assert.equal(w.store.events.get(DRAFT_ID).draft.zoomUrl, other);
  // The pages render no Zoom link either: the form's source posts the box
  // empty, and the new-webinar box starts empty too.
  const formSource = sourceText("app/report/webinar/new-webinar-form.tsx");
  assert.match(formSource, /zoomUrl: "",/);
  assert.doesNotMatch(formSource, /model\.zoomUrl/);
});

test("W3 §3f publish: the tick and the shown revision; then it is the live webinar — on this instance at once, on any other within the 30 s cache window", async () => {
  const { w } = await seeded(FULL_ENV);
  const other = otherInstance(w);
  assert.deepEqual((await w.site()).config, { kind: "dormant" });
  assert.deepEqual((await other.load()).config, { kind: "dormant" });
  const fields = { event: DRAFT_ID, revision: "1" };
  for (const tick of [undefined, "on", "true", "YES"]) {
    assert.deepEqual(
      await w.run(
        "publishAction",
        tick === undefined ? fields : { ...fields, confirm: tick },
      ),
      refusedWith(M.errors.confirm, {
        problems: [{ field: "confirm", message: M.errors.confirm }],
      }),
    );
  }
  assert.deepEqual(
    await w.run("publishAction", { ...fields, revision: "2", confirm: "yes" }),
    refusedWith(M.publish.stale),
  );
  assert.deepEqual(
    await w.run("publishAction", {
      event: NEXT_ID,
      revision: "1",
      confirm: "yes",
    }),
    refusedWith(M.errors.missing),
  );
  assert.equal(w.store.state.current, null);
  assert.equal(
    w.store.count("webinar_manager_publish"),
    0,
    "refused before the store",
  );
  const done = await w.run("publishAction", { ...fields, confirm: "yes" });
  assert.deepEqual(done, {
    ok: true,
    tone: "success",
    message: M.publish.done,
    eventId: DRAFT_ID,
  });
  assert.equal(w.store.state.current, DRAFT_ID);
  const here = await w.site();
  assert.equal(here.config.kind, "ready", "this instance: at once");
  assert.equal(here.event.id, DRAFT_ID);
  other.tick(29_999);
  assert.deepEqual((await other.load()).config, { kind: "dormant" });
  other.tick(1);
  assert.equal(
    (await other.load()).config.kind,
    "ready",
    "another: within 30 s",
  );
  const after = await w.view();
  assert.equal(after.working.publish.state, "up-to-date");
  assert.equal(after.working.publish.reminder, null, "it is live");
  assert.match(
    after.working.publish.stateText,
    /^Published .+ SAST\. Your saved draft matches it\.$/,
  );
  assert.equal(after.status.stateText, fill(M.status.live, { id: DRAFT_ID }));
  assert.match(after.status.sinceText, /^Published .+ SAST\.$/);
  assert.equal(after.status.canSwitchOff, true);
  assert.equal(after.status.list[0].live, true);
  const mailchimp = after.working.mailchimp;
  assert.equal(mailchimp.blocked, null);
  assert.equal(
    mailchimp.caption,
    fill(M.mailchimp.tableCaption, { id: DRAFT_ID }),
  );
  assert.deepEqual(mailchimp.unschedule, [
    { id: "02", label: "02 · See you tomorrow" },
    { id: "03", label: "03 · Starting in one hour" },
    { id: "04", label: "04 · We’re live" },
    { id: "05", label: "05 · Replay and offer" },
    { id: "06", label: "06 · Your questions answered" },
    { id: "07", label: "07 · Last day" },
  ]);
  assert.match(mailchimp.publishedAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.deepEqual(
    mailchimp.rows.map((row) => row.id),
    ["01", "02", "03", "04", "05", "06", "07"],
  );
  const row = (id) => mailchimp.rows.find((r) => r.id === id);
  assert.deepEqual(
    [row("01").journey, row("01").sast, row("01").ist, row("01").audience],
    [
      true,
      M.mailchimp.straightAway,
      M.mailchimp.straightAway,
      fill(M.mailchimp.audienceJourney, { tag: SEAT_TAG }),
    ],
  );
  assert.equal(row("02").sast, "Tuesday 6 January 2099 · 08:00 SAST");
  assert.equal(row("02").ist, "Tuesday 6 January 2099 · 11:30 IST");
  assert.equal(row("03").sast, "Wednesday 7 January 2099 · 07:00 SAST");
  assert.equal(row("04").ist, "Wednesday 7 January 2099 · 11:30 IST");
  assert.equal(row("05").note, M.mailchimp.waitsForReplay);
  assert.equal(row("02").audience, M.mailchimp.audienceRegistered);
  assert.equal(row("06").audience, M.mailchimp.audienceNonBuyers);
  assert.equal(row("07").sast, "Tuesday 13 January 2099 · 09:00 SAST");
  // Saved changes after publishing: the state says so; republishing is the way.
  const form = after.working.draftForm;
  await w.run(
    "saveDraftAction",
    formFields(form, { "words.page.host": "Someone else" }),
  );
  const changed = await w.view();
  assert.equal(changed.working.publish.state, "changes");
  assert.equal(changed.working.publish.stateText, M.publish.changes);
  assert.equal(changed.working.email01.fromDraft, true);
  assert.equal(
    (await w.site()).event.page.host,
    WORDS.page.host,
    "the site keeps the published words",
  );
  // Classic mode: the manager's publish does not change the site.
  const classic = await seeded({ ...REPORT_ENV, ...FX_SETTINGS });
  const classicDone = await classic.w.run("publishAction", {
    ...fields,
    confirm: "yes",
  });
  assert.equal(classicDone.message, M.publish.doneClassic);
  assert.equal((await classic.w.site()).mode, "classic");
});

// ── §3f manager.ts: Mailchimp ───────────────────────────────────────────────

const MAILCHIMP_ACTIONS = [
  ["prepareMailchimpAction", { event: DRAFT_ID }],
  ["scheduleMailchimpAction", { event: DRAFT_ID }],
  ["mailchimpStatusAction", { event: DRAFT_ID }],
  ["unscheduleMailchimpAction", { event: DRAFT_ID, emails: ["02"] }],
];

test("W3 §3f Mailchimp only on Production or with BF_MANAGER_MAILCHIMP=on: everywhere else every Mailchimp action answers 'not available here', with no request and nothing locked", async () => {
  for (const [label, extra, allowed] of [
    ["a Preview", { VERCEL_ENV: "preview" }, false],
    ["development", { VERCEL_ENV: "development" }, false],
    ["no VERCEL_ENV", { VERCEL_ENV: undefined }, false],
    ["'Production' (not Vercel's value)", { VERCEL_ENV: "Production" }, false],
    [
      "the switch 'off'",
      { VERCEL_ENV: "preview", BF_MANAGER_MAILCHIMP: "off" },
      false,
    ],
    [
      "the switch 'true'",
      { VERCEL_ENV: "preview", BF_MANAGER_MAILCHIMP: "true" },
      false,
    ],
    [
      "the switch 'yes'",
      { VERCEL_ENV: "preview", BF_MANAGER_MAILCHIMP: "yes" },
      false,
    ],
    [
      "the switch '1'",
      { VERCEL_ENV: "preview", BF_MANAGER_MAILCHIMP: "1" },
      false,
    ],
    ["Production", { VERCEL_ENV: "production" }, true],
    ["' production '", { VERCEL_ENV: " production " }, true],
    [
      "the switch on in a Preview",
      { VERCEL_ENV: "preview", BF_MANAGER_MAILCHIMP: "on" },
      true,
    ],
    [
      "the switch ' ON ' locally",
      { VERCEL_ENV: undefined, BF_MANAGER_MAILCHIMP: " ON " },
      true,
    ],
  ]) {
    const env = { ...FULL_ENV, ...extra };
    if (env.VERCEL_ENV === undefined) delete env.VERCEL_ENV;
    const w = await published(env);
    assert.equal(w.manager.mailchimpAllowed(env), allowed, label);
    const writes = w.store.writes().length;
    const answers = [];
    for (const [action, fields] of MAILCHIMP_ACTIONS) {
      answers.push(await w.run(action, fields));
    }
    const view = await w.view();
    if (allowed) {
      assert.ok(
        answers.every((a) => a.ok),
        `${label}: ${JSON.stringify(answers)}`,
      );
      assert.deepEqual(
        w.mc.calls.map((c) => c.op),
        ["prepare", "schedule", "status", "unschedule"],
        label,
      );
      assert.equal(view.working.mailchimp.unavailable, null, label);
    } else {
      for (const answer of answers) {
        assert.deepEqual(answer, refusedWith(M.mailchimp.notAvailable), label);
      }
      assert.equal(w.mc.calls.length, 0, `${label}: nothing reached Mailchimp`);
      assert.deepEqual(
        w.store.writes().slice(writes),
        [],
        `${label}: nothing locked`,
      );
      assert.equal(w.store.events.get(DRAFT_ID).prepared_at, null, label);
      assert.equal(
        view.working.mailchimp.unavailable,
        M.mailchimp.notAvailable,
        label,
      );
    }
  }
  // The rule itself is the Mailchimp module's.
  assert.equal(realMailchimp.MANAGER_MAILCHIMP_SETTING, "BF_MANAGER_MAILCHIMP");
  assert.deepEqual(
    [...realMailchimp.CAMPAIGN_EMAIL_IDS],
    ["02", "03", "04", "05", "06", "07"],
  );
});

test("W3 §3f prepare and schedule only for the live webinar, in manager mode, from its published words with nothing unpublished; status and unschedule need only a published webinar", async () => {
  // Classic mode: the operations tool prepares and schedules for now.
  const classic = await published({
    ...REPORT_ENV,
    ...FX_SETTINGS,
    ...MAILCHIMP_ENV,
    VERCEL_ENV: "production",
  });
  assert.deepEqual(
    await classic.run("prepareMailchimpAction", { event: DRAFT_ID }),
    refusedWith(M.mailchimp.classic),
  );
  assert.deepEqual(
    await classic.run("scheduleMailchimpAction", { event: DRAFT_ID }),
    refusedWith(M.mailchimp.classic),
  );
  assert.equal(
    (await classic.run("mailchimpStatusAction", { event: DRAFT_ID })).ok,
    true,
  );
  assert.equal(
    (
      await classic.run("unscheduleMailchimpAction", {
        event: DRAFT_ID,
        emails: ["03"],
      })
    ).ok,
    true,
  );
  assert.deepEqual(
    classic.mc.calls.map((c) => c.op),
    ["status", "unschedule"],
  );
  // Not published yet: nothing at all.
  const { w } = await seeded(FULL_ENV);
  for (const [action, fields] of MAILCHIMP_ACTIONS) {
    assert.deepEqual(
      await w.run(action, fields),
      refusedWith(M.mailchimp.publishFirst),
      action,
    );
  }
  // Saved changes not yet published: prepare and schedule wait; reading works.
  const changed = await published(FULL_ENV);
  const form = (await changed.view()).working.draftForm;
  assert.equal(
    (
      await changed.run(
        "saveDraftAction",
        formFields(form, { "words.page.host": "Changed" }),
      )
    ).ok,
    true,
  );
  assert.deepEqual(
    await changed.run("prepareMailchimpAction", { event: DRAFT_ID }),
    refusedWith(M.mailchimp.publishChanges),
  );
  assert.deepEqual(
    await changed.run("scheduleMailchimpAction", { event: DRAFT_ID }),
    refusedWith(M.mailchimp.publishChanges),
  );
  assert.equal(
    (await changed.run("mailchimpStatusAction", { event: DRAFT_ID })).ok,
    true,
  );
  // Not the live webinar: switched off, or another one live.
  assert.equal(
    (await changed.run("switchOffAction", { confirm: "yes" })).ok,
    true,
  );
  assert.deepEqual(
    await changed.run("prepareMailchimpAction", { event: DRAFT_ID }),
    refusedWith(M.mailchimp.notLive),
  );
  const replaced = await published(FULL_ENV);
  await replaced.run("startNewWebinarAction", {
    source: DRAFT_ID,
    date: "2099-02-03",
    time: "08:00",
    zoomUrl: "",
  });
  assert.equal(
    (
      await replaced.run("publishAction", {
        event: NEXT_ID,
        revision: "1",
        confirm: "yes",
      })
    ).ok,
    true,
  );
  assert.deepEqual(
    await replaced.run("scheduleMailchimpAction", { event: DRAFT_ID }),
    refusedWith(M.mailchimp.notLive),
  );
  // Unknown or unreadable webinars.
  assert.deepEqual(
    await replaced.run("mailchimpStatusAction", {
      event: "webinar-2099-12-31",
    }),
    refusedWith(M.errors.missing),
  );
  assert.deepEqual(
    await replaced.run("mailchimpStatusAction", { event: "<script>" }),
    refusedWith(M.errors.invalidRequest),
  );
  for (const world of [classic, w, changed, replaced]) {
    assert.ok(
      !world.mc.calls.some((c) => c.op === "prepare" || c.op === "schedule"),
    );
    assert.equal(
      world.store.count("webinar_manager_mark_prepared"),
      0,
      "nothing locked",
    );
  }
});

test("W3 §3f prepare locks the start time in the database first (a failed lock sends nothing), then prepares from the published words with the environment's Mailchimp settings; schedule needs the lock", async () => {
  // The site's classic values are in the environment too: they must not leak into the emails.
  const store = fakeStore();
  store.seed(DRAFT);
  const w = managerWorld({ ...FULL_ENV, ...CLASSIC_SETTINGS }, { store });
  w.store.fail(
    "webinar_manager_mark_prepared",
    () => new Response("down", { status: 503 }),
  );
  assert.deepEqual(
    await w.run("prepareMailchimpAction", { event: DRAFT_ID }),
    refusedWith(M.mailchimp.lockFailed),
  );
  assert.equal(w.mc.calls.length, 0, "nothing reached Mailchimp");
  assert.deepEqual(
    await w.run("scheduleMailchimpAction", { event: DRAFT_ID }),
    refusedWith(M.mailchimp.prepareFirst),
  );
  const prepared = await w.run("prepareMailchimpAction", { event: DRAFT_ID });
  assert.deepEqual(prepared, {
    ok: true,
    tone: "success",
    message: M.mailchimp.done,
    lines: [{ tone: "ok", text: "prepare: as planned" }],
    statuses: {},
  });
  const lock = w.order.lastIndexOf("db:webinar_manager_mark_prepared");
  assert.ok(
    lock >= 0 && lock < w.order.indexOf("mc:prepare"),
    "the lock comes first",
  );
  const call = w.mc.calls.find((c) => c.op === "prepare");
  assert.deepEqual(call.event, EVENT_FX, "the published words, approved");
  assert.equal(call.settings.MAILCHIMP_API_KEY, MAILCHIMP_KEY);
  assert.equal(call.settings.MAILCHIMP_AUDIENCE_ID, "aud1");
  assert.equal(call.settings.BF_WEBINAR_STARTS_AT, "2099-01-07T08:00:00+02:00");
  assert.equal(call.settings.BF_WEBINAR_ZOOM_URL, ZOOM);
  assert.equal(
    call.settings.BF_WEBINAR_OFFER_ENDS_AT,
    "2099-01-13T23:59:00+02:00",
  );
  for (const name of [
    "BF_WEBINAR_OFFER_CODE",
    "BF_WEBINAR_REPLAY_URL",
    "BF_WEBINAR_STARTS_AT_PM",
    "BF_WEBINAR_ZOOM_URL_PM",
    "BF_WEBINAR_SOMETHING_NEW",
  ]) {
    assert.equal(
      call.settings[name],
      undefined,
      `${name}: the environment's is ignored`,
    );
  }
  assert.deepEqual(
    [
      call.deps.email02At,
      call.deps.email05At,
      call.deps.email06At,
      call.deps.email07At,
    ],
    ["", "", "", ""],
    "every email at its planned time",
  );
  assert.equal(call.deps.fetch, w.deps.fetch);
  assert.equal(call.deps.now, w.deps.now, "the injected clock");
  const preparedAt = w.store.events.get(DRAFT_ID).prepared_at;
  assert.ok(preparedAt, "prepared_at set");
  assert.equal(
    (await w.run("scheduleMailchimpAction", { event: DRAFT_ID })).ok,
    true,
  );
  const schedule = w.mc.calls.find((c) => c.op === "schedule");
  assert.equal(schedule.now.getTime(), NOW.getTime());
  assert.deepEqual(schedule.event, EVENT_FX);
  // Preparing again is allowed; the first lock time stays.
  assert.equal(
    (await w.run("prepareMailchimpAction", { event: DRAFT_ID })).ok,
    true,
  );
  assert.equal(w.store.events.get(DRAFT_ID).prepared_at, preparedAt);
});

test("W3 §3f the start-time lock holds in the database: a page read before another tab prepared cannot move the start time (refused, nothing saved), its words still save; prepare stamps only the revision it read (a save in between: nothing locked, nothing sent)", async () => {
  const w = await published(FULL_ENV);
  const form = (await w.view()).working.draftForm;
  assert.equal(form.timeLocked, null, "this page was read before prepare");
  // Another tab prepares between this page's read and its save.
  w.store.fail("webinar_manager_save", (body) => {
    w.store.answer("webinar_manager_mark_prepared", {
      p_event_id: DRAFT_ID,
      p_revision: body.p_revision,
    });
    return w.store.answer("webinar_manager_save", body);
  });
  const moved = await w.run(
    "saveDraftAction",
    formFields(form, { time: "09:00" }),
  );
  assert.deepEqual(moved, refusedWith(M.save.timeLockedNow));
  const row = w.store.events.get(DRAFT_ID);
  assert.deepEqual(
    [row.draft.time, row.revision],
    ["08:00", 1],
    "nothing saved",
  );
  assert.notEqual(row.prepared_at, null);
  const words = await w.run(
    "saveDraftAction",
    formFields(form, { "words.page.headline": "Words still save" }),
  );
  assert.equal(words.ok, true, JSON.stringify(words));
  assert.equal(w.store.events.get(DRAFT_ID).draft.time, "08:00");

  // A save from another tab lands after prepare read the webinar: the lock
  // is refused as stale, nothing is locked and Mailchimp is never asked.
  const v = await published(FULL_ENV);
  v.store.fail("webinar_manager_mark_prepared", (body) => {
    const current = v.store.events.get(DRAFT_ID);
    v.store.answer("webinar_manager_save", {
      p_event_id: DRAFT_ID,
      p_draft: { ...clone(current.draft), time: "09:00" },
      p_revision: current.revision,
    });
    return v.store.answer("webinar_manager_mark_prepared", body);
  });
  assert.deepEqual(
    await v.run("prepareMailchimpAction", { event: DRAFT_ID }),
    refusedWith(M.mailchimp.changed),
  );
  assert.equal(v.store.events.get(DRAFT_ID).prepared_at, null, "not locked");
  assert.equal(v.mc.calls.length, 0, "nothing reached Mailchimp");
  // Reloaded, the page asks to publish the change before preparing.
  assert.deepEqual(
    await v.run("prepareMailchimpAction", { event: DRAFT_ID }),
    refusedWith(M.mailchimp.publishChanges),
  );
  assert.equal(v.mc.calls.length, 0);
});

test("W3 §3f after prepare the start time is locked: the form shows it instead of a field, a posted time is refused; words still change; the date never changes in place", async () => {
  const w = await published(FULL_ENV);
  assert.equal(
    (await w.run("prepareMailchimpAction", { event: DRAFT_ID })).ok,
    true,
  );
  const view = await w.view();
  const form = view.working.draftForm;
  assert.equal(form.timeLocked, fill(M.details.timeLocked, { time: "08:00" }));
  assert.ok(
    !form.details.some((field) => field.name === "time"),
    "no time input",
  );
  assert.equal(view.status.list[0].prepared, true);
  const fields = formFields(form);
  assert.equal(fields.time, undefined);
  const words = await w.run("saveDraftAction", {
    ...fields,
    "words.page.headline": "Still fine to change",
  });
  assert.equal(words.ok, true, "words still change");
  assert.equal(w.store.events.get(DRAFT_ID).draft.time, "08:00");
  const moved = await w.run("saveDraftAction", {
    ...fields,
    revision: "2",
    time: "10:00",
  });
  assert.deepEqual(
    moved,
    refusedWith(M.save.invalid, {
      problems: [{ field: "time", message: M.save.timeLocked }],
    }),
  );
  const same = await w.run("saveDraftAction", {
    ...fields,
    revision: "2",
    time: "08:00",
  });
  assert.equal(same.ok, true, "the same time is not a change");
  const otherDay = await w.run("saveDraftAction", {
    ...fields,
    revision: "3",
    date: "2099-01-08",
  });
  assert.deepEqual(otherDay.problems, [
    { field: "date", message: M.save.dateFixed },
  ]);
  assert.equal(w.store.events.get(DRAFT_ID).draft.time, "08:00");
  assert.equal(w.store.events.get(DRAFT_ID).draft.date, DRAFT.date);
});

test("W3 §3f unschedule and status: ids checked; each email's state in plain words (an unknown one never echoed); the owner's own 02 time reaches Mailchimp and the table", async () => {
  const w = await published(FULL_ENV);
  assert.deepEqual(
    await w.run("unscheduleMailchimpAction", { event: DRAFT_ID }),
    refusedWith(M.mailchimp.chooseEmails, {
      problems: [{ field: "emails", message: M.mailchimp.chooseEmails }],
    }),
  );
  for (const emails of [["01"], ["02", "x"], ["2"]]) {
    assert.deepEqual(
      await w.run("unscheduleMailchimpAction", { event: DRAFT_ID, emails }),
      refusedWith(M.errors.invalidRequest),
      emails.join(),
    );
  }
  assert.equal(
    (
      await w.run("unscheduleMailchimpAction", {
        event: DRAFT_ID,
        emails: ["05", "02"],
      })
    ).ok,
    true,
  );
  assert.deepEqual(w.mc.calls.find((c) => c.op === "unschedule").ids, [
    "02",
    "05",
  ]);
  const status = await w.run("mailchimpStatusAction", { event: DRAFT_ID });
  assert.deepEqual(status.statuses, {
    "02": fill(M.mailchimp.statusScheduledAt, {
      when: "Tuesday 6 January 2099 · 08:00 SAST",
    }),
    "03": M.mailchimp.statusDraftOld,
    "04": M.mailchimp.statusMissing,
    "05": M.mailchimp.statusUnknown,
    "06": fill(M.mailchimp.statusScheduledElsewhere, {
      when: "Sunday 11 January 2099 · 09:00 SAST",
    }),
    "07": M.mailchimp.statusScheduledOld,
  });
  assert.ok(
    !JSON.stringify(status).includes("weird"),
    "an unknown state is never echoed",
  );
  const words = w.manager.statusWords;
  assert.equal(words("save", null, true), M.mailchimp.statusDraft);
  assert.equal(words("save", null, null), M.mailchimp.statusDraft);
  assert.equal(words("save", null, false), M.mailchimp.statusDraftOld);
  assert.equal(words("schedule", null), M.mailchimp.statusScheduled);
  // Mailchimp would send the old words: the table says what to do.
  const soon = new Date("2099-01-06T06:00:00Z");
  for (const at of [null, soon]) {
    assert.equal(words("schedule", at, false), M.mailchimp.statusScheduledOld);
  }
  // Too late for that: taken back now, nobody would get it.
  assert.equal(
    words("schedule", soon, false, false),
    fill(M.mailchimp.statusScheduledLate, {
      when: "Tuesday 6 January 2099 · 08:00 SAST",
    }),
  );
  assert.equal(
    words("schedule", soon, true, false),
    fill(M.mailchimp.statusScheduledAt, {
      when: "Tuesday 6 January 2099 · 08:00 SAST",
    }),
    "with the current words it is simply scheduled",
  );
  // Older words come first: putting them right mends the time too.
  assert.equal(
    words("schedule", soon, false, true, true),
    M.mailchimp.statusScheduledOld,
  );
  // Its new time has passed: taken back now, nobody would get it either.
  for (const at of [null, soon]) {
    assert.equal(
      words("schedule", at, false, true, true, "time"),
      M.mailchimp.statusScheduledMissed,
    );
  }
  assert.equal(
    words("schedule", soon, false, false, true, "time"),
    fill(M.mailchimp.statusScheduledLate, {
      when: "Tuesday 6 January 2099 · 08:00 SAST",
    }),
  );
  assert.equal(
    words("schedule", soon, true, true, true, "time"),
    fill(M.mailchimp.statusScheduledElsewhere, {
      when: "Tuesday 6 January 2099 · 08:00 SAST",
    }),
  );
  // To the wrong people: never left as it is, however soon it goes.
  for (const inTime of [true, false]) {
    for (const current of [true, false, null]) {
      assert.equal(
        words("schedule", soon, current, inTime, true, "people"),
        M.mailchimp.statusScheduledWrong,
      );
    }
  }
  assert.equal(
    words("sent", soon, false, false, false, "people"),
    M.mailchimp.statusSent,
  );
  assert.equal(words("schedule", null, true, true, true), "Scheduled");
  assert.equal(words("sent", soon, true, true, true), M.mailchimp.statusSent);
  assert.equal(words("sent", null, false), M.mailchimp.statusSent);
  assert.equal(words("sending", null), M.mailchimp.statusSending);
  assert.equal(words("sent", null), M.mailchimp.statusSent);
  assert.equal(words("paused", null), M.mailchimp.statusPaused);
  assert.equal(words("canceled", null), M.mailchimp.statusCanceled);
  assert.equal(words("canceling", null), M.mailchimp.statusCanceled);
  assert.equal(words("archived", null), M.mailchimp.statusArchived);
  assert.equal(words("missing", null), M.mailchimp.statusMissing);
  assert.equal(words("<b>x</b>", null), M.mailchimp.statusUnknown);
  // The owner's own time for 02.
  const form = (await w.view()).working.draftForm;
  assert.equal(
    (
      await w.run(
        "saveDraftAction",
        formFields(form, { email02At: "2099-01-06T18:00" }),
      )
    ).ok,
    true,
  );
  assert.equal(
    (
      await w.run("publishAction", {
        event: DRAFT_ID,
        revision: "2",
        confirm: "yes",
      })
    ).ok,
    true,
  );
  await w.run("mailchimpStatusAction", { event: DRAFT_ID });
  assert.equal(
    w.mc.calls[w.mc.calls.length - 1].deps.email02At,
    "2099-01-06T18:00",
  );
  const row02 = (await w.view()).working.mailchimp.rows.find(
    (r) => r.id === "02",
  );
  assert.equal(row02.sast, "Tuesday 6 January 2099 · 18:00 SAST");
  assert.equal(row02.ist, "Tuesday 6 January 2099 · 21:30 IST");
});

test("W3 §3f emails 05, 06 and 07 at the owner's own times: refused next to their field, saved and published as typed, shown in the form, the Mailchimp table and the preview, and passed with 02's to every Mailchimp action", async () => {
  const w = await published(FULL_ENV);
  const own = {
    email02At: "2099-01-06T18:00",
    email05At: "2099-01-07T11:00",
    email06At: "2099-01-07T13:00",
    email07At: "2099-01-07T15:00",
  };
  const ownOf = (draft) => [
    draft.email02At,
    draft.email05At,
    draft.email06At,
    draft.email07At,
  ];
  const form = (await w.view()).working.draftForm;
  // Out of order: refused next to its field, and nothing is written.
  assert.deepEqual(
    await w.run(
      "saveDraftAction",
      formFields(form, { ...own, email06At: "2099-01-07T10:00" }),
    ),
    refusedWith(M.save.invalid, {
      problems: [
        {
          field: "email06At",
          message: fill(TEXT.sendAfterChosen, { email: "06", previous: "05" }),
        },
      ],
    }),
  );
  assert.equal(w.store.events.get(DRAFT_ID).revision, 1, "nothing written");
  // Saved (trimmed), shown back in the form, then published.
  const saved = await w.run(
    "saveDraftAction",
    formFields(form, { ...own, email07At: ` ${own.email07At} ` }),
  );
  assert.equal(saved.ok, true, JSON.stringify(saved));
  assert.deepEqual(
    ownOf(w.store.events.get(DRAFT_ID).draft),
    Object.values(own),
  );
  const changed = await w.view();
  for (const [name, value] of Object.entries(own)) {
    assert.equal(
      changed.working.draftForm.details.find((f) => f.name === name).value,
      value,
      name,
    );
  }
  assert.equal(changed.working.mailchimp.blocked, M.mailchimp.publishChanges);
  assert.equal(
    (
      await w.run("publishAction", {
        event: DRAFT_ID,
        revision: "2",
        confirm: "yes",
      })
    ).ok,
    true,
  );
  assert.deepEqual(
    ownOf(w.store.events.get(DRAFT_ID).published),
    Object.values(own),
  );
  // The Mailchimp table: the owner's times; 03 and 04 as planned.
  const after = await w.view();
  assert.equal(after.working.mailchimp.blocked, null);
  const rows = after.working.mailchimp.rows;
  const times = (id) => {
    const found = rows.find((r) => r.id === id);
    return [found.sast, found.ist];
  };
  assert.deepEqual(["02", "03", "04", "05", "06", "07"].map(times), [
    [
      "Tuesday 6 January 2099 · 18:00 SAST",
      "Tuesday 6 January 2099 · 21:30 IST",
    ],
    [
      "Wednesday 7 January 2099 · 07:00 SAST",
      "Wednesday 7 January 2099 · 10:30 IST",
    ],
    [
      "Wednesday 7 January 2099 · 08:00 SAST",
      "Wednesday 7 January 2099 · 11:30 IST",
    ],
    [
      "Wednesday 7 January 2099 · 11:00 SAST",
      "Wednesday 7 January 2099 · 14:30 IST",
    ],
    [
      "Wednesday 7 January 2099 · 13:00 SAST",
      "Wednesday 7 January 2099 · 16:30 IST",
    ],
    [
      "Wednesday 7 January 2099 · 15:00 SAST",
      "Wednesday 7 January 2099 · 18:30 IST",
    ],
  ]);
  assert.equal(
    rows.find((r) => r.id === "05").note,
    M.mailchimp.waitsForReplay,
    "05 still waits for the replay link",
  );
  // The preview shows the same times.
  const preview = await w.manager.loadPreview(w.deps, { siteUrl: SITE });
  PRIVATE.push(JSON.stringify(preview));
  assert.deepEqual(
    preview.emails
      .filter((email) => ["05", "06", "07"].includes(email.id))
      .map((email) => email.sends),
    [
      ["11:00", "14:30"],
      ["13:00", "16:30"],
      ["15:00", "18:30"],
    ].map(([sast, ist]) =>
      fill(M.preview.sends, {
        when: `Wednesday 7 January 2099 · ${sast} SAST (Wednesday 7 January 2099 · ${ist} IST)`,
      }),
    ),
  );
  // Every Mailchimp action gets all four, from the published webinar.
  for (const [name, fields] of [
    ["prepareMailchimpAction", { event: DRAFT_ID }],
    ["scheduleMailchimpAction", { event: DRAFT_ID }],
    ["unscheduleMailchimpAction", { event: DRAFT_ID, emails: ["06"] }],
    ["mailchimpStatusAction", { event: DRAFT_ID }],
  ]) {
    const before = w.mc.calls.length;
    assert.equal((await w.run(name, fields)).ok, true, name);
    assert.equal(w.mc.calls.length, before + 1, name);
    assert.deepEqual(ownOf(w.mc.calls[before].deps), Object.values(own), name);
  }
});

// ── §3f manager.ts: new webinar, previous numbers, switch off, failures ─────

const PREVIOUS_SUMMARY = {
  visits: { instagram: 3, linkedin: 1 },
  registrations: { instagram: 2 },
  people: 2,
  marker: "17.4.2.2",
};

test("W3 §3f new webinar: a future date and time; seeded from the shown webinar's words and length, with the links, offer, code and own email times empty (the Zoom link copied unless typed); not live; one per date", async () => {
  const w = await published(FULL_ENV);
  // The source webinar has a replay link, a code and its own times for
  // emails 02, 05, 06 and 07: none of them carry over.
  const source = (await w.view()).working.draftForm;
  const filled = await w.run(
    "saveDraftAction",
    formFields(source, {
      replayUrl: "https://youtu.be/oldReplay",
      offerCode: "OLD77",
      email02At: "2099-01-06T18:00",
      email05At: "2099-01-07T11:00",
      email06At: "2099-01-07T13:00",
      email07At: "2099-01-07T15:00",
    }),
  );
  assert.equal(filled.ok, true, JSON.stringify(filled));
  const base = {
    source: DRAFT_ID,
    date: "2099-02-03",
    time: "08:00",
    zoomUrl: "",
  };
  const problemsFor = async (fields) =>
    (await w.run("startNewWebinarAction", fields)).problems;
  assert.deepEqual(await problemsFor({ ...base, date: "2099-01-04" }), [
    { field: "date", message: M.newWebinar.past },
  ]);
  assert.deepEqual(
    await problemsFor({ ...base, date: "2099-01-05", time: "08:00" }),
    [{ field: "date", message: M.newWebinar.past }],
    "exactly now has passed",
  );
  assert.deepEqual(await problemsFor({ ...base, date: "03/02/2099" }), [
    { field: "date", message: M.newWebinar.dateFormat },
  ]);
  assert.deepEqual(await problemsFor({ ...base, time: "7pm" }), [
    { field: "time", message: M.newWebinar.timeFormat },
  ]);
  assert.deepEqual(await problemsFor({ ...base, date: "", time: "" }), [
    { field: "date", message: M.newWebinar.dateFormat },
    { field: "time", message: M.newWebinar.timeFormat },
  ]);
  assert.deepEqual(await problemsFor({ ...base, date: "2099-02-30" }), [
    { field: "date", message: M.newWebinar.dateFormat },
  ]);
  assert.deepEqual(
    (await problemsFor({ ...base, time: "08:10" })).map((p) => p.field),
    ["time"],
    "validateDraft: quarter hours",
  );
  assert.deepEqual(
    (await problemsFor({ ...base, zoomUrl: "https://example.com/j/1" })).map(
      (p) => p.field,
    ),
    ["zoomUrl"],
  );
  for (const source of ["webinar-2099-12-31", "<script>", ""]) {
    assert.deepEqual(
      await w.run("startNewWebinarAction", { ...base, source }),
      refusedWith(M.errors.invalidRequest),
      source,
    );
  }
  assert.equal(
    w.store.count("webinar_manager_create"),
    1,
    "only the bring-in so far",
  );
  const created = await w.run("startNewWebinarAction", base);
  assert.deepEqual(created, {
    ok: true,
    tone: "success",
    message: fill(M.newWebinar.created, { id: NEXT_ID }),
    eventId: NEXT_ID,
    href: `/report/webinar?event=${NEXT_ID}`,
  });
  const row = w.store.events.get(NEXT_ID);
  assert.equal(row.revision, 1);
  assert.equal(row.published, null);
  assert.equal(
    w.store.events.get(DRAFT_ID).draft.email05At,
    "2099-01-07T11:00",
    "the source kept its own times",
  );
  assert.deepEqual(row.draft, {
    ...clone(DRAFT),
    date: "2099-02-03",
    time: "08:00",
    replayUrl: "",
    offerEndsDate: "",
    offerEndsTime: "",
    offerCode: "",
    email02At: "",
    email05At: "",
    email06At: "",
    email07At: "",
  });
  assert.equal(row.draft.zoomUrl, ZOOM, "copied when none is typed");
  assert.equal(w.store.state.current, DRAFT_ID, "the old one stays live");
  assert.equal((await w.site()).event.id, DRAFT_ID);
  assert.deepEqual(
    await w.run("startNewWebinarAction", { ...base, time: "18:00" }),
    refusedWith(M.newWebinar.problems, {
      problems: [{ field: "date", message: M.newWebinar.exists }],
    }),
  );
  const typed = await w.run("startNewWebinarAction", {
    ...base,
    date: "2099-02-10",
    zoomUrl: " https://zoom.us/j/111222333 ",
  });
  assert.equal(typed.ok, true);
  assert.equal(
    w.store.events.get("webinar-2099-02-10").draft.zoomUrl,
    "https://zoom.us/j/111222333",
  );
  // The view: the newest by date first, with a warning that publishing replaces the live one.
  const view = await w.view();
  assert.equal(view.working.eventId, "webinar-2099-02-10");
  assert.equal(
    view.working.publish.replaces,
    fill(M.publish.replacesLive, { live: DRAFT_ID }),
  );
  assert.deepEqual(
    view.status.list.map((item) => [
      item.eventId,
      item.live,
      item.published,
      item.shown,
    ]),
    [
      ["webinar-2099-02-10", false, false, true],
      [NEXT_ID, false, false, false],
      [DRAFT_ID, true, true, false],
    ],
  );
  assert.equal((await w.view({ eventId: DRAFT_ID })).working.eventId, DRAFT_ID);
  assert.equal((await w.view({ eventId: NEXT_ID })).working.eventId, NEXT_ID);
  for (const junk of ["<script>", "webinar-2099-12-31", null, 7]) {
    assert.equal(
      (await w.view({ eventId: junk })).working.eventId,
      "webinar-2099-02-10",
      String(junk),
    );
  }
});

test("W3 §3f clear the previous webinar's numbers: W2's reset for the old id with the marker the page showed, behind a tick; never the shown webinar or one never published; stale after new numbers", async () => {
  const store = fakeStore({ summaries: { [DRAFT_ID]: PREVIOUS_SUMMARY } });
  const w = await published(FULL_ENV, { store });
  await w.run("startNewWebinarAction", {
    source: DRAFT_ID,
    date: "2099-02-03",
    time: "08:00",
    zoomUrl: "",
  });
  const view = await w.view();
  assert.deepEqual(view.clear, {
    kind: "ready",
    eventId: DRAFT_ID,
    working: NEXT_ID,
    marker: "17.4.2.2",
    summary: `The 4 visits and 2 registrations recorded in the report for ${DRAFT_ID} will be permanently deleted.`,
    confirmLabel: fill(M.clear.confirm, { id: DRAFT_ID }),
  });
  const fields = { event: DRAFT_ID, working: NEXT_ID, marker: "17.4.2.2" };
  assert.deepEqual(
    await w.run("clearPreviousNumbersAction", fields),
    refusedWith(M.errors.confirm, {
      problems: [{ field: "confirm", message: M.errors.confirm }],
    }),
  );
  for (const bad of [
    { ...fields, working: DRAFT_ID },
    { ...fields, event: NEXT_ID, working: DRAFT_ID },
    { ...fields, marker: "1.2.3" },
    { ...fields, marker: " " },
    { ...fields, event: "webinar-2099-12-31" },
    { ...fields, working: "../x" },
  ]) {
    assert.deepEqual(
      await w.run("clearPreviousNumbersAction", { ...bad, confirm: "yes" }),
      refusedWith(M.errors.invalidRequest),
      JSON.stringify(bad),
    );
  }
  assert.equal(store.count("webinar_report_reset"), 0);
  assert.deepEqual(
    await w.run("clearPreviousNumbersAction", {
      ...fields,
      marker: "18.5.2.2",
      confirm: "yes",
    }),
    refusedWith(M.clear.stale),
  );
  assert.ok(store.reports.has(DRAFT_ID), "nothing deleted");
  const done = await w.run("clearPreviousNumbersAction", {
    ...fields,
    confirm: "yes",
  });
  assert.deepEqual(done, {
    ok: true,
    tone: "success",
    message: fill(M.clear.done, { id: DRAFT_ID }),
  });
  assert.ok(!store.reports.has(DRAFT_ID));
  assert.deepEqual(
    store.calls
      .filter((c) => c.fn === "webinar_report_reset")
      .map((c) => c.body),
    [
      { p_campaign: DRAFT_ID, p_marker: "18.5.2.2" },
      { p_campaign: DRAFT_ID, p_marker: "17.4.2.2" },
    ],
  );
  assert.ok(w.log.lines.includes("[manager] previous numbers cleared"));
  assert.deepEqual(
    await w.run("clearPreviousNumbersAction", { ...fields, confirm: "yes" }),
    refusedWith(M.clear.stale),
    "a repeat submit finds the marker changed",
  );
  const after = await w.view();
  assert.equal(after.clear.marker, "0.0.0.0");
  assert.equal(
    after.clear.summary,
    `The 0 visits and 0 registrations recorded in the report for ${DRAFT_ID} will be permanently deleted.`,
  );
  // The numbers cannot be read: no form, a calm line.
  store.fail(
    "webinar_report_summary",
    () => new Response("down", { status: 503 }),
  );
  assert.deepEqual((await w.view()).clear, {
    kind: "failed",
    text: fill(M.clear.loadFailed, { id: DRAFT_ID }),
  });
});

test("W3 clear (regression): showing an older webinar (?event=) never offers — nor clears — a LATER webinar, such as the live one", async () => {
  // Regression for the defect found 2 Dec 2026 (fakes only): with webinar-2099-02-03 live and
  // webinar-2099-01-07 shown, loadManagerView offered
  // {"kind":"ready","eventId":"webinar-2099-02-03","working":"webinar-2099-01-07",
  //  "marker":"90.9.5.5",…} and clearPreviousNumbersAction answered
  // "The numbers for webinar-2099-02-03 were cleared." with the reset call
  // {"p_campaign":"webinar-2099-02-03","p_marker":"90.9.5.5"}: the live
  // webinar's report numbers were deleted. Cause: previousOf() takes the
  // newest published webinar other than the shown one, and the action checks
  // only "published and not the shown one", never "earlier than it".
  const store = fakeStore({
    summaries: {
      [NEXT_ID]: {
        visits: { instagram: 9 },
        registrations: { instagram: 5 },
        people: 5,
        marker: "90.9.5.5",
      },
    },
  });
  const w = await published(FULL_ENV, { store });
  await w.run("startNewWebinarAction", {
    source: DRAFT_ID,
    date: "2099-02-03",
    time: "08:00",
    zoomUrl: "",
  });
  assert.equal(
    (
      await w.run("publishAction", {
        event: NEXT_ID,
        revision: "1",
        confirm: "yes",
      })
    ).ok,
    true,
  );
  const older = await w.view({ eventId: DRAFT_ID });
  assert.equal(older.working.eventId, DRAFT_ID);
  assert.deepEqual(
    older.clear,
    { kind: "none", text: M.clear.none },
    "no published webinar is earlier than the shown one",
  );
  assert.deepEqual(
    await w.run("clearPreviousNumbersAction", {
      event: NEXT_ID,
      working: DRAFT_ID,
      marker: "90.9.5.5",
      confirm: "yes",
    }),
    refusedWith(M.errors.invalidRequest),
  );
  assert.ok(
    store.reports.has(NEXT_ID),
    "the live webinar's numbers are untouched",
  );
});

test("W3 clear (regression, security review 2 Dec): the server clears only the webinar the page offers — a made-up 'shown' webinar, or any other published one, is refused", async () => {
  // Found by the security review (fakes only): with one published, live
  // webinar and nothing later, a request naming a "shown" webinar that does
  // not exist (any id later than the live one) cleared the live webinar's
  // numbers, because the action trusted the form's pairing.
  const store = fakeStore({
    summaries: { [DRAFT_ID]: PREVIOUS_SUMMARY },
  });
  const w = await published(FULL_ENV, { store });
  for (const working of ["webinar-9999-12-31", "webinar-2099-02-10"]) {
    assert.deepEqual(
      await w.run("clearPreviousNumbersAction", {
        event: DRAFT_ID,
        working,
        marker: "17.4.2.2",
        confirm: "yes",
      }),
      refusedWith(M.errors.invalidRequest),
      working,
    );
  }
  assert.equal(store.count("webinar_report_reset"), 0, "no reset requested");
  assert.ok(store.reports.has(DRAFT_ID), "the live webinar's numbers stay");

  // With a real newer draft shown, the page offers the live webinar, and
  // only that one. To prove the pairing rule itself (verification, 2 Dec
  // 2026: "published and earlier" alone let this through), make DRAFT_ID an
  // OLDER published webinar: publish NEXT_ID, then show a third webinar. The
  // page offers NEXT_ID; a form naming DRAFT_ID is refused.
  await w.run("startNewWebinarAction", {
    source: DRAFT_ID,
    date: "2099-02-03",
    time: "08:00",
    zoomUrl: "",
  });
  assert.equal((await w.view()).clear.eventId, DRAFT_ID);
  assert.equal(
    (
      await w.run("publishAction", {
        event: NEXT_ID,
        revision: "1",
        confirm: "yes",
      })
    ).ok,
    true,
  );
  await w.run("startNewWebinarAction", {
    source: NEXT_ID,
    date: "2099-03-03",
    time: "08:00",
    zoomUrl: "",
  });
  assert.equal(
    (await w.view()).clear.eventId,
    NEXT_ID,
    "the page offers 02-03",
  );
  assert.deepEqual(
    await w.run("clearPreviousNumbersAction", {
      event: DRAFT_ID,
      working: "webinar-2099-03-03",
      marker: "17.4.2.2",
      confirm: "yes",
    }),
    refusedWith(M.errors.invalidRequest),
    "an older published webinar the page does not offer",
  );
  assert.equal(store.count("webinar_report_reset"), 0);
  assert.ok(store.reports.has(DRAFT_ID), "its numbers stay");
});

test("W3 §3f switch off: behind a tick; then no current webinar, this instance's site dormant at once; the webinar itself stays", async () => {
  const w = await published(FULL_ENV);
  assert.equal((await w.site()).config.kind, "ready");
  assert.deepEqual(
    await w.run("switchOffAction", {}),
    refusedWith(M.errors.confirm, {
      problems: [{ field: "confirm", message: M.errors.confirm }],
    }),
  );
  assert.equal(w.store.state.current, DRAFT_ID);
  assert.equal(w.store.count("webinar_manager_switch_off"), 0);
  assert.deepEqual(await w.run("switchOffAction", { confirm: "yes" }), {
    ok: true,
    tone: "success",
    message: M.status.switchedOff,
  });
  assert.equal(w.store.state.current, null);
  assert.deepEqual(
    (await w.site()).config,
    { kind: "dormant" },
    "at once on this instance",
  );
  const view = await w.view();
  assert.equal(view.status.canSwitchOff, false);
  assert.equal(view.status.stateText, M.status.off);
  assert.ok(w.store.events.get(DRAFT_ID).published, "nothing deleted");
  const classic = await published({ ...REPORT_ENV, ...FX_SETTINGS });
  assert.equal(
    (await classic.run("switchOffAction", { confirm: "yes" })).message,
    M.status.switchedOffClassic,
  );
});

test("W3 §3f store failures: the view is 'failed' or 'unavailable', every action answers calmly, nothing is guessed", async () => {
  const w = await published(FULL_ENV);
  const down = () => new Response("down", { status: 503 });
  for (const fn of [
    "webinar_manager_list",
    "webinar_manager_live",
    "webinar_manager_get",
  ]) {
    w.store.fail(fn, down);
    assert.deepEqual(await w.view(), { kind: "failed" }, fn);
  }
  const form = (await w.view()).working.draftForm;
  w.store.fail("webinar_manager_get", down);
  assert.deepEqual(
    await w.run("saveDraftAction", formFields(form)),
    refusedWith(M.errors.storeRead),
  );
  w.store.fail("webinar_manager_save", down);
  assert.deepEqual(
    await w.run(
      "saveDraftAction",
      formFields(form, { "words.page.host": "x y" }),
    ),
    refusedWith(M.errors.storeWrite),
  );
  w.store.fail("webinar_manager_publish", down);
  assert.deepEqual(
    await w.run("publishAction", {
      event: DRAFT_ID,
      revision: "1",
      confirm: "yes",
    }),
    refusedWith(M.errors.storeWrite),
  );
  w.store.fail("webinar_manager_list", down);
  assert.deepEqual(
    await w.run("startNewWebinarAction", {
      source: DRAFT_ID,
      date: "2099-02-03",
      time: "08:00",
    }),
    refusedWith(M.errors.storeRead),
  );
  w.store.fail("webinar_manager_create", down);
  assert.deepEqual(
    await w.run("startNewWebinarAction", {
      source: DRAFT_ID,
      date: "2099-02-03",
      time: "08:00",
    }),
    refusedWith(M.errors.storeWrite),
  );
  w.store.fail("webinar_manager_switch_off", down);
  assert.deepEqual(
    await w.run("switchOffAction", { confirm: "yes" }),
    refusedWith(M.errors.storeWrite),
  );
  assert.equal(w.store.state.current, DRAFT_ID);
  w.store.fail("webinar_manager_live", down);
  assert.deepEqual(
    await w.run("prepareMailchimpAction", { event: DRAFT_ID }),
    refusedWith(M.errors.storeRead),
  );
  // A stored draft that fails validation is a read failure, never published.
  w.store.events.get(DRAFT_ID).draft.words.page.headline =
    "[Headline — pending approval]";
  assert.deepEqual(
    await w.run("publishAction", {
      event: DRAFT_ID,
      revision: "1",
      confirm: "yes",
    }),
    refusedWith(M.errors.storeRead),
  );
  assert.equal(
    w.store.count("webinar_manager_publish"),
    2,
    "the first publish and the failed one; never the invalid draft",
  );
  // No store settings at all.
  const none = managerWorld({ ...FULL_ENV, SUPABASE_SECRET_KEY: "" });
  assert.deepEqual(await none.view(), { kind: "unavailable" });
  assert.deepEqual(
    await none.manager.loadPreview(none.deps, { siteUrl: SITE }),
    { kind: "failed" },
  );
  for (const [action, fields] of [
    ["saveDraftAction", { event: DRAFT_ID, revision: "1" }],
    ["publishAction", { event: DRAFT_ID, revision: "1", confirm: "yes" }],
    ["startNewWebinarAction", { source: "site" }],
    ["switchOffAction", { confirm: "yes" }],
    [
      "clearPreviousNumbersAction",
      { event: DRAFT_ID, working: NEXT_ID, marker: "1.1.1.1", confirm: "yes" },
    ],
  ]) {
    assert.deepEqual(
      await none.run(action, fields),
      refusedWith(M.errors.storeRead),
      action,
    );
  }
  assert.equal(none.store.calls.length, 0);
});

test("W3 §3f the real mailchimp-manager behind the actions: missing Mailchimp settings change nothing and ask nothing; a transport failure never claims success; only Mailchimp's own API is asked", async () => {
  const noSettings = await published(
    {
      ...REPORT_ENV,
      ...FX_SETTINGS,
      BF_WEBINAR_MANAGER: "on",
      VERCEL_ENV: "production",
    },
    { realMailchimpModule: true },
  );
  const refused = await noSettings.run("mailchimpStatusAction", {
    event: DRAFT_ID,
  });
  assert.equal(refused.ok, false);
  assert.equal(refused.message, M.mailchimp.refused);
  assert.ok(refused.lines.length > 0);
  assert.deepEqual(noSettings.asked, [], "no request");
  const failing = await published(FULL_ENV, {
    realMailchimpModule: true,
    mailchimpFetch: async () => {
      throw new TypeError("fetch failed");
    },
  });
  const failed = await failing.run("mailchimpStatusAction", {
    event: DRAFT_ID,
  });
  assert.equal(failed.ok, false);
  assert.equal(failed.message, M.mailchimp.failed);
  assert.ok(failing.asked.length > 0);
  for (const request of failing.asked) {
    assert.match(request.url, /^https:\/\/us6\.api\.mailchimp\.com\/3\.0\//);
    assert.equal(request.method, "GET", "the status check only reads");
  }
  for (const answer of [refused, failed]) {
    const text = JSON.stringify(answer);
    assert.ok(!text.includes(MAILCHIMP_KEY) && !text.includes("aud1"));
  }
});

test("W3 §3f the preview: the saved draft (not the published words) as the open landing page — also after the start — and its seven emails with their sends in SAST and IST", async () => {
  const w = await published(FULL_ENV);
  const preview = await w.manager.loadPreview(w.deps, { siteUrl: SITE });
  PRIVATE.push(JSON.stringify(preview));
  assert.equal(preview.kind, "ready");
  assert.equal(preview.eventId, DRAFT_ID);
  assert.equal(
    preview.bannerText,
    fill(M.preview.bannerBody, { id: DRAFT_ID }),
  );
  assert.equal(preview.started, false);
  assert.equal(preview.landing.kind, "open");
  assert.equal(preview.landing.seat.campaignId, DRAFT_ID);
  assert.equal(preview.landing.hero.headline, WORDS.page.headline);
  assert.deepEqual(preview.landingProblems, []);
  assert.deepEqual(preview.emailProblems, []);
  assert.deepEqual(
    preview.emails.map((email) => email.id),
    ["01", "02", "03", "04", "05", "06", "07"],
  );
  assert.equal(
    preview.emails[0].sends,
    fill(M.preview.sends, { when: M.mailchimp.straightAway }),
  );
  assert.equal(
    preview.emails[1].sends,
    fill(M.preview.sends, {
      when: "Tuesday 6 January 2099 · 08:00 SAST (Tuesday 6 January 2099 · 11:30 IST)",
    }),
  );
  for (const email of preview.emails) {
    assert.ok(
      !email.html.includes("zoom.us"),
      `${email.id}: never the meeting address`,
    );
    assert.ok(!email.html.includes(ZOOM_PASS));
  }
  // The saved draft, before it is published.
  const form = (await w.view()).working.draftForm;
  await w.run(
    "saveDraftAction",
    formFields(form, { "words.page.headline": "A preview-only headline" }),
  );
  const draftView = await w.manager.loadPreview(w.deps, { siteUrl: SITE });
  assert.equal(draftView.landing.hero.headline, "A preview-only headline");
  assert.equal(
    (await w.site()).event.page.headline,
    WORDS.page.headline,
    "the site is unchanged",
  );
  // After the start, the open page as it was a minute before.
  const later = await w.manager.loadPreview(
    { ...w.deps, now: () => new Date("2099-01-07T07:00:00Z") },
    { siteUrl: SITE },
  );
  assert.equal(later.started, true);
  assert.equal(later.landing.kind, "open");
  // Which webinar: ?event= when listed, else the newest; nothing to show when empty.
  await w.run("startNewWebinarAction", {
    source: DRAFT_ID,
    date: "2099-02-03",
    time: "08:00",
  });
  assert.equal(
    (await w.manager.loadPreview(w.deps, { siteUrl: SITE })).eventId,
    NEXT_ID,
  );
  assert.equal(
    (await w.manager.loadPreview(w.deps, { siteUrl: SITE, eventId: DRAFT_ID }))
      .eventId,
    DRAFT_ID,
  );
  assert.equal(
    (await w.manager.loadPreview(w.deps, { siteUrl: SITE, eventId: "<x>" }))
      .eventId,
    NEXT_ID,
  );
  const empty = managerWorld(FULL_ENV);
  assert.deepEqual(
    await empty.manager.loadPreview(empty.deps, { siteUrl: SITE }),
    { kind: "none" },
  );
  assert.equal(
    w.store.writes().filter((fn) => fn === "webinar_report_reset").length,
    0,
  );
});

// ── §3f the server actions, the pages, the landing body ─────────────────────

const MOTION = {
  FadeIn: ({ className, children }) =>
    React.createElement("div", { className }, children),
  SlideUp: ({ className, children }) =>
    React.createElement("div", { className }, children),
  Stagger: ({ className, children }) =>
    React.createElement("div", { className }, children),
  StaggerItem: ({ className, children }) =>
    React.createElement("div", { className }, children),
};
const NEXT_LINK = {
  __esModule: true,
  default: ({ href, className, children }) =>
    React.createElement("a", { href, className }, children),
};
const ACTION_NAMES = [
  "checkMailchimp",
  "clearPreviousNumbers",
  "prepareMailchimp",
  "publish",
  "saveDraft",
  "scheduleMailchimp",
  "startNewWebinar",
  "switchOff",
  "unscheduleMailchimp",
];
const IDLE = { ok: false, tone: "info", message: "" };

function formData(fields) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    for (const one of [].concat(value)) data.append(name, one);
  }
  return data;
}

/** actions.ts with Next's request headers and cache stubbed; the real clock. */
function actionsWorld(env = FULL_ENV, store = fakeStore()) {
  const state = { cookie: null, revalidated: [] };
  const mc = fakeMailchimpModule([]);
  const actions = loader({
    env,
    fetch: (url, init) => store.handle(url, init),
    mocks: {
      "next/headers": {
        headers: async () =>
          new Headers(state.cookie === null ? {} : { cookie: state.cookie }),
      },
      "next/cache": {
        revalidatePath: (path) => state.revalidated.push(path),
      },
      "./event": { EVENT: EVENT_FX },
      "./mailchimp-manager": mc.module,
    },
  })("app/report/webinar/actions.ts");
  return { actions, state, store, mc };
}

test("W3 §3f server actions: without a valid session no action does any work (no store call); signed in, each runs its manager function and the page is read again only after a change", async () => {
  const { actions, state, store, mc } = actionsWorld();
  assert.deepEqual(Object.keys(actions).sort(), ACTION_NAMES);
  const anyForm = formData({
    event: DRAFT_ID,
    revision: "1",
    confirm: "yes",
    source: "site",
    emails: "02",
    working: NEXT_ID,
    marker: "1.1.1.1",
  });
  const expired = cookieHeader(sessionToken(new Date(Date.now() - 9 * HOUR)));
  const otherPassword = cookieHeader(
    sessionToken(new Date(), "a brand new report password"),
  );
  for (const cookie of [
    null,
    "",
    expired,
    otherPassword,
    `${reportCrypto.SESSION_COOKIE}=x`,
  ]) {
    state.cookie = cookie;
    for (const name of ACTION_NAMES) {
      const result = await actions[name](IDLE, anyForm);
      OUTPUTS.push(JSON.stringify(result));
      assert.deepEqual(
        result,
        refusedWith(M.errors.signedOut),
        `${name} ${cookie}`,
      );
    }
  }
  assert.equal(store.calls.length, 0, "nothing read or written");
  assert.equal(mc.calls.length, 0);
  assert.deepEqual(state.revalidated, []);
  // The report switched off (a setting missing): no session can exist.
  const off = actionsWorld({ ...FULL_ENV, BF_REPORT_PASSWORD: "" });
  off.state.cookie = liveCookie();
  assert.deepEqual(
    await off.actions.startNewWebinar(IDLE, formData({ source: "site" })),
    refusedWith(M.errors.signedOut),
  );
  assert.equal(off.store.calls.length, 0);
  // Signed in.
  state.cookie = liveCookie();
  const brought = await actions.startNewWebinar(
    IDLE,
    formData({ source: "site", $ACTION_ID_0123: "", $ACTION_REF_1: "x" }),
  );
  assert.equal(brought.ok, true, JSON.stringify(brought));
  assert.deepEqual(state.revalidated, ["/report/webinar"]);
  const refused = await actions.switchOff(IDLE, formData({}));
  assert.equal(refused.ok, false);
  assert.deepEqual(
    state.revalidated,
    ["/report/webinar"],
    "a refusal changes nothing",
  );
  // Prepare refreshes even when it is refused (it may have locked the time).
  const prepared = await actions.prepareMailchimp(
    IDLE,
    formData({ event: DRAFT_ID }),
  );
  assert.deepEqual(prepared, refusedWith(M.mailchimp.publishFirst));
  assert.equal(state.revalidated.length, 2);
  const live = await actions.publish(
    IDLE,
    formData({ event: DRAFT_ID, revision: "1", confirm: "yes" }),
  );
  assert.equal(live.ok, true, JSON.stringify(live));
  assert.equal(store.state.current, DRAFT_ID);
  assert.equal(state.revalidated.length, 3);
  for (const name of [
    "scheduleMailchimp",
    "unscheduleMailchimp",
    "checkMailchimp",
  ]) {
    await actions[name](IDLE, formData({ event: DRAFT_ID, emails: "02" }));
  }
  assert.equal(
    state.revalidated.length,
    3,
    "schedule, unschedule and check never refresh",
  );
  assert.deepEqual(
    mc.calls.map((c) => c.op),
    ["unschedule", "status"],
    "schedule waits for prepare",
  );
  const saved = await actions.saveDraft(
    IDLE,
    formData({
      ...formFields(
        (await managerWorld(FULL_ENV, { store }).view()).working.draftForm,
      ),
      "words.page.host": "From the form",
    }),
  );
  assert.equal(saved.ok, true, JSON.stringify(saved));
  assert.equal(
    store.events.get(DRAFT_ID).draft.words.page.host,
    "From the form",
  );
  assert.equal(state.revalidated.length, 4);
});

/** A manager page (or its preview) rendered as Next would, against a store. */
async function renderManagerPage(
  path,
  { env = FULL_ENV, store, cookie, event } = {},
) {
  const page = loader({
    env,
    fetch: (url, init) => store.handle(url, init),
    mocks: {
      "next/headers": {
        headers: async () => new Headers(cookie ? { cookie } : {}),
      },
      "next/navigation": {
        redirect: (to) => {
          throw Object.assign(new Error("NEXT_REDIRECT"), { redirectTo: to });
        },
        notFound: () => {
          throw new Error("NEXT_NOT_FOUND");
        },
      },
      "next/cache": { revalidatePath: () => {} },
      "next/link": NEXT_LINK,
      "@/components/motion/primitives": MOTION,
      "./event": { EVENT: EVENT_FX },
      "./mailchimp-manager": fakeMailchimpModule([]).module,
    },
  })(path);
  assert.deepEqual(page.metadata.robots, { index: false, follow: false });
  assert.equal(page.runtime, "nodejs");
  assert.equal(page.dynamic, "force-dynamic");
  assert.equal(page.revalidate, 0);
  try {
    const element = await page.default({
      searchParams: Promise.resolve(event === undefined ? {} : { event }),
    });
    return { html: renderToStaticMarkup(element), redirect: null, page };
  } catch (error) {
    if (error && error.redirectTo) {
      return { html: "", redirect: error.redirectTo, page };
    }
    throw error;
  }
}

test("W3 §3f /report/webinar renders every section for a signed-in owner (the IST line, the preview link, email 01's download), sends anyone else to /report, and says when it is off", async () => {
  const store = fakeStore();
  store.seed(DRAFT);
  store.seed(
    withDraft((d) => (d.date = "2099-02-03")),
    { publish: false },
  );
  const signedIn = await renderManagerPage("app/report/webinar/page.tsx", {
    store,
    cookie: liveCookie(),
    event: DRAFT_ID,
  });
  PRIVATE.push(signedIn.html);
  assert.equal(signedIn.page.maxDuration, 60);
  const text = textOf(signedIn.html);
  for (const heading of [
    M.status.heading,
    M.details.heading,
    M.words.heading,
    M.save.heading,
    M.mailchimp.heading,
    M.journey.heading,
    M.newWebinar.heading,
    M.clear.heading,
    M.report.heading,
  ]) {
    assert.ok(text.includes(heading), heading);
  }
  let last = -1;
  for (const heading of [
    M.status.heading,
    M.details.heading,
    M.words.heading,
    M.save.heading,
    M.mailchimp.heading,
    M.newWebinar.heading,
    M.report.heading,
  ]) {
    const at = text.indexOf(heading);
    assert.ok(at > last, `${heading} in order`);
    last = at;
  }
  assert.ok(
    text.includes(fill(M.details.timeIst, { time: "11:30" })),
    "the IST equivalent",
  );
  assert.ok(
    signedIn.html.includes(`href="/report/webinar/preview?event=${DRAFT_ID}"`),
  );
  assert.ok(signedIn.html.includes(`download="${DRAFT_ID}-01-youre-in.html"`));
  assert.ok(hasTag(signedIn.html, "input", { name: "revision", value: "1" }));
  assert.ok(signedIn.html.includes("disabled"), "buttons wait for the script");
  assert.ok(signedIn.html.includes('href="/report"'), "back to the report");
  const out = await renderManagerPage("app/report/webinar/page.tsx", {
    store,
    cookie: null,
  });
  assert.equal(out.redirect, "/report");
  const expired = await renderManagerPage("app/report/webinar/page.tsx", {
    store,
    cookie: cookieHeader(sessionToken(new Date(Date.now() - 9 * HOUR))),
  });
  assert.equal(expired.redirect, "/report");
  const calls = store.calls.length;
  const off = await renderManagerPage("app/report/webinar/page.tsx", {
    env: { ...FULL_ENV, BF_REPORT_PASSWORD: "" },
    store,
    cookie: liveCookie(),
  });
  assert.ok(textOf(off.html).includes(M.off.heading));
  assert.equal(store.calls.length, calls, "off and signed out read nothing");
  const failed = fakeStore();
  failed.state.down = true;
  const down = await renderManagerPage("app/report/webinar/page.tsx", {
    store: failed,
    cookie: liveCookie(),
  });
  assert.ok(textOf(down.html).includes(M.failed.heading));
  OUTPUTS.push(out.html, off.html, down.html);
});

test("W4 one failed read never puts the error screen in the editor's place: the page is read a second time, and only once more", async () => {
  const store = fakeStore();
  store.seed(DRAFT);
  const open = async (isBroken) => {
    let asked = 0;
    let failed = 0;
    const { html } = await renderManagerPage("app/report/webinar/page.tsx", {
      store: {
        handle(url, init) {
          const name = new URL(String(url)).pathname.split("/").at(-1);
          if (name === "webinar_manager_live") asked += 1;
          if (!isBroken(name, failed)) return store.handle(url, init);
          failed += 1;
          return Promise.resolve(new Response("", { status: 503 }));
        },
      },
      cookie: liveCookie(),
      event: DRAFT_ID,
    });
    PRIVATE.push(html);
    return {
      shown: textOf(html).includes(M.details.heading),
      error: textOf(html).includes(M.failed.heading),
      asked,
    };
  };
  assert.deepEqual(await open(() => false), {
    shown: true,
    error: false,
    asked: 1,
  });
  for (const read of [
    "webinar_manager_live",
    "webinar_manager_list",
    "webinar_manager_get",
  ]) {
    assert.deepEqual(
      await open((name, failed) => name === read && failed === 0),
      { shown: true, error: false, asked: 2 },
      `${read} fails once`,
    );
    assert.deepEqual(
      await open((name) => name === read),
      { shown: false, error: true, asked: 2 },
      `${read} fails every time`,
    );
  }
});

test("W3 §3f /report/webinar/preview: the landing body from the saved draft under a PREVIEW banner, its submit disabled with a note, the seven emails in sandboxed frames; no counter; signed out → /report", async () => {
  const store = fakeStore();
  store.seed(DRAFT);
  const preview = await renderManagerPage(
    "app/report/webinar/preview/page.tsx",
    {
      store,
      cookie: liveCookie(),
      event: DRAFT_ID,
    },
  );
  OUTPUTS.push(preview.html);
  assert.ok(preview.html.includes(`>${M.preview.banner}<`));
  assert.ok(
    textOf(preview.html).includes(fill(M.preview.bannerBody, { id: DRAFT_ID })),
  );
  assert.ok(preview.html.includes(WORDS.page.headline));
  assert.ok(preview.html.includes(SEAT_PREVIEW_NOTE));
  assert.match(preview.html, /<button type="submit" disabled=""/);
  assert.equal((preview.html.match(/<iframe/g) ?? []).length, 7);
  for (const frame of preview.html.match(/<iframe[^>]*>/g)) {
    assert.match(frame, /sandbox=""/);
  }
  assert.ok(!preview.html.includes("zoom.us"), "never the meeting address");
  assert.ok(preview.html.includes(`href="/report/webinar?event=${DRAFT_ID}"`));
  const out = await renderManagerPage("app/report/webinar/preview/page.tsx", {
    store,
  });
  assert.equal(out.redirect, "/report");
  // Nothing here can count a visit: neither the preview nor the landing body mounts the counter.
  for (const file of [
    "app/report/webinar/preview/page.tsx",
    "app/conversation/landing-body.tsx",
  ]) {
    assert.doesNotMatch(codeOnly(file), /ArrivalCounter|arrival-counter/, file);
  }
});

test("W3 §3f landing body: /conversation's open state is LandingBody itself (the counter beside it renders nothing); the preview disables the submit and says so; nothing else differs", () => {
  const env = { ...FX_SETTINGS, NEXT_PUBLIC_SITE_URL: SITE };
  const L = loader({
    env,
    fetch: () => {
      throw new Error("no network in classic mode");
    },
    mocks: {
      "@/components/motion/primitives": MOTION,
      "@/components/site/begin-your-crossing": {
        SecondaryCta: () => null,
        PrimaryCta: () => null,
      },
      "next/navigation": {
        notFound: () => {
          throw new Error("NEXT_NOT_FOUND");
        },
      },
      "next/link": NEXT_LINK,
      "./event": { EVENT: EVENT_FX },
    },
  });
  const pageHtml = renderToStaticMarkup(
    L("app/conversation/page.tsx").default(),
  );
  assert.ok(pageHtml.includes('id="save-your-seat"'), "the page is open");
  const { LandingBody } = L("app/conversation/landing-body.tsx");
  const { readCampaignConfig } = L("lib/webinar-campaign/config.ts");
  const { buildLandingView } = L("lib/webinar-campaign/view.ts");
  const view = buildLandingView(readCampaignConfig(env), {
    now: new Date(),
    siteUrl: SITE,
    event: EVENT_FX,
  });
  assert.equal(view.kind, "open");
  const liveHtml = renderToStaticMarkup(
    React.createElement(LandingBody, { view }),
  );
  assert.equal(liveHtml, pageHtml, "the live page is exactly the landing body");
  const previewHtml = renderToStaticMarkup(
    React.createElement(LandingBody, { view, previewNote: SEAT_PREVIEW_NOTE }),
  );
  OUTPUTS.push(liveHtml, previewHtml);
  assert.match(previewHtml, /<button type="submit" disabled=""/);
  assert.ok(previewHtml.includes(SEAT_PREVIEW_NOTE));
  assert.doesNotMatch(liveHtml, /<button type="submit" disabled=""/);
  assert.ok(!liveHtml.includes(SEAT_PREVIEW_NOTE));
  const withoutForm = (html) => html.replace(/<form[\s\S]*<\/form>/, "<form/>");
  assert.equal(
    withoutForm(previewHtml),
    withoutForm(liveHtml),
    "only the form differs",
  );
  assert.equal(SEAT_PREVIEW_NOTE, M.preview.formNote);
  // The note comes in as a prop: the public form (a client component on
  // /conversation) never imports the manager's words (review, 2 Dec 2026),
  // and the preview page hands it the manager's preview note.
  const seatFormSource = readFileSync(
    new URL("app/conversation/seat-form.tsx", SRC),
    "utf8",
  );
  assert.doesNotMatch(seatFormSource, /manager-copy/);
  const previewSource = readFileSync(
    new URL("app/report/webinar/preview/page.tsx", SRC),
    "utf8",
  );
  assert.match(
    previewSource,
    /previewNote=\{MANAGER_COPY\.preview\.formNote\}/,
  );
});

// ── W4 the owner's own emails ───────────────────────────────────────────────

const own = L0("lib/webinar-campaign/own-emails.ts");
const { EMAIL_NAMES } = L0("lib/webinar-campaign/timing.ts");
const emailRender = L0("lib/webinar-campaign/email-render.ts");
const OWN_TEXT = own.OWN_EMAIL_TEXT;
const OWN_IDS = ["01", "02", "03", "04", "05", "06", "07"];
const htmlField = (id) => own.ownEmailField(id, "html");
const subjectField = (id) => own.ownEmailField(id, "subject");
/** All seven emails, each with its own subject and HTML. */
const SEVEN = deepFreeze(
  Object.fromEntries(
    OWN_IDS.map((id) => [
      id,
      { subject: `Subject ${id}`, html: ownEmailHtml(id) },
    ]),
  ),
);
const withOwn = (emails) => withDraft((d) => (d.emails = clone(emails)));
/** The form's fields for these own emails, as the page posts them. */
const ownFields = (emails) =>
  Object.fromEntries(
    Object.entries(emails).flatMap(([id, { subject, html }]) => [
      [subjectField(id), subject],
      [htmlField(id), html],
    ]),
  );
/** The own emails in the saved draft, unpacked as the site reads them. */
const storedOwn = async (store, id = DRAFT_ID) => {
  const read = await storeLib.readEvent(storeDeps(store), id);
  assert.equal(read.kind, "ok");
  return read.row.draft.emails;
};
const boxOf = (form, id) => form.emails.emails.find((e) => e.id === id);

/** The packed form, made and read here without the store's own code. */
const packed = (text) =>
  `br1:${brotliCompressSync(Buffer.from(text)).toString("base64")}`;
const unpacked = (value) =>
  JSON.parse(
    brotliDecompressSync(Buffer.from(value.slice(4), "base64")).toString(),
  );

/** Always the same text, and hardly smaller once compressed. */
function noise(length, seed) {
  const letters =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  let x = seed;
  let text = "";
  while (text.length < length) {
    x = (Math.imul(x, 1_664_525) + 1_013_904_223) >>> 0;
    text += letters[x >>> 26];
  }
  return text;
}

test("W4 own-emails.ts: seven emails with a subject and an HTML field each; the stored form of the HTML, its size, and the characters no email can hold", () => {
  assert.deepEqual([...own.OWN_EMAIL_IDS], OWN_IDS);
  assert.deepEqual(
    [...own.OWN_EMAIL_FIELDS],
    OWN_IDS.flatMap((id) => [`emails.${id}.subject`, `emails.${id}.html`]),
  );
  assert.deepEqual(model.DRAFT_FIELDS.slice(-14), [...own.OWN_EMAIL_FIELDS]);
  assert.equal(own.OWN_SUBJECT_MAX, 150);
  assert.equal(own.OWN_HTML_MAX_BYTES, 100_000);
  assert.equal(
    own.normaliseOwnHtml("﻿ \r\n<p>a\rb\r\nc\n\nd</p>\r\n\t"),
    "<p>a\nb\nc\n\nd</p>",
  );
  assert.equal(own.normaliseOwnHtml(" \r\n\t"), "");
  for (const [text, bytes] of [
    ["", 0],
    ["abc", 3],
    ["é", 2],
    ["’", 3],
    ["😀", 4],
  ]) {
    assert.equal(own.utf8Bytes(text), bytes, text);
  }
  for (const [bytes, kb] of [
    [0, 0],
    [1, 1],
    [1000, 1],
    [1001, 2],
    [100_000, 100],
    [100_001, 101],
  ]) {
    assert.equal(own.kilobytes(bytes), kb, String(bytes));
  }
  for (const fine of ["", "a\tb\nc", " ­͏‌ ﻿", "😀 é ’", "�"]) {
    assert.equal(own.hasHiddenCharacter(fine), false, JSON.stringify(fine));
  }
  for (const bad of [
    "\u0000",
    "a\u0007",
    "\u001b[0m",
    "\r",
    "\u007f",
    "\u0085",
    "\u009f",
    "\ud83d",
    "\ude00",
    "\ud83dx",
    "a\ude00\ud83d",
  ]) {
    assert.equal(own.hasHiddenCharacter(bad), true, JSON.stringify(bad));
  }
});

test("W4 own emails in a draft: absent while there are none; only the ones the owner changed, tidied, in email order; unknown ids and parts dropped; idempotent; the webinar itself unchanged", () => {
  for (const none of [
    undefined,
    {},
    { "02": {} },
    { "02": { subject: "", html: "" } },
    { "02": { subject: "  ", html: " \r\n\t" }, "07": { subject: "" } },
    { "00": { subject: "x" }, "08": { html: "y" }, 2: { subject: "x" } },
  ]) {
    const checked = model.validateDraft(
      withDraft((d) => {
        if (none !== undefined) d.emails = none;
      }),
      NOW,
    );
    assert.equal(checked.ok, true, JSON.stringify(checked));
    assert.ok(!("emails" in checked.draft), JSON.stringify(none));
    assert.deepEqual(checked.draft, clone(DRAFT));
  }
  const html = ownEmailHtml("02");
  const replay = {
    subject: "[Replay] Thank you for coming",
    html: ownEmailHtml("05"),
  };
  const checked = model.validateDraft(
    withOwn({
      "07": { subject: " Closes tonight ", html: "", note: "dropped" },
      "05": replay,
      "02": { html: `﻿${html.replace(/\n/g, "\r\n")}\r\n\r\n` },
      "09": { subject: "x", html: "x" },
    }),
    NOW,
  );
  assert.equal(checked.ok, true, JSON.stringify(checked));
  assert.deepEqual(checked.draft, {
    ...clone(DRAFT),
    emails: {
      "02": { subject: "", html },
      "05": replay,
      "07": { subject: "Closes tonight", html: "" },
    },
  });
  assert.deepEqual(Object.keys(checked.draft.emails), ["02", "05", "07"]);
  assert.deepEqual(
    model.validateDraft(checked.draft, NOW),
    checked,
    "idempotent",
  );
  // What W1 reads of the webinar never depends on them.
  assert.deepEqual(
    model.toWebinarEvent(checked.draft),
    model.toWebinarEvent(DRAFT),
  );
  assert.deepEqual(model.toSettings(checked.draft), model.toSettings(DRAFT));
});

test("W4 own emails, before sending: the page answers an email over 100 KB itself, in the server's words, and lets everything else through", () => {
  const form = new FormData();
  assert.deepEqual(own.tooBigEmails(form), [], "no boxes, no problems");
  for (const id of own.OWN_EMAIL_IDS) {
    form.set(htmlField(id), "x".repeat(100_000));
    form.set(subjectField(id), "s".repeat(200_000));
  }
  assert.deepEqual(own.tooBigEmails(form), [], "100 KB each is allowed");
  // Line ends and the space around the HTML count as they are stored.
  form.set(htmlField("03"), `  ${"\r\n".repeat(9)}${"x\r\n".repeat(50_000)}`);
  assert.deepEqual(own.tooBigEmails(form), []);

  const big = { "02": "x".repeat(100_001), "06": "’".repeat(50_000) };
  for (const [id, html] of Object.entries(big)) form.set(htmlField(id), html);
  const answer = own.tooBigEmails(form);
  assert.deepEqual(answer, [
    {
      field: "emails.02.html",
      message: fill(OWN_TEXT.tooBig, { max: "100", count: "101" }),
    },
    {
      field: "emails.06.html",
      message: fill(OWN_TEXT.tooBig, { max: "100", count: "150" }),
    },
  ]);
  const checked = model.validateDraft(
    withDraft((d) => {
      d.emails = Object.fromEntries(
        Object.entries(big).map(([id, html]) => [id, { subject: "", html }]),
      );
    }),
    NOW,
  );
  assert.equal(checked.ok, false);
  assert.deepEqual(checked.problems, answer, "the server says the same");
});

test("W4 own emails in a draft: the rules for a subject and for the HTML's size and characters, each at its own box; what an email says never makes a stored draft invalid", () => {
  const found = (id, part, value) =>
    problemsOf(withDraft((d) => (d.emails = { [id]: { [part]: value } })));
  for (const subject of [
    "x".repeat(150),
    "😀".repeat(75),
    "[Replay] Watch it again",
    "50% off <today> & more",
    "Don’t miss it…",
  ]) {
    assert.deepEqual(found("03", "subject", subject), [], subject);
  }
  for (const [subject, message] of [
    ["x".repeat(151), fill(TEXT.tooLong, { max: "150", count: "151" })],
    ["two\nlines", TEXT.control],
    ["a\u0000b", TEXT.control],
    ["{{SESSION_DATE}} is here", TEXT.placeholder],
    ["[Subject — pending approval]", TEXT.placeholder],
    ["Soon […]", TEXT.placeholder],
    [5, TEXT.notText],
    [null, TEXT.notText],
    [["x"], TEXT.notText],
  ]) {
    assert.deepEqual(
      found("03", "subject", subject),
      [{ field: subjectField("03"), message }],
      JSON.stringify(subject),
    );
  }
  for (const html of ["x".repeat(100_000), "’".repeat(33_333)]) {
    assert.deepEqual(found("06", "html", html), [], String(html.length));
  }
  for (const [html, message] of [
    ["x".repeat(100_001), fill(OWN_TEXT.tooBig, { max: "100", count: "101" })],
    ["’".repeat(50_000), fill(OWN_TEXT.tooBig, { max: "100", count: "150" })],
    ["<p>a\u0000b</p>", OWN_TEXT.characters],
    ["<p>\ud83d</p>", OWN_TEXT.characters],
    [5, TEXT.notText],
    [null, TEXT.notText],
    [{}, TEXT.notText],
  ]) {
    assert.deepEqual(
      found("06", "html", html),
      [{ field: htmlField("06"), message }],
      JSON.stringify(html)?.slice(0, 40),
    );
  }
  for (const email of ["x", 5, null, []]) {
    assert.deepEqual(
      problemsOf(withDraft((d) => (d.emails = { "04": email }))),
      [{ field: htmlField("04"), message: TEXT.notText }],
    );
  }
  for (const emails of ["br1:AAAA", 5, null, []]) {
    assert.deepEqual(problemsOf(withDraft((d) => (d.emails = emails))), [
      { field: "form", message: TEXT.form },
    ]);
  }
  assert.deepEqual(
    fieldsOf(
      withOwn({
        "05": { subject: "x".repeat(151) },
        "02": { subject: "{{X}}", html: "x".repeat(100_001) },
      }),
    ),
    [subjectField("02"), htmlField("02"), subjectField("05")],
    "all of them, in email order",
  );
  // Links, placeholders and the rest are checked when the owner saves and
  // when the emails are made, never here: a rule added later must not make a
  // stored webinar (and its joining link) unreadable.
  const wrong =
    '<p>{{JOIN_URL}} <a href="https://elsewhere.example">x</a> [words — pending approval] �';
  const read = model.validateDraft(
    withOwn({ "02": { subject: "", html: wrong } }),
    NOW,
  );
  assert.equal(read.ok, true, JSON.stringify(read));
  assert.equal(read.draft.emails["02"].html, wrong);
});

test("W4 the store: own emails are kept packed in one text value that fits the column and come back whole; the public pages' read leaves them out; a webinar without any is stored as before", async () => {
  const { S, log } = storeModule();
  const db = fakeStore();
  const d = storeDeps(db);
  const draft = withOwn(SEVEN);
  assert.equal(await S.createEvent(d, DRAFT_ID, draft), "created");
  const sent = db.calls.at(-1).body.p_draft;
  const { emails, ...rest } = sent;
  assert.deepEqual(rest, clone(DRAFT), "everything else as it always was");
  assert.match(emails, /^br1:[A-Za-z0-9+/]+={0,2}$/);
  assert.deepEqual(unpacked(emails), clone(SEVEN));
  assert.ok(emails.length < 44_000, String(emails.length));
  assert.ok(
    Buffer.byteLength(JSON.stringify(sent)) < 65_536,
    "under the table's limit",
  );
  assert.deepEqual((await S.readEvent(d, DRAFT_ID)).row.draft, draft);
  // Saved again, then published: both copies come back whole.
  const edited = withOwn({
    "05": { subject: "", html: ownEmailHtml("05", { words: "Other words." }) },
  });
  assert.deepEqual(await S.saveDraft(d, DRAFT_ID, edited, 1), {
    kind: "saved",
    revision: 2,
  });
  assert.match(db.calls.at(-1).body.p_draft.emails, /^br1:/);
  assert.equal(await S.publishEvent(d, DRAFT_ID, 2), "published");
  const { row } = await S.readEvent(d, DRAFT_ID);
  assert.deepEqual([row.draft, row.published], [edited, edited]);
  const live = await S.readLive(d);
  assert.equal(live.live.eventId, DRAFT_ID);
  assert.deepEqual(live.live.published, clone(DRAFT), "without the emails");
  // None: no key at all, exactly as before W4.
  assert.deepEqual(await S.saveDraft(d, DRAFT_ID, DRAFT, 2), {
    kind: "saved",
    revision: 3,
  });
  assert.deepEqual(db.calls.at(-1).body.p_draft, clone(DRAFT));
  assert.deepEqual(log.lines, []);
});

test("W4 the store: own emails that can't be read fail the webinar's read (never dropped unnoticed) but never take the live webinar down; too many to keep are refused before any request", async () => {
  const { S, log } = storeModule();
  const at = "2099-01-04T06:00:01.000456+00:00";
  const answering = (body) => ({
    store: STORE,
    fetch: async () => Response.json(body),
  });
  const rowWith = (draft, published) => ({
    event_id: DRAFT_ID,
    draft,
    published,
    revision: 3,
    prepared_at: null,
    published_at: published === null ? null : at,
    created_at: at,
    updated_at: at,
  });
  const good = packed(JSON.stringify(SEVEN));
  const holding = (emails) => ({ ...clone(DRAFT), emails });
  const fine = await S.readEvent(
    answering(rowWith(holding(good), holding(good))),
    DRAFT_ID,
  );
  assert.deepEqual(fine.row.draft, withOwn(SEVEN));
  assert.deepEqual(fine.row.published, withOwn(SEVEN));
  for (const bad of [
    "",
    "br1:",
    "br1:!!!!",
    `br2:${good.slice(4)}`,
    good.slice(4),
    good.slice(0, -12),
    "<html>",
    5,
    null,
    true,
    [],
    clone(SEVEN),
    packed("not json"),
    packed("null"),
    packed("5"),
    packed("[]"),
    packed(JSON.stringify({ "02": { subject: 5, html: "" } })),
    packed(JSON.stringify({ "02": { html: "x".repeat(100_001) } })),
    packed(JSON.stringify({ "09": "x".repeat(2_000_001) })),
  ]) {
    const label = String(JSON.stringify(bad)).slice(0, 60);
    assert.deepEqual(
      await S.readEvent(
        answering(rowWith(holding(bad), clone(DRAFT))),
        DRAFT_ID,
      ),
      FAILED,
      label,
    );
    assert.deepEqual(
      await S.readEvent(
        answering(rowWith(clone(DRAFT), holding(bad))),
        DRAFT_ID,
      ),
      FAILED,
      `published: ${label}`,
    );
    const live = await S.readLive(
      answering({
        event_id: DRAFT_ID,
        published: holding(bad),
        published_at: at,
      }),
    );
    assert.equal(live.kind, "ok", label);
    assert.deepEqual(live.live.published, clone(DRAFT), label);
  }
  for (const line of log.lines) {
    assert.equal(
      line,
      "[manager] read event failed: invalid stored draft",
      "never a word of an email",
    );
  }
  // Too big once packed: refused before any request.
  const huge = { "02": { subject: "", html: noise(90_000, 1) } };
  assert.equal(S.ownEmailsFit(undefined), true);
  assert.equal(S.ownEmailsFit(SEVEN), true);
  assert.equal(S.ownEmailsFit(huge), false);
  const db = fakeStore();
  assert.equal(
    await S.createEvent(storeDeps(db), DRAFT_ID, withOwn(huge)),
    "failed",
  );
  assert.deepEqual(
    await S.saveDraft(storeDeps(db), DRAFT_ID, withOwn(huge), 1),
    FAILED,
  );
  assert.equal(db.calls.length, 0);
  // The fullest draft that is accepted still fits the column's 65,535 bytes.
  const full = withDraft((d) => {
    for (const [key, max] of Object.entries(model.WORD_LIMITS.page)) {
      d.words.page[key] = "’".repeat(max);
    }
    for (const [n, list] of ["get", "cover"].entries()) {
      d.words.page[list] = Array.from(
        { length: model.WORD_LIMITS.listItems.max },
        (_, i) => "’".repeat(model.WORD_LIMITS.listItem - 2) + `${n}${i}`,
      );
    }
    for (const [key, max] of Object.entries(model.WORD_LIMITS.offer)) {
      d.words.offer[key] = "’".repeat(max);
    }
    let length = 30_000;
    const emails = () => ({ "02": { subject: "", html: noise(length, 7) } });
    while (S.ownEmailsFit(emails())) length += 500;
    length -= 500;
    d.emails = emails();
  });
  assert.equal(S.ownEmailsFit(full.emails), true);
  assert.equal(await S.createEvent(storeDeps(db), DRAFT_ID, full), "created");
  const stored = db.calls.at(-1).body.p_draft;
  assert.ok(stored.emails.length > 43_000, String(stored.emails.length));
  assert.ok(
    Buffer.byteLength(JSON.stringify(stored)) < 65_536,
    String(Buffer.byteLength(JSON.stringify(stored))),
  );
});

test("W4 the view: seven email boxes, each with its one line about links, the standard subject and what else it needs", async () => {
  const { w, view } = await seeded(FULL_ENV);
  const { emails } = view.working.draftForm;
  assert.deepEqual(
    [emails.id, emails.heading, emails.intro, emails.maxKb],
    ["manager-emails", M.emails.heading, M.emails.intro, 100],
  );
  assert.deepEqual(
    emails.emails.map((email) => [email.id, email.title]),
    OWN_IDS.map((id) => [
      id,
      fill(M.preview.emailTitle, { id, name: EMAIL_NAMES[id] }),
    ]),
  );
  const join = `${SITE}/conversation/join`;
  const calendar = `${SITE}/conversation/calendar.ics`;
  const replay = `${SITE}/conversation/replay`;
  const offer = `${SITE}/premium`;
  assert.deepEqual(
    emails.emails.map((email) => email.links),
    [
      fill(M.emails.linksJoinCalendar, { join, calendar }),
      fill(M.emails.linksJoinCalendar, { join, calendar }),
      fill(M.emails.linksJoin, { join }),
      fill(M.emails.linksJoin, { join }),
      fill(M.emails.linksReplayOffer, { replay, offer }),
      fill(M.emails.linksOfferReplay, { offer, replay }),
      fill(M.emails.linksOfferReplay, { offer, replay }),
    ],
  );
  for (const { id, links } of emails.emails) {
    assert.match(links, /^Don’t add different links\. /, id);
    assert.doesNotMatch(links, /[{}]/, id);
  }
  assert.deepEqual(
    emails.emails.map((email) => email.note),
    [M.emails.byHand, null, null, null, null, null, null],
  );
  const standard = emailRender.renderEmails(
    model.toWebinarEvent(DRAFT),
    model.toSettings(DRAFT),
    NOW,
  );
  assert.equal(standard.ok, true);
  for (const { id, subject, html } of emails.emails) {
    const usual = standard.emails.find((email) => email.id === id).subject;
    assert.deepEqual(
      subject,
      {
        kind: "text",
        name: `emails.${id}.subject`,
        id: `manager-emails-${id}-subject`,
        label: M.emails.subject,
        hint: fill(M.emails.subjectHint, { subject: usual }),
        value: "",
        max: 150,
        ist: false,
        gmt: false,
      },
      id,
    );
    assert.deepEqual(
      html,
      {
        kind: "textarea",
        name: `emails.${id}.html`,
        id: `manager-emails-${id}-html`,
        label: M.emails.html,
        hint: M.emails.htmlHint,
        value: "",
        max: null,
        ist: false,
        gmt: false,
      },
      id,
    );
  }
  // Without an offer, 06 and 07 don't go out: their rows say so.
  const saved = await w.run(
    "saveDraftAction",
    formFields(view.working.draftForm, {
      offerEndsDate: "",
      offerEndsTime: "",
    }),
  );
  assert.equal(saved.ok, true, JSON.stringify(saved));
  const without = (await w.view()).working.draftForm.emails.emails;
  assert.deepEqual(
    without.map((email) => email.note),
    [
      M.emails.byHand,
      null,
      null,
      null,
      null,
      M.emails.offerOnly,
      M.emails.offerOnly,
    ],
  );
  assert.deepEqual(
    without.map((email) => email.subject.hint === M.emails.subjectHintPlain),
    [false, false, false, false, false, true, true],
  );
});

test("W4 save: the owner's emails are kept with the draft and shown again; an emptied box goes back to the standard email; a page opened before the boxes existed keeps what was saved", async () => {
  const { w, view } = await seeded(FULL_ENV);
  const html = ownEmailHtml("02");
  const saved = await w.run(
    "saveDraftAction",
    formFields(view.working.draftForm, {
      // As a browser posts a textarea: every line ends in CRLF.
      [htmlField("02")]: `${html.replace(/\n/g, "\r\n")}\r\n`,
      [subjectField("05")]: " Thank you for coming ",
    }),
  );
  assert.deepEqual(saved, {
    ok: true,
    tone: "success",
    message: M.save.saved,
    revision: 2,
    eventId: DRAFT_ID,
  });
  const kept = {
    "02": { subject: "", html },
    "05": { subject: "Thank you for coming", html: "" },
  };
  assert.deepEqual(await storedOwn(w.store), kept);
  const again = (await w.view()).working.draftForm;
  assert.equal(boxOf(again, "02").html.value, html);
  assert.equal(boxOf(again, "05").subject.value, "Thank you for coming");
  assert.equal(
    boxOf(again, "05").subject.hint,
    boxOf(view.working.draftForm, "05").subject.hint,
    "the hint still gives the standard subject",
  );
  // A page opened before this version has none of the boxes.
  const old = formFields(again, { "words.page.host": "Someone else" });
  for (const name of own.OWN_EMAIL_FIELDS) delete old[name];
  assert.equal((await w.run("saveDraftAction", old)).ok, true);
  assert.deepEqual(await storedOwn(w.store), kept, "kept");
  assert.equal(
    w.store.events.get(DRAFT_ID).draft.words.page.host,
    "Someone else",
  );
  // Emptied boxes: the standard emails again, and nothing left behind.
  const latest = (await w.view()).working.draftForm;
  const cleared = await w.run(
    "saveDraftAction",
    formFields(latest, {
      [htmlField("02")]: "",
      [subjectField("05")]: "  ",
    }),
  );
  assert.equal(cleared.ok, true, JSON.stringify(cleared));
  assert.ok(!("emails" in w.store.events.get(DRAFT_ID).draft));
});

test("W4 save refused: what is wrong with an email is said at its own box, with every other problem, and nothing is saved", async () => {
  const { w, view } = await seeded(FULL_ENV);
  const form = view.working.draftForm;
  const refusal = async (overrides) => {
    const result = await w.run("saveDraftAction", formFields(form, overrides));
    assert.equal(result.ok, false);
    assert.equal(result.message, M.save.invalid);
    return result.problems;
  };
  const at = (id, message) => [{ field: htmlField(id), message }];
  // A link to another site: its host is named, never its address.
  const [away, ...none] = await refusal({
    [htmlField("03")]: ownEmailHtml("03", {
      extra: '<p><a href="https://www.instagram.com/someone">Follow</a></p>',
    }),
  });
  assert.deepEqual(none, []);
  assert.equal(away.field, htmlField("03"));
  assert.match(
    away.message,
    /^Fix this in the HTML \(line \d+\): .*www\.instagram\.com/,
  );
  assert.ok(!away.message.includes("someone"));
  // The wrong email's file; no unsubscribe link; not a whole email.
  assert.deepEqual(
    await refusal({ [htmlField("05")]: ownEmailHtml("02") }),
    at("05", fill(OWN_TEXT.mainLink, { url: `${SITE}/conversation/replay` })),
  );
  assert.deepEqual(
    await refusal({
      [htmlField("04")]: ownEmailHtml("04").replace("*|UNSUB|*", SITE),
    }),
    at("04", OWN_TEXT.noUnsubscribe),
  );
  assert.deepEqual(
    await refusal({ [htmlField("01")]: "<p>Hello *|FNAME|*</p>" }),
    at("01", OWN_TEXT.notWhole),
  );
  // The same file twice: named once, at the second.
  assert.deepEqual(
    await refusal({
      [htmlField("02")]: ownEmailHtml("02"),
      [htmlField("03")]: ownEmailHtml("02"),
    }),
    at("03", fill(OWN_TEXT.twin, { email: "02" })),
  );
  // Markup the copy read back from Mailchimp could not be checked against.
  const stray = ownEmailHtml("02", { extra: "\n<p>5 < 6</p>" });
  const line = stray.slice(0, stray.indexOf("5 < 6")).split("\n").length;
  assert.deepEqual(
    await refusal({ [htmlField("02")]: stray }),
    at("02", fill(OWN_TEXT.unreadable, { line: String(line) })),
  );
  // Problems of every kind together; a box validateDraft already reported is
  // not reported twice.
  const several = await refusal({
    "words.page.headline": "",
    [subjectField("02")]: "x".repeat(151),
    [htmlField("04")]: "x".repeat(100_001),
    [htmlField("07")]: ownEmailHtml("05"),
  });
  assert.deepEqual(several, [
    { field: "words.page.headline", message: TEXT.required },
    {
      field: subjectField("02"),
      message: fill(TEXT.tooLong, { max: "150", count: "151" }),
    },
    {
      field: htmlField("04"),
      message: fill(OWN_TEXT.tooBig, { max: "100", count: "101" }),
    },
    {
      field: htmlField("07"),
      message: fill(OWN_TEXT.mainLink, { url: `${SITE}/premium` }),
    },
  ]);
  // A subject's open tag is named at the subject, with or without own HTML.
  for (const html of ["", ownEmailHtml("03")]) {
    assert.deepEqual(
      await refusal({
        [subjectField("03")]: "*|FNAME*, we start in one hour",
        [htmlField("03")]: html,
      }),
      [{ field: subjectField("03"), message: OWN_TEXT.mergeTag }],
    );
  }
  // Each one fine, but too much to keep together: the largest is named.
  assert.deepEqual(
    await refusal({
      [htmlField("02")]: ownEmailHtml("02", { words: noise(40_000, 2) }),
      [htmlField("05")]: ownEmailHtml("05", { words: noise(60_000, 3) }),
      [htmlField("06")]: ownEmailHtml("06"),
    }),
    at("05", OWN_TEXT.together),
  );
  assert.equal(w.store.count("webinar_manager_save"), 0, "nothing written");
  assert.equal(w.store.events.get(DRAFT_ID).revision, 1);
  // An email with every allowed kind of link is saved.
  const fine = await w.run(
    "saveDraftAction",
    formFields(form, {
      [htmlField("06")]: ownEmailHtml("06", {
        extra: `<p><a href="${SITE}/conversation/replay">Replay</a> <a href="${SITE}/webinar">Earlier ones</a></p>`,
      }),
    }),
  );
  assert.equal(fine.ok, true, JSON.stringify(fine));
});

test("W4 published: the owner's emails reach Mailchimp with every action, and are email 01's file and the preview's emails; saved ones wait for publishing", async () => {
  const w = await published(FULL_ENV);
  const mine = {
    "01": { subject: "You are in", html: ownEmailHtml("01") },
    "02": { subject: "", html: ownEmailHtml("02") },
    "06": { subject: "Last answers", html: "" },
  };
  const form = (await w.view()).working.draftForm;
  const saved = await w.run(
    "saveDraftAction",
    formFields(form, ownFields(mine)),
  );
  assert.equal(saved.ok, true, JSON.stringify(saved));
  // Email 01's box and the preview show the saved draft.
  const { email01 } = (await w.view()).working;
  assert.equal(email01.kind, "ready");
  assert.equal(email01.fromDraft, true);
  assert.equal(email01.subject, "You are in");
  assert.equal(email01.html, mine["01"].html);
  assert.equal(
    decodeURIComponent(email01.downloadHref.split(",").slice(1).join(",")),
    mine["01"].html,
  );
  const preview = await w.manager.loadPreview(w.deps, { siteUrl: SITE });
  PRIVATE.push(JSON.stringify(preview));
  assert.deepEqual(preview.emailProblems, []);
  const shown = (id) => preview.emails.find((email) => email.id === id);
  assert.deepEqual(
    preview.emails.map((email) => email.source === M.preview.sourceOwn),
    [true, true, false, false, false, false, false],
  );
  assert.ok(
    preview.emails.every(
      ({ source }) =>
        source === M.preview.sourceOwn || source === M.preview.sourceStandard,
    ),
  );
  assert.equal(shown("02").html, mine["02"].html);
  assert.equal(
    shown("02").preview,
    fill(M.preview.previewLine, { preview: "Preview of email 02." }),
  );
  assert.equal(
    shown("06").subject,
    fill(M.preview.subject, { subject: "Last answers" }),
  );
  assert.ok(!shown("06").html.includes("Last answers"));
  // Not published yet: Mailchimp waits, and the emails stay as they were.
  const early = await w.run("prepareMailchimpAction", { event: DRAFT_ID });
  assert.equal(early.ok, false);
  assert.deepEqual(w.mc.calls, []);
  const result = await w.run("publishAction", {
    event: DRAFT_ID,
    revision: "2",
    confirm: "yes",
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  for (const [action, extra] of [
    ["prepareMailchimpAction", {}],
    ["scheduleMailchimpAction", {}],
    ["mailchimpStatusAction", {}],
    ["unscheduleMailchimpAction", { emails: "02" }],
  ]) {
    const done = await w.run(action, { event: DRAFT_ID, ...extra });
    assert.equal(done.ok, true, `${action} ${JSON.stringify(done)}`);
  }
  assert.deepEqual(
    w.mc.calls.map((call) => [call.op, call.deps.ownEmails]),
    ["prepare", "schedule", "status", "unschedule"].map((op) => [op, mine]),
  );
  const after = (await w.view()).working;
  assert.equal(after.email01.fromDraft, false);
  assert.deepEqual(after.mailchimp.problems, []);
  const subjectOf = (id) =>
    after.mailchimp.rows.find((row) => row.id === id).subject;
  assert.equal(subjectOf("01"), "You are in");
  assert.equal(subjectOf("06"), "Last answers");
  // The public site reads the webinar without them.
  assert.ok(!JSON.stringify(await w.site()).includes("Email 02"));
});

test("W4 an own email that breaks a rule added after it was saved: the webinar, its page and its joining link keep working; the manager names the problem and nothing is sent to Mailchimp", async () => {
  // Stored as an older version might have left it: a link to another site.
  const store = fakeStore();
  const old = withOwn({
    "04": {
      subject: "",
      html: ownEmailHtml("04", {
        extra: '<p><a href="https://elsewhere.example/x">More</a></p>',
      }),
    },
  });
  const d = storeDeps(store);
  assert.equal(await storeLib.createEvent(d, DRAFT_ID, old), "created");
  assert.equal(await storeLib.publishEvent(d, DRAFT_ID, 1), "published");
  // With the real Mailchimp module, so its own check of the emails runs.
  const w = managerWorld(FULL_ENV, {
    store,
    realMailchimpModule: true,
    mailchimpFetch: async () => {
      throw new Error("nothing may be asked of Mailchimp");
    },
  });
  const site = await w.site();
  assert.equal(site.event.id, DRAFT_ID);
  assert.equal(site.config.kind, "ready", JSON.stringify(site.config.kind));
  const { working } = await w.view();
  assert.deepEqual(working.mailchimp.rows, []);
  assert.equal(working.mailchimp.problems.length, 1);
  assert.match(
    working.mailchimp.problems[0],
    /^04: .*elsewhere\.example/,
    "named, with the site it leads to",
  );
  assert.deepEqual(working.email01, {
    kind: "problems",
    problems: working.mailchimp.problems,
  });
  const preview = await w.manager.loadPreview(w.deps, { siteUrl: SITE });
  PRIVATE.push(JSON.stringify(preview));
  assert.equal(preview.landing.kind, "open", "the page is still previewed");
  assert.deepEqual(preview.emailProblems, working.mailchimp.problems);
  assert.deepEqual(preview.emails, []);
  for (const action of ["prepareMailchimpAction", "scheduleMailchimpAction"]) {
    const refused = await w.run(action, { event: DRAFT_ID });
    assert.equal(refused.ok, false, action);
  }
  assert.deepEqual(w.asked, [], "no request at all");
  // Any save asks for that email to be put right first.
  const result = await w.run(
    "saveDraftAction",
    formFields(working.draftForm, { "words.page.host": "Someone else" }),
  );
  assert.equal(result.ok, false);
  assert.deepEqual(
    result.problems.map((problem) => problem.field),
    [htmlField("04")],
  );
});

test("W4 a new webinar starts with the standard emails: the owner's never carry over with last time's words and dates", async () => {
  const w = await published(FULL_ENV);
  const form = (await w.view()).working.draftForm;
  const mine = { "04": { subject: "We are live", html: ownEmailHtml("04") } };
  assert.equal(
    (await w.run("saveDraftAction", formFields(form, ownFields(mine)))).ok,
    true,
  );
  const created = await w.run("startNewWebinarAction", {
    source: DRAFT_ID,
    date: "2099-02-03",
    time: "08:00",
    zoomUrl: "",
  });
  assert.equal(created.ok, true, JSON.stringify(created));
  assert.ok(!("emails" in w.store.events.get(NEXT_ID).draft));
  const view = await w.view();
  assert.equal(view.working.eventId, NEXT_ID);
  for (const email of view.working.draftForm.emails.emails) {
    assert.deepEqual([email.subject.value, email.html.value], ["", ""]);
  }
  assert.deepEqual(await storedOwn(w.store), mine, "the old one keeps its own");
});

test("W4 the manager's page: one closed row per email with its links line, a subject box, a file chooser that sends nothing itself and a box for the HTML; a row with a problem opens", async () => {
  const store = fakeStore();
  const html02 = ownEmailHtml("02");
  const draft = withOwn({
    "02": { subject: "", html: html02 },
    "05": { subject: "Thank you for coming", html: "" },
  });
  assert.equal(
    await storeLib.createEvent(storeDeps(store), DRAFT_ID, draft),
    "created",
  );
  const { html } = await renderManagerPage("app/report/webinar/page.tsx", {
    store,
    cookie: liveCookie(),
    event: DRAFT_ID,
  });
  PRIVATE.push(html);
  const from = html.indexOf('<fieldset id="manager-emails"');
  assert.ok(from > 0);
  const section = html.slice(from, html.indexOf("</fieldset>", from));
  const isOpen = (tag) => /\sopen(?:=|\s|>)/.test(tag);
  const rows = section.match(/<details[^>]*>/g);
  assert.equal(rows.length, 7);
  assert.ok(!rows.some(isOpen), "every row is closed");
  const files = section.match(/<input[^>]*type="file"[^>]*>/g);
  assert.equal(files.length, 7);
  for (const input of files) {
    assert.doesNotMatch(input, /\sname=/, "the file itself is never sent");
  }
  for (const name of own.OWN_EMAIL_FIELDS) {
    assert.equal(section.split(`name="${name}"`).length - 1, 1, name);
  }
  const text = textOf(section);
  for (const { links } of (await managerWorld(FULL_ENV, { store }).view())
    .working.draftForm.emails.emails) {
    assert.ok(text.includes(links), links);
  }
  assert.deepEqual(
    section
      .split("<details")
      .slice(1)
      .map((row) =>
        [M.emails.stateOwn, M.emails.stateSubject, M.emails.stateStandard].find(
          (state) => row.includes(`>${state}<`),
        ),
      ),
    [
      M.emails.stateStandard,
      M.emails.stateOwn,
      M.emails.stateStandard,
      M.emails.stateStandard,
      M.emails.stateSubject,
      M.emails.stateStandard,
      M.emails.stateStandard,
    ],
  );
  // The owner's HTML is text in its box, never part of the page.
  assert.ok(section.includes("&lt;h1&gt;Heading of email 02&lt;/h1&gt;"));
  assert.ok(!html.includes("<h1>Heading of email 02</h1>"));

  // Each row's boxes form a group named after its email: the three labels
  // are the same in all seven.
  const groups = [
    ...section.matchAll(/<div role="group" aria-labelledby="([^"]+)"/g),
  ].map(([, id]) =>
    textOf(section.slice(section.indexOf(`id="${id}"`)).split("</span>")[0]),
  );
  assert.equal(groups.length, 7);
  OWN_IDS.forEach((id, index) => {
    assert.ok(groups[index].includes(`Email ${id}: ${EMAIL_NAMES[id]}`), id);
  });
  for (const input of files) {
    // After "Back" a browser would show a file that is not in the box.
    assert.match(input, /autoComplete="off"/i);
  }
  // Nothing is waiting to be saved, and nothing holds publishing back.
  for (const words of [M.save.unsaved, M.publish.unsaved, M.mailchimp.unsaved])
    assert.ok(!textOf(html).includes(words), words);
  assert.ok(!text.includes("not saved yet"));
});

test("W4 until the page's script has loaded nothing can be typed, chosen or sent: every box is locked, every action's button is off, and only signing out works", async () => {
  // What the server sends is how the page stands until its script runs: words
  // typed then would be lost, and a button would send the form by itself.
  const used = fakeStore();
  used.seed(DRAFT);
  for (const { store, event, ids, files, actions } of [
    {
      store: used,
      event: DRAFT_ID,
      ids: [
        "manager-time",
        "manager-offerCode",
        "manager-words-page-headline",
        "manager-words-page-cover-1",
        "manager-words-page-closingBody",
        "manager-emails-05-subject",
        "manager-emails-05-html",
        "manager-new-date",
      ],
      files: 7,
      actions: [M.save.submit, M.publish.submit, M.newWebinar.submit],
    },
    // Before the first webinar: "Get started".
    {
      store: fakeStore(),
      event: undefined,
      ids: ["manager-bring-in-zoomUrl", "manager-new-date"],
      files: 0,
      actions: [M.start.submit, M.newWebinar.submit],
    },
  ]) {
    const { html } = await renderManagerPage("app/report/webinar/page.tsx", {
      store,
      cookie: liveCookie(),
      event,
    });
    PRIVATE.push(html);
    const tags = (names) =>
      html.match(new RegExp(`<(?:${names})\\b[^>]*>`, "g")) ?? [];
    const typeOf = (tag) => /\stype="([^"]*)"/.exec(tag)?.[1] ?? "";
    const isOff = (tag) => /\sdisabled=""/.test(tag);

    const boxes = tags("input|textarea|select").filter(
      (tag) => !["hidden", "checkbox"].includes(typeOf(tag)),
    );
    for (const id of ids) {
      assert.ok(
        boxes.some((tag) => tag.includes(` id="${id}"`)),
        id,
      );
    }
    assert.equal(
      boxes.filter((tag) => typeOf(tag) === "file").length,
      files,
      "file choosers",
    );
    for (const tag of boxes) {
      // A file chooser knows no readonly.
      const locked =
        typeOf(tag) === "file" ? isOff(tag) : /\sreadonly=""/i.test(tag);
      assert.ok(locked, tag);
    }

    const buttons = [
      ...html.matchAll(/(<button\b[^>]*>)([\s\S]*?)<\/button>/g),
    ];
    assert.deepEqual(
      buttons.filter(([, tag]) => !isOff(tag)).map(([, , words]) => words),
      [M.page.signOut],
    );
    const off = buttons.map(([, , words]) => textOf(words).trim());
    for (const label of actions) assert.ok(off.includes(label), label);
  }
});

test("W4 the seven rows on their own: a closed row says what is in it, whether it is saved and whether it needs fixing; problems of an email changed since are only a list; advice never looks like a problem", async () => {
  const { OwnEmailBoxes } = loader()("app/report/webinar/own-email-boxes.tsx");
  const { emails } = (await seeded(FULL_ENV)).view.working.draftForm;
  const box = (id, part) => `manager-emails-${id}-${part}`;
  const render = ({
    values = {},
    saved = {},
    problems,
    earlier,
    code = "",
    reading = {},
    ready = true,
  }) =>
    renderToStaticMarkup(
      React.createElement(OwnEmailBoxes, {
        model: emails,
        values,
        saved,
        offerCode: code,
        reading,
        ready,
        onChange() {},
        onReading() {},
        problems: new Map(problems),
        earlier: new Map(earlier),
        textBox: (field) => React.createElement("i", null, field.name),
      }),
    )
      .split(/(?=<details)/)
      .slice(1);
  const chips = (row) =>
    [
      ...row
        .slice(0, row.indexOf("</summary>"))
        .matchAll(/rounded-full[^>]*>([^<]*)</g),
    ].map((match) => match[1]);
  const { needsFixing, stateOwn, stateStandard, stateSubject } = M.emails;
  const unsaved = (state) => fill(M.emails.stateUnsaved, { state });

  const plain = render({});
  assert.equal(plain.length, 7);
  for (const row of plain) assert.deepEqual(chips(row), [stateStandard]);

  const html = ownEmailHtml("03");
  const held = render({
    values: {
      [box("02", "html")]: html,
      [box("03", "html")]: html,
      [box("04", "subject")]: "Now",
      [box("05", "html")]: "",
    },
    saved: { [box("03", "html")]: html, [box("05", "html")]: html },
  });
  assert.deepEqual(held.map(chips), [
    [stateStandard],
    [unsaved(stateOwn)],
    [stateOwn],
    [unsaved(stateSubject)],
    [unsaved(stateStandard)],
    [stateStandard],
    [stateStandard],
  ]);

  const problems = [[htmlField("03"), ["Problem one.", "Problem two."]]];
  const refused = render({ problems });
  assert.deepEqual(chips(refused[2]), [needsFixing, stateStandard]);
  assert.ok(refused[2].includes(">Problem one.</li>"));
  assert.ok(refused[2].includes(">Problem two.</li>"));
  assert.ok(!refused[2].includes(M.emails.foundBefore));
  const area = refused[2].match(/<textarea[^>]*>/)[0];
  assert.match(area, /aria-invalid="true"/);
  const describedBy = area.match(/aria-describedby="([^"]+)"/)[1].split(" ");
  for (const id of describedBy) {
    assert.ok(refused[2].includes(`id="${id}"`), id);
  }
  assert.equal(describedBy.length, 3, "the links line, the hint, the problems");
  refused.forEach((row, index) => {
    if (index !== 2) assert.deepEqual(chips(row), [stateStandard]);
  });
  assert.deepEqual(
    chips(render({ problems: [[subjectField("06"), ["Too long."]]] })[5]),
    [needsFixing, stateStandard],
    "a subject's problem marks its row too",
  );

  // Changed since the refusal: the list stays, but nothing is marked wrong.
  const edited = render({ earlier: problems });
  assert.deepEqual(chips(edited[2]), [stateStandard]);
  assert.ok(edited[2].includes(M.emails.foundBefore));
  assert.ok(edited[2].includes(">Problem one.</li>"));
  assert.ok(!edited[2].includes("aria-invalid"));
  assert.ok(!/text-destructive[^"]*"[^>]*>(?:<ul|<p>Found)/.test(edited[2]));

  // Advice: the code and the recording, in the email's own row.
  const withCode = render({
    code: "BF-Webinar",
    values: {
      [box("01", "html")]: ownEmailHtml("01"),
      [box("05", "html")]: ownEmailHtml("05"),
      [box("06", "html")]: ownEmailHtml("06", { words: "Use bf-webinar" }),
    },
  });
  const advice = [
    M.emails.noteRecording,
    fill(M.emails.noteCode, { code: "BF-Webinar" }),
  ];
  assert.deepEqual(
    withCode.map((row) => advice.map((words) => textOf(row).includes(words))),
    [
      [true, false],
      [false, false],
      [false, false],
      [false, false],
      [false, true],
      [false, false],
      [false, false],
    ],
  );
  assert.ok(withCode.every((row) => !row.includes("aria-invalid")));

  // A file still being read isn't saved, and its row says what is going on.
  const name = "{name} & <b>2</b>.html";
  const reading = render({ reading: { [box("02", "html")]: name } });
  const line = `role="status"[^>]*>([^<]*)</p>`;
  assert.deepEqual(
    reading.map((row) => row.match(new RegExp(line))[1]),
    ["", "Reading {name} &amp; &lt;b&gt;2&lt;/b&gt;.html…", "", "", "", "", ""],
  );
  assert.deepEqual(chips(reading[1]), [unsaved(stateStandard)]);
  assert.deepEqual(chips(reading[2]), [stateStandard]);
  // Its box waits for the file, so nothing typed there can push it aside.
  assert.deepEqual(
    reading.map((row) => /\sreadonly/i.test(row.match(/<textarea[^>]*>/)[0])),
    [false, true, false, false, false, false, false],
  );

  // Until the page's script has loaded, nothing typed or chosen would stay.
  for (const ready of [true, false]) {
    for (const row of render({ ready })) {
      const file = row.match(/<input[^>]*type="file"[^>]*>/)[0];
      assert.equal(/\sdisabled/.test(file), !ready);
      const area = row.match(/<textarea[^>]*>/)[0];
      assert.equal(/\sreadonly/i.test(area), !ready);
    }
  }
});

test("W4 what the form knows about its boxes: every box on it counts as unsaved until a save holds exactly that; problems leave a box once it changes; which answer still stands", async () => {
  const s = loader()("app/report/webinar/draft-state.ts");
  const form = (await seeded(FULL_ENV)).view.working.draftForm;
  const opened = s.initialValues(form);
  const boxes = Object.keys(opened);
  // 11 details, 11 page words, two lists of 6, 3 offer words, 7 × 2 emails.
  assert.equal(boxes.length, 11 + 11 + 12 + 3 + 14);
  assert.equal(opened["manager-time"], "08:00");
  assert.equal(opened["manager-words-page-get-1"], WORDS.page.get[0]);
  assert.equal(s.hasUnsaved(form, opened, { ...opened }), false);
  for (const id of boxes) {
    const typed = { ...opened, [id]: `${opened[id]}x` };
    assert.equal(s.hasUnsaved(form, opened, typed), true, id);
    assert.equal(s.hasUnsaved(form, typed, typed), false, id);
  }
  // Once Mailchimp is prepared the start time's box is gone from the form.
  const locked = {
    ...form,
    details: form.details.filter((field) => field.name !== "time"),
  };
  const moved = { ...opened, "manager-time": "09:00" };
  assert.equal(s.hasUnsaved(form, opened, moved), true);
  assert.equal(s.hasUnsaved(locked, opened, moved), false);
  assert.equal(s.hasUnsaved(form, opened, opened, ["manager-time"]), true);
  assert.equal(s.hasUnsaved(locked, opened, opened, ["manager-time"]), false);

  // A date without its time is not an empty box.
  assert.equal(s.isHalfTyped({ validity: { badInput: true } }), true);
  assert.equal(s.isHalfTyped({ validity: { badInput: false } }), false);
  assert.equal(s.isHalfTyped({}), false);

  // The boxes the focus goes to exist: one each, a list's first.
  for (const field of s.allFields(form)) {
    assert.ok(boxes.includes(s.firstBox(field)), field.name);
  }

  const refusal = {
    ok: false,
    tone: "error",
    message: M.save.invalid,
    problems: [
      { field: "words.page.headline", message: "Headline." },
      { field: "words.page.headline", message: "Headline." },
      { field: "words.page.get[2]", message: "Point 3." },
      { field: "words.page.getHeading", message: "Heading." },
      { field: htmlField("05"), message: "Email 5." },
      { field: "date", message: "Date." },
    ],
  };
  const placed = (typed) => {
    const found = s.placeProblems(form, refusal, opened, typed);
    return {
      marked: Object.fromEntries(found.marked),
      earlier: Object.fromEntries(found.earlier),
      unplaced: found.unplaced,
      stands: s.answerStands(refusal, true, found),
    };
  };
  const all = {
    "words.page.headline": ["Headline."],
    "words.page.get": ["Point 3."],
    "words.page.getHeading": ["Heading."],
    [htmlField("05")]: ["Email 5."],
  };
  assert.deepEqual(placed(opened), {
    marked: all,
    earlier: {},
    unplaced: ["Date."],
    stands: true,
  });
  // The right file chosen for email 05, and any point of the list changed.
  const { [htmlField("05")]: five, "words.page.get": points, ...left } = all;
  assert.deepEqual(
    placed({
      ...opened,
      "manager-emails-05-html": "<html>",
      "manager-words-page-get-6": "One more",
    }),
    {
      marked: left,
      earlier: { [htmlField("05")]: five, "words.page.get": points },
      unplaced: ["Date."],
      stands: true,
    },
  );

  const answer = (result, unsaved, typed = opened) =>
    s.answerStands(
      result,
      unsaved,
      s.placeProblems(form, result, opened, typed),
    );
  const saved = { ok: true, tone: "success", message: M.save.saved };
  assert.equal(answer(saved, false), true);
  assert.equal(answer(saved, true), false, "something changed since");
  const one = { ...refusal, problems: [refusal.problems[0]] };
  assert.equal(answer(one, true), true);
  assert.equal(
    answer(one, true, { ...opened, "manager-words-page-headline": "New" }),
    false,
    "nothing is marked any more",
  );
  // A refusal about no box (saved elsewhere, no connection) waits for the next.
  assert.equal(answer(refusedWith(M.save.stale), true), true);
});

test("W4 choosing a file: only a readable HTML file that fits fills the box, in the form it is stored; anything else says why and changes nothing", async () => {
  const { readChosenFile } = loader()("lib/webinar-campaign/own-email-help.ts");
  const e = M.emails;
  const choose = (name, ...parts) => readChosenFile(new File(parts, name));
  const refused = (text, values) => ({
    kind: "refused",
    message: fill(text, values),
  });
  const html = ownEmailHtml("02");
  for (const name of ["email 2.html", "EMAIL.HTM", "a.b.Html"]) {
    assert.deepEqual(await choose(name, html), { kind: "html", html }, name);
  }
  assert.deepEqual(
    await choose("a.html", `\ufeff\r\n${html.replace(/\n/g, "\r\n")}\r\n\r\n`),
    { kind: "html", html },
  );
  for (const name of [
    "Email 2.docx",
    "Email 2.html.zip",
    "logo.png",
    "notes.txt",
    "html",
    "",
  ]) {
    assert.deepEqual(
      await choose(name, html),
      refused(e.fileNotHtml, { name }),
      name,
    );
  }
  for (const empty of ["", "\ufeff", " \r\n\n\t "]) {
    assert.deepEqual(
      await choose("empty.html", empty),
      refused(e.fileEmpty, { name: "empty.html" }),
    );
  }
  assert.equal(
    (await choose("fits.html", "x".repeat(100_000))).kind,
    "html",
    "exactly the limit",
  );
  assert.deepEqual(
    await choose("big {max}.html", "é".repeat(50_001)),
    refused(e.fileTooBig, { name: "big {max}.html", count: "101", max: "100" }),
    "its bytes count; a name is never read as words to fill in",
  );
  // Far too big: refused without reading it.
  assert.deepEqual(
    await readChosenFile({
      name: "film.html",
      size: 5_000_001,
      text: () => assert.fail("never read"),
    }),
    refused(e.fileTooBig, { name: "film.html", count: "5001", max: "100" }),
  );
  assert.deepEqual(
    await readChosenFile({
      name: "gone.html",
      size: 10,
      text: async () => {
        throw new DOMException("x", "NotReadableError");
      },
    }),
    refused(e.fileFailed, { name: "gone.html" }),
  );
  // Saved in another text format: Windows-1252, then UTF-16.
  assert.deepEqual(
    await choose("latin.html", "<p>caf", new Uint8Array([0xe9]), "</p>"),
    refused(OWN_TEXT.broken, {}),
  );
  assert.deepEqual(
    await choose("utf16.html", new Uint8Array([0x3c, 0x00, 0x70, 0x00])),
    refused(OWN_TEXT.characters, {}),
  );
});

test("W4 advice beside the owner's own emails: email 01 without a word about the recording, 05 to 07 without the promo code; only what a reader sees counts; nothing for an empty box", () => {
  const { ownEmailNotes } = loader()("lib/webinar-campaign/own-email-help.ts");
  const recording = [M.emails.noteRecording];
  const noCode = [fill(M.emails.noteCode, { code: "BF-Webinar" })];
  for (const [id, words, code, expected] of [
    ["01", "See you there", "BF-Webinar", recording],
    ["01", "The session is RECORDED for the replay.", "", []],
    ["01", "<!-- record --><style>.record{}</style>See you", "", recording],
    ["01", '<title>Record</title><a class="record">x</a>', "", recording],
    ["02", "See you there", "BF-Webinar", []],
    ["05", "Yours for $9.99", "", []],
    ["05", "Yours for $9.99", "  ", []],
    ["05", "Yours for $9.99", "BF-Webinar", noCode],
    ["06", "Use bf-webinar at checkout", "BF-Webinar", []],
    ["06", "Use BF-<b>Webinar</b> at checkout", " BF-Webinar ", []],
    ["07", "<!-- BF-Webinar -->Last day", "BF-Webinar", noCode],
    [
      "07",
      '<a href="https://x.example/?c=BF-Webinar">x</a>',
      "BF-Webinar",
      noCode,
    ],
  ]) {
    assert.deepEqual(
      ownEmailNotes(id, words, code),
      expected,
      `${id} ${words}`,
    );
  }
  for (const id of OWN_IDS) {
    for (const empty of ["", " \n "])
      assert.deepEqual(ownEmailNotes(id, empty, "BF-Webinar"), []);
  }
  // Work stays in proportion to the size, whatever is pasted.
  const started = performance.now();
  for (const part of ["<!--", "<style", "<title ", "<", "<a <"]) {
    ownEmailNotes("01", part.repeat(Math.ceil(100_000 / part.length)), "x");
  }
  assert.ok(performance.now() - started < 2_000);
});

test("W4 publishing again: the answer names email 01 and its trigger tag when they changed; after Prepare also the emails whose old words Mailchimp still holds, the ones that went with the offer and the replay link that needs Schedule again, and it always ends with Check Mailchimp", async () => {
  const { w } = await seeded(FULL_ENV);
  const p = M.publish;
  let isPrepared = false;
  const publish = async (overrides = null) => {
    if (overrides !== null) {
      const { draftForm } = (await w.view()).working;
      const saved = await w.run(
        "saveDraftAction",
        formFields(draftForm, overrides),
      );
      assert.equal(saved.ok, true, JSON.stringify(saved));
    }
    const { working } = await w.view();
    const done = await w.run("publishAction", {
      event: DRAFT_ID,
      revision: String(working.draftForm.revision),
      confirm: "yes",
    });
    assert.equal(done.message, p.done, JSON.stringify(done));
    const lines = done.lines ?? [];
    const todo = isPrepared ? lines.slice(0, -1) : lines;
    // This answer can't know what an earlier one left undone: Mailchimp can.
    if (isPrepared) {
      assert.deepEqual(lines.at(-1), { tone: "info", text: p.checkMailchimp });
    } else {
      assert.equal("lines" in done, lines.length > 0);
    }
    return todo.map((line) => {
      assert.equal(line.tone, "warn");
      return line.text;
    });
  };
  const changed = (emails) => fill(p.emailsChanged, { emails });
  const newTag = (time) =>
    fill(p.emailOneTag, { tag: `${DRAFT_ID}-${time.replace(":", "")}` });

  // A first publish replaces nothing, whatever the draft holds.
  assert.deepEqual(await publish({ [subjectField("01")]: "You are in" }), []);
  // Before Prepare, Mailchimp holds email 01's flow alone.
  assert.deepEqual(await publish(), []);
  assert.deepEqual(await publish({ [subjectField("03")]: "Nearly" }), []);
  assert.deepEqual(await publish({ [subjectField("01")]: "" }), [
    p.emailOneChanged,
  ]);
  assert.deepEqual(await publish({ time: "09:00" }), [
    p.emailOneChanged,
    newTag("09:00"),
  ]);
  // An own email 01 stays as it is, but its flow still needs the new tag.
  const one = ownEmailHtml("01");
  assert.deepEqual(
    await publish({ [htmlField("01")]: one, [subjectField("01")]: "Hello" }),
    [p.emailOneChanged],
  );
  assert.deepEqual(await publish({ time: "10:15" }), [newTag("10:15")]);
  assert.deepEqual(
    await publish({
      time: "08:00",
      [htmlField("01")]: "",
      [subjectField("01")]: "",
    }),
    [p.emailOneChanged, newTag("08:00")],
  );

  const prepared = await w.run("prepareMailchimpAction", { event: DRAFT_ID });
  assert.equal(prepared.ok, true, JSON.stringify(prepared));
  isPrepared = true;
  const before = (await w.view()).working.mailchimp.publishedAt;

  // Published again as it is, or with words that are in no email.
  assert.deepEqual(await publish(), []);
  assert.notEqual(
    (await w.view()).working.mailchimp.publishedAt,
    before,
    "section 5 starts afresh after every publish",
  );
  assert.deepEqual(
    await publish({ "words.page.formHeading": "Another heading" }),
    [],
  );

  // One email's subject, another's HTML, a third one's time; email 01.
  assert.deepEqual(
    await publish({
      [subjectField("03")]: "Nearly there",
      [htmlField("02")]: ownEmailHtml("02"),
      email05At: "2099-01-08T10:00",
    }),
    [changed("02, 03 and 05")],
  );
  assert.deepEqual(await publish({ [htmlField("01")]: ownEmailHtml("01") }), [
    p.emailOneChanged,
  ]);

  // The offer taken away: 06 and 07 would still go out if they are scheduled.
  const [first, second, ...others] = await publish({
    offerEndsDate: "",
    offerEndsTime: "",
    offerCode: "",
  });
  assert.equal(first, changed("05"), "the standard 05 shows the offer");
  assert.equal(second, fill(p.emailsGone, { emails: "06 and 07" }));
  assert.deepEqual(others, []);

  // The replay link alone changes no email, but holds 05 (and 06 and 07).
  const replayUrl = "https://vimeo.com/76979871";
  assert.deepEqual(await publish({ replayUrl }), [
    fill(p.replayAdded, { emails: "05" }),
  ]);
  // Taken away again: 05, scheduled already, would promise a replay that the
  // page doesn't have.
  assert.deepEqual(await publish({ replayUrl: "" }), [
    fill(p.replayRemoved, { emails: "05" }),
  ]);
  assert.deepEqual(
    await publish({
      offerEndsDate: "2099-01-13",
      offerEndsTime: "20:00",
      replayUrl,
    }),
    [
      changed("05, 06 and 07"),
      fill(p.replayAdded, { emails: "05, 06 and 07" }),
    ],
  );
  // Another link is no such thing.
  assert.deepEqual(
    await publish({ replayUrl: "https://vimeo.com/76979872" }),
    [],
  );
  assert.deepEqual(await publish({ replayUrl: "" }), [
    fill(p.replayRemoved, { emails: "05, 06 and 07" }),
  ]);

  // Emails that can't be made are section 5's to explain, not this answer's;
  // what Mailchimp still holds of them can be seen there too.
  const store = fakeStore();
  store.seed(DRAFT, { prepared: true });
  const broken = withOwn({
    "03": { subject: "", html: ownEmailHtml("03").replace("*|UNSUB|*", SITE) },
  });
  assert.deepEqual(
    await storeLib.saveDraft(storeDeps(store), DRAFT_ID, broken, 1),
    { kind: "saved", revision: 2 },
  );
  const stored = managerWorld(FULL_ENV, { store });
  const answer = await stored.run("publishAction", {
    event: DRAFT_ID,
    revision: "2",
    confirm: "yes",
  });
  assert.equal(answer.ok, true, JSON.stringify(answer));
  assert.deepEqual(answer.lines, [{ tone: "info", text: p.checkMailchimp }]);
  assert.equal((await stored.view()).working.mailchimp.problems.length, 1);
  // Before Prepare, Mailchimp holds none of them.
  const early = fakeStore();
  early.seed(DRAFT);
  await storeLib.saveDraft(storeDeps(early), DRAFT_ID, broken, 1);
  const unprepared = await managerWorld(FULL_ENV, { store: early }).run(
    "publishAction",
    { event: DRAFT_ID, revision: "2", confirm: "yes" },
  );
  assert.equal(unprepared.ok, true, JSON.stringify(unprepared));
  assert.equal(unprepared.lines, undefined);
  // Email 01's flow needs its new tag whatever is wrong with the words.
  const moved = fakeStore();
  moved.seed(DRAFT);
  await storeLib.saveDraft(
    storeDeps(moved),
    DRAFT_ID,
    { ...broken, time: "09:00" },
    1,
  );
  const movedToo = await managerWorld(FULL_ENV, { store: moved }).run(
    "publishAction",
    { event: DRAFT_ID, revision: "2", confirm: "yes" },
  );
  assert.deepEqual(movedToo.lines, [{ tone: "warn", text: newTag("09:00") }]);

  // In the backup mode nothing here reaches visitors or Mailchimp.
  const classic = fakeStore();
  classic.seed(DRAFT, { prepared: true });
  const backup = managerWorld(
    { ...FULL_ENV, BF_WEBINAR_MANAGER: "" },
    { store: classic },
  );
  assert.deepEqual(
    await backup.run("publishAction", {
      event: DRAFT_ID,
      revision: "1",
      confirm: "yes",
    }),
    {
      ok: true,
      tone: "success",
      message: p.doneClassic,
      eventId: DRAFT_ID,
    },
  );
});

test("W4 publishing again close to an email's time: one that goes out within 15 minutes, or has gone, is never named for unscheduling; email 05 still is, since it goes after its time too", async () => {
  // The webinar is on Wednesday 7 January 2099 at 08:00 SAST: 03 goes at
  // 07:00, 04 at 08:00, and 05 on Thursday at 09:00.
  for (const [moment, emails] of [
    ["2099-01-07T04:44:59Z", "03, 04 and 05"],
    ["2099-01-07T04:45:00Z", "03, 04 and 05"],
    ["2099-01-07T04:45:01Z", "04 and 05"],
    ["2099-01-07T05:45:01Z", "05"],
    ["2099-01-08T06:59:00Z", "05"],
    ["2099-01-08T08:00:00Z", "05"],
  ]) {
    const store = fakeStore();
    store.seed(DRAFT, { prepared: true });
    const w = managerWorld(FULL_ENV, { store });
    w.tick(Date.parse(moment) - NOW.getTime());
    const { draftForm } = (await w.view()).working;
    const saved = await w.run(
      "saveDraftAction",
      formFields(draftForm, {
        [subjectField("03")]: "Three",
        [subjectField("04")]: "Four",
        [subjectField("05")]: "Five",
      }),
    );
    assert.equal(saved.ok, true, JSON.stringify(saved));
    const done = await w.run("publishAction", {
      event: DRAFT_ID,
      revision: String(saved.revision),
      confirm: "yes",
    });
    assert.deepEqual(
      done.lines,
      [
        { tone: "warn", text: fill(M.publish.emailsChanged, { emails }) },
        { tone: "info", text: M.publish.checkMailchimp },
      ],
      moment,
    );
  }
});

test("W4 publishing two emails at once, one with a new time that has passed: each gets its own line", async () => {
  // Sunday 11 January 2099, 14:47 SAST; 07 goes on Tuesday.
  const store = fakeStore();
  store.seed({ ...DRAFT, email06At: "2099-01-11T18:00" }, { prepared: true });
  const w = managerWorld(FULL_ENV, { store });
  w.tick(Date.parse("2099-01-11T12:47:00Z") - NOW.getTime());
  const { draftForm } = (await w.view()).working;
  const saved = await w.run(
    "saveDraftAction",
    formFields(draftForm, {
      email06At: "2099-01-11T14:30",
      [subjectField("07")]: "Seven",
    }),
  );
  assert.equal(saved.ok, true, JSON.stringify(saved));
  const done = await w.run("publishAction", {
    event: DRAFT_ID,
    revision: String(saved.revision),
    confirm: "yes",
  });
  assert.deepEqual(done.lines, [
    { tone: "warn", text: fill(M.publish.emailsChanged, { emails: "07" }) },
    { tone: "warn", text: fill(M.publish.emailsTooLate, { emails: "06" }) },
    { tone: "info", text: M.publish.checkMailchimp },
  ]);
});

test("W4 publishing a new time for an email: it is named while either its old or its new time is at least 15 minutes away; with a new time that can't be met any more, the owner is told to choose a later one before taking it back", async () => {
  // Sunday 11 January 2099, 14:47 SAST.
  const moment = Date.parse("2099-01-11T12:47:00Z");
  for (const [from, to, named] of [
    ["18:00", "15:00", M.publish.emailsChanged],
    ["15:00", "18:00", M.publish.emailsChanged],
    ["15:00", "15:15", M.publish.emailsChanged],
    // Taken back now, it would miss its new time: nobody would get it.
    ["18:00", "14:45", M.publish.emailsTooLate],
    ["15:15", "14:30", M.publish.emailsTooLate],
    ["15:00", "14:45", null],
    ["14:00", "14:30", null],
  ]) {
    const store = fakeStore();
    store.seed(
      { ...DRAFT, email06At: `2099-01-11T${from}` },
      { prepared: true },
    );
    const w = managerWorld(FULL_ENV, { store });
    w.tick(moment - NOW.getTime());
    const { draftForm } = (await w.view()).working;
    const saved = await w.run(
      "saveDraftAction",
      formFields(draftForm, { email06At: `2099-01-11T${to}` }),
    );
    assert.equal(saved.ok, true, JSON.stringify(saved));
    const done = await w.run("publishAction", {
      event: DRAFT_ID,
      revision: String(saved.revision),
      confirm: "yes",
    });
    assert.deepEqual(
      done.lines,
      [
        ...(named
          ? [{ tone: "warn", text: fill(named, { emails: "06" }) }]
          : []),
        { tone: "info", text: M.publish.checkMailchimp },
      ],
      `${from} to ${to}`,
    );
  }
});

test("W4 what the page says around a live webinar: its start time's hint warns once it is published, and email 01's steps start with keeping the flow there is", async () => {
  const hintOf = async (w) =>
    (await w.view()).working.draftForm.details.find(
      ({ name }) => name === "time",
    ).hint;
  const { w } = await seeded(FULL_ENV);
  assert.equal(await hintOf(w), M.details.timeHint);
  assert.equal(
    await hintOf(await published(FULL_ENV)),
    M.details.timeHintPublished,
  );
  assert.ok(M.details.timeHintPublished.startsWith(M.details.timeHint));

  const store = fakeStore();
  store.seed(DRAFT);
  const { html } = await renderManagerPage("app/report/webinar/page.tsx", {
    store,
    cookie: liveCookie(),
    event: DRAFT_ID,
  });
  PRIVATE.push(html);
  const text = textOf(html);
  const at = [M.journey.stepsHeading, M.journey.keepFlow, M.journey.stepCreate];
  const places = at.map((words) => text.indexOf(words));
  assert.ok(
    places.every((place) => place > 0),
    String(places),
  );
  assert.deepEqual(
    [...places].sort((a, b) => a - b),
    places,
  );
  assert.ok(text.includes(M.details.timeHintPublished));
});

test("W4 the manager's address always names the webinar it shows: without one, or with one that isn't listed, it goes to the newest; an empty manager stays where it is", async () => {
  const store = fakeStore();
  store.seed(DRAFT);
  store.seed(
    withDraft((d) => {
      d.date = "2099-02-03";
      d.offerEndsDate = d.offerEndsTime = d.offerCode = "";
    }),
    { publish: false },
  );
  const open = (event) =>
    renderManagerPage("app/report/webinar/page.tsx", {
      store,
      cookie: liveCookie(),
      event,
    });
  for (const event of [undefined, "webinar-2099-12-31", "x", ["a", "b"], ""]) {
    const { redirect } = await open(event);
    assert.equal(redirect, `/report/webinar?event=${NEXT_ID}`, String(event));
  }
  for (const event of [DRAFT_ID, NEXT_ID]) {
    const { redirect, html } = await open(event);
    assert.equal(redirect, null);
    assert.ok(textOf(html).includes(fill(M.page.working, { id: event })));
    PRIVATE.push(html);
  }
  const empty = await renderManagerPage("app/report/webinar/page.tsx", {
    store: fakeStore(),
    cookie: liveCookie(),
  });
  assert.equal(empty.redirect, null);
  assert.ok(textOf(empty.html).includes(M.start.heading));
});

test("W4 the preview: links in the frames open nothing, the email itself is left as it is, and the advice about the owner's own HTML stands with it", async () => {
  const store = fakeStore();
  const draft = withOwn({
    "01": { subject: "", html: ownEmailHtml("01") },
    "06": { subject: "", html: ownEmailHtml("06") },
  });
  draft.offerCode = "BF-Webinar";
  assert.equal(
    await storeLib.createEvent(storeDeps(store), DRAFT_ID, draft),
    "created",
  );
  const w = managerWorld(FULL_ENV, { store });
  const view = await w.manager.loadPreview(w.deps, {
    eventId: DRAFT_ID,
    siteUrl: SITE,
  });
  assert.equal(view.kind, "ready");
  const advice = {
    "01": [M.emails.noteRecording],
    "06": [fill(M.emails.noteCode, { code: "BF-Webinar" })],
  };
  for (const email of view.emails) {
    assert.deepEqual(email.notes, advice[email.id] ?? [], email.id);
    assert.equal(email.frame.split('<base target="_blank">').length, 2);
    assert.equal(email.frame.replace('<base target="_blank">', ""), email.html);
  }
  const { html } = await renderManagerPage(
    "app/report/webinar/preview/page.tsx",
    { store, cookie: liveCookie(), event: DRAFT_ID },
  );
  OUTPUTS.push(html);
  assert.ok(
    textOf(html).includes("Tags such as *|FNAME|* show as they are here:"),
  );
  assert.equal(
    html.split("&lt;base target=&quot;_blank&quot;&gt;").length - 1,
    7,
  );
  for (const [words] of Object.values(advice)) {
    assert.equal(textOf(html).split(words).length, 2, words);
  }
});

// ── §3f the copy mirror ─────────────────────────────────────────────────────

test("W3 §3f copy: webinar-manager.md mirrors manager-copy.ts one for one (two levels, strings only, keys of letters), both PROPOSED; the seat form's note is the preview's", () => {
  const md = readFileSync(
    new URL("docs/content/page-copy/webinar-manager.md", ROOT),
    "utf8",
  ).replace(/\r\n/g, "\n");
  assert.match(md, /^\*\*STATUS: PROPOSED\b/m);
  assert.match(
    sourceText("lib/webinar-campaign/manager-copy.ts"),
    /STATUS: PROPOSED/,
  );
  const blocks = new Map();
  const re = /^#{3,4} ([a-zA-Z_]+\.[a-zA-Z_]+)\n\n((?:(?:> |- ).*\n?)+)/gm;
  let m;
  while ((m = re.exec(md))) {
    assert.ok(!blocks.has(m[1]), `${m[1]} appears once`);
    const lines = m[2].trim().split("\n");
    blocks.set(
      m[1],
      lines[0].startsWith("- ")
        ? lines.map((l) => l.slice(2))
        : lines.map((l) => l.replace(/^> ?/, "")).join("\n"),
    );
  }
  const expected = new Map();
  for (const [group, strings] of Object.entries(MANAGER_COPY)) {
    assert.match(group, /^[a-zA-Z_]+$/, group);
    for (const [key, value] of Object.entries(strings)) {
      assert.match(key, /^[a-zA-Z_]+$/, `${group}.${key}: letters only`);
      assert.equal(typeof value, "string", `${group}.${key}`);
      expected.set(`${group}.${key}`, value);
    }
  }
  for (const [key, value] of expected) {
    assert.ok(blocks.has(key), `${key} is in the copy file`);
    assert.deepEqual(blocks.get(key), value, `${key} matches`);
  }
  for (const key of blocks.keys()) {
    assert.ok(expected.has(key), `${key} exists in the code`);
  }
  assert.equal(blocks.size, expected.size);
  assert.equal(SEAT_PREVIEW_NOTE, MANAGER_COPY.preview.formNote);
  assert.ok(md.includes(SEAT_PREVIEW_NOTE));
});

// ── Leak check (runs last) ──────────────────────────────────────────────────

test("W3 leak check: no report password, secret, store key, limiter token, Mailchimp key, person code, address or whole Zoom link in any answer, page or log line (the private manager views: no secret)", () => {
  // Enough material that the check means something.
  assert.ok(
    OUTPUTS.length > 300,
    `checked ${OUTPUTS.length} answers and pages`,
  );
  assert.ok(PRIVATE.length > 30, `checked ${PRIVATE.length} private views`);
  assert.ok(LOGS.length > 40, `checked ${LOGS.length} log lines`);
  const publicText = [...OUTPUTS, ...LOGS].join("\n");
  const privateText = PRIVATE.join("\n");
  const everything = `${publicText}\n${privateText}`;
  // Booleans only, so a failure never prints the corpus.
  [PASSWORD, SECRET, STORE_KEY, LIMITER_TOKEN, MAILCHIMP_KEY].forEach(
    (value, i) => {
      assert.ok(!everything.includes(value), `secret #${i} leaked`);
    },
  );
  assert.ok(!everything.includes("sb_secret_"), "no store key at all");
  assert.ok(!everything.includes("Bearer "), "no authorization header");
  for (const link of [ZOOM, CLASSIC_ZOOM, "https://zoom.us/j/111222333"]) {
    assert.ok(
      !everything.includes(link),
      "a whole Zoom link in an answer, a log or a private view",
    );
  }
  assert.ok(!everything.includes(ZOOM_PASS), "the Zoom passcode");
  assert.ok(!publicText.includes("ClassicPass"), "the classic passcode");
  assert.ok(
    !LOGS.join("\n").includes(ZOOM_NUMBER),
    "a meeting number in a log",
  );
  assert.ok(
    privateText.includes(DRAFT_ID),
    "the private views were read (never with the Zoom link)",
  );
  for (const address of SUBMITTED) {
    for (const id of [DRAFT_ID, NEXT_ID, CAMPAIGN.id, "webinar-2099-03-04"]) {
      assert.ok(
        !everything.includes(personCode(address, id)),
        "a person code leaked",
      );
    }
  }
  assert.ok(
    !/(^|[^0-9a-f])[0-9a-f]{64}(?![0-9a-f])/.test(everything),
    "nothing shaped like a person code",
  );
  const lower = everything.toLowerCase();
  for (const address of SUBMITTED) {
    assert.ok(!lower.includes(address.toLowerCase()), "an address leaked");
  }
  for (const line of LOGS) {
    assert.match(
      line,
      /^\[(manager|report|conversation|conversation\/join|conversation\/calendar|arrival)\] /,
      line,
    );
    assert.ok(
      !line.includes(reportCrypto.SESSION_COOKIE),
      "no cookie in a log line",
    );
  }
});
