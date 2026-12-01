-- ============================================================
-- 003 — Webinar report (sprint W2)
-- Visit and registration counts for the private campaign report
-- (/report): how many people arrived from each platform, and how
-- many of them saved a seat.
--
-- Apply by hand via Supabase dashboard → SQL Editor, as the
-- postgres role, the WHOLE file in one run:
--   1. the TEST project first; then run the checks in README.md
--      ("Verifying 003") and the W2 SQL proofs there;
--   2. the PROD project before collection (BF_REPORT_COLLECT) or
--      the report (BF_REPORT_PASSWORD) is switched on there; then
--      run the same read-only checks.
-- One transaction: if any statement fails, nothing is applied. It is
-- meant to run once; a second run fails on the existing objects and
-- changes nothing.
-- Rollback: 003_webinar_report.down.sql — it DESTROYS the counts.
-- Rolling the app back (Vercel) does NOT roll the database back. W1
-- never uses these objects, so after an app rollback they simply
-- stay, unused.
-- Change record: docs/database-changes/W2-webinar-report.md
-- ============================================================

-- What it stores, and what it never stores
--   webinar_report_visits: one row per counted arrival on the
--     campaign page: campaign id, source key, time.
--   webinar_report_people: one row per person per campaign: a person
--     code (64 hex: an HMAC of the campaign id and the normalised
--     email, made on the server with a key the database never sees),
--     the source of their first accepted sign-up (never changes),
--     when the row was made and when they first registered (set
--     once).
--   No email, name, URL, referrer, IP address, user agent, device id
--   or payment detail. Person codes are pseudonymous.
--
-- Who can reach it
--   Only the server, through PostgREST with the secret key (role
--   service_role), from src/lib/webinar-campaign/report-store.ts.
--   RLS is on with NO policies, and every right is revoked from
--   PUBLIC, anon and authenticated: Supabase's default privileges
--   would otherwise give them everything on a new object. service_role
--   bypasses RLS (Supabase default) and gets only what the functions
--   use. The functions are SECURITY INVOKER with an empty search_path
--   and fully qualified names: they run with the caller's own rights,
--   so they give no one anything the grants do not. (Built-in
--   functions and operators resolve from pg_catalog, which PostgreSQL
--   always searches before the path.)
--
-- Periods, the marker and reset
--   One sequence stamps every row of both tables; a registration
--   takes a fresh stamp. A campaign's marker is
--     <latest stamp>.<visits>.<people>.<registered>
--   and "0.0.0.0" while the period is empty. Within a period every
--   change raises a count, and stamps never repeat across periods, so
--   a marker shown on an earlier page stops matching as soon as
--   anything arrives or the period is reset. ("0.0.0.0" can only
--   ever match an empty period, so it can never delete a row.)
--   Writers take a shared transaction-level advisory lock on
--   (830411, hashtext(campaign)); reset takes the exclusive one. So a
--   reset waits until every in-flight writer of that campaign has
--   committed, then compares the marker and deletes the campaign's
--   rows from both tables in one transaction, while new writers wait
--   for it to commit. 830411 is this feature's lock class in the
--   two-key (int4, int4) advisory lock space; one-key (bigint) locks
--   never collide with it.

begin;

-- ------------------------------------------------------------
-- One ordering for both tables (read by the marker)
-- ------------------------------------------------------------
create sequence public.webinar_report_stamp as bigint no cycle;

comment on sequence public.webinar_report_stamp is
  'W2 webinar report: one ordering for both report tables, read by webinar_report_marker(). Never reset it or set it back: the marker relies on stamps never repeating.';

-- ------------------------------------------------------------
-- Visits: one row per counted arrival
-- ------------------------------------------------------------
create table public.webinar_report_visits (
  stamp      bigint primary key default nextval('public.webinar_report_stamp'),
  campaign   text not null
    constraint webinar_report_visits_campaign_check
    check (campaign ~ '^[a-z0-9][a-z0-9-]{0,99}$'),
  source     text not null
    constraint webinar_report_visits_source_check
    check (source in ('linkedin', 'instagram', 'facebook', 'whatsapp',
                      'newsletter', 'meta_ads', 'linkedin_ads', 'other')),
  created_at timestamptz not null default now()
);

create index webinar_report_visits_campaign_source_idx
  on public.webinar_report_visits (campaign, source);

comment on table public.webinar_report_visits is
  'W2 webinar report: one row per counted arrival (campaign id, source key, time). No personal data. Written only by webinar_report_add_visit() as service_role; RLS on with no policies.';

-- ------------------------------------------------------------
-- People: one row per person per campaign
-- ------------------------------------------------------------
create table public.webinar_report_people (
  campaign      text not null
    constraint webinar_report_people_campaign_check
    check (campaign ~ '^[a-z0-9][a-z0-9-]{0,99}$'),
  person_code   text not null
    constraint webinar_report_people_person_code_check
    check (person_code ~ '^[0-9a-f]{64}$'),
  first_source  text not null
    constraint webinar_report_people_first_source_check
    check (first_source in ('linkedin', 'instagram', 'facebook', 'whatsapp',
                            'newsletter', 'meta_ads', 'linkedin_ads', 'other')),
  created_at    timestamptz not null default now(),
  registered_at timestamptz,
  stamp         bigint not null default nextval('public.webinar_report_stamp'),
  primary key (campaign, person_code)
);

create index webinar_report_people_campaign_first_source_idx
  on public.webinar_report_people (campaign, first_source);

comment on table public.webinar_report_people is
  'W2 webinar report: one row per person per campaign, keyed by a person code the server makes (pseudonymous; never an email). Written only by webinar_report_add_signup() as service_role; RLS on with no policies.';
comment on column public.webinar_report_people.person_code is
  '64 lower-case hex: HMAC-SHA256 of the campaign id and the normalised email under a server-only key derived from BF_REPORT_SECRET. Rotating that secret changes every new code.';
comment on column public.webinar_report_people.first_source is
  'Source key of the person''s first accepted sign-up. Never changes.';
comment on column public.webinar_report_people.registered_at is
  'When the person first registered (saved a seat). Set once, never cleared; null only after a sign-up that was not a registration.';
comment on column public.webinar_report_people.stamp is
  'From webinar_report_stamp; renewed when registered_at is set, so the period marker changes.';

-- ------------------------------------------------------------
-- Default deny: RLS on, no policies
-- ------------------------------------------------------------
alter table public.webinar_report_visits enable row level security;
alter table public.webinar_report_people enable row level security;

-- ------------------------------------------------------------
-- Rights: Supabase's default privileges give anon, authenticated and
-- service_role every right on a new table and sequence. Take all of
-- them back, then give service_role only what the functions use.
-- ------------------------------------------------------------
revoke all on table public.webinar_report_visits, public.webinar_report_people
  from public, anon, authenticated, service_role;
revoke all on sequence public.webinar_report_stamp
  from public, anon, authenticated, service_role;

grant select, insert, update, delete
  on table public.webinar_report_visits, public.webinar_report_people
  to service_role;
grant usage, select on sequence public.webinar_report_stamp to service_role;

-- ------------------------------------------------------------
-- webinar_report_add_visit: count one arrival
-- The table's constraints refuse a bad campaign id or source key.
-- ------------------------------------------------------------
create function public.webinar_report_add_visit(p_campaign text, p_source text)
returns void
language plpgsql
volatile
security invoker
set search_path = ''
as $$
begin
  -- Shared: writers never wait for each other, only for a reset.
  perform pg_catalog.pg_advisory_xact_lock_shared(830411, pg_catalog.hashtext(p_campaign));

  insert into public.webinar_report_visits (campaign, source)
  values (p_campaign, p_source);
end;
$$;

comment on function public.webinar_report_add_visit(text, text) is
  'W2 webinar report: count one visit (campaign id, source key). Server only (service_role). The table constraints refuse a bad campaign id or source key. Takes the campaign''s shared report lock.';

-- ------------------------------------------------------------
-- webinar_report_add_signup: record an accepted sign-up
-- The first accepted sign-up creates the row and fixes first_source
-- for good. registered_at is set once: by the first sign-up that is
-- a registration (p_registered), which also takes a fresh stamp. A
-- repeat or concurrent sign-up changes nothing else. The table's
-- constraints refuse a bad campaign id, person code or source key.
-- ------------------------------------------------------------
create function public.webinar_report_add_signup(
  p_campaign    text,
  p_person_code text,
  p_source      text,
  p_registered  boolean
)
returns void
language plpgsql
volatile
security invoker
set search_path = ''
as $$
begin
  perform pg_catalog.pg_advisory_xact_lock_shared(830411, pg_catalog.hashtext(p_campaign));

  -- "existing" names the stored row in ON CONFLICT ... DO UPDATE;
  -- "excluded" is the row this call proposed.
  insert into public.webinar_report_people as existing
    (campaign, person_code, first_source, registered_at)
  values
    (p_campaign, p_person_code, p_source,
     case when p_registered then now() end)
  on conflict (campaign, person_code) do update
    set registered_at = excluded.registered_at,
        stamp = nextval('public.webinar_report_stamp')
    where existing.registered_at is null
      and excluded.registered_at is not null;
end;
$$;

comment on function public.webinar_report_add_signup(text, text, text, boolean) is
  'W2 webinar report: record an accepted sign-up for a person code. The first accepted sign-up fixes first_source for good; registered_at is set once (p_registered) and renews the stamp. Server only (service_role). Takes the campaign''s shared report lock.';

-- ------------------------------------------------------------
-- webinar_report_marker: the period marker of one campaign
-- ------------------------------------------------------------
create function public.webinar_report_marker(p_campaign text)
returns text
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(greatest(v.latest, p.latest), 0)::text
         || '.' || v.visits::text
         || '.' || p.people::text
         || '.' || p.registered::text
  from (select max(stamp) as latest,
               count(*) as visits
          from public.webinar_report_visits
         where campaign = p_campaign) as v
  cross join
       (select max(stamp) as latest,
               count(*) as people,
               count(registered_at) as registered
          from public.webinar_report_people
         where campaign = p_campaign) as p
$$;

comment on function public.webinar_report_marker(text) is
  'W2 webinar report: the period marker "<latest stamp>.<visits>.<people>.<registered>" of one campaign; "0.0.0.0" while empty. Every change to the period changes it.';

-- ------------------------------------------------------------
-- webinar_report_summary: the report's numbers for one campaign
-- Aggregated here, so no API row cap applies. A source with no rows
-- is absent (the app shows it as 0). One statement, one snapshot: the
-- marker matches exactly the counts returned with it.
-- ------------------------------------------------------------
create function public.webinar_report_summary(p_campaign text)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'visits', coalesce(
      (select jsonb_object_agg(v.source, v.total)
         from (select source, count(*) as total
                 from public.webinar_report_visits
                where campaign = p_campaign
                group by source) as v),
      '{}'::jsonb),
    'registrations', coalesce(
      (select jsonb_object_agg(r.first_source, r.total)
         from (select first_source, count(*) as total
                 from public.webinar_report_people
                where campaign = p_campaign
                  and registered_at is not null
                group by first_source) as r),
      '{}'::jsonb),
    'people', (select count(*)
                 from public.webinar_report_people
                where campaign = p_campaign),
    'marker', public.webinar_report_marker(p_campaign)
  )
$$;

comment on function public.webinar_report_summary(text) is
  'W2 webinar report: {"visits":{source:n},"registrations":{first_source:n},"people":n,"marker":"..."} for one campaign, aggregated in SQL (no API row cap). Registrations are credited to the first source; people counts every person row.';

-- ------------------------------------------------------------
-- webinar_report_reset: clear one campaign's period
-- Only when the marker the operator saw still matches; otherwise
-- {"result":"stale"} and nothing changes. Never touches another
-- campaign or any other table. One call is one transaction.
-- ------------------------------------------------------------
create function public.webinar_report_reset(p_campaign text, p_marker text)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_marker text;
  v_visits bigint;
  v_people bigint;
begin
  if p_campaign is null
     or p_campaign !~ '^[a-z0-9][a-z0-9-]{0,99}$' then
    raise exception 'webinar_report_reset: p_campaign is not a campaign id'
      using errcode = 'invalid_parameter_value';
  end if;
  if p_marker is null
     or p_marker !~ '^[0-9]{1,19}[.][0-9]{1,19}[.][0-9]{1,19}[.][0-9]{1,19}$' then
    raise exception 'webinar_report_reset: p_marker must be four dot-separated whole numbers'
      using errcode = 'invalid_parameter_value';
  end if;

  -- Exclusive: waits until every in-flight writer of this campaign has
  -- committed, and keeps new ones waiting until this transaction ends.
  perform pg_catalog.pg_advisory_xact_lock(830411, pg_catalog.hashtext(p_campaign));

  -- A fresh snapshot, taken after the lock: every committed row counts.
  v_marker := public.webinar_report_marker(p_campaign);
  if v_marker is distinct from p_marker then
    return jsonb_build_object('result', 'stale');
  end if;

  delete from public.webinar_report_visits where campaign = p_campaign;
  get diagnostics v_visits = row_count;
  delete from public.webinar_report_people where campaign = p_campaign;
  get diagnostics v_people = row_count;

  return jsonb_build_object('result', 'reset', 'visits', v_visits, 'people', v_people);
end;
$$;

comment on function public.webinar_report_reset(text, text) is
  'W2 webinar report: delete one campaign''s visits and people when p_marker still matches its current marker, else return {"result":"stale"}. Raises 22023 for a malformed campaign id or marker. Waits for in-flight writers (exclusive report lock). Never touches another campaign or table.';

-- ------------------------------------------------------------
-- Function rights: PostgreSQL lets PUBLIC execute a new function, and
-- Supabase's default privileges add anon, authenticated and
-- service_role. Only service_role keeps EXECUTE.
-- ------------------------------------------------------------
revoke execute on function
  public.webinar_report_add_visit(text, text),
  public.webinar_report_add_signup(text, text, text, boolean),
  public.webinar_report_marker(text),
  public.webinar_report_summary(text),
  public.webinar_report_reset(text, text)
  from public, anon, authenticated;

grant execute on function
  public.webinar_report_add_visit(text, text),
  public.webinar_report_add_signup(text, text, text, boolean),
  public.webinar_report_marker(text),
  public.webinar_report_summary(text),
  public.webinar_report_reset(text, text)
  to service_role;

-- Let PostgREST see the new functions at once. NOTIFY is delivered
-- only when the transaction commits.
notify pgrst, 'reload schema';

commit;
