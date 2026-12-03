import { existsSync } from "node:fs";
import type { APIResponse, Page } from "@playwright/test";
import { fillQuietly, statePath } from "../../harness/auth";
import { test, expect } from "../../harness/fixtures";
import { identity } from "../../harness/identities";
import { memberOf } from "../../harness/mailchimp";
import { headMeta } from "../../harness/pages";
import { openAs } from "../../harness/roles";
import type { ResolvedTarget } from "../../harness/target";
import {
  EVENT,
  WEBINAR_LABEL,
  copy as campaignCopy,
  expectNoHorizontalScroll,
  fill,
  mailchimpOnTarget,
  readCampaignState,
} from "../webinar-campaign/shared";
import {
  LOGIN_PATH,
  LOGOUT_PATH,
  REPORT_PATH,
  RESET_PATH,
  SESSION_COOKIE,
  SOURCE_KEYS,
  START_AGAIN_PATH,
  TRACKED_LINKS,
  WRONG_PASSWORD,
  FOREIGN_ORIGIN,
  countsFor,
  expectConsistentNumbers,
  expectNoCounts,
  expectNoindex,
  expectNoNumbers,
  expectOnTarget,
  expectPlainRefusal,
  expectPrivateAnswer,
  expectRedirectToReport,
  expectSeeOther,
  expectSignInOnly,
  expectVisitStored,
  forgetVisitsStored,
  formatCount,
  isArrivalPost,
  newDeviceContext,
  openSignedInReport,
  optInToCounting,
  postReportForm,
  readCollectionState,
  readReportNumbers,
  readReportState,
  readTrackedLinks,
  reportCopy,
  reportPassword,
  reportStoreHost,
  reportUnavailable,
  requireReportOn,
  requireTestDbTarget,
  requireTestStore,
  rowLabel,
  sessionClient,
  signInForm,
  signOutForm,
  submitAndFollow,
  visitsByRow,
  visitsStoredHere,
  type ReportNumbers,
} from "./shared";
import {
  EMPTY_PERIOD_MARKER,
  RESET_RESERVED_VARIABLE,
  resetOwnershipRefusal,
  resetReservationRefusal,
} from "./guards";

/**
 * Section H (sprint W2) — the private report: honest when something is
 * wrong (WB-022), a safe "start again" (WB-023, in two tests: its refusals,
 * then its clearing proof), and private, with a limit on wrong passwords
 * (WB-021).
 *
 * Order matters, and the tests run in the order written: every password
 * attempt — a sign-in, and each reset sent with a session (the limiter
 * comes before the tick and the password) — counts against the report's
 * per-address window (10 per 15 minutes). WB-021's limit probe uses the
 * rest of that window, so it comes last. Before it, a run spends at most
 * six: one sign-in (normally WB-017's, in counting.spec.ts, earlier in this
 * folder; WB-019, WB-022, both WB-023 tests and WB-021 itself reuse the
 * session it keeps in memory), WB-023's two refusals that reach the limiter
 * (without the tick, and a wrong password), and its clearing proof's three
 * real resets (the stale case, the clear and the repeat; none unless the
 * store is reserved, the campaign is open and counting is on).
 * A failed test starts a new worker, which signs in once more.
 * sign-up.spec.ts, which runs after this file, never signs in. A re-run
 * within 15 minutes of WB-021 meets "Too many attempts" and says so.
 *
 * WB-023's refusals never send a real reset: each carries an empty period's
 * marker (0.0.0.0), and the test never keeps or sends the period's own. Its
 * clearing proof is TEST-DB and destructive: it really clears this webinar's
 * numbers in the TEST store (WB-017's visits from earlier in the run
 * included), after the Preview's store is confirmed to be the TEST project —
 * but only when the operator reserved that store for the run
 * (E2E_REPORT_RESET_RESERVED names this webinar and the run's commit;
 * guards.ts, decision 3), the campaign is open with counting on, and, before
 * each real reset, the period's counts match what this run stored, row by
 * row (decision 2). Counts cannot tell another rehearsal's rows from this
 * run's when they match; the reservation vouches for that. Otherwise it is
 * reported skipped, so the clearing is unproven on that run, and nothing
 * more is deleted (if it stops at the repeat's check, only the clear, of
 * this run's counted rows, deleted anything). A pass means all three real
 * resets ran.
 */

/** The run's test member (WB-004's), when this run can read it back. */
async function runMember(
  target: ResolvedTarget,
): Promise<{ status: string; tags: string[] } | null> {
  if (!mailchimpOnTarget() || !target.mailchimp || !target.ownerMailbox) {
    return null;
  }
  const member = await memberOf(target, identity("signup", WEBINAR_LABEL));
  return member
    ? { status: member.status, tags: [...member.tags].sort() }
    : null;
}

test(
  "WB-022 the report is honest when something is wrong: numbers that cannot be loaded are never shown as zeros, missing settings say it is switched off, and the rest of the site is unaffected either way",
  {
    tag: ["@WB-022", "@webinar-campaign", "@webinar-report"],
    annotation: {
      type: "note",
      description:
        "Each half runs on the deployment state it needs: “switched off” where a report setting is missing or too weak, the load-failed page where the signed-in report's store does not answer (desktop, signed in). One deployment can show only one of them; the other half — and that a switched-off report makes no store request, and that a failing, timing-out or hanging store shows the load-failed page — are unit-proven (§10 /report off, §10 /report load failed, §10 loadReport failed).",
    },
  },
  async ({ page, api, target, isMobile }, testInfo) => {
    test.setTimeout(120_000);
    const { state, evidence } = await readReportState(api);
    testInfo.annotations.push({ type: "report-state", description: evidence });

    if (state === "off") {
      await test.step("a missing or weak setting: “The report is switched off.” and no number", async () => {
        const res = await page.goto(REPORT_PATH);
        expect(res?.status(), "GET /report").toBe(200);
        expect(
          res?.headers()["cache-control"] ?? "",
          "GET /report: Cache-Control",
        ).toContain("no-store");
        await expectNoindex(page, "the switched-off report");
        await expect(
          page.getByRole("main").getByRole("heading", { level: 1 }),
        ).toHaveText(reportCopy("off.heading"));
        await expect(
          signInForm(page),
          "no password form while switched off",
        ).toHaveCount(0);
        await expectNoNumbers(page, "the switched-off report");
        await expectRedirectToReport(
          await api.get(START_AGAIN_PATH),
          api.origin,
          "GET /report/start-again while switched off",
        );
        // Answered before the password-attempt limiter and the store.
        expectSeeOther(
          await postReportForm(api, LOGIN_PATH, { password: WRONG_PASSWORD }),
          REPORT_PATH,
          "a sign-in while switched off",
        );
      });
      testInfo.annotations.push({
        type: "note",
        description:
          "Switched off: the load-failed half needs a deployment whose report is on and whose store fails; it is unit-proven.",
      });
    } else if (isMobile) {
      testInfo.annotations.push({
        type: "note",
        description:
          "The report is switched on: the signed-in half runs once, on desktop (every sign-in counts against the password window); the switched-off half is unit-proven.",
      });
    } else {
      // Checked before any step: a local run without the password skips here.
      reportPassword(target, "WB-022's signed-in half");
      await test.step("signed in: numbers that cannot be loaded are never shown as zeros", async () => {
        await openSignedInReport(page, target, "WB-022");
        const failed = page.getByRole("main").getByRole("heading", {
          level: 2,
          name: reportCopy("loadFailed.heading"),
          exact: true,
        });
        if ((await failed.count()) > 0) {
          await expect(failed).toBeVisible();
          await expectNoCounts(page, "the load-failed report");
          await expect(
            page.getByRole("main").getByRole("link", {
              name: reportCopy("actions.startAgain"),
              exact: true,
            }),
            "no “start again” without numbers",
          ).toHaveCount(0);
          testInfo.annotations.push({
            type: "note",
            description:
              "Load-failed state observed: the error heading, no table and no headline values.",
          });
        } else {
          await expect(
            page.getByRole("main").getByRole("table", {
              name: reportCopy("table.caption"),
              exact: true,
            }),
            "a report that is neither loaded nor load-failed",
          ).toHaveCount(1);
          testInfo.annotations.push({
            type: "note",
            description:
              "The report is switched on and its store answered (loaded): the load-failed and switched-off halves are unit-proven.",
          });
        }
      });
    }

    await test.step("the rest of the site is unaffected", async () => {
      expect((await api.get("/")).status(), "the home page").toBe(200);
      const campaign = await readCampaignState(api);
      testInfo.annotations.push({
        type: "campaign-state",
        description: campaign.evidence,
      });
      if (campaign.state === "dormant") {
        testInfo.annotations.push({
          type: "note",
          description:
            "The campaign is switched off on this deployment, so /conversation answers 404 by W1's design (WB-001), whatever the report's state; it is not checked for 200 here.",
        });
      } else {
        expect((await api.get("/conversation")).status(), "/conversation").toBe(
          200,
        );
      }
    });
  },
);

/** A period as the confirmation page shows it: what its reset would clear. */
type Period = {
  /** The signed-in report's numbers, read just before the page opened. */
  readonly shown: ReportNumbers;
  /** The page's hidden fields: exactly what its reset sends. */
  readonly campaign: string;
  readonly marker: string;
};

/** The confirmation page (/report/start-again) on `page`: its parts and checks. */
function startAgainPage(page: Page) {
  const main = page.getByRole("main");
  // The form that posts to this site's own /report/reset.
  const resetForm = () => main.locator(`form[action="${RESET_PATH}"]`);

  /** Opens the confirmation page; returns the period it shows. */
  const openStartAgain = async (shown: ReportNumbers) => {
    await page.goto(START_AGAIN_PATH);
    await expect(main.getByRole("heading", { level: 1 })).toHaveText(
      reportCopy("startAgain.heading"),
    );
    const phrase = (count: number, one: string, many: string) =>
      count === 1
        ? reportCopy(one)
        : fill(reportCopy(many), { count: formatCount(count) });
    await expect(
      main.getByText(
        fill(reportCopy("startAgain.body"), {
          visits: phrase(
            shown.total.visits,
            "counts.visitOne",
            "counts.visitMany",
          ),
          registrations: phrase(
            shown.total.registrations,
            "counts.registrationOne",
            "counts.registrationMany",
          ),
          title: campaignCopy("page.headline"),
        }),
        { exact: true },
      ),
      "it says exactly what is deleted",
    ).toBeVisible();
    for (const key of ["startAgain.untouched", "startAgain.tip"]) {
      await expect(
        main.getByText(reportCopy(key), { exact: true }),
      ).toBeVisible();
    }
    const campaign = await main
      .locator('input[type="hidden"][name="campaign"]')
      .inputValue();
    const marker = await main
      .locator('input[type="hidden"][name="marker"]')
      .inputValue();
    expect(campaign, "the server's own webinar").toBe(EVENT.id);
    expect(marker, "the period shown").toMatch(/^\d+\.\d+\.\d+\.\d+$/);
    return { campaign, marker };
  };

  return {
    openStartAgain,
    /** Opens /report, then the confirmation page: the period a reset would clear. */
    openPeriod: async (): Promise<Period> => {
      await page.goto(REPORT_PATH);
      const shown = await readReportNumbers(page);
      return { shown, ...(await openStartAgain(shown)) };
    },
    /** The form's hidden marker: the period its own button's reset sends. */
    markerField: () =>
      resetForm().locator('input[type="hidden"][name="marker"]'),
    confirmBox: () =>
      resetForm().getByRole("checkbox", {
        name: reportCopy("startAgain.confirm"),
        exact: true,
      }),
    passwordBox: () =>
      resetForm().getByLabel(reportCopy("startAgain.password"), {
        exact: true,
      }),
    deleteButton: () =>
      resetForm().getByRole("button", {
        name: reportCopy("startAgain.submit"),
        exact: true,
      }),
    notice: (key: string) => main.getByText(reportCopy(key), { exact: true }),
  };
}

test(
  "WB-023 “start again” is safe — its refusals: it needs the report password again and a tick, and it refuses without a session or from another site's page",
  {
    tag: ["@WB-023", "@webinar-campaign", "@webinar-report", "@desktop-only"],
    annotation: {
      type: "note",
      description:
        "Never sends a real reset: every reset it posts carries an empty period's marker (0.0.0.0), which only ever matches an empty period, so even a build that failed to refuse could not delete a row (TEST proof #30, #35). The stale case, the clear and the repeat are WB-023's clearing proof, the next test, which sends real resets only on a report store reserved for the run. Runs on a verified Preview whose report store is the TEST project.",
    },
  },
  async ({ page, api, target }, testInfo) => {
    test.setTimeout(240_000);
    requireTestDbTarget(target, "WB-023");
    await requireReportOn(api, target, testInfo, "WB-023");
    await openSignedInReport(page, target, "WB-023");
    await requireTestStore(page, "WB-023");
    const password = reportPassword(target, "WB-023");
    const session = await sessionClient(page, target);
    const {
      openStartAgain,
      markerField,
      confirmBox,
      passwordBox,
      deleteButton,
      notice,
    } = startAgainPage(page);

    // Only the page's campaign is kept: openStartAgain reads the period's
    // own marker, but it is never kept or sent here, so no reset below can
    // carry it.
    const { campaign } = await openStartAgain(await readReportNumbers(page));
    // Every reset posted here carries an empty period's marker, never the
    // one shown: the server refuses each before it reads the marker, and
    // 0.0.0.0 only ever matches an empty period, so even a build that failed
    // to refuse could not delete a row (TEST proof #30, #35).
    const refusal = {
      password,
      campaign,
      marker: EMPTY_PERIOD_MARKER,
      confirm: "yes",
    };

    await test.step("without a session: refused before anything is read", async () => {
      expectSeeOther(
        await postReportForm(api, RESET_PATH, refusal),
        `${REPORT_PATH}?m=expired`,
        "a reset without a session",
      );
      await expectRedirectToReport(
        await api.get(START_AGAIN_PATH),
        api.origin,
        "the confirmation page without a session",
      );
    });

    await test.step("from another site's page: refused", async () => {
      await expectPlainRefusal(
        await postReportForm(session, RESET_PATH, refusal, {
          origin: FOREIGN_ORIGIN,
        }),
        403,
        "responses.forbidden",
        "a reset from another site's page",
      );
      await expectPlainRefusal(
        await postReportForm(session, RESET_PATH, refusal, { origin: null }),
        403,
        "responses.forbidden",
        "a reset with no Origin",
      );
    });

    await test.step("without the tick: the page will not send it, and the server refuses it", async () => {
      // The page's own form carries the real marker of the period shown,
      // and only the browser's required tick stops its button sending it.
      // So, like every other reset here, it is made to carry an empty
      // period's marker before anything can send it: even a build that
      // dropped the tick and failed to refuse could not delete a row.
      await markerField().evaluate((field, empty) => {
        (field as HTMLInputElement).value = empty;
      }, EMPTY_PERIOD_MARKER);
      await expect(
        markerField(),
        "the page's own form now carries an empty period's marker",
      ).toHaveValue(EMPTY_PERIOD_MARKER);
      const resets: string[] = [];
      const onRequest = (request: { method(): string; url(): string }) => {
        if (
          request.method() === "POST" &&
          request.url() === `${target.origin}${RESET_PATH}`
        ) {
          resets.push(request.url());
        }
      };
      page.on("request", onRequest);
      await passwordBox().fill(WRONG_PASSWORD);
      await deleteButton().click();
      await page.waitForTimeout(1000);
      page.off("request", onRequest);
      expect(resets.length, "the form was sent without the tick").toBe(0);
      expect(
        await confirmBox().evaluate(
          (box) => (box as HTMLInputElement).validity.valueMissing,
        ),
        "the tick is required",
      ).toBe(true);

      const unticked = {
        password: refusal.password,
        campaign: refusal.campaign,
        marker: refusal.marker,
      };
      expectSeeOther(
        await postReportForm(session, RESET_PATH, unticked),
        `${START_AGAIN_PATH}?m=confirm`,
        "a reset without the tick",
      );
      await page.goto(`${START_AGAIN_PATH}?m=confirm`);
      await expect(notice("startAgainNotices.confirm")).toBeVisible();
      await expect(confirmBox()).toHaveAttribute("aria-invalid", "true");
    });

    await test.step("with a wrong password: refused", async () => {
      expectSeeOther(
        await postReportForm(session, RESET_PATH, {
          ...refusal,
          password: WRONG_PASSWORD,
        }),
        `${START_AGAIN_PATH}?m=wrong`,
        "a reset with a wrong password",
      );
      await page.goto(`${START_AGAIN_PATH}?m=wrong`);
      await expect(notice("startAgainNotices.wrong")).toBeVisible();
      await expect(passwordBox()).toHaveAttribute("aria-invalid", "true");
    });
  },
);

test(
  "WB-023 “start again” is safe — its clearing proof: with everything right it clears only this webinar's numbers, it refuses if anything changed since the page was opened or someone already cleared it, and it never touches Mailchimp, emails or anyone's seat (real resets only on a report store reserved for the run)",
  {
    tag: ["@WB-023", "@webinar-campaign", "@webinar-report", "@desktop-only"],
    annotation: {
      type: "note",
      description: `TEST-DB and destructive: it really clears this webinar's numbers in the TEST store (WB-017's visits from earlier in the run included), once the Preview's store is confirmed to be the TEST project. It sends a real reset (the stale case, the clear and the repeat) only on a run whose operator reserved that store (${RESET_RESERVED_VARIABLE} set to ${EVENT.id}, “@” and the first 7 characters of the run's commit; every Preview shares the store), only while the campaign is open with counting on, and before each one only while the period's counts match what this run stored (no sign-up record, and row by row exactly the visits this worker saw stored; counts cannot tell another rehearsal's rows from this run's when they match, so ownership rests on the reservation). Otherwise it is reported skipped, so the clearing is unproven on that run, and nothing more is deleted (if it stops at the repeat's check, only the clear, of this run's counted rows, deleted anything). The clearing, and that another webinar's rows stay, are also the TEST proof (docs/test-reports/2026-12-01-w2-test-sql-proof.md, #30–35); that the reset makes no Mailchimp request is unit-proven (§10 reset ok: one store call). When this run has a test member (WB-004's), it is read back before and after the reset.`,
    },
  },
  async ({ page, api, browser, target }, testInfo) => {
    test.setTimeout(240_000);
    requireTestDbTarget(target, "WB-023");
    // Decision 3 (guards.ts), first, before anything is read, sent or signed
    // in: counts alone cannot prove whose rows they are across resets, so a
    // real reset is sent only on a report store the operator reserved for
    // this run's commit.
    const unreserved = resetReservationRefusal(
      process.env[RESET_RESERVED_VARIABLE],
      EVENT.id,
      target.expectedSha,
    );
    if (unreserved !== null) {
      test.skip(
        true,
        `WB-023's clearing proof is unproven on this run: ${unreserved}. No real reset was sent and nothing was deleted; WB-023's refusals ran in the test before this one. Reserve the store for one run only, and only while nobody else uses this webinar's numbers in the TEST project: every Preview shares them, and the harness cannot check that.`,
      );
    }
    testInfo.annotations.push({
      type: "note",
      description: `${RESET_RESERVED_VARIABLE} names this webinar and this run's commit: the operator reserved its report store for this run.`,
    });
    // The stale case needs a visit to arrive after the page opened, and the
    // clear needs this run's own visits: both only while the campaign is open
    // with counting on. Checked before the sign-in, so a run that cannot
    // prove the clearing spends no password attempt here.
    const campaignState = await readCampaignState(api);
    const collection = await readCollectionState(api);
    if (campaignState.state !== "open" || collection.state !== "on") {
      test.skip(
        true,
        `WB-023's clearing proof is unproven on this run: it needs an open campaign with counting on (campaign ${campaignState.state}, counting ${collection.state}), so that this run stores visits to clear and one can arrive after the page opened. No real reset was sent and nothing was deleted.`,
      );
    }
    await requireReportOn(api, target, testInfo, "WB-023");
    await openSignedInReport(page, target, "WB-023");
    await requireTestStore(page, "WB-023");
    const password = reportPassword(target, "WB-023");
    const session = await sessionClient(page, target);
    const {
      openPeriod,
      markerField,
      confirmBox,
      passwordBox,
      deleteButton,
      notice,
    } = startAgainPage(page);

    /**
     * Sends the confirmation page's own reset for `period`, the period the
     * ownership guard last passed. The form must still carry exactly that
     * period's marker, checked before anything is ticked, typed or clicked,
     * so nothing in between (a reload, another page) can send a period the
     * guard never saw.
     */
    const submitReset = async (period: Period) => {
      expectOnTarget(page, target, "the start-again form");
      expect(
        await markerField().inputValue(),
        "the form sends the period the ownership check passed",
      ).toBe(period.marker);
      await confirmBox().check();
      await fillQuietly(passwordBox(), password, "report password");
      return submitAndFollow(page, target, RESET_PATH, () =>
        deleteButton().click(),
      );
    };

    let cleared = false;
    /**
     * Decision 2 (guards.ts), before each real reset: a reset clears the
     * whole period while its marker matches, so it is sent only while the
     * period's counts match what this run stored, row by row. Counts cannot
     * tell another rehearsal's rows from this run's when they match; the
     * reservation vouches for that. Otherwise the test stops here and is
     * reported skipped (unproven), never passed. The skip's reason says what
     * was deleted: the gate's report shows only the reason for a skipped
     * line, not its notes.
     */
    const requireOwnPeriod = (period: Period, next: string): void => {
      const why = resetOwnershipRefusal(
        { marker: period.marker, visits: visitsByRow(period.shown) },
        visitsStoredHere(),
      );
      if (why === null) return;
      testInfo.annotations.push({
        type: "note",
        description: `A reset clears the whole period, so it is sent only while the period's counts match what this run stored, row by row (this worker's count also starts again after any failed test); counts cannot tell another rehearsal's rows from this run's when they match, so ownership rests on the reservation. If the rows are left from an earlier run and nobody else uses this webinar's numbers in the TEST project, clear them with “Start again” on the Preview's /report, then run again at least 15 minutes later (that sign-in and reset count against the report's password window).`,
      });
      test.skip(
        true,
        `WB-023's clearing proof is unproven on this run: it stopped before ${next}, because ${why}. ${cleared ? "Only this run's counted rows were cleared (by the clear; ownership rests on the reservation), and nothing more was deleted." : "Nothing was deleted."}`,
      );
    };

    // The stale case: a real reset, refused only because a visit arrives
    // after the page opened.
    const opened = await openPeriod();
    requireOwnPeriod(opened, "the stale case");
    await test.step("a page opened before a new visit: refused as stale, nothing deleted", async () => {
      const visitor = await newDeviceContext(browser, target, false);
      try {
        await optInToCounting(visitor);
        const tab = await visitor.newPage();
        const answered = tab.waitForResponse(
          (response) => isArrivalPost(response.request(), target),
          { timeout: 30_000 },
        );
        await tab.goto("/conversation");
        await expectVisitStored(await answered, "a new visit");
      } finally {
        await visitor.close();
      }
      const landed = await submitReset(opened);
      expect(landed, "the stale page's reset").toBe(
        `${START_AGAIN_PATH}?m=stale`,
      );
      await expect(notice("startAgainNotices.stale")).toBeVisible();
      await page.goto(REPORT_PATH);
      expect(
        (await readReportNumbers(page)).total.visits,
        "nothing was deleted: the new visit is there too",
      ).toBe(opened.shown.total.visits + 1);
    });

    // The clear: only a period whose counts match what this run stored,
    // which includes the stale case's visit, so it is never empty: an empty
    // period now could only mean someone else cleared it, and the guard
    // refuses that.
    const toClear = await openPeriod();
    requireOwnPeriod(toClear, "the clear");
    await test.step("with everything right: this webinar's numbers are cleared", async () => {
      const memberBefore = await runMember(target);
      const landed = await submitReset(toClear);
      // The period's counts matched this run's, and it is now empty, so this
      // worker's count starts again.
      if (landed === `${REPORT_PATH}?m=reset-done`) {
        forgetVisitsStored();
        cleared = true;
      }
      expect(landed, "where a reset lands").toBe(`${REPORT_PATH}?m=reset-done`);
      await expect(notice("notices.resetDone")).toBeVisible();
      const after = await readReportNumbers(page);
      for (const key of SOURCE_KEYS) {
        expect(
          countsFor(after, key),
          `${rowLabel(key)} after starting again`,
        ).toEqual({
          visits: 0,
          registrations: 0,
          conversion: "—",
          spoken: reportCopy("table.noVisits"),
        });
      }
      expectConsistentNumbers(after);
      const memberAfter = await runMember(target);
      if (memberBefore) {
        expect(
          memberAfter,
          "the run's test member (its seat and tags) is untouched by the reset",
        ).toEqual(memberBefore);
      } else {
        testInfo.annotations.push({
          type: "note",
          description:
            "No test member of this run to read back (WB-004 did not run, or this run has no Mailchimp read-back): “never touches Mailchimp” rests on the unit suite here.",
        });
      }
      // The gate's report shows a passing line's first note, so this one goes
      // ahead of the line's own: a run that really deleted rows says so, and
      // on whose reservation.
      testInfo.annotations.unshift({
        type: "note",
        description: `A reserved run (${RESET_RESERVED_VARIABLE} named this webinar and this run's commit): cleared ${toClear.shown.total.visits} visit(s) and ${toClear.shown.total.registrations} registration(s) for ${EVENT.id} in the TEST store, matching this run's counts row by row (ownership rests on the reservation).`,
      });
    });

    // The repeat re-sends the cleared page's real reset, whose period no
    // longer exists: checked like the others first, on the period now shown.
    requireOwnPeriod(await openPeriod(), "the repeat (the clear itself ran)");
    await test.step("the same page again (someone already cleared it): refused as stale", async () => {
      expectSeeOther(
        await postReportForm(session, RESET_PATH, {
          password,
          campaign: toClear.campaign,
          marker: toClear.marker,
          confirm: "yes",
        }),
        `${START_AGAIN_PATH}?m=stale`,
        "the cleared page's reset, sent again",
      );
      await page.goto(`${START_AGAIN_PATH}?m=stale`);
      await expect(notice("startAgainNotices.stale")).toBeVisible();
    });
  },
);

test(
  "WB-021 /report is private: it asks for the report password, limits wrong attempts, and shows the webinar's title, Visits, Registered and Conversion, the eight platform rows and a total (no visits shows “—”); nobody without the password — including logged-in and Premium members — sees a number; it is never cached or indexed",
  {
    tag: ["@WB-021", "@webinar-campaign", "@webinar-report", "@desktop-only"],
    annotation: {
      type: "note",
      description:
        "Runs last of the report's lines: its limit probe (at most 11 wrong passwords, each refused before the store) locks this address out of /report for up to 15 minutes. The signed-in view is also checked at 390 px. A tampered, expired or rotated session, and the campaign-wide window, are unit-proven (§5, §10).",
    },
  },
  async ({ page, api, browser, target }, testInfo) => {
    test.setTimeout(240_000);
    const main = page.getByRole("main");
    const { state, evidence } = await readReportState(api);
    testInfo.annotations.push({ type: "report-state", description: evidence });

    await test.step("never cached, never indexed, not in the sitemap", async () => {
      const anonymous = await api.get(REPORT_PATH);
      expect(anonymous.status(), "GET /report").toBe(200);
      expect(
        anonymous.headers()["cache-control"] ?? "",
        "GET /report: Cache-Control",
      ).toContain("no-store");
      expect(
        headMeta(await anonymous.text(), { name: "robots" }) ?? "",
        "GET /report: robots",
      ).toContain("noindex");
      const sitemap = await api.get("/sitemap.xml");
      expect(sitemap.status(), "GET /sitemap.xml").toBe(200);
      expect(await sitemap.text(), "the sitemap").not.toContain(REPORT_PATH);
    });

    await test.step("no number without the password; another site's page cannot drive the report", async () => {
      const res = await page.goto(REPORT_PATH);
      expect(res?.headers()["cache-control"] ?? "", "Cache-Control").toContain(
        "no-store",
      );
      await expectNoindex(page, "/report for a visitor");
      if (state === "on") await expectSignInOnly(page, "a visitor");
      else await expectNoNumbers(page, "a visitor (switched off)");
      await expectRedirectToReport(
        await api.get(START_AGAIN_PATH),
        api.origin,
        "the confirmation page for a visitor",
      );
      for (const path of [LOGIN_PATH, LOGOUT_PATH, RESET_PATH]) {
        await expectPlainRefusal(
          await postReportForm(
            api,
            path,
            { password: WRONG_PASSWORD },
            { origin: FOREIGN_ORIGIN },
          ),
          403,
          "responses.forbidden",
          `POST ${path} from another site's page`,
        );
      }
      const get = await api.get(LOGIN_PATH);
      expect(get.status(), "GET /report/login").toBe(405);
      expect(get.headers()["allow"], "GET /report/login: Allow").toBe("POST");
      expectPrivateAnswer(get, "GET /report/login");
    });

    if (state !== "on") reportUnavailable(target, "WB-021's sign-in half");
    // Checked before any step: a local run without the password skips here.
    reportPassword(target, "WB-021's sign-in half");

    await test.step("logged-in and Premium members get only the sign-in form", async () => {
      for (const role of ["free", "premium"] as const) {
        const who =
          role === "premium" ? "a Premium member" : "a logged-in member";
        if (target.mode === "local" && !existsSync(statePath(role))) {
          testInfo.annotations.push({
            type: "note",
            description: `Not run on this local build: ${who} needs the auth-${role} setup project's saved session.`,
          });
          continue;
        }
        const member = await openAs(browser, target, role);
        try {
          const tab = await member.newPage();
          const res = await tab.goto(REPORT_PATH);
          expect(
            res?.headers()["cache-control"] ?? "",
            `${who}: Cache-Control`,
          ).toContain("no-store");
          await expectSignInOnly(tab, who);
        } finally {
          await member.close();
        }
      }
    });

    await test.step("signed in: the title, three headline values, eight rows and a total, and “—” for no visits", async () => {
      await openSignedInReport(page, target, "WB-021");
      const res = await page.goto(REPORT_PATH);
      expect(
        res?.headers()["cache-control"] ?? "",
        "the signed-in report: Cache-Control",
      ).toContain("no-store");
      await expectNoindex(page, "the signed-in report");
      await expect(
        main.getByRole("heading", { level: 1 }),
        "the webinar's title",
      ).toHaveText(campaignCopy("page.headline"));
      const campaign = await readCampaignState(api);
      if (campaign.state === "open" || campaign.state === "closed") {
        await expect(
          main.getByText(
            fill(reportCopy("page.sessionLine"), {
              date: EVENT.date,
              time: EVENT.time,
              zone: EVENT.zone,
            }),
            { exact: true },
          ),
          "the webinar's date",
        ).toBeVisible();
      }
      const numbers = await readReportNumbers(page);
      expectConsistentNumbers(numbers);
      const empty = SOURCE_KEYS.filter(
        (key) => countsFor(numbers, key).visits === 0,
      );
      if (empty.length > 0) {
        testInfo.annotations.push({
          type: "note",
          description: `“—” shown for the ${empty.length} row(s) with no visits.`,
        });
      } else {
        // This run did not see "—": every row had visits (WB-017 adds one to
        // each; within a run only WB-023's clearing proof clears them, and
        // only on a reserved run). The gate's report shows a passing line's
        // first note, so this one goes ahead of the line's own, where the
        // owner reads the result.
        testInfo.annotations.unshift({
          type: "note",
          description: `Every row had visits on this run, so no row showed “—”: here “—” for no visits rests on the unit suite (§10 formatConversion, §10 §11 table, §10 /report loaded). A run whose WB-023 clearing proof clears the period (it needs ${RESET_RESERVED_VARIABLE}) shows it. The arithmetic of each row was checked.`,
        });
      }
      const links = await readTrackedLinks(page);
      expect(
        links.map((link) => link.label),
        "the seven tracked links",
      ).toEqual(TRACKED_LINKS.map((link) => rowLabel(link.key)));
      await expect(
        main.getByRole("link", {
          name: reportCopy("actions.startAgain"),
          exact: true,
        }),
      ).toHaveAttribute("href", START_AGAIN_PATH);
      testInfo.annotations.push({
        type: "note",
        description: `Data from ${await reportStoreHost(page)}.`,
      });
    });

    await test.step("readable on a 390 px phone", async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.reload();
      await expectNoHorizontalScroll(page);
      const region = main.getByRole("region", {
        name: reportCopy("table.caption"),
        exact: true,
      });
      await expect(region).toBeVisible();
      for (const key of SOURCE_KEYS) {
        await expect(
          region.getByRole("rowheader", { name: rowLabel(key), exact: true }),
        ).toBeVisible();
      }
      const fit = await region.evaluate((element) => ({
        scroll: element.scrollWidth,
        client: element.clientWidth,
      }));
      testInfo.annotations.push({
        type: "note",
        description:
          fit.scroll <= fit.client + 1
            ? "At 390 px the table fits its card (no sideways scroll)."
            : `At 390 px the table scrolls sideways inside its card (${fit.scroll}px in ${fit.client}px); the page itself does not.`,
      });
    });

    await test.step("signing out leaves no number behind", async () => {
      const landed = await submitAndFollow(page, target, LOGOUT_PATH, () =>
        signOutForm(page)
          .getByRole("button", {
            name: reportCopy("actions.signOut"),
            exact: true,
          })
          .click(),
      );
      expect(landed, "where signing out lands").toBe(
        `${REPORT_PATH}?m=signed-out`,
      );
      await expect(
        main.getByText(reportCopy("notices.signedOut"), { exact: true }),
      ).toBeVisible();
      await expectSignInOnly(page, "after signing out");
      expect(
        (await page.context().cookies()).some(
          (cookie) => cookie.name === SESSION_COOKIE && cookie.value !== "",
        ),
        "the session cookie is gone",
      ).toBe(false);
    });

    let attempts = 0;
    await test.step("a wrong password is refused", async () => {
      const form = signInForm(page);
      await form
        .getByLabel(reportCopy("signIn.password"), { exact: true })
        .fill(WRONG_PASSWORD);
      const landed = await submitAndFollow(page, target, LOGIN_PATH, () =>
        form
          .getByRole("button", {
            name: reportCopy("signIn.submit"),
            exact: true,
          })
          .click(),
      );
      attempts += 1;
      if (landed === `${REPORT_PATH}?m=limited`) {
        throw new Error(
          "[launch-gate] WB-021: the first wrong password already met “Too many attempts” — the report's per-address window (10 per 15 minutes) was used up before this line (WB-021's probe in a run less than 15 minutes ago, or more sign-ins than this run's lines make). Wait 15 minutes and re-run.",
        );
      }
      expect(landed, "where a wrong password lands").toBe(
        `${REPORT_PATH}?m=wrong`,
      );
      await expect(
        main.getByText(reportCopy("notices.wrong"), { exact: true }),
      ).toBeVisible();
      await expect(
        signInForm(page).getByLabel(reportCopy("signIn.password"), {
          exact: true,
        }),
      ).toHaveAttribute("aria-invalid", "true");
      await expectNoNumbers(page, "after a wrong password");
    });

    await test.step("past 10 attempts per address in 15 minutes: “Too many attempts”, even for the right password", async () => {
      let limited: APIResponse | null = null;
      while (!limited && attempts < 11) {
        const res = await postReportForm(api, LOGIN_PATH, {
          password: WRONG_PASSWORD,
        });
        attempts += 1;
        expect(res.status(), `attempt ${attempts}`).toBe(303);
        expectPrivateAnswer(res, `attempt ${attempts}`);
        expect(
          res.headers()["set-cookie"],
          `attempt ${attempts}: no session`,
        ).toBeUndefined();
        const location = res.headers()["location"];
        if (location === `${REPORT_PATH}?m=limited`) limited = res;
        else {
          expect(location, `attempt ${attempts}`).toBe(
            `${REPORT_PATH}?m=wrong`,
          );
        }
      }
      expect(
        limited,
        "no “Too many attempts” within 11 password attempts: the per-address limit is not enforced",
      ).not.toBeNull();
      const right = await postReportForm(api, LOGIN_PATH, {
        password: reportPassword(target, "WB-021"),
      });
      expectSeeOther(
        right,
        `${REPORT_PATH}?m=limited`,
        "the right password while the window lasts",
      );
      expect(
        right.headers()["set-cookie"],
        "no session while limited",
      ).toBeUndefined();
      await page.goto(`${REPORT_PATH}?m=limited`);
      await expect(
        main.getByText(reportCopy("notices.limited"), { exact: true }),
      ).toBeVisible();
      await expectSignInOnly(page, "after too many attempts");
      testInfo.annotations.push({
        type: "note",
        description: `“Too many attempts” on attempt ${attempts} of this line (earlier report sign-ins and resets in the run share the window); this address stays locked out of /report for up to 15 minutes.`,
      });
    });
  },
);
