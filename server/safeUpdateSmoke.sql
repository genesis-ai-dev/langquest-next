-- Every function of this database can run for the API: PostgREST's login loads the library safeupdate, which refuses an
-- UPDATE or a DELETE that has no WHERE ("UPDATE requires a WHERE clause", 21000). The SQL tests run as another login, so
-- they do not see it: public.ops_pulls_keep passed all of them and kept nothing in production (2026-12-31).
-- For a table of one row, write `where one`. Run by npm run db:test.
do $$
declare v text;
begin
  select string_agg(p.pronamespace::regnamespace || '.' || p.proname || ': ' || left(regexp_replace(m[1], '\s+', ' ', 'g'), 80), E'\n') into v
  from pg_proc p
  -- Without its comments and its texts, each statement up to its semicolon.
  cross join lateral regexp_matches(regexp_replace(regexp_replace(p.prosrc, '--[^\n]*', '', 'g'), '''[^'']*''', '''''', 'g'),
    '\m((?:update\s+(?:only\s+)?[a-z_.]+(?:\s+(?:as\s+)?[a-z_]+)?\s+set\s|delete\s+from\s)[^;]*)', 'gi') m
  where p.pronamespace::regnamespace::text in ('public', 'ops', 'diag') and m[1] !~* '\mwhere\M';
  assert v is null, E'these have no WHERE, so the API cannot run them:\n' || v;
end $$;
