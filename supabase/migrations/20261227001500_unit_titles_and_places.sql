-- The parts of a language's outline template are renamed and moved after they were added, and a team
-- titles them in its own language, by text or by voice (LAN-239, LAN-48):
--
--   v1.UnitRenamed            unitId, label                  a later version's name for a part
--   v1.UnitPlaced             unitId, parentUnitId, order    where a later version puts it
--   v1.UnitTitleSet           unitId, title                  the team's own title, '' for none
--   v1.UnitTitleRecordingSet  unitId, blobHash, durationMs   that title said aloud, '' and 0 for none
--
-- docs/decisions/2026-11-20-add-folders-and-stories-on-the-map.md and
-- docs/decisions/2026-12-26-a-team-titles-its-lessons-by-text-or-by-voice.md. The rules are core's
-- (packages/core/src/validate.ts, org.ts). It adds rules for new events and changes no row. The
-- passages family names a file for the first time, so _event_files asks it too.

create or replace function public._validate_payload_passages(p_type text, p jsonb)
returns text language plpgsql immutable as $$
declare x jsonb;
begin
  case p_type
    when 'v1.TemplateSelected' then
      if not (public._is_str(p->'itemId') and public._is_str(p->'unitPrefix')) then return 'itemId, unitPrefix must be non-empty strings'; end if;
      if not public._is_hash(p->'docHash') then return 'docHash must be a SHA-256 hex digest'; end if;
      if (p->>'unitPrefix') ~ '[/[:space:]]' then return 'unitPrefix may not contain / or spaces'; end if;
      if p ? 'books' then
        if jsonb_typeof(p->'books') <> 'array' then return 'books must be USFM book codes'; end if;
        for x in select * from jsonb_array_elements(p->'books') loop
          if jsonb_typeof(x) <> 'string' or (x #>> '{}') !~ '^[A-Z0-9]{3}$' then return 'books must be USFM book codes'; end if;
        end loop;
      end if;
    when 'v1.UnitAdded' then
      if not (public._is_str(p->'unitId') and public._is_str(p->'kind') and public._is_str(p->'label') and public._is_str(p->'order')) then
        return 'unitId, kind, label, order must be non-empty strings';
      end if;
      if not (jsonb_typeof(p->'parentUnitId') is not distinct from 'null' or public._is_str(p->'parentUnitId')) then return 'parentUnitId must be a non-empty string'; end if;
    when 'v1.UnitHidden' then
      if not public._is_str(p->'unitId') then return 'unitId must be a non-empty string'; end if;
      if not public._is_bool(p->'hidden') then return 'hidden must be a boolean'; end if;
    when 'v1.UnitRenamed' then
      if not (public._is_str(p->'unitId') and public._is_str(p->'label')) then return 'unitId, label must be non-empty strings'; end if;
    when 'v1.UnitPlaced' then
      if not (public._is_str(p->'unitId') and public._is_str(p->'order')) then return 'unitId, order must be non-empty strings'; end if;
      if not (jsonb_typeof(p->'parentUnitId') is not distinct from 'null' or public._is_str(p->'parentUnitId')) then return 'parentUnitId must be a non-empty string'; end if;
    when 'v1.UnitTitleSet' then
      if not public._is_str(p->'unitId') then return 'unitId must be a non-empty string'; end if;
      if jsonb_typeof(p->'title') is distinct from 'string' then return 'title must be a string'; end if;
    when 'v1.UnitTitleRecordingSet' then
      if not public._is_str(p->'unitId') then return 'unitId must be a non-empty string'; end if;
      if not coalesce(jsonb_typeof(p->'blobHash') = 'string' and (p->>'blobHash' = '' or public._is_hash(p->'blobHash')), false) then
        return 'blobHash must be a SHA-256 hex digest or empty';
      end if;
      if not coalesce(case when jsonb_typeof(p->'durationMs') = 'number' then
           (p->>'durationMs')::numeric = trunc((p->>'durationMs')::numeric)
           and (p->>'durationMs')::numeric between 0 and 30000
           and (p->>'blobHash' = '') = ((p->>'durationMs')::numeric = 0)
         else false end, false) then
        return 'durationMs must be a whole number of milliseconds up to 30000, and 0 only with no recording';
      end if;
    when 'v1.BookNameSet' then
      if not (public._is_str(p->'book') and public._is_str(p->'name')) then return 'book, name must be non-empty strings'; end if;
      if (p->>'book') !~ '^[A-Z0-9]{3}$' then return 'book must be a USFM book code'; end if;
    when 'v1.BookNamesSelected' then
      if not (public._is_str(p->'itemId') and public._is_str(p->'language')) then return 'itemId, language must be non-empty strings'; end if;
      if not public._is_hash(p->'docHash') then return 'docHash must be a SHA-256 hex digest'; end if;
      if (p->>'language') !~ '^[a-z0-9-]{2,40}$' then return 'language must be a language code'; end if;
      if jsonb_typeof(p->'names') is distinct from 'object' or exists (
        select 1 from jsonb_each(p->'names') e where e.key !~ '^[A-Z0-9]{3}$' or not public._is_str(e.value)) then
        return 'names must map USFM book codes to names';
      end if;
    else null;
  end case;
  return null;
end $$;

create or replace function public._event_privilege_passages(p_type text, p jsonb)
returns text language sql immutable as $$
  select case p_type
    when 'v1.TemplateSelected' then 'manage_templates'
    when 'v1.UnitAdded' then 'manage_templates'
    when 'v1.UnitHidden' then 'manage_templates,shape_templates'
    when 'v1.UnitRenamed' then 'manage_templates'
    when 'v1.UnitPlaced' then 'manage_templates'
    when 'v1.UnitTitleSet' then 'fill_reference'
    when 'v1.UnitTitleRecordingSet' then 'fill_reference'
    when 'v1.BookNameSet' then 'manage_templates'
    when 'v1.BookNamesSelected' then 'manage_templates'
    else null
  end;
$$;

create or replace function public._event_files_passages(p_type text, p jsonb)
returns table (hash text, format text) language sql immutable parallel safe set search_path = '' as $$
  select p->>v.field, null::text
  from (values ('v1.UnitTitleRecordingSet', 'blobHash')) v (type, field)
  where v.type = p_type and jsonb_typeof(p->v.field) = 'string' and p->>v.field <> '';
$$;

create or replace function public._event_files(p_type text, p jsonb)
returns table (hash text, format text) language sql immutable parallel safe set search_path = '' as $$
  select distinct f.hash, f.format from (
    select * from public._event_files_key_terms(p_type, p)
    union all select * from public._event_files_passages(p_type, p)
    union all select * from public._event_files_recordings(p_type, p)
    union all select * from public._event_files_reviews(p_type, p)
    union all select * from public._event_files_reference(p_type, p)
  ) f;
$$;

-- A token that may manage templates may choose a version that renames or moves parts.
create or replace function public._api_admin_scope(p_type text, p jsonb)
returns text language sql immutable parallel safe set search_path = '' as $$
  select case
    when p_type in ('v1.LanguageAdded', 'v1.LanguageRenamed', 'v1.LanguageRemoved', 'v1.LanguageCodeSet', 'v1.LanguageCountrySet', 'v1.LanguageTargetSet',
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
    when p_type in ('v1.TemplateSelected', 'v1.UnitAdded', 'v1.UnitHidden', 'v1.UnitRenamed', 'v1.UnitPlaced', 'v1.BookNameSet', 'v1.BookNamesSelected') then 'manage:templates'
    when p_type in ('v1.FlowSelected', 'v1.FlowStepSet', 'v1.FlowStepRemoved', 'v1.ReviewKindDefined', 'v1.FlowStepLinksSet',
                    'v1.CheckHelpSet', 'v1.CheckShowsSet') then 'manage:flows'
    when p_type in ('v1.ReferenceRecommended', 'v1.ReferenceSet', 'v1.ReferenceLanguageSet', 'v1.ReferenceLanguageAdded',
                    'v1.VideoDownloadsSet', 'v1.OrgContentTypeOffered', 'v1.ContentTypeOffered', 'v1.PassageReferenceLinked', 'v1.MaterialDefined', 'v1.MaterialFieldSet', 'v1.MaterialLocked') then 'manage:reference'
    when p_type in ('v1.OrgKeyTermDefined', 'v1.OrgKeyTermArchived', 'v1.OrgKeyTermLinked', 'v1.OrgKeyTermLinkNoted', 'v1.OrgKeyTermLanguageNamed',
                    'v1.OrgKeyTermFieldDefined', 'v1.OrgKeyTermFieldOptionSet', 'v1.OrgKeyTermFieldShown',
                    'v1.KeyTermDefined', 'v1.KeyTermRenderingAdded', 'v1.KeyTermAdjusted', 'v1.KeyTermValueSet', 'v1.KeyTermItemSet',
                    'v1.KeyTermSharedLinked', 'v1.KeyTermLinkNoted', 'v1.KeyTermWordReplaced',
                    'v1.KeyTermFieldDefined', 'v1.KeyTermFieldOptionSet', 'v1.KeyTermFieldShown') then 'manage:key_words'
    else null
  end;
$$;

revoke all on function public._event_files_passages(text, jsonb) from public, anon, authenticated;

-- A backup that is opened gives back a title's recording as it does any other (20261221200000).
create or replace function public.backup_file_events(p_org text, p_stream text, p_hashes text[])
returns table (hash text, event_id text) language sql stable security definer set search_path = '' as $$
  select n.hash, i.id
  from (
    select f.hash, (array_agg(e.id order by e.server_seq))[1:5] as ids
    from public.events e
    cross join lateral public._event_files(e.type, e.payload) f
    where e.org_id = p_org and e.stream_id = p_stream
      and e.type in ('v1.RecordingAdded', 'v1.CardCleanUpSet', 'v1.ResponseRecorded', 'v1.ReviewRecorded', 'v1.RequestMade', 'v2.RequestMade',
                     'v1.DepartureRecorded', 'v1.NoteAdded', 'v1.KeyTermAdjusted', 'v1.KeyTermAudioRenderingAdded', 'v1.KeyTermLinkNoted',
                     'v1.KeyTermRowNoted', 'v1.MaterialFieldSet', 'v1.UnitTitleRecordingSet')
      and f.hash = any (p_hashes)
    group by f.hash
  ) n
  cross join lateral unnest(n.ids) with ordinality i(id, nth)
  order by n.hash, i.nth;
$$;

revoke all on function public.backup_file_events(text, text, text[]) from public, anon, authenticated;
grant execute on function public.backup_file_events(text, text, text[]) to service_role;
