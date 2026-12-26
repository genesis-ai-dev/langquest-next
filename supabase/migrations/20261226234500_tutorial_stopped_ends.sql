-- An answer on the card of a change Claude could not make ends the problem
-- (docs/decisions/2026-12-26-a-video-card-asks-its-question-first.md):
-- - "Keep the video as it is": ops_suggestion_decide takes `rejected` for an accepted change that stopped, which
--   ends as `unneeded`. Before, only a suggestion with no answer yet could be rejected, so the card stayed.
-- - An instruction sent from the card names the change it answers (`answers`). When the instruction's change merges,
--   or needs none, the stopped change ends too. Before, it came back once the instruction was 30 days old.
-- Adds one column, one trigger and one function. An admin's answer from before this migration counts too: a stopped
-- change ends when an instruction sent after it ended with nothing to change (one row in production on 2026-12-26).

alter table ops.tutorial_suggestions add column if not exists answers uuid references ops.tutorial_suggestions (id) on delete set null;
create index if not exists tutorial_suggestions_answers on ops.tutorial_suggestions (answers) where answers is not null;

-- The instruction `p_id` answers the stopped change `p_answers`, of the same video.
create or replace function public.ops_tutorial_instruct_answers(p_id uuid, p_answers uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update ops.tutorial_suggestions s set answers = o.id
  from ops.tutorial_suggestions o
  where s.id = p_id and s.kind = 'instruction' and s.answers is null
    and o.id = p_answers and o.id <> s.id and o.tutorial = s.tutorial and o.fix_state = 'failed';
  return found;
end $$;
revoke all on function public.ops_tutorial_instruct_answers from public, anon, authenticated;
grant execute on function public.ops_tutorial_instruct_answers to service_role;

-- The end of an instruction ends the stopped change it answers; one that answers another ends that one in turn. A
-- merged change mended the problem (`gone_at`: its issue closes as done, with the note as the reason).
create or replace function ops.tutorial_answer_ends() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update ops.tutorial_suggestions o set fix_state = 'unneeded', fix_at = now(), waits_at = null, waits_why = null,
    gone_at = case when new.fix_state = 'merged' or new.gone_at is not null then now() else o.gone_at end,
    fix_note = case when new.fix_state = 'merged' then 'An admin told Claude what to change' || coalesce(', and pull request ' || new.fix_pr || ' made the change.', '. The change is merged.')
      else new.fix_note end
  where o.id = new.answers and o.decision = 'accepted' and o.fix_state = 'failed' and o.app_asked_at is null;
  return null;
end $$;
revoke all on function ops.tutorial_answer_ends from public;
drop trigger if exists tutorial_answer_ends on ops.tutorial_suggestions;
create trigger tutorial_answer_ends after update of fix_state on ops.tutorial_suggestions
  for each row when (new.answers is not null and new.fix_state in ('merged', 'unneeded') and new.fix_state is distinct from old.fix_state)
  execute function ops.tutorial_answer_ends();

-- As in 20261216011500_tutorial_problems.sql, and: `rejected` on an accepted change that stopped, with no fix in the
-- app asked for, ends it and its stopped repeats as `unneeded`.
create or replace function public.ops_suggestion_decide(p_id uuid, p_decision text, p_detail text, p_reason text, p_by uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s ops.tutorial_suggestions;
  v_edit boolean;
begin
  if p_decision not in ('accepted', 'rejected', 'edited') then raise exception 'not a decision' using errcode = '22023'; end if;
  select * into s from ops.tutorial_suggestions where id = p_id for update;
  if not found then return jsonb_build_object('result', 'not_found'); end if;
  if p_decision = 'rejected' and s.decision = 'accepted' and s.fix_state = 'failed' and s.fixed_at is null and s.app_asked_at is null then
    update ops.tutorial_suggestions set fix_state = 'unneeded', fix_at = now(), waits_at = null, waits_why = null,
      fix_note = left('An admin ended this change. ' || coalesce(nullif(p_reason, ''), 'Keep the video as it is.'), 1000)
    where (id = p_id or problem = p_id) and decision = 'accepted' and fix_state = 'failed' and fixed_at is null and app_asked_at is null;
    update ops.tutorial_suggestions set decision = 'rejected', decided_at = now(), decided_by = p_by, reason = nullif(p_reason, '')
    where problem = p_id and decision is null;
    return jsonb_build_object('result', 'rejected', 'kind', s.kind, 'issue', s.issue);
  end if;
  if s.decision is not null then return jsonb_build_object('result', 'decided', 'kind', s.kind); end if;
  v_edit := p_detail is not null and p_detail <> s.detail;
  if p_decision = 'edited' and p_detail is null then raise exception 'no detail' using errcode = '22023'; end if;
  update ops.tutorial_suggestions set
    detail = coalesce(p_detail, detail),
    edited_at = case when v_edit then now() else edited_at end,
    edited_by = case when v_edit then p_by else edited_by end,
    decision = case when p_decision = 'edited' then null else p_decision end,
    decided_at = case when p_decision = 'edited' then null else now() end,
    decided_by = case when p_decision = 'edited' then null else p_by end,
    reason = case when p_decision = 'edited' then reason else nullif(p_reason, '') end
  where id = p_id;
  if p_decision <> 'edited' then
    update ops.tutorial_suggestions set decision = p_decision, decided_at = now(), decided_by = p_by, reason = nullif(p_reason, '')
    where problem = p_id and decision is null;
  end if;
  return jsonb_build_object('result', p_decision, 'kind', s.kind, 'issue', s.issue);
end $$;
revoke all on function public.ops_suggestion_decide from public, anon, authenticated;
grant execute on function public.ops_suggestion_decide to service_role;

-- The answers given before there was an `answers`: the admin said to keep the video, and Claude noted it.
with told as (
  update ops.tutorial_suggestions i set answers = o.id
  from ops.tutorial_suggestions o
  where i.kind = 'instruction' and i.fix_state = 'unneeded' and i.answers is null
    and o.id <> i.id and o.tutorial = i.tutorial and coalesce(o.language, 'en') = coalesce(i.language, 'en') and i.made_at > o.fix_at
    and o.decision = 'accepted' and o.fix_state = 'failed' and o.fixed_at is null and o.app_asked_at is null
  returning o.id, i.fix_note
)
update ops.tutorial_suggestions o set fix_state = 'unneeded', fix_at = now(), waits_at = null, waits_why = null, fix_note = told.fix_note
from told where o.id = told.id;
