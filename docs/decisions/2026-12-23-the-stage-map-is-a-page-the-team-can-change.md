# The map of the videos and the issues is a page the team can change

Date: 2026-12-23 · By: Caleb Koster · Status: partly superseded by 2026-12-24-the-approved-flow-runs-the-agents

Reason: nobody could see how a problem goes from a film, a phone or a person
to a fix, nor why 35 issues waited for a person. The rules that send an issue
one way or the other were in scripts, so a developer could not discuss or
improve them without reading code. The map shows every stage with its rules
and what waits there, and a developer can try a better process on it.

Decided:
- **A draft is a plan.** The map does not run the process. Today's map
  (`apps/admin/map/today.ts`) changes in the pull request that changes the
  process; a draft that the team likes is the order for that pull request.
- **Claude can change all of it, through steps.** The chat changes the map
  only with the steps in `map/steps.ts`, which hold the same rules as a
  person's hand: no way on which Claude's change merges with no test or with
  no person and no merge rule, and a locked rule stays. Each change can be
  undone, and a suggestion waits for a yes.
- **The chat calls the Claude API with a key of its own**
  (`ADMIN_ANTHROPIC_KEY`, on the ops dashboard's Worker), so that an answer
  starts in seconds. The instructions and tools are fixed in the Worker, so
  the key cannot serve another use.
- **Lines work as wires do in LabVIEW.** A line finds its way once and keeps
  its shape after that; a moved stage changes only the parts beside it. A
  shape is one number for each part, not points, so a line cannot form a
  loop.
- **Own code, no diagram library.** The page's map is built into one file
  that loads only when the page opens.

Considered: the agent runs that answer cards today (`card-questions.yml`),
which cost no new key, but an answer takes 2 to 5 minutes, too slow for a
talk about a drawing. A diagram library (React Flow, bpmn-js): their lines
do not keep a hand-placed shape as asked, and the dashboard has no React.
Letting the map run the process: a wrong line would then stop or merge real
work; the rules live in tested code.
Reverse if: the team wants to run the process from the map, or nobody uses
the drafts.

Amended (2026-12-23, Caleb Koster): the chat does not call the Claude API with
a key of its own. It uses the team's Claude plan on a GitHub machine, so a
message costs no more money
(`docs/decisions/2026-12-23-the-map-chat-uses-the-claude-plan.md`).
`ADMIN_ANTHROPIC_KEY` was never set, and is gone.

Amended (2026-12-23, Caleb Koster): lines and places follow the rules of
LabVIEW and other node editors. Work goes from left to right and from top to
bottom, a line leaves at the right and goes in at the left, all lines to one
stage go in at one place, and lines that share a part move together. Before,
lines joined and then parted again into two sides of the same stage, which
people read as two different ways. A person can still place a stage or a line
anywhere. The list of the rules is in `docs/stage-map.md`.

Amended (2026-12-23, Caleb Koster): a line that a person moves follows the
rules of draw.io, not those of LabVIEW. He could not "drag them to where they
need to go or where they need to enter a node": the map refused each place
that touched a stage, and moved the ends of all lines to a stage together. Now
what a person places stays: any part goes anywhere, and an end goes in at any
point on the outline of a stage and takes no other line along. Lines move
together only when the person holds them at a point that they share. A line
that nobody touched still follows the rules above. Lines have the color of the
stage that they go into. The cost: a person can now draw a line under a stage;
"Clean up" takes it out again.

Amended (2026-12-23, Caleb Koster): "Follow one issue" shows a real issue. A
person searches or selects it in a list and watches the way that it went.
Before, the person chose a source and each exit by hand, which showed only
what could happen, and he found it confusing. The way comes from records the
database already keeps, so there is no migration.

Amended (2026-12-24, Caleb Koster): a button takes a draft to Claude. He did
not understand how a draft becomes the real process: this decision says that a
draft is the order for a pull request, but the page did not, and had no way to
give that order. "Make this the real process" lists the differences and opens
Claude Code in the cloud with the message ready; the person sends it, and says
yes before the merge. A draft is still only a plan. Considered: the button
"Send to the fix team", which may not change the scripts and workflows that
are the process, so it could only make today's map untrue; and more power for
that team, which would let it change the rules that hold it.

Amended (2026-12-24, Caleb Koster): the map knows layout from process. Before,
every change on today's map started a draft, also when a person only moved a
stage to read the map better. Now a change of the layout stays on today's map
and the whole team sees it; "as soon as the process changes, it becomes a
draft". The layout is kept as one more draft that the menu does not show, so
there is no migration. The cost: two people who move things at the same moment
do not merge; the second one sees the layout of the first.

Amended (2026-12-24, Caleb Koster): the line over the map with "Make this the
real process" is gone: he found it noisy. A draft has "Save" and "Apply", as in
other programs, and the warning comes when a person presses "Apply". The
steps after that did not change: Claude, a pull request, and a person's yes.

Amended (2026-12-24, Caleb Koster): suggestions show one at a time, each as if
only that one was accepted; "See all together" is still there. Together, nobody
could see which change came from which suggestion. A drag on an empty place
selects stages with a box, as in draw.io, and no longer moves the map: a
trackpad does that with two fingers. An area grows upward when a person lifts a
stage above its edge; before, the stage went down again.
