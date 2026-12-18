# The passage path shows its order by number, not by words

Date: 2026-12-18 · By: Caleb Koster · Status: accepted

Reason: Caleb found the small lines that said the order on a passage
("Then ask for the peer check", the heading "Then the team", "once you're
done", "after the peer check", "after it is made", "same time", "next",
"Then it goes back to the check")
annoying and unclear, and asked that the order be plain to see instead. From
four mockups (a line that splits and joins, a bracket, arrows, shared
numbers) he chose numbers, then asked for checks at the same time to sit in
one border with a single number beside it, and for each number to sit at the
middle of its row. He also asked for Done to go as a step of its own: Done
is the button in the recording, and Record's sub-line now says what it made
("Version 1 · Published Tuesday · asked Mary"; the version's length is on its
player). The team's checks now go on down the same numbered line as the
recording's own steps (Study, Record), one number each; checks
in one flow step, which happen at the same time, sit inside one border with
one number beside it; a back translation's review sits in the border of the
step that reviews it. Fix it's sub-line, the heading and
every order word are gone in all languages; a row says only what is happening with
it ("asked Mary", "needs changes", "looks good", "set aside"), and the lock
stays on a checkpoint. Help mode on a bordered check says "One border, one
number: these checks happen at the same time." (`teamSteps` and `teamRuns` in
`apps/mobile/src/passage/pathModel.ts`, `PassagePath` in
`apps/mobile/src/passage/path.tsx`). The card look of each check is kept. This
goes beyond the partner demo and decision 71's path, which end at a Done step
with the checks under a heading.
Reverse if: people do not read the border as "at the same time", cannot tell
which steps are theirs and which are the team's without the heading, or do not
find where to finish a recording without a Done step on the path.
