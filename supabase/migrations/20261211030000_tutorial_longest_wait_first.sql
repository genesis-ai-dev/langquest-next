-- The video that has waited longest goes up first, in every language
-- (LAN-295; decisions.md 180 amended 2026-10-29 put English first, then
-- French). YouTube's units let the morning run put up about 23 videos, and
-- each night films about 30 to 45 new versions in English, French and
-- Spanish. With English and French always first, Spanish got no turn: from
-- 2026-12-08 to 12-10 no Spanish video went up, and half of the Spanish
-- videos waiting had a version on YouTube three weeks old.
--
-- A video waits from the moment its first version since the one on YouTube
-- was chosen (all of its versions, when none is up yet). A newer version made
-- while it waits does not reset that time, so a video filmed again each night
-- still gets its turn. Ties (one night's films) go by the place in the plan,
-- then by language, as before.

create or replace function public.ops_tutorials_due(p_limit int default 100) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('tutorial', d.tutorial, 'language', d.language, 'sha256', d.sha256, 'title', d.title,
      'description', d.description, 'playlist', d.playlist, 'bytes', d.bytes, 'channelId', d.channel_id, 'replaces', d.replaces)
    order by d.waiting_since, d.position, d.language, d.made_at), '[]'::jsonb)
  from (
    select v.*, c.channel_id, up.youtube_id as replaces,
      coalesce((select min(o.chosen_at) from ops.tutorial_videos o
                where o.tutorial = v.tutorial and o.language = v.language and o.youtube_id is null
                  and o.chosen_at >= ops.tutorial_ticks_from()
                  and o.made_at > coalesce(up.made_at, '-infinity'::timestamptz)), v.chosen_at) as waiting_since
    from ops.tutorial_videos v
    join ops.youtube_channels c on c.language = v.language
    left join lateral (select p.youtube_id, p.made_at from ops.tutorial_videos p
                       where p.tutorial = v.tutorial and p.language = v.language and p.youtube_id is not null
                       order by p.published_at desc limit 1) up on true
    where v.chosen_at >= ops.tutorial_ticks_from() and v.youtube_id is null
      and not exists (select 1 from ops.tutorial_videos n where n.tutorial = v.tutorial and n.language = v.language
                      and n.made_at > v.made_at)
    order by waiting_since, v.position, v.language, v.made_at
    limit greatest(1, least(coalesce(p_limit, 100), 500))
  ) d
$$;
