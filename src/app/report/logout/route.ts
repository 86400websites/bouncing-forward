import {
  handleReportLogout,
  handleReportOtherMethod,
} from "@/lib/webinar-campaign/report-handlers";

/**
 * POST /report/logout — clears the report's session cookie. Wiring only:
 * the rules and the answer live in src/lib/webinar-campaign/report-handlers.ts.
 *
 * Every other method answers 405 with `Allow: POST`. OPTIONS is exported
 * too, because Next.js would otherwise answer it with 204; HEAD follows GET.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 10;

export function POST(request: Request): Response {
  return handleReportLogout(request);
}

function otherMethod(): Response {
  return handleReportOtherMethod();
}

export const GET = otherMethod;
export const PUT = otherMethod;
export const PATCH = otherMethod;
export const DELETE = otherMethod;
export const OPTIONS = otherMethod;
