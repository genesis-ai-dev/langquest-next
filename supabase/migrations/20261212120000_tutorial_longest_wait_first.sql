-- The order the publish job puts the chosen tutorial videos up in
-- (server/tutorialPublisher.ts, decisions.md 180 amended 2026-12-12): the
-- video whose YouTube copy has been behind the app longest goes first, in
-- every language; English, then French, then the plan's order only break a
-- tie. English always went first, then French, then the rest. YouTube lets
-- the project put up about 23 videos a morning, and each night films more
-- new English and French versions than that, so no Spanish video went up
-- from 2026-12-09 to 2026-12-12 and half of Spanish's waited over three weeks.
--
-- `waiting_since` is when a video's copy on YouTube fell behind: the first
-- version made after the one up (or its first version ever, when none is up).
-- A newer film of the same video keeps that time, so a video that changes
-- every night still reaches the front of the line. Which version goes up is
-- as before (migration *_tutorial_old_ticks.sql): the newest, chosen since
-- the films became wide.
create or replace function public.ops_tutorials_due(p_limit int default 100) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('tutorial', d.tutorial, 'language', d.language, 'sha256', d.sha256, 'title', d.title,
      'description', d.description, 'playlist', d.playlist, 'bytes', d.bytes, 'channelId', d.channel_id, 'replaces', d.replaces)
    order by d.waiting_since, d.priority, d.position, d.language, d.made_at), '[]'::jsonb)
  from (
    select v.*, c.channel_id, u.youtube_id as replaces,
      case v.language when 'en' then 0 when 'fr' then 1 else 2 end as priority,
      coalesce((select min(w.made_at) from ops.tutorial_videos w
                where w.tutorial = v.tutorial and w.language = v.language and w.youtube_id is null
                  and w.made_at > coalesce(u.made_at, '-infinity'::timestamptz)), v.made_at) as waiting_since
    from ops.tutorial_videos v
    join ops.youtube_channels c on c.language = v.language
    left join lateral (
      select p.youtube_id, p.made_at from ops.tutorial_videos p
      where p.tutorial = v.tutorial and p.language = v.language and p.youtube_id is not null
      order by p.published_at desc limit 1
    ) u on true
    where v.chosen_at >= ops.tutorial_ticks_from() and v.youtube_id is null
      and not exists (select 1 from ops.tutorial_videos n where n.tutorial = v.tutorial and n.language = v.language
                      and n.made_at > v.made_at)
    order by waiting_since, priority, v.position, v.language, v.made_at
    limit greatest(1, least(coalesce(p_limit, 100), 500))
  ) d
$$;
revoke all on function public.ops_tutorials_due from public, anon, authenticated;
grant execute on function public.ops_tutorials_due to service_role;
