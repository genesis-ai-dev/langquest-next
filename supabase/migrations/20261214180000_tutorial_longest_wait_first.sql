-- The video that has waited the most days goes up first, in any language
-- (server/tutorialPublisher.ts, decisions.md 180 amended, LAN-295).
-- The job put up every English video, then every French one, then the other
-- languages'. YouTube lets the project put up about 23 videos each morning,
-- and the nights of 2026-12-08 to 12-11 made 20 to 44 new English and French
-- versions each, so from 2026-12-09 to 2026-12-13 no Spanish video went up and
-- 36 waited, the oldest since 2026-11-30. Now a video's wait starts with its
-- oldest version made since the last one put up (or its own, when it has
-- none), and the day of the wait comes first; among videos that have waited
-- since the same day, English, then French, then the rest by their place in
-- the plan, as before. A channel's own day's limit (about 10 for Spanish) still
-- holds: the job skips a full channel and goes on with the others.
-- What is due is as before (migration *_tutorial_old_ticks.sql).
create or replace function public.ops_tutorials_due(p_limit int default 100) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('tutorial', d.tutorial, 'language', d.language, 'sha256', d.sha256, 'title', d.title,
      'description', d.description, 'playlist', d.playlist, 'bytes', d.bytes, 'channelId', d.channel_id, 'replaces', d.replaces)
    order by d.waiting_day, d.priority, d.position, d.language, d.made_at), '[]'::jsonb)
  from (
    select w.* from (
      select v.*, c.channel_id,
        case v.language when 'en' then 0 when 'fr' then 1 else 2 end as priority,
        (select p.youtube_id from ops.tutorial_videos p
         where p.tutorial = v.tutorial and p.language = v.language and p.youtube_id is not null
         order by p.published_at desc limit 1) as replaces,
        (coalesce(
          (select min(o.made_at) from ops.tutorial_videos o
           where o.tutorial = v.tutorial and o.language = v.language and o.youtube_id is null
             and o.made_at > coalesce((select max(p.made_at) from ops.tutorial_videos p
                                       where p.tutorial = v.tutorial and p.language = v.language and p.youtube_id is not null), '-infinity')),
          v.made_at) at time zone 'UTC')::date as waiting_day
      from ops.tutorial_videos v
      join ops.youtube_channels c on c.language = v.language
      where v.chosen_at >= ops.tutorial_ticks_from() and v.youtube_id is null
        and not exists (select 1 from ops.tutorial_videos n where n.tutorial = v.tutorial and n.language = v.language
                        and n.made_at > v.made_at)
    ) w
    order by w.waiting_day, w.priority, w.position, w.language, w.made_at
    limit greatest(1, least(coalesce(p_limit, 100), 500))
  ) d
$$;
revoke all on function public.ops_tutorials_due from public, anon, authenticated;
grant execute on function public.ops_tutorials_due to service_role;
