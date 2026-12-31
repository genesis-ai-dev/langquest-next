-- A tutorial video that is taken out gives way to the one that has its steps
-- (docs/decisions/2026-12-30-a-video-taken-out-gives-way-to-the-one-with-its-steps.md).
--
-- Caleb Koster, 2026-12-30, of "Join your team with an invite" and "Create an account and sign in": "Take this video out.
-- Where the app shows it, show 'Create your account or join your team'."
--
-- 1. ops.tutorials_replaced says which video is taken out, which one has its steps, and since when that one has them.
-- 2. ops.tutorial_instead() is the video to show in its place in a language: only once a film with the steps is up on
--    YouTube there, so nobody is sent from a video with the steps to an old film without them.
-- 3. From then, the videos page leaves it out, its links go to the other video, and the publish job takes it out of
--    its playlist and unlists it with a line to the other one, as it does with an older version (`tidyChannel`).
-- 4. No more films of it go up, in any language, and the dashboard does not count its films as waiting.
-- To bring a video back, delete its row here and put its script back: nothing of it is deleted.

create table ops.tutorials_replaced (
  tutorial text primary key check (tutorial ~ '^[a-z0-9-]{1,80}$'),
  instead text not null check (instead ~ '^[a-z0-9-]{1,80}$' and instead <> tutorial),
  -- Films of `instead` made from this time on have the steps.
  since timestamptz not null
);
alter table ops.tutorials_replaced enable row level security;
revoke all on ops.tutorials_replaced from public, anon, authenticated;

-- The script with a part for each person merged at this time (pull request 1693).
insert into ops.tutorials_replaced (tutorial, instead, since) values
  ('join-your-team', 'create-your-account-and-look-around', '2026-12-30 04:22:57Z'),
  ('create-an-account', 'create-your-account-and-look-around', '2026-12-30 04:22:57Z');

create function ops.tutorial_instead(p_tutorial text, p_language text) returns text
language sql stable security definer set search_path = '' as $$
  select r.instead from ops.tutorials_replaced r
  where r.tutorial = p_tutorial
    and exists (select 1 from ops.tutorial_videos v where v.tutorial = r.instead and v.language = p_language
      and v.youtube_id is not null and v.made_at >= r.since)
$$;
revoke all on function ops.tutorial_instead from public;

create or replace function public.ops_tutorial_watch(p_tutorial text, p_language text) returns text
language sql stable security definer set search_path = '' as $$
  select youtube_id from ops.tutorial_videos
  where tutorial = coalesce(ops.tutorial_instead(p_tutorial, p_language), p_tutorial) and language = p_language and youtube_id is not null
  order by published_at desc limit 1
$$;

create or replace function public.ops_tutorial_download(p_tutorial text, p_language text) returns text
language sql stable security definer set search_path = '' as $$
  select sha256 from ops.tutorial_videos
  where tutorial = coalesce(ops.tutorial_instead(p_tutorial, p_language), p_tutorial) and language = p_language and chosen_at is not null
  order by made_at desc limit 1
$$;

create or replace function public.ops_tutorial_list(p_language text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('tutorial', v.tutorial, 'sha256', v.sha256, 'title', v.title, 'playlist', v.playlist,
      'seconds', v.seconds, 'bytes', v.bytes, 'youtube', v.youtube) order by v.position, v.tutorial), '[]'::jsonb)
  from (
    select distinct on (t.tutorial) t.tutorial, t.sha256, t.title, t.playlist, t.position, t.seconds, t.bytes,
      exists (select 1 from ops.tutorial_videos y where y.tutorial = t.tutorial and y.language = t.language and y.youtube_id is not null) as youtube
    from ops.tutorial_videos t
    where t.language = p_language and t.chosen_at is not null
    order by t.tutorial, t.made_at desc
  ) v
  where ops.tutorial_instead(v.tutorial, p_language) is null
$$;

-- What is up, for the publish job: a video that gave way is one more older version of the video that has its steps.
create or replace function public.ops_tutorials_up() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('tutorial', n.tutorial, 'language', n.language, 'channelId', c.channel_id,
      'playlist', n.playlist, 'position', n.position, 'youtubeId', n.youtube_id,
      'older', coalesce((select jsonb_agg(o.youtube_id order by o.published_at) from ops.tutorial_videos o
                         where (o.tutorial = n.tutorial or ops.tutorial_instead(o.tutorial, o.language) = n.tutorial)
                           and o.language = n.language and o.youtube_id is not null
                           and o.youtube_id <> n.youtube_id), '[]'::jsonb))
    order by n.language, n.position, n.tutorial), '[]'::jsonb)
  from (
    select distinct on (v.tutorial, v.language) v.tutorial, v.language, v.playlist, v.position, v.youtube_id
    from ops.tutorial_videos v
    where v.youtube_id is not null
    order by v.tutorial, v.language, v.published_at desc
  ) n
  join ops.youtube_channels c on c.language = n.language
  where ops.tutorial_instead(n.tutorial, n.language) is null
$$;

-- The upload order, as it was (20261228193000_tutorial_upload_score.sql), without the videos taken out.
create or replace function ops.tutorial_queue() returns table (
  tutorial text, language text, sha256 text, channel_id text, replaces text, up_sha256 text, up_made_at timestamptz,
  wrong smallint, why text, rated boolean, views bigint, score bigint, place bigint)
language sql stable security definer set search_path = '' as $$
  with waits as (
    select v.tutorial, v.language, v.sha256, v.position, v.made_at, c.channel_id, coalesce(c.views, 0) as views,
      u.youtube_id as replaces, u.sha256 as up_sha256, u.made_at as up_made_at,
      -- A film that is untrue stays untrue when a still newer film comes in, so a 3 holds for every newer film. A 1 holds
      -- until Claude compares again. A 0 holds only for the very film that it was compared with.
      coalesce(t3.wrong, t.wrong, t1.wrong) as said, coalesce(t3.why, t.why, t1.why) as said_why, coalesce(t3.wrong, t.wrong) is not null as rated
    from ops.tutorial_videos v
    join ops.youtube_channels c on c.language = v.language
    left join lateral (select p.youtube_id, p.sha256, p.made_at from ops.tutorial_videos p
       where p.tutorial = v.tutorial and p.language = v.language and p.youtube_id is not null
       order by p.published_at desc limit 1) u on true
    left join ops.tutorial_truth t on t.youtube_id = u.youtube_id and t.sha256 = v.sha256
    left join lateral (select x.wrong, x.why from ops.tutorial_truth x where x.youtube_id = u.youtube_id and x.wrong = 3 order by x.rated_at desc limit 1) t3 on true
    left join lateral (select x.wrong, x.why from ops.tutorial_truth x where x.youtube_id = u.youtube_id and x.wrong = 1 order by x.rated_at desc limit 1) t1 on true
    where v.chosen_at >= ops.tutorial_ticks_from() and v.youtube_id is null
      and not exists (select 1 from ops.tutorials_replaced r where r.tutorial = v.tutorial)
      and not exists (select 1 from ops.tutorial_videos n where n.tutorial = v.tutorial and n.language = v.language and n.made_at > v.made_at)
  ), judged as (
    select w.*,
      -- Before Claude compared the two films: a film made before the filming's highlight was mended (2026-11-01 18:30 UTC)
      -- counts as 3, any other as 1.
      case when w.replaces is null then null when w.said is not null then w.said when w.up_made_at < '2026-11-01 18:30Z' then 3 else 1 end::smallint as wrong
    from waits w
  ), scored as (
    select j.*, coalesce(j.wrong, 1) * (j.views + 1) as value,
      case when j.wrong is null then 0 when j.wrong = 3 then 1 when j.wrong = 1 then 2 end as step
    from judged j
  )
  select s.tutorial, s.language, s.sha256, s.channel_id, s.replaces, s.up_sha256, s.up_made_at, s.wrong, s.said_why,
    s.rated, s.views, case when s.wrong is not null then s.value end,
    case when s.step is not null then row_number() over (order by s.step nulls last, s.value desc, s.up_made_at, s.position, s.language, s.made_at) end
  from scored s
$$;

-- The dashboard's channels, as they were (20261030060000_tutorial_old_ticks.sql), without the videos taken out.
create or replace function diag.ops_tutorials() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'channels', coalesce((select jsonb_agg(jsonb_build_object('channelId', c.channel_id, 'language', c.language, 'title', c.title,
        'connectedAt', c.connected_at, 'section', c.section,
        'branded', c.branded is not null, 'brandFailed', c.brand_failed, 'held', c.held, 'heldAt', c.held_at) order by c.language) from ops.youtube_channels c), '[]'::jsonb),
    'waiting', coalesce((select jsonb_agg(jsonb_build_object('tutorial', w.tutorial, 'language', w.language, 'sha256', w.sha256,
        'title', w.title, 'playlist', w.playlist, 'seconds', w.seconds, 'madeAt', w.made_at,
        'chosenAt', case when w.chosen_at >= ops.tutorial_ticks_from() then w.chosen_at end,
        'failed', w.failed, 'failedAt', w.failed_at, 'replaces', w.replaces) order by w.language, w.position)
      from (
        select distinct on (v.tutorial, v.language) v.*,
          (select p.youtube_id from ops.tutorial_videos p where p.tutorial = v.tutorial and p.language = v.language
           and p.youtube_id is not null order by p.published_at desc limit 1) as replaces
        from ops.tutorial_videos v
        where not exists (select 1 from ops.tutorials_replaced r where r.tutorial = v.tutorial)
        order by v.tutorial, v.language, v.made_at desc
      ) w where w.youtube_id is null), '[]'::jsonb),
    'published', coalesce((select jsonb_agg(jsonb_build_object('language', p.language, 'videos', p.videos, 'latestAt', p.latest)
        order by p.language)
      from (select language, count(distinct tutorial) as videos, max(published_at) as latest
            from ops.tutorial_videos where youtube_id is not null and ops.tutorial_instead(tutorial, language) is null group by language) p), '[]'::jsonb)
  )
$$;
