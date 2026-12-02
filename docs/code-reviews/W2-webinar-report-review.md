# Codex review brief — W2-webinar-report

**Dispatch state: ready for independent review (2 December 2026).** The factual fields below were recorded by the builder from the PR; this brief carries no verdict.

## Review target

Repository 86400websites/bouncing-forward. Branch claude/w2-webinar-report, **stacked on W1** (the PR targets claude/w1-webinar-journey; W1 is reviewed in PR #56). Sprint record docs/sprint-prompts/W2-webinar-report.md. Recorded at dispatch (2 December 2026):

- **PR:** #58 — https://github.com/86400websites/bouncing-forward/pull/58 (base branch claude/w1-webinar-journey)
- **Review base (W1 head, the PR base):** `ab7597d511d5ba2ac700666f7f765ccf2655ff6a`; merge-base of the stack with origin/main: `de9d7d031bcb4437844755a043f11a57c89e769d`
- **Reviewed head:** `932378f7e6e0f6cf52b310dd381d6e4f12ede6b3` (the code head; later commits on the branch only fill in this brief — check with `git diff --stat 932378f..HEAD`)
- **Range:** `git diff --name-status ab7597d511d5ba2ac700666f7f765ccf2655ff6a..932378f7e6e0f6cf52b310dd381d6e4f12ede6b3` — 55 paths (34 added, 21 modified).
- **Code Check** (GitHub Actions run 46848544521, head 932378f, Node v20.20.2): typecheck, lint, format ("All matched files use Prettier code style!"), unit tests `# tests 240 # pass 240 # fail 0 # skipped 0`, build, audit and gitleaks ("no leaks found") — pass. The previous run (46777626054, head 8fa267b) failed only at gitleaks on three generic-api-key false positives; 932378f adds `.gitleaks.toml`, which keeps every default rule and allowlists exactly those two non-secret strings (each explained in the file).
- **Preview deployment** for the head: https://bouncing-forward-39kk56iar-86400-s-projects.vercel.app (deployment 8221508130, state success). Counting and the report are switched off there unless the owner sets their Preview settings.
- **Database:** 003 applied to TEST on 1 December 2026 and proven (docs/test-reports/2026-12-01-w2-test-sql-proof.md; docs/database-changes/W2-webinar-report.md); **not applied to PROD**.
- **Local checks** at the head: docs/test-reports/2026-12-02-w2-candidate.md.
- **Owner decisions:** "approve all" of the words, privacy additions (approved 2 Dec) and WB-017…WB-024; commit, push and the stacked PR authorised. Still open: the four counting-line strings in report-copy.ts marked PROPOSED, and Preview e2e with owner fixtures (`E2E_REPORT_PASSWORD`).

Compare all paths against the sprint allowlist; document explicit owner exceptions. Verify deployment, CI and review refer to that head. Return a mismatch before reviewing if they disagree.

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
