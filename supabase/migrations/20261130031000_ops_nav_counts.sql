-- Each ops dashboard page's number of lines, one value a day
-- (docs/decisions/2026-11-18-ops-dashboard-menu-and-overview.md, amended
-- 2026-11-30): the menu shows beside each page's dot how many lines the page
-- lists, and a small line of the last 7 days, so an admin sees whether the
-- count goes up or down.
--
-- 1. ops.nav_counts: one row for each page and UTC day. The watch for user
--    issues (every 15 minutes) writes the page's count as the dashboard's
--    Worker counts it now (apps/admin/src/navCounts.ts), so the day keeps its
--    last count. Rows older than 60 days go.
-- 2. public.ops_nav_counts_seen(p): the watch's write, for service_role only.
-- 3. diag.ops_nav_counts(): the last 8 days, for the page's Worker (diag_reader).
-- Counts and page ids only: never a line's words, a person or a device.

create table if not exists ops.nav_counts (
  day date not null,
  -- A page of the menu: apps/admin/src/pageOps.ts GROUPS id.
  section text not null check (section ~ '^[a-z0-9_]{1,40}$'),
  count integer not null check (count between 0 and 100000),
  at timestamptz not null default now(),
  primary key (day, section)
);
alter table ops.nav_counts enable row level security;

-- p: { "<page id>": count, ... } as the dashboard's Worker counted it a moment ago. Answers how many pages it kept.
create or replace function public.ops_nav_counts_seen(p jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_n int;
begin
  if p is null or jsonb_typeof(p) <> 'object' then return 0; end if;
  with x as (
    select e.key as section, (e.value #>> '{}')::numeric as n
    from jsonb_each(p) e
    where e.key ~ '^[a-z0-9_]{1,40}$' and jsonb_typeof(e.value) = 'number'
    limit 60
  ), put as (
    insert into ops.nav_counts (day, section, count, at)
    select (now() at time zone 'UTC')::date, x.section, x.n::int, now()
    from x where x.n between 0 and 100000 and x.n = trunc(x.n)
    on conflict (day, section) do update set count = excluded.count, at = excluded.at
    returning 1
  )
  select count(*)::int into v_n from put;
  delete from ops.nav_counts where day < (now() at time zone 'UTC')::date - 60;
  return v_n;
end $$;
revoke all on function public.ops_nav_counts_seen from public, anon, authenticated;
grant execute on function public.ops_nav_counts_seen to service_role;

-- For the dashboard: each page's count on each of the last 8 UTC days, today last: { "<page id>": [[day, count], ...] }.
create or replace function diag.ops_nav_counts() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(x.section, x.days), '{}'::jsonb) from (
    select c.section, jsonb_agg(jsonb_build_array(c.day, c.count) order by c.day) as days
    from ops.nav_counts c
    where c.day >= (now() at time zone 'UTC')::date - 7
    group by c.section
  ) x
$$;
revoke all on function diag.ops_nav_counts from public;
grant execute on function diag.ops_nav_counts to diag_reader;
