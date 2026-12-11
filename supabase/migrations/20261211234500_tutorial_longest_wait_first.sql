-- The order the publish job puts the chosen tutorial videos up in
-- (server/tutorialPublisher.ts, decisions.md 180 amended 2026-12-11): the
-- video that has waited longest goes first, in every language. It went
-- English, then French, then the rest (migration *_tutorial_publish_order.sql).
-- The nightly films give English and French more new versions each night than
-- YouTube's day allows (about 23 uploads), so from 2026-12-08 no Spanish video
-- went up, and the Spanish videos that waited showed the app of three weeks
-- before (LAN-295).
--
-- A video waits from the first choice of a version made since the one up on
-- YouTube (or of any version, while none is up), not from its newest version's
-- choice: the nightly film makes a new version of a changed video each night,
-- and only the newest goes up (migration *_tutorial_newest_due.sql), so the
-- newest's own choice would start the wait again each night. A tick from
-- before the wide films counts as no choice, as before (*_tutorial_old_ticks.sql).
-- Then the plan's order, as before. Nothing else changes: which versions are
-- due and the version each replaces are as in *_tutorial_old_ticks.sql.
create or replace function public.ops_tutorials_due(p_limit int default 100) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('tutorial', d.tutorial, 'language', d.language, 'sha256', d.sha256, 'title', d.title,
      'description', d.description, 'playlist', d.playlist, 'bytes', d.bytes, 'channelId', d.channel_id, 'replaces', d.replaces)
    order by d.waiting_since, d.position, d.language, d.made_at), '[]'::jsonb)
  from (
    select v.*, c.channel_id, up.youtube_id as replaces,
      (select min(w.chosen_at) from ops.tutorial_videos w
       where w.tutorial = v.tutorial and w.language = v.language and w.youtube_id is null
         and w.chosen_at >= ops.tutorial_ticks_from()
         and (up.made_at is null or w.made_at >= up.made_at)) as waiting_since
    from ops.tutorial_videos v
    join ops.youtube_channels c on c.language = v.language
    left join lateral (
      select p.youtube_id, p.made_at from ops.tutorial_videos p
      where p.tutorial = v.tutorial and p.language = v.language and p.youtube_id is not null
      order by p.published_at desc limit 1
    ) up on true
    where v.chosen_at >= ops.tutorial_ticks_from() and v.youtube_id is null
      and not exists (select 1 from ops.tutorial_videos n where n.tutorial = v.tutorial and n.language = v.language
                      and n.made_at > v.made_at)
    order by waiting_since, v.position, v.language, v.made_at
    limit greatest(1, least(coalesce(p_limit, 100), 500))
  ) d
$$;
revoke all on function public.ops_tutorials_due from public, anon, authenticated;
grant execute on function public.ops_tutorials_due to service_role;
