# Codex review brief — W1-webinar-journey

**Dispatch state: round 3, ready for independent review (3 December 2026).** The factual fields below were recorded by the builder from the PR; this brief carries no verdict. Round 2's returned record (REQUEST CHANGES at `5d40480`) and the builder's response are at the end.

## Review target

Repository 86400websites/bouncing-forward. Branch claude/w1-webinar-journey. Sprint record docs/sprint-prompts/W1-webinar-journey.md. Recorded at dispatch (3 December 2026):

- **PR:** #56 — https://github.com/86400websites/bouncing-forward/pull/56
- **Merge-base (origin/main):** `de9d7d031bcb4437844755a043f11a57c89e769d` (origin/main has not moved since round 2)
- **Reviewed head:** `d0d267b2938b501fa0a8d365d38f7a048ddeb8ef` (the code head; the only later commit on the branch updates this brief — check with `git diff --stat d0d267b..HEAD`)
- **Range:** `git diff --name-status de9d7d031bcb4437844755a043f11a57c89e769d..d0d267b2938b501fa0a8d365d38f7a048ddeb8ef` — 56 paths (49 added, 7 modified): round 2's 55 paths plus `.gitleaks.toml`.
- **Since round 2** (`git diff --stat 5d40480..d0d267b`): `ab7597d` (round 2's brief), `38a7f0a` (the fixes: `src/lib/webinar-campaign/audience.ts`, `scripts/webinar-campaign.mjs`, `tests/unit/webinar-campaign.test.mjs`, `docs/WEBINAR-CAMPAIGN.md`), `f509923` (the sprint record's review round) and `d0d267b` (`.gitleaks.toml`, byte-identical to W2's, plus a CI note in the sprint record).
- **Code Check** (GitHub Actions run 46951687820, head d0d267b, Node v20.20.2): typecheck, lint, format ("All matched files use Prettier code style!"), unit tests `# tests 126 # pass 126 # fail 0 # skipped 0`, build, audit and gitleaks ("no leaks found") — pass. The run before it (46947852687, head f509923) failed only at "No secrets in history": the CI checkout fetches every branch, and W2's commits carry two non-secret strings that only W2's `.gitleaks.toml` allowlisted. `d0d267b` adds that file unchanged (every default rule kept; exactly those two strings allowlisted, each explained in the file).
- **Preview deployment** for the head: https://bouncing-forward-3kzbsvy6e-86400-s-projects.vercel.app (deployment 8235682615, state success). The campaign is switched off there unless the owner sets its Preview settings.
- **Local checks** at the head (Windows, Node 24): typecheck, lint, `prettier --check --end-of-line auto .`, `git diff --check`, `pnpm run test:unit` 126/126 (critical-fixes 7, webinar-campaign 114, webinar-registration 5), `node scripts/webinar-campaign.mjs self-test` PASS (56 checks), `copy-file --check` (100 strings), `pnpm build`, `pnpm test:e2e:list` (159 tests in 49 files; 22 webinar-campaign entries for WB-001…WB-016), gitleaks over every branch's history (no leaks).
- **Owner decisions** that change the planning brief (unchanged since round 2): no toolkit (one seat form, seven emails); the test webinar is Fri 4 Dec 2026 08:00 SAST; "approve all" of the words, emails and WB-001…WB-016 (1 Dec); G2 (webinar-only people never get broad sends) and G3 (privacy fixes + recording notice) decided 2 Dec — all recorded in docs/PROJECT-STATUS.md. Not yet done: Preview e2e with owner fixtures, the real-provider rehearsal (WB-015/WB-016 MANUAL), and the archived-contact check below.
- **Open owner check (from finding 2's fix):** nobody has verified whether Mailchimp accepts a tag on an archived contact. If it refuses one, an archived contact who signs up is asked to try again and stays archived until someone restores it in Mailchimp (the owner's guide says how); WB-010 says the sign-up restores it. One controlled live tag write to an archived `+bf-e2e-` test contact settles it. Reviewers do not run it.

Compare all paths against the sprint allowlist; document explicit owner exceptions. Verify deployment, CI and review refer to that head. Return a mismatch before reviewing if they disagree.

## Read for context

You are a findings-only reviewer. Follow AGENTS.md, the sprint record, docs/PROJECT-STATUS.md, docs/ROADMAP.md, docs/WORKFLOW.md, docs/SECURITY-CHECKLIST.md and docs/ENVIRONMENT-PARITY.md. Inspect all runtime, test, build, data and configuration changes in the pinned range and relevant unchanged neighboring paths. Keep work read-only; do not install, edit, apply SQL, send mail or write to customer systems.

## Sprint intent

Verify the new dormant-by-default BF event can register, deliver, join, replay and exclude buyers while existing BF journeys retain their contracts. Reporting is W2. No payment-flow replacement. Record any new service configuration and operator-only tasks.

## Checks and evidence

Run pnpm typecheck, pnpm lint, pnpm format:check, git diff --check, node --test tests/unit/critical-fixes.test.mjs tests/unit/webinar-registration.test.mjs, node --test tests/unit/webinar-campaign.test.mjs, pnpm run test:unit, pnpm build and pnpm test:e2e:list in a prepared safe environment. Use the builder's head-matched protected Preview smoke, proofs and full gate records and authorized manual evidence for any writes. Reviewers do not run live provider tests or reset data. For any command that cannot safely run, state why. Check Code Check and Preview against the immutable head and compare baseline failures. No credit for a skipped unit step or a full run with no selected feature tests.

## Hunt list

- **Round 2's findings at the new head:** the take-back after a parallel restore (`audience.ts`, `restore`), no restore before Mailchimp accepts the exclusion, and each email's required destinations (`EMAIL_DESTINATIONS` in `scripts/webinar-campaign.mjs`). Confirm each fix and that none opens a new path to broad mail.
- Trace legacy /webinar (ended/noindex) and /api/webinar (410), October sessions, existing newsletter journal, Full Assessment/All In and Premium delivery. Confirm eligible BF purchases still grant access and existing retryable webhook failures still ask Stripe to retry.
- Follow the seat sign-up (the toolkit was dropped by the owner on 1 Dec 2026) through actual tag assignment, consent, confirmation and delivery. Check restored/archived/suppressed contacts, repeated submissions, session-specific Zoom registration and stable join/calendar links. Verify no duplicate journey, accidental broad-send enrollment or late sales send to an excluded buyer.
- Review distributed abuse controls, dormant/closed boundaries, provider failure responses, replay and offer deadline, idempotent setup, content/recipient verification and scoped cleanup. Confirm no site or CI path can send/schedule a live campaign as a side effect.
  Inspect input validation, secret/log/client exposure, error hygiene, access and deploy boundaries, copy/design and scope. Identify only regressions introduced or worsened by the range. Never open live-value env files or echo a discovered value.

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
