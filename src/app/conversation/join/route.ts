import {
  handleJoin,
  handlePublicOtherMethod,
} from "@/lib/webinar-campaign/public-routes";

/**
 * GET /conversation/join — the stable Bouncing Forward joining link used in
 * every email and calendar entry. It redirects (307, uncached) to the
 * meeting address from validated server config; the logic and its rules
 * live in src/lib/webinar-campaign/public-routes.ts. Every other method
 * answers 404 while the campaign is dormant and 405 otherwise; HEAD follows
 * GET.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request): Response {
  return handleJoin(request, { env: process.env, now: () => new Date() });
}

function otherMethod(): Response {
  return handlePublicOtherMethod({ env: process.env });
}

export const POST = otherMethod;
export const PUT = otherMethod;
export const PATCH = otherMethod;
export const DELETE = otherMethod;
export const OPTIONS = otherMethod;
