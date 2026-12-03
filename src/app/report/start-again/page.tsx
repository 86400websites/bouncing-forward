import { CircleAlertIcon } from "lucide-react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import {
  inputClass,
  labelClass,
  SECONDARY_CTA_CLASS,
} from "@/app/conversation/form-parts";
import {
  hasNoLiveWebinar,
  loadCampaignContext,
  type CampaignContext,
} from "@/lib/webinar-campaign/event-source";
import { REPORT_COPY } from "@/lib/webinar-campaign/report-copy";
import {
  loadReport,
  REPORT_PATH,
  reportSessionGate,
  type ReportDeps,
  type ReportState,
} from "@/lib/webinar-campaign/report-handlers";
import {
  buildReportTable,
  startAgainNotice,
  startAgainSummary,
  type Notice,
} from "@/lib/webinar-campaign/report-view";
import { SubmitOnceButton } from "./submit-once-button";

/**
 * /report/start-again — the confirmation step before the report's numbers
 * for this webinar are cleared (W2). Hidden from search; private.
 *
 * Needs a valid session (otherwise back to /report, which asks for the
 * password; nothing is read first). Reads the counts on every request: when
 * the store does not answer, an error and no form. Otherwise it says what is
 * lost (the visits and registrations shown, for this webinar only), what is
 * not touched (Mailchimp, the emails, the seats) and to take a screenshot
 * first. The form posts to /report/reset with the server's campaign and the
 * period marker of the numbers shown, a required "yes" box and the password
 * typed again; the reset happens only while that marker still matches, so a
 * stale page can never clear numbers the operator has not seen. Its button
 * sends the form once (a double click must not land on "the numbers
 * changed" after a reset that worked); without JavaScript it is a plain
 * submit button.
 *
 * A notice shows only for one of the page's fixed `?m=` codes.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata: Metadata = {
  title: REPORT_COPY.meta.startAgainTitle,
  robots: { index: false, follow: false },
};

const RESET_ACTION = "/report/reset";
const NOTICE_ID = "start-again-notice";
const PASSWORD_MAX_LENGTH = 256;

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** The report reads the request's campaign (event-source.ts). */
function reportDeps(context: CampaignContext): ReportDeps {
  return {
    env: context.settings,
    now: () => new Date(),
    fetch,
    definition: context.definition,
  };
}

export default async function StartAgainPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const [params, requestHeaders] = await Promise.all([searchParams, headers()]);
  const cookie = requestHeaders.get("cookie");
  const contextDeps = { env: process.env, fetch, now: () => new Date() };
  // W3: not signed in (or the report off) → back to /report before the
  // webinar is loaded, so such a request never reaches the webinar store
  // (Codex W3 round 3).
  if (reportSessionGate(contextDeps.env, cookie, new Date()) !== "signed-in") {
    redirect(REPORT_PATH);
  }
  const context = await loadCampaignContext(contextDeps);
  // W3: manager mode with no live webinar has nothing to start again
  // (/report says so); its context's id is event.ts's, for shapes only.
  if (hasNoLiveWebinar(context)) redirect(REPORT_PATH);
  const state = await loadReport(reportDeps(context), cookie);
  if (state.kind === "off" || state.kind === "signed-out") {
    redirect(REPORT_PATH);
  }
  const notice = startAgainNotice(
    typeof params.m === "string" ? params.m : null,
  );

  return (
    <section className="bg-muted">
      <div className="mx-auto max-w-2xl px-5 py-12 sm:px-6 sm:py-16 lg:px-8 lg:py-20">
        {/* On white, the accent text meets AA (it does not on the muted wash). */}
        <p className="bg-card text-brand-accent-text ring-border inline-flex rounded-full px-3 py-1 text-xs font-bold tracking-[0.08em] uppercase ring-1">
          {REPORT_COPY.page.eyebrow}
        </p>
        <h1 className="mt-4 text-3xl leading-tight font-extrabold text-balance sm:text-4xl">
          {REPORT_COPY.startAgain.heading}
        </h1>
        {notice ? <NoticeBox notice={notice} /> : null}
        {state.kind === "loaded" ? (
          <ConfirmForm state={state} notice={notice} />
        ) : (
          <LoadFailed />
        )}
      </div>
    </section>
  );
}

/** Every start-again notice is a refusal: shown in red, with an icon and words. */
function NoticeBox({ notice }: { notice: Notice }) {
  return (
    <div
      id={NOTICE_ID}
      role="alert"
      className="border-destructive bg-card mt-6 flex items-start gap-3 rounded-xl border-2 p-4 sm:p-5"
    >
      <CircleAlertIcon
        aria-hidden="true"
        className="text-destructive mt-1 size-5 shrink-0"
      />
      <p className="text-destructive leading-relaxed font-semibold">
        {notice.text}
      </p>
    </div>
  );
}

function LoadFailed() {
  return (
    <div className="border-destructive bg-card mt-6 rounded-xl border-2 p-6 sm:p-8">
      <h2 className="text-2xl leading-tight font-extrabold sm:text-3xl">
        {REPORT_COPY.loadFailed.heading}
      </h2>
      <p className="text-muted-foreground mt-3 leading-relaxed">
        {REPORT_COPY.loadFailed.body}
      </p>
      <div className="mt-6">
        <a href={REPORT_PATH} className={SECONDARY_CTA_CLASS}>
          {REPORT_COPY.startAgain.back}
        </a>
      </div>
    </div>
  );
}

type LoadedState = Extract<ReportState, { kind: "loaded" }>;

function ConfirmForm({
  state,
  notice,
}: {
  state: LoadedState;
  notice: Notice | null;
}) {
  const { total } = buildReportTable(state.counts);
  const wrong = notice?.code === "wrong";
  const unconfirmed = notice?.code === "confirm";
  return (
    <form
      method="post"
      action={RESET_ACTION}
      className="border-border bg-card mt-6 rounded-xl border p-6 shadow-sm sm:p-8"
    >
      <p className="text-lg leading-relaxed font-semibold">
        {startAgainSummary(state.event.title, total)}
      </p>
      <p className="text-muted-foreground mt-3 leading-relaxed">
        {REPORT_COPY.startAgain.untouched}
      </p>
      <p className="bg-muted mt-5 rounded-lg p-4 leading-relaxed">
        {REPORT_COPY.startAgain.tip}
      </p>

      {/* The server's campaign and the period shown: the reset happens only
          while both still match. */}
      <input type="hidden" name="campaign" value={state.event.campaignId} />
      <input type="hidden" name="marker" value={state.counts.marker} />

      <label
        htmlFor="start-again-confirm"
        className="mt-6 flex min-h-11 cursor-pointer items-center gap-3 font-semibold"
      >
        <input
          id="start-again-confirm"
          type="checkbox"
          name="confirm"
          value="yes"
          required
          aria-invalid={unconfirmed || undefined}
          aria-describedby={unconfirmed ? NOTICE_ID : undefined}
          className="accent-destructive focus-visible:outline-ring size-5 shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2"
        />
        <span>{REPORT_COPY.startAgain.confirm}</span>
      </label>

      <div className="mt-5">
        <label htmlFor="start-again-password" className={labelClass}>
          {REPORT_COPY.startAgain.password}
        </label>
        <input
          id="start-again-password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          maxLength={PASSWORD_MAX_LENGTH}
          aria-invalid={wrong || undefined}
          aria-describedby={wrong ? NOTICE_ID : undefined}
          className={inputClass(wrong)}
        />
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <SubmitOnceButton
          label={REPORT_COPY.startAgain.submit}
          className="bg-destructive text-destructive-foreground hover:bg-destructive/90 focus-visible:outline-ring inline-flex min-h-11 items-center rounded-full px-6 py-3 font-[family-name:var(--font-display)] text-sm font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
        />
        <a href={REPORT_PATH} className={SECONDARY_CTA_CLASS}>
          {REPORT_COPY.startAgain.keep}
        </a>
      </div>
    </form>
  );
}
