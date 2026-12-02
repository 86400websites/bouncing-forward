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
