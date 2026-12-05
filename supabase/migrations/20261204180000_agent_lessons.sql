-- The agent team learns from the admins' answers
-- (docs/decisions/2026-12-04-the-agent-team-learns-from-the-admins-answers.md).
--
-- An admin tells Claude what to do with a user issue from its card ("Tell Claude what to do",
-- ops.user_issue_notes). Until now each instruction served only its own issue: the next issue
-- started with nothing of what the admin said before. Now the issue manager writes one general
-- rule from each instruction it answers (`lesson` in fix.json), and every later run of the
-- manager starts with the rules and the last instructions with their answers, to choose as the
-- admin would. The ops dashboard lists the rules, and an admin removes a wrong one.
--
-- 1. ops.agent_lessons keeps each rule: at most 300 characters, the same rule once, the newest 500.
-- 2. ops_agent_lessons_done() takes the rules a run wrote (the Worker's door, /api/user-issues).
-- 3. ops_agent_choices() hands the newest rules and instructions to the next run.
-- 4. diag.ops_agent_lessons() hands the rules to the dashboard.
-- 5. ops_agent_lesson_remove() removes one, from the dashboard (the service role, after
--    apps/web/worker/opsActions.ts checked the person), logged as agent_lesson_remove.

create table if not exists ops.agent_lessons (
  id uuid primary key default gen_random_uuid(),
  -- One general rule, in Claude's words, never an address (server/userIssues.ts checks it).
  text text not null check (length(text) between 1 and 300),
  issue text check (issue is null or issue ~ '^[A-Z]{1,10}-[0-9]{1,7}$'),
  -- The instruction it came from.
  note uuid references ops.user_issue_notes (id) on delete set null,
  run_url text check (run_url is null or run_url ~ '^https://github\.com/genesis-ai-dev/langquest-next/actions/runs/[0-9]{1,20}(/attempts/[0-9]{1,5})?$'),
  at timestamptz not null default now(),
  removed_at timestamptz,
  removed_by uuid
);
create unique index if not exists agent_lessons_once on ops.agent_lessons (lower(text)) where removed_at is null;
create index if not exists agent_lessons_at on ops.agent_lessons (at desc) where removed_at is null;
alter table ops.agent_lessons enable row level security;

create or replace function public.ops_agent_lessons_done(p jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare
  l jsonb;
  v_kept int := 0;
  v_n int;
begin
  if coalesce(p->>'runUrl', '') !~ '^https://github\.com/genesis-ai-dev/langquest-next/actions/runs/[0-9]{1,20}(/attempts/[0-9]{1,5})?$' then
    raise exception 'not a run of this repository' using errcode = '22023';
  end if;
  for l in select value from jsonb_array_elements(coalesce(p->'lessons', '[]'::jsonb)) loop
    insert into ops.agent_lessons (text, issue, note, run_url)
    values (btrim(l->>'text'),
            coalesce(nullif(l->>'issue', ''), (select n.issue from ops.user_issue_notes n where n.id::text = l->>'note')),
            (select n.id from ops.user_issue_notes n where n.id::text = l->>'note'), p->>'runUrl')
    on conflict do nothing;
    get diagnostics v_n = row_count;
    v_kept := v_kept + v_n;
  end loop;
  -- The newest 500 rules stay; an older one goes.
  delete from ops.agent_lessons a where a.removed_at is null
    and a.id not in (select b.id from ops.agent_lessons b where b.removed_at is null order by b.at desc limit 500);
  return v_kept;
end $$;
revoke all on function public.ops_agent_lessons_done from public, anon, authenticated;
grant execute on function public.ops_agent_lessons_done to service_role;

-- What the issue manager starts with: the newest 40 rules, the newest 12 instructions on any issue
-- with Claude's answers, and the newest 12 issues an admin closed on the dashboard, with what the
-- team had said of each (scripts/user-issues.mjs CHOICES holds the same numbers).
create or replace function public.ops_agent_choices() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'lessons', coalesce((select jsonb_agg(jsonb_build_object('at', x.at, 'issue', x.issue, 'text', x.text) order by x.at desc)
      from (select * from ops.agent_lessons a where a.removed_at is null order by a.at desc limit 40) x), '[]'::jsonb),
    'answers', coalesce((select jsonb_agg(jsonb_build_object('at', x.at, 'issue', x.issue, 'text', x.text, 'result', x.result, 'answer', x.answer) order by x.at desc)
      from (select * from ops.user_issue_notes n where n.answered_at is not null order by n.at desc limit 12) x), '[]'::jsonb),
    'handled', coalesce((select jsonb_agg(jsonb_build_object('at', x.at, 'issue', x.target, 'closed', x.detail,
        'decision', f.decision, 'reason', f.reason, 'verdict', f.verdict) order by x.at desc)
      from (select * from ops.actions a where a.action = 'issue_close' and a.result = 'ok' order by a.at desc limit 12) x
      left join ops.user_issue_fixes f on f.issue = x.target), '[]'::jsonb))
$$;
revoke all on function public.ops_agent_choices from public, anon, authenticated;
grant execute on function public.ops_agent_choices to service_role;

create or replace function diag.ops_agent_lessons() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'at', x.at, 'issue', x.issue, 'text', x.text) order by x.at desc), '[]'::jsonb)
  from (select * from ops.agent_lessons a where a.removed_at is null order by a.at desc limit 100) x
$$;
revoke all on function diag.ops_agent_lessons from public;
grant execute on function diag.ops_agent_lessons to diag_reader;

create or replace function public.ops_agent_lesson_remove(p_id uuid, p_by uuid) returns boolean
language sql security definer set search_path = '' as $$
  with gone as (
    update ops.agent_lessons set removed_at = now(), removed_by = p_by where id = p_id and removed_at is null returning 1
  )
  select exists (select 1 from gone)
$$;
revoke all on function public.ops_agent_lesson_remove from public, anon, authenticated;
grant execute on function public.ops_agent_lesson_remove to service_role;

-- The dashboard's new action, in its log (ops.actions). Other branches change this list too, so this
-- adds the name to the list that is there (as 20261202140000_ops_actions_issue_close.sql does).
do $$
declare
  v_def text;
  v_names text[];
begin
  select pg_get_constraintdef(c.oid) into v_def
  from pg_constraint c where c.conrelid = 'ops.actions'::regclass and c.conname = 'actions_action_check';
  if v_def is null then raise exception 'ops.actions has no actions_action_check to add to'; end if;
  if v_def ~ '''\{' then
    v_names := string_to_array(substring(v_def from '''\{([^}]*)\}'''), ',');
  else
    select array_agg(m[1]) into v_names from regexp_matches(v_def, '''([a-z_]+)''', 'g') m;
  end if;
  if coalesce(array_length(v_names, 1), 0) < 10 then raise exception 'read only % names from %', coalesce(array_length(v_names, 1), 0), v_def; end if;
  v_names := array(select distinct x from unnest(v_names || array['agent_lesson_remove']) x order by x);
  alter table ops.actions drop constraint if exists actions_action_check;
  execute format('alter table ops.actions add constraint actions_action_check check (action = any (%L::text[]))', v_names);
end $$;
