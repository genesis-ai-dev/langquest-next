-- Claude does not read who sent feedback, nor any member's name (LAN-663;
-- docs/production-reads.md, "The two logins").
--
-- The privacy policy says Claude reads the problems people send without their
-- name or email. agent_reader (the agent teams) is held to that since
-- 20261124223000_agent_reader_all_but_personal.sql. claude_reader (a developer's
-- Claude session) was not:
-- - diag.feedback.shared_name, the name a person chose to send, was readable;
-- - public.profiles.display_name gave the name of any sender by the profile id;
-- - diag.feedback(interval, text), a report function that runs as its owner and
--   was granted with diag_reader's others in 20261121194800_claude_readers.sql,
--   answered the name and the email, though the email's column was closed.
--
-- The ops dashboard reads as diag_reader and still shows both to the team. The
-- rest of diag.feedback's table (the words, the screenshot, the ids) stays
-- readable. server/claudeReadersSmoke.sql holds this.

revoke select (shared_name) on diag.feedback from claude_reader;
revoke execute on function diag.feedback(interval, text) from claude_reader;

-- A column's revoke does nothing beside a grant on the whole table: every other column again.
do $$
begin
  revoke select on public.profiles from claude_reader;
  execute format('grant select (%s) on public.profiles to claude_reader',
    (select string_agg(quote_ident(column_name), ', ' order by ordinal_position)
       from information_schema.columns
      where table_schema = 'public' and table_name = 'profiles' and column_name <> 'display_name'));
end $$;
