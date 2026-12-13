import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FadeIn, SlideUp } from "@/components/motion/primitives";
import { ExternalCta, PrimaryCta } from "@/components/site/begin-your-crossing";
import { COPY } from "@/lib/webinar-campaign/copy";
import {
  withCampaignContext,
  type CampaignContext,
  type CampaignContextDeps,
} from "@/lib/webinar-campaign/event-source";
import {
  buildReplayView,
  replayMetadata,
  type OfferView,
} from "@/lib/webinar-campaign/view";
import { Unavailable } from "../unavailable";

/**
 * /conversation/replay — the W1 replay page (A1). Hidden from search,
 * outside the sitemap and the navigation.
 *
 * Worked out on every request (A3), from the request's campaign
 * (event-source.ts: event.ts and the settings, or in manager mode the
 * Webinar Manager's published webinar): no start setting → 404; a wrong
 * setting → the neutral "not available" page; otherwise "on its way" until
 * a replay address is configured, then a button that opens the recording
 * in a new tab. The offer block appears only while the replay is ready and
 * the offer is open (the code, when set, and the deadline in SAST); from the
 * exact deadline it says the offer has ended, with no code; with no offer
 * configured there is no block.
 */

export const dynamic = "force-dynamic";

function contextDeps(): CampaignContextDeps {
  return { env: process.env, fetch, now: () => new Date() };
}

export function generateMetadata(): Metadata | Promise<Metadata> {
  return withCampaignContext(contextDeps(), (context) =>
    replayMetadata(context.config),
  );
}

export default function ReplayPage() {
  return withCampaignContext(contextDeps(), renderReplay);
}

function renderReplay(context: CampaignContext) {
  const view = buildReplayView(context.config, {
    now: new Date(),
    event: context.event,
  });
  if (view.kind === "dormant") notFound();
  if (view.kind === "unavailable") return <Unavailable />;

  const ready = view.replayUrl !== null;
  return (
    <section className="bg-muted">
      <div className="mx-auto max-w-3xl px-5 py-14 sm:px-6 sm:py-16 lg:px-8 lg:py-20">
        <SlideUp>
          {view.eyebrow ? (
            <p className="bg-card text-brand-accent-text ring-border inline-flex rounded-full px-3 py-1 text-xs font-bold tracking-[0.08em] uppercase ring-1">
              {view.eyebrow}
            </p>
          ) : null}
          <h1 className="mt-4 text-4xl leading-tight font-extrabold first:mt-0 sm:text-5xl">
            {ready ? COPY.replay.readyHeading : COPY.replay.pendingHeading}
          </h1>
          <p className="mt-5 text-lg leading-relaxed font-semibold">
            {view.headline}
          </p>
          <p className="text-muted-foreground mt-3 text-lg leading-relaxed">
            {ready ? COPY.replay.readyBody : COPY.replay.pendingBody}
          </p>
          {view.replayUrl ? (
            <div className="mt-8">
              <ExternalCta href={view.replayUrl} label={COPY.replay.readyCta} />
            </div>
          ) : null}
        </SlideUp>
        {view.offer ? (
          <FadeIn className="mt-10">
            <Offer offer={view.offer} />
          </FadeIn>
        ) : null}
      </div>
    </section>
  );
}

function Offer({ offer }: { offer: OfferView }) {
  if (offer.state === "ended") {
    return (
      <div className="border-border bg-card rounded-xl border p-6 sm:p-8">
        <h2 className="text-2xl leading-tight font-extrabold sm:text-3xl">
          {COPY.replay.offerEndedHeading}
        </h2>
        <p className="text-muted-foreground mt-3 leading-relaxed">
          {COPY.replay.offerEndedBody}
        </p>
      </div>
    );
  }
  return (
    <div className="border-brand-accent bg-card rounded-xl border-2 p-6 sm:p-8">
      <p className="text-brand-accent-text text-xs font-bold tracking-[0.08em] uppercase">
        {COPY.replay.offerEyebrow}
      </p>
      <h2 className="mt-3 text-2xl leading-tight font-extrabold sm:text-3xl">
        {offer.heading}
      </h2>
      <p className="text-muted-foreground mt-3 leading-relaxed">{offer.body}</p>
      {offer.code ? (
        <div className="mt-5">
          <p className="flex flex-wrap items-center gap-x-3 gap-y-2 font-semibold">
            <span>{COPY.replay.offerCodeLabel}</span>
            <span className="bg-muted rounded-md px-3 py-1 font-[family-name:var(--font-display)] text-lg font-bold tracking-[0.08em] break-all select-all">
              {offer.code}
            </span>
          </p>
          <p className="text-muted-foreground mt-2 text-sm">
            {COPY.replay.offerCodeHint}
          </p>
        </div>
      ) : null}
      <p className="mt-5 leading-relaxed font-semibold">{offer.deadline}</p>
      <div className="mt-6">
        <PrimaryCta href={offer.href} label={offer.cta} />
      </div>
    </div>
  );
}
