-- Backups (docs/backups.md): two functions and a column for the uploads of 20261218100000_backups.sql.

-- ---- 1. which accepted events name these recordings
--
-- A phone sends a change before the recordings it names, so a backup often
-- holds a recording whose change the server already has: the change is then in
-- no backup, and the job that opens one (server/backupOpen.ts) had nothing to
-- ask blob_named_by about. It left the recording out, and deleted the file.
-- This answers the events to ask about. Whether the uploader may carry the
-- file for one of them stays blob_named_by's to say, for each file.
--
-- It reads the events of the types _event_files knows, by events_type_idx,
-- once for a list of recordings (server/backupSmoke.sql fails when a type
-- _event_files gains is missing here). At most five events for each, the first ones:
-- the job asks about no more (NAMING_TRIES), and an API answer holds 1,000 rows.
create or replace function public.backup_file_events(p_org text, p_stream text, p_hashes text[])
returns table (hash text, event_id text) language sql stable security definer set search_path = '' as $$
  select n.hash, i.id
  from (
    select f.hash, (array_agg(e.id order by e.server_seq))[1:5] as ids
    from public.events e
    cross join lateral public._event_files(e.type, e.payload) f
    where e.org_id = p_org and e.stream_id = p_stream
      and e.type in ('v1.RecordingAdded', 'v1.CardCleanUpSet', 'v1.ResponseRecorded', 'v1.ReviewRecorded', 'v1.RequestMade', 'v2.RequestMade',
                     'v1.DepartureRecorded', 'v1.NoteAdded', 'v1.KeyTermAdjusted', 'v1.KeyTermAudioRenderingAdded', 'v1.KeyTermLinkNoted',
                     'v1.KeyTermRowNoted', 'v1.MaterialFieldSet')
      and f.hash = any (p_hashes)
    group by f.hash
  ) n
  cross join lateral unnest(n.ids) with ordinality i(id, nth)
  order by n.hash, i.nth;
$$;

revoke all on function public.backup_file_events(text, text, text[]) from public, anon, authenticated;
grant execute on function public.backup_file_events(text, text, text[]) to service_role;

-- ---- 2. a part of an upload, recorded
--
-- The Worker (apps/web/worker/backups.ts) read the list, added the part and
-- wrote it back where the list was still the one it read, which put the whole
-- list in the request's address. Parts are now 5 MiB, not 50, so a big backup
-- has hundreds, too long for one. Here the row's own lock keeps two parts that
-- arrive together from losing each other. Null once it takes no more parts.
create or replace function public.backup_add_part(p_id uuid, p_part jsonb)
returns setof public.backup_uploads language sql security definer set search_path = '' as $$
  update public.backup_uploads u
     set parts = (
       select jsonb_agg(x.part order by (x.part->>'partNumber')::int)
         from (select e.part from jsonb_array_elements(u.parts) e(part) where e.part->'partNumber' <> p_part->'partNumber'
               union all select p_part) x)
   where u.id = p_id and u.status = 'uploading'
  returning u.*;
$$;

revoke all on function public.backup_add_part(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.backup_add_part(uuid, jsonb) to service_role;

-- ---- 3. which file an upload is of
--
-- A kept folder packed twice is one backup id, and an update can leave its
-- size as it was, so the size alone took the second for the first. The hash
-- of the first bytes the browser or phone sends, which name the folder's
-- update, tells them apart. Null for an upload begun before this.
alter table public.backup_uploads add column if not exists head_sha256 text check (head_sha256 ~ '^[0-9a-f]{64}$');
