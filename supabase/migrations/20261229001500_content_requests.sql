-- An organization asks the LangQuest team to bring its content in
-- (docs/own-content.md, docs/decisions/2026-12-28-an-organization-asks-langquest-to-bring-its-content-in.md).
-- Its admin sends the files as they are, with what they want made of them;
-- staff answer from the ops dashboard (Support, Content requests) with a
-- date, messages, and rules (`contentRules@1`) that the admin's own app runs
-- on the same files, checks and publishes. The files are in the private file
-- store under content-uploads/<organization>/<request>/<sha256>, never in
-- the library, and go 30 days after the request ends.

create table public.content_requests (
  id uuid primary key,
  org_id text not null,
  asked_by text not null,
  what text not null check (length(btrim(what)) between 1 and 4000),
  -- What was given, as the admin's files are named: [{"path": "Guides/Luke 01.docx", "hash": "<sha256>", "bytes": 1024}].
  files jsonb not null check (jsonb_typeof(files) = 'array' and jsonb_array_length(files) between 1 and 3000 and octet_length(files::text) <= 2097152),
  file_bytes bigint not null check (file_bytes >= 0),
  -- The language the app showed, for the emails; `by_email`: whether they want them beside the bell.
  ui_language text not null default 'en' check (ui_language ~ '^[a-z]{2,3}(-[A-Z][a-z]{3})?$'),
  by_email boolean not null default true,
  status text not null default 'sent' check (status in ('sent', 'making', 'ready', 'done', 'closed')),
  -- The day LangQuest answers (sent), or the day the guides are ready to check (making).
  due_on date not null,
  rules jsonb check (rules is null or (jsonb_typeof(rules) = 'object' and rules->>'format' = 'contentRules@1' and octet_length(rules::text) <= 2097152)),
  sent_at timestamptz not null default clock_timestamp(),
  making_at timestamptz,
  ready_at timestamptz,
  ended_at timestamptz,
  files_gone_at timestamptz
);
create index content_requests_org_idx on public.content_requests (org_id, sent_at desc);
create index content_requests_open_idx on public.content_requests (sent_at) where ended_at is null;
alter table public.content_requests enable row level security;
revoke all on table public.content_requests from public, anon, authenticated;
grant all on table public.content_requests to service_role;

create table public.content_request_messages (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.content_requests (id) on delete cascade,
  from_team boolean not null,
  by_id text not null,
  -- Empty for a step staff took with no words of their own (`step`).
  body text not null default '' check (length(body) <= 4000),
  step text check (step in ('making', 'date', 'ready', 'closed')),
  due_on date,
  -- Up to four answers the admin can tap.
  answers text[] not null default '{}' check (cardinality(answers) <= 4),
  at timestamptz not null default clock_timestamp(),
  emailed_at timestamptz,
  email_claim timestamptz,
  email_tries int not null default 0,
  check (step is not null or length(btrim(body)) > 0)
);
create index content_request_messages_idx on public.content_request_messages (request_id, at);
create index content_request_messages_email_idx on public.content_request_messages (at) where from_team and emailed_at is null;
alter table public.content_request_messages enable row level security;
revoke all on table public.content_request_messages from public, anon, authenticated;
grant all on table public.content_request_messages to service_role;

-- Each file on its way or stored, before and after its request is sent. The
-- browser says a file's CRC-32, which the zip staff download needs; a wrong
-- one spoils that zip and nothing else.
create table public.content_request_files (
  request_id uuid not null,
  hash text not null check (hash ~ '^[0-9a-f]{64}$'),
  org_id text not null,
  by_id text not null,
  bytes bigint not null check (bytes between 0 and 52428800),
  crc32 bigint not null check (crc32 between 0 and 4294967295),
  at timestamptz not null default clock_timestamp(),
  stored_at timestamptz,
  primary key (request_id, hash)
);
create index content_request_files_org_idx on public.content_request_files (org_id);
alter table public.content_request_files enable row level security;
revoke all on table public.content_request_files from public, anon, authenticated;
grant all on table public.content_request_files to service_role;

-- What an organization sent and said is its own: Claude's read-only logins
-- read how many and when (docs/decisions/2026-12-16-claude-reads-no-work-of-people.md).
revoke select on public.content_requests, public.content_request_messages, public.content_request_files from claude_reader, agent_reader;
grant select (id, org_id, file_bytes, status, due_on, sent_at, making_at, ready_at, ended_at, files_gone_at) on public.content_requests to claude_reader, agent_reader;
grant select (id, request_id, from_team, step, at, emailed_at, email_tries) on public.content_request_messages to claude_reader, agent_reader;
grant select (request_id, bytes, at, stored_at) on public.content_request_files to claude_reader, agent_reader;

-- ---- the files (the app Worker, apps/web/worker/contentRequests.ts) ----------------

-- May this person put this file, and is it here already: `ok`, `stored`, `not_allowed`, `sent` (the request went) or `full`.
create function public.content_file_claim(p_org text, p_request uuid, p_by text, p_hash text, p_bytes bigint, p_crc32 bigint)
returns text language plpgsql security definer set search_path = '' as $$
declare v_row public.content_request_files%rowtype;
begin
  if public.caller_id() is not null then raise exception 'service role only' using errcode = '42501'; end if;
  if not public._may_import(p_org, p_by) then return 'not_allowed'; end if;
  if exists (select 1 from public.content_requests r where r.id = p_request) then return 'sent'; end if;
  perform pg_advisory_xact_lock(hashtext('content-files:' || p_org));
  select * into v_row from public.content_request_files f where f.request_id = p_request and f.hash = p_hash;
  if found and v_row.org_id <> p_org then return 'not_allowed'; end if;
  if found and v_row.stored_at is not null then return 'stored'; end if;
  -- At most 3,000 files and 2 GB a request, and 6 GB an organization in all that is still kept.
  if (select count(*) >= 3000 or coalesce(sum(f.bytes), 0) + p_bytes > 2147483648 from public.content_request_files f where f.request_id = p_request and f.hash <> p_hash)
    or (select coalesce(sum(f.bytes), 0) + p_bytes > 6442450944 from public.content_request_files f where f.org_id = p_org and (f.request_id, f.hash) <> (p_request, p_hash)) then
    return 'full';
  end if;
  insert into public.content_request_files (request_id, hash, org_id, by_id, bytes, crc32) values (p_request, p_hash, p_org, p_by, p_bytes, p_crc32)
    on conflict (request_id, hash) do update set bytes = excluded.bytes, crc32 = excluded.crc32, by_id = excluded.by_id, at = clock_timestamp();
  return 'ok';
end $$;
revoke all on function public.content_file_claim(text, uuid, text, text, bigint, bigint) from public, anon, authenticated;
grant execute on function public.content_file_claim(text, uuid, text, text, bigint, bigint) to service_role;

create function public.content_file_stored(p_request uuid, p_hash text)
returns void language sql security definer set search_path = '' as $$
  update public.content_request_files set stored_at = clock_timestamp() where request_id = p_request and hash = p_hash;
$$;
revoke all on function public.content_file_stored(uuid, text) from public, anon, authenticated;
grant execute on function public.content_file_stored(uuid, text) to service_role;

-- May this person read this file of a request their organization sent?
create function public.content_file_read(p_org text, p_request uuid, p_by text, p_hash text)
returns boolean language sql stable security definer set search_path = '' as $$
  select public._may_import(p_org, p_by) and exists (select 1 from public.content_request_files f
    join public.content_requests r on r.id = f.request_id and r.files_gone_at is null
    where f.request_id = p_request and f.hash = p_hash and f.org_id = p_org and f.stored_at is not null);
$$;
revoke all on function public.content_file_read(text, uuid, text, text) from public, anon, authenticated;
grant execute on function public.content_file_read(text, uuid, text, text) to service_role;

-- A request's files for the zip staff download, in the order they were given; null once they are gone.
create function public.content_request_zip(p_request uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('orgId', r.org_id, 'at', r.sent_at, 'files', (
      select jsonb_agg(jsonb_build_object('path', x.f->>'path', 'hash', f.hash, 'bytes', f.bytes, 'crc32', f.crc32) order by x.n)
      from jsonb_array_elements(r.files) with ordinality x(f, n)
      join public.content_request_files f on f.request_id = r.id and f.hash = x.f->>'hash'))
  from public.content_requests r where r.id = p_request and r.files_gone_at is null;
$$;
revoke all on function public.content_request_zip(uuid) from public, anon, authenticated;
grant execute on function public.content_request_zip(uuid) to service_role;

-- ---- the admin's side -------------------------------------------------------------

-- The day so many working days after a time (Saturday and Sunday are none).
create function public._working_days_after(p_at timestamptz, p_days int)
returns date language sql immutable set search_path = '' as $$
  select d::date from generate_series((p_at at time zone 'UTC')::date + 1, (p_at at time zone 'UTC')::date + 14, interval '1 day') d
  where extract(isodow from d) < 6 order by d offset greatest(p_days, 1) - 1 limit 1;
$$;
revoke all on function public._working_days_after(timestamptz, int) from public, anon, authenticated;

create function public._content_request_view(r public.content_requests)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', r.id, 'what', r.what, 'files', jsonb_array_length(r.files), 'bytes', r.file_bytes, 'status', r.status, 'dueOn', r.due_on, 'byEmail', r.by_email,
    'sentAt', r.sent_at, 'makingAt', r.making_at, 'readyAt', r.ready_at, 'endedAt', r.ended_at, 'hasRules', r.rules is not null, 'filesGone', r.files_gone_at is not null,
    'messages', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'fromTeam', m.from_team, 'body', m.body, 'step', m.step, 'dueOn', m.due_on, 'answers', m.answers, 'at', m.at) order by m.at)
      from (select * from public.content_request_messages x where x.request_id = r.id order by x.at desc limit 200) m), '[]'::jsonb));
$$;
revoke all on function public._content_request_view(public.content_requests) from public, anon, authenticated;

-- The organization's requests, the newest first, with their messages.
create function public.content_requests_for(p_org text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public._may_import(p_org, public.caller_id()) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(public._content_request_view(r) order by r.sent_at desc)
    from (select * from public.content_requests c where c.org_id = p_org order by c.sent_at desc limit 20) r), '[]'::jsonb);
end $$;
revoke all on function public.content_requests_for(text) from public, anon;
grant execute on function public.content_requests_for(text) to authenticated;

-- Send a request whose files are all stored. Sent again with the same id it answers the same, so a lost answer is no second request.
create function public.content_request_send(p_org text, p_id uuid, p_what text, p_files jsonb, p_language text, p_email boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_actor text := public.caller_id(); v_row public.content_requests%rowtype; v_missing int; v_bytes bigint;
begin
  if not public._may_import(p_org, v_actor) then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into v_row from public.content_requests r where r.id = p_id;
  if found then
    if v_row.org_id <> p_org then raise exception 'not allowed' using errcode = '42501'; end if;
    return public._content_request_view(v_row);
  end if;
  perform pg_advisory_xact_lock(hashtext('content-requests:' || p_org));
  if (select count(*) from public.content_requests r where r.org_id = p_org and r.ended_at is null) >= 5 then
    raise exception 'an organization has at most 5 open requests' using errcode = '54000';
  end if;
  if jsonb_typeof(p_files) <> 'array' or exists (select 1 from jsonb_array_elements(p_files) f
      where jsonb_typeof(f) <> 'object' or coalesce(length(f->>'path'), 0) not between 1 and 400 or f->>'path' ~ '(^|/)\.\.(/|$)|^/|[\x01-\x1f]') then
    raise exception 'files: each needs a path and a hash' using errcode = '22023';
  end if;
  select count(*) filter (where s.hash is null), coalesce(sum(s.bytes), 0) into v_missing, v_bytes
    from jsonb_array_elements(p_files) f
    left join public.content_request_files s on s.request_id = p_id and s.org_id = p_org and s.hash = f->>'hash' and s.stored_at is not null;
  if v_missing > 0 then raise exception '% of the files are not stored', v_missing using errcode = '55000'; end if;
  insert into public.content_requests (id, org_id, asked_by, what, files, file_bytes, ui_language, by_email, due_on)
    values (p_id, p_org, v_actor, btrim(p_what), (select jsonb_agg(jsonb_build_object('path', f->>'path', 'hash', f->>'hash') order by n) from jsonb_array_elements(p_files) with ordinality x(f, n)),
      v_bytes, coalesce(p_language, 'en'), coalesce(p_email, true), public._working_days_after(now(), 2))
    returning * into v_row;
  return public._content_request_view(v_row);
end $$;
revoke all on function public.content_request_send(text, uuid, text, jsonb, text, boolean) from public, anon;
grant execute on function public.content_request_send(text, uuid, text, jsonb, text, boolean) to authenticated;

-- What the admin's app needs to show what LangQuest made: the files' names and hashes, and the rules.
create function public.content_request_work(p_org text, p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public._may_import(p_org, public.caller_id()) then raise exception 'not allowed' using errcode = '42501'; end if;
  return (select jsonb_build_object('rules', r.rules, 'files', (
      select jsonb_agg(jsonb_build_object('path', x.f->>'path', 'hash', f.hash, 'bytes', f.bytes) order by x.n)
      from jsonb_array_elements(r.files) with ordinality x(f, n)
      join public.content_request_files f on f.request_id = r.id and f.hash = x.f->>'hash'))
    from public.content_requests r where r.id = p_id and r.org_id = p_org and r.files_gone_at is null);
end $$;
revoke all on function public.content_request_work(text, uuid) from public, anon;
grant execute on function public.content_request_work(text, uuid) to authenticated;

create function public.content_request_say(p_org text, p_id uuid, p_body text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_actor text := public.caller_id(); v_row public.content_requests%rowtype;
begin
  if not public._may_import(p_org, v_actor) then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into v_row from public.content_requests r where r.id = p_id and r.org_id = p_org for update;
  if not found or v_row.ended_at is not null then raise exception 'this request has ended' using errcode = '55000'; end if;
  if (select count(*) from public.content_request_messages m where m.request_id = p_id and not m.from_team and m.at > now() - interval '1 day') >= 100 then
    raise exception 'at most 100 messages a day' using errcode = '54000';
  end if;
  insert into public.content_request_messages (request_id, from_team, by_id, body) values (p_id, false, v_actor, btrim(p_body));
  return public._content_request_view(v_row);
end $$;
revoke all on function public.content_request_say(text, uuid, text) from public, anon;
grant execute on function public.content_request_say(text, uuid, text) to authenticated;

-- The admin published what was made (`p_done`), or takes the request back.
create function public.content_request_end(p_org text, p_id uuid, p_done boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public._may_import(p_org, public.caller_id()) then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.content_requests set status = case when p_done then 'done' else 'closed' end, ended_at = now() where id = p_id and org_id = p_org and ended_at is null;
  if not found then return false; end if;
  perform public._content_request_bell(p_id, null);
  return true;
end $$;
revoke all on function public.content_request_end(text, uuid, boolean) from public, anon;
grant execute on function public.content_request_end(text, uuid, boolean) to authenticated;

-- One bell row a request (its id in task_id), for the person who asked: a new one for each answer, so it shows as new, and the ones before it go.
create function public._content_request_bell(p_id uuid, p_message uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_row public.content_requests%rowtype;
begin
  select * into v_row from public.content_requests r where r.id = p_id;
  update public.notifications n set active = false, seq = default, changed_at = now()
    where n.profile_id = v_row.asked_by and n.org_id = v_row.org_id and n.kind = 'content_request' and n.active and n.task_id = p_id::text;
  if p_message is not null then
    insert into public.notifications (id, profile_id, org_id, kind, title, task_id)
      values (jsonb_build_array(v_row.org_id, 'content', v_row.asked_by, p_message)::text, v_row.asked_by, v_row.org_id, 'content_request', 'LangQuest answered about your content', p_id::text);
  end if;
end $$;
revoke all on function public._content_request_bell(uuid, uuid) from public, anon, authenticated;

-- ---- staff (the ops dashboard through the app Worker's OpsActions) ----------------

-- What staff did: `making` (a date the guides are ready to check), `say` (words, and answers to tap), `ready` (the rules that
-- make the content) or `close`. `ok`, or `not_found`, `ended`, `no_date`, `no_words`, `no_rules`.
create function public.content_request_staff(p_id uuid, p_do text, p_body text, p_due date, p_answers text[], p_rules jsonb, p_by text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_row public.content_requests%rowtype; v_message uuid; v_body text := btrim(coalesce(p_body, ''));
begin
  if public.caller_id() is not null then raise exception 'service role only' using errcode = '42501'; end if;
  if coalesce(btrim(p_by), '') = '' then raise exception 'say who' using errcode = '22023'; end if;
  select * into v_row from public.content_requests r where r.id = p_id for update;
  if not found then return 'not_found'; end if;
  if v_row.ended_at is not null then return 'ended'; end if;
  if p_do = 'making' then
    if p_due is null or p_due < current_date then return 'no_date'; end if;
    update public.content_requests set status = 'making', due_on = p_due, making_at = coalesce(making_at, now()), ready_at = null where id = p_id;
  elsif p_do = 'ready' then
    if p_rules is null or p_rules->>'format' is distinct from 'contentRules@1' then return 'no_rules'; end if;
    update public.content_requests set status = 'ready', rules = p_rules, making_at = coalesce(making_at, now()), ready_at = now() where id = p_id;
  elsif p_do = 'close' then
    if v_body = '' then return 'no_words'; end if;
    update public.content_requests set status = 'closed', ended_at = now() where id = p_id;
  elsif p_do = 'say' then
    if v_body = '' then return 'no_words'; end if;
  else raise exception 'do: making, say, ready or close' using errcode = '22023';
  end if;
  insert into public.content_request_messages (request_id, from_team, by_id, body, step, due_on, answers)
    values (p_id, true, btrim(p_by), v_body, case p_do when 'making' then case when v_row.status = 'making' then 'date' else 'making' end when 'ready' then 'ready' when 'close' then 'closed' end,
      case when p_do = 'making' then p_due end, coalesce(p_answers, '{}'))
    returning id into v_message;
  perform public._content_request_bell(p_id, v_message);
  return 'ok';
end $$;
revoke all on function public.content_request_staff(uuid, text, text, date, text[], jsonb, text) from public, anon, authenticated;
grant execute on function public.content_request_staff(uuid, text, text, date, text[], jsonb, text) to service_role;

-- The open requests and those of the last 30 days, for the ops dashboard: what was asked and said, never who by name.
create function diag.ops_content_requests() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(public._content_request_view(r) || jsonb_build_object('orgId', r.org_id, 'orgName', public.org_name(r.org_id))
    order by (r.ended_at is null) desc, r.sent_at), '[]'::jsonb)
  from (select * from public.content_requests c where c.ended_at is null or c.ended_at > now() - interval '30 days' order by (c.ended_at is null) desc, c.sent_at limit 100) r;
$$;
revoke all on function diag.ops_content_requests() from public;
grant execute on function diag.ops_content_requests() to diag_reader;

-- ---- the emails and the files' end (the app Worker's ten-minute tick) --------------

-- Answers of LangQuest not yet sent by email, to those who asked for that: at most three tries over two days.
create function public.content_emails_claim(p_limit int)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_out jsonb;
begin
  if public.caller_id() is not null then raise exception 'service role only' using errcode = '42501'; end if;
  with picked as (
      select m.id from public.content_request_messages m join public.content_requests r on r.id = m.request_id
       where m.from_team and m.emailed_at is null and r.by_email and m.email_tries < 3 and m.at > now() - interval '2 days'
         and (m.email_claim is null or m.email_claim < now() - interval '15 minutes')
       order by m.at limit greatest(1, least(coalesce(p_limit, 10), 50)) for update of m skip locked
    ), claimed as (
      update public.content_request_messages m set email_claim = now(), email_tries = m.email_tries + 1 from picked where m.id = picked.id returning m.*
    )
    select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'to', u.email, 'language', r.ui_language, 'body', c.body, 'step', c.step, 'dueOn', c.due_on) order by c.at), '[]'::jsonb) into v_out
    from claimed c join public.content_requests r on r.id = c.request_id join auth.users u on u.id::text = r.asked_by where coalesce(u.email, '') <> '';
  return v_out;
end $$;
revoke all on function public.content_emails_claim(int) from public, anon, authenticated;
grant execute on function public.content_emails_claim(int) to service_role;

create function public.content_emails_sent(p_ids uuid[])
returns void language sql security definer set search_path = '' as $$
  update public.content_request_messages set emailed_at = now() where id = any (p_ids);
$$;
revoke all on function public.content_emails_sent(uuid[]) from public, anon, authenticated;
grant execute on function public.content_emails_sent(uuid[]) to service_role;

-- The requests whose files go now: ended 30 days ago, or never sent within 2 days. [{"orgId", "id", "hashes"}]
create function public.content_files_due(p_limit int)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('orgId', x.org_id, 'id', x.request_id, 'hashes', x.hashes)), '[]'::jsonb) from (
    select f.org_id, f.request_id, jsonb_agg(f.hash) as hashes from public.content_request_files f
      left join public.content_requests r on r.id = f.request_id
     group by f.org_id, f.request_id, r.id, r.ended_at
    having (r.id is null and max(f.at) < now() - interval '2 days') or r.ended_at < now() - interval '30 days'
     limit greatest(1, least(coalesce(p_limit, 5), 20))) x;
$$;
revoke all on function public.content_files_due(int) from public, anon, authenticated;
grant execute on function public.content_files_due(int) to service_role;

create function public.content_files_gone(p_request uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.content_request_files where request_id = p_request;
  update public.content_requests set files_gone_at = now() where id = p_request;
end $$;
revoke all on function public.content_files_gone(uuid) from public, anon, authenticated;
grant execute on function public.content_files_gone(uuid) to service_role;

-- ---- the bell ---------------------------------------------------------------------

-- The projection's pass turns off an organization's rows that it does not
-- send. These it never sends: only a request's own answers make and end them.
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
      where n.org_id = p_org and n.language_id is null and n.active and n.kind <> 'content_request'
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

-- ---- the ops dashboard's record ----------------------------------------------------

do $$ declare v_def text; v_names text[]; begin
  select pg_get_constraintdef(c.oid) into v_def
  from pg_constraint c where c.conrelid = 'ops.actions'::regclass and c.conname = 'actions_action_check';
  if v_def is null then raise exception 'ops.actions has no actions_action_check to add to'; end if;
  if v_def ~ '''\{' then
    v_names := string_to_array(substring(v_def from '''\{([^}]*)\}'''), ',');
  else
    select array_agg(m[1]) into v_names from regexp_matches(v_def, '''([a-z_]+)''', 'g') m;
  end if;
  if coalesce(array_length(v_names, 1), 0) < 10 then raise exception 'read only % names from %', coalesce(array_length(v_names, 1), 0), v_def; end if;
  v_names := array(select distinct x from unnest(v_names || array['content_close', 'content_files', 'content_making', 'content_ready', 'content_say']) x order by x);
  alter table ops.actions drop constraint if exists actions_action_check;
  execute format('alter table ops.actions add constraint actions_action_check check (action = any (%L::text[]))', v_names);
end $$;
