# Codex review brief — W2-webinar-report

**Dispatch state: pending implementation.** Builder completes the factual fields below from the PR at review time. This planning brief carries no verdict.

## Review target

Repository 86400websites/bouncing-forward. Branch claude/w2-webinar-report. Sprint record docs/sprint-prompts/W2-webinar-report.md. PR number and URL, merge-base SHA, reviewed head SHA, expected paths, deployed Preview origin, CI runs and manual evidence are pending. At dispatch record the exact values and actual changed-file list from git merge-base origin/main HEAD, git rev-parse HEAD and git diff --name-status BASE..HEAD (substitute the full recorded SHAs). Compare all paths against the sprint allowlist; document explicit owner exceptions. Verify deployment, CI and review refer to that head. A branch alone is insufficient. Return a mismatch before reviewing if they disagree.

## Read for context

You are a findings-only reviewer. Follow AGENTS.md, the sprint record, docs/PROJECT-STATUS.md, docs/ROADMAP.md, docs/WORKFLOW.md, docs/SECURITY-CHECKLIST.md and docs/ENVIRONMENT-PARITY.md. Inspect all runtime, test, build, data and configuration changes in the pinned range and relevant unchanged neighboring paths. Keep work read-only; do not install, edit, apply SQL, send mail or write to customer systems.

## Sprint intent

Verify optional first-party counting and a private, campaign-scoped report and reset. Preserve W1 and existing site-wide analytics. Record the applied TEST migration revision and production status separately with linked evidence. No expanded site analytics or commerce changes.

## Checks and evidence

Run pnpm typecheck, pnpm lint, pnpm format:check, git diff --check, node --test tests/unit/critical-fixes.test.mjs tests/unit/webinar-registration.test.mjs, node --test tests/unit/webinar-campaign.test.mjs tests/unit/webinar-report.test.mjs, pnpm run test:unit, pnpm build and pnpm test:e2e:list in a prepared safe environment. Use the builder's head-matched protected Preview smoke, proofs and full gate records and authorized manual evidence for any writes. Reviewers do not run live provider tests or reset data. For any command that cannot safely run, state why. Check Code Check and Preview against the immutable head and compare baseline failures. No credit for a skipped unit step or a full run with no selected feature tests.

## Hunt list

- Trace every protected page, aggregate and reset path from an unauthenticated and ordinary Premium account. Verify session validation precedes DB access, cookie scope/expiry/rotation, rate limits, allowed origin and role grants.
- Verify SQL isolation, RLS, RPC access, absence of email/telemetry PII, HMAC normalization, atomic first-source attribution, count above row caps and weighted total conversion. Reconcile toolkit-only, no visit, zero, >100%, disabled collection and report read failures.
- Probe stale/concurrent reset and writes on disposable TEST evidence. Verify both campaign-scoped deletions and period comparison share a transaction. Inspect exact project/deployment origin/HEAD proof before sending a bypass or password, and exact actual TEST database origin proof before any destructive spec. Never run a reset during review.
- Recheck W1's accepted/non-emailable/error responses and provider behavior with analytics down, tab attribution on direct and second-page child entry, existing sitewide Analytics, privacy copy, and absence of report data from public caches, HTML, client bundles, redirects and logs.
  Inspect input validation, secret/log/client exposure, error hygiene, access and deploy boundaries, copy/design and scope. Identify only regressions introduced or worsened by the range. Never open live-value env files or echo a discovered value.

## Returned record

State confirmed immutable range, scope match, paths inspected, checks run/skipped, current CI/Preview evidence, and serious findings in priority order. Per finding give Blocking or Should-fix, path:line and flow, issue, concrete failure, minimal correction, confidence and deferral disposition. With no findings say **No findings** and give evidence. End with exactly one verdict, APPROVE or REQUEST CHANGES, and restate both SHAs per AGENTS.md. The owner/builder appends the returned record; after substantive changes refresh Preview and repeat independent review.
