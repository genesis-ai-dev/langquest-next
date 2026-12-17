-- The server's other lists by event type are one function per family of
-- events too, as validate_payload and event_privilege are
-- (20261210091800_validation_by_event_family.sql; Carl Sauder, 2026-12-10):
--
--   _org_event_types_<family>()        its types that belong on the organization stream
--   _entity_key_<family>(p_type, p)    the entity a creating event names, or null
--   _event_files_<family>(p_type, p)   the files an event names, hash and format
--
-- _org_event_types, _entity_key and _event_files keep their signatures and
-- attributes, ask every family of theirs, and name no event type
-- (scripts/sqlValidation.test.ts). A family keeps its types in the order the
-- whole list had them, and _org_event_types joins its families in that order,
-- so it gives the same array. A change to an event restates only its family's
-- functions. append_events, _api_admin_scope and may_emit stay whole.
--
-- The families are not for API roles, and neither is _org_event_types now:
-- only functions that run as their owner (append_events, _api_admin_refusal)
-- call it. _entity_key and _event_files already were not.

-- ---- org
create or replace function public._org_event_types_org()
returns text[] language sql immutable set search_path = '' as $$
  select array['v1.OrgCreated', 'v1.OrgRenamed', 'v1.OrgRemoved', 'v1.RoleDefined', 'v1.RoleRetired', 'v1.MemberAdded', 'v1.MemberRemoved',
    'v1.InviteIssued', 'v1.InviteRedeemed', 'v1.JoinDecided', 'v1.LicenseSet'];
$$;

-- ---- languages
create or replace function public._org_event_types_languages()
returns text[] language sql immutable set search_path = '' as $$
  select array['v1.LanguageAdded', 'v1.LanguageRenamed', 'v1.LanguageRemoved', 'v1.LanguageCodeSet', 'v1.LanguageCountrySet', 'v1.LanguageTargetSet',
    'v1.ClusterNamed', 'v1.LanguageClusterSet'];
$$;

-- ---- key_terms
create or replace function public._org_event_types_key_terms()
returns text[] language sql immutable set search_path = '' as $$
  select array['v1.OrgKeyTermFieldDefined', 'v1.OrgKeyTermFieldOptionSet', 'v1.OrgKeyTermFieldShown', 'v1.OrgKeyTermDefined', 'v1.OrgKeyTermArchived',
    'v1.OrgKeyTermLinked', 'v1.OrgKeyTermLinkNoted', 'v1.OrgKeyTermLanguageNamed', 'v1.OrgKeyTermRecordingSet', 'v1.OrgKeyTermRowJoined', 'v1.OrgKeyTermRowNoted'];
$$;

create or replace function public._entity_key_key_terms(p_type text, p jsonb)
returns text language sql immutable as $$
  select case p_type
    when 'v1.KeyTermRenderingAdded' then 'rendering:' || (p->>'termId') || '/' || (p->>'renderingId')
    when 'v1.KeyTermAudioRenderingAdded' then 'audiorendering:' || (p->>'termId') || '/' || (p->>'renderingId')
    when 'v1.KeyTermAdjusted' then 'adjustment:' || (p->>'termId') || '/' || (p->>'adjustmentId')
    else null
  end;
$$;

create or replace function public._event_files_key_terms(p_type text, p jsonb)
returns table (hash text, format text) language sql immutable parallel safe set search_path = '' as $$
  select p->>v.field, null::text
  from (values ('v1.KeyTermAdjusted', 'blobHash'), ('v1.KeyTermAudioRenderingAdded', 'blobHash'),
               ('v1.KeyTermLinkNoted', 'blobHash'), ('v1.KeyTermRowNoted', 'blobHash')) v (type, field)
  where v.type = p_type and jsonb_typeof(p->v.field) = 'string' and p->>v.field <> '';
$$;

-- ---- library
create or replace function public._org_event_types_library()
returns text[] language sql immutable set search_path = '' as $$
  select array['v1.LibraryItemDefined', 'v1.LibraryVersionPublished', 'v1.LibrarySharingSet', 'v1.LibraryItemArchived', 'v1.LibrarySubscribed', 'v1.LibraryPinned'];
$$;

-- ---- recordings
create or replace function public._entity_key_recordings(p_type text, p jsonb)
returns text language sql immutable as $$
  select case p_type
    when 'v1.RecordingAdded' then 'recording:' || (p->>'recordingId')
    when 'v1.TakeComposed' then 'take:' || (p->>'takeId')
    when 'v1.ResponseRecorded' then 'response:' || (p->>'takeId')
    else null
  end;
$$;

create or replace function public._event_files_recordings(p_type text, p jsonb)
returns table (hash text, format text) language sql immutable parallel safe set search_path = '' as $$
  select c->>'hash', coalesce(c->>'format', 'wav')
  from jsonb_array_elements(case when p_type = 'v1.RecordingAdded' and jsonb_typeof(p->'cards') = 'array' then p->'cards' else '[]'::jsonb end) c
  where jsonb_typeof(c->'hash') = 'string' and c->>'hash' <> ''
  union all
  select p->>'cleanedHash', p->>'cleanedFormat'
  where p_type = 'v1.CardCleanUpSet' and jsonb_typeof(p->'cleanedHash') = 'string' and p->>'cleanedHash' <> ''
    and jsonb_typeof(p->'cleanedFormat') = 'string' and p->>'cleanedFormat' <> ''
  union all
  select p->>v.field, null
  from (values ('v1.ResponseRecorded', 'blobHash')) v (type, field)
  where v.type = p_type and jsonb_typeof(p->v.field) = 'string' and p->>v.field <> '';
$$;

-- ---- reviews
create or replace function public._entity_key_reviews(p_type text, p jsonb)
returns text language sql immutable as $$
  select case p_type
    when 'v1.ReviewRecorded' then 'review:' || (p->>'reviewId')
    when 'v1.DepartureRecorded' then 'departure:' || (p->>'departureId')
    when 'v1.RequestMade' then 'request:' || (p->>'requestId')
    when 'v2.RequestMade' then 'request:' || (p->>'requestId')
    when 'v1.NoteAdded' then 'note:' || (p->>'noteId')
    else null
  end;
$$;

create or replace function public._event_files_reviews(p_type text, p jsonb)
returns table (hash text, format text) language sql immutable parallel safe set search_path = '' as $$
  select c->>'hash', coalesce(c->>'format', 'wav')
  from jsonb_array_elements(case when p_type = 'v1.ReviewRecorded' and jsonb_typeof(p->'artifacts') = 'array' then p->'artifacts' else '[]'::jsonb end) c
  where jsonb_typeof(c->'hash') = 'string' and c->>'hash' <> ''
  union all
  select p->>v.field, null
  from (values ('v1.ReviewRecorded', 'commentBlobHash'), ('v1.RequestMade', 'noteBlobHash'), ('v2.RequestMade', 'noteBlobHash'),
               ('v1.DepartureRecorded', 'reasonBlobHash'), ('v1.NoteAdded', 'blobHash')) v (type, field)
  where v.type = p_type and jsonb_typeof(p->v.field) = 'string' and p->>v.field <> '';
$$;

-- ---- reference
create or replace function public._org_event_types_reference()
returns text[] language sql immutable set search_path = '' as $$
  select array['v1.ReferenceRecommended'];
$$;

create or replace function public._event_files_reference(p_type text, p jsonb)
returns table (hash text, format text) language sql immutable parallel safe set search_path = '' as $$
  select p->>v.field, null::text
  from (values ('v1.MaterialFieldSet', 'blobHash')) v (type, field)
  where v.type = p_type and jsonb_typeof(p->v.field) = 'string' and p->>v.field <> '';
$$;

-- ---- files
create or replace function public._entity_key_files(p_type text, p jsonb)
returns text language sql immutable as $$
  select case p_type
    when 'v1.AudioFormatSet' then 'audioformat:' || (p->>'hash')
    else null
  end;
$$;

-- ---- the lists, each asking its families

create or replace function public._org_event_types()
returns text[] language sql immutable set search_path = '' as $$
  select public._org_event_types_org() || public._org_event_types_languages() || public._org_event_types_reference()
    || public._org_event_types_key_terms() || public._org_event_types_library();
$$;

create or replace function public._entity_key(p_type text, p jsonb)
returns text language sql immutable as $$
  -- Each type is one family's; the others answer null for it.
  select coalesce(
    public._entity_key_key_terms(p_type, p),
    public._entity_key_recordings(p_type, p),
    public._entity_key_reviews(p_type, p),
    public._entity_key_files(p_type, p)
  );
$$;

create or replace function public._event_files(p_type text, p jsonb)
returns table (hash text, format text) language sql immutable parallel safe set search_path = '' as $$
  select distinct f.hash, f.format from (
    select * from public._event_files_key_terms(p_type, p)
    union all select * from public._event_files_recordings(p_type, p)
    union all select * from public._event_files_reviews(p_type, p)
    union all select * from public._event_files_reference(p_type, p)
  ) f;
$$;

revoke all on function public._org_event_types() from public, anon, authenticated;
revoke all on function public._org_event_types_org() from public, anon, authenticated;
revoke all on function public._org_event_types_languages() from public, anon, authenticated;
revoke all on function public._org_event_types_key_terms() from public, anon, authenticated;
revoke all on function public._org_event_types_library() from public, anon, authenticated;
revoke all on function public._org_event_types_reference() from public, anon, authenticated;
revoke all on function public._entity_key_key_terms(text, jsonb) from public, anon, authenticated;
revoke all on function public._entity_key_recordings(text, jsonb) from public, anon, authenticated;
revoke all on function public._entity_key_reviews(text, jsonb) from public, anon, authenticated;
revoke all on function public._entity_key_files(text, jsonb) from public, anon, authenticated;
revoke all on function public._event_files_key_terms(text, jsonb) from public, anon, authenticated;
revoke all on function public._event_files_recordings(text, jsonb) from public, anon, authenticated;
revoke all on function public._event_files_reviews(text, jsonb) from public, anon, authenticated;
revoke all on function public._event_files_reference(text, jsonb) from public, anon, authenticated;
