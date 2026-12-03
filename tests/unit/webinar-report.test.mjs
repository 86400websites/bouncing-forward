import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { compileFunction } from "node:vm";
import ts from "typescript";

// W2 webinar report — unit tests for every contract of the W2 build:
// attribution, the tab logic and the arrival counter, the arrival endpoint,
// the report's settings, crypto and store, the SQL it calls, the sign-up
// hook and its W1 edits, and the report's view, copy, handlers and pages,
// plus the sprint's data oracle end to end.
//
// Like tests/unit/webinar-campaign.test.mjs, whose loader is copied here
// (not imported): the real TypeScript sources are transpiled and run with
// injected `process.env`, `fetch` and `console`. Every provider is a fake —
// Upstash, Mailchimp, and a model of the 003 SQL functions behind
// PostgREST — and the browser (window, document, navigator) is a fake set
// per test. No env files, no network, no new dependencies; Node 20
// compatible.
//
// The last test reads every response, page and log line the modules
// produced in this file and fails on the report password, a secret, the
// store key, the limiter token, a person code or a submitted address.

const require = createRequire(import.meta.url);
const SRC = new URL("../../src/", import.meta.url);
const ROOT = new URL("../../", import.meta.url);
const { renderToStaticMarkup } = require("react-dom/server");

// ── Loader (copied from tests/unit/webinar-campaign.test.mjs) ──────────────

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

/** Every response and page the modules produced here, for the leak check. */
const OUTPUTS = [];
/** Every line the modules logged here, for the leak check. */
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

/** A response as plain data; kept for the leak check. */
async function snap(response) {
  const out = {
    status: response.status,
    headers: [...response.headers],
    location: response.headers.get("location"),
    setCookie: response.headers.getSetCookie(),
    body: await response.text(),
  };
  OUTPUTS.push(JSON.stringify(out));
  return out;
}

function header(out, name) {
  const found = out.headers.find(([key]) => key === name);
  return found ? found[1] : null;
}

/** The answer without what may differ between two runs of the same request. */
const answerOf = (out) => ({
  status: out.status,
  headers: out.headers,
  body: out.body,
});

function without(object, ...names) {
  const copy = { ...object };
  for (const name of names) delete copy[name];
  return copy;
}

/** Browser-like globals for one test; returns the restore function. */
function setGlobals(globals) {
  const saved = [];
  for (const [key, value] of Object.entries(globals)) {
    saved.push([key, Object.getOwnPropertyDescriptor(globalThis, key)]);
    Object.defineProperty(globalThis, key, {
      value,
      configurable: true,
      writable: true,
      enumerable: true,
    });
  }
  return () => {
    for (const [key, descriptor] of saved.reverse()) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  };
}

function withGlobalsSync(globals, fn) {
  const restore = setGlobals(globals);
  try {
    return fn();
  } finally {
    restore();
  }
}

async function withGlobals(globals, fn) {
  const restore = setGlobals(globals);
  try {
    return await fn();
  } finally {
    restore();
  }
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

async function elapsedMs(run) {
  const started = performance.now();
  const result = await run();
  return [result, performance.now() - started];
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

// ── Fixtures ────────────────────────────────────────────────────────────────

const L0 = loader();
const { EVENT } = L0("lib/webinar-campaign/event.ts");
const { campaignFor, CAMPAIGN } = L0("lib/webinar-campaign/campaign.ts");
const config = L0("lib/webinar-campaign/config.ts");
const attribution = L0("lib/webinar-campaign/attribution.ts");
const settings = L0("lib/webinar-campaign/report-settings.ts");
const reportCrypto = L0("lib/webinar-campaign/report-crypto.ts");
const view = L0("lib/webinar-campaign/report-view.ts");
const { REPORT_COPY } = L0("lib/webinar-campaign/report-copy.ts");
const { SOURCE_KEYS } = attribution;

/** An approved event (tests never depend on the real event's approval). */
const EVENT_FX = {
  ...EVENT,
  approved: true,
  id: "webinar-2027-01-27",
  sessions: [{ id: "main", time: "1900" }],
  meetingMode: "join",
};
const DEF = campaignFor(EVENT_FX);
const CID = DEF.id;
const OTHER_CID = "webinar-2027-03-03";
const START = "2027-01-27T19:00:00+02:00";
const START_MS = Date.parse("2027-01-27T17:00:00Z");
const BEFORE = START_MS - 3_600_000;
const ZOOM = "https://us06web.zoom.us/j/1234567890?pwd=abc";
const SITE = "https://www.bouncing-forward.com";
const HOST = "www.bouncing-forward.com";
const at = (ms) => new Date(ms);

const PASSWORD = "correct horse battery staple";
const SECRET = "unit-secret-0123456789-abcdefghijklmnopqrstuvwxyz-ABCDEF";
const SECRET2 = "UNIT-secret-0123456789-abcdefghijklmnopqrstuvwxyz-ABCDEF";
const REF = "abcdefghijklmnopqrst"; // 20 × a-z0-9
const STORE_URL = `https://${REF}.supabase.co`;
const STORE_KEY = `sb_secret_${"k".repeat(30)}`;
const STORE = { origin: STORE_URL, key: STORE_KEY };
const LIMITER_URL = "https://test-db.upstash.io";
const LIMITER_TOKEN = "test-limiter-token-0123456789";
const MAILCHIMP_KEY = "unit-key-us6";
const NOW = new Date("2027-01-20T08:00:00.000Z");
const HOUR = 3_600_000;
const MAX_AGE_MS = 28_800_000;

const BASE_ENV = { BF_WEBINAR_STARTS_AT: START, BF_WEBINAR_ZOOM_URL: ZOOM };
const LIMITER_ENV = {
  UPSTASH_REDIS_REST_URL: LIMITER_URL,
  UPSTASH_REDIS_REST_TOKEN: LIMITER_TOKEN,
};
const MAILCHIMP_ENV = {
  MAILCHIMP_API_KEY: MAILCHIMP_KEY,
  MAILCHIMP_AUDIENCE_ID: "aud1",
};
/** Collection on: the switch, the HMAC secret and the store. */
const COLLECT_ENV = {
  BF_REPORT_COLLECT: "on",
  BF_REPORT_SECRET: SECRET,
  NEXT_PUBLIC_SUPABASE_URL: STORE_URL,
  SUPABASE_SECRET_KEY: STORE_KEY,
};
/** W1 sign-ups with collection off (no report setting at all). */
const W1_ENV = { ...BASE_ENV, ...LIMITER_ENV, ...MAILCHIMP_ENV };
const ON_ENV = { ...W1_ENV, ...COLLECT_ENV };
/** The report: password, secret, store, limiter and the site address. */
const REPORT_ENV = {
  BF_REPORT_PASSWORD: PASSWORD,
  BF_REPORT_SECRET: SECRET,
  NEXT_PUBLIC_SUPABASE_URL: STORE_URL,
  SUPABASE_SECRET_KEY: STORE_KEY,
  ...LIMITER_ENV,
  NEXT_PUBLIC_SITE_URL: SITE,
};

/** Every address submitted anywhere in this file, for the leak check. */
const EMAIL = "Ann@Example.com";
const SUBMITTED = [
  EMAIL,
  " ann@EXAMPLE.com ",
  "ann+news@example.com",
  "ann+bf-e2e-run7@example.com",
  "bob@example.com",
  "carol@example.org",
];

/** Instagram's in-app browser: a person, so it counts. */
const PERSON_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/470.0.0.40.97] Instagram 340.0.0.22.109";

/** Independent implementation of the spec's key derivation (§5). */
const derivedKey = (secret, purpose) =>
  createHmac("sha256", secret)
    .update(`bf-webinar-report:v1:${purpose}`)
    .digest();

function expectedPersonCode(email, campaignId = CID, secret = SECRET) {
  return createHmac("sha256", derivedKey(secret, "person"))
    .update(`${campaignId}\n${email.trim().toLowerCase()}`)
    .digest("hex");
}

const MARKER = "42.2.1.1";
const SUMMARY = {
  visits: { instagram: 1, linkedin: 1 },
  registrations: { instagram: 1 },
  people: 1,
  marker: MARKER,
};

const sessionToken = (when = NOW, password = PASSWORD, secret = SECRET) =>
  reportCrypto.issueSession(secret, password, when);
const cookieHeader = (token = sessionToken()) =>
  `${reportCrypto.SESSION_COOKIE}=${token}`;
/** The pages use the real clock, so their sessions are issued now. */
const liveCookie = () => cookieHeader(sessionToken(new Date()));

// ── Fake providers ──────────────────────────────────────────────────────────

/** Upstash REST fake: fixed windows with expiries, per-key counters (W1's). */
function fakeUpstash({ failWith } = {}) {
  const keys = new Map();
  const calls = [];
  const now = () => Date.now();
  const handle = async (url, init) => {
    const commands = JSON.parse(init.body);
    calls.push(commands);
    if (failWith) return failWith(commands);
    const results = commands.map(([op, key, ...args]) => {
      const entry = keys.get(key);
      const live =
        entry && (entry.expiresAt === null || entry.expiresAt > now());
      if (!live) keys.delete(key);
      if (op === "SET") {
        if (live) return { result: null };
        keys.set(key, { count: 0, expiresAt: now() + Number(args[2]) });
        return { result: "OK" };
      }
      if (op === "INCR") {
        const current = keys.get(key) ?? { count: 0, expiresAt: null };
        current.count += 1;
        keys.set(key, current);
        return { result: current.count };
      }
      if (op === "PTTL") {
        const current = keys.get(key);
        if (!current) return { result: -2 };
        return {
          result: current.expiresAt === null ? -1 : current.expiresAt - now(),
        };
      }
      if (op === "PEXPIRE") {
        const current = keys.get(key);
        if (!current) return { result: 0 };
        current.expiresAt = now() + Number(args[0]);
        return { result: 1 };
      }
      return { error: `unknown ${op}` };
    });
    return Response.json(results);
  };
  return { keys, calls, handle };
}

/**
 * W1's Upstash fake, except that every transaction touching a key that
 * matches `pattern` answers `failure(commands)` (a Response, or a throw for
 * a network error) and changes nothing. Proves that one limiter step fails
 * closed on its own while the steps before it work.
 */
function upstashFailingOn(
  pattern,
  failure = () => new Response("no", { status: 500 }),
) {
  const upstash = fakeUpstash();
  const failed = [];
  const handle = async (url, init) => {
    const commands = JSON.parse(init.body);
    if (commands.some(([, key]) => pattern.test(key))) {
      failed.push(commands);
      return failure(commands);
    }
    return upstash.handle(url, init);
  };
  return { ...upstash, failed, handle };
}

/** A window's count in the Upstash fake (0 when it was never opened). */
const windowCount = (upstash, key) => upstash.keys.get(key)?.count ?? 0;

function createHashFor(email) {
  return createHash("md5").update(email.trim().toLowerCase()).digest("hex");
}

/**
 * Mailchimp fake (W1's): members by hash with status, tags and merge
 * fields. `fail(method, path, n)` may return a Response to inject a failure
 * for the n-th matching call.
 */
function fakeMailchimp({ members = {}, fail } = {}) {
  const store = new Map(
    Object.entries(members).map(([hash, m]) => [
      hash,
      { tags: [], merge_fields: {}, ...m },
    ]),
  );
  const calls = [];
  const counts = new Map();
  const handle = async (url, init = {}) => {
    const method = init.method ?? "GET";
    const path = new URL(url).pathname.replace("/3.0/lists/aud1", "");
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ method, path, body });
    const key = `${method} ${path.replace(/[0-9a-f]{32}/, ":hash")}`;
    const n = (counts.get(key) ?? 0) + 1;
    counts.set(key, n);
    const injected = fail?.(method, path, n);
    if (injected) return injected;
    const hash = path.match(/\/members\/([0-9a-f]{32})/)?.[1];
    if (method === "GET") {
      const member = store.get(hash);
      if (!member)
        return Response.json({ title: "Resource Not Found" }, { status: 404 });
      return Response.json({
        status: member.status,
        tags: member.tags.map((name) => ({ id: 1, name })),
      });
    }
    if (method === "POST" && path === "/members") {
      const created = createHashFor(body.email_address);
      if (store.has(created))
        return Response.json(
          { title: "Member Exists", detail: "exists" },
          { status: 400 },
        );
      store.set(created, {
        status: body.status,
        tags: [...(body.tags ?? [])],
        merge_fields: body.merge_fields,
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
    if (method === "PATCH") {
      const member = store.get(hash);
      if (!member)
        return Response.json({ title: "Resource Not Found" }, { status: 404 });
      if (body.status) member.status = body.status;
      member.merge_fields = {
        ...member.merge_fields,
        ...(body.merge_fields ?? {}),
      };
      return Response.json({ status: member.status });
    }
    if (method === "POST" && path.endsWith("/tags")) {
      const member = store.get(hash);
      if (!member)
        return Response.json({ title: "Resource Not Found" }, { status: 404 });
      for (const tag of body.tags) {
        if (tag.status === "active" && !member.tags.includes(tag.name))
          member.tags.push(tag.name);
        if (tag.status === "inactive")
          member.tags = member.tags.filter((t) => t !== tag.name);
      }
      return new Response(null, { status: 204 });
    }
    return Response.json({ title: "Unexpected" }, { status: 500 });
  };
  return { store, calls, handle };
}

const SQL_CAMPAIGN = /^[a-z0-9][a-z0-9-]{0,99}$/;
const SQL_PERSON = /^[0-9a-f]{64}$/;
const SQL_MARKER = /^[0-9]{1,19}[.][0-9]{1,19}[.][0-9]{1,19}[.][0-9]{1,19}$/;
const RPC_PREFIX = "/rest/v1/rpc/";

/**
 * A model of supabase/sql/003_webinar_report.up.sql behind PostgREST: the
 * RPC functions with the tables' check constraints, one stamp sequence for
 * both tables, the first-source upsert (registered_at set once, with a
 * fresh stamp), the period marker, the summary aggregated into one JSON
 * object (so no row cap applies) and the marker-bound reset of one
 * campaign. Only the service-role key gets in. `fail(fn, body, n)` may
 * answer instead; `hang` never answers, even when aborted.
 */
function fakeReportDb({ key = STORE_KEY, fail, hang = false } = {}) {
  let sequence = 0;
  const visits = [];
  const people = new Map();
  const calls = [];
  const rowsOf = (campaign) => ({
    v: visits.filter((row) => row.campaign === campaign),
    p: [...people.values()].filter((row) => row.campaign === campaign),
  });
  const marker = (campaign) => {
    const { v, p } = rowsOf(campaign);
    let latest = 0;
    for (const row of v) latest = Math.max(latest, row.stamp);
    for (const row of p) latest = Math.max(latest, row.stamp);
    const registered = p.filter((row) => row.registered).length;
    return `${latest}.${v.length}.${p.length}.${registered}`;
  };
  const summary = (campaign) => {
    const { v, p } = rowsOf(campaign);
    const bySource = {};
    for (const row of v) bySource[row.source] = (bySource[row.source] ?? 0) + 1;
    const registrations = {};
    for (const row of p) {
      if (!row.registered) continue;
      registrations[row.firstSource] =
        (registrations[row.firstSource] ?? 0) + 1;
    }
    return {
      visits: bySource,
      registrations,
      people: p.length,
      marker: marker(campaign),
    };
  };
  const violation = () =>
    Response.json(
      { code: "23514", message: "new row violates check constraint" },
      { status: 400 },
    );
  const handle = async (url, init = {}) => {
    const path = new URL(String(url)).pathname;
    const fn = path.startsWith(RPC_PREFIX)
      ? path.slice(RPC_PREFIX.length)
      : null;
    const body =
      typeof init.body === "string" ? JSON.parse(init.body) : undefined;
    calls.push({ url: String(url), fn, body, init });
    if (hang) return new Promise(() => {});
    const injected = fail?.(fn, body, calls.length);
    if (injected) return injected;
    const headers = new Headers(init.headers);
    if (
      headers.get("apikey") !== key ||
      headers.get("authorization") !== `Bearer ${key}`
    ) {
      return Response.json({ message: "Invalid API key" }, { status: 401 });
    }
    if (init.method !== "POST" || fn === null) {
      return Response.json({ message: "not found" }, { status: 404 });
    }
    const campaign = body?.p_campaign;
    switch (fn) {
      case "webinar_report_add_visit":
        if (
          !SQL_CAMPAIGN.test(campaign) ||
          !SOURCE_KEYS.includes(body.p_source)
        ) {
          return violation();
        }
        visits.push({ stamp: ++sequence, campaign, source: body.p_source });
        return new Response(null, { status: 204 });
      case "webinar_report_add_signup": {
        if (
          !SQL_CAMPAIGN.test(campaign) ||
          !SQL_PERSON.test(body.p_person_code) ||
          !SOURCE_KEYS.includes(body.p_source)
        ) {
          return violation();
        }
        const id = `${campaign}|${body.p_person_code}`;
        const proposed = ++sequence; // nextval() runs even on a conflict
        const existing = people.get(id);
        const registered = body.p_registered === true;
        if (!existing) {
          people.set(id, {
            campaign,
            code: body.p_person_code,
            firstSource: body.p_source,
            registered,
            stamp: proposed,
          });
        } else if (!existing.registered && registered) {
          existing.registered = true;
          existing.stamp = ++sequence;
        }
        return new Response(null, { status: 204 });
      }
      case "webinar_report_summary":
        return Response.json(summary(campaign));
      case "webinar_report_reset": {
        if (
          typeof campaign !== "string" ||
          !SQL_CAMPAIGN.test(campaign) ||
          typeof body.p_marker !== "string" ||
          !SQL_MARKER.test(body.p_marker)
        ) {
          return Response.json(
            { code: "22023", message: "invalid parameter value" },
            { status: 400 },
          );
        }
        if (marker(campaign) !== body.p_marker) {
          return Response.json({ result: "stale" });
        }
        const before = { v: visits.length, p: people.size };
        for (let i = visits.length - 1; i >= 0; i--) {
          if (visits[i].campaign === campaign) visits.splice(i, 1);
        }
        for (const [id, row] of [...people]) {
          if (row.campaign === campaign) people.delete(id);
        }
        return Response.json({
          result: "reset",
          visits: before.v - visits.length,
          people: before.p - people.size,
        });
      }
      default:
        return Response.json(
          { code: "PGRST202", message: "Could not find the function" },
          { status: 404 },
        );
    }
  };
  /** A sign-up by another client of the same function (p_registered false). */
  const rpc = (fn, body) =>
    handle(`${STORE_URL}${RPC_PREFIX}${fn}`, {
      method: "POST",
      headers: { apikey: key, Authorization: `Bearer ${key}` },
      body: JSON.stringify(body),
    });
  return { calls, visits, people, handle, marker, summary, rpc };
}

/** A PostgREST stand-in with fixed answers per function. */
function storeAnswers({
  summary = SUMMARY,
  reset = { result: "reset", visits: 2, people: 1 },
  status = 200,
  throws = false,
} = {}) {
  const calls = [];
  const handle = async (url, init) => {
    const fn = new URL(String(url)).pathname.replace(RPC_PREFIX, "");
    const body = JSON.parse(init.body);
    calls.push({ url: String(url), fn, body, init });
    if (throws) throw new TypeError("fetch failed");
    if (status !== 200) return new Response("upstream body", { status });
    if (fn === "webinar_report_summary") return Response.json(summary);
    if (fn === "webinar_report_reset") return Response.json(reset);
    return new Response(null, { status: 204 });
  };
  return { calls, handle };
}

/** One fetch for every provider, by host; anything else is refused. */
function providers({
  upstash = fakeUpstash(),
  mailchimp = fakeMailchimp(),
  db = fakeReportDb(),
} = {}) {
  const order = [];
  const strangers = [];
  const fetch = (url, init) => {
    const host = new URL(String(url)).hostname;
    if (host.endsWith(".upstash.io")) {
      order.push("limiter");
      return upstash.handle(url, init);
    }
    if (host.endsWith(".supabase.co")) {
      order.push("store");
      return db.handle(url, init);
    }
    if (host.endsWith(".api.mailchimp.com")) {
      order.push("mailchimp");
      return mailchimp.handle(url, init);
    }
    strangers.push(String(url));
    return Promise.reject(new TypeError("unexpected host"));
  };
  return { upstash, mailchimp, db, fetch, order, strangers };
}

// ── §1 attribution.ts ───────────────────────────────────────────────────────

test("§1 eight source keys in display order; isSourceKey is exact", () => {
  assert.deepEqual(
    [...SOURCE_KEYS],
    [
      "linkedin",
      "instagram",
      "facebook",
      "whatsapp",
      "newsletter",
      "meta_ads",
      "linkedin_ads",
      "other",
    ],
  );
  for (const key of SOURCE_KEYS)
    assert.equal(attribution.isSourceKey(key), true);
  for (const value of [
    "LinkedIn",
    " linkedin",
    "",
    "meta",
    "ig",
    "fb",
    "__proto__",
    "toString",
    "constructor",
    null,
    undefined,
    1,
    {},
    [],
  ]) {
    assert.equal(attribution.isSourceKey(value), false, String(value));
  }
});

test("§1 the seven tracked links, exact and in order, each deriving its own row whatever the referrer", () => {
  assert.equal(attribution.CAMPAIGN_PATH, "/conversation");
  assert.deepEqual(
    attribution.TRACKED_LINKS.map((l) => [l.key, l.utmSource, l.utmMedium]),
    [
      ["linkedin", "linkedin", "social"],
      ["instagram", "instagram", "social"],
      ["facebook", "facebook", "social"],
      ["whatsapp", "whatsapp", "social"],
      ["newsletter", "newsletter", "email"],
      ["meta_ads", "meta", "paid"],
      ["linkedin_ads", "linkedin", "paid"],
    ],
  );
  assert.deepEqual(
    attribution.TRACKED_LINKS.map((l) => l.key),
    SOURCE_KEYS.filter((key) => key !== "other"),
  );
  const urls = attribution.TRACKED_LINKS.map((link) =>
    attribution.trackedLinkUrl(SITE, link),
  );
  assert.deepEqual(urls, [
    `${SITE}/conversation?utm_source=linkedin&utm_medium=social`,
    `${SITE}/conversation?utm_source=instagram&utm_medium=social`,
    `${SITE}/conversation?utm_source=facebook&utm_medium=social`,
    `${SITE}/conversation?utm_source=whatsapp&utm_medium=social`,
    `${SITE}/conversation?utm_source=newsletter&utm_medium=email`,
    `${SITE}/conversation?utm_source=meta&utm_medium=paid`,
    `${SITE}/conversation?utm_source=linkedin&utm_medium=paid`,
  ]);
  attribution.TRACKED_LINKS.forEach((link, i) => {
    const url = new URL(urls[i]);
    assert.equal(url.pathname, "/conversation");
    assert.equal(attribution.deriveSource(url.search, ""), link.key, urls[i]);
    for (const referrer of [
      "https://www.facebook.com/",
      "https://lnkd.in/x",
      "https://l.instagram.com/",
      "https://www.google.com/",
    ]) {
      assert.equal(attribution.deriveSource(url.search, referrer), link.key);
    }
  });
  for (const site of [
    `${SITE}/`,
    `  ${SITE}  `,
    `${SITE}/any/path?x=1#y`,
    "HTTPS://WWW.BOUNCING-FORWARD.COM",
  ]) {
    assert.equal(
      attribution.trackedLinkUrl(site, attribution.TRACKED_LINKS[0]),
      urls[0],
      site,
    );
  }
  assert.equal(
    attribution.trackedLinkUrl(
      "http://localhost:3000",
      attribution.TRACKED_LINKS[5],
    ),
    "http://localhost:3000/conversation?utm_source=meta&utm_medium=paid",
  );
});

test("§1 mixed case, every kind of whitespace and the fb/ig aliases", () => {
  const cases = [
    ["?utm_source=LinkedIn&utm_medium=Social", "linkedin"],
    ["?utm_source=%20Linked%20In%20&utm_medium=social", "linkedin"],
    ["?utm_source=Linked+In", "linkedin"],
    ["?utm_source=%09INSTAGRAM%0A", "instagram"],
    ["?utm_source=%C2%A0linkedin%E2%80%83", "linkedin"], // NBSP, em space
    ["?utm_source=IG", "instagram"],
    ["?utm_source=ig&utm_medium=social", "instagram"],
    ["?utm_source=Facebook", "facebook"],
    ["?utm_source=FB&utm_medium=social", "facebook"],
    ["?utm_source=WhatsApp&utm_medium=social", "whatsapp"],
    ["?utm_source=what+s+app", "whatsapp"],
    ["?utm_source=NewsLetter&utm_medium=EMAIL", "newsletter"],
    ["utm_source=ig", "instagram"], // no leading "?"
    ["?utm_source=fb&utm_source=linkedin", "facebook"], // the first counts
  ];
  for (const [search, expected] of cases) {
    assert.equal(attribution.deriveSource(search, ""), expected, search);
  }
});

test("§1 paid/organic split: LinkedIn ads, Meta ads, any other paid source is Other", () => {
  const cases = [
    ["?utm_source=linkedin&utm_medium=paid", "linkedin_ads"],
    ["?utm_source=LinkedIn&utm_medium=PAID", "linkedin_ads"],
    ["?utm_source=meta&utm_medium=paid", "meta_ads"],
    ["?utm_source=facebook&utm_medium=paid", "meta_ads"],
    ["?utm_source=fb&utm_medium=Paid", "meta_ads"],
    ["?utm_source=instagram&utm_medium=paid", "meta_ads"],
    ["?utm_source=IG&utm_medium=%20p%20aid%20", "meta_ads"],
    ["?utm_source=whatsapp&utm_medium=paid", "other"],
    ["?utm_source=newsletter&utm_medium=paid", "other"],
    ["?utm_source=tiktok&utm_medium=paid", "other"],
    ["?utm_medium=paid", "other"],
    ["?utm_source=&utm_medium=paid", "other"],
    ["?utm_source=__proto__&utm_medium=paid", "other"],
    // The same networks unpaid, and media that are not exactly "paid".
    ["?utm_source=linkedin&utm_medium=social", "linkedin"],
    ["?utm_source=facebook&utm_medium=social", "facebook"],
    ["?utm_source=instagram&utm_medium=social", "instagram"],
    ["?utm_source=meta&utm_medium=social", "other"],
    ["?utm_source=meta", "other"],
    ["?utm_source=linkedin&utm_medium=cpc", "linkedin"],
    ["?utm_source=linkedin&utm_medium=paid_social", "linkedin"],
  ];
  for (const [search, expected] of cases) {
    assert.equal(attribution.deriveSource(search, ""), expected, search);
  }
  // A paid medium without a source never falls back to the referrer.
  assert.equal(
    attribution.deriveSource("?utm_medium=paid", "https://www.linkedin.com/"),
    "other",
  );
});

test("§1 an unknown explicit source is Other and beats the referrer; other parameters are ignored; never throws", () => {
  for (const search of [
    "?utm_source=tiktok",
    "?utm_source=twitter&utm_medium=social",
    "?utm_source=constructor",
    "?utm_source=toString",
    "?utm_source=hasOwnProperty",
    "?utm_source=%E0%A4%A", // malformed escape
  ]) {
    assert.equal(
      attribution.deriveSource(search, "https://www.linkedin.com/"),
      "other",
      search,
    );
  }
  assert.equal(
    attribution.deriveSource("?utm_source=newsletter", "https://lnkd.in/x"),
    "newsletter",
  );
  // Parameter names are exact; every other parameter is ignored.
  assert.equal(attribution.deriveSource("?UTM_SOURCE=linkedin", ""), "other");
  assert.equal(
    attribution.deriveSource("?utm_source=linkedin&fbclid=abc&gclid=x", ""),
    "linkedin",
  );
  assert.equal(attribution.deriveSource(undefined, undefined), "other");
  assert.equal(attribution.deriveSource(null, 42), "other");
});

test("§1 only an absent source falls back to the referrer's whole domain (lnkd.in included)", () => {
  const social = [
    ["https://www.linkedin.com/feed/", "linkedin"],
    ["https://linkedin.com/", "linkedin"],
    ["https://lnkd.in/gAbCdEf", "linkedin"],
    ["https://www.lnkd.in/", "linkedin"],
    ["https://www.linkedin.com:8443/x", "linkedin"],
    ["https://l.instagram.com/?u=https%3A%2F%2Fx", "instagram"],
    ["https://instagram.com/", "instagram"],
    ["https://m.facebook.com/", "facebook"],
    [
      "https://l.facebook.com/l.php?u=https%3A%2F%2Fwww.linkedin.com",
      "facebook",
    ],
    ["http://facebook.com/", "facebook"],
    ["https://WWW.FACEBOOK.COM./path", "facebook"],
  ];
  for (const [referrer, expected] of social) {
    assert.equal(attribution.sourceFromReferrer(referrer), expected, referrer);
    for (const search of [
      "",
      "?",
      "?utm_source=",
      "?utm_source=%20%20&utm_medium=social",
      "?utm_medium=social",
      "?fbclid=abc&gclid=x&utm_campaign=y",
    ]) {
      assert.equal(
        attribution.deriveSource(search, referrer),
        expected,
        `${search} ${referrer}`,
      );
    }
  }
});

test("§1 lookalike hosts and non-http(s) referrers are Other", () => {
  for (const referrer of [
    "https://notfacebook.com/",
    "https://facebook.com.evil.io/",
    "https://facebook.com..evil.io/",
    "https://evil-linkedin.com/",
    "https://linkedin.com.example.org/",
    "https://xlnkd.in/",
    "https://lnkd.in.evil.io/",
    "https://instagram.co/",
    "https://instagram.com.evil.io/",
    "https://fb.com/",
    "https://facebook.com@evil.io/",
    "https://evil.io/?ref=facebook.com",
    "https://evil.io/#facebook.com",
    "https://www.google.com/search?q=linkedin.com",
    "https://www.bouncing-forward.com/",
    "android-app://com.linkedin.android/",
    "ftp://facebook.com/",
    "javascript:alert(1)",
    "//facebook.com/",
    "facebook.com",
    "not a url",
    "",
  ]) {
    assert.equal(attribution.sourceFromReferrer(referrer), null, referrer);
    assert.equal(attribution.deriveSource("", referrer), "other", referrer);
  }
  assert.equal(attribution.sourceFromReferrer(undefined), null);
  assert.equal(attribution.sourceFromReferrer(null), null);
});

test("§1 sourceFromCampaignParams is null only with no source and no paid medium", () => {
  const p = attribution.sourceFromCampaignParams;
  assert.equal(p(null, null), null);
  assert.equal(p("", "social"), null);
  assert.equal(p("  \t", null), null);
  assert.equal(p(null, "paid"), "other");
  assert.equal(p(" ", " PAID "), "other");
  assert.equal(p("LinkedIn", " Paid "), "linkedin_ads");
  assert.equal(p("x", null), "other");
  assert.equal(p("ig", "email"), "instagram");
});

/** The spec's robot list (§1), verbatim. */
const SPEC_ROBOT_MARKERS = [
  "googlebot",
  "bingbot",
  "applebot",
  "duckduckbot",
  "yandexbot",
  "baiduspider",
  "petalbot",
  "semrushbot",
  "ahrefsbot",
  "mj12bot",
  "dotbot",
  "linkedinbot",
  "twitterbot",
  "slackbot",
  "slack-imgproxy",
  "telegrambot",
  "discordbot",
  "redditbot",
  "pinterestbot",
  "facebookexternalhit",
  "facebookcatalog",
  "meta-externalagent",
  "meta-externalfetcher",
  "skypeuripreview",
  "embedly",
  "quora link preview",
  "vkshare",
  "bitlybot",
  "google-inspectiontool",
  "storebot-google",
  "adsbot-google",
  "mediapartners-google",
  "feedfetcher",
  "headlesschrome",
  "phantomjs",
  "lighthouse",
  "pagespeed",
  "gtmetrix",
  "pingdom",
  "uptimerobot",
  "statuscake",
  "vercel-screenshot",
  "vercelbot",
  "python-requests",
  "python-urllib",
  "curl/",
  "wget/",
  "go-http-client",
  "okhttp",
  "node-fetch",
  "undici",
  "axios",
  "postmanruntime",
  "scrapy",
  "crawler",
  "spider",
];

test("§1 isAutomatedAgent: every marker in the spec's list, in any case, and an empty agent", () => {
  for (const marker of SPEC_ROBOT_MARKERS) {
    for (const agent of [
      marker,
      `Mozilla/5.0 (compatible; ${marker.toUpperCase()} 1.0; +https://x.example)`,
      `Mozilla/5.0 (X11) ${marker.charAt(0).toUpperCase()}${marker.slice(1)}/2`,
    ]) {
      assert.equal(attribution.isAutomatedAgent(agent), true, agent);
    }
  }
  for (const empty of ["", "   ", null, undefined]) {
    assert.equal(attribution.isAutomatedAgent(empty), true, String(empty));
  }
  const robots = [
    "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
    "meta-externalagent/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler)",
    "LinkedInBot/1.0 (compatible; Mozilla/5.0; Apache-HttpClient +http://www.linkedin.com)",
    "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/126.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Mobile Safari/537.36 Chrome-Lighthouse",
    "curl/8.7.1",
    "Wget/1.21.4",
    "PostmanRuntime/7.39.0",
    "Some Generic Crawler/1.0",
  ];
  for (const agent of robots) {
    assert.equal(attribution.isAutomatedAgent(agent), true, agent);
  }
});

test("§1 isAutomatedAgent: in-app browsers, phones and WhatsApp count as people (no bare 'bot', no 'whatsapp')", () => {
  const people = {
    facebookIos:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/468.0.0.35.110;FBBV/612345678;FBDV/iPhone15,2;FBMD/iPhone;FBSN/iOS;FBSV/17.5;FBSS/3;FBID/phone;FBLC/en_GB;FBOP/5;FBRV/0]",
    facebookAndroid:
      "Mozilla/5.0 (Linux; Android 14; SM-S918B Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/125.0.6422.165 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/468.0.0.48.110;]",
    instagramIos:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 334.0.4.32.98 (iPhone15,2; iOS 17_5; en_GB; en-GB; scale=3.00; 1179x2556; 606347654; IABMV/1)",
    instagramAndroid:
      "Mozilla/5.0 (Linux; Android 13; Pixel 7 Build/TQ3A.230901.001; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/125.0.6422.165 Mobile Safari/537.36 Instagram 334.0.0.42.95 Android (33/13; 420dpi; 1080x2400; Google/google; Pixel 7; panther; panther; en_GB; 606346936)",
    linkedinIos:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [LinkedInApp]/9.29.4136",
    linkedinAndroid:
      "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A.240605.024; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/125.0.6422.165 Mobile Safari/537.36 [LinkedInApp]/4.1.960",
    iphoneSafari:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
    desktopChrome:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
    desktopFirefox:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 14.5; rv:127.0) Gecko/20100101 Firefox/127.0",
    samsungInternet:
      "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36",
    cubotPhone:
      "Mozilla/5.0 (Linux; Android 11; CUBOT KINGKONG 5 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.6099.230 Mobile Safari/537.36",
    whatsappAgent: "WhatsApp/2.24.12.78 A",
  };
  for (const [name, agent] of Object.entries(people)) {
    assert.equal(attribution.isAutomatedAgent(agent), false, name);
  }
});

test("§1 test addresses: +bf-e2e- in the local part, any case; ordinary plus aliases are people", () => {
  assert.equal(attribution.TEST_ADDRESS_MARKER, "+bf-e2e-");
  for (const email of [
    "owner+bf-e2e-seat1@example.com",
    "Owner+BF-E2E-Seat1@Example.com",
    "  owner+bf-e2e-x@example.com  ",
  ]) {
    assert.equal(attribution.isTestAddress(email), true, email);
  }
  for (const email of [
    "ann@example.com",
    "ann+news@example.com",
    "ann+bf-e2e@example.com", // no trailing hyphen
    "ann@bf-e2e-.example.com", // the domain does not count
    "ann@x.com+bf-e2e-",
    "",
  ]) {
    assert.equal(attribution.isTestAddress(email), false, email);
  }
  assert.equal(attribution.isTestAddress(null), false);
});

// ── §2 arrival-tab.ts ───────────────────────────────────────────────────────

const tabLib = L0("lib/webinar-campaign/arrival-tab.ts");
const TAB_KEYS = {
  tab: "bf-wbn:tab",
  src: `bf-wbn:${CID}:src`,
  counted: `bf-wbn:${CID}:counted`,
};
let idCounter = 0;

function browserTab({ session, name = "" } = {}) {
  return { session: new Map(session ?? []), name };
}

function ctxOf(tab) {
  return {
    store: {
      get: (k) => (tab.session.has(k) ? tab.session.get(k) : null),
      set: (k, v) => void tab.session.set(k, v),
      remove: (k) => void tab.session.delete(k),
    },
    readName: () => tab.name,
    writeName: (v) => {
      tab.name = v;
    },
    newId: () => `tok${++idCounter}`,
  };
}

/** One load of /conversation in a tab: resolve the key, then claim the visit. */
function loadTab(tab, { search = "", referrer = "" } = {}) {
  const ctx = ctxOf(tab);
  const source = tabLib.resolveTabSource(ctx, CID, search, referrer);
  const counted = tabLib.claimVisit(ctx, CID);
  return { source, counted };
}

/** A link opened in a new tab with a copy of sessionStorage (not window.name). */
const cloneFrom = (opener) => browserTab({ session: opener.session });

test("§2 one visit per tab: fresh tab, re-render, reload and back count once; first touch wins", () => {
  const tab = browserTab();
  assert.deepEqual(
    loadTab(tab, {
      search: "?utm_source=linkedin&utm_medium=social&fbclid=x",
      referrer: "https://www.linkedin.com/",
    }),
    { source: "linkedin", counted: true },
  );
  assert.equal(tab.session.get(TAB_KEYS.src), "linkedin");
  assert.equal(tab.session.get(TAB_KEYS.counted), "1");
  assert.equal(tab.name, `bf-wbn-tab:${tab.session.get(TAB_KEYS.tab)}`);
  assert.equal(tabLib.claimVisit(ctxOf(tab), CID), false, "re-render");
  assert.deepEqual(
    loadTab(tab, { search: "?utm_source=facebook&utm_medium=social" }),
    { source: "linkedin", counted: false },
    "reload: the first touch wins",
  );
  assert.deepEqual(
    loadTab(tab, { referrer: "http://localhost:3000/about" }),
    { source: "linkedin", counted: false },
    "back after another BF page",
  );
});

test("§2 a cloned new tab counts again and inherits the key, unless its own address has explicit parameters", () => {
  const opener = browserTab();
  loadTab(opener, { search: "?utm_source=linkedin&utm_medium=social" });
  const child = cloneFrom(opener);
  assert.deepEqual(
    loadTab(child, { referrer: "http://localhost:3000/conversation" }),
    { source: "linkedin", counted: true },
    "cloned child, direct",
  );
  assert.notEqual(
    child.session.get(TAB_KEYS.tab),
    opener.session.get(TAB_KEYS.tab),
  );
  assert.equal(child.name, `bf-wbn-tab:${child.session.get(TAB_KEYS.tab)}`);
  assert.deepEqual(loadTab(child), { source: "linkedin", counted: false });
  assert.deepEqual(loadTab(opener), { source: "linkedin", counted: false });
  const paid = cloneFrom(opener);
  assert.deepEqual(
    loadTab(paid, { search: "?utm_source=Meta&utm_medium=Paid" }),
    { source: "meta_ads", counted: true },
    "explicit parameters of THIS address win",
  );
  assert.equal(opener.session.get(TAB_KEYS.src), "linkedin", "opener kept");
  // The child first shows another BF page (no counter runs there).
  const via = cloneFrom(opener);
  assert.equal(via.name, "");
  assert.deepEqual(
    loadTab(via, { referrer: "http://localhost:3000/about" }),
    { source: "linkedin", counted: true },
    "cloned child via an intermediate BF page",
  );
  const grandchild = cloneFrom(child);
  assert.deepEqual(
    loadTab(grandchild, { referrer: "http://localhost:3000/blog" }),
    { source: "linkedin", counted: true },
  );
  // Only this campaign's cloned "counted" mark is dropped.
  const other = `bf-wbn:${OTHER_CID}:counted`;
  const mixed = browserTab({
    session: [...opener.session, [other, "1"]],
  });
  assert.equal(loadTab(mixed).counted, true);
  assert.equal(mixed.session.get(other), "1", "another campaign's mark stays");
});

test("§2 a fresh tab without parameters derives from the referrer; every tracked link gives its own row", () => {
  const cases = [
    [{ referrer: "https://l.facebook.com/l.php?u=x" }, "facebook"],
    [{ referrer: "https://notfacebook.com/" }, "other"],
    [{ referrer: "https://facebook.com.evil.io/" }, "other"],
    [{ referrer: "" }, "other"],
    [
      {
        search: "?utm_source=&utm_medium=social",
        referrer: "https://lnkd.in/x",
      },
      "linkedin",
    ],
    [
      { search: "?utm_medium=paid", referrer: "https://www.linkedin.com/" },
      "other",
    ],
    [{ referrer: "http://localhost:3000/conversation" }, "other"],
  ];
  for (const [input, expected] of cases) {
    assert.deepEqual(
      loadTab(browserTab(), input),
      { source: expected, counted: true },
      JSON.stringify(input),
    );
  }
  for (const link of attribution.TRACKED_LINKS) {
    const url = new URL(attribution.trackedLinkUrl(SITE, link));
    assert.equal(
      loadTab(browserTab(), { search: url.search }).source,
      link.key,
    );
  }
});

test("§2 documented limits and hygiene: duplicate tab once; cross-site return may count; tampered values; other campaigns; failing contexts", () => {
  const tab = browserTab();
  loadTab(tab, { search: "?utm_source=whatsapp&utm_medium=social" });
  const duplicate = browserTab({ session: tab.session, name: tab.name });
  assert.deepEqual(loadTab(duplicate), { source: "whatsapp", counted: false });
  tab.name = ""; // a cross-site navigation in the same tab cleared window.name
  assert.deepEqual(loadTab(tab), { source: "whatsapp", counted: true });
  const tampered = browserTab();
  loadTab(tampered, { search: "?utm_source=linkedin" });
  tampered.session.set(TAB_KEYS.src, "evil");
  assert.deepEqual(loadTab(tampered, { search: "?utm_source=fb" }), {
    source: "facebook",
    counted: false,
  });
  const ctx = ctxOf(tampered);
  assert.equal(tabLib.resolveTabSource(ctx, OTHER_CID, "", ""), "other");
  assert.equal(tabLib.claimVisit(ctx, OTHER_CID), true);
  assert.equal(tabLib.claimVisit(ctx, OTHER_CID), false);
  const boom = () => {
    throw new Error("x");
  };
  const broken = {
    store: { get: boom, set: boom, remove: boom },
    readName: boom,
    writeName: boom,
    newId: boom,
  };
  assert.equal(
    tabLib.resolveTabSource(broken, CID, "?utm_source=ig", ""),
    "instagram",
  );
  assert.equal(tabLib.claimVisit(broken, CID), false, "fails closed: no count");
  const writeless = ctxOf(browserTab());
  writeless.store.set = boom;
  assert.equal(
    tabLib.resolveTabSource(writeless, CID, "", "https://www.instagram.com/"),
    "instagram",
  );
});

function fakeWindow({
  session,
  name = "",
  search = "",
  blocked = false,
  methodsThrow = false,
  nameThrows = false,
  local = {},
  localThrows = false,
} = {}) {
  const data = new Map(session ?? []);
  const counters = { reads: 0, writes: 0 };
  let currentName = name;
  const storage = {
    getItem(k) {
      counters.reads++;
      if (methodsThrow) throw new DOMException("denied", "SecurityError");
      return data.has(k) ? data.get(k) : null;
    },
    setItem(k, v) {
      counters.writes++;
      if (methodsThrow) throw new DOMException("full", "QuotaExceededError");
      data.set(k, String(v));
    },
    removeItem(k) {
      if (methodsThrow) throw new DOMException("denied", "SecurityError");
      data.delete(k);
    },
  };
  const localData = new Map(Object.entries(local));
  return {
    data,
    counters,
    location: { search },
    get sessionStorage() {
      if (blocked) throw new DOMException("denied", "SecurityError");
      return storage;
    },
    get localStorage() {
      if (localThrows) throw new DOMException("denied", "SecurityError");
      return { getItem: (k) => (localData.has(k) ? localData.get(k) : null) };
    },
    get name() {
      if (nameThrows) throw new Error("no name");
      return currentName;
    },
    set name(v) {
      if (nameThrows) throw new Error("no name");
      currentName = String(v);
    },
  };
}

/** One page load: a fresh module (fresh memory), the same window. */
function pageLoad(win, { search = "", referrer = "" } = {}) {
  return withGlobalsSync({ window: win }, () => {
    const t = loader()("lib/webinar-campaign/arrival-tab.ts");
    const ctx = t.browserTabContext();
    const source = t.resolveTabSource(ctx, CID, search, referrer);
    const counted = t.claimVisit(ctx, CID);
    const again = t.claimVisit(t.browserTabContext(), CID);
    return { source, counted, again, stored: t.readTabSource(CID) };
  });
}

test("§2 the real browser context: sessionStorage and window.name; a reload is the same tab; a cloned child counts again", () => {
  const win = fakeWindow();
  assert.deepEqual(
    pageLoad(win, { search: "?utm_source=newsletter&utm_medium=email" }),
    { source: "newsletter", counted: true, again: false, stored: "newsletter" },
  );
  assert.match(win.name, /^bf-wbn-tab:[0-9a-f-]{36}$/);
  assert.equal(
    win.data.get(TAB_KEYS.tab),
    win.name.slice("bf-wbn-tab:".length),
  );
  assert.deepEqual(pageLoad(win), {
    source: "newsletter",
    counted: false,
    again: false,
    stored: "newsletter",
  });
  const child = fakeWindow({ session: win.data });
  assert.deepEqual(
    pageLoad(child, { referrer: "http://localhost:3000/about" }),
    { source: "newsletter", counted: true, again: false, stored: "newsletter" },
  );
  assert.equal(win.data.get(TAB_KEYS.src), "newsletter");
});

test("§2 blocked storage: memory for the page's life, a reload counts again (documented), nothing throws", () => {
  for (const options of [
    { blocked: true },
    { methodsThrow: true },
    { blocked: true, nameThrows: true },
    { methodsThrow: true, nameThrows: true },
  ]) {
    const win = fakeWindow(options);
    const label = JSON.stringify(options);
    assert.deepEqual(
      pageLoad(win, { search: "?utm_source=fb" }),
      { source: "facebook", counted: true, again: false, stored: "facebook" },
      label,
    );
    assert.deepEqual(
      pageLoad(win, { search: "?utm_source=ig" }),
      { source: "instagram", counted: true, again: false, stored: "instagram" },
      `${label}: a reload counts again`,
    );
  }
  const t = loader()("lib/webinar-campaign/arrival-tab.ts");
  assert.equal(t.readTabSource(CID), null, "no window at all (server render)");
  assert.equal(t.resolveTabSource(t.browserTabContext(), CID, "", ""), "other");
});

// ── §3 arrival-counter.tsx, the page mount and the seat form ────────────────

const PERSON_NAVIGATOR = { userAgent: PERSON_UA, webdriver: false };

function fakeDocument({ referrer = "", prerendering = false } = {}) {
  const listeners = [];
  const doc = {
    referrer,
    prerendering,
    listeners,
    addEventListener(type, fn, options) {
      listeners.push({ type, fn, options });
    },
  };
  doc.activate = () => {
    doc.prerendering = false;
    for (const l of listeners.splice(0)) {
      if (l.type === "prerenderingchange") l.fn();
    }
  };
  return doc;
}

/** A fresh counter module (fresh guard and memory) that records its fetches. */
function counterModule(calls, impl) {
  const spy = (url, init) => {
    calls.push({ url, init });
    return impl
      ? impl(url, init)
      : Promise.resolve(new Response(null, { status: 204 }));
  };
  return loader({
    fetch: spy,
    mocks: { react: { useEffect: (effect) => void effect() } },
  })("app/conversation/arrival-counter.tsx");
}

const EXPECTED_INIT = (source) => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ source }),
  keepalive: true,
  credentials: "same-origin",
  cache: "no-store",
});

test("§3 counter: one same-origin keepalive POST of the key only — once per page (StrictMode) and once per tab (reload)", () => {
  const win = fakeWindow({
    search: "?utm_source=linkedin&utm_medium=social&fbclid=abc",
  });
  const doc = fakeDocument({ referrer: "https://www.linkedin.com/feed/" });
  withGlobalsSync(
    { window: win, document: doc, navigator: PERSON_NAVIGATOR },
    () => {
      const calls = [];
      const mod = counterModule(calls);
      assert.deepEqual(Object.keys(mod), ["ArrivalCounter"], "one export");
      assert.equal(
        mod.ArrivalCounter({ campaignId: CID, collect: true }),
        null,
      );
      const touched = win.counters.reads + win.counters.writes;
      assert.equal(
        mod.ArrivalCounter({ campaignId: CID, collect: true }),
        null,
      );
      assert.equal(calls.length, 1, "StrictMode's second effect sends nothing");
      assert.equal(
        win.counters.reads + win.counters.writes,
        touched,
        "the once-guard: a second effect does no work at all",
      );
      assert.equal(calls[0].url, "/api/conversation/arrival");
      assert.deepEqual(calls[0].init, EXPECTED_INIT("linkedin"));
      assert.ok(
        !calls[0].init.body.includes("fbclid") &&
          !calls[0].init.body.includes("linkedin.com"),
        "never the address or the referrer",
      );
      const reloaded = [];
      counterModule(reloaded).ArrivalCounter({
        campaignId: CID,
        collect: true,
      });
      assert.equal(reloaded.length, 0, "a reload never counts again");
    },
  );
  const child = fakeWindow({ session: win.data });
  withGlobalsSync(
    { window: child, document: fakeDocument(), navigator: PERSON_NAVIGATOR },
    () => {
      const calls = [];
      counterModule(calls).ArrivalCounter({ campaignId: CID, collect: true });
      assert.equal(calls.length, 1, "a cloned child counts once more");
      assert.deepEqual(calls[0].init, EXPECTED_INIT("linkedin"));
    },
  );
});

test("§3 counter: collection off, WebDriver (unless opted in) and robots send nothing; the key is still stored for the form", () => {
  const run = (win, nav, collect = true) =>
    withGlobalsSync(
      { window: win, document: fakeDocument(), navigator: nav },
      () => {
        const calls = [];
        counterModule(calls).ArrivalCounter({ campaignId: CID, collect });
        return calls.length;
      },
    );
  const off = fakeWindow({ search: "?utm_source=ig" });
  assert.equal(run(off, PERSON_NAVIGATOR, false), 0);
  assert.equal(off.data.get(TAB_KEYS.src), "instagram", "stored for the form");
  assert.equal(off.data.has(TAB_KEYS.counted), false, "not marked while off");
  assert.equal(run(off, PERSON_NAVIGATOR, true), 1, "counts once on");
  const driver = { userAgent: PERSON_UA, webdriver: true };
  assert.equal(run(fakeWindow(), driver), 0, "WebDriver");
  assert.equal(
    run(fakeWindow({ local: { "bf-e2e-count-visits": "1" } }), driver),
    1,
    "the Preview e2e opt-in",
  );
  assert.equal(
    run(fakeWindow({ local: { "bf-e2e-count-visits": "true" } }), driver),
    0,
    "only exactly 1",
  );
  assert.equal(run(fakeWindow({ localThrows: true }), driver), 0);
  const optIn = { local: { "bf-e2e-count-visits": "1" } };
  for (const userAgent of [
    "Mozilla/5.0 (compatible; Googlebot/2.1)",
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/120.0 Safari/537.36",
    "",
  ]) {
    assert.equal(
      run(fakeWindow(optIn), { userAgent, webdriver: true }),
      0,
      userAgent,
    );
  }
  const throwingNavigator = {
    get userAgent() {
      throw new Error("x");
    },
  };
  assert.equal(run(fakeWindow(), throwingNavigator), 0, "unknown → no count");
});

test("§3 counter: a prerendered page counts only once activated; never activated → nothing", () => {
  const doc = fakeDocument({ prerendering: true });
  withGlobalsSync(
    { window: fakeWindow(), document: doc, navigator: PERSON_NAVIGATOR },
    () => {
      const calls = [];
      const mod = counterModule(calls);
      mod.ArrivalCounter({ campaignId: CID, collect: true });
      mod.ArrivalCounter({ campaignId: CID, collect: true });
      assert.equal(calls.length, 0);
      assert.equal(doc.listeners.length, 1, "one listener");
      assert.equal(doc.listeners[0].type, "prerenderingchange");
      assert.deepEqual(doc.listeners[0].options, { once: true });
      doc.activate();
      assert.equal(calls.length, 1);
      assert.deepEqual(calls[0].init, EXPECTED_INIT("other"));
    },
  );
  const never = fakeDocument({ prerendering: true });
  withGlobalsSync(
    { window: fakeWindow(), document: never, navigator: PERSON_NAVIGATOR },
    () => {
      const calls = [];
      counterModule(calls).ArrivalCounter({ campaignId: CID, collect: true });
      assert.equal(calls.length, 0);
    },
  );
});

test("§3 counter: a failing fetch, storage or browser API never throws into React", async () => {
  for (const impl of [
    () => {
      throw new TypeError("blocked");
    },
    () => Promise.reject(new TypeError("offline")),
  ]) {
    withGlobalsSync(
      {
        window: fakeWindow(),
        document: fakeDocument(),
        navigator: PERSON_NAVIGATOR,
      },
      () => {
        const calls = [];
        assert.equal(
          counterModule(calls, impl).ArrivalCounter({
            campaignId: CID,
            collect: true,
          }),
          null,
        );
        assert.equal(calls.length, 1);
      },
    );
  }
  withGlobalsSync(
    {
      window: fakeWindow({ blocked: true, nameThrows: true }),
      document: fakeDocument(),
      navigator: PERSON_NAVIGATOR,
    },
    () => {
      const calls = [];
      counterModule(calls).ArrivalCounter({ campaignId: CID, collect: true });
      assert.equal(
        calls.length,
        1,
        "blocked storage: counted once in this page",
      );
    },
  );
  const hostileDoc = {
    get referrer() {
      throw new Error("x");
    },
    get prerendering() {
      throw new Error("x");
    },
  };
  withGlobalsSync(
    { window: fakeWindow(), document: hostileDoc, navigator: PERSON_NAVIGATOR },
    () => {
      const calls = [];
      assert.equal(
        counterModule(calls).ArrivalCounter({ campaignId: CID, collect: true }),
        null,
      );
    },
  );
  const calls = [];
  assert.equal(
    counterModule(calls).ArrivalCounter({ campaignId: CID, collect: true }),
    null,
    "no window, document or navigator at all",
  );
  await new Promise((resolve) => setTimeout(resolve, 10));
});

const passThrough = ({ children }) => children ?? null;

/**
 * Renders /conversation with the real page, config, view and settings
 * (stubbing only the heavy client parts) and records every ArrivalCounter
 * it mounts, with its props. The page uses the real clock, so the event
 * lies far in the future (open) or in the past (closed).
 */
function renderConversationPage(env, { approved = true } = {}) {
  const mounts = [];
  const seen = [];
  const pageEvent = { ...EVENT_FX, approved, id: "webinar-2099-01-07" };
  const page = loader({
    env,
    mocks: {
      "./event": { EVENT: pageEvent },
      "./arrival-counter": {
        ArrivalCounter: (props) => {
          mounts.push(props);
          return null;
        },
      },
      "./seat-form": {
        SeatForm: () => {
          seen.push("form");
          return null;
        },
      },
      "./unavailable": {
        Unavailable: () => {
          seen.push("unavailable");
          return null;
        },
      },
      "@/components/motion/primitives": {
        FadeIn: passThrough,
        SlideUp: passThrough,
        Stagger: passThrough,
        StaggerItem: passThrough,
      },
      "@/components/site/begin-your-crossing": {
        SecondaryCta: () => null,
        PrimaryCta: () => null,
      },
      "next/navigation": {
        notFound: () => {
          throw Object.assign(new Error("NEXT_NOT_FOUND"), { notFound: true });
        },
      },
    },
  })("app/conversation/page.tsx");
  try {
    const html = renderToStaticMarkup(page.default());
    OUTPUTS.push(html);
    return { mounts, seen, html, notFound: false };
  } catch (error) {
    if (error && error.notFound)
      return { mounts, seen, html: "", notFound: true };
    throw error;
  }
}

test("§3 /conversation mounts the counter only while open, with the campaign id and only a yes/no about collection", () => {
  const open = { BF_WEBINAR_STARTS_AT: "2099-01-07T19:00:00+02:00" };
  const closed = { BF_WEBINAR_STARTS_AT: "2020-01-08T19:00:00+02:00" };
  const page = (extra, options) =>
    renderConversationPage(
      { BF_WEBINAR_ZOOM_URL: ZOOM, NEXT_PUBLIC_SITE_URL: SITE, ...extra },
      options,
    );
  const on = page({ ...open, ...COLLECT_ENV });
  assert.deepEqual(on.mounts, [
    { campaignId: "webinar-2099-01-07", collect: true },
  ]);
  assert.deepEqual(on.seen, ["form"]);
  assert.ok(!on.html.includes("zoom.us"), "no meeting address");
  assert.deepEqual(page(open).mounts, [
    { campaignId: "webinar-2099-01-07", collect: false },
  ]);
  assert.deepEqual(
    page({ ...open, ...COLLECT_ENV, BF_REPORT_SECRET: "weakpw-123" }).mounts,
    [{ campaignId: "webinar-2099-01-07", collect: false }],
    "misconfigured collection is not on",
  );
  const shut = page({ ...closed, ...COLLECT_ENV });
  assert.deepEqual(shut.mounts, [], "closed");
  assert.equal(shut.notFound, false);
  const unavailable = page({ ...open, ...COLLECT_ENV }, { approved: false });
  assert.deepEqual(unavailable.mounts, [], "unavailable");
  assert.deepEqual(unavailable.seen, ["unavailable"]);
  const dormant = page(COLLECT_ENV);
  assert.equal(dormant.notFound, true, "dormant → 404");
  assert.deepEqual(dormant.mounts, []);
});

test("§3 the open view's seat carries the campaign id (already public) and nothing secret", () => {
  const viewLib = L0("lib/webinar-campaign/view.ts");
  const cfg = config.readCampaignConfig(BASE_ENV, DEF);
  const open = viewLib.buildLandingView(cfg, {
    now: at(BEFORE),
    siteUrl: SITE,
    event: EVENT_FX,
  });
  assert.equal(open.kind, "open");
  assert.equal(open.seat.campaignId, CID);
  assert.ok(!JSON.stringify(open).includes("zoom.us"));
});

const SEAT_VIEW = {
  elementId: "save-your-seat",
  campaignId: CID,
  heading: "Save your seat",
  helper: "helper",
  submit: "Save my free seat",
  sessions: [
    {
      id: "main",
      label: "Wednesday 27 January 2027 · 19:00 SAST",
      date: "Wednesday 27 January 2027",
      open: true,
      joinPath: "/conversation/join",
      icsPath: "/conversation/calendar.ics",
      googleCalendarUrl: null,
      binding: `${CID}@2027-01-27T17:00:00.000Z`,
    },
  ],
  chooseSession: false,
  countries: ["Kenya"],
  meetingMode: "join",
};

const W1_FORM_BODY = {
  intent: "seat",
  email: "ann@example.com",
  first_name: "Ann",
  last_name: "",
  country: "",
  session: "main",
  // W3: the webinar the form shows (the session's binding).
  webinar: `${CID}@2027-01-27T17:00:00.000Z`,
  bf_trap: "",
};

/** Submits the real seat form (React mocked) and returns the bodies it posted. */
async function submitSeatForm(win) {
  const bodies = [];
  const postSignup = async (body) => {
    bodies.push(body);
    return { kind: "accepted", emailable: true };
  };
  await withGlobals({ window: win }, async () => {
    let n = 0;
    const react = {
      useState: (init) => {
        n += 1;
        const value = typeof init === "function" ? init() : init;
        const filled = {
          firstName: " Ann ",
          lastName: "",
          email: " ann@example.com ",
          country: "",
          sessionId: "main",
        };
        return [n === 1 ? filled : value, () => {}];
      },
      useRef: (value) => ({ current: value }),
      useEffect: () => {},
    };
    const parts = loader()("app/conversation/form-parts.tsx");
    const mod = loader({
      mocks: {
        react,
        "next/link": { __esModule: true, default: () => null },
        "./form-parts": { ...parts, postSignup, readHoneypot: () => "" },
      },
    })("app/conversation/seat-form.tsx");
    const tree = mod.SeatForm({ view: SEAT_VIEW });
    const formElement = tree.props.children;
    assert.equal(formElement.type, "form");
    await formElement.props.onSubmit({
      preventDefault() {},
      currentTarget: {},
    });
  });
  return bodies;
}

test("§3 seat form: sends the tab's stored key, and exactly W1's body (with W3's webinar) without one", async () => {
  assert.deepEqual(
    await submitSeatForm(fakeWindow({ session: [[TAB_KEYS.src, "linkedin"]] })),
    [{ ...W1_FORM_BODY, source: "linkedin" }],
  );
  assert.deepEqual(await submitSeatForm(fakeWindow()), [W1_FORM_BODY]);
  assert.deepEqual(
    await submitSeatForm(fakeWindow({ session: [[TAB_KEYS.src, "evil"]] })),
    [W1_FORM_BODY],
    "a tampered key is never sent",
  );
  assert.deepEqual(await submitSeatForm(fakeWindow({ blocked: true })), [
    W1_FORM_BODY,
  ]);
  assert.deepEqual(
    await submitSeatForm(
      fakeWindow({ session: [[`bf-wbn:${OTHER_CID}:src`, "instagram"]] }),
    ),
    [W1_FORM_BODY],
    "another campaign's key is not this one's",
  );
});

// ── §4 report-settings.ts ───────────────────────────────────────────────────

const GOOD_ENV = {
  BF_REPORT_PASSWORD: `  ${PASSWORD}  `,
  BF_REPORT_SECRET: ` ${SECRET}\n`,
  BF_REPORT_COLLECT: " On ",
  NEXT_PUBLIC_SUPABASE_URL: `${STORE_URL}/`,
  SUPABASE_SECRET_KEY: STORE_KEY,
};

test("§4 setting names; the store address is exactly a Supabase project origin (a local fake only off Vercel)", () => {
  assert.deepEqual(settings.REPORT_SETTINGS, {
    password: "BF_REPORT_PASSWORD",
    secret: "BF_REPORT_SECRET",
    collect: "BF_REPORT_COLLECT",
    storeUrl: "NEXT_PUBLIC_SUPABASE_URL",
    storeKey: "SUPABASE_SECRET_KEY",
  });
  for (const name of ["password", "secret", "collect", "storeKey"]) {
    assert.ok(
      !settings.REPORT_SETTINGS[name].startsWith("NEXT_PUBLIC_"),
      `${name} is never public`,
    );
  }
  assert.deepEqual(settings.readStoreSettings(GOOD_ENV), STORE);
  assert.deepEqual(
    settings.readStoreSettings({
      ...GOOD_ENV,
      NEXT_PUBLIC_SUPABASE_URL: ` ${STORE_URL} `,
    }),
    STORE,
  );
  for (const url of [
    "",
    "   ",
    `http://${REF}.supabase.co`,
    `https://${REF.toUpperCase()}.supabase.co`,
    `https://${REF.slice(1)}.supabase.co`,
    `https://${REF}x.supabase.co`,
    `https://${REF}.supabase.co//`,
    `https://${REF}.supabase.co/rest/v1`,
    `https://${REF}.supabase.co/?x=1`,
    `https://${REF}.supabase.co/#x`,
    `https://${REF}.supabase.co:443`,
    `https://${REF}.supabase.co:8443`,
    `https://user:pass@${REF}.supabase.co`,
    `https://${REF}.supabase.co.evil.io`,
    `https://${REF}.supabase.com`,
    `https://${REF}.supabase.in`,
    `https://x.${REF}.supabase.co`,
    `https://evil.io/${REF}.supabase.co`,
  ]) {
    assert.equal(
      settings.readStoreSettings({
        ...GOOD_ENV,
        NEXT_PUBLIC_SUPABASE_URL: url,
      }),
      null,
      url,
    );
  }
  assert.deepEqual(
    settings.readStoreSettings({
      ...GOOD_ENV,
      NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:8787/",
    }),
    { origin: "http://127.0.0.1:8787", key: STORE_KEY },
  );
  assert.deepEqual(
    settings.readStoreSettings({
      ...GOOD_ENV,
      NEXT_PUBLIC_SUPABASE_URL: " http://localhost:54321 ",
    }),
    { origin: "http://localhost:54321", key: STORE_KEY },
  );
  for (const vercelEnv of ["preview", "production", "development"]) {
    assert.equal(
      settings.readStoreSettings({
        ...GOOD_ENV,
        VERCEL_ENV: vercelEnv,
        NEXT_PUBLIC_SUPABASE_URL: "http://localhost:54321",
      }),
      null,
      vercelEnv,
    );
  }
  for (const url of [
    "http://localhost",
    "http://localhost:0",
    "http://localhost:099",
    "http://localhost:65536",
    "https://localhost:54321",
    "http://localhost.evil.io:54321",
    "http://[::1]:54321",
    "http://localhost:54321/rest",
  ]) {
    assert.equal(
      settings.readStoreSettings({
        ...GOOD_ENV,
        NEXT_PUBLIC_SUPABASE_URL: url,
      }),
      null,
      url,
    );
  }
  for (const key of [
    "",
    "k".repeat(19),
    `with space ${"k".repeat(20)}`,
    "k".repeat(2049),
    `${"k".repeat(25)}é`,
  ]) {
    assert.equal(
      settings.readStoreSettings({ ...GOOD_ENV, SUPABASE_SECRET_KEY: key }),
      null,
    );
  }
  assert.ok(
    settings.readStoreSettings({
      ...GOOD_ENV,
      SUPABASE_SECRET_KEY: "k".repeat(20),
    }),
  );
  assert.ok(
    settings.readStoreSettings({
      ...GOOD_ENV,
      SUPABASE_SECRET_KEY: "k".repeat(2048),
    }),
  );
  assert.equal(settings.isStoreSettings(STORE), true);
  for (const store of [
    { origin: `${STORE_URL}/`, key: STORE_KEY },
    { origin: "https://evil.io", key: STORE_KEY },
    { origin: STORE_URL, key: "short" },
    { origin: STORE_URL },
    null,
    "x",
  ]) {
    assert.equal(settings.isStoreSettings(store), false, JSON.stringify(store));
  }
});

test("§4 collection is on only with BF_REPORT_COLLECT=on and a usable secret and store", () => {
  for (const value of [
    undefined,
    "",
    "off",
    "yes",
    "true",
    "1",
    "enabled",
    "o n",
  ]) {
    assert.deepEqual(
      settings.readCollectionState({ ...GOOD_ENV, BF_REPORT_COLLECT: value }),
      { kind: "off" },
      String(value),
    );
  }
  for (const value of ["on", "ON", " On\n"]) {
    const state = settings.readCollectionState({
      ...GOOD_ENV,
      BF_REPORT_COLLECT: value,
    });
    assert.equal(state.kind, "on");
    assert.equal(state.secret, SECRET, "trimmed");
    assert.deepEqual(state.store, STORE);
  }
  assert.equal(
    settings.readCollectionState(without(GOOD_ENV, "BF_REPORT_PASSWORD")).kind,
    "on",
    "collection never needs the report password",
  );
  const weak = settings.readCollectionState({
    ...GOOD_ENV,
    BF_REPORT_SECRET: "too-short-secret",
  });
  assert.equal(weak.kind, "misconfigured");
  assert.deepEqual(
    weak.problems.map((p) => p.split(":")[0]),
    ["BF_REPORT_SECRET"],
  );
  assert.ok(!weak.problems.join(" ").includes("too-short-secret"));
  const noStore = settings.readCollectionState({
    BF_REPORT_COLLECT: "on",
    BF_REPORT_SECRET: SECRET,
  });
  assert.equal(noStore.kind, "misconfigured");
  assert.deepEqual(
    noStore.problems.map((p) => p.split(":")[0]),
    ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SECRET_KEY"],
  );
});

test("§4 the report needs password, secret and store; problems name settings and rules, never values", () => {
  const ready = settings.readReportAccess(GOOD_ENV);
  assert.equal(ready.kind, "ready");
  assert.equal(ready.password, PASSWORD, "trimmed");
  assert.equal(ready.secret, SECRET);
  assert.deepEqual(ready.store, STORE);
  assert.equal(
    settings.readReportAccess(without(GOOD_ENV, "BF_REPORT_COLLECT")).kind,
    "ready",
    "the report does not need collection",
  );
  const passwords = [
    ["x".repeat(11), false],
    ["x".repeat(12), true],
    ["x".repeat(256), true],
    ["x".repeat(257), false],
    [`  ${"x".repeat(11)}  `, false],
    ["has\ttab inside!", false],
    ["has\u0085 next line", false],
    ["has\u007f delete key", false],
    ["lone \uD800 surrogate", false],
    ["paired 😀 emoji ok", true],
    ["ünïcödé passwörd", true],
  ];
  for (const [password, ok] of passwords) {
    assert.equal(
      settings.readReportAccess({ ...GOOD_ENV, BF_REPORT_PASSWORD: password })
        .kind,
      ok ? "ready" : "off",
      JSON.stringify(password),
    );
  }
  for (const [secret, ok] of [
    ["x".repeat(39), false],
    ["x".repeat(40), true],
    ["x".repeat(1024), true],
    ["x".repeat(1025), false],
    [`${"x".repeat(20)} ${"x".repeat(20)}`, false],
    ["é".repeat(40), false],
  ]) {
    assert.equal(
      settings.readReportAccess({ ...GOOD_ENV, BF_REPORT_SECRET: secret }).kind,
      ok ? "ready" : "off",
    );
  }
  const off = settings.readReportAccess({});
  assert.equal(off.kind, "off");
  assert.deepEqual(
    off.problems.map((p) => p.split(":")[0]),
    [
      "BF_REPORT_PASSWORD",
      "BF_REPORT_SECRET",
      "NEXT_PUBLIC_SUPABASE_URL",
      "SUPABASE_SECRET_KEY",
    ],
  );
  const leaky = {
    BF_REPORT_PASSWORD: "leak-pw-1",
    BF_REPORT_SECRET: "leak-secret-2",
    NEXT_PUBLIC_SUPABASE_URL: "https://leak-url-3.example",
    SUPABASE_SECRET_KEY: "leak4",
    BF_REPORT_COLLECT: "on",
  };
  const text = [
    ...settings.readReportAccess(leaky).problems,
    ...settings.readCollectionState(leaky).problems,
  ].join(" ");
  for (const value of Object.values(leaky).filter((v) => v !== "on")) {
    assert.ok(!text.includes(value), "a problem never repeats a value");
  }
});

// ── §5 report-crypto.ts ─────────────────────────────────────────────────────

test("§5 personCode: deterministic, normalised, per campaign and per secret, domain-separated", () => {
  const code = reportCrypto.personCode(SECRET, CID, "Ann@Example.com");
  assert.match(code, /^[0-9a-f]{64}$/);
  assert.equal(code, expectedPersonCode("ann@example.com"));
  assert.equal(
    reportCrypto.personCode(SECRET, CID, "  ann@example.COM \n"),
    code,
  );
  assert.notEqual(reportCrypto.personCode(SECRET, OTHER_CID, EMAIL), code);
  assert.notEqual(reportCrypto.personCode(SECRET2, CID, EMAIL), code);
  assert.notEqual(
    reportCrypto.personCode(SECRET, CID, "ann+news@example.com"),
    code,
  );
  const message = `${CID}\nann@example.com`;
  assert.notEqual(
    code,
    createHmac("sha256", SECRET).update(message).digest("hex"),
    "never keyed with the root secret",
  );
  for (const purpose of ["session", "password-binding", "password-check"]) {
    assert.notEqual(
      code,
      createHmac("sha256", derivedKey(SECRET, purpose))
        .update(message)
        .digest("hex"),
      purpose,
    );
  }
  for (const secret of ["", "short", ` ${SECRET}`, "x".repeat(1025)]) {
    assert.throws(() => reportCrypto.personCode(secret, CID, "a@b.co"));
  }
});

test("§5 checkPassword: trimmed like the setting, constant-time digests, fails closed", () => {
  const check = reportCrypto.checkPassword;
  assert.equal(check(SECRET, PASSWORD, PASSWORD), true);
  assert.equal(check(SECRET, PASSWORD, `  ${PASSWORD}\n`), true);
  assert.equal(check(SECRET2, PASSWORD, PASSWORD), true);
  for (const wrong of [
    "",
    " ",
    "correct horse battery",
    PASSWORD.toUpperCase(),
    `${PASSWORD}x`,
    PASSWORD.slice(1),
    "x".repeat(300),
    `${PASSWORD}\u0000`,
  ]) {
    assert.equal(check(SECRET, PASSWORD, wrong), false, JSON.stringify(wrong));
  }
  assert.equal(check(SECRET, "", ""), false, "an empty setting never matches");
  assert.equal(check(SECRET, "   ", "   "), false);
  assert.equal(check(SECRET, "short", "short"), false);
  assert.equal(check("short", PASSWORD, PASSWORD), false);
  const replacement = `${PASSWORD}�`;
  assert.equal(check(SECRET, replacement, replacement), true);
  assert.equal(
    check(SECRET, replacement, `${PASSWORD}\uD800`),
    false,
    "a lone surrogate never matches U+FFFD",
  );
  for (const odd of [null, undefined, 42, {}, []]) {
    assert.equal(check(SECRET, PASSWORD, odd), false);
  }
  const code = codeOnly("lib/webinar-campaign/report-crypto.ts");
  assert.match(code, /timingSafeEqual\(/, "compared in constant time");
});

test("§5 sessions: format, the spec's MAC, the 8-hour window and the 60 s skew", () => {
  assert.equal(reportCrypto.SESSION_COOKIE, "bf_report_session");
  assert.equal(reportCrypto.SESSION_MAX_AGE_SECONDS, 28_800);
  const token = reportCrypto.issueSession(SECRET, PASSWORD, NOW);
  assert.match(token, /^v1\.[1-9]\d*\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}$/);
  const [, exp, nonce, mac] = token.split(".");
  assert.equal(Number(exp), NOW.getTime() + MAX_AGE_MS);
  const binding = createHmac("sha256", derivedKey(SECRET, "password-binding"))
    .update(PASSWORD)
    .digest("hex");
  assert.equal(
    mac,
    createHmac("sha256", derivedKey(SECRET, "session"))
      .update(`v1.${exp}.${nonce}.${binding}`)
      .digest("base64url"),
  );
  const later = (ms) => new Date(NOW.getTime() + ms);
  const verify = (t, when) =>
    reportCrypto.verifySession(SECRET, PASSWORD, t, when);
  assert.equal(verify(token, NOW), true);
  assert.equal(verify(token, later(MAX_AGE_MS - 1)), true);
  assert.equal(verify(token, later(MAX_AGE_MS)), false, "expired at 8 h");
  assert.equal(verify(token, later(9 * HOUR)), false);
  const skewed = (ms) => reportCrypto.issueSession(SECRET, PASSWORD, later(ms));
  assert.equal(verify(skewed(59_000), NOW), true, "59 s ahead is tolerated");
  assert.equal(verify(skewed(61_000), NOW), false, "61 s ahead is not");
  const fixed = reportCrypto.issueSession(
    SECRET,
    PASSWORD,
    NOW,
    "AAAAAAAAAAAAAAAAAAAAAA",
  );
  assert.equal(
    fixed,
    reportCrypto.issueSession(SECRET, PASSWORD, NOW, "AAAAAAAAAAAAAAAAAAAAAA"),
  );
  assert.equal(verify(fixed, NOW), true);
  assert.notEqual(
    reportCrypto.issueSession(SECRET, PASSWORD, NOW),
    reportCrypto.issueSession(SECRET, PASSWORD, NOW),
    "random nonces",
  );
  for (const bad of [
    "short",
    `${"A".repeat(21)}=`,
    "A".repeat(23),
    `${"A".repeat(21)}.`,
  ]) {
    assert.throws(
      () => reportCrypto.issueSession(SECRET, PASSWORD, NOW, bad),
      bad,
    );
  }
  assert.throws(() => reportCrypto.issueSession("short", PASSWORD, NOW));
  assert.throws(() => reportCrypto.issueSession(SECRET, "too short", NOW));
  assert.throws(() => reportCrypto.issueSession(SECRET, ` ${PASSWORD}`, NOW));
  assert.throws(() =>
    reportCrypto.issueSession(SECRET, PASSWORD, new Date(Number.NaN)),
  );
});

test("§5 sessions: tampering, re-encoding and rotation are refused; verifySession never throws", () => {
  const token = reportCrypto.issueSession(SECRET, PASSWORD, NOW);
  const [, exp, nonce, mac] = token.split(".");
  const flip = (s, i) =>
    s.slice(0, i) + (s[i] === "A" ? "B" : "A") + s.slice(i + 1);
  const ALPHABET =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  // The same bytes after decoding, different text: refused all the same.
  const reencoded = mac.slice(0, 42) + ALPHABET[ALPHABET.indexOf(mac[42]) ^ 1];
  assert.deepEqual(
    Buffer.from(reencoded, "base64url"),
    Buffer.from(mac, "base64url"),
  );
  for (const bad of [
    `v1.${exp}.${nonce}.${reencoded}`,
    flip(token, token.length - 20),
    token.replace(/^v1\./, "v2."),
    `v1.${Number(exp) + 1}.${nonce}.${mac}`,
    `v1.${Number(exp) - 1000}.${nonce}.${mac}`,
    `v1.${exp}.${flip(nonce, 0)}.${mac}`,
    `v1.0${exp}.${nonce}.${mac}`,
    `${token}.`,
    `${token}=`,
    ` ${token}`,
    token.toUpperCase(),
    token.replace(/\./g, ":"),
    "",
    "v1",
    "v1...",
    "x".repeat(10_000),
    null,
    undefined,
    123,
    {},
  ]) {
    assert.equal(
      reportCrypto.verifySession(SECRET, PASSWORD, bad, NOW),
      false,
      String(bad).slice(0, 40),
    );
  }
  assert.equal(
    reportCrypto.verifySession(SECRET2, PASSWORD, token, NOW),
    false,
    "a new secret ends every session",
  );
  assert.equal(
    reportCrypto.verifySession(SECRET, `${PASSWORD}!`, token, NOW),
    false,
    "a new password ends every session",
  );
  assert.equal(
    reportCrypto.verifySession(SECRET, PASSWORD, token, new Date(Number.NaN)),
    false,
  );
  assert.equal(
    reportCrypto.verifySession(SECRET, PASSWORD, token, null),
    false,
  );
  assert.equal(reportCrypto.verifySession(null, PASSWORD, token, NOW), false);
  assert.equal(reportCrypto.verifySession(SECRET, null, token, NOW), false);
  assert.equal(reportCrypto.verifySession("", "", token, NOW), false);
});

test("§5 cookies: exact attributes, scoped to /report, nothing injectable", () => {
  const token = reportCrypto.issueSession(SECRET, PASSWORD, NOW);
  assert.equal(
    reportCrypto.sessionCookie(token),
    `bf_report_session=${token}; Path=/report; Max-Age=28800; HttpOnly; Secure; SameSite=Lax`,
  );
  assert.equal(
    reportCrypto.clearedSessionCookie(),
    "bf_report_session=; Path=/report; Max-Age=0; HttpOnly; Secure; SameSite=Lax",
  );
  for (const bad of [
    "x; Path=/",
    `${token}\r\nSet-Cookie: a=b`,
    `${token}; Domain=evil.io`,
    "",
    "v1.1.2.3",
  ]) {
    assert.throws(() => reportCrypto.sessionCookie(bad));
  }
});

// ── §6 report-store.ts ──────────────────────────────────────────────────────

const storeModule = (con, globalFetch) =>
  loader({ console: con, fetch: globalFetch })(
    "lib/webinar-campaign/report-store.ts",
  );

/** A fetch answering every call with respond(url, init, n). */
function scripted(respond) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    return respond(url, init, calls.length);
  };
  return { calls, fetch };
}

const CODE = expectedPersonCode("ann@example.com");
const STORE_LOG_LINE =
  /^\[report\] (add visit|add sign-up|read counts|reset) failed: [A-Za-z0-9 ]+$/;

test("§6 request shape: URL, POST, the two key headers, JSON, redirect error, no-store, an abort signal; never the global fetch", async () => {
  let globalTouched = false;
  const R = storeModule(undefined, () => {
    globalTouched = true;
    throw new Error("the global fetch must never be used");
  });
  assert.match(String(R.MARKER_PATTERN), /\\d\{1,19\}/);
  const fake = scripted((url) => {
    if (url.endsWith("/webinar_report_summary")) return Response.json(SUMMARY);
    if (url.endsWith("/webinar_report_reset"))
      return Response.json({ result: "stale" });
    return new Response(null, { status: 204 });
  });
  const deps = { store: STORE, fetch: fake.fetch };
  assert.equal(await R.addVisit(deps, CID, "instagram"), "stored");
  assert.equal(await R.addSignup(deps, CID, CODE, "linkedin_ads"), "stored");
  assert.equal((await R.readCounts(deps, CID)).kind, "ok");
  assert.deepEqual(await R.resetPeriod(deps, CID, MARKER), { kind: "stale" });
  assert.equal(globalTouched, false, "only the injected fetch");
  const expected = [
    ["webinar_report_add_visit", { p_campaign: CID, p_source: "instagram" }],
    [
      "webinar_report_add_signup",
      {
        p_campaign: CID,
        p_person_code: CODE,
        p_source: "linkedin_ads",
        p_registered: true,
      },
    ],
    ["webinar_report_summary", { p_campaign: CID }],
    ["webinar_report_reset", { p_campaign: CID, p_marker: MARKER }],
  ];
  assert.equal(fake.calls.length, expected.length);
  fake.calls.forEach(({ url, init }, i) => {
    const [fn, body] = expected[i];
    assert.equal(url, `${STORE_URL}/rest/v1/rpc/${fn}`);
    assert.equal(init.method, "POST");
    assert.deepEqual(init.headers, {
      apikey: STORE_KEY,
      Authorization: `Bearer ${STORE_KEY}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    });
    assert.equal(init.body, JSON.stringify(body));
    assert.equal(init.redirect, "error");
    assert.equal(init.cache, "no-store");
    assert.ok(init.signal instanceof AbortSignal);
    assert.equal(init.signal.aborted, false);
  });
  const local = scripted(() => new Response(null, { status: 204 }));
  await R.addVisit(
    {
      store: { origin: "http://127.0.0.1:54321", key: STORE_KEY },
      fetch: local.fetch,
    },
    CID,
    "other",
  );
  assert.equal(
    local.calls[0].url,
    "http://127.0.0.1:54321/rest/v1/rpc/webinar_report_add_visit",
  );
  assert.doesNotMatch(
    codeOnly("lib/webinar-campaign/report-store.ts"),
    /(^|[^.\w])fetch\s*\(/m,
    "no bare fetch( call",
  );
});

test("§6 void answers: 204, an empty 200 and null are stored; everything else fails with one fixed log line", async () => {
  const log = capture();
  const R = storeModule(log.console);
  const cases = [
    [() => new Response(null, { status: 204 }), "stored"],
    [() => new Response("", { status: 200 }), "stored"],
    [() => new Response("null", { status: 200 }), "stored"],
    [() => new Response(" null \n", { status: 200 }), "stored"],
    [() => Response.json({}), "failed"],
    [() => Response.json([]), "failed"],
    [() => Response.json(true), "failed"],
    [() => Response.json(0), "failed"],
    [() => new Response("ok", { status: 200 }), "failed"],
    [() => new Response(null, { status: 500 }), "failed"],
    [
      () =>
        Response.json(
          { message: "permission denied for function" },
          { status: 401 },
        ),
      "failed",
    ],
    [() => Response.json({ code: "PGRST202" }, { status: 404 }), "failed"],
    [
      () =>
        new Response(null, {
          status: 302,
          headers: { location: "https://evil.io/" },
        }),
      "failed",
    ],
    [
      () => {
        throw new TypeError("fetch failed: unexpected redirect");
      },
      "failed",
    ],
    [() => Promise.reject(new TypeError("fetch failed")), "failed"],
    [() => null, "failed"],
    [() => ({}), "failed"],
  ];
  let failures = 0;
  for (const [respond, expected] of cases) {
    const fake = scripted(respond);
    const deps = { store: STORE, fetch: fake.fetch };
    assert.equal(await R.addVisit(deps, CID, "facebook"), expected);
    assert.equal(await R.addSignup(deps, CID, CODE, "facebook"), expected);
    if (expected === "failed") failures += 2;
  }
  assert.equal(log.lines.length, failures, "one log line per failure");
  for (const line of log.lines) {
    assert.match(line, STORE_LOG_LINE);
    for (const value of [
      STORE_KEY,
      CODE,
      CID,
      "permission denied",
      "evil.io",
    ]) {
      assert.ok(!line.includes(value), line);
    }
  }
  assert.ok(log.lines.includes("[report] add visit failed: HTTP 500"));
  assert.ok(log.lines.includes("[report] add sign-up failed: network error"));
  assert.ok(
    log.lines.includes("[report] add visit failed: unexpected response"),
  );
});

test("§6 the deadline aborts the request, and answers even when fetch ignores the abort or the body never ends", async () => {
  const log = capture();
  const R = storeModule(log.console);
  let seen;
  const honours = (url, init) =>
    new Promise((_, reject) => {
      seen = init.signal;
      init.signal.addEventListener("abort", () =>
        reject(new DOMException("aborted", "AbortError")),
      );
    });
  let [result, took] = await elapsedMs(() =>
    R.addVisit({ store: STORE, fetch: honours, timeoutMs: 50 }, CID, "other"),
  );
  assert.equal(result, "failed");
  assert.ok(took >= 40 && took < 1000, `honours: ${took} ms`);
  assert.equal(seen.aborted, true, "the request was aborted");
  let deafSignal;
  const deaf = (url, init) => {
    deafSignal = init.signal;
    return new Promise(() => {});
  };
  [result, took] = await elapsedMs(() =>
    R.addSignup(
      { store: STORE, fetch: deaf, timeoutMs: 60 },
      CID,
      CODE,
      "other",
    ),
  );
  assert.equal(result, "failed");
  assert.ok(took >= 50 && took < 1000, `deaf: ${took} ms`);
  assert.equal(deafSignal.aborted, true);
  const slowBody = () =>
    new Response(new ReadableStream({ start() {} }), { status: 200 });
  [result, took] = await elapsedMs(() =>
    R.readCounts({ store: STORE, fetch: slowBody, timeoutMs: 80 }, CID),
  );
  assert.deepEqual(result, { kind: "failed" });
  assert.ok(took >= 70 && took < 1000, `slow body: ${took} ms`);
  assert.deepEqual(log.lines, [
    "[report] add visit failed: timeout",
    "[report] add sign-up failed: timeout",
    "[report] read counts failed: timeout",
  ]);
});

test("§6 default deadlines: 1.5 s for the writes, 5 s for the summary and the reset (an unusable timeoutMs → default)", async () => {
  const R = storeModule();
  const deaf = () => new Promise(() => {});
  const deps = { store: STORE, fetch: deaf };
  const [visit, signup, counts, reset, zero, nan] = await Promise.all([
    elapsedMs(() => R.addVisit(deps, CID, "other")),
    elapsedMs(() => R.addSignup(deps, CID, CODE, "other")),
    elapsedMs(() => R.readCounts(deps, CID)),
    elapsedMs(() => R.resetPeriod(deps, CID, "1.1.1.0")),
    elapsedMs(() => R.addVisit({ ...deps, timeoutMs: 0 }, CID, "other")),
    elapsedMs(() =>
      R.addVisit({ ...deps, timeoutMs: Number.NaN }, CID, "other"),
    ),
  ]);
  for (const [result, took] of [visit, signup, zero, nan]) {
    assert.equal(result, "failed");
    assert.ok(took >= 1450 && took < 3000, `write deadline: ${took} ms`);
  }
  for (const [result, took] of [counts, reset]) {
    assert.deepEqual(result, { kind: "failed" });
    assert.ok(took >= 4950 && took < 7000, `read deadline: ${took} ms`);
  }
});

test("§6 summary: every key present (missing → 0), strict validation, never a guessed zero", async () => {
  const log = capture();
  const R = storeModule(log.console);
  const read = (respond) =>
    R.readCounts({ store: STORE, fetch: scripted(respond).fetch }, CID);
  const ok = await read(() => Response.json(SUMMARY));
  assert.equal(ok.kind, "ok");
  assert.deepEqual(Object.keys(ok.counts.visits), [...SOURCE_KEYS]);
  assert.deepEqual(ok.counts.visits, {
    linkedin: 1,
    instagram: 1,
    facebook: 0,
    whatsapp: 0,
    newsletter: 0,
    meta_ads: 0,
    linkedin_ads: 0,
    other: 0,
  });
  assert.deepEqual(ok.counts.registrations, {
    linkedin: 0,
    instagram: 1,
    facebook: 0,
    whatsapp: 0,
    newsletter: 0,
    meta_ads: 0,
    linkedin_ads: 0,
    other: 0,
  });
  assert.equal(ok.counts.people, 1);
  assert.equal(ok.counts.marker, MARKER);
  const empty = await read(() =>
    Response.json({
      visits: {},
      registrations: {},
      people: 0,
      marker: "0.0.0.0",
    }),
  );
  assert.equal(empty.kind, "ok");
  assert.ok(Object.values(empty.counts.visits).every((n) => n === 0));
  const full = Object.fromEntries(SOURCE_KEYS.map((key, i) => [key, 1000 + i]));
  const big = await read(() =>
    Response.json({
      visits: full,
      registrations: full,
      people: 9,
      marker: "9007199254740993.8028.9.9",
    }),
  );
  assert.equal(big.kind, "ok");
  assert.equal(big.counts.visits.other, 1007);
  for (const body of [
    { ...SUMMARY, visits: { tiktok: 1 } },
    { ...SUMMARY, visits: { linkedin: -1 } },
    { ...SUMMARY, visits: { linkedin: 1.5 } },
    { ...SUMMARY, visits: { linkedin: "1" } },
    { ...SUMMARY, visits: { linkedin: null } },
    { ...SUMMARY, visits: { linkedin: 2 ** 53 } },
    { ...SUMMARY, visits: null },
    { ...SUMMARY, visits: [] },
    { ...SUMMARY, registrations: { LinkedIn: 1 } },
    { ...SUMMARY, people: -1 },
    { ...SUMMARY, people: "1" },
    { ...SUMMARY, people: 1.2 },
    { ...SUMMARY, marker: "1.2.3" },
    { ...SUMMARY, marker: 42 },
    { ...SUMMARY, marker: "1.2.3.4 " },
    { ...SUMMARY, marker: "a.b.c.d" },
    { ...SUMMARY, marker: `${"1".repeat(20)}.1.1.1` },
    { ...SUMMARY, extra: 1 },
    without(SUMMARY, "marker"),
    [SUMMARY],
    null,
    "text",
    5,
  ]) {
    assert.deepEqual(
      await read(() => Response.json(body)),
      { kind: "failed" },
      JSON.stringify(body),
    );
  }
  for (const respond of [
    () =>
      new Response(
        '{"visits":{"__proto__":1},"registrations":{},"people":0,"marker":"0.0.0.0"}',
      ),
    () =>
      new Response(
        '{"visits":{},"registrations":{},"people":0,"marker":"0.0.0.0","__proto__":{}}',
      ),
    () => new Response("", { status: 200 }),
    () => new Response(null, { status: 204 }),
    () => new Response("{", { status: 200 }),
    () =>
      new Response(new Uint8Array([0x7b, 0xff, 0xfe, 0x7d]), { status: 200 }),
    () =>
      new Response(" ".repeat(20_000) + JSON.stringify(SUMMARY), {
        status: 200,
      }),
    () =>
      Response.json(
        { code: "PGRST202", message: "Could not find the function" },
        { status: 404 },
      ),
    () => new Response(null, { status: 503 }),
  ]) {
    assert.deepEqual(await read(respond), { kind: "failed" });
  }
  for (const line of log.lines) assert.match(line, STORE_LOG_LINE);
  assert.ok(
    log.lines.includes("[report] read counts failed: response too large"),
  );
  assert.ok(log.lines.includes("[report] read counts failed: unreadable body"));
  assert.ok(log.lines.includes("[report] read counts failed: invalid JSON"));
  assert.ok(log.lines.includes("[report] read counts failed: HTTP 404"));
});

test("§6 reset answers: stale, reset with counts, anything else is a failure", async () => {
  const R = storeModule();
  const resetWith = (respond, marker = MARKER) =>
    R.resetPeriod(
      { store: STORE, fetch: scripted(respond).fetch },
      CID,
      marker,
    );
  assert.deepEqual(await resetWith(() => Response.json({ result: "stale" })), {
    kind: "stale",
  });
  assert.deepEqual(
    await resetWith(() =>
      Response.json({ result: "reset", visits: 12, people: 3 }),
    ),
    { kind: "reset", visits: 12, people: 3 },
  );
  assert.deepEqual(
    await resetWith(() =>
      Response.json({ result: "reset", visits: 0, people: 0 }),
    ),
    { kind: "reset", visits: 0, people: 0 },
  );
  for (const body of [
    { result: "stale", extra: 1 },
    { result: "reset", visits: 1 },
    { result: "reset", visits: -1, people: 0 },
    { result: "reset", visits: 1, people: "2" },
    { result: "reset", visits: 1, people: 2, marker: "x" },
    { result: "done" },
    { result: "RESET", visits: 1, people: 1 },
    [],
    null,
  ]) {
    assert.deepEqual(
      await resetWith(() => Response.json(body)),
      { kind: "failed" },
      JSON.stringify(body),
    );
  }
  assert.deepEqual(await resetWith(() => new Response("", { status: 200 })), {
    kind: "failed",
  });
  assert.deepEqual(
    await resetWith(() =>
      Response.json({ code: "22023", message: "bad marker" }, { status: 400 }),
    ),
    { kind: "failed" },
  );
});

test("§6 inputs and settings are checked before any request", async () => {
  const log = capture();
  const R = storeModule(log.console);
  const fake = scripted(() => new Response(null, { status: 204 }));
  const deps = { store: STORE, fetch: fake.fetch };
  for (const run of [
    () => R.addVisit(deps, "Webinar-2026", "linkedin"),
    () => R.addVisit(deps, "", "linkedin"),
    () => R.addVisit(deps, "-webinar", "linkedin"),
    () => R.addVisit(deps, "a".repeat(101), "linkedin"),
    () => R.addVisit(deps, "webinar_2026", "linkedin"),
    () => R.addVisit(deps, CID, "LinkedIn"),
    () => R.addVisit(deps, CID, "tiktok"),
    () => R.addSignup(deps, CID, CODE.toUpperCase(), "linkedin"),
    () => R.addSignup(deps, CID, CODE.slice(1), "linkedin"),
    () => R.addSignup(deps, CID, "ann@example.com", "linkedin"),
    () => R.addSignup(deps, CID, CODE, "__proto__"),
    () => R.readCounts(deps, ""),
    () => R.resetPeriod(deps, CID, "1.2.3"),
    () => R.resetPeriod(deps, CID, "1.2.3.4\n"),
    () => R.resetPeriod(deps, CID, ""),
    () => R.resetPeriod(deps, "Bad", "1.2.3.4"),
  ]) {
    const result = await run();
    assert.ok(result === "failed" || result.kind === "failed");
  }
  for (const store of [
    { origin: "https://evil.io", key: STORE_KEY },
    { origin: `${STORE_URL}/`, key: STORE_KEY },
    { origin: STORE_URL, key: "short" },
    { origin: "http://localhost:54321/rest", key: STORE_KEY },
    null,
  ]) {
    assert.equal(
      await R.addVisit({ store, fetch: fake.fetch }, CID, "other"),
      "failed",
    );
  }
  assert.equal(await R.addVisit(null, CID, "other"), "failed");
  assert.equal(await R.addVisit({ store: STORE }, CID, "other"), "failed");
  assert.equal(fake.calls.length, 0, "no request was sent");
  for (const line of log.lines) assert.match(line, STORE_LOG_LINE);
  assert.ok(log.lines.includes("[report] add visit failed: invalid input"));
  assert.ok(
    log.lines.includes("[report] add visit failed: unusable store settings"),
  );
});

// ── §7 the 003 SQL, as the app calls it ─────────────────────────────────────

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

const RPC_PARAMS = {
  webinar_report_add_visit: ["p_campaign", "p_source"],
  webinar_report_add_signup: [
    "p_campaign",
    "p_person_code",
    "p_source",
    "p_registered",
  ],
  webinar_report_summary: ["p_campaign"],
  webinar_report_reset: ["p_campaign", "p_marker"],
};

test("§7 SQL: every RPC the store sends exists with exactly those parameters; constraints mirror the app's rules", async () => {
  const up = sqlCode("003_webinar_report.up.sql");
  const declared = {};
  const re = /create function public\.(webinar_report_\w+)\(([^)]*)\)/g;
  let m;
  while ((m = re.exec(up))) {
    declared[m[1]] = m[2]
      .split(",")
      .map((part) => part.trim().split(/\s+/)[0])
      .filter(Boolean);
  }
  assert.deepEqual(Object.keys(declared).sort(), [
    "webinar_report_add_signup",
    "webinar_report_add_visit",
    "webinar_report_marker",
    "webinar_report_reset",
    "webinar_report_summary",
  ]);
  // What the store really sends, function by function.
  const fake = scripted((url) => {
    if (url.endsWith("/webinar_report_summary")) return Response.json(SUMMARY);
    if (url.endsWith("/webinar_report_reset"))
      return Response.json({ result: "stale" });
    return new Response(null, { status: 204 });
  });
  const R = storeModule();
  const deps = { store: STORE, fetch: fake.fetch };
  await R.addVisit(deps, CID, "other");
  await R.addSignup(deps, CID, CODE, "other");
  await R.readCounts(deps, CID);
  await R.resetPeriod(deps, CID, MARKER);
  for (const { url, init } of fake.calls) {
    const fn = url.slice(`${STORE_URL}${RPC_PREFIX}`.length);
    assert.deepEqual(Object.keys(JSON.parse(init.body)), RPC_PARAMS[fn], fn);
    assert.deepEqual(declared[fn], RPC_PARAMS[fn], `${fn} in the SQL`);
  }
  // The check constraints: the same eight keys, campaign rule and code rule.
  const lists = [...up.matchAll(/in \(([^)]*)\)/g)].map((found) =>
    found[1]
      .split(",")
      .map((s) => s.trim().replace(/^'|'$/g, ""))
      .sort(),
  );
  assert.equal(lists.length, 2, "source and first_source");
  for (const list of lists) assert.deepEqual(list, [...SOURCE_KEYS].sort());
  const campaignRules = [
    ...up.matchAll(/campaign ~ '([^']+)'/g),
    ...up.matchAll(/p_campaign !~ '([^']+)'/g),
  ].map((found) => found[1]);
  assert.equal(campaignRules.length, 3, "two tables and the reset");
  const R2 = storeModule();
  for (const rule of campaignRules) {
    const sql = new RegExp(rule);
    for (const id of [
      CID,
      CAMPAIGN.id,
      OTHER_CID,
      "a",
      "Webinar-2026",
      "-webinar",
      "webinar_2026",
      "a".repeat(100),
      "a".repeat(101),
      "",
    ]) {
      const sent = scripted(() => new Response(null, { status: 204 }));
      await R2.addVisit({ store: STORE, fetch: sent.fetch }, id, "other");
      assert.equal(sent.calls.length === 1, sql.test(id), `campaign ${id}`);
    }
  }
  const personRule = /person_code ~ '([^']+)'/.exec(up)[1];
  assert.equal(personRule, "^[0-9a-f]{64}$");
  assert.match(CODE, new RegExp(personRule));
  const markerRule = /p_marker !~ '([^']+)'/.exec(up)[1];
  for (const marker of [
    "0.0.0.0",
    MARKER,
    `${"9".repeat(19)}.1.1.1`,
    `${"9".repeat(20)}.1.1.1`,
    "1.2.3",
    "1.2.3.4.5",
    "a.b.c.d",
    "1.2.3.4 ",
  ]) {
    assert.equal(
      R.MARKER_PATTERN.test(marker),
      new RegExp(markerRule).test(marker),
      marker,
    );
  }
  // The summary and reset answers are exactly what the store accepts.
  assert.match(
    up,
    /jsonb_build_object\(\s*'visits',[\s\S]*'registrations',[\s\S]*'people',[\s\S]*'marker',/,
  );
  assert.match(up, /jsonb_build_object\('result', 'stale'\)/);
  assert.match(
    up,
    /jsonb_build_object\('result', 'reset', 'visits', v_visits, 'people', v_people\)/,
  );
});

test("§7 SQL: RLS without policies, rights for service_role only, invoker functions with an empty search_path, locks, a paired down file", () => {
  const up = sqlCode("003_webinar_report.up.sql");
  const down = sqlCode("003_webinar_report.down.sql");
  assert.match(up, /^begin;/m);
  assert.match(up, /notify pgrst, 'reload schema';\s*commit;\s*$/);
  for (const table of ["webinar_report_visits", "webinar_report_people"]) {
    assert.match(
      up,
      new RegExp(`alter table public\\.${table} enable row level security;`),
    );
  }
  assert.doesNotMatch(up, /create policy/i, "no policies");
  assert.match(
    up,
    /revoke all on table public\.webinar_report_visits, public\.webinar_report_people\s+from public, anon, authenticated, service_role;/,
  );
  assert.match(
    up,
    /revoke all on sequence public\.webinar_report_stamp\s+from public, anon, authenticated, service_role;/,
  );
  const grantees = [...up.matchAll(/\bgrant [^;]*? to ([a-z_, ]+);/g)].map(
    (found) => found[1].trim(),
  );
  assert.ok(grantees.length >= 3);
  assert.ok(
    grantees.every((who) => who === "service_role"),
    grantees.join(" | "),
  );
  const functions = [
    "webinar_report_add_visit(text, text)",
    "webinar_report_add_signup(text, text, text, boolean)",
    "webinar_report_marker(text)",
    "webinar_report_summary(text)",
    "webinar_report_reset(text, text)",
  ];
  const revoke =
    /revoke execute on function([^;]*)from public, anon, authenticated;/.exec(
      up,
    );
  const grant = /grant execute on function([^;]*)to service_role;/.exec(up);
  for (const fn of functions) {
    assert.ok(revoke && revoke[1].includes(`public.${fn}`), `revoke ${fn}`);
    assert.ok(grant && grant[1].includes(`public.${fn}`), `grant ${fn}`);
  }
  const bodies = up.split(/(?=create function public\.)/).slice(1);
  assert.equal(bodies.length, 5);
  for (const body of bodies) {
    const head = body.slice(0, body.indexOf("as $$"));
    assert.match(head, /security invoker/, head.split("\n")[0]);
    assert.match(head, /set search_path = ''/, head.split("\n")[0]);
    assert.doesNotMatch(head, /security definer/i);
  }
  const shared = up.match(
    /pg_catalog\.pg_advisory_xact_lock_shared\(830411, pg_catalog\.hashtext\(p_campaign\)\)/g,
  );
  assert.equal(shared?.length, 2, "both writers take the shared lock");
  const exclusive = up.match(
    /pg_catalog\.pg_advisory_xact_lock\(830411, pg_catalog\.hashtext\(p_campaign\)\)/g,
  );
  assert.equal(exclusive?.length, 1, "the reset takes the exclusive lock");
  // The down file undoes exactly what the up file made.
  for (const fn of functions) {
    assert.ok(down.includes(`drop function public.${fn};`), fn);
  }
  for (const object of [
    "drop table public.webinar_report_people;",
    "drop table public.webinar_report_visits;",
    "drop sequence public.webinar_report_stamp;",
  ]) {
    assert.ok(down.includes(object), object);
  }
  assert.match(down, /notify pgrst, 'reload schema';\s*commit;\s*$/);
});

// ── §8 the arrival endpoint ─────────────────────────────────────────────────

const ARRIVAL_URL = "http://localhost:3000/api/conversation/arrival";
/** The campaign-wide arrival window: one key, no client address in it. */
const ARRIVAL_GLOBAL_KEY = `bf:wbn:local:${CID}:arrival-global:all`;

function arrivalApi({ upstash, db, console: con } = {}) {
  const p = providers({ upstash, db });
  const a = loader({ fetch: p.fetch, console: con })(
    "lib/webinar-campaign/arrival.ts",
  );
  const post = ({
    env = ON_ENV,
    now = BEFORE,
    headers = {},
    body = { source: "linkedin" },
    raw,
    stream,
  } = {}) => {
    const h = new Headers();
    const all = {
      host: "localhost:3000",
      origin: "http://localhost:3000",
      "content-type": "application/json",
      "user-agent": PERSON_UA,
      "x-real-ip": "203.0.113.30",
      ...headers,
    };
    for (const [k, v] of Object.entries(all)) if (v !== null) h.set(k, v);
    return a.handleArrivalPost(
      new Request(ARRIVAL_URL, {
        method: "POST",
        headers: h,
        body: stream ?? raw ?? JSON.stringify(body),
        ...(stream ? { duplex: "half" } : {}),
      }),
      { env, now: () => at(now), fetch: p.fetch, definition: DEF },
    );
  };
  const other = (env) =>
    a.handleArrivalOtherMethod({
      env,
      now: () => at(BEFORE),
      fetch: p.fetch,
      definition: DEF,
    });
  return { ...p, a, post, other };
}

async function expectRefusal(response, status, code, label = "") {
  const out = await snap(response);
  assert.equal(out.status, status, `${label}: status`);
  assert.equal(header(out, "cache-control"), "no-store", `${label}: cache`);
  assert.match(header(out, "content-type") ?? "", /^application\/json/);
  assert.deepEqual(JSON.parse(out.body), { ok: false, code }, `${label}: body`);
  return out;
}

async function expectNoContent(response, label = "") {
  const out = await snap(response);
  assert.equal(out.status, 204, `${label}: status`);
  assert.equal(header(out, "cache-control"), "no-store", `${label}: cache`);
  assert.equal(out.body, "", `${label}: no body`);
  return out;
}

const HOSTILE = {
  headers: {
    origin: "https://evil.example",
    "content-type": "text/plain",
    "user-agent": "Googlebot/2.1",
  },
  raw: "x".repeat(5000),
};

test("§8 step 1: dormant or collection off → 404 before every other check, with no request", async () => {
  const api = arrivalApi();
  await expectRefusal(
    await api.post({ env: { ...LIMITER_ENV, ...COLLECT_ENV }, ...HOSTILE }),
    404,
    "not_found",
    "dormant",
  );
  await expectRefusal(
    await api.post({ env: W1_ENV, ...HOSTILE }),
    404,
    "not_found",
    "collection unset",
  );
  for (const value of ["", "off", "OFF", "true", "1", "yes", "o n", "onn"]) {
    await expectRefusal(
      await api.post({
        env: { ...ON_ENV, BF_REPORT_COLLECT: value },
        ...HOSTILE,
      }),
      404,
      "not_found",
      `collect=${value}`,
    );
  }
  await expectRefusal(
    await api.post({
      env: { ...W1_ENV, BF_WEBINAR_ZOOM_URL: "x" },
      ...HOSTILE,
    }),
    404,
    "not_found",
    "invalid W1 settings while off",
  );
  assert.equal(
    api.upstash.calls.length + api.db.calls.length + api.mailchimp.calls.length,
    0,
  );
  await expectNoContent(
    await api.post({ env: { ...ON_ENV, BF_REPORT_COLLECT: " On " } }),
    "collect= On ",
  );
});

test("§8 step 2: invalid W1 settings or misconfigured collection → 503 before the origin check; logs name settings only", async () => {
  const log = capture();
  const api = arrivalApi({ console: log.console });
  const foreign = { headers: { origin: "https://evil.example" } };
  await expectRefusal(
    await api.post({
      env: { ...ON_ENV, BF_WEBINAR_ZOOM_URL: "x" },
      ...foreign,
    }),
    503,
    "not_configured",
    "invalid W1",
  );
  for (const env of [
    without(ON_ENV, "BF_REPORT_SECRET"),
    { ...ON_ENV, BF_REPORT_SECRET: "weak-secret-value" },
    {
      ...ON_ENV,
      NEXT_PUBLIC_SUPABASE_URL: `https://${REF}.supabase.co.evil.io`,
    },
    { ...ON_ENV, SUPABASE_SECRET_KEY: "short-key" },
    {
      ...ON_ENV,
      NEXT_PUBLIC_SUPABASE_URL: "http://localhost:54321",
      VERCEL_ENV: "preview",
    },
  ]) {
    await expectRefusal(
      await api.post({ env, ...foreign }),
      503,
      "not_configured",
      "misconfigured",
    );
  }
  assert.equal(api.upstash.calls.length + api.db.calls.length, 0);
  const text = log.lines.join("\n");
  for (const name of [
    "BF_WEBINAR_ZOOM_URL",
    "BF_REPORT_SECRET",
    "NEXT_PUBLIC_SUPABASE_URL",
    "SUPABASE_SECRET_KEY",
  ]) {
    assert.ok(text.includes(name), `${name} named`);
  }
  for (const value of [
    "weak-secret-value",
    "evil.io",
    "short-key",
    "54321",
    SECRET,
    STORE_KEY,
    ZOOM,
  ]) {
    assert.ok(!text.includes(value), `no value in the logs: ${value}`);
  }
  assert.ok(
    log.lines.every((line) => line.startsWith("[arrival] not configured:")),
  );
});

test("§8 steps 3–6: 403 foreign origin, then 415 media type, then 400 size or shape — before any request", async () => {
  const api = arrivalApi();
  await expectRefusal(await api.post(HOSTILE), 403, "forbidden", "3 before 4");
  for (const headers of [
    { origin: null },
    { origin: "null" },
    { origin: "http://localhost:3001" },
    { origin: "http://localhost:3000/conversation" },
    { "sec-fetch-site": "cross-site" },
    { "sec-fetch-site": "same-site" },
  ]) {
    await expectRefusal(
      await api.post({ headers }),
      403,
      "forbidden",
      JSON.stringify(headers),
    );
  }
  await expectRefusal(
    await api.post({
      headers: { "content-type": "text/plain" },
      raw: "x".repeat(5000),
    }),
    415,
    "unsupported_media_type",
    "4 before 5",
  );
  for (const type of [
    null,
    "application/x-www-form-urlencoded",
    "text/json",
    "application/jsonp",
  ]) {
    await expectRefusal(
      await api.post({ headers: { "content-type": type } }),
      415,
      "unsupported_media_type",
      String(type),
    );
  }
  await expectRefusal(
    await api.post({ headers: { "content-length": "257" } }),
    400,
    "invalid_request",
    "declared 257",
  );
  await expectRefusal(
    await api.post({ headers: { "content-length": "abc" } }),
    400,
    "invalid_request",
    "declared junk",
  );
  const padded = (n) => {
    const base = JSON.stringify({ source: "linkedin" });
    return base + " ".repeat(n - base.length);
  };
  await expectRefusal(
    await api.post({ raw: padded(257) }),
    400,
    "invalid_request",
    "received 257",
  );
  const chunked = new ReadableStream({
    start(controller) {
      for (let i = 0; i < 10; i++) {
        controller.enqueue(new TextEncoder().encode(" ".repeat(40)));
      }
      controller.close();
    },
  });
  await expectRefusal(
    await api.post({ stream: chunked }),
    400,
    "invalid_request",
    "chunked 400 bytes",
  );
  for (const raw of [
    "",
    "{not json",
    "[]",
    "null",
    "7",
    '"linkedin"',
    "{}",
    '{"source":"LinkedIn"}',
    '{"source":" linkedin"}',
    '{"source":"x"}',
    '{"source":7}',
    '{"source":null}',
    '{"source":["linkedin"]}',
    '{"source":"linkedin","campaign":"webinar-2099-01-01"}',
    '{"campaign":"webinar-2099-01-01","source":"linkedin"}',
    '{"source":"__proto__"}',
    '{"source":"toString"}',
    '{"__proto__":{"source":"linkedin"}}',
    '{"Source":"linkedin"}',
  ]) {
    await expectRefusal(
      await api.post({ raw }),
      400,
      "invalid_request",
      `malformed ${raw}`,
    );
  }
  await expectRefusal(
    await api.post({ raw: new Uint8Array([0x7b, 0x22, 0xff, 0x22, 0x7d]) }),
    400,
    "invalid_request",
    "invalid UTF-8",
  );
  assert.equal(api.upstash.calls.length, 0, "no limiter call for a refusal");
  assert.equal(api.db.calls.length, 0, "no store call for a refusal");
  const edge = arrivalApi();
  await expectNoContent(await edge.post({ raw: padded(256) }), "256 bytes");
  await expectNoContent(
    await edge.post({ raw: '﻿{"source":"instagram"}' }),
    "byte-order mark",
  );
  await expectNoContent(
    await edge.post({
      headers: { "content-type": "Application/JSON; charset=utf-8" },
    }),
    "media type with parameters",
  );
  assert.equal(edge.db.visits.length, 3);
});

test("§8 steps 7–8: closed 409 before the robot check; robots and prefetches → a quiet 204 with no limiter or store call", async () => {
  const api = arrivalApi();
  await expectRefusal(
    await api.post({ now: START_MS, headers: { "user-agent": "Googlebot" } }),
    409,
    "closed",
    "the exact start",
  );
  await expectRefusal(
    await api.post({ now: START_MS + 86_400_000 }),
    409,
    "closed",
    "a day later",
  );
  await expectRefusal(
    await api.post({ now: START_MS, raw: "{}" }),
    400,
    "invalid_request",
    "6 before 7",
  );
  const noLimiter = { ...BASE_ENV, ...MAILCHIMP_ENV, ...COLLECT_ENV };
  for (const ua of [
    "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
    "LinkedInBot/1.0 (compatible; Mozilla/5.0; Apache-HttpClient +http://www.linkedin.com)",
    "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
    "curl/8.4.0",
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/120.0.0.0 Safari/537.36",
    "",
    "   ",
    null,
  ]) {
    await expectNoContent(
      await api.post({ env: noLimiter, headers: { "user-agent": ua } }),
      `robot ${ua}`,
    );
  }
  for (const [name, value] of [
    ["sec-purpose", "prefetch;prerender"],
    ["sec-purpose", "prefetch"],
    ["purpose", "prefetch"],
    ["Purpose", "Prefetch"],
  ]) {
    await expectNoContent(
      await api.post({ env: noLimiter, headers: { [name]: value } }),
      `${name}: ${value}`,
    );
  }
  assert.equal(api.upstash.calls.length, 0, "no limiter call for a robot");
  assert.equal(api.db.calls.length, 0, "nothing stored for a robot");
  await expectRefusal(
    await api.post({ env: noLimiter }),
    503,
    "not_configured",
    "a person with no limiter: 8 before 9",
  );
  assert.equal(api.db.calls.length, 0);
});

test("§8 step 9: its own fail-closed limit — 60 per address per 10 minutes, then 429 with Retry-After; limiter down → 503", async () => {
  const api = arrivalApi();
  for (let i = 0; i < 60; i++) {
    await expectNoContent(await api.post(), `#${i + 1}`);
  }
  const limited = await expectRefusal(
    await api.post(),
    429,
    "rate_limited",
    "61st",
  );
  assert.ok(Number(header(limited, "retry-after")) >= 1);
  const before = api.upstash.calls.length;
  await expectRefusal(await api.post(), 429, "rate_limited", "62nd");
  assert.equal(api.upstash.calls.length, before, "known-limited: no call");
  assert.equal(api.db.visits.length, 60, "exactly 60 stored");
  const keys = [...api.upstash.keys.keys()];
  assert.equal(keys.length, 2, "the address's window, then the campaign's");
  assert.match(
    keys[0],
    new RegExp(`^bf:wbn:local:${CID}:arrival-ip:[0-9a-f]{32}$`),
  );
  assert.equal(keys[1], ARRIVAL_GLOBAL_KEY);
  assert.equal(
    windowCount(api.upstash, ARRIVAL_GLOBAL_KEY),
    60,
    "only the visits its address allowed reach the campaign's window",
  );
  await expectNoContent(
    await api.post({ headers: { "x-real-ip": "198.51.100.4" } }),
    "another address",
  );
  await expectNoContent(
    await api.post({ headers: { "user-agent": "Googlebot" } }),
    "a robot from the limited address",
  );
  const down = arrivalApi({
    upstash: fakeUpstash({
      failWith: () => new Response("no", { status: 500 }),
    }),
  });
  await expectRefusal(await down.post(), 503, "unavailable", "limiter down");
  assert.equal(down.db.calls.length, 0);
  const errored = arrivalApi({
    upstash: fakeUpstash({
      failWith: (cmds) => Response.json(cmds.map(() => ({ error: "ERR" }))),
    }),
  });
  await expectRefusal(
    await errored.post(),
    503,
    "unavailable",
    "limiter error",
  );
});

test("§8 step 9: the campaign-wide cap counts only visits their address allowed — 3,000 per 10 minutes, then 429 with Retry-After; either step failing → 503", async () => {
  // One address hammering, all at once: only its own 60 reach the cap.
  const burst = arrivalApi();
  const outs = await Promise.all(
    Array.from({ length: 100 }, () => burst.post().then(snap)),
  );
  const statuses = outs.map((out) => out.status);
  assert.equal(statuses.filter((s) => s === 204).length, 60);
  assert.equal(statuses.filter((s) => s === 429).length, 40);
  assert.equal(windowCount(burst.upstash, ARRIVAL_GLOBAL_KEY), 60);
  assert.equal(burst.db.visits.length, 60);
  const capCalls = burst.upstash.calls.filter((commands) =>
    commands.some(([, key]) => key === ARRIVAL_GLOBAL_KEY),
  );
  assert.equal(capCalls.length, 60, "asked only after the address allowed");
  assert.deepEqual(capCalls[0], [
    ["SET", ARRIVAL_GLOBAL_KEY, "0", "PX", "600000", "NX"],
    ["INCR", ARRIVAL_GLOBAL_KEY],
    ["PTTL", ARRIVAL_GLOBAL_KEY],
  ]);
  // Other server instances (no in-process memory of the limit) share the
  // limiter: each one asks it, the address's own window refuses with
  // Retry-After, and the campaign's count still does not move.
  const ipKey = [...burst.upstash.keys.keys()].find((key) =>
    key.includes(":arrival-ip:"),
  );
  const asked = windowCount(burst.upstash, ipKey);
  for (let i = 1; i <= 5; i++) {
    const instance = arrivalApi({ upstash: burst.upstash, db: burst.db });
    const refused = await expectRefusal(
      await instance.post(),
      429,
      "rate_limited",
      `fresh instance ${i}`,
    );
    const wait = Number(header(refused, "retry-after"));
    assert.ok(wait >= 1 && wait <= 600, `Retry-After ${wait}`);
  }
  assert.equal(windowCount(burst.upstash, ipKey), asked + 5, "each asked");
  assert.equal(windowCount(burst.upstash, ARRIVAL_GLOBAL_KEY), 60);
  assert.equal(burst.db.visits.length, 60);

  // The cap (LIMITS.arrivalGlobal, pinned by the limiter tests): with 2,999
  // visits from other addresses already counted in this window, the 3,000th
  // is stored; the next, from any address, is refused with what is left of
  // the campaign's window, and nothing is stored.
  const late = arrivalApi();
  late.upstash.keys.set(ARRIVAL_GLOBAL_KEY, {
    count: 2999,
    expiresAt: Date.now() + 300_000,
  });
  await expectNoContent(
    await late.post({ headers: { "x-real-ip": "198.51.100.1" } }),
    "the 3,000th visit",
  );
  const capped = await expectRefusal(
    await late.post({ headers: { "x-real-ip": "198.51.100.2" } }),
    429,
    "rate_limited",
    "the 3,001st visit",
  );
  const left = Number(header(capped, "retry-after"));
  assert.ok(left >= 299 && left <= 300, `Retry-After ${left}`);
  const later = await expectRefusal(
    await late.post({ headers: { "x-real-ip": "198.51.100.3" } }),
    429,
    "rate_limited",
    "any later address",
  );
  assert.ok(Number(header(later, "retry-after")) >= 1);
  assert.equal(late.db.visits.length, 1, "nothing stored over the cap");

  // Either step failing on its own → 503, nothing stored (fail closed): the
  // cap after the address allowed the visit, or the address even though the
  // cap would allow it (the cap is then never asked).
  for (const [label, failure] of [
    ["HTTP 500", () => new Response("no", { status: 500 })],
    [
      "a command error",
      (commands) => Response.json(commands.map(() => ({ error: "ERR" }))),
    ],
    [
      "a network error",
      () => {
        throw new TypeError("fetch failed");
      },
    ],
  ]) {
    const broken = arrivalApi({
      upstash: upstashFailingOn(/:arrival-global:all$/, failure),
    });
    await expectRefusal(await broken.post(), 503, "unavailable", label);
    assert.equal(broken.upstash.failed.length, 1, `${label}: the cap asked`);
    assert.equal(broken.upstash.calls.length, 1, `${label}: the address's`);
    assert.equal(broken.db.calls.length, 0, `${label}: nothing stored`);
    const first = arrivalApi({
      upstash: upstashFailingOn(/:arrival-ip:/, failure),
    });
    await expectRefusal(
      await first.post(),
      503,
      "unavailable",
      `${label} (address)`,
    );
    assert.equal(first.upstash.failed.length, 1, `${label}: the address`);
    assert.equal(first.upstash.calls.length, 0, `${label}: never the cap`);
    assert.equal(first.db.calls.length, 0, `${label}: nothing stored`);
  }
});

test("§8 step 10: stored → 204 under the server's campaign for every key; a store failure or hang → 503", async () => {
  const api = arrivalApi();
  for (const source of SOURCE_KEYS) {
    await expectNoContent(await api.post({ body: { source } }), source);
  }
  assert.deepEqual(
    api.db.visits.map((v) => v.source),
    [...SOURCE_KEYS],
  );
  for (const call of api.db.calls) {
    assert.equal(call.url, `${STORE_URL}/rest/v1/rpc/webinar_report_add_visit`);
    assert.deepEqual(call.body, {
      p_campaign: CID,
      p_source: call.body.p_source,
    });
    assert.equal(call.init.redirect, "error");
  }
  for (const fail of [
    () => new Response("boom", { status: 500 }),
    () => Response.json({ unexpected: true }),
    () => {
      throw new TypeError("network");
    },
  ]) {
    const bad = arrivalApi({ db: fakeReportDb({ fail }) });
    await expectRefusal(await bad.post(), 503, "unavailable", "store failed");
  }
  const hung = arrivalApi({ db: fakeReportDb({ hang: true }) });
  const [response, took] = await elapsedMs(() => hung.post());
  await expectRefusal(response, 503, "unavailable", "store hung");
  assert.ok(took < 3500, `a hung store answered in ${Math.round(took)} ms`);
});

test("§8 other methods: 404 while dormant or off, else 405 Allow: POST; the route wires runtime, duration and every method", async () => {
  const api = arrivalApi();
  await expectRefusal(api.other({}), 404, "not_found", "dormant");
  await expectRefusal(api.other(W1_ENV), 404, "not_found", "off");
  const on = await expectRefusal(
    api.other(ON_ENV),
    405,
    "method_not_allowed",
    "on",
  );
  assert.equal(header(on, "allow"), "POST");
  await expectRefusal(
    api.other({ ...ON_ENV, BF_REPORT_SECRET: "" }),
    405,
    "method_not_allowed",
    "misconfigured is not off",
  );
  const routeFor = (env) =>
    loader({ env, fetch: providers().fetch })(
      "app/api/conversation/arrival/route.ts",
    );
  const dormant = routeFor({});
  assert.equal(dormant.runtime, "nodejs");
  assert.equal(dormant.dynamic, "force-dynamic");
  assert.equal(dormant.maxDuration, 10);
  const methods = ["GET", "PUT", "PATCH", "DELETE", "OPTIONS"];
  for (const method of methods) {
    await expectRefusal(dormant[method](), 404, "not_found", method);
  }
  const live = routeFor(ON_ENV);
  for (const method of methods) {
    await expectRefusal(live[method](), 405, "method_not_allowed", method);
  }
  await expectRefusal(
    await dormant.POST(
      new Request(ARRIVAL_URL, { method: "POST", body: "{}" }),
    ),
    404,
    "not_found",
    "route POST while dormant",
  );
});

// ── throttling.ts: the arrival and report scopes (W1's own unchanged) ───────

const throttleModule = (fetch) =>
  loader({ fetch })("lib/webinar-campaign/throttling.ts");

test("§8 §10 limiter: W1's limits and keys unchanged; the arrival and report limits added", async () => {
  const upstash = fakeUpstash();
  const t = throttleModule(upstash.handle);
  assert.deepEqual(t.LIMITS, {
    perIp: { max: 10, windowMs: 600_000 },
    perEmail: { max: 3, windowMs: 3_600_000 },
    global: { max: 300, windowMs: 600_000 },
    arrivalPerIp: { max: 60, windowMs: 600_000 },
    arrivalGlobal: { max: 3000, windowMs: 600_000 },
    reportPerIp: { max: 10, windowMs: 900_000 },
    reportGlobal: { max: 60, windowMs: 900_000 },
  });
  const base = { env: LIMITER_ENV, fetch: upstash.handle, campaignId: "c1" };
  await t.checkThrottle({
    ...base,
    scope: "address",
    ip: "203.0.113.1",
    email: null,
    intent: null,
  });
  await t.checkThrottle({
    ...base,
    scope: "submission",
    ip: null,
    email: "ann@example.com",
    intent: "seat",
  });
  const keys = [...upstash.keys.keys()];
  assert.equal(keys.length, 3);
  assert.match(keys[0], /^bf:wbn:local:c1:ip:[0-9a-f]{32}$/);
  assert.match(keys[1], /^bf:wbn:local:c1:email-seat:[0-9a-f]{32}$/);
  assert.equal(keys[2], "bf:wbn:local:c1:global:all");
  // W2's four scopes: each one window in a transaction of its own (the
  // caller checks a client's window before the campaign-wide one); the
  // campaign-wide windows hold no client address.
  const w2 = fakeUpstash();
  const t2 = throttleModule(w2.handle);
  for (const [scope, ip, key, windowMs] of [
    [
      "arrival",
      "203.0.113.1",
      /^bf:wbn:local:c1:arrival-ip:[0-9a-f]{32}$/,
      "600000",
    ],
    ["arrival-global", null, /^bf:wbn:local:c1:arrival-global:all$/, "600000"],
    [
      "report",
      "203.0.113.1",
      /^bf:wbn:local:c1:report-ip:[0-9a-f]{32}$/,
      "900000",
    ],
    ["report-global", null, /^bf:wbn:local:c1:report-global:all$/, "900000"],
  ]) {
    const before = w2.calls.length;
    const decision = await t2.checkThrottle({
      env: LIMITER_ENV,
      fetch: w2.handle,
      campaignId: "c1",
      scope,
      ip,
      email: null,
      intent: null,
    });
    assert.equal(decision.kind, "allowed", scope);
    assert.equal(w2.calls.length, before + 1, `${scope}: one transaction`);
    const commands = w2.calls[before];
    assert.deepEqual(
      commands.map(([op]) => op),
      ["SET", "INCR", "PTTL"],
      `${scope}: exactly one window`,
    );
    assert.match(commands[0][1], key, scope);
    assert.equal(commands[0][4], windowMs, scope);
    assert.ok(!commands[0][1].includes("203.0.113.1"), "never a raw address");
  }
  assert.equal(w2.keys.size, 4);
  assert.ok(
    [...w2.keys.keys()].every((k) => !/:(ip|global|email-seat):/.test(k)),
    "never a W1 window",
  );
  // The report's wait in the copy matches its window.
  assert.equal(t.LIMITS.reportPerIp.windowMs, 15 * 60_000);
  assert.match(REPORT_COPY.notices.limited, /15 minutes/);
});

test("§8 limiter: the arrival scope is its own per-address window, 60 per 10 minutes, failing closed", async () => {
  const upstash = fakeUpstash();
  const t = throttleModule(upstash.handle);
  const input = {
    env: LIMITER_ENV,
    fetch: upstash.handle,
    campaignId: "c1",
    scope: "arrival",
    ip: "203.0.113.9",
    email: null,
    intent: null,
  };
  for (let i = 0; i < 60; i++) {
    assert.equal((await t.checkThrottle(input)).kind, "allowed", `#${i + 1}`);
  }
  const limited = await t.checkThrottle(input);
  assert.equal(limited.kind, "limited");
  assert.ok(limited.retryAfterSeconds >= 1 && limited.retryAfterSeconds <= 600);
  const calls = upstash.calls.length;
  assert.equal((await t.checkThrottle(input)).kind, "limited");
  assert.equal(
    upstash.calls.length,
    calls,
    "known-limited answered in process",
  );
  const keys = [...upstash.keys.keys()];
  assert.equal(keys.length, 1);
  assert.match(keys[0], /^bf:wbn:local:c1:arrival-ip:[0-9a-f]{32}$/);
  assert.ok(!keys[0].includes("203.0.113.9"), "never the raw address");
  assert.deepEqual(upstash.calls[0][0], [
    "SET",
    keys[0],
    "0",
    "PX",
    "600000",
    "NX",
  ]);
  assert.equal(
    (await t.checkThrottle({ ...input, ip: "203.0.113.10" })).kind,
    "allowed",
  );
  assert.equal(
    (await t.checkThrottle({ ...input, env: {} })).kind,
    "unconfigured",
  );
  const broken = fakeUpstash({
    failWith: () => new Response("no", { status: 500 }),
  });
  assert.equal(
    (
      await throttleModule(broken.handle).checkThrottle({
        ...input,
        fetch: broken.handle,
      })
    ).kind,
    "unavailable",
  );
});

test("§10 limiter: the report's two scopes — per address (10) and campaign-wide (60) per 15 minutes, each in its own transaction", async () => {
  const upstash = fakeUpstash();
  const t = throttleModule(upstash.handle);
  const input = {
    env: LIMITER_ENV,
    fetch: upstash.handle,
    campaignId: "c1",
    scope: "report",
    ip: "198.51.100.7",
    email: null,
    intent: null,
  };
  for (let i = 0; i < 10; i++) {
    assert.equal((await t.checkThrottle(input)).kind, "allowed", `#${i + 1}`);
  }
  const limited = await t.checkThrottle(input);
  assert.equal(limited.kind, "limited");
  assert.ok(limited.retryAfterSeconds >= 1 && limited.retryAfterSeconds <= 900);
  const first = upstash.calls[0];
  assert.equal(first.length, 3, "the address's window alone");
  assert.match(first[0][1], /^bf:wbn:local:c1:report-ip:[0-9a-f]{32}$/);
  assert.equal(first[0][4], "900000");
  assert.ok(!first[0][1].includes("198.51.100.7"), "never the raw address");
  assert.deepEqual(
    [...upstash.keys.keys()],
    [first[0][1]],
    "the address's scope never counts against the campaign-wide window",
  );
  const fresh = fakeUpstash();
  const g = throttleModule(fresh.handle);
  const campaignWide = {
    ...input,
    fetch: fresh.handle,
    scope: "report-global",
    ip: null,
  };
  for (let i = 1; i <= 60; i++) {
    const decision = await g.checkThrottle(campaignWide);
    assert.equal(decision.kind, "allowed", `attempt ${i}`);
  }
  const over = await g.checkThrottle(campaignWide);
  assert.equal(over.kind, "limited");
  assert.ok(over.retryAfterSeconds >= 1 && over.retryAfterSeconds <= 900);
  assert.deepEqual(fresh.calls[0], [
    ["SET", "bf:wbn:local:c1:report-global:all", "0", "PX", "900000", "NX"],
    ["INCR", "bf:wbn:local:c1:report-global:all"],
    ["PTTL", "bf:wbn:local:c1:report-global:all"],
  ]);
  assert.deepEqual(
    [...fresh.keys.keys()],
    ["bf:wbn:local:c1:report-global:all"],
  );
  assert.equal(
    (await g.checkThrottle({ ...campaignWide, env: {} })).kind,
    "unconfigured",
  );
  const broken = fakeUpstash({
    failWith: () => new Response("no", { status: 500 }),
  });
  assert.equal(
    (
      await throttleModule(broken.handle).checkThrottle({
        ...campaignWide,
        fetch: broken.handle,
      })
    ).kind,
    "unavailable",
  );
});

// ── §9 the sign-up hook, validation.ts and handler.ts ───────────────────────

const NO_REQUEST = () => {
  throw new Error("no request expected");
};

function hookModule({ console: con, mocks } = {}) {
  return loader({ console: con, mocks })("lib/webinar-campaign/report-hook.ts");
}

test("§9 hook: skipped with no request when collection is off or misconfigured (logged by name), or for a test address", async () => {
  const log = capture();
  const h = hookModule({ console: log.console });
  assert.equal(h.REPORT_WRITE_BUDGET_MS, 1500);
  const base = {
    fetch: NO_REQUEST,
    campaignId: CID,
    email: EMAIL,
    source: "linkedin",
  };
  for (const env of [
    {},
    W1_ENV,
    { ...COLLECT_ENV, BF_REPORT_COLLECT: "off" },
    { ...COLLECT_ENV, BF_REPORT_COLLECT: "" },
  ]) {
    await h.recordAcceptedSignup({ ...base, env });
  }
  assert.deepEqual(log.lines, [], "off is silent");
  await h.recordAcceptedSignup({
    ...base,
    env: { ...COLLECT_ENV, BF_REPORT_SECRET: "weak-secret-value" },
  });
  assert.equal(log.lines.length, 1);
  assert.match(
    log.lines[0],
    /^\[report\] sign-up not recorded, not configured: BF_REPORT_SECRET/,
  );
  assert.ok(!log.lines[0].includes("weak-secret-value"));
  for (const email of [
    "ann+bf-e2e-run1@example.com",
    "ANN+BF-E2E-x@Example.com",
    " bob+bf-e2e-@example.org ",
  ]) {
    await h.recordAcceptedSignup({ ...base, env: COLLECT_ENV, email });
  }
  assert.equal(log.lines.length, 1, "test addresses are skipped silently");
});

test("§9 hook: records the pseudonymous person code and the source; plus aliases are people; no address leaves", async () => {
  const db = fakeReportDb();
  const log = capture();
  const h = hookModule({ console: log.console });
  const record = (email, source) =>
    h.recordAcceptedSignup({
      env: COLLECT_ENV,
      fetch: db.handle,
      campaignId: CID,
      email,
      source,
    });
  await record(" Ann@Example.com ", "instagram");
  await record("ann@example.com", "linkedin");
  await record("ann+news@example.com", "newsletter");
  await record("bob@example.com", "not-a-key");
  assert.equal(db.calls.length, 4);
  const [first, second, alias, bob] = db.calls;
  assert.equal(first.url, `${STORE_URL}/rest/v1/rpc/webinar_report_add_signup`);
  assert.deepEqual(first.body, {
    p_campaign: CID,
    p_person_code: expectedPersonCode("ann@example.com"),
    p_source: "instagram",
    p_registered: true,
  });
  assert.equal(second.body.p_person_code, first.body.p_person_code);
  assert.notEqual(alias.body.p_person_code, first.body.p_person_code);
  assert.equal(
    bob.body.p_source,
    "other",
    "an unknown key is recorded as other",
  );
  assert.equal(
    db.people.get(`${CID}|${first.body.p_person_code}`).firstSource,
    "instagram",
    "the first accepted source stays",
  );
  const everything =
    JSON.stringify(db.calls.map((c) => c.body)) + log.lines.join("\n");
  assert.ok(!everything.toLowerCase().includes("example."), "no address");
  assert.deepEqual(log.lines, []);
});

test("§9 hook budget: a hung fetch resolves within REPORT_WRITE_BUDGET_MS; failures answer at once; logs are fixed reasons", async () => {
  const log = capture();
  const h = hookModule({ console: log.console });
  const input = {
    env: COLLECT_ENV,
    campaignId: CID,
    email: "ann@example.com",
    source: "other",
  };
  const [, took] = await elapsedMs(() =>
    h.recordAcceptedSignup({ ...input, fetch: () => new Promise(() => {}) }),
  );
  assert.ok(
    took >= 1450 && took < 1500 + 250 + 1000,
    `a hung fetch resolved after ${Math.round(took)} ms`,
  );
  for (const fetch of [
    () => {
      throw new Error("sync boom");
    },
    () => Promise.reject(new TypeError("offline")),
    async () => new Response("x", { status: 500 }),
    async () => Response.json({ nope: 1 }),
  ]) {
    const [result, fast] = await elapsedMs(() =>
      h.recordAcceptedSignup({ ...input, fetch }),
    );
    assert.equal(result, undefined, "never throws, resolves to nothing");
    assert.ok(fast < 500, "a failure answers at once");
  }
  const text = log.lines.join("\n");
  assert.equal(log.lines.length, 5, text);
  assert.ok(
    log.lines.every((l) => l.startsWith("[report] add sign-up failed: ")),
    text,
  );
  for (const value of [
    "ann@",
    expectedPersonCode("ann@example.com"),
    SECRET,
    STORE_KEY,
    "sync boom",
    "offline",
  ]) {
    assert.ok(!text.includes(value), `a log line never holds ${value}`);
  }
});

test("§9 hook backstop: answers at budget + margin even if the store call never settles; throwing parts are contained", async () => {
  const log = capture();
  const input = {
    env: COLLECT_ENV,
    fetch: NO_REQUEST,
    campaignId: CID,
    email: "ann@example.com",
    source: "linkedin",
  };
  const stuck = hookModule({
    console: log.console,
    mocks: { "./report-store": { addSignup: () => new Promise(() => {}) } },
  });
  const [, took] = await elapsedMs(() => stuck.recordAcceptedSignup(input));
  assert.ok(
    took >= 1700 && took < 1500 + 250 + 1000,
    `backstop after ${Math.round(took)} ms`,
  );
  assert.deepEqual(log.lines, ["[report] add sign-up failed: budget exceeded"]);
  const rejecting = hookModule({
    console: log.console,
    mocks: {
      "./report-store": { addSignup: () => Promise.reject(new Error("x")) },
    },
  });
  await rejecting.recordAcceptedSignup(input);
  const throwing = hookModule({
    console: log.console,
    mocks: {
      "./report-crypto": {
        personCode: () => {
          throw new Error("boom");
        },
      },
    },
  });
  await throwing.recordAcceptedSignup(input);
  assert.equal(
    log.lines[log.lines.length - 1],
    "[report] sign-up hook failed: unexpected error",
  );
});

test("§9 concurrent recordAcceptedSignup calls: one write each, all resolve; the store keeps each person's first source", async () => {
  const db = fakeReportDb();
  const h = hookModule();
  const record = (email, source) =>
    h.recordAcceptedSignup({
      env: COLLECT_ENV,
      fetch: db.handle,
      campaignId: CID,
      email,
      source,
    });
  const results = await Promise.all([
    record("ann@example.com", "instagram"),
    record("ANN@example.com ", "linkedin"),
    record("bob@example.com", "facebook"),
    record("ann@example.com", "whatsapp"),
    record("bob@example.com", "meta_ads"),
    record("carol@example.org", "newsletter"),
  ]);
  assert.deepEqual(results, Array(6).fill(undefined));
  assert.equal(db.calls.length, 6);
  assert.equal(db.people.size, 3);
  const firstSource = (email) =>
    db.people.get(`${CID}|${expectedPersonCode(email)}`).firstSource;
  assert.equal(firstSource("ann@example.com"), "instagram");
  assert.equal(firstSource("bob@example.com"), "facebook");
  assert.equal(firstSource("carol@example.org"), "newsletter");
  const counts = db.summary(CID);
  assert.deepEqual(counts.registrations, {
    instagram: 1,
    facebook: 1,
    newsletter: 1,
  });
  assert.equal(counts.people, 3);
});

test("§9 validation: no source → exactly W1's submission; any string → a key or other; a non-string is refused", () => {
  const validation = L0("lib/webinar-campaign/validation.ts");
  const cfg = config.readCampaignConfig(BASE_ENV, DEF);
  assert.equal(cfg.kind, "ready");
  const campaign = cfg.campaign;
  const body = (overrides = {}) => ({
    intent: "seat",
    email: " Ann@Example.com ",
    first_name: "Ann",
    last_name: "",
    country: "",
    session: "",
    bf_trap: "",
    ...overrides,
  });
  const w1 = validation.parseSubmission(body(), campaign);
  assert.equal(w1.ok, true);
  assert.deepEqual(w1.submission, {
    intent: "seat",
    email: "Ann@Example.com",
    firstName: "Ann",
    lastName: null,
    country: null,
    sessionId: "main",
  });
  assert.equal("source" in w1.submission, false, "no source key at all");
  for (const [sent, expected] of [
    ["linkedin", "linkedin"],
    [" LinkedIn ", "linkedin"],
    ["META_ADS", "meta_ads"],
    ["linkedin_ads", "linkedin_ads"],
    ["newsletter", "newsletter"],
    ["other", "other"],
    ["unknown", "other"],
    ["", "other"],
    ["   ", "other"],
    ["linkedin ads", "other"],
    ["fb", "other"],
    ["__proto__", "other"],
    ["toString", "other"],
    ["x".repeat(3000), "other"],
  ]) {
    const parsed = validation.parseSubmission(body({ source: sent }), campaign);
    assert.equal(parsed.ok, true, sent);
    assert.equal(parsed.submission.source, expected, sent);
    assert.deepEqual(
      without(parsed.submission, "source"),
      w1.submission,
      "nothing else changes",
    );
  }
  for (const bad of [7, null, true, ["linkedin"], { k: 1 }]) {
    const parsed = validation.parseSubmission(body({ source: bad }), campaign);
    assert.equal(parsed.ok, false, JSON.stringify(bad));
    assert.equal(parsed.error, "invalid_request");
    assert.equal(parsed.field, "source");
  }
  const bot = validation.parseSubmission(
    body({ source: "linkedin", bf_trap: "x" }),
    campaign,
  );
  assert.deepEqual(
    [bot.error, bot.field],
    ["bot", null],
    "the trap still wins",
  );
  const stranger = validation.parseSubmission(
    body({ source: "linkedin", campaign: CID }),
    campaign,
  );
  assert.deepEqual(
    [stranger.error, stranger.field],
    ["invalid_request", "campaign"],
  );
});

const SIGNUP_URL = "http://localhost:3000/api/conversation";
const SEAT = {
  intent: "seat",
  email: EMAIL,
  first_name: "Ann",
  last_name: "",
  country: "",
  session: "",
  bf_trap: "",
};

function signupApi({ upstash, mailchimp, db, console: con, mocks } = {}) {
  const p = providers({ upstash, mailchimp, db });
  const h = loader({ fetch: p.fetch, console: con, mocks })(
    "lib/webinar-campaign/handler.ts",
  );
  const post = (
    payload,
    { env = ON_ENV, now = BEFORE, headers = {}, ip = "203.0.113.20" } = {},
  ) =>
    h
      .handleConversationPost(
        new Request(SIGNUP_URL, {
          method: "POST",
          headers: {
            host: "localhost:3000",
            origin: "http://localhost:3000",
            "content-type": "application/json",
            "x-real-ip": ip,
            ...headers,
          },
          body: JSON.stringify(payload),
        }),
        { env, now: () => at(now), fetch: p.fetch, definition: DEF },
      )
      .then(snap);
  return { ...p, h, post };
}

const W1_ANSWER_KEYS = [
  "ok",
  "accepted",
  "emailable",
  "intent",
  "session",
  "message",
];

test("§9 W1 sign-up unchanged: with or without a source, collection on or off — the same answer and the same provider calls", async () => {
  const runs = [];
  for (const env of [W1_ENV, ON_ENV]) {
    for (const source of [undefined, "linkedin_ads", "TikTok"]) {
      const api = signupApi();
      const payload = source === undefined ? SEAT : { ...SEAT, source };
      const out = await api.post(payload, { env });
      runs.push({ env, source, api, out });
    }
  }
  const first = runs[0];
  assert.equal(first.out.status, 200);
  assert.deepEqual(Object.keys(JSON.parse(first.out.body)), W1_ANSWER_KEYS);
  for (const run of runs) {
    const label = `${run.env === ON_ENV ? "on" : "off"} ${run.source}`;
    assert.deepEqual(answerOf(run.out), answerOf(first.out), label);
    assert.deepEqual(run.api.mailchimp.calls, first.api.mailchimp.calls, label);
    assert.deepEqual(run.api.upstash.calls, first.api.upstash.calls, label);
    assert.ok(
      !JSON.stringify(run.api.mailchimp.calls).includes("source"),
      "the source never reaches Mailchimp",
    );
    if (run.env === W1_ENV) {
      assert.equal(run.api.db.calls.length, 0, `${label}: no store request`);
    } else {
      assert.equal(run.api.db.calls.length, 1, label);
      const expected = run.source === "linkedin_ads" ? "linkedin_ads" : "other";
      assert.equal(run.api.db.calls[0].body.p_source, expected, label);
    }
  }
});

test("§9 handler: recorded at both accepted outcomes, after Mailchimp and before the answer; the same answer as collection off", async () => {
  const on = signupApi();
  const off = signupApi();
  const a = await on.post({ ...SEAT, source: "instagram" });
  const b = await off.post({ ...SEAT, source: "instagram" }, { env: W1_ENV });
  assert.equal(a.status, 200);
  assert.equal(JSON.parse(a.body).emailable, true);
  assert.deepEqual(answerOf(a), answerOf(b), "emailable: the very same answer");
  assert.deepEqual(on.mailchimp.calls, off.mailchimp.calls);
  assert.equal(off.db.calls.length, 0, "off: no store request");
  assert.equal(on.db.calls.length, 1);
  assert.equal(on.db.calls[0].fn, "webinar_report_add_signup");
  assert.deepEqual(on.db.calls[0].body, {
    p_campaign: CID,
    p_person_code: expectedPersonCode(EMAIL),
    p_source: "instagram",
    p_registered: true,
  });
  assert.equal(on.order[on.order.length - 1], "store", "the store comes last");
  assert.ok(
    !a.body.includes("instagram"),
    "the answer never echoes the source",
  );
  // The same person again via LinkedIn: the same neutral answer as the first
  // (W1 never reveals an earlier registration), recorded again, and the
  // store keeps Instagram.
  const again = await on.post({ ...SEAT, source: "linkedin" });
  assert.equal(again.body, a.body, "a repeat answers exactly like the first");
  assert.equal(on.db.calls.length, 2);
  assert.equal(on.db.people.size, 1);
  assert.equal([...on.db.people.values()][0].firstSource, "instagram");
  // Not emailable (a cleaned contact): recorded, the same answer as off.
  const HASH = createHashFor(EMAIL);
  const cleaned = () =>
    fakeMailchimp({ members: { [HASH]: { status: "cleaned", tags: [] } } });
  const on2 = signupApi({ mailchimp: cleaned() });
  const off2 = signupApi({ mailchimp: cleaned() });
  const c = await on2.post({ ...SEAT, source: "whatsapp" });
  const d = await off2.post({ ...SEAT, source: "whatsapp" }, { env: W1_ENV });
  assert.equal(c.status, 200);
  assert.equal(JSON.parse(c.body).emailable, false);
  assert.deepEqual(answerOf(c), answerOf(d), "not emailable: the same answer");
  assert.deepEqual(on2.mailchimp.calls, off2.mailchimp.calls);
  assert.equal(on2.db.calls.length, 1);
  assert.equal(on2.db.calls[0].body.p_source, "whatsapp");
  // Awaited: the store has answered before the sign-up answers.
  let answered = false;
  const slow = signupApi({
    db: fakeReportDb({
      fail: () =>
        new Promise((resolve) =>
          setTimeout(() => {
            answered = true;
            resolve(new Response(null, { status: 204 }));
          }, 40),
        ),
    }),
  });
  assert.equal((await slow.post({ ...SEAT, source: "facebook" })).status, 200);
  assert.equal(answered, true, "the hook is awaited before the 200");
});

test("§9 handler: no refusal records anything; a test address is accepted but never recorded", async () => {
  const api = signupApi();
  for (const [payload, options, status] of [
    [{ ...SEAT, source: "linkedin", email: "nope" }, {}, 400],
    [{ ...SEAT, source: "linkedin", bf_trap: "spam" }, {}, 400],
    [{ ...SEAT, source: 7 }, {}, 400],
    [{ ...SEAT, source: "linkedin" }, { now: START_MS }, 409],
    [
      { ...SEAT, source: "linkedin" },
      { headers: { origin: "https://evil.example" } },
      403,
    ],
    [
      { ...SEAT, source: "linkedin" },
      { headers: { "content-type": "text/plain" } },
      415,
    ],
    [
      { ...SEAT, source: "linkedin" },
      { env: { ...ON_ENV, BF_WEBINAR_STARTS_AT: "" } },
      404,
    ],
    [
      { ...SEAT, source: "linkedin" },
      { env: { ...ON_ENV, MAILCHIMP_API_KEY: "" } },
      503,
    ],
    [
      { ...SEAT, source: "linkedin" },
      { env: { ...BASE_ENV, ...MAILCHIMP_ENV, ...COLLECT_ENV } },
      503,
    ],
  ]) {
    const out = await api.post(payload, options);
    assert.equal(out.status, status, JSON.stringify(options));
  }
  assert.equal(api.db.calls.length, 0, "no refusal reached the store");
  const mailchimpRefusing = (detail) =>
    fakeMailchimp({
      fail: (m, p) =>
        p === "/members"
          ? Response.json(
              { title: "Invalid Resource", detail },
              { status: 400 },
            )
          : null,
    });
  for (const [mailchimp, status] of [
    [mailchimpRefusing("ann@example.com looks fake or invalid"), 400],
    [
      mailchimpRefusing(
        "x has signed up to a lot of lists very recently; we're not allowing more signups for now",
      ),
      429,
    ],
    [fakeMailchimp({ fail: () => new Response("down", { status: 500 }) }), 502],
  ]) {
    const one = signupApi({ mailchimp });
    assert.equal(
      (await one.post({ ...SEAT, source: "linkedin" })).status,
      status,
    );
    assert.equal(one.db.calls.length, 0, `nothing recorded for ${status}`);
  }
  const limited = signupApi();
  const statuses = [];
  for (let i = 0; i < 4; i++) {
    statuses.push((await limited.post({ ...SEAT, source: "facebook" })).status);
  }
  assert.deepEqual(statuses, [200, 200, 200, 429]);
  assert.equal(limited.db.calls.length, 3, "only the accepted three");
  const tester = signupApi();
  const res = await tester.post({
    ...SEAT,
    email: "ann+bf-e2e-run7@example.com",
    source: "linkedin",
  });
  assert.equal(res.status, 200);
  assert.equal(tester.db.calls.length, 0, "a test address is never recorded");
});

test("§9 handler: a store that hangs or fails adds at most the budget and changes nothing else; a throwing hook is contained", async () => {
  const on = signupApi({ db: fakeReportDb({ hang: true }) });
  const off = signupApi();
  const [a, tOn] = await elapsedMs(() =>
    on.post({ ...SEAT, source: "facebook" }),
  );
  const [b, tOff] = await elapsedMs(() =>
    off.post({ ...SEAT, source: "facebook" }, { env: W1_ENV }),
  );
  assert.deepEqual(answerOf(a), answerOf(b));
  assert.equal(a.status, 200);
  assert.ok(
    tOn - tOff < 1500 + 250 + 1000,
    `added ${Math.round(tOn - tOff)} ms`,
  );
  assert.deepEqual(on.mailchimp.calls, off.mailchimp.calls);
  const failing = signupApi({
    db: fakeReportDb({ fail: () => new Response("x", { status: 503 }) }),
  });
  const c = await failing.post({ ...SEAT, source: "facebook" });
  assert.deepEqual(answerOf(c), answerOf(b));
  for (const recordAcceptedSignup of [
    () => {
      throw new Error("sync");
    },
    () => Promise.reject(new Error("async")),
  ]) {
    const guarded = signupApi({
      mocks: { "./report-hook": { recordAcceptedSignup } },
    });
    const d = await guarded.post({ ...SEAT, source: "facebook" });
    assert.deepEqual(
      answerOf(d),
      answerOf(b),
      "a throwing hook never reaches the answer",
    );
  }
});

// ── §10 report-view.ts and the copy ─────────────────────────────────────────

test("§10 formatConversion: zero visits → em dash; rounding; above 100% allowed", () => {
  assert.equal(view.NO_CONVERSION, "—");
  assert.equal(view.formatConversion(0, 0), "—");
  assert.equal(view.formatConversion(5, 0), "—");
  assert.equal(view.formatConversion(0, 5), "0%");
  assert.equal(view.formatConversion(1, 2), "50%");
  assert.equal(view.formatConversion(1, 3), "33%");
  assert.equal(view.formatConversion(2, 3), "67%");
  assert.equal(view.formatConversion(1, 200), "1%");
  assert.equal(view.formatConversion(1, 201), "0%");
  assert.equal(view.formatConversion(3, 2), "150%");
  assert.equal(view.formatConversion(7, 1), "700%");
  assert.equal(view.formatCount(1204), "1,204");
  assert.equal(view.formatCount(0), "0");
});

const zeroes = () => Object.fromEntries(SOURCE_KEYS.map((k) => [k, 0]));
const countsOf = (visits, registrations) => ({
  visits: { ...zeroes(), ...visits },
  registrations: { ...zeroes(), ...registrations },
  people: Object.values(registrations).reduce((a, b) => a + b, 0),
  marker: "1.1.1.1",
});

test("§10 §11 table: all eight rows in order with their labels; the data oracle gives 2 visits, 1 Instagram registration, 50%", () => {
  const table = view.buildReportTable(
    countsOf({ instagram: 1, linkedin: 1 }, { instagram: 1 }),
  );
  assert.deepEqual(
    table.rows.map((r) => r.key),
    [...SOURCE_KEYS],
  );
  assert.deepEqual(
    table.rows.map((r) => r.label),
    [
      "LinkedIn",
      "Instagram",
      "Facebook",
      "WhatsApp",
      "Email newsletter",
      "Instagram & Facebook ads",
      "LinkedIn ads",
      "Other / unknown",
    ],
  );
  assert.deepEqual(table.rows[0], {
    key: "linkedin",
    label: "LinkedIn",
    visits: 1,
    registrations: 0,
    conversion: "0%",
  });
  assert.deepEqual(table.rows[1], {
    key: "instagram",
    label: "Instagram",
    visits: 1,
    registrations: 1,
    conversion: "100%",
  });
  for (const row of table.rows.slice(2)) {
    assert.deepEqual(
      [row.visits, row.registrations, row.conversion],
      [0, 0, "—"],
    );
  }
  assert.deepEqual(table.total, {
    visits: 2,
    registrations: 1,
    conversion: "50%",
  });
});

test("§10 §11 table: the total's conversion comes from the totals; zero visits; above 100%; the paid/organic split", () => {
  const weighted = view.buildReportTable(
    countsOf({ linkedin: 1, other: 99 }, { linkedin: 1 }),
  );
  assert.equal(weighted.rows[0].conversion, "100%");
  assert.equal(weighted.rows[7].conversion, "0%");
  assert.deepEqual(weighted.total, {
    visits: 100,
    registrations: 1,
    conversion: "1%",
  });
  const empty = view.buildReportTable(countsOf({}, {}));
  assert.deepEqual(empty.total, {
    visits: 0,
    registrations: 0,
    conversion: "—",
  });
  assert.ok(empty.rows.every((r) => r.conversion === "—"));
  const blocked = view.buildReportTable(
    countsOf({ whatsapp: 1 }, { whatsapp: 3, other: 1 }),
  );
  assert.equal(blocked.rows[3].conversion, "300%");
  assert.equal(blocked.rows[7].conversion, "—", "registrations, no visits");
  assert.deepEqual(blocked.total, {
    visits: 1,
    registrations: 4,
    conversion: "400%",
  });
  const paid = view.buildReportTable(
    countsOf(
      { linkedin: 4, linkedin_ads: 10, meta_ads: 3, instagram: 2 },
      { linkedin: 1, linkedin_ads: 5, instagram: 2 },
    ),
  );
  assert.deepEqual(
    paid.rows.filter((r) => r.visits > 0).map((r) => [r.key, r.conversion]),
    [
      ["linkedin", "25%"],
      ["instagram", "100%"],
      ["meta_ads", "0%"],
      ["linkedin_ads", "50%"],
    ],
  );
  assert.deepEqual(paid.total, {
    visits: 19,
    registrations: 8,
    conversion: "42%",
  });
});

test("§10 tracked link views: seven, in the table's order, each deriving its own row", () => {
  const links = view.trackedLinkViews(`${SITE}/`);
  assert.deepEqual(
    links.map((l) => [l.key, l.label, l.url]),
    [
      [
        "linkedin",
        "LinkedIn",
        `${SITE}/conversation?utm_source=linkedin&utm_medium=social`,
      ],
      [
        "instagram",
        "Instagram",
        `${SITE}/conversation?utm_source=instagram&utm_medium=social`,
      ],
      [
        "facebook",
        "Facebook",
        `${SITE}/conversation?utm_source=facebook&utm_medium=social`,
      ],
      [
        "whatsapp",
        "WhatsApp",
        `${SITE}/conversation?utm_source=whatsapp&utm_medium=social`,
      ],
      [
        "newsletter",
        "Email newsletter",
        `${SITE}/conversation?utm_source=newsletter&utm_medium=email`,
      ],
      [
        "meta_ads",
        "Instagram & Facebook ads",
        `${SITE}/conversation?utm_source=meta&utm_medium=paid`,
      ],
      [
        "linkedin_ads",
        "LinkedIn ads",
        `${SITE}/conversation?utm_source=linkedin&utm_medium=paid`,
      ],
    ],
  );
  for (const link of links) {
    assert.equal(
      attribution.deriveSource(new URL(link.url).search, ""),
      link.key,
    );
  }
});

test("§10 notices: fixed codes only, per page state; anything else shows nothing", () => {
  const signedOut = [
    "wrong",
    "limited",
    "unavailable",
    "signed-out",
    "expired",
  ];
  const signedIn = ["limited", "unavailable", "reset-done"];
  for (const code of view.REPORT_NOTICE_CODES) {
    assert.equal(
      view.reportNotice(code, false) !== null,
      signedOut.includes(code),
      `signed out ${code}`,
    );
    assert.equal(
      view.reportNotice(code, true) !== null,
      signedIn.includes(code),
      `signed in ${code}`,
    );
  }
  assert.deepEqual(view.reportNotice("wrong", false), {
    code: "wrong",
    tone: "error",
    text: REPORT_COPY.notices.wrong,
  });
  assert.deepEqual(view.reportNotice("reset-done", true), {
    code: "reset-done",
    tone: "success",
    text: REPORT_COPY.notices.resetDone,
  });
  for (const junk of [
    null,
    undefined,
    "",
    "WRONG",
    " wrong",
    "<script>alert(1)</script>",
    ["wrong"],
    "constructor",
    "__proto__",
    "toString",
  ]) {
    assert.equal(view.reportNotice(junk, false), null, String(junk));
    assert.equal(view.reportNotice(junk, true), null, String(junk));
    assert.equal(view.startAgainNotice(junk), null, String(junk));
  }
  assert.deepEqual(
    view.START_AGAIN_NOTICE_CODES.map((c) => view.startAgainNotice(c).text),
    [
      REPORT_COPY.startAgainNotices.stale,
      REPORT_COPY.startAgainNotices.wrong,
      REPORT_COPY.startAgainNotices.confirm,
      REPORT_COPY.startAgainNotices.failed,
    ],
  );
  assert.equal(view.startAgainNotice("reset-done"), null);
});

test("§10 start-again summary: singular and plural counts with the title; session and data lines", () => {
  assert.equal(
    view.startAgainSummary("Talk", {
      visits: 1,
      registrations: 1,
      conversion: "100%",
    }),
    "The 1 visit and 1 registration recorded for “Talk” will be permanently deleted.",
  );
  assert.equal(
    view.startAgainSummary("Talk", {
      visits: 1204,
      registrations: 0,
      conversion: "0%",
    }),
    "The 1,204 visits and 0 registrations recorded for “Talk” will be permanently deleted.",
  );
  assert.equal(
    view.dataFromLine(`${REF}.supabase.co`),
    `Data from ${REF}.supabase.co`,
  );
  assert.deepEqual(view.sessionLines(config.readCampaignConfig({}, DEF)), []);
  assert.deepEqual(
    view.sessionLines(config.readCampaignConfig(BASE_ENV, DEF)),
    ["Wednesday 27 January 2027 · 19:00 SAST"],
  );
});

test("§10 copy: webinar-report.md mirrors report-copy.ts word for word (two levels, strings only), is approved, and names every string changed since", () => {
  const md = readFileSync(
    new URL("docs/content/page-copy/webinar-report.md", ROOT),
    "utf8",
  ).replace(/\r\n/g, "\n");
  // The owner approved the report's words on 1 December 2026.
  assert.match(md, /^\*\*STATUS: APPROVED\b/m);
  const blocks = new Map();
  const re = /^#{3,4} ([a-zA-Z_]+\.[a-zA-Z_]+)\n\n((?:(?:> |- ).*\n?)+)/gm;
  let m;
  while ((m = re.exec(md))) {
    const lines = m[2].trim().split("\n");
    blocks.set(
      m[1],
      lines[0].startsWith("- ")
        ? lines.map((l) => l.slice(2))
        : lines.map((l) => l.replace(/^> ?/, "")).join("\n"),
    );
  }
  const expected = new Map();
  for (const [group, strings] of Object.entries(REPORT_COPY)) {
    for (const [key, value] of Object.entries(strings)) {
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
  assert.deepEqual(Object.keys(REPORT_COPY.rows), [...SOURCE_KEYS]);
  // The approval note names each string changed after the owner's approval
  // (as report-copy.ts says it does), and every name is a real string.
  const status = md
    .split("\n\n")
    .find((paragraph) => paragraph.startsWith("**STATUS:"));
  const named = [...status.matchAll(/`([a-zA-Z_]+\.[a-zA-Z_]+)`/g)].map(
    (match) => match[1],
  );
  for (const key of named) assert.ok(expected.has(key), `${key} is a string`);
  for (const key of [
    "loadFailed.body",
    "startAgainNotices.failed",
    "counting.on",
    "counting.off",
  ]) {
    assert.ok(named.includes(key), `${key}: changed since approval, named`);
  }
});

// ── §10 report-handlers.ts ──────────────────────────────────────────────────

/**
 * One fake world: the handlers module, its deps and every outbound call.
 * `definition: null` leaves the definition out, so the handlers use CAMPAIGN.
 */
function reportWorld({
  env = REPORT_ENV,
  db = storeAnswers(),
  upstash = fakeUpstash(),
  definition = DEF,
  now = NOW,
  mocks = {},
} = {}) {
  const p = providers({ upstash, db });
  const log = capture();
  const H = loader({ env, console: log.console, mocks })(
    "lib/webinar-campaign/report-handlers.ts",
  );
  const deps = {
    env,
    now: () => now,
    fetch: p.fetch,
    ...(definition === null ? {} : { definition }),
  };
  return { ...p, H, deps, log };
}

function formRequest(
  path,
  body,
  {
    origin = SITE,
    host = HOST,
    fetchSite = "same-origin",
    contentType = "application/x-www-form-urlencoded",
    cookie,
    ip = "203.0.113.7",
    headers = {},
  } = {},
) {
  const h = new Headers({ host, "x-real-ip": ip, ...headers });
  if (origin !== null) h.set("origin", origin);
  if (fetchSite !== null) h.set("sec-fetch-site", fetchSite);
  if (contentType !== null) h.set("content-type", contentType);
  if (cookie !== undefined) h.set("cookie", cookie);
  const init = { method: "POST", headers: h };
  if (body !== undefined) {
    init.body = body;
    if (body instanceof ReadableStream) init.duplex = "half";
  }
  return new Request(`${SITE}${path}`, init);
}

const form = (fields) => new URLSearchParams(fields).toString();

function assertPrivate(out) {
  assert.equal(header(out, "cache-control"), "private, no-store", out.status);
  assert.equal(header(out, "x-robots-tag"), "noindex, nofollow", out.status);
}

function assertRedirect(out, location) {
  assert.equal(out.status, 303);
  assert.equal(out.location, location);
  assert.equal(out.body, "");
  assertPrivate(out);
}

const login = (w, body, options) =>
  w.H.handleReportLogin(
    formRequest("/report/login", body, options),
    w.deps,
  ).then(snap);
const reset = (w, body, options) =>
  w.H.handleReportReset(
    formRequest("/report/reset", body, options),
    w.deps,
  ).then(snap);
const logout = (w, options) =>
  snap(
    w.H.handleReportLogout(
      formRequest("/report/logout", "", { cookie: cookieHeader(), ...options }),
    ),
  );
const RESET_FIELDS = {
  confirm: "yes",
  password: PASSWORD,
  campaign: CID,
  marker: MARKER,
};
/** The report's campaign-wide password-attempt window (no address in it). */
const REPORT_GLOBAL_KEY = `bf:wbn:local:${CID}:report-global:all`;
const REPORT_IP_KEY = new RegExp(
  `^bf:wbn:local:${CID}:report-ip:[0-9a-f]{32}$`,
);

test("§10 login ok: 303 /report with a Secure HttpOnly /report session cookie that verifies; the store is never read", async () => {
  const w = reportWorld();
  const res = await login(w, form({ password: `  ${PASSWORD} ` }));
  assertRedirect(res, "/report");
  assert.equal(res.setCookie.length, 1);
  const cookie = res.setCookie[0];
  assert.match(
    cookie,
    /^bf_report_session=v1\.\d+\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}; Path=\/report; Max-Age=28800; HttpOnly; Secure; SameSite=Lax$/,
  );
  const token = cookie.slice("bf_report_session=".length, cookie.indexOf(";"));
  assert.equal(reportCrypto.verifySession(SECRET, PASSWORD, token, NOW), true);
  assert.equal(
    reportCrypto.verifySession(
      SECRET,
      PASSWORD,
      token,
      new Date(NOW.getTime() + 8 * HOUR),
    ),
    false,
    "expires after 8 h",
  );
  assert.equal(
    w.upstash.calls.length,
    2,
    "two limiter transactions: the address's window, then the campaign's",
  );
  const counted = w.upstash.calls.map((commands) =>
    commands.filter(([op]) => op === "INCR").map(([, key]) => key),
  );
  assert.equal(counted[0].length, 1);
  assert.match(counted[0][0], REPORT_IP_KEY);
  assert.deepEqual(counted[1], [REPORT_GLOBAL_KEY]);
  for (const commands of w.upstash.calls) {
    assert.equal(commands[0][4], "900000", "15-minute windows");
  }
  assert.equal(w.db.calls.length, 0, "sign-in never reads the store");
});

test("§10 login: a wrong, empty, missing or doubled password → 303 /report?m=wrong, no cookie, nothing echoed", async () => {
  const w = reportWorld();
  for (const body of [
    form({ password: "not the password at all" }),
    form({ password: "" }),
    form({ other: "x" }),
    "",
    `password=${encodeURIComponent(PASSWORD)}&password=${encodeURIComponent(PASSWORD)}`,
  ]) {
    const res = await login(w, body);
    assertRedirect(res, "/report?m=wrong");
    assert.deepEqual(res.setCookie, []);
    assert.ok(!JSON.stringify(res).includes("not the password"));
  }
  assert.equal(w.db.calls.length, 0);
});

test("§10 login limited: the 11th attempt in 15 minutes → /report?m=limited even with the right password", async () => {
  const w = reportWorld();
  for (let i = 0; i < 10; i++) {
    assertRedirect(
      await login(w, form({ password: `wrong password ${i}` })),
      "/report?m=wrong",
    );
  }
  const limited = await login(w, form({ password: PASSWORD }));
  assertRedirect(limited, "/report?m=limited");
  assert.deepEqual(limited.setCookie, []);
  const calls = w.upstash.calls.length;
  assertRedirect(
    await login(w, form({ password: PASSWORD })),
    "/report?m=limited",
  );
  assert.equal(w.upstash.calls.length, calls, "known-limited: no new call");
  const other = await login(w, form({ password: PASSWORD }), {
    ip: "198.51.100.9",
  });
  assertRedirect(other, "/report");
  assert.equal(other.setCookie.length, 1, "another address is not limited");
});

test("§10 login unavailable: the limiter down, erroring or unconfigured → /report?m=unavailable (fail closed)", async () => {
  const down = reportWorld({
    upstash: fakeUpstash({
      failWith: () => new Response("x", { status: 500 }),
    }),
  });
  assertRedirect(
    await login(down, form({ password: PASSWORD })),
    "/report?m=unavailable",
  );
  const erroring = reportWorld({
    upstash: fakeUpstash({
      failWith: (commands) =>
        Response.json(commands.map(() => ({ error: "ERR" }))),
    }),
  });
  assertRedirect(
    await login(erroring, form({ password: PASSWORD })),
    "/report?m=unavailable",
  );
  const unconfigured = reportWorld({
    env: without(REPORT_ENV, "UPSTASH_REDIS_REST_URL"),
  });
  const res = await login(unconfigured, form({ password: PASSWORD }));
  assertRedirect(res, "/report?m=unavailable");
  assert.deepEqual(res.setCookie, []);
  assert.equal(
    unconfigured.upstash.calls.length + unconfigured.db.calls.length,
    0,
  );
  assert.ok(
    unconfigured.log.lines.some((l) =>
      l.includes("UPSTASH_REDIS_REST_URL or UPSTASH_REDIS_REST_TOKEN"),
    ),
  );
});

test("§10 limits in two steps: a client past its own window never moves the campaign-wide count; the operator still signs in from another address", async () => {
  const w = reportWorld();
  const attacker = { ip: "203.0.113.7" };
  // 75 wrong passwords at once from one address.
  const burst = await Promise.all(
    Array.from({ length: 75 }, (_, i) =>
      login(w, form({ password: `wrong password ${i}` }), attacker),
    ),
  );
  const landed = (location) =>
    burst.filter((out) => out.location === location).length;
  assert.equal(landed("/report?m=wrong"), 10, "its own window: 10 attempts");
  assert.equal(landed("/report?m=limited"), 65);
  assert.equal(
    windowCount(w.upstash, REPORT_GLOBAL_KEY),
    10,
    "only the attempts its own window allowed reach the campaign's window",
  );
  // More, one after another, by sign-in and by reset: still 10.
  for (let i = 0; i < 20; i++) {
    assertRedirect(
      await login(w, form({ password: `again ${i} wrong password` }), attacker),
      "/report?m=limited",
    );
  }
  assertRedirect(
    await reset(w, form(RESET_FIELDS), { cookie: cookieHeader(), ...attacker }),
    "/report?m=limited",
  );
  assert.equal(windowCount(w.upstash, REPORT_GLOBAL_KEY), 10);
  assert.equal(w.db.calls.length, 0, "nothing read or deleted");
  // Other server instances (no in-process memory of the limit) share the
  // limiter: each one asks it, the address's own window refuses, and the
  // campaign-wide count still does not move.
  const attackerKey = [...w.upstash.keys.keys()].find((key) =>
    REPORT_IP_KEY.test(key),
  );
  const asked = windowCount(w.upstash, attackerKey);
  for (let i = 1; i <= 5; i++) {
    const instance = reportWorld({ upstash: w.upstash, db: w.db });
    assertRedirect(
      await login(
        instance,
        form({ password: `fresh ${i} wrong password` }),
        attacker,
      ),
      "/report?m=limited",
    );
  }
  assert.equal(windowCount(w.upstash, attackerKey), asked + 5, "each asked");
  assert.equal(windowCount(w.upstash, REPORT_GLOBAL_KEY), 10);
  // The operator, from another address, signs in and can start again.
  const operator = { ip: "198.51.100.20" };
  const signedIn = await login(w, form({ password: PASSWORD }), operator);
  assertRedirect(signedIn, "/report");
  assert.equal(signedIn.setCookie.length, 1);
  assertRedirect(
    await reset(w, form(RESET_FIELDS), { cookie: cookieHeader(), ...operator }),
    "/report?m=reset-done",
  );
  assert.equal(windowCount(w.upstash, REPORT_GLOBAL_KEY), 12);
});

test("§10 limits: the campaign-wide window still caps password attempts at 60 per 15 minutes (a lockout needs six addresses); either step failing fails closed", async () => {
  const w = reportWorld();
  for (let a = 1; a <= 6; a++) {
    for (let i = 0; i < 10; i++) {
      assertRedirect(
        await login(w, form({ password: `wrong ${a}.${i} password` }), {
          ip: `192.0.2.${a}`,
        }),
        "/report?m=wrong",
      );
    }
  }
  assert.equal(windowCount(w.upstash, REPORT_GLOBAL_KEY), 60);
  for (const ip of ["192.0.2.7", "198.51.100.20"]) {
    const res = await login(w, form({ password: PASSWORD }), { ip });
    assertRedirect(res, "/report?m=limited");
    assert.deepEqual(res.setCookie, [], ip);
  }
  // Either step failing on its own: nothing gets past it. The campaign-wide
  // step after the address allowed the attempt, or the address's own step
  // even though the campaign-wide window would allow it (then never asked).
  for (const [label, failure] of [
    ["HTTP 500", () => new Response("no", { status: 500 })],
    [
      "a command error",
      (commands) => Response.json(commands.map(() => ({ error: "ERR" }))),
    ],
    [
      "a network error",
      () => {
        throw new TypeError("fetch failed");
      },
    ],
  ]) {
    const broken = reportWorld({
      upstash: upstashFailingOn(/:report-global:all$/, failure),
    });
    const res = await login(broken, form({ password: PASSWORD }));
    assertRedirect(res, "/report?m=unavailable");
    assert.deepEqual(res.setCookie, [], label);
    assertRedirect(
      await reset(broken, form(RESET_FIELDS), { cookie: cookieHeader() }),
      "/report?m=unavailable",
    );
    assert.equal(broken.upstash.failed.length, 2, `${label}: asked twice`);
    assert.equal(broken.upstash.calls.length, 2, `${label}: after its own`);
    assert.equal(broken.db.calls.length, 0, `${label}: nothing deleted`);
    const first = reportWorld({
      upstash: upstashFailingOn(/:report-ip:/, failure),
    });
    const refused = await login(first, form({ password: PASSWORD }));
    assertRedirect(refused, "/report?m=unavailable");
    assert.deepEqual(refused.setCookie, [], `${label} (address)`);
    assertRedirect(
      await reset(first, form(RESET_FIELDS), { cookie: cookieHeader() }),
      "/report?m=unavailable",
    );
    assert.equal(first.upstash.failed.length, 2, `${label}: the address`);
    assert.equal(first.upstash.calls.length, 0, `${label}: never the campaign`);
    assert.equal(first.db.calls.length, 0, `${label}: nothing deleted`);
  }
});

test("§10 login: a foreign origin, cross-site, no Origin or a null Origin → 403 text, nothing else runs", async () => {
  const w = reportWorld();
  for (const options of [
    { origin: "https://evil.example" },
    { origin: "https://evil.example", host: "evil.example" },
    { fetchSite: "cross-site" },
    { fetchSite: "same-site" },
    { origin: null },
    { origin: "null" },
    { origin: `${SITE}/path` },
    { origin: "http://www.bouncing-forward.com" },
  ]) {
    const res = await login(w, form({ password: PASSWORD }), options);
    assert.equal(res.status, 403, JSON.stringify(options));
    assert.equal(res.body, REPORT_COPY.responses.forbidden);
    assert.equal(header(res, "content-type"), "text/plain; charset=utf-8");
    assertPrivate(res);
    assert.deepEqual(res.setCookie, []);
  }
  assert.equal(w.upstash.calls.length + w.db.calls.length, 0);
});

test("§10 login: a wrong type → 415; oversize (declared, received, chunked) or bad UTF-8 → 400", async () => {
  const w = reportWorld();
  for (const contentType of [
    "application/json",
    "multipart/form-data; boundary=x",
    "text/plain",
    null,
  ]) {
    const res = await login(w, form({ password: PASSWORD }), { contentType });
    assert.equal(res.status, 415, String(contentType));
    assert.equal(res.body, REPORT_COPY.responses.unsupportedMediaType);
    assertPrivate(res);
  }
  assertRedirect(
    await login(w, form({ password: PASSWORD }), {
      contentType: "Application/X-WWW-Form-URLEncoded; charset=UTF-8",
    }),
    "/report",
  );
  // 8,192 bytes holds any password the setting allows (see the test below).
  assert.equal(w.H.MAX_FORM_BYTES, 8192);
  const oversize = await login(
    w,
    form({ password: PASSWORD, pad: "x".repeat(8192) }),
  );
  assert.equal(oversize.status, 400);
  assert.equal(oversize.body, REPORT_COPY.responses.invalidRequest);
  assertPrivate(oversize);
  const exact = `a=${"x".repeat(8190)}`;
  assert.equal(Buffer.byteLength(exact), 8192);
  assertRedirect(await login(w, exact), "/report?m=wrong");
  const oneOver = await login(w, `a=${"x".repeat(8191)}`);
  assert.equal(oneOver.status, 400, "8,193 bytes");
  for (const declared of ["8193", "99999", "12abc"]) {
    const res = await login(w, form({ password: PASSWORD }), {
      headers: { "content-length": declared },
    });
    assert.equal(res.status, 400, declared);
  }
  const chunk = new TextEncoder().encode("x".repeat(1000));
  let sent = 0;
  const stream = new ReadableStream({
    pull(controller) {
      sent++;
      controller.enqueue(chunk);
      if (sent >= 20) controller.close();
    },
  });
  const chunked = await login(w, stream);
  assert.equal(chunked.status, 400);
  assert.ok(sent < 20, `stopped reading early (${sent} of 20 chunks)`);
  const badUtf8 = await login(w, new Uint8Array([0x70, 0x3d, 0xff, 0xfe]));
  assert.equal(badUtf8.status, 400);
  assert.equal(w.db.calls.length, 0);
});

test("§10 login with the report switched off → 303 /report; no limiter or store call; problems logged by name only", async () => {
  for (const missing of [
    "BF_REPORT_PASSWORD",
    "BF_REPORT_SECRET",
    "NEXT_PUBLIC_SUPABASE_URL",
    "SUPABASE_SECRET_KEY",
  ]) {
    const w = reportWorld({ env: without(REPORT_ENV, missing) });
    const res = await login(w, form({ password: PASSWORD }));
    assertRedirect(res, "/report");
    assert.deepEqual(res.setCookie, []);
    assert.equal(w.upstash.calls.length + w.db.calls.length, 0, missing);
    assert.ok(
      w.log.lines.some((l) => l.includes(missing)),
      missing,
    );
  }
  const weak = reportWorld({
    env: { ...REPORT_ENV, BF_REPORT_PASSWORD: "weakpw-123" },
  });
  assertRedirect(
    await login(weak, form({ password: "weakpw-123" })),
    "/report",
  );
  assert.ok(!weak.log.lines.join("\n").includes("weakpw-123"));
});

test("§10 the longest password the setting allows still signs in (256 characters, ASCII or two-byte)", async () => {
  for (const password of [
    "p".repeat(256),
    "é".repeat(256),
    "%&+=".repeat(64),
  ]) {
    assert.equal(
      settings.readReportAccess({ ...REPORT_ENV, BF_REPORT_PASSWORD: password })
        .kind,
      "ready",
    );
    const w = reportWorld({
      env: { ...REPORT_ENV, BF_REPORT_PASSWORD: password },
    });
    const res = await login(w, form({ password }));
    assertRedirect(res, "/report");
    assert.equal(res.setCookie.length, 1);
  }
});

test("§10 any password the setting allows signs in and resets: 256 three-byte characters (U+2019) fit the form limit", async () => {
  // Formerly a DEFECT: report-settings.ts accepts 12–256 UTF-16 code units
  // of any non-control character, but the form limit was 2,048 bytes.
  // Percent-encoded, a three-byte character (U+2019, most CJK) takes 9
  // bytes, so 256 of them make a 2,313-byte sign-in form, and every sign-in
  // answered 400: the report could never be opened with that setting.
  const password = "’".repeat(256);
  assert.equal(password.length, 256);
  assert.equal(
    settings.readReportAccess({ ...REPORT_ENV, BF_REPORT_PASSWORD: password })
      .kind,
    "ready",
  );
  const body = form({ password });
  assert.equal(Buffer.byteLength(body), 2313, "over the old 2,048 bytes");
  const w = reportWorld({
    env: { ...REPORT_ENV, BF_REPORT_PASSWORD: password },
  });
  const signedIn = await login(w, body);
  assertRedirect(signedIn, "/report");
  assert.equal(signedIn.setCookie.length, 1);
  const cookie = signedIn.setCookie[0];
  const token = cookie.slice("bf_report_session=".length, cookie.indexOf(";"));
  assert.equal(reportCrypto.verifySession(SECRET, password, token, NOW), true);
  // The reset form carries the same password with its other fields.
  assertRedirect(
    await reset(w, form({ ...RESET_FIELDS, password }), {
      cookie: cookieHeader(token),
    }),
    "/report?m=reset-done",
  );
  assert.deepEqual(
    w.db.calls.map((c) => c.fn),
    ["webinar_report_reset"],
  );
  // Four-byte characters count as two units: 128 emoji are 256.
  const emoji = "😀".repeat(128);
  assert.equal(
    settings.readReportAccess({ ...REPORT_ENV, BF_REPORT_PASSWORD: emoji })
      .kind,
    "ready",
  );
  const astral = reportWorld({
    env: { ...REPORT_ENV, BF_REPORT_PASSWORD: emoji },
  });
  const viaEmoji = await login(astral, form({ password: emoji }));
  assertRedirect(viaEmoji, "/report");
  assert.equal(viaEmoji.setCookie.length, 1);
  // The largest reset form any valid password can make (the longest
  // campaign id and marker the SQL allows) still fits.
  const nines = "9".repeat(19);
  const worst = form({
    confirm: "yes",
    password,
    campaign: "a".repeat(100),
    marker: `${nines}.${nines}.${nines}.${nines}`,
  });
  assert.ok(
    Buffer.byteLength(worst) <= w.H.MAX_FORM_BYTES,
    `${Buffer.byteLength(worst)} bytes`,
  );
});

test("§10 logout → 303 /report?m=signed-out clearing the cookie; foreign → 403; the body is never read", async () => {
  const w = reportWorld();
  const res = await snap(
    w.H.handleReportLogout(
      formRequest("/report/logout", "", { cookie: cookieHeader() }),
    ),
  );
  assertRedirect(res, "/report?m=signed-out");
  assert.deepEqual(res.setCookie, [
    "bf_report_session=; Path=/report; Max-Age=0; HttpOnly; Secure; SameSite=Lax",
  ]);
  assertRedirect(
    await snap(
      w.H.handleReportLogout(
        formRequest("/report/logout", undefined, { contentType: null }),
      ),
    ),
    "/report?m=signed-out",
  );
  const foreign = await snap(
    w.H.handleReportLogout(
      formRequest("/report/logout", "", { origin: "https://evil.example" }),
    ),
  );
  assert.equal(foreign.status, 403);
  assert.deepEqual(foreign.setCookie, []);
  assertPrivate(foreign);
  assert.equal(w.upstash.calls.length + w.db.calls.length, 0);
});

test("§10 other methods → 405 Allow: POST, private", async () => {
  const w = reportWorld();
  const res = await snap(w.H.handleReportOtherMethod());
  assert.equal(res.status, 405);
  assert.equal(header(res, "allow"), "POST");
  assert.equal(res.body, REPORT_COPY.responses.methodNotAllowed);
  assertPrivate(res);
});

test("§10 reset ok: the server's campaign and the shown marker → one RPC → 303 /report?m=reset-done", async () => {
  const w = reportWorld();
  const res = await reset(w, form(RESET_FIELDS), { cookie: cookieHeader() });
  assertRedirect(res, "/report?m=reset-done");
  assert.deepEqual(res.setCookie, []);
  assert.equal(w.upstash.calls.length, 2, "the two limit steps");
  assert.match(w.upstash.calls[0][1][1], REPORT_IP_KEY);
  assert.equal(w.upstash.calls[1][1][1], REPORT_GLOBAL_KEY);
  assert.deepEqual(
    w.db.calls.map((c) => [c.fn, c.body]),
    [["webinar_report_reset", { p_campaign: CID, p_marker: MARKER }]],
  );
  assert.equal(w.db.calls[0].init.headers.apikey, STORE_KEY);
  assert.deepEqual(w.log.lines, ["[report] reset done"], "a fixed line");
});

test("§10 reset stale: the store says the period changed → /report/start-again?m=stale", async () => {
  const w = reportWorld({ db: storeAnswers({ reset: { result: "stale" } }) });
  const res = await reset(w, form(RESET_FIELDS), { cookie: cookieHeader() });
  assertRedirect(res, "/report/start-again?m=stale");
  assert.equal(w.db.calls.length, 1);
});

test("§10 reset: a wrong, missing or doubled password → ?m=wrong, nothing deleted", async () => {
  const w = reportWorld();
  for (const fields of [
    { ...RESET_FIELDS, password: "not the right password" },
    without(RESET_FIELDS, "password"),
  ]) {
    const res = await reset(w, form(fields), { cookie: cookieHeader() });
    assertRedirect(res, "/report/start-again?m=wrong");
  }
  const twice = `${form(RESET_FIELDS)}&password=${encodeURIComponent(PASSWORD)}`;
  assertRedirect(
    await reset(w, twice, { cookie: cookieHeader() }),
    "/report/start-again?m=wrong",
  );
  assert.equal(w.db.calls.length, 0);
});

test("§10 reset: a missing or wrong confirm → ?m=confirm (before the password), nothing deleted", async () => {
  const w = reportWorld();
  for (const confirm of [undefined, "", "no", "YES", "on"]) {
    const fields = { ...RESET_FIELDS, password: "wrong password too" };
    if (confirm === undefined) delete fields.confirm;
    else fields.confirm = confirm;
    const res = await reset(w, form(fields), { cookie: cookieHeader() });
    assertRedirect(res, "/report/start-again?m=confirm");
  }
  assert.equal(w.db.calls.length, 0);
});

test("§10 reset: an old, missing or altered campaign, or a malformed marker → ?m=stale with no store call", async () => {
  const w = reportWorld();
  let n = 0;
  for (const patch of [
    { campaign: "webinar-2026-12-04" },
    { campaign: "" },
    { campaign: CID.toUpperCase() },
    { campaign: ` ${CID}` },
    { marker: "1.2.3" },
    { marker: "" },
    { marker: "1.2.3.4.5" },
    { marker: "12345678901234567890.1.1.1" },
    { marker: "a.b.c.d" },
  ]) {
    n += 1;
    const res = await reset(w, form({ ...RESET_FIELDS, ...patch }), {
      cookie: cookieHeader(),
      ip: `198.51.100.${n}`,
    });
    assertRedirect(res, "/report/start-again?m=stale");
  }
  assertRedirect(
    await reset(w, form(without(RESET_FIELDS, "campaign")), {
      cookie: cookieHeader(),
      ip: "192.0.2.1",
    }),
    "/report/start-again?m=stale",
  );
  assert.equal(w.db.calls.length, 0);
});

test("§10 reset: an expired, tampered, foreign-password or missing session → /report?m=expired before the limiter or the store", async () => {
  const w = reportWorld();
  const token = sessionToken();
  const flipped = token.slice(0, -1) + (token.endsWith("A") ? "B" : "A");
  for (const cookie of [
    undefined,
    "",
    "other=1",
    cookieHeader(sessionToken(new Date(NOW.getTime() - 8 * HOUR - 1))),
    cookieHeader(flipped),
    cookieHeader(
      token.replace(/^v1\.(\d+)/, (_, ms) => `v1.${Number(ms) + 1}`),
    ),
    cookieHeader(sessionToken(NOW, "a different report password")),
    cookieHeader(sessionToken(NOW, PASSWORD, SECRET2)),
    `${reportCrypto.SESSION_COOKIE}="${token}"`,
  ]) {
    const res = await reset(w, form(RESET_FIELDS), { cookie });
    assertRedirect(res, "/report?m=expired");
  }
  assert.equal(w.upstash.calls.length + w.db.calls.length, 0);
  // A planted invalid cookie cannot hide the real one.
  const both = `${reportCrypto.SESSION_COOKIE}=${flipped}; theme=x; ${reportCrypto.SESSION_COOKIE}=${token}`;
  assertRedirect(
    await reset(w, form(RESET_FIELDS), { cookie: both }),
    "/report?m=reset-done",
  );
});

test("§10 reset: a store failure (HTTP 500, network error, bad body) → ?m=failed with a fixed log line", async () => {
  for (const db of [
    storeAnswers({ status: 500 }),
    storeAnswers({ throws: true }),
    storeAnswers({ reset: { result: "reset", visits: -1, people: 0 } }),
    storeAnswers({ reset: { result: "done" } }),
  ]) {
    const w = reportWorld({ db });
    const res = await reset(w, form(RESET_FIELDS), { cookie: cookieHeader() });
    assertRedirect(res, "/report/start-again?m=failed");
    assert.ok(
      w.log.lines.every((l) =>
        /^\[report\] reset failed: [A-Za-z0-9 ]+$/.test(l),
      ),
      w.log.lines.join("\n"),
    );
  }
});

test("§10 reset order: same origin → type → size → access → session → limiter → the form's fields", async () => {
  const w = reportWorld();
  const foreign = await reset(w, form(RESET_FIELDS), {
    origin: "https://evil.example",
    cookie: cookieHeader(),
  });
  assert.equal(foreign.status, 403);
  const json = await reset(w, JSON.stringify(RESET_FIELDS), {
    contentType: "application/json",
  });
  assert.equal(json.status, 415, "type before session");
  const big = await reset(w, form({ ...RESET_FIELDS, pad: "x".repeat(9000) }));
  assert.equal(big.status, 400, "size before session");
  const off = reportWorld({ env: without(REPORT_ENV, "BF_REPORT_SECRET") });
  assertRedirect(await reset(off, form(RESET_FIELDS)), "/report");
  assert.equal(off.upstash.calls.length + off.db.calls.length, 0);
  const limitedWorld = reportWorld();
  for (let i = 0; i < 10; i++) {
    await reset(limitedWorld, form({ ...RESET_FIELDS, confirm: "" }), {
      cookie: cookieHeader(),
    });
  }
  assertRedirect(
    await reset(limitedWorld, form(RESET_FIELDS), { cookie: cookieHeader() }),
    "/report?m=limited",
  );
  assert.equal(limitedWorld.db.calls.length, 0);
  const down = reportWorld({
    upstash: fakeUpstash({
      failWith: () => new Response("x", { status: 503 }),
    }),
  });
  assertRedirect(
    await reset(down, form(RESET_FIELDS), { cookie: cookieHeader() }),
    "/report?m=unavailable",
  );
  assert.equal(down.db.calls.length, 0);
});

test("§10 every m code a handler sends lands on a page that shows its notice", async () => {
  const landings = [];
  const note = (out, signedIn) => {
    if (out.location !== null) landings.push([out.location, signedIn]);
  };
  const ok = reportWorld();
  note(await login(ok, form({ password: "wrong password here" })), false);
  note(await logout(ok), false);
  note(await reset(ok, form(RESET_FIELDS)), false); // no session: expired
  note(await reset(ok, form(RESET_FIELDS), { cookie: cookieHeader() }), true);
  for (const fields of [
    without(RESET_FIELDS, "confirm"),
    { ...RESET_FIELDS, password: "wrong password here" },
    { ...RESET_FIELDS, campaign: OTHER_CID },
  ]) {
    note(await reset(ok, form(fields), { cookie: cookieHeader() }), true);
  }
  const failed = reportWorld({ db: storeAnswers({ status: 500 }) });
  note(
    await reset(failed, form(RESET_FIELDS), { cookie: cookieHeader() }),
    true,
  );
  for (const limiter of [
    fakeUpstash({ failWith: () => new Response("x", { status: 500 }) }),
  ]) {
    const down = reportWorld({ upstash: limiter });
    note(await login(down, form({ password: PASSWORD })), false);
    note(
      await reset(down, form(RESET_FIELDS), { cookie: cookieHeader() }),
      true,
    );
  }
  const busy = reportWorld();
  for (let i = 0; i < 11; i++) {
    const out = await login(busy, form({ password: `attempt ${i} password` }));
    if (i === 10) note(out, false);
  }
  const codes = new Set();
  for (const [location, signedIn] of landings) {
    const url = new URL(location, SITE);
    const code = url.searchParams.get("m");
    assert.ok(code !== null, location);
    assert.deepEqual([...url.searchParams.keys()], ["m"], location);
    codes.add(`${url.pathname}?m=${code}`);
    const notice =
      url.pathname === "/report"
        ? view.reportNotice(code, signedIn)
        : view.startAgainNotice(code);
    assert.ok(notice, `${location} shows a notice (signed in: ${signedIn})`);
  }
  assert.deepEqual([...codes].sort(), [
    "/report/start-again?m=confirm",
    "/report/start-again?m=failed",
    "/report/start-again?m=stale",
    "/report/start-again?m=wrong",
    "/report?m=expired",
    "/report?m=limited",
    "/report?m=reset-done",
    "/report?m=signed-out",
    "/report?m=unavailable",
    "/report?m=wrong",
  ]);
});

test("§10 loadReport: off and signed out never touch the network; loaded reads the server's campaign once, without the limiter", async () => {
  const off = reportWorld({ env: without(REPORT_ENV, "BF_REPORT_PASSWORD") });
  assert.deepEqual(await off.H.loadReport(off.deps, cookieHeader()), {
    kind: "off",
  });
  assert.equal(off.db.calls.length + off.upstash.calls.length, 0);
  const w = reportWorld();
  for (const cookie of [
    null,
    undefined,
    "",
    "a=b",
    cookieHeader("v1.1.x.y"),
    "x".repeat(70_000),
    // A signed-in member (even Premium) has a Supabase auth cookie: never enough.
    `sb-${REF}-auth-token=base64-eyJhY2Nlc3NfdG9rZW4iOiJ4In0; bf_premium=1`,
  ]) {
    assert.deepEqual(await w.H.loadReport(w.deps, cookie), {
      kind: "signed-out",
    });
  }
  assert.equal(w.db.calls.length + w.upstash.calls.length, 0);
  const loaded = await w.H.loadReport(w.deps, cookieHeader());
  assert.equal(loaded.kind, "loaded");
  assert.equal(loaded.storeHost, `${REF}.supabase.co`);
  assert.equal(loaded.event.campaignId, CID);
  assert.equal(loaded.event.title, DEF.title);
  assert.deepEqual(loaded.event.sessionLines, [], "W1 not ready → no date");
  assert.equal(loaded.counts.marker, MARKER);
  assert.deepEqual(
    w.db.calls.map((c) => [c.fn, c.body]),
    [["webinar_report_summary", { p_campaign: CID }]],
  );
  assert.equal(w.upstash.calls.length, 0, "reading is not rate-limited");
  const ready = reportWorld({ env: { ...REPORT_ENV, ...BASE_ENV } });
  const withDate = await ready.H.loadReport(ready.deps, cookieHeader());
  assert.deepEqual(withDate.event.sessionLines, [
    "Wednesday 27 January 2027 · 19:00 SAST",
  ]);
  const real = reportWorld({ definition: null });
  const defaulted = await real.H.loadReport(real.deps, cookieHeader());
  assert.equal(defaulted.event.campaignId, CAMPAIGN.id, "CAMPAIGN by default");
  assert.equal(defaulted.event.title, CAMPAIGN.title);
});

test("§10 loadReport failed: a store error or a bad body → failed, never zeroes", async () => {
  for (const db of [
    storeAnswers({ status: 500 }),
    storeAnswers({ throws: true }),
    storeAnswers({ summary: { ...SUMMARY, visits: { tiktok: 1 } } }),
    storeAnswers({ summary: without(SUMMARY, "marker") }),
  ]) {
    const w = reportWorld({ db });
    const state = await w.H.loadReport(w.deps, cookieHeader());
    assert.equal(state.kind, "failed");
    assert.equal("counts" in state, false);
    assert.equal(state.event.campaignId, CID);
  }
});

test("§5 §10 expiry is enforced on the server: the same cookie reads nothing from 8 hours after sign-in", async () => {
  const token = sessionToken(NOW);
  const atTime = (ms) => reportWorld({ now: new Date(NOW.getTime() + ms) });
  const before = atTime(MAX_AGE_MS - 1);
  assert.equal(
    (await before.H.loadReport(before.deps, cookieHeader(token))).kind,
    "loaded",
  );
  const after = atTime(MAX_AGE_MS);
  assert.deepEqual(await after.H.loadReport(after.deps, cookieHeader(token)), {
    kind: "signed-out",
  });
  assertRedirect(
    await reset(after, form(RESET_FIELDS), { cookie: cookieHeader(token) }),
    "/report?m=expired",
  );
  assert.equal(after.db.calls.length + after.upstash.calls.length, 0);
  const ahead = sessionToken(new Date(NOW.getTime() + 2 * 60_000));
  const w = reportWorld();
  assert.deepEqual(await w.H.loadReport(w.deps, cookieHeader(ahead)), {
    kind: "signed-out",
  });
});

test("§5 §10 rotation: a new BF_REPORT_SECRET or BF_REPORT_PASSWORD ends every session at once; a new secret changes person codes", async () => {
  const cookie = cookieHeader(sessionToken(NOW));
  const before = reportWorld();
  assert.equal((await before.H.loadReport(before.deps, cookie)).kind, "loaded");
  for (const env of [
    { ...REPORT_ENV, BF_REPORT_SECRET: SECRET2 },
    { ...REPORT_ENV, BF_REPORT_PASSWORD: "a brand new report password" },
  ]) {
    const w = reportWorld({ env });
    assert.deepEqual(await w.H.loadReport(w.deps, cookie), {
      kind: "signed-out",
    });
    assertRedirect(
      await reset(
        w,
        form({ ...RESET_FIELDS, password: env.BF_REPORT_PASSWORD }),
        { cookie },
      ),
      "/report?m=expired",
    );
    assert.equal(w.db.calls.length + w.upstash.calls.length, 0);
  }
  assert.notEqual(
    reportCrypto.personCode(SECRET2, CID, EMAIL),
    reportCrypto.personCode(SECRET, CID, EMAIL),
    "de-duplication restarts after a new secret",
  );
});

test("§10 report routes: runtime, duration, POST wiring and 405 for every other method", async () => {
  const p = providers({ db: storeAnswers() });
  const L = loader({ env: REPORT_ENV, fetch: p.fetch });
  const loginRoute = L("app/report/login/route.ts");
  const logoutRoute = L("app/report/logout/route.ts");
  const resetRoute = L("app/report/reset/route.ts");
  for (const [route, maxDuration] of [
    [loginRoute, 10],
    [logoutRoute, 10],
    [resetRoute, 15],
  ]) {
    assert.equal(route.runtime, "nodejs");
    assert.equal(route.dynamic, "force-dynamic");
    assert.equal(route.maxDuration, maxDuration);
    for (const method of ["GET", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
      const res = await snap(route[method]());
      assert.equal(res.status, 405, method);
      assert.equal(header(res, "allow"), "POST");
      assertPrivate(res);
    }
  }
  const signedIn = await snap(
    await loginRoute.POST(
      formRequest("/report/login", form({ password: PASSWORD })),
    ),
  );
  assertRedirect(signedIn, "/report");
  assert.equal(
    signedIn.setCookie.length,
    1,
    "the route wires env, clock, fetch",
  );
  assertRedirect(
    await snap(logoutRoute.POST(formRequest("/report/logout", ""))),
    "/report?m=signed-out",
  );
  assertRedirect(
    await snap(
      await resetRoute.POST(formRequest("/report/reset", form(RESET_FIELDS))),
    ),
    "/report?m=expired",
  );
  assert.equal(p.strangers.length, 0);
});

// ── §10 the pages ───────────────────────────────────────────────────────────

async function renderReportPage(
  path,
  { env = REPORT_ENV, cookie, m, db = storeAnswers(), mocks = {} } = {},
) {
  const p = providers({ db });
  const log = capture();
  const page = loader({
    env,
    fetch: p.fetch,
    console: log.console,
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
      ...mocks,
    },
  })(path);
  assert.deepEqual(page.metadata.robots, { index: false, follow: false });
  assert.equal(page.runtime, "nodejs");
  assert.equal(page.dynamic, "force-dynamic");
  assert.equal(page.revalidate, 0);
  try {
    const element = await page.default({
      searchParams: Promise.resolve(m === undefined ? {} : { m }),
    });
    const html = renderToStaticMarkup(element);
    OUTPUTS.push(html);
    return { html, db: p.db, upstash: p.upstash, log, redirect: null };
  } catch (error) {
    if (error && error.redirectTo) {
      return {
        html: "",
        db: p.db,
        upstash: p.upstash,
        log,
        redirect: error.redirectTo,
      };
    }
    throw error;
  }
}

const textOf = (html) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#x27;/g, "'")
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

test("§10 /report off: the switched-off notice; nothing read", async () => {
  const { html, db, upstash } = await renderReportPage("app/report/page.tsx", {
    env: without(REPORT_ENV, "SUPABASE_SECRET_KEY"),
    cookie: liveCookie(),
    m: "reset-done",
  });
  assert.ok(html.includes(REPORT_COPY.off.heading));
  assert.ok(!html.includes("<form"));
  assert.ok(!html.includes(REPORT_COPY.notices.resetDone));
  assert.equal(db.calls.length + upstash.calls.length, 0);
});

test("§10 /report signed out: the password form posts to /report/login; fixed notices; input never echoed", async () => {
  const { html, db } = await renderReportPage("app/report/page.tsx", {
    m: "wrong",
  });
  assert.ok(hasTag(html, "form", { method: "post", action: "/report/login" }));
  assert.ok(
    hasTag(html, "input", {
      id: "report-password",
      name: "password",
      type: "password",
      autocomplete: "current-password",
      required: "",
      maxlength: "256",
      "aria-invalid": "true",
      "aria-describedby": "report-notice",
    }),
  );
  assert.equal((html.match(/<form/g) ?? []).length, 1);
  assert.ok(html.includes(REPORT_COPY.signIn.heading));
  assert.ok(textOf(html).includes(REPORT_COPY.notices.wrong));
  assert.equal(db.calls.length, 0);
  const xss = await renderReportPage("app/report/page.tsx", {
    m: "<b>hi</b>",
  });
  assert.ok(!xss.html.includes("hi</b>") && !xss.html.includes("&lt;b&gt;"));
  assert.ok(!xss.html.includes('role="alert"'));
  const signedOut = await renderReportPage("app/report/page.tsx", {
    m: "signed-out",
  });
  assert.ok(textOf(signedOut.html).includes(REPORT_COPY.notices.signedOut));
  const expired = await renderReportPage("app/report/page.tsx", {
    cookie: cookieHeader(sessionToken(new Date(Date.now() - 9 * HOUR))),
    m: "expired",
  });
  assert.ok(textOf(expired.html).includes(REPORT_COPY.notices.expired));
  assert.equal(expired.db.calls.length, 0, "an expired cookie reads nothing");
});

test("§10 /report loaded: title, three headline values, 8 rows + total, 7 links with copy buttons, the data host; no marker", async () => {
  const { html, db } = await renderReportPage("app/report/page.tsx", {
    cookie: liveCookie(),
    m: "reset-done",
  });
  const text = textOf(html);
  assert.ok(html.includes(`>${CAMPAIGN.title}</h1>`), "the W1 headline");
  assert.ok(text.includes(REPORT_COPY.notices.resetDone));
  assert.match(
    html,
    /<dl[^>]*>(?:(?!<\/dl>).)*>Visits<\/dt><dd[^>]*>2<\/dd>(?:(?!<\/dl>).)*>Registered<\/dt><dd[^>]*>1<\/dd>(?:(?!<\/dl>).)*>Conversion<\/dt><dd[^>]*>50%<\/dd>/s,
  );
  let last = -1;
  for (const label of Object.values(REPORT_COPY.rows)) {
    const found = html.indexOf(`>${label.replace("&", "&amp;")}</th>`);
    assert.ok(found > last, `${label} in order`);
    last = found;
  }
  assert.match(
    html,
    /<tfoot><tr[^>]*><th scope="row"[^>]*>Total<\/th><td[^>]*>2<\/td><td[^>]*>1<\/td><td[^>]*>50%<\/td><\/tr><\/tfoot>/,
  );
  assert.equal((html.match(/<tbody>/g) ?? []).length, 1);
  assert.equal(
    (html.match(/<tr class="border-border border-b">/g) ?? []).length,
    8,
  );
  assert.ok(html.includes("overflow-x-auto"), "the table scrolls at 390 px");
  assert.equal((html.match(/utm_source=/g) ?? []).length, 7);
  for (const link of attribution.TRACKED_LINKS) {
    assert.ok(
      hasTag(html, "button", {
        type: "button",
        "aria-labelledby": `tracked-${link.key}-url-copy tracked-${link.key}-label`,
      }),
      link.key,
    );
  }
  assert.ok(text.includes(`Data from ${REF}.supabase.co`));
  assert.ok(html.includes('href="/report/start-again"'));
  assert.ok(hasTag(html, "form", { method: "post", action: "/report/logout" }));
  assert.ok(
    !html.includes(MARKER),
    "the marker is only on the start-again form",
  );
  assert.ok(html.includes(REPORT_COPY.table.noVisits), "dashes have words");
  assert.deepEqual(
    db.calls.map((c) => c.fn),
    ["webinar_report_summary"],
  );
});

test("§10 /report load failed: a calm error with no numbers, no table and no start-again link", async () => {
  const { html } = await renderReportPage("app/report/page.tsx", {
    cookie: liveCookie(),
    db: storeAnswers({ status: 503 }),
  });
  const text = textOf(html);
  assert.ok(text.includes(REPORT_COPY.loadFailed.heading));
  assert.ok(text.includes(REPORT_COPY.loadFailed.body));
  assert.ok(!html.includes("<table") && !html.includes("<dl"));
  assert.ok(!/>\s*0\s*</.test(html) && !html.includes("0%"), "no zeroes");
  assert.ok(!html.includes("/report/start-again"));
  assert.match(html, /action="\/report\/logout"/);
});

test("§10 /report/start-again: signed out or off → /report; loaded → the bound form; failed → no form", async () => {
  const out = await renderReportPage("app/report/start-again/page.tsx", {});
  assert.equal(out.redirect, "/report");
  assert.equal(out.db.calls.length, 0);
  const off = await renderReportPage("app/report/start-again/page.tsx", {
    env: without(REPORT_ENV, "BF_REPORT_SECRET"),
    cookie: liveCookie(),
  });
  assert.equal(off.redirect, "/report");
  const { html, db } = await renderReportPage(
    "app/report/start-again/page.tsx",
    { cookie: liveCookie(), m: "confirm" },
  );
  assert.ok(hasTag(html, "form", { method: "post", action: "/report/reset" }));
  assert.ok(
    hasTag(html, "input", {
      type: "hidden",
      name: "campaign",
      value: CAMPAIGN.id,
    }),
    "the server's own campaign",
  );
  assert.deepEqual(db.calls[0].body, { p_campaign: CAMPAIGN.id });
  assert.ok(
    hasTag(html, "input", { type: "hidden", name: "marker", value: MARKER }),
  );
  assert.ok(
    hasTag(html, "input", {
      type: "checkbox",
      name: "confirm",
      value: "yes",
      required: "",
      "aria-invalid": "true",
      "aria-describedby": "start-again-notice",
    }),
  );
  assert.ok(
    hasTag(html, "input", {
      name: "password",
      type: "password",
      autocomplete: "current-password",
      required: "",
    }),
  );
  assert.ok(
    !hasTag(html, "input", { name: "password", "aria-invalid": "true" }),
    "only the box is marked invalid for ?m=confirm",
  );
  const text = textOf(html);
  assert.ok(text.includes("The 2 visits and 1 registration recorded for"));
  assert.ok(text.includes(REPORT_COPY.startAgain.untouched));
  assert.ok(text.includes(REPORT_COPY.startAgain.tip));
  assert.ok(text.includes(REPORT_COPY.startAgainNotices.confirm));
  assert.deepEqual(
    db.calls.map((c) => c.fn),
    ["webinar_report_summary"],
  );
  const stale = await renderReportPage("app/report/start-again/page.tsx", {
    cookie: liveCookie(),
    m: "stale",
  });
  assert.ok(textOf(stale.html).includes(REPORT_COPY.startAgainNotices.stale));
  const failed = await renderReportPage("app/report/start-again/page.tsx", {
    cookie: liveCookie(),
    db: storeAnswers({ throws: true }),
  });
  assert.ok(!failed.html.includes("<form"));
  assert.ok(textOf(failed.html).includes(REPORT_COPY.loadFailed.body));
  assert.ok(failed.html.includes('href="/report"'));
});

/** The paragraphs whose words are exactly one of the two counting lines. */
const countingLines = (html) =>
  (html.match(/<p\b[^>]*>(?:(?!<\/p>)[\s\S])*<\/p>/g) ?? []).filter((p) =>
    [REPORT_COPY.counting.on, REPORT_COPY.counting.off].includes(
      textOf(p).trim(),
    ),
  );

test("§10 /report says whether counting is on: one line under the title and date once the numbers load; misconfigured or any other value is off", async () => {
  // loadReport: a yes/no only, true exactly when collection is "on".
  for (const [value, on] of [
    ["on", true],
    [" On\n", true],
    ["ON", true],
    [undefined, false],
    ["", false],
    ["off", false],
    ["true", false],
    ["1", false],
    ["yes", false],
  ]) {
    const env =
      value === undefined
        ? REPORT_ENV
        : { ...REPORT_ENV, BF_REPORT_COLLECT: value };
    const w = reportWorld({ env });
    const state = await w.H.loadReport(w.deps, cookieHeader());
    assert.equal(state.kind, "loaded", JSON.stringify(value));
    assert.equal(state.collecting, on, JSON.stringify(value));
    assert.deepEqual(w.log.lines, [], "a loaded report logs nothing");
  }
  // Misconfigured counts as off. With the real settings it never meets a
  // ready report (both need the same secret and store), so the collection
  // state is forced here.
  const misconfigured = {
    "./report-settings": {
      ...settings,
      readCollectionState: () => ({
        kind: "misconfigured",
        problems: ["BF_REPORT_SECRET: forced"],
      }),
    },
  };
  const forced = reportWorld({
    env: { ...REPORT_ENV, BF_REPORT_COLLECT: "on" },
    mocks: misconfigured,
  });
  const forcedState = await forced.H.loadReport(forced.deps, cookieHeader());
  assert.equal(forcedState.kind, "loaded");
  assert.equal(forcedState.collecting, false);
  // The off line names the real switch, and the value it asks for works.
  assert.ok(
    REPORT_COPY.counting.off.includes(settings.REPORT_SETTINGS.collect),
  );
  assert.match(REPORT_COPY.counting.off, /\bto on\b/);
  assert.equal(
    settings.readCollectionState({ ...REPORT_ENV, BF_REPORT_COLLECT: "on" })
      .kind,
    "on",
  );

  // The page: one line under the title and the date, before any notice and
  // the numbers; the words carry the meaning, the icon is decoration.
  const page = (env, options = {}) =>
    renderReportPage("app/report/page.tsx", {
      env: { ...REPORT_ENV, ...BASE_ENV, ...env },
      cookie: liveCookie(),
      mocks: { "./event": { EVENT: EVENT_FX } },
      ...options,
    });
  const on = await page({ BF_REPORT_COLLECT: "on" }, { m: "reset-done" });
  const [onLine, ...extra] = countingLines(on.html);
  assert.deepEqual(extra, [], "one counting line");
  assert.equal(textOf(onLine).trim(), REPORT_COPY.counting.on);
  assert.match(onLine, /<svg[^>]*aria-hidden="true"/);
  const order = [
    "</h1>",
    "Wednesday 27 January 2027 · 19:00 SAST",
    onLine,
    REPORT_COPY.notices.resetDone,
    "<dl",
  ].map((part) => on.html.indexOf(part));
  for (let i = 1; i < order.length; i++) {
    assert.ok(
      order[i - 1] >= 0 && order[i - 1] < order[i],
      `in order: ${order.join(" < ")}`,
    );
  }
  for (const env of [{}, { BF_REPORT_COLLECT: "true" }]) {
    const off = await page(env);
    const lines = countingLines(off.html);
    assert.equal(lines.length, 1, JSON.stringify(env));
    assert.equal(textOf(lines[0]).trim(), REPORT_COPY.counting.off);
  }
  const forcedPage = await page(
    { BF_REPORT_COLLECT: "on" },
    { mocks: { "./event": { EVENT: EVENT_FX }, ...misconfigured } },
  );
  assert.deepEqual(
    countingLines(forcedPage.html).map((p) => textOf(p).trim()),
    [REPORT_COPY.counting.off],
  );
  // No line without loaded numbers: failed, signed out, switched off.
  for (const [label, env, options] of [
    [
      "failed",
      { BF_REPORT_COLLECT: "on" },
      { db: storeAnswers({ status: 503 }) },
    ],
    ["signed out", { BF_REPORT_COLLECT: "on" }, { cookie: undefined }],
    ["switched off", { BF_REPORT_COLLECT: "on", SUPABASE_SECRET_KEY: "" }, {}],
  ]) {
    const out = await page(env, options);
    assert.ok(out.html.length > 0, label);
    assert.deepEqual(countingLines(out.html), [], label);
  }
});

test("§10 a report that is off says why once per request: one [report] line naming the settings and their rules, never a value", async () => {
  const named = (line) =>
    line.match(
      /\b(?:BF_REPORT_[A-Z]+|NEXT_PUBLIC_SUPABASE_URL|SUPABASE_SECRET_KEY)\b/g,
    ) ?? [];
  const RULES = {
    BF_REPORT_PASSWORD: /BF_REPORT_PASSWORD: missing, or not 12–256 characters/,
    BF_REPORT_SECRET: /BF_REPORT_SECRET: missing, or not 40–1024 visible ASCII/,
    NEXT_PUBLIC_SUPABASE_URL:
      /NEXT_PUBLIC_SUPABASE_URL: missing, or not https:\/\/<project ref>\.supabase\.co/,
    SUPABASE_SECRET_KEY:
      /SUPABASE_SECRET_KEY: missing, or not 20–2048 visible ASCII/,
  };
  const WEAK_PASSWORD = "Webinar2026"; // 11 characters
  const SHORT_SECRET = "3f9c2a7e1b4d8f6a0c5e9b2d7a4f1c8e"; // openssl rand -hex 16
  for (const [env, broken, values] of [
    [
      { ...REPORT_ENV, BF_REPORT_PASSWORD: WEAK_PASSWORD },
      ["BF_REPORT_PASSWORD"],
      [WEAK_PASSWORD],
    ],
    [
      { ...REPORT_ENV, BF_REPORT_SECRET: SHORT_SECRET },
      ["BF_REPORT_SECRET"],
      [SHORT_SECRET],
    ],
    [
      { ...REPORT_ENV, NEXT_PUBLIC_SUPABASE_URL: "https://leaky.example" },
      ["NEXT_PUBLIC_SUPABASE_URL"],
      ["leaky.example"],
    ],
    [
      { ...REPORT_ENV, SUPABASE_SECRET_KEY: "short-key" },
      ["SUPABASE_SECRET_KEY"],
      ["short-key"],
    ],
    [without(REPORT_ENV, ...Object.keys(RULES)), Object.keys(RULES), []],
  ]) {
    const line = `[report] not available: ${settings
      .readReportAccess(env)
      .problems.join("; ")}`;
    assert.deepEqual(named(line), broken, "only the settings at fault");
    for (const name of broken) assert.match(line, RULES[name], name);
    for (const value of values) assert.ok(!line.includes(value), value);
    // loadReport (each page calls it once per request), sign-in and reset:
    // exactly that one line each, and no request anywhere.
    const w = reportWorld({ env });
    assert.deepEqual(await w.H.loadReport(w.deps, cookieHeader()), {
      kind: "off",
    });
    assert.deepEqual(w.log.lines, [line], "loadReport");
    w.log.lines.length = 0;
    assertRedirect(await login(w, form({ password: PASSWORD })), "/report");
    assert.deepEqual(w.log.lines, [line], "sign-in");
    w.log.lines.length = 0;
    assertRedirect(
      await reset(w, form(RESET_FIELDS), { cookie: cookieHeader() }),
      "/report",
    );
    assert.deepEqual(w.log.lines, [line], "reset");
    assert.equal(w.upstash.calls.length + w.db.calls.length, 0);
  }
  // Collection switched on but unusable (it needs the same secret and
  // store): the same one line adds that nothing is being recorded.
  const misEnv = {
    ...REPORT_ENV,
    BF_REPORT_COLLECT: "on",
    BF_REPORT_SECRET: SHORT_SECRET,
  };
  const misLine = `[report] not available: ${
    settings.readReportAccess(misEnv).problems[0]
  }; collection (BF_REPORT_COLLECT) records nothing until these are fixed`;
  assert.deepEqual(named(misLine), ["BF_REPORT_SECRET", "BF_REPORT_COLLECT"]);
  const mis = reportWorld({ env: misEnv });
  assert.deepEqual(await mis.H.loadReport(mis.deps, cookieHeader()), {
    kind: "off",
  });
  assert.deepEqual(mis.log.lines, [misLine]);
  const reportPage = await renderReportPage("app/report/page.tsx", {
    env: misEnv,
    cookie: liveCookie(),
  });
  assert.ok(reportPage.html.includes(REPORT_COPY.off.heading));
  assert.deepEqual(reportPage.log.lines, [misLine], "/report: once");
  const startAgain = await renderReportPage("app/report/start-again/page.tsx", {
    env: misEnv,
    cookie: liveCookie(),
  });
  assert.equal(startAgain.redirect, "/report");
  assert.deepEqual(startAgain.log.lines, [misLine], "start-again: once");
  // Not switched on → no such clause; a ready report → no line at all.
  const notOn = reportWorld({
    env: { ...REPORT_ENV, BF_REPORT_COLLECT: "true", BF_REPORT_SECRET: "x" },
  });
  await notOn.H.loadReport(notOn.deps, cookieHeader());
  assert.equal(notOn.log.lines.length, 1);
  assert.deepEqual(named(notOn.log.lines[0]), ["BF_REPORT_SECRET"]);
  const ready = reportWorld();
  assert.equal((await ready.H.loadReport(ready.deps, null)).kind, "signed-out");
  assert.equal(
    (await ready.H.loadReport(ready.deps, cookieHeader())).kind,
    "loaded",
  );
  assert.deepEqual(ready.log.lines, []);
});

test("§10 honest copy: a reset that may have happened, or numbers that did not load, claim nothing the site cannot know", async () => {
  for (const [group, strings] of Object.entries(REPORT_COPY)) {
    for (const [key, text] of Object.entries(strings)) {
      assert.doesNotMatch(
        text,
        /nothing (?:was|has been|is) (?:deleted|lost)/i,
        `${group}.${key}`,
      );
    }
  }
  // A failed reset is unconfirmed (the database may still commit it after
  // the deadline): the notice says so and sends the operator to the report.
  assert.match(REPORT_COPY.startAgainNotices.failed, /couldn’t confirm/);
  assert.match(REPORT_COPY.startAgainNotices.failed, /report/);
  // Numbers that did not load: no promise about what was recorded meanwhile.
  assert.doesNotMatch(
    `${REPORT_COPY.loadFailed.heading} ${REPORT_COPY.loadFailed.body}`,
    /lost|nothing|safe/i,
  );
  // Every way a reset can fail lands on that notice.
  for (const db of [
    storeAnswers({ status: 500 }),
    storeAnswers({ status: 401 }),
    storeAnswers({ status: 404 }),
    storeAnswers({ throws: true }),
    storeAnswers({ reset: { result: "done" } }),
  ]) {
    const w = reportWorld({ db });
    assertRedirect(
      await reset(w, form(RESET_FIELDS), { cookie: cookieHeader() }),
      "/report/start-again?m=failed",
    );
  }
  assert.deepEqual(view.startAgainNotice("failed"), {
    code: "failed",
    tone: "error",
    text: REPORT_COPY.startAgainNotices.failed,
  });
  // The pages show those words: an alert above a fresh form for the numbers
  // as they are now, and the report that could not load.
  const again = await renderReportPage("app/report/start-again/page.tsx", {
    cookie: liveCookie(),
    m: "failed",
  });
  assert.ok(textOf(again.html).includes(REPORT_COPY.startAgainNotices.failed));
  assert.ok(
    hasTag(again.html, "div", { id: "start-again-notice", role: "alert" }),
  );
  assert.ok(
    hasTag(again.html, "input", {
      type: "hidden",
      name: "marker",
      value: MARKER,
    }),
  );
  const notLoaded = await renderReportPage("app/report/page.tsx", {
    cookie: liveCookie(),
    db: storeAnswers({ status: 503 }),
  });
  const text = textOf(notLoaded.html);
  assert.ok(text.includes(REPORT_COPY.loadFailed.heading));
  assert.ok(text.includes(REPORT_COPY.loadFailed.body));
});

test("§10 copy button: copies with the Clipboard API; when refused, selects the link text instead; named with its platform", async () => {
  const states = [];
  const react = {
    useState: (initial) => [initial, (next) => states.push(next)],
    useRef: (value) => ({ current: value }),
    useEffect: () => {},
  };
  const mod = loader({ mocks: { react } })("app/report/copy-link-button.tsx");
  const props = {
    url: `${SITE}/conversation?utm_source=linkedin&utm_medium=social`,
    urlId: "tracked-linkedin-url",
    labelId: "tracked-linkedin-label",
    copyLabel: REPORT_COPY.links.copy,
    copiedLabel: REPORT_COPY.links.copied,
    failedLabel: REPORT_COPY.links.copyFailed,
  };
  const click = async (globals) => {
    const tree = mod.CopyLinkButton(props);
    const button = tree.props.children[0];
    assert.equal(button.type, "button");
    assert.equal(button.props.type, "button");
    assert.equal(
      button.props["aria-labelledby"],
      "tracked-linkedin-url-copy tracked-linkedin-label",
    );
    const timers = [];
    await withGlobals(
      {
        ...globals,
        setTimeout: (fn, ms) => {
          timers.push(ms);
          return 1;
        },
        clearTimeout: () => {},
      },
      () => button.props.onClick(),
    );
    return timers;
  };
  const written = [];
  const timers = await click({
    window: { isSecureContext: true },
    navigator: { clipboard: { writeText: async (t) => written.push(t) } },
  });
  assert.deepEqual(written, [props.url]);
  assert.deepEqual(states, ["copied"]);
  assert.deepEqual(timers, [4000], "the label returns after a moment");
  const selected = [];
  const selectionGlobals = (clipboard, secure = true) => ({
    window: {
      isSecureContext: secure,
      getSelection: () => ({
        removeAllRanges: () => selected.push("cleared"),
        addRange: (range) => selected.push(range.node),
      }),
    },
    navigator: { clipboard },
    document: {
      getElementById: (id) => ({ id }),
      createRange: () => ({
        node: null,
        selectNodeContents(element) {
          this.node = element.id;
        },
      }),
    },
  });
  states.length = 0;
  await click(
    selectionGlobals({
      writeText: () => Promise.reject(new Error("denied")),
    }),
  );
  assert.deepEqual(states, ["failed"]);
  assert.deepEqual(selected, ["cleared", "tracked-linkedin-url"]);
  states.length = 0;
  selected.length = 0;
  let asked = false;
  await click(
    selectionGlobals(
      {
        writeText: async () => {
          asked = true;
        },
      },
      false,
    ),
  );
  assert.equal(asked, false, "no clipboard outside a secure context");
  assert.deepEqual(states, ["failed"]);
  assert.deepEqual(selected, ["cleared", "tracked-linkedin-url"]);
});

test("§10 start-again button: a plain submit without JavaScript; disabled after the first real submit; repeats cancelled; a back/forward restore re-enables it", async () => {
  // The server's HTML: an enabled submit button inside the reset form.
  const { html } = await renderReportPage("app/report/start-again/page.tsx", {
    cookie: liveCookie(),
  });
  const resetForm = html.slice(html.indexOf("<form"), html.indexOf("</form>"));
  assert.ok(hasTag(resetForm, "form", { action: "/report/reset" }));
  assert.ok(hasTag(resetForm, "button", { type: "submit" }));
  assert.ok(resetForm.includes(`>${REPORT_COPY.startAgain.submit}</button>`));
  // (Its classes name `disabled:` styles; the attribute itself is absent.)
  assert.match(resetForm, /<button\b[^>]*class="[^"]*disabled:opacity-60/);
  assert.doesNotMatch(resetForm, /<button\b[^>]*\sdisabled(?:=""|[\s>])/);

  // Behaviour, with React's hooks replaced by recorders.
  const states = [];
  const effects = [];
  const refs = [];
  const react = {
    useRef: (value) => {
      const ref = { current: value };
      refs.push(ref);
      return ref;
    },
    useState: (initial) => [initial, (next) => states.push(next)],
    useEffect: (effect, deps) => effects.push({ effect, deps }),
  };
  const mod = loader({ mocks: { react } })(
    "app/report/start-again/submit-once-button.tsx",
  );
  assert.deepEqual(Object.keys(mod), ["SubmitOnceButton"], "one export");
  const props = { label: REPORT_COPY.startAgain.submit, className: "c" };
  const tree = mod.SubmitOnceButton(props);
  assert.equal(tree.type, "button");
  assert.equal(tree.props.type, "submit");
  assert.equal(tree.props.disabled, false);
  assert.equal(tree.props.children, props.label);
  assert.equal(tree.props.ref, refs[0], "the button's own form is used");
  assert.deepEqual(effects[0].deps, [], "set up once");
  const target = () => {
    const listeners = new Map();
    return {
      listeners,
      addEventListener: (type, fn) => listeners.set(type, fn),
      removeEventListener: (type, fn) => {
        if (listeners.get(type) === fn) listeners.delete(type);
      },
    };
  };
  const formTarget = target();
  const windowTarget = target();
  refs[0].current = { form: formTarget };
  withGlobalsSync({ window: windowTarget }, () => {
    const cleanup = effects[0].effect();
    const submit = () => {
      let cancelled = false;
      formTarget.listeners.get("submit")({
        preventDefault: () => {
          cancelled = true;
        },
      });
      return cancelled;
    };
    const pageshow = (persisted) =>
      windowTarget.listeners.get("pageshow")({ persisted });
    assert.equal(submit(), false, "the first submit goes ahead");
    assert.deepEqual(states, [true], "then the button is disabled");
    assert.equal(submit(), true, "a repeat (double click, Enter) is cancelled");
    assert.deepEqual(states, [true]);
    pageshow(false);
    assert.deepEqual(states, [true], "an ordinary page load changes nothing");
    pageshow(true);
    assert.deepEqual(states, [true, false], "restored: enabled again");
    assert.equal(submit(), false, "and it sends once more");
    assert.deepEqual(states, [true, false, true]);
    cleanup();
    assert.equal(formTarget.listeners.size + windowTarget.listeners.size, 0);
  });
  // A button outside a form listens to nothing and never throws.
  refs.length = 0;
  effects.length = 0;
  mod.SubmitOnceButton(props);
  refs[0].current = { form: null };
  const lonely = target();
  withGlobalsSync({ window: lonely }, () => {
    assert.equal(effects[0].effect(), undefined);
  });
  assert.equal(lonely.listeners.size, 0);
});

// ── §11 end to end, with the model of the 003 SQL ───────────────────────────

test("§11 data oracle end to end: an Instagram and a LinkedIn visit, the same address registering twice → 2 visits, 1 Instagram registration, 50%", async () => {
  const db = fakeReportDb();
  const upstash = fakeUpstash();
  const arrival = arrivalApi({ upstash, db });
  const signup = signupApi({ upstash, db });
  await expectNoContent(await arrival.post({ body: { source: "instagram" } }));
  await expectNoContent(
    await arrival.post({
      body: { source: "linkedin" },
      headers: { "x-real-ip": "198.51.100.9" },
    }),
  );
  const first = await signup.post({ ...SEAT, source: "instagram" });
  const second = await signup.post({
    ...SEAT,
    email: " ann@EXAMPLE.com ",
    source: "linkedin",
  });
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.equal(
    second.body,
    first.body,
    "the repeat answers exactly like the first",
  );
  assert.equal(db.visits.length, 2);
  assert.equal(db.people.size, 1, "one person, de-duplicated by code");
  const report = reportWorld({ db, upstash });
  const state = await report.H.loadReport(report.deps, cookieHeader());
  assert.equal(state.kind, "loaded");
  assert.equal(state.counts.people, 1);
  const table = view.buildReportTable(state.counts);
  assert.deepEqual(table.total, {
    visits: 2,
    registrations: 1,
    conversion: "50%",
  });
  const row = (key) => table.rows.find((r) => r.key === key);
  assert.deepEqual(
    [
      row("instagram").visits,
      row("instagram").registrations,
      row("instagram").conversion,
    ],
    [1, 1, "100%"],
  );
  assert.deepEqual(
    [
      row("linkedin").visits,
      row("linkedin").registrations,
      row("linkedin").conversion,
    ],
    [1, 0, "0%"],
  );
  // The same numbers on the real page.
  const page = await renderReportPage("app/report/page.tsx", {
    cookie: liveCookie(),
    db,
    mocks: { "./event": { EVENT: EVENT_FX } },
  });
  assert.match(
    page.html,
    /<tfoot><tr[^>]*><th scope="row"[^>]*>Total<\/th><td[^>]*>2<\/td><td[^>]*>1<\/td><td[^>]*>50%<\/td><\/tr><\/tfoot>/,
  );
});

test("§11 start again end to end: only the period shown; stale after new arrivals or another operator's reset; repeat submit; other campaign untouched; credited afresh", async () => {
  const db = fakeReportDb();
  const upstash = fakeUpstash();
  const arrival = arrivalApi({ upstash, db });
  const signup = signupApi({ upstash, db });
  const store = storeModule();
  const storeDeps = { store: STORE, fetch: db.handle };
  // Another campaign's numbers, which nothing here may touch.
  assert.equal(
    await store.addVisit(storeDeps, OTHER_CID, "facebook"),
    "stored",
  );
  assert.equal(
    await store.addSignup(
      storeDeps,
      OTHER_CID,
      expectedPersonCode(EMAIL, OTHER_CID),
      "facebook",
    ),
    "stored",
  );
  const otherBefore = db.summary(OTHER_CID);
  // An empty period: a null marker, made stale by the first arrival.
  const operator = reportWorld({ db, upstash });
  const load = async () => {
    const state = await operator.H.loadReport(operator.deps, cookieHeader());
    assert.equal(state.kind, "loaded");
    return state.counts;
  };
  const empty = await load();
  assert.equal(empty.marker, "0.0.0.0");
  await expectNoContent(await arrival.post({ body: { source: "instagram" } }));
  const submit = (marker) =>
    reset(operator, form({ ...RESET_FIELDS, marker }), {
      cookie: cookieHeader(),
    });
  assertRedirect(await submit(empty.marker), "/report/start-again?m=stale");
  assert.equal(db.visits.filter((v) => v.campaign === CID).length, 1, "kept");
  // A registration, and a person who signed up without registering (the
  // schema's toolkit case: counted as a person and in the marker only).
  assert.equal(
    (await signup.post({ ...SEAT, source: "instagram" })).status,
    200,
  );
  await db.rpc("webinar_report_add_signup", {
    p_campaign: CID,
    p_person_code: expectedPersonCode("carol@example.org"),
    p_source: "newsletter",
    p_registered: false,
  });
  const shown = await load();
  assert.equal(shown.people, 2);
  assert.equal(shown.registrations.instagram, 1);
  assert.equal(shown.registrations.newsletter, 0);
  // A new arrival after the page opened: stale, nothing deleted.
  await expectNoContent(
    await arrival.post({
      body: { source: "whatsapp" },
      headers: { "x-real-ip": "198.51.100.20" },
    }),
  );
  assertRedirect(await submit(shown.marker), "/report/start-again?m=stale");
  assert.equal(db.visits.filter((v) => v.campaign === CID).length, 2);
  // The current period: cleared, both tables, this campaign only.
  const current = await load();
  assertRedirect(await submit(current.marker), "/report?m=reset-done");
  assert.equal(db.visits.filter((v) => v.campaign === CID).length, 0);
  assert.equal(
    [...db.people.values()].filter((p) => p.campaign === CID).length,
    0,
  );
  assert.deepEqual(
    db.summary(OTHER_CID),
    otherBefore,
    "other campaign untouched",
  );
  // A repeat submit, or another operator's stale form: nothing more happens.
  assertRedirect(await submit(current.marker), "/report/start-again?m=stale");
  const cleared = await load();
  assert.equal(cleared.marker, "0.0.0.0");
  assert.deepEqual(view.buildReportTable(cleared).total, {
    visits: 0,
    registrations: 0,
    conversion: "—",
  });
  // Credited afresh: the same person registers again, now from Facebook.
  assert.equal(
    (
      await signup.post(
        { ...SEAT, source: "facebook" },
        { ip: "198.51.100.30" },
      )
    ).status,
    200,
  );
  const fresh = await load();
  assert.equal(fresh.registrations.facebook, 1);
  assert.equal(fresh.registrations.instagram, 0);
  assert.notEqual(fresh.marker, current.marker, "the marker never repeats");
});

test("§11 more than 1,000 records: one aggregated summary (never a row list) with exact totals", async () => {
  const db = fakeReportDb();
  const store = storeModule();
  const deps = { store: STORE, fetch: db.handle };
  const plan = {
    linkedin: 400,
    instagram: 300,
    facebook: 200,
    whatsapp: 150,
    newsletter: 100,
    meta_ads: 50,
    linkedin_ads: 25,
    other: 9,
  };
  for (const [source, n] of Object.entries(plan)) {
    for (let i = 0; i < n; i++) {
      assert.equal(await store.addVisit(deps, CID, source), "stored");
    }
  }
  const people = 1050;
  for (let i = 0; i < people; i++) {
    const code = expectedPersonCode(`person${i}@example.net`);
    const source = SOURCE_KEYS[i % SOURCE_KEYS.length];
    assert.equal(await store.addSignup(deps, CID, code, source), "stored");
  }
  const result = await store.readCounts(deps, CID);
  assert.equal(result.kind, "ok");
  assert.deepEqual(result.counts.visits, plan);
  assert.equal(result.counts.people, people);
  const table = view.buildReportTable(result.counts);
  assert.deepEqual(table.total, {
    visits: 1234,
    registrations: people,
    conversion: "85%",
  });
  assert.equal(view.formatCount(table.total.visits), "1,234");
  const fns = new Set(db.calls.map((c) => c.fn));
  assert.deepEqual([...fns].sort(), [
    "webinar_report_add_signup",
    "webinar_report_add_visit",
    "webinar_report_summary",
  ]);
  assert.ok(
    db.calls.every((c) => c.url.startsWith(`${STORE_URL}${RPC_PREFIX}`)),
    "only the RPC functions, never a table",
  );
});

// ── §12 the e2e guards (independent review, 2 December 2026) ────────────────

const guards = loader()("../tests/e2e/features/webinar-report/guards.ts");

const PREVIEW_HOST = "bouncing-forward-abc123def-86400-s-projects.vercel.app";
const GATE_ALIAS =
  "bouncing-forward-git-claude-t1-gate-suite-86400-s-projects.vercel.app";
const EXPECTED_SHA = "a".repeat(40);
const E2E_ROWS = [
  "linkedin",
  "instagram",
  "facebook",
  "whatsapp",
  "newsletter",
  "meta_ads",
  "linkedin_ads",
  "other",
];

function previewTarget(host = PREVIEW_HOST) {
  return {
    mode: "preview",
    origin: `https://${host}`,
    host,
    expectedSha: EXPECTED_SHA,
  };
}

/** qa-evidence/preflight.json as the preflight writes it for `target`. */
function preflightFor(target, vercelApi) {
  const record = {
    mode: target.mode,
    origin: target.origin,
    expectedSha: target.expectedSha,
  };
  return vercelApi === undefined ? record : { ...record, vercelApi };
}

test("§12 report password: sent only to the deployment's own address, after the preflight read Vercel's record before any secret", () => {
  const target = previewTarget();
  const own = {
    url: PREVIEW_HOST,
    aliasInUse: false,
    checkedBeforeBypass: true,
  };
  const allowed = (record, t = target) =>
    assert.equal(guards.reportPasswordRefusal(record, t), null);
  const refused = (record, t = target) => {
    const why = guards.reportPasswordRefusal(record, t);
    assert.equal(typeof why, "string", "refused");
    return why;
  };

  allowed(preflightFor(target, own));
  allowed(preflightFor(target, { ...own, url: PREVIEW_HOST.toUpperCase() }));
  allowed({
    ...preflightFor(target, own),
    expectedSha: EXPECTED_SHA.toUpperCase(),
  });
  const local = {
    mode: "local",
    origin: "http://localhost:3000",
    host: "localhost",
    expectedSha: null,
  };
  allowed(preflightFor(local), local);

  assert.match(
    refused(preflightFor(target, own), {
      ...target,
      mode: "production-morning",
    }),
    /never sent to Production/,
  );
  // No lookup: VERCEL_TOKEN / VERCEL_PROJECT_ID were not set.
  assert.match(
    refused(preflightFor(target)),
    /VERCEL_TOKEN and VERCEL_PROJECT_ID/,
  );
  // A lookup that did not come before the bypass (an older preflight).
  for (const late of [
    { url: PREVIEW_HOST, aliasInUse: false },
    { ...own, checkedBeforeBypass: false },
  ]) {
    assert.match(
      refused(preflightFor(target, late)),
      /before any secret was sent/,
    );
  }
  // The gate's branch alias: Vercel resolves it, but it can be moved.
  const alias = previewTarget(GATE_ALIAS);
  for (const aliasInUse of [true, false]) {
    const why = refused(preflightFor(alias, { ...own, aliasInUse }), alias);
    assert.ok(why.startsWith(`${GATE_ALIAS} is an alias`), why);
    assert.ok(
      why.includes(
        `Set PLAYWRIGHT_BASE_URL to the deployment's own address, https://${PREVIEW_HOST}, and run again.`,
      ),
      why,
    );
  }
  // An alias flag on the deployment's own address is still refused.
  assert.match(
    refused(preflightFor(target, { ...own, aliasInUse: true })),
    /is an alias/,
  );
  for (const url of [null, "", "  "]) {
    assert.match(
      refused(preflightFor(target, { ...own, url })),
      /names no deployment address/,
    );
  }
  // A record written for another target (a stale file, e.g. with --no-deps).
  for (const stale of [
    { origin: `https://${GATE_ALIAS}` },
    { expectedSha: "b".repeat(40) },
    { expectedSha: null },
    { mode: "local" },
  ]) {
    assert.match(
      refused({ ...preflightFor(target, own), ...stale }),
      /written for another target/,
    );
  }
});

test("§12 start again: a real reset only for a period whose counts match, row by row, what this run stored", () => {
  const rows = (counts = {}) =>
    Object.fromEntries(E2E_ROWS.map((key) => [key, counts[key] ?? 0]));
  const refusal = (marker, shown, stored) =>
    guards.resetOwnershipRefusal({ marker, visits: rows(shown) }, stored);

  // An empty period with nothing stored: the reset deletes nothing.
  assert.equal(guards.EMPTY_PERIOD_MARKER, "0.0.0.0");
  assert.equal(refusal(guards.EMPTY_PERIOD_MARKER, {}, {}), null);
  // WB-017's eight visits and the stale case's one: all this run's.
  const ours = Object.fromEntries(
    E2E_ROWS.map((key) => [key, key === "other" ? 2 : 1]),
  );
  assert.equal(refusal("4821.9.0.0", ours, ours), null);

  // A sign-up record: never this run's (its test addresses are not counted).
  assert.match(refusal("4821.9.1.0", ours, ours), /holds 1 sign-up record/);
  assert.match(refusal("4821.9.1.1", ours, ours), /someone else's/);
  // One visit more than this run stored: another rehearsal's.
  assert.match(
    refusal("4822.10.0.0", { ...ours, whatsapp: 2 }, ours),
    /holds 10 visit\(s\), and this worker saw 9 stored/,
  );
  // Rows left from an earlier run, or a worker that lost its count.
  assert.match(
    refusal("77.8.0.0", { ...ours, other: 1 }, {}),
    /holds 8 visit\(s\), and this worker saw 0 stored/,
  );
  // The same total in other rows.
  assert.match(
    refusal("4821.9.0.0", { ...ours, linkedin: 2, instagram: 0 }, ours),
    /"instagram" row shows 0 visit\(s\), and this worker stored 1/,
  );
  // A stored key the report has no row for.
  assert.match(
    refusal("5.1.0.0", {}, { "?": 1 }),
    /"\?" row shows 0 visit\(s\), and this worker stored 1/,
  );
  for (const marker of [
    "",
    "1.2.3",
    "1.2.3.4.5",
    "a.b.c.d",
    " 1.2.3.4",
    "1.2.3.4\n",
    "-1.0.0.0",
    "12345678901234567890.0.0.0",
  ]) {
    assert.match(
      refusal(marker, {}, {}),
      /not four whole numbers/,
      JSON.stringify(marker),
    );
  }
  assert.deepEqual(guards.markerCounts("4821.9.1.0"), {
    visits: 9,
    people: 1,
    registered: 0,
  });
});

test("§12 static: the preflight reads Vercel's record before its first request to the target; the password and every real reset go through the guards", () => {
  const preflight = codeOnly("../tests/e2e/harness/preflight.setup.ts");
  const lookup = preflight.indexOf("https://api.vercel.com/v13/deployments/");
  const firstToTarget = preflight.indexOf("`${target.origin}");
  const bypass = preflight.indexOf('"x-vercel-protection-bypass"');
  assert.ok(lookup > 0 && firstToTarget > 0 && bypass > 0);
  assert.ok(lookup < firstToTarget, "the lookup comes first");
  assert.ok(lookup < bypass, "before the bypass");
  assert.equal(preflight.split("api.vercel.com").length - 1, 1, "one lookup");
  assert.ok(preflight.includes("checkedBeforeBypass: true"));

  const shared = codeOnly("../tests/e2e/features/webinar-report/shared.ts");
  assert.ok(
    shared.includes("reportPasswordRefusal(preflightRecord(), target)"),
    "reportPassword uses the guard",
  );
  const signIn = shared.slice(
    shared.indexOf("async function signInThroughForm("),
  );
  assert.ok(
    signIn.indexOf("expectOnTarget(page, target, what)") <
      signIn.indexOf("fillQuietly("),
    "the page is checked before the password is typed",
  );

  const spec = codeOnly("../tests/e2e/features/webinar-report/report.spec.ts");
  // The real resets: the stale case and the clear through the page's form,
  // then the repeat, which re-sends the cleared page's own marker. (Every
  // use of the reset's address, file-wide, is listed in the round-3 second
  // check below.)
  const resets = [
    ...spec.matchAll(
      /await submitReset\(\w+\)|postReportForm\(\s*session,\s*RESET_PATH,\s*\{\s*password,/g,
    ),
  ].map((m) => m.index);
  assert.equal(resets.length, 3, "the stale case, the clear and the repeat");
  let previous = spec.indexOf("const requireOwnPeriod =");
  assert.ok(previous > 0, "the ownership guard");
  for (const at of resets) {
    assert.ok(
      spec.lastIndexOf("requireOwnPeriod(", at) > previous,
      "the ownership check runs again before each real reset",
    );
    previous = at;
  }
  const submit = spec.slice(spec.indexOf("const submitReset = async"));
  assert.ok(
    submit.indexOf("expectOnTarget(page, target,") <
      submit.indexOf("fillQuietly("),
    "the start-again page is checked before the password is typed",
  );
  assert.equal(
    spec.split("marker: toClear.marker").length - 1,
    1,
    "the cleared page's own marker is sent once more, by the repeat",
  );
});

test("§12 Codex W2 round 3 #1: a real reset only on a report store reserved for this webinar and this run's commit — E2E_REPORT_RESET_RESERVED set to exactly its id, “@” and the commit's first 7 characters", () => {
  const id = EVENT.id;
  const sha = "0123abcdef".repeat(4);
  const value = `${id}@0123abc`;
  const refusal = (setting, eventId = id, expectedSha = sha) =>
    guards.resetReservationRefusal(setting, eventId, expectedSha);
  const notNamed = (eventId = id, commit = "0123abc") =>
    `E2E_REPORT_RESET_RESERVED does not name this webinar and this run's commit (${eventId}@${commit}), so the report store is not reserved for this run`;
  assert.equal(guards.RESET_RESERVED_VARIABLE, "E2E_REPORT_RESET_RESERVED");

  // Reserved: exactly the webinar's id, "@" and the commit's first 7
  // characters, trimmed like every harness setting; the commit's letters
  // may be in either case, in the setting or in the expected commit.
  for (const setting of [
    value,
    `  ${value}  `,
    `\t${value}\r\n`,
    `${id}@0123ABC`,
  ]) {
    assert.equal(refusal(setting), null, JSON.stringify(setting));
  }
  assert.equal(refusal(value, id, sha.toUpperCase()), null);
  // Unset or blank: not reserved.
  for (const setting of [undefined, "", "   ", "\n"]) {
    assert.equal(
      refusal(setting),
      "E2E_REPORT_RESET_RESERVED is not set, so the report store is not reserved for this run",
      JSON.stringify(setting),
    );
  }
  // A bare switch, the webinar's id alone (round 3's first form, which a
  // value left in a shell or a file kept armed for the whole campaign),
  // another webinar or commit, a longer or shorter commit, or a near miss
  // never counts.
  for (const setting of [
    "1",
    "true",
    "yes",
    "on",
    id,
    `${id}@`,
    "@0123abc",
    "0123abc",
    "webinar-2026-11-05@0123abc",
    "webinar-2027-01-27@0123abc",
    `${id}@0123abd`,
    `${id}@0123ab`,
    `${id}@0123abcd`,
    `${id}@${sha}`,
    `${id.toUpperCase()}@0123abc`,
    `${id} @0123abc`,
    `${id}@ 0123abc`,
    `${id}@@0123abc`,
    `${id}@0123abc@0123abc`,
    `x${id}@0123abc`,
    `${id}x@0123abc`,
    `${value},${value}`,
  ]) {
    assert.equal(refusal(setting), notNamed(), JSON.stringify(setting));
  }
  // The value is never quoted back; the refusal names the value that counts.
  assert.ok(!refusal("launch-gate-not-this@0123abc").includes("launch-gate"));
  // No expected commit (no Preview run has none): nothing can be reserved.
  for (const expectedSha of [
    null,
    "",
    "0123abc",
    "g".repeat(40),
    sha.slice(1),
  ]) {
    assert.equal(
      refusal(value, id, expectedSha),
      "this run has no expected commit (PLAYWRIGHT_EXPECTED_SHA), so the report store cannot be reserved for it",
      JSON.stringify(expectedSha),
    );
  }
  // The webinar and the commit are the caller's, not ones the guard knows:
  // a setting left over from an earlier push or an earlier webinar is
  // refused for the next one, and the next one's own setting is accepted. A
  // guard that compared the setting with a fixed id or commit would pass
  // every case above.
  const nextSha = "fedcba9876".repeat(4);
  assert.equal(refusal(value, id, nextSha), notNamed(id, "fedcba9"));
  assert.equal(refusal(`${id}@fedcba9`, id, nextSha), null);
  const later = "webinar-2027-01-27";
  const leftover = refusal(value, later);
  assert.equal(leftover, notNamed(later));
  assert.ok(!leftover.includes(id), "never quoted back");
  assert.equal(refusal(`${later}@0123abc`, later), null);

  // Codex's sequence: this worker stored one LinkedIn visit, an operator
  // cleared the period, then another rehearsal stored one LinkedIn visit.
  // The counts match, so the ownership check alone accepts rows this run
  // never stored...
  const rows = (counts = {}) =>
    Object.fromEntries(E2E_ROWS.map((key) => [key, counts[key] ?? 0]));
  assert.equal(
    guards.resetOwnershipRefusal(
      { marker: "9001.1.0.0", visits: rows({ linkedin: 1 }) },
      { linkedin: 1 },
    ),
    null,
  );
  // ...so on a shared store, with no reservation, nothing is sent.
  assert.notEqual(refusal(undefined), null);
});

test("§12 Codex W2 round 3 #1 and #2 (static): WB-023's refusals never send a real reset; its clearing proof is a test of its own, checks the reservation before it signs in and the ownership guard before each real reset, and is skipped — never passed — when either refuses", () => {
  const spec = codeOnly("../tests/e2e/features/webinar-report/report.spec.ts");
  // The file's tests in the order they run; each title starts with its ID.
  const starts = [...spec.matchAll(/\btest\(\s*"(WB-\d{3}) /g)].map((m) => ({
    id: m[1],
    at: m.index,
  }));
  assert.deepEqual(
    starts.map((s) => s.id),
    ["WB-022", "WB-023", "WB-023", "WB-021"],
    "WB-023's refusals, then its clearing proof, both before WB-021's limit probe",
  );
  const body = (i) => spec.slice(starts[i].at, starts[i + 1].at);
  const refusals = body(1);
  const proof = body(2);

  // The refusals: every reset they post carries the empty period's marker.
  assert.ok(!refusals.includes("submitReset"), "no reset through the form");
  assert.ok(refusals.includes("marker: EMPTY_PERIOD_MARKER"));
  assert.ok(refusals.includes("marker: refusal.marker"), "the unticked one");
  const posts = [
    ...refusals.matchAll(/postReportForm\(\s*\w+,\s*RESET_PATH,\s*([^,)]+)/g),
  ].map((m) => m[1].trim());
  assert.equal(
    posts.length,
    5,
    "without a session, from another site's page (twice), without the tick, a wrong password",
  );
  for (const fields of posts) {
    assert.match(fields, /^(?:refusal|unticked|\{\s*\.\.\.refusal\b)/, fields);
  }
  // The page's own form too. Its hidden marker is the period shown, and only
  // the browser's required tick stops its button sending it, so the refusals
  // overwrite that field with the empty period's marker, and check that it
  // took, before anything on the page can submit the form (a click, Enter or
  // a script), with no new page load in between.
  assert.ok(
    spec.includes(
      `markerField: () => resetForm().locator('input[type="hidden"][name="marker"]'),`,
    ),
    "the hidden marker of the form the page's button submits",
  );
  assert.match(
    refusals,
    /const \{[^}]*\bmarkerField\b[^}]*\} = startAgainPage\(page\);/,
    "the refusals use that field",
  );
  const overwrite =
    /await markerField\(\)\.evaluate\(\(field, empty\) => \{\s*field\.value = empty;\s*\}, EMPTY_PERIOD_MARKER\);\s*await expect\(markerField\(\), "[^"]*"\)\.toHaveValue\(EMPTY_PERIOD_MARKER\);/.exec(
      refusals,
    );
  assert.ok(overwrite, "the overwrite, and the check that it took");
  const checked = overwrite.index + overwrite[0].length;
  const pageSubmits = [
    ...refusals.matchAll(
      /\.(?:click|dblclick|tap|press|pressSequentially|type|dispatchEvent|requestSubmit|submit)\(|\bsubmitAndFollow\(/g,
    ),
  ].map((m) => m.index);
  assert.ok(pageSubmits.length > 0, "the page's own button is tried");
  for (const at of pageSubmits) {
    assert.ok(at > checked, "an on-page submit comes after the overwrite");
    assert.doesNotMatch(
      refusals.slice(overwrite.index, at),
      /\bpage\.(?:goto|reload|goBack|goForward|setContent)\(|\bopen(?:StartAgain|Period)\(/,
      "with no new page load in between",
    );
  }

  // The clearing proof: the reservation first, before anything is signed in
  // or sent; an unreserved store skips the test. Which way each guard
  // decides is pinned, not only that it is there: an inverted or narrowed
  // check (=== for !==, or "&& a local run") passed this test before the
  // independent check of the round-3 fix (#1).
  const reservation = proof.indexOf(
    "resetReservationRefusal(process.env[RESET_RESERVED_VARIABLE], EVENT.id, target.expectedSha)",
  );
  const signIn = proof.indexOf("openSignedInReport(");
  assert.ok(reservation > 0 && signIn > reservation, "before the sign-in");
  assert.ok(proof.indexOf("reportPassword(") > reservation);
  assert.match(
    proof.slice(0, signIn),
    /const unreserved = resetReservationRefusal\(process\.env\[RESET_RESERVED_VARIABLE\], EVENT\.id, target\.expectedSha\);\s*if \(unreserved !== null\) \{\s*test\.skip\(true, /,
    "any reason (not null) skips the test at once, whatever the target",
  );
  // Without an open campaign with counting on, the test is skipped before
  // the sign-in too: a pass always includes the stale case, whose visit
  // also keeps the period at the clear from being empty.
  const condition = proof.indexOf(
    'if (campaignState.state !== "open" || collection.state !== "on") {',
  );
  assert.ok(condition > reservation && condition < signIn);
  assert.match(
    proof.slice(condition),
    /^if \(campaignState\.state !== "open" \|\| collection\.state !== "on"\) \{\s*test\.skip\(true, /,
  );
  // The ownership guard, on the period shown and this worker's own count:
  // null (the period's counts are this run's) is its only go-ahead, and any
  // reason ends in a skip. It never just returns.
  const guard = proof.slice(
    proof.indexOf("const requireOwnPeriod ="),
    proof.indexOf("const opened ="),
  );
  assert.match(
    guard,
    /^const requireOwnPeriod = \(period, next\) => \{\s*const why = resetOwnershipRefusal\(\{ marker: period\.marker, visits: visitsByRow\(period\.shown\) \}, visitsStoredHere\(\)\);\s*if \(why === null\)\s*return;\s*testInfo\.annotations\.push\(/,
    "decision 2, and only null goes ahead",
  );
  assert.equal(guard.match(/\breturn\b/g)?.length, 1, "one go-ahead only");
  assert.match(
    guard,
    /\btest\.skip\(true, `[^`]*`\);\s*\};\s*$/,
    "any other answer ends in a skip",
  );
  // Nothing else in the clearing proof can end it early or swallow a skip:
  // its only returns are submitReset's answer and the guard's go-ahead, and
  // nothing catches.
  assert.ok(proof.includes("return submitAndFollow(page, target, RESET_PATH,"));
  assert.equal(proof.match(/\breturn\b/g)?.length, 2, "no other return");
  assert.doesNotMatch(proof, /\bcatch\b/, "nothing swallows a skip");
  // Each real reset: guarded since the one before, and no return in its
  // step before it. (Where each guard and step sit, and that no step can
  // skip itself, is checked on the parsed spec in the round-3 second check.)
  const resets = [
    ...proof.matchAll(
      /await submitReset\(\w+\)|postReportForm\(\s*session,\s*RESET_PATH,/g,
    ),
  ].map((m) => m.index);
  assert.equal(resets.length, 3, "the stale case, the clear and the repeat");
  let previous = reservation;
  for (const at of resets) {
    assert.ok(proof.lastIndexOf("requireOwnPeriod(", at) > previous);
    const step = proof.lastIndexOf("test.step(", at);
    assert.ok(step > previous, "each real reset runs in a step of its own");
    assert.doesNotMatch(proof.slice(step, at), /\breturn\b/, "no early return");
    previous = at;
  }
});

/**
 * A spec's code (comments and types removed), parsed. Where a statement sits
 * — at the top of a test's body, inside an `if`, a loop or a callback —
 * decides whether it always runs, and a text search cannot see that: the
 * second independent check of the round-3 fix found guards that a wrapping
 * `if` made conditional while every text check still passed.
 */
const parsedSpec = (path) =>
  ts.createSourceFile(
    "spec.js",
    codeOnly(path),
    ts.ScriptTarget.ES2022,
    true,
    ts.ScriptKind.JS,
  );

/** A node's code on one line: whitespace collapsed, trailing commas gone. */
const flat = (node) =>
  node
    .getText()
    .replace(/\s+/g, " ")
    .replace(/,\s*([}\])])/g, (_, close) => (close === "}" ? " }" : close));

/** Every node under `root`, in source order. */
function nodesUnder(root) {
  const found = [];
  const visit = (node) => {
    found.push(node);
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(root, visit);
  return found;
}

/** The file's top-level `test("<ID> …", …, async (…) => {…})` calls, as "<ID> #<n>". */
function specTests(file) {
  const seen = {};
  return file.statements.flatMap((statement) => {
    const call = ts.isExpressionStatement(statement)
      ? statement.expression
      : null;
    if (!call || !ts.isCallExpression(call)) return [];
    if (call.expression.getText() !== "test") return [];
    const [title, , body] = call.arguments;
    const id = /^[A-Z]{2}-\d{3}/.exec(
      title && ts.isStringLiteral(title) ? title.text : "",
    )?.[0];
    if (!id || !body || !ts.isArrowFunction(body) || !ts.isBlock(body.body)) {
      return [];
    }
    seen[id] = (seen[id] ?? 0) + 1;
    return [{ name: `${id} #${seen[id]}`, statement, block: body.body }];
  });
}

test("§12 Codex W2 round 3, second independent check #1–#3 (static, parsed): every use of the reset's address is on a fixed list; WB-023's refusals never keep or send the period's own marker; the reservation opens the clearing proof, and each real reset is a step of its own right after its own ownership check, on the period it sends; no step can end silently", () => {
  const file = parsedSpec(
    "../tests/e2e/features/webinar-report/report.spec.ts",
  );
  const nodes = nodesUnder(file);
  const tests = specTests(file);
  const named = (name) => tests.find((t) => t.name === name).block;
  const placeOf = (node) => {
    let top = node;
    while (!ts.isSourceFile(top.parent)) top = top.parent;
    if (ts.isImportDeclaration(top)) return "import";
    if (ts.isFunctionDeclaration(top)) return top.name.text;
    return tests.find((t) => t.statement === top)?.name ?? "elsewhere";
  };
  const callsTo = (root, callee) =>
    nodesUnder(root).filter(
      (node) => ts.isCallExpression(node) && flat(node.expression) === callee,
    );
  const refusals = named("WB-023 #1");
  const proof = named("WB-023 #2");

  // #1. Every use of the reset's address, file-wide, in the order written,
  // with its whole call: a new one anywhere (another test posting to it,
  // with any client) or a changed argument (a refusal given the period's
  // own marker) fails here. Nothing spells the address out instead.
  const uses = nodes
    .filter((node) => ts.isIdentifier(node) && node.text === "RESET_PATH")
    .map((node) => {
      let use = node.parent;
      while (
        !ts.isCallExpression(use) &&
        !ts.isTemplateExpression(use) &&
        !ts.isForOfStatement(use) &&
        !ts.isImportDeclaration(use)
      ) {
        use = use.parent;
      }
      return ts.isImportDeclaration(use)
        ? "import"
        : `${placeOf(node)}: ${flat(use)}`;
    });
  assert.deepEqual(uses, [
    "import",
    'startAgainPage: `form[action="${RESET_PATH}"]`',
    "WB-023 #1: postReportForm(api, RESET_PATH, refusal)",
    "WB-023 #1: postReportForm(session, RESET_PATH, refusal, { origin: FOREIGN_ORIGIN })",
    "WB-023 #1: postReportForm(session, RESET_PATH, refusal, { origin: null })",
    "WB-023 #1: `${target.origin}${RESET_PATH}`",
    "WB-023 #1: postReportForm(session, RESET_PATH, unticked)",
    "WB-023 #1: postReportForm(session, RESET_PATH, { ...refusal, password: WRONG_PASSWORD })",
    "WB-023 #2: submitAndFollow(page, target, RESET_PATH, () => deleteButton().click())",
    'WB-023 #2: postReportForm(session, RESET_PATH, { password, campaign: toClear.campaign, marker: toClear.marker, confirm: "yes" })',
    'WB-021 #1: for (const path of [LOGIN_PATH, LOGOUT_PATH, RESET_PATH]) { await expectPlainRefusal(await postReportForm(api, path, { password: WRONG_PASSWORD }, { origin: FOREIGN_ORIGIN }), 403, "responses.forbidden", `POST ${path} from another site\'s page`); }',
  ]);
  assert.doesNotMatch(
    codeOnly("../tests/e2e/features/webinar-report/report.spec.ts"),
    /\/reset\b/,
    "the reset's address is never spelled out",
  );
  // The page's own form is pressed only twice: by the refusals, once its
  // marker is the empty period's (the round-3 test above), and by
  // submitReset. Its tick, password box and button are found only there.
  assert.deepEqual(callsTo(file, "deleteButton").map(placeOf), [
    "WB-023 #1",
    "WB-023 #2",
  ]);
  assert.deepEqual(callsTo(file, "startAgainPage").map(placeOf), [
    "WB-023 #1",
    "WB-023 #2",
  ]);
  for (const key of [
    "startAgain.submit",
    "startAgain.confirm",
    "startAgain.password",
  ]) {
    const where = nodes
      .filter((node) => ts.isStringLiteral(node) && node.text === key)
      .map(placeOf);
    assert.deepEqual(where, ["startAgainPage"], key);
  }

  // #1. The refusals keep only the page's campaign, and their one reset
  // object carries the empty period's marker. No other marker can be read,
  // built or put in: "marker" appears only as a field set to that marker or
  // to refusal.marker, nothing is assigned but the page field's
  // overwrite, and nothing names "marker" in a string or merges objects.
  const refusalTop = refusals.statements.map(flat);
  assert.ok(
    refusalTop.includes(
      "const { campaign } = await openStartAgain(await readReportNumbers(page));",
    ),
    "only the campaign is kept from the confirmation page",
  );
  assert.ok(
    refusalTop.includes(
      'const refusal = { password, campaign, marker: EMPTY_PERIOD_MARKER, confirm: "yes" };',
    ),
  );
  assert.equal(callsTo(refusals, "openStartAgain").length, 1);
  const inRefusals = nodesUnder(refusals);
  for (const node of inRefusals) {
    if (ts.isIdentifier(node) && node.text === "marker") {
      const parent = node.parent;
      const field = ts.isPropertyAssignment(parent) && parent.name === node;
      const copied =
        ts.isPropertyAccessExpression(parent) &&
        flat(parent) === "refusal.marker" &&
        ts.isPropertyAssignment(parent.parent) &&
        parent.parent.initializer === parent;
      assert.ok(field || copied, `marker in ${flat(parent)}`);
      if (field) {
        assert.ok(
          ["EMPTY_PERIOD_MARKER", "refusal.marker"].includes(
            flat(parent.initializer),
          ),
          flat(parent),
        );
      }
    }
    if (ts.isStringLiteralLike(node)) {
      assert.notEqual(node.text, "marker", "no field named in a string");
    }
    if (ts.isIdentifier(node)) {
      assert.ok(!["Object", "Reflect"].includes(node.text), node.text);
    }
  }
  const assigned = inRefusals.filter(
    (node) =>
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
      node.operatorToken.kind <= ts.SyntaxKind.LastAssignment,
  );
  assert.deepEqual(assigned.map(flat), ["field.value = empty"]);

  // #2. The clearing proof opens with the reservation, at the top of its
  // body, after only the timeout and the Preview check: no condition can
  // wrap it, and any reason skips the test at once.
  assert.deepEqual(proof.statements.slice(0, 3).map(flat), [
    "test.setTimeout(240_000);",
    'requireTestDbTarget(target, "WB-023");',
    "const unreserved = resetReservationRefusal(process.env[RESET_RESERVED_VARIABLE], EVENT.id, target.expectedSha);",
  ]);
  assert.match(
    flat(proof.statements[3]),
    /^if \(unreserved !== null\) \{ test\.skip\(true, `[^`]*`\); \}$/,
  );
  // submitReset sends only the period it is given: the form must still carry
  // that period's marker before anything is ticked, typed or clicked, so a
  // reload or another page between the guard and the click fails there.
  const proofTop = proof.statements.map(flat);
  assert.ok(
    proofTop.includes(
      "const { openPeriod, markerField, confirmBox, passwordBox, deleteButton, notice } = startAgainPage(page);",
    ),
  );
  assert.equal(
    proofTop.filter((s) => /^const submitReset = /.test(s)).length,
    1,
  );
  assert.match(
    proofTop.find((s) => /^const submitReset = /.test(s)),
    /^const submitReset = async \(period\) => \{ expectOnTarget\(page, target, "the start-again form"\); expect\(await markerField\(\)\.inputValue\(\), "[^"]*"\)\.toBe\(period\.marker\); await confirmBox\(\)\.check\(\); await fillQuietly\(passwordBox\(\), password, "report password"\); return submitAndFollow\(page, target, RESET_PATH, \(\) => deleteButton\(\)\.click\(\)\); \};$/,
  );
  // Each real reset is a step of its own at the top of the proof's body,
  // sent by a statement at the top of the step, right after a statement of
  // its own that runs the ownership check on the very period it sends: a
  // check made conditional, moved, or run on another period fails here.
  const guards = proof.statements.filter(
    (s) =>
      ts.isExpressionStatement(s) &&
      ts.isCallExpression(s.expression) &&
      flat(s.expression.expression) === "requireOwnPeriod",
  );
  assert.equal(guards.length, 3, "three checks, each a statement of its own");
  assert.equal(callsTo(proof, "requireOwnPeriod").length, 3, "and no other");
  const sends = proof.statements.flatMap((statement, at) =>
    nodesUnder(statement)
      .filter(
        (node) =>
          ts.isCallExpression(node) &&
          (flat(node.expression) === "submitReset" ||
            (flat(node.expression) === "postReportForm" &&
              flat(node.arguments[1]) === "RESET_PATH")),
      )
      .map((node) => ({ node, at })),
  );
  assert.deepEqual(
    sends.map(({ node }) => flat(node).slice(0, 34)),
    [
      "submitReset(opened)",
      "submitReset(toClear)",
      "postReportForm(session, RESET_PATH",
    ],
    "the stale case, the clear and the repeat",
  );
  for (const { node, at } of sends) {
    const step = proof.statements[at];
    const stepCall =
      ts.isExpressionStatement(step) &&
      ts.isAwaitExpression(step.expression) &&
      ts.isCallExpression(step.expression.expression)
        ? step.expression.expression
        : null;
    assert.ok(stepCall && flat(stepCall.expression) === "test.step");
    const callback = stepCall.arguments[1];
    assert.ok(ts.isArrowFunction(callback) && ts.isBlock(callback.body));
    // The statement that sends it, reached only through links that always
    // run (an await, a call's argument, a declaration): no `if`, `?:`, `&&`,
    // loop or callback around it.
    let statement = node;
    while (
      !ts.isExpressionStatement(statement) &&
      !ts.isVariableStatement(statement)
    ) {
      statement = statement.parent;
      assert.ok(
        ts.isAwaitExpression(statement) ||
          ts.isCallExpression(statement) ||
          ts.isVariableDeclaration(statement) ||
          ts.isVariableDeclarationList(statement) ||
          ts.isExpressionStatement(statement) ||
          ts.isVariableStatement(statement),
        `sent unconditionally, not inside ${ts.SyntaxKind[statement.kind]}`,
      );
    }
    assert.equal(
      statement.parent,
      callback.body,
      "sent by a statement at the top of its step",
    );
    const guard = proof.statements[at - 1];
    assert.ok(guards.includes(guard), "right after its ownership check");
    const checked = flat(guard.expression.arguments[0]);
    if (flat(node.expression) === "submitReset") {
      assert.equal(node.arguments.length, 1);
      assert.equal(flat(node.arguments[0]), checked, "the period checked");
      assert.equal(
        flat(proof.statements[at - 2]),
        `const ${checked} = await openPeriod();`,
      );
    } else {
      assert.equal(checked, "await openPeriod()", "the period now shown");
    }
  }

  // #3. Nothing can end either WB-023 test, or one of its steps, silently. A
  // step's skip() ends only its step and the test goes on and can pass, so
  // no step callback takes its step; the only skip is test.skip(true, …),
  // which reports the whole test skipped; nothing marks a test as expected
  // to fail or to be fixed.
  for (const [name, block] of [
    ["the refusals", refusals],
    ["the clearing proof", proof],
  ]) {
    for (const step of callsTo(block, "test.step")) {
      const callback = step.arguments[1];
      assert.ok(
        (ts.isArrowFunction(callback) || ts.isFunctionExpression(callback)) &&
          callback.parameters.length === 0,
        `${name}: ${flat(step).slice(0, 60)}`,
      );
    }
    for (const node of nodesUnder(block)) {
      if (!ts.isIdentifier(node)) continue;
      if (!["skip", "fixme", "fail"].includes(node.text)) continue;
      const call = node.parent.parent;
      assert.ok(
        flat(node.parent) === "test.skip" &&
          ts.isCallExpression(call) &&
          call.expression === node.parent &&
          call.arguments[0]?.kind === ts.SyntaxKind.TrueKeyword,
        `${name}: ${flat(node.parent)}`,
      );
    }
  }
});

test("§12 Codex W2 round 3, independent check of the fix #2 (static): when no row shows “—”, WB-021's row in the gate's report says so and where “—” is proven — that note goes ahead of the line's own", () => {
  // The gate's report shows a passing line's first note, and Playwright
  // lists a test's own annotation before any it adds while running.
  const rowsTool = readFileSync(
    new URL("tests/e2e/tools/report-rows.mjs", ROOT),
    "utf8",
  );
  assert.ok(
    rowsTool.includes('annotations.find((a) => a.type === "note")'),
    "the gate's report reads a passing line's first note",
  );
  const spec = codeOnly("../tests/e2e/features/webinar-report/report.spec.ts");
  const wb021 = spec.slice(spec.indexOf('test("WB-021 '));
  assert.match(
    wb021,
    /^test\("WB-021 [^"]*", \{\s*tag: \[[^\]]*\],\s*annotation: \{\s*type: "note",/,
    "WB-021 has a note of its own",
  );
  // "—" seen: noted after the line's own note. Not seen (every row has
  // visits on a run that did not clear the period): noted ahead of it, with
  // where "—" is proven instead and which run shows it.
  const note =
    /if \(empty\.length > 0\) \{\s*testInfo\.annotations\.push\(\{\s*type: "note",\s*description: `“—” shown for the \$\{empty\.length\} row\(s\) with no visits\.`,\s*\}\);\s*\}\s*else \{\s*testInfo\.annotations\.unshift\(\{\s*type: "note",\s*description: `Every row had visits on this run, so no row showed “—”: here “—” for no visits rests on the unit suite \(([^)]*)\)\. A run whose WB-023 clearing proof clears the period \(it needs \$\{RESET_RESERVED_VARIABLE\}\) shows it\./.exec(
      wb021,
    );
  assert.ok(note, "the gap goes first, only when no row showed “—”");
  // The unit tests it names are in this file.
  const self = readFileSync(new URL(import.meta.url), "utf8");
  for (const name of note[1].split(", ")) {
    assert.ok(self.includes(`\ntest("${name}`), `${name}: a test here`);
  }
});

// ── Static checks ───────────────────────────────────────────────────────────

test("static: browser modules stay browser-safe and import no server module; the hook runs at exactly two places", () => {
  const allowed = {
    "lib/webinar-campaign/attribution.ts": [],
    "lib/webinar-campaign/arrival-tab.ts": ["./attribution"],
    "lib/webinar-campaign/validation.ts": ["./attribution"],
    "lib/webinar-campaign/report-copy.ts": [],
    "app/conversation/arrival-counter.tsx": [
      "react",
      "@/lib/webinar-campaign/arrival-tab",
      "@/lib/webinar-campaign/attribution",
    ],
    "app/report/copy-link-button.tsx": ["lucide-react", "react"],
    "app/report/start-again/submit-once-button.tsx": ["react"],
  };
  for (const [file, expected] of Object.entries(allowed)) {
    const code = codeOnly(file);
    assert.deepEqual(valueImports(code).sort(), [...expected].sort(), file);
    assert.ok(!/Object\.hasOwn\b/.test(code), `${file}: Object.hasOwn`);
    assert.ok(!/\.at\(/.test(code), `${file}: Array.prototype.at`);
    assert.ok(!/\bprocess\./.test(code), `${file}: process`);
  }
  for (const file of [
    "app/conversation/arrival-counter.tsx",
    "app/report/copy-link-button.tsx",
    "app/report/start-again/submit-once-button.tsx",
  ]) {
    assert.ok(sourceText(file).startsWith('"use client";'), file);
  }
  for (const file of [
    "app/report/page.tsx",
    "app/report/start-again/page.tsx",
  ]) {
    assert.ok(
      !sourceText(file).includes('"use client"'),
      `${file} is a server page`,
    );
  }
  const seatImports = valueImports(codeOnly("app/conversation/seat-form.tsx"));
  assert.ok(seatImports.includes("@/lib/webinar-campaign/arrival-tab"));
  for (const spec of seatImports) {
    assert.ok(
      !/report-(settings|crypto|store|hook|handlers)|\/config$|\/campaign$|handler|throttling|audience|\/arrival$/.test(
        spec,
      ),
      `the seat form imports ${spec}`,
    );
  }
  const handlerCode = codeOnly("lib/webinar-campaign/handler.ts");
  assert.equal(
    handlerCode.split("await recordForReport(").length - 1,
    2,
    "the hook runs at exactly two places",
  );
  const page = sourceText("app/conversation/page.tsx");
  assert.equal(page.split("<ArrivalCounter").length - 1, 1, "mounted once");
  assert.match(
    page,
    /collect=\{readCollectionState\(process\.env\)\.kind === "on"\}/,
  );
});

test("static: server-only modules say so; secrets stay in them", () => {
  for (const file of [
    "report-settings.ts",
    "report-crypto.ts",
    "report-store.ts",
    "report-hook.ts",
    "report-handlers.ts",
    "arrival.ts",
  ]) {
    assert.match(
      sourceText(`lib/webinar-campaign/${file}`),
      /Server-side only/,
      file,
    );
  }
  assert.ok(
    codeOnly("lib/webinar-campaign/report-crypto.ts").includes('"node:crypto"'),
  );
});

test("static: no client bundle can reach a report secret or a server-only campaign module", () => {
  const SERVER_ONLY =
    /\/lib\/webinar-campaign\/(report-settings|report-crypto|report-store|report-hook|report-handlers|arrival|handler|throttling|audience|config|campaign)\.ts$/;
  const files = sourceFiles(SRC);
  const clientFiles = files.filter((url) =>
    USE_CLIENT.test(readFileSync(url, "utf8")),
  );
  for (const expected of [
    "/app/conversation/arrival-counter.tsx",
    "/app/conversation/seat-form.tsx",
    "/app/report/copy-link-button.tsx",
    "/app/report/start-again/submit-once-button.tsx",
  ]) {
    assert.ok(
      clientFiles.some((url) => url.href.endsWith(expected)),
      `${expected} is a client file`,
    );
  }
  // The walk really follows imports (so the checks below can bite).
  const seatGraph = runtimeGraph(
    new URL("app/conversation/seat-form.tsx", SRC),
  ).map((url) => url.pathname);
  for (const loaded of [
    "/lib/webinar-campaign/arrival-tab.ts",
    "/lib/webinar-campaign/attribution.ts",
    "/lib/webinar-campaign/validation.ts",
  ]) {
    assert.ok(
      seatGraph.some((path) => path.endsWith(loaded)),
      `the seat form loads ${loaded}`,
    );
  }
  for (const entry of clientFiles) {
    for (const url of runtimeGraph(entry)) {
      const where = `${entry.pathname} → ${url.pathname}`;
      assert.doesNotMatch(url.href, SERVER_ONLY, where);
      const text = readFileSync(url, "utf8");
      for (const name of [
        "BF_REPORT_PASSWORD",
        "BF_REPORT_SECRET",
        "SUPABASE_SECRET_KEY",
      ]) {
        assert.ok(!text.includes(name), `${where} names ${name}`);
      }
    }
  }
  for (const url of files) {
    assert.ok(
      !/NEXT_PUBLIC_(BF_REPORT|SUPABASE_SECRET)/.test(
        readFileSync(url, "utf8"),
      ),
      `${url.pathname}: a report secret behind NEXT_PUBLIC_`,
    );
  }
});

test("static: the documented limits — tab counting, key rotation, the hook in W1's step 13", () => {
  const tab = sourceText("lib/webinar-campaign/arrival-tab.ts");
  const tabHeader = tab.slice(0, tab.indexOf("export type TabStore"));
  assert.match(tabHeader, /Storage blocked/);
  assert.match(tabHeader, /cross-site/);
  assert.match(tabHeader, /Duplicate tab/);
  const cryptoText = sourceText("lib/webinar-campaign/report-crypto.ts");
  assert.match(
    cryptoText,
    /Rotation: a new secret OR a new password ends every session/,
  );
  assert.match(cryptoText, /de-duplication restarts/);
  assert.match(
    sourceText("lib/webinar-campaign/handler.ts"),
    /13\. Mailchimp[\s\S]*report-hook\.ts/,
  );
});

/** The comment block before the first statement. */
function commentHeader(text) {
  const lines = text.split("\n");
  const end = lines.findIndex(
    (line) => line.trim() !== "" && !line.trimStart().startsWith("--"),
  );
  return lines.slice(0, end).join("\n");
}

test("§7 SQL headers: apply order (TEST first, then PROD) and app rollback in the up file; a loud warning in the down file", () => {
  const up = commentHeader(sqlText("003_webinar_report.up.sql"));
  assert.match(up, /SQL Editor/);
  assert.match(up, /TEST project first/);
  assert.match(up, /PROD project before/);
  assert.match(up, /app rollback/i);
  const down = commentHeader(sqlText("003_webinar_report.down.sql"));
  assert.match(down, /THIS DESTROYS DATA/);
  assert.match(down, /Writers have stopped/i);
  assert.match(down, /backup/i);
});

test("§7 README: the 003 row and a role-denial probe for every table operation, function and the sequence, as anon and as authenticated", () => {
  const readme = sqlText("README.md");
  assert.match(readme, /^\| 003 \| `003_webinar_report\.up\.sql`/m);
  assert.match(readme, /^## Verifying 003/m);
  const probes = readme
    .split("\n")
    .filter((line) =>
      /^begin; set local role (anon|authenticated); .* rollback;$/.test(line),
    );
  for (const role of ["anon", "authenticated"]) {
    const mine = probes.filter((line) =>
      line.includes(`set local role ${role};`),
    );
    for (const table of ["webinar_report_visits", "webinar_report_people"]) {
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
    for (const fn of Object.keys(RPC_PARAMS).concat("webinar_report_marker")) {
      assert.ok(
        mine.some((line) => line.includes(`select public.${fn}(`)),
        `${role}: ${fn}`,
      );
    }
    assert.ok(
      mine.some((line) =>
        line.includes("nextval('public.webinar_report_stamp')"),
      ),
      `${role}: the sequence`,
    );
  }
});

// ── Leak check (runs last) ──────────────────────────────────────────────────

test("no report password, secret, store key, limiter token, person code or submitted address in any response, page or log line", () => {
  // Enough material that the check means something (about 370 today).
  assert.ok(
    OUTPUTS.length > 200,
    `checked ${OUTPUTS.length} responses and pages`,
  );
  assert.ok(LOGS.length > 30, `checked ${LOGS.length} log lines`);
  const everything = [...OUTPUTS, ...LOGS].join("\n");
  const lower = everything.toLowerCase();
  const secrets = [
    PASSWORD,
    SECRET,
    SECRET2,
    STORE_KEY,
    LIMITER_TOKEN,
    MAILCHIMP_KEY,
    ZOOM,
  ];
  secrets.forEach((value, i) => {
    assert.ok(!everything.includes(value), `secret #${i} leaked`);
  });
  for (const address of SUBMITTED) {
    const normal = address.trim().toLowerCase();
    assert.ok(!lower.includes(normal), `an address leaked: ${normal}`);
  }
  assert.ok(!lower.includes("@example."), "no address at all");
  for (const address of SUBMITTED) {
    for (const campaignId of [CID, OTHER_CID, CAMPAIGN.id]) {
      for (const secret of [SECRET, SECRET2]) {
        const code = expectedPersonCode(address, campaignId, secret);
        assert.ok(!everything.includes(code), "a person code leaked");
      }
    }
  }
  // A boolean, so a failure never prints the whole corpus.
  assert.ok(
    !/(^|[^0-9a-f])[0-9a-f]{64}(?![0-9a-f])/.test(everything),
    "nothing shaped like a person code",
  );
  for (const line of LOGS) {
    assert.match(line, /^\[(report|arrival|conversation)\] /, line);
    assert.ok(!line.includes("bf_report_session"), "no cookie in a log line");
  }
});
