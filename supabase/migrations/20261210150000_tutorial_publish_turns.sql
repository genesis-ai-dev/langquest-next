-- New films of videos already on YouTube take turns between the languages
-- (docs/decisions/0180-tutorial-videos-go-on-youtube-one.md, amended
-- 2026-12-10; LAN-300). YouTube's day of units ends the publish run after
-- about 23 uploads, and the run took English before any French or Spanish
-- film. From 2026-12-01 the nightly filming made about 50 new films a night
-- in each of English, French and Spanish, nearly all new versions of videos
-- already up, so English took each whole day and Spanish films waited from
-- 2026-12-01 on.
--
-- Now a video that is not on YouTube yet still goes first, in the order as
-- before: English, then French, then the other languages, each by its place
-- in the plan. A new version of a video already up comes after those, and
-- the languages take turns: each language's first such version (by its place
-- in the plan), then each one's second, and so on, English before French
-- before the others in each turn. No row changes; only the order the job
-- reads changes.

create or replace function public.ops_tutorials_due(p_limit int default 100) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('tutorial', d.tutorial, 'language', d.language, 'sha256', d.sha256, 'title', d.title,
      'description', d.description, 'playlist', d.playlist, 'bytes', d.bytes, 'channelId', d.channel_id, 'replaces', d.replaces)
    order by d.replacing, d.turn, d.priority, d.position, d.language, d.made_at), '[]'::jsonb)
  from (
    select t.*
    from (
      select w.*,
        -- A video not up yet has no turn; a new version of one up is its language's first, second, … by place.
        case when w.replacing then row_number() over (partition by w.language, w.replacing order by w.position, w.made_at) else 0 end as turn
      from (
        select v.*, c.channel_id,
          case v.language when 'en' then 0 when 'fr' then 1 else 2 end as priority,
          r.youtube_id as replaces,
          r.youtube_id is not null as replacing
        from ops.tutorial_videos v
        join ops.youtube_channels c on c.language = v.language
        left join lateral (
          select p.youtube_id from ops.tutorial_videos p
          where p.tutorial = v.tutorial and p.language = v.language and p.youtube_id is not null
          order by p.published_at desc limit 1
        ) r on true
        where v.chosen_at >= ops.tutorial_ticks_from() and v.youtube_id is null
          and not exists (select 1 from ops.tutorial_videos n where n.tutorial = v.tutorial and n.language = v.language
                          and n.made_at > v.made_at)
      ) w
    ) t
    order by t.replacing, t.turn, t.priority, t.position, t.language, t.made_at
    limit greatest(1, least(coalesce(p_limit, 100), 500))
  ) d
$$;
