-- The dashboard lists only the steps Claude chose after it read a message
-- (docs/decisions/2026-12-26-a-list-of-next-steps-holds-only-claudes-own.md).
--
-- On 2026-12-26 an admin wrote on a tutorial video "Keep it as is for now. Close the issue." The card then listed
-- "Claude changes the video" and "The tests and a test film check the change, then it merges": the same three steps
-- for every message. A question on a card or a page had fixed steps too. The messages on a user issue have had
-- Claude's own steps since 20261214180000_user_issue_note_steps.sql. Now the other two have them:
--
-- 1. ops.steps_ok() says whether a list of steps has the shape the dashboard draws.
-- 2. ops.tutorial_suggestions gets plan_kind, plan_steps and plan_run. ops_tutorial_fix_steps() takes them from the
--    run that makes the change, and ops.tutorial_suggestion_json() hands them on in `fix` while that run has it.
-- 3. ops.card_questions gets kind, steps and steps_at. ops_card_question_steps() takes them from the run that answers,
--    ops_card_questions_done() clears them when a new run takes the question, and diag.ops_card_question_steps()
--    hands them to the page's live read (/ops/api/run).

-- 1 to 12 steps, each with words of 1 to 120 characters and a state.
create or replace function ops.steps_ok(p jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p) is distinct from 'array' then false
    else jsonb_array_length(p) between 1 and 12 and not exists (select 1 from jsonb_array_elements(p) s
      where jsonb_typeof(s) is distinct from 'object' or jsonb_typeof(s->'words') is distinct from 'string'
        or length(s->>'words') not between 1 and 120
        or coalesce(s->>'state', '') not in ('waiting', 'running', 'done', 'skipped')) end
$$;
revoke all on function ops.steps_ok from public;

alter table ops.tutorial_suggestions
  add column if not exists plan_kind text,
  add column if not exists plan_steps jsonb,
  add column if not exists plan_run text;
alter table ops.tutorial_suggestions drop constraint if exists tutorial_suggestions_plan_check;
alter table ops.tutorial_suggestions add constraint tutorial_suggestions_plan_check check (
  (plan_steps is null) = (plan_run is null) and (plan_steps is null or jsonb_typeof(plan_steps) = 'array')
  and (plan_kind is null or length(plan_kind) between 1 and 80));
comment on column ops.tutorial_suggestions.plan_kind is
  'What Claude read an admin''s instruction as, in its own words ("a request to keep the video as it is"). Never a fixed list.';
comment on column ops.tutorial_suggestions.plan_steps is
  'The steps Claude chose for it before it began, each {words, state}. They belong to the run plan_run.';

-- From the run that makes the change, before it begins: 'ok', or 'refused' when that run does not have the change.
create or replace function public.ops_tutorial_fix_steps(p_id uuid, p_run text, p_kind text, p_steps jsonb) returns text
language plpgsql security definer set search_path = '' as $$
begin
  if not ops.steps_ok(p_steps) then raise exception 'steps: 1 to 12, each with words of 1 to 120 characters and a state' using errcode = '22023'; end if;
  if length(coalesce(p_kind, '')) > 80 then raise exception 'kind: at most 80 characters' using errcode = '22023'; end if;
  update ops.tutorial_suggestions s set plan_kind = nullif(btrim(p_kind), ''), plan_steps = p_steps, plan_run = s.fix_run
  -- The run that has it: its address, with or without its attempt.
  where s.id = p_id and s.fix_state = 'working' and split_part(s.fix_run, '/attempts/', 1) = split_part(p_run, '/attempts/', 1);
  return case when found then 'ok' else 'refused' end;
end $$;
revoke all on function public.ops_tutorial_fix_steps from public, anon, authenticated;
grant execute on function public.ops_tutorial_fix_steps to service_role;

-- As in 20261223130000_tutorial_mended_and_seen.sql, and `kind` and `steps` in `fix`, only from the run that has it now.
create or replace function ops.tutorial_suggestion_json(s ops.tutorial_suggestions) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', s.id, 'kind', s.kind, 'tutorial', s.tutorial, 'language', s.language, 'title', s.title, 'detail', s.detail,
    'madeAt', s.made_at, 'editedAt', s.edited_at, 'decision', s.decision, 'decidedAt', s.decided_at, 'reason', s.reason, 'clear', s.clear,
    'issue', s.issue, 'issueUrl', s.issue_url, 'problem', s.problem,
    'fix', case when s.fix_state is null then null else jsonb_build_object('state', s.fix_state, 'pr', s.fix_pr, 'at', s.fix_at,
      'run', s.fix_run, 'note', s.fix_note, 'tries', s.fix_tries, 'again', s.fix_again_at)
      || case when split_part(s.plan_run, '/attempts/', 1) = split_part(s.fix_run, '/attempts/', 1)
           then jsonb_build_object('kind', s.plan_kind, 'steps', s.plan_steps) else '{}'::jsonb end end,
    'gone', case when s.gone_at is null then null else jsonb_build_object('at', s.gone_at, 'why', s.fix_note) end,
    'waits', case when s.waits_why is null or (s.decision is not null and s.fix_state is distinct from 'failed') then null else jsonb_build_object('at', s.waits_at, 'why', s.waits_why) end,
    'mended', case when s.decision is not null or s.mended_at is null then null else jsonb_build_object('at', s.mended_at, 'sha', s.mended_sha) end,
    'seenIn', s.seen_in,
    'app', ops.tutorial_app_json(s),
    'fixedBy', ops.tutorial_fixed_json(s),
    'pictures', s.pictures, 'after', s.after_pictures,
    'inputs', coalesce((select jsonb_agg(ops.tutorial_input_json(i) order by i.at)
      from ops.tutorial_suggestion_inputs l join ops.tutorial_inputs i on i.id = l.input where l.suggestion = s.id), '[]'::jsonb))
$$;
revoke all on function ops.tutorial_suggestion_json from public;

alter table ops.card_questions
  add column if not exists kind text check (kind is null or length(kind) between 1 and 80),
  add column if not exists steps jsonb check (steps is null or jsonb_typeof(steps) = 'array'),
  add column if not exists steps_at timestamptz;
comment on column ops.card_questions.kind is 'What Claude read the question as, in its own words. Never a fixed list.';
comment on column ops.card_questions.steps is 'The steps Claude chose for the question, each {words, state}; state is waiting, running, done or skipped.';

-- From the run that answers, while Claude works: how many of its questions took their steps.
create or replace function public.ops_card_question_steps(p jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare
  q jsonb;
  v_kept int := 0;
begin
  if coalesce(p->>'runUrl', '') !~ '^https://github\.com/genesis-ai-dev/langquest-next/actions/runs/[0-9]{1,20}(/attempts/[0-9]{1,5})?$' then
    raise exception 'not a run of this repository' using errcode = '22023';
  end if;
  for q in select value from jsonb_array_elements(coalesce(p->'steps', '[]'::jsonb)) loop
    if not ops.steps_ok(q->'steps') then raise exception 'steps: 1 to 12, each with words of 1 to 120 characters and a state' using errcode = '22023'; end if;
    if length(coalesce(q->>'kind', '')) > 80 then raise exception 'kind: at most 80 characters' using errcode = '22023'; end if;
    update ops.card_questions c set kind = coalesce(nullif(btrim(q->>'kind'), ''), c.kind), steps = q->'steps', steps_at = now()
    where c.id = (q->>'id')::uuid and c.answered_at is null
      and split_part(c.run_url, '/attempts/', 1) = split_part(p->>'runUrl', '/attempts/', 1);
    if found then v_kept := v_kept + 1; end if;
  end loop;
  return v_kept;
end $$;
revoke all on function public.ops_card_question_steps from public, anon, authenticated;
grant execute on function public.ops_card_question_steps to service_role;

-- As in 20261123233000_ops_card_questions.sql; a run that takes a question clears the steps an earlier run chose for it.
create or replace function public.ops_card_questions_done(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  n jsonb;
  v_taken int := 0;
  v_answered int := 0;
begin
  if coalesce(p->>'runUrl', '') !~ '^https://github\.com/genesis-ai-dev/langquest-next/actions/runs/[0-9]{1,20}(/attempts/[0-9]{1,5})?$' then
    raise exception 'not a run of this repository' using errcode = '22023';
  end if;
  for n in select value from jsonb_array_elements(coalesce(p->'questions', '[]'::jsonb)) loop
    if (n->>'taken')::boolean then
      update ops.card_questions set tries = tries + 1, taken_at = now(), run_url = p->>'runUrl', kind = null, steps = null, steps_at = null
      where id = (n->>'id')::uuid and answered_at is null;
      if found then v_taken := v_taken + 1; end if;
    else
      update ops.card_questions set answered_at = now(), result = n->>'result', answer = nullif(n->>'answer', ''), run_url = p->>'runUrl'
      where id = (n->>'id')::uuid and answered_at is null;
      if found then v_answered := v_answered + 1; end if;
    end if;
  end loop;
  return jsonb_build_object('taken', v_taken, 'answered', v_answered);
end $$;
revoke all on function public.ops_card_questions_done from public, anon, authenticated;
grant execute on function public.ops_card_questions_done to service_role;

-- For the page's live read, as diag.ops_user_issue_note_steps: the question on the card sent at about p_since.
create or replace function diag.ops_card_question_steps(p_card text, p_since timestamptz) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('kind', q.kind, 'steps', q.steps, 'at', q.steps_at)
  from ops.card_questions q
  where q.card = p_card and q.at between p_since - interval '10 minutes' and p_since + interval '10 minutes'
  order by abs(extract(epoch from q.at - p_since)) limit 1
$$;
revoke all on function diag.ops_card_question_steps from public;
grant execute on function diag.ops_card_question_steps to diag_reader;
