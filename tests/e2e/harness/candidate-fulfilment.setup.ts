import { test, expect } from "./fixtures";
import { identity } from "./identities";
import { recordFixture } from "./run-record";
import {
  APP_MARKER,
  checkoutCompletedEvent,
  signedWebhookRequest,
} from "./stripe";
import { ensureTestUser, entitlementsFor } from "./test-supabase";

test(
  "the candidate webhook fulfils a signed TEST event for a fresh account",
  { tag: "@CI-FULFILMENT" },
  async ({ target, api }) => {
    expect(target.mode).toBe("preview");
    const ref = "buyer-candidate";
    recordFixture({ kind: "test-user", ref, createdBy: "CI-FULFILMENT" });
    const buyer = await ensureTestUser(target, identity(ref));
    expect(await entitlementsFor(target, buyer.id)).toEqual([]);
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
      (await entitlementsFor(target, buyer.id)).map(({ product, status }) => ({
        product,
        status,
      })),
    ).toEqual([{ product: "premium", status: "active" }]);
  },
);
