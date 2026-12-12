-- The ops dashboard's Uploads page (docs/admin.md, Uploads;
-- docs/decisions/2026-12-11-ops-dashboard-uploads-page.md): recordings and
-- files arriving from every organization and language, from the LangQuest Next
-- app and from LangQuest v2 through the v2 import, for Global Viewers.
--
-- public.events has no index on received_at, and adding one would lock the
-- log while it builds (decision 161). So the database counts uploads as they
-- arrive, every 10 minutes, into five small tables, reading each stream's new
-- events through its (org_id, stream_id, server_seq) key from where the last
-- count stopped. The page reads only the small tables.
--
-- Counts only. Organizations and languages are named, as the rest of the page
-- names them; people are counted from their profile ids, never named, and
-- those ids leave after 60 days.
--
-- Days are UTC. "Arrived" is the server's time (received_at); "recorded" is
-- the event's own clock (the first part of its hlc): the phone's for the app,
-- v2's for imported work (docs/v2-import.md). A clock ahead of the server
-- counts as the arrival time.

-- Where each stream's count stopped.
create table if not exists diag.upload_cursors (
  org_id text not null,
  stream_id text not null,
  seq bigint not null,
  counted_at timestamptz not null default now(),
  primary key (org_id, stream_id)
);

-- Recordings by the day they arrived and how many days after they were made
-- (lag: 0 the same day, 1 one or two days, 3 three to six, 7 seven to 13, 14 later).
create table if not exists diag.upload_arrivals (
  org_id text not null,
  stream_id text not null,
  app boolean not null,
  day date not null,
  lag smallint not null check (lag in (0, 1, 3, 7, 14)),
  n integer not null,
  primary key (org_id, stream_id, app, day, lag)
);

-- Recordings by the day and the hour (UTC) they were made.
create table if not exists diag.upload_recorded (
  org_id text not null,
  stream_id text not null,
  app boolean not null,
  day date not null,
  hour smallint not null check (hour between 0 and 23),
  n integer not null,
  primary key (org_id, stream_id, app, day, hour)
);

-- Files (v1.BlobStored) by the day they arrived, and their bytes.
create table if not exists diag.upload_files (
  org_id text not null,
  stream_id text not null,
  day date not null,
  n integer not null,
  bytes bigint not null,
  primary key (org_id, stream_id, day)
);

-- Who added a recording on a day, to count people: a profile id, never a
-- name, kept 60 days.
create table if not exists diag.upload_people (
  org_id text not null,
  stream_id text not null,
  day date not null,
  actor_id text not null,
  app boolean not null,
  primary key (org_id, stream_id, day, actor_id, app)
);

-- Each language's last recording: when it arrived and when it was made.
create table if not exists diag.upload_languages (
  org_id text not null,
  stream_id text not null,
  last_arrived_at timestamptz not null,
  last_made_at timestamptz not null,
  primary key (org_id, stream_id)
);

do $$
declare t text;
begin
  foreach t in array array['upload_cursors', 'upload_arrivals', 'upload_recorded', 'upload_files', 'upload_people', 'upload_languages'] loop
    execute format('alter table diag.%I enable row level security', t);
    execute format('revoke all on diag.%I from public, anon, authenticated, service_role', t);
  end loop;
end $$;

-- ---- the count every 10 minutes --------------------------------------------------------------

-- Counts the events that arrived since the last count, at most p_budget of
-- them a run: the first runs count the whole log, the smallest streams first,
-- so a stream with a few new events never waits behind the old ones.
create or replace function diag.ops_uploads_fill(p_budget integer default 300000) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_started timestamptz := clock_timestamp();
  v_budget bigint := greatest(coalesce(p_budget, 300000), 1000);
  v_done bigint := 0;
  v_streams integer := 0;
  v_recordings bigint := 0;
  v_files bigint := 0;
  v_to bigint;
  v_r bigint;
  v_f bigint;
  v_state text;
  v_message text;
  s record;
begin
  -- One count at a time: a run that finds another still counting leaves it.
  if not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtext('diag.ops_uploads_fill')) then
    insert into diag.job_runs (job, started_at, ms, outcome, n) values ('ops_uploads', v_started, 0, 'ok', '{"skipped": 1}');
    return '{"skipped":1}'::jsonb;
  end if;
  begin
  for s in
    select c.org_id, c.stream_id, c.next_seq - 1 as top, coalesce(u.seq, 0) as seq
    from public.stream_cursors c left join diag.upload_cursors u on u.org_id = c.org_id and u.stream_id = c.stream_id
    where c.org_id <> '_person' and c.next_seq - 1 > coalesce(u.seq, 0)
    order by c.next_seq - 1 - coalesce(u.seq, 0), c.org_id, c.stream_id
  loop
    exit when v_done >= v_budget;
    v_to := least(s.top, s.seq + (v_budget - v_done));

    with ev as (
      select e.type, e.actor_id, e.received_at, e.id like 'v2:%' as v2, e.payload,
             least(e.received_at,
                   case when e.hlc ~ '^[0-9]{13,15}:' then pg_catalog.to_timestamp(split_part(e.hlc, ':', 1)::bigint / 1000.0)
                        else e.received_at end) as made
      from public.events e
      where e.org_id = s.org_id and e.stream_id = s.stream_id and e.server_seq > s.seq and e.server_seq <= v_to
        and e.type in ('v1.RecordingAdded', 'v1.BlobStored')
    ),
    rec as (
      select actor_id, not v2 as app, received_at, made,
             (received_at at time zone 'utc')::date as aday,
             (made at time zone 'utc')::date as mday,
             extract(hour from made at time zone 'utc')::smallint as mhour,
             case when received_at - made < interval '1 day' then 0
                  when received_at - made < interval '3 days' then 1
                  when received_at - made < interval '7 days' then 3
                  when received_at - made < interval '14 days' then 7 else 14 end::smallint as lag
      from ev where type = 'v1.RecordingAdded'
    ),
    a as (
      insert into diag.upload_arrivals (org_id, stream_id, app, day, lag, n)
      select s.org_id, s.stream_id, app, aday, lag, count(*) from rec group by app, aday, lag
      on conflict (org_id, stream_id, app, day, lag) do update set n = diag.upload_arrivals.n + excluded.n
      returning 1
    ),
    m as (
      insert into diag.upload_recorded (org_id, stream_id, app, day, hour, n)
      select s.org_id, s.stream_id, app, mday, mhour, count(*) from rec group by app, mday, mhour
      on conflict (org_id, stream_id, app, day, hour) do update set n = diag.upload_recorded.n + excluded.n
      returning 1
    ),
    p as (
      insert into diag.upload_people (org_id, stream_id, day, actor_id, app)
      select distinct s.org_id, s.stream_id, aday, actor_id, app from rec
      where actor_id is not null and aday > (now() at time zone 'utc')::date - 60
      on conflict do nothing
      returning 1
    ),
    l as (
      insert into diag.upload_languages (org_id, stream_id, last_arrived_at, last_made_at)
      select s.org_id, s.stream_id, max(received_at), max(made) from rec having count(*) > 0
      on conflict (org_id, stream_id) do update set
        last_arrived_at = greatest(diag.upload_languages.last_arrived_at, excluded.last_arrived_at),
        last_made_at = greatest(diag.upload_languages.last_made_at, excluded.last_made_at)
      returning 1
    ),
    f as (
      insert into diag.upload_files (org_id, stream_id, day, n, bytes)
      select s.org_id, s.stream_id, (received_at at time zone 'utc')::date, count(*),
             coalesce(sum(case when payload->>'size' ~ '^[0-9]{1,15}$' then (payload->>'size')::bigint end), 0)
      from ev where type = 'v1.BlobStored' group by 3
      on conflict (org_id, stream_id, day) do update set
        n = diag.upload_files.n + excluded.n, bytes = diag.upload_files.bytes + excluded.bytes
      returning 1
    )
    -- Each insert above runs once whether or not this reads it (a data-modifying WITH).
    select (select count(*) from rec), (select count(*) from ev where type = 'v1.BlobStored') into v_r, v_f;

    insert into diag.upload_cursors (org_id, stream_id, seq, counted_at) values (s.org_id, s.stream_id, v_to, now())
    on conflict (org_id, stream_id) do update set seq = excluded.seq, counted_at = excluded.counted_at;

    v_done := v_done + (v_to - s.seq);
    v_streams := v_streams + 1;
    v_recordings := v_recordings + v_r;
    v_files := v_files + v_f;
  end loop;

  delete from diag.upload_people where day <= (now() at time zone 'utc')::date - 60;

  insert into diag.job_runs (job, started_at, ms, outcome, n)
  values ('ops_uploads', v_started, (extract(epoch from clock_timestamp() - v_started) * 1000)::int, 'ok',
          jsonb_build_object('events', v_done, 'streams', v_streams, 'recordings', v_recordings, 'files', v_files));
  return jsonb_build_object('events', v_done, 'streams', v_streams, 'recordings', v_recordings, 'files', v_files);
  exception when query_canceled or others then
    -- What the block did is undone; the run says so, after it, so it stays (20261204110000_job_runs_tell_more.sql).
    get stacked diagnostics v_state = returned_sqlstate, v_message = message_text;
    raise warning 'diag.ops_uploads_fill failed: % %', v_state, v_message;
    insert into diag.job_runs (job, started_at, ms, outcome, n, error_class)
    values ('ops_uploads', v_started, (extract(epoch from clock_timestamp() - v_started) * 1000)::int, 'error', '{}', v_state);
    return jsonb_build_object('error', v_state);
  end;
end $$;
revoke all on function diag.ops_uploads_fill(integer) from public, anon, authenticated, service_role;

insert into diag.job_schedule (job, every, slack, runs_on) values
  ('ops_uploads', interval '10 minutes', interval '20 minutes', 'pg_cron, langquest-ops-uploads, in the database')
on conflict (job) do update set every = excluded.every, slack = excluded.slack, runs_on = excluded.runs_on;

-- ---- what the page reads ---------------------------------------------------------------------

-- The last 56 days in total, the last 7 days against the 4 weeks before, and
-- each language with a recording in the last 35 days: its weeks, its days and
-- hours of recording, and its people as a count. `behind` is the events not
-- counted yet (the first runs count the whole log).
create or replace function diag.ops_uploads() returns jsonb
language sql stable security definer set search_path = '' as $$
  with today as (select (now() at time zone 'utc')::date as d),
  arr as (select a.org_id, a.stream_id, a.app, a.day, a.lag, a.n from diag.upload_arrivals a, today t where a.day > t.d - 63),
  rec as (select r.org_id, r.stream_id, r.day, r.hour, r.n from diag.upload_recorded r, today t where r.day > t.d - 56),
  fil as (select f.day, sum(f.n) as n, sum(f.bytes) as bytes from diag.upload_files f, today t where f.day > t.d - 56 group by 1),
  arr_day as (select day, sum(n) as n, sum(n) filter (where app) as app from arr group by 1),
  rec_day as (select day, sum(n) as n from rec group by 1),
  langs as (
    select x.org_id, x.stream_id,
      sum(x.n) filter (where x.day > t.d - 7) as w0,
      sum(x.n) filter (where x.day <= t.d - 7) as prior4,
      bool_or(x.app) as app, bool_or(not x.app) as v2
    from arr x, today t where x.day > t.d - 35 group by 1, 2
  ),
  -- Arrived, a week each: 0 is the last 7 days, 7 the oldest.
  lang_weeks as (
    select g.org_id, g.stream_id, jsonb_agg(coalesce(w.n, 0) order by s.i desc) as v
    from langs g cross join generate_series(0, 7) s(i)
    left join (select x.org_id, x.stream_id, (t.d - x.day) / 7 as i, sum(x.n) as n from arr x, today t where x.day > t.d - 56 group by 1, 2, 3) w
      on w.org_id = g.org_id and w.stream_id = g.stream_id and w.i = s.i
    group by 1, 2
  ),
  -- Recorded, a day each, the last 42 days: 0 is today.
  lang_days as (
    select g.org_id, g.stream_id, jsonb_agg(coalesce(r.n, 0) order by s.i desc) as v
    from langs g cross join generate_series(0, 41) s(i)
    left join (select x.org_id, x.stream_id, t.d - x.day as i, sum(x.n) as n from rec x, today t where x.day > t.d - 42 group by 1, 2, 3) r
      on r.org_id = g.org_id and r.stream_id = g.stream_id and r.i = s.i
    group by 1, 2
  ),
  -- Recorded in the last 42 days, by the hour of the day (UTC).
  lang_hours as (
    select g.org_id, g.stream_id, jsonb_agg(coalesce(h.n, 0) order by s.i) as v
    from langs g cross join generate_series(0, 23) s(i)
    left join (select x.org_id, x.stream_id, x.hour as i, sum(x.n) as n from rec x, today t where x.day > t.d - 42 group by 1, 2, 3) h
      on h.org_id = g.org_id and h.stream_id = g.stream_id and h.i = s.i
    group by 1, 2
  ),
  lang_people as (
    select p.org_id, p.stream_id, count(distinct p.actor_id) as n from diag.upload_people p, today t where p.day > t.d - 7 group by 1, 2
  )
  select jsonb_build_object(
    'countedAt', (select max(j.started_at) from diag.job_runs j where j.job = 'ops_uploads' and j.outcome = 'ok' and not (j.n ? 'skipped')),
    'behind', (select coalesce(sum(greatest(c.next_seq - 1 - coalesce(u.seq, 0), 0)), 0)
               from public.stream_cursors c left join diag.upload_cursors u on u.org_id = c.org_id and u.stream_id = c.stream_id
               where c.org_id <> '_person'),
    'days', (select coalesce(jsonb_agg(jsonb_build_object(
        'day', to_char(t.d - s.i, 'YYYY-MM-DD'),
        'arrived', coalesce(a.n, 0), 'app', coalesce(a.app, 0), 'recorded', coalesce(r.n, 0),
        'files', coalesce(f.n, 0), 'bytes', coalesce(f.bytes, 0)
      ) order by s.i desc), '[]'::jsonb)
      from today t cross join generate_series(0, 55) s(i)
      left join arr_day a on a.day = t.d - s.i left join rec_day r on r.day = t.d - s.i left join fil f on f.day = t.d - s.i),
    'week', (select jsonb_build_object(
        'arrived', (select coalesce(sum(n), 0) from arr x where x.day > t.d - 7),
        'prior4', (select coalesce(sum(n), 0) from arr x where x.day <= t.d - 7 and x.day > t.d - 35),
        'app', (select coalesce(sum(n), 0) from arr x where x.day > t.d - 7 and x.app),
        'files', (select coalesce(sum(n), 0) from fil f where f.day > t.d - 7),
        'bytes', (select coalesce(sum(bytes), 0) from fil f where f.day > t.d - 7),
        'people', (select count(distinct p.actor_id) from diag.upload_people p where p.day > t.d - 7),
        'peopleApp', (select count(distinct p.actor_id) from diag.upload_people p where p.day > t.d - 7 and p.app),
        'languages', (select count(*) from langs g where g.w0 > 0),
        'orgs', (select count(distinct g.org_id) from langs g where g.w0 > 0),
        'languagesAll', (select count(*) from public.languages),
        'orgsAll', (select count(*) from public.org_bootstraps b
                    where not exists (select 1 from public.org_removals r where r.org_id = b.org_id and r.removed))
      ) from today t),
    -- How late the recordings that arrived in the last 28 days were, by lag bucket.
    'lag', (select coalesce(jsonb_object_agg(z.lag::text, z.n), '{}'::jsonb)
            from (select x.lag, sum(x.n) as n from arr x, today t where x.day > t.d - 28 group by 1) z),
    'langs', (select coalesce(jsonb_agg(jsonb_build_object(
        'orgId', g.org_id, 'org', diag._org_name(g.org_id),
        'languageId', g.stream_id,
        'name', coalesce((select coalesce(l.renamed, l.added_name) from public.languages l
                          where l.org_id = g.org_id and l.language_id = g.stream_id), diag._language_name(g.org_id, g.stream_id)),
        'app', g.app, 'v2', g.v2,
        'w0', coalesce(g.w0, 0), 'avg4', round(coalesce(g.prior4, 0) / 4.0),
        'lastArrivedAt', ul.last_arrived_at, 'lastMadeAt', ul.last_made_at,
        'people', coalesce(lp.n, 0), 'weeks', lw.v, 'recorded', ld.v, 'hours', lh.v
      ) order by coalesce(g.prior4, 0) desc, coalesce(g.w0, 0) desc, g.org_id, g.stream_id), '[]'::jsonb)
      from langs g
      left join diag.upload_languages ul on ul.org_id = g.org_id and ul.stream_id = g.stream_id
      left join lang_people lp on lp.org_id = g.org_id and lp.stream_id = g.stream_id
      join lang_weeks lw on lw.org_id = g.org_id and lw.stream_id = g.stream_id
      join lang_days ld on ld.org_id = g.org_id and ld.stream_id = g.stream_id
      join lang_hours lh on lh.org_id = g.org_id and lh.stream_id = g.stream_id)
  )
$$;
revoke all on function diag.ops_uploads() from public, anon, authenticated, service_role;
grant execute on function diag.ops_uploads() to diag_reader;
-- The same answers the page gives, for Claude's reads (20261121194800_claude_readers.sql).
grant execute on function diag.ops_uploads() to claude_reader;

-- It needs no secret, so a reset keeps it (server/cronSmoke.sql).
do $$
begin
  perform cron.unschedule(j.jobid) from cron.job j where j.jobname = 'langquest-ops-uploads';
  perform cron.schedule('langquest-ops-uploads', '6-59/10 * * * *', $job$
    select diag.ops_uploads_fill();
  $job$);
end $$;
