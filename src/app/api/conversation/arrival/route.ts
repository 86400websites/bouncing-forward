import {
  handleArrivalOtherMethod,
  handleArrivalPost,
  type ArrivalDeps,
} from "@/lib/webinar-campaign/arrival";
import {
  loadCampaignContext,
  withCampaignContext,
  type CampaignContext,
  type CampaignContextDeps,
} from "@/lib/webinar-campaign/event-source";

/**
 * POST /api/conversation/arrival — one counted visit to the open
 * /conversation page, for the W2 campaign report. Wiring only: the rules,
 * their order and every answer live in src/lib/webinar-campaign/arrival.ts,
 * and the campaign comes from src/lib/webinar-campaign/event-source.ts.
 *
 * Every other method answers 404 while the campaign is dormant or
 * collection is off, and 405 otherwise. OPTIONS is exported too, because
 * Next.js would otherwise answer it with 204 and so reveal the route; HEAD
 * follows GET.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Worst case: one rate-limit check (1.5 s, plus a rare expiry repair) and
// the store's 1.5 s write, plus in manager mode the webinar from the store
// (2 s at most, usually cached): well inside 10 s, so a slow store answers
// 503 JSON, never a platform timeout.
export const maxDuration = 10;

function contextDeps(): CampaignContextDeps {
  return { env: process.env, fetch, now: () => new Date() };
}

function deps(context: CampaignContext): ArrivalDeps {
  return {
    env: context.settings,
    now: () => new Date(),
    fetch,
    definition: context.definition,
  };
}

export async function POST(request: Request): Promise<Response> {
  const context = await loadCampaignContext(contextDeps());
  return handleArrivalPost(request, deps(context));
}

function otherMethod(): Response | Promise<Response> {
  return withCampaignContext(contextDeps(), (context) =>
    handleArrivalOtherMethod(deps(context)),
  );
}

export const GET = otherMethod;
export const PUT = otherMethod;
export const PATCH = otherMethod;
export const DELETE = otherMethod;
export const OPTIONS = otherMethod;
