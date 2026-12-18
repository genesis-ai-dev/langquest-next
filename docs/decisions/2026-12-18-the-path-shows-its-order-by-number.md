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
middle of its row. The team's checks now go on down the same numbered line
as the recording's own steps (Study, Record, Done), one number each; checks
in one flow step, which happen at the same time, sit inside one border with
one number beside it; a back translation's review sits in the border of the
step that reviews it. Done's and Fix it's sub-lines, the heading and
every order word are gone in all languages; a row says only what is happening with
it ("asked Mary", "needs changes", "looks good", "set aside"), and the lock
stays on a checkpoint. Help mode on a bordered check says "One border, one
number: these checks happen at the same time." (`teamSteps` and `teamRuns` in
`apps/mobile/src/passage/pathModel.ts`, `PassagePath` in
`apps/mobile/src/passage/path.tsx`). The card look of each check is kept. This
goes beyond the partner demo, whose path ends at Done with the checks under a
heading.
Reverse if: people do not read the border as "at the same time", or cannot tell
which steps are theirs and which are the team's without the heading.
