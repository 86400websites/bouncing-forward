/**
 * The campaign's user-visible strings that stay the same from one webinar to
 * the next, mirrored one-for-one from docs/content/page-copy/webinar-campaign.md
 * ("Strings for every webinar"). The words that change per webinar — the
 * headline, host, what people get, the offer — live in event.ts and the
 * copy file's "This webinar" section.
 *
 * STATUS: APPROVED by the owner on 1 December 2026 ("approve all"), with
 * the privacy wording fixes (seat.purpose, seat.confirmedSent) and the
 * recording notice (seat.recording) approved on 2 December 2026. Change
 * wording in the copy file first (with the owner's approval), then here.
 *
 * Placeholders in braces ({name}, {email}, {date}, …) are filled with fill().
 * Browser-safe: the client form imports this module.
 */

export const COPY = {
  meta: {
    landingTitle: "{headline} | Bouncing Forward",
    replayTitle: "Replay · {headline} | Bouncing Forward",
    unavailableTitle: "Bouncing Forward",
  },
  landing: {
    sessionLine: "{date} · {time} {zone}",
    facts: "{minutes} minutes · Live on Zoom · Free",
    jumpToForm: "Save my free seat",
  },
  seat: {
    firstName: "First name",
    lastName: "Last name (optional)",
    email: "Email address",
    country: "Country (optional)",
    countryNone: "Choose your country",
    session: "Choose your session",
    sessionOption: "{date} · {time} {zone}",
    hintFirstName: "Enter your first name.",
    hintLastName: "Check your last name, or leave it blank.",
    hintEmail: "Enter an email address like name@example.com.",
    hintSession: "Choose a session.",
    purpose:
      "We’ll use your details to send your joining link, reminders, the replay and up to three emails about an offer for attendees. Every email lets you unsubscribe.",
    recording:
      "The session is recorded for the replay. Questions are typed in the chat and {host} reads them out, so only {host} appears in the replay.",
    sending: "One moment…",
    confirmedEyebrow: "Your seat is saved.",
    confirmedHeading: "Thank you, {name}. See you on {date}.",
    confirmedSent:
      "Your joining details are on their way to {email}. If you’d already saved this seat, you won’t get a second email — your joining link and calendar file are below.",
    confirmedNotEmailable:
      "We can’t send email to {email} right now, so keep this page: your joining link and calendar file are below.",
    joinLabel: "Your joining link →",
    joinHint:
      "This link works from a few minutes before we start, and if you arrive late.",
    registrationStep:
      "One more step: the link below takes you to Zoom’s registration page. Register there now and Zoom will email you your own personal joining link.",
    registrationLabel: "Register on Zoom →",
    icsLabel: "Add to calendar (.ics)",
    googleLabel: "Add to Google Calendar",
    secondary: "Explore Bouncing Forward",
    newTab: "(opens in a new tab)",
  },
  errors: {
    closed:
      "Registration has closed — the conversation has started. Reload the page to see how to join.",
    sessionClosed:
      "That session has started. Reload the page to choose another session, or use the joining link in your email.",
    changed:
      "This page is out of date — the date or time has changed. Reload the page, then save your seat again.",
    rateLimited:
      "Too many attempts from here. Please wait a few minutes, then try again.",
    providerLimited:
      "Sign-ups are temporarily unavailable for this email address. Please try again later.",
    notConfigured:
      "Registration isn’t available right now — please try again soon, or write to info@bouncing-forward.com.",
    upstream:
      "Sorry, something went wrong on our side. Please try again in a moment.",
    network:
      "We couldn’t reach Bouncing Forward. Check your connection and try again.",
    invalidRequest: "Please check the form and try again.",
    invalidEmail: "That email address doesn’t look right — please check it.",
  },
  closed: {
    eyebrow: "We’re live",
    heading: "Registration has closed.",
    body: "Already saved a seat? Join us now — late arrivals are welcome.",
    registrationBody:
      "Registered on Zoom? Use the personal joining link Zoom emailed you.",
    joinCta: "Join the conversation →",
    replayPending: "The replay will be here once it’s ready.",
    replayCta: "Watch the replay →",
  },
  unavailable: {
    heading: "This page isn’t available right now.",
    body: "Please check back soon.",
    cta: "Explore Bouncing Forward",
  },
  replay: {
    pendingHeading: "The replay is on its way.",
    pendingBody: "We’ll email everyone who saved a seat as soon as it’s ready.",
    readyHeading: "Watch the replay",
    readyBody:
      "Missed something, or want to hear it again? Here’s the full conversation.",
    readyCta: "Watch the replay →",
    offerEyebrow: "For attendees",
    offerCodeLabel: "Your code:",
    offerCodeHint: "Enter it on the payment page.",
    offerDeadline: "You’ll find this offer here until {date} at {time} {zone}.",
    offerEndedHeading: "This offer has ended.",
    offerEndedBody: "Thank you for joining us.",
  },
  calendar: {
    summary: "{headline} — Bouncing Forward",
    description:
      "Join here when it’s time: {joinUrl}\nThis link opens a few minutes before we start.",
    descriptionRegistration:
      "Register on Zoom first: {joinUrl}\nZoom then emails you your own personal joining link — use that one to join.",
    filePrefix: "bouncing-forward",
  },
  api: {
    accepted: "You’re in.",
    not_found: "Not found.",
    not_configured: "Registration isn’t available right now.",
    forbidden: "This request isn’t allowed.",
    unsupported_media_type: "Please send the form as JSON.",
    invalid_request: "Please check the form and try again.",
    invalid_email: "That email address doesn’t look right — please check it.",
    invalid_name: "Please check the name fields.",
    invalid_country: "Please choose a country from the list.",
    invalid_session: "Please choose a session.",
    rate_limited:
      "Too many attempts. Please wait a few minutes, then try again.",
    provider_limited:
      "Sign-ups are temporarily unavailable for this email address. Please try again later.",
    unavailable:
      "Registration is busy right now. Please try again in a moment.",
    closed: "Registration has closed.",
    changed: "This page is out of date. Please reload it.",
    upstream:
      "Sorry, something went wrong on our side. Please try again in a moment.",
    method_not_allowed: "Method not allowed.",
  },
} as const;

/** Fill `{key}` placeholders; unknown keys are left as written. */
export function fill(
  template: string,
  values: Readonly<Record<string, string>>,
): string {
  return template.replace(/\{([a-zA-Z]+)\}/g, (whole, key: string) =>
    Object.prototype.hasOwnProperty.call(values, key) ? values[key] : whole,
  );
}
