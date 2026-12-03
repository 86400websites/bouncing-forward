# Codex review brief — W3-webinar-manager

**Review state: approved in round 5 (Codex, 3 December 2026).** The factual fields below were recorded by the builder from the PR at round 5's dispatch. Round 5's returned record (APPROVE at `f26088d`, no new findings; round 4's Should-fix stays deferred) is at the end, after round 4's record and the builder's response.

## Review target

Repository 86400websites/bouncing-forward. Branch claude/w3-webinar-manager, **stacked on W2** (the PR targets claude/w2-webinar-report, which is stacked on W1). Sprint record docs/sprint-prompts/W3-webinar-manager.md. Recorded at dispatch (3 December 2026):

- **PR:** #60 — https://github.com/86400websites/bouncing-forward/pull/60 (base branch claude/w2-webinar-report)
- **Review base:** `52a682ea098a14d4bbf5c6a117568133db554ae1`, W2's reviewed head, which this branch contains.
  - The stack's merge-base with origin/main is `58019b18195aa95e8ca08d5ea66390b77afefc7a`, unchanged since round 4.
  - The base branch also carries W2's round-5 docs commit after `52a682e`, which is not in this branch, so the PR's diff starts at their merge-base, `52a682e`.
- **Reviewed head:** `f26088d9d011700e7aeda4c0266a765da2341c80`. This is the code head. The later commit updates only this brief, docs/PROJECT-STATUS.md and docs/ROADMAP.md; check with `git diff --stat f26088d..HEAD`.
- **Range:** `git diff --name-status 52a682ea098a14d4bbf5c6a117568133db554ae1..f26088d9d011700e7aeda4c0266a765da2341c80`: 58 paths (27 added, 31 modified), the same paths as round 4.
- **This round's delta** (`git log --oneline 708da01..f26088d`):
  - `64e844e`: round 4's brief, PROJECT-STATUS and ROADMAP.
  - `9863199`: the fix, in `src/lib/webinar-campaign/mailchimp-manager.ts`, `tests/unit/webinar-manager-mail.test.mjs` and the sprint record (its new section "Independent review round 4 (Codex, 3 December 2026)").
  - `f26088d`: the merge of W2's round-5 code head `52a682e`: W1's round-4 fix (reviewed under #56) and W2's test-only change (under #58). No conflict.
  - The W3 files this round changed: `git diff --stat 64e844e..9863199`.
- **Code Check** (GitHub Actions run 47103901164, head f26088d, Node v22.23.5): typecheck, lint, format ("All matched files use Prettier code style!"), unit tests `# tests 413 # pass 413 # fail 0 # skipped 0`, build, audit and gitleaks ("no leaks found"). All pass.
- **Preview regression** (CI1): this PR targets W2's branch, not main, so CI1's run for this head stops at "Locate the immutable PR Preview" and marks the head's "Preview regression" status failed, by design: `ci-preview.mjs` needs an open PR into main at the head. This head's run (47104178005) did so, and the head's "Preview regression" status is failed and points at that run. CI1 gates W1's PR (#56) only; this PR gets a real run once it is retargeted to main.
- **Preview deployment** for the head: https://bouncing-forward-h5qrxaacn-86400-s-projects.vercel.app (deployment 8255615184, state success).
  - Manager mode follows that branch's Preview settings (`BF_WEBINAR_MANAGER` and the report settings).
  - Mailchimp stays off on every Preview unless `BF_MANAGER_MAILCHIMP=on`.
- **Database:** unchanged since round 3. 004 was applied to TEST on 2 December 2026 and, after round 2's finding 5, refreshed and proven 73/73, with every stored function body matching (8 of 8) and the down file rehearsed (docs/test-reports/2026-12-02-w3-test-sql-proof.md; docs/database-changes/W3-webinar-manager.md). **Not applied to PROD.**
- **Local checks** at the head (Windows, Node 24): all pass.
  - typecheck, lint, `prettier --check --end-of-line auto .` and `git diff --check`
  - `pnpm run test:unit` 413/413 (webinar-report 123, webinar-campaign 123, webinar-manager 81, webinar-manager-mail 68, critical-fixes 7, webinar-registration 5, and main's ci-browser-guards 3, ci-regression-report 1, live-mailchimp-verdict 1, sitemap 1)
  - `node scripts/generate-email-templates.mjs --check`
  - the campaign self-test (57 checks) and `copy-file --check`
  - `pnpm build`
  - `pnpm test:e2e:list`: 173 tests in 52 files. WB-025…WB-032 have no entries, as those lines are still PROPOSED.
  - gitleaks over every branch's history: no leaks
- **Owner decisions:** as in round 4, and recorded in docs/PROJECT-STATUS.md.
  - The manager itself, and "new words every time".
  - The compressed test schedule.
  - Email 01 stays one hand-built Mailchimp flow.
  - Clearing an earlier webinar's numbers needs the tick only.
  - No new costs.
  - Commit, push and the stacked PR authorised.

  On 3 Dec the owner finished the Mailchimp and Vercel setup, and asked for every Blocking finding to be fixed, and the Should-fix findings too where small. After round 4 the owner chose to fix its Blocking finding before merge. Its Should-fix (duplicate drafts from concurrent Prepares) is not small, so it is deferred as Codex allowed: the owner runs one Prepare at a time until it is fixed.

- **Still open:**
  - The manager's own words (PROPOSED).
  - The public `errors.changed` and `api.changed` (PROPOSED).
  - Feature lines WB-025…WB-032 (PROPOSED).
  - New this round: a clearer Prepare read-back line and update line, and a new runbook §22.9 row (PROPOSED in the sprint record's round-4 section, not applied).
  - A Preview run in manager mode.
- **Owner risk to note, not a finding unless the code is wrong:** whether Mailchimp stores a draft's HTML exactly as sent is UNVERIFIED. The check now tolerates formatting only, so if Mailchimp changes more (a tag or attribute of its own, an implied `<tbody>` written out), Prepare's read-back fails closed for every email ("Mailchimp did not keep the email's words as sent") and nothing is scheduled. The first real Prepare is the first evidence.
- **History note (unchanged):** the branch was first built on a local, never-pushed W1+W2 snapshot and rebased onto W2's final head. Its three local commits were squashed into one before the first push, so that no commit carries a key-shaped test literal (gitleaks). Nothing was force-pushed.

Compare all paths against the sprint record's file list; document explicit owner exceptions. Verify deployment, CI and review refer to that head. Return a mismatch before reviewing if they disagree.

## Read for context

You are a findings-only reviewer. Follow AGENTS.md, the sprint record, docs/PROJECT-STATUS.md, docs/ROADMAP.md, docs/WORKFLOW.md, docs/SECURITY-CHECKLIST.md and docs/ENVIRONMENT-PARITY.md. Inspect all runtime, test, build, data and configuration changes in the pinned range and relevant unchanged neighboring paths (W1's `src/lib/webinar-campaign/{campaign,config,timing,handler,audience}.ts`, W2's `report-*.ts`, the operations tool `scripts/webinar-campaign.mjs`). Keep work read-only; do not install, edit, apply SQL, send mail or write to customer systems.

## Sprint intent

Verify that the owner can run each webinar from `/report/webinar` — details, new words, preview, publish, Mailchimp prepare/schedule/unschedule/check for emails 02–07 with the owner's own send times, start a new webinar, clear an earlier webinar's numbers — and that with `BF_WEBINAR_MANAGER` unset the site behaves exactly as W1 + W2. No sending from the page, no email 01 automation via the API, no multi-session webinars, no payment or entitlement change.

## Checks and evidence

Run pnpm typecheck, pnpm lint, pnpm format:check, git diff --check, node --test tests/unit/webinar-manager.test.mjs tests/unit/webinar-manager-mail.test.mjs, node --test tests/unit/webinar-campaign.test.mjs tests/unit/webinar-report.test.mjs, pnpm run test:unit, node scripts/generate-email-templates.mjs --check, pnpm build and pnpm test:e2e:list in a prepared safe environment. Use the builder's head-matched evidence and the TEST proof for any database claim. Reviewers do not run live provider tests, publish, prepare or schedule anything, or reset data. For any command that cannot safely run, state why. Check Code Check and Preview against the immutable head.

## Hunt list

- **This round is narrow.** Review this round's delta only: the fix `9863199` and the merge `f26088d` of W2's round-5 head (W1's fix is reviewed under #56, W2's test-only change under #58). Report a problem outside the delta only if it is Blocking; list anything else as a follow-up, not a finding. Rounds 1–4 covered the whole range; their hunt lists are in the git history of this brief.
- **Round 4's Blocking finding at the new head:** the stored-email check (`substanceOf`, `contentCurrent`, `mergeTagsOf`, `styleValue` and `collapse` in `mailchimp-manager.ts`, used by Prepare, Schedule and status) now compares every tag in its place with all its attributes, each `<style>`'s rules, a `<title>`'s words, every comment in its place and the doctype, and tolerates formatting only. Confirm that a copy changed in anything a reader sees or can click, Codex's `display:none` case included, never counts as current, and that a copy changed only in formatting still does.
- **Round 4's Should-fix, deferred:** duplicate drafts from concurrent Prepares stay possible; the owner runs one Prepare at a time until it is fixed. Not a finding this round unless the delta makes it worse.

## Returned record

State confirmed immutable range, scope match, paths inspected, checks run/skipped, current CI/Preview evidence, and serious findings in priority order. Per finding give Blocking or Should-fix, path:line and flow, issue, concrete failure, minimal correction, confidence and deferral disposition. With no findings say **No findings** and give evidence. End with exactly one verdict, APPROVE or REQUEST CHANGES, and restate both SHAs per AGENTS.md. The owner/builder appends the returned record; after substantive changes refresh Preview and repeat independent review.

## Round 2 — REQUEST CHANGES at `1f6b40d` (Codex, 2 December 2026)

The returned record, verbatim as the owner pasted it (the reviewer's link labels included):

Range and scope. GitHub’s PR head matched f3d7d6a16971cb6d8a4967d4aedb2678aa17f8ec. The W2-head-to-W3-code range contains 47 paths, 27 added and 20 modified. The later delta was exactly the owner-approved documentation exception covering docs/code-reviews/W3-webinar-manager-review.md, docs/PROJECT-STATUS.md and docs/ROADMAP.md. I inspected manager authentication, pages and actions, draft validation, event selection and caching, registration, previous-event reset, email rendering, Mailchimp preparation and scheduling, migration 004, generated templates and tests. The recorded owner decisions include custom follow-up times, manual email 01 and checkbox-only clearing of an earlier webinar’s counts. Manager copy and WB-025–032 remain proposed. Branch brief

Checks and evidence. On the detached reviewed head, typecheck, lint, Windows-adjusted Prettier, range git diff --check, both focused Node suites, pnpm run test:unit, node scripts/generate-email-templates.mjs --check, build and e2e discovery passed. GitHub confirmed 373 unit passes, zero skips, successful format, build, audit and secret scan, and successful Preview deployment 8228751045 at this head. Playwright discovered 171 tests in 52 files and zero WB-025–032 entries. A manager-mode Preview run remains unverified. Migration 004’s TEST record reports 56/56 checks. PROD application and rollback rehearsal remain pending. No provider operation or database change was performed during review. Code Check · Preview · TEST proof

1. Blocking — Scheduling trusts a saved segment’s identity after its recipient rules change.
   Location src/lib/webinar-campaign/mailchimp-manager.ts:2613, scheduling emails 06–07.
   Issue and failure scenario Schedule checks the segment name, type, ID and campaign attachment, but omits the rule comparison used during Prepare. If someone edits the saved segment in Mailchimp after preparation and removes a buyer or no-offer exclusion, the same ID still passes. The manager can queue sales email to excluded contacts.
   Suggested fix Run the existing segment-rule comparison against the fresh scheduling snapshot and refuse all schedule writes when a required rule differs. Confidence high. Fix before merge.
2. Blocking — A stale registration form can enroll someone in a different webinar.
   Location src/app/conversation/seat-form.tsx:215 and src/app/api/conversation/route.ts:49, public seat registration.
   Issue and failure scenario The form knows which campaign the visitor saw but posts only the session ID. Every manager webinar uses main. If the owner publishes webinar B while a visitor has webinar A’s form open, the handler can apply B’s tag and start B’s email journey while the browser confirms A’s date.
   Suggested fix Bind manager-mode submissions to the displayed campaign ID. Compare it with the live campaign before any provider write and ask the visitor to reload if it changed. Keep classic-mode compatibility. Confidence high. Fix before merge.
3. Blocking — The manager returns the stored Zoom URL to the browser.
   Location src/lib/webinar-campaign/manager.ts:769 and :1203, editor and new-webinar form.
   Issue and failure scenario The server puts the existing meeting URL into client form data. When there is no draft, the new-webinar form can receive the value from BF_WEBINAR_ZOOM_URL. Opening an authenticated manager page therefore delivers the stored URL, potentially including a passcode, contrary to the sprint’s explicit browser boundary.
   Suggested fix Keep the stored value server-side. Show whether a link is configured, accept an optional replacement, and retain or copy the existing value on the server. Confidence high. Fix before merge.
4. Blocking — A retained HTML comment can make altered email content pass scheduling.
   Location src/lib/webinar-campaign/mailchimp-manager.ts:423, prepared-content verification.
   Issue and failure scenario When the stored HTML differs from the rendered email, contentCurrent still accepts it if the old fingerprint comment survives. An edited CTA or deleted paragraph can therefore pass Prepare and Schedule as the owner-approved version.
   Suggested fix Compare the actual stored body and CTA destinations with the approved render, normalizing only known provider transformations. Require preparation again when that comparison fails. Confidence high. Fix before merge.
5. Should-fix — Prepare and Save can race past the start-time lock.
   Location src/lib/webinar-campaign/manager.ts:1356 and supabase/sql/004_webinar_manager.up.sql:324, concurrent manager tabs.
   Issue and failure scenario Save checks preparedAt before issuing its update. Prepare can set prepared_at after that read without advancing the revision. The pending save can then commit a different start time after preparation, leaving the draft and prepared tags out of sync. The sprint record acknowledges this race.
   Suggested fix Enforce the time lock in the database update and bind preparation to the revision it validated. Confidence high. May defer through merge while manager mode stays off. Fix before operators use Prepare and Save concurrently.

REQUEST CHANGES — review base 5c9bf6a4bc00a4fd59ce940ba95ff128be46bb08 · reviewed head 1f6b40d12513facf8843355bf18bd3f3bee369fc

### Builder's response (commits `e975c51`, `cade1ea`, `0640970`)

All five findings were confirmed against the code and fixed, with tests. Details, test names and the new words are in the sprint record, "Independent review round (Codex, 2 December 2026)".

1. **Blocking, Schedule trusted a saved segment after its rules changed.** Schedule now runs Prepare's own setup check (`setupPlan`) on its fresh snapshot: every tag must exist, and every segment must exist with exactly the rule Prepare would write. Anything missing or different refuses the whole run with zero writes and says to prepare first.
2. **Blocking, a stale registration form could enrol someone in a different webinar.** The form sends `webinar`, naming the webinar it shows (its id and exact start, `sessionBinding` in `timing.ts`; never the Mailchimp tag). The handler compares it with the live webinar before anything reaches Mailchimp (only the rate limits, which count every request, come first) and answers 409 `changed`; the form asks the visitor to reload (`errors.changed`, PROPOSED). Required in manager mode; in classic mode a body without it still saves, and a wrong one is refused the same way.
3. **Blocking, the manager sent the stored Zoom link to the browser.** The Zoom box is always empty. The page says a link is saved and that an empty box keeps it; the server keeps or copies the saved link, and a typed link replaces it. Nothing fills a form from `BF_WEBINAR_ZOOM_URL`. The leak check covers every manager view.
4. **Blocking, a retained HTML comment could make altered content pass.** The fingerprint no longer vouches for anything. A stored copy is current only when it is the render itself, or when its substance matches: the visible words, every link, image source and alternative text, and the comments that hold Outlook's button parts. Only markup differences are tolerated.
5. **Should-fix, Prepare and Save could race past the start-time lock.** SQL 004 now enforces both: `webinar_manager_save` refuses another start time once prepared (`locked`) in the same statement as the revision check, and `webinar_manager_mark_prepared(text, bigint)` stamps only the revision the page read (`marked`, `stale` or `missing`). Prepare marks before anything goes to Mailchimp and sends nothing on `stale`. TEST: refreshed, 73/73, down rehearsed (above).

## Round 3 — REQUEST CHANGES at `4a387fe` (Codex, 3 December 2026)

The returned record, verbatim as the owner pasted it (the reviewer's link labels included; its two-column table set as a Markdown table):

Range and scope. GitHub’s PR head matched d505cbfac915eac191c98562bed3acabf3b62566. The range from W2’s reviewed code head contains 57 paths, 27 added and 30 modified. The sole later commit changed exactly the W3 review brief, docs/PROJECT-STATUS.md and docs/ROADMAP.md, as authorized. I reviewed manager pages and actions, session checks, draft validation and storage, event selection and caching, registration, report reset, email rendering, scheduling, migration 004 and tests. The sprint records the ten additional paths required to bind W1’s form to the displayed webinar. Manager copy and WB‑025–032 remain proposed. Branch brief

| Round‑2 finding                                    | Round‑3 disposition                                                                                                                                            |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Changed recipient rules after Prepare           | Fixed. Schedule rechecks the fresh segment rules, including buyer and no-offer exclusions, before schedule writes.                                             |
| 2. Stale form enrolls a visitor in another webinar | Fixed. Manager submissions must match the displayed event ID and exact start. A mismatch returns 409 before Mailchimp. Classic clients may omit the new field. |
| 3. Stored Zoom URL reaches manager forms           | Fixed. The form receives an empty field and a saved-link hint. Retaining or copying the existing URL happens server-side.                                      |
| 4. Edited email passes its content check           | Partially fixed. A retained fingerprint alone no longer suffices. Exchanging two existing link destinations still passes.                                      |
| 5. Prepare and Save bypass the time lock           | Fixed. SQL enforces the prepared-time restriction during Save. Prepare marks the revision it read and stops before provider work if that revision is stale.    |

1. Blocking — Schedule accepts an email whose join and unsubscribe destinations have been exchanged.
   Location src/lib/webinar-campaign/mailchimp-manager.ts:501, stored-email comparison used by Prepare and Schedule.
   Issue and failure scenario The comparator sorts href, src and alt values independently of their elements. In an offline check using the reviewed email 04 template, exchanging the HTML join CTA’s destination with the footer unsubscribe destination left the words, attribute collection and Outlook comments unchanged. contentCurrent returned true. The manager can therefore queue a message whose visible “Join” button leads to unsubscribe.
   Suggested fix Compare each effective destination with its corresponding rendered anchor or image. Add the swapped-destination template as a regression case for both Prepare and Schedule. Confidence high. Fix before merge.
2. Blocking — Manager-mode report routes read the webinar store before verifying the report session.
   Location src/app/report/page.tsx:96, src/app/report/start-again/page.tsx:81 and src/app/report/reset/route.ts:42, private report access.
   Issue and failure scenario These routes resolve the live campaign before checking the session. On a cache miss, an unauthenticated request triggers the service-role webinar_manager_live RPC, which reads the published manager record. The reset route also returns early when there is no live webinar, before its normal origin and session checks. I verified the ordering in source. I found no evidence that this path returns private counts or the Zoom URL to the requester.
   Suggested fix Check report access and session first on the private pages. On reset, enforce origin and session before loading campaign context. Add a cold-cache test asserting zero store calls for a refused request. Confidence high. Fix before merge.

Checks and evidence. On the detached reviewed head, typecheck, lint, Windows-adjusted Prettier, range git diff --check, both focused Node suites, full unit suite, generated-template check, production build and Playwright discovery passed. The manager/mail suite passed 139/139, campaign/report passed 233/233, and the full suite passed 384/384 with zero skips. The offline campaign self-test passed 56 checks and the copy mirror passed. Discovery listed 171 tests in 52 files, with zero WB‑025–032 entries. GitHub confirmed successful Code Check and Preview deployment 8235726276 on the reviewed SHA. Manager-mode browser behavior remains unverified. Code Check · Preview

Database evidence. The refreshed 004 TEST record reports 73/73 checks, matches for all eight stored function bodies, and a completed down/up rehearsal. PROD application remains pending. No publish, prepare, schedule, reset, provider operation or database change was performed during this review. TEST proof

REQUEST CHANGES — review base 42cc79e311b3c3f87bbe0c0473e1e30be2ea3c48 · reviewed head 4a387fe78afe81897d6b18237ff4e969ca5eaa45

### Builder's response (commits `6cd0d35`, `708da01`)

Both findings were confirmed against the code and fixed. Each has new tests that fail on the reviewed code. No visitor-facing or owner-facing words changed, so nothing new is PROPOSED. Details are in the sprint record, "Independent review round 3 (Codex, 3 December 2026)", including two rounds of polish after further independent reviews. `708da01` merges W2's new code head `2cf00f3`, which carries W2's and W1's round-3 fixes and main at `58019b1` (CI1, PR #57).

1. **Blocking, Schedule accepted an email whose join and unsubscribe links had been exchanged.** The content check (`substanceOf` and `contentCurrent`, used by Prepare, Schedule and status) now reads the stored copy the way a mail program reads it:
   - Each tag that carries a compared attribute is compared in document order, with its own values. The compared attributes are `href`, `xlink:href`, `action`, `formaction`, `src`, `srcset`, `background`, `poster`, `data`, `alt`, `value` and `placeholder`.
   - Every `<a>` and `</a>` is compared in place.
   - Every merge tag must stay exactly as written and in the same order, read over the raw HTML (`mergeTagsOf`).
   - The visible words are compared in runs cut at those positions, so a link keeps its place among the words.
   - A tag that readers could parse differently (`CANONICAL_TAG`) makes the copy never current. So do elements read by other rules (`script`, `svg`, `xmp` and similar).
   - The fingerprint is set aside only as a comment standing alone outside every tag.
   - Common typographic entities (`&rarr;` and 17 more) decode as the HTML standard defines them.

   Codex's exchanged-link case and every case found by the follow-up reviews now fail. A reformatted copy still counts as current, including a Chromium round trip of each of the 33 rendered emails. Tests:
   - "Codex W3 round 3 #1: a copy whose links, image or alternative text changed places is never current…"
   - "…, a tag a mail program reads otherwise: …"
   - "…, the links, images and words the check left out: …"
   - "…, the fingerprint inside a link: …"
   - "…, Mailchimp's merge pass: …"
   - "…, where a link starts and ends: …"

   Residual: styles, classes, other attributes, and where tags without a compared attribute stand (a table cell, say) are not compared. Whether Mailchimp re-spells a stored copy in a way the check does not tolerate is UNVERIFIED. If it does, Prepare's read-back fails closed with "Mailchimp did not keep the email's words as sent", and nothing is scheduled.

2. **Blocking, the report's pages and routes read the webinar store before the report session.** New gates run before the webinar is loaded:
   - `/report` and `/report/start-again` check the report's settings and the session first (`reportSessionGate`).
   - In manager mode, `POST /report/reset` answers another site (403), the report switched off (303 `/report`) and a missing session (303 `/report?m=expired`) before reading the body or the store (`reportResetGate`).
   - `POST /report/login` refuses another site's request first (`reportLoginGate`).

   A signed-in owner sees exactly what they saw before. Tests:
   - "Codex W3 round 3 #2: the report's own settings and session come before the webinar store: …". This runs on a cold cache with every store call recorded, with a live webinar and with none, plus the reset with the report switched off.
   - "Codex W3 round 3 #2, the order of answers: …"

   Residual: a `POST /report/login` that passes the header-only same-origin check still loads the live webinar first. That load is no wider than an anonymous `GET /conversation`, and with the report off it reads nothing.

## Round 4 — REQUEST CHANGES at `708da01` (Codex, 3 December 2026)

The returned record, verbatim as the owner pasted it (the reviewer's link labels included):

Range and scope. GitHub’s PR head matched 64e844ed7b96f018e105b90160b79890f64c0745. The sole later commit changed exactly the W3 review brief, docs/PROJECT-STATUS.md and docs/ROADMAP.md, as authorized. The range from W2’s reviewed head contains 58 paths, 27 added and 31 modified. I reviewed manager pages and actions, session gates, draft and publish concurrency, campaign binding, private report routes, email rendering, preparation and scheduling, SQL 004 and tests. The sprint file list records the extension into W2’s report-handlers.ts. Branch brief

Round‑3 disposition. The exact join/unsubscribe swap is fixed: the comparator now binds each destination to its element and surrounding words. The private-read finding is also fixed: the report pages check settings and session before loading the webinar, and manager-mode reset rejects a foreign origin or missing session before a store read. A separate delivery failure remains in the email comparator.

Blocking — Schedule accepts email 04 with its visible join button hidden.

- Location: src/lib/webinar-campaign/mailchimp-manager.ts:659, stored-content comparison used by Prepare and Schedule. Reviewed source
- Issue: The comparator preserves the join URL and label but omits the inline style that determines whether recipients can see and click the button.
- Failure scenario: In an offline check against the pinned comparator and actual email 04 template, changing only the join CTA from display:block to display:none left contentCurrent true. With the Outlook-specific block unchanged, the manager can queue “We’re live” while recipients using the ordinary HTML version lose its join button.
- Suggested fix: Require the critical CTA to retain its rendered visibility and placement. Accept only known-safe provider formatting changes around it, and refuse scheduling when equivalence cannot be established. Retain the hidden-button case alongside the swapped-link test.
- Confidence: High. Fix before merge.

Should-fix — Concurrent Prepare actions can create duplicate campaign drafts.

- Location: src/lib/webinar-campaign/mailchimp-manager.ts:2283 and :2470, campaign snapshot and creation. Reviewed source
- Issue and failure scenario: Two tabs can prepare the same revision. Both can successfully mark it prepared, read a snapshot in which a campaign is missing, and create a draft with the same title. Subsequent runs detect the duplicate and require manual cleanup before scheduling. This finding comes from the code paths; no provider writes were attempted.
- Suggested fix: Allow one active Prepare operation per webinar across server instances, and take the provider snapshot after acquiring that right. Keep retries available after a failed or interrupted operation.
- Confidence: High. May defer through merge if the owner serializes Prepare operations until fixed.

Checks and evidence. On the detached code head, typecheck, lint, Windows-adjusted Prettier, range git diff --check, both focused Node suites, full unit suite, generated-template check, production build and Playwright discovery passed. Manager/mail passed 147/147 and campaign/report passed 242/242. The full suite passed 407/407 with zero skips. Discovery listed 173 tests in 52 files, with no WB‑025–032 browser entries. GitHub confirmed successful Code Check and Preview deployment 8250642207. The stacked regression stopped at “Locate the immutable PR Preview” as expected. Manager-mode browser behavior remains unverified. Code Check · Stacked regression · Preview

Database evidence. The recorded TEST proof for unchanged migration 004 reports 73/73 checks, all eight stored function bodies matched, and a completed down/up rehearsal. PROD application remains pending. No publish, prepare, schedule, reset or database change was performed during review. TEST proof

REQUEST CHANGES — review base 2cf00f3eeea13aec5ea97de8e23367c1fdc614a3 · reviewed head 708da01cb4e658b7e4e984efe5e997d911f2aa92

### Builder's response (commits `9863199`, `f26088d`)

The Blocking finding was confirmed against the code (Codex's copy counted as current) and fixed, with tests that fail on the reviewed code. The Should-fix is deferred, as Codex allowed. No visitor-facing words changed, and no owner-facing words reached the code or the runbook; a clearer read-back line is PROPOSED in the sprint record. Before commit, two independent reviewers checked the fix: one looked for copies that slip through, the other for false failures. They found one more Blocking gap and two Should-fix. The builder fixed the two in the code and left the third, about words, PROPOSED. A final reviewer then checked the result again. Everything is in the sprint record, "Independent review round 4 (Codex, 3 December 2026)", with the residuals.

1. **Blocking: Schedule accepted email 04 with its join button hidden.**
   - The check now compares the whole email, not a selection of it, as Codex suggested: keep what decides visibility and placement, and accept only formatting. It compares every tag in its place with all its attributes (styles and classes included), each `<style>`'s rules, a `<title>`'s words, every comment in its place, and the doctype.
   - Only formatting is tolerated: quotes, attribute order, letter case of names, entity spelling, line endings, indentation, runs of white space, and the white space CSS ignores around ":" and ";" in a style.
   - The round-3 tolerance for a `<meta>` or `<style>` added to `<head>` was removed. That change was never seen from Mailchimp, and an added `<style>` can hide the button. Its test is flipped.
   - From the review of this fix:
     - Merge tags moved into a `<title>`, and spelled with `&#124;` where they stood, are caught.
     - In the visible words only a browser's white space collapses, so a no-break, wide or zero-width space counts.
     - `styleValue` runs in linear time.

   Tests:
   - "Codex W3 round 4: a copy changed only in what a reader sees or can click is never current…" makes 21 such edits, Codex's `display:none` first. Each counted as current on `708da01`. Now status shows 04 not up to date, Schedule refuses with no writes, and Prepare rewrites 04 alone.
   - "Codex W3 round 4, formatting only…" checks that a copy only written otherwise still counts as current.

   Owner risk, recorded: whether Mailchimp stores a draft's HTML exactly as sent is UNVERIFIED. If it changes more than formatting, Prepare's read-back fails for every email and Schedule refuses, so it fails closed. The first real Prepare is the first evidence.

2. **Should-fix, deferred: concurrent Prepare actions can create duplicate drafts.** Deferred as Codex allowed: the owner runs one Prepare at a time until it is fixed. If two do race, Schedule refuses the duplicates and nothing is sent; the owner deletes the extra draft in Mailchimp.

`f26088d` merges W2's round-5 head `52a682e` (W1's round-4 fix and W2's matching test change), with no conflict.

## Round 5 — APPROVE at `f26088d` (Codex, 3 December 2026)

The returned record, verbatim as the owner pasted it (the reviewer's link labels included):

No new findings. The round‑4 hidden-button defect is fixed. The concurrent-Prepare Should-fix remains deferred under the owner’s one-Prepare-at-a-time decision.

Range and scope. GitHub’s PR head matched 7528a22ecfed3cd93fec53c62cc724a81a0709e2. Its sole later commit changed exactly the W3 review brief, docs/PROJECT-STATUS.md and docs/ROADMAP.md, as authorized. I reviewed 708da01..f26088d, concentrating on the email comparator, its manager/mail tests and the sprint record, and accounted for the inherited W1 adapter and W2 test-fake changes. Pinned brief

Fix verified. The comparator now checks each element and its attributes in document order, together with the surrounding words, style rules and Outlook comments. The email 04 regression changes the join CTA to display:none while retaining its URL, words and Outlook button. Status identifies the changed draft, Schedule refuses before writing, and Prepare repairs the affected email. A separate test confirms that supported formatting-only changes remain acceptable. Actual provider reformatting remains unobserved; a difference beyond the accepted formatting changes blocks scheduling. Comparator fix and tests

Deferred Should-fix. Two simultaneous Prepare actions can still create duplicate drafts. The owner will run one Prepare at a time until the operations are serialized across server instances. This remains an operational constraint of this approval.

Checks and evidence. On the detached reviewed head, typecheck, lint, Windows-adjusted Prettier, range git diff --check, both focused Node suites, the full unit suite, generated-template check, production build and Playwright discovery passed. Manager/mail passed 149/149 and campaign/report passed 246/246. The full suite passed 413/413 with zero skips. Discovery listed 173 tests in 52 files; the proposed WB‑025–032 lines still have no browser entries. GitHub confirmed successful Code Check and Preview deployment 8255615184. The stacked regression stopped at the expected main-target lookup. Manager-mode browser behavior and the first real Prepare remain unverified. No provider operation or database change was performed during review. Code Check · Stacked regression · Preview

APPROVE — review base 52a682ea098a14d4bbf5c6a117568133db554ae1 · reviewed head f26088d9d011700e7aeda4c0266a765da2341c80

### Builder's response

No new findings, so no change. The deferred Should-fix stays an operating rule until it is fixed: one Prepare at a time, in one browser tab. Serialising Prepare across server instances is recorded as a follow-up. After #58 merged (main `f4343af`), this branch merged main. That brings only the docs-only commits that recorded round 5 in W1's and W2's briefs. The PR was then retargeted to main, so CI1's main-target Preview regression runs for W3 for the first time. The owner applied 004 to PROD on 3 December 2026, and the builder verified it read-only: its 8 functions and 2 tables match TEST's proven objects and the reviewed file, no right is left to `anon`, `authenticated` or `PUBLIC`, RLS is on with no policies, and the single "current" row exists, switched off. Manager mode in a browser and the first real Prepare are part of the owner's end-to-end test on the live site on 3 December 2026; the Fri 4 Dec test webinar is postponed. This commit appends this record, updates the brief's status line, and marks W1–W3 approved and merged in `docs/PROJECT-STATUS.md` and `docs/ROADMAP.md`; the reviewed head stays `f26088d`.
