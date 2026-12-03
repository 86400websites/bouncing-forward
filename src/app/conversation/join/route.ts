import {
  loadCampaignContext,
  withCampaignContext,
  type CampaignContextDeps,
} from "@/lib/webinar-campaign/event-source";
import {
  handleJoin,
  handlePublicOtherMethod,
} from "@/lib/webinar-campaign/public-routes";

/**
 * GET /conversation/join — the stable Bouncing Forward joining link used in
 * every email and calendar entry. It redirects (307, uncached) to the
 * meeting address from validated server config; the logic and its rules
 * live in src/lib/webinar-campaign/public-routes.ts, and the campaign comes
 * from src/lib/webinar-campaign/event-source.ts. Every other method
 * answers 404 while the campaign is dormant and 405 otherwise; HEAD follows
 * GET.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function contextDeps(): CampaignContextDeps {
  return { env: process.env, fetch, now: () => new Date() };
}

export async function GET(request: Request): Promise<Response> {
  const context = await loadCampaignContext(contextDeps());
  return handleJoin(request, {
    env: context.settings,
    definition: context.definition,
    now: () => new Date(),
  });
}

function otherMethod(): Response | Promise<Response> {
  return withCampaignContext(contextDeps(), (context) =>
    handlePublicOtherMethod({
      env: context.settings,
      definition: context.definition,
    }),
  );
}

export const POST = otherMethod;
export const PUT = otherMethod;
export const PATCH = otherMethod;
export const DELETE = otherMethod;
export const OPTIONS = otherMethod;
