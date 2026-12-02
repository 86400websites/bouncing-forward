# Codex review brief — W3-webinar-manager

**Dispatch state: ready for independent review (2 December 2026).** The factual fields below were recorded by the builder from the PR; this brief carries no verdict.

## Review target

Repository 86400websites/bouncing-forward. Branch claude/w3-webinar-manager, **stacked on W2** (the PR targets claude/w2-webinar-report, which is stacked on W1). Sprint record docs/sprint-prompts/W3-webinar-manager.md. Recorded at dispatch (2 December 2026):

- **PR:** #60 — https://github.com/86400websites/bouncing-forward/pull/60 (base branch claude/w2-webinar-report)
- **Review base (W2 head, the PR base):** `5c9bf6a4bc00a4fd59ce940ba95ff128be46bb08`; merge-base of the stack with origin/main: `de9d7d031bcb4437844755a043f11a57c89e769d`
- **Reviewed head:** `1f6b40d12513facf8843355bf18bd3f3bee369fc` (the code head; later commits on the branch only update this brief, the status and the roadmap — check with `git diff --stat 1f6b40d..HEAD`)
- **Range:** `git diff --name-status 5c9bf6a4bc00a4fd59ce940ba95ff128be46bb08..1f6b40d12513facf8843355bf18bd3f3bee369fc` — 47 paths (27 added, 20 modified). Commits: `5f9b76c` (the manager), `427cbe9` (docs), `2087f69`, `42d7269` and `1f6b40d` (the builder's review-fix rounds; see the sprint record's "Builder's review round" and "Second round").
- **Code Check** (GitHub Actions run 46901863202, head 1f6b40d, Node v20.20.2): typecheck, lint, format ("All matched files use Prettier code style!"), unit tests `# tests 373 # pass 373 # fail 0 # skipped 0`, build, audit and gitleaks ("no leaks found") — pass.
- **Preview deployment** for the head: https://bouncing-forward-3pgyia6e3-86400-s-projects.vercel.app (state success). Manager mode is off there unless the owner sets `BF_WEBINAR_MANAGER=on` and the report settings in that branch's Preview settings; Mailchimp stays off on every Preview unless `BF_MANAGER_MAILCHIMP=on`.
- **Database:** 004 applied to TEST on 2 December 2026 (through the `supabase-dev` MCP, owner-authorised) and proven, 56/56 (docs/test-reports/2026-12-02-w3-test-sql-proof.md; docs/database-changes/W3-webinar-manager.md); **not applied to PROD**.
- **Local checks** at the head (Windows, Node 24): typecheck, lint, `prettier --check --end-of-line auto .`, `pnpm run test:unit` 373/373 (critical-fixes 7, webinar-campaign 112, webinar-manager-mail 58, webinar-manager 75, webinar-registration 5, webinar-report 116), `pnpm build`, `node scripts/generate-email-templates.mjs --check`, gitleaks over the full history.
- **Owner decisions:** the manager itself and "new words every time" (2 Dec); the compressed test schedule, hence the owner's own send times for 05–07 (2 Dec); email 01 stays one hand-built Mailchimp flow per webinar; clearing an earlier webinar's report numbers on the manager needs the owner's tick only, **no password retype** (2 Dec, decided after the builder's review; W2's "Start again" on `/report` keeps its retype); no new costs: Upstash and Zoom on their free plans (the test session is 40 minutes, recorded locally, replay on YouTube; Mailchimp stays on its paid plan) (2 Dec, evening); commit, push and the stacked PR authorised. Still open: the manager's own words (PROPOSED, docs/content/page-copy/webinar-manager.md), feature lines WB-025…WB-032 (PROPOSED, docs/test-reports/2026-12-02-w3-feature-lines-proposed.md), a Preview run in manager mode.
- **History note:** the branch was first built on a local, never-pushed W1+W2 snapshot and rebased onto W2's final head; its three local commits were squashed into one before the first push so that no commit carries a key-shaped test literal (gitleaks). Nothing was force-pushed.

Compare all paths against the sprint record's file list; document explicit owner exceptions. Verify deployment, CI and review refer to that head. Return a mismatch before reviewing if they disagree.

## Read for context

You are a findings-only reviewer. Follow AGENTS.md, the sprint record, docs/PROJECT-STATUS.md, docs/ROADMAP.md, docs/WORKFLOW.md, docs/SECURITY-CHECKLIST.md and docs/ENVIRONMENT-PARITY.md. Inspect all runtime, test, build, data and configuration changes in the pinned range and relevant unchanged neighboring paths (W1's `src/lib/webinar-campaign/{campaign,config,timing,handler,audience}.ts`, W2's `report-*.ts`, the operations tool `scripts/webinar-campaign.mjs`). Keep work read-only; do not install, edit, apply SQL, send mail or write to customer systems.

## Sprint intent

Verify that the owner can run each webinar from `/report/webinar` — details, new words, preview, publish, Mailchimp prepare/schedule/unschedule/check for emails 02–07 with the owner's own send times, start a new webinar, clear an earlier webinar's numbers — and that with `BF_WEBINAR_MANAGER` unset the site behaves exactly as W1 + W2. No sending from the page, no email 01 automation via the API, no multi-session webinars, no payment or entitlement change.

## Checks and evidence

Run pnpm typecheck, pnpm lint, pnpm format:check, git diff --check, node --test tests/unit/webinar-manager.test.mjs tests/unit/webinar-manager-mail.test.mjs, node --test tests/unit/webinar-campaign.test.mjs tests/unit/webinar-report.test.mjs, pnpm run test:unit, node scripts/generate-email-templates.mjs --check, pnpm build and pnpm test:e2e:list in a prepared safe environment. Use the builder's head-matched evidence and the TEST proof for any database claim. Reviewers do not run live provider tests, publish, prepare or schedule anything, or reset data. For any command that cannot safely run, state why. Check Code Check and Preview against the immutable head.

## Hunt list

- **Access:** every server action and both pages verify W2's report session server-side before any store read or write or any Mailchimp call; server actions cannot be driven cross-site; responses are `no-store` and `noindex`; the store key, the Mailchimp key and the Zoom link never reach a browser, a log line or an answer.
- **One source of truth:** in manager mode every webinar route reads only the published copy (no `BF_WEBINAR_*` mixing); missing settings make the campaign invalid, never classic; the 30-second cache and the 10-minute stale window; publish invalidates its own instance; dormant → 404 everywhere. In classic mode every route, header, status and timing budget is W1/W2's.
- **Drafts:** every rule in `manager-model.ts` (limits, placeholders, Zoom/replay hosts, the offer pair, the owner's send times: 02 on the day before and before 03; 05 strictly after the end; 06/07 only with an offer; all before the offer ends; order against chosen and planned neighbours), W1's own checks on the resulting event, the revision checks, the date never changing, the start time locking after prepare, `?event=` handling, and "clear the previous numbers" reaching only an earlier published webinar.
- **Mailchimp:** titles identical to the operations tool's (no duplicates of existing drafts), segments and the buyer exclusion, UTC schedule times on quarter hours, 05 held for the replay (a late replay goes at the first quarter hour at least 15 minutes ahead; a not-yet-scheduled 06/07 it would overtake is held with a "choose a later time" line, or "will not go out" when nothing fits before the offer ends; one already scheduled before it refuses the run, naming how to move it; one that has already gone out only warns; a campaign still "schedule" less than 15 minutes after its time counts as going out), 06/07 after 05 and only with an offer, prepare never touching scheduled or sent campaigns, unschedule safety, nothing sent immediately, the write gate (`VERCEL_ENV=production` or `BF_MANAGER_MAILCHIMP=on`), read-back after every change. Rendering: owner-typed words escaped into the email HTML; only allowed URL schemes in links.
- **SQL 004:** RLS with no policies, grants, SECURITY INVOKER and empty `search_path`, the date/size constraints, revision concurrency, nothing ever deleting a webinar; the down file's preconditions.
  Inspect input validation, secret/log/client exposure, error hygiene, access and deploy boundaries, copy/design and scope. Identify only regressions introduced or worsened by the range. Never open live-value env files or echo a discovered value.

## Returned record

State confirmed immutable range, scope match, paths inspected, checks run/skipped, current CI/Preview evidence, and serious findings in priority order. Per finding give Blocking or Should-fix, path:line and flow, issue, concrete failure, minimal correction, confidence and deferral disposition. With no findings say **No findings** and give evidence. End with exactly one verdict, APPROVE or REQUEST CHANGES, and restate both SHAs per AGENTS.md. The owner/builder appends the returned record; after substantive changes refresh Preview and repeat independent review.
