-- The order the publish job puts the chosen tutorial videos up in
-- (server/tutorialPublisher.ts, decisions.md 180 amended 2026-12-14). It put
-- up every English film, then every French one, then the rest. YouTube's day
-- of units ends after about 23 uploads, and from 2026-12-08 to 12-11 the
-- nightly filming made 23 to 73 English and French films a night, nearly all
-- new versions of videos already up. So no Spanish film went up from Dec 9 to
-- Dec 13, and 47 waited, the oldest chosen on Dec 1 (LAN-300).
--
-- Now a video with nothing on YouTube yet still goes first, English, then
-- French, then the rest by their place in the plan, as before. A new version
-- of a video already up takes turns: each language's first, English first in
-- each turn, then each language's second, and so on. A language with many new
-- versions no longer keeps the others' new versions waiting for days.
-- Everything else is as before (migration *_tutorial_old_ticks.sql).
create or replace function public.ops_tutorials_due(p_limit int default 100) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('tutorial', d.tutorial, 'language', d.language, 'sha256', d.sha256, 'title', d.title,
      'description', d.description, 'playlist', d.playlist, 'bytes', d.bytes, 'channelId', d.channel_id, 'replaces', d.replaces)
    order by d.replaces is not null, d.turn, d.priority, d.position, d.language, d.made_at), '[]'::jsonb)
  from (
    select r.*,
      -- A new version's turn: 1 for its language's first in the plan's order, 2 for the second; 0 for a video not up yet.
      case when r.replaces is null then 0
        else row_number() over (partition by r.language, r.replaces is null order by r.position, r.made_at) end as turn
    from (
      select v.*, c.channel_id,
        case v.language when 'en' then 0 when 'fr' then 1 else 2 end as priority,
        (select p.youtube_id from ops.tutorial_videos p
         where p.tutorial = v.tutorial and p.language = v.language and p.youtube_id is not null
         order by p.published_at desc limit 1) as replaces
      from ops.tutorial_videos v
      join ops.youtube_channels c on c.language = v.language
      where v.chosen_at >= ops.tutorial_ticks_from() and v.youtube_id is null
        and not exists (select 1 from ops.tutorial_videos n where n.tutorial = v.tutorial and n.language = v.language
                        and n.made_at > v.made_at)
    ) r
    order by r.replaces is not null, turn, r.priority, r.position, r.language, r.made_at
    limit greatest(1, least(coalesce(p_limit, 100), 500))
  ) d
$$;
