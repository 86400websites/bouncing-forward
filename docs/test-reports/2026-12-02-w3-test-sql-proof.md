# TEST proof — SQL 004 (W3 Webinar Manager), 2 December 2026

**Result: PASS.** 004 was applied to the TEST project and every check below passed. Nothing was left behind: after the proofs, TEST holds 0 webinars and no current webinar, exactly as after the apply.

- **Project:** TEST (`hmcojplrqoqhyigvtgyp`), through the `supabase-dev` MCP, connected as `postgres`. Production was not touched (the production MCP is read-only, and production SQL is the owner's step).
- **Applied:** `supabase/sql/004_webinar_manager.up.sql` at W3 head c118fa2 plus the comment update in the same file (the draft column's comment names the owner's send times for emails 02, 05, 06 and 07), as one transaction, 2 Dec 2026 ~15:30 IST. The `--` notes were left out (the database never stores them); every statement, `comment on` text included, is the file's.
- **Before:** 003's objects present (W2, applied 1 Dec); no `webinar_manager_*` object.

## 1. Read-only inventory (also safe on PROD)

| Check                                                                 | Expected                                                    | Result |
| --------------------------------------------------------------------- | ----------------------------------------------------------- | ------ |
| Tables `webinar_manager_events`, `webinar_manager_current`            | 2                                                           | 2      |
| RLS on both, policies                                                 | on, 0                                                       | on, 0  |
| `webinar_manager_*` functions                                         | 8                                                           | 8      |
| All SECURITY INVOKER                                                  | true                                                        | true   |
| All `search_path=""`                                                  | true                                                        | true   |
| `has_*_privilege` matrix for `anon`, `authenticated`, PUBLIC (README) | no rows                                                     | 0 rows |
| `service_role` table rights                                           | webinars: SELECT, INSERT, UPDATE; current: SELECT, UPDATE   | same   |
| EXECUTE grantees                                                      | `service_role` (plus the owner role `postgres`)             | same   |
| The current row                                                       | one row, `singleton = true`, switched off (`event_id` null) | same   |

## 2. Behaviour proofs (one self-rolling-back block, 56 checks)

Each statement ran in its own subtransaction under `set local role …` and was rolled back, whatever its outcome.

**A. `anon` and `authenticated` refused (32 of 32, all 42501):** select, insert, update and delete on both tables, and each of the eight functions, for both roles.

**B. `service_role` limits (4 of 4 refused, 42501):** `delete from webinar_manager_events`, `truncate webinar_manager_events`, `insert into webinar_manager_current`, `delete from webinar_manager_current`.

**C. `service_role` flow (README), then rolled back:**

| Step                        | Expected                               | Result                                           |
| --------------------------- | -------------------------------------- | ------------------------------------------------ |
| create `webinar-2099-01-07` | `{"result": "created", "revision": 1}` | same                                             |
| create it again             | `{"result": "exists"}`                 | same                                             |
| save at revision 1          | `{"result": "saved", "revision": 2}`   | same                                             |
| save at revision 1 again    | `{"result": "stale"}`                  | same                                             |
| save an unknown webinar     | `{"result": "missing"}`                | same                                             |
| publish at revision 1       | `{"result": "stale"}`                  | same                                             |
| publish at revision 2       | `{"result": "published"}`              | same                                             |
| publish an unknown webinar  | `{"result": "missing"}`                | same                                             |
| live webinar                | `webinar-2099-01-07`                   | same                                             |
| mark prepared twice         | set once; the first time stays         | true                                             |
| list                        | the webinar, published, current        | `webinar-2099-01-07 published=true current=true` |
| switch off, then live       | null                                   | null                                             |
| get an unknown webinar      | null                                   | null                                             |

**D. Refusals the table and functions enforce (7 of 7):**

| Attempt (as `service_role`)        | Expected                                   | Result                                |
| ---------------------------------- | ------------------------------------------ | ------------------------------------- |
| a draft whose date is not the id's | 23514 `webinar_manager_events_draft_check` | 23514                                 |
| a draft without a date             | 23514                                      | 23514                                 |
| a malformed event id               | 22023                                      | 22023 "p_event_id is not an event id" |
| a draft that is not a JSON object  | 22023                                      | 22023 "p_draft must be a JSON object" |
| a draft over 64 KB                 | 23514 (size check)                         | 23514                                 |
| save at revision 0                 | 22023                                      | 22023 "p_revision must be 1 or more"  |
| mark an unknown webinar prepared   | P0002                                      | P0002 "no webinar has this event id"  |

**E. After the block:** `webinar_manager_events` 0 rows; current webinar null. The proof's temporary results table was dropped.

## Not demonstrated

- Two pages saving at the same moment (two overlapping transactions): the MCP runs one call at a time. The behaviour rests on the single-row `update … where revision = p_revision`: PostgreSQL makes the second writer wait for the row, then re-check the condition, so it finds the revision changed and answers `stale`.
- The rollback rehearsal (down, then up again): not run; owner-approved only.
- PROD: not applied (the owner's step; then the README's denial probes and read-only checks only).
