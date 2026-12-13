# Bouncing Forward — Project Status

_Last updated: 13 December 2026 (W4, the owner's own webinar emails and the simple form, is merged and live since today: #63, `63f5e01`. W5, the instruction for copying the webinar system to another website, is pull request #64, not merged. W1, W2 and W3 are merged and live since 3 December)._

## W5 — copy the webinar system to another website — PR #64, not merged (13 Dec)

- **What the owner asked for** (12 Dec, with W4): "a full instruction for us to
  copy the exact webinar system end to end from the report, webinar manager,
  email automations etc so that I can apply this to my other websites too".
- **What it is:** the instruction (`docs/WEBINAR-SYSTEM-COPY-GUIDE.md`), the tool
  Claude Code runs in it (`scripts/copy-webinar-system.mjs`) and the tool's unit
  test. Nothing on this website changes.
- **It works only from `main`:** the guide's first step is a clone of `main`.
- **From then on** a change to the webinar system can make that unit test fail:
  the tool no longer fits the changed code. Correct the tool in the same pull
  request, so that the other websites can still be updated.
- Not tried yet: a copy on real accounts. The guide's trial webinar (part E) is
  that test, once for each website.

## W4 — own webinar emails and the simple form — merged and live (13 Dec, #63)

- **What the owner asked for** (in chat, 12 Dec), to run the live webinar of
  Wednesday 20 January 2027 with it:
  - add each email's HTML in the Webinar Manager, for every webinar anew, with
    one line at each email about the links it must have;
  - the page's other details ("what you'll learn", "what we'll cover" and so
    on) optional;
  - the form down to first name and email, with one sentence under them:
    "You’ll also receive our occasional newsletter. Unsubscribe anytime.";
  - the promo code `BF-Webinar`;
  - everything reviewed and tested, and then a full instruction for copying the
    whole system to the owner's other websites (a pull request of its own,
    after this one).
- **The owner's decisions of 13 Dec:** `/privacy` stays as it is, and W4 changes
  nothing about the newsletter but the sentence under the form: no tag, no
  segment, no broad-send rule. People who register get the webinar's emails
  only (G2, 1 December) until the owner sets the newsletter up.
- **What that changes in earlier decisions:**
  - G3 (privacy): the two notices under the form (what the details are used
    for, and the recording) are gone on the owner's instruction. The standard
    email 01 still carries the recording notice.
  - The optional last name went with the country ("remove everything else from
    the form"). The sign-up address still accepts both, for pages opened
    before the release.
- **Merged** by the owner's decision of 13 Dec as `63f5e01`, after both GitHub
  checks passed on `98e2f3c`. The live site ran it within a minute. Looked at
  read-only, on phone and desktop size: the 20 January page shows the new form,
  without errors; the joining link, the calendar file, the replay page and the
  rest of the site answer as before. Nobody was signed up.
- **For the webinar of 20 January the owner does this in the manager** (runbook
  22.4 and 22.12): empty the closing line, which repeats the newsletter sentence;
  add the seven emails and their subject lines; set the code `BF-Webinar` and the
  offer's end (26 January 2027, 01:59 SAST); save and preview; replace email 01 in
  the webinar's one Mailchimp flow, which stays on; publish; register once with a
  new address; prepare and schedule (unschedule first whatever is already
  scheduled). After the webinar: the replay link, publish, prepare, and **schedule
  again**, or 05 to 07 never go out.
- **Still waiting on the owner:** the manager's new words
  (`docs/content/page-copy/webinar-manager.md`), the changed lines WB-003 and
  WB-004 and the new lines WB-033…WB-037
  (`docs/test-reports/2026-12-12-w4-feature-lines-proposed.md`).
- **Seen on the live site on 12 Dec** (public pages and row counts only): the
  owner runs manager mode, and the 20 January webinar is already published and
  takes registrations on the version before W4. W4 reads it as it is: a
  rehearsal of that upgrade is in `docs/test-reports/2026-12-13-w4-candidate.md`.
- **After the first publish with W4, never put the earlier version back** while
  that webinar is live: its joining link would answer with an error
  (`docs/WEBINAR-CAMPAIGN.md` §15).
- **Independent review (13 Dec), two rounds, both REQUEST CHANGES.** Round 1 found
  seven blocking points and three smaller ones on `9608460`, none in the public
  page or the sign-up. Nine were worked on in `346d5a3`; one is left for later: the
  browser's Back and Forward can leave the manager without asking about unsaved
  changes, so save first (`docs/WEBINAR-CAMPAIGN.md` §22.9). Round 2 looked at those
  fixes only: five are closed, four leave rare cases. **The owner accepted those
  and decided to merge.** What they are, and what to do until they are fixed, is
  at the end of `docs/code-reviews/W4-webinar-emails-and-form-review.md`.
- **Still unverified:** whether Mailchimp keeps an email's HTML exactly as sent.
  If it does not, the manager says so and refuses to schedule (fails closed).
- **Found, not caused by W4:** five page checks of the browser suite expect
  older content than `main` has (PG-002, PG-003, PG-010, PG-011 and PG-018;
  `docs/test-reports/2026-12-13-w4-candidate.md` says what each one expects).
  They are not part of a pull request's automatic checks. They need a small
  sprint of their own, or the approved lines need updating.
- The owner's end-to-end test planned for the evening of 3 December (next
  section) didn't take place then. Nothing here says that one took place later.

## W1, W2 and W3 — approved and merged (3 Dec)

- Codex round 5, 3 Dec (a narrow check of round 4's fixes): **APPROVE** on
  all three, no new findings: W1 at `52fe6cf`, W2 at `52a682e`, W3 at
  `f26088d`. The returned records are at the end of the three review briefs
  (`docs/code-reviews/W1…W3-*.md`). W3's Should-fix (two Prepares at once can
  create duplicate drafts) stays deferred: the owner runs one Prepare at a
  time, in one browser tab, until Prepare is serialised across server
  instances.
- Merged by the owner with merge commits, each after `close-ci` printed CI
  PASS at its PR head: #56 (W1) as `d875722`; #58 (W2) as `f4343af`,
  after it merged main and was retargeted to main (its first main-target
  Preview regression passed: run 47131858104); #60 (W3) the same way,
  after this commit.
- PROD database: the owner applied `003_webinar_report` and
  `004_webinar_manager` in the PROD SQL Editor on 3 Dec, from the reviewed
  files, in one paste. Verified read-only the same day: the 18 objects (4
  tables, 1 sequence, 13 functions) match TEST's proven ones and the reviewed
  files (function bodies compared without carriage returns); no right is left
  to `anon`, `authenticated` or `PUBLIC`; RLS is on with no policies; the
  only policy in `public` is still "own entitlements readable"; the
  manager's single row exists, switched off; every table is empty.
- Live site after #56: `/api/health` reports production on the PROD
  database at `d875722`; `/conversation` answers 404 (dormant), as expected
  with `BF_WEBINAR_STARTS_AT` unset.
- The Fri 4 Dec 08:00 SAST test webinar is postponed (owner, 3 Dec). Instead
  the owner runs an end-to-end test on the live site the same evening,
  through the Webinar Manager: a new webinar with the owner's own Zoom
  meeting, sign-ups through the tracked links with several addresses
  (including a repeat sign-up and an address already on the newsletter list:
  the first real Mailchimp PATCH), the reminders and post-webinar emails,
  the report, then the reset for the next webinar.
- Owner risks for that test: whether Mailchimp keeps each draft's HTML
  exactly as sent is unverified (the first real Prepare shows it; if every
  email is reported changed, Schedule refuses and nothing is sent), and no
  real answer to a PATCH has been seen yet.
- Still open with the owner: the PROPOSED words and W2's GO question listed
  in the round-4 section below, and W3's round-4 Prepare wording (round-5
  section below).
- Follow-ups recorded, not done: serialise Prepare across server instances
  (W3's deferred Should-fix); the ops tool's live self-test guard still
  allows only PUT (W1's round-4 residual); the `</head>` launch-check fix
  (W1's round-3 residual, fails closed).

## Independent review of #56, #58 and #60 — round 5 (3 Dec)

- Round 4 (Codex, 3 Dec): W1 REQUEST CHANGES (one Blocking), W2 APPROVE
  (no findings), W3 REQUEST CHANGES (one Blocking, one Should-fix). The owner
  chose to fix the Blocking findings before merge. Both were confirmed and
  fixed, and each fix was checked by independent reviewers before commit:
  - W1 `52fe6cf`: a contact found by the read is only ever updated
    (Mailchimp's PATCH), never re-created by the add-or-update PUT without
    its `webinar` exclusion.
  - W3 `9863199`: the stored-email check compares the whole email (every
    tag and attribute, styles, a `<title>`'s words, comments) and tolerates
    formatting only, so a hidden join button never counts as current.
  - W2 `696cc8a` (test-only): its report tests' fake Mailchimp learns the
    same update-only PATCH, so W2 and W3 pass with W1's fix merged in.
  - Stack: W2 merged W1 (`52a682e`), W3 merged W2 (`f26088d`), no
    conflicts. Code Check green on each (unit tests 141, 264 and 413);
    CI1's Preview regression passed for W1's code head (run 47100581599).
- W3's Should-fix (concurrent Prepares can create duplicate drafts) is not
  small, so it is deferred, as Codex allowed: the owner runs one Prepare at
  a time until it is fixed.
- Round 5 is a narrow review of these fixes only (each brief's "This
  round's delta"). The returned round-4 records and the builder's
  responses are at the end of the three review briefs
  (`docs/code-reviews/W1…W3-*.md`).
- Owner risk, wider than before: whether Mailchimp stores a draft's HTML
  exactly as sent is unverified. If it changes more than formatting, the
  manager's Prepare reports it for every email and Schedule refuses (fails
  closed). The first real Prepare is the first evidence. Nothing has yet
  sent Mailchimp a real PATCH either: the owner's end-to-end test should
  include a repeat sign-up and an address already on the list.
- The test webinar of Fri 4 Dec 08:00 SAST: on 3 Dec the owner proposed
  postponing it in favour of the owner's own end-to-end test after merge.
- New PROPOSED words (W3, in its sprint record's round-4 section, not
  applied): a clearer Prepare read-back line and update line, and a new
  runbook §22.9 row. They wait on the owner.

## Independent review of #56, #58 and #60 — round 4 (3 Dec)

- Round 3 (Codex, 3 Dec): REQUEST CHANGES on all three PRs: W1 one Blocking
  and two Should-fix, W2 one Blocking and one Should-fix, W3 two Blocking.
  Every finding was confirmed and fixed, and each fix was checked again by
  independent reviewers before commit (W1 `5879634`, W2 `a4fbeef`, W3
  `6cd0d35`; each sprint record's "Independent review round 3"). The
  returned records are in the three review briefs
  (`docs/code-reviews/W1…W3-*.md`).
- main moved: CI1 (PR #57) merged at `58019b1`. W1 merged it (`3d615ae`),
  W2 merged W1 (`2cf00f3`; the preflight and FEATURE-LIST conflicts
  resolved as its brief says), and W3 merged W2 (`708da01`).
- Round 4 dispatched 3 Dec at W1 `3d615ae`, W2 `2cf00f3`, W3 `708da01`:
  Code Check green on each (unit tests 137, 260 and 407), a Preview
  built for each, local checks and gitleaks clean. CI1's Preview regression
  passed for W1's code head (run 47067433928). It marks #58 and #60 failed by
  design, because they target their parent branches, not main.
- TEST database: unchanged since round 3. 004 is proven there, 73/73, with its
  down file rehearsed; 003's stored bodies match the reviewed file, and its
  down file was rehearsed inside a block that rolled itself back. Neither is
  applied to PROD.
- The owner finished the Mailchimp and Vercel setup on 3 Dec. The owner's
  webinar guide (outside the repo) now tells the owner what to do when a
  friend's confirmation says "We can't send email to … right now".
- Waiting on the owner:
  - The round-4 review.
  - The PROPOSED words:
    - W1: WB-009 and WB-010, the runbook's Archived row, the server warning
      and three Outlook findings messages.
    - W2: the four counting strings, WB-023's wording, the README additions
      and the gate-report notes.
    - W3: the manager's words, the public `errors.changed` and `api.changed`,
      and WB-025…WB-032.
  - Whether GO needs one reserved run whose WB-023 clearing proof passes (W2).
  - Whether the gate's preflight should also refuse branch aliases for the
    Vercel bypass (W2).

## W3 Webinar Manager — built, not merged (2 Dec)

- Owner decision, 2 Dec (~03:30 IST): a private page to run every webinar
  without code changes — details, NEW words each time (preview; publishing is
  the owner's approval), Mailchimp prepare/schedule for emails 02–07, start a
  new webinar, clear an earlier webinar's numbers — and run Friday's test
  webinar through it, with W1 + W2 as the backup. Later the same day: the test
  uses a compressed schedule (02 Thu 3 Dec 18:00; 03 07:00; 04 08:00; 05 11:00;
  06 13:00; 07 15:00 SAST on Fri 4 Dec), so the page also takes the owner's own
  send times for 05, 06 and 07 (03 and 04 stay tied to the start).
- Built on `claude/w3-webinar-manager`: the manager `5f9b76c` plus three
  review-fix rounds (`2087f69`, `42d7269`, `1f6b40d`) on W2's `5c9bf6a`, then Codex's round-2 fixes (`e975c51`)
  and W2's head merged in (`4a387fe`), then Codex's round-3 fixes (`6cd0d35`)
  and W2's new head merged in (`708da01`); PR #60 is stacked on W2's PR #58. Sprint record:
  `docs/sprint-prompts/W3-webinar-manager.md`; runbook:
  `docs/WEBINAR-CAMPAIGN.md` §22.
- It ships switched off: with `BF_WEBINAR_MANAGER` unset the site is W1 + W2
  exactly. With it on, every webinar route reads the published webinar from
  the database and ignores every `BF_WEBINAR_*` setting.
- Database: `004_webinar_manager` applied to **TEST** through the
  `supabase-dev` MCP on 2 Dec, refreshed there after the review (finding 5)
  and proven, **73 PASS / 0 FAIL**, the down file rehearsed
  (`docs/test-reports/2026-12-02-w3-test-sql-proof.md`). **Not applied to
  PROD** (the owner's step, after the review; then Claude verifies read-only).
- Checks at `708da01` (Windows, Node 24, and Code Check run 47067210183 on
  Node 22): typecheck, lint, format, unit tests **407/407**, build, the
  email-templates check, gitleaks over the full history (no leaks). Before
  that: three builder reviews, a five-lens verification and Codex's rounds 2
  and 3, all findings fixed or recorded (sprint record). Preview of the head and the review
  target: `docs/code-reviews/W3-webinar-manager-review.md`.
- PROPOSED, awaiting the owner: the manager's own words
  (`docs/content/page-copy/webinar-manager.md`, five more from the review
  round), the public `errors.changed` and `api.changed`
  (`docs/content/page-copy/webinar-campaign.md`) and feature lines WB-025…WB-032
  (`docs/test-reports/2026-12-02-w3-feature-lines-proposed.md`).
- Owner decisions, 2 Dec (evening): clearing an earlier webinar's numbers on the
  manager needs the tick only, no password retype; **no new costs**: Upstash on
  its free plan (checked before every webinar, since a free database idle for
  ~30 days is archived), Zoom's free plan (40-minute sessions, so the test runs
  08:00–08:40 and the page's words say 40 minutes; local recording, replay
  uploaded to YouTube as Unlisted). Mailchimp stays on its existing paid plan,
  which scheduling and journeys need.
- **Owner steps left:** independent review and merge of #56 → #58 → #60;
  `003` then `004` in the PROD SQL Editor; Production settings (Upstash ×2,
  `BF_REPORT_PASSWORD`, `BF_REPORT_SECRET`, `BF_REPORT_COLLECT=on`,
  `BF_WEBINAR_MANAGER=on`) and a redeploy (runbook §22.2); then the test
  webinar in the manager (§22.4–§22.5).

## W2 webinar report — built, not merged (2 Dec)

- Sprint W2 (attribution and the private `/report`) is built on
  `claude/w2-webinar-report`: commit `ee4e276` on top of W1's finished commit
  `5d40480`, and reviewed twice. Its pull request is stacked on W1's PR #56
  (base `claude/w1-webinar-journey`). Evidence:
  `docs/test-reports/2026-12-02-w2-candidate.md`; runbook:
  `docs/WEBINAR-CAMPAIGN.md` §21.
- It ships switched off: nothing is counted until `BF_REPORT_COLLECT=on`, and
  `/report` says it is switched off until its settings exist. The W1 sign-up
  answer never depends on it.
- Database: `003_webinar_report` applied to **TEST** by the owner (SQL Editor)
  on 1 Dec and proven there, **37 PASS / 0 FAIL**
  (`docs/test-reports/2026-12-01-w2-test-sql-proof.md`). **Not applied to
  PROD** (the owner's step, before activation).
- Approved by the owner on 1 Dec ("approve all"): the report words and feature
  lines WB-017…WB-024 (now in `docs/FEATURE-LIST.md` §H). Four report strings
  changed on 2 Dec for accuracy are **PROPOSED**: `counting.on`,
  `counting.off`, `loadFailed.body` and `startAgainNotices.failed`
  (`docs/content/page-copy/webinar-report.md`).
- **Owner steps left:** (1) apply `003_webinar_report.up.sql` in the PROD SQL
  Editor and run its read-only checks (runbook §21.4); (2) the three report
  settings in Vercel Production — `BF_REPORT_SECRET`, `BF_REPORT_PASSWORD`,
  then `BF_REPORT_COLLECT=on` — and a redeploy (§21.3); (3) approve the four
  proposed report strings (§21.10).
- **Operating rule** (runbook §21.7; the `/webinar` skill's mode "new", step 1):
  before preparing a new webinar (a new event ID), open `/report`, take a
  screenshot and use "Start again" while the old event is still current.
- Not yet done: a Preview of the W2 head and a run of the WB-017…WB-024
  acceptance specs (`tests/e2e/features/webinar-report/`, being written; none
  is in `ee4e276`), a real-provider rehearsal, and the independent review
  record of the PR head (`docs/code-reviews/W2-webinar-report-review.md` is
  still the planning brief). Unit tests: 240/240 in the W2 worktree; the
  commit `ee4e276` alone gives 236/240 until the worktree's uncommitted
  updates to the two webinar unit test files are committed (candidate record).

## W1 webinar journey — in progress (1 Dec)

- Sprint W1 runs on `claude/w1-webinar-journey`, branched from `main` at
  `de9d7d0`. Gate 0 baseline: `docs/test-reports/2026-12-01-w1-baseline.md`;
  existing contracts and the locked route map, time zone and tag scheme:
  `docs/test-reports/2026-12-01-w1-step1-contracts.md`.
- Owner approved decision sheet A on 1 Dec (routes, SAST, settings, Upstash
  rate limit on the new sign-up address only, API statuses, restore and
  exclusion rules, page rules, the `WB-` feature-list section, `test:unit`,
  trackers).
- Owner decisions, 1 Dec (evening): a **test webinar on Friday 4 December
  2026** (planned 19:00 SAST, 60 minutes, one shared Zoom link), run like a
  real one; **no toolkit** — one professionally designed one-page landing page
  with a single registration form, so **seven emails** instead of nine; each
  webinar's facts and words live in one file
  (`src/lib/webinar-campaign/event.ts`) driven by a reusable `/webinar` project
  skill; Commit, Push and opening the PR are authorised for this branch (the
  owner still merges); Mailchimp plan can schedule; the October journeys
  "Webinar-19" and "Webinar-21" to be paused by the owner. The event's words are
  PROPOSED until the owner approves them; until then the campaign cannot switch
  on (`EVENT.approved: false`).
- Owner, 1 Dec (later): **page words approved**; the test webinar starts at
  **08:00 SAST** on Friday 4 December (not 19:00). Deadline: W1 and W2
  (including the attribution report) signed off by the end of Wednesday
  2 December, so friends can register on Thursday 3 December.
- Owner, 1 Dec (W2 decisions): the lead may apply `003_webinar_report` to the
  **TEST** Supabase project to prove it (Production stays the owner's step);
  Commit, Push and a PR are authorised for `claude/w2-webinar-report`, stacked
  on W1's PR #56 because of the deadline (W2's prompt asks for W1 on `main`
  first — recorded deviation); a one-sentence Privacy disclosure is drafted for
  approval before any change; the test webinar's offer is the **Book Package,
  no code, ending Wednesday 9 December 2026** (offer words drafted for
  approval).
- Owner, 1 Dec (late evening) — **"approve all"** after reviewing the approval
  page (every email rendered as subscribers will see it): the offer words
  (heading "Take the whole journey with you"; the Book Package facts from
  `/premium`, no code), the replay line "You’ll find this offer here until …",
  the seven email templates (now marked APPROVED), the Privacy page additions
  (W2 branch), the report page words (W2), feature lines WB-001…WB-016 (added
  to `docs/FEATURE-LIST.md` §H) and WB-017…WB-024 (W2), and the shared
  strings. Recommended for the test: schedule email 02 on Thursday 3 Dec at
  18:00 SAST so friends who register that day receive it.
- Owner, 1 Dec (late evening), after the independent review round —
  **gate G2 decided:** people who register only for a webinar get webinar
  emails only. Every broad send (weekly note, Monthly Letter, any campaign
  outside the webinar plan) excludes contacts tagged `webinar` unless they also
  carry a broad-consent tag (`newsletter`, `full-assessment` or `premium`).
  **Gate G3 decided:** the Privacy page additions (approved earlier the same
  evening, W2 branch); two privacy fixes to approved wording — the form line now
  says "the replay and up to three emails about an offer for attendees", and
  the confirmation no longer reveals whether an address had already registered
  (one neutral line for everyone); and a **recording notice** on the landing
  page and in email 01: "The session is recorded for the replay. Questions are
  typed in the chat and Heather reads them out, so only Heather appears in the
  replay." Zoom records the speaker only, without chat or transcript files.
- Exact strings approved on 2 Dec (G3 fixes, from the owner's approval dialog): `seat.purpose` = "We’ll use your details to send your joining link, reminders, the replay and up to three emails about an offer for attendees. Every email lets you unsubscribe."; `seat.confirmedSent` = "Your joining details are on their way to {email}. If you’d already saved this seat, you won’t get a second email — your joining link and calendar file are below."; the recording notice as approved, rendered with the host's full name from event.ts ("…and Heather Meyer reads them out, so only Heather Meyer appears in the replay."). WB-004 reworded to match (FEATURE-LIST change log, 2 Dec).
- Owner, 2 Dec (early morning) — Mailchimp prepared for the test webinar:
  the operator tool's `setup --confirm` created the seat tag
  `webinar-2026-12-04-0800`, the no-offer tag and the two segments; `drafts
--confirm` created campaigns 02–07 (unscheduled); the owner imported the
  seven templates and built the tag-triggered automation "BF Webinar 4 Dec -
  Test Webinar". Owner decision: build a private **Webinar Manager** page
  (sprint W3, stacked on W2) so each new webinar — date, time, Zoom link,
  replay link, offer and promo code, and **new words every time** (preview;
  publishing is the owner's approval) — plus the report reset and the
  Mailchimp campaigns (named, filled and scheduled) are handled without code
  changes or new sprints. Aim: merge-ready by the end of 2 December and run
  Friday's test webinar through it; if it is not ready, Friday runs on W1 + W2
  (event.ts + Vercel settings + the operator tool), which stay the backup.
- Found at Gate 0, not caused by W1: the Morning Check has failed every day
  since at least 22 Oct on PG-005 (the sitemap lists 17 blog posts; the test
  inventory expects 8) — needs its own small fix; Code Check never ran the unit
  tests (no `test:unit` script — W1 adds it); Privacy says "We do not use an
  analytics tool" while Vercel Analytics has run sitewide since 18 Oct.

## CI1 — pre-merge regression checks

CI1 is proceeding in a separate worktree before the webinar merge. Code Check and a verified candidate Preview are the owner’s pre-merge checks on GitHub Free. Hosted setup, independent review, the disposable-PR proof and post-merge Morning Check are pending. See `docs/sprint-prompts/CI1-pre-merge-checks.md`.

## November content — 17 Nov (Heather)

- **Stories:** 3 new cards at the top of /stories, verbatim from
  Bouncing Forward Story Cards_1.docx, images `story-16`…`story-18`.
  Heather (18 Nov): Amy Purdy left out until she sends a better graphic;
  Lindsey Joy Holcomb shown without a country (confirmed).
- **Blog posts 14–17** verbatim from Bouncing Forward Blog Posts
  November.docx, weekly on Fridays: 13 Nov one-change-two-losses (live on
  merge) · 20 Nov the-24-hour-move · 27 Nov responsibility-or-guilt ·
  4 Dec im-fine-is-the-opposite-of-an-ask. New `list` block type for
  bullet lists (optional bold lead). "Reading time" from the doc not shown
  (no field on the site yet).
- **Weekly Notes 13–16** are Mailchimp emails, not site content.

## Where the project stands

The site is **live and selling** at https://www.bouncing-forward.com —
Stripe live mode verified with a real discounted purchase, Supabase
accounts + entitlements in production, three Mailchimp journeys active
from the authenticated info@bouncing-forward.com domain, nine course
videos embedded, and Mohammad's development system installed and
enforced (Code Check on every PR; Supabase MCP dev/prod per
docs/SUPABASE-MCP-SAFETY.md).

## This sprint (4 Sep)

Heather's site-wide fix list applied: full American-spelling sweep,
login-era copy on Home/FAQ/Premium (access-code UI removed from the
Premium page; log in / create account instead — legacy codes still
honoured automatically), blog slug `a-setback-is-not-a-staircase`
(+redirect), Resources gains the 7 Step Journal tool card, Where's
Here? gains the signup block, metadata fixes (Home og description,
Book/Author og:image, own og for Log In/Create Account), `/learn` and
`/workshops` deleted (redirects kept), compass icon refs corrected
(**files must be renamed — see RENAME-THESE.txt**), and the new
**/privacy** and **/terms** pages carrying Heather's copy with every
open detail visibly marked "confirm".

## Webinar wrap-up + registration hardening — 22 Oct

- 21 Oct webinar held. Homepage hero band + promo block removed (hero
  spacing restored to pre-band). `/webinar` stays live (old ads/emails
  link to it) and switches automatically after `WEBINAR_ENDS_AT` to a
  "has taken place" state (noindex); `/api/webinar` returns 410 after it.
  **Superseded 26 Oct (PR #51):** `/webinar` now redirects to the homepage
  (307), so the ended page is no longer served; `/api/webinar` still answers
  410 (recorded 1 Dec in `docs/test-reports/2026-12-01-w1-step1-contracts.md`).
- Team meeting issues (names, links, missing confirmations) reviewed.
  Code fixes: `mailchimp.ts` now actually sends `LNAME` + extra merge
  fields (it silently dropped them); webinar registrants are restored
  like newsletter sign-ups (unsubscribed contacts were tagged but never
  emailed); COUNTRY retry keys on Mailchimp's real 400; session tags live
  beside the Zoom links in `src/lib/webinar.ts`. New unit tests:
  `tests/unit/webinar-registration.test.mjs`.
- Playbook for future webinars + required Mailchimp settings:
  `docs/mailchimp-automations.md` → Webinars.
- Open: `package.json` has no `test:unit` script, so Code Check's unit
  step is skipped (`--if-present`) and no unit tests run in CI.

## Stories — 16 Oct

Six October stories added at the top of /stories, verbatim from
Stories October Posting 1 - 6.docx (Tiffany Aliche, Sree Sreenivasan,
Nora McInerny, Matt Haig, Joan MacDonald, Jia Jiang), with Frank-style
illustrations `public/assets/stories/story-10.png` … `story-15.png`.
Cards now support an optional Compass tag and "Name · Country" line
(older cards unchanged). Open: the doc says twelve cards but holds six,
and ends with a stray illustration brief ("…n open front door with a
welcome mat…") — ask Heather whether a 7th story is missing.

## Content drop — 9 Oct (Heather)

Items 1–4 were settled by the owner on 11 September 2026 (sprint T3, PR #39) and
no confirm marker remains on /privacy or /terms:

1. ~~Legal entity name + country~~ — settled: "operated by 86400" on both pages
2. ~~Refund policy~~ — settled by removing the paragraph (the owner's other site
   states none); the fix-or-refund promise stays
3. ~~Governing-law country~~ — settled by removing the section; Contact is Terms §12
4. ~~Reply-within-30-days promise~~ — settled: "we will reply within 30 days"

Still open:

5. Enterprise page: is the webinar free? keep "partnership with Alliance"?
6. Remove `noindex` from /privacy + /terms — **1–4 are now settled, so this is
   ready whenever the owner says so** (one line in each page's metadata)
7. Darlene: the two free PDFs print the wrong domain
   ("bouncingforward.com" — no hyphen) — fix inside the PDFs
8. Mailchimp journey emails: rename "The First Week" wording (Heather)
9. Privacy intro wording (review Should-fix, 11 Sep): the paragraph above §1
   still says Bouncing Forward "is run by Maher Kaddoura and is part of Half a
   Life", beside "operated by 86400" in §1

## Launch gates still open (Mohammad's system)

- Automated test suite — Phase 0 local preparation done on 8 September 2026
  on `codex/testing-readiness` (uncommitted; Commit/Push: NO): Playwright
  1.63.0 pinned, `playwright.config.ts` with desktop + 390px mobile
  profiles, target preflight that refuses Production/unknown hosts and
  verifies the Preview's project, environment and commit via Vercel's API,
  origin-scoped bypass, two auth-setup roles (free / premium) that fail
  closed without TEST credentials, SM-001 homepage smoke, read-only P1a
  proof, `test:e2e*` scripts, `preview-tests.yml` (manual) and
  `morning-check.yml` (disabled, no cron). Local checks green (typecheck,
  lint, build; Prettier clean on LF-normalised content); SM-001 passed
  locally against `next start` as harness validation only. **Phase 0 is
  not complete:** it still needs commit → push → PR → Preview, the owner's
  Vercel API/bypass values, TEST fixture accounts (in `hmcojplrqoqhyigvtgyp`;
  identities and the token-free verification superseded on 9 Sep — see the
  next bullet), the §12 proofs,
  the smoke pass on that verified Preview, and the setup-PR merge. The
  earlier note about test Supabase keys in Vercel Preview is still not
  verification of database, payment, webhook or email isolation — see
  `docs/ENVIRONMENT-PARITY.md` §3–§5 and §12. `docs/FEATURE-LIST.md` is
  drafted and **awaits owner approval**; no product specs are written and
  the morning check stays disabled. Note: the untracked `development/`
  reference pack fails `prettier --check` (52 files) — keep it out of the
  setup commit or add it to `.prettierignore` by decision.
- 9 September 2026 (same branch, still uncommitted): live host is now
  `https://www.bouncing-forward.com` (apex answers 308 → www; the
  `vercel.app` host still answers directly). Focused fixes prepared for
  review: auth/checkout return addresses only trust our own host names;
  the email-callback return path refuses `//evil.example`; a failed or
  reused reset link now lands on "Reset your password." with a clear
  notice; contact form validates the email and treats only a provider
  confirmation as success; Stripe purchase identification for the
  **shared** Stripe account (`lib/stripe/identify.ts`: one-time mode +
  `metadata.app = bouncing-forward`, with legacy shapes accepted by our
  return address; foreign events answered 200 "ignored", never written or
  emailed; live/test mode checked; the legacy verify route uses the same
  rule). Sitemap corrected (`/podcast` removed; Premium + 8 posts added)
  and the Google verification file added under `public/`. TEST project
  checked through `supabase-dev` (read-only): `entitlements` present with
  RLS, **0 users** — both E2E accounts still to be created; the
  assessment table from migration 001 was never applied there. **Owner
  decision:** Mailchimp, Formspree and legacy access codes stay shared
  between Preview and Production — recorded as non-isolated (§9 manual
  procedure): controlled test identities only, one labelled message per
  run, cleanup recorded, no high-volume abuse tests against them.
  **Incident check owed:** because the old webhook tagged any paid
  checkout on the shared account, verify in Mailchimp whether any
  non-Bouncing-Forward buyer carries the `premium` tag. Live webhook now
  points at `www` (owner change); delivery evidence pending. Owner
  authorised Commit/Push on 9 Sep 2026 and asked to avoid a Vercel API
  token: a read-only `/api/health` identity route now lets the preflight
  verify environment, commit, project and TEST/test-mode wiring directly;
  test identities move to plus-addresses on the owner's mailbox
  (`E2E_OWNER_MAILBOX`); a read-only Mailchimp audit script is provided
  for the owner to run (`tests/e2e/tools/`). Published as `e27a5bf` → PR #36.
  First CI run failed the audit gate on pre-existing Next.js 15.5.20
  critical advisories (GHSA-p293-qw3h-jr36, GHSA-2xp9-vwfh-vxw4) — patched
  by pinning `next` and `eslint-config-next` 15.5.24; Vercel's first
  deployment failed because the git author lacked team access (owner
  fixed). Production Supabase URL configuration set by the owner on 9 Sep
  (Site URL `www`; `/**` redirects for `www` and `vercel.app`). Mailchimp
  audit run by the owner: 9 members, 3 tagged `premium` (30 Aug–2 Sep) —
  owner to match them against Bouncing Forward's Stripe payments.
  `tests/e2e/tools/bootstrap-local-runner.mjs` added so the owner creates
  the TEST fixture accounts and `.env.e2e.local` without values in chat.
  **Preview evidence (9 Sep 2026):** PR #36 green (Code Check + Vercel);
  Preview `bouncing-forward-2d25v8xkf-86400-s-projects.vercel.app` of
  `654444d` verified by the preflight (environment preview, this project,
  TEST Supabase, test-mode Stripe, webhook secret set; protection = Vercel
  Authentication, bypassed via the sanctioned secret); SM-001 passed on
  desktop and 390px; proofs P1a/P6a passed; both fixture accounts signed in
  (premium entitlement added through the TEST connection). **Phase 0 is
  complete pending the owner's merge of PR #36**; the feature list awaits
  approval before any product spec is written.
- 10 September 2026: PR #36 was merged into `main` on 9 September
  (`07ef8c3`) and Production has served that commit since — the Google
  verification file answers 200 and the live sitemap no longer lists
  `/podcast` (both observed read-only). **Phase 0 is complete.** Two
  records are still owed: the owner's one-line dated "setup done"
  confirmation, and the independent review verdict for PR #36
  (`docs/code-reviews/T0-testing-readiness-review.md` still reads "review
  not yet returned" although the PR is merged — record the verdict, or
  note that the review was skipped). **Phase 1:** `docs/FEATURE-LIST.md`
  refreshed to draft v3 at head `07ef8c3` on branch `claude/t1-gate-suite`
  (uncommitted; Commit/Push: NO): one line added (IN-010, the read-only
  deployment identity route `/api/health`, found in code), stale
  statements corrected, per-item DONE/OWED on "Before tests can run";
  **awaiting owner approval** before any product spec is written. Owed
  before the full run (not before approval): bypass-secret rotation, TEST
  Supabase URL configuration for the Phase 2 Preview, the Stripe sandbox
  webhook destination plus one test event, and the Mailchimp read-back
  keys present in `.env.e2e.local`. The morning check stays disabled.
- 10 September 2026 (later): the owner **approved** `docs/FEATURE-LIST.md` v3
  in chat. **Phase 2 complete** on `claude/t1-gate-suite` (uncommitted;
  Commit/Push: NO): one Playwright test per approved line — 136 registered
  tests in 42 files (every line on desktop, read-only lines again at 390 px,
  the 12 MANUAL lines registered with their human steps), shared harness
  helpers (identities, TEST-only admin, Stripe test-mode + signed events,
  Mailchimp read-back, `cleanup` teardown project, `report-rows.mjs`), one
  `data-testid` hook in `auth-form.tsx`. Typecheck, lint and Prettier clean.
  Local read-only dry run against a production build wired to TEST: 40 of 45
  selected lines pass; the 5 failures are real findings — PG-003 scaffold
  line, PG-011 renders 13 FAQ items (line says 14), PG-018 no share image on
  the dynamic pages, PR-002 / PR-004 no rate or guess limits. **Blocker
  found by the scan, not tested:** `/api/newsletter` accepts `source:
"premium"` and so mails the shared access code to anyone (proposed line
  FM-011 awaits approval; fix = allow-list the tag). Next: PR → Preview →
  owner actions 2, 4, 5 and 7 of "Before tests can run" → Phase 3 full run
  on that Preview → report → fix sprint(s) → full re-run → GO/NO-GO.
  **Later the same evening (owner, in chat):** Commit/Push authorised for
  the Phase 2 branch; bypass secret rotated; TEST Supabase Site URL set to
  the gate branch's Preview address with a `/**` redirect for it and a
  wildcard for every Preview of the project; the Stripe sandbox destination
  created at that address with both checkout events (checked read-only);
  setup confirmed done ("Yes setup done"); FM-011 approved as a line, with
  its fix to ship as a separate small PR proven by the suite. **Keep the
  branch `claude/t1-gate-suite` after it merges** — its Preview alias is
  what those settings point at; later gate runs merge `main` into it and
  test its Preview (`tests/e2e/README.md`, "Running the gate again later").
  Committed as `aaf502d` and pushed; the gate alias served that commit
  within a minute and the preflight, SM-001 (desktop + 390 px), P1a and
  P6a passed on it with the rotated bypass secret. Independent review and
  the PR are the owner's next steps; Phase 3 runs in a new session.
- 11 September 2026 — **Launch Gate Phase 3 done: the first full Preview run, and its verdict is NO-GO.**
  Report: `docs/test-reports/2026-09-11-test-report.md`. Target: the gate alias at
  head `8b5460c` (preflight PASS — preview environment, TEST database both
  clients, Stripe test mode, protection bypassed). Final full run:
  **104 passed · 16 failed · 13 skipped · 4 blocked** (64 of 94 approved lines
  PASS, 13 FAIL, 12 MANUAL pending, 5 N/A or blocked). Cleanup green on every
  run (22 of 23 fixtures removed, 1 manual, 0 errors) — no residual test data.
  **The site is in better shape than the first run suggested:** the reported
  password-reset bug and contact-form bug both **fail to reproduce** (AC-003a–g
  and FM-007–FM-009 pass), a real $9.99 test purchase completed end to end with
  the access record written and both downloads opening (PY-001), the shared
  Stripe account's foreign events are ignored safely (PY-012), and every
  server-side gate holds for a visitor and a non-owner (PR-005, PR-007, AC-010–AC-013).
  **Four new findings** (details and severities in the report): (1) a person who
  previously came off the mailing list and signs up again is labelled but never
  put back on the list, so they get no email — this also makes the gate
  non-repeatable, because each run's cleanup archives the test contact
  (FM-002/005/006, High); (2) the buyer's `premium` label — which triggers the
  Book Package access email — is applied best-effort and its failure is
  silently swallowed (FM-010, High, intermittent); (3) a `null` JSON body makes
  `/api/newsletter` answer 500 instead of a friendly 400, and `/api/premium` is
  written the same way (PR-006, Medium); (4) the Course page intermittently logs
  a permissions-policy console complaint from the YouTube embeds at 390px
  (PG-001, Low). Known failures unchanged: FM-011 (approved Blocker),
  PR-001–PR-004 (no rate limits, no human check), PG-003, PG-011, PG-018.
  **Suite corrections made this session (tests only — no file under `src/` was
  touched, and no approved line was edited):** the shared free session was being
  destroyed mid-run because logging that account out ends every session it has;
  four `clearCookies()` calls were discarding the deployment-protection bypass
  cookie and landing on Vercel's sign-in page; a notice check matched Next's
  invisible route announcer; PDF downloads and page waits needed bounded but
  longer limits for a slow link; the Preview's own floating toolbar was
  swallowing a tap at 390px; two checks demanded one exact wording where the
  route legitimately uses either of two polite refusals. Files: `playwright.config.ts`,
  `tests/e2e/harness/{fixtures,pages}.ts`, `tests/e2e/features/accounts/{login,password-reset}.spec.ts`,
  `tests/e2e/features/forms/newsletter.spec.ts`, `tests/e2e/features/payments/{checkout,purchase}.spec.ts`,
  `tests/e2e/features/protection/pr-006-error-hygiene.spec.ts`. **Uncommitted — Commit/Push: NO.**
  PY-003, PY-005, PY-013 and PY-015 were blocked in the final full run by
  FM-010 failing earlier in the same serial file; all four passed in a targeted
  re-run at the same head. **Owner decisions owed:** PG-011 (14 vs 13 questions)
  and approval of proposed line FM-012 (returning unsubscriber), both stated in
  the report.
- 11 September 2026 (later) — **T2 and T3 merged; the site is launch-ready by the
  owner's decisions.** PR #38 (`0b5b66c`, review APPROVE at `48b959a`) shipped the
  suite corrections and the critical fixes: **FM-011 the Blocker is closed on the live
  site** (a `premium` tag can no longer be handed out by the public sign-up), PR-006's
  null-body 500s are gone on all three endpoints, the buyer's tag failure now makes
  Stripe retry instead of vanishing, and a returning subscriber is asked to be
  re-subscribed with the provider required to confirm it. PR #39 (`67a9935`, review
  REQUEST CHANGES at `2b23f42` → fixed → APPROVE at `7aa1819`) shipped the four Amazon
  listings, the six-check morning check (**Morning Check #1: Success**), and the settled
  Privacy/Terms copy (operator 86400; refund and governing-law paragraphs removed;
  30-day reply; dated 11 September; noindex kept by owner decision). GSC verified,
  sitemap submitted, 21 discovered. **Unproven, not disproven:** returning-subscriber
  recovery and buyer `premium` tagging, both blocked by Mailchimp's temporary
  per-address signup restriction on the test mailbox — one controlled sign-up check
  then a full gate run when it lifts. **Owner-deferred, recorded:** PR-001–PR-004
  (Upstash + Turnstile), error tracking, uptime monitoring, the second capture path for
  the primary conversion, the deliberate-failure test of the morning-check email, and
  the three cosmetic items. **Owner decisions open:** PG-011 (14 vs 13), proposed line
  FM-012, lifting noindex on the legal pages, and the Privacy intro wording (review
  Should-fix). Records: `docs/sprint-prompts/T2-*.md`, `T3-*.md`,
  `docs/code-reviews/T2-*-review.md`, `T3-*-review.md`.
- Sentry error tracking — needs the free account + DSN.
- Upstash + Turnstile form abuse controls — needs the two free
  accounts (4 values into Vercel).
- Branch protection saved but unenforced (GitHub free plan, private
  repo) — Mohammad's call on GitHub Team.

## How to resume

Latest canonical code = this tree. Deliverables flow: apply zip →
`pnpm run format:check && pnpm run build` → branch → PR → green Code
Check → merge. Full working history lives in the Claude project
transcripts (see journal).
