-- The issues leave Linear (docs/issues-plan.md, step 4: the switch). Since 2026-12-22 every issue lives in
-- ops.issues and its page is the ops dashboard's Issues page, https://app.langquest.org/ops-dashboard#g/issues/LAN-12.
-- Linear's addresses stop working when the team leaves Linear, so:
--
-- 1. The three tables that keep an issue's address take the page's address. A Linear address stays allowed for a
--    run that started before the switch and sends one late; the watch's next look writes the page instead.
-- 2. Every Linear address they keep becomes its issue's page (111 user issues, 75 tutorial suggestions and
--    98 research items on 2026-12-22). Each row names its issue (LAN-12), so nothing is guessed.

alter table ops.user_issues drop constraint if exists user_issues_issue_url_check;
alter table ops.user_issues add constraint user_issues_issue_url_check check (issue_url is null
  or issue_url ~ '^https://app\.langquest\.org/ops-dashboard#g/issues/LAN-[1-9][0-9]{0,8}$' or issue_url ~ '^https://linear\.app/');

alter table ops.tutorial_suggestions drop constraint if exists tutorial_suggestions_issue_url_check;
alter table ops.tutorial_suggestions add constraint tutorial_suggestions_issue_url_check check (issue_url is null
  or issue_url ~ '^https://app\.langquest\.org/ops-dashboard#g/issues/LAN-[1-9][0-9]{0,8}$' or issue_url ~ '^https://linear\.app/');

alter table ops.research_items drop constraint if exists research_items_issue_url_check;
alter table ops.research_items add constraint research_items_issue_url_check check (issue_url is null
  or issue_url ~ '^https://app\.langquest\.org/ops-dashboard#g/issues/LAN-[1-9][0-9]{0,8}$'
  or (issue_url ~ '^https://linear\.app/[A-Za-z0-9/_.-]+$' and length(issue_url) <= 320));

update ops.user_issues set issue_url = 'https://app.langquest.org/ops-dashboard#g/issues/' || issue
 where issue_url ~ '^https://linear\.app/' and issue ~ '^LAN-[1-9][0-9]{0,8}$';
update ops.tutorial_suggestions set issue_url = 'https://app.langquest.org/ops-dashboard#g/issues/' || issue
 where issue_url ~ '^https://linear\.app/' and issue ~ '^LAN-[1-9][0-9]{0,8}$';
update ops.research_items set issue_url = 'https://app.langquest.org/ops-dashboard#g/issues/' || issue
 where issue_url ~ '^https://linear\.app/' and issue ~ '^LAN-[1-9][0-9]{0,8}$';

-- 3. A staff member files, comments on and changes issues on the Issues page (apps/web/worker/opsActions.ts kinds
--    issue-new, issue-comment and issue-change). The app Worker checks the person (a Global Viewer on an aal2 session)
--    and calls this door with the service role; the door writes the person's own name, from their profile, as the
--    issue's maker, the comment's author or the change's actor. Answers what the door it calls answers.
create or replace function public.ops_issue_by_staff(p_by uuid, p_op text, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_name text;
begin
  select coalesce(nullif(btrim(pr.display_name), ''), 'An admin') into v_name from public.profiles pr where pr.id = p_by::text;
  v_name := coalesce(v_name, 'An admin');
  if p_op = 'new' then
    return public.ops_issue_new(jsonb_strip_nulls(jsonb_build_object(
      'title', p->>'title', 'description', p->>'description', 'state', p->>'state', 'priority', p->'priority',
      'assignee', p->>'assignee', 'labels', p->'labels', 'parent', p->>'parent', 'creator', v_name)));
  elsif p_op = 'comment' then
    return to_jsonb(public.ops_issue_comment_add(p->>'issue', v_name, p->>'body'));
  elsif p_op = 'change' then
    return public.ops_issue_update(p->>'issue', p - 'issue', v_name);
  end if;
  raise exception 'no such op %', p_op using errcode = '22023';
end $$;
revoke all on function public.ops_issue_by_staff(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.ops_issue_by_staff(uuid, text, jsonb) to service_role;

-- The dashboard's new actions, in its log (ops.actions). Other branches change this list too, so this adds the names
-- to the list that is there (as 20261221170000_report_marks.sql does).
do $$
declare
  v_def text;
  v_names text[];
begin
  select pg_get_constraintdef(c.oid) into v_def
  from pg_constraint c where c.conrelid = 'ops.actions'::regclass and c.conname = 'actions_action_check';
  if v_def is null then raise exception 'ops.actions has no actions_action_check to add to'; end if;
  if v_def ~ '''\{' then
    v_names := string_to_array(substring(v_def from '''\{([^}]*)\}'''), ',');
  else
    select array_agg(m[1]) into v_names from regexp_matches(v_def, '''([a-z_]+)''', 'g') m;
  end if;
  if coalesce(array_length(v_names, 1), 0) < 10 then raise exception 'read only % names from %', coalesce(array_length(v_names, 1), 0), v_def; end if;
  v_names := array(select distinct x from unnest(v_names || array['issue_change', 'issue_comment', 'issue_new']) x order by x);
  alter table ops.actions drop constraint if exists actions_action_check;
  execute format('alter table ops.actions add constraint actions_action_check check (action = any (%L::text[]))', v_names);
end $$;
