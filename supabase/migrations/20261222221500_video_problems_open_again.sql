-- Eight video problems whose fault is still there wait again, and their issues open again (Caleb Koster, 2026-12-22;
-- docs/decisions/2026-12-22-claude-answers-each-waiting-video-problem.md, amended the same day). The first look that
-- could end a problem ended these because their newest film passed the frame check, which is no proof. Only what that
-- look set goes back, and only where nothing changed since. Run again, it changes nothing.
do $$
declare
  v_issue text;
begin
  for v_issue in
    select s.issue from ops.tutorial_suggestions s
    where s.issue in ('LAN-466', 'LAN-472', 'LAN-473', 'LAN-531', 'LAN-534', 'LAN-536', 'LAN-545', 'LAN-547')
      and s.gone_at >= '2026-12-22 21:33:00+00' and s.gone_at < '2026-12-22 21:34:00+00'
    group by s.issue
  loop
    update ops.tutorial_suggestions set gone_at = null, decision = null, decided_at = null,
      fix_state = null, fix_at = null, fix_note = null, issue_closed_at = null
    where issue = v_issue and gone_at >= '2026-12-22 21:33:00+00' and gone_at < '2026-12-22 21:34:00+00';
    if exists (select 1 from ops.issues where number = ops.issue_number(v_issue) and state = 'Live') then
      perform public.ops_issue_update(v_issue, jsonb_build_object('state', 'Backlog'), 'Tutorial films');
      perform public.ops_issue_comment_add(v_issue, 'Tutorial films',
        'Open again. Claude closed this issue because the newest film passed the automatic check. That check missed the fault: it is still there.');
    end if;
  end loop;
end $$;
