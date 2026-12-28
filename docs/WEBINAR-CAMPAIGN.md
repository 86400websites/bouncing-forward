# Webinar campaign — operator runbook (`/conversation`)

How to prepare, launch, run, wrap up and repeat a Bouncing Forward live
webinar on the site's reusable webinar setup. Written for the owner, step by
step, with no coding: the `/webinar` project skill in Claude Code
(`.claude/skills/webinar/`) makes the code changes and runs the checking tool
with you, and this runbook is the reference it follows. Built in sprint W1
(`docs/sprint-prompts/W1-webinar-journey.md`); the private campaign report,
`/report`, was added in sprint W2 (`docs/sprint-prompts/W2-webinar-report.md`;
section 21).

> **Status, 1 December 2026 (late evening): built, approved and switched
> off.** The code is on branch `claude/w1-webinar-journey` and not yet merged.
> The owner approved the test webinar's facts and page words on 1 December
> 2026, so `approved` is `true` in `src/lib/webinar-campaign/event.ts`, and
> later that evening everything else ("approve all"): the offer words (the
> Book Package at its normal price, no code), the strings for every webinar
> and the seven emails. Next: the **test webinar on Friday 4 December 2026 at
> 08:00 SAST** (11:30 in India; see section 17). Until the merged code is live
> and `BF_WEBINAR_STARTS_AT` is set in Production, every webinar address
> answers "not found". The three launch gates are decided and recorded with
> their date in `docs/PROJECT-STATUS.md` (below).

> **W2, 2 December 2026: the private report is built and switched off.** It
> is on branch `claude/w2-webinar-report`, stacked on W1 (PR #56), and not yet
> merged. Until its settings are in Vercel it counts nothing and `/report`
> says it is switched off; the page, the form and the emails work exactly the
> same either way. Your steps before it works in Production: apply its
> database change to PROD (section 21.4), then add its three settings
> (section 21.3). Also yours: approve four report lines reworded on
> 2 December (section 21.10).

> **W3, 2 December 2026: the Webinar Manager is built and switched off.** It
> is on branch `claude/w3-webinar-manager`, stacked on W2, and not yet
> merged. With `BF_WEBINAR_MANAGER` unset the site behaves exactly as W1 and
> W2. Once it is on (section 22.2), you run every webinar from one private
> page, `/report/webinar`, and sections 5 to 17 become the backup. The test
> webinar on Friday 4 December is planned to run through it, with the
> compressed email times in section 22.5.

> **W4, live since 13 December 2026: your own emails, optional page words and a
> shorter form.** W1, W2 and W3 were merged on 3 December 2026, and the live
> site runs in manager mode (section 22). W4 lets you give any of the seven
> emails its own HTML and subject in the manager (section 22.12), makes most of
> the page's words optional (section 22.3), cuts the form down to a first name,
> an email address and one sentence (sections 1 and 3), and takes a promo code
> such as `BF-Webinar` (section 7). It needed no database change, no new setting
> and nothing new in Mailchimp. **Once a webinar has been published with W4,
> never put an earlier version of the site back while that webinar is live**
> (section 15).

**How this runbook is laid out.** Sections 1–4 explain how the webinar works.
Sections 5–15 are the steps for every webinar, in the order you do them.
Sections 16–20 are reference: the checking tool, the test webinar, privacy,
known gaps and where things live. Section 21 is the private report (W2): what
it counts, the tracked links, its settings, reading it and starting again.
Section 22 is the Webinar Manager (W3): the page that replaces sections 5 to
17 once it is switched on. To take the whole system to another website, use
`docs/WEBINAR-SYSTEM-COPY-GUIDE.md`.

**One webinar, at a glance**

1. If an earlier webinar's numbers are still on the report: take a screenshot
   and use "Start again" first, while that webinar is still the current one
   (section 21.7). Then prepare the words with `/webinar` and merge the pull
   request (section 5).
2. Zoom: create the meeting with the safety and recording settings
   (section 11).
3. Settings: check them on your computer (sections 7 and 8), then add them to
   Vercel Production, all except the start. The start is South African time
   with `+02:00`, exactly as in `event.ts`. Once ever: the Upstash database,
   on the free plan (owner decision, 2 December 2026); before every webinar, check in the Upstash console that
   it is active (section 6). Once ever, too: the report's database change and
   its settings (sections 21.3 and 21.4).
4. Mailchimp: `setup`, `drafts` and `emails`; pause the old journeys; build
   journey 01 and turn it on; paste the emails into the drafts without
   scheduling them (sections 9 and 10).
5. Launch day: add the start last and redeploy (the page switches on), check
   the page, rehearse, schedule, `launch-check`, check the launch gates,
   announce with the tracked links (sections 11, 12 and 21.2).
6. After the webinar: the replay and email 05, then the buyer check before
   emails 06 and 07, which wait for the replay too (section 13).
7. Wrap-up, then the next webinar (sections 13.3 and 14). If anything goes
   wrong: section 15.

**Words used here**

- **The page**: `https://www.bouncing-forward.com/conversation`.
- **Setting**: a named value kept in Vercel (Project → Settings → Environment
  Variables). The code knows the name; only Vercel holds the value.
- **Production** is the live site. A **Preview** is a private test copy that
  Vercel builds for one branch.
- **Redeploy**: Vercel → Deployments → the newest Production deployment → ⋯ →
  Redeploy (about two minutes). A changed setting does nothing until you
  redeploy.
- **Switched off**: no start time in Vercel. Every webinar address answers
  "not found".
- **Tag**: a label on a Mailchimp contact. **Segment**: a saved Mailchimp
  filter built from tags.
- **Journey**: a Mailchimp automation that sends an email the moment a tag is
  added. Mailchimp now calls these Flows (Marketing Automation Flows); older
  screens say Customer Journeys. Only email 01 is a journey.
- **Campaign** or **draft**: a one-off email you schedule for a date and time.
  Emails 02–07 are campaigns; the tool creates them as empty drafts.
- **The tool**: `scripts/webinar-campaign.mjs`, the checking and setup tool
  (section 16).
- **SAST**: South African time (Africa/Johannesburg, UTC+2, no daylight
  saving). Every time in this runbook is SAST unless it says UTC.

**Who does what**

| Who                                | Does                                                                                                                                                                                                                                                                                                                                               |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The owner                          | Approves the words, the offer and the launch gates; Zoom; Stripe; the Vercel settings; the Upstash account; Mailchimp journey 01; pasting and scheduling the emails; the rehearsal; switching on and off; announcing; merging pull requests                                                                                                        |
| The `/webinar` skill (Claude Code) | Asks the questions, rewrites `event.ts` and its copy file, runs the checks and the tool, opens the pull request after the owner says yes, checks the live pages read-only and guides each step, and stops before the announcement while a launch gate has no dated decision. It never sends, schedules or merges, and never sees a setting's value |
| The site                           | Shows the right state at the right second, saves seats in Mailchimp with tags it chooses itself, and refuses everything else                                                                                                                                                                                                                       |

## Launch gates — owner decisions

Nothing is announced until each gate is decided and the decision is recorded
with its date in `docs/PROJECT-STATUS.md`. That file is the record: before
you announce, read it, and treat a gate without a dated decision there as
open, whatever this runbook says (the `/webinar` skill stops and asks;
section 11, step 11).

1. **G1 — The words.** The owner approves the page and offer words in
   `event.ts`, the strings that stay the same for every webinar (`copy.ts`;
   both are mirrored in `docs/content/page-copy/webinar-campaign.md`) and the
   seven emails in `docs/content/webinar-emails/` (subjects, preview lines and
   bodies). Approving the facts and page words sets `approved: true` in
   `event.ts` through a reviewed pull request; until then the webinar cannot
   switch on. **For the test webinar, G1 is decided:** the facts and page
   words were approved on 1 December 2026, and everything else the same
   evening ("approve all": the offer words, the strings in `copy.ts` and the
   seven emails).
2. **G2 — The broad-send exclusion.** _Do broad sends exclude `webinar`
   permanently or only while an event is open?_ The site adds `webinar` only
   to people whose sign-up put them on the list (section 3) and never removes
   it; the form told them their details are for the webinar's emails. **Decided
   on 1 December 2026** (`docs/PROJECT-STATUS.md`): people who register only
   for a webinar get webinar emails only. Every broad send (the weekly note,
   the Monthly Letter, any campaign outside the webinar plan) excludes
   contacts tagged `webinar` unless they also carry a broad-consent tag:
   `newsletter`, `full-assessment` or `premium`. How to apply it in
   Mailchimp: `docs/mailchimp-automations.md`, the W1 section. If that record
   is ever reopened, exclude every contact tagged `webinar` until it is
   decided again. W1's code changes no broad-send rule.
3. **G3 — The privacy disclosure.** Whether and how `/privacy` describes the
   webinar emails, Zoom, the recording and the replay host, and Upstash;
   whether subscribers are told; the new "Last updated" date (section 18);
   and how registrants learn, before they join, that the session is recorded
   and the replay shared. **Decided on 1 December 2026**
   (`docs/PROJECT-STATUS.md`): the Privacy page additions (W2 branch); the
   form line now says "the replay and up to three emails about an offer for
   attendees"; the confirmation never reveals whether an address had already
   registered (one neutral line for everyone); and a recording notice on the
   landing page and in email 01: "The session is recorded for the replay.
   Questions are typed in the chat and Heather reads them out, so only
   Heather appears in the replay." Zoom records the speaker only, without
   chat or transcript files (section 11). **Changed on 12 December 2026
   (W4):** on the owner's instruction every text under the form but the
   newsletter sentence is gone, and the recording notice went with it. The
   standard email 01 still carries the whole notice. An email 01 of your own
   should say it too (section 22.12).

## 1. How it works

A free live webinar on Zoom with a one-page landing page at `/conversation`:

- **The page** (its words come from the published webinar, or from `event.ts`
  in classic mode): the headline, the date and time in SAST, the length ("60
  minutes · Live on Zoom · Free") and one registration form. The short eyebrow
  line, the subheadline, the host line, "What you'll get", "What we'll cover"
  and the closing call to action are optional (W4): a webinar without words
  for one of them leaves it off the page.
- **The form** ("save a seat"): first name and email and, when there are
  several sessions, the session. Only sessions that have not started are
  offered. Above the button it says one thing: "You’ll also receive our
  occasional newsletter. Unsubscribe anytime." (W4; until then it also asked
  for an optional last name and country.)
- **After saving a seat**, the page shows a confirmation with the BF joining
  link, a calendar file and a Google Calendar link. Mailchimp sends email 01 at
  once, and the scheduled emails 02–07 follow (section 10).
- **After the event**, `/conversation/replay` shows the replay and, when there
  is an offer, the time-limited offer.

### The states

The site works out the state on every visit from the settings and the clock.
Time-based changes (sign-ups closing at the start, the offer ending) happen at
the exact second, with no redeploy. Changed settings need a redeploy.

| State                        | When                                                                                                                                                                                                                          | What visitors see                                                                                                                                                                                                                                |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Off**                      | `BF_WEBINAR_STARTS_AT` is not set. Production stays off until launch                                                                                                                                                          | Every webinar address answers "not found" (404) before doing anything else. The rest of the site is unaffected                                                                                                                                   |
| **Not available**            | A setting is present but wrong (including a start that does not match the session's time and date in `event.ts`, section 7), or `approved` is `false` in `event.ts`                                                           | A neutral "This page isn't available right now" page. The joining link, the calendar file and sign-ups answer 503. The server log names the setting and the rule, never a value                                                                  |
| **Open**                     | Until the exact start of the last session                                                                                                                                                                                     | The landing page with the form. Each session's seats close at its own start (409); from then the form offers only the sessions still to come                                                                                                     |
| **Closed, live**             | From the last session's start until its planned end (the start plus the length)                                                                                                                                               | "We're live · Registration has closed." with the join button: late arrivals are welcome. In Zoom-registration mode it reminds people to use the personal link Zoom emailed them                                                                  |
| **Closed, over**             | From the planned end                                                                                                                                                                                                          | "Registration has closed." and the replay line: "The replay will be here once it's ready", or a "Watch the replay" button once it is                                                                                                             |
| **Replay**: pending, ready   | Pending until `BF_WEBINAR_REPLAY_URL` is set                                                                                                                                                                                  | `/conversation/replay` says the replay is on its way, then shows a button that opens the recording in a new tab                                                                                                                                  |
| **Offer**: none, open, ended | None without `BF_WEBINAR_OFFER_ENDS_AT`, and also while any offer word in `event.ts` is still a `[… pending approval]` placeholder, even when the deadline is set. Otherwise open until that exact second; ended from then on | None: no offer block at all, not even "This offer has ended". Open: once the replay is ready, the replay page shows the offer with the code (if one is set), the deadline in SAST and a button to the offer page. Ended: "This offer has ended." |

### The joining link over time

`/conversation/join` is the one joining link in every email, calendar entry
and confirmation. It always starts on the BF site; the Zoom address stays in
the server's settings.

- Before, during and up to **two hours after the planned end**, it opens the
  Zoom meeting, so late arrivals and overruns still get in.
- From two hours after the planned end, it opens the replay page instead. The
  meeting address (which can carry the passcode) is then no longer handed out
  during the weeks the page stays up for the replay and the offer.
- Whether Zoom lets people in before the host arrives is a Zoom meeting
  setting.
- Anyone who has the joining link can walk into the meeting: the link hands
  out the meeting address, passcode included, with no check on who asks. So
  the Zoom meeting needs the safety settings in section 11.

## 2. Addresses and answers

| Address                      | What it does                                                                                                                                                                                                                                                                                                   |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/conversation`              | The landing page; from the last session's start, the closed page                                                                                                                                                                                                                                               |
| `/conversation/join`         | The joining link: an uncached temporary redirect (307) to the meeting, or to the replay page from two hours after the planned end. The destination comes only from the server's settings, never from the request. With several sessions the link must carry `?session=<id>`; an unknown id answers "not found" |
| `/conversation/calendar.ics` | The calendar file: the start and end in UTC, a fixed event identifier and the BF joining link, never the Zoom address. File name `bouncing-forward-<event ID>-<session>.ics`. With several sessions: `?session=<id>`                                                                                           |
| `/conversation/replay`       | The replay (pending or ready) and the offer                                                                                                                                                                                                                                                                    |
| `/api/conversation`          | The sign-up address the form sends to (POST only)                                                                                                                                                                                                                                                              |

- Every webinar page is hidden from search engines and left out of the
  sitemap and the site navigation. People reach it through the links you
  share.
- While the webinar is off, every address above answers "not found".
- Added in W2 (section 21): `/api/conversation/arrival`, where the open page
  counts its visit (POST only; "not found" while the webinar is off or
  counting is switched off), and the private report `/report`, which has its
  own password and its own on/off settings.
- Unchanged by W1: `/webinar` (the October page) redirects to the homepage,
  and `/api/webinar` answers that the October webinar has taken place (410).
- In emails, posts, ads and calendars use only BF addresses on
  `https://www.bouncing-forward.com`: never the Zoom address, never a Preview
  or `vercel.app` address.

### What the sign-up address can answer

Useful when someone reports a problem. The form turns each answer into a plain
message; the code is in the answer's body.

| Answer | Code                                                                                       | Meaning                                                                                                                                                                                                                                                                                                                                                                            | What the form shows                                                                                                                                                                                                              |
| ------ | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 200    | —                                                                                          | Accepted. The answer also says whether Mailchimp can email the address. It never says whether the address had saved this seat before, so nobody can use the form to find out whether someone else registered                                                                                                                                                                       | The confirmation: "Your joining details are on their way to …", the same line for a first and a repeat sign-up (a repeat gets no second email 01), or "We can't send email to … right now". The joining links show in every case |
| 400    | `invalid_email`, `invalid_name`, `invalid_country`, `invalid_session` or `invalid_request` | A field is wrong (the answer names it), or the request is malformed or larger than 4 KB, or the hidden trap field was filled (never named). Mailchimp refusing the address itself (for example "The username/domain portion of the email address is invalid") also answers `invalid_email`. `invalid_country` can only come from a page opened before W4, which still had that box | The message next to the field, or "Please check the form and try again."                                                                                                                                                         |
| 403    | `forbidden`                                                                                | The request did not come from a page on this same site                                                                                                                                                                                                                                                                                                                             | Not seen by people using the page                                                                                                                                                                                                |
| 404    | `not_found`                                                                                | The webinar is off                                                                                                                                                                                                                                                                                                                                                                 | "Registration isn't available right now"                                                                                                                                                                                         |
| 405    | `method_not_allowed`                                                                       | Anything but POST while the webinar is on (the answer lists `Allow: POST`). The joining link and the calendar file answer 405 to anything but GET or HEAD                                                                                                                                                                                                                          | Not seen by people using the page                                                                                                                                                                                                |
| 409    | `closed`                                                                                   | The chosen session has already started                                                                                                                                                                                                                                                                                                                                             | "Registration has closed — the conversation has started", with a hint to reload the page                                                                                                                                         |
| 409    | `changed`                                                                                  | The page was built for another webinar, or its date or time has changed since it opened (the form names the webinar it shows; in manager mode it must). Nothing reached Mailchimp                                                                                                                                                                                                  | "This page is out of date — the date or time has changed. Reload the page, then save your seat again."                                                                                                                           |
| 415    | `unsupported_media_type`                                                                   | The request was not sent as JSON, the way the page sends it                                                                                                                                                                                                                                                                                                                        | Not seen by people using the page                                                                                                                                                                                                |
| 429    | `rate_limited`                                                                             | Too many attempts (section 4). The `Retry-After` header says how many seconds to wait                                                                                                                                                                                                                                                                                              | "Too many attempts from here"                                                                                                                                                                                                    |
| 429    | `provider_limited`                                                                         | Mailchimp is refusing that address for a while ("has signed up to a lot of lists very recently")                                                                                                                                                                                                                                                                                   | "Sign-ups are temporarily unavailable for this email address"                                                                                                                                                                    |
| 500    | `upstream`                                                                                 | An unexpected error on the server, caught by a safety net. The log names only the error's type. Trying again is safe                                                                                                                                                                                                                                                               | "Sorry, something went wrong on our side"                                                                                                                                                                                        |
| 502    | `upstream`                                                                                 | Mailchimp failed or did not answer in time. Trying again is safe: a repeat sign-up only adds what is missing                                                                                                                                                                                                                                                                       | "Sorry, something went wrong on our side"                                                                                                                                                                                        |
| 503    | `not_configured` or `unavailable`                                                          | Something is not set up (a webinar setting, the approval, the rate-limit settings or the Mailchimp settings), or the rate-limit database cannot be reached. Nothing was written to Mailchimp                                                                                                                                                                                       | "Registration isn't available right now"                                                                                                                                                                                         |

The server checks in this order and answers at the first refusal: off →
settings → same site → JSON → size → one JSON object → rate-limit settings →
the per-connection limit → the form's fields → session already started →
Mailchimp settings → the per-email and overall limits → Mailchimp. Its log
names a step, a setting or an error type only: never an address, a name or a
value.

## 3. What a sign-up writes to Mailchimp

### The tags

| Tag                                                                                            | Added by                | When                                                                                                    | What it does                                                                                                                                                |
| ---------------------------------------------------------------------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `<event ID>-HHMM`, the **seat tag**, one per session (test webinar: `webinar-2026-12-04-0800`) | The site                | Someone saves a seat for that session                                                                   | Starts journey 01 for that session and puts the person in the segments                                                                                      |
| `webinar`                                                                                      | The site                | Only when this sign-up is what put the person on the list: a new contact, or one restored after leaving | The standing exclusion from broad sends, unless the contact also carries `newsletter`, `full-assessment` or `premium` (launch gate G2). **Never a trigger** |
| `<event ID>-no-offer` (test webinar: `webinar-2026-12-04-no-offer`)                            | You, by hand            | A registrant bought the Book Package with a different email address (section 13.2)                      | Keeps them out of 06 and 07. **Never a trigger**                                                                                                            |
| `premium`                                                                                      | The Stripe webhook only | After a Book Package payment                                                                            | The existing buyer tag: starts the Book Package access-code email (Automation C) and keeps buyers out of 06 and 07. **Never add it by hand**                |
| `webinar-oct21-1000`, `webinar-oct21-1900`, `webinar-nov05`                                    | Nobody                  | Never again                                                                                             | Earlier events' tags. The code refuses them                                                                                                                 |

The event ID is `webinar-YYYY-MM-DD`, the first session's date, and `HHMM` is
the session's start time; both come from `event.ts`. The site chooses every tag
itself. A visitor can never ask for one, and the site never writes
`newsletter`, `full-assessment` or `premium`.

**The newsletter sentence (W4).** The form now says "You’ll also receive our
occasional newsletter. Unsubscribe anytime." It changes no tag: people who
register carry the same tags as before, so the broad-send rule (gate G2) keeps
newsletters away from them until you decide how they get one. That is yours to
set up in Mailchimp (your decision of 13 December 2026).

### What a sign-up writes

| The address in Mailchimp is…                  | The site…                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| New                                           | Adds it as subscribed, with the first name and `webinar`, in one step; then adds the seat tag, which starts email 01. If that second step fails, the visitor is asked to try again, and the retry adds it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Already subscribed                            | Fills in the first name only if Mailchimp has none — it never overwrites one — and adds the seat tag, but not `webinar`. If it already had this seat tag, no second email 01 starts (contacts enter the journey once), and the page shows the same confirmation as for a first sign-up. If Mailchimp's answer to that update shows the person unsubscribed in the meantime (or cleaned or pending), the site adds no tag and the page gives the honest "can't email" answer                                                                                                                                                                                                                                                                                  |
| Unsubscribed or transactional                 | Restores it to subscribed, because this is a new and explicit sign-up (decision A8): first `webinar`, then the subscription, then the seat tag together with `webinar` once more, so nobody is ever subscribed without `webinar` — even when two sign-ups for the same address arrive at once. If Mailchimp does not accept `webinar` first, nothing is restored: the contact stays as it was and the visitor is asked to try again. If Mailchimp refuses the restore, the visitor gets the matching answer (such as the honest "can't email" one) and `webinar` stays on the contact: it is not subscribed, so `webinar` changes nothing, and a parallel sign-up that does restore it may rely on it. Only the refusals in the last row take `webinar` back |
| Archived                                      | Writes nothing, because Mailchimp does not promise that `webinar` survives an unarchive. The page gives the honest "can't email" answer and still shows the joining link and the calendar file. The contact stays archived. To let the person be emailed, unarchive it by hand in Mailchimp and add `webinar` straight after: Mailchimp brings a contact back with its most recent status, so one archived while subscribed comes back subscribed, and a later sign-up adds `webinar` only when it is what puts the person on the list. Then they can sign up again. The site logs one warning that names nobody                                                                                                                                             |
| Cleaned (bounced) or pending (unconfirmed)    | Writes nothing. The page says honestly that it cannot email that address, and still shows the joining link and the calendar file                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Blocked for compliance, or deleted on request | Mailchimp refuses. Where the site was restoring the contact, it had added `webinar` first and now removes it again, but only after a fresh read shows the contact is still not subscribed; nothing else is written. The same honest "can't email" answer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

- Signing up twice is safe: tags are only ever added, never duplicated.
- The form no longer asks for a last name or a country (W4). The sign-up
  address still takes both, so that a page someone opened before the change
  still works. If the audience has no `COUNTRY` field, the site saves such a
  sign-up without the country.
- Every call to Mailchimp has a time limit (4 seconds each, 9 seconds for the
  whole sign-up). Up to three safety calls that check or undo a restore get
  their own 4 seconds each, so the worst case is about 24–27 seconds, inside
  the 30-second limit. A slow Mailchimp gives 502, never a false success.

### The segments

`setup` creates them (section 9.3):

| Segment                                                          | Rule                                                          | Used by                                          |
| ---------------------------------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------ |
| `<event ID>: registered`                                         | Has any of the event's seat tags                              | 05; also 02, 03 and 04 when there is one session |
| `<event ID>: registered (<session>)`, only with several sessions | Has that session's seat tag                                   | That session's 02, 03 and 04                     |
| `<event ID>: registered non-buyers`                              | Has the seat tag, and not `premium`, and not the no-offer tag | 06 and 07                                        |

- Mailchimp works out a segment again when a campaign sends, so a buyer tagged
  `premium` before 06 drops out by themselves.
- Mailchimp emails only subscribed contacts: unsubscribed, cleaned and
  archived contacts are skipped.
- With several sessions, 02–04 go out once per session, each to that
  session's own saved segment, `<event ID>: registered (<session>)`. And
  "registered non-buyers" becomes one segment per session,
  `<event ID>: registered non-buyers (<session>)`, built so that every
  non-buyer is in exactly one of them; 06 and 07 then get one draft per
  segment. `setup` and `drafts` print exactly what they build.

## 4. The rate limit (two scopes)

The sign-up address writes to Mailchimp, so it is protected by counters that
every Vercel server shares, kept in an Upstash database (decision A5). There
are two separate counts:

1. **Per connection**: 10 sign-up requests per 10 minutes from one internet
   connection (an IP address; for IPv6, the /64 block a household or device
   uses). It counts every JSON sign-up request from the page, before the
   form's fields are checked, so it also limits mistakes and junk.
2. **Per email address, and overall**: 3 sign-ups per email address per hour,
   and 300 for everyone together per 10 minutes. These count only valid
   sign-ups for a session that is still open, just before Mailchimp is
   called, so junk can never use up everyone's allowance.

- Over a limit, the answer is 429 with `Retry-After` (in seconds). Each server
  also remembers the counts it already knows are full, until they reset, and
  refuses at once without asking Upstash again.
- If the counters are not set up, sign-ups are refused with 503
  `not_configured`; if Upstash cannot be reached or answers oddly, with 503
  `unavailable`. It fails closed. The pages, the joining link and the calendar
  file keep working.
- What it stores: only scrambled labels (keyed hashes) and counts, labelled
  with the environment and the event ID (`bf:wbn:production:…`,
  `bf:wbn:preview:…`, or `bf:wbn:local:…` on a developer's computer), which
  delete themselves when their window ends (10 minutes or one hour). Never an
  email address or an IP address. Because of the environment label, one
  database can serve Production and a Preview rehearsal without either
  touching the other's counts (section 6). A new database token starts every
  count afresh, and a count that has lost its expiry is repaired
  automatically.
- Scope: only `POST /api/conversation`. No other BF form changes.

## 5. Prepare the webinar: `/webinar` and `event.ts`

Each webinar changes **one code file**, `src/lib/webinar-campaign/event.ts`,
through a reviewed pull request. Everything else (the page layout, the form,
the rules, the checks and the tool) reads its facts and words from there.

| In `event.ts`     | Meaning                                                                                                                                                                                                              |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `approved`        | `false` until the owner approves the words (gate G1). While it is `false`, the webinar cannot switch on                                                                                                              |
| `id`              | `webinar-YYYY-MM-DD`, the first session's date. The Mailchimp tag names come from it, so it must be new for every webinar                                                                                            |
| `durationMinutes` | The length: 15 to 480 minutes, in steps of 5                                                                                                                                                                         |
| `meetingMode`     | `"join"`: one shared Zoom joining link (the default, and the simplest). `"registration"`: the joining link opens Zoom's registration page and Zoom emails each person their own link                                 |
| `sessions`        | One entry per session, in start order, such as `{ id: "main", time: "0800" }`: `time` is the start in South African time, as HHMM. Two sessions might be `am` and `pm`                                               |
| `page`            | Every word on the landing page that belongs to this webinar. The headline, the host, the form's heading and its button are needed; any other word may be `""` and either list empty, and the page leaves it out (W4) |
| `offer`           | The replay page's offer words and the page its button opens (default `/premium`, the Book Package). Words still marked `[… pending approval]` keep the offer hidden (section 1)                                      |

Not in `event.ts`: the exact start instant, the Zoom link, the replay link,
and the offer's deadline and code. Those are Vercel settings (section 7). The
date (in `id`) and each session's time are in `event.ts` as well, and the site
refuses a start setting that does not match them (section 7): a mistyped hour,
offset or day cannot go live.

The strings that stay the same for every webinar (form labels, messages, the
closed and replay pages) are in `src/lib/webinar-campaign/copy.ts`. Both files
are mirrored word for word in `docs/content/page-copy/webinar-campaign.md`. The
tool regenerates that file (`copy-file`, section 16); never edit it by hand.
The unit tests fail if the two ever differ.

**The steps** (the `/webinar` skill, mode "new", does them with you):

1. **The old webinar's report first.** Before `event.ts` gets a new event ID,
   open `/report`, take a screenshot of the numbers and use "Start again"
   while the old webinar is still the current one (section 21.7). Skip this
   only when there is nothing to clear: counting has never been switched on
   in Production, or the report already shows zeroes.
2. Answer a few questions: the date and start time in SAST, the length and the
   number of sessions; join or registration mode (registration suits a large
   public audience: section 11); the headline, subheadline
   and host (or a topic to draft them from); three or four "What you'll get"
   and "What we'll cover" points, or none (both are optional); the offer (the
   Book Package or none), a code
   word if there is one (optional; the test webinar has none) and its last
   day.
3. Read the drafted page words and the seven email subjects and preview
   lines, then say "approved" or what to change. Nothing is approved until you
   say so.
4. The skill writes `event.ts` on a new branch `claude/webinar-YYYY-MM-DD`
   with `approved: true`, regenerates the copy file
   (`node scripts/webinar-campaign.mjs copy-file`), runs the project's checks,
   and asks before it commits, pushes and opens the pull request.
5. When the pull request's checks are green, you merge it. Production stays
   switched off until you add the start setting (section 11).

- The offer must end after 09:00 SAST on the fifth day after the webinar.
  Email 06 goes at 09:00 on the fourth day, and email 07 at the last 09:00
  before the offer ends, so it needs a 09:00 of its own after 06's. The skill
  suggests the fifth day at 23:59 SAST.
- The offer words can be approved later than the page words. Until then they
  stay `[… pending approval]` placeholders: the site shows no offer at all,
  even with a deadline set, and if the deadline is set the tool reports a
  problem (`config-check`, `plan`, `drafts`, `check` and `launch-check` say
  so, and `emails` writes nothing). Approving them is a small pull request of
  its own; add `BF_WEBINAR_OFFER_ENDS_AT` (and any code) only after it is
  merged (section 11, "If the offer words are approved after launch"). The
  test webinar's offer words are approved, so its offer goes in at launch.
- Never reuse an earlier event ID or tag: people who registered before already
  carry the tag, so email 01 would never start for them.

## 6. Upstash (once)

The rate limit needs one Upstash Redis database. You do this once; the same
database serves every later webinar, Production and any Preview rehearsal.

**Which plan: the free plan (owner decision, 2 December 2026: no new costs).**
The free plan allows one database and 500,000 commands a month; one sign-up
uses about 9 commands and a counted visit about 6, so a webinar uses a few
thousand. Its one catch: Upstash archives a free database after at least 30
days without traffic (it removes the database and keeps a backup), and between
two webinars a month can pass with no sign-ups. An archived database means no
sign-ups and no report sign-in, so **check the console before every webinar**
(below) and, if it was archived, create a new free database and replace the
two settings (steps 2 to 4; the counts need no backup). Pay as you go (a
payment card; no per-database fee for the first ten databases, about $0.20 per
100,000 commands) keeps the database and is the alternative if that check ever
becomes a burden. Sources, checked 1–2 December 2026:
[Upstash Redis pricing](https://upstash.com/docs/redis/overall/pricing) and the
[Upstash Redis FAQ](https://upstash.com/docs/redis/help/faq).

1. Create a free account at upstash.com (no payment card: the database stays on
   the free plan).
2. Create a Redis database. Pick the region nearest the site's Vercel
   functions (Vercel → Project → Settings → Functions shows the region).
3. Open the database's REST API details and copy the REST URL and the standard
   REST token. Not the read-only token: the counter has to write.
4. In Vercel, for Production, add `UPSTASH_REDIS_REST_URL` and
   `UPSTASH_REDIS_REST_TOKEN`, both marked Sensitive. Redeploy.
5. Only for a Preview rehearsal (section 12): add the **same** two values for
   Preview, on that one branch only. One database is enough: the site labels
   every count with its environment (`bf:wbn:production:…` or
   `bf:wbn:preview:…`; see `src/lib/webinar-campaign/throttling.ts`), so a
   rehearsal never touches Production's counts.
6. If you add Upstash through the Vercel Marketplace instead, check which
   setting names it creates: the site reads only the two names above.

**Before every webinar**, open the Upstash console and check that the database
is there and active (not archived or deleted). The switch-on rehearsal
(section 12) then proves the rate limit answers: a sign-up only gets through
when Upstash answers. If the form says "Registration isn't available right
now" (503) while the page itself shows normally, Upstash is almost certainly
missing, archived or wrongly set (the only other cause is a missing Mailchimp
setting): check the console and the two settings. If the database is gone,
create a new one (steps 2–4; the counts need no backup), then redeploy.

Still PENDING: the account and the database (owner), and the privacy wording
for the new service (gate G3).

## 7. Settings, by name, per environment

Values live only in Vercel and, while you run the tool, in your own terminal or
your own local settings file (section 9.2). Never put a value in an email, a
chat message, a pull request or a file in the project.

### The settings

| Setting                                                                 | What it holds                                                                            | What the site checks                                                                                                                                                                                                                                                                                     | Mark Sensitive                 |
| ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| `BF_WEBINAR_STARTS_AT`                                                  | The (first) session's start. **This is the on/off switch**                               | A date and time with its offset, written `YYYY-MM-DDTHH:MM:00+02:00` for SAST; a real date; on a quarter hour (:00, :15, :30 or :45); in SAST it must show the session's `time` from `event.ts`, on the date in the event ID (see below)                                                                 | No                             |
| `BF_WEBINAR_ZOOM_URL`                                                   | The meeting address. Only the joining link uses it                                       | `https://` on `zoom.us` or one of its subdomains, the standard port, no user name or password inside it. Join mode: a shared joining link (`/j/…` or `/w/…`). Registration mode: Zoom's registration page (`/meeting/register/…` or `/webinar/register/…`). Never a personal link (one with `tk=` in it) | Yes: it can carry the passcode |
| `BF_WEBINAR_REPLAY_URL`                                                 | Optional, after the event: the recording                                                 | `https://` on YouTube (`youtube.com`, `youtu.be`), Vimeo or Zoom                                                                                                                                                                                                                                         | No                             |
| `BF_WEBINAR_OFFER_ENDS_AT`                                              | Optional: the exact end of the offer                                                     | A date and time with its offset, after the last session ends. The offer shows only once the offer words in `event.ts` are approved: while any of them is a `[… pending approval]` placeholder, the offer stays hidden even with this set. So add it only after the offer words are approved              | No                             |
| `BF_WEBINAR_OFFER_CODE`                                                 | Optional: the code the replay page shows while the offer is open                         | Letters, digits and dashes, at most 50, such as `BF-Webinar` (W4; before, 3 to 30 letters or digits), and only together with `BF_WEBINAR_OFFER_ENDS_AT`. It must match the Stripe promotion code (section 10, H4)                                                                                        | Optional                       |
| `UPSTASH_REDIS_REST_URL`                                                | The rate-limit database's address (section 6)                                            | `https://` on `upstash.io` or one of its subdomains, with nothing after the host                                                                                                                                                                                                                         | Yes                            |
| `UPSTASH_REDIS_REST_TOKEN`                                              | The rate-limit database's token                                                          | Present, with no spaces                                                                                                                                                                                                                                                                                  | Yes                            |
| `MAILCHIMP_API_KEY`, `MAILCHIMP_AUDIENCE_ID`, `MAILCHIMP_SERVER_PREFIX` | The existing Mailchimp settings, unchanged by W1 (`MAILCHIMP_SERVER_PREFIX` is optional) | As today                                                                                                                                                                                                                                                                                                 | Already set                    |

- A second session uses the same names with the session's id in capitals
  added: for a session `pm`, `BF_WEBINAR_STARTS_AT_PM` and
  `BF_WEBINAR_ZOOM_URL_PM`. Each session must start after the one before, at
  its own `time` from `event.ts`.
- The event ID, sessions, tags, length, time zone and meeting mode are not
  settings: they live in `event.ts` (section 5).
- The calendar file and the Google Calendar link use the site's own address
  from the existing `NEXT_PUBLIC_SITE_URL` setting
  (`https://www.bouncing-forward.com` in Production).

**The start must match `event.ts`.** Every start setting must show, in South
African time, its session's own `time` from `event.ts`, and the first session
must fall on the date in the event ID (`webinar-YYYY-MM-DD`). If not, the site
refuses it: the pages say "This page isn't available right now", sign-ups
answer 503, and `config-check` names the setting, for example:

- `BF_WEBINAR_STARTS_AT: must start at 08:00 SAST, the session time in event.ts`
- `BF_WEBINAR_STARTS_AT: must start on 2026-12-04 (SAST), the date in the event ID`

The classic mistake is typing India time or India's offset:
`2026-12-04T08:00:00+05:30` means 04:30 in South Africa, and is refused.
**Always type the South African time with `+02:00`**: for the test webinar,
`2026-12-04T08:00:00+02:00`.

### Where each value goes

The real webinar runs on **Production only**. A Preview gets values only for a
rehearsal, and only on one branch.

| Setting                                              | Local (a developer's computer) | Preview: a rehearsal only, on one branch only                         | Production: the real webinar                                                                                                    |
| ---------------------------------------------------- | ------------------------------ | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `BF_WEBINAR_STARTS_AT`                               | Not set (off)                  | The real start: the site accepts only the time and date in `event.ts` | Added last on launch day; deleted at wrap-up                                                                                    |
| `BF_WEBINAR_ZOOM_URL`                                | Not set                        | A test meeting you own                                                | The real meeting, before the start; deleted at wrap-up                                                                          |
| `BF_WEBINAR_REPLAY_URL`                              | Not set                        | Optional, to try the replay page                                      | After the event, when the recording works; deleted at wrap-up                                                                   |
| `BF_WEBINAR_OFFER_ENDS_AT`, `BF_WEBINAR_OFFER_CODE`  | Not set                        | Optional, to try the offer (approved offer words only)                | Before the start, once the offer words are approved (the test webinar's are); the code only if there is one; deleted at wrap-up |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Not set                        | The same database as Production                                       | The one database (once)                                                                                                         |
| `MAILCHIMP_*`                                        | Not needed                     | Existing values: the same live audience                               | Existing values                                                                                                                 |

**Why a Preview value belongs to one branch only.** Vercel can give a Preview
setting to every branch or to a single branch. Every Preview writes to the same
live Mailchimp audience as Production (owner decision, 9 September 2026). A
value for every Preview would switch the webinar on in every Preview, and a
sign-up there would add a real contact and start the real journey. So when you
add a Preview value, choose Preview, then pick the one branch. Delete the
values when the rehearsal is over.

**Switching on and off.** To switch on, add every other value first and
`BF_WEBINAR_STARTS_AT` last, then redeploy; journey 01 must already be on
(section 11). To switch off, delete `BF_WEBINAR_STARTS_AT`, then redeploy:
every webinar address answers "not found" again. At the wrap-up, delete the
other webinar values too (section 13.3).

**Changing the date or time.** The date and each session's time are written
in `event.ts` too, and the site refuses a start setting that does not match
them. So a new date or time means preparing the webinar again with `/webinar`
(a reviewed pull request). That also changes the tag names (the seat tag
carries the time, the event ID the date), so `setup`, `drafts`, `emails` and
journey 01 start again, and every email is pasted and scheduled again. Decide
the date and time before you run `setup` and switch on: people who registered
before a move carry the old seat tag and would not receive the later emails,
and a new time on the same date clashes with the segments `setup` already made
(`setup` then stops and writes nothing).

## 8. Check the settings before you deploy

Check the values on your computer before you add them to Vercel.
`config-check` and `plan` read them from your terminal only, print setting
names and problems (never a value), and contact nothing.

You need Node.js 20 or later, the project folder and its dependencies
(`pnpm install`, once). In Windows PowerShell, in the project folder:

```powershell
$env:BF_WEBINAR_STARTS_AT = Read-Host "Start (South African time, +02:00)"
$env:BF_WEBINAR_ZOOM_URL = Read-Host "Meeting address"
# With an offer whose words are approved (the test webinar has one):
$env:BF_WEBINAR_OFFER_ENDS_AT = Read-Host "Offer end (+02:00)"
# Only if the offer has a code:
$env:BF_WEBINAR_OFFER_CODE = Read-Host "Offer code"
node scripts/webinar-campaign.mjs config-check
node scripts/webinar-campaign.mjs plan
```

For the test webinar, type `2026-12-04T08:00:00+02:00` as the start and
`2026-12-09T23:59:00+02:00` as the offer end (its offer words are approved).
There is no code.

`Read-Host` asks for each value, so the values are not saved in the command
history. Close the window afterwards and they are gone. (The local settings
file of section 9.2 works too.) On macOS or Linux, use
`read -r BF_WEBINAR_STARTS_AT && export BF_WEBINAR_STARTS_AT` for each name
instead.

- `config-check` prints **ready**, **dormant** (no start set) or **invalid**,
  with each problem by setting name. When the settings are ready it also
  checks the email plan. It ends with exit code 1 when anything is wrong (0
  when the webinar is simply off).
- `plan` prints the planned emails (01–05, and 06 and 07 with an offer) with
  their send times in SAST and UTC.
- While `approved` is `false` in `event.ts` (a new webinar whose words are not
  approved yet), the check reports
  `campaign definition: event facts are pending approval` and says whether the
  settings are otherwise valid. That is expected.
- While the offer words in `event.ts` are still placeholders, leave the offer
  settings out (section 5). With the offer end set, the site hides the offer
  anyway and `config-check` fails with
  `the offer words in event.ts still await approval, so the offer stays hidden; approve them or remove the deadline setting BF_WEBINAR_OFFER_ENDS_AT`.

The problems it can name:

- the start missing, not a valid date and time with an offset, or not on a
  quarter hour; a start that does not show the session's `time` from
  `event.ts` in SAST, or (first session) not on the date in the event ID, such
  as India time typed by mistake (section 7); sessions out of order;
- the meeting address not `https://` on Zoom, a personal link (`tk=`), or a
  link that does not suit the meeting mode;
- the replay address not on an allowed host;
- the offer end not a valid date and time, or not after the last session
  ends; an offer code with anything but letters, digits and dashes, or longer
  than 50 characters, or a code without an
  offer end; an offer end set while the offer words in `event.ts` still await
  approval;
- the email plan: a send time that has passed or is not on a quarter hour; 05
  not after the session ends; 06 or 07 not before the offer ends; 06 not after
  05; 07 not after 06. So the offer must end later than 09:00 on the day after
  email 06.

Run it again on launch day. If you switch on less than 24 hours before the
start, the time for email 02 has already passed and the check says so
(`02: send time has passed`, exit code 1). Then either skip 02
(`launch-check --skip 02` later; 02 is then not sent), or schedule it at a
time you choose and name it: `launch-check --allow-test-times 02`. Section 17
does the second for the test webinar.

## 9. Mailchimp setup

### 9.1 Audience fields (once)

These were set up for the October event (`docs/mailchimp-automations.md`,
"Audience fields"). Check they are still in place:

- `FNAME` has the default merge value `friend`.
- `COUNTRY` (a text field) is no longer needed: the webinar form stopped
  asking for it in W4. Keeping it does no harm.

The plan: Mailchimp's Free plan can neither schedule campaigns nor run a
journey such as 01 (Mailchimp's
[plan comparison](https://mailchimp.com/pricing/compare-plans/) lists Email
Scheduling and Marketing Automation Flows as not included on Free). BF's
account is on a paid plan (confirmed by the owner on 1 December 2026). `check`
reports the plan type, and `launch-check` fails on Free.

### 9.2 Running the tool

The tool works only in the BF audience named by `MAILCHIMP_AUDIENCE_ID`. It
cannot send, test-send, schedule, unschedule, pause or resume anything: its
code refuses those calls. It prints names, counts, IDs and yes/no answers,
never a value. Every mode that writes to Mailchimp first shows what it would
do; add `--confirm` to do it. The full reference is section 16.

The Mailchimp modes need `MAILCHIMP_API_KEY` and `MAILCHIMP_AUDIENCE_ID` (and
`MAILCHIMP_SERVER_PREFIX` if Vercel has it). The modes that follow the email
plan also need the `BF_WEBINAR_*` values, exactly as Vercel Production will
hold them, so the tool knows the date and whether there is an offer (in both
places, the offer settings only once the offer words are approved). Your
local copy holds the start from the beginning, because the tool needs the
date; only Vercel gets the start last (section 11). Two ways to give them:

- **A local settings file** (what the `/webinar` skill uses). Create a file
  named `.env.webinar.local` in the project folder, with one `NAME=value` line
  per setting above. Run the tool with
  `node --env-file=.env.webinar.local scripts/webinar-campaign.mjs <mode>`
  (Node 20.6 or later). Git ignores every `.env…` file except `.env.example`,
  so it is never committed. Only you open it: Claude never opens, reads or
  prints it. Delete it when the webinar is over.
- **Typed values**: `Read-Host`, as in section 8, for each name.

A suggestion: create a separate Mailchimp API key for the tool (Mailchimp →
your profile → Extras → API keys) and delete it after the webinar.

### 9.3 Order of work

After the pull request with `approved: true` is merged (the tag names come from
the code):

1. `check`: read-only. It reports the account's time zone, the plan type and
   what already exists.
2. `setup`, read what it would create, then `setup --confirm`. It creates this
   webinar's seat tag (one per session), its no-offer tag and its segments:
   the two of section 3, and with several sessions one
   `<event ID>: registered (<session>)` and one
   `<event ID>: registered non-buyers (<session>)` per session. It never
   creates or changes `webinar` or `premium`; if either is missing, it says
   so.
3. `drafts`, then `drafts --confirm` (after `setup`). It creates one empty,
   unscheduled draft per planned campaign: 02–05 always, 06 and 07 only with an
   offer (02–04 once per session when there are several). Each is titled
   `<event ID> · <number> · <name>`, for example
   `webinar-2026-12-04 · 02 · See you tomorrow`, and addressed to its segment.
   It holds `[PENDING …]` placeholders for the subject, preview line and sender
   name, and **no reply-to address** until you set one. A draft that already
   exists with the same title is left untouched, so an email you pasted is
   safe. Without the offer setting it creates 02–05 only. With the offer
   setting present while the offer words still await approval, it also
   creates 02–05 only, then reports the problem (exit code 1). Once the offer
   words are approved and the offer is set, run `drafts --confirm` again: it
   adds 06 and 07 and leaves the rest untouched.
4. `emails`: writes the ready-to-paste emails into
   `qa-evidence/webinar-emails/<event ID>/` on your computer: one `NN.html` per
   send (`NN-<session>.html` with several sessions) and `index.md`, which lists
   each email's kind, audience or segment, send time in SAST and UTC, subject
   and preview line. That folder is never committed. With the offer setting
   present while the offer words are still placeholders, it reports a problem
   for 05, 06 and 07 and writes nothing at all. After the offer words are
   approved and the offer is set, run it again and paste 05 again (its offer
   part appears only then), then 06 and 07.
5. Pause the earlier journeys (9.5), then build journey 01 and turn it on
   (9.4).
6. Fill each draft (02–05, and 06–07 with an offer): open the draft by its
   title → paste the HTML from its `NN.html` (Mailchimp: Code your own → Paste
   in code) → the subject from `index.md` → in the preview text field, delete
   `[PENDING preview text]` and leave the field empty (section 10, "For every
   email") → from name **Bouncing Forward**, reply-to
   **info@bouncing-forward.com** → save. Do not schedule yet (section 11).
7. `check` again. Fix what it reports and run it again until it is clean.

### 9.4 Journey 01 (you build it)

Mailchimp's API can neither build nor read journeys, so the tool neither
creates nor checks this one.

1. Mailchimp → Automations → Flows (older screens: Customer Journeys) → Create
   → Build from scratch.
2. Starting point **Tag added** → this webinar's seat tag (listed in
   `index.md`; for the test webinar `webinar-2026-12-04-0800`).
3. One email step, sent immediately: paste `01.html`; the subject from
   `index.md`; leave the preview text field empty (section 10, "For every
   email"); from name **Bouncing Forward**, from and reply-to address
   **info@bouncing-forward.com**.
4. Settings: contacts may enter **once**.
5. Name it `<event ID> · 01 · You’re in`.
6. Turn it on before you switch the page on (H1; section 11, step 5): a
   journey reacts only to tags added while it is on. Someone who registers
   while it is off never gets email 01, not even by registering again (the
   page still shows the usual confirmation). Nobody has the new seat tag
   before the page is live, so turning it on early is harmless.

- **Never** start a journey on the generic `webinar` tag. Past registrants
  already have it, and it is an exclusion label, not a trigger.
- With several sessions: one journey per session, each on its own seat tag.

### 9.5 Pause the earlier journeys

- Before launch, pause the journeys of earlier webinars. That includes
  October's **"Webinar-19"** and **"Webinar-21"**, which were still Active on
  1 December 2026. Nothing can feed them any more (their tags are retired and
  the October sign-up answers 410), and pausing is reversible.
- At each wrap-up, pause that webinar's journey 01 (section 13.3).
- Never edit an old journey for a new webinar: build a new one on the new seat
  tag.

## 10. The seven emails

Send times come from `plan` and `index.md` (section 9.3). One email is a
journey; the other six are campaigns you schedule, and two of those exist only
with an offer.

| ID  | Name                    | Kind                                   | Audience / segment                                                                    | Send rule (SAST)                                                                        | Template                          | Holds and checks                                                                                                                             |
| --- | ----------------------- | -------------------------------------- | ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| 01  | You’re in               | Journey; one per session               | Whoever gets that session's seat tag                                                  | Immediately, when the seat tag is first added                                           | `01-youre-in.html`                | H1. The joining link and the calendar file                                                                                                   |
| 02  | See you tomorrow        | Campaign; one per session with several | `<event ID>: registered`; with several sessions, `<event ID>: registered (<session>)` | 24 hours before the session starts                                                      | `02-see-you-tomorrow.html`        | If its time has passed at launch: `launch-check --skip 02`, or a time you choose with `--allow-test-times 02` (the test webinar: section 17) |
| 03  | Starting in one hour    | Campaign; one per session with several | As 02                                                                                 | One hour before the session starts                                                      | `03-starting-in-one-hour.html`    | The joining link                                                                                                                             |
| 04  | We’re live              | Campaign; one per session with several | As 02                                                                                 | At the session start                                                                    | `04-were-live.html`               | The joining link works (checked on launch day)                                                                                               |
| 05  | Replay and offer        | Campaign                               | `<event ID>: registered`                                                              | The (last) session's date plus one calendar day, 09:00                                  | `05-replay-and-offer.html`        | H2: held until the replay works. The offer part appears only with an offer                                                                   |
| 06  | Your questions answered | Campaign, only with an offer           | `<event ID>: registered non-buyers`                                                   | The (last) session's date plus four calendar days, 09:00                                | `06-your-questions-answered.html` | H2 (after 05, once the replay works), H3, H4                                                                                                 |
| 07  | Last day                | Campaign, only with an offer           | `<event ID>: registered non-buyers`                                                   | The last 09:00 before the offer ends (the day before, when it ends at 09:00 or earlier) | `07-last-day.html`                | H2, H3, H4. Must go before the offer ends                                                                                                    |

### The templates

The seven templates live in `docs/content/webinar-emails/` (the file names
above, plus a `README.md` that lists the placeholders). Each starts with a
short comment block giving its subject, preview line and send rule. The owner
approved their words on 1 December 2026 (gate G1); a changed word needs the
owner's approval again (the templates' `README.md`, "Editing a template").

The `emails` mode fills in every placeholder for the current webinar. It
refuses to write a file if a template is missing, if a placeholder is unknown
or left unfilled, if a link points anywhere but `www.bouncing-forward.com`
or Mailchimp's own links, or if the words still hold a `[… pending …]`
placeholder (for example offer words that await approval while the offer
setting is present). The placeholders, in double braces:

- From `event.ts`: `{{HEADLINE}}`, `{{SUBHEADLINE}}` and `{{HOST}}`, and the
  offer words `{{OFFER_HEADING}}`, `{{OFFER_BODY}}` and `{{OFFER_CTA}}`.
- From the settings: `{{DATE}}` ("Friday 4 December 2026"), `{{TIME}}`
  ("08:00"), `{{ZONE}}` ("SAST"), `{{DURATION}}` (in minutes), `{{OFFER_CODE}}`
  and `{{OFFER_DEADLINE}}` ("Wednesday 9 December 2026 at 23:59 SAST").
- Links, always on `https://www.bouncing-forward.com`: `{{JOIN_URL}}` and
  `{{CALENDAR_URL}}` (each with `?session=<id>` when there are several
  sessions), `{{LANDING_URL}}`, `{{REPLAY_PAGE_URL}}`, `{{OFFER_URL}}` and
  `{{SITE_URL}}`; and `{{LOGO_URL}}`, BF's logo as already hosted in Mailchimp.
- Optional parts: `<!-- IF OFFER -->` … `<!-- END IF OFFER -->` stays only
  when there is an offer, `<!-- IF CODE -->` … `<!-- END IF CODE -->` only
  when there is a code, and `<!-- IF SUBHEADLINE -->` …
  `<!-- END IF SUBHEADLINE -->` only when the webinar has a subheadline (W4).

In manager mode, any of the seven can be replaced for one webinar with HTML of
your own (section 22.12). The tool knows only these standard templates.

The rendered files can contain the offer code; the tool never prints it on the
screen.

### For every email

- **Links**: only `https://www.bouncing-forward.com` pages and Mailchimp's own
  links (unsubscribe, update preferences, view in browser). Never the Zoom
  address, never the replay host directly (link the replay page instead),
  never a Preview or `vercel.app` address. `emails` refuses other links, and
  `check` reports them. Each email must also link to its own destination, as
  its template does: 02 to the joining link and the calendar file, 03 and 04
  to the joining link, 05 to 07 to the replay page. `launch-check` fails a
  draft without them (a button pointing anywhere else), and `check` warns. A
  link inside a comment or a hidden part, an empty link or an image-map link
  does not count. The check reads the email's markup as a browser does,
  without drawing the page, so a missing quote that swallows a link is
  caught too, and so is a no-break space pasted at the end of a link's
  address, which makes it another page. Outlook for Windows shows each
  button's Outlook (VML) twin instead, so the twin must point to the same
  place.
- **Greeting**: the templates greet with Mailchimp's merge tags,
  `*|IF:FNAME|*Hello *|FNAME|*,*|ELSE:|*Hello,*|END:IF|*`. Never type a
  placeholder such as `<<First Name>>`: it is sent as typed, and `check`
  reports it.
- **Sender**: from name **Bouncing Forward**, from and reply-to address
  **info@bouncing-forward.com** (the authenticated domain), for the journey and
  every campaign. The top of `index.md` repeats them. Drafts have no reply-to
  until you set it, and Mailchimp cannot schedule a campaign without one.
- **Subject and preview text**: the subject comes from `index.md`. Leave
  Mailchimp's preview text field **empty**, for the journey and every
  campaign: each email already carries its own preview line, hidden at the top
  of the email (the same words as `index.md`'s preview column). Mailchimp puts
  its own field's words into a pasted email only through a merge tag these
  emails do not use, so the field would do nothing at best and show the line
  twice at worst. In a draft, delete the `[PENDING preview text]` words the
  tool put there: `check` reports them as a problem, and a filled field as a
  warning.
- **Footer**: the templates carry Mailchimp's footer, with the unsubscribe
  link and the reason line. Keep it.
- **Times**: SAST. Mailchimp shows times in the account's time zone; `check`
  compares it with SAST, so convert if they differ (then `check` and
  `launch-check` also show every time in the account's zone).
- **Meeting mode**: the test webinar uses join mode. In registration mode, 01
  and 03 must tell people to register on Zoom and to use the link Zoom emails
  them; check the rendered emails say so before you paste them. Never paste
  anyone's personal Zoom link into an email.
- **Words**: never state a price, a discount amount or any product detail that
  is not in the approved offer words.

### Holds and checks

- **H1, journey first.** Turn on journey 01 (every session) before the page is
  switched on.
- **H2, the replay first: 05, then 06 and 07.** Hold 05 until the replay
  works: `BF_WEBINAR_REPLAY_URL` is set in Production, the site has been
  redeployed and `/conversation/replay` plays the recording (section 13.1).
  Then schedule 05. `launch-check` treats 05 scheduled while no replay is set
  as a problem (`check`: a warning). 06 and 07 depend on the replay too: they
  tell readers that the full conversation and the offer are on the replay
  page, and that page shows neither until the replay is set. They are
  scheduled at launch, but **if the replay is not live by the day before 06,
  unschedule 06 and 07**, and schedule them again after 05 once it is
  (section 13.1). `check` and `launch-check` report 06 or 07 scheduled while
  the replay is not set, or while 05 is neither sent nor scheduled before
  it: a warning until 24 hours before 06 goes out, a problem from then on.
- **H3, buyers before 06 and 07**: section 13.2, the day before each one.
- **H4, the offer.** Only with approved offer words (until then the site
  hides the offer and the tool reports a problem). With a code: in Stripe, the
  promotion code is restricted to the Book Package price, expires at
  `BF_WEBINAR_OFFER_ENDS_AT` and is **never 100% off**: the site treats a
  checkout that needed no payment as a full purchase, which grants the Book
  Package and sends its access-code email. Without a code (the test webinar),
  Stripe needs nothing: the button opens the Book Package page as it is.
  Without an offer, 06 and 07 are not created and 05 carries the replay only.

## 11. Launch order

Do these twelve steps in this order. The `/webinar` skill's go-live mode
follows the same list, step for step. Steps 1–6 can happen before launch day;
steps 7–12 run on launch day, one after the other. Two rules shape the order:
journey 01 is on before the page can take a sign-up (H1), and
`BF_WEBINAR_STARTS_AT` goes into Vercel last, because it switches the page on.

Before you start: the words are approved and merged (`approved: true`), and
the reviewed W1 change is in `main`. Production is still off.

1. **Zoom.** Create the meeting with the settings in "Zoom settings for a
   public joining link" below. In join mode its link looks like
   `https://us06web.zoom.us/j/…`: a `/j/` link, never one with `tk=` in it.
2. **Stripe**, only with an offer code: the promotion code follows H4. The
   test webinar has no code, so there is nothing to do.
3. **Settings, everything except the start.** Put every value in your local
   settings file (section 9.2), the start included, and run `config-check` and
   `plan` (section 8); fix any problem. (For the test webinar, after 08:00 on
   Thursday `02: send time has passed` is expected: section 17.) Then, in
   Vercel Production, add `BF_WEBINAR_ZOOM_URL` (Sensitive) and, with an
   offer whose words are approved, `BF_WEBINAR_OFFER_ENDS_AT` (the test
   webinar: `2026-12-09T23:59:00+02:00`) and `BF_WEBINAR_OFFER_CODE` only if
   there is a code. Leave `BF_WEBINAR_REPLAY_URL` out. Once ever: the Upstash
   database and its two settings (section 6). Before every webinar: the
   Upstash console shows the database active. **Do not add
   `BF_WEBINAR_STARTS_AT` yet** (step 7). No redeploy is needed now: while the
   start is missing, every webinar address answers "not found" whatever else
   is set. Once ever, for the report: its database change in PROD, then its
   three settings (sections 21.4 and 21.3). They take effect with the next
   redeploy (step 7 at the latest), so visits count from the moment the page
   switches on.
4. **Mailchimp.** Run `check`, `setup`, `drafts` and `emails` (section 9.3).
   With an offer, `drafts` creates 02–07; without one, 02–05.
5. **Journeys (H1).** Pause the journeys of earlier webinars (section 9.5;
   the first time, October's "Webinar-19" and "Webinar-21"). Build journey 01
   (section 9.4) and **turn it on now**, before the page is switched on: a
   journey reacts only to tags added while it is on, so someone who registers
   while it is off never gets email 01.
6. **Fill the drafts, without scheduling them.** Paste each email into its
   draft, with its subject, an empty preview text field, the sender and the
   reply-to (section 9.3, step 6). Run `check` until it is clean.
7. **Switch on.** In Vercel Production, add `BF_WEBINAR_STARTS_AT` last, in
   South African time with `+02:00` (section 7). Redeploy. Open the page on
   your phone: the open state, the right date and time in SAST, the form.
   "This page isn't available right now" means a setting is wrong, often a
   start that does not match `event.ts`: `config-check` names it. Open the
   joining link once: Zoom must show **this** webinar's meeting topic and
   meeting ID. Another meeting, or "invalid meeting ID", means
   `BF_WEBINAR_ZOOM_URL` is wrong: replace it and redeploy. Download the
   calendar file and check its time. Sign in to `/report`: it shows this
   webinar's headline, and the counting line says counting is switched on
   (section 21.6).
8. **Rehearse.** One real sign-up with a fresh address you own (section 12):
   email 01 arrives once. It also proves that Upstash answers.
9. **Schedule.** In Mailchimp, schedule 02, 03, 04 and, with an offer, 06 and
   07 at the times in `index.md` (the test webinar: section 17, with 02 at the
   time it recommends). Leave 05 unscheduled (H2). Check the schedule in
   Mailchimp's campaign list.
10. **Launch check.** Run `launch-check` (section 16). It must end with PASS.
    Expected warnings at this point: 05 is held, and 06 and 07 wait for the
    replay (H2). For a planned email whose time has already passed, add
    `--skip NN` (that email is then not sent). If you scheduled an email at a
    time you chose, name it: `--allow-test-times 02` for the test webinar's
    02, here and in every later `check` and `launch-check` for that webinar
    (section 17).
11. **Launch gates.** Open `docs/PROJECT-STATUS.md`: G2 and G3 (see "Launch
    gates" at the top) each need a decision recorded there with its date
    (both were recorded on 1 December 2026). If one is missing or reopened,
    stop: decide it and record it before you announce; meanwhile every broad
    send excludes every contact tagged `webinar`. Then keep to the G2 rule:
    broad sends exclude `webinar` unless the contact also carries
    `newsletter`, `full-assessment` or `premium`.
12. **Announce.** Share `https://www.bouncing-forward.com/conversation`, or
    better, on each platform its own tracked link from the report (section
    21.2), so each visit is counted in the right row. Only the owner
    announces.

### Zoom settings for a public joining link

The BF joining link takes anyone who has it straight into the meeting: it is
in every email, on the confirmation screen, and on the page while the
session runs, and it carries the passcode. So set the meeting up to protect
a session for people who may be going through a hard time.

**The waiting room off** (the simplest for a small audience) only together
with all of these, in the Zoom web portal (Settings → Meeting) or, during the
meeting, under Host tools (Security on older versions) → "Allow all
participants to":

- Screen sharing: **host only** (Settings: Screen sharing → Who can share?).
- Participants are muted when they join and **cannot unmute themselves**.
- Participants **cannot rename themselves**.
- Chat: participants can chat with the **host and co-hosts**, or with
  **everyone**; **no private messages** between participants.
- **Reporting participants** to Zoom is on.
- A **co-host** (for example you) is in the meeting, ready to use Host tools →
  **Suspend participant activities**. It stops everyone's video, sound and
  screen sharing and locks the meeting; then remove and report the person,
  and turn the activities back on.

For a large public audience, keep the waiting room **on** with a co-host
admitting people, or prepare the webinar in **registration** mode (section
5): Zoom then gives each person their own joining link.

**On Zoom's free (Basic) plan** (owner decision, 2 December 2026: no new
costs): a meeting ends after **40 minutes**, so set the webinar's length to 40
(and keep the page's words to 40 minutes); there are **no co-hosts**, so the
host uses Host tools → Suspend participant activities alone, and keeps the
waiting room on for a large audience; and recordings save **to the host's
computer**, not the cloud: Record → Record on this computer, in Speaker view.
For the replay, upload only the .mp4 to YouTube as **Unlisted** (free) and use
that link (section 13.1, or the manager's Replay link); never upload the chat
or audio-only files Zoom saves beside it.

**The recording.** Registrants are told that the session is recorded for the
replay in the standard email 01 (launch gate G3; since W4 the form itself no
longer says it, so an email 01 of your own should). These settings keep that
notice true:

- Record the **active speaker only**. On Zoom's free plan (the owner's, by
  decision of 2 December 2026): Record → Record on this computer, in Speaker
  view. On a paid plan: to the cloud, automatically (Settings → Recording &
  Transcript: "Record active speaker with shared screen"; gallery view off).
- Save **no chat or transcript files**: "Save chat messages from the meeting
  / webinar" off, "Create audio transcript" off.
- Questions are **typed in the chat**, and the host (Heather, for the test
  webinar) reads them out. Nobody else unmutes, so the recording holds the
  host's voice and picture only. Zoom shows everyone its own notice that the
  meeting is being recorded.
- The replay is shared by a link to the video only, with downloads off
  (section 13.1).

### If the offer words are approved after launch

Only for a webinar that launched without approved offer words (not the test
webinar: its offer words are approved, so its offer goes in at step 3). The
offer words are a small reviewed pull request to `event.ts` (with the copy
file regenerated). After it is merged and live:

1. Vercel Production: add `BF_WEBINAR_OFFER_ENDS_AT` (and
   `BF_WEBINAR_OFFER_CODE` only with a code) → Redeploy.
2. Add the same values to your local settings (section 9.2), then run
   `config-check` and `plan`: 06 and 07 now appear.
3. `drafts`, then `drafts --confirm`: it adds 06 and 07 and leaves 02–05 as
   they are.
4. `emails`: it now renders the offer part of 05, and 06 and 07. Paste 05
   again if it has not gone yet, and fill 06 and 07 (section 9.3, step 6).
5. Schedule 06 and 07 at their times in `index.md` (H2 still applies). The
   day before each, do the buyer check (section 13.2).
6. Run `launch-check` again.

## 12. Rehearsal

Mailchimp is shared between every Preview and Production (owner decision,
9 September 2026), so a real sign-up anywhere adds a real contact to the live
audience and starts the live journey. Automated tests therefore use a fake
Mailchimp; only you make real sign-ups. This check is the only proof that the
email arrives: a success screen does not prove delivery.

**The usual rehearsal: on Production, after switching on and before
announcing** (section 11, step 8; the `/webinar` skill does it this way). You
need one fresh address you control, never used with BF before. A plus-address
of your own mailbox works: `<you>+bf-e2e-<event ID>-1@…`.

1. On your phone, open the page: the open state, the time in SAST, the form.
   On a computer, fill in the form using the keyboard only.
2. Save a seat with your first name. On the confirmation, check the joining
   link, the calendar file and the Google Calendar link. Getting this far also
   proves the rate limit works: a sign-up only goes through when Upstash
   answers. If the form says "Registration isn't available right now" (503)
   instead, Upstash is almost certainly missing, archived or wrongly set
   (section 6).
3. In the inbox, email 01 arrives **once**: from Bouncing Forward, with
   reply-to info@bouncing-forward.com; the inbox list shows its preview line
   once; it greets you by first name, shows the right date and time, every
   link goes to `www.bouncing-forward.com`, and the joining link opens Zoom on
   **this** webinar's meeting: check the meeting topic and meeting ID Zoom
   shows against the meeting you created.
4. Save a seat again with the same address: the page shows the same
   confirmation as the first time (it never reveals an earlier sign-up), and
   no second email arrives.
5. In Mailchimp: the contact has the seat tag and `webinar` (it was new), and
   it is in "registered" and "registered non-buyers".
6. With an offer: add this webinar's no-offer tag to the contact by hand. It
   leaves "registered non-buyers" and starts nothing. Remove the tag again if
   you want to receive 06 and 07 as a registrant would.
7. Record the results with the date. Write the address masked
   (`you+bf-e2e-…`), never in full.
8. Keep the contact until the wrap-up if you want to receive every email as a
   registrant would. Then archive it by hand (Mailchimp → the audience's
   contacts → select it → Archive) and record that you did. `cleanup` archives
   only addresses the tool signed up itself (`self-test --live`). Never remove
   contacts in bulk by a shared tag.

If the page answers "Sign-ups are temporarily unavailable for this email
address", Mailchimp is refusing that address for a while (seen on BF's
audience on 11 September 2026): use another fresh address.

**A Preview rehearsal (optional, before launch day).** Give the settings of
section 7 to one branch's Preview only, with the same Upstash values as
Production (section 6; the counts stay apart). The start must be the real one,
because the site accepts only the time and date in `event.ts`. The same steps
apply, with two differences: the links in email 01 go to Production, which
answers "not found" until it is switched on; and the calendar links follow
that Preview's `NEXT_PUBLIC_SITE_URL`. Delete the Preview values afterwards.

## 13. After the webinar

### 13.1 The replay step (email 05)

1. On Zoom's free plan, skip steps 1 and 2: upload only the .mp4 from the
   host's computer to YouTube as Unlisted and copy its link. On a paid plan:
   in Zoom, open the cloud recording (Recordings & Transcripts → this
   meeting). Share the **video only**: if the recording also lists an
   audio-only file, a chat file or a transcript, delete that file first (hover
   over it → the trash icon).
2. Share → Who can view: **Everyone with the recording link** → More
   settings: **Viewers can download** off, **Viewers can see transcript** off,
   **Passcode** off → Save → copy the link. Or upload the video to YouTube as
   Unlisted and copy that link.
3. In Vercel Production, add `BF_WEBINAR_REPLAY_URL` with that link →
   Redeploy.
4. Open `/conversation/replay`: it shows "Watch the replay", the button plays
   the recording, and with an offer the offer block shows the deadline (and
   the code, if one is set). No offer block at all means either no offer
   setting, or offer words still awaiting approval (section 5).
5. Schedule draft 05 at its planned time, or at the next quarter hour if that
   time has passed. It must go before 06.
6. Run `launch-check` again (with `--allow-test-times` naming any email you
   scheduled at your own time, as before).

**06 and 07 wait for the replay too (H2).** They tell readers that the full
conversation and the offer are on the replay page, and the replay page shows
neither until `BF_WEBINAR_REPLAY_URL` is set. So **if the replay is not live
by the day before 06** (the test webinar: Monday 7 December), unschedule 06
and 07 in Mailchimp (Campaigns → the campaign → Unschedule): from 24 hours
before 06, `launch-check` fails while they stay scheduled. Once the replay
is live, schedule 05 first, then 06 and 07 after it: at their planned times
if those are still ahead; otherwise at a time you choose, after 05 and before
the offer ends (name each such email in `--allow-test-times`), or skip one
with `--skip NN`. Then run `launch-check` again.

From two hours after the session's planned end, the joining link in the
earlier emails already leads to the replay page.

### 13.2 Buyer reconciliation (before 06 and 07)

06 and 07 go to "registered non-buyers": registrants without `premium` and
without this webinar's no-offer tag.

- A registrant who buys the Book Package with the same email address gets
  `premium` from the Stripe webhook and leaves the segment by themselves.
- A registrant who paid with a **different** address does not. The day before
  06, and again before 07:
  1. In Stripe → Payments, list the Book Package buyers since the webinar
     started (Bouncing Forward only).
  2. For a buyer who registered with another address, add
     `<event ID>-no-offer` to the contact they registered with (test webinar:
     `webinar-2026-12-04-no-offer`).
  3. Open "registered non-buyers" and check that a few known buyers are not in
     it, and that nobody in it carries `premium`.
  4. Run `launch-check` again (with the same `--allow-test-times` as before).
- **Never add `premium` by hand**: it sends the Book Package access-code email
  and marks the person as a buyer. Never import buyers who are not on the
  list.
- Once, before the first offer emails: check that the contacts tagged
  `premium` today match BF's Stripe payments (PENDING, owner).

### 13.3 Wrap-up

When the offer has ended (without an offer: after email 05) and the replay may
come down:

1. In Vercel Production, delete `BF_WEBINAR_STARTS_AT`,
   `BF_WEBINAR_ZOOM_URL`, `BF_WEBINAR_REPLAY_URL`, `BF_WEBINAR_OFFER_ENDS_AT`
   and `BF_WEBINAR_OFFER_CODE` (and any per-session names, such as
   `BF_WEBINAR_STARTS_AT_PM`) → Redeploy. Check that every webinar address
   answers "not found". Do this only after the last email: its links answer
   "not found" once the webinar is off. Delete the Zoom setting too, so the
   next webinar can never send people to this meeting by mistake.
2. In Mailchimp, pause this webinar's journey 01 (every session) and check
   that nothing is still scheduled.
3. Run `cleanup`, then `cleanup --confirm`: it archives only the test
   addresses the tool recorded itself. Archive your rehearsal contact by hand
   (section 12, step 8).
4. The campaign report: open `/report`, take a screenshot of the numbers,
   then use "Start again" (section 21.7). Do it now, while this webinar's
   event ID is still in `event.ts`: once a new event ID is live, the report
   can no longer reach these numbers. (Deleting the webinar settings in step 1
   does not affect the report.)
5. Record the outcome in one line in `docs/PROJECT-STATUS.md` (a small pull
   request).
6. Delete `.env.webinar.local`, and the tool's Mailchimp API key if you made
   one.

## 14. The next webinar (rollover)

1. Run `/webinar`, mode "new" (section 5). Its first step is the operating
   rule of section 21.7: if the wrap-up has not already done it, screenshot
   `/report` and use "Start again" while the old webinar is still current.
   The new date gives a new event ID, so its tags are new too. The code also
   refuses the earlier tags listed in `RETIRED_TAGS`
   (`src/lib/webinar-campaign/campaign.ts`).
2. **Never reuse an earlier event ID or tag** (`webinar-oct21-1000`,
   `webinar-oct21-1900`, `webinar-nov05`, `webinar-2026-12-04-0800` and so on).
   Past registrants already carry it, so email 01 would never start for them,
   and the old cohort would leak into the new segments.
3. Build a new journey 01 on the new seat tag (section 9.4). Leave the old
   journeys paused, and never edit them for the new webinar.
4. Run `setup`, `drafts` and `emails` again. They create the new webinar's
   tags, segments and drafts and leave the old ones alone.
5. Add the settings again (the wrap-up deleted them), in the launch order of
   section 11: the new meeting link and, when they apply, the offer end and
   code; the start last. The replay address comes after the event.
6. The generic `webinar` tag stays as it is: an exclusion, never a trigger.
   Gate G2 (`docs/PROJECT-STATUS.md`, 1 December 2026) decides how broad
   sends treat it: they exclude it unless the contact also carries
   `newsletter`, `full-assessment` or `premium`.
7. Once the new event ID is live, the report shows the new webinar, starting
   from zero (section 21).

## 15. Rollback

**Never put an earlier version of the site back while a webinar published with
W4 is live.** That covers both ways of going back: promoting an older
deployment in Vercel and reverting W4 on `main`. The earlier version can't
read a webinar that the new one saved: the landing page would say it isn't
available, and the joining link and the calendar file would answer everyone
who registered with an error (rehearsed on 12 December 2026: both answered
503, and the manager and the report couldn't open either). A server that still
remembers the earlier copy can hide this for up to ten minutes. Correct
the fault forward instead, with a small change on a branch, merged as usual.
Before the first webinar is published with W4, going back is safe for
visitors: the live copy is still the one the earlier version published. But
once anything has been saved or created with W4, the earlier manager no longer
opens: you can't change, prepare, unschedule or switch off a webinar there
until W4 is back.

In manager mode (section 22) the manager does two of the steps below: its
section 5 unschedules the emails (step 1), and **Switch the webinar page off**
(22.8) takes the place of step 2.

1. **Stop the mail.** In Mailchimp, pause journey 01 (every session) and
   unschedule every scheduled campaign of the webinar (02–07). Taking the
   website down does not stop emails Mailchimp has already been told to send.
2. **Switch the site off.** In Vercel Production, delete `BF_WEBINAR_STARTS_AT`
   and redeploy. Every webinar address answers "not found"; nothing else on the
   site changes. If the whole site is broken and visitors are affected now,
   first promote the previous good deployment (`docs/ROLLBACK.md`, Step 2),
   but never one from before W4 while a webinar published with W4 is live.
   That deployment may still carry the settings it was built with, so check
   afterwards that the webinar addresses answer "not found".
3. **Once the webinar page is off (step 2), if the code is at fault,** revert
   the pull request on `main` through the normal workflow (`docs/ROLLBACK.md`,
   Step 3). Never edit `main` directly.
4. **Check Production**: the webinar addresses answer "not found", `/webinar`
   still goes to the homepage, and the 7 Step Journal form, the Full
   Assessment and the Book Package still work.
5. **What cannot be undone**: emails already sent cannot be recalled, and tags
   already added stay. To remove test contacts, use `cleanup` (only the tool's
   own recorded addresses) or archive the contact by hand. Never remove
   contacts in bulk by a shared tag.
6. Write the incident note (`docs/ROLLBACK.md`, Step 7). The `/handle-error`
   skill helps.

## 16. The operations tool

`node scripts/webinar-campaign.mjs <mode> [options]`. `--help` lists the modes,
the options and the exit codes.

**Safety rules, built into the code**

- Settings come only from the terminal's environment (typed, or loaded by
  Node's `--env-file`); the tool itself never reads a settings file.
- It prints names, counts, IDs and yes/no answers, never a value; as a last
  resort it masks any setting value that would reach the screen.
- It cannot send, test-send, schedule, unschedule, pause or resume anything:
  one guard refuses those calls and every Mailchimp request that is not on its
  allow-list.
- It works only in the audience named by `MAILCHIMP_AUDIENCE_ID`.
- Every Mailchimp write needs `--confirm`; without it, the mode is a dry run
  that prints what it would do.
- It refuses to write to Mailchimp while `approved` is `false` in `event.ts`.
- `setup` and `drafts` inspect first, create only what is missing, one write
  at a time, and treat a duplicate name or a differing definition as an error
  before any write. They never change or delete anything.
- `cleanup` archives only test addresses the tool recorded itself.

**Modes**

| Mode           | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Writes                             |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------- |
| `config-check` | Checks the `BF_WEBINAR_*` settings (including that each start shows its session's time and date from `event.ts`, and that no offer end is set while the offer words await approval) and, when they are ready, the email plan (section 8)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Nothing; contacts nothing          |
| `plan`         | Prints the email plan (01–05, and 06–07 with an offer) in SAST and UTC                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Nothing; contacts nothing          |
| `setup`        | Creates this webinar's missing tags (the seat tags and the no-offer tag) and its segments (with several sessions, also the per-session segments of section 3). Never creates or changes `webinar` or `premium`; reports either one if it is missing                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Mailchimp, with `--confirm`        |
| `drafts`       | Creates the missing drafts for the planned campaigns: 02–05, and 06–07 only with an offer whose words are approved (02–04 per session with several sessions). Each is empty and unscheduled, with `[PENDING …]` subject, preview line and sender name, and no reply-to. An offer end set while the offer words await approval is reported as a problem                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Mailchimp, with `--confirm`        |
| `emails`       | Renders the planned emails from `docs/content/webinar-emails/` into `qa-evidence/webinar-emails/<event ID>/`: one `NN.html` (or `NN-<session>.html`) per send, plus `index.md`. Fails on a missing template, an unknown or unfilled placeholder, a link outside `www.bouncing-forward.com` and Mailchimp's own links, or words still holding a `[… pending …]` placeholder (such as offer words awaiting approval while the offer is set); then it writes nothing. Prints only names, paths and counts                                                                                                                                                                                                                                                                                                                                                             | Files on your computer only        |
| `copy-file`    | Regenerates `docs/content/page-copy/webinar-campaign.md` from `event.ts` and `copy.ts` and formats it with Prettier. With `--check` it only compares, and fails on a difference                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | The copy file (not with `--check`) |
| `check`        | Read-only report: the account's time zone against SAST, the plan type, the tags, the segments, the drafts and their recipients, and each draft's body (`[PENDING` placeholders, typed name placeholders, Zoom, Preview and other-site links, joining and calendar links that are not the BF ones), and the scheduled times: a send out of the order 02 → 07, or 02, 03 or 04 outside its window around the session (see `--allow-test-times` below), is a problem. 05 scheduled while no replay is set is a warning; so are 06 or 07 scheduled while no replay is set or before 05, until 24 hours before 06 goes out, and a problem from then on (H2). An offer end set while the offer words await approval is a problem. When the account's time zone is not SAST, every time is shown in the account's zone too. Ends with the number of problems and warnings | Nothing                            |
| `launch-check` | Strict: everything in `check`, plus the settings are ready, the plan has no problems, and every planned draft has content, links to its own destination (02: the joining link and the calendar file; 03 and 04: the joining link; 05–07: the replay page), greets with `*\|FNAME\|*` and is scheduled at its planned time (05 may be held, with a warning, and may go later than planned once the replay works, as long as it goes before 06; any other time you chose passes only when that email is named in `--allow-test-times`). 05 scheduled while no replay is set is a problem, 06 or 07 as in `check` (H2), a draft the plan does not use must not be scheduled, and an offer end set while the offer words await approval and the Free plan both fail it. Ends with PASS or FAIL                                                                         | Nothing                            |
| `self-test`    | By default (`--fake`), runs setup, drafts, check, launch-check and cleanup against a built-in fake Mailchimp, with no network, and prints PASS or FAIL. `--live --confirm --address <address>` signs up one fresh test address in the real audience the way the page does, with the first session's seat tag (so journey 01 emails it when the journey is on, and it gets the scheduled emails until `cleanup` archives it), checks its tags and segments, and records it for `cleanup`                                                                                                                                                                                                                                                                                                                                                                            | Only with `--live --confirm`       |
| `cleanup`      | Archives the test addresses recorded in `qa-evidence/webinar-campaign/runs.json` (never committed), after re-reading each one: it must contain `+bf-e2e-`, must not be one of the test suite's fixture accounts, and must carry the run's event tag. It never selects by a shared tag and prints counts only                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Mailchimp, with `--confirm`        |

**Options**

| Option                          | Use                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--confirm`                     | Carries out the writes of `setup`, `drafts`, `cleanup` and `self-test --live`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `--skip NN`                     | `check` and `launch-check`: accepts that email NN (02–07) will not be sent, because its planned time has passed and its draft is unscheduled. It becomes a warning and the skip is printed. Repeat it, or list several: `--skip 02,03`                                                                                                                                                                                                                                                                                                                                                                         |
| `--allow-test-times NN`         | `check` and `launch-check`: you scheduled email NN (02–07) at a time you chose (a test run), so that time is a warning, not a problem. Repeat it, or list several: `--allow-test-times 02,05`. Name every email you moved: all the others must keep their planned times, and the flag without a number is refused. These always count: the order 02 < 03 < 04 < 05 < 06 < 07; 02 on the day before its session; 03 in the 3 hours before its session starts; 04 from 5 minutes before to 30 minutes after the start; 05 after the session ends; 06 and 07 before the offer ends; nothing scheduled in the past |
| `--check`                       | `copy-file`: compare only                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `--fake`, `--live`, `--address` | `self-test` (above). The address must contain `+bf-e2e-`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `-h`, `--help`                  | Lists the modes, the options and the exit codes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

**Exit codes**

- `0`: finished, with nothing to fix. `config-check` also ends with 0 when the
  webinar is simply off (dormant). `check` ends with 0 whenever it ran, even
  when it lists problems: read its last line.
- `1`: something needs your attention: a problem was found, a write or a
  recorded test address was refused, settings are missing or invalid, or
  Mailchimp failed or could not be reached.
- `2`: wrong usage: an unknown mode or option, or an option without its value
  (`--allow-test-times` without the numbers of the emails it applies to).

The tool reads `E2E_FREE_USER_EMAIL` and `E2E_PREMIUM_USER_EMAIL`, when they
are present, only to refuse those test-suite fixture accounts; it never prints
them.

## 17. Test webinar — Friday 4 December 2026

The owner's test (decisions of 1 December 2026, evening): run like a real
webinar, with real emails, on Production, starting at **08:00 SAST**.

**Planned facts**

| Item                       | Value                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Event ID                   | `webinar-2026-12-04`                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Session                    | One, `main`: Friday 4 December 2026, 08:00–09:00 SAST (60 minutes); 06:00–07:00 UTC; 11:30–12:30 in India (IST). **Owner decision, 2 December 2026 (Zoom's free plan):** the test runs in the manager at 40 minutes, 08:00–08:40 (section 22.5). `event.ts`, this classic backup, still holds 60 minutes and the 60-minute words, so falling back to classic for the test first needs a small change (length 40 and the four words of 22.5) |
| Seat tag                   | `webinar-2026-12-04-0800`                                                                                                                                                                                                                                                                                                                                                                                                                   |
| No-offer tag               | `webinar-2026-12-04-no-offer`                                                                                                                                                                                                                                                                                                                                                                                                               |
| Meeting mode               | Join: one shared Zoom joining link                                                                                                                                                                                                                                                                                                                                                                                                          |
| `BF_WEBINAR_STARTS_AT`     | `2026-12-04T08:00:00+02:00`. Type it exactly so: South African time with `+02:00`, never India time or `+05:30` (section 7)                                                                                                                                                                                                                                                                                                                 |
| Words                      | All APPROVED by the owner on 1 December 2026: the facts and page words first (headline "Everyone thinks you’re fine. Are you?", host Heather Meyer), then "approve all" that evening: the offer words, the strings for every webinar and the seven emails                                                                                                                                                                                   |
| Offer                      | The Book Package (`/premium`) at its normal price, no code. The offer section of the replay page stays open until Wednesday 9 December 2026 at 23:59 SAST                                                                                                                                                                                                                                                                                   |
| `BF_WEBINAR_OFFER_ENDS_AT` | `2026-12-09T23:59:00+02:00`, added at launch (section 11, step 3) to Vercel Production and to `.env.webinar.local`, so `drafts` and `emails` produce 01–07. No `BF_WEBINAR_OFFER_CODE`, and nothing to set up in Stripe                                                                                                                                                                                                                     |
| Registrations              | Open as soon as W1 is live in Production and switched on. Friends register during Thursday 3 December                                                                                                                                                                                                                                                                                                                                       |

**The planned send times**, computed by the site's own planner (`timing.ts`)
and checked with `plan` on 1 December 2026:

| Email                      | Planned time (SAST)                                                                                   | UTC                | India (IST)                                             |
| -------------------------- | ----------------------------------------------------------------------------------------------------- | ------------------ | ------------------------------------------------------- |
| 01 You’re in               | Immediately, when `webinar-2026-12-04-0800` is first added                                            | —                  | —                                                       |
| 02 See you tomorrow        | Thursday 3 December 2026, 08:00 (**the test schedules it at 18:00 instead**: below)                   | 06:00              | 11:30 (the test's 18:00: 21:30)                         |
| 03 Starting in one hour    | Friday 4 December 2026, 07:00                                                                         | 05:00              | 10:30                                                   |
| 04 We’re live              | Friday 4 December 2026, 08:00                                                                         | 06:00              | 11:30                                                   |
| 05 Replay and offer        | Saturday 5 December 2026, 09:00, held until the replay works                                          | 07:00              | 12:30                                                   |
| 06 Your questions answered | Tuesday 8 December 2026, 09:00, scheduled at launch (H2: it waits if the replay is not live)          | 07:00              | 12:30                                                   |
| 07 Last day                | Wednesday 9 December 2026, 09:00, scheduled at launch (H2 too). The offer ends that day at 23:59 SAST | 07:00 (ends 21:59) | 12:30 (the offer ends at 03:29 on Thursday 10 December) |

Other moments: sign-ups close at 08:00 on Friday 4 December; the closed page
shows the join button until 09:00; the joining link opens Zoom until 11:00,
then the replay page.

**Recommendation for the test: email 02 at 18:00 on Thursday.** Friends
register during Thursday 3 December, so 02 at its planned 08:00 that morning
would reach almost nobody. Schedule 02 at **Thursday 3 December 2026, 18:00
SAST (16:00 UTC)** instead; it still says "tomorrow" truthfully. Schedule
everything else at its planned time, 06 and 07 included, and hold 05 as usual
(H2). Then run `launch-check --allow-test-times 02`: that flag accepts the
time you chose for 02 (it shows as a warning) and for no other email. It
still fails on the order 02 → 07, 02 not on the day before the session, 03
not in the 3 hours before the start, 04 not within 5 minutes before to 30
minutes after the start, 05 before the session ends, 06 or 07 after the offer
ends, and anything scheduled in the past. Without it, `launch-check` fails
on 02.

- Keep adding `--allow-test-times 02` to every later `check` and
  `launch-check` for this webinar, also after 02 has gone out: 02 stays a
  time you chose.
- `config-check` run after 08:00 on Thursday reports
  `02: send time has passed` and ends with exit code 1. With this
  recommendation that is expected; `launch-check --allow-test-times 02` is the
  check that counts.
- Mailchimp shows times in the account's time zone, and `check` reports which
  one it is; when it is not SAST, `check` and `launch-check` show every time
  in that zone too. If it is India, type the IST column above, not the SAST
  times: India is 3 hours 30 minutes ahead of SAST, so 18:00 SAST is 21:30
  IST.
- 18:00 is on a quarter hour, as Mailchimp requires.
- The replay: if it is not live by Monday 7 December (24 hours before 06, at
  09:00 SAST, `launch-check` starts failing on 06 and 07 without it),
  unschedule 06 and 07 (H2; section 13.1).

**Other test times (optional).** You may move other emails too, within the
rules above. In SAST, on Mailchimp's quarter hours: 02 on Thursday
3 December; 03 from 05:00 to 07:45 on Friday 4 December; 04 at 08:00, 08:15
or 08:30; 05 after 09:00 that Friday; 06 and 07 after 05 and before the
offer ends. Schedule each at your time and name each one, for example
`launch-check --allow-test-times 02,05`. Two things do not move with the
emails: the site's own moments (sign-ups closing, the joining link switching
to the replay page, the offer ending) follow the settings; and the emails'
words are written for the standard times (02 says "tomorrow"), so read each
email before you move it.

## 18. Privacy review — launch gate G3

**What the webinar collects, and where it goes**

- The form: first name, email and the chosen session (as a tag) go to
  Mailchimp, for emails 01–05 and, for non-buyers when there is an offer, 06
  and 07. The form says one thing above the button, in the owner's own words
  (12 December 2026): "You’ll also receive our occasional newsletter.
  Unsubscribe anytime." What the details are used for is on `/privacy`. Until
  W4 the form said that too, and asked for an optional last name and country.
- Zoom: the joining link hands the visitor's browser to Zoom. In registration
  mode, Zoom collects its own registration details.
- The recording (on Zoom's free plan recorded on the host's computer in
  Speaker view, and only the .mp4 uploaded, to YouTube as Unlisted; on a paid
  plan a Zoom cloud recording): the host's voice and picture only
  (active speaker; attendees stay muted and type their questions in the
  chat, which the host reads out); no chat or transcript files are saved.
  Zoom shows everyone its own recording notice. The site has its own (G3):
  in the standard email 01, "The session is recorded for the replay.
  Questions are typed in the chat and Heather reads them out, so only Heather
  appears in the replay." (it names the webinar's host). The landing page
  carried the same notice until W4.
- The replay host (YouTube, Vimeo or Zoom): a link only; the site sends it
  nothing. The video is shared by a link anyone can open from the replay
  page, with downloads off (section 13.1).
- Upstash: short-lived scrambled counts of IP addresses and email addresses,
  deleted within an hour.
- Supabase (W2, the private report): visit counts by platform, and for each
  registration a scrambled code instead of the email address, with the
  platform it came from; kept until "Start again" (section 21.1).
- Vercel: hosting, as today.

**What `/privacy` says today** (last updated 11 September 2026): the first
name and email are used to send the 7 Step Journal and the weekly note ("That
is all we use them for"); Mailchimp sends the weekly note and the Monthly
Letter; the services named are Mailchimp, Stripe, Vercel and Amazon. It
mentions no webinar emails, Zoom, replay host or Upstash.

**The owner's decision (G3), 1 December 2026**, recorded in
`docs/PROJECT-STATUS.md`: the Privacy page additions (on the W2 branch); the
form line "the replay and up to three emails about an offer for attendees";
one neutral confirmation for every sign-up, which never reveals an earlier
registration; and the recording notice on the landing page and in email 01
(above). The questions the gate covers stay the same for every webinar:
whether and how `/privacy` describes the webinar, whether the change is
important enough to tell subscribers by email (as the privacy page promises
for important changes), the "Last updated" date, and how registrants learn
that the session is recorded. A change to any of them is a new decision,
recorded with its date. W1 changes `/privacy` only with wording the owner has
approved. An existing automated check pins the current "Last updated" line
and is updated in the same approved change.

Recorded separately, outside W1: the privacy page says "We do not use an
analytics tool", while Vercel Analytics runs on every page, the webinar pages
included.

**With W2** (wording approved by the owner on 1 December 2026), `/privacy`
reads "Last updated: 2 December 2026" and adds: the webinar emails; "How
people find our webinars" (each visit is counted with the platform the link
came from, and a saved seat is recorded "under a scrambled code instead of
your email address"); Supabase, Upstash and Zoom in the list of services; two
retention lines, "Webinar sign-ups: until you unsubscribe." and "Webinar visit
counts: until we clear them before a new webinar."; and, in place of the
analytics sentence above, "We use Vercel Web Analytics to count page visits."

**W4 leaves `/privacy` as it is** (the owner's decision, 13 December 2026). It
still names the last name and the country "if you give them"; the form no longer
asks for either.

## 19. Known gaps

1. **One record of registrations.** Mailchimp is the only record of who
   signed up; the site keeps no copy. If a contact is deleted in Mailchimp,
   that sign-up is gone. W2 does not change this: the report stores counts
   and scrambled codes, never a name or an email address, so it cannot say
   who registered (section 21.1). PENDING the owner's acceptance.
2. **The `webinar` tag is never removed** (decision A9). Someone whose webinar
   sign-up put them on the list keeps `webinar` even if they later ask for the
   7 Step Journal, take the Full Assessment or buy. Those add `newsletter`,
   `full-assessment` or `premium`, and under gate G2 such a contact receives
   broad sends again.
3. **Mailchimp schedules only on quarter hours** (:00, :15, :30, :45). That is
   why the site refuses a start that is not on a quarter hour, and why every
   planned send time is on one.
4. **The emails carry the date.** The date, time, offer deadline and code are
   written into each email when `emails` renders it. After a change, render
   the emails again, paste them again (journey 01 too) and reschedule.
5. **The tool cannot see journey 01.** You check its email by eye and in the
   rehearsal.
6. **A success screen does not prove an email arrived.** Only a real inbox
   (section 12) does.
7. **Buyers who paid with a different address** stay out of 06 and 07 only if
   you add the no-offer tag (section 13.2).
8. **Several sessions** need a journey 01 per session, 02–04 per session, and
   one "registered" and one non-buyer segment per session (section 3).
9. **Mailchimp's per-address restriction** can briefly refuse a particular
   address (seen on 11 September 2026). The visitor sees a clear message, and
   no seat is saved for that address until it lifts.
10. **The date and time are fixed in `event.ts`.** The site refuses a start
    setting that does not match them (section 7), and the seat tag carries the
    time. Moving the webinar after people have registered would leave them
    without the later emails, so decide the date and time before you switch
    on.
11. **Nothing checks Zoom for you.** The site checks only that the meeting
    address is a Zoom joining link that suits the meeting mode. The meeting's
    safety and recording settings (section 11) are checked by eye, and the
    switch-on check and the rehearsal confirm that the joining link reaches
    this webinar's meeting.

## 20. Where things live

- The webinar's facts and words: `src/lib/webinar-campaign/event.ts`. The rules
  for every webinar (tag names, setting names, retired tags, allowed hosts,
  countries): `src/lib/webinar-campaign/campaign.ts`. Strings for every
  webinar: `src/lib/webinar-campaign/copy.ts`.
- The copy file (both mirrored; its first paragraph says what is approved):
  `docs/content/page-copy/webinar-campaign.md`.
- The email templates: `docs/content/webinar-emails/`. Rendered emails:
  `qa-evidence/webinar-emails/<event ID>/` (never committed).
- The operations tool: `scripts/webinar-campaign.mjs`. Its test-address
  records: `qa-evidence/webinar-campaign/runs.json` (never committed).
- The `/webinar` skill: `.claude/skills/webinar/SKILL.md`.
- The Mailchimp playbook: `docs/mailchimp-automations.md` ("New-event
  procedure — W1 campaign").
- Environments and proofs: `docs/ENVIRONMENT-PARITY.md`. Architecture:
  `docs/TECH-ARCHITECTURE.md`.
- Rollback: `docs/ROLLBACK.md`. Handling settings safely:
  `docs/ENV-VARS-SAFETY.md`.
- The private report (W2): section 21.11.

## 21. The private report (W2)

The report shows the BF team, privately, how many people opened the webinar
page from each platform, how many of them saved a seat, and the conversion.
It is at `https://www.bouncing-forward.com/report`: behind its own password,
hidden from search engines, never cached, and outside the menus and the
sitemap. It always shows the webinar whose event ID is in `event.ts`, and no
other. Built in sprint W2 (`docs/sprint-prompts/W2-webinar-report.md`).

Until its settings are in Vercel (21.3), nothing is counted and `/report`
says "The report is switched off." The landing page, the form and the emails
work exactly the same whether the report is on, off or broken: a sign-up
never gets a different answer because of it, and never waits more than about
two seconds for it.

### 21.1 What it counts, and what it never stores

- **Visits.** A visit is one browser tab opening the webinar page while
  registration is open and counting is switched on. Reloading, going back or
  moving around the site in the same tab never counts again; a new tab counts
  once more. Not counted: search robots, link previews (the card a chat app or
  LinkedIn shows when a link is pasted), automated test browsers, and pages a
  browser loads in advance that the person never opens. From the last
  session's start, when registration closes, no visit counts.
- **Registered.** Each person counts once per webinar, in the row of the first
  link they registered from (the tab remembers which link it came from).
  Registering again, from the same link or another, changes nothing. A
  sign-up counts once the site accepts it, even when Mailchimp cannot email
  the address; refused or failed sign-ups never count. Test addresses
  (containing `+bf-e2e-`, such as your rehearsal address) are never counted.
- **Never stored:** names, email addresses, IP addresses, page addresses, the
  page someone came from, browser or device details, or anything about
  payments. Only the platform's short name (such as `linkedin`) leaves the
  visitor's browser. A registration is stored under a scrambled code that the
  server makes from the event ID and the email address with
  `BF_REPORT_SECRET`; the database never sees the address. With that secret,
  though, someone could test whether a given address registered, so keep it
  secret (21.3).
- **Where:** the site's Supabase database (Production: the PROD project; a
  Preview: the TEST project), in two tables made by the database change
  `003_webinar_report` (21.4). Only the site's server can reach them.
- **How long:** until "Start again" (21.7). Nothing expires by itself.
  `/privacy` promises "Webinar visit counts: until we clear them before a new
  webinar."; the operating rule in 21.7 keeps that true.
- **What it is not:** a list of people. The report never names anyone, and
  Mailchimp stays the only record of who registered (section 19, gap 1).

### 21.2 The seven tracked links

A tracked link is the webinar page's address with two labels added after the
`?`. Every tracked link opens the same page; the labels only tell the report
which row to count the visit in. The report lists all seven under "Your
tracked links", each with a **Copy link** button.

| Row on the report        | Use it for                                                                                         | The link                                                                               |
| ------------------------ | -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| LinkedIn                 | Posts, comments and messages on LinkedIn; the link on a LinkedIn profile                           | `https://www.bouncing-forward.com/conversation?utm_source=linkedin&utm_medium=social`  |
| Instagram                | The bio link, a story's link sticker, messages                                                     | `https://www.bouncing-forward.com/conversation?utm_source=instagram&utm_medium=social` |
| Facebook                 | Posts, groups, Messenger                                                                           | `https://www.bouncing-forward.com/conversation?utm_source=facebook&utm_medium=social`  |
| WhatsApp                 | Messages, groups, status updates                                                                   | `https://www.bouncing-forward.com/conversation?utm_source=whatsapp&utm_medium=social`  |
| Email newsletter         | BF's own emails that announce the webinar: the weekly note, the Monthly Letter, a one-off email    | `https://www.bouncing-forward.com/conversation?utm_source=newsletter&utm_medium=email` |
| Instagram & Facebook ads | The website address of a paid ad in Meta Ads Manager                                               | `https://www.bouncing-forward.com/conversation?utm_source=meta&utm_medium=paid`        |
| LinkedIn ads             | The destination address of a paid ad in LinkedIn Campaign Manager                                  | `https://www.bouncing-forward.com/conversation?utm_source=linkedin&utm_medium=paid`    |
| Other / unknown          | Everything else, with no link of its own: the plain address, a link typed by hand, another website | `https://www.bouncing-forward.com/conversation`                                        |

- **One link per platform**, so each visit lands in the right row. Copy it
  from the report or from this table exactly as it is. Capitals and stray
  spaces do not matter, but any other name after `utm_source=` counts as
  "Other / unknown".
- **Ads:** paste the whole tracked link as the ad's address. Extra labels that
  ad platforms add (such as `fbclid`) are ignored.
- **The plain address still counts.** A visit without a tracked link that
  comes from LinkedIn, Instagram or Facebook is often still credited to that
  platform, from where the browser says it came from; anything else lands in
  "Other / unknown".
- A link shortener or a QR code is fine, as long as it leads to the whole
  tracked link.
- **Check the addresses on the report before you share them:** in Production
  they start with `https://www.bouncing-forward.com/conversation`. If they
  start with anything else, the site's `NEXT_PUBLIC_SITE_URL` setting is
  wrong: share nothing, and ask Claude.
- **Try a link yourself** (with counting on and the page open): open it in a
  new tab on your phone, then refresh the report. That row's Visits goes up by
  one; reloading the same tab adds nothing.

### 21.3 The settings

The values live only in Vercel, like the webinar's settings (section 7).

| Setting                                              | What it is                                                                                      | What the site checks                                                                                                                                                | Mark Sensitive |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| `BF_REPORT_PASSWORD`                                 | The password the BF team types to open the report                                               | 12 to 256 characters (spaces at either end are ignored), no control characters. A phrase of four or five unrelated words is long enough and easy to type on a phone | Yes            |
| `BF_REPORT_SECRET`                                   | The key behind the scrambled codes and the sign-in. Nobody ever types it                        | 40 to 1,024 plain keyboard characters (letters, digits, punctuation), no spaces. Create it as shown below                                                           | Yes            |
| `BF_REPORT_COLLECT`                                  | The counting switch                                                                             | `on` (in any capitals) switches counting on; anything else, or nothing, leaves it off                                                                               | No             |
| `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SECRET_KEY`    | The site's existing database settings (accounts and the Book Package already use them)          | As today. Both must belong to the same Supabase project: in Production, PROD, which needs the database change first (21.4)                                          | Already set    |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | The existing rate-limit database (section 6). It also limits report sign-ins and counted visits | As in section 7                                                                                                                                                     | Already set    |

- The report opens only when the password, the secret and the two database
  settings are all usable. Counting runs only when `BF_REPORT_COLLECT` is `on`
  and the secret and the database settings are usable. A missing or weak
  value only switches the report or the counting off; nothing else on the site
  changes. Vercel's log names the setting and its rule, never a value.
- Without the rate-limit database, the report's sign-in says it cannot check
  the password, and visits are not counted. Each counted visit uses about 6
  Upstash commands, well within the free plan's 500,000 a month.

**Create the secret** (once for Production; a Preview rehearsal gets its own).
On your computer, in PowerShell:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

It prints one line of 43 random letters, digits, `-` and `_`. Copy it straight
into Vercel as the value of `BF_REPORT_SECRET`, mark it Sensitive, then close
the window. Never paste it into a chat, an email or a file.

**Changing them later.** A new password or a new secret signs everyone out
(after the redeploy). A new secret also restarts the "each person once"
memory: someone who registered before the change and registers again
afterwards counts twice. So change the password whenever someone should lose
access, and the secret only if it may have leaked.

**Where each value goes**

| Setting                                  | Local (a developer's computer) | Preview: a rehearsal only, on one branch only | Production                                 |
| ---------------------------------------- | ------------------------------ | --------------------------------------------- | ------------------------------------------ |
| `BF_REPORT_PASSWORD`, `BF_REPORT_SECRET` | Not set                        | Their own values, never Production's          | Once the database change is in PROD (21.4) |
| `BF_REPORT_COLLECT`                      | Not set                        | `on` for the rehearsal; delete it afterwards  | `on`, added last                           |

A Preview's database is the TEST project, where the database change is
already applied, so a rehearsal never touches Production's numbers.

**In Production, in this order:** (1) the database change in PROD (21.4);
(2) `BF_REPORT_SECRET` and `BF_REPORT_PASSWORD`; (3) `BF_REPORT_COLLECT` =
`on`, last; (4) Redeploy; (5) sign in (21.5): the report shows the webinar's
headline and says counting is switched on. Do this before you switch the
webinar on (section 11, step 3), so visits count from the first minute.

### 21.4 The database change in PROD (once)

The report keeps its numbers in two new tables, created by
`supabase/sql/003_webinar_report.up.sql`. It is already in the **TEST**
database: you applied it on 1 December 2026 and all 37 checks passed
(`docs/test-reports/2026-12-01-w2-test-sql-proof.md`). **PROD** needs it once,
by hand, before counting or the report is switched on there. Only a person
does this: Claude never writes to the Production database. It can happen
before or after W2 is merged.

1. On GitHub, open `supabase/sql/003_webinar_report.up.sql` (on `main` once W2
   is merged) → **Raw** → select everything → copy.
2. In Supabase, open the **PROD** project: its address contains
   `ilnoazendkckzhbuzias` (TEST's contains `hmcojplrqoqhyigvtgyp`). Check this
   before you go on.
3. **SQL Editor** → a new query → paste the whole file → **Run**, once. It
   should report success, with no rows returned. The file is one transaction:
   if anything fails, nothing is applied. Stop there and ask Claude, with the
   message. Never run it a second time (a second run fails and changes
   nothing).
4. Check it, still in PROD, with `supabase/sql/README.md`, "Verifying 003
   after apply":
   - the read-only checks at the end: the first returns **no rows**; the
     second shows both tables with `rls_enabled` true and `policies` 0; the
     third lists the same policies as before (on BF, only "own entitlements
     readable" on `entitlements`);
   - the denial lines, one line at a time: each must fail with "permission
     denied";
   - **never the `service_role` block in PROD**: it writes, and it is for TEST
     only.
5. Tell Claude the date, so it records "applied and verified" in
   `docs/database-changes/W2-webinar-report.md` and `docs/PROJECT-STATUS.md`
   (a small pull request).
6. Then add the settings (21.3).

If counting were switched on in Production without this change, nothing would
break: visits would simply not be counted, sign-ups would work exactly as
before, and the report would say "We couldn't load the numbers just now."
Undoing the change (`003_webinar_report.down.sql`) destroys every number and
is only for an approved recovery (`docs/database-changes/W2-webinar-report.md`).

### 21.5 Signing in

1. Open `https://www.bouncing-forward.com/report`, on a phone or a computer.
2. Under "Sign in to see the report", type the report password → **Sign in**.
3. You stay signed in on that browser for 8 hours. **Sign out**, at the bottom
   of the report, ends it at once ("You've signed out.").

- Only the password opens the report: a BF account, the Book Package or
  knowing the address is not enough.
- Attempts are limited, right or wrong: 10 per internet connection in 15
  minutes (sign-in and "Start again" together), and 60 for everyone together.
  Past that the page says "Too many attempts. Wait 15 minutes, then try
  again." (21.9).

### 21.6 Reading the report

From the top:

1. **The headline** of the webinar (from `event.ts`) and, while the webinar's
   settings are in Vercel, its date and time in SAST. Check that it is the
   webinar you expect.
2. **The counting line**, right under it:
   - "Counting is switched on: new visits and registrations are recorded while
     registration is open." All is well. Even so, the numbers move only while
     the page is open: before it is switched on, and once registration
     closes, they stand still.
   - "Counting is off: nothing new is being recorded. Set BF_REPORT_COLLECT to
     on in Vercel, then redeploy, to start." The numbers are frozen, so zeroes
     or unchanged numbers do not mean that nobody came. Do what it says.
   - Both lines are new wording that awaits your approval (21.10).
3. **Three numbers** for the whole webinar: **Visits**, **Registered** and
   **Conversion**.
4. **By platform**: the eight rows, always in this order (LinkedIn,
   Instagram, Facebook, WhatsApp, Email newsletter, Instagram & Facebook ads,
   LinkedIn ads, Other / unknown), each with its Visits, Registered and
   Conversion, then a **Total** row. The Total adds up the rows and matches
   the three numbers above.
5. **Your tracked links** (21.2).
6. **Start again for a new webinar** (21.7), **Sign out**, and in small print
   "Data from …": the database the numbers came from. On the live site it
   reads `ilnoazendkckzhbuzias.supabase.co` (PROD); the TEST address there
   would mean Production's database settings are wrong.

How to read the numbers:

- **Conversion** is Registered ÷ Visits, as a whole percentage. "—" means
  there are no visits yet. The Total's conversion comes from the totals, never
  from an average of the rows.
- It can go **over 100%**: a registration can arrive without a counted visit,
  for example from a browser that blocks counting. The report says so under
  the table.
- **Visits are tabs, not people**: one person may visit in several tabs or on
  several devices. **Registered counts people**, each once, in the row of the
  first link they registered from.
- **Compared with Mailchimp**, whose `<event ID>: registered` segment is the
  record of who registered, Registered can differ a little: it leaves out test
  addresses, it includes sign-ups that Mailchimp cannot email, and it misses
  sign-ups made while counting was off or while the database did not answer.
- Your own visits count like anyone's (once per tab); your rehearsal sign-up
  with a `+bf-e2e-` address does not count as a registration.
- If the numbers cannot be read, the report says "We couldn't load the
  numbers just now." and shows no numbers at all, never zeroes in their place
  (21.9).

### 21.7 Start again, and the operating rule

> **The operating rule.** Before you prepare a NEW webinar (a new event ID in
> `event.ts`), open `/report`, take a screenshot of the numbers, and use
> "Start again" while the old webinar is still the current one.

Why: the report only ever shows, and clears, the webinar whose event ID is in
`event.ts`. Once a new event ID is live, the old webinar's numbers stay in the
database, out of the report's reach. Removing them then needs a separately
approved change by a person in the PROD SQL Editor
(`docs/database-changes/W2-webinar-report.md`), and `/privacy` promises they
are cleared before a new webinar. The wrap-up does this (section 13.3, step
4), and the `/webinar` skill asks for it as the first step of mode "new"
(section 5).

When: after the webinar has taken place (registration has closed, so nothing
new arrives) and before the new `event.ts` is merged. Normally at the wrap-up.

1. Sign in to `/report` and **take a screenshot** of the whole report: the
   headline, the counting line, the three numbers and all eight rows (on a
   phone, two screenshots if needed). Keep it with the webinar's records: once
   the numbers are cleared, it is the only record of them.
2. Click **Start again for a new webinar**. The page says exactly what will be
   deleted, for example "The 120 visits and 9 registrations recorded for “…”
   will be permanently deleted.", and that Mailchimp, the webinar emails and
   everyone's saved seats are not touched.
3. Tick **Yes, delete these numbers**, type the report password again under
   "Retype the report password", and click **Delete and start again**. (**Keep
   the numbers** goes back without deleting anything.)
4. Back on the report: "The numbers were cleared. New visits and registrations
   will appear here." Every row shows 0, and Conversion shows "—".

- Only this webinar's numbers are deleted; another webinar's are never
  touched, and neither are Mailchimp, the emails, the tags, the seats or
  anyone's account.
- It is permanent: there is no undo. Only a database backup taken before it
  could bring the numbers back, and restoring one would rewind every other
  table too.

If the page refuses, it stays on "Start again" with a red notice:

| Notice                                                                                                     | What happened                                                                                                                                 | What to do                                                                                                       |
| ---------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| "The numbers changed after this page opened. Go back to the report, check them, then try again."           | A visit or a registration arrived, or someone else cleared the numbers, after you opened the page. It never deletes numbers you have not seen | Go back to the report, take a new screenshot, and start again                                                    |
| "That password didn't work."                                                                               | The retyped password was wrong                                                                                                                | Type it again                                                                                                    |
| "Tick the box to confirm."                                                                                 | The box was not ticked                                                                                                                        | Tick it                                                                                                          |
| "We couldn't confirm the reset: the database didn't answer. Reload the report to see the current numbers." | The database did not answer in time                                                                                                           | Reload `/report`: zeroes mean it worked; the old numbers mean nothing was deleted, so try again in a few minutes |

The sign-in notices ("Your session ended. Sign in again.", "Too many
attempts…") can appear here too: section 21.9.

### 21.8 Switching it off

- **Stop counting:** delete `BF_REPORT_COLLECT` (or set it to `off`) →
  Redeploy. The report still opens, shows the numbers so far, and says
  counting is off.
- **Close the report:** delete `BF_REPORT_PASSWORD` → Redeploy. `/report` then
  says "The report is switched off." without reading anything.
- Neither touches the webinar page, the sign-ups or the emails. The numbers
  stay in the database until "Start again"; rolling the website back does not
  delete them either.

### 21.9 Troubleshooting

| What you see                                                           | What it means                                                                                                                                                                                                                                                                                                                                                                      | What to do                                                                                                                           |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| "The report is switched off."                                          | A report setting is missing or too weak: `BF_REPORT_PASSWORD` (at least 12 characters), `BF_REPORT_SECRET` (at least 40 characters, no spaces), `NEXT_PUBLIC_SUPABASE_URL` or `SUPABASE_SECRET_KEY`; or the settings were added without a redeploy. Nothing was read. Vercel's log names the setting and its rule, never the value: `[report] not available: …`                    | Check those four settings in Vercel Production (21.3), fix the one named, Redeploy                                                   |
| "We couldn't load the numbers just now." after signing in              | The database did not answer usefully, so the report shows no numbers rather than wrong zeroes. In Production, most likely the database change is not in PROD yet (21.4). Otherwise the two database settings belong to different projects, or Supabase was briefly unreachable. The log line `[report] read counts failed: …` gives an HTTP status or an error type, never a value | Refresh in a minute. If it stays, check that 21.4 was done in the PROD project, then ask Claude (`/handle-error`) with that log line |
| "Too many attempts. Wait 15 minutes, then try again."                  | More than 10 sign-in or "Start again" attempts from your internet connection in 15 minutes, or more than 60 from everyone together                                                                                                                                                                                                                                                 | Wait 15 minutes. If it happens when you have not been trying, someone may be guessing: change `BF_REPORT_PASSWORD` and Redeploy      |
| "We couldn't check the password just now. Try again in a few minutes." | The rate-limit database (Upstash) is missing, archived or not answering; the sign-in refuses rather than run without its limit                                                                                                                                                                                                                                                     | Check the Upstash console (section 6), then try again                                                                                |
| "Your session ended. Sign in again."                                   | 8 hours have passed, or the password or the secret changed                                                                                                                                                                                                                                                                                                                         | Sign in again                                                                                                                        |
| Counting is off when you expected it on                                | `BF_REPORT_COLLECT` is not `on` in Vercel Production, or there was no redeploy since it was set                                                                                                                                                                                                                                                                                    | Set it to `on`, Redeploy                                                                                                             |
| Counting is on, but Visits stay at 0                                   | The page is not open (switched off, not switched on yet, or registration has closed); the visits so far came from robots or test browsers; or the rate-limit database is not answering (the form then refuses sign-ups too)                                                                                                                                                        | Open a tracked link in a new tab on your phone (21.2): Visits should go up by one. If not, ask Claude (`/handle-error`)              |
| The tracked links do not start with `https://www.bouncing-forward.com` | The site's `NEXT_PUBLIC_SITE_URL` setting is wrong                                                                                                                                                                                                                                                                                                                                 | Share nothing; ask Claude                                                                                                            |

### 21.10 Words awaiting your approval

You approved the report's words on 1 December 2026 ("approve all"). After the
review, four of them were changed on 2 December 2026 for accuracy and are
**PROPOSED** until you approve them; the report already shows them:

- `counting.on` and `counting.off`, the two counting lines (21.6): new, so the
  report says whether counting is switched on;
- `loadFailed.body`: "Refresh the page in a minute.";
- `startAgainNotices.failed`: "We couldn't confirm the reset: the database
  didn't answer. Reload the report to see the current numbers."

The last two no longer claim what the site cannot know ("Nothing has been
lost", "Nothing was deleted"). All four are in
`docs/content/page-copy/webinar-report.md`. Tell Claude "approved", or what to
change: it updates the copy file and the code together.

### 21.11 Where the report lives

- The pages and their form handlers: `src/app/report/` (`page.tsx`,
  `start-again/`, `login/`, `logout/`, `reset/`). The visit counter:
  `src/app/conversation/arrival-counter.tsx`, which sends to
  `src/app/api/conversation/arrival/route.ts`.
- The rules, in `src/lib/webinar-campaign/`: `attribution.ts` (the eight
  rows, the seven tracked links, the robot list and the test-address rule),
  `arrival-tab.ts` (one visit per tab), `arrival.ts` (the visit endpoint),
  `report-settings.ts`, `report-crypto.ts` (the scrambled codes and the
  sessions), `report-store.ts` (the only code that talks to the report's
  tables), `report-hook.ts` (the sign-up hook), `report-handlers.ts`,
  `report-view.ts` and `report-copy.ts`; the limits in `throttling.ts`.
- The words: `docs/content/page-copy/webinar-report.md`, mirrored by
  `report-copy.ts` (the unit tests fail if the two differ).
- The database change: `supabase/sql/003_webinar_report.up.sql` and
  `.down.sql`; its checks in `supabase/sql/README.md`; its record in
  `docs/database-changes/W2-webinar-report.md`.
- Feature lines WB-017 to WB-024: `docs/FEATURE-LIST.md`, section H. Unit
  tests: `tests/unit/webinar-report.test.mjs`.
- Evidence: `docs/test-reports/2026-12-01-w2-test-sql-proof.md` and
  `docs/test-reports/2026-12-02-w2-candidate.md`.

## 22. The Webinar Manager (W3)

One private page, **`/report/webinar`**, where you run each webinar without
code changes, sprints or redeploys: its details, NEW words each time, a
preview, publishing (your approval), the Mailchimp emails 02 to 07, starting
the next webinar, and clearing an earlier webinar's report numbers. Built in
sprint W3 (`docs/sprint-prompts/W3-webinar-manager.md`), stacked on W2.

### 22.1 Two modes

| Mode                                            | Where the live webinar comes from                                            | How you run it                                                                                                    |
| ----------------------------------------------- | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| **Manager** (`BF_WEBINAR_MANAGER` = `on`)       | The webinar you last published on the page, read from the database (SQL 004) | This section. Every `BF_WEBINAR_*` setting in Vercel is ignored                                                   |
| **Classic** (`BF_WEBINAR_MANAGER` unset or off) | `event.ts` and the `BF_WEBINAR_*` settings, exactly as in sections 5 to 17   | Sections 5 to 17 and the operations tool. This is the backup: switching back is one setting and a redeploy (22.8) |

In manager mode, do not run the operations tool's `setup` or `drafts` for a
manager webinar: the page prepares and schedules its emails. The page never
sends an email itself; Mailchimp sends each scheduled campaign at its time.

### 22.2 Switch it on (once, on Production)

1. **Database:** in the PROD project's SQL Editor, apply
   `supabase/sql/003_webinar_report.up.sql` (if not done yet; section 21.4),
   then `supabase/sql/004_webinar_manager.up.sql`, each whole file in one run.
   Then ask Claude to verify both read-only (it runs the README's checks
   through the read-only production connection).
2. **Upstash:** the one database (section 6), if not created yet.
3. **Vercel → Production settings:** `UPSTASH_REDIS_REST_URL` and
   `UPSTASH_REDIS_REST_TOKEN` (section 6); `BF_REPORT_PASSWORD` and
   `BF_REPORT_SECRET` (section 21.3); `BF_REPORT_COLLECT` = `on` (to count
   visits and registrations); and **`BF_WEBINAR_MANAGER` = `on`**. Do not add
   `BF_MANAGER_MAILCHIMP` to Production: Production may always use Mailchimp.
4. **Redeploy** Production (a changed setting does nothing until then).
5. Open `/report`, sign in, then **Manage the webinar →**. The page says
   "The site is using this manager". Until you publish a webinar there, every
   webinar address answers "not found".

### 22.3 The page, section by section

1. **Status:** which webinar is live, your webinars (newest first; open an
   older one to look at it), and **Switch the webinar page off**.
2. **Details:** the date (it names the webinar, so it never changes), the
   start time in SAST (locked once Mailchimp is prepared), the length, the
   Zoom joining link (visitors never see it; its box stays empty, even for
   you, because the link may carry the passcode: leave it empty to keep the
   saved link, or paste a new joining link to replace it), the replay link,
   the offer's
   end (in SAST, with the same moment in GMT under the box) and promo code
   (letters, digits and dashes, up to 50, such as `BF-Webinar`), and your own
   times for emails 02, 05, 06 and 07 (22.5).
3. **Words and emails:** the words on the webinar page and in the offer, with
   a character counter under each box, then your own HTML and subject for any
   of the seven emails (22.12). The headline, the host's name, the form's
   heading and its button are needed, and the offer's words while an offer end
   is set. Every box marked "(optional)" can stay empty: the page then leaves
   that line or section out.
4. **Save, preview and publish:** **Save draft** → **Preview the saved
   draft** (the page and all seven emails, built from what you saved) → tick
   "I've checked the preview" → **Publish**. The site shows it within 30
   seconds. Publishing is your approval of the words.
   - **Nothing is live, or in Mailchimp, before it is saved and published.**
     While something you typed or a file you chose isn't saved, the page says
     "You have changes that aren't saved yet.", **Publish**, **Prepare** and
     **Schedule** wait, and leaving the page asks first.
   - **A save that finds a mistake saves nothing.** It marks every wrong box in
     red, opens the emails that need fixing and takes you to the first one.
   - **After publishing, read the answer.** It says what this publish leaves to
     do in Mailchimp: a new email 01 or a new trigger tag for its flow, the
     emails whose words or time changed, 06 and 07 to unschedule when you took
     the offer away, and **Schedule the emails** once the replay link is in.
     (Until the first Prepare it names only email 01, because the other six
     aren't in Mailchimp yet.) It knows this one publish only, so once Mailchimp
     is prepared it ends by sending you to **Check Mailchimp**, which names each
     of emails 02 to 07 that still has older words or another time. It can't see
     email 01's flow: compare that one with the Email 01 box yourself.
5. **Mailchimp:** **Prepare the emails** (creates or updates 02 to 07 as
   unsent drafts; locks the start time), **Schedule the emails**, **Check
   Mailchimp** (changes nothing), **Unschedule** chosen emails, and the
   **Email 01** box (a flow you set up by hand for each webinar, with its
   HTML download, subject, trigger tag and five steps).
6. **Start a new webinar:** date, start time and Zoom link; the words are
   copied from the last saved draft of the webinar you are on. **Clear the previous webinar's
   numbers** sits with it.
7. **Report:** the link to `/report`.

### 22.4 Every webinar, in order

1. **Zoom:** create the meeting with the settings in section 11 ("Zoom
   settings for a public joining link"), recording the speaker only, as the
   standard email 01 says (an email 01 of your own should say it too: 22.12).
   On the free plan: 40 minutes, recorded on the host's computer. Check that
   Upstash is still active (section 6).
2. **Section 6, Start a new webinar:** the date, the start time (SAST) and
   the Zoom joining link (leave its box empty to keep the last webinar's
   link) → **Create the new webinar** → **Open it**. (While
   the manager is still empty, **Get started → Bring in the current
   webinar** does the same with the date and time taken from the site: paste
   the Zoom link in its box first, because Production has none yet.)
3. **Section 2, Details:** the length, the offer's end (and code, if any),
   and your own email times only if you need them (22.5). **Save draft.**
   The time boxes step in quarter hours with the arrow keys, so type a
   deadline like 23:59 (on a box that shows AM/PM, 11:59 PM). A date-and-time
   box needs both its parts: with one of them missing, nothing is saved and the
   browser says what to fill in. After saving, check the emails' times in the
   preview ("Sends:").
4. **Section 3, Words and emails:** the NEW words for this webinar, then the
   HTML of each email you wrote for it (22.12). **Save draft.**
5. **Preview the saved draft:** read the page and all seven emails, on a
   phone too. Check the dates and times in your own emails with care: they go
   out exactly as written. Fix and save until it is right.
6. **Email 01 in Mailchimp (by hand):** follow the five steps in the Email 01
   box: a NEW flow, trigger "Tag added" with the tag shown, the downloaded
   HTML (your own, when you gave email 01 one), the subject shown, contacts
   enter once, **turned on**. Pause the last webinar's flow. It must be on
   before you publish. **If this webinar already has its flow, keep that one:**
   replace its email's HTML and subject line, and make sure it is on again.
   Never make a second flow on the same tag, or people get email 01 twice.
7. **Section 4, tick and Publish.** The page is live within 30 seconds and
   registrations open. If another webinar was live, this one replaces it at
   once, its replay page included: so wait until the previous webinar's last
   emails have gone out, its offer has ended, and people have had a few days to
   watch the replay.
   Then **register once with an address of your own that hasn't registered for
   this webinar yet:** email 01 must arrive, once. (Put `+bf-e2e-` and a new
   number in the address each time, such as `you+bf-e2e-1@gmail.com`: the report
   doesn't count it, and a second sign-up with the same address starts no second
   email 01.)
8. **Section 5, Prepare the emails**, read the answer, then **Schedule the
   emails.** 02, 03 and 04 are scheduled; 05 waits for the replay link; 06 and
   07 wait for 05. Then **Check Mailchimp**: the table's last column shows
   each email's state ("Scheduled for …"). The other buttons answer in lines
   only: after any of them, and after a publish, the column says "Not checked
   yet" until you press Check Mailchimp again. Mailchimp's own screens show
   the account's time zone (New York): 05 at 11:00 SAST appears there as
   4:00 AM. That is the same moment: never retype a time in Mailchimp.
9. **Share the tracked links** (section 21.2) and watch `/report`.
10. **After the webinar:** upload the recording (free plan: the .mp4 to
    YouTube as Unlisted) and paste its link in Details → **Save draft** →
    **Publish** → **Prepare the emails** (it refreshes only the unsent drafts;
    02 to 04, already scheduled or sent, are left alone) → **Schedule the
    emails**. 05 goes at its time if you click Schedule at least 5 minutes
    before it; otherwise at the first quarter hour at least 15 minutes after
    your click. Then 06 and 07 at theirs; one that 05's new time would
    overtake is held, with a line saying so (22.9).
    **The day before 06, and again before 07: the buyer check,** section 13.2,
    steps 1 to 3. Someone who bought with another email address than they
    registered with would otherwise still get the two offer emails.
11. **Afterwards:** keep the report until you no longer need its numbers.
    When you start the next webinar, **Clear the previous webinar's numbers**
    (take a screenshot first if you want to keep them).

### 22.5 Email send times

Leave a time empty and the email goes at its planned time. The one exception
is an offer that ends early: when an empty email's planned time would fall at
or after the offer's end, or out of order, the page asks for a time on save
and names the field.

| Email                       | Planned time (SAST)                                                                                                            | Your own time allowed?                                           |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------- |
| 01 You're in                | Straight away (the flow)                                                                                                       | —                                                                |
| 02 See you tomorrow         | 24 hours before the start                                                                                                      | Yes: on the day before the webinar, before 03                    |
| 03 We start in one hour     | 1 hour before the start                                                                                                        | No: its words say "in one hour"                                  |
| 04 We're live — join now    | At the start                                                                                                                   | No: its words say "live now"                                     |
| 05 Your replay is ready     | 09:00 the day after; waits for the replay link                                                                                 | Yes: after the webinar ends (and, with an offer, before it ends) |
| 06 Your questions, answered | 09:00 four days after (only with an offer)                                                                                     | Yes: after 05, before the offer ends                             |
| 07 One last note            | The last 09:00 before the offer ends (only with an offer): on its last day, or the day before when it ends at 09:00 or earlier | Yes: after 06, before the offer ends                             |

Times are chosen in the page's date-and-time boxes (SAST, on a quarter hour:
Mailchimp's rule; stored as `YYYY-MM-DDTHH:MM`). The page checks every rule
when you save and names the field to fix. The table in section 5 shows each
email's planned time in SAST and IST.

**The test webinar's compressed schedule (owner, 2 December 2026):** where
the real schedule has a day's gap, the test uses an hour or two. The session
runs **40 minutes**, 08:00–08:40, the limit of Zoom's free plan (section 11):
set the length to 40 and keep the page's words to 40 minutes.

| Email | Test time (SAST)          | IST   | What to choose (or leave empty) |
| ----- | ------------------------- | ----- | ------------------------------- |
| 02    | Thursday 3 December 18:00 | 21:30 | 3 December 2026, 18:00          |
| 03    | Friday 4 December 07:00   | 10:30 | empty (planned)                 |
| 04    | Friday 4 December 08:00   | 11:30 | empty (planned)                 |
| 05    | Friday 4 December 11:00   | 14:30 | 4 December 2026, 11:00          |
| 06    | Friday 4 December 13:00   | 16:30 | 4 December 2026, 13:00          |
| 07    | Friday 4 December 15:00   | 18:30 | 4 December 2026, 15:00          |

**Email 01 for the test:** its flow ("BF Webinar 4 Dec - Test Webinar") was
built on 2 December from the 60-minute version. After setting the length to
40 and saving, download email 01 from the manager's Email 01 box and replace
the flow email's content with it (pause the flow first if Mailchimp asks),
then make sure the flow is on. Keep that one flow; never a second one on the
same tag. On the free plan the 40 minutes count from when the host starts the
meeting, so start it at 07:58, not earlier.

The replay link (the recording uploaded to YouTube as Unlisted) must be in,
published and the emails prepared and scheduled before 10:55 SAST for 05 to
go at 11:00. The joining link switches to the replay page at 10:40 (two hours
after the planned end), just before 05 arrives. The site's own moments
(registration closing at 08:00, the joining link switching at 10:40, the offer
ending on Wednesday 9 December at 23:59) do not move with the emails.

### 22.6 Changing things after publishing

- **Words, links, offer, email times, your own emails:** change them in
  Details or in Words and emails → Save → Preview → Publish. Once Mailchimp is
  prepared, the answer names the emails that changed. Then, in section 5:
  **Unschedule** the ones already scheduled, **Prepare the emails** and
  **Schedule the emails**. Until you do, a scheduled email keeps its older words
  and its older time ("Scheduled with older words" or "… not its planned time"
  in the table, after **Check Mailchimp**); one already sent cannot change.
- **Minutes before an email goes out, leave it as it is.** In its last 15
  minutes the page says "too late to change": an email taken back then might not
  be scheduled again in time, and nobody would get it. It goes out with its older
  words, and **Schedule the emails** still schedules the others. Two can be
  changed for longer: 05, because it also goes after its time, and one you gave a
  later time.
- **A new time for an email that is already scheduled: choose one at least 30
  minutes ahead.** The move takes four steps (publish, unschedule, prepare,
  schedule), and an email that isn't scheduled again in time goes to nobody. The
  page warns you only when the new time has passed or is 5 minutes away or less.
- **Taking the offer away:** clear its end and its code, and take the offer out
  of your own HTML for 05 if you gave it one → Save → Publish. If 06 and 07
  were already scheduled, unschedule them in section 5, or they still go out.
- **Taking the replay link away:** 05, 06 and 07 send people to the replay. If
  any of them is already scheduled, unschedule it in section 5, or put the link
  back and publish.
- **Email 01:** its flow holds the copy you pasted, so no button updates it.
  After any change that shows in it, the answer to Publish says so. In the flow
  this webinar already has, replace the email's HTML and its subject line with
  the ones in the Email 01 box, and make sure the flow is on again. People who
  register while it's off never get email 01, so have the new HTML ready first.
  Never make a second flow on the same tag. The box is always built from the
  last saved draft.
- **The start time: only before anyone has registered,** and never after
  Mailchimp is prepared. People who registered before the change would get none
  of the later emails, and their email 01 gives the old time. The seat tag
  changes with the time, so set the flow to the new tag (the answer to Publish
  names it). Once Mailchimp is prepared the time is locked. To move the webinar
  to another date then, start a new one (it has new tags, so Email 01's flow
  must be set up again). Another time on the same day isn't possible from the
  page: get help first.
- **Two tabs:** if the webinar was saved somewhere else after your page
  opened, saving, publishing or preparing is refused with a note (preparing
  then sends nothing to Mailchimp); copy your changes, reload and try again.
  If Mailchimp was prepared in another tab after your page opened, a save
  that changes the start time is refused too ("the start time is now
  locked"); your other changes save once you leave the time as it was.

### 22.7 The next webinar

1. You can set the next webinar up early: a draft changes nothing on the site.
   But wait to publish it until the current webinar's last email (07, or 05
   without an offer) has gone out, its offer has ended, and people have had a
   few days to watch the replay: publishing the next webinar replaces the replay
   page at once.
2. Section 6: the new date, time and Zoom link (an empty box keeps the last
   webinar's link) → Create → Open it. Its words
   start as a copy of the last webinar's; the replay link, offer, code,
   email times and your own emails start empty, so the standard emails are used
   until you add new ones.
3. **Clear the previous webinar's numbers** (screenshot first if wanted).
4. Then 22.4 from step 3. The old webinar stays in "Your webinars", never
   deleted.

### 22.8 Switching off, and the backup

- **Switch the webinar page off** (section 1): every webinar address answers
  "not found" within 30 seconds. Emails already scheduled still go: unschedule
  them in section 5 if needed. While nothing is live, `/report` shows no
  numbers ("No webinar is live right now."), so take a screenshot of the
  report first if you want to keep them.
- **Back to classic mode:** delete `BF_WEBINAR_MANAGER` in Vercel and
  redeploy. The site then follows `event.ts` and the `BF_WEBINAR_*` settings
  again (sections 5 to 17), which must describe the webinar you want live.

### 22.9 Troubleshooting

| You see                                                                                                             | It means / do this                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "The webinar manager is switched off."                                                                              | The report's password, secret or database settings are missing or invalid in this deployment (22.2)                                                                                                                                                                                                                                                                                                                 |
| "We couldn't reach the webinar database just now."                                                                  | Refresh in a minute. The public pages keep the last good answer for up to 10 minutes                                                                                                                                                                                                                                                                                                                                |
| "The site is still using its backup settings…"                                                                      | `BF_WEBINAR_MANAGER` is not `on` in this deployment (or it was not redeployed)                                                                                                                                                                                                                                                                                                                                      |
| "Mailchimp isn't used from this copy of the site…"                                                                  | You are on a Preview: Mailchimp works only on Production                                                                                                                                                                                                                                                                                                                                                            |
| "Save your changes first…" / "Save and publish your changes first…"                                                 | Something you typed, or a file you chose, isn't saved yet (or the file is still being read). Press **Save draft**, then **Publish**: Publish works once you have saved, Prepare and Schedule once you have published                                                                                                                                                                                                |
| The browser asks whether to leave the page                                                                          | You have unsaved changes. Stay, press **Save draft**, then leave. Leaving drops what isn't saved                                                                                                                                                                                                                                                                                                                    |
| Something you typed is gone after the browser's Back or Forward button                                              | Those two buttons can leave the manager without the question above. Press **Save draft** before you use them                                                                                                                                                                                                                                                                                                        |
| "Publish this webinar first" / "Publish your saved changes"                                                         | The emails use the published words: publish, then prepare                                                                                                                                                                                                                                                                                                                                                           |
| "Draft with older words: prepare the emails again" or "… with older words or settings"                              | The email in Mailchimp differs from the published words: you changed the words after preparing, or someone edited it in Mailchimp itself (its words, a link, an image), and Schedule refuses it. A draft: click **Prepare the emails** (it puts it back), then **Schedule the emails**. A scheduled one: unschedule it (section 5), prepare, then schedule. Make every change in the manager, never in Mailchimp    |
| "… with older words: too late to change, so leave it as it is"                                                      | The email goes out within 15 minutes. Taken back now, it might not be scheduled again in time, and nobody would get it. Leave it: it goes out with its older words. The other emails you changed still need their own steps (unschedule, prepare, schedule), and this one doesn't hold them back                                                                                                                    |
| "Too late for the new send time: …" after Publish, or "Scheduled with older words, and too late for its new time …" | You gave this email a time that has already passed, or that is 5 minutes away or less. Leave it scheduled in Mailchimp for now: taken back, it couldn't be scheduled again, and nobody would get it. First choose a later time in section 2, save and publish. Then unschedule it, **Prepare the emails** and **Schedule the emails**                                                                               |
| "Scheduled for …, not its planned time: see the note above"                                                         | You changed this email's time after it was scheduled, and Mailchimp still has the old one. The note above the table says how to move it: unschedule it (section 5), then **Schedule the emails**                                                                                                                                                                                                                    |
| "Scheduled, but not for the right people: unschedule it now …"                                                      | Someone changed in Mailchimp who this email goes to, or deleted its segment there. Unschedule it at once (section 5), also in its last minutes: going out to the wrong people is worse than going out late. This goes before anything else the page says about that email. Then **Prepare the emails** (it puts the right people back) and **Schedule the emails**                                                  |
| The browser says at a date or time that something is missing                                                        | Only part of it is filled in, so nothing was saved. Fill in the rest, or empty the whole box, then press **Save draft** again                                                                                                                                                                                                                                                                                       |
| "… is not in Mailchimp: prepare first" after Schedule                                                               | A tag or segment of this webinar is missing (Schedule was clicked before Prepare, or it was deleted in Mailchimp). Click **Prepare the emails** (it makes it again), then **Schedule the emails**. Never delete or edit this webinar's tags or segments in Mailchimp                                                                                                                                                |
| "the segment "…" exists in Mailchimp with a different rule"                                                         | Someone changed that segment in Mailchimp, so nothing was prepared or scheduled. If none of this webinar's emails is scheduled yet: delete that one segment in Mailchimp (Audience → Segments), then **Prepare the emails** (it makes it again with the right rule) and **Schedule the emails**. If one is already scheduled, get help first                                                                        |
| "Mailchimp was prepared after this page opened, so the start time is now locked…"                                   | Another tab prepared the emails. Copy your changes, reload, and save them without changing the start time (to move the webinar to another date, start a new one: 22.6)                                                                                                                                                                                                                                              |
| "This webinar was saved somewhere else after this page opened … nothing was sent to Mailchimp"                      | Reload the page, publish if it asks you to, then **Prepare the emails** again                                                                                                                                                                                                                                                                                                                                       |
| A visitor saw "This page is out of date — the date or time has changed"                                             | Their page was opened before a webinar with another date or time was published. Reloading shows the current one; nothing was saved for them until they save again                                                                                                                                                                                                                                                   |
| "05 … it waits for the replay link" / "06 … it waits for 05 to be scheduled"                                        | As planned. Once the recording is ready: save its link in Details, publish, then **Schedule the emails** again. Nothing sends 05, 06 and 07 without that second click                                                                                                                                                                                                                                               |
| "The replay link is gone, so the replay page has no replay to show …" after Publish                                 | You published without the replay link, and the emails named there send people to it. Put the link back, save and publish. If you meant to take it away, unschedule those emails in section 5                                                                                                                                                                                                                        |
| "… not scheduled, so it would not go out: schedule the emails"                                                      | The email is ready but still a draft. Press **Schedule the emails**                                                                                                                                                                                                                                                                                                                                                 |
| "05 … goes out after the offer ended …, so its words about the offer are out of date"                               | The replay came after the offer's end. People still get the replay they were promised. To leave the offer out: unschedule 05, clear the offer's end and its code in Details (and take the offer out of your own HTML for 05), save, publish, prepare and schedule again                                                                                                                                             |
| An email "would not go after" another                                                                               | The order 02 → 07 broke (often a late replay): choose later times in Details and publish; unschedule (section 5) any of these emails still scheduled at its old time; then schedule again                                                                                                                                                                                                                           |
| "Choose a later time for 06 in Details…" after Schedule                                                             | The replay came late, so 05 goes at the first quarter hour at least 15 minutes after your click, and the email it would overtake (06, sometimes 07) was held. A later one may already be scheduled (Check Mailchimp shows it). Choose a time for the held email after 05's new time and before any email already scheduled, publish, schedule again. To move an email that's already scheduled, unschedule it first |
| "That's a Zoom joining link, not the recording."                                                                    | You pasted the meeting link into Replay link: paste the recording's link (YouTube, Vimeo, or a Zoom recording share link)                                                                                                                                                                                                                                                                                           |
| "06 … already went out at …, before 05 …"                                                                           | An email went out before 05 (usually after 05 was unscheduled on its own). It doesn't hold 05 back. If the same answer says Schedule refused, fix what it names first; otherwise nothing to do                                                                                                                                                                                                                      |
| "… the offer has ended …" or "… no later time fits before the offer ends …" ("so it will not go out")               | The replay came after the offer closed (or too close to it), so that follow-up email is not sent. Nothing to do                                                                                                                                                                                                                                                                                                     |
| `/report` says "No webinar is live right now."                                                                      | Nothing is published, or the page is switched off: publish a webinar in the manager                                                                                                                                                                                                                                                                                                                                 |
| `/report` says "We couldn't reach the webinar database…"                                                            | A database hiccup: refresh in a minute. Don't publish again: the webinar is still live                                                                                                                                                                                                                                                                                                                              |
| Mailchimp shows other times (for example 4:00 AM)                                                                   | Mailchimp shows New York time; the moments are right. Never change a time in Mailchimp itself                                                                                                                                                                                                                                                                                                                       |
| A red note under an email's HTML box after **Save draft**                                                           | Nothing was saved. Fix what the note says in the HTML file, choose the file again and save. The notes are explained in 22.12                                                                                                                                                                                                                                                                                        |
| The same kind of note, starting "the emails cannot be made: …"                                                      | An email you wrote no longer passes the checks (for example after an update of the site), so nothing went to Mailchimp. Fix that email in section 3, save, publish, then **Prepare the emails**                                                                                                                                                                                                                     |
| Sign-ups not reaching Email 01                                                                                      | The flow is off, or its trigger tag is not the one shown in the Email 01 box                                                                                                                                                                                                                                                                                                                                        |

### 22.10 Words awaiting your approval

The manager's own words (labels, hints, messages; not the webinar's words,
which you type and publish yourself) are PROPOSED in
`docs/content/page-copy/webinar-manager.md`. Two words on the public sign-up
form are PROPOSED too, in `docs/content/page-copy/webinar-campaign.md`
(`errors.changed` and `api.changed`: the answer to a page left open while the
webinar's date or time changed). W4's new words are PROPOSED in
`docs/content/page-copy/webinar-manager.md` (the labels, hints and messages
about your own emails, unsaved changes and what is left to do after
publishing) and the notes of 22.12 in `src/lib/webinar-campaign/own-emails.ts`.
Tell Claude "approved", or what to change.

### 22.11 Where the manager lives

- The page: `src/app/report/webinar/` (`page.tsx`, `actions.ts`,
  `editor.tsx`, `own-email-boxes.tsx`, `draft-state.ts` (what is typed, saved
  and refused), `unsaved.tsx` (what waits while something isn't saved),
  `mailchimp-panel.tsx`, `new-webinar-form.tsx`, `action-form.tsx`,
  `preview/page.tsx`).
- The rules, in `src/lib/webinar-campaign/`: `manager.ts` (the page's model
  and actions), `manager-model.ts` (the draft and its checks),
  `manager-store.ts` (the only code that talks to 004), `event-source.ts`
  (where every webinar route gets its webinar), `mailchimp-manager.ts`,
  `email-render.ts` and `email-templates.ts` (generated from
  `docs/content/webinar-emails/` by `scripts/generate-email-templates.mjs`),
  `own-emails.ts` (your own emails: their limits and messages),
  `own-email-help.ts` (reading a chosen file, and the advice beside an email),
  `manager-copy.ts`.
- The database change: `supabase/sql/004_webinar_manager.up.sql` and
  `.down.sql`; its checks in `supabase/sql/README.md`; its record in
  `docs/database-changes/W3-webinar-manager.md`; TEST proof in
  `docs/test-reports/2026-12-02-w3-test-sql-proof.md`.
- Unit tests: `tests/unit/webinar-manager.test.mjs` and
  `tests/unit/webinar-manager-mail.test.mjs`.

### 22.12 Your own emails (W4)

Each webinar starts with the seven standard emails, filled in with its date,
host and offer. For any of them you can send your own HTML instead, change only
the subject line, or both. What you add belongs to that webinar only.

**To add one:**

1. Section 3 → **The emails** → open the email. Its line under the heading
   says which links it must have.
2. **Choose an HTML file** (its name ends in .html), or paste the whole HTML.
   Type a subject line if you want a different one: an empty box uses the
   standard subject, shown under it. The closed row then says "Your HTML, not
   saved yet". (A file that is only in the cloud can take a moment to open: wait
   until the line under the chooser says "Added …".)
3. **Save draft.** The page checks the email and names anything to fix, with
   the line in the HTML where it can; nothing is saved until every note is
   gone. Correct the file and choose it again, or correct the text in the box.
4. **Preview the saved draft** shows it as it will arrive, apart from
   Mailchimp's own tags: `*|FNAME|*` and the like show as they are, and
   Mailchimp fills them in when it sends. Then publish, **Prepare the emails**
   and **Schedule the emails**, as always (22.4). Email 01 is the exception: put
   its HTML and its subject line from the Email 01 box into its flow.

**The links never change.** Every webinar uses the same addresses, and the
site sends people on to the current webinar's Zoom meeting, replay and offer,
so a template works again next time without touching its links:

| Email             | The links in it                                                                                                                                             |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 01 and 02         | The joining button: `https://www.bouncing-forward.com/conversation/join`. The calendar button: `https://www.bouncing-forward.com/conversation/calendar.ics` |
| 03 and 04         | The joining button: `https://www.bouncing-forward.com/conversation/join`                                                                                    |
| 05                | The replay button: `https://www.bouncing-forward.com/conversation/replay`. The offer button: `https://www.bouncing-forward.com/premium`                     |
| 06 and 07         | The offer button: `https://www.bouncing-forward.com/premium`. The replay page: `https://www.bouncing-forward.com/conversation/replay`                       |
| Every one of them | The unsubscribe link: an ordinary link whose address is `*\|UNSUB\|*`, which Mailchimp fills in                                                             |

The first link in each row is checked: an email without it is refused, because
it can't do its job and is most likely another email's file. So is an email
without the unsubscribe link. The second link is for you to keep.

**What is refused, and what the note says:**

| The note under the box                                                                         | What to do                                                                                                                                                                                                                                                                                                          |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "This email needs a link to …"                                                                 | Its main link is missing or changed, or it has no words and no picture to click, or it is hidden. Check that you chose the right file, then put the address from the table above on a button people can see. If you can see it already: a hidden line before it has no closing tag (`</p>` or `</td>`), so add that |
| "Add the unsubscribe link: …"                                                                  | Add a link whose address is `*\|UNSUB\|*`, with a word such as "Unsubscribe" to click: a link with nothing to click doesn't count                                                                                                                                                                                   |
| "In Outlook for Windows, a button to … is missing or leads to another page …"                  | Many email builders write each button twice: once for every program, and once for Outlook on Windows, between `<!--[if mso]>` and `<![endif]-->`. That second one has another address, or none. Give it the same address as the first, or make the HTML again in the builder                                        |
| "Fix this in the HTML: a link whose address is a Mailchimp tag …"                              | Only Mailchimp's own links can stand there: `*\|UNSUB\|*` (unsubscribe), `*\|UPDATE_PROFILE\|*`, `*\|ARCHIVE\|*`, `*\|FORWARD\|*` and `*\|ABOUT_LIST\|*`. Any other tag is filled in from the reader's own details, so it could lead anywhere. Use an address from the table above                                  |
| "Fix this in the HTML: a link to another site (…)." or "… a mailto: link …"                    | These emails may link only to pages on `www.bouncing-forward.com` and to Mailchimp's own links, so take the link out. Social media and email addresses count too, and so does any address in a part meant for Outlook (`<!--[if mso]>`)                                                                             |
| "Fix this in the HTML: the body carries a meeting (Zoom) address …"                            | The Zoom address is never in an email. Use the joining link from the table above: it opens the right meeting                                                                                                                                                                                                        |
| "Fix this in the HTML: an image from another host (…)."                                        | Upload the picture in Mailchimp's Content studio and use the address it gives you                                                                                                                                                                                                                                   |
| "This is the same HTML as email …"                                                             | One file was chosen twice. Choose the right one for each email                                                                                                                                                                                                                                                      |
| "Keep this email to 100 KB or less …", "Your emails are too big …"                             | Pictures belong in Mailchimp, not inside the HTML. An ordinary email is 10 to 20 KB                                                                                                                                                                                                                                 |
| "This isn’t a whole email …"                                                                   | Only part of the file was pasted. Choose the file instead                                                                                                                                                                                                                                                           |
| "Replace the {{…}} placeholder …", "Replace the “[… pending …]” …"                             | The HTML still holds a gap to fill in. Nothing in your own HTML is filled in for you, except Mailchimp's own tags such as `*\|FNAME\|*`                                                                                                                                                                             |
| "Some letters didn’t come through …", "… hidden control characters …"                          | Save the file as UTF-8 and choose it again                                                                                                                                                                                                                                                                          |
| "Fix line … of the HTML: …"                                                                    | That line holds a stray "<", a tag or comment that isn't closed, or something emails can't use                                                                                                                                                                                                                      |
| "Fix this in the HTML: a tag or an address with a special space or a hidden character in it …" | An address, or the tag around it (such as `<a href=`), was copied together with a character you can't see, so the link wouldn't work. Delete that part and type it by hand                                                                                                                                          |
| "A Mailchimp tag isn’t complete …"                                                             | A tag such as `*\|FNAME\|*`, in the HTML or in the subject line, lost its beginning or its end, or has a line break or HTML in the middle. Put it back whole                                                                                                                                                        |
| "A Mailchimp condition isn’t complete …"                                                       | A `*\|IF:…\|*` has no `*\|END:IF\|*` after it, or the other way round. Add the missing one, or part of the email may not show                                                                                                                                                                                       |
| "A Mailchimp condition hides this email’s main link …"                                         | The condition's end (`*\|END:IF\|*` or `*\|END:INTERESTED\|*`) comes too late, so some people would get an email without the button or without the unsubscribe link. Put it straight after the words it covers                                                                                                      |

The file chooser refuses some files at once, and the box stays as it was: one
that isn't an .html file, an empty one, one over 100 KB, and one saved in
another text format. Two notes are advice and never stop a save: an email 01
that doesn't say the session is recorded, and an email 05, 06 or 07 without the
promo code you set in Details.

**What to keep in mind:**

- **Your HTML goes out exactly as written.** The date, the times and the offer
  in it are yours to check: the site can't tell that an email still names the
  last webinar's date. The manager asks for times in SAST, whatever time zones
  your email shows.
- **An email 01 of your own** should say that the session is recorded for the
  replay: the form no longer does (section 18).
- **A promo code** is added to the standard emails 05 to 07 by itself. In your
  own it shows only if you write it there.
- **Does your HTML have a part only for Outlook** (between `<!--[if mso]>` and
  `<![endif]-->`)? Every button there, and the unsubscribe link, need the same
  addresses as in the rest of the email. The page catches most mistakes in such a
  part, but not all, so have whoever made the email check it.
- **Prepare the emails from one tab, once at a time,** and wait for its
  answer. Two Prepares at the same moment could make the same draft twice.
- **To go back to the standard email,** click **Use the standard email
  instead** under the boxes, then save and publish.
- The seven standard emails are in `docs/content/webinar-emails/`. Changing
  one of those changes it for every webinar, and needs a sprint.
