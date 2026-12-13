# Webinar campaign copy — `/conversation` (W1)

**STATUS: APPROVED — 1 December 2026, for event `webinar-2026-12-04`.** The
owner approved this webinar's landing-page words and facts first
(`EVENT.approved` in `src/lib/webinar-campaign/event.ts` is `true`), then, the
same evening, everything else in this file ("approve all"): the offer words
(the Book Package at its normal price, no code), the replay page's "You’ll
find this offer here until …" line, and the shared strings for every webinar.
Two strings added on 2 December 2026 (W3) are **PROPOSED**, awaiting the
owner's approval: `errors.changed` and `api.changed`, the answer to a form left
open while the webinar's date or time changed. **Changed on 12 December 2026
(W4), on the owner's instruction:** the form asks for a first name and an email
address only, and carries one sentence, `seat.newsletter`, in the owner's own
words. The last name, the country, the line under the form heading, the details
line (`seat.purpose`) and the recording notice (`seat.recording`) are gone.
`landing.getHeading` and `landing.coverHeading` are this webinar's approved
headings, kept for a webinar whose own heading is left empty.

**How this file works.** It has two parts:

1. **This webinar** — the words that change for every webinar (headline, host,
   what people get, what it covers, the offer). They mirror
   `src/lib/webinar-campaign/event.ts` one for one; an optional word left empty
   there is not listed here. The `/webinar` project skill rewrites both together
   for each new webinar.
2. **Strings for every webinar** — form labels, messages, confirmations, the
   closed and replay pages, the calendar entry and the API answers. They mirror
   `src/lib/webinar-campaign/copy.ts` one for one.

A string changes here first, then in the code; the unit tests fail if the two
ever differ. Words in braces are filled in by the site: `{date}` (“Friday 4
December 2026”), `{time}` (“08:00”), `{zone}` (“SAST”), `{minutes}`, `{name}`
and `{email}` (what the visitor typed), `{headline}` and `{joinUrl}` (the BF
joining link, never the Zoom address). The seven emails come from
`docs/content/webinar-emails/`, or from the HTML added in the Webinar Manager,
not from this file.

## This webinar

Event ID `webinar-2026-12-04` · 1 session(s) · 60 minutes · meeting mode `join`.

### page.eyebrow

> Free live webinar · Bouncing Forward

### page.headline

> Everyone thinks you’re fine. Are you?

### page.subheadline

> A free 60-minute live conversation for anyone carrying more than they let on — and a simple way to start putting some of it down.

### page.host

> Heather Meyer

### page.hostLine

> Hosted by Heather Meyer

### page.getHeading

> What you’ll get

### page.get

- One honest hour, live with Heather: no performance, no pressure to share.
- A five-line plan you can start the same evening.
- The replay in your inbox the next morning.
- Your questions answered live.

### page.coverHeading

> What we’ll cover

### page.cover

- Why “I’m fine” becomes the hardest sentence to say.
- The four steps of the Bouncing Forward path: accept, reflect, set goals, take action.
- How to ask for help without feeling like a burden.
- One small step for the week ahead.

### page.formHeading

> Save your free seat

### page.submit

> Save my free seat

### page.closingHeading

> Ready when you are.

### page.closingBody

> One hour. Camera off if you like. Bring a pen.

### offer.heading

> Take the whole journey with you

### offer.body

> The Book Package gives you the complete book, the companion workbook, and everything in All In, all attached to your account for life. One price, $9.99.

### offer.cta

> See the Book Package →

### offer.href

> /premium

## Strings for every webinar

### meta

#### meta.landingTitle

> {headline} | Bouncing Forward

#### meta.replayTitle

> Replay · {headline} | Bouncing Forward

#### meta.unavailableTitle

> Bouncing Forward

### landing

#### landing.sessionLine

> {date} · {time} {zone}

#### landing.facts

> {minutes} minutes · Live on Zoom · Free

#### landing.jumpToForm

> Save my free seat

#### landing.getHeading

> What you’ll get

#### landing.coverHeading

> What we’ll cover

### seat

#### seat.firstName

> First name

#### seat.email

> Email address

#### seat.session

> Choose your session

#### seat.sessionOption

> {date} · {time} {zone}

#### seat.hintFirstName

> Enter your first name.

#### seat.hintEmail

> Enter an email address like name@example.com.

#### seat.hintSession

> Choose a session.

#### seat.newsletter

> You’ll also receive our occasional newsletter. Unsubscribe anytime.

#### seat.sending

> One moment…

#### seat.confirmedEyebrow

> Your seat is saved.

#### seat.confirmedHeading

> Thank you, {name}. See you on {date}.

#### seat.confirmedSent

> Your joining details are on their way to {email}. If you’d already saved this seat, you won’t get a second email — your joining link and calendar file are below.

#### seat.confirmedNotEmailable

> We can’t send email to {email} right now, so keep this page: your joining link and calendar file are below.

#### seat.joinLabel

> Your joining link →

#### seat.joinHint

> This link works from a few minutes before we start, and if you arrive late.

#### seat.registrationStep

> One more step: the link below takes you to Zoom’s registration page. Register there now and Zoom will email you your own personal joining link.

#### seat.registrationLabel

> Register on Zoom →

#### seat.icsLabel

> Add to calendar (.ics)

#### seat.googleLabel

> Add to Google Calendar

#### seat.secondary

> Explore Bouncing Forward

#### seat.newTab

> (opens in a new tab)

### errors

#### errors.closed

> Registration has closed — the conversation has started. Reload the page to see how to join.

#### errors.sessionClosed

> That session has started. Reload the page to choose another session, or use the joining link in your email.

#### errors.changed

> This page is out of date — the date or time has changed. Reload the page, then save your seat again.

#### errors.rateLimited

> Too many attempts from here. Please wait a few minutes, then try again.

#### errors.providerLimited

> Sign-ups are temporarily unavailable for this email address. Please try again later.

#### errors.notConfigured

> Registration isn’t available right now — please try again soon, or write to info@bouncing-forward.com.

#### errors.upstream

> Sorry, something went wrong on our side. Please try again in a moment.

#### errors.network

> We couldn’t reach Bouncing Forward. Check your connection and try again.

#### errors.invalidRequest

> Please check the form and try again.

#### errors.invalidEmail

> That email address doesn’t look right — please check it.

### closed

#### closed.eyebrow

> We’re live

#### closed.heading

> Registration has closed.

#### closed.body

> Already saved a seat? Join us now — late arrivals are welcome.

#### closed.registrationBody

> Registered on Zoom? Use the personal joining link Zoom emailed you.

#### closed.joinCta

> Join the conversation →

#### closed.replayPending

> The replay will be here once it’s ready.

#### closed.replayCta

> Watch the replay →

### unavailable

#### unavailable.heading

> This page isn’t available right now.

#### unavailable.body

> Please check back soon.

#### unavailable.cta

> Explore Bouncing Forward

### replay

#### replay.pendingHeading

> The replay is on its way.

#### replay.pendingBody

> We’ll email everyone who saved a seat as soon as it’s ready.

#### replay.readyHeading

> Watch the replay

#### replay.readyBody

> Missed something, or want to hear it again? Here’s the full conversation.

#### replay.readyCta

> Watch the replay →

#### replay.offerEyebrow

> For attendees

#### replay.offerCodeLabel

> Your code:

#### replay.offerCodeHint

> Enter it on the payment page.

#### replay.offerDeadline

> You’ll find this offer here until {date} at {time} {zone}.

#### replay.offerEndedHeading

> This offer has ended.

#### replay.offerEndedBody

> Thank you for joining us.

### calendar

#### calendar.summary

> {headline} — Bouncing Forward

#### calendar.description

> Join here when it’s time: {joinUrl}
> This link opens a few minutes before we start.

#### calendar.descriptionRegistration

> Register on Zoom first: {joinUrl}
> Zoom then emails you your own personal joining link — use that one to join.

#### calendar.filePrefix

> bouncing-forward

### api

#### api.accepted

> You’re in.

#### api.not_found

> Not found.

#### api.not_configured

> Registration isn’t available right now.

#### api.forbidden

> This request isn’t allowed.

#### api.unsupported_media_type

> Please send the form as JSON.

#### api.invalid_request

> Please check the form and try again.

#### api.invalid_email

> That email address doesn’t look right — please check it.

#### api.invalid_name

> Please check the name fields.

#### api.invalid_country

> Please choose a country from the list.

#### api.invalid_session

> Please choose a session.

#### api.rate_limited

> Too many attempts. Please wait a few minutes, then try again.

#### api.provider_limited

> Sign-ups are temporarily unavailable for this email address. Please try again later.

#### api.unavailable

> Registration is busy right now. Please try again in a moment.

#### api.closed

> Registration has closed.

#### api.changed

> This page is out of date. Please reload it.

#### api.upstream

> Sorry, something went wrong on our side. Please try again in a moment.

#### api.method_not_allowed

> Method not allowed.

## Asset references

- Email header logo: `public/assets/email/bf-logo-email.png` (BF sprout and wordmark).
- Page artwork: none — the one-page design uses type and brand colours only.
