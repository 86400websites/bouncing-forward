import { test, expect } from "../../harness/fixtures";
import {
  FIRST_NAME,
  LAST_NAME,
  LIMITER_SETTINGS,
  browserOnlyAddress,
  captureSignupBody,
  clearSignupRoutes,
  confirmationSection,
  copy as campaignCopy,
  expectRefusal,
  fillSeatForm,
  postSignup,
  providerHalfUnavailable,
  requireCampaignState,
  seatBody,
  seatForm,
  stubSignupAnswer,
  submitButton,
} from "../webinar-campaign/shared";
import {
  ARRIVAL_PATH,
  COUNT_OPT_IN_KEY,
  expectArrivalAnswer,
  failArrivalsInBrowser,
  optInToCounting,
  postArrival,
  requireCollection,
  settle,
  trackedLink,
  trackedPath,
  waitForCounter,
  watchArrivals,
} from "./shared";

/**
 * Section H (sprint W2) — the sign-up never depends on the report (WB-020),
 * and nothing is counted until counting is switched on (WB-024).
 *
 * Nothing here writes anywhere: the seat form's requests are answered or
 * aborted inside the browser, the page's arrival requests are failed inside
 * the browser, and every request sent to the sign-up address carries an
 * address the server refuses before Mailchimp. Those refusals come after
 * the sign-up address's per-address window (10 per 10 minutes), which
 * WB-011's bounded probe (webinar-campaign/signup-guards.spec.ts) uses up
 * earlier in a full run: WB-020 then records that the live comparison could
 * not run and leaves it to its approved proof, the unit suite. This file
 * never signs in to /report.
 */

/**
 * Every field the seat form sends besides the tab's key (WB-009): W1's,
 * and W3's `webinar` (the webinar the form shows, never a tag).
 */
const W1_FIELDS = [
  "bf_trap",
  "country",
  "email",
  "first_name",
  "intent",
  "last_name",
  "session",
  "webinar",
];

test(
  "WB-020 saving a seat never depends on the report: with counting switched off, the report's database down or a strange source value, the sign-up gives exactly the same answer and the same emails as before W2",
  {
    tag: ["@WB-020", "@webinar-campaign", "@webinar-report"],
    annotation: {
      type: "note",
      description:
        "The approved proof is the unit suite with a fake store and a fake Mailchimp (§9 W1 sign-up unchanged; §9 handler: a store that hangs or fails adds at most the budget and changes nothing else): the same status, body and Mailchimp calls with the report off, failing, timing out or hanging, and with an unknown or missing source. Here, without writing anything: the form works the same while the page's counter fails, sending W1's fields plus only the tab's key; and, on desktop, the sign-up address answers byte for byte the same with no source, an unknown source or a key (refusals before Mailchimp).",
    },
  },
  async ({ page, context, api, target, isMobile }, testInfo) => {
    test.setTimeout(120_000);
    await requireCampaignState(
      api,
      testInfo,
      "WB-020",
      ["open"],
      "a seat can be saved only while registration is open",
    );

    await test.step("the form works the same while the counter fails, and sends W1's fields plus the tab's key", async () => {
      const blocked = await failArrivalsInBrowser(context);
      const email = browserOnlyAddress("WB-020");
      const capture = await captureSignupBody(page);
      await page.goto(trackedPath(trackedLink("instagram")));
      const form = seatForm(page);
      await fillSeatForm(form, {
        firstName: FIRST_NAME,
        lastName: LAST_NAME,
        email,
      });
      await submitButton(form).click();
      await expect(
        form.getByText(campaignCopy("errors.network"), { exact: true }),
        "a request that never got an answer shows W1's message",
      ).toBeVisible();
      const sent = capture.body();
      expect(sent, "the form's request was not captured").not.toBeNull();
      expect(
        Object.keys(sent ?? {}).sort(),
        "W1's fields plus only the tab's key — never a tag, list or status",
      ).toEqual([...W1_FIELDS, "source"].sort());
      expect(sent?.source, "the key of the link this tab came from").toBe(
        "instagram",
      );
      await clearSignupRoutes(page);
      const stub = await stubSignupAnswer(page, { emailable: true });
      await submitButton(form).click();
      await expect(
        confirmationSection(page, FIRST_NAME),
        "W1's confirmation, whatever the counter did",
      ).toBeVisible();
      expect(stub.stubbed(), "the sign-up was answered in the browser").toBe(1);
      await clearSignupRoutes(page);
      testInfo.annotations.push({
        type: "note",
        description: `The page's arrival requests failed inside the browser: ${blocked.failed()} (none while counting is off).`,
      });
    });

    if (isMobile) {
      testInfo.annotations.push({
        type: "note",
        description:
          "The sign-up address's answers are compared once, on desktop (each request counts against its per-address window).",
      });
      return;
    }

    const variants = [
      { label: "no source (a W1 page)", body: seatBody() },
      {
        label: "an unknown source",
        body: seatBody({ source: "launch-gate-unknown" }),
      },
      {
        label: "a key in mixed case with spaces",
        body: seatBody({ source: " LinkedIn " }),
      },
      { label: "the Other key", body: seatBody({ source: "other" }) },
    ];
    const first = await postSignup(api, variants[0].body);
    if (first.status() === 503) {
      await expectRefusal(first, {
        status: 503,
        code: "not_configured",
        label: "a sign-up while the rate-limit store is missing",
      });
      providerHalfUnavailable(
        target,
        "WB-020's live comparison of the sign-up address's answers (they come after its rate-limit step)",
        LIMITER_SETTINGS,
      );
    }
    if (first.status() === 429) {
      testInfo.annotations.push({
        type: "note",
        description:
          "Live comparison not run: the sign-up address's per-address window (10 per 10 minutes) is used up — WB-011's bounded probe earlier in this run. Its approved proof is the unit suite; `--grep @WB-020` more than 10 minutes later compares the answers live.",
      });
      return;
    }

    await test.step("the sign-up address gives the same answer with no source, an unknown source or a key", async () => {
      await expectRefusal(first, {
        status: 400,
        code: "invalid_email",
        field: "email",
        label: variants[0].label,
      });
      const reference = await first.text();
      for (const variant of variants.slice(1)) {
        const res = await postSignup(api, variant.body);
        if (res.status() === 429) {
          testInfo.annotations.push({
            type: "note",
            description: `Live comparison stopped at “${variant.label}”: the per-address window ran out (shared with WB-011's probe); the earlier variants matched.`,
          });
          return;
        }
        await expectRefusal(res, {
          status: 400,
          code: "invalid_email",
          field: "email",
          label: variant.label,
        });
        expect(
          await res.text(),
          `${variant.label}: byte for byte the answer without a source`,
        ).toBe(reference);
      }
    });
  },
);

test(
  "WB-024 until counting is switched on (BF_REPORT_COLLECT), nothing is counted or recorded",
  {
    tag: ["@WB-024", "@webinar-campaign", "@webinar-report"],
    annotation: {
      type: "note",
      description:
        "Read-only, on a deployment with the campaign switched on and BF_REPORT_COLLECT unset or not on. The sign-up half — an accepted sign-up adds no person row and makes no report request at all — is unit-proven (§9 hook: skipped with no request when collection is off; §9 W1 sign-up unchanged): a spec may only sign up with a +bf-e2e- address, which is never recorded anyway, so it could not tell the two rules apart.",
    },
  },
  async ({ page, context, api, target }, testInfo) => {
    const campaign = await requireCampaignState(
      api,
      testInfo,
      "WB-024",
      ["open", "closed"],
      "the arrival address and the page's counter exist only while the campaign is switched on",
    );
    await requireCollection(
      api,
      target,
      testInfo,
      "WB-024",
      "off",
      "the line covers a deployment with counting switched off (BF_REPORT_COLLECT unset or not on)",
    );

    await test.step("the arrival address answers 404 to every method", async () => {
      await expectArrivalAnswer(
        await postArrival(api, { source: "linkedin" }),
        { status: 404, code: "not_found" },
        `POST ${ARRIVAL_PATH} from this site's page`,
      );
      for (const method of [
        "GET",
        "HEAD",
        "PUT",
        "PATCH",
        "DELETE",
        "OPTIONS",
      ]) {
        const res = await api.fetch(ARRIVAL_PATH, {
          method,
          headers: { origin: api.origin },
        });
        expect(res.status(), `${method} ${ARRIVAL_PATH}`).toBe(404);
      }
    });

    if (campaign !== "open") {
      testInfo.annotations.push({
        type: "note",
        description:
          "Registration has closed: the page no longer carries the counter, so the page half has nothing to send.",
      });
      return;
    }

    await test.step("the open page sends no arrival request, even with the e2e opt-in", async () => {
      await optInToCounting(context);
      const sent = watchArrivals(context, target);
      await page.goto(trackedPath(trackedLink("linkedin")));
      expect(
        await page.evaluate(
          (key) => window.localStorage.getItem(key),
          COUNT_OPT_IN_KEY,
        ),
        "the e2e opt-in is set, so only counting being off can stop the page",
      ).toBe("1");
      await waitForCounter(page, "the open page");
      expect(sent.length, "arrival requests after a first visit").toBe(0);
      await page.reload();
      await settle(page);
      expect(sent.length, "arrival requests after a reload").toBe(0);
    });
  },
);
