-- What a person wrote goes from the issues list when the original goes (docs/diagnostics.md "Copied words go with the
-- original", LAN-661).
--
-- The privacy policy says: feedback stays one year, or until the person deletes their account; the copy of an email on
-- the staff page stays one year; a comment copied from our YouTube videos stays 30 days. Each original goes on time
-- (_delete_account, diag.feedback_prune, ops.contact_emails_expire, ops.tutorial_comments_expire). But an issue about
-- it quotes the words (scripts/user-issues-text.mjs factsOf, apps/web/worker/reportActions.ts reportIssueOf,
-- server/tutorialFeedback.ts issueOf), and nothing took that quote out of ops.issues and ops.issue_comments.
--
-- 1. ops.words_kept(text): an issue's text or a comment, with each quote whose original is gone taken out. The issue,
--    its summary, its kinds and its history stay.
-- 2. ops.copied_words_go(): does that for every issue and comment. A question to Claude from a page that shows what
--    people wrote keeps that page's words too (ops.card_questions.context): they go once the question has its answer.
-- 3. A trigger on each of the three tables runs it in the same transaction as the delete, whoever deletes. The nightly
--    expiry of the emails runs it too, for an issue filed in the minutes after its original went.
-- 4. Once now, for what is gone already.

-- 1. A quote is the lines that start with ">" under the line that says where the words came from. In one text the
-- reports and emails stand in the order of their lines under "Kinds", so the third quote is the third kind's. When
-- their numbers differ (somebody edited the text), one original that is gone takes every quote of the text with it.
create or replace function ops.words_kept(p_text text) returns text
language plpgsql stable set search_path = '' as $$
declare
  c_gone constant text := '> (What this person wrote was deleted, as the privacy policy promises.)';
  c_quote constant text := '^>[^\n]*(?:\n>[^\n]*)*';
  v_gone boolean[];
  v_parts text[];
  v_part text;
  v_sent int;
  v_at int := 0;
  v_ref text;
  v_out text := '';
begin
  if p_text is null then return null; end if;

  select coalesce(array_agg(case when k.m[1] = 'feedback'
      then not exists (select 1 from diag.feedback f where f.id::text = k.m[2])
      else not exists (select 1 from ops.contact_emails e where e.id::text = k.m[2]) end order by k.n), '{}')
    into v_gone
    from regexp_matches(p_text, '^[-*] `(feedback|email):([0-9a-f-]+)`\s*$', 'gn') with ordinality k(m, n);

  v_parts := regexp_split_to_array(p_text, '(?=^(?:\*\*Sent (?:from help mode|to the contact address)\*\*|A comment on the [^\n]* channel, \d{4}-\d\d-\d\d))', 'n');
  select count(*) into v_sent from unnest(v_parts) x where x like '**Sent %';

  foreach v_part in array v_parts loop
    if v_part like '**Sent %' then
      v_at := v_at + 1;
      if (case when v_sent = cardinality(v_gone) then v_gone[v_at] else true = any (v_gone) end) then
        -- The words, an email's subject, and what that person's phone did just before.
        v_part := regexp_replace(v_part, '^([^\n]*), subject “[^\n]*”(\. Who sent it)', '\1\2');
        v_part := regexp_replace(v_part, c_quote, c_gone, 'n');
        v_part := regexp_replace(v_part, '\n+\*\*That phone in the half hour before\*\*\n+[-*] [^\n]*(?:\n[-*] [^\n]*)*', '');
      end if;
    elsif v_part ~ '^A comment on the [^\n]* channel, \d{4}-\d\d-\d\d' then
      -- The comment by its id in the link; a comment with no link by its day.
      v_ref := substring(v_part from '^[^\n]*[?&]lc=([A-Za-z0-9_.-]+)');
      if not exists (select 1 from ops.tutorial_inputs i where i.kind = 'comment'
          and case when v_ref is not null then i.ref = v_ref
              else (i.at at time zone 'utc')::date::text = substring(v_part from ' channel, (\d{4}-\d\d-\d\d)') end) then
        v_part := regexp_replace(v_part, c_quote, c_gone, 'n');
      end if;
    end if;
    v_out := v_out || v_part;
  end loop;
  return v_out;
end $$;
revoke all on function ops.words_kept from public, anon, authenticated;

-- 2. Every issue and comment that quotes somebody; how many changed. An issue made with "Turn into an issue" has the
-- person's first line as its title, so that title goes too, here and in the issue's history (ops.issue_follow brings
-- the watch's row along). When an issue last changed stays as it was: nobody worked on it.
create or replace function ops.copied_words_go() returns int
language plpgsql security definer set search_path = '' as $$
declare
  c_staff constant text := 'A staff member turned this into an issue from the ops dashboard''s User reports page.';
  c_title constant text := 'User issue: Something a person sent, deleted since';
  r record;
  v_title text;
  v_count int := 0;
begin
  for r in
    select x.number, x.description, x.kept from (
      select i.number, i.description, ops.words_kept(i.description) as kept from ops.issues i
      where i.description like '%**Sent from help mode**%' or i.description like '%**Sent to the contact address**%'
        or i.description like '%A comment on the %') x
    where x.kept is distinct from x.description
  loop
    update ops.issues set description = r.kept where number = r.number;
    v_count := v_count + 1;
    if starts_with(r.description, c_staff) then
      select e.to_title into v_title from ops.issue_events e where e.issue = r.number and e.to_title is not null order by e.at limit 1;
      update ops.issues set title = c_title where number = r.number and title = v_title;
      update ops.issue_events set from_title = c_title where issue = r.number and from_title = v_title;
      update ops.issue_events set to_title = c_title where issue = r.number and to_title = v_title;
    end if;
  end loop;

  for r in
    select x.id, x.kept from (
      select c.id, c.body, ops.words_kept(c.body) as kept from ops.issue_comments c
      where c.body like '%**Sent from help mode**%' or c.body like '%**Sent to the contact address**%') x
    where x.kept is distinct from x.body
  loop
    update ops.issue_comments set body = r.kept where id = r.id;
    v_count := v_count + 1;
  end loop;

  -- Only the run that answers reads these words. The pages are those of ops_card_questions_waiting().
  update ops.card_questions q set context = ''
    where q.context <> '' and (q.answered_at is not null or q.at < now() - interval '7 days')
      and q.page in ('userreports', 'support', 'people', 'teamemails', 'access', 'roadmap', 'tutorials', 'lookup', 'start');
  return v_count;
end $$;
revoke all on function ops.copied_words_go from public, anon, authenticated;

-- 3. With the original, in one transaction.
create or replace function ops.original_gone() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from gone) then perform ops.copied_words_go(); end if;
  return null;
end $$;
revoke all on function ops.original_gone from public, anon, authenticated;

drop trigger if exists words_go on diag.feedback;
create trigger words_go after delete on diag.feedback
  referencing old table as gone for each statement execute function ops.original_gone();
drop trigger if exists words_go on ops.contact_emails;
create trigger words_go after delete on ops.contact_emails
  referencing old table as gone for each statement execute function ops.original_gone();
drop trigger if exists words_go on ops.tutorial_inputs;
create trigger words_go after delete on ops.tutorial_inputs
  referencing old table as gone for each statement execute function ops.original_gone();

-- As 20261221170000_report_marks.sql made it, and then the copied words, each night.
create or replace function ops.contact_emails_expire() returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_count int;
begin
  with gone as (delete from ops.contact_emails where received_at < now() - interval '1 year' returning 1)
  select count(*)::int into v_count from gone;
  delete from ops.report_marks m where m.source = 'email'
    and not exists (select 1 from ops.contact_emails e where e.id = m.item::bigint);
  perform ops.copied_words_go();
  return v_count;
end $$;
revoke all on function ops.contact_emails_expire from public, anon, authenticated;

-- 4. What is gone already.
select ops.copied_words_go();
