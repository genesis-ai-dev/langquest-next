-- The order the publish job puts the chosen tutorial videos up in
-- (server/tutorialPublisher.ts, decisions.md 180 amended 2026-12-14): the
-- video that has waited the most days goes first, in any language; among
-- those that began to wait on the same day, English, then French, then the
-- rest by their place in the plan, as before. YouTube lets the project put up
-- about 23 videos a morning, and in December the nightly filmed more new
-- versions than that in English and French alone, so from 2026-12-09 no
-- Spanish video went up, and 47 waited up to 14 days (LAN-295). A video waits
-- from its oldest version made since its last one went up: a newer version
-- filmed each night does not send it to the back.
create or replace function public.ops_tutorials_due(p_limit int default 100) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('tutorial', d.tutorial, 'language', d.language, 'sha256', d.sha256, 'title', d.title,
      'description', d.description, 'playlist', d.playlist, 'bytes', d.bytes, 'channelId', d.channel_id, 'replaces', d.replaces)
    order by d.waiting_day, d.priority, d.position, d.language, d.made_at), '[]'::jsonb)
  from (
    select v.*, c.channel_id, r.replaces,
      case v.language when 'en' then 0 when 'fr' then 1 else 2 end as priority,
      date_trunc('day', w.waiting_since at time zone 'UTC') as waiting_day
    from ops.tutorial_videos v
    join ops.youtube_channels c on c.language = v.language
    left join lateral (
      select p.youtube_id as replaces, p.made_at as up_made_at from ops.tutorial_videos p
      where p.tutorial = v.tutorial and p.language = v.language and p.youtube_id is not null
      order by p.published_at desc limit 1) r on true
    cross join lateral (
      select coalesce(min(o.made_at), v.made_at) as waiting_since from ops.tutorial_videos o
      where o.tutorial = v.tutorial and o.language = v.language and o.youtube_id is null
        and o.made_at > coalesce(r.up_made_at, '-infinity'::timestamptz)) w
    where v.chosen_at >= ops.tutorial_ticks_from() and v.youtube_id is null
      and not exists (select 1 from ops.tutorial_videos n where n.tutorial = v.tutorial and n.language = v.language
                      and n.made_at > v.made_at)
    order by waiting_day, priority, v.position, v.language, v.made_at
    limit greatest(1, least(coalesce(p_limit, 100), 500))
  ) d
$$;
revoke all on function public.ops_tutorials_due from public, anon, authenticated;
grant execute on function public.ops_tutorials_due to service_role;
