# Webinar emails

**STATUS: APPROVED by the owner, 1 December 2026.** The owner approved every
word in these seven templates ("approve all", after reviewing them rendered).
Nothing here reaches anyone until the event is approved (`EVENT.approved` in
`src/lib/webinar-campaign/event.ts`) and the owner pastes the rendered emails
into Mailchimp.

These are the seven emails every Bouncing Forward webinar sends: one HTML
template per email, written once and reused for each webinar. The words that
change from one webinar to the next — headline, host, date, links, the offer —
are placeholders that the operations tool fills in from `event.ts` and the
`BF_WEBINAR_*` settings. Layout and brand follow BF’s own Mailchimp launch
email. The operator runbook is `docs/WEBINAR-CAMPAIGN.md`.

The templates assume meeting mode `join` (one shared Zoom link): before a
webinar runs in `registration` mode, 01 and 03 need new words (register on
Zoom, then join with the link Zoom emails), approved by the owner.

## Render them

```sh
node scripts/webinar-campaign.mjs emails
```

The `emails` mode contacts nothing. It reads these templates, takes the event
from `event.ts` and the dates, code and deadline from the `BF_WEBINAR_*`
settings in the terminal’s environment (like the tool’s other modes; it needs
at least `BF_WEBINAR_STARTS_AT`), and writes one ready-to-paste file per
planned send into `qa-evidence/webinar-emails/<event id>/` (a gitignored
folder): `NN.html`, or `NN-<session>.html` for an email sent per session, plus
`index.md` with each email’s kind, audience or segment, send time in SAST and
UTC, subject and preview text. While the event is still pending approval it
renders a marked PREVIEW with the proposed words.

It fills every placeholder, keeps or removes the optional blocks, and exits 1
if a template is missing, a placeholder is unknown or left unfilled, or a link
points anywhere other than www.bouncing-forward.com or a Mailchimp merge tag.
It prints only names, paths and counts: the offer code appears in the rendered
files but never on screen.

Paste a **rendered** file into Mailchimp, never a template: a template still
holds `{{…}}` placeholders and `<!-- IF … -->` markers, which Mailchimp would
send as written. Take the subject from `index.md`, and **leave Mailchimp’s
preview text field empty** (in a draft, delete the `[PENDING preview text]`
words the tool put there): each file already carries its preview line,
hidden at the top of `<body>`, and Mailchimp adds its own field’s words to a
pasted email only through the `*|MC_PREVIEW_TEXT|*` merge tag, which these
templates do not use. The sender is the same for every email: from name
**Bouncing Forward**, from and reply-to address
**info@bouncing-forward.com** (the runbook, section 10). The top of
`index.md` repeats the sender and this preview rule.

## The seven emails

| Email                      | Subject                               | Preview                                                                    | Sent                                                                      | To                                                               |
| -------------------------- | ------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| 01 You’re in               | You’re in — {{DATE}}                  | Your joining link and calendar invite are inside.                          | Immediately when someone saves a seat (Customer Journey)                  | The person who saved the seat (the journey starts on a seat tag) |
| 02 See you tomorrow        | See you tomorrow at {{TIME}} {{ZONE}} | {{DURATION}} minutes, live with {{HOST}} — your joining link is inside.    | 24 hours before the session starts                                        | Everyone registered                                              |
| 03 Starting in one hour    | We start in one hour                  | Find a quiet spot and bring a pen — your joining link is inside.           | One hour before the session starts                                        | Everyone registered                                              |
| 04 We’re live              | We’re live — join now                 | {{HOST}} is live now. Come as you are.                                     | At the session start                                                      | Everyone registered                                              |
| 05 Replay and offer        | Your replay is ready                  | The full conversation with {{HOST}}, ready when you are.                   | Start date plus one calendar day, 09:00 SAST; held until the replay works | Everyone registered                                              |
| 06 Your questions answered | Your questions, answered              | Quick answers about the offer from the webinar.                            | Start date plus four calendar days, 09:00 SAST; only with an offer        | Registered non-buyers                                            |
| 07 Last day                | One last note from {{HOST}}           | The offer from the webinar is on the replay page until {{OFFER_DEADLINE}}. | The last 09:00 SAST before the offer expires; only with an offer          | Registered non-buyers                                            |

**Changed and approved on 1 December 2026:** 06’s preview, 07’s subject and
preview, and lines in 05–07, so that each email stays true when the offer has no
code (see “The offer, with or without a code” below). Later the same evening,
for launch gate G3 (the owner’s decision, recorded in `docs/PROJECT-STATUS.md`),
01 gained the recording notice: “The session is recorded for the replay.
Questions are typed in the chat and {{HOST}} reads them out, so only {{HOST}}
appears in the replay.” The Zoom settings in the runbook (section 11) keep it
true: the host’s active-speaker view only, no chat or transcript files.

Files: `01-youre-in.html`, `02-see-you-tomorrow.html`,
`03-starting-in-one-hour.html`, `04-were-live.html`,
`05-replay-and-offer.html`, `06-your-questions-answered.html`,
`07-last-day.html`.

- **One per session.** 01 always goes per session: each session has its own
  journey, started by that session’s seat tag. With several sessions, 02–04
  also go per session, to that session’s seat tag. 05–07 are shared by every
  session.
- **Everyone registered** is the segment `<event id>: registered` (anyone with
  a seat tag for the event).
- **Registered non-buyers** is the segment
  `<event id>: registered non-buyers`: a seat tag, no `premium` tag and no
  `<event id>-no-offer` tag.
- For the test webinar `webinar-2026-12-04`, the seat tag is
  `webinar-2026-12-04-0800`.
- `node scripts/webinar-campaign.mjs plan` prints the actual send times in
  SAST and UTC.

## Placeholders

Written `{{NAME}}` in capitals. The renderer fills every one and refuses to
write a file with any `{{` left.

| Placeholder           | Filled with                                                                                              | Used in   |
| --------------------- | -------------------------------------------------------------------------------------------------------- | --------- |
| `{{HEADLINE}}`        | `EVENT.page.headline`                                                                                    | 01–05, 07 |
| `{{SUBHEADLINE}}`     | `EVENT.page.subheadline`                                                                                 | 02        |
| `{{HOST}}`            | `EVENT.page.host`                                                                                        | all       |
| `{{DATE}}`            | The session’s date in SAST, e.g. “Friday 4 December 2026”                                                | 01, 02    |
| `{{TIME}}`            | The session’s start time in SAST, e.g. “08:00”                                                           | 01–03     |
| `{{ZONE}}`            | “SAST”                                                                                                   | 01–03     |
| `{{DURATION}}`        | `EVENT.durationMinutes`, e.g. “60”                                                                       | 01, 02    |
| `{{JOIN_URL}}`        | `https://www.bouncing-forward.com/conversation/join` (+ `?session=<id>` when there are several sessions) | 01–04     |
| `{{CALENDAR_URL}}`    | `https://www.bouncing-forward.com/conversation/calendar.ics` (+ `?session=<id>`)                         | 01, 02    |
| `{{LANDING_URL}}`     | `https://www.bouncing-forward.com/conversation`                                                          | not used  |
| `{{REPLAY_PAGE_URL}}` | `https://www.bouncing-forward.com/conversation/replay`                                                   | 05–07     |
| `{{OFFER_HEADING}}`   | `EVENT.offer.heading`                                                                                    | 05–07     |
| `{{OFFER_BODY}}`      | `EVENT.offer.body`                                                                                       | 05–07     |
| `{{OFFER_CTA}}`       | `EVENT.offer.cta` — the button label; it already ends with “→”                                           | 05–07     |
| `{{OFFER_URL}}`       | `https://www.bouncing-forward.com` + `EVENT.offer.href`                                                  | 05–07     |
| `{{OFFER_CODE}}`      | `BF_WEBINAR_OFFER_CODE` (only inside an `IF CODE` block)                                                 | 05–07     |
| `{{OFFER_DEADLINE}}`  | `BF_WEBINAR_OFFER_ENDS_AT` in SAST, e.g. “Wednesday 9 December 2026 at 23:59 SAST”                       | 05–07     |
| `{{LOGO_URL}}`        | BF’s logo as already hosted in Mailchimp (an image source, not a link)                                   | all       |
| `{{SITE_URL}}`        | `https://www.bouncing-forward.com` (the logo’s link)                                                     | all       |

`{{LOGO_URL}}` is
`https://mcusercontent.com/44c6260e44554e7b992e09185/images/4c84196e-9e0d-480b-4061-8659c2397b6a.png`,
the image BF’s live launch email already uses.

## Optional blocks

A block is kept, without its two marker lines, when its condition holds, and
removed with everything inside it otherwise.

| Block                                                     | Kept when                         | Used in                                           |
| --------------------------------------------------------- | --------------------------------- | ------------------------------------------------- |
| `<!-- IF OFFER -->` … `<!-- END IF OFFER -->`             | `BF_WEBINAR_OFFER_ENDS_AT` is set | 05 (the offer section)                            |
| `<!-- IF CODE -->` … `<!-- END IF CODE -->`               | `BF_WEBINAR_OFFER_CODE` is set    | 05 and 07 (the code line), 06 (the code question) |
| `<!-- IF SUBHEADLINE -->` … `<!-- END IF SUBHEADLINE -->` | `EVENT.page.subheadline` is set   | 02 (the line under the headline)                  |

06 and 07 are rendered only when there is an offer, so they need no
`IF OFFER` block.

- Each marker sits alone on its line, at the very start of the line, written
  exactly as above. Any other marker, or one without its partner, is an error.
- Blocks never nest. That is why 05’s offer section is three blocks in a row:
  `IF OFFER` (the heading, the description and how long the offer stays on
  the replay page), `IF CODE` (the code and when it stops working), `IF OFFER`
  (the button). A code can only be set together with an offer end date, so the
  code always sits inside an offer section.
- `IF OFFER` and `IF CODE` hold whole table rows (`<tr>…</tr>`), and
  `IF SUBHEADLINE` one whole paragraph (`<p>…</p>`), so the email stays valid
  whether the block is kept or removed.

## The offer, with or without a code

An offer may come with a code (`BF_WEBINAR_OFFER_CODE`) or without one.
Without a code, the offer points to an existing page (`EVENT.offer.href`, such
as the Book Package on `/premium`) at its usual price, so nothing about the
product or its price changes at `BF_WEBINAR_OFFER_ENDS_AT`: only the offer
section of this webinar’s replay page closes. So:

- Outside `<!-- IF CODE -->`, the deadline may only say when the offer leaves
  the replay page: “You’ll find this offer on the replay page until
  {{OFFER_DEADLINE}}.” Nothing there may suggest that the price changes or
  that the product goes away.
- Only text inside `<!-- IF CODE -->` may speak of a saving or of the code’s
  own deadline: “It works until {{OFFER_DEADLINE}}.” (In Stripe the promotion
  code expires at `BF_WEBINAR_OFFER_ENDS_AT`; see the runbook’s H4.)
- The header has no blocks, so every `SUBJECT` and `PREVIEW` must be true with
  and without a code, without urgency the offer doesn’t have.

## Mailchimp merge tags

These stay exactly as written; Mailchimp fills them in when it sends.

- The greeting in every email:
  `*|IF:FNAME|*Hello *|FNAME|*,*|ELSE:|*Hello,*|END:IF|*` — “Hello Thandi,” or
  “Hello,”.
- The footer: `*|CURRENT_YEAR|*`, `*|LIST:COMPANY|*`,
  `*|HTML:LIST_ADDRESS_HTML|*`, and the links `*|UNSUB|*` (Unsubscribe),
  `*|UPDATE_PROFILE|*` (Update preferences) and `*|ARCHIVE|*` (View in browser,
  also above the email).

## Links

Every link is a page on www.bouncing-forward.com or a Mailchimp merge tag:

- `{{JOIN_URL}}` — the stable BF joining link. It forwards to the meeting, and
  from two hours after the session ends to the replay page. Never the Zoom
  address itself.
- `{{CALENDAR_URL}}`, `{{REPLAY_PAGE_URL}}`, `{{OFFER_URL}}` and `{{SITE_URL}}`.
- `*|UNSUB|*`, `*|UPDATE_PROFILE|*` and `*|ARCHIVE|*`.

Never a Zoom link, a replay host (YouTube, Vimeo …) or a Preview (vercel.app)
address: people reach the replay through the BF replay page.

Two addresses in each file are not links: the logo’s image source
(`{{LOGO_URL}}`) and the Google Fonts stylesheet in `<head>`
(`https://fonts.googleapis.com/css2?…`), which loads EB Garamond and
Merriweather where the email app allows it.

## Editing a template

**Words**

- Change words only with the owner’s approval, and keep the status line until
  then. Words that belong to one webinar go in `event.ts` (the `/webinar`
  skill prepares them), never in a template.
- Voice: plain and warm, second person, short sentences; curly quotes and
  apostrophes (’ “ ”), spaced em dashes ( — ), American spelling, dates like
  “Friday 4 December 2026”, 24-hour times with “SAST”.
- Never state a price, a discount or any product detail. The offer’s words come
  only from `{{OFFER_HEADING}}`, `{{OFFER_BODY}}` and `{{OFFER_CTA}}`, which
  the owner approves in `event.ts`.
- Every offer sentence must stay true with and without a code: see “The offer,
  with or without a code”.

**Structure**

- Keep the header comment first, holding exactly `EMAIL`, `SUBJECT`, `PREVIEW`
  and `SEND`, one per line, in that order: the renderer refuses any other line
  in it. The status line follows on its own, as
  `<!-- STATUS: APPROVED by the owner, 1 December 2026 -->` (or `PROPOSED — …`
  while new words await approval); the renderer drops it from the output. The hidden preview text at the
  top of `<body>` repeats `PREVIEW`, and `<title>` repeats `SUBJECT`: change
  them together.
- A line changed while the words await approval ends with `<!-- PROPOSED -->`,
  so the owner can find what is new. The header can’t hold a marker, so a
  changed `SUBJECT` or `PREVIEW` is marked in the table under “The seven
  emails” instead. The markers are HTML comments, invisible in the email;
  remove them, and the table’s marks, when the owner approves.
- Keep `<!-- prettier-ignore -->` right before `<html>`. Prettier’s HTML
  formatting rewrites Outlook’s conditional comments (`<!--[if mso]>`), turns
  quoted font names into `&quot;` and re-wraps the Outlook buttons. This line
  makes Prettier leave the email exactly as written, and `pnpm format:check`
  still passes.
- Every button exists twice: an Outlook drawing (`<v:roundrect>` inside
  `<!--[if mso]>`) and a normal link (`class="btn"`). Change both: the same
  address and the same label, ending in “→”.
- `{{DATE}}`, `{{TIME}}`, `{{JOIN_URL}}` and `{{CALENDAR_URL}}` belong to one
  session: use them only in 01–04, which go out per session.
- No `<script>`, one 640 px column, each file under 30 KB, UTF-8 with LF line
  endings.
- After an edit, run `node scripts/webinar-campaign.mjs emails` (it must exit
  0). Then the owner sends a Mailchimp test to their own address and reads it
  on a phone, in Gmail and in Outlook before anything is scheduled.

## Brand

Taken from BF’s live Mailchimp launch email:

- Page `#f1f5f7`; one white 640 px column with a `1px solid #dce5ea` border and
  a 5 px `#0ca7df` bar on top; above it “From Here Forward.” and “View in
  browser” in 11 px `#65717a`.
- The logo, 216 px wide, links to the site.
- Headings in Merriweather (then Georgia); body text in Segoe UI (then Arial,
  Helvetica); the greeting and italic subtitles in EB Garamond (then Georgia).
- Eyebrow: 11 px bold capitals in `#067ca8`. Heading: 32 px `#0d2741` (30 px
  on a phone). Subtitle: 19 px italic `#555555`. Body: 16 px `#242424`.
- Details panel `#edf6fa` with a `#d2e7f0` border; alternate sections
  `#f8fbfc` between `#dce5ea` rules.
- Buttons `#0d2741` with white Merriweather 14 px bold text, 3 px corners and
  12 px × 18 px padding; secondary links `#067ca8`, bold, underlined.
- Footer centered: 11 px `#65717a` text and links (darker than the launch
  email’s `#7a858d`, which is too faint for WCAG AA).
- On a phone (up to 640 px): 24 px side margins, the details panel and the two
  actions stack, buttons run full width.

## Known limits

- Written for meeting mode `join` (one shared Zoom link). In `registration`
  mode the joining link leads to Zoom’s registration page, so 01 and 03 need
  new words before use (see the top of this file), and the join buttons in 02
  and 04 open that registration page rather than the meeting; no template
  covers that mode yet.
- The templates don’t know the time. Email 05 waits until the replay works; if
  that pushes it past the offer deadline, its offer section would still say
  “You’ll find this offer on the replay page until …”, so check before it
  goes out.
- 06 and 07 don’t know whether the replay is live, yet they say the full
  conversation and the offer are on the replay page, which shows neither
  until the replay is set. They go after 05: if the replay is not live by the
  day before 06, unschedule 06 and 07 and schedule them again after 05 once
  it is (the runbook, H2 and section 13.1).
- The hidden preview text is already in each file, so Mailchimp’s own preview
  text field stays empty for every email (see “Render them”). A test that
  shows the preview words twice means that field was filled: empty it.
- Contrast: the footer text uses `#65717a` (5.0:1 on white, WCAG AA) instead of
  the launch email’s `#7a858d` (3.8:1). The small line above the email (“From
  Here Forward.” and “View in browser”) uses the same grey on the `#f1f5f7`
  page: 4.56:1, so it also meets the 4.5:1 that WCAG AA asks of small text.
- Web fonts load only where the email app allows it (Apple Mail and iOS Mail,
  for example). Elsewhere the fallbacks show: Georgia for headings, and Segoe
  UI, Arial or Helvetica for body text.
