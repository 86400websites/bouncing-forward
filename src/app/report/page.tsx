import {
  CircleAlertIcon,
  CircleCheckIcon,
  CircleDotIcon,
  CirclePauseIcon,
  InfoIcon,
} from "lucide-react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import {
  inputClass,
  labelClass,
  SECONDARY_CTA_CLASS,
  SubmitButton,
} from "@/app/conversation/form-parts";
import { SITE_URL } from "@/lib/site";
import { cn } from "@/lib/utils";
import {
  hasNoLiveWebinar,
  loadCampaignContext,
  type CampaignContext,
} from "@/lib/webinar-campaign/event-source";
import { MANAGER_COPY } from "@/lib/webinar-campaign/manager-copy";
import { REPORT_COPY } from "@/lib/webinar-campaign/report-copy";
import {
  loadReport,
  reportSessionGate,
  START_AGAIN_PATH,
  type ReportDeps,
  type ReportState,
} from "@/lib/webinar-campaign/report-handlers";
import {
  buildReportTable,
  dataFromLine,
  formatCount,
  reportNotice,
  trackedLinkViews,
  type Notice,
  type ReportTable,
} from "@/lib/webinar-campaign/report-view";
import { CopyLinkButton } from "./copy-link-button";

/**
 * /report — the private webinar report (W2). Hidden from search, outside
 * the sitemap and the navigation; the site's own header and footer stay.
 *
 * Worked out on every request, never cached: a report setting missing or
 * weak → "switched off" (nothing read); no valid session cookie → the
 * password form (it posts to /report/login); a valid session → the store's
 * counts for the server's campaign: one line saying whether counting is on
 * (so zeroes or frozen numbers are never mistaken for real traffic), three
 * headline values, the eight platform rows and their total, the seven
 * tracked links to copy, the database the numbers come from, "start again"
 * and "sign out". When the store does not answer: a calm error, never
 * zeroes.
 *
 * A notice shows only for one of the page's fixed `?m=` codes (see
 * report-view.ts), so nothing from the address is ever echoed. Nothing
 * secret reaches the browser: no password, secret, key, token or person
 * code — only words, counts and the public tracked links (the period marker
 * appears only in the start-again form).
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata: Metadata = {
  title: REPORT_COPY.meta.title,
  robots: { index: false, follow: false },
};

const LOGIN_ACTION = "/report/login";
const LOGOUT_ACTION = "/report/logout";
const NOTICE_ID = "report-notice";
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

export default async function ReportPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const [params, requestHeaders] = await Promise.all([searchParams, headers()]);
  const code = typeof params.m === "string" ? params.m : null;
  const cookie = requestHeaders.get("cookie");
  const contextDeps = { env: process.env, fetch, now: () => new Date() };
  // W3: the report's own settings and session come first, as in W2, so a
  // request that is not signed in never reaches the webinar store (in
  // manager mode, loading the webinar reads it) (Codex W3 round 3).
  const session = reportSessionGate(contextDeps.env, cookie, new Date());
  if (session === "off") return <SwitchedOff />;
  if (session === "signed-out") {
    return <SignIn notice={reportNotice(code, false)} />;
  }
  const context = await loadCampaignContext(contextDeps);
  // W3: in manager mode with no live webinar there is no campaign to report
  // on. Say which (with the way to the manager) and read nothing: "dormant"
  // means nothing is published or the page is switched off; any other kind
  // means the webinar database couldn't be read just now (never "publish
  // one", which would send the owner the wrong way).
  if (hasNoLiveWebinar(context)) {
    return context.config.kind === "dormant" ? (
      <NoLiveWebinar
        heading={MANAGER_COPY.report.noLiveHeading}
        body={MANAGER_COPY.report.noLiveBody}
      />
    ) : (
      <NoLiveWebinar
        heading={MANAGER_COPY.failed.heading}
        body={MANAGER_COPY.failed.body}
      />
    );
  }
  const state = await loadReport(reportDeps(context), cookie);

  if (state.kind === "off") return <SwitchedOff />;
  if (state.kind === "signed-out") {
    return <SignIn notice={reportNotice(code, false)} />;
  }
  return <Report state={state} notice={reportNotice(code, true)} />;
}

// ── Shared parts ──────────────────────────────────────────────────────────

function Shell({
  children,
  wide = false,
}: {
  children: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <section className="bg-muted">
      <div
        className={cn(
          "mx-auto px-5 py-12 sm:px-6 sm:py-16 lg:px-8 lg:py-20",
          wide ? "max-w-4xl" : "max-w-xl",
        )}
      >
        {children}
      </div>
    </section>
  );
}

function Eyebrow() {
  // On white, the accent text meets AA (it does not on the muted wash).
  return (
    <p className="bg-card text-brand-accent-text ring-border inline-flex rounded-full px-3 py-1 text-xs font-bold tracking-[0.08em] uppercase ring-1">
      {REPORT_COPY.page.eyebrow}
    </p>
  );
}

/** A notice from the address's fixed `m` code: never colour alone. */
function NoticeBox({ notice }: { notice: Notice }) {
  const error = notice.tone === "error";
  const Icon = error
    ? CircleAlertIcon
    : notice.tone === "success"
      ? CircleCheckIcon
      : InfoIcon;
  return (
    <div
      id={NOTICE_ID}
      role={error ? "alert" : "status"}
      className={cn(
        "bg-card mt-6 flex items-start gap-3 rounded-xl border-2 p-4 sm:p-5",
        error ? "border-destructive" : "border-brand-accent",
      )}
    >
      <Icon
        aria-hidden="true"
        className={cn(
          "mt-1 size-5 shrink-0",
          error ? "text-destructive" : "text-brand-accent-text",
        )}
      />
      <p
        className={cn(
          "leading-relaxed font-semibold",
          error && "text-destructive",
        )}
      >
        {notice.text}
      </p>
    </div>
  );
}

// ── Switched off ──────────────────────────────────────────────────────────

function SwitchedOff() {
  return (
    <Shell>
      <Eyebrow />
      <div className="border-border bg-card mt-6 rounded-xl border p-6 sm:p-8">
        <h1 className="text-2xl leading-tight font-extrabold sm:text-3xl">
          {REPORT_COPY.off.heading}
        </h1>
      </div>
    </Shell>
  );
}

/**
 * W3, manager mode with no live webinar (nothing published, switched off,
 * or the webinar database unreadable just now): no numbers, the reason, and
 * the way to the manager.
 */
function NoLiveWebinar({ heading, body }: { heading: string; body: string }) {
  return (
    <Shell>
      <Eyebrow />
      <div className="border-border bg-card mt-6 rounded-xl border p-6 sm:p-8">
        <h1 className="text-2xl leading-tight font-extrabold sm:text-3xl">
          {heading}
        </h1>
        <p className="text-muted-foreground mt-3 leading-relaxed">{body}</p>
      </div>
      <div className="mt-8 flex flex-wrap items-center gap-3">
        <a href="/report/webinar" className={SECONDARY_CTA_CLASS}>
          {MANAGER_COPY.report.manageLink}
        </a>
        <form method="post" action={LOGOUT_ACTION}>
          <button type="submit" className={SECONDARY_CTA_CLASS}>
            {REPORT_COPY.actions.signOut}
          </button>
        </form>
      </div>
    </Shell>
  );
}

// ── Signed out ────────────────────────────────────────────────────────────

function SignIn({ notice }: { notice: Notice | null }) {
  const wrong = notice?.code === "wrong";
  return (
    <Shell>
      <Eyebrow />
      <h1 className="mt-4 text-3xl leading-tight font-extrabold text-balance sm:text-4xl">
        {REPORT_COPY.signIn.heading}
      </h1>
      {notice ? <NoticeBox notice={notice} /> : null}
      <form
        method="post"
        action={LOGIN_ACTION}
        className="border-border bg-card mt-6 rounded-xl border p-6 shadow-sm sm:p-8"
      >
        <label htmlFor="report-password" className={labelClass}>
          {REPORT_COPY.signIn.password}
        </label>
        <input
          id="report-password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          maxLength={PASSWORD_MAX_LENGTH}
          aria-invalid={wrong || undefined}
          aria-describedby={wrong ? NOTICE_ID : undefined}
          className={inputClass(wrong)}
        />
        <SubmitButton
          sending={false}
          label={REPORT_COPY.signIn.submit}
          sendingLabel={REPORT_COPY.signIn.submit}
        />
      </form>
    </Shell>
  );
}

// ── Signed in ─────────────────────────────────────────────────────────────

type SignedInState = Exclude<ReportState, { kind: "off" | "signed-out" }>;

function Report({
  state,
  notice,
}: {
  state: SignedInState;
  notice: Notice | null;
}) {
  const { event } = state;
  return (
    <Shell wide>
      <Eyebrow />
      <h1 className="mt-4 text-3xl leading-tight font-extrabold text-balance sm:text-4xl">
        {event.title}
      </h1>
      {event.sessionLines.map((line, index) => (
        <p
          key={`${index}-${line}`}
          className="text-muted-foreground mt-2 leading-snug font-semibold"
        >
          {line}
        </p>
      ))}
      {/* W3: the private Webinar Manager, behind the same sign-in. */}
      <p className="mt-4">
        <a href="/report/webinar" className={SECONDARY_CTA_CLASS}>
          {MANAGER_COPY.report.manageLink}
        </a>
      </p>
      {state.kind === "loaded" ? (
        <CountingLine collecting={state.collecting} />
      ) : null}
      {notice ? <NoticeBox notice={notice} /> : null}

      {state.kind === "loaded" ? (
        <Numbers table={buildReportTable(state.counts)} />
      ) : (
        <LoadFailed />
      )}

      <TrackedLinks />

      <div className="mt-10 flex flex-wrap items-center gap-3">
        {state.kind === "loaded" ? (
          // A plain link: no prefetch, so the store is read only when the
          // operator opens the page.
          <a href={START_AGAIN_PATH} className={SECONDARY_CTA_CLASS}>
            {REPORT_COPY.actions.startAgain}
          </a>
        ) : null}
        <form method="post" action={LOGOUT_ACTION}>
          <button type="submit" className={SECONDARY_CTA_CLASS}>
            {REPORT_COPY.actions.signOut}
          </button>
        </form>
      </div>
      {state.storeHost ? (
        <p className="text-muted-foreground mt-6 text-sm break-all">
          {dataFromLine(state.storeHost)}
        </p>
      ) : null}
    </Shell>
  );
}

/**
 * Whether new visits and registrations are being recorded right now. The
 * words carry the meaning (never colour alone); the icon is decoration.
 */
function CountingLine({ collecting }: { collecting: boolean }) {
  const Icon = collecting ? CircleDotIcon : CirclePauseIcon;
  return (
    <p className="mt-3 flex items-start gap-2 text-sm leading-snug font-semibold">
      <Icon
        aria-hidden="true"
        className={cn(
          "mt-0.5 size-4 shrink-0",
          collecting ? "text-brand-accent-text" : "text-destructive",
        )}
      />
      <span>
        {collecting ? REPORT_COPY.counting.on : REPORT_COPY.counting.off}
      </span>
    </p>
  );
}

/** "—" for no visits, with words for screen readers. */
function Conversion({ value, visits }: { value: string; visits: number }) {
  if (visits > 0) return <>{value}</>;
  return (
    <>
      <span aria-hidden="true">{value}</span>
      <span className="sr-only">{REPORT_COPY.table.noVisits}</span>
    </>
  );
}

function Headline({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-w-0 p-3 sm:p-5">
      <dt className="text-muted-foreground font-[family-name:var(--font-display)] text-xs font-bold sm:text-sm">
        {label}
      </dt>
      {/* Smaller on the narrowest phones, so "12,345" fits a third. */}
      <dd className="mt-1 font-[family-name:var(--font-display)] text-xl leading-tight font-extrabold tabular-nums min-[375px]:text-2xl sm:text-4xl">
        {children}
      </dd>
    </div>
  );
}

// Tight on phones (the four columns fit 390 px with room for the labels),
// roomier from the sm breakpoint.
const CELL = "px-1.5 py-3 text-right tabular-nums sm:px-2";
const FIRST_CELL = "py-3 pr-1.5 pl-3 text-left sm:pr-2 sm:pl-6";
const LAST_CELL = "py-3 pr-3 pl-1.5 text-right tabular-nums sm:pr-6 sm:pl-2";
const TABLE_CAPTION_ID = "report-table-caption";

function Numbers({ table }: { table: ReportTable }) {
  const { rows, total } = table;
  return (
    <>
      <dl className="border-border bg-card divide-border mt-8 grid grid-cols-3 divide-x rounded-xl border">
        <Headline label={REPORT_COPY.summary.visits}>
          {formatCount(total.visits)}
        </Headline>
        <Headline label={REPORT_COPY.summary.registered}>
          {formatCount(total.registrations)}
        </Headline>
        <Headline label={REPORT_COPY.summary.conversion}>
          <Conversion value={total.conversion} visits={total.visits} />
        </Headline>
      </dl>

      <div className="border-border bg-card mt-6 overflow-hidden rounded-xl border">
        {/* A safety net: the four columns fit a 390 px phone, but a
            narrower screen or larger text scrolls the table inside its
            card. The region is named and focusable, so the keyboard can
            scroll it too. */}
        <div
          role="region"
          aria-labelledby={TABLE_CAPTION_ID}
          tabIndex={0}
          className="focus-visible:outline-ring overflow-x-auto rounded-xl focus-visible:outline-2 focus-visible:-outline-offset-2"
        >
          <table className="w-full border-collapse text-sm sm:text-base">
            <caption
              id={TABLE_CAPTION_ID}
              className="px-3 pt-5 pb-2 text-left font-[family-name:var(--font-display)] text-lg font-extrabold sm:px-6 sm:pt-6 sm:text-xl"
            >
              {REPORT_COPY.table.caption}
            </caption>
            <thead>
              <tr className="border-border text-muted-foreground border-b font-[family-name:var(--font-display)] text-xs sm:text-sm">
                <th scope="col" className={cn(FIRST_CELL, "font-bold")}>
                  {REPORT_COPY.table.platform}
                </th>
                <th scope="col" className={cn(CELL, "font-bold")}>
                  {REPORT_COPY.table.visits}
                </th>
                <th scope="col" className={cn(CELL, "font-bold")}>
                  {REPORT_COPY.table.registered}
                </th>
                <th scope="col" className={cn(LAST_CELL, "font-bold")}>
                  {REPORT_COPY.table.conversion}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.key} className="border-border border-b">
                  <th
                    scope="row"
                    className={cn(FIRST_CELL, "leading-snug font-semibold")}
                  >
                    {row.label}
                  </th>
                  <td className={CELL}>{formatCount(row.visits)}</td>
                  <td className={CELL}>{formatCount(row.registrations)}</td>
                  <td className={LAST_CELL}>
                    <Conversion value={row.conversion} visits={row.visits} />
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="bg-muted font-[family-name:var(--font-display)] font-extrabold">
                <th scope="row" className={FIRST_CELL}>
                  {REPORT_COPY.table.total}
                </th>
                <td className={CELL}>{formatCount(total.visits)}</td>
                <td className={CELL}>{formatCount(total.registrations)}</td>
                <td className={LAST_CELL}>
                  <Conversion value={total.conversion} visits={total.visits} />
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      <p className="text-muted-foreground mt-4 text-sm leading-relaxed">
        {REPORT_COPY.table.explainer}
      </p>
      <p className="text-muted-foreground mt-2 text-sm leading-relaxed">
        {REPORT_COPY.table.limits}
      </p>
    </>
  );
}

function LoadFailed() {
  return (
    <div className="border-destructive bg-card mt-8 rounded-xl border-2 p-6 sm:p-8">
      <h2 className="text-2xl leading-tight font-extrabold sm:text-3xl">
        {REPORT_COPY.loadFailed.heading}
      </h2>
      <p className="text-muted-foreground mt-3 leading-relaxed">
        {REPORT_COPY.loadFailed.body}
      </p>
    </div>
  );
}

function TrackedLinks() {
  const links = trackedLinkViews(SITE_URL);
  return (
    <section
      aria-labelledby="tracked-links-heading"
      className="border-border bg-card mt-10 rounded-xl border p-5 sm:p-8"
    >
      <h2
        id="tracked-links-heading"
        className="text-2xl leading-tight font-extrabold"
      >
        {REPORT_COPY.links.heading}
      </h2>
      <p className="text-muted-foreground mt-2 text-sm leading-relaxed">
        {REPORT_COPY.links.helper}
      </p>
      <ul className="divide-border mt-5 divide-y">
        {links.map((link) => {
          const labelId = `tracked-${link.key}-label`;
          const urlId = `tracked-${link.key}-url`;
          return (
            <li
              key={link.key}
              className="py-4 first:pt-0 last:pb-0 sm:flex sm:items-start sm:justify-between sm:gap-6"
            >
              <div className="min-w-0">
                <p
                  id={labelId}
                  className="font-[family-name:var(--font-display)] font-bold"
                >
                  {link.label}
                </p>
                <p
                  id={urlId}
                  className="text-muted-foreground mt-1 text-sm leading-relaxed break-all"
                >
                  {link.url}
                </p>
              </div>
              <div className="mt-3 shrink-0 sm:mt-0">
                <CopyLinkButton
                  url={link.url}
                  urlId={urlId}
                  labelId={labelId}
                  copyLabel={REPORT_COPY.links.copy}
                  copiedLabel={REPORT_COPY.links.copied}
                  failedLabel={REPORT_COPY.links.copyFailed}
                />
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
