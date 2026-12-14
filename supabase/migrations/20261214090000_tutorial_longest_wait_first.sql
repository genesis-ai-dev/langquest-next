-- The video that has waited the most days goes up first, in any language
-- (server/tutorialPublisher.ts, decisions.md 180 amended 2026-12-14, LAN-295).
-- The job put up every English video, then every French one, then the
-- others (migration *_tutorial_publish_order.sql). YouTube gives the project
-- some 20 uploads a morning for all channels, and each night's filming makes
-- new versions of English and French videos, so from 2026-12-09 to 12-13 no
-- Spanish video went up and the oldest waited from 2026-11-30. A video waits
-- from the day its first version not up was made, after its last version up,
-- so a new version made each night does not start its wait again. Among
-- videos that waited the same number of days, English still goes first, then
-- French, then the others by their place in the plan.
create or replace function public.ops_tutorials_due(p_limit int default 100) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('tutorial', d.tutorial, 'language', d.language, 'sha256', d.sha256, 'title', d.title,
      'description', d.description, 'playlist', d.playlist, 'bytes', d.bytes, 'channelId', d.channel_id, 'replaces', d.replaces)
    order by d.waiting_day, d.priority, d.position, d.language, d.made_at), '[]'::jsonb)
  from (
    select w.*,
      (least(w.made_at, (select min(o.made_at) from ops.tutorial_videos o
        where o.tutorial = w.tutorial and o.language = w.language and o.youtube_id is null
          and o.made_at > coalesce(w.replaced_at, '-infinity'))) at time zone 'UTC')::date as waiting_day
    from (
      select v.*, c.channel_id,
        case v.language when 'en' then 0 when 'fr' then 1 else 2 end as priority,
        (select p.youtube_id from ops.tutorial_videos p
         where p.tutorial = v.tutorial and p.language = v.language and p.youtube_id is not null
         order by p.published_at desc limit 1) as replaces,
        (select max(p.made_at) from ops.tutorial_videos p
         where p.tutorial = v.tutorial and p.language = v.language and p.youtube_id is not null) as replaced_at
      from ops.tutorial_videos v
      join ops.youtube_channels c on c.language = v.language
      where v.chosen_at >= ops.tutorial_ticks_from() and v.youtube_id is null
        and not exists (select 1 from ops.tutorial_videos n where n.tutorial = v.tutorial and n.language = v.language
                        and n.made_at > v.made_at)
    ) w
    order by waiting_day, w.priority, w.position, w.language, w.made_at
    limit greatest(1, least(coalesce(p_limit, 100), 500))
  ) d
$$;
