-- A channel's home page rows, as the last hash put there (server/youtube.ts `homeOf`).
-- On 2026-12-16 the publish run put every row of all 16 channels' home pages
-- again, as it did each night: 6,116 of the day's 9,781 units, more than the
-- units of 60 uploads. Now the run lays a home page out again only when its
-- rows change (a new playlist) or were never put there (decision 191, amended
-- 2026-12-16). Null until the next run puts them once.
alter table ops.youtube_channels add column if not exists home text;

create or replace function public.ops_youtube_channels() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('channelId', c.channel_id, 'language', c.language, 'branded', c.branded, 'home', c.home,
      'trailer', (select v.youtube_id from ops.tutorial_videos v
                  where v.tutorial = 'trailer' and v.language = c.language and v.youtube_id is not null
                  order by v.published_at desc limit 1)) order by c.language), '[]'::jsonb)
  from ops.youtube_channels c
$$;

-- The home page rows now on the channel.
create or replace function public.ops_youtube_homed(p_channel text, p_home text) returns void
language sql security definer set search_path = '' as $$
  update ops.youtube_channels set home = p_home where channel_id = p_channel
$$;

revoke all on function public.ops_youtube_homed from public, anon, authenticated;
grant execute on function public.ops_youtube_homed to service_role;
