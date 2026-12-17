-- The event log is append-only for every role (PLAN.md section 4, server/README.md), and a truncate is
-- refused too (LAN-441).
--
-- The baseline refuses UPDATE and DELETE with two row triggers (events_no_update, events_no_delete). A row
-- trigger does not fire on TRUNCATE, so one TRUNCATE public.events by anyone with a database login emptied the
-- whole log: every recording, review and translation of every language. Supabase's default privileges also
-- give anon and authenticated (the roles of the app's API) TRUNCATE on every table a migration makes in
-- public; production held it on public.events and 20 other tables. The API never issues a TRUNCATE, so no
-- part of the app needs the right.
--
-- 1. A statement trigger refuses a truncate of the log, for every role, the owner too, as the row triggers do.
create trigger events_no_truncate before truncate on public.events
  for each statement execute function public.events_immutable();

-- 2. No role of the API holds the right on the log, and anon and authenticated hold it on no table of
--    public, now or on a table a later migration makes.
revoke truncate on public.events from public, anon, authenticated, service_role;
revoke truncate on all tables in schema public from anon, authenticated;
alter default privileges for role postgres in schema public revoke truncate on tables from anon, authenticated;
