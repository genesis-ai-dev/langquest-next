# Each research topic has its own team, which a script runs and waits for

Date: 2026-12-11 · By: Caleb Koster · Status: accepted

Reason: in its first three weeks the research team that looks ahead made no
recommendation. One lead started its scouts with the Agent tool and ended its
turn after 1 to 4 minutes, and the job then stopped the scouts. Prayer Robin's
team finishes because a script starts each role as its own Claude session and
waits for it. Caleb: "add a performance improvement scout, a test coverage
scout, and a Separation of Concerns/Dead code scout if they're not already
there. And actually, rather than scouts, each topic should really have its own
agentic team similar to prayer robin." He said yes to the database change on
2026-12-11. Partly supersedes
`docs/decisions/2026-11-21-a-research-team-looks-ahead.md` (one lead, at most
3 scouts, the Agent tool).
Reverse if: two weeks of runs still end with no checked report, or the
teams' use of the agent team's Claude account is more than their findings
are worth.

- **A team for each topic.** Each topic of the day has a lead (Opus) that
  plans, 2 or 3 scouts that work side by side on the topic's parts, and the
  lead again, which checks each claim and writes the topic's report. The
  topic teams work side by side; then an editor (Opus) joins their reports
  into the day's report. `scripts/research-run.mjs` starts each session with
  `claude -p`, gives it its own time limit and waits for it.
- **Four topics a day.** Security holes and new versions each day, and two
  more topics each day of the week, some every two weeks
  (`scripts/research-topics.mjs`).
- **New topics.** Performance (the topic `speed`, renamed), Test coverage,
  Separation of concerns and dead code; and from Prayer Robin's team: React
  patterns, three pen tests read from the code, Data safety, Privacy
  promises and Plain words.
- **Their own user, still no shell.** The sessions run as a user of their
  own, in a copy of the repository they cannot change, with only the Claude
  token. They may read neither the runner's home nor its temp folder, and
  they still get no shell.
- **The database checks a topic name's shape, not a list.** The Worker keeps
  the list, so a later topic needs no migration
  (`20261211170000_research_topic_names.sql`).
