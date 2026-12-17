-- Admins turn each type of reference material on and off for their phones' downloads
-- (docs/decisions/2026-12-11-reference-material-downloads-by-type-and-each-person-chooses.md,
-- docs/offline-content-plan.md phase 2).
--
-- Organization stream:
--   v1.OrgContentTypeOffered { type, offered }   the organization offers the type to its
--                                               languages' phones, or stops; register per type
-- Language stream:
--   v1.ContentTypeOffered { type, offered }      the language offers it to its team, or stops:
--                                               it narrows the organization's and cannot widen
--                                               it; register per type
--
-- `type` is a type's id (packages/core/src/contentTypes.ts): a short lowercase word, not one
-- of a list, so a type a later build adds needs no migration. manage_reference at each level,
-- as the choices of what is offered are; the admin API's manage:reference scope writes both.
--
-- Restated: the reference family's _validate_payload_reference and _event_privilege_reference
-- from 20261210091800_validation_by_event_family.sql, its _org_event_types_reference from
-- 20261210143100_event_lists_by_family.sql, and _api_admin_scope from
-- 20261208190500_video_downloads.sql, each plus these two events.
-- scripts/record-parity-sql.ts holds them to core.

create or replace function public._validate_payload_reference(p_type text, p jsonb)
returns text language plpgsql immutable as $$
begin
  case p_type
    when 'v1.ReferenceRecommended' then
      if not public._is_str(p->'itemId') then return 'itemId must be a non-empty string'; end if;
      if not public._is_bool(p->'recommended') then return 'recommended must be a boolean'; end if;
    when 'v1.OrgContentTypeOffered', 'v1.ContentTypeOffered' then
      if not public._is_str(p->'type') or (p->>'type') !~ '^[a-z][a-z0-9-]{0,31}$' then
        return 'type must be a type of reference material: a short lowercase word';
      end if;
      if not public._is_bool(p->'offered') then return 'offered must be a boolean'; end if;
    when 'v1.StudyStepMarked' then
      if not (public._is_str(p->'unitId') and public._is_str(p->'guideId') and public._is_str(p->'stepId')) then
        return 'unitId, guideId, stepId must be non-empty strings';
      end if;
      if not public._is_bool(p->'done') then return 'done must be a boolean'; end if;
    when 'v1.MaterialDefined' then
      if not (public._is_str(p->'materialId') and public._is_str(p->'kind') and public._is_str(p->'title')) then
        return 'materialId, kind, title must be non-empty strings';
      end if;
      if not public._is_opt_str(p->'templateRef') then return 'templateRef must be a string'; end if;
      if jsonb_typeof(p->'scope') is distinct from 'object' or exists (
        select 1 from jsonb_each(p->'scope') e where e.key not in ('unitId', 'stepId') or not public._is_str(e.value)) then
        return 'scope may name a unitId and a stepId only';
      end if;
    when 'v1.MaterialFieldSet' then
      if not (public._is_str(p->'materialId') and public._is_str(p->'fieldId')) then return 'materialId, fieldId must be non-empty strings'; end if;
      if not (public._is_opt_str(p->'text') and public._is_opt_str(p->'blobHash')) then return 'text, blobHash must be strings'; end if;
    when 'v1.MaterialLocked' then
      if not public._is_str(p->'materialId') then return 'materialId must be a non-empty string'; end if;
      if not public._is_bool(p->'locked') then return 'locked must be a boolean'; end if;
    when 'v1.ReferenceSet' then
      if not public._is_str(p->'itemId') then return 'itemId must be a non-empty string'; end if;
      if not public._is_one_of(p->'state', array['recommended', 'hidden', 'inherit']) then return 'state must be one of recommended, hidden, inherit'; end if;
    when 'v1.ReferenceLanguageSet' then
      if not public._is_str(p->'language') then return 'language must be a non-empty string'; end if;
      if (p->>'language') !~ '^[a-z0-9-]{2,40}$' then return 'language must be a language code'; end if;
    when 'v1.ReferenceLanguageAdded' then
      if not public._is_str(p->'language') then return 'language must be a non-empty string'; end if;
      if (p->>'language') !~ '^[a-z0-9-]{2,40}$' then return 'language must be a language code'; end if;
      if not public._is_bool(p->'added') then return 'added must be a boolean'; end if;
    when 'v1.VideoDownloadsSet' then
      if not public._is_one_of(p->'downloads', array['always', 'never', 'person']) then return 'downloads must be one of always, never, person'; end if;
    when 'v1.PassageReferenceLinked' then
      if not (public._is_str(p->'unitId') and public._is_str(p->'itemId')) then return 'unitId, itemId must be non-empty strings'; end if;
      if not public._is_bool(p->'linked') then return 'linked must be a boolean'; end if;
    when 'v1.ReferencesUsed' then
      if not public._is_str(p->'unitId') then return 'unitId must be a non-empty string'; end if;
      if (p ? 'takeId')::int + (p ? 'reviewId')::int <> 1 then return 'exactly one of takeId, reviewId'; end if;
      if (p ? 'takeId' and not public._is_str(p->'takeId')) or (p ? 'reviewId' and not public._is_str(p->'reviewId')) then
        return 'takeId or reviewId must be non-empty';
      end if;
      return public._used_items_error(p->'items');
    else null;
  end case;
  return null;
end $$;

create or replace function public._event_privilege_reference(p_type text, p jsonb)
returns text language sql immutable as $$
  select case p_type
    when 'v1.ReferenceRecommended' then 'manage_reference'
    when 'v1.StudyStepMarked' then 'translate'
    when 'v1.MaterialDefined' then case when p->>'kind' = 'questions' then 'fill_reference' else 'manage_reference' end
    when 'v1.MaterialFieldSet' then 'fill_reference'
    when 'v1.MaterialLocked' then 'manage_reference'
    when 'v1.ReferenceSet' then 'manage_reference'
    when 'v1.ReferenceLanguageSet' then 'manage_reference'
    when 'v1.ReferenceLanguageAdded' then 'manage_reference'
    when 'v1.VideoDownloadsSet' then 'manage_reference'
    when 'v1.PassageReferenceLinked' then 'manage_reference'
    when 'v1.ReferencesUsed' then 'translate,review'
    else null
  end;
$$;

create or replace function public._event_privilege_reference(p_type text, p jsonb)
returns text language sql immutable as $$
  select case p_type
    when 'v1.ReferenceRecommended' then 'manage_reference'
    when 'v1.OrgContentTypeOffered' then 'manage_reference'
    when 'v1.StudyStepMarked' then 'translate'
    when 'v1.MaterialDefined' then case when p->>'kind' = 'questions' then 'fill_reference' else 'manage_reference' end
    when 'v1.MaterialFieldSet' then 'fill_reference'
    when 'v1.MaterialLocked' then 'manage_reference'
    when 'v1.ReferenceSet' then 'manage_reference'
    when 'v1.ReferenceLanguageSet' then 'manage_reference'
    when 'v1.ReferenceLanguageAdded' then 'manage_reference'
    when 'v1.VideoDownloadsSet' then 'manage_reference'
    when 'v1.ContentTypeOffered' then 'manage_reference'
    when 'v1.PassageReferenceLinked' then 'manage_reference'
    when 'v1.ReferencesUsed' then 'translate,review'
    else null
  end;
$$;

create or replace function public._org_event_types_reference()
returns text[] language sql immutable set search_path = '' as $$
  select array['v1.ReferenceRecommended', 'v1.OrgContentTypeOffered'];
$$;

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
    when p_type in ('v1.TemplateSelected', 'v1.UnitAdded', 'v1.UnitHidden', 'v1.BookNameSet', 'v1.BookNamesSelected') then 'manage:templates'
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

revoke all on function public._validate_payload_reference(text, jsonb) from public, anon, authenticated;
revoke all on function public._event_privilege_reference(text, jsonb) from public, anon, authenticated;
revoke all on function public._org_event_types_reference() from public, anon, authenticated;
