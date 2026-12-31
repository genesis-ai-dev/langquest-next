-- The dashboard's numbers come from the issues (migration *_dashboard_numbers.sql,
-- docs/decisions/2026-12-31-the-dashboard-checks-its-own-numbers.md): Research says the state of each item's issue and
-- lists every open one, User issues lists what it counts, the phone notifications say what arrived, and the check
-- finds a fact that does not agree. Rolled back.
begin;
delete from ops.research_items;
delete from ops.user_issues;
delete from diag.job_runs where job = 'push_delivery';
create temp table made (n int);
insert into made select coalesce(max(i.number), 0) from ops.issues i;
grant select on made to diag_reader;
-- 1 to 200: closed, one day old. 201: open, with an old find. 202: open, the newest. 203: canceled. 204: a duplicate.
insert into ops.issues (number, title, state, state_type, created_at, updated_at, completed_at, canceled_at)
  select m.n + k, 'N ' || k, case when k <= 200 then 'Live' when k <= 202 then 'Backlog' when k = 203 then 'Canceled' else 'Duplicate' end,
    case when k <= 200 then 'completed' when k <= 202 then 'backlog' when k = 203 then 'canceled' else 'duplicate' end,
    now() - interval '100 days', now() - interval '1 day', case when k <= 200 then now() - interval '1 day' end, case when k > 202 then now() - interval '1 day' end
  from made m, generate_series(1, 204) k;
insert into ops.research_items (tag, title, found, why, decision, action, issue, issue_url, first_at, at)
  select 'numbers-' || k, 'N ' || k, 'file.ts:1', 'A reviewer loses a check.', 'recommend', 'ask', 'LAN-' || m.n + k, 'https://linear.app/x',
    case when k = 201 then now() - interval '95 days' when k >= 202 then now() else now() - make_interval(hours => k) end,
    case when k = 201 then now() - interval '95 days' else now() end
  from made m, generate_series(1, 204) k;
insert into ops.user_issues (key, verdict, issue, issue_url, title, issue_state, closed_at, fixed_at)
  select 'error:numbers-' || k, case when k <= 200 then 'fixed' else 'filed' end, 'LAN-' || m.n + k, 'https://linear.app/x', 'N ' || k, case when k <= 200 then 'Live' else 'Backlog' end,
    case when k <= 200 then now() - interval '1 day' end, case when k <= 200 then now() - interval '1 day' end
  from made m, generate_series(1, 202) k;
-- A week when every notification that went failed at its receipt, with runs that had nothing to send around it.
insert into diag.job_runs (job, started_at, ms, outcome, n) values
  ('push_delivery', now() - interval '20 days', 1, 'ok', '{"sent": 60, "receipts": 0}'),
  ('push_delivery', now() - interval '19 days', 1, 'partial', '{"sent": 54, "receipts": 60, "receiptErrors": 60}'),
  ('push_delivery', now() - interval '18 days', 1, 'partial', '{"sent": 0, "receipts": 54, "receiptErrors": 54}'),
  ('push_delivery', now() - interval '1 day', 1, 'ok', '{"sent": 0, "receipts": 0}');

set local role diag_reader;
do $$
declare v jsonb := diag.ops_research(); n int := (select m.n from made m); x jsonb;
begin
  -- The newest 150 (202, 203, 204 and 147 closed ones) and the old open one.
  assert jsonb_array_length(v->'items') = 151, 'every open item and the newest 150: ' || jsonb_array_length(v->'items');
  assert (v->>'open')::int = 2 and (select count(*) from jsonb_array_elements(v->'items') e where e->>'stands' = 'open') = 2, 'both open items are listed, one 95 days old';
  assert v->'unlisted' = '{"fixed": 53, "dropped": 0, "watch": 0, "reject": 0}'::jsonb, 'the closed ones past the list are counted: ' || (v->>'unlisted');
  assert (v->>'fixedMonth')::int = 200 and (v->>'recommended')::int = 203, 'the counts are of them all: ' || (v - 'items' - 'reports')::text;
  select e into x from jsonb_array_elements(v->'items') e where e->>'tag' = 'numbers-1';
  assert x->>'stands' = 'fixed' and x->>'state' = 'Live' and x->>'closedAt' is not null, 'a closed item says so: ' || x::text;
  assert (select count(*) from jsonb_array_elements(v->'items') e where e->>'stands' = 'dropped') = 2, 'canceled and duplicate are closed with no fix';

  v := diag.ops_user_issues();
  assert jsonb_array_length(v->'issues') = 202 and (v->>'closed')::int = 200 and (v->>'open')::int = 2, 'the list holds what the counts say';

  v := diag.ops_push()->'sends';
  assert (v->>'failedSince')::int = 114 and v->>'lastArrivedAt' is null and (v->>'lastSentAt')::timestamptz < (v->>'lastFailedAt')::timestamptz, 'all 114 failed, and none went after: ' || v::text;

  assert diag.ops_number_faults() = '[]'::jsonb, 'the numbers agree: ' || diag.ops_number_faults()::text;
end $$;
reset role;

-- One arrived: what failed before it no longer counts. And two issues whose state the watch did not read again.
insert into diag.job_runs (job, started_at, ms, outcome, n) values ('push_delivery', now() - interval '1 hour', 1, 'partial', '{"sent": 1, "receipts": 3, "receiptErrors": 1}');
-- The list's trigger keeps each row as its issue is (server/oneIssueListSmoke.sql), so it is off for this one: the check
-- finds a row that says another thing, whatever made it so.
alter table ops.user_issues disable trigger user_issue_as_listed;
update ops.user_issues set verdict = 'filed', closed_at = null, fixed_at = null where key in ('error:numbers-7', 'error:numbers-8');
alter table ops.user_issues enable trigger user_issue_as_listed;
update ops.issues set updated_at = now() where number = (select n + 8 from made);
set local role diag_reader;
do $$
declare v jsonb := diag.ops_push()->'sends'; n int := (select m.n from made m);
begin
  assert (v->>'failedSince')::int = 0 and v->>'lastArrivedAt' is not null, 'one arrived: ' || v::text;
  -- 8 changed just now: the watch has not read it yet, which is no fault.
  assert diag.ops_number_faults() = jsonb_build_array(jsonb_build_object('rule', 'user-issue-state', 'n', 1, 'issues', jsonb_build_array('LAN-' || n + 7))), 'the stale state is found: ' || diag.ops_number_faults()::text;
end $$;
reset role;

do $$ begin
  assert not has_function_privilege('authenticated', 'diag.ops_number_faults()', 'execute') and not has_function_privilege('anon', 'diag.ops_number_faults()', 'execute')
    and not has_function_privilege('authenticated', 'diag.ops_research()', 'execute') and not has_function_privilege('authenticated', 'diag.ops_push()', 'execute')
    and not has_function_privilege('authenticated', 'diag._count(jsonb, text)', 'execute'), 'only the dashboard reads them';
end $$;
rollback;
