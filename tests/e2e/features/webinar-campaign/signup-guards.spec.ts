import type { APIResponse } from "@playwright/test";
import { test, expect } from "../../harness/fixtures";
import { identity } from "../../harness/identities";
import { memberOf } from "../../harness/mailchimp";
import { recordFixture } from "../../harness/run-record";
import {
  LIMITER_SETTINGS,
  NO_WRITE_ADDRESS,
  WEBINAR_LABEL,
  expectRefusal,
  mailchimpOnTarget,
  postSignup,
  providerHalfUnavailable,
  requireCampaignState,
  seatBody,
} from "./shared";

/**
 * Section H — the sign-up address's refusals (WB-008) and its rate limit
 * (WB-011). Protection probes: desktop only, bounded, and every body carries
 * an address the server refuses (or the stable `honeypot:webinar` test
 * identity where a rule needs a valid one, recorded for cleanup), so even a
 * regression past a check could not write a real contact.
 *
 * This file runs last in the folder: WB-011's probe uses up the per-address
 * window (10 attempts per 10 minutes, docs/WEBINAR-CAMPAIGN.md section 4).
 * A re-run of WB-004, WB-008 or WB-009 within 10 minutes of it meets 429.
 */

/** The per-address limit: 10 attempts per 10 minutes (approved, decision A5). */
const PER_ADDRESS_LIMIT = 10;

const WINDOW_USED_UP =
  "[launch-gate] The sign-up address answered 429 — the per-address window (10 attempts per 10 minutes) is still used up, probably by WB-011's probe in an earlier run. Wait 10 minutes and re-run.";

/** A form-rule answer; a 429 here means the window is used up, said plainly. */
function counted(res: APIResponse): APIResponse {
  if (res.status() === 429) throw new Error(WINDOW_USED_UP);
  return res;
}

test(
  "WB-008 the sign-up address answers every bad request honestly, before any provider work and without internals: 403 from another site, 415 not JSON, 400 malformed or invalid, 503 not configured",
  {
    tag: ["@WB-008", "@webinar-campaign", "@desktop-only"],
    annotation: {
      type: "note",
      description:
        'Zero provider calls for 403, 415, 400 and 503 are proven with the fake provider (unit "WB-008 every refusal answers its status before any provider work"); here each answer\'s status, short approved message and hygiene. The 502 after a failed Mailchimp call is unit-only (no provider failure is ever forced live); 409 is WB-003 and 429 is WB-011. On a fully configured deployment the 503 is proven by WB-002 and the unit suite.',
    },
  },
  async ({ api, target }, testInfo) => {
    test.setTimeout(120_000);
    await requireCampaignState(
      api,
      testInfo,
      "WB-008",
      ["open", "closed"],
      "the sign-up address answers these only while the campaign is switched on",
    );
    const foreign: {
      label: string;
      origin?: string | null;
      headers?: Record<string, string>;
    }[] = [
      {
        label: "a request from another site's page (Origin)",
        origin: "https://evil.example",
      },
      {
        label: "a request from another site's page (Sec-Fetch-Site)",
        headers: { "sec-fetch-site": "cross-site" },
      },
      { label: "a request without an Origin", origin: null },
    ];
    for (const request of foreign) {
      await expectRefusal(
        await postSignup(api, seatBody(), {
          origin: request.origin,
          headers: request.headers,
        }),
        { status: 403, code: "forbidden", label: request.label },
      );
    }
    await expectRefusal(
      await postSignup(api, JSON.stringify(seatBody()), {
        contentType: "text/plain;charset=UTF-8",
      }),
      { status: 415, code: "unsupported_media_type", label: "not JSON" },
    );
    const early: { label: string; body: string }[] = [
      { label: "malformed JSON", body: "{not json" },
      { label: "not one JSON object", body: "[]" },
      {
        label: "an oversized body",
        body: JSON.stringify(seatBody({ first_name: "x".repeat(5000) })),
      },
    ];
    for (const request of early) {
      await expectRefusal(await postSignup(api, request.body), {
        status: 400,
        code: "invalid_request",
        label: request.label,
      });
    }

    // The form rules are answered after the rate-limit step.
    const badEmail = await postSignup(api, seatBody());
    if (badEmail.status() === 503) {
      await expectRefusal(badEmail, {
        status: 503,
        code: "not_configured",
        label: "a well-formed request while the rate-limit store is missing",
      });
      providerHalfUnavailable(
        target,
        "WB-008's form-rule refusals (unknown field, bad email, bad session, filled bot field: answered after the rate-limit step)",
        LIMITER_SETTINGS,
      );
    }
    await expectRefusal(counted(badEmail), {
      status: 400,
      code: "invalid_email",
      field: "email",
      label: "a bad email",
    });
    await expectRefusal(
      counted(await postSignup(api, seatBody({ launch_gate_extra: "x" }))),
      {
        status: 400,
        code: "invalid_request",
        field: "launch_gate_extra",
        label: "an unknown field",
      },
    );

    // Two rules need an otherwise valid address: the stable honeypot test
    // identity (read first, recorded for cleanup) where Mailchimp is set.
    let valid = NO_WRITE_ADDRESS;
    let before: Awaited<ReturnType<typeof memberOf>> = null;
    if (mailchimpOnTarget()) {
      valid = identity("honeypot", WEBINAR_LABEL);
      before = await memberOf(target, valid);
      recordFixture({
        kind: "mailchimp-member",
        ref: `honeypot:${WEBINAR_LABEL}`,
        createdBy: "WB-008",
      });
    }
    await expectRefusal(
      counted(
        await postSignup(
          api,
          seatBody({ email: valid, session: "launch-gate-unknown" }),
        ),
      ),
      {
        status: 400,
        code: "invalid_session",
        field: "session",
        label: "an unknown session",
        mustNotContain: [valid],
      },
    );
    await expectRefusal(
      counted(
        await postSignup(
          api,
          seatBody({ email: valid, bf_trap: "I am a bot" }),
        ),
      ),
      {
        status: 400,
        code: "invalid_request",
        field: null,
        label: "a filled hidden bot field",
        mustNotContain: [valid],
      },
    );
    if (mailchimpOnTarget()) {
      await new Promise((resolve) => setTimeout(resolve, 3000));
      const after = await memberOf(target, valid);
      expect(after, "a refused request changed the test member").toEqual(
        before,
      );
    }
  },
);

test(
  "WB-011 rapid-fire submissions are rejected: past the per-address limit the sign-up address answers 429 with Retry-After before Mailchimp, and with no rate-limit store it fails closed with 503",
  {
    tag: ["@WB-011", "@webinar-campaign", "@desktop-only"],
    annotation: {
      type: "note",
      description:
        'A bounded probe of at most 11 invalid-email requests (never a high-volume run): invalid addresses are refused before Mailchimp, so nothing is written. One client never using up the shared window, and 503 on a store error, timeout or malformed answer, are proven with a fake Upstash in the unit suite ("WB-011 …"). PR-001 to PR-004 are unchanged.',
    },
  },
  async ({ api, target }, testInfo) => {
    test.setTimeout(120_000);
    await requireCampaignState(
      api,
      testInfo,
      "WB-011",
      ["open", "closed"],
      "the limiter guards the sign-up address only while the campaign is switched on",
    );
    const first = await postSignup(api, seatBody());
    if (first.status() === 503) {
      await expectRefusal(first, {
        status: 503,
        code: "not_configured",
        label: "a sign-up while the rate-limit store is missing (fails closed)",
      });
      expect(
        first.headers()["retry-after"],
        "a fail-closed 503 carries no Retry-After",
      ).toBeUndefined();
      testInfo.annotations.push({
        type: "note",
        description:
          "Fail-closed half verified: with no rate-limit store the sign-up address answers 503 not_configured.",
      });
      providerHalfUnavailable(
        target,
        "WB-011's bounded 429 probe against the deployment's own limiter",
        LIMITER_SETTINGS,
      );
    }
    let refusedBeforeLimit = 0;
    let limited = first.status() === 429 ? first : null;
    if (!limited) {
      await expectRefusal(first, {
        status: 400,
        code: "invalid_email",
        field: "email",
        label: "probe 1",
      });
      refusedBeforeLimit += 1;
    }
    for (
      let attempt = 2;
      !limited && attempt <= PER_ADDRESS_LIMIT + 1;
      attempt++
    ) {
      const res = await postSignup(api, seatBody());
      if (res.status() === 429) {
        limited = res;
        break;
      }
      await expectRefusal(res, {
        status: 400,
        code: "invalid_email",
        field: "email",
        label: `probe ${attempt}`,
      });
      refusedBeforeLimit += 1;
    }
    expect(
      limited,
      `no 429 within ${PER_ADDRESS_LIMIT + 1} attempts: the per-address limit is not enforced`,
    ).not.toBeNull();
    const tooMany = limited as NonNullable<typeof limited>;
    await expectRefusal(tooMany, {
      status: 429,
      code: "rate_limited",
      label: "past the per-address limit",
    });
    const retryAfter = Number(tooMany.headers()["retry-after"]);
    expect(
      Number.isInteger(retryAfter) && retryAfter >= 1 && retryAfter <= 600,
      "Retry-After: whole seconds within the 10-minute window",
    ).toBe(true);
    expect(
      refusedBeforeLimit,
      "more refusals than the limit before the 429",
    ).toBeLessThanOrEqual(PER_ADDRESS_LIMIT);
    testInfo.annotations.push({
      type: "note",
      description: `${refusedBeforeLimit} × 400 (invalid email) then 429 with Retry-After ${retryAfter} s; earlier lines in this run used the rest of the window.`,
    });
  },
);
