-- A video whose last version went up less than 7 days ago waits while other
-- videos wait (decision 180, amended 2026-12-16; Caleb chose it on the
-- Tutorial videos page's tab YouTube use). Google's day of units ends after
-- about 23 uploads, and from 2026-12-09 to 2026-12-15 almost every upload
-- replaced an English or French version put up days before, while Spanish
-- videos waited two weeks. Now what is due comes in two groups: first the
-- versions of videos that have nothing up yet in that language or whose last
-- upload is 7 days old or more, then the rest. In each group the order stays
-- English, French, then the other languages, each by its place in the plan.
-- A channel at its own day's limit still waits alone, so the units it leaves
-- go to the second group the same night.
create or replace function public.ops_tutorials_due(p_limit int default 100) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('tutorial', d.tutorial, 'language', d.language, 'sha256', d.sha256, 'title', d.title,
      'description', d.description, 'playlist', d.playlist, 'bytes', d.bytes, 'channelId', d.channel_id, 'replaces', d.replaces)
    order by d.soon, d.priority, d.position, d.language, d.made_at), '[]'::jsonb)
  from (
    select v.*, c.channel_id,
      case v.language when 'en' then 0 when 'fr' then 1 else 2 end as priority,
      (u.published_at is not null and u.published_at > now() - interval '7 days') as soon,
      u.youtube_id as replaces
    from ops.tutorial_videos v
    join ops.youtube_channels c on c.language = v.language
    left join lateral (select p.youtube_id, p.published_at from ops.tutorial_videos p
       where p.tutorial = v.tutorial and p.language = v.language and p.youtube_id is not null
       order by p.published_at desc limit 1) u on true
    where v.chosen_at >= ops.tutorial_ticks_from() and v.youtube_id is null
      and not exists (select 1 from ops.tutorial_videos n where n.tutorial = v.tutorial and n.language = v.language
                      and n.made_at > v.made_at)
    order by soon, priority, v.position, v.language, v.made_at
    limit greatest(1, least(coalesce(p_limit, 100), 500))
  ) d
$$;
