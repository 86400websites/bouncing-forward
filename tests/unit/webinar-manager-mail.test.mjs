import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  copyFileSync,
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

import * as gen from "../../scripts/generate-email-templates.mjs";
import * as ops from "../../scripts/webinar-campaign.mjs";
import { OWN_EMAIL_MAIN, ownEmailHtml } from "./own-email-fixture.mjs";

// W3 Webinar Manager — the emails and Mailchimp (SPEC-W3 §3d and §3e), with
// fakes only: email-templates.ts against the template files and the
// generator's --check; renderEmails against the operations tool's `emails`
// mode (identical HTML, subjects and previews) and its refusals; the
// Mailchimp guard; and prepare, schedule, unschedule and status against an
// in-memory Mailchimp.
//
// No env files, no network, no new dependencies. The TypeScript sources are
// transpiled and run with injected `process.env` (empty), `fetch` (throws)
// and `console` (recorded: the modules must print nothing), following the
// relative and "@/..." imports like tests/unit/webinar-campaign.test.mjs.
// The operations script is imported as is and driven through runCli() with
// a fetch that throws, an in-memory run record and temporary folders, so no
// test writes to the repository or reaches the network. Every Mailchimp
// request goes to the operations script's own fake (createFakeMailchimp),
// extended here with the four routes the Manager adds: PATCH a campaign, PUT
// its content, and the schedule and unschedule actions.
//
// The fixture events carry their own approved words and fixed dates, so
// these tests stay the same when event.ts moves to the next webinar; the
// committed event's parity tests take their settings from event.ts itself.

const require = createRequire(import.meta.url);
const SRC = new URL("../../src/", import.meta.url);
const ROOT = new URL("../../", import.meta.url);
const TEMPLATE_DIR = new URL("docs/content/webinar-emails/", ROOT);
const MODULE_URL = new URL("lib/webinar-campaign/email-templates.ts", SRC);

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

/** Every line the loaded modules print: they must print nothing at all. */
const logged = [];
const recordingConsole = Object.fromEntries(
  ["log", "info", "warn", "error", "debug"].map((level) => [
    level,
    (...parts) => logged.push(`${level}: ${parts.map(String).join(" ")}`),
  ]),
);

/** A fresh module graph per call (module-level state never leaks between graphs). */
function loader({ env = {}, fetch, mocks = {} } = {}) {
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
      recordingConsole,
    );
    return mod.exports;
  };
  return (path) => load(new URL(path, SRC));
}

const L = loader();
const { EVENT } = L("lib/webinar-campaign/event.ts");
const { campaignFor, isPendingWords } = L("lib/webinar-campaign/campaign.ts");
const templatesModule = L("lib/webinar-campaign/email-templates.ts");
const render = L("lib/webinar-campaign/email-render.ts");
const mm = L("lib/webinar-campaign/mailchimp-manager.ts");

/**
 * The same renderer with a stand-in for email-templates.ts whose templates a
 * test may swap (the module reads EMAIL_TEMPLATES on every call).
 */
const templateMock = {
  EMAIL_TEMPLATE_FILES: templatesModule.EMAIL_TEMPLATE_FILES,
  EMAIL_TEMPLATES: templatesModule.EMAIL_TEMPLATES,
};
const mockedRender = loader({ mocks: { "./email-templates": templateMock } })(
  "lib/webinar-campaign/email-render.ts",
);

/** The operations tool's own module graph (loaded once, as in its tests). */
const OPS_MODS = ops.loadCampaignModules();
const TMP = mkdtempSync(join(tmpdir(), "bf-webinar-mail-unit-"));
after(() => rmSync(TMP, { recursive: true, force: true }));

const EMAIL_IDS = ["01", "02", "03", "04", "05", "06", "07"];
const IDS = ["02", "03", "04", "05", "06", "07"];
const HOUR = 3_600_000;
const NOW = new Date("2026-12-02T10:00:00Z"); // Wed 2 Dec 2026, 12:00 SAST
const at = (iso) => new Date(iso);
const sha256 = (text) =>
  createHash("sha256").update(text, "utf8").digest("hex");
const noNetwork = () => {
  throw new Error("Unexpected network request");
};

// ── Fixtures ───────────────────────────────────────────────────────────────

/** Approved, neutral words for fixture events (never the committed ones). */
const FIXTURE_PAGE = Object.freeze({
  eyebrow: "Free live webinar · Bouncing Forward",
  headline: "A quiet hour to take stock",
  subheadline:
    "A free live conversation about carrying less, with one small step for the week ahead.",
  host: "Heather Meyer",
  hostLine: "Hosted by Heather Meyer",
  getHeading: "What you’ll get",
  get: Object.freeze([
    "One honest hour, live.",
    "A short plan to start the same evening.",
  ]),
  coverHeading: "What we’ll cover",
  cover: Object.freeze([
    "Why asking for help feels hard.",
    "One small step for the week ahead.",
  ]),
  formHeading: "Save your free seat",
  submit: "Save my free seat",
  closingHeading: "Ready when you are.",
  closingBody: "One hour. Camera off if you like.",
});

const FIXTURE_OFFER = Object.freeze({
  heading: "A gentle next step",
  body: "The Book Package walks you through the four steps at your own pace.",
  cta: "See the Book Package →",
  href: "/premium",
});

/** An approved one-session event: Fri 4 Dec 2026, 08:00 SAST, 60 minutes. */
function fixtureEvent(overrides = {}) {
  return {
    approved: true,
    id: "webinar-2026-12-04",
    durationMinutes: 60,
    meetingMode: "join",
    sessions: [{ id: "main", time: "0800" }],
    page: FIXTURE_PAGE,
    offer: FIXTURE_OFFER,
    ...overrides,
  };
}

const MC_EVENT = fixtureEvent();
const ZOOM = "https://us06web.zoom.us/j/1234567890";
const REPLAY = "https://www.youtube.com/watch?v=mailUnitReplay";
const OFFER_CODE = "MAILCODE42";

/** The webinar's own settings (BF_WEBINAR_*): with an offer, no code. */
const EVENT_SETTINGS = Object.freeze({
  BF_WEBINAR_STARTS_AT: "2026-12-04T08:00:00+02:00",
  BF_WEBINAR_ZOOM_URL: ZOOM,
  BF_WEBINAR_OFFER_ENDS_AT: "2026-12-09T23:59:00+02:00",
});

/** Made-up Mailchimp settings for the fakes (never a real account). */
const MC = Object.freeze({
  apiKey: "mailunit0123456789abcdef0123456789-us9",
  audienceId: "mailaud42",
  server: "us9",
});
const MC_ENV = Object.freeze({
  MAILCHIMP_API_KEY: MC.apiKey,
  MAILCHIMP_AUDIENCE_ID: MC.audienceId,
});
const AUTH = `Basic ${Buffer.from(`anystring:${MC.apiKey}`).toString("base64")}`;

/** The live site: the webinar's settings, Mailchimp's, and production. */
const LIVE = Object.freeze({
  ...EVENT_SETTINGS,
  ...MC_ENV,
  VERCEL_ENV: "production",
});
const LIVE_NO_OFFER = Object.freeze({
  BF_WEBINAR_STARTS_AT: EVENT_SETTINGS.BF_WEBINAR_STARTS_AT,
  BF_WEBINAR_ZOOM_URL: ZOOM,
  ...MC_ENV,
  VERCEL_ENV: "production",
});
const LIVE_REPLAY = Object.freeze({ ...LIVE, BF_WEBINAR_REPLAY_URL: REPLAY });

const TITLE = (id, event = MC_EVENT) => mm.campaignTitle(event.id, id);
const NAMES = mm.segmentNamesFor(MC_EVENT.id);
const SEAT = `${MC_EVENT.id}-0800`;
const NO_OFFER_TAG = `${MC_EVENT.id}-no-offer`;

/** Nothing a report holds may include these (or an email's body). */
const SECRETS = [
  MC.apiKey,
  MC.apiKey.split("-")[0],
  MC.audienceId,
  AUTH.slice("Basic ".length),
  "1234567890",
  OFFER_CODE,
];

// ── The operations tool's emails mode ─────────────────────────────────────

const PARITY_NOW = new Date("2026-12-02T06:00:00Z");

/** Runs the ops tool's emails mode into a fresh folder and reads its files. */
async function opsEmails(event, env, { templates } = {}) {
  const out = mkdtempSync(join(TMP, "ops-emails-"));
  let printed = "";
  const code = await ops.runCli(["emails"], {
    env,
    event,
    modules: OPS_MODS,
    fetch: noNetwork,
    now: () => PARITY_NOW,
    runStore: ops.memoryRunStore(),
    paths: { emails: out, ...(templates ? { templates } : {}) },
    stdout: (chunk) => {
      printed += chunk;
    },
    stderr: (chunk) => {
      printed += chunk;
    },
  });
  const dir = join(out, event.id);
  const files = existsSync(dir) ? readdirSync(dir).sort() : [];
  return {
    code,
    printed,
    files,
    read: (name) => readFileSync(join(dir, name), "utf8"),
  };
}

/** As the ops tool writes a table cell in index.md. */
function markdownCell(value) {
  return String(value).replace(/\s+/g, " ").replace(/\|/g, "\\|").trim();
}

/** One row per email of the ops tool's index.md. */
function indexRows(markdown) {
  return markdown
    .split("\n")
    .filter((line) => /^\| 0[1-7] /.test(line))
    .map((line) => {
      const cells = line
        .split(/(?<!\\)\|/)
        .slice(1, -1)
        .map((cell) => cell.trim());
      return {
        email: cells[0],
        kind: cells[1],
        audience: cells[2],
        utc: cells[4],
        subject: cells[5],
        preview: cells[6],
        file: cells[7],
      };
    });
}

/**
 * Renders the event through the ops tool's emails mode and through
 * renderEmails, and requires the same emails: identical HTML (byte for
 * byte), subjects, previews, names, kinds, audiences and send times.
 * `templates` (a folder for the ops tool) goes with `renderer` (the
 * stand-in holding the same templates).
 */
async function assertParity(
  event,
  settings,
  { renderer = render, templates } = {},
) {
  const tool = await opsEmails(event, settings, { templates });
  assert.equal(tool.code, 0, tool.printed);
  const mine = renderer.renderEmails(event, settings, PARITY_NOW);
  assert.equal(mine.ok, true, JSON.stringify(mine.problems ?? null));
  assert.deepEqual(
    tool.files,
    [...mine.emails.map((email) => `${email.id}.html`), "index.md"].sort(),
    "the same emails",
  );
  const rows = indexRows(tool.read("index.md"));
  assert.deepEqual(
    rows.map((row) => row.email.slice(0, 2)),
    mine.emails.map((email) => email.id),
    "index.md lists the same emails in the same order",
  );
  const seatTag = `${event.id}-${event.sessions[0].time}`;
  for (const [index, email] of mine.emails.entries()) {
    const row = rows[index];
    assert.equal(
      email.html,
      tool.read(`${email.id}.html`),
      `${email.id}: identical HTML`,
    );
    // index.md collapses runs of white space and escapes "|": these words
    // have neither, so its cells hold the subject and preview exactly.
    assert.equal(markdownCell(email.subject), email.subject, email.id);
    assert.equal(markdownCell(email.preview), email.preview, email.id);
    assert.equal(email.subject, row.subject, `${email.id}: identical subject`);
    assert.equal(email.preview, row.preview, `${email.id}: identical preview`);
    assert.equal(row.email, `${email.id} ${email.name}`, `${email.id}: name`);
    assert.equal(
      row.kind,
      email.kind === "journey" ? "Journey (Customer Journey)" : "Campaign",
      `${email.id}: kind`,
    );
    assert.equal(
      row.audience,
      email.segment === null
        ? `the tag \`${seatTag}\``
        : `segment "${event.id}: ${email.segment === "non-buyers" ? "registered non-buyers" : "registered"}"`,
      `${email.id}: audience`,
    );
    assert.equal(
      row.utc,
      email.sendAt
        ? `${email.sendAt.toISOString().slice(0, 16).replace("T", " ")} UTC`
        : "—",
      `${email.id}: send time`,
    );
    assert.equal(row.file, `[${email.id}.html](${email.id}.html)`);
  }
  return Object.fromEntries(mine.emails.map((email) => [email.id, email]));
}

/** event.ts's own date and time, when it is one session on its ID's date. */
const COMMITTED_DATE =
  /^webinar-(\d{4}-\d{2}-\d{2})$/.exec(EVENT.id)?.[1] ?? null;
const COMMITTED_TIME =
  EVENT.sessions.length === 1
    ? /^([01]\d|2[0-3])([0-5]\d)$/.exec(EVENT.sessions[0].time)
    : null;
/**
 * The committed words and facts. Approval is the publish gate, not words:
 * the ops tool renders the same HTML (as a PREVIEW) while it is false, and
 * the Manager renders only published, approved webinars.
 */
const COMMITTED = { ...EVENT, approved: true };

function plusDays(date, days) {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

/** Settings that follow event.ts: its date and time (SAST is always +02:00). */
function committedSettings(extra = {}) {
  return {
    BF_WEBINAR_STARTS_AT: `${COMMITTED_DATE}T${COMMITTED_TIME[1]}:${COMMITTED_TIME[2]}:00+02:00`,
    BF_WEBINAR_ZOOM_URL: ZOOM,
    ...extra,
  };
}

/** Why the committed event's parity cannot run (false: it runs). */
function committedSkip(withOffer) {
  if (!COMMITTED_DATE || !COMMITTED_TIME) {
    return "event.ts is not one session on its webinar-YYYY-MM-DD date (the Manager renders one session)";
  }
  if (Object.values(EVENT.page).flat().some(isPendingWords)) {
    return "event.ts's page words still await approval";
  }
  if (withOffer && !campaignFor(EVENT).offerWordsReady) {
    return "event.ts's offer words still await approval";
  }
  return false;
}

// ── email-templates.ts and its generator ──────────────────────────────────

test("§3d email-templates.ts holds the seven template files byte for byte, with LF line endings", () => {
  const { EMAIL_TEMPLATE_FILES, EMAIL_TEMPLATES } = templatesModule;
  assert.deepEqual(
    { ...EMAIL_TEMPLATE_FILES },
    { ...ops.TEMPLATE_FILES },
    "the same seven files the ops tool renders",
  );
  assert.deepEqual(Object.keys(EMAIL_TEMPLATES).sort(), EMAIL_IDS);
  for (const id of EMAIL_IDS) {
    const bytes = readFileSync(new URL(ops.TEMPLATE_FILES[id], TEMPLATE_DIR));
    const text = bytes.toString("utf8");
    assert.ok(Buffer.from(text, "utf8").equals(bytes), `${id}: valid UTF-8`);
    // A Windows checkout may write CRLF; the module always holds LF.
    const lf = text.replace(/\r\n?/g, "\n");
    assert.equal(EMAIL_TEMPLATES[id], lf, `${id}: the same text`);
    assert.ok(
      Buffer.from(EMAIL_TEMPLATES[id], "utf8").equals(Buffer.from(lf, "utf8")),
      `${id}: the same bytes`,
    );
    assert.ok(!EMAIL_TEMPLATES[id].includes("\r"), `${id}: LF only`);
  }
});

/** Runs the template generator with its output captured. */
async function generator(argv, paths) {
  let printed = "";
  const code = await gen.runGenerator(argv, {
    ...(paths ? { paths } : {}),
    stdout: (chunk) => {
      printed += chunk;
    },
    stderr: (chunk) => {
      printed += chunk;
    },
  });
  return { code, printed };
}

test("§3d the generator's --check passes on the committed module, and fails without writing when a template differs", async () => {
  const before = readFileSync(MODULE_URL);
  const committed = await generator(["--check"]);
  assert.equal(committed.code, 0, committed.printed);
  assert.match(
    committed.printed,
    /src\/lib\/webinar-campaign\/email-templates\.ts matches the seven templates\n/,
  );
  // The committed module against a copy of the templates: the same, then
  // with one template changed. --check only compares: it writes nothing.
  const templates = mkdtempSync(join(TMP, "templates-"));
  for (const file of Object.values(ops.TEMPLATE_FILES)) {
    copyFileSync(new URL(file, TEMPLATE_DIR), join(templates, file));
  }
  const copied = await generator(["--check"], {
    templates,
    module: MODULE_URL,
  });
  assert.equal(copied.code, 0, copied.printed);
  const changed = join(templates, ops.TEMPLATE_FILES["04"]);
  writeFileSync(
    changed,
    readFileSync(changed, "utf8").replace(
      "</body>",
      "<!-- a changed line -->\n</body>",
    ),
  );
  const differs = await generator(["--check"], {
    templates,
    module: MODULE_URL,
  });
  assert.equal(differs.code, 1, differs.printed);
  assert.match(
    differs.printed,
    /email-templates\.ts differs from the templates from line \d+; run node scripts\/generate-email-templates\.mjs/,
  );
  assert.ok(readFileSync(MODULE_URL).equals(before), "the module is unchanged");
});

// ── renderEmails = the ops tool's emails mode ─────────────────────────────

test(
  "§3d renderEmails = the ops tool's emails mode for the committed event with an offer and no code: identical HTML, subjects and previews",
  { skip: committedSkip(true) },
  async () => {
    const settings = committedSettings({
      BF_WEBINAR_OFFER_ENDS_AT: `${plusDays(COMMITTED_DATE, 5)}T23:59:00+02:00`,
    });
    const byId = await assertParity(COMMITTED, settings);
    assert.deepEqual(Object.keys(byId), EMAIL_IDS);
    const start = Date.parse(settings.BF_WEBINAR_STARTS_AT);
    assert.equal(byId["01"].kind, "journey");
    assert.equal(byId["01"].segment, null);
    assert.equal(byId["01"].sendAt, null);
    assert.equal(byId["02"].sendAt.getTime(), start - 24 * HOUR);
    assert.equal(byId["03"].sendAt.getTime(), start - HOUR);
    assert.equal(byId["04"].sendAt.getTime(), start);
    for (const id of ["02", "03", "04", "05"]) {
      assert.equal(byId[id].kind, "campaign", id);
      assert.equal(byId[id].segment, "registered", id);
    }
    assert.equal(byId["06"].segment, "non-buyers");
    assert.equal(byId["07"].segment, "non-buyers");
    assert.equal(byId["05"].heldForReplay, true, "no replay link: 05 waits");
    assert.ok(
      IDS.filter((id) => id !== "05").every((id) => !byId[id].heldForReplay),
    );
    assert.equal(byId["02"].name, "See you tomorrow");
    for (const email of Object.values(byId)) {
      assert.doesNotMatch(email.html, /<!--\s*(?:END )?IF /, email.id);
    }
  },
);

test(
  "§3d renderEmails = the ops tool's emails mode for the committed event with an offer code: identical, and the code reaches 05, 06 and 07 only",
  { skip: committedSkip(true) },
  async () => {
    const byId = await assertParity(
      COMMITTED,
      committedSettings({
        BF_WEBINAR_OFFER_ENDS_AT: `${plusDays(COMMITTED_DATE, 5)}T23:59:00+02:00`,
        BF_WEBINAR_OFFER_CODE: OFFER_CODE,
      }),
    );
    assert.deepEqual(
      EMAIL_IDS.filter((id) => byId[id].html.includes(OFFER_CODE)),
      ["05", "06", "07"],
    );
  },
);

test("W4 the standard emails are the live version's, byte for byte, with any code it took and without one: campaigns prepared before the update stay current. A longer code may break, in both renderers", async () => {
  // The start of the SHA-256 of [subject, preview, html], made with the code
  // before W4 (commit 6306930). One that changes here makes Schedule refuse
  // every campaign prepared before the change: change it only on purpose.
  const always = {
    "01": "7b1f93ff1fb8309a",
    "02": "c38ef30454bcdc07",
    "03": "3515f5ee70d40807",
    "04": "2fa90aac03192f0a",
  };
  const made = (code) =>
    render.renderEmails(
      MC_EVENT,
      { ...LIVE, ...(code ? { BF_WEBINAR_OFFER_CODE: code } : {}) },
      NOW,
    );
  for (const [code, rest] of [
    [
      "",
      {
        "05": "b1b30203b482b365",
        "06": "d6f03442800d84da",
        "07": "3132260dcca750df",
      },
    ],
    [
      OFFER_CODE,
      {
        "05": "00a61d48cba8c124",
        "06": "c6e8bd5c625214bf",
        "07": "0a0d0bf9f87f2d2d",
      },
    ],
    [
      "A".repeat(30),
      {
        "05": "a4a313d4a3fd00c8",
        "06": "80114869c16b2714",
        "07": "4ff4deeb095f75ad",
      },
    ],
  ]) {
    const { ok, emails } = made(code);
    assert.equal(ok, true);
    assert.deepEqual(
      Object.fromEntries(
        emails.map(({ id, subject, preview, html }) => [
          id,
          createHash("sha256")
            .update(JSON.stringify([subject, preview, html]))
            .digest("hex")
            .slice(0, 16),
        ]),
      ),
      { ...always, ...rest },
      `with the code "${code}"`,
    );
  }
  const long = `BF-${"W".repeat(28)}`;
  for (const code of [long, "BF-Webinar"]) {
    const shown = made(code).emails.filter(({ html }) => html.includes(code));
    assert.deepEqual(
      shown.map(({ id }) => id),
      ["05", "06", "07"],
    );
    for (const { id, html } of shown) {
      const broken = `<span style="display:inline-block;word-break:break-all;">${code}</span></strong>`;
      assert.equal(html.includes(broken), code === long, id);
      assert.equal(html.includes(`;">${code}</strong>`), code !== long, id);
    }
    await assertParity(MC_EVENT, {
      ...EVENT_SETTINGS,
      BF_WEBINAR_OFFER_CODE: code,
    });
  }
});

test(
  "§3d renderEmails = the ops tool's emails mode for the committed event without an offer (replay set): 01–05 identical, 05 not held",
  { skip: committedSkip(false) },
  async () => {
    const byId = await assertParity(
      COMMITTED,
      committedSettings({ BF_WEBINAR_REPLAY_URL: REPLAY }),
    );
    assert.deepEqual(Object.keys(byId), ["01", "02", "03", "04", "05"]);
    assert.equal(byId["05"].heldForReplay, false);
    for (const email of Object.values(byId)) {
      assert.ok(!email.html.includes(EVENT.offer.heading), email.id);
    }
  },
);

/** Other words (with characters HTML escapes), another date, time and length. */
const OTHER_EVENT = fixtureEvent({
  id: "webinar-2027-03-10",
  durationMinutes: 90,
  sessions: [{ id: "main", time: "1830" }],
  page: {
    ...FIXTURE_PAGE,
    headline: 'Rest & repair: "enough" is a full sentence',
    subheadline:
      "Ninety minutes on boundaries, guilt & the word <no>, and why it's allowed.",
    host: "Ama Mensah & Sam O'Neil",
    hostLine: "Hosted by Ama Mensah & Sam O'Neil",
  },
  offer: {
    heading: "Keep going, at your own pace",
    body: 'The Book Package: the book, the workbook & All In, yours for life. "One price", no subscription.',
    cta: "Get the Book Package →",
    href: "/premium",
  },
});
const OTHER_SETTINGS = Object.freeze({
  BF_WEBINAR_STARTS_AT: "2027-03-10T18:30:00+02:00",
  BF_WEBINAR_ZOOM_URL: "https://us02web.zoom.us/j/98765432100",
  BF_WEBINAR_REPLAY_URL: "https://youtu.be/otherReplay1",
  BF_WEBINAR_OFFER_ENDS_AT: "2027-03-16T23:59:00+02:00",
  BF_WEBINAR_OFFER_CODE: "SPRING27",
});

test("§3d renderEmails = the ops tool for a fixture event with other words, date, time and length: identical HTML, subjects and previews, escaping included", async () => {
  const byId = await assertParity(OTHER_EVENT, OTHER_SETTINGS);
  assert.deepEqual(Object.keys(byId), EMAIL_IDS);
  assert.deepEqual(
    IDS.map((id) => byId[id].sendAt.toISOString()),
    [
      "2027-03-09T16:30:00.000Z", // 02: 24 hours before 18:30 SAST
      "2027-03-10T15:30:00.000Z", // 03: one hour before
      "2027-03-10T16:30:00.000Z", // 04: at the start
      "2027-03-11T07:00:00.000Z", // 05: the next day, 09:00 SAST
      "2027-03-14T07:00:00.000Z", // 06: four days later, 09:00 SAST
      "2027-03-16T07:00:00.000Z", // 07: the offer's last day, 09:00 SAST
    ],
  );
  assert.equal(byId["05"].heldForReplay, false, "the replay link is set");
  assert.equal(byId["01"].subject, "You’re in — Wednesday 10 March 2027");
  assert.equal(byId["02"].subject, "See you tomorrow at 18:30 SAST");
  assert.equal(
    byId["02"].preview,
    "90 minutes, live with Ama Mensah & Sam O'Neil — your joining link is inside.",
    "the preview holds the words as written",
  );
  assert.equal(
    byId["07"].subject,
    "One last note from Ama Mensah & Sam O'Neil",
    "the subject holds the words as written",
  );
  assert.ok(
    byId["02"].html.includes(
      "Rest &amp; repair: &quot;enough&quot; is a full sentence",
    ),
    "the body holds them HTML-escaped",
  );
  assert.ok(byId["02"].html.includes("the word &lt;no&gt;, and why it&#39;s"));
  assert.ok(!byId["02"].html.includes("<no>"));
  for (const id of ["05", "06", "07"]) {
    assert.ok(byId[id].html.includes("SPRING27"), `${id}: the code`);
  }
  for (const email of Object.values(byId)) {
    assert.ok(!email.html.includes(FIXTURE_PAGE.headline), email.id);
    assert.ok(!email.html.includes("98765432100"), `${email.id}: no Zoom`);
  }
  assert.deepEqual(
    render.renderEmails(OTHER_EVENT, OTHER_SETTINGS, new Date(0)),
    render.renderEmails(OTHER_EVENT, OTHER_SETTINGS, PARITY_NOW),
    "the words do not depend on the clock",
  );
});

test("W4 renderEmails = the ops tool for an event without a subheadline: 02 drops the line under its headline, and nothing else changes", async () => {
  const bare = {
    ...OTHER_EVENT,
    page: { ...OTHER_EVENT.page, subheadline: "" },
  };
  const full = await assertParity(OTHER_EVENT, OTHER_SETTINGS);
  const byId = await assertParity(bare, OTHER_SETTINGS);
  assert.deepEqual(Object.keys(byId), EMAIL_IDS);
  const LINE = /\s*<p style="margin:10px 0 0;[^>]*>[^<]*<\/p>/;
  assert.ok(LINE.exec(full["02"].html)?.[0].includes("Ninety minutes on"));
  assert.doesNotMatch(byId["02"].html, LINE);
  assert.doesNotMatch(byId["02"].html, /<p\b[^>]*>\s*<\/p>/, "no empty line");
  const squeeze = (html) => html.replace(/\s+/g, " ");
  assert.equal(
    squeeze(byId["02"].html),
    squeeze(full["02"].html.replace(LINE, "")),
  );
  for (const id of EMAIL_IDS.filter((one) => one !== "02")) {
    assert.deepEqual(byId[id], full[id], `${id}: unchanged`);
  }
});

// ── renderEmails refusals ──────────────────────────────────────────────────

/** Template 03 with one addition just before its </body>. */
function template03With(insert) {
  const source = templatesModule.EMAIL_TEMPLATES["03"];
  const end = source.lastIndexOf("</body>");
  assert.ok(end > 0, "03 has a </body>");
  return `${source.slice(0, end)}${insert}\n${source.slice(end)}`;
}

/** A folder holding the seven templates, with 03 replaced, for the ops tool. */
function templateFolderWith03(text) {
  const dir = mkdtempSync(join(TMP, "templates-03-"));
  for (const [id, file] of Object.entries(ops.TEMPLATE_FILES)) {
    writeFileSync(
      join(dir, file),
      id === "03" ? text : templatesModule.EMAIL_TEMPLATES[id],
    );
  }
  return dir;
}

const TEMPLATE_FAULTS = [
  [
    "an unknown placeholder",
    "<p>{{NOT_A_PLACEHOLDER}}</p>",
    "03: the body has an unknown placeholder {{NOT_A_PLACEHOLDER}}",
  ],
  [
    "an IF block that is never closed",
    "<!-- IF OFFER -->\n<p>Only with an offer</p>",
    "03: IF OFFER is never closed",
  ],
  [
    "a link to another site",
    '<p><a href="https://evil.example/offer">Offer</a></p>',
    "03: a link to another site (evil.example)",
  ],
  [
    "a script",
    "<script>document.title = 'x';</script>",
    "03: a <script> element: emails never carry scripts",
  ],
  [
    "a base element",
    '<base href="https://www.bouncing-forward.com/">',
    "03: a <base> element: emails must not change where links point",
  ],
  [
    "a form",
    '<form action="https://www.bouncing-forward.com/conversation"></form>',
    "03: a <form> element: emails do not collect data",
  ],
  [
    "an image from another host",
    '<img src="https://evil.example/pixel.gif" alt="">',
    "03: an image from another host (evil.example)",
  ],
  [
    "a meeting (Zoom) link",
    '<p><a href="https://us06web.zoom.us/j/5550001">Zoom</a></p>',
    "03: the body carries a meeting (Zoom) address: use the BF join link",
  ],
  [
    "an http:// link",
    '<p><a href="http://www.bouncing-forward.com/conversation">Page</a></p>',
    "03: an http:// link: use https://",
  ],
  [
    "a stylesheet from another host",
    '<link rel="stylesheet" href="https://evil.example/x.css">',
    "03: a stylesheet from another host (evil.example)",
  ],
  [
    "a Preview link",
    '<p><a href="https://bouncing-forward-git-w3.vercel.app/conversation">Preview</a></p>',
    "03: the body carries a Preview (vercel.app) address: use www.bouncing-forward.com",
  ],
  [
    "a mailto: link",
    '<p><a href="mailto:info@bouncing-forward.com">Write to us</a></p>',
    "03: a mailto: link: emails link only to www.bouncing-forward.com pages and Mailchimp's merge-tag links",
  ],
  [
    "a joining link other than the stable BF one",
    '<p><a href="https://www.bouncing-forward.com/conversation/join?session=other">Join</a></p>',
    "03: a joining link that is not the stable BF join link (/conversation/join)",
  ],
];

/** Every placeholder: the words as text, the addresses as links and an image. */
const EVERY_PLACEHOLDER = [
  `<p>${[
    "HEADLINE",
    "SUBHEADLINE",
    "HOST",
    "DATE",
    "TIME",
    "ZONE",
    "DURATION",
    "OFFER_HEADING",
    "OFFER_BODY",
    "OFFER_CTA",
    "OFFER_CODE",
    "OFFER_DEADLINE",
  ]
    .map((name) => `{{${name}}}`)
    .join(" | ")}</p>`,
  `<p>${[
    "JOIN_URL",
    "CALENDAR_URL",
    "LANDING_URL",
    "REPLAY_PAGE_URL",
    "OFFER_URL",
    "SITE_URL",
  ]
    .map((name) => `<a href="{{${name}}}">${name.toLowerCase()}</a>`)
    .join(" ")} <img src="{{LOGO_URL}}" alt=""></p>`,
].join("\n");

test("§3d renderEmails and the ops tool share their placeholders and link origin, and render a template using every placeholder identically", async () => {
  assert.deepEqual([...render.EMAIL_PLACEHOLDERS], [...ops.EMAIL_PLACEHOLDERS]);
  assert.equal(render.EMAIL_LINK_ORIGIN, ops.EMAIL_LINK_ORIGIN);
  assert.equal(render.EMAIL_LOGO_URL, ops.EMAIL_LOGO_URL);
  for (const name of ops.EMAIL_PLACEHOLDERS) {
    assert.ok(EVERY_PLACEHOLDER.includes(`{{${name}}}`), name);
  }
  const text = template03With(EVERY_PLACEHOLDER);
  templateMock.EMAIL_TEMPLATES = {
    ...templatesModule.EMAIL_TEMPLATES,
    "03": text,
  };
  try {
    const byId = await assertParity(
      MC_EVENT,
      { ...EVENT_SETTINGS, BF_WEBINAR_OFFER_CODE: OFFER_CODE },
      { renderer: mockedRender, templates: templateFolderWith03(text) },
    );
    assert.ok(
      byId["03"].html.includes(
        '<a href="https://www.bouncing-forward.com/conversation">landing_url</a>',
      ),
    );
    assert.ok(
      byId["03"].html.includes(
        "A quiet hour to take stock | A free live conversation",
      ),
    );
  } finally {
    templateMock.EMAIL_TEMPLATES = templatesModule.EMAIL_TEMPLATES;
  }
});

test("§3d renderEmails refuses a template with an unknown placeholder, an open block, a foreign link or a script (and a base, form, foreign image, meeting, http, stylesheet, Preview, mailto or other joining link) — exactly as the ops tool does", async () => {
  // The stand-in renders exactly like the real module while unchanged.
  assert.deepEqual(
    mockedRender.renderEmails(MC_EVENT, EVENT_SETTINGS, NOW),
    render.renderEmails(MC_EVENT, EVENT_SETTINGS, NOW),
  );
  try {
    for (const [label, insert, problem] of TEMPLATE_FAULTS) {
      const text = template03With(insert);
      templateMock.EMAIL_TEMPLATES = {
        ...templatesModule.EMAIL_TEMPLATES,
        "03": text,
      };
      const result = mockedRender.renderEmails(MC_EVENT, EVENT_SETTINGS, NOW);
      assert.equal(result.ok, false, label);
      assert.deepEqual(result.problems, [problem], label);
      assert.equal(result.emails, undefined, `${label}: no email at all`);
      const tool = await opsEmails(MC_EVENT, EVENT_SETTINGS, {
        templates: templateFolderWith03(text),
      });
      assert.equal(tool.code, 1, `${label}: ${tool.printed}`);
      assert.ok(
        tool.printed.includes(`  PROBLEM  ${problem}\n`),
        `${label}: the ops tool reports the same problem\n${tool.printed}`,
      );
      assert.deepEqual(tool.files, [], `${label}: the ops tool wrote nothing`);
    }
  } finally {
    templateMock.EMAIL_TEMPLATES = templatesModule.EMAIL_TEMPLATES;
  }
});

test("§3d renderEmails refuses a dormant or unapproved event, two sessions, a meeting address or pending words in the words, an offer link off the site and invalid settings, never echoing a value", () => {
  assert.deepEqual(render.renderEmails(MC_EVENT, {}, NOW), {
    ok: false,
    problems: [
      "nothing to render: BF_WEBINAR_STARTS_AT is not set (the emails need the date and time)",
    ],
  });
  const unapproved = render.renderEmails(
    { ...MC_EVENT, approved: false },
    EVENT_SETTINGS,
    NOW,
  );
  assert.equal(unapproved.ok, false);
  assert.match(unapproved.problems.join("\n"), /pending approval/);
  const twoSessions = render.renderEmails(
    {
      ...MC_EVENT,
      sessions: [
        { id: "am", time: "0800" },
        { id: "pm", time: "1900" },
      ],
    },
    {
      ...EVENT_SETTINGS,
      BF_WEBINAR_STARTS_AT_PM: "2026-12-04T19:00:00+02:00",
      BF_WEBINAR_ZOOM_URL_PM: "https://us06web.zoom.us/j/2222222",
    },
    NOW,
  );
  assert.deepEqual(twoSessions.problems, [
    "the Webinar Manager renders one session per webinar, and this event has 2: use the operations tool's emails mode",
  ]);
  const zoomWords = render.renderEmails(
    { ...MC_EVENT, page: { ...FIXTURE_PAGE, host: ZOOM } },
    EVENT_SETTINGS,
    NOW,
  );
  assert.equal(zoomWords.ok, false);
  assert.match(zoomWords.problems.join("\n"), /meeting \(Zoom\) address/);
  assert.ok(!JSON.stringify(zoomWords).includes("1234567890"));
  const pending = render.renderEmails(
    {
      ...MC_EVENT,
      offer: {
        ...FIXTURE_OFFER,
        heading: "[Offer heading — pending approval]",
      },
    },
    EVENT_SETTINGS,
    NOW,
  );
  assert.equal(pending.ok, false);
  assert.match(pending.problems.join("\n"), /\[\.\.\. pending \.\.\.\]/);
  const offSite = render.renderEmails(
    {
      ...MC_EVENT,
      offer: { ...FIXTURE_OFFER, href: "https://evil.example/buy" },
    },
    EVENT_SETTINGS,
    NOW,
  );
  assert.equal(offSite.ok, false);
  assert.ok(
    offSite.problems.includes(
      "the offer link must be a path on this site, such as /premium",
    ),
  );
  const invalid = render.renderEmails(
    MC_EVENT,
    { ...EVENT_SETTINGS, BF_WEBINAR_ZOOM_URL: "https://evil.example/j/1" },
    NOW,
  );
  assert.deepEqual(invalid, {
    ok: false,
    problems: [
      "BF_WEBINAR_ZOOM_URL: missing or not an https address on an allowed meeting host",
    ],
  });
});

// ── The Mailchimp guard ────────────────────────────────────────────────────

const API = `https://${MC.server}.api.mailchimp.com/3.0`;
const LIST = `${API}/lists/${MC.audienceId}`;
const KNOWN = "fake000001";
const GOOD_SETTINGS = mm.campaignSettings(TITLE("02"), "A subject");
const GOOD_RECIPIENTS = {
  list_id: MC.audienceId,
  segment_opts: { saved_segment_id: 7 },
};
const QUARTER_TIME = {
  schedule_time: "2026-12-03T06:00:00+00:00",
  timewarp: false,
};
const MEMBER = "0123456789abcdef0123456789abcdef";
const ALL_ROUTES = [...new Set(Object.values(mm.PROFILES).flat())];

/** The policy of a run that found campaign KNOWN and may use these routes. */
function guardPolicy(routes) {
  return {
    settings: MC,
    routes,
    campaignIds: new Set([KNOWN]),
    titles: new Set([TITLE("02")]),
    segmentNames: new Set([SEAT, NAMES.registered]),
  };
}

/** A request's init: no body, raw text, or an object sent as JSON. */
function requestInit(method, body) {
  if (body === undefined) return { method };
  return {
    method,
    body: typeof body === "string" ? body : JSON.stringify(body),
  };
}

/** One sample request per allowed route. */
const ROUTE_SAMPLES = {
  account: ["GET", `${API}/?fields=pricing_plan_type`],
  audience: ["GET", `${LIST}?fields=id`],
  segments: ["GET", `${LIST}/segments?count=1000&offset=0`],
  campaigns: [
    "GET",
    `${API}/campaigns?list_id=${MC.audienceId}&count=1000&offset=0`,
  ],
  campaign: ["GET", `${API}/campaigns/${KNOWN}?fields=status`],
  "campaign-content": ["GET", `${API}/campaigns/${KNOWN}/content?fields=html`],
  "segment-create": [
    "POST",
    `${LIST}/segments`,
    { name: SEAT, static_segment: [] },
  ],
  "campaign-create": [
    "POST",
    `${API}/campaigns`,
    { type: "regular", recipients: GOOD_RECIPIENTS, settings: GOOD_SETTINGS },
  ],
  "campaign-update": [
    "PATCH",
    `${API}/campaigns/${KNOWN}`,
    { recipients: GOOD_RECIPIENTS, settings: GOOD_SETTINGS },
  ],
  "campaign-content-set": [
    "PUT",
    `${API}/campaigns/${KNOWN}/content`,
    { html: "<p>x</p>" },
  ],
  "campaign-schedule": [
    "POST",
    `${API}/campaigns/${KNOWN}/actions/schedule`,
    QUARTER_TIME,
  ],
  "campaign-unschedule": [
    "POST",
    `${API}/campaigns/${KNOWN}/actions/unschedule`,
  ],
};

/** Requests the guard must refuse whatever the operation: [method, address, body]. */
const FORBIDDEN = [
  // Provider actions other than schedule and unschedule, in any case.
  ["POST", `${API}/campaigns/${KNOWN}/actions/send`],
  ["POST", `${API}/campaigns/${KNOWN}/actions/SEND`],
  [
    "POST",
    `${API}/campaigns/${KNOWN}/actions/test`,
    { test_emails: ["a@b.c"], send_type: "html" },
  ],
  ["POST", `${API}/campaigns/${KNOWN}/actions/pause`],
  ["POST", `${API}/campaigns/${KNOWN}/actions/resume`],
  ["POST", `${API}/campaigns/${KNOWN}/actions/replicate`],
  ["POST", `${API}/campaigns/${KNOWN}/actions/cancel-send`],
  ["POST", `${API}/campaigns/${KNOWN}/actions/create-resend`],
  ["POST", `${API}/campaigns/${KNOWN}/actions/Schedule`, QUARTER_TIME],
  // Deleting anything; member and list writes; other resources.
  ["DELETE", `${API}/campaigns/${KNOWN}`],
  ["DELETE", `${LIST}/members/${MEMBER}`],
  ["POST", `${LIST}/members`, { email_address: "a@b.c", status: "subscribed" }],
  ["PUT", `${LIST}/members/${MEMBER}`, { email_address: "a@b.c" }],
  ["PATCH", `${LIST}/members/${MEMBER}`, { status: "unsubscribed" }],
  [
    "POST",
    `${LIST}/members/${MEMBER}/tags`,
    { tags: [{ name: "x", status: "active" }] },
  ],
  ["POST", `${LIST}/members/${MEMBER}/actions/delete-permanent`],
  ["PATCH", `${LIST}/segments/12`, { name: "x" }],
  ["DELETE", `${LIST}/segments/12`],
  ["POST", `${LIST}/segments/12`, { members_to_add: ["a@b.c"] }],
  ["DELETE", LIST],
  ["POST", `${API}/lists`, { name: "x" }],
  ["POST", `${API}/batches`, { operations: [] }],
  ["POST", `${API}/campaign-folders`, { name: "x" }],
  // Reads of addresses, other audiences, unfiltered or odd listings.
  ["GET", `${LIST}/members`],
  ["GET", `${LIST}/members/${MEMBER}`],
  ["GET", `${LIST}/segments/12/members`],
  ["GET", `${API}/lists/otheraudience/segments`],
  ["GET", `${API}/campaigns`],
  ["GET", `${API}/campaigns?list_id=otheraudience`],
  ["GET", `${API}/campaigns?list_id=${MC.audienceId}&count=-1`],
  ["GET", `${API}/campaigns/${KNOWN}?evil=1`],
  ["GET", `${API}/campaigns/${KNOWN}/send-checklist`],
  ["GET", `${API}/automations`],
  // Methods that are never used.
  ["HEAD", `${API}/campaigns?list_id=${MC.audienceId}`],
  ["OPTIONS", `${API}/`],
  // Addresses that are not this account's plain API address.
  ["GET", `https://evil.example/3.0/campaigns?list_id=${MC.audienceId}`],
  ["GET", "https://us1.api.mailchimp.com/3.0/"],
  ["GET", `http://${MC.server}.api.mailchimp.com/3.0/`],
  ["GET", `https://user:pass@${MC.server}.api.mailchimp.com/3.0/`],
  ["GET", `${API}/#fragment`],
  ["GET", `https://${MC.server}.api.mailchimp.com/3.0`],
  ["GET", `https://${MC.server}.api.mailchimp.com/2.0/`],
  ["GET", `${API}/campaigns/fake%30000001`],
  ["GET", `${API}/campaigns/../lists/${MC.audienceId}`],
  ["GET", `${API}//campaigns/${KNOWN}`],
  ["GET", `${API}/campaigns ?list_id=${MC.audienceId}`],
  // Campaign bodies other than a regular email, for this audience, with one
  // of the event's titles and the BF sender.
  [
    "POST",
    `${API}/campaigns`,
    { type: "plaintext", recipients: GOOD_RECIPIENTS, settings: GOOD_SETTINGS },
  ],
  [
    "POST",
    `${API}/campaigns`,
    {
      type: "regular",
      recipients: GOOD_RECIPIENTS,
      settings: { ...GOOD_SETTINGS, title: "another title" },
    },
  ],
  [
    "POST",
    `${API}/campaigns`,
    {
      type: "regular",
      recipients: GOOD_RECIPIENTS,
      settings: { ...GOOD_SETTINGS, from_name: "Someone" },
    },
  ],
  [
    "POST",
    `${API}/campaigns`,
    {
      type: "regular",
      recipients: GOOD_RECIPIENTS,
      settings: { ...GOOD_SETTINGS, reply_to: "someone@evil.example" },
    },
  ],
  [
    "POST",
    `${API}/campaigns`,
    {
      type: "regular",
      recipients: GOOD_RECIPIENTS,
      settings: { ...GOOD_SETTINGS, preview_text: "A preview" },
    },
  ],
  [
    "POST",
    `${API}/campaigns`,
    {
      type: "regular",
      recipients: GOOD_RECIPIENTS,
      settings: { ...GOOD_SETTINGS, subject_line: " " },
    },
  ],
  [
    "POST",
    `${API}/campaigns`,
    {
      type: "regular",
      recipients: { ...GOOD_RECIPIENTS, list_id: "otheraudience" },
      settings: GOOD_SETTINGS,
    },
  ],
  [
    "POST",
    `${API}/campaigns`,
    {
      type: "regular",
      recipients: { list_id: MC.audienceId, segment_opts: { match: "any" } },
      settings: GOOD_SETTINGS,
    },
  ],
  [
    "POST",
    `${API}/campaigns`,
    {
      type: "regular",
      recipients: GOOD_RECIPIENTS,
      settings: GOOD_SETTINGS,
      content_type: "html",
    },
  ],
  ["POST", `${API}/campaigns`, "{not json"],
  // Changes to a campaign this run did not find or create, or other fields.
  [
    "PATCH",
    `${API}/campaigns/notours99`,
    { recipients: GOOD_RECIPIENTS, settings: GOOD_SETTINGS },
  ],
  [
    "PATCH",
    `${API}/campaigns/${KNOWN}`,
    {
      recipients: GOOD_RECIPIENTS,
      settings: { ...GOOD_SETTINGS, title: "another title" },
    },
  ],
  ["PATCH", `${API}/campaigns/${KNOWN}`, { settings: GOOD_SETTINGS }],
  ["PUT", `${API}/campaigns/notours99/content`, { html: "<p>x</p>" }],
  [
    "PUT",
    `${API}/campaigns/${KNOWN}/content`,
    { html: "<p>x</p>", plain_text: "x" },
  ],
  ["PUT", `${API}/campaigns/${KNOWN}/content`, { html: "  " }],
  ["PUT", `${API}/campaigns/${KNOWN}/content`, { template: { id: 1 } }],
  // Schedules off the quarter hour, with Timewarp or batches, or not ours.
  [
    "POST",
    `${API}/campaigns/${KNOWN}/actions/schedule`,
    { schedule_time: "2026-12-03T06:10:00+00:00", timewarp: false },
  ],
  [
    "POST",
    `${API}/campaigns/${KNOWN}/actions/schedule`,
    { schedule_time: "2026-12-03T08:00:00+02:00", timewarp: false },
  ],
  [
    "POST",
    `${API}/campaigns/${KNOWN}/actions/schedule`,
    { schedule_time: "2026-12-03T06:00:00+00:00", timewarp: true },
  ],
  [
    "POST",
    `${API}/campaigns/${KNOWN}/actions/schedule`,
    {
      ...QUARTER_TIME,
      batch_delivery: { batch_count: 2, batch_delay: 5 },
    },
  ],
  ["POST", `${API}/campaigns/notours99/actions/schedule`, QUARTER_TIME],
  ["POST", `${API}/campaigns/${KNOWN}/actions/unschedule`, { now: true }],
  ["POST", `${API}/campaigns/notours99/actions/unschedule`],
  // Tags and segments other than the event's own, empty tags and tag rules.
  [
    "POST",
    `${LIST}/segments`,
    { name: "someone else's segment", static_segment: [] },
  ],
  ["POST", `${LIST}/segments`, { name: SEAT, static_segment: ["a@b.c"] }],
  [
    "POST",
    `${LIST}/segments`,
    {
      name: NAMES.registered,
      static_segment: [],
      options: { match: "any", conditions: [] },
    },
  ],
  [
    "POST",
    `${LIST}/segments`,
    {
      name: NAMES.registered,
      options: {
        match: "any",
        conditions: [
          {
            condition_type: "EmailAddress",
            field: "EMAIL",
            op: "contains",
            value: "@",
          },
        ],
      },
    },
  ],
  [
    "POST",
    `${LIST}/segments`,
    {
      name: NAMES.registered,
      options: {
        match: "any",
        conditions: Array.from({ length: 11 }, (_, index) => ({
          condition_type: "StaticSegment",
          field: "static_segment",
          op: "static_is",
          value: index + 1,
        })),
      },
    },
  ],
  [
    "POST",
    `${API}/lists/otheraudience/segments`,
    { name: SEAT, static_segment: [] },
  ],
];

test("§3e the guard refuses every forbidden method, address, query and body before anything is sent, naming no setting's value", async () => {
  const sent = [];
  const transport = async (input, init) => {
    sent.push({ input, init });
    return new Response("{}", { status: 200 });
  };
  const policy = guardPolicy(ALL_ROUTES);
  const guarded = mm.createGuardedFetch({ fetch: transport, ...policy });
  const refused = async (label, input, init) => {
    await assert.rejects(
      guarded(input, init),
      (error) => {
        assert.ok(
          error instanceof mm.RefusedRequestError,
          `${label}: ${error}`,
        );
        for (const secret of [MC.apiKey, MC.audienceId]) {
          assert.ok(
            !error.message.includes(secret),
            `${label}: ${error.message}`,
          );
        }
        return true;
      },
      label,
    );
  };
  for (const [method, address, body] of FORBIDDEN) {
    await refused(`${method} ${address}`, address, requestInit(method, body));
  }
  await refused("a Request object", new Request(`${API}/`));
  await refused("a body that is not text", `${API}/campaigns`, {
    method: "POST",
    body: {
      type: "regular",
      recipients: GOOD_RECIPIENTS,
      settings: GOOD_SETTINGS,
    },
  });
  await refused("a GET with a body", `${LIST}?fields=id`, {
    method: "GET",
    body: "{}",
  });
  assert.equal(sent.length, 0, "the transport was never called");
  assert.equal(guarded.refused.length, FORBIDDEN.length + 3);
  // A route of another operation is refused in each operation's profile.
  for (const [operation, routes] of Object.entries(mm.PROFILES)) {
    for (const [name, [method, address, body]] of Object.entries(
      ROUTE_SAMPLES,
    )) {
      if (routes.includes(name)) continue;
      assert.throws(
        () =>
          mm.authoriseRequest(
            address,
            requestInit(method, body),
            guardPolicy(routes),
          ),
        (error) =>
          error instanceof mm.RefusedRequestError &&
          /is not allowed in this operation/.test(error.message),
        `${operation}: ${name}`,
      );
    }
  }
});

test('§3e the guard lets each allowed route through (redirect "error", the method in capitals); each operation has exactly the routes it needs', async () => {
  const sent = [];
  const transport = async (input, init) => {
    sent.push({ input, init });
    return new Response("{}", { status: 200 });
  };
  const guarded = mm.createGuardedFetch({
    fetch: transport,
    ...guardPolicy(ALL_ROUTES),
  });
  const samples = Object.entries(ROUTE_SAMPLES);
  for (const [, [method, address, body]] of samples) {
    await guarded(address, requestInit(method.toLowerCase(), body));
  }
  assert.equal(sent.length, samples.length);
  for (const [index, [name, [method, address]]] of samples.entries()) {
    assert.equal(sent[index].input, address, name);
    assert.equal(sent[index].init.method, method, name);
    assert.equal(sent[index].init.redirect, "error", name);
  }
  assert.deepEqual(guarded.refused, []);
  const reads = [
    "account",
    "audience",
    "segments",
    "campaigns",
    "campaign",
    "campaign-content",
  ];
  assert.deepEqual(
    { ...mm.PROFILES },
    {
      status: reads,
      prepare: [
        ...reads,
        "segment-create",
        "campaign-create",
        "campaign-update",
        "campaign-content-set",
      ],
      schedule: [...reads, "campaign-schedule"],
      unschedule: [...reads, "campaign-unschedule"],
    },
  );
  for (const [operation, routes] of Object.entries(mm.PROFILES)) {
    for (const name of routes) {
      const [method, address, body] = ROUTE_SAMPLES[name];
      assert.equal(
        mm.authoriseRequest(
          address,
          requestInit(method, body),
          guardPolicy(routes),
        ),
        name,
        `${operation}: ${name}`,
      );
    }
  }
});

// ── An in-memory Mailchimp ─────────────────────────────────────────────────

/**
 * The ops tool's own fake holding BF's standing tags, plus the four routes
 * it does not serve: PATCH a campaign, PUT its content, and the schedule and
 * unschedule actions. Every request is recorded (method, path with the
 * audience id masked, body, redirect and cache modes, authorization).
 * `store` stands in for whatever Mailchimp does to the HTML it keeps;
 * `failWhen(method, path)` makes a request answer HTTP 500 while it is true.
 */
function managerFake({
  account,
  hang = false,
  store = (html) => html,
  failWhen = () => false,
  event = MC_EVENT,
} = {}) {
  const base = ops.createFakeMailchimp({
    settings: MC,
    ...(account ? { account } : {}),
  });
  for (const name of ["webinar", "premium", "newsletter"]) base.seedTag(name);
  const requests = [];
  const reply = (status, body) =>
    body === undefined
      ? new Response(null, { status })
      : new Response(JSON.stringify(body), {
          status,
          headers: { "content-type": "application/json" },
        });
  const fail = (status, title) =>
    reply(status, { title, status, detail: "fake detail", instance: "fake" });
  const view = (c) => ({
    id: c.id,
    type: c.type,
    status: c.status,
    send_time: c.sendTime,
    recipients: {
      list_id: c.listId,
      segment_opts:
        c.segmentId === null ? {} : { saved_segment_id: c.segmentId },
    },
    settings: { ...c.settings },
  });
  const find = (id) => base.state.campaigns.find((c) => c.id === id);
  async function fetch(input, init = {}) {
    const url = new URL(String(input));
    const method = String(init.method ?? "GET").toUpperCase();
    const path = url.pathname.slice("/3.0".length);
    const body =
      typeof init.body === "string" ? JSON.parse(init.body) : undefined;
    const authorization = new Headers(init.headers ?? {}).get("authorization");
    requests.push({
      method,
      path: path.split(MC.audienceId).join("{audience}"),
      body,
      redirect: init.redirect,
      cache: init.cache,
      authorization,
    });
    if (hang) return new Promise(() => {});
    if (authorization !== AUTH) return fail(401, "API Key Invalid");
    if (failWhen(method, requests.at(-1).path)) {
      return fail(500, "Internal Server Error");
    }
    let m;
    if (
      method === "PATCH" &&
      (m = /^\/campaigns\/([A-Za-z0-9]+)$/.exec(path))
    ) {
      const c = find(m[1]);
      if (!c) return fail(404, "Resource Not Found");
      if (c.status !== "save") return fail(400, "Bad Request");
      if (body.settings) Object.assign(c.settings, body.settings);
      if (body.recipients) {
        c.listId = body.recipients.list_id;
        c.segmentId = body.recipients.segment_opts?.saved_segment_id ?? null;
      }
      return reply(200, view(c));
    }
    if (
      method === "PUT" &&
      (m = /^\/campaigns\/([A-Za-z0-9]+)\/content$/.exec(path))
    ) {
      const c = find(m[1]);
      if (!c) return fail(404, "Resource Not Found");
      if (c.status !== "save") return fail(400, "Bad Request");
      c.html = store(body.html);
      c.plainText = "generated";
      return reply(200, { html: c.html, plain_text: c.plainText });
    }
    if (
      method === "POST" &&
      (m = /^\/campaigns\/([A-Za-z0-9]+)\/actions\/schedule$/.exec(path))
    ) {
      const c = find(m[1]);
      if (!c) return fail(404, "Resource Not Found");
      const when = Date.parse(body.schedule_time);
      if (c.status !== "save" || !Number.isFinite(when) || when % 900_000) {
        return fail(400, "Bad Request");
      }
      base.schedule(c.id, new Date(when));
      return reply(204);
    }
    if (
      method === "POST" &&
      (m = /^\/campaigns\/([A-Za-z0-9]+)\/actions\/unschedule$/.exec(path))
    ) {
      const c = find(m[1]);
      if (!c) return fail(404, "Resource Not Found");
      if (c.status !== "schedule") return fail(400, "Bad Request");
      base.unschedule(c.id);
      return reply(204);
    }
    return base.fetch(input, init);
  }
  return {
    base,
    fetch,
    requests,
    /** The campaigns carrying an email's exact title. */
    titled: (id) => base.campaignsTitled(TITLE(id, event)),
    /** The tags and segments carrying a name. */
    named: (name) => base.state.segments.filter((s) => s.name === name),
    /** Sets a campaign's status as Mailchimp would (sending, paused...). */
    setStatus: (id, status) => {
      find(id).status = status;
    },
  };
}

const deps = (fake, extra = {}) => ({
  fetch: fake.fetch,
  now: () => NOW,
  ...extra,
});
const levels = (report, level) =>
  report.steps.filter((step) => step.level === level).map((step) => step.text);
const allText = (report) =>
  report.steps.map((step) => `[${step.level}] ${step.text}`).join("\n");

/** A report holds no key, audience id, Zoom link, code or email body. */
function assertClean(report) {
  const json = JSON.stringify(report);
  for (const secret of SECRETS) {
    assert.ok(!json.includes(secret), `a report holds ${secret.slice(0, 4)}…`);
  }
  assert.doesNotMatch(json, /<html|<!doctype|<body/i, "no email body");
  assert.equal(report.ok, report.outcome === "done");
}

/**
 * Runs one operation against a fake: the report (checked clean, its write
 * count checked against the fake) and the requests it sent.
 */
async function runOp(fake, start) {
  const mark = fake.requests.length;
  const report = await start();
  const requests = fake.requests.slice(mark);
  const writes = requests.filter((request) => request.method !== "GET");
  assert.equal(report.writes, writes.length, "the report counts its writes");
  assertClean(report);
  return { report, requests, writes };
}

/** The rendered emails for an event and settings, by id. */
function renderedFor(event, settings) {
  const result = render.renderEmails(event, settings, NOW);
  assert.equal(result.ok, true, JSON.stringify(result.problems ?? null));
  return Object.fromEntries(result.emails.map((email) => [email.id, email]));
}

/** A fake holding a prepared webinar. */
async function preparedFake({
  event = MC_EVENT,
  settings = LIVE,
  ...options
} = {}) {
  const fake = managerFake({ event, ...options });
  const report = await mm.prepare(event, settings, deps(fake));
  assert.equal(report.outcome, "done", allText(report));
  return fake;
}

/** The fake's campaign id for each email (null when absent). */
/**
 * A rendered email as it is sent, apart from the fingerprint: without
 * Mailchimp's editing marks (W4). The templates and the fixture carry only
 * mc:edit, always in double quotes, so this needs none of the module's care.
 */
const withoutMarks = (html) => html.replace(/ mc:edit="[^"]*"/g, "");

const campaignIds = (fake) =>
  Object.fromEntries(IDS.map((id) => [id, fake.titled(id)[0]?.id ?? null]));

/** A saved-segment condition on a tag, as Mailchimp holds it. */
const condition = (fake, op, tag) => ({
  condition_type: "StaticSegment",
  field: "static_segment",
  op,
  value: fake.named(tag)[0].id,
});

/** Runs a mode of the ops tool against a fake's own (base) fetch. */
async function opsMode(argv, fake, env, event = MC_EVENT) {
  let printed = "";
  const code = await ops.runCli(argv, {
    env,
    event,
    modules: OPS_MODS,
    fetch: fake.base.fetch,
    now: () => NOW,
    runStore: ops.memoryRunStore(),
    stdout: (chunk) => {
      printed += chunk;
    },
    stderr: (chunk) => {
      printed += chunk;
    },
  });
  return { code, printed };
}

// ── Where Mailchimp may be used ────────────────────────────────────────────

test("§3e Mailchimp is used only on production or with BF_MANAGER_MAILCHIMP on: anywhere else, and without its settings, every operation answers unavailable and sends nothing", async () => {
  const allowed = (settings) => mm.mailchimpAvailability(settings).allowed;
  assert.equal(allowed({ VERCEL_ENV: "production" }), true);
  assert.equal(allowed({ VERCEL_ENV: "preview" }), false);
  assert.equal(allowed({ VERCEL_ENV: "development" }), false);
  assert.equal(allowed({ VERCEL_ENV: "Production" }), false);
  assert.equal(allowed({}), false);
  assert.equal(allowed({ BF_MANAGER_MAILCHIMP: "on" }), true);
  assert.equal(allowed({ BF_MANAGER_MAILCHIMP: " ON " }), true);
  assert.equal(allowed({ BF_MANAGER_MAILCHIMP: "yes" }), false);
  assert.equal(
    allowed({ BF_MANAGER_MAILCHIMP: "off", VERCEL_ENV: "preview" }),
    false,
  );
  const fake = managerFake();
  const preview = { ...EVENT_SETTINGS, ...MC_ENV, VERCEL_ENV: "preview" };
  const runs = [
    () => mm.prepare(MC_EVENT, preview, deps(fake)),
    () => mm.schedule(MC_EVENT, preview, deps(fake), NOW),
    () => mm.unschedule(MC_EVENT, preview, deps(fake), ["02"]),
    () => mm.status(MC_EVENT, preview, deps(fake)),
  ];
  for (const run of runs) {
    const { report } = await runOp(fake, run);
    assert.equal(report.outcome, "unavailable");
    assert.equal(report.writes, 0);
    assert.match(allText(report), /Mailchimp is not available here/);
  }
  assert.equal(fake.requests.length, 0, "a Preview sends nothing at all");
  const { report: planOnly } = await runOp(fake, () =>
    mm.status(MC_EVENT, preview, deps(fake)),
  );
  assert.deepEqual(
    planOnly.emails.map((row) => `${row.id}:${row.status}:${row.planned}`),
    IDS.map((id) => `${id}:unknown:true`),
    "the plan still shows, with Mailchimp's status unknown",
  );
  for (const missing of [
    { ...EVENT_SETTINGS, VERCEL_ENV: "production" },
    { ...LIVE, MAILCHIMP_API_KEY: "a-key-without-a-data-centre" },
    { ...LIVE, MAILCHIMP_AUDIENCE_ID: "not an id" },
  ]) {
    const { report } = await runOp(fake, () =>
      mm.prepare(MC_EVENT, missing, deps(fake)),
    );
    assert.equal(report.outcome, "unavailable");
    assert.match(levels(report, "problem").join("\n"), /settings are missing/);
  }
  assert.equal(fake.requests.length, 0);
});

// ── prepare ────────────────────────────────────────────────────────────────

test("§3e prepare from an empty audience: exactly the two tags, the two segments (the ops tool's rules) and drafts 02–07 with exact titles, segments, settings and the rendered HTML", async () => {
  const fake = managerFake();
  const { report, requests, writes } = await runOp(fake, () =>
    mm.prepare(MC_EVENT, LIVE, deps(fake)),
  );
  assert.equal(report.outcome, "done", allText(report));
  assert.equal(writes.length, 16, "2 tags, 2 segments, 6 x (create + content)");
  for (const request of requests) {
    assert.equal(request.redirect, "error");
    assert.equal(request.cache, "no-store");
    assert.equal(request.authorization, AUTH);
  }
  const segmentWrite = (body) => ["POST", "/lists/{audience}/segments", body];
  assert.deepEqual(
    writes.slice(0, 4).map((write) => [write.method, write.path, write.body]),
    [
      segmentWrite({ name: SEAT, static_segment: [] }),
      segmentWrite({ name: NO_OFFER_TAG, static_segment: [] }),
      segmentWrite({
        name: NAMES.registered,
        options: {
          match: "any",
          conditions: [condition(fake, "static_is", SEAT)],
        },
      }),
      segmentWrite({
        name: NAMES.nonBuyers,
        options: {
          match: "all",
          conditions: [
            condition(fake, "static_is", SEAT),
            condition(fake, "static_not", "premium"),
            condition(fake, "static_not", NO_OFFER_TAG),
          ],
        },
      }),
    ],
  );
  // The same tags and segments as the ops tool's setup.
  const layout = ops.campaignLayout(OPS_MODS.campaign.campaignFor(MC_EVENT), {
    names: OPS_MODS.timing.EMAIL_NAMES,
  });
  assert.deepEqual(
    layout.tags.map((tag) => tag.name),
    [SEAT, NO_OFFER_TAG],
  );
  assert.deepEqual(
    layout.segments.map((segment) => ({
      name: segment.name,
      options: {
        match: segment.match,
        conditions: segment.conditions.map((item) =>
          condition(fake, item.op, item.tag),
        ),
      },
    })),
    writes.slice(2, 4).map((write) => write.body),
  );
  assert.deepEqual(
    layout.drafts.map((draft) => draft.title),
    IDS.map((id) => TITLE(id)),
    "titles exactly as the ops tool's drafts",
  );
  // Each campaign: created, then its content set.
  const emails = renderedFor(MC_EVENT, LIVE);
  const registered = fake.named(NAMES.registered)[0].id;
  const nonBuyers = fake.named(NAMES.nonBuyers)[0].id;
  for (const [index, id] of IDS.entries()) {
    const [create, content] = writes.slice(4 + index * 2, 6 + index * 2);
    const [campaign] = fake.titled(id);
    assert.equal(fake.titled(id).length, 1, id);
    assert.deepEqual([create.method, create.path], ["POST", "/campaigns"], id);
    assert.deepEqual(create.body, {
      type: "regular",
      recipients: {
        list_id: MC.audienceId,
        segment_opts: {
          saved_segment_id: id === "06" || id === "07" ? nonBuyers : registered,
        },
      },
      settings: {
        title: TITLE(id),
        subject_line: emails[id].subject,
        preview_text: "",
        from_name: "Bouncing Forward",
        reply_to: "info@bouncing-forward.com",
      },
    });
    assert.deepEqual(
      [content.method, content.path],
      ["PUT", `/campaigns/${campaign.id}/content`],
      id,
    );
    assert.deepEqual(Object.keys(content.body), ["html"], id);
    assert.equal(content.body.html, mm.campaignHtml(emails[id].html), id);
    // The content is the rendered email, without Mailchimp's editing marks
    // (W4), plus one comment line, its SHA-256, just before </body> (the
    // Manager's content check).
    const sent = withoutMarks(emails[id].html);
    assert.notEqual(sent, emails[id].html, `${id}: the template has marks`);
    const mark = `<!-- bf-webinar-manager content ${sha256(emails[id].html)} -->\n`;
    assert.equal(content.body.html.split(mark).length, 2, id);
    assert.equal(
      content.body.html.indexOf(mark),
      sent.lastIndexOf("</body>"),
      id,
    );
    assert.equal(content.body.html.replace(mark, ""), sent, id);
    assert.doesNotMatch(content.body.html, /\bmc:edit\b/, id);
    assert.equal(campaign.status, "save", id);
    assert.equal(campaign.html, content.body.html, id);
  }
  assert.ok(
    !requests.some((request) => request.path.includes("/actions/")),
    "nothing scheduled or sent",
  );
  assert.match(
    levels(report, "ok").at(-1),
    /^prepare: done - 6 created, 0 updated, 0 already up to date; read back from Mailchimp and confirmed; 16 change\(s\) sent; nothing was scheduled or sent$/,
  );
});

test("§3e prepare is idempotent: a rerun makes zero writes, and the ops tool's own check finds no problem in what the Manager prepared", async () => {
  const fake = await preparedFake();
  const { report, writes } = await runOp(fake, () =>
    mm.prepare(MC_EVENT, LIVE, deps(fake)),
  );
  assert.equal(report.outcome, "done", allText(report));
  assert.equal(writes.length, 0);
  assert.equal(
    levels(report, "ok").filter((text) => /already up to date$/.test(text))
      .length,
    6,
  );
  assert.match(
    allText(report),
    /prepare: everything was already in place \(6 draft\(s\) up to date\); nothing was changed, scheduled or sent/,
  );
  const check = await opsMode(["check"], fake, {
    ...EVENT_SETTINGS,
    ...MC_ENV,
  });
  assert.equal(check.code, 0, check.printed);
  assert.deepEqual(
    check.printed.split("\n").filter((line) => line.includes("PROBLEM")),
    [],
    check.printed,
  );
  assert.match(check.printed, /check: 0 problem\(s\)/);
});

test("§3e prepare without an offer: the same tags and segments, drafts 02–05 only (06 and 07 never created)", async () => {
  const fake = managerFake();
  const { report, writes } = await runOp(fake, () =>
    mm.prepare(MC_EVENT, LIVE_NO_OFFER, deps(fake)),
  );
  assert.equal(report.outcome, "done", allText(report));
  assert.equal(writes.length, 12, "2 tags, 2 segments, 4 x (create + content)");
  for (const name of [SEAT, NO_OFFER_TAG, NAMES.registered, NAMES.nonBuyers]) {
    assert.equal(fake.named(name).length, 1, name);
  }
  assert.deepEqual(
    IDS.map((id) => fake.titled(id).length),
    [1, 1, 1, 1, 0, 0],
  );
  const emails = renderedFor(MC_EVENT, LIVE_NO_OFFER);
  assert.equal(
    fake.titled("05")[0].html,
    mm.campaignHtml(emails["05"].html),
    "05 without its offer blocks",
  );
  assert.ok(
    levels(report, "info").includes(
      "06 and 07 are not prepared: there is no offer",
    ),
  );
  const again = await runOp(fake, () =>
    mm.prepare(MC_EVENT, LIVE_NO_OFFER, deps(fake)),
  );
  assert.equal(again.writes.length, 0);
});

test("§3e prepare creates only what is missing: an existing seat tag and segment are reused", async () => {
  const fake = managerFake();
  const seat = fake.base.seedTag(SEAT);
  const registered = fake.base.seedSegment({
    name: NAMES.registered,
    match: "any",
    conditions: [{ op: "static_is", tag: SEAT }],
  });
  const { report, writes } = await runOp(fake, () =>
    mm.prepare(MC_EVENT, LIVE, deps(fake)),
  );
  assert.equal(report.outcome, "done", allText(report));
  assert.equal(writes.length, 14, "1 tag, 1 segment, 6 x (create + content)");
  assert.deepEqual(
    writes.slice(0, 2).map((write) => write.body.name),
    [NO_OFFER_TAG, NAMES.nonBuyers],
  );
  assert.equal(writes[1].body.options.conditions[0].value, seat.id);
  assert.deepEqual(fake.named(SEAT), [seat]);
  assert.equal(fake.named(NAMES.registered).length, 1);
  assert.equal(
    writes[2].body.recipients.segment_opts.saved_segment_id,
    registered.id,
  );
  assert.ok(levels(report, "ok").includes(`the seat tag ${SEAT} is in place`));
});

test("§3e prepare updates a draft where it differs (settings, audience, words) and nothing else", async () => {
  const fake = await preparedFake();
  const ids = campaignIds(fake);
  fake.base.setSettings(ids["03"], {
    subject_line: "[PENDING subject: 03]",
    reply_to: "",
  });
  fake.base.setContent(ids["03"], "<p>old words</p>");
  fake.base.setContent(ids["04"], "<p>old words</p>");
  const nonBuyers = fake.named(NAMES.nonBuyers)[0].id;
  const registered = fake.named(NAMES.registered)[0].id;
  fake.titled("05")[0].segmentId = nonBuyers;
  const { report, writes } = await runOp(fake, () =>
    mm.prepare(MC_EVENT, LIVE, deps(fake)),
  );
  assert.equal(report.outcome, "done", allText(report));
  const emails = renderedFor(MC_EVENT, LIVE);
  const recipients = {
    list_id: MC.audienceId,
    segment_opts: { saved_segment_id: registered },
  };
  assert.deepEqual(
    writes.map((write) => [write.method, write.path, write.body]),
    [
      [
        "PATCH",
        `/campaigns/${ids["03"]}`,
        {
          recipients,
          settings: mm.campaignSettings(TITLE("03"), emails["03"].subject),
        },
      ],
      [
        "PUT",
        `/campaigns/${ids["03"]}/content`,
        { html: mm.campaignHtml(emails["03"].html) },
      ],
      [
        "PUT",
        `/campaigns/${ids["04"]}/content`,
        { html: mm.campaignHtml(emails["04"].html) },
      ],
      [
        "PATCH",
        `/campaigns/${ids["05"]}`,
        {
          recipients,
          settings: mm.campaignSettings(TITLE("05"), emails["05"].subject),
        },
      ],
    ],
  );
  assert.equal(
    fake.titled("03")[0].settings.reply_to,
    "info@bouncing-forward.com",
  );
  assert.equal(fake.titled("05")[0].segmentId, registered);
  assert.match(
    allText(report),
    /prepare: done - 0 created, 3 updated, 3 already up to date/,
  );
  const again = await runOp(fake, () => mm.prepare(MC_EVENT, LIVE, deps(fake)));
  assert.equal(again.writes.length, 0);
});

test("§3e prepare never touches a scheduled, sending or sent campaign: each is reported (older words flagged), while drafts are still brought up to date", async () => {
  const fake = await preparedFake();
  const ids = campaignIds(fake);
  fake.base.schedule(ids["02"], at("2026-12-03T06:00:00Z"));
  fake.base.setSettings(ids["02"], { subject_line: "An older subject" });
  fake.setStatus(ids["03"], "sending");
  fake.base.setContent(ids["04"], "<p>older words</p>");
  fake.base.markSent(ids["04"]);
  fake.base.setContent(ids["05"], "<p>older words</p>");
  const { report, writes } = await runOp(fake, () =>
    mm.prepare(MC_EVENT, LIVE, deps(fake)),
  );
  assert.equal(report.outcome, "done", allText(report));
  assert.deepEqual(
    writes.map((write) => `${write.method} ${write.path}`),
    [`PUT /campaigns/${ids["05"]}/content`],
    "only the draft that differs",
  );
  const text = allText(report);
  assert.match(
    text,
    /\[info\] 02 See you tomorrow: ".*" is scheduled for Thursday 3 December 2026 08:00 SAST \(11:30 IST\) in Mailchimp, so it is left untouched/,
  );
  assert.match(
    text,
    /\[warn\] 02 See you tomorrow: it carries older words or settings: to change it, unschedule it, prepare again, then schedule/,
  );
  assert.match(
    text,
    /\[info\] 03 Starting in one hour: ".*" is sending now in Mailchimp, so it is left untouched/,
  );
  assert.doesNotMatch(text, /03 Starting in one hour: it (?:carries|went out)/);
  assert.match(
    text,
    /\[info\] 04 We’re live: ".*" is already sent in Mailchimp, so it is left untouched/,
  );
  assert.match(
    text,
    /\[warn\] 04 We’re live: it went out with older words or settings; nothing can change it now/,
  );
  assert.equal(fake.titled("02")[0].settings.subject_line, "An older subject");
  assert.equal(fake.titled("04")[0].html, "<p>older words</p>");
});

test("§3e prepare refuses with zero writes: duplicate titles, a campaign in another status, a segment with another rule, a twice-made tag, a missing standing tag", async () => {
  const refused = async (fake, pattern, label) => {
    const { report, writes } = await runOp(fake, () =>
      mm.prepare(MC_EVENT, LIVE, deps(fake)),
    );
    assert.equal(report.outcome, "refused", `${label}: ${allText(report)}`);
    assert.equal(writes.length, 0, label);
    assert.match(levels(report, "problem").join("\n"), pattern, label);
    assert.match(
      allText(report),
      /nothing was changed in Mailchimp: fix the problems above, then prepare again/,
    );
  };
  // Two campaigns with 04's title, while 03 also has a draft to update.
  const twins = await preparedFake();
  twins.base.seedCampaign({
    segmentId: twins.titled("04")[0].segmentId,
    settings: { title: TITLE("04") },
  });
  twins.base.setContent(twins.titled("03")[0].id, "<p>older words</p>");
  await refused(
    twins,
    /04 We’re live: 2 campaigns in Mailchimp share the title ".*": keep one \(delete or rename the others in Mailchimp\), then prepare again/,
    "duplicate titles",
  );
  const paused = await preparedFake();
  paused.setStatus(paused.titled("03")[0].id, "paused");
  await refused(
    paused,
    /03 Starting in one hour: ".*" is in the status "paused" in Mailchimp, so the Manager cannot update it/,
    "a paused campaign",
  );
  const otherRule = managerFake();
  otherRule.base.seedTag(SEAT);
  otherRule.base.seedSegment({
    name: NAMES.registered,
    match: "all",
    conditions: [{ op: "static_is", tag: SEAT }],
  });
  await refused(otherRule, /with a different rule/, "another rule");
  const twice = managerFake();
  twice.base.seedTag(SEAT);
  twice.base.seedTag(SEAT);
  await refused(
    twice,
    new RegExp(`the tag ${SEAT} exists 2 times`),
    "a twin tag",
  );
  const bare = managerFake();
  bare.base.state.segments = bare.base.state.segments.filter(
    (segment) => segment.name !== "premium",
  );
  await refused(bare, /the buyer tag premium is missing/, "no premium tag");
});

test("§3e prepare recognises the ops tool's own setup and drafts (same names and rules) and updates its placeholder drafts in place", async () => {
  const fake = managerFake();
  for (const mode of ["setup", "drafts"]) {
    const run = await opsMode([mode, "--confirm"], fake, {
      ...EVENT_SETTINGS,
      ...MC_ENV,
    });
    assert.equal(run.code, 0, `${mode}: ${run.printed}`);
  }
  assert.equal(
    fake.titled("02")[0].settings.from_name,
    "[PENDING sender name]",
  );
  const segments = fake.base.state.segments.length;
  const { report, writes } = await runOp(fake, () =>
    mm.prepare(MC_EVENT, LIVE, deps(fake)),
  );
  assert.equal(report.outcome, "done", allText(report));
  assert.equal(
    fake.base.state.segments.length,
    segments,
    "no new tag or segment",
  );
  assert.equal(writes.length, 12, "6 x (PATCH + PUT)");
  for (const id of IDS) {
    const [campaign] = fake.titled(id);
    assert.equal(fake.titled(id).length, 1, id);
    assert.equal(campaign.settings.from_name, "Bouncing Forward", id);
    assert.equal(campaign.settings.reply_to, "info@bouncing-forward.com", id);
    assert.equal(campaign.settings.preview_text, "", id);
  }
});

test("§3e prepare without an offer leaves an existing 06 alone, warning when it is scheduled", async () => {
  const fake = await preparedFake();
  fake.base.schedule(fake.titled("06")[0].id, at("2026-12-08T07:00:00Z"));
  const { report, writes } = await runOp(fake, () =>
    mm.prepare(MC_EVENT, LIVE_NO_OFFER, deps(fake)),
  );
  assert.equal(report.outcome, "done", allText(report));
  assert.deepEqual(
    writes.map((write) => `${write.method} ${write.path}`),
    [`PUT /campaigns/${fake.titled("05")[0].id}/content`],
    "05 loses its offer blocks; 06 and 07 are not touched",
  );
  assert.match(
    levels(report, "warn").join("\n"),
    /06 Your questions answered: ".*" is scheduled for Tuesday 8 December 2026 09:00 SAST \(12:30 IST\), but there is no offer: it must not go out, so unschedule it/,
  );
  assert.match(
    levels(report, "info").join("\n"),
    /07 Last day: not needed without an offer; ".*" is left untouched/,
  );
});

/** Applies a change to the HTML outside its comments, which stay as written. */
const outsideComments = (html, change) =>
  html
    .split(/(<!--[\s\S]*?-->)/)
    .map((part, index) => (index % 2 === 1 ? part : change(part)))
    .join("");

test("§3e the content check compares the email, not its formatting: a reformatted copy is current (a rerun changes nothing); a copy that lost its comments, or gained a <meta> in <head>, fails closed (Codex W3 round 4)", async () => {
  // Mailchimp keeps the HTML with CRLF: still current.
  const reformatted = managerFake({
    store: (html) => html.replace(/\n/g, "\r\n"),
  });
  const first = await runOp(reformatted, () =>
    mm.prepare(MC_EVENT, LIVE, deps(reformatted)),
  );
  assert.equal(first.report.outcome, "done", allText(first.report));
  const again = await runOp(reformatted, () =>
    mm.prepare(MC_EVENT, LIVE, deps(reformatted)),
  );
  assert.equal(again.writes.length, 0, "a rerun still changes nothing");
  // Mailchimp writes the markup its own way and drops the fingerprint:
  // other quotes, the link or image source last inside its tag, capital
  // tags, entities as characters and characters as entities (the "→" in
  // every email's words as &rarr;), no indentation. The words and links are
  // the same, each in its place: current.
  const reserialised = managerFake({
    store: (html) =>
      outsideComments(
        html.replace(/<!-- bf-webinar-manager content [0-9a-f]{64} -->\n/, ""),
        (part) =>
          part
            .replace(/ (href|src|alt)="([^"']*)"/g, " $1='$2'")
            .replace(/<(a|img) ((?:href|src)='[^']*') ([^>]*)>/g, "<$1 $3 $2>")
            .replace(
              /<(\/?)(p|td|a|table|img)\b/g,
              (_whole, slash, name) => `<${slash}${name.toUpperCase()}`,
            )
            .replace(/&nbsp;/g, " ")
            .replace(/’/g, "&rsquo;")
            .replace(/→/g, "&rarr;")
            .replace(/&amp;/g, "&#38;")
            .replace(/\n[ \t]+/g, "\n"),
      ),
  });
  const kept = await runOp(reserialised, () =>
    mm.prepare(MC_EVENT, LIVE, deps(reserialised)),
  );
  assert.equal(kept.report.outcome, "done", allText(kept.report));
  const stored03 = reserialised.titled("03")[0].html;
  assert.ok(
    !stored03.includes("bf-webinar-manager") && stored03.includes("<P "),
    "the copy Mailchimp keeps differs from what was sent",
  );
  assert.match(
    stored03,
    /<IMG width="216" alt='Bouncing Forward' style="[^"]*" src='[^']*'>/,
    "attributes in another order inside a tag",
  );
  assert.match(
    stored03,
    />Join on Zoom &rarr;<\/A>/,
    "the join button's arrow written as an entity",
  );
  const rerun = await runOp(reserialised, () =>
    mm.prepare(MC_EVENT, LIVE, deps(reserialised)),
  );
  assert.equal(rerun.writes.length, 0, "a rerun changes nothing");
  const { report: seen } = await runOp(reserialised, () =>
    mm.status(MC_EVENT, LIVE, deps(reserialised)),
  );
  assert.deepEqual(
    seen.emails.map((row) => row.upToDate),
    [true, true, true, true, true, true],
  );
  // Mailchimp drops every comment (Outlook's buttons with them): the
  // read-back cannot confirm the email, so the run fails instead of claiming
  // success.
  const stripped = managerFake({
    store: (html) => html.replace(/<!--[\s\S]*?-->/g, ""),
  });
  const { report } = await runOp(stripped, () =>
    mm.prepare(MC_EVENT, LIVE, deps(stripped)),
  );
  assert.equal(report.outcome, "failed", allText(report));
  assert.equal(
    levels(report, "problem").filter((text) =>
      /^after the changes: 0[2-7] .*: Mailchimp did not keep the email's words as sent; check it in Mailchimp$/.test(
        text,
      ),
    ).length,
    6,
  );
  // Mailchimp adds a tag of its own to <head> (whether it does is
  // UNVERIFIED). Until Codex W3 round 4 a tag without a link or an image was
  // set aside, so this copy counted as current; every tag is compared now,
  // since one in <head> can restyle or hide the email. The read-back cannot
  // confirm the email, so the run fails closed.
  const tagged = managerFake({
    store: (html) =>
      html.replace(
        "<head>",
        '<head><meta name="generator" content="mailchimp">',
      ),
  });
  const { report: added } = await runOp(tagged, () =>
    mm.prepare(MC_EVENT, LIVE, deps(tagged)),
  );
  assert.equal(added.outcome, "failed", allText(added));
  assert.equal(
    levels(added, "problem").filter((text) =>
      /^after the changes: 0[2-7] .*: Mailchimp did not keep the email's words as sent; check it in Mailchimp$/.test(
        text,
      ),
    ).length,
    6,
  );
});

test("§3e a copy edited in Mailchimp is never current, whatever fingerprint it still carries (a changed button link, a deleted paragraph, changed words, an Outlook button's link, an image's alternative text): status flags it, schedule refuses with zero writes, prepare puts the email back", async () => {
  const edits = [
    [
      "a changed button link",
      (html) =>
        html.replace(
          /<a href="[^"]*"( target="_blank" class="btn")/,
          '<a href="https://elsewhere.example/"$1',
        ),
    ],
    [
      "a deleted paragraph",
      (html) => html.replace(/<p [^>]*>At [\s\S]*?<\/p>/, ""),
    ],
    [
      "changed words",
      (html) => html.replace("See you soon,", "See you later,"),
    ],
    [
      "an Outlook button's link",
      (html) =>
        html.replace(
          /(<v:roundrect\b[^>]*\bhref=")[^"]*/,
          "$1https://elsewhere.example/",
        ),
    ],
    [
      "an image's alternative text",
      (html) => html.replace(/alt="[^"]*"/, 'alt="Something else"'),
    ],
  ];
  for (const [label, edit] of edits) {
    const fake = await preparedFake();
    const [campaign03] = fake.titled("03");
    const edited = edit(campaign03.html);
    assert.notEqual(edited, campaign03.html, `${label}: the edit applies`);
    assert.match(
      edited,
      /<!-- bf-webinar-manager content [0-9a-f]{64} -->/,
      `${label}: the fingerprint is still there`,
    );
    fake.base.setContent(campaign03.id, edited);
    const { report: seen } = await runOp(fake, () =>
      mm.status(MC_EVENT, LIVE, deps(fake)),
    );
    assert.deepEqual(
      seen.emails.map((row) => [row.id, row.upToDate]),
      IDS.map((id) => [id, id !== "03"]),
      label,
    );
    await refusedSchedule(
      fake,
      LIVE,
      NOW,
      /03 Starting in one hour: the draft ".*" does not carry the current words, subject, sender or segment: prepare first/,
      label,
    );
    const { report, writes } = await runOp(fake, () =>
      mm.prepare(MC_EVENT, LIVE, deps(fake)),
    );
    assert.equal(report.outcome, "done", `${label}: ${allText(report)}`);
    assert.deepEqual(
      writes.map((write) => `${write.method} ${write.path}`),
      [`PUT /campaigns/${campaign03.id}/content`],
      `${label}: only 03's words are written again`,
    );
    assert.equal(
      fake.titled("03")[0].html,
      mm.campaignHtml(renderedFor(MC_EVENT, LIVE)["03"].html),
      label,
    );
  }
});

/** Replaces one match of `pattern` (which must be there) through `change`. */
const replaceOnce = (html, pattern, change) => {
  assert.match(html, pattern);
  return html.replace(pattern, change);
};
/** Email 04's join button and its footer's unsubscribe link, as rendered. */
const JOIN_BUTTON = /<a href="([^"]*)"( target="_blank" class="btn")/;
const UNSUBSCRIBE =
  /<a href="(\*\|UNSUB\|\*)"( target="_blank" style="[^"]*">)Unsubscribe<\/a>/;
const LOGO = /<img src="[^"]*" width="216" alt="Bouncing Forward"[^>]*>/;

test("Codex W3 round 3 #1: a copy whose links, image or alternative text changed places is never current, the same words and fingerprint notwithstanding (email 04's join button and its unsubscribe link exchanged; the logo moved to the footer; its alternative text moved onto the join button; the join words moved into the unsubscribe link): status flags it, schedule refuses with zero writes, prepare puts the email back", async () => {
  const edits = [
    [
      "the join button's link and the unsubscribe link exchanged",
      (html) => {
        const join = JOIN_BUTTON.exec(html)[1];
        const swapped = replaceOnce(
          html,
          JOIN_BUTTON,
          (_whole, _href, rest) => `<a href="*|UNSUB|*"${rest}`,
        );
        return replaceOnce(
          swapped,
          UNSUBSCRIBE,
          (_whole, _href, rest) => `<a href="${join}"${rest}Unsubscribe</a>`,
        );
      },
    ],
    [
      "the logo moved to the footer",
      (html) => {
        const logo = LOGO.exec(html)[0];
        return replaceOnce(
          replaceOnce(html, LOGO, ""),
          /(>)(Bouncing Forward<\/p>)/,
          (_whole, open, rest) => `${open}${logo}${rest}`,
        );
      },
    ],
    [
      "the logo's alternative text moved onto the join button",
      (html) =>
        replaceOnce(
          replaceOnce(html, / alt="Bouncing Forward"/, ""),
          JOIN_BUTTON,
          (_whole, href, rest) =>
            `<a href="${href}" alt="Bouncing Forward"${rest}`,
        ),
    ],
    [
      "the join words moved into the unsubscribe link (an empty join link left before it)",
      (html) => {
        const join = JOIN_BUTTON.exec(html)[1];
        const moved = replaceOnce(
          html,
          JOIN_BUTTON,
          (_whole, _href, rest) =>
            `<a href="${join}" target="_blank" style="display:none"></a><a href="*|UNSUB|*"${rest}`,
        );
        return replaceOnce(moved, UNSUBSCRIBE, "Unsubscribe");
      },
    ],
  ];
  const rendered04 = renderedFor(MC_EVENT, LIVE)["04"].html;
  for (const [label, edit] of edits) {
    const fake = await preparedFake();
    const [campaign04] = fake.titled("04");
    assert.equal(campaign04.html, mm.campaignHtml(rendered04), label);
    const edited = edit(campaign04.html);
    assert.notEqual(edited, campaign04.html, `${label}: the edit applies`);
    assert.match(
      edited,
      /<!-- bf-webinar-manager content [0-9a-f]{64} -->/,
      `${label}: the fingerprint is still there`,
    );
    // The words a reader sees are the same, in the same order.
    const words = (html) =>
      html
        .replace(/<!--[\s\S]*?-->/g, " ")
        .replace(/<(head|style|title)\b[\s\S]*?<\/\1>/gi, " ")
        .replace(/<[^>]*>/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    assert.equal(words(edited), words(campaign04.html), `${label}: same words`);
    fake.base.setContent(campaign04.id, edited);
    const { report: seen } = await runOp(fake, () =>
      mm.status(MC_EVENT, LIVE, deps(fake)),
    );
    assert.deepEqual(
      seen.emails.map((row) => [row.id, row.upToDate]),
      IDS.map((id) => [id, id !== "04"]),
      label,
    );
    await refusedSchedule(
      fake,
      LIVE,
      NOW,
      /04 We.re live: the draft ".*" does not carry the current words, subject, sender or segment: prepare first/,
      label,
    );
    const { report, writes } = await runOp(fake, () =>
      mm.prepare(MC_EVENT, LIVE, deps(fake)),
    );
    assert.equal(report.outcome, "done", `${label}: ${allText(report)}`);
    assert.deepEqual(
      writes.map((write) => `${write.method} ${write.path}`),
      [`PUT /campaigns/${campaign04.id}/content`],
      `${label}: only 04's words are written again`,
    );
    assert.equal(fake.titled("04")[0].html, mm.campaignHtml(rendered04), label);
  }
});

/** Email 04's join button whole: its link, its style and its words. */
const JOIN_WHOLE =
  /<a href="([^"]*)" target="_blank" class="btn" style="([^"]*)">Join the conversation →<\/a>/;
/** The logo's link to the site, and the logo's image source, as rendered. */
const LOGO_LINK =
  /<a href="(https:\/\/www\.bouncing-forward\.com)"( target="_blank")/;
const LOGO_SOURCE = /<img src="([^"]*)"( width="216" alt="Bouncing Forward")/;
/** The paragraph after email 04's join button. */
const LATE_ARRIVALS = /<p [^>]*>Late arrivals are welcome\.<\/p>/;
const ELSEWHERE_IMAGE = "https://elsewhere.example/other.png";
const CANCELLED = "This webinar is cancelled; do not join.";

/**
 * Puts each edit of email 04's prepared copy (its fingerprint kept) in the
 * fake Mailchimp, then expects: status flags 04 alone, schedule refuses
 * with zero writes, and prepare writes 04's content back, alone.
 */
async function assertEdited04NeverCurrent(edits) {
  const rendered04 = renderedFor(MC_EVENT, LIVE)["04"].html;
  for (const [label, edit] of edits) {
    const fake = await preparedFake();
    const [campaign04] = fake.titled("04");
    assert.equal(campaign04.html, mm.campaignHtml(rendered04), label);
    const edited = edit(campaign04.html);
    assert.notEqual(edited, campaign04.html, `${label}: the edit applies`);
    assert.match(
      edited,
      /<!-- bf-webinar-manager content [0-9a-f]{64} -->/,
      `${label}: the fingerprint is still there`,
    );
    fake.base.setContent(campaign04.id, edited);
    const { report: seen } = await runOp(fake, () =>
      mm.status(MC_EVENT, LIVE, deps(fake)),
    );
    assert.deepEqual(
      seen.emails.map((row) => [row.id, row.upToDate]),
      IDS.map((id) => [id, id !== "04"]),
      label,
    );
    await refusedSchedule(
      fake,
      LIVE,
      NOW,
      /04 We.re live: the draft ".*" does not carry the current words, subject, sender or segment: prepare first/,
      label,
    );
    const { report, writes } = await runOp(fake, () =>
      mm.prepare(MC_EVENT, LIVE, deps(fake)),
    );
    assert.equal(report.outcome, "done", `${label}: ${allText(report)}`);
    assert.deepEqual(
      writes.map((write) => `${write.method} ${write.path}`),
      [`PUT /campaigns/${campaign04.id}/content`],
      `${label}: only 04's words are written again`,
    );
    assert.equal(fake.titled("04")[0].html, mm.campaignHtml(rendered04), label);
  }
}

test("Codex W3 round 3 #1, a tag a mail program reads otherwise: a second link after a slash or run into a quoted value ahead of the join button's own, the logo's link unquoted holding \"=\", a second image source after a slash, a join button hidden from the check by a quote inside an attribute's name, a no-break space after the join button's name: email 04 is never current (status flags it, schedule refuses with zero writes, prepare puts the email back); a capital doctype, \"/>\" endings and plain unquoted values still are", async () => {
  // How a browser reads each edit (Chromium, with the network blocked): the
  // join button goes to *|UNSUB|* (the first of two links counts); the
  // logo's link goes to elsewhere.example (the unquoted value runs past
  // "="); the logo shows another image; a second "Join the conversation →"
  // button goes to *|UNSUB|* while the real one is hidden; the join button
  // is no link at all (its name runs on past the no-break space). The old
  // check counted every one of them as current.
  await assertEdited04NeverCurrent([
    [
      "a second link after a slash, before the join button's own",
      (html) =>
        replaceOnce(
          html,
          JOIN_BUTTON,
          (_whole, href, rest) => `<a/href="*|UNSUB|*" href="${href}"${rest}`,
        ),
    ],
    [
      "a second link run into a quoted value, before the join button's own",
      (html) =>
        replaceOnce(
          html,
          JOIN_BUTTON,
          (_whole, href, rest) =>
            `<a title=""href="*|UNSUB|*" href="${href}"${rest}`,
        ),
    ],
    [
      'the logo\'s link unquoted, holding "="',
      (html) =>
        replaceOnce(
          html,
          LOGO_LINK,
          (_whole, href, rest) => `<a href=${href}=@elsewhere.example/${rest}`,
        ),
    ],
    [
      "a second image source after a slash, before the logo's own",
      (html) =>
        replaceOnce(
          html,
          LOGO_SOURCE,
          (_whole, src, rest) =>
            `<img/src="${ELSEWHERE_IMAGE}" src="${src}"${rest}`,
        ),
    ],
    [
      "a join button to *|UNSUB|* hidden from the check by a quote inside an attribute's name (the real one hidden from the reader)",
      (html) =>
        replaceOnce(
          html,
          JOIN_WHOLE,
          (_whole, href, style) =>
            `<a href="${href}" target="_blank" class="btn" style="display:none">Join the conversation →</a>` +
            `<b x"><a/href='*|UNSUB|*' target='_blank' class='btn' style='${style}'>Join the conversation →</a><i "y>`,
        ),
    ],
    [
      "a no-break space after the join button's name",
      (html) =>
        replaceOnce(
          html,
          JOIN_BUTTON,
          (_whole, href, rest) => `<a x href="${href}"${rest}`,
        ),
    ],
  ]);
  // Markup that every reader reads alike still counts as current: a capital
  // doctype, "/>" closing the empty tags, plain values without quotes.
  const fake = await preparedFake();
  const [campaign04] = fake.titled("04");
  const alike = outsideComments(campaign04.html, (part) =>
    part
      .replace("<!doctype html>", "<!DOCTYPE html>")
      .replace(/<(meta|link|img)\b([^>]*)>/g, "<$1$2 />")
      .replace(
        / (width|height|border|cellpadding|cellspacing)="([0-9]+%?)"/g,
        " $1=$2",
      ),
  );
  assert.match(
    alike,
    /<!DOCTYPE html>[\s\S]*<img src="[^"]*" width=216 [^>]* \/>/,
  );
  fake.base.setContent(campaign04.id, alike);
  const { report: seen } = await runOp(fake, () =>
    mm.status(MC_EVENT, LIVE, deps(fake)),
  );
  assert.deepEqual(
    seen.emails.map((row) => row.upToDate),
    [true, true, true, true, true, true],
  );
  const { writes } = await runOp(fake, () =>
    mm.prepare(MC_EVENT, LIVE, deps(fake)),
  );
  assert.equal(writes.length, 0, "a copy read alike changes nothing");
});

test('Codex W3 round 3 #1, the links, images and words the check left out: the join words in a form or an SVG link to another address, another logo image through srcset, <picture> or a background, words hidden from the check behind "<style>" inside an attribute, inside <head> or after an SVG <style>, words in a form field, the join button inside <xmp>: email 04 is never current (status flags it, schedule refuses with zero writes, prepare puts the email back)', async () => {
  // How a browser reads each edit (Chromium, with the network blocked): the
  // join words go to elsewhere.example or to *|UNSUB|*; the logo shows
  // another image; "This webinar is cancelled; do not join." shows; the
  // join button shows as its own markup, no link. The old check counted
  // every one of them as current.
  await assertEdited04NeverCurrent([
    [
      "the join words in a form to another address (the join link emptied)",
      (html) =>
        replaceOnce(
          html,
          JOIN_WHOLE,
          (_whole, href, style) =>
            `<a href="${href}" target="_blank" class="btn" style="${style}"></a>` +
            '<form action="https://elsewhere.example/"><button class="btn">Join the conversation →</button></form>',
        ),
    ],
    [
      "the join words in an SVG link to *|UNSUB|* (the join link emptied)",
      (html) =>
        replaceOnce(
          html,
          JOIN_WHOLE,
          (_whole, href, style) =>
            `<a href="${href}" target="_blank" class="btn" style="${style}"></a>` +
            '<svg><a xlink:href="*|UNSUB|*"><text>Join the conversation →</text></a></svg>',
        ),
    ],
    [
      "another logo image through srcset",
      (html) =>
        replaceOnce(
          html,
          LOGO_SOURCE,
          (_whole, src, rest) =>
            `<img src="${src}" srcset="${ELSEWHERE_IMAGE} 1x"${rest}`,
        ),
    ],
    [
      "another logo image through <picture>",
      (html) =>
        replaceOnce(
          html,
          LOGO,
          (logo) =>
            `<picture><source srcset="${ELSEWHERE_IMAGE}">${logo}</picture>`,
        ),
    ],
    [
      "another image as the logo cell's background",
      (html) =>
        replaceOnce(
          html,
          /<td class="logo-cell"/,
          `<td class="logo-cell" background="${ELSEWHERE_IMAGE}"`,
        ),
    ],
    [
      'words hidden from the check behind "<style>" inside an attribute',
      (html) =>
        replaceOnce(
          html,
          LATE_ARRIVALS,
          (late) =>
            `<p title="<style>">${CANCELLED}</p><p title="</style>"></p>${late}`,
        ),
    ],
    [
      "words inside <head>",
      (html) => replaceOnce(html, /<\/head>/, `<p>${CANCELLED}</p></head>`),
    ],
    [
      "words after an SVG <style>",
      (html) =>
        replaceOnce(
          html,
          LATE_ARRIVALS,
          (late) => `<svg><style><p>${CANCELLED}</p></style></svg>${late}`,
        ),
    ],
    [
      "words in a form field",
      (html) =>
        replaceOnce(
          html,
          LATE_ARRIVALS,
          (late) => `<input type="button" value="${CANCELLED}">${late}`,
        ),
    ],
    [
      "the join button inside <xmp>",
      (html) =>
        replaceOnce(html, JOIN_WHOLE, (button) => `<xmp>${button}</xmp>`),
    ],
  ]);
});

/** The fingerprint comment, and the line campaignHtml gives it before </body>. */
const FINGERPRINT_COMMENT = /<!-- bf-webinar-manager content [0-9a-f]{64} -->/;
const FINGERPRINT_LINE =
  /<!-- bf-webinar-manager content [0-9a-f]{64} -->\n(?=<\/body>)/;

test("Codex W3 round 3 #1, the fingerprint inside a link: copied into email 04's join link, or moved there from before </body>, it is part of that link's address, so the copy is never current (status flags it, schedule refuses with zero writes, prepare puts the email back)", async () => {
  // A reader's join link then carries the comment's characters in its
  // address, so it is broken. The old check removed every fingerprint
  // comment, even one inside a link's value, before reading the copy, and
  // counted both edits as current. The fingerprint where campaignHtml writes
  // it is still set aside (the reformatted-copy test keeps it there).
  const intoJoinLink = (html, fingerprint) =>
    replaceOnce(
      html,
      JOIN_BUTTON,
      (_whole, href, rest) => `<a href="${href}${fingerprint}"${rest}`,
    );
  await assertEdited04NeverCurrent([
    [
      "the fingerprint copied into the join button's link",
      (html) => intoJoinLink(html, FINGERPRINT_COMMENT.exec(html)[0]),
    ],
    [
      "the fingerprint moved into the join button's link",
      (html) =>
        intoJoinLink(
          replaceOnce(html, FINGERPRINT_LINE, ""),
          FINGERPRINT_COMMENT.exec(html)[0],
        ),
    ],
  ]);
});

/** The logo's image and the </a> that closes its link, as rendered. */
const LOGO_LINK_END =
  /(<img src="[^"]*" width="216" alt="Bouncing Forward"[^>]*>)<\/a>/;
/** Email 04's greeting, its merge tags as rendered. */
const GREETING =
  /\*\|IF:FNAME\|\*Hello \*\|FNAME\|\*,\*\|ELSE:\|\*Hello,\*\|END:IF\|\*/;

test("Codex W3 round 3 #1, Mailchimp's merge pass: a conditional block where the check does not read (inside the join button's other attribute values or names, in two <title>s or two <style>s around it, from the logo's </a> to the join button's words), and merge tags spelled with \"&#124;\": email 04 is never current (status flags it, schedule refuses with zero writes, prepare puts the email back)", async () => {
  // Mailchimp replaces merge tags in the raw HTML before any mail program
  // reads it. *|IFNOT:EMAIL|* is false for every reader (each has an email
  // address), so Mailchimp removes everything from it to its *|END:IF|*.
  // How Chromium (network blocked) reads each edit after that: the join
  // words lead to the unsubscribe link (the values or names); the join
  // button is gone (the <title>s or <style>s); the join words lead to the
  // homepage (from the logo's </a>). Spelled with &#124;, the merge tags are
  // not Mailchimp's: the unsubscribe link goes to "*|UNSUB|*" as written and
  // the greeting shows its merge tags. The previous check counted every one
  // of them as current.
  await assertEdited04NeverCurrent([
    [
      "a conditional block inside the join button's other attribute values",
      (html) =>
        replaceOnce(
          html,
          JOIN_BUTTON,
          (_whole, href, rest) =>
            `<a title="*|IFNOT:EMAIL|*" href="${href}" data-x='*|END:IF|*" href="*|UNSUB|*" data-y="'${rest}`,
        ),
    ],
    [
      "a conditional block inside the join button's attribute names",
      (html) =>
        replaceOnce(
          html,
          JOIN_BUTTON,
          (_whole, href, rest) =>
            `<a *|IFNOT:EMAIL|*="" href=${href} *|END:IF|*href="*|UNSUB|*"${rest}`,
        ),
    ],
    [
      "a conditional block in two <title>s around the join button",
      (html) =>
        replaceOnce(
          html,
          JOIN_WHOLE,
          (button) =>
            `<title>*|IFNOT:EMAIL|*</title>${button}<title>*|END:IF|*</title>`,
        ),
    ],
    [
      "a conditional block in two <style>s around the join button",
      (html) =>
        replaceOnce(
          html,
          JOIN_WHOLE,
          (button) =>
            `<style>*|IFNOT:EMAIL|*</style>${button}<style>*|END:IF|*</style>`,
        ),
    ],
    [
      "a conditional block in <title>s from the logo's </a> to the join button's words",
      (html) =>
        replaceOnce(
          replaceOnce(
            html,
            LOGO_LINK_END,
            (_whole, image) => `${image}<title>*|IFNOT:EMAIL|*</title></a>`,
          ),
          JOIN_WHOLE,
          (_whole, href, style) =>
            `<a href="${href}" target="_blank" class="btn" style="${style}"><title>*|END:IF|*</title>Join the conversation →</a>`,
        ),
    ],
    [
      'the unsubscribe link and the greeting\'s merge tags spelled with "&#124;"',
      (html) =>
        replaceOnce(
          replaceOnce(
            html,
            /href="\*\|UNSUB\|\*"/,
            'href="*&#124;UNSUB&#124;*"',
          ),
          GREETING,
          "*&#124;IF:FNAME&#124;*Hello *&#124;FNAME&#124;*,*&#124;ELSE:&#124;*Hello,*&#124;END:IF&#124;*",
        ),
    ],
  ]);
});

test("Codex W3 round 3 #1, where a link starts and ends: the logo's link left open over the join button's words (its </a> deleted, the markup up to the join button taken out, the join link emptied in a table of its own, its words after it), or an <a> without an address opened inside the join button: email 04 is never current (status flags it, schedule refuses with zero writes, prepare puts the email back)", async () => {
  // How Chromium (network blocked) reads each edit: the join words lead to
  // the homepage, the logo's link never closed (the join link inside its
  // own table cell does not end it, and it opens again after that table);
  // the join words lead nowhere, the <a> without an address having ended
  // the join link before them. The words, links and image are the same,
  // each in its place: the previous check counted both as current, and a
  // check of each </a> alone would still count the second.
  await assertEdited04NeverCurrent([
    [
      "the logo's link left open over the join button's words",
      (html) => {
        const logo = LOGO_LINK_END.exec(html);
        const join = JOIN_WHOLE.exec(html);
        assert.ok(logo && join && logo.index < join.index);
        // Every tag between the logo and the join button goes (none of them
        // carries a link or an image); the words and comments stay.
        const between = outsideComments(
          html.slice(logo.index + logo[0].length, join.index),
          (part) => part.replace(/<[^>]*>/g, ""),
        );
        return (
          html.slice(0, logo.index) +
          logo[1] +
          between +
          `<table><tr><td><a href="${join[1]}" target="_blank" class="btn" style="${join[2]}"></a></td></tr></table>Join the conversation →` +
          html.slice(join.index + join[0].length)
        );
      },
    ],
    [
      "an <a> without an address opened inside the join button",
      (html) =>
        replaceOnce(
          html,
          JOIN_WHOLE,
          (_whole, href, style) =>
            `<a href="${href}" target="_blank" class="btn" style="${style}"><a>Join the conversation →</a>`,
        ),
    ],
  ]);
});

/** Outlook's own join button in email 04, a conditional comment, as rendered. */
const OUTLOOK_BUTTON = /<!--\[if mso\]>\s*<v:roundrect\b[\s\S]*?<!\[endif\]-->/;
/** The Outlook-only table opened around the whole of email 04, as rendered. */
const OUTLOOK_TABLE =
  /<!--\[if mso\]><table role="presentation" width="640"[^>]*><tr><td><!\[endif\]-->/;
/** The table cell holding email 04's two join buttons, Outlook's first. */
const JOIN_CELL = /<td>(\s*<!--\[if mso\]>\s*<v:roundrect)/;
/** A style rule that hides the join button. */
const HIDE_BUTTON = ".btn { display: none !important; }";
/** Every comment in an email's HTML, in order, as written. */
const commentsOf = (html) => html.match(/<!--[\s\S]*?-->/g) ?? [];
/** Every merge tag in an email's raw HTML, in order, as written. */
const mergeTagsIn = (html) => html.match(/\*\|[\s\S]*?\|\*/g) ?? [];
/** Email 04's join button's words, after its start tag. */
const JOIN_WORDS = /( class="btn" style="[^"]*">)Join the conversation →<\/a>/;

test("Codex W3 round 4: a copy changed only in what a reader sees or can click is never current, its words, links, merge tags and fingerprint notwithstanding (email 04's join button hidden with display:none, Outlook's button unchanged; a class changed; a <style> rule added or changed in <head>, or added in the body; a hidden attribute; the button wrapped in <details> or in a hidden <div>; a width, height, bgcolor or color changed; Outlook's join button moved, its comments in the same order, its link spoiled by a no-break space, or a space after its \"<!--\"; the fingerprint between two words; merge tags moved into <title>, spelled with &#124; where they stood; a zero-width no-break space or a form feed for each space in the join button's words, or 3000 wide spaces before them): status flags it, schedule refuses with zero writes, prepare puts the email back", async () => {
  // How Chromium (every request aborted; 1024 and 375 pixels wide) reads
  // each edit. The join button is hidden: at 1024 by display:none and by the
  // rule added to <head>'s first <style> (the narrow-screen rule after it
  // shows it at 375); at 375 by the narrow-screen rule changed; at both by a
  // <style> added to <head> or the body, the hidden cell, <details> and the
  // hidden <div>. Its words grow from 14 to 30 pixels at 375 (the class),
  // take its background's colour, or read "Join theconversation →" (the
  // fingerprint). Chromium follows the inline styles over the width, height
  // and bgcolor attributes, which the email sets for mail programs that do
  // not, and skips Outlook's comments; its HTML parser reads a no-break
  // space before "href" as part of that attribute's name, so the link has
  // none. Outlook's parts open "<!--[if", written together. The previous
  // check counted every edit as current.
  //
  // The last four edits come from the review of this round's first fix,
  // which counted each as current, as the previous check did. In the first,
  // the merge tags keep their order, so Mailchimp's merge pass (as
  // mergeTagsOf describes it) removes everything from the <title>'s
  // *|ELSE:|* to the greeting's *|END:IF|* for every registrant (each has a
  // first name), </title> included: the <title> takes in the whole body, and
  // Chromium shows a blank email. In the others, the join button's words
  // read "Jointheconversation →" (zero-width no-break spaces), show each
  // form feed as a character of its own, or sit 42,000 pixels to the right,
  // out of sight (3000 wide spaces).
  await assertEdited04NeverCurrent([
    [
      "the join button hidden (display:block to display:none), Outlook's button unchanged",
      (html) => {
        const edited = replaceOnce(
          html,
          /( class="btn" style=")display:block;/,
          "$1display:none;",
        );
        assert.equal(
          OUTLOOK_BUTTON.exec(edited)[0],
          OUTLOOK_BUTTON.exec(html)[0],
        );
        return edited;
      },
    ],
    [
      "the join button's class changed (btn to h1)",
      (html) =>
        replaceOnce(
          html,
          JOIN_BUTTON,
          (_whole, href) => `<a href="${href}" target="_blank" class="h1"`,
        ),
    ],
    [
      "a <style> added to <head>, hiding the join button",
      (html) =>
        replaceOnce(html, /<\/head>/, `<style>${HIDE_BUTTON}</style>\n</head>`),
    ],
    [
      "a rule hiding the join button added to a <style> already in <head>",
      (html) =>
        replaceOnce(
          html,
          /(a:focus-visible \{[^}]*\}\n)(<\/style>)/,
          `$1${HIDE_BUTTON}\n$2`,
        ),
    ],
    [
      "the narrow-screen rule for the join button changed to hide it",
      (html) =>
        replaceOnce(
          html,
          /\.btn \{ display: block !important;/,
          ".btn { display: none !important;",
        ),
    ],
    [
      "a <style> added in the body, before the join button",
      (html) =>
        replaceOnce(
          html,
          JOIN_WHOLE,
          (button) => `<style>${HIDE_BUTTON}</style>${button}`,
        ),
    ],
    [
      "a hidden attribute on the join button's cell",
      (html) => replaceOnce(html, JOIN_CELL, "<td hidden>$1"),
    ],
    [
      "the join button wrapped in <details>",
      (html) =>
        replaceOnce(
          html,
          JOIN_WHOLE,
          (button) => `<details>${button}</details>`,
        ),
    ],
    [
      "the join button wrapped in a hidden <div>",
      (html) =>
        replaceOnce(
          html,
          JOIN_WHOLE,
          (button) => `<div style="display:none">${button}</div>`,
        ),
    ],
    [
      "the logo's width changed (216 to 2)",
      (html) => replaceOnce(html, / width="216" /, ' width="2" '),
    ],
    [
      "the top bar's height changed (5 to 500)",
      (html) => replaceOnce(html, /<td height="5" /, '<td height="500" '),
    ],
    [
      "the white card's bgcolor changed to the words' navy",
      (html) => replaceOnce(html, / bgcolor="#ffffff" /, ' bgcolor="#0d2741" '),
    ],
    [
      "the join button's words coloured as its background",
      (html) =>
        replaceOnce(
          html,
          /( class="btn" style="[^"]*;)color:#ffffff;/,
          "$1color:#0d2741;",
        ),
    ],
    [
      "Outlook's join button moved to the top of the email, the comments in the same order",
      (html) => {
        const outlook = OUTLOOK_BUTTON.exec(html)[0];
        const moved = replaceOnce(
          replaceOnce(html, OUTLOOK_BUTTON, ""),
          OUTLOOK_TABLE,
          (table) => `${table}${outlook}`,
        );
        assert.deepEqual(commentsOf(moved), commentsOf(html));
        return moved;
      },
    ],
    [
      "a no-break space before the href of Outlook's join button",
      (html) =>
        replaceOnce(html, /(<v:roundrect\b[^>]*") (href=")/, "$1\u00a0$2"),
    ],
    [
      "a space after the <!-- that opens Outlook's join button",
      (html) =>
        replaceOnce(html, /<!--(\[if mso\]>\s*<v:roundrect)/, "<!-- $1"),
    ],
    [
      "the fingerprint moved between two of the join button's words, their space taken out",
      (html) => {
        const fingerprint = FINGERPRINT_COMMENT.exec(html)[0];
        return replaceOnce(
          replaceOnce(html, FINGERPRINT_LINE, ""),
          JOIN_WHOLE,
          (button) =>
            button.replace(
              "Join the conversation",
              `Join the${fingerprint}conversation`,
            ),
        );
      },
    ],
    [
      "merge tags moved into <title>, each spelled with &#124; where it stood (the greeting's *|END:IF|* left there)",
      (html) => {
        const moved = replaceOnce(
          replaceOnce(
            replaceOnce(
              html,
              /<title>([^<]*)<\/title>/,
              "<title>*|ARCHIVE|**|IF:FNAME|**|FNAME|**|ELSE:|*$1</title>",
            ),
            /<a href="\*\|ARCHIVE\|\*"/,
            '<a href="*&#124;ARCHIVE&#124;*"',
          ),
          GREETING,
          "*&#124;IF:FNAME&#124;*Hello *&#124;FNAME&#124;*,*&#124;ELSE:&#124;*Hello,*|END:IF|*",
        );
        assert.deepEqual(mergeTagsIn(moved), mergeTagsIn(html));
        return moved;
      },
    ],
    [
      "a zero-width no-break space (&#xFEFF;) for each space in the join button's words",
      (html) =>
        replaceOnce(
          html,
          JOIN_WORDS,
          "$1Join&#xFEFF;the&#xFEFF;conversation →</a>",
        ),
    ],
    [
      "a form feed (&#12;) for each space in the join button's words",
      (html) =>
        replaceOnce(html, JOIN_WORDS, "$1Join&#12;the&#12;conversation →</a>"),
    ],
    [
      "3000 wide spaces (&emsp;) before the join button's words",
      (html) =>
        replaceOnce(
          html,
          JOIN_WORDS,
          `$1${"&emsp;".repeat(3000)}Join the conversation →</a>`,
        ),
    ],
  ]);
});

test('Codex W3 round 4, formatting only: every tag of email 04 written otherwise (its name and its attributes\' names in capitals, the attributes in reverse order, their values in single quotes with a quote inside written &#39;), each style with the white space CSS ignores ("display : block ; text-align : center" for "display:block;text-align:center;", its last ";" dropped), no indentation, CRLF line endings, and the join button\'s words spaced with two tabs and with a tab, a line feed and a carriage return written as entities (white space a browser lays out as one space): still current (status shows every email up to date; prepare writes nothing)', async () => {
  const fake = await preparedFake();
  const [campaign04] = fake.titled("04");
  const rewritten = outsideComments(campaign04.html, (part) =>
    part
      .replace(
        /<([a-z][a-z0-9]*)((?: [^\s"'=>]+="[^"]*")*)>/g,
        (_whole, name, attributes) => {
          const written = [
            ...attributes.matchAll(/ ([^\s"'=>]+)="([^"]*)"/g),
          ].map(([, attribute, value]) => {
            const spaced =
              attribute === "style"
                ? value.replace(/;$/, "").replace(/([:;])/g, " $1 ")
                : value;
            return ` ${attribute.toUpperCase()}='${spaced.replace(/'/g, "&#39;")}'`;
          });
          return `<${name.toUpperCase()}${written.reverse().join("")}>`;
        },
      )
      .replace(
        /<\/([a-z][a-z0-9]*)>/g,
        (_whole, name) => `</${name.toUpperCase()}>`,
      ),
  )
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n/g, "\r\n");
  assert.match(
    rewritten,
    /<A STYLE='display : block ; text-align : center ; [^']* : all' CLASS='btn' TARGET='_blank' HREF='[^']*'>Join the conversation →<\/A>/,
    "the join button written otherwise",
  );
  assert.match(
    rewritten,
    /font-family : &#39;Segoe UI&#39;,Arial/,
    "a quote inside a style written &#39;",
  );
  const spaced = outsideComments(rewritten, (part) =>
    part.replace(
      ">Join the conversation →</A>",
      ">Join\t\tthe&#9;&#10;&#13;conversation →</A>",
    ),
  );
  assert.notEqual(
    spaced,
    rewritten,
    "the join button's words spaced otherwise",
  );
  fake.base.setContent(campaign04.id, spaced);
  const { report: seen } = await runOp(fake, () =>
    mm.status(MC_EVENT, LIVE, deps(fake)),
  );
  assert.deepEqual(
    seen.emails.map((row) => row.upToDate),
    [true, true, true, true, true, true],
  );
  const { writes } = await runOp(fake, () =>
    mm.prepare(MC_EVENT, LIVE, deps(fake)),
  );
  assert.equal(writes.length, 0, "a copy formatted otherwise changes nothing");
});

test("§3e prepare refuses before any request when the webinar is not approved, has two sessions, or its settings or words are not ready", async () => {
  const cases = [
    [
      "not approved",
      { ...MC_EVENT, approved: false },
      LIVE,
      /the webinar's facts and words are not approved yet \(published\), so nothing was done in Mailchimp/,
    ],
    [
      "two sessions",
      {
        ...MC_EVENT,
        sessions: [
          { id: "am", time: "0800" },
          { id: "pm", time: "1900" },
        ],
      },
      LIVE,
      /the Webinar Manager handles one session per webinar, and this one has 2: use the operations tool/,
    ],
    [
      "a Zoom link on another host",
      MC_EVENT,
      { ...LIVE, BF_WEBINAR_ZOOM_URL: "https://evil.example/j/1" },
      /the emails cannot be made: BF_WEBINAR_ZOOM_URL: missing or not an https address on an allowed meeting host/,
    ],
    [
      "no start",
      MC_EVENT,
      { ...MC_ENV, VERCEL_ENV: "production" },
      /the emails cannot be made: nothing to render: BF_WEBINAR_STARTS_AT is not set/,
    ],
    [
      "pending words",
      {
        ...MC_EVENT,
        page: { ...FIXTURE_PAGE, headline: "[Headline — pending approval]" },
      },
      LIVE,
      /the emails cannot be made: 0[1-7]: the words still hold a "\[\.\.\. pending \.\.\.\]" placeholder/,
    ],
  ];
  for (const [label, event, settings, pattern] of cases) {
    const fake = managerFake();
    const { report } = await runOp(fake, () =>
      mm.prepare(event, settings, deps(fake)),
    );
    assert.equal(report.outcome, "refused", `${label}: ${allText(report)}`);
    assert.match(levels(report, "problem").join("\n"), pattern, label);
    assert.equal(fake.requests.length, 0, `${label}: nothing was requested`);
    assert.ok(!JSON.stringify(report).includes("evil.example"), label);
  }
});

// ── schedule ───────────────────────────────────────────────────────────────

const QUARTER_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:(?:00|15|30|45):00\+00:00$/;

test("§3e schedule: 02, 03 and 04 at their planned quarter-hour times; 05 held until the replay link is saved; 06 and 07 held for 05; a rerun changes nothing", async () => {
  const fake = await preparedFake();
  const ids = campaignIds(fake);
  const { report, writes } = await runOp(fake, () =>
    mm.schedule(MC_EVENT, LIVE, deps(fake), NOW),
  );
  assert.equal(report.outcome, "done", allText(report));
  assert.deepEqual(
    writes.map((write) => [write.method, write.path, write.body]),
    [
      [
        "POST",
        `/campaigns/${ids["02"]}/actions/schedule`,
        { schedule_time: "2026-12-03T06:00:00+00:00", timewarp: false },
      ],
      [
        "POST",
        `/campaigns/${ids["03"]}/actions/schedule`,
        { schedule_time: "2026-12-04T05:00:00+00:00", timewarp: false },
      ],
      [
        "POST",
        `/campaigns/${ids["04"]}/actions/schedule`,
        { schedule_time: "2026-12-04T06:00:00+00:00", timewarp: false },
      ],
    ],
  );
  for (const write of writes)
    assert.match(write.body.schedule_time, QUARTER_UTC);
  assert.deepEqual(
    IDS.map((id) => fake.titled(id)[0].status),
    ["schedule", "schedule", "schedule", "save", "save", "save"],
  );
  const text = allText(report);
  assert.match(
    text,
    /\[info\] 05 Replay and offer: held until the replay link is saved \(planned for Saturday 5 December 2026 09:00 SAST \(12:30 IST\)\)/,
  );
  assert.match(
    text,
    /\[info\] 06 Your questions answered: held until 05 is scheduled \(05 waits for the replay link; planned for Tuesday 8 December 2026 09:00 SAST \(12:30 IST\)\)/,
  );
  assert.match(
    text,
    /\[info\] 07 Last day: held until 05 is scheduled \(05 waits for the replay link; planned for Wednesday 9 December 2026 09:00 SAST \(12:30 IST\)\)/,
  );
  assert.match(
    text,
    /\[ok\] 02 See you tomorrow: scheduled for Thursday 3 December 2026 08:00 SAST \(11:30 IST\)/,
  );
  assert.match(
    text,
    /schedule: done - 3 email\(s\) scheduled and confirmed by Mailchimp; 3 change\(s\) sent/,
  );
  const again = await runOp(fake, () =>
    mm.schedule(MC_EVENT, LIVE, deps(fake), NOW),
  );
  assert.equal(again.report.outcome, "done");
  assert.equal(again.writes.length, 0);
  assert.equal(
    levels(again.report, "ok").filter((line) => /, as planned$/.test(line))
      .length,
    3,
  );
  assert.match(
    allText(again.report),
    /schedule: nothing new to schedule; nothing was changed/,
  );
});

test("§3e schedule uses the owner's own 02 time; an email already scheduled at another time is reported and left as it is", async () => {
  const fake = await preparedFake();
  await mm.schedule(MC_EVENT, LIVE, deps(fake), NOW);
  const un = await runOp(fake, () =>
    mm.unschedule(MC_EVENT, LIVE, deps(fake), ["02"]),
  );
  assert.equal(un.report.outcome, "done", allText(un.report));
  assert.equal(un.writes.length, 1);
  const custom = await runOp(fake, () =>
    mm.schedule(
      MC_EVENT,
      LIVE,
      deps(fake, { email02At: "2026-12-03T18:30" }),
      NOW,
    ),
  );
  assert.equal(custom.report.outcome, "done", allText(custom.report));
  assert.deepEqual(
    custom.writes.map((write) => write.body),
    [{ schedule_time: "2026-12-03T16:30:00+00:00", timewarp: false }],
  );
  assert.equal(fake.titled("02")[0].sendTime, "2026-12-03T16:30:00+00:00");
  const moved = await runOp(fake, () =>
    mm.schedule(
      MC_EVENT,
      LIVE,
      deps(fake, { email02At: "2026-12-03T19:00" }),
      NOW,
    ),
  );
  assert.equal(moved.report.outcome, "done");
  assert.equal(moved.writes.length, 0);
  assert.match(
    levels(moved.report, "warn").join("\n"),
    /02 See you tomorrow: already scheduled for Thursday 3 December 2026 18:30 SAST \(22:00 IST\), not the planned Thursday 3 December 2026 19:00 SAST \(22:30 IST\): left as it is; to move it, unschedule it, then schedule again/,
  );
  assert.equal(fake.titled("02")[0].sendTime, "2026-12-03T16:30:00+00:00");
});

test("§3e schedule after the session, with the replay link: 05 (Sat 09:00), 06 (Tue 09:00) and 07 (Wed 09:00); the sent ones untouched; status then shows every row", async () => {
  const fake = await preparedFake();
  await mm.schedule(MC_EVENT, LIVE, deps(fake), NOW);
  for (const id of ["02", "03", "04"])
    fake.base.markSent(fake.titled(id)[0].id);
  const saturday = at("2026-12-05T05:00:00Z"); // Sat 07:00 SAST
  const late = await runOp(fake, () =>
    mm.schedule(MC_EVENT, LIVE_REPLAY, deps(fake), saturday),
  );
  assert.equal(late.report.outcome, "done", allText(late.report));
  assert.deepEqual(
    late.writes.map((write) => write.body.schedule_time),
    [
      "2026-12-05T07:00:00+00:00",
      "2026-12-08T07:00:00+00:00",
      "2026-12-09T07:00:00+00:00",
    ],
  );
  assert.match(
    allText(late.report),
    /\[info\] 02 See you tomorrow: already sent/,
  );
  const status = await runOp(fake, () =>
    mm.status(MC_EVENT, LIVE_REPLAY, deps(fake)),
  );
  assert.equal(status.report.outcome, "done", allText(status.report));
  assert.equal(status.writes.length, 0);
  assert.deepEqual(
    status.report.emails.map(
      (row) =>
        `${row.id}:${row.status}:${row.heldFor}:${row.upToDate}:${row.copies}`,
    ),
    [
      "02:sent:null:true:1",
      "03:sent:null:true:1",
      "04:sent:null:true:1",
      "05:schedule:null:true:1",
      "06:schedule:null:true:1",
      "07:schedule:null:true:1",
    ],
  );
  assert.equal(
    status.report.emails[3].sendAt.toISOString(),
    "2026-12-05T07:00:00.000Z",
  );
  assert.equal(
    status.report.emails[0].plannedAt.toISOString(),
    "2026-12-03T06:00:00.000Z",
  );
});

test("§3e schedule with a late replay: 05 goes at the next quarter hour at least 15 minutes ahead; emails whose time has passed are reported, not scheduled", async () => {
  const fake = await preparedFake();
  const now = at("2026-12-05T12:07:00Z"); // Sat 14:07 SAST
  const { report, writes } = await runOp(fake, () =>
    mm.schedule(MC_EVENT, LIVE_REPLAY, deps(fake), now),
  );
  assert.equal(report.outcome, "done", allText(report));
  assert.deepEqual(
    writes.map((write) => write.body.schedule_time),
    [
      "2026-12-05T12:30:00+00:00",
      "2026-12-08T07:00:00+00:00",
      "2026-12-09T07:00:00+00:00",
    ],
  );
  assert.equal(fake.titled("02")[0].status, "save", "02's time has passed");
  assert.match(
    levels(report, "warn").join("\n"),
    /02 See you tomorrow: not scheduled: its time \(Thursday 3 December 2026 08:00 SAST \(11:30 IST\)\) has passed or is less than 5 minutes away, so it will not go out/,
  );
  assert.doesNotMatch(allText(report), /choose a later time/);
  assert.match(
    allText(report),
    /05 Replay and offer: its planned time \(Saturday 5 December 2026 09:00 SAST \(12:30 IST\)\) has passed, so it goes at Saturday 5 December 2026 14:30 SAST \(18:00 IST\), as the replay came late/,
  );
});

test("§3e schedule on the day before, after 02's planned time: a hint, then the owner's later 02 time that day is scheduled", async () => {
  const fake = await preparedFake();
  const thursday = at("2026-12-03T08:00:00Z"); // Thu 10:00 SAST
  const first = await runOp(fake, () =>
    mm.schedule(MC_EVENT, LIVE, deps(fake), thursday),
  );
  assert.equal(first.report.outcome, "done", allText(first.report));
  assert.equal(first.writes.length, 2, "03 and 04");
  assert.match(
    levels(first.report, "warn").join("\n"),
    /02 See you tomorrow: not scheduled: .*; to send it, choose a later time for email 02 \(on the day before the session\) in Details, publish, then schedule again/,
  );
  const later = await runOp(fake, () =>
    mm.schedule(
      MC_EVENT,
      LIVE,
      deps(fake, { email02At: "2026-12-03T18:00" }),
      thursday,
    ),
  );
  assert.equal(later.report.outcome, "done", allText(later.report));
  assert.deepEqual(
    later.writes.map((write) => write.body.schedule_time),
    ["2026-12-03T16:00:00+00:00"],
  );
});

test("§3e schedule the owner's Friday plan (02 Thu 18:00; 03 and 04 as planned; 05, 06 and 07 Fri 11:00, 13:00 and 15:00): 02–04 first, 05–07 held until the replay link is saved, then at the owner's times; status shows them", async () => {
  // The fixture is that webinar: Fri 4 Dec 2026, 08:00–09:00 SAST; the
  // offer ends Wed 9 Dec at 23:59.
  const own = {
    email02At: "2026-12-03T18:00",
    email05At: "2026-12-04T11:00",
    email06At: "2026-12-04T13:00",
    email07At: "2026-12-04T15:00",
  };
  const fake = await preparedFake();
  const ids = campaignIds(fake);
  const thursday = at("2026-12-03T10:00:00Z"); // Thu 3 Dec 12:00 SAST
  const first = await runOp(fake, () =>
    mm.schedule(MC_EVENT, LIVE, deps(fake, own), thursday),
  );
  assert.equal(first.report.outcome, "done", allText(first.report));
  assert.deepEqual(
    first.writes.map((write) => [write.path, write.body]),
    [
      [
        `/campaigns/${ids["02"]}/actions/schedule`,
        { schedule_time: "2026-12-03T16:00:00+00:00", timewarp: false },
      ],
      [
        `/campaigns/${ids["03"]}/actions/schedule`,
        { schedule_time: "2026-12-04T05:00:00+00:00", timewarp: false },
      ],
      [
        `/campaigns/${ids["04"]}/actions/schedule`,
        { schedule_time: "2026-12-04T06:00:00+00:00", timewarp: false },
      ],
    ],
  );
  assert.deepEqual(levels(first.report, "warn"), []);
  const held = allText(first.report);
  assert.match(
    held,
    /\[info\] 05 Replay and offer: held until the replay link is saved \(planned for Friday 4 December 2026 11:00 SAST \(14:30 IST\)\)/,
  );
  assert.match(
    held,
    /\[info\] 06 Your questions answered: held until 05 is scheduled \(05 waits for the replay link; planned for Friday 4 December 2026 13:00 SAST \(16:30 IST\)\)/,
  );
  assert.match(
    held,
    /\[info\] 07 Last day: held until 05 is scheduled \(05 waits for the replay link; planned for Friday 4 December 2026 15:00 SAST \(18:30 IST\)\)/,
  );
  // The webinar ran and 02–04 went out; the replay link is saved by 09:30.
  for (const id of ["02", "03", "04"]) fake.base.markSent(ids[id]);
  const friday = at("2026-12-04T07:30:00Z"); // Fri 4 Dec 09:30 SAST
  const second = await runOp(fake, () =>
    mm.schedule(MC_EVENT, LIVE_REPLAY, deps(fake, own), friday),
  );
  assert.equal(second.report.outcome, "done", allText(second.report));
  assert.deepEqual(
    second.writes.map((write) => [write.path, write.body]),
    [
      [
        `/campaigns/${ids["05"]}/actions/schedule`,
        { schedule_time: "2026-12-04T09:00:00+00:00", timewarp: false },
      ],
      [
        `/campaigns/${ids["06"]}/actions/schedule`,
        { schedule_time: "2026-12-04T11:00:00+00:00", timewarp: false },
      ],
      [
        `/campaigns/${ids["07"]}/actions/schedule`,
        { schedule_time: "2026-12-04T13:00:00+00:00", timewarp: false },
      ],
    ],
  );
  assert.deepEqual(levels(second.report, "warn"), []);
  assert.match(
    allText(second.report),
    /\[ok\] 06 Your questions answered: scheduled for Friday 4 December 2026 13:00 SAST \(16:30 IST\)/,
  );
  // A rerun changes nothing: each one is where the owner put it.
  const again = await runOp(fake, () =>
    mm.schedule(MC_EVENT, LIVE_REPLAY, deps(fake, own), friday),
  );
  assert.equal(again.report.outcome, "done", allText(again.report));
  assert.equal(again.writes.length, 0);
  assert.equal(
    levels(again.report, "ok").filter((line) => /, as planned$/.test(line))
      .length,
    3,
  );
  // Status: the owner's times as planned, beside Mailchimp's.
  const status = await runOp(fake, () =>
    mm.status(MC_EVENT, LIVE_REPLAY, deps(fake, own)),
  );
  assert.equal(status.report.outcome, "done", allText(status.report));
  assert.deepEqual(
    status.report.emails.map((row) => [
      row.id,
      row.status,
      row.plannedAt.toISOString(),
      row.sendAt.toISOString(),
      row.heldFor,
    ]),
    [
      ["02", "sent", "2026-12-03T16:00:00.000Z", "2026-12-03T16:00:00.000Z"],
      ["03", "sent", "2026-12-04T05:00:00.000Z", "2026-12-04T05:00:00.000Z"],
      ["04", "sent", "2026-12-04T06:00:00.000Z", "2026-12-04T06:00:00.000Z"],
      [
        "05",
        "schedule",
        "2026-12-04T09:00:00.000Z",
        "2026-12-04T09:00:00.000Z",
      ],
      [
        "06",
        "schedule",
        "2026-12-04T11:00:00.000Z",
        "2026-12-04T11:00:00.000Z",
      ],
      [
        "07",
        "schedule",
        "2026-12-04T13:00:00.000Z",
        "2026-12-04T13:00:00.000Z",
      ],
    ].map((row) => [...row, null]),
  );
  // Without an offer, 06 and 07 are not in the plan, whatever times they carry.
  const plain = managerFake();
  const noOffer = await runOp(plain, () =>
    mm.status(MC_EVENT, LIVE_NO_OFFER, deps(plain, own)),
  );
  assert.deepEqual(
    noOffer.report.emails.map((row) => [
      row.id,
      row.planned,
      row.plannedAt && row.plannedAt.toISOString(),
    ]),
    [
      ["02", true, "2026-12-03T16:00:00.000Z"],
      ["03", true, "2026-12-04T05:00:00.000Z"],
      ["04", true, "2026-12-04T06:00:00.000Z"],
      ["05", true, "2026-12-04T09:00:00.000Z"],
      ["06", false, null],
      ["07", false, null],
    ],
  );
});

test("§3e schedule skips a time less than 5 minutes away (nothing is scheduled in the past)", async () => {
  const fake = await preparedFake();
  for (const id of ["02", "03"]) {
    const campaign = fake.titled(id)[0];
    fake.base.schedule(
      campaign.id,
      at(id === "02" ? "2026-12-03T06:00:00Z" : "2026-12-04T05:00:00Z"),
    );
    fake.base.markSent(campaign.id);
  }
  const now = at("2026-12-04T05:56:00Z"); // Fri 07:56 SAST
  const { report, writes } = await runOp(fake, () =>
    mm.schedule(MC_EVENT, LIVE, deps(fake), now),
  );
  assert.equal(report.outcome, "done", allText(report));
  assert.equal(writes.length, 0);
  assert.match(
    levels(report, "warn").join("\n"),
    /04 We’re live: not scheduled: its time \(Friday 4 December 2026 08:00 SAST \(11:30 IST\)\) has passed or is less than 5 minutes away, so it will not go out/,
  );
  assert.match(
    allText(report),
    /schedule: nothing new to schedule; nothing was changed/,
  );
});

/** Schedules and expects a refusal with zero writes and a matching problem. */
async function refusedSchedule(
  fake,
  settings,
  now,
  pattern,
  label,
  extra = {},
) {
  const { report, writes } = await runOp(fake, () =>
    mm.schedule(MC_EVENT, settings, deps(fake, extra), now),
  );
  assert.equal(report.outcome, "refused", `${label}: ${allText(report)}`);
  assert.equal(writes.length, 0, label);
  assert.match(levels(report, "problem").join("\n"), pattern, label);
  return report;
}

test("§3e schedule refuses with zero writes until every planned campaign is in place with the current words, and on a Free plan", async () => {
  const empty = await refusedSchedule(
    managerFake(),
    LIVE,
    NOW,
    /02 See you tomorrow: ".*" is not in Mailchimp: prepare first/,
    "not prepared",
  );
  assert.match(
    allText(empty),
    /nothing was scheduled: fix the problems above, then schedule again/,
  );
  const stale = await preparedFake();
  const changed = {
    ...MC_EVENT,
    page: { ...FIXTURE_PAGE, headline: "Different words now" },
  };
  const { report, writes } = await runOp(stale, () =>
    mm.schedule(changed, LIVE, deps(stale), NOW),
  );
  assert.equal(report.outcome, "refused");
  assert.equal(writes.length, 0);
  assert.match(
    levels(report, "problem").join("\n"),
    /the draft ".*" does not carry the current words, subject, sender or segment: prepare first/,
  );
  const free = await preparedFake({
    account: {
      account_timezone: "Africa/Johannesburg",
      pricing_plan_type: "forever_free",
    },
  });
  await refusedSchedule(free, LIVE, NOW, /Free plan/, "Free plan");
});

test("§3e schedule checks the tags and segments as prepare does: a rule edited, or a tag or segment deleted, after prepare refuses with zero writes; prepare then puts them back and schedule goes ahead", async () => {
  // The non-buyers segment loses its buyer and no-offer exclusions after
  // prepare: 06 and 07 would go to buyers too.
  const edited = await preparedFake();
  const nonBuyers = edited.named(NAMES.nonBuyers)[0];
  nonBuyers.conditions = nonBuyers.conditions.filter(
    (item) => item.op !== "static_not",
  );
  const report = await refusedSchedule(
    edited,
    LIVE_REPLAY,
    NOW,
    new RegExp(
      `the segment "${NAMES.nonBuyers}" exists in Mailchimp with a different rule \\(expected all of: has ${SEAT}, not premium, not ${NO_OFFER_TAG}\\)`,
    ),
    "an edited rule",
  );
  assert.match(
    allText(report),
    /nothing was scheduled: fix the problems above, then schedule again/,
  );
  // Prepare refuses the edited rule too: it never changes a segment.
  const again = await runOp(edited, () =>
    mm.prepare(MC_EVENT, LIVE_REPLAY, deps(edited)),
  );
  assert.equal(again.report.outcome, "refused", allText(again.report));
  assert.equal(again.writes.length, 0);
  // The match switched from any to all on the registered segment.
  const matched = await preparedFake();
  matched.named(NAMES.registered)[0].match = "all";
  await refusedSchedule(
    matched,
    LIVE,
    NOW,
    new RegExp(
      `the segment "${NAMES.registered}" exists in Mailchimp with a different rule`,
    ),
    "another match",
  );
  // A segment, or the seat tag, deleted after prepare: prepare first; once
  // prepare has put them back (and moved the drafts to the new segment),
  // schedule goes ahead.
  for (const [name, pattern] of [
    [
      NAMES.registered,
      new RegExp(
        `the segment "${NAMES.registered}" is not in Mailchimp: prepare first`,
      ),
    ],
    [
      NO_OFFER_TAG,
      new RegExp(
        `the no-offer tag ${NO_OFFER_TAG} is not in Mailchimp: prepare first`,
      ),
    ],
  ]) {
    const gone = await preparedFake();
    gone.base.state.segments = gone.base.state.segments.filter(
      (segment) => segment.name !== name,
    );
    await refusedSchedule(gone, LIVE, NOW, pattern, `${name} deleted`);
    if (name === NO_OFFER_TAG) {
      // The non-buyers segment still names the deleted tag: Mailchimp's
      // rule now differs, so the owner deletes that segment too.
      gone.base.state.segments = gone.base.state.segments.filter(
        (segment) => segment.name !== NAMES.nonBuyers,
      );
    }
    const restored = await runOp(gone, () =>
      mm.prepare(MC_EVENT, LIVE, deps(gone)),
    );
    assert.equal(restored.report.outcome, "done", allText(restored.report));
    const { report: scheduled } = await runOp(gone, () =>
      mm.schedule(MC_EVENT, LIVE, deps(gone), NOW),
    );
    assert.equal(scheduled.outcome, "done", allText(scheduled));
    assert.deepEqual(
      IDS.filter((id) => gone.titled(id)[0].status === "schedule"),
      ["02", "03", "04"],
      `${name}: 02–04 scheduled once the setup is back`,
    );
  }
});

test("§3e schedule refuses the owner's 02 time when malformed, off the quarter hour or not on the day before the session", async () => {
  const fake = await preparedFake();
  for (const [value, pattern] of [
    ["tomorrow", /not a date and time \(YYYY-MM-DDTHH:MM, SAST\)/],
    ["2026-12-03T25:00", /not a date and time/],
    ["2026-12-03T18:20", /is not on a quarter hour/],
    [
      "2026-12-02T18:00",
      /must go out on the day before the session, Thursday 3 December 2026 \(SAST\)/,
    ],
    ["2026-12-04T06:00", /must go out on the day before the session/],
  ]) {
    await refusedSchedule(fake, LIVE, NOW, pattern, value, {
      email02At: value,
    });
  }
});

test("§3e an owner's 05, 06 or 07 time that cannot be read: schedule refuses before asking Mailchimp anything, naming each such email; status names it and keeps that email's planned time", async () => {
  const fake = await preparedFake();
  const problemFor = (id) =>
    `the time chosen for email ${id} is not a date and time (YYYY-MM-DDTHH:MM, SAST): correct it in Details, publish, then try again`;
  for (const id of ["05", "06", "07"]) {
    for (const value of ["tomorrow", "2026-12-04T25:00", "2026-02-30T11:00"]) {
      const { report, requests } = await runOp(fake, () =>
        mm.schedule(
          MC_EVENT,
          LIVE_REPLAY,
          deps(fake, { [`email${id}At`]: value }),
          NOW,
        ),
      );
      assert.equal(report.outcome, "refused", `${id} ${value}`);
      assert.equal(requests.length, 0, `${id} ${value}: nothing asked`);
      assert.deepEqual(levels(report, "problem"), [problemFor(id)]);
    }
  }
  const both = await runOp(fake, () =>
    mm.schedule(
      MC_EVENT,
      LIVE_REPLAY,
      deps(fake, { email05At: "soon", email07At: "later" }),
      NOW,
    ),
  );
  assert.deepEqual(levels(both.report, "problem"), [
    problemFor("05"),
    problemFor("07"),
  ]);
  assert.deepEqual(
    IDS.map((id) => fake.titled(id)[0].status),
    ["save", "save", "save", "save", "save", "save"],
    "nothing was scheduled",
  );
  const { report } = await runOp(fake, () =>
    mm.status(
      MC_EVENT,
      LIVE,
      deps(fake, { email05At: "2026-12-04T11:00", email06At: "soon" }),
    ),
  );
  assert.equal(report.outcome, "done", allText(report));
  assert.deepEqual(levels(report, "problem"), [problemFor("06")]);
  assert.deepEqual(
    report.emails.map((row) => row.plannedAt.toISOString()),
    [
      "2026-12-03T06:00:00.000Z",
      "2026-12-04T05:00:00.000Z",
      "2026-12-04T06:00:00.000Z",
      "2026-12-04T09:00:00.000Z", // the owner's 05
      "2026-12-08T07:00:00.000Z", // 06 as planned: its own time is unreadable
      "2026-12-09T07:00:00.000Z",
    ],
  );
});

test("§3e schedule keeps the order 02 < 03: an own 02 time after 03 is refused", async () => {
  // A session at 00:30 SAST: 03 goes at 23:30 on the day before.
  const early = fixtureEvent({ sessions: [{ id: "main", time: "0030" }] });
  const settings = {
    ...LIVE,
    BF_WEBINAR_STARTS_AT: "2026-12-04T00:30:00+02:00",
  };
  const fake = await preparedFake({ event: early, settings });
  const { report, writes } = await runOp(fake, () =>
    mm.schedule(
      early,
      settings,
      deps(fake, { email02At: "2026-12-03T23:45" }),
      NOW,
    ),
  );
  assert.equal(report.outcome, "refused", allText(report));
  assert.equal(writes.length, 0);
  assert.match(
    levels(report, "problem").join("\n"),
    /03 Starting in one hour: 03 Starting in one hour \(Thursday 3 December 2026 23:30 SAST .*\) would not go after 02 See you tomorrow \(Thursday 3 December 2026 23:45 SAST .*\): keep the order 02, 03, 04, 05, 06, 07/,
  );
  const planned = await runOp(fake, () =>
    mm.schedule(early, settings, deps(fake), NOW),
  );
  assert.equal(planned.report.outcome, "done", allText(planned.report));
  assert.deepEqual(
    planned.writes.map((write) => write.body.schedule_time),
    [
      "2026-12-02T22:30:00+00:00",
      "2026-12-03T21:30:00+00:00",
      "2026-12-03T22:30:00+00:00",
    ],
  );
});

test("§3e schedule refuses 03, 04 and 05 outside their windows, and 05 without the replay link", async () => {
  const window03 = await preparedFake();
  window03.base.schedule(
    window03.titled("03")[0].id,
    at("2026-12-04T01:00:00Z"),
  );
  await refusedSchedule(
    window03,
    LIVE,
    NOW,
    /03 Starting in one hour: it must go out in the 3 hours before the session starts \(from Friday 4 December 2026 05:00 SAST .*, and before Friday 4 December 2026 08:00 SAST .*\), not Friday 4 December 2026 03:00 SAST/,
    "03 at 03:00",
  );
  const window04 = await preparedFake();
  window04.base.schedule(
    window04.titled("04")[0].id,
    at("2026-12-04T06:45:00Z"),
  );
  await refusedSchedule(
    window04,
    LIVE,
    NOW,
    /04 We’re live: it must go out as the session starts \(from Friday 4 December 2026 07:55 SAST .* to Friday 4 December 2026 08:30 SAST .*\), not Friday 4 December 2026 08:45 SAST/,
    "04 at 08:45",
  );
  const early05 = await preparedFake();
  early05.base.schedule(early05.titled("05")[0].id, at("2026-12-04T06:45:00Z"));
  await refusedSchedule(
    early05,
    LIVE_REPLAY,
    NOW,
    /05 Replay and offer: it must go out after the session ends \(Friday 4 December 2026 09:00 SAST .*\), not Friday 4 December 2026 08:45 SAST/,
    "05 before the end",
  );
  const noReplay = await preparedFake();
  noReplay.base.schedule(
    noReplay.titled("05")[0].id,
    at("2026-12-05T07:00:00Z"),
  );
  await refusedSchedule(
    noReplay,
    LIVE,
    NOW,
    /05 Replay and offer: the replay link is not saved, yet it is scheduled: unschedule it until the replay works/,
    "05 without a replay",
  );
});

test("§3e schedule's window and deadline rules hold at their exact edges", async () => {
  /** Schedules one email by hand at `iso`, then runs schedule. */
  const outcome = async (id, iso, settings = LIVE) => {
    const fake = await preparedFake({ settings });
    fake.base.schedule(fake.titled(id)[0].id, at(iso));
    const { report } = await runOp(fake, () =>
      mm.schedule(MC_EVENT, settings, deps(fake), NOW),
    );
    return `${id} ${iso}: ${report.outcome}`;
  };
  const cases = [
    // 03: from 3 hours before the start (05:00 SAST), and before it.
    ["03", "2026-12-04T02:45:00Z", LIVE, "refused"],
    ["03", "2026-12-04T03:00:00Z", LIVE, "done"],
    ["03", "2026-12-04T05:45:00Z", LIVE, "done"],
    ["03", "2026-12-04T06:00:00Z", LIVE, "refused"],
    // 04: from 5 minutes before to 30 minutes after the start.
    ["04", "2026-12-04T05:45:00Z", LIVE, "refused"],
    ["04", "2026-12-04T05:55:00Z", LIVE, "done"],
    ["04", "2026-12-04T06:30:00Z", LIVE, "done"],
    ["04", "2026-12-04T06:45:00Z", LIVE, "refused"],
    // 05: after the session ends (09:00 SAST), with the replay link.
    ["05", "2026-12-04T07:00:00Z", LIVE_REPLAY, "refused"],
    ["05", "2026-12-04T07:15:00Z", LIVE_REPLAY, "done"],
  ];
  // 07: before the offer ends (here at 23:45 SAST on its last day).
  const ends = {
    ...LIVE_REPLAY,
    BF_WEBINAR_OFFER_ENDS_AT: "2026-12-09T23:45:00+02:00",
  };
  cases.push(
    ["07", "2026-12-09T21:30:00Z", ends, "done"],
    ["07", "2026-12-09T21:45:00Z", ends, "refused"],
  );
  for (const [id, iso, settings, expected] of cases) {
    assert.equal(await outcome(id, iso, settings), `${id} ${iso}: ${expected}`);
  }
});

test("§3e schedule refuses 06 and 07 after the offer deadline, or out of order", async () => {
  // The offer ends at 08:00 on its last day, and 07 is set for 09:00.
  const morning = {
    ...LIVE_REPLAY,
    BF_WEBINAR_OFFER_ENDS_AT: "2026-12-09T08:00:00+02:00",
  };
  await refusedSchedule(
    await preparedFake({ settings: morning }),
    morning,
    NOW,
    /07 Last day: it must go out before the offer ends \(Wednesday 9 December 2026 08:00 SAST .*\), not Wednesday 9 December 2026 09:00 SAST/,
    "07 after the deadline",
    { email07At: "2026-12-09T09:00" },
  );
  // The offer ends on Monday: 06 (Tuesday) is too late, and 07 (Monday)
  // would go before it.
  const monday = {
    ...LIVE_REPLAY,
    BF_WEBINAR_OFFER_ENDS_AT: "2026-12-07T23:59:00+02:00",
  };
  const report = await refusedSchedule(
    await preparedFake({ settings: monday }),
    monday,
    NOW,
    /06 Your questions answered: it must go out before the offer ends \(Monday 7 December 2026 23:59 SAST .*\), not Tuesday 8 December 2026 09:00 SAST/,
    "06 after the deadline",
  );
  assert.match(
    levels(report, "problem").join("\n"),
    /07 Last day: 07 Last day \(Monday 7 December 2026 09:00 SAST .*\) would not go after 06 Your questions answered \(Tuesday 8 December 2026 09:00 SAST .*\): keep the order/,
  );
  // 05 scheduled by hand after 06's planned time: 06 would not follow 05.
  const after06 = await preparedFake();
  after06.base.schedule(after06.titled("05")[0].id, at("2026-12-09T06:00:00Z"));
  const order = await refusedSchedule(
    after06,
    LIVE_REPLAY,
    NOW,
    /06 Your questions answered: it follows up on 05's replay and offer, so 05 must go out before it/,
    "06 before 05",
  );
  assert.match(
    levels(order, "problem").join("\n"),
    /06 Your questions answered: 06 Your questions answered \(Tuesday 8 December 2026 09:00 SAST .*\) would not go after 05 Replay and offer \(Wednesday 9 December 2026 08:00 SAST .*\): keep the order/,
  );
});

test("W4 an offer that ends in the early hours: 07 goes at 09:00 on the day before", async () => {
  const earlyHours = {
    ...LIVE_REPLAY,
    BF_WEBINAR_OFFER_ENDS_AT: "2026-12-10T01:59:00+02:00",
  };
  const fake = await preparedFake({ settings: earlyHours });
  const report = await mm.schedule(MC_EVENT, earlyHours, deps(fake), NOW);
  assert.equal(report.outcome, "done", allText(report));
  assert.equal(fake.titled("07")[0].sendTime, "2026-12-09T07:00:00+00:00");
});

test("§3e schedule: a campaign still scheduled for a time that has passed is refused", async () => {
  const fake = await preparedFake();
  const ids = campaignIds(fake);
  fake.base.schedule(ids["02"], at("2026-12-03T06:00:00Z"));
  fake.base.markSent(ids["02"]);
  fake.base.schedule(ids["03"], at("2026-12-04T05:00:00Z"));
  await refusedSchedule(
    fake,
    LIVE,
    at("2026-12-04T05:30:00Z"),
    /03 Starting in one hour: it is scheduled for Friday 4 December 2026 07:00 SAST \(10:30 IST\), which has passed/,
    "03 in the past",
  );
});

test("§3e schedule refuses 06 or 07 scheduled without an offer; 06 scheduled by hand before 05 is a warning more than 24 hours ahead and a problem within them", async () => {
  const leftover = await preparedFake();
  leftover.base.schedule(
    leftover.titled("06")[0].id,
    at("2026-12-08T07:00:00Z"),
  );
  await refusedSchedule(
    leftover,
    LIVE_NO_OFFER,
    NOW,
    /06 Your questions answered: ".*" is scheduled for .*, but there is no offer: unschedule it/,
    "06 without an offer",
  );
  const handmade = await preparedFake();
  handmade.base.schedule(
    handmade.titled("06")[0].id,
    at("2026-12-08T07:00:00Z"),
  );
  const warned = await runOp(handmade, () =>
    mm.schedule(MC_EVENT, LIVE, deps(handmade), NOW),
  );
  assert.equal(warned.report.outcome, "done", allText(warned.report));
  assert.equal(warned.writes.length, 3, "02-04 are still scheduled");
  assert.match(
    levels(warned.report, "warn").join("\n"),
    /06 Your questions answered: it follows up on 05's replay and offer, so 05 must go out before it: schedule 05 first \(it needs the replay link\), or unschedule it \(a warning until Monday 7 December 2026 09:00 SAST .*, 24 hours before the offer emails, a problem from then on\)/,
  );
  // Within 24 hours of 06 (02-04 never scheduled, their times passed).
  const late = await preparedFake();
  late.base.schedule(late.titled("06")[0].id, at("2026-12-08T07:00:00Z"));
  const within = await refusedSchedule(
    late,
    LIVE,
    at("2026-12-07T10:00:00Z"), // Mon 12:00 SAST
    /^06 Your questions answered: it follows up on 05's replay and offer, so 05 must go out before it: schedule 05 first \(it needs the replay link\), or unschedule it$/,
    "06 before 05, within 24 hours",
  );
  assert.equal(levels(within, "problem").length, 1, allText(within));
  assert.doesNotMatch(allText(within), /a warning until/);
});

// ── unschedule and status ──────────────────────────────────────────────────

test("§3e unschedule turns the chosen scheduled emails back into drafts; reruns, sending ones and absent ones change nothing; no choice, 01 or unknown ids are refused", async () => {
  const fake = await preparedFake();
  await mm.schedule(MC_EVENT, LIVE, deps(fake), NOW);
  const ids = campaignIds(fake);
  const { report, writes } = await runOp(fake, () =>
    mm.unschedule(MC_EVENT, LIVE, deps(fake), ["03", "02", "03", "05"]),
  );
  assert.equal(report.outcome, "done", allText(report));
  assert.deepEqual(
    writes.map((write) => [write.method, write.path, write.body]),
    [
      ["POST", `/campaigns/${ids["02"]}/actions/unschedule`, undefined],
      ["POST", `/campaigns/${ids["03"]}/actions/unschedule`, undefined],
    ],
  );
  assert.deepEqual(
    ["02", "03", "04"].map((id) => fake.titled(id)[0].status),
    ["save", "save", "schedule"],
  );
  assert.match(
    allText(report),
    /\[ok\] 02 See you tomorrow: unscheduled \(it was set for Thursday 3 December 2026 08:00 SAST \(11:30 IST\)\); it is a draft again/,
  );
  assert.match(
    allText(report),
    /05 Replay and offer: not scheduled; nothing to do/,
  );
  const again = await runOp(fake, () =>
    mm.unschedule(MC_EVENT, LIVE, deps(fake), ["02", "03"]),
  );
  assert.equal(again.writes.length, 0);
  assert.match(
    allText(again.report),
    /unschedule: nothing was scheduled among the emails chosen; nothing was changed/,
  );
  for (const bad of [[], ["01"], ["08"], ["02", "x"]]) {
    const refused = await runOp(fake, () =>
      mm.unschedule(MC_EVENT, LIVE, deps(fake), bad),
    );
    assert.equal(refused.report.outcome, "refused", JSON.stringify(bad));
    assert.equal(refused.requests.length, 0, JSON.stringify(bad));
    assert.match(
      allText(refused.report),
      /choose the emails to unschedule, from 02 to 07/,
    );
  }
  fake.setStatus(ids["04"], "sending");
  const sending = await runOp(fake, () =>
    mm.unschedule(MC_EVENT, LIVE, deps(fake), ["04"]),
  );
  assert.equal(sending.report.outcome, "done");
  assert.equal(sending.writes.length, 0);
  assert.match(
    levels(sending.report, "warn").join("\n"),
    /04 We’re live: sending now; Mailchimp cannot unschedule an email that has started sending/,
  );
  const empty = managerFake();
  const absent = await runOp(empty, () =>
    mm.unschedule(MC_EVENT, LIVE, deps(empty), ["02"]),
  );
  assert.equal(absent.report.outcome, "done");
  assert.match(
    allText(absent.report),
    /02 See you tomorrow: ".*" is not in Mailchimp: nothing to unschedule/,
  );
});

test("§3e unschedule works as a safety valve even when the webinar is no longer approved or renderable", async () => {
  const fake = await preparedFake();
  await mm.schedule(MC_EVENT, LIVE, deps(fake), NOW);
  const { report, writes } = await runOp(fake, () =>
    mm.unschedule({ ...MC_EVENT, approved: false }, LIVE_NO_OFFER, deps(fake), [
      "04",
    ]),
  );
  assert.equal(report.outcome, "done", allText(report));
  assert.equal(writes.length, 1);
  assert.equal(fake.titled("04")[0].status, "save");
});

test("§3e status: one row per email with its subject, audience, planned time (the owner's 02 time), what it waits for and Mailchimp's status; missing when absent; zero writes", async () => {
  const fake = await preparedFake();
  await mm.schedule(MC_EVENT, LIVE, deps(fake), NOW);
  await mm.unschedule(MC_EVENT, LIVE, deps(fake), ["02", "03"]);
  const { report, writes } = await runOp(fake, () =>
    mm.status(MC_EVENT, LIVE, deps(fake, { email02At: "2026-12-03T18:30" })),
  );
  assert.equal(report.outcome, "done", allText(report));
  assert.equal(writes.length, 0);
  const emails = renderedFor(MC_EVENT, LIVE);
  assert.deepEqual(
    report.emails.map((row) => [
      row.id,
      row.status,
      row.heldFor,
      row.planned,
      row.audience,
      row.segmentName,
      row.title,
      row.subject,
      row.upToDate,
    ]),
    IDS.map((id) => [
      id,
      id === "04" ? "schedule" : "save",
      { "05": "replay", "06": "05", "07": "05" }[id] ?? null,
      true,
      id === "06" || id === "07" ? "non-buyers" : "registered",
      id === "06" || id === "07" ? NAMES.nonBuyers : NAMES.registered,
      TITLE(id),
      emails[id].subject,
      true,
    ]),
  );
  assert.deepEqual(
    report.emails.map((row) => row.plannedAt.toISOString()),
    [
      "2026-12-03T16:30:00.000Z", // the owner's 02 time
      "2026-12-04T05:00:00.000Z",
      "2026-12-04T06:00:00.000Z",
      "2026-12-05T07:00:00.000Z",
      "2026-12-08T07:00:00.000Z",
      "2026-12-09T07:00:00.000Z",
    ],
  );
  assert.equal(
    report.emails[2].sendAt.toISOString(),
    "2026-12-04T06:00:00.000Z",
  );
  assert.match(
    allText(report),
    /status: read from Mailchimp; nothing was changed/,
  );
  const empty = managerFake();
  const nothing = await runOp(empty, () =>
    mm.status(MC_EVENT, LIVE_NO_OFFER, deps(empty)),
  );
  assert.deepEqual(
    nothing.report.emails.map(
      (row) => `${row.id}:${row.status}:${row.planned}`,
    ),
    [
      "02:missing:true",
      "03:missing:true",
      "04:missing:true",
      "05:missing:true",
      "06:missing:false",
      "07:missing:false",
    ],
  );
  assert.match(
    allText(nothing.report),
    /02 See you tomorrow: not in Mailchimp yet: prepare creates it/,
  );
});

test("W4 status says what every draft waits for, and warns once nothing holds it or its time has passed", async () => {
  const fake = await preparedFake();
  const linesAt = async (now, settings) => {
    const { report, writes } = await runOp(fake, () =>
      mm.status(MC_EVENT, settings, deps(fake, { now: () => at(now) })),
    );
    assert.equal(report.outcome, "done", allText(report));
    assert.equal(writes.length, 0);
    assert.deepEqual(levels(report, "problem"), []);
    const drafts = (level) =>
      levels(report, level).filter((line) =>
        /wait|not scheduled|schedule the emails/.test(line),
      );
    return { info: drafts("info"), warn: drafts("warn") };
  };
  const time = {
    "02": "Thursday 3 December 2026 08:00 SAST (11:30 IST)",
    "03": "Friday 4 December 2026 07:00 SAST (10:30 IST)",
    "04": "Friday 4 December 2026 08:00 SAST (11:30 IST)",
    "05": "Saturday 5 December 2026 09:00 SAST (12:30 IST)",
    "06": "Tuesday 8 December 2026 09:00 SAST (12:30 IST)",
    "07": "Wednesday 9 December 2026 09:00 SAST (12:30 IST)",
  };
  const name = {
    "02": "02 See you tomorrow",
    "03": "03 Starting in one hour",
    "04": "04 We’re live",
    "05": "05 Replay and offer",
    "06": "06 Your questions answered",
    "07": "07 Last day",
  };
  const notYet = (id) =>
    `${name[id]}: not scheduled, so it would not go out: schedule the emails (planned for ${time[id]})`;
  const waits = (id) =>
    `${name[id]}: it waits for 05 to be scheduled (planned for ${time[id]})`;
  const missed = (id) =>
    `${name[id]}: not scheduled, and its time (${time[id]}) has passed or is less than 5 minutes away, so it will not go out`;
  // Prepared, not scheduled yet, no replay link.
  assert.deepEqual(await linesAt("2026-12-01T08:00:00Z", LIVE), {
    warn: ["02", "03", "04"].map(notYet),
    info: [
      `${name["05"]}: it waits for the replay link (planned for ${time["05"]}): save the link in Details, publish, then schedule the emails again`,
      ...["06", "07"].map(waits),
    ],
  });
  // After the webinar: the replay link is saved, and nobody scheduled 05.
  assert.deepEqual(await linesAt("2026-12-04T10:00:00Z", LIVE_REPLAY), {
    warn: [...["02", "03", "04"].map(missed), notYet("05")],
    info: ["06", "07"].map(waits),
  });
  // Sunday: 05's time has passed, with and without the link.
  assert.deepEqual(
    (await linesAt("2026-12-06T10:00:00Z", LIVE_REPLAY)).warn.at(-1),
    `${name["05"]}: its planned time (${time["05"]}) has passed: schedule the emails now, and it goes at the first quarter hour at least 15 minutes later`,
  );
  assert.deepEqual(
    (await linesAt("2026-12-06T10:00:00Z", LIVE)).warn.at(-1),
    `${name["05"]}: its planned time has passed, and it still waits for the replay link (planned for ${time["05"]}): save the link in Details, publish, then schedule the emails again`,
  );
});

test("W4 an email changed after it was scheduled: status says how to send the new words, and that nothing can change one that has gone", async () => {
  const fake = await preparedFake();
  await mm.schedule(MC_EVENT, LIVE, deps(fake), NOW);
  fake.base.markSent(fake.titled("02")[0].id);
  // The owner publishes their own 02, 03 and 04 afterwards.
  const ownEmails = Object.fromEntries(
    ["02", "03", "04"].map((id) => [
      id,
      { subject: "", html: ownEmailHtml(id) },
    ]),
  );
  const status = async (now = NOW) =>
    (
      await runOp(fake, () =>
        mm.status(MC_EVENT, LIVE, deps(fake, { ownEmails, now: () => now })),
      )
    ).report;
  const report = await status();
  assert.deepEqual(
    report.emails.slice(0, 3).map((row) => [row.status, row.upToDate]),
    [
      ["sent", false],
      ["schedule", false],
      ["schedule", false],
    ],
  );
  const older = levels(report, "warn").filter((line) =>
    line.includes("older words"),
  );
  assert.equal(older.length, 3, allText(report));
  assert.match(
    older[0],
    /^02 See you tomorrow: already sent .* with older words or settings; nothing can change it now$/,
  );
  for (const [index, name] of [
    [1, "03 Starting in one hour"],
    [2, "04 We’re live"],
  ]) {
    assert.match(
      older[index],
      new RegExp(
        `^${name}: scheduled for .* with older words or settings: unschedule it, prepare again, then schedule$`,
      ),
    );
  }
  // That path works: unschedule, prepare, schedule.
  await mm.unschedule(MC_EVENT, LIVE, deps(fake, { ownEmails }), ["03", "04"]);
  await mm.prepare(MC_EVENT, LIVE, deps(fake, { ownEmails }));
  await mm.schedule(MC_EVENT, LIVE, deps(fake, { ownEmails }), NOW);
  assert.deepEqual(
    (await status()).emails
      .slice(1, 3)
      .map((row) => [row.status, row.upToDate]),
    [
      ["schedule", true],
      ["schedule", true],
    ],
  );
  // 04 changed again, at the minute it goes out: too late for that advice.
  const last = { ...ownEmails, "04": { subject: "New subject", html: "" } };
  const goingOut = await runOp(fake, () =>
    mm.status(
      MC_EVENT,
      LIVE,
      deps(fake, {
        ownEmails: last,
        now: () => at("2026-12-04T06:01:00Z"),
      }),
    ),
  );
  assert.ok(
    levels(goingOut.report, "warn").some((line) =>
      /^04 We’re live: .* with older words or settings; nothing can change it now$/.test(
        line,
      ),
    ),
    allText(goingOut.report),
  );
});

test("W4 changeInTime: new words are advised only for an email that goes out, or is now planned, at least 15 minutes from now; email 05 can always get them, since it still goes after its time", () => {
  const now = at("2026-12-04T04:45:00Z");
  const after = (ms) => new Date(now.getTime() + ms);
  const lead = 15 * 60_000;
  assert.equal(mm.CHANGE_LEAD_MS, lead);
  for (const id of ["02", "03", "04", "06", "07"]) {
    for (const [ms, expected] of [
      [lead + 1, true],
      [lead, true],
      [lead - 1, false],
      [0, false],
      [-1, false],
      [-86_400_000, false],
    ]) {
      for (const [sendAt, plannedAt] of [
        [after(ms), after(ms)],
        [after(ms), null],
        [null, after(ms)],
        // Moved: one of the two times is too close, or past, already.
        [after(ms), after(lead - 1)],
        [after(-1), after(ms)],
      ]) {
        assert.equal(
          mm.changeInTime(id, sendAt, plannedAt, now),
          expected,
          `${id} ${ms}: ${sendAt} and ${plannedAt}`,
        );
      }
    }
    assert.equal(mm.changeInTime(id, null, null, now), false);
  }
  for (const ms of [lead, lead - 1, 0, -86_400_000]) {
    assert.equal(
      mm.changeInTime("05", after(ms), after(ms), now),
      true,
      `05 ${ms}`,
    );
  }
});

test("W4 an email changed minutes before it goes out: prepare, schedule and status say it is too late, never to unschedule it (nobody would get it then); the moment it is due it counts as going out; email 05 can still be changed", async () => {
  const fake = await preparedFake();
  const first = await mm.schedule(MC_EVENT, LIVE_REPLAY, deps(fake), NOW);
  assert.equal(first.outcome, "done", allText(first));
  fake.base.markSent(fake.titled("02")[0].id);
  // 03 goes on Friday 4 December at 07:00 SAST, 04 at 08:00, 05 on Saturday
  // at 09:00. The owner publishes new subjects for all three.
  const ownEmails = Object.fromEntries(
    ["03", "04", "05"].map((id) => [id, { subject: `New ${id}`, html: "" }]),
  );
  const change = "unschedule it, prepare again, then schedule";
  const tooLate = "too late to change it in time, so leave it as it is";
  // While 04 or 05 could still get the new words, nothing is scheduled.
  const runAt = async (time, outcome = "refused") => {
    const now = () => at(time);
    const run = deps(fake, { ownEmails, now });
    const lines = (report, level, id) =>
      levels(report, level).filter(
        (line) => line.startsWith(`${id} `) && line.includes("older words"),
      );
    const prepared = await runOp(fake, () =>
      mm.prepare(MC_EVENT, LIVE_REPLAY, run),
    );
    const scheduled = await runOp(fake, () =>
      mm.schedule(MC_EVENT, LIVE_REPLAY, run, at(time)),
    );
    const status = await runOp(fake, () =>
      mm.status(MC_EVENT, LIVE_REPLAY, run),
    );
    for (const { writes } of [prepared, scheduled, status]) {
      assert.equal(writes.length, 0, time);
    }
    assert.equal(scheduled.report.outcome, outcome, time);
    return (id) => ({
      prepare: lines(prepared.report, "warn", id).map((line) =>
        line.replace(/^.*?: it carries older words or settings: /, ""),
      ),
      schedule: ["problem", "warn"].flatMap((level) =>
        lines(scheduled.report, level, id).map(
          (line) =>
            `${level}: ${line.replace(/^.*? with older words or settings: /, "")}`,
        ),
      ),
      status: lines(status.report, "warn", id).map((line) =>
        line.replace(/^.*? with older words or settings[:;] /, ""),
      ),
      row: status.report.emails.find((row) => row.id === id).status,
    });
  };
  const inTime = {
    prepare: [`to change it, ${change}`],
    schedule: [`problem: ${change}`],
    status: [change],
    row: "schedule",
  };
  const late = {
    prepare: [tooLate],
    schedule: [`warn: ${tooLate}`],
    status: [tooLate],
    row: "schedule",
  };
  const goingOut = {
    ...late,
    status: ["nothing can change it now"],
    row: "sending",
  };

  const quarterTo = await runAt("2026-12-04T04:45:00Z");
  assert.deepEqual(["03", "04", "05"].map(quarterTo), [inTime, inTime, inTime]);
  const later = await runAt("2026-12-04T04:45:01Z");
  assert.deepEqual(["03", "04", "05"].map(later), [late, inTime, inTime]);
  const due = await runAt("2026-12-04T05:00:00Z");
  assert.deepEqual(["03", "04", "05"].map(due), [goingOut, inTime, inTime]);

  // 05 minutes before its time: taken back now, it still goes, a bit later.
  for (const id of ["03", "04"]) fake.base.markSent(fake.titled(id)[0].id);
  const saturday = "2026-12-05T06:55:00Z";
  assert.deepEqual((await runAt(saturday))("05"), inTime);
  // From its own minute on it is going out, and is left alone like the rest.
  const sending = await runAt("2026-12-05T07:00:00Z", "done");
  assert.deepEqual(sending("05"), goingOut);
  const run = deps(fake, { ownEmails, now: () => at(saturday) });
  await mm.unschedule(MC_EVENT, LIVE_REPLAY, run, ["05"]);
  await mm.prepare(MC_EVENT, LIVE_REPLAY, run);
  const again = await mm.schedule(MC_EVENT, LIVE_REPLAY, run, at(saturday));
  assert.equal(again.outcome, "done", allText(again));
  assert.equal(fake.titled("05")[0].sendTime, "2026-12-05T07:15:00+00:00");
  assert.equal(fake.titled("05")[0].settings.subject_line, "New 05");
});

test("W4 one email past changing doesn't hold the others back: 03 goes out in 7 minutes with the old words, and 04, taken back and prepared again, is scheduled with the new ones", async () => {
  const fake = await preparedFake();
  const first = await mm.schedule(MC_EVENT, LIVE, deps(fake), NOW);
  assert.equal(first.outcome, "done", allText(first));
  fake.base.markSent(fake.titled("02")[0].id);
  const ids = campaignIds(fake);
  const ownEmails = {
    "03": { subject: "New 03", html: "" },
    "04": { subject: "New 04", html: "" },
  };
  // 03 goes at 07:00 SAST and 04 at 08:00; it is 06:53.
  const moment = at("2026-12-04T04:53:00Z");
  const run = deps(fake, { ownEmails, now: () => moment });
  await mm.unschedule(MC_EVENT, LIVE, run, ["04"]);
  const prepared = await mm.prepare(MC_EVENT, LIVE, run);
  assert.equal(prepared.outcome, "done", allText(prepared));
  const { report, writes } = await runOp(fake, () =>
    mm.schedule(MC_EVENT, LIVE, run, moment),
  );
  assert.equal(report.outcome, "done", allText(report));
  assert.deepEqual(
    writes.map((write) => write.path),
    [`/campaigns/${ids["04"]}/actions/schedule`],
  );
  assert.deepEqual(levels(report, "problem"), []);
  assert.deepEqual(levels(report, "warn"), [
    '03 Starting in one hour: "webinar-2026-12-04 · 03 · Starting in one hour" is scheduled for Friday 4 December 2026 07:00 SAST (10:30 IST) with older words or settings: too late to change it in time, so leave it as it is',
  ]);
  const [three, four] = ["03", "04"].map((id) => fake.titled(id)[0]);
  assert.notEqual(three.settings.subject_line, "New 03");
  assert.equal(three.status, "schedule");
  assert.equal(four.settings.subject_line, "New 04");
  assert.equal(four.sendTime, "2026-12-04T06:00:00+00:00");
});

test("W4 status when the emails can't be made: it says why and what Mailchimp holds, and never that there is no offer (nobody should take 02 to 04 back for that)", async () => {
  const fake = await preparedFake();
  const first = await mm.schedule(MC_EVENT, LIVE_REPLAY, deps(fake), NOW);
  assert.equal(first.outcome, "done", allText(first));
  // An email the owner wrote that no longer passes the checks.
  const ownEmails = {
    "04": { subject: "", html: ownEmailHtml("04").replace("*|UNSUB|*", SITE) },
  };
  const { report, writes } = await runOp(fake, () =>
    mm.status(MC_EVENT, LIVE_REPLAY, deps(fake, { ownEmails })),
  );
  assert.equal(writes.length, 0);
  assert.deepEqual(levels(report, "problem"), []);
  assert.deepEqual(levels(report, "warn"), [
    `the emails cannot be made: 04: ${OWN_EMAIL_TEXT.noUnsubscribe}`,
  ]);
  assert.deepEqual(
    levels(report, "info").map((line) => line.replace(/^(\d\d) .*?: /, "$1: ")),
    [
      "02: scheduled for Thursday 3 December 2026 08:00 SAST (11:30 IST)",
      "03: scheduled for Friday 4 December 2026 07:00 SAST (10:30 IST)",
      "04: scheduled for Friday 4 December 2026 08:00 SAST (11:30 IST)",
      "05: scheduled for Saturday 5 December 2026 09:00 SAST (12:30 IST)",
      "06: scheduled for Tuesday 8 December 2026 09:00 SAST (12:30 IST)",
      "07: scheduled for Wednesday 9 December 2026 09:00 SAST (12:30 IST)",
    ],
  );
  // The offer gone as well as the emails' words: still only what is there.
  assert.ok(!allText(report).includes("no offer"), allText(report));
  assert.deepEqual(
    report.emails.map((row) => [row.status, row.upToDate, row.elsewhere]),
    Array(6).fill(["schedule", null, false]),
  );
});

// ── The owner's Friday plan, after the webinar ────────────────────────────

/** The owner's Friday plan (SAST): 02 Thu 18:00; 05, 06 and 07 Fri 11:00, 13:00 and 15:00. */
const FRIDAY_OWN = Object.freeze({
  email02At: "2026-12-03T18:00",
  email05At: "2026-12-04T11:00",
  email06At: "2026-12-04T13:00",
  email07At: "2026-12-04T15:00",
});
/** Friday 4 December 2026 at a SAST time ("HH:MM" or "HH:MM:SS"). */
const friday = (time) => at(`2026-12-04T${time}+02:00`);
/** A Friday time as reports show it: SAST, then IST. */
const fri = (sast, ist) => `Friday 4 December 2026 ${sast} SAST (${ist} IST)`;
/** The deps of a run on Friday at `time` (status reads its clock from them). */
const fridayDeps = (fake, time, extra = {}) =>
  deps(fake, { ...FRIDAY_OWN, now: () => friday(time), ...extra });
/** The line for a 06 or 07 held because its time is not after 05's new time. */
const heldAfter05 = (id, time, time05) =>
  `${id} ${id === "06" ? "Your questions answered" : "Last day"}: not scheduled: its time (${time}) is not after 05's new time (${time05}): choose a later time for ${id} in Details, publish, then schedule again`;

/**
 * The Friday plan, prepared and scheduled on Thursday at 12:00 SAST (02–04
 * scheduled, 05–07 held for the replay link); then the webinar ran and
 * 02–04 went out.
 */
async function fridayAfterWebinar() {
  const fake = await preparedFake();
  const thursday = await mm.schedule(
    MC_EVENT,
    LIVE,
    deps(fake, FRIDAY_OWN),
    at("2026-12-03T10:00:00Z"),
  );
  assert.equal(thursday.outcome, "done", allText(thursday));
  const ids = campaignIds(fake);
  for (const id of ["02", "03", "04"]) fake.base.markSent(ids[id]);
  return { fake, ids };
}

/** As fridayAfterWebinar, with the replay link saved by 09:30: 05, 06 and 07 scheduled then. */
async function fridayAllScheduled() {
  const { fake, ids } = await fridayAfterWebinar();
  const report = await mm.schedule(
    MC_EVENT,
    LIVE_REPLAY,
    deps(fake, FRIDAY_OWN),
    friday("09:30"),
  );
  assert.equal(report.outcome, "done", allText(report));
  assert.deepEqual(
    ["05", "06", "07"].map((id) => fake.titled(id)[0].sendTime),
    [
      "2026-12-04T09:00:00+00:00",
      "2026-12-04T11:00:00+00:00",
      "2026-12-04T13:00:00+00:00",
    ],
  );
  return { fake, ids };
}

test("§3e Friday 10:15, unschedule 05 alone (06 and 07 at 13:00 and 15:00): only 05 changes, with a warning that 06 and 07 would go without it; status then lists each as a problem", async () => {
  const unheld05 = `05 Replay and offer: not scheduled, so it would not go out: schedule the emails (planned for ${fri("11:00", "14:30")})`;
  const { fake, ids } = await fridayAllScheduled();
  const un = await runOp(fake, () =>
    mm.unschedule(MC_EVENT, LIVE_REPLAY, fridayDeps(fake, "10:15"), ["05"]),
  );
  assert.equal(un.report.outcome, "done", allText(un.report));
  assert.deepEqual(
    un.writes.map((write) => write.path),
    [`/campaigns/${ids["05"]}/actions/unschedule`],
  );
  assert.deepEqual(
    ["05", "06", "07"].map((id) => fake.titled(id)[0].status),
    ["save", "schedule", "schedule"],
    "unschedule still changes only the emails chosen",
  );
  assert.deepEqual(levels(un.report, "warn"), [
    "06 and 07 are still scheduled and would go without 05: unschedule them too, or schedule 05 again",
  ]);
  const status = await runOp(fake, () =>
    mm.status(MC_EVENT, LIVE_REPLAY, fridayDeps(fake, "10:15")),
  );
  assert.equal(status.report.outcome, "done", allText(status.report));
  assert.equal(status.writes.length, 0);
  assert.deepEqual(levels(status.report, "problem"), [
    "06 Your questions answered: it follows up on 05's replay and offer, so 05 must go out before it: schedule 05 first (it needs the replay link), or unschedule it",
    "07 Last day: it follows up on 05's replay and offer, so 05 must go out before it: schedule 05 first (it needs the replay link), or unschedule it",
  ]);
  assert.deepEqual(levels(status.report, "warn"), [unheld05]);
  // 05 (already a draft) with 06: 07 is left, and named alone.
  const more = await runOp(fake, () =>
    mm.unschedule(MC_EVENT, LIVE_REPLAY, fridayDeps(fake, "10:20"), [
      "05",
      "06",
    ]),
  );
  assert.deepEqual(
    more.writes.map((write) => write.path),
    [`/campaigns/${ids["06"]}/actions/unschedule`],
  );
  assert.deepEqual(levels(more.report, "warn"), [
    "07 is still scheduled and would go without 05: unschedule it too, or schedule 05 again",
  ]);
  // Nothing after 05 left scheduled: no warning; status only says that 05
  // is a draft that nothing holds any more.
  const last = await runOp(fake, () =>
    mm.unschedule(MC_EVENT, LIVE_REPLAY, fridayDeps(fake, "10:25"), [
      "05",
      "07",
    ]),
  );
  assert.equal(last.writes.length, 1);
  assert.deepEqual(levels(last.report, "warn"), []);
  const quiet = await runOp(fake, () =>
    mm.status(MC_EVENT, LIVE_REPLAY, fridayDeps(fake, "10:25")),
  );
  assert.deepEqual(
    [...levels(quiet.report, "problem"), ...levels(quiet.report, "warn")],
    [unheld05],
  );
  // 06 alone while 05 stays scheduled: 07 does not wait for 06.
  const other = await fridayAllScheduled();
  const only06 = await runOp(other.fake, () =>
    mm.unschedule(MC_EVENT, LIVE_REPLAY, fridayDeps(other.fake, "10:15"), [
      "06",
    ]),
  );
  assert.equal(only06.writes.length, 1);
  assert.deepEqual(levels(only06.report, "warn"), []);
});

test("§3e unschedule 05 again while 06 and 07 stay scheduled: nothing changes, and the warning that they would go without 05 still shows; when Mailchimp accepts 06's unschedule but still shows it scheduled, the run fails with that warning too", async () => {
  const without05 =
    "06 and 07 are still scheduled and would go without 05: unschedule them too, or schedule 05 again";
  const { fake } = await fridayAllScheduled();
  const first = await mm.unschedule(
    MC_EVENT,
    LIVE_REPLAY,
    fridayDeps(fake, "10:15"),
    ["05"],
  );
  assert.equal(first.outcome, "done", allText(first));
  // 05 is a draft already: nothing to unschedule, and the warning stays.
  const twice = await runOp(fake, () =>
    mm.unschedule(MC_EVENT, LIVE_REPLAY, fridayDeps(fake, "10:16"), ["05"]),
  );
  assert.equal(twice.report.outcome, "done", allText(twice.report));
  assert.equal(twice.writes.length, 0);
  assert.deepEqual(twice.report.steps, [
    {
      level: "info",
      text: "05 Replay and offer: not scheduled; nothing to do",
    },
    {
      level: "ok",
      text: "unschedule: nothing was scheduled among the emails chosen; nothing was changed",
    },
    { level: "warn", text: without05 },
  ]);
  // Mailchimp answers 06's unschedule, yet still shows it scheduled.
  const other = await fridayAllScheduled();
  const unschedule06 = `/campaigns/${other.ids["06"]}/actions/unschedule`;
  const sticky = {
    ...other.fake,
    fetch: async (input, init) => {
      const answer = await other.fake.fetch(input, init);
      if (new URL(String(input)).pathname.endsWith(unschedule06)) {
        other.fake.base.schedule(other.ids["06"], friday("13:00"));
      }
      return answer;
    },
  };
  const failed = await runOp(sticky, () =>
    mm.unschedule(MC_EVENT, LIVE_REPLAY, fridayDeps(sticky, "10:15"), [
      "05",
      "06",
    ]),
  );
  assert.equal(failed.report.outcome, "failed", allText(failed.report));
  assert.deepEqual(
    failed.writes.map((write) => write.path),
    [`/campaigns/${other.ids["05"]}/actions/unschedule`, unschedule06],
  );
  assert.deepEqual(levels(failed.report, "problem"), [
    "after unscheduling: 06 Your questions answered: Mailchimp does not show it as a draft",
  ]);
  assert.deepEqual(levels(failed.report, "warn"), [without05]);
  assert.deepEqual(
    ["05", "06", "07"].map((id) => other.fake.titled(id)[0].status),
    ["save", "schedule", "schedule"],
  );
});

test("§3e status flags 05 still scheduled after the replay link was cleared and republished, and an email scheduled to go before an earlier one (with how to move it back)", async () => {
  const { fake, ids } = await fridayAllScheduled();
  const cleared = await runOp(fake, () =>
    mm.status(MC_EVENT, LIVE, fridayDeps(fake, "09:45")),
  );
  assert.equal(cleared.report.outcome, "done", allText(cleared.report));
  assert.equal(cleared.writes.length, 0);
  assert.deepEqual(levels(cleared.report, "problem"), [
    "05 Replay and offer: the replay link is not saved, yet it is scheduled: unschedule it until the replay works",
  ]);
  // 07 moved in Mailchimp to 12:00 (planned 15:00), before 06 (13:00).
  fake.base.schedule(ids["07"], friday("12:00"));
  const order = await runOp(fake, () =>
    mm.status(MC_EVENT, LIVE_REPLAY, fridayDeps(fake, "09:45")),
  );
  assert.deepEqual(levels(order.report, "problem"), [
    `07 Last day: 07 Last day (${fri("12:00", "15:30")}) would not go after 06 Your questions answered (${fri("13:00", "16:30")}): keep the order 02, 03, 04, 05, 06, 07: it is already scheduled in Mailchimp for ${fri("12:00", "15:30")}; unschedule it in section 5, then schedule again`,
  ]);
});

test("W4 status names an email still scheduled for another time than planned, with how to move it; once the planned time can't be met any more it needs a later one first, and schedule says the same; a 05 that goes late is not that", async () => {
  const { fake, ids } = await fridayAllScheduled();
  const run = (operation, time, extra) =>
    runOp(fake, () =>
      operation === "status"
        ? mm.status(MC_EVENT, LIVE_REPLAY, fridayDeps(fake, time, extra))
        : mm.schedule(
            MC_EVENT,
            LIVE_REPLAY,
            fridayDeps(fake, time, extra),
            friday(time),
          ),
    );
  const elsewhere = (report) =>
    report.emails.filter((row) => row.elsewhere).map((row) => row.id);
  const statusAt = async (time, extra) => {
    const { report, writes } = await run("status", time, extra);
    assert.equal(report.outcome, "done", allText(report));
    assert.equal(writes.length, 0);
    return { named: elsewhere(report), warned: levels(report, "warn") };
  };
  const unscheduleIt = "to move it, unschedule it, then schedule again";
  const chooseLater =
    "that time can't be met any more, so to move it choose a later time in Details, publish, unschedule it, then schedule again";

  // As planned: nothing to say.
  assert.deepEqual(await statusAt("09:45"), { named: [], warned: [] });

  // Moved in the manager; Mailchimp still has the old time.
  assert.deepEqual(await statusAt("09:45", { email07At: "2026-12-04T16:00" }), {
    named: ["07"],
    warned: [
      `07 Last day: scheduled for ${fri("15:00", "18:30")}, not the planned ${fri("16:00", "19:30")}: ${unscheduleIt}`,
    ],
  });

  // 05 brought forward while it still can be: that is no late replay.
  const sooner = { email05At: "2026-12-04T10:30" };
  const soonerTimes = `scheduled for ${fri("11:00", "14:30")}, not the planned ${fri("10:30", "14:00")}`;
  assert.deepEqual(await statusAt("09:45", sooner), {
    named: ["05"],
    warned: [`05 Replay and offer: ${soonerTimes}: ${unscheduleIt}`],
  });
  assert.deepEqual(
    levels((await run("schedule", "09:45", sooner)).report, "warn"),
    [
      `05 Replay and offer: already ${soonerTimes}: left as it is; ${unscheduleIt}`,
    ],
  );
  assert.deepEqual((await statusAt("10:26", sooner)).named, []);

  // 06 brought forward to 11:30: that still works until 5 minutes before it.
  fake.base.markSent(ids["05"]);
  const forward = { email06At: "2026-12-04T11:30" };
  const times = `scheduled for ${fri("13:00", "16:30")}, not the planned ${fri("11:30", "15:00")}`;
  for (const [time, advice] of [
    ["11:24:59", unscheduleIt],
    ["11:25", chooseLater],
    ["11:31", chooseLater],
  ]) {
    assert.deepEqual(
      await statusAt(time, forward),
      {
        named: ["06"],
        warned: [`06 Your questions answered: ${times}: ${advice}`],
      },
      time,
    );
    const again = await run("schedule", time, forward);
    assert.equal(again.writes.length, 0);
    assert.deepEqual(
      levels(again.report, "warn").filter((line) => line.startsWith("06 ")),
      [
        `06 Your questions answered: already ${times}: left as it is; ${advice}`,
      ],
      time,
    );
  }

  // A late replay: 05 goes later than planned, which is right.
  const late = await fridayAfterWebinar();
  const at1250 = await mm.schedule(
    MC_EVENT,
    LIVE_REPLAY,
    deps(late.fake, FRIDAY_OWN),
    friday("12:50"),
  );
  assert.equal(at1250.outcome, "done", allText(at1250));
  assert.equal(late.fake.titled("05")[0].sendTime, "2026-12-04T11:15:00+00:00");
  const seen = await mm.status(
    MC_EVENT,
    LIVE_REPLAY,
    fridayDeps(late.fake, "12:51"),
  );
  assert.deepEqual(elsewhere(seen), []);
});

test("W4 an email scheduled to go to other people than planned: however soon it goes, schedule refuses, and prepare and status say to unschedule it now, never to leave it; then it goes to the right ones", async () => {
  const { fake, ids } = await fridayAllScheduled();
  fake.base.markSent(ids["05"]);
  const [six] = fake.titled("06");
  const right = six.segmentId;
  const line = `06 Your questions answered: "${TITLE("06")}" is scheduled for ${fri("13:00", "16:30")}, but not for the people it is meant for (the segment "${NAMES.nonBuyers}"): unschedule it now, even shortly before it goes, then prepare again and schedule`;
  const about06 = (report) =>
    report.steps
      .filter(({ text }) => text.startsWith("06 ") && text.includes("people"))
      .map(({ level, text }) => [level, text]);
  // Its words are current, or older ones too: the people come first.
  const ownEmails = { "06": { subject: "New 06", html: "" } };
  for (const [whom, wrong] of [
    ["everyone registered", fake.titled("05")[0].segmentId],
    ["the whole audience", null],
  ]) {
    assert.notEqual(wrong, right);
    six.segmentId = wrong;
    for (const time of ["09:45", "12:50", "13:00"]) {
      for (const extra of [{}, { ownEmails }]) {
        const run = fridayDeps(fake, time, extra);
        const what = `${whom}, ${time}`;
        const scheduled = await runOp(fake, () =>
          mm.schedule(MC_EVENT, LIVE_REPLAY, run, friday(time)),
        );
        const status = await runOp(fake, () =>
          mm.status(MC_EVENT, LIVE_REPLAY, run),
        );
        const prepared = await runOp(fake, () =>
          mm.prepare(MC_EVENT, LIVE_REPLAY, run),
        );
        assert.equal(scheduled.report.outcome, "refused", what);
        for (const { report, writes } of [scheduled, status, prepared]) {
          assert.deepEqual(about06(report), [["problem", line]], what);
          assert.doesNotMatch(allText(report), /06 [^\n]*leave it as it is/);
          assert.equal(writes.length, 0, what);
        }
        assert.deepEqual(
          status.report.emails
            .filter((row) => row.wrongPeople)
            .map((row) => row.id),
          time === "13:00" ? [] : ["06"],
          what,
        );
      }
    }
  }
  const run = fridayDeps(fake, "12:40");
  await mm.unschedule(MC_EVENT, LIVE_REPLAY, run, ["06"]);
  await mm.prepare(MC_EVENT, LIVE_REPLAY, run);
  const again = await mm.schedule(MC_EVENT, LIVE_REPLAY, run, friday("12:40"));
  assert.equal(again.outcome, "done", allText(again));
  assert.equal(six.segmentId, right);
  assert.equal(six.sendTime, "2026-12-04T11:00:00+00:00");
});

test("W4 an email given new words and a later time minutes before it goes out: prepare, schedule, status and the table all say to unschedule it, and then it goes at the new time with the new words; a new time that is past already needs a later one first", async () => {
  const { fake, ids } = await fridayAllScheduled();
  fake.base.markSent(ids["05"]);
  const ownEmails = { "06": { subject: "New 06", html: "" } };
  // 06 is scheduled for 13:00; it is 12:50, and it now goes at 14:00.
  const moved = { ...FRIDAY_OWN, email06At: "2026-12-04T14:00", ownEmails };
  const now = friday("12:50");
  const run = deps(fake, { ...moved, now: () => now });
  const advice = "unschedule it, prepare again, then schedule";
  const about06 = (report) =>
    report.steps
      .map((step) => step.text)
      .filter((line) => line.startsWith("06 ") && /older words/.test(line))
      .map((line) => line.replace(/^.*older words or settings: /, ""));
  const prepared = await mm.prepare(MC_EVENT, LIVE_REPLAY, run);
  assert.deepEqual(about06(prepared), [`to change it, ${advice}`]);
  const refused = await mm.schedule(MC_EVENT, LIVE_REPLAY, run, now);
  assert.equal(refused.outcome, "refused");
  assert.deepEqual(about06(refused), [advice]);
  const status = await mm.status(MC_EVENT, LIVE_REPLAY, run);
  assert.deepEqual(about06(status), [advice]);
  const row = status.emails.find((email) => email.id === "06");
  assert.equal(mm.changeInTime("06", row.sendAt, row.plannedAt, now), true);

  // A new time that has passed can't be met: it needs a later one.
  const past = { ...moved, email06At: "2026-12-04T11:30" };
  const at1120 = deps(fake, { ...past, now: () => friday("11:26") });
  assert.deepEqual(about06(await mm.status(MC_EVENT, LIVE_REPLAY, at1120)), [
    `choose a later time for it in Details and publish, then ${advice}`,
  ]);

  const taken = await mm.unschedule(MC_EVENT, LIVE_REPLAY, run, ["06"]);
  assert.equal(taken.outcome, "done", allText(taken));
  await mm.prepare(MC_EVENT, LIVE_REPLAY, run);
  const again = await mm.schedule(MC_EVENT, LIVE_REPLAY, run, now);
  assert.equal(again.outcome, "done", allText(again));
  const [six] = fake.titled("06");
  assert.equal(six.sendTime, "2026-12-04T12:00:00+00:00");
  assert.equal(six.settings.subject_line, "New 06");
});

test("§3e Friday, the replay saved late (12:40, 12:50, 12:56, 14:50): 05 goes at its new time; a 06 or 07 not yet scheduled whose time is not after it is held with what to do, the rest still go; a rerun and status say the same; a later 06 time then goes", async () => {
  const cases = [
    // [now, 05's new time as shown and as sent, the emails that also go]
    ["12:40", fri("13:00", "16:30"), "2026-12-04T11:00:00+00:00", ["07"]],
    ["12:50", fri("13:15", "16:45"), "2026-12-04T11:15:00+00:00", ["07"]],
    ["12:56", fri("13:15", "16:45"), "2026-12-04T11:15:00+00:00", ["07"]],
    ["14:50", fri("15:15", "18:45"), "2026-12-04T13:15:00+00:00", []],
  ];
  const ownTime = { "06": fri("13:00", "16:30"), "07": fri("15:00", "18:30") };
  for (const [time, shown05, sent05, goes] of cases) {
    const { fake, ids } = await fridayAfterWebinar();
    const { report, writes } = await runOp(fake, () =>
      mm.schedule(MC_EVENT, LIVE_REPLAY, deps(fake, FRIDAY_OWN), friday(time)),
    );
    assert.equal(report.outcome, "done", `${time}: ${allText(report)}`);
    assert.deepEqual(
      writes.map((write) => [write.path, write.body.schedule_time]),
      [
        [`/campaigns/${ids["05"]}/actions/schedule`, sent05],
        ...goes.map((id) => [
          `/campaigns/${ids[id]}/actions/schedule`,
          "2026-12-04T13:00:00+00:00",
        ]),
      ],
      time,
    );
    const held = ["06", "07"].filter((id) => !goes.includes(id));
    assert.deepEqual(levels(report, "problem"), [], time);
    assert.deepEqual(
      levels(report, "warn"),
      held.map((id) => heldAfter05(id, ownTime[id], shown05)),
      time,
    );
    assert.deepEqual(
      held.map((id) => fake.titled(id)[0].status),
      held.map(() => "save"),
      `${time}: held means left a draft`,
    );
  }
  // 12:40, then again at 12:45: nothing changes, with the same words.
  const { fake, ids } = await fridayAfterWebinar();
  const first = await mm.schedule(
    MC_EVENT,
    LIVE_REPLAY,
    deps(fake, FRIDAY_OWN),
    friday("12:40"),
  );
  assert.equal(first.outcome, "done", allText(first));
  const line06 = heldAfter05("06", ownTime["06"], fri("13:00", "16:30"));
  const again = await runOp(fake, () =>
    mm.schedule(MC_EVENT, LIVE_REPLAY, deps(fake, FRIDAY_OWN), friday("12:45")),
  );
  assert.equal(again.report.outcome, "done", allText(again.report));
  assert.equal(again.writes.length, 0);
  assert.deepEqual(levels(again.report, "warn"), [line06]);
  const status = await runOp(fake, () =>
    mm.status(MC_EVENT, LIVE_REPLAY, fridayDeps(fake, "12:45")),
  );
  assert.equal(status.report.outcome, "done", allText(status.report));
  assert.deepEqual(levels(status.report, "problem"), []);
  assert.deepEqual(levels(status.report, "warn"), [line06]);
  // As the words say: 14:00 for 06 in Details, publish, schedule again.
  const later = await runOp(fake, () =>
    mm.schedule(
      MC_EVENT,
      LIVE_REPLAY,
      deps(fake, { ...FRIDAY_OWN, email06At: "2026-12-04T14:00" }),
      friday("12:50"),
    ),
  );
  assert.equal(later.report.outcome, "done", allText(later.report));
  assert.deepEqual(
    later.writes.map((write) => [write.path, write.body.schedule_time]),
    [[`/campaigns/${ids["06"]}/actions/schedule`, "2026-12-04T12:00:00+00:00"]],
  );
  assert.deepEqual(levels(later.report, "warn"), []);
});

test("§3e Friday, 05 unscheduled at 10:15 and scheduled again at 12:50: 06 is still scheduled before 05's new time, so the run is refused, saying to unschedule 06 and choose a later time; doing that lets 05 and 06 go in order", async () => {
  const { fake, ids } = await fridayAllScheduled();
  const un05 = await mm.unschedule(
    MC_EVENT,
    LIVE_REPLAY,
    fridayDeps(fake, "10:15"),
    ["05"],
  );
  assert.equal(un05.outcome, "done", allText(un05));
  const refused = await refusedSchedule(
    fake,
    LIVE_REPLAY,
    friday("12:50"),
    /unschedule it, choose a later time for 06 in Details, publish, then schedule again/,
    "06 scheduled before 05's new time",
    FRIDAY_OWN,
  );
  assert.deepEqual(levels(refused, "problem"), [
    `06 Your questions answered: it follows up on 05's replay and offer, so 05 must go out before it, but 05's time is ${fri("13:15", "16:45")}: unschedule it, choose a later time for 06 in Details, publish, then schedule again`,
    `06 Your questions answered: 06 Your questions answered (${fri("13:00", "16:30")}) would not go after 05 Replay and offer (${fri("13:15", "16:45")}): keep the order 02, 03, 04, 05, 06, 07`,
  ]);
  assert.doesNotMatch(allText(refused), /schedule 05 first/);
  assert.equal(fake.titled("05")[0].status, "save", "05 is not scheduled");
  // As the words say: unschedule 06, choose 14:00 for it, schedule again.
  const un06 = await runOp(fake, () =>
    mm.unschedule(MC_EVENT, LIVE_REPLAY, fridayDeps(fake, "12:52"), ["06"]),
  );
  assert.equal(un06.writes.length, 1);
  const again = await runOp(fake, () =>
    mm.schedule(
      MC_EVENT,
      LIVE_REPLAY,
      deps(fake, { ...FRIDAY_OWN, email06At: "2026-12-04T14:00" }),
      friday("12:55"),
    ),
  );
  assert.equal(again.report.outcome, "done", allText(again.report));
  assert.deepEqual(
    again.writes.map((write) => [write.path, write.body.schedule_time]),
    [
      [`/campaigns/${ids["05"]}/actions/schedule`, "2026-12-04T11:15:00+00:00"],
      [`/campaigns/${ids["06"]}/actions/schedule`, "2026-12-04T12:00:00+00:00"],
    ],
  );
  assert.deepEqual(levels(again.report, "warn"), []);
  assert.equal(fake.titled("07")[0].sendTime, "2026-12-04T13:00:00+00:00");
});

test("§3e Friday, the replay saved late (12:50: 05 at 13:15, 06 held, 07 at 15:00), then 06 at 15:30 and 07 at 16:00 in Details: the refusal says 07 is already scheduled in Mailchimp for 15:00 and how to move it; doing that lets 06 and 07 go at their new times", async () => {
  const { fake, ids } = await fridayAfterWebinar();
  const late = await mm.schedule(
    MC_EVENT,
    LIVE_REPLAY,
    deps(fake, FRIDAY_OWN),
    friday("12:50"),
  );
  assert.equal(late.outcome, "done", allText(late));
  assert.deepEqual(
    ["05", "06", "07"].map((id) => fake.titled(id)[0].status),
    ["schedule", "save", "schedule"],
  );
  assert.equal(fake.titled("07")[0].sendTime, "2026-12-04T13:00:00+00:00");
  // As the held line says: 06 at 15:30 (and 07 after it, at 16:00) in
  // Details, publish, then schedule again at 13:00.
  const moved = {
    ...FRIDAY_OWN,
    email06At: "2026-12-04T15:30",
    email07At: "2026-12-04T16:00",
  };
  const refused = await refusedSchedule(
    fake,
    LIVE_REPLAY,
    friday("13:00"),
    /would not go after 06 Your questions answered/,
    "07 already scheduled for 15:00",
    moved,
  );
  assert.deepEqual(levels(refused, "problem"), [
    `07 Last day: 07 Last day (${fri("15:00", "18:30")}) would not go after 06 Your questions answered (${fri("15:30", "19:00")}): keep the order 02, 03, 04, 05, 06, 07: it is already scheduled in Mailchimp for ${fri("15:00", "18:30")}; unschedule it in section 5, then schedule again`,
  ]);
  assert.deepEqual(levels(refused, "warn"), [
    `07 Last day: already scheduled for ${fri("15:00", "18:30")}, not the planned ${fri("16:00", "19:30")}: left as it is; to move it, unschedule it, then schedule again`,
  ]);
  assert.deepEqual(levels(refused, "info"), [
    "nothing was scheduled: fix the problems above, then schedule again",
  ]);
  // As the words say: unschedule 07, then schedule again.
  const un07 = await runOp(fake, () =>
    mm.unschedule(MC_EVENT, LIVE_REPLAY, fridayDeps(fake, "13:02"), ["07"]),
  );
  assert.equal(un07.writes.length, 1);
  const again = await runOp(fake, () =>
    mm.schedule(MC_EVENT, LIVE_REPLAY, deps(fake, moved), friday("13:03")),
  );
  assert.equal(again.report.outcome, "done", allText(again.report));
  assert.deepEqual(
    again.writes.map((write) => [write.path, write.body.schedule_time]),
    [
      [`/campaigns/${ids["06"]}/actions/schedule`, "2026-12-04T13:30:00+00:00"],
      [`/campaigns/${ids["07"]}/actions/schedule`, "2026-12-04T14:00:00+00:00"],
    ],
  );
  assert.deepEqual(levels(again.report, "problem"), []);
  assert.deepEqual(levels(again.report, "warn"), []);
  // The earlier email held elsewhere is named: 06 moved by hand in
  // Mailchimp to 15:30, while 07 still goes at 15:00.
  const other = await fridayAllScheduled();
  await mm.unschedule(MC_EVENT, LIVE_REPLAY, fridayDeps(other.fake, "10:15"), [
    "06",
    "07",
  ]);
  other.fake.base.schedule(other.ids["06"], friday("15:30"));
  const named = await refusedSchedule(
    other.fake,
    LIVE_REPLAY,
    friday("10:30"),
    /would not go after 06 Your questions answered/,
    "06 already scheduled for 15:30",
    FRIDAY_OWN,
  );
  assert.deepEqual(levels(named, "problem"), [
    `07 Last day: 07 Last day (${fri("15:00", "18:30")}) would not go after 06 Your questions answered (${fri("15:30", "19:00")}): keep the order 02, 03, 04, 05, 06, 07: 06 is already scheduled in Mailchimp for ${fri("15:30", "19:00")}; unschedule it in section 5, then schedule again`,
  ]);
  assert.deepEqual(levels(named, "warn"), [
    `06 Your questions answered: already scheduled for ${fri("15:30", "19:00")}, not the planned ${fri("13:00", "16:30")}: left as it is; to move it, unschedule it, then schedule again`,
  ]);
});

test("§3e Friday, 05 unscheduled alone at 10:15 and 06 gone out at 13:00 without it: 06 no longer holds 05 back (a warning; 05 goes at the next quarter hour, and status agrees); 07 merely scheduled before 05's new time still refuses the run; once 07 has gone too, 05 still goes", async () => {
  const goneBefore05 = (id, time, time05) =>
    `05 Replay and offer: ${id} ${id === "06" ? "Your questions answered" : "Last day"} already went out at ${time}, before 05 Replay and offer; 05 still goes at ${time05}`;
  // 05 still to be scheduled in this run: the warning claims no time for it
  // (verification, 2 Dec: a refused run left 05 a draft).
  const goneNoHold = (id, time) =>
    `05 Replay and offer: ${id} ${id === "06" ? "Your questions answered" : "Last day"} already went out at ${time}, before 05 Replay and offer; that does not hold 05 back`;
  const followsUp = (id, time05) =>
    `${id} ${id === "06" ? "Your questions answered" : "Last day"}: it follows up on 05's replay and offer, so 05 must go out before it, but 05's time is ${time05} (it has gone out, so nothing can change it now)`;
  /** The Friday plan scheduled at 09:30; 05 unscheduled at 10:15; 06 sent at 13:00. */
  const sent06 = async () => {
    const { fake, ids } = await fridayAllScheduled();
    const un05 = await mm.unschedule(
      MC_EVENT,
      LIVE_REPLAY,
      fridayDeps(fake, "10:15"),
      ["05"],
    );
    assert.equal(un05.outcome, "done", allText(un05));
    fake.base.markSent(ids["06"]);
    return { fake, ids };
  };
  const { fake, ids } = await sent06();
  // Before 05 is scheduled again, status's advice for the gone 06 is only
  // what can still be done: schedule 05 (never "or unschedule it").
  const before05 = await runOp(fake, () =>
    mm.status(MC_EVENT, LIVE_REPLAY, fridayDeps(fake, "13:05")),
  );
  assert.ok(
    levels(before05.report, "warn").includes(
      "06 Your questions answered: it follows up on 05's replay and offer, so 05 must go out before it: schedule 05 now (it needs the replay link) (it has gone out, so nothing can change it now)",
    ),
    allText(before05.report),
  );
  assert.ok(
    !allText(before05.report).includes("or unschedule it (it has gone out"),
    "no impossible advice",
  );
  const t1345 = fri("13:45", "17:15");
  const { report, writes } = await runOp(fake, () =>
    mm.schedule(MC_EVENT, LIVE_REPLAY, deps(fake, FRIDAY_OWN), friday("13:20")),
  );
  assert.equal(report.outcome, "done", allText(report));
  assert.deepEqual(
    writes.map((write) => [write.path, write.body.schedule_time]),
    [[`/campaigns/${ids["05"]}/actions/schedule`, "2026-12-04T11:45:00+00:00"]],
  );
  assert.deepEqual(levels(report, "problem"), []);
  assert.deepEqual(levels(report, "warn"), [
    followsUp("06", t1345),
    goneNoHold("06", fri("13:00", "16:30")),
  ]);
  const status = await runOp(fake, () =>
    mm.status(MC_EVENT, LIVE_REPLAY, fridayDeps(fake, "13:25")),
  );
  assert.equal(status.report.outcome, "done", allText(status.report));
  assert.deepEqual(levels(status.report, "problem"), []);
  assert.deepEqual(levels(status.report, "warn"), [
    followsUp("06", t1345),
    goneBefore05("06", fri("13:00", "16:30"), t1345),
  ]);
  // At 14:50 05 would go at 15:15, after 07 (15:00), which is merely
  // scheduled and can still be unscheduled: refused, nothing written.
  const later = await sent06();
  const t1515 = fri("15:15", "18:45");
  const refused = await refusedSchedule(
    later.fake,
    LIVE_REPLAY,
    friday("14:50"),
    /07 Last day: 07 Last day .* would not go after 05 Replay and offer/,
    "07 scheduled before 05's new time",
    FRIDAY_OWN,
  );
  assert.deepEqual(levels(refused, "problem"), [
    `07 Last day: it follows up on 05's replay and offer, so 05 must go out before it, but 05's time is ${t1515}: unschedule it, choose a later time for 07 in Details, publish, then schedule again`,
    `07 Last day: 07 Last day (${fri("15:00", "18:30")}) would not go after 05 Replay and offer (${t1515}): keep the order 02, 03, 04, 05, 06, 07`,
  ]);
  assert.deepEqual(levels(refused, "warn"), [
    followsUp("06", t1515),
    goneNoHold("06", fri("13:00", "16:30")),
  ]);
  // 07 went out at 15:00 too: at 15:20 neither holds 05 back.
  later.fake.base.markSent(later.ids["07"]);
  const t1545 = fri("15:45", "19:15");
  const last = await runOp(later.fake, () =>
    mm.schedule(
      MC_EVENT,
      LIVE_REPLAY,
      deps(later.fake, FRIDAY_OWN),
      friday("15:20"),
    ),
  );
  assert.equal(last.report.outcome, "done", allText(last.report));
  assert.deepEqual(
    last.writes.map((write) => [write.path, write.body.schedule_time]),
    [
      [
        `/campaigns/${later.ids["05"]}/actions/schedule`,
        "2026-12-04T13:45:00+00:00",
      ],
    ],
  );
  assert.deepEqual(levels(last.report, "problem"), []);
  assert.deepEqual(levels(last.report, "warn"), [
    followsUp("06", t1545),
    followsUp("07", t1545),
    goneNoHold("06", fri("13:00", "16:30")),
    goneNoHold("07", fri("15:00", "18:30")),
  ]);
});

test("§3e schedule names a later time in Details when 06's or 07's own time has passed while the offer is open, and not once it has ended", async () => {
  const { fake, ids } = await fridayAllScheduled();
  await mm.unschedule(MC_EVENT, LIVE_REPLAY, fridayDeps(fake, "10:15"), [
    "06",
    "07",
  ]);
  fake.base.markSent(ids["05"]);
  const passed = await runOp(fake, () =>
    mm.schedule(MC_EVENT, LIVE_REPLAY, deps(fake, FRIDAY_OWN), friday("15:30")),
  );
  assert.equal(passed.report.outcome, "done", allText(passed.report));
  assert.equal(passed.writes.length, 0);
  assert.deepEqual(levels(passed.report, "warn"), [
    `06 Your questions answered: not scheduled: its time (${fri("13:00", "16:30")}) has passed or is less than 5 minutes away, so it will not go out; to send it, choose a later time for email 06 (before the offer ends) in Details, publish, then schedule again`,
    `07 Last day: not scheduled: its time (${fri("15:00", "18:30")}) has passed or is less than 5 minutes away, so it will not go out; to send it, choose a later time for email 07 (before the offer ends) in Details, publish, then schedule again`,
  ]);
  const later = await runOp(fake, () =>
    mm.schedule(
      MC_EVENT,
      LIVE_REPLAY,
      deps(fake, {
        ...FRIDAY_OWN,
        email06At: "2026-12-04T16:00",
        email07At: "2026-12-04T17:00",
      }),
      friday("15:30"),
    ),
  );
  assert.equal(later.report.outcome, "done", allText(later.report));
  assert.deepEqual(
    later.writes.map((write) => write.body.schedule_time),
    ["2026-12-04T14:00:00+00:00", "2026-12-04T15:00:00+00:00"],
  );
  // The offer ended on Wednesday 9 December at 23:59: no time can work.
  const closed = await fridayAllScheduled();
  await mm.unschedule(MC_EVENT, LIVE_REPLAY, fridayDeps(closed.fake, "10:15"), [
    "06",
    "07",
  ]);
  closed.fake.base.markSent(closed.ids["05"]);
  const thursday = await runOp(closed.fake, () =>
    mm.schedule(
      MC_EVENT,
      LIVE_REPLAY,
      deps(closed.fake, FRIDAY_OWN),
      at("2026-12-10T08:00:00Z"), // Thu 10 Dec, 10:00 SAST
    ),
  );
  assert.equal(thursday.report.outcome, "done", allText(thursday.report));
  assert.equal(thursday.writes.length, 0);
  assert.equal(levels(thursday.report, "warn").length, 2);
  assert.doesNotMatch(allText(thursday.report), /choose a later time/);
});

test("§3e 02–04 sent, 05–07 drafts at their planned times, the replay saved once the offer has ended or is about to (Thu 10 Dec 10:00, Wed 23:40, Wed 23:30): 05 still goes, and 06 and 07 say they will not go out, never to choose a later time; status says the same; at Wed 23:15 a later time still fits", async () => {
  // The offer ends Wednesday 9 December at 23:59 SAST.
  const ends =
    "Wednesday 9 December 2026 23:59 SAST (Thursday 10 December 2026 03:29 IST)";
  // How 06's and 07's lines open (at their planned times).
  const opening = {
    "06": "06 Your questions answered: not scheduled: its time (Tuesday 8 December 2026 09:00 SAST (12:30 IST))",
    "07": "07 Last day: not scheduled: its time (Wednesday 9 December 2026 09:00 SAST (12:30 IST))",
  };
  // 05 itself still goes, with a warning about its words (W4).
  const ended = `05 Replay and offer: it goes out after the offer ended (${ends}), so its words about the offer are out of date: to leave them out, unschedule it, clear the offer end in Details (and take the offer out of your own HTML), publish, prepare again, then schedule`;
  const cases = [
    // [now, 05's new time as sent and as shown, what 06 and 07 say after it]
    [
      "2026-12-10T08:00:00Z", // Thu 10 Dec, 10:00 SAST
      "2026-12-10T08:15:00+00:00",
      "Thursday 10 December 2026 10:15 SAST (13:45 IST)",
      `, and the offer has ended (${ends}), so it will not go out`,
    ],
    [
      "2026-12-09T21:40:00Z", // Wed 9 Dec, 23:40 SAST
      "2026-12-09T22:00:00+00:00",
      "Thursday 10 December 2026 00:00 SAST (03:30 IST)",
      `, and no later time fits before the offer ends (${ends}), so it will not go out`,
    ],
    [
      "2026-12-09T21:30:00Z", // Wed 9 Dec, 23:30 SAST
      "2026-12-09T21:45:00+00:00",
      "Wednesday 9 December 2026 23:45 SAST (Thursday 10 December 2026 03:15 IST)",
      `, and no later time fits before the offer ends (${ends}), so it will not go out`,
    ],
    [
      "2026-12-09T21:15:00Z", // Wed 9 Dec, 23:15 SAST: 23:45 still fits
      "2026-12-09T21:30:00+00:00",
      "Wednesday 9 December 2026 23:30 SAST (Thursday 10 December 2026 03:00 IST)",
      null,
    ],
  ];
  for (const [iso, sent05, shown05, ending] of cases) {
    const fake = await preparedFake();
    const ids = campaignIds(fake);
    const wednesday = await mm.schedule(MC_EVENT, LIVE, deps(fake), NOW);
    assert.equal(wednesday.outcome, "done", allText(wednesday));
    for (const id of ["02", "03", "04"]) fake.base.markSent(ids[id]);
    const now = at(iso);
    const { report, writes } = await runOp(fake, () =>
      mm.schedule(MC_EVENT, LIVE_REPLAY, deps(fake), now),
    );
    assert.equal(report.outcome, "done", `${iso}: ${allText(report)}`);
    assert.deepEqual(
      writes.map((write) => [write.path, write.body.schedule_time]),
      [[`/campaigns/${ids["05"]}/actions/schedule`, sent05]],
      iso,
    );
    const lines = ["06", "07"].map(
      (id) =>
        `${opening[id]} is not after 05's new time (${shown05})${
          ending ??
          `: choose a later time for ${id} in Details, publish, then schedule again`
        }`,
    );
    if (Date.parse(sent05) >= Date.parse("2026-12-09T21:59:00Z")) {
      lines.unshift(ended);
    }
    assert.deepEqual(levels(report, "problem"), [], iso);
    assert.deepEqual(levels(report, "warn"), lines, iso);
    if (ending) assert.doesNotMatch(allText(report), /choose a later time/);
    assert.deepEqual(
      ["06", "07"].map((id) => fake.titled(id)[0].status),
      ["save", "save"],
      iso,
    );
    const status = await runOp(fake, () =>
      mm.status(MC_EVENT, LIVE_REPLAY, deps(fake, { now: () => now })),
    );
    assert.equal(status.report.outcome, "done", allText(status.report));
    assert.deepEqual(levels(status.report, "problem"), [], iso);
    assert.deepEqual(levels(status.report, "warn"), lines, iso);
  }
});

test("§3e the hold line checks the clock (verification, 2 Dec 2026): a 06 held by a late 05 says 'choose a later time' only while a quarter hour still fits before the offer ends — not at Wed 23:50, nor once the offer has ended", async () => {
  // Friday: the replay saved late, Schedule at 12:50 → 05 at 13:15, 06
  // (13:00) held, 07 at 15:00; then 05 and 07 go out.
  const { fake, ids } = await fridayAfterWebinar();
  const late = await mm.schedule(
    MC_EVENT,
    LIVE_REPLAY,
    deps(fake, FRIDAY_OWN),
    friday("12:50"),
  );
  assert.equal(late.outcome, "done", allText(late));
  fake.base.markSent(ids["05"]);
  fake.base.markSent(ids["07"]);
  const ends =
    "Wednesday 9 December 2026 23:59 SAST (Thursday 10 December 2026 03:29 IST)";
  const opening = `06 Your questions answered: not scheduled: its time (${fri("13:00", "16:30")}) is not after 05's new time (${fri("13:15", "16:45")})`;
  const says = (report, text) =>
    report.steps.some((step) => step.text === text);
  for (const [iso, ending] of [
    // Fri 16:00: 16:15 still fits.
    [
      "2026-12-04T14:00:00Z",
      ": choose a later time for 06 in Details, publish, then schedule again",
    ],
    // Wed 23:50: the earliest new time is 00:00, after the 23:59 end.
    [
      "2026-12-09T21:50:00Z",
      `, and no later time fits before the offer ends (${ends}), so it will not go out`,
    ],
    // Thu 10 Dec 10:00: the offer has ended.
    [
      "2026-12-10T08:00:00Z",
      `, and the offer has ended (${ends}), so it will not go out`,
    ],
  ]) {
    const now = at(iso);
    const run = await mm.schedule(
      MC_EVENT,
      LIVE_REPLAY,
      deps(fake, FRIDAY_OWN),
      now,
    );
    assert.ok(says(run, opening + ending), `${iso}\n${allText(run)}`);
    const status = await mm.status(
      MC_EVENT,
      LIVE_REPLAY,
      deps(fake, { ...FRIDAY_OWN, now: () => now }),
    );
    assert.ok(
      says(status, opening + ending),
      `${iso} status\n${allText(status)}`,
    );
  }
});

test("§3e schedule at the minute a campaign is due, while Mailchimp still shows it scheduled: going out now (an info line), not a refusal; from 15 minutes on it is a problem again; status agrees", async () => {
  const fake = await preparedFake();
  const ids = campaignIds(fake);
  const thursday = await mm.schedule(
    MC_EVENT,
    LIVE,
    deps(fake, FRIDAY_OWN),
    at("2026-12-03T10:00:00Z"),
  );
  assert.equal(thursday.outcome, "done", allText(thursday));
  fake.base.markSent(ids["02"]);
  // 03 is due at 07:00; Mailchimp still reports it as scheduled.
  for (const time of ["07:00", "07:00:30", "07:14:59"]) {
    const { report, writes } = await runOp(fake, () =>
      mm.schedule(MC_EVENT, LIVE, deps(fake, FRIDAY_OWN), friday(time)),
    );
    assert.equal(report.outcome, "done", `${time}: ${allText(report)}`);
    assert.equal(writes.length, 0, time);
    assert.deepEqual(levels(report, "problem"), [], time);
    assert.deepEqual(levels(report, "warn"), [], time);
    assert.ok(
      levels(report, "info").includes(
        `03 Starting in one hour: going out now (scheduled for ${fri("07:00", "10:30")})`,
      ),
      `${time}: ${allText(report)}`,
    );
    const status = await runOp(fake, () =>
      mm.status(MC_EVENT, LIVE, fridayDeps(fake, time)),
    );
    assert.deepEqual(levels(status.report, "problem"), [], time);
  }
  const passed = `03 Starting in one hour: it is scheduled for ${fri("07:00", "10:30")}, which has passed`;
  const refused = await refusedSchedule(
    fake,
    LIVE,
    friday("07:15"),
    /03 Starting in one hour: it is scheduled for .*, which has passed/,
    "15 minutes on",
    FRIDAY_OWN,
  );
  assert.deepEqual(levels(refused, "problem"), [passed]);
  const status = await runOp(fake, () =>
    mm.status(MC_EVENT, LIVE, fridayDeps(fake, "07:15")),
  );
  assert.deepEqual(levels(status.report, "problem"), [passed]);
});

// ── Failures, deadlines and secrets ────────────────────────────────────────

test("§3e a Mailchimp that never answers: the run fails within its deadline", async () => {
  const hung = managerFake({ hang: true });
  const started = Date.now();
  const { report } = await runOp(hung, () =>
    mm.prepare(MC_EVENT, LIVE, deps(hung, { timeoutMs: 50 })),
  );
  assert.equal(report.outcome, "failed");
  assert.match(
    allText(report),
    /Mailchimp: GET \/lists\/\{audience\}: no answer in time/,
  );
  assert.ok(Date.now() - started < 5000, "the deadline holds");
});

test("§3e a Mailchimp error never reaches the report beyond its title and field names; a wrong key fails without echoing it", async () => {
  const hostile = {
    requests: [],
    fetch: async (input, init = {}) => {
      hostile.requests.push({ method: String(init.method ?? "GET") });
      return new Response(
        JSON.stringify({
          title: "Internal Server Error",
          status: 500,
          detail: `${MC.apiKey} ${MC.audienceId} someone@example.com`,
          errors: [{ field: "settings.reply_to", message: MC.apiKey }],
        }),
        { status: 500, headers: { "content-type": "application/json" } },
      );
    },
  };
  const { report } = await runOp(hostile, () =>
    mm.prepare(MC_EVENT, LIVE, { fetch: hostile.fetch, now: () => NOW }),
  );
  assert.equal(report.outcome, "failed");
  assert.deepEqual(levels(report, "problem"), [
    "Mailchimp: GET /lists/{audience}: Mailchimp answered HTTP 500 (Internal Server Error); fields: settings.reply_to",
  ]);
  assert.ok(!JSON.stringify(report).includes("someone@example.com"));
  const fake = managerFake();
  // Well formed but wrong. Built at run time so the secret scan never sees
  // a key-shaped literal in the source.
  const wrongKey = {
    ...LIVE,
    MAILCHIMP_API_KEY:
      "wrongkey" + "0123456789abcdef".repeat(2).slice(0, 24) + "-us9",
  };
  const { report: refused } = await runOp(fake, () =>
    mm.status(MC_EVENT, wrongKey, deps(fake)),
  );
  assert.equal(refused.outcome, "failed");
  assert.match(
    allText(refused),
    /Mailchimp answered HTTP 401 \(API Key Invalid\)/,
  );
  assert.ok(
    !JSON.stringify(refused).includes("wrongkey0123456789abcdef01234567"),
  );
  const unreachable = {
    requests: [],
    fetch: async () => {
      unreachable.requests.push({ method: "GET" });
      throw Object.assign(new TypeError("fetch failed"), {
        cause: { code: "ECONNREFUSED", address: MC.apiKey },
      });
    },
  };
  const { report: offline } = await runOp(unreachable, () =>
    mm.status(MC_EVENT, LIVE, { fetch: unreachable.fetch, now: () => NOW }),
  );
  assert.equal(offline.outcome, "failed");
  assert.match(
    allText(offline),
    /Mailchimp: GET \/: could not reach Mailchimp \(ECONNREFUSED\)/,
  );
});

test("§3e a run that fails part-way says how many changes were already sent, and a rerun finishes the job without repeating them", async () => {
  let broken = true;
  const fake = managerFake({
    failWhen: (method, path) =>
      broken && method === "POST" && path === "/campaigns",
  });
  const first = await runOp(fake, () => mm.prepare(MC_EVENT, LIVE, deps(fake)));
  assert.equal(first.report.outcome, "failed", allText(first.report));
  assert.equal(first.writes.length, 5, "2 tags, 2 segments, 1 refused draft");
  assert.deepEqual(levels(first.report, "problem"), [
    "Mailchimp: POST /campaigns: Mailchimp answered HTTP 500 (Internal Server Error)",
  ]);
  assert.deepEqual(levels(first.report, "warn"), [
    "5 change(s) had already been sent to Mailchimp when this stopped: check the status before trying again",
  ]);
  broken = false;
  const second = await runOp(fake, () =>
    mm.prepare(MC_EVENT, LIVE, deps(fake)),
  );
  assert.equal(second.report.outcome, "done", allText(second.report));
  assert.equal(second.writes.length, 12, "6 x (create + content) only");
  for (const name of [SEAT, NO_OFFER_TAG, NAMES.registered, NAMES.nonBuyers]) {
    assert.equal(fake.named(name).length, 1, name);
  }
  assert.deepEqual(
    IDS.map((id) => fake.titled(id).length),
    [1, 1, 1, 1, 1, 1],
  );
});

test("§3e an offer code reaches the emails but never a report", async () => {
  const withCode = { ...LIVE, BF_WEBINAR_OFFER_CODE: OFFER_CODE };
  const fake = managerFake();
  const prepared = await runOp(fake, () =>
    mm.prepare(MC_EVENT, withCode, deps(fake)),
  );
  assert.equal(prepared.report.outcome, "done", allText(prepared.report));
  for (const id of ["05", "06", "07"]) {
    assert.ok(fake.titled(id)[0].html.includes(OFFER_CODE), `${id}: the code`);
  }
  const status = await runOp(fake, () =>
    mm.status(MC_EVENT, withCode, deps(fake)),
  );
  assert.equal(status.report.outcome, "done", allText(status.report));
});

// ── W4: emails the owner wrote ─────────────────────────────────────────────

const own = L("lib/webinar-campaign/own-emails.ts");
const SITE = "https://www.bouncing-forward.com";
const { OWN_EMAIL_TEXT } = own;
/** The line of the first place an email holds `text`. */
const lineIn = (html, text) => {
  const index = html.indexOf(text);
  assert.ok(index >= 0, `the email holds ${text}`);
  return html.slice(0, index).split("\n").length;
};
/**
 * "Fix this in the HTML (line 30): {problem}." for the email the function is
 * called with; `marks` are texts on the lines it should name, if any.
 */
const ruleText =
  (problem, ...marks) =>
  (html) => {
    const lines = marks.map((mark) => lineIn(html, mark));
    const where = [
      "",
      ` (line ${lines[0]})`,
      ` (lines ${lines.join(" and ")})`,
    ][lines.length];
    const picture = /^(an image|a style image)/.test(problem);
    return OWN_EMAIL_TEXT[picture ? "picture" : "rule"]
      .replace("{where}", () => where)
      .replace("{problem}", () => problem);
  };
/** The message about a condition of this kind that isn't complete. */
const conditionText = (kind) =>
  OWN_EMAIL_TEXT.condition.replaceAll("{kind}", kind);
const UNSEEN =
  "a tag or an address with a special space or a hidden character in it: type it again";
const TAG_LINK =
  "a link whose address is a Mailchimp tag that could lead anywhere: only *|UNSUB|*, *|UPDATE_PROFILE|*, *|ARCHIVE|*, *|FORWARD|* and *|ABOUT_LIST|* can stand there";
/** The messages a case expects, for its email. */
const expectedFor = (html, expected) =>
  expected.map((text) => (typeof text === "function" ? text(html) : text));

test("W4 renderEmails: an email the owner wrote takes the standard one's place exactly as written, with its subject and preview line; the rest, the audiences and the times stay as they were", () => {
  const standard = renderedFor(MC_EVENT, LIVE);
  const mine = {
    "01": { subject: "", html: ownEmailHtml("01") },
    "04": { subject: "We’re live, Maher & all", html: ownEmailHtml("04") },
    "07": { subject: "Closes tonight", html: "" },
  };
  const result = render.renderEmails(MC_EVENT, LIVE, NOW, mine);
  assert.equal(result.ok, true, JSON.stringify(result.problems ?? null));
  const byId = Object.fromEntries(result.emails.map((e) => [e.id, e]));
  assert.deepEqual(Object.keys(byId), EMAIL_IDS);
  // Its own HTML, byte for byte; its own subject, or the standard one.
  assert.equal(byId["01"].html, mine["01"].html);
  assert.equal(byId["01"].subject, standard["01"].subject);
  assert.equal(byId["01"].preview, "Preview of email 01.");
  assert.equal(byId["04"].html, mine["04"].html);
  assert.equal(byId["04"].subject, "We’re live, Maher & all");
  assert.equal(byId["04"].preview, "Preview of email 04.");
  // A subject alone: the standard email under that subject.
  assert.equal(byId["07"].html, standard["07"].html);
  assert.equal(byId["07"].subject, "Closes tonight");
  assert.equal(byId["07"].preview, standard["07"].preview);
  for (const id of ["02", "03", "05", "06"]) {
    assert.deepEqual(byId[id], standard[id], `${id}: the standard email`);
  }
  for (const id of EMAIL_IDS) {
    for (const key of ["name", "kind", "segment", "sendAt", "heldForReplay"]) {
      assert.deepEqual(byId[id][key], standard[id][key], `${id} ${key}`);
    }
  }
  // None, or an empty set: all seven are the standard ones.
  for (const none of [undefined, {}]) {
    assert.deepEqual(
      render.renderEmails(MC_EVENT, LIVE, NOW, none),
      render.renderEmails(MC_EVENT, LIVE, NOW),
    );
  }
  // 06 and 07 need an offer, whoever wrote them.
  const noOffer = render.renderEmails(MC_EVENT, LIVE_NO_OFFER, NOW, {
    "06": { subject: "Mine", html: ownEmailHtml("06") },
  });
  assert.equal(noOffer.ok, true);
  assert.deepEqual(
    noOffer.emails.map((email) => email.id),
    ["01", "02", "03", "04", "05"],
  );
});

test("W4 the preview line of an own email: the hidden line without its invisible filler, or the first words when it has none, at most 150 characters", () => {
  const previewOf = (html) => {
    const result = render.renderEmails(MC_EVENT, LIVE, NOW, {
      "04": { subject: "", html },
    });
    assert.equal(result.ok, true, JSON.stringify(result.problems ?? null));
    return result.emails.find((email) => email.id === "04").preview;
  };
  const hidden = /<div style="display:none;"[^>]*>[\s\S]*?<\/div>/;
  const html = ownEmailHtml("04");
  assert.match(html, hidden);
  assert.equal(previewOf(html), "Preview of email 04.");
  assert.equal(
    previewOf(html.replace(hidden, "")).slice(0, 19),
    "Heading of email 04",
  );
  const long = previewOf(
    html.replace(
      hidden,
      `<div style="display:none;">${"word ".repeat(60)}</div>`,
    ),
  );
  assert.ok(long.length <= 151 && long.endsWith("word…"), long);
});

test("W4 ownEmailProblems: a whole email with its main link and the unsubscribe link passes, for each of the seven; so does anything the owner may vary", () => {
  const problems = (id, options) =>
    render.ownEmailProblems(
      id,
      typeof options === "string" ? options : ownEmailHtml(id, options),
      MC_EVENT,
    );
  for (const id of EMAIL_IDS) assert.deepEqual(problems(id), [], id);
  for (const [id, options] of [
    // A query on the replay and offer links (to count clicks) is fine.
    ["05", { main: `${SITE}/conversation/replay?utm_source=email` }],
    ["06", { main: `${SITE}/premium/?utm_campaign=q%26a` }],
    // The calendar file, the recorded webinars, an image of the site's own.
    ["01", { extra: `<a href="${SITE}/conversation/calendar.ics">Add</a>` }],
    ["04", { extra: `<a href="${SITE}/webinar">Earlier webinars</a>` }],
    ["04", { extra: `<img src="${SITE}/x.png" alt="">` }],
    // Words that only look like something else.
    ["04", { words: "[Replay] spending time, 5 * 3 = 15 and a {brace}" }],
    // A background picture in a style attribute, its quotes written as
    // entities, as editors write it.
    ...["&quot;", "&#39;", ""].map((quote) => [
      "04",
      {
        extra: `<td style="background:url(${quote}https://mcusercontent.com/a/b.png${quote})">x</td>`,
      },
    ]),
    // Whole conditions, one inside another too.
    [
      "04",
      {
        words:
          "*|IF:FNAME=a*b|*a*|ELSEIF:LNAME|*b*|ELSE:|**|IFNOT:X|*c*|END:IF|**|END:IF|*",
      },
    ],
    ["04", { words: "*|IF:AGE >= 18|*a*|END:IF|*" }],
    [
      "04",
      {
        words:
          "*|INTERESTED:Topics:Work|*For work*|ELSE:|*For all*|END:INTERESTED|*",
      },
    ],
    // The rule many templates carry for Outlook's buttons: it loads nothing.
    [
      "04",
      {
        head: `<!--[if gte mso 9]><style type="text/css">v\\:* { behavior: url(#default#VML); display: inline-block; }</style><![endif]-->`,
      },
    ],
    // The names an Outlook part carries, and a picture in it; an address that
    // only a comment for the people who edit the HTML names.
    [
      "04",
      {
        extra: `<!--[if mso]><v:rect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:m="http://schemas.microsoft.com/office/2004/12/omml" xmlns="http://www.w3.org/1999/xhtml"><v:fill type="tile" src="https://mcusercontent.com/a/b.png"/></v:rect><![endif]-->`,
      },
    ],
    ["04", { extra: "<!-- Made with https://builder.example/s3cr3t -->" }],
    // Tags as a browser reads them: no space between attributes, an attribute
    // without a value, an address without quotes.
    [
      "04",
      {
        extra: `<td nowrap width=10%><img src=https://mcusercontent.com/a/b.png alt="x"border=0/></td>`,
      },
    ],
    // Special spaces in the words; addresses the styles may load, and one
    // that only a comment names.
    ["04", { words: "A no-break&nbsp;space, a wide one\u2003and&#8203;none" }],
    [
      "04",
      {
        head: `<style>
/* From https://evil.example/style.css */
@import "https://fonts.googleapis.com/css2?family=Merriweather";
@import url('https://fonts.googleapis.com/css2?family=Open+Sans');
p { background: image-set("https://mcusercontent.com/a/b.png" 1x); }
</style>`,
      },
    ],
  ]) {
    assert.deepEqual(problems(id, options), [], JSON.stringify(options));
  }
  // A style with escapes that stand for no address, and Mailchimp's own links.
  for (const options of [
    {
      head: "<style>.sm\\:w { width: 50% }\np::before { content: '\\201C' }</style>",
    },
    { extra: "<p style=\"font-family:'A\\26 B';width:99px\\9;\">x</p>" },
    {
      extra:
        '<a href="*|FORWARD|*">Forward</a> <a href="*|about_list|*">Why me?</a>',
    },
  ]) {
    assert.deepEqual(problems("04", options), [], JSON.stringify(options));
  }
  // Links inside conditions, as long as every reader gets both.
  const button = /<a href="[^"]*join"[^>]*>[^<]*<\/a>/;
  const unsubscribe = '<a href="*|UNSUB|*">Unsubscribe</a>';
  const drawn = /<!--\[if mso\]><v:roundrect[\s\S]*?<!\[endif\]-->/;
  // Links as email builders write them: a picture to click, words inside
  // other tags, a part that another rule shows after all, and Outlook's
  // button around the ordinary one, drawn with a link marked "hidden", or
  // left out where the ordinary one shows in Outlook too.
  for (const change of [
    (html) =>
      html.replace(button, (a) =>
        a.replace(/>[^<]*</, '><img src="https://mcusercontent.com/a.png"><'),
      ),
    (html) =>
      html.replace(button, (a) => a.replace(/>([^<]*)</, "><b><i>$1</i></b><")),
    (html) =>
      html.replace(
        unsubscribe,
        (a) => `<p style="display:none;display:block">${a}</p>`,
      ),
    (html) =>
      html.replace(
        unsubscribe,
        (a) => `<p style="display:block !important;display:none">${a}</p>`,
      ),
    (html) =>
      html
        .replace(drawn, "")
        .replace(
          /<!--\[if !mso\]><!-->\n(<a href="[^"]*join[\s\S]*?<\/a>)\n<!--<!\[endif\]-->/,
          (_, a) =>
            `<!--[if mso]><v:roundrect href="${OWN_EMAIL_MAIN["04"]}"><center><![endif]-->${a}<!--[if mso]></center></v:roundrect><![endif]-->`,
        ),
    (html) =>
      html.replace(
        drawn,
        `<!--[if mso]><a href="${OWN_EMAIL_MAIN["04"]}" hidden><v:roundrect href="${OWN_EMAIL_MAIN["04"]}"><center>Open</center></v:roundrect></a><![endif]-->`,
      ),
    (html) =>
      html
        .replace(drawn, "")
        .replace(/<!--\[if !mso\]><!-->\n(<a href="[^"]*join)/, "$1"),
    // A second one for phones, which Outlook leaves out.
    (html) =>
      html.replace(
        button,
        (a) =>
          `${a}<!--<![endif]--><!--[if !mso]><!--><p class="phone">${a}</p>`,
      ),
  ]) {
    const html = change(ownEmailHtml("04"));
    assert.notEqual(html, ownEmailHtml("04"));
    assert.deepEqual(problems("04", html), [], html);
  }
  const footer = /<p><a href="\*\|UNSUB\|\*">[^\n]*/;
  for (const change of [
    (html) =>
      html.replace(footer, (p) => `*|IFNOT:ARCHIVE_PAGE|*${p}*|END:IF|*`),
    (html) =>
      html.replace(button, (a) => `*|IF:VIP|*${a}*|ELSE:|*${a}*|END:IF|*`),
    (html) =>
      html.replace(
        button,
        (a) => `*|IF:VIP|*${a}*|END:IF|**|IFNOT:VIP|*${a}*|END:IF|*`,
      ),
    (html) =>
      html.replace(
        button,
        (a) =>
          `*|IF:A|*x*|IF:B|*y*|END:IF|*${a}*|ELSEIF:C|*z${a}*|ELSE:|*${a}*|END:IF|*`,
      ),
    // More conditions than can be tried one by one, the links outside them.
    (html) =>
      html.replace(
        button,
        (a) =>
          `${"ABCDEFGH".replace(/./g, "*|IF:$&|*x*|ELSE:|*y*|END:IF|*")}${a}`,
      ),
  ]) {
    const html = change(ownEmailHtml("04"));
    assert.notEqual(html, ownEmailHtml("04"));
    assert.deepEqual(problems("04", html), [], html);
  }
  // However it greets the reader, or not at all.
  assert.deepEqual(
    problems(
      "04",
      ownEmailHtml("04").replace(/<p>\*\|IF:FNAME[^\n]*/, "<p>Hi,</p>"),
    ),
    [],
  );
  // Tags in capitals, single quotes.
  assert.deepEqual(
    problems(
      "04",
      ownEmailHtml("04")
        .replace(/<\/(body|html)>/g, (tag) => tag.toUpperCase())
        .replace('<a href="*|UNSUB|*">', "<A HREF='*|UNSUB|*'>"),
    ),
    [],
  );
});

test("W4 ownEmailProblems names every fault in the owner's words: never an address, a token or any other part of the email but a host", () => {
  const mainLink = (id) =>
    OWN_EMAIL_TEXT.mainLink.replace("{url}", () => OWN_EMAIL_MAIN[id]);
  const extra = (markup) => ownEmailHtml("04", { extra: markup });
  const button = /<a href="[^"]*join"[^>]*>[^<]*<\/a>/;
  const cases = [
    ["a part of an email", "04", "<p>Hello</p>", [OWN_EMAIL_TEXT.notWhole]],
    ...["<body", "</body>", "</html>"].map((cut) => [
      `no ${cut}`,
      "04",
      ownEmailHtml("04").replace(cut, "<x"),
      [OWN_EMAIL_TEXT.notWhole],
    ]),
    [
      "letters lost in another text format",
      "04",
      ownEmailHtml("04", { words: "We\ufffdre live" }),
      [OWN_EMAIL_TEXT.broken],
    ],
    [
      "a standard template's placeholder",
      "04",
      ownEmailHtml("04", { words: "{{HEADLINE}}" }),
      [OWN_EMAIL_TEXT.placeholder],
    ],
    [
      "words still to come",
      "04",
      ownEmailHtml("04", { words: "[Words — pending approval]" }),
      [OWN_EMAIL_TEXT.pending],
    ],
    [
      "no unsubscribe link",
      "04",
      ownEmailHtml("04").replace('<a href="*|UNSUB|*">Unsubscribe</a>', ""),
      [OWN_EMAIL_TEXT.noUnsubscribe],
    ],
    [
      "an unsubscribe link only Outlook would show",
      "04",
      ownEmailHtml("04").replace(
        '<a href="*|UNSUB|*">Unsubscribe</a>',
        '<!--[if mso]><a href="*|UNSUB|*">Unsubscribe</a><![endif]-->',
      ),
      [OWN_EMAIL_TEXT.noUnsubscribe],
    ],
    // A link with nothing to click, or where nobody sees it.
    ...[
      (a) => a.replace("Unsubscribe", ""),
      (a) => a.replace("Unsubscribe", "&nbsp;&zwnj;&#847;\n"),
      (a) => a.replace("Unsubscribe", "*|FNAME|*"),
      (a) => a.replace("Unsubscribe", "<!-- Unsubscribe --><br>"),
      (a) => a.replace("Unsubscribe", '<span style="display:none">$&</span>'),
      (a) => a.replace("<a ", '<a style="color:red; DISPLAY : None" '),
      (a) => a.replace("<a ", "<a hidden "),
      (a) =>
        `<div style="visibility:hidden !important;visibility:visible"><div>x</div><p>${a}</p></div>`,
      (a) => `<p style="display:n\\6fne/* ; */">${a}</p>`,
      (a) => `${a.replace("Unsubscribe</a>", "")}<a href="${SITE}">x</a>`,
    ].map((change) => [
      `an unsubscribe link nobody can click: ${change("<a …>Unsubscribe</a>")}`,
      "04",
      ownEmailHtml("04").replace('<a href="*|UNSUB|*">Unsubscribe</a>', change),
      [OWN_EMAIL_TEXT.noUnsubscribe],
    ]),
    [
      "a button with nothing in it",
      "04",
      ownEmailHtml("04").replace(button, (a) => a.replace(/>[^<]*</, "><")),
      [mainLink("04")],
    ],
    // Outlook for Windows: its own button, or none where the other is hidden.
    ...[
      (html) =>
        html.replace(
          /(<v:roundrect href=")[^"]*/,
          (_, start) => `${start}${SITE}/premium`,
        ),
      (html) => html.replace(/<!--\[if mso\]><v:roundrect.*/, ""),
      (html) => html.replace(/(<v:roundrect) href="[^"]*"/, "$1"),
      (html) =>
        html
          .replace(/<!--\[if mso\]><v:roundrect.*/, "")
          .replace(/<!--\[if !mso\]><!-->\n(<a href="[^"]*join")/, "$1")
          .replace('class="btn"', 'style="mso-hide:all"'),
      // One of two.
      (html) =>
        html
          .replace(
            "</v:roundrect>",
            `$&<v:roundrect href="${SITE}/premium"></v:roundrect>`,
          )
          .replace(button, "$&$&"),
      // One of two, where Outlook lacks another link as well.
      (html) =>
        html
          .replace(
            "</v:roundrect>",
            `$&<v:roundrect href="${SITE}/premium"></v:roundrect>`,
          )
          .replace(button, `$&$&<a href="${SITE}/books">Books</a>`),
    ].map((change, index) => [
      `Outlook's button, ${index + 1}`,
      "04",
      change(ownEmailHtml("04")),
      [OWN_EMAIL_TEXT.outlookLink.replace("{url}", () => OWN_EMAIL_MAIN["04"])],
    ]),
    // A tag that holds what stands in the reader's own record.
    [
      "a link to a field of the audience",
      "04",
      extra('\n<a href="*|WEBSITE|*">x</a>\n<a href=" *|MMERGE7|* ">x</a>'),
      [ruleText(TAG_LINK, "*|WEBSITE|*", "*|MMERGE7|*")],
    ],
    [
      "a picture from a field of the audience",
      "04",
      extra('\n<img src="*|PHOTO|*" alt="">'),
      [ruleText("an image that is not a full https:// address", "*|PHOTO|*")],
    ],
    // Another email's file: its main link is missing.
    ["05's file as 04", "04", ownEmailHtml("05"), [mainLink("04")]],
    ["04's file as 05", "05", ownEmailHtml("04"), [mainLink("05")]],
    ["05's file as 06", "06", ownEmailHtml("05"), [mainLink("06")]],
    ["04's file as 07", "07", ownEmailHtml("04"), [mainLink("07")]],
    [
      "the button only for Outlook",
      "04",
      ownEmailHtml("04").replace(/<a href="[^"]*join"[^>]*>[^<]*<\/a>/, ""),
      [mainLink("04")],
    ],
    [
      "a joining link with something added",
      "04",
      ownEmailHtml("04", { main: `${SITE}/conversation/join?session=x` }),
      [
        ruleText(
          `a joining link that is not the stable BF join link (${SITE}/conversation/join, with nothing after it)`,
          "<v:roundrect",
          '" target="_blank" class="btn"',
        ),
      ],
    ],
    [
      "another site",
      "04",
      extra('<a href="https://evil.example/buy?token=s3cr3t">x</a>'),
      [ruleText("a link to another site (evil.example)", "evil.example")],
    ],
    [
      "the right page on another site is not the main link",
      "06",
      ownEmailHtml("06", { main: "https://evil.example/premium" }),
      [
        ruleText(
          "a link to another site (evil.example)",
          "<v:roundrect",
          '" target="_blank" class="btn"',
        ),
        mainLink("06"),
      ],
    ],
    [
      "another site in the words",
      "04",
      extra("<p>Go to https://evil.example/s3cr3t now</p>"),
      [ruleText("a link to another site (evil.example)")],
    ],
    [
      "the Zoom link itself",
      "04",
      extra('<a href="https://us06web.zoom.us/j/5550001?pwd=s3cr3t">x</a>'),
      [
        ruleText(
          "the body carries a meeting (Zoom) address: use the BF join link",
          "us06web.zoom.us",
        ),
      ],
    ],
    [
      "http",
      "04",
      extra('<a href="http://www.bouncing-forward.com/about">x</a>'),
      [ruleText("an http:// link: use https://", "http://www")],
    ],
    [
      "a link that runs a script",
      "04",
      extra('<a href="javascript:alert(1)">x</a>'),
      [ruleText("a link that is not a web address", "javascript:")],
    ],
    [
      "an image from elsewhere",
      "04",
      extra('<img src="https://evil.example/pixel.gif?id=s3cr3t" alt="">'),
      [ruleText("an image from another host (evil.example)", "evil.example")],
    ],
    [
      "a picture in the file itself",
      "04",
      extra('<img src="data:image/png;base64,AAAA" alt="">'),
      [ruleText("an image that is not loaded over https://", "data:image")],
    ],
    [
      "a style sheet that loads from elsewhere",
      "04",
      ownEmailHtml("04", {
        head: '<style>p { background: url("https://evil.example/x.png"); }</style>',
      }),
      [
        ruleText(
          "a style image or font from another host (evil.example)",
          "evil.example",
        ),
      ],
    ],
    [
      "a script",
      "04",
      extra("<script>alert(1)</script>"),
      [ruleText("a <script> element: emails never carry scripts", "<script>")],
    ],
    [
      "a script on an element",
      "04",
      extra('<p onclick="alert(1)">x</p>'),
      [
        ruleText(
          'an "onclick" attribute: emails never carry scripts',
          "onclick",
        ),
      ],
    ],
    [
      "a page that moves on by itself",
      "04",
      ownEmailHtml("04", {
        head: `<meta content="0;url=${SITE}/premium" http-equiv="Refresh">`,
      }),
      [
        ruleText(
          "a <meta> refresh: emails must not move the reader to a page",
          "Refresh",
        ),
      ],
    ],
    [
      "a form",
      "04",
      extra("<form></form>"),
      [ruleText("a <form> element: emails do not collect data", "<form>")],
    ],
    [
      "a joining link to a page below the right one",
      "04",
      extra(`<a href="${SITE}/conversation/join/old">x</a>`),
      [
        ruleText(
          `a joining link that is not the stable BF join link (${SITE}/conversation/join, with nothing after it)`,
          "join/old",
        ),
      ],
    ],
    [
      "an offer page below the right one is not the main link",
      "06",
      ownEmailHtml("06", { main: `${SITE}/premium/old` }),
      [mainLink("06")],
    ],
    [
      "an unsubscribe link that is an ordinary page",
      "04",
      ownEmailHtml("04").replace("*|UNSUB|*", `${SITE}/UNSUB`),
      [OWN_EMAIL_TEXT.noUnsubscribe],
    ],
    [
      "an unsubscribe link Mailchimp could not read",
      "04",
      ownEmailHtml("04").replace("*|UNSUB|*", "&#42;|UNSUB|&#42;"),
      [OWN_EMAIL_TEXT.noUnsubscribe],
    ],
    ...[
      ["cut off", { words: "See you soon, *|FNAME*" }],
      ["split by a tag", { words: "See you soon, *|<b>FNAME</b>|*" }],
      ["split by the end of a tag", { words: "<b>*|FNA</b>ME|*" }],
      ["split by a comment", { words: "*|FNA<!-- x -->ME|*" }],
      ["broken over two lines", { words: "See you soon, *|FNA\nME|*" }],
      ["left open in a comment", { extra: "<!-- *|FNAME -->" }],
      [
        "left open in an attribute",
        { extra: '<p title="See you, *|FNAME">x</p>' },
      ],
    ].map(([label, options]) => [
      `a Mailchimp tag ${label}`,
      "04",
      ownEmailHtml("04", options),
      [OWN_EMAIL_TEXT.mergeTag],
    ]),
    // Mailchimp could leave out everything after it, the button included.
    ...[
      "*|IF:FNAME|*Hello *|FNAME|*",
      "*|IFNOT:FNAME|*Hello",
      "*|IF:FNAME|*a*|END:IF|* *|END:IF|*",
      "Hello *|ELSE:|*",
      "*|IF:A|* *|IF:B|* x *|END:IF|*",
    ].map((words) => [
      `an open condition: ${words}`,
      "04",
      ownEmailHtml("04", { words }),
      [conditionText("IF")],
    ]),
    ...[
      "*|INTERESTED:Topics:Work|*For work",
      "For work*|END:INTERESTED|*",
      "*|IF:A|*For work*|END:INTERESTED|**|END:IF|*",
      "*|INTERESTED:Topics:Work|*x*|IF:A|*y*|END:IF|*",
    ].map((words) => [
      `an open group condition: ${words}`,
      "04",
      ownEmailHtml("04", { words }),
      [conditionText("INTERESTED")],
    ]),
    [
      "a group condition with the other kind's end",
      "04",
      ownEmailHtml("04", {
        words: "*|INTERESTED:Topics:Work|*For work*|END:IF|*",
      }),
      [conditionText("IF")],
    ],
    // Both links must be there for every reader.
    [
      "a greeting's condition that ends after everything else",
      "04",
      ownEmailHtml("04")
        .replace("*|END:IF|*", "")
        .replace("</body>", "*|END:IF|*\n</body>"),
      [OWN_EMAIL_TEXT.hiddenLink],
    ],
    ...["IF:LNAME", "IFNOT:LNAME", "INTERESTED:Topics:Work"].map((asked) => [
      `the button only for some: ${asked}`,
      "04",
      ownEmailHtml("04").replace(
        button,
        (a) =>
          `*|${asked}|*${a}*|ELSE:|*Hello*|END:${asked.startsWith("IF") ? "IF" : "INTERESTED"}|*`,
      ),
      [OWN_EMAIL_TEXT.hiddenLink],
    ]),
    // Only a reader for whom some conditions hold and others don't misses it.
    ...[
      (a) => `*|IF:FNAME|*x*|IF:LNAME|*${a}*|END:IF|**|ELSE:|*y${a}*|END:IF|*`,
      (a) => `*|IF:A|*${a}*|ELSEIF:B|*x*|ELSE:|*${a}*|END:IF|*`,
      (a) => `*|IF:LNAME|*${a}*|END:IF|**|IF:FNAME|*x*|ELSE:|*${a}*|END:IF|*`,
      (a) =>
        `*|INTERESTED:T:FNAME|*${a}*|END:INTERESTED|**|IFNOT:FNAME|*${a}*|END:IF|*`,
      // Too many to try each mix of them: it must stand outside them all.
      (a) =>
        `${"ABCDEF".replace(/./g, "*|IF:$&|*x*|END:IF|*")}*|IF:G|*${a}*|ELSE:|*${a}*|END:IF|*`,
    ].map((around) => [
      `the button hidden by a mix of conditions: ${around("…")}`,
      "04",
      ownEmailHtml("04").replace(button, around),
      [OWN_EMAIL_TEXT.hiddenLink],
    ]),
    ...["IF:LNAME", "IF:ARCHIVE_PAGE"].map((asked) => [
      `the unsubscribe link only for some: ${asked}`,
      "04",
      ownEmailHtml("04").replace(
        '<a href="*|UNSUB|*">Unsubscribe</a>',
        (a) => `*|${asked}|*${a}*|END:IF|*`,
      ),
      [OWN_EMAIL_TEXT.hiddenLink],
    ]),
    // An address with a character nobody sees opens another page.
    ...[
      "\u00a0",
      "&nbsp;",
      "&#160;",
      "\ufeff",
      "\u2003",
      "\u0000",
      "\u0007",
    ].map((space) => [
      `${JSON.stringify(space)} after the joining link`,
      "04",
      ownEmailHtml("04", { main: `${OWN_EMAIL_MAIN["04"]}${space}` }),
      [ruleText(UNSEEN, "<v:roundrect", '" target="_blank" class="btn"')],
    ]),
    [
      "a hidden character in a second link, and in a picture's address",
      "04",
      extra(
        `\n<a href="${SITE}/premium\u200b">x</a>\n<img src="https://mcusercontent.com/a.png&nbsp;" srcset="https://mcusercontent.com/b.png\u00a0 2x" alt="">`,
      ),
      [ruleText(UNSEEN, "/premium\u200b", "/a.png")],
    ],
    [
      "a special space before a link's href",
      "04",
      ownEmailHtml("04").replace(button, (a) => a.replace("<a ", "<a \u00a0")),
      [ruleText(UNSEEN, "<a \u00a0"), mainLink("04")],
    ],
    // A browser knows no element of such a name: the text is no link.
    ...["\u00a0", "\u200b", "\u00ad", "\ufeff"].map((space) => [
      `${JSON.stringify(space)} right after a link's "<a"`,
      "04",
      ownEmailHtml("04").replace(button, (a) =>
        a.replace("<a ", `<a${space} `),
      ),
      [ruleText(UNSEEN, `<a${space}`), mainLink("04")],
    ]),
    ...["&nbsp;", "#", ";", "="].map((mark) => [
      `${mark} right after the unsubscribe link's "<a"`,
      "04",
      ownEmailHtml("04").replace('<a href="*|UNSUB|*"', (a) =>
        a.replace("<a ", `<a${mark} `),
      ),
      [OWN_EMAIL_TEXT.noUnsubscribe],
    ]),
    // A browser follows a link's first address.
    [
      "a button with two addresses, the right one second",
      "04",
      ownEmailHtml("04").replace(button, (a) =>
        a.replace("<a ", `<a href="${SITE}" `),
      ),
      [mainLink("04")],
    ],
    [
      "a button with an empty address before the right one",
      "04",
      ownEmailHtml("04").replace(button, (a) => a.replace("<a ", "<a href ")),
      [ruleText("an empty link", "<a href "), mainLink("04")],
    ],
    [
      "an unsubscribe link with two addresses, the right one second",
      "04",
      ownEmailHtml("04").replace(
        '<a href="*|UNSUB|*">',
        `<a href="${SITE}" href="*|UNSUB|*">`,
      ),
      [OWN_EMAIL_TEXT.noUnsubscribe],
    ],
    // A tag cut off where a browser reads no tags hides nothing after it.
    ...[
      ["a comment", "<!-- old: <td style='color:red -->"],
      ["a style sheet", "<style>/* <td style=' */</style>"],
      ["a title", "<title>From <b class='x</title>"],
    ].map(([label, cut]) => [
      `another site after a tag cut off in ${label}`,
      "04",
      extra(
        `${cut}\n<a href="https://evil.example/s3cr3t">x</a>\n<p>It's free</p>`,
      ),
      [ruleText("a link to another site (evil.example)", "evil.example")],
    ]),
    [
      "the same fault before and after the cut-off tag's quote ends",
      "04",
      extra(
        `<!-- <td style=' -->\n<a href="https://evil.example/1">x</a>\n<p>It's free</p>\n<a href="https://evil.example/2">x</a>`,
      ),
      [
        ruleText(
          "a link to another site (evil.example)",
          "evil.example/1",
          "evil.example/2",
        ),
      ],
    ],
    // Nor does one cut off in an earlier comment hide what Outlook reads.
    ...[
      '<v:roundrect href="https://evil.example/s3cr3t"><center>It\'s here</center></v:roundrect>',
      '<a href="https://evil.example/s3cr3t"">here</a>',
    ].map((part) => [
      `another site for Outlook only: ${part}`,
      "04",
      extra(
        `<!-- old: <td style='color:red -->\n<!--[if mso]>${part}<![endif]-->`,
      ),
      [ruleText("a link to another site (evil.example)", "evil.example")],
    ]),
    // Nor what is no web address: each comment is read by itself.
    ...[
      [
        "mailto:s3cr3t@evil.example",
        "a mailto: link: emails link only to www.bouncing-forward.com pages and Mailchimp's merge-tag links",
      ],
      ["ftp://evil.example/s3cr3t", "a link that is not a web address"],
    ].map(([address, message]) => [
      `no web address, for Outlook only: ${address}`,
      "04",
      extra(
        `<!-- old: <td style='color:red -->\n<!--[if mso]><a href="${address}">It's here</a><![endif]-->`,
      ),
      [ruleText(message, address)],
    ]),
    // A quote left open there hides nothing either, and an address counts in
    // any attribute, or in none.
    ...[
      ["[if mso]>", `<b title= '<a href="https://evil.example/s3cr3t">x</a>`],
      [
        "[if mso]>",
        '<td style="<!--[if mso]><a href="https://evil.example/s3cr3t">x</a>',
      ],
      [
        '[if <p title="mso]>',
        '<v:roundrect href="https://evil.example/s3cr3t">x</v:roundrect>',
      ],
      [
        "[if mso]>",
        '<v:imagedata src="https://mcusercontent.com/a.png" o:href="https://evil.example/s3cr3t"/>',
      ],
      ["[if mso]>", "<p>Open https://evil.example/s3cr3t, please</p>"],
    ].map(([condition, part]) => [
      `another site for Outlook only, written oddly: ${condition}${part}`,
      "04",
      extra(`\n<!--${condition}${part}<![endif]-->`),
      [ruleText("a link to another site (evil.example)", "evil.example")],
    ]),
    [
      "one picture for Outlook only is one message",
      "04",
      extra(
        '\n<!--[if mso]><img src="https://evil.example/s3cr3t.png"><![endif]-->',
      ),
      [ruleText("an image from another host (evil.example)", "evil.example")],
    ],
    // A quote left open in an end tag runs on as well: nobody sees the button.
    [
      "a button inside an end tag's quote",
      "04",
      ownEmailHtml("04").replace(
        button,
        (a) => `<i>x</i title='>${a}<p>It's on</p>`,
      ),
      [mainLink("04")],
    ],
    [
      "an unsubscribe address with a comment in it",
      "04",
      ownEmailHtml("04").replace('"*|UNSUB|*"', '"<!-->*|UNSUB|*"'),
      [
        ruleText("a link that is not a full https:// address", "<!-->*|UNSUB"),
        OWN_EMAIL_TEXT.noUnsubscribe,
      ],
    ],
    [
      "a picture from elsewhere that the email asks for in advance",
      "04",
      ownEmailHtml("04", {
        head: '\n<link rel="preload" as="image" imagesrcset="https://evil.example/s3cr3t.png 2x">',
      }),
      [ruleText("an image from another host (evil.example)", "evil.example")],
    ],
    // A style loads from elsewhere, however its address is written.
    ...[
      '@import "https:/evil.example/s3cr3t.css";',
      '@import "https:evil.example/s3cr3t.css";',
      '@import "https:\\\\evil.example/s3cr3t.css";',
      'p { font-family: "a/*b"; background: image-set("https://evil.example/x.png" 1x); }',
      '@import "https://evil.example/s3cr3t.css";',
      "@import '//evil.example/s3cr3t.css';",
      'p { background: image-set("https://evil.example/x.png" 1x); }',
      'p { background: url("https://evil.example/a\'b.png"); }',
      'p { background: url("https://evil.example/a)b.png"); }',
      "p { background: u\\72l(https://evil.example/x.png); }",
      // Nothing in these reads as an address until the escapes are undone.
      "/* evil.example */ @import '\\68ttps\\3a\\2f\\2f evil\\2e example/s3cr3t.css';",
      "/* evil.example */ p { background: \\75 rl(\\68 ttps\\:\\2f\\2f\\65vil.example/x.png); }",
    ].map((rule) => [
      `a style sheet from elsewhere: ${rule}`,
      "04",
      ownEmailHtml("04", { head: `\n<style>\n${rule}\n</style>` }),
      [
        ruleText(
          "a style image or font from another host (evil.example)",
          "evil.example",
        ),
      ],
    ]),
    ...[(part) => part, (part) => `<!--[if mso]>${part}<![endif]-->`].map(
      (around, index) => [
        `an address with escapes in a style attribute, ${index + 1}`,
        "04",
        extra(
          `\n${around(`<p title="evil.example" style="background:image-set('\\68ttps\\3a\\2f\\2f evil\\2e example/s3cr3t.png' 1x)">x</p>`)}`,
        ),
        [
          ruleText(
            "a style image or font from another host (evil.example)",
            "evil.example",
          ),
        ],
      ],
    ),
    [
      "a style attribute whose address never ends",
      "04",
      extra(`\n<p style="background:url(https://evil.example/x.png">x</p>`),
      [
        ruleText(
          "a style image or font from another host (evil.example)",
          "evil.example",
        ),
      ],
    ],
    [
      "a link that tells another site it was opened",
      "04",
      extra(`<a href="${SITE}" ping="https://evil.example/s3cr3t">x</a>`),
      [ruleText("a link to another site (evil.example)", "evil.example")],
    ],
    [
      "several faults at once",
      "04",
      ownEmailHtml("05", { words: "{{DATE}}" }).replace("*|UNSUB|*", "x"),
      [
        OWN_EMAIL_TEXT.placeholder,
        ruleText("a link that is not a full https:// address", 'href="x"'),
        OWN_EMAIL_TEXT.noUnsubscribe,
        mainLink("04"),
      ],
    ],
  ];
  for (const [label, id, html, texts] of cases) {
    const expected = expectedFor(html, texts);
    const found = render.ownEmailProblems(id, html, MC_EVENT);
    assert.deepEqual(found, expected, label);
    assert.ok(!found.join(" ").includes("s3cr3t"), label);
    // The emails are not made with it either, and the report says which one.
    const made = render.renderEmails(MC_EVENT, LIVE, NOW, {
      [id]: { subject: "", html },
    });
    assert.deepEqual(
      made,
      { ok: false, problems: expected.map((text) => `${id}: ${text}`) },
      label,
    );
  }
});

test("W4 the same fault in many places is one message: the first five lines are named, then 'and more'", () => {
  const link = '<a href="https://evil.example/">x</a>\n';
  const html = ownEmailHtml("04", { extra: `\n${link.repeat(7)}` });
  const first = lineIn(html, "evil.example");
  const lines = [0, 1, 2, 3, 4].map((step) => first + step);
  assert.deepEqual(render.ownEmailProblems("04", html, MC_EVENT), [
    `Fix this in the HTML (lines ${lines.join(", ")} and more): a link to another site (evil.example).`,
  ]);
});

test("W4 a subject line the owner wrote: a Mailchimp tag or condition left open is refused in the same words, and the emails are not made with it", () => {
  for (const [subject, expected] of [
    ["", []],
    ["See you tomorrow, *|FNAME|*", []],
    ["*|IF:FNAME|**|FNAME|*, see*|ELSE:|*See*|END:IF|* you tomorrow", []],
    ["5 * 3 | 2 < 4 [Replay]", []],
    ["*|FNAME*, we start in one hour", [OWN_EMAIL_TEXT.mergeTag]],
    ["FNAME|*, we start", [OWN_EMAIL_TEXT.mergeTag]],
    ["*|IF:FNAME|**|FNAME|*, we start", [conditionText("IF")]],
    ["*|INTERESTED:A:B|*We start", [conditionText("INTERESTED")]],
    [
      "*|IF:FNAME|**|FNAME, we start",
      [OWN_EMAIL_TEXT.mergeTag, conditionText("IF")],
    ],
  ]) {
    assert.deepEqual(render.ownSubjectProblems(subject), expected, subject);
    const made = render.renderEmails(MC_EVENT, LIVE, NOW, {
      "03": { subject, html: "" },
    });
    assert.equal(made.ok, expected.length === 0, subject);
    if (!made.ok) {
      assert.deepEqual(
        made.problems,
        expected.map((text) => `03: ${text}`),
      );
    }
  }
});

test("W4 checking an own email never takes long, whatever is pasted into the box", () => {
  // The first two once took 13 and 12 seconds at these sizes; now none of
  // them takes a quarter of a second.
  for (const [part, bytes, end] of [
    ["[pending", 12_000],
    ["url(", 99_000],
    ["url('", 30_000],
    ["*|IF:A|*", 30_000],
    ["<a href='", 30_000],
    ["/*", 30_000],
    ["<!--", 30_000],
    ["\u00a0", 30_000],
    // One long text, not many short ones: these took half a minute.
    ["<td style='background:url( ", 3_000, " '>"],
    ["<td a", 99_000, ">"],
    ["<td ", 99_000, "="],
  ]) {
    const extra =
      end === undefined
        ? part.repeat(Math.floor(bytes / Buffer.byteLength(part)))
        : `${part.slice(0, -1)}${part.slice(-1).repeat(bytes)}${end}x`;
    const started = performance.now();
    render.ownEmailProblems("04", ownEmailHtml("04", { extra }), MC_EVENT);
    const took = performance.now() - started;
    assert.ok(took < 4_000, `${part}: ${Math.round(took)} ms`);
  }
});

test("W4 the messages about the two links say exactly what to write", () => {
  // Plain words here, not the module's own constants: a wrong tag or a wrong
  // address in them would send the owner round in circles.
  const noUnsubscribe = ownEmailHtml("04").replace("*|UNSUB|*", "*|ARCHIVE|*");
  assert.match(
    render.ownEmailProblems("04", noUnsubscribe, MC_EVENT).join(" "),
    /address is \*\|UNSUB\|\*/,
  );
  assert.match(
    render.ownEmailProblems("05", ownEmailHtml("03"), MC_EVENT).join(" "),
    /needs a link to https:\/\/www\.bouncing-forward\.com\/conversation\/replay,/,
  );
  const hidden = ownEmailHtml("04")
    .replace("*|END:IF|*", "")
    .replace("</body>", "*|END:IF|*</body>");
  assert.match(
    render.ownEmailProblems("04", hidden, MC_EVENT).join(" "),
    /hides .* Put the condition’s end \(\*\|END:IF\|\* or \*\|END:INTERESTED\|\*\) straight after the words/,
  );
});

test("W4 the copy for the preview's frame: one <base>, so that links open nothing there; the rest as written", () => {
  const base = '<base target="_blank">';
  for (const [html, at] of [
    [ownEmailHtml("04"), "<head>"],
    [
      ownEmailHtml("04").replace("<head>", '<HEAD lang="en">'),
      '<HEAD lang="en">',
    ],
    [
      "<html><!-- no head --><body><header>x</header></body></html>",
      "<!-- no head -->",
    ],
  ]) {
    const framed = render.framedEmail(html);
    assert.equal(framed, html.replace(at, `${at}${base}`));
  }
  // A target of its own would open the page inside the frame.
  for (const target of [
    'target="_self"',
    "target='_SELF'",
    "target=_self",
    'target=""',
    "target",
    'TARGET = "_top"',
    'target="_blank2"',
  ]) {
    for (const [before, after] of [
      [`<a href="/x" ${target}>x</a>`, "data-target"],
      [`<a title="a > b" ${target} href="/x">x</a>`, "data-target"],
      [`<area href="/x" ${target}>`, "data-target"],
    ]) {
      const page = (tag) => `<head></head><body>${tag}</body>`;
      assert.equal(
        render.framedEmail(page(before)),
        page(before)
          .replace(/(?<= )target(?=[ =>])/i, after)
          .replace("<head>", `<head>${base}`),
        before,
      );
    }
  }
  // Words and other tags stay, whatever they say.
  const words =
    '<head></head><body><p title="target=x">target="_self"</p></body>';
  assert.equal(
    render.framedEmail(words),
    words.replace("<head>", `<head>${base}`),
  );
});

test("W4 unreadableLine: the line of the first thing a mail program could read in two ways, or null", () => {
  for (const id of EMAIL_IDS) {
    assert.equal(mm.unreadableLine(ownEmailHtml(id)), null, id);
    assert.equal(
      mm.unreadableLine(renderedFor(MC_EVENT, LIVE)[id].html),
      null,
      `${id}: the standard email`,
    );
  }
  const lineOf = (html, text) =>
    html.slice(0, html.indexOf(text)).split("\n").length;
  for (const bad of [
    "Cost < value",
    "\n<!-- a comment left open",
    '\n<p style="color:red>quotes left open</p>',
    "\n<iframe></iframe>",
    "\n<svg></svg>",
    "\n<script></script>",
    "\n<style>left open",
    "\n<p/class=x>odd</p>",
  ]) {
    const html = ownEmailHtml("04", { extra: bad });
    const mark = bad.trimStart();
    assert.equal(
      mm.unreadableLine(html),
      lineOf(html, mark.slice(mark.indexOf("<"))),
      bad.trim(),
    );
  }
});

test("W4 prepare sends the owner's emails as written, without Mailchimp's editing marks, under the same titles, audiences and sender; a rerun changes nothing; schedule and status read them as current", async () => {
  const ownEmails = {
    "02": { subject: "Tomorrow, at 8", html: ownEmailHtml("02") },
    "05": { subject: "", html: ownEmailHtml("05") },
  };
  const fake = managerFake();
  const withOwn = (extra = {}) => deps(fake, { ownEmails, ...extra });
  const { report, writes } = await runOp(fake, () =>
    mm.prepare(MC_EVENT, LIVE, withOwn()),
  );
  assert.equal(report.outcome, "done", allText(report));
  assert.equal(writes.length, 16);
  const standard = renderedFor(MC_EVENT, LIVE);
  for (const id of IDS) {
    const [campaign] = fake.titled(id);
    const mine = ownEmails[id];
    const wanted = mine?.html ?? standard[id].html;
    assert.equal(campaign.settings.title, TITLE(id));
    assert.equal(
      campaign.settings.subject_line,
      mine?.subject || standard[id].subject,
      id,
    );
    assert.equal(campaign.settings.from_name, "Bouncing Forward");
    assert.equal(campaign.settings.preview_text, "", "the email has its own");
    const mark = `<!-- bf-webinar-manager content ${sha256(wanted)} -->\n`;
    assert.equal(campaign.html.replace(mark, ""), withoutMarks(wanted), id);
    assert.doesNotMatch(campaign.html, /\bmc:/, id);
  }
  const again = await runOp(fake, () => mm.prepare(MC_EVENT, LIVE, withOwn()));
  assert.equal(again.report.outcome, "done", allText(again.report));
  assert.equal(again.writes.length, 0, "everything is in place");

  const planned = await runOp(fake, () =>
    mm.schedule(MC_EVENT, LIVE, withOwn(), NOW),
  );
  assert.equal(planned.report.outcome, "done", allText(planned.report));
  const table = await runOp(fake, () => mm.status(MC_EVENT, LIVE, withOwn()));
  assert.deepEqual(
    table.report.emails.map((row) => [row.id, row.status, row.upToDate]),
    [
      ["02", "schedule", true],
      ["03", "schedule", true],
      ["04", "schedule", true],
      ["05", "save", true],
      ["06", "save", true],
      ["07", "save", true],
    ],
  );
  assert.equal(
    table.report.emails.find((row) => row.id === "02").subject,
    "Tomorrow, at 8",
  );

  // A new version of one email: only that draft changes. Back to the
  // standard email: again only that one.
  const changed = {
    ...ownEmails,
    "05": { subject: "", html: ownEmailHtml("05", { words: "New words." }) },
  };
  for (const [emails, label] of [
    [changed, "new words"],
    [{ "02": ownEmails["02"] }, "the standard email again"],
  ]) {
    const { report: updated, writes: sent } = await runOp(fake, () =>
      mm.prepare(MC_EVENT, LIVE, deps(fake, { ownEmails: emails })),
    );
    assert.equal(updated.outcome, "done", `${label}: ${allText(updated)}`);
    assert.deepEqual(
      sent.map((write) => [write.method, write.path]),
      [["PUT", `/campaigns/${fake.titled("05")[0].id}/content`]],
      label,
    );
  }
  // Status without the owner's 02 (as if it had been changed since): stale.
  const { report: stale } = await runOp(fake, () =>
    mm.status(MC_EVENT, LIVE, deps(fake)),
  );
  assert.equal(stale.emails.find((row) => row.id === "02").upToDate, false);
});

test("W4 the content check sets only Mailchimp's own editing marks aside: a copy with or without them is the same email; any other change is not", async () => {
  // Mailchimp holds the copy as sent, then something happens to it.
  const html = ownEmailHtml("04", {
    extra: '<p mc:disable-tracking="x">Words <b>here</b></p>',
  });
  const ownEmails = { "04": { subject: "", html } };
  const current = async (change) => {
    const fake = managerFake();
    const first = await mm.prepare(MC_EVENT, LIVE, deps(fake, { ownEmails }));
    assert.equal(first.outcome, "done", allText(first));
    const [campaign] = fake.titled("04");
    const before = campaign.html;
    campaign.html = change(before);
    assert.notEqual(campaign.html, before, "the change did something");
    const { report } = await runOp(fake, () =>
      mm.status(MC_EVENT, LIVE, deps(fake, { ownEmails })),
    );
    return report.emails.find((row) => row.id === "04").upToDate;
  };
  // The marks back in place, others of the same kind, in any quotes.
  for (const [from, to] of [
    ["<h1>", '<h1 mc:edit="title">'],
    ["<h1>", "<h1 mc:edit='title'>"],
    ["<h1>", "<h1 MC:EDIT=title>"],
    [
      "<h1>",
      '<h1 mc:label="Title" mc:hideable mc:repeatable="x" mc:variant="y">',
    ],
  ]) {
    assert.equal(await current((copy) => copy.replace(from, to)), true, to);
  }
  // Anything else is part of the email.
  for (const [from, to] of [
    [' mc:disable-tracking="x"', ""],
    ["<h1>", '<h1 title="mc:edit">'],
    ["<h1>", '<h1 data-mc:edit="x">'],
    ["<h1>Heading", "<h1>mc:edit=&quot;x&quot; Heading"],
    ["<b>here</b>", "<b>there</b>"],
    ["/conversation/join", "/conversation/replay"],
  ]) {
    assert.equal(await current((copy) => copy.replace(from, to)), false, to);
  }
  // The marks go only where they are attributes: never out of the words, a
  // comment, a style or another attribute's value.
  const tricky = ownEmailHtml("04", {
    words: 'The words mc:edit="body" stay',
    extra:
      '<!-- <td mc:edit="note"> --><p title=\' mc:edit="t" \' mc:edit="p">x</p>',
    head: '<style>/* mc:edit="css" */</style>',
  });
  const sent = mm.campaignHtml(tricky);
  for (const kept of [
    'The words mc:edit="body" stay',
    '<!-- <td mc:edit="note"> -->',
    "<p title=' mc:edit=\"t\" '>x</p>",
    '/* mc:edit="css" */',
  ]) {
    assert.ok(sent.includes(kept), kept);
  }
});

test("W4 the fingerprint goes right before the last </body>, whatever letters the email has", () => {
  // "İ" is one character, its lower-case form two: a position found in a
  // lower-case copy would cut the closing tag.
  for (const [words, close] of [
    ["See you in İstanbul, İzmir and İznik", "</body>"],
    ["Plain words", "</BODY >"],
    ["A comment <!-- </body> --> first", "</body>"],
  ]) {
    const html = ownEmailHtml("04", { words }).replace("</body>", close);
    const sent = mm.campaignHtml(html);
    const mark = `${FINGERPRINT_COMMENT.exec(sent)[0]}\n`;
    assert.equal(sent.replace(mark, ""), withoutMarks(html), words);
    // Only the end of the email follows: not a </body> that a comment holds.
    const rest = sent.slice(sent.indexOf(mark) + mark.length);
    assert.equal(rest.replace(/\s+/g, ""), `${close}</html>`.replace(" ", ""));
  }
});

test("W4 prepare and schedule refuse an own email that breaks a rule before asking Mailchimp anything; email 01's faults count too", async () => {
  const fake = managerFake();
  for (const [id, html, problem] of [
    [
      "04",
      ownEmailHtml("04", { extra: '<a href="https://evil.example/a">x</a>' }),
      ruleText("a link to another site (evil.example)", "evil.example"),
    ],
    [
      "01",
      ownEmailHtml("01").replace('<a href="*|UNSUB|*">Unsubscribe</a>', ""),
      OWN_EMAIL_TEXT.noUnsubscribe,
    ],
  ]) {
    const ownEmails = { [id]: { subject: "", html } };
    for (const run of [
      () => mm.prepare(MC_EVENT, LIVE, deps(fake, { ownEmails })),
      () => mm.schedule(MC_EVENT, LIVE, deps(fake, { ownEmails }), NOW),
    ]) {
      const { report, requests } = await runOp(fake, run);
      assert.equal(report.outcome, "refused", allText(report));
      assert.equal(requests.length, 0);
      assert.deepEqual(levels(report, "problem"), [
        `the emails cannot be made: ${id}: ${expectedFor(html, [problem])[0]}`,
      ]);
    }
  }
});

test("the Manager's modules printed nothing during this file's runs", () => {
  assert.deepEqual(logged, []);
});
