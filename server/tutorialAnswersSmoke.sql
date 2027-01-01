-- Claude answers each waiting video problem (migration *_tutorial_answers.sql,
-- docs/decisions/2026-12-22-claude-answers-each-waiting-video-problem.md): it accepts wrong words of the app in
-- one language other than English, ends a problem that is gone, whose issue then closes as done, and says why the
-- others wait. Run by `npm run db:test`. Every write rolls back.
\set ON_ERROR_STOP on
begin;

do $$
declare
  r jsonb;
  v jsonb;
  words uuid; english uuid; edited uuid; asked uuid; lead uuid; rep uuid; other uuid; viewer uuid; comment_id uuid;
  look constant jsonb := jsonb_build_object('sha', repeat('a', 40), 'runUrl', 'https://github.com/genesis-ai-dev/langquest-next/actions/runs/911');
begin
  insert into ops.tutorial_suggestions (kind, tutorial, title, detail) values ('code', 'key-words', 'A doubled word', 'x') returning id into words;
  insert into ops.tutorial_suggestions (kind, tutorial, language, title, detail) values ('code', 'key-words', 'en', 'English', 'x') returning id into english;
  insert into ops.tutorial_suggestions (kind, tutorial, language, title, detail, edited_at, edited_by) values ('code', 'key-words', 'fr', 'Edited', 'x', now(), '0d000000-0000-0000-0000-0000000000aa') returning id into edited;
  insert into ops.tutorial_suggestions (kind, tutorial, language, title, detail) values ('screen', 'key-words', 'fr', 'Asked', 'x') returning id into asked;
  insert into ops.tutorial_suggestions (kind, tutorial, language, title, detail, issue, issue_url)
    values ('screen', 'consultant-check', 'fr', 'Lead', 'x', 'LAN-910', 'https://app.langquest.org/ops-dashboard#g/issues/LAN-910') returning id into lead;
  insert into ops.tutorial_suggestions (kind, tutorial, language, title, detail, problem, issue, issue_url)
    values ('screen', 'consultant-check', 'es', 'Repeat', 'x', lead, 'LAN-910', 'https://app.langquest.org/ops-dashboard#g/issues/LAN-910') returning id into rep;
  insert into ops.tutorial_inputs (kind, ref, channel_id, language, tutorial, text, at) values ('comment', 'smoke-answers', 'UC' || repeat('a', 22), 'fr', 'key-words', 'Please change it', now()) returning id into comment_id;
  insert into ops.tutorial_suggestion_inputs (suggestion, input) values (asked, comment_id);

  -- Accept: only the words of one language, named by the look; never English, an edited one, or one a comment asked for.
  r := public.ops_tutorial_reviewed(look || jsonb_build_object('accept', jsonb_build_array(
    jsonb_build_object('suggestion', words, 'language', 'fr'), jsonb_build_object('suggestion', english),
    jsonb_build_object('suggestion', edited), jsonb_build_object('suggestion', asked))));
  assert (r->>'accepted')::int = 1 and (r->>'skipped')::int = 3, format('one accepted: %s', r);
  assert (select clear and decision = 'accepted' and language = 'fr' from ops.tutorial_suggestions where id = words), 'the words are Claude''s to make';
  assert exists (select 1 from jsonb_array_elements(public.ops_tutorial_fixes(10)->'toFix') x where (x->>'id')::uuid = words), 'it waits for its change';
  assert not exists (select 1 from jsonb_array_elements(public.ops_suggestions_to_file(20)) x where (x->>'id')::uuid = words), 'and is no new issue';

  -- One change to a video for a problem at a time.
  r := public.ops_tutorial_reviewed(look || jsonb_build_object('accept', jsonb_build_array(
    jsonb_build_object('suggestion', lead), jsonb_build_object('suggestion', rep))));
  assert (r->>'accepted')::int = 1, format('one change for a problem: %s', r);
  update ops.tutorial_suggestions set clear = false, decision = null, decided_at = null, reason = null where id = lead;

  -- A new one that is clear: only with a language.
  r := public.ops_tutorial_reviewed(look || jsonb_build_object('suggestions', jsonb_build_array(
    jsonb_build_object('kind', 'code', 'tutorial', 'key-words', 'language', 'pt', 'clear', true, 'title', 'New words', 'detail', 'x', 'inputs', '[]'::jsonb),
    jsonb_build_object('kind', 'code', 'tutorial', 'key-words', 'clear', true, 'title', 'New layout', 'detail', 'x', 'inputs', '[]'::jsonb))));
  assert (select decision = 'accepted' from ops.tutorial_suggestions where title = 'New words'), 'new words are clear';
  assert (select decision is null and not clear from ops.tutorial_suggestions where title = 'New layout'), 'a new layout waits';

  -- The app's words that a comment asked for wait for a person, though the look calls them clear: anyone may write a
  -- comment. A clear change to the video's own files that a comment asked for is still Claude's (decisions.md 186).
  r := public.ops_tutorial_reviewed(look || jsonb_build_object('suggestions', jsonb_build_array(
    jsonb_build_object('kind', 'code', 'tutorial', 'key-words', 'language', 'pt', 'clear', true, 'title', 'Words a viewer asks for', 'detail', 'x', 'inputs', jsonb_build_array(comment_id)),
    jsonb_build_object('kind', 'script', 'tutorial', 'key-words', 'language', 'pt', 'clear', true, 'title', 'A line a viewer asks for', 'detail', 'x', 'inputs', jsonb_build_array(comment_id)))));
  select id into viewer from ops.tutorial_suggestions where title = 'Words a viewer asks for';
  assert (select decision is null and not clear from ops.tutorial_suggestions where id = viewer), 'words a comment asked for wait for a person';
  assert ops.tutorial_from_comment(viewer), 'with the comment on their card';
  assert not exists (select 1 from jsonb_array_elements(public.ops_tutorial_fixes(50)->'toFix') x where (x->>'id')::uuid = viewer), 'and no change of them starts';
  assert (select clear and decision = 'accepted' from ops.tutorial_suggestions where title = 'A line a viewer asks for'), 'a line of the video is clear as before';
  update ops.tutorial_suggestions set clear = false, decision = null, decided_at = null where title = 'A line a viewer asks for';

  -- Waits: the card says why.
  r := public.ops_tutorial_reviewed(look || jsonb_build_object('waits', jsonb_build_array(jsonb_build_object('suggestion', rep, 'why', 'Two ways to show it.'))));
  assert (r->>'waits')::int = 1, format('one waits: %s', r);
  assert exists (select 1 from jsonb_array_elements(diag.ops_tutorial_feedback()->'suggestions') x
    where (x->>'id')::uuid = rep and x->'waits'->>'why' = 'Two ways to show it.'), 'the dashboard reads why';

  -- Gone in one language: the problem's issue stays open for the other. Gone in both: it closes as done, once.
  r := public.ops_tutorial_reviewed(look || jsonb_build_object('gone', jsonb_build_array(
    jsonb_build_object('suggestion', lead, 'why', 'The French film shows the arrow on the button.'),
    jsonb_build_object('suggestion', asked, 'why', 'No longer there.'))));
  assert (r->>'gone')::int = 1 and (r->>'skipped')::int = 1, format('never one a comment asked for: %s', r);
  assert public.ops_problem_issues_gone() = '[]'::jsonb, 'the Spanish one still waits';
  r := public.ops_tutorial_reviewed(look || jsonb_build_object('gone', jsonb_build_array(jsonb_build_object('suggestion', rep, 'why', 'The Spanish film too.'))));
  v := public.ops_problem_issues_gone();
  assert jsonb_array_length(v) = 1 and v->0->>'issue' = 'LAN-910' and jsonb_array_length(v->0->'why') = 2, format('LAN-910 closes as done: %s', v);
  assert not public.ops_problem_issues_to_close() ? 'LAN-910', 'not as an answer of an admin';
  assert (select waits_why is null and fix_state = 'unneeded' from ops.tutorial_suggestions where id = rep), 'it no longer waits';
  perform public.ops_problem_issue_closed('LAN-910');
  assert public.ops_problem_issues_gone() = '[]'::jsonb, 'closed once';

  -- The same fault again after that is a new problem, with an issue of its own.
  r := public.ops_tutorial_reviewed(look || jsonb_build_object('suggestions', jsonb_build_array(jsonb_build_object('kind', 'screen',
    'tutorial', 'consultant-check', 'language', 'fr', 'same', lead, 'title', 'Again', 'detail', 'x', 'inputs', '[]'::jsonb))));
  assert (select problem is null and issue is null from ops.tutorial_suggestions where title = 'Again'), 'a new problem';

  -- A change that failed may be gone too; one on its way, or merged, may not.
  update ops.tutorial_suggestions set fix_state = 'failed', fix_at = now(), fix_note = 'why=filmHeld' where id = words;
  select id into other from ops.tutorial_suggestions where title = 'New words';
  r := public.ops_tutorial_reviewed(look || jsonb_build_object('gone', jsonb_build_array(
    jsonb_build_object('suggestion', words, 'why', 'Gone.'), jsonb_build_object('suggestion', other, 'why', 'Gone.'))));
  assert (r->>'gone')::int = 1, format('only the failed one: %s', r);
end $$;

-- A change that stopped (migration *_tutorial_changes_again.sql): the look starts it again with what the next try does
-- another way, before its third try only, keeping whose yes it had; or says why a person must answer.
do $$
declare
  r jsonb; s ops.tutorial_suggestions; stopped uuid; third uuid; rep uuid;
  look constant jsonb := jsonb_build_object('sha', repeat('b', 40), 'runUrl', 'https://github.com/genesis-ai-dev/langquest-next/actions/runs/912');
begin
  insert into ops.tutorial_suggestions (kind, tutorial, language, title, detail, decision, decided_by, decided_at, fix_state, fix_at, fix_tries, fix_note)
    values ('screen', 'answer-feedback', 'fr', 'Stopped', 'x', 'accepted', '0d000000-0000-0000-0000-0000000000aa', now() - interval '9 days', 'failed', now() - interval '8 days', 1, 'why=safety' || E'\n' || repeat('n', 980)) returning id into stopped;
  insert into ops.tutorial_suggestions (kind, tutorial, language, title, detail, problem) values ('screen', 'answer-feedback', 'es', 'Its repeat', 'x', stopped) returning id into rep;
  insert into ops.tutorial_suggestions (kind, tutorial, language, title, detail, decision, decided_by, decided_at, fix_state, fix_at, fix_tries, fix_note)
    values ('screen', 'see-your-history', 'fr', 'Third', 'x', 'accepted', '0d000000-0000-0000-0000-0000000000aa', now() - interval '9 days', 'failed', now() - interval '8 days', 3, 'why=filmHeld') returning id into third;
  assert not exists (select 1 from jsonb_array_elements(public.ops_tutorial_fixes(10)->'toFix') x where (x->>'id')::uuid = stopped), 'it stopped';

  r := public.ops_tutorial_reviewed(look || jsonb_build_object('waits', jsonb_build_array(jsonb_build_object('suggestion', stopped, 'why', 'Two ways.'))));
  assert ops.tutorial_suggestion_json((select x from ops.tutorial_suggestions x where x.id = stopped))->'waits'->>'why' = 'Two ways.', format('its card says why: %s', r);

  r := public.ops_tutorial_reviewed(look || jsonb_build_object('accept', jsonb_build_array(jsonb_build_object('suggestion', stopped))));
  assert (r->>'accepted')::int = 0, 'never the same try again';
  r := public.ops_tutorial_reviewed(look || jsonb_build_object('accept', jsonb_build_array(
    jsonb_build_object('suggestion', stopped, 'how', repeat('h', 300)), jsonb_build_object('suggestion', third, 'how', 'Another way.'), jsonb_build_object('suggestion', rep))));
  assert (r->>'accepted')::int = 1 and (r->>'skipped')::int = 2, format('one starts again, not the third try, and not its repeat too: %s', r);
  select * into s from ops.tutorial_suggestions where id = stopped;
  assert not s.clear and s.decided_at < now() - interval '1 day' and s.waits_at is null and s.fix_note ~ '^why=safety\y' and s.fix_note like '%another way: ' || repeat('h', 300), 'the yes stays, and the next try reads how';
  assert ops.tutorial_suggestion_json(s)->'fix'->>'again' is not null, 'the dashboard knows';
  assert exists (select 1 from jsonb_array_elements(public.ops_tutorial_fixes(10)->'toFix') x where (x->>'id')::uuid = stopped), 'the next fix run takes it';
  -- It stops again: it waits for the next look.
  update ops.tutorial_suggestions set fix_state = 'failed', fix_tries = 2, fix_at = now() + interval '1 second', fix_note = 'why=safety' where id = stopped returning * into s;
  assert not ops.tutorial_fix_retries(s), 'one start, one try';
  -- The approved flow's number of tries (migration *_flow_limits_videos.sql).
  update ops.tutorial_suggestions set fix_tries = 3, fix_note = 'why=checksFailed' where id = stopped returning * into s;
  assert not ops.tutorial_fix_retries(s), 'three tries are all';
  perform public.ops_flow_limits_set('{"changes": 4}');
  assert ops.tutorial_fix_retries(s), 'a flow with four tries gives it one more';
  perform public.ops_flow_limits_set('{"changes": 3}');
  update ops.tutorial_suggestions set fix_tries = 2, fix_note = 'why=safety' where id = stopped;
end $$;

-- What asks nothing of a person (migration *_tutorial_mended_and_seen.sql): another change mended it, and the next film
-- shows it; and which languages' films show an older suggestion's fault again.
do $$
declare
  r jsonb; v jsonb; one uuid;
  look constant jsonb := jsonb_build_object('sha', repeat('c', 40), 'runUrl', 'https://github.com/genesis-ai-dev/langquest-next/actions/runs/913');
begin
  insert into ops.tutorial_suggestions (kind, tutorial, title, detail) values ('screen', 'answer-feedback', 'Mended', 'x') returning id into one;
  r := public.ops_tutorial_reviewed(look || jsonb_build_object('mended', jsonb_build_array(
    jsonb_build_object('suggestion', one, 'sha', repeat('d', 40), 'at', now()), jsonb_build_object('suggestion', one, 'sha', 'short', 'at', now())),
    'sameFault', jsonb_build_array(jsonb_build_object('suggestion', one, 'language', 'fr'), jsonb_build_object('suggestion', one, 'language', 'tl'))));
  assert (r->>'mended')::int = 1 and (r->>'skipped')::int = 1, format('one is mended: %s', r);
  v := ops.tutorial_suggestion_json((select x from ops.tutorial_suggestions x where x.id = one));
  assert v->'mended'->>'sha' = repeat('d', 40) and v->'seenIn' ? 'fr' and v->'seenIn' ? 'tl' and v->>'decision' is null, format('it waits for a film: %s', v);
  r := public.ops_tutorial_reviewed(look || jsonb_build_object('waits', jsonb_build_array(jsonb_build_object('suggestion', one, 'why', 'One or two?'))));
  v := ops.tutorial_suggestion_json((select x from ops.tutorial_suggestions x where x.id = one));
  assert v->>'mended' is null and v->'waits'->>'why' = 'One or two?', format('another answer takes it back: %s', v);
end $$;

-- What Claude reads an instruction as and the steps it chose (migration *_claudes_own_steps.sql): only from the run that
-- has it, and on the card only while that run is the last one.
do $$
declare
  v jsonb; one uuid;
  run constant text := 'https://github.com/genesis-ai-dev/langquest-next/actions/runs/914';
  steps constant jsonb := '[{"words": "Leave the video as it is", "state": "waiting"}, {"words": "Close the problem", "state": "waiting"}]';
begin
  insert into ops.tutorial_suggestions (kind, tutorial, language, title, detail, decision, decided_by, decided_at, fix_state, fix_at, fix_run, fix_tries)
    values ('instruction', 'answer-feedback', 'en', 'The film was held', 'Keep it as is.', 'accepted', '0d000000-0000-0000-0000-0000000000aa', now(), 'working', now(), run || '/attempts/1', 1) returning id into one;
  v := ops.tutorial_suggestion_json((select x from ops.tutorial_suggestions x where x.id = one));
  assert not v->'fix' ? 'steps', 'none before Claude chose them';
  assert public.ops_tutorial_fix_steps(one, run, 'a request to keep the video as it is', steps) = 'ok', 'the run that has it sends them';
  assert public.ops_tutorial_fix_steps(one, run || '5', 'x', steps) = 'refused', 'another run does not';
  v := ops.tutorial_suggestion_json((select x from ops.tutorial_suggestions x where x.id = one));
  assert v->'fix'->>'kind' = 'a request to keep the video as it is' and v->'fix'->'steps' = steps and v->'fix'->>'state' = 'working', format('the card shows them: %s', v->'fix');
  begin
    perform public.ops_tutorial_fix_steps(one, run, null, '[]');
    raise exception 'an empty list was kept';
  exception when sqlstate '22023' then null;
  end;
  -- The next try chooses its own.
  perform public.ops_tutorial_fixed(one, 'failed', null, run, 'why=noAnswer');
  update ops.tutorial_suggestions set fix_state = 'working', fix_run = run || '6' where id = one;
  v := ops.tutorial_suggestion_json((select x from ops.tutorial_suggestions x where x.id = one));
  assert not v->'fix' ? 'steps', 'the last try''s steps are not this one''s';
end $$;

-- How much each stage does at a time (migration *_tutorial_stage_settings.sql): today's numbers until a person
-- changes one, never outside its limits; the dashboard reads them, and the looks, and never who changed them.
do $$
declare v jsonb;
begin
  assert (public.ops_tutorial_settings() - 'setAt') = '{"lookFilms": 30, "filmLanguages": 5, "fixChanges": 3}'::jsonb, format('the defaults: %s', public.ops_tutorial_settings());
  v := public.ops_tutorial_setting_set('lookFilms', 60, '0d000000-0000-0000-0000-0000000000aa');
  assert (v->>'lookFilms')::int = 60 and (v->>'filmLanguages')::int = 5 and v->>'setAt' is not null, format('one number moved: %s', v);
  begin perform public.ops_tutorial_setting_set('filmLanguages', 9, null); raise exception 'nine languages at once'; exception when check_violation then null; end;
  begin perform public.ops_tutorial_setting_set('other', 5, null); raise exception 'no such setting'; exception when invalid_parameter_value then null; end;
  v := diag.ops_tutorial_stages();
  assert (v->'settings'->>'lookFilms')::int = 60 and jsonb_array_length(v->'looks') > 0 and v->'looks'->0 ? 'runUrl', format('the dashboard reads the numbers and the looks: %s', v);
  assert not v->'settings' ? 'setBy', 'not who';
end $$;

do $$ begin
  set local role authenticated;
  perform public.ops_tutorial_settings();
  raise exception 'a signed-in person read the settings';
exception when insufficient_privilege then null;
end $$;
reset role;

do $$ begin
  set local role authenticated;
  perform public.ops_problem_issues_gone();
  raise exception 'a signed-in person read the issues that are gone';
exception when insufficient_privilege then null;
end $$;
reset role;

-- Where each video was (migration *_tutorial_places.sql): only a video that moved is kept, the dashboard reads the last
-- 72 hours with the place each video had before them, and an old row goes once a newer one says where the video was.
do $$
declare v jsonb; n int;
begin
  delete from ops.tutorial_places;
  n := public.ops_tutorial_places_note('[["a-video","en","ly"], ["a-video","en","lyo"], ["a-video","es","n"]]'::jsonb - 0);
  assert n = 2, format('two new videos: %s', n);
  assert public.ops_tutorial_places_note('[["a-video","en","lyo"], ["a-video","es","n"]]') = 0, 'nothing moved';
  update ops.tutorial_places set at = now() - interval '80 hours', seen = false;
  assert public.ops_tutorial_places_note('[["a-video","en","cyo"], ["a-video","es","n"]]') = 1, 'one moved';
  v := diag.ops_tutorial_places();
  assert jsonb_array_length(v->'start') = 2 and jsonb_array_length(v->'moves') = 1 and v->'moves'->0->>3 = 'cyo' and (v->>'seen')::bigint > (v->>'from')::bigint, format('the start and one move: %s', v);
  update ops.tutorial_places set at = at - interval '40 days';
  perform public.ops_tutorial_places_note('[["a-video","en","n"]]');
  assert (select string_agg(places, ' ' order by language, at) from ops.tutorial_places) = 'cyo n n', format('each video keeps its newest old place: %s', (select string_agg(places, ' ' order by language, at) from ops.tutorial_places));
  begin perform public.ops_tutorial_places_note('[["a-video","en","zz"]]'); raise exception 'no such place'; exception when check_violation then null; end;
  begin perform public.ops_tutorial_places_note('{}'); raise exception 'not a list'; exception when invalid_parameter_value then null; end;
end $$;

-- A video not on YouTube in its language goes first (migration *_tutorial_not_up_first.sql): its language's filming, its
-- change, and the look's list.
do $$
declare v jsonb; old uuid; new uuid;
begin
  delete from ops.tutorial_places;
  perform public.ops_tutorial_places_note('[["a-video","tl","lyx"], ["b-video","tl","x"], ["a-video","en","n"], ["b-video","sw","fx"]]');
  assert public.ops_tutorials_not_up() = '[{"tutorial": "b-video", "language": "sw"}, {"tutorial": "a-video", "language": "tl"}, {"tutorial": "b-video", "language": "tl"}]'::jsonb, format('the videos not up: %s', public.ops_tutorials_not_up());
  update ops.tutorial_filming set nightly = true;
  v := public.ops_tutorial_filming_languages();
  assert v->>0 = 'tl' and v->>1 = 'sw' and v->>2 = 'am' and jsonb_array_length(v) = 16, format('the languages with the most such videos first: %s', v);
  delete from ops.tutorial_suggestions;
  insert into ops.tutorial_suggestions (kind, tutorial, language, title, detail, clear, decision, decided_at) values ('script', 'c-video', null, 'Older', 'x', true, 'accepted', now() - interval '2 days') returning id into old;
  insert into ops.tutorial_suggestions (kind, tutorial, language, title, detail, clear, decision, decided_at) values ('script', 'a-video', 'tl', 'Not up', 'x', true, 'accepted', now()) returning id into new;
  assert (public.ops_tutorial_fixes(1)->'toFix'->0->>'id')::uuid = new, 'its change comes first';
  -- Up since the last tick: no longer first.
  update ops.tutorial_places set at = at - interval '10 minutes';
  perform public.ops_tutorial_places_note('[["a-video","tl","n"]]');
  assert (public.ops_tutorial_fixes(1)->'toFix'->0->>'id')::uuid = old, 'then the one that waits longest';
end $$;

do $$ begin
  set local role authenticated;
  perform public.ops_tutorial_places_note('[]');
  raise exception 'a signed-in person wrote where the videos are';
exception when insufficient_privilege then null;
end $$;
reset role;

rollback;
