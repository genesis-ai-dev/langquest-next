-- A file the server lost and has again is confirmed again (LAN-683), whether
-- a phone sent it or the nightly check brought it back from the second copy
-- (docs/decisions/2026-12-31-a-lost-recording-comes-back-from-the-second-copy-first.md).
--
-- record_blob named its event by the file's hash and size alone, so after a
-- v1.BlobInvalidated the same bytes, stored again, wrote no event: the log
-- went on saying that the file is gone, and every phone that holds it would
-- have sent it again without end. The id now also counts the file's
-- invalidations, so each loss gets one new confirmation. A file never
-- invalidated keeps the id it had (v2_import_unstored looks it up).
--
-- A count, not the newest one's server_seq: that would let the planner walk
-- the stream backwards for it. events_type_idx holds a stream's few.
--
-- Restated whole, as `create or replace`, from
-- 20261228170000_api_files_and_documents.sql; its grants are kept. Only the
-- count and the id's end are new. SQL test: server/smoke.sql, 5c2.
create or replace function public.record_blob(p_org text, p_stream text, p_hash text, p_size bigint)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_lost bigint;
begin
  if public.caller_id() is not null then raise exception 'service role only' using errcode = '42501'; end if;
  if p_stream = '_org' then
    insert into public.library_files (sha256, org_id) values (p_hash, p_org) on conflict do nothing;
  end if;
  select count(*) into v_lost from public.events e
  where e.org_id = p_org and e.stream_id = p_stream and e.type = 'v1.BlobInvalidated' and e.payload->>'hash' = p_hash;
  return public._append_service_event(
    format('blob:%s:%s:%s:%s', p_org, p_stream, p_hash, p_size) || case when v_lost > 0 then ':' || v_lost else '' end, p_org, p_stream,
    'v1.BlobStored', jsonb_build_object('hash', p_hash, 'size', p_size));
end $$;
