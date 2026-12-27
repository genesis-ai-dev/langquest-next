-- Staff marks on reports and contact emails, Turn into an issue, and the watch reading the emails (migration
-- 20261221170000_report_marks.sql, docs/decisions/2026-12-21-staff-mark-reports-and-emails-and-the-watch-reads-emails.md):
-- a mark is the newest row and sets a report's Seen and Done; the watch hands an email without its sender and with
-- addresses and phone numbers out, and stops once staff resolve it or an issue holds it; Turn into an issue keeps the
-- issue as the watch keeps one, which the fix team then takes first; the dashboard reads each mark; and nobody signed
-- in reads or writes a mark. Run by `npm run db:test`. Every write rolls back.
\set ON_ERROR_STOP on
begin;

do $$ declare
  v jsonb; r text; item jsonb;
  fb uuid := '0f000000-0000-4000-8000-0000000000a1';
  mail bigint;
  other bigint;
begin
  insert into diag.feedback (id, profile_id, kind, body, install_id) values (fb, 'marks-smoke-person', 'idea', 'Add a dark mode', 'inst-marks-1');
  insert into ops.contact_emails (mailbox, uid_validity, uid, received_at, sender_name, sender_email, subject, body)
    values ('contact@langquest.org', 1, 9101, now() - interval '1 hour', 'Ana Sender', 'ana@example.org', 'The app crashes',
            E'Every time I tap Record it closes. Call me on +1 555 123 4567 or write to ana@example.org.\nThanks, ana\nAna Sender, 0712 345 678')
    returning id into mail;
  insert into ops.contact_emails (mailbox, uid_validity, uid, received_at, sender_email, subject, body)
    values ('contact@langquest.org', 1, 9102, now() - interval '2 hours', 'noreply-dmarc@google.com', 'Report domain: langquest.org', 'A report')
    returning id into other;

  -- The watch hands each email with the problems people sent: never who sent it, the text masked.
  v := public.ops_user_issue_watch();
  select x into item from jsonb_array_elements(v->'look') x where x->>'key' = 'email:' || mail;
  assert item is not null, 'the watch hands the email';
  assert item->>'family' = 'email' and (item->>'people')::int = 1, 'one person sent it';
  assert item->'email'->>'subject' = 'The app crashes', 'with its subject';
  assert item::text not like '%ana@example.org%' and item::text not like '%Ana Sender%' and item::text not like '%555 123%', 'never who sent it, addresses and numbers out';
  assert item->'email'->>'body' like '%[email]%' and item->'email'->>'body' like '%[number]%', 'the text says where they were';

  -- The signature under the text too: the sender's name in any case, and a number in a local style (LAN-659).
  assert item::text !~* '\mana\M' and item::text not like '%Sender%' and item::text not like '%345 678%', 'no signature of who sent it';
  assert item->'email'->>'body' like E'Every time I tap Record it closes.%Thanks, [name]\n[name], [number]', 'the rest of the text stays';
  assert (select m.body = item->'email'->>'body' from masked.contact_emails m where m.id = mail), 'a read-only login reads the same words';

  -- A mark: the newest row wins, a report's Seen and Done follow it, and Open undoes Done.
  assert public.ops_report_mark('report', fb::text, 'in_progress', 'staff-1') = 'marked', 'marks a report';
  assert (select seen_at is not null and done_at is null from diag.feedback where id = fb), 'in progress is seen';
  assert public.ops_report_mark('report', fb::text, 'archived', 'staff-1') = 'marked', 'archives a report';
  assert (select done_at is not null from diag.feedback where id = fb), 'archived is done';
  assert ops.report_mark_now('report', fb::text) = 'archived', 'the newest mark is its mark';
  assert public.ops_report_mark('report', fb::text, 'open', 'staff-1') = 'marked', 'opens it again';
  assert (select done_at is null from diag.feedback where id = fb), 'open is not done';
  assert public.ops_report_mark('report', '0f000000-0000-4000-8000-0000000000ff', 'resolved', 'staff-1') = 'not_found', 'no such report';
  assert public.ops_report_mark('email', '999999999', 'resolved', 'staff-1') = 'not_found', 'no such email';
  assert public.ops_report_mark('email', 'drop table', 'resolved', 'staff-1') = 'not_found', 'not an id';
  begin
    perform public.ops_report_mark('email', mail::text, 'deleted', 'staff-1');
    raise exception 'took a mark that is not one';
  exception when invalid_parameter_value then null; end;

  -- An email staff resolved goes no more to the watch.
  assert public.ops_report_mark('email', other::text, 'resolved', 'staff-1') = 'marked', 'marks an email';
  v := public.ops_user_issue_watch();
  assert not exists (select 1 from jsonb_array_elements(v->'look') x where x->>'key' = 'email:' || other), 'a resolved email goes no more to the watch';

  -- Turn into an issue: what the issue may say (masked, no sender), then the issue kept as the watch keeps one.
  v := public.ops_report_for_issue('email', mail::text);
  assert v->>'subject' = 'The app crashes' and v->>'text' like '%[email]%' and v::text not like '%ana@example.org%', 'the issue gets the text masked';
  assert v::text !~* '\mana\M' and v::text not like '%Sender%' and v::text not like '%345 678%', 'the issue holds no signature';
  assert v->>'issue' is null, 'in no issue yet';
  assert public.ops_report_for_issue('report', '0f000000-0000-4000-8000-0000000000ff') is null, 'nothing for no report';
  assert public.ops_report_filed('email', mail::text, 'LAN-9101', 'https://linear.app/frontierrandd/issue/LAN-9101', 'The app crashes') = 'filed', 'keeps the issue';
  assert public.ops_report_filed('email', mail::text, 'LAN-9102', 'https://linear.app/frontierrandd/issue/LAN-9102', 'Again') = 'has_issue', 'a second tap changes nothing';
  assert public.ops_report_for_issue('email', mail::text)->>'issue' = 'LAN-9101', 'it is in its issue';
  v := public.ops_user_issue_watch();
  assert not exists (select 1 from jsonb_array_elements(v->'look') x where x->>'key' = 'email:' || mail), 'the watch does not judge it again';
  -- The fix team takes it first: a person sent it, and Claude never tried it.
  v := public.ops_user_issue_order();
  assert exists (select 1 from jsonb_array_elements(v) x where x->>'issue' = 'LAN-9101' and (x->>'sent')::boolean and x->>'from' = 'untried'), 'the fix team takes it, as sent';
  assert public.ops_report_filed('report', fb::text, 'LAN-9103', 'https://linear.app/frontierrandd/issue/LAN-9103', 'Add a dark mode') = 'filed', 'an idea can be an issue too';

  -- The dashboard reads each mark, and each email's issue.
  v := diag.ops_contact_emails();
  select x into item from jsonb_array_elements(v->'emails') x where (x->>'id')::bigint = mail;
  assert item->>'issue' = 'LAN-9101' and item->>'verdict' = 'filed', 'an email shows its issue';
  select x into item from jsonb_array_elements(v->'emails') x where (x->>'id')::bigint = other;
  assert item->>'mark' = 'resolved' and item->>'markedAt' is not null, 'an email shows its mark';
  v := diag.ops_user_reports();
  select x into item from jsonb_array_elements(v->'reports') x where x->>'id' = fb::text;
  assert item->>'mark' = 'open' and item->>'issue' = 'LAN-9103', 'a report shows its mark and its issue';

  -- A purged email takes its marks with it.
  update ops.contact_emails set received_at = now() - interval '2 years' where id = other;
  perform ops.contact_emails_expire();
  assert not exists (select 1 from ops.report_marks m where m.source = 'email' and m.item = other::text), 'the marks go with the email';
end $$;

-- What masked.email_words takes out of an email, and what stays so the problem can still be read (LAN-659).
do $$ declare c record; got text; begin
  for c in select * from (values
    ('0712345678', null, '[number]'), ('Tel:0712 345 678.', null, 'Tel:[number].'), ('(071) 234-5678', null, '[number]'),
    ('mobile-0712345678', null, 'mobile-[number]'), ('255712345678', null, '[number]'), ('00255 712 345 678', null, '[number]'),
    ('06 12 34 56 78', null, '[number]'), ('12-34-56-78-90', null, '[number]'), ('8 (912) 345-67-89', null, '[number]'),
    ('555-1234 or 7123 4567', null, '[number] or [number]'), ('+255 712 345 678', null, '[number]'),
    ('on 2026-12-21 16:12:41, 21.12.2026, 12/21/2026', null, 'on 2026-12-21 16:12:41, 21.12.2026, 12/21/2026'),
    ('2025-2026, version 1.24.3, Exodus 12:16-18, 40 verses', null, '2025-2026, version 1.24.3, Exodus 12:16-18, 40 verses'),
    ('id 12345678-1234-4000-8000-000000000001', null, 'id 12345678-1234-4000-8000-000000000001'),
    ('I am ANA SENDER.', 'Ana Sender', 'I am [name].'), ('Anagram, banana', 'Ana Sender', 'Anagram, banana'),
    ('Sender, Ana', '"Sender, Ana"', '[name]'), ('Li says li', 'Li Wei', '[name] says li'), ('O''Brien (x', 'O''Brien (x', '[name] (x'),
    ('我是张伟明。', '张伟明', '我是[name]。'), ('मैं सीता हूँ', 'सीता', 'मैं [name] हूँ'), ('José wrote', 'José', '[name] wrote'),
    ('The LangQuest app stops', 'The LangQuest Team', 'The LangQuest app stops'), ('a.b*c', '.*', 'a.b*c'),
    ('no name given', null, 'no name given'), ('', 'Ana', ''), (null, 'Ana', null)
  ) as x(t, sender, want) loop
    got := masked.email_words(c.t, c.sender);
    if got is distinct from c.want then raise exception 'masked.email_words(%, %) is %, not %', c.t, c.sender, got, c.want; end if;
  end loop;
end $$;

-- Nobody signed in reads the marks or marks anything.
savepoint walls;
set local role authenticated;
do $$ begin
  begin
    perform 1 from ops.report_marks;
    raise exception 'authenticated read ops.report_marks';
  exception when insufficient_privilege then null; end;
  begin
    perform public.ops_report_mark('email', '1', 'resolved', 'x');
    raise exception 'authenticated marked an email';
  exception when insufficient_privilege then null; end;
  begin
    perform public.ops_report_filed('email', '1', 'LAN-1', 'https://linear.app/x', 'x');
    raise exception 'authenticated filed an issue';
  exception when insufficient_privilege then null; end;
end $$;
rollback to savepoint walls;
grant diag_reader to postgres;
set local role diag_reader;
select diag.ops_contact_emails() is not null as reads_the_emails, diag.ops_user_reports() is not null as reads_the_reports;
reset role;

rollback;
