-- The accounts the watch for user issues leaves out (ops.watch_ignored: the store review account that
-- Google Play's pre-launch robot signs in with, Claude's production test account), for the app's Worker:
-- their requests to Bible Brain's routes are counted but not timed (apps/web/worker/requestTally.ts,
-- LAN-382). On 2026-12-09 the robot's one look at the reference language page asked about 150 languages'
-- Bible lists at once, each a first ask of the day, and its slow minute alone raised "An app Worker route
-- is slow" for the Bible routes. Only ids, only to the service role.
create or replace function public.watch_ignored_profiles() returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(w.profile_id order by w.profile_id), '{}') from ops.watch_ignored w
$$;
revoke all on function public.watch_ignored_profiles from public, anon, authenticated;
grant execute on function public.watch_ignored_profiles to service_role;
