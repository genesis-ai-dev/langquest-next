-- The order the publish job puts the chosen tutorial videos up in
-- (server/tutorialPublisher.ts, decision 180 amended 2026-12-12, LAN-300).
-- YouTube's day of units ends the morning's run after about 23 uploads
-- (youtube_quotaExceeded), and the order put every English film first, then
-- every French one: from 1 to 4 December all 92 uploads were English, and
-- from 9 to 11 December no Spanish film went up while 47 waited, the oldest
-- chosen on 1 December. Now a video with nothing on its channel yet still
-- goes first, English, then French, then the others by their place in the
-- plan, as before; a new film of a video already up waits behind those, and
-- the languages take turns among those films: each language's
-- longest-waiting one (its turn 1), then each language's next (turn 2), and
-- so on. What is due is as in migration *_tutorial_old_ticks.sql.
create or replace function public.ops_tutorials_due(p_limit int default 100) returns jsonb
language sql stable security definer set search_path = '' as $$
  with due as (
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
  ),
  turns as (
    -- A new film's turn: how many of its language's new films waited as long or longer, itself included.
    select d.*, d.replaces is not null as replacing,
      case when d.replaces is null then 0
           else (select count(*) from due o
                 where o.language = d.language and o.replaces is not null
                   and (o.chosen_at, o.position, o.made_at, o.tutorial) <= (d.chosen_at, d.position, d.made_at, d.tutorial)) end as turn
    from due d
  )
  select coalesce(jsonb_agg(jsonb_build_object('tutorial', t.tutorial, 'language', t.language, 'sha256', t.sha256, 'title', t.title,
      'description', t.description, 'playlist', t.playlist, 'bytes', t.bytes, 'channelId', t.channel_id, 'replaces', t.replaces)
    order by t.replacing, t.turn, t.priority, t.position, t.language, t.made_at), '[]'::jsonb)
  from (
    select * from turns u
    order by u.replacing, u.turn, u.priority, u.position, u.language, u.made_at
    limit greatest(1, least(coalesce(p_limit, 100), 500))
  ) t
$$;
