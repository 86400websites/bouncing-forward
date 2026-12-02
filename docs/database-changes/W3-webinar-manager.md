# Database Change Record — W3 Webinar Manager

> One record per database change (template: `docs/templates/SUPABASE-CHANGE-TEMPLATE.md`), kept with the W3 PR. Written 2 December 2026. **Applied to TEST on 2 December 2026 and proven there; refreshed there the same day after the independent review's finding 5 (prepare bound to the revision, the start-time lock in the database), with the down file rehearsed (see "Applied and verified" and `docs/test-reports/2026-12-02-w3-test-sql-proof.md`); not applied to PROD.** Project refs come from `docs/SUPABASE-MCP-SAFETY.md` §10.

## Change

| Field               | Value                                                                                                                                                                                                                     |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Change name         | Webinar Manager: each webinar's draft and published copy, and which webinar is live, for the private manager page (`/report/webinar`)                                                                                     |
| Migration number    | 004 (next free number: `supabase/sql/` holds 001, 002 and W2's 003)                                                                                                                                                       |
| Sprint / PR         | W3 / stacked on W2 (PR #58), which is stacked on W1 (PR #56); W3 PR number recorded in docs/code-reviews/W3-webinar-manager-review.md                                                                                     |
| Supabase project(s) | `hmcojplrqoqhyigvtgyp` (TEST) · `ilnoazendkckzhbuzias` (PROD) — refs only, never keys                                                                                                                                     |
| Change class        | Additive / backwards-compatible: new objects only; no existing object changes. The down file is destructive.                                                                                                              |
| Data impact         | None on existing data. New data: webinar settings and words (date, time, length, Zoom and replay links, offer end and promo code, the owner's own send times for emails 02, 05, 06 and 07). No personal data of any kind. |
| Recovery source     | Up: not needed. Down: PENDING — the owner names a verified backup/PITR point and the person who would restore it before the down runs. The webinars can also be kept as the export query in the down file's header.       |

## What and why

W3 lets the owner run every webinar from one private page instead of code changes and redeploys: the details and the NEW page and offer words each time, a preview, publishing (the owner's approval), starting the next webinar, clearing an earlier webinar's report numbers, and Mailchimp for emails 02–07. The site must read the live webinar from somewhere the page can write, so 004 adds two tables and eight functions to `public`. Nothing that exists is altered: `entitlements`, auth, 001's and 003's objects are untouched, and the up file runs no DROP, DELETE or type change.

The site reads these objects only in manager mode (`BF_WEBINAR_MANAGER=on`). In classic mode (the setting off or absent) W1 and W2 behave exactly as before and never touch 004.

| Object                                        | Kind                   | What it holds or does                                                                                                                                                                        | Rights                                 |
| --------------------------------------------- | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| `webinar_manager_events`                      | table                  | One row per webinar, keyed `event_id` (`webinar-YYYY-MM-DD`): `draft`, `published` (null until the first publish), `revision`, `prepared_at`, `published_at`                                 | `service_role`: select, insert, update |
| `webinar_manager_current`                     | table                  | Exactly one row (`singleton = true`): the live webinar's `event_id`, or null when the webinar pages are switched off                                                                         | `service_role`: select, update         |
| `webinar_manager_live()`                      | function (sql, stable) | The live webinar's `{"event_id","published","published_at"}`, or null                                                                                                                        | `service_role`: execute                |
| `webinar_manager_get(text)`                   | function (sql, stable) | One webinar's whole row as JSON, or null                                                                                                                                                     | `service_role`: execute                |
| `webinar_manager_list()`                      | function (sql, stable) | The newest 50 webinars, newest first, without their words: `event_id`, `has_published`, `prepared_at`, `published_at`, `updated_at`, `current`                                               | `service_role`: execute                |
| `webinar_manager_create(text, jsonb)`         | function (plpgsql)     | A new webinar's first draft at revision 1, or `{"result":"exists"}` and nothing changes                                                                                                      | `service_role`: execute                |
| `webinar_manager_save(text, jsonb, bigint)`   | function (plpgsql)     | Replaces the draft only at the revision the owner's page showed (then revision + 1) and, once Mailchimp was prepared, only with the same start time: `saved`, `stale`, `locked` or `missing` | `service_role`: execute                |
| `webinar_manager_publish(text, bigint)`       | function (plpgsql)     | Copies the draft at that revision to the published copy and makes the webinar current, in one transaction: `published`, `stale` or `missing`                                                 | `service_role`: execute                |
| `webinar_manager_mark_prepared(text, bigint)` | function (plpgsql)     | Sets `prepared_at` once, only at the revision the owner's page read (Mailchimp is prepared from that draft; from then on the start time is locked): `marked`, `stale` or `missing`           | `service_role`: execute                |
| `webinar_manager_switch_off()`                | function (plpgsql)     | No current webinar: the webinar pages go dormant (404). Never deletes a webinar                                                                                                              | `service_role`: execute                |

Constraints: `event_id` must match `^webinar-[0-9]{4}-[0-9]{2}-[0-9]{2}$`; the draft (and the published copy) must be a JSON object carrying that same date, so a webinar can never move to another day under its old id; each is at most 64 KB; `revision >= 1`; `published` and `published_at` are set together. `webinar_manager_current.event_id` references a webinar. The app checks every draft (`src/lib/webinar-campaign/manager-model.ts`) before it is stored and again whenever it is read, so the constraints only ever refuse a bug.

## Files

- Up-SQL: `supabase/sql/004_webinar_manager.up.sql` (one transaction; runs once; a second run fails on the existing objects and changes nothing)
- Down-SQL: `supabase/sql/004_webinar_manager.down.sql` — drops the eight functions and both tables. It reverses the schema only: it restores nothing, and it destroys every draft and published webinar. Its header lists the four conditions that must all hold first, and the export query that keeps the webinars.
- Access policy changes (RLS/policies) included in the same PR: yes. RLS is enabled on both new tables with no policies (default deny). Every right on the new tables and functions is revoked from PUBLIC, `anon` and `authenticated` (and, for the tables, from `service_role` too), then `service_role` gets only what the functions use. Nothing ever deletes a row. No existing policy changes.
- Checks for both environments: `supabase/sql/README.md`, "Verifying 004 after apply".
- TEST proofs: `docs/test-reports/2026-12-02-w3-test-sql-proof.md`.

## Security check

Tick each box only after the TEST proof named next to it has passed.

- [x] Default-deny preserved: both new tables have RLS on and no policy, and `anon`, `authenticated` and PUBLIC hold no right on any 004 object (TEST, 2 Dec 2026: `has_*_privilege` matrix empty; 32 denial probes, all refused with 42501).
- [x] Writes are server-only. These rows belong to no user: only the manager page's server actions write, after the report session is checked server-side (code: `src/app/report/webinar/actions.ts` → `manager.ts` → `manager-store.ts`). `service_role` cannot delete or truncate either table or add a second "current" row (TEST: refused with 42501).
- [x] No anonymous read/write path added. Public pages read the live webinar only through the server (`event-source.ts` → `webinar_manager_live()`); no right was given to `anon` or `authenticated`.
- [x] Privileged functions: none of the eight is privileged (TEST: all SECURITY INVOKER with `search_path=""`; EXECUTE held by `service_role` and the owner role only). They return only the webinar JSON, a result word or nothing.
- [x] No secret, key or connection string in the SQL, the PR or this record (checked by reading: the files name settings and project refs only). The Zoom joining link inside the JSON may carry the meeting passcode: it is server-only, like `BF_WEBINAR_ZOOM_URL`, and never reaches a browser (the public pages hand out BF's own `/conversation/join` link).

## Access: the server only (`manager-store.ts`)

- Only `src/lib/webinar-campaign/manager-store.ts` (server-only, W3) calls these functions: `POST {NEXT_PUBLIC_SUPABASE_URL}/rest/v1/rpc/<function>`, with `SUPABASE_SECRET_KEY` as `apikey` and `Authorization: Bearer`, `redirect: "error"`, `cache: "no-store"` and one deadline per call (2 s for the live read, 5 s otherwise). PostgREST runs each call as `service_role`, in its own transaction.
- Callers: `webinar_manager_live()` from `event-source.ts` for every webinar route in manager mode (a 30-second cache per server, and the last good answer kept for up to 10 minutes if the store fails); everything else from the manager page (`manager.ts`), behind the report password session.
- It is a plain `fetch`, not a Supabase client. `src/lib/supabase/admin.ts` and `src/lib/auth/entitlements.ts` stay unchanged and never call it.
- Review check: `grep -rln "webinar_manager_" src` matches `manager-store.ts` only.
- `NEXT_PUBLIC_SUPABASE_URL` is public by design (the project address). `SUPABASE_SECRET_KEY` is server-only and must never get a `NEXT_PUBLIC_` name.

## Concurrency: revisions

- **Save** names the revision the owner's page showed and writes only while it still matches (then revision + 1). Two open pages can never overwrite each other's words unseen: the second save answers `stale`, and the page asks the owner to reload.
- **Publish** names the revision too, so only the draft the owner previewed goes live. It copies the draft and makes the webinar current in one transaction; publishing does not change the revision.
- **Prepare** names the revision as well. `webinar_manager_mark_prepared` stamps `prepared_at` only while the draft is still the one the owner's page read, before anything is sent to Mailchimp. A save from another tab that lands in between is never locked in unseen: the answer is `stale`, the app sends nothing to Mailchimp, and the page asks the owner to reload. Marking never changes the revision.
- **The start-time lock holds in the database.** Once `prepared_at` is set, `webinar_manager_save` refuses a draft with another start time (`locked`; nothing changes), in the same statement as the revision check. A page read before another tab prepared therefore cannot move the start time, whatever order the two requests arrive in, so the seat tag and segments Mailchimp was prepared with stay right. The words and every other setting still save. (The date cannot change under an id at all: the table's check refuses it.)
- **One live webinar.** `webinar_manager_current` has exactly one row; publish sets it, switch-off clears it. Nothing ever deletes a webinar, so the reference can never dangle.

## Deployment order

1. Independent review of this record, both SQL files and the proofs.
2. **TEST**, with the owner's approval: apply `004_webinar_manager.up.sql` (the whole file, one run), then run README "Verifying 004" and the proofs. **Done 2 Dec 2026** (below).
3. **Preview** against the TEST store, with `BF_WEBINAR_MANAGER=on` in the Preview settings: the manager page and the webinar pages read TEST.
4. **PROD**, before manager mode is switched on there: a human applies the same file in the PROD project's SQL Editor, then runs only the README's denial probes and read-only checks. Never the `service_role` block: it writes.
5. Only then does the owner set `BF_WEBINAR_MANAGER=on` in Production and redeploy.

The schema goes in before the code that depends on it is switched on. The W3 code may ship before 004 exists on PROD: in classic mode nothing reads 004. If manager mode were switched on without the schema, every webinar page would answer "not available" and the manager page would show that the store cannot be read: nothing would fall back to the classic settings, by design.

## Role-denial probes

The exact probes are in `supabase/sql/README.md` ("Verifying 004 after apply"), one transaction per line: `begin; set local role anon; …; rollback;`.

| Role                    | Tables (select, insert, update, delete)                                                 | Functions (all eight)      |
| ----------------------- | --------------------------------------------------------------------------------------- | -------------------------- |
| `anon`, `authenticated` | ERROR 42501 permission denied for table                                                 | ERROR 42501 … for function |
| `service_role`          | webinars: select, insert, update; current: select, update (no delete, truncate, insert) | allowed                    |
| PUBLIC                  | no right                                                                                | no right                   |

## Applied and verified

| Environment | Date       | Applied by                                                                                                    | Verified how                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ----------- | ---------- | ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TEST        | 2 Dec 2026 | The builder, through the `supabase-dev` MCP (TEST ref only, owner-authorised), as `postgres`, one transaction | First apply: inventory and a 56-check proof, all PASS. Refreshed 18:33 UTC with the current file (0 webinars, so nothing lost: the committed down, then the new up, one transaction), then the new down rehearsed (down and up again, one transaction). Read-only inventory (objects, RLS, grants, invoker, empty `search_path`, the current row, each function body's MD5 equal to the file's) and a 73-check self-rolling-back proof: 73 PASS, 0 FAIL; afterwards 0 webinars and no current webinar. `docs/test-reports/2026-12-02-w3-test-sql-proof.md` |
| PROD        | PENDING    | PENDING — a human runs production by hand                                                                     | README denial probes and read-only checks only; then confirm the policies on `entitlements` are as before                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

Never do this: never apply to production first, never let an AI agent write to production through any channel, and never apply to PROD before TEST is verified.

## Rollback plan

1. Leave manager mode: in that environment, set `BF_WEBINAR_MANAGER` to anything but `on` (or delete it) and redeploy. The site goes back to the classic settings (`BF_WEBINAR_*` and `event.ts`), which must hold the webinar you want live. Record who authorised it.
2. Retreat the code if needed: revert W3, or promote the last W2 deployment. W1 and W2 never touch 004's objects, so the schema can stay.
3. Prefer keeping the additive schema and forward-fixing: the tables are inert when nothing calls them.
4. Run the down file only as a separately approved recovery, when all four conditions in its header hold (owner approval; manager mode off everywhere; a backup taken after that, verified, plus the export; rehearsed on TEST).
5. Verify the schema (README checks, or that nothing is left after a down), the webinar pages in classic mode and Premium access. Record what was and was not restored.

Order matters: the schema deploys before the code that depends on it; on rollback, the code normally retreats first. **Host rollback does not restore the database, and down-SQL does not restore lost data.**

## Recovery limits

- An app rollback never rolls the database back. The webinars stay, unused, until someone drops them.
- The down file destroys every webinar the manager holds. Restoring a whole-project backup also rewinds every other table (`entitlements` and 003's counts included).
- Publishing replaces the published copy: the previous published words of that webinar are not kept. The owner's preview before publishing is the check.

## Backup and retention

- **Classification.** No personal data: webinar settings and words only. The Zoom joining link (it may carry the passcode) is a server-only secret-like value; treat an export of the table like a server secret.
- **Retention.** Webinars are kept indefinitely (a few KB each, one per webinar); the list shows the newest 50.
- **Backups.** Part of the project's normal Supabase backups. PENDING: the owner confirms which applies to each project before the down or any recovery relies on it.
- **Security Advisor.** Supabase's advisor will list `rls_enabled_no_policy` (INFO) for both tables. That is intended: `service_role` bypasses RLS, and no other role has a right.

---

Next step → record the change in `docs/PROJECT-STATUS.md` (migration number + verified dates) in the same branch.
