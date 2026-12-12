-- How much each library document brings with it, by type, so a phone can say a
-- download's size before it fetches anything
-- (docs/decisions/2026-12-11-reference-material-downloads-by-type-and-each-person-chooses.md,
-- docs/offline-content-plan.md section 5).
--
-- A book's guides are a document a passage, and each names about a dozen
-- files: to size Luke's a phone would fetch 97 documents first. A document is
-- named by its hash and never changes, so its size is worked out once, by
-- core's `documentSizeOf` (packages/core/src/contentSizes.ts): the document's
-- own bytes, and the bytes of the files it names, by type. The Worker's pass
-- (server/librarySizes.ts) works out documents that have no row, a batch
-- every ten minutes, and looks up in the file store the size of a file the
-- document names without one. A phone asks for a request's documents in one
-- call, and works out itself any the pass has not reached.
--
-- `sizes` is core's DocumentSize, `v` its version: the pass works a document
-- out again when core's version moves on.

create table public.library_document_sizes (
  doc_hash text primary key references public.library_documents (hash) on delete cascade,
  v int not null check (v > 0),
  sizes jsonb not null check (jsonb_typeof(sizes) = 'object'),
  built_at timestamptz not null default now()
);
alter table public.library_document_sizes enable row level security;
revoke all on table public.library_document_sizes from public, anon, authenticated;
grant all on table public.library_document_sizes to service_role;

-- A member of p_org: the sizes of documents p_org may read. A hash with no row
-- is left out, and the phone works that document out itself.
create or replace function public.library_sizes(p_org text, p_hashes text[])
returns table (hash text, v int, sizes jsonb) language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not public._library_member(p_org, public.caller_id()) then raise exception 'not a member' using errcode = '42501'; end if;
  if cardinality(p_hashes) > 2000 then raise exception 'too many documents (max 2000); page the request' using errcode = '22023'; end if;
  return query
    select s.doc_hash, s.v, s.sizes
      from public.library_document_sizes s
      join public.library_document_access a on a.hash = s.doc_hash and a.org_id = p_org
     where s.doc_hash = any (p_hashes);
end $$;

-- The pass (service role): the oldest documents with no row, or one of an
-- older version, at most p_limit of them and about p_max_bytes of text (the
-- first always comes, however large). `orgs` are organizations that may read
-- the document, earliest first: where its files are kept.
create or replace function public.library_documents_unsized(p_v int, p_limit int default 60, p_max_bytes int default 8000000)
returns table (hash text, body text, bytes int, orgs text[]) language sql stable security definer set search_path = '' as $$
  with todo as (
    select d.hash, d.bytes, d.created_at
      from public.library_documents d
      left join public.library_document_sizes s on s.doc_hash = d.hash
     where s.doc_hash is null or s.v < p_v
     order by d.created_at, d.hash
     limit least(greatest(coalesce(p_limit, 60), 1), 500)
  ), run as (
    select t.hash, t.bytes, t.created_at, sum(t.bytes::bigint) over (order by t.created_at, t.hash) as total from todo t
  )
  select d.hash, d.body, d.bytes,
         array(select a.org_id from public.library_document_access a where a.hash = d.hash order by a.granted_at, a.org_id limit 3)
    from run r join public.library_documents d on d.hash = r.hash
   where r.total <= greatest(coalesce(p_max_bytes, 8000000), 1) or r.total = r.bytes
   order by r.created_at, r.hash;
$$;

-- The pass keeps what it worked out: [{ hash, v, sizes }]. A row of a newer
-- version is never put back by an older Worker. Returns how many were kept.
create or replace function public.library_document_sizes_put(p_rows jsonb)
returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if jsonb_typeof(p_rows) is distinct from 'array' then raise exception 'p_rows must be a jsonb array' using errcode = '22023'; end if;
  with put as (
    insert into public.library_document_sizes (doc_hash, v, sizes)
    select r->>'hash', (r->>'v')::int, r->'sizes'
      from jsonb_array_elements(p_rows) r
     where jsonb_typeof(r->'sizes') = 'object' and jsonb_typeof(r->'v') = 'number'
       and exists (select 1 from public.library_documents d where d.hash = r->>'hash')
    on conflict (doc_hash) do update set v = excluded.v, sizes = excluded.sizes, built_at = now()
      where public.library_document_sizes.v <= excluded.v
    returning 1
  )
  select count(*)::int into n from put;
  return n;
end $$;

revoke all on function public.library_sizes(text, text[]) from public, anon;
grant execute on function public.library_sizes(text, text[]) to authenticated, service_role;
revoke all on function public.library_documents_unsized(int, int, int) from public, anon, authenticated;
grant execute on function public.library_documents_unsized(int, int, int) to service_role;
revoke all on function public.library_document_sizes_put(jsonb) from public, anon, authenticated;
grant execute on function public.library_document_sizes_put(jsonb) to service_role;
