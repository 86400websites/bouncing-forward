# Sprint implementation prompt — W1 — Bouncing Forward webinar journey

Execute this prompt in the Bouncing Forward repo when the owner starts W1. W1 is a proposed campaign sprint ID. Add its scoped roadmap row during execution if still free. The owner starts W2 separately.

## Context

You are the senior implementation engineer for Bouncing Forward. CLAUDE.md governs this task. Planning reference is 86400websites/bouncing-forward main de9d7d031bcb4437844755a043f11a57c89e769d. At execution run git remote -v, git status --short --branch, git fetch origin main, git rev-parse origin/main and git log -1 --oneline origin/main. Inspect changed contracts first if the SHA moved. Start from the current verified origin/main on the named isolated branch/worktree. Preserve local edits, attached files and existing branches. Never use the old September docs checkout as the build base. Record baseline results before feature edits. The 11 September NO-GO report is historical; later T2/T3 records superseded individual findings. Establish today's status with current evidence.

The October event has ended. Old ads and email still use /webinar. Its two-session page goes noindex when over and its API returns 410 before any provider work. It used a Zoom registration step followed by a personal join email. Keep those contracts and the existing Monthly Letter, 7 Step Journal, Full Assessment/All In and Premium Book Package journeys working.

## Read first

Read CLAUDE.md and AGENTS.md for the two roles, docs/PROJECT-STATUS.md, docs/ROADMAP.md (Universal sprint exit gate), docs/WORKFLOW.md, docs/DESIGN.md, docs/TECH-ARCHITECTURE.md, docs/FEATURE-LIST.md, docs/QA-CHECKLIST.md, docs/SECURITY-CHECKLIST.md, docs/ENVIRONMENT-PARITY.md, docs/ENV-VARS-SAFETY.md, docs/ROLLBACK.md and docs/sprint-prompts/T2-gate-run-and-critical-fixes.md and T3-launch-prep.md. Inspect package.json, playwright.config.ts, .github/workflows/code-check.yml, .github/workflows/preview-tests.yml, tests/e2e/README.md, tests/e2e/harness/{target.ts,preflight.setup.ts,fixtures.ts}. Consult the supplied bouncing-forward-webinar-handoff.html if available. Its Unretire names and historical approvals are reference material only.
Read docs/mailchimp-automations.md, especially Webinars, docs/stripe-setup.md, the existing /webinar page/form, its endpoint and unit test, and the approved event materials identified at Gate 0.

## Sprint / Branch

W1 — Webinar journey. Branch claude/w1-webinar-journey from verified current main. One builder, one branch, one campaign.

## Goal

An invited visitor can save a seat or request a toolkit, receive exactly the intended communication, join the correct session, and access the replay and any approved offer. The operator can set it up repeatably, rehearse it and leave it dormant in Production until launch.

## Not this sprint

W2 owns tracking, report storage, report login and reset. Exclude changes to the legacy event, homepage promotions, existing broad-send rules, checkout, customer entitlements and sitewide analytics. No production sends or scheduling during implementation.

## Files

Inspect src/app/webinar/page.tsx, src/components/webinar/registration-form.tsx, src/lib/webinar.ts, src/app/api/webinar/route.ts, src/app/api/newsletter/route.ts, src/lib/mailchimp.ts, src/lib/request-origin.ts, src/app/api/stripe/webhook/route.ts, src/lib/stripe/{identify,checkout}.ts, src/app/{all-in,enterprise,privacy}/page.tsx and tests/e2e/features/{forms,payments,integrations,accounts,protection}/.

Allowed to change:

- New src/app/conversation/ (landing, join, calendar.ics, replay, form components), src/app/api/conversation/route.ts and new src/lib/webinar-campaign/ (config, timing, validation, origin, calendar, throttling and audience adapter). Reserve the arrival/report paths for W2. Keep src/lib/webinar.ts untouched.
- scripts/webinar-campaign.mjs for setup/checks; tests/unit/webinar-campaign.test.mjs, tests/e2e/features/webinar-campaign/ for approved W1 coverage. package.json only for a test:unit script to run the existing and new unit tests in Code Check; use the existing Node runner and verify discovery on Node 20. No lockfile/dependency changes.
- docs/mailchimp-automations.md (append new-event procedures), docs/WEBINAR-CAMPAIGN.md (operator runbook including nine-email worksheet), docs/content/page-copy/webinar-campaign.md (BF-approved strings and asset references), docs/ENVIRONMENT-PARITY.md, docs/TECH-ARCHITECTURE.md and placeholder-only .env.example for the incremental settings and proofs. src/app/privacy/page.tsx only for an approved, necessary disclosure.
- docs/FEATURE-LIST.md (owner-approved additions only), docs/PROJECT-STATUS.md, docs/ROADMAP.md, docs/sprint-prompts/W1-webinar-journey.md, docs/code-reviews/W1-webinar-journey-review.md and docs/test-reports/ for the dated sprint evidence.
  If another file is needed, identify it, the precise reason and affected callers before editing. If /conversation collides on current main, return a proposed unused slug for approval before writing routes.

## Gate 0

Start with a read-only inventory and safe baseline. Present one decision sheet before edits that depend on event facts:

- Confirm event ID/new session tag(s), one or multiple sessions, local zone, dates/durations, meeting mode, seat vs toolkit opt-in wording and which people may receive replay, invitation and sales email. Confirm approved BF host/title, toolkit delivery rights, nine bodies/subjects/preheaders, sender, CTA destinations, eligible product, promotion and expiration. Do not substitute a paid/gated resource or treat the historical webinar's consent as permission for sales.
- Verify BF's audience, actual active trigger/segment settings and any legacy journey that already delivers the same step. Use safe metadata/owner confirmation. Distinguish the standing webinar exclusion, the new event's trigger tags, and any consent flag. Outline an enforced, distributed rate-limit option for these new routes; prefer BF's existing approved provider if available. BF historically deferred sitewide Upstash/Turnstile. For an unused provider, obtain approval of the new limited scope, service and configuration. Fail closed while a required control is unavailable. Do not refactor other public forms to introduce it.
- Project settings shown include MAILCHIMP_API_KEY and MAILCHIMP_AUDIENCE_ID; reuse BF's names. Keep any event configuration newly namespaced. Do not change existing Vercel scopes or ask for values. Keep the new production campaign disabled. Propose feature-list additions for approval before writing acceptance specs. Missing content or an unavailable account can be tracked while independent fixture work proceeds.

## Task / Steps

1. Record fresh paths and real outcomes for legacy webinar (ended page + 410), all three existing Mailchimp journeys, newsletter restoration, assessment access, the Premium checkout/webhook including retry behavior, and gated downloads. Compare server contracts as well as screen states. Lock the new route map, tag matrix and business timezone. Use the shipped BF shell and exact approved words.
2. Build one server-side config and an injectable clock. Use separately named settings e.g. BF_WEBINAR_STARTS_AT, BF_WEBINAR_ZOOM_URL, BF_WEBINAR_REPLAY_URL, BF_WEBINAR_OFFER_ENDS_AT, BF_WEBINAR_OFFER_CODE, with campaign/session ID and duration in typed campaign config. Map per session if required. Validate offset-aware dates, allowed HTTPS provider hosts/ports, no userinfo, valid duration/code, and offer end after start. Missing start disables the new page family and API (404 before work). Fail closed on invalid required config and have a documented pre-deploy config check. A deployment with no new values must still build and serve existing BF pages.
3. Before start show separate seat and toolkit forms. At the exact start reject new registrations server-side (409 for a valid closed submission); reflect the same state on the page without waiting for a rebuild. Preserve entered data on failure; label fields and feedback, prevent double submits, give each form distinct confirmation. Present the BF join action, ICS with stable UID/correct UTC duration/escaped text/ASCII filename and Google Calendar link on seat acceptance. Use only the stable BF /conversation/join link in mail and calendars. Its uncached temporary redirect uses validated server config alone. In Zoom-registration mode identify the second step and who emails the personal link; never present a shared personal URL. Late arrivals can still join. Show replay pending/available and offer hidden/open/expired with exact deadline behavior. Verify the actual product/promo configuration separately. Use an approved toolkit destination with its access rules.
4. New endpoint selects the permitted event/session tag from form intent; clients cannot request privileged tags or arbitrary audience actions. Apply the generic webinar exclusion to appropriate event-only participants so the new cohort cannot leak into broad mail. Explicit event consent is separate from newsletter/assessment/Premium. Bind seat, toolkit, replay and offer eligibility to the approved consent model. Reject foreign-browser requests, non-JSON, malformed or oversized input, bad email/session and filled autofill-safe honeypot. Apply fail-closed per-route rate limits and bounded provider timeouts. Distinguish 403/415, 429, 400, 409, unconfigured 503 and retryable upstream failure. A provider/tag failure cannot show successful delivery. Preserve first/last name and optional COUNTRY when requested; retry just the optional field on the known merge-field failure. Controlled confirmation for suppressed mail: provide a usable seat next step, or let the toolkit requester correct the address. Respect provider suppression; restoration on a new explicit opt-in must follow the approved BF event policy. Do not change legacy resubscribe behavior.
5. Build the nine-message worksheet and operations tool. Three dynamic segments: registered for this event; toolkit AND not registered; registered AND no eligible buyer tag. Apply consent and deliverability to each. For the Book Package, reuse existing premium buyer tagging; leave Stripe webhook, qualifying purchase logic, entitlement-first order and retryable Premium email delivery untouched. The course in All In is not evidence for a paid SKU. If another product is chosen, identify the correct BF purchase signal and obtain scope before changing payment code. Reconcile pre-existing buyers and address mismatches before sales sends without importing strangers or firing Premium fulfilment to backfill a sales list.
   01 seat + calendar/join instructions — immediate on first new event/session registration tag.
   02 toolkit delivery + eligible invitation — immediate on first new toolkit tag.
   03 invitation — toolkit only, start date minus three calendar days at 10:00.
   04 reminder — registered, start minus 24 hours.
   05 joining instructions — registered, start minus one hour.
   06 live now — registered, at session start.
   07 replay + approved offer — eligible registered, start date plus one day at 09:00; hold if replay is unavailable.
   08 offer questions — eligible registered non-buyers, start date plus four days at 09:00.
   09 last day — eligible registered non-buyers, offer-end date at 09:00 before expiry.
   Use event-local calendar arithmetic for dates, elapsed hours for offsets. Confirm provider timezone and actual send order/deadline. For multiple sessions, select the right join/ICS/reminders and prevent duplicate shared follow-ups. Use one immediate seat confirmation per intended session and fresh triggers per event. Never reactivate an October tag.
6. Provide separate setup, drafts, read-only check, strict launch-check, synthetic self-test and scoped cleanup modes. Create only missing scoped tags/segments and seven empty unscheduled drafts. Serialize and inspect before writes; duplicate names, wrong definitions or ownership uncertainty are errors. Rerunning setup preserves bodies, existing journeys and subscribers. Checks validate recipients, URLs, schedule plan and seven draft bodies including placeholders; owner verifies provider-only flow bodies, activation and actual schedules. Disallow send/test-send/schedule calls. Fully exercise with a fake provider. Real provisioning is a separate owner action. Cleanup archives only explicitly recorded run-owned, positively identified test addresses; never bulk-remove by shared tag. Keep automation credentials outside PR code.
7. Rehearse on protected Preview with isolated services. Recheck dates, receiving both immediate emails at distinct fresh owner-authorized addresses, reply/sender, merge fallbacks, link ownership, toolkit access and buyer exclusions. Include phone/keyboard flows. Runbook: enable immediate journeys before publishing; check actual email bodies and CTA targets; confirm promo and actual schedule; hold email 7 until replay works; sample buyers before emails 8 and 9. If rollout stops, pause new journeys and unschedule their campaigns at the provider as well as disabling new-site configuration. The owner controls activation, announcements and sends. Record next-event rollover, privacy review and known gaps.
8. Exit with diff and verification below. Pin Preview/CI to head and obtain independent review. Update only factual sprint status. W2 can start when W1's reviewed implementation is integrated into current main; the event can remain dormant.

## Per-step protocol

1. Inspect the named inputs and current implementation before editing.
2. Make the smallest safe change within the allowed files.
3. Run the exact applicable checks below.
4. Review the diff for regressions, scope and secret exposure without printing values.
5. Commit or push only when this sprint's Git action policy explicitly says YES.
6. Report the completed step, results and open decisions, then stop for the owner's next instruction.
   Owner controls: proceed, pause, status, fix a named item, or skip to a numbered step. A skip needs an approved deferral to a named backlog item. Keep unmet acceptance criteria open.

## Locked inputs

Source behavior: docs/mailchimp-automations.md, the shipped BF page and tests, and the owner-approved BF event assets recorded at Gate 0. Use docs/DESIGN.md and existing BF components. The handoff supplies behavior, not permission to copy Unretire content, meeting links, audiences, products or codes.

## Sprint-specific rules

The optional add-on must not change how BF decides a Stripe event is its own, how access is granted, or when Stripe retries. Copy/marketing consent and suppression must be correct even when the same address belongs to several audiences or segments. Screen success is insufficient proof of provider delivery.

## Safety

Never open, print, copy or edit live env files or the adjacent Environment Variables.txt. Use names only. Treat the Vercel screenshot as a configuration inventory: it shows MAILCHIMP_API_KEY and MAILCHIMP_AUDIENCE_ID scoped to Production and Preview; it does not prove audience isolation, secret validity, project identity or an active journey. Never expose provider/DB/signing keys with NEXT_PUBLIC_. Keep values and sensitive requests out of logs, test output, screenshots and artifacts. No dependency/lockfile changes, production writes, live sends, migration application or release actions under this prompt. Keep existing auth, hosting, CSP, routes and entitlements intact. Explain any required exception before editing an unlisted file.

## Verification

Run at baseline and candidate with existing dependencies in a credential-free or approved isolated build environment:
pnpm typecheck
pnpm lint
pnpm format:check
node --test tests/unit/critical-fixes.test.mjs tests/unit/webinar-registration.test.mjs
pnpm build
git diff --check
pnpm test:e2e:list
Verify Code Check's audit (pnpm audit --prod --audit-level=critical) and CI at the exact head. If a command cannot run safely, name the missing prerequisite and use SHA-matched CI evidence. Never install or modify dependencies to manufacture a pass.

For a verified protected Preview, run pnpm test:e2e:smoke, pnpm test:e2e:proofs and the final pnpm test:e2e using BF's documented harness/preflight and approved owner-controlled test identities. Preview Tests workflow inputs are preview_url, expected_sha and suite (smoke/proofs/full). Run the tests from the candidate revision as well as against its deployment. First independently resolve the exact BF project + deployment origin + head in trusted Vercel metadata before sending a bypass, password or fixture credential. A Vercel hostname pattern, a manually supplied URL or a post-request health check alone is insufficient. Use origin-scoped browser cookies/domain-specific requests; inspect redirects with maxRedirects: 0. Never forward credentials to Zoom, Stripe or another host. For a shared provider without authorized isolation, run fake-provider coverage and leave the real interaction pending. Preserve the six production morning checks. Never mark a partial/filtered run FULL or sitewide GO. Apply BF's existing manual evidence and feature-list reapproval rules.
Candidate: node --test tests/unit/webinar-campaign.test.mjs and pnpm run test:unit. Confirm existing and new unit tests actually executed. Verify selection of new specs by pnpm test:e2e:list. At minimum test dormant/open/closed and both exact boundaries, missing/invalid config, calendar and join per session, pending/ready/expired replay, each API refusal, repeated and concurrent submission, provider retry after partial success, consent/suppression and honest non-emailable response. Test old /webinar + 410, the 7 Step Journal, Full Assessment/All In, existing buyer delivery/retry/access, dual tags, buyer suppression and no duplicate email. Read-only production smoke only after owner release. No green claim for unavailable real inbox evidence.

## Git action policy

- Commit: NO (default).
- Push: NO (default).
  An omitted setting means NO. No push to main or another branch, merge, force push, user-work reset or skipped hooks. Owner controls PR publication and merge.

## Report

Return outcome, changed paths, exact commands/results with skips, baseline/head, manual and Preview evidence, issues and owner actions, branch and actual commit/push state, suggested commit message and tracker status. Keep implementation, isolated verification, real operator rehearsal and production activation as distinct statuses. Before merge, fill the paired review brief with the actual PR, immutable merge-base/head, diff, checks and deployment. Independent APPROVE on that head and refreshed review after substantive edits are required. After owner merge, record the authorized read-only production smoke.

## Independent review round (Codex, 2 December 2026)

Codex reviewed PR #56 (reviewed head 5d40480) and requested changes: two Blocking findings and one Should-fix. Each was confirmed against the code and fixed. Every new test below fails on the previous code and passes now. No visitor-facing words changed.

1. **Blocking: a refused sign-up's clean-up could strip the exclusion after a parallel restore** (`src/lib/webinar-campaign/audience.ts`, `restore`). One sign-up read the contact as not subscribed and decided to take `webinar` back. Before that removal landed, a parallel sign-up restored the contact and wrote both tags. The removal then landed last, leaving the contact subscribed and open to broad mail.
   - Change: only a refusal of the contact itself (blocked for compliance, or deleted on request) still takes `webinar` back. Every other refusal keeps it on the contact. That covers a temporary restriction, an answer that is not "subscribed" and a fake address. The contact is not subscribed, so the tag changes nothing for it. Codex preferred removing the take-back altogether. That would break the approved WB-010 line ("a compliance-blocked one keeps no exclusion tag from the attempt"), so the take-back was narrowed instead. Mailchimp refuses every sign-up for such a contact, so no parallel restore can succeed in between.
   - Proof: the new test "Codex W1 #1: a take-back can never land after a parallel restore's final tag write…" holds the refused sign-up's removal until the parallel restore's last tag write has landed (Codex's order). Under the previous code the contact ended with only the seat tag. A case where both sign-ups are refused for compliance ends with no `webinar`. "WB-010 a restore refused for compliance or deletion takes back…" was updated to match.
   - Residual: the compliance and deletion take-back could only race a restore if Mailchimp lifted that state between two requests about a second apart.
2. **Blocking: an archived contact could be subscribed before its exclusion was secured** (`restore`, step (a)). A rejected `webinar` write on an archived contact was tolerated and the subscribe went ahead. If the next exclusion write and the compensating unsubscribe both failed, the contact stayed subscribed without `webinar`.
   - Change: nothing is restored until Mailchimp has accepted `webinar`. A rejected or failed write answers "upstream", which asks the visitor to try again with the existing words, and leaves the contact archived, unsubscribed or transactional. This is Codex's "keep the contact suppressed and return a retryable outcome". Mailchimp's documented payloads have no single write that both restores a member and tags it (`tags` exists only on the create call).
   - Proof: the new test "WB-010 (Codex W1 #2) a contact whose exclusion write is refused is not restored…" covers a write answered 400, 404 or 503. It covers it alone, and with every later write failing too (the exclusion again and the compensating unsubscribe). In each case there is no restoring PUT, the status is unchanged and no "unprotected" error appears. A retry once the tag is accepted restores the contact.
   - Residual (unchanged): Mailchimp could drop an accepted `webinar` on the unarchive, which is undocumented, and then fail both the re-mark and the compensating unsubscribe. The contact would then stay subscribed without `webinar`, and the operator gets one error line. "WB-010 an archived contact gets the exclusion again…" now covers this.
   - Owner follow-up: nobody has checked whether Mailchimp accepts a tag on an archived contact. If it refuses one, an archived contact gets "try again" and stays archived until someone restores it in Mailchimp. WB-010 says the sign-up restores it. One controlled live tag write to an archived `+bf-e2e-` test contact settles it.
3. **Should-fix: the strict draft check passed an email with no usable destination** (`scripts/webinar-campaign.mjs`, `scanDraftContent`). It checked the links it found but never required the link the email exists for. A "Join now" button pointing only at the privacy page passed.
   - Change: `EMAIL_DESTINATIONS` records each approved template's destinations. 01 and 02 need the joining link and the calendar file, 03 and 04 the joining link, and 05 to 07 the replay page. A draft with words must carry a clickable link to each, exactly as expected for its session. A fragment, another session, a written-out address or a merge tag does not count. A missing link is a problem in `launch-check` and a warning in `check`. `docs/WEBINAR-CAMPAIGN.md` says so.
   - Proof: the new test "ops (Codex W1 #3): the strict draft check needs each email's own destination…" checks three things. The table matches every template, every rendered email passes, and Codex's example fails. There are also three new breakages in "ops: launch-check passes a finished campaign and fails on any problem"; the "Join now" one passed the previous code. The self-test gains one check. The rehearsal bodies now carry the calendar link.

**CI note (3 December 2026).** After W2's branch was pushed, W1's Code Check failed only at "No secrets in history". The CI checkout fetches every branch, and W2's commits carry two non-secret strings that only W2's `.gitleaks.toml` allowlists (a localStorage flag's name and a deliberately too-short fake secret in a W2 unit test). W1 now carries the same file, unchanged: every default rule applies, and the allowlist names exactly those two strings, each explained in the file. The scan of W1's own commits was clean before and after.
