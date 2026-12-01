import {
  handleConversationOtherMethod,
  handleConversationPost,
  type ConversationDeps,
} from "@/lib/webinar-campaign/handler";

/**
 * POST /api/conversation — seat sign-ups for the webinar campaign. Wiring
 * only: the rules, their order and every answer live in
 * src/lib/webinar-campaign/handler.ts.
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
// (24–27 s, see handler.ts). 30 s keeps that inside the function on every
// Vercel plan, so a slow sign-up answers 502 JSON, never a platform timeout.
export const maxDuration = 30;

function deps(): ConversationDeps {
  return { env: process.env, now: () => new Date(), fetch };
}

export function POST(request: Request): Promise<Response> {
  return handleConversationPost(request, deps());
}

function otherMethod(): Response {
  return handleConversationOtherMethod(deps());
}

export const GET = otherMethod;
export const PUT = otherMethod;
export const PATCH = otherMethod;
export const DELETE = otherMethod;
export const OPTIONS = otherMethod;
