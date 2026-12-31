-- The assistant of Bring in our own content, and its limit for each day
-- (docs/own-content.md, docs/decisions/2026-12-28-an-assistant-writes-the-rules-within-a-daily-limit.md).
-- The app Worker asks a model for a change to an organization's rules
-- (apps/web/worker/contentAssistant.ts); here is what each answer cost and
-- how much an organization may use in a day (UTC). No word that an
-- organization or the model wrote is kept.

create table public.content_assistant_runs (
  id uuid primary key default gen_random_uuid(),
  org_id text not null,
  by_id text not null,
  at timestamptz not null default clock_timestamp(),
  -- Null while it runs: until then `cost_usd` is what is held for it.
  ended_at timestamptz,
  cost_usd numeric(12, 6) not null check (cost_usd >= 0),
  model text not null check (length(model) <= 200),
  -- How much the model read and wrote, in its own units.
  units_read int not null default 0,
  units_wrote int not null default 0,
  -- Why there was no answer: the service's status, or a word of ours.
  fault text check (length(fault) <= 40)
);
create index content_assistant_runs_org_idx on public.content_assistant_runs (org_id, at desc);
create index content_assistant_runs_at_idx on public.content_assistant_runs (at desc);
alter table public.content_assistant_runs enable row level security;
revoke all on table public.content_assistant_runs from public, anon, authenticated;
grant all on table public.content_assistant_runs to service_role;

-- Dollars a day: the row '*' for every organization, and one for each that has its own.
create table public.content_assistant_limits (
  org_id text primary key,
  usd_per_day numeric(8, 2) not null check (usd_per_day between 0 and 1000),
  changed_by text not null,
  changed_at timestamptz not null default clock_timestamp()
);
alter table public.content_assistant_limits enable row level security;
revoke all on table public.content_assistant_limits from public, anon, authenticated;
grant all on table public.content_assistant_limits to service_role;
insert into public.content_assistant_limits (org_id, usd_per_day, changed_by) values ('*', 5, 'migration');

-- Who asked and who set a limit are people: Claude's read-only logins read what it cost
-- (docs/decisions/2026-12-16-claude-reads-no-work-of-people.md).
revoke select on public.content_assistant_runs, public.content_assistant_limits from claude_reader, agent_reader;
grant select (id, org_id, at, ended_at, cost_usd, model, units_read, units_wrote, fault) on public.content_assistant_runs to claude_reader, agent_reader;
grant select (org_id, usd_per_day, changed_at) on public.content_assistant_limits to claude_reader, agent_reader;

create function public._content_assistant_day() returns timestamptz
language sql stable set search_path = '' as $$ select date_trunc('day', now() at time zone 'UTC') at time zone 'UTC'; $$;
revoke all on function public._content_assistant_day() from public, anon, authenticated;

-- {"used", "limit"} in dollars today, and when the next day starts ("again").
create function public._content_assistant_use(p_org text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'used', (select coalesce(sum(r.cost_usd), 0) from public.content_assistant_runs r where r.org_id = p_org and r.at >= public._content_assistant_day()),
    'limit', (select l.usd_per_day from public.content_assistant_limits l where l.org_id in (p_org, '*') order by (l.org_id = '*') limit 1),
    'again', public._content_assistant_day() + interval '1 day');
$$;
revoke all on function public._content_assistant_use(text) from public, anon, authenticated;

create function public.content_assistant_use(p_org text, p_by text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when public._may_import(p_org, p_by) then public._content_assistant_use(p_org) end;
$$;
revoke all on function public.content_assistant_use(text, text) from public, anon, authenticated;
grant execute on function public.content_assistant_use(text, text) to service_role;

-- Hold money for one answer. `run` is null at the limit; null when this person may not.
create function public.content_assistant_begin(p_org text, p_by text, p_model text, p_reserve numeric) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_use jsonb; v_run uuid;
begin
  if not public._may_import(p_org, p_by) then return null; end if;
  perform pg_advisory_xact_lock(hashtext('content-assistant:' || p_org));
  v_use := public._content_assistant_use(p_org);
  if (v_use->>'used')::numeric < (v_use->>'limit')::numeric then
    insert into public.content_assistant_runs (org_id, by_id, cost_usd, model) values (p_org, p_by, greatest(p_reserve, 0), p_model) returning id into v_run;
  end if;
  return v_use || jsonb_build_object('run', v_run);
end $$;
revoke all on function public.content_assistant_begin(text, text, text, numeric) from public, anon, authenticated;
grant execute on function public.content_assistant_begin(text, text, text, numeric) to service_role;

-- What it cost in the end; null keeps what was held.
create function public.content_assistant_end(p_run uuid, p_cost numeric, p_read int, p_wrote int, p_fault text) returns void
language sql security definer set search_path = '' as $$
  update public.content_assistant_runs set ended_at = clock_timestamp(), cost_usd = case when p_cost is null then cost_usd else greatest(p_cost, 0) end, units_read = coalesce(p_read, 0), units_wrote = coalesce(p_wrote, 0), fault = p_fault
    where id = p_run and ended_at is null;
$$;
revoke all on function public.content_assistant_end(uuid, numeric, int, int, text) from public, anon, authenticated;
grant execute on function public.content_assistant_end(uuid, numeric, int, int, text) to service_role;

-- ---- staff (the ops dashboard) -----------------------------------------------------------------

-- The dollars a day of one organization, or of all ('*'); null gives one the limit of all again. `ok`, or `not_found`, `bad`.
create function public.content_assistant_limit_set(p_org text, p_usd numeric, p_by text) returns text
language plpgsql security definer set search_path = '' as $$
begin
  if public.caller_id() is not null then raise exception 'service role only' using errcode = '42501'; end if;
  if coalesce(btrim(p_by), '') = '' then raise exception 'say who' using errcode = '22023'; end if;
  if p_usd is null and p_org = '*' or p_usd < 0 or p_usd > 1000 then return 'bad'; end if;
  if p_org <> '*' and public.org_name(p_org) is null then return 'not_found'; end if;
  if p_usd is null then delete from public.content_assistant_limits where org_id = p_org;
  else
    insert into public.content_assistant_limits (org_id, usd_per_day, changed_by) values (p_org, p_usd, p_by)
      on conflict (org_id) do update set usd_per_day = excluded.usd_per_day, changed_by = excluded.changed_by, changed_at = clock_timestamp();
  end if;
  return 'ok';
end $$;
revoke all on function public.content_assistant_limit_set(text, numeric, text) from public, anon, authenticated;
grant execute on function public.content_assistant_limit_set(text, numeric, text) to service_role;

-- Every organization that used it in the last 30 days or has a limit of its own: dollars today and in 30 days, answers, and today's failures by kind.
create function diag.ops_content_assistant() returns jsonb
language sql stable security definer set search_path = '' as $$
  with ids as (
    select r.org_id from public.content_assistant_runs r where r.at > now() - interval '30 days'
    union select l.org_id from public.content_assistant_limits l where l.org_id <> '*'
  ), rows as (
    select i.org_id, public._content_assistant_use(i.org_id) as use,
      (select coalesce(sum(r.cost_usd), 0) from public.content_assistant_runs r where r.org_id = i.org_id and r.at > now() - interval '30 days') as month,
      (select count(*) from public.content_assistant_runs r where r.org_id = i.org_id and r.at >= public._content_assistant_day()) as answers
    from ids i
  )
  select jsonb_build_object(
    'limit', (select l.usd_per_day from public.content_assistant_limits l where l.org_id = '*'),
    'again', public._content_assistant_day() + interval '1 day',
    'faults', coalesce((select jsonb_object_agg(f.fault, f.n) from (select r.fault, count(*) as n from public.content_assistant_runs r where r.at >= public._content_assistant_day() and r.fault is not null group by r.fault) f), '{}'::jsonb),
    'orgs', coalesce((select jsonb_agg(jsonb_build_object('orgId', x.org_id, 'orgName', public.org_name(x.org_id), 'used', x.use->'used', 'limit', x.use->'limit', 'month', x.month, 'answers', x.answers,
        'own', exists (select 1 from public.content_assistant_limits l where l.org_id = x.org_id)) order by (x.use->>'used')::numeric desc, x.month desc)
      from (select * from rows order by (use->>'used')::numeric desc, month desc limit 100) x), '[]'::jsonb));
$$;
revoke all on function diag.ops_content_assistant() from public;
grant execute on function diag.ops_content_assistant() to diag_reader;

-- Setting a limit is a dashboard action (ops.actions), added to the names the check has now.
do $$ declare v_def text; v_names text[]; begin
  select pg_get_constraintdef(c.oid) into v_def
  from pg_constraint c where c.conrelid = 'ops.actions'::regclass and c.conname = 'actions_action_check';
  if v_def is null then raise exception 'ops.actions has no actions_action_check to add to'; end if;
  if v_def ~ '''\{' then
    v_names := string_to_array(substring(v_def from '''\{([^}]*)\}'''), ',');
  else
    select array_agg(m[1]) into v_names from regexp_matches(v_def, '''([a-z_]+)''', 'g') m;
  end if;
  if coalesce(array_length(v_names, 1), 0) < 10 then raise exception 'read only % names from %', coalesce(array_length(v_names, 1), 0), v_def; end if;
  v_names := array(select distinct x from unnest(v_names || array['assistant_limit']) x order by x);
  alter table ops.actions drop constraint if exists actions_action_check;
  execute format('alter table ops.actions add constraint actions_action_check check (action = any (%L::text[]))', v_names);
end $$;
