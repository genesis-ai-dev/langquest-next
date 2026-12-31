-- A copy of each report and each email to contact@langquest.org, by email, to the addresses staff list on the ops
-- dashboard (docs/decisions/2026-12-18-reports-and-contact-emails-go-by-email-to-a-list.md).
--
-- Caleb Koster, 2026-12-18: "include a section in user feedback so users can add email addresses to a growing list
-- for in-app feedback and emails to be automatically forwarded to".
--
-- 1. ops.forward_addresses is the list: each address, who added it and when. Staff add and remove addresses on the
--    User reports page (the app Worker's OpsActions, ops_forward_address()). At most 20.
-- 2. diag.feedback (help mode's problems and ideas) and ops.contact_emails each get four columns that say where the
--    copy is: claimed by a send (forward_claim), how many sends tried it, when it went (forwarded_at), and what went
--    wrong (forward_error, Cloudflare's code, never an address).
-- 3. Every 10 minutes the app Worker's cron, and the contact-emails door after it keeps a new email, claim what waits
--    (ops_forward_claim()), send one email to each address through the invite email Worker, and say how it went
--    (ops_forward_done()). A claim holds 15 minutes, so a Worker stopped mid-send gives the copy back; a copy that
--    failed for every address is tried 3 times. Only what arrived in the last 2 days goes, so a new list does not
--    send the whole year.
-- 4. Reports from test accounts and the store review accounts (ops.watch_ignored) never go. An email from the
--    address the copies come from never goes, and a contact mailbox cannot be on the list: a copy never makes
--    another copy.
-- 5. diag.ops_forwarding() hands the list, and how many copies went and failed in the last 7 days, to the page.
-- 6. Claude's read-only logins never read the list.

create table if not exists ops.forward_addresses (
  email text primary key check (email ~ '^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$' and length(email) <= 254),
  -- The staff member who added it (a profile id).
  added_by text not null,
  added_at timestamptz not null default now()
);
alter table ops.forward_addresses enable row level security;
revoke all on ops.forward_addresses from public, anon, authenticated;
-- The default privileges give both read-only logins every new ops table. Staff addresses are personal.
revoke select on ops.forward_addresses from claude_reader, agent_reader;

alter table diag.feedback
  add column if not exists forward_claim timestamptz,
  add column if not exists forward_tries smallint not null default 0,
  add column if not exists forwarded_at timestamptz,
  add column if not exists forward_error text check (forward_error is null or length(forward_error) <= 200);
alter table ops.contact_emails
  add column if not exists forward_claim timestamptz,
  add column if not exists forward_tries smallint not null default 0,
  add column if not exists forwarded_at timestamptz,
  add column if not exists forward_error text check (forward_error is null or length(forward_error) <= 200);
create index if not exists diag_feedback_forward_idx on diag.feedback (created_at) where forwarded_at is null;
create index if not exists contact_emails_forward_idx on ops.contact_emails (received_at) where forwarded_at is null;

-- 1. From the dashboard: add an address to the list, or take one off. Answers added, removed, exists, missing,
--    invalid (not an address, or a contact mailbox) or full (20 on the list).
create or replace function public.ops_forward_address(p_email text, p_add boolean, p_by text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  if not p_add then
    delete from ops.forward_addresses where email = v_email;
    return case when found then 'removed' else 'missing' end;
  end if;
  if v_email !~ '^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$' or length(v_email) > 254
     or exists (select 1 from ops.contact_mailboxes m where m.mailbox = v_email) or v_email = 'contact@langquest.org' then
    return 'invalid';
  end if;
  if exists (select 1 from ops.forward_addresses where email = v_email) then return 'exists'; end if;
  if (select count(*) from ops.forward_addresses) >= 20 then return 'full'; end if;
  insert into ops.forward_addresses (email, added_by) values (v_email, coalesce(p_by, ''));
  return 'added';
end $$;
revoke all on function public.ops_forward_address from public, anon, authenticated;
grant execute on function public.ops_forward_address to service_role;

-- 3a. From the app Worker: claim at most p_limit copies that wait (1 to 10), the oldest first, with the list.
--     p_from is the address the copies come from: an email it sent is never copied. Answers
--     { to: [address], items: [...] }; no items while the list is empty, so nothing is claimed then.
create or replace function public.ops_forward_claim(p_limit int, p_from text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_to jsonb;
  v_limit int := greatest(1, least(coalesce(p_limit, 3), 10));
  v_items jsonb := '[]'::jsonb;
begin
  select coalesce(jsonb_agg(email order by added_at, email), '[]'::jsonb) into v_to from ops.forward_addresses;
  if jsonb_array_length(v_to) = 0 then return jsonb_build_object('to', v_to, 'items', v_items); end if;

  with picked as (
    select f.id from diag.feedback f
     where f.forwarded_at is null and f.forward_tries < 3 and f.created_at > now() - interval '2 days'
       and (f.forward_claim is null or f.forward_claim < now() - interval '15 minutes')
       and not exists (select 1 from ops.watch_ignored w where w.profile_id = f.profile_id)
     order by f.created_at
     limit v_limit
     for update skip locked
  ), claimed as (
    update diag.feedback f set forward_claim = now(), forward_tries = f.forward_tries + 1
      from picked where f.id = picked.id
    returning f.*
  )
  select v_items || coalesce(jsonb_agg(jsonb_build_object(
      'kind', 'feedback', 'id', c.id, 'at', c.created_at, 'type', c.kind, 'body', c.body,
      'name', c.shared_name, 'email', c.shared_email, 'context', c.context,
      'screenshot', replace(encode(c.screenshot, 'base64'), E'\n', ''),
      'picture', replace(encode(c.picture, 'base64'), E'\n', ''),
      'voice', replace(encode(c.voice, 'base64'), E'\n', ''), 'voiceFormat', c.voice_format, 'voiceMs', c.voice_ms
    ) order by c.created_at), '[]'::jsonb)
    into v_items from claimed c;

  with picked as (
    select e.id from ops.contact_emails e
     where e.forwarded_at is null and e.forward_tries < 3 and e.received_at > now() - interval '2 days'
       and (e.forward_claim is null or e.forward_claim < now() - interval '15 minutes')
       and e.sender_email is distinct from lower(coalesce(p_from, ''))
     order by e.received_at
     limit v_limit
     for update skip locked
  ), claimed as (
    update ops.contact_emails e set forward_claim = now(), forward_tries = e.forward_tries + 1
      from picked where e.id = picked.id
    returning e.*
  )
  select v_items || coalesce(jsonb_agg(jsonb_build_object(
      'kind', 'email', 'id', c.id::text, 'at', c.received_at, 'mailbox', c.mailbox,
      'senderName', c.sender_name, 'senderEmail', c.sender_email, 'replyEmail', c.reply_email,
      'subject', c.subject, 'body', c.body, 'cut', c.cut, 'files', c.files
    ) order by c.received_at), '[]'::jsonb)
    into v_items from claimed c;

  return jsonb_build_object('to', v_to, 'items', v_items);
end $$;
revoke all on function public.ops_forward_claim from public, anon, authenticated;
grant execute on function public.ops_forward_claim to service_role;

-- 3b. From the app Worker: how each claimed copy went. p: [{ kind, id, sent, error }], at most 20. sent: how many
--     addresses it went to. None: the claim is given back for another try (3 at most), with the error. Some: it is
--     done, with the error of the addresses it missed. Answers how many it changed.
create or replace function public.ops_forward_done(p jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare
  r jsonb;
  v_sent int;
  v_error text;
  v_count int := 0;
begin
  if jsonb_typeof(p) <> 'array' or jsonb_array_length(p) > 20 then
    raise exception 'at most 20' using errcode = '22023';
  end if;
  for r in select value from jsonb_array_elements(p) loop
    v_sent := coalesce((r->>'sent')::int, 0);
    v_error := left(nullif(r->>'error', ''), 200);
    if r->>'kind' = 'feedback' then
      update diag.feedback set
          forwarded_at = case when v_sent > 0 then now() end,
          forward_claim = null, forward_error = v_error
        where id = (r->>'id')::uuid and forwarded_at is null;
    elsif r->>'kind' = 'email' then
      update ops.contact_emails set
          forwarded_at = case when v_sent > 0 then now() end,
          forward_claim = null, forward_error = v_error
        where id = (r->>'id')::bigint and forwarded_at is null;
    else
      raise exception 'kind: feedback or email' using errcode = '22023';
    end if;
    if found then v_count := v_count + 1; end if;
  end loop;
  return v_count;
end $$;
revoke all on function public.ops_forward_done from public, anon, authenticated;
grant execute on function public.ops_forward_done to service_role;

-- 5. For the dashboard: the list, and the copies of the last 7 days: how many went, and each that failed.
create or replace function diag.ops_forwarding() returns jsonb
language sql stable security definer set search_path = '' as $$
  with copies as (
    select 'feedback' as kind, f.created_at as at, f.forwarded_at, f.forward_error, f.forward_tries, f.forward_claim
      from diag.feedback f where f.created_at > now() - interval '7 days' and f.forward_tries > 0
    union all
    select 'email', e.received_at, e.forwarded_at, e.forward_error, e.forward_tries, e.forward_claim
      from ops.contact_emails e where e.received_at > now() - interval '7 days' and e.forward_tries > 0
  )
  select jsonb_build_object(
    'to', coalesce((select jsonb_agg(jsonb_build_object('email', a.email, 'addedAt', a.added_at) order by a.added_at, a.email)
      from ops.forward_addresses a), '[]'::jsonb),
    'sent', (select count(*) from copies where forwarded_at is not null),
    'failed', coalesce((select jsonb_agg(jsonb_build_object('kind', c.kind, 'at', c.at, 'error', c.forward_error,
        'tries', c.forward_tries, 'partly', c.forwarded_at is not null) order by c.at desc)
      from (select * from copies where forward_error is not null
              and (forwarded_at is not null or (forward_tries >= 3 and forward_claim is null))
            order by at desc limit 20) c), '[]'::jsonb)
  )
$$;
revoke all on function diag.ops_forwarding from public;
grant execute on function diag.ops_forwarding to diag_reader;

-- ---- the ops dashboard's record --------------------------------------------------
-- Other branches change this list too, so this adds the names to the list that is there
-- (as 20261208231500_language_requests.sql does).
do $$
declare
  v_def text;
  v_names text[];
begin
  select pg_get_constraintdef(c.oid) into v_def
  from pg_constraint c where c.conrelid = 'ops.actions'::regclass and c.conname = 'actions_action_check';
  if v_def is null then raise exception 'ops.actions has no actions_action_check to add to'; end if;
  if v_def ~ '''\{' then
    v_names := string_to_array(substring(v_def from '''\{([^}]*)\}'''), ',');
  else
    select array_agg(m[1]) into v_names from regexp_matches(v_def, '''([a-z_]+)''', 'g') m;
  end if;
  if coalesce(array_length(v_names, 1), 0) < 10 then raise exception 'read only % names from %', coalesce(array_length(v_names, 1), 0), v_def; end if;
  v_names := array(select distinct x from unnest(v_names || array['forward_add', 'forward_remove']) x order by x);
  alter table ops.actions drop constraint if exists actions_action_check;
  execute format('alter table ops.actions add constraint actions_action_check check (action = any (%L::text[]))', v_names);
end $$;
