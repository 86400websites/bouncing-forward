import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type {
  APIResponse,
  Locator,
  Page,
  Request,
  TestInfo,
} from "@playwright/test";
import { expect, test, type SameOriginApi } from "../../harness/fixtures";
import { identity } from "../../harness/identities";
import { memberOf } from "../../harness/mailchimp";
import { decodeEntities, expectFriendlyJson } from "../../harness/pages";
import {
  preflightRecord,
  recordFixture,
  type PreflightDeployment,
} from "../../harness/run-record";
import type { ResolvedTarget } from "../../harness/target";

/**
 * Shared pieces of the webinar-campaign specs (docs/FEATURE-LIST.md section
 * H, sprint W1, lines approved by the owner on 1 December 2026).
 *
 * Words: every visitor-facing string is read from the approved copy file
 * docs/content/page-copy/webinar-campaign.md (STATUS: APPROVED), so a page
 * that drifts from the approved words fails here.
 *
 * Facts: the webinar the lines were approved for (EVENT below). They are
 * cross-checked against the copy file's own header, so a later webinar
 * (the /webinar skill rewrites event.ts and the copy file) stops these specs
 * with a plain message until EVENT is updated with it.
 *
 * Campaign state: read from the deployment itself (GET /conversation), and
 * cross-checked against the approved start time. A line whose condition the
 * deployment does not meet (switched off, misconfigured, open, closed) is
 * skipped as "N/A per approved WB-…", and the skip names the state, so a
 * Preview that was meant to run the campaign but reads as switched off is
 * visible in the report.
 *
 * Providers: the sign-up address needs the rate-limit store (Upstash) and
 * Mailchimp. On a LOCAL fixture build without them, the halves that need them
 * are skipped with a reason (a local run is harness validation, never a
 * Preview pass). On a Preview the same gap FAILS, naming the settings — the
 * gate needs a fully configured Preview.
 *
 * Shared audience (owner decision, FEATURE-LIST header): the only live
 * sign-up is WB-004's — one per run, desktop only, with the run-scoped
 * identity `signup:webinar` (`+bf-e2e-signup-webinar-<run id>`), recorded
 * for the cleanup project before the request is sent. Every other request
 * that could reach Mailchimp carries an address the server refuses, or never
 * leaves the browser (a stubbed answer, labelled as such where it is used).
 * Nothing here ever follows the joining link to Zoom or calls Upstash,
 * Mailchimp or Zoom directly.
 */

// ── Addresses ────────────────────────────────────────────────────────────

export const LANDING_PATH = "/conversation";
export const JOIN_PATH = "/conversation/join";
export const CALENDAR_PATH = "/conversation/calendar.ics";
export const REPLAY_PATH = "/conversation/replay";
export const SIGNUP_PATH = "/api/conversation";
/** Every new campaign address (WB-001). */
export const CAMPAIGN_ADDRESSES = [
  LANDING_PATH,
  JOIN_PATH,
  CALENDAR_PATH,
  REPLAY_PATH,
  SIGNUP_PATH,
] as const;
/** The landing page's in-page jump target (every "save my seat" link). */
export const SEAT_FORM_ANCHOR = "#save-your-seat";
export const GOOGLE_CALENDAR = "https://calendar.google.com/calendar/render";

// ── The approved webinar ─────────────────────────────────────────────────

/**
 * The test webinar approved on 1 December 2026: Friday 4 December 2026,
 * 08:00 SAST, 60 minutes, one session, join mode, the Book Package offer
 * without a code (docs/FEATURE-LIST.md section H; docs/WEBINAR-CAMPAIGN.md
 * section 17). Update with the copy file for the next webinar.
 */
export const EVENT = {
  id: "webinar-2026-12-04",
  sessions: 1,
  durationMinutes: 60,
  meetingMode: "join",
  date: "Friday 4 December 2026",
  time: "08:00",
  zone: "SAST",
  /** 08:00 SAST (UTC+02:00). */
  startsAt: Date.parse("2026-12-04T06:00:00Z"),
  seatTag: "webinar-2026-12-04-0800",
  noOfferTag: "webinar-2026-12-04-no-offer",
  exclusionTag: "webinar",
  buyerTag: "premium",
} as const;

export const EVENT_ENDS_AT = EVENT.startsAt + EVENT.durationMinutes * 60_000;
/** The joining link keeps opening the meeting until two hours after the end. */
export const JOIN_GRACE_ENDS_AT = EVENT_ENDS_AT + 2 * 60 * 60_000;
/** Tags of the earlier events (October and November 2026); never reused. */
export const RETIRED_TAGS = [
  "webinar-oct21-1000",
  "webinar-oct21-1900",
  "webinar-nov05",
] as const;
/** Existing broad-mail tags whose members and journeys the campaign never touches. */
export const BROAD_TAGS = ["newsletter", "full-assessment", "premium"] as const;

/**
 * Fixture settings for the operator tool's own checks (config-check and its
 * in-process fake). Placeholders only — never a real meeting.
 */
export const FIXTURE_SETTINGS = {
  BF_WEBINAR_STARTS_AT: "2026-12-04T08:00:00+02:00",
  BF_WEBINAR_ZOOM_URL: "https://us06web.zoom.us/j/1234567890",
  BF_WEBINAR_OFFER_ENDS_AT: "2026-12-09T23:59:00+02:00",
} as const;

/** The identity label of the run's one live sign-up (`signup:webinar`). */
export const WEBINAR_LABEL = "webinar";
/**
 * Used only where nothing can be written: the deployment has no Mailchimp
 * settings, or the request never leaves the browser. A reserved domain.
 */
export const NO_WRITE_ADDRESS = "launch-gate@example.com";
/** Fails every server rule: safe to send anywhere. */
export const INVALID_EMAIL = "launch-gate-not-an-email";
export const FIRST_NAME = "Launch Gate";

/** The calendar's UTC form of an instant: YYYYMMDDTHHMMSSZ. */
export function icsStamp(ms: number): string {
  return new Date(ms)
    .toISOString()
    .replace(/\.\d{3}Z$/, "Z")
    .replace(/[-:]/g, "");
}

// ── The approved words ───────────────────────────────────────────────────

const COPY_FILE = path.join(
  process.cwd(),
  "docs",
  "content",
  "page-copy",
  "webinar-campaign.md",
);

let copyEntries: Map<string, string | string[]> | null = null;

/**
 * Parses the copy file once: `### key` / `#### key` headings followed by
 * "> " lines (one string; several lines join with "\n") or "- " items (a
 * list). Refuses a file that is not approved or describes another webinar.
 */
function approvedCopy(): Map<string, string | string[]> {
  if (copyEntries) return copyEntries;
  const text = readFileSync(COPY_FILE, "utf8").replace(/\r\n?/g, "\n");
  if (!text.includes("**STATUS: APPROVED")) {
    throw new Error(
      "[launch-gate] docs/content/page-copy/webinar-campaign.md is not marked APPROVED — the specs only test approved words.",
    );
  }
  const flat = text.replace(/\s+/g, " ");
  const header =
    /Event ID `([^`]+)` · (\d+) session\(s\) · (\d+) minutes · meeting mode `([a-z]+)`/.exec(
      flat,
    );
  const example = (name: string) =>
    new RegExp(`\`\\{${name}\\}\` \\(“([^”]+)”\\)`).exec(flat)?.[1] ?? null;
  const described = {
    id: header?.[1] ?? null,
    sessions: header ? Number(header[2]) : null,
    minutes: header ? Number(header[3]) : null,
    mode: header?.[4] ?? null,
    date: example("date"),
    time: example("time"),
    zone: example("zone"),
  };
  const expected = {
    id: EVENT.id,
    sessions: EVENT.sessions,
    minutes: EVENT.durationMinutes,
    mode: EVENT.meetingMode,
    date: EVENT.date,
    time: EVENT.time,
    zone: EVENT.zone,
  };
  if (JSON.stringify(described) !== JSON.stringify(expected)) {
    throw new Error(
      `[launch-gate] The approved copy file describes another webinar (${JSON.stringify(described)}) than these specs (${JSON.stringify(expected)}). Update EVENT in tests/e2e/features/webinar-campaign/shared.ts for the new webinar.`,
    );
  }
  const entries = new Map<string, string | string[]>();
  let key: string | null = null;
  let quote: string[] = [];
  let items: string[] = [];
  const flush = () => {
    if (key && quote.length > 0) entries.set(key, quote.join("\n"));
    else if (key && items.length > 0) entries.set(key, items);
    quote = [];
    items = [];
  };
  for (const line of text.split("\n")) {
    const heading = /^#{2,6}\s+(.+?)\s*$/.exec(line);
    if (heading) {
      flush();
      key = /^[a-z]+\.[A-Za-z_]+$/.test(heading[1]) ? heading[1] : null;
      continue;
    }
    if (!key) continue;
    if (line.startsWith("> ")) quote.push(line.slice(2));
    else if (line === ">") quote.push("");
    else if (line.startsWith("- ")) items.push(line.slice(2));
  }
  flush();
  copyEntries = entries;
  return entries;
}

/**
 * True when this webinar has the word or list. Since W4 only the headline, the
 * host, the form's heading and its button are needed; the copy file leaves out
 * any other page word the webinar does not use, and so does the page.
 */
export function hasCopy(key: string): boolean {
  return approvedCopy().has(key);
}

/** One approved string, e.g. copy("page.headline"). */
export function copy(key: string): string {
  const value = approvedCopy().get(key);
  if (typeof value !== "string") {
    throw new Error(
      `[launch-gate] docs/content/page-copy/webinar-campaign.md has no approved string "${key}".`,
    );
  }
  return value;
}

/** One approved list, e.g. copyList("page.get"). */
export function copyList(key: string): string[] {
  const value = approvedCopy().get(key);
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error(
      `[launch-gate] docs/content/page-copy/webinar-campaign.md has no approved list "${key}".`,
    );
  }
  return value;
}

/** Fills `{name}` placeholders, as the site does. */
export function fill(
  template: string,
  values: Readonly<Record<string, string>>,
): string {
  return template.replace(/\{([a-zA-Z]+)\}/g, (whole, name: string) =>
    Object.prototype.hasOwnProperty.call(values, name) ? values[name] : whole,
  );
}

/** "Friday 4 December 2026 · 08:00 SAST" from the approved template. */
export function sessionLine(): string {
  return fill(copy("landing.sessionLine"), {
    date: EVENT.date,
    time: EVENT.time,
    zone: EVENT.zone,
  });
}

// ── The campaign's state on the target ──────────────────────────────────

export type CampaignState = "dormant" | "unavailable" | "open" | "closed";

const STATE_TEXT: Record<CampaignState, string> = {
  dormant:
    "switched off (GET /conversation answers 404: no BF_WEBINAR_STARTS_AT)",
  unavailable:
    "showing the neutral “not available” page (a setting is present but refused, or the event is not approved — see WB-002 and config-check)",
  open: "open for registration",
  closed: "closed (the session has started)",
};

const NOT_ON_HINT =
  " If this deployment was meant to run the campaign, its BF_WEBINAR_* settings did not take effect: treat that as a FAIL and check them.";

/**
 * The state GET /conversation shows, checked against the approved start: the
 * form may only show before it, the closed state only from it.
 */
export async function readCampaignState(
  api: SameOriginApi,
): Promise<{ state: CampaignState; evidence: string }> {
  const res = await api.get(LANDING_PATH);
  const status = res.status();
  if (status === 404) {
    return { state: "dormant", evidence: `dormant — ${STATE_TEXT.dormant}` };
  }
  expect(
    status,
    "GET /conversation answered neither 404 (switched off) nor 200",
  ).toBe(200);
  const html = decodeEntities(await res.text());
  let state: CampaignState | null = null;
  if (html.includes(`action="${SIGNUP_PATH}"`)) state = "open";
  else if (html.includes(copy("closed.heading"))) state = "closed";
  else if (html.includes(copy("unavailable.heading"))) state = "unavailable";
  if (state === null) {
    throw new Error(
      "[launch-gate] GET /conversation answered 200 but shows none of the campaign's states (form, closed, not available).",
    );
  }
  const now = Date.now();
  if (state === "open") {
    expect(
      now < EVENT.startsAt,
      `the seat form still shows at or after the approved start (${EVENT.date} ${EVENT.time} ${EVENT.zone})`,
    ).toBe(true);
  }
  if (state === "closed") {
    expect(
      now >= EVENT.startsAt,
      `the page says registration has closed before the approved start (${EVENT.date} ${EVENT.time} ${EVENT.zone})`,
    ).toBe(true);
  }
  return { state, evidence: `${state} — ${STATE_TEXT[state]}` };
}

/**
 * Reads the state, records it as an annotation, and skips the test as
 * "N/A per approved <id>" when the line's own condition is not met.
 */
export async function requireCampaignState(
  api: SameOriginApi,
  testInfo: TestInfo,
  id: string,
  allowed: readonly CampaignState[],
  condition: string,
): Promise<CampaignState> {
  const { state, evidence } = await readCampaignState(api);
  testInfo.annotations.push({ type: "campaign-state", description: evidence });
  const hint =
    state === "dormant" || state === "unavailable" ? NOT_ON_HINT : "";
  test.skip(
    !allowed.includes(state),
    `N/A per approved ${id}: ${condition}; this deployment is ${STATE_TEXT[state]}.${hint}`,
  );
  return state;
}

// ── Deployment facts and providers ──────────────────────────────────────

export function deploymentFacts(): PreflightDeployment {
  const deployment = preflightRecord().deployment;
  if (!deployment) {
    throw new Error(
      "[launch-gate] The preflight record carries no deployment facts (/api/health was not read) — re-run the preflight.",
    );
  }
  return deployment;
}

/** True when the target reports Mailchimp settings (a sign-up could write). */
export function mailchimpOnTarget(): boolean {
  return deploymentFacts().mailchimpConfigured === true;
}

/**
 * The half of a line that needs providers the target lacks: skipped on a
 * local fixture build, a plain FAIL naming the settings on a Preview.
 */
export function providerHalfUnavailable(
  target: ResolvedTarget,
  what: string,
  settings: string,
): never {
  if (target.mode === "local") {
    test.skip(
      true,
      `Not run on this local build: ${what} needs ${settings}, which this fixture build does not have (a local run is harness validation, never a Preview pass).`,
    );
  }
  throw new Error(
    `[launch-gate] ${what} cannot be proven: the target has no ${settings}. Set them for the Preview environment and redeploy.`,
  );
}

export const LIMITER_SETTINGS =
  "rate-limit store (UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN)";
export const SIGNUP_SETTINGS =
  "rate-limit store and Mailchimp settings (UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN, MAILCHIMP_API_KEY / MAILCHIMP_AUDIENCE_ID)";

/**
 * The address for the run's one live sign-up (WB-004): the run-scoped
 * `signup:webinar` identity, read once first (fails naming the Mailchimp
 * variables before any write) and recorded for the cleanup project. On a
 * deployment without Mailchimp nothing can be written: the reserved address.
 */
export async function liveSignupAddress(
  target: ResolvedTarget,
  createdBy: string,
): Promise<string> {
  if (!mailchimpOnTarget()) return NO_WRITE_ADDRESS;
  const email = identity("signup", WEBINAR_LABEL);
  await memberOf(target, email);
  recordFixture({
    kind: "mailchimp-member",
    ref: `signup:${WEBINAR_LABEL}`,
    createdBy,
  });
  return email;
}

/**
 * The address typed into a form whose request is stubbed or held in the
 * browser. Defence in depth: on a deployment with Mailchimp it is the run's
 * own recorded identity, so even a request that escaped the stub could only
 * touch a test member the cleanup archives.
 */
export function browserOnlyAddress(createdBy: string): string {
  if (!mailchimpOnTarget()) return NO_WRITE_ADDRESS;
  const email = identity("signup", WEBINAR_LABEL);
  recordFixture({
    kind: "mailchimp-member",
    ref: `signup:${WEBINAR_LABEL}`,
    createdBy,
  });
  return email;
}

// ── The sign-up address ──────────────────────────────────────────────────

/** A form body as the page sends it; `email` defaults to an invalid one. */
export function seatBody(
  fields: Readonly<Record<string, string>> = {},
): Record<string, string> {
  return {
    intent: "seat",
    email: INVALID_EMAIL,
    first_name: FIRST_NAME,
    session: "",
    bf_trap: "",
    ...fields,
  };
}

/** POST /api/conversation as this site's own page would (Origin = target). */
export async function postSignup(
  api: SameOriginApi,
  body: unknown,
  options: {
    origin?: string | null;
    contentType?: string;
    headers?: Readonly<Record<string, string>>;
  } = {},
): Promise<APIResponse> {
  const headers: Record<string, string> = {
    "content-type": options.contentType ?? "application/json",
    ...options.headers,
  };
  const origin = options.origin === undefined ? api.origin : options.origin;
  if (origin !== null) headers.origin = origin;
  const data = typeof body === "string" ? body : JSON.stringify(body);
  return api.post(SIGNUP_PATH, { data, headers });
}

/**
 * One refusal: its status, the approved short message for its code, the
 * code and (when given) the field, uncached, no internals, and nothing of
 * the submitted address or a meeting link.
 */
export async function expectRefusal(
  res: APIResponse,
  expected: {
    status: number;
    code: string;
    label: string;
    field?: string | null;
    mustNotContain?: readonly string[];
  },
): Promise<Record<string, unknown>> {
  const body = await expectFriendlyJson(res, {
    status: expected.status,
    message: copy(`api.${expected.code}`),
    label: expected.label,
  });
  expect(body.ok, `${expected.label}: "ok"`).toBe(false);
  expect(body.code, `${expected.label}: "code"`).toBe(expected.code);
  if (expected.field !== undefined) {
    expect(body.field ?? null, `${expected.label}: "field"`).toBe(
      expected.field,
    );
  }
  expect(
    res.headers()["cache-control"] ?? "",
    `${expected.label}: Cache-Control`,
  ).toContain("no-store");
  const text = await res.text();
  for (const fragment of ["zoom.us", ...(expected.mustNotContain ?? [])]) {
    expect(
      text.includes(fragment),
      `${expected.label}: the answer repeats the submitted address or a meeting link`,
    ).toBe(false);
  }
  return body;
}

/** True for the browser's POST to the sign-up address on the target. */
export function isSignupPost(
  request: Request,
  target: ResolvedTarget,
): boolean {
  return (
    request.method() === "POST" &&
    request.url() === `${target.origin}${SIGNUP_PATH}`
  );
}

/** Collects every POST the page sends to the sign-up address. */
export function watchSignupPosts(
  page: Page,
  target: ResolvedTarget,
): Request[] {
  const posts: Request[] = [];
  page.on("request", (request) => {
    if (isSignupPost(request, target)) posts.push(request);
  });
  return posts;
}

const SIGNUP_GLOB = `**${SIGNUP_PATH}`;

/** Removes every hold or stub this module put on the page's sign-up POSTs. */
export async function clearSignupRoutes(page: Page): Promise<void> {
  await page.unroute(SIGNUP_GLOB);
}

/**
 * Captures the body of the page's next sign-up POST and aborts it in the
 * browser (it never reaches the target).
 */
export async function captureSignupBody(
  page: Page,
): Promise<{ body: () => Record<string, unknown> | null }> {
  let captured: Record<string, unknown> | null = null;
  await page.route(SIGNUP_GLOB, async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    captured = route.request().postDataJSON() as Record<string, unknown>;
    return route.abort();
  });
  return { body: () => captured };
}

/**
 * Holds the page's sign-up POSTs until released (then lets them go on to the
 * target) or aborted (they never leave the browser).
 */
export async function holdSignups(
  page: Page,
): Promise<{ release: () => void; abort: () => void }> {
  let decide: (go: boolean) => void = () => undefined;
  const decision = new Promise<boolean>((resolve) => {
    decide = resolve;
  });
  await page.route(SIGNUP_GLOB, async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    if (await decision) return route.fallback();
    return route.abort();
  });
  return { release: () => decide(true), abort: () => decide(false) };
}

/**
 * Answers the page's sign-up POST in the browser with an answer of the API's
 * documented shape: the request never reaches the target and writes nothing.
 * Used only to show how the page renders an answer the unit suite proves.
 */
export async function stubSignupAnswer(
  page: Page,
  answer: { emailable: boolean },
): Promise<{ stubbed: () => number }> {
  let count = 0;
  await page.route(SIGNUP_GLOB, async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    count += 1;
    return route.fulfill({
      status: 200,
      contentType: "application/json; charset=utf-8",
      headers: { "cache-control": "no-store" },
      body: JSON.stringify({
        ok: true,
        accepted: true,
        emailable: answer.emailable,
        intent: "seat",
        session: "main",
        message: copy("api.accepted"),
      }),
    });
  });
  return { stubbed: () => count };
}

// ── The page's form ──────────────────────────────────────────────────────

export function seatForm(page: Page): Locator {
  return page.locator(`form[action="${SIGNUP_PATH}"]`);
}

export function field(form: Locator, key: string): Locator {
  return form.getByLabel(copy(key), { exact: true });
}

/** The form's one submit button, whatever its label says while sending. */
export function submitButton(form: Locator): Locator {
  return form.locator('button[type="submit"]');
}

/** The element an input's aria-describedby names (its own message). */
export async function describedMessage(
  page: Page,
  input: Locator,
): Promise<Locator> {
  const ids = (await input.getAttribute("aria-describedby")) ?? "";
  const first = ids.split(/\s+/).find(Boolean);
  expect(first, "the field names no message (aria-describedby)").toBeTruthy();
  return page.locator(`[id="${first}"]`);
}

/** Fills the seat form (first name, email). */
export async function fillSeatForm(
  form: Locator,
  values: { firstName: string; email: string },
): Promise<void> {
  await field(form, "seat.firstName").fill(values.firstName);
  await field(form, "seat.email").fill(values.email);
}

/** The seat confirmation's heading for a first name. */
export function confirmationHeading(page: Page, firstName: string): Locator {
  return page.getByRole("heading", {
    name: fill(copy("seat.confirmedHeading"), {
      name: firstName,
      date: EVENT.date,
    }),
    exact: true,
  });
}

/** The confirmation: the region its own heading labels. */
export function confirmationSection(page: Page, firstName: string): Locator {
  return page.getByRole("region", {
    name: fill(copy("seat.confirmedHeading"), {
      name: firstName,
      date: EVENT.date,
    }),
    exact: true,
  });
}

/**
 * True when the confirmation's line — the paragraph its heading names last
 * in aria-describedby — is exactly `expected` (compared without printing it:
 * it carries the typed address).
 */
export async function confirmationLineIs(
  page: Page,
  firstName: string,
  expected: string,
): Promise<boolean> {
  const ids = (
    (await confirmationHeading(page, firstName).getAttribute(
      "aria-describedby",
    )) ?? ""
  )
    .split(/\s+/)
    .filter(Boolean);
  expect(ids.length, "the confirmation heading names its line").toBeGreaterThan(
    1,
  );
  const line = page.locator(`[id="${ids[ids.length - 1]}"]`);
  return (await line.innerText()).trim() === expected;
}

/**
 * Every link in the confirmation is a BF address or Google Calendar, never a
 * meeting address; returns the hrefs.
 */
export async function expectConfirmationLinks(
  section: Locator,
): Promise<{ join: string; ics: string; google: string }> {
  const hrefs = await section
    .locator("a")
    .evaluateAll((links) => links.map((a) => a.getAttribute("href") ?? ""));
  for (const href of hrefs) {
    expect(
      href.includes("zoom.us"),
      "a confirmation link is a Zoom address",
    ).toBe(false);
    const allowed =
      href === JOIN_PATH ||
      href === CALENDAR_PATH ||
      href === "/" ||
      href.startsWith(`${GOOGLE_CALENDAR}?`);
    expect(allowed, `the confirmation links somewhere else: "${href}"`).toBe(
      true,
    );
  }
  const join = section.getByRole("link", { name: copy("seat.joinLabel") });
  await expect(join).toHaveAttribute("href", JOIN_PATH);
  await expect(join).toHaveAttribute("target", "_blank");
  await expect(join).toHaveAttribute("rel", "noopener noreferrer");
  await expect(
    section.getByText(copy("seat.joinHint"), { exact: true }),
  ).toBeVisible();
  const ics = section.getByRole("link", {
    name: copy("seat.icsLabel"),
    exact: true,
  });
  await expect(ics).toHaveAttribute("href", CALENDAR_PATH);
  const googleLink = section.getByRole("link", {
    name: copy("seat.googleLabel"),
  });
  await expect(googleLink).toHaveAttribute("target", "_blank");
  await expect(googleLink).toHaveAttribute("rel", "noopener noreferrer");
  const google = (await googleLink.getAttribute("href")) ?? "";
  expect(
    google.startsWith(`${GOOGLE_CALENDAR}?`),
    "the Google Calendar link",
  ).toBe(true);
  await expect(
    section.getByRole("link", { name: copy("seat.secondary"), exact: true }),
  ).toHaveAttribute("href", "/");
  await expect(
    section.getByText(copy("seat.registrationStep"), { exact: true }),
  ).toHaveCount(0);
  return { join: JOIN_PATH, ics: CALENDAR_PATH, google };
}

/** No horizontal page scroll at the current viewport. */
export async function expectNoHorizontalScroll(page: Page): Promise<void> {
  const widths = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(
    widths.scroll,
    `the page scrolls sideways (${widths.scroll}px wide in a ${widths.client}px viewport)`,
  ).toBeLessThanOrEqual(widths.client + 1);
}

// ── The calendar file ────────────────────────────────────────────────────

export type IcsFile = {
  /** Physical lines, without their CRLF. */
  physical: string[];
  /** Unfolded properties: name → raw values (escaped). */
  props: Map<string, string[]>;
};

/** Unfolds an RFC 5545 file and splits its properties (no parameters used). */
export function parseIcs(raw: string): IcsFile {
  const physical = raw.replace(/\r\n$/, "").split("\r\n");
  const unfolded = raw.replace(/\r\n[ \t]/g, "");
  const props = new Map<string, string[]>();
  for (const line of unfolded.split("\r\n")) {
    if (!line) continue;
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    const name = line.slice(0, colon);
    const list = props.get(name) ?? [];
    list.push(line.slice(colon + 1));
    props.set(name, list);
  }
  return { physical, props };
}

/** RFC 5545 TEXT unescaping: \\n, \\;, \\, and \\\\. */
export function unescapeIcsText(value: string): string {
  return value.replace(/\\([\\;,nN])/g, (_, char: string) =>
    char === "n" || char === "N" ? "\n" : char,
  );
}

/** The single value of a property, or a plain failure naming it. */
export function icsValue(file: IcsFile, name: string): string {
  const values = file.props.get(name) ?? [];
  expect(values.length, `the calendar file carries one ${name}`).toBe(1);
  return values[0];
}

// ── The operator tool (scripts/webinar-campaign.mjs) ────────────────────

const OPERATOR_SCRIPT = path.join(
  process.cwd(),
  "scripts",
  "webinar-campaign.mjs",
);

/** Names the child process may inherit: what Node needs to start, no values of ours. */
const CHILD_ENV_NAMES = [
  "PATH",
  "Path",
  "SystemRoot",
  "SYSTEMROOT",
  "windir",
  "TEMP",
  "TMP",
  "TMPDIR",
  "HOME",
  "USERPROFILE",
  "LANG",
];

const NETWORK_MARK = "[launch-gate] network attempt blocked";
const NO_NETWORK_PRELOAD = `"use strict";
globalThis.fetch = async () => {
  process.stderr.write(${JSON.stringify(`${NETWORK_MARK}\n`)});
  throw new Error("network blocked by the Launch Gate spec");
};
`;

/**
 * Runs the operator tool's command line in a child process with only the
 * given settings (no inherited Mailchimp, Upstash or harness variable) and
 * the network blocked by a preload, so a mode that "contacts nothing" is
 * proven to contact nothing.
 */
export function runOperatorTool(
  testInfo: TestInfo,
  args: readonly string[],
  settings: Readonly<Record<string, string>> = {},
): { code: number | null; output: string; networkAttempted: boolean } {
  const preload = testInfo.outputPath("no-network.cjs");
  mkdirSync(path.dirname(preload), { recursive: true });
  writeFileSync(preload, NO_NETWORK_PRELOAD);
  const env: Record<string, string> = {};
  for (const name of CHILD_ENV_NAMES) {
    const value = process.env[name];
    if (value) env[name] = value;
  }
  Object.assign(env, settings);
  const run = spawnSync(
    process.execPath,
    ["--require", preload, OPERATOR_SCRIPT, ...args],
    {
      cwd: process.cwd(),
      // Exactly these names: nothing else from this process is inherited.
      env: env as unknown as NodeJS.ProcessEnv,
      encoding: "utf8",
      timeout: 120_000,
      windowsHide: true,
    },
  );
  const output = `${run.stdout ?? ""}${run.stderr ?? ""}`;
  return {
    code: run.status,
    output,
    networkAttempted: output.includes(NETWORK_MARK),
  };
}

export type FakeSegment = {
  id: number;
  name: string;
  type: string;
  match: string | null;
  conditions: { op: string; value: number }[];
};

export type FakeCampaign = {
  id: string;
  segmentId: number | null;
  status: string;
  settings: { title?: string };
};

/** The tool's own in-process fake Mailchimp (createFakeMailchimp). */
export type FakeMailchimp = {
  fetch: typeof fetch;
  settings: { apiKey: string; audienceId: string; server: string };
  state: {
    segments: FakeSegment[];
    campaigns: FakeCampaign[];
    calls: { method: string; path: string }[];
    writes: number;
    unexpected: string[];
  };
  seedTag(name: string): FakeSegment;
  seedSegment(input: {
    name: string;
    match: "any" | "all";
    conditions: { op: "static_is" | "static_not"; tag: string }[];
  }): FakeSegment;
  seedMember(email: string, status: string, tags?: string[]): unknown;
  member(email: string): { status: string; tags: Set<string> } | null;
};

export type OperatorTool = {
  runCli(
    argv: string[],
    deps: {
      env: Record<string, string>;
      fetch: typeof fetch;
      now?: () => Date;
      runStore?: unknown;
      stdout?: (chunk: string) => void;
      stderr?: (chunk: string) => void;
    },
  ): Promise<number>;
  createFakeMailchimp(): FakeMailchimp;
  fakeEnv(settings: FakeMailchimp["settings"]): Record<string, string>;
  memoryRunStore(): unknown;
};

/** Loads the tool as a module (its command line runs only when invoked directly). */
export async function loadOperatorTool(): Promise<OperatorTool> {
  return (await import(pathToFileURL(OPERATOR_SCRIPT).href)) as OperatorTool;
}

/** The fake's own clock for the tool: a few days before the approved start. */
export const TOOL_NOW = new Date("2026-12-01T10:00:00Z");

/** Runs one mode against the fake; returns its exit code, output and writes. */
export async function runAgainstFake(
  tool: OperatorTool,
  fake: FakeMailchimp,
  argv: string[],
  settings: Readonly<Record<string, string>> = FIXTURE_SETTINGS,
): Promise<{ code: number; output: string; writes: number }> {
  let output = "";
  const sink = (chunk: string) => {
    output += chunk;
  };
  const before = fake.state.writes;
  const code = await tool.runCli(argv, {
    env: { ...tool.fakeEnv(fake.settings), ...settings },
    fetch: fake.fetch,
    now: () => TOOL_NOW,
    runStore: tool.memoryRunStore(),
    stdout: sink,
    stderr: sink,
  });
  return { code, output, writes: fake.state.writes - before };
}

/** The members of a saved segment, read through the fake's own API. */
export async function fakeSegmentMembers(
  fake: FakeMailchimp,
  segmentId: number,
): Promise<string[]> {
  const { apiKey, audienceId, server } = fake.settings;
  const res = await fake.fetch(
    `https://${server}.api.mailchimp.com/3.0/lists/${audienceId}/segments/${segmentId}/members?count=1000`,
    {
      headers: {
        authorization: `Basic ${Buffer.from(`anystring:${apiKey}`).toString("base64")}`,
      },
    },
  );
  expect(res.status, "the fake answers its segment-members route").toBe(200);
  const body = (await res.json()) as { members?: { email_address?: string }[] };
  return (body.members ?? [])
    .map((member) => member.email_address ?? "")
    .sort();
}
