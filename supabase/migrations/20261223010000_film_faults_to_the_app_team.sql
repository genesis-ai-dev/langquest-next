-- The nightly look hands a fault of the app itself to the agent team, with no person
-- (docs/decisions/2026-12-22-film-checks-hand-app-faults-to-the-fix-team.md). Until now a film check could mend a video
-- and the app's words of one language alone; a covered button, a cut-off label or an arrow that points the wrong way
-- waited on the Tutorial videos page until an admin tapped Fix it.
--
-- - `app_by_claude`: Claude's look, or the video fix run for a change Claude accepted itself, asked for the fix in the
--   app. No admin did (`app_asked_by` stays null).
-- - ops_tutorial_reviewed: `app` on an `accept`, and on a new `code` suggestion, hands it over (`toApp` counts them).
--   Never one that a comment asked for, or that an admin edited.
-- - ops_tutorial_fix_to_app: also a clear change whose cause the video fix run found in the app.
-- - ops.user_issue_notes `claude`: the instruction for the agent team is Claude's, not an admin's or a thread's. The
--   team tries it 3 times, takes it after the admins' instructions, and never learns an admin's choice from it.
-- - The dashboard and the run read `byClaude` and `claude`. Whether such a fix may merge is the gate's
--   (scripts/agent-team.mjs): the same rule as after Fix it, and `films` in .github/agent-team.json turns it off.

alter table ops.user_issue_notes add column if not exists claude boolean not null default false;
comment on column ops.user_issue_notes.claude is
  'Claude''s nightly look at the tutorial films, or the video fix run, handed the issue over: no admin and no thread wrote it.';
alter table ops.user_issue_notes drop constraint if exists user_issue_notes_who;
alter table ops.user_issue_notes add constraint user_issue_notes_who check (
  (by is not null)::int + (thread is not null)::int + claude::int = 1);

alter table ops.tutorial_suggestions add column if not exists app_by_claude boolean not null default false;
alter table ops.tutorial_suggestions drop constraint if exists tutorial_suggestions_app_check;
alter table ops.tutorial_suggestions add constraint tutorial_suggestions_app_check check (
  (app_asked_at is null) = (app_asked_by is null and not app_by_claude)
  and not (app_asked_by is not null and app_by_claude)
  and (app_asked_at is null or (decision = 'accepted' and kind <> 'new' and tutorial is not null))
  and (app_asked_at is not null or not (app_ask_first or app_handed))
  and (app_refilm_at is null or app_asked_at is not null)
  and (app_refilm_pr is null or (app_refilm_at is not null and app_refilm_pr between 1 and 100000000)));
alter table ops.tutorial_suggestions drop constraint if exists tutorial_suggestions_decided_check;
alter table ops.tutorial_suggestions add constraint tutorial_suggestions_decided_check check (
  (decision is null) = (decided_at is null)
  and (decided_by is null or decided_at is not null)
  and (decided_at is null or decided_by is not null or clear or gone_at is not null or app_by_claude));

-- How many runs take an instruction before it stops: an admin's or a thread's as before, and Claude's own 3, since no
-- person waits to send it again (scripts/agent-team.mjs TRIES).
create or replace function ops._note_tries(p_claude boolean) returns int
language sql stable set search_path = '' as $$
  select case when p_claude then 3 else ops._user_issue_note_tries() end
$$;
revoke all on function ops._note_tries from public;

-- As in 20261121223000_tutorial_fix_in_app.sql, and Claude's own words when no admin asked.
create or replace function ops.tutorial_app_note(s ops.tutorial_suggestions) returns text
language sql stable set search_path = '' as $$
  select left(concat_ws(e'\n\n',
    case when s.app_by_claude
      then 'From Claude''s look at the tutorial films: a screen of the app shows this fault. No person read it yet, so prove it first. Change the app, not the video. '
      else 'Fix it, from the Tutorial videos page of the ops dashboard. Change the app (its code, its words or the library), not the video. ' end
      || 'The video "' || s.tutorial || '"' || coalesce(' (' || s.language || ')', '') || ' is filmed again once the change is in main.',
    s.title, s.detail,
    case when s.fix_state = 'failed' and s.fix_note is not null then 'When Claude tried to change the video: ' || s.fix_note end,
    case when s.app_ask_first then 'Ask me first: show me the change before it merges.' end), 2000)
$$;
revoke all on function ops.tutorial_app_note from public;

-- The instruction for the agent team, once the suggestion's issue is known.
create or replace function ops.tutorial_hand_over(s ops.tutorial_suggestions) returns void
language sql volatile set search_path = '' as $$
  insert into ops.user_issue_notes (issue, text, by, claude, named, go)
  select s.issue, ops.tutorial_app_note(s), s.app_asked_by, s.app_by_claude, true, true
  where s.issue is not null and s.app_asked_at is not null
$$;
revoke all on function ops.tutorial_hand_over from public;

-- As in 20261222200000_tutorial_answers.sql, and the instruction may be Claude's own.
create or replace function public.ops_suggestion_filed(p_id uuid, p_issue text, p_url text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  s ops.tutorial_suggestions;
begin
  update ops.tutorial_suggestions x set issue = p_issue, issue_url = p_url
  where x.id = p_id and x.issue is null
    and (ops.tutorial_app_change(x) or ops.tutorial_problem_waits(x))
  returning * into s;
  if not found then return; end if;
  update ops.tutorial_suggestions set issue = p_issue, issue_url = p_url where problem = p_id and issue is null;
  perform ops.tutorial_hand_over(s);
end $$;

-- As in 20261121223000_tutorial_fix_in_app.sql, and also a clear change that Claude accepted itself: then the look's
-- finding is the reason, not a person's yes. A change that a comment asked for stays with a person.
create or replace function public.ops_tutorial_fix_to_app(p_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  s ops.tutorial_suggestions;
begin
  select * into s from ops.tutorial_suggestions where id = p_id for update;
  if not found then return 'not_found'; end if;
  if s.app_asked_at is not null then return 'already'; end if;
  if s.decision is distinct from 'accepted' or s.kind = 'new' or s.tutorial is null or s.fix_state is distinct from 'failed'
     or (s.decided_by is null and ops.tutorial_from_comment(s.id)) then
    return 'refused';
  end if;
  update ops.tutorial_suggestions set app_asked_at = now(), app_asked_by = s.decided_by, app_by_claude = s.decided_by is null, app_handed = true
  where id = p_id returning * into s;
  perform ops.tutorial_hand_over(s);
  return 'handed';
end $$;

-- As in 20261121223000_tutorial_fix_in_app.sql, and `byClaude`.
create or replace function ops.tutorial_app_json(s ops.tutorial_suggestions) returns jsonb
language sql stable set search_path = '' as $$
  select case when s.app_asked_at is null then null else jsonb_build_object(
    'askedAt', s.app_asked_at, 'askFirst', s.app_ask_first, 'handed', s.app_handed, 'byClaude', s.app_by_claude,
    'notes', coalesce((select jsonb_agg(jsonb_build_object('at', n.at, 'text', n.text, 'takenAt', n.taken_at, 'tries', n.tries,
        'answeredAt', n.answered_at, 'result', n.result, 'answer', n.answer, 'pr', n.pr) order by n.at desc)
      from (select * from ops.user_issue_notes where s.issue is not null and issue = s.issue and at >= s.app_asked_at order by at desc limit 10) n), '[]'::jsonb),
    'fix', (select jsonb_build_object('decision', x.decision, 'reason', x.reason, 'why', x.why, 'pr', x.pr, 'verdict', x.verdict,
        'summary', x.summary, 'cause', x.cause, 'review', x.review, 'runUrl', x.run_url, 'at', x.at,
        'before', x.before_jpg is not null, 'beforeAfter', x.after_jpg is not null)
      from ops.user_issue_fixes x where s.issue is not null and x.issue = s.issue and x.at >= s.app_asked_at),
    'refilmAt', s.app_refilm_at, 'refilmPr', s.app_refilm_pr,
    'filmedAt', (select min(v.made_at) from ops.tutorial_videos v
      where s.app_refilm_at is not null and v.tutorial = s.tutorial and v.language = coalesce(s.language, 'en') and v.made_at > s.app_refilm_at)
  ) end
$$;
revoke all on function ops.tutorial_app_json from public;

-- As before, and `claude`: Claude's own hand-over.
create or replace function diag.ops_user_issue_notes() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(i.issue, (
    select jsonb_agg(jsonb_build_object('at', x.at, 'text', x.text,
        'state', case when x.answered_at is not null then 'answered'
                      when x.tries >= ops._note_tries(x.claude) and x.taken_at < now() - interval '3 hours' then 'stopped'
                      when x.tries > 0 then 'working' else 'waiting' end,
        'answeredAt', x.answered_at, 'result', x.result, 'answer', x.answer, 'pr', x.pr, 'runUrl', x.run_url,
        'kind', x.kind, 'steps', x.steps, 'offer', x.offer, 'thread', x.thread, 'claude', x.claude) order by x.at)
    from (select * from ops.user_issue_notes n
          where n.issue = i.issue and n.at > now() - interval '90 days' order by n.at desc limit 5) x)), '{}'::jsonb)
  from (select distinct n.issue from ops.user_issue_notes n where n.at > now() - interval '90 days') i
$$;
revoke all on function diag.ops_user_issue_notes from public;
grant execute on function diag.ops_user_issue_notes to diag_reader;

create or replace function public.ops_user_issue_notes(p_issue text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'waiting', coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'at', n.at, 'text', n.text, 'go', n.go, 'thread', n.thread, 'claude', n.claude, 'tries', n.tries) order by n.at)
      from ops.user_issue_notes n
      where n.issue = p_issue and n.answered_at is null and n.tries <= ops._note_tries(n.claude)), '[]'::jsonb),
    'before', coalesce((select jsonb_agg(jsonb_build_object('at', b.at, 'text', b.text, 'result', b.result, 'answer', b.answer, 'go', b.go, 'thread', b.thread, 'claude', b.claude) order by b.at)
      from (select * from ops.user_issue_notes n where n.issue = p_issue and n.answered_at is not null order by n.at desc limit 5) b), '[]'::jsonb),
    'askFirst', exists (select 1 from ops.tutorial_suggestions s where s.issue = p_issue and s.app_asked_at is not null and s.app_ask_first))
$$;

-- As before, the admins' and the threads' instructions first, and `claude` on an issue with only Claude's own.
create or replace function public.ops_user_issue_notes_waiting() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('issue', w.issue, 'ids', w.ids, 'claude', w.claude) order by w.claude, w.first_at), '[]'::jsonb)
  from (
    select n.issue, min(n.at) as first_at, bool_and(n.claude) as claude, jsonb_agg(n.id order by n.at) as ids
    from ops.user_issue_notes n
    where n.answered_at is null and n.tries < ops._note_tries(n.claude)
      and (n.named
        -- Open or closed: the watch opens a closed one again in Linear before Claude takes the instruction (2026-11-26).
        or exists (select 1 from ops.user_issues u where u.issue = n.issue and u.verdict in ('filed', 'known', 'fixed'))
        or exists (select 1 from ops.research_items r where r.issue = n.issue and r.decision = 'recommend'))
    group by n.issue
    order by bool_and(n.claude), min(n.at)
    limit 20
  ) w
$$;

-- As before, without Claude's own hand-overs: the team learns from what people chose.
create or replace function public.ops_agent_choices() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'lessons', coalesce((select jsonb_agg(jsonb_build_object('at', x.at, 'issue', x.issue, 'text', x.text) order by x.at desc)
      from (select * from ops.agent_lessons a where a.removed_at is null order by a.at desc limit 40) x), '[]'::jsonb),
    'answers', coalesce((select jsonb_agg(jsonb_build_object('at', x.at, 'issue', x.issue, 'text', x.text, 'result', x.result, 'answer', x.answer) order by x.at desc)
      from (select * from ops.user_issue_notes n where n.answered_at is not null and not n.claude order by n.at desc limit 12) x), '[]'::jsonb),
    'handled', coalesce((select jsonb_agg(jsonb_build_object('at', x.at, 'issue', x.target, 'closed', x.detail,
        'decision', f.decision, 'reason', f.reason, 'verdict', f.verdict) order by x.at desc)
      from (select * from ops.actions a where a.action = 'issue_close' and a.result = 'ok' order by a.at desc limit 12) x
      left join ops.user_issue_fixes f on f.issue = x.target), '[]'::jsonb))
$$;

-- As before, and `claude` on each note.
create or replace function diag.ops_issue_flow(p_issue text) returns jsonb
language sql stable security definer set search_path = '' as $$
  with steps as (
    select s.* from ops.user_issue_steps s where s.issue = p_issue order by s.at desc, s.id desc limit 200
  ), found as (
    select r.first_at, r.run_url from ops.research_items r where r.issue = p_issue order by r.first_at limit 1
  ), checks as (
    select m.* from ops.merge_checks m where m.item = p_issue order by m.first_at limit 20
  ), notes as (
    select n.id, n.at, n.taken_at, n.answered_at, n.run_url, n.thread is not null as thread, n.claude, n.kind, n.pr
    from ops.user_issue_notes n where n.issue = p_issue order by n.at desc limit 50
  ), runs as (
    select ops._run_id(run_url) as run from steps where run_url is not null
    union select ops._run_id(run_url) from found where run_url is not null
    union select ops._run_id(run_url) from notes where run_url is not null
  ), linked as (
    -- The sessions whose task names the issue (the fix team, its reviewer, the proofs after a merge) …
    select c.*, 'task'::text as by from ops.claude_sessions c where p_issue = any(c.issues)
    -- … the sessions with no issue in their task in a run that worked on it (the watch, the strategist, the research team) …
    union all
    select c.*, 'run' from ops.claude_sessions c where cardinality(c.issues) = 0 and c.run in (select run from runs where run is not null)
    -- … and the first look after a merge whose job ran when it named the issue.
    union all
    select c.*, 'look' from ops.claude_sessions c where c.agent = 'merge first look' and cardinality(c.issues) = 0
      and c.run not in (select run from runs where run is not null)
      and exists (select 1 from checks m where m.first_at between c.started_at - interval '1 minute' and coalesce(c.completed_at, c.started_at) + interval '5 minutes')
  )
  select jsonb_build_object(
    'issue', p_issue,
    'steps', coalesce((select jsonb_agg(jsonb_build_object('at', s.at, 'kind', s.kind, 'detail', s.detail - 'cause' - 'causeProof' - 'proven' - 'notProven' - 'next',
        'pr', s.pr, 'run', s.run_url) order by s.at, s.id) from steps s), '[]'::jsonb),
    'found', (select jsonb_build_object('at', f.first_at, 'run', f.run_url) from found f),
    'checks', coalesce((select jsonb_agg(jsonb_build_object('pr', m.pr, 'mergedAt', m.merged_at, 'firstAt', m.first_at, 'at', m.at,
        'finding', m.finding, 'tries', m.tries, 'run', m.run_url) order by m.first_at) from checks m), '[]'::jsonb),
    'notes', coalesce((select jsonb_agg(jsonb_build_object('at', n.at, 'takenAt', n.taken_at, 'answeredAt', n.answered_at, 'run', n.run_url,
        'thread', n.thread, 'claude', n.claude, 'kind', n.kind, 'pr', n.pr) order by n.at) from notes n), '[]'::jsonb),
    'sessions', coalesce((select jsonb_agg(jsonb_build_object('job', l.job, 'n', l.n, 'run', l.run, 'agent', l.agent, 'task', l.task, 'by', l.by,
        'startedAt', l.started_at, 'completedAt', l.completed_at, 'tokens', l.tokens, 'usd', l.usd, 'turns', l.turns, 'minutes', l.minutes,
        'exact', l.exact,
        -- How many items the session worked on: the words of a proof's task; the issues the watch filed or added to
        -- in its run; the issues the strategist's run handed to the fix team; the items the research run found.
        'share', case
          when l.by = 'task' then greatest(1, cardinality(regexp_split_to_array(coalesce(l.task, ''), '\s+')))
          when l.by = 'run' and l.agent ~ '^research' then greatest(1, (select count(*) from ops.research_items r where ops._run_id(r.run_url) = l.run))
          when l.by = 'run' then greatest(1, (select count(distinct s.issue) from ops.user_issue_steps s where ops._run_id(s.run_url) = l.run
            and s.kind = any(case when l.agent = 'watch' then array['filed', 'known', 'grew'] when l.agent = 'strategist' then array['handed']
                                  else array['filed', 'known', 'grew', 'handed', 'taken', 'plan', 'fix'] end)))
          else greatest(1, (select count(distinct m.item) from ops.merge_checks m
            where m.first_at between l.started_at - interval '1 minute' and coalesce(l.completed_at, l.started_at) + interval '5 minutes')) end)
      order by l.started_at, l.job, l.n) from (select distinct on (job, n) * from linked order by job, n, by desc) l), '[]'::jsonb),
    'tokensSince', (select min(c.started_at) from ops.claude_sessions c)
  )
  where p_issue ~ '^[A-Z]{1,10}-[0-9]{1,7}$'
$$;
revoke all on function diag.ops_issue_flow from public;
grant execute on function diag.ops_issue_flow to diag_reader;

-- As in 20261222200000_tutorial_answers.sql, and `app` on an `accept` and on a new `code` suggestion.
create or replace function public.ops_tutorial_reviewed(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c_app_reason constant text := 'Claude found a fault of the app in its nightly look and handed it to the agent team (docs/decisions/2026-12-22-film-checks-hand-app-faults-to-the-fix-team.md).';
  v_review bigint;
  v_keys jsonb := '{}'::jsonb;
  v_id uuid;
  v_sug uuid;
  v_lead ops.tutorial_suggestions;
  v_ref text;
  v_clear boolean;
  v_app boolean;
  v_pictures jsonb;
  v_title text;
  v_detail text;
  v_skipped int := 0;
  v_code int := 0;
  v_suggested int := 0;
  v_looked int := 0;
  v_pictured int := 0;
  v_accepted int := 0;
  v_gone int := 0;
  v_waits int := 0;
  v_to_app int := 0;
  v_handed ops.tutorial_suggestions;
  c jsonb;
begin
  delete from ops.tutorial_reviews where at < now() - interval '1 year';
  delete from ops.tutorial_suggestions where decided_at < now() - interval '1 year';
  insert into ops.tutorial_reviews (sha, run_url) values (p->>'sha', p->>'runUrl') returning id into v_review;

  for c in select * from jsonb_array_elements(coalesce(p->'code', '[]'::jsonb)) loop
    insert into ops.tutorial_inputs (kind, ref, tutorial, pr, text, english, at, looked_at)
    values ('code', c->>'sha', c->>'tutorial', (c->>'pr')::int, c->>'title', c->>'english', (c->>'at')::timestamptz, now())
    on conflict (ref, tutorial) where kind = 'code' do update set english = excluded.english
    returning id into v_id;
    v_keys := v_keys || jsonb_build_object(c->>'key', v_id);
    v_code := v_code + 1;
  end loop;

  for c in select * from jsonb_array_elements(coalesce(p->'comments', '[]'::jsonb)) loop
    update ops.tutorial_inputs set english = c->>'english', reply = nullif(c->>'reply', ''), reply_english = nullif(c->>'replyEnglish', '')
    where id = (c->>'id')::uuid and kind = 'comment';
    if not found then v_skipped := v_skipped + 1; end if;
  end loop;

  for c in select * from jsonb_array_elements(coalesce(p->'looked', '[]'::jsonb)) loop
    update ops.tutorial_inputs set looked_at = now(), outcome = nullif(c->>'outcome', '')
    where id = coalesce((v_keys->>(c->>'input'))::uuid, case when c->>'input' ~ '^[0-9a-f-]{36}$' then (c->>'input')::uuid end);
    if found then v_looked := v_looked + 1; else v_skipped := v_skipped + 1; end if;
  end loop;

  for c in select * from jsonb_array_elements(coalesce(p->'suggestions', '[]'::jsonb)) loop
    v_clear := coalesce((c->>'clear')::boolean, false) and c->>'tutorial' is not null
      and ops.tutorial_clear_kind(c->>'kind', nullif(c->>'language', ''));
    -- `app`: a fault of the app itself that Claude hands to the agent team; never what a comment asked for, and not a
    -- repeat (its problem's lead is handed over with `accept`).
    v_app := not v_clear and coalesce((c->>'app')::boolean, false) and c->>'tutorial' is not null and c->>'kind' = 'code'
      and nullif(c->>'same', '') is null
      and not exists (select 1 from jsonb_array_elements_text(coalesce(c->'inputs', '[]'::jsonb)) r
        join ops.tutorial_inputs i on i.id::text = r and i.kind = 'comment');
    v_pictures := coalesce(c->'pictures', '[]'::jsonb);
    if not ops.tutorial_pictures_ok(v_pictures) then
      v_pictures := '[]'::jsonb;
      v_skipped := v_skipped + 1;
    end if;
    -- `same`: an open suggestion this one repeats (the same problem in another language, or seen again): it joins
    -- that suggestion's problem, and its Linear issue, as one card.
    v_lead := null;
    if c->>'same' ~ '^[0-9a-f-]{36}$' then
      select l.* into v_lead from ops.tutorial_suggestions x join ops.tutorial_suggestions l on l.id = coalesce(x.problem, x.id)
      where x.id = (c->>'same')::uuid and l.tutorial = c->>'tutorial'
        -- A problem that ended, its issue closed, stays ended: the same fault seen again is a new problem.
        and l.issue_closed_at is null;
    end if;
    insert into ops.tutorial_suggestions (kind, tutorial, language, title, detail, review, clear, decision, decided_at, pictures, problem, issue, issue_url,
      app_asked_at, app_by_claude, app_handed, reason)
    values (c->>'kind', c->>'tutorial', nullif(c->>'language', ''), c->>'title', c->>'detail', v_review, v_clear,
      case when v_clear or v_app then 'accepted' end, case when v_clear or v_app then now() end, v_pictures, v_lead.id, v_lead.issue, v_lead.issue_url,
      case when v_app then now() end, v_app, v_app, case when v_app then c_app_reason end)
    returning id into v_sug;
    v_suggested := v_suggested + 1;
    if v_app then v_to_app := v_to_app + 1; end if;
    for v_ref in select jsonb_array_elements_text(coalesce(c->'inputs', '[]'::jsonb)) loop
      v_id := coalesce((v_keys->>v_ref)::uuid, case when v_ref ~ '^[0-9a-f-]{36}$' then v_ref::uuid end);
      if v_id is not null and exists (select 1 from ops.tutorial_inputs where id = v_id) then
        insert into ops.tutorial_suggestion_inputs (suggestion, input) values (v_sug, v_id) on conflict do nothing;
        update ops.tutorial_inputs set looked_at = coalesce(looked_at, now()) where id = v_id;
      else
        v_skipped := v_skipped + 1;
      end if;
    end loop;
  end loop;

  for c in select * from jsonb_array_elements(coalesce(p->'attach', '[]'::jsonb)) loop
    if not exists (select 1 from ops.tutorial_suggestions where id = (c->>'suggestion')::uuid and decision is null) then
      v_skipped := v_skipped + 1;
      continue;
    end if;
    for v_ref in select jsonb_array_elements_text(coalesce(c->'inputs', '[]'::jsonb)) loop
      v_id := coalesce((v_keys->>v_ref)::uuid, case when v_ref ~ '^[0-9a-f-]{36}$' then v_ref::uuid end);
      if v_id is not null and exists (select 1 from ops.tutorial_inputs where id = v_id) then
        insert into ops.tutorial_suggestion_inputs (suggestion, input) values ((c->>'suggestion')::uuid, v_id) on conflict do nothing;
        update ops.tutorial_inputs set looked_at = coalesce(looked_at, now()) where id = v_id;
      else
        v_skipped := v_skipped + 1;
      end if;
    end loop;
  end loop;

  for c in select * from jsonb_array_elements(coalesce(p->'pictures', '[]'::jsonb)) loop
    v_pictures := coalesce(c->'pictures', '[]'::jsonb);
    v_title := nullif(btrim(c->>'title'), '');
    v_detail := nullif(btrim(c->>'detail'), '');
    if coalesce(c->>'suggestion' !~ '^[0-9a-f-]{36}$', true) or not ops.tutorial_pictures_ok(v_pictures)
       or length(v_title) > 200 or length(v_detail) > 4000 then
      v_skipped := v_skipped + 1;
      continue;
    end if;
    if jsonb_array_length(v_pictures) = 0 and (v_title is null and v_detail is null or coalesce(c->>'when', 'now') = 'after') then
      v_skipped := v_skipped + 1;
      continue;
    end if;
    if coalesce(c->>'when', 'now') = 'after' then
      update ops.tutorial_suggestions set after_pictures = v_pictures where id = (c->>'suggestion')::uuid and fix_state = 'merged';
    else
      -- New words only while it waits for a person and no admin edited it; an admin's own words always stay.
      update ops.tutorial_suggestions set
        pictures = case when jsonb_array_length(v_pictures) > 0 and (decision is null or pictures = '[]'::jsonb) then v_pictures else pictures end,
        title = case when decision is null and edited_at is null then coalesce(v_title, title) else title end,
        detail = case when decision is null and edited_at is null then coalesce(v_detail, detail) else detail end
      where id = (c->>'suggestion')::uuid
        and ((jsonb_array_length(v_pictures) > 0 and (decision is null or pictures = '[]'::jsonb))
          or ((v_title is not null or v_detail is not null) and decision is null and edited_at is null));
    end if;
    if found then v_pictured := v_pictured + 1; else v_skipped := v_skipped + 1; end if;
  end loop;

  -- A waiting suggestion the look now finds clear: Claude accepts it itself, as it would a new one, only when it
  -- changes one video's script, screens or voice, or the app's words of one language other than English, no admin
  -- edited it, and no comment asked for it. A code suggestion with no language yet takes the one the look names.
  -- One change to a video for a problem at a time: its repeats wait for that one.
  for c in select * from jsonb_array_elements(coalesce(p->'accept', '[]'::jsonb)) loop
    -- `app`: the cause is in the app. The agent team gets it, as after an admin's Fix it, and its fix merges on the
    -- team's rule. Also a change Claude accepted itself that failed. One fix in the app for a problem at a time.
    if coalesce((c->>'app')::boolean, false) then
      v_handed := null;
      update ops.tutorial_suggestions s set decision = 'accepted', decided_at = coalesce(s.decided_at, now()),
        app_asked_at = now(), app_by_claude = true, app_handed = true, waits_at = null, waits_why = null, reason = c_app_reason
      where s.id = case when c->>'suggestion' ~ '^[0-9a-f-]{36}$' then (c->>'suggestion')::uuid end
        and s.kind in ('script', 'screen', 'voice', 'code') and s.tutorial is not null and s.edited_at is null
        and s.app_asked_at is null and s.issue_closed_at is null
        and (s.decision is null or (s.decision = 'accepted' and s.decided_by is null and s.fix_state = 'failed' and s.fixed_at is null))
        and not ops.tutorial_from_comment(s.id)
        and not exists (select 1 from ops.tutorial_suggestions o
          where coalesce(o.problem, o.id) = coalesce(s.problem, s.id) and o.id <> s.id
            and ((o.app_asked_at is not null and o.app_refilm_at is null) or o.fix_state in ('working', 'open')))
      returning s.* into v_handed;
      if v_handed.id is not null then
        perform ops.tutorial_hand_over(v_handed);
        v_to_app := v_to_app + 1;
      else
        v_skipped := v_skipped + 1;
      end if;
      continue;
    end if;
    update ops.tutorial_suggestions s set clear = true, decision = 'accepted', decided_at = now(),
      language = case when s.kind = 'code' then coalesce(s.language, nullif(c->>'language', '')) else s.language end,
      waits_at = null, waits_why = null,
      reason = 'Claude found it clear in its nightly look (decisions.md 186, amended 2026-12-14 and 2026-12-22).'
    where s.id = case when c->>'suggestion' ~ '^[0-9a-f-]{36}$' then (c->>'suggestion')::uuid end
      and s.decision is null and s.edited_at is null and s.tutorial is not null
      and ops.tutorial_clear_kind(s.kind, coalesce(s.language, nullif(c->>'language', '')))
      and not ops.tutorial_from_comment(s.id)
      and (s.kind = 'code' or not exists (select 1 from ops.tutorial_suggestions o
        where coalesce(o.problem, o.id) = coalesce(s.problem, s.id) and o.id <> s.id and o.kind <> 'code'
          and ops.tutorial_fixable(o) and (o.fix_state is null or o.fix_state in ('working', 'open'))));
    if found then v_accepted := v_accepted + 1; else v_skipped := v_skipped + 1; end if;
  end loop;

  -- A problem whose fault the look no longer finds (the workflow checked that a newer film or a merged change shows
  -- it, scripts/tutorial-review.mjs goneRefusal): it ends with no change needed, and its issue closes as done.
  for c in select * from jsonb_array_elements(coalesce(p->'gone', '[]'::jsonb)) loop
    update ops.tutorial_suggestions s set gone_at = now(), waits_at = null, waits_why = null,
      decision = 'accepted', decided_at = coalesce(s.decided_at, now()),
      fix_state = 'unneeded', fix_at = now(), fix_note = left(btrim(c->>'why'), 1000)
    where s.id = case when c->>'suggestion' ~ '^[0-9a-f-]{36}$' then (c->>'suggestion')::uuid end
      and nullif(btrim(c->>'why'), '') is not null
      and (s.decision is null or (s.decision = 'accepted' and s.fix_state = 'failed'))
      and s.kind in ('script', 'screen', 'voice', 'code') and s.tutorial is not null and s.app_asked_at is null
      and not ops.tutorial_from_comment(s.id);
    if found then v_gone := v_gone + 1; else v_skipped := v_skipped + 1; end if;
  end loop;

  -- Why each of the others waits on a person, for its card.
  for c in select * from jsonb_array_elements(coalesce(p->'waits', '[]'::jsonb)) loop
    update ops.tutorial_suggestions s set waits_at = now(), waits_why = left(btrim(c->>'why'), 300)
    where s.id = case when c->>'suggestion' ~ '^[0-9a-f-]{36}$' then (c->>'suggestion')::uuid end
      and s.decision is null and nullif(btrim(c->>'why'), '') is not null;
    if found then v_waits := v_waits + 1; else v_skipped := v_skipped + 1; end if;
  end loop;

  update ops.tutorial_reviews set looked = v_looked, suggested = v_suggested, code = v_code where id = v_review;
  return jsonb_build_object('review', v_review, 'code', v_code, 'looked', v_looked, 'suggested', v_suggested, 'pictured', v_pictured, 'accepted', v_accepted, 'toApp', v_to_app, 'gone', v_gone, 'waits', v_waits, 'skipped', v_skipped);
end $$;

revoke all on function public.ops_suggestion_filed, public.ops_tutorial_fix_to_app, public.ops_user_issue_notes,
  public.ops_user_issue_notes_waiting, public.ops_agent_choices, public.ops_tutorial_reviewed from public, anon, authenticated;
grant execute on function public.ops_suggestion_filed, public.ops_tutorial_fix_to_app, public.ops_user_issue_notes,
  public.ops_user_issue_notes_waiting, public.ops_agent_choices, public.ops_tutorial_reviewed to service_role;
