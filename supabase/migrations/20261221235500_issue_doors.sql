-- The team's issues live in the database from the switch on (docs/issues-plan.md, step 2,
-- docs/decisions/2026-12-21-issues-move-from-linear-into-the-database.md): the doors that file, change, comment
-- on and read an issue, and what the ops dashboard's Issues page reads.
--
-- Caleb Koster, 2026-12-21: "Let's switch it all over right now", and "we do not need to create a full
-- replacement of linear. We just need a place to store issues with the attributes we're currently making use of
-- in linear to track issues with the app itself."
--
-- 1. ops.issue_state_names: the states an issue can be in, Linear's workflow states of the team, with Linear's
--    kind for each. An issue is closed when its kind is completed, canceled or duplicate, except Outage, which
--    waits for a fix (as scripts/watch-model.mjs isClosedState says).
-- 2. Writing (service_role: the app Worker's door for jobs, apps/web/worker/issuesDoor.ts, and its dashboard
--    actions): ops_issue_new gives the next LAN number after the highest there is, so numbers go on from
--    Linear's; ops_issue_update changes the state, title, text, priority, assignee, labels or parent and keeps
--    each change in ops.issue_events; ops_issue_comment_add, ops_issue_link_add and ops_issue_relate add a
--    comment, a link (a pull request) and a relation; ops_issue_file_add keeps a file the text shows. A person or
--    a job is named by display name only.
-- 3. Reading (service_role): ops_issue_get (one issue whole) and ops_issue_list (by number, state, label, title
--    or change time).
-- 4. The dashboard (diag_reader): diag.ops_issues() the list, diag.ops_issue(n) one issue with its comments,
--    links, relations and history, and diag.ops_issue_file(path) a file an issue shows.

-- 1. The states.
create table if not exists ops.issue_state_names (
  name text primary key check (length(name) between 1 and 40),
  -- Linear's kind: backlog, unstarted, started, completed, canceled or duplicate.
  kind text not null check (kind in ('triage', 'backlog', 'unstarted', 'started', 'completed', 'canceled', 'duplicate')),
  position smallint not null
);
insert into ops.issue_state_names (name, kind, position) values
  ('Backlog', 'backlog', 1), ('Todo', 'unstarted', 2), ('In Progress', 'started', 3), ('Verifying', 'started', 4),
  ('Deploying', 'started', 5), ('Live', 'completed', 6), ('Outage', 'canceled', 7), ('Canceled', 'canceled', 8),
  ('Duplicate', 'duplicate', 9)
on conflict (name) do update set kind = excluded.kind, position = excluded.position;
alter table ops.issue_state_names enable row level security;
revoke all on ops.issue_state_names from public, anon, authenticated;

create or replace function ops.issue_closed(p_state text, p_kind text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p_kind = 'completed' or (p_kind in ('canceled', 'duplicate') and p_state <> 'Outage'), false)
$$;
revoke all on function ops.issue_closed from public, anon, authenticated;

-- Rows made here, not copied, get their own ids.
alter table ops.issue_comments alter column id set default gen_random_uuid();
alter table ops.issue_events alter column id set default gen_random_uuid();
alter table ops.issue_links alter column id set default gen_random_uuid();
alter table ops.issue_relations alter column id set default gen_random_uuid();

-- 'LAN-123' or '123' to the number, or null.
create or replace function ops.issue_number(p_issue text) returns int
language sql immutable set search_path = '' as $$
  select case when btrim(coalesce(p_issue, '')) ~* '^(LAN-)?[1-9][0-9]{0,8}$'
              then regexp_replace(btrim(p_issue), '^[A-Za-z]+-', '')::int end
$$;
revoke all on function ops.issue_number from public, anon, authenticated;

-- An issue as the doors and the page give it, without its text, comments or history.
create or replace function ops.issue_row(i ops.issues) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'issue', i.issue, 'number', i.number, 'title', i.title, 'state', i.state, 'stateType', i.state_type,
    'closed', ops.issue_closed(i.state, i.state_type), 'priority', i.priority, 'assignee', i.assignee,
    'creator', i.creator, 'labels', to_jsonb(i.labels), 'parent', i.parent, 'createdAt', i.created_at,
    'updatedAt', i.updated_at, 'startedAt', i.started_at,
    'closedAt', case when ops.issue_closed(i.state, i.state_type) then coalesce(i.completed_at, i.canceled_at, i.updated_at) end)
$$;
revoke all on function ops.issue_row from public, anon, authenticated;

-- 2. Writing.

-- A new issue: {title, description?, state?, priority?, assignee?, creator?, labels?, parent?}. Answers {issue, number}.
create or replace function public.ops_issue_new(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_title text := btrim(coalesce(p->>'title', ''));
  v_state text := coalesce(nullif(btrim(p->>'state'), ''), 'Backlog');
  v_kind text;
  v_labels text[] := coalesce(array(select distinct btrim(x) from jsonb_array_elements_text(coalesce(p->'labels', '[]')) x where btrim(x) <> ''), '{}');
  v_number int;
begin
  if length(v_title) not between 1 and 1000 then raise exception 'an issue needs a title of 1 to 1000 characters' using errcode = '22023'; end if;
  select s.kind into v_kind from ops.issue_state_names s where s.name = v_state;
  if v_kind is null then raise exception 'no state %', v_state using errcode = '22023'; end if;
  if coalesce((p->>'priority')::int, 0) not between 0 and 4 then raise exception 'priority is 0 to 4' using errcode = '22023'; end if;
  -- One new number at a time: the next after the highest, Linear's included.
  perform pg_advisory_xact_lock(hashtext('ops.issues number'));
  select coalesce(max(i.number), 0) + 1 into v_number from ops.issues i;
  insert into ops.issues (number, title, description, state, state_type, priority, assignee, creator, labels, parent,
                          created_at, updated_at, started_at, completed_at, canceled_at)
  values (v_number, v_title, coalesce(p->>'description', ''), v_state, v_kind, coalesce((p->>'priority')::smallint, 0),
          nullif(left(btrim(p->>'assignee'), 200), ''), nullif(left(btrim(p->>'creator'), 200), ''), v_labels,
          nullif(upper(btrim(p->>'parent')), ''), now(), now(),
          case when v_kind = 'started' then now() end, case when v_kind = 'completed' then now() end,
          case when v_kind in ('canceled', 'duplicate') then now() end);
  insert into ops.issue_events (issue, at, actor, to_state, to_title, to_assignee, to_priority, added_labels)
  values (v_number, clock_timestamp(), nullif(left(btrim(p->>'creator'), 200), ''), v_state, v_title, nullif(left(btrim(p->>'assignee'), 200), ''),
          coalesce((p->>'priority')::smallint, 0), v_labels);
  return jsonb_build_object('issue', 'LAN-' || v_number, 'number', v_number);
end $$;

-- A change: any of {state, title, description, priority, assignee (null unassigns), labelsAdd, labelsRemove,
-- parent}. Keeps what changed in ops.issue_events, at the clock's time, so two changes in one transaction keep their order. Answers the issue's row, or null when there is no such issue.
create or replace function public.ops_issue_update(p_issue text, p jsonb, p_actor text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  n int := ops.issue_number(p_issue);
  was ops.issues;
  now_ ops.issues;
  v_state text;
  v_kind text;
  v_title text;
  v_priority smallint;
  v_assignee text;
  v_labels text[];
  v_add text[] := coalesce(array(select btrim(x) from jsonb_array_elements_text(coalesce(p->'labelsAdd', '[]')) x where btrim(x) <> ''), '{}');
  v_remove text[] := coalesce(array(select btrim(x) from jsonb_array_elements_text(coalesce(p->'labelsRemove', '[]')) x), '{}');
  v_parent text;
  v_description text;
begin
  select * into was from ops.issues where number = n for update;
  if not found then return null; end if;
  v_state := coalesce(nullif(btrim(p->>'state'), ''), was.state);
  select s.kind into v_kind from ops.issue_state_names s where s.name = v_state;
  if v_kind is null then
    if v_state = was.state then v_kind := was.state_type;
    else raise exception 'no state %', v_state using errcode = '22023'; end if;
  end if;
  v_title := coalesce(nullif(btrim(p->>'title'), ''), was.title);
  if length(v_title) > 1000 then raise exception 'a title is at most 1000 characters' using errcode = '22023'; end if;
  v_priority := coalesce((p->>'priority')::smallint, was.priority);
  if v_priority not between 0 and 4 then raise exception 'priority is 0 to 4' using errcode = '22023'; end if;
  v_assignee := case when p ? 'assignee' then nullif(left(btrim(p->>'assignee'), 200), '') else was.assignee end;
  v_labels := coalesce(array(select distinct l from unnest(was.labels || v_add) l where not (l = any (v_remove)) order by 1), '{}');
  v_parent := case when p ? 'parent' then nullif(upper(btrim(p->>'parent')), '') else was.parent end;
  v_description := case when p ? 'description' then coalesce(p->>'description', '') else was.description end;
  if v_state = was.state and v_title = was.title and v_priority = was.priority and v_assignee is not distinct from was.assignee
     and v_labels = coalesce(array(select l from unnest(was.labels) l order by 1), '{}') and v_parent is not distinct from was.parent
     and v_description = was.description then
    return ops.issue_row(was);
  end if;
  update ops.issues set
    state = v_state, state_type = v_kind, title = v_title, priority = v_priority, assignee = v_assignee, labels = v_labels,
    parent = v_parent, description = v_description, updated_at = now(),
    started_at = case when v_state <> was.state and v_kind = 'started' then coalesce(was.started_at, now()) else was.started_at end,
    completed_at = case when v_state = was.state then was.completed_at when v_kind = 'completed' then now() end,
    canceled_at = case when v_state = was.state then was.canceled_at when v_kind in ('canceled', 'duplicate') then now() end
  where number = n
  returning * into now_;
  insert into ops.issue_events (issue, at, actor, from_state, to_state, from_title, to_title, from_priority, to_priority,
                                from_assignee, to_assignee, added_labels, removed_labels, description_changed)
  values (n, clock_timestamp(), nullif(left(btrim(p_actor), 200), ''),
          case when was.state <> now_.state then was.state end, case when was.state <> now_.state then now_.state end,
          case when was.title <> now_.title then was.title end, case when was.title <> now_.title then now_.title end,
          case when was.priority <> now_.priority then was.priority end, case when was.priority <> now_.priority then now_.priority end,
          case when was.assignee is distinct from now_.assignee then was.assignee end,
          case when was.assignee is distinct from now_.assignee then now_.assignee end,
          coalesce(array(select l from unnest(now_.labels) l where not (l = any (was.labels))), '{}'),
          coalesce(array(select l from unnest(was.labels) l where not (l = any (now_.labels))), '{}'),
          was.description <> now_.description);
  return ops.issue_row(now_);
end $$;

-- A comment. Answers its id, or null when there is no such issue.
create or replace function public.ops_issue_comment_add(p_issue text, p_author text, p_body text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  n int := ops.issue_number(p_issue);
  v_id uuid;
begin
  if length(btrim(coalesce(p_body, ''))) = 0 then raise exception 'a comment needs words' using errcode = '22023'; end if;
  if length(p_body) > 200000 then raise exception 'a comment is at most 200,000 characters' using errcode = '22023'; end if;
  if not exists (select 1 from ops.issues where number = n) then return null; end if;
  insert into ops.issue_comments (issue, author, body, created_at, updated_at)
  values (n, nullif(left(btrim(p_author), 200), ''), p_body, now(), now())
  returning id into v_id;
  update ops.issues set updated_at = now() where number = n;
  return v_id;
end $$;

-- A link (a pull request, a run). The same address twice is one link, with the newer title. Answers its id, or null.
create or replace function public.ops_issue_link_add(p_issue text, p_url text, p_title text, p_author text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  n int := ops.issue_number(p_issue);
  v_id uuid;
begin
  if coalesce(p_url, '') !~ '^https://' or length(p_url) > 4000 then raise exception 'a link is an https address' using errcode = '22023'; end if;
  if not exists (select 1 from ops.issues where number = n) then return null; end if;
  select id into v_id from ops.issue_links where issue = n and url = p_url limit 1;
  if v_id is not null then
    update ops.issue_links set title = coalesce(nullif(left(p_title, 2000), ''), title) where id = v_id;
    return v_id;
  end if;
  insert into ops.issue_links (issue, url, title, source, author, created_at)
  values (n, p_url, nullif(left(p_title, 2000), ''),
          case when p_url ~ '^https://github\.com/' then 'github' end, nullif(left(btrim(p_author), 200), ''), now())
  returning id into v_id;
  return v_id;
end $$;

-- A relation between two issues: blocks, duplicate, related or similar. The same one twice is one row.
create or replace function public.ops_issue_relate(p_from text, p_to text, p_type text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_from text := upper(btrim(coalesce(p_from, '')));
  v_to text := upper(btrim(coalesce(p_to, '')));
  v_id uuid;
begin
  if p_type is null or p_type not in ('blocks', 'duplicate', 'related', 'similar') then raise exception 'invalid relation' using errcode = '22023'; end if;
  if v_from !~ '^[A-Z][A-Z0-9]{0,9}-[0-9]{1,9}$' or v_to !~ '^[A-Z][A-Z0-9]{0,9}-[0-9]{1,9}$' or v_from = v_to then
    raise exception 'invalid issues' using errcode = '22023';
  end if;
  select id into v_id from ops.issue_relations where from_issue = v_from and to_issue = v_to and type = p_type limit 1;
  if v_id is null then
    insert into ops.issue_relations (from_issue, to_issue, type) values (v_from, v_to, p_type) returning id into v_id;
  end if;
  return v_id;
end $$;

-- A file a job keeps for an issue's text (a nightly test's picture), at most 20 MB, under the first 16 letters of its
-- hash: the same file twice is one file. Answers its path; the text names it as issue-file:<path>.
create or replace function public.ops_issue_file_add(p_name text, p_type text, p_base64 text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_bytes bytea;
  v_hash text;
  v_name text := left(regexp_replace(btrim(coalesce(p_name, '')), '[^A-Za-z0-9._-]+', '_', 'g'), 100);
  v_path text;
begin
  begin
    v_bytes := decode(p_base64, 'base64');
  exception when others then
    raise exception 'a file comes as base64' using errcode = '22023';
  end;
  if v_bytes is null or octet_length(v_bytes) not between 1 and 20971520 then raise exception 'a file is 1 byte to 20 MB' using errcode = '22023'; end if;
  if v_name !~ '^[A-Za-z0-9]' or v_name ~ '\.\.' then v_name := 'file'; end if;
  v_hash := encode(sha256(v_bytes), 'hex');
  v_path := 'lan/' || left(v_hash, 16) || '/' || v_name;
  insert into ops.issue_files (path, result, content_type, size, sha256, bytes)
  values (v_path, 'kept', nullif(left(btrim(p_type), 200), ''), octet_length(v_bytes), v_hash, v_bytes)
  on conflict (path) do nothing;
  return v_path;
end $$;

-- 3. Reading.

-- One issue whole: its row, text, comments, links and relations. Null when there is no such issue.
create or replace function public.ops_issue_get(p_issue text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select ops.issue_row(i) || jsonb_build_object(
    'description', i.description,
    'comments', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'author', c.author, 'body', c.body, 'at', c.created_at,
                                                             'parent', c.parent) order by c.created_at, c.id)
                          from ops.issue_comments c where c.issue = i.number and c.archived_at is null), '[]'),
    'links', coalesce((select jsonb_agg(jsonb_build_object('url', l.url, 'title', l.title, 'source', l.source, 'at', l.created_at)
                                        order by l.created_at, l.id) from ops.issue_links l where l.issue = i.number), '[]'),
    'relations', coalesce((select jsonb_agg(jsonb_build_object('from', r.from_issue, 'to', r.to_issue, 'type', r.type))
                           from ops.issue_relations r where r.from_issue = i.issue or r.to_issue = i.issue), '[]'))
  from ops.issues i where i.number = ops.issue_number(p_issue)
$$;

-- Issues by {issues: ['LAN-1', ...], states: [...], open: true, openOrSince (open, or changed since then), label,
-- title (any case), titleStarts, since, limit (at most 2000)}, the newest change first. `full` adds each issue's
-- text, `comments` its comments (oldest first) and `links` the addresses of its links.
create or replace function public.ops_issue_list(p jsonb) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(r order by (r->>'updatedAt')::timestamptz desc, (r->>'number')::int desc), '[]') from (
    select ops.issue_row(i)
      || case when coalesce((p->>'full')::boolean, false) then jsonb_build_object('description', i.description) else '{}' end
      || case when coalesce((p->>'comments')::boolean, false) then jsonb_build_object('comments', coalesce((
           select jsonb_agg(jsonb_build_object('author', c.author, 'body', c.body, 'at', c.created_at) order by c.created_at, c.id)
           from ops.issue_comments c where c.issue = i.number and c.archived_at is null), '[]')) else '{}' end
      || case when coalesce((p->>'links')::boolean, false) then jsonb_build_object('links', coalesce((
           select jsonb_agg(l.url order by l.created_at, l.id) from ops.issue_links l where l.issue = i.number), '[]')) else '{}' end as r
    from ops.issues i
    where not i.trashed
      and (not (p ? 'issues') or i.number = any (array(select ops.issue_number(x) from jsonb_array_elements_text(p->'issues') x)))
      and (not (p ? 'states') or i.state = any (array(select jsonb_array_elements_text(p->'states'))))
      and (not coalesce((p->>'open')::boolean, false) or not ops.issue_closed(i.state, i.state_type))
      and (p->>'openOrSince' is null or not ops.issue_closed(i.state, i.state_type) or i.updated_at >= (p->>'openOrSince')::timestamptz)
      and (p->>'label' is null or p->>'label' = any (i.labels))
      and (p->>'title' is null or lower(i.title) = lower(btrim(p->>'title')))
      and (p->>'titleStarts' is null or left(i.title, length(p->>'titleStarts')) = p->>'titleStarts')
      and (p->>'since' is null or i.updated_at >= (p->>'since')::timestamptz)
    order by i.updated_at desc, i.number desc
    limit least(greatest(coalesce((p->>'limit')::int, 500), 1), 2000)
  ) x
$$;

revoke all on function public.ops_issue_new(jsonb) from public, anon, authenticated;
revoke all on function public.ops_issue_update(text, jsonb, text) from public, anon, authenticated;
revoke all on function public.ops_issue_comment_add(text, text, text) from public, anon, authenticated;
revoke all on function public.ops_issue_link_add(text, text, text, text) from public, anon, authenticated;
revoke all on function public.ops_issue_relate(text, text, text) from public, anon, authenticated;
revoke all on function public.ops_issue_file_add(text, text, text) from public, anon, authenticated;
revoke all on function public.ops_issue_get(text) from public, anon, authenticated;
revoke all on function public.ops_issue_list(jsonb) from public, anon, authenticated;
grant execute on function public.ops_issue_new(jsonb) to service_role;
grant execute on function public.ops_issue_update(text, jsonb, text) to service_role;
grant execute on function public.ops_issue_comment_add(text, text, text) to service_role;
grant execute on function public.ops_issue_link_add(text, text, text, text) to service_role;
grant execute on function public.ops_issue_relate(text, text, text) to service_role;
grant execute on function public.ops_issue_file_add(text, text, text) to service_role;
grant execute on function public.ops_issue_get(text) to service_role;
grant execute on function public.ops_issue_list(jsonb) to service_role;

-- 4. The dashboard's Issues page.

-- Every issue without its text, the states in order, and when the copy from Linear last finished.
create or replace function diag.ops_issues() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'issues', coalesce((select jsonb_agg(ops.issue_row(i) || jsonb_build_object(
                          'comments', (select count(*) from ops.issue_comments c where c.issue = i.number and c.archived_at is null),
                          'links', (select count(*) from ops.issue_links l where l.issue = i.number))
                        order by i.number desc)
                        from ops.issues i where not i.trashed), '[]'),
    'states', coalesce((select jsonb_agg(jsonb_build_object('name', s.name, 'kind', s.kind, 'closed', ops.issue_closed(s.name, s.kind))
                                         order by s.position) from ops.issue_state_names s), '[]'),
    'copiedAt', (select c.whole_at from ops.issue_copy c where c.id))
$$;

-- One issue with its text, comments, links, relations and history.
create or replace function diag.ops_issue(p_number int) returns jsonb
language sql stable security definer set search_path = '' as $$
  select public.ops_issue_get(p_number::text) || jsonb_build_object(
    'events', coalesce((select jsonb_agg(jsonb_build_object(
                'at', e.at, 'actor', e.actor, 'fromState', e.from_state, 'toState', e.to_state, 'fromAssignee', e.from_assignee,
                'toAssignee', e.to_assignee, 'fromTitle', e.from_title, 'toTitle', e.to_title, 'fromPriority', e.from_priority,
                'toPriority', e.to_priority, 'added', to_jsonb(e.added_labels), 'removed', to_jsonb(e.removed_labels),
                'description', e.description_changed) order by e.at, e.id)
              from ops.issue_events e where e.issue = p_number), '[]'))
  where exists (select 1 from ops.issues i where i.number = p_number)
$$;

-- A file an issue, a comment or a link shows, by its path: its bytes, and its type.
create or replace function diag.ops_issue_file(p_path text) returns bytea
language sql stable security definer set search_path = '' as $$
  select f.bytes from ops.issue_files f where f.path = p_path and f.result = 'kept'
$$;
create or replace function diag.ops_issue_file_type(p_path text) returns text
language sql stable security definer set search_path = '' as $$
  select f.content_type from ops.issue_files f where f.path = p_path and f.result = 'kept'
$$;

revoke all on function diag.ops_issues() from public, anon, authenticated;
revoke all on function diag.ops_issue(int) from public, anon, authenticated;
revoke all on function diag.ops_issue_file(text) from public, anon, authenticated;
revoke all on function diag.ops_issue_file_type(text) from public, anon, authenticated;
grant execute on function diag.ops_issues() to diag_reader;
grant execute on function diag.ops_issue(int) to diag_reader;
grant execute on function diag.ops_issue_file(text) to diag_reader;
grant execute on function diag.ops_issue_file_type(text) to diag_reader;
