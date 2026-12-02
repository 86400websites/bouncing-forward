import { devices } from "@playwright/test";
import { test, expect, admitContext } from "../../harness/fixtures";
import { identity } from "../../harness/identities";
import { memberOf } from "../../harness/mailchimp";
import {
  EVENT,
  FIRST_NAME,
  INVALID_EMAIL,
  LANDING_PATH,
  LAST_NAME,
  LIMITER_SETTINGS,
  SEAT_FORM_ANCHOR,
  SIGNUP_SETTINGS,
  WEBINAR_LABEL,
  browserOnlyAddress,
  captureSignupBody,
  clearSignupRoutes,
  confirmationHeading,
  confirmationLineIs,
  confirmationSection,
  copy,
  describedMessage,
  expectConfirmationLinks,
  expectNoHorizontalScroll,
  expectRefusal,
  field,
  fill,
  fillSeatForm,
  holdSignups,
  isSignupPost,
  liveSignupAddress,
  mailchimpOnTarget,
  postSignup,
  providerHalfUnavailable,
  requireCampaignState,
  seatBody,
  seatForm,
  sessionLine,
  stubSignupAnswer,
  submitButton,
  watchSignupPosts,
} from "./shared";

/**
 * Section H — saving a seat (WB-004), the tags the site picks (WB-009) and
 * the honest not-emailable confirmation (WB-010).
 *
 * WB-004 makes the run's ONE live sign-up in the SHARED audience (desktop
 * only), with the run-scoped identity `signup:webinar`, recorded for the
 * cleanup project before the request. WB-009 follows it in this file (hard
 * ordering dependency: it reads that member back). Every other submission
 * here is held, aborted or answered in the browser, so it never reaches the
 * target. The sign-up address counts every well-formed attempt against a
 * per-address window of 10 per 10 minutes: this file runs before
 * signup-guards.spec.ts, whose WB-011 probe uses the rest of the window.
 */

test(
  "WB-004 a visitor can save a seat with a first name and email: messages beside their fields, typed values kept, one request per double press, and a confirmation with only BF and Google Calendar links, by keyboard and on a 390 px phone",
  {
    tag: ["@WB-004", "@webinar-campaign", "@desktop-only"],
    annotation: [
      {
        type: "note",
        description:
          "SHARED audience: the run's one live sign-up (identity signup:webinar, recorded for cleanup before the request), desktop only; the 390 px half runs in its own context and its request is aborted in the browser. A repeat sign-up and the FNAME / LNAME / COUNTRY rules are proven with the fake provider (unit \"WB-004 …\"); a second confirmation is rendered from a stubbed answer (no second live write). The email's arrival is WB-016 (manual).",
      },
      {
        type: "note",
        description:
          'Wording differs from the feature line: WB-004 says "someone already registered is told so" and its proof "a repeat sign-up answers alreadyRegistered". Since the review fix of 1 December the page shows every emailable sign-up the same approved line (seat.confirmedSent: "…If you’d already saved this seat, you won’t get a second email…"), so it never reveals another person\'s registration, and the API no longer returns alreadyRegistered. The spec asserts the approved component string (tests/e2e/features/README.md, "Copy"); the line needs the owner\'s confirmation.',
      },
    ],
  },
  async ({ page, api, target, browser }, testInfo) => {
    test.setTimeout(240_000);
    await requireCampaignState(
      api,
      testInfo,
      "WB-004",
      ["open"],
      "a seat can be saved only while registration is open",
    );
    const live = mailchimpOnTarget();
    const email = await liveSignupAddress(target, "WB-004");
    const posts = watchSignupPosts(page, target);

    // 1) By keyboard: a bad entry gets its message beside the field, keeps
    //    what was typed, takes focus, and sends nothing.
    await page.goto(LANDING_PATH);
    const form = seatForm(page);
    const firstName = field(form, "seat.firstName");
    const lastName = field(form, "seat.lastName");
    const emailInput = field(form, "seat.email");
    const submit = submitButton(form);
    await expect(submit).toHaveText(copy("page.submit"));
    await firstName.focus();
    await page.keyboard.press("Tab");
    await expect(lastName).toBeFocused();
    await page.keyboard.type(LAST_NAME);
    await page.keyboard.press("Tab");
    await expect(emailInput).toBeFocused();
    await page.keyboard.type(INVALID_EMAIL);
    await page.keyboard.press("Enter");
    await expect(
      firstName,
      "the first invalid field takes focus",
    ).toBeFocused();
    await expect(firstName).toHaveAttribute("aria-invalid", "true");
    await expect(await describedMessage(page, firstName)).toHaveText(
      copy("seat.hintFirstName"),
    );
    await expect(emailInput).toHaveAttribute("aria-invalid", "true");
    await expect(await describedMessage(page, emailInput)).toHaveText(
      copy("seat.hintEmail"),
    );
    await expect(lastName).not.toHaveAttribute("aria-invalid", "true");
    await expect(lastName).toHaveValue(LAST_NAME);
    await expect(emailInput).toHaveValue(INVALID_EMAIL);
    expect(posts.length, "an invalid form must not be sent").toBe(0);

    // 2) Fixed by keyboard, then the button pressed twice: one request.
    await page.keyboard.type(FIRST_NAME);
    await emailInput.focus();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.type(email);
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await expect(submit, "the button is reached by keyboard").toBeFocused();
    const hold = await holdSignups(page);
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await expect(submit).toHaveText(copy("seat.sending"));
    await expect(submit).toHaveAttribute("aria-disabled", "true");
    await page.waitForTimeout(750);
    expect(posts.length, "two presses must send one request").toBe(1);
    const answered = page.waitForResponse(
      (r) => isSignupPost(r.request(), target),
      { timeout: 30_000 },
    );
    hold.release();
    const response = await answered;
    const status = response.status();
    const answer = (await response.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;

    if (!live) {
      // No Mailchimp on this deployment: nothing can be written, and the
      // form must say so honestly instead of pretending.
      expect(status, "without Mailchimp the sign-up address refuses").toBe(503);
      expect(answer.code).toBe("not_configured");
      await expect(
        form.getByText(copy("errors.notConfigured"), { exact: true }),
      ).toBeVisible();
      await expect(submit).toHaveText(copy("page.submit"));
      await expect(firstName).toHaveValue(FIRST_NAME);
      await expect(lastName).toHaveValue(LAST_NAME);
      await expect(confirmationHeading(page, FIRST_NAME)).toHaveCount(0);
    } else {
      if (status === 503) {
        providerHalfUnavailable(
          target,
          "WB-004's live sign-up",
          SIGNUP_SETTINGS,
        );
      }
      if (status === 429) {
        throw new Error(
          "[launch-gate] WB-004: the sign-up answered 429 — the per-address window (10 attempts per 10 minutes) is still used up, probably by WB-011's probe in an earlier run. Wait 10 minutes and re-run.",
        );
      }
      expect(status, "the live sign-up").toBe(200);
      expect(answer).toMatchObject({
        ok: true,
        accepted: true,
        emailable: true,
      });
      const heading = confirmationHeading(page, FIRST_NAME);
      await expect(heading).toBeVisible();
      await expect(heading, "focus moves to the confirmation").toBeFocused();
      const section = confirmationSection(page, FIRST_NAME);
      await expect(
        section.getByText(copy("seat.confirmedEyebrow"), { exact: true }),
      ).toBeVisible();
      await expect(
        section.getByText(sessionLine(), { exact: true }),
      ).toBeVisible();
      expect(
        await confirmationLineIs(
          page,
          FIRST_NAME,
          fill(copy("seat.confirmedSent"), { email }),
        ),
        "the confirmation's line is the approved one, naming the address typed",
      ).toBe(true);
      await expectConfirmationLinks(section);
      await expect
        .poll(
          async () => {
            const member = await memberOf(target, email);
            return member
              ? {
                  status: member.status,
                  seat: member.tags.includes(EVENT.seatTag),
                }
              : null;
          },
          { timeout: 30_000, intervals: [2000] },
        )
        .toEqual({ status: "subscribed", seat: true });
    }

    // 3) A second sign-up with the same address (a repeat) gets the same
    //    approved line, which says no second email comes, and the same links
    //    (stubbed answer: the run makes one live sign-up only).
    await clearSignupRoutes(page);
    const stub = await stubSignupAnswer(page, { emailable: true });
    await page.goto(LANDING_PATH);
    await fillSeatForm(seatForm(page), {
      firstName: FIRST_NAME,
      lastName: LAST_NAME,
      email,
    });
    await submitButton(seatForm(page)).click();
    const repeat = confirmationSection(page, FIRST_NAME);
    await expect(repeat).toBeVisible();
    expect(stub.stubbed(), "the repeat was answered in the browser").toBe(1);
    expect(
      await confirmationLineIs(
        page,
        FIRST_NAME,
        fill(copy("seat.confirmedSent"), { email }),
      ),
      "a repeat gets the approved line (no second email promised)",
    ).toBe(true);
    await expectConfirmationLinks(repeat);
    await clearSignupRoutes(page);

    // 4) On a 390 px phone: the jump link reaches the form, messages show
    //    beside their fields, and a double tap sends one request (aborted in
    //    the browser).
    const phone = await browser.newContext({
      ...devices["Pixel 5"],
      viewport: { width: 390, height: 844 },
      baseURL: target.origin,
      locale: "en-US",
    });
    try {
      await admitContext(phone, target);
      const small = await phone.newPage();
      const phonePosts = watchSignupPosts(small, target);
      await small.goto(LANDING_PATH);
      await expectNoHorizontalScroll(small);
      const jump = small
        .getByRole("link", { name: copy("landing.jumpToForm"), exact: true })
        .first();
      await expect(jump).toHaveAttribute("href", SEAT_FORM_ANCHOR);
      await jump.click();
      const phoneForm = seatForm(small);
      await expect(
        phoneForm.getByRole("heading", {
          name: copy("page.formHeading"),
          exact: true,
        }),
        "the jump link brings the form into view",
      ).toBeInViewport();
      const phoneSubmit = submitButton(phoneForm);
      await expect(phoneSubmit).toHaveText(copy("page.submit"));
      await phoneSubmit.click();
      const phoneFirst = field(phoneForm, "seat.firstName");
      const phoneEmail = field(phoneForm, "seat.email");
      await expect(phoneFirst).toHaveAttribute("aria-invalid", "true");
      await expect(await describedMessage(small, phoneFirst)).toHaveText(
        copy("seat.hintFirstName"),
      );
      await expect(await describedMessage(small, phoneEmail)).toHaveText(
        copy("seat.hintEmail"),
      );
      expect(phonePosts.length, "an empty form must not be sent").toBe(0);
      await fillSeatForm(phoneForm, { firstName: FIRST_NAME, email });
      const phoneHold = await holdSignups(small);
      await phoneSubmit.dblclick();
      await expect(phoneSubmit).toHaveText(copy("seat.sending"));
      await small.waitForTimeout(750);
      expect(phonePosts.length, "a double tap must send one request").toBe(1);
      phoneHold.abort();
      await expect(
        phoneForm.getByText(copy("errors.network"), { exact: true }),
      ).toBeVisible();
      await expect(phoneFirst).toHaveValue(FIRST_NAME);
      expect(
        (await phoneEmail.inputValue()) === email,
        "the typed address is kept after a failed request",
      ).toBe(true);
      await expectNoHorizontalScroll(small);
    } finally {
      await phone.close();
    }

    if (!live) {
      providerHalfUnavailable(
        target,
        "WB-004's live half (a real 200, the confirmation it produces and the Mailchimp seat tag)",
        SIGNUP_SETTINGS,
      );
    }
  },
);

test(
  "WB-009 the site, not the browser, picks the tags and nothing is doubled: the form sends no tag, the address refuses extra fields, and the run's member carries the event's seat tag and the webinar exclusion, each once",
  {
    tag: ["@WB-009", "@webinar-campaign", "@desktop-only"],
    annotation: {
      type: "note",
      description:
        'Follows WB-004 in this file (it reads back that sign-up\'s member). Repeated, concurrent and partially failed submissions (one member, each tag once, one confirmation; the exclusion only for a new or restored contact, never for an existing subscriber) are proven with the fake provider in the unit suite ("WB-009 …"); the inbox half is WB-016.',
    },
  },
  async ({ page, api, target }, testInfo) => {
    await requireCampaignState(
      api,
      testInfo,
      "WB-009",
      ["open"],
      "the line's sign-ups happen only while registration is open",
    );
    const email = browserOnlyAddress("WB-009");
    const capture = await captureSignupBody(page);
    await page.goto(LANDING_PATH);
    const form = seatForm(page);
    await fillSeatForm(form, {
      firstName: FIRST_NAME,
      lastName: LAST_NAME,
      email,
    });
    await form
      .getByRole("button", { name: copy("page.submit"), exact: true })
      .click();
    await expect(
      form.getByText(copy("errors.network"), { exact: true }),
    ).toBeVisible();
    const sent = capture.body();
    expect(sent, "the form's request was not captured").not.toBeNull();
    // W2 adds one optional field, `source` (the report's attribution key),
    // sent only when the tab has one; W3 adds `webinar`, the webinar the
    // form shows (its id and exact start — never a tag).
    expect(
      Object.keys(sent ?? {})
        .filter((key) => key !== "source")
        .sort(),
      "the form sends only its own fields — never a tag, list or status",
    ).toEqual([
      "bf_trap",
      "country",
      "email",
      "first_name",
      "intent",
      "last_name",
      "session",
      "webinar",
    ]);
    expect(sent?.intent).toBe("seat");
    expect(
      String(sent?.webinar),
      "the webinar the form shows: its id and exact start",
    ).toMatch(
      /^webinar-\d{4}-\d{2}-\d{2}@\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/,
    );
    await clearSignupRoutes(page);

    const extra = await postSignup(api, seatBody({ tags: EVENT.buyerTag }));
    if (extra.status() === 503) {
      providerHalfUnavailable(
        target,
        "WB-009's refusal of extra fields (it is answered after the rate-limit step)",
        LIMITER_SETTINGS,
      );
    }
    if (extra.status() === 429) {
      throw new Error(
        "[launch-gate] WB-009: the sign-up address answered 429 — the per-address window (10 attempts per 10 minutes) is still used up, probably by WB-011's probe in an earlier run. Wait 10 minutes and re-run.",
      );
    }
    await expectRefusal(extra, {
      status: 400,
      code: "invalid_request",
      field: "tags",
      label: "a body that names a tag",
    });

    if (!mailchimpOnTarget()) {
      providerHalfUnavailable(
        target,
        "WB-009's read-back of the run's live member",
        SIGNUP_SETTINGS,
      );
    }
    const member = identity("signup", WEBINAR_LABEL);
    await expect
      .poll(
        async () => {
          const found = await memberOf(target, member);
          return found
            ? { status: found.status, tags: [...found.tags].sort() }
            : null;
        },
        {
          timeout: 30_000,
          intervals: [2000],
          message:
            "the run's live member (WB-004) must be subscribed with exactly the seat tag and the webinar exclusion — run WB-004 first (this file, in order)",
        },
      )
      .toEqual({
        status: "subscribed",
        tags: [EVENT.exclusionTag, EVENT.seatTag].sort(),
      });
  },
);

test(
  "WB-010 when Mailchimp cannot email an address the page says so honestly and keeps the joining link and calendar links on screen",
  {
    tag: ["@WB-010", "@webinar-campaign"],
    annotation: {
      type: "note",
      description:
        'The page\'s half: the server\'s documented not-emailable answer (ok, accepted, emailable false) is stubbed in the browser, so nothing reaches the target. The member states — cleaned, pending and forgotten never written; a compliance-blocked contact keeps no exclusion; unsubscribed or archived contacts restored only when Mailchimp confirms "subscribed" — are proven with the fake provider in the unit suite ("WB-010 …"); no suppressed contact is ever created in the shared audience.',
    },
  },
  async ({ page, api }, testInfo) => {
    await requireCampaignState(
      api,
      testInfo,
      "WB-010",
      ["open"],
      "the confirmation exists only while registration is open",
    );
    const email = browserOnlyAddress("WB-010");
    const stub = await stubSignupAnswer(page, { emailable: false });
    await page.goto(LANDING_PATH);
    const form = seatForm(page);
    await fillSeatForm(form, { firstName: FIRST_NAME, email });
    await submitButton(form).click();
    const section = confirmationSection(page, FIRST_NAME);
    await expect(section).toBeVisible();
    expect(stub.stubbed(), "the sign-up was answered in the browser").toBe(1);
    expect(
      await confirmationLineIs(
        page,
        FIRST_NAME,
        fill(copy("seat.confirmedNotEmailable"), { email }),
      ),
      "the page says plainly that it cannot email the address",
    ).toBe(true);
    const text = await section.innerText();
    expect(
      text.includes(fill(copy("seat.confirmedSent"), { email })),
      "the page promises an email it cannot send",
    ).toBe(false);
    await expectConfirmationLinks(section);
  },
);
