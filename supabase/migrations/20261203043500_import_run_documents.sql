-- UBS's pictures (`aquifer-ubs`, docs/publisher-imports.md;
-- docs/decisions/2026-12-03-ubs-pictures-are-a-set-on-verses.md): a run reads
-- back documents it kept, so each language's pictures are built from the
-- English set the run built once, not from Aquifer's 1,054 files again.
-- Only documents the run kept (its import key's access), only while it is
-- open, and only for the Worker (service role).
create or replace function public.import_run_documents(p_run uuid, p_hashes text[])
returns table (hash text, body text) language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not public._import_run_open(p_run) then raise exception 'the run is not open' using errcode = '55000'; end if;
  if cardinality(p_hashes) > 200 then raise exception 'too many documents (max 200); page the request' using errcode = '22023'; end if;
  return query
    select d.hash, d.body from public.library_documents d
    where d.hash = any (coalesce(p_hashes, '{}'))
      and exists (select 1 from public.library_document_access a where a.org_id = public._import_key(p_run) and a.hash = d.hash);
end $$;
revoke all on function public.import_run_documents from public, anon, authenticated;
grant execute on function public.import_run_documents to service_role;
