# The passage path shows its order by number, not by words

Date: 2026-12-18 · By: Caleb Koster · Status: accepted

Reason: Caleb found the small lines that said the order on a passage
("Then ask for the peer check", the heading "Then the team", "once you're
done", "after the peer check", "after it is made", "same time", "next",
"Then it goes back to the check")
annoying and unclear, and asked that the order be plain to see instead. From
four mockups (a line that splits and joins, a bracket, arrows, shared
numbers) he chose shared numbers. The team's checks now go on down the same
numbered line as the recording's own steps (Study, Record, Done), one number
each; checks in one flow step, which happen at the same time, share one
number and sit in one light band; a back translation's review shares the
number of the step that reviews it. Done's and Fix it's sub-lines, the heading and
every order word are gone in all languages; a row says only what is happening with
it ("asked Mary", "needs changes", "looks good", "set aside"), and the lock
stays on a checkpoint. Help mode on a shared number says "Same number: these
checks happen at the same time." (`teamSteps` and `teamRuns` in
`apps/mobile/src/passage/pathModel.ts`, `PassagePath` in
`apps/mobile/src/passage/path.tsx`). The card look of each check is kept. This
goes beyond the partner demo, whose path ends at Done with the checks under a
heading.
Reverse if: people read two rows with one number as a mistake, or cannot tell
which steps are theirs and which are the team's without the heading.
