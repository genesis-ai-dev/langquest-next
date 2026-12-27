# The sync icon, the upload bar and the Uploads fold count the work people did, by passage, not the events and files that carry it

Date: 2026-12-01 · By: Carl Sauder · Status: accepted

Reason: testing Share nearby offline on two Android phones, Carl made one
recording. The recording phone's sync icon read 7 and its amber bar said
"1 recording waiting to upload". The teammate's phone, holding a copy, read
1 and said the same. The icon counted events and files (decision 165), and
recording and publishing one part writes about six events besides its file
(RecordingAdded, a draft's and the version's TakeComposed, TakeArchived,
TakeSubmitted, verse marks). The bar named changes only when no recording
waited (decision 166). Neither number was the work the person did. Carl chose
(2026-12-01) to count work as people think of it, as far as the app can:

- **By passage.** A passage with anything of this person's waiting (its
  recordings, a version, a review, a note) counts once, whatever events and
  files carry it. A thing done about no passage counts once on its own: the
  language's settings, a key term, a book's name, dividing a book (which lays
  out passages, so it is one thing done, not a passage each), and each of the
  organization's changes. The sync session works this out from the waiting
  events and the upload list (`waitingWork`,
  `packages/sync/src/waitingWork.ts`; `status.work`, and the organization
  session's `work`). An event's command is found from its id, and a command
  lends its passage to its events that name none, so a version published in
  one tap is one passage. A review whose passage is not in memory counts as
  a thing done on its own until it is.
- **Teammates' passages are said apart, briefly.** A passage waiting only on
  a teammate's recording held here (docs/nearby-sync-plan.md 5.8) counts
  among the passages, and the words say how many are theirs: "3 passages
  waiting to upload (1 for teammates)", or "(for teammates)" when all are.
  Carl asked for this only if it could be said briefly.
- **One number everywhere.** The icon, the bar, the Uploads fold's line, the
  count under the phone in the packages scene, and Me's Sync and offline line
  and badge all show the same total, in the same words: "1 passage waiting to
  upload", "2 changes waiting to upload", "3 passages and 1 other change
  waiting to upload". The organization's other languages' work, which waits
  on this phone until each is next open, now counts in the icon and Me's
  badge too, as it already did in the bar (decision 166, amended 2026-10-25).
  Each language's session keeps its count in the store's meta
  (`work-waiting:<org>/<language>`) for the others' screens.
- **The Uploads fold by passage.** Waiting to upload lists the passages the
  count names: one with recordings waiting says "0 of 1 recording uploaded",
  one without says "Saved on this device", and one row says how many things
  done about no passage wait. Uploaded says the time and the recordings that
  went, never a count of changes.
- **The bar keeps its height on a screen.** The words can take a line less
  as some of what waits goes up (the other change before the recordings),
  and the screens sit below the bar, so the screen in use would move up
  under a tap aimed a moment before, as decision 166 (amended 2026-11-12)
  keeps "All uploaded" from doing. The bar keeps the tallest height it has
  had on a screen and lets it go as the person moves to another, in the same
  turn as "All uploaded" goes (`HeightHold`, `useBarMoves`). Carl asked
  whether space could be kept only for the languages that need it; no table
  of languages would be right, since the width, the person's text size and
  the numbers decide whether the words wrap, so the bar measures itself. It
  costs nothing where they never wrap. It still grows on a screen when more
  comes to wait, mostly after the person's own tap.
- **What still counts events.** The sign-out check and the leave guard still
  count events and this person's own recordings (decisions 60, 165 as
  amended), since they must not let any of them be lost, and Details for
  support still shows the events waiting.

Carl chose passages over counting each thing done (recording a passage in
five parts and publishing it would read 6) and over naming kinds of work
("1 version, 2 reviews and a note"), which would need a kind for every event
type and longer words; and a count over naming the passage when one waits.

Supersedes decision 165's count (its ring, and the Sync screen's To send and
To receive, stand). Amends decision 166 and
docs/decisions/2026-11-27-the-packages-scene-is-back.md.

Reverse if: people read "1 passage" as too little for a day's work (then the
words also say the recordings, which take the time and the data); a passage
count stays up after its work went (a passage the count cannot place, then the
session places it from the store, not from memory); or teammates' passages
are read as this person's own despite the words (then the bar gives them a
line or a mark of their own).

Amended (2026-12-03, Caleb Koster): there is no upload bar, so its words and
its height hold are gone; the sync cloud's number, the Uploads fold and Me's
line still count by passage
(docs/decisions/2026-12-03-the-sync-cloud-alone-says-what-waits-to-upload.md).

Amended (2026-12-10, Carl Sauder): Sync and offline has no Details, so nothing
on it counts events
(docs/decisions/2026-12-10-sync-and-offline-says-each-thing-once.md). The
sign-out check and the leave guard still do.

Amended (2026-12-23, Carl Sauder): Me's line has no badge beside it and the
packages scene no count, since each repeated words next to it. The sign-out
check still holds for any event or file of this person's, and now names the
work by passage too; it names events and recordings only when the count by
passage finds none (docs/decisions/2026-12-23-each-status-is-true-and-said-once.md).
