# A passage row's small marks are its recording and one for each step

Date: 2026-12-23 · By: Carl Sauder · Status: accepted

Reason: the marks at the end of a passage's row on the Map had one for each
check, and two things did not read. A step can hold two checks at the same
time (Peer Check and Back Translation in the standard flow), so with one done
a green tick stood in the row while the badge stayed at "2/6", as if the check
had not counted. And nothing but the badge's number said that a passage with
no checks yet had been recorded. Now the row starts with a green microphone,
the counterpart of the dashed one on a passage nobody recorded, and then has
one mark for each step, as the passage's page numbers them
([2026-12-18-the-path-shows-its-order-by-number](./2026-12-18-the-path-shows-its-order-by-number.md)):
a mark turns green when the count goes up, and a step with some of its checks
done and not all is a ring half filled with green, which reads without its
colour. Of the states a step's checks can be in together, feedback shows
first, then half done, then asked (`stepMarks`,
`apps/mobile/src/passage/stepMarksModel.ts`). A checkpoint moved past is grey,
never green. The marks no longer say which of two checks is done, so the row's
line names only those still to do ("Next: Back Translation", core's
`passageSummary`). Considered: keeping one mark for each check, joined within
a step, which leaves the marks and the count apart; and a count that moves
with each check, which no longer matches the page.
Reverse if: people need to see at a glance which check of a step is done, or
read the half-filled mark as something else than partly done.
