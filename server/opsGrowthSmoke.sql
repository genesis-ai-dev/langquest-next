-- The ops dashboard's new people and retention (migration 20261226211500_ops_growth.sql): who counts as
-- one person, whose accounts are left out, each week's people and the ones who stay, and that the page's
-- read names nobody. Run by `npm run db:test`. Repeatable; every write rolls back. Assertions are about
-- what this script adds, on weeks long before any other row's, so they hold on a database with data.
\set ON_ERROR_STOP on
begin;

-- Weeks well inside what a run counts, from a Monday: w0, w0 + 7, w0 + 14 days.
create temp table og_days on commit drop as select date_trunc('week', now() at time zone 'utc')::date - 28 as w0;
create temp table og_before on commit drop as select g.* from diag.growth_starts g;

insert into auth.users (id, email, created_at)
select ('0f000000-0000-0000-0000-00000000000' || x.n)::uuid, x.mail, (d.w0 + x.day)::timestamp at time zone 'utc' + interval '12 hours'
from og_days d, (values
  ('1', 'og-ana@example.org', 0),        -- new, comes back the week after, not the third
  ('2', 'og-ana2@example.org', 1),       -- the same person's second account
  ('3', 'og-ben@example.org', 0),        -- from v2, comes back only in the third week
  ('4', 'og-dev@frontierrnd.com', 0),    -- ours, by the email
  ('5', 'og-guest@example.org', 0),      -- only in an organization of ours
  ('6', 'og-quiet@example.org', 2),      -- made an account and never used it
  ('7', 'og-ana7@example.org', 9)        -- the same name, over 7 days after the last: another person
) x(n, mail, day);
insert into public.profiles (id, display_name)
select ('0f000000-0000-0000-0000-00000000000' || x.n), x.name from (values
  ('1', 'Og Ana'), ('2', '  og  ana '), ('3', 'Og Ben'), ('4', 'Og Dev'), ('5', 'Og Guest'), ('6', 'Og Quiet'), ('7', 'Og Ana'),
  -- v2 names them and they have no account here.
  ('8', 'Og Waiting')) x(n, name)
on conflict (id) do update set display_name = excluded.display_name;
insert into v2_import.arrivals (profile_id, projects) values ('0f000000-0000-0000-0000-000000000003', '[]');
insert into public.org_bootstraps (org_id, actor_id) values ('og-ours', '0f000000-0000-0000-0000-000000000004'), ('og-org', '0f000000-0000-0000-0000-000000000001');
insert into public.org_memberships (org_id, profile_id, scope_key, scope_level, role_id, removed)
values ('og-ours', '0f000000-0000-0000-0000-000000000005', 'org', 'org', 'org_admin', false),
       ('og-org', '0f000000-0000-0000-0000-000000000001', 'org', 'org', 'org_admin', false);

insert into diag.installs (install_id, profile_id, context) values ('og-install', '0f000000-0000-0000-0000-000000000001', '{"os":"web"}');
insert into diag.records (id, install_id, delivered_by, org_id, stream_id, kind, at, received_at, n, t)
select 'og-' || row_number() over (), 'og-install', '0f000000-0000-0000-0000-00000000000' || x.who, 'og-org', x.stream, x.kind,
       (d.w0 + x.day)::timestamp at time zone 'utc' + interval '13 hours',
       -- One arrives late, from a phone that was offline: the week it was made has it.
       (d.w0 + x.day + x.late)::timestamp at time zone 'utc' + interval '13 hours', x.n::jsonb, x.t::jsonb
from og_days d, (values
  ('1', 'og-L', 'open', 0, 0, '{"ms":5}', '{}'),
  ('2', 'og-L', 'sync', 8, 9, '{"pushed":3}', '{}'),
  ('3', '_org', 'auth', 0, 0, '{}', '{"op":"v2","outcome":"ok"}'),
  ('3', 'og-L', 'audio', 15, 0, '{"takes":2}', '{}'),
  ('4', 'og-L', 'open', 0, 0, '{"ms":5}', '{}'),
  ('5', 'og-L', 'open', 0, 0, '{"ms":5}', '{}'),
  -- What an app left open does by itself is no use.
  ('6', '_org', 'sync', 7, 0, '{"pushed":0}', '{}'),
  ('6', '_org', 'auth', 7, 0, '{}', '{"op":"renew","outcome":"ok"}')
) x(who, stream, kind, day, late, n, t);

do $$
declare w date := (select w0 from og_days); v jsonb; r record; b record;
begin
  v := diag.growth_fill();
  if v ? 'error' or (v->>'ours')::int < 2 or (v->>'v2Here')::int < 1 or (v->>'v2Waiting')::int < 1 then raise exception 'growth_fill: %', v; end if;
  if (select count(distinct a.person) from diag.growth_accounts() a where a.account like '0f000000-0000-0000-0000-00000000000%') <> 4 then
    raise exception 'growth_accounts: %', (select jsonb_agg(a) from diag.growth_accounts() a where a.account like '0f000000%');
  end if;
  select g.* into r from diag.growth_starts g where g.start_week = w and not g.v2;
  select coalesce(sum(o.people), 0) as people, coalesce(sum(o.joined), 0) as joined, coalesce(sum(o.opened), 0) as opened, coalesce(sum(o.worked), 0) as worked, coalesce(sum(o.again), 0) as again
    into b from og_before o where o.start_week = w and not o.v2;
  -- Ana (two accounts) and Quiet: Ana opened a language, sent work, and came back.
  if (r.people - b.people, r.joined - b.joined, r.opened - b.opened, r.worked - b.worked, r.again - b.again) <> (2, 1, 1, 1, 1) then raise exception 'new people: % before %', r, b; end if;
  select g.* into r from diag.growth_starts g where g.start_week = w and g.v2;
  select coalesce(sum(o.people), 0) as people, coalesce(sum(o.worked), 0) as worked, coalesce(sum(o.again), 0) as again into b from og_before o where o.start_week = w and o.v2;
  if (r.people - b.people, r.worked - b.worked, r.again - b.again) <> (1, 1, 1) then raise exception 'people from v2: % before %', r, b; end if;
  -- The same count again changes nothing.
  perform diag.growth_fill();
  if (select g.people from diag.growth_starts g where g.start_week = w and g.v2) <> r.people then raise exception 'growth_fill counted twice'; end if;
  if (select count(*) from diag.job_runs j where j.job = 'ops_growth' and j.outcome = 'ok' and j.received_at >= now()) < 2 then raise exception 'ops_growth left no run'; end if;
end $$;

-- Each week's people. This script's rows are the only use in a fresh database; where there is other data, at least ours.
do $$
declare w date := (select w0 from og_days);
  good boolean;
begin
  select bool_and(coalesce((select g.active >= x.active and g.kept >= x.kept and g.stopped >= x.stopped
                            from diag.growth_weeks g where g.week = w + x.day and g.start_week = w and g.v2 = x.v2), false)) into good
  from (values (0, false, 1, 0, 0), (7, false, 1, 1, 0), (14, false, 0, 0, 1), (0, true, 1, 0, 0), (7, true, 0, 0, 1), (14, true, 1, 0, 0), (21, true, 0, 0, 1)) x(day, v2, active, kept, stopped);
  if not good then raise exception 'growth_weeks: %', (select jsonb_agg(g order by g.week) from diag.growth_weeks g where g.start_week = w); end if;
end $$;

-- The page's read, as diag_reader, who can read neither the tables nor the accounts, and names nobody.
grant diag_reader to postgres;
set role diag_reader;
do $$
declare v jsonb := diag.ops_growth();
begin
  if v->>'countedAt' is null or v->>'thisWeek' is null or jsonb_array_length(v->'starts') < 2 or jsonb_array_length(v->'weeks') < 5
     or (v->>'people')::int < 4 or (v->>'accounts')::int < 5 then raise exception 'ops_growth: %', v; end if;
  if v::text ~* '(0f000000-0000|Og Ana|example\.org)' then raise exception 'ops_growth names someone'; end if;
  begin perform 1 from diag.growth_starts; raise exception 'diag_reader read diag.growth_starts'; exception when insufficient_privilege then null; end;
  begin perform diag.growth_accounts(); raise exception 'diag_reader listed the accounts'; exception when insufficient_privilege then null; end;
  begin perform diag.growth_fill(); raise exception 'diag_reader ran the count'; exception when insufficient_privilege then null; end;
end $$;
reset role;

do $$
begin
  if has_function_privilege('anon', 'diag.ops_growth()', 'execute') or has_function_privilege('authenticated', 'diag.ops_growth()', 'execute')
     or has_function_privilege('claude_reader', 'diag.growth_accounts()', 'execute') then
    raise exception 'the growth counts are open too wide';
  end if;
end $$;

rollback;
