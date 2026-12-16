-- A phone is pushed what comes after notifications were turned on, not what
-- was already there (decisions.md 68, amended 2026-12-11).
--
-- A notification for someone with no phone registered is never pushed, and
-- stayed unpushed, so the first phone they turned notifications on with got
-- every one of them at once: one push each, however old, 100 a minute. So
-- did a phone that turned them on again after a while off, as signing out
-- leaves it. They were in the Inbox all along, in the app they had open.
--
-- 1. push_tokens says since when a phone has been this person's.
-- 2. Only a notification made since the first of the person's phones
--    registered is pushed. A second phone changes nothing: what the first
--    was told is not told again, and what it has not been told yet still
--    goes to both.

alter table public.push_tokens add column if not exists registered_at timestamptz not null default now();
-- The phones already registered: the last time they said so is the closest known.
update public.push_tokens set registered_at = updated_at;

create or replace function public.register_push_token(p_token text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if public.caller_id() is null then raise exception 'sign in required' using errcode='42501'; end if;
  if p_token !~ '^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]+\]$' or length(p_token)>200 then
    raise exception 'invalid push token' using errcode='22023';
  end if;
  insert into public.push_tokens(token,profile_id) values(p_token,public.caller_id())
    on conflict(token) do update set profile_id=excluded.profile_id,updated_at=now(),
      -- A shared phone starts over for the person it is handed to; the same person saying so again does not.
      registered_at=case when push_tokens.profile_id=excluded.profile_id then push_tokens.registered_at else now() end;
end $$;

-- Everyone with a phone to push to, and since when.
create or replace function public._push_people() returns table (profile_id text, since timestamptz)
language sql stable set search_path = '' as $$
  select t.profile_id, min(t.registered_at) from public.push_tokens t group by 1
$$;
revoke all on function public._push_people() from public, anon, authenticated;

-- A claim reads each person's notifications from that moment on, through this, and never walks past the older ones.
create index if not exists notifications_push_since
  on public.notifications (profile_id, created_at) where pushed_at is null and active;
drop index if exists public.notifications_push_person;

-- What push delivery could send now. One person after another (`offset 0` keeps the planner to it): left to itself, it
-- walked every unpushed notification in order and looked each one's person up.
create or replace function public._push_due() returns table (id text, seq bigint)
language sql stable set search_path = '' as $$
  select x.id, x.seq from public._push_people() p cross join lateral (
    select n.id, n.seq from public.notifications n
    where n.profile_id = p.profile_id and n.created_at >= p.since and n.active and n.pushed_at is null
      and n.push_attempts < public._push_tries() and (n.push_lease_until is null or n.push_lease_until < now())
    offset 0
  ) x
$$;
revoke all on function public._push_due() from public, anon, authenticated;

create or replace function public.claim_notification_pushes()
returns setof public.notifications language sql security definer set search_path = '' as $$
  update public.notifications n set push_lease_until = now() + interval '5 minutes'
  where id in (select x.id from public.notifications x
    where x.id in (select d.id from public._push_due() d order by d.seq limit 100)
      -- Asked again of the row once it is locked: another pass may have pushed it meanwhile.
      and x.active and x.pushed_at is null and (x.push_lease_until is null or x.push_lease_until < now())
    for update of x skip locked)
  returning n.*;
$$;

-- The same two things deliverPushes looks for.
create or replace function public.push_work_waiting() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public._push_due()) or exists (
    select 1 from public.push_receipts r
    where r.read_at is null and r.created_at < now() - interval '15 minutes' and r.created_at > now() - interval '1 day'
  );
$$;

-- What nothing will push is Inbox-only: its person has no phone, had none when it was made, or it is past its last try.
create or replace function diag.ops_push() returns jsonb
language sql stable security definer set search_path = '' as $$
  with waiting as (
    select n.created_at, n.push_attempts < public._push_tries() and coalesce(n.created_at >= p.since, false) as reachable
    from public.notifications n left join public._push_people() p on p.profile_id = n.profile_id
    where n.active and n.pushed_at is null
  )
  select jsonb_build_object(
    'pending', (select count(*) from waiting where reachable),
    'oldestPendingAt', (select to_jsonb(min(created_at)) from waiting where reachable),
    'inboxOnly', (select count(*) from waiting where not reachable),
    'errors24h', coalesce((select jsonb_agg(jsonb_build_object('code', x.code, 'n', x.n) order by x.code)
      from (select case when diag.is_code(n.push_last_error) then n.push_last_error else 'other' end as code, count(*) as n
            from public.notifications n
            where n.push_last_error is not null and coalesce(n.push_lease_until, n.created_at) > now() - interval '1 day'
            group by 1) x), '[]'::jsonb),
    'tokens', (select count(*) from public.push_tokens),
    'membersWithoutToken', (select count(distinct m.profile_id) from public.org_memberships m
        where not m.removed and not exists (select 1 from public.push_tokens t where t.profile_id = m.profile_id))
  )
$$;

-- As in 20261016010000_diag_jobs.sql, but a row counts as waiting on a phone (`oldestPendingWithTokenAgeS`) only if
-- push delivery would send it, and `inboxOnly` counts the rest.
create or replace function diag.inbox_health(p_org text)
returns jsonb
language sql stable security definer set search_path = public, pg_catalog as $$
  with pending as (
    select n.language_id, n.created_at, n.push_attempts, n.push_last_error, n.push_lease_until,
           p.profile_id is not null as has_token,
           n.push_attempts < public._push_tries() and coalesce(n.created_at >= p.since, false) as reachable
    from public.notifications n left join public._push_people() p on p.profile_id = n.profile_id
    where n.org_id = p_org and n.active and n.pushed_at is null
  ),
  people as (
    select distinct m.profile_id from public.org_memberships m where m.org_id = p_org and not m.removed
  )
  select jsonb_build_object(
    'active', (select count(*) from public.notifications n where n.org_id = p_org and n.active),
    'pushed24h', (select count(*) from public.notifications n where n.org_id = p_org and n.pushed_at > now() - interval '1 day'),
    'pending', (select count(*) from pending),
    'pendingNoToken', (select count(*) from pending where not has_token),
    'inboxOnly', (select count(*) from pending where not reachable),
    'leased', (select count(*) from pending where push_lease_until > now()),
    'oldestPendingAt', (select min(created_at) from pending),
    'oldestPendingAgeS', (select round(extract(epoch from now() - min(created_at))) from pending),
    'oldestPendingWithTokenAgeS', (select round(extract(epoch from now() - min(created_at))) from pending where reachable),
    'pendingByLanguage', (
      select coalesce(jsonb_object_agg(k, c), '{}'::jsonb) from (
        select coalesce(language_id, '_org') as k, count(*) as c from pending group by 1
      ) x
    ),
    'attempts', (
      select coalesce(jsonb_object_agg(b, c), '{}'::jsonb) from (
        select case when push_attempts <= 2 then push_attempts::text when push_attempts <= 5 then '3-5'
                    when push_attempts <= 20 then '6-20' else '21+' end as b, count(*) as c
        from pending group by 1
      ) x
    ),
    'lastErrors', (
      select coalesce(jsonb_object_agg(e, c), '{}'::jsonb) from (
        select push_last_error as e, count(*) as c from pending where push_last_error is not null group by 1
      ) x
    ),
    'members', (select count(*) from people),
    'membersNoToken', (select count(*) from people p where not exists (select 1 from public.push_tokens t where t.profile_id = p.profile_id))
  )
$$;
