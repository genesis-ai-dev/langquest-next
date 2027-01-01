-- The weekly job that records help mode's new words, on the ops dashboard
-- (docs/decisions/2026-12-31-help-words-are-recorded-each-week.md, docs/localization.md "Help audio").
-- Caleb Koster, 2026-12-31: "Yes I want this job, with dashboard visibility on its activity".
--
-- 1. ops.help_recording_runs: one row for each run of .github/workflows/help-recordings.yml, written again as the run
--    goes on, so the page shows a run that works now and one that stopped. It holds counts and some of the app's own
--    words, which are public: nothing about a person.
-- 2. public.ops_help_recording_run_put(): keeps it, through the app Worker's door for that workflow
--    (apps/web/worker/helpRecordings.ts). Rows stay 400 days.
-- 3. diag.ops_help_recordings(): the newest 26 (half a year) for the page, with the words of the newest 8 only.

create table if not exists ops.help_recording_runs (
  -- The run on GitHub, and which try of it.
  run bigint primary key check (run > 0),
  attempt smallint not null default 1 check (attempt between 1 and 100),
  started_at timestamptz not null,
  -- When the job last said how far it is; and when it ended, null while it works or when it was cut off.
  saved_at timestamptz not null default now(),
  finished_at timestamptz,
  -- What Gemini bills for it, at its list price.
  usd numeric(8, 2) not null default 0 check (usd >= 0),
  problem text check (problem is null or length(problem) between 1 and 400),
  -- [{ language, lines, missing, made, failed, bytes, examples: [[file, words]] }], as helpRecordings.ts checks it.
  languages jsonb not null check (jsonb_typeof(languages) = 'array' and jsonb_array_length(languages) <= 100 and octet_length(languages::text) <= 600000)
);
create index if not exists help_recording_runs_at on ops.help_recording_runs (started_at desc);
alter table ops.help_recording_runs enable row level security;
revoke all on ops.help_recording_runs from public, anon, authenticated;

-- 2. { run, attempt, startedAt, finishedAt, usd, problem, languages }.
create or replace function public.ops_help_recording_run_put(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into ops.help_recording_runs as r (run, attempt, started_at, finished_at, usd, problem, languages)
  values ((p->>'run')::bigint, coalesce((p->>'attempt')::smallint, 1), (p->>'startedAt')::timestamptz, (p->>'finishedAt')::timestamptz,
    coalesce((p->>'usd')::numeric, 0), p->>'problem', p->'languages')
  on conflict (run) do update set attempt = excluded.attempt, started_at = excluded.started_at, saved_at = now(),
    finished_at = excluded.finished_at, usd = excluded.usd, problem = excluded.problem, languages = excluded.languages
  -- A late answer to an earlier try never takes the place of a newer one.
  where r.attempt <= excluded.attempt;
  delete from ops.help_recording_runs where started_at < now() - interval '400 days';
end $$;
revoke all on function public.ops_help_recording_run_put from public, anon, authenticated;
grant execute on function public.ops_help_recording_run_put to service_role;

-- 3. The newest first.
create or replace function diag.ops_help_recordings() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'run', r.run, 'startedAt', r.started_at, 'savedAt', r.saved_at, 'finishedAt', r.finished_at, 'usd', r.usd, 'problem', r.problem,
    'languages', case when r.n <= 8 then r.languages else (
      select coalesce(jsonb_agg(l.v - 'examples' order by l.n), '[]'::jsonb) from jsonb_array_elements(r.languages) with ordinality l(v, n)) end
  ) order by r.n), '[]'::jsonb)
  from (select h.*, row_number() over (order by h.started_at desc, h.run desc) as n from ops.help_recording_runs h
    order by h.started_at desc, h.run desc limit 26) r
$$;
revoke all on function diag.ops_help_recordings from public;
grant execute on function diag.ops_help_recordings to diag_reader;
