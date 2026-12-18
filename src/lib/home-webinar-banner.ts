/**
 * The home page's banner for the free live conversation of 20 January 2027
 * (the owner's poster, 18 Dec 2026; words in
 * docs/content/page-copy/home-webinar-banner.md).
 *
 * If the webinar's time changes, change HOME_WEBINAR_BANNER_ENDS_AT and the
 * date and time shown in the banner with it: nothing ties them to the
 * webinar record.
 *
 * It shows until the conversation starts — 20 January 2027, 12:00 GMT
 * (14:00 SAST, 15:00 in Amman) — and is gone from then on: the home page
 * stops rendering it (the page is regenerated every few minutes) and an
 * already-open page hides it at that minute (HideAfter).
 *
 * Pure and browser-safe: no imports.
 */

/** The instant the banner stops showing: the conversation's start. */
export const HOME_WEBINAR_BANNER_ENDS_AT = "2027-01-20T12:00:00.000Z";

/**
 * Where "Register free" goes. utm_campaign and utm_content label the click
 * for analytics that read them. There is deliberately NO utm_source or
 * utm_medium: the webinar report has no row for the website, and an
 * explicit source would replace the visitor's real one (the social site
 * they came from, or the tracked link they first opened) with "Other"
 * (src/lib/webinar-campaign/attribution.ts).
 */
export const HOME_WEBINAR_BANNER_HREF =
  "/conversation?utm_campaign=webinar-2027-01-20&utm_content=home-banner";

/** True while the banner should show (before the conversation starts). */
export function isHomeWebinarBannerLive(now: Date): boolean {
  return now.getTime() < Date.parse(HOME_WEBINAR_BANNER_ENDS_AT);
}
