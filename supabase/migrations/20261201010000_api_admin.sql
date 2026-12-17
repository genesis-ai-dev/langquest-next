-- Admin controls in the access-token API
-- (docs/decisions/2026-12-01-a-token-can-do-an-admins-work.md, docs/agent-api.md).
--
-- A token can now change what an admin changes in the app: languages, content
-- templates, review flows, reference material and key words. Each change is
-- the events a phone would write, appended by the app's Worker as the token's
-- person from the device `api-<token id>`. No event is new, and append_events
-- is not changed.
--
-- What is new here:
--   1. Five scopes, one for each area.
--   2. A token that holds one of them has an end date, at most a year away.
--   3. append_events_for_token: the Worker's only door for these changes. The
--      database, not the Worker, checks that the token is live and holds the
--      scope each event needs, and that it reaches the language. So a revoked
--      token stops here at once, although the Worker remembers tokens for a
--      short time (isolateCache.ts). It also applies what append_events keeps
--      for people and skips for the service role: the size of an event, ids
--      that name their author, the stream an event belongs on, and the
--      account's allowance for a day (decisions.md 115, 116, 152, 169). A
--      change is written whole or not at all.
--   4. library_put_document_for_token and library_documents_for_token: the
--      same token check for the library's documents.

-- ---- 1. scopes --------------------------------------------------------------------------

alter table public.api_tokens drop constraint api_tokens_scopes_check;
alter table public.api_device_grants drop constraint api_device_grants_requested_scopes_check;
alter table public.api_tokens add constraint api_tokens_scopes_check check (
  cardinality(scopes) > 0 and scopes <@ array['read:published', 'read', 'review', 'release', 'external_values',
    'manage:languages', 'manage:templates', 'manage:flows', 'manage:reference', 'manage:key_words']::text[]);
alter table public.api_device_grants add constraint api_device_grants_requested_scopes_check check (
  cardinality(requested_scopes) > 0 and requested_scopes <@ array['read:published', 'read', 'review', 'release', 'external_values',
    'manage:languages', 'manage:templates', 'manage:flows', 'manage:reference', 'manage:key_words']::text[]);

-- ---- 2. an end date ---------------------------------------------------------------------

-- The Worker gives 90 days when the person names none and refuses more than
-- 365 (agent/tokens.ts). A day more is allowed for here, because the Worker's
-- clock sets expires_at and this database's sets created_at.
alter table public.api_tokens add constraint api_tokens_admin_expiry_check check (
  not (scopes && array['manage:languages', 'manage:templates', 'manage:flows', 'manage:reference', 'manage:key_words']::text[])
  or (expires_at is not null and expires_at <= created_at + interval '366 days'));

-- ---- 3. changes ---------------------------------------------------------------------------

-- The scope an event needs, or null when the API does not make it. A library
-- event's scope follows its item's kind, as its privilege does (core
-- LIBRARY_PRIVILEGE). Agent/adminScopes.ts holds the same table, and
-- apps/web/test/agentAdmin.test.ts holds the two together.
create or replace function public._api_admin_scope(p_type text, p jsonb)
returns text language sql immutable parallel safe set search_path = '' as $$
  select case
    when p_type in ('v1.LanguageAdded', 'v1.LanguageRenamed', 'v1.LanguageCodeSet', 'v1.LanguageCountrySet', 'v1.LanguageTargetSet',
                    'v1.ClusterNamed', 'v1.LanguageClusterSet') then 'manage:languages'
    when p_type in ('v1.LibraryItemDefined', 'v1.LibraryVersionPublished', 'v1.LibrarySharingSet', 'v1.LibraryItemArchived') then
      case p->>'kind'
        when 'template' then 'manage:templates'
        when 'versification' then 'manage:templates'
        when 'names' then 'manage:templates'
        when 'flow' then 'manage:flows'
        when 'material' then 'manage:reference'
        else null
      end
    when p_type in ('v1.TemplateSelected', 'v1.UnitAdded', 'v1.UnitHidden', 'v1.BookNameSet', 'v1.BookNamesSelected') then 'manage:templates'
    when p_type in ('v1.FlowSelected', 'v1.FlowStepSet', 'v1.FlowStepRemoved', 'v1.ReviewKindDefined', 'v1.FlowStepLinksSet',
                    'v1.CheckHelpSet', 'v1.CheckShowsSet') then 'manage:flows'
    when p_type in ('v1.ReferenceRecommended', 'v1.ReferenceSet', 'v1.ReferenceLanguageSet', 'v1.ReferenceLanguageAdded',
                    'v1.PassageReferenceLinked', 'v1.MaterialDefined', 'v1.MaterialFieldSet', 'v1.MaterialLocked') then 'manage:reference'
    when p_type in ('v1.OrgKeyTermDefined', 'v1.OrgKeyTermArchived', 'v1.OrgKeyTermLinked', 'v1.OrgKeyTermLinkNoted',
                    'v1.OrgKeyTermFieldDefined', 'v1.OrgKeyTermFieldOptionSet', 'v1.OrgKeyTermFieldShown',
                    'v1.KeyTermDefined', 'v1.KeyTermRenderingAdded', 'v1.KeyTermAdjusted', 'v1.KeyTermValueSet', 'v1.KeyTermItemSet',
                    'v1.KeyTermSharedLinked', 'v1.KeyTermLinkNoted',
                    'v1.KeyTermFieldDefined', 'v1.KeyTermFieldOptionSet', 'v1.KeyTermFieldShown') then 'manage:key_words'
    else null
  end;
$$;

-- Why this token may not append this event, or null when it may. What the
-- token decides is here; what its person may do is may_emit's, in
-- append_events, as for their phone.
create or replace function public._api_admin_refusal(p_token public.api_tokens, ev jsonb)
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  v_actor text := p_token.profile_id::text;
  v_id text := ev->>'id'; v_type text := ev->>'type'; v_stream text := ev->>'streamId';
  v_scope text; v_language text; v_invalid text;
begin
  if not (public._is_str(ev->'id') and public._is_str(ev->'orgId') and public._is_str(ev->'streamId')
          and public._is_str(ev->'type') and public._is_str(ev->'hlc') and public._is_str(ev->'deviceId')
          and public._is_str(ev->'actorId')) or jsonb_typeof(ev->'payload') is distinct from 'object' then
    return 'malformed envelope';
  end if;
  if ev->>'actorId' <> v_actor or ev->>'orgId' <> p_token.org_id or ev->>'deviceId' <> 'api-' || p_token.id::text then
    return 'malformed envelope: not this token''s person, organization and device';
  end if;
  v_invalid := public._event_size_refusal(ev);
  if v_invalid is not null then return 'invalid payload: ' || v_invalid; end if;
  -- An id that names its author names the token's person (decisions.md 152).
  if coalesce(public._id_author(v_id), v_actor) <> v_actor
     or coalesce(public._id_author(public._entity_key(v_type, ev->'payload')), v_actor) <> v_actor then
    return 'malformed envelope: id names someone else';
  end if;
  if public._server_event_id(v_id) then return 'malformed envelope: event id reserved for the server'; end if;

  v_scope := public._api_admin_scope(v_type, ev->'payload');
  if v_scope is null then return format('may not emit %s: not a change the API makes', v_type); end if;
  if not (v_scope = any (p_token.scopes)) then return format('may not emit %s: the token needs the %s scope', v_type, v_scope); end if;

  -- An organization's events go on its stream, a language's on the language's (decisions.md 116).
  if (v_stream = '_org') is distinct from (v_type = any (public._org_event_types())) then
    return format('invalid payload: %s belongs on %s', v_type, case when v_stream = '_org' then 'a language stream' else 'the organization stream' end);
  end if;

  -- A token for some languages changes those languages only: their own
  -- streams, and what the organization's stream says about one of them.
  if p_token.language_ids is not null then
    v_language := case when v_stream = '_org' then public.language_of_org_event(v_type, ev->'payload') else v_stream end;
    if v_language is null then return format('may not emit %s: the token must reach every language', v_type); end if;
    if not (v_language = any (p_token.language_ids)) then return format('may not emit %s: the token does not reach this language', v_type); end if;
  end if;
  return null;
end $$;

-- Append one change for a token: at most 500 events, written whole or not at
-- all. The answer has a row for each event, as append_events gives it. When
-- one event is refused, every other row says so too and nothing is written.
create or replace function public.append_events_for_token(p_token uuid, p_events jsonb, p_client_version int default 0)
returns table (id text, accepted boolean, server_seq bigint, reason text)
language plpgsql security definer set search_path = '' as $$
declare
  t public.api_tokens;
  ev jsonb; r record;
  v_actor text;
  v_refusal text;
  v_rows jsonb := '[]';
  v_failed boolean := false;
  v_today date := (now() at time zone 'utc')::date;
  v_count int := 0; v_bytes bigint := 0;
begin
  if public.caller_id() is not null then raise exception 'only the server appends for a token' using errcode = '42501'; end if;
  if jsonb_typeof(p_events) is distinct from 'array' then raise exception 'p_events must be a jsonb array' using errcode = '22023'; end if;
  if jsonb_array_length(p_events) > 500 then
    raise exception 'batch too large: % events (max 500); page the push', jsonb_array_length(p_events) using errcode = '22023';
  end if;
  select * into t from public.api_tokens k where k.id = p_token;
  if not found or t.revoked_at is not null or (t.expires_at is not null and t.expires_at <= now()) then
    raise exception 'this token is unknown, revoked or expired' using errcode = '42501';
  end if;
  v_actor := t.profile_id::text;

  -- What the token decides, for every event before anything is written.
  for ev in select * from jsonb_array_elements(p_events) loop
    v_refusal := public._api_admin_refusal(t, ev);
    if v_refusal is not null then v_failed := true; end if;
    v_rows := v_rows || jsonb_build_object('id', ev->>'id', 'reason', v_refusal);
    v_count := v_count + 1;
    v_bytes := v_bytes + octet_length(coalesce((ev->'payload')::text, ''));
  end loop;

  -- What one account writes in a day (decisions.md 169): a token's changes
  -- count with its person's own, dated today, because the Worker stamps them now.
  if not v_failed then
    v_refusal := public._append_allowance_refusal(v_actor, v_today, v_count, v_bytes);
    if v_refusal is not null then
      v_failed := true;
      v_rows := (select coalesce(jsonb_agg(jsonb_build_object('id', x->>'id', 'reason', 'may not emit: ' || v_refusal)), '[]') from jsonb_array_elements(v_rows) x);
    end if;
  end if;

  if not v_failed then
    v_rows := '[]';
    begin
      for r in select * from public.append_events(p_events, p_client_version) loop
        v_rows := v_rows || jsonb_build_object('id', r.id, 'accepted', r.accepted, 'server_seq', r.server_seq, 'reason', r.reason);
        if not r.accepted then v_failed := true; end if;
      end loop;
      -- Leaving the block this way undoes what append_events wrote; v_rows keeps what it answered.
      if v_failed then raise exception 'refused' using errcode = 'LQA01'; end if;
      insert into public.append_allowance as a (actor_id, day, events, bytes)
      select v_actor, v_today, count(*)::int, coalesce(sum(octet_length((e->'payload')::text)), 0)::bigint
        from jsonb_array_elements(p_events) e
        join jsonb_array_elements(v_rows) x on x->>'id' = e->>'id'
       where (x->>'accepted')::boolean and x->>'reason' is null
      having count(*) > 0
      on conflict (actor_id, day) do update set events = a.events + excluded.events, bytes = a.bytes + excluded.bytes;
    exception when sqlstate 'LQA01' then
      null;
    end;
  end if;

  for ev in select * from jsonb_array_elements(v_rows) loop
    id := ev->>'id';
    if not v_failed then
      accepted := true; server_seq := (ev->>'server_seq')::bigint; reason := ev->>'reason';
    elsif (ev->>'accepted')::boolean and ev->>'reason' = 'duplicate' then
      -- Written before this call, so it stays written.
      accepted := true; server_seq := (ev->>'server_seq')::bigint; reason := 'duplicate';
    else
      accepted := false; server_seq := null;
      reason := coalesce(ev->>'reason', 'not written: another event of this change was refused');
    end if;
    return next;
  end loop;
end $$;

-- ---- 4. the library's documents -----------------------------------------------------------

-- Store a document for a token, as library_put_document does for a person
-- signed in. The library is the whole organization's, so the token must
-- reach every language.
create or replace function public.library_put_document_for_token(p_token uuid, p_body text)
returns text language plpgsql security definer set search_path = '' as $$
declare t public.api_tokens;
begin
  if public.caller_id() is not null then raise exception 'only the server stores a document for a token' using errcode = '42501'; end if;
  select * into t from public.api_tokens k where k.id = p_token;
  if not found or t.revoked_at is not null or (t.expires_at is not null and t.expires_at <= now()) then
    raise exception 'this token is unknown, revoked or expired' using errcode = '42501';
  end if;
  if not (t.scopes && array['manage:templates', 'manage:flows', 'manage:reference']::text[]) or t.language_ids is not null then
    raise exception 'the token needs a scope that manages the library, and must reach every language' using errcode = '42501';
  end if;
  if not (public.org_privileges(t.org_id, t.profile_id::text, null) && array['manage_templates', 'manage_flows', 'manage_reference']) then
    raise exception 'not allowed to publish to this library' using errcode = '42501';
  end if;
  return public._library_store(t.org_id, p_body);
end $$;

-- The documents a token's organization holds, of those asked for: what it put
-- or adopted. Its person must still be a member.
create or replace function public.library_documents_for_token(p_token uuid, p_hashes text[])
returns table (hash text, body text) language plpgsql stable security definer set search_path = '' as $$
declare t public.api_tokens;
begin
  if public.caller_id() is not null then raise exception 'only the server reads documents for a token' using errcode = '42501'; end if;
  select * into t from public.api_tokens k where k.id = p_token;
  if not found or t.revoked_at is not null or (t.expires_at is not null and t.expires_at <= now()) then
    raise exception 'this token is unknown, revoked or expired' using errcode = '42501';
  end if;
  if not public._library_member(t.org_id, t.profile_id::text) then raise exception 'not a member' using errcode = '42501'; end if;
  if cardinality(p_hashes) > 200 then raise exception 'too many documents (max 200); page the request' using errcode = '22023'; end if;
  return query
    select d.hash, d.body from public.library_documents d
     where d.hash = any (p_hashes)
       and exists (select 1 from public.library_document_access a where a.org_id = t.org_id and a.hash = d.hash);
end $$;

-- ---- grants -------------------------------------------------------------------------------

revoke all on function public._api_admin_scope(text, jsonb) from public, anon, authenticated;
revoke all on function public._api_admin_refusal(public.api_tokens, jsonb) from public, anon, authenticated;
revoke all on function public.append_events_for_token(uuid, jsonb, int) from public, anon, authenticated;
revoke all on function public.library_put_document_for_token(uuid, text) from public, anon, authenticated;
revoke all on function public.library_documents_for_token(uuid, text[]) from public, anon, authenticated;
grant execute on function public._api_admin_scope(text, jsonb) to service_role;
grant execute on function public._api_admin_refusal(public.api_tokens, jsonb) to service_role;
grant execute on function public.append_events_for_token(uuid, jsonb, int) to service_role;
grant execute on function public.library_put_document_for_token(uuid, text) to service_role;
grant execute on function public.library_documents_for_token(uuid, text[]) to service_role;
