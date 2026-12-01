# TECH-ARCHITECTURE.md — Locked Stack and Architecture

The authoritative mechanics for `Bouncing Forward`. Fill this file before scaffolding. If another document disagrees about the stack or deployment model, this file wins; if the shipped repository disagrees, report the mismatch and correct documentation only within an authorized task.

## 1. Project summary

| Item               | Decision                                    |
| ------------------ | ------------------------------------------- |
| Project / client   | `Bouncing Forward` / `[CLIENT_NAME]`        |
| Production domain  | `bouncing-forward.com`                      |
| Primary conversion | `[PRIMARY_CONVERSION]`                      |
| Access model       | `[PUBLIC_ONLY / PUBLIC_PLUS_GATED / OTHER]` |
| Content model      | `[STATIC_FILES / CMS / DATABASE / OTHER]`   |
| Repository         | `[REPO_NAME]` on GitHub — source of truth   |

## 2. Locked stack

Record the actual choice; do not leave examples as instructions.

| Layer                       | Choice for this project                                                                                                                                                        | Version / constraint                                                 | Reason                                                                                                                                                                                                                                                                                                                                                                |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Framework or site generator | `[FRAMEWORK]`                                                                                                                                                                  | `[VERSION]`                                                          | `[WHY]`                                                                                                                                                                                                                                                                                                                                                               |
| Language                    | `[LANGUAGE]`                                                                                                                                                                   | `[STRICTNESS]`                                                       |                                                                                                                                                                                                                                                                                                                                                                       |
| Styling / component system  | `[STYLING_SYSTEM]`                                                                                                                                                             | `[VERSION]`                                                          |                                                                                                                                                                                                                                                                                                                                                                       |
| Forms and validation        | `[FORM_APPROACH]`                                                                                                                                                              |                                                                      | Include trusted-boundary validation                                                                                                                                                                                                                                                                                                                                   |
| Auth                        | `[NONE / PROVIDER]`                                                                                                                                                            |                                                                      |                                                                                                                                                                                                                                                                                                                                                                       |
| Database                    | `[NONE / PROVIDER]`                                                                                                                                                            |                                                                      |                                                                                                                                                                                                                                                                                                                                                                       |
| Hosting                     | `Vercel`                                                                                                                                                                       |                                                                      | Must support the approved Preview workflow                                                                                                                                                                                                                                                                                                                            |
| Package manager             | `[PACKAGE_MANAGER]`                                                                                                                                                            | `[PINNED_VERSION]`                                                   | Never mix managers                                                                                                                                                                                                                                                                                                                                                    |
| Verification commands       | `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test:e2e` (Launch Gate — verified Preview only; `test:e2e:smoke` / `test:e2e:proofs` for setup checks), `pnpm build` | Playwright `1.63.0` pinned; Chromium desktop + 390px mobile profiles | The e2e suite is the Launch Gate (`docs/testing-setup/`, `tests/e2e/`), not part of the per-PR Code Check. `N/A — reason` for tests is allowed **only for a fully static site**. A project with auth, gated content, a database, or payments must ship an automated suite (≥1 allowed-state and ≥1 denied-state test per protected boundary) — see `QA-CHECKLIST.md`. |

Example profile only: Next.js + TypeScript + Tailwind + pnpm on Vercel, with optional Supabase. Select it deliberately; it is not the universal default.

**Never:** swap a locked layer or add a production dependency without an explicit, recorded decision.

## 3. Routes and shells

Copy every route from the approved sitemap. Name the approved shell so public, member, campaign, and admin layouts do not get conflated.

| Route / pattern | Purpose     | Access                                    | Approved shell   | Content source |
| --------------- | ----------- | ----------------------------------------- | ---------------- | -------------- |
| `/`             | Home        | Public                                    | `[PUBLIC_SHELL]` | `[SOURCE]`     |
| `/[route]`      | `[PURPOSE]` | `[PUBLIC / SIGNED_IN / ENTITLED / ADMIN]` | `[SHELL]`        | `[SOURCE]`     |

File location and hidden navigation are not access control. Every protected request checks authentication and authorization at a trusted server or data boundary before returning protected data. Admin access requires a separate server-enforced role check.

**W1 webinar campaign routes (approved decision A1, 1 December 2026).** Dormant by default: while `BF_WEBINAR_STARTS_AT` is unset, every route below answers 404 before doing any work. Operator runbook: `docs/WEBINAR-CAMPAIGN.md`.

| Route / pattern              | Purpose                                                                                                                                                                                 | Access                                                      | Approved shell                                                                          | Content source                                                                                                                                                                                                                                                                                                                                 |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/conversation`              | One-page webinar landing page with a single registration form (a seat); from the last session's start, the closed state: the BF join link while that session runs, then the replay line | Public while switched on; 404 while dormant                 | Existing site shell (root layout header and footer), no newsletter block (decision A10) | Per-webinar words in `src/lib/webinar-campaign/event.ts`, strings for every webinar in `copy.ts`; both mirrored in `docs/content/page-copy/webinar-campaign.md` (test webinar: everything APPROVED by the owner on 1 December 2026: the facts and page words, then "approve all": the offer words, the `copy.ts` strings and the seven emails) |
| `/conversation/join`         | Uncached temporary (307) redirect to the validated meeting address until two hours after the session's planned end, then to `/conversation/replay`                                      | Public while switched on                                    | None (route handler)                                                                    | Server settings only, never the request                                                                                                                                                                                                                                                                                                        |
| `/conversation/calendar.ics` | Calendar file: stable UID, UTC times, the BF join link, never the meeting address                                                                                                       | Public while switched on                                    | None (route handler)                                                                    | `event.ts`, `copy.ts` and settings                                                                                                                                                                                                                                                                                                             |
| `/conversation/replay`       | Replay pending or ready; offer open (shown only once the replay is ready) or ended; no offer block at all while any offer word in `event.ts` is still a pending-approval placeholder    | Public while switched on                                    | Existing site shell                                                                     | `event.ts`, `copy.ts` and settings                                                                                                                                                                                                                                                                                                             |
| `POST /api/conversation`     | Seat sign-ups (one form; the toolkit was dropped on 1 December 2026)                                                                                                                    | Public; same-origin JSON only; rate-limited and fail-closed | None (API)                                                                              | Answer messages from `copy.ts`                                                                                                                                                                                                                                                                                                                 |

Every new page is noindex/nofollow and outside the sitemap and navigation, and every state is worked out per request (never cached). Any other method on these route handlers answers 404 while dormant and 405 otherwise. Reserved for W2: `/api/conversation/arrival` and `/report`. Unchanged: `/webinar` (307 to `/`) and `POST /api/webinar` (410). Implementation review and Preview verification: PENDING (sprint W1).

## 4. Data and files — skip if none

| Store / entity     | Purpose     | Owner     | Read rule | Write rule | Retention / deletion |
| ------------------ | ----------- | --------- | --------- | ---------- | -------------------- |
| `[TABLE_OR_STORE]` | `[PURPOSE]` | `[OWNER]` | `[RULE]`  | `[RULE]`   | `[RULE]`             |

- [ ] Default deny is enforced at the strongest supported boundary.
- [ ] If the chosen platform supports row-level policies (for example Supabase RLS), every user-reachable table has minimum-grant policies before data lands.
- [ ] If it does not, the database is not browser-reachable and every server operation authorizes the caller.
- [ ] Public projections contain only explicitly public fields.
- [ ] Private files require authorized, short-lived delivery or an equivalent protected mechanism.
- [ ] Local, Preview, and Production do not share writable production data.
- [ ] Migrations are classified as additive, reversible, or destructive. Destructive work has an approved backup/PITR and restore plan; down migrations do not recreate lost data.

**W1 webinar campaign (1 December 2026).** W1 adds no database table; registration storage belongs to W2.

| Store / entity                                                                                                                                                                                                | Purpose                                                                                                                                                                                                      | Owner | Read rule                                               | Write rule                                                                                      | Retention / deletion                                                                                              |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----- | ------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Upstash Redis REST: one Pay-as-you-go database for Production and any branch-scoped Preview rehearsal; every key carries its environment (`bf:wbn:<production\|preview\|local>:…`), so their counts never mix | Fixed-window rate-limit counters for `POST /api/conversation`, in two scopes: per IP (every JSON sign-up request) and per email plus global (only valid sign-ups for an open session, just before Mailchimp) | Owner | Server only (`src/lib/webinar-campaign/throttling.ts`)  | Server only. Keys are keyed-hash digests and values are counts; never a raw IP or email address | Each key expires with its window (10 minutes or 1 hour)                                                           |
| Mailchimp audience (existing; shared by Preview and Production, owner decision 9 Sep 2026)                                                                                                                    | The only record of event sign-ups until W2: tags, names, optional country                                                                                                                                    | Owner | Mailchimp dashboard; the operations tool reads metadata | Server only, through the W1 adapter; the server chooses every tag                               | Mailchimp's contact lifecycle; test contacts are archived only by the operations tool's scoped cleanup or by hand |

PENDING: the Upstash database (owner; Pay as you go, because Upstash archives a free-plan database after at least 30 days of inactivity and allows only one) and the owner's acceptance of Mailchimp as the single record of registrations until W2 (decision sheet C).

## 5. Authentication and authorization — skip if none

| Role / state | May access          | Must not access        | Enforcement point |
| ------------ | ------------------- | ---------------------- | ----------------- |
| Anonymous    | `[PUBLIC_SURFACES]` | `[PROTECTED_SURFACES]` | `[BOUNDARY]`      |
| `[ROLE]`     | `[SURFACES]`        | `[SURFACES]`           | `[BOUNDARY]`      |

- Sessions and authorization are rechecked at the trusted boundary for every protected request.
- Client state is presentation, never proof of entitlement.
- Redirect targets are same-origin or allow-listed.
- Auth links generated from a Preview return to that Preview, never silently to Production.

## 6. Environment variables — names only

Public naming differs by framework. Record `[PUBLIC_ENV_PREFIX]`; anything bearing that prefix is world-readable.

| Name                     | Public / server-only | Feature       | Environments                 | Owner     |
| ------------------------ | -------------------- | ------------- | ---------------------------- | --------- |
| `[PUBLIC_SITE_URL_NAME]` | Public               | Canonical URL | Local / Preview / Production | `[OWNER]` |
| `[VAR_NAME]`             | `[CLASS]`            | `[FEATURE]`   | `[SCOPES]`                   | `[OWNER]` |

Test-harness variables (names only; never read by the application — full table and guards in
`tests/e2e/README.md` and `docs/ENVIRONMENT-PARITY.md` §4): `PLAYWRIGHT_TARGET`, `PLAYWRIGHT_BASE_URL`,
`PLAYWRIGHT_EXPECTED_SHA`, `VERCEL_TOKEN`, `VERCEL_PROJECT_ID`, `VERCEL_TEAM_ID`,
`VERCEL_AUTOMATION_BYPASS_SECRET`, `E2E_FREE_USER_EMAIL`, `E2E_FREE_USER_PASSWORD`,
`E2E_PREMIUM_USER_EMAIL`, `E2E_PREMIUM_USER_PASSWORD`, `E2E_SUPABASE_URL`, `E2E_SUPABASE_SECRET_KEY`,
`E2E_STRIPE_SECRET_KEY`, `E2E_STRIPE_WEBHOOK_SECRET`, `E2E_LEGACY_ACCESS_CODE`, `E2E_OWNER_MAILBOX`,
`E2E_MAILCHIMP_API_KEY`, `E2E_MAILCHIMP_AUDIENCE_ID`, `E2E_MAILCHIMP_SERVER_PREFIX`,
`MORNING_TEST_EMAIL`, `MORNING_TEST_PASSWORD`, `PRODUCTION_URL`. The read-only `/api/health` route reports
deployment identity (environment, commit, project refs, Stripe mode) for the harness preflight; it returns no values.

- Commit only `.env.example` with safe placeholders. Never commit `.env.local` or another live-value file.
- Never read, print, paste, or pass a server-only value into browser code.
- Changing a deployed value requires a fresh deployment when the platform or framework inlines it.
- Provider-specific names belong in the optional profile `SUPABASE-VERCEL-SETUP.md` only when that profile is selected.

**W1 webinar campaign settings (decisions A4 and A5, 1 December 2026).** All server-only; none carries the public prefix. No value is set in any environment yet (PENDING). The real webinar runs on Production only, where the start stays unset until launch. A Preview gets values only for a rehearsal, scoped to one branch, because every Preview writes to the shared live Mailchimp audience. Each start setting must show its session's local time from `event.ts` (`CampaignSession.localTime`, HHMM) in Africa/Johannesburg, and the first session must fall on the date in the event ID; otherwise the configuration is invalid and fails closed (a wrong hour, offset or day typed into Vercel cannot go live; `config-check` names the setting, never its value).

| Name                       | Public / server-only          | Feature                                                                                                                        | Environments                                                                                                | Owner |
| -------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- | ----- |
| `BF_WEBINAR_STARTS_AT`     | Server-only (configuration)   | On/off switch and the first session's start; must match the session time and event-ID date in `event.ts`                       | Production (set at launch, deleted at wrap-up) / Preview (a rehearsal only, one branch only)                | Owner |
| `BF_WEBINAR_ZOOM_URL`      | Server-only, Sensitive        | Meeting address for the join redirect: a shared join link or a registration page, per meeting mode; never a personal `tk` link | As above                                                                                                    | Owner |
| `BF_WEBINAR_REPLAY_URL`    | Server-only                   | Replay link (YouTube, Vimeo or Zoom)                                                                                           | As above                                                                                                    | Owner |
| `BF_WEBINAR_OFFER_ENDS_AT` | Server-only (configuration)   | Offer deadline; the offer stays hidden while any offer word in `event.ts` is a pending-approval placeholder                    | As above                                                                                                    | Owner |
| `BF_WEBINAR_OFFER_CODE`    | Server-only                   | Offer code shown while the offer is open                                                                                       | As above                                                                                                    | Owner |
| `UPSTASH_REDIS_REST_URL`   | Server-only, Sensitive        | Rate limit for `POST /api/conversation`                                                                                        | Production / Preview (a rehearsal only, branch-scoped): the same database, counts kept apart by environment | Owner |
| `UPSTASH_REDIS_REST_TOKEN` | Server-only secret, Sensitive | Rate limit for `POST /api/conversation`                                                                                        | As above                                                                                                    | Owner |

Reused unchanged: `MAILCHIMP_API_KEY`, `MAILCHIMP_AUDIENCE_ID` and the optional `MAILCHIMP_SERVER_PREFIX`. A further session reads the same start and meeting names with its id in capitals appended (for example `BF_WEBINAR_STARTS_AT_PM`). The event ID, sessions, tags, duration and meeting mode are typed code, not settings: the one per-webinar file `src/lib/webinar-campaign/event.ts` (prepared with the `/webinar` project skill), from which `campaign.ts` builds the definition. The operations tool (`scripts/webinar-campaign.mjs`) reads these names only from the operator's own terminal session (typed, or loaded with Node's `--env-file` from a gitignored local file that agents never open) and prints names, never values; it reads `E2E_FREE_USER_EMAIL` and `E2E_PREMIUM_USER_EMAIL` only to refuse those fixture accounts. Per-environment assignments: `docs/ENVIRONMENT-PARITY.md` §4.

## 7. Integrations

| Integration | Required for core journey? | Failure behavior                             | Env names      | Data sent  |
| ----------- | -------------------------- | -------------------------------------------- | -------------- | ---------- |
| `[SERVICE]` | `[YES / NO]`               | `[HONEST_ERROR / DISABLED / QUEUED / OTHER]` | `[NAMES_ONLY]` | `[FIELDS]` |

Optional integrations may be disabled in local or Preview when documented. In Production, a required delivery, payment, or abuse-prevention dependency fails closed with an honest error; it never reports success while losing work.

**Conversion durability (required).** A required conversion (e.g. the primary form) has **at least two independent capture paths** — never a single mailbox. If it emails a lead, it also persists the submission to a second sink (the form/email provider's dashboard, a second recipient, a data store, or a webhook) so one delivery failure never loses a lead.

**Deliverability (required for email-based conversions).** The sending domain has **SPF, DKIM, and DMARC** configured, and before launch a submission from an _external_ address is verified to land in the inbox — not spam. (Records are added at launch; see `LAUNCH-CHECKLIST.md`.)

**W1 webinar campaign integrations (1 December 2026).**

| Integration                          | Required for core journey?                          | Failure behavior                                                                                                                                                                                                                                                                          | Env names                                                               | Data sent                                                                                                                                                      |
| ------------------------------------ | --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mailchimp (existing audience)        | Yes, for W1 sign-ups                                | Honest error, never a false success: 502 retryable upstream failure, 429 provider limit, 400 invalid email (also when Mailchimp itself calls the address invalid), 503 not configured, 500 for an unexpected server error; an address Mailchimp cannot email is answered honestly as such | `MAILCHIMP_API_KEY`, `MAILCHIMP_AUDIENCE_ID`, `MAILCHIMP_SERVER_PREFIX` | Email, `FNAME`, optional `LNAME` and `COUNTRY`; tags chosen by the server (the session's seat tag; `webinar` only when the sign-up put the person on the list) |
| Upstash Redis REST                   | Yes, whenever the campaign is on (Preview included) | Fails closed with 503 before any Mailchimp call, including when the database is missing or archived (the operator checks it is active before every webinar)                                                                                                                               | `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`                    | Keyed-hash digests of the IP address (IPv6 reduced to its /64) and of the email address; counts                                                                |
| Zoom                                 | Yes, to join                                        | The join link answers 503 while the setting is invalid (including a personal `tk` link or a link that does not suit the meeting mode) and leads to the replay page from two hours after the session's planned end; the meeting address never appears in pages, email or calendar files    | `BF_WEBINAR_ZOOM_URL` (and per-session names)                           | Nothing from the server; the visitor's browser follows the redirect                                                                                            |
| Replay host (YouTube, Vimeo or Zoom) | No                                                  | The replay page stays "pending" without it                                                                                                                                                                                                                                                | `BF_WEBINAR_REPLAY_URL`                                                 | Nothing (a link only)                                                                                                                                          |

Conversion durability: W1 sign-ups have a single capture path, Mailchimp, until W2 adds storage. This is a recorded known gap, PENDING the owner's acceptance (decision sheet C). Deliverability: journey 01 and every campaign send as "Bouncing Forward" from `info@bouncing-forward.com`, the existing authenticated domain; the campaign drafts carry no reply-to until the owner sets it. Each email carries its own hidden preview line, so Mailchimp's preview text field stays empty. Email links point only to `www.bouncing-forward.com` pages and Mailchimp's own links (the operations tool's `emails` mode refuses anything else).

Zoom is configured by hand, outside the code. Because the BF join link admits anyone who has it, the runbook (`docs/WEBINAR-CAMPAIGN.md` §11, "Zoom settings for a public joining link") pairs a waiting room that is off with host-only screen sharing, no self-unmute or self-rename, no private chat, participant reporting and a co-host ready to suspend participant activities. The cloud recording holds the host's active-speaker view only, with no chat or transcript files, and the replay is shared by link, video only, with downloads off (§13.1). Launch gate G3 (decided 1 December 2026, `docs/PROJECT-STATUS.md`) tells registrants on the landing page and in email 01 that the session is recorded for the replay.

## 8. Content operations — complete for content/CMS sites

| Item                              | Decision         |
| --------------------------------- | ---------------- |
| Canonical content source          | `[SOURCE]`       |
| Content types                     | `[TYPES]`        |
| Draft → review → publish workflow | `[WORKFLOW]`     |
| Editor roles                      | `[ROLES]`        |
| Media ownership and optimization  | `[RULES]`        |
| Redirect/migration plan           | `[PLAN]`         |
| Backup/export and restore test    | `[PLAN]`         |
| Client training and handoff       | `[OWNER / DATE]` |

Approved launch copy is the baseline. Later editorial changes follow this workflow rather than silently editing frozen source files.

## 9. Security and deployment

- Security headers and transport controls are defined for the selected framework/host and verified on the deployed response.
- `main` is protected; Production deploys only from `main`.
- Every PR gets an isolated deployed Preview. The supplied profile is Vercel; record an approved equivalent here when different.
- Preview test record: `docs/templates/VERCEL-PREVIEW-TEST-TEMPLATE.md` or its approved equivalent.
- Rollback action: `[HOST_ROLLBACK_ACTION]`. A host rollback restores application artifacts, not database state.
- Relaunch only: the old→new **301/410 redirect map** from predevelopment is implemented and verified on the live domain at launch; the highest-traffic old URLs never resolve to a bare 404.

## 10. Companion documents

- Order: `ROADMAP.md`
- Current state: `PROJECT-STATUS.md`
- Delivery: `WORKFLOW.md`
- Visual rules: `DESIGN.md`
- Security gate: `SECURITY-CHECKLIST.md`
- Provider profile: `SUPABASE-VERCEL-SETUP.md` when selected

Any authorized architecture change updates this file in the same PR.

**Next:** fill `DESIGN.md`, then complete the Setup Gate.
