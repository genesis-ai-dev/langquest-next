# Notes on verses are a set of books, one library item a language, and LangQuest imports Bible Aquifer's through its own organization

Date: 2026-12-02 · By: Caleb Koster · Status: accepted

Reason: Caleb asked on 2026-12-02 to bring Bible Aquifer's open collections
into LangQuest "through LangQuest organization", since an item can move to
another organization later (decision 175) when a publisher makes its own.
That departs from decision 174, where the publisher's own organization runs
its importer: the importers are granted to `langquest`, which shares what it
imports for every organization to follow. The first collection is Aquifer
Open Study Notes: 16,923 notes in English, each on a verse range, with each
book's introduction and summary and 124 profiles of people, in ten
languages, CC BY-SA 4.0.

The library had no document for them. A study guide (`study@1`, listed by a
`collection@1`) is the one guide a passage follows (`bestGuide` picks one),
so notes as guides would compete with FIA's for the same passages; a
`material@1` note is one document for a few places, and 16,923 of them would
be 16,923 library items. What was chosen:

- **A set of books.** A `helps@1` per language lists a `helpBook@1` per book
  (a big book may come in parts by chapter), and each book lists its rows
  placed by verse in the set's versification (`"3:16"`, `"3:36-4:2"`,
  `"3:intro"`, `"front:intro"`); `packages/core/src/helpDocs.ts`. It is the
  shape of `source@1` and its `sourceBook@1`s: a phone holds the small set
  and fetches only the book a passage needs, by its hash (John is 192 KB),
  so `loadDocs` does not follow a set's books. It takes the shape of the
  Door43 converters' design on the never-merged branch
  `claude/project-thread-ipwajx`. Kind `notes` or `questions`, so
  unfoldingWord's notes and questions (with a row's `quote` and `answer`)
  use it next.
- **One choice with its language.** Its `pattern` makes its languages one
  row (`AOSN|notes`, decision 84), apart from guides and key words. In the
  app a set is a note for translators; it reaches a team only when chosen
  for it, as a key-word list does (decision 172), because a language is many
  megabytes; and it reaches every passage of a book it has, since its rows
  are not loaded to work out coverage.
- **The importer.** `aquifer-notes` uses decision 174's runs, a language a
  part, 12 books a step with the books built so far in the run's cursor,
  and no new step once a schedule has read 40 MB of JSON (a Worker's CPU is
  limited). What is new comes from Aquifer's catalog (a language keeps each
  resource's release and size), because English notes' `metadata.json` is
  12 MB. The profiles become a key-word list (`aosn-people.<language>`,
  decision 172), each linked to the verses it cites.
- `_library_store` accepts both formats (migration
  `20261202234500_notes_on_verses.sql`).

Reverse if: teams need a whole language's notes on the phone at once rather
than book by book; a book's notes pass the 4 MB document limit (split it by
chapter, which the format already allows); or a publisher's notes fit one
guide per passage better than a set of books.
