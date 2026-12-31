-- A change starts the agent that has the next step (docs/dashboard-truth.md "What starts an agent",
-- docs/decisions/2026-12-31-one-list-and-one-rule-for-the-dashboard.md).
--
-- Until now four workflows on GitHub looked by the clock if they had work: a look of a machine each 5 to 60 minutes, and
-- 1,182 of 1,216 looks of the watch in a week found nothing new. A thing that came just after a look waited for the
-- next one, and GitHub starts those 5 to 25 minutes late. Now the app's Worker asks here each minute which of them has
-- work, and starts it on GitHub. The clock of each workflow stays, slower, for the day that this stops.
--
-- SQL test: server/agentStartsSmoke.sql.

-- Each start that the Worker made or tried: 30 days of them.
create table if not exists ops.agent_starts (
  id bigint generated always as identity primary key,
  workflow text not null check (workflow in ('user-issues.yml', 'tutorial-review.yml', 'card-questions.yml', 'card-pictures.yml')),
  -- What waited: the words of ops.agent_work().
  why text[] not null,
  at timestamptz not null default clock_timestamp(),
  -- What GitHub answered (apps/web/worker/startRun.ts RunStart); null while the Worker asks.
  result text check (length(result) <= 40)
);
alter table ops.agent_starts enable row level security;
revoke all on ops.agent_starts from public, anon, authenticated;
create index if not exists agent_starts_last on ops.agent_starts (workflow, at desc);

-- What waits for an agent now. `since`: when it came, for a start at once; null for what only takes its turn, at the
-- quarter of an hour. `p_slow`: also what costs more to ask.
create or replace function ops.agent_work(p_slow boolean) returns table (workflow text, why text, since timestamptz)
language sql stable security definer set search_path = '' as $$
  -- The watch and the fix team. A person's message that no run has.
  select 'user-issues.yml', 'message', max(n.at) from ops.user_issue_notes n
    where n.answered_at is null and not n.claude and n.tries < ops._note_tries(false) and (n.taken_at is null or n.taken_at < now() - interval '3 hours') having count(*) > 0
  union all
  -- What people sent, that no look has judged (as public.ops_user_issue_watch hands it over).
  select 'user-issues.yml', 'report', max(f.created_at) from diag.feedback f
    where f.kind = 'bug' and f.created_at > now() - interval '14 days' and f.done_at is null
      and not exists (select 1 from ops.watch_ignored w where w.profile_id = f.profile_id)
      and not exists (select 1 from ops.user_issues u where u.key = 'feedback:' || f.id::text) having count(*) > 0
  union all
  select 'user-issues.yml', 'email', max(e.received_at) from ops.contact_emails e
    where e.received_at > now() - interval '14 days' and not exists (select 1 from ops.user_issues u where u.key = 'email:' || e.id::text)
      and ops.report_mark_now('email', e.id::text) not in ('resolved', 'archived') having count(*) > 0
  union all
  -- A failure of a kind that no look has judged, in the last hour. The older ones are in the Worker's own look.
  select 'user-issues.yml', 'failure', max(k.first_at) from (
    select min(h.received_at) as first_at from ops.user_issue_hits(now() - interval '1 hour') h
    where split_part(h.key, ':', 1) <> 'expected' and not exists (select 1 from ops.user_issues u where u.key = h.key) group by h.key) k having count(*) > 0
  union all
  -- The team's own pull request that cannot merge by itself: the job `follow` repairs it (server/issueWay.ts `repairs`).
  select 'user-issues.yml', 'repair', max(case when p.checks = 'failed' then p.checks_at end) from ops.pull_requests p
    where p.state = 'open' and not p.draft and p.base = 'main' and p.branch ~* '^user-issue/lan-[0-9]{1,7}$'
      and (((p.auto_merge or p.merges_at is not null) and (p.conflict or p.checks = 'failed'))
        -- It fell out of the merge queue.
        or (not p.auto_merge and p.merges_at is null and exists (select 1 from ops.user_issue_fixes x where x.pr = p.number and x.decision = 'merge'))) having count(*) > 0
  union all
  -- The fix team's order: a planned try whose time came, and all that takes its turn.
  select 'user-issues.yml', 'issue', max(pl.next_at) from jsonb_array_elements(public.ops_user_issue_order(ops._user_issue_plan_tries())) o
    left join ops.user_issue_plans pl on pl.issue = o->>'issue' and o->>'from' = 'plan' and pl.next_at < now()
    where not coalesce((o->>'held')::boolean, false) having count(*) > 0
  union all
  select 'user-issues.yml', 'film', null from ops.user_issue_notes n
    where n.answered_at is null and n.claude and n.tries < ops._note_tries(true) and (n.taken_at is null or n.taken_at < now() - interval '3 hours') having count(*) > 0
  union all
  -- The accepted changes of the tutorial videos (as public.ops_tutorial_fixes hands them over).
  select 'tutorial-review.yml', 'change', max(case when s.fix_state is null then s.decided_at when s.fix_state = 'failed' then s.fix_at + interval '20 minutes' end)
    from ops.tutorial_suggestions s where ops.tutorial_fixable(s) and s.app_asked_at is null
      and (s.fix_state is null or (s.fix_state = 'working' and s.fix_at < now() - interval '3 hours') or (ops.tutorial_fix_retries(s) and s.fix_at < now() - interval '20 minutes')) having count(*) > 0
  union all
  -- One that is written: its test film and its pull request go on.
  select 'tutorial-review.yml', 'open', max(greatest(p.merged_at, p.closed_at, p.checks_at)) from ops.tutorial_suggestions s left join ops.pull_requests p on p.number = s.fix_pr
    where s.fix_state = 'open' having count(*) > 0
  union all
  -- A fix of the app for a video merged: the video is filmed again.
  select 'tutorial-review.yml', 'film', max(p.merged_at) from ops.tutorial_suggestions s
    join ops.user_issue_fixes x on x.issue = s.issue and x.at >= s.app_asked_at join ops.pull_requests p on p.number = x.pr and p.state = 'merged'
    where s.app_asked_at > now() - interval '30 days' and s.app_refilm_at is null having count(*) > 0
  union all
  -- The questions on the cards, and the resolved lines whose next check is due.
  select 'card-questions.yml', 'question', max(q.at) from ops.card_questions q where q.answered_at is null and q.tries < ops._card_question_tries() having count(*) > 0
  union all
  select 'card-questions.yml', 'line', max(coalesce(r.tried_at, r.at) + ops._line_resolve_every()) from ops.line_resolves r
    where r.ended_at is null and r.verdict is distinct from 'back' and coalesce(r.tried_at, r.at) < now() - ops._line_resolve_every() having count(*) > 0
  union all
  -- The issue cards with no picture for their words of now (as public.ops_issue_pictures_todo).
  select 'card-pictures.yml', 'card', null from ops.issue_card_words() w left join ops.issue_pictures p on p.issue = w.issue
    where p_slow and w.is_open and (p.issue is null or p.drawn_from <> w.words_hash or (p.drawing is null and p.at < now() - interval '7 days')) having count(*) > 0
$$;
revoke all on function ops.agent_work from public;

-- Which workflows to start now, each once: [{ id, workflow, why }]. Something new starts its workflow at once. What only
-- waits its turn starts it at the quarter of an hour (`p_quarter`, with `p_look`: how many problems the Worker's own look
-- found for the watch). A run on its way is given two minutes to take what waits, and GitHub's no five minutes.
create or replace function public.ops_agents_take(p_quarter boolean default false, p_look int default 0) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v jsonb;
begin
  -- Two of the Worker's machines can ask at the same moment.
  if not pg_try_advisory_xact_lock(hashtext('ops_agents_take')) then return '[]'::jsonb; end if;
  delete from ops.agent_starts where at < now() - interval '30 days';
  with work as (
    select w.workflow, w.why, w.since from ops.agent_work(p_quarter) w
    union all select 'user-issues.yml', 'look', null::timestamptz where p_quarter and p_look > 0
  ), last as (
    select w.workflow, (select max(s.at) from ops.agent_starts s where s.workflow = w.workflow and (s.result is null or s.result = 'started')) as at,
      exists (select 1 from ops.agent_starts s where s.workflow = w.workflow and s.result <> 'started' and s.at > now() - interval '5 minutes') as refused
    from (select distinct workflow from work) w
  ), due as (
    select w.workflow, array_agg(distinct w.why order by w.why) as why from work w join last l on l.workflow = w.workflow
    where not l.refused and (l.at is null or l.at < now() - interval '2 minutes')
    group by w.workflow, l.at having p_quarter or bool_or(w.since > coalesce(l.at, '-infinity'::timestamptz))
  ), made as (
    insert into ops.agent_starts (workflow, why) select d.workflow, d.why from due d returning id, workflow, why
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'workflow', m.workflow, 'why', m.why) order by m.workflow), '[]'::jsonb) into v from made m;
  return v;
end $$;
revoke all on function public.ops_agents_take from public, anon, authenticated;
grant execute on function public.ops_agents_take to service_role;

-- What GitHub answered to a start; or, with no id, a start that a person's tap on the dashboard made.
create or replace function public.ops_agent_started(p_id bigint, p_workflow text, p_result text) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  if p_id is not null then
    update ops.agent_starts set result = left(p_result, 40) where id = p_id;
  else
    insert into ops.agent_starts (workflow, why, result) values (p_workflow, array['tap'], left(p_result, 40));
  end if;
end $$;
revoke all on function public.ops_agent_started from public, anon, authenticated;
grant execute on function public.ops_agent_started to service_role;

insert into diag.job_schedule (job, every, slack, runs_on) values
  ('agent_starts', interval '15 minutes', interval '15 minutes', 'Cloudflare Worker for the app, its cron of each minute (apps/web/worker/agentStarts.ts)'),
  ('user_issue_watch', interval '15 minutes', interval '45 minutes', 'Cloudflare Worker for the app, its cron of each minute at the quarter of an hour (apps/web/worker/agentStarts.ts); and GitHub Actions, user-issues.yml')
on conflict (job) do update set every = excluded.every, slack = excluded.slack, runs_on = excluded.runs_on;
