import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, posix } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { compileFunction } from "node:vm";
import ts from "typescript";
import {
  COLOURS,
  EXAMPLE,
  filesFor,
  leftovers,
  PACKAGES,
  run,
  siteProblems,
  websiteNeeds,
} from "../../scripts/copy-webinar-system.mjs";
import { ownEmailHtml } from "./own-email-fixture.mjs";

// scripts/copy-webinar-system.mjs: the webinar system's copy for another
// website. Four invented websites get a copy in memory: one whose clock
// never changes, one with summer time, one with summer time west of Greenwich
// that keeps its code outside src/, and one in India whose own values look
// like Bouncing Forward's. Each copy must be whole (every
// import is in it), hold nothing of Bouncing Forward's, keep its own clock,
// and send people to its own pages only. Then the command line runs against
// made-up website folders in the system's temporary folder.
//
// When one of these fails after a change to the webinar system, the copy
// tool no longer fits the code: change the tool with it.

const require = createRequire(import.meta.url);
const ROOT = new URL("../../", import.meta.url);

const LONDON = {
  name: "O’Neill & Daughters",
  tagline: "Talks worth an hour.",
  address: "https://www.oneill-talks.example",
  otherHosts: ["oneill-talks.example"],
  replyTo: "hello@oneill-talks.example",
  logoUrl: "https://www.oneill-talks.example/logo.png",
  offerPage: "/spring-programme",
  offerName: "Spring Programme",
  buyerTag: "member",
  host: "Sam O’Neill",
  timeZone: "Europe/London",
  timeZoneLabel: "London time",
  secondTimeZone: "America/New_York",
  secondTimeZoneLabel: "New York time",
  newsletter: false,
};
const NEW_YORK = {
  ...EXAMPLE,
  name: "Northstar",
  address: "https://northstar.example",
  otherHosts: [],
  replyTo: "team@northstar.example",
  // Bouncing Forward's own emails may not lead to its old /webinar page.
  offerPage: "/webinar/guide",
  offerName: "Northstar Guide",
  buyerTag: "guide-buyer",
  timeZone: "America/New_York",
  timeZoneLabel: "ET",
  secondTimeZone: "Europe/London",
  secondTimeZoneLabel: "UK",
};
// Bouncing Forward's two time zones the other way round, and words the tool
// replaces elsewhere: each value must stay as this website wrote it.
const INDIA = {
  ...EXAMPLE,
  name: "BF Academy",
  address: "https://www.premium-coaching.example",
  otherHosts: ["premium-coaching.example"],
  replyTo: "hello@premium-coaching.example",
  offerPage: "/premium-course",
  offerName: "Premium Course",
  buyerTag: "premium-buyer",
  host: "Asha Example",
  timeZone: "Asia/Kolkata",
  timeZoneLabel: "IST",
  secondTimeZone: "Africa/Johannesburg",
  secondTimeZoneLabel: "SAST",
};

const COPIES = [
  {
    site: EXAMPLE,
    base: "src/",
    offsets: { winter: "+03:00", summer: "+03:00" },
  },
  {
    site: LONDON,
    base: "src/",
    offsets: { winter: "+00:00", summer: "+01:00" },
  },
  {
    site: NEW_YORK,
    base: "",
    offsets: { winter: "-05:00", summer: "-04:00" },
  },
  {
    site: INDIA,
    base: "src/",
    offsets: { winter: "+05:30", summer: "+05:30" },
  },
].map((copy) => ({ ...copy, files: filesFor(copy.site, copy) }));

const isCode = (path) => /\.tsx?$/.test(path);

/** The file an import in the copy means, or null when it is a package. */
function resolveIn({ files, base }, spec, from) {
  const path = spec.startsWith("@/")
    ? base + spec.slice(2)
    : spec.startsWith(".")
      ? posix.join(posix.dirname(from), spec)
      : null;
  if (path === null) return null;
  const found = [`${path}.ts`, `${path}.tsx`, `${path}/index.ts`, path].find(
    (candidate) => files.has(candidate),
  );
  assert.ok(found, `${from} imports ${spec}, which is not in the copy`);
  return found;
}

/** Runs the copy's own modules, without a network. */
function loaderFor(copy, env = {}) {
  const cache = new Map();
  const load = (path) => {
    if (cache.has(path)) return cache.get(path).exports;
    const loaded = { exports: {} };
    cache.set(path, loaded);
    const { outputText } = ts.transpileModule(copy.files.get(path), {
      fileName: path,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
      },
    });
    const requireFrom = (spec) => {
      const found = resolveIn(copy, spec, path);
      return found ? load(found) : require(spec);
    };
    compileFunction(
      outputText,
      ["exports", "require", "module", "process", "fetch"],
      { filename: path },
    )(loaded.exports, requireFrom, loaded, { env }, () => {
      throw new Error("no network in this test");
    });
    return loaded.exports;
  };
  return (name) => load(`${copy.base}lib/${name}.ts`);
}

/** A copy's first webinar: the starter words with a date, time and link. */
function firstWebinar(load, more = {}) {
  const { EVENT } = load("webinar-campaign/event");
  const model = load("webinar-campaign/manager-model");
  return {
    ...model.draftFromEvent(EVENT, {}),
    date: "2027-01-20",
    time: "14:00",
    zoomUrl: "https://us06web.zoom.us/j/1234567890",
    ...more,
  };
}

test("the settings file: the example is right, and a wrong value is named in plain words", () => {
  assert.deepEqual(siteProblems(EXAMPLE), []);
  assert.deepEqual(siteProblems(LONDON), []);
  assert.deepEqual(siteProblems(NEW_YORK), []);
  assert.deepEqual(siteProblems(INDIA), []);

  const wrong = {
    name: "O'Neill",
    tagline: "",
    address: "https://example.com/",
    otherHosts: ["https://example.com"],
    replyTo: "hello",
    logoUrl: "https://example.org/logo.png",
    offerPage: "course",
    offerName: "<b>",
    buyerTag: "Book Buyers",
    host: 7,
    timeZone: "Doha",
    timeZoneLabel: " AST",
    secondTimeZone: "IST",
    secondTimeZoneLabel: "${zone}",
    emailColours: { dark: "navy" },
    newsletter: "no",
  };
  for (const [key, value] of Object.entries(wrong)) {
    const problems = siteProblems({ ...EXAMPLE, [key]: value });
    assert.equal(problems.length, 1, `${key}: ${problems.join("; ")}`);
    assert.ok(problems[0].startsWith(`"${key}" `), problems[0]);
  }
  assert.match(
    siteProblems({ ...EXAMPLE, name: "O'Neill" })[0],
    /apostrophe as ’/,
  );
  for (const own of ["webinar", "webinar-buyers"]) {
    assert.equal(siteProblems({ ...EXAMPLE, buyerTag: own }).length, 1, own);
  }
  // The copied emails would refuse these two, so the tool says it first.
  for (const [key, value] of [
    ["address", "https://quiet-hour.vercel.app"],
    ["offerPage", "/join"],
    ["offerPage", "/membership/join"],
  ]) {
    const problems = siteProblems({ ...EXAMPLE, [key]: value });
    assert.equal(problems.length, 1, value);
    assert.ok(problems[0].startsWith(`"${key}" `), problems[0]);
  }
  assert.deepEqual(siteProblems({ ...EXAMPLE, offerPage: "/join-us" }), []);
  const missing = { ...EXAMPLE };
  delete missing.replyTo;
  assert.match(siteProblems(missing)[0], /^"replyTo" must be/);
  const short = { ...EXAMPLE };
  delete short.emailColours;
  delete short.newsletter;
  assert.deepEqual(siteProblems(short), []);
  assert.deepEqual(siteProblems({ ...EXAMPLE, nmae: "x" }), [
    '"nmae" is not a setting',
  ]);
  for (const nothing of [null, [], "x"]) {
    assert.equal(siteProblems(nothing).length, 1);
  }
});

for (const copy of COPIES) {
  const { site, base, files } = copy;

  test(`${site.name}: the copy is whole, valid, and holds nothing of Bouncing Forward's`, () => {
    assert.deepEqual(leftovers(files, site), []);
    const allowed = new Set([...PACKAGES, "next", "react", "react-dom"]);
    for (const [path, text] of files) {
      assert.ok(
        path.startsWith(`${base}app/`) ||
          path.startsWith(`${base}lib/webinar-campaign/`) ||
          path.startsWith(`${base}components/webinar/`) ||
          /^(docs|scripts|supabase\/sql)\//.test(path),
        path,
      );
      if (base === "" && !/^supabase\/|COPY-GUIDE\.md$/.test(path)) {
        assert.doesNotMatch(text, /\bsrc\/(?:app|lib|components)\//, path);
      }
      if (!isCode(path)) continue;
      const { diagnostics } = ts.transpileModule(text, {
        fileName: path,
        reportDiagnostics: true,
        compilerOptions: { jsx: ts.JsxEmit.Preserve },
      });
      assert.deepEqual(
        diagnostics.map((item) => item.messageText),
        [],
        path,
      );
      for (const { fileName } of ts.preProcessFile(text).importedFiles) {
        if (resolveIn(copy, fileName, path)) continue;
        const name = fileName.startsWith("@")
          ? fileName.split("/").slice(0, 2).join("/")
          : fileName.split("/")[0];
        assert.ok(
          fileName.startsWith("node:") || allowed.has(name),
          `${path} imports ${fileName}, which the guide doesn't list`,
        );
      }
    }
    for (const path of [
      "app/conversation/page.tsx",
      "app/conversation/join/route.ts",
      "app/conversation/calendar.ics/route.ts",
      "app/conversation/replay/page.tsx",
      "app/api/conversation/route.ts",
      "app/api/conversation/arrival/route.ts",
      "app/report/page.tsx",
      "app/report/webinar/page.tsx",
      "app/report/webinar/preview/page.tsx",
    ]) {
      assert.ok(files.has(base + path), path);
    }
    assert.ok(files.has("supabase/sql/004_webinar_manager.up.sql"));
    assert.ok(files.has("docs/WEBINAR-SYSTEM-COPY-GUIDE.md"));
    assert.ok(!files.has("docs/content/webinar-emails/README.md"));
  });

  test(`${site.name}: every time is its own time zone's, in winter and in summer`, () => {
    const load = loaderFor(copy);
    const { WEBINAR_ZONE, zoneOffset } = load("webinar-campaign/zone-offset");
    assert.equal(WEBINAR_ZONE, site.timeZone);
    const { sastInstant } = load("webinar-campaign/manager");
    const { toSettings } = load("webinar-campaign/manager-model");
    for (const [season, date] of [
      ["winter", "2027-01-20"],
      ["summer", "2027-07-20"],
    ]) {
      const offset = copy.offsets[season];
      assert.equal(zoneOffset(date, "14:00"), offset, season);
      const instant = new Date(`${date}T14:00:00${offset}`);
      assert.deepEqual(sastInstant(date, "14:00"), instant, season);
      const settings = toSettings(firstWebinar(load, { date }));
      assert.equal(
        settings.BF_WEBINAR_STARTS_AT,
        `${date}T14:00:00${offset}`,
        season,
      );
    }
    assert.equal(zoneOffset("soon", "14:00"), "+00:00");
  });

  test(`${site.name}: the first webinar's words, emails, calendar and addresses are its own`, () => {
    const load = loaderFor(copy, { NEXT_PUBLIC_SITE_URL: "" });
    const { EVENT } = load("webinar-campaign/event");
    const model = load("webinar-campaign/manager-model");
    const now = new Date("2026-12-20T09:00:00Z");
    // The file alone can't show a page: only publishing in the manager does.
    assert.equal(EVENT.approved, false);
    assert.equal(EVENT.page.eyebrow, `Free live webinar · ${site.name}`);
    assert.equal(EVENT.page.host, site.host);
    assert.equal(EVENT.offer.cta, `See the ${site.offerName} →`);
    assert.equal(EVENT.offer.href, site.offerPage);
    const draft = firstWebinar(load, {
      offerEndsDate: "2027-01-26",
      offerEndsTime: "20:00",
      offerCode: "Talk-10",
    });
    const checked = model.validateDraft(draft, now);
    assert.deepEqual(checked.problems ?? [], []);

    const event = model.toWebinarEvent(checked.draft);
    const settings = model.toSettings(checked.draft);
    const render = load("webinar-campaign/email-render");
    const result = render.renderEmails(event, settings, now);
    assert.deepEqual(result.problems ?? [], []);
    assert.deepEqual(
      result.emails.map((email) => email.id),
      ["01", "02", "03", "04", "05", "06", "07"],
    );
    const pages = new Set();
    for (const email of result.emails) {
      for (const [, address] of email.html.matchAll(/href="(https?:[^"]+)"/g)) {
        if (address.startsWith("https://fonts.googleapis.com/")) continue;
        const url = new URL(address);
        assert.equal(url.origin, site.address, `${email.id}: ${address}`);
        pages.add(url.pathname);
      }
      assert.ok(email.html.includes(site.logoUrl), `${email.id}: the logo`);
      assert.ok(
        email.html.includes(site.name.replaceAll("&", "&amp;")),
        `${email.id}: the name`,
      );
      if (site.name.includes("&")) {
        assert.ok(!email.html.includes(site.name), `${email.id}: a bare &`);
      }
      for (const colour of Object.values(site.emailColours ?? {})) {
        assert.ok(
          result.emails.some(({ html }) => html.includes(colour)),
          colour,
        );
      }
    }
    assert.deepEqual(
      [...pages].sort(),
      [
        "/",
        "/conversation/calendar.ics",
        "/conversation/join",
        "/conversation/replay",
        site.offerPage,
      ].sort(),
    );
    const sendAt = Object.fromEntries(
      result.emails.map((email) => [email.id, email.sendAt]),
    );
    const at = (text) => new Date(`${text}:00${copy.offsets.winter}`);
    assert.deepEqual(sendAt["02"], at("2027-01-19T14:00"));
    assert.deepEqual(sendAt["03"], at("2027-01-20T13:00"));
    assert.deepEqual(sendAt["05"], at("2027-01-21T09:00"));
    assert.deepEqual(sendAt["07"], at("2027-01-26T09:00"));

    // An email the owner wrote may lead to this website only.
    const own = (main) =>
      render.ownEmailProblems(
        "01",
        ownEmailHtml("01", { main }).replaceAll(
          "https://www.bouncing-forward.com",
          site.address,
        ),
        event,
      );
    assert.deepEqual(own(`${site.address}/conversation/join`), []);
    assert.notDeepEqual(own("https://elsewhere.example/conversation/join"), []);

    const { readCampaignConfig } = load("webinar-campaign/config");
    const { campaignFor } = load("webinar-campaign/campaign");
    const { buildIcs, icsFilename } = load("webinar-campaign/calendar");
    const { SITE_URL } = load("webinar-campaign/site");
    assert.equal(SITE_URL, site.address);
    const config = readCampaignConfig(settings, campaignFor(event));
    const { campaign } = config;
    const ics = buildIcs({
      campaign,
      session: campaign.sessions[0],
      siteUrl: SITE_URL,
      now,
    });
    assert.ok(
      ics.replaceAll("\r\n ", "").includes(`${site.address}/conversation/join`),
    );
    assert.doesNotMatch(ics, /bouncing/i);
    assert.doesNotMatch(
      icsFilename(campaign, campaign.sessions[0]),
      /bouncing/i,
    );

    const { isTrustedHost } = load("webinar-campaign/request-origin");
    const host = new URL(site.address).hostname;
    for (const name of [host, ...site.otherHosts]) {
      assert.ok(isTrustedHost(name), name);
    }
    assert.ok(!isTrustedHost("www.bouncing-forward.com"));

    const mail = load("webinar-campaign/mailchimp-manager");
    assert.equal(mail.SENDER_NAME, site.name);
    assert.equal(mail.REPLY_TO, site.replyTo);
    assert.deepEqual(campaign.definition.buyerTags, [site.buyerTag]);
    // Its own keys, so several websites can share one Upstash database.
    assert.doesNotMatch(
      files.get(`${base}lib/webinar-campaign/throttling.ts`),
      /`bf:wbn/,
    );
  });
}

test("the form promises a newsletter only where there is one", () => {
  for (const copy of COPIES) {
    const { COPY } = loaderFor(copy)("webinar-campaign/copy");
    assert.equal(
      COPY.seat.newsletter,
      copy.site.newsletter === false
        ? "We’ll email you about this webinar. Unsubscribe anytime."
        : "You’ll also receive our occasional newsletter. Unsubscribe anytime.",
    );
  }
  assert.ok(COPIES.some(({ site }) => site.newsletter === false));
  const without = { ...EXAMPLE };
  delete without.newsletter;
  assert.deepEqual([...filesFor(without)], [...filesFor(EXAMPLE)]);
});

test("a name that starts with The, or with a vowel, still reads right", () => {
  for (const [name, offerName] of [
    ["The Quiet Hour", "The Harbour Guide"],
    ["Hour of Calm", "Evening Course"],
    ["Unity Talks", "Evening Course"],
  ]) {
    const wrong = new RegExp(
      `\\bthe The\\b|\\ban? (?:${name}|${offerName})\\b`,
      "i",
    );
    const files = filesFor({ ...EXAMPLE, name, offerName });
    for (const [path, text] of files) assert.doesNotMatch(text, wrong, path);
    const emails = [...files].filter(([path]) => path.endsWith(".html"));
    assert.equal(emails.length, 7);
    for (const [path, text] of emails) {
      assert.ok(text.includes(`a webinar by ${name}`), path);
    }
  }
});

test("a copied file sends nobody to a tool or a skill that isn’t there", () => {
  for (const { base, files } of COPIES) {
    const event = files.get(`${base}lib/webinar-campaign/event.ts`);
    assert.match(
      event,
      /^\/\*\*\r?\n \* Only what a first webinar starts from\./,
    );
    assert.doesNotMatch(event, /skill|operator tool/);
    const words = files.get(`${base}lib/webinar-campaign/manager-copy.ts`);
    assert.doesNotMatch(words, /in Stripe:|with the operations tool for now/);
  }
});

test("a manager without a webinar sends the owner to section 6", () => {
  for (const { files, base } of COPIES) {
    const page = files.get(`${base}app/report/webinar/page.tsx`);
    assert.doesNotMatch(page, /BringInForm|SITE_SOURCE/);
    assert.match(page, /MANAGER_COPY\.start\.body/);
    const words = files.get(`${base}lib/webinar-campaign/manager-copy.ts`);
    assert.match(
      words,
      /There’s no webinar here yet\. Start the first one in section 6\./,
    );
    assert.match(words, /Its words are only examples: write your own/);
    assert.doesNotMatch(words, /only if the site already has a Zoom link/);
    assert.doesNotMatch(words, /copied from the site’s current webinar/);
  }
});

test("one of Bouncing Forward's own values in a copy is found", () => {
  for (const line of [
    "const a = 'Bouncing Forward';",
    "https://www.bouncing-forward.com/x",
    "at 14:00 SAST",
    "the BF page",
    "Heather Meyer",
    'tags: ["premium"]',
  ]) {
    assert.equal(
      leftovers(new Map([["x.ts", `ok\n${line}`]]), EXAMPLE).length,
      1,
      line,
    );
  }
  // Names only the code sees stay the same on every website.
  assert.deepEqual(
    leftovers(
      new Map([["x.ts", 'const K = "bf-wbn:tab"; time.sast;']]),
      EXAMPLE,
    ),
    [],
  );
});

test("the guide's list of colours is exactly what the pages use", () => {
  const css = readFileSync(new URL("src/app/globals.css", ROOT), "utf8");
  const named = [...css.matchAll(/--color-([a-z-]+):/g)].map(
    ([, name]) => name,
  );
  const { files } = COPIES[0];
  const text = [...files]
    .filter(([path]) => isCode(path))
    .map(([, code]) => code)
    .join("\n");
  const used = named.filter((name) =>
    new RegExp(
      `(?<![a-z-])(?:bg|text|border|border-[trblxy]|ring|ring-offset|outline|from|to|via|fill|stroke|divide|placeholder|accent|caret|decoration|shadow)-${name}(?![a-z-])`,
    ).test(text),
  );
  assert.deepEqual(used.sort(), [...COLOURS].sort());
});

// ── The command line ──────────────────────────────────────────────────────

function command(...argv) {
  const said = [];
  const code = run(argv, (line) => said.push(line));
  return { code, said: said.join("\n") };
}

/** A made-up website folder; removed when the test ends. */
function website(t, files) {
  const folder = mkdtempSync(join(tmpdir(), "copy-webinar-"));
  // Windows can hold a new file for a moment; then the clean-up tries again.
  t.after(() =>
    rmSync(folder, { recursive: true, force: true, maxRetries: 5 }),
  );
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
  return folder;
}

const READY = {
  "package.json": JSON.stringify({
    dependencies: {
      next: "16.0.1",
      react: "^19.1.0",
      ...Object.fromEntries(PACKAGES.map((name) => [name, "latest"])),
    },
    devDependencies: { typescript: "^5", tailwindcss: "^4" },
  }),
  "tsconfig.json": '{ "compilerOptions": { "paths": { "@/*": ["./src/*"] } } }',
  "src/app/globals.css": COLOURS.map((name) => `--color-${name}: red;`).join(
    "\n",
  ),
  "docs/webinar-site.json": JSON.stringify(EXAMPLE),
};

test("the command line explains itself and refuses what it can't use", (t) => {
  assert.deepEqual(command().code, 2);
  assert.match(command().said, /--to <folder>/);
  assert.equal(command("--help").code, 0);
  assert.equal(command("--sideways").code, 2);
  const example = command("--example");
  assert.equal(example.code, 0);
  assert.deepEqual(JSON.parse(example.said), EXAMPLE);

  assert.match(command("--to", ".").said, /this website itself/);
  const bare = website(t, { "index.html": "x" });
  assert.equal(command("--to", bare).code, 1);
  assert.match(command("--to", bare).said, /not a Next\.js website/);

  const unset = website(t, { "src/app/page.tsx": "x" });
  assert.equal(command("--to", unset).code, 1);
  assert.match(command("--to", unset).said, /no settings file at .*--example/s);
  const set = (text) =>
    writeFileSync(join(unset, "docs", "webinar-site.json"), text);
  mkdirSync(join(unset, "docs"));
  set("{");
  assert.match(command("--to", unset).said, /not valid JSON/);
  set(JSON.stringify({ ...EXAMPLE, timeZone: "Doha" }));
  const refused = command("--to", unset);
  assert.equal(refused.code, 1);
  assert.match(refused.said, /"timeZone" must be a time zone's full name/);
  assert.deepEqual(readdirSync(unset).sort(), ["docs", "src"]);
});

test("the command line looks first, copies once, and never overwrites by itself", (t) => {
  const folder = website(t, {
    ...READY,
    "src/app/page.tsx": "mine",
    "src/app/conversation/notes.txt": "my notes",
  });
  const total = filesFor(EXAMPLE).size;

  const look = command("--to", folder, "--check");
  assert.equal(look.code, 0);
  assert.match(
    look.said,
    new RegExp(`^${total} files: ${total} to add, 0 in the way`),
  );
  assert.doesNotMatch(look.said, /still needs/);
  assert.ok(!existsSync(join(folder, "src", "lib")), "nothing written");

  const first = command("--to", folder);
  assert.equal(first.code, 0, first.said);
  assert.match(first.said, new RegExp(`^Done: ${total} files added`));
  assert.match(
    first.said,
    /left as they are\):\n {2}src\/app\/conversation\/notes\.txt/,
  );
  for (const [path, text] of filesFor(EXAMPLE)) {
    assert.equal(readFileSync(join(folder, path), "utf8"), text, path);
  }
  assert.equal(readFileSync(join(folder, "src/app/page.tsx"), "utf8"), "mine");

  // Again: nothing to do, also when git gave the files Windows line ends.
  const page = join(folder, "src/app/conversation/page.tsx");
  const original = readFileSync(page, "utf8");
  writeFileSync(page, original.replaceAll("\n", "\r\n"));
  assert.match(
    command("--to", folder).said,
    /^Done: 0 files added, 0 replaced/,
  );

  writeFileSync(page, "changed by hand");
  rmSync(join(folder, "src/app/report/page.tsx"));
  const careful = command("--to", folder);
  assert.equal(careful.code, 1);
  assert.match(
    careful.said,
    /^Nothing was written[\s\S]*conversation\/page\.tsx/,
  );
  assert.ok(!existsSync(join(folder, "src/app/report/page.tsx")));
  const update = command("--to", folder, "--update");
  assert.equal(update.code, 0);
  assert.match(update.said, /^Done: 1 files added, 1 replaced/);
  assert.equal(readFileSync(page, "utf8"), original);

  // Before an update, every file it would replace is named.
  const paths = [...filesFor(EXAMPLE).keys()];
  for (const path of paths) writeFileSync(join(folder, path), "older");
  for (const argv of [["--check"], []]) {
    const lines = command("--to", folder, ...argv).said.split("\n");
    for (const path of paths) assert.ok(lines.includes(`  ${path}`), path);
  }
});

test("the command line also answers through a linked folder", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "copy-webinar-link-"));
  const link = join(folder, "clone");
  symlinkSync(fileURLToPath(ROOT), link, "junction");
  // The link leads to this repository, so nothing here is removed recursively.
  t.after(() => {
    unlinkSync(link);
    rmdirSync(folder);
  });
  const said = execFileSync(
    process.execPath,
    [join(link, "scripts", "copy-webinar-system.mjs"), "--example"],
    { encoding: "utf8" },
  );
  assert.deepEqual(JSON.parse(said), EXAMPLE);
});

test("the command line says what a website still needs", (t) => {
  const ready = website(t, READY);
  assert.deepEqual(websiteNeeds(ready, "src/"), []);
  const old = website(t, {
    "package.json": JSON.stringify({
      dependencies: { next: "^14.2.0", react: "^18", clsx: "2" },
      devDependencies: { tailwindcss: "^3.4" },
    }),
    "app/page.tsx": "x",
    "tsconfig.json":
      '{ "compilerOptions": { "paths": { "@/*": ["./src/*"] } } }',
    "app/globals.css": "--color-background: white;",
  });
  const needs = websiteNeeds(old, "").join("\n");
  assert.match(needs, /Next\.js 15 or later \(this one has \^14\.2\.0\)/);
  assert.match(needs, /React 19 or later/);
  assert.match(needs, /^TypeScript$/m);
  assert.match(needs, /Tailwind CSS 4/);
  assert.match(needs, /packages: tailwind-merge lucide-react framer-motion/);
  assert.match(needs, /"@\/\*" leading to "\.\/\*"/);
  assert.match(needs, /colours in its CSS: foreground, card/);
  assert.deepEqual(websiteNeeds(website(t, {}), ""), [
    "a package.json that can be read",
  ]);
});
