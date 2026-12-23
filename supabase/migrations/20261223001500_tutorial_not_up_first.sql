-- A video that is not on YouTube in its language goes first at every stage, not only at the upload
-- (docs/decisions/2026-12-22-videos-not-on-youtube-go-first.md). Caleb (2026-12-22, thread "Hand tutorial video issues to
-- agents"): "Is there a way to prioritize the videos that haven't been uploaded yet? ... Agents should be aware of these
-- as well so as to prioritize them."
--
-- - ops.tutorial_not_up(): which videos they are, from the places kept every ten minutes (ops.tutorial_places; the last
--   letter x is "none on YouTube", also for a video with no film yet), less any that went up since.
-- - The filming takes the languages that have such videos first. Claude's changes for such a video come first too. The
--   nightly look asks for the list (public.ops_tutorials_not_up). The upload had this order already (ops_tutorials_due).

create or replace function ops.tutorial_not_up() returns table (tutorial text, language text)
language sql stable security definer set search_path = '' as $$
  select p.tutorial, p.language
  from (select distinct on (x.language, x.tutorial) x.tutorial, x.language, x.places from ops.tutorial_places x order by x.language, x.tutorial, x.at desc) p
  where p.places like '%x'
    and not exists (select 1 from ops.tutorial_videos v where v.tutorial = p.tutorial and v.language = p.language and v.youtube_id is not null)
$$;
revoke all on function ops.tutorial_not_up from public;

-- For Claude's nightly look, through the Worker.
create or replace function public.ops_tutorials_not_up() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('tutorial', n.tutorial, 'language', n.language) order by n.language, n.tutorial), '[]'::jsonb) from ops.tutorial_not_up() n
$$;
revoke all on function public.ops_tutorials_not_up from public, anon, authenticated;
grant execute on function public.ops_tutorials_not_up to service_role;

-- The languages filmed each night, for the filming (through the Worker): those with the most videos not on YouTube first.
create or replace function public.ops_tutorial_filming_languages() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(f.language order by coalesce(n.videos, 0) desc, f.language), '[]'::jsonb)
  from ops.tutorial_filming f
  left join (select x.language, count(*) as videos from ops.tutorial_not_up() x group by x.language) n on n.language = f.language
  where f.nightly
$$;
revoke all on function public.ops_tutorial_filming_languages from public, anon, authenticated;
grant execute on function public.ops_tutorial_filming_languages to service_role;

-- As in 20261222200000_tutorial_answers.sql, with the changes to a video not on YouTube first in `toFix`.
create or replace function public.ops_tutorial_fixes(p_limit int) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'toFix', coalesce((select jsonb_agg(ops.tutorial_suggestion_json(x.s) order by x.up, (x.s).decided_at)
      from (select s, not exists (select 1 from ops.tutorial_not_up() n where n.tutorial = s.tutorial and (s.language is null or n.language = s.language)) as up
            from ops.tutorial_suggestions s
            where ops.tutorial_fixable(s) and s.app_asked_at is null
              and (s.fix_state is null or (s.fix_state = 'working' and s.fix_at < now() - interval '3 hours')
                or (ops.tutorial_fix_retries(s) and s.fix_at < now() - interval '20 minutes'))
            order by up, s.decided_at limit least(greatest(p_limit, 0), 10)) x), '[]'::jsonb),
    'open', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'pr', s.fix_pr, 'at', s.fix_at, 'tutorial', s.tutorial,
        'language', s.language, 'title', s.title, 'detail', s.detail) order by s.fix_at)
      from ops.tutorial_suggestions s where s.fix_state = 'open'), '[]'::jsonb),
    'refilm', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'tutorial', s.tutorial, 'language', s.language, 'pr', x.pr) order by s.app_asked_at)
      from ops.tutorial_suggestions s join ops.user_issue_fixes x on x.issue = s.issue and x.at >= s.app_asked_at and x.pr is not null
      where s.app_asked_at > now() - interval '30 days' and s.app_refilm_at is null), '[]'::jsonb),
    'failed', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'tutorial', s.tutorial, 'language', s.language,
        'fixAt', s.fix_at, 'note', s.fix_note, 'filmedAt', f.made_at) order by s.fix_at)
      from ops.tutorial_suggestions s
      cross join lateral (select max(v.made_at) as made_at from ops.tutorial_videos v
        where v.tutorial = s.tutorial and v.language = coalesce(s.language, 'en')) f
      where s.fix_state = 'failed' and s.fix_at > now() - interval '30 days' and s.app_asked_at is null and s.tutorial is not null
        and (s.fixed_at is null or s.fixed_merged_at <= s.fix_at) and f.made_at > s.fix_at), '[]'::jsonb)
  )
$$;
revoke all on function public.ops_tutorial_fixes from public, anon, authenticated;
grant execute on function public.ops_tutorial_fixes to service_role;
