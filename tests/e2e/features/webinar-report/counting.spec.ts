import { test, expect } from "../../harness/fixtures";
import { identity } from "../../harness/identities";
import { memberOf } from "../../harness/mailchimp";
import { preflightRecord } from "../../harness/run-record";
import {
  EVENT,
  LANDING_PATH,
  SIGNUP_SETTINGS,
  WEBINAR_LABEL,
  deploymentFacts,
  mailchimpOnTarget,
  providerHalfUnavailable,
  requireCampaignState,
} from "../webinar-campaign/shared";
import {
  ARRIVAL_PATH,
  REPORT_PATH,
  ROBOT_AGENT,
  SOURCE_KEYS,
  TRACKED_LINKS,
  countsFor,
  expectArrivalAnswer,
  expectVisitStored,
  holdArrivalsInBrowser,
  isArrivalPost,
  newDeviceContext,
  openSignedInReport,
  optInToCounting,
  personRowsSince,
  postArrival,
  readReportNumbers,
  readTrackedLinks,
  reportCopy,
  requireCollection,
  requireReportOn,
  requireTestDbTarget,
  requireTestStore,
  rowLabel,
  settle,
  sourceSent,
  tabSourceKey,
  trackedLink,
  trackedPath,
  trackedQuery,
  waitForCounter,
  watchArrivals,
  type SourceKey,
} from "./shared";

/**
 * Section H (sprint W2) — counting: each tracked link counts in its own row
 * (WB-017), one visit per tab (WB-018), and each person once, with test
 * addresses never counted (WB-019).
 *
 * WB-017 is TEST-DB: it opens the eight links for real, adding eight visits
 * to the TEST store, which WB-023's clearing proof clears later in this
 * folder only on a run that reserved the store (E2E_REPORT_RESET_RESERVED)
 * and while the period's counts match what this run stored, row by row
 * (counts cannot tell another rehearsal's rows from this run's when they
 * match; the reservation vouches for that); otherwise they stay until
 * someone uses "Start again". WB-018 answers
 * every arrival request inside the browser, so it writes nothing and runs
 * at 390 px too. WB-019 only reads: its accepted
 * sign-up is the run's one live sign-up, WB-004's.
 *
 * The first line that signs in to /report (normally WB-017) keeps its
 * session in memory for the later lines, so the run spends as few password
 * attempts as it can before WB-021's limit probe (report.spec.ts).
 */

test(
  "WB-017 each of the seven tracked links counts its visit in its own row of the report, and a link without a source counts under “Other / unknown”",
  {
    tag: ["@WB-017", "@webinar-campaign", "@webinar-report", "@desktop-only"],
    annotation: {
      type: "note",
      description:
        "TEST-DB: eight real visits (each tracked link once, then plain /conversation) in a fresh tab each with the Preview opt-in, after the report's store is confirmed to be the TEST project. The links are opened on the Preview itself — each copy-ready link's path and query — never on the site address they name. The normalisation rules (case and spaces, fb/ig aliases, paid vs organic, unknown sources, the whole-domain referrer fallback incl. lnkd.in) are unit-tested (tests/unit/webinar-report.test.mjs §1).",
    },
  },
  async ({ page, api, browser, target }, testInfo) => {
    test.setTimeout(240_000);
    requireTestDbTarget(target, "WB-017");
    await requireCampaignState(
      api,
      testInfo,
      "WB-017",
      ["open"],
      "visits are counted only while registration is open",
    );
    await requireCollection(
      api,
      target,
      testInfo,
      "WB-017",
      "on",
      "the line covers a deployment with counting switched on",
    );
    await requireReportOn(api, target, testInfo, "WB-017");
    await openSignedInReport(page, target, "WB-017");
    await requireTestStore(page, "WB-017");

    await test.step("the report lists the seven approved links, each with its copy button", async () => {
      const links = await readTrackedLinks(page);
      expect(
        links.map((link) => link.label),
        "one link per platform row, in the table's order",
      ).toEqual(TRACKED_LINKS.map((link) => rowLabel(link.key)));
      const siteUrl = deploymentFacts().siteUrl;
      links.forEach((link, index) => {
        const approved = TRACKED_LINKS[index];
        let url: URL | null = null;
        try {
          url = new URL(link.url);
        } catch {
          url = null;
        }
        expect(url !== null, `${link.label}: an absolute address`).toBe(true);
        const parsed = url as URL;
        expect(parsed.pathname, `${link.label}: the campaign page`).toBe(
          LANDING_PATH,
        );
        expect(parsed.search, `${link.label}: its approved parameters`).toBe(
          trackedQuery(approved),
        );
        if (siteUrl) {
          expect(
            parsed.origin,
            `${link.label}: the deployment's own site address`,
          ).toBe(new URL(siteUrl).origin);
        }
      });
      if (!siteUrl) {
        testInfo.annotations.push({
          type: "note",
          description: `The deployment reports no NEXT_PUBLIC_SITE_URL; the copy-ready links use the site's default address (${new URL(links[0]?.url ?? target.origin).origin}).`,
        });
      }
      const section = page.getByRole("main").getByRole("region", {
        name: reportCopy("links.heading"),
        exact: true,
      });
      for (const link of TRACKED_LINKS) {
        await expect(
          section.getByRole("button", {
            name: `${reportCopy("links.copy")} ${rowLabel(link.key)}`,
            exact: true,
          }),
          `${rowLabel(link.key)}: its copy button`,
        ).toHaveCount(1);
      }
    });

    const before = await readReportNumbers(page);
    const visits: { key: SourceKey; path: string }[] = [
      ...TRACKED_LINKS.map((link) => ({
        key: link.key,
        path: trackedPath(link),
      })),
      { key: "other", path: LANDING_PATH },
    ];
    const visitor = await newDeviceContext(browser, target, false);
    try {
      await optInToCounting(visitor);
      for (const visit of visits) {
        await test.step(`${rowLabel(visit.key)}: ${visit.path}`, async () => {
          const tab = await visitor.newPage();
          try {
            const answered = tab.waitForResponse(
              (response) => isArrivalPost(response.request(), target),
              { timeout: 30_000 },
            );
            await tab.goto(visit.path);
            const response = await answered;
            await expectVisitStored(response, visit.path);
            expect(
              sourceSent(response.request(), visit.path),
              `${visit.path}: the key the page sends`,
            ).toBe(visit.key);
          } finally {
            await tab.close();
          }
        });
      }
    } finally {
      await visitor.close();
    }

    await page.goto(REPORT_PATH);
    const after = await readReportNumbers(page);
    for (const key of SOURCE_KEYS) {
      expect(
        countsFor(after, key).visits - countsFor(before, key).visits,
        `${rowLabel(key)}: exactly one more visit`,
      ).toBe(1);
    }
    expect(
      after.total.visits - before.total.visits,
      "eight more visits in total",
    ).toBe(SOURCE_KEYS.length);
  },
);

test(
  "WB-018 one visit per browser tab: reloading, going back or moving around the site in the same tab never counts twice, a new tab counts once more, and robots, automated browsers and pages pre-loaded but never opened are not counted",
  {
    tag: ["@WB-018", "@webinar-campaign", "@webinar-report"],
    annotation: {
      type: "note",
      description:
        "Every arrival request a page sends is answered inside the browser with the endpoint's 204, so nothing reaches the store and the line runs on desktop and at 390 px. A pre-loaded page is simulated through the browser's own prerender contract (document.prerendering stays true until a prerenderingchange event): Playwright cannot drive a real speculative prerender. The two server checks — a robot's user agent and a prefetch — answer 204 before the limiter and the store; that nothing is stored for them is unit-proven (§8 steps 7–8), as are the tab rules (§2: fresh, reload, back, a child opened directly or via another BF page, blocked storage).",
    },
  },
  async ({ page, context, api, browser, target, isMobile }, testInfo) => {
    test.setTimeout(240_000);
    await requireCampaignState(
      api,
      testInfo,
      "WB-018",
      ["open"],
      "visits are counted only while registration is open",
    );
    await requireCollection(
      api,
      target,
      testInfo,
      "WB-018",
      "on",
      "the line covers a deployment with counting switched on (with counting off the page sends nothing at all, which WB-024 covers)",
    );

    await optInToCounting(context);
    const sent = watchArrivals(context, target);
    const hold = await holdArrivalsInBrowser(context);
    const linkedin = trackedLink("linkedin");

    await test.step("a tab's first visit sends one arrival, with only its key", async () => {
      await page.goto(trackedPath(linkedin));
      await expect
        .poll(() => sent.length, {
          message: "the first visit in a tab sends one arrival",
          timeout: 20_000,
        })
        .toBe(1);
      expect(sourceSent(sent[0], "the first visit")).toBe("linkedin");
    });

    await test.step("the same tab never counts twice: reload, back and forward, other pages", async () => {
      await page.reload();
      await settle(page);
      expect(sent.length, "after a reload").toBe(1);
      await page.goto("/about");
      await settle(page);
      await page.goBack();
      await settle(page);
      expect(new URL(page.url()).pathname, "back on the campaign page").toBe(
        LANDING_PATH,
      );
      expect(sent.length, "after going back from another BF page").toBe(1);
      await page.goForward();
      await settle(page);
      await page.goBack();
      await settle(page);
      expect(sent.length, "after forward and back again").toBe(1);
      await page.goto(LANDING_PATH);
      await settle(page);
      expect(sent.length, "after opening the page again in the same tab").toBe(
        1,
      );
    });

    await test.step("a new tab counts once more", async () => {
      const second = await context.newPage();
      try {
        await second.goto(LANDING_PATH);
        await expect
          .poll(() => sent.length, {
            message: "a new tab sends one arrival",
            timeout: 20_000,
          })
          .toBe(2);
        expect(
          sourceSent(sent[1], "a new tab with no source and no referrer"),
        ).toBe("other");
        await second.reload();
        await settle(second);
        expect(sent.length, "after reloading the new tab").toBe(2);
      } finally {
        await second.close();
      }
    });

    await test.step("a tab opened from this one counts once, directly or via another BF page", async () => {
      // Whether this browser copies sessionStorage into a tab opened from
      // this one decides which key the child sends (inherited, or derived).
      await page.evaluate(() =>
        window.sessionStorage.setItem("launch-gate:clone-probe", "1"),
      );
      const routes = [
        { label: "a child tab", first: LANDING_PATH },
        {
          label: "a child tab that opens another BF page first",
          first: "/about",
        },
      ];
      for (const route of routes) {
        const count = sent.length;
        const [child] = await Promise.all([
          page.waitForEvent("popup"),
          page.evaluate((address) => {
            window.open(address, "_blank");
          }, route.first),
        ]);
        try {
          await child.waitForLoadState("load");
          if (route.first !== LANDING_PATH) {
            await settle(child);
            expect(sent.length, `${route.label}: another BF page`).toBe(count);
            await child.goto(LANDING_PATH);
          }
          await expect
            .poll(() => sent.length, {
              message: `${route.label} sends one arrival`,
              timeout: 20_000,
            })
            .toBe(count + 1);
          const cloned = await child.evaluate(
            () =>
              window.sessionStorage.getItem("launch-gate:clone-probe") === "1",
          );
          expect(
            sourceSent(sent[count], route.label),
            cloned
              ? `${route.label} inherits the opener's key`
              : `${route.label} without copied storage derives its own key`,
          ).toBe(cloned ? "linkedin" : "other");
          testInfo.annotations.push({
            type: "note",
            description: `${route.label}: this browser ${cloned ? "copied" : "did not copy"} the opener's sessionStorage.`,
          });
          await child.reload();
          await settle(child);
          expect(sent.length, `${route.label}: after a reload`).toBe(count + 1);
        } finally {
          await child.close();
        }
      }
    });

    await test.step("a page pre-loaded but never opened sends nothing until it is opened", async () => {
      const preloaded = await context.newPage();
      try {
        await preloaded.addInitScript(() => {
          let opened = false;
          try {
            Object.defineProperty(document, "prerendering", {
              configurable: true,
              get: () => !opened,
            });
          } catch {
            // Reported below: the simulation would not be in effect.
          }
          (
            window as unknown as { launchGateOpen?: () => void }
          ).launchGateOpen = () => {
            opened = true;
            document.dispatchEvent(new Event("prerenderingchange"));
          };
        });
        const count = sent.length;
        await preloaded.goto(trackedPath(trackedLink("whatsapp")));
        expect(
          await preloaded.evaluate(
            () =>
              (document as Document & { prerendering?: boolean })
                .prerendering === true,
          ),
          "the page reads as still prerendering",
        ).toBe(true);
        await settle(preloaded);
        expect(sent.length, "while the page is pre-loaded").toBe(count);
        expect(
          await preloaded.evaluate(
            (key) => window.sessionStorage.getItem(key),
            tabSourceKey(),
          ),
          "the counter waits for the page to be opened",
        ).toBeNull();
        await preloaded.evaluate(() =>
          (
            window as unknown as { launchGateOpen?: () => void }
          ).launchGateOpen?.(),
        );
        await expect
          .poll(() => sent.length, {
            message: "once opened, the page counts once",
            timeout: 20_000,
          })
          .toBe(count + 1);
        expect(sourceSent(sent[count], "an opened pre-loaded page")).toBe(
          "whatsapp",
        );
      } finally {
        await preloaded.close();
      }
    });

    expect(
      hold.held(),
      "every arrival request was answered inside the browser (none reached the target)",
    ).toBe(sent.length);

    await test.step("an automated browser without the e2e opt-in sends nothing", async () => {
      const automated = await newDeviceContext(browser, target, isMobile);
      try {
        const automatedSent = watchArrivals(automated, target);
        await holdArrivalsInBrowser(automated);
        const tab = await automated.newPage();
        await tab.goto(trackedPath(linkedin));
        expect(
          await tab.evaluate(() => navigator.webdriver),
          "this browser reports navigator.webdriver",
        ).toBe(true);
        await waitForCounter(tab, "an automated browser");
        expect(automatedSent.length, "requests sent").toBe(0);
      } finally {
        await automated.close();
      }
    });

    await test.step("a robot's user agent sends nothing, even with the opt-in", async () => {
      const robot = await newDeviceContext(browser, target, isMobile, {
        userAgent: ROBOT_AGENT,
      });
      try {
        await optInToCounting(robot);
        const robotSent = watchArrivals(robot, target);
        await holdArrivalsInBrowser(robot);
        const tab = await robot.newPage();
        await tab.goto(trackedPath(linkedin));
        await waitForCounter(tab, "a robot");
        expect(robotSent.length, "requests sent").toBe(0);
      } finally {
        await robot.close();
      }
    });

    await test.step("the server ignores a robot or a prefetch: 204 before the limiter and the store", async () => {
      await expectArrivalAnswer(
        await postArrival(
          api,
          { source: "other" },
          { headers: { "user-agent": ROBOT_AGENT } },
        ),
        { status: 204 },
        `POST ${ARRIVAL_PATH} with a robot's user agent`,
      );
      await expectArrivalAnswer(
        await postArrival(
          api,
          { source: "other" },
          { headers: { "sec-purpose": "prefetch;prerender" } },
        ),
        { status: 204 },
        `POST ${ARRIVAL_PATH} marked as a prefetch`,
      );
    });
  },
);

test(
  "WB-019 each person counts once, credited to the platform of their first registration; registering again from another link changes nothing; test addresses (containing “+bf-e2e-”) are not counted",
  {
    tag: ["@WB-019", "@webinar-campaign", "@webinar-report", "@desktop-only"],
    annotation: {
      type: "note",
      description:
        "TEST-DB, read-only. The accepted sign-up with a +bf-e2e- address is the run's one live sign-up, WB-004's (webinar-campaign/seat-signup.spec.ts; SHARED audience, one per run by owner decision), read back here as WB-009 does. The line then counts the TEST store's person rows for this webinar created or registered since the run's preflight (E2E_SUPABASE_URL / E2E_SUPABASE_SECRET_KEY, TEST project only; counts, never a person code): there must be none. Run on a Preview that no one else is signing up on. The first-registration credit and the unchanged repeat (Instagram then LinkedIn → one registration, credited to Instagram) are the TEST proof (docs/test-reports/2026-12-01-w2-test-sql-proof.md, #23) and the unit oracle (§11).",
    },
  },
  async ({ page, api, target }, testInfo) => {
    test.setTimeout(120_000);
    requireTestDbTarget(target, "WB-019");
    await requireCampaignState(
      api,
      testInfo,
      "WB-019",
      ["open"],
      "the line's accepted sign-up (WB-004's) happens only while registration is open",
    );
    await requireCollection(
      api,
      target,
      testInfo,
      "WB-019",
      "on",
      "test addresses are left out of the counting that BF_REPORT_COLLECT switches on",
    );
    await requireReportOn(api, target, testInfo, "WB-019");
    await openSignedInReport(page, target, "WB-019");
    await requireTestStore(page, "WB-019");

    if (!mailchimpOnTarget()) {
      providerHalfUnavailable(
        target,
        "WB-019's accepted sign-up (the run's one live sign-up, WB-004's)",
        SIGNUP_SETTINGS,
      );
    }
    const member = await memberOf(target, identity("signup", WEBINAR_LABEL));
    expect(
      member !== null && member.tags.includes(EVENT.seatTag),
      "the run's accepted sign-up with a +bf-e2e- address (WB-004, the run's one live sign-up) must exist with the seat tag — run WB-004 first, in the same run",
    ).toBe(true);

    const since = preflightRecord().checkedAt;
    const rows = await personRowsSince(target, EVENT.id, since);
    expect(
      rows,
      "no person row for this webinar was created or registered during the run (its accepted sign-up used a +bf-e2e- address)",
    ).toEqual({ created: 0, registered: 0 });
    testInfo.annotations.push({
      type: "note",
      description: `TEST store: 0 person rows created or registered for ${EVENT.id} since the preflight (${since}).`,
    });
  },
);
