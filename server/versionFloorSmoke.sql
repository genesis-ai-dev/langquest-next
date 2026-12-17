-- The lowest version that may still sync, risen by itself (migration
-- *_version_floor.sql, docs/decisions/2026-12-10-the-minimum-version-rises-by-itself.md):
-- per platform, the newest store version live for min_version_after_days,
-- never a build that needs a newer OS than one below it, never below the
-- floor set by hand, and what the app reads. Run by `npm run db:test`.
-- Repeatable; every write rolls back.
\set ON_ERROR_STOP on
begin;

delete from public.app_releases;
update public.server_config set min_version_ios = '0', min_version_android = '0',
  min_version_after_days = 21, min_version_days_from = '2026-01-01T00:00:00Z';

-- iPhone: two builds on iOS 16.4, one whose OS the store has not shown yet,
-- then one that needs iOS 17. Android: two builds on 7.0, one recorded the
-- old way, with three arguments.
select public.record_app_release('ios', '2026.1001.900', '2026-10-01T09:00:00Z', '16.4');
select public.record_app_release('ios', '2026.1101.900', '2026-11-01T09:00:00Z', '16.4');
select public.record_app_release('ios', '2026.1120.900', '2026-11-20T09:00:00Z', null);
select public.record_app_release('ios', '2026.1201.900', '2026-12-01T09:00:00Z', '17.0');
select public.record_app_release('android', '2026.1005.900', '2026-10-05T09:00:00Z', '7.0');
select public.record_app_release('android', '2026.1110.900', '2026-11-10T09:00:00Z');

-- 1. A version becomes the minimum 21 days after it went live; the next one
-- waits its own 21 days, and the app is told which and when.
do $$ declare f record; begin
  select * into f from public.version_floor('ios', '2026-11-21T09:00:00Z');
  if f.min_version is distinct from '2026.1001.900' or f.next_min_version is distinct from '2026.1101.900'
     or f.next_min_at is distinct from '2026-11-22T09:00:00Z'::timestamptz then
    raise exception '1. on 21 November: %', row_to_json(f);
  end if;
  select * into f from public.version_floor('ios', '2026-11-22T09:00:00Z');
  if f.min_version is distinct from '2026.1101.900' or f.next_min_version is distinct from '2026.1120.900'
     or f.next_min_at is distinct from '2026-12-11T09:00:00Z'::timestamptz then
    raise exception '1. on 22 November: %', row_to_json(f);
  end if;
  select * into f from public.version_floor('android', '2026-11-21T09:00:00Z');
  if f.min_version is distinct from '2026.1005.900' or f.next_min_version is distinct from '2026.1110.900'
     or f.next_min_at is distinct from '2026-12-01T09:00:00Z'::timestamptz or f.held_by is not null then
    raise exception '1. Android on 21 November: %', row_to_json(f);
  end if;
end $$;

-- 2. It never rises to a build that needs a newer OS than one below it: it
-- waits at the build before, says which build holds it, and names no next.
do $$ declare f record; begin
  select * into f from public.version_floor('ios', '2026-12-30T00:00:00Z');
  if f.min_version is distinct from '2026.1120.900' or f.next_min_version is not null or f.held_by is distinct from '2026.1201.900' then
    raise exception '2. held at iOS 17: %', row_to_json(f);
  end if;
end $$;

-- 3. A person raises it past that build by hand, and it rises by itself
-- again from there.
select public.record_app_release('ios', '2026.1215.900', '2026-12-15T09:00:00Z', '17.0');
update public.server_config set min_version_ios = '2026.1201.900';
do $$ declare f record; begin
  select * into f from public.version_floor('ios', '2026-12-30T00:00:00Z');
  if f.min_version is distinct from '2026.1201.900' or f.next_min_version is distinct from '2026.1215.900'
     or f.next_min_at is distinct from '2027-01-05T09:00:00Z'::timestamptz or f.held_by is not null then
    raise exception '3. past iOS 17 by hand: %', row_to_json(f);
  end if;
  select * into f from public.version_floor('ios', '2027-01-06T00:00:00Z');
  if f.min_version is distinct from '2026.1215.900' or f.next_min_version is not null then
    raise exception '3. after the next 21 days: %', row_to_json(f);
  end if;
end $$;
update public.server_config set min_version_ios = '0';

-- 4. A floor set by hand above every build stands; one below what has risen
-- does not lower it.
update public.server_config set min_version_android = '2026.1200';
do $$ declare f record; begin
  select * into f from public.version_floor('android', '2026-11-21T09:00:00Z');
  if f.min_version is distinct from '2026.1200' or f.next_min_version is not null then
    raise exception '4. by hand above every build: %', row_to_json(f);
  end if;
end $$;
update public.server_config set min_version_android = '2026.1005.900';
do $$ declare f record; begin
  select * into f from public.version_floor('android', '2026-12-02T00:00:00Z');
  if f.min_version is distinct from '2026.1110.900' then raise exception '4. risen past the floor by hand: %', row_to_json(f); end if;
end $$;
update public.server_config set min_version_android = '0';

-- 5. The days count from no earlier than min_version_days_from, so a build
-- live for months when this began becomes the minimum only 21 days later;
-- the newest of those that rise together is the next.
update public.server_config set min_version_days_from = '2026-11-15T00:00:00Z';
do $$ declare f record; begin
  select * into f from public.version_floor('ios', '2026-11-21T09:00:00Z');
  if f.min_version is distinct from '0' or f.next_min_version is distinct from '2026.1101.900'
     or f.next_min_at is distinct from '2026-12-06T00:00:00Z'::timestamptz then
    raise exception '5. counted from 15 November: %', row_to_json(f);
  end if;
end $$;
update public.server_config set min_version_days_from = '2026-01-01T00:00:00Z';

-- 6. With no days set it rises only by hand.
update public.server_config set min_version_after_days = null, min_version_ios = '2026.1001.900';
do $$ declare f record; begin
  select * into f from public.version_floor('ios', '2026-12-30T00:00:00Z');
  if f.min_version is distinct from '2026.1001.900' or f.next_min_version is not null or f.held_by is not null then
    raise exception '6. by hand only: %', row_to_json(f);
  end if;
end $$;
update public.server_config set min_version_after_days = 21, min_version_ios = '0';

-- 7. The store check fills in an OS it had not shown, and never changes one
-- it had.
select public.record_app_release('ios', '2026.1120.900', null, '16.4');
select public.record_app_release('ios', '2026.1001.900', null, '15.0');
do $$ begin
  if (select min_os from public.app_releases where platform = 'ios' and version = '2026.1120.900') is distinct from '16.4' then
    raise exception '7. an OS the store shows later is kept';
  end if;
  if (select min_os from public.app_releases where platform = 'ios' and version = '2026.1001.900') is distinct from '16.4' then
    raise exception '7. a known OS changed';
  end if;
  if (select live_since from public.app_releases where platform = 'ios' and version = '2026.1001.900') <> '2026-10-01T09:00:00Z' then
    raise exception '7. seeing a version again changed when it went live';
  end if;
end $$;

-- 8. A signed-in phone reads app_versions(): each platform's newest live
-- version and the floor as version_floor() has it now. It may not run
-- version_floor() or record_app_release() itself.
do $$ declare a record; f record; begin
  for a in select * from public.app_versions() loop
    select * into f from public.version_floor(a.platform);
    if a.min_version is distinct from f.min_version or a.next_min_version is distinct from f.next_min_version
       or a.next_min_at is distinct from f.next_min_at then
      raise exception '8. app_versions() and version_floor() differ for %: % against %', a.platform, row_to_json(a), row_to_json(f);
    end if;
    if a.version is distinct from (case a.platform when 'ios' then '2026.1215.900' else '2026.1110.900' end) then
      raise exception '8. the newest live % version: %', a.platform, a.version;
    end if;
  end loop;
end $$;
set local role authenticated;
do $$ begin
  if (select count(*) from public.app_versions() where min_version is not null) <> 2 then raise exception '8. one row per platform'; end if;
end $$;
do $$ begin
  perform public.version_floor('ios');
  raise exception '8. a signed-in caller ran version_floor()';
exception when insufficient_privilege then null;
end $$;
do $$ begin
  perform public.record_app_release('ios', '2026.1231.900', null, null);
  raise exception '8. a signed-in caller ran record_app_release()';
exception when insufficient_privilege then null;
end $$;
reset role;

-- 9. The ops dashboard reads both platforms' floors as diag_reader, with the
-- build the iPhone floor waits at (from the floors set by hand, now '0') and
-- the OS each needs. Today is past 22 November 2026, so the floor is a build
-- on iOS 16.4.
grant diag_reader to postgres;
set local role diag_reader;
do $$ declare v jsonb := diag.ops_version_floor(); ios jsonb; begin
  if jsonb_array_length(v) <> 2 then raise exception '9. two platforms: %', v; end if;
  select e into ios from jsonb_array_elements(v) e where e->>'platform' = 'ios';
  if ios->>'heldBy' is distinct from '2026.1201.900' or ios->>'heldOs' is distinct from '17.0' or ios->>'floorOs' is distinct from '16.4' then
    raise exception '9. the iPhone floor as the dashboard reads it: %', ios;
  end if;
end $$;
reset role;

rollback;
