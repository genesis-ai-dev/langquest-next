-- Exercises the library's server contract (docs/library.md) on a fresh local
-- database, after smoke.sql. Run via `npm run db:test`. Fails loudly on any
-- unexpected result.

\set ON_ERROR_STOP on

-- Session helpers: an event envelope on a rising clock, a push that must be
-- accepted, a document's name, and the hashes the script has seen.
create temp sequence lib_clock start 20001;
create temp table lib_docs (k text primary key, hash text not null, body text not null);

create function pg_temp.ev(p_id text, p_org text, p_actor text, p_type text, p_payload jsonb, p_hlc text default null)
returns jsonb language sql as $$
  select jsonb_build_object('id', p_id, 'orgId', p_org, 'streamId', '_org', 'actorId', p_actor, 'deviceId', 'd-' || p_actor,
    'hlc', coalesce(p_hlc, lpad(nextval('lib_clock')::text, 15, '0') || ':000000:d-' || p_actor), 'type', p_type, 'payload', p_payload);
$$;
create function pg_temp.push(p_events jsonb) returns void language plpgsql as $$
declare r record;
begin
  for r in select * from public.append_events(p_events) loop
    if not r.accepted then raise exception 'event % refused: %', r.id, r.reason; end if;
  end loop;
end $$;
create function pg_temp.push1(p_event jsonb) returns void language sql as $$ select pg_temp.push(jsonb_build_array(p_event)); $$;
create function pg_temp.hash_of(p_body text) returns text language sql as $$ select encode(sha256(convert_to(p_body, 'UTF8')), 'hex'); $$;
create function pg_temp.h(p_k text) returns text language sql as $$ select hash from lib_docs where k = p_k; $$;
create function pg_temp.body(p_k text, p_body text) returns text language sql as $$
  insert into lib_docs (k, hash, body) values (p_k, pg_temp.hash_of(p_body), p_body) returning hash;
$$;
create function pg_temp.put(p_org text, p_k text) returns text language plpgsql as $$
declare v text;
begin
  v := public.library_put_document(p_org, (select body from lib_docs where k = p_k));
  if v <> pg_temp.h(p_k) then raise exception 'put % named it %, expected %', p_k, v, pg_temp.h(p_k); end if;
  return v;
end $$;
create function pg_temp.readable(p_org text, variadic p_keys text[]) returns int language sql as $$
  select count(*)::int from public.library_get_documents(p_org, array(select pg_temp.h(k) from unnest(p_keys) k));
$$;
create function pg_temp.pins(p_org text, p_k text) returns int language sql as $$
  select count(*)::int from public.events e
  where e.org_id = p_org and e.stream_id = '_org' and e.type = 'v1.LibraryPinned' and e.payload->>'docHash' = pg_temp.h(p_k);
$$;

-- 1. Three organizations, each bootstrapped by its creator. libB also has a
--    member who may only look.
do $$
declare
  v_all jsonb := '["manage_structure","invite_members","manage_roles","manage_templates","shape_templates","manage_reference","manage_flows","manage_teams","assign_work","override_checkpoints","translate","fill_reference","send_to_reviewers","review","view_status"]';
  o record;
begin
  for o in select * from (values ('libA', 'alice', 'Alpha Translators'), ('libB', 'bob', 'Beta Mission'), ('libC', 'carol', 'Gamma Team')) t (org, actor, name) loop
    perform set_config('request.jwt.claim.sub', o.actor, false);
    perform pg_temp.push(jsonb_build_array(
      pg_temp.ev(o.org || '-1', o.org, o.actor, 'v1.OrgCreated', jsonb_build_object('name', o.name)),
      pg_temp.ev(o.org || '-2', o.org, o.actor, 'v1.RoleDefined', jsonb_build_object('roleId', 'admin', 'name', 'Admin', 'privileges', v_all)),
      pg_temp.ev(o.org || '-3', o.org, o.actor, 'v1.MemberAdded', jsonb_build_object('profileId', o.actor, 'roleId', 'admin', 'scope', jsonb_build_object('level', 'org')))));
  end loop;
  -- Vic joins libB (by invite in the app; here as the server adds them, decisions.md 75).
  perform set_config('request.jwt.claim.sub', '', false);
  perform pg_temp.push(jsonb_build_array(
    pg_temp.ev('libB-4', 'libB', 'bob', 'v1.RoleDefined', '{"roleId":"viewer","name":"Viewer","privileges":["view_status"]}'),
    pg_temp.ev('libB-5', 'libB', 'bob', 'v1.MemberAdded', '{"profileId":"vic","roleId":"viewer","scope":{"level":"org"}}')));
end $$;

-- The documents: a versification, templates on it, a study guide and a
-- collection of it, and an unshared versification with material on it.
select pg_temp.body('V', '{"code":"eng","format":"versification@1","mappedVerses":{},"maxVerses":{"GEN":[31,25]},"name":"English"}');
select pg_temp.body('V2', '{"code":"org","format":"versification@1","mappedVerses":{},"maxVerses":{"GEN":[31,25]},"name":"Original"}');
select pg_temp.body('T1', format('{"bible":{"books":[{"book":"GEN","name":"Genesis"}],"divide":"chapters","versification":"%s"},"deps":["%s"],"description":"","format":"template@1","levels":[{"name":"Book"},{"name":"Chapter"}],"name":"Genesis","structure":"bible"}', pg_temp.h('V'), pg_temp.h('V')));
select pg_temp.body('T2', replace((select body from lib_docs where k = 'T1'), '"name":"Genesis","structure"', '"name":"Genesis v2","structure"'));
select pg_temp.body('T3', replace((select body from lib_docs where k = 'T1'), '"name":"Genesis","structure"', '"name":"Genesis v3","structure"'));
select pg_temp.body('T4', replace((select body from lib_docs where k = 'T1'), '"name":"Genesis","structure"', '"name":"Genesis v4","structure"'));
select pg_temp.body('TB', replace((select body from lib_docs where k = 'T1'), '"name":"Genesis","structure"', '"name":"Beta Genesis","structure"'));
select pg_temp.body('S', format('{"about":"","deps":["%s"],"format":"study@1","language":"eng","pattern":"FIA","ref":"GEN 1:1-2:3","resources":[],"source":"test","steps":[{"id":"s1","text":"Listen.","title":"Listen"}],"terms":[],"title":"Creation","versification":"%s"}', pg_temp.h('V'), pg_temp.h('V')));
select pg_temp.body('C', format('{"deps":["%s","%s"],"description":"","entries":[{"doc":"%s","ref":"GEN 1:1-2:3","title":"Creation"}],"format":"collection@1","title":"FIA Genesis","versification":"%s"}',
  least(pg_temp.h('S'), pg_temp.h('V')), greatest(pg_temp.h('S'), pg_temp.h('V')), pg_temp.h('S'), pg_temp.h('V')));
select pg_temp.body('M', format('{"deps":["%s"],"format":"material@1","kind":"brief","links":[{"ref":"GEN 1:1"}],"title":"Brief","versification":"%s"}', pg_temp.h('V2'), pg_temp.h('V2')));

-- 2. Putting and getting documents.
select set_config('request.jwt.claim.sub', 'alice', false);
do $$ declare n int; begin
  perform pg_temp.put('libA', 'V');
  perform pg_temp.put('libA', 'V');  -- again: same name, nothing new
  perform pg_temp.put('libA', 'T1');
  if pg_temp.readable('libA', 'V', 'T1') <> 2 then raise exception 'owner should read what it put'; end if;
  select count(*) into n from public.library_documents where hash = pg_temp.h('T1') and format = 'template@1' and deps = array[pg_temp.h('V')];
  if n <> 1 then raise exception 'document row wrong'; end if;

  -- Not JSON, not an object, an unknown format, deps that are not hashes.
  begin perform public.library_put_document('libA', 'not json'); raise exception 'non-JSON accepted';
  exception when sqlstate '22023' then null; end;
  begin perform public.library_put_document('libA', '[1,2]'); raise exception 'array accepted';
  exception when sqlstate '22023' then null; end;
  begin perform public.library_put_document('libA', '{"deps":[],"format":"song@1"}'); raise exception 'unknown format accepted';
  exception when sqlstate '22023' then null; end;
  begin perform public.library_put_document('libA', '{"deps":["abc"],"format":"material@1","kind":"brief","title":"x"}'); raise exception 'bad deps accepted';
  exception when sqlstate '22023' then null; end;
  begin perform public.library_put_document('libA', '{"format":"material@1","kind":"brief","title":"x"}'); raise exception 'missing deps accepted';
  exception when sqlstate '22023' then null; end;
  begin perform public.library_put_document('libA', '{"deps":[],"format":"material@1","body":"' || repeat('a', 4194304) || '"}'); raise exception 'oversize accepted';
  exception when sqlstate '54000' then null; end;
  begin perform public.library_get_documents('libA', array(select md5(g::text) from generate_series(1, 201) g)); raise exception '201 hashes accepted';
  exception when sqlstate '22023' then null; end;
end $$;

-- A dependency the organization cannot read is refused.
select set_config('request.jwt.claim.sub', 'bob', false);
do $$ begin
  begin perform pg_temp.put('libB', 'TB'); raise exception 'unreadable dependency accepted';
  exception when sqlstate '42501' then null; end;
end $$;

-- Non-members and members who manage nothing are refused.
select set_config('request.jwt.claim.sub', 'vic', false);
do $$ begin
  begin perform pg_temp.put('libB', 'V'); raise exception 'viewer put a document';
  exception when sqlstate '42501' then null; end;
end $$;
select set_config('request.jwt.claim.sub', 'mallory', false);
do $$ begin
  begin perform pg_temp.put('libA', 'V'); raise exception 'stranger put a document';
  exception when sqlstate '42501' then null; end;
  begin perform pg_temp.readable('libA', 'V'); raise exception 'stranger read a library';
  exception when sqlstate '42501' then null; end;
  begin perform * from public.library_updates('libA'); raise exception 'stranger read updates';
  exception when sqlstate '42501' then null; end;
  begin perform public.library_adopt('libA', 'libA', 'tpl', pg_temp.h('T1')); raise exception 'stranger adopted';
  exception when sqlstate '42501' then null; end;
end $$;

-- 3. Publishing and sharing. Unshared, nobody else sees it.
select set_config('request.jwt.claim.sub', 'alice', false);
select pg_temp.push(jsonb_build_array(
  pg_temp.ev('a-tpl-1', 'libA', 'alice', 'v1.LibraryItemDefined', '{"itemId":"tpl","kind":"template","name":"Genesis chapters","description":"By chapter."}'),
  pg_temp.ev('a-tpl-2', 'libA', 'alice', 'v1.LibraryVersionPublished', jsonb_build_object('itemId', 'tpl', 'kind', 'template', 'docHash', pg_temp.h('T1'), 'note', 'First.'))));
do $$ declare r record; begin
  select * into r from public.library_items where org_id = 'libA' and item_id = 'tpl';
  if r.kind <> 'template' or r.name <> 'Genesis chapters' or r.shared then raise exception 'item projection wrong: %', r; end if;
  select * into r from public.library_versions where org_id = 'libA' and item_id = 'tpl';
  if r.doc_hash <> pg_temp.h('T1') or r.event_id <> 'a-tpl-2' or r.actor_id <> 'alice' or r.note <> 'First.' then raise exception 'version projection wrong: %', r; end if;
end $$;

-- The fold is order-independent: an older definition arriving late keeps the
-- newer name, and a later copy of the same version keeps the earliest. (As the
-- server: from a person, another kind for an item is refused, 3b.)
select set_config('request.jwt.claim.sub', '', false);
select pg_temp.push(jsonb_build_array(
  pg_temp.ev('a-tpl-0', 'libA', 'alice', 'v1.LibraryItemDefined', '{"itemId":"tpl","kind":"flow","name":"Old name","description":""}', '000000000000001:000000:d-alice'),
  pg_temp.ev('a-tpl-dup', 'libA', 'alice', 'v1.LibraryVersionPublished', jsonb_build_object('itemId', 'tpl', 'kind', 'template', 'docHash', pg_temp.h('T1')))));
do $$ declare r record; begin
  select * into r from public.library_items where org_id = 'libA' and item_id = 'tpl';
  if r.name <> 'Genesis chapters' then raise exception 'late old definition overwrote the name'; end if;
  if r.kind <> 'flow' then raise exception 'kind should be the earliest definition''s'; end if;
  if (select event_id from public.library_versions where org_id = 'libA' and item_id = 'tpl') <> 'a-tpl-2' then raise exception 'version should keep its earliest event'; end if;
end $$;
-- Back to a template (the earliest event decides kind), for what follows.
select pg_temp.push1(pg_temp.ev('a-tpl-00', 'libA', 'alice', 'v1.LibraryItemDefined', '{"itemId":"tpl","kind":"template","name":"Old name","description":""}', '000000000000000:000000:d-alice'));

-- 3b. A helper changes only the kinds of item their role manages: an event
--     that names another kind than the item's is refused, whatever its clock.
select pg_temp.push(jsonb_build_array(
  pg_temp.ev('a-help-1', 'libA', 'alice', 'v1.RoleDefined', '{"roleId":"bibles","name":"Chooses Bibles","privileges":["manage_reference","view_status"]}'),
  pg_temp.ev('a-help-2', 'libA', 'alice', 'v1.MemberAdded', '{"profileId":"hana","roleId":"bibles","scope":{"level":"org"}}'),
  pg_temp.ev('a-help-3', 'libA', 'alice', 'v1.LibraryItemDefined', '{"itemId":"steps","kind":"flow","name":"Elders first","description":""}')));
select set_config('request.jwt.claim.sub', 'hana', false);
do $$
declare v_before jsonb; v_item text; v_kind text; r record; n int := 0;
begin
  select jsonb_agg(to_jsonb(i) order by i.item_id) into v_before from public.library_items i where i.org_id = 'libA';
  foreach v_item in array array['tpl', 'steps'] loop
    for r in select * from public.append_events(jsonb_build_array(
      pg_temp.ev('h-1-' || v_item, 'libA', 'hana', 'v1.LibraryItemDefined', jsonb_build_object('itemId', v_item, 'kind', 'material', 'name', 'Mine', 'description', '')),
      pg_temp.ev('h-2-' || v_item, 'libA', 'hana', 'v1.LibraryItemDefined', jsonb_build_object('itemId', v_item, 'kind', 'material', 'name', 'Mine', 'description', ''), '000000000000000:000000:a'),
      pg_temp.ev('h-3-' || v_item, 'libA', 'hana', 'v1.LibraryVersionPublished', jsonb_build_object('itemId', v_item, 'kind', 'material', 'docHash', pg_temp.h('T2'))),
      pg_temp.ev('h-4-' || v_item, 'libA', 'hana', 'v1.LibrarySharingSet', jsonb_build_object('itemId', v_item, 'kind', 'material', 'shared', true, 'subscribable', true)),
      pg_temp.ev('h-5-' || v_item, 'libA', 'hana', 'v1.LibraryItemArchived', jsonb_build_object('itemId', v_item, 'kind', 'material', 'archived', true)),
      pg_temp.ev('h-6-' || v_item, 'libA', 'hana', 'v1.LibrarySubscribed', jsonb_build_object('itemId', v_item, 'kind', 'material', 'sourceOrgId', 'libB',
        'sourceOrgName', 'Beta Mission', 'sourceItemId', 'x', 'name', 'Mine', 'autoUpdate', true, 'active', true)),
      pg_temp.ev('h-7-' || v_item, 'libA', 'hana', 'v1.LibraryPinned', jsonb_build_object('itemId', v_item, 'kind', 'material', 'docHash', pg_temp.h('T2'))))) loop
      n := n + 1;
      if r.accepted then raise exception 'a helper who chooses Bibles changed the % by calling it a material (%)', v_item, r.id; end if;
      if r.reason not like 'invalid payload: % is a %, not a material' then raise exception 'refused for another reason: %', r.reason; end if;
    end loop;
    -- By its own kind, the role is what refuses.
    v_kind := case v_item when 'tpl' then 'template' else 'flow' end;
    select * into r from public.append_events(jsonb_build_array(
      pg_temp.ev('h-8-' || v_item, 'libA', 'hana', 'v1.LibraryItemArchived', jsonb_build_object('itemId', v_item, 'kind', v_kind, 'archived', true))));
    if r.accepted or r.reason <> 'may not emit v1.LibraryItemArchived' then raise exception 'a helper who chooses Bibles archived a %: %', v_kind, r; end if;
  end loop;
  if n <> 14 then raise exception 'expected 14 answers, got %', n; end if;
  if v_before is distinct from (select jsonb_agg(to_jsonb(i) order by i.item_id) from public.library_items i where i.org_id = 'libA')
     or exists (select 1 from public.library_versions v where v.org_id = 'libA' and v.actor_id = 'hana')
     or exists (select 1 from public.library_subscriptions s where s.org_id = 'libA') then
    raise exception 'a refused library event changed an item';
  end if;
  -- Their own kind is theirs, a new item's second event in the same push too.
  perform pg_temp.push(jsonb_build_array(
    pg_temp.ev('h-own-1', 'libA', 'hana', 'v1.LibraryItemDefined', '{"itemId":"hana-notes","kind":"material","name":"Notes","description":""}'),
    pg_temp.ev('h-own-2', 'libA', 'hana', 'v1.LibraryItemArchived', '{"itemId":"hana-notes","kind":"material","archived":true}')));
end $$;

select set_config('request.jwt.claim.sub', 'bob', false);
do $$ begin
  if exists (select 1 from public.library_shared_items('template', null, 50, 0) s where s.org_id = 'libA') then raise exception 'unshared item listed'; end if;
  if pg_temp.readable('libB', 'T1') <> 0 then raise exception 'unshared version readable'; end if;
  begin perform public.library_adopt('libB', 'libA', 'tpl', pg_temp.h('T1')); raise exception 'adopted an unshared item';
  exception when sqlstate '42501' then null; end;
end $$;

select set_config('request.jwt.claim.sub', 'alice', false);
select pg_temp.push1(pg_temp.ev('a-tpl-3', 'libA', 'alice', 'v1.LibrarySharingSet', '{"itemId":"tpl","kind":"template","shared":true,"subscribable":false}'));

select set_config('request.jwt.claim.sub', 'bob', false);
do $$ declare r record; begin
  select * into r from public.library_shared_items('template', 'genesis', 50, 0) s where s.org_id = 'libA' and s.item_id = 'tpl';
  if not found then raise exception 'shared item not listed'; end if;
  if r.org_name <> 'Alpha Translators' or r.latest_hash <> pg_temp.h('T1') or r.version_count <> 1 or r.subscribable then raise exception 'listing wrong: %', r; end if;
  if exists (select 1 from public.library_shared_items('flow', null, 50, 0) s where s.org_id = 'libA') then raise exception 'kind filter ignored'; end if;
  if exists (select 1 from public.library_shared_items(null, 'no such thing', 50, 0)) then raise exception 'query filter ignored'; end if;
  -- Browsing reads the shared version and what it depends on, without adopting.
  if pg_temp.readable('libB', 'T1', 'V') <> 2 then raise exception 'shared version and its dependency should be readable'; end if;
  if exists (select 1 from public.library_document_access where org_id = 'libB') then raise exception 'browsing granted access'; end if;
end $$;

-- 4. Adopting: checks, then access to the version and its dependencies.
select set_config('request.jwt.claim.sub', 'vic', false);
do $$ begin
  begin perform public.library_adopt('libB', 'libA', 'tpl', pg_temp.h('T1')); raise exception 'viewer adopted';
  exception when sqlstate '42501' then null; end;
end $$;
select set_config('request.jwt.claim.sub', 'bob', false);
do $$ begin
  begin perform public.library_adopt('libB', 'libA', 'tpl', repeat('f', 64)); raise exception 'adopted a hash that is no version';
  exception when sqlstate '22023' then null; end;
  perform public.library_adopt('libB', 'libA', 'tpl', pg_temp.h('T1'));
  if (select count(*) from public.library_document_access where org_id = 'libB' and hash in (pg_temp.h('T1'), pg_temp.h('V'))) <> 2 then
    raise exception 'adopt should give the version and its dependency';
  end if;
  -- Now bob's own documents may depend on the adopted versification.
  perform pg_temp.put('libB', 'TB');
end $$;

-- 5. A shared collection: an organization that adopted nothing reads the
--    collection's guides; it never reads what an unshared item depends on.
select set_config('request.jwt.claim.sub', 'alice', false);
select pg_temp.put('libA', 'S');
select pg_temp.put('libA', 'C');
select pg_temp.put('libA', 'V2');
select pg_temp.put('libA', 'M');
select pg_temp.push(jsonb_build_array(
  pg_temp.ev('a-fia-1', 'libA', 'alice', 'v1.LibraryItemDefined', '{"itemId":"fia","kind":"material","name":"FIA Genesis","description":""}'),
  pg_temp.ev('a-fia-2', 'libA', 'alice', 'v1.LibraryVersionPublished', jsonb_build_object('itemId', 'fia', 'kind', 'material', 'docHash', pg_temp.h('C'))),
  pg_temp.ev('a-fia-3', 'libA', 'alice', 'v1.LibrarySharingSet', '{"itemId":"fia","kind":"material","shared":true,"subscribable":true}'),
  pg_temp.ev('a-brief-1', 'libA', 'alice', 'v1.LibraryItemDefined', '{"itemId":"brief","kind":"material","name":"Brief","description":""}'),
  pg_temp.ev('a-brief-2', 'libA', 'alice', 'v1.LibraryVersionPublished', jsonb_build_object('itemId', 'brief', 'kind', 'material', 'docHash', pg_temp.h('M')))));
select set_config('request.jwt.claim.sub', 'carol', false);
do $$ begin
  if pg_temp.readable('libC', 'C', 'S', 'V') <> 3 then raise exception 'a shared collection''s guides should be readable'; end if;
  if pg_temp.readable('libC', 'M', 'V2') <> 0 then raise exception 'an unshared item or its dependency was readable'; end if;
end $$;

-- 6. Subscribing with automatic updates.
select set_config('request.jwt.claim.sub', 'alice', false);
select pg_temp.push1(pg_temp.ev('a-tpl-4', 'libA', 'alice', 'v1.LibrarySharingSet', '{"itemId":"tpl","kind":"template","shared":true,"subscribable":true}'));
select set_config('request.jwt.claim.sub', 'bob', false);
select pg_temp.push(jsonb_build_array(
  pg_temp.ev('b-sub-1', 'libB', 'bob', 'v1.LibrarySubscribed', '{"itemId":"sub.libA.tpl","kind":"template","sourceOrgId":"libA","sourceOrgName":"Alpha Translators","sourceItemId":"tpl","name":"Genesis chapters","autoUpdate":true,"active":true}'),
  pg_temp.ev('b-sub-2', 'libB', 'bob', 'v1.LibraryPinned', jsonb_build_object('itemId', 'sub.libA.tpl', 'kind', 'template', 'docHash', pg_temp.h('T1')))));
do $$ declare r record; begin
  select * into r from public.library_updates('libB');
  if r.item_id <> 'sub.libA.tpl' or r.source_org_id <> 'libA' or r.pinned_hash <> pg_temp.h('T1') or r.latest_hash <> pg_temp.h('T1') then
    raise exception 'updates wrong: %', r;
  end if;
end $$;

-- The owner publishes a new version (document first): the subscriber is pinned to it.
select set_config('request.jwt.claim.sub', 'alice', false);
select pg_temp.put('libA', 'T2');
select pg_temp.push1(pg_temp.ev('a-tpl-5', 'libA', 'alice', 'v1.LibraryVersionPublished', jsonb_build_object('itemId', 'tpl', 'kind', 'template', 'docHash', pg_temp.h('T2'))));
do $$ declare r record; begin
  select * into r from public.events where id = 'pin:libB:sub.libA.tpl:' || pg_temp.h('T2');
  if not found or r.org_id <> 'libB' or r.stream_id <> '_org' or r.actor_id <> 'server' or r.device_id <> 'server'
     or r.payload <> jsonb_build_object('itemId', 'sub.libA.tpl', 'kind', 'template', 'docHash', pg_temp.h('T2')) then
    raise exception 'automatic pin wrong: %', r;
  end if;
  if public.validate_payload(r.type, r.payload) is not null then raise exception 'automatic pin is not a valid event'; end if;
  if (select pinned from public.library_subscriptions where org_id = 'libB' and item_id = 'sub.libA.tpl') <> pg_temp.h('T2') then
    raise exception 'automatic pin not folded';
  end if;
  if not exists (select 1 from public.library_document_access where org_id = 'libB' and hash = pg_temp.h('T2')) then raise exception 'subscriber not given the new version'; end if;
end $$;

-- Event first, document second (an offline publish): nothing until the document arrives.
select pg_temp.push1(pg_temp.ev('a-tpl-6', 'libA', 'alice', 'v1.LibraryVersionPublished', jsonb_build_object('itemId', 'tpl', 'kind', 'template', 'docHash', pg_temp.h('T3'))));
do $$ begin
  if pg_temp.pins('libB', 'T3') <> 0 then raise exception 'pinned a version whose document is missing'; end if;
  perform set_config('request.jwt.claim.sub', 'bob', false);
  if (select latest_hash from public.library_updates('libB')) <> pg_temp.h('T2') then raise exception 'offered a version whose document is missing'; end if;
  perform set_config('request.jwt.claim.sub', 'alice', false);
  perform pg_temp.put('libA', 'T3');
  if pg_temp.pins('libB', 'T3') <> 1 then raise exception 'putting the document should hand the version on'; end if;
  if not exists (select 1 from public.library_document_access where org_id = 'libB' and hash = pg_temp.h('T3')) then raise exception 'subscriber not given the late document'; end if;
  perform pg_temp.put('libA', 'T3');  -- again: still one pin
  if pg_temp.pins('libB', 'T3') <> 1 then raise exception 'handing on twice appended twice'; end if;
end $$;

-- No longer subscribable: nothing is handed on and no update is offered,
-- but what the subscriber already has stays.
select pg_temp.push1(pg_temp.ev('a-tpl-7', 'libA', 'alice', 'v1.LibrarySharingSet', '{"itemId":"tpl","kind":"template","shared":false,"subscribable":false}'));
select pg_temp.put('libA', 'T4');
select pg_temp.push1(pg_temp.ev('a-tpl-8', 'libA', 'alice', 'v1.LibraryVersionPublished', jsonb_build_object('itemId', 'tpl', 'kind', 'template', 'docHash', pg_temp.h('T4'))));
select set_config('request.jwt.claim.sub', 'bob', false);
do $$ declare r record; begin
  if pg_temp.pins('libB', 'T4') <> 0 then raise exception 'unsubscribable item handed on'; end if;
  select * into r from public.library_updates('libB');
  if r.latest_hash is not null or r.pinned_hash <> pg_temp.h('T3') then raise exception 'updates after unsharing wrong: %', r; end if;
  if pg_temp.readable('libB', 'T1', 'T3', 'V') <> 3 then raise exception 'unsharing took away adopted versions'; end if;
end $$;
select set_config('request.jwt.claim.sub', 'carol', false);
do $$ begin
  if pg_temp.readable('libC', 'T4', 'T1') <> 0 then raise exception 'unshared item still browsable'; end if;
end $$;

-- 7. Seeding (service role; no signed-in caller): documents and events,
--    idempotent by event id.
select set_config('request.jwt.claim.sub', '', false);
do $$ declare n int; v text; begin
  v := public.library_seed_document('lqseed', (select body from lib_docs where k = 'V'));
  if v <> pg_temp.h('V') then raise exception 'seeded document named %', v; end if;
  for n in 1..2 loop
    if public.library_seed_events('lqseed', jsonb_build_array(
         jsonb_build_object('id', 'seed-1', 'type', 'v1.OrgCreated', 'payload', '{"name":"LangQuest"}'::jsonb),
         jsonb_build_object('id', 'seed-2', 'type', 'v1.LibraryItemDefined', 'payload', '{"itemId":"langquest.eng","kind":"versification","name":"English","description":""}'::jsonb),
         jsonb_build_object('id', 'seed-3', 'type', 'v1.LibraryVersionPublished', 'actorId', 'seeder',
           'payload', jsonb_build_object('itemId', 'langquest.eng', 'kind', 'versification', 'docHash', v)),
         jsonb_build_object('id', 'seed-4', 'type', 'v1.LibrarySharingSet', 'payload', '{"itemId":"langquest.eng","kind":"versification","shared":true,"subscribable":true}'::jsonb)))
       <> 4 * (2 - n) then
      raise exception 'seed run % appended the wrong number of events', n;
    end if;
  end loop;
  if (select actor_id from public.library_versions where org_id = 'lqseed' and item_id = 'langquest.eng') <> 'seeder' then raise exception 'seeded version not folded'; end if;
  if not (select shared from public.library_items where org_id = 'lqseed' and item_id = 'langquest.eng') then raise exception 'seeded sharing not folded'; end if;
  begin
    perform public.library_seed_events('lqseed', '[{"id":"seed-bad","type":"v1.LibraryPinned","payload":{"itemId":"x","kind":"template","docHash":"nope"}}]');
    raise exception 'invalid seed event accepted';
  exception when sqlstate '22023' then null; end;
end $$;

-- 7b. template@2 (decisions.md 74), and which template each language uses.
select set_config('request.jwt.claim.sub', 'alice', false);
select pg_temp.body('T2V', format('{"bible":{"books":[{"book":"GEN","divide":"chapters","name":"Genesis","part":"Chapter"},{"book":"EXO","name":"Exodus"}],"versification":"%s"},"deps":["%s"],"description":"","format":"template@2","goesWith":{"pattern":"FIA"},"levels":[{"name":"Book"},{"name":"Chapter"}],"name":"Book by book","structure":"bible"}', pg_temp.h('V'), pg_temp.h('V')));
do $$ declare n int; r record; begin
  perform pg_temp.put('libA', 'T2V');
  select count(*) into n from public.library_documents where hash = pg_temp.h('T2V') and format = 'template@2';
  if n <> 1 then raise exception 'template@2 not stored'; end if;
  perform pg_temp.push(jsonb_build_array(
    pg_temp.ev('a-lang-1', 'libA', 'alice', 'v1.LanguageAdded', '{"languageId":"tu-one","name":"One","code":"one","sourceCode":"eng"}'),
    pg_temp.ev('a-lang-2', 'libA', 'alice', 'v1.LanguageAdded', '{"languageId":"tu-two","name":"Two","code":"two","sourceCode":"eng"}')));
  perform pg_temp.push(jsonb_build_array(
    jsonb_set(pg_temp.ev('tu-1', 'libA', 'alice', 'v1.TemplateSelected', jsonb_build_object('itemId', 'tpl', 'docHash', pg_temp.h('T1'), 'unitPrefix', 'tpl')), '{streamId}', '"tu-one"'),
    jsonb_set(pg_temp.ev('tu-2', 'libA', 'alice', 'v1.TemplateSelected', jsonb_build_object('itemId', 'tpl-two', 'docHash', pg_temp.h('T2V'), 'unitPrefix', 'tpl')), '{streamId}', '"tu-one"'),
    jsonb_set(pg_temp.ev('tu-3', 'libA', 'alice', 'v1.TemplateSelected', jsonb_build_object('itemId', 'tpl', 'docHash', pg_temp.h('T1'), 'unitPrefix', 'tpl')), '{streamId}', '"tu-two"'),
    jsonb_set(pg_temp.ev('tu-4', 'libA', 'alice', 'v1.BookNameSet', '{"book":"GEN","name":"1 Mose"}'), '{streamId}', '"tu-two"')));
  select count(*) into n from public.library_template_users('libA');
  if n <> 2 then raise exception 'expected two languages with a template, got %', n; end if;
  select * into r from public.library_template_users('libA') where language_id = 'tu-one';
  if r.item_id <> 'tpl-two' or r.unit_prefix <> 'tpl' then raise exception 'latest selection not returned: %', r.item_id; end if;
  begin
    perform pg_temp.push1(jsonb_set(pg_temp.ev('tu-5', 'libA', 'alice', 'v1.BookNameSet', '{"book":"gen","name":"x"}'), '{streamId}', '"tu-two"'));
    raise exception 'a lower-case book was accepted';
  exception when others then if sqlerrm not like '%refused%' then raise; end if; end;
  -- What each language calls a book: its latest name, one row a language (demo ADR-042).
  perform pg_temp.push(jsonb_build_array(
    jsonb_set(pg_temp.ev('tu-6', 'libA', 'alice', 'v1.BookNameSet', '{"book":"GEN","name":"Mwanzo"}'), '{streamId}', '"tu-one"'),
    jsonb_set(pg_temp.ev('tu-7', 'libA', 'alice', 'v1.BookNameSet', '{"book":"GEN","name":"1. Mose"}'), '{streamId}', '"tu-two"')));
  select count(*) into n from public.language_book_names('libA', 'GEN');
  if n <> 2 then raise exception 'expected two languages naming Genesis, got %', n; end if;
  select * into r from public.language_book_names('libA', 'GEN') where language_id = 'tu-two';
  if r.name <> '1. Mose' then raise exception 'latest book name not returned: %', r.name; end if;
  if exists (select 1 from public.language_book_names('libA', 'EXO')) then raise exception 'a book nobody named was returned'; end if;
end $$;
-- A member of one language sees that language's template, not the others' (decisions.md 169).
select set_config('request.jwt.claim.sub', '', false);
select pg_temp.push(jsonb_build_array(
  pg_temp.ev('libA-tu-r', 'libA', 'alice', 'v1.RoleDefined', '{"roleId":"viewer","name":"Viewer","privileges":["view_status"]}'),
  pg_temp.ev('libA-tu-m', 'libA', 'alice', 'v1.MemberAdded', '{"profileId":"lena","roleId":"viewer","scope":{"level":"language","languageId":"tu-one"}}')));
select set_config('request.jwt.claim.sub', 'lena', false);
do $$ begin
  if (select array_agg(language_id) from public.library_template_users('libA')) is distinct from array['tu-one'] then
    raise exception 'a language member read another language''s template: %', (select array_agg(language_id) from public.library_template_users('libA'));
  end if;
end $$;
select set_config('request.jwt.claim.sub', 'mallory', false);
do $$ begin
  begin perform * from public.library_template_users('libA'); raise exception 'stranger read template users';
  exception when sqlstate '42501' then null; end;
  begin perform * from public.language_book_names('libA', 'GEN'); raise exception 'stranger read book names';
  exception when sqlstate '42501' then null; end;
end $$;

-- 8. Clients cannot reach the tables or the service functions.
do $$ begin
  if has_table_privilege('authenticated', 'public.library_documents', 'select')
     or has_table_privilege('anon', 'public.library_document_access', 'select')
     or has_table_privilege('authenticated', 'public.library_items', 'insert') then
    raise exception 'library tables reachable by a client';
  end if;
  if has_function_privilege('authenticated', 'public.library_seed_events(text, jsonb)', 'execute')
     or has_function_privilege('authenticated', 'public.library_seed_document(text, text)', 'execute')
     or has_function_privilege('anon', 'public.library_get_documents(text, text[])', 'execute')
     or has_function_privilege('authenticated', 'public._library_store(text, text)', 'execute')
     or has_function_privilege('authenticated', 'public._apply_org_event(text, text, text, jsonb, text, text)', 'execute') then
    raise exception 'a service function is callable by a client';
  end if;
  if not has_function_privilege('authenticated', 'public.library_put_document(text, text)', 'execute')
     or not has_function_privilege('authenticated', 'public.library_template_users(text)', 'execute')
     or not has_function_privilege('authenticated', 'public.language_book_names(text, text)', 'execute')
     or not has_function_privilege('service_role', 'public.library_seed_events(text, jsonb)', 'execute') then
    raise exception 'library RPCs not granted';
  end if;
end $$;

-- 9. Guide files. A member reads a file under any organization's guide files
--    (`<org>/_org/<hash>.<ext>`) when a guide or key-word list one of their
--    organizations may read names its hash in a MediaRef; a document's own
--    hash in another's body is not a file (library_document_files,
--    docs/decisions/2026-12-02-langquest-keeps-the-files-its-fia-guides-name.md).
select pg_temp.body('G', format('{"about":"","deps":["%s"],"format":"study@2","language":"eng","pattern":"FIA","ref":"GEN 1:1-5","resources":[{"kind":"media","media":[{"caption":"","file":{"hash":"%s","lowHash":"%s"},"id":"m1","kind":"map","title":"Map"}],"ref":"m1","title":"Map"}],"source":"test","steps":[{"audio":{"hash":"%s","url":"https://example.org/s1.mp3"},"id":"s1","text":"Listen.","title":"Listen"}],"terms":[],"title":"Files","versification":"%s"}',
  pg_temp.h('V'), repeat('1', 64), repeat('2', 64), repeat('3', 64), pg_temp.h('V')));
select pg_temp.body('K', format('{"deps":[],"format":"material@1","kind":"key_terms","terms":[{"audio":{"hash":"%s"},"gloss":"g","id":"t1","term":"word"}],"title":"Key words"}', repeat('4', 64)));
select set_config('request.jwt.claim.sub', 'alice', false);
select pg_temp.put('libA', 'G');
select pg_temp.put('libA', 'K');
select pg_temp.body('verse-media', format('{"book":"RUT","deps":[],"format":"helpBook@1","rows":[{"id":"barley","picture":"https://example.org/barley.webp","pictureFile":{"format":"webp","hash":"%s"},"ref":"2:17","text":"Barley"},{"audio":{"bytes":100,"format":"m4a","hash":"%s","seconds":5},"id":"discussion","ref":"2:1-23","text":"Discussion"}]}',
  repeat('6', 64), repeat('7', 64)));
select pg_temp.put('libA', 'verse-media');
select set_config('request.jwt.claim.sub', '', false);
do $$ declare f text := 'libA/_org/'; begin
  if public._library_media_readable(f || repeat('6', 64) || '.webp', 'carol') then raise exception 'a picture before adoption'; end if;
  perform public._library_grant('libC', pg_temp.h('verse-media'));
  if not public._library_media_readable(f || repeat('6', 64) || '.webp', 'carol')
     or not public._library_media_readable(f || repeat('7', 64) || '.m4a', 'carol')
     or public._library_media_readable(f || repeat('7', 64) || '.m4a', 'bob')
     or has_function_privilege('authenticated', 'public._help_files_named(text)', 'execute')
     then raise exception 'only a reader of the book gets its files'; end if;
  if public._library_media_readable(f || repeat('3', 64) || '.mp3', 'carol') then raise exception 'a guide file before the guide was given'; end if;
  perform public._library_grant('libC', pg_temp.h('G'));
  perform public._library_grant('libC', pg_temp.h('K'));
  if not public._library_media_readable(f || repeat('3', 64) || '.mp3', 'carol') then raise exception 'a given guide''s step audio'; end if;
  if not public._library_media_readable(f || repeat('1', 64) || '.jpg', 'carol')
     or not public._library_media_readable(f || repeat('2', 64) || '.jpg', 'carol') then raise exception 'a picture and its phone copy'; end if;
  if not public._library_media_readable('langquest/_org/' || repeat('4', 64) || '.mp3', 'carol') then raise exception 'a key word''s recording'; end if;
  if public._library_media_readable(f || repeat('5', 64) || '.mp3', 'carol') then raise exception 'a file no document names'; end if;
  -- Who stored it (library_file_home): carol's organization follows, and asks under its own name.
  if public.library_file_home('libC/_org/' || repeat('3', 64) || '.mp3', 'carol') is not null then raise exception 'a home for a file nobody stored'; end if;
  perform public.record_blob('libA', '_org', repeat('3', 64), 10);
  perform public.record_blob('libA', '_org', repeat('5', 64), 10);
  perform public.record_blob('libA', 'L1', repeat('1', 64), 10);
  if public.library_file_home('libC/_org/' || repeat('3', 64) || '.mp3', 'carol') is distinct from 'libA' then raise exception 'the publisher''s copy was not found'; end if;
  if public.library_file_home('libA/_org/' || repeat('3', 64) || '.mp3', 'carol') is not null then raise exception 'the organization asked under is not another home'; end if;
  if public.library_file_home('libC/_org/' || repeat('5', 64) || '.mp3', 'carol') is not null then raise exception 'a stored file no document names was given away'; end if;
  if public.library_file_home('libB/_org/' || repeat('3', 64) || '.mp3', 'bob') is not null then raise exception 'a file of a guide bob may not read'; end if;
  if public.library_file_home('libC/_org/' || repeat('1', 64) || '.jpg', 'carol') is not null then raise exception 'a language''s file is no guide file'; end if;
  if public._library_media_readable(f || pg_temp.h('V') || '.mp3', 'carol') then raise exception 'a dependency read as a file'; end if;
  if public._library_media_readable('libA/L1/' || repeat('3', 64) || '.mp3', 'carol') then raise exception 'a file outside guide files'; end if;
  if public._library_media_readable(f || repeat('3', 64) || '.mp3', 'bob') then raise exception 'an organization the guide was not given to'; end if;
  if not public._library_media_readable(f || repeat('5', 64) || '.mp3', 'alice') then raise exception 'a member reads their own guide files'; end if;
  if has_table_privilege('authenticated', 'public.library_document_files', 'select')
     or has_function_privilege('authenticated', 'public._library_document_files_put()', 'execute') then
    raise exception 'the file index is reachable by a client';
  end if;
end $$;

-- 10. Sizes (docs/offline-content-plan.md section 5). The pass takes documents
--     with no size, keeps what it worked out, and is not offered them again
--     until core's version moves on; a member reads the sizes of documents
--     their organization may read, and nobody reaches the table itself.
select set_config('request.jwt.claim.sub', '', false);
do $$ declare n int; v_orgs text[]; begin
  select u.orgs into v_orgs from public.library_documents_unsized(1, 500, 2000000000) u where u.hash = pg_temp.h('G');
  if v_orgs is null or v_orgs[1] <> 'libA' or not ('libC' = any (v_orgs)) then raise exception 'the pass is told who reads a document, its publisher first: %', v_orgs; end if;
  if (select count(*) from public.library_documents_unsized(1, 500, 1)) <> 1 then raise exception 'a batch over its bytes still brings its first document'; end if;
  n := public.library_document_sizes_put(jsonb_build_array(
    jsonb_build_object('hash', pg_temp.h('G'), 'v', 2, 'sizes', '{"v":2,"type":"guides","text":10,"files":[]}'::jsonb),
    jsonb_build_object('hash', repeat('9', 64), 'v', 2, 'sizes', '{"v":2}'::jsonb),
    jsonb_build_object('hash', pg_temp.h('K'), 'v', 2, 'sizes', 'null'::jsonb)));
  if n <> 1 then raise exception 'put keeps only a size of a document there is: %', n; end if;
  perform public.library_document_sizes_put(jsonb_build_array(jsonb_build_object('hash', pg_temp.h('G'), 'v', 1, 'sizes', '{"v":1}'::jsonb)));
  if (select s.v from public.library_document_sizes s where s.doc_hash = pg_temp.h('G')) <> 2 then raise exception 'an older version put over a newer one'; end if;
  if exists (select 1 from public.library_documents_unsized(2, 500, 2000000000) u where u.hash = pg_temp.h('G')) then raise exception 'a sized document offered again'; end if;
  if not exists (select 1 from public.library_documents_unsized(3, 500, 2000000000) u where u.hash = pg_temp.h('G')) then raise exception 'a newer version does not take it again'; end if;
  if not exists (select 1 from public.library_documents_unsized(2, 500, 2000000000) u where u.hash = pg_temp.h('K')) then raise exception 'a document with no size is not offered'; end if;
  -- The count of what is left is the documents the pass is offered, and grows by the sized one when core's version moves on.
  if public.library_documents_unsized_count(2) <> (select count(*) from public.library_documents_unsized(2, 500, 2000000000)) then
    raise exception 'documents left counted wrong: % of %', public.library_documents_unsized_count(2), (select count(*) from public.library_documents_unsized(2, 500, 2000000000));
  end if;
  if public.library_documents_unsized_count(3) <> public.library_documents_unsized_count(2) + 1 then raise exception 'a newer version does not count the sized document again'; end if;
end $$;
select set_config('request.jwt.claim.sub', 'carol', false);
do $$ declare r record; n int := 0; begin
  for r in select * from public.library_sizes('libC', array[pg_temp.h('G'), pg_temp.h('K')]) loop
    n := n + 1;
    if r.hash <> pg_temp.h('G') or r.v <> 2 or r.sizes->>'type' <> 'guides' then raise exception 'sizes read wrong: %', r; end if;
  end loop;
  if n <> 1 then raise exception 'a member reads the sizes there are, and no row for the rest: %', n; end if;
end $$;
select set_config('request.jwt.claim.sub', 'bob', false);
do $$ begin
  if (select count(*) from public.library_sizes('libB', array[pg_temp.h('G')])) <> 0 then raise exception 'sizes of a document the organization may not read'; end if;
  begin
    perform public.library_sizes('libC', array[pg_temp.h('G')]);
    raise exception 'sizes read by someone outside the organization';
  exception when insufficient_privilege then null;
  end;
end $$;
select set_config('request.jwt.claim.sub', '', false);
do $$ begin
  if has_table_privilege('authenticated', 'public.library_document_sizes', 'select')
     or has_function_privilege('authenticated', 'public.library_documents_unsized(int, int, int)', 'execute')
     or has_function_privilege('authenticated', 'public.library_documents_unsized_count(int)', 'execute')
     or has_function_privilege('authenticated', 'public.library_document_sizes_put(jsonb)', 'execute')
     or not has_function_privilege('authenticated', 'public.library_sizes(text, text[])', 'execute') then
    raise exception 'the sizes are not granted as they should be';
  end if;
end $$;

-- A reader without admin rights gets only official, public editions.
-- Neither the team's recommendations nor its subscriptions change.
begin;
do $$ declare h text; n int; r record; begin
  h := public.library_seed_document('langquest',
    '{"format":"material@1","kind":"key_terms","title":"Words","language":"eng","deps":[]}');
  perform public.library_seed_events('langquest', jsonb_build_array(
    pg_temp.ev('obm-def', 'langquest', 'server', 'v1.LibraryItemDefined',
      '{"itemId":"open-media.words.eng","kind":"material","name":"Words","description":""}'),
    pg_temp.ev('obm-pub', 'langquest', 'server', 'v1.LibraryVersionPublished',
      jsonb_build_object('itemId','open-media.words.eng','kind','material','docHash',h))));
  perform set_config('request.jwt.claim.sub', 'vic', true);
  if exists (select from public.library_open_media('libB', array['eng'])) then
    raise exception 'private material returned';
  end if;
  perform public.library_seed_events('langquest', jsonb_build_array(
    pg_temp.ev('obm-shared', 'langquest', 'server', 'v1.LibrarySharingSet',
      '{"itemId":"open-media.words.eng","kind":"material","shared":true,"subscribable":true}')));
  begin
    perform public.library_open_media('libC', array['eng']);
    raise exception 'reader outside the organization';
  exception when insufficient_privilege then null; end;
  if exists (select from public.library_open_media('libB', array['fra'])) then
    raise exception 'another edition returned';
  end if;
  select count(*) into n from public.events where org_id = 'libB';
  for i in 1..2 loop
    select * into strict r from public.library_open_media('libB', array['eng']);
    if r.item_id <> 'open-media.words.eng' or r.doc_hash <> h
      or not exists (select from public.library_document_access where org_id = 'libB' and hash = h)
      or n <> (select count(*) from public.events where org_id = 'libB')
    then raise exception 'default access wrong'; end if;
  end loop;
  perform set_config('request.jwt.claim.sub', 'bob', true);
  perform pg_temp.push1(pg_temp.ev('obm-off', 'libB', 'bob', 'v1.OrgContentTypeOffered',
    '{"type":"open-bible-media","offered":false}'));
  if exists (select from public.library_open_media('libB', array['eng'])) then
    raise exception 'admin disabled defaults';
  end if;
end $$;
rollback;

select 'library smoke ok' as result;
