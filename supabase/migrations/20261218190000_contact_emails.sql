-- Emails to contact@langquest.org on the ops dashboard
-- (docs/decisions/2026-12-18-the-contact-address-and-its-emails-on-the-dashboard.md).
--
-- contact@langquest.org is the address the app, the privacy policy and the stores give people. Its mailbox is
-- at MXroute. Caleb Koster, 2026-12-18: "Make it so that emails dropped into here are sent to the dashboard."
--
-- 1. ops.contact_emails keeps a copy of each email in the mailbox's inbox: who sent it, to whom, the subject, the
--    text, and each attached file's name, type and size (never the file). The mailbox keeps the email itself.
-- 2. ops.contact_mailboxes keeps when the job last read each mailbox, and what went wrong if it could not.
-- 3. .github/workflows/contact-emails.yml reads the inbox every 10 minutes (scripts/contact-emails.mjs) and sends
--    what is new through the app Worker's door (/api/contact-emails), which lets in that workflow on main by its
--    OIDC token: ops_contact_emails_seen() says which emails the dashboard has, ops_contact_emails_put() keeps
--    the new ones. The same email again changes nothing.
-- 4. diag.ops_contact_emails() hands the last 90 days to the dashboard's User reports page. Emails are there:
--    the page is for LangQuest staff only.
-- 5. Each copy is deleted a year after it arrived (pg_cron langquest-purge-contact-emails), as the privacy
--    policy says.
-- 6. Claude's read-only logins (docs/production-reads.md) never read an address. agent_reader reads the subject
--    and text only through masked.contact_emails, with emails, phone numbers and IP addresses taken out.

create table if not exists ops.contact_emails (
  id bigint generated always as identity primary key,
  -- The mailbox and the email's place in its inbox: IMAP's UIDVALIDITY and UID name one email for good.
  mailbox text not null check (mailbox ~ '^[a-z0-9._-]+@[a-z0-9.-]+\.[a-z]{2,}$'),
  uid_validity bigint not null check (uid_validity > 0),
  uid bigint not null check (uid > 0),
  -- The Message-ID header, without its angle brackets.
  message_id text check (message_id is null or length(message_id) <= 300),
  -- When the mailbox received it (IMAP's INTERNALDATE), and the Date the sender's program wrote.
  received_at timestamptz not null,
  sent_at timestamptz,
  sender_name text check (sender_name is null or length(sender_name) <= 200),
  sender_email text check (sender_email is null or length(sender_email) <= 254),
  -- Reply-To, when the sender asked for answers at another address.
  reply_email text check (reply_email is null or length(reply_email) <= 254),
  -- To and Cc: [{ name, address }], at most 50.
  recipients jsonb not null default '[]'::jsonb check (jsonb_typeof(recipients) = 'array' and jsonb_array_length(recipients) <= 50),
  subject text not null default '' check (length(subject) <= 500),
  -- The text: the plain-text part, or the HTML part's words. Cut at 20,000 characters (cut says so).
  body text not null default '' check (length(body) <= 20000),
  cut boolean not null default false,
  -- Each attached file: [{ name, type, bytes }], at most 50. The file itself stays in the mailbox.
  files jsonb not null default '[]'::jsonb check (jsonb_typeof(files) = 'array' and jsonb_array_length(files) <= 50),
  at timestamptz not null default now(),
  unique (mailbox, uid_validity, uid)
);
create index if not exists contact_emails_received on ops.contact_emails (received_at desc);
alter table ops.contact_emails enable row level security;
revoke all on ops.contact_emails from public, anon, authenticated;

create table if not exists ops.contact_mailboxes (
  mailbox text primary key check (mailbox ~ '^[a-z0-9._-]+@[a-z0-9.-]+\.[a-z]{2,}$'),
  uid_validity bigint check (uid_validity is null or uid_validity > 0),
  -- The last time the job asked which emails are new: it read the inbox then.
  read_at timestamptz not null default now(),
  -- When it last could not read the inbox, and why (the job's words, never an email's).
  failed_at timestamptz,
  failure text check (failure is null or length(failure) <= 300)
);
alter table ops.contact_mailboxes enable row level security;
revoke all on ops.contact_mailboxes from public, anon, authenticated;

-- The default privileges give both read-only logins every new ops table. An address and a name are personal, and
-- the subject and text are what a person typed: claude_reader reads the subject, text and files' names whole, as it
-- reads feedback; agent_reader reads the subject and text only through masked.contact_emails.
revoke select on ops.contact_emails from claude_reader, agent_reader;
grant select (id, mailbox, uid_validity, uid, received_at, sent_at, subject, body, cut, files, at) on ops.contact_emails to claude_reader;
grant select (id, mailbox, uid_validity, uid, received_at, sent_at, cut, at) on ops.contact_emails to agent_reader;
create or replace view masked.contact_emails as
  select id, mailbox, received_at, sent_at, masked.personal(subject) as subject, masked.personal(body) as body, cut,
         jsonb_array_length(files) as file_count, sender_email is not null as has_sender, at
    from ops.contact_emails;
grant select on masked.contact_emails to agent_reader, claude_reader;

-- 3a. From the job: which of these UIDs the dashboard has not kept yet; and the job read the mailbox now.
--     p: { mailbox, uidValidity, uids: [..] }, at most 5,000 UIDs. Answers the UIDs that are new, in order.
create or replace function public.ops_contact_emails_seen(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_mailbox text := lower(p->>'mailbox');
  v_validity bigint := (p->>'uidValidity')::bigint;
begin
  if jsonb_typeof(p->'uids') <> 'array' or jsonb_array_length(p->'uids') > 5000 then
    raise exception 'uids: at most 5000' using errcode = '22023';
  end if;
  insert into ops.contact_mailboxes as m (mailbox, uid_validity, read_at) values (v_mailbox, v_validity, now())
    on conflict (mailbox) do update set uid_validity = excluded.uid_validity, read_at = now();
  return coalesce((
    select jsonb_agg(u.uid order by u.uid)
      from (select distinct (value #>> '{}')::bigint as uid from jsonb_array_elements(p->'uids')) u
     where not exists (select 1 from ops.contact_emails e
                        where e.mailbox = v_mailbox and e.uid_validity = v_validity and e.uid = u.uid)
  ), '[]'::jsonb);
end $$;
revoke all on function public.ops_contact_emails_seen from public, anon, authenticated;
grant execute on function public.ops_contact_emails_seen to service_role;

-- 3b. From the job: the new emails, at most 50. { mailbox, uidValidity, emails: [{ uid, messageId, receivedAt,
--     sentAt, senderName, senderEmail, replyEmail, recipients, subject, body, cut, files }] }. Answers how many it kept.
create or replace function public.ops_contact_emails_put(p jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_mailbox text := lower(p->>'mailbox');
  v_validity bigint := (p->>'uidValidity')::bigint;
  e jsonb;
  v_count int := 0;
begin
  if jsonb_typeof(p->'emails') <> 'array' or jsonb_array_length(p->'emails') > 50 then
    raise exception 'emails: at most 50' using errcode = '22023';
  end if;
  for e in select value from jsonb_array_elements(p->'emails') loop
    insert into ops.contact_emails (mailbox, uid_validity, uid, message_id, received_at, sent_at, sender_name, sender_email,
        reply_email, recipients, subject, body, cut, files)
    values (v_mailbox, v_validity, (e->>'uid')::bigint, nullif(e->>'messageId', ''), (e->>'receivedAt')::timestamptz,
        nullif(e->>'sentAt', '')::timestamptz, nullif(e->>'senderName', ''), nullif(lower(e->>'senderEmail'), ''),
        nullif(lower(e->>'replyEmail'), ''), coalesce(e->'recipients', '[]'::jsonb), coalesce(e->>'subject', ''),
        coalesce(e->>'body', ''), coalesce((e->>'cut')::boolean, false), coalesce(e->'files', '[]'::jsonb))
    on conflict (mailbox, uid_validity, uid) do nothing;
    if found then v_count := v_count + 1; end if;
  end loop;
  return v_count;
end $$;
revoke all on function public.ops_contact_emails_put from public, anon, authenticated;
grant execute on function public.ops_contact_emails_put to service_role;

-- 3c. From the job: it could not read the mailbox (sign-in refused, no password, the server did not answer).
create or replace function public.ops_contact_emails_failed(p_mailbox text, p_failure text) returns void
language sql security definer set search_path = '' as $$
  insert into ops.contact_mailboxes as m (mailbox, read_at, failed_at, failure)
    values (lower(p_mailbox), '-infinity', now(), left(p_failure, 300))
    on conflict (mailbox) do update set failed_at = now(), failure = left(p_failure, 300)
$$;
revoke all on function public.ops_contact_emails_failed from public, anon, authenticated;
grant execute on function public.ops_contact_emails_failed to service_role;

-- 4. For the dashboard: the emails of the last 90 days, the newest first (at most 200), how many there were, and
--    each mailbox's last read.
create or replace function diag.ops_contact_emails() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'emails', coalesce((select jsonb_agg(jsonb_build_object(
        'id', e.id, 'mailbox', e.mailbox, 'receivedAt', e.received_at, 'sentAt', e.sent_at,
        'senderName', e.sender_name, 'senderEmail', e.sender_email, 'replyEmail', e.reply_email,
        'recipients', e.recipients, 'subject', e.subject, 'body', e.body, 'cut', e.cut, 'files', e.files
      ) order by e.received_at desc, e.id desc)
      from (select * from ops.contact_emails where received_at > now() - interval '90 days'
            order by received_at desc, id desc limit 200) e), '[]'::jsonb),
    'total', (select count(*) from ops.contact_emails where received_at > now() - interval '90 days'),
    'week', (select count(*) from ops.contact_emails where received_at > now() - interval '7 days'),
    'mailboxes', coalesce((select jsonb_agg(jsonb_build_object('mailbox', m.mailbox,
        'readAt', case when m.read_at = '-infinity' then null else m.read_at end,
        'failedAt', m.failed_at, 'failure', m.failure) order by m.mailbox)
      from ops.contact_mailboxes m), '[]'::jsonb)
  )
$$;
revoke all on function diag.ops_contact_emails from public;
grant execute on function diag.ops_contact_emails to diag_reader;

-- 5. Each night: a copy that arrived a year ago or more goes (the privacy policy says so).
create or replace function ops.contact_emails_expire() returns int
language sql security definer set search_path = '' as $$
  with gone as (delete from ops.contact_emails where received_at < now() - interval '1 year' returning 1)
  select count(*)::int from gone
$$;
revoke all on function ops.contact_emails_expire from public, anon, authenticated;

do $$
begin
  perform cron.unschedule(j.jobid) from cron.job j where j.jobname = 'langquest-purge-contact-emails';
  perform cron.schedule('langquest-purge-contact-emails', '57 3 * * *', $job$ select ops.contact_emails_expire(); $job$);
end $$;
