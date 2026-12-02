# Sprint implementation prompt — W2 — Bouncing Forward webinar report

Execute this prompt as its own sprint after W1 is accepted. W2 is the proposed second campaign sprint ID. The owner starts this prompt separately.

## Context

You are the senior implementation engineer for Bouncing Forward. CLAUDE.md governs this task. Planning reference is 86400websites/bouncing-forward main de9d7d031bcb4437844755a043f11a57c89e769d. At execution run git remote -v, git status --short --branch, git fetch origin main, git rev-parse origin/main and git log -1 --oneline origin/main. Inspect changed contracts first if the SHA moved. Start from the current verified origin/main on the named isolated branch/worktree. Preserve local edits, attached files and existing branches. Never use the old September docs checkout as the build base. Record baseline results before feature edits. The 11 September NO-GO report is historical; later T2/T3 records superseded individual findings. Establish today's status with current evidence.
Main must also contain the reviewed W1 implementation. Read its actual merged files and record the W1 head, merge SHA, final route map, success responses, form choices, campaign IDs, local timezone and consent rules. If W1 is not on current main, stop before building on the wrong revision. Production event activation is not a dependency.

## Read first

Read CLAUDE.md and AGENTS.md for the two roles, docs/PROJECT-STATUS.md, docs/ROADMAP.md (Universal sprint exit gate), docs/WORKFLOW.md, docs/DESIGN.md, docs/TECH-ARCHITECTURE.md, docs/FEATURE-LIST.md, docs/QA-CHECKLIST.md, docs/SECURITY-CHECKLIST.md, docs/ENVIRONMENT-PARITY.md, docs/ENV-VARS-SAFETY.md, docs/ROLLBACK.md and docs/sprint-prompts/T2-gate-run-and-critical-fixes.md and T3-launch-prep.md. Inspect package.json, playwright.config.ts, .github/workflows/code-check.yml, .github/workflows/preview-tests.yml, tests/e2e/README.md, tests/e2e/harness/{target.ts,preflight.setup.ts,fixtures.ts}. Consult the supplied bouncing-forward-webinar-handoff.html if available. Its Unretire names and historical approvals are reference material only.
Read docs/sprint-prompts/W1-webinar-journey.md, docs/code-reviews/W1-webinar-journey-review.md, docs/WEBINAR-CAMPAIGN.md, docs/SUPABASE-MCP-SAFETY.md, supabase/sql/README.md, docs/templates/SUPABASE-CHANGE-TEMPLATE.md, src/lib/supabase/admin.ts, src/lib/auth/entitlements.ts, src/app/api/health/route.ts and tests/e2e/harness/test-supabase.ts.

## Sprint / Branch

W2 — Webinar report. Branch claude/w2-webinar-report from current verified main including W1. Use a fresh isolated branch. Record the baseline before any change.

## Goal

A BF operator can privately read visits, distinct seat registrations and conversion for the current campaign, broken down by platform. A failed analytics request or missing schema cannot change the existing sign-up result, email delivery, buyer exclusion or purchase. The operator can securely clear one report period before a new event.

## Not this sprint

Keep sitewide Vercel Analytics in src/app/layout.tsx, legacy /webinar, Mailchimp, Zoom, the payment webhook, Premium entitlements, account roles and W1 schedules intact. Exclude attendance, spend, sales, ad pixels, person lists, exports, charts and per-post tracking.

## Files

Inspect the merged W1 form(s), registration API and server-only configuration, src/app/layout.tsx, src/app/privacy/page.tsx and src/app/sitemap.ts, src/lib/supabase/admin.ts, src/lib/auth/entitlements.ts, src/lib/request-origin.ts, src/app/api/health/route.ts, supabase/sql/, tests/e2e/harness/{target.ts,fixtures.ts,preflight.setup.ts,identities.ts}, tests/e2e/features/accounts/no-admin.spec.ts and playwright.config.ts.

Allowed to change:

- New src/app/report/ (server page, login and reset), src/app/api/conversation/arrival/route.ts, campaign-specific tracking components/helpers under src/app/conversation/ and src/lib/webinar-campaign/. In the merged W1 forms/page, mount only on the open branch and add an optional source to both form payloads. In src/app/api/conversation/route.ts and its validator, make only the backward-compatible source and post-acceptance hooks. Map to actual W1 paths at Gate 0; agree any different paths before edits.
- One paired, next-free supabase/sql/NNN_webinar_report.up.sql and .down.sql (NNN is assigned by inspecting current main), supabase/sql/README.md, docs/database-changes/W2-webinar-report.md using the BF database change template. Use a narrowly scoped server-only report store, document its service-role access; keep the entitlement helper isolated.
- tests/unit/webinar-report.test.mjs and tests/e2e/features/webinar-report/. Reuse W1's unit runner. .github/workflows/preview-tests.yml and tests/e2e/harness/{preflight.setup.ts,target.ts,fixtures.ts} only for exact deployment/egress verification if the existing runner cannot establish it; preserve the existing projects and smoke paths. If an independently verified, isolated test setup is unavailable, do not send a credential or perform a test write.
- docs/WEBINAR-CAMPAIGN.md (operator guide and final links), docs/content/page-copy/webinar-report.md, docs/FEATURE-LIST.md, docs/ENVIRONMENT-PARITY.md, docs/TECH-ARCHITECTURE.md, placeholder-only .env.example, docs/PROJECT-STATUS.md, docs/ROADMAP.md, docs/sprint-prompts/W2-webinar-report.md, docs/code-reviews/W2-webinar-report-review.md, docs/test-reports/ for dated evidence, and src/app/privacy/page.tsx only for a necessary owner-approved disclosure.
  If another file is needed, identify its role and the affected behavior before editing. Do not apply Unretire SQL or reuse its migration number.

## Gate 0

Confirm W1 is present and /report is available on current main. Confirm readers (owner/team), access method, first-party collection/retention, owner-authorized reset, final copy and tracking-link destinations. BF historically has no admin role; Premium, a logged-in account, legacy access codes and knowledge of a URL are insufficient. Use the dedicated report gate below unless the target now has a genuine equivalent owner-only authorization system. Record the approved feature lines before writing their acceptance tests. Confirm isolated TEST schema/locator and operator separately by environment, report-password and HMAC-secret names only. Produce the migration and read-only checks first; application of SQL is a separate owner action.

## Task / Steps

1. Baseline W1 end-to-end responses and its disabled state. Verify the Vercel Analytics mount, ordinary user/Premium access, existing /api/health contract and test harness. Inventory SQL objects including deployed TEST schema by permitted read-only evidence. At the planning snapshot 001 and 002 existed under supabase/sql; re-enumerate before reserving the next pair. Record no collisions with legacy tables, functions, policies, or W1's limiter.
2. Implement one shared allowlist. Produce seven copy-ready production URLs by appending ?utm_source=SOURCE&utm_medium=MEDIUM to the canonical BF campaign landing URL (planning origin https://www.bouncing-forward.com, planned path /conversation; verify W1). Keep these eight display rows in order:
   LinkedIn = linkedin/social; Instagram = instagram/social; Facebook = facebook/social; WhatsApp = whatsapp/social; Email newsletter = newsletter/email; Instagram & Facebook ads = meta/paid; LinkedIn ads = linkedin/paid; Other / unknown = fallback.
   Normalize case/space. For paid medium, linkedin maps to LinkedIn ads; meta/facebook/fb/instagram/ig map to Meta ads; unknown paid maps to Other. Otherwise explicit recognized sources (including fb/ig aliases) win. Unknown explicit source maps to Other. Only absent source falls back to whole-domain LinkedIn, Instagram, Facebook social referrers including lnkd.in. Ignore unrelated parameters and never transmit raw referrer/landing URLs.
3. While W1 registration is open, count one visit per campaign per tab. Derive a normalized key client-side, retain it through reload/back/rerender with session storage and safe memory fallback, and send only the key with same-origin JSON keepalive fetch. Handle newly opened tabs with cloned session storage, including a child that visits an intermediate BF page first, and distinguish that from same-tab reload. Ignore test automation, link-preview robots and unactivated prerenders. A blocked counter/fetch/storage never affects either form. Document unavoidable attribution limits in older browsers or when opener history is lost. Use an explicit collection enable switch or equivalent deployment gate so the owner can ship W2 dark and suspend collection independently.
4. Server arrival endpoint chooses W1's campaign. Refuse dormant or disabled collection before work; closed event 409; ignored robot 204; foreign browser 403; wrong media type 415; malformed/unknown source 400; own fail-closed throttling bucket 429 on limit; stored 204 and storage outage 503. Protect new public endpoints consistently with W1. W1 sign-up still accepts old clients with no source. Accept only an allowlisted source, fall back to Other for unknown optional sign-up source. Add an awaited, bounded, non-throwing recording hook only at accepted outcomes including accepted-but-non-emailable seats. Failed/denied submits contribute nothing. Skip campaign report sign-ups for BF's approved test-address convention (+bf-e2e- and any specifically approved operator tests); never discard ordinary plus aliases indiscriminately. Neither reporting failures nor disabled collection may alter W1's status, body, provider calls or timing beyond the bounded write budget.
5. Make the schema additive. One visit row per arrival (campaign, source, created_at); one person per (campaign, person_code) with immutable first accepted source, created_at, nullable first registered_at. Generate person_code on the server via domain-separated HMAC-SHA256 over normalized email (trim, lowercase), with a high-entropy environment-specific key. Do not store email, name, complete URLs, referrer, IP, user agent, device ID or payment information. Treat the keyed identifier as pseudonymous. Atomically upsert on campaign/person so a toolkit request persists first source, contributes zero seats, and a subsequent registration sets registered_at once. Preserve first source on repeat/concurrent submissions. Aggregate in SQL across all rows, including totals above the API row cap. Index by campaign; constrain source/campaign and enforce uniqueness. Return empty rows/zeroes appropriately for the display.
6. Restrict tables and RPCs to a trusted server context. Enable RLS, revoke broad access from PUBLIC, anon, authenticated and default function EXECUTE. Prefer SECURITY INVOKER, fixed search_path, qualified objects, minimal explicit privileges for server operations. Never give browser code a service-role client or accept a client-selected campaign on public writes. Document forward/rollback, deployment order, exact role-denial probes, recovery limits and backup/retention implications. Owner applies in TEST first via the project SQL Editor procedure. Verify no effect on assessments or entitlements. An app rollback does not roll back a database.
7. Build the private, noindex, uncached /report. A missing/weak setting fails closed before any read. For a dedicated gate, use BF_REPORT_PASSWORD (at least 12 chars) and BF_REPORT_SECRET (provision at least 40 random chars), server-only with distinct Preview/Production values. Use constant-time checks, domain-separated HMAC purposes for person and session, expiring signed server-verified session (enforce expiry server-side), and Secure, HttpOnly, SameSite cookie scoped to /report. Rotation invalidates sessions; rotating the person key changes deduplication. Apply a dedicated fail-closed limit to login/reset. Reuse an existing real operator role only if verified. A missing/corrupt/expired session must never trigger protected reads. Avoid CDN/framework caching or static generation of protected data. Support disabled, signed-out, loaded and load-failed states. Display the same event title as W1, three headline values, eight platform rows and a matching total. Conversion = round(100 × distinct registrations / visits); use an em dash for zero visits and allow >100%. Compute total conversion from totals. No fabricated zeroes on database failure. Verify the signed-in table at phone width.
8. Implement operator reset as a same-origin POST with strict Origin validation, authenticated session, retyped password/equivalent fresh auth, bounded input and rate limit. Bind the confirmation to the server-approved campaign AND period shown. Include toolkit-only rows when deriving a period marker or use an explicit version with equivalent guarantees. Guard against stale form, empty-to-nonempty transition, retry, concurrent reset/new arrivals; match the period and clear both tables atomically with a defined transaction boundary. Never touch another campaign, Mailchimp or any commerce/user table. Explain the loss on the confirmation screen; offer a screenshot beforehand. A stale response asks the operator to reload. Report reset does not reset email journeys.
9. Prove in TEST and fixtures before enabling. For destructive TEST checks independently verify both (a) trusted Preview origin, project and revision before sending any secret, and (b) the exact canonical TEST database origin actually configured on the report store before a write/delete. Compare the complete configured origin with an independently pinned expected value. BF's health ref/first-host-label alone is inadequate. Reject aliases, lookalike hosts, credentials, query/path or mismatched config. Use disposable campaigns/data under explicit TEST authority, never a production reset as proof. Keep reset screenshots/evidence free of sensitive information. Supply runbook for copying production tracked links, rehearsal, counts vs Mailchimp, opt-outs, blocked visits, key rotation/retention and rollover.
10. Exit with below checks, operator readout, DB change record, CI/Preview SHA and independent review. Rollback by disabling collectors/report or rolling the app back to W1, verify W1 works, retain additive data by default. Down SQL destroys collected data and is for separately approved recovery after writers stop and backup is verified. Owner handles production migration before activation; launch requires fresh isolated proofs. An event can remain dormant.

## Per-step protocol

1. Inspect the named inputs and current implementation before editing.
2. Make the smallest safe change within the allowed files.
3. Run the exact applicable checks below.
4. Review the diff for regressions, scope and secret exposure without printing values.
5. Commit or push only when this sprint's Git action policy explicitly says YES.
6. Report the completed step, results and open decisions, then stop for the owner's next instruction.
   Owner controls: proceed, pause, status, fix a named item, or skip to a numbered step. A skip needs an approved deferral to a named backlog item. Keep unmet acceptance criteria open.

## Locked inputs

Use W1's accepted campaign config, W1 runbook, existing approved BF privacy/copy/design and the Gate 0 owner decision for the new report presentation. Use BF's actual supabase/sql procedure, privacy posture, no-admin model and tests. Keep the first-party report independent of existing Vercel Analytics.

## Sprint-specific rules

The report contains visits and accepted registrations for this campaign. One person may visit more than once across tabs/devices. Credit belongs to the person's first accepted sign-up of either kind. A blocked visit can leave a registration without a corresponding visit. Do not send PII or pseudonymous identifiers to the client or a third-party analytics tool. Missing credentials for an optional report must never take the live BF site down.

## Safety

Never open, print, copy or edit live env files or the adjacent Environment Variables.txt. Use names only. Treat the Vercel screenshot as a configuration inventory: it shows MAILCHIMP_API_KEY and MAILCHIMP_AUDIENCE_ID scoped to Production and Preview; it does not prove audience isolation, secret validity, project identity or an active journey. Never expose provider/DB/signing keys with NEXT_PUBLIC_. Keep values and sensitive requests out of logs, test output, screenshots and artifacts. No dependency/lockfile changes, production writes, live sends, migration application or release actions under this prompt. Keep existing auth, hosting, CSP, routes and entitlements intact. Explain any required exception before editing an unlisted file.

## Verification

Run at baseline and candidate with existing dependencies in a credential-free or approved isolated build environment:
pnpm typecheck
pnpm lint
pnpm format:check
node --test tests/unit/critical-fixes.test.mjs tests/unit/webinar-registration.test.mjs
pnpm build
git diff --check
pnpm test:e2e:list
Verify Code Check's audit (pnpm audit --prod --audit-level=critical) and CI at the exact head. If a command cannot run safely, name the missing prerequisite and use SHA-matched CI evidence. Never install or modify dependencies to manufacture a pass.

For a verified protected Preview, run pnpm test:e2e:smoke, pnpm test:e2e:proofs and the final pnpm test:e2e using BF's documented harness/preflight and approved owner-controlled test identities. Preview Tests workflow inputs are preview_url, expected_sha and suite (smoke/proofs/full). Run the tests from the candidate revision as well as against its deployment. First independently resolve the exact BF project + deployment origin + head in trusted Vercel metadata before sending a bypass, password or fixture credential. A Vercel hostname pattern, a manually supplied URL or a post-request health check alone is insufficient. Use origin-scoped browser cookies/domain-specific requests; inspect redirects with maxRedirects: 0. Never forward credentials to Zoom, Stripe or another host. For a shared provider without authorized isolation, run fake-provider coverage and leave the real interaction pending. Preserve the six production morning checks. Never mark a partial/filtered run FULL or sitewide GO. Apply BF's existing manual evidence and feature-list reapproval rules.
Candidate: node --test tests/unit/webinar-campaign.test.mjs tests/unit/webinar-report.test.mjs and pnpm run test:unit from the accepted W1 branch contract. Require the actual executed counts. Re-run both W1 forms, original /webinar closure, newsletter, assessment, Premium delivery/access and existing analytics checks.

- Data oracle: one Instagram toolkit + one LinkedIn visit + seat from the same normalized address (submitted twice) gives 2 visits, 1 Instagram registration, 50% total. Probe zero visits, >100%, all eight rows, paid/organic split, mixed case, unknown source, test addresses, >1,000 records and concurrent upserts.
- Browser: each link, one ordinary tab, reload/back, opened child tab directly and via another page, blocked storage, prerender, bot, desktop/mobile, cookies and user-facing errors.
- Access: anonymous/Premium denied; unauthorized SQL roles denied table access and RPC execution. Valid operator access; wrong/expired/tampered credential denied, missing settings off, database failure distinctly shown. No report secret in bundles, URLs, logs or snapshots.
- Reset: wrong origin, wrong password, old campaign, null period after new arrivals, stale form after another operator resets, toolkit-only data, repeat submit, second campaign untouched and registration credited afresh after reset. Show role, aggregate, rollback and isolation evidence from a disposable database or owner-approved TEST. Document any pending provider/SQL proof.

## Git action policy

- Commit: NO (default).
- Push: NO (default).
  An omitted setting means NO. No push to main or another branch, merge, force push, user-work reset or skipped hooks. Owner controls PR publication and merge.

## Report

Return outcome, changed paths, exact commands/results with skips, baseline/head, manual and Preview evidence, issues and owner actions, branch and actual commit/push state, suggested commit message and tracker status. Keep implementation, isolated verification, real operator rehearsal and production activation as distinct statuses. Before merge, fill the paired review brief with the actual PR, immutable merge-base/head, diff, checks and deployment. Independent APPROVE on that head and refreshed review after substantive edits are required. After owner merge, record the authorized read-only production smoke.

## Independent review round (Codex, 2 December 2026)

Codex reviewed PR #58 at `932378f` and returned REQUEST CHANGES with two Blocking findings. Both were confirmed in the code and fixed in the e2e harness. No app code, SQL, dependency or lockfile changed.

1. **The report password could go to a movable alias, and the preflight sent the bypass before its Vercel lookup** (`tests/e2e/features/webinar-report/shared.ts:1038`). Confirmed: the guard accepted any `vercelApi` record, `aliasInUse: true` included, and `preflight.setup.ts` sent `x-vercel-protection-bypass` in its step 1, before the step-3 lookup.
   - The preflight now reads Vercel's record first (step 0), before any request that could carry a secret. Its checks are unchanged; the record gains `vercelApi.checkedBeforeBypass: true`.
   - `reportPasswordRefusal` (new `tests/e2e/features/webinar-report/guards.ts`) releases the password only when the record was written for this target (mode, address, expected commit), the lookup came before any secret, and `PLAYWRIGHT_BASE_URL` is the deployment's own address (`url` equals the host, `aliasInUse` false). Every request of a run is relative to that address, so the run is pinned to one deployment that cannot move. The sign-in page and the start-again form are checked to be on it before the password is typed.
   - Kept, on purpose: the gate's own runs target the branch alias (`tests/e2e/README.md`, "Running the gate again later": the Stripe sandbox webhook reaches only that alias), and the token stays optional. So the preflight still sends the bypass to an alias it has verified, and still runs without a token. Refusing aliases or requiring the token there would change T2/T3's merged contract, which is an owner decision. W2's own credential, and so every W2 line that signs in, refuses an alias and names the address to use.
2. **WB-023's successful reset could erase another rehearsal's TEST counts** (`tests/e2e/features/webinar-report/report.spec.ts:433`). Confirmed: `webinar_report_reset` deletes the campaign's whole period once the marker matches, and the marker proves only that nothing changed since the page opened, not whose rows they are.
   - `expectVisitStored` keeps, in the worker's memory, the visits this run saw stored, by key.
   - `resetOwnershipRefusal` (guards.ts) allows a real reset only when the period's marker shows no sign-up record (the run's test addresses are never counted) and its visits equal this run's, in total and row by row. The real resets are the stale case, the reset and the repeat. Otherwise they are not sent, WB-023 notes why, and nothing is deleted.
   - The refusals still run. They now carry `0.0.0.0`, which can only match an empty period, so even a build that failed to refuse could not delete a row.
   - Residual risk: only a foreign reset during the run, followed by visits that re-create this run's counts row by row, could pass. The harness already serialises shared resources (ENVIRONMENT-PARITY §10). A failed test restarts the worker and empties its count, and WB-023 then leaves the period alone (the safe direction).

**Files.** In the allowlist: `tests/e2e/features/webinar-report/guards.ts` (new), `shared.ts`, `report.spec.ts` and `counting.spec.ts` (a comment); `tests/unit/webinar-report.test.mjs` (§12, three tests); and this record. `tests/e2e/harness/preflight.setup.ts` is allowed "only for exact deployment/egress verification", which is what this change does.

**Explicit exception:** `tests/e2e/README.md`, outside the allowlist. One paragraph documents the lookup-first order and the deployment's-own-address rule for `E2E_REPORT_PASSWORD`. `run-record.ts` is unchanged: guards.ts reads the new field through its own type.

**Checks** (local, Windows, Node v24.15.0, pnpm 10.34.5):

- `pnpm typecheck`, `pnpm lint`, `pnpm exec prettier --check --end-of-line auto .` and `git diff --check` pass.
- `pnpm run test:unit`: 243 tests, 243 pass (240 before, plus §12).
- `pnpm test:e2e:list`: 171 tests in 52 files; WB-017…WB-024 still listed (12 entries).
- `pnpm build` passes.

**Not run:** the Preview e2e. It needs a W2 Preview with the owner's fixtures and `E2E_REPORT_PASSWORD`. To run the report lines, set `VERCEL_TOKEN` and `VERCEL_PROJECT_ID`, and set `PLAYWRIGHT_BASE_URL` to the deployment's own `…vercel.app` address, not the branch alias.
