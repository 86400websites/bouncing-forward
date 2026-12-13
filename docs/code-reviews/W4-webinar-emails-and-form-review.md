# Codex review brief — W4 — own webinar emails and the simple form

**Review state: dispatched on 13 December 2026.** The returned record is appended at the end.

## Review target

Repository 86400websites/bouncing-forward. Branch claude/w4-webinar-emails-and-form into main. Sprint record docs/sprint-prompts/W4-webinar-emails-and-form.md.

- **PR:** [#63](https://github.com/86400websites/bouncing-forward/pull/63), one commit of code and one of documents.
- **Review base:** `6306930b73d4346f061a7f24332d130be1ff814d` (main).
- **Reviewed head:** `96084607646221232276c0e7a26696b9fe98636c`. This is the code head. A later commit may update only this brief, docs/PROJECT-STATUS.md and docs/ROADMAP.md; check with `git diff --stat 9608460..HEAD`.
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
