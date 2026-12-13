import { test, expect } from "../../harness/fixtures";
import { PUBLIC_PAGES } from "../pages/inventory";
import {
  CALENDAR_PATH,
  CAMPAIGN_ADDRESSES,
  EVENT,
  EVENT_ENDS_AT,
  FIXTURE_SETTINGS,
  JOIN_PATH,
  LANDING_PATH,
  LIMITER_SETTINGS,
  REPLAY_PATH,
  SEAT_FORM_ANCHOR,
  copy,
  copyList,
  expectNoHorizontalScroll,
  expectRefusal,
  field,
  fill,
  hasCopy,
  liveSignupAddress,
  postSignup,
  providerHalfUnavailable,
  readCampaignState,
  requireCampaignState,
  runOperatorTool,
  seatBody,
  seatForm,
  sessionLine,
} from "./shared";

/**
 * Section H — the campaign's states: switched off (WB-001), present but
 * wrong (WB-002), open and closed (WB-003). Read-only except WB-003's one
 * refused sign-up after the start (409, before any provider call).
 */

const METHODS = [
  "GET",
  "HEAD",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "OPTIONS",
] as const;

test(
  "WB-001 the webinar campaign stays switched off until it is configured: every new address answers 404 to every method, and every existing page still loads",
  {
    tag: ["@WB-001", "@webinar-campaign", "@desktop-only"],
    annotation: {
      type: "note",
      description:
        'Runs on a deployment with no BF_WEBINAR_STARTS_AT (the line\'s own condition). "Do no work" (no Mailchimp or rate-limit call) is proven by the unit suite with fake providers (tests/unit/webinar-campaign.test.mjs "WB-001 …").',
    },
  },
  async ({ api }, testInfo) => {
    test.setTimeout(180_000);
    await requireCampaignState(
      api,
      testInfo,
      "WB-001",
      ["dormant"],
      "the line covers a deployment with no start time set",
    );
    const wrong: string[] = [];
    for (const path of CAMPAIGN_ADDRESSES) {
      for (const method of METHODS) {
        const withBody =
          method === "POST" || method === "PUT" || method === "PATCH";
        const res = await api.fetch(path, {
          method,
          ...(withBody
            ? {
                data: JSON.stringify(seatBody()),
                headers: {
                  "content-type": "application/json",
                  origin: api.origin,
                },
              }
            : {}),
        });
        if (res.status() !== 404) {
          wrong.push(`${method} ${path} → ${res.status()}`);
        }
      }
    }
    // Soft, so the pages half below is still reported when this half fails.
    expect
      .soft(
        wrong,
        "while switched off, every new address must answer 404 to every method",
      )
      .toEqual([]);
    const notLoading: string[] = [];
    for (const { path } of PUBLIC_PAGES) {
      const res = await api.get(path);
      if (res.status() !== 200) notLoading.push(`${path} → ${res.status()}`);
    }
    expect(
      notLoading,
      "PG-001's pages must still answer 200 on a build without the campaign's settings",
    ).toEqual([]);
  },
);

/** One wrong setting per rule; the base settings are valid fixtures. */
const RULES: readonly {
  rule: string;
  setting: string;
  settings: Readonly<Record<string, string>>;
  /** Parts of the value that must never be printed. */
  secret: readonly string[];
}[] = [
  {
    rule: "a start with no offset",
    setting: "BF_WEBINAR_STARTS_AT",
    settings: { BF_WEBINAR_STARTS_AT: "2026-12-04T08:00:00" },
    secret: ["2026-12-04T08:00:00"],
  },
  {
    rule: "an impossible date",
    setting: "BF_WEBINAR_STARTS_AT",
    settings: { BF_WEBINAR_STARTS_AT: "2026-02-30T08:00:00+02:00" },
    secret: ["2026-02-30"],
  },
  {
    rule: "a start off the quarter hour",
    setting: "BF_WEBINAR_STARTS_AT",
    settings: { BF_WEBINAR_STARTS_AT: "2026-12-04T08:10:00+02:00" },
    secret: ["08:10"],
  },
  {
    rule: "a start at another time than the session time in event.ts",
    setting: "BF_WEBINAR_STARTS_AT",
    settings: { BF_WEBINAR_STARTS_AT: "2026-12-04T09:00:00+02:00" },
    secret: ["09:00"],
  },
  {
    rule: "a start on another day than the event ID",
    setting: "BF_WEBINAR_STARTS_AT",
    settings: { BF_WEBINAR_STARTS_AT: "2026-12-05T08:00:00+02:00" },
    secret: ["2026-12-05"],
  },
  {
    rule: "a meeting link that is not https",
    setting: "BF_WEBINAR_ZOOM_URL",
    settings: { BF_WEBINAR_ZOOM_URL: "http://us06web.zoom.us/j/1234567890" },
    secret: ["us06web", "1234567890"],
  },
  {
    rule: "a meeting link that is not on Zoom",
    setting: "BF_WEBINAR_ZOOM_URL",
    settings: {
      BF_WEBINAR_ZOOM_URL: "https://meet.launch-gate.example/j/1234567890",
    },
    secret: ["launch-gate.example", "1234567890"],
  },
  {
    rule: "a meeting link that carries user info",
    setting: "BF_WEBINAR_ZOOM_URL",
    settings: {
      BF_WEBINAR_ZOOM_URL:
        "https://gateuser:gatepass@us06web.zoom.us/j/1234567890",
    },
    secret: ["gateuser", "gatepass", "1234567890"],
  },
  {
    rule: "a personal joining link (tk)",
    setting: "BF_WEBINAR_ZOOM_URL",
    settings: {
      BF_WEBINAR_ZOOM_URL:
        "https://us06web.zoom.us/j/1234567890?tk=GateToken123",
    },
    secret: ["GateToken123", "1234567890"],
  },
  {
    rule: "a meeting link that does not suit the meeting mode (a registration page in join mode)",
    setting: "BF_WEBINAR_ZOOM_URL",
    settings: {
      BF_WEBINAR_ZOOM_URL:
        "https://us06web.zoom.us/meeting/register/GateRegistration1",
    },
    secret: ["GateRegistration1"],
  },
  {
    rule: "an offer end before the event",
    setting: "BF_WEBINAR_OFFER_ENDS_AT",
    settings: { BF_WEBINAR_OFFER_ENDS_AT: "2026-12-03T23:59:00+02:00" },
    secret: ["2026-12-03"],
  },
  {
    rule: "a code without an end",
    setting: "BF_WEBINAR_OFFER_CODE",
    settings: { BF_WEBINAR_OFFER_CODE: "GATECODE10" },
    secret: ["GATECODE10"],
  },
];

const BASE_SETTINGS = {
  BF_WEBINAR_STARTS_AT: FIXTURE_SETTINGS.BF_WEBINAR_STARTS_AT,
  BF_WEBINAR_ZOOM_URL: FIXTURE_SETTINGS.BF_WEBINAR_ZOOM_URL,
};

test(
  "WB-002 a setting that is present but wrong never half-works: config-check names the setting and never its value, and a misconfigured deployment refuses with 503 and a neutral page",
  {
    tag: ["@WB-002", "@webinar-campaign", "@desktop-only"],
    annotation: [
      {
        type: "note",
        description:
          'config-check runs in a child process with fixture settings only (no inherited variable) and the network blocked. The deployment half (503 from the sign-up address, join link and calendar file; the neutral page) runs when the target itself is misconfigured; on a correct deployment it is proven by the unit suite ("WB-002 …"). An unapproved event, and the server log naming the setting, are unit-only (the e2e cannot change event.ts or read the server log).',
      },
    ],
  },
  async ({ page, api }, testInfo) => {
    test.setTimeout(240_000);
    const control = runOperatorTool(testInfo, ["config-check"], BASE_SETTINGS);
    expect(control.networkAttempted, "config-check tried the network").toBe(
      false,
    );
    expect(
      control.output,
      "the valid fixture settings must pass, so each case below fails for its own rule",
    ).toContain("config-check: ready");
    for (const { rule, setting, settings, secret } of RULES) {
      await test.step(rule, async () => {
        const run = runOperatorTool(testInfo, ["config-check"], {
          ...BASE_SETTINGS,
          ...settings,
        });
        expect(run.networkAttempted, `${rule}: tried the network`).toBe(false);
        expect(run.code, `${rule}: config-check must exit 1`).toBe(1);
        expect(run.output, `${rule}: not reported as invalid`).toContain(
          "config-check: invalid",
        );
        expect(
          run.output.includes(`  - ${setting}:`),
          `${rule}: the problem does not name ${setting}`,
        ).toBe(true);
        for (const fragment of secret) {
          expect(
            run.output.includes(fragment),
            `${rule}: config-check printed part of the value`,
          ).toBe(false);
        }
      });
    }

    const { state, evidence } = await readCampaignState(api);
    testInfo.annotations.push({
      type: "campaign-state",
      description: evidence,
    });
    if (state !== "unavailable") {
      testInfo.annotations.push({
        type: "note",
        description: `Deployment half not run: this deployment is ${state}, not misconfigured (the unit suite proves the 503 and the neutral page).`,
      });
      return;
    }
    for (const path of [LANDING_PATH, REPLAY_PATH]) {
      await test.step(`${path} shows the neutral page`, async () => {
        const res = await page.goto(path);
        expect(res?.status(), path).toBe(200);
        await expect(page).toHaveTitle(copy("meta.unavailableTitle"));
        await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
          "content",
          /noindex/,
        );
        await expect(page.getByRole("heading", { level: 1 })).toHaveText(
          copy("unavailable.heading"),
        );
        await expect(
          page.getByText(copy("unavailable.body"), { exact: true }),
        ).toBeVisible();
        await expect(
          page
            .getByRole("main")
            .getByRole("link", { name: copy("unavailable.cta"), exact: true }),
        ).toHaveAttribute("href", "/");
        await expect(seatForm(page)).toHaveCount(0);
        const text = await page.locator("main").innerText();
        for (const word of [copy("page.headline"), EVENT.date, EVENT.id]) {
          expect(
            text.includes(word),
            `${path}: the neutral page names the event`,
          ).toBe(false);
        }
      });
    }
    for (const path of [JOIN_PATH, CALENDAR_PATH]) {
      await test.step(`${path} refuses with 503`, async () => {
        const res = await api.get(path);
        expect(res.status(), path).toBe(503);
        expect(res.headers()["location"], `${path}: redirects`).toBeUndefined();
        expect(res.headers()["cache-control"] ?? "", path).toContain(
          "no-store",
        );
        expect(await res.text(), path).toBe(
          `${copy("unavailable.heading")} ${copy("unavailable.body")}`,
        );
      });
    }
    await expectRefusal(await postSignup(api, seatBody()), {
      status: 503,
      code: "not_configured",
      label: "POST /api/conversation on a misconfigured deployment",
    });
  },
);

test(
  "WB-003 while registration is open /conversation is one page with the approved words, the session in SAST and one form; from the exact start it shows the closed state and refuses a sign-up with 409",
  {
    tag: ["@WB-003", "@webinar-campaign"],
    annotation: {
      type: "note",
      description:
        'The exact second of the change (1 ms before the start / at the start / after the end) is proven with an injected clock in the unit suite ("WB-003 …"); here the configured state renders on a fresh request, uncached, and every word is read from docs/content/page-copy/webinar-campaign.md. The 409 half runs once, on desktop, and only after the start.',
    },
  },
  async ({ page, api, target, isMobile }, testInfo) => {
    const state = await requireCampaignState(
      api,
      testInfo,
      "WB-003",
      ["open", "closed"],
      "the line covers a switched-on, correctly configured campaign",
    );
    const res = await page.goto(LANDING_PATH);
    const renderedAt = Date.now();
    expect(res?.status()).toBe(200);
    expect(
      res?.headers()["cache-control"] ?? "",
      "the page must be rendered on every request (no cached copy), so its state changes with no rebuild",
    ).toContain("no-store");
    const headline = copy("page.headline");
    await expect(page).toHaveTitle(
      fill(copy("meta.landingTitle"), { headline }),
    );
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      "content",
      /noindex/,
    );
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(headline);
    for (const key of ["page.eyebrow", "page.subheadline", "page.hostLine"]) {
      if (!hasCopy(key)) continue;
      await expect(page.getByText(copy(key), { exact: true })).toBeVisible();
    }
    await expect(page.getByText(sessionLine(), { exact: true })).toBeVisible();
    await expect(
      page.getByText(
        fill(copy("landing.facts"), {
          minutes: String(EVENT.durationMinutes),
        }),
        { exact: true },
      ),
    ).toBeVisible();
    await expectNoHorizontalScroll(page);

    if (state === "open") {
      // The page's own content (a Preview's toolbar lives outside <main>).
      await expect(
        page.getByRole("main").locator("form"),
        "one registration form",
      ).toHaveCount(1);
      const form = seatForm(page);
      await expect(form).toHaveCount(1);
      // What people get and what it covers: each section only when this
      // webinar has points for it (W4), under its own or the usual heading.
      for (const [list, heading, usual] of [
        ["page.get", "page.getHeading", "landing.getHeading"],
        ["page.cover", "page.coverHeading", "landing.coverHeading"],
      ]) {
        const title = page.getByRole("heading", {
          level: 2,
          name: copy(hasCopy(heading) ? heading : usual),
          exact: true,
        });
        if (!hasCopy(list)) {
          await expect(title, `no ${list} section`).toHaveCount(0);
          continue;
        }
        await expect(title).toBeVisible();
        for (const item of copyList(list)) {
          await expect(page.getByText(item, { exact: true })).toBeVisible();
        }
      }
      await expect(
        form.getByRole("heading", {
          level: 2,
          name: copy("page.formHeading"),
          exact: true,
        }),
      ).toBeVisible();
      // The simple form (W4): a first name, an email, one sentence about the
      // newsletter and the button. Nothing else to fill in or read. (By role,
      // so the hidden bot field does not count.)
      for (const key of ["seat.firstName", "seat.email"]) {
        await expect(field(form, key)).toBeVisible();
      }
      await expect(
        form.getByRole("textbox"),
        "only a first name and an email to type",
      ).toHaveCount(2);
      await expect(form.getByRole("combobox"), "no list to pick").toHaveCount(
        0,
      );
      await expect(
        form.getByText(copy("seat.newsletter"), { exact: true }),
        "the newsletter sentence under the form",
      ).toBeVisible();
      await expect(
        form.getByText(copy("seat.session"), { exact: true }),
        "one session: no session choice",
      ).toHaveCount(0);
      await expect(
        form.getByRole("button", { name: copy("page.submit"), exact: true }),
      ).toBeVisible();
      if (hasCopy("page.closingHeading")) {
        await expect(
          page.getByRole("heading", {
            level: 2,
            name: copy("page.closingHeading"),
            exact: true,
          }),
        ).toBeVisible();
      }
      if (hasCopy("page.closingBody")) {
        await expect(
          page.getByText(copy("page.closingBody"), { exact: true }),
        ).toBeVisible();
      }
      const jumps = page.getByRole("link", {
        name: copy("landing.jumpToForm"),
        exact: true,
      });
      expect(await jumps.count(), "a jump link to the form").toBeGreaterThan(0);
      for (const href of await jumps.evaluateAll((links) =>
        links.map((a) => a.getAttribute("href")),
      )) {
        expect(href, "every jump link leads to the form").toBe(
          SEAT_FORM_ANCHOR,
        );
      }
      await expect(
        page.getByText(copy("closed.heading"), { exact: true }),
      ).toHaveCount(0);
      testInfo.annotations.push({
        type: "note",
        description:
          "Open state: the closed half (join link while the session runs, then the replay line, and the 409) runs on a run after the start.",
      });
      return;
    }

    // Closed: from the exact start, no form; the join link while the session runs.
    await expect(seatForm(page)).toHaveCount(0);
    await expect(
      page.getByRole("heading", {
        level: 2,
        name: copy("closed.heading"),
        exact: true,
      }),
    ).toBeVisible();
    const join = page.getByRole("link", {
      name: copy("closed.joinCta"),
      exact: true,
    });
    if (renderedAt < EVENT_ENDS_AT) {
      await expect(
        page.getByText(copy("closed.eyebrow"), { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText(copy("closed.body"), { exact: true }),
      ).toBeVisible();
      await expect(join).toHaveAttribute("href", JOIN_PATH);
    } else {
      await expect(join, "no join link after the session's end").toHaveCount(0);
      await expect(
        page.getByText(copy("closed.eyebrow"), { exact: true }),
      ).toHaveCount(0);
    }
    const replayLink = page.getByRole("link", {
      name: copy("closed.replayCta"),
      exact: true,
    });
    const replayPending = page.getByText(copy("closed.replayPending"), {
      exact: true,
    });
    expect(
      (await replayLink.count()) + (await replayPending.count()),
      "exactly one replay line",
    ).toBe(1);
    if ((await replayLink.count()) > 0) {
      await expect(replayLink).toHaveAttribute("href", REPLAY_PATH);
    }
    if (isMobile) {
      testInfo.annotations.push({
        type: "note",
        description: "The 409 half runs once, on desktop.",
      });
      return;
    }
    const email = await liveSignupAddress(target, "WB-003");
    const refused = await postSignup(api, seatBody({ email }));
    if (refused.status() === 503) {
      providerHalfUnavailable(
        target,
        "WB-003's 409 refusal after the start",
        LIMITER_SETTINGS,
      );
    }
    await expectRefusal(refused, {
      status: 409,
      code: "closed",
      label: "a valid sign-up after the start",
      mustNotContain: [email],
    });
  },
);
