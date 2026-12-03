import {
  hasNoLiveWebinar,
  isManagerMode,
  loadCampaignContext,
  type CampaignContext,
} from "@/lib/webinar-campaign/event-source";
import {
  handleReportOtherMethod,
  handleReportReset,
  REPORT_PATH,
  reportResetGate,
  type ReportDeps,
} from "@/lib/webinar-campaign/report-handlers";

/**
 * POST /report/reset — clears the shown period of the server's campaign
 * (the "start again" form). Wiring only: the rules, their order and every
 * answer live in src/lib/webinar-campaign/report-handlers.ts, and the
 * campaign comes from src/lib/webinar-campaign/event-source.ts.
 *
 * Every other method answers 405 with `Allow: POST`. OPTIONS is exported
 * too, because Next.js would otherwise answer it with 204; HEAD follows GET.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Worst case: the two rate-limit checks, the client address's window and
// then the campaign's (1.5 s each, plus a rare expiry repair each), and the
// reset itself (5 s), plus in manager mode the webinar from the store (2 s
// at most, usually cached), so a slow store answers with a notice, never a
// platform timeout.
export const maxDuration = 15;

function deps(context: CampaignContext): ReportDeps {
  return {
    env: context.settings,
    now: () => new Date(),
    fetch,
    definition: context.definition,
  };
}

export async function POST(request: Request): Promise<Response> {
  const contextDeps = { env: process.env, fetch, now: () => new Date() };
  // W3: in manager mode, loading the webinar reads the store, so another
  // site, the report off and a missing session are answered first, without
  // reading the body (Codex W3 round 3). Classic mode reads no store and
  // keeps W2's order (the form's type and size before the session).
  if (isManagerMode(contextDeps.env)) {
    const refused = reportResetGate(request, contextDeps.env, new Date());
    if (refused !== null) return refused;
  }
  const context = await loadCampaignContext(contextDeps);
  // W3: manager mode with no live webinar has no campaign to reset (its
  // context carries event.ts's id for shapes only): back to /report, which
  // says so. Nothing is read or written.
  if (hasNoLiveWebinar(context)) {
    return new Response(null, {
      status: 303,
      headers: {
        Location: REPORT_PATH,
        "Cache-Control": "private, no-store",
        "X-Robots-Tag": "noindex, nofollow",
      },
    });
  }
  return handleReportReset(request, deps(context));
}

function otherMethod(): Response {
  return handleReportOtherMethod();
}

export const GET = otherMethod;
export const PUT = otherMethod;
export const PATCH = otherMethod;
export const DELETE = otherMethod;
export const OPTIONS = otherMethod;
