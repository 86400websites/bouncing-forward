# Codex review brief — W1-webinar-journey

**Dispatch state: pending implementation.** Builder completes the factual fields below from the PR at review time. This planning brief carries no verdict.

## Review target

Repository 86400websites/bouncing-forward. Branch claude/w1-webinar-journey. Sprint record docs/sprint-prompts/W1-webinar-journey.md. PR number and URL, merge-base SHA, reviewed head SHA, expected paths, deployed Preview origin, CI runs and manual evidence are pending. At dispatch record the exact values and actual changed-file list from git merge-base origin/main HEAD, git rev-parse HEAD and git diff --name-status BASE..HEAD (substitute the full recorded SHAs). Compare all paths against the sprint allowlist; document explicit owner exceptions. Verify deployment, CI and review refer to that head. A branch alone is insufficient. Return a mismatch before reviewing if they disagree.

## Read for context

You are a findings-only reviewer. Follow AGENTS.md, the sprint record, docs/PROJECT-STATUS.md, docs/ROADMAP.md, docs/WORKFLOW.md, docs/SECURITY-CHECKLIST.md and docs/ENVIRONMENT-PARITY.md. Inspect all runtime, test, build, data and configuration changes in the pinned range and relevant unchanged neighboring paths. Keep work read-only; do not install, edit, apply SQL, send mail or write to customer systems.

## Sprint intent

Verify the new dormant-by-default BF event can register, deliver, join, replay and exclude buyers while existing BF journeys retain their contracts. Reporting is W2. No payment-flow replacement. Record any new service configuration and operator-only tasks.

## Checks and evidence

Run pnpm typecheck, pnpm lint, pnpm format:check, git diff --check, node --test tests/unit/critical-fixes.test.mjs tests/unit/webinar-registration.test.mjs, node --test tests/unit/webinar-campaign.test.mjs, pnpm run test:unit, pnpm build and pnpm test:e2e:list in a prepared safe environment. Use the builder's head-matched protected Preview smoke, proofs and full gate records and authorized manual evidence for any writes. Reviewers do not run live provider tests or reset data. For any command that cannot safely run, state why. Check Code Check and Preview against the immutable head and compare baseline failures. No credit for a skipped unit step or a full run with no selected feature tests.

## Hunt list

- Trace legacy /webinar (ended/noindex) and /api/webinar (410), October sessions, existing newsletter journal, Full Assessment/All In and Premium delivery. Confirm eligible BF purchases still grant access and existing retryable webhook failures still ask Stripe to retry.
- Follow seat and toolkit through actual tag assignment, consent, confirmation and delivery. Check restored/archived/suppressed contacts, repeated submissions, session-specific Zoom registration and stable join/calendar links. Verify no duplicate journey, accidental broad-send enrollment or late sales send to an excluded buyer.
- Review distributed abuse controls, dormant/closed boundaries, provider failure responses, replay and offer deadline, idempotent setup, content/recipient verification and scoped cleanup. Confirm no site or CI path can send/schedule a live campaign as a side effect.
  Inspect input validation, secret/log/client exposure, error hygiene, access and deploy boundaries, copy/design and scope. Identify only regressions introduced or worsened by the range. Never open live-value env files or echo a discovered value.

## Returned record

State confirmed immutable range, scope match, paths inspected, checks run/skipped, current CI/Preview evidence, and serious findings in priority order. Per finding give Blocking or Should-fix, path:line and flow, issue, concrete failure, minimal correction, confidence and deferral disposition. With no findings say **No findings** and give evidence. End with exactly one verdict, APPROVE or REQUEST CHANGES, and restate both SHAs per AGENTS.md. The owner/builder appends the returned record; after substantive changes refresh Preview and repeat independent review.
