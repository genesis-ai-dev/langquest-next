-- The record of the weekly job that records help mode's new words (migration *_help_recording_runs.sql,
-- docs/localization.md "Help audio"): a run is one row that is written again as it goes on, an earlier try never takes
-- the place of a later one, diag_reader reads the newest first and the words of the newest 8 only, rows go after 400
-- days, and nobody signed in reads or writes them. Run by `npm run db:test`. Every write rolls back.
\set ON_ERROR_STOP on
begin;

set local role service_role;
do $$ declare
  l jsonb := '[{"language": "en", "lines": 3000, "missing": 2, "made": 1, "failed": 0, "bytes": 12000, "examples": [["0123456789abcdef", "Tap here."]]}]';
begin
  for i in 1..30 loop
    perform public.ops_help_recording_run_put(jsonb_build_object('run', 9400000000 + i, 'attempt', 1, 'startedAt', now() + make_interval(days => i), 'usd', 0.126, 'languages', l));
  end loop;
  perform public.ops_help_recording_run_put(jsonb_build_object('run', 9400000030, 'attempt', 2, 'startedAt', now() + interval '30 days', 'finishedAt', now() + interval '31 days', 'usd', 1.5, 'problem', 'Gemini said none.', 'languages', l));
  perform public.ops_help_recording_run_put(jsonb_build_object('run', 9400000030, 'attempt', 1, 'startedAt', now(), 'usd', 0, 'languages', '[]'::jsonb));
end $$;
reset role;

do $$ declare v jsonb := diag.ops_help_recordings();
begin
  assert jsonb_array_length(v) = 26, 'the newest 26';
  assert (v->0->>'run')::bigint = 9400000030 and (v->1->>'run')::bigint = 9400000029, 'the newest first';
  assert v->0->>'problem' = 'Gemini said none.' and v->0->>'finishedAt' is not null and (v->0->>'usd')::numeric = 1.5, 'a later try takes the row, an earlier one does not';
  assert v->1->>'finishedAt' is null and (v->1->>'usd')::numeric = 0.13, 'a run that goes on has no end';
  assert v->7->'languages'->0->'examples'->0->>1 = 'Tap here.', 'the newest 8 have the words';
  assert v->8->'languages'->0->'examples' is null and (v->8->'languages'->0->>'made')::int = 1, 'the others the counts only';

  update ops.help_recording_runs set started_at = now() - interval '401 days' where run = 9400000001;
  perform public.ops_help_recording_run_put('{"run": 9400000031, "startedAt": "2026-12-31T00:00:00Z", "languages": []}');
  assert not exists (select 1 from ops.help_recording_runs where run = 9400000001), 'an old run goes';
end $$;

-- The dashboard's reader reads through the function only; nobody signed in reads or writes.
grant diag_reader to postgres;
do $$ begin
  set local role diag_reader;
  perform diag.ops_help_recordings();
  begin
    perform 1 from ops.help_recording_runs;
    raise exception 'diag_reader read the table itself';
  exception when insufficient_privilege then null;
  end;
  reset role;
  set local role authenticated;
  begin
    perform public.ops_help_recording_run_put('{"run": 1, "startedAt": "2026-12-31T00:00:00Z", "languages": []}');
    raise exception 'a signed-in person wrote a run';
  exception when insufficient_privilege then null;
  end;
  begin
    perform diag.ops_help_recordings();
    raise exception 'a signed-in person read the dashboard''s function';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;
