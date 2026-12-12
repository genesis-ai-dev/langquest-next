-- The order the publish job puts the chosen tutorial videos up in (LAN-295,
-- decisions.md 180 amended): the video that waited the most whole days goes
-- first, in any language; among videos that waited as many days, English,
-- then French, then the others, as before (migration
-- *_tutorial_old_ticks.sql). A video waits from its first film made after
-- the version that is up (or its first film, when none is up), so a newer
-- film of the same video does not start its wait again.
--
-- Why: YouTube's day of units lets the job put up about 23 videos each
-- morning, and each night films more new English and French versions than
-- that. With English and French always first, no Spanish video went up from
-- Dec 9 to Dec 12, and the Spanish videos waiting were a median 23 days behind
-- the app. Counting whole days keeps a night's English films ahead of the same
-- night's French and Spanish ones.

create or replace function public.ops_tutorials_due(p_limit int default 100) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('tutorial', d.tutorial, 'language', d.language, 'sha256', d.sha256, 'title', d.title,
      'description', d.description, 'playlist', d.playlist, 'bytes', d.bytes, 'channelId', d.channel_id, 'replaces', d.replaces)
    order by d.days_waited desc, d.priority, d.position, d.language, d.made_at), '[]'::jsonb)
  from (
    select v.*, c.channel_id, r.replaces,
      case v.language when 'en' then 0 when 'fr' then 1 else 2 end as priority,
      floor(extract(epoch from now() - w.waiting_since) / 86400) as days_waited
    from ops.tutorial_videos v
    join ops.youtube_channels c on c.language = v.language
    left join lateral (
      select p.youtube_id as replaces, p.made_at as up_made_at from ops.tutorial_videos p
      where p.tutorial = v.tutorial and p.language = v.language and p.youtube_id is not null
      order by p.published_at desc limit 1) r on true
    cross join lateral (
      select coalesce(min(o.made_at), v.made_at) as waiting_since from ops.tutorial_videos o
      where o.tutorial = v.tutorial and o.language = v.language and o.youtube_id is null
        and (r.up_made_at is null or o.made_at > r.up_made_at)) w
    where v.chosen_at >= ops.tutorial_ticks_from() and v.youtube_id is null
      and not exists (select 1 from ops.tutorial_videos n where n.tutorial = v.tutorial and n.language = v.language
                      and n.made_at > v.made_at)
    order by days_waited desc, priority, v.position, v.language, v.made_at
    limit greatest(1, least(coalesce(p_limit, 100), 500))
  ) d
$$;
