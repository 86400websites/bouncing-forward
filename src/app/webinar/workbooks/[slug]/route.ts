import { NextResponse, type NextRequest } from "next/server";
import { mailchimpSubscribe } from "@/lib/mailchimp";
import { findPublishedWebinar } from "@/lib/recorded-webinars";
import { originFromHost } from "@/lib/request-origin";
import {
  allowWorkbookRequest,
  issueWorkbookAccess,
  workbookMarketingEnabled,
  workbookPreviewMode,
  workbookRateWindow,
} from "@/lib/webinar-workbook-access";

function error(message: string, status: number, headers?: HeadersInit) {
  return NextResponse.json({ ok: false, message }, { status, headers });
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  const webinar = findPublishedWebinar((await params).slug);
  if (!webinar) return error("Unknown webinar.", 404);

  const origin = originFromHost(
    request.headers.get("host"),
    request.headers.get("x-forwarded-proto"),
  );
  if (request.headers.get("origin") !== origin) {
    return error("Please submit the form from the webinar page.", 403);
  }

  const previewMode = workbookPreviewMode();
  if (previewMode === "disabled") {
    return error("Workbook registration is disabled on this deployment.", 503);
  }

  if (!allowWorkbookRequest(request.headers)) {
    return error("Too many requests. Please try again in a minute.", 429, {
      "Retry-After": String(workbookRateWindow),
    });
  }

  let body: { email?: unknown; company?: unknown; marketing?: unknown };
  try {
    body = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return error("Invalid request.", 400);
    }
  } catch {
    return error("Invalid request.", 400);
  }

  if (typeof body.company === "string" && body.company.trim()) {
    return error("Invalid request.", 400);
  }

  const email =
    typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (
    email.length > 254 ||
    !/^[^\s\x00-\x1f\x7f@]+@[^\s\x00-\x1f\x7f@]+\.[^\s\x00-\x1f\x7f@]+$/.test(
      email,
    )
  ) {
    return error("Please enter a valid email address.", 400);
  }

  const unavailable =
    "We couldn’t record your request right now. Please try again shortly.";
  const cookie = issueWorkbookAccess(webinar.slug, origin.startsWith("https:"));
  if (!cookie) return error(unavailable, 503);

  if (previewMode !== "mock") {
    const result = await mailchimpSubscribe({
      email,
      emailOnly: true,
      statusIfNew:
        workbookMarketingEnabled() && body.marketing === true
          ? "subscribed"
          : "transactional",
      tags: ["webinar-workbook", webinar.mailchimpTag],
    });
    if (!result.ok) {
      return result.status === 429
        ? error(result.message, 429)
        : error(unavailable, result.status === 503 ? 503 : 502);
    }
  }

  const response = NextResponse.json(
    previewMode === "mock" ? { ok: true, mocked: true } : { ok: true },
    {
      headers: { "Cache-Control": "private, no-store" },
    },
  );
  response.cookies.set(cookie);
  return response;
}
