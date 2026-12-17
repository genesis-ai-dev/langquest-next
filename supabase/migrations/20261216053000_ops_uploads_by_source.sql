-- The Uploads page shows the LangQuest Next app and LangQuest v2 apart
-- (docs/decisions/2026-12-16-uploads-by-source-and-language-trends.md): a person reads the app's
-- few recordings on their own scale, not as a sliver at the foot of v2's bars. The page had the
-- app's share of each day's arrivals only; this adds it to the days they were recorded
-- (`days[].recordedApp`), and to each language the app sent to, by the day it arrived
-- (`langs[].appDays`, 56 days, the oldest first: the last is today, UTC; absent for a language
-- with only v2). Read only, from the counts diag.ops_uploads_fill() keeps; nothing else changes.

create or replace function diag.ops_uploads() returns jsonb
language sql stable security definer set search_path = '' as $$
  with today as (select (now() at time zone 'utc')::date as d),
  arr as (select a.org_id, a.stream_id, a.app, a.day, a.lag, a.n from diag.upload_arrivals a, today t where a.day > t.d - 63),
  rec as (select r.org_id, r.stream_id, r.app, r.day, r.hour, r.n from diag.upload_recorded r, today t where r.day > t.d - 56),
  fil as (select f.day, sum(f.n) as n, sum(f.bytes) as bytes from diag.upload_files f, today t where f.day > t.d - 56 group by 1),
  arr_day as (select day, sum(n) as n, sum(n) filter (where app) as app from arr group by 1),
  rec_day as (select day, sum(n) as n, sum(n) filter (where app) as app from rec group by 1),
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
  -- Arrived, a day each, the last 56 days: 0 is today.
  lang_arrived as (
    select g.org_id, g.stream_id, jsonb_agg(coalesce(a.n, 0) order by s.i desc) as v
    from langs g cross join generate_series(0, 55) s(i)
    left join (select x.org_id, x.stream_id, t.d - x.day as i, sum(x.n) as n from arr x, today t where x.day > t.d - 56 group by 1, 2, 3) a
      on a.org_id = g.org_id and a.stream_id = g.stream_id and a.i = s.i
    group by 1, 2
  ),
  -- Arrived from the LangQuest Next app, a day each, the last 56 days: 0 is today. Only for a language the app sent to.
  lang_app as (
    select g.org_id, g.stream_id, jsonb_agg(coalesce(a.n, 0) order by s.i desc) as v
    from langs g cross join generate_series(0, 55) s(i)
    left join (select x.org_id, x.stream_id, t.d - x.day as i, sum(x.n) as n from arr x, today t where x.day > t.d - 56 and x.app group by 1, 2, 3) a
      on a.org_id = g.org_id and a.stream_id = g.stream_id and a.i = s.i
    where g.app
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
        'recordedApp', coalesce(r.app, 0),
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
        'people', coalesce(lp.n, 0), 'weeks', lw.v, 'recorded', ld.v, 'hours', lh.v, 'arrivedDays', la.v, 'appDays', lapp.v
      ) order by coalesce(g.prior4, 0) desc, coalesce(g.w0, 0) desc, g.org_id, g.stream_id), '[]'::jsonb)
      from langs g
      left join diag.upload_languages ul on ul.org_id = g.org_id and ul.stream_id = g.stream_id
      left join lang_people lp on lp.org_id = g.org_id and lp.stream_id = g.stream_id
      join lang_weeks lw on lw.org_id = g.org_id and lw.stream_id = g.stream_id
      join lang_days ld on ld.org_id = g.org_id and ld.stream_id = g.stream_id
      join lang_hours lh on lh.org_id = g.org_id and lh.stream_id = g.stream_id
      join lang_arrived la on la.org_id = g.org_id and la.stream_id = g.stream_id
      left join lang_app lapp on lapp.org_id = g.org_id and lapp.stream_id = g.stream_id)
  )
$$;
revoke all on function diag.ops_uploads() from public, anon, authenticated, service_role;
grant execute on function diag.ops_uploads() to diag_reader;
-- The same answers the page gives, for Claude's reads (20261121194800_claude_readers.sql).
grant execute on function diag.ops_uploads() to claude_reader;
