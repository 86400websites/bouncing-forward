import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { compileFunction } from "node:vm";
import ts from "typescript";

// W1 webinar campaign — unit tests with fake providers (Mailchimp, Upstash)
// and an injected clock. No env files, no network, no new dependencies:
// the real TypeScript sources are transpiled and run with injected
// `process.env`, `fetch` and `console`, like the other files in tests/unit.
// Unlike their loader, this one follows the modules' relative ("./x") and
// "@/..." imports, so each test runs the real module graph.

const require = createRequire(import.meta.url);
const SRC = new URL("../../src/", import.meta.url);
const ROOT = new URL("../../", import.meta.url);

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

const quiet = { log() {}, info() {}, warn() {}, error() {} };

/** A fresh module graph per call (module-level state never leaks between tests). */
function loader({ env = {}, fetch, mocks = {}, console: con = quiet } = {}) {
  const cache = new Map();
  const load = (url) => {
    if (cache.has(url.href)) return cache.get(url.href).exports;
    const output = ts.transpileModule(readFileSync(url, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
      },
    }).outputText;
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

const L = loader();
const { EVENT } = L("lib/webinar-campaign/event.ts");
const { campaignFor, CAMPAIGN, RETIRED_TAGS } = L(
  "lib/webinar-campaign/campaign.ts",
);
const config = L("lib/webinar-campaign/config.ts");
const timing = L("lib/webinar-campaign/timing.ts");
const { COPY } = L("lib/webinar-campaign/copy.ts");

// ── Fixtures ───────────────────────────────────────────────────────────────

/** An approved event (tests never depend on the real event's approval). */
function eventFixture(overrides = {}) {
  return {
    ...EVENT,
    approved: true,
    id: "webinar-2027-01-27",
    sessions: [{ id: "main", time: "1900" }],
    meetingMode: "join",
    ...overrides,
  };
}

const EVENT_FX = eventFixture();
const DEF = campaignFor(EVENT_FX);
const START = "2027-01-27T19:00:00+02:00"; // 17:00 UTC
const START_MS = Date.parse("2027-01-27T17:00:00Z");
const ZOOM = "https://us06web.zoom.us/j/1234567890?pwd=abc";

const BASE_ENV = {
  BF_WEBINAR_STARTS_AT: START,
  BF_WEBINAR_ZOOM_URL: ZOOM,
};

function ready(env = BASE_ENV, definition = DEF) {
  const result = config.readCampaignConfig(env, definition);
  assert.equal(result.kind, "ready", JSON.stringify(result));
  return result.campaign;
}

const at = (ms) => new Date(ms);

// ── config ─────────────────────────────────────────────────────────────────

test("WB-001 no start setting → dormant", () => {
  assert.equal(config.readCampaignConfig({}, DEF).kind, "dormant");
  assert.equal(
    config.readCampaignConfig({ BF_WEBINAR_STARTS_AT: "  " }, DEF).kind,
    "dormant",
  );
});

test("WB-002 the committed event cannot switch on until approved", () => {
  const unapproved = campaignFor({ ...EVENT_FX, approved: false });
  const result = config.readCampaignConfig(BASE_ENV, unapproved);
  assert.equal(result.kind, "invalid");
  assert.match(result.problems.join(" "), /pending approval/);
});

test("WB-002 every invalid setting is refused by name, never by value", () => {
  const cases = [
    [{ BF_WEBINAR_STARTS_AT: "2027-01-27T19:00:00" }, "BF_WEBINAR_STARTS_AT"],
    [
      { BF_WEBINAR_STARTS_AT: "2027-02-30T19:00:00+02:00" },
      "BF_WEBINAR_STARTS_AT",
    ],
    [{ BF_WEBINAR_STARTS_AT: "2027-01-27T19:05:00+02:00" }, "quarter hour"],
    [{ BF_WEBINAR_ZOOM_URL: "http://zoom.us/j/1" }, "BF_WEBINAR_ZOOM_URL"],
    [
      { BF_WEBINAR_ZOOM_URL: "https://zoom.us.evil.example/j/1" },
      "BF_WEBINAR_ZOOM_URL",
    ],
    [{ BF_WEBINAR_ZOOM_URL: "https://a:b@zoom.us/j/1" }, "BF_WEBINAR_ZOOM_URL"],
    [
      { BF_WEBINAR_ZOOM_URL: "https://zoom.us/j/123?tk=personal" },
      "personal joining link",
    ],
    [
      { BF_WEBINAR_ZOOM_URL: "https://zoom.us/meeting/register/abc" },
      "shared Zoom joining link",
    ],
    [
      { BF_WEBINAR_REPLAY_URL: "https://evil.example/v" },
      "BF_WEBINAR_REPLAY_URL",
    ],
    [
      { BF_WEBINAR_OFFER_ENDS_AT: "2027-01-27T17:30:00+02:00" },
      "after the last session ends",
    ],
    [
      { BF_WEBINAR_OFFER_CODE: "SAVE20" },
      "set without BF_WEBINAR_OFFER_ENDS_AT",
    ],
    [
      {
        BF_WEBINAR_OFFER_ENDS_AT: "2027-02-03T23:59:00+02:00",
        BF_WEBINAR_OFFER_CODE: "no!",
      },
      "BF_WEBINAR_OFFER_CODE",
    ],
  ];
  for (const [patch, expected] of cases) {
    const env = { ...BASE_ENV, ...patch };
    const result = config.readCampaignConfig(env, DEF);
    assert.equal(result.kind, "invalid", JSON.stringify(patch));
    const text = result.problems.join(" | ");
    assert.ok(text.includes(expected), `${expected} in ${text}`);
    for (const value of Object.values(patch)) {
      assert.ok(!text.includes(value), "a problem never repeats a value");
    }
  }
});

test("WB-002 registration mode needs a registration link", () => {
  const def = campaignFor({ ...EVENT_FX, meetingMode: "registration" });
  const env = {
    ...BASE_ENV,
    BF_WEBINAR_ZOOM_URL: "https://us06web.zoom.us/meeting/register/AbC_123",
  };
  assert.equal(config.readCampaignConfig(env, def).kind, "ready");
  assert.equal(config.readCampaignConfig(BASE_ENV, def).kind, "invalid");
});

test("tags derive from the event id; earlier events' tags are retired", () => {
  assert.equal(DEF.sessions[0].seatTag, "webinar-2027-01-27-1900");
  assert.equal(DEF.noOfferTag, "webinar-2027-01-27-no-offer");
  assert.equal(DEF.exclusionTag, "webinar");
  assert.deepEqual(DEF.buyerTags, ["premium"]);
  assert.ok(RETIRED_TAGS.includes("webinar-oct21-1900"));
  assert.ok(RETIRED_TAGS.includes("webinar-nov05"));
  const reused = campaignFor({
    ...EVENT_FX,
    id: "webinar-oct21",
    sessions: [{ id: "main", time: "1900" }],
  });
  assert.equal(config.readCampaignConfig(BASE_ENV, reused).kind, "invalid");
  // A second session uses the suffixed settings.
  const two = campaignFor({
    ...EVENT_FX,
    sessions: [
      { id: "am", time: "1000" },
      { id: "pm", time: "1900" },
    ],
  });
  assert.equal(two.sessions[1].startsAtSetting, "BF_WEBINAR_STARTS_AT_PM");
  assert.equal(two.sessions[1].meetingUrlSetting, "BF_WEBINAR_ZOOM_URL_PM");
});

test("the committed event is consistent: a new, well-formed event id", () => {
  assert.match(EVENT.id, /^webinar-\d{4}-\d{2}-\d{2}$/);
  assert.ok(!RETIRED_TAGS.some((tag) => tag.startsWith(EVENT.id)));
  assert.equal(CAMPAIGN.title, EVENT.page.headline);
  for (const session of EVENT.sessions) assert.match(session.time, /^\d{4}$/);
});

// ── timing ─────────────────────────────────────────────────────────────────

test("WB-003 a seat is open until the exact start, closed from it", () => {
  const campaign = ready();
  const session = campaign.sessions[0];
  assert.equal(timing.isSessionOpen(session, at(START_MS - 1)), true);
  assert.equal(timing.isSessionOpen(session, at(START_MS)), false);
  assert.equal(timing.isRegistrationOpen(campaign, at(START_MS - 1)), true);
  assert.equal(timing.isRegistrationOpen(campaign, at(START_MS)), false);
});

test("WB-007 the offer is open until the exact deadline", () => {
  const ends = "2027-02-03T23:59:00+02:00";
  const campaign = ready({ ...BASE_ENV, BF_WEBINAR_OFFER_ENDS_AT: ends });
  const deadline = Date.parse(ends);
  assert.equal(timing.offerState(campaign, at(deadline - 1)), "open");
  assert.equal(timing.offerState(campaign, at(deadline)), "ended");
  assert.equal(timing.offerState(ready(), at(deadline)), "none");
  assert.equal(timing.replayState(ready()), "pending");
  assert.equal(
    timing.replayState(
      ready({ ...BASE_ENV, BF_WEBINAR_REPLAY_URL: "https://youtu.be/abc" }),
    ),
    "ready",
  );
});

test("the seven-message plan for one SAST session with an offer", () => {
  const campaign = ready({
    ...BASE_ENV,
    BF_WEBINAR_OFFER_ENDS_AT: "2027-02-03T23:59:00+02:00",
  });
  const plan = timing.emailPlan(campaign);
  const byId = Object.fromEntries(plan.map((e) => [e.id, e]));
  assert.deepEqual(
    plan.map((e) => e.id),
    ["01", "02", "03", "04", "05", "06", "07"],
  );
  assert.equal(byId["01"].kind, "flow");
  assert.equal(byId["01"].triggerTag, "webinar-2027-01-27-1900");
  const utc = (id) => byId[id].sendAt.toISOString();
  assert.equal(utc("02"), "2027-01-26T17:00:00.000Z"); // 24 h before
  assert.equal(utc("03"), "2027-01-27T16:00:00.000Z"); // 1 h before
  assert.equal(utc("04"), "2027-01-27T17:00:00.000Z"); // at the start
  assert.equal(utc("05"), "2027-01-28T07:00:00.000Z"); // next day 09:00 SAST
  assert.equal(utc("06"), "2027-01-31T07:00:00.000Z"); // +4 days 09:00 SAST
  assert.equal(utc("07"), "2027-02-03T07:00:00.000Z"); // offer-end date 09:00
  assert.equal(byId["05"].holdUntilReplay, true);
  assert.equal(byId["06"].audience, "registered-non-buyers");
  assert.deepEqual(
    timing.planProblems(campaign, plan, at(Date.parse("2027-01-01T00:00:00Z"))),
    [],
  );
  assert.deepEqual(Object.keys(timing.EMAIL_NAMES), [
    "01",
    "02",
    "03",
    "04",
    "05",
    "06",
    "07",
  ]);
});

test("without an offer there are no sales emails; past and out-of-order sends are flagged", () => {
  const campaign = ready();
  assert.deepEqual(
    timing.emailPlan(campaign).map((e) => e.id),
    ["01", "02", "03", "04", "05"],
  );
  const late = timing.planProblems(
    campaign,
    timing.emailPlan(campaign),
    at(START_MS),
  );
  assert.ok(late.some((p) => p.startsWith("02: send time has passed")));
  const early = ready({
    ...BASE_ENV,
    BF_WEBINAR_OFFER_ENDS_AT: "2027-01-29T23:59:00+02:00",
  });
  const problems = timing.planProblems(
    early,
    timing.emailPlan(early),
    at(Date.parse("2027-01-01T00:00:00Z")),
  );
  assert.ok(
    problems.some((p) =>
      p.startsWith("06: offer questions would go out after the offer ends"),
    ),
  );
});

test("two sessions: reminders per session, shared follow-ups once", () => {
  const def = campaignFor({
    ...EVENT_FX,
    sessions: [
      { id: "am", time: "1000" },
      { id: "pm", time: "1900" },
    ],
  });
  const env = {
    BF_WEBINAR_STARTS_AT: "2027-01-27T10:00:00+02:00",
    BF_WEBINAR_ZOOM_URL: ZOOM,
    BF_WEBINAR_STARTS_AT_PM: START,
    BF_WEBINAR_ZOOM_URL_PM: "https://us06web.zoom.us/j/999",
  };
  const plan = timing.emailPlan(ready(env, def));
  assert.equal(plan.filter((e) => e.id === "01").length, 2);
  assert.equal(plan.filter((e) => e.id === "02").length, 2);
  assert.equal(plan.filter((e) => e.id === "05").length, 1);
  assert.ok(
    plan
      .filter((e) => e.id === "02")
      .every((e) => e.audience === "session-seat"),
  );
});

test("time-zone arithmetic survives daylight saving", () => {
  const instant = timing.zonedTimeToInstant(
    { year: 2027, month: 3, day: 14, hour: 12, minute: 0, second: 0 },
    "America/New_York",
  );
  assert.equal(instant.toISOString(), "2027-03-14T16:00:00.000Z");
  assert.equal(
    timing.formatLocalDate(at(START_MS), "Africa/Johannesburg"),
    "Wednesday 27 January 2027",
  );
  assert.equal(
    timing.formatLocalTime(at(START_MS), "Africa/Johannesburg"),
    "19:00",
  );
});

// ── calendar + public routes ───────────────────────────────────────────────

const routes = L("lib/webinar-campaign/public-routes.ts");
const calendar = L("lib/webinar-campaign/calendar.ts");
const SITE = "https://www.bouncing-forward.com";

function get(path) {
  return new Request(`http://localhost${path}`);
}

test("WB-005 join: 307 to the configured meeting, uncached; late arrivals; then the replay page", () => {
  const deps = (ms) => ({ env: BASE_ENV, definition: DEF, now: () => at(ms) });
  for (const ms of [START_MS - 86_400_000, START_MS + 30 * 60_000]) {
    const res = routes.handleJoin(
      get("/conversation/join?session=evil&x=https://evil.example"),
      deps(ms),
    );
    // Unknown session ids are refused; the plain link works.
    assert.equal(res.status, 404);
    const ok = routes.handleJoin(
      get("/conversation/join?next=https://evil.example"),
      deps(ms),
    );
    assert.equal(ok.status, 307);
    assert.equal(ok.headers.get("location"), ZOOM);
    assert.match(ok.headers.get("cache-control"), /no-store/);
    assert.match(ok.headers.get("x-robots-tag"), /noindex/);
  }
  const endMs = START_MS + 60 * 60_000;
  const graceEnd = endMs + routes.JOIN_GRACE_MS;
  assert.equal(
    routes
      .handleJoin(get("/conversation/join"), deps(graceEnd - 1))
      .headers.get("location"),
    ZOOM,
  );
  assert.equal(
    routes
      .handleJoin(get("/conversation/join"), deps(graceEnd))
      .headers.get("location"),
    "/conversation/replay",
  );
});

test("WB-001 join, calendar and other methods answer 404 while dormant; 503 when invalid", () => {
  const dormant = {
    env: {},
    definition: DEF,
    now: () => at(START_MS),
    siteUrl: SITE,
  };
  assert.equal(
    routes.handleJoin(get("/conversation/join"), dormant).status,
    404,
  );
  assert.equal(
    routes.handleCalendar(get("/conversation/calendar.ics"), dormant).status,
    404,
  );
  assert.equal(routes.handlePublicOtherMethod(dormant).status, 404);
  const on = { ...dormant, env: BASE_ENV };
  const other = routes.handlePublicOtherMethod(on);
  assert.equal(other.status, 405);
  assert.equal(other.headers.get("allow"), "GET, HEAD");
  const invalid = {
    ...dormant,
    env: { ...BASE_ENV, BF_WEBINAR_ZOOM_URL: "nope" },
  };
  assert.equal(
    routes.handleJoin(get("/conversation/join"), invalid).status,
    503,
  );
});

test("WB-006 the calendar file: CRLF, folded, escaped, stable UID, UTC times, BF link only", () => {
  const deps = {
    env: BASE_ENV,
    definition: DEF,
    now: () => at(START_MS - 5 * 86_400_000),
    siteUrl: SITE,
  };
  const res = routes.handleCalendar(get("/conversation/calendar.ics"), deps);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "text/calendar; charset=utf-8");
  assert.match(
    res.headers.get("content-disposition"),
    /^attachment; filename="[a-z0-9-]+\.ics"$/,
  );
  return res.text().then((body) => {
    assert.ok(
      body.includes("\r\n") && !/[^\r]\n/.test(body),
      "CRLF line endings only",
    );
    for (const line of body.split("\r\n")) {
      assert.ok(Buffer.byteLength(line, "utf8") <= 75, `folded: ${line}`);
    }
    const unfolded = body.replace(/\r\n /g, "");
    assert.match(unfolded, /UID:webinar-2027-01-27-main@bouncing-forward\.com/);
    assert.match(unfolded, /DTSTART:20270127T170000Z/);
    assert.match(unfolded, /DTEND:20270127T180000Z/);
    assert.ok(unfolded.includes(`${SITE}/conversation/join`));
    assert.ok(!unfolded.includes("zoom.us"), "never the meeting address");
    const second = routes.handleCalendar(
      get("/conversation/calendar.ics"),
      deps,
    );
    return second.text().then((again) => {
      assert.equal(
        again.match(/UID:[^\r]+/)[0],
        unfolded.match(/UID:[^\r]+/)[0],
      );
    });
  });
});

test("WB-006 calendar text escaping and the Google link", () => {
  assert.equal(calendar.escapeIcsText("a,b;c\\d\ne"), "a\\,b\\;c\\\\d\\ne");
  const campaign = ready();
  const google = new URL(
    calendar.googleCalendarUrl({
      campaign,
      session: campaign.sessions[0],
      siteUrl: SITE,
    }),
  );
  assert.equal(google.hostname, "calendar.google.com");
  assert.equal(
    google.searchParams.get("dates"),
    "20270127T170000Z/20270127T180000Z",
  );
  assert.ok(
    google.searchParams.get("location").startsWith(`${SITE}/conversation/join`),
  );
  assert.ok(!google.toString().includes("zoom.us"));
});

// ── validation + origin ────────────────────────────────────────────────────

const validation = L("lib/webinar-campaign/validation.ts");

function body(overrides = {}) {
  return {
    intent: "seat",
    email: " Ann@Example.com ",
    first_name: "Ann",
    last_name: "",
    country: "",
    session: "",
    bf_trap: "",
    ...overrides,
  };
}

test("WB-004 a seat needs a first name and email; last name and country are optional", () => {
  const campaign = ready();
  const ok = validation.parseSubmission(body(), campaign);
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.submission, {
    intent: "seat",
    email: "Ann@Example.com",
    firstName: "Ann",
    lastName: null,
    country: null,
    sessionId: "main",
  });
  assert.equal(
    validation.normaliseEmail(ok.submission.email),
    "ann@example.com",
  );
  const cases = [
    [body({ first_name: "" }), "invalid_name", "first_name"],
    [body({ email: "not-an-email" }), "invalid_email", "email"],
    [body({ country: "Atlantis" }), "invalid_country", "country"],
    [body({ session: "pm" }), "invalid_session", "session"],
    [body({ intent: "toolkit" }), "invalid_request", "intent"],
    [body({ tags: "premium" }), "invalid_request", "tags"],
    [body({ first_name: 7 }), "invalid_request", "first_name"],
    [body({ bf_trap: "x" }), "bot", null],
    [null, "invalid_request", null],
    [["seat"], "invalid_request", null],
  ];
  for (const [input, error, field] of cases) {
    const result = validation.parseSubmission(input, campaign);
    assert.equal(result.ok, false, JSON.stringify(input));
    assert.equal(result.error, error);
    assert.equal(result.field, field);
  }
});

test("WB-008 origin: only this very site's pages may post", () => {
  const origin = L("lib/webinar-campaign/origin.ts");
  const headers = (h) => new Headers(h);
  assert.equal(
    origin.isSameOriginRequest(
      headers({ host: "localhost:3000", origin: "http://localhost:3000" }),
    ),
    true,
  );
  assert.equal(
    origin.isSameOriginRequest(headers({ host: "localhost:3000" })),
    false,
  );
  assert.equal(
    origin.isSameOriginRequest(
      headers({ host: "localhost:3000", origin: "https://evil.example" }),
    ),
    false,
  );
  assert.equal(
    origin.isSameOriginRequest(
      headers({
        host: "localhost:3000",
        origin: "http://localhost:3000",
        "sec-fetch-site": "cross-site",
      }),
    ),
    false,
  );
});

// ── fake providers ─────────────────────────────────────────────────────────

const LIMITER_ENV = {
  UPSTASH_REDIS_REST_URL: "https://test-db.upstash.io",
  UPSTASH_REDIS_REST_TOKEN: "test-token",
};
const MAILCHIMP_ENV = {
  MAILCHIMP_API_KEY: "unit-key-us6",
  MAILCHIMP_AUDIENCE_ID: "aud1",
};
const FULL_ENV = { ...BASE_ENV, ...LIMITER_ENV, ...MAILCHIMP_ENV };

/** Upstash REST fake: fixed windows with expiries, per-key counters. */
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
 * Mailchimp fake: members by hash with status, tags and merge fields.
 * `fail(method, path, n)` may return a Response to inject a failure for
 * the n-th matching call.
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

function createHashFor(email) {
  return require("node:crypto")
    .createHash("md5")
    .update(email.trim().toLowerCase())
    .digest("hex");
}

/** One fetch for both providers, by host. */
function providers({
  upstash = fakeUpstash(),
  mailchimp = fakeMailchimp(),
} = {}) {
  const fetch = (url, init) =>
    url.includes("upstash.io")
      ? upstash.handle(url, init)
      : mailchimp.handle(url, init);
  return { upstash, mailchimp, fetch };
}

// ── throttling ─────────────────────────────────────────────────────────────

function throttleModule(fetch) {
  return loader({ fetch })("lib/webinar-campaign/throttling.ts");
}

test("WB-011 limiter: per-address window first; an address over its limit never adds to the shared count", async () => {
  const upstash = fakeUpstash();
  const t = throttleModule(upstash.handle);
  const input = {
    env: LIMITER_ENV,
    fetch: upstash.handle,
    campaignId: "c1",
    scope: "address",
    ip: "203.0.113.9",
    email: null,
    intent: null,
  };
  for (let i = 0; i < t.LIMITS.perIp.max; i++) {
    assert.equal((await t.checkThrottle(input)).kind, "allowed");
  }
  const limited = await t.checkThrottle(input);
  assert.equal(limited.kind, "limited");
  assert.ok(limited.retryAfterSeconds >= 1);
  const callsBefore = upstash.calls.length;
  const again = await t.checkThrottle(input);
  assert.equal(again.kind, "limited", "known-limited answered in process");
  assert.equal(
    upstash.calls.length,
    callsBefore,
    "no Upstash call for a known-limited window",
  );
  const keys = [...upstash.keys.keys()];
  assert.ok(
    keys.every((k) => !k.includes("203.0.113.9")),
    "never the raw address",
  );
  assert.ok(
    keys.every((k) => !k.includes(":global:")),
    "address scope never touches the global window",
  );
});

test("WB-011 limiter: submission scope counts per email and globally; fails closed", async () => {
  const upstash = fakeUpstash();
  const t = throttleModule(upstash.handle);
  const input = {
    env: LIMITER_ENV,
    fetch: upstash.handle,
    campaignId: "c1",
    scope: "submission",
    ip: null,
    email: "ann@example.com",
    intent: "seat",
  };
  for (let i = 0; i < t.LIMITS.perEmail.max; i++)
    assert.equal((await t.checkThrottle(input)).kind, "allowed");
  assert.equal((await t.checkThrottle(input)).kind, "limited");
  const keys = [...upstash.keys.keys()];
  assert.ok(
    keys.some((k) => k.includes(":email-seat:")) &&
      keys.some((k) => k.endsWith(":global:all")),
  );
  assert.ok(
    keys.every((k) => !k.includes("ann@")),
    "never the raw email",
  );
  assert.equal(
    (await t.checkThrottle({ ...input, env: {} })).kind,
    "unconfigured",
  );
  const broken = fakeUpstash({
    failWith: () => new Response("no", { status: 500 }),
  });
  const t2 = throttleModule(broken.handle);
  assert.equal(
    (await t2.checkThrottle({ ...input, fetch: broken.handle })).kind,
    "unavailable",
  );
  const errored = fakeUpstash({
    failWith: (cmds) => Response.json(cmds.map(() => ({ error: "ERR" }))),
  });
  const t3 = throttleModule(errored.handle);
  assert.equal(
    (await t3.checkThrottle({ ...input, fetch: errored.handle })).kind,
    "unavailable",
  );
});

test("WB-011 limiter: a window without an expiry is repaired, not fatal", async () => {
  const upstash = fakeUpstash();
  const t = throttleModule(upstash.handle);
  const input = {
    env: LIMITER_ENV,
    fetch: upstash.handle,
    campaignId: "c1",
    scope: "address",
    ip: "198.51.100.7",
    email: null,
    intent: null,
  };
  await t.checkThrottle(input);
  for (const entry of upstash.keys.values()) entry.expiresAt = null; // as if written by hand
  const decision = await t.checkThrottle(input);
  assert.equal(decision.kind, "allowed");
  assert.ok(upstash.calls.some((cmds) => cmds[0][0] === "PEXPIRE"));
  for (const entry of upstash.keys.values())
    assert.notEqual(entry.expiresAt, null);
});

test("client address: x-real-ip first, IPv6 per /64, junk refused", () => {
  const t = throttleModule(() => {
    throw new Error("no");
  });
  assert.equal(
    t.clientIp(
      new Headers({ "x-real-ip": "203.0.113.5", "x-forwarded-for": "1.1.1.1" }),
    ),
    "203.0.113.5",
  );
  assert.equal(
    t.clientIp(
      new Headers({ "x-forwarded-for": "2001:db8:1:2:3:4:5:6, 10.0.0.1" }),
    ),
    "2001:db8:1:2::/64",
  );
  assert.equal(t.clientIp(new Headers({ "x-real-ip": "not an ip" })), null);
});

// ── audience adapter ───────────────────────────────────────────────────────

const EMAIL = "Ann@Example.com";
const HASH = createHashFor(EMAIL);
const REQUEST = {
  email: EMAIL,
  firstName: "Ann",
  lastName: null,
  country: "Kenya",
  eventTag: "webinar-2027-01-27-1900",
  exclusionTag: "webinar",
};

function audienceWith(mailchimp) {
  const a = loader({ fetch: mailchimp.handle })(
    "lib/webinar-campaign/audience.ts",
  );
  const settings = a.readMailchimpSettings(MAILCHIMP_ENV);
  assert.ok(settings);
  return (request = REQUEST) =>
    a.upsertEventContact(request, {
      settings,
      fetch: mailchimp.handle,
      timeoutMs: 1000,
      budgetMs: 5000,
    });
}

test("WB-009 a new contact is created excluded, then the trigger tag is added separately", async () => {
  const mc = fakeMailchimp();
  const outcome = await audienceWith(mc)();
  assert.deepEqual(outcome, {
    kind: "emailable",
    created: true,
    restored: false,
    excluded: true,
    alreadyTagged: false,
  });
  const create = mc.calls.find(
    (c) => c.method === "POST" && c.path === "/members",
  );
  assert.deepEqual(
    create.body.tags,
    ["webinar"],
    "only the exclusion at creation",
  );
  assert.deepEqual(create.body.merge_fields, {
    FNAME: "Ann",
    COUNTRY: "Kenya",
  });
  const tagCall = mc.calls.find((c) => c.path.endsWith("/tags"));
  assert.deepEqual(tagCall.body.tags, [
    { name: REQUEST.eventTag, status: "active" },
  ]);
  assert.deepEqual(
    mc.store.get(HASH).tags.sort(),
    ["webinar", REQUEST.eventTag].sort(),
  );
});

test("WB-009 partial failure then retry: subscribed, excluded, tagged once", async () => {
  const mc = fakeMailchimp({
    fail: (m, p, n) =>
      m === "POST" && p.endsWith("/tags") && n === 1
        ? new Response(null, { status: 503 })
        : null,
  });
  const run = audienceWith(mc);
  assert.equal((await run()).kind, "upstream");
  assert.deepEqual(
    mc.store.get(HASH).tags,
    ["webinar"],
    "never subscribed without the exclusion",
  );
  const retry = await run();
  assert.equal(retry.kind, "emailable");
  assert.equal(retry.alreadyTagged, false);
  assert.deepEqual(
    mc.store.get(HASH).tags.sort(),
    ["webinar", REQUEST.eventTag].sort(),
  );
});

test("WB-009 an existing subscriber never gains the exclusion; a repeat is reported", async () => {
  const mc = fakeMailchimp({
    members: { [HASH]: { status: "subscribed", tags: ["newsletter"] } },
  });
  const run = audienceWith(mc);
  const first = await run();
  assert.equal(first.kind, "emailable");
  assert.equal(first.excluded, false);
  assert.ok(!mc.store.get(HASH).tags.includes("webinar"));
  const put = mc.calls.find((c) => c.method === "PUT");
  assert.equal(put.body.status, undefined, "status untouched for a subscriber");
  const second = await run();
  assert.equal(second.alreadyTagged, true, "the journey will not start again");
});

test("WB-010 restore: unsubscribed → excluded first, then subscribed, then tagged", async () => {
  const mc = fakeMailchimp({
    members: { [HASH]: { status: "unsubscribed", tags: [] } },
  });
  const outcome = await audienceWith(mc)();
  assert.equal(outcome.kind, "emailable");
  assert.equal(outcome.restored, true);
  const order = mc.calls
    .filter((c) => c.method !== "GET")
    .map((c) =>
      c.method === "PUT" ? "PUT" : c.body.tags.map((t) => t.name).join("+"),
    );
  assert.deepEqual(order, ["webinar", "PUT", REQUEST.eventTag]);
  assert.equal(mc.store.get(HASH).status, "subscribed");
});

test("WB-010 archived contact refusing tags: excluded right after the restore, or put back", async () => {
  const refusePreMark = (m, p, n) =>
    m === "POST" && p.endsWith("/tags") && n === 1
      ? Response.json({ title: "Invalid Resource" }, { status: 400 })
      : null;
  const mc = fakeMailchimp({
    members: { [HASH]: { status: "archived", tags: [] } },
    fail: refusePreMark,
  });
  const outcome = await audienceWith(mc)();
  assert.equal(outcome.kind, "emailable");
  assert.deepEqual(
    mc.store.get(HASH).tags.sort(),
    ["webinar", REQUEST.eventTag].sort(),
  );

  // The exclusion write after the restore fails: the contact goes back to unsubscribed.
  const both = (m, p, n) =>
    m === "POST" && p.endsWith("/tags") && n <= 2
      ? new Response(null, { status: n === 1 ? 400 : 503 })
      : null;
  const mc2 = fakeMailchimp({
    members: { [HASH]: { status: "archived", tags: [] } },
    fail: both,
  });
  assert.equal((await audienceWith(mc2)()).kind, "upstream");
  assert.equal(
    mc2.store.get(HASH).status,
    "unsubscribed",
    "never left subscribed without the exclusion",
  );
  const retry = await audienceWith(mc2)();
  assert.equal(retry.kind, "emailable");
  assert.ok(mc2.store.get(HASH).tags.includes("webinar"));
});

test("WB-010 a refused restore takes back the exclusion it added; suppressed states are never written", async () => {
  const compliance = (m) =>
    m === "PUT"
      ? Response.json(
          { title: "Member In Compliance State", detail: "compliance state" },
          { status: 400 },
        )
      : null;
  const mc = fakeMailchimp({
    members: { [HASH]: { status: "unsubscribed", tags: [] } },
    fail: compliance,
  });
  const outcome = await audienceWith(mc)();
  assert.deepEqual(outcome, { kind: "not_emailable", reason: "compliance" });
  assert.ok(
    !mc.store.get(HASH).tags.includes("webinar"),
    "exclusion removed again",
  );
  for (const status of ["cleaned", "pending"]) {
    const quiet = fakeMailchimp({ members: { [HASH]: { status, tags: [] } } });
    const result = await audienceWith(quiet)();
    assert.deepEqual(result, { kind: "not_emailable", reason: status });
    assert.ok(
      quiet.calls.every((c) => c.method === "GET"),
      `${status}: zero writes`,
    );
  }
});

test("adapter: COUNTRY retried once without it; fake address and provider limit classified", async () => {
  const merge = (m, p, n) =>
    m === "POST" && p === "/members" && n === 1
      ? Response.json(
          {
            title: "Invalid Resource",
            detail: "Your merge fields were invalid.",
            errors: [{ field: "COUNTRY" }],
          },
          { status: 400 },
        )
      : null;
  const mc = fakeMailchimp({ fail: merge });
  assert.equal((await audienceWith(mc)()).kind, "emailable");
  const creates = mc.calls.filter(
    (c) => c.method === "POST" && c.path === "/members",
  );
  assert.equal(creates.length, 2);
  assert.equal(creates[1].body.merge_fields.COUNTRY, undefined);
  const fake = fakeMailchimp({
    fail: (m, p) =>
      p === "/members"
        ? Response.json(
            {
              title: "Invalid Resource",
              detail: "ann@example.com looks fake or invalid",
            },
            { status: 400 },
          )
        : null,
  });
  assert.equal((await audienceWith(fake)()).kind, "invalid_email");
  const limited = fakeMailchimp({
    fail: (m, p) =>
      p === "/members"
        ? Response.json(
            {
              title: "Invalid Resource",
              detail:
                "x has signed up to a lot of lists very recently; we're not allowing more signups for now",
            },
            { status: 400 },
          )
        : null,
  });
  assert.equal((await audienceWith(limited)()).kind, "provider_limited");
});

// ── the API handler ────────────────────────────────────────────────────────

function apiWith({ upstash, mailchimp } = {}) {
  const p = providers({ upstash, mailchimp });
  const h = loader({ env: {}, fetch: p.fetch })(
    "lib/webinar-campaign/handler.ts",
  );
  const post = (
    payload,
    { env = FULL_ENV, now = START_MS - 3_600_000, headers = {}, raw } = {},
  ) =>
    h.handleConversationPost(
      new Request("http://localhost:3000/api/conversation", {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
          "content-type": "application/json",
          "x-real-ip": "203.0.113.20",
          ...headers,
        },
        body: raw ?? JSON.stringify(payload),
      }),
      { env, now: () => at(now), fetch: p.fetch, definition: DEF },
    );
  return { ...p, post, h };
}

const SEAT = {
  intent: "seat",
  email: EMAIL,
  first_name: "Ann",
  last_name: "",
  country: "",
  session: "",
  bf_trap: "",
};

test("WB-008 every refusal answers its status before any provider work", async () => {
  const api = apiWith();
  const dormant = await api.post(SEAT, { env: {} });
  assert.equal(dormant.status, 404);
  assert.equal(
    (await api.post(SEAT, { env: { ...FULL_ENV, BF_WEBINAR_ZOOM_URL: "x" } }))
      .status,
    503,
  );
  assert.equal(
    (await api.post(SEAT, { headers: { origin: "https://evil.example" } }))
      .status,
    403,
  );
  assert.equal(
    (await api.post(SEAT, { headers: { "content-type": "text/plain" } }))
      .status,
    415,
  );
  assert.equal((await api.post(null, { raw: "x".repeat(5000) })).status, 400);
  assert.equal((await api.post(null, { raw: "{not json" })).status, 400);
  const noLimiter = { ...BASE_ENV, ...MAILCHIMP_ENV };
  assert.equal((await api.post(SEAT, { env: noLimiter })).status, 503);
  assert.equal(api.upstash.calls.length, 0, "no limiter call for any of these");
  assert.equal(
    api.mailchimp.calls.length,
    0,
    "no Mailchimp call for any of these",
  );
  const invalid = await api.post({ ...SEAT, email: "nope" });
  assert.equal(invalid.status, 400);
  assert.equal((await invalid.json()).field, "email");
  const bot = await api.post({ ...SEAT, bf_trap: "spam" });
  assert.equal(bot.status, 400);
  assert.equal((await bot.json()).field, null, "the trap is never named");
  assert.equal(api.mailchimp.calls.length, 0);
  for (const res of [dormant, invalid])
    assert.equal(res.headers.get("cache-control"), "no-store");
});

test("WB-003 a valid sign-up after the exact start answers 409 without Mailchimp", async () => {
  const api = apiWith();
  assert.equal((await api.post(SEAT, { now: START_MS })).status, 409);
  assert.equal(api.mailchimp.calls.length, 0);
  assert.equal((await api.post(SEAT, { now: START_MS - 1 })).status, 200);
});

test("WB-004 success: emailable, then a repeat says already registered; nothing leaks", async () => {
  const api = apiWith();
  const first = await api.post(SEAT);
  assert.equal(first.status, 200);
  const data = await first.json();
  assert.deepEqual(
    {
      ok: data.ok,
      accepted: data.accepted,
      emailable: data.emailable,
      alreadyRegistered: data.alreadyRegistered,
      session: data.session,
    },
    {
      ok: true,
      accepted: true,
      emailable: true,
      alreadyRegistered: false,
      session: "main",
    },
  );
  const again = await (await api.post(SEAT)).json();
  assert.equal(again.alreadyRegistered, true);
  const text = JSON.stringify(data) + JSON.stringify(again);
  assert.ok(
    !text.includes(EMAIL) &&
      !text.toLowerCase().includes("ann@") &&
      !text.includes("zoom.us"),
  );
});

test("WB-009 two identical sign-ups at once end with each tag once", async () => {
  const api = apiWith();
  const [a, b] = await Promise.all([api.post(SEAT), api.post(SEAT)]);
  assert.deepEqual([a.status, b.status], [200, 200]);
  const member = api.mailchimp.store.get(HASH);
  assert.ok(member, "one member");
  assert.equal(member.status, "subscribed");
  assert.equal(member.tags.filter((t) => t === REQUEST.eventTag).length, 1);
  assert.equal(member.tags.filter((t) => t === "webinar").length, 1);
});

test("WB-011 the sign-up address throttles one client before Mailchimp", async () => {
  const api = apiWith();
  const junk = { ...SEAT, email: "not-an-email" };
  const statuses = [];
  for (let i = 0; i < 11; i++) statuses.push((await api.post(junk)).status);
  assert.deepEqual(statuses.slice(0, 10), Array(10).fill(400));
  const limited = await api.post(junk);
  assert.equal(statuses[10], 429);
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get("retry-after")) >= 1);
  assert.equal(api.mailchimp.calls.length, 0, "Mailchimp never called");
  assert.ok(
    [...api.upstash.keys.keys()].every((k) => !k.includes(":global:")),
    "junk never counts against the shared window",
  );
});

test("WB-008 a provider failure is a retryable 502, never a false success", async () => {
  const api = apiWith({
    mailchimp: fakeMailchimp({
      fail: () => new Response("down", { status: 500 }),
    }),
  });
  const res = await api.post(SEAT);
  assert.equal(res.status, 502);
  const data = await res.json();
  assert.equal(data.ok, false);
  assert.equal(data.code, "upstream");
  assert.ok(!JSON.stringify(data).includes("down"), "no provider text");
});

test("other methods: 404 while dormant, 405 with Allow when on", () => {
  const { h } = apiWith();
  assert.equal(
    h.handleConversationOtherMethod({
      env: {},
      definition: DEF,
      now: () => at(0),
      fetch,
    }).status,
    404,
  );
  const on = h.handleConversationOtherMethod({
    env: FULL_ENV,
    definition: DEF,
    now: () => at(0),
    fetch,
  });
  assert.equal(on.status, 405);
  assert.equal(on.headers.get("allow"), "POST");
});

// ── views ──────────────────────────────────────────────────────────────────

const view = L("lib/webinar-campaign/view.ts");

test("WB-003 the open page carries the event's words and never the meeting address", () => {
  const cfg = config.readCampaignConfig(BASE_ENV, DEF);
  const open = view.buildLandingView(cfg, {
    now: at(START_MS - 1),
    siteUrl: SITE,
    event: EVENT_FX,
  });
  assert.equal(open.kind, "open");
  assert.equal(open.hero.headline, EVENT_FX.page.headline);
  assert.deepEqual(open.get.items, EVENT_FX.page.get);
  assert.deepEqual(open.cover.items, EVENT_FX.page.cover);
  assert.equal(open.seat.submit, EVENT_FX.page.submit);
  assert.equal(open.seat.sessions.length, 1);
  assert.equal(
    open.seat.sessions[0].label,
    "Wednesday 27 January 2027 · 19:00 SAST",
  );
  assert.ok(
    !JSON.stringify(open).includes("zoom.us"),
    "no meeting address in any prop",
  );
});

test("WB-003 closed: the join link while the session runs, then only the replay line", () => {
  const cfg = config.readCampaignConfig(
    { ...BASE_ENV, BF_WEBINAR_REPLAY_URL: "https://youtu.be/abc" },
    DEF,
  );
  const live = view.buildLandingView(cfg, {
    now: at(START_MS),
    siteUrl: SITE,
    event: EVENT_FX,
  });
  assert.equal(live.kind, "closed");
  assert.equal(live.joinPath, "/conversation/join");
  assert.equal(live.replayPath, "/conversation/replay");
  const ended = view.buildLandingView(cfg, {
    now: at(START_MS + 60 * 60_000),
    siteUrl: SITE,
    event: EVENT_FX,
  });
  assert.equal(ended.joinPath, null);
  assert.equal(
    view.buildLandingView({ kind: "dormant" }, { now: at(0), siteUrl: SITE })
      .kind,
    "dormant",
  );
});

test("WB-007 replay page: pending, ready, offer open and ended (code only while open)", () => {
  const ends = "2027-02-03T23:59:00+02:00";
  const env = {
    ...BASE_ENV,
    BF_WEBINAR_OFFER_ENDS_AT: ends,
    BF_WEBINAR_OFFER_CODE: "BOUNCE20",
  };
  const pending = view.buildReplayView(config.readCampaignConfig(env, DEF), {
    now: at(START_MS),
    event: EVENT_FX,
  });
  assert.equal(pending.replayUrl, null);
  assert.equal(pending.offer, null);
  const readyEnv = { ...env, BF_WEBINAR_REPLAY_URL: "https://youtu.be/abc" };
  const deadline = Date.parse(ends);
  const open = view.buildReplayView(config.readCampaignConfig(readyEnv, DEF), {
    now: at(deadline - 1),
    event: EVENT_FX,
  });
  assert.equal(open.offer.state, "open");
  assert.equal(open.offer.code, "BOUNCE20");
  assert.equal(open.offer.heading, EVENT_FX.offer.heading);
  const ended = view.buildReplayView(config.readCampaignConfig(readyEnv, DEF), {
    now: at(deadline),
    event: EVENT_FX,
  });
  assert.deepEqual(ended.offer, { state: "ended" });
  assert.ok(!JSON.stringify(ended).includes("BOUNCE20"));
});

// ── copy mirror and legacy guards ──────────────────────────────────────────

test("the copy file mirrors copy.ts and event.ts word for word", () => {
  const md = readFileSync(
    new URL("docs/content/page-copy/webinar-campaign.md", ROOT),
    "utf8",
  ).replace(/\r\n/g, "\n");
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
  for (const [key, value] of Object.entries(EVENT.page))
    expected.set(`page.${key}`, value);
  for (const [key, value] of Object.entries(EVENT.offer))
    expected.set(`offer.${key}`, value);
  for (const [group, strings] of Object.entries(COPY)) {
    for (const [key, value] of Object.entries(strings))
      expected.set(`${group}.${key}`, value);
  }
  for (const [key, value] of expected) {
    assert.ok(blocks.has(key), `${key} is in the copy file`);
    assert.deepEqual(blocks.get(key), value, `${key} matches`);
  }
  for (const key of blocks.keys())
    assert.ok(expected.has(key), `${key} exists in the code`);
});

test("WB-012 the October event is untouched and never reused", () => {
  const files = [
    "lib/webinar-campaign/campaign.ts",
    "lib/webinar-campaign/config.ts",
    "lib/webinar-campaign/handler.ts",
    "lib/webinar-campaign/audience.ts",
    "lib/webinar-campaign/view.ts",
    "app/conversation/page.tsx",
    "app/conversation/seat-form.tsx",
  ];
  for (const file of files) {
    const text = readFileSync(new URL(file, SRC), "utf8");
    assert.ok(
      !/from ["']@\/lib\/webinar["']/.test(text),
      `${file} never imports the October module`,
    );
  }
  const next = readFileSync(new URL("next.config.ts", ROOT), "utf8");
  assert.match(
    next,
    /source: "\/webinar", destination: "\/", permanent: false/,
  );
});
