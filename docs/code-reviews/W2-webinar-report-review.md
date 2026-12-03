# Codex review brief — W2-webinar-report

**Dispatch state: round 3, ready for independent review (3 December 2026).** The factual fields below were recorded by the builder from the PR; this brief carries no verdict. Round 2's returned record (REQUEST CHANGES at `932378f`) and the builder's response are at the end.

## Review target

Repository 86400websites/bouncing-forward. Branch claude/w2-webinar-report, **stacked on W1** (the PR targets claude/w1-webinar-journey; W1 is reviewed in PR #56). Sprint record docs/sprint-prompts/W2-webinar-report.md. Recorded at dispatch (3 December 2026):

- **PR:** #58 — https://github.com/86400websites/bouncing-forward/pull/58 (base branch claude/w1-webinar-journey)
- **Review base (W1's reviewed head, which this branch contains):** `d0d267b2938b501fa0a8d365d38f7a048ddeb8ef`; merge-base of the stack with origin/main: `de9d7d031bcb4437844755a043f11a57c89e769d`. The base branch also carries W1's round-3 brief commit after `d0d267b` (docs only, not in this branch), so the PR's diff starts at their merge-base, `d0d267b`.
- **Reviewed head:** `42cc79e311b3c3f87bbe0c0473e1e30be2ea3c48` (the code head; later commits on the branch are docs only: this brief, the TEST proof's addendum in `docs/test-reports/2026-12-01-w2-test-sql-proof.md` and one sentence in `docs/database-changes/W2-webinar-report.md` — check with `git diff --stat 42cc79e..HEAD`)
- **Range:** `git diff --name-status d0d267b2938b501fa0a8d365d38f7a048ddeb8ef..42cc79e311b3c3f87bbe0c0473e1e30be2ea3c48` — 56 paths (34 added, 22 modified). Against round 2's 55: `.gitleaks.toml` is no longer in the range (W1 now carries the identical file); `tests/e2e/features/webinar-report/guards.ts` (new) and `tests/e2e/harness/preflight.setup.ts` are.
- **Since round 2:** `5c9bf6a` (round 2's brief), `d1f3910` (the fixes, e2e harness only), `eec52d7` (the sprint record's review round), `53a824f` and `42cc79e` (merges of W1's round-2 fixes and its CI note).
- **Code Check** (GitHub Actions run 46950534091, head 42cc79e, Node v20.20.2): typecheck, lint, format ("All matched files use Prettier code style!"), unit tests `# tests 245 # pass 245 # fail 0 # skipped 0`, build, audit and gitleaks ("no leaks found") — pass.
- **Preview deployment** for the head: https://bouncing-forward-li2yjau3u-86400-s-projects.vercel.app (deployment 8235701262, state success). Counting and the report are switched off there unless the owner sets their Preview settings.
- **Database:** 003 applied to TEST on 1 December 2026 and proven, 37/37 (docs/test-reports/2026-12-01-w2-test-sql-proof.md; docs/database-changes/W2-webinar-report.md). After round 2's database note, on 2 December 2026 (19:25 UTC): every stored function body equals the reviewed blob `6deac1d` (5 of 5, line endings aside), and the rollback rehearsal (P9) ran inside a block that rolled itself back: down, nothing left, up, inventory. TEST was unchanged afterwards (the proof's addendum). **Not applied to PROD.**
- **Local checks** at the head (Windows, Node 24): typecheck, lint, `prettier --check --end-of-line auto .`, `git diff --check`, `pnpm run test:unit` 245/245 (critical-fixes 7, webinar-campaign 114, webinar-registration 5, webinar-report 119), the campaign self-test (56 checks) and `copy-file --check`, `pnpm build`, `pnpm test:e2e:list` (171 tests in 52 files; WB-017…WB-024 listed, 12 entries), gitleaks over every branch's history (no leaks). (docs/test-reports/2026-12-02-w2-candidate.md describes the earlier `ee4e276`.)
- **Owner decisions:** "approve all" of the words, privacy additions (approved 2 Dec) and WB-017…WB-024; commit, push and the stacked PR authorised. Still open: the four counting-line strings in report-copy.ts marked PROPOSED; Preview e2e with owner fixtures (`E2E_REPORT_PASSWORD`); and, from finding 1's fix, whether the gate's preflight should also refuse branch aliases for the Vercel bypass (below).

Compare all paths against the sprint allowlist; document explicit owner exceptions. Verify deployment, CI and review refer to that head. Return a mismatch before reviewing if they disagree.

## Read for context

You are a findings-only reviewer. Follow AGENTS.md, the sprint record, docs/PROJECT-STATUS.md, docs/ROADMAP.md, docs/WORKFLOW.md, docs/SECURITY-CHECKLIST.md and docs/ENVIRONMENT-PARITY.md. Inspect all runtime, test, build, data and configuration changes in the pinned range and relevant unchanged neighboring paths. Keep work read-only; do not install, edit, apply SQL, send mail or write to customer systems.

## Sprint intent

Verify optional first-party counting and a private, campaign-scoped report and reset. Preserve W1 and existing site-wide analytics. Record the applied TEST migration revision and production status separately with linked evidence. No expanded site analytics or commerce changes.

## Checks and evidence

Run pnpm typecheck, pnpm lint, pnpm format:check, git diff --check, node --test tests/unit/critical-fixes.test.mjs tests/unit/webinar-registration.test.mjs, node --test tests/unit/webinar-campaign.test.mjs tests/unit/webinar-report.test.mjs, pnpm run test:unit, pnpm build and pnpm test:e2e:list in a prepared safe environment. Use the builder's head-matched protected Preview smoke, proofs and full gate records and authorized manual evidence for any writes. Reviewers do not run live provider tests or reset data. For any command that cannot safely run, state why. Check Code Check and Preview against the immutable head and compare baseline failures. No credit for a skipped unit step or a full run with no selected feature tests.

## Hunt list

- **Round 2's findings at the new head:** the preflight's lookup-before-secret order and the report password's deployment's-own-address rule (`tests/e2e/harness/preflight.setup.ts`, `tests/e2e/features/webinar-report/guards.ts`), and WB-023's ownership check before any real reset. Confirm each fix and that no W2 line can still send the password to an alias or reset rows it did not create.
- Trace every protected page, aggregate and reset path from an unauthenticated and ordinary Premium account. Verify session validation precedes DB access, cookie scope/expiry/rotation, rate limits, allowed origin and role grants.
- Verify SQL isolation, RLS, RPC access, absence of email/telemetry PII, HMAC normalization, atomic first-source attribution, count above row caps and weighted total conversion. Reconcile toolkit-only, no visit, zero, >100%, disabled collection and report read failures.
- Probe stale/concurrent reset and writes on disposable TEST evidence. Verify both campaign-scoped deletions and period comparison share a transaction. Inspect exact project/deployment origin/HEAD proof before sending a bypass or password, and exact actual TEST database origin proof before any destructive spec. Never run a reset during review.
- Recheck W1's accepted/non-emailable/error responses and provider behavior with analytics down, tab attribution on direct and second-page child entry, existing sitewide Analytics, privacy copy, and absence of report data from public caches, HTML, client bundles, redirects and logs.
  Inspect input validation, secret/log/client exposure, error hygiene, access and deploy boundaries, copy/design and scope. Identify only regressions introduced or worsened by the range. Never open live-value env files or echo a discovered value.

## Returned record

State confirmed immutable range, scope match, paths inspected, checks run/skipped, current CI/Preview evidence, and serious findings in priority order. Per finding give Blocking or Should-fix, path:line and flow, issue, concrete failure, minimal correction, confidence and deferral disposition. With no findings say **No findings** and give evidence. End with exactly one verdict, APPROVE or REQUEST CHANGES, and restate both SHAs per AGENTS.md. The owner/builder appends the returned record; after substantive changes refresh Preview and repeat independent review.

## Round 2 — REQUEST CHANGES at `932378f` (Codex, 2 December 2026)

The returned record, verbatim as the owner pasted it (the reviewer's link labels included):

Range and scope. GitHub’s PR head matched 5c9bf6a4bc00a4fd59ce940ba95ff128be46bb08. The W1-head-to-W2-code range contains 55 paths, 34 added and 21 modified. The only later change was docs/code-reviews/W2-webinar-report-review.md, the owner-approved documentation exception. I inspected attribution and counting, both accepted registration outcomes, report authentication and cookies, aggregate reads, reset, migration 003 and its down script, privacy copy, Preview workflow and test harness. The owner approved the privacy disclosure and WB-017–024. Four report strings remain proposed. Changes outside the sprint’s enumerated paths included the webinar skill, existing regression tests, harness README and .gitleaks.toml. The latter retains default rules and makes two exact non-secret exceptions. Branch brief

Checks and evidence. On the detached reviewed head, typecheck, lint, Windows-adjusted Prettier, range git diff --check, the legacy Node suite, the combined campaign/report Node suite, pnpm run test:unit, build and e2e discovery passed. Playwright discovered 171 tests in 52 files, including 12 W2 entries. GitHub confirmed 240 unit passes, zero skips, successful format, build, audit and secret scan, and successful Preview deployment 8221508130 at this head. The previous run failed at the secret scan only. The earlier candidate report describes ee4e276; its test failures do not apply to the reviewed head. Protected Preview smoke, proofs and full e2e remain unverified. Code Check · Preview

Database evidence. The reviewed 003_webinar_report.up.sql Git blob is 6deac1d3332ff1a3d5791bdaf0aaae9396820c22. The owner’s TEST record reports 37/37 checks, including denied reads and RPCs for ordinary roles, aggregation above the API row cap, first-source retention and stale-reset refusal. The SQL places the marker comparison and both campaign-scoped deletes in one transaction. The record does not independently establish the applied blob hash, overlapping two-session behavior or a rehearsed rollback. PROD application remains pending. No SQL was executed during review. TEST proof

1. Blocking — The report-password test accepts a movable Preview alias.
   Location tests/e2e/features/webinar-report/shared.ts:1038, credential release for report sign-in and reset.
   Issue and failure scenario The new password guard accepts any successful Vercel preflight record, including one marked aliasInUse. If the alias moves after preflight, the harness can submit the report password to a different revision. The inherited preflight also transmits the protection bypass before its independent Vercel lookup. W2 now relies on that sequence for a new credential and destructive test.
   Suggested fix Resolve the canonical deployment URL, project, environment and SHA through trusted Vercel metadata before transmitting either credential. Reject aliases and pin subsequent requests to that exact origin. Confidence high. Fix before merge.
2. Blocking — The reset test can erase another rehearsal’s TEST counts.
   Location tests/e2e/features/webinar-report/report.spec.ts:433, WB-023 successful reset.
   Issue and failure scenario The spec checks the TEST host and current event ID, then reads the current period and submits a real reset for it. It never establishes that this run owns the rows. If an earlier owner rehearsal used the same webinar in TEST, its counts are included in the fresh marker and deleted by a successful suite run. The stale-marker guard does exactly what it was designed to do and still permits that deletion.
   Suggested fix Exercise successful deletion against a dedicated disposable campaign or isolated store whose identity is verified before reset. On a shared campaign, limit the spec to non-destructive checks. Confidence high. Fix before merge.

REQUEST CHANGES — review base ab7597d511d5ba2ac700666f7f765ccf2655ff6a · reviewed head 932378f7e6e0f6cf52b310dd381d6e4f12ede6b3

### Builder's response (commits `d1f3910`, `eec52d7`)

Both findings were confirmed and fixed in the e2e harness. No app code, SQL, dependency or lockfile changed. Details are in the sprint record, "Independent review round (Codex, 2 December 2026)".

1. **Blocking, the report password could go to a movable alias.** The preflight now reads Vercel's record first, before any request that could carry a secret (`vercelApi.checkedBeforeBypass: true`). `reportPasswordRefusal` (new `tests/e2e/features/webinar-report/guards.ts`) releases the password only when the record was written for this target, the lookup came first, and `PLAYWRIGHT_BASE_URL` is the deployment's own address (`aliasInUse` false). Every request of a run is relative to that address, and the sign-in and start-again pages are checked to be on it before the password is typed. **Kept on purpose, owner decision:** the gate's own runs still send the bypass to a branch alias the preflight has verified (T2/T3's merged contract; the Stripe sandbox webhook reaches only that alias). W2's own credential refuses an alias. Why the two differ: the bypass is a per-project secret that every deployment of this project already accepts. When a Vercel token is set, the preflight confirms through Vercel's API, before sending it, that the address serves this project, a non-production environment, a READY state and the expected commit. Without a token (optional in T2/T3's contract), it sends the bypass only to the origin that answered 401/403, never across redirects. Vercel moves a branch alias only between that project's deployments of the branch. The report password unlocks one deployment's data path, so it goes only to that deployment's own address. Refusing aliases for the bypass as well would change T2/T3's merged gate contract, so it is left to the owner.
2. **Blocking, WB-023's reset could erase another rehearsal's TEST counts.** `resetOwnershipRefusal` allows a real reset only when the period holds no sign-up record and its visits equal this run's, in total and row by row. Otherwise nothing is sent and WB-023 says why. The refusal checks now carry `0.0.0.0`, which can only match an empty period, so even a build that failed to refuse could not delete a row. Unit tests: `tests/unit/webinar-report.test.mjs` §12.

The database note (not a finding) is answered by the TEST proof's addendum above. Overlapping sessions remain undemonstrated (the MCP runs one call at a time); the advisory-lock design is described there.
