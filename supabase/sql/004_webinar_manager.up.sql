-- ============================================================
-- 004 — Webinar Manager (sprint W3)
-- The private Webinar Manager (/report/webinar): each webinar's
-- details and words as a draft the owner edits and a published copy
-- the site serves, and which published webinar is live.
--
-- Apply by hand via Supabase dashboard → SQL Editor, as the
-- postgres role, the WHOLE file in one run:
--   1. the TEST project first; then run the checks in README.md
--      ("Verifying 004");
--   2. the PROD project before BF_WEBINAR_MANAGER is switched on
--      there; then run the same read-only checks.
-- One transaction: if any statement fails, nothing is applied. It is
-- meant to run once; a second run fails on the existing objects and
-- changes nothing.
-- Rollback: 004_webinar_manager.down.sql — it DESTROYS every draft
-- and published webinar the manager holds.
-- Rolling the app back (Vercel) does NOT roll the database back. In
-- classic mode (BF_WEBINAR_MANAGER off) the app never uses these
-- objects, so after an app rollback they simply stay, unused.
-- Change record: docs/database-changes/W3-webinar-manager.md
-- ============================================================

-- What it stores, and what it never stores
--   webinar_manager_events: one row per webinar, keyed by its event id
--     (webinar-YYYY-MM-DD: the session's SAST date): the draft the
--     owner edits and the published copy the site serves (JSON, at
--     most 64 KB each; the published copy is null until the first
--     publish), the draft's revision, when Mailchimp was prepared and
--     when it was last published.
--   webinar_manager_current: exactly one row: the live webinar's id,
--     or null when the webinar pages are switched off.
--   The JSON holds the date, start time and length, the shared Zoom
--   joining link (it may carry the meeting passcode: server-only, like
--   BF_WEBINAR_ZOOM_URL), the replay link, the offer deadline and
--   promo code, the owner's own send times for emails 02, 05, 06 and
--   07, and the page and offer words. No email address, name, person
--   code, password, key or token. The app checks every draft
--   (src/lib/webinar-campaign/manager-model.ts) before it is stored
--   and again whenever it is read; the database enforces the shape
--   limits, the ids and the concurrency below.
--
-- Who can reach it
--   Only the server, through PostgREST with the secret key (role
--   service_role), from src/lib/webinar-campaign/manager-store.ts.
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
-- Ids, revisions and the live webinar
--   An event id is the date in its draft: a draft (and a published
--   copy) must carry that same date, so a webinar can never be moved
--   to another day under its old id (a new date is a new webinar).
--   Saving takes the revision the owner's page showed and writes only
--   while it still matches (then revision + 1), so two open pages can
--   never overwrite each other's words unseen. Publishing names the
--   revision too, so only the draft the owner previewed goes live: it
--   copies that draft to the published copy and makes the webinar the
--   current one, in one transaction. Switching off clears the current
--   one; nothing ever deletes a webinar.
--   Preparing Mailchimp names the revision too (it stamps prepared_at
--   only while the draft is still the one the owner's page read), and
--   from then on saving refuses another start time: the lock holds in
--   the database, whatever order two pages' requests arrive in.

begin;

-- ------------------------------------------------------------
-- Webinars: one row per event id
-- ------------------------------------------------------------
create table public.webinar_manager_events (
  event_id     text primary key
    constraint webinar_manager_events_id_check
    check (event_id ~ '^webinar-[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  draft        jsonb not null
    constraint webinar_manager_events_draft_size
    check (pg_column_size(draft) < 65536),
  published    jsonb
    constraint webinar_manager_events_published_size
    check (published is null or pg_column_size(published) < 65536),
  revision     bigint not null default 1
    constraint webinar_manager_events_revision_check
    check (revision >= 1),
  prepared_at  timestamptz,
  published_at timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  -- "is not distinct from": a draft without a date fails (a CHECK
  -- would let a NULL comparison pass).
  constraint webinar_manager_events_draft_check
    check (jsonb_typeof(draft) = 'object'
           and (draft ->> 'date') is not distinct from substring(event_id from 9)),
  constraint webinar_manager_events_published_check
    check (published is null
           or (jsonb_typeof(published) = 'object'
               and (published ->> 'date') is not distinct from substring(event_id from 9))),
  constraint webinar_manager_events_published_pair_check
    check ((published is null) = (published_at is null))
);

comment on table public.webinar_manager_events is
  'W3 Webinar Manager: one row per webinar (event id webinar-YYYY-MM-DD): the draft the owner edits, the published copy the site serves, the draft''s revision, and when Mailchimp was prepared and the webinar last published. Written only by the webinar_manager_* functions as service_role; RLS on with no policies.';
comment on column public.webinar_manager_events.draft is
  'The draft (ManagerDraft v1, src/lib/webinar-campaign/manager-model.ts): date, time, length, Zoom and replay links, offer end and code, own send times for emails 02, 05, 06 and 07, page and offer words. Its date is the event id''s. Holds the Zoom link: server-only.';
comment on column public.webinar_manager_events.published is
  'The published copy the site serves (same shape as draft); null until the first publish.';
comment on column public.webinar_manager_events.revision is
  'The draft''s revision: a save or a publish names the revision the owner''s page showed, and a save adds 1.';
comment on column public.webinar_manager_events.prepared_at is
  'When Mailchimp was first prepared for this webinar (set once, at the revision the owner''s page read); from then on its date and time are locked: webinar_manager_save refuses another start time.';
comment on column public.webinar_manager_events.published_at is
  'When the webinar was last published; null until the first publish.';

-- ------------------------------------------------------------
-- The live webinar: exactly one row
-- ------------------------------------------------------------
create table public.webinar_manager_current (
  singleton  boolean primary key default true
    constraint webinar_manager_current_singleton_check
    check (singleton),
  event_id   text references public.webinar_manager_events (event_id),
  updated_at timestamptz not null default now()
);

comment on table public.webinar_manager_current is
  'W3 Webinar Manager: exactly one row (singleton = true): the live webinar''s event id, or null when the webinar pages are switched off. Written only by webinar_manager_publish() and webinar_manager_switch_off() as service_role; RLS on with no policies.';

insert into public.webinar_manager_current (singleton, event_id)
values (true, null);

-- ------------------------------------------------------------
-- Default deny: RLS on, no policies
-- ------------------------------------------------------------
alter table public.webinar_manager_events enable row level security;
alter table public.webinar_manager_current enable row level security;

-- ------------------------------------------------------------
-- Rights: Supabase's default privileges give anon, authenticated and
-- service_role every right on a new table. Take all of them back,
-- then give service_role only what the functions use (nothing ever
-- deletes a row).
-- ------------------------------------------------------------
revoke all on table public.webinar_manager_events, public.webinar_manager_current
  from public, anon, authenticated, service_role;

grant select, insert, update on table public.webinar_manager_events
  to service_role;
grant select, update on table public.webinar_manager_current
  to service_role;

-- ------------------------------------------------------------
-- webinar_manager_live: the live webinar's published copy
-- {"event_id", "published", "published_at"}, or null when no webinar
-- is current or the current one was never published.
-- ------------------------------------------------------------
create function public.webinar_manager_live()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'event_id', e.event_id,
    'published', e.published,
    'published_at', e.published_at
  )
  from public.webinar_manager_current as c
  join public.webinar_manager_events as e on e.event_id = c.event_id
  where c.singleton
    and e.published is not null
$$;

comment on function public.webinar_manager_live() is
  'W3 Webinar Manager: {"event_id","published","published_at"} of the current webinar, or null (none current, or never published). Server only (service_role).';

-- ------------------------------------------------------------
-- webinar_manager_get: one webinar's whole row, or null
-- ------------------------------------------------------------
create function public.webinar_manager_get(p_event_id text)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'event_id', e.event_id,
    'draft', e.draft,
    'published', e.published,
    'revision', e.revision,
    'prepared_at', e.prepared_at,
    'published_at', e.published_at,
    'created_at', e.created_at,
    'updated_at', e.updated_at
  )
  from public.webinar_manager_events as e
  where e.event_id = p_event_id
$$;

comment on function public.webinar_manager_get(text) is
  'W3 Webinar Manager: one webinar''s row as JSON (event_id, draft, published, revision, prepared_at, published_at, created_at, updated_at), or null. Server only (service_role).';

-- ------------------------------------------------------------
-- webinar_manager_list: the newest 50 webinars, newest (latest date)
-- first, without their words
-- ------------------------------------------------------------
create function public.webinar_manager_list()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'event_id', e.event_id,
        'has_published', e.published is not null,
        'prepared_at', e.prepared_at,
        'published_at', e.published_at,
        'updated_at', e.updated_at,
        'current', coalesce(e.event_id = c.event_id, false)
      )
      order by e.event_id desc
    ),
    '[]'::jsonb
  )
  from (select w.event_id, w.published, w.prepared_at, w.published_at,
               w.updated_at
          from public.webinar_manager_events as w
         order by w.event_id desc
         limit 50) as e
  left join public.webinar_manager_current as c on c.singleton
$$;

comment on function public.webinar_manager_list() is
  'W3 Webinar Manager: the newest 50 webinars by date, newest first: [{"event_id","has_published","prepared_at","published_at","updated_at","current"}]; [] when there are none. Server only (service_role).';

-- ------------------------------------------------------------
-- webinar_manager_create: a new webinar's first draft (revision 1)
-- {"result":"created","revision":1}, or {"result":"exists"} and
-- nothing changes. The table's constraints refuse a bad id, a draft
-- that is too large or names another date.
-- ------------------------------------------------------------
create function public.webinar_manager_create(p_event_id text, p_draft jsonb)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_revision bigint;
begin
  if p_event_id is null
     or p_event_id !~ '^webinar-[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    raise exception 'webinar_manager_create: p_event_id is not an event id'
      using errcode = 'invalid_parameter_value';
  end if;
  if p_draft is null or jsonb_typeof(p_draft) <> 'object' then
    raise exception 'webinar_manager_create: p_draft must be a JSON object'
      using errcode = 'invalid_parameter_value';
  end if;

  insert into public.webinar_manager_events (event_id, draft)
  values (p_event_id, p_draft)
  on conflict (event_id) do nothing
  returning revision into v_revision;

  if not found then
    return jsonb_build_object('result', 'exists');
  end if;
  return jsonb_build_object('result', 'created', 'revision', v_revision);
end;
$$;

comment on function public.webinar_manager_create(text, jsonb) is
  'W3 Webinar Manager: insert a new webinar''s draft at revision 1: {"result":"created","revision":1}, or {"result":"exists"} and nothing changes. Raises 22023 for a malformed id or a draft that is not an object; the table refuses a draft over 64 KB or with another date. Server only (service_role).';

-- ------------------------------------------------------------
-- webinar_manager_save: replace the draft, only at the revision the
-- owner's page showed, and never with another start time once
-- Mailchimp was prepared
-- {"result":"saved","revision":n} (n = p_revision + 1),
-- {"result":"stale"} (saved by someone else since: nothing changes),
-- {"result":"locked"} (prepared, and the draft's start time differs:
-- nothing changes) or {"result":"missing"}. A concurrent save, or a
-- concurrent webinar_manager_mark_prepared, waits for the row, and
-- the conditions are then checked again on the row as it is: a new
-- start time never slips past the lock.
-- ------------------------------------------------------------
create function public.webinar_manager_save(
  p_event_id text,
  p_draft    jsonb,
  p_revision bigint
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_revision bigint;
begin
  if p_event_id is null
     or p_event_id !~ '^webinar-[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    raise exception 'webinar_manager_save: p_event_id is not an event id'
      using errcode = 'invalid_parameter_value';
  end if;
  if p_draft is null or jsonb_typeof(p_draft) <> 'object' then
    raise exception 'webinar_manager_save: p_draft must be a JSON object'
      using errcode = 'invalid_parameter_value';
  end if;
  if p_revision is null or p_revision < 1 then
    raise exception 'webinar_manager_save: p_revision must be 1 or more'
      using errcode = 'invalid_parameter_value';
  end if;

  update public.webinar_manager_events
     set draft = p_draft,
         revision = revision + 1,
         updated_at = now()
   where event_id = p_event_id
     and revision = p_revision
     and (prepared_at is null
          or (p_draft -> 'time') is not distinct from (draft -> 'time'))
  returning revision into v_revision;

  if found then
    return jsonb_build_object('result', 'saved', 'revision', v_revision);
  end if;
  select revision
    into v_revision
    from public.webinar_manager_events
   where event_id = p_event_id;
  if not found then
    return jsonb_build_object('result', 'missing');
  end if;
  if v_revision = p_revision then
    -- The revision matched, so the start time was the reason.
    return jsonb_build_object('result', 'locked');
  end if;
  return jsonb_build_object('result', 'stale');
end;
$$;

comment on function public.webinar_manager_save(text, jsonb, bigint) is
  'W3 Webinar Manager: replace a webinar''s draft only while its revision equals p_revision (then revision + 1), and, once Mailchimp was prepared, only with the same start time: {"result":"saved","revision":n}, {"result":"stale"}, {"result":"locked"} or {"result":"missing"}. Raises 22023 for malformed input; the table refuses a draft over 64 KB or with another date. Server only (service_role).';

-- ------------------------------------------------------------
-- webinar_manager_publish: the draft at p_revision goes live
-- Copies the draft to the published copy, stamps published_at and
-- makes the webinar the current one, in one transaction:
-- {"result":"published"}, {"result":"stale"} (the draft changed
-- since: nothing changes) or {"result":"missing"}. The revision
-- stays: publishing does not change the draft.
-- ------------------------------------------------------------
create function public.webinar_manager_publish(
  p_event_id text,
  p_revision bigint
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
begin
  if p_event_id is null
     or p_event_id !~ '^webinar-[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    raise exception 'webinar_manager_publish: p_event_id is not an event id'
      using errcode = 'invalid_parameter_value';
  end if;
  if p_revision is null or p_revision < 1 then
    raise exception 'webinar_manager_publish: p_revision must be 1 or more'
      using errcode = 'invalid_parameter_value';
  end if;

  update public.webinar_manager_events
     set published = draft,
         published_at = now(),
         updated_at = now()
   where event_id = p_event_id
     and revision = p_revision;

  if not found then
    if exists (select 1
                 from public.webinar_manager_events
                where event_id = p_event_id) then
      return jsonb_build_object('result', 'stale');
    end if;
    return jsonb_build_object('result', 'missing');
  end if;

  update public.webinar_manager_current
     set event_id = p_event_id,
         updated_at = now()
   where singleton;
  if not found then
    raise exception 'webinar_manager_publish: the webinar_manager_current row is missing'
      using errcode = 'no_data_found';
  end if;

  return jsonb_build_object('result', 'published');
end;
$$;

comment on function public.webinar_manager_publish(text, bigint) is
  'W3 Webinar Manager: copy the draft to the published copy only while its revision equals p_revision, stamp published_at and make the webinar current: {"result":"published"}, {"result":"stale"} or {"result":"missing"}. Raises 22023 for malformed input, P0002 if the current row is missing (nothing is kept). Server only (service_role).';

-- ------------------------------------------------------------
-- webinar_manager_mark_prepared: Mailchimp is being prepared from the
-- draft at p_revision (set once; the first time stays)
-- {"result":"marked"} (prepared_at set now, or kept),
-- {"result":"stale"} (the draft changed after the owner's page read
-- it: nothing changes, and the app sends nothing to Mailchimp) or
-- {"result":"missing"}. Bound to the revision, so a save that came in
-- after the page was read is never locked in unseen; from then on
-- webinar_manager_save refuses another start time.
-- ------------------------------------------------------------
create function public.webinar_manager_mark_prepared(
  p_event_id text,
  p_revision bigint
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
begin
  if p_event_id is null
     or p_event_id !~ '^webinar-[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    raise exception 'webinar_manager_mark_prepared: p_event_id is not an event id'
      using errcode = 'invalid_parameter_value';
  end if;
  if p_revision is null or p_revision < 1 then
    raise exception 'webinar_manager_mark_prepared: p_revision must be 1 or more'
      using errcode = 'invalid_parameter_value';
  end if;

  update public.webinar_manager_events
     set prepared_at = coalesce(prepared_at, now()),
         updated_at = case when prepared_at is null then now()
                           else updated_at end
   where event_id = p_event_id
     and revision = p_revision;

  if found then
    return jsonb_build_object('result', 'marked');
  end if;
  if exists (select 1
               from public.webinar_manager_events
              where event_id = p_event_id) then
    return jsonb_build_object('result', 'stale');
  end if;
  return jsonb_build_object('result', 'missing');
end;
$$;

comment on function public.webinar_manager_mark_prepared(text, bigint) is
  'W3 Webinar Manager: set prepared_at once (coalesce: the first time stays), only while the draft''s revision equals p_revision: {"result":"marked"}, {"result":"stale"} or {"result":"missing"}; from then on webinar_manager_save refuses another start time. Raises 22023 for malformed input. Server only (service_role).';

-- ------------------------------------------------------------
-- webinar_manager_switch_off: no current webinar (the webinar pages
-- go dormant); the webinars themselves stay
-- ------------------------------------------------------------
create function public.webinar_manager_switch_off()
returns void
language plpgsql
volatile
security invoker
set search_path = ''
as $$
begin
  update public.webinar_manager_current
     set event_id = null,
         updated_at = now()
   where singleton;
  if not found then
    raise exception 'webinar_manager_switch_off: the webinar_manager_current row is missing'
      using errcode = 'no_data_found';
  end if;
end;
$$;

comment on function public.webinar_manager_switch_off() is
  'W3 Webinar Manager: set the current webinar to none, so the webinar pages go dormant (404). Never deletes a webinar. Raises P0002 if the current row is missing. Server only (service_role).';

-- ------------------------------------------------------------
-- Function rights: PostgreSQL lets PUBLIC execute a new function, and
-- Supabase's default privileges add anon, authenticated and
-- service_role. Only service_role keeps EXECUTE.
-- ------------------------------------------------------------
revoke execute on function
  public.webinar_manager_live(),
  public.webinar_manager_get(text),
  public.webinar_manager_list(),
  public.webinar_manager_create(text, jsonb),
  public.webinar_manager_save(text, jsonb, bigint),
  public.webinar_manager_publish(text, bigint),
  public.webinar_manager_mark_prepared(text, bigint),
  public.webinar_manager_switch_off()
  from public, anon, authenticated;

grant execute on function
  public.webinar_manager_live(),
  public.webinar_manager_get(text),
  public.webinar_manager_list(),
  public.webinar_manager_create(text, jsonb),
  public.webinar_manager_save(text, jsonb, bigint),
  public.webinar_manager_publish(text, bigint),
  public.webinar_manager_mark_prepared(text, bigint),
  public.webinar_manager_switch_off()
  to service_role;

-- Let PostgREST see the new functions at once. NOTIFY is delivered
-- only when the transaction commits.
notify pgrst, 'reload schema';

commit;
