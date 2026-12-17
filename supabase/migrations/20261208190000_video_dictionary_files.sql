-- The files a video dictionary names are readable where the dictionary is
-- (docs/decisions/2026-12-07-dictionaries-are-a-kind-of-reference-material.md,
-- amended 2026-12-08).
--
-- A video dictionary's article (`dictionaryPart@1`) names its film's phone
-- copy by `lowHash` and its still picture by `poster`, kept in LangQuest's
-- files (`langquest/_org/<hash>.<ext>`) by the importer. A phone reads them
-- as it reads a guide's files (20261202180000_library_document_files.sql):
-- under its own organization, which may read them when it may read a
-- document that names them. So dictionary parts are read for the files they
-- name, and so is a `poster` that is a hash. Unchanged otherwise.

create or replace function public._library_files_named(p_body text)
returns setof text language sql immutable set search_path = '' as $$
  select distinct f from (
    select jsonb_path_query(p_body::jsonb, 'lax $.**.hash') #>> '{}' as f
    union all
    select jsonb_path_query(p_body::jsonb, 'lax $.**.lowHash') #>> '{}'
    union all
    select jsonb_path_query(p_body::jsonb, 'lax $.**.poster') #>> '{}'
  ) named
  where f ~ '^[0-9a-f]{64}$';
$$;
revoke all on function public._library_files_named(text) from public, anon, authenticated;

drop trigger if exists library_document_files_put on public.library_documents;
create trigger library_document_files_put
  after insert on public.library_documents
  for each row when (new.format in ('study@2', 'material@1', 'dictionaryPart@1'))
  execute function public._library_document_files_put();

-- Parts stored before this name no file (the video dictionary comes after it), so none is read again:
-- English's Bible dictionary and lexicons are hundreds of parts.
