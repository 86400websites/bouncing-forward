# Codex review brief — W2-webinar-report

**Dispatch state: round 4, ready for independent review (3 December 2026).** The factual fields below were recorded by the builder from the PR; this brief carries no verdict. Round 3's returned record (REQUEST CHANGES at `42cc79e`) and the builder's response are at the end, after round 2's.

## Review target

Repository 86400websites/bouncing-forward. Branch claude/w2-webinar-report, **stacked on W1** (the PR targets claude/w1-webinar-journey; W1 is reviewed in PR #56). Sprint record docs/sprint-prompts/W2-webinar-report.md. Recorded at dispatch (3 December 2026):

- **PR:** #58 — https://github.com/86400websites/bouncing-forward/pull/58 (base branch claude/w1-webinar-journey)
- **Review base:** `3d615ae45bd8f4887f996a642b66df7235106128`, W1's reviewed head, which this branch contains.
  - The stack's merge-base with origin/main is `58019b18195aa95e8ca08d5ea66390b77afefc7a`. main moved after round 3: CI1 (PR #57) merged there, and it reaches this branch through W1.
  - The base branch also carries W1's round-4 brief commit after `3d615ae`. That commit is docs only and is not in this branch, so the PR's diff starts at their merge-base, `3d615ae`.
- **Reviewed head:** `2cf00f3eeea13aec5ea97de8e23367c1fdc614a3`. This is the code head. The only later commit on the branch updates this brief; check with `git diff --stat 2cf00f3..HEAD`.
- **Range:** `git diff --name-status 3d615ae45bd8f4887f996a642b66df7235106128..2cf00f3eeea13aec5ea97de8e23367c1fdc614a3`: 56 paths (34 added, 22 modified), the same paths as round 3.
- **Since round 3** (`git log --oneline 42cc79e..2cf00f3`):
  - `3099755`: round 3's brief.
  - `a4fbeef`: the fixes, in the e2e harness and tests only: `tests/e2e/features/webinar-report/{guards.ts,report.spec.ts,counting.spec.ts}`, `tests/unit/webinar-report.test.mjs`, `tests/e2e/README.md` (an extension of W2's README exception, marked PROPOSED) and the sprint record.
  - `2cf00f3`: the merge of W1's code head `3d615ae`, which carries W1's round-3 fixes and main at `58019b1`. It had one conflict, in `tests/e2e/harness/preflight.setup.ts`. W2 had moved the optional Vercel API cross-check to step 0, and CI1 added a `CI_PREVIEW_REGRESSION` block after the old step 3. The merge keeps W2's step 0 and CI1's block unchanged, and drops the old step-3 copy.
- **Code Check** (GitHub Actions run 47067172151, head 2cf00f3, Node v22.23.5): typecheck, lint, format ("All matched files use Prettier code style!"), unit tests `# tests 260 # pass 260 # fail 0 # skipped 0`, build, audit and gitleaks ("no leaks found"). All pass.
- **Preview regression** (CI1): this PR targets W1's branch, not main. CI1's run for such a head stops at "Locate the immutable PR Preview" and marks the head's "Preview regression" status failed, by design, because `ci-preview.mjs` needs an open PR into main at the head. This head's run (47067439180) was cancelled by CI1's shared concurrency group before it started, so the head has no such status. CI1 gates W1's PR (#56) only; this PR gets a real run once it is retargeted to main.
- **Preview deployment** for the head: https://bouncing-forward-jntbhsboa-86400-s-projects.vercel.app (deployment 8250626166, state success). Counting and the report follow that branch's Preview settings.
- **Database:** unchanged since round 3. 003 was applied to TEST on 1 December 2026 and proven 37/37, with every stored function body matching blob `6deac1d` and the rollback rehearsed (docs/test-reports/2026-12-01-w2-test-sql-proof.md with its addendum; docs/database-changes/W2-webinar-report.md). **Not applied to PROD.**
- **Local checks** at the head (Windows, Node 24): all pass.
  - typecheck, lint, `prettier --check --end-of-line auto .` and `git diff --check`
  - `pnpm run test:unit` 260/260 (webinar-report 123, webinar-campaign 119, critical-fixes 7, webinar-registration 5, and main's ci-browser-guards 3, ci-regression-report 1, live-mailchimp-verdict 1, sitemap 1)
  - the campaign self-test (57 checks) and `copy-file --check`
  - `pnpm build`
  - `pnpm test:e2e:list`: 173 tests in 52 files; WB-017…WB-024 have 13 entries (WB-023 is now two tests)
  - gitleaks over every branch's history: no leaks
- **Owner decisions:** "approve all" of the words, the privacy additions (approved 2 Dec) and WB-017…WB-024; commit, push and the stacked PR authorised. On 3 Dec the owner asked for every Blocking finding to be fixed, and the Should-fix findings too where small.
- **Still open:**
  - The four counting-line strings in report-copy.ts marked PROPOSED.
  - Round 3's PROPOSED wording, listed in the sprint record's round-3 section: WB-023's FEATURE-LIST line and proof, the two README additions, and the gate-report notes and skip reasons.
  - A decision: does GO need one reserved run whose WB-023 clearing proof passes? Without a reservation, that proof is reported skipped (unproven), never passed.
  - The Preview e2e with owner fixtures (`E2E_REPORT_PASSWORD`).

Compare all paths against the sprint allowlist; document explicit owner exceptions. Verify deployment, CI and review refer to that head. Return a mismatch before reviewing if they disagree.

## Read for context

You are a findings-only reviewer. Follow AGENTS.md, the sprint record, docs/PROJECT-STATUS.md, docs/ROADMAP.md, docs/WORKFLOW.md, docs/SECURITY-CHECKLIST.md and docs/ENVIRONMENT-PARITY.md. Inspect all runtime, test, build, data and configuration changes in the pinned range and relevant unchanged neighboring paths. Keep work read-only; do not install, edit, apply SQL, send mail or write to customer systems.

## Sprint intent

Verify optional first-party counting and a private, campaign-scoped report and reset. Preserve W1 and existing site-wide analytics. Record the applied TEST migration revision and production status separately with linked evidence. No expanded site analytics or commerce changes.

## Checks and evidence

Run pnpm typecheck, pnpm lint, pnpm format:check, git diff --check, node --test tests/unit/critical-fixes.test.mjs tests/unit/webinar-registration.test.mjs, node --test tests/unit/webinar-campaign.test.mjs tests/unit/webinar-report.test.mjs, pnpm run test:unit, pnpm build and pnpm test:e2e:list in a prepared safe environment. Use the builder's head-matched protected Preview smoke, proofs and full gate records and authorized manual evidence for any writes. Reviewers do not run live provider tests or reset data. For any command that cannot safely run, state why. Check Code Check and Preview against the immutable head and compare baseline failures. No credit for a skipped unit step or a full run with no selected feature tests.

## Hunt list

- **Round 3's findings at the new head:**
  - WB-023's real reset runs only on a run reserved by `E2E_REPORT_RESET_RESERVED` (`<event id>@<first 7 of PLAYWRIGHT_EXPECTED_SHA>`), with the campaign check and an ownership check before each real reset (`guards.ts`, `report.spec.ts`).
  - The clearing proof is its own test, reported skipped (unproven) whenever it cannot run, and never passed.

  Confirm no W2 line can send a real reset without the reservation, or count a proof it did not run as passed.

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

## Round 3 — REQUEST CHANGES at `42cc79e` (Codex, 3 December 2026)

The returned record, verbatim as the owner pasted it (the reviewer's link labels included):

Range and scope. GitHub’s PR head matched 3099755ca33eb8f9e6c6f237952b5ac920c90436. The range from W1’s reviewed code head contains 56 paths, 34 added and 22 modified. The sole later commit changed exactly the W2 review brief, TEST SQL proof and database change record authorized by the owner. I reviewed attribution and counting, accepted registration outcomes, report authentication and cookies, aggregate reads, reset, migration 003 and rollback, privacy copy, Preview preflight and the test harness. The sprint explicitly records the harness README exception. Four report strings remain proposed. Branch brief

Round‑2 disposition. Finding 1 is fixed for the report password. Its guard requires trusted Vercel verification for the expected target and commit, rejects aliases, and checks the form origin before typing. I treated the gate’s separate bypass behavior as the owner’s recorded decision. Finding 2 is partially fixed. The reset test now refuses periods containing sign-ups or unexpected visit counts. It still cannot establish ownership when a different period has the same counts.

1. Blocking — Matching counts can authorize deletion of another rehearsal’s TEST visits.
   Location tests/e2e/features/webinar-report/guards.ts:125 and report.spec.ts:481, WB‑023 successful reset.
   Issue and failure scenario The worker remembers counts by source. Suppose it records one LinkedIn visit, an operator clears that period, and another rehearsal records one LinkedIn visit. The worker’s remembered counts now match the other rehearsal’s rows. WB‑023 reads the new marker and submits it, so the database’s stale-marker check correctly accepts the deletion. The sprint record acknowledges this sequence.
   Suggested fix Run successful deletion against a verified disposable campaign or store reserved for the run. On a shared campaign, run only non-destructive assertions unless the harness can prove row ownership across resets. Confidence high. Fix before merge.
2. Should-fix — WB‑023 can pass without exercising successful reset.
   Location tests/e2e/features/webinar-report/report.spec.ts:481 and :524, acceptance-test result.
   Issue and failure scenario When the ownership guard refuses the period, the successful-reset step returns normally and the repeat-reset step also returns. Playwright can report WB‑023 passed even though neither behavior ran. The annotation explains the omission, but the pass still counts toward the gate.
   Suggested fix Give the destructive proof its own test and report it as skipped or blocked when isolation is unavailable. Keep the completed refusal checks visible separately. Confidence high. May defer only while WB‑023 is explicitly recorded as unproven.

Checks and evidence. On the detached reviewed head, typecheck, lint, Windows-adjusted Prettier, range git diff --check, the legacy and combined campaign/report Node suites, full unit suite, production build and Playwright discovery passed. The focused suites passed 12/12 and 233/233. The full suite passed 245/245 with zero skips. Discovery listed 171 tests in 52 files. GitHub confirmed successful Code Check and Preview deployment 8235701262 on the reviewed SHA. Protected Preview smoke, proofs and full e2e remain unverified. Code Check · Preview

Database evidence. The amended TEST record reports 37/37 checks, all five stored function bodies matched to reviewed Git blob 6deac1d3332ff1a3d5791bdaf0aaae9396820c22, and a down/up rehearsal rolled back with TEST unchanged. The reset compares the marker and deletes both campaign-scoped sets in one transaction. Overlapping writer/reset sessions remain unobserved. PROD application remains pending. No SQL was executed during this review. TEST proof and addendum

REQUEST CHANGES — review base d0d267b2938b501fa0a8d365d38f7a048ddeb8ef · reviewed head 42cc79e311b3c3f87bbe0c0473e1e30be2ea3c48

### Builder's response (commits `a4fbeef`, `2cf00f3`)

Both findings were confirmed against the code and fixed in the e2e harness. No app code, SQL, dependency, lockfile or workflow changed, and nothing was deferred. Each new test fails on the reviewed code. Before commit, two further independent checks of the fix found ten more problems, all Should-fix, and a final dry-run review found wording that overstated the ownership check. All are fixed or recorded; details are in the sprint record, "Independent review round 3 (Codex, 3 December 2026)". `2cf00f3` merges W1's new code head `3d615ae`, which carries W1's round-3 fixes and main at `58019b1` (CI1, PR #57). Its one conflict, in `tests/e2e/harness/preflight.setup.ts`, is described in the Review target.

1. **Blocking: matching counts could authorize deleting another rehearsal's TEST visits.** This takes Codex's first suggestion: a real reset runs only against a report store reserved for the run.
   - WB-023's clearing proof sends a real reset only when the operator has reserved the store for this run. The operator does that by setting `E2E_REPORT_RESET_RESERVED` to exactly this webinar's id, "@" and the first 7 characters of the run's commit (`resetReservationRefusal`). The test checks this first, before it reads, signs in or sends anything.
   - It also needs the campaign open with counting on, checked before the sign-in.
   - The ownership check must still pass, on the very period sent, immediately before each of the three real resets. `submitReset` re-checks that the form still carries that period's marker before anything is clicked.
   - WB-023's refusals carry only `0.0.0.0`.
   - CI never sets the reservation (`preview-tests.yml` is unchanged), so CI runs never send a real reset.
   - Residual: the reservation is the operator's word, and the harness cannot verify it. When the counts match, the ownership check cannot tell another rehearsal's rows from this run's; the reservation vouches for that. Before a reserved run, the operator clears the period with "Start again" at least 15 minutes ahead.

   Tests: "§12 Codex W2 round 3 #1: a real reset only on a report store reserved for this webinar and this run's commit…" replays Codex's sequence. The static and parsed §12 tests pin every use of the reset's address, which way each guard decides, and each real reset's own ownership check.

2. **Should-fix: WB-023 could pass without exercising its successful reset.** WB-023 is now two tests. The refusals are one. The clearing proof is the other, and is reported skipped, never passed, whenever it cannot run: no reservation, the campaign not open, counting off, or the ownership check refusing. Every skip reason starts "WB-023's clearing proof is unproven on this run:" and says why. The gate's report shows two WB-023 rows. A pass means all three real resets ran.

   Test: "§12 Codex W2 round 3 #1 and #2 (static): …". A silent `return`, a `try`/`catch` or a `test.step.skip` put back into the clearing proof fails it.

   Open decision for the owner, recorded in the sprint record: does GO need one reserved run whose clearing proof passes? Without one, WB-023's clearing proof stays N/A (unproven), and the clearing rests on the TEST proof and the unit suite.
