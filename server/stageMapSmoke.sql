-- The map of the videos and the issues (migration *_stage_map.sql, docs/stage-map.md): a draft and its versions are
-- kept for the team, a save never goes over somebody else's, a removed draft leaves the list, and diag_reader reads
-- where each issue is. Run by `npm run db:test`. Every write rolls back.
\set ON_ERROR_STOP on
begin;

create temporary table ids on commit drop as select
  '5a000000-0000-4000-8000-000000000001'::uuid as draft, '5a000000-0000-4000-8000-0000000000a1'::uuid as v1,
  '5a000000-0000-4000-8000-0000000000a2'::uuid as v2, '5a000000-0000-4000-8000-0000000000a3'::uuid as v3,
  '0d000000-0000-0000-0000-0000000000aa'::uuid as me, '0d000000-0000-0000-0000-0000000000bb'::uuid as other;
grant select on ids to service_role, diag_reader;

set local role service_role;
do $$
declare i ids%rowtype; m constant jsonb := '{"v": 3, "stages": [], "areas": []}'; r text;
begin
  select * into i from ids;
  assert public.ops_map_save(i.draft, 'Draft 1', i.v1, null, false, null, '["Started"]', m, i.me) = 'saved', 'a new draft';
  assert public.ops_map_save(i.draft, 'Draft 1', i.v1, null, false, null, '["Started", "More"]', m, i.me) = 'saved', 'the same version again';
  assert public.ops_map_save(i.draft, 'Better', i.v2, i.v1, true, 'Good', '["Claude added a stage"]', m, i.me) = 'saved', 'the next version';
  assert public.ops_map_save(i.draft, 'Mine', i.v3, i.v1, false, null, '["Late"]', m, i.other) = 'changed', 'from an old version';
  begin
    r := public.ops_map_save(i.draft, 'Better', i.v3, i.v2, false, null, '[]', to_jsonb('x'::text), i.me);
    raise exception 'a map that is no map was kept: %', r;
  exception when check_violation then null;
  end;
  begin
    perform 1 from ops.map_versions;
    raise exception 'service_role read the table itself';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

grant diag_reader to postgres;
set local role diag_reader;
do $$
declare i ids%rowtype; d jsonb; v jsonb; f jsonb;
begin
  select * into i from ids;
  d := (select x from jsonb_array_elements(diag.ops_map_drafts(i.me)) x where x->>'id' = i.draft::text);
  assert d->>'name' = 'Better' and d->>'version' = i.v2::text and d->>'by' = 'Claude' and d->'map'->>'v' = '3', format('the draft: %s', d);
  v := diag.ops_map_versions(i.draft, i.me);
  assert jsonb_array_length(v) = 2 and v->0->>'by' = 'You' and jsonb_array_length(v->0->'what') = 2 and v->1->>'name' = 'Good', format('its versions: %s', v);
  assert diag.ops_map_versions(i.draft, i.other)->0->>'by' = 'An admin', 'another person sees no id';
  f := diag.ops_stage_map();
  assert jsonb_typeof(f->'issues') = 'array' and jsonb_typeof(f->'steps') = 'object' and jsonb_typeof(f->'used') = 'object'
    and f->'did' ? 'tries' and jsonb_typeof(f->'mergeHours') = 'array', format('the facts: %s', left(f::text, 300));
  begin
    perform public.ops_map_remove(i.draft, i.me);
    raise exception 'diag_reader removed a draft';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- An issue made now, with one step: a fact each, and no word of its title but the kind.
do $$
declare n int; f jsonb;
begin
  insert into ops.issues (number, title, state, state_type, created_at, updated_at)
    select coalesce(max(i.number), 0) + 1, 'Research: a secret name', 'Backlog', 'backlog', now(), now() from ops.issues i returning number into n;
  insert into ops.user_issue_steps (issue, at, kind, detail) values ('LAN-' || n, now(), 'handed', '{}');
  f := diag.ops_stage_map();
  assert (select x->>'title' from jsonb_array_elements(f->'issues') x where (x->>'n')::int = n) = 'Research', 'the kind only';
  assert f->'steps'->('LAN-' || n)->0->>'k' = 'handed', 'its step';
  assert f::text not like '%secret name%', 'no title';
end $$;

set local role service_role;
do $$
declare i ids%rowtype;
begin
  select * into i from ids;
  assert public.ops_map_remove(i.draft, i.me) and not public.ops_map_remove(i.draft, i.me), 'removed one time';
  assert public.ops_map_save(i.draft, 'Better', i.v3, i.v2, false, null, '[]', '{"stages": []}', i.me) = 'changed', 'a removed draft takes no version';
end $$;
reset role;

rollback;
