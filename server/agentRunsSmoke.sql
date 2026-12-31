-- The record of each session of the agents that use the app (migration *_agent_runs.sql, docs/app-agents.md "Each
-- session on the dashboard"): one group's run is kept once and takes the place of itself when it is sent again,
-- diag_reader reads the newest first with their sessions in order, the pictures go after 90 days and the rows after
-- 400 but never an issue's own picture, and nobody signed in reads or writes them. Run by `npm run db:test`. Every
-- write rolls back.
\set ON_ERROR_STOP on
begin;

set local role service_role;
do $$ declare
  s1 jsonb := '{"who": "Neema, a new translator", "goal": "Say Ruth chapter 1", "ended": "stopped", "steps": 14, "minutes": 6.24, "did": "Neema opened the passage. She did not find the button.",
    "features": ["record passage", "hear the Bible"], "finding": 0, "picture": "lan/00000000000093aa/session-new-people-1.jpg", "look": null}';
  s2 jsonb := '{"who": "Juma", "goal": "Hear the Bible", "ended": "done"}';
  p jsonb := jsonb_build_object('run', 9300000001, 'attempt', 1, 'group', 'new-people', 'situation', 'Two villages share one phone.', 'findings', '[{"title": "New translators cannot find where to record", "issue": "LAN-9301"}]'::jsonb, 'sessions', jsonb_build_array(s1, s2));
begin
  assert public.ops_agent_run_put(p) = 2, 'two sessions kept';
  assert public.ops_agent_run_put(p || jsonb_build_object('attempt', 2, 'sessions', jsonb_build_array(s1))) = 1, 'the same run again';
  assert public.ops_agent_run_put(p || '{"group": "team-followers", "findings": [], "situation": null, "sessions": [{"who": "Team C", "goal": "See why the team stopped", "ended": "failed", "look": "https://app.langquest.org/ops-dashboard/org/org-0a1b2c3d"}]}') = 1, 'another group of the run';
  assert public.ops_agent_run_put(p || '{"run": 9300000002, "sessions": []}') = 0, 'a group with no session';
end $$;
reset role;

do $$ declare v jsonb; r jsonb;
begin
  assert (select count(*) from ops.agent_run_sessions where run = 9300000001 and grp = 'new-people') = 1, 'what is sent again takes the place of the first';
  assert (select attempt from ops.agent_runs where run = 9300000001 and grp = 'new-people') = 2, 'and says which try sent it';
  perform public.ops_agent_run_put('{"run": 9300000001, "attempt": 3, "group": "new-people", "findings": [{"title": "T", "issue": null}], "sessions": [{"who": "B", "goal": "b", "ended": "done"}, {"who": "A", "goal": "a", "ended": "done", "finding": 0, "minutes": 6.24, "features": ["key words", "ask a friend"]}]}');
  v := diag.ops_agent_runs();
  select x into r from jsonb_array_elements(v) x where (x->>'run')::bigint = 9300000001 and x->>'group' = 'new-people';
  assert r->'sessions'->0->>'who' = 'B' and r->'sessions'->1->>'who' = 'A', 'the sessions in the group''s order';
  assert r->'sessions'->1->'features' = '["key words", "ask a friend"]' and (r->'sessions'->1->>'minutes')::numeric = 6.2, 'with what each used and how long it took';
  assert r->>'situation' is null and r->'findings'->0->>'title' = 'T' and (r->'sessions'->1->>'finding')::int = 0, 'and what the group found, with the session that led to it';
  assert (select x->'sessions' from jsonb_array_elements(v) x where (x->>'run')::bigint = 9300000002) = '[]', 'a group with no session shows too';
  assert jsonb_array_length(v) <= 40, 'at most the newest 40';

  begin
    perform public.ops_agent_run_put('{"run": 9300000003, "group": "somebody", "sessions": []}');
    raise exception 'a group nobody knows was taken';
  exception when check_violation then null;
  end;
  begin
    perform public.ops_agent_run_put('{"run": 9300000003, "group": "new-people", "sessions": [{"who": "A", "goal": "a", "ended": "won"}]}');
    raise exception 'an end nobody knows was taken';
  exception when check_violation then null;
  end;
  begin
    perform public.ops_agent_run_put('{"run": 9300000003, "group": "new-people", "sessions": "no"}');
    raise exception 'sessions that are not a list were taken';
  exception when invalid_parameter_value then null;
  end;
end $$;

-- After 90 days the sessions' pictures go, and after 400 the run and its sessions; an issue's own picture stays, and
-- one that a newer session shows.
do $$ declare old text := 'lan/00000000000093ab/session-new-people-1.jpg'; shared text := 'lan/00000000000093ac/session-new-people-2.jpg'; theirs text := 'lan/00000000000093ad/new-people-1.jpg';
begin
  insert into ops.issue_files (path, result, content_type, size, sha256, bytes)
  select p, 'kept', 'image/jpeg', 3, repeat('0', 64), '\xffd8ff'::bytea from unnest(array[old, shared, theirs]) p;
  perform public.ops_agent_run_put(jsonb_build_object('run', 9300000004, 'group', 'new-people', 'sessions', jsonb_build_array(
    jsonb_build_object('who', 'A', 'goal', 'a', 'ended', 'done', 'picture', old), jsonb_build_object('who', 'B', 'goal', 'b', 'ended', 'done', 'picture', shared),
    jsonb_build_object('who', 'C', 'goal', 'c', 'ended', 'done', 'picture', theirs))));
  update ops.agent_runs set at = now() - interval '91 days' where run = 9300000004;
  perform public.ops_agent_run_put(jsonb_build_object('run', 9300000005, 'group', 'new-people', 'sessions', jsonb_build_array(jsonb_build_object('who', 'D', 'goal', 'd', 'ended', 'done', 'picture', shared))));
  assert not exists (select 1 from ops.issue_files where path = old), 'an old session''s picture goes';
  assert exists (select 1 from ops.issue_files where path = shared) and exists (select 1 from ops.issue_files where path = theirs), 'not a picture that a newer session or an issue shows';
  assert (select count(*) from ops.agent_run_sessions where run = 9300000004 and picture_path is null) = 3, 'the old sessions stay, and name no picture that is gone';
  update ops.agent_runs set at = now() - interval '401 days' where run = 9300000004;
  perform public.ops_agent_run_put('{"run": 9300000006, "group": "new-people", "sessions": []}');
  assert not exists (select 1 from ops.agent_runs where run = 9300000004) and not exists (select 1 from ops.agent_run_sessions where run = 9300000004), 'an old run goes with its sessions';
end $$;

-- A run sent again keeps its first date, so an old run does not come back as this week's.
do $$ declare first timestamptz := now() - interval '30 days';
begin
  update ops.agent_runs set at = first where run = 9300000002;
  perform public.ops_agent_run_put('{"run": 9300000002, "group": "new-people", "sessions": []}');
  assert (select at from ops.agent_runs where run = 9300000002) = first, 'a run sent again keeps its first date';
end $$;

-- The dashboard's reader reads through the function only; nobody signed in reads or writes.
grant diag_reader to postgres;
do $$ begin
  set local role diag_reader;
  perform diag.ops_agent_runs();
  begin
    perform 1 from ops.agent_runs;
    raise exception 'diag_reader read the table itself';
  exception when insufficient_privilege then null;
  end;
  reset role;
  set local role authenticated;
  begin
    perform public.ops_agent_run_put('{"run": 1, "group": "new-people", "sessions": []}');
    raise exception 'a signed-in person wrote a run';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from ops.agent_run_sessions;
    raise exception 'a signed-in person read the sessions';
  exception when insufficient_privilege then null;
  end;
  begin
    perform diag.ops_agent_runs();
    raise exception 'a signed-in person read the dashboard''s function';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;
