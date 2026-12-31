-- The issues list is the one place that says how an issue is (migration *_one_issue_list.sql,
-- docs/dashboard-truth.md "One issues list"): what the watch, the research and the tutorial videos keep about an issue
-- follows it in the same transaction, and what the fix team takes next is asked of the list.
-- Run by `npm run db:test`. Every write rolls back.
\set ON_ERROR_STOP on
begin;
delete from ops.user_issue_plans;
update ops.research_items set handed_at = now() where handed_at is null;
insert into ops.issues (number, title, state, state_type, priority, created_at, updated_at) values
  (9001, 'User issue: The recording stops', 'Backlog', 'backlog', 2, now(), now()),
  (9002, 'Research: A closed one', 'Live', 'completed', 0, now(), now()),
  (9003, 'Research: An open one', 'Backlog', 'backlog', 1, now(), now()),
  (9004, 'Research: A developer has it', 'In Progress', 'started', 1, now(), now()),
  (9006, 'Research: Its fix ships', 'Deploying', 'started', 1, now(), now()),
  (9005, 'Video: a wrong picture', 'Backlog', 'backlog', 0, now(), now());
insert into ops.user_issues (key, verdict, issue, issue_url, title) values
  ('error:OneList@x:-', 'filed', 'LAN-9001', 'https://linear.app/x/issue/LAN-9001', 'The recording stops');
insert into ops.tutorial_suggestions (id, kind, tutorial, title, detail, decision, decided_at, decided_by, issue, issue_url) values
  ('0e000000-0000-4000-8000-000000009001', 'script', 'smoke-one-list', 'A wrong picture', 'd', 'accepted', now(), gen_random_uuid(), 'LAN-9005', 'https://linear.app/x/issue/LAN-9005'),
  ('0e000000-0000-4000-8000-000000009002', 'script', 'smoke-one-list-2', 'Not wanted', 'd', 'rejected', now(), gen_random_uuid(), 'LAN-9003', 'https://linear.app/x/issue/LAN-9003');

do $$
declare
  r ops.user_issues;
begin
  -- A row takes its issue's state when it is made.
  select * into r from ops.user_issues where key = 'error:OneList@x:-';
  assert r.issue_state = 'Backlog' and r.closed_at is null, 'a new row says what the list says: ' || row_to_json(r)::text;

  -- Each change of the issue is there at once: its state, its title, its close.
  perform public.ops_issue_update('LAN-9001', '{"state":"Verifying","title":"User issue: The recording stops early"}', 'Smoke');
  select * into r from ops.user_issues where key = 'error:OneList@x:-';
  assert r.issue_state = 'Verifying' and r.title = 'The recording stops early' and r.verdict = 'filed', 'it follows: ' || row_to_json(r)::text;
  perform public.ops_issue_update('LAN-9001', '{"state":"Canceled"}', 'Smoke');
  select * into r from ops.user_issues where key = 'error:OneList@x:-';
  assert r.verdict = 'fixed' and r.closed_at is not null and r.fixed_by is null and r.issue_state = 'Canceled', 'it closes: ' || row_to_json(r)::text;

  -- A run that says "seen again" of a closed issue does not open its row: only the list does.
  update ops.user_issues set verdict = 'known', closed_at = null where key = 'error:OneList@x:-';
  assert (select verdict = 'fixed' and closed_at is not null from ops.user_issues where key = 'error:OneList@x:-'), 'closed as the list is';
  perform public.ops_issue_update('LAN-9001', '{"state":"Todo"}', 'Smoke');
  assert (select verdict = 'filed' and closed_at is null and fixed_at is null from ops.user_issues where key = 'error:OneList@x:-'), 'open again with it';
  -- Nor closes it.
  update ops.user_issues set verdict = 'fixed', fixed_at = now(), closed_at = now() where key = 'error:OneList@x:-';
  assert (select verdict = 'filed' and closed_at is null from ops.user_issues where key = 'error:OneList@x:-'), 'open as the list is';
  -- In the bin is closed; out of it is open.
  update ops.issues set trashed = true where number = 9001;
  assert (select verdict = 'fixed' from ops.user_issues where key = 'error:OneList@x:-'), 'the bin closes it';
  update ops.issues set trashed = false where number = 9001;
  assert (select verdict = 'filed' from ops.user_issues where key = 'error:OneList@x:-'), 'and out of it';

  -- A video problem: closed and open with its issue. One an admin refused stays ended when somebody opens the issue.
  perform public.ops_issue_update('LAN-9005', '{"state":"Live"}', 'Smoke');
  perform public.ops_issue_update('LAN-9003', '{"state":"Live"}', 'Smoke');
  assert (select count(*) = 2 from ops.tutorial_suggestions where id::text like '0e000000-0000-4000-8000-00000000900_' and issue_closed_at is not null), 'both closed';
  perform public.ops_issue_update('LAN-9005', '{"state":"Backlog"}', 'Smoke');
  perform public.ops_issue_update('LAN-9003', '{"state":"Backlog"}', 'Smoke');
  assert (select issue_closed_at is null from ops.tutorial_suggestions where id = '0e000000-0000-4000-8000-000000009001'), 'open again';
  assert (select issue_closed_at is not null from ops.tutorial_suggestions where id = '0e000000-0000-4000-8000-000000009002'), 'a refused one stays ended';
  assert not public.ops_problem_issues_to_close() ? 'LAN-9003', 'so the server does not close the issue that a person opened';
end $$;

-- What the fix team takes next: the research's issues come back at their time too, and never one that closed, that a
-- developer works on, or whose fix ships.
insert into ops.user_issue_plans (issue, next, next_at, tries, run_url) select 'LAN-' || n, 'Try once more.', now() - interval '1 hour', 1, 'https://github.com/genesis-ai-dev/langquest-next/actions/runs/1' from unnest(array[9002, 9003, 9004, 9006]) n;
insert into ops.research_items (tag, title, found, why, decision, action, issue, issue_url)
  select 'smoke-one-list-' || n, 't', 'f', 'w', 'recommend', 'ask', 'LAN-' || n, 'https://linear.app/x/issue/LAN-' || n from unnest(array[9002, 9003, 9004, 9006]) n;
set local role service_role;
do $$
declare
  v jsonb;
begin
  assert public.ops_user_issue_plans_due() = '["LAN-9003"]'::jsonb, 'its next try: ' || public.ops_user_issue_plans_due()::text;
  assert public.ops_research_waiting() = '["LAN-9003"]'::jsonb, 'the research''s: ' || public.ops_research_waiting()::text;
  select x into v from jsonb_array_elements(public.ops_user_issue_order()) x where x->>'issue' = 'LAN-9003';
  assert (v->>'priority')::int = 1 and v->>'from' = 'plan', 'in the order with its priority: ' || coalesce(v::text, 'none');
end $$;
reset role;

-- What the one rule reads (server/issueWay.ts): for an open issue what each record and each of its own pull requests
-- says, and for a closed one that it is closed.
insert into ops.pull_requests (number, title, url, state, draft, base, branch, head, created_at, updated_at, closed_at, merged_at, auto_merge, conflict, read_at) values
  (90001, 'Fixes the recording', 'https://github.com/x/y/pull/90001', 'open', true, 'main', 'user-issue/lan-9001', 'a', now(), now(), null, null, false, true, now()),
  (90002, 'Speaks of it', 'https://github.com/x/y/pull/90002', 'open', false, 'main', 'other', 'b', now(), now(), null, null, true, false, now()),
  (90003, 'A copy for older phones', 'https://github.com/x/y/pull/90003', 'open', false, 'release-1', 'copy', 'c', now(), now(), null, null, true, false, now()),
  (90004, 'The team''s', 'https://github.com/x/y/pull/90004', 'closed', false, 'main', 'other-2', 'd', now(), now(), to_timestamp(1800000000), null, false, null, now());
insert into ops.issue_pulls (issue, pull, how) values (9001, 90001, 'branch'), (9001, 90002, 'named'), (9001, 90003, 'title'), (9002, 90001, 'title');
insert into ops.user_issue_fixes (issue, decision, reason, why, pr, at) values ('LAN-9003', 'waits', 'mode', 'It waits.', 90004, to_timestamp(1790000000));
insert into ops.user_issue_notes (issue, text, claude) values ('LAN-9001', 'Merge it.', true);
set local role diag_reader;
do $$
declare
  v jsonb := diag.ops_issue_facts();
  a jsonb; b jsonb; c jsonb;
begin
  select x into a from jsonb_array_elements(v) x where x->>'n' = '9001';
  select x into b from jsonb_array_elements(v) x where x->>'n' = '9002';
  select x into c from jsonb_array_elements(v) x where x->>'n' = '9003';
  assert a->'pulls' = '[{"n": 90001, "state": "open", "draft": true, "team": true, "conflict": true}]'::jsonb, 'its own pull requests into main: ' || a::text;
  assert a->>'state' = 'Todo' and a->>'asked' = 'claude' and not a ? 'taken' and a->>'title' = 'User issue' and a->'kinds' = '["error"]'::jsonb and (a->>'reopened')::bigint > 0, 'its records: ' || a::text;
  assert (select count(*) from jsonb_object_keys(b)) = 4 and b->>'type' = 'completed', 'a closed one says only that: ' || b::text;
  assert c->'pulls' = '[{"n": 90004, "state": "closed", "ended": 1800000000}]'::jsonb and c->'fix' = '{"decision": "waits", "reason": "mode", "pr": 90004, "at": 1790000000}'::jsonb
    and c->>'queue' = 'plan' and (c->>'ask') is null and (c->>'next')::bigint > 0, 'the team''s record: ' || c::text;
end $$;
reset role;
-- A person's message comes before Claude's own, and says when a run has it. One whose last run ended asks nothing now.
-- A choice that the research asks is a person's until a person wrote. The app must change for a video's problem: not the video.
insert into ops.user_issue_notes (issue, text, thread, tries, taken_at) values ('LAN-9001', 'Try again.', 'smoke', 1, now()), ('LAN-9003', 'Do way 1.', 'smoke', 2, now() - interval '4 hours');
update ops.user_issue_plans set next_at = 'infinity' where issue = 'LAN-9003';
update ops.tutorial_suggestions set kind = 'code', decision = 'accepted', fix_state = null, app_asked_at = now(), app_by_claude = true, issue = 'LAN-9001' where id = (select id from ops.tutorial_suggestions where issue like 'LAN-90%' limit 1);
set local role diag_reader;
do $$
declare
  v jsonb := diag.ops_issue_facts();
  a jsonb; c jsonb;
begin
  select x into a from jsonb_array_elements(v) x where x->>'n' = '9001';
  select x into c from jsonb_array_elements(v) x where x->>'n' = '9003';
  assert a->>'asked' = 'person' and (a->>'taken')::boolean, 'a person''s message that a run has: ' || a::text;
  assert (a #>> '{film,app}')::boolean and a #>> '{film,decision}' = 'accepted', 'the app must change: ' || a::text;
  assert not c ? 'asked' and not c ? 'taken' and not c ? 'ask' and c->>'next' = 'never', 'its runs ended with no answer: ' || c::text;
end $$;
reset role;
do $$ begin
  assert not has_function_privilege('authenticated', 'diag.ops_issue_facts()', 'execute') and not has_function_privilege('anon', 'diag.ops_issue_facts()', 'execute'), 'only the dashboard reads the facts';
  assert not has_table_privilege('authenticated', 'ops.issues_open', 'select') and not has_table_privilege('claude_reader', 'ops.issues_open', 'select'), 'the view is the database''s own';
end $$;
rollback;
