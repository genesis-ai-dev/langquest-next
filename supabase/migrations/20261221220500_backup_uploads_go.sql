-- Backup uploads go after their week, and with the account (docs/backups.md "Through the web app").
--
-- 1. The Worker deletes a row of `backup_uploads` once its upload is past its date and the file is
--    gone, as docs/backups.md already said ("the row after 7 days"): expiry only marked it expired.
--    The service role holds delete already (Supabase's default privileges); said here so the
--    table's grants name it.
-- 2. The index of what is due covers expired rows too: a row whose file did not go stays expired
--    until the next pass deletes the file and the row.
-- 3. _delete_account, restated whole from 20261112050000_nearby_join.sql's; the only change dates
--    the account's uploads now, so the Worker's ten-minute tick deletes their files and rows. Its
--    grants are said again at the end.

-- ---- 1. the Worker may delete a row ----------------------------------------------------

grant delete on public.backup_uploads to service_role;

-- ---- 2. what is due ----------------------------------------------------------------------

drop index if exists public.backup_uploads_expiry;
create index if not exists backup_uploads_expiry on public.backup_uploads (expires_at) where status <> 'opening';

-- ---- 3. account deletion -----------------------------------------------------------------

create or replace function public._delete_account(p_actor text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_email text;
  m record;
begin
  if p_actor is null or p_actor = '' then raise exception 'no account' using errcode = '22023'; end if;
  select u.email into v_email from auth.users u where u.id::text = p_actor;

  for m in select om.org_id, om.scope_key, om.scope_level, om.language_id
             from public.org_memberships om
            where om.profile_id = p_actor and not om.removed loop
    perform public._append_event_as('accountdeleted:' || p_actor || ':' || m.scope_key,
      m.org_id, '_org', 'v1.MemberRemoved', 'service', 'server',
      jsonb_build_object('profileId', p_actor, 'scope', jsonb_strip_nulls(jsonb_build_object(
        'level', m.scope_level, 'languageId', m.language_id))));
  end loop;

  delete from public.push_receipts r using public.push_tokens t
    where r.token = t.token and t.profile_id = p_actor;
  delete from public.push_tokens where profile_id = p_actor;
  delete from public.notifications where profile_id = p_actor;
  delete from public.join_requests where profile_id = p_actor;
  delete from public.profiles where id = p_actor;
  if v_email is not null then
    update public.invites set email = null where lower(email) = lower(v_email);
  end if;
  delete from diag.records where delivered_by = p_actor;
  delete from diag.installs where profile_id = p_actor;
  -- Feedback they sent, with its screenshots, voice notes and the name and email they shared.
  delete from diag.feedback where profile_id = p_actor;
  update storage.objects set owner = null, owner_id = null where owner_id = p_actor;
  delete from public.user_blocks where blocker_id = p_actor or blocked_id = p_actor;
  update public.content_reports set reporter_id = null where reporter_id = p_actor;
  -- What the v2 import knows of this account: what Welcome back listed, and a link from a v2 person to it, turned off so the import
  -- names the v2 person again rather than an account that is gone.
  delete from v2_import.arrivals where profile_id = p_actor;
  update v2_import.people_links set active = false, email = null, confirmed_at = now() where next_id = p_actor;
  if v_email is not null then delete from v2_import.sign_in_failures where email = lower(v_email); end if;

  -- Backups they uploaded through the web app: dated now, so the Worker's ten-minute tick deletes each file, then
  -- its row (apps/web/worker/backups.ts). A row being opened goes once the job settles it. The row names who
  -- uploaded and whose work it held, and the file can be a whole team's unsent work.
  update public.backup_uploads set expires_at = now() where uploaded_by = p_actor and expires_at > now();

  -- The bare id, so a chain cannot make this account again (docs/nearby-sync-plan.md 14.1).
  insert into public.deleted_profile_ids (profile_id) values (left(p_actor, 100)) on conflict do nothing;
  delete from auth.users where id::text = p_actor;

  insert into diag.job_runs (job, started_at, ms, outcome, n) values ('account_delete', now(), 0, 'ok', '{}');
end $$;

revoke all on function public._delete_account(text) from public, anon, authenticated;
grant execute on function public._delete_account(text) to service_role;
