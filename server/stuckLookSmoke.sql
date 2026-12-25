-- Claude's look for stuck work (migration *_stuck_looks.sql, docs/stage-map.md "Claude's warnings"): the last look
-- shows, a warning about a closed issue does not, and the last 60 stay. Rolled back.
begin;
create temp table made (n int);
grant all on made to service_role;
insert into made select coalesce(max(i.number), 0) + 1 from ops.issues i;
insert into ops.issues (number, title, state, state_type, created_at, updated_at) select n, 'Stuck', 'Todo', 'unstarted', now(), now() from made;

set local role service_role;
do $$
declare n int;
begin
  select m.n into n from made m;
  assert public.ops_stuck_look_put(jsonb_build_object('runUrl', 'https://github.com/x', 'warnings', jsonb_build_array(
    jsonb_build_object('on', 'stage:yes', 'see', 'a', 'do', 'b', 'now', true), jsonb_build_object('on', 'issue:LAN-' || n, 'see', 'c', 'do', 'd', 'now', false)))) = 2, 'both kept';
end $$;
reset role;

do $$
declare n int; v jsonb;
begin
  select m.n into n from made m;
  v := diag.ops_stuck_look();
  assert jsonb_array_length(v->'warnings') = 2 and v->'warnings'->0->>'on' = 'stage:yes' and (v->>'at')::bigint > 0, 'the last look, in its order';
  update ops.issues i set state = 'Live', state_type = 'completed' where i.number = n;
  assert jsonb_array_length(diag.ops_stuck_look()->'warnings') = 1, 'not the issue that is closed since';
  for k in 1..70 loop perform public.ops_stuck_look_put('{"runUrl": "https://github.com/x", "warnings": []}'); end loop;
  assert (select count(*) from ops.stuck_looks) = 60, 'the last 60';
  assert diag.ops_stuck_look()->'warnings' = '[]'::jsonb, 'a look with nothing to say';
  begin
    set local role authenticated;
    perform public.ops_stuck_look_put('{"runUrl": "x", "warnings": []}');
    assert false, 'a signed-in person cannot write one';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;
