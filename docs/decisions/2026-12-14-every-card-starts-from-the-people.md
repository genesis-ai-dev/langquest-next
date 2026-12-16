# Every dashboard card starts from the people and their data

Date: 2026-12-14 · By: Caleb Koster · Status: accepted

Reason: on 2026-12-14 Caleb read the Research card of
[LAN-448](https://linear.app/frontierrandd/issue/LAN-448). Its title was
"The server job image starts from a Node image tag that its publisher can
change". Its "Why it matters" spoke of a tag, a merge to main and a digest
pin, and its choices of a FROM line, a toolchain test and Dependabot. He
wrote: "I have no idea what this issue is talking about really or what it
has to do with the people and data in langquest. It all comes back to the
people and their data. Every issue must be tied to this." He asked that a
security card name the person who might do harm, that a data card name the
person whose data it is, and that each card say what the problem has to do
with the daily work of anyone in the LangQuest project.

The word standard of 2026-11-24
(`docs/decisions/2026-11-24-every-dashboard-card-follows-one-word-standard.md`)
already asked a card to start "from high up". The agents read that as "start
from the part of the system", and wrote about the server, the image and the
tag. Nothing checked that a card names a person.

- **Every card starts from a role and that person's work, and ends with the
  code** (`docs/card-words.md`, "Start from the people"): who (a translator,
  a reviewer, an organization admin, a partner program, a developer; for a
  security hole the person who wants to do harm and the person whose work is
  at risk), what that person does in LangQuest that day, what they see or
  lose, how, and last the files and versions.
- **A risk that nobody hit yet is a "Let's say" case.** A research item's
  `why` (shown as "What it means for people") starts with "Let's say". A
  problem that people hit names who hit it.
- **Code checks it.** `scripts/card-words.mjs` gets `PEOPLE` (the roles),
  `DAILY` (what people do and own), `peopleProblems` and
  `researchItemProblems`. Its command line checks the `problem` line of the
  watch's `decisions.json` and the issue manager's `fix.json`, which both
  agents already run. The research team has no shell, so its report is
  checked in code: after the editor and after the twins lead, one Opus
  session (`scripts/research-run.mjs` `mend`, 6 minutes) writes again only
  the title, `why` and choices of each item that breaks the standard, and
  code keeps the new words only when they break it less. No migration: the
  fields stay the same.
- **The Linear issue starts from the people too.** A research issue's
  description starts with "What it means for people", then the choice, then
  "What Claude found in the code" and the places.
- **The skills say it the same way**: `user-issues` (part "Start from the
  people"), `research-team` (part "Words", with LAN-448 before and after)
  and `card-questions` (an answer gives the result, then who it touches).

The cards that were open on 2026-12-14 keep their old words until the agents
write them again (a research item found again, an issue's next manager
run). Their new words are rewritten once, apart from this change.

Reverse if: the "Let's say" cases make the cards longer and no clearer for
admins, or the people check flags good lines that need no role (then widen
`PEOPLE` and `DAILY`, or check fewer fields).
