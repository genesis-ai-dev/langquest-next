-- validate_payload and event_privilege hand each event to one function per
-- family of events
-- (docs/decisions/2026-12-10-sql-validation-is-one-function-per-event-family.md).
--
-- Each was restated whole by every migration that changed one event's rule:
-- validate_payload, about 490 lines, in 32 migrations, and event_privilege in
-- 27. Two branches that restated it from the same base each dropped the
-- other's rule when they merged, unnoticed unless the parity fixtures covered
-- that rule. Now a change to an event restates only its family's two:
--
--   _validate_payload_<family>(p_type, p)  why the payload is refused, or null when it is
--                                          good or the type is another family's
--   _event_privilege_<family>(p_type, p)   the privileges any one of which may emit it,
--                                          comma-separated, or null
--
-- validate_payload checks that the payload is an object before it asks the
-- families. It and event_privilege keep their signatures, attributes and
-- grants, and name no event type (scripts/sqlValidation.test.ts). The families'
-- bodies are the branches of validate_payload as
-- 20261208193000_step_language_languoid.sql left it and of event_privilege as
-- 20261208190500_video_downloads.sql left it, moved unchanged.
-- scripts/record-parity-sql.ts holds them to core, and checks that each family
-- refuses some payload and names a privilege for some event.

-- ---- org
-- The organization: its name, roles, members, invitations, join requests and license.

create or replace function public._validate_payload_org(p_type text, p jsonb)
returns text language plpgsql immutable as $$
begin
  case p_type
    when 'v1.OrgCreated', 'v1.OrgRenamed' then
      if not public._is_str(p->'name') then return 'name must be a non-empty string'; end if;
    when 'v1.OrgRemoved' then
      if not public._is_bool(p->'removed') then return 'removed must be a boolean'; end if;
    when 'v1.RoleDefined' then
      if not (public._is_str(p->'roleId') and public._is_str(p->'name')) then return 'roleId, name must be non-empty strings'; end if;
      if not public._is_privilege_array(p->'privileges') then return 'privileges must be known privileges'; end if;
    when 'v1.RoleRetired' then
      if not public._is_str(p->'roleId') then return 'roleId must be a non-empty string'; end if;
    when 'v1.MemberAdded' then
      if not (public._is_str(p->'profileId') and public._is_str(p->'roleId')) then return 'profileId, roleId must be non-empty strings'; end if;
      return public._scope_error(p->'scope');
    when 'v1.MemberRemoved' then
      if not public._is_str(p->'profileId') then return 'profileId must be a non-empty string'; end if;
      return public._scope_error(p->'scope');
    when 'v1.InviteIssued' then
      if not (public._is_str(p->'inviteId') and public._is_str(p->'roleId') and public._is_str(p->'expiresAt')) then
        return 'inviteId, roleId, expiresAt must be non-empty strings';
      end if;
      return public._scope_error(p->'scope');
    when 'v1.InviteRedeemed' then
      if not (public._is_str(p->'inviteId') and public._is_str(p->'profileId')) then return 'inviteId, profileId must be non-empty strings'; end if;
    when 'v1.JoinDecided' then
      if not (public._is_str(p->'requestId') and public._is_str(p->'profileId')) then return 'requestId, profileId must be non-empty strings'; end if;
      if not public._is_bool(p->'accepted') then return 'accepted must be a boolean'; end if;
    when 'v1.LicenseSet' then
      if not public._is_one_of(p->'license', public.licenses()) then
        return 'license must be one of ' || array_to_string(public.licenses(), ', ');
      end if;
    else null;
  end case;
  return null;
end $$;

create or replace function public._event_privilege_org(p_type text, p jsonb)
returns text language sql immutable as $$
  select case p_type
    when 'v1.OrgCreated' then 'bootstrap'
    when 'v1.OrgRenamed' then 'manage_roles'
    when 'v1.OrgRemoved' then 'manage_roles'
    when 'v1.RoleDefined' then 'manage_roles'
    when 'v1.RoleRetired' then 'manage_roles'
    when 'v1.MemberAdded' then 'invite_members'
    when 'v1.MemberRemoved' then 'invite_members'
    when 'v1.InviteIssued' then null
    when 'v1.InviteRedeemed' then null
    when 'v1.JoinDecided' then null
    when 'v1.LicenseSet' then 'manage_roles'
    else null
  end;
$$;

-- ---- languages
-- The organization's languages and the clusters they are tagged with.

create or replace function public._validate_payload_languages(p_type text, p jsonb)
returns text language plpgsql immutable as $$
begin
  case p_type
    when 'v1.LanguageAdded' then
      if not (public._is_str(p->'languageId') and public._is_str(p->'name') and public._is_str(p->'code') and public._is_str(p->'sourceCode')) then
        return 'languageId, name, code, sourceCode must be non-empty strings';
      end if;
      if (p->>'languageId') !~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,80}$' then return 'languageId may use letters, digits, _ and - only'; end if;
    when 'v1.LanguageRenamed' then
      if not (public._is_str(p->'languageId') and public._is_str(p->'name')) then return 'languageId, name must be non-empty strings'; end if;
    when 'v1.LanguageRemoved' then
      if not public._is_str(p->'languageId') then return 'languageId must be a non-empty string'; end if;
      if not public._is_bool(p->'removed') then return 'removed must be a boolean'; end if;
    when 'v1.LanguageCodeSet' then
      if not (public._is_str(p->'languageId') and public._is_str(p->'code')) then return 'languageId, code must be non-empty strings'; end if;
      if length(p->>'code') > 40 then return 'code must be at most 40 characters'; end if;
      if not (jsonb_typeof(p->'languoidId') is not distinct from 'null'
        or coalesce(jsonb_typeof(p->'languoidId') = 'string' and (p->>'languoidId') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', false)) then
        return 'languoidId must be a languoid id or null';
      end if;
    when 'v1.LanguageCountrySet' then
      if not public._is_str(p->'languageId') then return 'languageId must be a non-empty string'; end if;
      if jsonb_typeof(p->'country') is distinct from 'string' or (p->>'country') !~ '^[A-Z]{2}$' then
        return 'country must be an ISO 3166 alpha-2 code';
      end if;
    when 'v1.LanguageTargetSet' then
      if not public._is_str(p->'languageId') then return 'languageId must be a non-empty string'; end if;
      if not public._is_one_of(p->'scope', array['gospels', 'nt', 'ot', 'bible']) then return 'scope must be one of gospels, nt, ot, bible'; end if;
      if not public._is_date(p->'startDate') then return 'startDate must be a YYYY-MM-DD date'; end if;
      if not public._is_date(p->'targetDate') then return 'targetDate must be a YYYY-MM-DD date'; end if;
      if not ((p->>'targetDate') collate "C" > (p->>'startDate') collate "C") then return 'targetDate must be after startDate'; end if;
    when 'v1.ClusterNamed' then
      if not (public._is_str(p->'clusterId') and public._is_str(p->'name')) then return 'clusterId, name must be non-empty strings'; end if;
      if (p->>'clusterId') !~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,80}$' then return 'clusterId may use letters, digits, _ and - only'; end if;
    when 'v1.LanguageClusterSet' then
      if not (public._is_str(p->'languageId') and public._is_str(p->'clusterId')) then return 'languageId, clusterId must be non-empty strings'; end if;
      if (p->>'clusterId') !~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,80}$' then return 'clusterId may use letters, digits, _ and - only'; end if;
      if not public._is_bool(p->'inCluster') then return 'inCluster must be a boolean'; end if;
    else null;
  end case;
  return null;
end $$;

create or replace function public._event_privilege_languages(p_type text, p jsonb)
returns text language sql immutable as $$
  select case p_type
    when 'v1.LanguageAdded' then 'manage_structure'
    when 'v1.LanguageRenamed' then 'manage_structure'
    when 'v1.LanguageRemoved' then 'manage_structure'
    when 'v1.LanguageCodeSet' then 'manage_structure'
    when 'v1.LanguageCountrySet' then 'manage_structure'
    when 'v1.LanguageTargetSet' then 'manage_structure'
    when 'v1.ClusterNamed' then 'manage_structure'
    when 'v1.LanguageClusterSet' then 'manage_structure'
    else null
  end;
$$;

-- ---- key_terms
-- Key words: the organization's shared words, fields and rows (OrgKeyTerm*), and each
-- language's own (KeyTerm*).

create or replace function public._validate_payload_key_terms(p_type text, p jsonb)
returns text language plpgsql immutable as $$
begin
  case p_type
    when 'v1.OrgKeyTermFieldDefined' then
      if not (public._is_str(p->'fieldId') and public._is_str(p->'name')) then return 'fieldId, name must be non-empty strings'; end if;
      if (p->>'fieldId') !~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,80}$' then return 'fieldId may use letters, digits, _ and - only'; end if;
      if (p->>'fieldId') = any(array['recording', 'definition', 'properNoun', 'status', 'otherForms', 'notes', 'history', 'picture', 'linkNotes']) then return 'fieldId is a built-in field'; end if;
      if not public._is_one_of(p->'kind', array['text', 'choice', 'choices', 'words']) then return 'kind must be one of text, choice, choices, words'; end if;
    when 'v1.OrgKeyTermFieldOptionSet' then
      if not (public._is_str(p->'fieldId') and public._is_str(p->'optionId') and public._is_str(p->'label')) then return 'fieldId, optionId, label must be non-empty strings'; end if;
      if (p->>'fieldId') !~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,80}$' then return 'fieldId may use letters, digits, _ and - only'; end if;
      if (p->>'optionId') !~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,80}$' then return 'optionId may use letters, digits, _ and - only'; end if;
      if not public._is_bool(p->'removed') then return 'removed must be a boolean'; end if;
    when 'v1.OrgKeyTermFieldShown' then
      if not public._is_str(p->'fieldId') then return 'fieldId must be a non-empty string'; end if;
      if (p->>'fieldId') !~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,80}$' then return 'fieldId may use letters, digits, _ and - only'; end if;
      if not public._is_bool(p->'shown') then return 'shown must be a boolean'; end if;
    when 'v1.OrgKeyTermDefined' then
      if not (public._is_str(p->'termId') and public._is_str(p->'language')) then return 'termId, language must be non-empty strings'; end if;
      -- The word may be empty: a word in a language with no writing is only said (v1.OrgKeyTermRecordingSet).
      if jsonb_typeof(p->'term') is distinct from 'string' then return 'term must be a string'; end if;
      if (p->>'language') !~ '^[a-z0-9-]{2,40}$' then return 'language must be a language code'; end if;
      if jsonb_typeof(p->'gloss') is distinct from 'string' then return 'gloss must be a string'; end if;
    when 'v1.OrgKeyTermLanguageNamed' then
      if not (public._is_str(p->'language') and public._is_str(p->'name')) then return 'language, name must be non-empty strings'; end if;
      if (p->>'language') !~ '^[a-z0-9-]{2,40}$' then return 'language must be a language code'; end if;
    when 'v1.OrgKeyTermArchived' then
      if not public._is_str(p->'termId') then return 'termId must be a non-empty string'; end if;
      if not public._is_bool(p->'archived') then return 'archived must be a boolean'; end if;
    when 'v1.OrgKeyTermLinked' then
      if not (public._is_str(p->'termId') and public._is_str(p->'otherTermId')) then return 'termId, otherTermId must be non-empty strings'; end if;
      if p->>'termId' = p->>'otherTermId' then return 'otherTermId must be another word'; end if;
      if not public._is_bool(p->'linked') then return 'linked must be a boolean'; end if;
    when 'v1.OrgKeyTermLinkNoted' then
      if not (public._is_str(p->'noteId') and public._is_str(p->'text')) then return 'noteId, text must be non-empty strings'; end if;
      if not (public._is_str(p->'termId') and public._is_str(p->'otherTermId')) then return 'termId, otherTermId must be non-empty strings'; end if;
      if p->>'termId' = p->>'otherTermId' then return 'otherTermId must be another word'; end if;
    when 'v1.OrgKeyTermRowJoined' then
      if not (public._is_str(p->'rowId') and public._is_str(p->'termId')) then return 'rowId, termId must be non-empty strings'; end if;
      if char_length(p->>'rowId') > 300 then return 'rowId must be at most 300 characters'; end if;
      if not public._is_bool(p->'joined') then return 'joined must be a boolean'; end if;
    when 'v1.OrgKeyTermRowNoted' then
      if not (public._is_str(p->'noteId') and public._is_str(p->'rowId') and public._is_str(p->'text')) then return 'noteId, rowId, text must be non-empty strings'; end if;
      if char_length(p->>'rowId') > 300 then return 'rowId must be at most 300 characters'; end if;
    when 'v1.OrgKeyTermRecordingSet' then
      if not public._is_str(p->'termId') then return 'termId must be a non-empty string'; end if;
      if not coalesce(jsonb_typeof(p->'blobHash') = 'string' and (p->>'blobHash' = '' or public._is_hash(p->'blobHash')), false) then
        return 'blobHash must be a SHA-256 hex digest or empty';
      end if;
      if not public._is_one_of(p->'format', array['m4a', 'wav']) then return 'format must be one of m4a, wav'; end if;
      if not coalesce(case when jsonb_typeof(p->'durationMs') = 'number' then
           (p->>'durationMs')::numeric = trunc((p->>'durationMs')::numeric)
           and (p->>'durationMs')::numeric between 0 and 30000
           and ((p->>'blobHash') = '') = ((p->>'durationMs')::numeric = 0) end, false) then
        return 'durationMs must be a whole number of milliseconds up to 30000, and 0 only with no recording';
      end if;
    when 'v1.KeyTermDefined' then
      if not (public._is_str(p->'termId') and public._is_str(p->'term')) then return 'termId, term must be non-empty strings'; end if;
      if jsonb_typeof(p->'gloss') is distinct from 'string' then return 'gloss must be a string'; end if;
      if not public._is_str_array(p->'unitScope') then return 'unitScope must be a string array'; end if;
    when 'v1.KeyTermRenderingAdded' then
      if not (public._is_str(p->'termId') and public._is_str(p->'renderingId') and public._is_str(p->'rendering')) then
        return 'termId, renderingId, rendering must be non-empty strings';
      end if;
      if jsonb_typeof(p->'context') is distinct from 'string' then return 'context must be a string'; end if;
    when 'v1.KeyTermAudioRenderingAdded' then
      if not (public._is_str(p->'termId') and public._is_str(p->'renderingId') and public._is_str(p->'blobHash') and public._is_str(p->'wayId')) then
        return 'termId, renderingId, blobHash, wayId must be non-empty strings';
      end if;
      if not (case when jsonb_typeof(p->'durationMs') = 'number' then (p->>'durationMs')::numeric = trunc((p->>'durationMs')::numeric)
        and (p->>'durationMs')::numeric > 0 and (p->>'durationMs')::numeric <= 30000 else false end) then
        return 'durationMs must be a whole number of milliseconds up to 30000';
      end if;
      if not public._is_opt_str(p->'duringTakeId') then return 'duringTakeId must be a string'; end if;
    when 'v1.KeyTermAdjusted' then
      if not (public._is_str(p->'termId') and public._is_str(p->'adjustmentId')) then return 'termId, adjustmentId must be non-empty strings'; end if;
      if jsonb_typeof(p->'note') is distinct from 'string' then return 'note must be a string'; end if;
      if not (public._is_opt_str(p->'blobHash') and public._is_opt_str(p->'duringTakeId')) then return 'blobHash, duringTakeId must be strings'; end if;
    when 'v1.KeyTermLinked' then
      if not (public._is_str(p->'takeId') and public._is_str(p->'termId')) then return 'takeId, termId must be non-empty strings'; end if;
      if not (public._is_opt_str(p->'note') and public._is_opt_str(p->'adjustmentId')) then return 'note, adjustmentId must be strings'; end if;
    when 'v1.KeyTermFieldDefined' then
      if not (public._is_str(p->'fieldId') and public._is_str(p->'name')) then return 'fieldId, name must be non-empty strings'; end if;
      if (p->>'fieldId') !~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,80}$' then return 'fieldId may use letters, digits, _ and - only'; end if;
      if (p->>'fieldId') = any(array['recording', 'definition', 'properNoun', 'status', 'otherForms', 'notes', 'history', 'picture', 'linkNotes']) then return 'fieldId is a built-in field'; end if;
      if not public._is_one_of(p->'kind', array['text', 'choice', 'choices', 'words']) then return 'kind must be one of text, choice, choices, words'; end if;
    when 'v1.KeyTermFieldOptionSet' then
      if not (public._is_str(p->'fieldId') and public._is_str(p->'optionId') and public._is_str(p->'label')) then return 'fieldId, optionId, label must be non-empty strings'; end if;
      if (p->>'fieldId') !~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,80}$' then return 'fieldId may use letters, digits, _ and - only'; end if;
      if (p->>'optionId') !~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,80}$' then return 'optionId may use letters, digits, _ and - only'; end if;
      if not public._is_bool(p->'removed') then return 'removed must be a boolean'; end if;
    when 'v1.KeyTermFieldShown' then
      if not public._is_str(p->'fieldId') then return 'fieldId must be a non-empty string'; end if;
      if (p->>'fieldId') !~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,80}$' then return 'fieldId may use letters, digits, _ and - only'; end if;
      if not public._is_one_of(p->'state', array['shown', 'hidden', 'inherit']) then return 'state must be one of shown, hidden, inherit'; end if;
    when 'v1.KeyTermValueSet' then
      if not (public._is_str(p->'termId') and public._is_str(p->'fieldId')) then return 'termId, fieldId must be non-empty strings'; end if;
      if (p->>'fieldId') !~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,80}$' then return 'fieldId may use letters, digits, _ and - only'; end if;
      if jsonb_typeof(p->'value') is distinct from 'string' then return 'value must be a string'; end if;
    when 'v1.KeyTermItemSet' then
      if not (public._is_str(p->'termId') and public._is_str(p->'fieldId') and public._is_str(p->'item')) then return 'termId, fieldId, item must be non-empty strings'; end if;
      if (p->>'fieldId') !~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,80}$' then return 'fieldId may use letters, digits, _ and - only'; end if;
      if not public._is_bool(p->'on') then return 'on must be a boolean'; end if;
    when 'v1.KeyTermSharedLinked' then
      if not (public._is_str(p->'termId') and public._is_str(p->'sharedTermId')) then return 'termId, sharedTermId must be non-empty strings'; end if;
      if p->>'termId' = p->>'sharedTermId' then return 'sharedTermId must be another word'; end if;
      if not public._is_bool(p->'linked') then return 'linked must be a boolean'; end if;
    when 'v1.KeyTermWordReplaced' then
      if not (public._is_str(p->'wordId') and public._is_str(p->'replacedWordId')) then return 'wordId, replacedWordId must be non-empty strings'; end if;
      if p->>'wordId' = p->>'replacedWordId' then return 'replacedWordId must be another word'; end if;
      if not public._is_str(p->'termId') then return 'termId must be a non-empty string'; end if;
      if not public._is_bool(p->'replaced') then return 'replaced must be a boolean'; end if;
      if not public._is_str_array(p->'unitIds') then return 'unitIds must be a string array'; end if;
      if jsonb_array_length(p->'unitIds') > 1000 then return 'unitIds may name at most 1000 passages'; end if;
    when 'v1.KeyTermUseKept' then
      if not (public._is_str(p->'takeId') and public._is_str(p->'termId') and public._is_str(p->'wordId')) then return 'takeId, termId, wordId must be non-empty strings'; end if;
    when 'v1.KeyTermRowJoined' then
      if not (public._is_str(p->'rowId') and public._is_str(p->'termId')) then return 'rowId, termId must be non-empty strings'; end if;
      if char_length(p->>'rowId') > 300 then return 'rowId must be at most 300 characters'; end if;
      if not public._is_bool(p->'joined') then return 'joined must be a boolean'; end if;
    when 'v1.KeyTermRowNoted' then
      if not (public._is_str(p->'noteId') and public._is_str(p->'rowId')) then return 'noteId, rowId must be non-empty strings'; end if;
      if char_length(p->>'rowId') > 300 then return 'rowId must be at most 300 characters'; end if;
      if jsonb_typeof(p->'text') is distinct from 'string' then return 'text must be a string'; end if;
      if not public._is_opt_str(p->'blobHash') then return 'blobHash must be a string'; end if;
      if btrim(p->>'text') = '' and coalesce(p->>'blobHash', '') = '' then return 'a note needs text or a voice note'; end if;
    when 'v1.KeyTermLinkNoted' then
      if not public._is_str(p->'noteId') then return 'noteId must be a non-empty string'; end if;
      if not (public._is_str(p->'termId') and public._is_str(p->'sharedTermId')) then return 'termId, sharedTermId must be non-empty strings'; end if;
      if p->>'termId' = p->>'sharedTermId' then return 'sharedTermId must be another word'; end if;
      if jsonb_typeof(p->'text') is distinct from 'string' then return 'text must be a string'; end if;
      if not public._is_opt_str(p->'blobHash') then return 'blobHash must be a string'; end if;
      if btrim(p->>'text') = '' and coalesce(p->>'blobHash', '') = '' then return 'a note needs text or a voice note'; end if;
    else null;
  end case;
  return null;
end $$;

create or replace function public._event_privilege_key_terms(p_type text, p jsonb)
returns text language sql immutable as $$
  select case p_type
    when 'v1.OrgKeyTermFieldDefined' then 'manage_reference'
    when 'v1.OrgKeyTermFieldOptionSet' then 'manage_reference'
    when 'v1.OrgKeyTermFieldShown' then 'manage_reference'
    when 'v1.OrgKeyTermDefined' then 'fill_reference'
    when 'v1.OrgKeyTermArchived' then 'fill_reference'
    when 'v1.OrgKeyTermLinked' then 'fill_reference'
    when 'v1.OrgKeyTermLinkNoted' then 'fill_reference'
    when 'v1.OrgKeyTermRecordingSet' then 'fill_reference'
    when 'v1.OrgKeyTermLanguageNamed' then 'fill_reference'
    when 'v1.OrgKeyTermRowJoined' then 'fill_reference'
    when 'v1.OrgKeyTermRowNoted' then 'fill_reference'
    when 'v1.KeyTermDefined' then 'fill_reference'
    when 'v1.KeyTermRenderingAdded' then 'fill_reference'
    when 'v1.KeyTermAudioRenderingAdded' then 'fill_reference'
    when 'v1.KeyTermAdjusted' then 'fill_reference'
    when 'v1.KeyTermLinked' then 'fill_reference'
    when 'v1.KeyTermFieldDefined' then 'manage_reference'
    when 'v1.KeyTermFieldOptionSet' then 'manage_reference'
    when 'v1.KeyTermFieldShown' then 'manage_reference'
    when 'v1.KeyTermValueSet' then 'fill_reference'
    when 'v1.KeyTermItemSet' then 'fill_reference'
    when 'v1.KeyTermSharedLinked' then 'fill_reference'
    when 'v1.KeyTermLinkNoted' then 'fill_reference'
    when 'v1.KeyTermRowJoined' then 'fill_reference'
    when 'v1.KeyTermRowNoted' then 'fill_reference'
    when 'v1.KeyTermWordReplaced' then 'fill_reference'
    when 'v1.KeyTermUseKept' then 'translate'
    else null
  end;
$$;

-- ---- library
-- The library's documents: an id people can read, of a kind the library knows, then each
-- event's own fields.

create or replace function public._validate_payload_library(p_type text, p jsonb)
returns text language plpgsql immutable as $$
begin
  -- The library's items: an id people can read, of a kind the library knows.
  if p_type like 'v1.Library%' then
    if not public._is_str(p->'itemId') then return 'itemId must be a non-empty string'; end if;
    if (p->>'itemId') !~* '^[a-z0-9][a-z0-9._-]{0,120}$' then return 'itemId may use letters, digits, . _ and - only'; end if;
    if not public._is_one_of(p->'kind', array['template', 'flow', 'material', 'versification', 'names', 'labels']) then
      return 'kind must be one of template, flow, material, versification, names, labels';
    end if;
  end if;

  case p_type
    when 'v1.LibraryItemDefined' then
      if not public._is_str(p->'name') then return 'name must be a non-empty string'; end if;
      if jsonb_typeof(p->'description') is distinct from 'string' then return 'description must be a string'; end if;
      if p ? 'copiedFrom' and not (jsonb_typeof(p->'copiedFrom') = 'object' and public._is_str(p->'copiedFrom'->'orgId')
        and public._is_str(p->'copiedFrom'->'orgName') and public._is_str(p->'copiedFrom'->'itemId')
        and public._is_hash(p->'copiedFrom'->'docHash')) then
        return 'copiedFrom needs orgId, orgName, itemId and a docHash';
      end if;
    when 'v1.LibraryVersionPublished' then
      if not public._is_hash(p->'docHash') then return 'docHash must be a SHA-256 hex digest'; end if;
      if not public._is_opt_str(p->'note') then return 'note must be a string'; end if;
    when 'v1.LibrarySharingSet' then
      if not (public._is_bool(p->'shared') and public._is_bool(p->'subscribable')) then return 'shared, subscribable must be booleans'; end if;
      if (p->>'shared')::boolean and p->>'itemId' like 'dbl.%' then
        return 'a Bible from the Digital Bible Library is licensed to its organization alone and cannot be shared';
      end if;
    when 'v1.LibraryItemArchived' then
      if not public._is_bool(p->'archived') then return 'archived must be a boolean'; end if;
    when 'v1.LibrarySubscribed' then
      if not (public._is_str(p->'sourceOrgId') and public._is_str(p->'sourceOrgName') and public._is_str(p->'sourceItemId')
        and public._is_str(p->'name')) then
        return 'sourceOrgId, sourceOrgName, sourceItemId, name must be non-empty strings';
      end if;
      if not (public._is_bool(p->'autoUpdate') and public._is_bool(p->'active')) then return 'autoUpdate, active must be booleans'; end if;
    when 'v1.LibraryPinned' then
      if not public._is_hash(p->'docHash') then return 'docHash must be a SHA-256 hex digest'; end if;
    else null;
  end case;
  return null;
end $$;

create or replace function public._event_privilege_library(p_type text, p jsonb)
returns text language sql immutable as $$
  select case p_type
    when 'v1.LibraryItemDefined' then public._library_privilege(p->>'kind')
    when 'v1.LibraryVersionPublished' then public._library_privilege(p->>'kind')
    when 'v1.LibrarySharingSet' then public._library_privilege(p->>'kind')
    when 'v1.LibraryItemArchived' then public._library_privilege(p->>'kind')
    when 'v1.LibrarySubscribed' then public._library_privilege(p->>'kind')
    when 'v1.LibraryPinned' then public._library_privilege(p->>'kind')
    else null
  end;
$$;

-- ---- passages
-- A language's passages: the template it picked, its units, and what it calls each book.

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
    when 'v1.BookNameSet' then 'manage_templates'
    when 'v1.BookNamesSelected' then 'manage_templates'
    else null
  end;
$$;

-- ---- flow
-- A language's flow: its steps, the kinds of check, review teams, and what each check links
-- to and shows.

create or replace function public._validate_payload_flow(p_type text, p jsonb)
returns text language plpgsql immutable as $$
begin
  case p_type
    when 'v1.FlowSelected' then
      if not public._is_str(p->'flowId') then return 'flowId must be a non-empty string'; end if;
      if (p->>'flowId') ~ '[/@[:space:]]' then return 'flowId may not contain /, @ or spaces'; end if;
      if not (public._is_opt_str(p->'itemId') and public._is_opt_str(p->'name')) then return 'itemId, name must be strings'; end if;
      if p ? 'docHash' and not public._is_hash(p->'docHash') then return 'docHash must be a SHA-256 hex digest'; end if;
    when 'v1.FlowStepSet' then
      if not (public._is_str(p->'stepId') and public._is_str(p->'order')) then return 'stepId, order must be non-empty strings'; end if;
      if not public._is_str_array(p->'kindIds') then return 'kindIds must be a string array'; end if;
      if not public._is_bool(p->'checkpoint') then return 'checkpoint must be a boolean'; end if;
    when 'v1.FlowStepRemoved' then
      if not public._is_str(p->'stepId') then return 'stepId must be a non-empty string'; end if;
    when 'v1.ReviewKindDefined' then
      if not (public._is_str(p->'kindId') and public._is_str(p->'name')) then return 'kindId, name must be non-empty strings'; end if;
      if not (public._is_opt_str(p->'description') and public._is_opt_str(p->'usualReviewer')) then return 'description, usualReviewer must be strings'; end if;
      if p ? 'withholdsContext' and not public._is_bool(p->'withholdsContext') then return 'withholdsContext must be a boolean'; end if;
      if p ? 'produces' and not (jsonb_typeof(p->'produces') = 'object' and public._is_str(p->'produces'->'what')
        and public._is_str(p->'produces'->'into') and public._is_str(p->'produces'->'action') and public._is_str(p->'produces'->'checkedBy')) then
        return 'produces needs what, into, action, checkedBy';
      end if;
      if p ? 'produces' and p->'produces' ? 'from' and not public._is_str(p->'produces'->'from') then return 'produces.from must be a non-empty string'; end if;
      if p ? 'produces' and p->'produces' ? 'languoid' and not (jsonb_typeof(p->'produces'->'languoid') = 'object'
        and coalesce(jsonb_typeof(p->'produces'->'languoid'->'id') = 'string'
          and (p->'produces'->'languoid'->>'id') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', false)
        and coalesce(jsonb_typeof(p->'produces'->'languoid'->'code') = 'string'
          and (p->'produces'->'languoid'->>'code') ~ '^[a-z0-9]{3,8}$', false)) then
        return 'produces.languoid needs a languoid id and its code';
      end if;
    when 'v1.ReviewTeamDefined' then
      if not (public._is_str(p->'teamId') and public._is_str(p->'name')) then return 'teamId, name must be non-empty strings'; end if;
    when 'v1.ReviewTeamMemberSet' then
      if not (public._is_str(p->'teamId') and public._is_str(p->'profileId')) then return 'teamId, profileId must be non-empty strings'; end if;
      if not public._is_bool(p->'member') then return 'member must be a boolean'; end if;
    when 'v1.ReviewTeamKindSet' then
      if not public._is_str(p->'teamId') then return 'teamId must be a non-empty string'; end if;
      if not (jsonb_typeof(p->'kindId') is not distinct from 'null' or public._is_str(p->'kindId')) then return 'kindId must be a string or null'; end if;
    when 'v1.FlowStepLinksSet' then
      if not public._is_str(p->'stepId') then return 'stepId must be a non-empty string'; end if;
      if not public._is_bool(p->'allowed') then return 'allowed must be a boolean'; end if;
    when 'v1.CheckHelpSet' then
      if not public._is_str(p->'kindId') then return 'kindId must be a non-empty string'; end if;
      if not public._is_bool(p->'linked') then return 'linked must be a boolean'; end if;
      if (p ? 'itemId') = (p ? 'materialId') then return 'exactly one of itemId, materialId'; end if;
      if p ? 'itemId' and not public._is_str(p->'itemId') then return 'itemId must be a non-empty string'; end if;
      if p ? 'materialId' and not public._is_str(p->'materialId') then return 'materialId must be a non-empty string'; end if;
    when 'v1.CheckShowsSet' then
      if not public._is_str(p->'kindId') then return 'kindId must be a non-empty string'; end if;
      if not public._is_one_of(p->'what', array['bibleAudio', 'bibleText', 'guideAudio', 'guideText', 'terms', 'notes', 'earlier', 'dictionary']) then
        return 'what must be one of bibleAudio, bibleText, guideAudio, guideText, terms, notes, earlier, dictionary';
      end if;
      if not public._is_bool(p->'shown') then return 'shown must be a boolean'; end if;
      if p ? 'from' then
        if not public._is_str(p->'from') then return 'from must be a non-empty string'; end if;
        if (p->>'what') not in ('notes', 'earlier') then return 'from is only for notes and earlier'; end if;
      end if;
    else null;
  end case;
  return null;
end $$;

create or replace function public._event_privilege_flow(p_type text, p jsonb)
returns text language sql immutable as $$
  select case p_type
    when 'v1.FlowSelected' then 'manage_flows'
    when 'v1.FlowStepSet' then 'manage_flows'
    when 'v1.FlowStepRemoved' then 'manage_flows'
    when 'v1.ReviewKindDefined' then 'manage_flows'
    when 'v1.ReviewTeamDefined' then 'manage_teams'
    when 'v1.ReviewTeamMemberSet' then 'manage_teams'
    when 'v1.ReviewTeamKindSet' then 'manage_teams'
    when 'v1.FlowStepLinksSet' then 'manage_flows'
    when 'v1.CheckHelpSet' then 'manage_flows'
    when 'v1.CheckShowsSet' then 'manage_flows'
    else null
  end;
$$;

-- ---- recordings
-- Recordings and takes: cards recorded, takes composed, archived and submitted, a part's
-- verses and clean-up, and where a version is released.

create or replace function public._validate_payload_recordings(p_type text, p jsonb)
returns text language plpgsql immutable as $$
begin
  case p_type
    when 'v1.VersionReleased' then
      if not (public._is_str(p->'takeId') and public._is_str(p->'channel')) then return 'takeId, channel must be non-empty strings'; end if;
      if not public._is_bool(p->'live') then return 'live must be a boolean'; end if;
      if p ? 'url' and not public._is_str(p->'url') then return 'url must be a non-empty string'; end if;
      if length(p->>'channel') > 60 then return 'channel must be at most 60 characters'; end if;
    when 'v1.RecordingAdded' then
      if not (public._is_str(p->'recordingId') and public._is_str(p->'unitId')) then return 'recordingId, unitId must be non-empty strings'; end if;
      if not public._is_one_of(p->'kind', array['source', 'target']) then return 'kind must be source or target'; end if;
      if not public._is_cards(p->'cards') then return 'cards must be cards'; end if;
    when 'v1.TakeComposed' then
      if not (public._is_str(p->'takeId') and public._is_str(p->'unitId')) then return 'takeId, unitId must be non-empty strings'; end if;
      if not public._is_str_array(p->'cardHashes') then return 'cardHashes must be a string array'; end if;
      if not (jsonb_typeof(p->'parentTakeId') is not distinct from 'null' or public._is_str(p->'parentTakeId')) then return 'parentTakeId must be a non-empty string'; end if;
    when 'v1.CardVerseSet' then
      if not (public._is_str(p->'unitId') and public._is_str(p->'hash')) then return 'unitId, hash must be non-empty strings'; end if;
      if not public._is_one_of(p->'mark', array['next', 'join', 'set', 'none']) then return 'mark must be one of next, join, set, none'; end if;
      if p->>'mark' <> 'set' then
        if p ? 'from' or p ? 'to' then return 'from and to belong to set only'; end if;
      else
        if jsonb_typeof(p->'from') is distinct from 'string' or jsonb_typeof(p->'to') is distinct from 'string'
          or (p->>'from') !~ '^[1-9][0-9]{0,2}:[1-9][0-9]{0,2}$' or (p->>'to') !~ '^[1-9][0-9]{0,2}:[1-9][0-9]{0,2}$' then
          return 'from and to must be chapter:verse';
        end if;
        if split_part(p->>'from', ':', 1)::int * 1000 + split_part(p->>'from', ':', 2)::int
          > split_part(p->>'to', ':', 1)::int * 1000 + split_part(p->>'to', ':', 2)::int then
          return 'from must not come after to';
        end if;
      end if;
    when 'v1.CardCleanUpSet' then
      if not (public._is_str(p->'unitId') and public._is_str(p->'hash')) then return 'unitId, hash must be non-empty strings'; end if;
      if not public._is_one_of(p->'use', array['cleaned', 'original', 'none']) then return 'use must be one of cleaned, original, none'; end if;
      if p ? 'limitDb' and not (case when jsonb_typeof(p->'limitDb') = 'number'
        then (p->>'limitDb')::numeric > 0 and (p->>'limitDb')::numeric <= 100 else false end) then
        return 'limitDb must be a number above 0 and at most 100';
      end if;
      if p->>'use' <> 'cleaned' then
        if p ? 'cleanedHash' or p ? 'cleanedFormat' then return 'cleanedHash and cleanedFormat belong to cleaned only'; end if;
      else
        if not public._is_str(p->'cleanedHash') then return 'cleanedHash must be a non-empty string'; end if;
        if p->>'cleanedHash' = p->>'hash' then return 'cleanedHash must not be hash'; end if;
        if not public._is_one_of(p->'cleanedFormat', array['wav', 'm4a']) then return 'cleanedFormat must be one of wav, m4a'; end if;
      end if;
      if p->>'use' = 'none' then
        if p ? 'tool' or p ? 'limitDb' then return 'none names no tool'; end if;
      elsif not public._is_str(p->'tool') then
        return 'tool must be a non-empty string';
      end if;
    when 'v1.TakeArchived' then
      if not public._is_str(p->'takeId') then return 'takeId must be a non-empty string'; end if;
    when 'v1.TakeSubmitted' then
      if not public._is_str(p->'takeId') then return 'takeId must be a non-empty string'; end if;
      if p ? 'questionSetIds' and not public._is_str_array(p->'questionSetIds') then return 'questionSetIds must be a string array'; end if;
    when 'v1.ResponseRecorded' then
      if not (public._is_str(p->'takeId') and public._is_str(p->'respondsToTakeId')) then return 'takeId, respondsToTakeId must be non-empty strings'; end if;
      if not (public._is_opt_str(p->'note') and public._is_opt_str(p->'blobHash')) then return 'note, blobHash must be strings'; end if;
    else null;
  end case;
  return null;
end $$;

create or replace function public._event_privilege_recordings(p_type text, p jsonb)
returns text language sql immutable as $$
  select case p_type
    when 'v1.VersionReleased' then 'assign_work'
    when 'v1.RecordingAdded' then 'translate'
    when 'v1.TakeComposed' then 'translate'
    when 'v1.TakeArchived' then 'translate'
    when 'v1.CardVerseSet' then 'translate'
    when 'v1.CardCleanUpSet' then 'translate'
    when 'v1.TakeSubmitted' then 'translate'
    when 'v1.ResponseRecorded' then 'translate'
    else null
  end;
$$;

-- ---- reviews
-- Reviews and what surrounds them: reviews, departures from the flow, requests to record or
-- review, and notes.

create or replace function public._validate_payload_reviews(p_type text, p jsonb)
returns text language plpgsql immutable as $$
declare x jsonb; n int;
begin
  case p_type
    when 'v1.ReviewRecorded' then
      if not (public._is_str(p->'reviewId') and public._is_str(p->'takeId') and public._is_str(p->'kindId')) then return 'reviewId, takeId, kindId must be non-empty strings'; end if;
      if not public._is_one_of(p->'outcome', array['looks_good', 'needs_changes', 'recorded']) then return 'outcome must be one of looks_good, needs_changes, recorded'; end if;
      if not public._is_one_of(p->'via', array['app', 'link', 'logged']) then return 'via must be one of app, link, logged'; end if;
      if not (public._is_opt_str(p->'comment') and public._is_opt_str(p->'commentBlobHash') and public._is_opt_str(p->'place')
        and public._is_opt_str(p->'givenBy') and public._is_opt_str(p->'requestId')) then return 'comment, commentBlobHash, place, givenBy, requestId must be strings'; end if;
      if p ? 'of' and not public._is_str(p->'of') then return 'of must be a non-empty string'; end if;
      if not (public._is_str_map(p->'answers') and public._is_str_map(p->'skipped')) then return 'answers and skipped must map ids to strings'; end if;
      if p ? 'people' and not (case when jsonb_typeof(p->'people') = 'number' then (p->>'people')::numeric >= 0 else false end) then return 'people must be a number'; end if;
      if p ? 'artifacts' and not public._is_cards(p->'artifacts') then return 'artifacts must be cards'; end if;
      if p->>'outcome' = 'recorded' and (jsonb_typeof(p->'artifacts') is distinct from 'array' or jsonb_array_length(p->'artifacts') = 0) then
        return 'recorded needs artifacts';
      end if;
    when 'v1.DepartureRecorded' then
      if not (public._is_str(p->'departureId') and public._is_str(p->'unitId') and public._is_str(p->'reason')) then
        return 'departureId, unitId, reason must be non-empty strings';
      end if;
      if not public._is_one_of(p->'type', array['skip', 'override', 'keep']) then return 'type must be one of skip, override, keep'; end if;
      if not (public._is_opt_str(p->'kindId') and public._is_opt_str(p->'stepId') and public._is_opt_str(p->'reviewId') and public._is_opt_str(p->'reasonBlobHash')) then
        return 'kindId, stepId, reviewId, reasonBlobHash must be strings';
      end if;
      if p->>'type' = 'skip' and not public._is_str(p->'kindId') then return 'skip needs kindId'; end if;
      if p->>'type' = 'override' and not public._is_str(p->'stepId') then return 'override needs stepId'; end if;
      if p->>'type' = 'keep' and not public._is_str(p->'reviewId') then return 'keep needs reviewId'; end if;
    when 'v1.DepartureUndone' then
      if not public._is_str(p->'departureId') then return 'departureId must be a non-empty string'; end if;
    when 'v1.RequestMade', 'v2.RequestMade' then
      if not (public._is_str(p->'requestId') and public._is_str(p->'unitId')) then return 'requestId, unitId must be non-empty strings'; end if;
      if p_type = 'v2.RequestMade' and not public._is_str(p->'takeId') then return 'takeId must be a non-empty string'; end if;
      if not public._is_one_of(p->'what', array['record', 'review']) then return 'what must be one of record, review'; end if;
      if not (public._is_opt_str(p->'kindId') and public._is_opt_str(p->'profileId') and public._is_opt_str(p->'teamId')
        and public._is_opt_str(p->'dueDate') and public._is_opt_str(p->'note') and public._is_opt_str(p->'noteBlobHash')) then
        return 'kindId, profileId, teamId, dueDate, note, noteBlobHash must be strings';
      end if;
      if p->>'what' = 'review' and not public._is_str(p->'kindId') then return 'a review request needs kindId'; end if;
      if p ? 'guest' and not (jsonb_typeof(p->'guest') = 'object' and public._is_str(p->'guest'->'name')
        and public._is_str(p->'guest'->'contact') and public._is_one_of(p->'guest'->'channel', array['whatsapp', 'sms'])) then
        return 'guest needs name, channel, contact';
      end if;
      if p ? 'questions' then
        if jsonb_typeof(p->'questions') <> 'array' then return 'questions must be id, text, type'; end if;
        for x in select * from jsonb_array_elements(p->'questions') loop
          if jsonb_typeof(x) <> 'object' or not public._is_str(x->'id') or not public._is_str(x->'text')
            or not public._is_one_of(x->'type', array['rating', 'yesno', 'text'])
            or (x ? 'required' and not public._is_bool(x->'required')) then
            return 'questions must be id, text, type';
          end if;
        end loop;
      end if;
      select count(*) into n from unnest(array['profileId', 'guest', 'teamId']) k where p ? k and (p->k) <> '""'::jsonb;
      if n <> 1 then return 'exactly one of profileId, guest, teamId'; end if;
    when 'v1.RequestWithdrawn' then
      if not public._is_str(p->'requestId') then return 'requestId must be a non-empty string'; end if;
    when 'v1.ReviewWithdrawn' then
      if not public._is_str(p->'reviewId') then return 'reviewId must be a non-empty string'; end if;
    when 'v1.NoteWithdrawn' then
      if not public._is_str(p->'noteId') then return 'noteId must be a non-empty string'; end if;
    when 'v1.NoteAdded' then
      if not (public._is_str(p->'noteId') and public._is_str(p->'unitId')) then return 'noteId, unitId must be non-empty strings'; end if;
      if not (public._is_opt_str(p->'text') and public._is_opt_str(p->'blobHash') and public._is_opt_str(p->'photoHash') and public._is_opt_str(p->'onTakeId')
          and public._is_opt_str(p->'kindId')) then
        return 'text, blobHash, photoHash, onTakeId, kindId must be strings';
      end if;
      if jsonb_typeof(p->'anchor') is distinct from 'object' then return 'anchor must be an object'; end if;
      case p->'anchor'->>'kind'
        when 'passage' then null;
        when 'version' then if not public._is_str(p->'anchor'->'takeId') then return 'anchor.takeId required'; end if;
        when 'verse' then if not public._is_str(p->'anchor'->'verse') then return 'anchor.verse required'; end if;
        when 'study' then if not (public._is_str(p->'anchor'->'guideId') and public._is_str(p->'anchor'->'stepId')) then return 'anchor.guideId and stepId required'; end if;
        when 'term' then if not public._is_str(p->'anchor'->'termId') then return 'anchor.termId required'; end if;
        else return 'anchor.kind must be passage, version, verse, study or term';
      end case;
      if not (public._is_str(p->'text') or public._is_str(p->'blobHash') or public._is_str(p->'photoHash')) then
        return 'a note needs text, audio or a photo';
      end if;
    else null;
  end case;
  return null;
end $$;

create or replace function public._event_privilege_reviews(p_type text, p jsonb)
returns text language sql immutable as $$
  select case p_type
    when 'v1.ReviewRecorded' then case when p->>'via' in ('logged', 'link') then 'review,translate' else 'review' end
    when 'v1.DepartureRecorded' then case p->>'type'
      when 'override' then 'override_checkpoints' when 'keep' then 'translate' else 'translate,review,assign_work' end
    when 'v1.DepartureUndone' then 'translate,review,assign_work,override_checkpoints'
    when 'v1.RequestMade' then 'send_to_reviewers,assign_work'
    when 'v2.RequestMade' then 'send_to_reviewers,assign_work'
    when 'v1.RequestWithdrawn' then 'send_to_reviewers,assign_work'
    when 'v1.NoteAdded' then 'translate,review,fill_reference'
    when 'v1.ReviewWithdrawn' then 'review,translate'
    when 'v1.NoteWithdrawn' then 'translate,review,fill_reference'
    else null
  end;
$$;

-- ---- reference
-- Reference material: what the organization recommends and each language chooses, its
-- reference languages, videos, passages' links, references used, materials and study steps.

create or replace function public._validate_payload_reference(p_type text, p jsonb)
returns text language plpgsql immutable as $$
begin
  case p_type
    when 'v1.ReferenceRecommended' then
      if not public._is_str(p->'itemId') then return 'itemId must be a non-empty string'; end if;
      if not public._is_bool(p->'recommended') then return 'recommended must be a boolean'; end if;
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

-- ---- files
-- Files: a blob stored or invalidated (the server's), and a voice note's format.

create or replace function public._validate_payload_files(p_type text, p jsonb)
returns text language plpgsql immutable as $$
begin
  case p_type
    when 'v1.AudioFormatSet' then
      if not public._is_str(p->'hash') then return 'hash must be a non-empty string'; end if;
      if not public._is_one_of(p->'format', array['wav', 'm4a']) then return 'format must be one of wav, m4a'; end if;
    when 'v1.BlobStored' then
      if not public._is_str(p->'hash') then return 'hash must be a non-empty string'; end if;
      if jsonb_typeof(p->'size') is distinct from 'number' then return 'size must be a number'; end if;
    when 'v1.BlobInvalidated' then
      if not public._is_str(p->'hash') then return 'hash must be a non-empty string'; end if;
      if not public._is_opt_str(p->'reason') then return 'reason must be a string'; end if;
    else null;
  end case;
  return null;
end $$;

create or replace function public._event_privilege_files(p_type text, p jsonb)
returns text language sql immutable as $$
  select case p_type
    when 'v1.AudioFormatSet' then 'translate,review,assign_work,send_to_reviewers,override_checkpoints,fill_reference'
    else null
  end;
$$;

-- ---- log
-- Events about the log rather than the work: a redaction, which hides another event, and a
-- third-party app's own value, kept and never acted on.

create or replace function public._validate_payload_log(p_type text, p jsonb)
returns text language plpgsql immutable as $$
begin
  case p_type
    when 'v1.Redacted' then
      if not public._is_str(p->'eventId') then return 'eventId must be a non-empty string'; end if;
      if not public._is_opt_str(p->'reason') then return 'reason must be a string'; end if;
    when 'v1.ExternalValueSet' then
      if jsonb_typeof(p->'key') is distinct from 'string' or p->>'key' = '' then return 'key must be a non-empty string'; end if;
      if length(p->>'key') > 256 then return 'key must be at most 256 characters'; end if;
      if p->>'key' !~ '^[A-Za-z0-9._~:@+-]+(/[A-Za-z0-9._~:@+-]+)*$' then return 'key must be segments of letters, digits and . _ ~ : @ + - joined by /'; end if;
      if p->>'key' ~ '(^|/)\.\.?(/|$)' then return 'key segments may not be . or ..'; end if;
      if jsonb_typeof(p->'data') is distinct from 'object' and jsonb_typeof(p->'data') is distinct from 'null' then return 'data must be an object or null'; end if;
    else null;
  end case;
  return null;
end $$;

create or replace function public._event_privilege_log(p_type text, p jsonb)
returns text language sql immutable as $$
  select case p_type
    when 'v1.Redacted' then 'manage_structure'
    when 'v1.ExternalValueSet' then 'translate,review,fill_reference'
    else null
  end;
$$;

create or replace function public.validate_payload(p_type text, p jsonb)
returns text language plpgsql immutable as $$
begin
  if p is null or jsonb_typeof(p) <> 'object' then return 'payload must be an object'; end if;
  if public._names_object_member(p) then return 'payload may not use a name every object has, such as __proto__'; end if;
  -- Each type is one family's; the others answer null for it.
  return coalesce(
    public._validate_payload_org(p_type, p),
    public._validate_payload_languages(p_type, p),
    public._validate_payload_key_terms(p_type, p),
    public._validate_payload_library(p_type, p),
    public._validate_payload_passages(p_type, p),
    public._validate_payload_flow(p_type, p),
    public._validate_payload_recordings(p_type, p),
    public._validate_payload_reviews(p_type, p),
    public._validate_payload_reference(p_type, p),
    public._validate_payload_files(p_type, p),
    public._validate_payload_log(p_type, p)
  );
end $$;

create or replace function public.event_privilege(p_type text, p jsonb)
returns text language sql immutable as $$
  -- Each type is one family's; the others answer null for it, as for an event only the server appends.
  select coalesce(
    public._event_privilege_org(p_type, p),
    public._event_privilege_languages(p_type, p),
    public._event_privilege_key_terms(p_type, p),
    public._event_privilege_library(p_type, p),
    public._event_privilege_passages(p_type, p),
    public._event_privilege_flow(p_type, p),
    public._event_privilege_recordings(p_type, p),
    public._event_privilege_reviews(p_type, p),
    public._event_privilege_reference(p_type, p),
    public._event_privilege_files(p_type, p),
    public._event_privilege_log(p_type, p)
  );
$$;

-- Only functions that run as their owner call these (append_events, library_seed_events,
-- import_publish_staff_runs, may_emit, blob_named_by), so no API role needs them.
revoke all on function public._validate_payload_org(text, jsonb) from public, anon, authenticated;
revoke all on function public._event_privilege_org(text, jsonb) from public, anon, authenticated;
revoke all on function public._validate_payload_languages(text, jsonb) from public, anon, authenticated;
revoke all on function public._event_privilege_languages(text, jsonb) from public, anon, authenticated;
revoke all on function public._validate_payload_key_terms(text, jsonb) from public, anon, authenticated;
revoke all on function public._event_privilege_key_terms(text, jsonb) from public, anon, authenticated;
revoke all on function public._validate_payload_library(text, jsonb) from public, anon, authenticated;
revoke all on function public._event_privilege_library(text, jsonb) from public, anon, authenticated;
revoke all on function public._validate_payload_passages(text, jsonb) from public, anon, authenticated;
revoke all on function public._event_privilege_passages(text, jsonb) from public, anon, authenticated;
revoke all on function public._validate_payload_flow(text, jsonb) from public, anon, authenticated;
revoke all on function public._event_privilege_flow(text, jsonb) from public, anon, authenticated;
revoke all on function public._validate_payload_recordings(text, jsonb) from public, anon, authenticated;
revoke all on function public._event_privilege_recordings(text, jsonb) from public, anon, authenticated;
revoke all on function public._validate_payload_reviews(text, jsonb) from public, anon, authenticated;
revoke all on function public._event_privilege_reviews(text, jsonb) from public, anon, authenticated;
revoke all on function public._validate_payload_reference(text, jsonb) from public, anon, authenticated;
revoke all on function public._event_privilege_reference(text, jsonb) from public, anon, authenticated;
revoke all on function public._validate_payload_files(text, jsonb) from public, anon, authenticated;
revoke all on function public._event_privilege_files(text, jsonb) from public, anon, authenticated;
revoke all on function public._validate_payload_log(text, jsonb) from public, anon, authenticated;
revoke all on function public._event_privilege_log(text, jsonb) from public, anon, authenticated;
