-- Staff mark each report and each email to the contact address, turn one into a Linear issue, and the watch for
-- user issues reads the emails too
-- (docs/decisions/2026-12-21-staff-mark-reports-and-emails-and-the-watch-reads-emails.md).
--
-- Caleb Koster, 2026-12-21: "Add the ability to mark incoming emails and user feedback as archived, resolved, in
-- progress, or turn into an issue", and "agents should have access to these emails and review them to determine if
-- they're bugs. They should be able to automatically read them, determine if it's a bug, turn it into an issue, and
-- resolve the bug on its own if needed/appropriate".
--
-- 1. ops.report_marks keeps each mark staff give a report (help mode's problems and ideas, diag.feedback) or an
--    email (ops.contact_emails) on the User reports page: In progress, Resolved, Archived, or Open again. Each tap
--    adds a row; the newest row is the item's mark (ops.report_mark_now), so the page also knows who marked what
--    and when. A report's mark also sets its Seen and Done (feedback_set_status's columns), so the Support page
--    and the watch agree: Resolved and Archived are Done, In progress is Seen, Open is neither done.
-- 2. "Turn into an issue": the app Worker reads the item (ops_report_for_issue, addresses and phone numbers taken
--    out), files it in Linear, and keeps the issue as the watch keeps one it filed (ops_report_filed): the kind
--    feedback:<id> or email:<id>, verdict filed. The fix team takes it as any issue Claude never tried, first,
--    because a person sent it (ops_user_issue_order's sent).
-- 3. The watch's kinds get a family `email`: ops_user_issue_watch() hands each email of the last 14 days that no look
--    judged and staff did not resolve or archive, with the problems people sent, first. Claude decides as for a
--    report: a new issue, an issue the team has, already fixed, or not a problem (a question, a thank-you, spam, a
--    mail server's report), with a short note. Never the sender's name or address; the subject and text with
--    addresses and phone numbers taken out.
-- 4. The User reports page reads each report's and each email's mark, and each email's verdict and issue.
-- 5. Each email's marks go with the email when it is deleted a year after it arrived.

alter table ops.user_issues drop constraint if exists user_issues_key_check;
alter table ops.user_issues add constraint user_issues_key_check
  check (length(key) <= 300 and key ~ '^(error|sync|transfer|auth|expected|audio|fill|device|slow|snapshot|job|worker|feedback|ops|nightly|found|email):[A-Za-z0-9 _.:()/#@-]+$');
alter table ops.user_issue_logs drop constraint if exists user_issue_logs_key_check;
alter table ops.user_issue_logs add constraint user_issue_logs_key_check
  check (length(key) <= 300 and key ~ '^(error|sync|transfer|auth|expected|audio|fill|device|slow|snapshot|job|worker|feedback|ops|nightly|found|email):[A-Za-z0-9 _.:()/#@-]+$');

-- 1. The marks.
create table if not exists ops.report_marks (
  id bigint generated always as identity primary key,
  -- report: a problem or idea sent from help mode (diag.feedback, a UUID); email: an email to the contact address
  -- (ops.contact_emails, a number).
  source text not null check (source in ('report', 'email')),
  item text not null check (item ~ '^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[1-9][0-9]{0,17})$'),
  mark text not null check (mark in ('open', 'in_progress', 'resolved', 'archived')),
  -- The staff member who marked it (a profile id).
  by text not null check (length(by) between 1 and 64),
  at timestamptz not null default now()
);
create index if not exists report_marks_item on ops.report_marks (source, item, at desc, id desc);
alter table ops.report_marks enable row level security;
revoke all on ops.report_marks from public, anon, authenticated;

-- An item's mark now: its newest, or open.
create or replace function ops.report_mark_now(p_source text, p_item text) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select m.mark from ops.report_marks m where m.source = p_source and m.item = p_item
                    order by m.at desc, m.id desc limit 1), 'open')
$$;
revoke all on function ops.report_mark_now from public, anon, authenticated;

-- 1a. From the dashboard: a staff member marks a report or an email. Answers marked, or not_found.
create or replace function public.ops_report_mark(p_source text, p_item text, p_mark text, p_by text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_item text := lower(btrim(coalesce(p_item, '')));
begin
  if p_mark is null or p_mark not in ('open', 'in_progress', 'resolved', 'archived') or coalesce(p_by, '') = '' then
    raise exception 'invalid mark' using errcode = '22023';
  end if;
  if p_source = 'report' and v_item ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    update diag.feedback set
      seen_at = case when p_mark = 'open' then seen_at else coalesce(seen_at, now()) end,
      done_at = case when p_mark in ('resolved', 'archived') then coalesce(done_at, now()) else null end
    where id = v_item::uuid;
    if not found then return 'not_found'; end if;
  elsif p_source = 'email' and v_item ~ '^[1-9][0-9]{0,17}$' then
    if not exists (select 1 from ops.contact_emails e where e.id = v_item::bigint) then return 'not_found'; end if;
  else
    return 'not_found';
  end if;
  insert into ops.report_marks (source, item, mark, by) values (p_source, v_item, p_mark, left(p_by, 64));
  return 'marked';
end $$;
revoke all on function public.ops_report_mark from public, anon, authenticated;
grant execute on function public.ops_report_mark to service_role;

-- 2a. From the app Worker, before it files: what the issue says about the item, or null when there is none.
--     Addresses and phone numbers out; never who sent it. issue: the issue it is in already, or null.
create or replace function public.ops_report_for_issue(p_source text, p_item text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_item text := lower(btrim(coalesce(p_item, '')));
  v jsonb;
begin
  if p_source = 'report' and v_item ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select jsonb_build_object('source', 'report', 'id', f.id, 'at', f.created_at, 'kind', f.kind,
        'subject', null, 'text', left(masked.personal(f.body), 4000), 'screen', f.context->>'screen', 'os', f.context->>'os',
        'app', ops.user_issue_build(coalesce(f.context, '{}'::jsonb)), 'uiLanguage', f.context->>'uiLanguage',
        'screenshot', f.screenshot is not null, 'picture', f.picture is not null, 'voiceMs', f.voice_ms, 'files', 0,
        'issue', u.issue, 'issueUrl', u.issue_url)
      into v
      from diag.feedback f left join ops.user_issues u on u.key = 'feedback:' || f.id::text
     where f.id = v_item::uuid;
  elsif p_source = 'email' and v_item ~ '^[1-9][0-9]{0,17}$' then
    select jsonb_build_object('source', 'email', 'id', e.id, 'at', e.received_at, 'kind', 'email',
        'subject', left(masked.personal(e.subject), 300), 'text', left(masked.personal(e.body), 4000), 'screen', null, 'os', null,
        'app', null, 'uiLanguage', null, 'screenshot', false, 'picture', false, 'voiceMs', null, 'files', jsonb_array_length(e.files),
        'issue', u.issue, 'issueUrl', u.issue_url)
      into v
      from ops.contact_emails e left join ops.user_issues u on u.key = 'email:' || e.id::text
     where e.id = v_item::bigint;
  end if;
  return v;
end $$;
revoke all on function public.ops_report_for_issue from public, anon, authenticated;
grant execute on function public.ops_report_for_issue to service_role;

-- 2b. From the app Worker, after it filed: the item's issue, kept as the watch keeps one it filed. Answers filed,
--     has_issue (another tap filed it first: this one changes nothing), or not_found.
create or replace function public.ops_report_filed(p_source text, p_item text, p_issue text, p_url text, p_title text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_item text := lower(btrim(coalesce(p_item, '')));
  v_key text;
begin
  if p_source = 'report' and v_item ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    if not exists (select 1 from diag.feedback f where f.id = v_item::uuid) then return 'not_found'; end if;
    v_key := 'feedback:' || v_item;
  elsif p_source = 'email' and v_item ~ '^[1-9][0-9]{0,17}$' then
    if not exists (select 1 from ops.contact_emails e where e.id = v_item::bigint) then return 'not_found'; end if;
    v_key := 'email:' || v_item;
  else
    return 'not_found';
  end if;
  if exists (select 1 from ops.user_issues u where u.key = v_key and u.issue is not null) then return 'has_issue'; end if;
  insert into ops.user_issues (key, verdict, issue, issue_url, people, n, note, title, looked_at)
  values (v_key, 'filed', p_issue, p_url, 1, 1, null, nullif(left(btrim(coalesce(p_title, '')), 200), ''), now())
  on conflict (key) do update set verdict = 'filed', issue = excluded.issue, issue_url = excluded.issue_url, note = null,
    title = excluded.title, looked_at = now(), fixed_by = null, fixed_at = null, closed_at = null, issue_state = null;
  return 'filed';
end $$;
revoke all on function public.ops_report_filed from public, anon, authenticated;
grant execute on function public.ops_report_filed to service_role;

-- 5. Each night: a copy that arrived a year ago or more goes, with its marks (the privacy policy says so).
create or replace function ops.contact_emails_expire() returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_count int;
begin
  with gone as (delete from ops.contact_emails where received_at < now() - interval '1 year' returning 1)
  select count(*)::int into v_count from gone;
  delete from ops.report_marks m where m.source = 'email'
    and not exists (select 1 from ops.contact_emails e where e.id = m.item::bigint);
  return v_count;
end $$;
revoke all on function ops.contact_emails_expire from public, anon, authenticated;

-- 3. The watch: the emails go with the problems people sent (the rest as
--    20261204163000_user_issue_expected_back_on_more_people.sql made it).

create or replace function public.ops_user_issue_watch(p_lines jsonb default '[]'::jsonb) returns jsonb
language sql stable security definer set search_path = '' as $$
  with h as materialized (
    select * from ops.user_issue_hits(now() - interval '7 days')
  ), fx as materialized (
    -- Kinds fixed (by Claude's look, or their issue closed), and since when people count as after the fix.
    select u.key, u.fixed_at + interval '1 day' as after from ops.user_issues u where u.verdict = 'fixed'
  ), hd as materialized (
    -- The hits that say something now: all of an open kind's, only those after the fix of a fixed one.
    select h.* from h left join fx on fx.key = h.key where fx.key is null or h.received_at > fx.after
  ), k as materialized (
    select h.key, split_part(h.key, ':', 1) as family,
           count(distinct h.person)::int as people,
           (count(distinct h.person) filter (where h.received_at > now() - interval '1 day'))::int as people_day,
           count(distinct h.install_id)::int as installs, round(sum(h.weight))::bigint as n,
           count(distinct h.org_id)::int as orgs, min(h.received_at) as first_at, max(h.received_at) as last_at,
           (count(distinct h.person) filter (where fx.key is not null and h.received_at > fx.after))::int as people_after
    from h left join fx on fx.key = h.key group by h.key
  ), srv as materialized (
    -- A server job's trouble: its check runs again within the hour (settle_min, below).
    select s.key, s.n, s.detail, 60 as settle_min from ops.user_issue_server() s
    union all
    -- The ops dashboard's lines that need a Linear issue (apps/admin/src/alertKinds.ts watchLines), as the
    -- app Worker read them a moment ago: handed over like server trouble, once, and again after a week, and at
    -- once when the line is still there after its issue closed (settleMin, 2026-11-26).
    select l.key, 0::bigint, jsonb_build_object('line', jsonb_build_object(
             'level', left(l.v->>'level', 20), 'text', left(l.v->>'text', 600), 'title', left(l.v->>'title', 120),
             'part', left(l.v->>'part', 40), 'link', case when l.v->>'link' ~ '^https://' then left(l.v->>'link', 500) end)),
           case when l.v->>'settleMin' ~ '^[0-9]{1,6}$' then least(greatest((l.v->>'settleMin')::int, 30), 64800) else 60 end
    from (select distinct on (v->>'key') v->>'key' as key, v
          from jsonb_array_elements(case when jsonb_typeof(p_lines) = 'array' then p_lines else '[]'::jsonb end) v
          where jsonb_typeof(v) = 'object' and length(v->>'key') <= 290 and v->>'key' ~ '^ops:[A-Za-z0-9 _.:()/#@-]+$'
          limit 50) l
  ), fb as materialized (
    select f.id, f.created_at, f.body, f.context, f.screenshot is not null as screenshot, f.picture is not null as picture, f.voice_ms, f.install_id
    from diag.feedback f
    where f.kind = 'bug' and f.created_at > now() - interval '14 days' and f.done_at is null
      and not exists (select 1 from ops.watch_ignored w where w.profile_id = f.profile_id)
      and not exists (select 1 from ops.user_issues u where u.key = 'feedback:' || f.id::text)
  ), em as materialized (
    -- The emails to the contact address that no look has judged, of the last 14 days, unless staff marked them
    -- resolved or archived first. Never who sent it: no name or address, and the subject and text with addresses
    -- and phone numbers taken out (masked.personal), as the privacy policy says (2026-12-21).
    select e.id, e.received_at, e.subject, e.body, e.cut, jsonb_array_length(e.files) as files
    from ops.contact_emails e
    where e.received_at > now() - interval '14 days'
      and not exists (select 1 from ops.user_issues u where u.key = 'email:' || e.id::text)
      and ops.report_mark_now('email', e.id::text) not in ('resolved', 'archived')
  ), phone as (
    select k.*, u.verdict, u.issue, u.issue_url, u.people as people_before, u.looked_at, u.fixed_by, u.fixed_at, u.closed_at, u.issue_state
    from k left join ops.user_issues u on u.key = k.key
    -- A kind never looked at is handed over from any of the 7 days (2026-11-21), so one that waited past
    -- the 20 a run, or through a day the watch did not run, is not lost; one looked at before needs the last day.
    where (k.family <> 'expected' or k.n >= 10)
      and (u.key is null
        or (k.people_day >= 1 and u.verdict = 'noise' and k.people >= greatest(2 * u.people, u.people + 2))
        or (k.people_day >= 1 and u.verdict = 'fixed' and k.people_after >= case
              -- A failure the app handles and counts: back only with more people than before the fix (2026-12-04).
              when k.family = 'expected' then greatest(u.people + 1, 2)
              else greatest(2 * u.people, u.people + 2) end))
  ), detail as (
    select p.key, jsonb_build_object(
      'platforms', coalesce((select jsonb_object_agg(x.os, x.people) from (select h.os, count(distinct h.person) as people from hd h where h.key = p.key group by h.os) x), '{}'::jsonb),
      'apps', coalesce((select jsonb_agg(jsonb_build_object('app', x.app, 'installs', x.installs) order by x.installs desc, x.app)
        from (select h.app, count(distinct h.install_id) as installs from hd h where h.key = p.key group by h.app order by 2 desc, 1 limit 5) x), '[]'::jsonb),
      'installIds', coalesce((select jsonb_agg(x.install_id order by x.install_id) from (select distinct h.install_id from hd h where h.key = p.key order by h.install_id limit 5) x), '[]'::jsonb),
      'stack', (select left(h.stack, 4000) from hd h where h.key = p.key and h.stack is not null order by h.received_at desc limit 1),
      -- The top line of each stack, by records: two lines can be two bugs under one name and place (2026-11-21).
      'tops', coalesce((select jsonb_agg(jsonb_build_object('frame', x.frame, 'records', x.n) order by x.n desc, x.frame)
        from (select left(split_part(h.stack, E'\n', 1), 200) as frame, count(*)::int as n from hd h
              where h.key = p.key and h.stack is not null and split_part(h.stack, E'\n', 1) <> '' group by 1 order by 2 desc, 1 limit 5) x), '[]'::jsonb)
    ) as d
    from (select key from phone union select k.key from k join ops.user_issues u on u.key = k.key) p
  ), items as (
    select 1 as grp, extract(epoch from f.created_at) as ord, jsonb_build_object(
      'key', 'feedback:' || f.id::text, 'family', 'feedback', 'people', 1, 'peopleDay', case when f.created_at > now() - interval '1 day' then 1 else 0 end,
      'installs', 1, 'count', 1, 'orgs', 0, 'firstAt', f.created_at, 'lastAt', f.created_at,
      'platforms', case when f.context->>'os' is null then '{}'::jsonb else jsonb_build_object(f.context->>'os', 1) end,
      'apps', jsonb_build_array(jsonb_build_object('app', ops.user_issue_build(coalesce(f.context, '{}'::jsonb)), 'installs', 1)),
      'installIds', jsonb_build_array(f.install_id), 'stack', null, 'before', null, 'peopleAfterFix', null, 'server', null,
      'feedback', jsonb_build_object('id', f.id, 'at', f.created_at, 'body', left(f.body, 2000), 'screen', f.context->>'screen',
        'os', f.context->>'os', 'app', ops.user_issue_build(coalesce(f.context, '{}'::jsonb)), 'uiLanguage', f.context->>'uiLanguage', 'screenshot', f.screenshot, 'picture', f.picture,
        'voiceMs', f.voice_ms, 'installId', f.install_id,
        'installKeys', coalesce((select jsonb_agg(distinct h.key) from h where h.install_id = f.install_id), '[]'::jsonb))
    ) as item
    from fb f
    union all
    -- An email to the contact address goes with the problems people sent: first (2026-12-21).
    select 1, extract(epoch from e.received_at), jsonb_build_object(
      'key', 'email:' || e.id::text, 'family', 'email', 'people', 1, 'peopleDay', case when e.received_at > now() - interval '1 day' then 1 else 0 end,
      'installs', 0, 'count', 1, 'orgs', 0, 'firstAt', e.received_at, 'lastAt', e.received_at,
      'platforms', '{}'::jsonb, 'apps', '[]'::jsonb, 'installIds', '[]'::jsonb, 'stack', null, 'before', null, 'peopleAfterFix', null,
      'server', null, 'feedback', null,
      'email', jsonb_build_object('id', e.id, 'at', e.received_at, 'subject', left(masked.personal(e.subject), 300),
        'body', left(masked.personal(e.body), 2000), 'cut', e.cut or length(e.body) > 2000, 'files', e.files)
    ) as item
    from em e
    union all
    select 2, -s.n::double precision, jsonb_build_object(
      'key', s.key, 'family', split_part(s.key, ':', 1), 'people', 0, 'peopleDay', 0, 'installs', 0, 'count', s.n, 'orgs', 0,
      'firstAt', null, 'lastAt', null, 'platforms', '{}'::jsonb, 'apps', '[]'::jsonb, 'installIds', '[]'::jsonb, 'stack', null,
      'before', (select jsonb_build_object('verdict', u.verdict, 'issue', u.issue, 'issueUrl', u.issue_url, 'people', u.people, 'lookedAt', u.looked_at,
          'fixedBy', u.fixed_by, 'fixedAt', u.fixed_at, 'closedAt', u.closed_at, 'state', u.issue_state) from ops.user_issues u where u.key = s.key),
      'peopleAfterFix', null, 'server', s.detail, 'feedback', null)
    from srv s left join ops.user_issues u on u.key = s.key
    where u.key is null or u.looked_at < now() - interval '7 days'
      -- Its issue closed after the last look, and the line is on the page past the check that would clear it:
      -- the problem shows again, so Claude looks at once, not after the week (2026-11-26).
      or (u.verdict = 'fixed' and u.closed_at is not null and u.looked_at < u.closed_at
          and now() > greatest(u.closed_at, coalesce(u.fixed_at, u.closed_at) + make_interval(mins => s.settle_min)))
    union all
    select 3, -(p.people_day * 1000000 + p.people)::double precision, jsonb_build_object(
      'key', p.key, 'family', p.family, 'people', p.people, 'peopleDay', p.people_day, 'installs', p.installs, 'count', p.n, 'orgs', p.orgs,
      'firstAt', p.first_at, 'lastAt', p.last_at) || d.d || jsonb_build_object(
      'before', case when p.verdict is null then null else jsonb_build_object('verdict', p.verdict, 'issue', p.issue, 'issueUrl', p.issue_url, 'people', p.people_before, 'lookedAt', p.looked_at,
          'fixedBy', p.fixed_by, 'fixedAt', p.fixed_at, 'closedAt', p.closed_at, 'state', p.issue_state) end,
      'peopleAfterFix', case when p.verdict = 'fixed' then p.people_after end,
      'server', null, 'feedback', null)
    from phone p join detail d on d.key = p.key
  )
  select jsonb_build_object(
    'asOf', now(),
    'active', (select count(*) from k) + (select count(*) from srv),
    'look', coalesce((select jsonb_agg(x.item order by x.grp, x.ord) from (select * from items order by grp, ord limit 20) x), '[]'::jsonb),
    -- What waits past the 20 a run, for the ops dashboard (2026-11-21).
    'waiting', greatest((select count(*) from items) - 20, 0),
    'grew', coalesce((select jsonb_agg(jsonb_build_object(
        'key', k.key, 'issue', u.issue, 'issueUrl', u.issue_url, 'people', k.people, 'peopleBefore', u.people, 'installs', k.installs,
        'count', k.n, 'platforms', d.d->'platforms', 'lastAt', k.last_at) order by k.people desc)
      from k join ops.user_issues u on u.key = k.key join detail d on d.key = k.key
      where u.verdict in ('filed', 'known') and k.people >= greatest(2 * u.people, u.people + 2)), '[]'::jsonb),
    'issues', coalesce((select jsonb_agg(jsonb_build_object('issue', x.issue, 'state', x.state, 'closed', x.closed) order by x.at desc)
      from (select u.issue, max(u.issue_state) as state, bool_and(u.verdict = 'fixed') as closed, max(u.looked_at) as at
            from ops.user_issues u where u.issue is not null and u.looked_at > now() - interval '180 days'
            group by u.issue order by max(u.looked_at) desc limit 100) x), '[]'::jsonb)
  )
$$;
revoke all on function public.ops_user_issue_watch(jsonb) from public, anon, authenticated;
grant execute on function public.ops_user_issue_watch(jsonb) to service_role;

-- 2. The order of the fix team: an email is a problem a person sent, as a report is.
create or replace function public.ops_user_issue_order(p_tries int default 10) returns jsonb
language sql stable security definer set search_path = '' as $$
  with facts as (
    select u.issue, min(u.first_looked_at) as first_at, max(u.people) as people, count(*) as kinds, sum(u.n) as times,
      (array_agg(u.verdict order by u.looked_at desc))[1] as last_verdict,
      bool_or(split_part(u.key, ':', 1) in ('feedback', 'email')) as sent,
      max(u.closed_at) is null and max(u.fixed_at) is null and coalesce(max(u.issue_state), '') not in ('In Progress', 'In Review') as open
    from ops.user_issues u
    where u.issue is not null and u.verdict <> 'noise' and u.looked_at > now() - interval '90 days'
    group by u.issue
  ),
  -- The failure came back and the watch saved its logs after the fix team last had the issue: the fix
  -- team reads them while they are fresh (the Worker logs keep 24 hours).
  back as (
    select f.issue from facts f
    where f.open
      and exists (
        select 1 from ops.user_issue_logs l join ops.user_issues k on k.key = l.key
        where k.issue = f.issue and l.why = 'back' and l.at > now() - interval '1 day'
          and l.at > coalesce((select max(t.handed_at) from ops.user_issue_tries t where t.issue = f.issue), '-infinity'::timestamptz)
          and l.at > coalesce((select max(x.at) from ops.user_issue_fixes x where x.issue = f.issue), '-infinity'::timestamptz))
  ),
  due as (select value as issue from jsonb_array_elements_text(public.ops_user_issue_plans_due(p_tries))),
  research as (select value as issue from jsonb_array_elements_text(public.ops_research_waiting())),
  untried as (
    select f.issue from facts f
    where f.open and f.last_verdict = 'filed'
      and not exists (select 1 from ops.user_issue_fixes x where x.issue = f.issue)
      and not exists (select 1 from ops.user_issue_tries t where t.issue = f.issue)
  ),
  -- Claude asked a person for a choice before 2026-11-24 06:00 UTC, with no pull request, and no run
  -- handed the issue over since: the fix team tries it once more, with production reads and the
  -- card's new wording rules.
  again as (
    select f.issue from facts f
    join ops.user_issue_fixes x on x.issue = f.issue
    where f.open and x.reason = 'decision' and x.decision = 'none' and x.pr is null
      and x.at < timestamptz '2026-11-24 06:00:00+00'
      and not exists (select 1 from ops.user_issue_tries t where t.issue = f.issue and t.handed_at >= timestamptz '2026-11-24 06:00:00+00')
  ),
  waits as (
    select issue, 'back' as source from back
    union all select issue, 'plan' from due where issue not in (select issue from back)
    union all select issue, 'research' from research where issue not in (select issue from back) and issue not in (select issue from due)
    union all select issue, 'untried' from untried where issue not in (select issue from back) and issue not in (select issue from due) and issue not in (select issue from research)
    union all select issue, 'again' from again where issue not in (select issue from back) and issue not in (select issue from due) and issue not in (select issue from research)
  ),
  -- The strategist's newest plan, while it is younger than 36 hours: each issue's group, its place in the
  -- order of work, whether it is the group's lead, the part of the app its fix changes, and the others.
  plan as (
    select p.plan from ops.user_issue_strategies p
    where p.at > now() - interval '36 hours'
    order by p.at desc, p.id desc limit 1
  ),
  groups as (
    select m.value #>> '{}' as issue, (g.ord - 1)::int as place, (m.value #>> '{}') = g.value->>'lead' as lead,
      g.value->>'area' as area,
      (select coalesce(jsonb_agg(o.value), '[]'::jsonb) from jsonb_array_elements(g.value->'issues') o where o.value <> m.value) as others,
      -- Held: another issue of its group is in work now (a developer or a draft fix has it, or the fix team took it
      -- in the last 12 hours). The fix team waits for that fix, which may take this issue away too.
      exists (
        select 1 from jsonb_array_elements_text(g.value->'issues') o(issue)
        where o.issue <> (m.value #>> '{}')
          and (exists (select 1 from ops.user_issue_tries t where t.issue = o.issue and t.handed_at > now() - interval '12 hours')
            or exists (select 1 from ops.user_issues u where u.issue = o.issue and u.issue_state in ('In Progress', 'In Review')))
      ) as held
    from plan, jsonb_array_elements(plan.plan->'groups') with ordinality g(value, ord), jsonb_array_elements(g.value->'issues') m
  ),
  ranked as (
    select w.issue, w.source, coalesce(f.sent, false) as sent, w.source = 'back' as back, coalesce(p.priority, 0) as priority,
      -- None counts as Medium.
      case coalesce(p.priority, 0) when 1 then 1 when 2 then 2 when 4 then 4 else 3 end as level,
      coalesce(f.people, 0) as people, coalesce(f.kinds, 0) as kinds,
      (select count(*) from ops.research_items r where r.like_issue = w.issue) as places,
      coalesce(f.times, 0) as times, f.first_at
    , g.place, g.lead, g.area, g.others, g.held
    from (select distinct on (issue) issue, source from waits order by issue) w
    left join facts f on f.issue = w.issue
    left join ops.user_issue_priorities p on p.issue = w.issue
    left join groups g on g.issue = w.issue
  )
  select coalesce(jsonb_agg(jsonb_build_object('issue', r.issue, 'from', r.source, 'sent', r.sent, 'back', r.back, 'priority', r.priority, 'people', r.people,
      'kinds', r.kinds, 'places', r.places, 'times', r.times, 'firstAt', r.first_at,
      'group', r.place, 'lead', r.lead, 'area', r.area, 'with', r.others, 'held', r.held)
    -- A person's report and a failure that came back stay first; then the plan's order of work, a group's lead
    -- first; then, for an issue the plan does not have yet, the order of before.
    order by r.sent desc, r.back desc, r.place nulls last, r.lead desc nulls last, r.level, r.people desc, r.kinds desc, r.places desc, r.times desc, r.first_at nulls last, r.issue), '[]'::jsonb)
  from ranked r
$$;
revoke all on function public.ops_user_issue_order from public, anon, authenticated;
grant execute on function public.ops_user_issue_order to service_role;

-- 4. The reports, each with its staff mark.
create or replace function diag.ops_user_reports() returns jsonb
language sql stable security definer set search_path = '' as $$
  with r as (
    select f.id, f.created_at, f.kind, f.body, f.context, f.screenshot is not null as screenshot, f.picture is not null as picture, f.voice_ms,
      exists (select 1 from ops.watch_ignored w where w.profile_id = f.profile_id) as test
    from diag.feedback f
    where f.created_at > now() - interval '90 days'
  ),
  -- Each Linear issue that a report is in, with what the watch knows about the issue from all its kinds.
  g as (
    select u.issue, max(u.issue_url) as issue_url, max(u.title) as title, max(u.issue_state) as state,
      max(u.closed_at) as closed_at, max(u.fixed_by) as fixed_by, max(u.fixed_at) as fixed_at,
      (array_agg(u.problem order by u.looked_at desc) filter (where u.problem is not null))[1] as problem,
      (array_agg(u.known order by u.looked_at desc) filter (where u.known is not null))[1] as known,
      (array_agg(u.solution order by u.looked_at desc) filter (where u.solution is not null))[1] as solution
    from ops.user_issues u
    where u.issue in (select k.issue from ops.user_issues k where k.key like 'feedback:%' and k.issue is not null)
    group by u.issue
  )
  select jsonb_build_object(
    'reports', coalesce((select jsonb_agg(jsonb_build_object(
        'id', r.id, 'at', r.created_at, 'kind', r.kind, 'says', left(r.body, 1000), 'screen', r.context->>'screen', 'os', r.context->>'os',
        'screenshot', r.screenshot, 'picture', r.picture, 'voiceMs', r.voice_ms,
        'verdict', u.verdict, 'note', u.note, 'lookedAt', u.looked_at,
        'issue', u.issue, 'issueUrl', g.issue_url, 'title', coalesce(g.title, u.title), 'state', g.state,
        'closedAt', g.closed_at, 'fixedBy', coalesce(g.fixed_by, u.fixed_by), 'fixedAt', coalesce(g.fixed_at, u.fixed_at),
        'problem', coalesce(g.problem, u.problem), 'known', coalesce(g.known, u.known), 'solution', coalesce(g.solution, u.solution),
        'priority', p.priority, 'mark', mk.mark, 'markedAt', mk.at)
        order by r.created_at desc)
      from (select * from r where not r.test order by r.created_at desc limit 200) r
      left join ops.user_issues u on u.key = 'feedback:' || r.id::text
      left join g on g.issue = u.issue
      left join ops.user_issue_priorities p on p.issue = u.issue
      left join lateral (select m.mark, m.at from ops.report_marks m where m.source = 'report' and m.item = r.id::text
                          order by m.at desc, m.id desc limit 1) mk on true), '[]'::jsonb),
    'test', (select count(*) from r where r.test)
  )
$$;
revoke all on function diag.ops_user_reports from public;
grant execute on function diag.ops_user_reports to diag_reader;

-- 4. For the dashboard: the emails as 20261218190000_contact_emails.sql hands them, each with its staff mark and
--    what the watch decided about it (its verdict and note, and its Linear issue with the issue's state).
create or replace function diag.ops_contact_emails() returns jsonb
language sql stable security definer set search_path = '' as $$
  with g as (
    select u.issue, max(u.issue_state) as state, max(u.closed_at) as closed_at, max(u.fixed_by) as fixed_by
    from ops.user_issues u
    where u.issue in (select k.issue from ops.user_issues k where k.key like 'email:%' and k.issue is not null)
    group by u.issue
  )
  select jsonb_build_object(
    'emails', coalesce((select jsonb_agg(jsonb_build_object(
        'id', e.id, 'mailbox', e.mailbox, 'receivedAt', e.received_at, 'sentAt', e.sent_at,
        'senderName', e.sender_name, 'senderEmail', e.sender_email, 'replyEmail', e.reply_email,
        'recipients', e.recipients, 'subject', e.subject, 'body', e.body, 'cut', e.cut, 'files', e.files,
        'mark', mk.mark, 'markedAt', mk.at,
        'verdict', u.verdict, 'note', u.note, 'lookedAt', u.looked_at, 'issue', u.issue, 'issueUrl', u.issue_url, 'title', u.title,
        'state', g.state, 'closedAt', coalesce(g.closed_at, u.closed_at), 'fixedBy', coalesce(g.fixed_by, u.fixed_by)
      ) order by e.received_at desc, e.id desc)
      from (select * from ops.contact_emails where received_at > now() - interval '90 days'
            order by received_at desc, id desc limit 200) e
      left join ops.user_issues u on u.key = 'email:' || e.id::text
      left join g on g.issue = u.issue
      left join lateral (select m.mark, m.at from ops.report_marks m where m.source = 'email' and m.item = e.id::text
                          order by m.at desc, m.id desc limit 1) mk on true), '[]'::jsonb),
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

-- The dashboard's new actions, in its log (ops.actions). Other branches change this list too, so this
-- adds the names to the list that is there (as 20261204180000_agent_lessons.sql does).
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
  v_names := array(select distinct x from unnest(v_names || array['report_archived', 'report_in_progress', 'report_issue', 'report_open', 'report_resolved']) x order by x);
  alter table ops.actions drop constraint if exists actions_action_check;
  execute format('alter table ops.actions add constraint actions_action_check check (action = any (%L::text[]))', v_names);
end $$;
