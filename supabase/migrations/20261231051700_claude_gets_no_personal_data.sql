-- Claude gets no personal data: no name, email address, phone number, picture or voice note of a person, and no
-- word a person wrote that may be one (docs/decisions/2026-12-31-claude-gets-no-personal-data.md; LAN-659,
-- LAN-663). Staff read everything as before on the ops dashboard; no row changes.
--
-- 1. 20261231051600_words_people_write.sql: masked.words_out, the filter for what a person wrote.
-- 2. masked.names_out and masked.issue_words, for what the team wrote and for the names of things.
-- 3. A row's words by its id, so that nobody asks the filter about a name.
-- 4. The views of `masked`, in place of the closed columns.
-- 5. An issue for Claude, and a change to the top of its text that keeps the words below.
-- 6. What the workflows are given: the watch, Turn into an issue, notes, card questions, tutorials. No pictures.
-- 7. What claude_reader and agent_reader may read.

-- ---- 2. the team's words ----------------------------------------------------------------------------

-- What the team wrote (an issue, a comment, a note to Claude) or named (an organization, a language), as
-- Claude may read it: email addresses, phone numbers, addresses of computers and the names of people who have an
-- account are [hidden]; the rest stays, since it is about the work. `p_people` is masked.people_words().
create or replace function masked.names_out(p_text text, p_people text[]) returns text
language plpgsql stable set search_path = '' as $$
declare
  hid constant text := U&'\E000';
  t text := p_text;
  w text;
begin
  if t is null or btrim(t) = '' then return t; end if;
  t := replace(regexp_replace(t, '[\uE000-\uF8FF]', '', 'g'), '[hidden]', hid);
  t := regexp_replace(t, '[[:alnum:]._%+-]+@[[:alnum:].-]+[.][[:alpha:]]{2,}', hid, 'g');
  t := regexp_replace(t, '(?<![[:alnum:]_.])[0-9]{1,3}([.][0-9]{1,3}){3}(?![[:alnum:]_.])', hid, 'g');
  -- Seven digits or more with only signs of a phone number between them; not a part of an id, an address, a day or a build (2026.1201.900).
  t := regexp_replace(t, '(?<![[:alnum:]_/=#:.,-])(?!20[0-9]{2}-[01][0-9]-[0-3][0-9]([^0-9]|$))(?!20[2-3][0-9][.][0-9]{3,4}[.][0-9]{1,4}([^0-9.]|$))[+(]{0,2}[0-9]([ ().\u00a0-]{0,3}[0-9]){6,14}(?![[:alnum:]_,-]|[.:][0-9])', hid, 'g');
  for w in
    select distinct m[1] from regexp_matches(t, '([[:alpha:]\u0300-\u036f\u0900-\u0dff\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\u064b-\u065f]{2,})', 'g') m
    where (m[1] <> lower(m[1]) or upper(m[1]) = lower(m[1])) and masked.plain(m[1]) = any (p_people)
  loop
    t := regexp_replace(t, '(?<![[:alnum:]_/.@#-])' || w || '(?![[:alnum:]_/@]|-[[:alnum:]]|[.][[:alnum:]])', hid, 'g');
  end loop;
  -- A name that is also a word, beside one that is hidden: "Hope [hidden]", "[hidden] Baker".
  if position(hid in t) > 0 then
    for w in
      select distinct m[1] from regexp_matches(t, '([[:upper:]][[:alpha:]]+)', 'g') m
      where exists (select 1 from masked.word_lists l where l.kind in ('name', 'capital') and l.word = masked.plain(m[1]))
    loop
      t := regexp_replace(regexp_replace(t, '(?<![[:alnum:]_/.@#-])' || w || '(?=[ .]+' || hid || ')', hid, 'g'), '(?<=' || hid || ' )' || w || '(?![[:alnum:]_/@-])', hid, 'g');
    end loop;
  end if;
  return replace(regexp_replace(t, hid || '([ .''-]*' || hid || ')+', hid, 'g'), hid, '[hidden]');
end $$;

-- The parts of the names of everyone with an account that are no ordinary word: what names_out looks for.
create or replace function masked.people_words() returns text[]
language sql stable set search_path = '' as $$
  select coalesce(array_agg(p), '{}') from unnest(masked.name_parts(array(select display_name from public.profiles where display_name <> ''))) p
  where length(p) >= 3 and not exists (select 1 from masked.known_words k where k.word = p)
$$;

-- An issue's text or a comment on one: the quoted lines are what a person wrote and go through words_out, but
-- those under "The ops dashboard shows" are the dashboard's own. The rest is the team's.
create or replace function masked.issue_words(p_text text, p_people text[]) returns text
language plpgsql stable set search_path = '' as $$
declare
  line text;
  quote text;
  board boolean := false;
  out_ text[] := '{}';
begin
  if p_text is null then return null; end if;
  if p_text !~ '(^|\n)[ \t]*>|“' then return masked.names_out(p_text, p_people); end if;
  foreach line in array string_to_array(regexp_replace(p_text, E'\r\n?', E'\n', 'g'), E'\n') || array[null::text] loop
    if line ~ '^[ \t]*>($|[^>])' and not board then
      quote := coalesce(quote || E'\n', '') || regexp_replace(line, '^[ \t]*> ?', '');
      continue;
    end if;
    if quote is not null then
      out_ := out_ || regexp_replace(masked.words_out(quote), '^', '> ', 'gn');
      quote := null;
    end if;
    if line is null then exit; end if;
    if line ~ '^[*][*]Sent to the contact address[*][*]' then
      line := regexp_replace(line, '“.*”', '“' || replace(coalesce(masked.words_out(substring(line from '“(.*)”')), ''), '\', '\\') || '”');
    end if;
    if btrim(line) <> '' and line !~ '^[ \t]*>' then board := starts_with(line, '**The ops dashboard shows: '); end if;
    out_ := out_ || line;
  end loop;
  return masked.names_out(array_to_string(out_, E'\n'), p_people);
end $$;

-- ---- 3. a row's words, for the views and the doors -------------------------------------------------
-- Each takes a row's id and never a text, so nobody can ask it whether a name is on file.

-- The names a report's text may hold even as ordinary words: its writer's, as they gave them and as their
-- account has them, and those of the people in the writer's organizations.
create or replace function masked.report_names(p_profile text, p_name text, p_email text) returns text[]
language sql stable set search_path = '' as $$
  select array_agg(x.n) from (
    select p_name as n union all select split_part(p_email, '@', 1)
    union all select p.display_name from public.profiles p where p.id = p_profile
    union all select p.display_name from public.profiles p where p.id in (
      select o.profile_id from public.org_memberships m join public.org_memberships o on o.org_id = m.org_id where m.profile_id = p_profile limit 3000)
  ) x where x.n is not null
$$;

create or replace function masked.report_words(p_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select masked.words_out(f.body, masked.report_names(f.profile_id::text, f.shared_name, f.shared_email)) from diag.feedback f where f.id = p_id
$$;

create or replace function masked.email_subject(p_id bigint) returns text
language sql stable security definer set search_path = '' as $$
  select masked.words_out(e.subject, array[e.sender_name, split_part(e.sender_email, '@', 1)]) from ops.contact_emails e where e.id = p_id
$$;
create or replace function masked.email_words(p_id bigint) returns text
language sql stable security definer set search_path = '' as $$
  select masked.words_out(e.body, array[e.sender_name, split_part(e.sender_email, '@', 1)]) from ops.contact_emails e where e.id = p_id
$$;

create or replace function masked.roadmap_words(p_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select masked.words_out(n.words, array[split_part(n.email, '@', 1)]) from ops.roadmap_notes n where n.id = p_id
$$;

-- What people named: an organization, a role, a language, a library item. The people are looked up once for all rows.
create or replace function masked.org_name_rows() returns table (org_id text, name text)
language sql stable security definer set search_path = '' as $$
  with people as materialized (select masked.people_words() as w)
  select o.org_id, masked.names_out(o.name, p.w) from public.org_names o, people p
$$;
create or replace function masked.org_role_rows() returns table (org_id text, role_id text, name text, privileges jsonb)
language sql stable security definer set search_path = '' as $$
  with people as materialized (select masked.people_words() as w)
  select r.org_id, r.role_id, masked.names_out(r.name, p.w), to_jsonb(r.privileges) from public.org_roles r, people p
$$;
create or replace function masked.language_rows() returns table (org_id text, language_id text, name text, code text, source_code text, country text, languoid_id uuid)
language sql stable security definer set search_path = '' as $$
  with people as materialized (select masked.people_words() as w)
  select l.org_id, l.language_id, masked.names_out(coalesce(l.renamed, l.added_name), p.w), l.code, l.source_code, l.country, l.languoid_id from public.languages l, people p
$$;
create or replace function masked.library_item_rows() returns table (org_id text, item_id text, kind text, name text, shared boolean, archived boolean)
language sql stable security definer set search_path = '' as $$
  with people as materialized (select masked.people_words() as w)
  select i.org_id, i.item_id, i.kind, masked.names_out(i.name, p.w), i.shared, i.archived from public.library_items i, people p
$$;
-- A library document's content, for LangQuest's own library alone: what an organization writes in its documents is
-- its own. Email addresses, numbers and names are out here too.
create or replace function masked.library_document(p_hash text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select masked.payload(to_jsonb(d.body)) from public.library_documents d
   where d.hash = p_hash and exists (select 1 from public.library_versions v where v.org_id = 'langquest' and v.doc_hash = d.hash)
$$;
create or replace function masked.v2_log_words(p_id bigint) returns text
language sql stable security definer set search_path = '' as $$
  select masked.words_out(l.message) from v2_import.log l where l.id = p_id
$$;

-- An organization or a language by its id or by what its masked name holds: diag.find for Claude.
-- What an admin told the fix team on an issue's card.
create or replace function masked.note_words(p_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select masked.names_out(n.text, masked.people_words()) from ops.user_issue_notes n where n.id = p_id
$$;

create or replace function masked.find(p_query text) returns table (kind text, org_id text, language_id text, name text)
language sql stable security definer set search_path = '' as $$
  with named as (
    select 'org'::text as kind, o.org_id, null::text as language_id, o.name from masked.org_name_rows() o
    union all
    select 'language', l.org_id, l.language_id, l.name from masked.language_rows() l
  )
  select n.kind, n.org_id, n.language_id, n.name from named n
   where coalesce(btrim(p_query), '') <> '' and (position(lower(btrim(p_query)) in lower(n.name)) > 0 or btrim(p_query) in (n.org_id, n.language_id))
   order by 1, 2, 3 limit 200
$$;

-- ---- 4. the views ----------------------------------------------------------------------------------

create or replace view masked.feedback as
  select f.id, f.created_at, f.profile_id, f.kind, masked.report_words(f.id) as body, f.install_id, f.context, f.voice_format, f.voice_ms,
         f.seen_at, f.done_at, f.screenshot is not null as has_screenshot, f.voice is not null as has_voice, f.picture is not null as has_picture
    from diag.feedback f;
create or replace view masked.contact_emails as
  select e.id, e.mailbox, e.received_at, e.sent_at, masked.email_subject(e.id) as subject, masked.email_words(e.id) as body, e.cut,
         jsonb_array_length(e.files) as file_count, e.sender_email is not null as has_sender, e.at
    from ops.contact_emails e;
create or replace view masked.roadmap_notes as
  select n.id, n.item, n.importance, masked.roadmap_words(n.id) as words, n.email is not null as has_contact, n.language, n.at, n.suggestion, n.state, n.decided_at
    from ops.roadmap_notes n;
create or replace view masked.user_issue_notes as
  select n.id, n.issue, masked.note_words(n.id) as text, n.at, n.tries, n.taken_at, n.run_url, n.answered_at, n.result, n.answer, n.pr, n.named, n.go,
         n.kind, n.steps, n.steps_at, n.offer, n.thread, n.claude
    from ops.user_issue_notes n;
create or replace view masked.org_names as select * from masked.org_name_rows();
create or replace view masked.org_roles as select * from masked.org_role_rows();
create or replace view masked.languages as select * from masked.language_rows();
create or replace view masked.library_items as select * from masked.library_item_rows();
create or replace view masked.library_documents as
  select d.hash, d.format, d.deps, masked.library_document(d.hash) as body from public.library_documents d;
create or replace view masked.v2_log as
  select l.id, l.at, l.pass_id, l.project_id, l.org_id, l.level, masked.v2_log_words(l.id) as message, l.counts from v2_import.log l;

-- A statement's own values (a text in quotes) are out of the statistics and of what runs now.
create or replace function masked.query_shape(q text) returns text
language sql immutable parallel safe set search_path = '' as $$
  select masked.personal(regexp_replace(regexp_replace(q, '([$][A-Za-z_]*[$]).*?\1', '$…$', 'g'), '''([^'']|'''')*(''|$)', '''…''', 'g'))
$$;
create or replace function masked.statements()
returns table (rolname name, calls bigint, total_exec_time double precision, mean_exec_time double precision, max_exec_time double precision, rows bigint, shared_blks_hit bigint, shared_blks_read bigint, query text)
language sql stable security definer set search_path = '' as $$
  select r.rolname, s.calls, s.total_exec_time, s.mean_exec_time, s.max_exec_time, s.rows,
         s.shared_blks_hit, s.shared_blks_read, masked.query_shape(s.query)
    from extensions.pg_stat_statements s
    left join pg_catalog.pg_roles r on r.oid = s.userid
$$;
create or replace function masked.activity()
returns table (pid integer, usename name, application_name text, backend_type text, state text, backend_start timestamptz, xact_start timestamptz, query_start timestamptz, state_change timestamptz, wait_event_type text, wait_event text, blocked_by integer[], query text)
language sql stable security definer set search_path = '' as $$
  select a.pid, a.usename, a.application_name, a.backend_type, a.state,
         a.backend_start, a.xact_start, a.query_start, a.state_change,
         a.wait_event_type, a.wait_event, pg_catalog.pg_blocking_pids(a.pid), masked.query_shape(a.query)
    from pg_catalog.pg_stat_activity a
$$;

-- ---- 5. the issues, for Claude ---------------------------------------------------------------------
-- The dashboard reads an issue whole (diag.ops_issue, public.ops_issue_get). The door of GitHub Actions
-- (apps/web/worker/issuesDoor.ts) and Claude's logins read it here.

-- Who wrote or holds something, for Claude: the team's jobs by their name, and a person as "a person".
create or replace function masked.who(p text) returns text
language sql immutable set search_path = '' as $$
  select case when p is null then null
    when p ~ '^(Claude|Merges|Deploys|Nightly|Tutorial films|Ops dashboard|The watch|Linear)' then p else 'a person' end
$$;

create or replace function masked.issue_row(p jsonb, p_people text[]) returns jsonb
language sql stable set search_path = '' as $$
  select p
    || case when p ? 'title' then jsonb_build_object('title', masked.names_out(p->>'title', p_people)) else '{}' end
    || case when p ? 'assignee' then jsonb_build_object('assignee', masked.who(p->>'assignee')) else '{}' end
    || case when p ? 'creator' then jsonb_build_object('creator', masked.who(p->>'creator')) else '{}' end
    || case when p ? 'description' then jsonb_build_object('description', masked.issue_words(p->>'description', p_people)) else '{}' end
    || case when jsonb_typeof(p->'comments') = 'array' then jsonb_build_object('comments', coalesce((
         select jsonb_agg(c.v || jsonb_build_object('author', masked.who(c.v->>'author'), 'body', masked.issue_words(c.v->>'body', p_people)) order by c.n)
           from jsonb_array_elements(p->'comments') with ordinality c(v, n)), '[]')) else '{}' end
    || case when jsonb_typeof(p->'links') = 'array' then jsonb_build_object('links', coalesce((
         select jsonb_agg(case when jsonb_typeof(l.v) = 'object' then l.v || jsonb_build_object('title', masked.names_out(l.v->>'title', p_people)) else l.v end order by l.n)
           from jsonb_array_elements(p->'links') with ordinality l(v, n)), '[]')) else '{}' end
$$;

create or replace function public.ops_claude_issue(p_issue text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select masked.issue_row(i.v, masked.people_words()) from (select public.ops_issue_get(p_issue) as v) i where i.v is not null
$$;
create or replace function public.ops_claude_issues(p jsonb) returns jsonb
language sql stable security definer set search_path = '' as $$
  with people as materialized (select masked.people_words() as w)
  select coalesce(jsonb_agg(masked.issue_row(i.v, people.w) order by i.n), '[]')
    from people, jsonb_array_elements(public.ops_issue_list(p)) with ordinality i(v, n)
$$;
-- The same for Claude's logins, by the issue's name: select masked.issue('LAN-12').
create or replace function masked.issue(p_issue text) returns jsonb
language sql stable security definer set search_path = '' as $$ select public.ops_claude_issue(p_issue) $$;

-- Claude changes the top of an issue's text, its summary, and never sees the words below as they were
-- written. So a job sends the new top alone and the rest stays as it is: `p->'top'` replaces what stands above
-- "**What the watch saw**". Answers the issue's row, or null.
create or replace function public.ops_claude_issue_update(p_issue text, p jsonb, p_actor text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  mark constant text := '**What the watch saw**';
  had text;
begin
  if p ? 'top' then
    select i.description into had from ops.issues i where i.number = ops.issue_number(p_issue) for update;
    if not found then return null; end if;
    if position(mark in had) = 0 then raise exception 'the text holds no "What the watch saw": its top cannot be told from a person''s words' using errcode = '22023'; end if;
    p := (p - 'top') || jsonb_build_object('description', rtrim(p->>'top', E' \n') || E'\n\n' || substr(had, position(mark in had)));
  elsif p ? 'description' then
    raise exception 'send the top of the text alone, as top' using errcode = '22023';
  end if;
  return masked.issue_row(public.ops_issue_update(p_issue, p, p_actor), masked.people_words());
end $$;

-- What the team typed on the map of the ops dashboard, for the Worker, which keeps it outside the database
-- (apps/web/worker/claudeWords.ts): a text for each text, in the same order.
create or replace function public.ops_claude_words(p_texts text[]) returns text[]
language sql stable security definer set search_path = '' as $$
  with people as materialized (select masked.people_words() as w)
  select coalesce(array_agg(coalesce(masked.names_out(x.t, people.w), '') order by x.n), '{}')
    from people, unnest(p_texts) with ordinality x(t, n)
$$;

revoke all on function public.ops_claude_issue(text), public.ops_claude_issues(jsonb), public.ops_claude_issue_update(text, jsonb, text), public.ops_claude_words(text[]) from public, anon, authenticated;
grant execute on function public.ops_claude_issue(text), public.ops_claude_issues(jsonb), public.ops_claude_issue_update(text, jsonb, text), public.ops_claude_words(text[]) to service_role;

-- ---- 6. what the workflows are given ----------------------------------------------------------------

-- Turn into an issue (public.ops_report_for_issue) and the watch (public.ops_user_issue_watch) as
-- 20261221170000_report_marks.sql made them, but with a person's words through the filter. The pictures and the
-- voice note are only said to be there.
create or replace function public.ops_report_for_issue(p_source text, p_item text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_item text := lower(btrim(coalesce(p_item, '')));
  v jsonb;
begin
  if p_source = 'report' and v_item ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select jsonb_build_object('source', 'report', 'id', f.id, 'at', f.created_at, 'kind', f.kind,
        'subject', null, 'text', left(masked.report_words(f.id), 4000), 'screen', f.context->>'screen', 'os', f.context->>'os',
        'app', ops.user_issue_build(coalesce(f.context, '{}'::jsonb)), 'uiLanguage', f.context->>'uiLanguage',
        'screenshot', f.screenshot is not null, 'picture', f.picture is not null, 'voiceMs', f.voice_ms, 'files', 0,
        'issue', u.issue, 'issueUrl', u.issue_url)
      into v
      from diag.feedback f left join ops.user_issues u on u.key = 'feedback:' || f.id::text
     where f.id = v_item::uuid;
  elsif p_source = 'email' and v_item ~ '^[1-9][0-9]{0,17}$' then
    select jsonb_build_object('source', 'email', 'id', e.id, 'at', e.received_at, 'kind', 'email',
        'subject', left(masked.email_subject(e.id), 300), 'text', left(masked.email_words(e.id), 4000), 'screen', null, 'os', null,
        'app', null, 'uiLanguage', null, 'screenshot', false, 'picture', false, 'voiceMs', null, 'files', jsonb_array_length(e.files),
        'issue', u.issue, 'issueUrl', u.issue_url)
      into v
      from ops.contact_emails e left join ops.user_issues u on u.key = 'email:' || e.id::text
     where e.id = v_item::bigint;
  end if;
  return v;
end $$;
revoke all on function public.ops_report_for_issue(text, text) from public, anon, authenticated;
grant execute on function public.ops_report_for_issue(text, text) to service_role;

create or replace function public.ops_user_issue_watch(p_lines jsonb default '[]'::jsonb) returns jsonb
language sql stable security definer set search_path = '' as $$
  with people as materialized (select masked.people_words() as w), h as materialized (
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
             'level', left(l.v->>'level', 20), 'text', masked.names_out(left(l.v->>'text', 600), people.w), 'title', masked.names_out(left(l.v->>'title', 120), people.w),
             'part', left(l.v->>'part', 40), 'link', case when l.v->>'link' ~ '^https://' then left(l.v->>'link', 500) end)),
           case when l.v->>'settleMin' ~ '^[0-9]{1,6}$' then least(greatest((l.v->>'settleMin')::int, 30), 64800) else 60 end
    from (select distinct on (v->>'key') v->>'key' as key, v
          from jsonb_array_elements(case when jsonb_typeof(p_lines) = 'array' then p_lines else '[]'::jsonb end) v
          where jsonb_typeof(v) = 'object' and length(v->>'key') <= 290 and v->>'key' ~ '^ops:[A-Za-z0-9 _.:()/#@-]+$'
          limit 50) l, people
  ), fb as materialized (
    select f.id, f.created_at, f.context, f.screenshot is not null as screenshot, f.picture is not null as picture, f.voice_ms, f.install_id
    from diag.feedback f
    where f.kind = 'bug' and f.created_at > now() - interval '14 days' and f.done_at is null
      and not exists (select 1 from ops.watch_ignored w where w.profile_id = f.profile_id)
      and not exists (select 1 from ops.user_issues u where u.key = 'feedback:' || f.id::text)
  ), em as materialized (
    -- The emails to the contact address that no look has judged, of the last 14 days, unless staff marked them
    -- resolved or archived first. Never who sent it: no name or address, and the subject and text with every word we
    -- do not know hidden (masked.words_out), as the privacy policy says (2026-12-31).
    select e.id, e.received_at, length(e.body) > 2000 as long, e.cut, jsonb_array_length(e.files) as files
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
      'feedback', jsonb_build_object('id', f.id, 'at', f.created_at, 'body', left(masked.report_words(f.id), 2000), 'screen', f.context->>'screen',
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
      'email', jsonb_build_object('id', e.id, 'at', e.received_at, 'subject', left(masked.email_subject(e.id), 300),
        'body', left(masked.email_words(e.id), 2000), 'cut', e.cut or e.long, 'files', e.files)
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

-- Claude does not get pictures of a person's screen any more (20261104050000_user_issue_evidence.sql).
drop function if exists public.ops_user_issue_media(uuid);

-- An admin's words to Claude: a person's email, number or name in them is out.
create or replace function public.ops_user_issue_notes(p_issue text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'waiting', coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'at', n.at, 'text', masked.names_out(n.text, p.w), 'go', n.go, 'thread', n.thread, 'claude', n.claude, 'tries', n.tries) order by n.at)
      from ops.user_issue_notes n
      where n.issue = p_issue and n.answered_at is null and n.tries <= ops._note_tries(n.claude)), '[]'::jsonb),
    'before', coalesce((select jsonb_agg(jsonb_build_object('at', b.at, 'text', masked.names_out(b.text, p.w), 'result', b.result, 'answer', b.answer, 'go', b.go, 'thread', b.thread, 'claude', b.claude) order by b.at)
      from (select * from ops.user_issue_notes n where n.issue = p_issue and n.answered_at is not null order by n.at desc limit 5) b), '[]'::jsonb),
    'askFirst', exists (select 1 from ops.tutorial_suggestions s where s.issue = p_issue and s.app_asked_at is not null and s.app_ask_first))
  from (select masked.people_words() as w) p
$$;
revoke all on function public.ops_user_issue_notes(text) from public, anon, authenticated;
grant execute on function public.ops_user_issue_notes(text) to service_role;

create or replace function public.ops_agent_choices() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'lessons', coalesce((select jsonb_agg(jsonb_build_object('at', x.at, 'issue', x.issue, 'text', x.text) order by x.at desc)
      from (select * from ops.agent_lessons a where a.removed_at is null order by a.at desc limit 40) x), '[]'::jsonb),
    'answers', coalesce((select jsonb_agg(jsonb_build_object('at', x.at, 'issue', x.issue, 'text', masked.names_out(x.text, p.w), 'result', x.result, 'answer', x.answer) order by x.at desc)
      from (select * from ops.user_issue_notes n where n.answered_at is not null and not n.claude order by n.at desc limit 12) x), '[]'::jsonb),
    'handled', coalesce((select jsonb_agg(jsonb_build_object('at', x.at, 'issue', x.target, 'closed', masked.names_out(x.detail::text, p.w),
        'decision', f.decision, 'reason', f.reason, 'verdict', f.verdict) order by x.at desc)
      from (select * from ops.actions a where a.action = 'issue_close' and a.result = 'ok' order by a.at desc limit 12) x
      left join ops.user_issue_fixes f on f.issue = x.target), '[]'::jsonb))
  from (select masked.people_words() as w) p
$$;
revoke all on function public.ops_agent_choices() from public, anon, authenticated;
grant execute on function public.ops_agent_choices() to service_role;

-- A question from a card of the dashboard: the card's words whole through the filter where the page shows people or
-- what they wrote, and without people's names, addresses and numbers elsewhere, so the counts it asks about stay.
create or replace function public.ops_card_questions_waiting() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'card', w.card, 'page', w.page, 'title', masked.names_out(w.title, people.w),
      'context', case when w.page in ('userreports', 'support', 'people', 'teamemails', 'access', 'roadmap', 'tutorials', 'lookup', 'start')
        then masked.words_out(w.context) else masked.names_out(w.context, people.w) end, 'text', masked.names_out(w.text, people.w), 'at', w.at,
      'before', coalesce((select jsonb_agg(jsonb_build_object('at', b.at, 'text', masked.names_out(b.text, people.w), 'answer', b.answer) order by b.at)
        from (select * from ops.card_questions p where p.card = w.card and p.answered_at is not null and p.answer is not null
              order by p.at desc limit 3) b), '[]'::jsonb)) order by w.at), '[]'::jsonb)
  from (select * from ops.card_questions q
        where q.answered_at is null and q.tries < ops._card_question_tries()
        order by q.at limit 5) w, (select masked.people_words() as w) people
$$;
revoke all on function public.ops_card_questions_waiting() from public, anon, authenticated;
grant execute on function public.ops_card_questions_waiting() to service_role;

create or replace function public.ops_line_resolves_due() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'line', r.line, 'part', r.part, 'level', r.level, 'measure', r.measure,
      'title', masked.names_out(r.title, people.w), 'text', masked.names_out(r.text, people.w), 'at', r.at, 'checkedAt', r.checked_at, 'why', r.why) order by coalesce(r.tried_at, r.at)), '[]'::jsonb)
  from (select * from ops.line_resolves q
        where q.ended_at is null and q.verdict is distinct from 'back' and coalesce(q.tried_at, q.at) < now() - ops._line_resolve_every()
        order by coalesce(q.tried_at, q.at) limit 20) r, (select masked.people_words() as w) people
$$;
revoke all on function public.ops_line_resolves_due() from public, anon, authenticated;
grant execute on function public.ops_line_resolves_due() to service_role;

-- The tutorials: a comment on YouTube is a person's words, a note is the team's. Claude's own English and reply
-- to a comment go through the filter too, since the older ones were made from the comment as it was written.
create or replace function masked.tutorial_words(p jsonb, p_people text[]) returns jsonb
language sql stable set search_path = '' as $$
  select case jsonb_typeof(p)
    when 'array' then coalesce((select jsonb_agg(masked.tutorial_words(x.v, p_people) order by x.n) from jsonb_array_elements(p) with ordinality x(v, n)), '[]')
    when 'object' then case
      when p ? 'youtubeId' and p ? 'replyEnglish' and p->>'kind' = 'comment' then p || jsonb_build_object('text', masked.words_out(p->>'text'),
        'english', masked.words_out(p->>'english'), 'reply', masked.words_out(p->>'reply'), 'replyEnglish', masked.words_out(p->>'replyEnglish'))
      else coalesce((select jsonb_object_agg(x.k, case
          when jsonb_typeof(x.v) = 'string' and x.k in ('text', 'title', 'detail', 'reason', 'note', 'why') then to_jsonb(masked.names_out(x.v #>> '{}', p_people))
          when jsonb_typeof(x.v) in ('array', 'object') then masked.tutorial_words(x.v, p_people)
          else x.v end) from jsonb_each(p) x(k, v)), '{}') end
    else p end
$$;

create or replace function public.ops_tutorial_review_state() returns jsonb
language sql stable security definer set search_path = '' as $$
  select masked.tutorial_words(t.v, masked.people_words()) from (select jsonb_build_object(
    'last', (select jsonb_build_object('sha', r.sha, 'at', r.at) from ops.tutorial_reviews r order by r.at desc, r.id desc limit 1),
    'inputs', coalesce((select jsonb_agg(ops.tutorial_input_json(x.i) order by (x.i).at)
      from (select i from ops.tutorial_inputs i where ops.tutorial_input_open(i.id, i.looked_at) order by i.at limit 2000) x), '[]'::jsonb),
    'suggestions', coalesce((select jsonb_agg(ops.tutorial_suggestion_json(x.s) order by (x.s).made_at)
      from (select s from ops.tutorial_suggestions s where s.decision is null or s.made_at > now() - interval '180 days'
            order by s.made_at desc limit 1000) x), '[]'::jsonb),
    'videos', coalesce((select jsonb_agg(jsonb_build_object('tutorial', t.tutorial, 'title', t.title, 'filmedAt', t.made_at) order by t.tutorial)
      from (select distinct on (tutorial) tutorial, title, made_at from ops.tutorial_videos where language = 'en'
            order by tutorial, made_at desc) t), '[]'::jsonb)
  ) as v) t
$$;
revoke all on function public.ops_tutorial_review_state() from public, anon, authenticated;
grant execute on function public.ops_tutorial_review_state() to service_role;

create or replace function public.ops_tutorial_fixes(p_limit int) returns jsonb
language sql stable security definer set search_path = '' as $$
  select masked.tutorial_words(t.v, masked.people_words()) from (select jsonb_build_object(
    'toFix', coalesce((select jsonb_agg(ops.tutorial_suggestion_json(x.s) order by x.up, (x.s).decided_at)
      from (select s, not exists (select 1 from ops.tutorial_not_up() n where n.tutorial = s.tutorial and (s.language is null or n.language = s.language)) as up
            from ops.tutorial_suggestions s
            where ops.tutorial_fixable(s) and s.app_asked_at is null
              and (s.fix_state is null or (s.fix_state = 'working' and s.fix_at < now() - interval '3 hours')
                or (ops.tutorial_fix_retries(s) and s.fix_at < now() - interval '20 minutes'))
            order by up, s.decided_at limit least(greatest(p_limit, 0), 10)) x), '[]'::jsonb),
    'open', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'pr', s.fix_pr, 'at', s.fix_at, 'tutorial', s.tutorial,
        'language', s.language, 'title', s.title, 'detail', s.detail) order by s.fix_at)
      from ops.tutorial_suggestions s where s.fix_state = 'open'), '[]'::jsonb),
    'refilm', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'tutorial', s.tutorial, 'language', s.language, 'pr', x.pr) order by s.app_asked_at)
      from ops.tutorial_suggestions s join ops.user_issue_fixes x on x.issue = s.issue and x.at >= s.app_asked_at and x.pr is not null
      where s.app_asked_at > now() - interval '30 days' and s.app_refilm_at is null), '[]'::jsonb),
    'failed', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'tutorial', s.tutorial, 'language', s.language,
        'fixAt', s.fix_at, 'note', s.fix_note, 'filmedAt', f.made_at) order by s.fix_at)
      from ops.tutorial_suggestions s
      cross join lateral (select max(v.made_at) as made_at from ops.tutorial_videos v
        where v.tutorial = s.tutorial and v.language = coalesce(s.language, 'en')) f
      where s.fix_state = 'failed' and s.fix_at > now() - interval '30 days' and s.app_asked_at is null and s.tutorial is not null
        and (s.fixed_at is null or s.fixed_merged_at <= s.fix_at) and f.made_at > s.fix_at), '[]'::jsonb)
  ) as v) t
$$;
revoke all on function public.ops_tutorial_fixes(int) from public, anon, authenticated;
grant execute on function public.ops_tutorial_fixes(int) to service_role;

-- ---- 7. what Claude's logins may read ----------------------------------------------------------------

-- None of the filter's functions, but the views and the functions that take a row's id.
revoke all on all functions in schema masked from public, anon, authenticated, claude_reader, agent_reader;
grant execute on function masked.personal(text), masked.payload(jsonb), masked.statements(), masked.activity(),
  masked.report_words(uuid), masked.email_subject(bigint), masked.email_words(bigint), masked.roadmap_words(uuid), masked.note_words(uuid),
  masked.org_name_rows(), masked.org_role_rows(), masked.language_rows(), masked.library_item_rows(),
  masked.library_document(text), masked.v2_log_words(bigint), masked.find(text), masked.issue(text) to claude_reader, agent_reader;
grant select on masked.feedback, masked.contact_emails, masked.roadmap_notes, masked.user_issue_notes, masked.org_names, masked.org_roles, masked.languages,
  masked.library_items, masked.library_documents, masked.v2_log, masked.slow_statements, masked.connections to claude_reader, agent_reader;

-- `npm run diag` reads the same words and names as Claude does.
grant usage on schema masked to diag_reader;
grant select on masked.feedback to diag_reader;
grant execute on function masked.report_words(uuid), masked.find(text) to diag_reader;

-- Columns with a person's name, picture, voice or words, or a name someone typed for a thing: closed to both.
-- Every other column stays as it is, and one a later migration adds to these tables is closed until it is
-- granted. server/claudeReadersSmoke.sql holds the lists of what may be read.
do $$
declare
  c record;
  r text;
  keep text;
begin
  for c in
    select x.tab, x.cols from (values
      ('public.profiles', '{display_name,avatar_blob}'),
      ('public.api_tokens', '{name,client_name}'),
      ('public.invites', '{label}'), ('public.review_links', '{label}'),
      ('public.global_viewers', '{granted_by,revoked_by,note}'), ('public.org_features', '{granted_by,revoked_by}'), ('public.org_importers', '{granted_by,revoked_by}'),
      ('public.org_verifications', '{domain,granted_by,revoked_by}'), ('public.org_verification_requests', '{domain,decided_by}'),
      ('public.content_reports', '{resolution,resolved_by}'), ('public.import_runs', '{requested_by,accepted_by}'),
      ('public.org_names', '{name}'), ('public.org_roles', '{name}'), ('public.languages', '{added_name,renamed}'), ('public.public_languages', '{name}'),
      ('public.library_items', '{name,description,copied_from}'), ('public.library_subscriptions', '{name,source_org_name}'), ('public.library_versions', '{note}'), ('public.library_documents', '{body}'),
      ('public.notifications', '{title}'), ('public.timing_jobs', '{note}'), ('public.timing_reviews', '{note}'),
      ('diag.feedback', '{body,shared_name,shared_email,screenshot,picture,voice}'),
      ('ops.actions', '{detail}'), ('ops.card_questions', '{title,context,text}'), ('ops.forward_faults', '{title,body}'),
      ('ops.issues', '{description,assignee,creator}'), ('ops.issue_comments', '{author,body}'), ('ops.issue_events', '{actor,from_assignee,to_assignee}'),
      ('ops.issue_links', '{author,title,subtitle}'), ('ops.issue_files', '{bytes}'),
      ('ops.roadmap_notes', '{words,email}'), ('ops.team_accounts', '{note}'), ('ops.watch_ignored', '{note}'), ('ops.user_issue_notes', '{text}'),
      ('ops.tutorial_inputs', '{text,english,reply,reply_english}'),
      ('v2_import.arrivals', '{projects}'), ('v2_import.files', '{name}'), ('v2_import.ledger', '{entry}'), ('v2_import.log', '{message}'), ('v2_import.moves', '{moved_by}'),
      ('v2_import.orgs', '{name,admins,updated_by}'), ('v2_import.passes', '{started_by}'), ('v2_import.people_links', '{confirmed_by}'),
      ('v2_import.placements', '{name,confirmed_by,updated_by}'), ('v2_import.roles', '{updated_by}')) x(tab, cols)
  loop
    if to_regclass(c.tab) is null then continue; end if;
    foreach r in array array['claude_reader', 'agent_reader'] loop
      select string_agg(quote_ident(a.attname), ', ' order by a.attnum) into keep from pg_catalog.pg_attribute a
       where a.attrelid = c.tab::regclass and a.attnum > 0 and not a.attisdropped
         and a.attname <> all (c.cols::text[]) and has_column_privilege(r, a.attrelid, a.attnum, 'select');
      execute format('revoke select on %s from %I', c.tab, r);
      if keep is not null then execute format('grant select (%s) on %s to %I', keep, c.tab, r); end if;
    end loop;
  end loop;
end $$;

-- claude_reader ran every report of diag. It keeps those that answer ids, counts and times, by name:
-- the others name an organization or a language, or hold what a person or an admin wrote
-- (masked.find is diag.find for Claude).
do $$
declare
  f record;
begin
  for f in select p.oid::regprocedure::text as fn, p.proname from pg_catalog.pg_proc p where p.pronamespace = 'diag'::regnamespace loop
    execute format('revoke execute on function %s from claude_reader, agent_reader', f.fn);
    if f.proname in ('clean', 'numbers', 'totals', 'is_code', 'is_token', 'daily_backfill_days', 'daily_backfill_hours', 'schema', 'migrations_applied',
        'error', 'inbox_health', 'install_summary', 'job_history', 'jobs', 'language_health', 'members', 'nearby_summary', 'org_summary', 'our_accounts', 'person', 'rpc_stats',
        'summary', 'timeline', 'v2_import_status', 'v2_person', 'ops_counts_since', 'ops_cron', 'ops_database', 'ops_growth', 'ops_integrations', 'ops_limits',
        'ops_push', 'ops_quiet_accounts', 'ops_series', 'ops_sizes', 'ops_support', 'ops_tutorial_films', 'ops_tutorials', 'ops_user_issue_diagrams', 'ops_user_issues',
        'ops_version_floor', 'ops_youtube_runs') then
      execute format('grant execute on function %s to claude_reader', f.fn);
    end if;
  end loop;
end $$;
