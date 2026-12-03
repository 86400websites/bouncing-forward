-- ============================================================
-- 003 ROLLBACK — Webinar report (sprint W2)
-- Apply by hand via Supabase dashboard → SQL Editor, as the
-- postgres role, the whole file in one run.
--
-- !!! THIS DESTROYS DATA !!!
-- Dropping the two tables deletes every collected visit and
-- registration count, for EVERY campaign. Nothing in this file can
-- bring them back.
--
-- Run it ONLY when ALL of these hold:
--   1. The owner has approved this recovery for this environment.
--   2. Writers have stopped there: BF_REPORT_COLLECT is off (or the
--      app is back on W1) and nobody is using /report. Otherwise the
--      next arrival or sign-up fails against the missing objects
--      (W1's sign-up result is unaffected) and a reset cannot run.
--   3. A backup taken AFTER writers stopped is verified (the
--      project's Supabase backup or PITR point, named in the change
--      record), and the report's numbers are kept, for example as an
--      export of these two aggregate queries (no person codes):
--        select campaign, source, count(*) as visits
--          from public.webinar_report_visits
--         group by campaign, source order by campaign, source;
--        select campaign, first_source, count(*) as people,
--               count(registered_at) as registered
--          from public.webinar_report_people
--         group by campaign, first_source order by campaign, first_source;
--   4. It has been rehearsed on TEST first.
--
-- Prefer NOT running it: the schema is additive, and after an app
-- rollback it simply stays unused. Rolling the app back does not
-- need this file.
--
-- One transaction, no IF EXISTS, no CASCADE: if an object is missing
-- or anything else depends on one, the run fails and nothing is
-- dropped.
-- Change record: docs/database-changes/W2-webinar-report.md
-- ============================================================

begin;

drop function public.webinar_report_reset(text, text);
drop function public.webinar_report_summary(text);
drop function public.webinar_report_marker(text);
drop function public.webinar_report_add_signup(text, text, text, boolean);
drop function public.webinar_report_add_visit(text, text);

-- The tables' indexes, constraints, comments and rights go with them.
drop table public.webinar_report_people;
drop table public.webinar_report_visits;

-- Last: the tables' column defaults depended on it.
drop sequence public.webinar_report_stamp;

-- Let PostgREST forget the functions at once (delivered on commit).
notify pgrst, 'reload schema';

commit;
