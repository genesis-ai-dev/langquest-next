-- A key word's pictures and videos (docs/decisions/2026-12-18-a-key-word-shows-pictures-and-videos.md):
-- `v1.KeyTermMediaSet` in a language's stream, checked as core keyTermMedia.ts checks it, written by
-- whoever fills in key words. It names its file by hash but not for delivery: a team's own file is
-- in the language's files and a library picture is LangQuest's copy, so `_event_files_key_terms`
-- does not change. Restates the key-word family's two functions from
-- 20261210091800_validation_by_event_family.sql, with the new event added.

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
    when 'v1.KeyTermMediaSet' then
      -- A key word's picture or video (core keyTermMedia.ts, docs/decisions/2026-12-18-a-key-word-shows-pictures-and-videos.md).
      if not (public._is_str(p->'termId') and public._is_str(p->'mediaId') and public._is_str(p->'hash') and public._is_str(p->'format')) then
        return 'termId, mediaId, hash, format must be non-empty strings';
      end if;
      if (p->>'mediaId') !~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,80}$' then return 'mediaId may use letters, digits, _ and - only'; end if;
      if not public._is_hash(p->'hash') then return 'hash must be a SHA-256 hex digest'; end if;
      if not public._is_one_of(p->'kind', array['picture', 'video']) then return 'kind must be one of picture, video'; end if;
      if (p->>'kind') = 'picture' and not public._is_one_of(p->'format', array['jpg', 'png', 'webp', 'gif']) then return 'format must be one of jpg, png, webp, gif'; end if;
      if (p->>'kind') = 'video' and not public._is_one_of(p->'format', array['mp4', 'webm']) then return 'format must be one of mp4, webm'; end if;
      if p ? 'itemId' and not public._is_str(p->'itemId') then return 'itemId must be a non-empty string'; end if;
      if p ? 'url' and not coalesce(jsonb_typeof(p->'url') = 'string' and (p->>'url') ~ '^https://\S+$' and char_length(p->>'url') <= 2000, false) then
        return 'url must be an https address';
      end if;
      if p ? 'poster' and not coalesce(public._is_hash(p->'poster')
          or (jsonb_typeof(p->'poster') = 'string' and (p->>'poster') ~ '^https://\S+$' and char_length(p->>'poster') <= 2000), false) then
        return 'poster must be a SHA-256 hex digest or an https address';
      end if;
      if p ? 'seconds' and not coalesce(jsonb_typeof(p->'seconds') = 'number' and (p->>'seconds')::numeric between 0 and 86400, false) then
        return 'seconds must be a number from 0 to 86400';
      end if;
      if not coalesce(jsonb_typeof(p->'title') = 'string' and char_length(p->>'title') <= 300, false) then return 'title must be a string of at most 300 characters'; end if;
      if p ? 'credit' and not coalesce(jsonb_typeof(p->'credit') = 'string' and char_length(p->>'credit') <= 2000, false) then
        return 'credit must be a string of at most 2000 characters';
      end if;
      if not public._is_bool(p->'shown') then return 'shown must be a boolean'; end if;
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
revoke all on function public._validate_payload_key_terms(text, jsonb) from public, anon, authenticated;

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
    when 'v1.KeyTermMediaSet' then 'fill_reference'
    when 'v1.KeyTermSharedLinked' then 'fill_reference'
    when 'v1.KeyTermLinkNoted' then 'fill_reference'
    when 'v1.KeyTermRowJoined' then 'fill_reference'
    when 'v1.KeyTermRowNoted' then 'fill_reference'
    when 'v1.KeyTermWordReplaced' then 'fill_reference'
    when 'v1.KeyTermUseKept' then 'translate'
    else null
  end;
$$;
revoke all on function public._event_privilege_key_terms(text, jsonb) from public, anon, authenticated;
