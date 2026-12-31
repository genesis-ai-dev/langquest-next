-- The doors to the team's issues (migration 20261221235500_issue_doors.sql, docs/issues-plan.md step 2): a new
-- issue gets the next number after the highest, Linear's included; a change keeps what changed in the history and
-- nothing when nothing changed; a comment, a link and a relation land once; the list filters; the dashboard reads
-- the list, one issue whole and a kept file; and nobody signed in reads or writes any of it.
-- Made-up issues only. Run by `npm run db:test`. Every write rolls back.
\set ON_ERROR_STOP on
begin;

do $$ declare
  made jsonb;
  row_ jsonb;
  got jsonb;
  n int;
  c uuid;
  l uuid;
  path_ text;
begin
  -- Linear's issues, as the copy left them.
  insert into ops.issues (number, title, state, state_type, created_at, updated_at, labels)
  values (99001, 'Old issue from Linear', 'Todo', 'unstarted', now() - interval '9 days', now() - interval '9 days', '{Bug}'),
         (99002, 'Phones lost the network', 'Outage', 'canceled', now() - interval '8 days', now() - interval '8 days', '{}');

  -- New: the next number, the creator, the state's kind, one history line.
  made := public.ops_issue_new(jsonb_build_object('title', '  Record button closes the app ', 'description', 'It closes.',
            'labels', jsonb_build_array('Bug', 'User issue', 'Bug', ' '), 'priority', 2, 'creator', 'Claude (user issues)'));
  n := (made->>'number')::int;
  assert n = 99003, format('next after the highest: %s', made);
  assert made->>'issue' = 'LAN-99003', 'its LAN name';
  select ops.issue_row(i) into row_ from ops.issues i where i.number = n;
  assert row_->>'title' = 'Record button closes the app', 'title trimmed';
  assert row_->>'state' = 'Backlog' and row_->>'stateType' = 'backlog' and not (row_->>'closed')::boolean, 'Backlog by default, open';
  assert row_->'labels' = '["Bug", "User issue"]'::jsonb, format('labels once each: %s', row_->'labels');
  assert row_->>'creator' = 'Claude (user issues)', 'creator kept';
  assert (select count(*) from ops.issue_events e where e.issue = n and e.to_state = 'Backlog') = 1, 'one history line';

  begin
    perform public.ops_issue_new('{"title": ""}');
    assert false, 'no title is refused';
  exception when sqlstate '22023' then null;
  end;
  begin
    perform public.ops_issue_new('{"title": "x", "state": "Nowhere"}');
    assert false, 'a state there is not is refused';
  exception when sqlstate '22023' then null;
  end;

  -- Update: state, assignee and labels in one history line; started_at set; nothing changed = no line.
  row_ := public.ops_issue_update('LAN-99003', '{"state": "In Progress", "assignee": "Sam Staff", "labelsAdd": ["Web"], "labelsRemove": ["User issue"]}', 'Merges');
  assert row_->>'state' = 'In Progress' and row_->>'stateType' = 'started' and row_->>'startedAt' is not null, format('started: %s', row_);
  assert row_->>'assignee' = 'Sam Staff', 'assigned';
  assert row_->'labels' = '["Bug", "Web"]'::jsonb, format('labels changed: %s', row_->'labels');
  assert (select count(*) from ops.issue_events e where e.issue = n) = 2, 'a second history line';
  assert exists (select 1 from ops.issue_events e where e.issue = n and e.actor = 'Merges' and e.from_state = 'Backlog'
                 and e.to_state = 'In Progress' and e.to_assignee = 'Sam Staff' and e.added_labels = '{Web}'
                 and e.removed_labels = '{User issue}' and e.from_title is null), 'the line says what changed and by whom';
  perform public.ops_issue_update('99003', '{"state": "In Progress"}', 'Merges');
  assert (select count(*) from ops.issue_events e where e.issue = n) = 2, 'no change, no line';
  row_ := public.ops_issue_update('LAN-99003', '{"state": "Live"}', 'Merges');
  assert (row_->>'closed')::boolean and row_->>'closedAt' is not null, 'Live closes it';
  assert (select completed_at is not null from ops.issues where number = n), 'completed_at set';
  row_ := public.ops_issue_update('LAN-99003', '{"state": "Todo", "assignee": null}', 'Claude (user issues)');
  assert not (row_->>'closed')::boolean and row_->>'assignee' is null, 'reopened and unassigned';
  assert (select completed_at is null from ops.issues where number = n), 'reopening clears completed_at';
  assert public.ops_issue_update('LAN-1234567', '{"state": "Live"}', 'x') is null, 'no such issue: null';
  begin
    perform public.ops_issue_update('LAN-99003', '{"priority": 9}', 'x');
    assert false, 'priority 9 is refused';
  exception when sqlstate '22023' then null;
  end;
  -- Outage is open; Canceled and Duplicate are closed.
  assert not (select ops.issue_closed(state, state_type) from ops.issues where number = 99002), 'Outage stays open';
  assert ops.issue_closed('Canceled', 'canceled') and ops.issue_closed('Duplicate', 'duplicate'), 'Canceled and Duplicate close';

  -- Comment, link (once, newer title), relation (once).
  c := public.ops_issue_comment_add('LAN-99003', 'Merges', 'PR 9 merged.');
  assert c is not null and (select body from ops.issue_comments where id = c) = 'PR 9 merged.', 'comment kept';
  assert public.ops_issue_comment_add('LAN-1234567', 'x', 'y') is null, 'no such issue: null';
  begin
    perform public.ops_issue_comment_add('LAN-99003', 'x', '   ');
    assert false, 'an empty comment is refused';
  exception when sqlstate '22023' then null;
  end;
  l := public.ops_issue_link_add('LAN-99003', 'https://github.com/genesis-ai-dev/langquest-next/pull/9', 'PR 9', 'Merges');
  assert public.ops_issue_link_add('LAN-99003', 'https://github.com/genesis-ai-dev/langquest-next/pull/9', 'Fix: record button', 'Merges') = l, 'one link';
  assert (select title || source from ops.issue_links where id = l) = 'Fix: record buttongithub', 'newer title, source github';
  begin
    perform public.ops_issue_link_add('LAN-99003', 'javascript:alert(1)', null, null);
    assert false, 'only https links';
  exception when sqlstate '22023' then null;
  end;
  assert public.ops_issue_relate('LAN-99003', 'lan-99001', 'related') = public.ops_issue_relate('LAN-99003', 'LAN-99001', 'related'), 'one relation';
  begin
    perform public.ops_issue_relate('LAN-99003', 'LAN-99003', 'blocks');
    assert false, 'an issue does not relate to itself';
  exception when sqlstate '22023' then null;
  end;

  -- Get and list.
  got := public.ops_issue_get('lan-99003');
  assert got->>'description' = 'It closes.' and jsonb_array_length(got->'comments') = 1 and jsonb_array_length(got->'links') = 1
         and jsonb_array_length(got->'relations') = 1, format('get whole: %s', got);
  assert public.ops_issue_get('LAN-1234567') is null and public.ops_issue_get('nonsense') is null, 'get: none';
  got := public.ops_issue_list('{"issues": ["LAN-99001", "99003"]}');
  assert jsonb_array_length(got) = 2 and got->0->>'issue' = 'LAN-99003', format('by number, newest change first: %s', got);
  assert jsonb_array_length(public.ops_issue_list('{"issues": ["LAN-99001", "LAN-99002", "LAN-99003"], "open": true}')) = 3, 'open: Todo, Outage, Todo';
  assert jsonb_array_length(public.ops_issue_list('{"issues": ["LAN-99001", "LAN-99003"], "label": "Web"}')) = 1, 'by label';
  assert jsonb_array_length(public.ops_issue_list('{"title": "phones lost the network"}')) = 1, 'by title, any case';
  assert public.ops_issue_list('{"issues": ["LAN-99003"], "full": true}')->0->>'description' = 'It closes.', 'full adds the text';
  assert public.ops_issue_list('{"issues": ["LAN-99003"]}')->0->'description' is null, 'the list leaves out the text';
  got := public.ops_issue_list('{"issues": ["LAN-99003"], "comments": true, "links": true}')->0;
  assert got->'comments'->0->>'body' = 'PR 9 merged.' and got->'links' = '["https://github.com/genesis-ai-dev/langquest-next/pull/9"]'::jsonb, format('comments and links: %s', got);
  assert jsonb_array_length(public.ops_issue_list('{"issues": ["LAN-99001", "LAN-99002", "LAN-99003"], "titleStarts": "Phones"}')) = 1, 'by the start of the title';
  update ops.issues set state = 'Live', state_type = 'completed', updated_at = now() - interval '30 days' where number = 99001;
  assert jsonb_array_length(public.ops_issue_list(jsonb_build_object('issues', jsonb_build_array('LAN-99001', 'LAN-99002', 'LAN-99003'),
         'openOrSince', now() - interval '20 days'))) = 2, 'open, or changed since: not the old closed one';
  assert jsonb_array_length(public.ops_issue_list(jsonb_build_object('issues', jsonb_build_array('LAN-99001', 'LAN-99002', 'LAN-99003'),
         'openOrSince', now() - interval '40 days'))) = 3, 'open, or changed since: the closed one changed since then';

  -- The dashboard.
  got := diag.ops_issues();
  assert exists (select 1 from jsonb_array_elements(got->'issues') x where x->>'issue' = 'LAN-99003' and (x->>'comments')::int = 1 and (x->>'links')::int = 1),
         'the list counts comments and links';
  assert jsonb_array_length(got->'states') = 9 and got->'states'->0->>'name' = 'Backlog', 'the states in order';
  got := diag.ops_issue(99003);
  assert jsonb_array_length(got->'events') = 4 and got->'events'->0->>'toState' = 'Backlog', format('history in order: %s', got->'events');
  assert diag.ops_issue(1234567) is null, 'no such issue: null';
  insert into ops.issue_files (path, result, content_type, size, sha256, bytes)
  values ('org-x/z1/shot.png', 'kept', 'image/png', 3, encode(sha256('\x010203'), 'hex'), '\x010203'), ('org-x/z1/big.mov', 'too_big', null, null, null, null);
  assert diag.ops_issue_file('org-x/z1/shot.png') = '\x010203'::bytea and diag.ops_issue_file_type('org-x/z1/shot.png') = 'image/png', 'a kept file';
  assert diag.ops_issue_file('org-x/z1/big.mov') is null, 'a file too big to keep: none';
  -- A job's file: kept by its hash, once; a bad name or no bytes refused or made safe.
  assert public.ops_issue_file_add('shot 1.png', 'image/png', encode('\x89504e47'::bytea, 'base64')) = 'lan/' || left(encode(sha256('\x89504e47'::bytea), 'hex'), 16) || '/shot_1.png', 'kept by its hash';
  assert public.ops_issue_file_add('shot 1.png', 'image/png', encode('\x89504e47'::bytea, 'base64')) like 'lan/%/shot_1.png', 'the same file again';
  assert (select count(*) from ops.issue_files where path like 'lan/%/shot_1.png') = 1, 'once';
  assert public.ops_issue_file_add('../../etc', null, encode('\x01'::bytea, 'base64')) like 'lan/%/file', 'a name that climbs is no name';
  path_ := public.ops_issue_file_add('x.bin', null, encode('\x0102'::bytea, 'base64'));
  assert diag.ops_issue_file(path_) = '\x0102'::bytea, 'the page reads it';
  begin
    perform public.ops_issue_file_add('x', null, '');
    assert false, 'no bytes is refused';
  exception when sqlstate '22023' then null;
  end;
end $$;

-- Nobody signed in, and not diag_reader, writes or reads an issue through the doors.
do $$ declare
  f text;
begin
  foreach f in array array['public.ops_issue_new(jsonb)', 'public.ops_issue_update(text, jsonb, text)', 'public.ops_issue_comment_add(text, text, text)',
                           'public.ops_issue_link_add(text, text, text, text)', 'public.ops_issue_relate(text, text, text)', 'public.ops_issue_file_add(text, text, text)',
                           'public.ops_issue_get(text)', 'public.ops_issue_list(jsonb)', 'public.ops_claude_issue(text)', 'public.ops_claude_issues(jsonb)',
                           'public.ops_claude_issue_update(text, jsonb, text)', 'public.ops_claude_words(text[])'] loop
    assert not has_function_privilege('anon', f, 'execute') and not has_function_privilege('authenticated', f, 'execute')
           and not has_function_privilege('diag_reader', f, 'execute'), f || ': only the service role';
    assert has_function_privilege('service_role', f, 'execute'), f || ': the service role calls it';
  end loop;
  foreach f in array array['diag.ops_issues()', 'diag.ops_issue(int)', 'diag.ops_issue_file(text)', 'diag.ops_issue_file_type(text)'] loop
    assert not has_function_privilege('anon', f, 'execute') and not has_function_privilege('authenticated', f, 'execute'), f || ': nobody signed in';
    assert has_function_privilege('diag_reader', f, 'execute'), f || ': the dashboard reads it';
  end loop;
  assert not has_table_privilege('authenticated', 'ops.issue_state_names', 'select'), 'states: nobody signed in';
end $$;

rollback;
