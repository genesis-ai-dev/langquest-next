# Every upload and download status comes from one count, says only what is so now, and is said in one place

Date: 2026-12-23 · By: Carl Sauder · Status: accepted

Reason: Carl asked for an audit of the upload and download status across the
app, which "isn't always consistent in what it reports and the same
information is shown multiple places with no added benefit", and then for all
three steps it recommended. The audit found lines that were untrue, lines that
said the same thing twice in different numbers, and two sets of words for one
thing.

**True.** Each screen worked its status out for itself. Now they share one:

- **The sync icon's ring turns only while something moves.** It turned for
  anything waiting, so a phone offline with work to upload, or with files left
  to fetch, showed a ring almost full for as long as it was offline, and its
  name said "receiving files". It now fades when the connection goes and runs
  to full only when the last of it went (`syncRing.ts`). What waits is the
  number's to say.
- **"Downloading" is said only while a file comes, and never offline**
  (`downloadsNow`, `syncStanding.ts`). Bible text and the files a guide names
  by hash now count as coming; a book read "Waiting to download" while they
  came.
- **Connected and not known yet are two standings.** One word stood for both,
  so the Sync screen said "Connected" while the icon's help said it was
  looking for a connection. The icon and the screen now share the standing,
  its words and its colours.
- **A file that several passages use counts once** in a book's download
  (`countTogether` in core's blobs.ts, `materialOf` in offlineText.ts). A
  key word's recording, and a book's one Bible text document, counted once for
  each passage, so the total was more files than there were.
- **A recording its own device has not uploaded is not among those to come.**
  The sheet counted it and stopped at 37 of 40 while the book's bar was full.
  The sheet's row for what cannot come now counts it.
- **Sign-out names the work by passage**, as the icon does. One recording read
  "6 changes, 1 recording" there and "1 passage" everywhere else. The check
  itself is as strict as it was: it holds while any event or file of this
  person's waits, and names those when the count by passage finds none.

**Once.** What went, and what says it now:

| Gone | It is said by |
|---|---|
| Me's badge on Sync and offline | the line beside it, and the cloud |
| The two numbers in the packages scene | the Uploads fold and Ready for offline's line |
| The "Kept passages" card in Ready for offline | the fold's own line, with the size left and "Connect to finish downloading" |
| The count of passages in a book's header while it downloads | the bar, which counts files; the header keeps its words |
| "Saved on this device" on each waiting passage | the Uploads fold's line |
| What is on the device, in a chapter tile's or a passage row's spoken name | its download button, which a screen reader reaches next |

The header keeps its words while the bar shows, not only the bar, so that the
passages do not move when a download starts or ends (LAN-253).

**One set of words.** Work uploads and downloads; "send" and "receive" are
gone from sync, sign-out and account deletion. "Waiting" and "downloading" are
never one line. Passages say how ready something is, and files only how far
one download has come, always with the word: "3 of 28 passages", "97 of 122
files". Share nearby still sends and receives, since that is between phones.

Kept as they were: the cloud in every header, the Map's first-download banner
(decision 147), each passage's download button, and Share nearby's counts.

Considered: keeping the scene's two numbers, which Caleb Koster asked for
(docs/decisions/2026-11-27-the-packages-scene-is-back.md). Each stood directly
over the fold that says the same number with its words, and the one for
downloads counted files where the fold counts passages. The belt still shows
how much waits. Removing the header's line altogether while a book downloads,
which moved the passages. Counting a download in bytes, which some files
cannot say before they arrive
(docs/decisions/2026-12-16-a-downloads-sheet-counts-by-the-lists-types.md).

Amends decisions 165 and 166 and
docs/decisions/2026-11-20-a-book-has-its-own-download-button.md,
docs/decisions/2026-11-27-the-packages-scene-is-back.md,
docs/decisions/2026-12-01-sync-counts-work-by-passage.md,
docs/decisions/2026-12-10-sync-and-offline-says-each-thing-once.md and
docs/decisions/2026-12-16-a-downloads-sheet-counts-by-the-lists-types.md.

Reverse if: people offline with work waiting think it is lost now that the
ring is still (then the number takes a colour of its own); people miss Me's
badge, since the line is small (then the badge comes back and the line goes);
or people look for a number in the packages scene.

Amended (2026-12-26, Caleb Koster): Ready for offline lists the kept passages
again, now by name with the size of each and of all together (`KeptList`,
apps/mobile/src/sync/KeptList.tsx). The card this decision removed repeated
the fold's count; the list says what the count cannot: which passages these
are, and which take the room. Caleb asked for it because the screen said only
how many passages are kept (2026-12-02), and people who work without a
connection need to see and manage what their phone holds. Each row opens its
passage and carries the passage's own download button, which still says
whether all of it is here, so that is not said a second time in the row. A
passage let go in the list keeps its place until the fold closes, so no row
moves under a thumb and a mistaken tap is taken back with the same button. A
file that several passages use counts in the size of each and once in the
total; Bible text is not counted, since it is kept in the phone's database and
not as files. The list is of the open language, as the fold's count is.
