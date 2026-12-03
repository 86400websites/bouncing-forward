/**
 * W2 webinar report — every string the private report shows: the /report
 * and /report/start-again pages, the copy buttons and the plain-text
 * answers of its form handlers. Mirrored one-for-one from
 * docs/content/page-copy/webinar-report.md; the unit tests fail if the two
 * ever differ.
 *
 * STATUS: APPROVED by the owner, 1 December 2026. Changed 1 Dec 2026 for
 * accuracy after review (the copy file lists which). Change wording in the
 * copy file first (with the owner's approval), then here.
 *
 * Two levels only (`group.key` → one string), so the mirror test can match
 * every string to its heading in the copy file. Placeholders in braces
 * ({host}, {title}, {visits}, …) are filled with fill() from copy.ts.
 *
 * Browser-safe and pure: no imports, no Node APIs.
 */

export const REPORT_COPY = {
  meta: {
    title: "Webinar report",
    startAgainTitle: "Start again for a new webinar",
  },
  page: {
    eyebrow: "Webinar report",
    sessionLine: "{date} · {time} {zone}",
  },
  counting: {
    on: "Counting is switched on: new visits and registrations are recorded while registration is open.",
    off: "Counting is off: nothing new is being recorded. Set BF_REPORT_COLLECT to on in Vercel, then redeploy, to start.",
  },
  off: {
    heading: "The report is switched off.",
  },
  signIn: {
    heading: "Sign in to see the report",
    password: "Report password",
    submit: "Sign in",
  },
  notices: {
    wrong: "That password didn’t work. Try again.",
    limited: "Too many attempts. Wait 15 minutes, then try again.",
    unavailable:
      "We couldn’t check the password just now. Try again in a few minutes.",
    signedOut: "You’ve signed out.",
    expired: "Your session ended. Sign in again.",
    resetDone:
      "The numbers were cleared. New visits and registrations will appear here.",
  },
  summary: {
    visits: "Visits",
    registered: "Registered",
    conversion: "Conversion",
  },
  table: {
    caption: "By platform",
    platform: "Platform",
    visits: "Visits",
    registered: "Registered",
    conversion: "Conversion",
    total: "Total",
    noVisits: "No visits yet",
    explainer:
      "A visit is one browser tab opening the webinar page. Registered counts each person once, credited to the first link they registered from.",
    limits:
      "Some browsers block counting, so a row can show more registrations than visits.",
  },
  rows: {
    linkedin: "LinkedIn",
    instagram: "Instagram",
    facebook: "Facebook",
    whatsapp: "WhatsApp",
    newsletter: "Email newsletter",
    meta_ads: "Instagram & Facebook ads",
    linkedin_ads: "LinkedIn ads",
    other: "Other / unknown",
  },
  links: {
    heading: "Your tracked links",
    helper:
      "Share one link per platform so each visit is credited to the right row.",
    copy: "Copy link",
    copied: "Copied",
    copyFailed: "Couldn’t copy. Select the link and copy it yourself.",
  },
  actions: {
    dataFrom: "Data from {host}",
    startAgain: "Start again for a new webinar",
    signOut: "Sign out",
  },
  loadFailed: {
    heading: "We couldn’t load the numbers just now.",
    body: "Refresh the page in a minute.",
  },
  startAgain: {
    heading: "Start again for a new webinar",
    body: "The {visits} and {registrations} recorded for “{title}” will be permanently deleted.",
    untouched:
      "Mailchimp, the webinar emails and everyone’s saved seats are not touched.",
    tip: "Want to keep these numbers? Take a screenshot of the report first.",
    confirm: "Yes, delete these numbers",
    password: "Retype the report password",
    submit: "Delete and start again",
    keep: "Keep the numbers",
    back: "Back to the report",
  },
  counts: {
    visitOne: "1 visit",
    visitMany: "{count} visits",
    registrationOne: "1 registration",
    registrationMany: "{count} registrations",
  },
  startAgainNotices: {
    stale:
      "The numbers changed after this page opened. Go back to the report, check them, then try again.",
    wrong: "That password didn’t work.",
    confirm: "Tick the box to confirm.",
    failed:
      "We couldn’t confirm the reset: the database didn’t answer. Reload the report to see the current numbers.",
  },
  responses: {
    forbidden: "This request isn’t allowed.",
    unsupportedMediaType: "Please send the form from the report page.",
    invalidRequest: "That form couldn’t be read. Go back and try again.",
    methodNotAllowed: "Method not allowed.",
  },
} as const;
