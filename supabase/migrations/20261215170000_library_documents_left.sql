-- How many library documents the size pass has still to work out
-- (server/librarySizes.ts, migration 20261211190000_library_document_sizes.sql):
-- those with no size of core's version p_v, the ones library_documents_unsized
-- offers. The Worker's ten-minute run records it beside what it sized
-- (`documentsLeft` in diag.job_runs), so how long the pass has left can be read
-- without a production read token. One pass over library_documents against
-- library_document_sizes's primary key, every ten minutes and only while
-- something is left.

create or replace function public.library_documents_unsized_count(p_v int)
returns bigint language sql stable security definer set search_path = '' as $$
  select count(*)
    from public.library_documents d
   where not exists (
     select 1 from public.library_document_sizes s where s.doc_hash = d.hash and s.v >= p_v
   );
$$;
revoke all on function public.library_documents_unsized_count(int) from public, anon, authenticated;
grant execute on function public.library_documents_unsized_count(int) to service_role;
