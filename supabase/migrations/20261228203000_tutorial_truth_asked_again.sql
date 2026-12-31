-- A highlight on the wrong place is a 3 (docs/decisions/2026-12-28-the-upload-order-is-a-score.md, amended).
-- The question to Claude changed (scripts/tutorial-truth.mjs), so the films that got 1 or 0 from the question before
-- are compared again, before the others. A 3 stays: the film is replaced soon. No row is removed.

-- The time from which an answer 1 or 0 counts as final. Give it a new time when the question changes.
create function ops.tutorial_truth_from() returns timestamptz
language sql immutable set search_path = '' as $$ select '2026-12-28 21:30Z'::timestamptz $$;
revoke all on function ops.tutorial_truth_from from public;

-- The pairs to compare: first the ones to ask again, then the ones that Claude has not compared yet, each by its place
-- (the Worker, for tutorial-review.yml).
create or replace function public.ops_tutorials_unrated(p_limit int default 10) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('tutorial', q.tutorial, 'language', q.language, 'youtubeId', q.replaces,
      'upSha256', q.up_sha256, 'upMadeAt', q.up_made_at, 'sha256', q.sha256) order by q.rated desc, q.place), '[]'::jsonb)
  from (
    select * from ops.tutorial_queue() x
    where x.replaces is not null
      and (not x.rated or exists (select 1 from ops.tutorial_truth t where t.youtube_id = x.replaces and t.sha256 = x.sha256
        and t.wrong < 3 and t.rated_at < ops.tutorial_truth_from()))
    order by x.rated desc, x.place
    limit greatest(1, least(coalesce(p_limit, 10), 50))
  ) q
$$;
revoke all on function public.ops_tutorials_unrated from public, anon, authenticated;
grant execute on function public.ops_tutorials_unrated to service_role;
