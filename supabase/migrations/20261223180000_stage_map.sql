-- The map of the videos and the issues on the ops dashboard (docs/stage-map.md,
-- docs/decisions/2026-12-23-the-stage-map-is-a-page-the-team-can-change.md). Caleb (2026-12-23, thread "Show all
-- issue stages as a flowchart"): "implement this feature in a new page on the dashboard".
--
-- - ops.map_drafts and ops.map_versions: the maps the team draws, and each kept version of one. A draft is a picture
--   of how the work could go: nothing in the process reads it. Only the service role writes them, through the
--   dashboard's actions `map-save` and `map-remove`, recorded in ops.actions. A removed draft stays, marked.
-- - diag.ops_stage_map(): what the page needs to say where each open issue is, how issues moved in the last 72 hours,
--   what Claude used, and how the stages did. It reads only.

create table if not exists ops.map_drafts (
  id uuid primary key,
  name text not null check (char_length(name) between 1 and 60),
  made_at timestamptz not null default now(),
  made_by uuid,
  -- Set when a person removes the draft.
  gone_at timestamptz,
  gone_by uuid
);
alter table ops.map_drafts enable row level security;

create table if not exists ops.map_versions (
  id uuid primary key,
  draft uuid not null references ops.map_drafts (id) on delete cascade,
  -- In the order they were kept.
  n bigint generated always as identity,
  at timestamptz not null default now(),
  by uuid,
  -- A change that Claude made for that person.
  claude boolean not null default false,
  -- A name a person gave the version.
  name text check (char_length(name) between 1 and 60),
  -- What changed, a short sentence each.
  what jsonb not null check (jsonb_typeof(what) = 'array'),
  map jsonb not null check (jsonb_typeof(map) = 'object' and octet_length(map::text) <= 240000)
);
alter table ops.map_versions enable row level security;
create index if not exists map_versions_draft_idx on ops.map_versions (draft, n desc);

-- Keeps one version of a draft, and the draft itself when it is new: `saved`; `changed` when the draft's last version is
-- not the one the person started from, so that no person's work goes over another's; `full` at 200 drafts. The same
-- version sent again takes the place of the one before: a page joins the changes of a few minutes into one version.
create or replace function public.ops_map_save(p_draft uuid, p_name text, p_version uuid, p_after uuid, p_claude boolean,
  p_label text, p_what jsonb, p_map jsonb, p_by uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_last uuid;
  v_gone timestamptz;
begin
  -- Two people who save the same draft at one moment go one after the other.
  perform pg_advisory_xact_lock(hashtextextended('ops.map:' || p_draft::text, 0));
  select d.gone_at into v_gone from ops.map_drafts d where d.id = p_draft;
  if v_gone is not null then return 'changed'; end if;
  select v.id into v_last from ops.map_versions v where v.draft = p_draft order by v.n desc limit 1;
  if v_last is distinct from p_version and v_last is distinct from p_after then return 'changed'; end if;
  if v_last is null and (select count(*) from ops.map_drafts d where d.gone_at is null) >= 200 then return 'full'; end if;
  insert into ops.map_drafts (id, name, made_by) values (p_draft, p_name, p_by)
    on conflict (id) do update set name = excluded.name;
  insert into ops.map_versions (id, draft, by, claude, name, what, map)
    values (p_version, p_draft, p_by, p_claude, p_label, p_what, p_map)
    on conflict (id) do update set at = now(), by = excluded.by, name = excluded.name, what = excluded.what, map = excluded.map
      where map_versions.draft = excluded.draft;
  -- The last 100 versions stay, and each one that has a name.
  delete from ops.map_versions v where v.draft = p_draft and v.name is null
    and v.n <= (select o.n from ops.map_versions o where o.draft = p_draft order by o.n desc offset 100 limit 1);
  return 'saved';
end $$;
revoke all on function public.ops_map_save from public, anon, authenticated;
grant execute on function public.ops_map_save to service_role;

-- A draft off the team's list: true, or false when no such draft was on it.
create or replace function public.ops_map_remove(p_draft uuid, p_by uuid) returns boolean
language sql security definer set search_path = '' as $$
  with gone as (update ops.map_drafts set gone_at = now(), gone_by = p_by where id = p_draft and gone_at is null returning 1)
  select exists (select 1 from gone)
$$;
revoke all on function public.ops_map_remove from public, anon, authenticated;
grant execute on function public.ops_map_remove to service_role;

-- Who kept a version, as the page says it to this person.
create or replace function ops._map_by(p_claude boolean, p_by uuid, p_me uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case when p_claude then 'Claude' when p_by = p_me then 'You'
    else coalesce((select nullif(btrim(p.display_name), '') from public.profiles p where p.id = p_by::text), 'An admin') end
$$;
revoke all on function ops._map_by from public;

-- The team's drafts, each with its last version, the newest first.
create or replace function diag.ops_map_drafts(p_me uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'at', v.at, 'by', ops._map_by(v.claude, v.by, p_me),
    'version', v.id, 'map', v.map) order by v.at desc), '[]'::jsonb)
  from ops.map_drafts d
  cross join lateral (select * from ops.map_versions x where x.draft = d.id order by x.n desc limit 1) v
  where d.gone_at is null
$$;
revoke all on function diag.ops_map_drafts from public;
grant execute on function diag.ops_map_drafts to diag_reader;

-- The versions of one draft, the oldest first.
create or replace function diag.ops_map_versions(p_draft uuid, p_me uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', v.id, 'at', v.at, 'by', ops._map_by(v.claude, v.by, p_me), 'name', v.name))
    || jsonb_build_object('what', v.what, 'map', v.map) order by v.n), '[]'::jsonb)
  from ops.map_versions v join ops.map_drafts d on d.id = v.draft and d.gone_at is null
  where v.draft = p_draft
$$;
revoke all on function diag.ops_map_versions from public;
grant execute on function diag.ops_map_versions to diag_reader;

-- Facts only: src/sources/stageMap.ts says from them where each issue is. No title goes out but the kind it starts with,
-- and no person's words or id.
create or replace function diag.ops_stage_map() returns jsonb
language sql stable security definer set search_path = '' as $$
  with moved as (
    select s.issue from ops.user_issue_steps s where s.at > now() - interval '72 hours'
    union
    select 'LAN-' || e.issue from ops.issue_events e where e.at > now() - interval '72 hours' and e.to_state is not null
    union
    select i.issue from ops.issues i where i.created_at > now() - interval '72 hours'
  ),
  shown as (
    select i.*, i.state_type not in ('completed', 'canceled', 'duplicate') as open
    from ops.issues i
    where i.state_type not in ('completed', 'canceled', 'duplicate') or i.issue in (select issue from moved)
  )
  select jsonb_build_object(
    'issues', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'n', i.number, 'state', i.state, 'type', i.state_type, 'made', extract(epoch from i.created_at)::bigint,
        'title', substring(i.title from '^(Tutorial feedback|Nightly|Research|User issue)'),
        'kinds', (select jsonb_agg(distinct split_part(u.key, ':', 1)) from ops.user_issues u where u.issue = i.issue),
        'filed', case when exists (select 1 from ops.user_issues u where u.issue = i.issue and u.verdict = 'filed') then true end,
        -- A person's instruction that Claude did not answer yet.
        'asked', case when exists (select 1 from ops.user_issue_notes a where a.issue = i.issue and a.answered_at is null and a.tries < ops._user_issue_note_tries()) then true end,
        'tried', case when exists (select 1 from ops.user_issue_tries t where t.issue = i.issue) then true end,
        'research', case when exists (select 1 from ops.research_items r where r.issue = i.issue and r.decision = 'recommend' and r.action in ('fix', 'ask') and r.handed_at is null) then true end,
        'next', (select case when p.next_at = 'infinity'::timestamptz then 'never' when p.next_at is not null then 'set' end from ops.user_issue_plans p where p.issue = i.issue),
        'decision', (select f.decision from ops.user_issue_fixes f where f.issue = i.issue),
        'pr', (select f.pr from ops.user_issue_fixes f where f.issue = i.issue),
        'film', (select jsonb_strip_nulls(jsonb_build_object('decision', t.decision, 'fix', t.fix_state, 'waits', case when t.waits_at is not null then true end))
          from ops.tutorial_suggestions t where t.issue = i.issue order by t.made_at desc limit 1)
      )) order by i.number) from shown i), '[]'::jsonb),
    -- What happened to each issue that moved: the watch's steps, and each change of its state, the oldest first.
    'steps', coalesce((select jsonb_object_agg(x.issue, x.steps) from (
        select m.issue, (select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('at', extract(epoch from l.at)::bigint, 'k', l.kind, 'dec', l.dec, 'st', l.st)) order by l.at)
          from (select s.at, s.kind, s.detail->>'decision' as dec, s.detail->>'state' as st from ops.user_issue_steps s where s.issue = m.issue
            union all
            select e.at, 'state', null, e.to_state from ops.issue_events e where 'LAN-' || e.issue = m.issue and e.to_state is not null) l) as steps
        from moved m) x where x.steps is not null), '{}'::jsonb),
    'used', coalesce((select jsonb_object_agg(a.agent, a.usd) from (
        select c.agent, round(sum(c.usd), 2) as usd from ops.claude_sessions c where c.started_at > now() - interval '3 days' and c.usd > 0 group by c.agent) a), '{}'::jsonb),
    'did', (select jsonb_build_object(
        'tries', count(*) filter (where s.kind = 'handed'), 'tried', count(distinct s.issue) filter (where s.kind = 'handed'),
        'ready', count(*) filter (where s.kind = 'fix' and s.detail->>'decision' in ('merge', 'waits')),
        'nofix', count(*) filter (where s.kind = 'fix' and s.detail->>'decision' = 'none'),
        'back', count(distinct s.issue) filter (where s.kind = 'reopened'))
      from ops.user_issue_steps s where s.at > now() - interval '7 days'),
    'live', (select count(distinct e.issue) from ops.issue_events e where e.at > now() - interval '7 days' and e.to_state = 'Live'),
    -- From the first fix that waited to the merge, for each issue merged in the last 14 days, in hours.
    'mergeHours', coalesce((select jsonb_agg(round((extract(epoch from w.merged - w.first) / 3600)::numeric, 1) order by w.merged - w.first) from (
        select s.issue, max(s.at) as merged,
          (select min(f.at) from ops.user_issue_steps f where f.issue = s.issue and f.kind = 'fix' and f.detail->>'decision' in ('merge', 'waits') and f.at > now() - interval '60 days') as first
        from ops.user_issue_steps s where s.kind = 'merged' and s.at > now() - interval '14 days' group by s.issue) w where w.merged >= w.first), '[]'::jsonb)
  )
$$;
revoke all on function diag.ops_stage_map from public;
grant execute on function diag.ops_stage_map to diag_reader;

-- The page's actions, in the log's list: added to the names the check has now, whichever migration came last.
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
  v_names := array(select distinct x from unnest(v_names || array['map_remove', 'map_save']) x order by x);
  alter table ops.actions drop constraint if exists actions_action_check;
  execute format('alter table ops.actions add constraint actions_action_check check (action = any (%L::text[]))', v_names);
end $$;
