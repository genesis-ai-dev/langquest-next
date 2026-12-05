-- The order the publish job puts the chosen tutorial videos up in
-- (server/tutorialPublisher.ts, decisions.md 180 amended 2026-12-05). A video
-- with no version on YouTube yet still goes first: English, then French, then
-- the rest by the plan's order (migration *_tutorial_publish_order.sql). A new
-- film of a video already up now takes turns with the other languages: the
-- first round is each language's video that has waited longest, then the
-- second, and so on. Before, every English new film went before any French
-- or Spanish one. YouTube's units let the job put up about 23 videos a day,
-- the nightly filming makes 20 to 60 English new films, so from 2026-12-01 to
-- 12-04 every upload was English and no French or Spanish film went up.
-- A video waits from the choice of its first version not up, after the
-- version up, so a film made again each night keeps its place in the line.
create or replace function public.ops_tutorials_due(p_limit int default 100) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('tutorial', d.tutorial, 'language', d.language, 'sha256', d.sha256, 'title', d.title,
      'description', d.description, 'playlist', d.playlist, 'bytes', d.bytes, 'channelId', d.channel_id, 'replaces', d.replaces)
    order by d.fresh desc, d.turn, d.priority, d.position, d.language, d.made_at), '[]'::jsonb)
  from (
    select w.*,
      case when w.fresh then 0
        else row_number() over (partition by w.language, w.fresh order by w.waiting_since, w.position, w.made_at) end as turn
    from (
      select v.*, c.channel_id,
        case v.language when 'en' then 0 when 'fr' then 1 else 2 end as priority,
        u.youtube_id as replaces,
        u.youtube_id is null as fresh,
        (select min(o.chosen_at) from ops.tutorial_videos o
         where o.tutorial = v.tutorial and o.language = v.language and o.youtube_id is null
           and o.chosen_at >= ops.tutorial_ticks_from() and (u.made_at is null or o.made_at > u.made_at)) as waiting_since
      from ops.tutorial_videos v
      join ops.youtube_channels c on c.language = v.language
      left join lateral (select p.youtube_id, p.made_at from ops.tutorial_videos p
                         where p.tutorial = v.tutorial and p.language = v.language and p.youtube_id is not null
                         order by p.published_at desc limit 1) u on true
      where v.chosen_at >= ops.tutorial_ticks_from() and v.youtube_id is null
        and not exists (select 1 from ops.tutorial_videos n where n.tutorial = v.tutorial and n.language = v.language
                        and n.made_at > v.made_at)
    ) w
    order by w.fresh desc, turn, w.priority, w.position, w.language, w.made_at
    limit greatest(1, least(coalesce(p_limit, 100), 500))
  ) d
$$;
