# W1 Step 1 — existing contracts and the locked W1 map — 1 December 2026

What W1 must keep working, recorded from the code at `de9d7d0` (path:line) and
from Production, which serves that same commit (`/api/health` → `"commit":
"de9d7d0…"`, `"environment": "production"`). Production was probed with plain
GET requests only. Success paths that write (sign-ups, purchases, downloads by
an owner) need the W1 Preview and owner-authorised test identities; they are
listed under "Pending".

## Production outcomes (GET only, no credentials)

| Request                                   | Outcome                                                                                                                         |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `GET /webinar`                            | 307 → `https://www.bouncing-forward.com/`                                                                                       |
| `GET /api/webinar`                        | 405 (the route exports POST only)                                                                                               |
| `GET /api/premium/download?file=book`     | 401 `{"ok":false,"message":"Please log in to your account to download — or use the access code from your confirmation email."}` |
| `GET /api/premium/download?file=x`        | 404 `{"ok":false,"message":"Unknown file."}`                                                                                    |
| `GET /api/stripe/verify?session_id=bad`   | 400 `{"ok":false,"message":"Invalid session reference."}`                                                                       |
| `GET /api/health`                         | 200, identity facts only (environment, commit, project reference, Stripe mode)                                                  |
| `GET /`, `/premium`, `/all-in`, `/assess` | 200 HTML                                                                                                                        |
| `GET /account` (signed out)               | 307 → `/login`                                                                                                                  |
| `GET /conversation`, `/api/conversation`  | 404 (slug unused)                                                                                                               |

POST requests to Production (for example the October `/api/webinar` 410) were
not sent: the session's safety check refuses live POSTs. Those refusal paths
are pinned from code below and will be observed on the W1 Preview.

## Contract map (code at `de9d7d0`)

1. **October webinar.** `next.config.ts:60-63` sends `/webinar` to `/` with a
   temporary redirect, so `src/app/webinar/page.tsx` (its noindex ended state)
   is never served. `POST /api/webinar` answers 410 "This webinar has taken
   place. Registration is closed." as its first statement, before reading the
   body or calling Mailchimp (`src/app/api/webinar/route.ts:21-30`;
   `WEBINAR_ENDS_AT` 2026-10-21T18:00:00Z, `src/lib/webinar.ts:31`). Its closed
   tags are `webinar` + `webinar-oct21-1000` / `webinar-oct21-1900`.
2. **7 Step Journal / newsletter.** `POST /api/newsletter`
   (`src/app/api/newsletter/route.ts`): bad, `null` or non-object JSON → 400
   "Invalid request."; honeypot `company` → 200 with no provider call; `source`
   other than `newsletter` / `full-assessment` → 400 (FM-011); bad email → 400;
   otherwise `mailchimpSubscribe` with `tags: [source]`, `resubscribe: true`,
   and the result's status passed through. Tag `newsletter` starts Automation
   B. The Monthly Letter is a regular campaign, not code.
3. **Full Assessment / All In.** The gate posts `{ email, source:
"full-assessment" }` to `/api/newsletter` without waiting for the answer
   (`src/components/assess/full-assessment.tsx:668-671`) and unlocks in the
   browser (`bf-allin-open`). Tag `full-assessment` starts Automation A.
4. **Book Package.** Checkout: `mode: "payment"`, `allow_promotion_codes:
true`, `metadata.app = "bouncing-forward"`, success `/account?checkout=success`,
   cancel `/premium?checkout=cancelled` (`src/lib/stripe/checkout.ts:22-33`).
   Webhook: signature, live/test mode, paid check (`paid`,
   `no_payment_required` — a 100%-off code is a full purchase — or
   `async_payment_succeeded`), BF identification (`src/lib/stripe/identify.ts`),
   then **entitlement first** (`route.ts:185`), then `mailchimpSubscribe` with
   `tags: ["premium"]` and no resubscribe (`route.ts:218-221`). Entitlement
   failure, Mailchimp not configured and retryable Mailchimp failures answer
   500 so Stripe retries (`route.ts:189-228`). Tag `premium` starts Automation
   C (access-code email).
5. **Gated downloads.** `GET /api/premium/download?file=book|workbook`: unknown
   file 404; signed-in owner first, otherwise a valid legacy access code;
   otherwise 401; success `application/pdf`, `Cache-Control: private,
no-store` (`src/app/api/premium/download/route.ts:36-79`).
6. **Shared code W1 reads but never changes.** `src/lib/mailchimp.ts`
   (upsert, `status_if_new: "subscribed"`, restore only with `resubscribe`,
   tag failure → 502 retryable, no timeout), `src/lib/request-origin.ts`
   (trusted hosts), `src/lib/stripe/*`, the webhook, entitlements and
   `src/lib/webinar.ts`.

Existing coverage that guards these contracts: unit
`tests/unit/critical-fixes.test.mjs` (7) and
`tests/unit/webinar-registration.test.mjs` (5); e2e FM-001–FM-011, IN-002,
IN-005–IN-008, IN-010, PY-001–PY-015, AC-011–AC-015, PR-001–PR-007. No e2e spec
covers `/webinar` or `/api/webinar`; W1 proposes lines for both.

## Pending (needs the W1 Preview and owner-authorised identities)

Real outcomes of newsletter restoration, assessment access, a test-mode
Book Package purchase with webhook retry, owner downloads, and the POST refusal
paths above; side-by-side screens of 3–5 untouched pages (Production = baseline,
Preview = candidate). The Mailchimp per-address restriction recorded on
11 September must have lifted first.

## Locked for W1 (owner approval of decision sheet A, 1 December 2026)

- **Routes:** `/conversation`, `/conversation/join`,
  `/conversation/calendar.ics`, `/conversation/replay`, `POST
/api/conversation`. Reserved for W2: `/api/conversation/arrival`, `/report`.
  All noindex, outside the sitemap and navigation.
- **Time zone:** `Africa/Johannesburg`, shown as "SAST" (no daylight saving).
- **Tag scheme** (event ID from `src/lib/webinar-campaign/event.ts`; for the 4 December test webinar `webinar-2026-12-04`, seat tag `webinar-2026-12-04-1900`; the toolkit tag was dropped with the toolkit on 1 December):
  - `webinar-YYYY-MM-DD-HHMM` — seat, one per session; starts email 01.
  - `webinar` — standing broad-mail exclusion, added only when the sign-up is
    what puts the person on the list (new or restored); never a trigger.
  - `webinar-YYYY-MM-DD-no-offer` — operator-applied exclusion for reconciled
    buyers whose purchase address differs; never a trigger.
  - `premium` — the existing buyer tag (webhook only); excluded from 08–09.
  - Never reused: `webinar-oct21-1000`, `webinar-oct21-1900`.
- **States:** no start time → 404 everywhere; a set but invalid value → API and
  join refuse with 503, pages show a neutral message, logs name the setting;
  the start must fall on a quarter hour.
- **API statuses:** 404 off · 403 foreign origin · 415 not JSON · 400
  malformed, oversized, invalid or bot field filled · 429 rate-limited · 409
  valid sign-up after its start · 503 not configured · 502 provider failure
  (retry is safe). A success states whether the address can be emailed.
