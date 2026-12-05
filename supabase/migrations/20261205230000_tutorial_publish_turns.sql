-- New films of videos already on YouTube take turns across the languages
-- (server/tutorialPublisher.ts, decisions.md 180 amended 2026-12-05, LAN-300).
-- The order put every English video first, then French, then the rest. That
-- was right for the first set, but the nightly filming makes a new film of
-- most videos in each language, and YouTube lets the project put up about 23
-- a day. From 2026-12-01 to 12-04 the 23 were all English each day, and no
-- French or Spanish film went up. Now a video not on YouTube yet still goes
-- up first, English, then French, then the rest by the plan's order, as
-- before. A new film of a video already up comes after: each language's
-- oldest choice first, one from each language in turn (English, then French,
-- then the others, within each turn).
create or replace function public.ops_tutorials_due(p_limit int default 100) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('tutorial', d.tutorial, 'language', d.language, 'sha256', d.sha256, 'title', d.title,
      'description', d.description, 'playlist', d.playlist, 'bytes', d.bytes, 'channelId', d.channel_id, 'replaces', d.replaces)
    order by d.replacing, d.turn, d.priority, d.position, d.language, d.made_at), '[]'::jsonb)
  from (
    select q.*,
      -- A new film of a video up waits its language's turn: 1 for its oldest choice, 2 for the next, and so on.
      case when q.replacing then row_number() over (partition by q.language, q.replacing order by q.chosen_at, q.position, q.made_at) else 0 end as turn
    from (
      select v.*, c.channel_id,
        case v.language when 'en' then 0 when 'fr' then 1 else 2 end as priority,
        r.youtube_id as replaces,
        r.youtube_id is not null as replacing
      from ops.tutorial_videos v
      join ops.youtube_channels c on c.language = v.language
      left join lateral (select p.youtube_id from ops.tutorial_videos p
         where p.tutorial = v.tutorial and p.language = v.language and p.youtube_id is not null
         order by p.published_at desc limit 1) r on true
      where v.chosen_at >= ops.tutorial_ticks_from() and v.youtube_id is null
        and not exists (select 1 from ops.tutorial_videos n where n.tutorial = v.tutorial and n.language = v.language
                        and n.made_at > v.made_at)
    ) q
    order by replacing, turn, priority, position, language, made_at
    limit greatest(1, least(coalesce(p_limit, 100), 500))
  ) d
$$;
