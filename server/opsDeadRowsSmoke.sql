-- The Database page's dead share after a restart (LAN-572). A restart of the
-- database without a clean stop starts the statistics' live and dead counts
-- again from zero, while each table keeps its rows. The dead share must still
-- be the table's: a big table with a few updates since the restart is not
-- "mostly dead rows", and a table emptied by a delete still is.
--
-- The statistics move only when a transaction commits, so this file commits
-- its writes, in a schema of its own that it drops at the end; it starts by
-- dropping what a failed run left. Resetting one table's counts, as a restart
-- does to all of them, needs a superuser: db-test.mjs runs this file as
-- supabase_admin. Autovacuum stays off on both tables, or its round could
-- clean them in the middle. Each table is about 30 MB, so both are among the
-- 10 largest tables ops_database lists.
\set ON_ERROR_STOP on
drop schema if exists ops_dead_rows_smoke cascade;
create schema ops_dead_rows_smoke;
create table ops_dead_rows_smoke.restarted (id int primary key, pad text) with (autovacuum_enabled = false);
create table ops_dead_rows_smoke.emptied (id int primary key, pad text) with (autovacuum_enabled = false);
alter table ops_dead_rows_smoke.restarted alter column pad set storage plain;
alter table ops_dead_rows_smoke.emptied alter column pad set storage plain;
insert into ops_dead_rows_smoke.restarted select i, repeat(md5(i::text), 45) from generate_series(1, 20000) i;
insert into ops_dead_rows_smoke.emptied select i, repeat(md5(i::text), 45) from generate_series(1, 20000) i;
-- The inserts' counts reach the statistics before analyze sets them, or they count twice.
select pg_stat_force_next_flush();
select pg_sleep(0.1);
analyze ops_dead_rows_smoke.restarted;
analyze ops_dead_rows_smoke.emptied;

-- 1. The restart: the counts start again, then the import job updates 6 000 of the 20 000 rows.
select pg_stat_reset_single_table_counters('ops_dead_rows_smoke.restarted'::regclass);
update ops_dead_rows_smoke.restarted set pad = pad where id <= 6000;
-- 2. A table a job emptied, which no vacuum has cleaned yet.
delete from ops_dead_rows_smoke.emptied;
select pg_stat_force_next_flush();
select pg_sleep(0.1);

do $$
declare v jsonb := diag.ops_database(); r jsonb; e jsonb; s record;
begin
  select n_live_tup, n_dead_tup into s from pg_catalog.pg_stat_user_tables where relid = 'ops_dead_rows_smoke.restarted'::regclass;
  if s.n_live_tup <> 0 or s.n_dead_tup < 6000 then raise exception 'setup: the counts after the restart are %', s; end if;
  select x into r from jsonb_array_elements(v->'tables') x where x->>'name' = 'ops_dead_rows_smoke.restarted';
  select x into e from jsonb_array_elements(v->'tables') x where x->>'name' = 'ops_dead_rows_smoke.emptied';
  if r is null or e is null then raise exception 'setup: the smoke tables are not among the largest: %', v->'tables'; end if;

  -- The Database page's line (apps/admin/src/sources/ops.ts deadRowsLine): 30% dead, of at least 10 000 rows.
  if (r->>'rows')::bigint < 10000 or (r->>'deadRatio')::numeric >= 0.3 then
    raise exception 'a table of 20000 rows with 6000 dead since a restart shows %: the Database page calls it mostly dead rows', r;
  end if;
  if (e->>'rows')::bigint < 10000 or (e->>'deadRatio')::numeric < 0.99 then
    raise exception 'a table emptied by a delete shows %: the Database page no longer says it waits for vacuum', e;
  end if;
end $$;

drop schema ops_dead_rows_smoke cascade;
