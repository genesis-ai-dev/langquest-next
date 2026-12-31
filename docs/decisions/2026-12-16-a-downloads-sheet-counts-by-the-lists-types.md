# A download's sheet counts by the types its list showed, and a passage waits for its Bible text

Date: 2026-12-16 · By: Carl Sauder · Status: accepted

Reason: Carl asked whether the sheet that follows a book's download divides it as the sheet
that asked for it does. It did not. The sheet that asks lists the team's recordings and the
five types of reference material, each with its size and its switch
(docs/decisions/2026-12-11-reference-material-downloads-by-type-and-each-person-chooses.md).
The sheet that follows counted three parts of its own, made before the types existed
(docs/decisions/2026-12-01-a-books-download-says-how-it-goes-and-how-it-ended.md):
"Recordings", "Study pictures and audio" and "Reference audio". "Study pictures and audio"
held a guide's files, the key words' recordings, the pictures on verses and the films, three
types in one row. Bible text, which the sheet that asks sizes and lets a person switch off, was
not counted at all, so a download could say it was done before the text had come. He chose:

- **The same rows.** The sheet that follows shows the team's recordings, in the words the
  asking sheet uses, and then each type of the list, by core's order (`CONTENT_TYPES`). A row
  shows only when files of it are to come. `downloadPartsOf` (`sync/bookDownloadModel.ts`)
  counts them, and `DownloadSheet.native.tsx` draws them.
- **Counted in files**, as before, not in bytes. A file is counted even when its size was not
  known before it came: Bible Brain's audio, or a file named only by its address. A library
  Bible's text counts one file for each book's document, which is its text. Bible Brain's text
  counts one file for each chapter.
- **A passage waits for its Bible text.** It is ready only once its Bible text is worked out and
  here, as it waits for its guide and its reference audio (decisions.md 166). The sources pass
  works out each passage's text (`textWantsByUnit`, `sources/offline.ts`), offline too, and
  `sync/bibleTextCounts.ts` holds it. Text that cannot come now is named in the count of what
  cannot come and is not waited for, as Bible Brain's audio is
  (docs/decisions/2026-12-01-offline-a-phone-stops-waiting-for-files-no-teammate-can-bring.md):
  Bible Brain's text offline, or a chapter it refuses. A library book's document can come from
  a teammate's phone, so offline it is still waited for.
- **Not the text of other documents.** Notes, dictionaries, key-word lists and guides are
  documents too, and they still go uncounted. Their rows count the pictures, recordings and
  films that come with them.

Considered: counting in bytes, as the asking sheet sizes the download, but some files have no
size until they arrive. Counting the text of every document, but then each row would mix
documents with files, and the work is larger. Leaving Bible text out of the sheet that follows,
which keeps "done" from waiting on it, but then the two sheets would still differ by one type.

This amends docs/decisions/2026-12-01-a-books-download-says-how-it-goes-and-how-it-ended.md
(its parts) and docs/decisions/2026-11-20-a-book-has-its-own-download-button.md (a kept passage
is ready only with its Bible text too). What was built is docs/book-download-plan.md, section 9.

Reverse if: a passage reads "Downloading" for long while only its Bible text is missing and
nothing can bring it, or people read the rows as switches they can still change.

Amended (2026-12-23, Carl Sauder): a file that several passages use counts
once in its row, so a book's one Bible text document is one file and not one for
each passage; and a recording its own device has not uploaded is counted in the
row for what cannot come, not among those to come
(docs/decisions/2026-12-23-each-status-is-true-and-said-once.md).
