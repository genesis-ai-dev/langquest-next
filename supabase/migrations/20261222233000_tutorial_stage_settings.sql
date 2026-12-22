-- How much each stage of the tutorial videos does at a time, set from the ops dashboard
-- (docs/decisions/2026-12-22-the-video-queues-as-a-map-and-a-calendar.md). Caleb (2026-12-22, thread "Hand tutorial
-- video issues to agents"): "Someone in the dashboard should be able to change some things, look if claude looks at
-- videos now (instead of just at night), or if more should be checked at a time."
--
-- - One row, with today's numbers as its defaults, so nothing changes on merge but the look's own number.
-- - Only the service role writes it, through the dashboard's action `tutorial-setting`, recorded in ops.actions as
--   `tutorial_setting`. "Look now" and "Film now" start the workflows and are recorded as `tutorial_look` and
--   `tutorial_film`.
-- - The workflows read it through the Worker's doors (/api/tutorial-review, /api/tutorial-filmed).
-- - The dashboard reads it, with the looks of the last 14 days, through diag.ops_tutorial_stages().

create table if not exists ops.tutorial_settings (
  one boolean primary key default true check (one),
  -- Failed or held films Claude's look answers at a time.
  look_films int not null default 30 check (look_films between 5 and 100),
  -- App languages filmed at the same time.
  film_languages int not null default 5 check (film_languages between 1 and 8),
  -- Accepted changes Claude starts in one fix run (each 30 minutes).
  fix_changes int not null default 3 check (fix_changes between 1 and 6),
  set_at timestamptz,
  set_by uuid
);
alter table ops.tutorial_settings enable row level security;
insert into ops.tutorial_settings (one) values (true) on conflict (one) do nothing;

create or replace function ops.tutorial_settings_json() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('lookFilms', look_films, 'filmLanguages', film_languages, 'fixChanges', fix_changes, 'setAt', set_at)
  from ops.tutorial_settings
$$;
revoke all on function ops.tutorial_settings_json from public;

-- The numbers, for the workflows (through the Worker).
create or replace function public.ops_tutorial_settings() returns jsonb
language sql stable security definer set search_path = '' as $$ select ops.tutorial_settings_json() $$;
revoke all on function public.ops_tutorial_settings from public, anon, authenticated;
grant execute on function public.ops_tutorial_settings to service_role;

-- A person changes one number: the settings after it. A number outside its limits is refused by the table's checks.
create or replace function public.ops_tutorial_setting_set(p_key text, p_value int, p_by uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if p_value is null or p_key is null or p_key not in ('lookFilms', 'filmLanguages', 'fixChanges') then
    raise exception 'not a setting: % %', p_key, p_value using errcode = '22023';
  end if;
  update ops.tutorial_settings set
    look_films = case when p_key = 'lookFilms' then p_value else look_films end,
    film_languages = case when p_key = 'filmLanguages' then p_value else film_languages end,
    fix_changes = case when p_key = 'fixChanges' then p_value else fix_changes end,
    set_at = now(), set_by = p_by
  where one;
  return ops.tutorial_settings_json();
end $$;
revoke all on function public.ops_tutorial_setting_set from public, anon, authenticated;
grant execute on function public.ops_tutorial_setting_set to service_role;

-- For the dashboard: the numbers, and Claude's looks of the last 14 days, newest first. No person's id.
create or replace function diag.ops_tutorial_stages() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'settings', ops.tutorial_settings_json(),
    'looks', coalesce((select jsonb_agg(jsonb_build_object('at', r.at, 'runUrl', r.run_url, 'suggested', r.suggested) order by r.at desc)
      from (select at, run_url, suggested from ops.tutorial_reviews where at > now() - interval '15 days' order by at desc limit 200) r), '[]'::jsonb)
  )
$$;
revoke all on function diag.ops_tutorial_stages from public;
grant execute on function diag.ops_tutorial_stages to diag_reader;

-- The dashboard's new actions, in its log: added to the names the check has now, whichever migration came last.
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
  v_names := array(select distinct x from unnest(v_names || array['tutorial_film', 'tutorial_look', 'tutorial_setting']) x order by x);
  alter table ops.actions drop constraint if exists actions_action_check;
  execute format('alter table ops.actions add constraint actions_action_check check (action = any (%L::text[]))', v_names);
end $$;
