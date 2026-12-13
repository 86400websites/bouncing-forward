import { CalendarDaysIcon, CheckIcon, ClockIcon, MicIcon } from "lucide-react";
import { FadeIn, SlideUp } from "@/components/motion/primitives";
import { cn } from "@/lib/utils";
import {
  SEAT_FORM_ID,
  type HeroView,
  type LandingView,
  type ListView,
} from "@/lib/webinar-campaign/view";
import { AnchorCta, JUMP_CTA_CLASS } from "./form-parts";
import { SeatForm } from "./seat-form";

/**
 * The open landing page's body: the promise and the seat form, then what
 * people get, what it covers and the closing call, each only when this
 * webinar has words for it (view.ts: null). /conversation renders it while
 * registration is open (with
 * W2's arrival counter beside it, which stays in page.tsx and renders
 * nothing); the Webinar Manager's preview (/report/webinar/preview) renders
 * it from a saved draft with `previewNote`: the seat form's submit is
 * disabled and shows that note, and nothing is counted (no arrival counter
 * there). The note is a prop, so the public page never ships the manager's
 * words in its script.
 *
 * Server component: every word comes from the view (view.ts); only the seat
 * form runs in the browser, with the view's client-safe values.
 */

export type OpenLandingView = Extract<LandingView, { kind: "open" }>;

export function LandingBody({
  view,
  previewNote,
}: {
  view: OpenLandingView;
  /** The manager's preview: the note under the seat form's disabled button. */
  previewNote?: string;
}) {
  return (
    <>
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
          <FadeIn
            className={cn(
              "lg:col-span-5 lg:col-start-8 lg:row-start-1",
              view.get && "lg:row-span-2",
            )}
          >
            <div className="lg:sticky lg:top-24">
              <SeatForm view={view.seat} previewNote={previewNote} />
            </div>
          </FadeIn>
          {/* Static, not faded in: below the fold on phones, and too
              important to depend on a scroll-triggered animation. */}
          {view.get ? (
            <div className="lg:col-span-7 lg:col-start-1 lg:row-start-2">
              <GetList list={view.get} />
            </div>
          ) : null}
        </div>
      </section>

      {view.cover ? (
        <section className="bg-background">
          <div className="mx-auto max-w-7xl px-5 py-14 sm:px-6 sm:py-16 lg:px-8 lg:py-20">
            <CoverList list={view.cover} />
          </div>
        </section>
      ) : null}

      {view.closing ? (
        <section className="bg-primary text-primary-foreground">
          <div className="mx-auto max-w-3xl px-5 py-14 text-center sm:px-6 sm:py-16">
            {view.closing.heading ? (
              <h2 className="text-3xl leading-tight font-extrabold text-balance sm:text-4xl">
                {view.closing.heading}
              </h2>
            ) : null}
            {view.closing.body ? (
              <p className="mt-4 text-lg leading-relaxed opacity-90 first:mt-0">
                {view.closing.body}
              </p>
            ) : null}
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
      ) : null}
    </>
  );
}

/**
 * The headline block; the closed page (page.tsx) shows it too. The eyebrow,
 * the subheadline and the host line show only when this webinar has them.
 */
export function Hero({ hero }: { hero: HeroView }) {
  return (
    <>
      {/* On white, the accent text meets AA (it does not on the muted wash). */}
      {hero.eyebrow ? (
        <p className="bg-card text-brand-accent-text ring-border inline-flex rounded-full px-3 py-1 text-xs font-bold tracking-[0.08em] uppercase ring-1">
          {hero.eyebrow}
        </p>
      ) : null}
      <h1 className="mt-5 text-4xl leading-[1.08] font-extrabold tracking-tight text-balance first:mt-0 sm:text-5xl lg:text-6xl">
        {hero.headline}
      </h1>
      {hero.subheadline ? (
        <p className="text-muted-foreground mt-5 max-w-2xl text-lg leading-relaxed sm:text-xl">
          {hero.subheadline}
        </p>
      ) : null}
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
        {hero.hostLine ? (
          <li className="flex items-start gap-3">
            <MicIcon
              aria-hidden="true"
              className="text-brand-accent mt-0.5 size-5 shrink-0"
            />
            <span>{hero.hostLine}</span>
          </li>
        ) : null}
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
