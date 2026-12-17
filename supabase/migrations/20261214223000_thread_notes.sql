-- A developer's Claude thread tells the fix team what to do with an issue, as an admin does from its card
-- (docs/decisions/2026-12-14-a-claude-thread-steers-the-fix-team.md).
--
-- On 2026-12-14 Caleb told the dashboard's Claude to make LAN-385's recommended fix, and asked a Claude thread to
-- watch the fix team's work and steer it when it falls short. A thread cannot sign in to the ops dashboard
-- (Global Viewer and an authenticator), so it could read the run but not answer it. Now a thread dispatches
-- user-issues.yml with an issue and its words; the watch job sends them to the Worker with its OIDC token, and the
-- Worker keeps them as a note of the GitHub login that dispatched the run. The fix team takes it as it takes an
-- admin's, and the card shows that a Claude thread wrote it.
--
-- 1. ops.user_issue_notes: `by` may be null, and `thread` holds the GitHub login of a thread's note.
-- 2. ops_user_issue_instruct_thread() keeps one, with the same checks as an admin's.
-- 3. ops_user_issue_notes() (the run) and diag.ops_user_issue_notes() (the dashboard) hand over `thread`.

alter table ops.user_issue_notes alter column by drop not null;
alter table ops.user_issue_notes add column if not exists thread text
  check (thread is null or thread ~ '^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$');
alter table ops.user_issue_notes drop constraint if exists user_issue_notes_who;
alter table ops.user_issue_notes add constraint user_issue_notes_who check ((by is null) <> (thread is null));
comment on column ops.user_issue_notes.thread is
  'The GitHub login that dispatched user-issues.yml with this note from a Claude thread; null for an admin''s note from the dashboard (then `by` names the admin).';

-- From the watch job of a run a thread dispatched (apps/web/worker/userIssues.ts checked its token and its event).
-- As ops_user_issue_instruct: an issue the watch knows, and at most 3 waiting.
create or replace function public.ops_user_issue_instruct_thread(p_issue text, p_text text, p_login text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if coalesce(p_issue, '') !~ '^[A-Z]{1,10}-[0-9]{1,7}$' then raise exception 'not an issue' using errcode = '22023'; end if;
  if coalesce(p_login, '') !~ '^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$' then raise exception 'not a GitHub login' using errcode = '22023'; end if;
  if length(btrim(coalesce(p_text, ''))) not between 1 and 2000 then raise exception 'text: 1 to 2000 characters' using errcode = '22023'; end if;
  if not exists (select 1 from ops.user_issues u where u.issue = p_issue and u.verdict in ('filed', 'known', 'fixed'))
     and not exists (select 1 from ops.research_items r where r.issue = p_issue and r.decision = 'recommend') then
    return 'not_found';
  end if;
  if (select count(*) from ops.user_issue_notes n
      where n.issue = p_issue and n.answered_at is null and n.tries < ops._user_issue_note_tries()) >= 3 then
    return 'full';
  end if;
  insert into ops.user_issue_notes (issue, text, by, thread) values (p_issue, btrim(p_text), null, p_login) returning id into v_id;
  return v_id::text;
end $$;
revoke all on function public.ops_user_issue_instruct_thread from public, anon, authenticated;
grant execute on function public.ops_user_issue_instruct_thread to service_role;

-- For the run, as 20261121223000_tutorial_fix_in_app.sql made it, and `thread`.
create or replace function public.ops_user_issue_notes(p_issue text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'waiting', coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'at', n.at, 'text', n.text, 'go', n.go, 'thread', n.thread) order by n.at)
      from ops.user_issue_notes n
      where n.issue = p_issue and n.answered_at is null and n.tries <= ops._user_issue_note_tries()), '[]'::jsonb),
    'before', coalesce((select jsonb_agg(jsonb_build_object('at', b.at, 'text', b.text, 'result', b.result, 'answer', b.answer, 'go', b.go, 'thread', b.thread) order by b.at)
      from (select * from ops.user_issue_notes n where n.issue = p_issue and n.answered_at is not null order by n.at desc limit 5) b), '[]'::jsonb),
    'askFirst', exists (select 1 from ops.tutorial_suggestions s where s.issue = p_issue and s.app_asked_at is not null and s.app_ask_first))
$$;
revoke all on function public.ops_user_issue_notes from public, anon, authenticated;
grant execute on function public.ops_user_issue_notes to service_role;

-- For the dashboard, as 20261214180000_user_issue_note_steps.sql made it, and `thread`.
create or replace function diag.ops_user_issue_notes() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(i.issue, (
    select jsonb_agg(jsonb_build_object('at', x.at, 'text', x.text,
        'state', case when x.answered_at is not null then 'answered'
                      when x.tries >= ops._user_issue_note_tries() and x.taken_at < now() - interval '3 hours' then 'stopped'
                      when x.tries > 0 then 'working' else 'waiting' end,
        'answeredAt', x.answered_at, 'result', x.result, 'answer', x.answer, 'pr', x.pr, 'runUrl', x.run_url,
        'kind', x.kind, 'steps', x.steps, 'offer', x.offer, 'thread', x.thread) order by x.at)
    from (select * from ops.user_issue_notes n
          where n.issue = i.issue and n.at > now() - interval '90 days' order by n.at desc limit 5) x)), '{}'::jsonb)
  from (select distinct n.issue from ops.user_issue_notes n where n.at > now() - interval '90 days') i
$$;
revoke all on function diag.ops_user_issue_notes from public;
grant execute on function diag.ops_user_issue_notes to diag_reader;
