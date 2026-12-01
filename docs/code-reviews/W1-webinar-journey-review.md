# Codex review brief — W1-webinar-journey

**Dispatch state: ready for independent review (2 December 2026).** The factual fields below were recorded by the builder from the PR; this brief carries no verdict.

## Review target

Repository 86400websites/bouncing-forward. Branch claude/w1-webinar-journey. Sprint record docs/sprint-prompts/W1-webinar-journey.md. Recorded at dispatch (2 December 2026):

- **PR:** #56 — https://github.com/86400websites/bouncing-forward/pull/56
- **Merge-base (origin/main):** `de9d7d031bcb4437844755a043f11a57c89e769d`
- **Reviewed head:** `5d4048039445e4fb4afc82eca1dc4fff59f61bc2` (the code head; later commits on the branch only fill in this brief — check with `git diff --stat 5d40480..HEAD`)
- **Range:** `git diff --name-status de9d7d031bcb4437844755a043f11a57c89e769d..5d4048039445e4fb4afc82eca1dc4fff59f61bc2` — 55 paths (48 added, 7 modified).
- **Code Check** (GitHub Actions run 46769260863, head 5d40480, Node v20.20.2): typecheck, lint, format ("All matched files use Prettier code style!"), unit tests `# tests 124 # pass 124 # fail 0 # skipped 0`, build, audit and gitleaks — pass.
- **Preview deployment** for the head: https://bouncing-forward-iuecgg149-86400-s-projects.vercel.app (deployment 8211569792, state success). The campaign is switched off there unless the owner sets its Preview settings.
- **Local checks** at the head (Windows, Node 24): typecheck, lint, `prettier --check --end-of-line auto .`, `pnpm run test:unit` 124/124, `node scripts/webinar-campaign.mjs self-test` PASS (55 checks), `copy-file --check`, `pnpm build`, `pnpm test:e2e:list` (159 tests in 49 files; 22 webinar-campaign entries for WB-001…WB-016). Local Playwright runs against a production build: see docs/test-reports/2026-12-01-w1-candidate.md.
- **Owner decisions** that change the planning brief: no toolkit (one seat form, seven emails); the test webinar is Fri 4 Dec 2026 08:00 SAST; "approve all" of the words, emails and WB-001…WB-016 (1 Dec); G2 (webinar-only people never get broad sends) and G3 (privacy fixes + recording notice) decided 2 Dec — all recorded in docs/PROJECT-STATUS.md. Not yet done: Preview e2e with owner fixtures, the real-provider rehearsal (WB-015/WB-016 MANUAL).

Compare all paths against the sprint allowlist; document explicit owner exceptions. Verify deployment, CI and review refer to that head. Return a mismatch before reviewing if they disagree.

## Read for context

You are a findings-only reviewer. Follow AGENTS.md, the sprint record, docs/PROJECT-STATUS.md, docs/ROADMAP.md, docs/WORKFLOW.md, docs/SECURITY-CHECKLIST.md and docs/ENVIRONMENT-PARITY.md. Inspect all runtime, test, build, data and configuration changes in the pinned range and relevant unchanged neighboring paths. Keep work read-only; do not install, edit, apply SQL, send mail or write to customer systems.

## Sprint intent

Verify the new dormant-by-default BF event can register, deliver, join, replay and exclude buyers while existing BF journeys retain their contracts. Reporting is W2. No payment-flow replacement. Record any new service configuration and operator-only tasks.

## Checks and evidence

Run pnpm typecheck, pnpm lint, pnpm format:check, git diff --check, node --test tests/unit/critical-fixes.test.mjs tests/unit/webinar-registration.test.mjs, node --test tests/unit/webinar-campaign.test.mjs, pnpm run test:unit, pnpm build and pnpm test:e2e:list in a prepared safe environment. Use the builder's head-matched protected Preview smoke, proofs and full gate records and authorized manual evidence for any writes. Reviewers do not run live provider tests or reset data. For any command that cannot safely run, state why. Check Code Check and Preview against the immutable head and compare baseline failures. No credit for a skipped unit step or a full run with no selected feature tests.

## Hunt list

- Trace legacy /webinar (ended/noindex) and /api/webinar (410), October sessions, existing newsletter journal, Full Assessment/All In and Premium delivery. Confirm eligible BF purchases still grant access and existing retryable webhook failures still ask Stripe to retry.
- Follow the seat sign-up (the toolkit was dropped by the owner on 1 Dec 2026) through actual tag assignment, consent, confirmation and delivery. Check restored/archived/suppressed contacts, repeated submissions, session-specific Zoom registration and stable join/calendar links. Verify no duplicate journey, accidental broad-send enrollment or late sales send to an excluded buyer.
- Review distributed abuse controls, dormant/closed boundaries, provider failure responses, replay and offer deadline, idempotent setup, content/recipient verification and scoped cleanup. Confirm no site or CI path can send/schedule a live campaign as a side effect.
  Inspect input validation, secret/log/client exposure, error hygiene, access and deploy boundaries, copy/design and scope. Identify only regressions introduced or worsened by the range. Never open live-value env files or echo a discovered value.

## Returned record

State confirmed immutable range, scope match, paths inspected, checks run/skipped, current CI/Preview evidence, and serious findings in priority order. Per finding give Blocking or Should-fix, path:line and flow, issue, concrete failure, minimal correction, confidence and deferral disposition. With no findings say **No findings** and give evidence. End with exactly one verdict, APPROVE or REQUEST CHANGES, and restate both SHAs per AGENTS.md. The owner/builder appends the returned record; after substantive changes refresh Preview and repeat independent review.
