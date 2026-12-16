-- The runs of the two jobs that spend the Google project's YouTube day, for the
-- ops dashboard's Tutorial videos page, tab "YouTube use"
-- (docs/decisions/2026-12-16-count-youtube-units.md): when each ran, how
-- long, why it stopped (out of the day's units, a channel at its own limit)
-- and, from 2026-12-16, the units it counted (server/youtubeUnits.ts). The
-- uploads themselves come from diag.ops_tutorial_films(). The last 35 days;
-- read only.

create or replace function diag.ops_youtube_runs() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('job', r.job, 'at', r.started_at, 'ms', r.ms, 'outcome', r.outcome,
      'error', r.error_class, 'n', r.n) order by r.started_at), '[]'::jsonb)
  from diag.job_runs r
  where r.job in ('tutorial_publish', 'tutorial_comments') and r.started_at > now() - interval '35 days'
$$;
revoke all on function diag.ops_youtube_runs from public;
grant execute on function diag.ops_youtube_runs to diag_reader;
-- The same answer the page gives, for Claude's reads (20261121194800_claude_readers.sql).
grant execute on function diag.ops_youtube_runs() to claude_reader;
