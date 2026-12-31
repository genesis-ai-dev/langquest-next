-- A video with nothing on YouTube in its language goes up before any new
-- version of a video that is up (decision 180, amended 2026-12-17). Caleb:
-- "Slightly wrong content is better than no content", so a missing video
-- comes before a newer film of one that viewers can watch already. Three
-- groups now: nothing up; last upload 7 days old or more; last upload less
-- than 7 days ago. In each group the order stays English, French, then the
-- other languages, each by its place in the plan.

create or replace function public.ops_tutorials_due(p_limit int default 100) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('tutorial', d.tutorial, 'language', d.language, 'sha256', d.sha256, 'title', d.title,
      'description', d.description, 'playlist', d.playlist, 'bytes', d.bytes, 'channelId', d.channel_id, 'replaces', d.replaces)
    order by d.wait_group, d.priority, d.position, d.language, d.made_at), '[]'::jsonb)
  from (
    select v.*, c.channel_id,
      case v.language when 'en' then 0 when 'fr' then 1 else 2 end as priority,
      case when u.youtube_id is null then 0 when u.published_at > now() - interval '7 days' then 2 else 1 end as wait_group,
      u.youtube_id as replaces
    from ops.tutorial_videos v
    join ops.youtube_channels c on c.language = v.language
    left join lateral (select p.youtube_id, p.published_at from ops.tutorial_videos p
       where p.tutorial = v.tutorial and p.language = v.language and p.youtube_id is not null
       order by p.published_at desc limit 1) u on true
    where v.chosen_at >= ops.tutorial_ticks_from() and v.youtube_id is null
      and not exists (select 1 from ops.tutorial_videos n where n.tutorial = v.tutorial and n.language = v.language
                      and n.made_at > v.made_at)
    order by wait_group, priority, v.position, v.language, v.made_at
    limit greatest(1, least(coalesce(p_limit, 100), 500))
  ) d
$$;
