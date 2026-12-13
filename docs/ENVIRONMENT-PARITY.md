# ENVIRONMENT-PARITY.md — Safe Preview Testing That Reflects Production

Installed for Bouncing Forward on 7 September 2026. Fill only what the project uses.
This document owns environment assignments, differences and proof records. `TECH-ARCHITECTURE.md`
owns the chosen stack and variable names; `PROJECT-STATUS.md` owns progress and decisions.
The existing workflow, secret-handling rules and production access restrictions still apply.

## 0. In plain English — for the owner

**Keep test activity away from customers, while making the test site behave like the live site.**
The code should match; databases, payment modes and delivery destinations should be safely separated.
A dashboard setting is **configured**. A dated check showing the expected result is **verified**.
A green Preview reduces risk; the launch-day checks still matter.

For a simple site, check its pages, forms and destinations. Add database, login and payment checks only
when those features exist. Do not create extra services just to fill this template.

**Existing working sites:** keep their architecture and environments. Inventory and verify them first;
fix demonstrated gaps through normal focused PRs. This file does not require rebuilding a site.

## 1. The two rules

1. **Isolation:** Local/Preview tests must not access customer data, write to production databases,
   charge real money, or send messages to customers.
2. **Fidelity:** use the candidate code and the same relevant schema, access rules, feature settings
   and provider contracts. Record intentional differences and how each will be checked.

A configured split is not permission to run an unrestricted test suite. First verify the target,
then run bounded proof checks, then the full suite (§12).

### 1.1 Evidence vocabulary

| State                 | Meaning                                                                                 |
| --------------------- | --------------------------------------------------------------------------------------- |
| Not Started / Pending | Required work or proof has not happened; name the owning sprint                         |
| Configured            | Settings inspected; behavior not yet demonstrated                                       |
| PASS / Verified       | Dated evidence demonstrates this specific claim                                         |
| FAIL                  | Observed mismatch; record the smallest fix                                              |
| Blocked               | A named prerequisite prevents the check                                                 |
| PARTIAL               | Some evidence is missing; not PASS                                                      |
| Stale                 | Relevant code or configuration changed after the proof                                  |
| N/A                   | Feature/control does not apply, with a reason; never disguises a missing required check |

Accepted risks live in `PROJECT-STATUS.md`, with an owner and compensating control. They cannot
waive the system's production database, payment, secret-handling or merge-blocking boundaries.

### 1.2 Never a secret value

Follow `ENV-VARS-SAFETY.md`. Record variable names, value classes (such as “TEST database URL”),
public hosts/project refs and redacted evidence. Never record keys, passwords, private connection
strings, session tokens or URLs containing bypass/reset tokens. Agents do not open live env files.
Owners enter values directly in approved local/host/CI secret stores.

## 2. Scope and companion rules

| Concern                                         | Existing authority                                                                    |
| ----------------------------------------------- | ------------------------------------------------------------------------------------- |
| Secrets, environment changes and redeployment   | `ENV-VARS-SAFETY.md`                                                                  |
| Selected stack, variable names and integrations | `TECH-ARCHITECTURE.md` §§2, 6–7                                                       |
| Vercel/Supabase setup, when selected            | `SUPABASE-VERCEL-SETUP.md`                                                            |
| Agent access to databases                       | `SUPABASE-MCP-SAFETY.md`                                                              |
| Migration delivery and recovery                 | `WORKFLOW.md`; `templates/SUPABASE-CHANGE-TEMPLATE.md`                                |
| Security and allowed/denied states              | `SECURITY-CHECKLIST.md`; `QA-CHECKLIST.md`                                            |
| Full-suite and daily testing                    | `testing-setup/TESTING-GUIDE.md`; `testing-setup/templates/MORNING-CHECK-TEMPLATE.md` |

**Project scope:** Supabase database/auth and purchase entitlements; Stripe checkout/webhooks;
Mailchimp newsletter forms and purchase-triggered tags/journeys; public and gated content.
Inventory source: application code and existing project records, inspected 7 September 2026.
No provider dashboard, credential provenance, deployed Preview or database schema was verified in
this preparation. All applicable external proofs remain Pending for the testing setup operator.
Mark unused rows/sections N/A with reasons; retain section and proof IDs so references remain useful.
Do not fill future release/merge evidence at setup: leave it Pending with the owning stage.

## 3. Infrastructure facts — actual and intended

Record facts from approved configuration evidence; do not assume a service is already configured.

| Fact                                               | Current state / evidence date                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Project and approved architecture                  | Bouncing Forward; `TECH-ARCHITECTURE.md`; Next.js 15 / React 19 / TypeScript / pnpm 10.34.5 from `package.json`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Actual production origin                           | `https://www.bouncing-forward.com` (canonical; sitemap/robots emit it). 9 September 2026 read-only GETs: `www` HTTP 200, served by Vercel (`x-vercel-id`), headers present — HSTS, X-Frame-Options DENY, X-Content-Type-Options nosniff, Referrer-Policy, Permissions-Policy; no CSP (documented decision). `bouncing-forward.com` → 308 → `www`. `bouncing-forward.vercel.app` still answers 200 directly (duplicate host; harness treats all three as Production). Public bundle compiled against PROD Supabase `ilnoazendkckzhbuzias` (P1 public half, Production)                                                                                                               |
| Intended domain and canonical host                 | `bouncing-forward.com` per architecture. 8 September 2026 read-only GET: answers a registrar parking page, not Vercel — domain not yet connected; launch-day item                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Hosting project and production branch              | Vercel / project identity Pending (owner supplies `VERCEL_PROJECT_ID` to the harness secret store); `main` per existing workflow                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Preview hosts and protection                       | PR #36 Preview verified 9 Sep 2026: unique deployment `bouncing-forward-2d25v8xkf-86400-s-projects.vercel.app` (branch alias `bouncing-forward-git-codex-testing-readiness-86400-s-projects.vercel.app`, team slug `86400-s-projects`), commit `654444d`, environment `preview`, production address `www.bouncing-forward.com`. Protection = Vercel Authentication (unauthenticated clients are redirected to `vercel.com/sso-api`); the harness admits itself with `VERCEL_AUTOMATION_BYPASS_SECRET` sent once via Vercel's cookie hand-off, only to the verified origin, never across redirects. The Vercel API cross-check (`VERCEL_TOKEN` + `VERCEL_PROJECT_ID`) stays optional |
| Database/auth TEST and PROD                        | TEST `hmcojplrqoqhyigvtgyp`; PROD `ilnoazendkckzhbuzias` per `SUPABASE-MCP-SAFETY.md`; current wiring/schema proofs Pending                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Payment testing environment and live account       | Stripe; live selling recorded in project status; test mode, prices and credential provenance Pending                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Sandbox/live webhook destinations and API versions | Handler `/api/stripe/webhook` on a Stripe account **shared with Unretire**. Live endpoint changed by the owner to `https://www.bouncing-forward.com/api/stripe/webhook` (9 Sep 2026); read-only GET: `www` route answers 405 (handler reached), the apex answers 308 — a redirect Stripe does not follow, which explains failed deliveries. Saved settings, subscribed events and delivery evidence Pending (owner, MN-007). Sandbox endpoint for the Preview Pending (created after the Preview exists)                                                                                                                                                                            |
| Email, forms, storage and other write destinations | Mailchimp (`/api/newsletter`, purchase webhook), Formspree (contact form, browser → public endpoint, compiled into the live page) and legacy access codes are **shared between Preview and Production by owner decision (9 Sep 2026)** — recorded as non-isolated (§9): controlled test identities/inboxes, one labelled message per run, cleanup recorded, no automated high-volume tests. Auth email delivery: Supabase TEST project (own SMTP/limits) — inspect separately (P3/P9)                                                                                                                                                                                               |
| Shared provider account used by other sites?       | Pending; preserve other sites' resources                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Stable callback URL, if needed                     | Pending; use candidate Preview or verified alias at the same candidate SHA (§7.11)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

Never delete or reconfigure another site's products, webhooks, audiences or resources on a shared account.

**W1 webinar campaign (added 1 December 2026, updated the same evening for the owner's decisions; design
facts, nothing verified yet):**

- **Rate-limit store:** Upstash Redis REST for `POST /api/conversation` (decision A5), and since W2 the report's
  password attempts and counted visits: one database serves Production and any branch-scoped Preview rehearsal.
  Intentional sharing: every key carries the deployment's environment (`bf:wbn:<production|preview|local>:…`,
  `throttling.ts`), so the counts never mix. **Free plan** (owner decision, 2 December 2026: no new costs): one
  database, 500,000 commands a month, far above a webinar's few thousand; Upstash archives a free database after
  at least 30 days of inactivity, so the runbook (§6) checks it before every webinar and recreates it if archived
  ([FAQ](https://upstash.com/docs/redis/help/faq), [pricing](https://upstash.com/docs/redis/overall/pricing),
  checked 1–2 December 2026). Without it, sign-ups answer 503 and the report (and so the manager) cannot sign in:
  both fail closed. PENDING: not created yet (owner).
- **Mailchimp:** the new sign-up address writes to the same shared live audience (§9). Any deployment that
  switches the campaign on writes real contacts and tags and can start the live journey 01, the only journey
  (the toolkit and its journey were dropped on 1 December 2026).
- **Meeting and replay hosts:** the Zoom address is a server-only setting read only by the `/conversation/join`
  redirect, which leads to `/conversation/replay` instead from two hours after the session's planned end;
  pages, emails and calendar files carry the BF join link. Replay hosts allowed in code: YouTube, Vimeo, Zoom.
- **Production state:** dormant until launch (`BF_WEBINAR_STARTS_AT` unset). Read-only GETs on 1 December 2026,
  before any W1 code: `/conversation` and `/api/conversation` answered 404 (slug unused). The dormant check on
  the merged W1 code is PENDING. The first event planned on it is the owner's test webinar on Friday
  4 December 2026 (08:00 SAST), run on Production only.

**W2 webinar report (added 2 December 2026; design facts plus the TEST database proof):**

- **Report store:** the existing Supabase projects, reached only by the server.
  `src/lib/webinar-campaign/report-store.ts` calls four PostgREST RPC functions of `003_webinar_report`
  (`POST <NEXT_PUBLIC_SUPABASE_URL>/rest/v1/rpc/<function>`) with plain `fetch` and `SUPABASE_SECRET_KEY`
  (role `service_role`), `redirect: "error"`, `cache: "no-store"` and a deadline (writes 1.5 s, reads and reset
  5 s). Local and Preview use the TEST project and Production the PROD project, exactly as these two settings are
  already assigned (§4). The store origin must be exactly `https://<20-character ref>.supabase.co`; only off
  Vercel (`VERCEL_ENV` empty) may it also be `http://localhost:<port>` or `http://127.0.0.1:<port>`, for a local
  fake store in runtime checks.
- **Schema:** `003_webinar_report` was applied to TEST by the owner (SQL Editor) on 1 December 2026 and proven
  there: 37 PASS, 0 FAIL (`docs/test-reports/2026-12-01-w2-test-sql-proof.md`). PROD is PENDING: the owner applies
  the same file before switching collection or the report on there. Until then TEST is intentionally ahead of PROD
  by this reviewed migration (§7.10); nothing calls 003 while `BF_REPORT_COLLECT` and the report settings are
  unset. Change record: `docs/database-changes/W2-webinar-report.md`.
- **What is written:** one visit row (campaign id, source key, time) per counted arrival, and one person row per
  person per campaign (a 64-hex HMAC person code, the first source, times). No email, name, URL, referrer, IP
  address, user agent, device id or payment detail. The person code's key derives from `BF_REPORT_SECRET`, so
  Preview and Production use different values.
- **Arrival endpoint:** `POST /api/conversation/arrival` (same-origin JSON `{ "source": <key> }`, at most
  256 bytes) adds at most one visit row per call, always for the server's own campaign (`CAMPAIGN.id`); it answers
  404 while the W1 campaign is dormant or collection is off.
- **Rate-limit store:** the W1 Upstash database also holds W2's four windows, with the same environment label in
  every key. Arrivals: per IP 60 per 10 minutes, then, only for a visit that window allowed, 3,000 per 10 minutes
  for the campaign. Report password attempts (sign-in and reset together): per IP 10 per 15 minutes, then 60 per
  15 minutes for the campaign. Both fail closed.
- **Production state:** W2 ships dark. Without `BF_REPORT_COLLECT=on` nothing is written; without a valid
  `BF_REPORT_PASSWORD` and `BF_REPORT_SECRET`, `/report` says it is switched off before any read. Neither state
  changes W1's answers.

**W3 Webinar Manager (added 2 December 2026; design facts plus the TEST database proof):**

- **The switch:** `BF_WEBINAR_MANAGER` set to `on` (trimmed, any case) is manager mode; anything else, or unset,
  is classic mode, which is W1 and W2 exactly as before (nothing reads 004).
- **Webinar store:** the same Supabase projects and settings as W2's report store.
  `src/lib/webinar-campaign/manager-store.ts` calls the eight functions of `004_webinar_manager` through PostgREST
  with plain `fetch` and `SUPABASE_SECRET_KEY` (role `service_role`), `redirect: "error"`, `cache: "no-store"` and
  a deadline (the live read 2 s, everything else 5 s). Local and Preview use TEST, Production PROD.
- **What manager mode changes:** every webinar page and route takes the live webinar from the store (the current
  webinar's published copy). Every `BF_WEBINAR_*` value in the environment is then ignored, so the two sources
  never mix. Per server instance a store answer stays fresh for 30 seconds; if the store fails, the last good
  answer serves for up to 10 minutes; with none usable the webinar pages answer "not available" (routes 503).
  With no current published webinar they are dormant (404). Manager mode needs the report's settings and the
  store settings; without them the campaign is invalid, never classic.
- **The manager page:** `/report/webinar` and its `/report/webinar/preview`, behind W2's report password session
  (the same sign-in and the same rate-limit windows). Everything it changes goes through server actions that
  check that session first.
- **Mailchimp from the page:** prepare, schedule and unschedule write to Mailchimp only where `VERCEL_ENV` is
  `production` or `BF_MANAGER_MAILCHIMP` is `on`; elsewhere the page says Mailchimp isn't used there and requests
  nothing, so a Preview never changes the shared live audience (§9) by accident. Nothing on the page sends an
  email: scheduling hands each campaign to Mailchimp at the time shown.
- **Schema:** `004_webinar_manager` was applied to TEST through the `supabase-dev` MCP on 2 December 2026 and
  proven there: 56 PASS, 0 FAIL (`docs/test-reports/2026-12-02-w3-test-sql-proof.md`). PROD is PENDING: the owner
  applies the same file before switching manager mode on there. Change record:
  `docs/database-changes/W3-webinar-manager.md`.
- **Production state:** W3 ships dark: with `BF_WEBINAR_MANAGER` unset the site is W1 and W2 exactly.

**W4 webinar emails and simple form (added 13 December 2026):**

- **No new setting, no database change, no new package.** W4 uses W3's settings and 004's functions as they are.
  The owner applied 003 and 004 to PROD on 3 December 2026 and they were verified there read-only
  (`docs/PROJECT-STATUS.md`), so the "PROD is PENDING" notes about them in this file are history.
- **What is stored:** the owner's own emails for a webinar (HTML and subject lines) are one compressed text value
  beside the draft's other words, inside 004's limit of 64 KB for a draft. The public pages never unpack it.
- **Mailchimp:** nothing new. A sign-up writes the same tags as before, and emails 02 to 07 keep their segments.
- **Two versions at once:** W4 reads everything the version before it stored. The version before it can't read a
  webinar published with W4, so it must never be put back while such a webinar is live (the runbook, §15). The same
  holds for a Preview of an older branch that shares TEST with a W4 Preview: it shows "not available".
- **Production state, seen on 12 December 2026** (public pages and row counts only): manager mode is on, and the
  webinar of 20 January 2027 is published and takes registrations on the version before W4.

## 4. Environment matrix — names and classes only

Inventory environment reads in application code, build/framework configuration, hosting overrides and
CI/test configuration. Match application names to `TECH-ARCHITECTURE.md` §6. These rows are examples,
not required variables; use the project's actual names.

| Name / purpose                                     | Visibility           | Local                                                  | Preview                                                | Production                  |
| -------------------------------------------------- | -------------------- | ------------------------------------------------------ | ------------------------------------------------------ | --------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`                         | Public               | TEST URL                                               | TEST URL                                               | PROD URL                    |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`             | Public/publishable   | TEST key                                               | TEST key                                               | PROD key                    |
| `SUPABASE_SECRET_KEY`                              | Server-only          | TEST secret                                            | TEST secret                                            | PROD secret                 |
| `STRIPE_SECRET_KEY`                                | Server-only          | Test mode                                              | Test mode                                              | Live mode                   |
| `STRIPE_WEBHOOK_SECRET`                            | Server-only          | Local listener secret                                  | Sandbox endpoint secret                                | Live endpoint secret        |
| `STRIPE_PRICE_PREMIUM`                             | Server configuration | Test price ID                                          | Test price ID                                          | Live price ID               |
| `MAILCHIMP_API_KEY`                                | Server-only          | Shared live credential (owner decision 9 Sep 2026, §9) | Shared live credential (owner decision 9 Sep 2026, §9) | Live credential             |
| `MAILCHIMP_AUDIENCE_ID`, `MAILCHIMP_SERVER_PREFIX` | Server configuration | Shared live audience/server (owner decision, §9)       | Shared live audience/server (owner decision, §9)       | Live audience/server        |
| `NEXT_PUBLIC_SITE_URL`                             | Public               | Local origin                                           | Validated Preview origin or proven fallback            | Canonical production origin |
| `PREMIUM_ACCESS_CODES`                             | Server-only          | Shared live codes (owner decision, §9)                 | Shared live codes (owner decision, §9)                 | Live legacy codes           |

These are intended assignments from code, not verified dashboard values. Current scopes, branch
overrides, key provenance and behavior are Pending. No separate form provider was observed in the
newsletter handler: its destination is Mailchimp. Inventory other routes before declaring it complete.
`PLAYWRIGHT_BASE_URL` is the planned harness target; runner configuration and secret names remain to
be established during Phase 0. Keep harness credentials separate from application variables.

Database URL and keys must belong to the same project. Test/live payment keys, prices and signing
secrets must belong to their matching mode and endpoint. Match price currency, amount and recurring
vs one-time shape; IDs differ by design.

**Site URL:** never require it to be unset universally. Inspect its callers. Leaving it unset in Preview
is safe only when all relevant paths have a verified Preview-aware fallback. Validate request-derived
origins against trusted hosts; never trust arbitrary `Host`/`X-Forwarded-Host` headers. Auth and checkout
must return to the correct environment. Record the intended Preview metadata/noindex policy separately.

**Harness inventory:** list CI fixture/bypass secret names separately with their actual storage locations.
Use only the storage required by the provider; no server secret becomes public. A names-only listing
proves scopes, not that a value belongs to TEST — the owner checks provenance and §12 checks behavior.

Harness variables (installed 8 September 2026; full table in `tests/e2e/README.md`):

| Name                                                              | Class                   | Storage                                    | Guard in the harness                                                                          |
| ----------------------------------------------------------------- | ----------------------- | ------------------------------------------ | --------------------------------------------------------------------------------------------- |
| `PLAYWRIGHT_TARGET`, `PLAYWRIGHT_BASE_URL`                        | Run configuration       | Shell / workflow input                     | Required; `local` \| `preview` \| `production-morning`; origin only                           |
| `PLAYWRIGHT_EXPECTED_SHA`                                         | Run configuration       | Shell / workflow input                     | Required for `preview`; must equal the deployment's commit                                    |
| `VERCEL_TOKEN`, `VERCEL_PROJECT_ID` (+ optional `VERCEL_TEAM_ID`) | Harness secret / config | `.env.e2e.local` / GitHub Actions secrets  | Optional extra cross-check through Vercel's API; set both or neither; forbidden on Production |
| `VERCEL_AUTOMATION_BYPASS_SECRET`                                 | Harness secret          | Vercel Preview env + GitHub Actions secret | Sent only to the verified Preview origin; forbidden on Production                             |
| `E2E_FREE_USER_EMAIL` / `E2E_FREE_USER_PASSWORD`                  | TEST fixture            | GitHub Actions secrets / shell             | Auth setup fails closed without them; forbidden on Production                                 |
| `E2E_PREMIUM_USER_EMAIL` / `E2E_PREMIUM_USER_PASSWORD`            | TEST fixture            | GitHub Actions secrets / shell             | As above                                                                                      |
| `E2E_SUPABASE_URL` / `E2E_SUPABASE_SECRET_KEY`                    | TEST privileged read    | GitHub Actions secrets / shell             | Refused unless the host is `hmcojplrqoqhyigvtgyp.supabase.co`; refused on Production          |
| `MORNING_TEST_EMAIL` / `MORNING_TEST_PASSWORD`, `PRODUCTION_URL`  | Morning check           | GitHub Actions secrets / variable          | Only variables allowed in `production-morning`; workflow disabled                             |

Added 9 September 2026: `E2E_STRIPE_SECRET_KEY` (refused unless a test-mode prefix), `E2E_STRIPE_WEBHOOK_SECRET`
(the Preview's sandbox endpoint secret, for synthetic signed events) and `E2E_LEGACY_ACCESS_CODE` (a shared code,
never printed) — all forbidden on Production. An approved local runner may keep harness variables in a gitignored
`.env.e2e.local` read by `playwright.config.ts`; the application's env files are never read.

Application variables are never read by the harness. The legacy-code lines use `E2E_LEGACY_ACCESS_CODE` (one of the
shared codes, owner decision) unless the owner adds a dedicated test code to the Preview list; it is never printed.

**Per dependency status (8 September 2026):** Supabase Pending (P1/P2/P3/P8/P8b/P9/P11/P12; P1a spec
ready, needs a verified Preview); Stripe Pending (P4/P5/P6/P11/P12); Mailchimp/auth delivery Pending
(P7/P9/P11/P12; contact form is C9 — see §5); Vercel candidate/protection Pending (preflight ready;
no candidate Preview yet; Production half of P10 observed read-only). Testing setup operator owns the
next checks. P13 remains an owner launch check. Reuse existing valid evidence when available; do not
infer PASS from this inventory or from the earlier status note.

**W1 webinar campaign settings (added 1 December 2026; intended assignments from the design, not verified
dashboard values):**

| Name / purpose                                       | Visibility             | Local           | Preview (a rehearsal only, one branch only)                                       | Production (the real webinar)                                                                                                              |
| ---------------------------------------------------- | ---------------------- | --------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `BF_WEBINAR_STARTS_AT` (on/off switch)               | Server configuration   | Unset (dormant) | Branch-scoped: the real start (only `event.ts`'s time and date are accepted)      | Unset until launch; deleted at wrap-up                                                                                                     |
| `BF_WEBINAR_ZOOM_URL`                                | Server-only, Sensitive | Unset           | Branch-scoped: the owner's test meeting                                           | The real meeting, at launch, before the start; deleted at wrap-up                                                                          |
| `BF_WEBINAR_REPLAY_URL`                              | Server-only            | Unset           | Branch-scoped, optional                                                           | After the event; deleted at wrap-up                                                                                                        |
| `BF_WEBINAR_OFFER_ENDS_AT`, `BF_WEBINAR_OFFER_CODE`  | Server-only            | Unset           | Branch-scoped, optional                                                           | At launch, before the start, once the offer words are approved (the test webinar's are); the code only if there is one; deleted at wrap-up |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Server-only, Sensitive | Unset           | Branch-scoped: the same database as Production (counts kept apart by environment) | The one database (free plan; checked before every webinar)                                                                                 |

- All PENDING (owner; P12 in the W1 proof record, §12). The real webinar runs on Production only. A
  Preview-wide value would switch the campaign on in every Preview, and every Preview writes to the shared live
  audience, so Preview values exist only for a rehearsal and are scoped to the one branch (for W1,
  `claude/w1-webinar-journey`).
- A further session reads the same start and meeting names with its id in capitals appended (for example
  `BF_WEBINAR_STARTS_AT_PM` and `BF_WEBINAR_ZOOM_URL_PM`).
- Every start setting must show its session's local time from `event.ts` in Africa/Johannesburg, and the first
  session must fall on the date in the event ID; otherwise the campaign is invalid (fails closed: "not
  available" pages, 503 sign-ups). The classic mistake is India's offset (`+05:30`) for an SAST time.
- While any offer word in `event.ts` is a pending-approval placeholder, the offer stays hidden even with
  `BF_WEBINAR_OFFER_ENDS_AT` set, and the operations tool reports that deadline as a problem (`config-check`,
  `plan`, `drafts`, `check` and `launch-check`; `emails` writes nothing).
- The existing `MAILCHIMP_*` rows above are reused unchanged. `NEXT_PUBLIC_SITE_URL` (through `SITE_URL`) feeds
  the calendar links; its Preview value is PENDING (decision sheet C).
- The operations tool `scripts/webinar-campaign.mjs` reads `MAILCHIMP_*` and `BF_WEBINAR_*` only from the
  operator's own terminal session (typed, or loaded with Node's `--env-file` from a gitignored local file that
  only the owner opens; never CI or Vercel; the tool itself never reads a settings file) and prints names, never
  values. It reads `E2E_FREE_USER_EMAIL` and `E2E_PREMIUM_USER_EMAIL`, when present, only to refuse those
  fixture accounts as test addresses, and never prints them.
- Runbook: `docs/WEBINAR-CAMPAIGN.md` §7 (settings) and §8 (the pre-deploy check).

**W2 webinar report settings (added 2 December 2026; intended assignments from the design, not verified
dashboard values):**

| Name / purpose                                                                      | Visibility                    | Local              | Preview (a rehearsal only, one branch only)      | Production                                                             |
| ----------------------------------------------------------------------------------- | ----------------------------- | ------------------ | ------------------------------------------------ | ---------------------------------------------------------------------- |
| `BF_REPORT_PASSWORD` (the report's sign-in; 12–256 characters)                      | Server-only secret, Sensitive | Unset (report off) | Branch-scoped, its own value                     | Its own value, once 003 is on PROD                                     |
| `BF_REPORT_SECRET` (HMAC root for person codes and sessions; 40–1024 visible ASCII) | Server-only secret, Sensitive | Unset              | Branch-scoped, its own value, never Production's | Its own value (e.g. 32 random bytes as base64url), once 003 is on PROD |
| `BF_REPORT_COLLECT` (collection switch: `on`, any case)                             | Server configuration          | Unset (off)        | Branch-scoped `on`, for the rehearsal only       | `on`, added last, then redeploy                                        |
| `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SECRET_KEY` (the report store; rows above)    | Public / server-only          | TEST               | TEST (003 applied, 1 Dec 2026)                   | PROD (003 PENDING)                                                     |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` (W2's windows; W1 rows)        | Server-only, Sensitive        | Unset              | Branch-scoped: the same database as Production   | The one database                                                       |

- The report opens only when the password, the secret and the store settings are all valid; collection is on
  only when `BF_REPORT_COLLECT` is `on` and the secret and the store settings are valid. A missing or weak value
  fails closed before any read or write and never affects the rest of the site or W1's sign-up answer; logs name
  the setting and its rule, never a value.
- Rotation: a new secret or password ends every report session (after the redeploy); a new secret also changes
  every new person code, so de-duplication restarts.
- All PENDING (owner; P12 in the W2 proof record, §12). Production order: 003 on PROD → `BF_REPORT_SECRET` and
  `BF_REPORT_PASSWORD` → `BF_REPORT_COLLECT=on` → redeploy (`docs/WEBINAR-CAMPAIGN.md` §21.3–§21.4).

**W3 Webinar Manager settings (added 2 December 2026; intended assignments from the design, not verified
dashboard values):**

| Name / purpose                                                                      | Visibility                    | Local           | Preview (a rehearsal only, one branch only)                                             | Production                                                                   |
| ----------------------------------------------------------------------------------- | ----------------------------- | --------------- | --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `BF_WEBINAR_MANAGER` (manager mode: `on`, any case)                                 | Server configuration          | Unset (classic) | Branch-scoped `on`, for a rehearsal against TEST                                        | `on`, once 004 is on PROD and the report settings are set; then redeploy     |
| `BF_MANAGER_MAILCHIMP` (the page's Mailchimp writes off Production: `on`, any case) | Server configuration          | Unset           | Unset, so the live audience is never touched; `on` only for an owner-approved rehearsal | Not needed: Production may always use Mailchimp from the page                |
| `BF_REPORT_PASSWORD`, `BF_REPORT_SECRET` (the page's sign-in; W2 rows)              | Server-only secret, Sensitive | Unset           | Branch-scoped, as W2                                                                    | Required for manager mode                                                    |
| `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SECRET_KEY` (the webinar store; rows above)   | Public / server-only          | TEST            | TEST (004 applied, 2 Dec 2026)                                                          | PROD (004 PENDING)                                                           |
| `BF_WEBINAR_*` (W1's classic settings)                                              | as W1                         | as W1           | Ignored in manager mode                                                                 | Ignored in manager mode; kept only as the classic backup, deleted at wrap-up |

- In manager mode the live webinar's start, Zoom link, replay link, offer end and promo code come from its
  published copy in the store, never from `BF_WEBINAR_*`; the `MAILCHIMP_*`, `UPSTASH_*` and report settings
  still come from the environment.
- All PENDING (owner; P12 in the W3 proof record, §12). Production order: 003 and 004 on PROD → the report
  settings → `BF_WEBINAR_MANAGER=on` → redeploy → publish the webinar on `/report/webinar`. Back to classic: unset
  `BF_WEBINAR_MANAGER` and redeploy; the classic settings must then describe the webinar you want live.

## 5. Findings — only when observed

Typical failures: Preview points to live data; a required integration is absent; production canonical
URLs point to localhost; an endpoint is hardcoded to a live destination; callback code is stale.
These are inspection prompts, not claims that the current project has these bugs.

Record a verified issue using `AGENTS.md` severities: **Blocking** or **Should-fix**, with location,
failure scenario, minimal fix and evidence. Track configured and behavior-verified completion separately.
Inventory latent writes too: adding a missing secret may enable a previously inactive live write.

Observed by code inspection on 8 September 2026 (behaviour not yet exercised on a Preview; each has a
feature-list line or cross-check entry in `docs/FEATURE-LIST.md`):

- **Should-fix · `src/app/auth/confirm/route.ts:16`** — the `next` return path is accepted when it merely
  starts with `/`, so `//evil.example` (and backslash variants) resolves off-site after a successful
  confirmation. Minimal fix: require a single leading `/` followed by a non-slash, non-backslash character.
- **Should-fix · `src/app/auth/actions.ts:17`, `src/app/api/checkout/route.ts:28`** — auth-email and
  checkout return origins are derived from `x-forwarded-host` / `host` / `Origin` without an allow-list
  (§4 “Site URL” rule). Preview-aware fallback exists; validate against the known Preview/Production hosts.
- **Should-fix (launch-blocking per `SECURITY-CHECKLIST.md` §5) · `src/app/api/newsletter/route.ts`,
  `src/app/api/premium/route.ts`, auth actions** — no rate limit and no server-verified bot check exist;
  honeypots only. Already an open item in `PROJECT-STATUS.md` (Upstash + Turnstile).
- **C9 · `src/components/site/contact-form.tsx:16`** — the contact form posts from the browser straight to
  the endpoint in the public `NEXT_PUBLIC_FORMSPREE_ENDPOINT`. Unless the Preview build carries a separate
  test form, an automated Preview submission would deliver to the live inbox. Automated delivery tests stay
  blocked; §9 manual procedure applies.
- **Latent write · `src/app/api/stripe/webhook/route.ts`** — the webhook writes entitlements with
  `SUPABASE_SECRET_KEY` and tags the buyer in Mailchimp. Any Preview that receives Stripe events must have
  TEST database and isolated audience credentials verified (P1/P7) before P4–P6 run.

Added 9 September 2026 (code inspection plus the owner's Stripe evidence):

- **Blocking · `src/app/api/stripe/webhook/route.ts`** — the Stripe account is shared with Unretire and every
  endpoint receives every event; the handler acted on any paid `checkout.session.completed`, so a foreign
  subscription checkout could loop in retries (entitlement write for an unknown user) or tag a stranger
  `premium` in Mailchimp. **Fixed in the candidate:** `src/lib/stripe/identify.ts` accepts only one-time
  sessions that carry `metadata.app = bouncing-forward` (stamped on every new session), or legacy sessions
  whose Stripe return address is one of our hosts, or very old account sessions with the original metadata
  shape; everything else is acknowledged as ignored; live/test mode is checked against the configured key.
  Old Payment-Link sessions (no return address on the session) are recognised by the price they bought.
  The legacy `/api/stripe/verify` route applies the same rule. To be proven on the Preview by PY-012/PY-013
  (Pending until a candidate deployment exists).
- The two 8 September findings (`next` return path; header-derived origins) are **fixed in the candidate**
  (`src/app/auth/confirm/route.ts`, `src/lib/request-origin.ts`) and remain Pending until proven on the Preview.
- **C9 update:** the contact form stays on the shared live Formspree form by owner decision. Automated
  submission is limited to one clearly labelled test message per run from a controlled identity, with the
  owner deleting it afterwards (FEATURE-LIST FM-008 / MN-003).
- **Deployment identity without a hosting token (9 Sep 2026):** `src/app/api/health/route.ts` is a read-only route
  returning the facts Vercel injects at build time (environment, commit, branch, deployment id, production address)
  plus identifiers only — the Supabase project ref of the public client, the project ref of the privileged key
  (legacy JWT keys name their project; opaque keys report "opaque"), and whether the Stripe key is live or test,
  plus configured/not-configured flags. No value is ever returned. The preflight refuses a Preview that reports
  production, another commit, another project, a non-TEST database on either client, or a live Stripe key. This
  automates the target half of P1, P4 and P12; `VERCEL_TOKEN`/`VERCEL_PROJECT_ID` became an optional cross-check.

Added 1 December 2026 (W1 design; not yet exercised on a Preview):

- **Latent write · `POST /api/conversation`** — once `BF_WEBINAR_STARTS_AT` is set and the event facts are
  approved in code, every deployment carrying the value writes contacts and tags to the shared live Mailchimp
  audience and can start journey 01. Control: the real webinar runs on Production only; Preview values exist
  only for a rehearsal, scoped to one branch; the real interaction is the owner's §9 rehearsal; automated
  coverage uses a fake Mailchimp.
- **Abuse control · `POST /api/conversation`** — fails closed (503) without a reachable Upstash store whenever
  the campaign is on, Preview included, before any Mailchimp call. Two scopes: the per-IP window counts every
  JSON sign-up request; the per-email and global windows count only valid sign-ups for an open session, just
  before Mailchimp. The sitewide finding above (newsletter, premium and auth forms without a rate limit) is
  unchanged by W1.

Added 2 December 2026 (W2 design; not yet exercised on a Preview):

- **Latent write · `POST /api/conversation/arrival` and the sign-up hook** — once `BF_REPORT_COLLECT` is `on`
  (with a valid secret and store) and the W1 campaign is open, every deployment carrying those values writes
  visit and person rows to its own Supabase project: TEST for Local and Preview, PROD for Production. Control:
  Preview values only for a rehearsal, scoped to one branch; `+bf-e2e-` test addresses are never recorded;
  automated browsers are not counted unless the Preview e2e opt-in (`localStorage` `bf-e2e-count-visits` = `1`)
  is set.
- **Abuse control · arrivals and the report** — both fail closed without a reachable Upstash store (arrivals
  answer 503; sign-in and reset redirect to the "unavailable" notice). The windows are two-phase, so one client
  can never use up a campaign-wide window: the campaign-wide window is checked only after the client's own
  window allowed the request. Robots and prefetches get 204 with no limiter call and nothing stored.
- **Access control · `/report`** — no account role is involved: only `BF_REPORT_PASSWORD` opens it, through an
  HMAC-signed, expiring (8 h) session cookie (`bf_report_session`; HttpOnly, Secure, SameSite=Lax,
  `Path=/report`) that the server checks before any store read; the form posts are same-origin only; every
  handler answer carries `Cache-Control: private, no-store` and `X-Robots-Tag: noindex, nofollow`.

## 6. Setup sequence — safe order

Owners manage real values. Agents prepare names, instructions and verification without reading secrets.

### Phase A — Establish isolated data destinations

- [ ] Identify existing TEST/PROD resources, or create only the required missing TEST resources.
- [ ] Prepare the test schema from reviewed migrations (§7.1); use synthetic data only.
- [ ] Scope database/auth entries correctly; remove live credentials from Local/Preview.
- [ ] Redeploy affected Previews. Complete §12 preflight and P1 before enabling privileged callbacks.

### Phase B — Payments, if used

- [ ] Use the provider's supported sandbox/test mode. Mirror the used prices, coupons and payment methods.
- [ ] Point sandbox webhooks at the candidate deployment (§7.11), with matching event/API contracts.
- [ ] Set test-mode credentials and endpoint-specific signing secrets only after database isolation is verified.
- [ ] Keep live endpoints on Production. Do not create real-card transactions for testing (§8 C1).

### Phase C — Email, forms and other writes

- [ ] Configure test audiences/inboxes/endpoints/storage and required fields/tags. Check secondary effects:
      CRM writes, notifications, automations and billing. A shared account does not make a shared key harmless.
- [ ] If a dependency cannot be isolated, use the restricted manual procedure in §9; automated writes stay blocked.

### Phase D — URLs and access

- [ ] Set environment origins according to their actual callers (§4), and auth settings per §7.6.
- [ ] Where Preview protection is enabled, configure the sanctioned bypass; retain application authentication.
- [ ] Record platform and CI secret locations by name; avoid placing secrets in URLs except where the
      provider requires it, and redact those URLs from all evidence.

### Phase E — Verify what exists

- [ ] Redeploy after environment changes; earlier deployments retain earlier settings.
- [ ] Run the applicable bounded proofs in §12. Setup can finish with future feature proofs Pending;
      their implementing sprint must complete them before testing that feature or enabling its writes.

## 7. Fidelity — keep the useful behavior equivalent

### 7.1 Schema source: migrations first

For new projects, use reviewed versioned migrations as the baseline. For existing projects, compare
those migrations with the actual schema. Only when the baseline is missing or has drifted, capture a
schema-only definition through an authorized read-only channel. Production MCP stays disconnected
unless its existing exception procedure is satisfied; the owner can supply redacted schema evidence.

Inspect captured SQL for embedded secrets, personal data and environment-specific URLs before committing.
Record it as an existing baseline under the selected migration tool's procedure; do not blindly replay
it on Production or generate a destructive down-file to drop existing production tables. Apply only to
TEST with required authorization. Never copy customer rows or auth password hashes to seed a test project.

### 7.2 Schema and access contracts

Compare columns, nullability, keys, constraints, indexes, grants, RLS, policies and relationships the
actual code depends on. A unique `(user, product)` constraint is required only if that application's
upsert depends on it; tier inheritance and cancellation rules come from approved requirements.
Test both authorized access and denial, including cross-user reads/writes.

### 7.3 Existing hand-run SQL

Compare it with the recorded production baseline before adopting it as a migration. Preserve observed
behavior; findings that require a schema change get their own reviewed migration. Do not silently add
indexes, change policies or rewrite existing migration history during documentation work.

### 7.4 Hidden database behavior

Compare triggers, functions, extensions, storage policies and jobs. Check external side effects before
running captured definitions in TEST: a database trigger may still call a live service.

### 7.5 Auth settings

Record both environments for confirmation requirements, enabled sign-in methods, password rules,
session/refresh expiry, email templates, SMTP, captcha and rate limits. Match relevant behavior;
document unavoidable differences and compensating checks. Unknown settings are PARTIAL, not PASS.
Screenshots must be checked for credentials, SMTP secrets, tokens and personal data before sharing.

### 7.6 Auth origins and redirects

| Setting           | TEST                                                               | PROD                                    |
| ----------------- | ------------------------------------------------------------------ | --------------------------------------- |
| Site URL          | Stable test origin; localhost only for an intentionally local flow | Actual canonical production origin      |
| Allowed callbacks | Localhost and narrowly scoped project Preview hosts/paths          | Exact approved production callback URLs |
| Excluded          | Production hosts                                                   | Localhost and Preview hosts             |

Verify delivered signup/reset links resolve to a working page in the intended environment. A correct
host with a 404 is only partial evidence. Preserve an old controlled callback temporarily only when
needed for existing links; record when it will be removed. Recheck after a domain move.
Supabase supports scoped Preview wildcards and recommends exact production paths; see its
[redirect URL guidance](https://supabase.com/docs/guides/auth/redirect-urls).

### 7.7 Application redirect safety

The provider allow-list does not validate the application's own `next`/return path. Validate parsed
origins and allowed paths, including `//evil.example`, backslashes and encoded variants. Exercise
negative cases on TEST. Environment-independent bugs can and should be caught by focused tests.

### 7.8 Email/form contracts

Read the provider's actual field identifiers, types, tags and automation triggers; compare them with
payloads the code sends. A settings screenshot proves configuration, not delivery. Verify each used
field and final destination with a controlled test, including error handling when delivery fails.

### 7.9 Fixtures

Create TEST fixtures through supported provider/admin APIs or the approved seed mechanism. Include
only actual roles/states: anonymous, signed-in without permission, authorized, revoked/expired and
other relevant edge cases. Establish at least one paid state through sandbox checkout when used.
Use owner-controlled test inboxes for anything that sends mail. Passwords stay in secret stores;
record fixture labels and cleanup results. Production negative controls are read-only and scoped to
those test identities, not unrelated customer records.

### 7.10 Migration parity over time

Follow the selected migration process: versioned changes with access controls and recovery plan →
TEST apply/role verification → owner approval → human Production apply. Record both environments.

Compare schema/policies before the full Launch Gate and after relevant changes. A pending reviewed
migration may intentionally make TEST ahead of Production during its PR: record the exact expected
difference, backward compatibility and deployment order. Unexpected drift blocks affected tests/release;
never require a new migration in Production merely to permit its pre-merge Preview test.

### 7.11 Webhooks must exercise the candidate commit

Use an endpoint on the candidate Preview, or a controlled stable alias that serves **the same candidate
commit**. Record and verify both the browser deployment SHA and callback deployment SHA before payment
proofs. An alias that only mirrors `main` does not test a PR's changed webhook handler.

No permanent extra branch is required. Use the host's supported deployment/alias procedure; serialize
runs that share an alias or webhook endpoint so another run cannot move it mid-test. Verify reachability
and deployment metadata, not only HTTP status. Restore any temporary endpoint assignment after the run.
Live webhook destinations stay on Production. No branch-protection or review exception is introduced.
[Vercel documents deployment and branch URLs here](https://vercel.com/docs/deployments/generated-urls).

## 8. Intentional differences and compensating checks

Keep only applicable rows; record evidence or a named launch action for each.

| ID  | Difference / gap                | Check                                                                                                                                                                                                                                                                                  |
| --- | ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1  | Payment sandbox vs live         | Sandbox success, decline, authentication and relevant refund paths; owner verifies live configuration/readiness. Use provider-approved testing. Stripe prohibits real payment details for live-mode tests; do not mandate a real purchase/refund. Monitor genuine orders after launch. |
| C2  | Callback URL differs            | Match browser and webhook candidate commits (§7.11); verify the persisted business result.                                                                                                                                                                                             |
| C3  | Preview deployment protection   | Use a sanctioned bypass restricted to the validated origin. Verify the app receives the request and that the unbypassed response matches the configured protection. Test public Production pages without bypass.                                                                       |
| C4  | Regions/latency                 | Record representative timings and investigate failures; justify timeout budgets against expected service behavior, without hiding defects.                                                                                                                                             |
| C5  | Service plans/quotas            | Health preflight; document compute, pause, email and rate-limit differences. Do not assume every free tier behaves identically.                                                                                                                                                        |
| C6  | Domains/cookies                 | Owner verifies live-domain sign-in/out, refresh and reset at launch and after a domain move.                                                                                                                                                                                           |
| C7  | Email deliverability            | Test/capture inboxes for automated flows; owner checks real-domain delivery and spam placement at launch. Admin-generated links alone do not prove email delivery.                                                                                                                     |
| C8  | Marketing automations           | Match fields/tags and observe the relevant journey in an isolated destination; otherwise §9.                                                                                                                                                                                           |
| C9  | Hardcoded live form destination | Isolate it before automated submission, or use §9's controlled manual check; never assume only an inbox is affected.                                                                                                                                                                   |
| C10 | Bot/abuse controls              | Verify allowed and rejected states in TEST, and missing/failed-verification server paths. Owner checks live widget configuration; do not load-test Production.                                                                                                                         |
| C11 | Build-time values               | Redeploy; inspect served URLs and behavior under the recorded per-environment metadata policy.                                                                                                                                                                                         |
| C12 | Data shape/volume               | Synthetic edge-case fixtures; relevant authorized read-only production diagnostics if needed.                                                                                                                                                                                          |
| C13 | Runtime/build settings          | Match framework/runtime versions and relevant build flags; use the selected supported version from the architecture.                                                                                                                                                                   |
| C14 | Zero-cost checkout / renewals   | A 100%-off flow does not prove card charging. Exercise non-zero sandbox payments and supported simulated renewals/failed renewals; record what remains unobservable.                                                                                                                   |
| C15 | Live payment-account readiness  | Owner checks enabled charges/payouts as applicable, outstanding provider requirements, payout destination and business settings; recheck after account changes.                                                                                                                        |
| C16 | Live webhook settings           | Owner checks this site's URL, subscribed events and API version against the handler, including renewals/cancellations when used; verify alerts for failed delivery.                                                                                                                    |

Provider references: [Stripe testing](https://docs.stripe.com/testing),
[Vercel automation bypass](https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/protection-bypass-automation).
Consult the selected provider's current documentation when implementing its configuration.

**W1 notes (added 1 December 2026, all PENDING unless stated):** C5 — Upstash: one free-plan database
(owner decision, 2 December 2026: no new costs; the free plan allows one database and 500,000 commands a month and
archives a database after at least 30 days of inactivity, so it is checked before every webinar and recreated if archived);
the owner confirms in the Upstash console before every webinar that the database is active, and the switch-on
rehearsal proves the limiter answers (a 503 there means Upstash is missing or archived). Mailchimp: the Free
plan can neither schedule campaigns nor run journey 01; the owner confirmed on 1 December 2026 that BF's paid
plan can schedule campaigns, and the operations tool's `check` still reports the plan type. C8 — journey 01
runs on the shared live audience and is observed only through the owner's §9 rehearsal. C10 — the W1 rate
limit is proven on a branch-scoped Preview with invalid payloads only (the per-IP window counts them: 400s,
then 429 with `Retry-After`, nothing written to Mailchimp); never load-test Production, or the database it
shares with Preview. C11 — a changed W1 setting takes effect only after a redeploy.

**W2 notes (added 2 December 2026, PENDING unless stated):** C5 — each counted visit and each report password
attempt uses about 6 Upstash commands (two windows of 3), well within the free plan's 500,000 commands a month; the
report store is the existing Supabase projects, with no new service or plan. C10 — the arrival and report
windows are covered by the unit suite against a fake Upstash (`tests/unit/webinar-report.test.mjs`); a Preview
probe stays small and targets only the branch's own Preview, never Production. C11 — a changed W2 setting takes effect only after a redeploy. C12 — the report's numbers are aggregated in SQL
(no API row cap): 1,500 visits and 1,200 registrations came back exactly on TEST (1 December 2026).

## 9. A dependency that cannot be isolated

This is a **manual exception for an email/form delivery check**, not permission for a full suite to use
live services. It never permits live database credentials, real payment tests, customer recipients or
campaign sends from Preview. Automated write tests remain blocked until an isolated destination exists.

Record the exact destination, all downstream effects, owner, test marker and cleanup procedure in
`PROJECT-STATUS.md` §8. The owner may perform a bounded delivery check using only their own inbox and
synthetic content, when already authorized. Record and complete cleanup. Mark that feature MANUAL in
the approved feature list; its result requires human evidence. Never label the dependency isolated,
never include this check in daily automation, and revisit the decision when the provider/flow changes.

**W1 (added 1 December 2026, updated the same evening):** the campaign's real Mailchimp check is this manual
exception. The owner signs up one fresh owner-controlled `+bf-e2e-` address, normally on Production after
switching on and before announcing (the `/webinar` skill's rehearsal), or else on a branch-scoped Preview;
checks that email 01 arrives once, that its joining link reaches this webinar's Zoom meeting (its topic and
meeting ID), and that a repeat sign-up shows the same neutral confirmation without a second email; and
records the cleanup: archived by hand, or by the operations tool's scoped `cleanup` for an address
it recorded (`docs/WEBINAR-CAMPAIGN.md` §12). The per-address restriction recorded on 11 September must have
lifted for the chosen address (PENDING). Never recorded as an isolation PASS.

## 10. Harness and evidence safety

- Keep existing local typecheck, lint, build, unit tests and safe browser QA. CI is preferred for
  credentialed end-to-end proofs; authorized local test execution may use existing secret stores
  without an agent reading or printing values. No CI-only rewrite is required.
- Resolve the candidate commit to its deployment; verify project, environment and SHA through hosting
  metadata. A hostname pattern alone does not prove Preview. Refuse unknown/live targets for full suites.
- Before any write, validate all destinations and key provenance. Use origin allow-lists and scoped
  credentials. A staging hostname is not enough if its database, email or webhook still points live.
- Send bypass headers only to the exact validated Preview origin, including direct HTTP requests.
  Do not use a context-wide secret header that leaks to third-party requests. Keep deployment protection
  separate from application auth. Vercel supports a bypass query parameter for callback senders that
  cannot set headers; the owner configures it privately and evidence must redact it.
- Disable traces, snapshots, screenshots and report attachments on secret-bearing flows unless proven
  redacted. Do not upload raw HTML reports that expose typed credentials. Keep auth state gitignored;
  publish sanitized results only. Never log process environments or reset/bypass URLs.
- Fixture writes use TEST only, with cleanup and a run record. Serialize shared accounts/aliases/resources.
  Record residual fixture data and remove it before it can affect another result.
- Missing required credentials, zero selected tests, silently omitted projects and skipped required
  assertions must fail the gate. A test that exits early because a product is already owned has not
  tested a new checkout. Never count that as a payment PASS.
- Use bounded waits and record retries/flaky outcomes; a retry must not conceal a reproducible defect.
- Preserve the owner-approved morning check: public reads plus a dedicated least-privilege production
  test-account login when needed. That login creates session/audit activity, so it is not literally
  read-only. Permit only its scoped account credentials; no bypass, service-role/payment/admin secrets,
  signup, purchase, form delivery or mutation suites. Validate its separate target and test selection.
- Failure email alone does not prove a scheduled run occurred. Verify a recent successful run and the
  notification channel; monitor missed runs where uptime is required. A no-submit form check does not
  prove delivery or payment processing; provider alerts/manual checks cover those outcomes.

## 11. What green Preview cannot guarantee

The suite proves only the scenarios it actually exercised at the recorded commit. It cannot fully prove
live credentials, domain/cookie settings, real email delivery, provider-account readiness or customer
traffic. Use the existing `LAUNCH-CHECKLIST.md` for live-domain checks, provider readiness and monitoring.

Payment assertions must verify the expected persisted business result (order/access record) and what
the user can actually access. A redirect, success banner or HTTP 200 alone is insufficient. A failed
webhook write must not be acknowledged as successful; test retry/idempotency behavior. For subscriptions,
test the approved failed-payment, renewal and cancellation policy. These are checks for possible defects,
not claims that any existing website is broken.

Live smoke checks are owner actions using controlled data and the provider's permitted procedures.
Do not manufacture live purchases as tests. Observe genuine orders and renewals through provider alerts
and recorded follow-up. The morning check covers only its selected safe paths, not every delivery/payment.

## 12. Verification — preflight, bounded proofs, then full suite

**Preflight before any external write:** confirm the candidate deployment/project/environment/SHA,
TEST database/auth assignments, sandbox payment mode, callback target, and isolated delivery destinations
that the proposed check can touch. Owner verification of key provenance is required; a names-only listing
is insufficient. If a destination is unknown, block that write. Do not “test the split” by writing blindly.

**No circular gate:** local checks and non-writing configuration probes can run first. The small,
explicitly scoped proof checks below establish safety for the full suite; they do not require that same
full suite to have passed. Setup proofs are not product acceptance tests or a substitute for the approved
feature list. Production-only checks belong to launch, not the prerequisites for a safe Preview run.

| ID  | Applicable proof                | PASS evidence                                                                                                                                                                                                                          |
| --- | ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | TEST wiring (database/auth)     | Runtime project provenance checked for both public and privileged clients; TEST-only fixture sign-in when auth exists, or equivalent scoped TEST read for database-only sites. Sign-in alone cannot prove the server secret's project. |
| P2  | Signup/write destination        | After preflight, a bounded synthetic signup or relevant data write lands only in TEST; authorized read-only PROD check finds no matching test identity/record.                                                                         |
| P3  | Preview auth return             | Signup/reset email resolves to the intended Preview and the page works. Redact tokens.                                                                                                                                                 |
| P4  | Payment mode                    | After preflight, sandbox checkout appears only in test mode; no matching live event.                                                                                                                                                   |
| P5  | Paid outcome                    | After P4, the expected TEST order/access record exists and the user's authorized content/action works; no corresponding PROD write. Adapt to the site's actual payment outcome.                                                        |
| P6  | Protected webhook reachability  | Request reaches the candidate handler with the sanctioned bypass; unbypassed behavior matches protection settings. Signature rejection proves reachability only; P5 proves the business effect. N/A when no protected webhook.         |
| P7  | Email/form isolation            | Bounded submission lands in the isolated destination with expected fields/tags and no live counterpart. A §9 manual exception is recorded as non-isolated with linked human evidence, never an isolation PASS.                         |
| P8  | Schema/policy parity            | Compare definitions, grants, RLS, triggers/functions and relevant settings. Only documented environment differences or the reviewed pending migration (§7.10) remain.                                                                  |
| P8b | Authorization behavior          | In TEST: the authorized user can perform approved actions; anonymous/other users cannot read or change protected data. Never attempt negative writes on PROD.                                                                          |
| P9  | Auth settings                   | Relevant rows in §7.5 are evidenced for both projects; differences have compensating checks.                                                                                                                                           |
| P10 | Hosting protection              | Preview protection matches its selected policy; public Production pages work without bypass when deployed. Production half may remain Pending until launch.                                                                            |
| P11 | Health                          | Required TEST services respond before each external test run; no unexamined pause/quota failure.                                                                                                                                       |
| P12 | Scope/provenance inspection     | Owner verifies TEST/sandbox provenance and scopes for every relevant credential/destination, including branch overrides. Names/scopes can be recorded; values cannot. Behavior is evidenced by the other applicable proofs.            |
| P13 | Production auth return (launch) | Owner checks PROD Site URL/callback settings and a reset for their own account resolves to a working live page. No automated production reset.                                                                                         |

For each applicable proof record: `[ID] · [PASS/FAIL/PENDING/N/A] · [DATE] · [CANDIDATE SHA] ·
[DEPLOYMENT/CALLBACK SHA] · [SANITIZED EVIDENCE LINK] · [OWNER/NEXT ACTION]`.
Use existing CI, Preview and project records; do not duplicate full reports here. Negative controls
match the specific test identity/event, not total production counts that legitimate users can change.
If an authorized read is unavailable, record the proof as blocked/partial rather than inventing evidence.

### Proof record — 8–9 September 2026 (Phase 0; Preview evidence on candidate `654444d`)

Candidate: branch `codex/testing-readiness`, base `ffae77a803d8be5ccf3d13d592e7f0c0639e5cfd` (= `main`),
setup changes uncommitted; no deployment/callback SHA exists yet. Nothing below is a Preview PASS.

| ID            | State                                                                          | Evidence / next action                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------- | ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Preflight     | PASS on Preview (9 Sep 2026, `654444d`, dpl_BBXeXNMQcNrEk9Ar1tm8r1z2rJQX)      | `/api/health` reported environment preview, commit `654444d`, branch `codex/testing-readiness`, production address `www.bouncing-forward.com`, public Supabase ref `hmcojplrqoqhyigvtgyp`, privileged key present (opaque format — project proven by P5), Stripe key mode test, price + webhook secret + Mailchimp + access codes + contact endpoint configured; protection on and bypassed. Offline refusals (no-target, Production hosts, foreign hosts, missing SHA, bypass on Production, PROD Supabase ref, live Stripe key, URL with query) exercised 8–9 Sep. |
| P1            | PASS (public half + fixture sign-in, Preview `654444d`) · privileged half → P5 | `@proof P1a`: the served bundle names only the TEST project. Both TEST fixture accounts signed in on the Preview (free → "No Book Package yet"; premium → "The Book Package"). Production public half observed read-only 9 Sep (`ilnoazendkckzhbuzias`). The privileged key's project is proven when P5 writes the entitlement.                                                                                                                                                                                                                                      |
| P2            | PENDING                                                                        | 9 Sep 2026 via `supabase-dev` (read-only): TEST has 0 users and 0 entitlements — fixture accounts not created yet. Needs the accounts + a verified Preview; PROD negative control is an owner read-only check (Profile B).                                                                                                                                                                                                                                                                                                                                           |
| P3            | PENDING                                                                        | Automated link-shape/return check planned via TEST admin-generated link; delivery itself is MANUAL (owner capture inbox).                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| P4 · P5 · P6  | PENDING                                                                        | Need Stripe TEST keys/price/webhook on the candidate Preview at the same SHA (§7.11) and P1 first.                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| P6            | PASS (reachability, Preview `654444d`) · business effect → P5                  | `@proof P6a`: one unsigned request through the bypass answered 400 "Invalid signature" (secret configured). Production: `www` route answers, apex answers 308 (observed read-only 9 Sep). Sandbox endpoint destination for the Preview still to be created by the owner.                                                                                                                                                                                                                                                                                             |
| P7            | NOT ISOLATED (owner decision, 9 Sep 2026)                                      | Mailchimp audience, Formspree form and access codes are shared with Production. Recorded per §9: controlled identities/inboxes, one labelled message per run, cleanup by the owner, linked human evidence (MN-003/MN-004). Never recorded as an isolation PASS.                                                                                                                                                                                                                                                                                                      |
| P8 · P8b · P9 | PARTIAL (P8) · PENDING (P8b, P9)                                               | 9 Sep 2026 via `supabase-dev` (read-only): TEST `public` has only `entitlements` (RLS on, select-own policy, FK to `auth.users`, unique user+product); no security advisories. Difference vs repo migrations: `001_assessment_submissions` never applied to TEST (unused by code). PROD comparison and auth settings still Pending.                                                                                                                                                                                                                                  |
| P10           | Preview half PASS · Production half observed                                   | Preview: Vercel Authentication on; unauthenticated client redirected to Vercel sign-in; sanctioned bypass accepted (9 Sep 2026). Production: read-only GET 9 Sep — 200, Vercel-served, security headers present (§3).                                                                                                                                                                                                                                                                                                                                                |
| P11           | PASS (Preview `654444d`)                                                       | `/` and `/api/health` answered on the Preview through the sanctioned bypass; local `next start` also answered on 9 Sep. Rechecked by the preflight on every run.                                                                                                                                                                                                                                                                                                                                                                                                     |
| P12           | PARTIAL (automated half done) · owner half PENDING                             | The preflight confirmed the Preview's TEST Supabase ref and test-mode Stripe key by class. Owner still confirms in the dashboards: Stripe test price/webhook belong to this site, Preview `PREMIUM_ACCESS_CODES`, Mailchimp/Formspree shared by decision (§9).                                                                                                                                                                                                                                                                                                       |
| P13           | Launch                                                                         | Unchanged.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

### Proof record — 10 September 2026 (Phase 2 candidate `aaf502d`, gate alias)

Candidate: branch `claude/t1-gate-suite`, base `07ef8c3` (= `main`), head `aaf502d18b3fb73e421ed5362bb77510b18911b6`, deployed at the branch alias `bouncing-forward-git-claude-t1-gate-suite-86400-s-projects.vercel.app` (the long-lived gate address). Preflight PASS: environment preview, commit `aaf502d`, project identity, public + privileged Supabase = TEST (privileged key opaque → proven by P5 in Phase 3), Stripe test mode with price and webhook secret configured, Mailchimp / access codes / contact endpoint configured, protection on and bypassed with the rotated secret. P1a PASS, P6a PASS, SM-001 PASS (desktop + 390 px). P2–P5, P7 (§9 manual), P8b, P9, P12 owner half: pending the Phase 3 full run and the owner's dashboard checks (MN-007). Sandbox webhook destination for this alias confirmed read-only through the harness key (one enabled test-mode endpoint, both checkout events).

### Proof record — 10–11 September 2026 (Phase 3 full gate run, candidate `8b5460c`, gate alias)

Candidate: branch `claude/t1-gate-suite`, head `8b5460c0f1cb31774d6576d263ded4fee3b955c5`, served by the
gate alias. Three full runs (19:04–20:04 UTC on 10 September was the final one); report
`docs/test-reports/2026-09-11-test-report.md`. Preflight PASS on every run.

| ID            | State                                             | Evidence / next action                                                                                                                                                                                                                                               |
| ------------- | ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1            | **PASS (both halves)**                            | Public half by `@proof P1a`; the privileged half is now proven by P5 — the webhook wrote the TEST entitlement for a real test purchase (PY-001), which only the TEST secret key can do.                                                                              |
| P2            | **PASS (TEST half)** · PROD negative → owner      | AC-001 created a throwaway account in TEST and the `cleanup` project removed it; every run record shows 0 not-cleaned, 0 errors. The Production negative control stays an owner read-only check (MN-007).                                                            |
| P3            | **PASS (return path)** · delivery → MANUAL        | AC-003c proved the recovery link resolves to this Preview and opens "Choose a new password."; AC-003d completed the password change and re-login. Email delivery itself is MN-002.                                                                                   |
| P4            | **PASS**                                          | PY-001 drove hosted Checkout in test mode at $9.99; PY-011 confirmed the test banner, one-time price and sandbox endpoint. No live event.                                                                                                                            |
| P5            | **PASS**                                          | After PY-001 the TEST entitlement row existed and both paid PDFs downloaded for that account; PY-003 (targeted re-run) proved nothing opens before the webhook lands. No corresponding PROD write (owner check, MN-007).                                             |
| P6            | **PASS (reachability + business effect)**         | `@proof P6a` plus PY-008 (unsigned/forged refused), PY-012 (foreign-site events answered "ignored", nothing written or labelled), PY-014 (a failed save answers 500 so Stripe retries).                                                                              |
| P7            | NOT ISOLATED (owner decision, unchanged)          | Mailchimp, Formspree and the access codes stay shared. One labelled contact message and one controlled identity per run, all registered and cleaned. **New finding:** the cleanup archives the stable identity and the site cannot re-subscribe it — see the report. |
| P8b           | **PASS**                                          | IN-008: an account reads only its own entitlement row; other and anonymous reads return nothing; inserts and updates through the public key are refused. TEST only.                                                                                                  |
| P10           | Preview half **PASS** · Production half at launch | Protection on; the sanctioned bypass admitted every context; no bypass value appears in any recorded evidence.                                                                                                                                                       |
| P11           | **PASS**                                          | Rechecked by the preflight on all three runs.                                                                                                                                                                                                                        |
| P12           | Automated half **PASS** · owner half PENDING      | The preflight confirmed the TEST Supabase ref and test-mode Stripe key by class on each run. Owner dashboard confirmation is still MN-007.                                                                                                                           |
| P8 · P9 · P13 | Unchanged                                         | P8 PARTIAL and P9 PENDING as recorded above; P13 belongs to launch.                                                                                                                                                                                                  |

### Proof record — 1 December 2026 (W1 webinar campaign; no Preview proof yet)

Candidate: branch `claude/w1-webinar-journey` from `main` `de9d7d0`, first pushed as `133cabe`
(`docs/test-reports/2026-12-01-w1-candidate.md`). No Preview proof has run yet. Everything below is PENDING or
an observation; nothing is a PASS.

| ID                                       | State                                                                   | Evidence / next action                                                                                                                                                                                                                                                                               |
| ---------------------------------------- | ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Preflight · P10 · P11 (W1 Preview)       | PENDING                                                                 | Needs the branch's Preview. The bypass is sent only after the deployment and commit are confirmed from trusted Vercel metadata (method PENDING, decision sheet C)                                                                                                                                    |
| P7 (W1 sign-ups)                         | NOT ISOLATED (owner decision 9 Sep 2026, unchanged) · rehearsal PENDING | Automation uses a fake Mailchimp only; the real interaction is the owner's rehearsal (§9, W1 note): one fresh address, email 01 arrives once, and a repeat sign-up shows the same neutral confirmation with no second email                                                                          |
| P12 (W1 settings)                        | PENDING (owner)                                                         | The real webinar on Production only, without `BF_WEBINAR_STARTS_AT` until launch; Preview values only for a rehearsal, scoped to one branch; one Upstash database (free plan) for both, counts kept apart by the environment in every key                                                            |
| P14 (proposed) · abuse-control store     | PENDING                                                                 | On a branch-scoped Preview: invalid-payload requests answer 400 up to the per-IP limit (10 per 10 minutes), then 429 with `Retry-After`; nothing written to Mailchimp; the Preview's keys carry `bf:wbn:preview:`, never `bf:wbn:production:` (the console shows key names, which hold digests only) |
| Dormant Production                       | Observed before W1 (1 Dec 2026) · after merge PENDING                   | Read-only GETs: `/conversation` and `/api/conversation` answered 404 while the slug was unused. Repeat on the merged W1 code                                                                                                                                                                         |
| P4 · P5 · P6 (offer and buyer exclusion) | PENDING (decision sheet C)                                              | The Stripe sandbox webhook reaches only the gate alias: either point it at the W1 Preview for one run, or run these checks on `claude/t1-gate-suite` after `main` is merged into it                                                                                                                  |

### Proof record — 1–2 December 2026 (W2 webinar report; no Preview proof yet)

Candidate: branch `claude/w2-webinar-report`, head `ee4e276` on W1's `5d40480`
(`docs/test-reports/2026-12-02-w2-candidate.md`). The database half below ran on TEST; nothing below is a
Preview PASS.

| ID                                   | State                                        | Evidence / next action                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------------------ | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| P8 · P8b (003 on TEST)               | **PASS on TEST** (1 Dec 2026) · PROD PENDING | The owner applied `003_webinar_report.up.sql` in the TEST SQL Editor. Read-only inventory: both tables RLS on with 0 policies, rights for `service_role` only (no TRUNCATE), all five functions SECURITY INVOKER with an empty `search_path`. Self-rolling-back proof: 37 PASS, 0 FAIL (22 role denials for `anon` and `authenticated`, the data oracle, 1,500 visits and 1,200 registrations past the API row cap, the constraints, the marker-bound reset, isolation between campaigns). The one committed proof row was removed afterwards; `entitlements` unchanged. `docs/test-reports/2026-12-01-w2-test-sql-proof.md`. PROD: the owner applies the same file before activation and runs only the README's denial probes and read-only checks; until then the difference is the reviewed pending migration (§7.10) |
| P2 (report writes land only in TEST) | PENDING                                      | Needs a branch-scoped Preview with collection on and its store origin independently verified as TEST before any write; then an authorized read-only PROD check finds no matching rows                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Preflight · P10 · P11 (W2 Preview)   | PENDING                                      | No Preview of the W2 head yet, so none of the WB-017–WB-024 acceptance specs (`tests/e2e/features/webinar-report/`, being written; none is in `ee4e276`) has run                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| P12 (W2 settings)                    | PENDING (owner)                              | Distinct Preview and Production values for `BF_REPORT_PASSWORD` and `BF_REPORT_SECRET`; `BF_REPORT_COLLECT` only where counting is intended; Production only after 003 is on PROD                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| P14 (proposed) · W2 windows          | PENDING                                      | On a branch-scoped Preview: past the arrival window, 429 with `Retry-After`; past the report window, the "Too many attempts" notice; keys carry `bf:wbn:preview:`. The unit suite already covers both windows against a fake Upstash                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

### Proof record — 2 December 2026 (W3 Webinar Manager; no Preview proof yet)

Candidate: branch `claude/w3-webinar-manager` on W2. The database half below ran on TEST; nothing below is a
Preview PASS.

| ID                                 | State                                        | Evidence / next action                                                                                                                                                                                                                                                                                                                                   |
| ---------------------------------- | -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P8 · P8b (004 on TEST)             | **PASS on TEST** (2 Dec 2026) · PROD PENDING | Applied through the `supabase-dev` MCP (TEST ref only). Read-only inventory: both tables RLS on with 0 policies; `service_role` only, with no delete or truncate; all eight functions SECURITY INVOKER with an empty `search_path`. Self-rolling-back proof: 56 PASS, 0 FAIL; 0 webinars afterwards. `docs/test-reports/2026-12-02-w3-test-sql-proof.md` |
| Preflight · P10 · P11 (W3 Preview) | PENDING                                      | A branch-scoped Preview with `BF_WEBINAR_MANAGER=on` and the report settings, its store origin verified as TEST, then the manager page: sign in, save, preview, publish, start a new webinar; Mailchimp stays off there                                                                                                                                  |
| P7 (the page's Mailchimp)          | PENDING                                      | First real use on Production for the test webinar (prepare, then schedule at the owner's times); the unit suite covers every operation against a fake Mailchimp                                                                                                                                                                                          |
| P12 (W3 settings)                  | PENDING (owner)                              | `BF_WEBINAR_MANAGER` only where manager mode is intended; `BF_MANAGER_MAILCHIMP` unset on Preview; Production only after 003 and 004 are on PROD                                                                                                                                                                                                         |

### Proof record — 13 December 2026 (W4 webinar emails and simple form; no Preview proof yet)

Candidate: branch `claude/w4-webinar-emails-and-form` on `main` `6306930`. What ran, and where, is in
`docs/test-reports/2026-12-13-w4-candidate.md`. Nothing below is a Preview PASS.

| ID                                 | State           | Evidence / next action                                                                                                                                                                                                                                                                |
| ---------------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P8 · P8b                           | N/A             | No schema change. The new form of a draft was saved, published and read back through a local stand-in for 004's functions                                                                                                                                                             |
| P7 (form and email changes)        | PENDING (owner) | Locally, with stand-ins for Mailchimp, Upstash and the database: sign-up, tags, prepare, schedule, unschedule, send. On Production: one real sign-up after the release, and the first real Prepare with the owner's own HTML (whether Mailchimp keeps it as sent is still unverified) |
| Preflight · P10 · P11 (W4 Preview) | PENDING         | The pull request's own Preview regression; then, by hand, the manager page on a branch-scoped Preview with `BF_WEBINAR_MANAGER=on` and the report settings, if those are set there                                                                                                    |
| P12                                | N/A             | No setting added, changed or removed                                                                                                                                                                                                                                                  |

**Full Preview gate:** all applicable Preview proofs pass and are current; unused features have an N/A
reason. A §9 feature requires the approved MANUAL coverage and completed evidence, not skipped coverage.
Production halves of P10/P13 and live-domain/provider checks are due at launch. Required feature tests
must still pass in the full Launch Gate; partial proof runs cannot issue the launch GO.

**Re-run triggers:** changed environment values/overrides or destinations → affected wiring proofs after
redeploy; schema/policies → P8/P8b and affected flows; auth settings/domain → P3/P9 and P13 when live;
payments/webhook code or alias → P4/P5/P6 plus candidate-SHA check; email/form changes → P7; harness changes
→ target, credential and selection guards plus affected proofs. Recheck P11 each run. Preserve unrelated
valid evidence; do not demand every payment proof for a copy-only sprint.

## 13. Close-out record

- [ ] §3–§4 reflect actual environments; status/architecture point to the same facts.
- [ ] Applicable proofs are dated; future-stage checks are Pending with an owner, never prefilled PASS.
- [ ] Any mismatch has its minimal fix/decision in `PROJECT-STATUS.md` and the appropriate sprint.
- [ ] Test fixtures and temporary callback changes have recorded cleanup.
- [ ] Live-only residuals have explicit launch checklist/monitoring owners.

Delivery/review SHAs and verdicts belong in the existing sprint/Preview/review records. Fill them when
they exist. This reusable template does not require a fictitious PR, approval or merged SHA.

## 14. Keep the record accurate

Link primary evidence; distinguish observation from inference. Preserve useful decisions in Git history
and the decision log, without filling current instructions with old project-specific retractions.
Correct duplicated false claims wherever found. A substantive change invalidates the affected evidence
and review under `WORKFLOW.md`; never call a new head approved by an old review.

## 15. Where this plugs into the existing system

| Moment             | Action                                                                                    |
| ------------------ | ----------------------------------------------------------------------------------------- |
| Setup Gate         | Copy/fill applicable §3–§4; follow §6; establish safe destinations before enabling writes |
| Relevant sprint    | Maintain environment contracts and complete/refresh affected §12 proofs                   |
| Pre-merge `/close` | Verify applicable isolation/parity evidence and the candidate callback commit             |
| Full Launch Gate   | Current Preview proofs, schema comparison where used, complete feature coverage           |
| Launch day         | Real-domain auth/forms and provider readiness; no real-card testing requirement           |
| After launch       | Safe morning checks, verified alerts and targeted rechecks after service changes          |

Next: use `ENV-VARS-SAFETY.md` before handling configuration; `WORKFLOW.md` for any implementation change.
