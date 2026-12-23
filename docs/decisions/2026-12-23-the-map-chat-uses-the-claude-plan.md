# The chat on the map uses the Claude plan, and every chat shows the same status

Date: 2026-12-23 · By: Caleb Koster · Status: accepted

Reason: the chat on the map of the videos and the issues was to call the
Claude API with a key of its own, which costs money for each message. The
team pays for a Claude plan already, and every other chat of the dashboard
uses it through GitHub Actions. Caleb: "I don't want to pay additional for
api usage when we're already using an access token elsewhere in the
dashboard." In the same message he asked that each chat say what happens now
and when to expect the answer, because an answer from a GitHub machine is
not immediate.

Decided:
- **A question on the map starts its own GitHub machine** (`map-chat.yml`,
  `scripts/map-chat.mjs`), which signs in with the agent team's plan token
  (`AGENT_TEAM_CLAUDE_TOKEN`) and ends with the answer. No key in the Worker,
  no new cost. The workflow has no `npm ci` and gets only the files it needs,
  because a person waits for it.
- **The answer goes to the page while Claude writes it.** A Durable Object of
  the app's Worker (`MapTalks`) is between the machine and the page: it keeps
  the question for the one run that takes it, and the lines of the answer,
  for an hour. The database is not in this path, so no migration is needed
  and no question stays there.
- **Claude's tools run on the machine, on a copy of the map.** Claude hears
  at once when a change is not allowed, and mends it. The page makes the same
  steps again on the person's own map, so an undo works as before.
- **One status for all chats** (`apps/admin/src/pageWork.ts`): a question on a
  card or a page, an instruction on an issue or a video, and a question on
  the map all show that the message is sent, each step with its clock, what
  Claude does now, and the usual time, which is the middle of the last
  answers. An instruction on a video starts its run at once, as the others
  do.

Considered: the Claude API with a key (answers start in about 2 seconds, but
each costs money); a GitHub machine that always runs (GitHub's terms do not
let Actions be a service, and a job ends after 6 hours); the queue of
`card-questions.yml` (one run at a time, and its answer comes only when it is
whole); polling the database for the answer (a migration, and slower words).
Reverse if: people stop using the chat because it starts too slowly, or its
questions use so much of the plan that the agents' fixes wait.
