-- The order the publish job puts the chosen tutorial videos up in
-- (server/tutorialPublisher.ts, decisions.md 180 amended 2026-12-13, LAN-300).
-- It put up every English film, then every French one, then the rest
-- (migration *_tutorial_publish_order.sql). YouTube lets the project put up
-- about 23 a day, and a night often films 40 or more English videos again,
-- so from 2026-12-01 to 12-04 every film that went up was English, and from
-- 2026-12-09 to 12-12 no Spanish film went up while 47 waited, the oldest
-- chosen on 12-01. Now a video with nothing on YouTube yet still goes first,
-- in the order as before (English, then French, then the others' videos in
-- turn by their place in the plan). A new film of a video already up comes
-- after those, and the languages take turns: each language's next one, then
-- each language's one after it, English and French first in each turn.
create or replace function public.ops_tutorials_due(p_limit int default 100) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('tutorial', d.tutorial, 'language', d.language, 'sha256', d.sha256, 'title', d.title,
      'description', d.description, 'playlist', d.playlist, 'bytes', d.bytes, 'channelId', d.channel_id, 'replaces', d.replaces)
    order by d.replaces is not null, d.turn, d.priority, d.position, d.language, d.made_at), '[]'::jsonb)
  from (
    select r.*,
      -- A new version's turn among its language's new versions; 0 for a video not up yet, which goes first.
      case when r.replaces is null then 0
        else row_number() over (partition by r.language, r.replaces is null order by r.position, r.made_at) end as turn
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
    ) r
    order by r.replaces is not null, turn, r.priority, r.position, r.language, r.made_at
    limit greatest(1, least(coalesce(p_limit, 100), 500))
  ) d
$$;
