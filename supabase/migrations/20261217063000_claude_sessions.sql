-- The tokens of each Claude session of the agents, kept, and each user issue's flow through the agents
-- (docs/decisions/2026-12-17-each-issue-card-shows-its-agents-and-tokens.md).
--
-- Since PR 1282 each session leaves an annotation "Claude usage" on its GitHub job (scripts/claude-usage.mjs): the
-- agent, its task (a LAN id, the items a proof took), and the tokens. GitHub keeps them with the run only, and the
-- dashboard cannot read a run's annotations for each card. Caleb Koster, 2026-12-17: "for each and every issue, I
-- should be able to look at the agentic bpmn diagram for each one and see how many tokens were spent at each step".
--
-- 1. ops.claude_sessions keeps the annotations: names and numbers only, never what Claude or a person wrote.
--    .github/workflows/claude-sessions.yml copies them each hour through the Worker's door (/api/claude-sessions).
-- 2. ops_claude_sessions_put() keeps a batch; the same job's session again changes nothing but its numbers.
-- 3. diag.ops_issue_flow(issue) gives one card everything its drawing of the agents needs: every step, the research item that
--    found it, its after-merge checks, the instructions sent from the card (times only), and the sessions that
--    worked on it, each with how many items it worked on at the same time.

create table if not exists ops.claude_sessions (
  -- The GitHub job, and the session's place among the job's notes (the research team runs several in one job).
  job bigint not null check (job > 0),
  n smallint not null default 0 check (n between 0 and 99),
  run bigint not null check (run > 0),
  attempt smallint not null default 1 check (attempt between 1 and 100),
  workflow text not null check (workflow ~ '^[A-Za-z0-9 ._-]{1,60}$'),
  job_name text not null check (length(job_name) between 1 and 120),
  agent text not null check (length(agent) between 1 and 60),
  -- The task the workflow gave: a LAN id, the items a proof took ("LAN-1 LAN-2 research"), a pull request. No words of a person.
  task text check (task is null or length(task) <= 200),
  -- The LAN ids the task names.
  issues text[] not null default '{}' check (cardinality(issues) <= 60),
  started_at timestamptz not null,
  completed_at timestamptz,
  tokens bigint check (tokens is null or tokens >= 0),
  input bigint check (input is null or input >= 0),
  output bigint check (output is null or output >= 0),
  cache_read bigint check (cache_read is null or cache_read >= 0),
  cache_write bigint check (cache_write is null or cache_write >= 0),
  usd numeric(12, 4) check (usd is null or usd >= 0),
  turns int check (turns is null or turns >= 0),
  minutes numeric(8, 1) check (minutes is null or minutes >= 0),
  exact boolean not null default true,
  -- Tokens for each model: { "<model>": { input, output, cacheRead, cacheWrite, usd } }.
  models jsonb not null default '{}'::jsonb check (jsonb_typeof(models) = 'object' and length(models::text) <= 4000),
  at timestamptz not null default now(),
  primary key (job, n)
);
create index if not exists claude_sessions_run on ops.claude_sessions (run);
create index if not exists claude_sessions_issues on ops.claude_sessions using gin (issues);
create index if not exists claude_sessions_started on ops.claude_sessions (started_at desc);
alter table ops.claude_sessions enable row level security;
revoke all on ops.claude_sessions from public, anon, authenticated;

-- 2. A batch from the workflow: { sessions: [{ job, n, run, attempt, workflow, jobName, agent, task, startedAt,
--    completedAt, tokens, input, output, cacheRead, cacheWrite, usd, turns, minutes, exact, models }] }.
create or replace function public.ops_claude_sessions_put(p jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare
  s jsonb;
  v_count int := 0;
  v_task text;
begin
  if jsonb_typeof(p->'sessions') <> 'array' or jsonb_array_length(p->'sessions') > 1000 then
    raise exception 'sessions: at most 1000' using errcode = '22023';
  end if;
  for s in select value from jsonb_array_elements(p->'sessions') loop
    v_task := nullif(left(btrim(regexp_replace(coalesce(s->>'task', ''), '\s+', ' ', 'g')), 200), '');
    insert into ops.claude_sessions as c (job, n, run, attempt, workflow, job_name, agent, task, issues, started_at, completed_at,
        tokens, input, output, cache_read, cache_write, usd, turns, minutes, exact, models)
    values ((s->>'job')::bigint, coalesce((s->>'n')::smallint, 0), (s->>'run')::bigint, coalesce((s->>'attempt')::smallint, 1),
        s->>'workflow', left(s->>'jobName', 120), left(s->>'agent', 60), v_task,
        coalesce((select array_agg(distinct m[1]) from regexp_matches(coalesce(v_task, ''), '\m([A-Z]{1,10}-[0-9]{1,7})\M', 'g') m), '{}'),
        (s->>'startedAt')::timestamptz, nullif(s->>'completedAt', '')::timestamptz,
        (s->>'tokens')::bigint, (s->>'input')::bigint, (s->>'output')::bigint, (s->>'cacheRead')::bigint, (s->>'cacheWrite')::bigint,
        (s->>'usd')::numeric, (s->>'turns')::int, (s->>'minutes')::numeric, coalesce((s->>'exact')::boolean, true),
        case when jsonb_typeof(s->'models') = 'object' then s->'models' else '{}'::jsonb end)
    on conflict (job, n) do update set tokens = excluded.tokens, input = excluded.input, output = excluded.output,
        cache_read = excluded.cache_read, cache_write = excluded.cache_write, usd = excluded.usd, turns = excluded.turns,
        minutes = excluded.minutes, exact = excluded.exact, models = excluded.models, completed_at = excluded.completed_at, at = now()
      where (c.tokens, c.usd, c.turns, c.completed_at) is distinct from (excluded.tokens, excluded.usd, excluded.turns, excluded.completed_at);
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;
revoke all on function public.ops_claude_sessions_put from public, anon, authenticated;
grant execute on function public.ops_claude_sessions_put to service_role;

-- The run id in a run's address.
create or replace function ops._run_id(p_url text) returns bigint
language sql immutable set search_path = '' as $$
  select (substring(p_url from '/actions/runs/([0-9]{1,20})'))::bigint
$$;

-- 3. For one card: the issue's flow through the agents. Facts, times and numbers; no words of a person.
create or replace function diag.ops_issue_flow(p_issue text) returns jsonb
language sql stable security definer set search_path = '' as $$
  with steps as (
    select s.* from ops.user_issue_steps s where s.issue = p_issue order by s.at desc, s.id desc limit 200
  ), found as (
    select r.first_at, r.run_url from ops.research_items r where r.issue = p_issue order by r.first_at limit 1
  ), checks as (
    select m.* from ops.merge_checks m where m.item = p_issue order by m.first_at limit 20
  ), notes as (
    select n.id, n.at, n.taken_at, n.answered_at, n.run_url, n.thread is not null as thread, n.kind, n.pr
    from ops.user_issue_notes n where n.issue = p_issue order by n.at desc limit 50
  ), runs as (
    select ops._run_id(run_url) as run from steps where run_url is not null
    union select ops._run_id(run_url) from found where run_url is not null
    union select ops._run_id(run_url) from notes where run_url is not null
  ), linked as (
    -- The sessions whose task names the issue (the fix team, its reviewer, the proofs after a merge) …
    select c.*, 'task'::text as by from ops.claude_sessions c where p_issue = any(c.issues)
    -- … the sessions with no issue in their task in a run that worked on it (the watch, the strategist, the research team) …
    union all
    select c.*, 'run' from ops.claude_sessions c where cardinality(c.issues) = 0 and c.run in (select run from runs where run is not null)
    -- … and the first look after a merge whose job ran when it named the issue.
    union all
    select c.*, 'look' from ops.claude_sessions c where c.agent = 'merge first look' and cardinality(c.issues) = 0
      and c.run not in (select run from runs where run is not null)
      and exists (select 1 from checks m where m.first_at between c.started_at - interval '1 minute' and coalesce(c.completed_at, c.started_at) + interval '5 minutes')
  )
  select jsonb_build_object(
    'issue', p_issue,
    'steps', coalesce((select jsonb_agg(jsonb_build_object('at', s.at, 'kind', s.kind, 'detail', s.detail - 'cause' - 'causeProof' - 'proven' - 'notProven' - 'next',
        'pr', s.pr, 'run', s.run_url) order by s.at, s.id) from steps s), '[]'::jsonb),
    'found', (select jsonb_build_object('at', f.first_at, 'run', f.run_url) from found f),
    'checks', coalesce((select jsonb_agg(jsonb_build_object('pr', m.pr, 'mergedAt', m.merged_at, 'firstAt', m.first_at, 'at', m.at,
        'finding', m.finding, 'tries', m.tries, 'run', m.run_url) order by m.first_at) from checks m), '[]'::jsonb),
    'notes', coalesce((select jsonb_agg(jsonb_build_object('at', n.at, 'takenAt', n.taken_at, 'answeredAt', n.answered_at, 'run', n.run_url,
        'thread', n.thread, 'kind', n.kind, 'pr', n.pr) order by n.at) from notes n), '[]'::jsonb),
    'sessions', coalesce((select jsonb_agg(jsonb_build_object('job', l.job, 'n', l.n, 'run', l.run, 'agent', l.agent, 'task', l.task, 'by', l.by,
        'startedAt', l.started_at, 'completedAt', l.completed_at, 'tokens', l.tokens, 'usd', l.usd, 'turns', l.turns, 'minutes', l.minutes,
        'exact', l.exact,
        -- How many items the session worked on: the words of a proof's task; the issues the watch filed or added to
        -- in its run; the issues the strategist's run handed to the fix team; the items the research run found.
        'share', case
          when l.by = 'task' then greatest(1, cardinality(regexp_split_to_array(coalesce(l.task, ''), '\s+')))
          when l.by = 'run' and l.agent ~ '^research' then greatest(1, (select count(*) from ops.research_items r where ops._run_id(r.run_url) = l.run))
          when l.by = 'run' then greatest(1, (select count(distinct s.issue) from ops.user_issue_steps s where ops._run_id(s.run_url) = l.run
            and s.kind = any(case when l.agent = 'watch' then array['filed', 'known', 'grew'] when l.agent = 'strategist' then array['handed']
                                  else array['filed', 'known', 'grew', 'handed', 'taken', 'plan', 'fix'] end)))
          else greatest(1, (select count(distinct m.item) from ops.merge_checks m
            where m.first_at between l.started_at - interval '1 minute' and coalesce(l.completed_at, l.started_at) + interval '5 minutes')) end)
      order by l.started_at, l.job, l.n) from (select distinct on (job, n) * from linked order by job, n, by desc) l), '[]'::jsonb),
    'tokensSince', (select min(c.started_at) from ops.claude_sessions c)
  )
  where p_issue ~ '^[A-Z]{1,10}-[0-9]{1,7}$'
$$;
revoke all on function diag.ops_issue_flow from public;
grant execute on function diag.ops_issue_flow to diag_reader;
