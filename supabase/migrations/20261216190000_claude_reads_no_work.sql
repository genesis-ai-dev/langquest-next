-- Claude reads no work of people: only feedback and diagnostics
-- (docs/decisions/2026-12-16-claude-reads-no-work-of-people.md, LAN-427;
-- docs/production-reads.md, "The two logins").
--
-- An admin of the team chose on 2026-12-16 that Claude and the agents may
-- not read what people make or contribute in an organization: what they
-- typed in their work, and the server's copies of it. Both read-only logins
-- (claude_reader for cloud threads, agent_reader for the agent teams) keep
-- the ids, types, counts and times of the same rows, and feedback,
-- diagnostics and the ops tables as before. The privacy policy's section 4
-- ("Claude reads diagnostics and the problems sent as feedback") is then
-- true as it stands.
--
-- Closed to both logins:
-- - public.events.payload: every event's content (notes, review comments,
--   names, labels, what a person typed);
-- - public.snapshot_units.json and snapshot_units_staged.json, the folded
--   rows of each language; public.snapshot_chunks.piece and
--   public.snapshots.state, the same as text and as one document;
-- - public.passage_lines.json, each passage's line, folded from the work;
-- - public.join_requests.message and public.content_reports.details, what a
--   person typed to an organization's admins;
-- - the views masked.events, masked.join_requests and masked.content_reports,
--   which gave agent_reader the same text with emails and numbers taken out:
--   dropped. masked.feedback and masked.roadmap_notes stay.

drop view if exists masked.events;
drop view if exists masked.join_requests;
drop view if exists masked.content_reports;

-- Each table: every column but its work, to both logins (as 20261121194800
-- and 20261124223000 do). agent_reader already had public.events without
-- payload, and join_requests and content_reports without their text.
do $$
declare
  t record;
  r text;
begin
  for t in
    select * from (values
      ('public', 'events', array['payload']),
      ('public', 'snapshot_units', array['json']),
      ('public', 'snapshot_units_staged', array['json']),
      ('public', 'snapshot_chunks', array['piece']),
      ('public', 'snapshots', array['state']),
      ('public', 'passage_lines', array['json']),
      ('public', 'join_requests', array['message']),
      ('public', 'content_reports', array['details'])
    ) as x(schema_name, table_name, hidden)
  loop
    foreach r in array array['claude_reader', 'agent_reader'] loop
      execute format('revoke select on %I.%I from %I', t.schema_name, t.table_name, r);
      execute format('grant select (%s) on %I.%I to %I',
        (select string_agg(quote_ident(column_name), ', ' order by ordinal_position)
           from information_schema.columns
          where table_schema = t.schema_name and table_name = t.table_name and column_name <> all (t.hidden)),
        t.schema_name, t.table_name, r);
    end loop;
  end loop;
end $$;
