-- A book of verse helps holds its pictures and discussions by hash.
-- Index only those two paths. The existing membership and document grants
-- still govern every file read, including a teammate's adopted copy.
create function public._help_files_named(p_body text)
returns setof text language sql immutable set search_path = '' as $$
  select distinct file_hash
  from jsonb_path_query(p_body::jsonb, '$.rows[*]') as r,
    lateral (values (r #>> '{pictureFile,hash}'), (r #>> '{audio,hash}')) f(file_hash)
  where file_hash ~ '^[0-9a-f]{64}$'
$$;
revoke all on function public._help_files_named(text) from public, anon, authenticated;

create function public._help_files_put()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.library_document_files (file_hash, doc_hash)
  select f, new.hash from public._help_files_named(new.body) f
  on conflict do nothing;
  return null;
end $$;
revoke all on function public._help_files_put() from public, anon, authenticated;

create trigger help_files_put after insert on public.library_documents
  for each row when (new.format = 'helpBook@1')
  execute function public._help_files_put();

-- Earlier picture imports use the same field. A content-addressed document
-- can predate the trigger and will never be inserted a second time.
insert into public.library_document_files (file_hash, doc_hash)
select f, d.hash
from public.library_documents d, public._help_files_named(d.body) f
where d.format = 'helpBook@1' and d.body like '%"pictureFile"%'
on conflict do nothing;
