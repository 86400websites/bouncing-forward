import { PrimaryCta } from "@/components/site/begin-your-crossing";
import { COPY } from "@/lib/webinar-campaign/copy";

/**
 * The neutral "not available" state of every /conversation page (A3): the
 * campaign has a start setting but something is wrong, or the event facts
 * are not approved yet. It names no event, date, setting or reason.
 */
export function Unavailable() {
  return (
    <section className="bg-muted">
      <div className="mx-auto max-w-3xl px-5 py-16 sm:px-6 sm:py-20 lg:px-8 lg:py-24">
        <div className="border-border bg-card rounded-xl border p-6 sm:p-8">
          <h1 className="text-3xl leading-tight font-extrabold sm:text-4xl">
            {COPY.unavailable.heading}
          </h1>
          <p className="text-muted-foreground mt-3 leading-relaxed">
            {COPY.unavailable.body}
          </p>
          <div className="mt-6">
            <PrimaryCta href="/" label={COPY.unavailable.cta} />
          </div>
        </div>
      </div>
    </section>
  );
}
