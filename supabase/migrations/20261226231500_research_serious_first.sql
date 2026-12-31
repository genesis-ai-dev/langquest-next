-- The research's issues that wait for the fix team: the most serious first
-- (docs/decisions/2026-12-26-teams-first-and-less-work-for-a-person.md, point 2).
--
-- Before, ops_research_waiting() named the 10 oldest, and only those reach the order of the fix team
-- (ops_user_issue_order). On 2026-12-26 more than 40 waited, so LAN-611, of high severity, stood behind 10 older
-- ones of low and medium severity and the order never saw it. Now the serious ones come first, then the oldest,
-- and 30 reach the order. An item with no severity comes after medium: nobody judged it yet. Reads only.

create or replace function public.ops_research_waiting() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x.issue order by x.rank, x.first_at), '[]'::jsonb)
  from (select r.issue, r.first_at,
          case when r.severity = 'critical' then 0 when r.severity = 'high' then 1 when r.severity = 'medium' then 2
            when r.severity is null then 3 else 4 end as rank
        from ops.research_items r
        where r.decision = 'recommend' and r.action in ('fix', 'ask') and r.issue is not null and r.handed_at is null
        order by rank, r.first_at limit 30) x
$$;
revoke all on function public.ops_research_waiting from public, anon, authenticated;
grant execute on function public.ops_research_waiting to service_role;
