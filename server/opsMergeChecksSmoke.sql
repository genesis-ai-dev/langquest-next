-- The after-merge check (migration 20261216003000_ops_merge_checks.sql,
-- docs/decisions/2026-12-15-a-merge-check-proves-the-fix-before-it-closes.md): the workflow keeps new checks once,
-- takes the due ones once, keeps what the proof found (a wait past the last try is unproven), diag_reader reads
-- each item's newest checks, and nobody signed in reads or writes them. Run by `npm run db:test`. Every write
-- rolls back.
\set ON_ERROR_STOP on
begin;

do $$ declare
  run text := 'https://github.com/genesis-ai-dev/langquest-next/actions/runs/123';
  v jsonb; n int; id1 bigint; id2 bigint; id3 bigint;
begin
  n := public.ops_merge_checks_new(jsonb_build_object('runUrl', run, 'checks', jsonb_build_array(
    jsonb_build_object('item', 'LAN-9001', 'pr', 674, 'mergedAt', '2026-12-15T23:00:00Z', 'why', 'The change may stop the 500s.'),
    jsonb_build_object('item', 'research:smoke-item', 'pr', 674),
    jsonb_build_object('item', 'tutorial:0e000000-0000-4000-8000-000000000001', 'pr', null))));
  assert n = 3, 'three new checks';
  n := public.ops_merge_checks_new(jsonb_build_object('runUrl', run, 'checks', jsonb_build_array(
    jsonb_build_object('item', 'LAN-9001', 'pr', 674), jsonb_build_object('item', 'tutorial:0e000000-0000-4000-8000-000000000001'))));
  assert n = 0, 'an item and pull request already checked, or a recheck that waits, stay as they are';
  assert public.ops_merge_checks_due() >= 3, 'the new checks are due';

  v := public.ops_merge_checks_take(60);
  assert jsonb_array_length(v) >= 3, 'the due checks are taken';
  assert public.ops_merge_checks_due() = 0 or not exists (select 1 from ops.merge_checks where item = 'LAN-9001' and taken_at is null), 'a taken check is not taken again';
  assert jsonb_array_length(public.ops_merge_checks_take(60)) = 0, 'nothing is taken twice';
  select id into id1 from ops.merge_checks where item = 'LAN-9001';
  select id into id2 from ops.merge_checks where item = 'research:smoke-item';
  select id into id3 from ops.merge_checks where item like 'tutorial:%';

  n := public.ops_merge_checks_done(jsonb_build_object('runUrl', run, 'checks', jsonb_build_array(
    jsonb_build_object('id', id1, 'finding', 'fixed', 'proof', '0 of 412 uploads failed since the update.'),
    jsonb_build_object('id', id2, 'finding', 'wait', 'missing', 'A day of records.', 'checkAt', (now() + interval '1 day')::text),
    jsonb_build_object('id', id3, 'finding', 'still', 'proof', 'The video still shows the old screen.'))));
  assert n = 3, 'three findings kept';
  assert (select finding from ops.merge_checks where id = id1) = 'fixed', 'a fix is kept';
  assert (select tries from ops.merge_checks where id = id2) = 1 and (select finding from ops.merge_checks where id = id2) = 'wait', 'a wait counts a try';
  n := public.ops_merge_checks_done(jsonb_build_object('runUrl', run, 'checks', jsonb_build_array(jsonb_build_object('id', id1, 'finding', 'not'))));
  assert n = 0, 'a check that ended stays as it is';

  -- A wait at the last try is unproven.
  update ops.merge_checks set tries = ops._merge_check_tries() - 1, check_at = now(), taken_at = null where id = id2;
  perform public.ops_merge_checks_done(jsonb_build_object('runUrl', run, 'checks', jsonb_build_array(jsonb_build_object('id', id2, 'finding', 'wait', 'missing', 'Still too few phones.'))));
  assert (select finding from ops.merge_checks where id = id2) = 'unproven', 'the last wait is unproven';

  -- A check held while the item's fix waits for its merge counts no try (migration 20261217053000_plan_tries_stop.sql).
  update ops.merge_checks set finding = null, tries = 0, check_at = now(), taken_at = null where id = id1;
  perform public.ops_merge_checks_done(jsonb_build_object('runUrl', run, 'checks', jsonb_build_array(jsonb_build_object('id', id1, 'finding', 'wait', 'held', true, 'missing', 'The fix waits for its merge.'))));
  assert (select tries = 0 and finding = 'wait' from ops.merge_checks where id = id1), 'a held check counts no try';
  -- A merge that did not fix an item hands a stopped plan back once: a new fact.
  insert into ops.user_issue_plans (issue, next, next_at, tries) values ('LAN-9001', 'Read the upload records.', 'infinity', 3);
  perform public.ops_merge_checks_done(jsonb_build_object('runUrl', run, 'checks', jsonb_build_array(jsonb_build_object('id', id1, 'finding', 'still', 'proof', 'Uploads still fail: 12 since the merge.'))));
  assert (select next_at <= now() from ops.user_issue_plans where issue = 'LAN-9001'), 'a stopped plan comes back after a merge that did not fix it';
  update ops.merge_checks set finding = 'fixed', proof = '0 of 412 uploads failed since the update.' where id = id1;

  -- An admin's recheck of an item whose last one ended starts again.
  n := public.ops_merge_checks_new(jsonb_build_object('runUrl', run, 'checks', jsonb_build_array(jsonb_build_object('item', 'tutorial:0e000000-0000-4000-8000-000000000001'))));
  assert n = 1 and (select finding from ops.merge_checks where id = id3) is null, 'a recheck that ended starts again';

  v := diag.ops_merge_checks();
  assert v->'LAN-9001'->0->>'finding' = 'fixed', 'the dashboard reads each item''s checks';
  assert v->'LAN-9001'->0->>'proof' like '0 of 412%', 'with the proof';

  begin
    perform public.ops_merge_checks_done(jsonb_build_object('runUrl', 'https://example.com/x', 'checks', '[]'::jsonb));
    raise exception 'another run was taken';
  exception when sqlstate '22023' then null;
  end;
  begin
    perform public.ops_merge_checks_done(jsonb_build_object('runUrl', run, 'checks', jsonb_build_array(jsonb_build_object('id', id1, 'finding', 'maybe'))));
    raise exception 'an unknown finding was taken';
  exception when sqlstate '22023' then null;
  end;
  v := public.ops_merge_items();
  assert jsonb_typeof(v->'research') = 'array' and jsonb_typeof(v->'tutorial') = 'array', 'the other open items are lists';
end $$;

set local role authenticated;
do $$ begin
  begin
    perform diag.ops_merge_checks();
    raise exception 'authenticated read the checks';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.ops_merge_checks_take(6);
    raise exception 'authenticated took checks';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.ops_merge_checks_new('{}'::jsonb);
    raise exception 'authenticated made checks';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.ops_merge_items();
    raise exception 'authenticated read the items';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from ops.merge_checks;
    raise exception 'authenticated read the table';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

rollback;
