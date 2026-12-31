-- Emails to the team: each address on the ops dashboard's list has a checkmark for each kind of thing that can come
-- in, and gets only those (docs/decisions/2026-12-29-each-address-chooses-which-emails-it-gets.md).
--
-- Caleb Koster, 2026-12-29: "Ideally there would be one central place in the dashboard to add emails, and each email
-- can have a checkmark for each item that would be forwarded to them."
--
-- It extends 20261218220000_forward_reports.sql, whose list and functions stay:
-- 1. ops.forward_addresses.kinds is what an address gets. Those on the list keep what they had: reports and contact
--    emails. An address added from now on starts with every kind. ops_forward_kind() sets and clears a checkmark.
-- 2. ops.forward_copies says where each copy is, for every kind: claimed by a send, how many tries, when it went, what
--    went wrong. The forward_* columns of diag.feedback and ops.contact_emails are read once here and not used again.
-- 3. ops.forward_waiting() is what came in over the last 2 days, of every kind; ops.forward_item() is one of them as
--    the email needs it.
-- 4. ops.forward_faults keeps the urgent faults the dashboard shows (ops_forward_faults(), from the app Worker every 10
--    minutes): one email when a fault starts, and another only when it comes back after a day without it.
-- 5. ops_forward_claim() claims only the kinds the Worker names and an address wants, and says who gets each. The
--    Worker before this one names none, and gets reports and contact emails as before.

-- ---- 1. the checkmarks ------------------------------------------------------------

-- feedback: problems and ideas from help mode. email: emails to contact@langquest.org. comment: comments on our YouTube
-- videos. content: an organization asks us to bring in its content, or writes about it. bluecheck: an organization
-- waits for a blue check. language: a person asks for a language the list lacks. roadmap: a suggestion on the public
-- roadmap. urgent: a fault the dashboard calls urgent. The Worker and the page name the same ones (server/teamEmails.ts).
create or replace function ops.forward_kinds() returns text[]
language sql immutable set search_path = '' as $$
  select array['feedback', 'email', 'comment', 'content', 'bluecheck', 'language', 'roadmap', 'urgent']
$$;
revoke all on function ops.forward_kinds from public;

alter table ops.forward_addresses add column if not exists kinds text[] not null default array['feedback', 'email'];

-- As in 20261218220000_forward_reports.sql, and: a new address gets every kind until a checkmark is cleared.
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
  insert into ops.forward_addresses (email, added_by, kinds) values (v_email, coalesce(p_by, ''), ops.forward_kinds());
  return 'added';
end $$;

-- From the dashboard: a checkmark set or cleared. Answers on, off, missing (no such address) or invalid (no such kind).
create function public.ops_forward_kind(p_email text, p_kind text, p_on boolean) returns text
language plpgsql security definer set search_path = '' as $$
begin
  if p_kind is null or p_on is null or not p_kind = any (ops.forward_kinds()) then return 'invalid'; end if;
  update ops.forward_addresses a set kinds = case when p_on then array(select k from unnest(ops.forward_kinds()) k where k = p_kind or k = any (a.kinds))
      else array_remove(a.kinds, p_kind) end
    where a.email = lower(btrim(coalesce(p_email, '')));
  return case when not found then 'missing' when p_on then 'on' else 'off' end;
end $$;
revoke all on function public.ops_forward_kind from public, anon, authenticated;
grant execute on function public.ops_forward_kind to service_role;

-- From the app Worker: whether anyone gets this kind, so it asks the dashboard for its faults only then.
create function public.ops_forward_wanted(p_kind text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from ops.forward_addresses a where p_kind = any (a.kinds))
$$;
revoke all on function public.ops_forward_wanted from public, anon, authenticated;
grant execute on function public.ops_forward_wanted to service_role;

-- ---- 2. where each copy is --------------------------------------------------------

create table ops.forward_copies (
  kind text not null,
  -- The row it is a copy of: its id in its own table.
  ref text not null check (length(ref) between 1 and 200),
  -- When the thing itself came in.
  at timestamptz not null,
  claim timestamptz,
  tries smallint not null default 0,
  sent_at timestamptz,
  -- Cloudflare's code for the addresses it missed, never an address.
  error text check (error is null or length(error) <= 200),
  first_at timestamptz not null default now(),
  primary key (kind, ref)
);
create index forward_copies_at on ops.forward_copies (at);
alter table ops.forward_copies enable row level security;
revoke all on ops.forward_copies from public, anon, authenticated;

insert into ops.forward_copies (kind, ref, at, claim, tries, sent_at, error, first_at)
  select 'feedback', f.id::text, f.created_at, f.forward_claim, f.forward_tries, f.forwarded_at, f.forward_error, f.created_at
    from diag.feedback f where f.created_at > now() - interval '8 days' and f.forward_tries > 0
  union all
  select 'email', e.id::text, e.received_at, e.forward_claim, e.forward_tries, e.forwarded_at, e.forward_error, e.received_at
    from ops.contact_emails e where e.received_at > now() - interval '8 days' and e.forward_tries > 0
on conflict do nothing;

-- ---- 4. the urgent faults ---------------------------------------------------------

create table ops.forward_faults (
  id bigint generated always as identity primary key,
  -- The dashboard's name for the line (apps/admin/src/alertKinds.ts alertId).
  line text not null check (length(line) between 1 and 300),
  title text not null check (length(title) <= 200),
  body text not null check (length(body) <= 1000),
  link text check (link is null or (link ~ '^https://' and length(link) <= 500)),
  began_at timestamptz not null default now(),
  seen_at timestamptz not null default now()
);
create index forward_faults_line on ops.forward_faults (line, seen_at desc);
alter table ops.forward_faults enable row level security;
revoke all on ops.forward_faults from public, anon, authenticated;
-- An alert's words can name a person or a language; agents read the rest.
revoke select on ops.forward_faults from agent_reader;
grant select (id, line, link, began_at, seen_at) on ops.forward_faults to agent_reader;

-- From the app Worker: the urgent faults the dashboard shows now, [{line, title, text, link}], at most 50. A fault seen
-- within the last day is the same one; after a day without it, it is a new one. Answers how many are new.
create function public.ops_forward_faults(p_lines jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare
  r jsonb;
  v_link text;
  v_new int := 0;
begin
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) > 50 then
    raise exception 'at most 50' using errcode = '22023';
  end if;
  -- The preview Worker and production share the database: one at a time, so a fault is never two rows.
  perform pg_advisory_xact_lock(hashtext('ops.forward_faults'));
  delete from ops.forward_faults where seen_at < now() - interval '30 days';
  for r in select value from jsonb_array_elements(p_lines) loop
    v_link := case when r->>'link' ~ '^https://' and length(r->>'link') <= 500 then r->>'link' end;
    update ops.forward_faults f set seen_at = now(), title = left(r->>'title', 200), body = left(r->>'text', 1000), link = v_link
      where f.id = (select x.id from ops.forward_faults x where x.line = left(r->>'line', 300) and x.seen_at > now() - interval '1 day'
                    order by x.seen_at desc limit 1);
    if not found then
      insert into ops.forward_faults (line, title, body, link) values (left(r->>'line', 300), left(r->>'title', 200), left(r->>'text', 1000), v_link);
      v_new := v_new + 1;
    end if;
  end loop;
  return v_new;
end $$;
revoke all on function public.ops_forward_faults from public, anon, authenticated;
grant execute on function public.ops_forward_faults to service_role;

-- ---- 3. what came in --------------------------------------------------------------

-- Everything of the last 2 days a copy can be made of. Test accounts and the store review accounts (ops.watch_ignored)
-- never go, nor an email from the address the copies come from.
create function ops.forward_waiting(p_from text) returns table (kind text, ref text, at timestamptz)
language sql stable security definer set search_path = '' as $$
  select 'feedback', f.id::text, f.created_at from diag.feedback f
    where f.created_at > now() - interval '2 days' and not exists (select 1 from ops.watch_ignored w where w.profile_id = f.profile_id)
  union all
  select 'email', e.id::text, e.received_at from ops.contact_emails e
    where e.received_at > now() - interval '2 days' and e.sender_email is distinct from lower(coalesce(p_from, ''))
  union all
  -- By when we read it: the job that reads the comments runs once a day.
  select 'comment', i.id::text, i.added_at from ops.tutorial_inputs i
    where i.kind = 'comment' and i.added_at > now() - interval '2 days'
  union all
  select 'content', 'request:' || r.id::text, r.sent_at from public.content_requests r
    where r.sent_at > now() - interval '2 days' and r.ended_at is null
      and not exists (select 1 from ops.watch_ignored w where w.profile_id = r.asked_by)
  union all
  select 'content', 'message:' || m.id::text, m.at from public.content_request_messages m
    where m.at > now() - interval '2 days' and not m.from_team
      and not exists (select 1 from ops.watch_ignored w where w.profile_id = m.by_id)
  union all
  select 'bluecheck', v.id::text, v.email_confirmed_at from public.org_verification_requests v
    where v.status = 'waiting' and v.email_confirmed_at > now() - interval '2 days'
      and not exists (select 1 from ops.watch_ignored w where w.profile_id = v.requested_by::text)
  union all
  select 'language', l.id::text, l.created_at from public.languoid_requests l
    where l.status = 'waiting' and l.created_at > now() - interval '2 days'
      and not exists (select 1 from ops.watch_ignored w where w.profile_id = l.requested_by::text)
  union all
  select 'roadmap', n.id::text, n.at from ops.roadmap_notes n
    where n.suggestion and n.state = 'new' and n.at > now() - interval '2 days'
  union all
  -- A fault seen by two looks, so a check that failed once and passed 10 minutes later sends nothing; still there.
  select 'urgent', x.id::text, x.began_at from ops.forward_faults x
    where x.began_at > now() - interval '2 days' and x.seen_at - x.began_at >= interval '5 minutes' and x.seen_at > now() - interval '30 minutes'
$$;
revoke all on function ops.forward_waiting from public;

-- One of them, as its email needs it (apps/web/worker/forwardReports.ts ForwardItem); null when it is gone. A comment's
-- words stay out: YouTube lets us keep them 30 days, and an email stays in a mailbox.
create function ops.forward_item(p_kind text, p_ref text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case p_kind
    when 'feedback' then (select jsonb_build_object('at', c.created_at, 'type', c.kind, 'body', c.body,
        'name', c.shared_name, 'email', c.shared_email, 'context', c.context,
        'screenshot', replace(encode(c.screenshot, 'base64'), E'\n', ''),
        'picture', replace(encode(c.picture, 'base64'), E'\n', ''),
        'voice', replace(encode(c.voice, 'base64'), E'\n', ''), 'voiceFormat', c.voice_format, 'voiceMs', c.voice_ms)
      from diag.feedback c where c.id::text = p_ref)
    when 'email' then (select jsonb_build_object('at', c.received_at, 'mailbox', c.mailbox,
        'senderName', c.sender_name, 'senderEmail', c.sender_email, 'replyEmail', c.reply_email,
        'subject', c.subject, 'body', c.body, 'cut', c.cut, 'files', c.files)
      from ops.contact_emails c where c.id::text = p_ref)
    when 'comment' then (select jsonb_build_object('at', i.at, 'language', i.language, 'youtubeId', i.youtube_id, 'commentId', i.ref,
        'title', (select v.title from ops.tutorial_videos v where v.youtube_id = i.youtube_id limit 1))
      from ops.tutorial_inputs i where i.kind = 'comment' and i.id::text = p_ref)
    when 'content' then case split_part(p_ref, ':', 1)
      when 'request' then (select jsonb_build_object('at', r.sent_at, 'what', 'request', 'orgName', public.org_name(r.org_id), 'body', r.what,
          'files', jsonb_array_length(r.files), 'bytes', r.file_bytes, 'dueOn', r.due_on)
        from public.content_requests r where r.id::text = split_part(p_ref, ':', 2))
      else (select jsonb_build_object('at', m.at, 'what', 'message', 'orgName', public.org_name(r.org_id), 'body', m.body,
          'files', 0, 'bytes', 0, 'dueOn', null)
        from public.content_request_messages m join public.content_requests r on r.id = m.request_id where m.id::text = split_part(p_ref, ':', 2)) end
    when 'bluecheck' then (select jsonb_build_object('at', v.email_confirmed_at, 'orgName', public.org_name(v.org_id), 'domain', v.domain)
      from public.org_verification_requests v where v.id::text = p_ref)
    when 'language' then (select jsonb_build_object('at', l.created_at, 'name', l.name, 'otherNames', to_jsonb(l.other_names), 'place', l.place)
      from public.languoid_requests l where l.id::text = p_ref)
    when 'roadmap' then (select jsonb_build_object('at', n.at, 'body', n.words, 'email', n.email, 'importance', n.importance)
      from ops.roadmap_notes n where n.id::text = p_ref)
    when 'urgent' then (select jsonb_build_object('at', x.began_at, 'title', x.title, 'body', x.body, 'link', x.link)
      from ops.forward_faults x where x.id::text = p_ref)
  end
$$;
revoke all on function ops.forward_item from public;

-- ---- 5. the sends -----------------------------------------------------------------

-- From the app Worker: claim at most p_limit copies of each kind that wait (1 to 10), the oldest first, the urgent faults
-- before the rest. p_kinds: the kinds this Worker has words for. p_from: the address the copies come from. Answers
-- { to: [address], items: [{kind, id, to: [address], ...}] }: an item's `to` is who gets it. The outer `to`, everyone who
-- gets one of p_kinds, is for the Worker before 2026-12-29. A kind nobody wants is not claimed. Anyone may send a
-- suggestion on the public roadmap without an account, so at most 50 of those go in a day: they share the sending
-- limits of the invitations and the password resets.
drop function if exists public.ops_forward_claim(int, text);
create function public.ops_forward_claim(p_limit int, p_from text, p_kinds text[] default array['feedback', 'email']) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_to jsonb;
  v_items jsonb;
begin
  select coalesce(jsonb_agg(a.email order by a.added_at, a.email), '[]'::jsonb) into v_to from ops.forward_addresses a where a.kinds && p_kinds;
  if jsonb_array_length(v_to) = 0 then return jsonb_build_object('to', v_to, 'items', '[]'::jsonb); end if;
  delete from ops.forward_copies where at < now() - interval '30 days';

  with due as (
    select w.kind, w.ref, w.at, row_number() over (partition by w.kind order by w.at, w.ref) as n
      from ops.forward_waiting(p_from) w
      left join ops.forward_copies c on c.kind = w.kind and c.ref = w.ref
     where w.kind = any (p_kinds)
       and exists (select 1 from ops.forward_addresses a where w.kind = any (a.kinds))
       and (c.ref is null or (c.sent_at is null and c.tries < 3 and (c.claim is null or c.claim < now() - interval '15 minutes')))
       and (w.kind <> 'roadmap' or c.ref is not null
            or (select count(*) from ops.forward_copies x where x.kind = 'roadmap' and x.first_at > now() - interval '1 day') < 50)
  ), claimed as (
    insert into ops.forward_copies as c (kind, ref, at, claim, tries)
    select due.kind, due.ref, due.at, now(), 1 from due where due.n <= greatest(1, least(coalesce(p_limit, 3), 10))
    on conflict (kind, ref) do update set claim = now(), tries = c.tries + 1
      -- Another run claimed it between: it is that run's.
      where c.sent_at is null and c.tries < 3 and (c.claim is null or c.claim < now() - interval '15 minutes')
    returning c.kind, c.ref, c.at
  )
  select coalesce(jsonb_agg(x.item || jsonb_build_object('kind', x.kind, 'id', x.ref, 'to', (
        select jsonb_agg(a.email order by a.added_at, a.email) from ops.forward_addresses a where x.kind = any (a.kinds)))
      order by array_position(array['urgent', 'feedback', 'email'], x.kind), x.at), '[]'::jsonb)
    into v_items
    from (select claimed.*, ops.forward_item(claimed.kind, claimed.ref) as item from claimed) x where x.item is not null;
  return jsonb_build_object('to', v_to, 'items', v_items);
end $$;
revoke all on function public.ops_forward_claim from public, anon, authenticated;
grant execute on function public.ops_forward_claim to service_role;

-- From the app Worker: how each claimed copy went, as before: [{ kind, id, sent, error }], at most 100. sent: how many
-- addresses it went to. None: the claim is given back for another try (3 at most), with the error. Some: it is done,
-- with the error of the addresses it missed. Answers how many it changed.
create or replace function public.ops_forward_done(p jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_count int;
begin
  if jsonb_typeof(p) is distinct from 'array' or jsonb_array_length(p) > 100 then
    raise exception 'at most 100' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p) r where not coalesce(r->>'kind' = any (ops.forward_kinds()), false)) then
    raise exception 'no such kind' using errcode = '22023';
  end if;
  update ops.forward_copies c set
      sent_at = case when coalesce((r->>'sent')::int, 0) > 0 then now() end, claim = null, error = left(nullif(r->>'error', ''), 200)
    from jsonb_array_elements(p) r
    where c.kind = r->>'kind' and c.ref = r->>'id' and c.sent_at is null;
  get diagnostics v_count = row_count;
  return v_count;
end $$;

-- For the dashboard: the list with each address's kinds, and the copies of the last 7 days: how many went, and each that failed.
create or replace function diag.ops_forwarding() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'to', coalesce((select jsonb_agg(jsonb_build_object('email', a.email, 'addedAt', a.added_at, 'kinds', to_jsonb(a.kinds)) order by a.added_at, a.email)
      from ops.forward_addresses a), '[]'::jsonb),
    'sent', (select count(*) from ops.forward_copies c where c.at > now() - interval '7 days' and c.sent_at is not null),
    'failed', coalesce((select jsonb_agg(jsonb_build_object('kind', c.kind, 'at', c.at, 'error', c.error,
        'tries', c.tries, 'partly', c.sent_at is not null) order by c.at desc)
      from (select * from ops.forward_copies x where x.at > now() - interval '7 days' and x.error is not null
              and (x.sent_at is not null or (x.tries >= 3 and x.claim is null))
            order by x.at desc limit 20) c), '[]'::jsonb)
  )
$$;

-- ---- the ops dashboard's record --------------------------------------------------
-- Other branches change this list too, so this adds the names to the list that is there
-- (as 20261218220000_forward_reports.sql does).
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
  v_names := array(select distinct x from unnest(v_names || array['forward_kind_off', 'forward_kind_on']) x order by x);
  alter table ops.actions drop constraint if exists actions_action_check;
  execute format('alter table ops.actions add constraint actions_action_check check (action = any (%L::text[]))', v_names);
end $$;
