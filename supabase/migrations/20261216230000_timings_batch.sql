-- Verse timings for every Bible Brain recording FCBH has none for
-- (docs/reference-material.md "Timing jobs", decision
-- 2026-12-16-verse-timings-for-every-bible-brain-recording). The batch run in
-- GitHub Actions (.github/workflows/timings.yml) reaches these only through
-- the app Worker's /api/timing-jobs, by its OIDC token: the Worker is the
-- service role. A batch job is LangQuest's: org 'langquest', item
-- `biblebrain.<bibleId>` (or the LangQuest edition it publishes to), asked by
-- 'timings-batch'.

create index if not exists timing_jobs_fileset on public.timing_jobs (audio_fileset);

-- What a batch job's Bible is, for the review page: Bible Brain's ISO 639-3 code and name.
alter table public.timing_jobs add column if not exists language text, add column if not exists bible_name text;

-- New batch jobs, skipping any audio and books a job already has (open or done,
-- passed or failed: the weekly plan never asks twice). Each element:
-- { bibleId, audioFileset, textFileset, books: [USFM], versification?, publishItem?, language?, bibleName? }.
-- The order given is the order they are taken in.
create or replace function public.timing_jobs_add_batch(p jsonb)
returns int language plpgsql security definer set search_path = '' as $$
declare j jsonb; v_books text[]; v_n int := 0; v_i int := 0; v_item text;
begin
  if jsonb_typeof(coalesce(p, 'null'::jsonb)) <> 'array' then raise exception 'jobs must be an array' using errcode = '22023'; end if;
  for j in select * from jsonb_array_elements(p) loop
    v_i := v_i + 1;
    select coalesce(array_agg(x), '{}') into v_books from jsonb_array_elements_text(coalesce(j->'books', '[]'::jsonb)) x;
    if cardinality(v_books) = 0 or cardinality(v_books) > 120 or exists (select 1 from unnest(v_books) b where b !~ '^[A-Z0-9]{3}$') then
      raise exception 'books must be 1 to 120 USFM codes' using errcode = '22023';
    end if;
    if coalesce(j->>'audioFileset', '') !~ '^[A-Za-z0-9_-]{4,40}$' or coalesce(j->>'bibleId', '') !~ '^[A-Za-z0-9_-]{3,40}$'
       or coalesce(j->>'textFileset', '') !~ '^[A-Za-z0-9_-]{4,40}$' then
      raise exception 'not a Bible Brain id' using errcode = '22023';
    end if;
    if j->>'publishItem' is not null and j->>'publishItem' !~ '^langquest\.source\.[a-z0-9-]{2,40}$' then
      raise exception 'publishItem must be one of LangQuest''s sources' using errcode = '22023';
    end if;
    if exists (select 1 from public.timing_jobs t where t.audio_fileset = j->>'audioFileset' and t.books && v_books) then continue; end if;
    v_item := coalesce(j->>'publishItem', 'biblebrain.' || (j->>'bibleId'));
    insert into public.timing_jobs (org_id, item_id, requested_by, requested_at, bible_id, audio_fileset, text_fileset, books, versification, total,
                                    publish_org, publish_item, language, bible_name)
    values ('langquest', v_item, 'timings-batch', now() + make_interval(secs => v_i / 1000.0), j->>'bibleId', j->>'audioFileset', j->>'textFileset',
            v_books, coalesce(nullif(j->>'versification', ''), 'eng'), 0,
            case when j->>'publishItem' is not null then 'langquest' end, j->>'publishItem',
            case when j->>'language' ~ '^[a-z]{3}$' then j->>'language' end, left(j->>'bibleName', 200));
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- A person's job before the batch's, then the oldest first; a claim held an hour
-- without progress is taken again. Answers the chapters already saved, so a job
-- taken again goes on where it stopped.
create or replace function public.timing_job_claim(p_worker text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v public.timing_jobs;
begin
  select * into v from public.timing_jobs j
   where j.finished_at is null and (j.claimed_at is null or j.claimed_at < now() - interval '1 hour')
   order by (j.requested_by = 'timings-batch'), j.requested_at limit 1 for update skip locked;
  if v.id is null then return null; end if;
  update public.timing_jobs set claimed_by = left(coalesce(p_worker, 'worker'), 80), claimed_at = now() where id = v.id;
  return jsonb_build_object('job_id', v.id, 'bible_id', v.bible_id, 'audio_fileset', v.audio_fileset,
    'text_fileset', v.text_fileset, 'books', to_jsonb(v.books), 'versification', v.versification,
    'saved', coalesce((select jsonb_agg(r.book || ' ' || r.chapter order by r.book, r.chapter)
                         from public.timing_job_results r where r.job_id = v.id), '[]'::jsonb));
end $$;

-- Chapters as they are made, so a run that stops keeps them (timing_job_finish's checks).
create or replace function public.timing_job_save(p_job uuid, p_results jsonb)
returns int language plpgsql security definer set search_path = '' as $$
declare r jsonb; v_n int := 0;
begin
  if jsonb_typeof(coalesce(p_results, 'null'::jsonb)) <> 'array' then raise exception 'results must be an array' using errcode = '22023'; end if;
  if not exists (select 1 from public.timing_jobs where id = p_job and finished_at is null) then
    raise exception 'no open job %', p_job using errcode = '22023';
  end if;
  for r in select * from jsonb_array_elements(p_results) loop
    if r->>'format' is distinct from 'timing@1' or (r->>'book') !~ '^[A-Z0-9]{3}$' or jsonb_typeof(r->'chapter') <> 'number' then
      raise exception 'each result must be a timing@1 document' using errcode = '22023';
    end if;
    insert into public.timing_job_results (job_id, book, chapter, ok, body)
    values (p_job, r->>'book', (r->>'chapter')::int, coalesce((r->'check'->>'ok')::boolean, false), r)
    on conflict (job_id, book, chapter) do update set ok = excluded.ok, body = excluded.body;
    v_n := v_n + 1;
  end loop;
  update public.timing_jobs set claimed_at = now() where id = p_job;
  return v_n;
end $$;

-- A run near its time limit lets go of its job, so the next run takes it at once.
create or replace function public.timing_job_release(p_job uuid)
returns void language sql security definer set search_path = '' as $$
  update public.timing_jobs set claimed_by = null, claimed_at = null where id = p_job and finished_at is null;
$$;

-- A chapter's passing timing for a Bible Brain recording, newest first: what the
-- Worker's /api/bible/timestamps answers when FCBH has none.
create or replace function public.bible_brain_timing(p_fileset text, p_book text, p_chapter int)
returns jsonb language sql stable security definer set search_path = '' as $$
  select r.body from public.timing_job_results r join public.timing_jobs j on j.id = r.job_id
   where j.audio_fileset = p_fileset and r.book = p_book and r.chapter = p_chapter and r.ok
   order by j.finished_at desc nulls last limit 1;
$$;

-- Every Bible Brain recording whose jobs have all ended with passing chapters of ours:
-- the Worker says such a Bible has verse timings, as it does for FCBH's.
create or replace function public.bible_brain_timed_filesets()
returns setof text language sql stable security definer set search_path = '' as $$
  select j.audio_fileset from public.timing_jobs j
   group by j.audio_fileset
  having bool_and(j.finished_at is not null)
     and exists (select 1 from public.timing_job_results r join public.timing_jobs k on k.id = r.job_id
                  where k.audio_fileset = j.audio_fileset and r.ok);
$$;

-- How far the queue is, for the batch run (a person's jobs count too: the run takes them first).
create or replace function public.timing_batch_status()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'jobs', count(*),
    'askedByPeople', count(*) filter (where j.requested_by <> 'timings-batch'),
    'waiting', count(*) filter (where j.finished_at is null and (j.claimed_at is null or j.claimed_at < now() - interval '1 hour')),
    'running', count(*) filter (where j.finished_at is null and j.claimed_at >= now() - interval '1 hour'),
    'finished', count(*) filter (where j.finished_at is not null and j.error is null),
    'failed', count(*) filter (where j.finished_at is not null and j.error is not null),
    'chaptersPassed', (select count(*) from public.timing_job_results r join public.timing_jobs b on b.id = r.job_id where b.requested_by = 'timings-batch' and r.ok),
    'chaptersFailed', (select count(*) from public.timing_job_results r join public.timing_jobs b on b.id = r.job_id where b.requested_by = 'timings-batch' and not r.ok))
  from public.timing_jobs j;
$$;


-- A person's verdict on a sample chapter (the review page, /timings-review in the app Worker).
create table if not exists public.timing_reviews (
  audio_fileset text not null,
  book text not null,
  chapter int not null,
  verdict text not null check (verdict in ('good', 'close', 'off')),
  note text,
  by_profile text not null,
  at timestamptz not null default now(),
  primary key (audio_fileset, book, chapter, by_profile)
);
alter table public.timing_reviews enable row level security;

-- One sample chapter for each language the batch timed: a passing or failing chapter from its first job
-- with chapters, a well-known chapter first (Mark 1, John 3, Luke 2, Genesis 1), with how its jobs went
-- and the latest verdict.
create or replace function public.timing_samples()
returns jsonb language sql stable security definer set search_path = '' as $$
  with jobs as (
    select j.*, coalesce(j.language, lower(left(j.bible_id, 3))) as lang from public.timing_jobs j where j.requested_by = 'timings-batch'
  ), chapters as (
    select j.lang, j.bible_id, j.bible_name, j.audio_fileset, j.text_fileset, r.book, r.chapter, r.ok, r.body,
           row_number() over (partition by j.lang order by
             case (r.book || ' ' || r.chapter) when 'MRK 1' then 0 when 'JHN 3' then 1 when 'LUK 2' then 2 when 'GEN 1' then 3 else 4 end,
             j.requested_at, r.book, r.chapter) as n
      from jobs j join public.timing_job_results r on r.job_id = j.id
  ), counts as (
    select j.lang, count(*) filter (where r.ok) as passed, count(*) filter (where not r.ok) as failed,
           count(distinct j.bible_id) as bibles
      from jobs j left join public.timing_job_results r on r.job_id = j.id group by j.lang
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'language', c.lang, 'bibleId', c.bible_id, 'bibleName', c.bible_name, 'audioFileset', c.audio_fileset, 'textFileset', c.text_fileset,
    'book', c.book, 'chapter', c.chapter, 'ok', c.ok, 'check', c.body->'check', 'durationMs', c.body->'audio'->'durationMs',
    'introEndMs', c.body->'introEndMs', 'segments', c.body->'segments',
    'passed', k.passed, 'failed', k.failed, 'bibles', k.bibles,
    'verdict', (select jsonb_build_object('verdict', v.verdict, 'note', v.note, 'at', v.at) from public.timing_reviews v
                 where v.audio_fileset = c.audio_fileset and v.book = c.book and v.chapter = c.chapter order by v.at desc limit 1)
  ) order by c.lang), '[]'::jsonb)
  from chapters c join counts k on k.lang = c.lang where c.n = 1;
$$;

create or replace function public.timing_review_set(p_profile text, p_fileset text, p_book text, p_chapter int, p_verdict text, p_note text)
returns void language sql security definer set search_path = '' as $$
  insert into public.timing_reviews (audio_fileset, book, chapter, verdict, note, by_profile)
  values (p_fileset, p_book, p_chapter, p_verdict, left(nullif(p_note, ''), 1000), p_profile)
  on conflict (audio_fileset, book, chapter, by_profile) do update set verdict = excluded.verdict, note = excluded.note, at = now();
$$;

do $$
declare f text;
begin
  foreach f in array array['timing_samples', 'timing_review_set', 'timing_jobs_add_batch', 'timing_job_claim', 'timing_job_save', 'timing_job_release',
                           'bible_brain_timing', 'bible_brain_timed_filesets', 'timing_batch_status'] loop
    execute format('revoke all on function public.%I from public, anon, authenticated', f);
    execute format('grant execute on function public.%I to service_role', f);
  end loop;
end $$;
