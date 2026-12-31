-- An issue whose fix ships, or whose fix waits for its proof, is in work: no agent takes it. The rule of the dashboard
-- (server/issueWay.ts) says that nobody has to act on it, but the order of the fix team still had it, so a second fix
-- could start for a problem that a merge had just repaired. A failed deploy (Outage) puts it back in the order.
-- Only the view changes; no data changes.
create or replace view ops.issues_open with (security_invoker = true) as
  select i.number, i.issue, i.title, i.state, i.state_type, i.priority, i.assignee, i.created_at, i.updated_at,
    -- A developer works on it, or its fix is merged: Claude leaves it alone.
    i.state in ('In Progress', 'In Review', 'Deploying', 'Verifying') as in_work
  from ops.issues i where not i.trashed and not ops.issue_closed(i.state, i.state_type);
revoke all on ops.issues_open from public, anon, authenticated, claude_reader, agent_reader;
