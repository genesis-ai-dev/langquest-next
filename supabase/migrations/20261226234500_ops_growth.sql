-- The ops dashboard's new people and retention (docs/admin.md, New people and
-- who stays; docs/decisions/2026-12-26-new-people-and-retention-by-week.md):
-- how many people start with LangQuest Next each week, apart for those who come
-- from LangQuest v2, how many use it each week, and how many of each week's new
-- people still use it in the weeks after.
--
-- Counted, never named: the tables below hold numbers by week and no id. What a
-- phone recorded leaves after 90 days (diag.prune), so a week is counted while
-- its records are here, again every hour for 11 weeks, and then stays as it is.
--
-- Weeks start on Monday, UTC.

-- LangQuest's own accounts, which would hide what the people we serve do. An
-- account of a Global Viewer, of ops.watch_ignored or with our email domain is
-- ours without being listed here (diag.growth_ours).
create table if not exists ops.team_accounts (
  profile_id text primary key,
  note text not null,
  added_at timestamptz not null default now()
);
alter table ops.team_accounts enable row level security;
revoke all on ops.team_accounts from public, anon, authenticated, service_role;

-- The developers' accounts, by the names they commit to this repository with, and test accounts.
insert into ops.team_accounts (profile_id, note)
select p.id, 'A LangQuest developer or a test account, by its name (20261226234500_ops_growth.sql)'
from public.profiles p
where regexp_replace(lower(p.display_name), '[^a-z]', '', 'g') ~ '^(calebkoster|carlsauder|ryder$|ryderwishart|testryder|keean|testuser)'
on conflict (profile_id) do nothing;

-- People by the week they started: how many, and how many of them took each first step.
create table if not exists diag.growth_starts (
  start_week date not null,
  v2 boolean not null,
  people integer not null,
  joined integer not null,
  opened integer not null,
  worked integer not null,
  again integer not null,
  primary key (start_week, v2)
);
-- Of the people who started in start_week: how many used the app in week, how many of those also
-- used it the week before (kept), and how many used it the week before and not in this one (stopped).
create table if not exists diag.growth_weeks (
  week date not null,
  start_week date not null,
  v2 boolean not null,
  active integer not null,
  kept integer not null,
  stopped integer not null,
  primary key (week, start_week, v2)
);
do $$
declare t text;
begin
  foreach t in array array['growth_starts', 'growth_weeks'] loop
    execute format('alter table diag.%I enable row level security', t);
    execute format('revoke all on diag.%I from public, anon, authenticated, service_role', t);
  end loop;
end $$;

-- ---- who is counted --------------------------------------------------------------------------

-- The accounts that are LangQuest's own: the listed ones, the Global Viewers, those the watch for
-- user issues ignores (the store review account, Claude's test account), those with our email domain,
-- and the accounts whose every organization one of these started (a demo or a test with ourselves).
create or replace function diag.growth_ours() returns setof text
language sql stable security definer set search_path = '' as $$
  with own as materialized (
    select t.profile_id as id from ops.team_accounts t
    union select w.profile_id from ops.watch_ignored w
    union select g.profile_id::text from public.global_viewers g
    union select u.id::text from auth.users u where lower(u.email::text) like '%@frontierrnd.com'
  )
  select own.id from own
  union
  select m.profile_id from public.org_memberships m left join public.org_bootstraps b on b.org_id = m.org_id
  group by m.profile_id having bool_and(coalesce(b.actor_id in (select own.id from own), false));
$$;
revoke all on function diag.growth_ours() from public, anon, authenticated, service_role;

-- Each account and the person it belongs to. A person who made more than one account in a few days
-- (24 accounts on one training day were 11 names) counts once: accounts with the same name, each made at
-- most 7 days after the one before, are one person, who started with the first. They come from v2 when
-- one of the accounts does: made by signing in with a v2 password (v2_import.arrivals), or confirmed as
-- the same person (v2_import.people_links).
create or replace function diag.growth_accounts() returns table (account text, person text, start_week date, started_at timestamptz, v2 boolean)
language sql stable security definer set search_path = '' as $$
  with a as (
    select u.id::text as id, u.created_at,
           coalesce(nullif(lower(regexp_replace(btrim(p.display_name), '\s+', ' ', 'g')), ''), u.id::text) as name,
           exists (select 1 from v2_import.arrivals r where r.profile_id = u.id::text)
             or exists (select 1 from v2_import.people_links l where l.next_id = u.id::text and l.active) as v2
    from auth.users u left join public.profiles p on p.id = u.id::text
    where u.created_at is not null and u.id::text not in (select o.id from diag.growth_ours() o(id))
  ),
  gap as (
    select a.*, case when a.created_at - lag(a.created_at) over (partition by a.name order by a.created_at, a.id) <= interval '7 days' then 0 else 1 end as fresh
    from a
  ),
  grouped as (select g.*, sum(g.fresh) over (partition by g.name order by g.created_at, g.id) as nth from gap g)
  select g.id, first_value(g.id) over w, date_trunc('week', min(g.created_at) over w at time zone 'utc')::date,
         min(g.created_at) over w, bool_or(g.v2) over w
  from grouped g
  window w as (partition by g.name, g.nth order by g.created_at, g.id rows between unbounded preceding and unbounded following);
$$;
revoke all on function diag.growth_accounts() from public, anon, authenticated, service_role;

-- ---- the count every hour ----------------------------------------------------------------------

-- Counts the weeks of the last p_days again. Someone used the app in a week when, by the phone's clock,
-- it recorded them opening the app or a language, recording, listening, or sending work, or when a
-- recording of theirs arrived. What an app left open does by itself (a sync that sends nothing, renewing
-- a sign-in) is no use. A phone that was offline sends its records later: the week they were made gains them.
create or replace function diag.growth_fill(p_days integer default 77) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_started timestamptz := clock_timestamp();
  v_from date := date_trunc('week', now() at time zone 'utc' - make_interval(days => greatest(coalesce(p_days, 77), 7)))::date;
  v_n jsonb;
  v_state text;
  v_message text;
begin
  -- One count at a time: a run that finds another still counting leaves it.
  if not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtext('diag.growth_fill')) then
    insert into diag.job_runs (job, started_at, ms, outcome, n) values ('ops_growth', v_started, 0, 'ok', '{"skipped": 1}');
    return '{"skipped":1}'::jsonb;
  end if;
  begin
    delete from diag.growth_weeks g where g.week >= v_from;
    delete from diag.growth_starts g where g.start_week >= v_from;
    with acc as materialized (select * from diag.growth_accounts()),
    -- What the records and the recordings say of each account, by the day it was made.
    seen as materialized (
      select a.person, a.start_week, a.v2,
             greatest(date_trunc('week', least(r.at, r.received_at) at time zone 'utc')::date, a.start_week) as week,
             r.kind in ('open', 'load', 'fill') and r.stream_id not like '\_%' and r.org_id not like '\_%' as opened,
             (r.kind = 'sync' and coalesce((r.n->>'pushed')::numeric, 0) > 0 and r.stream_id not like '\_%' and r.org_id not like '\_%')
               or (r.kind = 'audio' and coalesce((r.n->>'takes')::numeric, 0) > 0) as worked
      from diag.records r join acc a on a.account = r.delivered_by
      where r.kind in ('open', 'load', 'fill', 'audio', 'error', 'expected')
         or (r.kind = 'auth' and coalesce(r.t->>'op', '') not in ('renew', 'outbox', 'ended', 'courier'))
         or (r.kind = 'sync' and coalesce((r.n->>'pushed')::numeric, 0) > 0)
      union all
      select a.person, a.start_week, a.v2, greatest(date_trunc('week', p.day::timestamp)::date, a.start_week), true, true
      from diag.upload_people p join acc a on a.account = p.actor_id where p.app
    ),
    person as (
      select a.person, a.start_week, a.v2,
             bool_or(exists (select 1 from public.org_memberships m where m.profile_id = a.account)) as joined
      from acc a group by 1, 2, 3
    ),
    steps as (
      select s.person, bool_or(s.opened) as opened, bool_or(s.worked) as worked, bool_or(s.week > s.start_week) as again
      from seen s group by 1
    ),
    starts as (
      insert into diag.growth_starts (start_week, v2, people, joined, opened, worked, again)
      select p.start_week, p.v2, count(*), count(*) filter (where p.joined or s.opened or s.worked), count(*) filter (where s.opened or s.worked),
             count(*) filter (where s.worked), count(*) filter (where s.again)
      from person p left join steps s on s.person = p.person
      where p.start_week >= v_from group by 1, 2
      returning people
    ),
    uses as materialized (select distinct s.person, s.start_week, s.v2, s.week from seen s),
    -- Each week someone used the app, and the week after it, where they may have stopped.
    pairs as (
      select u.week, u.start_week, u.v2, u.person, true as here,
             exists (select 1 from uses b where b.person = u.person and b.week = u.week - 7) as before
      from uses u
      union all
      select u.week + 7, u.start_week, u.v2, u.person, false, true
      from uses u where u.week + 7 <= date_trunc('week', now() at time zone 'utc')::date
        and not exists (select 1 from uses b where b.person = u.person and b.week = u.week + 7)
    ),
    weeks as (
      insert into diag.growth_weeks (week, start_week, v2, active, kept, stopped)
      select p.week, p.start_week, p.v2, count(*) filter (where p.here), count(*) filter (where p.here and p.before), count(*) filter (where not p.here)
      from pairs p where p.week >= v_from group by 1, 2, 3
      returning active
    )
    -- Each insert above runs once whether or not this reads it (a data-modifying WITH).
    select jsonb_build_object(
      'people', (select count(distinct a.person) from acc a), 'accounts', (select count(*) from acc),
      'ours', (select count(*) from auth.users u where u.id::text in (select o.id from diag.growth_ours() o(id))),
      -- People the v2 import names who have no account here yet.
      'v2Waiting', (select count(*) from public.profiles p
        where not exists (select 1 from auth.users u where u.id::text = p.id)
          and not exists (select 1 from v2_import.people_links l where l.v2_id = p.id and l.active)),
      'v2Here', (select count(distinct a.person) from acc a where a.v2),
      'starts', (select count(*) from starts), 'weeks', (select count(*) from weeks)) into v_n;

    insert into diag.job_runs (job, started_at, ms, outcome, n)
    values ('ops_growth', v_started, (extract(epoch from clock_timestamp() - v_started) * 1000)::int, 'ok', v_n);
    return v_n;
  exception when query_canceled or others then
    -- What the block did is undone; the run says so, after it, so it stays (20261204110000_job_runs_tell_more.sql).
    get stacked diagnostics v_state = returned_sqlstate, v_message = message_text;
    raise warning 'diag.growth_fill failed: % %', v_state, v_message;
    insert into diag.job_runs (job, started_at, ms, outcome, n, error_class)
    values ('ops_growth', v_started, (extract(epoch from clock_timestamp() - v_started) * 1000)::int, 'error', '{}', v_state);
    return jsonb_build_object('error', v_state);
  end;
end $$;
revoke all on function diag.growth_fill(integer) from public, anon, authenticated, service_role;

insert into diag.job_schedule (job, every, slack, runs_on) values
  ('ops_growth', interval '1 hour', interval '1 hour', 'pg_cron, langquest-ops-growth, in the database')
on conflict (job) do update set every = excluded.every, slack = excluded.slack, runs_on = excluded.runs_on;

-- ---- what the page reads -----------------------------------------------------------------------

-- The last 26 weeks, and the last run's totals. `v2Here` and `v2Waiting`: people from v2 with an account
-- here, and people the import names who have none yet. `ours`: LangQuest's own accounts, left out.
create or replace function diag.ops_growth() returns jsonb
language sql stable security definer set search_path = '' as $$
  with run as (
    select j.started_at, j.n from diag.job_runs j where j.job = 'ops_growth' and j.outcome = 'ok' and not (j.n ? 'skipped')
    order by j.started_at desc limit 1
  ),
  span as (select date_trunc('week', now() at time zone 'utc')::date as this, date_trunc('week', now() at time zone 'utc')::date - 25 * 7 as first)
  select jsonb_build_object(
    'countedAt', (select started_at from run),
    'thisWeek', (select to_char(this, 'YYYY-MM-DD') from span),
    'people', (select (n->>'people')::int from run), 'accounts', (select (n->>'accounts')::int from run), 'ours', (select (n->>'ours')::int from run),
    'v2Here', (select (n->>'v2Here')::int from run), 'v2Waiting', (select (n->>'v2Waiting')::int from run),
    'starts', (select coalesce(jsonb_agg(jsonb_build_object('week', to_char(g.start_week, 'YYYY-MM-DD'), 'v2', g.v2, 'people', g.people,
        'joined', g.joined, 'opened', g.opened, 'worked', g.worked, 'again', g.again) order by g.start_week, g.v2), '[]'::jsonb)
      from diag.growth_starts g, span where g.start_week >= span.first),
    'weeks', (select coalesce(jsonb_agg(jsonb_build_object('week', to_char(g.week, 'YYYY-MM-DD'), 'start', to_char(g.start_week, 'YYYY-MM-DD'),
        'v2', g.v2, 'active', g.active, 'kept', g.kept, 'stopped', g.stopped) order by g.week, g.start_week, g.v2), '[]'::jsonb)
      from diag.growth_weeks g, span where g.week >= span.first)
  )
$$;
revoke all on function diag.ops_growth() from public, anon, authenticated, service_role;
grant execute on function diag.ops_growth() to diag_reader;
-- The same answers the page gives, for Claude's reads (20261121194800_claude_readers.sql).
grant execute on function diag.ops_growth() to claude_reader;

-- It needs no secret, so a reset keeps it (server/cronSmoke.sql).
do $$
begin
  perform cron.unschedule(j.jobid) from cron.job j where j.jobname = 'langquest-ops-growth';
  perform cron.schedule('langquest-ops-growth', '21 * * * *', $job$
    select diag.growth_fill();
  $job$);
end $$;

-- Every week that still has records: the first is the week of 2026-10-05, when the app opened.
do $$ begin perform diag.growth_fill(90); end $$;
