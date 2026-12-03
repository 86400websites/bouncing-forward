import {
  loadCampaignContext,
  type CampaignContext,
} from "@/lib/webinar-campaign/event-source";
import {
  handleReportLogin,
  handleReportOtherMethod,
  reportLoginGate,
  type ReportDeps,
} from "@/lib/webinar-campaign/report-handlers";

/**
 * POST /report/login — the report password → a signed, expiring session
 * cookie (scoped to /report). Wiring only: the rules, their order and every
 * answer live in src/lib/webinar-campaign/report-handlers.ts, and the
 * campaign (the attempt limits' key) comes from
 * src/lib/webinar-campaign/event-source.ts.
 *
 * Every other method answers 405 with `Allow: POST`. OPTIONS is exported
 * too, because Next.js would otherwise answer it with 204; HEAD follows GET.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Worst case: the two rate-limit checks, the client address's window and
// then the campaign's (1.5 s each, plus a rare expiry repair each), plus in
// manager mode the webinar from the store (2 s at most, usually cached).
export const maxDuration = 10;

function deps(context: CampaignContext): ReportDeps {
  return {
    env: context.settings,
    now: () => new Date(),
    fetch,
    definition: context.definition,
  };
}

export async function POST(request: Request): Promise<Response> {
  // W3: another site's request is refused before the webinar is loaded (in
  // manager mode that reads the store), as sign-in's own first step
  // (Codex W3 round 3).
  const refused = reportLoginGate(request);
  if (refused !== null) return refused;
  const context = await loadCampaignContext({
    env: process.env,
    fetch,
    now: () => new Date(),
  });
  return handleReportLogin(request, deps(context));
}

function otherMethod(): Response {
  return handleReportOtherMethod();
}

export const GET = otherMethod;
export const PUT = otherMethod;
export const PATCH = otherMethod;
export const DELETE = otherMethod;
export const OPTIONS = otherMethod;
