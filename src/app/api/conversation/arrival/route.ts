import {
  handleArrivalOtherMethod,
  handleArrivalPost,
  type ArrivalDeps,
} from "@/lib/webinar-campaign/arrival";

/**
 * POST /api/conversation/arrival — one counted visit to the open
 * /conversation page, for the W2 campaign report. Wiring only: the rules,
 * their order and every answer live in src/lib/webinar-campaign/arrival.ts.
 *
 * Every other method answers 404 while the campaign is dormant or
 * collection is off, and 405 otherwise. OPTIONS is exported too, because
 * Next.js would otherwise answer it with 204 and so reveal the route; HEAD
 * follows GET.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Worst case: one rate-limit check (1.5 s, plus a rare expiry repair) and
// the store's 1.5 s write: well inside 10 s, so a slow store answers 503
// JSON, never a platform timeout.
export const maxDuration = 10;

function deps(): ArrivalDeps {
  return { env: process.env, now: () => new Date(), fetch };
}

export function POST(request: Request): Promise<Response> {
  return handleArrivalPost(request, deps());
}

function otherMethod(): Response {
  return handleArrivalOtherMethod(deps());
}

export const GET = otherMethod;
export const PUT = otherMethod;
export const PATCH = otherMethod;
export const DELETE = otherMethod;
export const OPTIONS = otherMethod;
