# W2 — TEST database proof of `003_webinar_report` — 1 December 2026

Evidence for the W2 database change (`supabase/sql/003_webinar_report.up.sql`).
TEST project only (`hmcojplrqoqhyigvtgyp`); production (`ilnoazendkckzhbuzias`)
was only read, never written. No value, key or connection string appears here.

## Apply

- The owner applied the whole up file in the TEST project's SQL Editor as
  `postgres`, in one run, on 1 December 2026 (evening, IST). Before that, the
  `supabase-dev` MCP had returned "declined" for every write: the Supabase MCP
  asks the client to confirm SQL it judges destructive, and this Claude Code
  panel cannot show that confirmation. The owner then added
  `skip_elicitations=execute_sql,apply_migration` to the `supabase-dev` URL in
  `.mcp.json` (TEST only; `supabase-prod-readonly` keeps `read_only=true`), so
  the lead now runs TEST SQL directly.
- Read-only inventory before the apply: TEST and PROD `public` held only
  `entitlements`; no functions or sequences; PostgreSQL 17.6; the default ACLs
  grant every right on new tables, sequences and functions to `anon`,
  `authenticated` and `service_role` (hence the explicit revokes in 003).
  Recorded separately: `001_assessment_submissions` is not present on TEST or
  PROD (pre-existing; not W2's change).

## Read-only privilege inventory after the apply (via `supabase-dev`)

| Object or right                                  | Result                                                   |
| ------------------------------------------------ | -------------------------------------------------------- |
| `webinar_report_visits`, `webinar_report_people` | RLS on, 0 policies                                       |
| Table rights for `anon` / `authenticated`        | none                                                     |
| Table rights for `service_role`                  | SELECT, INSERT, UPDATE, DELETE (no TRUNCATE)             |
| EXECUTE on all five functions                    | `service_role` true; `anon` false; `authenticated` false |
| `webinar_report_stamp` USAGE                     | `service_role` true; `anon` false; `authenticated` false |
| All five functions                               | SECURITY INVOKER, `search_path=""`                       |

## Behaviour proof — 37 PASS, 0 FAIL

Run through the `supabase-dev` MCP as `postgres`. One `DO` block switches
roles with `set_config('role', …, true)` and records PASS/FAIL lines in a
variable; it then raises a marker exception, so every proof row is rolled
back with the block (only sequence numbers are consumed). A failed role
switch is reported as FAIL, never mistaken for a refusal.

| #     | Proof                                                                                                                                                                                                                   | Result |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| 1–11  | `anon` refused (42501): select/insert/update/delete on both tables, all five functions, `nextval`                                                                                                                       | PASS   |
| 12–22 | `authenticated` refused (42501): the same eleven probes                                                                                                                                                                 | PASS   |
| 23    | Oracle: an Instagram visit, a LinkedIn visit, the same person registering via Instagram then via LinkedIn → visits Instagram 1, LinkedIn 1; registrations Instagram 1; people 1; the repeat leaves the marker unchanged | PASS   |
| 24    | 1,500 visits over all eight rows and 1,200 registrations come back exactly (aggregated in SQL; no API row cap)                                                                                                          | PASS   |
| 25–28 | Refused by the constraints: an unknown source, a malformed campaign id, a malformed person code, an unknown first source                                                                                                | PASS   |
| 29    | All eight source keys accepted                                                                                                                                                                                          | PASS   |
| 30    | The empty-period marker `0.0.0.0` is refused after a new arrival; nothing deleted                                                                                                                                       | PASS   |
| 31    | A stale marker (an arrival after the page was shown) is refused                                                                                                                                                         | PASS   |
| 32    | A malformed marker raises 22023                                                                                                                                                                                         | PASS   |
| 33    | The matching marker clears exactly that campaign (`{"result":"reset","visits":2,"people":0}`)                                                                                                                           | PASS   |
| 34    | Other campaigns untouched; the cleared campaign reads `0.0.0.0`                                                                                                                                                         | PASS   |
| 35    | A repeated reset (retry, or a second operator) is refused as stale                                                                                                                                                      | PASS   |
| 36    | A registration after the reset is credited afresh                                                                                                                                                                       | PASS   |
| 37    | Even `service_role` cannot TRUNCATE                                                                                                                                                                                     | PASS   |

A first hand-run of the same script by the owner stopped at line 25 with
`22P02 malformed array literal`: a defect in the proof script (an untyped
string literal appended to a `text[]` is parsed as an array), not in 003. The
literals were typed `::text` and the full run above passed.

## Committed-data check and cleanup

- A committed visit on `w2-proof-e` followed by a reset with the empty marker
  answered `{"result":"stale"}` (the row was kept). The two MCP calls ran one
  after the other (the MCP serialises calls), so this does not demonstrate a
  reset waiting for an in-flight writer; that waiting rests on PostgreSQL's
  documented advisory-lock semantics.
- Cleanup removed the one committed proof row. Afterwards both report tables
  held 0 rows and `entitlements` was unchanged (1 row).

## The proof script

```sql
create temp table if not exists w2_proof_results (n serial, line text);
truncate w2_proof_results;

do $$
declare
  r text[] := '{}';
  probe record;
  v jsonb;
  x jsonb;
  m text;
  m_old text;
  m2 text;
  code_a text := repeat('a', 64);
  code_c text := repeat('c', 64);
  i int;
  switched boolean;
begin
  begin
    -- 1. Role denial: the public (anon) and signed-in (authenticated) roles
    --    can do nothing at all with the report.
    for probe in
      select ro, st
        from unnest(array['anon', 'authenticated']) as ro
       cross join unnest(array[
         'select count(*) from public.webinar_report_visits',
         'select count(*) from public.webinar_report_people',
         'insert into public.webinar_report_visits (campaign, source) values (''w2-proof-x'', ''other'')',
         'update public.webinar_report_people set first_source = ''other''',
         'delete from public.webinar_report_visits',
         'select public.webinar_report_add_visit(''w2-proof-x'', ''other'')',
         'select public.webinar_report_add_signup(''w2-proof-x'', repeat(''a'', 64), ''other'', true)',
         'select public.webinar_report_marker(''w2-proof-x'')',
         'select public.webinar_report_summary(''w2-proof-x'')',
         'select public.webinar_report_reset(''w2-proof-x'', ''0.0.0.0'')',
         'select nextval(''public.webinar_report_stamp'')'
       ]) as st
    loop
      switched := false;
      begin
        perform set_config('role', probe.ro, true);
        switched := (current_user = probe.ro);
      exception when others then
        switched := false;
      end;
      if not switched then
        r := r || format('FAIL could not act as %s (proof not run): %s', probe.ro, left(probe.st, 60));
        perform set_config('role', 'none', true);
        continue;
      end if;
      begin
        execute probe.st;
        r := r || format('FAIL %s was ALLOWED: %s', probe.ro, probe.st);
      exception when insufficient_privilege then
        r := r || format('PASS %s denied: %s', probe.ro, left(probe.st, 72));
      end;
      perform set_config('role', 'none', true);
    end loop;

    -- 2. The server role does what the app needs: the data oracle.
    perform set_config('role', 'service_role', true);
    if current_user <> 'service_role' then
      raise exception 'could not act as service_role';
    end if;
    perform public.webinar_report_add_visit('w2-proof-a', 'instagram');
    perform public.webinar_report_add_visit('w2-proof-a', 'linkedin');
    perform public.webinar_report_add_signup('w2-proof-a', code_a, 'instagram', true);
    m := public.webinar_report_summary('w2-proof-a') ->> 'marker';
    perform public.webinar_report_add_signup('w2-proof-a', code_a, 'linkedin', true);
    v := public.webinar_report_summary('w2-proof-a');
    r := r || case
      when v -> 'visits' = '{"instagram": 1, "linkedin": 1}'::jsonb
       and v -> 'registrations' = '{"instagram": 1}'::jsonb
       and (v ->> 'people')::int = 1
       and v ->> 'marker' = m
      then 'PASS oracle: 2 visits, 1 registration credited to Instagram (first sign-up); the same person again via LinkedIn changes nothing'
      else 'FAIL oracle: ' || v::text end;

    -- 3. Beyond the API row cap: 1,500 visits and 1,200 registrations.
    for i in 1..1500 loop
      perform public.webinar_report_add_visit('w2-proof-b',
        (array['linkedin','instagram','facebook','whatsapp','newsletter','meta_ads','linkedin_ads','other'])[1 + i % 8]);
    end loop;
    for i in 1..1200 loop
      perform public.webinar_report_add_signup('w2-proof-b',
        encode(sha256(convert_to('w2-proof-b-' || i, 'UTF8')), 'hex'), 'newsletter', true);
    end loop;
    v := public.webinar_report_summary('w2-proof-b');
    r := r || case
      when (select sum(value::int) from jsonb_each_text(v -> 'visits')) = 1500
       and (select count(*) from jsonb_object_keys(v -> 'visits')) = 8
       and (v -> 'registrations' ->> 'newsletter')::int = 1200
       and (v ->> 'people')::int = 1200
      then 'PASS 1,500 visits over all 8 rows and 1,200 registrations add up in the database (no row cap)'
      else 'FAIL row cap: ' || left(v::text, 300) end;

    -- 4. Bad values are refused; all eight platform keys are accepted.
    begin
      perform public.webinar_report_add_visit('w2-proof-d', 'tiktok');
      r := r || 'FAIL an unknown platform was accepted'::text;
    exception when check_violation then r := r || 'PASS an unknown platform is refused'::text;
    end;
    begin
      perform public.webinar_report_add_visit('W2 PROOF', 'other');
      r := r || 'FAIL a malformed webinar id was accepted'::text;
    exception when check_violation then r := r || 'PASS a malformed webinar id is refused'::text;
    end;
    begin
      perform public.webinar_report_add_signup('w2-proof-d', 'not-hex', 'other', true);
      r := r || 'FAIL a malformed person code was accepted'::text;
    exception when check_violation then r := r || 'PASS a malformed person code is refused'::text;
    end;
    begin
      perform public.webinar_report_add_signup('w2-proof-d', code_a, 'snapchat', true);
      r := r || 'FAIL an unknown first platform was accepted'::text;
    exception when check_violation then r := r || 'PASS an unknown first platform is refused'::text;
    end;
    begin
      perform public.webinar_report_add_visit('w2-proof-d', s)
         from unnest(array['linkedin','instagram','facebook','whatsapp','newsletter','meta_ads','linkedin_ads','other']) as s;
      r := r || 'PASS all eight platform keys are accepted'::text;
    exception when others then r := r || ('FAIL eight keys: ' || sqlerrm);
    end;

    -- 5. "Start again" (reset) only clears the numbers the operator saw.
    perform public.webinar_report_add_visit('w2-proof-c', 'linkedin');
    x := public.webinar_report_reset('w2-proof-c', '0.0.0.0');
    r := r || case
      when x ->> 'result' = 'stale'
       and (public.webinar_report_summary('w2-proof-c') -> 'visits' ->> 'linkedin')::int = 1
      then 'PASS an empty-report page is refused after a new arrival; nothing deleted'
      else 'FAIL empty marker: ' || x::text end;
    m_old := public.webinar_report_marker('w2-proof-c');
    perform public.webinar_report_add_visit('w2-proof-c', 'other');
    x := public.webinar_report_reset('w2-proof-c', m_old);
    r := r || case when x ->> 'result' = 'stale'
      then 'PASS an out-of-date page (an arrival after it was shown) is refused'
      else 'FAIL stale: ' || x::text end;
    begin
      x := public.webinar_report_reset('w2-proof-c', 'abc');
      r := r || 'FAIL a malformed marker was accepted'::text;
    exception when invalid_parameter_value then r := r || 'PASS a malformed marker is refused'::text;
    end;
    m2 := public.webinar_report_marker('w2-proof-c');
    x := public.webinar_report_reset('w2-proof-c', m2);
    r := r || case when x = '{"result": "reset", "visits": 2, "people": 0}'::jsonb
      then 'PASS the up-to-date page clears exactly this webinar (2 visits)'
      else 'FAIL reset: ' || x::text end;
    r := r || case
      when (public.webinar_report_summary('w2-proof-a') ->> 'people')::int = 1
       and (public.webinar_report_summary('w2-proof-b') ->> 'people')::int = 1200
       and public.webinar_report_marker('w2-proof-c') = '0.0.0.0'
      then 'PASS other webinars untouched; the cleared webinar is empty'
      else 'FAIL isolation' end;
    x := public.webinar_report_reset('w2-proof-c', m2);
    r := r || case when x ->> 'result' = 'stale'
      then 'PASS pressing "start again" twice (or a second person) is refused the second time'
      else 'FAIL retry: ' || x::text end;
    perform public.webinar_report_add_signup('w2-proof-c', code_c, 'whatsapp', true);
    r := r || case
      when public.webinar_report_summary('w2-proof-c') -> 'registrations' = '{"whatsapp": 1}'::jsonb
      then 'PASS a registration after starting again is counted afresh'
      else 'FAIL afresh' end;

    -- 6. Even the server role cannot wipe a table in one go.
    begin
      execute 'truncate public.webinar_report_visits';
      r := r || 'FAIL service_role could TRUNCATE'::text;
    exception when insufficient_privilege then r := r || 'PASS service_role cannot TRUNCATE'::text;
    end;

    raise exception 'w2-proofs-done';
  exception when others then
    if sqlerrm <> 'w2-proofs-done' then
      r := r || ('FAIL unexpected error ' || sqlstate || ': ' || sqlerrm);
    end if;
  end;
  -- Every proof row above was rolled back with the block.
  insert into w2_proof_results (line) select unnest(r);
end
$$;

select 0 as n,
       format('%s PASS, %s FAIL',
              count(*) filter (where line like 'PASS%'),
              count(*) filter (where line not like 'PASS%')) as line
  from w2_proof_results
union all
select n, line from w2_proof_results
order by n;
```
