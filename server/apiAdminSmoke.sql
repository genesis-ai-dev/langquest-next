-- Admin controls in the access-token API
-- (docs/decisions/2026-12-01-a-token-can-do-an-admins-work.md). The database
-- decides: a token that holds a manage: scope has an end date, changes only
-- what its scopes name, only in the languages it reaches, never more than
-- its person may do, and a change is written whole or not at all.
-- Repeatable; every write rolls back.
\set ON_ERROR_STOP on
begin;
update public.server_config set min_client_version = 0;

-- An admin and a translator with accounts (tokens belong to accounts).
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000b1', 'aa-admin@example.test'),
  ('00000000-0000-4000-8000-0000000000b2', 'aa-translator@example.test');

-- An organization with two languages, set up as the server would (an import).
select set_config('request.jwt.claim.sub', '', true);
do $$ declare r record; begin
  for r in select * from public.append_events('[
    {"id":"aa-1","type":"v1.OrgCreated","orgId":"aa-org","streamId":"_org","actorId":"aa-owner","deviceId":"dA","hlc":"000000000000001:000000:dA","payload":{"name":"Admins"}},
    {"id":"aa-2","type":"v1.RoleDefined","orgId":"aa-org","streamId":"_org","actorId":"aa-owner","deviceId":"dA","hlc":"000000000000002:000000:dA","payload":{"roleId":"org_admin","name":"Organization Admin","privileges":["manage_structure","invite_members","manage_roles","manage_templates","shape_templates","manage_reference","manage_flows","manage_teams","assign_work","override_checkpoints","translate","fill_reference","send_to_reviewers","review","view_status"]}},
    {"id":"aa-3","type":"v1.RoleDefined","orgId":"aa-org","streamId":"_org","actorId":"aa-owner","deviceId":"dA","hlc":"000000000000003:000000:dA","payload":{"roleId":"translator","name":"Translator","privileges":["translate","fill_reference","send_to_reviewers","view_status"]}},
    {"id":"aa-4","type":"v1.MemberAdded","orgId":"aa-org","streamId":"_org","actorId":"aa-owner","deviceId":"dA","hlc":"000000000000004:000000:dA","payload":{"profileId":"aa-owner","roleId":"org_admin","scope":{"level":"org"}}},
    {"id":"aa-5","type":"v1.LanguageAdded","orgId":"aa-org","streamId":"_org","actorId":"aa-owner","deviceId":"dA","hlc":"000000000000005:000000:dA","payload":{"languageId":"aa-L","name":"Adminish","code":"adm","sourceCode":"eng"}},
    {"id":"aa-6","type":"v1.LanguageAdded","orgId":"aa-org","streamId":"_org","actorId":"aa-owner","deviceId":"dA","hlc":"000000000000006:000000:dA","payload":{"languageId":"aa-M","name":"Otherish","code":"oth","sourceCode":"eng"}},
    {"id":"aa-7","type":"v1.MemberAdded","orgId":"aa-org","streamId":"_org","actorId":"aa-owner","deviceId":"dA","hlc":"000000000000007:000000:dA","payload":{"profileId":"00000000-0000-4000-8000-0000000000b1","roleId":"org_admin","scope":{"level":"org"}}},
    {"id":"aa-8","type":"v1.MemberAdded","orgId":"aa-org","streamId":"_org","actorId":"aa-owner","deviceId":"dA","hlc":"000000000000008:000000:dA","payload":{"profileId":"00000000-0000-4000-8000-0000000000b2","roleId":"translator","scope":{"level":"org"}}}
  ]'::jsonb) loop
    if not r.accepted then raise exception 'setup event % refused: %', r.id, r.reason; end if;
  end loop;
end $$;

-- ---- 1. a token that manages has an end date, at most a year away -------------------------

do $$ begin
  begin
    insert into public.api_tokens (org_id, profile_id, name, token_hash, scopes, created_via)
    values ('aa-org', '00000000-0000-4000-8000-0000000000b1', 'no end', repeat('a', 64), array['read', 'manage:languages'], 'page');
    raise exception 'a managing token with no end date was stored';
  exception when check_violation then null; end;
  begin
    insert into public.api_tokens (org_id, profile_id, name, token_hash, scopes, created_via, expires_at)
    values ('aa-org', '00000000-0000-4000-8000-0000000000b1', 'two years', repeat('b', 64), array['manage:key_words'], 'page', now() + interval '2 years');
    raise exception 'a managing token that lasts two years was stored';
  exception when check_violation then null; end;
  begin
    insert into public.api_tokens (org_id, profile_id, name, token_hash, scopes, created_via, expires_at)
    values ('aa-org', '00000000-0000-4000-8000-0000000000b1', 'made up', repeat('c', 64), array['manage:people'], 'page', now() + interval '1 day');
    raise exception 'a scope that does not exist was stored';
  exception when check_violation then null; end;
  -- A request from another app (the device flow) may ask for the same scopes.
  if not exists (select 1 from pg_constraint where conname = 'api_device_grants_requested_scopes_check' and pg_get_constraintdef(oid) like '%manage:key_words%') then
    raise exception 'a device request cannot ask for a manage: scope';
  end if;
end $$;

-- The admin's tokens: everything, read only, revoked, the other language only, flows only, expired; and the
-- translator's, with scopes the Worker would not have given them.
insert into public.api_tokens (id, org_id, profile_id, name, token_hash, scopes, language_ids, created_via, created_at, expires_at, revoked_at) values
  ('00000000-0000-4000-8000-00000000b001', 'aa-org', '00000000-0000-4000-8000-0000000000b1', 'everything', repeat('1', 64),
   array['read', 'manage:languages', 'manage:templates', 'manage:flows', 'manage:reference', 'manage:key_words'], null, 'page', now(), now() + interval '90 days', null),
  ('00000000-0000-4000-8000-00000000b002', 'aa-org', '00000000-0000-4000-8000-0000000000b1', 'read only', repeat('2', 64), array['read'], null, 'page', now(), null, null),
  ('00000000-0000-4000-8000-00000000b003', 'aa-org', '00000000-0000-4000-8000-0000000000b1', 'revoked', repeat('3', 64),
   array['manage:languages'], null, 'page', now(), now() + interval '90 days', now()),
  ('00000000-0000-4000-8000-00000000b004', 'aa-org', '00000000-0000-4000-8000-0000000000b1', 'other language', repeat('4', 64),
   array['manage:languages', 'manage:templates', 'manage:flows', 'manage:reference', 'manage:key_words'], array['aa-M'], 'page', now(), now() + interval '90 days', null),
  ('00000000-0000-4000-8000-00000000b005', 'aa-org', '00000000-0000-4000-8000-0000000000b2', 'translator', repeat('5', 64),
   array['manage:languages', 'manage:reference', 'manage:key_words'], null, 'page', now(), now() + interval '90 days', null),
  ('00000000-0000-4000-8000-00000000b006', 'aa-org', '00000000-0000-4000-8000-0000000000b1', 'flows only', repeat('6', 64),
   array['manage:flows'], null, 'page', now(), now() + interval '90 days', null),
  ('00000000-0000-4000-8000-00000000b007', 'aa-org', '00000000-0000-4000-8000-0000000000b1', 'expired', repeat('7', 64),
   array['manage:languages'], null, 'page', now() - interval '10 days', now() - interval '1 day', null);

-- An event as the Worker stamps it: the token's person, the token's device, an id that names the person, the clock now.
create function pg_temp.ev(p_token text, p_actor text, p_stream text, p_type text, p_payload jsonb, p_n text) returns jsonb language sql as $$
  select jsonb_build_object('id', 'by:00000000-0000-4000-8000-0000000000' || p_actor || ':api-smoke:' || p_n, 'type', p_type, 'orgId', 'aa-org', 'streamId', p_stream,
    'actorId', '00000000-0000-4000-8000-0000000000' || p_actor, 'deviceId', 'api-00000000-0000-4000-8000-00000000' || p_token,
    'hlc', lpad(((extract(epoch from clock_timestamp()) * 1000)::bigint - 1000)::text, 15, '0') || ':000000:api-00000000-0000-4000-8000-00000000' || p_token,
    'payload', p_payload);
$$;
create function pg_temp.rename(p_token text, p_actor text, p_language text, p_name text, p_n text) returns jsonb language sql as $$
  select pg_temp.ev(p_token, p_actor, '_org', 'v1.LanguageRenamed', jsonb_build_object('languageId', p_language, 'name', p_name), p_n);
$$;
-- Append a change for a token, as the Worker (the service role, no caller): its rows as one jsonb list.
create function pg_temp.push(p_token text, p_events jsonb) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform set_config('request.jwt.claim.sub', '', true);
  select coalesce(jsonb_agg(to_jsonb(r)), '[]') into v from public.append_events_for_token(('00000000-0000-4000-8000-00000000' || p_token)::uuid, p_events) r;
  return v;
end $$;
create function pg_temp.accepted(p_token text, p_events jsonb, p_what text) returns void language plpgsql as $$
declare v jsonb := pg_temp.push(p_token, p_events);
begin
  if jsonb_array_length(v) <> jsonb_array_length(p_events) or exists (select 1 from jsonb_array_elements(v) x where not (x->>'accepted')::boolean or x->>'reason' is not null) then
    raise exception '%: expected every event written, got %', p_what, v;
  end if;
end $$;
-- Refused: the first event for `p_reason`, every other row not written either, and nothing in the log.
create function pg_temp.refused(p_token text, p_events jsonb, p_reason text, p_what text) returns void language plpgsql as $$
declare v jsonb := pg_temp.push(p_token, p_events);
begin
  if exists (select 1 from jsonb_array_elements(v) x where (x->>'accepted')::boolean) then raise exception '%: something was accepted: %', p_what, v; end if;
  if not exists (select 1 from jsonb_array_elements(v) x where x->>'reason' = p_reason) then raise exception '%: expected "%", got %', p_what, p_reason, v; end if;
  if exists (select 1 from public.events e join jsonb_array_elements(p_events) x on x->>'id' = e.id) then raise exception '%: a refused change is in the log', p_what; end if;
end $$;
create function pg_temp.raises(p_token text, p_events jsonb, p_message text, p_what text) returns void language plpgsql as $$
begin
  begin
    perform pg_temp.push(p_token, p_events);
  exception when insufficient_privilege or invalid_parameter_value then
    if sqlerrm <> p_message then raise exception '%: expected "%", got "%"', p_what, p_message, sqlerrm; end if;
    return;
  end;
  raise exception '%: nothing was raised', p_what;
end $$;

-- ---- 2. a change for a live token with the scope: written, as its person, once ---------------

select pg_temp.accepted('b001', jsonb_build_array(
  pg_temp.rename('b001', 'b1', 'aa-L', 'Adminish One', 'r1'),
  pg_temp.ev('b001', 'b1', 'aa-L', 'v1.KeyTermDefined', '{"termId":"kt-smoke-1","term":"grace","gloss":"","unitScope":[]}', 'k1')
), 'an admin''s token for everything');
do $$ declare e public.events; begin
  select * into e from public.events where id = 'by:00000000-0000-4000-8000-0000000000b1:api-smoke:r1';
  if e.actor_id <> '00000000-0000-4000-8000-0000000000b1' or e.device_id <> 'api-00000000-0000-4000-8000-00000000b001' or e.stream_id <> '_org' then
    raise exception 'the change is not recorded as the token''s person from the token''s device: %', e;
  end if;
  if not exists (select 1 from public.events where id = 'by:00000000-0000-4000-8000-0000000000b1:api-smoke:k1' and stream_id = 'aa-L') then
    raise exception 'the language''s event is not in the language''s stream';
  end if;
end $$;
-- The same change again is a duplicate, not a second one.
do $$ declare v jsonb := pg_temp.push('b001', jsonb_build_array(pg_temp.rename('b001', 'b1', 'aa-L', 'Adminish One', 'r1')));
begin
  if not (v->0->>'accepted')::boolean or v->0->>'reason' <> 'duplicate' then raise exception 'a resend: %', v; end if;
end $$;
-- What the token wrote counts toward its person's day (decisions.md 169): two events, and the resend none.
do $$ declare n int; begin
  select events into n from public.append_allowance where actor_id = '00000000-0000-4000-8000-0000000000b1' and day = (now() at time zone 'utc')::date;
  if n is distinct from 2 then raise exception 'the day''s allowance counts % events, expected 2', n; end if;
end $$;

-- ---- 3. the token decides: its scopes, its reach, whether it is live --------------------------

select pg_temp.refused('b002', jsonb_build_array(pg_temp.rename('b002', 'b1', 'aa-L', 'Read Only', 'r2')),
  'may not emit v1.LanguageRenamed: the token needs the manage:languages scope', 'a read-only token');
select pg_temp.refused('b006', jsonb_build_array(pg_temp.rename('b006', 'b1', 'aa-L', 'Flows Only', 'r3')),
  'may not emit v1.LanguageRenamed: the token needs the manage:languages scope', 'a token for flows renaming a language');
select pg_temp.accepted('b006', jsonb_build_array(
  pg_temp.ev('b006', 'b1', 'aa-L', 'v1.ReviewKindDefined', '{"kindId":"village","name":"Village check","description":"","usualReviewer":""}', 'f1')
), 'a token for flows adding a check');
-- A library event's scope follows its item's kind.
select pg_temp.refused('b006', jsonb_build_array(
  pg_temp.ev('b006', 'b1', '_org', 'v1.LibraryItemDefined', '{"itemId":"notes.00000001","kind":"material","name":"Notes","description":""}', 'l1')
), 'may not emit v1.LibraryItemDefined: the token needs the manage:reference scope', 'a token for flows adding reference material');
select pg_temp.accepted('b006', jsonb_build_array(
  pg_temp.ev('b006', 'b1', '_org', 'v1.LibraryItemDefined', '{"itemId":"elders.00000001","kind":"flow","name":"Elders first","description":""}', 'l2')
), 'a token for flows adding a review flow');

select pg_temp.raises('b003', jsonb_build_array(pg_temp.rename('b003', 'b1', 'aa-L', 'Revoked', 'r4')), 'this token is unknown, revoked or expired', 'a revoked token');
select pg_temp.raises('b007', jsonb_build_array(pg_temp.rename('b007', 'b1', 'aa-L', 'Expired', 'r5')), 'this token is unknown, revoked or expired', 'an expired token');
select pg_temp.raises('ffff', jsonb_build_array(pg_temp.rename('ffff', 'b1', 'aa-L', 'Unknown', 'r6')), 'this token is unknown, revoked or expired', 'a token that is not there');

-- A token for one language: that language's name and its own stream, and nothing else.
select pg_temp.accepted('b004', jsonb_build_array(
  pg_temp.rename('b004', 'b1', 'aa-M', 'Otherish One', 'm1'),
  pg_temp.ev('b004', 'b1', 'aa-M', 'v1.KeyTermDefined', '{"termId":"kt-smoke-2","term":"mercy","gloss":"","unitScope":[]}', 'm2')
), 'a token for one language, in that language');
select pg_temp.refused('b004', jsonb_build_array(pg_temp.rename('b004', 'b1', 'aa-L', 'Not Mine', 'm3')),
  'may not emit v1.LanguageRenamed: the token does not reach this language', 'a token for one language renaming another');
select pg_temp.refused('b004', jsonb_build_array(
  pg_temp.ev('b004', 'b1', 'aa-L', 'v1.KeyTermDefined', '{"termId":"kt-smoke-3","term":"altar","gloss":"","unitScope":[]}', 'm4')
), 'may not emit v1.KeyTermDefined: the token does not reach this language', 'a token for one language writing in another');
select pg_temp.refused('b004', jsonb_build_array(
  pg_temp.ev('b004', 'b1', '_org', 'v1.OrgKeyTermDefined', '{"termId":"sk-smoke-1","language":"eng","term":"grace","gloss":""}', 'm5')
), 'may not emit v1.OrgKeyTermDefined: the token must reach every language', 'a token for one language changing what every language shares');

-- ---- 4. its person decides the rest: never more than they may do in the app --------------------

-- A translator fills key words. A token of theirs with manage:languages still renames nothing, and the
-- key word that came with the refused rename is not written either: a change is whole or not at all.
select pg_temp.refused('b005', jsonb_build_array(
  pg_temp.ev('b005', 'b2', 'aa-L', 'v1.KeyTermDefined', '{"termId":"kt-smoke-4","term":"temple","gloss":"","unitScope":[]}', 't1'),
  pg_temp.rename('b005', 'b2', 'aa-L', 'Translated', 't2')
), 'may not emit v1.LanguageRenamed', 'a translator''s token renaming a language');
do $$ declare v jsonb := pg_temp.push('b005', jsonb_build_array(
  pg_temp.ev('b005', 'b2', 'aa-L', 'v1.KeyTermDefined', '{"termId":"kt-smoke-4","term":"temple","gloss":"","unitScope":[]}', 't1'),
  pg_temp.rename('b005', 'b2', 'aa-L', 'Translated', 't2')));
begin
  if v->0->>'reason' <> 'not written: another event of this change was refused' then raise exception 'the event beside a refused one: %', v; end if;
end $$;
select pg_temp.accepted('b005', jsonb_build_array(
  pg_temp.ev('b005', 'b2', 'aa-L', 'v1.KeyTermDefined', '{"termId":"kt-smoke-4","term":"temple","gloss":"","unitScope":[]}', 't1')
), 'a translator''s token adding a key word');
-- A translator writes the questions of a check, and no other material (may_emit, by kind).
select pg_temp.accepted('b005', jsonb_build_array(
  pg_temp.ev('b005', 'b2', 'aa-L', 'v1.MaterialDefined', '{"materialId":"questions-smoke","kind":"questions","title":"Questions","scope":{}}', 't3')
), 'a translator''s token writing questions');
select pg_temp.refused('b005', jsonb_build_array(
  pg_temp.ev('b005', 'b2', 'aa-L', 'v1.MaterialDefined', '{"materialId":"note-smoke","kind":"note","title":"A note","scope":{}}', 't4')
), 'may not emit v1.MaterialDefined', 'a translator''s token writing a note');

-- ---- 5. only what the API makes, as the token's person, where it belongs -----------------------

select pg_temp.refused('b001', jsonb_build_array(
  pg_temp.ev('b001', 'b1', '_org', 'v1.MemberAdded', '{"profileId":"someone","roleId":"org_admin","scope":{"level":"org"}}', 'x1')
), 'may not emit v1.MemberAdded: not a change the API makes', 'a member added through the admin door');
select pg_temp.refused('b001', jsonb_build_array(
  pg_temp.ev('b001', 'b1', 'aa-L', 'v1.ReviewRecorded', '{"reviewId":"r","takeId":"t","kindId":"peer","outcome":"looks_good","via":"app"}', 'x2')
), 'may not emit v1.ReviewRecorded: not a change the API makes', 'a review through the admin door');
-- Another person's name on the event, or in its id.
select pg_temp.refused('b001', jsonb_build_array(pg_temp.rename('b001', 'b2', 'aa-L', 'As Someone Else', 'x3')),
  'malformed envelope: not this token''s person, organization and device', 'an event as another person');
select pg_temp.refused('b001', jsonb_build_array(pg_temp.rename('b006', 'b1', 'aa-L', 'From Another Token', 'x4')),
  'malformed envelope: not this token''s person, organization and device', 'an event from another token''s device');
select pg_temp.refused('b001', jsonb_build_array(
  pg_temp.rename('b001', 'b1', 'aa-L', 'Borrowed Id', 'x5') || jsonb_build_object('id', 'by:00000000-0000-4000-8000-0000000000b2:api-smoke:x5')
), 'malformed envelope: id names someone else', 'an id that names someone else');
-- An organization's event belongs on the organization's stream.
select pg_temp.refused('b001', jsonb_build_array(
  pg_temp.ev('b001', 'b1', 'aa-L', 'v1.LanguageRenamed', '{"languageId":"aa-L","name":"Wrong Stream"}', 'x6')
), 'invalid payload: v1.LanguageRenamed belongs on the organization stream', 'an organization event on a language stream');
-- More than one call takes: the Worker pages at 400.
select pg_temp.raises('b001', (select jsonb_agg(pg_temp.rename('b001', 'b1', 'aa-L', 'Many', 'p' || g)) from generate_series(1, 501) g),
  'batch too large: 501 events (max 500); page the push', 'a change of 501 events');

-- Only the server uses this door: a person signed in cannot, whoever they are.
do $$ begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000b1', true);
  begin
    perform * from public.append_events_for_token('00000000-0000-4000-8000-00000000b001'::uuid, '[]'::jsonb);
    raise exception 'a signed-in person appended for a token';
  exception when insufficient_privilege then null; end;
  begin
    perform public.library_put_document_for_token('00000000-0000-4000-8000-00000000b001'::uuid, '{"deps":[],"format":"flow@1"}');
    raise exception 'a signed-in person stored a document for a token';
  exception when insufficient_privilege then null; end;
  begin
    perform * from public.library_documents_for_token('00000000-0000-4000-8000-00000000b001'::uuid, array[]::text[]);
    raise exception 'a signed-in person read documents for a token';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub', '', true);
end $$;
do $$ begin
  if has_function_privilege('authenticated', 'public.append_events_for_token(uuid, jsonb, int)', 'execute')
     or has_function_privilege('anon', 'public.library_put_document_for_token(uuid, text)', 'execute')
     or has_function_privilege('authenticated', 'public.library_put_documents_for_token(uuid, text[])', 'execute')
     or has_function_privilege('authenticated', 'public.library_file_home(text, text)', 'execute')
     or has_table_privilege('authenticated', 'public.library_files', 'select')
     or has_function_privilege('authenticated', 'public.library_documents_for_token(uuid, text[])', 'execute') then
    raise exception 'a signed-in person or a visitor may call a token''s door';
  end if;
end $$;

-- ---- 6. the library's documents ------------------------------------------------------------------

do $$
declare
  v_body text := '{"deps":[],"description":"","format":"flow@1","kinds":[],"name":"Smoke flow","steps":[]}';
  v_hash text; n int;
begin
  v_hash := public.library_put_document_for_token('00000000-0000-4000-8000-00000000b001'::uuid, v_body);
  if v_hash <> encode(sha256(convert_to(v_body, 'UTF8')), 'hex') then raise exception 'a document''s hash is not its body''s: %', v_hash; end if;
  select count(*) into n from public.library_documents_for_token('00000000-0000-4000-8000-00000000b002'::uuid, array[v_hash, repeat('0', 64)]) d where d.body = v_body;
  if n <> 1 then raise exception 'the organization''s own document did not read back: %', n; end if;

  -- A token that manages no part of the library, one for some languages, and a person who cannot publish.
  begin
    perform public.library_put_document_for_token('00000000-0000-4000-8000-00000000b002'::uuid, v_body);
    raise exception 'a read-only token stored a document';
  exception when insufficient_privilege then null; end;
  begin
    perform public.library_put_document_for_token('00000000-0000-4000-8000-00000000b004'::uuid, v_body);
    raise exception 'a token for one language stored a document';
  exception when insufficient_privilege then null; end;
  begin
    perform public.library_put_document_for_token('00000000-0000-4000-8000-00000000b005'::uuid, v_body);
    raise exception 'a translator''s token stored a document';
  exception when insufficient_privilege then
    if sqlerrm <> 'not allowed to publish to this library' then raise exception 'a translator''s token: %', sqlerrm; end if;
  end;
  begin
    perform public.library_put_document_for_token('00000000-0000-4000-8000-00000000b003'::uuid, v_body);
    raise exception 'a revoked token stored a document';
  exception when insufficient_privilege then
    if sqlerrm <> 'this token is unknown, revoked or expired' then raise exception 'a revoked token: %', sqlerrm; end if;
  end;
  begin
    perform * from public.library_documents_for_token('00000000-0000-4000-8000-00000000b003'::uuid, array[v_hash]);
    raise exception 'a revoked token read a document';
  exception when insufficient_privilege then null; end;
  -- What is not a document is refused as it is for a person.
  begin
    perform public.library_put_document_for_token('00000000-0000-4000-8000-00000000b001'::uuid, '{"deps":[],"format":"song@1"}');
    raise exception 'an unknown format was stored';
  exception when invalid_parameter_value then null; end;
  begin
    perform * from public.library_documents_for_token('00000000-0000-4000-8000-00000000b001'::uuid, (select array_agg(repeat('0', 61) || lpad(g::text, 3, '0')) from generate_series(1, 201) g));
    raise exception '201 documents were asked for in one call';
  exception when invalid_parameter_value then null; end;
end $$;

-- Many documents in one call: their hashes in order, one that names another after it, and all or none.
do $$ declare
  t constant uuid := '00000000-0000-4000-8000-00000000b001';
  a constant text := '{"deps":[],"format":"material@1","kind":"document","title":"Many: one"}';
  b text; bad text := '{"deps":[],"format":"song@1"}'; v text[]; c constant text := '{"deps":[],"format":"material@1","kind":"document","title":"Many: never"}';
begin
  b := format('{"deps":["%s"],"format":"material@1","kind":"document","title":"Many: two"}', encode(sha256(convert_to(a, 'UTF8')), 'hex'));
  v := public.library_put_documents_for_token(t, array[a, b]);
  if v <> array[encode(sha256(convert_to(a, 'UTF8')), 'hex'), encode(sha256(convert_to(b, 'UTF8')), 'hex')] then raise exception 'the hashes are not the documents'', in order: %', v; end if;
  if public.library_put_documents_for_token(t, array[a, b]) <> v then raise exception 'sent again, they are other documents'; end if;
  begin
    perform public.library_put_documents_for_token(t, array[c, bad]);
    raise exception 'a list with a bad document was stored';
  exception when invalid_parameter_value then null; end;
  if exists (select 1 from public.library_documents d where d.body = c) then raise exception 'part of a refused list was stored'; end if;
  begin
    perform public.library_put_documents_for_token(t, array_fill(a, array[201]));
    raise exception '201 documents were stored in one call';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.library_put_documents_for_token('00000000-0000-4000-8000-00000000b002'::uuid, array[a]);
    raise exception 'a read-only token stored documents';
  exception when insufficient_privilege then null; end;
end $$;

-- Another organization's document stays its own: the token reads what its organization holds.
do $$
declare v_hash text; n int;
begin
  insert into public.library_documents (hash, format, body, bytes, deps)
  values (repeat('e', 64), 'flow@1', '{"deps":[],"format":"flow@1"}', 29, '{}');
  select count(*) into n from public.library_documents_for_token('00000000-0000-4000-8000-00000000b001'::uuid, array[repeat('e', 64)]);
  if n <> 0 then raise exception 'a document the organization does not hold was read'; end if;
end $$;

rollback;
