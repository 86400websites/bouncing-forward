import type { Metadata } from "next";
import { cookies } from "next/headers";
import { VideoEmbed } from "@/components/course/video-embed";
import { WorkbookAccessForm } from "@/components/webinar/workbook-access-form";
import {
  publishedWebinars,
  recordedWebinarsIndexable,
} from "@/lib/recorded-webinars";
import {
  hasWorkbookAccess,
  workbookCookieName,
  workbookMarketingEnabled,
  workbookPreviewMode,
} from "@/lib/webinar-workbook-access";

const title = "Webinars";
const description =
  "Watch recorded Bouncing Forward webinars and access their companion workbooks.";
const firstRecording = publishedWebinars[0];

export function generateMetadata(): Metadata {
  return {
    title,
    description,
    alternates: { canonical: "/webinar" },
    openGraph: {
      title: "Webinars | Bouncing Forward",
      description,
      url: "/webinar",
      images: [firstRecording?.shareImage ?? "/assets/book/cover-3d.jpeg"],
    },
    ...(recordedWebinarsIndexable() ? {} : { robots: { index: false } }),
  };
}

export default async function WebinarPage() {
  const cookieStore = await cookies();
  const previewMode = workbookPreviewMode();
  return (
    <section className="bg-muted">
      <div className="mx-auto max-w-4xl px-5 pt-10 pb-16 sm:px-6 sm:pt-14 lg:px-8">
        <h1 className="text-4xl leading-tight font-extrabold sm:text-5xl">
          {title}
        </h1>
        <div className="mt-7 space-y-14">
          {publishedWebinars.map((webinar) => (
            <article
              key={webinar.slug}
              aria-labelledby={`title-${webinar.slug}`}
            >
              <h2
                id={`title-${webinar.slug}`}
                className="mb-4 text-2xl leading-tight font-extrabold sm:text-3xl"
              >
                {webinar.title}
              </h2>
              <VideoEmbed id={webinar.youtubeId} title={webinar.title} />
              <p className="mt-3 text-sm">
                <a
                  href={`https://www.youtube.com/watch?v=${webinar.youtubeId}`}
                  className="text-brand-accent-text font-semibold underline underline-offset-4"
                >
                  Watch on YouTube
                </a>
              </p>
              <WorkbookAccessForm
                slug={webinar.slug}
                pdfFilename={webinar.pdfWorkbook}
                marketingEnabled={
                  previewMode === null && workbookMarketingEnabled()
                }
                previewMode={previewMode}
                initiallyUnlocked={hasWorkbookAccess(
                  webinar.slug,
                  cookieStore.get(workbookCookieName(webinar.slug))?.value,
                )}
              />
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
