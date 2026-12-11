-- A pass over a language left most of its Inbox rows as they were, and
-- still wrote to every one (decisions.md 68, amended 2026-12-11).
--
-- The pass sends every row a language has: rows from reviews and answers stay
-- active, so an old language sends tens of thousands, up to twelve times an
-- hour. `insert ... on conflict (id) do update ... where <changed>` locks
-- each row it meets, changed or not, and a lock is a write to the table and
-- to the log; it also takes a number from `seq` for each. So a row that is
-- there already, active and worded the same, is now left out of the insert.
--
-- The conflict clause stays for what it was for: a row that went away and
-- came back, and one worded differently. Two passes over the same rows take
-- turns, since one that looked before the other was done could leave a row
-- out that the other was about to turn off.
create or replace function public.reconcile_notifications(p_org text, p_language text, p_rows jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  keep text[];
begin
  perform pg_advisory_xact_lock(hashtext('inbox-rows:' || p_org || ':' || coalesce(p_language, '')));
  select coalesce(array_agg(r->>'id'), '{}') into keep
    from jsonb_array_elements(p_rows) r where r->>'id' is not null;
  if p_language is null then
    update public.notifications n set active = false, seq = default, changed_at = now()
      where n.org_id = p_org and n.language_id is null and n.active
        and not exists (select 1 from unnest(keep) k where k = n.id);
  else
    update public.notifications n set active = false, seq = default, changed_at = now()
      where n.org_id = p_org and n.language_id = p_language and n.active
        and not exists (select 1 from unnest(keep) k where k = n.id);
  end if;
  insert into public.notifications (id, profile_id, org_id, language_id, kind, title, task_id, unit_id)
    select r->>'id', r->>'profile_id', p_org, p_language, r->>'kind', r->>'title', r->>'task_id', r->>'unit_id'
    from jsonb_array_elements(p_rows) r
    where not exists (select 1 from public.notifications n
      where n.id = r->>'id' and n.active and n.title = r->>'title')
    on conflict (id) do update set active = true, title = excluded.title, seq = default, changed_at = now()
      where not notifications.active or notifications.title <> excluded.title;
end $$;
