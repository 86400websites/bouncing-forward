# TEST proof — SQL 004 (W3 Webinar Manager), 2 December 2026

**Result: PASS.** The current `supabase/sql/004_webinar_manager.up.sql` is applied to the TEST project and every check below passed: 73 of 73 behaviour checks, the read-only inventory, and an exact match of every stored function body with the file. Nothing was left behind: after the proofs, TEST holds 0 webinars and no current webinar.

- **Project:** TEST (`hmcojplrqoqhyigvtgyp`), through the `supabase-dev` MCP, connected as `postgres`. Production was not touched (the production MCP is read-only, and production SQL is the owner's step).
- **First apply:** 2 Dec 2026 ~15:30 IST, at W3 head c118fa2 plus the draft column's comment update. 56 checks passed.
- **Refresh, 2 Dec 2026 18:33 UTC.** This followed the independent review (Codex, round 2, finding 5), which made two changes:
  - `webinar_manager_mark_prepared` now takes the revision the owner's page read. Its signature is `(text, bigint)` and it answers `marked`, `stale` or `missing`.
  - `webinar_manager_save` refuses another start time once Mailchimp was prepared (`locked`).
- **How the refresh ran:** TEST held 0 webinars and no current webinar, so the refresh destroyed nothing. One transaction ran the committed down file, which drops the old `mark_prepared(text)`, then the whole new up file.
  - The `--` notes outside function bodies were left out, because the database never stores them.
  - Every statement, every function body (its notes included) and every `comment on` text is the file's.
- **Rollback rehearsal, 18:34 UTC:** one transaction ran the new down file, which drops `mark_prepared(text, bigint)`, then the whole up file again. Net effect: unchanged. Afterwards the inventory was checked again (bodies, rights matrix, RLS, current row), with the same results.
- **Before:** 003's objects present (W2, applied 1 Dec), and 004's objects from the first apply, holding 0 webinars.

## 1. Read-only inventory (also safe on PROD)

| Check                                                                 | Expected                                                    | Result       |
| --------------------------------------------------------------------- | ----------------------------------------------------------- | ------------ |
| Tables `webinar_manager_events`, `webinar_manager_current`            | 2                                                           | 2            |
| RLS on both, policies                                                 | on, 0                                                       | on, 0        |
| `webinar_manager_*` functions                                         | 8, with `mark_prepared(text, bigint)` returning `jsonb`     | 8, same      |
| Each function body, MD5, against the file's body (LF)                 | equal                                                       | 8 of 8 equal |
| All SECURITY INVOKER                                                  | true                                                        | true         |
| All `search_path=""`                                                  | true                                                        | true         |
| `has_*_privilege` matrix for `anon`, `authenticated`, PUBLIC (README) | no rows                                                     | 0 rows       |
| `service_role` table rights                                           | webinars: SELECT, INSERT, UPDATE; current: SELECT, UPDATE   | same         |
| EXECUTE grantees                                                      | `service_role` (plus the owner role `postgres`)             | same         |
| The current row                                                       | one row, `singleton = true`, switched off (`event_id` null) | same         |

## 2. Behaviour proofs (one self-rolling-back block, 73 checks)

Each statement ran in its own subtransaction under `set local role …` and was rolled back, whatever its outcome. Each check compared its own result with the expected value: A 32/32, B 4/4, C 27/27, D 9/9, E 1/1 — all PASS.

**A. `anon` and `authenticated` refused (32 of 32, all 42501):** select, insert, update and delete on both tables, and each of the eight functions (`mark_prepared` with its new revision argument), for both roles.

**B. `service_role` limits (4 of 4 refused, 42501):** `delete from webinar_manager_events`, `truncate webinar_manager_events`, `insert into webinar_manager_current`, `delete from webinar_manager_current`.

**C. `service_role` flow (README, plus the prepare lock), then rolled back (27 of 27):**

| Step                                                       | Expected                                  | Result |
| ---------------------------------------------------------- | ----------------------------------------- | ------ |
| create `webinar-2099-01-07` at 08:00                       | `{"result": "created", "revision": 1}`    | same   |
| create it again                                            | `{"result": "exists"}`                    | same   |
| save at revision 1                                         | `{"result": "saved", "revision": 2}`      | same   |
| save at revision 1 again                                   | `{"result": "stale"}`                     | same   |
| save an unknown webinar                                    | `{"result": "missing"}`                   | same   |
| publish at revision 1                                      | `{"result": "stale"}`                     | same   |
| publish at revision 2                                      | `{"result": "published"}`                 | same   |
| publish an unknown webinar                                 | `{"result": "missing"}`                   | same   |
| live webinar                                               | `webinar-2099-01-07`                      | same   |
| mark prepared at revision 1 (a stale page)                 | `{"result": "stale"}`                     | same   |
| `prepared_at` after the stale mark                         | null (nothing locked)                     | null   |
| mark prepared at revision 2                                | `{"result": "marked"}`                    | same   |
| `prepared_at` set                                          | true                                      | true   |
| mark prepared at revision 2 again                          | `{"result": "marked"}`                    | same   |
| `prepared_at` kept (set once)                              | true                                      | true   |
| mark an unknown webinar                                    | `{"result": "missing"}`                   | same   |
| save at revision 2 with 09:00 (a page read before prepare) | `{"result": "locked"}`                    | same   |
| after that refusal: revision, start time                   | 2, 08:00 (nothing changed)                | same   |
| save at revision 2 without a start time                    | `{"result": "locked"}`                    | same   |
| save at revision 2, same 08:00, new words                  | `{"result": "saved", "revision": 3}`      | same   |
| stored: words, start time, revision                        | the new words, 08:00, 3                   | same   |
| mark prepared at revision 2 (now stale)                    | `{"result": "stale"}`                     | same   |
| mark prepared at revision 3                                | `{"result": "marked"}`                    | same   |
| `prepared_at` still the first                              | true                                      | true   |
| list                                                       | the webinar, published, current, prepared | same   |
| switch off, then live                                      | null                                      | null   |
| get an unknown webinar                                     | null                                      | null   |

**D. Refusals the table and functions enforce (9 of 9):**

| Attempt (as `service_role`)        | Expected                                   | Result |
| ---------------------------------- | ------------------------------------------ | ------ |
| a draft whose date is not the id's | 23514 `webinar_manager_events_draft_check` | 23514  |
| a draft without a date             | 23514                                      | 23514  |
| a malformed event id               | 22023                                      | 22023  |
| a draft that is not a JSON object  | 22023                                      | 22023  |
| a draft over 64 KB                 | 23514 (size check)                         | 23514  |
| save at revision 0                 | 22023                                      | 22023  |
| mark prepared at revision 0        | 22023                                      | 22023  |
| mark prepared without a revision   | 22023                                      | 22023  |
| mark prepared with a malformed id  | 22023                                      | 22023  |

**E. After the block:** `webinar_manager_events` 0 rows; current webinar null. The proof's temporary results table was dropped.

## Not demonstrated

- **Two overlapping transactions.** The MCP runs one call at a time. The behaviour rests on single-row updates whose conditions PostgreSQL checks again on the row as it is, once the first writer commits:
  - a second save at the same revision finds the revision changed (`stale`);
  - a save racing a prepare finds `prepared_at` set and the start time different (`locked`);
  - a prepare racing a save finds the revision changed (`stale`).

  Proof C shows each answer in sequence. The unit tests drive the app through both orders (`tests/unit/webinar-manager.test.mjs`, W3 §3f).

- **PROD:** not applied. That is the owner's step; afterwards, only the README's denial probes and read-only checks run there.
