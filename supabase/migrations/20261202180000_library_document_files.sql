-- The files each library document names, so that who may read a guide file
-- is a lookup, not a search
-- (docs/decisions/2026-12-02-langquest-keeps-the-files-its-fia-guides-name.md).
--
-- _library_media_readable let a person read `<org>/_org/<hash>.<ext>` when an
-- organization of theirs may read a study@2 whose text contains the hash: a
-- search through every guide the organization may read, on every file it
-- reads. With LangQuest's FIA guides naming their files by hash, that is
-- thousands of guides per file, hundreds of files per passage taken offline.
-- It also never looked at key-word lists (material@1), whose recordings
-- carry a hash too.
--
-- A document names a file through a MediaRef (core libraryDocs.ts): its
-- `hash`, and for a picture `lowHash`, the phone's copy. Documents are named
-- by their own hash and never change, so the files are read once, when a
-- document is stored.

create table public.library_document_files (
  file_hash text not null,
  doc_hash text not null references public.library_documents (hash) on delete cascade,
  primary key (file_hash, doc_hash)
);
alter table public.library_document_files enable row level security;
revoke all on table public.library_document_files from public, anon, authenticated;
grant all on table public.library_document_files to service_role;

-- Every `hash` and `lowHash` in a document's body that is a SHA-256.
create or replace function public._library_files_named(p_body text)
returns setof text language sql immutable set search_path = '' as $$
  select distinct f from (
    select jsonb_path_query(p_body::jsonb, 'lax $.**.hash') #>> '{}' as f
    union all
    select jsonb_path_query(p_body::jsonb, 'lax $.**.lowHash') #>> '{}'
  ) named
  where f ~ '^[0-9a-f]{64}$';
$$;
revoke all on function public._library_files_named(text) from public, anon, authenticated;

create or replace function public._library_document_files_put()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.library_document_files (file_hash, doc_hash)
  select f, new.hash from public._library_files_named(new.body) f
  on conflict do nothing;
  return null;
end $$;
revoke all on function public._library_document_files_put() from public, anon, authenticated;

create trigger library_document_files_put
  after insert on public.library_documents
  for each row when (new.format in ('study@2', 'material@1'))
  execute function public._library_document_files_put();

insert into public.library_document_files (file_hash, doc_hash)
select f, d.hash
from public.library_documents d, public._library_files_named(d.body) f
where d.format in ('study@2', 'material@1')
on conflict do nothing;

-- Files an organization's guides name live at <org>/_org/<hash>.<ext>.
-- Every member of the organization may read them, whatever the scope of
-- their membership, and so may members of an organization that can read a
-- guide or key-word list naming that hash (one it copied or follows):
-- content addressing means a hash is readable only because a document it
-- may read names it. Unchanged from the baseline but for where the names
-- are found, and that key-word lists count.
create or replace function public._library_media_readable(p_name text, p_profile text)
returns boolean language sql stable security definer set search_path = '' as $$
  select split_part(p_name, '/', 2) = '_org' and p_profile is not null and (
    public._library_member(split_part(p_name, '/', 1), p_profile)
    or exists (
      select 1 from public.library_document_files f
        join public.library_document_access a on a.hash = f.doc_hash
        join public.org_memberships m on m.org_id = a.org_id
       where f.file_hash = split_part(split_part(p_name, '/', 3), '.', 1)
         and m.profile_id = p_profile and not m.removed));
$$;
