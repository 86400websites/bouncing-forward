import assert from "node:assert/strict";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { compileFunction } from "node:vm";
import ts from "typescript";

import * as ops from "../../scripts/webinar-campaign.mjs";

// W1 webinar campaign — unit tests with fake providers (Mailchimp, Upstash)
// and an injected clock. No env files, no network, no new dependencies:
// the real TypeScript sources are transpiled and run with injected
// `process.env`, `fetch` and `console`, like the other files in tests/unit.
// Unlike their loader, this one follows the modules' relative ("./x") and
// "@/..." imports, so each test runs the real module graph.
//
// The operations script (scripts/webinar-campaign.mjs) is imported as is and
// driven through runCli() against its own in-process fake Mailchimp, with an
// in-memory run record and a temporary folder for rendered emails, so no
// test writes to the repository or reaches the network.

const require = createRequire(import.meta.url);
const SRC = new URL("../../src/", import.meta.url);
const ROOT = new URL("../../", import.meta.url);
const { renderToStaticMarkup } = require("react-dom/server");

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
const { campaignFor, CAMPAIGN, RETIRED_TAGS, isPendingWords } = L(
  "lib/webinar-campaign/campaign.ts",
);
const config = L("lib/webinar-campaign/config.ts");
const timing = L("lib/webinar-campaign/timing.ts");
const { COPY, fill } = L("lib/webinar-campaign/copy.ts");

// ── Fixtures ───────────────────────────────────────────────────────────────

/**
 * Real, neutral offer words for fixture events. The committed event's offer
 * words may still be "[… pending approval]" placeholders, and those hide the
 * offer everywhere (campaign.ts offerWordsReady).
 */
const FIXTURE_OFFER = Object.freeze({
  heading: "A gentle next step",
  body: "The Book Package walks you through the four steps at your own pace.",
  cta: "See the Book Package →",
  href: "/premium",
});

/** Offer words that still await approval, written the way event.ts writes them. */
const PENDING_OFFER = Object.freeze({
  heading: "[Offer heading — pending approval]",
  body: "[Offer description — pending approval]",
  cta: "See the Book Package →",
  href: "/premium",
});

/**
 * An approved event with real offer words: tests never depend on the real
 * event's approval or on whether its offer words are approved yet. Its start
 * settings must follow its own facts (config.ts's wall-clock rule): the date
 * in its ID at each session's own SAST time, e.g. START for "main" at 1900.
 */
function eventFixture(overrides = {}) {
  return {
    ...EVENT,
    approved: true,
    id: "webinar-2027-01-27",
    sessions: [{ id: "main", time: "1900" }],
    meetingMode: "join",
    offer: FIXTURE_OFFER,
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

test("W4 the promo code is what Stripe takes: letters, digits and dashes, at least one letter or digit, at most 50", () => {
  const withCode = (code) =>
    config.readCampaignConfig(
      {
        ...BASE_ENV,
        BF_WEBINAR_OFFER_ENDS_AT: "2027-02-03T23:59:00+02:00",
        BF_WEBINAR_OFFER_CODE: code,
      },
      DEF,
    );
  for (const code of [
    "BF-Webinar", // the owner's own code
    "WEBINAR20",
    "A",
    "7",
    "a-b-c-1",
    "-A",
    "A-",
    "x".repeat(config.OFFER_CODE_MAX),
  ]) {
    const result = withCode(code);
    assert.equal(result.kind, "ready", `${code}: ${JSON.stringify(result)}`);
    assert.equal(result.campaign.offer.code, code, "kept as typed");
  }
  assert.equal(config.OFFER_CODE_MAX, 50);
  for (const code of [
    "-",
    "---",
    "BF Webinar",
    "BF_Webinar",
    "BF–Webinar", // an en dash, as Word types it
    "BF.Webinar",
    "Café",
    "<b>",
    "x".repeat(config.OFFER_CODE_MAX + 1),
  ]) {
    const result = withCode(code);
    assert.equal(result.kind, "invalid", code);
    assert.deepEqual(
      result.problems,
      ["BF_WEBINAR_OFFER_CODE: must be letters, digits or dashes, at most 50"],
      code,
    );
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

test("WB-002 a start must show its session's own SAST time from event.ts, and the first session the date in the event ID", () => {
  // The same instant, however it is written, is the same start.
  for (const start of [
    START,
    "2027-01-27T17:00:00Z",
    "2027-01-27T22:30:00+05:30",
  ]) {
    const campaign = ready({ ...BASE_ENV, BF_WEBINAR_STARTS_AT: start });
    assert.equal(campaign.sessions[0].startsAt.getTime(), START_MS, start);
  }
  const two = campaignFor({
    ...EVENT_FX,
    sessions: [
      { id: "am", time: "1000" },
      { id: "pm", time: "1900" },
    ],
  });
  const twoEnv = {
    BF_WEBINAR_STARTS_AT: "2027-01-27T10:00:00+02:00",
    BF_WEBINAR_ZOOM_URL: ZOOM,
    BF_WEBINAR_STARTS_AT_PM: START,
    BF_WEBINAR_ZOOM_URL_PM: "https://us06web.zoom.us/j/999",
  };
  // Only the first session is held to the date in the event ID.
  assert.equal(
    config.readCampaignConfig(
      { ...twoEnv, BF_WEBINAR_STARTS_AT_PM: "2027-01-28T19:00:00+02:00" },
      two,
    ).kind,
    "ready",
  );
  // The date is the SAST date: 00:30 SAST on the 27th is still the 26th in UTC.
  const midnight = campaignFor({
    ...EVENT_FX,
    sessions: [{ id: "main", time: "0030" }],
  });
  assert.equal(
    config.readCampaignConfig(
      { ...BASE_ENV, BF_WEBINAR_STARTS_AT: "2027-01-26T22:30:00Z" },
      midnight,
    ).kind,
    "ready",
  );
  // The edges of HHMM read as they are written (00:00 is hour 0, not 24).
  for (const [time, start] of [
    ["0000", "2027-01-27T00:00:00+02:00"],
    ["2345", "2027-01-27T23:45:00+02:00"],
  ]) {
    const edge = campaignFor({ ...EVENT_FX, sessions: [{ id: "main", time }] });
    assert.equal(
      config.readCampaignConfig(
        { ...BASE_ENV, BF_WEBINAR_STARTS_AT: start },
        edge,
      ).kind,
      "ready",
      time,
    );
  }

  const wrongTime = (setting) =>
    `${setting}: must start at 19:00 SAST, the session time in event.ts`;
  const wrongDay =
    "BF_WEBINAR_STARTS_AT: must start on 2027-01-27 (SAST), the date in the event ID";
  const cases = [
    // [what was typed, settings, definition, the one problem, what it must never show]
    [
      "an hour early",
      { ...BASE_ENV, BF_WEBINAR_STARTS_AT: "2027-01-27T18:00:00+02:00" },
      DEF,
      wrongTime("BF_WEBINAR_STARTS_AT"),
      ["18:00"],
    ],
    [
      "the SAST time with India's offset (+05:30)",
      { ...BASE_ENV, BF_WEBINAR_STARTS_AT: "2027-01-27T19:00:00+05:30" },
      DEF,
      wrongTime("BF_WEBINAR_STARTS_AT"),
      ["+05:30", "15:30"],
    ],
    [
      "the right time on the next day",
      { ...BASE_ENV, BF_WEBINAR_STARTS_AT: "2027-01-28T19:00:00+02:00" },
      DEF,
      wrongDay,
      ["2027-01-28"],
    ],
    [
      "a UTC time that falls on the next SAST day",
      { ...BASE_ENV, BF_WEBINAR_STARTS_AT: "2027-01-27T22:30:00Z" },
      midnight,
      wrongDay,
      ["22:30", "2027-01-28"],
    ],
    [
      "a second session at another time than its own",
      { ...twoEnv, BF_WEBINAR_STARTS_AT_PM: "2027-01-27T18:00:00+02:00" },
      two,
      wrongTime("BF_WEBINAR_STARTS_AT_PM"),
      ["18:00"],
    ],
  ];
  for (const [label, env, definition, problem, hidden] of cases) {
    const result = config.readCampaignConfig(env, definition);
    assert.equal(result.kind, "invalid", label);
    assert.deepEqual(result.problems, [problem], label);
    const text = result.problems.join(" | ");
    for (const value of [...Object.values(env), ...hidden]) {
      assert.ok(!text.includes(value), `${label}: never the setting's value`);
    }
  }

  // A session time in event.ts that is not HHMM is the code's problem.
  for (const time of ["7pm", "19:00", "2400", "1960", "900"]) {
    const result = config.readCampaignConfig(
      BASE_ENV,
      campaignFor({ ...EVENT_FX, sessions: [{ id: "main", time }] }),
    );
    assert.equal(result.kind, "invalid", time);
    assert.ok(
      result.problems.includes(
        "campaign definition: session times must be HHMM (0000–2359)",
      ),
      `${time}: ${result.problems.join(" | ")}`,
    );
  }
});

test("the committed event is approved, and only a start at its own SAST date and time switches it on", () => {
  assert.equal(EVENT.approved, true, "the owner approved its facts and words");
  assert.equal(CAMPAIGN.approved, true);
  const [, date] = /^webinar-(\d{4}-\d{2}-\d{2})$/.exec(EVENT.id);
  const { time } = EVENT.sessions[0];
  const hhmm = `${time.slice(0, 2)}:${time.slice(2)}`;
  // Rehearsal settings for every session; the first one checked by hand:
  // the date in the event ID at its own time, SAST (UTC+02:00 all year).
  const starts = ops.eventStartSettings(timing, CAMPAIGN);
  assert.equal(starts[0], `${date}T${hhmm}:00+02:00`);
  const meeting =
    CAMPAIGN.meetingMode === "registration"
      ? "https://us06web.zoom.us/meeting/register/AbC_123"
      : ZOOM;
  const settings = (first) => {
    const env = {};
    CAMPAIGN.sessions.forEach((session, index) => {
      env[session.startsAtSetting] = index === 0 ? first : starts[index];
      env[session.meetingUrlSetting] = meeting;
    });
    return env;
  };
  // readCampaignConfig's default definition is the committed CAMPAIGN.
  assert.equal(config.readCampaignConfig(settings(starts[0])).kind, "ready");
  const [year, month, day] = date.split("-").map(Number);
  const next = timing.addDays({ year, month, day }, 1);
  const nextDate = [
    next.year,
    String(next.month).padStart(2, "0"),
    String(next.day).padStart(2, "0"),
  ].join("-");
  const setting = CAMPAIGN.sessions[0].startsAtSetting;
  const atTime = `${setting}: must start at ${hhmm} SAST, the session time in event.ts`;
  for (const [wrong, problem] of [
    [new Date(Date.parse(starts[0]) + 3_600_000).toISOString(), atTime],
    [`${date}T${hhmm}:00+05:30`, atTime],
    [
      `${nextDate}T${hhmm}:00+02:00`,
      `${setting}: must start on ${date} (SAST), the date in the event ID`,
    ],
  ]) {
    const result = config.readCampaignConfig(settings(wrong));
    assert.equal(result.kind, "invalid", wrong);
    const text = result.problems.join(" | ");
    assert.ok(result.problems.includes(problem), text);
    assert.ok(!text.includes(wrong), "never the setting's value");
  }

  if (EVENT.id === "webinar-2026-12-04") {
    // The test webinar as the owner approved it on 1 December 2026. When the
    // /webinar skill writes the next webinar (a new event ID), the checks
    // above carry on for it.
    assert.deepEqual(EVENT.sessions, [{ id: "main", time: "0800" }]);
    assert.equal(EVENT.durationMinutes, 60);
    assert.equal(EVENT.meetingMode, "join");
    assert.equal(CAMPAIGN.sessions[0].seatTag, "webinar-2026-12-04-0800");
    assert.deepEqual(starts, ["2026-12-04T08:00:00+02:00"]);
    assert.equal(
      timing.formatLocalDate(new Date(starts[0]), CAMPAIGN.timeZone),
      "Friday 4 December 2026",
    );
    const evening = config.readCampaignConfig({
      BF_WEBINAR_STARTS_AT: "2026-12-04T19:00:00+02:00",
      BF_WEBINAR_ZOOM_URL: ZOOM,
    });
    assert.deepEqual(evening.problems, [
      "BF_WEBINAR_STARTS_AT: must start at 08:00 SAST, the session time in event.ts",
    ]);
  }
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

test("WB-007 07 goes at the last 09:00 before the offer ends: on its last day, or the day before when it ends at 09:00 or earlier", () => {
  const planFor = (ends) => {
    const campaign = ready({ ...BASE_ENV, BF_WEBINAR_OFFER_ENDS_AT: ends });
    const plan = timing.emailPlan(campaign);
    const sendAt = (id) =>
      plan.find((email) => email.id === id).sendAt.toISOString();
    return {
      sendAt,
      rule: plan.find((email) => email.id === "07").rule,
      problems: timing.planProblems(
        campaign,
        plan,
        at(Date.parse("2027-01-01T00:00:00Z")),
      ),
    };
  };
  // "Until Wednesday 23:59" and "until midnight" plan the same last day, and
  // so does a deadline in the early hours or at 09:00 on Thursday (W4).
  for (const ends of [
    "2027-02-03T09:01:00+02:00",
    "2027-02-03T23:59:00+02:00",
    "2027-02-04T00:00:00+02:00",
    "2027-02-04T01:59:00+02:00",
    "2027-02-04T09:00:00+02:00",
  ]) {
    const { sendAt, problems, rule } = planFor(ends);
    assert.equal(sendAt("06"), "2027-01-31T07:00:00.000Z", ends);
    assert.equal(
      sendAt("07"),
      "2027-02-03T07:00:00.000Z",
      `${ends}: Wednesday 09:00 SAST`,
    );
    assert.deepEqual(problems, [], ends);
    assert.equal(rule, "Last 09:00 SAST before the offer expires");
  }
  // So early that the day before is 06's day: named as an order problem.
  const early = planFor("2027-02-01T08:00:00+02:00");
  assert.equal(early.sendAt("07"), "2027-01-31T07:00:00.000Z");
  assert.deepEqual(early.problems, [
    "07: last-day email would not follow email 06",
  ]);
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

/** What the seat form posts: since W4, a first name and an email address. */
function body(overrides = {}) {
  return {
    intent: "seat",
    email: " Ann@Example.com ",
    first_name: "Ann",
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
  // A page opened before W4 still sends a last name and a country: left
  // empty they change nothing, and typed ones are kept.
  assert.deepEqual(
    validation.parseSubmission(body({ last_name: "", country: "" }), campaign),
    ok,
  );
  assert.deepEqual(
    validation.parseSubmission(
      body({ last_name: " Lee ", country: "Kenya" }),
      campaign,
    ),
    {
      ok: true,
      submission: { ...ok.submission, lastName: "Lee", country: "Kenya" },
    },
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

/** Names people have; and names that read as a link or an address. */
const REAL_NAMES = [
  "Ann",
  "Mary-Ann",
  "O’Brien",
  "O'Brien",
  "J. R.",
  "Zoë",
  "St. John",
  "J.R.R. Tolkien",
  "Dr. Smith",
  "Jean-Luc Picard",
  "Nguyễn",
  "李",
  "A".repeat(80),
];
const LINK_LIKE_NAMES = [
  "Parcel held - pay at evil.example",
  "http://x",
  "x://y",
  "www.",
  "WWW.Example",
  "ann@home",
  "evil.com",
  "Visit bit.ly",
  "St.John",
  "x-y.io",
];

test("WB-004 names that read as a link or an address are refused; the names people have are not", () => {
  const campaign = ready();
  for (const name of REAL_NAMES) {
    assert.equal(validation.isValidName(name, true), true, `accepts ${name}`);
    const result = validation.parseSubmission(
      body({ first_name: name, last_name: name }),
      campaign,
    );
    assert.equal(result.ok, true, `a seat for ${name}`);
    assert.equal(result.submission.firstName, name);
  }
  for (const name of LINK_LIKE_NAMES) {
    assert.equal(validation.isValidName(name, true), false, `refuses ${name}`);
    assert.equal(validation.isValidName(name, false), false, `${name}`);
    for (const field of ["first_name", "last_name"]) {
      const result = validation.parseSubmission(
        body({ [field]: name }),
        campaign,
      );
      assert.deepEqual(
        [result.ok, result.error, result.field],
        [false, "invalid_name", field],
        `${field}: ${name}`,
      );
    }
  }
  assert.equal(validation.isValidName("A".repeat(81), true), false);
  assert.equal(validation.isValidName("", false), true, "last name optional");
  assert.equal(validation.isValidName("  ", true), false);
});

/** A module graph for the client form: its UI imports are stubbed. */
function formLoader() {
  return loader({
    mocks: {
      "@/lib/utils": { cn: (...names) => names.filter(Boolean).join(" ") },
      "react/jsx-runtime": { jsx() {}, jsxs() {}, Fragment: {} },
    },
  });
}

/**
 * The one confirmation line for every emailable sign-up, as the owner
 * approved it: it reads the same whether or not the address had saved this
 * seat before, so it reveals nothing about anyone's registration.
 */
const NEUTRAL_CONFIRMATION =
  "Your joining details are on their way to {email}. If you’d already saved this seat, you won’t get a second email — your joining link and calendar file are below.";

/**
 * The line seat-form.tsx shows for an API answer, read the way the form
 * reads it (form-parts.tsx readSignupResponse); the form test checks that
 * seat-form.tsx picks the line exactly like this.
 */
function confirmationShown(form, status, data, email) {
  const outcome = form.readSignupResponse(status, data);
  assert.equal(outcome.kind, "accepted", JSON.stringify(data));
  return fill(
    outcome.emailable
      ? COPY.seat.confirmedSent
      : COPY.seat.confirmedNotEmailable,
    { email },
  );
}

test("WB-004 the form runs the server's own name and email rules, and shows one neutral confirmation", () => {
  // One module graph: the form's rule is the very function the server runs.
  const load = formLoader();
  const server = load("lib/webinar-campaign/validation.ts");
  const form = load("app/conversation/form-parts.tsx");
  assert.equal(form.isValidName, server.isValidName, "shared, not copied");
  assert.equal(form.isValidEmail, server.isValidEmail);
  for (const name of LINK_LIKE_NAMES) {
    assert.equal(form.isValidName(name, true), false, name);
  }
  const seatForm = readFileSync(
    new URL("app/conversation/seat-form.tsx", SRC),
    "utf8",
  );
  const formImports = /import \{([^}]*)\} from "\.\/form-parts";/.exec(
    seatForm,
  );
  assert.ok(formImports, "seat-form.tsx imports the form parts");
  assert.match(formImports[1], /\bisValidName\b/);
  assert.match(formImports[1], /\bisValidEmail\b/);
  assert.match(seatForm, /isValidName\(values\.firstName, true\)/);
  // W4: a first name and an email address only.
  assert.doesNotMatch(seatForm, /last_?name|"family-name"|countr/i);

  // The answer the form reads carries only whether the address can be
  // emailed; anything more a server might send is ignored.
  for (const emailable of [true, false]) {
    assert.deepEqual(
      form.readSignupResponse(200, {
        ok: true,
        accepted: true,
        emailable,
        alreadyRegistered: true,
      }),
      { kind: "accepted", emailable },
    );
  }
  // One confirmation line for every emailable sign-up; none says that the
  // address registered before.
  assert.equal(COPY.seat.confirmedAlready, undefined);
  assert.match(
    seatForm,
    /emailable\s*\?\s*COPY\.seat\.confirmedSent\s*:\s*COPY\.seat\.confirmedNotEmailable/,
  );
  assert.doesNotMatch(seatForm, /alreadyRegistered|confirmedAlready/);
  for (const line of [
    COPY.seat.confirmedSent,
    COPY.seat.confirmedNotEmailable,
  ]) {
    assert.doesNotMatch(line, /already registered/i);
    assert.ok(line.includes("{email}"), line);
  }
  assert.equal(COPY.seat.confirmedSent, NEUTRAL_CONFIRMATION);
  // The same line for a first and a repeat answer: the form reads both alike.
  for (const data of [
    { ok: true, accepted: true, emailable: true },
    { ok: true, accepted: true, emailable: true, alreadyRegistered: true },
    { ok: true, accepted: true, emailable: true, alreadyRegistered: false },
  ]) {
    assert.equal(
      confirmationShown(form, 200, data, "ann@example.com"),
      fill(NEUTRAL_CONFIRMATION, { email: "ann@example.com" }),
      JSON.stringify(data),
    );
  }
  assert.equal(
    confirmationShown(
      form,
      200,
      { ok: true, accepted: true, emailable: false },
      "ann@example.com",
    ),
    fill(COPY.seat.confirmedNotEmailable, { email: "ann@example.com" }),
  );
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
 * Mailchimp fake: members by hash with status, tags and merge fields. A
 * member read answers only the fields its `fields` parameter names, as
 * Mailchimp does (merge fields included); `merge_fields: null` stands for an
 * answer whose merge fields cannot be read. Member writes answer the member.
 * PUT adds or updates (`status_if_new` for a new address); PATCH updates an
 * existing member only, and answers 404 when there is none, as Mailchimp's
 * "Update list member" does.
 *
 * `fail(method, path, n, init, who)` may inject a failure for the n-th
 * matching call: a Response is answered instead and nothing is applied; a thrown
 * error or a rejected promise is a request that failed before Mailchimp
 * applied it; a function is called with Mailchimp's real answer AFTER the
 * call was applied (it may throw a TimeoutError: the write happened, but its
 * answer was lost).
 *
 * `handle` is one client's fetch; `as(who)` gives another client of the same
 * audience (each call records `who`). `gate(call)`, when given, is awaited
 * before each call is applied, so a test can choose how two clients' calls
 * interleave.
 */
function fakeMailchimp({ members = {}, fail, gate } = {}) {
  const store = new Map(
    Object.entries(members).map(([hash, m]) => [
      hash,
      { tags: [], merge_fields: {}, ...m },
    ]),
  );
  const calls = [];
  const counts = new Map();
  const view = (member, fields = null) => {
    const full = {
      status: member.status,
      tags: member.tags.map((name) => ({ id: 1, name })),
      merge_fields: member.merge_fields,
    };
    if (!fields) return full;
    const wanted = fields.split(",");
    return Object.fromEntries(
      Object.entries(full).filter(([name]) => wanted.includes(name)),
    );
  };
  const apply = (method, path, body, hash, fields) => {
    if (method === "GET") {
      const member = store.get(hash);
      if (!member)
        return Response.json({ title: "Resource Not Found" }, { status: 404 });
      return Response.json(view(member, fields));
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
        merge_fields: { ...(body.merge_fields ?? {}) },
      });
      return Response.json(view(store.get(created)));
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
      return Response.json(view(member));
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
      return Response.json(view(member));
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
  const as =
    (who) =>
    async (url, init = {}) => {
      const method = init.method ?? "GET";
      const address = new URL(url);
      const path = address.pathname.replace("/3.0/lists/aud1", "");
      const body = init.body ? JSON.parse(init.body) : undefined;
      const call = { who, method, path, query: address.search, body };
      if (gate) await gate(call);
      calls.push(call);
      const key = `${method} ${path.replace(/[0-9a-f]{32}/, ":hash")}`;
      const n = (counts.get(key) ?? 0) + 1;
      counts.set(key, n);
      const hash = path.match(/\/members\/([0-9a-f]{32})/)?.[1];
      const fields = address.searchParams.get("fields");
      const injected = await fail?.(method, path, n, init, who);
      if (typeof injected === "function") {
        return injected(apply(method, path, body, hash, fields));
      }
      if (injected) return injected;
      return apply(method, path, body, hash, fields);
    };
  return { store, calls, handle: as("A"), as };
}

/** How fetch fails when its AbortSignal.timeout fires. */
function timeoutError() {
  return new DOMException(
    "The operation was aborted due to timeout",
    "TimeoutError",
  );
}

/**
 * A request that never answers: it fails when its own signal aborts (the
 * caller's timeout), and `onAbort` learns after how many milliseconds.
 */
function hangUntilAborted(init, onAbort = () => {}) {
  const started = Date.now();
  return new Promise((_, reject) => {
    init.signal.addEventListener(
      "abort",
      () => {
        onAbort(Date.now() - started);
        reject(init.signal.reason);
      },
      { once: true },
    );
  });
}

/**
 * Lets two clients' calls through in the given order ("A GET", "B PATCH",
 * "A POST tags", …); once the list is used up, every call runs freely.
 */
function interleave(order) {
  const waiting = [];
  let step = 0;
  const label = (call) =>
    `${call.who} ${call.method}${call.path.endsWith("/tags") ? " tags" : ""}`;
  const pump = () => {
    for (;;) {
      if (step >= order.length) {
        while (waiting.length > 0) waiting.shift().release();
        return;
      }
      const index = waiting.findIndex((item) => item.label === order[step]);
      if (index === -1) return;
      const [next] = waiting.splice(index, 1);
      step += 1;
      next.release();
    }
  };
  return (call) =>
    new Promise((release) => {
      waiting.push({ label: label(call), release });
      pump();
    });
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

/**
 * One sign-up through the audience adapter: 1 s per call, a 5 s budget.
 * `fetch` is another client of the same fake (mailchimp.as("B")), `now` a
 * clock for the budget, `console` a sink for the adapter's logs.
 */
function audienceWith(
  mailchimp,
  { fetch = mailchimp.handle, now, console: sink } = {},
) {
  const a = loader({ fetch, console: sink })(
    "lib/webinar-campaign/audience.ts",
  );
  const settings = a.readMailchimpSettings(MAILCHIMP_ENV);
  assert.ok(settings);
  return (request = REQUEST) =>
    a.upsertEventContact(request, {
      settings,
      fetch,
      timeoutMs: 1000,
      budgetMs: 5000,
      ...(now ? { now } : {}),
    });
}

/** The writes a sign-up made, in order: "PATCH subscribed", "webinar active", … */
const writesOf = (calls) =>
  calls
    .filter((c) => c.method !== "GET")
    .map((c) =>
      c.method === "PUT" || c.method === "PATCH"
        ? `${c.method} ${c.body.status}`
        : c.path === "/members"
          ? `POST ${c.body.status}`
          : c.body.tags.map((t) => `${t.name} ${t.status}`).join("+"),
    );

/** A clock the test moves by hand (the sign-up budget reads it). */
function handClock(start = 0) {
  let ms = start;
  return { now: () => ms, set: (value) => (ms = value) };
}

test("WB-009 a new contact is created excluded, then the trigger tag is added separately", async () => {
  const mc = fakeMailchimp();
  const outcome = await audienceWith(mc)();
  assert.deepEqual(
    outcome,
    { kind: "emailable", created: true, restored: false, excluded: true },
    "the outcome never says whether the contact was tagged before",
  );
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
  assert.deepEqual(retry, {
    kind: "emailable",
    created: false,
    restored: false,
    excluded: true,
  });
  assert.deepEqual(
    mc.store.get(HASH).tags.sort(),
    ["webinar", REQUEST.eventTag].sort(),
  );
});

test("WB-009 an existing subscriber never gains the exclusion; a repeat answers exactly like the first", async () => {
  const mc = fakeMailchimp({
    members: { [HASH]: { status: "subscribed", tags: ["newsletter"] } },
  });
  const run = audienceWith(mc);
  const first = await run();
  assert.deepEqual(first, {
    kind: "emailable",
    created: false,
    restored: false,
    excluded: false,
  });
  assert.ok(!mc.store.get(HASH).tags.includes("webinar"));
  const update = mc.calls.find((c) => c.method === "PATCH");
  assert.equal(
    update.body.status,
    undefined,
    "status untouched for a subscriber",
  );
  const second = await run();
  assert.deepEqual(
    second,
    first,
    "a repeat cannot be told from a first sign-up (it never says 'already registered')",
  );
  assert.ok(!mc.store.get(HASH).tags.includes("webinar"));
  assert.equal(
    mc.store.get(HASH).tags.filter((t) => t === REQUEST.eventTag).length,
    1,
    "the trigger tag is there once, so the journey does not start again",
  );
});

test("WB-010 (Codex W1 round 3 #3) an opt-out that lands between the read and the update: no tag at all and the honest can't-email answer; an answer to the update that cannot be read is try again, with no tag", async () => {
  /** Subscribed at the read; `status` by the time the update lands. */
  const optedOut = (status) => {
    let mc;
    mc = fakeMailchimp({
      members: { [HASH]: { status: "subscribed", tags: ["newsletter"] } },
      fail: (method) => {
        // Mailchimp applies the update to the contact as it now is, and
        // answers it (an update without `status` never changes the status).
        if (method === "PATCH") mc.store.get(HASH).status = status;
        return null;
      },
    });
    return mc;
  };
  for (const [status, reason] of [
    ["unsubscribed", "not_subscribed"],
    ["cleaned", "cleaned"],
    ["pending", "pending"],
  ]) {
    const mc = optedOut(status);
    assert.deepEqual(
      await audienceWith(mc)(),
      { kind: "not_emailable", reason },
      status,
    );
    assert.deepEqual(
      mc.calls.map((c) => c.method),
      ["GET", "PATCH"],
      `${status}: no tag write`,
    );
    assert.deepEqual(
      mc.store.get(HASH).tags,
      ["newsletter"],
      `${status}: no seat tag and no exclusion`,
    );
    assert.equal(mc.store.get(HASH).status, status);
  }

  // Mailchimp took the update, but its answer cannot be read: try again,
  // with no tag; the retry completes.
  for (const [name, answer] of [
    ["not JSON", () => new Response("<html>", { status: 200 })],
    ["no body", () => new Response(null, { status: 200 })],
    ["no status", () => Response.json({ tags: [] })],
  ]) {
    const mc = fakeMailchimp({
      members: { [HASH]: { status: "subscribed", tags: ["newsletter"] } },
      fail: (method, path, n) =>
        method === "PATCH" && n === 1 ? answer : null,
    });
    assert.deepEqual(await audienceWith(mc)(), { kind: "upstream" }, name);
    assert.deepEqual(
      mc.calls.map((c) => c.method),
      ["GET", "PATCH"],
      name,
    );
    assert.deepEqual(mc.store.get(HASH).tags, ["newsletter"], name);
    assert.deepEqual(
      await audienceWith(mc)(),
      { kind: "emailable", created: false, restored: false, excluded: false },
      `${name}: retry`,
    );
    assert.deepEqual(
      mc.store.get(HASH).tags,
      ["newsletter", REQUEST.eventTag],
      name,
    );
  }

  // At the API: the visitor is told the address cannot be emailed, never
  // that the joining details are on their way, and no journey starts.
  const api = apiWith({ mailchimp: optedOut("unsubscribed") });
  const res = await api.post(SEAT);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.emailable, false);
  assert.equal(
    confirmationShown(
      formLoader()("app/conversation/form-parts.tsx"),
      200,
      data,
      EMAIL,
    ),
    fill(COPY.seat.confirmedNotEmailable, { email: EMAIL }),
  );
  assert.ok(!api.mailchimp.calls.some((c) => c.path.endsWith("/tags")));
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
      c.method === "PATCH" ? "PATCH" : c.body.tags.map((t) => t.name).join("+"),
    );
  // The trigger call carries the exclusion again (finding #10 residual), so
  // a parallel refusal can never leave this contact subscribed without it.
  assert.deepEqual(order, ["webinar", "PATCH", `webinar+${REQUEST.eventTag}`]);
  assert.equal(mc.store.get(HASH).status, "subscribed");
});

test("WB-010 (Codex W1 #2) a contact whose exclusion write is refused is not restored: it stays unsubscribed or transactional and the answer is try again", async () => {
  const logs = [];
  const sink = {
    log() {},
    info() {},
    warn: (...parts) => logs.push(["warn", parts.join(" ")]),
    error: (...parts) => logs.push(["error", parts.join(" ")]),
  };
  const refused = (status) => (m, p, n) =>
    m === "POST" && p.endsWith("/tags") && n === 1
      ? Response.json({ title: "Invalid Resource" }, { status })
      : null;
  // Codex's case: the exclusion write is rejected, and every later write
  // (the exclusion again, the compensating unsubscribe) would fail too. No
  // restore is attempted, so nothing can be left subscribed without it. (An
  // archived contact gets no write at all: Codex W1 round 3 #1.)
  const everythingAfterFails = (status) => (m, p, n, init) =>
    refused(status)(m, p, n, init) ??
    (m === "GET" ? null : new Response(null, { status: 503 }));
  for (const status of ["unsubscribed", "transactional"]) {
    for (const answer of [400, 404, 503]) {
      for (const [name, fail] of [
        ["refused", refused(answer)],
        ["everything after fails", everythingAfterFails(answer)],
      ]) {
        const label = `${status}, exclusion answered ${answer}, ${name}`;
        const mc = fakeMailchimp({
          members: { [HASH]: { status, tags: [] } },
          fail,
        });
        assert.deepEqual(
          await audienceWith(mc, { console: sink })(),
          { kind: "upstream" },
          label,
        );
        assert.deepEqual(writesOf(mc.calls), ["webinar active"], label);
        assert.equal(
          mc.store.get(HASH).status,
          status,
          `${label}: not restored`,
        );
        assert.deepEqual(mc.store.get(HASH).tags, [], label);
      }
    }
  }
  assert.ok(
    logs.every(([level]) => level !== "error"),
    `no contact left unprotected: ${JSON.stringify(logs)}`,
  );

  // Once Mailchimp accepts the exclusion, a retry restores the contact.
  const mc = fakeMailchimp({
    members: { [HASH]: { status: "unsubscribed", tags: [] } },
    fail: refused(400),
  });
  assert.equal((await audienceWith(mc)()).kind, "upstream");
  assert.deepEqual(await audienceWith(mc)(), {
    kind: "emailable",
    created: false,
    restored: true,
    excluded: true,
  });
  assert.equal(mc.store.get(HASH).status, "subscribed");
  assert.deepEqual(
    mc.store.get(HASH).tags.slice().sort(),
    ["webinar", REQUEST.eventTag].sort(),
  );
});

test("WB-010 a restore refused for compliance or deletion takes back the exclusion it added; any other refusal keeps it on the contact, which stays unsubscribed (Codex W1 #1); suppressed states are never written", async () => {
  const compliance = (m) =>
    m === "PATCH"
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
  const forgotten = fakeMailchimp({
    members: { [HASH]: { status: "transactional", tags: [] } },
    fail: (m) =>
      m === "PATCH"
        ? Response.json(
            { title: "Forgotten Email Not Subscribed", detail: "forgotten" },
            { status: 400 },
          )
        : null,
  });
  assert.deepEqual(await audienceWith(forgotten)(), {
    kind: "not_emailable",
    reason: "forgotten",
  });
  assert.deepEqual(writesOf(forgotten.calls), [
    "webinar active",
    "PATCH subscribed",
    "webinar inactive",
  ]);
  assert.deepEqual(forgotten.store.get(HASH).tags, []);
  // Every other refusal keeps the exclusion, with no fresh read and no
  // take-back: a parallel sign-up that does restore the contact may rely on
  // it, and on a contact that is not subscribed it changes nothing.
  for (const [name, answer, expected] of [
    ["a temporary restriction", RESTRICTED, { kind: "provider_limited" }],
    [
      "an answer that is not subscribed",
      () => Response.json({ status: "pending" }),
      { kind: "not_emailable", reason: "not_subscribed" },
    ],
    [
      "an address Mailchimp calls fake",
      () =>
        Response.json(
          { title: "Invalid Resource", detail: "x looks fake or invalid" },
          { status: 400 },
        ),
      { kind: "invalid_email" },
    ],
  ]) {
    const kept = fakeMailchimp({
      members: { [HASH]: { status: "unsubscribed", tags: [] } },
      fail: (m) => (m === "PATCH" ? answer() : null),
    });
    assert.deepEqual(await audienceWith(kept)(), expected, name);
    assert.deepEqual(
      writesOf(kept.calls),
      ["webinar active", "PATCH subscribed"],
      name,
    );
    assert.equal(kept.calls.filter((c) => c.method === "GET").length, 1, name);
    assert.equal(kept.store.get(HASH).status, "unsubscribed", name);
    assert.deepEqual(kept.store.get(HASH).tags, ["webinar"], name);
  }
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

test("WB-010 (Codex W1 round 3 #1) an archived contact who signs up is left archived: one read, no write at all, and the honest can't-email answer that still shows the joining link, never try again; a retry answers the same, and the log names nobody", async () => {
  const logs = [];
  const sink = {
    log() {},
    info() {},
    warn: (...parts) => logs.push(["warn", parts.join(" ")]),
    error: (...parts) => logs.push(["error", parts.join(" ")]),
  };
  for (const tags of [[], ["newsletter"], ["webinar", "webinar-oct21-1000"]]) {
    const label = `archived with tags ${JSON.stringify(tags)}`;
    const merge_fields = { FNAME: "", LNAME: "Person", COUNTRY: "" };
    const mc = fakeMailchimp({
      members: {
        [HASH]: { status: "archived", tags: [...tags], merge_fields },
      },
    });
    const run = audienceWith(mc, { console: sink });
    const before = logs.length;
    // Every Mailchimp call succeeded and no retry changes the answer, so it
    // is the not-emailable one (a 200), never "upstream" (a 502 "try
    // again", which WB-008 keeps for a failed provider call).
    for (const attempt of ["first", "retry"]) {
      assert.deepEqual(
        await run(TYPED),
        { kind: "not_emailable", reason: "not_subscribed" },
        attempt,
      );
    }
    assert.deepEqual(
      mc.calls.map((c) => c.method),
      ["GET", "GET"],
      `${label}: one read per attempt and no write`,
    );
    const member = mc.store.get(HASH);
    assert.equal(member.status, "archived", label);
    assert.deepEqual(member.tags, tags, `${label}: tags unchanged`);
    assert.deepEqual(member.merge_fields, merge_fields, label);
    const lines = logs.slice(before);
    assert.equal(lines.length, 2, JSON.stringify(lines));
    for (const [level, line] of lines) {
      assert.equal(level, "warn", line);
      assert.match(line, /left archived/);
      assert.match(line, /does not promise that the exclusion tag survives/);
      assert.match(line, /told we cannot email them and shown the joining/);
      // Mailchimp brings a hand-unarchived contact back with its last
      // status, so whoever unarchives it adds the exclusion as well.
      assert.match(
        line,
        /unarchives it by hand in Mailchimp adds the exclusion tag/,
      );
    }
  }
  // Archived only at the second read, after a "Member Exists" race: the
  // first read found nobody, then the create was refused because the contact
  // exists. The same honest answer, nothing written after the refused
  // create, and the contact stays archived. The log check below covers these
  // lines too.
  {
    const archived = () => ({
      status: "archived",
      tags: ["newsletter"],
      merge_fields: { FNAME: "", LNAME: "Person", COUNTRY: "" },
    });
    const mc = fakeMailchimp({
      fail: (m, p, n) => {
        if (m !== "POST" || p !== "/members" || n !== 1) return null;
        mc.store.set(HASH, archived());
        return Response.json(
          { title: "Member Exists", detail: "already a list member" },
          { status: 400 },
        );
      },
    });
    const before = logs.length;
    assert.deepEqual(
      await audienceWith(mc, { console: sink })(TYPED),
      { kind: "not_emailable", reason: "not_subscribed" },
      "the same answer as an archived contact found at the first read",
    );
    assert.deepEqual(
      mc.calls.map((c) => c.method),
      ["GET", "POST", "GET"],
      "read, the refused create, read again: nothing written after",
    );
    assert.deepEqual(writesOf(mc.calls), ["POST subscribed"]);
    assert.deepEqual(
      mc.store.get(HASH),
      archived(),
      "still archived as it was",
    );
    const lines = logs.slice(before);
    assert.equal(lines.length, 2, JSON.stringify(lines));
    assert.match(lines[0][1], /create 400 member_exists/);
    assert.match(lines[1][1], /left archived/);
  }
  for (const [, line] of logs) {
    assert.ok(
      !line.toLowerCase().includes("ann@") && !line.includes(HASH),
      `no address or member id in a log line: ${line}`,
    );
  }

  // At the API: the 200 with the honest "can't email" words, the joining
  // link and the calendar file (like a cleaned or pending address), and
  // nothing written.
  const api = apiWith({
    mailchimp: fakeMailchimp({
      members: { [HASH]: { status: "archived", tags: [] } },
    }),
  });
  const res = await api.post(SEAT);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.deepEqual(
    [data.ok, data.accepted, data.emailable, "alreadyRegistered" in data],
    [true, true, false, false],
  );
  assert.equal(
    confirmationShown(
      formLoader()("app/conversation/form-parts.tsx"),
      200,
      data,
      EMAIL,
    ),
    fill(COPY.seat.confirmedNotEmailable, { email: EMAIL }),
  );
  assert.ok(api.mailchimp.calls.every((c) => c.method === "GET"));
  assert.equal(api.mailchimp.store.get(HASH).status, "archived");
  assert.deepEqual(api.mailchimp.store.get(HASH).tags, []);

  // Unsubscribed and transactional contacts are still restored: the
  // exclusion, the subscription, then the trigger with the exclusion again
  // (finding #10 residual).
  for (const status of ["unsubscribed", "transactional"]) {
    const plain = fakeMailchimp({ members: { [HASH]: { status, tags: [] } } });
    assert.equal((await audienceWith(plain)()).kind, "emailable", status);
    assert.deepEqual(
      writesOf(plain.calls),
      [
        "webinar active",
        "PATCH subscribed",
        `webinar active+${REQUEST.eventTag} active`,
      ],
      status,
    );
  }
});

/** A sign-up typed with every detail: anyone can type anyone's address. */
const TYPED = {
  ...REQUEST,
  firstName: "Attacker",
  lastName: "Chosen",
  country: "Kenya",
};

test("WB-009 a sign-up only fills in details a contact has empty: a new contact gets everything typed, an existing one keeps its names", async () => {
  const fresh = fakeMailchimp();
  await audienceWith(fresh)(TYPED);
  assert.equal(
    fresh.calls.find((c) => c.method === "GET").query,
    "?fields=status,tags,merge_fields",
    "the member read asks for the merge fields",
  );
  assert.deepEqual(
    fresh.calls.find((c) => c.method === "POST" && c.path === "/members").body
      .merge_fields,
    { FNAME: "Attacker", LNAME: "Chosen", COUNTRY: "Kenya" },
    "a new contact gets every detail typed",
  );

  const mc = fakeMailchimp({
    members: {
      [HASH]: {
        status: "subscribed",
        tags: ["newsletter"],
        merge_fields: { FNAME: "Real", LNAME: "  ", COUNTRY: "" },
      },
    },
  });
  const run = audienceWith(mc);
  const first = await run(TYPED);
  // An update only: nothing that could create a contact, nor the address.
  assert.deepEqual(mc.calls.find((c) => c.method === "PATCH").body, {
    merge_fields: { LNAME: "Chosen", COUNTRY: "Kenya" },
  });
  const kept = { FNAME: "Real", LNAME: "Chosen", COUNTRY: "Kenya" };
  assert.deepEqual(mc.store.get(HASH).merge_fields, kept, "FNAME stays Real");
  const second = await run({
    ...TYPED,
    firstName: "Someone",
    lastName: "Else",
    country: "Other",
  });
  assert.deepEqual(second, first, "a repeat answers the same");
  assert.deepEqual(
    mc.calls.filter((c) => c.method === "PATCH")[1].body.merge_fields,
    {},
    "nothing left to fill, nothing replaced",
  );
  assert.deepEqual(mc.store.get(HASH).merge_fields, kept);

  // Merge fields Mailchimp did not show are never written over.
  const unreadable = fakeMailchimp({
    members: { [HASH]: { status: "subscribed", tags: [], merge_fields: null } },
  });
  assert.equal((await audienceWith(unreadable)(TYPED)).kind, "emailable");
  assert.deepEqual(
    unreadable.calls.find((c) => c.method === "PATCH").body.merge_fields,
    {},
  );

  // A restore keeps the names a contact has and fills in its empty country.
  const back = fakeMailchimp({
    members: {
      [HASH]: {
        status: "unsubscribed",
        tags: [],
        merge_fields: { FNAME: "Real", LNAME: "Person", COUNTRY: "" },
      },
    },
  });
  assert.equal((await audienceWith(back)(TYPED)).kind, "emailable");
  const restore = back.calls.find((c) => c.method === "PATCH");
  assert.deepEqual(restore.body, {
    status: "subscribed",
    merge_fields: { COUNTRY: "Kenya" },
  });
  assert.deepEqual(back.store.get(HASH).merge_fields, {
    FNAME: "Real",
    LNAME: "Person",
    COUNTRY: "Kenya",
  });

  // An audience without COUNTRY: absent counts as empty, and the update is
  // repeated once without it when Mailchimp refuses the merge field.
  const noCountry = fakeMailchimp({
    members: {
      [HASH]: {
        status: "subscribed",
        tags: [],
        merge_fields: { FNAME: "", LNAME: "" },
      },
    },
    fail: (method, path, n, init) =>
      method === "PATCH" && JSON.parse(init.body).merge_fields.COUNTRY
        ? Response.json(
            {
              title: "Invalid Resource",
              detail: "Your merge fields were invalid.",
              errors: [{ field: "COUNTRY", message: "unknown" }],
            },
            { status: 400 },
          )
        : null,
  });
  assert.equal((await audienceWith(noCountry)(TYPED)).kind, "emailable");
  assert.deepEqual(
    noCountry.calls
      .filter((c) => c.method === "PATCH")
      .map((c) => c.body.merge_fields),
    [
      { FNAME: "Attacker", LNAME: "Chosen", COUNTRY: "Kenya" },
      { FNAME: "Attacker", LNAME: "Chosen" },
    ],
  );
});

/**
 * An unsubscribed contact whose exclusion is gone again by the time the
 * restoring PATCH lands (a parallel sign-up refused for compliance or deletion
 * took it back): the case the compensating calls exist for. `also` injects
 * more, like fakeMailchimp's `fail`, and gets the fake as its last argument.
 */
function exclusionGoneAtRestore(also = () => null) {
  let mc;
  mc = fakeMailchimp({
    members: { [HASH]: { status: "unsubscribed", tags: [] } },
    fail: (method, path, n, init) => {
      if (method === "PATCH" && n === 1) {
        const member = mc.store.get(HASH);
        member.tags = member.tags.filter((tag) => tag !== "webinar");
      }
      return also(method, path, n, init, mc);
    },
  });
  return mc;
}

test("WB-010 compensating calls run outside the sign-up budget: a restore that times out late in the budget is still read again, re-marked and undone, each with its own timeout", async () => {
  const { COMPENSATION_TIMEOUT_MS } = loader()(
    "lib/webinar-campaign/audience.ts",
  );
  assert.equal(COMPENSATION_TIMEOUT_MS, 4000);
  const UNDO_ANSWERS_AFTER_MS = 150;
  const clock = handClock();
  let restoreAbortedAfter = null;
  let undoAbortedWhenAnswered = null;
  const mc = exclusionGoneAtRestore((method, path, n, init, fake) => {
    if (method === "POST" && path.endsWith("/tags") && n === 1) {
      // The exclusion goes on so slowly that 40 ms of the 5 s budget are
      // left for the restore.
      clock.set(5000 - 40);
      return null;
    }
    if (method === "PATCH" && n === 1) {
      // The restore: Mailchimp applies it but never answers. Its own
      // timeout (what was left of the budget) aborts it, and by then the
      // budget is spent.
      fake.store.get(HASH).status = "subscribed";
      return hangUntilAborted(init, (ms) => {
        restoreAbortedAfter = ms;
        clock.set(5000 + 1);
      });
    }
    if (method === "POST" && path.endsWith("/tags") && n === 2) {
      // The re-mark is refused, so the contact must go back.
      return new Response(null, { status: 503 });
    }
    if (method === "PATCH" && n === 2) {
      // The undo answers after 150 ms: far more than the budget allowed.
      return new Promise((resolve) =>
        setTimeout(resolve, UNDO_ANSWERS_AFTER_MS),
      ).then(() => (answer) => {
        undoAbortedWhenAnswered = init.signal.aborted;
        return answer;
      });
    }
    return null;
  });
  // AbortSignal.timeout's timer does not keep the process alive by itself.
  const keepAlive = setInterval(() => {}, 20);
  let outcome;
  try {
    outcome = await audienceWith(mc, { now: clock.now })();
  } finally {
    clearInterval(keepAlive);
  }
  assert.deepEqual(outcome, { kind: "upstream" });
  assert.ok(
    restoreAbortedAfter !== null && restoreAbortedAfter < 900,
    `the restore stopped at what was left of the budget, not its 1 s timeout (${restoreAbortedAfter} ms)`,
  );
  assert.equal(
    mc.calls.filter((c) => c.method === "GET").length,
    2,
    "read again after the budget was spent",
  );
  assert.deepEqual(writesOf(mc.calls), [
    "webinar active",
    "PATCH subscribed",
    "webinar active",
    "PATCH unsubscribed",
  ]);
  assert.equal(
    undoAbortedWhenAnswered,
    false,
    "the undo was still running after the budget was spent: it has its own timeout",
  );
  assert.equal(
    mc.store.get(HASH).status,
    "unsubscribed",
    "never left subscribed without the exclusion",
  );
  assert.equal((await audienceWith(mc)()).kind, "emailable", "retry");
  assert.deepEqual(
    mc.store.get(HASH).tags.slice().sort(),
    ["webinar", REQUEST.eventTag].sort(),
  );

  // The restore's own answer used up the budget: the trigger is never sent,
  // and the contact keeps the exclusion its first write put on; the retry
  // starts the journey.
  const spent = handClock();
  const late = fakeMailchimp({
    members: { [HASH]: { status: "unsubscribed", tags: [] } },
    fail: (method, path, n) => {
      if (method === "PATCH" && n === 1) spent.set(5000);
      return null;
    },
  });
  assert.deepEqual(await audienceWith(late, { now: spent.now })(), {
    kind: "upstream",
  });
  assert.deepEqual(writesOf(late.calls), [
    "webinar active",
    "PATCH subscribed",
  ]);
  assert.equal(late.store.get(HASH).status, "subscribed");
  assert.deepEqual(late.store.get(HASH).tags, ["webinar"]);
  assert.deepEqual(await audienceWith(late)(), {
    kind: "emailable",
    created: false,
    restored: false,
    excluded: true,
  });
  assert.deepEqual(
    late.store.get(HASH).tags.slice().sort(),
    ["webinar", REQUEST.eventTag].sort(),
  );
});

test("WB-010 a restore whose outcome is unknown is read again before the 502: the exclusion goes on, or the contact goes back", async () => {
  const reads = (mc) => mc.calls.filter((c) => c.method === "GET").length;
  const lostAnswer = (clock) => () => {
    clock?.set(10_000);
    throw timeoutError();
  };

  // The pre-mark accepted but gone again by the time the restore lands, the
  // restore applied but its answer lost after the budget ran out: the member
  // is read again and the exclusion goes on before the 502. The retry then
  // starts the journey.
  const clock = handClock();
  const lost = exclusionGoneAtRestore((method, path, n) =>
    method === "PATCH" && n === 1 ? lostAnswer(clock) : null,
  );
  assert.deepEqual(await audienceWith(lost, { now: clock.now })(), {
    kind: "upstream",
  });
  assert.deepEqual(writesOf(lost.calls), [
    "webinar active",
    "PATCH subscribed",
    "webinar active",
  ]);
  assert.equal(reads(lost), 2, "read again before answering");
  assert.equal(lost.store.get(HASH).status, "subscribed");
  assert.deepEqual(lost.store.get(HASH).tags, ["webinar"]);
  assert.deepEqual(await audienceWith(lost)(), {
    kind: "emailable",
    created: false,
    restored: false,
    excluded: true,
  });
  assert.deepEqual(
    lost.store.get(HASH).tags.slice().sort(),
    ["webinar", REQUEST.eventTag].sort(),
  );

  // A 503 or a 429 to the restore may or may not have applied: read again.
  // Still unsubscribed → nothing more; the pre-mark stays for the retry.
  for (const status of [503, 429]) {
    const mc = fakeMailchimp({
      members: { [HASH]: { status: "unsubscribed", tags: [] } },
      fail: (method) =>
        method === "PATCH" ? new Response("busy", { status }) : null,
    });
    assert.deepEqual(await audienceWith(mc)(), { kind: "upstream" }, status);
    assert.equal(reads(mc), 2, `${status}: read again`);
    assert.deepEqual(
      writesOf(mc.calls),
      ["webinar active", "PATCH subscribed"],
      status,
    );
    assert.equal(mc.store.get(HASH).status, "unsubscribed", status);
    assert.deepEqual(mc.store.get(HASH).tags, ["webinar"], status);
  }

  // A 200 whose body cannot be read: read again; subscribed and already
  // excluded → nothing to add; the retry starts the journey.
  const garbled = fakeMailchimp({
    members: { [HASH]: { status: "unsubscribed", tags: [] } },
    fail: (method, path, n) =>
      method === "PATCH" && n === 1
        ? () => new Response("<html>", { status: 200 })
        : null,
  });
  assert.deepEqual(await audienceWith(garbled)(), { kind: "upstream" });
  assert.equal(reads(garbled), 2);
  assert.deepEqual(writesOf(garbled.calls), [
    "webinar active",
    "PATCH subscribed",
  ]);
  assert.equal((await audienceWith(garbled)()).kind, "emailable");
  assert.deepEqual(
    garbled.store.get(HASH).tags.slice().sort(),
    ["webinar", REQUEST.eventTag].sort(),
  );

  // The fresh read fails too: nothing more is written, and the contact keeps
  // the exclusion its pre-mark put on.
  const kept = fakeMailchimp({
    members: { [HASH]: { status: "unsubscribed", tags: [] } },
    fail: (method, path, n) => {
      if (method === "PATCH" && n === 1) return lostAnswer();
      if (method === "GET" && n === 2) throw new TypeError("fetch failed");
      return null;
    },
  });
  assert.deepEqual(await audienceWith(kept)(), { kind: "upstream" });
  assert.deepEqual(writesOf(kept.calls), [
    "webinar active",
    "PATCH subscribed",
  ]);
  assert.deepEqual(kept.store.get(HASH).tags, ["webinar"]);

  // Subscribed without the exclusion and the exclusion is refused: the
  // contact goes back to unsubscribed.
  const back = exclusionGoneAtRestore((method, path, n) => {
    if (method === "PATCH" && n === 1) return lostAnswer();
    return method === "POST" && path.endsWith("/tags") && n === 2
      ? new Response(null, { status: 503 })
      : null;
  });
  assert.deepEqual(await audienceWith(back)(), { kind: "upstream" });
  assert.deepEqual(writesOf(back.calls), [
    "webinar active",
    "PATCH subscribed",
    "webinar active",
    "PATCH unsubscribed",
  ]);
  assert.equal(back.store.get(HASH).status, "unsubscribed");

  // The fresh read shows it subscribed without the exclusion, and nothing
  // answers the compensating writes: one error line for the operator, which
  // names no contact.
  const logs = [];
  const sink = {
    log() {},
    info() {},
    warn: (...parts) => logs.push(["warn", parts.join(" ")]),
    error: (...parts) => logs.push(["error", parts.join(" ")]),
  };
  const dark = exclusionGoneAtRestore((method, path, n) => {
    if (method === "PATCH" && n === 1) return lostAnswer();
    return method !== "GET" && n >= 2
      ? new Response(null, { status: 503 })
      : null;
  });
  assert.deepEqual(await audienceWith(dark, { console: sink })(), {
    kind: "upstream",
  });
  const errors = logs.filter(([level]) => level === "error");
  assert.equal(errors.length, 1, JSON.stringify(logs));
  assert.match(errors[0][1], /may be subscribed without the exclusion tag/);
  for (const [, line] of logs) {
    assert.ok(
      !line.toLowerCase().includes("ann@") && !line.includes(HASH),
      `no address or member id in a log line: ${line}`,
    );
  }
});

/** Mailchimp's per-address restriction (a definite refusal). */
const RESTRICTED = () =>
  Response.json(
    {
      title: "Invalid Resource",
      detail:
        "x has signed up to a lot of lists very recently; we're not allowing more signups for now",
    },
    { status: 400 },
  );

test("WB-009/WB-010 two sign-ups for one address at once: a refused one never takes away the exclusion a parallel restore relies on", async () => {
  const mc = fakeMailchimp({
    members: { [HASH]: { status: "unsubscribed", tags: [] } },
    gate: interleave([
      "A GET",
      "B GET",
      "A POST tags",
      "B POST tags",
      "A PATCH",
      "B PATCH",
    ]),
    fail: (method, path, n, init, who) =>
      who === "B" && method === "PATCH" ? RESTRICTED() : null,
  });
  const [a, b] = await Promise.all([
    audienceWith(mc)(),
    audienceWith(mc, { fetch: mc.as("B") })(),
  ]);
  assert.deepEqual(a, {
    kind: "emailable",
    created: false,
    restored: true,
    excluded: true,
  });
  assert.deepEqual(b, { kind: "provider_limited" });
  const member = mc.store.get(HASH);
  assert.equal(member.status, "subscribed");
  assert.deepEqual(
    member.tags.slice().sort(),
    ["webinar", REQUEST.eventTag].sort(),
    "subscribed, and still excluded from broad mail",
  );
  assert.equal(
    mc.calls.filter((c) => c.who === "B" && c.method === "GET").length,
    1,
    "a restriction is no reason to read again or take anything back",
  );
  assert.ok(
    !mc.calls.some((c) => c.body?.tags?.some((t) => t.status === "inactive")),
    "nobody took the exclusion off",
  );

  // On its own, a restore refused for compliance still takes back the
  // exclusion it added (WB-010), after a fresh read shows the contact still
  // not subscribed.
  const alone = fakeMailchimp({
    members: { [HASH]: { status: "unsubscribed", tags: [] } },
    fail: (method) =>
      method === "PATCH"
        ? Response.json(
            { title: "Member In Compliance State", detail: "compliance state" },
            { status: 400 },
          )
        : null,
  });
  assert.deepEqual(await audienceWith(alone)(), {
    kind: "not_emailable",
    reason: "compliance",
  });
  assert.deepEqual(writesOf(alone.calls), [
    "webinar active",
    "PATCH subscribed",
    "webinar inactive",
  ]);
  assert.equal(alone.calls.filter((c) => c.method === "GET").length, 2);
  assert.deepEqual(alone.store.get(HASH).tags, []);
  // If that read fails, the exclusion stays: harmless while not subscribed.
  const unread = fakeMailchimp({
    members: { [HASH]: { status: "unsubscribed", tags: [] } },
    fail: (method, path, n) => {
      if (method === "PATCH") {
        return Response.json(
          { title: "Member In Compliance State", detail: "compliance state" },
          { status: 400 },
        );
      }
      return method === "GET" && n === 2
        ? new Response("down", { status: 500 })
        : null;
    },
  });
  assert.deepEqual(await audienceWith(unread)(), {
    kind: "not_emailable",
    reason: "compliance",
  });
  assert.deepEqual(writesOf(unread.calls), [
    "webinar active",
    "PATCH subscribed",
  ]);
  assert.equal(unread.calls.filter((c) => c.method === "GET").length, 2);
  assert.deepEqual(unread.store.get(HASH).tags, ["webinar"]);
  // An exclusion the contact had before is never this sign-up's to take back.
  const before = fakeMailchimp({
    members: { [HASH]: { status: "unsubscribed", tags: ["webinar"] } },
    fail: (method) => (method === "PATCH" ? RESTRICTED() : null),
  });
  assert.deepEqual(await audienceWith(before)(), { kind: "provider_limited" });
  assert.deepEqual(writesOf(before.calls), [
    "webinar active",
    "PATCH subscribed",
  ]);
  assert.equal(before.calls.filter((c) => c.method === "GET").length, 1);
  assert.deepEqual(before.store.get(HASH).tags, ["webinar"]);
});

// Finding #10's residual: when Mailchimp refuses one of two parallel
// sign-ups for a never-archived contact and that request's fresh read and
// un-mark both land BEFORE the other request's restoring PATCH, the trigger
// call re-adds the exclusion. Only a refusal for compliance or deletion
// still takes the exclusion back (Codex W1 #1), so that refusal is used
// here, although Mailchimp would refuse the other request for the same
// reason.
test("finding #10 residual: a refused sign-up whose re-read and un-mark land before a parallel restore's PUT no longer leaves the contact subscribed without the exclusion (the trigger call re-adds it)", async () => {
  const mc = fakeMailchimp({
    members: { [HASH]: { status: "unsubscribed", tags: [] } },
    gate: interleave([
      "A GET",
      "B GET",
      "A POST tags",
      "B POST tags",
      "B PATCH",
      "B GET",
      "B POST tags",
      "A PATCH",
    ]),
    fail: (method, path, n, init, who) =>
      who === "B" && method === "PATCH"
        ? Response.json(
            { title: "Member In Compliance State", detail: "compliance state" },
            { status: 400 },
          )
        : null,
  });
  const [a, b] = await Promise.all([
    audienceWith(mc)(),
    audienceWith(mc, { fetch: mc.as("B") })(),
  ]);
  assert.equal(a.kind, "emailable");
  assert.deepEqual(b, { kind: "not_emailable", reason: "compliance" });
  assert.ok(
    mc.calls.some(
      (c) =>
        c.who === "B" && c.body?.tags?.some((t) => t.status === "inactive"),
    ),
    "B's take-back did land before A's restore",
  );
  const member = mc.store.get(HASH);
  assert.equal(member.status, "subscribed");
  assert.ok(
    member.tags.includes("webinar"),
    `never subscribed without the exclusion: ${JSON.stringify(member.tags)}`,
  );
});

// Codex W1 #1: one sign-up reads the contact as not subscribed and decides to
// take the exclusion back; before that removal lands, a parallel sign-up
// restores the contact and writes both tags; the removal then lands last.
// The gate lets B read the contact (no exclusion yet) before A's first tag
// write, holds A's restore until B's PATCH has been answered (and B, under the
// old code, has read the contact again: still not subscribed), and holds any
// take-back from B until A's final tag write has been applied. Under the old
// code the contact ended subscribed with only the seat tag. A refusal that
// is not about the contact itself no longer takes anything back, so nothing
// lands last.
test("Codex W1 #1: a take-back can never land after a parallel restore's final tag write: a sign-up refused for a restriction or a not-subscribed answer keeps the exclusion", async () => {
  for (const [name, answer, expected] of [
    ["a temporary restriction", RESTRICTED, { kind: "provider_limited" }],
    [
      "an answer that is not subscribed",
      () => Response.json({ status: "pending" }),
      { kind: "not_emailable", reason: "not_subscribed" },
    ],
  ]) {
    let readB;
    const bRead = new Promise((resolve) => (readB = resolve));
    let answeredB;
    const bAnswered = new Promise((resolve) => (answeredB = resolve));
    let taggedA;
    const aTagged = new Promise((resolve) => (taggedA = resolve));
    let aTagCalls = 0;
    let aTagWrites = 0;
    let bReads = 0;
    const mc = fakeMailchimp({
      members: { [HASH]: { status: "unsubscribed", tags: [] } },
      gate: async (call) => {
        if (call.who === "A" && call.path.endsWith("/tags")) {
          aTagCalls += 1;
          if (aTagCalls === 1) await bRead;
        }
        if (call.who === "A" && call.method === "PATCH") {
          await bAnswered;
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
        if (
          call.who === "B" &&
          call.body?.tags?.some((t) => t.status === "inactive")
        ) {
          await aTagged;
        }
      },
      fail: (method, path, n, init, who) => {
        if (who === "B" && method === "GET") {
          bReads += 1;
          if (bReads === 1) {
            return (applied) => {
              readB();
              return applied;
            };
          }
        }
        if (who === "B" && method === "PATCH") {
          answeredB();
          return answer();
        }
        if (who === "A" && method === "POST" && path.endsWith("/tags")) {
          aTagWrites += 1;
          if (aTagWrites === 2) {
            return (applied) => {
              taggedA();
              return applied;
            };
          }
        }
        return null;
      },
    });
    const [a, b] = await Promise.all([
      audienceWith(mc)(),
      audienceWith(mc, { fetch: mc.as("B") })(),
    ]);
    assert.deepEqual(
      a,
      { kind: "emailable", created: false, restored: true, excluded: true },
      name,
    );
    assert.deepEqual(b, expected, name);
    const member = mc.store.get(HASH);
    assert.equal(member.status, "subscribed", name);
    assert.deepEqual(
      member.tags.slice().sort(),
      ["webinar", REQUEST.eventTag].sort(),
      `${name}: subscribed, and still excluded from broad mail`,
    );
    assert.ok(
      !mc.calls.some((c) => c.body?.tags?.some((t) => t.status === "inactive")),
      `${name}: nobody took the exclusion off`,
    );
    assert.deepEqual(
      writesOf(mc.calls.filter((c) => c.who === "B")),
      ["webinar active", "PATCH subscribed"],
      `${name}: B wrote nothing after its refusal`,
    );
  }

  // Both sign-ups refused for compliance: the contact keeps no exclusion
  // from either attempt (WB-010), whichever take-back lands last.
  const both = fakeMailchimp({
    members: { [HASH]: { status: "unsubscribed", tags: [] } },
    gate: interleave([
      "A GET",
      "B GET",
      "A POST tags",
      "B POST tags",
      "A PATCH",
      "B PATCH",
    ]),
    fail: (method) =>
      method === "PATCH"
        ? Response.json(
            { title: "Member In Compliance State", detail: "compliance state" },
            { status: 400 },
          )
        : null,
  });
  const refusals = await Promise.all([
    audienceWith(both)(),
    audienceWith(both, { fetch: both.as("B") })(),
  ]);
  for (const refusal of refusals) {
    assert.deepEqual(refusal, { kind: "not_emailable", reason: "compliance" });
  }
  assert.equal(both.store.get(HASH).status, "unsubscribed");
  assert.deepEqual(both.store.get(HASH).tags, []);
});

// Codex W1 round 4: a contact found by the read is only ever updated, never
// created. Mailchimp's "Update list member" (PATCH) answers 404 when the
// contact is gone; "Add or update" (PUT) made it again, subscribed and
// without the exclusion. This matches the member update after the read
// whatever its method, so each case below runs the same interleaving
// against the code before the fix too.
const isMemberUpdate = (method, path) =>
  method !== "GET" && path === `/members/${HASH}`;

test("WB-010 (Codex W1 round 4) a subscribed, webinar-only contact removed between the read and the update is not re-created: its 404 writes no tag and answers try again, and the retry creates it with the exclusion in one call", async () => {
  let mc;
  mc = fakeMailchimp({
    members: { [HASH]: { status: "subscribed", tags: ["webinar"] } },
    fail: (method, path) => {
      // Removed in Mailchimp after the read, before the update lands.
      if (isMemberUpdate(method, path)) mc.store.delete(HASH);
      return null;
    },
  });
  assert.deepEqual(await audienceWith(mc)(), { kind: "upstream" });
  assert.equal(mc.store.has(HASH), false, "no contact re-created");
  assert.deepEqual(
    mc.calls.map((c) => c.method),
    ["GET", "PATCH"],
    "the update only, and no tag write",
  );
  // The visitor's retry finds nobody and takes the new-contact path: the
  // subscription and the exclusion in one call, then the seat tag.
  assert.deepEqual(await audienceWith(mc)(), {
    kind: "emailable",
    created: true,
    restored: false,
    excluded: true,
  });
  assert.deepEqual(writesOf(mc.calls.slice(2)), [
    "POST subscribed",
    `${REQUEST.eventTag} active`,
  ]);
  assert.deepEqual(mc.calls.find((c) => c.path === "/members").body.tags, [
    "webinar",
  ]);
  assert.equal(mc.store.get(HASH).status, "subscribed");
  assert.deepEqual(
    mc.store.get(HASH).tags.slice().sort(),
    ["webinar", REQUEST.eventTag].sort(),
  );
});

test("WB-010 (Codex W1 round 4) an unsubscribed contact removed after its exclusion and before the restore is not re-created: the restore's 404 writes nothing more and answers try again", async () => {
  let mc;
  mc = fakeMailchimp({
    members: { [HASH]: { status: "unsubscribed", tags: [] } },
    fail: (method, path) => {
      if (isMemberUpdate(method, path)) mc.store.delete(HASH);
      return null;
    },
  });
  assert.deepEqual(await audienceWith(mc)(), { kind: "upstream" });
  assert.equal(mc.store.has(HASH), false, "no contact re-created");
  assert.deepEqual(writesOf(mc.calls), ["webinar active", "PATCH subscribed"]);
  assert.equal(
    mc.calls.filter((c) => c.method === "GET").length,
    1,
    "a 404 is a certain answer: nothing to read again or settle",
  );
});

test("WB-010 (Codex W1 round 4) the compensating undo never re-creates a contact removed before it lands: one that no longer exists is not subscribed, so there is no error line", async () => {
  const logs = [];
  const sink = {
    log() {},
    info() {},
    warn: (...parts) => logs.push(["warn", parts.join(" ")]),
    error: (...parts) => logs.push(["error", parts.join(" ")]),
  };
  let updates = 0;
  let mc;
  mc = fakeMailchimp({
    members: { [HASH]: { status: "unsubscribed", tags: [] } },
    fail: (method, path, n) => {
      if (isMemberUpdate(method, path)) {
        updates += 1;
        if (updates === 1) {
          // The restore: a parallel take-back has removed the exclusion,
          // and Mailchimp applies the restore but its answer is lost.
          const member = mc.store.get(HASH);
          member.tags = member.tags.filter((tag) => tag !== "webinar");
          return () => {
            throw timeoutError();
          };
        }
        // The undo: the contact is removed just before it lands.
        mc.store.delete(HASH);
        return null;
      }
      // The re-mark is refused, so the contact must go back.
      return method === "POST" && path.endsWith("/tags") && n === 2
        ? new Response(null, { status: 503 })
        : null;
    },
  });
  assert.deepEqual(await audienceWith(mc, { console: sink })(), {
    kind: "upstream",
  });
  assert.equal(mc.store.has(HASH), false, "no contact re-created");
  assert.deepEqual(writesOf(mc.calls), [
    "webinar active",
    "PATCH subscribed",
    "webinar active",
    "PATCH unsubscribed",
  ]);
  assert.deepEqual(mc.calls.at(-1).body, { status: "unsubscribed" });
  assert.ok(
    logs.every(([level]) => level !== "error"),
    `no error line for a contact that does not exist: ${JSON.stringify(logs)}`,
  );
  for (const [, line] of logs) {
    assert.ok(
      !line.toLowerCase().includes("ann@") && !line.includes(HASH),
      `no address or member id in a log line: ${line}`,
    );
  }
});

test("WB-010 (Codex W1 round 4) the exclusion the read showed goes with the seat tag in one call, so a subscribed contact that comes back without its tags still ends excluded; one the read showed without it never gets it (A9)", async () => {
  // Between the read and the update the contact was archived and is back,
  // subscribed but without its tags: Mailchimp does not promise that tags
  // survive an unarchive.
  const backWithoutTags = (tags) => {
    let mc;
    mc = fakeMailchimp({
      members: { [HASH]: { status: "subscribed", tags: [...tags] } },
      fail: (method, path) => {
        if (isMemberUpdate(method, path)) mc.store.get(HASH).tags = [];
        return null;
      },
    });
    return mc;
  };
  const tagWrites = (mc) =>
    writesOf(mc.calls.filter((c) => c.path.endsWith("/tags")));

  const webinarOnly = backWithoutTags(["webinar"]);
  const outcome = await audienceWith(webinarOnly)();
  assert.deepEqual(
    webinarOnly.store.get(HASH).tags.slice().sort(),
    ["webinar", REQUEST.eventTag].sort(),
    "never the seat tag without the exclusion the read showed",
  );
  assert.deepEqual(tagWrites(webinarOnly), [
    `webinar active+${REQUEST.eventTag} active`,
  ]);
  assert.deepEqual(outcome, {
    kind: "emailable",
    created: false,
    restored: false,
    excluded: true,
  });

  const broad = backWithoutTags(["newsletter"]);
  assert.deepEqual(await audienceWith(broad)(), {
    kind: "emailable",
    created: false,
    restored: false,
    excluded: false,
  });
  assert.deepEqual(tagWrites(broad), [`${REQUEST.eventTag} active`]);
  assert.deepEqual(broad.store.get(HASH).tags, [REQUEST.eventTag]);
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

test("WB-004 success: emailable, and a repeat answers byte for byte the same, so nobody can check whether an address registered; nothing leaks", async () => {
  const api = apiWith();
  const first = await api.post(SEAT);
  assert.equal(first.status, 200);
  const firstText = await first.text();
  const data = JSON.parse(firstText);
  assert.deepEqual(data, {
    ok: true,
    accepted: true,
    emailable: true,
    intent: "seat",
    session: "main",
    message: COPY.api.accepted,
  });
  assert.ok(!("alreadyRegistered" in data), "no registration check");
  const again = await api.post(SEAT);
  assert.equal(again.status, 200);
  const againText = await again.text();
  assert.equal(
    againText,
    firstText,
    "a repeat sign-up cannot be told from a first one",
  );
  assert.ok(
    !firstText.includes(EMAIL) &&
      !firstText.toLowerCase().includes("ann@") &&
      !firstText.includes("zoom.us"),
  );
  // The page shows one neutral line for both answers.
  const form = formLoader()("app/conversation/form-parts.tsx");
  for (const text of [firstText, againText]) {
    assert.equal(
      confirmationShown(form, 200, JSON.parse(text), EMAIL),
      fill(NEUTRAL_CONFIRMATION, { email: EMAIL }),
    );
  }
});

test("WB-004 someone typing another person's address learns nothing about their registration and cannot rename them", async () => {
  const STRANGER = "stranger@example.com";
  const api = apiWith({
    mailchimp: fakeMailchimp({
      members: {
        [HASH]: {
          status: "subscribed",
          tags: ["newsletter", REQUEST.eventTag],
          merge_fields: { FNAME: "Real", LNAME: "Person", COUNTRY: "Kenya" },
        },
      },
    }),
  });
  const probe = { first_name: "Prober", last_name: "Typed", country: "Other" };
  const registered = await api.post({ ...SEAT, ...probe });
  const stranger = await api.post({ ...SEAT, ...probe, email: STRANGER });
  assert.deepEqual([registered.status, stranger.status], [200, 200]);
  const registeredText = await registered.text();
  assert.equal(
    registeredText,
    await stranger.text(),
    "a registered address and a new one get the same answer",
  );
  assert.equal(
    confirmationShown(
      formLoader()("app/conversation/form-parts.tsx"),
      200,
      JSON.parse(registeredText),
      EMAIL,
    ),
    fill(NEUTRAL_CONFIRMATION, { email: EMAIL }),
    "the page says nothing about the earlier registration",
  );
  assert.deepEqual(
    api.mailchimp.store.get(HASH).merge_fields,
    { FNAME: "Real", LNAME: "Person", COUNTRY: "Kenya" },
    "the registered person's details are untouched",
  );
  assert.equal(
    api.mailchimp.store.get(HASH).tags.filter((tag) => tag === REQUEST.eventTag)
      .length,
    1,
  );
  assert.deepEqual(
    api.mailchimp.store.get(createHashFor(STRANGER)).merge_fields,
    { FNAME: "Prober", LNAME: "Typed", COUNTRY: "Other" },
    "a new contact gets the names typed",
  );
});

test("WB-004 at the API: a name that reads as a link or an address is a 400 on its field, before Mailchimp", async () => {
  const api = apiWith();
  const cases = [
    ["first_name", "Parcel held - pay at evil.example"],
    ["first_name", "http://x"],
    ["last_name", "www.evil"],
    ["last_name", "ann@home"],
  ];
  for (const [index, [field, name]] of cases.entries()) {
    const res = await api.post(
      { ...SEAT, email: "victim@example.com", [field]: name },
      { headers: { "x-real-ip": `198.51.100.${index + 60}` } },
    );
    assert.equal(res.status, 400, name);
    assert.deepEqual(
      await res.json(),
      {
        ok: false,
        code: "invalid_name",
        message: COPY.api.invalid_name,
        field,
      },
      name,
    );
  }
  assert.equal(api.mailchimp.calls.length, 0, "no Mailchimp call, no email 01");
  const fine = await api.post({
    ...SEAT,
    first_name: "Mary-Ann",
    last_name: "O’Brien",
  });
  assert.equal(fine.status, 200);
});

test("WB-004 a `source` string (the report's attribution key) never refuses or changes a sign-up: an allow-listed key is kept, any other text counts as other; any other type is refused", async () => {
  const campaign = ready();
  const plain = validation.parseSubmission(body(), campaign);
  assert.equal(plain.ok, true);
  for (const [source, key] of [
    ["linkedin", "linkedin"],
    [" LinkedIn ", "linkedin"],
    ["", "other"],
    ["  LinkedIn post · 3 Dec  ", "other"],
    ["x".repeat(300), "other"],
    ["<b>bold</b> https://evil.example ann@example.com", "other"],
  ]) {
    assert.deepEqual(
      validation.parseSubmission(body({ source }), campaign),
      { ok: true, submission: { ...plain.submission, source: key } },
      `W1's submission plus source ${key} for ${JSON.stringify(source)}`,
    );
  }
  for (const source of [7, null, true, {}, ["linkedin"]]) {
    assert.deepEqual(
      validation.parseSubmission(body({ source }), campaign),
      { ok: false, error: "invalid_request", field: "source" },
      `source ${JSON.stringify(source)}`,
    );
  }

  // At the API: the same answer and the same Mailchimp calls as without it.
  const without = apiWith();
  const withSource = apiWith();
  const a = await without.post(SEAT);
  const b = await withSource.post({ ...SEAT, source: "linkedin" });
  assert.deepEqual([a.status, b.status], [200, 200]);
  assert.equal(await b.text(), await a.text());
  const sent = (api) =>
    api.mailchimp.calls.map(({ method, path, query, body: payload }) => ({
      method,
      path,
      query,
      body: payload,
    }));
  assert.ok(sent(without).length > 0);
  assert.deepEqual(sent(withSource), sent(without));
  assert.ok(
    !JSON.stringify(withSource.mailchimp.calls).includes("linkedin"),
    "the source reaches no provider",
  );
  const calls = withSource.mailchimp.calls.length;
  const refused = await withSource.post(
    { ...SEAT, source: 7 },
    { headers: { "x-real-ip": "198.51.100.90" } },
  );
  assert.equal(refused.status, 400);
  assert.deepEqual(await refused.json(), {
    ok: false,
    code: "invalid_request",
    message: COPY.api.invalid_request,
    field: "source",
  });
  assert.equal(withSource.mailchimp.calls.length, calls, "no Mailchimp call");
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

test("WB-008 Mailchimp's 'portion of the email address is invalid' answers and an error on email_address are a 400 invalid_email on the email field", async () => {
  const { classifyMemberWriteFailure } = loader()(
    "lib/webinar-campaign/audience.ts",
  );
  const answers = [
    {
      title: "Invalid Resource",
      detail:
        "The username portion of the email address is invalid (the portion before the @: ann..x)",
    },
    {
      title: "Invalid Resource",
      detail:
        "The domain portion of the email address is invalid (the portion after the @: example)",
    },
    {
      title: "Invalid Resource",
      detail:
        "The resource submitted could not be validated. For field-specific details, see the 'errors' array.",
      errors: [
        { field: "email_address", message: "This value should not be blank." },
      ],
    },
  ];
  for (const answer of answers) {
    const label = answer.errors
      ? "errors[].field email_address"
      : answer.detail;
    for (const countrySent of [false, true]) {
      assert.equal(
        classifyMemberWriteFailure(400, answer, countrySent),
        "invalid_email",
        `${label} (COUNTRY sent: ${countrySent})`,
      );
    }
    assert.equal(
      classifyMemberWriteFailure(500, answer, false),
      "upstream",
      `${label}: only a 400 judges the address`,
    );
    const api = apiWith({
      mailchimp: fakeMailchimp({
        fail: (m, p) =>
          m === "POST" && p === "/members"
            ? Response.json(answer, { status: 400 })
            : null,
      }),
    });
    const res = await api.post(SEAT);
    assert.equal(res.status, 400, label);
    const data = await res.json();
    assert.deepEqual(
      [data.ok, data.code, data.field, data.message],
      [false, "invalid_email", "email", COPY.api.invalid_email],
      label,
    );
    const text = JSON.stringify(data);
    for (const providerWords of ["portion", "validated", "blank"]) {
      assert.ok(!text.includes(providerWords), `${label}: no provider text`);
    }
    assert.equal(
      api.mailchimp.calls.filter((c) => c.method !== "GET").length,
      1,
      `${label}: one refused create, no retry and no tag (so no journey)`,
    );
  }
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

/** The real seat form, rendered as the server renders it. */
function seatFormHtml(view, props = {}) {
  const { SeatForm } = loader({
    mocks: {
      "@/lib/utils": { cn: (...names) => names.filter(Boolean).join(" ") },
      "next/link": { __esModule: true, default: () => null },
    },
  })("app/conversation/seat-form.tsx");
  const { createElement } = require("react");
  return renderToStaticMarkup(createElement(SeatForm, { view, ...props }));
}

/** The words a reader sees, in order: one entry per element with text. */
function wordsOf(html) {
  return html
    .split(/<[^>]*>/)
    .map((text) => text.replace(/&#x27;/g, "'").trim())
    .filter(Boolean);
}

test("W4 the seat form asks for a first name and an email address, then says one sentence about the newsletter: nothing else", () => {
  assert.equal(
    COPY.seat.newsletter,
    "You’ll also receive our occasional newsletter. Unsubscribe anytime.",
    "the owner's own words",
  );
  for (const key of [
    "purpose",
    "recording",
    "lastName",
    "hintLastName",
    "country",
    "countryNone",
  ]) {
    assert.equal(COPY.seat[key], undefined, key);
  }
  assert.equal(EVENT.page.formHelper, undefined);
  const cfg = config.readCampaignConfig(BASE_ENV, DEF);
  const page = view.buildLandingView(cfg, {
    now: at(START_MS - 1),
    siteUrl: SITE,
    event: EVENT_FX,
  });
  assert.equal(page.kind, "open");
  const html = seatFormHtml(page.seat);
  assert.deepEqual(wordsOf(html), [
    EVENT_FX.page.formHeading,
    COPY.seat.firstName,
    COPY.seat.email,
    COPY.seat.newsletter,
    EVENT_FX.page.submit,
  ]);
  // Two boxes and the hidden bot trap; no list, no checkbox, no link.
  assert.deepEqual(
    [...html.matchAll(/<input\b[^>]*\bname="([^"]+)"/g)].map((m) => m[1]),
    ["first_name", "email", "bf_trap"],
  );
  assert.doesNotMatch(html, /<(?:select|textarea|fieldset|a)\b/);
  // The manager's preview shows the same form, with its note under the button.
  assert.deepEqual(wordsOf(seatFormHtml(page.seat, { previewNote: "Note." })), [
    EVENT_FX.page.formHeading,
    COPY.seat.firstName,
    COPY.seat.email,
    COPY.seat.newsletter,
    EVENT_FX.page.submit,
    "Note.",
  ]);
  // Several sessions: the session choice comes before the sentence.
  const two = view.buildLandingView(
    config.readCampaignConfig(TWO_ENV, TWO_DEF),
    {
      now: at(AM_MS - 1),
      siteUrl: SITE,
      event: { ...EVENT_FX, sessions: TWO_SESSIONS },
    },
  );
  const twoWords = wordsOf(seatFormHtml(two.seat));
  assert.equal(twoWords[3], COPY.seat.session);
  assert.equal(twoWords.at(-2), COPY.seat.newsletter);

  // The copy file mirrors the sentence word for word.
  const mirror = ops.parseCopyFile(
    readFileSync(
      new URL("docs/content/page-copy/webinar-campaign.md", ROOT),
      "utf8",
    ),
  );
  assert.equal(mirror.get("seat.newsletter"), COPY.seat.newsletter);
});

test("W4 the form shows a refusal beside its own field, and anything else in its status line; the first wrong field on the page takes the focus", () => {
  const form = formLoader()("app/conversation/form-parts.tsx");
  const refusal = (code, field) =>
    form.readSignupResponse(400, { ok: false, code, message: "x", field });
  for (const [code, field] of [
    ["invalid_email", "email"],
    ["invalid_name", "first_name"],
    ["invalid_session", "session"],
  ]) {
    assert.deepEqual(refusal(code, field), { kind: "field", field }, field);
  }
  const general = { kind: "failed", message: COPY.errors.invalidRequest };
  for (const [code, field] of [
    // Two fields that only a page opened before W4 has.
    ["invalid_name", "last_name"],
    ["invalid_country", "country"],
    // No field, an unknown one, or a refusal that is not about its value.
    ["invalid_request", null],
    ["invalid_request", "email"],
    ["invalid_email", "constructor"],
  ]) {
    assert.deepEqual(refusal(code, field), general, `${code} ${field}`);
  }
  assert.deepEqual(form.readSignupResponse(400, null), general);

  // The fields are searched in the order they have on the page.
  const order =
    /const FIELD_ORDER: readonly SignupField\[\] = (\[[^\]]*\]);/.exec(
      readFileSync(new URL("app/conversation/seat-form.tsx", SRC), "utf8"),
    );
  assert.ok(order, "seat-form.tsx lists its fields in order");
  const two = view.buildLandingView(
    config.readCampaignConfig(TWO_ENV, TWO_DEF),
    {
      now: at(AM_MS - 1),
      siteUrl: SITE,
      event: { ...EVENT_FX, sessions: TWO_SESSIONS },
    },
  );
  const names = [
    ...seatFormHtml(two.seat).matchAll(/<input\b[^>]*\bname="([^"]+)"/g),
  ].map((match) => match[1]);
  assert.deepEqual([...new Set(names)], [...JSON.parse(order[1]), "bf_trap"]);
});

test("W4 the landing page leaves out every section the webinar has no words for; points without a heading get the standard one", () => {
  const cfg = config.readCampaignConfig(BASE_ENV, DEF);
  const landing = (page) => {
    const built = view.buildLandingView(cfg, {
      now: at(START_MS - 1),
      siteUrl: SITE,
      event: eventFixture({ page: { ...EVENT.page, ...page } }),
    });
    assert.equal(built.kind, "open");
    return built;
  };
  const body = (built) => {
    const passThrough = ({ children }) => children ?? null;
    const { LandingBody } = loader({
      mocks: {
        "@/lib/utils": { cn: (...names) => names.filter(Boolean).join(" ") },
        "next/link": { __esModule: true, default: () => null },
        "@/components/motion/primitives": {
          FadeIn: passThrough,
          SlideUp: passThrough,
        },
      },
    })("app/conversation/landing-body.tsx");
    const { createElement } = require("react");
    return renderToStaticMarkup(createElement(LandingBody, { view: built }));
  };

  // Every word there: every section is there.
  const full = landing({});
  assert.deepEqual(full.get, {
    heading: EVENT.page.getHeading,
    items: EVENT.page.get,
  });
  assert.deepEqual(full.cover, {
    heading: EVENT.page.coverHeading,
    items: EVENT.page.cover,
  });
  assert.deepEqual(full.closing, {
    heading: EVENT.page.closingHeading,
    body: EVENT.page.closingBody,
  });
  const fullHtml = body(full);
  assert.equal(fullHtml.match(/<section\b/g).length, 4, "with the form's own");
  for (const words of [
    EVENT.page.eyebrow,
    EVENT.page.subheadline,
    EVENT.page.hostLine,
    ...EVENT.page.get,
    ...EVENT.page.cover,
    EVENT.page.closingHeading,
  ]) {
    assert.ok(wordsOf(fullHtml).includes(words), words);
  }

  // Only the four needed words: the headline, the facts and the form.
  const least = landing({
    eyebrow: "",
    subheadline: "",
    hostLine: "",
    getHeading: "",
    get: [],
    coverHeading: "",
    cover: [],
    closingHeading: "",
    closingBody: "",
  });
  assert.deepEqual([least.get, least.cover, least.closing], [null, null, null]);
  const leastHtml = body(least);
  assert.equal(
    leastHtml.match(/<section\b/g).length,
    2,
    "the first and the form",
  );
  assert.deepEqual(wordsOf(leastHtml), [
    EVENT.page.headline,
    "Wednesday 27 January 2027 · 19:00 SAST",
    least.hero.facts,
    COPY.landing.jumpToForm,
    EVENT.page.formHeading,
    COPY.seat.firstName,
    COPY.seat.email,
    COPY.seat.newsletter,
    EVENT.page.submit,
  ]);
  const nothingEmpty = (html, name) =>
    assert.deepEqual(
      [...html.matchAll(/<(p|h1|h2|ul|ol|li|span)\b[^>]*><\/\1>/g)].map(
        (match) => match[0],
      ),
      ['<p aria-live="polite" class="sr-only"></p>'],
      `${name}: nothing empty but the form's status line`,
    );
  nothingEmpty(fullHtml, "every word");
  nothingEmpty(leastHtml, "only the needed words");

  // A heading with no points under it is never shown.
  const headings = landing({ get: [], cover: [] });
  assert.deepEqual([headings.get, headings.cover], [null, null]);
  assert.ok(!wordsOf(body(headings)).includes(EVENT.page.getHeading));
  // Points without their own heading get the standard one.
  const points = landing({ getHeading: "", coverHeading: "" });
  assert.equal(points.get.heading, COPY.landing.getHeading);
  assert.equal(points.cover.heading, COPY.landing.coverHeading);
  // One closing word is enough for the closing call, and it is all it shows.
  for (const words of [
    { closingHeading: "", closingBody: "See you there." },
    { closingHeading: "See you there.", closingBody: "" },
  ]) {
    const closing = landing(words);
    assert.deepEqual(closing.closing, {
      heading: words.closingHeading,
      body: words.closingBody,
    });
    const html = body(closing);
    assert.deepEqual(wordsOf(html).slice(-2), [
      "See you there.",
      EVENT.page.submit,
    ]);
    nothingEmpty(html, JSON.stringify(words));
  }
  // Each optional line left out on its own leaves nothing empty either.
  for (const key of ["eyebrow", "subheadline", "hostLine"]) {
    const html = body(landing({ [key]: "" }));
    assert.ok(!wordsOf(html).includes(EVENT.page[key]), key);
    nothingEmpty(html, key);
  }

  // No subheadline: the page's description is the site's own.
  const meta = (subheadline) =>
    view.landingMetadata(
      cfg,
      eventFixture({ page: { ...EVENT.page, subheadline } }),
    );
  assert.equal(meta("A line.").description, "A line.");
  assert.ok(!("description" in meta("")));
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

test("WB-007 placeholder offer words hide the offer block entirely, even with the offer setting set; real words show it", () => {
  for (const words of [
    PENDING_OFFER.heading,
    PENDING_OFFER.body,
    "  [Offer button]",
    "Offer words pending approval",
  ]) {
    assert.equal(isPendingWords(words), true, words);
  }
  for (const words of [
    FIXTURE_OFFER.heading,
    FIXTURE_OFFER.body,
    FIXTURE_OFFER.cta,
  ]) {
    assert.equal(isPendingWords(words), false, words);
  }
  assert.equal(DEF.offerWordsReady, true);
  for (const key of ["heading", "body", "cta"]) {
    const one = campaignFor(
      eventFixture({
        offer: { ...FIXTURE_OFFER, [key]: `[Offer ${key} — pending approval]` },
      }),
    );
    assert.equal(one.offerWordsReady, false, `a pending ${key} alone`);
  }

  const pendingEvent = eventFixture({ offer: PENDING_OFFER });
  const pendingDef = campaignFor(pendingEvent);
  assert.equal(pendingDef.offerWordsReady, false);
  const ends = "2027-02-03T23:59:00+02:00";
  const deadline = Date.parse(ends);
  const env = {
    ...BASE_ENV,
    BF_WEBINAR_REPLAY_URL: "https://youtu.be/abc",
    BF_WEBINAR_OFFER_ENDS_AT: ends,
    BF_WEBINAR_OFFER_CODE: "BOUNCE20",
  };
  // The settings stay valid: only the page keeps the offer out of sight.
  assert.notEqual(ready(env, pendingDef).offer, null);
  const page = (definition, event, ms, settings = env) =>
    view.buildReplayView(config.readCampaignConfig(settings, definition), {
      now: at(ms),
      event,
    });
  for (const ms of [
    START_MS + 86_400_000,
    deadline - 1,
    deadline,
    deadline + 86_400_000,
  ]) {
    for (const settings of [env, { ...env, BF_WEBINAR_REPLAY_URL: "" }]) {
      const hidden = page(pendingDef, pendingEvent, ms, settings);
      const when = `${new Date(ms).toISOString()}, replay ${settings.BF_WEBINAR_REPLAY_URL ? "ready" : "pending"}`;
      assert.equal(hidden.kind, "replay", when);
      assert.equal(
        hidden.offer,
        null,
        `no offer block, open or ended: ${when}`,
      );
      const json = JSON.stringify(hidden);
      for (const word of ["pending approval", "BOUNCE20", "/premium"]) {
        assert.ok(!json.includes(word), `${when}: ${word}`);
      }
    }
  }
  assert.equal(
    page(pendingDef, pendingEvent, deadline - 1).replayUrl,
    "https://youtu.be/abc",
    "the replay itself still shows",
  );

  const open = page(DEF, EVENT_FX, deadline - 1);
  assert.deepEqual(
    [
      open.offer.state,
      open.offer.heading,
      open.offer.body,
      open.offer.cta,
      open.offer.code,
      open.offer.href,
    ],
    [
      "open",
      FIXTURE_OFFER.heading,
      FIXTURE_OFFER.body,
      FIXTURE_OFFER.cta,
      "BOUNCE20",
      FIXTURE_OFFER.href,
    ],
  );
  assert.deepEqual(page(DEF, EVENT_FX, deadline).offer, { state: "ended" });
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
  for (const [key, value] of Object.entries(EVENT.page)) {
    // W4: an optional word the webinar leaves empty is not listed.
    if (value.length > 0 || ops.REQUIRED_PAGE_WORDS.includes(key))
      expected.set(`page.${key}`, value);
  }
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

test("WB-012 the live campaign never reuses the October registration or owns the recorded library", () => {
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
      !/from ["']@\/lib\/(?:webinar|recorded-webinars)["']/.test(text),
      `${file} stays independent of the October module and recorded library`,
    );
  }
  const next = readFileSync(new URL("next.config.ts", ROOT), "utf8");
  assert.doesNotMatch(
    next,
    /source: "\/webinar", destination: "\/", permanent: false/,
  );
});

// ── operations script: fixtures ────────────────────────────────────────────

const OPS_MODS = ops.loadCampaignModules();
const NAMES = OPS_MODS.timing.EMAIL_NAMES;
const TMP = mkdtempSync(join(tmpdir(), "bf-webinar-unit-"));
after(() => rmSync(TMP, { recursive: true, force: true }));

/** Made-up settings for the script's fake (never a real account). */
const OPS_SETTINGS = Object.freeze({
  apiKey: "unitkey0123456789abcdef0123456789-us7",
  audienceId: "unitaud77",
  server: "us7",
});
const OPS_ENV = {
  ...BASE_ENV,
  MAILCHIMP_API_KEY: OPS_SETTINGS.apiKey,
  MAILCHIMP_AUDIENCE_ID: OPS_SETTINGS.audienceId,
};
const OFFER_ENDS = "2027-02-03T23:59:00+02:00";
const OFFER_CODE = "UNITCODE77";
const REPLAY = "https://www.youtube.com/watch?v=unitReplay9";
const OFFER_ENV = {
  ...OPS_ENV,
  BF_WEBINAR_OFFER_ENDS_AT: OFFER_ENDS,
  BF_WEBINAR_OFFER_CODE: OFFER_CODE,
};
/** The approved fixture event, with real offer words (FIXTURE_OFFER). */
const OPS_EVENT = eventFixture();
const OPS_DEF = OPS_MODS.campaign.campaignFor(OPS_EVENT);
const SEAT_TAG = OPS_DEF.sessions[0].seatTag;
const OPS_NOW = Date.parse("2027-01-01T00:00:00Z");

const noNetwork = () => {
  throw new Error("Unexpected network request");
};

/**
 * Runs one command of the operations script through its exported entry
 * point. `event: null` means the committed event (EVENT); `emails` and
 * `templates` are local folders for the emails mode.
 */
async function cli(
  argv,
  {
    env = OPS_ENV,
    fetch = noNetwork,
    event = OPS_EVENT,
    now = OPS_NOW,
    runStore = ops.memoryRunStore(),
    modules = OPS_MODS,
    emails = join(TMP, "emails"),
    templates,
  } = {},
) {
  let stdout = "";
  let stderr = "";
  const code = await ops.runCli(argv, {
    env,
    fetch,
    now: () => at(now),
    runStore,
    modules,
    paths: { emails, ...(templates ? { templates } : {}) },
    ...(event ? { event } : {}),
    stdout: (chunk) => {
      stdout += chunk;
    },
    stderr: (chunk) => {
      stderr += chunk;
    },
  });
  return { code, stdout, stderr, text: stdout + stderr };
}

/** The finding lines of one level ("PROBLEM", "WARNING", …). */
const lines = (run, level) =>
  run.stdout.split("\n").filter((line) => line.startsWith(`  ${level}  `));

/** The script's own fake, holding BF's standing tags and unrelated objects. */
function opsFake() {
  const fake = ops.createFakeMailchimp({ settings: OPS_SETTINGS });
  for (const name of ["webinar", "premium", "newsletter", ...RETIRED_TAGS]) {
    fake.seedTag(name);
  }
  fake.seedSegment({
    name: "Monthly letter readers",
    match: "all",
    conditions: [{ op: "static_is", tag: "newsletter" }],
  });
  fake.seedCampaign({
    settings: { title: "Monthly letter" },
    html: "<p>Unrelated</p>",
  });
  return fake;
}

/** A command's result plus the writes it made to the fake. */
async function counted(fake, run) {
  const before = fake.state.writes;
  const result = await run();
  return { ...result, writes: fake.state.writes - before };
}

async function setUp(fake, env = OPS_ENV, modes = ["setup", "drafts"]) {
  for (const mode of modes) {
    const run = await cli([mode, "--confirm"], { env, fetch: fake.fetch });
    assert.equal(run.code, 0, run.text);
  }
}

const draftsTitled = (fake, emailId, sessionId = null, definition = OPS_DEF) =>
  fake.campaignsTitled(
    ops.draftTitle(definition.id, emailId, sessionId, NAMES),
  );

const segmentsNamed = (fake, name) =>
  fake.state.segments.filter((segment) => segment.name === name);

const tagIdOf = (fake, name) =>
  fake.state.segments.find(
    (segment) => segment.type === "static" && segment.name === name,
  ).id;

/** A saved segment's rule as [match, sorted "op tag-id" strings]. */
function ruleOf(fake, name) {
  const [segment] = segmentsNamed(fake, name);
  assert.ok(segment, `segment "${name}"`);
  assert.ok(
    segment.conditions.every(
      (c) =>
        c.condition_type === "StaticSegment" && c.field === "static_segment",
    ),
  );
  return [
    segment.match,
    segment.conditions.map((c) => `${c.op} ${c.value}`).sort(),
  ];
}

// ── operations script: setup and drafts ────────────────────────────────────

test("ops: setup, drafts, self-test --live and cleanup without --confirm write nothing", async () => {
  const fake = opsFake();
  const setup = await counted(fake, () =>
    cli(["setup"], { fetch: fake.fetch }),
  );
  assert.equal(setup.code, 0, setup.text);
  assert.equal(setup.writes, 0);
  assert.match(
    setup.stdout,
    /would create 2 tag\(s\) and 2 segment\(s\); writes: 0/,
  );
  await setUp(fake, OPS_ENV, ["setup"]);
  const drafts = await counted(fake, () =>
    cli(["drafts"], { fetch: fake.fetch }),
  );
  assert.equal(drafts.code, 0, drafts.text);
  assert.equal(drafts.writes, 0);
  assert.match(
    drafts.stdout,
    /would create 4 empty, unscheduled draft\(s\); writes: 0/,
  );
  const live = await counted(fake, () =>
    cli(["self-test", "--live"], { fetch: fake.fetch }),
  );
  assert.equal(live.code, 0, live.text);
  assert.equal(live.writes, 0);

  const runStore = ops.memoryRunStore();
  const tester = "owner+bf-e2e-dry@example.com";
  const signUp = await cli(
    ["self-test", "--live", "--confirm", "--address", tester],
    { fetch: fake.fetch, runStore },
  );
  assert.equal(signUp.code, 0, signUp.text);
  const cleanup = await counted(fake, () =>
    cli(["cleanup"], { fetch: fake.fetch, runStore }),
  );
  assert.equal(cleanup.code, 0, cleanup.text);
  assert.equal(cleanup.writes, 0);
  assert.match(cleanup.stdout, /1 would be archived/);
  assert.equal(fake.member(tester).status, "subscribed");
});

test("ops: setup creates exactly the missing tags and segments with the right rules; a rerun writes nothing", async () => {
  const fake = opsFake();
  fake.seedTag(SEAT_TAG); // already there: reused, never created twice
  const existing = fake.state.segments.length;
  const untouched = JSON.stringify(fake.state.segments);
  const first = await counted(fake, () =>
    cli(["setup", "--confirm"], { fetch: fake.fetch }),
  );
  assert.equal(first.code, 0, first.text);
  assert.equal(first.writes, 3);
  assert.deepEqual(
    fake.state.segments.slice(existing).map((s) => [s.type, s.name]),
    [
      ["static", OPS_DEF.noOfferTag],
      ["saved", `${OPS_DEF.id}: registered`],
      ["saved", `${OPS_DEF.id}: registered non-buyers`],
    ],
  );
  assert.equal(
    JSON.stringify(fake.state.segments.slice(0, existing)),
    untouched,
    "nothing that existed was changed",
  );
  const seat = tagIdOf(fake, SEAT_TAG);
  assert.deepEqual(ruleOf(fake, `${OPS_DEF.id}: registered`), [
    "any",
    [`static_is ${seat}`],
  ]);
  assert.deepEqual(ruleOf(fake, `${OPS_DEF.id}: registered non-buyers`), [
    "all",
    [
      `static_is ${seat}`,
      `static_not ${tagIdOf(fake, "premium")}`,
      `static_not ${tagIdOf(fake, OPS_DEF.noOfferTag)}`,
    ].sort(),
  ]);
  const again = await counted(fake, () =>
    cli(["setup", "--confirm"], { fetch: fake.fetch }),
  );
  assert.equal(again.code, 0, again.text);
  assert.equal(again.writes, 0);
  assert.match(again.stdout, /everything is already in place; writes: 0/);
  assert.deepEqual(fake.state.unexpected, []);
});

test("ops: two sessions get a seat tag each, one non-buyer segment per session and per-session reminder drafts", async () => {
  const event = eventFixture({
    offer: OPS_EVENT.offer,
    sessions: [
      { id: "am", time: "1000" },
      { id: "pm", time: "1900" },
    ],
  });
  const def = OPS_MODS.campaign.campaignFor(event);
  const env = {
    ...OFFER_ENV,
    BF_WEBINAR_STARTS_AT: "2027-01-27T10:00:00+02:00",
    BF_WEBINAR_STARTS_AT_PM: START,
    BF_WEBINAR_ZOOM_URL_PM: "https://us06web.zoom.us/j/999",
  };
  const fake = opsFake();
  const setup = await counted(fake, () =>
    cli(["setup", "--confirm"], { env, event, fetch: fake.fetch }),
  );
  assert.equal(setup.code, 0, setup.text);
  assert.equal(
    setup.writes,
    8,
    "2 seat tags, the no-offer tag, 5 segments: registered, registered (am), registered (pm) and 2 non-buyer segments",
  );
  const [am, pm] = def.sessions.map((s) => tagIdOf(fake, s.seatTag));
  const premium = tagIdOf(fake, "premium");
  const noOffer = tagIdOf(fake, def.noOfferTag);
  assert.deepEqual(ruleOf(fake, `${def.id}: registered`), [
    "any",
    [`static_is ${am}`, `static_is ${pm}`].sort(),
  ]);
  // Each session's own 02–04 go to a saved segment holding only its seat
  // tag: a draft is addressed to a saved segment, never to a tag.
  for (const [sessionId, tagId] of [
    ["am", am],
    ["pm", pm],
  ]) {
    assert.deepEqual(
      ruleOf(fake, `${def.id}: registered (${sessionId})`),
      ["all", [`static_is ${tagId}`]],
      sessionId,
    );
  }
  assert.deepEqual(ruleOf(fake, `${def.id}: registered non-buyers (am)`), [
    "all",
    [
      `static_is ${am}`,
      `static_not ${premium}`,
      `static_not ${noOffer}`,
    ].sort(),
  ]);
  assert.deepEqual(
    ruleOf(fake, `${def.id}: registered non-buyers (pm)`),
    [
      "all",
      [
        `static_is ${pm}`,
        `static_not ${am}`,
        `static_not ${premium}`,
        `static_not ${noOffer}`,
      ].sort(),
    ],
    "each registered non-buyer is in exactly one segment",
  );
  const drafts = await counted(fake, () =>
    cli(["drafts", "--confirm"], { env, event, fetch: fake.fetch }),
  );
  assert.equal(drafts.code, 0, drafts.text);
  assert.equal(drafts.writes, 11, "02–04 twice, 05 once, 06–07 twice");
  const target = (emailId, sessionId) => {
    const found = draftsTitled(fake, emailId, sessionId, def);
    assert.equal(found.length, 1, `${emailId} ${sessionId}`);
    return found[0].segmentId;
  };
  for (const sessionId of ["am", "pm"]) {
    const [own] = segmentsNamed(fake, `${def.id}: registered (${sessionId})`);
    assert.equal(own.type, "saved");
    for (const emailId of ["02", "03", "04"]) {
      assert.equal(
        target(emailId, sessionId),
        own.id,
        `${emailId} (${sessionId})`,
      );
    }
    const partition = segmentsNamed(
      fake,
      `${def.id}: registered non-buyers (${sessionId})`,
    )[0].id;
    for (const emailId of ["06", "07"]) {
      assert.equal(target(emailId, sessionId), partition);
    }
  }
  assert.equal(
    target("05", null),
    segmentsNamed(fake, `${def.id}: registered`)[0].id,
  );
  const tags = new Set(
    fake.state.segments
      .filter((segment) => segment.type === "static")
      .map((segment) => segment.id),
  );
  assert.ok(
    fake.state.campaigns
      .filter((c) => c.settings.title.startsWith(`${def.id} · `))
      .every((c) => !tags.has(c.segmentId)),
    "no draft is addressed to a tag",
  );

  // plan and check name each session's own segment; a reminder still
  // addressed to the seat tag (the old way) is flagged.
  const plan = await cli(["plan"], { env, event });
  for (const sessionId of ["am", "pm"]) {
    assert.ok(
      plan.stdout.includes(`to segment "${def.id}: registered (${sessionId})"`),
      plan.text,
    );
  }
  const check = await cli(["check"], { env, event, fetch: fake.fetch });
  assert.match(
    check.stdout,
    /^ {2}ok {7}02 \(pm\) See you tomorrow: campaign fake\d+, to segment "webinar-2027-01-27: registered \(pm\)"$/m,
  );
  draftsTitled(fake, "02", "am", def)[0].segmentId = am;
  const old = await cli(["check"], { env, event, fetch: fake.fetch });
  assert.ok(
    lines(old, "PROBLEM").includes(
      `  PROBLEM  02 (am) ${NAMES["02"]}: is not addressed to its segment`,
    ),
    old.text,
  );
});

test("ops: a duplicate name, a differing rule, a wrong kind or a missing standing tag stops setup and drafts before any write", async () => {
  const registered = `${OPS_DEF.id}: registered`;
  const cases = [
    [
      "a seat tag that exists twice",
      (fake) => {
        fake.seedTag(SEAT_TAG);
        fake.seedTag(SEAT_TAG);
      },
      `${SEAT_TAG} exists 2 times`,
    ],
    [
      "a segment with a different rule",
      (fake) =>
        fake.seedSegment({
          name: registered,
          match: "all",
          conditions: [{ op: "static_is", tag: "premium" }],
        }),
      `"${registered}" exists with a different rule`,
    ],
    [
      "a saved segment named like the seat tag",
      (fake) =>
        fake.seedSegment({
          name: SEAT_TAG,
          match: "any",
          conditions: [{ op: "static_is", tag: "webinar" }],
        }),
      `${SEAT_TAG} exists but is not a tag`,
    ],
    [
      "a tag differing only in letter case",
      (fake) => fake.seedTag(SEAT_TAG.toUpperCase()),
      "only in letter case",
    ],
  ];
  for (const [label, seed, message] of cases) {
    const fake = opsFake();
    seed(fake);
    const existing = fake.state.segments.length;
    const run = await counted(fake, () =>
      cli(["setup", "--confirm"], { fetch: fake.fetch }),
    );
    assert.equal(run.code, 1, label);
    assert.equal(run.writes, 0, label);
    assert.equal(fake.state.segments.length, existing, label);
    assert.ok(
      lines(run, "PROBLEM").some((line) => line.includes(message)),
      `${label}: ${run.text}`,
    );
  }

  const bare = ops.createFakeMailchimp({ settings: OPS_SETTINGS });
  bare.seedTag("webinar");
  const missing = await counted(bare, () =>
    cli(["setup", "--confirm"], { fetch: bare.fetch }),
  );
  assert.equal(missing.code, 1);
  assert.equal(missing.writes, 0);
  assert.match(missing.stdout, /premium is missing; setup never creates it/);

  const early = opsFake();
  const beforeSetup = await counted(early, () =>
    cli(["drafts", "--confirm"], { fetch: early.fetch }),
  );
  assert.equal(beforeSetup.code, 1);
  assert.equal(beforeSetup.writes, 0);
  assert.match(beforeSetup.stdout, /run setup --confirm first/);

  const title = ops.draftTitle(OPS_DEF.id, "02", null, NAMES);
  const twice = opsFake();
  await setUp(twice, OPS_ENV, ["setup"]);
  twice.seedCampaign({ settings: { title } });
  twice.seedCampaign({ settings: { title } });
  const duplicate = await counted(twice, () =>
    cli(["drafts", "--confirm"], { fetch: twice.fetch }),
  );
  assert.equal(duplicate.code, 1);
  assert.equal(duplicate.writes, 0);
  assert.ok(duplicate.stdout.includes(`"${title}" exists 2 times`));

  const elsewhere = opsFake();
  await setUp(elsewhere, OPS_ENV, ["setup"]);
  elsewhere.seedCampaign({
    settings: { title },
    segmentId: tagIdOf(elsewhere, "newsletter"),
  });
  const wrong = await counted(elsewhere, () =>
    cli(["drafts", "--confirm"], { fetch: elsewhere.fetch }),
  );
  assert.equal(wrong.code, 1);
  assert.equal(wrong.writes, 0);
  assert.match(wrong.stdout, /exists but is not addressed to its segment/);
});

test("ops: no write is made while the event is pending approval", async () => {
  const pending = { ...OPS_EVENT, approved: false };
  const fake = opsFake();
  for (const mode of ["setup", "drafts"]) {
    const dry = await counted(fake, () =>
      cli([mode], { event: pending, fetch: fake.fetch }),
    );
    assert.match(dry.stdout, /pending approval/, mode);
    assert.equal(dry.writes, 0, mode);
    const refused = await counted(fake, () =>
      cli([mode, "--confirm"], { event: pending, fetch: fake.fetch }),
    );
    assert.equal(refused.code, 1, mode);
    assert.equal(refused.writes, 0, mode);
  }
  const live = await counted(fake, () =>
    cli(["self-test", "--live", "--confirm", "--address", "a+bf-e2e-x@b.co"], {
      event: pending,
      fetch: fake.fetch,
    }),
  );
  assert.equal(live.code, 1);
  assert.equal(live.writes, 0);
});

test("ops: drafts are made only for the planned emails, empty and unscheduled; a rerun makes none and keeps the bodies", async () => {
  const registered = `${OPS_DEF.id}: registered`;
  const nonBuyers = `${OPS_DEF.id}: registered non-buyers`;
  for (const [env, planned] of [
    [OPS_ENV, ["02", "03", "04", "05"]],
    [OFFER_ENV, ["02", "03", "04", "05", "06", "07"]],
  ]) {
    const fake = opsFake();
    await setUp(fake, env, ["setup"]);
    // Without an offer an old 06 draft is left alone, never scheduled.
    const unused =
      env === OPS_ENV
        ? fake.seedCampaign({
            settings: { title: ops.draftTitle(OPS_DEF.id, "06", null, NAMES) },
          })
        : null;
    const existing = fake.state.campaigns.length;
    const run = await counted(fake, () =>
      cli(["drafts", "--confirm"], { env, fetch: fake.fetch }),
    );
    assert.equal(run.code, 0, run.text);
    assert.equal(run.writes, planned.length);
    const created = fake.state.campaigns.slice(existing);
    assert.deepEqual(
      created.map((c) => c.settings.title),
      planned.map((id) => ops.draftTitle(OPS_DEF.id, id, null, NAMES)),
    );
    created.forEach((campaign, index) => {
      const offerEmail = ["06", "07"].includes(planned[index]);
      assert.equal(
        campaign.segmentId,
        segmentsNamed(fake, offerEmail ? nonBuyers : registered)[0].id,
      );
      assert.equal(campaign.type, "regular");
      assert.equal(campaign.listId, OPS_SETTINGS.audienceId);
      assert.equal(campaign.status, "save", "never scheduled");
      assert.equal(campaign.sendTime, "");
      assert.equal(campaign.html, "", "empty: the owner pastes the body");
      assert.match(campaign.settings.subject_line, /^\[PENDING/);
      assert.equal(campaign.settings.reply_to, undefined, "no reply-to yet");
    });
    if (unused) {
      assert.equal(draftsTitled(fake, "06").length, 1);
      assert.equal(
        draftsTitled(fake, "07").length,
        0,
        "no 07 without an offer",
      );
      assert.equal(unused.status, "save");
      assert.match(run.stdout, /not planned without an offer; left untouched/);
    }
    fake.setContent(created[0].id, "<p>The owner’s words</p>");
    const again = await counted(fake, () =>
      cli(["drafts", "--confirm"], { env, fetch: fake.fetch }),
    );
    assert.equal(again.code, 0, again.text);
    assert.equal(again.writes, 0);
    assert.equal(created[0].html, "<p>The owner’s words</p>");
    assert.ok(
      fake.state.calls.every((call) => !call.path.includes("/actions")),
    );
    assert.deepEqual(fake.state.unexpected, []);
  }
});

// ── operations script: the guard ───────────────────────────────────────────

test("ops: the guard refuses every send-like action and every request off its allow-list before anything is sent", async () => {
  const fake = opsFake();
  const tester = ops.subscriberHash("owner+bf-e2e-guard@example.com");
  const stranger = ops.subscriberHash("real.person@example.com");
  const guarded = ops.createGuardedFetch({
    fetch: fake.fetch,
    settings: OPS_SETTINGS,
    routes: [...new Set(Object.values(ops.PROFILES).flat())],
    memberHashes: [tester],
    memberTags: [SEAT_TAG, "webinar"],
  });
  const API = `https://${OPS_SETTINGS.server}.api.mailchimp.com/3.0`;
  const AUD = OPS_SETTINGS.audienceId;
  const attempts = [
    ...ops.FORBIDDEN_ACTIONS.map((action) => [
      "POST",
      `${API}/campaigns/abc123/actions/${action}`,
      {},
    ]),
    ["POST", `${API}/campaigns/abc123/actions/SEND`, {}],
    ["POST", `${API}/campaigns/abc123/actions/create-resend`, {}],
    ["POST", `${API}/campaigns/abc123/actions`, {}],
    ["POST", `${API}/lists/${AUD}/members/${tester}/actions/delete-permanent`],
    ["PATCH", `${API}/campaigns/abc123`, {}],
    ["DELETE", `${API}/campaigns/abc123`],
    ["PUT", `${API}/campaigns/abc123/content`, { html: "<p>x</p>" }],
    ["GET", `${API}/lists`],
    ["GET", `${API}/campaigns`],
    ["GET", `${API}/campaigns?list_id=someoneelse`],
    ["GET", `${API}/lists/someoneelse/segments`],
    ["GET", `${API}/customer-journeys/journeys`],
    ["DELETE", `${API}/lists/${AUD}/segments/101`],
    ["PATCH", `${API}/lists/${AUD}/members/${tester}`, {}],
    ["DELETE", `${API}/lists/${AUD}/members/${stranger}`],
    [
      "POST",
      `${API}/lists/${AUD}/members/${tester}/tags`,
      { tags: [{ name: "webinar", status: "inactive" }] },
    ],
    [
      "POST",
      `${API}/lists/${AUD}/members/${tester}/tags`,
      { tags: [{ name: "premium", status: "active" }] },
    ],
    [
      "POST",
      `${API}/lists/${AUD}/segments`,
      { name: "x", static_segment: ["someone@example.com"] },
    ],
    [
      "POST",
      `${API}/campaigns`,
      {
        type: "regular",
        recipients: { list_id: AUD, segment_opts: { saved_segment_id: 101 } },
        settings: { title: "x" },
        send_time: "2027-01-26T17:00:00Z",
      },
    ],
    ["GET", `https://evil.example/3.0/lists/${AUD}/segments`],
    ["GET", `http://${OPS_SETTINGS.server}.api.mailchimp.com/3.0/`],
    ["GET", "https://us1.api.mailchimp.com/3.0/"],
    ["GET", `${API}/campaigns/%61bc123/content`],
    ["GET", `${API}/lists/${AUD}/../../campaigns`],
  ];
  for (const [method, url, body] of attempts) {
    await assert.rejects(
      guarded(url, {
        method,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
      ops.RefusedRequestError,
      `${method} ${url}`,
    );
  }
  // Each mode gets only its own routes: a read-only run creates nothing.
  const readOnly = ops.createGuardedFetch({
    fetch: fake.fetch,
    settings: OPS_SETTINGS,
    routes: ops.PROFILES.read,
  });
  await assert.rejects(
    readOnly(`${API}/lists/${AUD}/segments`, {
      method: "POST",
      body: JSON.stringify({ name: "x", static_segment: [] }),
    }),
    ops.RefusedRequestError,
  );
  const client = ops.createMailchimpClient({
    settings: OPS_SETTINGS,
    fetch: guarded,
  });
  await assert.rejects(
    client.post("/campaigns/abc123/actions/schedule", {
      schedule_time: "2027-01-26T17:00:00Z",
    }),
    ops.RefusedRequestError,
  );
  assert.equal(fake.state.calls.length, 0, "nothing reached Mailchimp");
  await client.get(`/lists/${AUD}/segments`, { count: 10, offset: 0 });
  assert.equal(fake.state.calls.length, 1, "an allowed read does go out");
  assert.deepEqual(fake.state.unexpected, []);
});

test("ops: a segment that would need more than Mailchimp's 10 conditions stops setup and drafts before any write, and the guard refuses one", async () => {
  assert.equal(ops.MAX_SEGMENT_CONDITIONS, 10);
  const sessions = (count) =>
    Array.from({ length: count }, (_, index) => ({
      id: `s${index + 1}`,
      time: `${10 + index}00`,
    }));
  const layout = (count) =>
    ops.campaignLayout(
      OPS_MODS.campaign.campaignFor(
        eventFixture({ sessions: sessions(count) }),
      ),
      { names: NAMES },
    );
  const eight = layout(8);
  assert.deepEqual(eight.problems, []);
  assert.equal(
    Math.max(...eight.segments.map((segment) => segment.conditions.length)),
    10,
    "eight sessions fill a segment exactly",
  );
  assert.deepEqual(layout(9).problems, [
    `"webinar-2027-01-27: registered non-buyers (s9)" would need 11 conditions, but a Mailchimp segment holds at most 10: the event has too many sessions for the tool's segments`,
  ]);

  const event = eventFixture({ sessions: sessions(9) });
  const fake = opsFake();
  const before = JSON.stringify(fake.state.segments);
  for (const mode of ["setup", "drafts"]) {
    for (const flags of [[], ["--confirm"]]) {
      const label = [mode, ...flags].join(" ");
      const run = await counted(fake, () =>
        cli([mode, ...flags], { event, fetch: fake.fetch }),
      );
      assert.equal(run.code, 1, `${label}: ${run.text}`);
      assert.equal(run.writes, 0, label);
      assert.ok(
        lines(run, "PROBLEM").some((line) =>
          line.includes("would need 11 conditions"),
        ),
        `${label}: ${run.text}`,
      );
    }
  }
  assert.equal(JSON.stringify(fake.state.segments), before, "nothing created");
  assert.deepEqual(fake.state.unexpected, []);

  // The guard refuses such a segment even if a request for one were made.
  const create = (count) =>
    ops.authoriseRequest(
      `https://${OPS_SETTINGS.server}.api.mailchimp.com/3.0/lists/${OPS_SETTINGS.audienceId}/segments`,
      {
        method: "POST",
        body: JSON.stringify({
          name: "Too many conditions",
          options: {
            match: "all",
            conditions: Array.from({ length: count }, () => ({
              condition_type: "StaticSegment",
              field: "static_segment",
              op: "static_is",
              value: 101,
            })),
          },
        }),
      },
      { settings: OPS_SETTINGS, routes: ops.PROFILES.setup },
    );
  assert.equal(create(10), "segment-create");
  assert.throws(() => create(11), ops.RefusedRequestError);
});

test("ops: setup and drafts stop before any write when event.ts holds a session time that is not HHMM", async () => {
  const event = eventFixture({ sessions: [{ id: "main", time: "7pm" }] });
  const fake = opsFake();
  for (const mode of ["setup", "drafts"]) {
    const run = await counted(fake, () =>
      cli([mode, "--confirm"], { event, fetch: fake.fetch }),
    );
    assert.equal(run.code, 1, `${mode}: ${run.text}`);
    assert.equal(run.writes, 0, mode);
    assert.ok(
      lines(run, "PROBLEM").includes(
        "  PROBLEM  campaign definition: session times must be HHMM (0000–2359)",
      ),
      `${mode}: ${run.text}`,
    );
  }
});

// ── operations script: check and launch-check ──────────────────────────────

test("ops: check is read-only and flags a [PENDING placeholder, a zoom.us link, a vercel.app link and a wrong join link", async () => {
  const fake = opsFake();
  await setUp(fake);
  const seeded = {
    zoom: "https://us06web.zoom.us/j/5550001111",
    preview: "https://bouncing-forward-git-w1-unit.vercel.app/conversation",
    join: `${SITE}/conversation/join?session=wrong`,
    replay: "https://www.youtube.com/watch?v=unitSeeded",
  };
  fake.setContent(
    draftsTitled(fake, "03")[0].id,
    [
      "<p>Hi *|FNAME|*,</p>",
      "<p>[PENDING closing paragraph]</p>",
      `<p><a href="${seeded.zoom}">Join on Zoom</a></p>`,
      `<p><a href="${seeded.preview}">Preview</a></p>`,
      `<p><a href="${seeded.join}">Join here</a></p>`,
      `<p><a href="${seeded.replay}">Watch it</a></p>`,
    ].join(""),
  );
  const run = await counted(fake, () => cli(["check"], { fetch: fake.fetch }));
  assert.equal(run.code, 0, "check exits 0 whenever it ran");
  assert.equal(run.writes, 0, "read-only");
  const flagged = lines(run, "PROBLEM").filter((line) =>
    line.startsWith(`  PROBLEM  03 ${NAMES["03"]}: `),
  );
  for (const message of [
    "the body still holds a [PENDING ...] placeholder",
    "the body carries a meeting (Zoom) address",
    "the body carries a Preview (vercel.app) address",
    "a joining link that is not the stable BF join link",
    "a link to the replay host",
  ]) {
    assert.ok(
      flagged.some((line) => line.includes(message)),
      `${message}: ${run.text}`,
    );
  }
  for (const address of Object.values(seeded)) {
    assert.ok(!run.text.includes(address), "messages name hosts at most");
  }
  assert.match(
    run.stdout,
    /^check: \d+ problem\(s\), \d+ warning\(s\); read-only, nothing was changed$/m,
  );
});

/**
 * A body that passes every check (one session): it links to every
 * destination an email may need (ops.EMAIL_DESTINATIONS).
 */
const FINISHED_BODY = [
  "<p>*|IF:FNAME|*Hello *|FNAME|*,*|ELSE:|*Hello,*|END:IF|*</p>",
  `<p><a href="${SITE}/conversation/join">Join the conversation</a></p>`,
  `<p><a href="${SITE}/conversation/calendar.ics">Add to calendar</a></p>`,
  `<p><a href="${SITE}/conversation/replay">Watch the replay</a></p>`,
  '<p><a href="*|UNSUB|*">Unsubscribe</a></p>',
].join("");

/**
 * setup and drafts on a fresh fake, then every planned draft finished the
 * way the owner finishes it in Mailchimp (index.md): a body, its subject,
 * the sender, an empty preview text field (each email carries its own
 * preview line) and its planned send time (05 only once the replay is set).
 */
async function launchReady(env = OPS_ENV) {
  const fake = opsFake();
  await setUp(fake, env);
  const resolved = OPS_MODS.config.readCampaignConfig(env, OPS_DEF);
  assert.equal(resolved.kind, "ready");
  const plan = OPS_MODS.timing
    .emailPlan(resolved.campaign)
    .filter((email) => email.kind === "campaign");
  const draft = (emailId) => {
    const [campaign] = draftsTitled(fake, emailId);
    assert.ok(campaign, `draft ${emailId}`);
    return campaign;
  };
  const planned = (emailId) =>
    plan.find((email) => email.id === emailId).sendAt.getTime();
  for (const email of plan) {
    const campaign = draft(email.id);
    fake.setContent(campaign.id, FINISHED_BODY);
    fake.setSettings(campaign.id, {
      subject_line: `Subject ${email.id}`,
      preview_text: "",
      from_name: "Bouncing Forward",
      reply_to: "info@bouncing-forward.com",
    });
    if (email.id !== "05" || resolved.campaign.replayUrl) {
      fake.schedule(campaign.id, email.sendAt);
    }
  }
  return {
    fake,
    draft,
    planned,
    reschedule: (emailId, ms) => fake.schedule(draft(emailId).id, at(ms)),
    launch: (flags = [], options = {}) =>
      cli(["launch-check", ...flags], { env, fetch: fake.fetch, ...options }),
  };
}

test("ops: launch-check passes a finished campaign and fails on any problem", async () => {
  const ready = await launchReady();
  const pass = await counted(ready.fake, () => ready.launch());
  assert.equal(pass.code, 0, pass.text);
  assert.equal(pass.writes, 0);
  assert.match(pass.stdout, /launch-check: PASS - 0 problem\(s\)/);
  assert.ok(
    lines(pass, "WARNING").some((line) =>
      line.includes(`05 ${NAMES["05"]}: held until the replay is ready`),
    ),
  );
  const breakages = [
    [
      "a [PENDING placeholder in a body",
      (r) =>
        r.fake.setContent(
          r.draft("04").id,
          `${FINISHED_BODY}<p>[PENDING last line]</p>`,
        ),
      "[PENDING ...] placeholder",
    ],
    [
      "a Zoom link in a body",
      (r) =>
        r.fake.setContent(
          r.draft("04").id,
          FINISHED_BODY.replace(`${SITE}/conversation/join`, ZOOM),
        ),
      "meeting (Zoom)",
    ],
    [
      "a greeting without the name merge tag",
      (r) =>
        r.fake.setContent(
          r.draft("02").id,
          FINISHED_BODY.replace(
            "*|IF:FNAME|*Hello *|FNAME|*,*|ELSE:|*Hello,*|END:IF|*",
            "Hello Ann,",
          ),
        ),
      "without the *|FNAME|* merge tag",
    ],
    [
      "a Join now button pointing only at the privacy page (Codex W1 #3)",
      (r) =>
        r.fake.setContent(
          r.draft("04").id,
          [
            "<p>*|IF:FNAME|*Hello *|FNAME|*,*|ELSE:|*Hello,*|END:IF|*</p>",
            `<p><a href="${SITE}/privacy">Join now</a></p>`,
          ].join(""),
        ),
      "no link to the stable BF join link (/conversation/join)",
    ],
    [
      "a 02 without its calendar link",
      (r) =>
        r.fake.setContent(
          r.draft("02").id,
          FINISHED_BODY.replace(
            `<p><a href="${SITE}/conversation/calendar.ics">Add to calendar</a></p>`,
            "",
          ),
        ),
      "no link to the BF calendar file (/conversation/calendar.ics)",
    ],
    [
      "a 05 whose replay link points at the landing page",
      (r) =>
        r.fake.setContent(
          r.draft("05").id,
          FINISHED_BODY.replace(
            `${SITE}/conversation/replay`,
            `${SITE}/conversation`,
          ),
        ),
      "no link to the BF replay page (/conversation/replay)",
    ],
    [
      "a missing reply-to",
      (r) => r.fake.setSettings(r.draft("02").id, { reply_to: "" }),
      "no reply-to address",
    ],
    [
      "Timewarp",
      (r) => r.fake.setSettings(r.draft("02").id, { timewarp: true }),
      "Timewarp is on",
    ],
    [
      "an unscheduled reminder",
      (r) => r.fake.unschedule(r.draft("03").id),
      "not scheduled yet",
    ],
    [
      "a reminder off its planned time",
      (r) => r.reschedule("03", r.planned("03") + 15 * 60_000),
      "but planned for",
    ],
    [
      "a draft addressed to another segment",
      (r) => {
        r.draft("04").segmentId = tagIdOf(r.fake, "newsletter");
      },
      "is not addressed to its segment",
    ],
    [
      "a missing draft",
      (r) =>
        r.fake.state.campaigns.splice(
          r.fake.state.campaigns.indexOf(r.draft("04")),
          1,
        ),
      "no draft with its title",
    ],
    [
      "the Free plan",
      (r) => {
        r.fake.state.account.pricing_plan_type = "forever_free";
      },
      "the Free plan can neither schedule campaigns nor run journey 01",
    ],
  ];
  for (const [label, breakIt, message] of breakages) {
    const r = await launchReady();
    breakIt(r);
    const run = await r.launch();
    assert.equal(run.code, 1, label);
    assert.match(run.stdout, /launch-check: FAIL/, label);
    assert.ok(
      lines(run, "PROBLEM").some((line) => line.includes(message)),
      `${label}: ${run.text}`,
    );
  }
  const off = await cli(["launch-check"], {
    env: {
      MAILCHIMP_API_KEY: OPS_SETTINGS.apiKey,
      MAILCHIMP_AUDIENCE_ID: OPS_SETTINGS.audienceId,
    },
    fetch: ready.fake.fetch,
  });
  assert.equal(off.code, 1, "a switched-off campaign is never ready");
  assert.ok(
    lines(off, "PROBLEM").some((line) => line.includes("settings: dormant")),
    off.text,
  );
});

test("ops: launch-check --skip NN accepts only a planned send whose time has passed and whose draft is unscheduled", async () => {
  const r = await launchReady();
  const dayBefore = `02 ${NAMES["02"]}`;
  r.fake.unschedule(r.draft("02").id);
  const after02 = r.planned("02") + 3_600_000;
  const late = await r.launch([], { now: after02 });
  assert.equal(late.code, 1, late.text);
  assert.ok(
    lines(late, "PROBLEM").some((line) =>
      line.includes(`${dayBefore}: not scheduled, and its planned time`),
    ),
  );
  const skipped = await r.launch(["--skip", "02"], { now: after02 });
  assert.equal(skipped.code, 0, skipped.text);
  assert.ok(
    lines(skipped, "WARNING").some((line) =>
      line.includes(`${dayBefore}: skipped with --skip 02`),
    ),
  );
  assert.match(skipped.stdout, /PASS - 0 problem.*skipped with --skip: 02/);
  const otherId = await r.launch(["--skip", "03"], { now: after02 });
  assert.equal(otherId.code, 1);
  assert.ok(
    lines(otherId, "WARNING").some((l) => l.includes("--skip 03 changed")),
  );
  // Before its time the send can still go out: --skip changes nothing.
  const early = await r.launch(["--skip", "02"]);
  assert.equal(early.code, 1);
  assert.ok(
    lines(early, "WARNING").some((l) => l.includes("--skip 02 changed")),
  );
  // Still scheduled for a time that has passed: never skipped.
  r.reschedule("02", r.planned("02"));
  const stale = await r.launch(["--skip", "02"], { now: after02 });
  assert.equal(stale.code, 1);
  assert.ok(
    lines(stale, "PROBLEM").some((l) => l.includes("which has passed")),
  );
  // Sent as planned: nothing to skip, nothing wrong.
  r.fake.markSent(r.draft("02").id);
  assert.equal((await r.launch([], { now: after02 })).code, 0);
  for (const argv of [
    ["launch-check", "--skip", "01"],
    ["launch-check", "--skip", "08"],
    ["plan", "--skip", "02"],
    ["setup", "--allow-test-times", "02"],
    ["setup", "--allow-test-times"],
  ]) {
    assert.equal((await cli(argv)).code, 2, argv.join(" "));
  }
});

test("ops: launch-check --allow-test-times NN accepts the time chosen for NN but keeps the order, the session end, the offer deadline and the past", async () => {
  const env = { ...OFFER_ENV, BF_WEBINAR_REPLAY_URL: REPLAY };
  const base = await launchReady(env);
  const full = await base.launch();
  assert.equal(full.code, 0, `02–07 planned and finished: ${full.text}`);
  const cases = [
    [
      "03 at a time of the owner's choosing",
      (r) => r.reschedule("03", r.planned("03") + 30 * 60_000),
      "03",
      0,
      null,
    ],
    [
      "03 after 04",
      (r) => r.reschedule("03", r.planned("04") + 15 * 60_000),
      "03",
      1,
      "keep the order",
    ],
    [
      "05 before the session ends",
      (r) => r.reschedule("05", START_MS + 30 * 60_000),
      "05",
      1,
      "before the last session ends",
    ],
    [
      "07 at the offer deadline",
      (r) => r.reschedule("07", Date.parse(OFFER_ENDS)),
      "07",
      1,
      "not before the offer ends",
    ],
    [
      "a send left scheduled in the past",
      (r) => ({ now: r.planned("03") + 60_000 }),
      "03",
      1,
      "which has passed",
    ],
  ];
  for (const [label, change, named, code, message] of cases) {
    const r = await launchReady(env);
    const options = change(r) ?? {};
    assert.equal((await r.launch([], options)).code, 1, `${label}: strict`);
    const run = await r.launch(["--allow-test-times", named], options);
    assert.equal(run.code, code, `${label}: ${run.text}`);
    if (message) {
      assert.ok(
        lines(run, "PROBLEM").some((line) => line.includes(message)),
        `${label}: ${run.text}`,
      );
    } else {
      assert.ok(
        lines(run, "WARNING").some((line) =>
          line.includes("(--allow-test-times)"),
        ),
        label,
      );
    }
  }
});

test("ops: 05 scheduled while the replay is not set fails launch-check and is a warning in check", async () => {
  const r = await launchReady();
  r.reschedule("05", r.planned("05"));
  const replay = `05 ${NAMES["05"]}:`;
  const strict = await r.launch();
  assert.equal(strict.code, 1);
  assert.ok(
    lines(strict, "PROBLEM").some(
      (l) =>
        l.includes(replay) && l.includes("BF_WEBINAR_REPLAY_URL is not set"),
    ),
    strict.text,
  );
  const loose = await cli(["check"], { fetch: r.fake.fetch });
  assert.equal(loose.code, 0);
  assert.ok(
    lines(loose, "WARNING").some(
      (l) =>
        l.includes(replay) && l.includes("BF_WEBINAR_REPLAY_URL is not set"),
    ),
    loose.text,
  );
  const set = await r.launch([], {
    env: { ...OPS_ENV, BF_WEBINAR_REPLAY_URL: REPLAY },
  });
  assert.equal(set.code, 0, `with the replay set: ${set.text}`);
});

test("ops: launch-check with two sessions: each reminder carries its own session's join link, follow-ups go once, the order holds per session", async () => {
  const event = eventFixture({
    offer: OPS_EVENT.offer,
    sessions: [
      { id: "am", time: "1000" },
      { id: "pm", time: "1900" },
    ],
  });
  const def = OPS_MODS.campaign.campaignFor(event);
  const env = {
    ...OFFER_ENV,
    BF_WEBINAR_REPLAY_URL: REPLAY,
    BF_WEBINAR_STARTS_AT: "2027-01-27T10:00:00+02:00",
    BF_WEBINAR_STARTS_AT_PM: START,
    BF_WEBINAR_ZOOM_URL_PM: "https://us06web.zoom.us/j/999",
  };
  const fake = opsFake();
  for (const mode of ["setup", "drafts"]) {
    const run = await cli([mode, "--confirm"], {
      env,
      event,
      fetch: fake.fetch,
    });
    assert.equal(run.code, 0, run.text);
  }
  const resolved = OPS_MODS.config.readCampaignConfig(env, def);
  assert.equal(resolved.kind, "ready");
  const plan = OPS_MODS.timing
    .emailPlan(resolved.campaign)
    .filter((email) => email.kind === "campaign");
  const plannedAt = (emailId, sessionId) =>
    plan.find(
      (email) =>
        email.id === emailId &&
        (email.sessionId === sessionId || email.sessionId === null),
    ).sendAt;
  const join = `${SITE}/conversation/join`;
  const calendarFile = `${SITE}/conversation/calendar.ics`;
  const bodyFor = (sessionId) =>
    FINISHED_BODY.replace(join, `${join}?session=${sessionId}`).replace(
      calendarFile,
      `${calendarFile}?session=${sessionId}`,
    );
  const { drafts } = ops.campaignLayout(def, { names: NAMES });
  assert.equal(drafts.length, 11);
  for (const draft of drafts) {
    const [campaign] = fake.campaignsTitled(draft.title);
    fake.setContent(campaign.id, bodyFor(draft.sessionId ?? "pm"));
    fake.setSettings(campaign.id, {
      subject_line: `Subject ${draft.emailId}`,
      preview_text: "",
      from_name: "Bouncing Forward",
      reply_to: "info@bouncing-forward.com",
    });
    fake.schedule(campaign.id, plannedAt(draft.emailId, draft.sessionId));
  }
  const launch = (flags = []) =>
    cli(["launch-check", ...flags], { env, event, fetch: fake.fetch });
  const pass = await launch();
  assert.equal(pass.code, 0, pass.text);
  assert.match(pass.stdout, /launch-check: PASS - 0 problem\(s\)/);

  const [evening] = draftsTitled(fake, "03", "pm", def);
  fake.setContent(evening.id, bodyFor("am"));
  const crossed = await launch();
  assert.equal(crossed.code, 1, "the evening reminder links to the morning");
  assert.ok(
    lines(crossed, "PROBLEM").some(
      (line) =>
        line.includes(`03 (pm) ${NAMES["03"]}: a joining link`) &&
        line.includes("?session=pm"),
    ),
    crossed.text,
  );
  fake.setContent(evening.id, bodyFor("pm"));

  const [dayBefore] = draftsTitled(fake, "02", "pm", def);
  fake.schedule(
    dayBefore.id,
    at(plannedAt("03", "pm").getTime() + 15 * 60_000),
  );
  const order = await launch(["--allow-test-times", "02"]);
  assert.equal(order.code, 1);
  assert.ok(
    lines(order, "PROBLEM").some(
      (line) => line.includes("03 (pm)") && line.includes("keep the order"),
    ),
    order.text,
  );
  assert.ok(
    lines(order, "PROBLEM").some(
      (line) =>
        line.startsWith(`  PROBLEM  02 (pm) ${NAMES["02"]}: `) &&
        line.includes("outside its window") &&
        line.includes("the day before its session"),
    ),
    `the pm reminder on the session's own day: ${order.text}`,
  );
  assert.ok(
    !lines(order, "PROBLEM").some((line) => line.includes("02 (am)")),
    "the morning session's 02 is untouched",
  );
});

test("ops: Mailchimp's preview text field stays empty: empty passes, filled is a warning, the drafts' [PENDING placeholder is a problem that says to empty it", async () => {
  const fresh = opsFake();
  await setUp(fresh);
  assert.equal(
    draftsTitled(fresh, "02")[0].settings.preview_text,
    "[PENDING preview text]",
    "drafts leaves a placeholder the owner must clear",
  );

  const r = await launchReady();
  const empty = await r.launch();
  assert.equal(empty.code, 0, empty.text);
  assert.doesNotMatch(empty.stdout, /preview text/, "an empty field is fine");
  const reminder = `03 ${NAMES["03"]}`;
  r.fake.setSettings(r.draft("03").id, { preview_text: "Starting soon" });
  for (const mode of ["launch-check", "check"]) {
    const run = await cli([mode], { fetch: r.fake.fetch });
    assert.equal(run.code, 0, `${mode}: a warning only: ${run.text}`);
    assert.deepEqual(
      lines(run, "WARNING").filter((line) => line.includes("preview text")),
      [
        `  WARNING  ${reminder}: Mailchimp's preview text field is filled, but each email already carries its preview line: leave the field empty, or inboxes may show the line twice`,
      ],
      mode,
    );
  }
  r.fake.setSettings(r.draft("03").id, {
    preview_text: "[PENDING preview text]",
  });
  for (const mode of ["launch-check", "check"]) {
    const run = await cli([mode], { fetch: r.fake.fetch });
    assert.equal(run.code, mode === "check" ? 0 : 1, `${mode}: ${run.text}`);
    assert.deepEqual(
      lines(run, "PROBLEM").filter((line) => line.includes("preview text")),
      [
        `  PROBLEM  ${reminder}: the preview text still holds a [PENDING ...] placeholder: empty that field (each email already carries its preview line)`,
      ],
      mode,
    );
  }
});

/** The message a bare --allow-test-times gets (exit 2, nothing contacted). */
const BARE_TEST_TIMES =
  "webinar-campaign: --allow-test-times needs the emails whose send times you chose, e.g. --allow-test-times 02 (or 02,05 for several): it no longer accepts every email's time at once, so every email you do not name must keep its planned time\n";

test("ops: a bare --allow-test-times is refused before anything is contacted, with a message naming the emails it needs; a list names only those emails", async () => {
  for (const argv of [
    ["launch-check", "--allow-test-times"],
    ["check", "--allow-test-times"],
    ["launch-check", "--allow-test-times", "--skip", "02"],
    ["launch-check", "--skip", "02", "--allow-test-times"],
    ["--allow-test-times", "launch-check"],
  ]) {
    const run = await cli(argv); // fetch: noNetwork
    assert.deepEqual(
      [run.code, run.stdout, run.stderr],
      [2, "", BARE_TEST_TIMES],
      argv.join(" "),
    );
  }
  const wrongList =
    "webinar-campaign: --allow-test-times takes the numbers (02 to 07) of the emails you scheduled at a time you chose, e.g. --allow-test-times 02, or 02,05 for several; every other email must keep its planned time\n";
  for (const argv of [
    ["launch-check", "--allow-test-times", "01"],
    ["launch-check", "--allow-test-times", "08"],
    ["launch-check", "--allow-test-times", "2"],
    ["launch-check", "--allow-test-times", "02,09"],
    ["launch-check", "--allow-test-times="],
  ]) {
    const run = await cli(argv);
    assert.deepEqual(
      [run.code, run.stdout, run.stderr],
      [2, "", wrongList],
      argv.join(" "),
    );
  }
  const named = (argv) => ops.parseCliArgs(argv).allowTestTimes;
  assert.deepEqual(named(["launch-check"]), []);
  assert.deepEqual(named(["check", "--allow-test-times=04"]), ["04"]);
  assert.deepEqual(
    named([
      "launch-check",
      "--allow-test-times",
      "05,02",
      "--allow-test-times",
      "03",
    ]),
    ["02", "03", "05"],
  );
  assert.deepEqual(ops.modeArgs("launch-check").allowTestTimes, []);
});

test("ops: --allow-test-times 02 loosens only 02: another email off its planned time still fails until it is named too", async () => {
  const r = await launchReady();
  const dayBefore = `02 ${NAMES["02"]}`;
  const reminder = `03 ${NAMES["03"]}`;
  // 02 on the evening before at 18:00 SAST instead of 19:00 (the test
  // webinar's case: friends register the day before).
  r.reschedule("02", r.planned("02") - 3_600_000);
  const strict = await r.launch();
  assert.equal(strict.code, 1);
  assert.ok(
    lines(strict, "PROBLEM").some(
      (line) =>
        line.startsWith(`  PROBLEM  ${dayBefore}: `) &&
        line.endsWith(
          "but planned for Tuesday 26 January 2027 19:00 SAST (2027-01-26 17:00 UTC): move it to the planned time, or, if you chose this time for a test, name it with --allow-test-times 02",
        ),
    ),
    strict.text,
  );
  const chosen = await r.launch(["--allow-test-times", "02"]);
  assert.equal(chosen.code, 0, chosen.text);
  assert.ok(
    chosen.stdout.startsWith(
      "launch-check: read-only, strict: any problem fails it; --allow-test-times 02: a time you chose for 02 is a warning, every other email must keep its planned time\n",
    ),
    chosen.stdout,
  );
  assert.ok(
    lines(chosen, "WARNING").includes(
      `  WARNING  ${dayBefore}: schedule for Tuesday 26 January 2027 18:00 SAST (2027-01-26 16:00 UTC), not the planned Tuesday 26 January 2027 19:00 SAST (2027-01-26 17:00 UTC): a time you chose (--allow-test-times)`,
    ),
    chosen.text,
  );

  // 03 half an hour late, still inside its own window: not named, so it fails.
  r.reschedule("03", r.planned("03") + 30 * 60_000);
  const other = await r.launch(["--allow-test-times", "02"]);
  assert.equal(other.code, 1, other.text);
  assert.deepEqual(lines(other, "PROBLEM"), [
    `  PROBLEM  ${reminder}: schedule for Wednesday 27 January 2027 18:30 SAST (2027-01-27 16:30 UTC), but planned for Wednesday 27 January 2027 18:00 SAST (2027-01-27 16:00 UTC): move it to the planned time, or, if you chose this time for a test, name it with --allow-test-times 03`,
  ]);
  for (const flags of [
    ["--allow-test-times", "02,03"],
    ["--allow-test-times", "03", "--allow-test-times", "02"],
  ]) {
    const both = await r.launch(flags);
    assert.equal(both.code, 0, `${flags.join(" ")}: ${both.text}`);
    assert.equal(
      lines(both, "WARNING").filter((line) =>
        line.endsWith("a time you chose (--allow-test-times)"),
      ).length,
      2,
    );
  }
});

test("ops: 02 on the day before, 03 in the 3 hours before the start, 04 around the start and 05 after the end hold whatever --allow-test-times names; one already sent outside its window is a warning", async () => {
  const HOUR = 3_600_000;
  const MINUTE = 60_000;
  const env = { ...OPS_ENV, BF_WEBINAR_REPLAY_URL: REPLAY };
  const window02 =
    "outside its window: it says “see you tomorrow”, so it must go out on the day before its session, Tuesday 26 January 2027 (SAST)";
  const window03 =
    "outside its window: it must go out in the 3 hours before its session starts: from Wednesday 27 January 2027 16:00 SAST (2027-01-27 14:00 UTC), and before Wednesday 27 January 2027 19:00 SAST (2027-01-27 17:00 UTC)";
  const window04 =
    "outside its window: it must go out as its session starts: from Wednesday 27 January 2027 18:55 SAST (2027-01-27 16:55 UTC) to Wednesday 27 January 2027 19:30 SAST (2027-01-27 17:30 UTC)";
  const cases = [
    // [what was scheduled, email, when, how its PROBLEM line ends (null: a warning only)]
    ["02 on the session's own day", "02", START_MS - 4 * HOUR, window02],
    ["02 two days before", "02", START_MS - 48 * HOUR, window02],
    [
      "02 at the start of the day before",
      "02",
      Date.parse("2027-01-26T00:00:00+02:00"),
      null,
    ],
    [
      "02 late on the day before",
      "02",
      Date.parse("2027-01-26T23:45:00+02:00"),
      null,
    ],
    [
      "03 3 h 30 min early (a SAST time typed into an India-time scheduler)",
      "03",
      START_MS - 3.5 * HOUR,
      window03,
    ],
    ["03 exactly 3 hours before", "03", START_MS - 3 * HOUR, null],
    ["03 at the start", "03", START_MS, window03],
    ["04 15 minutes early", "04", START_MS - 15 * MINUTE, window04],
    ["04 5 minutes early", "04", START_MS - 5 * MINUTE, null],
    ["04 30 minutes in", "04", START_MS + 30 * MINUTE, null],
    ["04 45 minutes in", "04", START_MS + 45 * MINUTE, window04],
    [
      "05 as the session ends",
      "05",
      START_MS + 60 * MINUTE,
      "before the last session ends (Wednesday 27 January 2027 20:00 SAST (2027-01-27 18:00 UTC))",
    ],
    ["05 15 minutes after the end", "05", START_MS + 75 * MINUTE, null],
  ];
  for (const [label, emailId, ms, ending] of cases) {
    const r = await launchReady(env);
    r.reschedule(emailId, ms);
    const run = await r.launch(["--allow-test-times", emailId]);
    const subject = `  PROBLEM  ${emailId} ${NAMES[emailId]}: `;
    if (ending) {
      assert.equal(run.code, 1, `${label}: ${run.text}`);
      assert.ok(
        lines(run, "PROBLEM").some(
          (line) => line.startsWith(subject) && line.endsWith(ending),
        ),
        `${label}: ${run.text}`,
      );
    } else {
      assert.equal(run.code, 0, `${label}: ${run.text}`);
      assert.ok(
        lines(run, "WARNING").some((line) =>
          line.endsWith("a time you chose (--allow-test-times)"),
        ),
        label,
      );
    }
  }

  // Already sent outside its window: it has gone, so a warning, not a problem.
  const r = await launchReady(env);
  r.reschedule("02", START_MS - 4 * HOUR);
  r.fake.markSent(r.draft("02").id);
  const gone = await r.launch(["--allow-test-times", "02"]);
  assert.equal(gone.code, 0, gone.text);
  assert.ok(
    lines(gone, "WARNING").includes(
      `  WARNING  02 ${NAMES["02"]}: sent for Wednesday 27 January 2027 15:00 SAST (2027-01-27 13:00 UTC), ${window02.replace(
        "outside its window: ",
        "outside its window (",
      )}); it has gone, so nothing can change it now`,
    ),
    gone.text,
  );
});

test("ops: an account in another time zone: check and launch-check list each planned send in that zone too, and every time they print carries its clock", async () => {
  const r = await launchReady();
  const accountLines = (run) =>
    lines(run, "info").filter((line) =>
      line.startsWith("  info     account: "),
    );
  r.fake.state.account.account_timezone = "Asia/Kolkata";
  for (const mode of ["check", "launch-check"]) {
    const run = await cli([mode], { fetch: r.fake.fetch });
    assert.equal(run.code, 0, `${mode}: ${run.text}`);
    assert.ok(
      lines(run, "WARNING").includes(
        "  WARNING  account: time zone Asia/Kolkata, not Africa/Johannesburg: Mailchimp shows times in that zone, so convert from SAST when scheduling; every time below also shows the Asia/Kolkata clock, which Mailchimp's scheduler uses",
      ),
      `${mode}: ${run.text}`,
    );
    assert.deepEqual(
      accountLines(run),
      [
        `  info     account: 02 ${NAMES["02"]}: planned for Tuesday 26 January 2027 19:00 SAST, which Mailchimp (Asia/Kolkata) shows as Tuesday 26 January 2027 22:30`,
        `  info     account: 03 ${NAMES["03"]}: planned for Wednesday 27 January 2027 18:00 SAST, which Mailchimp (Asia/Kolkata) shows as Wednesday 27 January 2027 21:30`,
        `  info     account: 04 ${NAMES["04"]}: planned for Wednesday 27 January 2027 19:00 SAST, which Mailchimp (Asia/Kolkata) shows as Wednesday 27 January 2027 22:30`,
        `  info     account: 05 ${NAMES["05"]}: planned for Thursday 28 January 2027 09:00 SAST, which Mailchimp (Asia/Kolkata) shows as Thursday 28 January 2027 12:30; held until the replay works`,
      ],
      mode,
    );
    assert.ok(
      run.stdout.includes(
        `  ok       03 ${NAMES["03"]}: schedule for Wednesday 27 January 2027 18:00 SAST (2027-01-27 16:00 UTC; 21:30 Asia/Kolkata), as planned`,
      ),
      `${mode}: every time carries the account's clock`,
    );
    const times = run.stdout.match(
      /\(\d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC[^)]*\)/g,
    );
    assert.ok(times.length >= 4, run.text);
    for (const time of times) {
      assert.match(
        time,
        /; (?:\S+ \d+ \S+ \d{4} )?\d{2}:\d{2} Asia\/Kolkata\)$/,
      );
    }
  }
  // A clock on another date shows that date too.
  r.fake.state.account.account_timezone = "Pacific/Auckland";
  const auckland = await cli(["check"], { fetch: r.fake.fetch });
  assert.ok(
    auckland.stdout.includes(
      `  ok       02 ${NAMES["02"]}: schedule for Tuesday 26 January 2027 19:00 SAST (2027-01-26 17:00 UTC; Wednesday 27 January 2027 06:00 Pacific/Auckland), as planned`,
    ),
    auckland.text,
  );
  // The event's own zone: no second clock. A zone the tool cannot read: a
  // warning, and no second clock either.
  for (const [zone, level, message] of [
    [
      "Africa/Johannesburg",
      "ok",
      "time zone Africa/Johannesburg, the event's own (SAST)",
    ],
    [
      "Mars/Olympus",
      "WARNING",
      "time zone Mars/Olympus, not Africa/Johannesburg: Mailchimp shows times in that zone, so convert from SAST when scheduling",
    ],
  ]) {
    r.fake.state.account.account_timezone = zone;
    const run = await cli(["check"], { fetch: r.fake.fetch });
    assert.ok(
      lines(run, level).some((line) => line.endsWith(`account: ${message}`)),
      `${zone}: ${run.text}`,
    );
    assert.deepEqual(accountLines(run), [], zone);
    assert.doesNotMatch(run.stdout, /UTC;/, `${zone}: one clock`);
  }
});

test("ops: 06 and 07 scheduled before the replay is set or before 05: a warning until 24 hours before 06, a problem from then on", async () => {
  // An offer, no replay yet: 05 is held, 06 and 07 are scheduled at launch.
  const r = await launchReady(OFFER_ENV);
  const replayEnv = { ...OFFER_ENV, BF_WEBINAR_REPLAY_URL: REPLAY };
  const sixAt = r.planned("06");
  const from = sixAt - 86_400_000; // Saturday 30 January 2027 09:00 SAST
  const followUps = (run, level) =>
    lines(run, level).filter(
      (line) => /^ {2}\S+ {2}0[67] /.test(line) && line.includes(" while "),
    );
  const sixLine = `06 ${NAMES["06"]}: schedule for Sunday 31 January 2027 09:00 SAST (2027-01-31 07:00 UTC)`;
  const sevenLine = `07 ${NAMES["07"]}: schedule for Wednesday 3 February 2027 09:00 SAST (2027-02-03 07:00 UTC)`;
  const noReplay =
    "while BF_WEBINAR_REPLAY_URL is not set and 05 is neither sent nor scheduled before it: the replay page shows no offer until the replay is set, yet this email sends readers there. Set the replay (and send 05) first, or unschedule 06 and 07";
  const until =
    " (a warning until Saturday 30 January 2027 09:00 SAST (2027-01-30 07:00 UTC), 24 hours before 06 goes out; a problem from then on)";

  // The launch-check before the webinar passes, with a warning for each.
  const ahead = await r.launch();
  assert.equal(ahead.code, 0, ahead.text);
  const warned = [
    `  WARNING  ${sixLine} ${noReplay}${until}`,
    `  WARNING  ${sevenLine} ${noReplay}${until}`,
  ];
  assert.deepEqual(followUps(ahead, "WARNING"), warned);

  // The days before 06: 02-04 have gone, 05 is still held, no replay yet.
  for (const emailId of ["02", "03", "04"])
    r.fake.markSent(r.draft(emailId).id);
  const lastMoment = await r.launch([], { now: from - 1 });
  assert.equal(lastMoment.code, 0, lastMoment.text);
  assert.deepEqual(followUps(lastMoment, "WARNING"), warned);
  for (const mode of ["launch-check", "check"]) {
    const run = await cli([mode], {
      env: OFFER_ENV,
      fetch: r.fake.fetch,
      now: from,
    });
    assert.equal(run.code, mode === "check" ? 0 : 1, `${mode}: ${run.text}`);
    assert.deepEqual(
      followUps(run, "PROBLEM"),
      [
        `  PROBLEM  ${sixLine} ${noReplay}`,
        `  PROBLEM  ${sevenLine} ${noReplay}`,
      ],
      mode,
    );
    assert.deepEqual(followUps(run, "WARNING"), [], mode);
  }

  // The replay is set, but 05 is not scheduled: 06 and 07 still wait for it.
  const notFirst =
    "while 05 is neither sent nor scheduled before it: 06 and 07 follow up on 05's replay and offer, so 05 must go out first. Schedule 05 before it, or unschedule 06 and 07";
  const replayOnly = await r.launch([], { env: replayEnv, now: from });
  assert.equal(replayOnly.code, 1, replayOnly.text);
  assert.deepEqual(followUps(replayOnly, "PROBLEM"), [
    `  PROBLEM  ${sixLine} ${notFirst}`,
    `  PROBLEM  ${sevenLine} ${notFirst}`,
  ]);
  // 05 scheduled before 06 (later than planned: the replay came late)...
  r.reschedule("05", from + 3_600_000);
  const fixed = await r.launch([], { env: replayEnv, now: from });
  assert.equal(fixed.code, 0, fixed.text);
  assert.deepEqual(
    [...followUps(fixed, "WARNING"), ...followUps(fixed, "PROBLEM")],
    [],
  );
  // ... but with the replay setting gone again, 06 and 07 fail once more.
  const unset = await r.launch([], { now: from });
  assert.equal(unset.code, 1);
  assert.equal(followUps(unset, "PROBLEM").length, 2, unset.text);
  // 05 already sent: fine.
  r.fake.markSent(r.draft("05").id);
  assert.equal((await r.launch([], { env: replayEnv, now: from })).code, 0);
  // 05 scheduled after 06: 06 waits for it; 07 (after 05) does not.
  r.reschedule("05", sixAt + 3_600_000);
  const late = await r.launch([], { env: replayEnv, now: from });
  assert.equal(late.code, 1);
  assert.deepEqual(followUps(late, "PROBLEM"), [
    `  PROBLEM  ${sixLine} ${notFirst}`,
  ]);
  // The runbook's way out when the replay is late: unschedule 06 and 07.
  r.reschedule("05", from + 3_600_000);
  for (const emailId of ["06", "07"]) r.fake.unschedule(r.draft(emailId).id);
  const held = await r.launch([], { now: from });
  assert.deepEqual(
    [...followUps(held, "WARNING"), ...followUps(held, "PROBLEM")],
    [],
    held.text,
  );
});

test("ops: the account's plan type: monthly and pay as you go are fine; Free fails launch-check and warns in check; an unknown plan warns", async () => {
  const cases = [
    [
      "monthly",
      "ok     ",
      "ok     ",
      "plan type monthly: can schedule campaigns and run journey 01",
    ],
    [
      "pay_as_you_go",
      "ok     ",
      "ok     ",
      "plan type pay as you go: Essentials features: can schedule campaigns and run journey 01",
    ],
    [
      "forever_free",
      "PROBLEM",
      "WARNING",
      "plan type Free: the Free plan can neither schedule campaigns nor run journey 01",
    ],
    [
      "a_plan_from_next_year",
      "WARNING",
      "WARNING",
      "plan type unknown: confirm in Mailchimp that it can schedule campaigns and run journey 01",
    ],
  ];
  for (const [planType, strictLevel, looseLevel, message] of cases) {
    const fake = opsFake();
    fake.state.account.pricing_plan_type = planType;
    for (const [mode, level] of [
      ["launch-check", strictLevel],
      ["check", looseLevel],
    ]) {
      const run = await cli([mode], { fetch: fake.fetch });
      assert.deepEqual(
        run.stdout
          .split("\n")
          .filter((line) => line.includes("  account: plan type")),
        [`  ${level}  account: ${message}`],
        `${planType}, ${mode}: ${run.text}`,
      );
    }
  }
});

/** An offer deadline set while event.ts still holds placeholder offer words. */
const WORDS_PROBLEM =
  "the offer words in event.ts still await approval, so the offer stays hidden; approve them or remove the deadline setting BF_WEBINAR_OFFER_ENDS_AT";

test("ops: an offer deadline while the offer words await approval is a problem in config-check, plan, drafts, check and launch-check; 06 and 07 get no draft and no write", async () => {
  const event = eventFixture({ offer: PENDING_OFFER });
  const def = OPS_MODS.campaign.campaignFor(event);
  assert.equal(def.offerWordsReady, false);
  let printed = "";
  const run = async (argv, options = {}) => {
    const result = await cli(argv, { env: OFFER_ENV, event, ...options });
    printed += result.text;
    return result;
  };

  const configCheck = await run(["config-check"]);
  assert.equal(configCheck.code, 1, configCheck.text);
  assert.match(configCheck.stdout, /config-check: ready/);
  assert.deepEqual(lines(configCheck, "PROBLEM"), [
    `  PROBLEM  ${WORDS_PROBLEM}`,
  ]);
  const plan = await run(["plan"]);
  assert.deepEqual(lines(plan, "PROBLEM"), [`  PROBLEM  ${WORDS_PROBLEM}`]);
  // Without a deadline the placeholders are hidden anyway; approved words are fine.
  for (const options of [{ env: OPS_ENV }, { event: OPS_EVENT }]) {
    const fine = await run(["config-check"], options);
    assert.equal(fine.code, 0, fine.text);
    assert.deepEqual(lines(fine, "PROBLEM"), []);
  }

  const fake = opsFake();
  assert.equal(
    (await run(["setup", "--confirm"], { fetch: fake.fetch })).code,
    0,
  );
  const dry = await counted(fake, () => run(["drafts"], { fetch: fake.fetch }));
  assert.equal(dry.code, 1, dry.text);
  assert.equal(dry.writes, 0);
  assert.deepEqual(lines(dry, "PROBLEM"), [
    `  PROBLEM  ${WORDS_PROBLEM}; until then 06 and 07 get no drafts`,
  ]);
  assert.match(
    dry.stdout,
    /would create 4 empty, unscheduled draft\(s\); writes: 0; 06 and 07 are left out until the offer words are approved/,
  );
  const made = await counted(fake, () =>
    run(["drafts", "--confirm"], { fetch: fake.fetch }),
  );
  assert.equal(
    made.code,
    1,
    `02–05 are made and the problem stands: ${made.text}`,
  );
  assert.equal(made.writes, 4, "02–05 only: no write for 06 or 07");
  for (const emailId of ["02", "03", "04", "05"]) {
    assert.equal(draftsTitled(fake, emailId, null, def).length, 1, emailId);
  }
  for (const emailId of ["06", "07"]) {
    assert.equal(draftsTitled(fake, emailId, null, def).length, 0, emailId);
  }
  const check = await counted(fake, () =>
    run(["check"], { fetch: fake.fetch }),
  );
  assert.equal(check.code, 0, "check exits 0 whenever it ran");
  assert.equal(check.writes, 0);
  assert.ok(
    lines(check, "PROBLEM").includes(`  PROBLEM  offer: ${WORDS_PROBLEM}`),
    check.text,
  );
  for (const emailId of ["06", "07"]) {
    assert.ok(
      check.stdout.includes(
        `  info     ${emailId} ${NAMES[emailId]}: not planned (the offer words await approval), and it has no draft: nothing to check`,
      ),
      check.text,
    );
  }
  assert.doesNotMatch(check.stdout, /0[67] [^:\n]+: no draft with its title/);
  // Once the words are approved, 06 and 07 are planned and drafted.
  const approved = await counted(fake, () =>
    run(["drafts", "--confirm"], { fetch: fake.fetch, event: OPS_EVENT }),
  );
  assert.equal(approved.code, 0, approved.text);
  assert.equal(approved.writes, 2, "06 and 07");

  // A finished campaign whose 06 and 07 were scheduled before the words
  // turned out to be placeholders: both must be unscheduled, and the words
  // alone still fail launch-check.
  const r = await launchReady(OFFER_ENV);
  assert.equal((await r.launch()).code, 0, "with approved words it passes");
  const scheduled = await r.launch([], { event });
  assert.equal(scheduled.code, 1, scheduled.text);
  for (const emailId of ["06", "07"]) {
    assert.ok(
      lines(scheduled, "PROBLEM").some(
        (line) =>
          line.startsWith(
            `  PROBLEM  ${emailId} ${NAMES[emailId]}: schedule for `,
          ) &&
          line.endsWith(
            "but it must not go out while the offer words await approval: unschedule it",
          ),
      ),
      scheduled.text,
    );
    r.fake.unschedule(r.draft(emailId).id);
  }
  const unscheduled = await counted(r.fake, () => r.launch([], { event }));
  printed += scheduled.text + unscheduled.text;
  assert.equal(unscheduled.code, 1);
  assert.equal(unscheduled.writes, 0);
  assert.deepEqual(lines(unscheduled, "PROBLEM"), [
    `  PROBLEM  offer: ${WORDS_PROBLEM}`,
  ]);
  assert.match(unscheduled.stdout, /launch-check: FAIL - 1 problem\(s\)/);

  for (const value of [
    OFFER_ENDS,
    OFFER_CODE,
    ZOOM,
    START,
    OPS_SETTINGS.apiKey,
  ]) {
    assert.ok(!printed.includes(value), "never a setting's value");
  }
  assert.ok(!printed.includes("[redacted]"));
});

// ── operations script: cleanup, output, copy file, plan, self-test ─────────

test("ops: cleanup archives only recorded, run-owned +bf-e2e- test addresses", async () => {
  const fake = opsFake();
  const runStore = ops.memoryRunStore();
  await setUp(fake, OPS_ENV, ["setup"]);
  const tester = "owner+bf-e2e-unit1@example.com";
  const live = await cli(
    ["self-test", "--live", "--confirm", "--address", tester],
    { fetch: fake.fetch, runStore },
  );
  assert.equal(live.code, 0, live.text);
  assert.equal(fake.member(tester).status, "subscribed");
  assert.ok(fake.member(tester).tags.has(SEAT_TAG));

  // Never archived: a test address nobody recorded (it shares the seat tag),
  // and records that name a real person, a contact without the run's event
  // tag, or another audience.
  const unrecorded = "someone+bf-e2e-other@example.com";
  const realPerson = "real.person@example.com";
  const untagged = "third+bf-e2e-untagged@example.com";
  const elsewhere = "fourth+bf-e2e-elsewhere@example.com";
  fake.seedMember(unrecorded, "subscribed", [SEAT_TAG]);
  fake.seedMember(realPerson, "subscribed", [SEAT_TAG]);
  fake.seedMember(untagged, "subscribed", ["newsletter"]);
  fake.seedMember(elsewhere, "subscribed", [SEAT_TAG]);
  const data = runStore.load();
  const [genuine] = data.runs;
  const record = (email, audience = genuine.audience) => ({
    ...genuine,
    id: `hand-written-${email}`,
    audience,
    members: [{ hash: ops.subscriberHash(email), state: "recorded" }],
  });
  data.runs.push(
    record(realPerson),
    record(untagged),
    record(elsewhere, "0".repeat(16)),
  );
  runStore.save(data);

  const dry = await counted(fake, () =>
    cli(["cleanup"], { fetch: fake.fetch, runStore }),
  );
  assert.equal(dry.writes, 0);
  assert.equal(dry.code, 1, "a refused record needs attention");
  assert.match(
    dry.stdout,
    /cleanup: 4 recorded, 4 waiting, 1 would be archived, 0 already gone, 2 refused, 1 for another audience/,
  );
  const done = await counted(fake, () =>
    cli(["cleanup", "--confirm"], { fetch: fake.fetch, runStore }),
  );
  assert.equal(done.writes, 1, "one archive, nothing else");
  assert.match(
    done.stdout,
    /1 archived, 0 already gone, 2 refused, 1 for another audience/,
  );
  assert.equal(fake.member(tester).status, "archived");
  for (const email of [unrecorded, realPerson, untagged, elsewhere]) {
    assert.equal(fake.member(email).status, "subscribed", email);
  }
  assert.equal(
    fake.state.calls.filter((call) => call.method === "DELETE").length,
    1,
  );
  assert.equal(runStore.load().runs[0].members[0].state, "archived");
  const again = await counted(fake, () =>
    cli(["cleanup", "--confirm"], { fetch: fake.fetch, runStore }),
  );
  assert.equal(again.writes, 0, "an archived record is not touched again");
});

test("ops: cleanup believes Mailchimp's 405 to an archive only when a fresh read says the contact is archived", async () => {
  const fake = opsFake();
  await setUp(fake, OPS_ENV, ["setup"]);
  const runStore = ops.memoryRunStore();
  const tester = "owner+bf-e2e-unit405@example.com";
  const live = await cli(
    ["self-test", "--live", "--confirm", "--address", tester],
    { fetch: fake.fetch, runStore },
  );
  assert.equal(live.code, 0, live.text);
  const stateOf = () => runStore.load().runs[0].members[0].state;
  const waiting = stateOf();
  assert.ok(!["archived", "gone"].includes(waiting), waiting);

  // DELETE always answers 405 here; what happens to the contact meanwhile varies.
  let meanwhile = () => {};
  const reads = [];
  const fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    if (init.method === "GET" && url.pathname.includes("/members/")) {
      reads.push(url.searchParams.get("fields"));
    }
    if (init.method === "DELETE") {
      meanwhile();
      return Response.json(
        { title: "Method Not Allowed", status: 405 },
        { status: 405 },
      );
    }
    return fake.fetch(input, init);
  };
  const cleanup = () => cli(["cleanup", "--confirm"], { fetch, runStore });

  // Still subscribed: refused, left waiting for the next cleanup.
  let run = await cleanup();
  assert.equal(run.code, 1, run.text);
  assert.match(
    run.stdout,
    /refused {2}a recorded entry: Mailchimp answered HTTP 405 and the contact is not archived; it stays recorded for the next cleanup/,
  );
  assert.match(
    run.stdout,
    /cleanup: 1 recorded, 1 waiting, 0 archived, 0 already gone, 1 refused/,
  );
  assert.deepEqual(
    reads,
    ["email_address,status,tags", "status"],
    "the 405 is followed by a fresh read of the status",
  );
  assert.equal(stateOf(), waiting);
  assert.equal(fake.member(tester).status, "subscribed");

  // Gone by the time of the fresh read: not proof of an archive either.
  meanwhile = () => fake.state.members.delete(ops.subscriberHash(tester));
  run = await cleanup();
  assert.equal(run.code, 1, run.text);
  assert.equal(stateOf(), waiting);

  // The fresh read says archived: believed, counted as already gone.
  fake.seedMember(tester, "subscribed", [SEAT_TAG, "webinar"]);
  meanwhile = () => {
    fake.member(tester).status = "archived";
  };
  run = await cleanup();
  assert.equal(run.code, 0, run.text);
  assert.match(
    run.stdout,
    /cleanup: 1 recorded, 1 waiting, 0 archived, 1 already gone, 0 refused/,
  );
  assert.equal(stateOf(), "archived");
  const calls = fake.state.calls.length;
  assert.equal((await cleanup()).code, 0);
  assert.equal(
    fake.state.calls.length,
    calls,
    "an archived record is left alone",
  );
});

test("ops: no mode prints a setting value: not the key, the audience, the offer code, the Zoom link or the replay", async () => {
  let logged = "";
  const sink = (...parts) => {
    logged += `${parts.join(" ")}\n`;
  };
  // The campaign modules log through this sink, so their output is checked too.
  const modules = ops.loadCampaignModules({
    console: { log: sink, info: sink, warn: sink, error: sink },
  });
  const env = { ...OFFER_ENV, BF_WEBINAR_REPLAY_URL: REPLAY };
  const personal = `${ZOOM}&tk=unitPersonalToken42`;
  const address = "owner+bf-e2e-quiet@example.com";
  const plainAddress = "someone.unmarked@example.com";
  const secrets = [
    OPS_SETTINGS.apiKey,
    OPS_SETTINGS.apiKey.slice(0, OPS_SETTINGS.apiKey.lastIndexOf("-")),
    Buffer.from(`anystring:${OPS_SETTINGS.apiKey}`).toString("base64"),
    OPS_SETTINGS.audienceId,
    OFFER_CODE,
    ZOOM,
    "zoom.us/j/1234567890",
    "unitPersonalToken42",
    REPLAY,
    "unitReplay9",
    START,
    OFFER_ENDS,
    address,
    plainAddress,
  ];
  const fake = opsFake();
  const runStore = ops.memoryRunStore();
  const runs = [
    [["--help"], 0],
    [["config-check"], 0],
    [["config-check"], 1, { env: { ...env, BF_WEBINAR_ZOOM_URL: personal } }],
    [["plan"], 0],
    [["emails"], 0, { emails: mkdtempSync(join(TMP, "emails-")) }],
    [["copy-file", "--check"], 0, { event: null }],
    [["setup"], 0],
    [["setup", "--confirm"], 0],
    [["drafts"], 0],
    [["drafts", "--confirm"], 0],
    [["check"], 0],
    [["launch-check"], 1],
    [["launch-check", "--skip", "02", "--allow-test-times", "02"], 1],
    [["launch-check", "--allow-test-times"], 2],
    [["self-test"], 0],
    [["self-test", "--live"], 0],
    [["self-test", "--live", "--confirm", "--address", address], 0],
    [["self-test", "--live", "--confirm", "--address", plainAddress], 1],
    [["cleanup"], 0],
    [["cleanup", "--confirm"], 0],
    [["setup", `--bogus=${OFFER_CODE}`], 2],
  ];
  let output = "";
  for (const [argv, code, options = {}] of runs) {
    const run = await cli(argv, {
      env,
      fetch: fake.fetch,
      runStore,
      modules,
      ...options,
    });
    assert.equal(run.code, code, `${argv[0]}: ${run.text}`);
    output += run.text;
  }
  secrets.forEach((secret, index) => {
    assert.ok(!output.includes(secret), `value ${index} reached the terminal`);
    assert.ok(!logged.includes(secret), `value ${index} reached a log`);
  });
  assert.ok(
    !output.includes("[redacted]"),
    "the last-resort filter never had anything to hide",
  );
});

test("ops: copy-file --check passes on the committed copy file and writes nothing", async () => {
  const file = new URL("docs/content/page-copy/webinar-campaign.md", ROOT);
  const before = readFileSync(file);
  const run = await cli(["copy-file", "--check"], { env: {}, event: null });
  assert.equal(run.code, 0, run.text);
  assert.match(run.stdout, /matches event\.ts and copy\.ts \(\d+ strings\)/);
  assert.ok(readFileSync(file).equals(before));
});

test("ops: copy-file keeps a hand-written approval only while it names the event, so the next webinar's file never inherits this one's", () => {
  const committed = readFileSync(
    new URL("docs/content/page-copy/webinar-campaign.md", ROOT),
    "utf8",
  ).replace(/\r\n/g, "\n");
  /** The status paragraph: the one after the title. */
  const statusOf = (text) => text.split("\n\n")[1];
  const statusFor = (event, existing) => {
    const built = ops.buildCopyFile({ event, copy: COPY, existing });
    assert.deepEqual(built.problems, []);
    return statusOf(built.text);
  };
  /** The generic approval for one event: it names the ID and says to keep it. */
  const isGeneric = (status, id) => {
    const flat = status.replace(/\s+/g, " ");
    return (
      flat.startsWith(`**STATUS: APPROVED for event \`${id}\`.**`) &&
      flat.includes("keep the event ID in it")
    );
  };
  const written = statusOf(committed);
  assert.match(written, /^\*\*STATUS: APPROVED\b/);
  assert.ok(written.includes(`\`${EVENT.id}\``), "it names its own event");
  assert.ok(!isGeneric(written, EVENT.id), "the committed one is hand-written");
  // The committed event keeps its hand-written approval word for word...
  assert.equal(statusFor(EVENT, committed), written);
  // ... which comes only from the file: without it, the generic text.
  assert.ok(isGeneric(statusFor(EVENT, null), EVENT.id));

  // The next webinar, written over this file: the generic approval for its
  // own ID, nothing of this webinar's date, offer or ID.
  const next = eventFixture({
    id: "webinar-2027-01-15",
    page: { ...EVENT.page, headline: "The next conversation" },
  });
  const inherited = statusFor(next, committed);
  assert.ok(isGeneric(inherited, "webinar-2027-01-15"), inherited);
  for (const words of [EVENT.id, "1 December 2026", "approve all", "Book"]) {
    assert.ok(!inherited.includes(words), `never "${words}": ${inherited}`);
  }

  // Only the event ID as a whole name counts: not its seat tag, a longer ID
  // or no ID at all. A paragraph may run over several lines.
  const handWritten = (names) =>
    `**STATUS: APPROVED — 9 December 2026.** The owner approved these words\nfor ${names} (approve all).`;
  for (const names of [
    `\`${EVENT.id}\``,
    `event ${EVENT.id}.`,
    `${EVENT.id}, ${CAMPAIGN.sessions[0].seatTag}`,
  ]) {
    assert.equal(statusFor(EVENT, handWritten(names)), handWritten(names));
  }
  for (const names of [
    `\`${CAMPAIGN.sessions[0].seatTag}\``,
    `\`${EVENT.id}-0800\``,
    `\`${EVENT.id}x\``,
    `\`webinar-2027-01-15\``,
    "this webinar",
  ]) {
    assert.ok(isGeneric(statusFor(EVENT, handWritten(names)), EVENT.id), names);
  }
  // An event that awaits approval is PROPOSED, whatever the file said.
  assert.match(
    statusFor({ ...EVENT, approved: false }, committed),
    /^\*\*STATUS: PROPOSED\b/,
  );
});

test("ops: the copy file's guide quotes the event's own date and first session time as the {date} and {time} examples", () => {
  const guide = (event) => {
    const built = ops.buildCopyFile({ event, copy: COPY });
    assert.deepEqual(built.problems, []);
    return built.text.replace(/\s+/g, " ");
  };
  const quoted = (date, time) => `\`{date}\` (${date}), \`{time}\` (${time})`;
  assert.ok(
    guide(OPS_EVENT).includes(quoted("“Wednesday 27 January 2027”", "“19:00”")),
  );
  assert.ok(
    guide(
      eventFixture({
        id: "webinar-2027-03-14",
        sessions: [
          { id: "am", time: "0930" },
          { id: "pm", time: "1900" },
        ],
      }),
    ).includes(quoted("“Sunday 14 March 2027”", "“09:30”")),
    "the first session's time",
  );
  assert.ok(
    guide(
      eventFixture({
        id: "webinar-next",
        sessions: [{ id: "main", time: "7pm" }],
      }),
    ).includes(quoted("the session’s date", "its start time")),
    "nothing made up when event.ts does not say",
  );
  // The committed event: the date in its ID and its first session's time,
  // in the generated text and in the committed file alike.
  const [, year, month, day] = /^webinar-(\d{4})-(\d{2})-(\d{2})$/.exec(
    EVENT.id,
  );
  const date = timing.formatLocalDate(
    new Date(Date.UTC(Number(year), Number(month) - 1, Number(day), 10)),
    "Africa/Johannesburg",
  );
  const { time } = EVENT.sessions[0];
  const expected = quoted(
    `“${date}”`,
    `“${time.slice(0, 2)}:${time.slice(2)}”`,
  );
  assert.ok(guide(EVENT).includes(expected), expected);
  const file = readFileSync(
    new URL("docs/content/page-copy/webinar-campaign.md", ROOT),
    "utf8",
  ).replace(/\s+/g, " ");
  assert.ok(file.includes(expected), `the committed copy file: ${expected}`);
});

test("W4 ops: the copy file leaves out an optional word event.ts leaves empty, and refuses an empty needed one", () => {
  const { REQUIRED_PAGE_WORDS } = L("lib/webinar-campaign/manager-model.ts");
  assert.deepEqual(ops.REQUIRED_PAGE_WORDS, REQUIRED_PAGE_WORDS);
  const event = eventFixture({
    page: { ...EVENT.page, subheadline: "", get: [], closingBody: "" },
  });
  const built = ops.buildCopyFile({ event, copy: COPY });
  assert.deepEqual(built.problems, []);
  assert.deepEqual(ops.copyMirrorProblems(built.text, event, COPY), []);
  const listed = [...ops.parseCopyFile(built.text).keys()];
  for (const key of ["page.subheadline", "page.get", "page.closingBody"]) {
    assert.ok(!listed.includes(key), key);
  }
  assert.ok(listed.includes("page.getHeading"));
  for (const key of REQUIRED_PAGE_WORDS) {
    const without = eventFixture({ page: { ...EVENT.page, [key]: "" } });
    assert.deepEqual(
      ops.buildCopyFile({ event: without, copy: COPY }).problems,
      [`page.${key}: a non-empty string is expected`],
    );
  }
});

// The guide in the copy file ("How this file works") says what each word in
// braces stands for (scripts/webinar-campaign.mjs copyFileGuide).
test("the copy file's guide explains every {placeholder} the strings use, and no other", () => {
  const used = new Set();
  for (const strings of Object.values(COPY)) {
    for (const value of Object.values(strings)) {
      for (const match of String(value).matchAll(/\{([a-zA-Z]+)\}/g)) {
        used.add(match[1]);
      }
    }
  }
  assert.ok(used.has("joinUrl") && used.size >= 8, [...used].join(", "));
  const { text } = ops.buildCopyFile({ event: EVENT, copy: COPY });
  const guide = text.slice(
    text.indexOf("**How this file works.**"),
    text.indexOf("## This webinar"),
  );
  assert.deepEqual(
    [...guide.matchAll(/`\{([a-zA-Z]+)\}`/g)].map((match) => match[1]).sort(),
    [...used].sort(),
  );
});

test("ops: config-check and plan name settings and times, never values, with their exit codes", async () => {
  const ok = await cli(["config-check"]);
  assert.equal(ok.code, 0, ok.text);
  assert.match(ok.stdout, /^ {2}BF_WEBINAR_STARTS_AT: set$/m);
  assert.match(ok.stdout, /^ {2}BF_WEBINAR_OFFER_ENDS_AT: not set$/m);
  assert.match(ok.stdout, /config-check: ready/);
  assert.match(ok.stdout, /email plan: 5 emails, no problems/);
  const dormant = await cli(["config-check"], { env: {} });
  assert.equal(dormant.code, 0, "off is a valid state");
  assert.match(dormant.stdout, /config-check: dormant/);
  const invalid = await cli(["config-check"], {
    env: {
      ...OPS_ENV,
      BF_WEBINAR_ZOOM_URL: "https://zoom.us/meeting/register/a",
    },
  });
  assert.equal(invalid.code, 1);
  assert.match(
    invalid.stdout,
    /BF_WEBINAR_ZOOM_URL: must be a shared Zoom joining link/,
  );
  const late = await cli(["config-check"], { now: START_MS });
  assert.equal(late.code, 1);
  assert.match(late.stdout, /- 02: send time has passed/);
  const pending = await cli(["config-check"], {
    event: { ...OPS_EVENT, approved: false },
  });
  assert.equal(pending.code, 1);
  assert.match(pending.stdout, /event facts are pending approval/);
  assert.match(pending.stdout, /Apart from the pending approval/);

  const plan = await cli(["plan"], { env: OFFER_ENV });
  assert.equal(plan.code, 0, plan.text);
  for (const expected of [
    /01 +journey +You’re in: immediately when the tag webinar-2027-01-27-1900 is first added/,
    /02 +campaign +See you tomorrow: Tuesday 26 January 2027 19:00 SAST \(2027-01-26 17:00 UTC\)/,
    /04 +campaign +We’re live: Wednesday 27 January 2027 19:00 SAST \(2027-01-27 17:00 UTC\)/,
    /05 +campaign +Replay and offer: Thursday 28 January 2027 09:00 SAST \(2027-01-28 07:00 UTC\), held until the replay is ready/,
    /07 +campaign +Last day: Wednesday 3 February 2027 09:00 SAST \(2027-02-03 07:00 UTC\)/,
  ]) {
    assert.match(plan.stdout, expected);
  }
  const noOffer = await cli(["plan"]);
  assert.match(noOffer.stdout, /06, 07 +not planned: there is no offer/);
  assert.equal((await cli(["plan"], { env: {} })).code, 1, "nothing to plan");
});

test("ops: the built-in fake self-test passes for the committed event", async () => {
  const run = await cli(["self-test"], { env: {}, event: null });
  assert.equal(run.code, 0, run.text);
  assert.match(run.stdout, /self-test: PASS - \d+ checks/);
  assert.doesNotMatch(run.stdout, /\bFAIL\b/);
  // The committed event is approved, and its launch rehearsal runs at its
  // own date and session time: the only start config.ts accepts.
  assert.doesNotMatch(run.stdout, /approval assumed for the fake only/);
  assert.ok(
    run.stdout.includes(
      `a launch-check rehearsal of the event in the code: ${EVENT.id}, its first session at its own date and time, no offer`,
    ),
    run.text,
  );
  assert.match(
    run.stdout,
    /^ {2}PASS {2}a start setting taken from the event's own date and session time is valid/m,
  );
  // The rehearsals of this round's fixes stay in the self-test (an old
  // programmatic `allowTestTimes: true` can only be reached there).
  for (const check of [
    "Mailchimp's preview text field stays empty (each email carries its own preview line): filled is a warning, a [PENDING placeholder fails",
    "a send time you chose fails launch-check, and passes as a warning only with --allow-test-times naming that email (03, not 02)",
    "03 and 04 must fit their windows whatever --allow-test-times names",
    "02 in the evening before the session passes only with --allow-test-times 02; on the session's own day it fails even with it",
    "an account in another time zone (India): check shows every planned send in that zone too",
    "a bare --allow-test-times (and an old true) is refused with a clear message: it names the emails it applies to",
    "06 and 07 scheduled while no replay is set and 05 is held: a warning a week ahead (launch-check passes), a problem from 24 hours before 06",
    "with the replay set, 06 and 07 still wait for 05; once 05 is scheduled before 06, launch-check passes",
  ]) {
    assert.ok(run.stdout.includes(`\n  PASS  ${check}`), check);
  }
});

test("ops: rehearsal start settings follow the event: the date in its ID at each session's own SAST time", () => {
  const starts = (sessions, id = "webinar-2027-01-27") =>
    ops.eventStartSettings(
      OPS_MODS.timing,
      OPS_MODS.campaign.campaignFor(eventFixture({ id, sessions })),
    );
  assert.deepEqual(starts([{ id: "main", time: "1900" }]), [START]);
  assert.deepEqual(
    starts([
      { id: "am", time: "1000" },
      { id: "pm", time: "1900" },
    ]),
    ["2027-01-27T10:00:00+02:00", START],
  );
  assert.deepEqual(
    starts([
      { id: "pm", time: "1900" },
      { id: "am", time: "1000" },
    ]),
    [START, "2027-01-28T10:00:00+02:00"],
    "a session that would not follow the one before moves to the next day",
  );
  assert.equal(starts([{ id: "main", time: "7pm" }]), null);
  // What it gives is what config.ts accepts.
  const two = OPS_MODS.campaign.campaignFor(
    eventFixture({
      sessions: [
        { id: "am", time: "1000" },
        { id: "pm", time: "1900" },
      ],
    }),
  );
  const [am, pm] = ops.eventStartSettings(OPS_MODS.timing, two);
  assert.equal(
    OPS_MODS.config.readCampaignConfig(
      {
        BF_WEBINAR_STARTS_AT: am,
        BF_WEBINAR_ZOOM_URL: ZOOM,
        BF_WEBINAR_STARTS_AT_PM: pm,
        BF_WEBINAR_ZOOM_URL_PM: ZOOM,
      },
      two,
    ).kind,
    "ready",
  );
});

// ── email templates (docs/content/webinar-emails/) ─────────────────────────

const EMAIL_ENV = { ...BASE_ENV, BF_WEBINAR_REPLAY_URL: REPLAY };
const EMAIL_OFFER_ENV = {
  ...EMAIL_ENV,
  BF_WEBINAR_OFFER_ENDS_AT: OFFER_ENDS,
  BF_WEBINAR_OFFER_CODE: OFFER_CODE,
};
const GREETING = "*|IF:FNAME|*Hello *|FNAME|*,*|ELSE:|*Hello,*|END:IF|*";
const FOOTER_TAGS = [
  "*|UNSUB|*",
  "*|UPDATE_PROFILE|*",
  "*|ARCHIVE|*",
  "*|HTML:LIST_ADDRESS_HTML|*",
];
const BLOCK_MARKER = /<!--\s*(?:END\s+)?IF\b/i;

/** Renders the committed templates with the script's `emails` mode. */
async function renderEmails(env, { event = OPS_EVENT, templates } = {}) {
  const out = mkdtempSync(join(TMP, "emails-"));
  const run = await cli(["emails"], { env, event, emails: out, templates });
  const id = event ? OPS_MODS.campaign.campaignFor(event).id : EVENT.id;
  const dir = join(out, id);
  const files = existsSync(dir) ? readdirSync(dir).sort() : [];
  return {
    run,
    out,
    files,
    pages: files.filter((name) => name.endsWith(".html")),
    read: (name) => readFileSync(join(dir, name), "utf8"),
  };
}

/** Every href and src in an email, with its element (Outlook VML included). */
function emailReferences(html) {
  const found = [];
  for (const tag of html.matchAll(
    /<([a-zA-Z][\w:-]*)\b((?:[^>"']|"[^"]*"|'[^']*')*)>/g,
  )) {
    for (const attribute of tag[2].matchAll(
      /\s(href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi,
    )) {
      found.push({
        element: tag[1].toLowerCase(),
        name: attribute[1].toLowerCase(),
        value: (attribute[2] ?? attribute[3] ?? attribute[4]).replace(
          /&amp;/g,
          "&",
        ),
      });
    }
  }
  return found;
}

const hrefsOf = (html) =>
  emailReferences(html)
    .filter((ref) => ref.name === "href" && ref.element !== "link")
    .map((ref) => ref.value);

/**
 * Clickable links: https://www.bouncing-forward.com pages or a whole
 * Mailchimp merge tag. Images: Mailchimp's CDN only. Stylesheets: Google
 * Fonts only.
 */
function emailLinkProblems(html) {
  const problems = [];
  for (const { element, name, value } of emailReferences(html)) {
    if (name === "src") {
      if (!value.startsWith("https://mcusercontent.com/")) {
        problems.push(`image ${value}`);
      }
    } else if (element === "link") {
      if (!value.startsWith("https://fonts.googleapis.com/")) {
        problems.push(`stylesheet ${value}`);
      }
    } else if (!/^\*\|[A-Z0-9_:]+\|\*$/.test(value)) {
      let url = null;
      try {
        url = new URL(value);
      } catch {
        // not an absolute address: reported below
      }
      if (!url || url.origin !== SITE || url.username || url.hash) {
        problems.push(`link ${value}`);
      }
    }
  }
  return problems;
}

/** Subject and preview per email, from index.md. */
function indexRows(markdown) {
  return markdown
    .split("\n")
    .filter((line) => /^\| 0[1-7]/.test(line))
    .map((line) => {
      const cells = line
        .split(/(?<!\\)\|/)
        .slice(1, -1)
        .map((cell) => cell.trim());
      return { email: cells[0], subject: cells[5], preview: cells[6] };
    });
}

test("emails: with an offer and a code all seven templates render: every placeholder filled, BF links only, the stable join link", async () => {
  // The checker itself can fail: Zoom, a stranger's image, mailto, http.
  assert.equal(
    emailLinkProblems(
      `<a href="${ZOOM}">a</a><img src="https://evil.example/x.png">` +
        '<a href="mailto:info@bouncing-forward.com">b</a>' +
        '<v:roundrect href="http://www.bouncing-forward.com/x"></v:roundrect>',
    ).length,
    4,
  );
  const { run, files, pages, read } = await renderEmails(EMAIL_OFFER_ENV);
  assert.equal(run.code, 0, run.text);
  assert.deepEqual(files, [
    "01.html",
    "02.html",
    "03.html",
    "04.html",
    "05.html",
    "06.html",
    "07.html",
    "index.md",
  ]);
  assert.ok(
    !run.text.includes(OFFER_CODE),
    "the code never reaches the terminal",
  );
  for (const page of pages) {
    const html = read(page);
    const id = page.slice(0, 2);
    assert.ok(!html.includes("{{"), `${page}: every placeholder filled`);
    assert.doesNotMatch(html, BLOCK_MARKER, `${page}: no block markers left`);
    assert.doesNotMatch(html, /<script\b/i, `${page}: no script`);
    assert.deepEqual(emailLinkProblems(html), [], page);
    for (const host of ["zoom.us", "zoom.com", "vercel.app", "youtube.com"]) {
      assert.ok(!html.includes(host), `${page}: never ${host}`);
    }
    assert.ok(html.includes(GREETING), `${page}: the greeting merge tags`);
    for (const tag of FOOTER_TAGS)
      assert.ok(html.includes(tag), `${page}: ${tag}`);
    const hrefs = hrefsOf(html);
    if (["01", "02", "03", "04"].includes(id)) {
      assert.ok(
        hrefs.includes(`${SITE}/conversation/join`),
        `${page}: the stable BF join link`,
      );
      assert.ok(!html.includes(OFFER_CODE), `${page}: no code before 05`);
    } else {
      assert.ok(hrefs.includes(`${SITE}/conversation/replay`), page);
      assert.ok(hrefs.includes(`${SITE}/premium`), `${page}: the offer page`);
      assert.ok(html.includes(OFFER_CODE), `${page}: the code`);
      assert.ok(html.includes("Wednesday 3 February 2027 at 23:59 SAST"), page);
    }
  }
  for (const page of ["01.html", "02.html"]) {
    assert.ok(
      hrefsOf(read(page)).includes(`${SITE}/conversation/calendar.ics`),
      `${page}: the calendar file`,
    );
  }
  assert.ok(read("01.html").includes("Wednesday 27 January 2027"));
  const rows = indexRows(read("index.md"));
  assert.deepEqual(
    rows.map((row) => row.email.slice(0, 2)),
    ["01", "02", "03", "04", "05", "06", "07"],
  );
  for (const row of rows) {
    assert.ok(row.subject && row.preview, `${row.email}: subject and preview`);
    assert.doesNotMatch(`${row.subject} ${row.preview}`, /\{\{|\[\s*pending/i);
  }
  assert.ok(rows[0].subject.includes("Wednesday 27 January 2027"));
});

test("emails: without an offer only 01–05 render, and 05 carries no offer block", async () => {
  const { run, files, pages, read } = await renderEmails(EMAIL_ENV);
  assert.equal(run.code, 0, run.text);
  assert.deepEqual(files, [
    "01.html",
    "02.html",
    "03.html",
    "04.html",
    "05.html",
    "index.md",
  ]);
  for (const page of pages) {
    const html = read(page);
    assert.ok(!html.includes("{{") && !BLOCK_MARKER.test(html), page);
    assert.deepEqual(emailLinkProblems(html), [], page);
  }
  const replay = read("05.html");
  assert.ok(!replay.includes(OPS_EVENT.offer.heading));
  assert.ok(!hrefsOf(replay).includes(`${SITE}/premium`));
  assert.doesNotMatch(
    replay,
    /Your code|Open until|offer on the replay page until/,
  );
  assert.ok(hrefsOf(replay).includes(`${SITE}/conversation/replay`));
  assert.match(read("index.md"), /There is no offer/);
});

test("emails: an offer without a code keeps the offer and drops only the code lines", async () => {
  const { run, files, read } = await renderEmails({
    ...EMAIL_ENV,
    BF_WEBINAR_OFFER_ENDS_AT: OFFER_ENDS,
  });
  assert.equal(run.code, 0, run.text);
  assert.equal(files.length, 8);
  assert.doesNotMatch(
    run.stdout,
    /OFFER_CODE/,
    "no code used outside its block",
  );
  for (const id of ["05", "06", "07"]) {
    const html = read(`${id}.html`);
    assert.ok(html.includes(OPS_EVENT.offer.heading), `${id}: the offer stays`);
    assert.ok(hrefsOf(html).includes(`${SITE}/premium`), id);
    assert.doesNotMatch(html, /Your code|use my code|then enter/i, id);
    assert.ok(!html.includes("{{") && !BLOCK_MARKER.test(html), id);
  }
});

test("W4 emails: without a subheadline 02 drops the line under its headline, and nothing else changes", async () => {
  const withLine = await renderEmails(EMAIL_OFFER_ENV);
  const { run, read } = await renderEmails(EMAIL_OFFER_ENV, {
    event: {
      ...OPS_EVENT,
      page: { ...OPS_EVENT.page, subheadline: "" },
    },
  });
  assert.equal(run.code, 0, run.text);
  const line = (html) =>
    /<p style="margin:10px 0 0;[^>]*>[^<]*<\/p>/.exec(html)?.[0] ?? null;
  const before = withLine.read("02.html");
  const after = read("02.html");
  assert.ok(line(before)?.includes(OPS_EVENT.page.subheadline));
  assert.equal(line(after), null);
  assert.doesNotMatch(after, BLOCK_MARKER);
  assert.doesNotMatch(after, /<p\b[^>]*>\s*<\/p>/, "no empty paragraph");
  const squeeze = (html) => html.replace(/\s+/g, " ");
  assert.equal(
    squeeze(before).replace(`${squeeze(line(before))} `, ""),
    squeeze(after),
  );
  for (const page of ["01", "03", "04", "05", "06", "07"]) {
    assert.equal(read(`${page}.html`), withLine.read(`${page}.html`), page);
  }
});

test("emails: two sessions get their own 01–04 with their own join and calendar links; 05–07 render once", async () => {
  const event = eventFixture({
    offer: OPS_EVENT.offer,
    sessions: [
      { id: "am", time: "1000" },
      { id: "pm", time: "1900" },
    ],
  });
  const { run, files, read } = await renderEmails(
    {
      ...EMAIL_OFFER_ENV,
      BF_WEBINAR_STARTS_AT: "2027-01-27T10:00:00+02:00",
      BF_WEBINAR_STARTS_AT_PM: START,
      BF_WEBINAR_ZOOM_URL_PM: "https://us06web.zoom.us/j/999",
    },
    { event },
  );
  assert.equal(run.code, 0, run.text);
  assert.deepEqual(files, [
    "01-am.html",
    "01-pm.html",
    "02-am.html",
    "02-pm.html",
    "03-am.html",
    "03-pm.html",
    "04-am.html",
    "04-pm.html",
    "05.html",
    "06.html",
    "07.html",
    "index.md",
  ]);
  for (const [session, other, time] of [
    ["am", "pm", "10:00"],
    ["pm", "am", "19:00"],
  ]) {
    for (const id of ["01", "02", "03", "04"]) {
      const page = `${id}-${session}.html`;
      const html = read(page);
      assert.ok(
        hrefsOf(html).includes(`${SITE}/conversation/join?session=${session}`),
        page,
      );
      assert.ok(!html.includes(`session=${other}`), `${page}: its own link`);
      assert.deepEqual(emailLinkProblems(html), [], page);
    }
    assert.ok(
      hrefsOf(read(`01-${session}.html`)).includes(
        `${SITE}/conversation/calendar.ics?session=${session}`,
      ),
    );
    assert.ok(read(`03-${session}.html`).includes(time), `03-${session}`);
  }
});

test("emails: a template that links to Zoom or a Preview, has a script, an unknown placeholder or an open block stops the run and writes nothing", async () => {
  const source = new URL("docs/content/webinar-emails/", ROOT);
  const names = readdirSync(source).filter((name) => /^0[1-7]-/.test(name));
  assert.equal(names.length, 7);
  const breakages = [
    [
      "03-starting-in-one-hour.html",
      (t) => t.replace("{{JOIN_URL}}", ZOOM),
      "meeting (Zoom)",
    ],
    [
      "04-were-live.html",
      (t) =>
        t.replace(
          "{{JOIN_URL}}",
          "https://bf-git-w1.vercel.app/conversation/join",
        ),
      "Preview (vercel.app)",
    ],
    [
      "01-youre-in.html",
      (t) => t.replace("</body>", "<script>alert(1)</script></body>"),
      "<script>",
    ],
    [
      "02-see-you-tomorrow.html",
      (t) => t.replace("{{HEADLINE}}", "{{HEADLINES}}"),
      "unknown placeholder",
    ],
    [
      "07-last-day.html",
      (t) => t.replace("<!-- END IF CODE -->", ""),
      "IF CODE is never closed",
    ],
  ];
  for (const [target, mutate, message] of breakages) {
    const templates = mkdtempSync(join(TMP, "templates-"));
    for (const name of names) {
      const text = readFileSync(new URL(name, source), "utf8");
      writeFileSync(
        join(templates, name),
        name === target ? mutate(text) : text,
      );
    }
    const { run, out } = await renderEmails(EMAIL_OFFER_ENV, { templates });
    assert.equal(run.code, 1, `${target}: ${run.text}`);
    assert.ok(run.stdout.includes(message), `${target}: ${run.text}`);
    assert.deepEqual(readdirSync(out), [], `${target}: nothing written`);
  }
});

test("emails: the committed event renders too, at its own date and time (an event that awaits approval renders a labelled PREVIEW)", async () => {
  // Settings shaped by the committed event itself (sessions, their own date
  // and SAST time, meeting mode), the only ones config.ts's wall-clock rule
  // accepts, so this keeps passing whenever the /webinar skill rewrites
  // event.ts.
  const env = { BF_WEBINAR_REPLAY_URL: REPLAY };
  const starts = ops.eventStartSettings(OPS_MODS.timing, CAMPAIGN);
  CAMPAIGN.sessions.forEach((session, index) => {
    env[session.startsAtSetting] = starts[index];
    env[session.meetingUrlSetting] =
      CAMPAIGN.meetingMode === "registration"
        ? "https://us06web.zoom.us/meeting/register/AbC_123"
        : ZOOM;
  });
  const { run, files, read } = await renderEmails(env, { event: null });
  assert.equal(run.code, 0, run.text);
  assert.equal(EVENT.approved, true);
  assert.doesNotMatch(run.stdout, /PREVIEW/, "the committed event is approved");
  const several = CAMPAIGN.sessions.length > 1;
  const perSession = ["01", "02", "03", "04"].flatMap((id) =>
    several
      ? CAMPAIGN.sessions.map((session) => `${id}-${session.id}.html`)
      : [`${id}.html`],
  );
  assert.deepEqual(files, [...perSession, "05.html", "index.md"].sort());
  // 01 shows the first session's own SAST date and time from event.ts.
  const first = read(
    several ? `01-${CAMPAIGN.sessions[0].id}.html` : "01.html",
  );
  const { time } = EVENT.sessions[0];
  assert.ok(first.includes(`${time.slice(0, 2)}:${time.slice(2)}`), time);
  assert.ok(
    first.includes(
      timing.formatLocalDate(new Date(starts[0]), CAMPAIGN.timeZone),
    ),
  );

  const preview = await renderEmails(EMAIL_ENV, {
    event: { ...OPS_EVENT, approved: false },
  });
  assert.equal(preview.run.code, 0, preview.run.text);
  assert.match(preview.run.stdout, /PREVIEW/);
  assert.equal(preview.pages.length, 5);
});

test("emails: the STATUS line under each template's header never reaches a rendered email; other comments stay", async () => {
  const source = new URL("docs/content/webinar-emails/", ROOT);
  for (const [emailId, name] of Object.entries(ops.TEMPLATE_FILES)) {
    const text = readFileSync(new URL(name, source), "utf8");
    assert.match(
      text,
      /^<!--[\s\S]*?-->\r?\n<!-- STATUS: [^\n]*-->\r?\n/,
      `${name}: the status line sits right under the header`,
    );
    const parsed = ops.parseEmailTemplate(text, emailId);
    assert.deepEqual(parsed.problems, [], name);
    assert.ok(!parsed.body.includes("STATUS:"), name);
    assert.match(parsed.body, /^<!doctype html>/i, name);
  }
  const { run, pages, read } = await renderEmails(EMAIL_OFFER_ENV);
  assert.equal(run.code, 0, run.text);
  assert.equal(pages.length, 7);
  for (const page of pages) {
    const html = read(page);
    assert.doesNotMatch(html, /STATUS:/, page);
    assert.match(html, /^<!doctype html>/i, `${page}: the doctype comes first`);
    assert.ok(
      html.includes("<!-- prettier-ignore -->"),
      `${page}: other comments stay`,
    );
  }
  // The rule on made-up templates: only a STATUS comment right under the
  // header goes, and what follows it on its line stays.
  const head = "<!--\nEMAIL: 03\nSUBJECT: S\nPREVIEW: P\n-->\n";
  const body = (rest) => ops.parseEmailTemplate(`${head}${rest}`, "03").body;
  assert.equal(
    body("<!-- STATUS: APPROVED — 2 December 2026 -->\n<p>x</p>\n"),
    "<p>x</p>\n",
  );
  assert.equal(body("\n<!-- STATUS: X -->\n<p>x</p>\n"), "<p>x</p>\n");
  assert.equal(
    body("<!-- STATUS: X --><p>same line</p>\n"),
    "<p>same line</p>\n",
  );
  assert.equal(
    body("<p>a</p>\n<!-- STATUS: later -->\n"),
    "<p>a</p>\n<!-- STATUS: later -->\n",
  );
  assert.equal(
    body("<!-- prettier-ignore -->\n<!-- STATUS: X -->\n<p>x</p>\n"),
    "<!-- prettier-ignore -->\n<!-- STATUS: X -->\n<p>x</p>\n",
  );
  assert.deepEqual(
    ops.parseEmailTemplate(`${head}<!-- STATUS: X -->\n`, "03").problems,
    ["it has no HTML after the header"],
  );
});

test("ops (Codex W1 #3): the strict draft check needs each email's own destination, as its approved template links to it; a Join now button pointing only at the privacy page fails", async () => {
  // The table follows the approved templates' clickable links.
  const kinds = {
    JOIN_URL: "join",
    CALENDAR_URL: "calendar",
    REPLAY_PAGE_URL: "replay",
  };
  const source = new URL("docs/content/webinar-emails/", ROOT);
  for (const [emailId, name] of Object.entries(ops.TEMPLATE_FILES)) {
    const html = readFileSync(new URL(name, source), "utf8");
    const linked = new Set(
      [...html.matchAll(/<a\b[^>]*\shref="\{\{([A-Z_]+)\}\}"/g)]
        .map((match) => kinds[match[1]])
        .filter(Boolean),
    );
    assert.deepEqual(
      [...linked].sort(),
      [...ops.EMAIL_DESTINATIONS[emailId]].sort(),
      name,
    );
  }

  const calendar = OPS_MODS.calendar();
  const paths = {
    joinPath: calendar.JOIN_PATH,
    calendarPath: calendar.CALENDAR_PATH,
    replayPath: OPS_MODS.routes().REPLAY_PATH,
  };
  const scan = (emailId, html, strict = true) =>
    ops.scanDraftContent(
      { html, plainText: "" },
      ops.contentContext(
        OPS_DEF,
        { emailId, sessionId: null },
        { strict, ...paths },
      ),
    );
  const missing = (findings) =>
    findings.filter((finding) => finding.message.startsWith("no link to"));

  // Every email rendered from its approved template passes as it is.
  const { run, pages, read } = await renderEmails(EMAIL_OFFER_ENV);
  assert.equal(run.code, 0, run.text);
  assert.equal(pages.length, 7);
  for (const page of pages) {
    assert.deepEqual(missing(scan(page.slice(0, 2), read(page))), [], page);
  }

  // Codex's example: launch-check fails it, check warns.
  const hello = "<p>*|IF:FNAME|*Hello *|FNAME|*,*|ELSE:|*Hello,*|END:IF|*</p>";
  const privacyOnly = `${hello}<p><a href="${SITE}/privacy">Join now</a></p>`;
  const noJoin =
    "no link to the stable BF join link (/conversation/join): its join button must point there";
  for (const emailId of ["02", "03", "04"]) {
    assert.ok(
      missing(scan(emailId, privacyOnly)).some(
        (finding) => finding.level === "problem" && finding.message === noJoin,
      ),
      emailId,
    );
  }
  assert.deepEqual(missing(scan("04", privacyOnly, false)), [
    { level: "warning", message: noJoin },
  ]);
  // The address only written out, a join link with a fragment or for
  // another session, or one inside a Mailchimp merge tag does not count.
  for (const body of [
    `${hello}<p><a href="${SITE}/privacy">Join now</a> ${SITE}/conversation/join</p>`,
    `${hello}<p><a href="${SITE}/conversation/join#now">Join now</a></p>`,
    `${hello}<p><a href="${SITE}/conversation/join?session=pm">Join now</a></p>`,
    `${hello}<p><a href="*|ARCHIVE|*">Join now</a></p>`,
  ]) {
    assert.ok(
      missing(scan("04", body)).some((finding) => finding.message === noJoin),
      body,
    );
  }
  // 02 needs the calendar file too; 05, 06 and 07 the replay page.
  const joinOnly = `${hello}<p><a href="${SITE}/conversation/join">Join now</a></p>`;
  assert.deepEqual(scan("04", joinOnly), []);
  assert.deepEqual(
    missing(scan("02", joinOnly)).map((finding) => finding.message),
    [
      "no link to the BF calendar file (/conversation/calendar.ics): its calendar link must point there",
    ],
  );
  for (const emailId of ["05", "06", "07"]) {
    assert.deepEqual(
      missing(scan(emailId, joinOnly)).map((finding) => finding.message),
      [
        "no link to the BF replay page (/conversation/replay): its replay link must point there",
      ],
      emailId,
    );
    assert.deepEqual(
      missing(
        scan(
          emailId,
          `${hello}<p><a href="${SITE}/conversation/replay">Watch</a></p>`,
        ),
      ),
      [],
      emailId,
    );
  }
  // A draft nobody has filled in yet is reported as empty, not as missing
  // links.
  assert.deepEqual(missing(scan("04", "")), []);
});

test("ops (Codex W1 round 3 #2): only a link a reader can click counts as an email's destination: not one inside a comment, a hidden part, the head, a style or template block, nor one with nothing to click", async () => {
  const calendar = OPS_MODS.calendar();
  const paths = {
    joinPath: calendar.JOIN_PATH,
    calendarPath: calendar.CALENDAR_PATH,
    replayPath: OPS_MODS.routes().REPLAY_PATH,
  };
  const scan = (emailId, html, strict = true) =>
    ops.scanDraftContent(
      { html, plainText: "" },
      ops.contentContext(
        OPS_DEF,
        { emailId, sessionId: null },
        { strict, ...paths },
      ),
    );
  const noJoin =
    "no link to the stable BF join link (/conversation/join): its join button must point there";
  const missesJoin = (findings, level) =>
    findings.some(
      (finding) => finding.level === level && finding.message === noJoin,
    );
  const hello = "<p>*|IF:FNAME|*Hello *|FNAME|*,*|ELSE:|*Hello,*|END:IF|*</p>";
  const join = `${SITE}/conversation/join`;
  const privacyButton = `<p><a href="${SITE}/privacy">Join now</a></p>`;

  // Codex's case: 04's visible "Join now" button leads to the privacy page,
  // and the right join link sits only inside an ordinary HTML comment.
  const commented = `${hello}${privacyButton}<!-- <p><a href="${join}">Join now</a></p> -->`;
  assert.ok(missesJoin(scan("04", commented), "problem"), "launch-check");
  assert.ok(missesJoin(scan("04", commented, false), "warning"), "check");

  // Nor anywhere else a reader cannot click it.
  for (const [name, part] of [
    [
      "an Outlook-only block",
      `<!--[if mso]><p><a href="${join}">Join now</a></p><![endif]-->`,
    ],
    ["a comment left open", `<!-- <p><a href="${join}">Join now</a></p>`],
    [
      "display:none",
      `<div style="display:none"><p><a href="${join}">Join now</a></p></div>`,
    ],
    [
      "DISPLAY: none !important after other rules",
      `<table><tr><td style="color:#0d2741; DISPLAY: none !important"><a href="${join}">Join now</a></td></tr></table>`,
    ],
    [
      "visibility:hidden on the link itself",
      `<p><a href="${join}" style="visibility:hidden">Join now</a></p>`,
    ],
    ["the hidden attribute", `<p hidden><a href="${join}">Join now</a></p>`],
    [
      "a hidden part holding elements of the same name",
      `<div style="display:none"><div>Before</div><p><a href="${join}">Join now</a></p></div>`,
    ],
    [
      "a hidden part never closed",
      `<div style="display:none"><p>Hidden</p><p><a href="${join}">Join now</a></p>`,
    ],
    ["the head", `<head><a href="${join}">Join now</a></head>`],
    ["a style block", `<style>/* <a href="${join}">Join now</a> */</style>`],
    ["a template", `<template><a href="${join}">Join now</a></template>`],
    ["an empty link", `<p><a href="${join}"></a></p>`],
    [
      "a link with only spaces and invisible marks",
      `<p><a href="${join}"> &nbsp;&zwnj;&#847; *|FNAME|* </a></p>`,
    ],
    // Each zero-width mark alone, by its HTML name (in the case HTML gives
    // it) or by number: a browser draws nothing, so there is nothing to click.
    ...[
      "&ZeroWidthSpace;",
      "&NegativeVeryThinSpace;",
      "&NegativeThinSpace;",
      "&NegativeMediumSpace;",
      "&NegativeThickSpace;",
      "&NoBreak;",
      "&ApplyFunction;",
      "&af;",
      "&InvisibleTimes;",
      "&it;",
      "&InvisibleComma;",
      "&ic;",
      "&#x180E;",
      "&#x2061;",
      "&#x2062;",
      "&#x2063;",
      "&#x2064;",
    ].map((mark) => [
      `a link with only ${mark}`,
      `<p><a href="${join}">${mark}</a></p>`,
    ]),
    [
      "a link whose words are hidden",
      `<p><a href="${join}"><span style="display:none">Join now</span></a></p>`,
    ],
    [
      "a hidden part left open inside a link",
      `<a href="${SITE}/privacy">Read more<div style="display:none">More</a><a href="${join}">Join now</a></div>`,
    ],
    [
      "links inside a hidden part inside a link",
      `<a href="${SITE}/privacy">Read more<div style="display:none"><a href="${SITE}/terms">Terms</a><a href="${join}">Join now</a></div></a>`,
    ],
    [
      "the join address only inside another attribute",
      `<p><a title=' href="${join}"' href="${SITE}/privacy">Open</a></p>`,
    ],
    // An image map's <area> never counts, even in a map an image names: a
    // reader can click one only over that image, and no approved email has
    // an image map, so the check does not follow one (the safe side).
    ["an image map's area on its own", `<area href="${join}">`],
    [
      "an area in a map no image uses",
      `<map name="m"><area shape="rect" coords="0,0,200,40" href="${join}"></map>`,
    ],
    [
      "an area in a map an image uses",
      `<img src="https://mcusercontent.com/x.png" usemap="#m" width="200" height="40" alt="Join"><map name="m"><area shape="rect" coords="0,0,200,40" href="${join}"></map>`,
    ],
  ]) {
    const body = `${hello}${privacyButton}${part}`;
    assert.ok(missesJoin(scan("04", body), "problem"), name);
    assert.ok(missesJoin(scan("04", body, false), "warning"), name);
  }

  // A link a reader can click still counts: the button between
  // <!--[if !mso]><!--> and <!--<![endif]--> (Outlook for Windows shows the
  // VML button instead, so mso-hide:all does not hide it), an image link,
  // a link after a hidden preheader, a hidden image or a style rule that
  // merely says "hidden", and a mark's name in a case HTML does not define
  // (names are case-sensitive), which a browser shows as text.
  for (const [name, part] of [
    [
      "between <!--[if !mso]><!--> and <!--<![endif]-->",
      `<!--[if mso]><v:roundrect href="${join}"><center>Join</center></v:roundrect><![endif]--><!--[if !mso]><!--><a href="${join}" style="display:block;mso-hide:all;">Join the conversation →</a><!--<![endif]-->`,
    ],
    [
      "an image link",
      `<a href="${join}"><img src="https://mcusercontent.com/x.png" alt="Join"></a>`,
    ],
    [
      "after a hidden preheader",
      `<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;" aria-hidden="true">Preview line</div><a href="${join}">Join now</a>`,
    ],
    [
      "after a hidden image",
      `<img src="https://mcusercontent.com/x.png" style="display:none"><a href="${join}">Join now</a>`,
    ],
    [
      "inside overflow: hidden and aria-hidden",
      `<div style="overflow: hidden " aria-hidden="true"><a href="${join}">Join now</a></div>`,
    ],
    [
      "&zerowidthspace; shown as text",
      `<a href="${join}">&zerowidthspace;</a>`,
    ],
    ["&ZWNJ; shown as text", `<a href="${join}">&ZWNJ;</a>`],
  ]) {
    assert.deepEqual(scan("04", `${hello}${part}`), [], name);
  }

  // Every email rendered from its approved template still passes the strict
  // check with no finding at all.
  const { run, pages, read } = await renderEmails(EMAIL_OFFER_ENV);
  assert.equal(run.code, 0, run.text);
  assert.equal(pages.length, 7);
  for (const page of pages) {
    assert.deepEqual(scan(page.slice(0, 2), read(page)), [], page);
  }

  // The reviewers' case: 04 as rendered, both its join buttons (the web one
  // and its Outlook twin) pointing at the privacy page, and the join link
  // only in an image map's <area>, which a browser gives no box to click.
  const spot = "Late arrivals are welcome.</p>";
  const page04 = read(pages.find((name) => name.startsWith("04")));
  assert.ok(page04.includes(spot));
  const areaOnly = page04
    .replaceAll(`href="${join}"`, `href="${SITE}/privacy"`)
    .replace(spot, `${spot}<area href="${join}">`);
  assert.deepEqual(scan("04", areaOnly), [
    { level: "problem", message: noJoin },
  ]);
  assert.deepEqual(scan("04", areaOnly, false), [
    { level: "warning", message: noJoin },
  ]);
});

test("ops (Codex W1 round 3 #2) markup is read as a browser reads it, so a link a browser drops or hides does not count: one dropped quote before an approved email's calendar or replay link, an end tag a browser ignores inside a hidden part, an empty link left open in a table cell", async () => {
  const calendar = OPS_MODS.calendar();
  const paths = {
    joinPath: calendar.JOIN_PATH,
    calendarPath: calendar.CALENDAR_PATH,
    replayPath: OPS_MODS.routes().REPLAY_PATH,
  };
  const scan = (emailId, html, strict = true) =>
    ops.scanDraftContent(
      { html, plainText: "" },
      ops.contentContext(
        OPS_DEF,
        { emailId, sessionId: null },
        { strict, ...paths },
      ),
    );
  const noJoin =
    "no link to the stable BF join link (/conversation/join): its join button must point there";
  const noCalendar =
    "no link to the BF calendar file (/conversation/calendar.ics): its calendar link must point there";
  const noReplay =
    "no link to the BF replay page (/conversation/replay): its replay link must point there";
  /** Exactly this one destination missing: a problem, or a warning in check. */
  const missesOnly = (emailId, html, message, label) => {
    assert.deepEqual(
      scan(emailId, html),
      [{ level: "problem", message }],
      label,
    );
    assert.deepEqual(
      scan(emailId, html, false),
      [{ level: "warning", message }],
      label,
    );
  };

  // One closing quote dropped from the last attribute of the tag just before
  // the destination link: a browser reads that link's tag as part of the
  // value, up to the link's own opening quote, so the link is gone and its
  // words show as plain text.
  const { run, pages, read } = await renderEmails(EMAIL_OFFER_ENV);
  assert.equal(run.code, 0, run.text);
  const page = (emailId) =>
    read(pages.find((name) => name.startsWith(emailId)));
  const dropQuote = (html, marker, element) => {
    const link = html.indexOf(marker);
    const start = html.lastIndexOf(`<${element} `, link);
    const end = html.indexOf('">', start);
    assert.ok(start > 0 && end > start && end < link, marker);
    return html.slice(0, end) + html.slice(end + 1);
  };
  for (const [emailId, path, element, message] of [
    ["01", "/conversation/calendar.ics", "td", noCalendar],
    ["02", "/conversation/calendar.ics", "td", noCalendar],
    ["06", "/conversation/replay", "p", noReplay],
    ["07", "/conversation/replay", "p", noReplay],
  ]) {
    const html = page(emailId);
    assert.deepEqual(scan(emailId, html), [], `${emailId} as rendered`);
    const broken = dropQuote(html, `href="${SITE}${path}"`, element);
    missesOnly(emailId, broken, message, `${emailId}: one dropped quote`);
  }

  // After a "Join now" button that points at the privacy page.
  const hello = "<p>*|IF:FNAME|*Hello *|FNAME|*,*|ELSE:|*Hello,*|END:IF|*</p>";
  const join = `${SITE}/conversation/join`;
  const privacyButton = `<p><a href="${SITE}/privacy">Join now</a></p>`;
  for (const [name, part] of [
    [
      "a stray </div> inside a table cell, which a browser ignores, so the part still hides the link",
      `<div style="display:none"><table><tr><td></div><a href="${join}">Join now</a></td></tr></table></div>`,
    ],
    [
      "a </span> while a <div> opened inside it is still open, which a browser ignores",
      `<span style="display:none"><div></span><a href="${join}">Join now</a></div></span>`,
    ],
    [
      "an empty link left open in a table cell, which the cell's end closes before the next cell's words",
      `<table><tr><td><a href="${join}"></td><td>Join now</td></tr></table>`,
    ],
    [
      "a quote never closed, so its tag never ends: a browser drops it and everything after it",
      `<p class="x><a href=${join}>Join now</a></p>`,
    ],
  ]) {
    missesOnly("04", `${hello}${privacyButton}${part}`, noJoin, name);
  }

  // A link a browser does show still counts.
  for (const [name, part] of [
    [
      "a table inside a link",
      `<a href="${join}"><table><tr><td>Join now</td></tr></table></a>`,
    ],
    [
      "a link left open at its cell's end, after its words",
      `<table><tr><td><a href="${join}">Join now</td></tr></table>`,
    ],
    [
      "after a hidden part whose own table closed inside it",
      `<div style="display:none"><table><tr><td>Hidden</td></tr></table></div><a href="${join}">Join now</a>`,
    ],
    [
      "a quote inside an unquoted value, which is a plain character there",
      `<a data-note=it"s href="${join}">Join now</a>`,
    ],
  ]) {
    assert.deepEqual(scan("04", `${hello}${part}`), [], name);
  }
});

test("ops (Codex W1 round 3 #2) Outlook for Windows shows the VML button instead of the web one: its link is checked like any other, and it must reach the email's destination too", async () => {
  const calendar = OPS_MODS.calendar();
  const paths = {
    joinPath: calendar.JOIN_PATH,
    calendarPath: calendar.CALENDAR_PATH,
    replayPath: OPS_MODS.routes().REPLAY_PATH,
  };
  const scan = (emailId, html, strict = true) =>
    ops.scanDraftContent(
      { html, plainText: "" },
      ops.contentContext(
        OPS_DEF,
        { emailId, sessionId: null },
        { strict, ...paths },
      ),
    );
  const outlookJoin =
    "no link to the stable BF join link (/conversation/join) in Outlook for Windows: its Outlook (VML) button must point there too";
  const outlookCalendar =
    "no link to the BF calendar file (/conversation/calendar.ics) in Outlook for Windows: its Outlook (VML) link must point there too";
  const outlookReplay =
    "no link to the BF replay page (/conversation/replay) in Outlook for Windows: its Outlook (VML) button must point there too";

  // The reviewers' case: in the rendered 01, 03, 04 and 05 only the VML
  // button's address changes; the web button still points the right way.
  const { run, pages, read } = await renderEmails(EMAIL_OFFER_ENV);
  assert.equal(run.code, 0, run.text);
  const page = (emailId) =>
    read(pages.find((name) => name.startsWith(emailId)));
  const VML_HREF = /(<v:roundrect\b[^>]*\shref=")([^"]*)(")/;
  for (const [emailId, missing] of [
    ["01", outlookJoin],
    ["03", outlookJoin],
    ["04", outlookJoin],
    ["05", outlookReplay],
  ]) {
    const html = page(emailId);
    assert.match(html, VML_HREF, emailId);
    for (const [target, problem] of [
      [`${SITE}/privacy`, null],
      [`${SITE}/webinar`, "a link to the ended October page (/webinar)"],
      ["https://example.com/join", "a link to another site (example.com)"],
      [
        "http://www.bouncing-forward.com/conversation/join",
        "an http:// link: use https://",
      ],
    ]) {
      const label = `${emailId}: the VML button points at ${target}`;
      const drifted = html.replace(VML_HREF, `$1${target}$3`);
      const bad = problem ? [{ level: "problem", message: problem }] : [];
      assert.deepEqual(
        scan(emailId, drifted),
        [...bad, { level: "problem", message: missing }],
        label,
      );
      assert.deepEqual(
        scan(emailId, drifted, false),
        [...bad, { level: "warning", message: missing }],
        `${label} (check)`,
      );
    }
  }
  // A link Outlook hides with mso-hide:all and nothing in its place: 01's
  // calendar link.
  const calendarLink = `href="${SITE}/conversation/calendar.ics" target="_blank" style="`;
  assert.ok(page("01").includes(calendarLink));
  assert.deepEqual(
    scan(
      "01",
      page("01").replace(calendarLink, `${calendarLink}mso-hide:all;`),
    ),
    [{ level: "problem", message: outlookCalendar }],
  );

  const hello = "<p>*|IF:FNAME|*Hello *|FNAME|*,*|ELSE:|*Hello,*|END:IF|*</p>";
  const join = `${SITE}/conversation/join`;
  const webButton = `<a href="${join}" style="display:block;mso-hide:all;">Join the conversation →</a>`;
  // Outlook reads <!--[if mso]> blocks and skips <!--[if !mso]> ones.
  for (const [name, part] of [
    [
      "a web button only Outlook skips",
      `<!--[if !mso]><!-->${webButton}<!--<![endif]-->`,
    ],
    ["a web button only Outlook hides", webButton],
    [
      "an Outlook button inside a block for other clients",
      `<!--[if IE]><v:roundrect href="${join}"><center>Join</center></v:roundrect><![endif]-->${webButton}`,
    ],
  ]) {
    assert.deepEqual(
      scan("04", `${hello}${part}`),
      [{ level: "problem", message: outlookJoin }],
      name,
    );
  }
  for (const [name, part] of [
    [
      "a VML button in <!--[if gte mso 9]>",
      `<!--[if gte mso 9]><v:roundrect href="${join}"><w:anchorlock/><center>Join</center></v:roundrect><![endif]-->${webButton}`,
    ],
    [
      "a plain link in <!--[if mso]>",
      `<!--[if mso]><a href="${join}">Join the conversation →</a><![endif]-->${webButton}`,
    ],
    ["a link every reader sees", `<p><a href="${join}">Join now</a></p>`],
  ]) {
    assert.deepEqual(scan("04", `${hello}${part}`), [], name);
  }
});

test("ops (Codex W1 round 3 #2) a link's address is trimmed only as a browser trims it: a no-break space or a BOM at either end stays in it, so the button leads to another page and the email has no link to its destination; spaces, tabs and line breaks are dropped and still pass", async () => {
  const calendar = OPS_MODS.calendar();
  const paths = {
    joinPath: calendar.JOIN_PATH,
    calendarPath: calendar.CALENDAR_PATH,
    replayPath: OPS_MODS.routes().REPLAY_PATH,
  };
  const scan = (emailId, html, strict = true) =>
    ops.scanDraftContent(
      { html, plainText: "" },
      ops.contentContext(
        OPS_DEF,
        { emailId, sessionId: null },
        { strict, ...paths },
      ),
    );
  // Not `join`: this test also needs node:path's join.
  const joinUrl = `${SITE}/conversation/join`;
  const notJoin =
    "a joining link that is not the stable BF join link (/conversation/join)";
  const notAddress = "a link that is not a full https:// address";
  const noJoin =
    "no link to the stable BF join link (/conversation/join): its join button must point there";
  /** launch-check's findings, then check's, where the missing link warns. */
  const expectFindings = (emailId, html, problems, missing, label) => {
    const asProblems = problems.map((message) => ({
      level: "problem",
      message,
    }));
    assert.deepEqual(
      scan(emailId, html),
      [...asProblems, { level: "problem", message: missing }],
      label,
    );
    assert.deepEqual(
      scan(emailId, html, false),
      [...asProblems, { level: "warning", message: missing }],
      `${label} (check)`,
    );
  };

  const { run, pages, read } = await renderEmails(EMAIL_OFFER_ENV);
  assert.equal(run.code, 0, run.text);
  const page = (emailId) =>
    read(pages.find((name) => name.startsWith(emailId)));
  /** Every link to `url` (the web button and its Outlook twin) changed. */
  const around = (html, url, before, after) => {
    assert.ok(html.includes(`href="${url}"`), url);
    return html.replaceAll(`href="${url}"`, `href="${before}${url}${after}"`);
  };

  // The reviewers' case: a browser keeps these at the end or the start of
  // 04's join address, so its join button (web and Outlook) opens
  // /conversation/join%C2%A0 and the like, which is another page, or
  // nothing at all. A no-break space at the end is what pasting an address
  // from formatted text can leave.
  for (const [label, before, after, problem] of [
    ["&nbsp; at the end", "", "&nbsp;", notJoin],
    ["a no-break space typed at the end", "", "\u{a0}", notJoin],
    ["&#160; at the end", "", "&#160;", notJoin],
    ["an ideographic space at the end", "", "\u{3000}", notJoin],
    ["&#x2009; (a thin space) at the end", "", "&#x2009;", notJoin],
    ["a line separator (U+2028) at the end", "", "\u{2028}", notJoin],
    ["a BOM at the start", "\u{feff}", "", notAddress],
    ["&nbsp; at the start", "&nbsp;", "", notAddress],
  ]) {
    expectFindings(
      "04",
      around(page("04"), joinUrl, before, after),
      [problem],
      noJoin,
      `04: ${label}`,
    );
  }
  // A NUL at the end: the HTML tokenizer turns it into U+FFFD (readTag), so
  // the button opens /conversation/join%EF%BF%BD. The links list, read by
  // pattern, drops it as a URL parser would, so only the missing link shows.
  expectFindings(
    "04",
    around(page("04"), joinUrl, "", "\u{0}"),
    [],
    noJoin,
    "04: a NUL at the end",
  );
  // The calendar file and the replay page too.
  expectFindings(
    "02",
    around(page("02"), `${SITE}/conversation/calendar.ics`, "", "&nbsp;"),
    [
      "a calendar link that is not the BF calendar file (/conversation/calendar.ics)",
    ],
    "no link to the BF calendar file (/conversation/calendar.ics): its calendar link must point there",
    "02: &nbsp; at the end of the calendar link",
  );
  expectFindings(
    "05",
    around(page("05"), `${SITE}/conversation/replay`, "", "&nbsp;"),
    [],
    "no link to the BF replay page (/conversation/replay): its replay link must point there",
    "05: &nbsp; at the end of the replay link",
  );

  // A browser drops spaces, tabs and line breaks at either end, and tabs
  // and line breaks anywhere, so these still reach the join page and pass.
  for (const [label, html] of [
    ["a space at the end", around(page("04"), joinUrl, "", " ")],
    ["spaces at both ends", around(page("04"), joinUrl, "  ", "  ")],
    ["&#32; at the end", around(page("04"), joinUrl, "", "&#32;")],
    ["a tab at the end", around(page("04"), joinUrl, "", "\t")],
    ["a line break at the end", around(page("04"), joinUrl, "", "\n")],
    ["&#10; at the end", around(page("04"), joinUrl, "", "&#10;")],
    ["&#9; at the start", around(page("04"), joinUrl, "&#9;", "")],
    [
      "a line break inside the address",
      page("04").replaceAll(
        `href="${joinUrl}"`,
        `href="${SITE}/conversation/\njoin"`,
      ),
    ],
  ]) {
    assert.deepEqual(scan("04", html), [], `04: ${label}`);
  }

  // `emails` refuses such a template too: its link check trims the same way.
  const source = new URL("docs/content/webinar-emails/", ROOT);
  const templates = mkdtempSync(join(TMP, "templates-"));
  for (const name of readdirSync(source).filter((file) =>
    /^0[1-7]-/.test(file),
  )) {
    const text = readFileSync(new URL(name, source), "utf8");
    writeFileSync(
      join(templates, name),
      name.startsWith("04-")
        ? text.replaceAll('href="{{JOIN_URL}}"', 'href="{{JOIN_URL}}&nbsp;"')
        : text,
    );
  }
  const refused = await renderEmails(EMAIL_OFFER_ENV, { templates });
  assert.equal(refused.run.code, 1, refused.run.text);
  assert.ok(refused.run.stdout.includes(notJoin), refused.run.text);
  assert.deepEqual(readdirSync(refused.out), [], "nothing written");
});

test("emails: the footer is #65717a (WCAG AA on white), never the launch email's fainter #7a858d", async () => {
  /** The colours from the footer's name line to the end of its cell. */
  const footerColours = (html, label) => {
    const start = html.indexOf(">Bouncing Forward</p>");
    assert.ok(start > 0, `${label}: the footer starts with the name`);
    const footer = html.slice(start, html.indexOf("</td>", start));
    return [...footer.matchAll(/color:\s*(#[0-9a-fA-F]{3,6})/g)].map((match) =>
      match[1].toLowerCase(),
    );
  };
  const source = new URL("docs/content/webinar-emails/", ROOT);
  for (const name of Object.values(ops.TEMPLATE_FILES)) {
    const html = readFileSync(new URL(name, source), "utf8");
    assert.doesNotMatch(html, /#7a858d/i, name);
    const colours = footerColours(html, name);
    assert.ok(colours.length >= 4, `${name}: ${colours.join(", ")}`);
    assert.deepEqual([...new Set(colours)], ["#65717a"], name);
    assert.match(
      html,
      /<p [^>]*color:#65717a;[^>]*>You’re receiving this email because you saved a seat for a Bouncing Forward webinar\.<\/p>/,
      `${name}: the reason line`,
    );
  }
  const { run, pages, read } = await renderEmails(EMAIL_OFFER_ENV);
  assert.equal(run.code, 0, run.text);
  for (const page of pages) {
    const html = read(page);
    assert.doesNotMatch(html, /#7a858d/i, page);
    assert.deepEqual(
      [...new Set(footerColours(html, page))],
      ["#65717a"],
      page,
    );
  }
});

test("emails: index.md names the sender and the one preview-text rule (leave Mailchimp's field empty), and every email carries its own preview line", async () => {
  const sender =
    "- From: Bouncing Forward <info@bouncing-forward.com>, reply-to info@bouncing-forward.com";
  const preview =
    "- Leave Mailchimp’s preview text field empty: each email already carries its preview line.";
  for (const [label, env] of [
    ["with an offer", EMAIL_OFFER_ENV],
    ["without an offer", EMAIL_ENV],
  ]) {
    const { run, files, read } = await renderEmails(env);
    assert.equal(run.code, 0, `${label}: ${run.text}`);
    const index = read("index.md");
    const indexLines = index.split("\n");
    assert.equal(
      indexLines.filter((line) => line === sender).length,
      1,
      `${label}: the sender, once`,
    );
    assert.equal(
      indexLines.filter((line) => line === preview).length,
      1,
      `${label}: the preview rule, once`,
    );
    assert.ok(
      index.indexOf(sender) < index.indexOf("| Email |"),
      `${label}: above the table`,
    );
    assert.match(
      index,
      /Mailchimp schedules in its account’s time zone: if that is not SAST, convert each time, or read `check`, which shows every planned time in the account’s zone too\./,
    );
    assert.doesNotMatch(index, /\[\s*pending/i, label);
    // The rule holds: each email's hidden first line is its preview.
    const rows = indexRows(index);
    assert.equal(rows.length, files.length - 1, label);
    for (const row of rows) {
      const html = read(`${row.email.slice(0, 2)}.html`);
      assert.ok(
        html.includes(
          `<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;color:#f1f5f7;" aria-hidden="true">${row.preview}`,
        ),
        `${label}: ${row.email} carries its preview "${row.preview}"`,
      );
    }
  }
});

test("emails: 01's last checklist item says the session is recorded and only the host appears in the replay, with the event's host filled in", async () => {
  /** The checklist under "A few things before we meet", as plain text. */
  const checklist = (html) => {
    const start = html.indexOf('mc:edit="prepare"');
    assert.ok(start > 0, "the checklist block");
    const block = html.slice(start, html.indexOf("</td>", start));
    assert.match(block, />A few things before we meet<\/h2>/);
    return [...block.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/g)].map((match) =>
      match[1].replace(/<[^>]+>/g, ""),
    );
  };
  const template = readFileSync(
    new URL("docs/content/webinar-emails/01-youre-in.html", ROOT),
    "utf8",
  );
  const items = checklist(template);
  assert.equal(items.length, 5, items.join(" | "));
  assert.equal(
    items[items.length - 1],
    "The session is recorded for the replay. Questions are typed in the chat and {{HOST}} reads them out, so only {{HOST}} appears in the replay.",
  );
  // Rendered, it carries the event's host. (W4: the landing page's form no
  // longer says it, so this standard email is where a registrant reads it.)
  for (const [label, event] of [
    ["the fixture event", OPS_EVENT],
    [
      "another host",
      eventFixture({ page: { ...EVENT.page, host: "Sam Rivers" } }),
    ],
  ]) {
    const { run, read } = await renderEmails(EMAIL_ENV, { event });
    assert.equal(run.code, 0, `${label}: ${run.text}`);
    const rendered = checklist(read("01.html"));
    assert.equal(
      rendered[rendered.length - 1],
      `The session is recorded for the replay. Questions are typed in the chat and ${event.page.host} reads them out, so only ${event.page.host} appears in the replay.`,
      label,
    );
  }
});

// ── the sprint's verification list: states, sessions, refusals, consent ────

const TWO_SESSIONS = [
  { id: "am", time: "1000" },
  { id: "pm", time: "1900" },
];
const TWO_DEF = campaignFor({ ...EVENT_FX, sessions: TWO_SESSIONS });
const AM_START = "2027-01-27T10:00:00+02:00";
const AM_MS = Date.parse(AM_START);
const PM_ZOOM = "https://us06web.zoom.us/j/999";
const TWO_ENV = {
  BF_WEBINAR_STARTS_AT: AM_START,
  BF_WEBINAR_ZOOM_URL: ZOOM,
  BF_WEBINAR_STARTS_AT_PM: START,
  BF_WEBINAR_ZOOM_URL_PM: PM_ZOOM,
};

/** One POST to the API with full control over its headers and body. */
function signUpRequest(payload, { headers = {}, drop = [], raw } = {}) {
  const all = {
    host: "localhost:3000",
    origin: "http://localhost:3000",
    "content-type": "application/json",
    "x-real-ip": "203.0.113.30",
    ...headers,
  };
  for (const name of drop) delete all[name];
  return new Request("http://localhost:3000/api/conversation", {
    method: "POST",
    headers: all,
    body: raw ?? JSON.stringify(payload),
  });
}

const OPEN_MS = START_MS - 3_600_000;

/** A complete, valid seat body whose first name holds one byte (0xFF) that is not UTF-8. */
function notUtf8Seat() {
  const bytes = Buffer.from(JSON.stringify({ ...SEAT, first_name: "Ann~" }));
  bytes[bytes.indexOf("~")] = 0xff;
  return new Uint8Array(bytes);
}

test("WB-002 a missing meeting link or second-session setting is refused by name; invalid and dormant pages stay neutral", () => {
  const noLink = config.readCampaignConfig(
    { BF_WEBINAR_STARTS_AT: START },
    DEF,
  );
  assert.equal(noLink.kind, "invalid");
  assert.ok(
    noLink.problems.some((p) => p.startsWith("BF_WEBINAR_ZOOM_URL: missing")),
    noLink.problems.join(" | "),
  );
  const half = config.readCampaignConfig(
    { BF_WEBINAR_STARTS_AT: AM_START, BF_WEBINAR_ZOOM_URL: ZOOM },
    TWO_DEF,
  );
  assert.equal(half.kind, "invalid");
  const text = half.problems.join(" | ");
  assert.ok(
    text.includes("BF_WEBINAR_STARTS_AT_PM") &&
      text.includes("BF_WEBINAR_ZOOM_URL_PM"),
    text,
  );
  const swapped = config.readCampaignConfig(
    {
      ...TWO_ENV,
      BF_WEBINAR_STARTS_AT: START,
      BF_WEBINAR_STARTS_AT_PM: AM_START,
    },
    TWO_DEF,
  );
  assert.equal(swapped.kind, "invalid");
  assert.ok(
    swapped.problems.some((p) => p.includes("start after the previous")),
  );

  const invalid = config.readCampaignConfig(
    { ...BASE_ENV, BF_WEBINAR_ZOOM_URL: "nope" },
    DEF,
  );
  const dormant = { kind: "dormant" };
  const input = { now: at(OPEN_MS), siteUrl: SITE, event: EVENT_FX };
  assert.deepEqual(view.buildLandingView(invalid, input), {
    kind: "unavailable",
  });
  assert.deepEqual(view.buildReplayView(invalid, input), {
    kind: "unavailable",
  });
  assert.deepEqual(view.buildReplayView(dormant, input), { kind: "dormant" });
  for (const state of [
    dormant,
    invalid,
    config.readCampaignConfig(BASE_ENV, DEF),
  ]) {
    const noindex = { index: false, follow: false };
    assert.deepEqual(view.landingMetadata(state, EVENT_FX).robots, noindex);
    assert.deepEqual(view.replayMetadata(state).robots, noindex);
  }
  const deps = {
    env: { ...BASE_ENV, BF_WEBINAR_ZOOM_URL: "nope" },
    definition: DEF,
    now: () => at(OPEN_MS),
    siteUrl: SITE,
  };
  assert.equal(
    routes.handleCalendar(get("/conversation/calendar.ics"), deps).status,
    503,
  );
});

test("WB-005/006 two sessions: each joining link and calendar file follows its own session", async () => {
  const before = AM_MS - 3_600_000;
  const deps = (ms) => ({
    env: TWO_ENV,
    definition: TWO_DEF,
    now: () => at(ms),
    siteUrl: SITE,
  });
  const join = (path, ms = before) => routes.handleJoin(get(path), deps(ms));
  assert.equal(
    join("/conversation/join?session=am").headers.get("location"),
    ZOOM,
  );
  assert.equal(
    join("/conversation/join?session=pm").headers.get("location"),
    PM_ZOOM,
  );
  assert.equal(
    join("/conversation/join").status,
    404,
    "the link names a session",
  );
  assert.equal(join("/conversation/join?session=evening").status, 404);
  // The morning link turns to the replay page two hours after its end;
  // the evening link still opens its own meeting.
  const amOver = AM_MS + 60 * 60_000 + routes.JOIN_GRACE_MS;
  assert.equal(
    join("/conversation/join?session=am", amOver).headers.get("location"),
    "/conversation/replay",
  );
  assert.equal(
    join("/conversation/join?session=pm", amOver).headers.get("location"),
    PM_ZOOM,
  );

  const ics = async (session) => {
    const res = routes.handleCalendar(
      get(`/conversation/calendar.ics?session=${session}`),
      deps(before),
    );
    assert.equal(res.status, 200);
    assert.equal(
      res.headers.get("content-disposition"),
      `attachment; filename="bouncing-forward-webinar-2027-01-27-${session}.ics"`,
    );
    return (await res.text()).replace(/\r\n /g, "");
  };
  const am = await ics("am");
  const pm = await ics("pm");
  assert.match(am, /UID:webinar-2027-01-27-am@bouncing-forward\.com/);
  assert.match(pm, /UID:webinar-2027-01-27-pm@bouncing-forward\.com/);
  assert.match(am, /DTSTART:20270127T080000Z\r\nDTEND:20270127T090000Z/);
  assert.match(pm, /DTSTART:20270127T170000Z\r\nDTEND:20270127T180000Z/);
  assert.ok(am.includes(`URL:${SITE}/conversation/join?session=am`));
  assert.ok(pm.includes(`URL:${SITE}/conversation/join?session=pm`));
  assert.ok(!`${am}${pm}`.includes("zoom.us"), "never a meeting address");
  assert.equal(
    routes.handleCalendar(get("/conversation/calendar.ics"), deps(before))
      .status,
    404,
  );
  const campaign = ready(TWO_ENV, TWO_DEF);
  const google = new URL(
    calendar.googleCalendarUrl({
      campaign,
      session: campaign.sessions[1],
      siteUrl: SITE,
    }),
  );
  assert.equal(
    google.searchParams.get("location"),
    `${SITE}/conversation/join?session=pm`,
  );
  assert.equal(
    google.searchParams.get("dates"),
    "20270127T170000Z/20270127T180000Z",
  );
});

test("WB-003 two sessions: each seat closes at its own start and the page at the last start; the server picks the tag", async () => {
  const cfg = config.readCampaignConfig(TWO_ENV, TWO_DEF);
  const event = { ...EVENT_FX, sessions: TWO_SESSIONS };
  const page = (ms) =>
    view.buildLandingView(cfg, { now: at(ms), siteUrl: SITE, event });
  const offered = (ms) => page(ms).seat.sessions.map((s) => s.id);
  assert.deepEqual(offered(AM_MS - 1), ["am", "pm"]);
  assert.equal(page(AM_MS - 1).seat.chooseSession, true);
  assert.deepEqual(
    offered(AM_MS),
    ["pm"],
    "the morning seat closes at its start",
  );
  assert.equal(page(START_MS - 1).kind, "open");
  const closed = page(START_MS);
  assert.equal(closed.kind, "closed");
  assert.equal(closed.joinPath, "/conversation/join?session=pm");

  const api = apiWith();
  const env = { ...TWO_ENV, ...LIMITER_ENV, ...MAILCHIMP_ENV };
  const post = (session, ms) =>
    api.h.handleConversationPost(signUpRequest({ ...SEAT, session }), {
      env,
      now: () => at(ms),
      fetch: api.fetch,
      definition: TWO_DEF,
    });
  assert.equal((await post("", AM_MS - 1)).status, 400, "a session is chosen");
  assert.equal((await post("am", AM_MS)).status, 409);
  assert.equal(api.mailchimp.calls.length, 0);
  assert.equal((await post("pm", AM_MS)).status, 200);
  assert.equal((await post("pm", START_MS)).status, 409);
  const { tags } = api.mailchimp.store.get(HASH);
  assert.ok(tags.includes("webinar-2027-01-27-1900"), "the evening seat tag");
  assert.ok(!tags.includes("webinar-2027-01-27-1000"), "never the other one");
});

test("WB-003 the closed page shows the joining link until the session's exact end, then not", () => {
  const cfg = config.readCampaignConfig(BASE_ENV, DEF);
  const endMs = START_MS + 60 * 60_000;
  const live = view.buildLandingView(cfg, {
    now: at(endMs - 1),
    siteUrl: SITE,
    event: EVENT_FX,
  });
  assert.equal(live.kind, "closed");
  assert.equal(live.joinPath, "/conversation/join");
  assert.equal(live.replayPath, null, "no replay line before the replay");
  const over = view.buildLandingView(cfg, {
    now: at(endMs),
    siteUrl: SITE,
    event: EVENT_FX,
  });
  assert.equal(over.joinPath, null);
});

test("WB-007 replay page: no offer block without an offer; an ended offer shows ended even before the replay; no code without a code", () => {
  const replayEnv = {
    ...BASE_ENV,
    BF_WEBINAR_REPLAY_URL: "https://youtu.be/abc",
  };
  const noOffer = view.buildReplayView(
    config.readCampaignConfig(replayEnv, DEF),
    {
      now: at(START_MS),
      event: EVENT_FX,
    },
  );
  assert.equal(noOffer.replayUrl, "https://youtu.be/abc");
  assert.equal(noOffer.offer, null);
  const deadline = Date.parse(OFFER_ENDS);
  const pendingEnded = view.buildReplayView(
    config.readCampaignConfig(
      { ...BASE_ENV, BF_WEBINAR_OFFER_ENDS_AT: OFFER_ENDS },
      DEF,
    ),
    { now: at(deadline), event: EVENT_FX },
  );
  assert.equal(pendingEnded.replayUrl, null);
  assert.deepEqual(pendingEnded.offer, { state: "ended" });
  const noCode = view.buildReplayView(
    config.readCampaignConfig(
      { ...replayEnv, BF_WEBINAR_OFFER_ENDS_AT: OFFER_ENDS },
      DEF,
    ),
    { now: at(deadline - 1), event: EVENT_FX },
  );
  assert.equal(noCode.offer.state, "open");
  assert.equal(noCode.offer.code, null);
  assert.equal(
    noCode.offer.deadline,
    "You’ll find this offer here until Wednesday 3 February 2027 at 23:59 SAST.",
  );
  assert.equal(noCode.offer.href, EVENT_FX.offer.href);
});

test("WB-006 registration mode: the calendar says to register on Zoom first, the join link opens that page, the form names the step", () => {
  const def = campaignFor({ ...EVENT_FX, meetingMode: "registration" });
  const register = "https://us06web.zoom.us/meeting/register/AbC_123";
  const env = { ...BASE_ENV, BF_WEBINAR_ZOOM_URL: register };
  const campaign = ready(env, def);
  const ics = calendar
    .buildIcs({
      campaign,
      session: campaign.sessions[0],
      siteUrl: SITE,
      now: at(0),
    })
    .replace(/\r\n /g, "");
  const [registerLead] =
    COPY.calendar.descriptionRegistration.split("{joinUrl}");
  const [joinLead] = COPY.calendar.description.split("{joinUrl}");
  assert.ok(ics.includes(calendar.escapeIcsText(registerLead)));
  assert.ok(!ics.includes(calendar.escapeIcsText(joinLead)));
  assert.ok(!ics.includes("zoom.us"), "the BF link, never Zoom's");
  const res = routes.handleJoin(get("/conversation/join"), {
    env,
    definition: def,
    now: () => at(OPEN_MS),
  });
  assert.equal(res.headers.get("location"), register);
  const open = view.buildLandingView(config.readCampaignConfig(env, def), {
    now: at(OPEN_MS),
    siteUrl: SITE,
    event: { ...EVENT_FX, meetingMode: "registration" },
  });
  assert.equal(open.seat.meetingMode, "registration");
});

test("WB-008 every malformed or foreign request is refused with its own code and field, before Mailchimp", async () => {
  const cases = [
    ["a JSON array", { raw: "[]" }, 400, "invalid_request"],
    ["JSON null", { raw: "null" }, 400, "invalid_request"],
    ["a JSON string", { raw: '"seat"' }, 400, "invalid_request"],
    ["an empty body", { raw: "" }, 400, "invalid_request"],
    [
      "a declared size over the limit",
      { headers: { "content-length": "99999" } },
      400,
      "invalid_request",
    ],
    [
      "a valid sign-up with one byte that is not UTF-8",
      { raw: notUtf8Seat() },
      400,
      "invalid_request",
    ],
    ["no Origin header", { drop: ["origin"] }, 403, "forbidden"],
    [
      "a cross-site fetch",
      { headers: { "sec-fetch-site": "cross-site" } },
      403,
      "forbidden",
    ],
    [
      "an Origin with a path",
      { headers: { origin: "http://localhost:3000/conversation" } },
      403,
      "forbidden",
    ],
    [
      "an Origin for another host",
      { headers: { host: "www.bouncing-forward.com" } },
      403,
      "forbidden",
    ],
    [
      "a form post",
      { headers: { "content-type": "application/x-www-form-urlencoded" } },
      415,
      "unsupported_media_type",
    ],
    [
      "no content type",
      { drop: ["content-type"] },
      415,
      "unsupported_media_type",
    ],
    [
      "a blank first name",
      { body: { first_name: "  " } },
      400,
      "invalid_name",
      "first_name",
    ],
    [
      "a control character in a name",
      { body: { last_name: "Mo\u0007" } },
      400,
      "invalid_name",
      "last_name",
    ],
    [
      "a country off the list",
      { body: { country: "Atlantis" } },
      400,
      "invalid_country",
      "country",
    ],
    [
      "a session that does not exist",
      { body: { session: "pm" } },
      400,
      "invalid_session",
      "session",
    ],
    [
      "a field the form never sends",
      { body: { list_id: "abc" } },
      400,
      "invalid_request",
      "list_id",
    ],
    [
      "the retired toolkit form",
      { body: { intent: "toolkit" } },
      400,
      "invalid_request",
      "intent",
    ],
    [
      "a filled honeypot",
      { body: { bf_trap: "x" } },
      400,
      "invalid_request",
      null,
    ],
  ];
  // One handler for every case (none reaches Mailchimp); each case comes
  // from its own client address, so no rate limit is involved.
  const api = apiWith();
  for (const [index, [label, setup, status, code, field]] of cases.entries()) {
    const { body: patch, headers = {}, ...options } = setup;
    const res = await api.h.handleConversationPost(
      signUpRequest(
        { ...SEAT, ...patch },
        {
          ...options,
          headers: { "x-real-ip": `198.51.100.${index + 1}`, ...headers },
        },
      ),
      {
        env: FULL_ENV,
        now: () => at(OPEN_MS),
        fetch: api.fetch,
        definition: DEF,
      },
    );
    assert.equal(res.status, status, label);
    assert.equal(res.headers.get("cache-control"), "no-store", label);
    const data = await res.json();
    assert.equal(data.ok, false, label);
    assert.equal(data.code, code, label);
    assert.equal(data.message, COPY.api[code], label);
    if (field !== undefined) assert.equal(data.field, field, label);
    assert.equal(api.mailchimp.calls.length, 0, `${label}: no Mailchimp call`);
  }
  const charset = await api.h.handleConversationPost(
    signUpRequest(SEAT, {
      headers: { "content-type": "application/json; charset=utf-8" },
    }),
    {
      env: FULL_ENV,
      now: () => at(OPEN_MS),
      fetch: api.fetch,
      definition: DEF,
    },
  );
  assert.equal(charset.status, 200, "JSON with a charset is accepted");
});

test("WB-008 refusals that depend on settings and providers: no Mailchimp settings 503, limiter down 503, provider limit 429, rejected address 400, unexpected error 500", async () => {
  const send = (api, extra = {}) =>
    api.h
      .handleConversationPost(signUpRequest(SEAT), {
        env: FULL_ENV,
        now: () => at(OPEN_MS),
        fetch: api.fetch,
        definition: DEF,
        ...extra,
      })
      .then(async (res) => ({ status: res.status, ...(await res.json()) }));
  const memberWriteFails = (detail) =>
    fakeMailchimp({
      fail: (m, p) =>
        m === "POST" && p === "/members"
          ? Response.json(
              { title: "Invalid Resource", detail },
              { status: 400 },
            )
          : null,
    });

  const unset = apiWith();
  const a = await send(unset, { env: { ...BASE_ENV, ...LIMITER_ENV } });
  assert.deepEqual([a.status, a.code], [503, "not_configured"]);
  assert.equal(unset.mailchimp.calls.length, 0);

  const down = apiWith({
    upstash: fakeUpstash({
      failWith: () => new Response("x", { status: 500 }),
    }),
  });
  const b = await send(down);
  assert.deepEqual([b.status, b.code], [503, "unavailable"]);
  assert.equal(down.mailchimp.calls.length, 0, "fails closed before Mailchimp");

  const c = await send(
    apiWith({
      mailchimp: memberWriteFails(
        "ann@example.com has signed up to a lot of lists very recently; we're not allowing more signups for now",
      ),
    }),
  );
  assert.deepEqual([c.status, c.code], [429, "provider_limited"]);
  assert.ok(
    !JSON.stringify(c).includes("lists very recently"),
    "no provider text",
  );

  const d = await send(
    apiWith({
      mailchimp: memberWriteFails("ann@example.com looks fake or invalid"),
    }),
  );
  assert.deepEqual(
    [d.status, d.code, d.field],
    [400, "invalid_email", "email"],
  );

  const broken = apiWith();
  const e = await send(broken, {
    now: () => {
      throw new Error("clock exploded: private detail");
    },
  });
  assert.deepEqual(
    [e.status, e.code, e.message],
    [500, "upstream", COPY.api.upstream],
  );
  assert.ok(!JSON.stringify(e).includes("exploded"), "no internals");
  assert.equal(broken.mailchimp.calls.length, 0);
});

test("WB-010 suppressed or refused contacts get an honest 200 that cannot be emailed, and suppressed ones are never written", async () => {
  const outcome = async (mailchimp) => {
    const api = apiWith({ mailchimp });
    const res = await api.post(SEAT);
    assert.equal(res.status, 200);
    const data = await res.json();
    return {
      api,
      // The last flag: whether the answer says the address registered before
      // (it never may).
      flags: [
        data.ok,
        data.accepted,
        data.emailable,
        "alreadyRegistered" in data,
      ],
    };
  };
  for (const status of ["cleaned", "pending"]) {
    const { api, flags } = await outcome(
      fakeMailchimp({ members: { [HASH]: { status, tags: [] } } }),
    );
    assert.deepEqual(flags, [true, true, false, false], status);
    assert.ok(
      api.mailchimp.calls.every((c) => c.method === "GET"),
      status,
    );
  }
  const forgotten = await outcome(
    fakeMailchimp({
      fail: (m, p) =>
        m === "POST" && p === "/members"
          ? Response.json(
              { title: "Forgotten Email Not Subscribed", detail: "forgotten" },
              { status: 400 },
            )
          : null,
    }),
  );
  assert.deepEqual(forgotten.flags, [true, true, false, false]);
  assert.ok(
    !forgotten.api.mailchimp.calls.some((c) => c.path.endsWith("/tags")),
    "no tag, so no journey, for a forgotten address",
  );
  // Mailchimp keeps the contact unsubscribed: the answer says so. The
  // exclusion added for the restore stays on the unsubscribed contact,
  // where it changes nothing (Codex W1 #1: a parallel restore may rely on
  // it); only a compliance or deletion refusal takes it back.
  const stays = await outcome(
    fakeMailchimp({
      members: { [HASH]: { status: "unsubscribed", tags: [] } },
      fail: (m) =>
        m === "PATCH" ? Response.json({ status: "unsubscribed" }) : null,
    }),
  );
  assert.deepEqual(stays.flags, [true, true, false, false]);
  assert.equal(stays.api.mailchimp.store.get(HASH).status, "unsubscribed");
  assert.deepEqual(stays.api.mailchimp.store.get(HASH).tags, ["webinar"]);
  assert.ok(
    !stays.api.mailchimp.store.get(HASH).tags.includes(REQUEST.eventTag),
  );
  const blocked = await outcome(
    fakeMailchimp({
      members: { [HASH]: { status: "unsubscribed", tags: [] } },
      fail: (m) =>
        m === "PATCH"
          ? Response.json(
              {
                title: "Member In Compliance State",
                detail: "compliance state",
              },
              { status: 400 },
            )
          : null,
    }),
  );
  assert.deepEqual(blocked.flags, [true, true, false, false]);
  assert.deepEqual(blocked.api.mailchimp.store.get(HASH).tags, []);
  // A transactional contact who signs up is restored, excluded and tagged.
  const restored = await outcome(
    fakeMailchimp({
      members: { [HASH]: { status: "transactional", tags: [] } },
    }),
  );
  assert.deepEqual(restored.flags, [true, true, true, false]);
  const member = restored.api.mailchimp.store.get(HASH);
  assert.equal(member.status, "subscribed");
  assert.deepEqual(
    member.tags.slice().sort(),
    ["webinar", REQUEST.eventTag].sort(),
  );
});

test("WB-009 a sign-up that races another reads the member again and continues as an existing subscriber", async () => {
  const mc = fakeMailchimp({
    fail: (m, p, n) => {
      if (m !== "POST" || p !== "/members" || n !== 1) return null;
      // The other request created the contact a moment earlier.
      mc.store.set(HASH, {
        status: "subscribed",
        tags: ["webinar"],
        merge_fields: {},
      });
      return Response.json(
        { title: "Member Exists", detail: "already a list member" },
        { status: 400 },
      );
    },
  });
  const outcome = await audienceWith(mc)();
  assert.deepEqual(outcome, {
    kind: "emailable",
    created: false,
    restored: false,
    excluded: true,
  });
  assert.equal(
    mc.calls.filter((c) => c.method === "GET").length,
    2,
    "read again",
  );
  assert.deepEqual(
    mc.store.get(HASH).tags.slice().sort(),
    ["webinar", REQUEST.eventTag].sort(),
  );
});

test("WB-009 at the API: a partial failure answers 502, and the retry answers 200 that starts the journey once", async () => {
  const api = apiWith({
    mailchimp: fakeMailchimp({
      fail: (m, p, n) =>
        m === "POST" && p.endsWith("/tags") && n === 1
          ? new Response(null, { status: 503 })
          : null,
    }),
  });
  const first = await api.post(SEAT);
  assert.equal(first.status, 502);
  assert.equal((await first.json()).code, "upstream");
  const retry = await api.post(SEAT);
  assert.equal(retry.status, 200);
  const retryText = await retry.text();
  const data = JSON.parse(retryText);
  assert.equal(data.emailable, true);
  assert.ok(!("alreadyRegistered" in data));
  const member = api.mailchimp.store.get(HASH);
  assert.equal(member.status, "subscribed");
  assert.deepEqual(
    member.tags.slice().sort(),
    ["webinar", REQUEST.eventTag].sort(),
    "the trigger tag was added on the retry: the journey starts",
  );
  const third = await api.post(SEAT);
  assert.equal(
    await third.text(),
    retryText,
    "a later repeat answers the same",
  );
  assert.equal(
    api.mailchimp.store.get(HASH).tags.filter((tag) => tag === REQUEST.eventTag)
      .length,
    1,
    "a later repeat never restarts the journey",
  );
});
