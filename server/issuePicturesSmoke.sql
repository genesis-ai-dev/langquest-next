-- The picture on an issue's card (migration *_issue_pictures.sql, docs/card-words.md "The picture on a card"): the job
-- gets the open cards with no picture for their present words, what waits for a person first; the dashboard gets a
-- picture only while the card has the words it was drawn from; the old ones of closed issues go. Rolled back.
begin;
create temp table made (n int);
insert into made select coalesce(max(i.number), 0) from ops.issues i;
grant all on made to service_role;
-- 1: a user issue with a fix that waits for a yes. 2: one with nobody's turn, and Urgent. 3: a research item. 4: a closed one. 5: a video's problem.
insert into ops.issues (number, title, state, state_type, priority, created_at, updated_at, completed_at)
  select m.n + k, 'Picture ' || k, case when k = 4 then 'Live' else 'Backlog' end, case when k = 4 then 'completed' else 'backlog' end,
    case when k = 2 then 1 else 0 end, now() - make_interval(mins => k), now(), case when k = 4 then now() - interval '100 days' end
  from made m, generate_series(1, 5) k;
insert into ops.user_issues (key, verdict, issue, issue_url, title, context, problem, known, solution)
  select 'error:picture-' || k, 'filed', 'LAN-' || m.n + k, 'https://linear.app/x', 'Picture ' || k, 'The passage page', 'A translator writes to ana@example.org and calls +1 555 010 2222.', 'Cause', null
  from made m, generate_series(1, 4) k where k <> 3;
insert into ops.user_issue_fixes (issue, decision, reason, pr, card) select 'LAN-' || m.n + 1, 'waits', 'review', 1, '{"problem": "A translator loses a note.", "solution": "The note stays."}' from made m;
insert into ops.research_items (tag, title, found, why, decision, action, issue, issue_url)
  select 'picture-smoke', 'Picture 3', 'file.ts:1', 'Let''s say a reviewer loses a check.', 'recommend', 'fix', 'LAN-' || m.n + 3, 'https://linear.app/x' from made m;
insert into ops.tutorial_suggestions (kind, title, detail, issue, issue_url)
  select 'code', 'Picture 5', E'A viewer sees two words.\nFor the fix: fr.json line 1', 'LAN-' || m.n + 5, 'https://linear.app/x' from made m;

create temp view mine as select c.v->>'issue' as issue, c.v->>'kind' as kind, c.v->'words' as words, c.v->>'hash' as hash, c.at
  from jsonb_array_elements(public.ops_issue_pictures_todo(50)->'cards') with ordinality c(v, at);
grant select on mine to service_role;

do $$
declare n int; w jsonb; h text; pic jsonb := '{"say": "a", "now": {}, "fix": {}}';
begin
  select m.n into n from made m;
  -- Who waits comes first, then Urgent; a closed issue is in no list.
  assert (select at from mine where issue = 'LAN-' || n + 1) < (select at from mine where issue = 'LAN-' || n + 2), 'what waits for a person comes first';
  assert (select at from mine where issue = 'LAN-' || n + 2) < (select at from mine where issue = 'LAN-' || n + 3), 'then what is urgent';
  assert not exists (select 1 from mine where issue = 'LAN-' || n + 4), 'no picture is drawn for a closed issue';
  assert (public.ops_issue_pictures_todo(1)->>'waiting')::int >= 4 and jsonb_array_length(public.ops_issue_pictures_todo(1)->'cards') = 1, 'the limit, and how many wait';
  -- The manager's card stands over the watch's lines, as on the dashboard; the address and the number do not go out.
  select words into w from mine where issue = 'LAN-' || n + 1;
  assert w = '{"title": "Picture 1", "context": "The passage page", "problem": "A translator loses a note.", "known": "Cause", "solution": "The note stays."}', w::text;
  select words into w from mine where issue = 'LAN-' || n + 2;
  assert w->>'problem' = 'A translator writes to [hidden] and calls [hidden].' and not w ? 'solution', w::text;
  select words into w from mine where issue = 'LAN-' || n + 5;
  assert w = '{"title": "Picture 5", "problem": "A viewer sees two words."}', w::text;

  select hash into h from mine where issue = 'LAN-' || n + 1;
  assert public.ops_issue_picture_put(jsonb_build_object('issue', 'LAN-' || n + 1, 'hash', h, 'picture', pic)), 'kept';
  assert diag.ops_issue_pictures()->('LAN-' || n + 1) = jsonb_build_object('picture', pic, 'open', true), 'the dashboard shows it';
  update ops.issues i set state = 'Live', state_type = 'completed', completed_at = now() where i.number = n + 1;
  assert not (diag.ops_issue_pictures()->('LAN-' || n + 1)->>'open')::boolean, 'and says when the issue is closed';
  update ops.issues i set state = 'Backlog', state_type = 'backlog', completed_at = null where i.number = n + 1;
  assert not exists (select 1 from mine where issue = 'LAN-' || n + 1), 'and the job does not draw it again';
  -- New words: the old picture shows nowhere, and the card waits for a new one.
  update ops.user_issue_fixes set card = card || '{"solution": "The note stays, and a new one opens."}' where issue = 'LAN-' || n + 1;
  assert not diag.ops_issue_pictures() ? ('LAN-' || n + 1), 'a picture of other words does not show';
  assert exists (select 1 from mine where issue = 'LAN-' || n + 1), 'and the job draws it again';

  -- No good picture: nothing shows, and the job tries again after a week.
  select hash into h from mine where issue = 'LAN-' || n + 3;
  assert public.ops_issue_picture_put(jsonb_build_object('issue', 'LAN-' || n + 3, 'hash', h, 'picture', null)), 'kept as none';
  assert not diag.ops_issue_pictures() ? ('LAN-' || n + 3) and not exists (select 1 from mine where issue = 'LAN-' || n + 3), 'nothing shows, and no second try now';
  update ops.issue_pictures set at = now() - interval '8 days' where issue = 'LAN-' || n + 3;
  assert exists (select 1 from mine where issue = 'LAN-' || n + 3), 'a second try after a week';

  -- The picture of an issue that closed long ago goes with the next one that is kept.
  assert public.ops_issue_picture_put(jsonb_build_object('issue', 'LAN-' || n + 4, 'hash', repeat('a', 64), 'picture', pic)), 'kept';
  perform public.ops_issue_picture_put(jsonb_build_object('issue', 'LAN-' || n + 5, 'hash', repeat('b', 64), 'picture', pic));
  assert not exists (select 1 from ops.issue_pictures where issue = 'LAN-' || n + 4), 'the old one is gone';
  assert not public.ops_issue_picture_put(jsonb_build_object('issue', 'LAN-' || n + 99, 'hash', h, 'picture', pic)), 'no picture for an issue the team does not have';
end $$;

set local role service_role;
select public.ops_issue_pictures_todo(1);
reset role;
do $$
declare what text;
begin
  foreach what in array array['public.ops_issue_pictures_todo(1)', 'public.ops_issue_picture_put(''{}'')', 'diag.ops_issue_pictures()', 'count(*) from ops.issue_pictures', '* from ops.issue_card_words()'] loop
    begin
      set local role authenticated;
      execute 'select ' || what;
      raise exception 'a signed-in person can run %', what;
    exception when insufficient_privilege then null;
    end;
  end loop;
end $$;
rollback;
