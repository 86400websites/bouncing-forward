# Codex review brief — W2-webinar-report

**Review state: approved in round 5 (Codex, 3 December 2026).** The factual fields below were recorded by the builder from the PR at round 5's dispatch. Round 5's returned record (APPROVE at `52a682e`, no findings) is at the end, after round 4's record and the builder's response.

## Review target

Repository 86400websites/bouncing-forward. Branch claude/w2-webinar-report, **stacked on W1** (the PR targets claude/w1-webinar-journey; W1 is reviewed in PR #56). Sprint record docs/sprint-prompts/W2-webinar-report.md. Recorded at dispatch (3 December 2026):

- **PR:** #58 — https://github.com/86400websites/bouncing-forward/pull/58 (base branch claude/w1-webinar-journey)
- **Review base:** `52fe6cf1982006877dbe990ed79fd9a2a88ef472`, W1's reviewed head, which this branch contains.
  - The stack's merge-base with origin/main is `58019b18195aa95e8ca08d5ea66390b77afefc7a`, unchanged since round 4.
  - The base branch also carries W1's round-5 brief commit after `52fe6cf`. That commit is docs only and is not in this branch, so the PR's diff starts at their merge-base, `52fe6cf`.
- **Reviewed head:** `52a682ea098a14d4bbf5c6a117568133db554ae1`. This is the code head. The only later commit on the branch updates this brief; check with `git diff --stat 52a682e..HEAD`.
- **Range:** `git diff --name-status 52fe6cf1982006877dbe990ed79fd9a2a88ef472..52a682ea098a14d4bbf5c6a117568133db554ae1`: 56 paths (34 added, 22 modified), the same paths as round 4.
- **This round's delta** (`git log --oneline 2cf00f3..52a682e`):
  - `c72e59b`: round 4's brief.
  - `696cc8a`: W2's only change, test-only. The report tests' own fake Mailchimp (`tests/unit/webinar-report.test.mjs`) learns the update-only PATCH that W1's round-4 fix sends, and the sprint record gets a round-4 note.
  - `52a682e`: the merge of W1's round-4 code head `52fe6cf` (its fix is reviewed under #56). No conflict.
  - Without W1's files, `git diff --stat 2cf00f3..52a682e` shows this brief, the sprint record (+11) and `tests/unit/webinar-report.test.mjs` (+11).
- **Code Check** (GitHub Actions run 47103290877, head 52a682e, Node v22.23.5): typecheck, lint, format ("All matched files use Prettier code style!"), unit tests `# tests 264 # pass 264 # fail 0 # skipped 0`, build, audit and gitleaks ("no leaks found"). All pass.
- **Preview regression** (CI1): this PR targets W1's branch, not main. CI1's run for such a head stops at "Locate the immutable PR Preview" and marks the head's "Preview regression" status failed, by design, because `ci-preview.mjs` needs an open PR into main at the head. This head's run (47103558503) did so, and the head's "Preview regression" status is failed and points at that run. CI1 gates W1's PR (#56) only; this PR gets a real run once it is retargeted to main.
- **Preview deployment** for the head: https://bouncing-forward-4fvvmk3be-86400-s-projects.vercel.app (deployment 8255531301, state success). Counting and the report follow that branch's Preview settings.
- **Database:** unchanged since round 3. 003 was applied to TEST on 1 December 2026 and proven 37/37, with every stored function body matching blob `6deac1d` and the rollback rehearsed (docs/test-reports/2026-12-01-w2-test-sql-proof.md with its addendum; docs/database-changes/W2-webinar-report.md). **Not applied to PROD.**
- **Local checks** at the head (Windows, Node 24): all pass.
  - typecheck, lint, `prettier --check --end-of-line auto .` and `git diff --check`
  - `pnpm run test:unit` 264/264 (webinar-report 123, webinar-campaign 123, critical-fixes 7, webinar-registration 5, and main's ci-browser-guards 3, ci-regression-report 1, live-mailchimp-verdict 1, sitemap 1)
  - the campaign self-test (57 checks) and `copy-file --check`
  - `pnpm build`
  - `pnpm test:e2e:list`: 173 tests in 52 files; WB-017…WB-024 have 13 entries
  - gitleaks over every branch's history: no leaks
- **Owner decisions:** "approve all" of the words, the privacy additions (approved 2 Dec) and WB-017…WB-024; commit, push and the stacked PR authorised. On 3 Dec the owner asked for every Blocking finding to be fixed, and the Should-fix findings too where small; after round 4 the owner chose to fix W1's and W3's Blocking findings before merge.
- **Still open** (unchanged since round 4):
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

- **This round is narrow.** Round 4 approved this PR. Review this round's delta only (above): W2's test-only commit `696cc8a` and the merge `52a682e` of W1's round-4 fix. Report a problem outside the delta only if it is Blocking; list anything else as a follow-up, not a finding. Rounds 1–4 covered the whole range; their hunt lists are in the git history of this brief.
- **The delta:** confirm that the report tests' fake answers PATCH as W1's own fake does (update-only: 404 "Resource Not Found" when the contact is absent; otherwise `status` if sent and `merge_fields` merged), that no W2 test now passes for a reason other than before, and that W2's runtime code needs nothing more for W1's switch from PUT to PATCH.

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

## Round 4 — APPROVE at `2cf00f3` (Codex, 3 December 2026)

The returned record, verbatim as the owner pasted it (the reviewer's link labels included):

No findings. Both round‑3 findings are fixed under the documented requirement that the operator reserve the TEST store exclusively for one run.

Range and scope. GitHub’s PR head matched c72e59bea73e6784b47f5cb79eacfc4179514406. The sole later commit changed only docs/code-reviews/W2-webinar-report-review.md, as authorized. The range from W1’s reviewed head contains 56 paths, 34 added and 22 modified. I inspected attribution, accepted registration outcomes, report authentication and cookie handling, private reads, reset authorization, the migration and rollback, privacy disclosure, test fixtures and preflight. The merged preflight retains W2’s Vercel lookup before credential use and CI1’s CI_PREVIEW_REGRESSION block. The feature list retains both change histories. Branch brief

Round‑3 disposition.

1. Reset ownership. The clearing test checks the reservation for the event and commit before sign-in. It then verifies the TEST store and checks the period before each real reset. CI supplies no reservation. The refusal tests use the empty marker. Exclusive use remains an operator commitment: matching visit counts alone cannot identify who created the rows.
2. False pass. Refusals and successful clearing are separate tests. Missing reservation, unsuitable campaign state or failed ownership checks explicitly skip the clearing proof. A passing refusal test can no longer stand in for a successful reset. A reserved clearing run remains unproven here. Clearing test

Checks and evidence. On the detached code head, typecheck, lint, Windows-adjusted Prettier, range git diff --check, both focused Node suites, full unit suite, production build and Playwright discovery passed. The legacy suite passed 12/12 and campaign/report passed 242/242. The full suite passed 260/260 with zero skips. Discovery listed 173 tests in 52 files. GitHub confirmed successful Code Check and Preview deployment 8250626166. At this specific reviewed SHA, the stacked Preview regression was cancelled before a job started and supplied no regression status. The branch still needs its main-target run after retargeting. Code Check · Cancelled regression · Preview

Database evidence. The recorded TEST proof for unchanged migration 003 reports 37/37 checks, all five stored function bodies matched to reviewed blob 6deac1d3332ff1a3d5791bdaf0aaae9396820c22, and a rolled-back down/up rehearsal. The SQL compares the marker and clears both campaign-scoped sets in one transaction. Overlapping writer/reset sessions remain unobserved. PROD application and fixture-based Preview e2e remain pending. No SQL or reset was executed during review. TEST proof

APPROVE — review base 3d615ae45bd8f4887f996a642b66df7235106128 · reviewed head 2cf00f3eeea13aec5ea97de8e23367c1fdc614a3

### Builder's response (commits `696cc8a`, `52a682e`)

No findings to fix. One test-only change since, needed by W1's round-4 fix (Codex W1 round 4, Blocking). That fix moves the update of a contact found by the read from Mailchimp's add-or-update PUT to the update-only PATCH. W2's report tests have their own fake Mailchimp, which knew only PUT. With W1's fix merged in, four of them got a 502 on a repeat sign-up: the two "§9 handler" tests, "§11 data oracle end to end…" and "§11 start again end to end…".

- `696cc8a` gives that fake the same update-only PATCH as W1's fake: 404 "Resource Not Found" when the contact is absent; otherwise it applies `status` if sent, merges `merge_fields` and answers as its PUT does. No W2 runtime file changed. It comes before the merge, so each commit passes on its own: W2's adapter never reached the new branch.
- `52a682e` merges W1's round-4 code head `52fe6cf`, with no conflict.
- The round's independent verification ran full copies of this branch with W1's fix merged in: 260/264 without the change and 264/264 with it. The local suite at the head is 264/264.
- The sprint record notes the change in a new section, "Independent review round 4 (Codex, 3 December 2026)".

## Round 5 — APPROVE at `52a682e` (Codex, 3 December 2026)

The returned record, verbatim as the owner pasted it (the reviewer's link labels included):

No findings. Round 4 had no W2 finding to resolve. The round‑5 test change accurately models W1’s update-only request.

Range and scope. GitHub’s PR head matched 6a1ca724c0c88e5a7ffd26e15c9d45c0b1af758b. Its sole later commit changed only docs/code-reviews/W2-webinar-report-review.md, as authorized. In 2cf00f3..52a682e, W2’s own executable change is confined to the report tests’ fake Mailchimp. I checked it against the merged W1 adapter. The fake returns 404 for a missing member and updates only the supplied status and merge fields for an existing member. The report assertions remain intact. W2 runtime code, migration 003 and reset authorization have no changes of their own this round. Pinned brief · Test-only commit

Checks and evidence. On the detached reviewed head, typecheck, lint, Windows-adjusted Prettier, range git diff --check, both focused Node suites, the full unit suite, production build and Playwright discovery passed. The focused suites passed 12/12 and 246/246. The full suite passed 264/264 with zero skips. Discovery listed 173 tests in 52 files. GitHub confirmed successful Code Check and Preview deployment 8255531301. The stacked Preview regression stopped at “Locate the immutable PR Preview,” as expected for a PR targeting W1. The main-target regression and reserved WB‑023 clearing run remain unverified. No SQL or reset was executed during review. Code Check · Stacked regression · Preview

APPROVE — review base 52fe6cf1982006877dbe990ed79fd9a2a88ef472 · reviewed head 52a682ea098a14d4bbf5c6a117568133db554ae1

### Builder's response

No findings, so no change. After #56 merged (main `d875722`), this branch merged main (`e3aa0a4`). That brings only W1's docs-only commit `8cc95f3`, W1's round-5 record. The PR was then retargeted to main, so CI1's main-target Preview regression runs for W2 for the first time. The owner applied 003 to PROD on 3 December 2026, and the builder verified it read-only: its 5 functions, 2 tables and sequence match TEST's proven objects and the reviewed file, no right is left to `anon`, `authenticated` or `PUBLIC`, RLS is on with no policies, and the tables are empty. The reserved WB-023 clearing run stays the owner's open GO question. This commit only appends this record and updates the brief's status line; the reviewed head stays `52a682e`.
