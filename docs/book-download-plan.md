# Plan: downloading a book says how it goes and how it ended

Kind: plan · Status: built (2026-12-01), with Carl's answers in section 8 and what was built, and where it differs, in section 9. The decision is `docs/decisions/2026-12-01-a-books-download-says-how-it-goes-and-how-it-ended.md`.

## 1. Why

Testing offline on 2026-12-01, a newcomer let in offline tapped Download on Matthew. The
book said "Waiting for a teammate's phone · 0 of 28" for good. It had taken every file its
teammate's phone held. What it still waited for could never come offline: Bible Brain audio,
and study files FIA does not have. Nothing on the screen said that, nor whether anything was
still moving. PR 808 stops the waiting for those files. This plan is about what the person
sees: whether a download is going, whether it worked, and what is left.

Carl's question was whether a download should be a blocking operation that shows its progress
and its result before the person goes on (2026-12-01). His answers:

- A download may be hidden and go on in the background (Hide).
- When some files can never come, the download ends as done and names what is left.
- A focused screen that holds until a result only makes sense when something can deliver now.
  Otherwise it would be offered for a download that only finishes "eventually".

## 2. The rule: a screen only when something can deliver now

When the person taps a book's or a section's download, the phone knows whether anything can
bring the files now:

| Situation | The button | What a tap does |
|---|---|---|
| Online | Download · 240 MB | The size sheet as today, then **the download screen** |
| Offline, a teammate in range holds files this book lacks | Download from Sam's phone | The list of what Sam's phone can bring (2026-12-11, `docs/reference-material.md`, From a teammate's phone), then **the download screen** |
| Offline, no teammate in range holds any of them | Get when possible | Keeps the passages, says so on the book's line, and no screen |

"A teammate in range holds files this book lacks" uses what the phone already keeps of each
teammate:

- the passages they hold whole (`nearbyUnits`, decision of 2026-11-30 on saving from a
  teammate's phone);
- the library files they hold (`nearbyLibHeld`, 2026-12-01; said over Bluetooth too since
  2026-12-29);
- whether the quiet room heard them in the last two minutes (`NEARBY_IN_RANGE_MS`).

Today the "Save from Sam's phone" offer counts recordings only. A book whose recordings are all
here but whose study files or reference audio are not got no offer, only "Download", which then
waited. That is the newcomer's case. The offer would count library files too.

## 3. The download screen

One screen for a download from the server and from a teammate's phone. It opens over the Map
as a sheet. The person can close it with Hide at any time: the download goes on, the book's
line shows where it stands, and a tap on the line opens the screen again.

### While it runs

- **Title:** "Downloading Matthew", or "Getting Matthew from Sam's phone".
- **Count and bar:** "340 of 672 files", with a bar, as the book's progress already counts
  (`groupProgress`: recordings, study files, reference audio and Bible text). Under it, what is
  coming now, by the rows the sheet that asked showed: the team's recordings and each type of
  the list (since 2026-12-16; before, three parts of its own: "Recordings", "Study pictures and
  audio", "Reference audio").
- **What to do:**
  - From a teammate: "Keep both phones close, with LangQuest open." The screen stays awake
    while it is open.
  - From the server: "Stay connected until this finishes."
- **Buttons:** Hide, and Stop. Stop asks first: "Stop downloading Matthew? What came already
  stays on this phone." Stop lets go of what this download kept, as the save's Stop does today.

### How it ends

Every download ends in one of these. The screen says it large, with one button.

| Result | Title | Line under it | Button |
|---|---|---|---|
| All here | Matthew is on this phone | Saved from Sam's phone. *(or nothing, from the server)* | Done |
| All that can come is here | Matthew is on this phone | 22 files need a connection: reference audio from Bible Brain plays with one. | Done |
| The teammate had only part | Got 500 of 672 from Sam's phone | The other 172 come from another teammate or online. | Done |
| The teammate went out of range | Sam's phone went out of range | 340 of 672 here. Bring the phones together, then Continue. | Continue · Done |
| The connection dropped | The connection dropped | 340 of 672 here. It goes on when you are connected. | Done |
| No room | No room on this phone | 340 of 672 here. Free some space, then Continue. | Continue · Done |

"Done" as an outcome counts what can never come as named, not missing: study files their
source refused, and offline, Bible Brain audio. The passages count as on this device, and each
names what it lacks, as a passage's line already does.

Whether the screen was open or hidden, the result also shows once on the book, and goes
after ten minutes or when closed, as a save's outcome does today.

## 4. Get when possible

Offline with nobody in range who holds the files, the button says "Get when possible". A tap
keeps the passages, with no sheet and no screen. The book's line then says why it waits, in
place of today's single "Waiting for a teammate's phone":

- "Waiting for a teammate who has it, or a connection": nobody nearby has any of it.
- "Sam's phone is nearby but doesn't have these": a teammate is in range, none of it held.
- "Sam's phone is nearby but hasn't said what it has yet" (2026-12-29): a teammate is in range
  whose phone never said what it holds, so it may have it. The two meet to find out.
- "Coming from Sam's phone · 340 of 672": a session is bringing them now.
- "12 files can come only with a connection": all else is here.

When it finishes later, in the background while LangQuest is open, one notice says so:
"Matthew finished downloading. Saved from Sam's phone." It names what is left if anything
can come only online. The notice is an in-app banner, since nearby sharing runs only while the
app is open.

## 5. A chapter

A chapter's download button keeps one tap and shows its progress in the button, as today. A
chapter is small, and a screen for each would slow down someone choosing several. Its line
ends with the same results as a book's (section 3), in the same words.

## 6. What it changes in the app

- **The offer:** `bookOfferOf` and `holdersOf` (`nearby/nearbySaveModel.ts`) count a teammate's
  library files beside the passages they hold whole.
- **The save:** a save from a teammate's phone asks for the passages' library files too (study
  files by address, reference audio by hash), outside the 100 MB limit, as its recordings
  already are (`NearbyFileMoves.asked`).
- **One download state:** the save's phases (`NearbySavePhase`) and the book's progress
  (`groupProgress`) become one model with a source (server or teammate) and the results above.
  Server downloads gain "connection dropped" and "no room" results.
- **The screen:** a new sheet over the Map (`map/`), opened by the download buttons and by a tap
  on the book's line. It keeps the screen awake while open and from a teammate.
- **Get when possible:** the button's third wording, the line's reasons, and the notice.
- **Words:** new lines in all 16 catalogs. The ones above are the English.

## 7. Decisions it would amend

- `docs/decisions/2026-11-20-a-book-has-its-own-download-button.md`, as amended 2026-11-25: the
  size sheet stays for a server download, and is followed by the download screen.
- `docs/decisions/2026-11-30-save-from-a-teammates-phone-on-the-map.md`: the save moves to the
  download screen, counts library files, and is offered for them.
- Decision 166 (what the device says): "Get when possible" and the line's reasons say only what
  the phone knows.

## 8. Carl's answers (2026-12-01)

1. **A sheet over the Map**, not a full screen: Hide is a swipe, and the book it is for stays in
   view behind it.
2. **Server downloads open the screen too**, by the rule in section 2. With Hide, a long download
   on a weak connection is the person's choice to watch, not a trap.
3. **The notice for "Get when possible" is an in-app banner only.** Nearby sharing runs only
   while LangQuest is open, so a phone notification would only ever be for a server download.
4. **One download at a time**, as a save is today. A second book's download while one runs says
   which one is running, and offers to open it.

## 9. What was built (2026-12-01)

- **The source, on the button** (`GroupOfflineBar`, `sync/offline.tsx`; `GroupOffer.via`): online the size sheet as
  before, whose Download starts the download its sheet follows (`startDownload`); offline with a teammate in range who
  holds files the book lacks, "Download from Sam's phone" (`useBookTeammate`, `map/useBookTeammate.native.ts`), which
  takes the place of the button or the progress bar; offline elsewhere where Share nearby runs, "Get when possible"
  (`getWhenPossible`).
- **One model** (`sync/bookDownloadModel.ts`): a server download's phases (`serverDownloadNow`: moving, dropped, done),
  what each phase offers (`downloadStateOf`: Hide and Stop under way; Done; Continue where the person can help), and
  the parts (`downloadPartsOf`: the team's recordings, each type of the list, and what cannot come now,
  docs/decisions/2026-12-16-a-downloads-sheet-counts-by-the-lists-types.md). Each passage's study files say the type
  each comes with (`StudyPrefetch.tsx` tags them; `studyCounts`, `guideFileCounts`), and its Bible text is counted apart
  (`sync/bibleTextCounts.ts`: a library book's document, Bible Brain's chapters), which a passage waits for. A save
  from a teammate keeps its own phases (`nearbySaveModel.ts`) and its words (`SAVE_DOWNLOAD_WORDS`), and its sheet
  counts what that phone can bring (`partsFromTeammate`, Carl, 2026-12-16): each row's files here, and of those to come
  only the recordings of passages it holds whole and the library files its `nearbyLibHeld` names. Bible text comes as
  documents ahead of any file, so only what came counts. A file it did not name that comes all the same counts once
  here. A newcomer's Genesis from Carl's phone had ended "39 of 1,821 files here", most of which that phone never had.
  It says "Checking this device…" while it has no total to count towards (`saveCounts`, Carl, 2026-12-29): until that
  phone has said what it holds, seconds into the first session over Wi-Fi and taken in as it is said
  (`keepTellingSave`); while this phone works out what the passages need, 30 seconds at most; and while every file known
  of is here, which would read as finished, but more may be named: text the save needs is still to come, or that phone
  last said what it holds before the save, when the two met earlier, and may hold more since. The total can still grow by
  the files that text names. Before, that list was read only as the session ended, and a save that needed text counted
  nothing until then: a newcomer's Matthew, 442 files, had no total for its two minutes.
  Done or partial is still every file of the passages: partial says "928 of the 928 files it had are here".
- **The store** (`sync/bookDownload.native.ts`): the one server download, which book a teammate's save is saving (one at a
  time: a second download is said in a toast and waits), whether the sheet is open, and the books kept "Get when
  possible". Nothing in it outlives the app.
- **The sheet** (`sync/DownloadSheet.native.tsx`): the result in large words, the count with its bar, each kind of file,
  and the buttons. On the book, the progress bar where the Download button was opens it again (`GroupProgress`'s
  `onPress`), and is there while a download runs. A line of its own, with the sheet's title and count, moved behind the
  sheet and pushed the chapters down, so it went (Carl, 2026-12-01). A save's sheet keeps the screen awake while the
  phones must stay close (`map/NearbySave.native.tsx`).
- **Watching** (`sync/BookDownloadWatch.tsx`, mounted beside the screens, `useBookDownloadWatch`): the server download
  follows the counts, its passages' guides and reference audio, and the connection; a book kept "Get when possible" is
  said once, in a toast, when it finished. Done is every passage ready by its own count, never only the files counted
  so far: on the emulator a book just kept counted 0 of 0 files and was first called done before its guides were looked up.
- **Held counts the library** (`nearby/nearbyLibraryNeeds.native.ts`, worked out by `useLibraryNeedsWatch` with sharing
  nearby): each kept passage's lacking study files (by their address's SHA-256), guide files and library chapters (by
  hash), each with the row of the sheet it counts in (`libParts`). `holdersOf` counts a teammate's `nearbyLibHeld`
  against them, and a save asks for them first and outside the limit (`NearbyFilesPlatform.askedLibrary`,
  `packages/sync/src/nearbyFiles.ts`). A guide file that lands from a teammate's phone moves the counts: the guide
  files pass hears the file store, as the sources pass does for its chapters (`guideFilesAhead.native.ts`, 2026-12-16).
  Before, nothing told the counts, and Genesis stayed at 39 files after 928 had come.
- **Offered when it helps** (2026-12-23, docs/nearby-sync-plan.md 15.31). A book whose passages are not all kept is
  offered from a teammate's phone that holds its guides' files, though every recording is here already
  (`useNearbyBringer`; a book's page only, not an outline's sections). Nothing is offered while a session is bringing a
  book whose passages are all kept (`comingAlready`): its progress shows.
- **The line's reasons** (`groupLook`'s `wait`): "Coming from Sam's phone", "Sam's phone is nearby but doesn't have
  these", "Waiting for a teammate who has it, or a connection". A passage's own line says the same, after its files here
  of all ("3 of 12 files here · coming from Sam's phone"), or alone while it has none to count (`offlineLook`'s `wait`,
  `usePassageWait`; Carl, 2026-12-01). Its button keeps its one tap.
- **Words**: 38 lines in nearby sync's catalog, which only phones load (`offline.bookDownload.*`,
  `offline.group.statusNoTeammate`, `nearby.save.*`, `nearby.wait.*`), in all 16 languages; the save's old offer and
  status lines went.
- **Only phones carry it.** The sheet, its store and its hooks are `.native` files with plain web stubs, and the web
  keeps its own progress bar: the web budget grew by 3 KB, for the bar's choice of button and the line's reasons.

Where it differs from the plan above:

- **A section's round mark stayed one tap**, as a chapter's does; only a book's download opened the sheet. Since
  2026-12-09 it takes the book's flow (Carl: My Book In French's sections downloaded at once, with none of a book's
  sheets): its tap opens the size sheet, with the videos row, then the download's sheet while it runs, keeps it for
  later offline with nobody near, offers a teammate's phone in range that holds what the section lacks, and opens a
  download under way again (`useGroupDownload`, `sectionTapOf`). One mark still does it all: it asks to let the
  passages go only once every one is kept. The outline's map shows a save from a teammate's phone once, over all its
  sections (`NearbySaveBar`).
- **A server download has no "No room" result.** Room is checked before it starts, as before (the size sheet), and a
  download short of room mid-way shows as files still to come.
- **"One at a time" says which book runs**, in a toast, but does not offer to open it: the toast has no button.
- **The "Get when possible" notice is a toast**, the app's own notice at the foot of the screen, not a banner that
  stays. A restart forgets a book kept for later, whose files still come as any kept passage's do.
