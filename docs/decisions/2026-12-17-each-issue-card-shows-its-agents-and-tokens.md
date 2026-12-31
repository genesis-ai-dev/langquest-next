# Each issue card shows its agents in lanes, with each step's Claude tokens

Date: 2026-12-17 · By: Caleb Koster · Status: accepted

Reason: Caleb Koster, 2026-12-17: "for each and every issue, I should be able to look at the agentic bpmn diagram
for each one and see how many tokens were spent at each step (if possible)". He wants to see what passes back and
forth between the agents over time, with no special kinds of node. The card's Steps list
([2026-11-24-each-issue-card-shows-its-steps](./2026-11-24-each-issue-card-shows-its-steps.md)) says what happened,
but not who handed what to whom, and no record held the tokens per issue: each session leaves them only as an
annotation on its GitHub job ([2026-12-16-each-claude-run-notes-its-tokens](./2026-12-16-each-claude-run-notes-its-tokens.md)).

So:

- `ops.claude_sessions` keeps each annotation: the job, the agent, its task and the LAN ids it names, and the
  numbers; never what Claude or a person wrote. `.github/workflows/claude-sessions.yml` copies the last 3 hours'
  notes each hour (`scripts/claude-sessions.mjs`) through the Worker's door `/api/claude-sessions`
  (`apps/web/worker/claudeSessions.ts`), which lets in that workflow on main by its OIDC token. It reads each run's
  check runs once and the annotations only of the jobs that have some, and the same job sent again changes only
  its numbers. A copy, not a change to each agent's workflow: the agents' files stay as they are, and a late run is
  read by the next one.
- `diag.ops_issue_flow(issue)` gives one card its steps, the research item that found it, its after-merge checks,
  the times of the instructions sent from it, and the sessions that worked on it: by the LAN id in their task (the
  fix team, its reviewer, the proofs), by the run of one of its steps (the watch, the strategist, the research
  team), or by the time the merge's first look named it. A session that worked on several items at once carries
  how many, and the card counts only this issue's part.
- The Steps section's button "Show the agent lanes and tokens" (`apps/admin/src/pageFlow.ts`) reads it
  (`/ops/api/flow?issue=`) and draws one lane per agent, and one for people and one for GitHub and Linear: a box
  for the steps of one lane in one job, in the order they happened, an arrow from each box to the next with what
  passes, and the tokens on each box of an agent. A box from before the notes (16 December 22:18 UTC) says
  "Tokens not kept"; one after them with no note yet says "No count yet". The drawing is one SVG, placed by its own
  attributes, so the page needs no style attribute and a redraw keeps it.

Reverse if: GitHub's annotations stop holding the count (a new Claude Code output), or an agent writes its tokens
to the database itself: then the copy is not needed. If the boxes of one job hide what Caleb wants to see (a step
inside a job), split them by step.

Amended (2026-12-22, Caleb Koster): "show a button in the card's simple view
to open up the bpmn diagram with sticky swimlane labels". The button "Show the
agents' diagram" is on the opened card, before Details, and the diagram opens
under it; the Steps section under Details has no button of its own any more, so
a card never holds the diagram twice. The lanes' names are a drawing of their
own that stays at the left while the steps scroll. A card drawn again keeps the
diagram open and in its place.

Amended (2026-12-22, Caleb Koster): "The bpmn swimlane diagram should have a
sticky date". The dates are a row of their own over the drawing. The row stays
at the top while the lanes scroll, and the date of the steps in view stays
beside the lanes' names until the next day reaches it. For this the diagram
scrolls down in its own box, as the timelines do, and a card drawn again keeps
both places.
