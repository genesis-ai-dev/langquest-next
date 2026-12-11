-- The order the publish job puts the chosen tutorial videos up in
-- (server/tutorialPublisher.ts, decision 180 amended 2026-12-11, LAN-300).
-- YouTube's day of units ends the run after about 23 uploads, and the order
-- put every English film first, then every French one: from 1 to 4 December
-- all 92 uploads were English, and a night that films 50 English videos again
-- kept French and Spanish off YouTube for days (47 Spanish films waited, the
-- oldest since 1 December). Now a video with nothing on its channel yet still
-- goes first, English, then French, then the others by their place in the
-- plan, as before; a new film of a video already up waits behind those, and
-- the languages take turns: each language's longest-waiting new film, then
-- each language's next, and so on. The rest of the function is as in
-- migration *_tutorial_old_ticks.sql.
create or replace function public.ops_tutorials_due(p_limit int default 100) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('tutorial', d.tutorial, 'language', d.language, 'sha256', d.sha256, 'title', d.title,
      'description', d.description, 'playlist', d.playlist, 'bytes', d.bytes, 'channelId', d.channel_id, 'replaces', d.replaces)
    order by d.replacing, d.turn, d.priority, d.position, d.language, d.made_at), '[]'::jsonb)
  from (
    select t.*
    from (
      select w.*, w.replaces is not null as replacing,
        case when w.replaces is null then 0
             else row_number() over (partition by w.language, w.replaces is null order by w.chosen_at, w.position, w.made_at) end as turn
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
      ) w
    ) t
    order by t.replacing, t.turn, t.priority, t.position, t.language, t.made_at
    limit greatest(1, least(coalesce(p_limit, 100), 500))
  ) d
$$;
