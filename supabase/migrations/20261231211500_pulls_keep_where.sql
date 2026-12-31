-- The Worker reaches the database through PostgREST, whose login refuses an UPDATE or a DELETE that has no WHERE (the
-- library safeupdate). public.ops_pulls_keep (20261231210000_pull_requests.sql) ended with one, so it kept nothing in
-- production: the SQL tests run as another login, which has no such rule. server/safeUpdateSmoke.sql now holds every
-- function to it. The function is the same but for its last line.
create or replace function public.ops_pulls_keep(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_read timestamptz := (p->>'readAt')::timestamptz;
  v_changes jsonb := '[]'::jsonb;
  v_first boolean := (select r.swept_at is null from ops.github_reads r);
  x jsonb;
  was ops.pull_requests;
  now_ ops.pull_requests;
  v_what text[];
begin
  for x in select v.value from jsonb_array_elements(coalesce(p->'pulls', '[]'::jsonb)) v order by (v.value->>'number')::int loop
    -- One writer for a pull request at a time, also for one that is not here yet: a message and the timer can meet.
    perform pg_advisory_xact_lock(hashtext('ops.pull_requests'), (x->>'number')::int);
    select * into was from ops.pull_requests r where r.number = (x->>'number')::int;
    if was.read_at > v_read then continue; end if;
    insert into ops.pull_requests as r (number, title, url, state, draft, base, branch, head, created_at, updated_at, merged_at, closed_at, auto_merge, auto_merge_at,
        conflict, conflict_main, checks, checks_at, merges_at, rewrite_from, read_at)
      values ((x->>'number')::int, x->>'title', x->>'url', x->>'state', (x->>'draft')::boolean, x->>'base', x->>'branch', x->>'head', (x->>'createdAt')::timestamptz, (x->>'updatedAt')::timestamptz,
        (x->>'mergedAt')::timestamptz, (x->>'closedAt')::timestamptz, (x->>'autoMerge')::boolean, (x->>'autoMergeAt')::timestamptz,
        (x->>'conflict')::boolean, x->>'conflictMain', x->>'checks', (x->>'checksAt')::timestamptz, (x->>'mergesAt')::timestamptz, (x->>'rewriteFrom')::timestamptz, v_read)
      on conflict (number) do update set title = excluded.title, url = excluded.url, state = excluded.state, draft = excluded.draft, base = excluded.base, branch = excluded.branch, head = excluded.head,
        created_at = excluded.created_at, updated_at = excluded.updated_at, merged_at = excluded.merged_at, closed_at = excluded.closed_at, auto_merge = excluded.auto_merge,
        auto_merge_at = case when not excluded.auto_merge then null when x ? 'autoMergeAt' then excluded.auto_merge_at else r.auto_merge_at end,
        conflict = case when x ? 'conflict' then excluded.conflict else r.conflict end,
        conflict_main = case when x ? 'conflict' then excluded.conflict_main else r.conflict_main end,
        checks = case when not excluded.auto_merge then null when x ? 'checks' then excluded.checks when excluded.head = r.head then r.checks end,
        checks_at = case when not excluded.auto_merge then null when x ? 'checks' then excluded.checks_at when excluded.head = r.head then r.checks_at end,
        merges_at = excluded.merges_at, rewrite_from = excluded.rewrite_from, read_at = excluded.read_at
      returning r.* into now_;

    -- The links, only when one changed.
    if (select jsonb_object_agg(l.issue, l.how) from ops.issue_pulls l where l.pull = now_.number)
       is distinct from (select jsonb_object_agg(k->>'issue', k->>'how') from jsonb_array_elements(x->'links') k) then
      delete from ops.issue_pulls l where l.pull = now_.number;
      insert into ops.issue_pulls (issue, pull, how) select (k->>'issue')::int, now_.number, k->>'how' from jsonb_array_elements(x->'links') k;
    end if;

    v_what := array_remove(array[
      case when was.number is null and now_.state = 'open' then 'opened' when was.state in ('closed', 'merged') and now_.state = 'open' then 'reopened' end,
      case when was.state is distinct from now_.state and now_.state in ('merged', 'closed') then now_.state end,
      case when was.draft and not now_.draft and now_.state = 'open' then 'ready' end,
      case when now_.state = 'open' and now_.conflict and was.conflict is distinct from true then 'conflict' when now_.state = 'open' and was.conflict and not now_.conflict then 'no_conflict' end,
      case when now_.auto_merge and was.auto_merge is distinct from true then 'merge_started' end,
      case when now_.checks in ('failed', 'passed') and was.checks is distinct from now_.checks then 'checks_' || now_.checks end], null);
    -- The first read of all fills the table: nothing in it is a change.
    if not v_first and cardinality(v_what) > 0 then
      v_changes := v_changes || (select jsonb_agg(jsonb_build_object('number', now_.number, 'what', w, 'issues',
        coalesce((select jsonb_agg(l.issue order by l.issue) from ops.issue_pulls l where l.pull = now_.number and l.how in ('branch', 'title', 'fixes')), '[]'::jsonb))) from unnest(v_what) w);
    end if;
  end loop;
  update ops.github_reads r set
    swept_at = case when (p->>'swept')::boolean then greatest(r.swept_at, v_read) else r.swept_at end,
    main = coalesce(p->>'main', r.main),
    told_at = case when (p->>'told')::boolean then clock_timestamp() else r.told_at end
    where r.one;
  return v_changes;
end $$;
revoke all on function public.ops_pulls_keep from public, anon, authenticated;
grant execute on function public.ops_pulls_keep to service_role;
