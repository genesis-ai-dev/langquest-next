-- The order the publish job puts the chosen tutorial videos up in
-- (server/tutorialPublisher.ts, decisions.md 180, amended 2026-12-04 as a
-- draft fix for LAN-295): a video not yet on its channel first, English,
-- then French, then the other languages in turn, as before; then each new
-- version of a video already up, the one whose version on YouTube is the
-- oldest first.
--
-- Every video was up in every language by 2026-11-30, so all that is due
-- are new films of videos already up. The filming makes a new film of each
-- video whose screens changed, most nights in English, French and Spanish
-- (about 50 a language on a night the screens changed), and a day of
-- YouTube's units puts up about 23 new versions. English went first, so each
-- day's units went to English videos replaced the day before: from
-- 2026-12-02 to 2026-12-04 the job put up 23 English versions each run and
-- no French or Spanish one, and 44 French and 47 Spanish new films waited
-- with the screens of late November on YouTube. With the oldest first, each
-- language's videos take their turn, and none waits longer than the time the
-- day's units take to go round. No row changes.

create or replace function public.ops_tutorials_due(p_limit int default 100) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('tutorial', d.tutorial, 'language', d.language, 'sha256', d.sha256, 'title', d.title,
      'description', d.description, 'playlist', d.playlist, 'bytes', d.bytes, 'channelId', d.channel_id, 'replaces', d.replaces)
    order by d.up_since, d.priority, d.position, d.language, d.made_at), '[]'::jsonb)
  from (
    select v.*, c.channel_id,
      case v.language when 'en' then 0 when 'fr' then 1 else 2 end as priority,
      p.youtube_id as replaces,
      -- When the version this one replaces went up; a video not up yet goes before every new version.
      coalesce(p.published_at, '-infinity'::timestamptz) as up_since
    from ops.tutorial_videos v
    join ops.youtube_channels c on c.language = v.language
    left join lateral (
      select o.youtube_id, o.published_at from ops.tutorial_videos o
      where o.tutorial = v.tutorial and o.language = v.language and o.youtube_id is not null
      order by o.published_at desc limit 1
    ) p on true
    where v.chosen_at >= ops.tutorial_ticks_from() and v.youtube_id is null
      and not exists (select 1 from ops.tutorial_videos n where n.tutorial = v.tutorial and n.language = v.language
                      and n.made_at > v.made_at)
    order by up_since, priority, v.position, v.language, v.made_at
    limit greatest(1, least(coalesce(p_limit, 100), 500))
  ) d
$$;
revoke all on function public.ops_tutorials_due from public, anon, authenticated;
grant execute on function public.ops_tutorials_due to service_role;
