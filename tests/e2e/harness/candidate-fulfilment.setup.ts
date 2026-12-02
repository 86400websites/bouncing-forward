import { spawnSync } from "node:child_process";
import { loginAs } from "./auth";
import { expectDownloadDenied, expectPdf } from "./pages";
import { apiAs } from "./roles";
import { expectTagged } from "./mailchimp";
import {
  BOOK,
  WORKBOOK,
  apiForPage,
  expectEntitlement,
  startCheckout,
} from "../features/payments/shared";
import { test, expect } from "./fixtures";
import { identity } from "./identities";
import { recordFixture } from "./run-record";
import {
  APP_MARKER,
  checkoutCompletedEvent,
  signedWebhookRequest,
  retrieveSession,
  stripeTest,
} from "./stripe";
import { ensureTestUser, entitlementsFor } from "./test-supabase";

test(
  "the candidate webhook fulfils a signed TEST event for a fresh account",
  { tag: "@CI-FULFILMENT" },
  async ({ target, api, page, playwright }) => {
    test.setTimeout(180_000);
    expect(target.mode).toBe("preview");
    const ref = "buyer-candidate";
    recordFixture({ kind: "test-user", ref, createdBy: "CI-FULFILMENT" });
    const buyer = await ensureTestUser(target, identity(ref));
    expect(await entitlementsFor(target, buyer.id)).toEqual([]);
    await loginAs(page, buyer, "free");
    const asBuyer = await apiForPage(page, playwright, target, ref);
    try {
      for (const pdf of [BOOK, WORKBOOK])
        await expectDownloadDenied(asBuyer, pdf);
      // Only this candidate receives this fixture; Stripe's existing delivery endpoint
      // cannot grant the entitlement for it. Omitting email avoids shared-audience mail.
      const event = checkoutCompletedEvent({
        object: {
          metadata: {
            app: APP_MARKER,
            product: "premium",
            supabase_user_id: buyer.id,
          },
          client_reference_id: buyer.id,
        },
      });
      const response = await api.post(
        "/api/stripe/webhook",
        signedWebhookRequest(target, event),
      );
      expect(response.status()).toBe(200);
      expect(await response.json()).toMatchObject({ ok: true });
      expect(
        (await entitlementsFor(target, buyer.id)).map(
          ({ product, status }) => ({
            product,
            status,
          }),
        ),
      ).toEqual([{ product: "premium", status: "active" }]);
      for (const pdf of [BOOK, WORKBOOK])
        await expectPdf(asBuyer, pdf, { attachment: true });
      const other = await apiAs(playwright, target, "free");
      try {
        for (const pdf of [BOOK, WORKBOOK])
          await expectDownloadDenied(other, pdf);
      } finally {
        await other.dispose();
      }
    } finally {
      await asBuyer.dispose();
    }
  },
);

test(
  "Stripe delivers a paid TEST event to the existing receiver for a separate buyer",
  { tag: "@CI-DELIVERY" },
  async ({ target, page }) => {
    test.setTimeout(240_000);
    expect(target.mode).toBe("preview");
    const ref = "buyer-delivery";
    recordFixture({ kind: "test-user", ref, createdBy: "CI-DELIVERY" });
    recordFixture({ kind: "mailchimp-member", ref, createdBy: "CI-DELIVERY" });
    const buyer = await ensureTestUser(target, identity(ref));
    expect(await entitlementsFor(target, buyer.id)).toEqual([]);
    await loginAs(page, buyer, "free");
    const appSession = await startCheckout(page, target, "CI-DELIVERY");
    const session = await retrieveSession(target, appSession, {
      expandLineItems: true,
    });
    const price = session.line_items?.data[0]?.price;
    expect(session.livemode).toBe(false);
    expect(session.amount_total).toBe(999);
    expect(session.currency).toBe("usd");
    expect(session.client_reference_id).toBe(buyer.id);
    expect(price?.unit_amount).toBe(999);
    if (!price?.id) throw new Error("Missing verified sandbox price");

    // Use the official trigger's separate session and the app's existing test price.
    // No new product, price or destination is needed on the shared account.
    const stripe = stripeTest(target);
    const createdSince = session.created;
    const overrides = [
      "checkout_session:line_items[0][price]=" + price.id,
      "checkout_session:line_items[0][quantity]=1",
      "checkout_session:metadata.app=" + APP_MARKER,
      "checkout_session:metadata.product=premium",
      "checkout_session:metadata.supabase_user_id=" + buyer.id,
      "checkout_session:client_reference_id=" + buyer.id,
      "checkout_session:customer_email=" + buyer.email,
      "checkout_session:success_url=" +
        target.origin +
        "/account?checkout=success",
      "checkout_session:cancel_url=" +
        target.origin +
        "/premium?checkout=cancelled",
      "payment_method:billing_details.email=" + buyer.email,
      "payment_page_confirm:expected_amount=999",
    ];
    const triggered = spawnSync(
      "stripe",
      [
        "trigger",
        "checkout.session.completed",
        "--skip",
        "product",
        "--skip",
        "price",
        "--remove",
        "checkout_session:line_items",
        ...overrides.flatMap((v) => ["--override", v]),
      ],
      {
        env: {
          NODE_ENV: "test",
          PATH: process.env.PATH,
          HOME: process.env.HOME,
          STRIPE_API_KEY: target.testStripe.secretKey!,
          STRIPE_CLI_TELEMETRY_OPTOUT: "1",
        },
        timeout: 90_000,
        encoding: "utf8",
      },
    );
    // Correlate only this run's buyer and remember partially created sessions
    // for cleanup when the CLI fails partway through its fixture.
    const deliverySessions = [];
    for await (const item of stripe.checkout.sessions.list({
      created: { gte: createdSince },
      limit: 100,
    })) {
      if (item.id === appSession || item.client_reference_id !== buyer.id)
        continue;
      recordFixture({
        kind: "stripe-session",
        ref: item.id,
        createdBy: "CI-DELIVERY",
      });
      deliverySessions.push(item);
    }
    if (triggered.status !== 0) {
      const output = (triggered.stdout ?? "") + (triggered.stderr ?? "");
      const step = [
        "payment_page_confirm",
        "payment_method",
        "payment_page",
        "checkout_session",
      ].find(
        (name) =>
          output.includes("Trigger failed: Request failed, status") &&
          output.includes("Setting up fixture for: " + name),
      );
      const status = /status=(\d{3})/.exec(output)?.[1];
      throw new Error(
        "CI_STRIPE_TRIGGER_" +
          (step ?? "FAILED").toUpperCase() +
          (status ? "_" + status : ""),
      );
    }
    expect(deliverySessions.length).toBe(1);
    expect(deliverySessions[0]).toMatchObject({
      livemode: false,
      status: "complete",
      payment_status: "paid",
      currency: "usd",
      amount_total: 999,
      metadata: {
        app: APP_MARKER,
        product: "premium",
        supabase_user_id: buyer.id,
      },
    });
    await expectEntitlement(
      target,
      buyer.id,
      90_000,
      "CI_STRIPE_DELIVERY_TIMEOUT",
    );
    await expectTagged(target, buyer.email, "premium", 60_000);
  },
);
