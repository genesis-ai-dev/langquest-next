-- Backups (docs/backups.md, docs/backup-files-plan.md): a phone saves its
-- unsent work to a file, sealed for the server and for the person's password,
-- and the web app takes one in when a phone is lost or taken.
--
-- 1. A fourth feature staff turn on one organization at a time, `backup`
--    (decision 220's way, granted with `npm run org-feature`). A phone learns
--    of it from get_user_state's `orgFeatures`, which lists every feature on.
--    It makes no key: where nearby is off, a backup's work goes unsigned.
-- 2. `backup_uploads`: one row per part of a backup file someone uploads
--    through the web app, kept as a private row, never an event (decision 48's
--    pattern), as `org_exports` is. The Worker writes it with the service role
--    after checking the uploader; the job `backup_open` claims the oldest
--    queued one, opens it with the server's backup key and delivers it.
-- 3. `backup_append_events`: a backup's unsigned events, appended only as
--    their own author's push. The job calls it only for an upload whose
--    uploader is that author: anyone can seal a file for the server, since its
--    key is public, so an unsigned event proves nothing about who wrote it.
--    Signed work goes through relay_append_events, as Share nearby's does.

-- ---- 1. the feature -------------------------------------------------------------------

alter table public.org_features drop constraint org_features_feature_check;
alter table public.org_features add constraint org_features_feature_check
  check (feature in ('nearby', 'nearby_join', 'nearby_open', 'backup'));

-- May this person upload a backup: a live member, not suspended, of one of the
-- organizations the file names, where staff turned backups on.
create or replace function public.backup_may_upload(p_profile text, p_org_ids text[])
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(cardinality(p_org_ids), 0) between 1 and 64
     and not exists (select 1 from auth.users u
                     where u.id::text = p_profile and u.banned_until is not null and u.banned_until > now())
     and exists (select 1 from public.org_memberships m
                 where m.profile_id = p_profile and m.org_id = any (p_org_ids) and not m.removed
                   and public._org_feature_on(m.org_id, 'backup'));
$$;

-- ---- 2. uploads -----------------------------------------------------------------------

create table if not exists public.backup_uploads (
  id uuid primary key default gen_random_uuid(),
  -- The file's own id (its header's `id`) and which part this is.
  backup_id text not null check (backup_id ~ '^[0-9a-f]{32}$'),
  part int not null check (part between 1 and 10000),
  uploaded_by text not null,
  -- The organizations its header names, ids only.
  org_ids text[] not null check (cardinality(org_ids) between 1 and 64),
  size_bytes bigint not null check (size_bytes > 0),
  -- R2's multipart upload, and the parts it holds so far ({partNumber, etag}), so an upload resumes.
  upload_id text,
  parts jsonb not null default '[]',
  status text not null default 'uploading' check (status in ('uploading', 'queued', 'opening', 'done', 'failed', 'expired')),
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  expires_at timestamptz not null default now() + interval '7 days',
  -- What was delivered, per author and language: counts and fixed words, never content.
  result jsonb,
  -- A fixed code, never a message.
  error text,
  unique (uploaded_by, backup_id, part)
);

create index if not exists backup_uploads_queue on public.backup_uploads (created_at) where status in ('queued', 'opening');
create index if not exists backup_uploads_expiry on public.backup_uploads (expires_at) where status <> 'expired';

alter table public.backup_uploads enable row level security;
revoke all on public.backup_uploads from public, anon, authenticated;
grant select, insert, update on public.backup_uploads to service_role;

-- ---- 3. unsigned events, as their author's push -------------------------------------

-- What append_events answers for each event, as its author's push: the author
-- exactly as the job checked them against the upload's uploader, so actorId
-- must match it as in a push. A suspended author is refused each event, as the
-- relay refuses one.
create or replace function public.backup_append_events(p_author text, p_events jsonb, p_client_version int default 0)
returns table (id text, accepted boolean, server_seq bigint, reason text)
language plpgsql security definer set search_path = '' as $$
declare
  v_claims text;
  v_author uuid;
  v_banned boolean;
  r record;
begin
  if public.caller_id() is not null then raise exception 'service role only' using errcode = '42501'; end if;
  if jsonb_typeof(p_events) is distinct from 'array' then
    raise exception 'p_events must be a jsonb array' using errcode = '22023';
  end if;
  if jsonb_array_length(p_events) > 500 then
    raise exception 'batch too large: % events (max 500)', jsonb_array_length(p_events) using errcode = '22023';
  end if;
  if p_author ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then v_author := p_author::uuid; end if;
  select u.banned_until is not null and u.banned_until > now() into v_banned from auth.users u where u.id = v_author;
  if v_author is null or v_banned is null or v_banned then
    return query select e->>'id', false, null::bigint,
                        case when v_banned then format('may not emit %s: its author is suspended', e->>'type') else 'not a member' end
                 from jsonb_array_elements(p_events) e;
    return;
  end if;
  v_claims := current_setting('request.jwt.claims', true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_author)::text, true);
  for r in select * from public.append_events(p_events, p_client_version) loop
    id := r.id; accepted := r.accepted; server_seq := r.server_seq; reason := r.reason;
    return next;
  end loop;
  perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
end $$;

-- ---- grants ---------------------------------------------------------------------------

revoke all on function public.backup_may_upload(text, text[]) from public, anon, authenticated;
revoke all on function public.backup_append_events(text, jsonb, int) from public, anon, authenticated;
grant execute on function public.backup_may_upload(text, text[]) to service_role;
grant execute on function public.backup_append_events(text, jsonb, int) to service_role;

-- The job: started when someone uploads a backup.
insert into diag.job_schedule (job, every, slack, runs_on) values
  ('backup_open', null, interval '0', 'Cloudflare container behind the app Worker (someone uploads a backup)')
on conflict (job) do update set every = excluded.every, slack = excluded.slack, runs_on = excluded.runs_on;
