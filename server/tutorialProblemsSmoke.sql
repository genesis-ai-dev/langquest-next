-- One card and one Linear issue for each problem of a tutorial video (migration *_tutorial_problems.sql,
-- docs/decisions/2026-12-16-one-card-and-one-issue-for-each-video-problem.md): a problem that waits on a
-- person goes to Linear once; the nightly look names an open problem a new suggestion repeats (`same`), and the
-- repeat joins it and its issue; an answer on the problem answers its repeats; an issue whose problem ended with
-- no change waits to close once. Run by `npm run db:test`. Every write rolls back.
\set ON_ERROR_STOP on
begin;

do $$
declare
  admin constant uuid := '0d000000-0000-0000-0000-0000000000aa';
  lead uuid;
  rep uuid;
  told uuid;
  again uuid;
  v jsonb;
  r jsonb;
begin
  -- The first night: Claude finds a problem in the French film. It waits on a person, so it goes to Linear.
  r := public.ops_tutorial_reviewed(jsonb_build_object('sha', repeat('a', 40), 'runUrl', 'https://github.com/genesis-ai-dev/langquest-next/actions/runs/901',
    'suggestions', jsonb_build_array(jsonb_build_object('kind', 'screen', 'tutorial', 'consultant-check', 'language', 'fr',
      'title', 'The arrow points at nothing', 'detail', 'At 0:41 the arrow points at an empty part of the screen.', 'inputs', '[]'::jsonb))));
  lead := (select id from ops.tutorial_suggestions where title = 'The arrow points at nothing');
  v := public.ops_suggestions_to_file(10);
  assert jsonb_array_length(v) = 1 and (v->0->>'id')::uuid = lead, format('the problem waits for Linear: %s', v);
  perform public.ops_suggestion_filed(lead, 'LAN-900', 'https://linear.app/frontierrnd/issue/LAN-900');
  assert jsonb_array_length(public.ops_suggestions_to_file(10)) = 0, 'filed once';

  -- The next night: the same problem in the Spanish film. It joins the problem and its issue; nothing new to file.
  r := public.ops_tutorial_reviewed(jsonb_build_object('sha', repeat('b', 40), 'runUrl', 'https://github.com/genesis-ai-dev/langquest-next/actions/runs/902',
    'suggestions', jsonb_build_array(jsonb_build_object('kind', 'screen', 'tutorial', 'consultant-check', 'language', 'es', 'same', lead,
      'title', 'La flecha', 'detail', 'At 0:40 the arrow points at an empty part of the screen.', 'inputs', '[]'::jsonb))));
  rep := (select id from ops.tutorial_suggestions where title = 'La flecha');
  assert (select problem = lead and issue = 'LAN-900' from ops.tutorial_suggestions where id = rep), 'the repeat joins the problem';
  assert exists (select 1 from jsonb_array_elements(diag.ops_tutorial_feedback()->'suggestions') x
    where (x->>'id')::uuid = rep and (x->>'problem')::uuid = lead), 'the dashboard reads the link';
  assert jsonb_array_length(public.ops_suggestions_to_file(10)) = 0, 'a repeat is not filed again';

  -- `same` with another video's suggestion: no link.
  r := public.ops_tutorial_reviewed(jsonb_build_object('sha', repeat('c', 40), 'runUrl', 'https://github.com/genesis-ai-dev/langquest-next/actions/runs/903',
    'suggestions', jsonb_build_array(jsonb_build_object('kind', 'screen', 'tutorial', 'key-words', 'language', 'es', 'same', lead,
      'title', 'Another video', 'detail', 'Something else.', 'inputs', '[]'::jsonb))));
  assert (select problem is null from ops.tutorial_suggestions where title = 'Another video'), 'only a problem of the same video';
  perform public.ops_suggestion_filed((select id from ops.tutorial_suggestions where title = 'Another video'), 'LAN-901', 'https://linear.app/frontierrnd/issue/LAN-901');

  -- Nothing ended yet: no issue to close.
  assert public.ops_problem_issues_to_close() = '[]'::jsonb, 'nothing to close while it waits';

  -- An admin rejects the problem on its card: the repeat is answered too, and the issue waits to close once.
  v := public.ops_suggestion_decide(lead, 'rejected', null, 'Keep it as it is', admin);
  assert v->>'result' = 'rejected' and v->>'issue' = 'LAN-900', format('the answer names the issue: %s', v);
  assert (select decision = 'rejected' and reason = 'Keep it as it is' from ops.tutorial_suggestions where id = rep), 'the repeat is answered';
  assert public.ops_problem_issues_to_close() = '["LAN-900"]'::jsonb, format('LAN-900 waits to close: %s', public.ops_problem_issues_to_close());
  perform public.ops_problem_issue_closed('LAN-900');
  assert public.ops_problem_issues_to_close() = '[]'::jsonb, 'closed once';

  -- A problem whose change to the video failed waits on a person again: it goes to Linear.
  update ops.tutorial_suggestions set decision = 'accepted', decided_at = now(), decided_by = admin, fix_state = 'failed', fix_at = now(), fix_note = 'why=unclear'
  where title = 'Another video';
  update ops.tutorial_suggestions set issue = null, issue_url = null where title = 'Another video';
  assert jsonb_array_length(public.ops_suggestions_to_file(10)) = 1, 'a failed change waits for Linear';

  -- An older problem is filed too, while the dashboard lists it (migration *_tutorial_problems_backlog.sql);
  -- one older than 90 days is not.
  insert into ops.tutorial_suggestions (kind, tutorial, language, title, detail, made_at)
  values ('screen', 'key-words', 'fr', 'Old', 'Old problem.', now() - interval '10 days'),
         ('screen', 'key-words', 'es', 'Very old', 'Very old problem.', now() - interval '100 days');
  assert jsonb_array_length(public.ops_suggestions_to_file(10)) = 2, 'the old problem is filed, the very old one not';

  -- "Keep the video as it is" on the card of a failed change ends the stopped change, and its issue waits to close (migration *_tutorial_stopped_ends.sql).
  rep := (select id from ops.tutorial_suggestions where title = 'Another video');
  perform public.ops_suggestion_filed(rep, 'LAN-902', 'https://linear.app/frontierrnd/issue/LAN-902');
  assert public.ops_problem_issues_to_close() = '[]'::jsonb, 'a stopped change still waits';
  assert public.ops_suggestion_decide(rep, 'accepted', null, null, admin)->>'result' = 'decided', 'accepted once only';
  v := public.ops_suggestion_decide(rep, 'rejected', null, 'Keep the video as it is.', admin);
  assert v->>'result' = 'rejected' and v->>'issue' = 'LAN-902', format('kept as it is: %s', v);
  assert (select fix_state = 'unneeded' and decision = 'accepted' and gone_at is null from ops.tutorial_suggestions where id = rep), 'the stopped change ended';
  assert public.ops_problem_issues_to_close() = '["LAN-902"]'::jsonb, 'its issue waits to close';
  assert public.ops_suggestion_decide(rep, 'rejected', null, null, admin)->>'result' = 'decided', 'ended once';

  -- An instruction from the card of a stopped change: when its change merges, both end, through an instruction that stopped too.
  update ops.tutorial_suggestions set fix_state = 'failed', fix_at = now(), issue_closed_at = null where id = rep;
  told := public.ops_tutorial_instruct('key-words', 'es', 'Another video', 'Shorten step 2.', '{}', admin);
  again := public.ops_tutorial_instruct('key-words', 'es', 'Another video', 'Step 2, not step 3.', '{}', admin);
  assert public.ops_tutorial_instruct_answers(told, rep), 'the instruction answers the stopped change';
  assert not public.ops_tutorial_instruct_answers(told, rep), 'linked once';
  assert not public.ops_tutorial_instruct_answers(again, lead), 'only a stopped change of the same video';
  update ops.tutorial_suggestions set fix_state = 'failed', fix_at = now() where id = told;
  assert (select fix_state = 'failed' from ops.tutorial_suggestions where id = rep), 'an instruction that stopped ends nothing';
  assert public.ops_tutorial_instruct_answers(again, told), 'the next instruction answers that one';
  assert public.ops_tutorial_fixed(again, 'working', null, null, null) = 'ok' and public.ops_tutorial_fixed(again, 'open', 77, null, null) = 'ok'
    and public.ops_tutorial_fixed(again, 'merged', 77, null, null) = 'ok', 'its change merged';
  assert (select count(*) = 2 from ops.tutorial_suggestions where id in (told, rep) and fix_state = 'unneeded' and gone_at is not null), 'both ended as mended';
  assert (select fix_note like '%pull request 77%' from ops.tutorial_suggestions where id = rep), 'the note names the pull request';
  assert public.ops_problem_issues_gone()->0->>'issue' = 'LAN-902', format('the issue closes as done: %s', public.ops_problem_issues_gone());
end $$;

do $$ begin
  set local role authenticated;
  perform public.ops_problem_issues_to_close();
  raise exception 'a signed-in person read the issues to close';
exception when insufficient_privilege then null;
end $$;
reset role;

rollback;
