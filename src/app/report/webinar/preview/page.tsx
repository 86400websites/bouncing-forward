import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { SECONDARY_CTA_CLASS } from "@/app/conversation/form-parts";
import { LandingBody } from "@/app/conversation/landing-body";
import { SITE_URL } from "@/lib/site";
import { fill } from "@/lib/webinar-campaign/copy";
import {
  loadPreview,
  MANAGER_PATH,
  readManagerAccess,
  REPORT_PAGE_PATH,
  type ManagerPreview,
} from "@/lib/webinar-campaign/manager";
import { MANAGER_COPY } from "@/lib/webinar-campaign/manager-copy";
import { Notice } from "../action-form";

/**
 * /report/webinar/preview — the Webinar Manager's preview (W3): the saved
 * draft of the webinar `?event=` names (else the newest), as the real
 * landing page body shows it while registration is open, under a PREVIEW
 * banner; then its emails, each in a sandboxed frame (no scripts, and links
 * that open nothing). Private like /report: no valid session → back to
 * /report; nothing secret reaches the browser.
 *
 * Nothing here can send or count: the seat form's submit is disabled
 * (`preview`), and the arrival counter that the live page mounts is never
 * rendered here.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata: Metadata = {
  title: MANAGER_COPY.meta.previewTitle,
  robots: { index: false, follow: false },
};

const HINT = "text-muted-foreground mt-2 text-sm leading-relaxed";
/** The light link button the landing page uses on its brand-coloured band. */
const ON_PRIMARY_LINK =
  "bg-card text-primary hover:bg-muted focus-visible:outline-card inline-flex min-h-11 items-center rounded-full px-6 py-3 font-[family-name:var(--font-display)] text-sm font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function WebinarPreviewPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const [params, requestHeaders] = await Promise.all([searchParams, headers()]);
  const now = new Date();
  const access = readManagerAccess(
    process.env,
    requestHeaders.get("cookie"),
    now,
  );
  if (access.kind !== "signed-in") redirect(REPORT_PAGE_PATH);

  const eventId = typeof params.event === "string" ? params.event : null;
  const preview = await loadPreview(
    { env: process.env, fetch, now: () => now },
    { eventId, siteUrl: SITE_URL },
  );
  if (preview.kind !== "ready") return <NothingToShow preview={preview} />;
  const backHref = `${MANAGER_PATH}?event=${preview.eventId}`;

  return (
    <>
      <section className="bg-primary text-primary-foreground">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-5 py-5 sm:px-6 lg:px-8">
          <div className="max-w-3xl min-w-0">
            <p className="bg-card text-primary inline-flex rounded-full px-3 py-1 text-xs font-bold tracking-[0.08em] uppercase">
              {MANAGER_COPY.preview.banner}
            </p>
            <p className="mt-2 leading-relaxed font-semibold">
              {preview.bannerText}
            </p>
            {preview.started ? (
              <p className="mt-1 text-sm leading-relaxed opacity-90">
                {MANAGER_COPY.preview.started}
              </p>
            ) : null}
          </div>
          <a href={backHref} className={ON_PRIMARY_LINK}>
            {MANAGER_COPY.preview.back}
          </a>
        </div>
      </section>

      {preview.landing ? (
        <LandingBody
          view={preview.landing}
          previewNote={MANAGER_COPY.preview.formNote}
        />
      ) : (
        <Problems
          heading={MANAGER_COPY.preview.pageProblems}
          problems={preview.landingProblems}
        />
      )}

      <section aria-labelledby="preview-emails-heading" className="bg-muted">
        <div className="mx-auto max-w-4xl px-5 py-12 sm:px-6 sm:py-16 lg:px-8">
          <h2
            id="preview-emails-heading"
            className="text-3xl leading-tight font-extrabold"
          >
            {MANAGER_COPY.preview.emailsHeading}
          </h2>
          <p className={HINT}>
            {fill(MANAGER_COPY.preview.emailsIntro, { nameTag: "*|FNAME|*" })}
          </p>
          {preview.emailProblems.length > 0 ? (
            <ProblemList
              heading={MANAGER_COPY.preview.emailProblems}
              problems={preview.emailProblems}
            />
          ) : null}
          {preview.emails.map((email) => (
            <article
              key={email.id}
              aria-labelledby={`preview-email-${email.id}`}
              className="border-border bg-card mt-8 rounded-xl border p-5 sm:p-8"
            >
              <h3
                id={`preview-email-${email.id}`}
                className="text-2xl leading-tight font-extrabold"
              >
                {email.title}
              </h3>
              <div className="mt-3 space-y-1 text-sm leading-relaxed break-words">
                <p className="font-semibold">{email.subject}</p>
                <p>{email.preview}</p>
                <p>{email.audience}</p>
                <p>{email.sends}</p>
                <p>{email.source}</p>
              </div>
              {email.notes.map((note) => (
                <Notice key={note} text={note} />
              ))}
              <iframe
                title={email.frameTitle}
                srcDoc={email.frame}
                sandbox=""
                loading="lazy"
                className="border-border mt-5 h-[36rem] w-full rounded-lg border bg-white"
              />
            </article>
          ))}
          <div className="mt-10">
            <a href={backHref} className={SECONDARY_CTA_CLASS}>
              {MANAGER_COPY.preview.back}
            </a>
          </div>
        </div>
      </section>
    </>
  );
}

function ProblemList({
  heading,
  problems,
}: {
  heading: string;
  problems: readonly string[];
}) {
  return (
    <div className="border-destructive bg-card mt-6 rounded-xl border-2 p-5 sm:p-6">
      <p className="text-destructive font-semibold">{heading}</p>
      <ul className="mt-3 list-disc space-y-1 pl-5 text-sm leading-relaxed break-words">
        {problems.map((problem, index) => (
          <li key={`${index}-${problem}`}>{problem}</li>
        ))}
      </ul>
    </div>
  );
}

function Problems({
  heading,
  problems,
}: {
  heading: string;
  problems: readonly string[];
}) {
  return (
    <section className="bg-muted">
      <div className="mx-auto max-w-4xl px-5 py-12 sm:px-6 lg:px-8">
        <ProblemList heading={heading} problems={problems} />
      </div>
    </section>
  );
}

function NothingToShow({
  preview,
}: {
  preview: Exclude<ManagerPreview, { kind: "ready" }>;
}) {
  const failed = preview.kind === "failed";
  return (
    <section className="bg-muted">
      <div className="mx-auto max-w-xl px-5 py-12 sm:px-6 sm:py-16 lg:px-8 lg:py-20">
        <div
          className={
            failed
              ? "border-destructive bg-card rounded-xl border-2 p-6 sm:p-8"
              : "border-border bg-card rounded-xl border p-6 sm:p-8"
          }
        >
          <h1 className="text-2xl leading-tight font-extrabold sm:text-3xl">
            {failed ? MANAGER_COPY.failed.heading : MANAGER_COPY.preview.none}
          </h1>
          {failed ? <p className={HINT}>{MANAGER_COPY.failed.body}</p> : null}
          <div className="mt-6">
            <a href={MANAGER_PATH} className={SECONDARY_CTA_CLASS}>
              {MANAGER_COPY.preview.back}
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}
