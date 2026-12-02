-- ============================================================
-- 004 ROLLBACK — Webinar Manager (sprint W3)
-- Apply by hand via Supabase dashboard → SQL Editor, as the
-- postgres role, the whole file in one run.
--
-- !!! THIS DESTROYS DATA !!!
-- Dropping the two tables deletes every webinar the manager holds:
-- every draft, every published copy (the words, the date and time,
-- the Zoom, replay and offer details) and which webinar is live.
-- Nothing in this file can bring them back.
--
-- Run it ONLY when ALL of these hold:
--   1. The owner has approved this recovery for this environment.
--   2. Writers and readers have stopped there: BF_WEBINAR_MANAGER is
--      off (classic mode) on every deployment that uses this project,
--      or the app is back on W2, and nobody is using /report/webinar.
--      Otherwise, in manager mode, every webinar page answers "not
--      available" (and its routes 503) once the last good answer
--      cached per server (10 minutes at most) runs out, and the
--      manager page fails.
--   3. A backup taken AFTER writers stopped is verified (the
--      project's Supabase backup or PITR point, named in the change
--      record), and the webinars are kept, for example as an export
--      of this query, stored like a server secret (it holds the Zoom
--      links):
--        select event_id, revision, prepared_at, published_at,
--               draft, published
--          from public.webinar_manager_events
--         order by event_id;
--   4. It has been rehearsed on TEST first.
--
-- Prefer NOT running it: the schema is additive, and in classic mode
-- (or after an app rollback) it simply stays unused. Rolling the app
-- back does not need this file.
--
-- One transaction, no IF EXISTS, no CASCADE: if an object is missing
-- or anything else depends on one, the run fails and nothing is
-- dropped.
-- Change record: docs/database-changes/W3-webinar-manager.md
-- ============================================================

begin;

drop function public.webinar_manager_switch_off();
drop function public.webinar_manager_mark_prepared(text, bigint);
drop function public.webinar_manager_publish(text, bigint);
drop function public.webinar_manager_save(text, jsonb, bigint);
drop function public.webinar_manager_create(text, jsonb);
drop function public.webinar_manager_list();
drop function public.webinar_manager_get(text);
drop function public.webinar_manager_live();

-- The tables' constraints, comments and rights go with them. The
-- current row first: its foreign key references the webinars.
drop table public.webinar_manager_current;
drop table public.webinar_manager_events;

-- Let PostgREST forget the functions at once (delivered on commit).
notify pgrst, 'reload schema';

commit;
