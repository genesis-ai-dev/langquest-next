-- The lowest version that may still sync rises by itself, per platform
-- (decision 151; docs/decisions/2026-12-10-the-minimum-version-rises-by-itself.md):
-- to the newest store version that has been live for
-- server_config.min_version_after_days (21) days, counted from no earlier than
-- min_version_days_from, the time this began, so no phone is stopped before
-- the app has warned it. min_version_ios and min_version_android stay, as a
-- floor a person sets by hand; the higher of the two applies.
--
-- It never rises to a build that needs a newer iOS or Android than a build
-- below it: a phone that cannot install that build would stop receiving its
-- team's work for good. The floor waits there until a person raises the
-- platform's min_version by hand past that build.

-- The oldest iOS or Android each live build runs on, as its store shows it
-- (apps/web/worker/storeReleases.ts). Every build recorded before now needs
-- iOS 16.4 or Android 7.0: Expo SDK 57 and 58 set iOS 16.4, and React
-- Native 0.86 and 0.88 Android's API level 24.
alter table public.app_releases
  add column min_os text check (min_os ~ '^[0-9]+(\.[0-9]+){0,2}$');
update public.app_releases set min_os = case platform when 'ios' then '16.4' else '7.0' end;

-- How long a version is live before it becomes the minimum (null: only by
-- hand), and the earliest time those days count from.
alter table public.server_config
  add column min_version_after_days int default 21 check (min_version_after_days > 0),
  add column min_version_days_from timestamptz not null default now();

-- The store check also writes the oldest OS the build runs on; a version
-- recorded without one gets it the next time the store shows it.
drop function public.record_app_release(text, text, timestamptz);
create function public.record_app_release(p_platform text, p_version text, p_live_since timestamptz, p_min_os text default null)
returns void language sql security definer set search_path = public as $$
  insert into public.app_releases (platform, version, live_since, min_os)
  values (p_platform, p_version, coalesce(p_live_since, now()), p_min_os)
  on conflict (platform, version) do update set min_os = excluded.min_os
    where public.app_releases.min_os is null and excluded.min_os is not null
$$;
revoke all on function public.record_app_release(text, text, timestamptz, text) from public, anon, authenticated;
grant execute on function public.record_app_release(text, text, timestamptz, text) to service_role;

-- One platform's floor at p_at: the lowest version that may still sync, the
-- version that becomes it next and when, and the build it waits at because
-- that build needs a newer OS than one below it (null when none does).
create function public.version_floor(p_platform text, p_at timestamptz default now())
returns table (min_version text, next_min_version text, next_min_at timestamptz, held_by text)
language sql stable set search_path = public as $$
  with cfg as (
    select case p_platform when 'ios' then c.min_version_ios else c.min_version_android end as manual,
           make_interval(days => c.min_version_after_days) as lag,
           c.min_version_days_from as days_from
    from public.server_config c
  ),
  -- The builds from the newest one at or below the floor set by hand (every
  -- build when none is): what a rise would leave behind, oldest first.
  rel as (
    select a.version, public.version_parts(a.version) as vp, public.version_parts(a.min_os) as os,
           greatest(a.live_since, cfg.days_from) + cfg.lag as rises_at
    from public.app_releases a, cfg
    where a.platform = p_platform and cfg.lag is not null
      and public.version_parts(a.version) >= coalesce((
        select max(public.version_parts(b.version)) from public.app_releases b
        where b.platform = p_platform and public.version_parts(b.version) <= public.version_parts(cfg.manual)), '{}'::int[])
  ),
  walked as (
    select rel.*, min(rel.os) over (order by rel.vp rows between unbounded preceding and 1 preceding) as os_below from rel
  ),
  held as (select w.version, w.vp from walked w where w.os > w.os_below order by w.vp limit 1),
  open as (select w.* from walked w where not exists (select 1 from held h where w.vp >= h.vp)),
  risen as (select o.version, o.vp from open o where o.rises_at <= p_at order by o.vp desc limit 1),
  floor as (
    select case when r.vp > public.version_parts(cfg.manual) then r.version else cfg.manual end as version,
           greatest(r.vp, public.version_parts(cfg.manual)) as vp
    from cfg left join risen r on true
  ),
  nxt as (
    select o.version, o.rises_at from open o, floor f
    where o.vp > f.vp order by o.rises_at, o.vp desc limit 1
  )
  select f.version, n.version, n.rises_at, (select h.version from held h)
  from floor f left join nxt n on true
$$;
revoke all on function public.version_floor(text, timestamptz) from public, anon, authenticated;
grant execute on function public.version_floor(text, timestamptz) to service_role;

-- What the app reads (src/server/appVersions.ts): per platform, the newest
-- live version, since when it is live, the lowest version that may still
-- sync, and the version that becomes it next and when, so the app can say
-- "Update by" first. A build that reads only the first four columns is
-- unchanged.
drop function public.app_versions();
create function public.app_versions()
returns table (platform text, version text, live_since timestamptz, min_version text, next_min_version text, next_min_at timestamptz)
language sql stable security definer set search_path = public as $$
  select p.platform, r.version, r.live_since, f.min_version, f.next_min_version, f.next_min_at
  from (values ('ios'), ('android')) as p(platform)
  cross join lateral public.version_floor(p.platform) f
  left join lateral (
    select a.version, a.live_since from public.app_releases a
    where a.platform = p.platform order by public.version_parts(a.version) desc limit 1
  ) r on true
$$;
revoke all on function public.app_versions() from public, anon;
grant execute on function public.app_versions() to authenticated, service_role;

-- The ops dashboard's fleet section (apps/admin/src/sources/ops.ts): each
-- platform's floor, the next and when, and, where the floor waits at a build
-- that needs a newer OS, that build, the OS it needs and the OS of the floor's
-- own build. Store versions only: no person, phone or organization.
create function diag.ops_version_floor() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'platform', p.platform, 'minVersion', f.min_version,
      'nextMinVersion', f.next_min_version, 'nextMinAt', f.next_min_at,
      'heldBy', f.held_by,
      'heldOs', (select a.min_os from public.app_releases a where a.platform = p.platform and a.version = f.held_by),
      'floorOs', (select a.min_os from public.app_releases a where a.platform = p.platform and a.version = f.min_version)
    ) order by p.platform), '[]'::jsonb)
  from (values ('android'), ('ios')) as p(platform)
  cross join lateral public.version_floor(p.platform) f
$$;
revoke all on function diag.ops_version_floor() from public;
grant execute on function diag.ops_version_floor() to diag_reader;
grant execute on function diag.ops_version_floor() to claude_reader;
