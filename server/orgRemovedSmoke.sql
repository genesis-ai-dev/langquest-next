-- An admin removes an organization and restores it
-- (docs/decisions/2026-12-03-an-admin-removes-an-organization.md, migration
-- 20261203190000): only manage_roles may, my_organizations_v2 says who and
-- whether the caller may restore, remove_organization and restore_organization
-- do it from Switch Organization, and
-- Find your organization leaves it out meanwhile. Repeatable; every write rolls back.
\set ON_ERROR_STOP on
begin;
-- An admin, and a coordinator (no manage_roles).
insert into auth.users (id, email, aud, role, raw_app_meta_data) values
  ('4b000000-0000-0000-0000-00000000000a', 'orm-admin@example.org', 'authenticated', 'authenticated', '{}'),
  ('4b000000-0000-0000-0000-00000000000b', 'orm-coord@example.org', 'authenticated', 'authenticated', '{}');
insert into public.profiles (id, display_name) values ('4b000000-0000-0000-0000-00000000000a', 'Orm Admin');

select set_config('request.jwt.claim.sub','',true);
do $$ declare r record; begin
  for r in select * from public.append_events('[
    {"id":"orm-o1","type":"v1.OrgCreated","orgId":"orm-org","streamId":"_org","actorId":"4b000000-0000-0000-0000-00000000000a","deviceId":"dR","hlc":"000000000000001:000000:dR","payload":{"name":"Demo Org"}},
    {"id":"orm-o2","type":"v1.RoleDefined","orgId":"orm-org","streamId":"_org","actorId":"4b000000-0000-0000-0000-00000000000a","deviceId":"dR","hlc":"000000000000002:000000:dR","payload":{"roleId":"admin","name":"Admin","privileges":["invite_members","manage_roles","manage_structure"]}},
    {"id":"orm-o3","type":"v1.RoleDefined","orgId":"orm-org","streamId":"_org","actorId":"4b000000-0000-0000-0000-00000000000a","deviceId":"dR","hlc":"000000000000003:000000:dR","payload":{"roleId":"coord","name":"Coordinator","privileges":["invite_members","manage_structure"]}},
    {"id":"orm-o4","type":"v1.MemberAdded","orgId":"orm-org","streamId":"_org","actorId":"4b000000-0000-0000-0000-00000000000a","deviceId":"dR","hlc":"000000000000004:000000:dR","payload":{"profileId":"4b000000-0000-0000-0000-00000000000a","roleId":"admin","scope":{"level":"org"}}},
    {"id":"orm-o5","type":"v1.MemberAdded","orgId":"orm-org","streamId":"_org","actorId":"4b000000-0000-0000-0000-00000000000a","deviceId":"dR","hlc":"000000000000005:000000:dR","payload":{"profileId":"4b000000-0000-0000-0000-00000000000b","roleId":"coord","scope":{"level":"org"}}}
  ]'::jsonb, (select min_client_version from public.server_config)) loop
    if not r.accepted then raise exception 'setup event % refused: %', r.id, r.reason; end if;
  end loop;
end $$;
-- Listed on Find your organization, by one listed language.
insert into public.public_languages (org_id, language_id, name, code) values ('orm-org', 'orm-l1', 'Ormish', 'orm')
  on conflict do nothing;
insert into public.language_visibility (org_id, language_id, listed) values ('orm-org', 'orm-l1', true)
  on conflict (org_id, language_id) do update set listed = true;

create function pg_temp.as_caller(p_profile text) returns void language sql as $$
  select set_config('request.jwt.claims', case when p_profile is null then '' else json_build_object('sub', p_profile)::text end, true);
$$;

set local role authenticated;
-- 1. Listed before; a coordinator may not remove it, and may not restore it.
select pg_temp.as_caller('4b000000-0000-0000-0000-00000000000b');
do $$ declare ok boolean; begin
  if not exists (select 1 from public.listed_organizations() where org_id = 'orm-org') then raise exception 'listed before it is removed'; end if;
  select r.accepted into ok from public.append_events('[{"id":"orm-x1","type":"v1.OrgRemoved","orgId":"orm-org","streamId":"_org","actorId":"4b000000-0000-0000-0000-00000000000b","deviceId":"dR","hlc":"000000000000006:000000:dR","payload":{"removed":true}}]'::jsonb,
    (select min_client_version from public.server_config)) r;
  if ok then raise exception 'a coordinator removed the organization'; end if;
  if (select m.may_restore from public.my_organizations_v2() m where m.org_id = 'orm-org') then raise exception 'a coordinator may not restore'; end if;
  begin perform public.restore_organization('orm-org'); raise exception 'a coordinator restored it';
  exception when insufficient_privilege then null; end;
  begin perform public.remove_organization('orm-org'); raise exception 'a coordinator removed it from Switch Organization';
  exception when insufficient_privilege then null; end;
end $$;

-- 2. The admin removes it: who and when, for everyone still in it; Find your organization leaves it out.
select pg_temp.as_caller('4b000000-0000-0000-0000-00000000000a');
do $$ declare ok boolean; v record; ms bigint := (extract(epoch from date_trunc('second', clock_timestamp())) * 1000)::bigint; begin
  select r.accepted into ok from public.append_events(jsonb_build_array(jsonb_build_object('id', 'orm-x2', 'type', 'v1.OrgRemoved', 'orgId', 'orm-org',
    'streamId', '_org', 'actorId', '4b000000-0000-0000-0000-00000000000a', 'deviceId', 'dR', 'hlc', lpad(ms::text, 15, '0') || ':000000:dR',
    'payload', jsonb_build_object('removed', true))), (select min_client_version from public.server_config)) r;
  if not ok then raise exception 'the admin could not remove it'; end if;
  select * into v from public.my_organizations_v2() m where m.org_id = 'orm-org';
  if v.removed_by is distinct from '4b000000-0000-0000-0000-00000000000a' or v.removed_by_name is distinct from 'Orm Admin' then raise exception 'who removed it: %', v; end if;
  if v.removed_at <> to_timestamp(ms / 1000.0) then raise exception 'when, from its clock: %', v.removed_at; end if;
  if not v.may_restore then raise exception 'the admin may restore'; end if;
  if exists (select 1 from public.listed_organizations() where org_id = 'orm-org') then raise exception 'listed while removed'; end if;
  if exists (select 1 from public.listed_organizations_search('Demo Org') where org_id = 'orm-org') then raise exception 'found by search while removed'; end if;
  -- A payload that is not a yes or no is refused.
  select r.accepted into ok from public.append_events('[{"id":"orm-x3","type":"v1.OrgRemoved","orgId":"orm-org","streamId":"_org","actorId":"4b000000-0000-0000-0000-00000000000a","deviceId":"dR","hlc":"000000000000007:000000:dR","payload":{"removed":"yes"}}]'::jsonb,
    (select min_client_version from public.server_config)) r;
  if ok then raise exception 'a removal that is not a boolean'; end if;
end $$;
select pg_temp.as_caller('4b000000-0000-0000-0000-00000000000b');
do $$ begin
  if (select m.removed_by from public.my_organizations_v2() m where m.org_id = 'orm-org') is null then raise exception 'the coordinator sees it removed'; end if;
end $$;

-- 3. The admin restores it from Switch Organization; a second Restore writes nothing.
select pg_temp.as_caller('4b000000-0000-0000-0000-00000000000a');
do $$ declare n int; begin
  perform public.restore_organization('orm-org');
  if (select m.removed_by from public.my_organizations_v2() m where m.org_id = 'orm-org') is not null then raise exception 'still removed after Restore'; end if;
  if not exists (select 1 from public.listed_organizations() where org_id = 'orm-org') then raise exception 'listed again after Restore'; end if;
  select count(*) into n from public.events e where e.org_id = 'orm-org' and e.type = 'v1.OrgRemoved';
  perform public.restore_organization('orm-org');
  if (select count(*) from public.events e where e.org_id = 'orm-org' and e.type = 'v1.OrgRemoved') <> n then raise exception 'a second Restore wrote again'; end if;
end $$;

-- 4. The bin on Switch Organization removes it the same way; a second tap writes nothing.
do $$ declare n int; begin
  perform public.remove_organization('orm-org');
  if (select m.removed_by from public.my_organizations_v2() m where m.org_id = 'orm-org') is distinct from '4b000000-0000-0000-0000-00000000000a' then raise exception 'not removed from Switch Organization'; end if;
  select count(*) into n from public.events e where e.org_id = 'orm-org' and e.type = 'v1.OrgRemoved';
  perform public.remove_organization('orm-org');
  if (select count(*) from public.events e where e.org_id = 'orm-org' and e.type = 'v1.OrgRemoved') <> n then raise exception 'a second removal wrote again'; end if;
end $$;
reset role;
rollback;
