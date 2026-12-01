# Webinar campaign — operator runbook (`/conversation`)

How to set up, check, launch, rehearse, roll back and repeat a Bouncing Forward
live event ("a live conversation"). Written for the owner who runs it: no coding,
apart from running one checking tool in a terminal. Built in sprint W1
(`docs/sprint-prompts/W1-webinar-journey.md`); the private report comes later,
in W2.

> **Status, 1 December 2026: built and switched off.** BF's event facts, page
> wording, the nine emails, the offer, the toolkit, the artwork and the privacy
> wording are **PENDING** (decision sheet B). The Mailchimp, Stripe and Vercel
> checks are **PENDING** (decision sheet C). Until BF's approval is recorded in
> the code, the campaign cannot switch on: even with every setting in place, the
> pages say "not available" and sign-ups are refused.

**Words used here**

- **Setting**: a named value kept in Vercel (Project → Settings → Environment
  Variables). The code knows the name; only Vercel holds the value.
- **Production** is the live site, `https://www.bouncing-forward.com`. A
  **Preview** is a private test copy that Vercel builds for one branch.
- **Redeploy**: rebuild the site in Vercel so it picks up changed settings. A
  changed setting does nothing until you redeploy.
- **Tag**: a label on a Mailchimp contact. **Segment**: a saved Mailchimp filter
  built from tags.
- **Journey**: a Mailchimp automation that sends an email the moment a tag is
  added (Mailchimp may call these "flows"). **Campaign**: a one-off email that
  you schedule for a date and time.
- **SAST**: South African time (Africa/Johannesburg, UTC+2, no daylight
  saving). Every time in this runbook is SAST.

**Still PENDING, at a glance**

- Event facts: event ID and tags, sessions, start times and duration (B1, B2);
  meeting mode, either straight into the meeting or through Zoom's
  registration page (B3).
- The toolkit file and its access (B4).
- Page wording, the two consent lines and the country list (B5–B7), in
  `docs/content/page-copy/webinar-campaign.md`.
- The offer: product, promotion code, amount and deadline (B8). The replay host
  (B9). Artwork (B10). Privacy wording (B11).
- The nine emails' subjects, previews, bodies and sender (decision sheet B).
- Decision sheet C: the Mailchimp plan and time zone; a check of today's
  `premium` contacts against BF's Stripe payments; the Vercel plan and the
  Preview site address; how the rehearsal runs; where the payment checks run;
  whether Mailchimp may be the only record of registrations until W2.

**Who does what**

| Who           | Does                                                                                                                                   |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| BF            | Approves the event facts, page wording, emails, offer, toolkit, artwork and privacy wording                                            |
| The owner     | Vercel settings, the Upstash account, Mailchimp journeys and campaigns, scheduling, the rehearsal, switching on and off, announcements |
| The developer | Puts approved facts and wording into the code through a reviewed pull request; never sends, schedules or switches on                   |

## 1. What the campaign is

A free live conversation on Zoom, with its own sign-up page at `/conversation`.
The page has two separate forms:

- **Save your seat**: first name, last name, email, an optional country and,
  when there are several sessions, the session. The person gets the BF joining
  link, a calendar file and the joining emails.
- **Request the toolkit**: email and an optional first name. The person gets the
  toolkit by email and an invitation to save a seat.

After the event, `/conversation/replay` shows the replay and, if BF approves
one, a time-limited Book Package offer. Nine emails carry people through
(section 8): two send automatically on sign-up and seven are campaigns you
schedule.

### The states

The site works out the state on every visit from the settings and the clock.
Time-based changes (sign-ups closing at the start, the offer ending) happen at
the exact second, with no redeploy. Changed settings need a redeploy.

| State                        | When                                                                                                                                        | What visitors see                                                                                                                                                                                              |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Off** (dormant)            | `BF_WEBINAR_STARTS_AT` is not set. Production stays off until launch                                                                        | Every new address answers "not found" (404) before doing anything else. The rest of the site is unaffected                                                                                                     |
| **Not available**            | A setting is present but wrong, or BF's approval is not yet in the code                                                                     | The pages show a neutral "not available right now" message; the join link, calendar file and sign-ups answer 503. The server log names the setting and the rule, never a value                                 |
| **Open**                     | Before the session starts                                                                                                                   | The seat form (only sessions that have not started) and the toolkit form                                                                                                                                       |
| **Closed**                   | From the exact start. Each session's seats close at its own start; the landing page and the toolkit form close when the last session starts | A "registration has closed" message with the join button (late arrivals are welcome) and the replay line. Late sign-ups are refused (409)                                                                      |
| **Replay**: pending, ready   | Pending until `BF_WEBINAR_REPLAY_URL` is set                                                                                                | `/conversation/replay` says the replay is on its way, then shows a button that opens the recording in a new tab                                                                                                |
| **Offer**: none, open, ended | None without `BF_WEBINAR_OFFER_ENDS_AT`. Open until that exact time; ended from then on                                                     | While the replay is ready and the offer is open, the replay page shows the offer: the code if one is set, the deadline in SAST and a button to the Book Package. From the deadline it says the offer has ended |

The join link works before, during and after the session, so people who arrive
late still get in. Whether Zoom lets people in before the host arrives is a
Zoom meeting setting.

## 2. Route map

| Address                      | What it does                                                                                                                                                                                                  |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/conversation`              | The landing page with the two forms; from the start, the closed state with the join button                                                                                                                    |
| `/conversation/join`         | Sends the visitor on to the meeting. It is a temporary redirect that is never cached, and the meeting address comes only from the server's settings. With several sessions: `/conversation/join?session=<id>` |
| `/conversation/calendar.ics` | The calendar file (`?session=<id>` with several sessions). It carries the BF join link, never the Zoom address                                                                                                |
| `/conversation/replay`       | The replay (pending or ready) and the offer                                                                                                                                                                   |
| `/api/conversation`          | The sign-up address both forms send to (POST only)                                                                                                                                                            |

- Every new page is hidden from search engines and left out of the sitemap and
  the site navigation. People reach it through the links you share.
- While the campaign is off, every address above answers "not found".
- Reserved for W2 and not built: `/api/conversation/arrival` and `/report`.
- Unchanged by W1: `/webinar` (the October page) redirects to the homepage, and
  `/api/webinar` answers that the October webinar has taken place (410).
- In emails, posts, ads and calendars use only BF addresses on
  `https://www.bouncing-forward.com`: never the Zoom address, never a Preview or
  `vercel.app` address.

**What the sign-up address can answer** (useful when someone reports a problem):

| Answer | Meaning                                                                                                                    |
| ------ | -------------------------------------------------------------------------------------------------------------------------- |
| 200    | Accepted. The answer also says whether Mailchimp can email the address                                                     |
| 400    | Something in the form is wrong (the field is named), or the request is malformed                                           |
| 403    | The request did not come from the BF page itself                                                                           |
| 404    | The campaign is off                                                                                                        |
| 409    | The session has already started                                                                                            |
| 415    | The request was not sent the way the page sends it                                                                         |
| 429    | Too many attempts (wait, then try again), or Mailchimp is briefly limiting that address                                    |
| 502    | Mailchimp failed. Trying again is safe                                                                                     |
| 503    | Something is not set up (a setting, the rate limit or Mailchimp), or the rate limit cannot be reached. Nothing was written |

## 3. Settings, by name, per environment

Values live only in Vercel and, while you run the checks in section 4, briefly
in your terminal window. Never put a value in a file, an email, a chat message
or a pull request.

### The settings

| Setting                                                                 | What it holds                                                                                              | What the site checks                                                                                                               | Mark Sensitive in Vercel         |
| ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| `BF_WEBINAR_STARTS_AT`                                                  | The session's start. **This is the on/off switch**                                                         | A date and time with its offset, written `YYYY-MM-DDTHH:MM:00+02:00` for SAST; a real date; on a quarter hour (:00, :15, :30, :45) | No                               |
| `BF_WEBINAR_ZOOM_URL`                                                   | The meeting address, or Zoom's registration page in registration mode (B3). Only the join redirect uses it | `https://` on `zoom.us` or one of its subdomains; no user name or password inside it; the standard port                            | Yes: it can contain the passcode |
| `BF_WEBINAR_REPLAY_URL`                                                 | Optional. The recording                                                                                    | `https://` on an allowed replay host: YouTube, Vimeo or Zoom for now (PENDING B9)                                                  | No                               |
| `BF_WEBINAR_OFFER_ENDS_AT`                                              | Optional. The exact end of the offer                                                                       | A date and time with its offset, after the session ends                                                                            | No                               |
| `BF_WEBINAR_OFFER_CODE`                                                 | Optional. The code the replay page shows while the offer is open                                           | 3–30 letters or digits; only together with `BF_WEBINAR_OFFER_ENDS_AT`. You check that it matches the Stripe promotion code (H5)    | Optional                         |
| `UPSTASH_REDIS_REST_URL`                                                | The rate-limit database's address (section 5)                                                              | `https://` on `upstash.io` or one of its subdomains                                                                                | Yes                              |
| `UPSTASH_REDIS_REST_TOKEN`                                              | The rate-limit database's token (section 5)                                                                | Present, with no spaces                                                                                                            | Yes                              |
| `MAILCHIMP_API_KEY`, `MAILCHIMP_AUDIENCE_ID`, `MAILCHIMP_SERVER_PREFIX` | The existing Mailchimp settings, unchanged by W1 (`MAILCHIMP_SERVER_PREFIX` is optional)                   | As today                                                                                                                           | Already set                      |

The event ID, sessions, tags, duration, time zone and meeting mode are not
settings. They live in the code (`src/lib/webinar-campaign/campaign.ts`) and
change only through a reviewed pull request. If BF chooses more than one
session (B2), each extra session gets its own start and meeting settings, named
in the code, and this table gains those rows.

The calendar file and the Google Calendar link use the site's own address from
the existing `NEXT_PUBLIC_SITE_URL` setting (`https://www.bouncing-forward.com`
in Production). Whether Previews set it is PENDING (decision sheet C).

### Where each value goes

| Setting                                              | Local (a developer's computer) | Preview: branch `claude/w1-webinar-journey` only     | Production                              |
| ---------------------------------------------------- | ------------------------------ | ---------------------------------------------------- | --------------------------------------- |
| `BF_WEBINAR_STARTS_AT`                               | Not set (off)                  | Rehearsal only: a far-future start on a quarter hour | **Not set until launch**                |
| `BF_WEBINAR_ZOOM_URL`                                | Not set                        | A test meeting you own                               | The real meeting, at launch             |
| `BF_WEBINAR_REPLAY_URL`                              | Not set                        | Optional, to rehearse the replay page                | When the replay works, after the event  |
| `BF_WEBINAR_OFFER_ENDS_AT`, `BF_WEBINAR_OFFER_CODE`  | Not set                        | Optional, to rehearse the offer                      | At launch, if BF approves an offer (B8) |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Not set                        | The **Preview** Upstash database                     | The **Production** Upstash database     |
| `MAILCHIMP_*`                                        | Not needed                     | Existing values: the shared live audience            | Existing values                         |

**Why Preview values belong to one branch only.** Vercel can give a Preview
setting to every branch or to a single branch. Give the campaign settings to
`claude/w1-webinar-journey` only: when you add the value, choose Preview, then
pick that branch. A value for every Preview would switch the campaign on in
every Preview, and every Preview writes to the same live Mailchimp audience as
Production (owner decision, 9 September 2026). A sign-up on any Preview would
then add a real contact and start the real journeys. When the branch has been
merged and deleted, remove its values.

**Switching on and off.** To switch on, add every other value first and
`BF_WEBINAR_STARTS_AT` last, then redeploy. To switch off, delete
`BF_WEBINAR_STARTS_AT`, then redeploy: every new address answers "not found"
again (section 11).

## 4. The pre-deploy check

Check the values on your computer before you add them to Vercel. The check reads
them from the terminal window only, prints setting names and problems (never a
value), and contacts nothing.

You need Node.js 20 or later and the project folder with its dependencies
installed (`pnpm install`, once). The tool is `scripts/webinar-campaign.mjs`.

In Windows PowerShell, in the project folder:

```powershell
$env:BF_WEBINAR_STARTS_AT = Read-Host "Start"
$env:BF_WEBINAR_ZOOM_URL = Read-Host "Meeting address"
# Only if there is an offer:
$env:BF_WEBINAR_OFFER_ENDS_AT = Read-Host "Offer end"
$env:BF_WEBINAR_OFFER_CODE = Read-Host "Offer code"
node scripts/webinar-campaign.mjs config-check
node scripts/webinar-campaign.mjs plan
```

`Read-Host` asks for each value, so the values are not saved in the command
history. Close the window afterwards and they are gone. On macOS or Linux, use
`read -r BF_WEBINAR_STARTS_AT && export BF_WEBINAR_STARTS_AT` for each name
instead.

- `config-check` prints **ready**, **dormant** (no start set) or **invalid**
  with each problem by setting name. When the settings are ready it also checks
  the email plan. It ends with an error when anything is wrong.
- `plan` prints the nine emails with their send times in SAST and UTC. Use it
  when you schedule the campaigns.
- Until BF's approval is in the code, the check reports
  `campaign definition: event facts are pending approval`. That is expected.

The problems it can name: a start that is missing, not a valid date and time
with an offset, or not on a quarter hour; a meeting or replay address that is
not `https://` on an allowed host; an offer end that is not after the session
ends; an offer code that is not 3–30 letters or digits, or a code without an
offer end; and email-plan problems: a send time already past or off a quarter
hour, 03 after the session starts, 07 before the session ends, 08 or 09 after
the offer ends, or emails out of order.

Run it again on launch day. If you switch on less than three days before the
start, the time for email 03 has already passed: the check says so, and you
decide with BF whether to skip 03.

## 5. Rate limit (Upstash)

The sign-up address writes to Mailchimp, so it is protected by a counter that
every Vercel server shares (decision A5). If that counter is missing or cannot
be reached while the campaign is on, sign-ups are refused with 503; the pages,
the join link and the calendar file keep working.

- **Limits** (set in the code): 10 sign-up attempts per internet connection
  (IP address) per 10 minutes, both forms together; 3 per email address per
  form per hour; 300 in total per 10 minutes.
- **What it stores**: only scrambled labels (keyed hashes) and counts, which
  delete themselves when their window ends, after 10 minutes or an hour. Never
  an email address or an IP address.
- **Scope**: only the sign-up address, `POST /api/conversation`. No other BF
  form changes.

**Set-up (owner, PENDING)**

1. Create an Upstash account at upstash.com.
2. Create two Redis databases on the free plan: one for Production and one for
   Preview. Pick the region nearest the site's Vercel functions (Vercel →
   Project → Settings → Functions shows the region).
3. For each database, open its REST API details and copy the REST URL and the
   standard REST token. Not the read-only token: the counter has to write.
4. In Vercel add `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`, both
   marked Sensitive: the Production database's values for Production, and the
   Preview database's values for Preview on branch `claude/w1-webinar-journey`
   only. Never point both environments at one database.
5. Redeploy each environment.
6. If you add Upstash through the Vercel Marketplace instead, check which
   setting names it creates: the site reads only the two names above.

Still PENDING: the account and the two databases (owner); whether the free
plan's allowance covers the expected sign-ups (decision sheet C); privacy
wording for the new service (B11, section 13). The Preview proof that the limit
works is recorded in `docs/ENVIRONMENT-PARITY.md` §12 (PENDING).

## 6. Mailchimp setup

### 6.1 Check the audience fields (once)

These were set up for the October event (`docs/mailchimp-automations.md`,
"Audience fields"). Check they are still in place:

- `FNAME` has the default merge value `friend`, so a missing name reads
  "Hi friend," instead of "Hi ,".
- `COUNTRY` exists as a text field. If it is missing, the site saves the
  sign-up without the country.

### 6.2 The operations tool

`scripts/webinar-campaign.mjs` prepares Mailchimp for an event and checks it.
It **cannot** send, test-send, schedule, unschedule, pause or resume anything:
its code refuses those calls. It never prints a value, only names, counts, IDs
and yes/no answers. Every mode that writes only shows what it would do unless
you add `--confirm`. It works only on the BF audience named by
`MAILCHIMP_AUDIENCE_ID`.

| Mode           | What it does                                                                                                                                                                                                                                                              | Writes to Mailchimp?  |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| `config-check` | Checks the event settings (section 4)                                                                                                                                                                                                                                     | No                    |
| `plan`         | Prints the nine-email plan in SAST and UTC                                                                                                                                                                                                                                | No                    |
| `setup`        | Creates the event's missing tags and the three segments (section 7). Never creates or changes `webinar` or `premium` (it reports either one if missing) and never touches anything else                                                                                   | Yes, with `--confirm` |
| `drafts`       | Creates the seven campaign drafts 03–09: empty, unscheduled, each with its segment. A draft that already has the same title is left untouched                                                                                                                             | Yes, with `--confirm` |
| `check`        | Reads and reports: the account's time zone against SAST, the plan type, the tags, segments and drafts and their recipients. It scans each draft for `[PENDING` placeholders, Zoom links, Preview links, links to other sites and join links that are not the BF join link | No                    |
| `launch-check` | Everything in `check`, strictly: the campaign is on, the plan has no problems, every draft has content, is scheduled at its planned time (07 may still be held, with a warning) and greets with the first-name merge tag. Any problem fails it                            | No                    |
| `self-test`    | By default, runs setup, setup again, drafts, drafts again, check and cleanup against a built-in fake Mailchimp, with no network. `--live --confirm --address <address>` signs up one address you own (it must contain `+bf-e2e-`) and records it for cleanup              | Only with `--live`    |
| `cleanup`      | Archives only the test addresses this tool recorded itself (in `qa-evidence/webinar-campaign/runs.json`, which is never committed), after re-checking each one                                                                                                            | Yes, with `--confirm` |

**Running it.** Put `MAILCHIMP_API_KEY` and `MAILCHIMP_AUDIENCE_ID` (and
`MAILCHIMP_SERVER_PREFIX` if Vercel has it) into the terminal window the same
way as in section 4. `config-check`, `plan` and `launch-check` also need the
`BF_WEBINAR_*` values. A suggestion: create a separate Mailchimp API key for the
tool (Mailchimp account → Extras → API keys) and delete it after the event.

### 6.3 Order of work

1. Once BF's event facts are approved and merged (the tag names come from the
   code), run `setup`, read what it would create, then run `setup --confirm`.
2. Run `drafts`, then `drafts --confirm`. Each draft is titled
   `<event ID> · <email number> · <short name>` and holds `[PENDING …]`
   placeholders for the subject, preview and sender.
3. Build journeys 01 and 02 by hand (6.4). Leave them off until launch day.
4. Write each email from BF's approved text (section 8): subject, preview,
   sender, body and links.
5. Run `check`. Fix what it reports and run it again until it is clean.
6. On launch day follow section 9. `launch-check` is the last step before you
   announce.

### 6.4 Journeys 01 and 02 (you build them in Mailchimp)

Mailchimp's API cannot build or read journeys, so the tool neither creates nor
checks them.

- Mailchimp → Automations → Customer Journeys (or Flows) → Create.
- Starting point **Tag added**: the session's seat tag for journey 01 (one
  journey per session), or the toolkit tag for journey 02.
- **Never** start a journey on the generic `webinar` tag. Past registrants
  already have it, so they would never enter, and it is an exclusion label, not
  a trigger.
- Settings: contacts may enter **once**.
- One email step, sent immediately, with BF's approved email (section 8).
- Suggested names, which the tool does not check: `<event ID> · 01 · <session>`
  and `<event ID> · 02 · toolkit`.
- Keep them off until launch day, and switch them on **before** the campaign
  goes live (section 9): a journey reacts only to tags added while it is on.

## 7. Tags and segments

### The tag matrix

| Tag                                        | Added by                | When                                                                                          | What it does                                                                                                                                 |
| ------------------------------------------ | ----------------------- | --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `webinar-YYYY-MM-DD-HHMM`, one per session | The site                | Someone saves a seat for that session                                                         | Starts journey 01 for that session; puts the person in "registered"                                                                          |
| `webinar-YYYY-MM-DD-toolkit`               | The site                | Someone requests the toolkit                                                                  | Starts journey 02                                                                                                                            |
| `webinar`                                  | The site                | Only when this sign-up is what put the person on the list (new, or restored after leaving it) | The standing exclusion from broad sends. **Never a trigger**                                                                                 |
| `webinar-YYYY-MM-DD-no-offer`              | You, by hand            | A registrant bought the Book Package with a different email address                           | Keeps them out of offer emails 08 and 09. **Never a trigger**                                                                                |
| `premium`                                  | The Stripe webhook only | After a Book Package payment                                                                  | The existing buyer tag: starts the Book Package access-code email (Automation C) and keeps buyers out of 08 and 09. **Never add it by hand** |
| `webinar-oct21-1000`, `webinar-oct21-1900` | Nobody                  | Never again                                                                                   | The October tags. Never reuse them; the code refuses them                                                                                    |

`YYYY-MM-DD-HHMM` stands for the event date and the session's start time,
following the October pattern. The real names come from the event ID in the
code (PENDING B1, B2). The site chooses every tag itself; a visitor can never
ask for one. It never writes `newsletter`, `full-assessment` or `premium`.

### What a sign-up writes

| The address in Mailchimp is…                  | The site…                                                                                                                                                                                                        |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| New                                           | Adds it as subscribed, with the names (and country), the event tag and `webinar`                                                                                                                                 |
| Already subscribed                            | Updates the names (and country) and adds the event tag, but not `webinar`                                                                                                                                        |
| Unsubscribed, archived or transactional       | Restores it to subscribed, because this is a new and explicit sign-up (decision A8), with the event tag and `webinar`. If Mailchimp does not accept the restore, the page gives the honest "cannot email" answer |
| Cleaned (bounced) or pending (unconfirmed)    | Writes nothing. The page says honestly that it cannot email that address; a seat still shows the join link and calendar file                                                                                     |
| Blocked for compliance, or deleted on request | Writes nothing, with the same honest message                                                                                                                                                                     |

The event tag is the session's seat tag (seat form) or the toolkit tag (toolkit
form). Signing up twice is safe: tags are only ever added, never duplicated.

### The three segments

`setup` creates them:

| Segment                             | Rule                                                        | Used by                         |
| ----------------------------------- | ----------------------------------------------------------- | ------------------------------- |
| `<event ID>: registered`            | Has any of the event's seat tags                            | 04, 05 and 06 (one session), 07 |
| `<event ID>: toolkit only`          | Has the toolkit tag and none of the seat tags               | 03                              |
| `<event ID>: registered non-buyers` | Has a seat tag, and not `premium`, and not the no-offer tag | 08 and 09                       |

Segments are worked out again when a campaign sends. Someone who saves a seat
after asking for the toolkit drops out of "toolkit only" by themselves, and a
buyer tagged `premium` before 08 drops out of "registered non-buyers".
Mailchimp emails only subscribed contacts, so unsubscribed, cleaned and
archived contacts are skipped in every segment. With several sessions, 04–06
go to each session's seat tag instead, and the non-buyer rule may need one
segment per session (PENDING B2; `setup` reports how it built them).

Broad sends (the Monthly Letter and other one-off emails to the list) keep
their existing exclusion rules for `webinar` (`docs/mailchimp-automations.md`,
Webinars, rule 6). W1 does not change them.

## 8. The nine-email worksheet

Fill in each row as BF approves the content. Send times come from `plan`
(section 4). The H-notes are under the table.

| ID  | Email                                 | Kind                                   | Audience / segment                                                       | Trigger or send rule (SAST)                       | Subject · preview · body | Merge fields                                          | Sender       | CTA destinations (BF links only)                                    | Holds and checks                                                                                               |
| --- | ------------------------------------- | -------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------- | ------------------------ | ----------------------------------------------------- | ------------ | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| 01  | Seat confirmation and joining details | Flow: one journey per session          | Whoever gets that session's seat tag                                     | Immediately, when the seat tag is first added     | PENDING (BF)             | FNAME, fallback "friend"                              | PENDING (BF) | `/conversation/join`, `/conversation/calendar.ics`                  | H1. The join link only, never the Zoom address. Registration mode: say that Zoom emails the personal link (B3) |
| 02  | Toolkit delivery and invitation       | Flow                                   | Whoever gets the toolkit tag                                             | Immediately, when the toolkit tag is first added  | PENDING (BF)             | FNAME, fallback "friend" (the first name is optional) | PENDING (BF) | The toolkit link (B4), `/conversation`                              | H1. The toolkit opens without logging in                                                                       |
| 03  | Invitation                            | Campaign                               | `<event ID>: toolkit only`                                               | First session's date minus 3 calendar days, 10:00 | PENDING (BF)             | FNAME, fallback "friend"                              | PENDING (BF) | `/conversation`                                                     | Someone who saved a seat after asking for the toolkit has left the segment                                     |
| 04  | Reminder                              | Campaign; one per session with several | `<event ID>: registered`; with several sessions, that session's seat tag | 24 hours before the session starts                | PENDING (BF)             | FNAME, fallback "friend"                              | PENDING (BF) | `/conversation/join`, `/conversation/calendar.ics`                  | Scheduled at the time `plan` printed                                                                           |
| 05  | Joining instructions                  | Campaign; one per session with several | As 04                                                                    | 1 hour before the session starts                  | PENDING (BF)             | FNAME, fallback "friend"                              | PENDING (BF) | `/conversation/join`                                                | Registration mode: remind people to use the link Zoom emailed them (B3)                                        |
| 06  | We're live                            | Campaign; one per session with several | As 04                                                                    | At the session start                              | PENDING (BF)             | FNAME, fallback "friend"                              | PENDING (BF) | `/conversation/join`                                                | The join link works (checked on launch day)                                                                    |
| 07  | Replay and offer                      | Campaign                               | `<event ID>: registered`                                                 | Last session's date plus 1 calendar day, 09:00    | PENDING (BF)             | FNAME, fallback "friend"                              | PENDING (BF) | `/conversation/replay`; `/premium` only with an approved offer (B8) | H2, H5                                                                                                         |
| 08  | Offer questions                       | Campaign, only with an approved offer  | `<event ID>: registered non-buyers`                                      | Last session's date plus 4 calendar days, 09:00   | PENDING (BF)             | FNAME, fallback "friend"                              | PENDING (BF) | `/premium`, `/conversation/replay`                                  | H3, H4, H5                                                                                                     |
| 09  | Last day                              | Campaign, only with an approved offer  | `<event ID>: registered non-buyers`                                      | The offer-end date, 09:00, before the offer ends  | PENDING (BF)             | FNAME, fallback "friend"                              | PENDING (BF) | `/premium`, `/conversation/replay`                                  | H3, H4, H5. Must go before the offer ends                                                                      |

**For every email**

- **Links**: write them in full on `https://www.bouncing-forward.com`, for
  example `https://www.bouncing-forward.com/conversation/join`. With several
  sessions, add `?session=<id>` to that session's join and calendar links. The
  toolkit link is the approved file's address on the site (PENDING B4). Never
  the Zoom address, never a Preview or `vercel.app` address: `check` reports
  them.
- **Greeting**: insert the first name with Mailchimp's merge tag `*|FNAME|*`
  (or Personalize → First name). Never type a placeholder such as
  `<<First Name>>`: it is sent as typed. Contacts without a first name read
  "friend" (section 6.1).
- **Sender**: PENDING from BF. The existing journeys send from
  `info@bouncing-forward.com`, on the authenticated domain. Use one sender and
  reply-to address for all nine unless BF decides otherwise.
- **Footer**: keep Mailchimp's standard footer with the unsubscribe link on
  every email.
- **Times**: SAST. Mailchimp shows times in the account's time zone; `check`
  compares it with SAST, so convert if they differ.
- **Meeting mode (B3)**: in registration mode the join link opens Zoom's
  registration page and Zoom emails each person their own link, so 01 and 05
  must say so. Never paste anyone's personal Zoom link into an email.

**Holds and checks**

- **H1, journeys first.** Switch on journey 01 (for every session) and journey
  02 before the campaign goes live in Production.
- **H2, hold 07** until the replay works: `BF_WEBINAR_REPLAY_URL` is set in
  Production, the site has been redeployed and `/conversation/replay` plays the
  recording. If 07 then goes later than 08's planned time, move 08 after it.
- **H3, sample buyers before 08 and 09.** The day before each one, open
  "registered non-buyers" and check that a few known buyers are not in it, and
  that the people in it do not carry `premium`. PENDING: today's `premium`
  contacts still have to be checked against BF's Stripe payments (decision
  sheet C).
- **H4, buyers who paid with another address.** If a registrant paid with a
  different email address, add this event's no-offer tag to the contact they
  registered with. Never add `premium` by hand: it sends the Book Package
  access-code email and marks them as a buyer. Never import buyers who are not
  on the list.
- **H5, the offer.** Only with an approved offer (B8). In Stripe, the promotion
  code is restricted to the Book Package price, expires at
  `BF_WEBINAR_OFFER_ENDS_AT` and is **never 100% off**: the site treats a
  checkout that needed no payment as a full purchase, which grants the Book
  Package and sends its access-code email. Without an offer, 08 and 09 are not
  sent and 07 carries the replay only.

## 9. Launch order

**Before launch day**

1. BF's approvals (decision sheet B) are merged and the reviewed W1 change is
   in `main`. Production is still off.
2. The rehearsal is done (section 10), or you have chosen the final real check
   on Production instead (launch-day step 8; PENDING, decision sheet C).
3. The Upstash Production database and its settings are in place (section 5).
4. Mailchimp: `setup` and `drafts` have run, journeys 01 and 02 are built and
   off, every email is written, and `check` is clean.
5. Stripe, if there is an offer: the promotion code follows H5.

**Launch day, in this order**

1. Run `config-check` and `plan` with the Production values (section 4) and fix
   any problem.
2. Switch on journey 01 (every session) and journey 02 in Mailchimp.
3. In Vercel Production add `BF_WEBINAR_ZOOM_URL` and the offer settings, then
   `BF_WEBINAR_STARTS_AT` last. Redeploy.
4. Open `https://www.bouncing-forward.com/conversation` on your phone: the open
   state, the right date and time in SAST, both forms. Open the join link once
   and check it reaches the right meeting. Download the calendar file and check
   the time.
5. Check every email body and where each link goes: `check` must be clean, and
   open each draft's links yourself.
6. Confirm the promotion in Stripe (H5).
7. Schedule campaigns 03–06, 08 and 09 in Mailchimp at the times `plan`
   printed, and hold 07 (H2). Confirm the schedule of all seven in Mailchimp's
   campaign list.
8. Run `launch-check` and fix anything it reports (07 shows a warning while it
   is held). If you chose the final real check, sign up once with a fresh
   address you own and see email 01 or 02 arrive.
9. Announce. Only the owner announces.

**After the event**

1. When the replay works, add `BF_WEBINAR_REPLAY_URL` in Production, redeploy,
   check `/conversation/replay`, then schedule 07 (H2).
2. Before 08 and before 09: H3 and H4.
3. Switch journeys 01 and 02 off once the last session has started: no new
   seat or toolkit tags can arrive after that.
4. Switch the campaign off (section 3) only when BF no longer wants the pages
   up, and only after the last email: the emails' links answer "not found" once
   it is off.

## 10. Rehearsal (owner-run)

Mailchimp is shared between Preview and Production (owner decision,
9 September 2026), so a real sign-up anywhere adds a real contact to the live
audience and starts the live journeys. Automated tests therefore use a fake
Mailchimp; only you make real sign-ups. This check is the only proof that the
emails arrive: a success screen does not prove delivery.

**Before you start**

- BF's approvals are merged, so the campaign can switch on.
- The Preview settings for branch `claude/w1-webinar-journey` are in place
  (section 3): a far-future start on a quarter hour, a test meeting you own and
  the Preview Upstash database.
- Journeys 01 and 02 are built with BF's approved emails and switched on. They
  are the real journeys.
- The per-address Mailchimp restriction seen on 11 September has lifted
  (PENDING, decision sheet C).
- Two fresh addresses you control, never used with BF before. Plus-addresses of
  your own mailbox work: `you+bf-e2e-seat1@…` and `you+bf-e2e-kit1@…`.

**The check**

1. On your phone, open the Preview's `/conversation`: the open state, the time
   in SAST, both forms. On a computer, use both forms with the keyboard only.
2. Address A: save a seat. On the confirmation, check the join link, the
   calendar file and the Google Calendar link. In the inbox, email 01 arrives
   from the right sender and reply-to, greets you by first name, and every link
   goes to `www.bouncing-forward.com`. The join link in the email answers "not
   found" until Production is switched on: that is expected.
3. Address B: request the toolkit **without** a first name. Email 02 arrives,
   the greeting reads "friend", the toolkit opens without logging in, and the
   invitation link goes to `/conversation`.
4. In Mailchimp: A has the seat tag, B has the toolkit tag, and both have
   `webinar` (they were new). A is in "registered" and "registered non-buyers";
   B is in "toolkit only".
5. With address B, now save a seat too. B receives email 01, leaves "toolkit
   only" and joins "registered". This proves email 03 skips people who
   registered after asking for the toolkit.
6. Add this event's no-offer tag to A by hand. A leaves "registered non-buyers".
   This proves the H4 reconciliation; the tag starts nothing.
7. Record the results with the date. Write the addresses masked
   (`you+bf-e2e-…`), never in full.
8. Clean up: archive A and B in Mailchimp (in the audience's contact list,
   select the two contacts and choose Archive) and record that you did. Never
   remove contacts in bulk by a shared tag.

**The alternative** (PENDING your choice, decision sheet C): skip the Preview
rehearsal and make one final real check on Production after switching on and
before announcing (section 9, launch-day step 8), with the same cleanup.

## 11. Rollback

1. **Stop the mail.** In Mailchimp, pause journeys 01 and 02 and unschedule
   every scheduled campaign of the event (03–09). Taking the website down does
   not stop emails Mailchimp has already been told to send.
2. **Switch the site off.** In Vercel Production delete `BF_WEBINAR_STARTS_AT`
   and redeploy. Every new address answers "not found"; nothing else on the
   site changes. If the whole site is broken and visitors are affected now,
   first promote the previous good deployment (`docs/ROLLBACK.md`, step 2).
   That deployment may still carry the settings it was built with, so check
   afterwards that the campaign addresses answer "not found".
3. **If the code is at fault,** revert the W1 pull request on `main` through
   the normal workflow (`docs/ROLLBACK.md`, step 3). Never edit `main` directly.
4. **Check Production:** the new addresses answer "not found", `/webinar` still
   goes to the homepage, and the 7 Step Journal form, the Full Assessment and
   the Book Package still work.
5. **What cannot be undone:** emails already sent cannot be recalled, and tags
   already added stay. To remove test contacts, use `cleanup` (only the tool's
   own recorded addresses) or archive the contact by hand. Never remove contacts
   in bulk by a shared tag.
6. Write the incident note (`docs/ROLLBACK.md`, step 7).

## 12. Next event (rollover)

1. A new event ID (`webinar-YYYY-MM-DD`) and new tags (a seat tag per session,
   a toolkit tag, a no-offer tag) go into the code with BF's approved wording,
   through a reviewed pull request. The finished event's tags join the
   never-reuse list in the code.
2. **Never reactivate or reuse an October tag** (`webinar-oct21-1000`,
   `webinar-oct21-1900`) or any earlier event's tag. Past registrants already
   carry it, so the journey would never fire for them, and the old cohort would
   leak into the new segments.
3. Build new journeys 01 and 02 on the new tags (contacts enter once). Leave the
   old journeys off and do not edit them for the new event.
4. Run `setup` and `drafts` again. They create the new event's tags, segments
   and drafts and leave the old ones alone.
5. Replace the settings: the new start and meeting address. Delete the old
   replay address, offer end and offer code.
6. The generic `webinar` tag stays as it is: an exclusion, never a trigger.
7. The W2 report will have its own reset. It does not prepare the emails for a
   new event.

## 13. Privacy review — PENDING (B11)

**What the campaign collects and where it goes**

- The seat form: first and last name, email, optional country and the chosen
  session (as a tag) go to Mailchimp, for emails 01 and 04–07 and, for
  non-buyers, the offer emails 08 and 09.
- The toolkit form: email and optional first name go to Mailchimp, for emails
  02 and 03.
- Zoom: the join link hands the visitor's browser to Zoom. In registration
  mode, Zoom collects its own registration details.
- The replay host (PENDING B9): a link only; the site sends it nothing.
- Upstash: short-lived scrambled counts of IP addresses and email addresses,
  deleted within an hour.
- Vercel: hosting, as today.

**What `/privacy` says today** (last updated 11 September 2026): Mailchimp sends
the weekly note and the Monthly Letter ("That is all we use them for"), and the
services named are Mailchimp, Stripe, Vercel and Amazon. It mentions no event
emails, Zoom, replay host or Upstash.

**For BF to decide (B11):** whether and how to add event wording; whether the
change is important enough to tell subscribers by email, as the privacy page
promises for important changes; and the new "Last updated" date. W1 changes
`/privacy` only with wording BF has approved. An existing automated check pins
the current "Last updated" line and would be updated in the same approved
change.

Recorded separately, outside W1: the privacy page says "We do not use an
analytics tool", while Vercel Analytics runs on every page, the new ones
included.

## 14. Known gaps

1. **One record of registrations until W2.** Mailchimp is the only record of
   who signed up; the site keeps no copy. If a contact is deleted in Mailchimp,
   that sign-up is gone. W2 adds storage. PENDING your acceptance (decision
   sheet C).
2. **The `webinar` tag is never removed (A9).** Someone whose event sign-up put
   them on the list keeps `webinar` even if they later ask for the 7 Step
   Journal, take the Full Assessment or buy, so a broad send that excludes
   `webinar` leaves them out of mail they later asked for. No code removes it;
   changing that needs an owner decision on the broad-send rules, outside W1.
3. **Mailchimp schedules only on quarter hours** (:00, :15, :30, :45). That is
   why the site refuses a start that is not on a quarter hour, and why every
   planned send time is on one.
4. **The Mailchimp plan must allow scheduling** (and the journeys). PENDING
   (decision sheet C); `check` warns when the plan type cannot schedule.
5. **Moving the date does not move the emails.** After a date change, run
   `plan` again and reschedule every campaign by hand.
6. **The tool cannot see journeys 01 and 02.** You check their emails by eye
   and in the rehearsal.
7. **A success screen does not prove an email arrived.** Only a real inbox
   (section 10) does.
8. **Rehearsal emails link to Production**, which answers "not found" until
   launch.
9. **Buyers who paid with a different address** stay out of 08 and 09 only if
   you add the no-offer tag (H4).
10. **Several sessions** need a journey 01 and campaigns 04–06 per session, and
    possibly one non-buyer segment per session (PENDING B2 and `setup`'s
    report).

## 15. Where things live

- Event facts, tags and setting names: `src/lib/webinar-campaign/campaign.ts`.
- Page wording (PROPOSED until BF approves):
  `docs/content/page-copy/webinar-campaign.md`, mirrored in
  `src/lib/webinar-campaign/copy.ts`.
- The operations tool: `scripts/webinar-campaign.mjs`.
- The Mailchimp playbook: `docs/mailchimp-automations.md` ("New-event procedure
  — W1 campaign").
- Environments and proofs: `docs/ENVIRONMENT-PARITY.md`. Architecture:
  `docs/TECH-ARCHITECTURE.md`.
- Rollback: `docs/ROLLBACK.md`. Handling settings safely: `docs/ENV-VARS-SAFETY.md`.
