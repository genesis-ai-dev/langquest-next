-- An admin removes a language and restores it
-- (docs/decisions/2026-12-03-an-admin-removes-a-language.md, migration
-- 20261203230000): whoever may add a language (manage_structure at org
-- scope) may remove one, a language-scope role may not; Find your
-- organization and Explore leave it out meanwhile. Repeatable; every write
-- rolls back.
\set ON_ERROR_STOP on
begin;
-- An admin, a coordinator at org scope, and a language lead (manage_structure at the language only).
insert into auth.users (id, email, aud, role, raw_app_meta_data) values
  ('4c000000-0000-0000-0000-00000000000a', 'lrm-admin@example.org', 'authenticated', 'authenticated', '{}'),
  ('4c000000-0000-0000-0000-00000000000b', 'lrm-coord@example.org', 'authenticated', 'authenticated', '{}'),
  ('4c000000-0000-0000-0000-00000000000c', 'lrm-lead@example.org', 'authenticated', 'authenticated', '{}');

select set_config('request.jwt.claim.sub','',true);
do $$ declare r record; begin
  for r in select * from public.append_events('[
    {"id":"lrm-o1","type":"v1.OrgCreated","orgId":"lrm-org","streamId":"_org","actorId":"4c000000-0000-0000-0000-00000000000a","deviceId":"dR","hlc":"000000000000001:000000:dR","payload":{"name":"Lrm Org"}},
    {"id":"lrm-o2","type":"v1.RoleDefined","orgId":"lrm-org","streamId":"_org","actorId":"4c000000-0000-0000-0000-00000000000a","deviceId":"dR","hlc":"000000000000002:000000:dR","payload":{"roleId":"admin","name":"Admin","privileges":["invite_members","manage_roles","manage_structure"]}},
    {"id":"lrm-o3","type":"v1.RoleDefined","orgId":"lrm-org","streamId":"_org","actorId":"4c000000-0000-0000-0000-00000000000a","deviceId":"dR","hlc":"000000000000003:000000:dR","payload":{"roleId":"coord","name":"Coordinator","privileges":["invite_members","manage_structure"]}},
    {"id":"lrm-o4","type":"v1.MemberAdded","orgId":"lrm-org","streamId":"_org","actorId":"4c000000-0000-0000-0000-00000000000a","deviceId":"dR","hlc":"000000000000004:000000:dR","payload":{"profileId":"4c000000-0000-0000-0000-00000000000a","roleId":"admin","scope":{"level":"org"}}},
    {"id":"lrm-o5","type":"v1.MemberAdded","orgId":"lrm-org","streamId":"_org","actorId":"4c000000-0000-0000-0000-00000000000a","deviceId":"dR","hlc":"000000000000005:000000:dR","payload":{"profileId":"4c000000-0000-0000-0000-00000000000b","roleId":"coord","scope":{"level":"org"}}},
    {"id":"lrm-o6","type":"v1.LanguageAdded","orgId":"lrm-org","streamId":"_org","actorId":"4c000000-0000-0000-0000-00000000000a","deviceId":"dR","hlc":"000000000000006:000000:dR","payload":{"languageId":"lrm-l1","name":"Lrmish","code":"lrm","sourceCode":"eng"}},
    {"id":"lrm-o7","type":"v1.MemberAdded","orgId":"lrm-org","streamId":"_org","actorId":"4c000000-0000-0000-0000-00000000000a","deviceId":"dR","hlc":"000000000000007:000000:dR","payload":{"profileId":"4c000000-0000-0000-0000-00000000000c","roleId":"coord","scope":{"level":"language","languageId":"lrm-l1"}}}
  ]'::jsonb, (select min_client_version from public.server_config)) loop
    if not r.accepted then raise exception 'setup event % refused: %', r.id, r.reason; end if;
  end loop;
end $$;
-- Listed on Find your organization and Explore.
insert into public.public_languages (org_id, language_id, name, code) values ('lrm-org', 'lrm-l1', 'Lrmish', 'lrm')
  on conflict do nothing;
insert into public.language_visibility (org_id, language_id, listed) values ('lrm-org', 'lrm-l1', true)
  on conflict (org_id, language_id) do update set listed = true;

create function pg_temp.as_caller(p_profile text) returns void language sql as $$
  select set_config('request.jwt.claims', case when p_profile is null then '' else json_build_object('sub', p_profile)::text end, true);
$$;
create function pg_temp.remove(p_id text, p_actor text, p_ms bigint, p_removed jsonb) returns boolean language sql as $$
  select r.accepted from public.append_events(jsonb_build_array(jsonb_build_object('id', p_id, 'type', 'v1.LanguageRemoved', 'orgId', 'lrm-org',
    'streamId', '_org', 'actorId', p_actor, 'deviceId', 'dR', 'hlc', lpad(p_ms::text, 15, '0') || ':000000:dR',
    'payload', jsonb_build_object('languageId', 'lrm-l1', 'removed', p_removed))), (select min_client_version from public.server_config)) r;
$$;

set local role authenticated;
-- 1. Listed before; the language's own lead may not remove it.
select pg_temp.as_caller('4c000000-0000-0000-0000-00000000000c');
do $$ begin
  if not exists (select 1 from public.listed_organizations() where org_id = 'lrm-org') then raise exception 'listed before it is removed'; end if;
  if not exists (select 1 from public.public_languages where org_id = 'lrm-org' and language_id = 'lrm-l1') then raise exception 'on Explore before it is removed'; end if;
  if pg_temp.remove('lrm-x1', '4c000000-0000-0000-0000-00000000000c', 8, 'true') then raise exception 'a language lead removed the language'; end if;
end $$;

-- 2. The coordinator removes it: Find your organization, its search and Explore leave it out.
select pg_temp.as_caller('4c000000-0000-0000-0000-00000000000b');
do $$ begin
  if not pg_temp.remove('lrm-x2', '4c000000-0000-0000-0000-00000000000b', 9, 'true') then raise exception 'the coordinator could not remove it'; end if;
  if exists (select 1 from public.listed_organizations() where org_id = 'lrm-org') then raise exception 'listed by a removed language'; end if;
  if exists (select 1 from public.listed_organizations_search('Lrmish') where org_id = 'lrm-org') then raise exception 'found by a removed language'; end if;
  if exists (select 1 from public.public_languages where org_id = 'lrm-org' and language_id = 'lrm-l1') then raise exception 'on Explore while removed'; end if;
  -- A removal stamped before it, from a phone that was offline, changes nothing; a payload that is not a yes or no is refused.
  if not pg_temp.remove('lrm-x3', '4c000000-0000-0000-0000-00000000000b', 5, 'false') then raise exception 'an older restore was refused'; end if;
  if exists (select 1 from public.listed_organizations() where org_id = 'lrm-org') then raise exception 'an older restore won'; end if;
  if pg_temp.remove('lrm-x4', '4c000000-0000-0000-0000-00000000000b', 10, '"yes"') then raise exception 'a removal that is not a boolean'; end if;
end $$;

-- 3. The admin restores it: listed again, and its work and stream were never touched.
select pg_temp.as_caller('4c000000-0000-0000-0000-00000000000a');
do $$ begin
  if not pg_temp.remove('lrm-x5', '4c000000-0000-0000-0000-00000000000a', 11, 'false') then raise exception 'the admin could not restore it'; end if;
  if not exists (select 1 from public.listed_organizations() where org_id = 'lrm-org') then raise exception 'not listed after Restore'; end if;
  if not exists (select 1 from public.public_languages where org_id = 'lrm-org' and language_id = 'lrm-l1') then raise exception 'not on Explore after Restore'; end if;
end $$;
reset role;
rollback;
