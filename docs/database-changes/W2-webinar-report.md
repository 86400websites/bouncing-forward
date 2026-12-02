# Database Change Record — W2 webinar report

> One record per database change (template: `docs/templates/SUPABASE-CHANGE-TEMPLATE.md`), kept with the W2 PR. Written 1 December 2026. **Applied to TEST on 1 December 2026 and proven there (see "Applied and verified" and `docs/test-reports/2026-12-01-w2-test-sql-proof.md`); not applied to PROD.** Project refs come from `docs/SUPABASE-MCP-SAFETY.md` §10.

## Change

| Field               | Value                                                                                                                                                                                                  |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Change name         | Webinar report: first-party visit and registration counts for the private campaign report (`/report`)                                                                                                  |
| Migration number    | 003 (next free number: `supabase/sql/` holds 001 and 002)                                                                                                                                              |
| Sprint / PR         | W2 / stacked on W1 (PR #56); W2 PR number recorded in docs/code-reviews/W2-webinar-report-review.md                                                                                                    |
| Supabase project(s) | `hmcojplrqoqhyigvtgyp` (TEST) · `ilnoazendkckzhbuzias` (PROD) — refs only, never keys                                                                                                                  |
| Change class        | Additive / backwards-compatible: new objects only; no existing object changes. The down file is destructive.                                                                                           |
| Data impact         | None on existing data. New data: anonymous visit counts, and one pseudonymous person code per person per campaign. No email, name, URL, referrer, IP address, user agent, device id or payment detail. |
| Recovery source     | Up: not needed. Down: PENDING — the owner names a verified backup/PITR point and the person who would restore it before the down runs. A report reset has no recovery source by design.                |

## What and why

W2 lets a BF operator read, privately, how many people arrived on the campaign page from each platform, how many of them saved a seat, and the conversion, and clear those numbers before the next webinar. The app keeps the numbers in Supabase, so 003 adds two tables, one sequence and five functions to `public`. Nothing that exists is altered: `entitlements`, auth and 001's objects are untouched, and the up file runs no DROP, DELETE or type change.

Destructive by design, and flagged here: `webinar_report_reset()` deletes ONE campaign's rows when the operator confirms the period they saw, and `003_webinar_report.down.sql` drops everything 003 created, data included.

| Object                                                 | Kind                   | What it holds or does                                                                                                                                                                      | Rights                                         |
| ------------------------------------------------------ | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------- |
| `webinar_report_visits`                                | table                  | One row per counted arrival: `stamp` (primary key), `campaign`, `source`, `created_at`                                                                                                     | `service_role`: select, insert, update, delete |
| `webinar_report_people`                                | table                  | One row per person per campaign (primary key `campaign, person_code`): `person_code` (64 hex), `first_source` (never changes), `created_at`, `registered_at` (set once), `stamp`           | `service_role`: select, insert, update, delete |
| `webinar_report_stamp`                                 | sequence               | One ordering for both tables; read by the marker. Never reset or set back                                                                                                                  | `service_role`: usage, select                  |
| `webinar_report_add_visit(text, text)`                 | function (plpgsql)     | Counts one visit                                                                                                                                                                           | `service_role`: execute                        |
| `webinar_report_add_signup(text, text, text, boolean)` | function (plpgsql)     | Records an accepted sign-up: the first one creates the person and fixes `first_source`; the first registration sets `registered_at` once and takes a fresh stamp; a repeat changes nothing | `service_role`: execute                        |
| `webinar_report_marker(text)`                          | function (sql, stable) | The period marker `<latest stamp>.<visits>.<people>.<registered>`; `0.0.0.0` while empty                                                                                                   | `service_role`: execute                        |
| `webinar_report_summary(text)`                         | function (sql, stable) | `{"visits":{…},"registrations":{…},"people":n,"marker":"…"}`, aggregated in SQL                                                                                                            | `service_role`: execute                        |
| `webinar_report_reset(text, text)`                     | function (plpgsql)     | Deletes one campaign's visits and people when the marker still matches; otherwise `{"result":"stale"}`                                                                                     | `service_role`: execute                        |

Constraints: `campaign` must match `^[a-z0-9][a-z0-9-]{0,99}$` (W1's tag rule; the event id `webinar-YYYY-MM-DD` fits); `source` and `first_source` must be one of the eight keys `linkedin`, `instagram`, `facebook`, `whatsapp`, `newsletter`, `meta_ads`, `linkedin_ads`, `other`; `person_code` must match `^[0-9a-f]{64}$`. The app normalises everything before it writes, so the constraints only ever refuse a bug. Indexes: `(campaign, source)` on visits and `(campaign, first_source)` on people.

Registrations are credited to the person's first source, so the same address registering again through another link still counts once, for the first platform. The app always records sign-ups as registrations (one form, owner decision of 1 December 2026). The nullable `registered_at` keeps the schema ready for a sign-up that is not a registration.

## Files

- Up-SQL: `supabase/sql/003_webinar_report.up.sql` (one transaction; runs once)
- Down-SQL: `supabase/sql/003_webinar_report.down.sql` — drops the five functions, both tables (with their indexes, constraints, comments and rights) and the sequence. It reverses the schema only: it restores nothing, and it destroys every collected count for every campaign.
- Access policy changes (RLS/policies) included in the same PR: yes. RLS is enabled on both new tables with no policies (default deny). Every right on the new tables, sequence and functions is revoked from PUBLIC, `anon` and `authenticated`, then `service_role` gets only what the functions use. No existing policy changes.
- Checks for both environments: `supabase/sql/README.md`, "Verifying 003 after apply".
- Full TEST proofs: the W2 SQL proof script (`w2-sql-proofs.sql`, kept with the W2 evidence; blocks P0–P9 below). Results go in `docs/test-reports/`.

## Security check

Tick each box only after the TEST proof named next to it has passed.

- [x] Default-deny preserved: both new tables have RLS on and no policy, and `anon`, `authenticated` and PUBLIC hold no right on any 003 object (TEST, 1 Dec 2026: privilege inventory + 22 denial probes, all refused with 42501).
- [ ] Writes are owner-scoped. These rows belong to no user, so the rule here is "server only": the server chooses the campaign (`CAMPAIGN.id`), never the browser; the browser sends only a source key, and the server makes the person code (code review of `arrival.ts` and `report-hook.ts`; proofs P2, P3).
- [ ] No anonymous read/write path added unintentionally. Two intentional public causes of a write, both through the server: `POST /api/conversation/arrival` (same-origin, rate-limited, fail-closed; adds at most one visit row) and an accepted W1 sign-up (adds or updates one person row). No database right was given to `anon` or `authenticated` (proofs P2, P1.9).
- [x] Privileged functions: none of the five is privileged (TEST, 1 Dec 2026: all five SECURITY INVOKER with `search_path=""`; EXECUTE true for `service_role` only). All are SECURITY INVOKER, with `search_path = ''` and qualified names. They return only void, a marker, aggregate counts or a reset result, never a row or a person code. EXECUTE is revoked from PUBLIC, `anon` and `authenticated` and granted to `service_role` only (proofs P1.5, P1.7, P1.9).
- [x] No secret, key or connection string in the SQL, the PR or this record (checked by reading: the files name settings and project refs only).

## Access: the server only (`report-store.ts`)

- Only `src/lib/webinar-campaign/report-store.ts` (server-only, W2) calls these functions: `POST {NEXT_PUBLIC_SUPABASE_URL}/rest/v1/rpc/<function>`, with `SUPABASE_SECRET_KEY` as `apikey` and `Authorization: Bearer`, `redirect: "error"`, `cache: "no-store"` and a timeout. PostgREST runs each call as `service_role`, in its own transaction. `service_role` bypasses RLS (Supabase default); every other role is refused.
- Callers: `add_visit` from the arrival endpoint; `add_signup` from the hook after an accepted W1 sign-up; `summary` from `/report` and `/report/start-again`; `reset` from `POST /report/reset`. `marker` is used inside `summary` and `reset` only.
- It is a plain `fetch`, not a Supabase client. `src/lib/supabase/admin.ts` (the Stripe webhook's admin client) and `src/lib/auth/entitlements.ts` stay unchanged and never call it, and the report never reads `entitlements` or auth.
- Review check: `grep -rn "webinar_report_" src` matches `report-store.ts` only.
- `NEXT_PUBLIC_SUPABASE_URL` is public by design (the project address). `SUPABASE_SECRET_KEY` is server-only and must never get a `NEXT_PUBLIC_` name.

## Deployment order

1. Independent review of this record, both SQL files and the proof script.
2. **TEST**, with the owner's approval: apply `003_webinar_report.up.sql` in the TEST project's SQL Editor as `postgres` (the whole file, one run). Then run README "Verifying 003" and the TEST proofs P0–P8, and record the results below.
3. **Preview** against the TEST store: W2's Preview checks.
4. **PROD**, before activation: a human applies the same file in the PROD project's SQL Editor, then runs only the README's denial probes and read-only checks. Never the `service_role` block or the proofs: they write.
5. Only then does the owner set the Production report settings (`BF_REPORT_SECRET`, `BF_REPORT_PASSWORD`, and last `BF_REPORT_COLLECT=on`) and redeploy.

The schema goes in before the code that depends on it is switched on. The W2 code itself may ship before 003 exists on PROD: with `BF_REPORT_COLLECT` off nothing writes, and without the report settings `/report` stays switched off. If collection were on without the schema, every write would fail closed (arrivals answer 503; the sign-up hook gives up within its budget; W1's answer is unchanged), and the report would show its load-failed state.

## Role-denial probes

The exact probes are in `supabase/sql/README.md` ("Verifying 003 after apply"), one transaction per line: `begin; set local role anon; …; rollback;`.

| Role                    | Tables (select, insert, update, delete)    | Functions (all five)       | Sequence (`nextval`)       |
| ----------------------- | ------------------------------------------ | -------------------------- | -------------------------- |
| `anon`, `authenticated` | ERROR 42501 permission denied for table    | ERROR 42501 … for function | ERROR 42501 … for sequence |
| `service_role`          | allowed (no TRUNCATE, REFERENCES, TRIGGER) | allowed                    | allowed (usage, select)    |
| PUBLIC                  | no right                                   | no right                   | no right                   |

## Applied and verified

| Environment | Date       | Applied by                                                         | Verified how                                                                                                                                                                                                                                                                                                |
| ----------- | ---------- | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TEST        | 1 Dec 2026 | The owner, TEST SQL Editor, as `postgres` (whole up file, one run) | Read-only privilege inventory and a 37-check self-rolling-back proof through the `supabase-dev` MCP (TEST ref only): 37 PASS, 0 FAIL; a committed-visit stale-refusal check; proof rows removed (both tables back to 0 rows, `entitlements` unchanged). `docs/test-reports/2026-12-01-w2-test-sql-proof.md` |
| PROD        | PENDING    | PENDING — a human runs production by hand                          | README denial probes and read-only checks only; then confirm the policies on `entitlements` are as before                                                                                                                                                                                                   |

Never do this: never apply to production first, never let an AI agent write to production through any channel, and never apply to PROD before TEST is verified.

## TEST proofs

**Done on 1 December 2026** with the compact proof in `docs/test-reports/2026-12-01-w2-test-sql-proof.md`. **On 2 December 2026** (19:25 UTC, after the independent review), the stored bodies were matched to the reviewed blob (5 of 5, line endings aside), and P9 ran in a rolled-back form: TEST was unchanged afterwards (the proof's addendum). The 1 December proof covers P1 (privilege inventory), P2 (22 denial probes), P3 (`service_role` works, TRUNCATE refused), P4, P5, P6, P7 (single-session) and P8. Not demonstrated: the optional two-session lock proofs of P7 (the MCP serialises calls, so two transactions could not overlap; the waiting rests on PostgreSQL's documented advisory-lock semantics) and P9 (no rollback rehearsal). The full block-by-block script described below remains available for a deeper run.

Run on TEST only, as `postgres`, one block at a time. Each block names its proof and its expected result. All data is disposable (`w2-proof-*` campaigns), and block P8 removes it.

| Block | Proves                                                                                                                                                                                                                                                                                                                                                                |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P0    | The right project and server (PostgreSQL 17); no proof rows yet; a note of any other rows                                                                                                                                                                                                                                                                             |
| P1    | Inventory: objects, columns, constraints, indexes, functions (invoker, empty `search_path`, volatility, comments), RLS on with no policy, every grantee, a `has_*_privilege` matrix for `anon`, `authenticated`, `service_role` and PUBLIC, and nothing else in `public` changed                                                                                      |
| P2    | `anon` and `authenticated` refused: select, insert, update and delete on both tables, each of the five functions, `nextval` (28 probes)                                                                                                                                                                                                                               |
| P3    | `service_role` can call every function and use exactly its table and sequence rights (rolled back); TRUNCATE refused                                                                                                                                                                                                                                                  |
| P4    | Data oracle (`w2-proof-a`): an Instagram visit, a LinkedIn visit, and the same person registering first via Instagram, then via LinkedIn → visits Instagram 1, LinkedIn 1; registrations Instagram 1; people 1. A further repeat leaves even the marker unchanged                                                                                                     |
| P5    | Beyond the API row cap (`w2-proof-b`): 1,500 visits and 1,200 registrations come back exactly, in one value                                                                                                                                                                                                                                                           |
| P6    | Allowed values (`w2-proof-d`): all eight keys accepted (all eight rows come back); an unknown, raw or wrong-case source, a bad campaign id and a bad person code are refused by the constraints                                                                                                                                                                       |
| P7    | Reset (`w2-proof-c`): malformed input refused; the empty-period marker refused after an arrival; a stale marker refused with rows intact; the matching marker clears `w2-proof-c` only; a repeat submit refused; the next registration credited afresh. Optional two-tab proofs (`w2-proof-e`): a reset waits for an in-flight writer, and a writer waits for a reset |
| P8    | Cleanup deletes only `w2-proof-%` rows; other campaigns untouched                                                                                                                                                                                                                                                                                                     |
| P9    | Optional, owner-approved rollback rehearsal: down, check that nothing is left, up again, inventory again                                                                                                                                                                                                                                                              |

## Concurrency and the period marker

- **One ordering.** The sequence stamps every visit and person row; setting `registered_at` takes a fresh stamp. Stamps are never reused, so rows written after a reset always carry higher stamps than any row before it.
- **The marker.** It is `<latest stamp>.<visits>.<people>.<registered>` for one campaign. Within a period every change raises a count; across periods the latest stamp differs. So a marker shown on an earlier page stops matching as soon as anything arrives, or once the period has been reset. `0.0.0.0` (an empty period) can only ever match an empty period, so it can never delete a row.
- **The lock.** Writers take a shared transaction-level advisory lock on `(830411, hashtext(campaign))`; reset takes the exclusive one. A reset therefore waits until every in-flight writer of that campaign has committed, then recomputes the marker with a fresh snapshot, compares it, and deletes both tables' rows for that campaign in the same transaction, while new writers wait until it commits. Their rows then belong to the new period. Writers never wait for each other. Two campaigns whose hashes collide only share waiting, never data.
- **One snapshot for the report.** `summary` is one statement, so the counts and the marker it returns always describe the same data.
- **Waiting.** No lock timeout is set: a writer or a reset waits as long as a conflicting transaction lasts, in practice milliseconds. The app's own timeouts bound what a visitor or the operator waits for; the database call itself keeps waiting until the conflicting transaction ends.

## Rollback plan

1. Stop writers: in that environment, set `BF_REPORT_COLLECT` to anything but `on` (or delete it) and redeploy. A changed setting does nothing until the redeploy. To close the report too, delete `BF_REPORT_PASSWORD` and redeploy. Record who authorised it.
2. Retreat the code if needed: revert W2, or promote the last W1 deployment. W1 never touches 003's objects, so the schema can stay. Verify the W1 sign-up and the joining link still work.
3. Prefer keeping the additive schema and forward-fixing: the tables are inert when nothing calls them.
4. Run the down file only as a separately approved recovery: after writers have stopped, a backup is verified, the report's numbers are kept (the aggregate export in the down file's header) and the down has been rehearsed on TEST (P9). It destroys every campaign's counts.
5. Verify the schema (README checks, or P9's "nothing left" check after a down), W1's flows and Premium access. Record what was and was not restored.

Order matters: the schema deploys before the code that depends on it; on rollback, the code normally retreats first. **Host rollback does not restore the database, and down-SQL does not restore lost data.**

Never do this: never run a destructive down migration merely because a file exists, and never describe a rollback as complete until both schema and data impact have been verified.

## Recovery limits

- An app rollback never rolls the database back. The tables and their counts stay, unused, until someone resets or drops them.
- A report reset is permanent: a hard delete, with no soft delete and no undo. The confirmation page asks the operator to take a screenshot first, and that screenshot is the record. Only a backup taken before the reset could bring the rows back. Restoring a whole-project backup also rewinds every other table (`entitlements` included), so in practice a reset is final.
- The down file destroys the counts of every campaign. The same restore caveat applies.
- Rotating `BF_REPORT_SECRET` changes every new person code. Someone who signed up before the rotation and signs up again after it counts as a new person, credited to their new source; existing rows are not rewritten. Rotating the secret or `BF_REPORT_PASSWORD` also ends every report session.
- Never reset the sequence or set it back (`setval`, `alter sequence … restart`): the marker relies on stamps never repeating. Gaps in it (refused or repeated sign-ups) are harmless.

## Backup and retention

- **Classification.** Visits are not personal data (campaign, source key, time). People rows are pseudonymous personal data: a person code links to an email only through the server's key, but with that key anyone can test whether a given address signed up. Keep `BF_REPORT_SECRET` server-only; if it leaks, rotate it (which restarts de-duplication).
- **Retention.** There is no automatic expiry. Rows are kept per campaign, visits and person codes alike, until the operator uses "Start again" for that campaign. `/report` and its reset only ever reach the current campaign, `CAMPAIGN.id` (the event ID in `src/lib/webinar-campaign/event.ts`). Once a campaign's registration has closed nothing new is written for it (arrivals and sign-ups answer `closed`), so a reset after the webinar leaves that campaign empty.
- **Operating rule: clear before the event ID changes.** Before preparing a NEW webinar (changing the event ID), open `/report`, take a screenshot of the numbers, and use "Start again" while the old event is still current: "Start again for a new webinar", tick "Yes, delete these numbers", retype the report password, then "Delete and start again". So no old webinar's rows are kept. The rule is the first step of the `/webinar` skill's "new" mode (`.claude/skills/webinar/SKILL.md`) and is in the runbook (`docs/WEBINAR-CAMPAIGN.md` §21.7). If it is missed, `/report` can no longer reach the old webinar's rows: removing them then needs a separately approved manual change by a human in that project's SQL Editor, and the down file remains the last resort (it destroys every campaign's counts).
- **Privacy page.** `/privacy` (`src/app/privacy/page.tsx`, "Last updated: 2 December 2026") now carries the owner-approved webinar and report wording. "How people find our webinars" says each visit is counted with the platform the link came from, and a saved seat is recorded "under a scrambled code instead of your email address"; Supabase is listed as storing "our webinar counts"; the retention list says "Webinar sign-ups: until you unsubscribe." and "Webinar visit counts: until we clear them before a new webinar." The operating rule above is what keeps that last line true. Unsubscribing from Mailchimp does not remove a person code: person codes go with the counts at the next "Start again". PENDING owner decision, raised in the independent review: whether the retention list should also name the scrambled sign-up records.
- **Backups.** The tables are part of the project's normal Supabase backups, whatever the plan provides (daily backups or PITR). PENDING: the owner confirms which applies to each project before the down or any recovery relies on it.
- **Size.** Tens of bytes per visit row; a few thousand rows per webinar.
- **Security Advisor.** Supabase's advisor will list `rls_enabled_no_policy` (INFO) for both tables. That is intended: `service_role` bypasses RLS, and no other role has a right.

---

Next step → record the change in `docs/PROJECT-STATUS.md` (migration number + verified dates) in the same branch.
