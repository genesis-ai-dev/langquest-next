-- Staff marks on reports and contact emails, Turn into an issue, and the watch reading the emails (migration
-- 20261221170000_report_marks.sql, docs/decisions/2026-12-21-staff-mark-reports-and-emails-and-the-watch-reads-emails.md):
-- a mark is the newest row and sets a report's Seen and Done; the watch hands an email without its sender and with
-- every word we do not know hidden, and stops once staff resolve it or an issue holds it; Turn into an issue keeps the
-- issue as the watch keeps one, which the fix team then takes first; the dashboard reads each mark; and nobody signed
-- in reads or writes a mark. Run by `npm run db:test`. Every write rolls back.
\set ON_ERROR_STOP on
begin;
-- Each issue the watch names here is on the issues list too, as in production (ops.issues says how it is).
create function pg_temp.on_the_list() returns trigger language plpgsql as $$
begin
  if new.issue is not null then
    insert into ops.issues (number, title, state, state_type, created_at, updated_at)
      values (ops.issue_number(new.issue), coalesce(new.title, 'An issue'), 'Backlog', 'backlog', now() - interval '1 day', now() - interval '1 day') on conflict do nothing;
  end if;
  return new;
end $$;
create trigger a_on_the_list before insert on ops.user_issues for each row execute function pg_temp.on_the_list();
create trigger a_on_the_list before insert on ops.research_items for each row execute function pg_temp.on_the_list();

do $$ declare
  v jsonb; r text; item jsonb;
  fb uuid := '0f000000-0000-4000-8000-0000000000a1';
  mail bigint;
  other bigint;
  made int;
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
  assert item::text not like '%@%' and item::text !~* '\m(ana|sender)\M' and item::text !~ '555|0712|345', 'never who sent it: no address, no number, no signature (LAN-659): ' || (item->'email')::text;
  assert item->'email'->>'body' = E'Every time I tap Record it closes. Call me on [hidden] or write to [hidden]\nThanks, [hidden]\n[hidden]', 'the rest of the text stays: ' || (item->'email'->>'body');
  assert (select m.body = item->'email'->>'body' and m.subject = 'The app crashes' from masked.contact_emails m where m.id = mail), 'a read-only login reads the same words';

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
  assert v->>'subject' = 'The app crashes' and v->>'text' like '%[hidden]%' and v::text not like '%@example.org%' and v::text !~* '\m(ana|sender)\M' and v::text !~ '0712|345 678', 'the issue holds no address, number or signature';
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

  -- An issue made from an email loses its words, its subject and its title a year after the email arrived (LAN-661).
  made := (public.ops_issue_new(jsonb_build_object('title', 'User issue: The app crashes', 'description',
    E'A staff member turned this into an issue from the ops dashboard''s User reports page.\n\n**Sent to the contact address** on Dec 1, 10:00 AM PT, subject “The app crashes”. Who sent it is on the [ops dashboard](https://app.langquest.org), User reports, never here.\n\n> Every time I tap Record\n> it closes\n\nWith 1 attached file: [ops dashboard](https://app.langquest.org).\n\n+++ Agent notes\n\n- `email:'
    || mail || E'`\n\n+++'))->>'number')::int;
  update ops.user_issues set issue = 'LAN-' || made where key = 'email:' || mail;
  perform ops.contact_emails_expire();
  assert (select title = 'User issue: The app crashes' and description ~ 'it closes' from ops.issues where number = made), 'a kept email keeps its words in the issue';
  update ops.contact_emails set received_at = now() - interval '2 years' where id = mail;
  perform ops.contact_emails_expire();
  assert (select title || description !~ 'crashes|Record|it closes' and description ~ 'With 1 attached file' from ops.issues where number = made), 'the words go with the email';
  assert not exists (select 1 from ops.issue_events e where e.issue = made and concat(e.from_title, e.to_title) ~ 'crashes'), 'and from the issue''s history';
  assert (select title !~ 'crashes' from ops.user_issues where key = 'email:' || mail), 'and from the watch''s row';

  -- A comment from YouTube goes from its issue after its 30 days; a note of the team stays.
  insert into ops.tutorial_inputs (kind, ref, channel_id, language, youtube_id, text, at)
    values ('comment', 'UgxSmokeComment1', 'UC' || repeat('a', 22), 'en', 'abcdefghijk', 'too fast', now() - interval '29 days');
  made := (public.ops_issue_new(jsonb_build_object('title', 'Slow the video', 'description',
    E'Slow it.\n\nWhat it answers:\n\nA comment on the English channel, 2026-12-01 (https://www.youtube.com/watch?v=abcdefghijk&lc=UgxSmokeComment1):\n\n> too fast\n\nA note on the ops dashboard, 2026-12-02:\n\n> the team agrees\n'))->>'number')::int;
  perform ops.copied_words_go();
  assert (select description ~ '> too fast' from ops.issues where number = made), 'a kept comment stays in the issue';
  update ops.tutorial_inputs set at = now() - interval '31 days' where ref = 'UgxSmokeComment1';
  perform ops.tutorial_comments_expire();
  assert (select description !~ 'too fast' and description ~ '> the team agrees' from ops.issues where number = made), 'the comment goes, the note stays';
  assert ops.copied_words_go() = 0, 'a second look changes nothing';
  -- A text somebody edited, so its quotes and kinds do not match: no quote stays when one original is gone.
  assert ops.words_kept(E'**Sent from help mode** on x\n\n> one\n\n**Sent from help mode** on y\n\n> two\n\n- `feedback:' || fb || E'`\n') ~ '> one.*> two', 'kept while the original is';
  assert ops.words_kept(E'**Sent from help mode** on x\n\n> one\n\n**Sent from help mode** on y\n\n> two\n\n- `feedback:0f000000-0000-4000-8000-0000000000ff`\n') !~ '> (one|two)', 'both go';

  -- The words of the User reports page, kept with a question to Claude, go once it has its answer.
  insert into ops.card_questions (card, page, title, context, text, by, answered_at, result) values
    ('page:userreports', 'userreports', 'User reports', 'it closes, says Ana', 'Which is urgent?', fb, now(), 'none'),
    ('page:userreports', 'userreports', 'User reports', 'it closes, says Ana', 'And now?', fb, null, null),
    ('page:nightly', 'nightly', 'Nightly', 'all passed', 'Why?', fb, now(), 'none');
  delete from diag.feedback where id = fb;
  assert (select array_agg(q.context order by q.text) from ops.card_questions q where q.by = fb) = array['it closes, says Ana', '', 'all passed'],
    'only an answered question about people''s words loses them';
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
