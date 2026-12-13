# Mailchimp automations — Bouncing Forward

The website tags every subscriber by where they came from. Two
automations in Mailchimp complete the loop. Set each up once; they run
forever.

The site sends these tags automatically:

| Tag                         | Set when…                                             |
| --------------------------- | ----------------------------------------------------- |
| `newsletter`                | someone submits the "Send me the 7 Step Journal" form |
| `full-assessment`           | someone completes the Full Assessment and gives email |
| `premium`                   | someone buys the $9.99 Book Package (via Stripe)      |
| `webinar` + one session tag | someone registers on /webinar (see Webinars below)    |

---

## Automation A — "All In welcome" (the one Heather described)

**Trigger:** Tag added → `full-assessment`
(Mailchimp: Automations → Create → Customer Journeys → Start point
"Tag added" → choose `full-assessment`.)

**Email 1 (immediately):** subject along the lines of
_"You're all in — here's everything."_ Body links the deliverables,
which are already hosted on the site:

- Book summary:
  `https://<your-domain>/downloads/all-in/bouncing-forward-book-summary.pdf`
- Monthly Letter No. 1:
  `https://<your-domain>/downloads/all-in/monthly-letter-1.pdf`
- The Walking Pages (worksheet for Letter 1):
  `https://<your-domain>/downloads/all-in/monthly-letter-1-the-walking-pages.pdf`
- Their library (everything incl. the 9 course worksheets):
  `https://<your-domain>/all-in#library`

Linking beats attaching: no size limits, and when a file is updated
the link stays current.

## Automation B — "The 7 Step Journal" (newsletter welcome)

**Trigger:** Tag added → `newsletter`

**Email 1 (immediately):** deliver the 7 Step Journal —
`https://<your-domain>/downloads/BF-7-Step-Reflection-Journal.pdf` —
and say the monthly note will follow. (The site already offers this
download on the success screen; the email doubles it and starts the
relationship.)

---

## Automation C — "Book Package access code" (Premium buyers)

**Trigger:** Tag added → `premium`
(the Stripe webhook adds this tag automatically after payment.)

**Email 1 (immediately):** Heather's access-code email
(BF_Premium_Access_Email), with `[ACCESS CODE]` replaced by the
first code in `PREMIUM_ACCESS_CODES`. The buyer is now also on
the list for the weekly note and the Monthly Letter — exactly as
the brief specifies.

---

## Webinars — one confirmation workflow per session

The confirmation workflow below is for the historical October live event.
Recorded webinar workbooks on `/webinar` use `webinar-workbook` and a tag for
each recording, currently `webinar-everyone-thinks-youre-fine`. The tags count
unique audience contacts even when the same address requests access again.
Workbook requests add new contacts as non-subscribed by default and preserve
existing subscription statuses. Access opens on the site after a successful
contact and tag write.

Leave `WEBINAR_WORKBOOK_SINGLE_OPT_IN` off unless single opt-in is approved for
this audience. Verify that contact creation, subscription, and the workbook
tags will send no automated email.

On the branch's protected Vercel Preview, set
`WEBINAR_WORKBOOK_PREVIEW_MODE=mock` to simulate the workbook signup. It makes
no Mailchimp request and labels the simulation in the browser. Without this
setting, the Preview endpoint refuses workbook registration. Before pushing,
confirm that other paths on this branch cannot use the shared live audience.
Use branch-scoped Preview settings that remove live Mailchimp access or
select an isolated test account/key and audience with no sending automations.
Keep `BF_MANAGER_MAILCHIMP` off, use TEST Supabase credentials and sandbox
Stripe credentials, and scope the Preview's workbook signing secret separately
from Production.

Set up once per webinar, before the registration page goes live.

**What the site sends** (`/api/webinar`, configured in `src/lib/webinar.ts`):

- Merge fields: `FNAME`, `LNAME`, `COUNTRY` (see "Audience fields" below).
- Tags: `webinar` (generic — used only to exclude registrants from broad
  sends) **plus exactly one session tag**, e.g. `webinar-oct21-1000`.
- Status: subscribed. A previously unsubscribed/archived person who
  registers is restored (explicit opt-in), so the journey can reach them.
- After `WEBINAR_ENDS_AT` the historical live-registration API stops
  accepting registrations.

**Rules (these prevent the 21 Oct issues):**

1. **One journey per session tag.** Start point: _Tag added_ → the
   session tag. Never trigger on the generic `webinar` tag — anyone from
   a past webinar already has it, so the journey would never fire for them.
2. **Use new session tags for every webinar** (e.g. `webinar-nov04-1900`).
   Re-using a tag means past registrants never get the new confirmation.
3. **The Zoom link goes in the confirmation email from day one.** Do not
   publish the registration page until each journey's button has its
   session's Zoom link (the same link as `WEBINAR_ZOOM_LINKS`).
4. **Greeting:** insert the name with Mailchimp's merge tag `*|FNAME|*`
   (or Personalize → First name). Never type a placeholder such as
   `<<First Name>>` — it is sent literally. Contacts without a first
   name get the audience default (see below).
5. **Journey settings:** contacts may enter once; journey **Active**
   (pausing to edit is fine — always resume and re-check status).
6. **Broad sends** (weekly note, Monthly Letter, invites, any campaign
   outside a webinar plan): never send to the whole audience. Send to the
   saved segment **"Broad mail (not webinar-only)"** — match **any** of:
   Tags _is not tagged_ `webinar`; Tags _is tagged_ `newsletter`; Tags _is
   tagged_ `full-assessment`; Tags _is tagged_ `premium`. Owner decision,
   2 December 2026 (gate G2): people who joined only through a webinar get
   webinar emails only. Create the segment once (Audience → Segments).
7. **Links in invites** should point to `/webinar` (so people get the
   tag, confirmation and reminders) rather than straight to Zoom —
   Zoom-direct registrants never reach Mailchimp.

**Audience fields (Mailchimp → Audience → Settings → Audience fields and
\*|MERGE|\* tags):**

- `FNAME` — set **Default merge tag value** to `friend` so a missing
  name reads "Hi friend," instead of "Hi ,".
- `COUNTRY` — no longer needed: the webinar form stopped asking for it on
  12 December 2026 (W4). An existing field can stay. Without one, the site
  saves a sign-up that still carries a country without it.

**Before going live — test with a brand-new address per session**
(e.g. `name+wb1@gmail.com`; a re-used address already has the tag, so
no email fires): register → contact shows both tags and FNAME/COUNTRY →
confirmation arrives with the name and the correct session's Zoom button.

---

## The monthly letters, ongoing

Each new letter is a **regular campaign** (not an automation): send it
monthly to the **"Broad mail (not webinar-only)"** segment (rule 6) — or
only to the `full-assessment` tag if the letter is members-only. Also send each new letter PDF to Sozana so it
is added to the on-site library (one small edit per month).

## Sender email

Automations need a verified From address. Until the business email
exists, Mailchimp lets you verify any address you own — swap it later
under Settings once the domain email is live (then also do domain
authentication: Website → Domains → Authenticate, for deliverability).

---

## New-event procedure — W1 campaign (/conversation)

From the test webinar of 4 December 2026 on, sign-ups happen at
`/conversation` (sprint W1): one page, one registration form, seven emails.
The full operator runbook (settings, launch order, rehearsal, the replay step,
buyers, wrap-up, rollback and the seven-email worksheet) is
`docs/WEBINAR-CAMPAIGN.md`; this section is the Mailchimp summary. The
Webinars section above still describes the ended October event. Its old
invitation link, `/webinar`, now opens the recorded webinar library. New live
invitations use `/conversation`.

**The live site runs in manager mode** (since 3 December 2026): the Webinar
Manager at `/report/webinar` prepares and schedules emails 02 to 07, with the
same tags, segments and times as below, and offers email 01’s HTML to
download (the runbook, section 22). Where this section names
`scripts/webinar-campaign.mjs`, it describes the backup path. The journey for
email 01, the tags and the broad-send rule apply to both.

**Before launch, pause the October journeys.** "Webinar-19" and "Webinar-21"
were still Active on 1 December 2026. Nothing can feed them any more (their
tags are retired and `/api/webinar` answers 410), and pausing is reversible.
At each later wrap-up, pause that webinar's journey 01 too.

**The plan.** Mailchimp's Free plan can neither schedule campaigns nor run
journey 01 (its plan comparison lists Email Scheduling and Marketing
Automation Flows as not included on Free). BF's account is on a paid plan
(confirmed by the owner on 1 December 2026); the tool's `check` reports the
plan type.

**Tags.** The event ID (`webinar-YYYY-MM-DD`, the first session's date) and the
tag names come from `src/lib/webinar-campaign/event.ts`. For the test webinar
(Friday 4 December 2026, 08:00 SAST): event ID `webinar-2026-12-04`, seat tag
`webinar-2026-12-04-0800`, no-offer tag `webinar-2026-12-04-no-offer`.

| Tag                                           | Added by                                                                             | Purpose                                                                                    |
| --------------------------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| `<event ID>-HHMM` (seat tag), one per session | The site, when someone saves a seat                                                  | Starts email 01 for that session                                                           |
| `webinar`                                     | The site, only when the sign-up is what put the person on the list (new or restored) | Broad-send exclusion (see the open decision below); never a trigger                        |
| `<event ID>-no-offer`                         | The owner, by hand                                                                   | Keeps a registrant who paid with a different address out of 06 and 07; never a trigger     |
| `premium`                                     | The Stripe webhook only                                                              | The existing buyer tag (Automation C); keeps buyers out of 06 and 07. Never add it by hand |

Never reuse `webinar-oct21-1000`, `webinar-oct21-1900`, `webinar-nov05` or any
earlier event's tag.

**One journey, 01 "You’re in"**: a Customer Journey (Mailchimp now calls these
Flows) that you build in Mailchimp (the API can neither create nor read it).

- Start point _Tag added_ → the session's seat tag; one journey per session.
- One email, sent immediately: the rendered `01.html` (see "The emails" below),
  with the subject from `index.md` and the preview text field left empty.
- From name **Bouncing Forward**; from and reply-to address
  **info@bouncing-forward.com**.
- Contacts may enter once. Never start a journey on the generic `webinar` tag.
- Switch it on before the page is switched on: a journey reacts only to tags
  added while it is on, so someone who registers while it is off never gets
  email 01, not even by registering again.

**Six campaigns**: regular campaigns that
`node scripts/webinar-campaign.mjs drafts --confirm` creates empty and
unscheduled (06 and 07 only when there is an offer, which needs approved offer
words: placeholders keep the offer hidden, and the tool reports an offer
deadline set before then as a problem). You fill and schedule them; times are
SAST, and `node scripts/webinar-campaign.mjs plan` prints them.

- **02 See you tomorrow** → registered: 24 hours before the start.
- **03 Starting in one hour** → registered: one hour before the start.
- **04 We’re live** → registered: at the start.
- **05 Replay and offer** → registered: the day after, 09:00; held until the
  replay works.
- **06 Your questions answered** → registered non-buyers: four calendar days
  after, 09:00. Only with an offer.
- **07 Last day** → registered non-buyers: the last 09:00 before the offer
  ends. Only with an offer.

With several sessions, 02–04 go out per session, each to that session's own
saved segment, `<event ID>: registered (<session>)`. Each draft holds
`[PENDING …]` placeholders for the subject, preview line and sender name, and
has no reply-to address until you set one.

For the test webinar the planned times are 02 Thursday 3 December 08:00,
03 Friday 4 December 07:00, 04 Friday 08:00, 05 Saturday 5 December 09:00
(held until the replay works), 06 Tuesday 8 December 09:00 and 07 Wednesday
9 December 09:00 (SAST). Its offer words are approved, so 06 and 07 exist and
are scheduled at launch with 02–04. Friends register during Thursday, so the
recommendation is to schedule 02 at Thursday 18:00 SAST instead and check with
`node scripts/webinar-campaign.mjs launch-check --allow-test-times 02`
(`docs/WEBINAR-CAMPAIGN.md` section 17).

**06 and 07 wait for the replay too.** They tell readers that the full
conversation and the offer are on the replay page, which shows neither until
the replay is set. If the replay is not live by the day before 06, unschedule
06 and 07, and schedule them again after 05 once it is
(`docs/WEBINAR-CAMPAIGN.md` section 13.1).

**Segments**: `node scripts/webinar-campaign.mjs setup --confirm` creates
them.

- `<event ID>: registered`: any of the event's seat tags.
- `<event ID>: registered (<session>)`: only with several sessions, one per
  session: that session's seat tag (02–04 of that session).
- `<event ID>: registered non-buyers`: the seat tag, not `premium` and not the
  no-offer tag. With several sessions there is one such segment per session,
  so every non-buyer is in exactly one.

**The emails.** The seven templates are in `docs/content/webinar-emails/`.
`node scripts/webinar-campaign.mjs emails` fills them in for the current
webinar and writes them to `qa-evidence/webinar-emails/<event ID>/` (never
committed): one HTML file per send, and `index.md` with each email's segment,
send time, subject and preview line. Paste each file into its journey or
draft, with the subject from `index.md`, from name "Bouncing Forward" and
reply-to info@bouncing-forward.com. Leave Mailchimp's preview text field
empty (in a draft, delete the `[PENDING preview text]` words): each email
carries its own preview line, hidden at the top of the email. Every link
points to `www.bouncing-forward.com`, apart from Mailchimp's own
(unsubscribe, preferences, view in browser).

**What changes from the October rules, for the new event only:**

- Rule 3: the confirmation email's button and every other joining link use
  `https://www.bouncing-forward.com/conversation/join` (the site sends people
  on to Zoom, and to the replay page from two hours after the end), never the
  Zoom address itself.
- Rule 7: invitations link to `https://www.bouncing-forward.com/conversation`.
- Rules 1, 2, 4 and 5, the audience field default (`FNAME` "friend") and the
  test with a brand-new address per journey still apply.

**Broad sends: an owner decision, and a launch gate (G2).** _Do broad sends
exclude `webinar` permanently or only while an event is open?_ Rule 6 above
says "while an event is open". The site adds `webinar` only to people whose
sign-up put them on the list, and never removes it. **Decided on 1 December
2026** (recorded in `docs/PROJECT-STATUS.md`): people who register only for a
webinar get webinar emails only. Every broad send (the weekly note, the
Monthly Letter, any campaign outside the webinar plan) excludes contacts
tagged `webinar` unless they also carry a broad-consent tag: `newsletter`,
`full-assessment` or `premium`.

- How, in Mailchimp: send a broad campaign to a saved segment whose contacts
  match **any** of these conditions: Tags → contact is not tagged `webinar`;
  Tags → contact is tagged `newsletter`; Tags → contact is tagged
  `full-assessment`; Tags → contact is tagged `premium`.
- If that record is ever reopened, exclude every contact tagged `webinar`
  until it is decided again.
- W1's code changes no broad-send rule.
