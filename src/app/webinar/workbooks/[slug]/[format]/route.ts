import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse, type NextRequest } from "next/server";
import { findPublishedWebinar } from "@/lib/recorded-webinars";
import {
  hasWorkbookAccess,
  workbookCookieName,
} from "@/lib/webinar-workbook-access";

export const dynamic = "force-dynamic";

const privateHeaders = {
  "Cache-Control": "private, no-store",
  "X-Robots-Tag": "noindex, nofollow",
};

// The original workbook uses inline scripts and styles, embedded images, and
// Google Fonts. Its exercises must never initiate a network write.
const workbookPolicy = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline' https://fonts.googleapis.com",
  "font-src https://fonts.gstatic.com",
  "img-src data:",
  "connect-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join("; ");

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string; format: string }> },
) {
  const { slug, format } = await params;
  const webinar = findPublishedWebinar(slug);
  if (!webinar || (format !== "interactive" && format !== "pdf")) {
    return new NextResponse("Workbook not found.", {
      status: 404,
      headers: privateHeaders,
    });
  }
  if (
    !hasWorkbookAccess(
      slug,
      request.cookies.get(workbookCookieName(slug))?.value,
    )
  ) {
    return new NextResponse(
      "Return to /webinar and enter your email to access the workbook.",
      {
        status: 401,
        headers: privateHeaders,
      },
    );
  }

  const pdf = format === "pdf";
  const pdfBytes =
    pdf && request.nextUrl.searchParams.get("delivery") === "bytes";
  const filename = pdf ? webinar.pdfWorkbook : webinar.interactiveWorkbook;
  try {
    const data = await readFile(
      path.join(process.cwd(), "private-content", "webinar", filename),
    );
    return new NextResponse(new Uint8Array(data), {
      headers: {
        ...privateHeaders,
        "Content-Length": String(data.byteLength),
        ...(pdf
          ? {
              "Content-Type": pdfBytes
                ? "application/octet-stream"
                : "application/pdf",
              ...(!pdfBytes && {
                "Content-Disposition": `attachment; filename="${filename}"`,
              }),
            }
          : {
              "Content-Type": "text/html; charset=utf-8",
              "Content-Security-Policy": workbookPolicy,
            }),
      },
    });
  } catch {
    return new NextResponse(
      "The workbook is temporarily unavailable. Please try again shortly.",
      {
        status: 503,
        headers: privateHeaders,
      },
    );
  }
}
