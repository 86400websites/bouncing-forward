import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FadeIn, SlideUp } from "@/components/motion/primitives";
import { SecondaryCta } from "@/components/site/begin-your-crossing";
import { SITE_URL } from "@/lib/site";
import { COPY } from "@/lib/webinar-campaign/copy";
import {
  withCampaignContext,
  type CampaignContext,
  type CampaignContextDeps,
} from "@/lib/webinar-campaign/event-source";
import { readCollectionState } from "@/lib/webinar-campaign/report-settings";
import {
  buildLandingView,
  landingMetadata,
  type LandingView,
} from "@/lib/webinar-campaign/view";
import { ArrivalCounter } from "./arrival-counter";
import { AnchorCta } from "./form-parts";
import { Hero, LandingBody } from "./landing-body";
import { Unavailable } from "./unavailable";

/**
 * /conversation — the webinar's one-page landing page (A1). Hidden from
 * search, outside the sitemap and the navigation; the site's own header and
 * footer stay (no page-specific shell).
 *
 * The state comes from the request's campaign (event-source.ts: event.ts
 * and the settings, or in manager mode the Webinar Manager's published
 * webinar) and the clock, on every request (A3): no start setting → 404; a
 * wrong setting or an unapproved event → the neutral "not available" page;
 * before the last session's exact start → the promise, what people get,
 * what it covers and one registration form (landing-body.tsx); from that
 * instant → "registration has closed", the joining link while the last
 * session runs, then the replay line. Every word specific to the webinar
 * comes from the campaign's event (through view.ts); only client-safe
 * values reach the form.
 */

export const dynamic = "force-dynamic";

function contextDeps(): CampaignContextDeps {
  return { env: process.env, fetch, now: () => new Date() };
}

export function generateMetadata(): Metadata | Promise<Metadata> {
  return withCampaignContext(contextDeps(), (context) =>
    landingMetadata(context.config, context.event),
  );
}

export default function ConversationPage() {
  return withCampaignContext(contextDeps(), renderLanding);
}

function renderLanding(context: CampaignContext) {
  const view = buildLandingView(context.config, {
    now: new Date(),
    siteUrl: SITE_URL,
    event: context.event,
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
      <LandingBody view={view} />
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
