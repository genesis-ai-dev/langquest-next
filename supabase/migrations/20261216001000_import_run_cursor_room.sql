-- A run's cursor holds up to 256 KB, not 64 KB (LAN-2, 2026-12-16).
--
-- The UBS pictures run keeps, in its cursor, the copy it made of each
-- picture (`pictureFiles`: an id, a hash, a kind and a size each, about 95
-- bytes). The first run on production stopped at 680 of 1,054 pictures:
-- the next save went over 64 KB (SQLSTATE 23514), and every try stopped
-- there. All 1,054 take about 100 KB; 256 KB leaves room for a set twice
-- as big. The cursor is read and written once a step, so the size costs
-- nothing a step notices.
alter table public.import_runs drop constraint if exists import_runs_cursor_check;
alter table public.import_runs add constraint import_runs_cursor_check
  check (jsonb_typeof(cursor) = 'object' and octet_length(cursor::text) <= 262144);
