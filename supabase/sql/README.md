# Supabase SQL — apply order & protocol

Per `TECH-ARCHITECTURE.md` §7 and `WORKFLOW.md` §14: SQL is applied **by hand** via the Supabase dashboard **SQL Editor**, one numbered file at a time, in order. No CLI migrations.

## Apply order

| #   | Up file                             | Down file                             | What it does                                                                                                                        |
| --- | ----------------------------------- | ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| 001 | `001_assessment_submissions.up.sql` | `001_assessment_submissions.down.sql` | Compass & Path Check results table (default-deny RLS) + hardened `submit_assessment()` RPC — the only write path                    |
| 003 | `003_webinar_report.up.sql`         | `003_webinar_report.down.sql`         | Webinar report: visits + people tables (default-deny RLS) + five `service_role`-only RPCs, incl. a guarded reset                    |
| 004 | `004_webinar_manager.up.sql`        | `004_webinar_manager.down.sql`        | Webinar Manager: webinars + current-webinar tables (default-deny RLS) + eight `service_role`-only RPCs (draft, publish, switch off) |

## Protocol for every change

1. Write the numbered `.up.sql` **and** matching `.down.sql`; include both + RLS in the PR description.
2. Apply to the **non-production** Supabase project first. Test there (see verification below) before the Vercel Preview test.
3. Keep changes backwards-compatible / additive; deploy schema before the code that depends on it.
4. Apply to Production at the right moment relative to the merge.
5. Remember: a Vercel rollback does **not** roll back the database. Keep a backwards-compatible schema or apply the `.down.sql` deliberately. Prefer forward-fix.

## Verifying 001 after apply

Run as the `anon` role (SQL Editor → role switcher, or via the app):

```sql
-- Must FAIL (default-deny, no direct table access):
select * from public.assessment_submissions;
insert into public.assessment_submissions (resilience, adaptability, optimism, support, accept, reflect, imagine, action, weakest_light)
values (3,3,3,3,3,3,3,3,'resilience');

-- Must SUCCEED (returns a uuid):
select public.submit_assessment(3::smallint,4::smallint,2::smallint,5::smallint,3::smallint,3::smallint,4::smallint,2::smallint);

-- Must FAIL (range check):
select public.submit_assessment(9::smallint,4::smallint,2::smallint,5::smallint,3::smallint,3::smallint,4::smallint,2::smallint);
```

Then as a privileged role, confirm the row landed and `weakest_light` is the lowest-scoring dimension.

## Verifying 003 after apply

003 is reached only by the server: `src/lib/webinar-campaign/report-store.ts` calls its functions through PostgREST with `SUPABASE_SECRET_KEY` (role `service_role`). No browser path and no other role may touch it. Change record, deployment order and the full TEST proofs: `docs/database-changes/W2-webinar-report.md`.

Run in the SQL Editor as `postgres`, **one line at a time**: each line is its own transaction, so one refusal cannot hide the next, and a refused line keeps nothing. Every line below must FAIL with `permission denied for table …`, `permission denied for function …` or `permission denied for sequence …`. Each is refused before anything is read or written, so the owner may run them on PROD too.

```sql
-- anon: no table, function or sequence access
begin; set local role anon; select count(*) from public.webinar_report_visits; rollback;
begin; set local role anon; insert into public.webinar_report_visits (campaign, source) values ('w2-proof-check', 'other'); rollback;
begin; set local role anon; update public.webinar_report_visits set source = 'other' where campaign = 'w2-proof-check'; rollback;
begin; set local role anon; delete from public.webinar_report_visits where campaign = 'w2-proof-check'; rollback;
begin; set local role anon; select count(*) from public.webinar_report_people; rollback;
begin; set local role anon; insert into public.webinar_report_people (campaign, person_code, first_source) values ('w2-proof-check', repeat('0', 64), 'other'); rollback;
begin; set local role anon; update public.webinar_report_people set registered_at = now() where campaign = 'w2-proof-check'; rollback;
begin; set local role anon; delete from public.webinar_report_people where campaign = 'w2-proof-check'; rollback;
begin; set local role anon; select public.webinar_report_add_visit('w2-proof-check', 'other'); rollback;
begin; set local role anon; select public.webinar_report_add_signup('w2-proof-check', repeat('0', 64), 'other', true); rollback;
begin; set local role anon; select public.webinar_report_marker('w2-proof-check'); rollback;
begin; set local role anon; select public.webinar_report_summary('w2-proof-check'); rollback;
begin; set local role anon; select public.webinar_report_reset('w2-proof-check', '0.0.0.0'); rollback;
begin; set local role anon; select nextval('public.webinar_report_stamp'); rollback;

-- authenticated: the same refusals
begin; set local role authenticated; select count(*) from public.webinar_report_visits; rollback;
begin; set local role authenticated; insert into public.webinar_report_visits (campaign, source) values ('w2-proof-check', 'other'); rollback;
begin; set local role authenticated; update public.webinar_report_visits set source = 'other' where campaign = 'w2-proof-check'; rollback;
begin; set local role authenticated; delete from public.webinar_report_visits where campaign = 'w2-proof-check'; rollback;
begin; set local role authenticated; select count(*) from public.webinar_report_people; rollback;
begin; set local role authenticated; insert into public.webinar_report_people (campaign, person_code, first_source) values ('w2-proof-check', repeat('0', 64), 'other'); rollback;
begin; set local role authenticated; update public.webinar_report_people set registered_at = now() where campaign = 'w2-proof-check'; rollback;
begin; set local role authenticated; delete from public.webinar_report_people where campaign = 'w2-proof-check'; rollback;
begin; set local role authenticated; select public.webinar_report_add_visit('w2-proof-check', 'other'); rollback;
begin; set local role authenticated; select public.webinar_report_add_signup('w2-proof-check', repeat('0', 64), 'other', true); rollback;
begin; set local role authenticated; select public.webinar_report_marker('w2-proof-check'); rollback;
begin; set local role authenticated; select public.webinar_report_summary('w2-proof-check'); rollback;
begin; set local role authenticated; select public.webinar_report_reset('w2-proof-check', '0.0.0.0'); rollback;
begin; set local role authenticated; select nextval('public.webinar_report_stamp'); rollback;
```

Must SUCCEED as `service_role`, on TEST only (it writes, then rolls back):

```sql
begin;
set local role service_role;
select public.webinar_report_add_visit('w2-proof-check', 'linkedin');
select public.webinar_report_add_signup('w2-proof-check', repeat('0', 64), 'linkedin', true);
select public.webinar_report_summary('w2-proof-check');
-- → {"marker": "<n>.1.1.1", "people": 1, "visits": {"linkedin": 1}, "registrations": {"linkedin": 1}}
rollback;
```

Read-only, on TEST and PROD:

```sql
-- Must return NO rows: a right that anon, authenticated or PUBLIC still holds on a 003 object.
select r.who, t.obj, p.priv
from (values ('anon'), ('authenticated'), ('public')) as r (who)
cross join (values ('public.webinar_report_visits'), ('public.webinar_report_people')) as t (obj)
cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER'), ('MAINTAIN')) as p (priv)
where has_table_privilege(r.who::name, t.obj, p.priv)
union all
select r.who, 'public.webinar_report_stamp', p.priv
from (values ('anon'), ('authenticated'), ('public')) as r (who)
cross join (values ('USAGE'), ('SELECT'), ('UPDATE')) as p (priv)
where has_sequence_privilege(r.who::name, 'public.webinar_report_stamp', p.priv)
union all
select r.who, f.obj, 'EXECUTE'
from (values ('anon'), ('authenticated'), ('public')) as r (who)
cross join (values ('public.webinar_report_add_visit(text, text)'), ('public.webinar_report_add_signup(text, text, text, boolean)'),
                   ('public.webinar_report_marker(text)'), ('public.webinar_report_summary(text)'), ('public.webinar_report_reset(text, text)')) as f (obj)
where has_function_privilege(r.who::name, f.obj, 'EXECUTE');

-- Must show rls_enabled = true and policies = 0 for both tables.
select c.relname, c.relrowsecurity as rls_enabled,
       (select count(*) from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname) as policies
from pg_class c
where c.oid in ('public.webinar_report_visits'::regclass, 'public.webinar_report_people'::regclass);

-- Must list the same policies as before 003 (on BF: only "own entitlements readable" on entitlements).
select tablename, policyname from pg_policies where schemaname = 'public' order by tablename, policyname;
```

## Verifying 004 after apply

004 is reached only by the server: `src/lib/webinar-campaign/manager-store.ts` calls its functions through PostgREST with `SUPABASE_SECRET_KEY` (role `service_role`), a third trusted use of that key besides the two in the notes below. No browser path and no other role may touch it. The site reads it only in manager mode (`BF_WEBINAR_MANAGER=on`). Change record, deployment order and the full TEST proofs: `docs/database-changes/W3-webinar-manager.md`.

Run in the SQL Editor as `postgres`, **one line at a time**, as for 003. Every line below must FAIL with `permission denied for table …` or `permission denied for function …`. Each is refused before anything is read or written, so the owner may run them on PROD too.

```sql
-- anon: no table or function access
begin; set local role anon; select count(*) from public.webinar_manager_events; rollback;
begin; set local role anon; insert into public.webinar_manager_events (event_id, draft) values ('webinar-2099-01-07', '{"date": "2099-01-07"}'); rollback;
begin; set local role anon; update public.webinar_manager_events set revision = 1 where event_id = 'webinar-2099-01-07'; rollback;
begin; set local role anon; delete from public.webinar_manager_events where event_id = 'webinar-2099-01-07'; rollback;
begin; set local role anon; select count(*) from public.webinar_manager_current; rollback;
begin; set local role anon; insert into public.webinar_manager_current (singleton) values (true); rollback;
begin; set local role anon; update public.webinar_manager_current set event_id = null; rollback;
begin; set local role anon; delete from public.webinar_manager_current; rollback;
begin; set local role anon; select public.webinar_manager_live(); rollback;
begin; set local role anon; select public.webinar_manager_get('webinar-2099-01-07'); rollback;
begin; set local role anon; select public.webinar_manager_list(); rollback;
begin; set local role anon; select public.webinar_manager_create('webinar-2099-01-07', '{"date": "2099-01-07"}'); rollback;
begin; set local role anon; select public.webinar_manager_save('webinar-2099-01-07', '{"date": "2099-01-07"}', 1); rollback;
begin; set local role anon; select public.webinar_manager_publish('webinar-2099-01-07', 1); rollback;
begin; set local role anon; select public.webinar_manager_mark_prepared('webinar-2099-01-07', 1); rollback;
begin; set local role anon; select public.webinar_manager_switch_off(); rollback;

-- authenticated: the same refusals
begin; set local role authenticated; select count(*) from public.webinar_manager_events; rollback;
begin; set local role authenticated; insert into public.webinar_manager_events (event_id, draft) values ('webinar-2099-01-07', '{"date": "2099-01-07"}'); rollback;
begin; set local role authenticated; update public.webinar_manager_events set revision = 1 where event_id = 'webinar-2099-01-07'; rollback;
begin; set local role authenticated; delete from public.webinar_manager_events where event_id = 'webinar-2099-01-07'; rollback;
begin; set local role authenticated; select count(*) from public.webinar_manager_current; rollback;
begin; set local role authenticated; insert into public.webinar_manager_current (singleton) values (true); rollback;
begin; set local role authenticated; update public.webinar_manager_current set event_id = null; rollback;
begin; set local role authenticated; delete from public.webinar_manager_current; rollback;
begin; set local role authenticated; select public.webinar_manager_live(); rollback;
begin; set local role authenticated; select public.webinar_manager_get('webinar-2099-01-07'); rollback;
begin; set local role authenticated; select public.webinar_manager_list(); rollback;
begin; set local role authenticated; select public.webinar_manager_create('webinar-2099-01-07', '{"date": "2099-01-07"}'); rollback;
begin; set local role authenticated; select public.webinar_manager_save('webinar-2099-01-07', '{"date": "2099-01-07"}', 1); rollback;
begin; set local role authenticated; select public.webinar_manager_publish('webinar-2099-01-07', 1); rollback;
begin; set local role authenticated; select public.webinar_manager_mark_prepared('webinar-2099-01-07', 1); rollback;
begin; set local role authenticated; select public.webinar_manager_switch_off(); rollback;
```

Must SUCCEED as `service_role`, on TEST only (it writes, then rolls back; a webinar already live on TEST is untouched):

```sql
begin;
set local role service_role;
select public.webinar_manager_create('webinar-2099-01-07', '{"version": 1, "date": "2099-01-07"}');
-- → {"result": "created", "revision": 1}
select public.webinar_manager_create('webinar-2099-01-07', '{"version": 1, "date": "2099-01-07"}');
-- → {"result": "exists"}
select public.webinar_manager_save('webinar-2099-01-07', '{"version": 1, "date": "2099-01-07"}', 1);
-- → {"result": "saved", "revision": 2}
select public.webinar_manager_save('webinar-2099-01-07', '{"version": 1, "date": "2099-01-07"}', 1);
-- → {"result": "stale"}
select public.webinar_manager_publish('webinar-2099-01-07', 1);
-- → {"result": "stale"}
select public.webinar_manager_publish('webinar-2099-01-07', 2);
-- → {"result": "published"}
select public.webinar_manager_live() ->> 'event_id';
-- → webinar-2099-01-07
select public.webinar_manager_mark_prepared('webinar-2099-01-07', 1);
-- → {"result": "stale"}
select public.webinar_manager_get('webinar-2099-01-07') ->> 'prepared_at' is null;
-- → true (a stale page locks nothing)
select public.webinar_manager_mark_prepared('webinar-2099-01-07', 2);
-- → {"result": "marked"}
select public.webinar_manager_get('webinar-2099-01-07') ->> 'prepared_at' is not null;
-- → true
select public.webinar_manager_mark_prepared('webinar-2099-01-08', 1);
-- → {"result": "missing"}
select public.webinar_manager_save('webinar-2099-01-07', '{"version": 1, "date": "2099-01-07", "time": "09:00"}', 2);
-- → {"result": "locked"} (prepared: another start time is refused)
select public.webinar_manager_get('webinar-2099-01-07') ->> 'revision';
-- → 2 (nothing changed)
select public.webinar_manager_save('webinar-2099-01-07', '{"version": 1, "date": "2099-01-07"}', 2);
-- → {"result": "saved", "revision": 3} (the same start time still saves)
select public.webinar_manager_switch_off();
select public.webinar_manager_live();
-- → null
rollback;
```

Must FAIL as `service_role`, on TEST only (a draft must carry its event id's date):

```sql
begin; set local role service_role; select public.webinar_manager_create('webinar-2099-01-07', '{"version": 1, "date": "2099-01-08"}'); rollback;
-- → violates check constraint "webinar_manager_events_draft_check"
```

Read-only, on TEST and PROD:

```sql
-- Must return NO rows: a right that anon, authenticated or PUBLIC still holds on a 004 object.
select r.who, t.obj, p.priv
from (values ('anon'), ('authenticated'), ('public')) as r (who)
cross join (values ('public.webinar_manager_events'), ('public.webinar_manager_current')) as t (obj)
cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER'), ('MAINTAIN')) as p (priv)
where has_table_privilege(r.who::name, t.obj, p.priv)
union all
select r.who, f.obj, 'EXECUTE'
from (values ('anon'), ('authenticated'), ('public')) as r (who)
cross join (values ('public.webinar_manager_live()'), ('public.webinar_manager_get(text)'), ('public.webinar_manager_list()'),
                   ('public.webinar_manager_create(text, jsonb)'), ('public.webinar_manager_save(text, jsonb, bigint)'),
                   ('public.webinar_manager_publish(text, bigint)'), ('public.webinar_manager_mark_prepared(text, bigint)'),
                   ('public.webinar_manager_switch_off()')) as f (obj)
where has_function_privilege(r.who::name, f.obj, 'EXECUTE');

-- Must show rls_enabled = true and policies = 0 for both tables.
select c.relname, c.relrowsecurity as rls_enabled,
       (select count(*) from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname) as policies
from pg_class c
where c.oid in ('public.webinar_manager_events'::regclass, 'public.webinar_manager_current'::regclass);

-- Must return exactly one row: singleton = true (switched_off = true until the first publish).
select singleton, event_id is null as switched_off from public.webinar_manager_current;
```

## Notes

- The app's `/api/assessment` Route Handler calls the RPC with the **publishable** key. Two trusted server paths call Supabase with the secret key, `SUPABASE_SECRET_KEY` (role `service_role`): the Stripe webhook, which writes entitlements through `src/lib/supabase/admin.ts`, and W2's report store, `src/lib/webinar-campaign/report-store.ts` (server-only), which calls 003's functions. Provision it server-only, never under a `NEXT_PUBLIC_` name: the TEST project's secret for Local and Preview, the PROD project's for Production (`docs/ENVIRONMENT-PARITY.md` §4). Without it the webhook cannot grant Premium, `/report` stays switched off, and nothing is counted even with `BF_REPORT_COLLECT=on`. Add no other use without a genuine trusted server need.
- `email` is nullable and set only when the user subscribes at the results screen; Mailchimp is the primary home for subscriber data.
- Rate limiting for the endpoint lives in the app layer (Upstash), not in SQL.
