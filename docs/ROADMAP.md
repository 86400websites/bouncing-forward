# ROADMAP.md — Build Order

The scope and dependency plan for `Bouncing Forward`. Fill it from the approved predevelopment handoff, then run one focused sprint at a time. `PROJECT-STATUS.md` records current state; `WORKFLOW.md` records how work ships.

## Setup Gate — delivery foundation

Setup is a prerequisite, not a product sprint. Complete `docs/templates/NEW-WEBSITE-SETUP-CHECKLIST.md` before Stage 0.

- [ ] Governing docs are filled from the approved handoff; no critical `[PLACEHOLDER]` remains.
- [ ] GitHub repo exists, `main` is protected, CI is required, and direct/force pushes are blocked.
- [ ] The chosen package manager and verification commands are recorded.
- [ ] The approved host builds isolated PR Previews; Vercel is the supplied profile, not a requirement.
- [ ] Production deploys only from `main`; rollback action is recorded and tested where practical.
- [ ] Env-var names are documented without values; live env files are ignored and untracked.
- [ ] Database/auth decision is explicit: none, Supabase, or another recorded choice.

**Exit:** a setup PR has passed local checks, Preview QA, independent review, merge, and Production smoke testing. The repository is ready for product work.

## Stage 0 — fully working barebones website

Build the smallest complete version that performs the website’s approved primary job. Split it into focused sprints when needed, but do not call Stage 0 complete until the whole core journey works.

Required outcome:

- all core routes from the approved sitemap render real approved copy;
- approved shell variants, tokens, responsive layouts, and accessibility baseline are implemented;
- the primary conversion works end to end and produces its real outcome or next step;
- no Production form or CTA reports success while discarding data;
- required security and data controls exist for any auth, database, payment, or gated content needed by the core journey;
- Production build, Preview QA, independent review, and Production smoke test pass.

| Sprint               | Goal / scope                                           | Explicitly out of scope                   | Acceptance criteria                                                                      | Depends on | Status      |
| -------------------- | ------------------------------------------------------ | ----------------------------------------- | ---------------------------------------------------------------------------------------- | ---------- | ----------- |
| S0.1 _(example)_     | Public routes, shared shell, tokens, and approved copy | Conversion backend, optional integrations | Every core route renders from 320px through desktop with correct copy and navigation     | Setup Gate | Not Started |
| S0.2 _(example)_     | Primary conversion end to end                          | Secondary forms and analytics             | Valid action delivers; invalid/error paths are honest; abuse controls match architecture | S0.1       | Not Started |
| S0.3 _(conditional)_ | Minimum auth/gate needed for the primary job           | Optional member tools                     | Each role is proven on Preview; unauthorized users receive no protected data             | S0.2       | Not Started |

Delete or replace the examples. If auth/gating is not essential to the primary job, defer it to a later stage.

## Stage 1 — approved MVP additions

Add only approved features that are not required for the barebones primary journey. Order them by dependency: schema before writes, access control before protected content, content model before editors, and provider setup before an integration is enabled.

| Sprint                                      | Goal / scope                                                                                                                                                                                                                                                                                                                                                                                                           | Explicitly out of scope                                                                                                                                                                                                                | Acceptance criteria                                                                                                                                                                                                                                                                                                                                                                                                                             | Depends on                                                                          | Status                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| W1 — webinar journey                        | A new event at `/conversation`, switched off by default: a one-page registration page, the BF join link, a calendar file, the replay and an approved offer, plus the seven-email worksheet, the operator tool and the reusable `/webinar` setup skill (`docs/WEBINAR-CAMPAIGN.md`)                                                                                                                                     | Tracking and the private report (W2); the October `/webinar` and `/api/webinar`; homepage promotions; broad-send rules; checkout, the Stripe webhook and entitlements; sitewide analytics; any live send or scheduling                 | With no settings every new address answers 404; the open/closed and offer deadlines hold to the millisecond; every API refusal answers its approved status; only server-chosen tags are written; the operator tool cannot send or schedule; the October and existing journeys keep their contracts                                                                                                                                              | Gate 0 decision sheet A (approved 1 December 2026); B and C (owner answers pending) | Done — approved by Codex in round 5 at `52fe6cf`; merged 3 December 2026 (#56, `d875722`)                                                                                                                                                                                                                                                                                     |
| W2 — webinar report                         | First-party attribution for the W1 campaign (seven tracked links, eight platform rows, one visit per tab) and a private, password-gated `/report` with a safe "Start again"; Supabase `003_webinar_report`; switched off until its settings exist (`docs/WEBINAR-CAMPAIGN.md` §21)                                                                                                                                     | Sitewide analytics (Vercel Analytics unchanged); attendance, spend, sales, ad pixels, person lists, exports and charts; Mailchimp, Zoom, payments and entitlements; W1's answers and schedules                                         | WB-017…WB-024 (approved 1 December 2026): each tracked link counts in its own row; one visit per tab, robots and prerenders ignored; each person once, credited to the first source; W1's answer unchanged with the report off or failing; `/report` private, rate-limited, never cached or indexed; a failed load never shows zeroes; the reset clears only this webinar and only the numbers shown; nothing counted until `BF_REPORT_COLLECT` | W1 (PR #56; W2's PR is stacked on it); 003 on PROD before activation (owner)        | Done — approved by Codex in round 5 at `52a682e`; merged 3 December 2026 (#58, `f4343af`); 003 applied to PROD 3 December 2026 and verified read-only; still open: four proposed report strings, the GO decision on WB-023's clearing proof                                                                                                                                   |
| W3 — webinar manager                        | A private `/report/webinar` page to run each webinar without code changes: details, NEW words each time, preview, publish (the owner's approval), Mailchimp prepare/schedule for emails 02–07 with the owner's own send times, start a new webinar, clear an earlier webinar's numbers; Supabase `004_webinar_manager`; switched off until `BF_WEBINAR_MANAGER=on` (`docs/WEBINAR-CAMPAIGN.md` §22)                    | Building email 01's Mailchimp flow (the API cannot; the page gives its HTML and steps); sending from the page; several sessions per webinar; registration mode; attendance; payments and entitlements; W1's and W2's classic behaviour | Proposed WB-025…WB-032 (`docs/test-reports/2026-12-02-w3-feature-lines-proposed.md`, awaiting the owner): private like `/report`; nothing changes until publish; broken drafts refused with the field named; two pages never overwrite each other; Mailchimp drafts never duplicated, scheduled in order at the planned or chosen times, never sent at once, never from a Preview; switched off it is W1 + W2 exactly                           | W2 (PR #58; W3's PR #60 is stacked on it); 004 on PROD before activation (owner)    | Done — approved by Codex in round 5 at `f26088d` (the duplicate-draft Should-fix deferred: one Prepare at a time); merged with #60 after this record; 004 applied to PROD 3 December 2026 and verified read-only; still open: the manager's words and WB-025…WB-032 (PROPOSED); manager mode in a browser and the first real Prepare (the owner's live test, 3 December 2026) |
| W4 — own webinar emails and the simple form | The owner's own HTML and subject line for each of the seven emails, added in the Webinar Manager and checked when saved, with one line per email about its links; every page word but the headline, the host, the form's heading and its button optional; the form with a first name, an email address and the one newsletter sentence; promo codes with dashes, such as `BF-Webinar` (`docs/WEBINAR-CAMPAIGN.md` §22) | Building email 01's Mailchimp flow; different links in the emails; sending from the page; payments, checkout and entitlements; the database; the copy of the system for other websites (its own pull request)                          | A standard email is used wherever the owner adds none; an own email that can't do its job is refused at its box and nothing is saved; nothing unsaved is published or prepared; a webinar published before W4 keeps working; proposed WB-033…WB-037 (`docs/test-reports/2026-12-12-w4-feature-lines-proposed.md`, awaiting the owner)                                                                                                           | W3 (#60, merged)                                                                    | Built and checked locally (`docs/test-reports/2026-12-13-w4-candidate.md`); not merged: the independent review is open                                                                                                                                                                                                                                                        |

Every sprint gets a record at `docs/sprint-prompts/[SPRINT_ID]-[SLUG].md`.

## CI1 — before the webinar merge

In progress. Require current-head Code Check and critical Preview journeys in the owner’s close workflow. Complete after a broken/fixed disposable PR demonstrates NO-GO and recovery, followed by the deployment smoke check.

## Launch Gate

- [ ] All launch-scope sprints are Done; accepted deferrals cite a decision ID and backlog owner.
- [x] Launch Gate harness installed and proven on a verified Preview (sprint T0, PR #36 merged 9 September 2026 — `docs/sprint-prompts/T0-testing-readiness.md`). `docs/FEATURE-LIST.md` v3 approved by the owner on 10 September 2026; the suite (one test per line) is written on `claude/t1-gate-suite`.
- [ ] **Launch Gate passed (GO).** Still **NO-GO** by the gate's own rule (100 % on a full run), but the picture changed on 11 September 2026. First full run at `8b5460c`: 104 passed · 16 failed (`docs/test-reports/2026-09-11-test-report.md`). Then sprint T2 (PR #38, merged `0b5b66c`) fixed the suite and shipped the critical fixes — **FM-011 the Blocker and PR-006 are verified fixed**, last full run at `c56e9ec` 105 passed · 12 failing lines. Remaining red, all by decision or provider: PR-001–PR-004 deferred (Upstash + Turnstile); PG-003, PG-011, PG-018 accepted cosmetic; FM-002/005/006, FM-010, PY-010 blocked by Mailchimp's temporary per-address signup restriction on the test mailbox (fixes unit-tested, unproven live — one controlled check then a full run when it lifts). Records: `docs/sprint-prompts/T2-gate-run-and-critical-fixes.md`, `T3-launch-prep.md`.
- [x] **Morning check live** (sprint T3, PR #39 merged `67a9935`, 11 September 2026): six owner-approved read-only checks (PG-001, PG-005, PG-007, PG-015, AC-011, IN-010) run daily at 01:30 UTC against Production; **Morning Check #1 succeeded** on `main`. The failure-email path is unverified by the owner's choice.
- [x] **Launch prep** (sprint T3): four Amazon listings live (Kindle, Hardcover, Paperback, Workbook); Privacy and Terms settled with no confirm marker left (still noindexed by owner decision); Google Search Console verified and `sitemap.xml` submitted — 21 pages discovered.
- [ ] Full `QA-CHECKLIST.md`, `SECURITY-CHECKLIST.md`, and `LAUNCH-CHECKLIST.md` pass.
- [ ] Primary journey works on the real domain.
- [ ] Content sites have an approved editorial workflow, editor roles, media ownership, redirects, backup/export plan, and client training.
- [ ] Rollback owner and action are known; database recovery limits are understood.

## Post-launch backlog

Deferred or retired scope is never silently deleted. Record the item, value, owner, dependency, decision ID, and reason. Promote one item at a time into a scoped sprint.

## Universal sprint exit gate

- [ ] Allowed paths and acceptance criteria are satisfied; out-of-scope behavior is preserved.
- [ ] `[TYPECHECK_COMMAND]`, `[LINT_COMMAND]`, `[TEST_COMMAND_OR_N/A]`, and `[BUILD_COMMAND]` pass.
- [ ] Manual and accessibility checks for affected journeys pass.
- [ ] Deployed Preview is tested on desktop and mobile; Vercel or the approved equivalent is named in the record.
- [ ] Security sections touched by the diff pass.
- [ ] Codex reviewed the immutable merge-base-to-head range and returned Approve.
- [ ] No substantive change occurred after the reviewed head; otherwise Preview and review were repeated.
- [ ] `PROJECT-STATUS.md` and this roadmap were updated in the same authorized branch.
- [ ] After merge, Production smoke test passes.

Database sprints additionally record migration classification (additive, reversible, or destructive), non-production verification, backup/recovery needs, and the fact that schema rollback cannot restore lost data.

## Ordering rationale

`[One short paragraph explaining why this sequence is the smallest safe path to the primary outcome. Cite decision IDs when the order changes.]`

**Next:** set the active sprint in `PROJECT-STATUS.md`, then run it through `WORKFLOW.md`.
