-- The video whose YouTube copy has waited longest goes up first
-- (server/tutorialPublisher.ts, decisions.md 180, LAN-300). The publish job
-- puts up what this answers, in its order, until YouTube's day runs out. It
-- put every English video before any French one, and every French one before
-- the other languages. Since 2026-12-01 the nightly filming makes a new
-- version of 11 to 58 videos in each of English, French and Spanish, as merges
-- change the screens they show, and a morning run gets about 23 up before
-- YouTube's day runs out. So each morning went to English only (23 English
-- replacements a day from 2026-12-01 to 2026-12-04), and the French and
-- Spanish versions chosen days before never got a turn.
--
-- Now a version is ordered first by the day its video began to wait: the
-- first choice of any version made after the one on YouTube (any choice, for
-- a video not up yet). A newer version of the same video keeps that day, so a
-- video filmed again each night does not go back in the line. The day is
-- YouTube's day (it begins at midnight in California, near 08:00 UTC), so
-- one night's films, chosen from 20:00 to the next morning, wait as one day.
-- Within a day the order is as before: English, then French, then the other
-- languages by the video's place in the plan.
create or replace function public.ops_tutorials_due(p_limit int default 100) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('tutorial', d.tutorial, 'language', d.language, 'sha256', d.sha256, 'title', d.title,
      'description', d.description, 'playlist', d.playlist, 'bytes', d.bytes, 'channelId', d.channel_id, 'replaces', d.replaces)
    order by d.waiting, d.priority, d.position, d.language, d.made_at), '[]'::jsonb)
  from (
    select v.*, c.channel_id,
      case v.language when 'en' then 0 when 'fr' then 1 else 2 end as priority,
      up.youtube_id as replaces,
      date_trunc('day', (select min(w.chosen_at) from ops.tutorial_videos w
          where w.tutorial = v.tutorial and w.language = v.language and w.youtube_id is null
            and w.chosen_at >= ops.tutorial_ticks_from() and (up.made_at is null or w.made_at > up.made_at))
        - interval '8 hours', 'UTC') as waiting
    from ops.tutorial_videos v
    join ops.youtube_channels c on c.language = v.language
    left join lateral (select p.youtube_id, p.made_at from ops.tutorial_videos p
       where p.tutorial = v.tutorial and p.language = v.language and p.youtube_id is not null
       order by p.published_at desc limit 1) up on true
    where v.chosen_at >= ops.tutorial_ticks_from() and v.youtube_id is null
      and not exists (select 1 from ops.tutorial_videos n where n.tutorial = v.tutorial and n.language = v.language
                      and n.made_at > v.made_at)
    order by waiting, priority, v.position, v.language, v.made_at
    limit greatest(1, least(coalesce(p_limit, 100), 500))
  ) d
$$;
