import { SITE_URL } from "@/lib/site";
import {
  handleCalendar,
  handlePublicOtherMethod,
} from "@/lib/webinar-campaign/public-routes";

/**
 * GET /conversation/calendar.ics — the session's calendar file. Its links
 * point at the stable joining link on the canonical site (SITE_URL), never
 * at the meeting address; the logic lives in
 * src/lib/webinar-campaign/public-routes.ts. Every other method answers 404
 * while the campaign is dormant and 405 otherwise; HEAD follows GET.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request): Response {
  return handleCalendar(request, {
    env: process.env,
    now: () => new Date(),
    siteUrl: SITE_URL,
  });
}

function otherMethod(): Response {
  return handlePublicOtherMethod({ env: process.env });
}

export const POST = otherMethod;
export const PUT = otherMethod;
export const PATCH = otherMethod;
export const DELETE = otherMethod;
export const OPTIONS = otherMethod;
