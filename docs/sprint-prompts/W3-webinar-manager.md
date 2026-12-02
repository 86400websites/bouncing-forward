# Sprint record — W3 — Bouncing Forward Webinar Manager

Sprint W3 was decided by the owner during W2 (2 December 2026, about 03:30 IST) and built the same day, stacked on W2. This record holds the decisions, the scope, the design and the status; the operator guide is `docs/WEBINAR-CAMPAIGN.md` §22.

## Owner decisions (2 December 2026)

- Build a private page to set up and run every webinar without code changes, redeploys or new sprints: the date and time, the Zoom link, the replay link, the offer deadline and promo code, and **NEW page and offer words every time**, with a preview; **publishing is the owner's approval** of those words.
- Include "start a new webinar", the report reset (clear an earlier webinar's numbers) and the Mailchimp work: properly named campaigns 02–07 with their content, subject and sender filled in, and scheduling. A Mailchimp automation per webinar for email 01 is acceptable where the API cannot build it; keep the owner's manual work low.
- Aim: merge-ready by the end of Wednesday 2 December; Friday's test webinar (4 December 2026, 08:00 SAST) runs through the manager. W1 + W2 (event.ts, the `BF_WEBINAR_*` settings and the operations tool) stay the working backup.
- Later the same day: the test webinar uses a **compressed schedule** ("if there's a 1 day gap, we test with just a 1 or 2 hour gap"), so the page also takes the owner's own send times for emails 05, 06 and 07 (02 already had one). 03 and 04 stay tied to the start: their approved words say "in one hour" and "live now".

## Sprint / Branch

W3 — Webinar Manager. Branch `claude/w3-webinar-manager`, stacked on `claude/w2-webinar-report` (PR #58), which is stacked on `claude/w1-webinar-journey` (PR #56). Built in its own worktree on a local combined W1+W2 snapshot, then rebased onto W2's final head `932378f`.

## Goal

The owner runs each webinar from `/report/webinar` behind the report password: details, words, preview, publish, Mailchimp prepare / schedule / unschedule / check, email 01's HTML and steps, start the next webinar, clear the previous webinar's numbers. With the new switch off, the site behaves exactly as W1 and W2.

## Not this sprint

No change to W1's or W2's contracts in classic mode, the legacy `/webinar`, payments, Premium entitlements, auth, the newsletter journal, sitewide analytics, or the email words (the seven templates stay the owner-approved files; the manager renders them). No multi-session webinars (one session per webinar in v1), no registration mode, no attendance, no sending from the page.

## Files

New: `src/app/report/webinar/` (page, preview, server actions, client forms), `src/app/conversation/landing-body.tsx`, `src/lib/webinar-campaign/{manager,manager-model,manager-store,manager-copy,event-source,mailchimp-manager,email-render,email-templates}.ts`, `scripts/generate-email-templates.mjs`, `supabase/sql/004_webinar_manager.{up,down}.sql`, `docs/content/page-copy/webinar-manager.md`, `tests/unit/webinar-manager.test.mjs`, `tests/unit/webinar-manager-mail.test.mjs`, `docs/database-changes/W3-webinar-manager.md`, `docs/test-reports/2026-12-02-w3-test-sql-proof.md`, this record and `docs/code-reviews/W3-webinar-manager-review.md`.

Changed: every webinar route and page loads its campaign through `event-source.ts` (`src/app/api/conversation/route.ts`, `arrival/route.ts`, `src/app/conversation/{replay/page,join/route,calendar.ics/route}`, `src/app/report/{page,login/route,reset/route,start-again/page}`); the landing page's body moved from `src/app/conversation/page.tsx` into `landing-body.tsx`, so the preview renders the very same component; the seat form gained a preview mode (a disabled button and a note; nothing can send); `/report` links to the manager; `src/lib/webinar-campaign/campaign.ts` names the new setting; `supabase/sql/README.md`; one W1 unit assertion (the seat form's preview button); and the docs: `docs/WEBINAR-CAMPAIGN.md` §22, `docs/ENVIRONMENT-PARITY.md`, `docs/PROJECT-STATUS.md`, `docs/ROADMAP.md`.

## Design

- **The switch.** `BF_WEBINAR_MANAGER` = `on` (trimmed, any case) is manager mode; anything else is classic mode, exactly W1/W2.
- **One source.** In manager mode the live webinar comes only from the database (the current webinar's published copy, SQL 004); every `BF_WEBINAR_*` value in the environment is ignored, so the sources never mix. Missing store or report settings make the campaign invalid (neutral "not available", 503), never silently classic. Per server instance: 30 s fresh cache, last good answer for up to 10 minutes on store failure.
- **Drafts.** `manager-model.ts` checks every draft on save and on read: shape and limits, placeholders, the Zoom and replay hosts, the offer pair and code, the owner's send times, and then W1's own campaign checks on the event the draft would become. The date names the webinar (`webinar-YYYY-MM-DD`, the Mailchimp tag namespace and report key) and never changes; the start time locks once Mailchimp is prepared. Saves and publishes carry the revision the page showed (optimistic concurrency in SQL).
- **Mailchimp.** `mailchimp-manager.ts` ports the operations tool's payloads, guards and checks: tags, the two saved segments, campaigns 02–07 titled exactly as the tool titles them, content from the published words, scheduling at the planned (or the owner's) times in UTC, read-back after every change. It writes only where `VERCEL_ENV` is `production` or `BF_MANAGER_MAILCHIMP` is `on`. Email 01 stays a flow the owner builds by hand (the API cannot build or edit one): the page gives its HTML, subject, trigger tag and five steps.
- **Report reset.** W2's marker-bound reset, offered only for a published webinar EARLIER than the one shown.
- **Access.** The page and every action check W2's report session server-side before any read; the store key, Mailchimp key and Zoom link never reach a browser.

## Safety

As W1 and W2: never open, print, copy or edit live env files; names only. No `NEXT_PUBLIC_` exposure of provider, database or signing keys. No dependency or lockfile changes. No production writes: SQL 004 was applied to TEST only (through the `supabase-dev` MCP, owner-authorised), and production SQL is the owner's step. Tests use fakes only; no test or script calls Mailchimp, Supabase, Upstash or Zoom.

## Verification

`pnpm typecheck`, `pnpm lint`, `prettier --check --end-of-line auto .` (Windows CRLF working tree), `pnpm run test:unit` (all suites), `pnpm build`, `node scripts/generate-email-templates.mjs --check`, gitleaks. Database: README "Verifying 004" plus the TEST proof (`docs/test-reports/2026-12-02-w3-test-sql-proof.md`). Results by head are in the review brief.

## Git action policy

- Commit: YES (owner, 2 December 2026, for the webinar sprints).
- Push: YES, to `claude/w3-webinar-manager` only, with a PR stacked on W2. Never main, never merge, never force-push; the local W1+W2 snapshot commit was never pushed.

## Status (2 December 2026)

Built; SQL 004 proven on TEST; the owner's send times for 05–07 added for the compressed test; independent review, Preview and the owner's approval of the manager's own words (PROPOSED in `docs/content/page-copy/webinar-manager.md`) pending. Production: 003 and 004, the settings and `BF_WEBINAR_MANAGER=on` are the owner's steps (`docs/WEBINAR-CAMPAIGN.md` §22.2).

## Builder's review round (2 December 2026, before the independent review)

Three read-only reviews of `5c9bf6a..5f9b76c` (security and access; Mailchimp and send times; public-site regressions and runtime) found nothing blocking. Classic mode was compared byte for byte with the base on every public route; the exact Friday plan schedules at the right UTC times and a rerun writes nothing. Fixed in the follow-up commit, each with a regression test:

- **Clear the previous numbers** now clears only the webinar the page offers (`previousOf` the shown webinar, which must be a listed one); before, a form naming a made-up later "shown" id could clear the live webinar's numbers.
- **The replay link** refuses a meeting's joining link (the Zoom link itself, or any `/j/`, `/w/`, `/s/`, `/wc/` or `/my/` link): the public replay page prints the replay link, and a joining link may carry the passcode.
- **Planned send times** of 05, 06 and 07 are held to the offer's end and to their order on save, not only the times the owner types; an early offer end now asks for a time instead of Schedule refusing the whole run later.
- **The host's name** is limited to 80 characters (it fills email 07's subject, which Mailchimp's guard caps at 150).
- **`/report` with no live webinar** (manager mode, switched off or nothing published) says so and reads nothing; "start again" goes back to `/report` and the reset is refused. Before, it showed and could reset event.ts's webinar under a headline the owner could not tell apart.
- **The public seat form** takes the preview note as a prop, so `/conversation`'s script no longer carries the manager's words (about 5 KB).
- **Mailchimp order safety:** unschedule and "Check Mailchimp" warn when 06 or 07 would go without 05; a late replay schedules 05 and holds a 06/07 whose time it would overtake, with a "choose a later time" line, instead of refusing everything; a campaign still shown as scheduled up to 15 minutes after its time is treated as going out, not as a refusal.

**Second round (verification workflow, 2 December 2026, five lenses with an adversarial check per finding; 10 confirmed, 1 rejected):** the fixes above held (fuzzed: every crafted clear-numbers pairing over 8 store states; 36 replay-link forms; the report routes with no live webinar; the client import graph; the exact Friday plan and late replays at 10:50–14:50). Fixed in the follow-up commit, each with a test:

- `/report` showed "No webinar is live … publish one" when the webinar database was merely unreadable (a cold instance during a store hiccup): it now says the database couldn't be reached and to refresh; "No webinar is live" is only for nothing published or switched off.
- Details: a planned time exactly at the offer's end is refused with "isn't before the offer ends"; with an early offer end, a planned 07 that isn't after 05 is named in the same save as 06 (it used to appear only after 06 had a time).
- Tests now prove the clear-numbers pairing rule with a real older published webinar (the earlier assertion could not fail), the unreadable-database branch, the deadline boundary, and the unschedule warning's no-op and failure paths.
- Mailchimp: a refused Schedule now still prints which already-scheduled email to unschedule; an email that already went out no longer blocks 05 forever; the hold line no longer advises "choose a later time" when the offer has ended.
- Final pass (a three-lens verification of the second round: 660 fuzzed Schedule runs with no ordering failure; the exact Friday plan unchanged): the hold line checks the clock, so it never says "choose a later time" once no quarter hour fits before the offer ends; the "already went out" warning claims a time for 05 only when Mailchimp already holds 05 as scheduled; a set 06 or 07 is never told to go after an earlier planned email that is itself past the offer end; docs: email 01 refresh for the 40-minute test, the free-Zoom start time, the Upstash redeploy, the last Pay-as-you-go and cloud-recording mentions.
- Owner decisions the same evening: **no new costs**. Upstash on its free plan (checked before every webinar; a free database idle for about 30 days is archived and must be recreated, then the two settings replaced and the site redeployed). Zoom on its free plan: meetings end 40 minutes after the host starts them, so the test runs 40 minutes (08:00–08:40, the meeting started at 07:58), the four page lines that promised an hour or the next morning are reworded in the manager, the recording is made on the host's computer and the replay is the .mp4 uploaded to YouTube as Unlisted, and email 01's existing flow gets the 40-minute email from the manager's download. Mailchimp stays on its paid plan, which scheduling and journeys need.
- Docs: the late-replay advice (unschedule an already-scheduled email before moving it), the two `/report` messages, switching off hides the report's numbers (screenshot first), the time boxes (quarter-hour steps; a date without a time saves as the planned time), and stale comments.

Recorded, not changed:

- **No password retype** for clearing numbers on the manager (W2's "Start again" keeps its retype). The manager's other actions (publish, scheduling mass email, switching off) carry the same weight under the same 8-hour session, so the report password is effectively an admin credential: keep it distinct per environment and private. **Owner decision, 2 December 2026: keep it a tick, no password retype.**
- **The start-time lock** is enforced by the app on each save; a save and a "Prepare" racing in two tabs could still slip a time change through. Prepare and Schedule then refuse on the changed tags rather than send wrongly. A database-side guard (`webinar_manager_save` refusing a time change once `prepared_at` is set) is the follow-up if wanted.
- **Several server instances:** a publish clears its own instance's cache at once; the public pages follow within 30 seconds (the words the page shows the owner). New instances have no stale copy if the store is down at their first read.
