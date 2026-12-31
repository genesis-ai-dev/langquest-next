-- The order in which films go up on YouTube is a score: how untrue the film on YouTube is, times the views of the
-- channel (docs/decisions/2026-12-28-the-upload-order-is-a-score.md). READ THAT DECISION BEFORE YOU CHANGE THIS ORDER.
--
-- YouTube takes about 65 films a day for all channels together, and hundreds wait, so each upload must do the most good.
-- Caleb, 2026-12-28: "prioritize making films the greatest number of films to be as truthful as possible."
--
--   score = wrong x (views + 1)
--   wrong: 3 the film on YouTube makes the viewer do the wrong thing, or look for something that is not there;
--          1 the viewer sees a difference, but can still do the task; 0 a viewer does not notice: no upload.
--   views: all views of the language's channel. The 1 keeps a channel with no views yet in the order.
--
-- 1. A video with nothing on YouTube in its language goes first ("Slightly wrong content is better than no content").
-- 2. Then every film with wrong 3, the highest score first. 3. Then every film with wrong 1, the highest score first.
-- Whether a fault of the filming or a change of the app made the film untrue does not matter. No language goes first
-- by its name, and no age of a film is a rule: until today both were.
--
-- ops.tutorial_queue() is the only place that has the order: the upload and the ops dashboard both read it.

-- What Claude said of a film on YouTube beside the newest film of the same video (scripts/tutorial-truth.mjs).
create table ops.tutorial_truth (
  youtube_id text not null check (youtube_id ~ '^[\w-]{6,20}$'),
  -- The newest film that it was compared with.
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  wrong smallint not null check (wrong in (0, 1, 3)),
  why text not null check (char_length(why) between 1 and 300),
  rated_at timestamptz not null default now(),
  run text not null,
  primary key (youtube_id, sha256)
);
alter table ops.tutorial_truth enable row level security;
revoke all on ops.tutorial_truth from public, anon, authenticated;

-- All views of the channel, read by each upload run before the first upload.
alter table ops.youtube_channels add column if not exists views bigint check (views >= 0), add column if not exists views_at timestamptz;

create or replace function public.ops_youtube_viewed(p_channel text, p_views bigint) returns void
language sql security definer set search_path = '' as $$
  update ops.youtube_channels set views = p_views, views_at = now() where channel_id = p_channel
$$;
revoke all on function public.ops_youtube_viewed from public, anon, authenticated;
grant execute on function public.ops_youtube_viewed to service_role;

-- Every film that waits for YouTube, with its score and its place (null: no upload, as a viewer sees no difference).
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
revoke all on function ops.tutorial_queue from public;
comment on function ops.tutorial_queue is 'The upload order of the tutorial videos: score = wrong (3, 1 or 0) x (channel views + 1). Read docs/decisions/2026-12-28-the-upload-order-is-a-score.md before you change it.';

create or replace function public.ops_tutorials_due(p_limit int default 100) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('tutorial', d.tutorial, 'language', d.language, 'sha256', d.sha256, 'title', d.title,
      'description', d.description, 'playlist', d.playlist, 'bytes', d.bytes, 'channelId', d.channel_id, 'replaces', d.replaces) order by d.place), '[]'::jsonb)
  from (
    select q.place, q.channel_id, q.replaces, v.*
    from ops.tutorial_queue() q
    join ops.tutorial_videos v on v.tutorial = q.tutorial and v.language = q.language and v.sha256 = q.sha256
    where q.place is not null
    order by q.place
    limit greatest(1, least(coalesce(p_limit, 100), 500))
  ) d
$$;
revoke all on function public.ops_tutorials_due from public, anon, authenticated;
grant execute on function public.ops_tutorials_due to service_role;

-- The pairs that Claude has not compared yet, the first to go up first (the Worker, for tutorial-review.yml).
create or replace function public.ops_tutorials_unrated(p_limit int default 10) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('tutorial', q.tutorial, 'language', q.language, 'youtubeId', q.replaces,
      'upSha256', q.up_sha256, 'upMadeAt', q.up_made_at, 'sha256', q.sha256) order by q.place), '[]'::jsonb)
  from (select * from ops.tutorial_queue() x where x.replaces is not null and not x.rated order by x.place limit greatest(1, least(coalesce(p_limit, 10), 50))) q
$$;
revoke all on function public.ops_tutorials_unrated from public, anon, authenticated;
grant execute on function public.ops_tutorials_unrated to service_role;

-- One comparison kept. False when the pair no longer waits: another film came in, or it went up.
create or replace function public.ops_tutorial_rated(p_youtube_id text, p_sha256 text, p_wrong int, p_why text, p_run text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from ops.tutorial_queue() q where q.replaces = p_youtube_id and q.sha256 = p_sha256) then return false; end if;
  insert into ops.tutorial_truth as t (youtube_id, sha256, wrong, why, run) values (p_youtube_id, p_sha256, p_wrong, p_why, p_run)
  on conflict (youtube_id, sha256) do update set wrong = excluded.wrong, why = excluded.why, run = excluded.run, rated_at = now();
  return true;
end $$;
revoke all on function public.ops_tutorial_rated from public, anon, authenticated;
grant execute on function public.ops_tutorial_rated to service_role;

-- For the ops dashboard: each film that waits, its score and why. No token and no person.
create or replace function diag.ops_tutorial_queue() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('tutorial', q.tutorial, 'language', q.language, 'sha256', q.sha256, 'place', q.place, 'first', q.replaces is null,
      'wrong', q.wrong, 'why', q.why, 'rated', q.rated, 'views', q.views, 'score', q.score) order by q.place nulls last), '[]'::jsonb)
  from ops.tutorial_queue() q
$$;
revoke all on function diag.ops_tutorial_queue from public;
grant execute on function diag.ops_tutorial_queue to diag_reader;
