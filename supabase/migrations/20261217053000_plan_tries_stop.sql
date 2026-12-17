-- Three tries to prove a cause, then Claude stops until a new fact
-- (docs/decisions/2026-12-17-prove-once-before-the-merge.md).
--
-- Caleb Koster, 2026-12-17, on the card "After 3 failed fix jobs on one issue, what should happen?": "Stop; try
-- again on new facts". The exact token counts of 2026-12-16 showed issues handed to the fix team again and again
-- with no new fact (LAN-295: 7 jobs); each job read the whole conversation at each turn.
--
-- 1. ops._user_issue_plan_tries() is the limit: 3 (scripts/agent-team.mjs PLAN_TRIES).
-- 2. ops_user_issue_tried() counts a hand-back as a try only when no admin's instruction on the issue was taken
--    in the same run: a try a person asked for is not one of the three. At the limit the plan stops: next_at is
--    'infinity', so ops_user_issue_plans_due() never hands it back on a timer. The failure coming back
--    (ops_user_issue_order's `back`), an instruction, or a merge that may change it (3.) still start a try.
-- 3. ops_merge_checks_done(): a merge check that found a merge did not fix an item ("still" or "not") hands a
--    stopped plan back once: the code around it changed, a new fact. A check held while the item's fix waits for
--    its merge (`held`) counts no try, so the rule of three tries of a check is not spent on waiting.
-- 4. ops_user_issue_plans_done() keeps a stopped plan stopped: the run's own plan no longer sets its time.
-- 5. The plans already at the limit stop now.

create or replace function ops._user_issue_plan_tries() returns int
language sql immutable set search_path = '' as $$ select 3 $$;

create or replace function public.ops_user_issue_tried(p jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_kept int := 0;
begin
  if coalesce(p->>'runUrl', '') !~ '^https://github\.com/genesis-ai-dev/langquest-next/actions/runs/[0-9]{1,20}(/attempts/[0-9]{1,5})?$' then
    raise exception 'not a run of this repository' using errcode = '22023';
  end if;
  delete from ops.user_issue_tries where handed_at < now() - interval '365 days';
  insert into ops.user_issue_tries (issue, handed_at, run_url)
  select distinct value, now(), p->>'runUrl' from jsonb_array_elements_text(coalesce(p->'tried', '[]'::jsonb))
  where value ~ '^[A-Z]{1,10}-[0-9]{1,7}$'
  on conflict (issue) do update set handed_at = excluded.handed_at, run_url = excluded.run_url;
  get diagnostics v_kept = row_count;
  -- 2 hours between tries; the try at the limit stops the timer.
  update ops.user_issue_plans pl
  set tries = least(pl.tries + 1, 1000),
      next_at = case when pl.tries + 1 >= ops._user_issue_plan_tries() then 'infinity'::timestamptz
                     else greatest(pl.next_at, now() + interval '2 hours') end
  where pl.issue in (select value from jsonb_array_elements_text(coalesce(p->'tried', '[]'::jsonb)))
    and not exists (select 1 from ops.user_issue_notes n where n.issue = pl.issue and n.run_url = p->>'runUrl');
  return v_kept;
end $$;
revoke all on function public.ops_user_issue_tried from public, anon, authenticated;
grant execute on function public.ops_user_issue_tried to service_role;

create or replace function public.ops_user_issue_plans_done(p jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare
  x jsonb;
  v_kept int := 0;
  v_hours numeric;
  v_reads jsonb;
begin
  if coalesce(p->>'runUrl', '') !~ '^https://github\.com/genesis-ai-dev/langquest-next/actions/runs/[0-9]{1,20}(/attempts/[0-9]{1,5})?$' then
    raise exception 'not a run of this repository' using errcode = '22023';
  end if;
  for x in select value from jsonb_array_elements(coalesce(p->'plans', '[]'::jsonb)) loop
    if coalesce(x->>'issue', '') !~ '^[A-Z]{1,10}-[0-9]{1,7}$' then continue; end if;
    if nullif(x->>'next', '') is null then
      delete from ops.user_issue_plans where issue = x->>'issue';
    else
      v_hours := least(greatest(coalesce((x->>'inHours')::numeric, 1), 0.25), 168);
      -- The Worker checked the reads (server/userIssues.ts PLAN_READS); here only their shape and number.
      v_reads := case when jsonb_typeof(x->'reads') = 'array' and jsonb_array_length(x->'reads') between 1 and 6
                      and not exists (select 1 from jsonb_array_elements(x->'reads') r where jsonb_typeof(r) <> 'string' or length(r #>> '{}') > 1500)
                 then x->'reads' end;
      insert into ops.user_issue_plans (issue, next, steps, next_at, probe, tries, run_url, reads)
      values (x->>'issue', left(x->>'next', 300), left(nullif(x->>'steps', ''), 600), now() + make_interval(secs => (v_hours * 3600)::int),
              left(nullif(x->>'probe', ''), 6000), 1, p->>'runUrl', v_reads)
      on conflict (issue) do update set next = excluded.next, steps = excluded.steps,
        -- A plan at the limit stays stopped: a new fact, not a timer, starts its next try.
        next_at = case when ops.user_issue_plans.tries >= ops._user_issue_plan_tries() then 'infinity'::timestamptz else excluded.next_at end,
        probe = excluded.probe, run_url = excluded.run_url, reads = excluded.reads, at = now();
    end if;
    v_kept := v_kept + 1;
  end loop;
  return v_kept;
end $$;
revoke all on function public.ops_user_issue_plans_done from public, anon, authenticated;
grant execute on function public.ops_user_issue_plans_done to service_role;

create or replace function public.ops_merge_checks_done(p jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare
  n jsonb;
  v_finding text;
  v_held boolean;
  v_item text;
  v_pr int;
  v_count int := 0;
begin
  if coalesce(p->>'runUrl', '') !~ '^https://github\.com/genesis-ai-dev/langquest-next/actions/runs/[0-9]{1,20}(/attempts/[0-9]{1,5})?$' then
    raise exception 'not a run of this repository' using errcode = '22023';
  end if;
  if jsonb_typeof(p->'checks') <> 'array' or jsonb_array_length(p->'checks') > 100 then
    raise exception 'checks: at most 100' using errcode = '22023';
  end if;
  for n in select value from jsonb_array_elements(p->'checks') loop
    v_finding := n->>'finding';
    if v_finding is null or v_finding not in ('fixed', 'gone', 'still', 'wait', 'not', 'closed') then
      raise exception 'finding: fixed, gone, still, wait, not or closed' using errcode = '22023';
    end if;
    -- Held: the item's fix waits for its merge, so the check waits too, with no try counted.
    v_held := v_finding = 'wait' and coalesce((n->>'held')::boolean, false);
    update ops.merge_checks m set
      finding = case when v_finding = 'wait' and not v_held and m.tries + 1 >= ops._merge_check_tries() then 'unproven' else v_finding end,
      tries = m.tries + (v_finding = 'wait' and not v_held)::int,
      proof = nullif(btrim(coalesce(n->>'proof', '')), ''),
      missing = nullif(btrim(coalesce(n->>'missing', '')), ''),
      found_pr = nullif(n->>'foundPr', '')::int,
      check_at = case when v_finding = 'wait'
        then least(greatest(coalesce(nullif(n->>'checkAt', '')::timestamptz, now() + interval '6 hours'), now() + interval '30 minutes'), now() + interval '7 days')
        else m.check_at end,
      taken_at = null, at = now(), run_url = p->>'runUrl'
    where m.id = (n->>'id')::bigint and (m.finding is null or m.finding = 'wait')
    returning m.item, m.pr into v_item, v_pr;
    if found then
      v_count := v_count + 1;
      -- A merge that may have changed the item did not fix it: a new fact for a plan that stopped at its limit.
      if v_pr is not null and v_finding in ('still', 'not') then
        update ops.user_issue_plans set next_at = now() where issue = v_item and next_at = 'infinity'::timestamptz;
      end if;
    end if;
  end loop;
  return v_count;
end $$;
revoke all on function public.ops_merge_checks_done from public, anon, authenticated;
grant execute on function public.ops_merge_checks_done to service_role;

-- The plans already at the limit stop now.
update ops.user_issue_plans set next_at = 'infinity'::timestamptz where tries >= ops._user_issue_plan_tries();
