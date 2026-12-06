-- New films of videos already on YouTube take turns across the languages
-- (server/tutorialPublisher.ts, decisions.md 180 amended 2026-12-06, LAN-300).
-- YouTube's day for the project is about 23 uploads (the job runs at 08:07 UTC
-- and stops with quotaExceeded), and the order put every English film first,
-- then every French one. Some nights film 50 or more English videos again, so
-- from 2026-12-01 to 12-04 English took all 23 each day and no French or
-- Spanish film went up. Now:
--   1. A video with nothing on YouTube yet goes first, as before: English,
--      then French, then the rest, by its place in the plan.
--   2. Then the new films of videos already up, one from each language in
--      turn: each language's video that has waited longest first, and in each
--      round English, then French, then the rest.
-- How long a video has waited is its oldest choice since the version that is
-- up, so a video filmed again each night keeps its place in the line.
create or replace function public.ops_tutorials_due(p_limit int default 100) returns jsonb
language sql stable security definer set search_path = '' as $$
  with w as (
    select v.*, c.channel_id,
      case v.language when 'en' then 0 when 'fr' then 1 else 2 end as priority,
      up.youtube_id as replaces,
      coalesce((select min(o.chosen_at) from ops.tutorial_videos o
                where o.tutorial = v.tutorial and o.language = v.language and o.youtube_id is null
                  and o.chosen_at >= ops.tutorial_ticks_from() and o.made_at > coalesce(up.made_at, '-infinity')),
               v.chosen_at) as waiting_since
    from ops.tutorial_videos v
    join ops.youtube_channels c on c.language = v.language
    left join lateral (select p.youtube_id, p.made_at from ops.tutorial_videos p
                       where p.tutorial = v.tutorial and p.language = v.language and p.youtube_id is not null
                       order by p.published_at desc limit 1) up on true
    where v.chosen_at >= ops.tutorial_ticks_from() and v.youtube_id is null
      and not exists (select 1 from ops.tutorial_videos n where n.tutorial = v.tutorial and n.language = v.language
                      and n.made_at > v.made_at)
  ), d as (
    select w.*,
      (w.replaces is not null)::int as replacing,
      -- A new version's round: how many of its language's new versions waited longer, plus one.
      case when w.replaces is null then 0
           else 1 + (select count(*) from w o
                     where o.language = w.language and o.replaces is not null
                       and (o.waiting_since, o.position, o.tutorial) < (w.waiting_since, w.position, w.tutorial)) end as turn
    from w
  )
  select coalesce(jsonb_agg(jsonb_build_object('tutorial', t.tutorial, 'language', t.language, 'sha256', t.sha256, 'title', t.title,
      'description', t.description, 'playlist', t.playlist, 'bytes', t.bytes, 'channelId', t.channel_id, 'replaces', t.replaces)
    order by t.replacing, t.turn, t.priority, t.position, t.language, t.made_at), '[]'::jsonb)
  from (select * from d order by d.replacing, d.turn, d.priority, d.position, d.language, d.made_at
        limit greatest(1, least(coalesce(p_limit, 100), 500))) t
$$;
