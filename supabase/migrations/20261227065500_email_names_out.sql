-- An email to contact@langquest.org reaches Claude without its sender's name, and with local phone numbers out (LAN-659).
--
-- The privacy policy ("Emails to us") said that Claude reads an email with the sender's name, email addresses and phone
-- numbers taken out. masked.personal takes out no name, and only numbers that start with + or are written 3-3-4, so a
-- signature under the text ("Ana, 0712 345 678") reached Claude, and the issue made from the email.
--
-- 1. masked.email_words(text, sender's name) is masked.personal, then every run of 7 to 15 digits written as a phone
--    number, then the name the email was sent with: whole, and each of its words. It is for emails only:
--    masked.personal also masks SQL statements and logs' texts, where long numbers are ids and times that must stay.
-- 2. The three places that hand an email's words to Claude use it: masked.contact_emails (both read-only logins),
--    ops_user_issue_watch() (the watch) and ops_report_for_issue() (Turn into an issue). Nothing else in them changes.
--
-- No filter finds every name: another person's name in the text, or a short form of the sender's, stays. The policy
-- says so now. server/reportMarksSmoke.sql holds this.

create or replace function masked.email_words(t text, sender text) returns text
language plpgsql immutable parallel safe set search_path = '' as $$
declare
  v text := masked.personal(t);
  v_any text;
  v_as_written text;
begin
  -- A phone number in any local style: 7 to 15 digits, in one run or in groups with spaces, dots, hyphens, slashes or
  -- brackets between. Not a date, two years, a UUID, or the rest of a longer number.
  v := regexp_replace(v,
    '(?<![[:alnum:]]|[0-9][-./]|[0-9a-fA-F]{4}-)'
    '(?!(?:\d{4}[-./]\d{1,2}[-./]\d{1,2}|\d{1,2}[-./]\d{1,2}[-./]\d{2,4}|(?:19|20)\d{2}[-/](?:19|20)\d{2})(?![-./]?\d))'
    '(?![0-9a-fA-F]{8}-[0-9a-fA-F]{4}-)'
    '(?=(?:[ .()/-]{0,3}\d){7,15}(?!\d))'
    '\(?\d+(?:[ .()/-]{1,3}\d{2,})*(?!\d)', '[number]', 'g');

  -- The name's words, with what a pattern reads as a sign escaped. A word of three letters or more goes in any case;
  -- one of two (Li, Jo) only as the name writes it, since "li" or "jo" can be a word of the text. Scripts that write
  -- no spaces between words (Chinese, Japanese, Thai, Lao, Burmese, Khmer) have no word edge to look for.
  with words as (
    select distinct w, regexp_replace(w, '([\\^$*+?.|(){}\[\]])', '\\\1', 'g') as p,
           w ~ '[\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\u3040-\u30ff\u3400-\u9fff]' as unspaced
      from regexp_split_to_table(coalesce(sender, ''), '[[:space:],;:."()<>|/_@&+*!?\[\]-]+') w
     where length(w) >= 2 and w !~ '^\d+$' and lower(w) not in ('the', 'and', 'for', 'from', 'of', 'app', 'team', 'langquest')
  ), edged as (
    select length(w) as n, case when unspaced then p else '(?<![[:alnum:]])' || p || '(?![[:alnum:]])' end as p from words
  )
  select string_agg(p, '|' order by n desc, p) filter (where n >= 3), string_agg(p, '|' order by p) filter (where n = 2)
    into v_any, v_as_written from edged;
  if v_any is not null then v := regexp_replace(v, v_any, '[name]', 'gi'); end if;
  if v_as_written is not null then v := regexp_replace(v, v_as_written, '[name]', 'g'); end if;
  return regexp_replace(v, '\[name\](?:[ .,-]{1,3}\[name\])+', '[name]', 'g');
end $$;
revoke all on function masked.email_words(text, text) from public;
grant execute on function masked.email_words(text, text) to agent_reader, claude_reader;

-- ---- what both read-only logins read ------------------------------------------------------------

create or replace view masked.contact_emails as
  select id, mailbox, received_at, sent_at, masked.email_words(subject, sender_name) as subject,
         masked.email_words(body, sender_name) as body, cut,
         jsonb_array_length(files) as file_count, sender_email is not null as has_sender, at
    from ops.contact_emails;

-- ---- Turn into an issue (20261221170000_report_marks.sql, 2a) -------------------------------------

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
        'subject', left(masked.email_words(e.subject, e.sender_name), 300), 'text', left(masked.email_words(e.body, e.sender_name), 4000), 'screen', null, 'os', null,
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

-- ---- the watch (20261221170000_report_marks.sql) -------------------------------------------------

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
    -- resolved or archived first. Never who sent it: no name or address, and the subject and text with the sender's
    -- name, addresses and phone numbers taken out (masked.email_words), as the privacy policy says (LAN-659).
    select e.id, e.received_at, e.sender_name, e.subject, e.body, e.cut, jsonb_array_length(e.files) as files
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
      'email', jsonb_build_object('id', e.id, 'at', e.received_at, 'subject', left(masked.email_words(e.subject, e.sender_name), 300),
        'body', left(masked.email_words(e.body, e.sender_name), 2000), 'cut', e.cut or length(e.body) > 2000, 'files', e.files)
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
