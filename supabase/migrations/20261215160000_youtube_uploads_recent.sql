-- Every upload of the last 24 hours, on every connected channel, with when it
-- went up, for the publish job (server/tutorialPublisher.ts `waitForRoom`,
-- docs/tutorial-videos.md, LAN-300). YouTube counts a channel's own limit of
-- uploads over the last 24 hours, and the publish job runs at the same time
-- each morning: when a channel is full, the job waits for the oldest of these
-- uploads to pass 24 hours, when that comes within minutes, and tries the
-- channel again. Every version counts, also one a newer version replaced.
-- Only the service role reads it; no token, no person.

create or replace function public.ops_youtube_uploads_recent() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('channelId', c.channel_id, 'at', v.published_at) order by v.published_at), '[]'::jsonb)
  from ops.tutorial_videos v
  join ops.youtube_channels c on c.language = v.language
  where v.published_at > now() - interval '24 hours'
$$;
revoke all on function public.ops_youtube_uploads_recent from public, anon, authenticated;
grant execute on function public.ops_youtube_uploads_recent to service_role;
