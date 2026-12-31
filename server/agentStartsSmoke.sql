-- SQL test of the migration 20261231220000_agent_starts.sql: a change starts the agent that has the next step, once, and
-- what only takes its turn waits for the quarter of an hour. Run by npm run db:test, in a transaction rolled back.
begin;

-- Nothing of this database waits: the rows of other tests, and of a local stack that ran for a while.
delete from diag.records;
delete from diag.feedback;
delete from ops.contact_emails;
delete from ops.user_issue_notes;
delete from ops.user_issues;
delete from ops.user_issue_plans;
delete from ops.research_items;
delete from ops.tutorial_suggestions;
delete from ops.card_questions;
delete from ops.line_resolves;
delete from ops.pull_requests;
delete from ops.agent_starts;

create function pg_temp.starts(p_quarter boolean default false, p_look int default 0) returns text language sql as $$
  select coalesce(string_agg((x->>'workflow') || ' ' || (select string_agg(w, '+' order by w) from jsonb_array_elements_text(x->'why') w), ', ' order by x->>'workflow'), 'none')
  from jsonb_array_elements(public.ops_agents_take(p_quarter, p_look)) x
$$;
-- The last starts as if they were made that long ago, with GitHub's answer.
create function pg_temp.ago(p interval, p_result text default 'started') returns void language sql as $$
  update ops.agent_starts set at = now() - p, result = p_result
$$;

do $$ begin
  assert pg_temp.starts() = 'none' and pg_temp.starts(true) in ('none', 'card-pictures.yml card'), 'nothing waits: ' || pg_temp.starts(true);
end $$;

insert into ops.issues (number, title, state, state_type, priority, created_at, updated_at) values
  (9101, 'User issue: smoke', 'Backlog', 'backlog', 2, now(), now()), (9102, 'User issue: smoke 2', 'Backlog', 'backlog', 2, now(), now())
  on conflict do nothing;
delete from ops.agent_starts;

-- A message that a person sent starts the watch at once, and once: the next minutes give that run time to take it.
insert into ops.user_issue_notes (issue, text, thread, at) values ('LAN-9101', 'Try again.', 'smoke', now() - interval '10 seconds');
do $$ begin
  assert pg_temp.starts() = 'user-issues.yml message', 'a message starts the watch';
  assert pg_temp.starts() = 'none', 'only once';
  perform pg_temp.ago('5 seconds');
  assert pg_temp.starts() = 'none', 'nothing new came since';
  -- Nobody took it by the quarter of an hour.
  perform pg_temp.ago('10 minutes');
  update ops.user_issue_notes set at = now() - interval '11 minutes';
  assert pg_temp.starts() = 'none' and pg_temp.starts(true) like '%user-issues.yml message', 'what waits still starts at the quarter';
  -- A run has it now.
  perform pg_temp.ago('10 minutes');
  update ops.user_issue_notes set taken_at = now(), tries = 1;
  assert pg_temp.starts(true) not like '%user-issues%', 'a run has it';
end $$;

-- GitHub said no: again after five minutes, not each minute.
update ops.user_issue_notes set taken_at = null, tries = 0, at = now() - interval '1 minute';
do $$ begin
  perform pg_temp.ago('3 minutes', 'refused_503');
  assert pg_temp.starts() = 'none', 'GitHub refused a moment ago';
  perform pg_temp.ago('6 minutes', 'refused_503');
  assert pg_temp.starts() = 'user-issues.yml message', 'and is asked again';
end $$;
delete from ops.user_issue_notes;
delete from ops.agent_starts;

-- What a person's tap started counts as a start.
insert into ops.card_questions (card, page, title, context, text, by, at) values ('line:smoke', 'costs', 't', 'c', 'Why?', gen_random_uuid(), now() - interval '10 minutes');
do $$ begin
  perform public.ops_agent_started(null, 'card-questions.yml', 'started');
  assert pg_temp.starts() = 'none', 'the tap started it';
  delete from ops.agent_starts;
  assert pg_temp.starts() = 'card-questions.yml question', 'a question starts its answer';
end $$;
delete from ops.card_questions;
delete from ops.agent_starts;

-- What Claude's own look handed over, and what the Worker's look found, take their turn.
insert into ops.user_issue_notes (issue, text, claude) values ('LAN-9101', 'A fault of the app.', true);
do $$ begin
  assert pg_temp.starts() = 'none' and pg_temp.starts(true, 2) like '%user-issues.yml film+look', 'only at the quarter';
end $$;
delete from ops.user_issue_notes;
delete from ops.agent_starts;

-- The team's own fix that failed its checks after its merge started; not a person's, and not one that waits on a person.
insert into ops.pull_requests (number, title, url, state, draft, base, branch, head, created_at, updated_at, auto_merge, checks, checks_at, read_at) values
  (91001, 'a', 'https://github.com/x/y/pull/91001', 'open', false, 'main', 'claude/x', 'a', now(), now(), true, 'failed', now(), now()),
  (91002, 'b', 'https://github.com/x/y/pull/91002', 'open', false, 'main', 'user-issue/lan-9102', 'b', now(), now(), false, null, null, now());
do $$ begin
  assert pg_temp.starts() = 'none', 'nothing of the team is broken';
  update ops.pull_requests set auto_merge = true, checks = 'failed', checks_at = now() where number = 91002;
  assert pg_temp.starts() = 'user-issues.yml repair', 'the team repairs its own';
end $$;
delete from ops.agent_starts;

-- A video's fix in the app merged: the video is filmed again.
insert into ops.tutorial_suggestions (id, kind, tutorial, title, detail, decision, decided_at, decided_by, issue, issue_url, app_asked_at, app_by_claude) values
  ('0e000000-0000-4000-8000-000000009101', 'code', 'smoke-agent-starts', 't', 'd', 'accepted', now() - interval '2 days', gen_random_uuid(), 'LAN-9102', 'https://linear.app/x/issue/LAN-9102', now() - interval '1 day', true);
insert into ops.user_issue_fixes (issue, decision, why, pr, at) values ('LAN-9102', 'merge', 'It merges.', 91002, now());
do $$ begin
  -- GitHub took it out of the merge queue: its merge stopped, so the team takes its turn with it.
  update ops.pull_requests set checks = null, checks_at = null, auto_merge = false where number = 91002;
  assert pg_temp.starts() = 'none', 'a turn, not a start at once';
  assert pg_temp.starts(true) like '%user-issues.yml repair%', 'it left the queue';
end $$;
delete from ops.agent_starts;
update ops.pull_requests set checks = 'passed', auto_merge = true where number = 91002;
do $$ begin
  assert pg_temp.starts() = 'none', 'its fix did not merge yet';
  update ops.pull_requests set state = 'merged', merged_at = now(), auto_merge = false where number = 91002;
  assert pg_temp.starts() = 'tutorial-review.yml film', 'the merge starts the film';
end $$;

do $$ begin
  assert not has_function_privilege('authenticated', 'public.ops_agents_take(boolean, int)', 'execute') and not has_function_privilege('anon', 'public.ops_agents_take(boolean, int)', 'execute')
    and not has_function_privilege('authenticated', 'public.ops_agent_started(bigint, text, text)', 'execute') and not has_function_privilege('anon', 'public.ops_agent_started(bigint, text, text)', 'execute'), 'only the Worker starts agents';
  assert not has_table_privilege('authenticated', 'ops.agent_starts', 'select'), 'the starts are the team''s';
end $$;
rollback;
