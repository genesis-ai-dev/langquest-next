-- The ops dashboard's Verse timings page (apps/admin/src/sources/timings.ts) draws a line of all chapters timed
-- since the batch run began (Caleb 2026-12-21). diag.ops_timings() now also gives the chapters saved each hour and
-- how many were saved before the first of those hours. The rest is as 20261217060000_ops_timings.sql made it.

create or replace function diag.ops_timings() returns jsonb
language sql stable security definer set search_path = '' as $$
  with chapters_in(book, n) as (values
    ('GEN',50),('EXO',40),('LEV',27),('NUM',36),('DEU',34),('JOS',24),('JDG',21),('RUT',4),('1SA',31),('2SA',24),('1KI',22),('2KI',25),
    ('1CH',29),('2CH',36),('EZR',10),('NEH',13),('EST',10),('JOB',42),('PSA',150),('PRO',31),('ECC',12),('SNG',8),('ISA',66),('JER',52),
    ('LAM',5),('EZK',48),('DAN',12),('HOS',14),('JOL',3),('AMO',9),('OBA',1),('JON',4),('MIC',7),('NAM',3),('HAB',3),('ZEP',3),('HAG',2),
    ('ZEC',14),('MAL',4),('MAT',28),('MRK',16),('LUK',24),('JHN',21),('ACT',28),('ROM',16),('1CO',16),('2CO',13),('GAL',6),('EPH',6),
    ('PHP',4),('COL',4),('1TH',5),('2TH',3),('1TI',6),('2TI',4),('TIT',3),('PHM',1),('HEB',13),('JAS',5),('1PE',5),('2PE',3),('1JN',5),
    ('2JN',1),('3JN',1),('JUD',1),('REV',22)
  ), jobs as (
    select j.*, coalesce(j.language, lower(left(j.bible_id, 3))) as lang,
           (select count(*) from public.timing_job_results r where r.job_id = j.id) as saved,
           -- A job's chapters: what its aligner counted once it started, else what its books hold.
           case when j.total > 0 then j.total
                else (select coalesce(sum(c.n), 0) from unnest(j.books) b join chapters_in c on c.book = b) end as planned
      from public.timing_jobs j where j.requested_by = 'timings-batch'
  ), results as (
    select r.ok, r.saved_at from public.timing_job_results r join jobs j on j.id = r.job_id
  ), pace as (
    -- Chapters a hour over the last 6 hours, or since the first chapter with a time when that is later.
    select count(*) as n,
           greatest(extract(epoch from now() - greatest(now() - interval '6 hours', min(saved_at))) / 3600, 0.25) as hours
      from results where saved_at > now() - interval '6 hours'
  ), remaining as (
    select coalesce(sum(greatest(planned - saved, 0)) filter (where finished_at is null), 0) as n from jobs
  ), reviews as (
    select distinct on (audio_fileset, book, chapter) verdict from public.timing_reviews order by audio_fileset, book, chapter, at desc
  )
  select jsonb_build_object(
    'jobs', (select jsonb_build_object(
      'total', count(*),
      'waiting', count(*) filter (where finished_at is null and claimed_by is null),
      'running', count(*) filter (where finished_at is null and claimed_by is not null),
      'finished', count(*) filter (where finished_at is not null and error is null),
      'failed', count(*) filter (where error is not null)) from jobs),
    'bibles', (select count(distinct bible_id) from jobs),
    'languages', (select count(distinct lang) from jobs),
    'languagesDone', (select count(*) from (select lang from jobs group by lang having bool_and(finished_at is not null)) l),
    'chapters', (select jsonb_build_object('passed', count(*) filter (where ok), 'failed', count(*) filter (where not ok)) from results),
    'remaining', (select n from remaining),
    'perHour', (select round(n / hours, 1) from pace),
    'lastHour', (select count(*) from results where saved_at > now() - interval '1 hour'),
    'lastSavedAt', (select max(saved_at) from results),
    'days', coalesce((select jsonb_agg(jsonb_build_object('day', d, 'n', n) order by d) from (
      select date_trunc('day', saved_at)::date as d, count(*) as n from results
       where saved_at > now() - interval '14 days' group by 1) x), '[]'::jsonb),
    -- Chapters saved each hour of the last 60 days, for the line of chapters timed over time (Caleb 2026-12-21);
    -- 'before' counts the ones saved earlier, or before saved_at existed, where the line starts.
    'before', (select count(*) from results where saved_at is null or saved_at <= now() - interval '60 days'),
    'hours', coalesce((select jsonb_agg(jsonb_build_object('at', h, 'n', n) order by h) from (
      select date_trunc('hour', saved_at) as h, count(*) as n from results
       where saved_at > now() - interval '60 days' group by 1) x), '[]'::jsonb),
    'reviews', (select jsonb_build_object('good', count(*) filter (where verdict = 'good'), 'close', count(*) filter (where verdict = 'close'),
                                          'off', count(*) filter (where verdict = 'off')) from reviews),
    'failedJobs', coalesce((select jsonb_agg(jsonb_build_object('bibleId', bible_id, 'bibleName', bible_name, 'language', lang,
        'fileset', audio_fileset, 'books', array_length(books, 1), 'error', left(error, 300), 'at', finished_at) order by finished_at desc)
      from (select * from jobs where error is not null order by finished_at desc limit 30) f), '[]'::jsonb)
  )
$$;
revoke all on function diag.ops_timings from public;
grant execute on function diag.ops_timings to diag_reader;
