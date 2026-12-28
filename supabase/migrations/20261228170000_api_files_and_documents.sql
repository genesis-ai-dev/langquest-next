-- The access-token API takes the library's files and many documents at once
-- (docs/decisions/2026-12-28-the-api-takes-files-and-whole-sets.md).
--
--   1. library_put_documents_for_token: library_put_document_for_token for a
--      list, whole or not at all. The one-document door now calls it, so the
--      check of the token is in one place.
--   2. library_files and library_file_home: which organization stored a guide
--      file. A phone asks for a followed guide's file under its own
--      organization; the Worker looked only for LangQuest's copy, so a file
--      any other publisher stored was never found.

-- ---- 1. many documents ----------------------------------------------------------------------

create function public.library_put_documents_for_token(p_token uuid, p_bodies text[])
returns text[] language plpgsql security definer set search_path = '' as $$
declare t public.api_tokens; v_out text[] := '{}'; b text;
begin
  if public.caller_id() is not null then raise exception 'only the server stores a document for a token' using errcode = '42501'; end if;
  select * into t from public.api_tokens k where k.id = p_token;
  if not found or t.revoked_at is not null or (t.expires_at is not null and t.expires_at <= now()) then
    raise exception 'this token is unknown, revoked or expired' using errcode = '42501';
  end if;
  if not (t.scopes && array['manage:templates', 'manage:flows', 'manage:reference']::text[]) or t.language_ids is not null then
    raise exception 'the token needs a scope that manages the library, and must reach every language' using errcode = '42501';
  end if;
  if not (public.org_privileges(t.org_id, t.profile_id::text, null) && array['manage_templates', 'manage_flows', 'manage_reference']) then
    raise exception 'not allowed to publish to this library' using errcode = '42501';
  end if;
  if cardinality(p_bodies) > 200 then raise exception 'too many documents (max 200); send them in parts' using errcode = '22023'; end if;
  foreach b in array coalesce(p_bodies, '{}') loop
    v_out := v_out || public._library_store(t.org_id, b);
  end loop;
  return v_out;
end $$;
revoke all on function public.library_put_documents_for_token(uuid, text[]) from public, anon, authenticated;
grant execute on function public.library_put_documents_for_token(uuid, text[]) to service_role;

create or replace function public.library_put_document_for_token(p_token uuid, p_body text)
returns text language sql security definer set search_path = '' as $$
  select (public.library_put_documents_for_token(p_token, array[p_body]))[1];
$$;

-- ---- 2. who stored a guide file ---------------------------------------------------------------

-- One row for each guide file (`<org>/_org/<sha256>.<ext>`) an organization
-- stored. The events say so too (v1.BlobStored), but not by the file's hash,
-- and an index on every event for this would be large.
create table public.library_files (
  sha256 text not null,
  org_id text not null,
  primary key (sha256, org_id)
);
alter table public.library_files enable row level security;
revoke all on table public.library_files from public, anon, authenticated;

-- Unchanged, but for the row a guide file gets.
create or replace function public.record_blob(p_org text, p_stream text, p_hash text, p_size bigint)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if public.caller_id() is not null then raise exception 'service role only' using errcode = '42501'; end if;
  if p_stream = '_org' then
    insert into public.library_files (sha256, org_id) values (p_hash, p_org) on conflict do nothing;
  end if;
  return public._append_service_event(
    format('blob:%s:%s:%s:%s', p_org, p_stream, p_hash, p_size), p_org, p_stream,
    'v1.BlobStored', jsonb_build_object('hash', p_hash, 'size', p_size));
end $$;

insert into public.library_files (sha256, org_id)
select distinct e.payload->>'hash', e.org_id
  from public.events e
 where e.type = 'v1.BlobStored' and e.stream_id = '_org' and e.payload->>'hash' is not null
on conflict do nothing;

-- The organization, other than the one asked under, that stored this guide
-- file, when the person may read it there: a document one of their
-- organizations may read names it (_library_media_readable).
create function public.library_file_home(p_name text, p_profile text)
returns text language sql stable security definer set search_path = '' as $$
  select f.org_id from public.library_files f
   where split_part(p_name, '/', 2) = '_org'
     and f.sha256 = split_part(split_part(p_name, '/', 3), '.', 1)
     and f.org_id <> split_part(p_name, '/', 1)
     and public._library_media_readable(f.org_id || '/_org/' || split_part(p_name, '/', 3), p_profile)
   order by f.org_id
   limit 1;
$$;
revoke all on function public.library_file_home(text, text) from public, anon, authenticated;
grant execute on function public.library_file_home(text, text) to service_role;
