# The approved flow is the file that the agents follow, and the map draws that file

Date: 2026-12-24 · By: Caleb Koster · Status: accepted

Reason: the path of an issue was written two times: in the agents' scripts,
and by hand on the map of the ops dashboard. Nothing held the two together,
and they were already different: the map said that Claude has 110 minutes for
a fix, and the workflow gave 170. Caleb asked that the information exists in
one place, so that the map always tells the truth, and that the code refers
directly to the file that controls how the map looks.

Decided:
- **One file.** `scripts/flow.json` has the stages, the lines, the rules of
  each check, the limits and the places on the map. The map draws it
  (`apps/admin/map/today.ts`), and the agents' scripts read it
  (`scripts/flow.mjs`). It replaces `.github/agent-team.json` and the numbers
  in the scripts and in the database (`ops.flow_limits`).
- **The code says what it can do.** A rule that code decides has a name in the
  file (`is`), and code finds if it is true. The file says where the work then
  goes. `scripts/flow-code.mjs` lists the rules, lines and limits that a change
  may use with no new code. For any other change it says what is missing
  (`codeNeeds`), and Claude writes that code in the pull request of the flow.
- **A draft does nothing by itself.** A test and Claude look at it first, and a
  developer makes the final decision. Only the file on main counts, and only
  a pull request changes it.
- **"Apply" does all of it.** Claude gives the draft a red or a green light on a
  GitHub machine, writes the code that is necessary, and proposes what happens
  to each open issue at the stages that change. The developer approves the
  change and that list together. After the merge the issues move, and the
  process that ran before is kept as a draft.
- **The videos follow it too.** Their numbers and the words that Claude reads
  come from the file. An admin can still set three of the numbers on the
  Tutorial videos page: the map shows the number that holds, and the next flow
  that goes live sets it again.
- **Some rules do not depend on the file.** A change of data, sync, the server,
  sign-in, permissions, privacy, packages or the agents never merges alone,
  and each limit has a least and a most. The fix team may not change the file.

This replaces a part of
`2026-12-23-the-stage-map-is-a-page-the-team-can-change`: "The map does not
run the process". Its reason, that a wrong line can stop or merge real work,
is why the file is tested and reviewed and does not come from the database.

Considered: the map only as a tool, with Claude writing the scripts again from
each draft. Then the path stays in two places. The database as the home of the
approved flow: a change would then work with no pull request, no tests and no
history in git, and a job with a key would follow words that nobody reviewed.
Reverse if: most changes of the flow need new code, so that the file adds work
and does not save it.

Amended (2026-12-26, Caleb Koster): an admin sets the three numbers of the
videos in the panel of the stage on the map, not on the Tutorial videos page
(`docs/decisions/2026-12-26-one-map-for-the-videos-and-the-issues.md`).
