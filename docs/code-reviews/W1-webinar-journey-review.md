# Codex review brief — W1-webinar-journey

**Review state: approved in round 5 (Codex, 3 December 2026).** The factual fields below were recorded by the builder from the PR at round 5's dispatch. Round 5's returned record (APPROVE at `52fe6cf`, no findings) is at the end, after round 4's record and the builder's response.

## Review target

Repository 86400websites/bouncing-forward. Branch claude/w1-webinar-journey. Sprint record docs/sprint-prompts/W1-webinar-journey.md. Recorded at dispatch (3 December 2026):

- **PR:** #56 — https://github.com/86400websites/bouncing-forward/pull/56
- **Merge-base (origin/main):** `58019b18195aa95e8ca08d5ea66390b77afefc7a`, unchanged since round 4.
- **Reviewed head:** `52fe6cf1982006877dbe990ed79fd9a2a88ef472`. This is the code head. The only later commit on the branch updates this brief; check with `git diff --stat 52fe6cf..HEAD`.
- **Range:** `git diff --name-status 58019b18195aa95e8ca08d5ea66390b77afefc7a..52fe6cf1982006877dbe990ed79fd9a2a88ef472`: 55 paths (49 added, 6 modified), the same paths as round 4.
- **This round's delta** (`git log --oneline 3d615ae..52fe6cf`; `git diff --stat 3d615ae..52fe6cf`):
  - `03761fb`: round 4's brief.
  - `52fe6cf`: the fix, in `src/lib/webinar-campaign/audience.ts`, `tests/unit/webinar-campaign.test.mjs` and the sprint record (its new section "Independent review round 4 (Codex, 3 December 2026)").
- **Code Check** (GitHub Actions run 47100334480, head 52fe6cf, Node v22.23.5): typecheck, lint, format ("All matched files use Prettier code style!"), unit tests `# tests 141 # pass 141 # fail 0 # skipped 0`, build, audit and gitleaks ("no leaks found"). All pass.
- **Preview regression** (CI1's check of main's critical journeys against this head's Preview): run 47100581599, "Preview regression 52fe6cf1982006877dbe990ed79fd9a2a88ef472", success: job "Verified Preview regression" passed, and the head's "Preview regression" commit status is success and points at that run.
- **Preview deployment** for the head: https://bouncing-forward-74bqksyd6-86400-s-projects.vercel.app (deployment 8255127545, state success). The owner finished the Mailchimp and Vercel setup on 3 December 2026; reviewers do not change it.
- **Local checks** at the head (Windows, Node 24): all pass.
  - typecheck, lint, `prettier --check --end-of-line auto .` and `git diff --check`
  - `pnpm run test:unit` 141/141 (webinar-campaign 123, critical-fixes 7, webinar-registration 5, and main's ci-browser-guards 3, ci-regression-report 1, live-mailchimp-verdict 1, sitemap 1)
  - `node scripts/webinar-campaign.mjs self-test` PASS (57 checks), and `copy-file --check` (100 strings)
  - `pnpm build`
  - `pnpm test:e2e:list`: 160 tests in 49 files; 22 webinar-campaign entries for WB-001…WB-016
  - gitleaks over every branch's history: no leaks
- **Owner decisions** that change the planning brief, all recorded in docs/PROJECT-STATUS.md:
  - No toolkit: one seat form and seven emails.
  - "Approve all" of the words, the emails and WB-001…WB-016 (1 Dec).
  - G2, webinar-only people never get broad sends, and G3, the privacy fixes and the recording notice (both decided 2 Dec).
  - On 3 Dec the owner asked for every Blocking finding to be fixed, and the Should-fix findings too where small. After round 4 the owner chose to fix its Blocking findings before merge, and proposed postponing the test webinar of Fri 4 Dec 2026 08:00 SAST in favour of the owner's own end-to-end test after merge.
- **Still open:**
  - Round 3's PROPOSED words, unchanged (listed in the sprint record's round-3 section). This round adds no new words.
  - Not yet done: the Preview e2e with owner fixtures and the real-provider rehearsal (WB-015 and WB-016 MANUAL). Mailchimp has not yet answered a real PATCH; the owner's end-to-end test after merge includes a repeat sign-up.

Compare all paths against the sprint allowlist; document explicit owner exceptions. Verify deployment, CI and review refer to that head. Return a mismatch before reviewing if they disagree.

## Read for context

You are a findings-only reviewer. Follow AGENTS.md, the sprint record, docs/PROJECT-STATUS.md, docs/ROADMAP.md, docs/WORKFLOW.md, docs/SECURITY-CHECKLIST.md and docs/ENVIRONMENT-PARITY.md. Inspect all runtime, test, build, data and configuration changes in the pinned range and relevant unchanged neighboring paths. Keep work read-only; do not install, edit, apply SQL, send mail or write to customer systems.

## Sprint intent

Verify the new dormant-by-default BF event can register, deliver, join, replay and exclude buyers while existing BF journeys retain their contracts. Reporting is W2. No payment-flow replacement. Record any new service configuration and operator-only tasks.

## Checks and evidence

Run pnpm typecheck, pnpm lint, pnpm format:check, git diff --check, node --test tests/unit/critical-fixes.test.mjs tests/unit/webinar-registration.test.mjs, node --test tests/unit/webinar-campaign.test.mjs, pnpm run test:unit, pnpm build and pnpm test:e2e:list in a prepared safe environment. Use the builder's head-matched protected Preview smoke, proofs and full gate records and authorized manual evidence for any writes. Reviewers do not run live provider tests or reset data. For any command that cannot safely run, state why. Check Code Check and Preview against the immutable head and compare baseline failures. No credit for a skipped unit step or a full run with no selected feature tests.

## Hunt list

- **This round is narrow.** Review this round's delta (`3d615ae..52fe6cf`) only. Confirm round 4's Blocking finding is fixed at the new head and that the delta adds no new Blocking issue. Report a problem outside the delta only if it is Blocking; list anything else as a follow-up, not a finding. Rounds 1–4 covered the whole range; their hunt lists are in the git history of this brief.
- **Round 4's finding at the new head:** a contact found by the read is only ever updated, never created (`refreshSubscribed`, `restore` and `undoRestore` in `audience.ts`, now Mailchimp's update-only PATCH). A contact gone by then gets a 404, nothing more is written and the answer is "upstream"; the undo counts a 404 as done. Confirm that no path re-creates a contact without `webinar`, and that the exclusion re-sent with the seat tag never reaches a contact the read showed without it (A9).

## Returned record

State confirmed immutable range, scope match, paths inspected, checks run/skipped, current CI/Preview evidence, and serious findings in priority order. Per finding give Blocking or Should-fix, path:line and flow, issue, concrete failure, minimal correction, confidence and deferral disposition. With no findings say **No findings** and give evidence. End with exactly one verdict, APPROVE or REQUEST CHANGES, and restate both SHAs per AGENTS.md. The owner/builder appends the returned record; after substantive changes refresh Preview and repeat independent review.

## Round 2 — REQUEST CHANGES at `5d40480` (Codex, 2 December 2026)

The returned record, verbatim as the owner pasted it (the reviewer's link labels included):

Range and scope. GitHub’s PR head matched ab7597d511d5ba2ac700666f7f765ccf2655ff6a. The pinned range contains 55 paths, 48 added and 7 modified. The only later change was docs/code-reviews/W1-webinar-journey-review.md, the owner-approved documentation exception. I inspected the registration, join, calendar and replay routes, audience adapter, throttling, operator tool, seven email templates, tests and runbook against the branch brief, project status and roadmap. The single seat form, seven emails, shared Zoom link and webinar-only broad-mail exclusion match the owner’s recorded decisions. The legacy webinar, newsletter, checkout and entitlement handlers were outside the diff. Branch brief

Checks and evidence. On the detached reviewed head, pnpm typecheck, pnpm lint, pnpm exec prettier --check --end-of-line auto ., git diff --check, both focused Node suites, pnpm run test:unit, pnpm build and pnpm test:e2e:list passed. The legacy suite passed 12/12, the campaign suite 112/112 and the full unit suite 124/124. Playwright discovered 159 tests in 49 files, including 22 W1 entries. The offline campaign self-test and copy-file --check also passed. GitHub independently confirmed 124 passes, zero skips, successful format, build, audit and secret scan, and successful Preview deployment 8211569792 at the reviewed head. Protected Preview smoke, proofs, full e2e and the WB-015/WB-016 provider rehearsal remain unverified. The baseline sitemap failure predates W1. Code Check · Preview

1. Blocking — A concurrent restore can remove a webinar-only contact’s broad-mail exclusion.
   Location src/lib/webinar-campaign/audience.ts:685, failed registration cleanup.
   Issue and failure scenario One registration reads the contact as unsubscribed and decides to remove the exclusion. Before that removal lands, a second registration can successfully restore the contact and apply both tags. The first registration’s removal then lands last, leaving the contact subscribed and eligible for broad mail despite consenting only to webinar emails.
   Suggested fix Remove the unconditional tag removal from the refusal path, or serialize restore and compensation for the same audience member. Add a fake-provider test in which removal completes after the successful registration’s final tag write. Confidence high. Fix before merge.
2. Blocking — An archived contact can be subscribed before its exclusion is secured.
   Location src/lib/webinar-campaign/audience.ts:745, archived-contact restoration.
   Issue and failure scenario The adapter tolerates a rejected exclusion write and proceeds to subscribe the archived member. If the following exclusion write and compensating unsubscribe both fail, the contact remains subscribed without the exclusion. The error log records the risk, but a broad send can already select that person.
   Suggested fix Require a restore operation that establishes subscription and exclusion together. Where the provider cannot guarantee that, keep the contact suppressed and return a retryable outcome. Confidence high. Fix before merge.
3. Should-fix — The launch check can pass an email with no usable join link.
   Location scripts/webinar-campaign.mjs:2040, strict draft-content check.
   Issue and failure scenario The scanner validates links it finds without requiring the destination specified for that email. In an offline check, a “Join now” button pointing only to the site’s privacy page produced no finding. An operator could pass the launch check and send a reminder that cannot take recipients to the webinar.
   Suggested fix Require each approved template’s canonical join, calendar or replay destination as applicable. Confidence high. May defer through merge if the owner manually verifies every required destination before scheduling.

REQUEST CHANGES — review base de9d7d031bcb4437844755a043f11a57c89e769d · reviewed head 5d4048039445e4fb4afc82eca1dc4fff59f61bc2

### Builder's response (commits `38a7f0a`, `f509923`, `d0d267b`)

All three findings were confirmed against the code and fixed, each with a new or updated test. No visitor-facing words changed. Details are in the sprint record, "Independent review round (Codex, 2 December 2026)".

1. **Blocking, a refused sign-up's take-back after a parallel restore.** Only a refusal of the contact itself (blocked for compliance, or deleted on request) still takes `webinar` back. Every other refusal leaves it on the contact, which is not subscribed, so the tag changes nothing for it. Codex preferred removing the take-back altogether; that would break the approved WB-010 line ("a compliance-blocked one keeps no exclusion tag from the attempt"), so it was narrowed instead. Test: "Codex W1 #1: a take-back can never land after a parallel restore's final tag write…" (the removal is held until the parallel restore's last tag write has landed).
2. **Blocking, an archived contact subscribed before its exclusion was secured.** Nothing is restored until Mailchimp has accepted `webinar`. A refused or failed write answers "upstream" (try again, existing words) and leaves the contact archived, unsubscribed or transactional: Codex's "keep the contact suppressed and return a retryable outcome". Mailchimp's documented payloads have no single write that restores a member and tags it. Test: "WB-010 (Codex W1 #2) a contact whose exclusion write is refused is not restored…" (400, 404 and 503, alone and with every later write failing). See the open owner check above.
3. **Should-fix, the strict draft check passed an email with no usable destination.** `EMAIL_DESTINATIONS` records each approved email's destinations: 01–02 the joining link and the calendar file, 03–04 the joining link, 05–07 the replay page, each exactly as expected for its session. A missing one is a problem in `launch-check` and a warning in `check`. Test: "ops (Codex W1 #3): the strict draft check needs each email's own destination…"; Codex's "Join now" → privacy page example now fails.

## Round 3 — REQUEST CHANGES at `d0d267b` (Codex, 3 December 2026)

The returned record, verbatim as the owner pasted it (the reviewer's link labels included):

Range and scope. GitHub’s PR head matched 5fba7add9e3d639e2012b851969d59f61ba72b21. The pinned range contains 56 paths, 49 added and 7 modified. The sole later commit changed only docs/code-reviews/W1-webinar-journey-review.md, as authorized. I reviewed the registration, join, calendar and replay routes, audience and rate-limit adapters, operator tool, seven email templates, tests and secret-scan configuration. The single seat form, seven emails and webinar-only broad-mail exclusion match the recorded owner decisions. The legacy webinar, newsletter, checkout and entitlement handlers have no changes in this range. Branch brief

Round‑2 disposition. Finding 1’s concurrent ordinary-refusal case is fixed. A refused registration leaves the exclusion in place, with take-back restricted to compliance-blocked or forgotten contacts under WB‑010. Finding 2’s rejected pre-mark case is fixed, but an accepted pre-mark can still be lost during unarchive. Finding 3’s original privacy-link example now fails the launch check, but a commented-out anchor can still produce a false pass.

1. Blocking — An archived contact can still end up subscribed without the broad-mail exclusion.
   Location src/lib/webinar-campaign/audience.ts:810, archived-contact restore.
   Issue and failure scenario The provider accepts the exclusion on the archived record, then drops it during unarchive. If reapplying the tag and the compensating unsubscribe both fail, the contact remains eligible for broad mail. The adapter logs the failure. A later retry takes the already-subscribed path and adds only the event tag. The repository’s own fake-provider test models this sequence at tests/unit/webinar-campaign.test.mjs:1895. Whether the live provider preserves the tag remains unverified.
   Suggested fix Keep archived contacts suppressed and return the retryable outcome until the restore path can guarantee exclusion. Checking only that the provider accepts the pre-mark would leave its durability across unarchive unresolved. Confidence high in the code path. Fix before merge.
2. Should-fix — A commented-out join link passes the strict launch check.
   Location scripts/webinar-campaign.mjs:2119, email destination verification.
   Issue and failure scenario In an offline check, email 04 correctly failed when its visible “Join now” button led to the privacy page. Adding the correct join anchor inside an ordinary HTML comment cleared the finding. Recipients would still have no working join button.
   Suggested fix Exclude comments and non-rendered content before checking required clickable destinations. Keep the commented-anchor case as a regression test. Confidence high. May defer through merge if the owner verifies the rendered CTAs before scheduling.
3. Should-fix — A concurrent opt-out can produce a false email confirmation.
   Location src/lib/webinar-campaign/audience.ts:630, already-subscribed registration.
   Issue and failure scenario The adapter discards the member-update response. An offline adapter check started with a subscribed contact, returned unsubscribed from the update, then accepted the tag write. The adapter reported the contact as emailable, so the visitor would be told that joining details were on their way.
   Suggested fix Inspect the returned member status before triggering the journey. Use the existing non-emailable confirmation for a suppressed contact. Confidence high. May defer through a dormant merge. Fix before activation.

Checks and evidence. On the detached reviewed head, typecheck, lint, pnpm exec prettier --check --end-of-line auto ., range git diff --check, both focused Node suites, pnpm run test:unit, production build and Playwright discovery passed. The focused suites passed 12/12 and 114/114. The full suite passed 126/126 with zero skips. Discovery listed 159 tests in 49 files. The offline campaign self-test passed 56 checks, and copy-file --check passed. GitHub confirmed the format, unit, build, audit and secret-scan steps and successful Preview deployment 8235682615 on the reviewed SHA. Protected Preview smoke, proofs, full e2e and the real-provider rehearsal remain unverified. Code Check · Preview

REQUEST CHANGES — review base de9d7d031bcb4437844755a043f11a57c89e769d · reviewed head d0d267b2938b501fa0a8d365d38f7a048ddeb8ef

### Builder's response (commits `5879634`, `3d615ae`)

All three findings were confirmed against the code and fixed. Each has new tests that fail on the reviewed code. No visitor-facing words changed: the visitor sees the existing "try again" or honest "can't email" words. Before commit, independent reviewers checked the fix three more times. Everything they confirmed is fixed and listed in the sprint record, "Independent review round 3 (Codex, 3 December 2026)", with the residuals. `3d615ae` merges main at `58019b1` (CI1, PR #57), with no conflict.

1. **Blocking: an archived contact could end up subscribed without the exclusion.**
   - A sign-up never restores a contact it reads as archived (`leaveArchived`). It reads once and writes nothing. The visitor gets the existing honest "can't email" answer, with the joining link and the calendar file still on the page.
   - The answer is not "try again", because no retry could succeed. WB-008 keeps the 502 for a failed provider call.
   - The server logs one fixed warning that names nobody. The contact stays archived until someone unarchives it by hand and straight away adds `webinar`, as the runbook's new "Archived" row says.
   - This is Codex's first suggestion: keep the contact suppressed. Unsubscribed and transactional contacts are restored exactly as before.

   Test: "WB-010 (Codex W1 round 3 #1) an archived contact who signs up is left archived: …". It also covers a contact found archived only at the second read (a "Member Exists" race).

   The WB-009 and WB-010 wording change is PROPOSED. Round 2's open owner check (does Mailchimp keep a tag on an archived contact) no longer applies.

   Residual: a contact archived after the sign-up's read, and before its restoring write (normally under a second), still takes the restore path.

2. **Should-fix: a commented-out join link passed the strict launch check.** Only a destination a reader can click now counts (`clickableHrefs`).
   - The check reads markup as a browser's HTML tokenizer does (`readTag`, `readMarkup`).
   - It skips comments (Outlook-only blocks included), the head, and `script`, `style`, `title`, `template`, `textarea` and similar blocks. It also skips parts hidden by their own `hidden` attribute or an inline `display:none` or `visibility:hidden`.
   - A link with nothing visible to click never counts, and neither does an image-map `<area>`.
   - An address is trimmed only as a browser's URL parser trims it, so a no-break space at either end fails.
   - The check also reads each email as Outlook for Windows does (VML buttons), and each destination must be reached there too.

   Tests:
   - "ops (Codex W1 round 3 #2): only a link a reader can click counts as an email's destination: …" covers Codex's case and many more.
   - "… markup is read as a browser reads it, …"
   - "… Outlook for Windows shows the VML button instead of the web one: …"
   - "… a link's address is trimmed only as a browser trims it: …"

   The self-test carries Codex's case (57 checks). The three new Outlook finding messages and the runbook's sentence are PROPOSED.

   Residual, recorded: the check reads the HTML without rendering it. It does not see hiding done by a style sheet, a class, other inline styles, or an element that hides its content by nature, such as a closed `<details>`. None is in the approved emails.

   Known residual, found after commit by the builder's last pre-dispatch check and not fixed this round, because it fails closed: `launch-check` reports the destinations missing for a valid draft that leaves out the optional `</head>` end tag. The check ends the head only at `</head>`, while a browser ends it at `<body>`. The approved emails, and every draft the operator tool renders, write `</head>`. A draft without it gets a false finding, never a false pass. It is recorded for a follow-up.

3. **Should-fix: a concurrent opt-out could produce a false email confirmation.** The update of an already subscribed contact now reads Mailchimp's answer (`refreshSubscribed`):
   - Only "subscribed" gets the seat tag.
   - Any other status gets no tag and the honest "can't email" answer.
   - An answer that cannot be read gets "upstream" (try again) and no tag.

   Test: "WB-010 (Codex W1 round 3 #3) an opt-out that lands between the read and the update: …".

## Round 4 — REQUEST CHANGES at `3d615ae` (Codex, 3 December 2026)

The returned record, verbatim as the owner pasted it (the reviewer's link labels included):

Range and scope. GitHub’s PR head matched 03761fb3594037e25dd8954c47cf5ed25d8ef28d. The sole commit after the reviewed head changed only docs/code-reviews/W1-webinar-journey-review.md, as authorized. The verified range from the new main contains 55 paths, 49 added and 6 modified. I reviewed registration, consent and audience updates, abuse controls, join/calendar/replay routes, email templates, operator checks, tests and runbook. CI1’s package.json change is already in the base. Branch brief

Round‑3 disposition. All three reported scenarios are fixed. A contact read as archived receives the non-emailable confirmation without a provider write. A commented-out anchor no longer satisfies the required join destination. An existing-member update that returns unsubscribed no longer triggers the journey or promises an email. A separate race remains when the contact disappears after the initial lookup.

Blocking — An existing-member update can recreate a webinar-only contact without its broad-mail exclusion.

- Location: src/lib/webinar-campaign/audience.ts:646, existing-subscriber registration. The restore path also uses a create-capable update at :812. Reviewed source
- Issue: The update sets status_if_new to subscribed. If it creates the member, the following write applies only the seat tag. The adapter derives its excluded result from the member it read before the update.
- Failure scenario: An offline check with the pinned adapter started with a subscribed, webinar-only contact carrying the exclusion. The contact was removed between lookup and update. The upsert recreated it as subscribed, the seat-tag write succeeded, and the adapter reported excluded: true. The recreated member had no exclusion and was eligible for broad mail.
- Suggested fix: Use an existing-member-only update for a member found by lookup. If it disappears, fail closed or restart through the new-member path that creates the subscription and exclusion together. Apply the same rule to restoration and retain the interleaving as a regression test.
- Confidence: High. Fix before merge.

Checks and evidence. On the detached code head, pnpm typecheck, pnpm lint, pnpm exec prettier --check --end-of-line auto ., range git diff --check, both focused Node suites, pnpm run test:unit, pnpm build and pnpm test:e2e:list passed. The focused suites passed 12/12 and 119/119. The full suite passed 137/137 with zero skips. Discovery listed 160 tests in 49 files. The offline campaign self-test passed 57 checks, and copy-file --check passed. GitHub confirmed successful Code Check, including audit and secret scan, successful deployment 8250659072, and a passing CI1 Preview regression at the reviewed code head. The later PR-head close result is separate. The W1 fixture-based Preview gate and WB‑015/WB‑016 rehearsal remain unverified by this review. Code Check · Reviewed-head Preview regression · Preview

REQUEST CHANGES — review base 58019b18195aa95e8ca08d5ea66390b77afefc7a · reviewed head 3d615ae45bd8f4887f996a642b66df7235106128

### Builder's response (commit `52fe6cf`)

The finding was confirmed against the code and fixed, with new tests that fail on the reviewed code. No visitor-facing or operator-facing words changed: the visitor sees the existing "try again" words, and the server's log lines keep their step-and-status form (for example "update 404 upstream"). Before commit, two independent reviewers checked the fix: one ran some 770,000 interleavings of outside changes (removal, archiving, opt-out, tag loss) and failed or lost answers against both versions of the adapter, and the other killed all 14 mutants of the fix. A follow-up corrected the sprint record's wording, and a final reviewer checked the result again. Everything is in the sprint record, "Independent review round 4 (Codex, 3 December 2026)", with the residuals.

1. **Blocking: an existing-member update could re-create a webinar-only contact without its exclusion.**
   - A contact found by the read is only ever updated, never created (Codex's suggestion). The update, the restore and the compensating undo now use Mailchimp's "Update list member" (PATCH) instead of the create-capable "Add or update" (PUT), and the adapter's method type rules PUT out at compile time. Each sends what it sent before, without the create-only `status_if_new` and the address.
   - A contact gone by then answers 404: nothing more is written and the answer is "upstream", so the visitor is asked to try again. The retry finds nobody and takes the new-contact path, which creates the subscription and `webinar` in one call.
   - The compensating undo counts a 404 as done: a contact that no longer exists is not subscribed. The 404 is still logged as a warning.
   - Belt and braces: on the already-subscribed path, the exclusion the read showed is sent again with the seat tag, as the restore already did. A contact that comes back without its tags before that call (archived and unarchived in between) still ends excluded. A contact the read showed without `webinar` never gets it (A9).

   Tests: four new tests named "WB-010 (Codex W1 round 4) …", one for each point above. Each fails on `3d615ae` and passes now. The fake Mailchimp models PATCH as update-only and PUT as add-or-update.

   Residuals, recorded:
   - Mailchimp's real answers to PATCH have not been seen yet; the owner's end-to-end test after merge includes a repeat sign-up.
   - `webinar` taken off by hand in the second between the read and the tag call comes back. This fails safe: less mail, never more.
   - The ops tool's `self-test --live` guard still allows only PUT for an update, which that self-test never reaches.

   Stack: W2's report tests have their own fake Mailchimp. W2's commit `696cc8a` (test-only) gives it the same update-only PATCH, so W2 and W3 pass with this fix merged in.

## Round 5 — APPROVE at `52fe6cf` (Codex, 3 December 2026)

The returned record, verbatim as the owner pasted it (the reviewer's link labels included):

No findings. The round‑4 contact-recreation race is fixed.

Range and scope. GitHub’s PR head matched 9c5305e2856e1af98c49e48d5d9ca166a46ca4a9. Its sole commit after the reviewed head changed only docs/code-reviews/W1-webinar-journey-review.md, as authorized. I reviewed 3d615ae..52fe6cf, covering the audience adapter, its regression tests, the sprint record and the prior review brief. Pinned brief

Fix verified. Refresh, restore and compensating unsubscribe now use update-only PATCH. If a contact disappears between lookup and update, the adapter returns a retryable failure without writing the seat tag. A retry that finds no member uses the create path, which establishes the subscription and broad-mail exclusion together. A missing contact during compensating unsubscribe is already in the required safe state. Four regression cases cover these paths and the reapplication of an existing exclusion alongside the seat tag. Audience adapter

Checks and evidence. On the detached reviewed head, typecheck, lint, Windows-adjusted Prettier, range git diff --check, both focused Node suites, the full unit suite, production build and Playwright discovery passed. The focused suites passed 12/12 and 123/123. The full suite passed 141/141 with zero skips. Discovery listed 160 tests in 49 files. The offline campaign self-test passed 57 checks, and copy-file --check passed. GitHub confirmed successful Code Check, including audit and secret scan, successful Preview deployment 8255127545, and a passing Preview regression on the reviewed SHA. The later PR-head close result is separate evidence. Code Check · Reviewed-head Preview regression · Preview

Follow-up. A real repeat sign-up exercising the new PATCH response remains part of the owner’s provider rehearsal. This review used offline tests.

APPROVE — review base 58019b18195aa95e8ca08d5ea66390b77afefc7a · reviewed head 52fe6cf1982006877dbe990ed79fd9a2a88ef472

### Builder's response

No findings, so no change. The follow-up is the owner's end-to-end test after merge, which includes a repeat sign-up and an address already on the list: the first real answers to the new PATCH. This commit only appends this record and updates the brief's status line; the reviewed head stays `52fe6cf`.
