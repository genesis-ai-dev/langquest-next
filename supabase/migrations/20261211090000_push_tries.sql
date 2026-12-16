-- Push delivery tries a notification at most ten times, and only on the
-- phones that have not had it (decisions.md 68, amended 2026-12-11).
--
-- One notification goes to each of a person's phones. When one of them
-- refused it, the whole row stayed unpushed, so five minutes later every
-- phone got it again, for as long as that one refused. And a push whose
-- receipt Expo never gave kept push_work_waiting() true for good, which
-- called the function every minute.
--
-- 1. A receipt that has been read stays, marked `read_at`, so a later try
--    knows which phones Expo took the push for (server/pushDelivery.ts). The
--    daily purge drops receipts after two days, longer than the tries last.
-- 2. A failed try waits twice as long as the one before, from five minutes
--    to six hours, and the tenth is the last: about a day. The notification
--    then waits in the Inbox, as one for a person with no phone does.
--    A receipt that says the send failed after all counts as a try too.
-- 3. A receipt is asked for until it is a day old, which is as long as Expo
--    keeps one.

alter table public.push_receipts add column if not exists read_at timestamptz;

-- The most times one notification is sent.
create or replace function public._push_tries() returns int
language sql immutable set search_path = '' as $$ select 10 $$;
revoke all on function public._push_tries() from public, anon, authenticated;

create or replace function public.claim_notification_pushes()
returns setof public.notifications language sql security definer set search_path = '' as $$
  update public.notifications n set push_lease_until = now() + interval '5 minutes'
  where id in (select x.id from public.notifications x
    where x.active and x.pushed_at is null and x.push_attempts < public._push_tries()
      and x.profile_id in (select t.profile_id from public.push_tokens t)
      and (x.push_lease_until is null or x.push_lease_until < now())
    order by x.seq limit 100 for update of x skip locked)
  returning n.*;
$$;

-- The same two things deliverPushes looks for.
create or replace function public.push_work_waiting() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.notifications x
    where x.active and x.pushed_at is null and x.push_attempts < public._push_tries()
      and x.profile_id in (select t.profile_id from public.push_tokens t)
      and (x.push_lease_until is null or x.push_lease_until < now())
  ) or exists (
    select 1 from public.push_receipts r
    where r.read_at is null and r.created_at < now() - interval '15 minutes' and r.created_at > now() - interval '1 day'
  );
$$;

-- What one push delivery pass did: `[{id, error}]`, error null when every
-- phone has it (pushed, lease released) or a code (the try counted, and the
-- next one held off for longer each time). A `receipt_error` is Expo saying
-- later that a send it accepted failed: the row goes back to pending.
-- Returns the rows changed.
create or replace function public.record_notification_pushes(p_results jsonb)
returns int language sql security definer set search_path = '' as $$
  with r as (
    select x->>'id' as id, nullif(x->>'error', '') as error
    from jsonb_array_elements(case when jsonb_typeof(p_results) = 'array' then p_results else '[]'::jsonb end) x
  ),
  changed as (
    update public.notifications n set
      pushed_at = case when r.error is null then now() when r.error = 'receipt_error' then null else n.pushed_at end,
      push_lease_until = case when r.error is null then null
        else now() + least(interval '5 minutes' * power(2, least(n.push_attempts, 10)), interval '6 hours') end,
      push_attempts = n.push_attempts + 1,
      push_last_error = r.error
    from r
    where n.id = r.id and (r.error is null or r.error in
      ('no_token', 'http_4xx', 'http_5xx', 'timeout', 'unreachable', 'ticket_error', 'receipt_error'))
    returning 1
  )
  select count(*)::int from changed
$$;

-- A notification past its last try is Inbox-only too: nothing will push it,
-- so counting it as waiting would raise a problem that never clears.
create or replace function diag.ops_push() returns jsonb
language sql stable security definer set search_path = '' as $$
  with waiting as (
    select n.created_at, n.push_attempts < public._push_tries()
      and exists (select 1 from public.push_tokens t where t.profile_id = n.profile_id) as reachable
    from public.notifications n where n.active and n.pushed_at is null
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

do $$
begin
  perform cron.unschedule(j.jobid) from cron.job j where j.jobname = 'langquest-purge-notifications';
  perform cron.schedule('langquest-purge-notifications', '17 3 * * *', $job$
    delete from public.push_receipts where created_at < now() - interval '2 days';
    delete from public.notifications n
    where not n.active and n.changed_at < now() - interval '30 days'
      and not exists (select 1 from public.push_receipts r where r.notification_id = n.id);
  $job$);
end $$;
