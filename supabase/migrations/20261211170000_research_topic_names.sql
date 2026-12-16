-- The research team's topics are named by code, not by the database (docs/research-team.md; Caleb, 2026-12-11).
--
-- Each topic of the research team now has its own team, and new topics joined (performance, test coverage,
-- separation of concerns and dead code, React patterns, pen tests, data safety, privacy promises, plain words).
-- ops.research_items.beat listed the nine first topics, so an item of a new topic broke the run's write. The
-- Worker (server/userIssues.ts RESEARCH_BEATS) checks the list; the database now checks only the name's shape,
-- so a later topic needs no migration. No row changes: every name the old check let in fits the new one.

alter table ops.research_items drop constraint if exists research_items_beat_check;
alter table ops.research_items add constraint research_items_beat_check
  check (beat is null or beat ~ '^[a-z][a-z0-9-]{1,39}$');
