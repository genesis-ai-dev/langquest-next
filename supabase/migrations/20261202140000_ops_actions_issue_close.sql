-- The ops dashboard's log (ops.actions) allows the three taps that read or close an issue in Linear.
--
-- 20261124200000_user_issue_states_now.sql gave the dashboard Close on an issue's card (issue_close) and its
-- reads of Linear (issue_states, and later issue_info), but never added their names to the log's check. So the
-- log refused every one: a close that Linear made, or one refused because the Worker has no Linear key, ended
-- in "It did not work (Error)", with no row to say so. apps/web/worker/opsActions.ts ACTION_NAMES lists every
-- name the Worker logs, and server/opsActionsSmoke.sql logs each one.
--
-- Other branches change this list too, so this adds the names to the list that is there, whatever it holds
-- (as 20261127233000_ops_roadmap.sql does).
do $$
declare
  v_def text;
  v_names text[];
begin
  select pg_get_constraintdef(c.oid) into v_def
  from pg_constraint c where c.conrelid = 'ops.actions'::regclass and c.conname = 'actions_action_check';
  if v_def is null then raise exception 'ops.actions has no actions_action_check to add to'; end if;
  -- The check is written either as ARRAY['a'::text, ...] or, after 20261124013000, as '{a,b}'::text[].
  if v_def ~ '''\{' then
    v_names := string_to_array(substring(v_def from '''\{([^}]*)\}'''), ',');
  else
    select array_agg(m[1]) into v_names from regexp_matches(v_def, '''([a-z_]+)''', 'g') m;
  end if;
  if coalesce(array_length(v_names, 1), 0) < 10 then raise exception 'read only % names from %', coalesce(array_length(v_names, 1), 0), v_def; end if;
  v_names := array(select distinct x from unnest(v_names || array['issue_close', 'issue_states', 'issue_info']) x order by x);
  alter table ops.actions drop constraint if exists actions_action_check;
  execute format('alter table ops.actions add constraint actions_action_check check (action = any (%L::text[]))', v_names);
end $$;
