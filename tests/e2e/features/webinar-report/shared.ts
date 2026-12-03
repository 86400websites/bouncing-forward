import { readFileSync } from "node:fs";
import path from "node:path";
import {
  devices,
  type APIResponse,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
  type Request,
  type Response as PageResponse,
  type TestInfo,
} from "@playwright/test";
import { fillQuietly } from "../../harness/auth";
import {
  admitContext,
  admitRequestContext,
  expect,
  sameOriginApi,
  test,
  type SameOriginApi,
} from "../../harness/fixtures";
import { decodeEntities } from "../../harness/pages";
import { preflightRecord } from "../../harness/run-record";
import { TEST_SUPABASE_REF, type ResolvedTarget } from "../../harness/target";
import { testAdmin } from "../../harness/test-supabase";
import {
  EVENT,
  LANDING_PATH,
  LIMITER_SETTINGS,
  deploymentFacts,
  providerHalfUnavailable,
} from "../webinar-campaign/shared";
import { reportPasswordRefusal } from "./guards";

/**
 * Shared pieces of the webinar-report specs: docs/FEATURE-LIST.md section H,
 * lines WB-017…WB-024 (sprint W2), approved by the owner on 1 December 2026
 * (docs/test-reports/2026-12-01-w2-feature-lines.md). The campaign's own
 * pieces — its state, the event, the seat form and the sign-up address —
 * come from ../webinar-campaign/shared.ts, so the two folders never drift.
 *
 * Words: every report string is read from the approved copy file
 * docs/content/page-copy/webinar-report.md (STATUS: APPROVED). The four
 * strings changed on 2 December 2026 for accuracy are PROPOSED until the
 * owner approves them; reportCopy() refuses them, so no spec asserts words
 * the owner has not approved.
 *
 * States, read from the deployment itself and never assumed:
 * - the campaign's (GET /conversation, through the W1 module);
 * - counting (BF_REPORT_COLLECT): a POST to the arrival address from another
 *   site's page answers 404 while counting is off, 503 while it is switched
 *   on but misconfigured, and 403 while it is on — all before the limiter or
 *   the store, so the probe writes nothing;
 * - the report: GET /report shows "The report is switched off." or the
 *   password form.
 * A line whose own condition the deployment does not meet is skipped as
 * "N/A per approved WB-…", naming the state. A report that is switched off
 * on a Preview is a FAIL naming the settings (the gate needs it on); on a
 * local fixture build it is skipped with the reason.
 *
 * TEST-DB lines (WB-017, WB-019, WB-023) run only on a verified Preview whose
 * report store is the TEST Supabase project: the preflight verified the
 * Preview (environment, commit, project), and before anything is written
 * or deleted the signed-in report's own "Data from …" line must name
 * exactly the TEST project's host. On a local build they are skipped with
 * that reason; nothing here ever runs against Production (the fixtures
 * refuse every spec that is not tagged @morning there).
 *
 * The report password is the harness variable E2E_REPORT_PASSWORD (the
 * Preview's BF_REPORT_PASSWORD), typed through fillQuietly and never
 * printed. It is sent only to a Preview whose project, environment and
 * commit the preflight also confirmed through Vercel's own API, before any
 * secret was sent (VERCEL_TOKEN / VERCEL_PROJECT_ID; W2 sprint, step 9), and
 * only when PLAYWRIGHT_BASE_URL is that deployment's own address, never a
 * branch alias that can be moved (guards.ts); the page it is typed into must
 * be on that address. A session made once is kept in this worker's memory —
 * never on disk — and reused by the later
 * lines, because every password attempt counts against the report's
 * per-address window (10 per 15 minutes): WB-021's limit probe uses the rest
 * of it, so it runs last.
 *
 * Counted visits: a Playwright browser reports navigator.webdriver, so the
 * page counts it only with the Preview opt-in localStorage
 * "bf-e2e-count-visits" = "1" (optInToCounting). Real visits are sent only
 * by the TEST-DB lines; every other spec holds or fails the page's arrival
 * requests inside the browser, so nothing reaches the store. Each stored
 * visit is noted in this worker's memory (expectVisitStored), so WB-023 can
 * tell whether every row of a period is the run's own before it resets it.
 *
 * Shared audience: no spec here makes a live sign-up — the run's one live
 * sign-up stays WB-004's. Every sign-up request carries an address the
 * server refuses, or never leaves the browser.
 */

// ── Addresses and fixed values ───────────────────────────────────────────

export const REPORT_PATH = "/report";
export const START_AGAIN_PATH = "/report/start-again";
export const LOGIN_PATH = "/report/login";
export const LOGOUT_PATH = "/report/logout";
export const RESET_PATH = "/report/reset";
export const ARRIVAL_PATH = "/api/conversation/arrival";
/** The report's session cookie (HttpOnly, Secure, scoped to /report). */
export const SESSION_COOKIE = "bf_report_session";
/** The Preview e2e opt-in: a WebDriver browser with this set to "1" counts. */
export const COUNT_OPT_IN_KEY = "bf-e2e-count-visits";
/** Another site's page: a reserved name that is never this site. */
export const FOREIGN_ORIGIN = "https://launch-gate.invalid";
/** A fixed wrong password (the real one never appears in a spec). */
export const WRONG_PASSWORD = "launch-gate-not-the-report-password";
/** The only report store a TEST-DB line may write to or delete from. */
export const TEST_STORE_HOST = `${TEST_SUPABASE_REF}.supabase.co`;
/** A link-preview robot from the counter's list (Facebook's fetcher). */
export const ROBOT_AGENT =
  "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)";
/** The report's settings, by name only. */
export const REPORT_SETTINGS =
  "BF_REPORT_PASSWORD, BF_REPORT_SECRET, NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY";
/** The harness variable holding the Preview's BF_REPORT_PASSWORD. */
export const REPORT_PASSWORD_VARIABLE = "E2E_REPORT_PASSWORD";
/** After a page's load: long enough for the counter's effect to have run. */
export const SETTLE_MS = 3000;

// ── The approved rows and tracked links ─────────────────────────────────

/** The report's eight rows, in display order (SPEC W2 §1). */
export const SOURCE_KEYS = [
  "linkedin",
  "instagram",
  "facebook",
  "whatsapp",
  "newsletter",
  "meta_ads",
  "linkedin_ads",
  "other",
] as const;
export type SourceKey = (typeof SOURCE_KEYS)[number];

export type TrackedLink = {
  readonly key: Exclude<SourceKey, "other">;
  readonly utmSource: string;
  readonly utmMedium: string;
};

/**
 * The seven tracked links as approved (W2 sprint prompt, step 2): LinkedIn
 * linkedin/social, Instagram instagram/social, Facebook facebook/social,
 * WhatsApp whatsapp/social, Email newsletter newsletter/email, Instagram &
 * Facebook ads meta/paid, LinkedIn ads linkedin/paid.
 */
export const TRACKED_LINKS: readonly TrackedLink[] = [
  { key: "linkedin", utmSource: "linkedin", utmMedium: "social" },
  { key: "instagram", utmSource: "instagram", utmMedium: "social" },
  { key: "facebook", utmSource: "facebook", utmMedium: "social" },
  { key: "whatsapp", utmSource: "whatsapp", utmMedium: "social" },
  { key: "newsletter", utmSource: "newsletter", utmMedium: "email" },
  { key: "meta_ads", utmSource: "meta", utmMedium: "paid" },
  { key: "linkedin_ads", utmSource: "linkedin", utmMedium: "paid" },
];

export function trackedLink(key: TrackedLink["key"]): TrackedLink {
  const link = TRACKED_LINKS.find((candidate) => candidate.key === key);
  if (!link) throw new Error(`[launch-gate] No tracked link for "${key}".`);
  return link;
}

/** The query every tracked link carries: `?utm_source=…&utm_medium=…`. */
export function trackedQuery(link: TrackedLink): string {
  return `?utm_source=${link.utmSource}&utm_medium=${link.utmMedium}`;
}

/** A tracked link on THIS deployment: the landing page's path and query. */
export function trackedPath(link: TrackedLink): string {
  return `${LANDING_PATH}${trackedQuery(link)}`;
}

/** The sessionStorage key where the counter keeps the tab's source key. */
export function tabSourceKey(): string {
  return `bf-wbn:${EVENT.id}:src`;
}

// ── The approved words ───────────────────────────────────────────────────

const COPY_FILE = path.join(
  process.cwd(),
  "docs",
  "content",
  "page-copy",
  "webinar-report.md",
);

/**
 * Strings changed on 2 December 2026 for accuracy and PROPOSED until the
 * owner approves them (the copy file's header). Never asserted.
 */
export const PROPOSED_COPY_KEYS: readonly string[] = [
  "counting.on",
  "counting.off",
  "loadFailed.body",
  "startAgainNotices.failed",
];

let copyEntries: Map<string, string> | null = null;

/**
 * Parses the copy file once: `#### group.key` headings, each followed by
 * "> " lines (one string; several lines join with "\n"). Refuses a file that
 * is not approved.
 */
function approvedReportCopy(): Map<string, string> {
  if (copyEntries) return copyEntries;
  const text = readFileSync(COPY_FILE, "utf8").replace(/\r\n?/g, "\n");
  if (!text.includes("**STATUS: APPROVED")) {
    throw new Error(
      "[launch-gate] docs/content/page-copy/webinar-report.md is not marked APPROVED — the specs only test approved words.",
    );
  }
  const entries = new Map<string, string>();
  let key: string | null = null;
  let quote: string[] = [];
  const flush = () => {
    if (key && quote.length > 0) entries.set(key, quote.join("\n"));
    quote = [];
  };
  for (const line of text.split("\n")) {
    const heading = /^#{2,6}\s+(.+?)\s*$/.exec(line);
    if (heading) {
      flush();
      key = /^[a-z][A-Za-z]*\.[A-Za-z_]+$/.test(heading[1]) ? heading[1] : null;
      continue;
    }
    if (!key) continue;
    if (line.startsWith("> ")) quote.push(line.slice(2));
    else if (line === ">") quote.push("");
  }
  flush();
  copyEntries = entries;
  return entries;
}

/** One approved report string, e.g. reportCopy("signIn.heading"). */
export function reportCopy(key: string): string {
  if (PROPOSED_COPY_KEYS.includes(key)) {
    throw new Error(
      `[launch-gate] "${key}" in docs/content/page-copy/webinar-report.md is PROPOSED (changed on 2 December 2026, awaiting the owner's approval): the specs never assert it.`,
    );
  }
  const value = approvedReportCopy().get(key);
  if (typeof value !== "string") {
    throw new Error(
      `[launch-gate] docs/content/page-copy/webinar-report.md has no approved string "${key}".`,
    );
  }
  return value;
}

/** A row's approved label, e.g. "Instagram & Facebook ads". */
export function rowLabel(key: SourceKey): string {
  return reportCopy(`rows.${key}`);
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** The approved "Data from {host}" line as a pattern capturing the host. */
function dataFromPattern(): RegExp {
  const [before, after = ""] = reportCopy("actions.dataFrom").split("{host}");
  return new RegExp(`^${escapeRegExp(before)}(\\S+)${escapeRegExp(after)}$`);
}

// ── Numbers as the report shows them ────────────────────────────────────

const COUNT_FORMAT = new Intl.NumberFormat("en-GB", {
  maximumFractionDigits: 0,
});

/** A count as the report shows it: "1,204". */
export function formatCount(value: number): string {
  return COUNT_FORMAT.format(value);
}

/** round(100 × registrations ÷ visits) + "%", or "—" with no visits (WB-021). */
export function expectedConversion(
  registrations: number,
  visits: number,
): string {
  return visits > 0 ? `${Math.round((100 * registrations) / visits)}%` : "—";
}

function parseCount(text: string, label: string): number {
  const value = text.trim();
  expect(
    /^\d{1,3}(?:,\d{3})*$/.test(value),
    `${label}: "${value}" is not a count`,
  ).toBe(true);
  return Number(value.replace(/,/g, ""));
}

export type Counts = {
  readonly visits: number;
  readonly registrations: number;
  /** What the conversion cell shows ("50%", or "—" with no visits). */
  readonly conversion: string;
  /** Its words for screen readers when it shows "—"; null otherwise. */
  readonly spoken: string | null;
};

export type ReportNumbers = {
  readonly rows: ReadonlyMap<SourceKey, Counts>;
  readonly total: Counts;
  readonly headline: Counts;
};

type CellText = { text: string; shown: string | null; spoken: string | null };

function countsFrom(cells: CellText[], label: string): Counts {
  expect(cells.length, `${label}: three values`).toBe(3);
  const [visits, registrations, conversion] = cells;
  return {
    visits: parseCount(visits.text, `${label} visits`),
    registrations: parseCount(registrations.text, `${label} registered`),
    conversion: conversion.shown ?? conversion.text,
    spoken: conversion.spoken,
  };
}

/** One row's counts; a plain failure when the row is missing. */
export function countsFor(numbers: ReportNumbers, key: SourceKey): Counts {
  const counts = numbers.rows.get(key);
  if (!counts) {
    throw new Error(`[launch-gate] The report shows no row for "${key}".`);
  }
  return counts;
}

/**
 * The signed-in report's numbers: the three headline values, the eight
 * rows (labels and order checked against the approved copy) and the total.
 * Parses only; expectConsistentNumbers() checks the arithmetic.
 */
export async function readReportNumbers(page: Page): Promise<ReportNumbers> {
  const main = page.getByRole("main");
  const table = main.getByRole("table", {
    name: reportCopy("table.caption"),
    exact: true,
  });
  await expect(table, "the report's table").toHaveCount(1);
  const read = await table.evaluate((element) => {
    const cell = (td: Element) => ({
      text: (td.textContent ?? "").trim(),
      shown:
        td.querySelector('[aria-hidden="true"]')?.textContent?.trim() ?? null,
      spoken: td.querySelector(".sr-only")?.textContent?.trim() ?? null,
    });
    const row = (tr: Element) => ({
      header: (tr.querySelector("th")?.textContent ?? "").trim(),
      cells: Array.from(tr.querySelectorAll("td")).map(cell),
    });
    return {
      columns: Array.from(element.querySelectorAll("thead th")).map((th) =>
        (th.textContent ?? "").trim(),
      ),
      body: Array.from(element.querySelectorAll("tbody tr")).map(row),
      foot: Array.from(element.querySelectorAll("tfoot tr")).map(row),
    };
  });
  expect(read.columns, "the table's columns").toEqual([
    reportCopy("table.platform"),
    reportCopy("table.visits"),
    reportCopy("table.registered"),
    reportCopy("table.conversion"),
  ]);
  expect(
    read.body.map((row) => row.header),
    "the eight platform rows, in the approved order",
  ).toEqual(SOURCE_KEYS.map((key) => rowLabel(key)));
  expect(
    read.foot.map((row) => row.header),
    "one total row",
  ).toEqual([reportCopy("table.total")]);
  const rows = new Map<SourceKey, Counts>();
  SOURCE_KEYS.forEach((key, index) => {
    rows.set(key, countsFrom(read.body[index].cells, rowLabel(key)));
  });
  const total = countsFrom(read.foot[0].cells, reportCopy("table.total"));

  const list = main.locator("dl");
  await expect(list, "the three headline values").toHaveCount(1);
  const pairs = await list.evaluate((element) =>
    Array.from(element.querySelectorAll("dt")).map((dt) => {
      const dd = dt.nextElementSibling;
      return {
        label: (dt.textContent ?? "").trim(),
        cell: {
          text: (dd?.textContent ?? "").trim(),
          shown:
            dd?.querySelector('[aria-hidden="true"]')?.textContent?.trim() ??
            null,
          spoken: dd?.querySelector(".sr-only")?.textContent?.trim() ?? null,
        },
      };
    }),
  );
  expect(
    pairs.map((pair) => pair.label),
    "the headline values: Visits, Registered, Conversion",
  ).toEqual([
    reportCopy("summary.visits"),
    reportCopy("summary.registered"),
    reportCopy("summary.conversion"),
  ]);
  const headline = countsFrom(
    pairs.map((pair) => pair.cell),
    "the headline",
  );
  return { rows, total, headline };
}

/**
 * The arithmetic the approved line asks for: each conversion is
 * round(100 × registered ÷ visits) + "%" or "—" with no visits (with words
 * for screen readers), the total is the sum of the rows with its own
 * conversion, and the headline values are the total's.
 */
export function expectConsistentNumbers(numbers: ReportNumbers): void {
  const check = (counts: Counts, label: string) => {
    expect(counts.conversion, `${label}: conversion`).toBe(
      expectedConversion(counts.registrations, counts.visits),
    );
    expect(
      counts.spoken,
      `${label}: the words a screen reader hears for "—"`,
    ).toBe(counts.visits === 0 ? reportCopy("table.noVisits") : null);
  };
  let visits = 0;
  let registrations = 0;
  for (const key of SOURCE_KEYS) {
    const counts = countsFor(numbers, key);
    check(counts, rowLabel(key));
    visits += counts.visits;
    registrations += counts.registrations;
  }
  expect(
    {
      visits: numbers.total.visits,
      registrations: numbers.total.registrations,
    },
    "the total adds up the eight rows",
  ).toEqual({ visits, registrations });
  check(numbers.total, reportCopy("table.total"));
  expect(numbers.headline, "the headline values are the total's").toEqual(
    numbers.total,
  );
}

/** The seven copy-ready links as /report lists them. */
export async function readTrackedLinks(
  page: Page,
): Promise<{ label: string; url: string }[]> {
  const section = page.getByRole("main").getByRole("region", {
    name: reportCopy("links.heading"),
    exact: true,
  });
  await expect(section, "the tracked links").toHaveCount(1);
  return section.locator("li").evaluateAll((items) =>
    items.map((item) => ({
      label: (item.querySelector('[id$="-label"]')?.textContent ?? "").trim(),
      url: (item.querySelector('[id$="-url"]')?.textContent ?? "").trim(),
    })),
  );
}

// ── Page states and checks ───────────────────────────────────────────────

export function signInForm(page: Page): Locator {
  return page.getByRole("main").locator(`form[action="${LOGIN_PATH}"]`);
}

export function signOutForm(page: Page): Locator {
  return page.getByRole("main").locator(`form[action="${LOGOUT_PATH}"]`);
}

/** No count of any kind on the page: no table and no headline values. */
export async function expectNoCounts(page: Page, label: string): Promise<void> {
  const main = page.getByRole("main");
  await expect(
    main.getByRole("table"),
    `${label}: a table of numbers`,
  ).toHaveCount(0);
  await expect(main.locator("dl"), `${label}: headline values`).toHaveCount(0);
}

/** Nothing of the signed-in report: no count, no database, no links, no controls. */
export async function expectNoNumbers(
  page: Page,
  label: string,
): Promise<void> {
  const main = page.getByRole("main");
  await expectNoCounts(page, label);
  await expect(
    main.getByText(dataFromPattern()),
    `${label}: the database line`,
  ).toHaveCount(0);
  await expect(
    main.getByRole("region", {
      name: reportCopy("links.heading"),
      exact: true,
    }),
    `${label}: the tracked links`,
  ).toHaveCount(0);
  await expect(signOutForm(page), `${label}: a signed-in control`).toHaveCount(
    0,
  );
}

/** The signed-out view: the password form and nothing else of the report. */
export async function expectSignInOnly(
  page: Page,
  label: string,
): Promise<void> {
  const main = page.getByRole("main");
  await expect(
    main.getByRole("heading", { level: 1 }),
    `${label}: the heading`,
  ).toHaveText(reportCopy("signIn.heading"));
  const form = signInForm(page);
  await expect(form, `${label}: the password form`).toHaveCount(1);
  await expect(
    form.getByLabel(reportCopy("signIn.password"), { exact: true }),
    `${label}: the password field`,
  ).toHaveAttribute("type", "password");
  await expect(
    form.getByRole("button", {
      name: reportCopy("signIn.submit"),
      exact: true,
    }),
    `${label}: the sign-in button`,
  ).toBeVisible();
  await expectNoNumbers(page, label);
}

/** Every robots instruction on the page says noindex (there is at least one). */
export async function expectNoindex(page: Page, label: string): Promise<void> {
  const contents = await page
    .locator('meta[name="robots"]')
    .evaluateAll((metas) =>
      metas.map((meta) => meta.getAttribute("content") ?? ""),
    );
  expect(contents.length, `${label}: a robots instruction`).toBeGreaterThan(0);
  for (const content of contents) {
    expect(content, `${label}: robots`).toContain("noindex");
  }
}

/** The handlers' answers: private, uncached and not indexed. */
export function expectPrivateAnswer(res: APIResponse, label: string): void {
  const cache = res.headers()["cache-control"] ?? "";
  expect(cache, `${label}: Cache-Control`).toContain("private");
  expect(cache, `${label}: Cache-Control`).toContain("no-store");
  expect(
    res.headers()["x-robots-tag"] ?? "",
    `${label}: X-Robots-Tag`,
  ).toContain("noindex");
}

/** A 303 to a fixed address, with no session cookie set. */
export function expectSeeOther(
  res: APIResponse,
  location: string,
  label: string,
): void {
  expect(res.status(), `${label}: status`).toBe(303);
  expect(
    res.headers()["location"],
    `${label}: where it sends the browser`,
  ).toBe(location);
  expectPrivateAnswer(res, label);
}

/** A handler's plain-text refusal with its approved words. */
export async function expectPlainRefusal(
  res: APIResponse,
  status: number,
  copyKey: string,
  label: string,
): Promise<void> {
  expect(res.status(), `${label}: status`).toBe(status);
  expectPrivateAnswer(res, label);
  expect(res.headers()["content-type"] ?? "", `${label}: plain text`).toContain(
    "text/plain",
  );
  expect(await res.text(), `${label}: the answer`).toBe(reportCopy(copyKey));
}

/**
 * GET /report/start-again for someone it does not admit: back to /report
 * (a redirect, or a streamed one), with no number in the answer.
 */
export async function expectRedirectToReport(
  res: APIResponse,
  origin: string,
  label: string,
): Promise<void> {
  const status = res.status();
  const body = await res.text();
  expect(
    body.includes(reportCopy("table.caption")),
    `${label}: the answer carries the report's table`,
  ).toBe(false);
  if (status >= 300 && status < 400) {
    const to = new URL(res.headers()["location"] ?? "", `${origin}/`);
    expect(to.origin, `${label}: stays on the site`).toBe(origin);
    expect(to.pathname + to.search, `${label}: back to the report`).toBe(
      REPORT_PATH,
    );
    return;
  }
  expect(status, `${label}: a redirect (or a streamed one)`).toBe(200);
  expect(
    /NEXT_REDIRECT;[a-z]+;\/report;/.test(body) || body.includes("url=/report"),
    `${label}: the streamed answer sends the browser back to /report`,
  ).toBe(true);
}

/** The report's state for a visitor (GET /report, no cookie). */
export type ReportState = "off" | "on";

const REPORT_TEXT: Record<ReportState, string> = {
  off: "switched off (/report says “The report is switched off.”: a report setting is missing or too weak)",
  on: "switched on (/report asks for the report password)",
};

export async function readReportState(
  api: SameOriginApi,
): Promise<{ state: ReportState; evidence: string }> {
  const res = await api.get(REPORT_PATH);
  expect(res.status(), "GET /report").toBe(200);
  const html = decodeEntities(await res.text());
  let state: ReportState | null = null;
  if (html.includes(`action="${LOGIN_PATH}"`)) state = "on";
  else if (html.includes(reportCopy("off.heading"))) state = "off";
  if (state === null) {
    throw new Error(
      "[launch-gate] GET /report answered 200 but shows neither the switched-off notice nor the password form.",
    );
  }
  return { state, evidence: `${state} — ${REPORT_TEXT[state]}` };
}

/** The report switched on is needed: a FAIL on a Preview, a skip locally. */
export function reportUnavailable(target: ResolvedTarget, what: string): never {
  if (target.mode === "local") {
    test.skip(
      true,
      `Not run on this local build: ${what} needs the report switched on (${REPORT_SETTINGS}), which this fixture build does not have (a local run is harness validation, never a Preview pass).`,
    );
  }
  throw new Error(
    `[launch-gate] ${what} cannot be proven: /report says “The report is switched off.” on this Preview. Set ${REPORT_SETTINGS} for the Preview environment and redeploy.`,
  );
}

export async function requireReportOn(
  api: SameOriginApi,
  target: ResolvedTarget,
  testInfo: TestInfo,
  what: string,
): Promise<void> {
  const { state, evidence } = await readReportState(api);
  testInfo.annotations.push({ type: "report-state", description: evidence });
  if (state !== "on") reportUnavailable(target, what);
}

/** TEST-DB lines: a verified Preview only; a plain skip anywhere else. */
export function requireTestDbTarget(target: ResolvedTarget, id: string): void {
  if (target.mode === "preview") return;
  test.skip(
    true,
    `Not run on this ${target.mode} target: ${id} is a TEST-DB line — it runs only on a verified Preview whose report store is the TEST Supabase project (${TEST_STORE_HOST}), never Production (a local run is harness validation, never a Preview pass).`,
  );
}

// ── Counting (BF_REPORT_COLLECT) ────────────────────────────────────────

export type CollectionState = "off" | "misconfigured" | "on";

const COLLECTION_TEXT: Record<CollectionState, string> = {
  off: "switched off (BF_REPORT_COLLECT is not on: the arrival address answers 404)",
  misconfigured:
    "switched on but refused (BF_REPORT_COLLECT is on while BF_REPORT_SECRET or the store settings are missing or too weak: nothing is recorded and the arrival address answers 503)",
  on: "switched on (BF_REPORT_COLLECT, BF_REPORT_SECRET and the store settings are usable)",
};

/** POST /api/conversation/arrival as this site's page would (Origin = target). */
export async function postArrival(
  api: SameOriginApi,
  body: unknown,
  options: {
    origin?: string | null;
    headers?: Readonly<Record<string, string>>;
  } = {},
): Promise<APIResponse> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    ...options.headers,
  };
  const origin = options.origin === undefined ? api.origin : options.origin;
  if (origin !== null) headers.origin = origin;
  const data = typeof body === "string" ? body : JSON.stringify(body);
  return api.post(ARRIVAL_PATH, { data, headers });
}

/**
 * One answer of the arrival address: its status, uncached, and either no
 * body (204) or exactly `{ ok: false, code }`.
 */
export async function expectArrivalAnswer(
  res: APIResponse,
  expected: { status: number; code?: string },
  label: string,
): Promise<void> {
  expect(res.status(), `${label}: status`).toBe(expected.status);
  expect(
    res.headers()["cache-control"] ?? "",
    `${label}: Cache-Control`,
  ).toContain("no-store");
  const text = await res.text();
  if (expected.code === undefined) {
    expect(text, `${label}: no body`).toBe("");
    return;
  }
  expect(res.headers()["content-type"] ?? "", `${label}: JSON`).toContain(
    "application/json",
  );
  expect(JSON.parse(text) as unknown, `${label}: the answer`).toEqual({
    ok: false,
    code: expected.code,
  });
}

/**
 * Whether counting is on, read from the arrival address with a request from
 * another site's page: 404 off, 503 misconfigured, 403 on — every answer
 * comes before the limiter and the store. Call it only once the campaign
 * reads open or closed (a dormant campaign answers 404 too, an invalid one
 * 503).
 */
export async function readCollectionState(
  api: SameOriginApi,
): Promise<{ state: CollectionState; evidence: string }> {
  const label = "POST /api/conversation/arrival from another site's page";
  const res = await postArrival(
    api,
    { source: "other" },
    {
      origin: FOREIGN_ORIGIN,
    },
  );
  let state: CollectionState;
  switch (res.status()) {
    case 404:
      await expectArrivalAnswer(res, { status: 404, code: "not_found" }, label);
      state = "off";
      break;
    case 503:
      await expectArrivalAnswer(
        res,
        { status: 503, code: "not_configured" },
        label,
      );
      state = "misconfigured";
      break;
    case 403:
      await expectArrivalAnswer(res, { status: 403, code: "forbidden" }, label);
      state = "on";
      break;
    default:
      throw new Error(
        `[launch-gate] ${label} answered ${res.status()}: expected 404 (counting off), 503 (switched on but misconfigured) or 403 (counting on; a foreign page is refused).`,
      );
  }
  return { state, evidence: `${state} — ${COLLECTION_TEXT[state]}` };
}

/**
 * Reads counting's state, records it, and skips the test as "N/A per
 * approved <id>" when the line's own condition is not met.
 */
export async function requireCollection(
  api: SameOriginApi,
  target: ResolvedTarget,
  testInfo: TestInfo,
  id: string,
  wanted: CollectionState,
  condition: string,
): Promise<void> {
  const { state, evidence } = await readCollectionState(api);
  testInfo.annotations.push({
    type: "collection-state",
    description: evidence,
  });
  let hint = "";
  if (target.mode === "preview" && wanted === "on") {
    hint =
      " If this Preview was meant to count visits, set BF_REPORT_COLLECT=on (with BF_REPORT_SECRET and the store settings) for its environment and redeploy: treat that as a FAIL.";
  } else if (target.mode === "preview") {
    hint =
      " It runs on a deployment without BF_REPORT_COLLECT=on (the unit suite proves it with the setting off).";
  }
  test.skip(
    state !== wanted,
    `N/A per approved ${id}: ${condition}; on this deployment counting is ${COLLECTION_TEXT[state]}.${hint}`,
  );
}

// ── The page's arrival requests ─────────────────────────────────────────

export function isArrivalPost(
  request: Request,
  target: ResolvedTarget,
): boolean {
  return (
    request.method() === "POST" &&
    request.url() === `${target.origin}${ARRIVAL_PATH}`
  );
}

/** Collects every arrival POST any page of the context sends. */
export function watchArrivals(
  context: BrowserContext,
  target: ResolvedTarget,
): Request[] {
  const sent: Request[] = [];
  context.on("request", (request) => {
    if (isArrivalPost(request, target)) sent.push(request);
  });
  return sent;
}

/** The key an arrival POST carries; only the key may leave the browser. */
export function sourceSent(request: Request, label: string): string {
  const body = request.postDataJSON() as unknown;
  expect(
    typeof body === "object" && body !== null && !Array.isArray(body),
    `${label}: the arrival body is one JSON object`,
  ).toBe(true);
  const fields = body as Record<string, unknown>;
  expect(
    Object.keys(fields),
    `${label}: only the source key leaves the browser`,
  ).toEqual(["source"]);
  return String(fields.source);
}

const ARRIVAL_GLOB = `**${ARRIVAL_PATH}`;

/**
 * Answers the context's arrival POSTs inside the browser with the endpoint's
 * documented 204: they never reach the target, so nothing is stored.
 */
export async function holdArrivalsInBrowser(
  context: BrowserContext,
): Promise<{ held: () => number }> {
  let held = 0;
  await context.route(ARRIVAL_GLOB, async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    held += 1;
    return route.fulfill({
      status: 204,
      headers: { "cache-control": "no-store" },
      body: "",
    });
  });
  return { held: () => held };
}

/** Fails the context's arrival POSTs inside the browser (a blocked counter). */
export async function failArrivalsInBrowser(
  context: BrowserContext,
): Promise<{ failed: () => number }> {
  let failed = 0;
  await context.route(ARRIVAL_GLOB, async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    failed += 1;
    return route.abort("failed");
  });
  return { failed: () => failed };
}

/** The Preview e2e opt-in, set before any page script runs. */
export async function optInToCounting(context: BrowserContext): Promise<void> {
  await context.addInitScript((key: string) => {
    try {
      window.localStorage.setItem(key, "1");
    } catch {
      // Storage blocked (or an opaque page): the counter then counts nothing.
    }
  }, COUNT_OPT_IN_KEY);
}

/**
 * Waits until the page's counter has run — it always stores the tab's key
 * for the seat form, sending or not — then a short grace for any request it
 * would send right after.
 */
export async function waitForCounter(page: Page, label: string): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate(
          (key) => window.sessionStorage.getItem(key),
          tabSourceKey(),
        ),
      {
        message: `${label}: the page's counter never ran (it stores the tab's key for the seat form)`,
        timeout: 20_000,
      },
    )
    .not.toBeNull();
  await page.waitForTimeout(1500);
}

/** load, then SETTLE_MS: room for a request the page would send. */
export async function settle(page: Page): Promise<void> {
  await page.waitForLoadState("load");
  await page.waitForTimeout(SETTLE_MS);
}

/**
 * A browser context like the project's own (Desktop Chrome, or a 390 px
 * Pixel 5), admitted to the target the same way as the fixtures'.
 */
export async function newDeviceContext(
  browser: Browser,
  target: ResolvedTarget,
  isMobile: boolean,
  options: Parameters<Browser["newContext"]>[0] = {},
): Promise<BrowserContext> {
  const device = isMobile
    ? { ...devices["Pixel 5"], viewport: { width: 390, height: 844 } }
    : { ...devices["Desktop Chrome"] };
  const context = await browser.newContext({
    ...device,
    baseURL: target.origin,
    locale: "en-US",
    ...options,
  });
  await admitContext(context, target);
  return context;
}

/**
 * The visits this worker saw stored — each 204 from the arrival address, by
 * the key the page sent — since its last "start again". Memory only. WB-023
 * sends a real reset only while a period's counts match these, row by row
 * (resetOwnershipRefusal, guards.ts; ownership rests on the reservation). Playwright starts a new worker after a
 * failed test, which empties it; WB-023 then leaves the period alone.
 */
const visitsStored = new Map<string, number>();

/** The visits this worker saw stored, by key. */
export function visitsStoredHere(): Record<string, number> {
  return Object.fromEntries(visitsStored);
}

/** After a reset that cleared the period: none of those visits remain. */
export function forgetVisitsStored(): void {
  visitsStored.clear();
}

/** The key an arrival POST carried, or "?" when its body cannot be read. */
function keySent(request: Request): string {
  try {
    const body = request.postDataJSON() as { source?: unknown } | null;
    return typeof body?.source === "string" ? body.source : "?";
  } catch {
    return "?";
  }
}

/** Visits per report row, as the report shows them. */
export function visitsByRow(numbers: ReportNumbers): Record<string, number> {
  return Object.fromEntries(
    [...numbers.rows].map(([key, counts]): [string, number] => [
      key,
      counts.visits,
    ]),
  );
}

/** A real visit's answer: 204 (stored), or a plain failure naming the answer. */
export async function expectVisitStored(
  response: PageResponse,
  label: string,
): Promise<void> {
  const status = response.status();
  if (status === 204) {
    const key = keySent(response.request());
    visitsStored.set(key, (visitsStored.get(key) ?? 0) + 1);
    return;
  }
  let code = "";
  try {
    const body = (await response.json()) as { code?: unknown };
    code = typeof body.code === "string" ? body.code : "";
  } catch {
    code = "";
  }
  throw new Error(
    `[launch-gate] ${label}: the arrival address answered ${status}${code ? ` ${code}` : ""} instead of 204 (counted). 429: its per-address window (60 per 10 minutes) is used up; 503 not_configured: the rate-limit store is missing (${LIMITER_SETTINGS}); 503 unavailable: the rate-limit store or the report store did not answer; 409: registration has closed.`,
  );
}

// ── Forms, sessions and the password ────────────────────────────────────

/** A form POST to one of the report's handlers, as its own page would send it. */
export async function postReportForm(
  client: SameOriginApi,
  path: string,
  fields: Readonly<Record<string, string>>,
  options: { origin?: string | null } = {},
): Promise<APIResponse> {
  const headers: Record<string, string> = {};
  const origin = options.origin === undefined ? client.origin : options.origin;
  if (origin !== null) headers.origin = origin;
  return client.post(path, { form: { ...fields }, headers });
}

/** A same-origin client that shares the page's cookies (its report session). */
export async function sessionClient(
  page: Page,
  target: ResolvedTarget,
): Promise<SameOriginApi> {
  const request = page.context().request;
  const { attachHeader } = await admitRequestContext(request, target);
  return sameOriginApi(request, target, attachHeader);
}

/**
 * Submits a form with `submit`, waits for the page to load the address the
 * handler's 303 sent it to, and returns that address (path and query).
 */
export async function submitAndFollow(
  page: Page,
  target: ResolvedTarget,
  action: string,
  submit: () => Promise<void>,
): Promise<string> {
  const loaded = page.waitForEvent("load", { timeout: 30_000 });
  const followed = page.waitForRequest(
    (request) =>
      request.isNavigationRequest() &&
      request.method() === "GET" &&
      request.redirectedFrom()?.url() === `${target.origin}${action}`,
    { timeout: 30_000 },
  );
  await submit();
  const request = await followed;
  await loaded;
  const url = new URL(request.url());
  return url.pathname + url.search;
}

export const LIMITED_MESSAGE =
  "[launch-gate] /report answered “Too many attempts”: its per-address window (10 password attempts per 15 minutes) is used up — by earlier report sign-ins in this run, or by WB-021's probe in a run less than 15 minutes ago. Wait 15 minutes and re-run.";

/**
 * The report password, after the checks that must pass before it is sent
 * anywhere: the variable is set, and on a Preview the preflight confirmed
 * the deployment through Vercel's own API before any secret was sent, at
 * the deployment's own address (reportPasswordRefusal). Never printed.
 */
export function reportPassword(target: ResolvedTarget, what: string): string {
  const password = (process.env[REPORT_PASSWORD_VARIABLE] ?? "").trim();
  if (!password) {
    if (target.mode === "local") {
      test.skip(
        true,
        `Not run on this local build: ${what} needs ${REPORT_PASSWORD_VARIABLE} (the deployment's BF_REPORT_PASSWORD), which this run does not have.`,
      );
    }
    throw new Error(
      `[launch-gate] ${what} needs ${REPORT_PASSWORD_VARIABLE}: store the Preview's BF_REPORT_PASSWORD under that name (.env.e2e.local or the workflow's secrets). It is never printed.`,
    );
  }
  if (target.mode !== "local") {
    const refusal = reportPasswordRefusal(preflightRecord(), target);
    if (refusal) throw new Error(`[launch-gate] ${what}: ${refusal}`);
  }
  return password;
}

/** Checked before the report password is typed into the page. */
export function expectOnTarget(
  page: Page,
  target: ResolvedTarget,
  what: string,
): void {
  expect(
    new URL(page.url()).origin,
    `${what}: the page the password goes into is on the run's address`,
  ).toBe(target.origin);
}

type StoredCookie = Parameters<BrowserContext["addCookies"]>[0][number];

/** The report session made earlier in this worker (memory only, never disk). */
let reportSession: StoredCookie | null = null;

/** Types the password into the report's form and follows the answer. */
export async function signInThroughForm(
  page: Page,
  target: ResolvedTarget,
  password: string,
  what: string,
): Promise<string> {
  await page.goto(REPORT_PATH);
  expectOnTarget(page, target, what);
  const form = signInForm(page);
  await expect(form, `${what}: /report asks for its password`).toHaveCount(1);
  await fillQuietly(
    form.getByLabel(reportCopy("signIn.password"), { exact: true }),
    password,
    "report password",
  );
  return submitAndFollow(page, target, LOGIN_PATH, () =>
    form
      .getByRole("button", { name: reportCopy("signIn.submit"), exact: true })
      .click(),
  );
}

/**
 * Leaves `page` on the signed-in /report: the session made earlier in this
 * worker when it still works (no password attempt), otherwise a sign-in
 * through the page's own form.
 */
export async function openSignedInReport(
  page: Page,
  target: ResolvedTarget,
  what: string,
): Promise<void> {
  const password = reportPassword(target, what);
  const context = page.context();
  if (reportSession) {
    await context.addCookies([reportSession]);
    await page.goto(REPORT_PATH);
    if ((await signOutForm(page).count()) > 0) return;
    await context.clearCookies({ name: SESSION_COOKIE });
    reportSession = null;
  }
  const landed = await signInThroughForm(page, target, password, what);
  if (landed === `${REPORT_PATH}?m=limited`) throw new Error(LIMITED_MESSAGE);
  if (landed === `${REPORT_PATH}?m=unavailable`) {
    providerHalfUnavailable(
      target,
      `${what} (signing in to /report needs the password-attempt limiter)`,
      LIMITER_SETTINGS,
    );
  }
  if (landed === `${REPORT_PATH}?m=wrong`) {
    throw new Error(
      `[launch-gate] ${what}: /report refused ${REPORT_PASSWORD_VARIABLE} — it must be exactly this deployment's BF_REPORT_PASSWORD.`,
    );
  }
  expect(landed, `${what}: where the sign-in lands`).toBe(REPORT_PATH);
  await expect(signOutForm(page), `${what}: signed in`).toHaveCount(1);
  const cookie = (await context.cookies()).find(
    (candidate) => candidate.name === SESSION_COOKIE,
  );
  reportSession = cookie ? { ...cookie } : null;
}

/** The host of the "Data from …" line on the signed-in report. */
export async function reportStoreHost(page: Page): Promise<string> {
  const pattern = dataFromPattern();
  const line = page.getByRole("main").getByText(pattern);
  await expect(
    line,
    "the report names the database its numbers come from",
  ).toHaveCount(1);
  const host = pattern.exec((await line.innerText()).trim())?.[1] ?? "";
  expect(host, "the database's host").not.toBe("");
  return host;
}

/**
 * Before any TEST-DB write or delete: the signed-in report's store is
 * exactly the TEST project. A hosted store can only be
 * https://<project ref>.supabase.co (report-settings.ts), so its host fixes
 * the whole origin; the preflight's own reading of the same setting must
 * agree.
 */
export async function requireTestStore(
  page: Page,
  what: string,
): Promise<void> {
  const host = await reportStoreHost(page);
  if (host !== TEST_STORE_HOST) {
    throw new Error(
      `[launch-gate] ${what}: the report's store on this Preview is "${host}", not the TEST project (${TEST_STORE_HOST}). Nothing was written or deleted. Fix NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SECRET_KEY for the Preview environment and redeploy.`,
    );
  }
  expect(
    deploymentFacts().supabaseProjectRef,
    `${what}: the preflight's reading of the store setting`,
  ).toBe(TEST_SUPABASE_REF);
}

// ── The TEST store, read directly (TEST project only) ───────────────────

/**
 * Person rows of one webinar created, or registered, at or after `since`
 * (an ISO instant), counted in the TEST project through the harness's
 * privileged TEST client (refused for any other project). Only counts are
 * read — never a person code.
 */
export async function personRowsSince(
  target: ResolvedTarget,
  campaignId: string,
  since: string,
): Promise<{ created: number; registered: number }> {
  const admin = testAdmin(target);
  const count = async (column: "created_at" | "registered_at") => {
    const { count: rows, error } = await admin
      .from("webinar_report_people")
      .select("campaign", { count: "exact", head: true })
      .eq("campaign", campaignId)
      .gte(column, since);
    if (error || typeof rows !== "number") {
      throw new Error(
        `[launch-gate] Could not count webinar_report_people in the TEST project (check E2E_SUPABASE_SECRET_KEY, and that 003_webinar_report is applied there): ${error?.message ?? "no count returned"}`,
      );
    }
    return rows;
  };
  return {
    created: await count("created_at"),
    registered: await count("registered_at"),
  };
}
