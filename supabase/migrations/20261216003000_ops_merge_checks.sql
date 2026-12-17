-- After each merge into main, Claude checks the open items of the ops dashboard against what the merge changed,
-- and proves each one the merge may have fixed before anyone calls it fixed
-- (docs/decisions/2026-12-15-a-merge-check-proves-the-fix-before-it-closes.md, the merge-issues skill,
-- .github/workflows/linear-sync.yml). Caleb Koster, 2026-12-15: "I don't want to keep going to issues on other
-- pages and asking claude 'is this still an issue?'". The same record holds the check of an item an admin asked
-- to look at again with no merge: is it still a problem now?
--
-- 1. ops.merge_checks: one row for each item and the pull request that may have fixed it (pr null: the
--    question "is it still a problem now?"). An item is a Linear issue (LAN-12), a research item
--    (research:<tag>) or a tutorial suggestion (tutorial:<id>).
-- 2. ops_merge_items() gives the workflow the open research items and tutorial suggestions that have no Linear
--    issue (Linear has the rest, and the workflow reads it there).
-- 3. ops_merge_checks_new() keeps the items the first look says a merge may have fixed, or that an admin asked
--    to check again: each waits for its proof.
-- 4. ops_merge_checks_due() counts the checks whose time came; ops_merge_checks_take() hands the proof job
--    some of them, and marks them taken.
-- 5. ops_merge_checks_done() keeps what the proof found.
-- 6. diag.ops_merge_checks() gives the dashboard each item's newest check, for the line on its card.

create table if not exists ops.merge_checks (
  id bigint generated always as identity primary key,
  item text not null check (item ~ '^([A-Z]{1,10}-[0-9]{1,7}|research:[a-z0-9][a-z0-9-]{2,59}|tutorial:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$'),
  -- The pull request that may have fixed it. Null: an admin asked whether the problem is still there now.
  pr int check (pr is null or pr between 1 and 100000000),
  merged_at timestamptz,
  -- Why the first look thought the merge may fix it, and how to prove it (Claude's words, never what a person wrote).
  why text check (why is null or length(why) between 1 and 600),
  -- What the proof found, null while it waits:
  --   fixed: proven fixed (by this pull request, or by the one in found_pr); gone: proven not there now, no fix known;
  --   still: proven still there now; wait: not proven yet, Claude looks again at check_at;
  --   not: this pull request does not fix it; unproven: still not proven after the last try;
--   closed: the item was closed or decided before the proof.
  finding text check (finding is null or finding in ('fixed', 'gone', 'still', 'wait', 'not', 'unproven', 'closed')),
  -- The proof, in plain words with its numbers: what Claude ran or read, and what it showed.
  proof text check (proof is null or length(proof) between 1 and 800),
  -- What is missing for a proof, while it waits or after the last try.
  missing text check (missing is null or length(missing) between 1 and 400),
  -- When a recheck found that another pull request fixed it.
  found_pr int check (found_pr is null or found_pr between 1 and 100000000),
  -- When Claude looks again (finding wait), or when the first proof may start.
  check_at timestamptz not null default now(),
  -- How many proofs ended in wait: at ops._merge_check_tries() the next wait is unproven.
  tries int not null default 0 check (tries between 0 and 100),
  -- The last proof job that took it: a job that ended without a finding does not hold it for long.
  taken_at timestamptz,
  first_at timestamptz not null default now(),
  at timestamptz not null default now(),
  run_url text check (run_url is null or run_url ~ '^https://github\.com/genesis-ai-dev/langquest-next/actions/runs/[0-9]{1,20}(/attempts/[0-9]{1,5})?$')
);
create unique index if not exists merge_checks_item_pr on ops.merge_checks (item, coalesce(pr, 0));
create index if not exists merge_checks_due on ops.merge_checks (check_at) where finding is null or finding = 'wait';
create index if not exists merge_checks_item on ops.merge_checks (item, at desc);
alter table ops.merge_checks enable row level security;
revoke all on ops.merge_checks from public, anon, authenticated;

-- How many proofs may wait before the check is unproven: the team's rule of three tries.
create or replace function ops._merge_check_tries() returns int
language sql immutable set search_path = '' as $$ select 3 $$;
-- How long a taken check waits before another job may take it: longer than a proof job runs.
create or replace function ops._merge_check_hold() returns interval
language sql immutable set search_path = '' as $$ select interval '4 hours' $$;

-- 2. The open research items and tutorial suggestions with no Linear issue: what the first look reads beside Linear.
create or replace function public.ops_merge_items() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'research', coalesce((select jsonb_agg(jsonb_build_object('item', 'research:' || r.tag, 'title', r.title, 'found', r.found, 'why', r.why,
        'places', r.places, 'decision', r.decision, 'action', r.action, 'package', r.package, 'from', r.from_version, 'to', r.to_version,
        'firstAt', r.first_at) order by r.first_at desc)
      from (select * from ops.research_items q
            where q.decision in ('recommend', 'watch') and q.issue is null and q.at > now() - interval '90 days'
            order by q.first_at desc limit 100) r), '[]'::jsonb),
    'tutorial', coalesce((select jsonb_agg(jsonb_build_object('item', 'tutorial:' || s.id, 'kind', s.kind, 'tutorial', s.tutorial,
        'language', s.language, 'title', s.title, 'detail', left(s.detail, 1500), 'decision', s.decision, 'madeAt', s.made_at) order by s.made_at desc)
      from (select * from ops.tutorial_suggestions q
            where q.issue is null and q.made_at > now() - interval '90 days' and q.fixed_at is null
              and (q.decision is null or (q.decision = 'accepted' and coalesce(q.fix_state, '') <> 'merged'))
            order by q.made_at desc limit 100) s), '[]'::jsonb))
$$;
revoke all on function public.ops_merge_items from public, anon, authenticated;
grant execute on function public.ops_merge_items to service_role;

-- 3. New checks: { runUrl, checks: [{ item, pr, mergedAt, why }] }. An item and pull request already checked
-- stay as they are, so a sweep never starts a check again. A check with no pull request (an admin's "is it
-- still a problem?") starts again only when its last one ended.
create or replace function public.ops_merge_checks_new(p jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare
  n jsonb;
  v_pr int;
  v_count int := 0;
begin
  if coalesce(p->>'runUrl', '') !~ '^https://github\.com/genesis-ai-dev/langquest-next/actions/runs/[0-9]{1,20}(/attempts/[0-9]{1,5})?$' then
    raise exception 'not a run of this repository' using errcode = '22023';
  end if;
  if jsonb_typeof(p->'checks') <> 'array' or jsonb_array_length(p->'checks') > 500 then
    raise exception 'checks: at most 500' using errcode = '22023';
  end if;
  for n in select value from jsonb_array_elements(p->'checks') loop
    v_pr := nullif(n->>'pr', '')::int;
    if v_pr is null then
      update ops.merge_checks set finding = null, why = nullif(btrim(coalesce(n->>'why', '')), ''), proof = null, missing = null, found_pr = null,
          check_at = now(), tries = 0, taken_at = null, at = now(), run_url = p->>'runUrl'
        where item = n->>'item' and pr is null and finding is not null and finding <> 'wait';
      if found then v_count := v_count + 1; continue; end if;
    end if;
    insert into ops.merge_checks (item, pr, merged_at, why, run_url)
    values (n->>'item', v_pr, nullif(n->>'mergedAt', '')::timestamptz, nullif(btrim(coalesce(n->>'why', '')), ''), p->>'runUrl')
    on conflict (item, (coalesce(pr, 0))) do nothing;
    if found then v_count := v_count + 1; end if;
  end loop;
  return v_count;
end $$;
revoke all on function public.ops_merge_checks_new from public, anon, authenticated;
grant execute on function public.ops_merge_checks_new to service_role;

-- 4. How many checks wait for a proof job now: the workflow starts as many jobs as they need.
create or replace function public.ops_merge_checks_due() returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int from ops.merge_checks
  where (finding is null or finding = 'wait') and check_at <= now()
    and (taken_at is null or taken_at < now() - ops._merge_check_hold())
$$;
revoke all on function public.ops_merge_checks_due from public, anon, authenticated;
grant execute on function public.ops_merge_checks_due to service_role;

-- The checks whose time came, the oldest first, at most p_max; each is marked taken. Not what a person wrote.
create or replace function public.ops_merge_checks_take(p_max int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v jsonb;
begin
  with due as (
    select id from ops.merge_checks
    where (finding is null or finding = 'wait') and check_at <= now()
      and (taken_at is null or taken_at < now() - ops._merge_check_hold())
    order by (pr is null), check_at, id
    limit greatest(1, least(coalesce(p_max, 6), 60))
    for update skip locked
  ), took as (
    update ops.merge_checks m set taken_at = now() from due where m.id = due.id returning m.*
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'item', t.item, 'pr', t.pr, 'mergedAt', t.merged_at, 'why', t.why,
      'finding', t.finding, 'proof', t.proof, 'missing', t.missing, 'tries', t.tries, 'firstAt', t.first_at) order by t.check_at, t.id), '[]'::jsonb)
    into v from took t;
  return v;
end $$;
revoke all on function public.ops_merge_checks_take from public, anon, authenticated;
grant execute on function public.ops_merge_checks_take to service_role;

-- 5. What the proof found: { runUrl, checks: [{ id, finding, proof, missing, foundPr, checkAt }] }. A wait past the
-- last try is unproven. A check that ended stays as it is.
create or replace function public.ops_merge_checks_done(p jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare
  n jsonb;
  v_finding text;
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
    update ops.merge_checks m set
      finding = case when v_finding = 'wait' and m.tries + 1 >= ops._merge_check_tries() then 'unproven' else v_finding end,
      tries = m.tries + (v_finding = 'wait')::int,
      proof = nullif(btrim(coalesce(n->>'proof', '')), ''),
      missing = nullif(btrim(coalesce(n->>'missing', '')), ''),
      found_pr = nullif(n->>'foundPr', '')::int,
      check_at = case when v_finding = 'wait'
        then least(greatest(coalesce(nullif(n->>'checkAt', '')::timestamptz, now() + interval '6 hours'), now() + interval '30 minutes'), now() + interval '7 days')
        else m.check_at end,
      taken_at = null, at = now(), run_url = p->>'runUrl'
    where m.id = (n->>'id')::bigint and (m.finding is null or m.finding = 'wait');
    if found then v_count := v_count + 1; end if;
  end loop;
  return v_count;
end $$;
revoke all on function public.ops_merge_checks_done from public, anon, authenticated;
grant execute on function public.ops_merge_checks_done to service_role;

-- 6. For the dashboard: each item's checks of the last 30 days, the newest first, at most 3 an item.
create or replace function diag.ops_merge_checks() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(i.item, c.checks), '{}'::jsonb)
  from (select distinct q.item from ops.merge_checks q where q.at > now() - interval '30 days') i
  cross join lateral (
    select jsonb_agg(jsonb_build_object('pr', x.pr, 'mergedAt', x.merged_at, 'finding', x.finding, 'proof', x.proof,
        'missing', x.missing, 'foundPr', x.found_pr, 'checkAt', x.check_at, 'tries', x.tries, 'firstAt', x.first_at, 'at', x.at,
        'runUrl', x.run_url) order by x.at desc) as checks
    from (select * from ops.merge_checks m where m.item = i.item and m.at > now() - interval '30 days' order by m.at desc limit 3) x) c
$$;
revoke all on function diag.ops_merge_checks from public;
grant execute on function diag.ops_merge_checks to diag_reader;
