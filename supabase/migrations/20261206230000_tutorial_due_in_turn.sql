-- New films of videos already on YouTube take turns across the languages
-- (docs/tutorial-videos.md, decisions.md 180 amended 2026-12-06, LAN-300).
-- The order put English first, then French, then the rest, for every film
-- (migration *_tutorial_publish_order.sql). That was for the first full set,
-- so that each language got its first videos up soonest. Since the films are
-- made again each night, a night that changes most English films makes about
-- 50 new versions, and YouTube's day takes about 23 uploads: from 2026-12-01
-- to 2026-12-04 English took all 23 each day, and no French or Spanish film
-- went up while 60 waited.
--
-- Now a video not on YouTube yet still goes first, in the order it had:
-- English, then French, then the rest by their place in the plan. A new
-- version of a video already up then goes in turn: each language's oldest
-- choice, then each one's second oldest, and so on; within a turn the
-- longest wait goes first, then English, French and the rest.

create or replace function public.ops_tutorials_due(p_limit int default 100) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('tutorial', d.tutorial, 'language', d.language, 'sha256', d.sha256, 'title', d.title,
      'description', d.description, 'playlist', d.playlist, 'bytes', d.bytes, 'channelId', d.channel_id, 'replaces', d.replaces)
    order by d.n), '[]'::jsonb)
  from (
    select o.*, row_number() over (order by
        o.replaces is not null,
        case when o.replaces is null then o.priority end,
        case when o.replaces is null then o.position end,
        case when o.replaces is null then o.language end,
        o.turn, o.chosen_at, o.priority, o.position, o.language, o.made_at) as n
    from (
      select w.*, row_number() over (partition by w.language, w.replaces is null order by w.chosen_at, w.position, w.made_at) as turn
      from (
        select v.*, c.channel_id,
          case v.language when 'en' then 0 when 'fr' then 1 else 2 end as priority,
          (select p.youtube_id from ops.tutorial_videos p
           where p.tutorial = v.tutorial and p.language = v.language and p.youtube_id is not null
           order by p.published_at desc limit 1) as replaces
        from ops.tutorial_videos v
        join ops.youtube_channels c on c.language = v.language
        where v.chosen_at >= ops.tutorial_ticks_from() and v.youtube_id is null
          and not exists (select 1 from ops.tutorial_videos n where n.tutorial = v.tutorial and n.language = v.language
                          and n.made_at > v.made_at)
      ) w
    ) o
    order by n
    limit greatest(1, least(coalesce(p_limit, 100), 500))
  ) d
$$;
