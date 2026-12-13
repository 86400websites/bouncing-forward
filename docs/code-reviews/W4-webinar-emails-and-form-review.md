# Codex review brief — W4 — own webinar emails and the simple form

**Review state (13 December 2026): closed by the owner's decision to merge.** Both rounds came back with REQUEST CHANGES. Nine of round 1's ten findings were worked on in `346d5a3`, and round 2 looked at those fixes only: five are closed, and for the other four rare cases remain. The owner was told what remains and asked for the merge. Both records, what was done and the decision are at the end.

## Review target

Repository 86400websites/bouncing-forward. Branch claude/w4-webinar-emails-and-form into main. Sprint record docs/sprint-prompts/W4-webinar-emails-and-form.md.

- **PR:** [#63](https://github.com/86400websites/bouncing-forward/pull/63): the sprint, then the fixes of the first round, each followed by a commit of documents.
- **Review base:** `6306930b73d4346f061a7f24332d130be1ff814d` (main).
- **Reviewed head, round 2:** `346d5a3edb5d21644394a1e2f84b3b370e62f16a`. This is the code head. A later commit may update only this brief, docs/PROJECT-STATUS.md and docs/ROADMAP.md; check with `git diff --stat 346d5a3..HEAD`.
- **Reviewed head, round 1:** `96084607646221232276c0e7a26696b9fe98636c`.
- **Code Check, Preview regression and Preview deployment:** on the pull request's own head, which differs from the reviewed head in those three documents only. Read them with `gh pr checks 63`; `/api/health` on the Preview names the commit it runs.
- **Database:** no SQL in the range. W4 uses 003 and 004 as they are on TEST and PROD.
- **Local checks and rehearsals:** docs/test-reports/2026-12-13-w4-candidate.md.

Compare all paths against the sprint record's file list; document explicit owner exceptions. Verify deployment, CI and review refer to that head. Return a mismatch before reviewing if they disagree.

## Read for context

You are a findings-only reviewer. Follow AGENTS.md, the sprint record, docs/PROJECT-STATUS.md, docs/ROADMAP.md, docs/WORKFLOW.md, docs/SECURITY-CHECKLIST.md and docs/ENVIRONMENT-PARITY.md. Inspect all runtime, test, build and documentation changes in the pinned range and the unchanged neighbours they rely on (`event-source.ts`, `supabase/sql/004_webinar_manager.up.sql`). Keep work read-only; do not install, edit, apply SQL, send mail or write to customer systems.

## Sprint intent

Verify that the owner can, from `/report/webinar` alone, give any of the seven emails its own HTML and subject, leave every page word but four empty, and use a promo code such as `BF-Webinar`; that visitors see a form with a first name, an email address and one sentence; and that a webinar without own emails is sent exactly the standard ones. A webinar published before W4 must keep working after the release without anyone touching it. No change to payments, entitlements, the database, the settings, `/privacy`, the tags a sign-up writes, broad sends or email 01's hand-built flow.

## Checks and evidence

Run pnpm typecheck, pnpm lint, pnpm format:check, git diff --check, pnpm run test:unit, node scripts/generate-email-templates.mjs --check, node scripts/webinar-campaign.mjs copy-file --check, pnpm build and pnpm test:e2e:list in a prepared safe environment. Use the builder's head-matched evidence for the browser rehearsals. Reviewers do not run live provider tests, and do not save, publish, prepare or schedule anything on a real site. For any command that cannot safely run, state why. Check Code Check and Preview against the immutable head.

## Hunt list

- **Where an own email can lead.** Can HTML pass `ownEmailProblems` (`email-render.ts`) and `unreadableLine` (`mailchimp-manager.ts`) and still open another site, load something from another host, run a script, or lack a working unsubscribe link? Think of entities, comments, conditional comments, odd quoting, `<map>`/`<area>`, SVG, CSS and Mailchimp's merge tags. One reader finds the tags (`readMarkup`: the HTML standard's tag states), over the whole text, as a browser reads it and over each comment by itself.
- **Stored drafts.** `packEmails`/`unpackEmails` and their limits (`manager-store.ts`). A draft stored by the version before W4, with its `formHelper`, must still load, show, publish and go live. No stored email may make the public page, the joining link or the report unavailable.
- **The sign-up.** The form sends less (no last name, no country) and the server is the one that is live: `handler.ts` and `audience.ts` have no change, `validation.ts` only comments. Does anything still need one of the two fields?
- **What reaches Mailchimp.** An own email in Prepare, Schedule and status: the fingerprint, the editing marks taken out, the comparison with the stored copy, and the order and window rules. A standard email must be sent as before.
- **Email 07's time.** The rule stands in `timing.ts` (plan) and in `manager-model.ts` (check on save); do they agree for every offer end, also at 00:00, 09:00 and 09:01?
- **Nothing unsaved goes out, and no newer work is lost.** The revision a save names (`draft-state.ts` `Kept`, `editor.tsx`), two tabs, a save answered late or whose answer was lost, a file that opens slowly, a half-typed date, two actions at once (`action-form.tsx` `about`, `mailchimp-panel.tsx` `useLatest`), and the question before leaving (`unsaved.tsx`).
- **What is said after a publish, and minutes before an email goes out** (`afterPublish` in `manager.ts`, `changeInTime` in `mailchimp-manager.ts`): can the page ever send the owner to take an email back that then can't go out any more, or stay silent about one that goes out with old words?
- **Pages opened before the release** still post `last_name` and `country`: their visitor gets the same answer and the same tags as before.
- **The preview** of hostile HTML: the sandboxed frame and `framedEmail`.
- **Decided by the owner on 13 December 2026, not a finding:** `/privacy` stays as it is; the sentence under the form is the owner's own; and the owner sets up later how registrants get the newsletter. Until then they get the webinar's emails only (G2).
- **Known and accepted:** two Prepares at once can still create duplicate drafts (W3's deferred Should-fix). Whether Mailchimp keeps HTML exactly as sent is unverified; if not, Schedule refuses. The version before W4 cannot read a webinar published with W4 (docs/WEBINAR-CAMPAIGN.md §15).

## Returned record

State confirmed immutable range, scope match, paths inspected, checks run/skipped, current CI/Preview evidence, and serious findings in priority order. Per finding give Blocking or Should-fix, path:line and flow, issue, concrete failure, minimal correction, confidence and deferral disposition. With no findings say **No findings** and give evidence. End with exactly one verdict, APPROVE or REQUEST CHANGES, and restate both SHAs per AGENTS.md. The owner/builder appends the returned record; after substantive changes refresh Preview and repeat independent review.

## Round 1: the returned record (13 December 2026)

Word for word; only its title is left out, and the lines under each finding are set as a list.

**Range and scope.** Confirmed merge base `6306930b73d4346f061a7f24332d130be1ff814d` and detached code head `96084607646221232276c0e7a26696b9fe98636c`. All 60 changed paths match the sprint record. PR head `4be79eaf29bace0f1d961fe7a6217e90f9fb2ae7` is the immediate child of the code head. Its only changes are the review brief, `docs/PROJECT-STATUS.md` and `docs/ROADMAP.md`. The owner’s decisions on `/privacy`, the form sentence and newsletter setup are respected.

**Inspection.** Traced the public landing, sign-up, join, calendar and replay flows through the event source, validation, handler and audience writes. The pre-W4 `formHelper` is ignored on read, public routes discard stored emails before draft validation, and both old and new sign-up payloads retain the existing tag behavior. Traced manager authorization, draft packing and revision checks, file loading, publish, preview, email 01’s download, and Prepare, Schedule and status for 02–07. Checked the standard templates, generated copies, operations script, SQL 004 constraints, changed tests and operator documentation. The planner and save validator agree on email 07 at 00:00, 09:00 and 09:01. No SQL, dependency, environment file or security-header change was in the range.

**Checks and evidence.**

- Typecheck, lint and Prettier with `--check --end-of-line auto .` passed. All 477 unit tests passed, with zero skipped. Playwright discovery passed with 173 tests in 52 files. The production build passed without provider settings.
- `git diff --check 6306930..9608460`, `node scripts/generate-email-templates.mjs --check` and `node scripts/webinar-campaign.mjs copy-file --check` passed. All seven templates and 98 copy strings matched.
- The installed pnpm launcher could not fetch the pinned pnpm version offline. I ran the underlying package commands using the installed project binaries and Node. The tracked worktree and index were clean afterward.
- The builder reported successful Code Check `49093624988` and Preview regression `49093825109` on PR head `4be79ea`. The candidate report records 336 passing rehearsal checks, including a pre-W4 published webinar and a sign-up from an already-open page. I verified the code equivalence of the two heads locally. GitHub, Preview `/api/health`, deployed browser tests and live providers were not independently accessed.

### 1. A scheduled email with the wrong audience can receive “leave it as it is” advice

- **Severity:** Blocking
- **Location:** `src/lib/webinar-campaign/mailchimp-manager.ts:3199` — Schedule, emails 02–07
- **Issue:** The last-minute exception treats a failed `recipientsCurrent` check like stale wording. It downgrades the failure to a warning and allows scheduling to continue.
- **Failure scenario:** Email 06 is ten minutes from sending and its recipient selection has been changed from registered non-buyers to the whole audience. Schedule detects the mismatch but advises leaving the campaign in place. The already-scheduled offer can reach people outside the approved segment.
- **Suggested fix:** Check recipient selection independently. A wrong or missing segment must always stop the run and identify the affected campaign for immediate correction. Reserve the timing exception for content changes.
- **Confidence:** High. **Deferral:** No.

### 2. W4 rejects existing standard campaign emails that contain a promo code

- **Severity:** Blocking
- **Location:** `docs/content/webinar-emails/05-replay-and-offer.html:133`, `06-your-questions-answered.html:126` and `07-last-day.html:111` in the same directory — upgrade and Schedule
- **Issue:** The added inline styles change the HTML compared by `contentCurrent`. I rendered the base and head templates with the same promo code and passed them through the W4 comparator. It returned `false` for all three.
- **Failure scenario:** A webinar has a valid pre-W4 promo code and standard campaigns already prepared. After deployment, Schedule refuses those drafts and can hold up the other reminders in the same run, even though the owner changed nothing. Already-scheduled copies can also be reported as stale.
- **Suggested fix:** Preserve the pre-W4 rendering for codes the earlier version accepted. Apply the new wrapping only where needed, regenerate the templates and retain a base-to-head comparison test.
- **Confidence:** High. **Deferral:** No.

### 3. Publish can tell the owner to cancel the only send time that still works

- **Severity:** Blocking
- **Location:** `src/lib/webinar-campaign/manager.ts:1771` — Publish advice for a moved campaign
- **Issue:** `changeInTime` accepts either the old or the new time as sufficient. Publish then gives unconditional instructions to unschedule, prepare and schedule again.
- **Failure scenario:** At 15:10 SAST on 19 January, email 02 is scheduled for 17:00 and the owner publishes a new time of 15:00. I confirmed the predicate returns `true`. Following the publish instructions cancels the 17:00 reminder, and Schedule skips the replacement because 15:00 has passed.
- **Suggested fix:** Before recommending unscheduling, check whether the replacement can still be scheduled. If its time has passed, tell the owner to choose and publish a viable time first. Use the same disposition in the status row.
- **Confidence:** High. **Deferral:** No.

### 4. An email can pass with nothing for the recipient to click to unsubscribe

- **Severity:** Blocking
- **Location:** `src/lib/webinar-campaign/email-render.ts:1170` — own-email validation before Save and Prepare
- **Issue:** `anchorLinks` counts the address alone. An anchor with no text, image or other clickable content satisfies the unsubscribe requirement.
- **Failure scenario:** I removed only the word “Unsubscribe” from the fixture’s unsubscribe anchor. `ownEmailProblems` returned no problems and `unreadableLine` returned `null`. The approved HTML has no visible unsubscribe control. The same check accepts an empty main button.
- **Suggested fix:** Count a required link only when it has usable content in a visible part of the email. Reuse the operations script’s existing checks for hidden and empty links.
- **Confidence:** High. **Deferral:** No.

### 5. Outlook recipients can get a different joining button

- **Severity:** Blocking
- **Location:** `src/lib/webinar-campaign/email-render.ts:1398` — own-email main-link check
- **Issue:** The required-link check sees the ordinary HTML button. The Outlook-specific button is checked for an allowed destination, but its destination is never matched to the required one.
- **Failure scenario:** In the email 04 fixture, I changed only the Outlook button from the joining page to `/premium`. Both save checks passed. A classic Outlook recipient pressing the joining button gets the purchase page as the webinar starts.
- **Suggested fix:** Validate the required destination in each rendered alternative, including the Outlook button when it replaces the ordinary anchor.
- **Confidence:** High. **Deferral:** No.

### 6. Arbitrary Mailchimp merge fields are accepted as destinations

- **Severity:** Blocking
- **Location:** `src/lib/webinar-campaign/email-render.ts:889` and `:925` — own-email link and resource validation
- **Issue:** Any whole merge tag passes before the URL allowlist runs. Ordinary audience fields can therefore supply a link or image address at send time.
- **Failure scenario:** An imported template uses an audience website field for a linked logo. The template passes validation. A recipient whose field contains an external website gets a link to that website despite the manager’s destination restriction.
- **Suggested fix:** Allowlist the approved Mailchimp navigation tags. Require resource addresses to resolve to approved hosts and reject recipient-dependent destinations.
- **Confidence:** High. **Deferral:** No.

### 7. CSS resource addresses can bypass the host check

- **Severity:** Blocking
- **Location:** `src/lib/webinar-campaign/email-render.ts:1078` — styles in uploaded email HTML
- **Issue:** The checker searches the written CSS without interpreting CSS escapes. The sprint record independently identifies this gap at `docs/sprint-prompts/W4-webinar-emails-and-form.md:120`.
- **Failure scenario:** An imported stylesheet contains an external image address in escaped CSS. Save accepts it, and a client that renders the style can request the image from the external host.
- **Suggested fix:** Validate parsed CSS resource values against the host allowlist, or reject resource syntax the validator cannot interpret.
- **Confidence:** High. **Deferral:** No.

### 8. A preview link can navigate its own frame

- **Severity:** Should-fix
- **Location:** `src/lib/webinar-campaign/email-render.ts:1422` — private email preview
- **Issue:** The injected base target supplies a default. An anchor with an explicit same-frame target overrides it, and the iframe sandbox permits navigation of the frame itself.
- **Failure scenario:** The owner tests a joining button whose target is `_self`. The browser requests the live joining route from inside the preview and replaces the email display, even if the destination ultimately refuses framing.
- **Suggested fix:** Make links inert in the preview copy, including explicitly targeted links and image-map areas. Keep the saved and downloadable HTML intact.
- **Confidence:** High. **Deferral:** Can be deferred with explicit owner acceptance of live navigation from preview.

### 9. Clearing the replay URL gives no specific warning about scheduled replay mail

- **Severity:** Should-fix
- **Location:** `src/lib/webinar-campaign/manager.ts:1792` — Publish after replay scheduling
- **Issue:** Publish handles adding the replay URL only. The standard email links to the stable replay page, so clearing the underlying recording URL does not register as a content change.
- **Failure scenario:** Email 05 is scheduled. The owner removes an incorrect recording URL and publishes. The response gives the generic Mailchimp check prompt, while the scheduled email still promises a replay and its button now leads to the waiting page. The unit test at `tests/unit/webinar-manager.test.mjs:9656` confirms the absence of a replay-specific warning.
- **Suggested fix:** On a populated-to-empty replay transition after Prepare, explicitly identify 05 and any planned follow-ups and ask the owner to check their scheduled state immediately.
- **Confidence:** High. **Deferral:** Can be deferred if the owner checks Mailchimp whenever a published replay URL is cleared.

### 10. Browser history can discard unsaved email work without asking

- **Severity:** Should-fix
- **Location:** `src/app/report/webinar/unsaved.tsx:58` — leaving the editor with unsaved changes
- **Issue:** The guard covers document unloads and link clicks. Same-document Back or Forward navigation through Next.js history triggers neither handler.
- **Failure scenario:** The owner follows a site-header link, presses Back to return to the manager, edits an email, then presses Forward. The client router can unmount the editor without the promised question, losing the unsaved edit.
- **Suggested fix:** Protect same-document history traversal while the editor is dirty, or preserve the unsaved draft across that traversal. Verify both Back and Forward in a browser.
- **Confidence:** Medium; verified by source inspection. **Deferral:** Can be deferred with an explicit save-before-history workaround.

**REQUEST CHANGES** — merge base `6306930b73d4346f061a7f24332d130be1ff814d`, reviewed head `96084607646221232276c0e7a26696b9fe98636c`.

## Round 1: what was done about it

Findings 1 to 9 are fixed in `346d5a3`, each with a unit test that fails on `9608460`. What each fix does is in the sprint record, "Independent review, first round". Finding 10 is deferred as the record allows, with the save-before-history workaround written in docs/WEBINAR-CAMPAIGN.md, section 22.9.

## Round 2: the fixes only

Range: `9608460..346d5a3`. The owner asked for one short round, so this is a look at the fixes, not a second review of W4. Check that each of findings 1 to 9 is closed, that no fix broke something that worked, and nothing else. Worth a hard look:

- **A correct email refused.** The stricter link check must still take the HTML that common email builders make: hidden preheaders, buttons written twice for Outlook, Mailchimp's conditions, image buttons, a link hidden on phones only.
- **The advice near a send time.** Who is told to unschedule, to leave it, or to choose a later time first: `afterPublish`, `statusWords`, `olderWordsAdvice`, `wrongPeopleLine`.
- **The standard emails.** With a code of 3 to 30 characters and without one they must equal the ones on `6306930`, byte for byte, in the site's renderer and in the operations script.

Return the same kind of record: the confirmed range, checks run, findings that a fix left open or caused, and one verdict with both SHAs.

## Round 2: the returned record (13 December 2026)

Word for word; only its title is left out, and its four section titles are set in bold.

**Range and scope**

Confirmed PR merge base `6306930b73d4346f061a7f24332d130be1ff814d` and detached code head `346d5a3edb5d21644394a1e2f84b3b370e62f16a`. The fix range `96084607646221232276c0e7a26696b9fe98636c..346d5a3edb5d21644394a1e2f84b3b370e62f16a` contains 19 changed paths, including documentation commit `4be79ea`. PR head `98e2f3ca9bb3ee7ce73a6824630bbc51076cb549` is the immediate child of the reviewed head. Its only changes are the review brief, `docs/PROJECT-STATUS.md` and `docs/ROADMAP.md`.

**Round 1 dispositions**

1. **Wrong audience — not fully closed.** With 06 ten minutes from sending and set to the whole audience, Schedule refused and made zero writes. Prepare and Status identified 06 for immediate unscheduling. Status gives conflicting instructions when the planned replacement time has also passed. See A.
2. **Standard emails — closed.** I compared all seven emails directly between `6306930` and `346d5a3`, using the site and operations renderers at both commits. The full HTML, subject and preview matched in all 203 cases: no code and one valid code at every length from 3 through 30.
3. **Moved send time — not fully closed.** At 15:10 SAST, moving 02 from 17:00 to 15:00 now tells the owner to choose a later time first. A replacement six minutes away still produces the instruction to cancel the working send. See B.
4. **Visible required links — not fully closed.** The original empty unsubscribe anchor and empty main button are rejected. A footer hidden from Outlook or hidden by a stylesheet still passes. The change also rejects valid hidden-preheader markup. See C, D and G.
5. **Outlook joining button — not fully closed.** Changing only the fixture’s Outlook button to `/premium` is rejected. A separate text link or a version-specific Outlook branch can still mask the wrong button. See E and F. Image buttons, the fixture’s Mailchimp conditions and an additional link hidden only on phones passed.
6. **Mailchimp merge-field destinations — closed.** The fixture checks rejected audience fields as link and image destinations and accepted the approved Mailchimp navigation tags.
7. **Escaped CSS resource addresses — closed.** The original escaped external-address cases were rejected in stylesheets, inline styles and Outlook conditional markup. Benign CSS escapes passed.
8. **Preview navigation — closed.** In a local Chromium sandboxed frame, the `_self` control navigated to the test fragment. The same click on `framedEmail` output left the preview at `about:srcdoc`. Unit checks also covered image-map areas and explicit target variants.
9. **Cleared replay URL — closed.** The Publish tests identified 05 when it was the only replay email and identified 05, 06 and 07 with an offer. Replacing one populated recording URL with another did not trigger the removal warning.

Finding 10 remains deferred under the save-before-history workaround in section 22.9.

**Checks and evidence**

Typecheck, ESLint, Prettier `--check --end-of-line auto .`, `git diff --check 9608460..346d5a3` and the production build passed. All 480 unit tests passed, zero skipped. The template generator matched all seven templates, and `copy-file --check` matched all 98 strings. ESLint passed through the installed `node_modules/.bin` launcher after direct invocation of its JavaScript entry point failed to resolve a plugin. The tracked worktree and index were clean afterward.

No requested local check was skipped. The builder reported successful Code Check `49105581901` and Preview regression `49105721922` on `98e2f3c`. I verified its code equivalence locally. GitHub and deployed Preview results were not independently accessed. Provider scenarios used in-memory fakes.

**Findings**

**A. Status gives opposite instructions for a wrong-audience send**

- **Severity:** Blocking
- **Location:** `src/lib/webinar-campaign/mailchimp-manager.ts:3625` and `:2783` — Check Mailchimp and Schedule.
- **Issue:** The wrong-audience warning says to unschedule immediately. The timeline warning for the same email says to choose and publish a later time before unscheduling.
- **Failure scenario:** At 12:56, 06 was scheduled for the whole audience at 13:00, with a planned replacement of 12:45. Status returned both instructions. Following the timeline instruction leaves the wrong-audience send active during editing. Following the immediate instruction through Prepare and Schedule left 06 in draft because 12:45 had passed.
- **Suggested fix:** Give wrong recipients precedence in the timeline too. Tell the owner to unschedule immediately, then choose and publish a viable time if needed before preparing and scheduling.
- **Confidence:** High. **Deferral:** No.

**B. A replacement six minutes away can cost the owner the working send**

- **Severity:** Blocking
- **Location:** `src/lib/webinar-campaign/mailchimp-manager.ts:2770` and `src/lib/webinar-campaign/manager.ts:1790` — Publish, Status and rescheduling.
- **Issue:** The advice uses the five-minute Schedule cutoff to judge whether there is time to unschedule, prepare and schedule again. Section 22.9 gives that workflow a 15-minute margin.
- **Failure scenario:** At 12:39, moving 06 from 13:00 to 12:45 produced “unschedule” in both Publish and Status. I followed the steps against the fake and ran Schedule at 12:40. Schedule skipped 06. The original 13:00 send was gone and 06 remained a draft.
- **Suggested fix:** For a moved, correctly addressed campaign, apply the 15-minute change margin to the replacement time before recommending cancellation. Use the same disposition in Publish, Status and the timeline. Preserve 05’s late-replay rule.
- **Confidence:** High. **Deferral:** No.

**C. Outlook can receive no unsubscribe control**

- **Severity:** Blocking
- **Location:** `src/lib/webinar-campaign/email-render.ts:1615` — own-email Save and Prepare.
- **Issue:** The validator computes the Outlook links but checks for unsubscribe only in the ordinary HTML links.
- **Failure scenario:** I placed the fixture’s sole unsubscribe anchor in its non-Outlook conditional markup. Both save checks passed. Classic Outlook omits that block, leaving the recipient without the control.
- **Suggested fix:** Require a clickable unsubscribe link in both the ordinary and Outlook renderings of every Mailchimp reader branch.
- **Confidence:** High. **Deferral:** No.

**D. A stylesheet-hidden unsubscribe link passes validation**

- **Severity:** Blocking
- **Location:** `src/lib/webinar-campaign/email-render.ts:1277` — required-link visibility.
- **Issue:** The visibility check reads inline declarations only. An unconditional stylesheet rule can hide the only unsubscribe anchor.
- **Failure scenario:** I applied a preheader class with `display:none!important` to the fixture’s unsubscribe anchor. The validator returned zero problems. Chromium confirmed that the anchor was invisible.
- **Suggested fix:** Account for unconditional stylesheet rules that hide a required link or its ancestor. Check responsive alternatives separately so a mobile-only hide rule does not invalidate a visible counterpart.
- **Confidence:** High. **Deferral:** No.

**E. A fallback text link can mask a wrong Outlook button**

- **Severity:** Blocking
- **Location:** `src/lib/webinar-campaign/email-render.ts:1619` — email 04 main-button validation.
- **Issue:** The validator compares totals of links reaching the joining page. A separate correct link can satisfy the count for a misdirected VML button.
- **Failure scenario:** I pointed 04’s Outlook “Open the page” button at `/premium` and added a smaller “Join here” fallback text link in the Outlook block. Both save checks passed. The prominent button still opens the purchase page as the webinar starts.
- **Suggested fix:** Compare each Outlook replacement button with its ordinary HTML counterpart. A separate fallback link must not satisfy that button’s destination check.
- **Confidence:** High. **Deferral:** No.

**F. Version-specific Outlook buttons escape the destination check**

- **Severity:** Blocking
- **Location:** `src/lib/webinar-campaign/email-render.ts:1376` — Outlook conditional rendering.
- **Issue:** The simulated Outlook rendering discards every `lt` or `lte` branch. It therefore misses buttons shown to older Outlook recipients and can also reject a correct version-bounded button.
- **Failure scenario:** An email 04 fixture with a `/premium` button for `lt mso 16` and the correct joining button for `gte mso 16` passed both save checks. A recipient matching the first condition gets the purchase button. A correct joining button guarded by `lte mso 16` was separately rejected as missing.
- **Suggested fix:** Check the required destinations in each reachable Outlook version branch.
- **Confidence:** High from validator execution and branch inspection. **Deferral:** No.

**G. A valid hidden preheader can prevent the owner from saving an email**

- **Severity:** Should-fix
- **Location:** `src/lib/webinar-campaign/email-render.ts:1342` — own-email upload and Save.
- **Issue:** The hidden-element tracker waits for an explicit closing tag even where HTML implicitly closes the element.
- **Failure scenario:** A hidden preheader paragraph immediately followed by the email’s layout table passed on `9608460`. On `346d5a3`, Save reported both the joining and unsubscribe links missing. Chromium showed both links. A hidden table cell followed by its sibling cell produced the same regression.
- **Suggested fix:** Honor HTML’s implied paragraph and table-cell endings when tracking hidden ancestors.
- **Confidence:** High. **Deferral:** Can be deferred if the owner accepts adding explicit `</p>` or `</td>` tags to affected imports.

**REQUEST CHANGES** — PR merge base `6306930b73d4346f061a7f24332d130be1ff814d`, fix-range base `96084607646221232276c0e7a26696b9fe98636c`, reviewed head `346d5a3edb5d21644394a1e2f84b3b370e62f16a`.

## Round 2: the owner's decision

On 13 December 2026 the owner was told in plain words what round 2 still found, and that its verdict was "changes requested". The owner found these cases not important enough to hold up the release and asked for the merge. #63 was merged that day as `63f5e01`. So the findings below are accepted, not fixed. None of them is in the public page, the sign-up or the standard emails. Nor do C to G touch the owner's seven emails for January, which pass the checks: every button's Outlook version has the same address as the ordinary one, the unsubscribe link stands outside every condition, and nothing hidden is left open.

| Finding                                                                                  | Until it is fixed                                                                               | Where the owner finds it     |
| ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ---------------------------- |
| A. Two instructions for one wrong-audience email                                         | Unschedule it at once: the wrong people go before everything else                               | Runbook 22.9; copy guide, H  |
| B. A new send time 6 to 15 minutes away                                                  | Choose a new time at least 30 minutes ahead                                                     | Runbook 22.6; copy guide, G  |
| C to F. Parts of an own email that only Outlook shows, and links that a stylesheet hides | Give every button there and the unsubscribe link the same addresses as in the rest of the email | Runbook 22.12; copy guide, F |
| G. A hidden line without its closing tag                                                 | Add `</p>` or `</td>` where the manager misses a link that is there                             | Runbook 22.12; copy guide, H |

A sprint that takes them up starts from the suggested fixes above. Its tests must keep what round 2 confirmed: the standard emails byte for byte, image buttons, Mailchimp's conditions, and a second link that only phones show.
