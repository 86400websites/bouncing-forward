# Sprint record — W4 — own webinar emails and the simple form

The owner asked for W4 in chat on 12 December 2026, to run the live webinar of Wednesday 20 January 2027 with it. This record holds the request, the decisions, the scope, the design and the status. The operator guide is `docs/WEBINAR-CAMPAIGN.md` (§15 and §22).

## What the owner asked for (12 December 2026)

1. Each email's HTML template added directly in the Webinar Manager, "as each email copy changes with new webinar", with one line at each email: not to add different links, and which links it should have.
2. The landing page's other details ("what you'll learn", "what we'll cover" and so on) optional instead of mandatory.
3. A simple form: the long texts at the bottom gone, and one sentence instead, "You’ll also receive our occasional newsletter. Unsubscribe anytime."; everything else removed, "such as country, and the subheader and the bottom line".
4. The promo code `BF-Webinar` accepted. It was refused: "3 to 30 letters or digits".
5. All of it reviewed and tested, and then a full instruction for copying the whole system to the owner's other websites. That instruction is a pull request of its own, after this one.

The owner attached the seven emails of the January webinar. They are not in the repository: the owner adds them in the manager.

## Decisions

The owner's, in chat on 13 December 2026:

- **`/privacy` stays as it is.** A changed paragraph was proposed and declined.
- **Nothing about the newsletter changes but the sentence under the form.** The build had added a tag of its own, `webinar-newsletter`, to every sign-up, for a new Mailchimp segment. Both are gone: the owner sets the newsletter up later. Until then the rule of 1 December 2026 holds (G2), and people who register get the webinar's emails only. The code that answers a sign-up is the one that is live today.
- **Commit, push and the independent review: yes.** Check the essentials, then merge.

Made while building:

- **G3, the notices.** The two notices under the form (what the details are used for, and the recording) are gone. The standard email 01 still carries the recording notice. The manager advises the owner when an own email 01 does not mention it.
- **The optional last name** went with the country. The sign-up address still accepts both fields, so a page opened before the release keeps working.
- **Needed page words:** the headline, the host's name, the form's heading and its button. Every other word may stay empty, and the page then leaves the line or the section out.
- **Own emails belong to one webinar.** A new webinar starts with the standard seven, because last time's dates and offer must never go out again by themselves. An email left empty is the standard one, filled in with the webinar's facts.
- **The links stay the same** for every webinar: they point at this site, which forwards people to Zoom, the replay and the offer. An own email is therefore refused when it links anywhere else, lacks its main link or the unsubscribe link, uses pictures from another host, has an address with a hidden character in it, still holds a placeholder, leaves a Mailchimp tag or condition open, hides its main or unsubscribe link behind a condition, is only part of an email, repeats another email's HTML, or is over 100 KB (Gmail cuts longer ones).
- **Email 07's planned time** is now the last 09:00 before the offer ends. Before, an offer ending in the early hours (the January offer ends on 26 January at 01:59 SAST) planned it after the offer's end, and the manager refused the correct entry.

## Sprint / Branch

W4 — own webinar emails and the simple form. Branch `claude/w4-webinar-emails-and-form` from `main` at `6306930b73d4346f061a7f24332d130be1ff814d`, in its own worktree.

## Goal

The owner can prepare a webinar with the owner's own words, promo code and seven emails from `/report/webinar` alone, and visitors see a form with two boxes and one sentence. A webinar published before W4 keeps working, and a webinar without own emails is sent exactly the standard ones.

## Not this sprint

Building email 01's Mailchimp flow (Mailchimp's API cannot). Different links in the emails. Sending from the page. Payments, checkout, the webhook and entitlements. The database: no SQL changed or added. Dependencies, settings and security headers. The duplicate-draft risk when two Prepares run at once (W3's deferred Should-fix: one Prepare at a time, in one tab). The copy of the system for other websites (the next pull request).

## Files

New:

- `src/lib/webinar-campaign/own-emails.ts` (what an own email is: fields, limits, messages) and `own-email-help.ts` (reading a chosen file, and the advice beside a box);
- `src/app/report/webinar/own-email-boxes.tsx` (the seven rows), `draft-state.ts` (what is typed, saved and refused, as plain functions) and `unsaved.tsx` (the question before leaving with unsaved changes);
- `tests/unit/own-email-fixture.mjs`;
- `docs/test-reports/2026-12-12-w4-feature-lines-proposed.md`, `docs/test-reports/2026-12-13-w4-candidate.md`, this record and `docs/code-reviews/W4-webinar-emails-and-form-review.md`.

Changed:

- public page and sign-up: `src/app/conversation/{form-parts,landing-body,seat-form}.tsx`, `src/app/conversation/replay/page.tsx`, and in `src/lib/webinar-campaign/`: `campaign.ts` and `validation.ts` (comments only), `config.ts`, `copy.ts`, `event.ts`, `view.ts`;
- the manager: `src/app/report/webinar/{action-form.tsx,actions.ts,editor.tsx,mailchimp-panel.tsx,new-webinar-form.tsx,page.tsx,preview/page.tsx}`, and in `src/lib/webinar-campaign/`: `manager.ts`, `manager-copy.ts`, `manager-model.ts`, `manager-store.ts`;
- the emails: `src/lib/webinar-campaign/{email-render,email-templates,mailchimp-manager,timing}.ts`, `scripts/webinar-campaign.mjs`, `docs/content/webinar-emails/{02-see-you-tomorrow,05-replay-and-offer,06-your-questions-answered,07-last-day}.html` and `README.md` there;
- tests: the unit suites `webinar-campaign`, `webinar-manager`, `webinar-manager-mail` and `webinar-report`; the browser specs `webinar-campaign/{shared.ts,campaign-states,join-calendar-replay,seat-signup}`, and `webinar-report/sign-up`;
- documents: `docs/WEBINAR-CAMPAIGN.md`, `docs/mailchimp-automations.md`, `docs/FEATURE-LIST.md`, `docs/ENVIRONMENT-PARITY.md`, `docs/PROJECT-STATUS.md`, `docs/ROADMAP.md`, `docs/ROLLBACK.md` (one line that points to the runbook), `docs/content/page-copy/{webinar-campaign,webinar-manager}.md`, `.claude/skills/webinar/SKILL.md`.

## Design

- **Storage.** A draft may carry `emails`: only the ones the owner changed. Seven whole emails do not fit 004's 64 KB for a draft, so they are stored as one Brotli-compressed, Base64 text value (`manager-store.ts`) and unpacked on a read, within fixed limits. The public pages read the live webinar without unpacking them, so nothing about an email can take the page or the joining link down.
- **Two kinds of checks.** Shape and size are checked on every write and every read (`validateDraft`). What an email says is checked when it is saved and again when the emails are made (`ownEmailProblems`), so a rule added later can never make a stored webinar unreadable.
- **One path to Mailchimp.** An own email takes the standard one's place in `renderEmails`. Title, segment, sender, times, the read-back and the check for changed words stay the same as for any other email. Mailchimp's own editing marks (`mc:edit` and four others) are taken out before sending; everything else goes out as written.
- **Nothing unsaved goes out.** Publish, Prepare and Schedule wait while something typed is not saved, and leaving the page asks first. A save names the revision its boxes came from, so an old tab can never overwrite newer work. After a publish, the answer names what that publish changed (email 01 and its trigger tag from the first publish on, the other emails once Mailchimp is prepared) and sends the owner to "Check Mailchimp", which compares the emails themselves.
- **The preview** shows an own email in a sandboxed frame: no script runs, and no link opens.
- **The operations tool** (classic mode) knows only the standard emails. It learned the optional subheadline.

## Safety

As W1 to W3: no live env file opened; names only. No new setting, no public env prefix, no dependency, no SQL. No real Mailchimp, Supabase, Stripe, Vercel or Zoom account was written to. The live site was read through public pages, and the PROD database only counted (rows per table). Every rehearsal ran on this computer against stand-ins, with the outside network refused.

## Verification

`pnpm typecheck`, `pnpm lint`, `prettier --check --end-of-line auto .` (Windows working tree), `pnpm run test:unit`, `pnpm build`, `node scripts/generate-email-templates.mjs --check`, `node scripts/webinar-campaign.mjs copy-file --check`, and the browser rehearsals. Results: `docs/test-reports/2026-12-13-w4-candidate.md`.

## Git action policy

- Commit and Push: YES, by the owner in the session on 13 December 2026, to `claude/w4-webinar-emails-and-form` only, with a pull request into `main`.
- Never to `main`, never merge, never force-push.

## Status (13 December 2026)

Built and checked locally. Open: the independent review and the pull request's Preview. The wording marked PROPOSED doesn't hold up the merge: the manager's words in `docs/content/page-copy/webinar-manager.md`, WB-003, WB-004 and WB-033…WB-037.

## Builder's review round (12 December 2026, before the independent review)

Six read-only reviews of the first build: the public page, the storage, the own-email rules with Mailchimp, the manager's screen, the whole job as the owner would do it with the seven real emails, and the tests with the copy files. They found no blocking problem in the site's access, storage or sign-up. Everything below was fixed, each with a unit test or a step in the browser rehearsal:

- **Silent losses in the manager.** An email chosen but not saved was left out of Publish and Prepare while the page looked finished; an old tab could erase saved emails after a refused Prepare; creating a new webinar dropped what was typed; an empty or wrong file wiped the box. Now nothing unsaved is published, leaving asks first, and a refused file changes nothing.
- **Scheduled emails that were out of date** looked current. The table now says "Scheduled with older words", and publishing names what changed.
- **Emails that would never go out.** 05, 06 and 07 need a second press of Schedule once the replay link is in. The page says so at the link, after publishing and in the table.
- **The offer's end.** The owner's emails give it in GMT and the manager asks for SAST: the GMT time now shows under the box, and the correct entry is accepted (email 07's rule, above).
- **Broken Mailchimp tags** (a greeting without its `*|END:IF|*`) could have hidden the rest of an email. They are refused.
- **The promo code and the recording** are missing from the owner's own emails: the manager advises both, and never stops a save for it.
- **An offer taken away** after 06 and 07 were scheduled left no box to unschedule them. All six campaign emails can now always be unscheduled.
- **Phones and screen readers:** no sideways scrolling, and every box says which email it belongs to.

One finding is the owner's to settle, not the code's: the attached emails 05 to 07 speak of an offer that closes on 25 January, while the everyday price stays the same and none of them shows the code.

## Second round (12 and 13 December 2026: the fixes of the first)

Four reviewers looked at the fixes only, and four others tried to refute what they found. 39 findings, none of them blocking, all fixed with a test each where a test can hold it:

- **Emails that look right and are not.** A special space beside a link, a second address on one link, a condition of Mailchimp's that hides the button from some readers, and a tag cut off inside a comment all passed the checks. They are refused now.
- **What a publish says.** It names a changed email 01 and a changed trigger tag from the first publish on, and sends the owner to "Check Mailchimp" for the rest. The table empties after every change, so it never shows a state from before.
- **Slow or lost answers.** A file that opens slowly, a save whose answer never arrived, a date without its time: none of them drops or overwrites work without a word any more.
- **The manual** now says what moving the start time, taking the offer away and going back to the earlier version really do.

## Third round (13 December 2026: the fixes of the second)

Three reviewers and three to refute them. 26 findings, again none blocking, all confirmed and dealt with:

- **Times.** An email scheduled for another time than planned is named, with how to move it. One email that is too late to change no longer holds up the others. An email moved to a later time can still be changed in its last 15 minutes.
- **"Check Mailchimp"** says that it covers emails 02 to 07 and cannot see email 01. When the emails can't be made, it says why, and no longer that there is no offer.
- **Reading an email's HTML.** The two patterns that looked for tags are replaced by one reader that follows the HTML standard, and every address in a part meant for Outlook counts as a link. More than two million random emails were read both by it and by a real Chromium: no accepted one led or loaded anywhere else, or lacked a working main or unsubscribe link.
- **Speed.** No text a person can paste keeps the check busy for more than a moment.

Two small things are left as they are: an address spelled entirely in CSS escapes passes the check (only the signed-in owner can save an email, and nobody writes one by accident), and the answer to a publish still names email 05 as changed after it has gone out.

## Last rehearsal (13 December 2026)

One thing from W3 turned up: the tick beside an email stayed on after "Unschedule the chosen emails", so the next press would have taken that email back as well. The ticks now go off once Mailchimp has confirmed. The deliberate breaks then showed three places that no unit test held (email 05 while it is going out, the boxes before the page's script has loaded, and a tag cut off in a comment before an Outlook part); each has a test now, and the code was right in all three.
