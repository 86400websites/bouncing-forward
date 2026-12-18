import Image from "next/image";
import Link from "next/link";
import { ArrowRight, CalendarDays, Clock } from "lucide-react";
import { FadeIn, SlideUp } from "@/components/motion/primitives";
import { HideAfter } from "@/components/site/hide-after";
import {
  HOME_WEBINAR_BANNER_ENDS_AT,
  HOME_WEBINAR_BANNER_HREF,
  isHomeWebinarBannerLive,
} from "@/lib/home-webinar-banner";

/*
 * Copy source: docs/content/page-copy/home-webinar-banner.md (the owner's
 * poster, 18 Dec 2026), verbatim.
 */

/**
 * The free live conversation of 20 January 2027, after the home page's
 * three offers. Renders nothing once the conversation has started.
 */
export function HomeWebinarBanner() {
  if (!isHomeWebinarBannerLive(new Date())) return null;

  return (
    <HideAfter until={HOME_WEBINAR_BANNER_ENDS_AT}>
      <section
        aria-labelledby="home-webinar-heading"
        className="border-border relative overflow-hidden border-t bg-white"
      >
        <div className="mx-auto max-w-7xl px-5 sm:px-6 lg:px-8">
          <div className="grid md:grid-cols-[1.15fr_0.85fr] md:gap-8 lg:grid-cols-[1.1fr_0.9fr] lg:gap-10">
            {/* Words */}
            <div className="pt-14 sm:pt-16 md:self-center md:py-16 lg:py-20">
              <SlideUp>
                <p className="text-brand-accent-text text-xs font-bold tracking-[0.08em] uppercase">
                  Free live conversation
                </p>
                <h2
                  id="home-webinar-heading"
                  className="mt-4 font-[family-name:var(--font-display)] leading-[0.95] font-extrabold tracking-tight uppercase"
                >
                  <span className="block text-3xl sm:text-4xl md:text-3xl lg:text-4xl xl:text-5xl">
                    When your life splits
                  </span>{" "}
                  <span className="text-brand-accent-text mt-2 block text-[2.75rem] sm:text-6xl md:text-5xl lg:text-6xl xl:text-[5rem]">
                    <span className="block">into before</span>{" "}
                    <span className="block">and after</span>
                  </span>
                </h2>
              </SlideUp>
              <SlideUp delay={0.08}>
                <p className="mt-8 sm:mt-10">
                  <span className="text-muted-foreground block text-xs font-bold tracking-[0.3em] uppercase">
                    With
                  </span>{" "}
                  <span className="mt-1 block font-[family-name:var(--font-display)] text-xl font-extrabold uppercase sm:text-2xl">
                    Maher Kaddoura
                  </span>{" "}
                  <span className="text-muted-foreground mt-1 block text-xs font-bold tracking-[0.3em] uppercase">
                    Author of Bouncing Forward
                  </span>
                </p>
              </SlideUp>
            </div>

            {/* Photo: the navy column starts at the photo's middle, as on
                the poster, and runs up to the top of the section on
                wider screens. The photo always meets the right edge of the screen, so
                the raised fist is cut by the screen edge, as on the poster. */}
            <div className="-mr-5 flex items-end justify-end pt-10 sm:-mr-6 md:pt-12 lg:-mr-8 lg:pt-14 xl:mr-[calc((80rem_-_100vw)/2_-_2rem)]">
              <FadeIn className="relative w-full max-w-[22rem] sm:max-w-[26rem] md:max-w-none lg:max-w-[30rem] 2xl:max-w-[36rem]">
                <div
                  aria-hidden="true"
                  className="bg-primary absolute top-0 right-0 bottom-0 left-1/2 md:-top-[100vh] md:-right-[100vw]"
                />
                <Image
                  src="/assets/webinar/maher-kaddoura-cutout.png"
                  alt="Maher Kaddoura, smiling, with one fist raised"
                  width={628}
                  height={817}
                  quality={90}
                  sizes="(min-width: 1536px) 36rem, (min-width: 1024px) 30rem, (min-width: 768px) 40vw, (min-width: 640px) 26rem, 22rem"
                  className="relative block h-auto w-full"
                />
              </FadeIn>
            </div>
          </div>
        </div>

        {/* Date, time and the sign-up button */}
        <div className="bg-primary text-primary-foreground relative">
          <div className="mx-auto flex max-w-7xl flex-col gap-6 px-5 py-6 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:px-8 lg:py-7">
            <ul className="grid grid-cols-[auto_1fr] items-center divide-x divide-white/30 sm:flex">
              <li className="flex items-center gap-2 pr-3 sm:gap-3 sm:pr-10">
                <CalendarDays
                  aria-hidden="true"
                  className="text-brand-accent size-6 shrink-0 sm:size-9"
                />
                <time
                  dateTime="2027-01-20"
                  className="font-[family-name:var(--font-display)] text-base font-bold uppercase sm:text-2xl"
                >
                  20 January 2027
                </time>
              </li>
              <li className="flex items-center gap-2 pl-3 sm:gap-3 sm:pl-10">
                <Clock
                  aria-hidden="true"
                  className="text-brand-accent size-6 shrink-0 sm:size-9"
                />
                <time
                  dateTime="2027-01-20T12:00Z"
                  className="font-[family-name:var(--font-display)] text-base font-bold uppercase sm:text-2xl"
                >
                  12:00 GMT
                </time>
              </li>
            </ul>
            <Link
              href={HOME_WEBINAR_BANNER_HREF}
              className="bg-brand-accent text-primary focus-visible:outline-brand-accent inline-flex w-full items-center justify-center gap-4 rounded-full px-10 py-4 font-[family-name:var(--font-display)] text-base font-bold tracking-[0.04em] uppercase shadow-sm transition-[filter] hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 sm:w-auto sm:self-start lg:self-auto"
            >
              Register free
              <ArrowRight aria-hidden="true" className="size-5" />
            </Link>
          </div>
        </div>
      </section>
    </HideAfter>
  );
}
