-- Every recommended research item goes to the fix team, also one whose repair needs a choice (action ask)
-- (docs/decisions/2026-12-11-a-team-that-finds-an-issue-fixes-it.md).
--
-- Caleb Koster, 2026-12-11: a team that finds an issue does not only report it. It confirms it, checks the
-- criteria, and fixes it on its own or asks a developer for a review. Before, ops_research_waiting() named only
-- the items with the action fix, so an item with the action ask waited for a developer with no try. Now the fix
-- team takes both: its manager confirms the mistake, and the gate decides whether the fix merges without a
-- person or waits for a developer, as for every other issue.

create or replace function public.ops_research_waiting() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x.issue order by x.first_at), '[]'::jsonb)
  from (select issue, first_at from ops.research_items
        where decision = 'recommend' and action in ('fix', 'ask') and issue is not null and handed_at is null
        order by first_at limit 10) x
$$;
revoke all on function public.ops_research_waiting from public, anon, authenticated;
grant execute on function public.ops_research_waiting to service_role;
