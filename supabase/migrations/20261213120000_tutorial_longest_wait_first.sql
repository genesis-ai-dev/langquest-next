-- The video that waited the most days goes up first, in every language
-- (server/tutorialPublisher.ts, decisions.md 180, amended 2026-12-13). YouTube
-- lets the project put up about 23 videos a morning, all channels together,
-- and the job put up English, then French, then the rest. From 2026-12-08 the
-- nightly films made more new English and French versions than a morning's
-- uploads, so from 2026-12-09 to 2026-12-13 no Spanish video went up, and 47
-- waited up to 12 days (LAN-295). A video waits from its oldest version made
-- since its last upload, so a video filmed again each night keeps its days.
-- Among videos that waited since the same day, the order is as before:
-- English, then French, then the rest by their place in the plan.
create or replace function public.ops_tutorials_due(p_limit int default 100) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('tutorial', d.tutorial, 'language', d.language, 'sha256', d.sha256, 'title', d.title,
      'description', d.description, 'playlist', d.playlist, 'bytes', d.bytes, 'channelId', d.channel_id, 'replaces', d.replaces)
    order by d.waiting_day, d.priority, d.position, d.language, d.made_at), '[]'::jsonb)
  from (
    select v.*, c.channel_id,
      case v.language when 'en' then 0 when 'fr' then 1 else 2 end as priority,
      r.youtube_id as replaces,
      (w.waiting_since at time zone 'UTC')::date as waiting_day
    from ops.tutorial_videos v
    join ops.youtube_channels c on c.language = v.language
    left join lateral (
      select p.youtube_id, p.made_at from ops.tutorial_videos p
      where p.tutorial = v.tutorial and p.language = v.language and p.youtube_id is not null
      order by p.published_at desc limit 1
    ) r on true
    -- Since when the video waits: its oldest version made after the one up, or this one.
    cross join lateral (
      select coalesce(min(o.made_at), v.made_at) as waiting_since from ops.tutorial_videos o
      where o.tutorial = v.tutorial and o.language = v.language and o.youtube_id is null
        and (r.made_at is null or o.made_at > r.made_at)
    ) w
    where v.chosen_at >= ops.tutorial_ticks_from() and v.youtube_id is null
      and not exists (select 1 from ops.tutorial_videos n where n.tutorial = v.tutorial and n.language = v.language
                      and n.made_at > v.made_at)
    order by waiting_day, priority, v.position, v.language, v.made_at
    limit greatest(1, least(coalesce(p_limit, 100), 500))
  ) d
$$;
revoke all on function public.ops_tutorials_due from public, anon, authenticated;
grant execute on function public.ops_tutorials_due to service_role;
