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
end $$;

do $$ begin
  set local role authenticated;
  perform public.ops_problem_issues_to_close();
  raise exception 'a signed-in person read the issues to close';
exception when insufficient_privilege then null;
end $$;
reset role;

rollback;
