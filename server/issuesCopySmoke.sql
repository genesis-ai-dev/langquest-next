-- The copy of the Linear issues (migration 20261221233000_issues_copy.sql, docs/issues-plan.md step 1): a page of
-- issues keeps each issue with its labels, links, relations and history, and a copy again updates the same rows; a
-- comment on an issue the copy lacks waits; the files the copied text names are wanted until a run reads them, kept
-- whole with their hash; the next run starts where a whole run said; the job, which ended on
-- 2026-12-22, is not reported as stopped; and nobody signed in reads or writes any of it.
-- Made-up issues only. Run by `npm run db:test`. Every write rolls back.
\set ON_ERROR_STOP on
begin;

do $$ declare
  page jsonb := jsonb_build_array(
    jsonb_build_object(
      'number', 9001, 'linear_id', '0e000000-0000-4000-8000-000000009001', 'title', 'Record button closes the app',
      'description', 'It closes. ![shot](https://uploads.linear.app/org-x/a1/shot1?signature=abc)', 'state', 'Todo',
      'state_type', 'unstarted', 'priority', 2, 'assignee', 'Sam Staff', 'creator', 'GitHub', 'labels', jsonb_build_array('Bug', 'User issue'),
      'parent', 'LAN-9000', 'trashed', false, 'created_at', '2026-11-01T10:00:00Z', 'updated_at', '2026-12-01T10:00:00Z',
      'links', jsonb_build_array(jsonb_build_object('id', '0e000000-0000-4000-8000-00000000a001', 'url', 'https://github.com/genesis-ai-dev/langquest-next/pull/1',
        'title', 'PR 1', 'source', 'github', 'created_at', '2026-12-02T00:00:00Z'),
        jsonb_build_object('id', '0e000000-0000-4000-8000-00000000a002', 'url', 'https://uploads.linear.app/org-x/a2/film1', 'title', 'film.mov',
        'created_at', '2026-12-02T00:00:00Z')),
      'relations', jsonb_build_array(jsonb_build_object('id', '0e000000-0000-4000-8000-00000000b001', 'from_issue', 'LAN-9001', 'to_issue', 'LQ-40', 'type', 'related')),
      'events', jsonb_build_array(jsonb_build_object('id', '0e000000-0000-4000-8000-00000000c001', 'at', '2026-11-02T00:00:00Z', 'actor', 'Sam Staff',
        'from_state', 'Backlog', 'to_state', 'Todo', 'added_labels', jsonb_build_array('Bug')))
    ),
    jsonb_build_object('number', 9000, 'linear_id', '0e000000-0000-4000-8000-000000009000', 'title', 'Recording', 'state', 'Live',
      'state_type', 'completed', 'created_at', '2026-10-01T10:00:00Z', 'updated_at', '2026-10-05T10:00:00Z', 'completed_at', '2026-10-05T10:00:00Z')
  );
  wanted text[];
begin
  assert public.ops_issue_copy_since() is null, 'the first run reads everything';
  assert public.ops_issues_copy(page) = 2, 'keeps the page';
  assert (select issue from ops.issues where number = 9001) = 'LAN-9001', 'names an issue as the ops tables do';
  assert (select labels from ops.issues where number = 9001) = array['Bug', 'User issue'], 'with its labels';
  assert (select count(*) from ops.issue_links where issue = 9001) = 2, 'its links';
  assert (select to_issue from ops.issue_relations where from_issue = 'LAN-9001') = 'LQ-40', 'its relations, to another team too';
  assert (select added_labels from ops.issue_events where issue = 9001) = array['Bug'], 'its history';

  -- A copy again updates the same rows: Linear moved the issue on and renamed it.
  page := jsonb_set(jsonb_set(page, '{0,state}', '"In Progress"'), '{0,title}', '"Record button closes the app at once"');
  perform public.ops_issues_copy(page);
  assert (select count(*) from ops.issues where number in (9000, 9001)) = 2, 'no second row';
  assert (select state || ' / ' || title from ops.issues where number = 9001) = 'In Progress / Record button closes the app at once', 'the new state and title';
  assert (select count(*) from ops.issue_events where issue = 9001) = 1, 'no second history row';

  -- Comments: one on an issue the copy lacks waits for the next run.
  assert public.ops_issue_comments_copy(jsonb_build_array(
    jsonb_build_object('id', '0e000000-0000-4000-8000-00000000d001', 'issue', 9001, 'author', 'Sam Staff',
      'body', 'Same on mine ![s](https://uploads.linear.app/org-x/a3/shot2)', 'created_at', '2026-12-03T00:00:00Z', 'updated_at', '2026-12-03T00:00:00Z'),
    jsonb_build_object('id', '0e000000-0000-4000-8000-00000000d002', 'issue', 9999, 'body', 'Elsewhere',
      'created_at', '2026-12-03T00:00:00Z', 'updated_at', '2026-12-03T00:00:00Z'))) = 1, 'keeps the comment on a copied issue only';

  -- Files: from the description, a comment and a link, without the signature; wanted until read.
  wanted := public.ops_issue_files_wanted(100);
  assert wanted @> array['org-x/a1/shot1', 'org-x/a2/film1', 'org-x/a3/shot2'] and not (wanted @> array['org-x/a1/shot1?signature=abc']), 'wants each file';
  perform public.ops_issue_file_put('org-x/a1/shot1', 'kept', 'image/png', null, encode('\x89504e47'::bytea, 'base64'));
  perform public.ops_issue_file_put('org-x/a2/film1', 'too_big', 'video/quicktime', 30000000, null);
  assert (select size = 4 and sha256 = encode(sha256('\x89504e47'::bytea), 'hex') from ops.issue_files where path = 'org-x/a1/shot1'), 'kept whole with its hash';
  assert (select bytes is null and size = 30000000 from ops.issue_files where path = 'org-x/a2/film1'), 'too big: its size, not the file';
  assert not (public.ops_issue_files_wanted(100) && array['org-x/a1/shot1', 'org-x/a2/film1']), 'a file read is not wanted again';
  assert public.ops_issue_files_wanted(100) @> array['org-x/a3/shot2'], 'the rest still are';

  -- Where the next run starts.
  perform public.ops_issue_copy_done('2026-12-21T23:15:00Z', '{"issues": 2}');
  assert public.ops_issue_copy_since() = '2026-12-21T23:15:00Z'::timestamptz, 'the next run starts there';
end $$;

-- The job ended with the switch (migration 20261223013000_issues_copy_ended.sql): its last good run, however old,
-- is not a job that stopped, on the dashboard (diag.jobs) or in the watch (ops.user_issue_server). A job that still
-- has a schedule is, with the same run.
insert into diag.job_schedule (job, every, slack, runs_on) values
  ('ic_scheduled', interval '30 minutes', interval '30 minutes', 'server/issuesCopySmoke.sql');
insert into diag.job_runs (job, started_at, ms, outcome, n) values
  ('issues_copy', now() - interval '3 hours', 1000, 'ok', '{"issues": 2}'),
  ('ic_scheduled', now() - interval '3 hours', 1000, 'ok', '{}');
do $$ begin
  assert (select stale from diag.jobs() where job = 'ic_scheduled'), 'a scheduled job with no run for 3 hours stopped';
  assert exists (select 1 from ops.user_issue_server() where key = 'job:ic_scheduled:stopped'), 'and the watch says so';
  assert (select not stale from diag.jobs() where job = 'issues_copy'), 'the ended copy job is not a stopped job';
  assert not exists (select 1 from ops.user_issue_server() where key = 'job:issues_copy:stopped'), 'and the watch does not report it';
  assert (select last_ok_at is not null from diag.jobs() where job = 'issues_copy'), 'its old runs stay';
end $$;

-- Nobody signed in reads the copy or writes to it.
savepoint walls;
set local role authenticated;
do $$ begin
  begin
    perform 1 from ops.issues;
    raise exception 'authenticated read ops.issues';
  exception when insufficient_privilege then null; end;
  begin
    perform 1 from ops.issue_files;
    raise exception 'authenticated read ops.issue_files';
  exception when insufficient_privilege then null; end;
  begin
    perform public.ops_issues_copy('[]');
    raise exception 'authenticated wrote issues';
  exception when insufficient_privilege then null; end;
  begin
    perform public.ops_issue_file_put('x', 'gone', null, null, null);
    raise exception 'authenticated wrote a file';
  exception when insufficient_privilege then null; end;
end $$;
rollback to savepoint walls;

rollback;
