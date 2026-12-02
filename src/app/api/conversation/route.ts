import {
  loadCampaignContext,
  withCampaignContext,
  type CampaignContext,
  type CampaignContextDeps,
} from "@/lib/webinar-campaign/event-source";
import {
  handleConversationOtherMethod,
  handleConversationPost,
  type ConversationDeps,
} from "@/lib/webinar-campaign/handler";

/**
 * POST /api/conversation — seat sign-ups for the webinar campaign. Wiring
 * only: the rules, their order and every answer live in
 * src/lib/webinar-campaign/handler.ts, and the campaign comes from
 * src/lib/webinar-campaign/event-source.ts.
 *
 * Every other method answers 404 while the campaign is dormant and 405
 * otherwise. OPTIONS is exported too, because Next.js would otherwise
 * answer it with 204 and so reveal the route while it is dormant; HEAD
 * follows GET.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Worst case: two rate-limit checks (1.5 s each, plus a rare expiry repair),
// Mailchimp's 9 s budget and up to three 4 s compensating calls outside it
// (24–27 s, see handler.ts), plus in manager mode the webinar from the store
// (2 s at most, usually cached): 29 s at most. 30 s keeps that inside the
// function on every Vercel plan, so a slow sign-up answers 502 JSON, never a
// platform timeout.
export const maxDuration = 30;

function contextDeps(): CampaignContextDeps {
  return { env: process.env, fetch, now: () => new Date() };
}

function deps(context: CampaignContext): ConversationDeps {
  return {
    env: context.settings,
    now: () => new Date(),
    fetch,
    definition: context.definition,
    // Manager mode: every sign-up names the webinar its form showed.
    requireWebinar: context.mode === "manager",
  };
}

export async function POST(request: Request): Promise<Response> {
  const context = await loadCampaignContext(contextDeps());
  return handleConversationPost(request, deps(context));
}

function otherMethod(): Response | Promise<Response> {
  return withCampaignContext(contextDeps(), (context) =>
    handleConversationOtherMethod(deps(context)),
  );
}

export const GET = otherMethod;
export const PUT = otherMethod;
export const PATCH = otherMethod;
export const DELETE = otherMethod;
export const OPTIONS = otherMethod;
