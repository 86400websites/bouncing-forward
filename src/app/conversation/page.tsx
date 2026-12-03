import { CalendarDaysIcon, CheckIcon, ClockIcon, MicIcon } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FadeIn, SlideUp } from "@/components/motion/primitives";
import { SecondaryCta } from "@/components/site/begin-your-crossing";
import { SITE_URL } from "@/lib/site";
import { readCampaignConfig } from "@/lib/webinar-campaign/config";
import { COPY } from "@/lib/webinar-campaign/copy";
import { readCollectionState } from "@/lib/webinar-campaign/report-settings";
import {
  buildLandingView,
  landingMetadata,
  SEAT_FORM_ID,
  type HeroView,
  type LandingView,
  type ListView,
} from "@/lib/webinar-campaign/view";
import { ArrivalCounter } from "./arrival-counter";
import { AnchorCta, JUMP_CTA_CLASS } from "./form-parts";
import { SeatForm } from "./seat-form";
import { Unavailable } from "./unavailable";

/**
 * /conversation — the webinar's one-page landing page (A1). Hidden from
 * search, outside the sitemap and the navigation; the site's own header and
 * footer stay (no page-specific shell).
 *
 * The state comes from the settings and the clock on every request (A3):
 * no start setting → 404; a wrong setting or an unapproved event → the
 * neutral "not available" page; before the last session's exact start →
 * the promise, what people get, what it covers and one registration form;
 * from that instant → "registration has closed", the joining link while the
 * last session runs, then the replay line. Every word specific to the
 * webinar comes from event.ts (through view.ts); only client-safe values
 * reach the form.
 */

export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  return landingMetadata(readCampaignConfig(process.env));
}

export default function ConversationPage() {
  const view = buildLandingView(readCampaignConfig(process.env), {
    now: new Date(),
    siteUrl: SITE_URL,
  });
  if (view.kind === "dormant") notFound();
  if (view.kind === "unavailable") return <Unavailable />;
  if (view.kind === "closed") return <ClosedPage view={view} />;

  return (
    <>
      {/* W2: counts this visit for the private report; renders nothing. Only
          a yes/no about collection reaches the browser, never a setting. */}
      <ArrivalCounter
        campaignId={view.seat.campaignId}
        collect={readCollectionState(process.env).kind === "on"}
      />
      {/* The promise and the form: side by side on wide screens; on a phone
          the headline, then the form, then what people get. */}
      <section className="bg-muted">
        <div className="mx-auto grid max-w-7xl gap-10 px-5 py-12 sm:px-6 sm:py-16 lg:grid-cols-12 lg:gap-x-14 lg:gap-y-12 lg:px-8 lg:py-20">
          <SlideUp className="lg:col-span-7 lg:col-start-1 lg:row-start-1">
            <Hero hero={view.hero} />
            <div className="mt-8 lg:hidden">
              <AnchorCta
                href={`#${SEAT_FORM_ID}`}
                label={view.seat.submit}
                className={JUMP_CTA_CLASS}
              />
            </div>
          </SlideUp>
          <FadeIn className="lg:col-span-5 lg:col-start-8 lg:row-span-2 lg:row-start-1">
            <div className="lg:sticky lg:top-24">
              <SeatForm view={view.seat} />
            </div>
          </FadeIn>
          {/* Static, not faded in: below the fold on phones, and too
              important to depend on a scroll-triggered animation. */}
          <div className="lg:col-span-7 lg:col-start-1 lg:row-start-2">
            <GetList list={view.get} />
          </div>
        </div>
      </section>

      <section className="bg-background">
        <div className="mx-auto max-w-7xl px-5 py-14 sm:px-6 sm:py-16 lg:px-8 lg:py-20">
          <CoverList list={view.cover} />
        </div>
      </section>

      <section className="bg-primary text-primary-foreground">
        <div className="mx-auto max-w-3xl px-5 py-14 text-center sm:px-6 sm:py-16">
          <h2 className="text-3xl leading-tight font-extrabold text-balance sm:text-4xl">
            {view.closing.heading}
          </h2>
          <p className="mt-4 text-lg leading-relaxed opacity-90">
            {view.closing.body}
          </p>
          <div className="mt-8">
            <a
              href={`#${SEAT_FORM_ID}`}
              className="bg-card text-primary hover:bg-muted focus-visible:outline-card inline-flex min-h-12 scroll-mt-24 items-center justify-center rounded-full px-8 py-3 font-[family-name:var(--font-display)] text-base font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              {view.seat.submit}
            </a>
          </div>
        </div>
      </section>
    </>
  );
}

function Hero({ hero }: { hero: HeroView }) {
  return (
    <>
      {/* On white, the accent text meets AA (it does not on the muted wash). */}
      <p className="bg-card text-brand-accent-text ring-border inline-flex rounded-full px-3 py-1 text-xs font-bold tracking-[0.08em] uppercase ring-1">
        {hero.eyebrow}
      </p>
      <h1 className="mt-5 text-4xl leading-[1.08] font-extrabold tracking-tight text-balance sm:text-5xl lg:text-6xl">
        {hero.headline}
      </h1>
      <p className="text-muted-foreground mt-5 max-w-2xl text-lg leading-relaxed sm:text-xl">
        {hero.subheadline}
      </p>
      <ul className="mt-7 space-y-3 text-base leading-snug sm:text-lg">
        {hero.sessionLines.map((line, index) => (
          <li key={`${index}-${line}`} className="flex items-start gap-3">
            <CalendarDaysIcon
              aria-hidden="true"
              className="text-brand-accent mt-0.5 size-5 shrink-0"
            />
            <span className="font-semibold">{line}</span>
          </li>
        ))}
        <li className="flex items-start gap-3">
          <ClockIcon
            aria-hidden="true"
            className="text-brand-accent mt-0.5 size-5 shrink-0"
          />
          <span>{hero.facts}</span>
        </li>
        <li className="flex items-start gap-3">
          <MicIcon
            aria-hidden="true"
            className="text-brand-accent mt-0.5 size-5 shrink-0"
          />
          <span>{hero.hostLine}</span>
        </li>
      </ul>
    </>
  );
}

function GetList({ list }: { list: ListView }) {
  return (
    <div className="border-border bg-card rounded-xl border p-6 sm:p-8">
      <h2 className="text-2xl leading-tight font-extrabold">{list.heading}</h2>
      <ul className="mt-5 space-y-4">
        {list.items.map((item) => (
          <li key={item} className="flex items-start gap-3 leading-relaxed">
            <span
              aria-hidden="true"
              className="bg-brand-accent/15 text-brand-accent-text mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full"
            >
              <CheckIcon className="size-4" strokeWidth={3} />
            </span>
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function CoverList({ list }: { list: ListView }) {
  return (
    <>
      <h2 className="text-3xl leading-tight font-extrabold sm:text-4xl">
        {list.heading}
      </h2>
      <ol className="mt-8 grid gap-4 sm:grid-cols-2">
        {list.items.map((item, index) => (
          <li
            key={item}
            className="border-border bg-card flex items-start gap-4 rounded-xl border p-5 sm:p-6"
          >
            <span
              aria-hidden="true"
              className="text-brand-accent-text font-[family-name:var(--font-display)] text-2xl leading-none font-extrabold"
            >
              {String(index + 1).padStart(2, "0")}
            </span>
            <span className="leading-relaxed">{item}</span>
          </li>
        ))}
      </ol>
    </>
  );
}

type ClosedView = Extract<LandingView, { kind: "closed" }>;

/** From the last session's start: no form; see RegistrationClosed. */
function ClosedPage({ view }: { view: ClosedView }) {
  return (
    <section className="bg-muted">
      <div className="mx-auto grid max-w-7xl items-start gap-10 px-5 py-14 sm:px-6 sm:py-16 lg:grid-cols-2 lg:px-8 lg:py-20">
        <SlideUp>
          <Hero hero={view.hero} />
        </SlideUp>
        <FadeIn>
          <RegistrationClosed view={view} />
        </FadeIn>
      </div>
    </section>
  );
}

/**
 * While the last session runs, the joining link for late arrivals (in
 * Zoom-registration mode, a reminder to use the personal link Zoom
 * emailed); once it has ended, only the replay line.
 */
function RegistrationClosed({ view }: { view: ClosedView }) {
  const { joinPath, replayPath, meetingMode } = view;
  return (
    <div className="border-border bg-card rounded-xl border p-6 sm:p-8">
      {joinPath ? (
        <p className="text-brand-accent-text text-xs font-bold tracking-[0.08em] uppercase">
          {COPY.closed.eyebrow}
        </p>
      ) : null}
      <h2 className="mt-3 text-2xl leading-tight font-extrabold first:mt-0 sm:text-3xl">
        {COPY.closed.heading}
      </h2>
      {joinPath ? (
        <>
          <p className="text-muted-foreground mt-3 leading-relaxed">
            {meetingMode === "registration"
              ? COPY.closed.registrationBody
              : COPY.closed.body}
          </p>
          <div className="mt-6">
            <AnchorCta
              href={joinPath}
              label={
                meetingMode === "registration"
                  ? COPY.seat.registrationLabel
                  : COPY.closed.joinCta
              }
            />
          </div>
        </>
      ) : null}
      <div className="border-border mt-6 border-t pt-6">
        {replayPath ? (
          <SecondaryCta href={replayPath} label={COPY.closed.replayCta} />
        ) : (
          <p className="text-muted-foreground leading-relaxed">
            {COPY.closed.replayPending}
          </p>
        )}
      </div>
    </div>
  );
}
