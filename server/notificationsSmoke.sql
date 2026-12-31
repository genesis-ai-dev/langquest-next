-- Inbox rows: an organization's (no language) and a language's are
-- reconciled apart, and the daily purge deletes only rows that stayed
-- inactive for 30 days (decisions.md 68, performance-audit-app.md V3).
-- Repeatable; every write rolls back.
\set ON_ERROR_STOP on
begin;
select public.reconcile_notifications('nsmoke-org', 'L1',
  '[{"id":"ns-l1","profile_id":"ns-p","kind":"review","title":"One"},{"id":"ns-l1b","profile_id":"ns-p","kind":"review","title":"One b"}]');
select public.reconcile_notifications('nsmoke-org', 'L2',
  '[{"id":"ns-l2","profile_id":"ns-p","kind":"review","title":"Two"}]');
select public.reconcile_notifications('nsmoke-org', null,
  '[{"id":"ns-org","profile_id":"ns-p","kind":"join_request","title":"Org"}]');

-- A pass for L1 that drops one row removes only that row.
select public.reconcile_notifications('nsmoke-org', 'L1',
  '[{"id":"ns-l1","profile_id":"ns-p","kind":"review","title":"One"}]');
do $$ begin
  if (select active from public.notifications where id = 'ns-l1b') then raise exception 'language pass kept a removed row'; end if;
  if not (select active from public.notifications where id = 'ns-l1') then raise exception 'language pass removed a kept row'; end if;
  if not (select active from public.notifications where id in ('ns-l2') ) then raise exception 'language pass touched another language'; end if;
  if not (select active from public.notifications where id = 'ns-org') then raise exception 'language pass touched an organization row'; end if;
end $$;

-- An empty pass for the organization removes only its own rows.
select public.reconcile_notifications('nsmoke-org', null, '[]');
do $$ begin
  if (select active from public.notifications where id = 'ns-org') then raise exception 'organization pass kept a removed row'; end if;
  if not (select active from public.notifications where id = 'ns-l1') or not (select active from public.notifications where id = 'ns-l2') then
    raise exception 'organization pass touched a language row';
  end if;
end $$;

-- A changed pass moves the cursor and the change time; an unchanged one does not.
do $$ declare s bigint; begin
  select seq into s from public.notifications where id = 'ns-l2';
  perform public.reconcile_notifications('nsmoke-org', 'L2', '[{"id":"ns-l2","profile_id":"ns-p","kind":"review","title":"Two"}]');
  if (select seq from public.notifications where id = 'ns-l2') <> s then raise exception 'unchanged pass advanced the cursor'; end if;
  perform public.reconcile_notifications('nsmoke-org', 'L2', '[{"id":"ns-l2","profile_id":"ns-p","kind":"review","title":"Two, renamed"}]');
  if (select seq from public.notifications where id = 'ns-l2') <= s then raise exception 'changed row did not advance the cursor'; end if;
end $$;

-- An unchanged pass writes nothing: it takes no lock on a row (xmax, which a lock sets) and no number for one.
select public.reconcile_notifications('nsmoke-org', 'L4',
  '[{"id":"ns-l4a","profile_id":"ns-p","kind":"review","title":"A"},{"id":"ns-l4b","profile_id":"ns-p","kind":"review","title":"B"}]');
do $$ declare numbered bigint; begin
  select last_value into numbered from public.notifications_seq_seq;
  perform public.reconcile_notifications('nsmoke-org', 'L4',
    '[{"id":"ns-l4a","profile_id":"ns-p","kind":"review","title":"A"},{"id":"ns-l4b","profile_id":"ns-p","kind":"review","title":"B"}]');
  if exists (select 1 from public.notifications where id like 'ns-l4%' and xmax::text <> '0') then raise exception 'an unchanged pass locked its rows'; end if;
  if (select last_value from public.notifications_seq_seq) <> numbered then raise exception 'an unchanged pass took numbers'; end if;
  -- A row that went away comes back.
  perform public.reconcile_notifications('nsmoke-org', 'L4', '[{"id":"ns-l4a","profile_id":"ns-p","kind":"review","title":"A"}]');
  perform public.reconcile_notifications('nsmoke-org', 'L4',
    '[{"id":"ns-l4a","profile_id":"ns-p","kind":"review","title":"A"},{"id":"ns-l4b","profile_id":"ns-p","kind":"review","title":"B"}]');
  if not (select active from public.notifications where id = 'ns-l4b') then raise exception 'a row that came back stayed off'; end if;
end $$;

-- The purge: inactive for 30 days goes, unless a push receipt still points at it.
select public.reconcile_notifications('nsmoke-org', 'L1', '[]');
select public.reconcile_notifications('nsmoke-org', 'L3',
  '[{"id":"ns-l3","profile_id":"ns-p","kind":"review","title":"Three"}]');
select public.reconcile_notifications('nsmoke-org', 'L3', '[]');
insert into public.push_receipts (ticket_id, token, notification_id) values ('ns-ticket', 'ns-token', 'ns-l3');
update public.notifications set changed_at = now() - interval '40 days' where id in ('ns-l1', 'ns-l3');
update public.notifications set changed_at = now() - interval '5 days' where id = 'ns-org';
do $$ begin
  execute (select command from cron.job where jobname = 'langquest-purge-notifications');
  if exists (select 1 from public.notifications where id = 'ns-l1') then raise exception 'old inactive row was not purged'; end if;
  if not exists (select 1 from public.notifications where id = 'ns-l3') then raise exception 'row with a waiting receipt was purged'; end if;
  if not exists (select 1 from public.notifications where id = 'ns-org') then raise exception 'recently inactive row was purged'; end if;
  if not exists (select 1 from public.notifications where id = 'ns-l2' and active) then raise exception 'active row was purged'; end if;
end $$;
-- Push delivery tries a row ten times, each try held off twice as long as the
-- last, and asks for a receipt until it is read or a day old.
insert into public.push_tokens (token, profile_id) values ('ns-phone', 'ns-push');
insert into public.notifications (id, profile_id, org_id, kind, title) values ('ns-try', 'ns-push', 'nsmoke-org', 'x', 't');
do $$
declare n record; waits int[] := '{}';
begin
  for i in 1..10 loop
    update public.notifications set push_lease_until = null where id = 'ns-try';
    if not exists (select 1 from public.claim_notification_pushes() c where c.id = 'ns-try') then raise exception 'try % was not claimed', i; end if;
    perform public.record_notification_pushes('[{"id": "ns-try", "error": "ticket_error"}]');
    select * into n from public.notifications where id = 'ns-try';
    waits := waits || round(extract(epoch from n.push_lease_until - now()) / 60)::int;
  end loop;
  if waits <> '{5,10,20,40,80,160,320,360,360,360}' then raise exception 'waits between tries: %', waits; end if;
  update public.notifications set push_lease_until = null where id = 'ns-try';
  if exists (select 1 from public.claim_notification_pushes() c where c.id = 'ns-try') then raise exception 'an eleventh try was claimed'; end if;
end $$;

-- Nothing else in this database is waiting, so what follows is this file's alone.
update public.notifications set active = false where id <> 'ns-try' and active and pushed_at is null;
delete from public.push_receipts;
do $$ begin
  if public.push_work_waiting() then raise exception 'a notification past its last try counts as work'; end if;
  insert into public.push_receipts (ticket_id, token, notification_id, created_at) values ('ns-unread', 'ns-phone', 'ns-try', now() - interval '20 minutes');
  if not public.push_work_waiting() then raise exception 'a receipt to read does not count as work'; end if;
  update public.push_receipts set read_at = now() where ticket_id = 'ns-unread';
  if public.push_work_waiting() then raise exception 'a receipt that was read counts as work'; end if;
  update public.push_receipts set read_at = null, created_at = now() - interval '25 hours' where ticket_id = 'ns-unread';
  if public.push_work_waiting() then raise exception 'a receipt Expo no longer keeps counts as work'; end if;
  update public.push_receipts set created_at = now() - interval '3 days' where ticket_id = 'ns-unread';
  execute (select command from cron.job where jobname = 'langquest-purge-notifications');
  if exists (select 1 from public.push_receipts where ticket_id = 'ns-unread') then raise exception 'an old receipt was not purged'; end if;
  if (diag.ops_push()->>'pending')::int <> 0 then raise exception 'ops_push counts a notification past its last try: %', diag.ops_push(); end if;
end $$;

-- Each phone's alerts come in the app's language there: only its own person says it, and it goes with them.
do $$
declare
  phone constant text := 'ExponentPushToken[ns-language]';
  kept text;
begin
  perform set_config('request.jwt.claim.sub', 'ns-lang-a', true);
  perform public.register_push_token(phone);
  perform public.set_push_language(phone, 'zh-Hans');
  perform public.register_push_token(phone);
  select ui_language into kept from public.push_tokens where token = phone;
  if kept is distinct from 'zh-Hans' then raise exception 'the same person registering again lost the language: %', kept; end if;

  perform set_config('request.jwt.claim.sub', 'ns-lang-b', true);
  perform public.set_push_language(phone, 'fr');
  select ui_language into kept from public.push_tokens where token = phone;
  if kept is distinct from 'zh-Hans' then raise exception 'someone else set a phone''s language: %', kept; end if;
  perform public.register_push_token(phone);
  select ui_language into kept from public.push_tokens where token = phone;
  if kept is not null then raise exception 'a phone handed on kept the last person''s language: %', kept; end if;

  perform public.set_push_language(phone, 'fr');
  perform public.set_push_language(phone, 'not a language');
  select ui_language into kept from public.push_tokens where token = phone;
  if kept is not null then raise exception 'kept as a language: %', kept; end if;
  perform public.unregister_push_token(phone);
  if exists (select 1 from public.push_tokens where token = phone) then raise exception 'the phone stayed after its person turned notifications off'; end if;
  if has_function_privilege('anon', 'public.set_push_language(text, text)', 'execute') then raise exception 'anyone may set a phone''s language'; end if;
end $$;

-- A phone gets what comes after its person turned notifications on, never the backlog.
-- Rows are named for when they were made. A day's worth is made with no phone registered.
create function pg_temp.due() returns text language sql as $$
  select coalesce(string_agg(c.id, ' ' order by c.id), '') from public.claim_notification_pushes() c where c.profile_id like 'ns-new-%'
$$;
create function pg_temp.made(p_id text, p_profile text, p_ago interval) returns void language sql as $$
  insert into public.notifications (id, profile_id, org_id, kind, title, created_at) values (p_id, p_profile, 'nsmoke-org', 'x', 't', now() - p_ago)
$$;
create function pg_temp.on_phone(p_phone text, p_profile text, p_ago interval) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', p_profile, true);
  perform public.register_push_token('ExponentPushToken[' || p_phone || ']');
  -- Every now() in this transaction is one moment: a phone registered earlier is put there.
  if p_ago > interval '0' then
    update public.push_tokens set registered_at = now() - p_ago where token = 'ExponentPushToken[' || p_phone || ']';
  end if;
end $$;
do $$ declare sent text; begin
  for i in 1..24 loop perform pg_temp.made('ns-old-' || i, 'ns-new-a', i * interval '1 hour'); end loop;
  if pg_temp.due() <> '' then raise exception 'pushed to someone with no phone'; end if;

  perform pg_temp.on_phone('first', 'ns-new-a', '0');
  sent := pg_temp.due();
  if sent <> '' then raise exception 'a first phone was sent the backlog: %', sent; end if;
  if public.push_work_waiting() then raise exception 'a backlog nothing will push counts as work'; end if;
  if (diag.ops_push()->>'pending')::int <> 0 or (diag.ops_push()->>'inboxOnly')::int < 24 then raise exception 'ops_push: %', diag.ops_push(); end if;
  if diag.inbox_health('nsmoke-org')->>'oldestPendingWithTokenAgeS' is not null then raise exception 'inbox_health: %', diag.inbox_health('nsmoke-org'); end if;

  perform pg_temp.made('ns-now', 'ns-new-a', '0');
  if not public.push_work_waiting() then raise exception 'a new notification does not count as work'; end if;
  if pg_temp.due() <> 'ns-now' then raise exception 'a new notification was not pushed'; end if;

  -- The same phone saying so again, or a second one, takes nothing back: this was made since the first registered.
  perform pg_temp.on_phone('first', 'ns-new-a', '30 minutes');
  perform pg_temp.made('ns-recent', 'ns-new-a', '10 minutes');
  perform pg_temp.on_phone('first', 'ns-new-a', '0');
  perform pg_temp.on_phone('second', 'ns-new-a', '0');
  if pg_temp.due() <> 'ns-recent' then raise exception 'registering again dropped a notification'; end if;

  -- A shared phone handed to someone else starts over for them, however long it was the other's.
  perform pg_temp.made('ns-theirs', 'ns-new-b', '10 minutes');
  perform pg_temp.on_phone('first', 'ns-new-b', '0');
  if pg_temp.due() <> '' then raise exception 'a phone handed over was sent its new person''s backlog'; end if;

  -- Off for a while and on again: what was made meanwhile stays in the Inbox.
  perform public.unregister_push_token('ExponentPushToken[first]');
  perform pg_temp.made('ns-meanwhile', 'ns-new-b', '5 minutes');
  perform pg_temp.on_phone('first', 'ns-new-b', '0');
  if pg_temp.due() <> '' then raise exception 'turning notifications on again sent what was missed'; end if;
end $$;
select 'notifications smoke passed' as result;
rollback;
