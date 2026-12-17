-- The tokens of each Claude session, and one issue's flow through the agents (migration
-- 20261217063000_claude_sessions.sql, docs/decisions/2026-12-17-each-issue-card-shows-its-agents-and-tokens.md): the
-- workflow keeps each session once and only its numbers change after, the LAN ids of its task are kept, diag_reader
-- reads an issue's flow with the sessions that worked on it and each one's share, and nobody signed in reads or writes
-- them. Run by `npm run db:test`. Every write rolls back.
\set ON_ERROR_STOP on
begin;

do $$ declare
  run text := 'https://github.com/genesis-ai-dev/langquest-next/actions/runs/9100000001';
  s jsonb := jsonb_build_object('job', 9100000101, 'n', 0, 'run', 9100000001, 'attempt', 1, 'workflow', 'user-issues', 'jobName', 'fix (LAN-9101)',
    'agent', 'fix team', 'task', 'LAN-9101', 'startedAt', '2026-12-17T01:41:15Z', 'completedAt', '2026-12-17T01:46:27Z', 'tokens', 2066723,
    'usd', 1.2, 'turns', 30, 'exact', true, 'models', '{"opus":{"input":1,"output":2,"cacheRead":3,"cacheWrite":4,"usd":1.2}}'::jsonb);
  v jsonb; n int;
begin
  n := public.ops_claude_sessions_put(jsonb_build_object('sessions', jsonb_build_array(s,
    jsonb_build_object('job', 9100000102, 'run', 9100000001, 'workflow', 'user-issues', 'jobName', 'watch', 'agent', 'watch', 'task', 'Claude looks',
      'startedAt', '2026-12-17T01:38:51Z', 'completedAt', '2026-12-17T01:41:13Z', 'tokens', 1460584),
    jsonb_build_object('job', 9100000201, 'run', 9100000002, 'workflow', 'linear-sync', 'jobName', 'prove (1)', 'agent', 'merge proofs',
      'task', 'research LAN-9102 LAN-9101', 'startedAt', '2026-12-17T01:46:40Z', 'completedAt', '2026-12-17T01:58:55Z', 'tokens', 7223439))));
  assert n = 3, 'three sessions kept';
  assert (select issues from ops.claude_sessions where job = 9100000201) @> array['LAN-9101', 'LAN-9102'], 'the LAN ids of a task are kept';
  n := public.ops_claude_sessions_put(jsonb_build_object('sessions', jsonb_build_array(s || '{"tokens": 2100000}'::jsonb)));
  assert (select count(*) from ops.claude_sessions where job = 9100000101) = 1, 'the same session again is one row';
  assert (select tokens from ops.claude_sessions where job = 9100000101) = 2100000, 'with its new numbers';

  insert into ops.user_issue_steps (issue, at, kind, detail, run_url) values
    ('LAN-9101', '2026-12-17T01:40:51Z', 'filed', '{"family": "ops"}', run),
    ('LAN-9101', '2026-12-17T01:41:12Z', 'handed', '{}', run);
  v := diag.ops_issue_flow('LAN-9101');
  assert jsonb_array_length(v->'steps') = 2, 'the flow has the issue''s steps';
  assert jsonb_array_length(v->'sessions') = 3, 'and the fix team''s, the watch''s and the proof''s sessions';
  assert (select (x->>'share')::int from jsonb_array_elements(v->'sessions') x where x->>'agent' = 'merge proofs') = 3, 'a proof of 3 items has a share of 3';
  assert (select x->>'by' from jsonb_array_elements(v->'sessions') x where x->>'agent' = 'watch') = 'run', 'the watch by the run it filed the issue in';
  assert jsonb_array_length(diag.ops_issue_flow('LAN-9102')->'sessions') = 1, 'another issue has only its own sessions';
  assert diag.ops_issue_flow('not an issue') is null, 'only an issue id';

  begin
    perform public.ops_claude_sessions_put('{"sessions": "no"}'::jsonb);
    raise exception 'sessions that are not a list were taken';
  exception when sqlstate '22023' then null;
  end;
end $$;

set local role authenticated;
do $$ begin
  begin
    perform diag.ops_issue_flow('LAN-9101');
    raise exception 'authenticated read a flow';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.ops_claude_sessions_put('{"sessions": []}'::jsonb);
    raise exception 'authenticated kept sessions';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from ops.claude_sessions;
    raise exception 'authenticated read the table';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

rollback;
