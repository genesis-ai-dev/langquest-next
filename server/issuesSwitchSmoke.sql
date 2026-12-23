-- The switch from Linear (migration 20261222020000_issues_switch.sql, docs/issues-plan.md): an issue's page on the
-- ops dashboard is its address; a Linear address stays allowed for a run that started before the switch; any other
-- address is refused; and a Linear address kept before the switch becomes its issue's page.
begin;
do $$
declare
  page constant text := 'https://app.langquest.org/ops-dashboard#g/issues/LAN-9301';
begin
  insert into ops.user_issues (key, verdict, issue, issue_url, people) values ('transfer:down:lang:switchPage', 'filed', 'LAN-9301', page, 1);
  insert into ops.user_issues (key, verdict, issue, issue_url, people) values ('transfer:down:lang:switchLate', 'filed', 'LAN-9302', 'https://linear.app/t/issue/LAN-9302', 1);
  begin
    insert into ops.user_issues (key, verdict, issue, issue_url, people) values ('transfer:down:lang:switchEvil', 'filed', 'LAN-9303', 'https://evil.example/LAN-9303', 1);
    raise exception 'an address that is neither a page nor Linear was kept';
  exception when check_violation then null;
  end;
  begin
    insert into ops.user_issues (key, verdict, issue, issue_url, people) values ('transfer:down:lang:switchOther', 'filed', 'LAN-9304', 'https://app.langquest.org/ops-dashboard#g/issues/LAN-9304/x', 1);
    raise exception 'a page address with more after the issue was kept';
  exception when check_violation then null;
  end;

  -- The rewrite the migration made, once more: a Linear address becomes its issue's page.
  update ops.user_issues set issue_url = 'https://app.langquest.org/ops-dashboard#g/issues/' || issue
   where issue_url ~ '^https://linear\.app/' and issue ~ '^LAN-[1-9][0-9]{0,8}$' and key like 'transfer:down:lang:switch%';
  assert (select issue_url from ops.user_issues where key = 'transfer:down:lang:switchLate') = 'https://app.langquest.org/ops-dashboard#g/issues/LAN-9302',
    'a Linear address becomes the issue''s page';
  assert (select issue_url from ops.user_issues where key = 'transfer:down:lang:switchPage') = page, 'a page stays as it is';
end $$;

-- A staff member's changes on the Issues page carry the person's name from their profile.
do $$
declare
  me constant uuid := '0e000000-0000-4000-8000-0000000093a1';
  made jsonb;
  n text;
  row jsonb;
begin
  insert into public.profiles (id, display_name) values (me::text, 'Smoke Admin');
  made := public.ops_issue_by_staff(me, 'new', '{"title": "Switch smoke: a staff issue", "description": "words", "priority": 2, "labels": ["Bug"]}');
  n := made->>'issue';
  assert n ~ '^LAN-[0-9]+$', 'a new issue has a name: ' || coalesce(made::text, 'null');
  row := public.ops_issue_get(n);
  assert row->>'creator' = 'Smoke Admin' and row->>'state' = 'Backlog' and (row->>'priority')::int = 2, 'made by the person, in the Backlog: ' || row::text;
  assert public.ops_issue_by_staff(me, 'comment', jsonb_build_object('issue', n, 'body', 'Seen on my phone too.')) is not null, 'a comment';
  assert (public.ops_issue_get(n)->'comments'->0->>'author') = 'Smoke Admin', 'the comment is the person''s';
  row := public.ops_issue_by_staff(me, 'change', jsonb_build_object('issue', n, 'state', 'In Progress', 'assignee', 'Carl Sauder'));
  assert row->>'state' = 'In Progress' and row->>'assignee' = 'Carl Sauder', 'state and assignee change: ' || row::text;
  assert (select e.actor from ops.issue_events e where e.issue = ops.issue_number(n) order by e.at desc limit 1) = 'Smoke Admin', 'the change is the person''s';
  assert public.ops_issue_by_staff(me, 'change', '{"issue": "LAN-999999", "state": "Live"}') is null, 'no such issue: null';
  assert public.ops_issue_by_staff(gen_random_uuid(), 'comment', jsonb_build_object('issue', n, 'body', 'x')) is not null, 'a person with no profile';
  assert exists (select 1 from ops.issue_comments c where c.issue = ops.issue_number(n) and c.author = 'An admin' and c.body = 'x'), 'is An admin';
  begin
    perform public.ops_issue_by_staff(me, 'delete', jsonb_build_object('issue', n));
    raise exception 'an unknown op was taken';
  exception when sqlstate '22023' then null;
  end;
  begin
    insert into ops.actions (profile_id, action, target, result) values (me, 'issue_new', n, 'ok');
  exception when others then raise exception 'the log refuses issue_new: %', sqlerrm;
  end;
end $$;
rollback;
