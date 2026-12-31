-- A brief record of each session of the agents that use the app (docs/app-agents.md, "Each session on the dashboard",
-- docs/decisions/2026-12-31-agents-use-the-app-as-people-do.md). Caleb Koster, 2026-12-31: "There should be a brief
-- record of each session that agents run through in the dashboard somewhere appropriate".
--
-- Once a week .github/workflows/app-agents.yml runs four groups of agents. Until now only what they found reached the
-- dashboard, as issues; who ran, and how it ended, stayed in a file on GitHub, and for one group nowhere.
--
-- 1. ops.agent_runs: one group in one run of the workflow. ops.agent_run_sessions: each of its sessions, with who the
--    agent played, its goal, how it ended and what it did. Written by Claude about invented people, or about a real
--    team as "Team C" with counts only: no name, no email and no words of a person, so claude_reader and agent_reader
--    may read them, as every ops table by default.
-- 2. public.ops_agent_run_put(): keeps one group's record, through the app Worker's door for that workflow
--    (apps/web/worker/agentRuns.ts). The same run sent again takes the place of what it sent before. Rows stay 400
--    days, and the sessions' pictures 90.
-- 3. diag.ops_agent_runs(): the newest 40 for the dashboard's page (10 weeks of four groups).

create table if not exists ops.agent_runs (
  -- The run on GitHub, and which try of it sent this last.
  run bigint not null check (run > 0),
  attempt smallint not null default 1 check (attempt between 1 and 100),
  -- A group of scripts/app-agents/groups.mjs.
  grp text not null check (grp in ('new-people', 'full-team', 'team-followers', 'problem-makers')),
  at timestamptz not null default now(),
  -- The week's situation, in one to three sentences.
  situation text check (situation is null or length(situation) between 1 and 600),
  -- What the group found: [{ "title", "issue" }], in its own order. issue is the one it became or that had it already;
  -- null when it was not filed (code files at most 3 a week). They are kept here and not with a session, because
  -- several sessions can lead to one finding, and a lead can find one that no single session shows.
  findings jsonb not null default '[]' check (jsonb_typeof(findings) = 'array' and jsonb_array_length(findings) <= 10 and octet_length(findings::text) <= 10000),
  primary key (run, grp)
);
create index if not exists agent_runs_at on ops.agent_runs (at desc);
alter table ops.agent_runs enable row level security;
revoke all on ops.agent_runs from public, anon, authenticated;

create table if not exists ops.agent_run_sessions (
  run bigint not null,
  grp text not null,
  n smallint not null check (n between 1 and 60),
  who text not null check (length(who) between 1 and 120),
  goal text not null check (length(goal) between 1 and 160),
  -- done: it reached the goal. stopped: the person gave up or had no more time. failed: the session itself broke.
  ended text not null check (ended in ('done', 'stopped', 'failed')),
  steps int check (steps is null or steps between 0 and 10000),
  minutes numeric(6, 1) check (minutes is null or minutes between 0 and 10000),
  did text check (did is null or length(did) between 1 and 300),
  -- What of the app it used, in short words ("record passage").
  features text[] not null default '{}' check (cardinality(features) <= 40),
  -- The finding it led to: its place in the run's findings, from 0.
  finding smallint check (finding is null or finding between 0 and 9),
  -- A picture kept through the issues door (ops.issue_files by path).
  picture_path text check (picture_path is null or (length(picture_path) <= 300 and picture_path ~ '^lan/[A-Za-z0-9._/-]+$')),
  -- A team's own page on the dashboard, for the group that follows real teams.
  look text check (look is null or (length(look) <= 200 and look ~ '^https://app\.langquest\.org/ops-dashboard/org/')),
  primary key (run, grp, n),
  foreign key (run, grp) references ops.agent_runs (run, grp) on delete cascade
);
alter table ops.agent_run_sessions enable row level security;
revoke all on ops.agent_run_sessions from public, anon, authenticated;

-- 2. One group's record: { run, attempt, group, situation, findings, sessions: [{ who, goal, ended, steps, minutes, did,
--    features, finding, picture, look }] }, in the order the group wrote them. Answers how many sessions it kept.
create or replace function public.ops_agent_run_put(p jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_run bigint := (p->>'run')::bigint;
  v_group text := p->>'group';
  v_at timestamptz;
  v_count int;
begin
  if jsonb_typeof(p->'sessions') is distinct from 'array' or jsonb_array_length(p->'sessions') > 60 then
    raise exception 'sessions: at most 60' using errcode = '22023';
  end if;
  -- A run that is sent again keeps its first date: it is the same week.
  delete from ops.agent_runs r where r.run = v_run and r.grp = v_group returning r.at into v_at;
  insert into ops.agent_runs (run, attempt, grp, at, situation, findings)
  values (v_run, coalesce((p->>'attempt')::smallint, 1), v_group, coalesce(v_at, now()), p->>'situation', coalesce(p->'findings', '[]'::jsonb));
  insert into ops.agent_run_sessions (run, grp, n, who, goal, ended, steps, minutes, did, features, finding, picture_path, look)
  select v_run, v_group, s.n, s.v->>'who', s.v->>'goal', s.v->>'ended', (s.v->>'steps')::int, (s.v->>'minutes')::numeric, s.v->>'did',
    coalesce((select array_agg(f.v order by f.n) from jsonb_array_elements_text(s.v->'features') with ordinality f(v, n)), '{}'),
    (s.v->>'finding')::smallint, s.v->>'picture', s.v->>'look'
  from jsonb_array_elements(p->'sessions') with ordinality s(v, n);
  get diagnostics v_count = row_count;
  -- The pictures of sessions older than 90 days, when no newer session shows the same one: the dashboard shows the
  -- newest 10 weeks. Only a picture that the sender named "session-…": a finding's own picture stays with its issue.
  delete from ops.issue_files f where f.path ~ '^lan/[0-9a-f]+/session-' and f.path in (
    select s.picture_path from ops.agent_run_sessions s join ops.agent_runs r using (run, grp)
    group by s.picture_path having max(r.at) < now() - interval '90 days');
  update ops.agent_run_sessions s set picture_path = null from ops.agent_runs r
  where r.run = s.run and r.grp = s.grp and s.picture_path is not null and r.at < now() - interval '90 days';
  delete from ops.agent_runs r where r.at < now() - interval '400 days';
  return v_count;
end $$;
revoke all on function public.ops_agent_run_put from public, anon, authenticated;
grant execute on function public.ops_agent_run_put to service_role;

-- 3. The newest first; each with its sessions in their order.
create or replace function diag.ops_agent_runs() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'run', r.run, 'group', r.grp, 'at', r.at, 'situation', r.situation, 'findings', r.findings,
    'sessions', coalesce((
      select jsonb_agg(jsonb_build_object('n', s.n, 'who', s.who, 'goal', s.goal, 'ended', s.ended, 'steps', s.steps, 'minutes', s.minutes,
        'did', s.did, 'features', to_jsonb(s.features), 'finding', s.finding, 'picture', s.picture_path, 'look', s.look) order by s.n)
      from ops.agent_run_sessions s where s.run = r.run and s.grp = r.grp), '[]'::jsonb)) order by r.at desc, r.run desc, r.grp), '[]'::jsonb)
  from (select a.* from ops.agent_runs a order by a.at desc, a.run desc, a.grp limit 40) r
$$;
revoke all on function diag.ops_agent_runs from public;
grant execute on function diag.ops_agent_runs to diag_reader;
