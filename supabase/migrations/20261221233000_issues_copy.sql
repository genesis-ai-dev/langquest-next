-- Every issue of the LangQuest Next team in Linear, copied into the database with its comments, labels, links,
-- relations, history and files (docs/issues-plan.md step 1,
-- docs/decisions/2026-12-21-issues-move-from-linear-into-the-database.md).
--
-- Caleb Koster, 2026-12-21: "we want to move all issues away from linear", and later the same day that the team
-- is not keeping Linear at all, for its price. Old linear.app links stop working when Linear goes, so the copy
-- keeps everything an issue holds there, and every LAN number keeps its own issue.
--
-- 1. ops.issues: one row an issue, by its LAN number (`issue` is 'LAN-123', as the ops tables that already name
--    issues write it). Its state is Linear's workflow state now; until the switch day (step 4) Linear decides it
--    and the copy follows. People and bots by display name only, never an address.
-- 2. ops.issue_comments, ops.issue_events (Linear's history: state, assignee, title, priority, labels and the
--    rest, each change with who made it and when), ops.issue_links (Linear's attachments: pull requests and other
--    links) and ops.issue_relations (blocks, duplicate, related), each by Linear's id, so a copy again updates the
--    same row.
-- 3. ops.issue_files: each picture or file an issue, comment or link holds on uploads.linear.app, kept whole up
--    to 20 MB, found from the copied text (ops_issue_files_wanted), so a file a run could not read is tried again.
-- 4. ops.issue_copy: where the next run starts. The job (server/issuesCopy.ts) reads what changed since then and
--    moves it only after a run read every issue and comment.
-- 5. The job runs every half hour, at :25 and :55 UTC (apps/web/worker/jobsModel.ts).
--
-- Only the job writes (service_role). Claude's read-only login reads the copy as it reads the other ops tables; the
-- agent teams' (agent_reader) reads all but what people wrote and the files, as for every personal column
-- (migration 20261124223000_agent_reader_all_but_personal.sql): until the switch day the agents read issues in
-- Linear, and on that day they get the text with addresses and numbers taken out. The dashboard's Issues page
-- (step 2) reads the copy through functions of its own.

-- 1. The issues.
create table if not exists ops.issues (
  number int primary key check (number > 0),
  issue text generated always as ('LAN-' || number) stored unique,
  -- Linear's id; null for an issue made after the switch.
  linear_id uuid unique,
  title text not null check (length(title) between 1 and 1000),
  -- Markdown, as Linear keeps it; files on uploads.linear.app are in ops.issue_files by path.
  description text not null default '',
  state text not null check (length(state) between 1 and 100),
  -- Linear's kind of state: triage, backlog, unstarted, started, completed or canceled.
  state_type text not null check (length(state_type) between 1 and 40),
  -- 0 none, 1 urgent, 2 high, 3 medium, 4 low (Linear's).
  priority smallint not null default 0 check (priority between 0 and 4),
  estimate real,
  assignee text check (length(assignee) <= 200),
  creator text check (length(creator) <= 200),
  labels text[] not null default '{}',
  -- The parent issue's identifier ('LAN-12'), and the name of the Linear project the issue was in.
  parent text check (length(parent) <= 40),
  linear_project text check (length(linear_project) <= 300),
  due_date date,
  trashed boolean not null default false,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  started_at timestamptz,
  completed_at timestamptz,
  canceled_at timestamptz,
  archived_at timestamptz,
  copied_at timestamptz not null default now()
);
create index if not exists issues_updated on ops.issues (updated_at desc);
alter table ops.issues enable row level security;
revoke all on ops.issues from public, anon, authenticated;

-- 2. Comments, history, links and relations.
create table if not exists ops.issue_comments (
  id uuid primary key,
  issue int not null references ops.issues (number),
  -- The comment it answers, in a thread.
  parent uuid,
  author text check (length(author) <= 200),
  body text not null default '',
  created_at timestamptz not null,
  updated_at timestamptz not null,
  edited_at timestamptz,
  archived_at timestamptz,
  copied_at timestamptz not null default now()
);
create index if not exists issue_comments_issue on ops.issue_comments (issue, created_at);
alter table ops.issue_comments enable row level security;
revoke all on ops.issue_comments from public, anon, authenticated;

create table if not exists ops.issue_events (
  id uuid primary key,
  issue int not null references ops.issues (number),
  at timestamptz not null,
  actor text check (length(actor) <= 200),
  from_state text,
  to_state text,
  from_assignee text,
  to_assignee text,
  from_title text,
  to_title text,
  from_priority smallint,
  to_priority smallint,
  from_estimate real,
  to_estimate real,
  from_due_date date,
  to_due_date date,
  added_labels text[] not null default '{}',
  removed_labels text[] not null default '{}',
  description_changed boolean not null default false,
  archived boolean not null default false,
  copied_at timestamptz not null default now()
);
create index if not exists issue_events_issue on ops.issue_events (issue, at);
alter table ops.issue_events enable row level security;
revoke all on ops.issue_events from public, anon, authenticated;

create table if not exists ops.issue_links (
  id uuid primary key,
  issue int not null references ops.issues (number),
  url text not null check (length(url) <= 4000),
  title text check (length(title) <= 2000),
  subtitle text check (length(subtitle) <= 2000),
  -- Linear's source of the link: github, slack, sentry and so on.
  source text check (length(source) <= 100),
  author text check (length(author) <= 200),
  created_at timestamptz not null,
  copied_at timestamptz not null default now()
);
create index if not exists issue_links_issue on ops.issue_links (issue);
alter table ops.issue_links enable row level security;
revoke all on ops.issue_links from public, anon, authenticated;

-- An issue of another Linear team keeps its identifier, so neither side refers to ops.issues.
create table if not exists ops.issue_relations (
  id uuid primary key,
  from_issue text not null check (from_issue ~ '^[A-Z][A-Z0-9]{0,9}-[0-9]{1,9}$'),
  to_issue text not null check (to_issue ~ '^[A-Z][A-Z0-9]{0,9}-[0-9]{1,9}$'),
  -- blocks, duplicate, related or similar (Linear's).
  type text not null check (length(type) between 1 and 40),
  copied_at timestamptz not null default now()
);
create index if not exists issue_relations_from on ops.issue_relations (from_issue);
create index if not exists issue_relations_to on ops.issue_relations (to_issue);
alter table ops.issue_relations enable row level security;
revoke all on ops.issue_relations from public, anon, authenticated;

-- 3. Files from uploads.linear.app, by their path there (without the signature a link may carry).
create table if not exists ops.issue_files (
  path text primary key check (path ~ '^[A-Za-z0-9._~%/-]+$' and length(path) <= 300),
  -- kept: the file is here; too_big: over 20 MB, its size known, not kept; gone: Linear no longer has it.
  result text not null check (result in ('kept', 'too_big', 'gone')),
  content_type text check (length(content_type) <= 200),
  size bigint check (size >= 0),
  sha256 text check (sha256 ~ '^[0-9a-f]{64}$'),
  bytes bytea check (octet_length(bytes) <= 20971520),
  copied_at timestamptz not null default now(),
  check ((result = 'kept') = (bytes is not null)),
  check (bytes is null or (octet_length(bytes) = size and sha256 is not null))
);
alter table ops.issue_files enable row level security;
revoke all on ops.issue_files from public, anon, authenticated;

-- 4. Where the next run starts, and what the last whole run did.
create table if not exists ops.issue_copy (
  id boolean primary key default true check (id),
  -- The next run reads issues and comments Linear changed at or after this; null: everything.
  since timestamptz,
  -- When a run last read every issue and comment it was given, and its counts.
  whole_at timestamptz,
  n jsonb not null default '{}'
);
insert into ops.issue_copy (id) values (true) on conflict (id) do nothing;
alter table ops.issue_copy enable row level security;
revoke all on ops.issue_copy from public, anon, authenticated;

-- What people wrote, and the files, are not for the agent teams' login.
revoke select on ops.issues, ops.issue_comments, ops.issue_files from agent_reader;
grant select (number, issue, linear_id, title, state, state_type, priority, estimate, assignee, creator, labels, parent,
              linear_project, due_date, trashed, created_at, updated_at, started_at, completed_at, canceled_at, archived_at,
              copied_at) on ops.issues to agent_reader;
grant select (id, issue, parent, author, created_at, updated_at, edited_at, archived_at, copied_at) on ops.issue_comments to agent_reader;
grant select (path, result, content_type, size, sha256, copied_at) on ops.issue_files to agent_reader;

-- The job's doors (service_role only).

create or replace function public.ops_issue_copy_since() returns timestamptz
language sql stable security definer set search_path = '' as $$
  select c.since from ops.issue_copy c where c.id
$$;

-- A page of issues with what each holds: its row, labels, links, relations and history. Answers how many it kept.
create or replace function public.ops_issues_copy(p_issues jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare
  i jsonb;
  v_number int;
  n int := 0;
begin
  if jsonb_typeof(p_issues) is distinct from 'array' then
    raise exception 'issues must be an array' using errcode = '22023';
  end if;
  for i in select x from jsonb_array_elements(p_issues) x loop
    v_number := (i->>'number')::int;
    insert into ops.issues as t (number, linear_id, title, description, state, state_type, priority, estimate, assignee,
                                 creator, labels, parent, linear_project, due_date, trashed, created_at, updated_at, started_at,
                                 completed_at, canceled_at, archived_at, copied_at)
    values (v_number, (i->>'linear_id')::uuid, i->>'title', coalesce(i->>'description', ''), i->>'state', i->>'state_type',
            coalesce((i->>'priority')::smallint, 0), (i->>'estimate')::real, i->>'assignee', i->>'creator',
            coalesce(array(select jsonb_array_elements_text(coalesce(i->'labels', '[]'))), '{}'), i->>'parent', i->>'linear_project',
            (i->>'due_date')::date, coalesce((i->>'trashed')::boolean, false), (i->>'created_at')::timestamptz,
            (i->>'updated_at')::timestamptz, (i->>'started_at')::timestamptz, (i->>'completed_at')::timestamptz,
            (i->>'canceled_at')::timestamptz, (i->>'archived_at')::timestamptz, now())
    on conflict (number) do update set
      linear_id = excluded.linear_id, title = excluded.title, description = excluded.description, state = excluded.state,
      state_type = excluded.state_type, priority = excluded.priority, estimate = excluded.estimate,
      assignee = excluded.assignee, creator = excluded.creator, labels = excluded.labels, parent = excluded.parent,
      linear_project = excluded.linear_project, due_date = excluded.due_date, trashed = excluded.trashed,
      created_at = excluded.created_at, updated_at = excluded.updated_at, started_at = excluded.started_at,
      completed_at = excluded.completed_at, canceled_at = excluded.canceled_at, archived_at = excluded.archived_at,
      copied_at = now();

    insert into ops.issue_links (id, issue, url, title, subtitle, source, author, created_at)
    select (l->>'id')::uuid, v_number, l->>'url', l->>'title', l->>'subtitle', l->>'source', l->>'author', (l->>'created_at')::timestamptz
    from jsonb_array_elements(coalesce(i->'links', '[]')) l
    on conflict (id) do update set issue = excluded.issue, url = excluded.url, title = excluded.title,
      subtitle = excluded.subtitle, source = excluded.source, author = excluded.author, created_at = excluded.created_at,
      copied_at = now();

    insert into ops.issue_relations (id, from_issue, to_issue, type)
    select (r->>'id')::uuid, r->>'from_issue', r->>'to_issue', r->>'type'
    from jsonb_array_elements(coalesce(i->'relations', '[]')) r
    on conflict (id) do update set from_issue = excluded.from_issue, to_issue = excluded.to_issue, type = excluded.type,
      copied_at = now();

    insert into ops.issue_events (id, issue, at, actor, from_state, to_state, from_assignee, to_assignee, from_title,
                                  to_title, from_priority, to_priority, from_estimate, to_estimate, from_due_date,
                                  to_due_date, added_labels, removed_labels, description_changed, archived)
    select (e->>'id')::uuid, v_number, (e->>'at')::timestamptz, e->>'actor', e->>'from_state', e->>'to_state',
           e->>'from_assignee', e->>'to_assignee', e->>'from_title', e->>'to_title', (e->>'from_priority')::smallint,
           (e->>'to_priority')::smallint, (e->>'from_estimate')::real, (e->>'to_estimate')::real,
           (e->>'from_due_date')::date, (e->>'to_due_date')::date,
           coalesce(array(select jsonb_array_elements_text(coalesce(e->'added_labels', '[]'))), '{}'),
           coalesce(array(select jsonb_array_elements_text(coalesce(e->'removed_labels', '[]'))), '{}'),
           coalesce((e->>'description_changed')::boolean, false), coalesce((e->>'archived')::boolean, false)
    from jsonb_array_elements(coalesce(i->'events', '[]')) e
    on conflict (id) do update set issue = excluded.issue, at = excluded.at, actor = excluded.actor,
      from_state = excluded.from_state, to_state = excluded.to_state, from_assignee = excluded.from_assignee,
      to_assignee = excluded.to_assignee, from_title = excluded.from_title, to_title = excluded.to_title,
      from_priority = excluded.from_priority, to_priority = excluded.to_priority, from_estimate = excluded.from_estimate,
      to_estimate = excluded.to_estimate, from_due_date = excluded.from_due_date, to_due_date = excluded.to_due_date,
      added_labels = excluded.added_labels, removed_labels = excluded.removed_labels,
      description_changed = excluded.description_changed, archived = excluded.archived, copied_at = now();
    n := n + 1;
  end loop;
  return n;
end $$;

-- A page of comments. A comment on an issue the copy does not have yet waits for the next run (Linear changed that
-- issue after this run read the issues, so the next run reads both). Answers how many it kept.
create or replace function public.ops_issue_comments_copy(p_comments jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare
  n int;
begin
  if jsonb_typeof(p_comments) is distinct from 'array' then
    raise exception 'comments must be an array' using errcode = '22023';
  end if;
  insert into ops.issue_comments as t (id, issue, parent, author, body, created_at, updated_at, edited_at, archived_at)
  select (c->>'id')::uuid, (c->>'issue')::int, (c->>'parent')::uuid, c->>'author', coalesce(c->>'body', ''),
         (c->>'created_at')::timestamptz, (c->>'updated_at')::timestamptz, (c->>'edited_at')::timestamptz,
         (c->>'archived_at')::timestamptz
  from jsonb_array_elements(p_comments) c
  where exists (select 1 from ops.issues i where i.number = (c->>'issue')::int)
  on conflict (id) do update set issue = excluded.issue, parent = excluded.parent, author = excluded.author,
    body = excluded.body, created_at = excluded.created_at, updated_at = excluded.updated_at,
    edited_at = excluded.edited_at, archived_at = excluded.archived_at, copied_at = now();
  get diagnostics n = row_count;
  return n;
end $$;

-- The paths on uploads.linear.app that the copied issues, comments and links name and the copy has not read yet.
create or replace function public.ops_issue_files_wanted(p_limit int) returns text[]
language sql stable security definer set search_path = '' as $$
  with named as (
    select m[1] as path from ops.issues i, regexp_matches(i.description, 'https://uploads\.linear\.app/([A-Za-z0-9._~%/-]+)', 'g') m
    union
    select m[1] from ops.issue_comments c, regexp_matches(c.body, 'https://uploads\.linear\.app/([A-Za-z0-9._~%/-]+)', 'g') m
    union
    select m[1] from ops.issue_links l, regexp_matches(l.url, '^https://uploads\.linear\.app/([A-Za-z0-9._~%/-]+)') m
  )
  select coalesce(array_agg(path order by path), '{}') from (
    select n.path from named n
    where length(n.path) <= 300 and not exists (select 1 from ops.issue_files f where f.path = n.path)
    order by n.path
    limit greatest(0, least(coalesce(p_limit, 0), 2000))
  ) x
$$;

-- One file the job read: kept whole (base64), too big to keep, or gone from Linear.
create or replace function public.ops_issue_file_put(p_path text, p_result text, p_type text, p_size bigint, p_bytes text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_bytes bytea := case when p_result = 'kept' then pg_catalog.decode(p_bytes, 'base64') end;
begin
  if p_result is null or p_result not in ('kept', 'too_big', 'gone') then
    raise exception 'invalid result' using errcode = '22023';
  end if;
  insert into ops.issue_files (path, result, content_type, size, sha256, bytes)
  values (p_path, p_result, left(p_type, 200), coalesce(octet_length(v_bytes), p_size),
          case when v_bytes is not null then pg_catalog.encode(pg_catalog.sha256(v_bytes), 'hex') end, v_bytes)
  on conflict (path) do update set result = excluded.result, content_type = excluded.content_type, size = excluded.size,
    sha256 = excluded.sha256, bytes = excluded.bytes, copied_at = now();
end $$;

-- A run read every issue and comment it was given: the next starts at p_since.
create or replace function public.ops_issue_copy_done(p_since timestamptz, p_n jsonb) returns void
language sql security definer set search_path = '' as $$
  update ops.issue_copy set since = p_since, whole_at = now(), n = coalesce(p_n, '{}') where id
$$;

revoke all on function public.ops_issue_copy_since() from public, anon, authenticated;
revoke all on function public.ops_issues_copy(jsonb) from public, anon, authenticated;
revoke all on function public.ops_issue_comments_copy(jsonb) from public, anon, authenticated;
revoke all on function public.ops_issue_files_wanted(int) from public, anon, authenticated;
revoke all on function public.ops_issue_file_put(text, text, text, bigint, text) from public, anon, authenticated;
revoke all on function public.ops_issue_copy_done(timestamptz, jsonb) from public, anon, authenticated;
grant execute on function public.ops_issue_copy_since() to service_role;
grant execute on function public.ops_issues_copy(jsonb) to service_role;
grant execute on function public.ops_issue_comments_copy(jsonb) to service_role;
grant execute on function public.ops_issue_files_wanted(int) to service_role;
grant execute on function public.ops_issue_file_put(text, text, text, bigint, text) to service_role;
grant execute on function public.ops_issue_copy_done(timestamptz, jsonb) to service_role;

-- 5. The job's schedule: a run each half hour; late when no good run for an hour and a half.
insert into diag.job_schedule (job, every, slack, runs_on) values
  ('issues_copy', interval '30 minutes', interval '30 minutes', 'Cloudflare container behind the app Worker (:25 and :55 UTC)')
on conflict (job) do update set every = excluded.every, slack = excluded.slack, runs_on = excluded.runs_on;
