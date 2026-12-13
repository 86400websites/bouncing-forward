import { CircleDotIcon, CirclePauseIcon, DownloadIcon } from "lucide-react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import {
  AnchorCta,
  SECONDARY_CTA_CLASS,
  TEXT_LINK_CLASS,
} from "@/app/conversation/form-parts";
import { SITE_URL } from "@/lib/site";
import { cn } from "@/lib/utils";
import { fill } from "@/lib/webinar-campaign/copy";
import {
  loadManagerView,
  managerHref,
  readManagerAccess,
  REPORT_PAGE_PATH,
  SITE_SOURCE,
  type ClearModel,
  type Email01Model,
  type ManagerView,
  type StatusModel,
} from "@/lib/webinar-campaign/manager";
import { MANAGER_COPY } from "@/lib/webinar-campaign/manager-copy";
import { ConfirmForm } from "./action-form";
import {
  checkMailchimp,
  clearPreviousNumbers,
  prepareMailchimp,
  publish,
  saveDraft,
  scheduleMailchimp,
  startNewWebinar,
  switchOff,
  unscheduleMailchimp,
} from "./actions";
import { ManagerEditor } from "./editor";
import { MailchimpPanel } from "./mailchimp-panel";
import { BringInForm, NewWebinarForm } from "./new-webinar-form";
import { UnsavedNotice, UnsavedProvider } from "./unsaved";

/**
 * /report/webinar — the private Webinar Manager (W3). Hidden from search,
 * outside the sitemap and the navigation; the site's own header and footer
 * stay.
 *
 * The same gate as /report: a report setting missing or weak → "switched
 * off" (nothing read); no valid session cookie → back to /report, which
 * asks for the password. Signed in, the page is read fresh on every
 * request, top to bottom: 1. status (live or off, the webinars, switch
 * off), 2. details, 3. words, 4. save, preview and publish, 5. Mailchimp
 * (and email 01, set up by hand), 6. a new webinar and the previous
 * webinar's numbers, 7. the report. Every change is a server action that
 * checks the session again and calls src/lib/webinar-campaign/manager.ts.
 * The address always names the webinar shown (W4), so the page stays on it
 * when a newer one is created.
 *
 * Nothing secret reaches the browser: no password, secret or key, and no
 * setting other than the webinar's own facts the owner typed in (the Zoom
 * link is shown only here, to edit it).
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;
// Mailchimp's prepare and schedule make one request per email at most.
export const maxDuration = 60;

export const metadata: Metadata = {
  title: MANAGER_COPY.meta.title,
  robots: { index: false, follow: false },
};

const LOGOUT_ACTION = "/report/logout";
const CARD = "border-border bg-card mt-8 rounded-xl border p-5 sm:p-8";
const H2 = "text-2xl leading-tight font-extrabold";
const HINT = "text-muted-foreground mt-2 text-sm leading-relaxed";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function WebinarManagerPage({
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
  if (access.kind === "off") return <SwitchedOff />;
  if (access.kind === "signed-out") redirect(REPORT_PAGE_PATH);

  const eventId = typeof params.event === "string" ? params.event : null;
  const load = () =>
    loadManagerView(
      { env: process.env, fetch, now: () => now },
      { eventId, siteUrl: SITE_URL },
    );
  let view = await load();
  // The page is also read again after every change: one read that fails then
  // would put the error in the place of the answer and of everything typed.
  if (view.kind === "failed") view = await load();
  if (view.kind !== "ready") return <LoadFailed />;
  if (view.working && view.working.eventId !== eventId) {
    redirect(managerHref(view.working.eventId));
  }
  return <Manager view={view} />;
}

// ── Shared parts ──────────────────────────────────────────────────────────

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <section className="bg-muted">
      <div className="mx-auto max-w-4xl px-5 py-12 sm:px-6 sm:py-16 lg:px-8 lg:py-20">
        {children}
      </div>
    </section>
  );
}

function Eyebrow() {
  // On white, the accent text meets AA (it does not on the muted wash).
  return (
    <p className="bg-card text-brand-accent-text ring-border inline-flex rounded-full px-3 py-1 text-xs font-bold tracking-[0.08em] uppercase ring-1">
      {MANAGER_COPY.page.eyebrow}
    </p>
  );
}

function SwitchedOff() {
  return (
    <Shell>
      <Eyebrow />
      <div className="border-border bg-card mt-6 rounded-xl border p-6 sm:p-8">
        <h1 className="text-2xl leading-tight font-extrabold sm:text-3xl">
          {MANAGER_COPY.off.heading}
        </h1>
        <p className={HINT}>{MANAGER_COPY.off.body}</p>
      </div>
    </Shell>
  );
}

function LoadFailed() {
  return (
    <Shell>
      <Eyebrow />
      <div className="border-destructive bg-card mt-6 rounded-xl border-2 p-6 sm:p-8">
        <h1 className="text-2xl leading-tight font-extrabold sm:text-3xl">
          {MANAGER_COPY.failed.heading}
        </h1>
        <p className={HINT}>{MANAGER_COPY.failed.body}</p>
        <div className="mt-6">
          <a href={REPORT_PAGE_PATH} className={SECONDARY_CTA_CLASS}>
            {MANAGER_COPY.page.backToReport}
          </a>
        </div>
      </div>
    </Shell>
  );
}

// ── The manager ───────────────────────────────────────────────────────────

type ReadyView = Extract<ManagerView, { kind: "ready" }>;

function Manager({ view }: { view: ReadyView }) {
  const { working } = view;
  return (
    <Shell>
      <Eyebrow />
      <h1 className="mt-4 text-3xl leading-tight font-extrabold text-balance sm:text-4xl">
        {MANAGER_COPY.page.heading}
      </h1>
      <p className="text-muted-foreground mt-3 leading-relaxed">
        {MANAGER_COPY.page.intro}
      </p>
      <p className="mt-3 text-sm leading-relaxed font-semibold">
        {view.status.modeText}
      </p>
      {working ? (
        <p className="mt-3 text-sm leading-relaxed">
          {fill(MANAGER_COPY.page.working, { id: working.eventId })}
        </p>
      ) : null}
      <p className="mt-2">
        <a href={REPORT_PAGE_PATH} className={TEXT_LINK_CLASS}>
          {MANAGER_COPY.page.backToReport}
        </a>
      </p>

      <Status status={view.status} />

      {working ? (
        <UnsavedProvider key={working.eventId}>
          <ManagerEditor
            form={working.draftForm}
            publish={working.publish}
            saveAction={saveDraft}
            publishAction={publish}
          />
          <MailchimpPanel
            model={working.mailchimp}
            prepareAction={prepareMailchimp}
            scheduleAction={scheduleMailchimp}
            unscheduleAction={unscheduleMailchimp}
            checkAction={checkMailchimp}
          />
          <Email01Box model={working.email01} />
        </UnsavedProvider>
      ) : (
        <section aria-labelledby="manager-start-heading" className={CARD}>
          <h2 id="manager-start-heading" className={H2}>
            {MANAGER_COPY.start.heading}
          </h2>
          <p className={HINT}>{MANAGER_COPY.start.body}</p>
          <BringInForm action={startNewWebinar} source={SITE_SOURCE} />
          <p className={HINT}>{MANAGER_COPY.start.or}</p>
        </section>
      )}

      <section aria-labelledby="manager-new-heading" className={CARD}>
        <h2 id="manager-new-heading" className={H2}>
          {MANAGER_COPY.newWebinar.heading}
        </h2>
        <p className={HINT}>{view.newWebinar.body}</p>
        <NewWebinarForm model={view.newWebinar} action={startNewWebinar} />
        <ClearNumbers model={view.clear} />
      </section>

      <section aria-labelledby="manager-report-heading" className={CARD}>
        <h2 id="manager-report-heading" className={H2}>
          {MANAGER_COPY.report.heading}
        </h2>
        <p className={HINT}>{MANAGER_COPY.report.body}</p>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <a href={REPORT_PAGE_PATH} className={SECONDARY_CTA_CLASS}>
            {MANAGER_COPY.report.link}
          </a>
          <form method="post" action={LOGOUT_ACTION}>
            <button type="submit" className={SECONDARY_CTA_CLASS}>
              {MANAGER_COPY.page.signOut}
            </button>
          </form>
        </div>
      </section>
    </Shell>
  );
}

// ── 1. Status ─────────────────────────────────────────────────────────────

function Status({ status }: { status: StatusModel }) {
  const s = MANAGER_COPY.status;
  const on = status.mode === "manager" && status.canSwitchOff;
  const Icon = on ? CircleDotIcon : CirclePauseIcon;
  return (
    <section aria-labelledby="manager-status-heading" className={CARD}>
      <h2 id="manager-status-heading" className={H2}>
        {s.heading}
      </h2>
      <p className="mt-4 flex items-start gap-2 leading-relaxed font-semibold">
        <Icon
          aria-hidden="true"
          className={cn(
            "mt-1 size-4 shrink-0",
            on ? "text-brand-accent-text" : "text-muted-foreground",
          )}
        />
        <span>{status.stateText}</span>
      </p>
      {status.sinceText ? <p className={HINT}>{status.sinceText}</p> : null}
      <div className="mt-4">
        <AnchorCta
          href={status.publicUrl}
          label={s.publicPage}
          variant="secondary"
          newTab
        />
      </div>

      {status.list.length > 0 ? (
        <div className="border-border mt-6 border-t pt-6">
          <h3 className="font-[family-name:var(--font-display)] text-lg font-extrabold">
            {s.webinars}
          </h3>
          <ul className="divide-border mt-3 divide-y">
            {status.list.map((item) => (
              <li
                key={item.eventId}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2"
              >
                <div className="min-w-0">
                  <p className="font-semibold break-all">{item.eventId}</p>
                  <p className="text-muted-foreground text-sm">
                    {[
                      item.live
                        ? s.itemLive
                        : item.published
                          ? s.itemPublished
                          : s.itemDraft,
                      item.prepared ? s.itemPrepared : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                {item.shown ? (
                  <span className="text-muted-foreground text-sm font-semibold">
                    {s.itemShown}
                  </span>
                ) : (
                  <a
                    href={item.href}
                    className={TEXT_LINK_CLASS}
                    aria-label={`${s.itemOpen} ${item.eventId}`}
                  >
                    {s.itemOpen}
                  </a>
                )}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {status.canSwitchOff ? (
        <div className="border-border mt-6 border-t pt-6">
          <h3 className="font-[family-name:var(--font-display)] text-lg font-extrabold">
            {s.switchOffHeading}
          </h3>
          <p className={HINT}>{s.switchOffBody}</p>
          {status.switchOffNote ? (
            <p className={HINT}>{status.switchOffNote}</p>
          ) : null}
          <ConfirmForm
            id="manager-switch-off"
            action={switchOff}
            hidden={{}}
            confirmLabel={s.switchOffConfirm}
            submitLabel={s.switchOffSubmit}
            pendingLabel={s.switchOffPending}
            variant="destructive"
          />
        </div>
      ) : null}
    </section>
  );
}

// ── 5. Email 01 ───────────────────────────────────────────────────────────

function Email01Box({ model }: { model: Email01Model }) {
  const e = MANAGER_COPY.journey;
  return (
    <section aria-labelledby="manager-email01-heading" className={CARD}>
      <h2 id="manager-email01-heading" className={H2}>
        {e.heading}
      </h2>
      <p className={HINT}>{e.body}</p>
      <UnsavedNotice text={e.unsaved} />
      {model.kind === "problems" ? (
        <div className="border-destructive mt-4 rounded-lg border-2 p-4">
          <p className="text-destructive text-sm font-semibold">
            {e.unavailable}
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-relaxed break-words">
            {model.problems.map((problem, index) => (
              <li key={`${index}-${problem}`}>{problem}</li>
            ))}
          </ul>
        </div>
      ) : (
        <>
          <div className="mt-4 space-y-1 text-sm leading-relaxed font-semibold">
            <p className="break-words">
              {fill(e.subject, { subject: model.subject })}
            </p>
            <p className="break-all">{fill(e.tag, { tag: model.tag })}</p>
          </div>
          <div className="mt-5">
            <a
              href={model.downloadHref}
              download={model.fileName}
              className={cn(SECONDARY_CTA_CLASS, "gap-2")}
            >
              <DownloadIcon aria-hidden="true" className="size-4" />
              {e.download}
            </a>
          </div>
          {model.fromDraft ? <p className={HINT}>{e.draftNote}</p> : null}
          <h3 className="mt-6 font-[family-name:var(--font-display)] text-lg font-extrabold">
            {e.stepsHeading}
          </h3>
          <p className={HINT}>{e.keepFlow}</p>
          <ol className="mt-3 list-decimal space-y-2 pl-6 leading-relaxed">
            <li>{e.stepCreate}</li>
            <li>{fill(e.stepTrigger, { tag: model.tag })}</li>
            <li>{e.stepEmail}</li>
            <li>{fill(e.stepSettings, { name: model.flowName })}</li>
            <li>{e.stepTurnOn}</li>
          </ol>
          <p className="bg-muted mt-4 rounded-lg p-4 text-sm leading-relaxed">
            {e.tagWarning}
          </p>
          <details className="mt-4">
            <summary className="focus-visible:outline-ring inline-flex min-h-11 cursor-pointer items-center rounded-sm font-[family-name:var(--font-display)] text-sm font-bold focus-visible:outline-2 focus-visible:outline-offset-2">
              {e.showHtml}
            </summary>
            <label
              htmlFor="manager-email01-html"
              className="mt-3 block text-sm font-semibold"
            >
              {e.htmlLabel}
            </label>
            <textarea
              id="manager-email01-html"
              readOnly
              value={model.html}
              rows={10}
              spellCheck={false}
              className="border-input bg-background focus-visible:border-ring focus-visible:ring-ring/40 mt-2 w-full rounded-md border px-3 py-2 font-mono text-xs outline-none focus-visible:ring-2"
            />
          </details>
        </>
      )}
    </section>
  );
}

// ── 6. The previous webinar's numbers ─────────────────────────────────────

function ClearNumbers({ model }: { model: ClearModel }) {
  const c = MANAGER_COPY.clear;
  return (
    <div className="border-border mt-8 border-t pt-6">
      <h3 className="font-[family-name:var(--font-display)] text-lg font-extrabold">
        {c.heading}
      </h3>
      {model.kind !== "ready" ? (
        <p className={HINT}>{model.text}</p>
      ) : (
        <>
          <p className="mt-3 leading-relaxed font-semibold">{model.summary}</p>
          <p className={HINT}>{c.untouched}</p>
          <p className="bg-muted mt-4 rounded-lg p-4 text-sm leading-relaxed">
            {c.tip}
          </p>
          <ConfirmForm
            id="manager-clear"
            action={clearPreviousNumbers}
            hidden={{
              event: model.eventId,
              working: model.working,
              marker: model.marker,
            }}
            confirmLabel={model.confirmLabel}
            submitLabel={c.submit}
            pendingLabel={c.pending}
            variant="destructive"
          />
        </>
      )}
    </div>
  );
}
