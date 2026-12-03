# W2 candidate evidence — 2 December 2026

Evidence for the W2 candidate (attribution and the private `/report`) on
branch `claude/w2-webinar-report`. Implementation evidence only: not an
independent review verdict, not a Launch Gate verdict, not a real-provider
rehearsal. Values are never recorded; settings appear by name.

## Revision

- Head `ee4e276` ("W2: attribution and the private webinar report") on W1's
  finished commit `5d40480`. The W2 commit changes 37 files (12,583
  insertions, 22 deletions).
- W1's PR #56 is open at `ab7597d`: `5d40480` plus two commits that only fill
  in `docs/code-reviews/W1-webinar-journey-review.md`. W2 does not carry them
  and touches no file they touch.
- At the time of this record the W2 branch had no remote branch and no pull
  request (`gh pr list`, 2 December 2026). Its PR is to be stacked on #56
  (base `claude/w1-webinar-journey`).
- Checks ran on 2 December 2026 on Windows, Node v24.15.0, pnpm 10.34.5. Code
  Check runs the same steps on Node 20.

## Two trees were checked

1. **The W2 worktree**: `ee4e276` plus uncommitted changes. They are this
   record's doc updates (listed at the end) and, from another engineer working
   in the same worktree, edits to `tests/unit/webinar-campaign.test.mjs` and
   `tests/unit/webinar-report.test.mjs` and new, untracked e2e specs in
   `tests/e2e/features/webinar-report/`. `src/`, `supabase/` and `scripts/`
   are identical to `ee4e276`.
2. **The exact commit**: `git archive ee4e276` exported to a temporary folder
   outside the repository and run with the worktree's installed dependencies
   (nothing installed) and no env files, as in Code Check.

## Results

| Check                                             | W2 worktree                                                                                                                                                                                                                                  | Exact commit `ee4e276`                                                                                                                                                                                                                                                  |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm typecheck`                                  | Pass (exit 0)                                                                                                                                                                                                                                | Pass (exit 0)                                                                                                                                                                                                                                                           |
| `pnpm lint`                                       | Pass (exit 0)                                                                                                                                                                                                                                | Pass (exit 0)                                                                                                                                                                                                                                                           |
| `pnpm run test:unit`                              | **240 tests · 240 pass · 0 fail** (about 17 s)                                                                                                                                                                                               | **240 tests · 236 pass · 4 fail** (below)                                                                                                                                                                                                                               |
| The same, file by file (`node --test <file>`)     | `critical-fixes` 7/7 · `webinar-campaign` 112/112 · `webinar-registration` 5/5 · `webinar-report` 116/116                                                                                                                                    | `critical-fixes` 7/7 · `webinar-campaign` 111/112 · `webinar-registration` 5/5 · `webinar-report` 113/116                                                                                                                                                               |
| `pnpm build`                                      | Not run: the worktree's `.next` is shared with another engineer's work in progress                                                                                                                                                           | Pass: compiled, 52 static pages generated. `/report`, `/report/start-again`, `/report/login`, `/report/logout`, `/report/reset` and `/api/conversation/arrival` are dynamic (ƒ), like W1's routes                                                                       |
| Browser bundles of that build (`.next/static`)    | —                                                                                                                                                                                                                                            | None contains `BF_REPORT_SECRET`, `BF_REPORT_PASSWORD`, `SUPABASE_SECRET_KEY`, `UPSTASH_REDIS_REST_TOKEN`, `bf_report_session`, `bf-webinar-report:v1`, `webinar_report_` or `rest/v1/rpc`; only the counter's `/api/conversation/arrival` and its tab keys (`bf-wbn:`) |
| `pnpm exec prettier --check --end-of-line auto .` | Pass                                                                                                                                                                                                                                         | Not run                                                                                                                                                                                                                                                                 |
| `pnpm format:check`, as is                        | 294 files flagged: Windows line endings only, the known local false failure (the line-ending-neutral check above passes)                                                                                                                     | Not run                                                                                                                                                                                                                                                                 |
| `git diff --check`                                | Clean                                                                                                                                                                                                                                        | —                                                                                                                                                                                                                                                                       |
| `pnpm test:e2e:list`                              | A snapshot while the W2 specs were being written: 163 tests in 50 files, including the untracked `tests/e2e/features/webinar-report/counting.spec.ts` (WB-017, WB-018 on desktop and 390 px, WB-019); more W2 spec files appeared afterwards | Not run                                                                                                                                                                                                                                                                 |

**The four failures at `ee4e276`** are tests that had not yet been brought
into line with W1's final contract (privacy fix B: no `alreadyRegistered` in
the answer; the sign-up now keeps an allow-listed `source`). They are not code
faults:

- `tests/unit/webinar-campaign.test.mjs`: "WB-004 a `source` string (W2's
  attribution key) is accepted and ignored, …" expects W1's submission without
  `source`; the validator now keeps the key.
- `tests/unit/webinar-report.test.mjs`: "§9 W1 sign-up unchanged: …", "§9
  handler: recorded at both accepted outcomes, …" and "§11 data oracle end to
  end: …" expect the withdrawn `alreadyRegistered` field.

The worktree's uncommitted edits to those two files update exactly these four
tests, and with them all 240 pass. **They must be committed with W2** before
the PR's Code Check, which runs `pnpm run --if-present test:unit` on the head,
can pass.

## The database

- **TEST**: the owner applied `003_webinar_report.up.sql` in the TEST SQL
  Editor on 1 December 2026. Read-only privilege inventory and a
  self-rolling-back behaviour proof: **37 PASS, 0 FAIL**; a committed-visit
  stale-refusal check; cleanup back to 0 rows in both report tables, with
  `entitlements` unchanged
  (`docs/test-reports/2026-12-01-w2-test-sql-proof.md`). Not demonstrated
  there: the optional two-session lock proofs and a rollback rehearsal.
- **PROD**: not applied. It is the owner's step before activation
  (`docs/WEBINAR-CAMPAIGN.md` §21.4). Production was only ever read.

## Approvals

- 1 December 2026, "approve all": the report words and feature lines
  WB-017…WB-024. The eight lines in `docs/FEATURE-LIST.md` §H match
  `docs/test-reports/2026-12-01-w2-feature-lines.md` cell for cell (checked by
  script).
- PROPOSED since 2 December 2026 (changed for accuracy after review):
  `counting.on`, `counting.off`, `loadFailed.body` and
  `startAgainNotices.failed` (`docs/content/page-copy/webinar-report.md`).

## Not yet done

- **Preview e2e**: no Preview of the W2 head yet, so no preflight, smoke or
  proofs, and none of the WB-017…WB-024 acceptance specs has run. The specs
  are being written in `tests/e2e/features/webinar-report/`; none is in
  `ee4e276`.
- **Real-provider rehearsal**: none. Nothing has been counted, read or reset
  through a deployed site against a real store, and no real sign-up has been
  recorded.
- **Production activation** (owner): 003 on PROD, then `BF_REPORT_SECRET`,
  `BF_REPORT_PASSWORD` and last `BF_REPORT_COLLECT=on`, then a redeploy
  (`docs/WEBINAR-CAMPAIGN.md` §21.3–§21.4).
- **Review record**: the build was reviewed twice, but the independent review
  of the PR head is not recorded yet
  (`docs/code-reviews/W2-webinar-report-review.md` is still the planning
  brief).
- Left to Code Check on the PR head: `pnpm audit --prod --audit-level=critical`
  and the secret scan (this record made no network calls beyond the read-only
  `gh pr list`).
- The owner's approval of the four proposed report strings.

## Doc updates with this record (uncommitted at the time of the checks)

- `docs/WEBINAR-CAMPAIGN.md`: new §21, the private report (what it counts and
  never stores, the seven tracked links, the settings and the secret, 003 on
  PROD, signing in, reading the report, "Start again" and the operating rule,
  switching off, troubleshooting), and W2 pointers in the introduction, §2,
  §5, §11, §13.3, §14, §18, §19 and §20.
- `.claude/skills/webinar/SKILL.md`: mode new starts with the report's
  screenshot and "Start again" before `event.ts` changes; status checks that
  `/report` signs in and reads the counting line; go-live and wrap-up point at
  §21.
- `docs/ENVIRONMENT-PARITY.md` and `docs/TECH-ARCHITECTURE.md`: W2 additions
  only (settings, the server-only report store, the arrival endpoint, the
  two-phase limits, the W2 proof record).
- `docs/FEATURE-LIST.md` (WB-017…WB-024 and the change-log line),
  `docs/PROJECT-STATUS.md`, `docs/ROADMAP.md` and this record.
