# Claude reads no work of people in production, only feedback and diagnostics

Date: 2026-12-16 · By: Caleb Koster · Status: accepted

Reason: Claude's research found (LAN-427) that the agent teams read what
translators typed in their work (notes, review comments, names typed in
them) through `masked.events`, while the privacy policy's section 4 and the
Play answer say that Claude reads diagnostics and feedback. The card gave
three ways: tell people more, let Claude read less, or wait. Caleb Koster
chose on the card (2026-12-16) that Claude and any agent the team uses may not
read people's creative or contributive work, only feedback and
diagnostics, which should be all that a diagnosis needs. Supersedes in part
`docs/decisions/2026-11-24-agents-read-everything-but-personal-data.md`:
its line was personal data; the line is now people's work too, and for
both read-only logins, because cloud threads are Claude as well.

Chosen (migration `20261217150000_claude_reads_no_work.sql`,
`docs/production-reads.md`):
- **Neither claude_reader nor agent_reader reads the content of work**: an
  event's payload, the server's folded copies of a language (snapshot rows,
  their text pieces, the old whole state), the passages' lines, a join
  request's message and a content report's details. The views
  `masked.events`, `masked.join_requests` and `masked.content_reports` are
  dropped.
- **They keep the shape of the work**: ids, types, who acted (as an id),
  streams, sequence numbers, times and counts of the same rows, so a sync,
  a snapshot or an upload can still be followed step by step.
- **Feedback and diagnostics stay open**: help-mode feedback
  (`masked.feedback` for agent_reader), roadmap notes, the field
  diagnostics, server job runs, the ops tables, statistics and the logs.
- The privacy policy's section 4 stays as it is, and is true again.

The cost: Claude finds a cause that lies in one event's content (a payload
a phone cannot fold, a text that breaks a screen) more slowly. It reads the
diagnostics, writes a test with its own data, or asks a developer, who can
read the row.

Reverse if: a class of user issues keeps waiting for a developer only
because Claude cannot read an event's content. Then the choice comes back
to the admins with the policy's words, not as a quiet grant.

Amended (2026-12-31, Caleb Koster): feedback and roadmap notes are open to
both logins only through the views of `masked`, with the words we do not know
hidden, and never with who sent them, a picture or a voice note
(`docs/decisions/2026-12-31-claude-gets-no-personal-data.md`).
