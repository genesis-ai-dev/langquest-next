-- Claude chooses the steps for each message an admin sends on a user issue
-- (docs/decisions/2026-12-14-claude-chooses-the-steps-for-each-message.md).
--
-- On 2026-12-14 an admin asked a question on LAN-385's card ("is the delete on another thread?"). The card showed
-- the six stages of a code change, the last one "The pull request opens", for a question that needed only an
-- answer. The stages were the jobs of user-issues.yml, the same for every message. Now the issue manager reads what
-- the message is (a question, a change to make, a fact for the team, or anything else), names it in its own words,
-- and writes the steps it takes. A small process in the fix job (scripts/user-issues-steps.mjs) sends them to the
-- Worker each time they change, and the card shows them live. When Claude's answer finds a change to make that it
-- did not make, it names the change in `offer`, and the card shows "Make this change".
--
-- 1. ops.user_issue_notes gets kind, steps, steps_at and offer.
-- 2. ops_user_issue_note_steps() takes Claude's steps from the run that holds the note (the service role, after
--    apps/web/worker/userIssues.ts checked the run's token).
-- 3. ops_user_issue_notes_done() also keeps the offer.
-- 4. diag.ops_user_issue_notes() also hands kind, steps and offer to the dashboard, and
--    diag.ops_user_issue_note_steps() hands one note's steps to the page's live read (/ops/api/run).

alter table ops.user_issue_notes add column if not exists kind text check (kind is null or length(kind) between 1 and 80);
alter table ops.user_issue_notes add column if not exists steps jsonb check (steps is null or (jsonb_typeof(steps) = 'array' and jsonb_array_length(steps) between 1 and 12));
alter table ops.user_issue_notes add column if not exists steps_at timestamptz;
alter table ops.user_issue_notes add column if not exists offer text check (offer is null or length(offer) between 1 and 300);
comment on column ops.user_issue_notes.kind is
  'What Claude read the message as, in its own words ("a question", "a change to the draft fix"). Never a fixed list.';
comment on column ops.user_issue_notes.steps is
  'The steps Claude chose for the message, each {words, state}; state is waiting, running, done or skipped.';
comment on column ops.user_issue_notes.offer is
  'A change Claude''s answer found and did not make, in one sentence: the card offers "Make this change".';

-- From the fix job, while Claude works: the run's notes on the issue that it took and did not answer yet get the
-- steps. Each step's words are 1 to 120 characters, its state one of four; anything else is refused whole.
create or replace function public.ops_user_issue_note_steps(p jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare
  s jsonb;
  v_rows int;
begin
  if coalesce(p->>'runUrl', '') !~ '^https://github\.com/genesis-ai-dev/langquest-next/actions/runs/[0-9]{1,20}(/attempts/[0-9]{1,5})?$' then
    raise exception 'not a run of this repository' using errcode = '22023';
  end if;
  if coalesce(p->>'issue', '') !~ '^[A-Z]{1,10}-[0-9]{1,7}$' then raise exception 'not an issue' using errcode = '22023'; end if;
  if jsonb_typeof(p->'steps') is distinct from 'array' or jsonb_array_length(p->'steps') not between 1 and 12 then
    raise exception 'steps: 1 to 12' using errcode = '22023';
  end if;
  for s in select value from jsonb_array_elements(p->'steps') loop
    if jsonb_typeof(s->'words') is distinct from 'string' or length(s->>'words') not between 1 and 120
       or coalesce(s->>'state', '') not in ('waiting', 'running', 'done', 'skipped') then
      raise exception 'a step: words of 1 to 120 characters, and a state' using errcode = '22023';
    end if;
  end loop;
  if p ? 'kind' and p->>'kind' is not null and length(p->>'kind') not between 1 and 80 then
    raise exception 'kind: 1 to 80 characters' using errcode = '22023';
  end if;
  update ops.user_issue_notes n set steps = p->'steps', kind = coalesce(nullif(p->>'kind', ''), n.kind), steps_at = now()
  where n.issue = p->>'issue' and n.answered_at is null
    -- The run that took the note: its address, with or without its attempt.
    and split_part(n.run_url, '/attempts/', 1) = split_part(p->>'runUrl', '/attempts/', 1);
  get diagnostics v_rows = row_count;
  return v_rows;
end $$;
revoke all on function public.ops_user_issue_note_steps from public, anon, authenticated;
grant execute on function public.ops_user_issue_note_steps to service_role;

-- What a run did with its notes, as 20261118073000_user_issue_notes.sql made it, and the offer. A run that takes a
-- note clears the steps an earlier run chose for it.
create or replace function public.ops_user_issue_notes_done(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  n jsonb;
  v_taken int := 0;
  v_answered int := 0;
begin
  if coalesce(p->>'runUrl', '') !~ '^https://github\.com/genesis-ai-dev/langquest-next/actions/runs/[0-9]{1,20}(/attempts/[0-9]{1,5})?$' then
    raise exception 'not a run of this repository' using errcode = '22023';
  end if;
  for n in select value from jsonb_array_elements(coalesce(p->'notes', '[]'::jsonb)) loop
    if (n->>'taken')::boolean then
      -- A new run chooses its own steps: the last run's are not this one's.
      update ops.user_issue_notes set tries = tries + 1, taken_at = now(), run_url = p->>'runUrl', kind = null, steps = null, steps_at = null
      where id = (n->>'id')::uuid and answered_at is null;
      if found then v_taken := v_taken + 1; end if;
    else
      update ops.user_issue_notes set answered_at = now(), result = n->>'result', answer = nullif(n->>'answer', ''),
        pr = (n->>'pr')::int, run_url = p->>'runUrl', offer = left(nullif(btrim(coalesce(n->>'offer', '')), ''), 300)
      where id = (n->>'id')::uuid and answered_at is null;
      if found then v_answered := v_answered + 1; end if;
    end if;
  end loop;
  return jsonb_build_object('taken', v_taken, 'answered', v_answered);
end $$;
revoke all on function public.ops_user_issue_notes_done from public, anon, authenticated;
grant execute on function public.ops_user_issue_notes_done to service_role;

-- For the dashboard, as 20261118073000_user_issue_notes.sql made it, with kind, steps and offer.
create or replace function diag.ops_user_issue_notes() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(i.issue, (
    select jsonb_agg(jsonb_build_object('at', x.at, 'text', x.text,
        'state', case when x.answered_at is not null then 'answered'
                      when x.tries >= ops._user_issue_note_tries() and x.taken_at < now() - interval '3 hours' then 'stopped'
                      when x.tries > 0 then 'working' else 'waiting' end,
        'answeredAt', x.answered_at, 'result', x.result, 'answer', x.answer, 'pr', x.pr, 'runUrl', x.run_url,
        'kind', x.kind, 'steps', x.steps, 'offer', x.offer) order by x.at)
    from (select * from ops.user_issue_notes n
          where n.issue = i.issue and n.at > now() - interval '90 days' order by n.at desc limit 5) x)), '{}'::jsonb)
  from (select distinct n.issue from ops.user_issue_notes n where n.at > now() - interval '90 days') i
$$;
revoke all on function diag.ops_user_issue_notes from public;
grant execute on function diag.ops_user_issue_notes to diag_reader;

-- For the page's live read: what Claude read the newest note on the issue sent at about p_since as, and its steps
-- (a note sent from the page has the page's time; the server's is a moment later). Null when there is none.
create or replace function diag.ops_user_issue_note_steps(p_issue text, p_since timestamptz) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('kind', n.kind, 'steps', n.steps, 'at', n.steps_at)
  from ops.user_issue_notes n
  where n.issue = p_issue and n.at between p_since - interval '10 minutes' and p_since + interval '10 minutes'
  order by abs(extract(epoch from n.at - p_since)) limit 1
$$;
revoke all on function diag.ops_user_issue_note_steps from public;
grant execute on function diag.ops_user_issue_note_steps to diag_reader;
