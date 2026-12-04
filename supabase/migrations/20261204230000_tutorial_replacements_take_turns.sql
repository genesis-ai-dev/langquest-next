-- New versions of videos already on YouTube take turns (docs/tutorial-videos.md,
-- decisions.md 180 amended, LAN-300). The publish job put up English, then
-- French, then the rest (migration *_tutorial_publish_order.sql), new videos
-- and new versions alike. Since 2026-12-01 English, Spanish and French are
-- filmed again each night, about 35 new versions a language a day, and
-- YouTube's day of units runs out after about 23 replacements (each costs an
-- upload, its playlist place and the old version unlisted). So every day's
-- room went to English: from 2026-12-01 to 12-04 no French or Spanish video
-- went up, and English's last videos in the plan waited too, as its first
-- ones were filmed again each night.
--
-- Now a video's first version in a language still goes up first, in the
-- order Caleb chose (English, French, then the rest by the plan's place).
-- A new version of a video already up comes after, the one whose version on
-- YouTube went up longest ago first. Each replacement then goes to the back
-- of the line, so every channel gets its turn each day and no video waits
-- more than the line's length in days.

create or replace function public.ops_tutorials_due(p_limit int default 100) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('tutorial', d.tutorial, 'language', d.language, 'sha256', d.sha256, 'title', d.title,
      'description', d.description, 'playlist', d.playlist, 'bytes', d.bytes, 'channelId', d.channel_id, 'replaces', d.replaces)
    order by d.replaced_at nulls first, d.priority, d.position, d.language, d.made_at), '[]'::jsonb)
  from (
    select v.*, c.channel_id, up.youtube_id as replaces, up.published_at as replaced_at,
      case v.language when 'en' then 0 when 'fr' then 1 else 2 end as priority
    from ops.tutorial_videos v
    join ops.youtube_channels c on c.language = v.language
    left join lateral (
      select p.youtube_id, p.published_at from ops.tutorial_videos p
      where p.tutorial = v.tutorial and p.language = v.language and p.youtube_id is not null
      order by p.published_at desc limit 1
    ) up on true
    where v.chosen_at >= ops.tutorial_ticks_from() and v.youtube_id is null
      and not exists (select 1 from ops.tutorial_videos n where n.tutorial = v.tutorial and n.language = v.language
                      and n.made_at > v.made_at)
    order by up.published_at nulls first, priority, v.position, v.language, v.made_at
    limit greatest(1, least(coalesce(p_limit, 100), 500))
  ) d
$$;
revoke all on function public.ops_tutorials_due from public, anon, authenticated;
grant execute on function public.ops_tutorials_due to service_role;
