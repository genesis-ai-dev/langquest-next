-- Each tutorial channel's home page as last laid out (server/youtube.ts
-- homeOf, decisions.md 191): `home` is the hash of the rows the publish job
-- last put on, so it lays the page out again only when those rows change (a
-- new playlist, a new channel, new words), as `branded` does for the
-- channel's look. Comparing with what YouTube answered, every run wrote all
-- of each channel's rows again, and the runs after each night's found
-- YouTube's 10,000 units of the day already spent (LAN-295).
alter table ops.youtube_channels add column if not exists home text check (home is null or home ~ '^[0-9a-f]{64}$');

-- The publish job's list of the connected channels, with the look, the trailer and the home page each has.
create or replace function public.ops_youtube_channels() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('channelId', c.channel_id, 'language', c.language, 'branded', c.branded,
      'trailer', (select v.youtube_id from ops.tutorial_videos v
                  where v.tutorial = 'trailer' and v.language = c.language and v.youtube_id is not null
                  order by v.published_at desc limit 1),
      'home', c.home) order by c.language), '[]'::jsonb)
  from ops.youtube_channels c
$$;

-- The home page's rows now on a channel.
create or replace function public.ops_youtube_home(p_channel text, p_home text) returns void
language sql security definer set search_path = '' as $$
  update ops.youtube_channels set home = p_home where channel_id = p_channel
$$;

revoke all on function public.ops_youtube_channels, public.ops_youtube_home from public, anon, authenticated;
grant execute on function public.ops_youtube_channels, public.ops_youtube_home to service_role;
