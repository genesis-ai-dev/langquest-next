# Reference material

Kind: reference

Every language starts with Open Bible Media. With no guide for a passage,
**Study** opens available pictures, words, articles and discussions.
With a guide, **Study** opens its steps and **What helps here** opens
the other material. An organization admin can turn off **Open Bible Media**
under **Manage → Setup → Reference material**. See
[Open Bible Media](./open-bible-media.md) for language choices and downloads.

Everything a translator consults beside the recorder: Bible text and audio
to read and hear, study guides (FIA and guides an organization writes), and
notes for translators. Decision 62 in `docs/decisions.md` says why it is
shaped this way; the review behind it is the Claude Doc "LangQuest Next:
reference material review and design" (2026-10-05).

## The model

- **Every piece of material is a library document** that says where it
  applies (decision 36): sources (`source@1` with `sourceBook@1` per book),
  verse timings (`timing@1`), guides (`study@1`, `study@2`, `collection@1`)
  and notes (`material@1`, kind `note`, plus the in-app materials of
  decision 26). Shapes and validation: `packages/core/src/libraryDocs.ts`.
- **Notes on verses are a set of books**
  (`docs/decisions/2026-12-02-notes-on-verses-are-a-set-of-books.md`,
  `packages/core/src/helpDocs.ts`). Study notes such as Aquifer Open Study
  Notes are one item a language: a `helps@1` that lists a `helpBook@1` for
  each book (a big book may come in parts by chapter), each book a list of
  notes placed by verse (`"3:16"`, `"3:16-18"`, `"3:36-4:2"`, a chapter's or
  the book's introduction). A phone holds the set and fetches only the book
  a passage it opens is in, by its hash, and keeps it for offline. In the
  app a set is a note for translators: it reaches every passage of a book it
  has, it reaches a team only when chosen for it (like a key-word list), its
  languages are one row with a language to choose (`AOSN|notes`), and on
  What helps here its card shows the first note on the passage, how many
  there are, and **Read the notes**, which lists them verse by verse with
  the introduction first and the set's licence at the end
  (`helps/NotesSheet.tsx`). A set of questions shows each question over its
  answer. A set of pictures (UBS Images,
  `docs/decisions/2026-12-03-ubs-pictures-are-a-set-on-verses.md`) has a row
  for each run of verses a picture shows, the picture by its web address: its
  card says how many pictures the passage has and what they show, and **See
  the pictures** shows each picture once, whole, over its title. The pictures
  load from the web when the sheet opens; they are not kept for offline.
- **Dictionaries are their own kind**
  (`docs/decisions/2026-12-07-dictionaries-are-a-kind-of-reference-material.md`,
  `packages/core/src/dictionaryDocs.ts`). A Bible dictionary, a lexicon of
  the original words, or a dictionary of videos is one item a language: a
  `dictionary@1` holding its words (for search), its articles in parts
  (`dictionaryPart@1`) and an index a book of the verses each article names
  (`dictionaryBook@1`). A phone fetches only the index of a passage's book
  and the parts holding the articles there, or the part of a word it looked
  up. It is chosen with its language as notes are (`AOBD|dictionary`). It
  meets key words twice: an article can be added to the team's key words,
  which keep its id, and a key word looks itself up (`lookUp`: the article
  it came from, then the same spelling or Strong's number). The app's card
  and sheets come in their own change.
- **Three levels decide what is offered** (`packages/core/src/references.ts`):
  the organization recommends library items (`v1.ReferenceRecommended`,
  organization stream); a language admin recommends more, hides some, or
  follows the organization (`v1.ReferenceSet`); translators choose for
  themselves on their device and may explore any Bible online. More Bibles
  lists the Bibles of the team's reference languages, one language at a
  time: a chip for each at the top, the app's language first when it is one
  of them, then the main one, then each one the team added. The first chip
  shows first. Each language is asked by every code it is written
  with (Swahili: `swa` and `swh`). Every option says whether it has audio
  and whether it can be kept offline, and every list of Bibles to choose from
  says what each Bible holds by testament ("Audio only · Old Testament
  only"). In a passage's Bible list, a Bible with nothing for the passage's
  book says "nothing for this passage" (LAN-381).
- **Every document and file has a type** (`packages/core/src/contentTypes.ts`,
  `docs/decisions/2026-12-11-reference-material-downloads-by-type-and-each-person-chooses.md`):
  Bible text, Bible audio, Study guides, Notes and dictionaries, or Videos,
  by what the material is for; a language's own setup (template, flow,
  numbering, book names, labels) has none. `contentTypeOfFormat` gives a
  document's, `contentFilesOf` every file a document names with its type
  (films, files named only by address and a set's pictures included), and
  `contentRightsOf` what a licence allows: Bible Brain is kept only where
  FCBH allows and never passed on, and a DBL Bible stays in its
  organization. The table is the one place a type is named, so a type is
  added there.
- **Admins turn each type on or off for their phones' downloads**, at two
  levels (`contentTypeSwitches`, `packages/core/src/references.ts`): the
  organization (`v1.OrgContentTypeOffered`) and a language
  (`v1.ContentTypeOffered`), each written with Manage Reference at its
  level. A type is offered to a language's phones only when both are on:
  the organization limits and a language narrows, so a type the
  organization turned off shows off in the language and says who turned it
  off. Until an admin chooses, a type is on, except videos in a language.
  The switches are the row "What phones may download for offline", under
  Offline on Reference material, at the organization and in a language
  (`apps/mobile/src/reference/ContentTypesRow.tsx`). They govern only what a
  phone downloads to keep for offline use: nothing a person opens online
  reads them, and the row's words say so, so an admin does not take a switch
  for what people may see (Carl, 2026-12-14). A switch stops new downloads
  and removes nothing a phone keeps. It takes the place of
  "Videos on phones" (`v1.VideoDownloadsSet`), which the app reads until a
  language writes its own switch for videos (`always` and `person` as on,
  `never` as off) and no longer writes. What reads them: the download's
  list, which shows only the types on (`study/contentListModel.ts`), and
  each pass that fetches ahead for offline (`sources/offline.ts`,
  `helps/helpsAhead.ts`, `helps/helpPicturesPass.ts`,
  `study/StudyPrefetch.tsx`, through `sync/useContentChoice.ts`), and what
  Share nearby gives (`nearby/nearbyLibrary.native.ts`).
- **Coordinates place material on passages.** A library passage's verse
  range comes from its unit id (`libraryUnitRange`), never its label; an
  older unit's, for its guides and text, from its label (`unitLabelVerses`),
  read like every reference by core's `parseVerseSpan`. Core's
  `materialReach` says how one document reaches one passage: by a book it
  has, by verses shared through the versification engine (each side in its
  own numbering, `versesMeet`), or by template node for outline templates.
  Coverage, the choice of study guide and key words on a passage rank by it.
  An admin can place an item on one passage by hand or hide a match there
  (`v1.PassageReferenceLinked`).
- **One passage's helps are decided with its text open** (design principles
  13 and 14, demo ADR-042). What helps here opens the passage in a Bible the
  person chooses, with its key words and notes marked, and shows what each
  help says there (a guide's first step, a note's first words, the key
  words) above Show here / Hide here; the study translators get from the
  rest of the organization's library shows there too. A note for
  translators is written under the text on the verses it is about (a
  passage note, `v1.NoteAdded`, anchored to a verse key such as `15:12-13`),
  so translators see it on those verses. A key word on a passage shows the
  verses it is in and how the organization's other languages say it, read
  from the other languages this phone holds (`reference/otherLanguages.ts`);
  a word's recording streams from its language's files when it is not on
  the phone.
- **Key-word lists from the library sit under the team's own words**
  (decision 172). FIA's key words, and any list in the same format, show on
  a passage when the list links a word to its verses or a Bible the team
  reads in the list's language says it; each word opens its meaning, FIA's
  recording and Add to our key words, which keeps FIA's id (`fia:t104`).
  Lists are picked on their own; turning on FIA's guides turns on its key
  words too, and every reference list can be searched and filtered to what
  goes together.
- **A key word's fields are chosen at two levels**
  (`docs/decisions/2026-11-30-key-word-fields.md`, `keyTermFields.ts`).
  Every language starts with Recording, Definition, Pictures and videos, Proper noun, Status,
  Other forms, Notes on this word, Notes on links and History. An organization adds fields
  for every language and a language adds its own (text, one choice, several
  choices, or links to other key words of the language). Reference material
  → Key word fields turns each one on or off: the organization's page for
  every language (`v1.OrgKeyTermFieldShown`), a language's page for its team
  (`v1.KeyTermFieldShown`, which follows the organization until it says
  otherwise). A word's sheet and its page show the fields that are on, and
  whoever fills in key words sets their values (`v1.KeyTermValueSet`,
  `v1.KeyTermItemSet`); History lists every change. Pictures and videos
  (`picture`) shows the pictures and videos the word's key-word list has for
  it (`KeyWordDoc.media`, put in by the list's publisher); no one adds one in
  the app, and none is chosen by the word's verses
  (`docs/decisions/2026-12-18-a-key-word-shows-pictures-and-videos.md`).
- **Shared key words belong to the organization, and words that mean the
  same thing are one row** (`docs/decisions/2026-11-30-shared-key-words.md`,
  `docs/decisions/2026-12-07-key-words-in-rows.md`, `sharedKeyTerms.ts`).
  Reference material → Shared key words opens Key Words in columns
  (`docs/decisions/2026-12-01-key-words-in-two-columns.md`): a column for
  each language, two or more (a shared language, or, from a language's helps
  page, its own words), each head its language's picker, + after the last
  column for one more, Search, All and No link, one table line for each row
  with its words as pills, and + in every cell to put a word in the row or
  add a new word. The table slides to the side with no snap. A column's
  language box finds a language by name: the languages in use, any other in
  the language list (online), or a name typed in as a language of its own
  (`docs/decisions/2026-12-03-shared-words-in-any-language.md`); New's
  Another language does the same. The first word saved in a language the
  app has no name for names it for the organization
  (`v1.OrgKeyTermLanguageNamed`). Whoever fills
  in key words for the whole organization adds a shared word with New
  (`v1.OrgKeyTermDefined`) or takes it out of the list on its page. A
  shared word's page and a language's word's page show the rows the word
  is in as a small table (`v1.OrgKeyTermRowJoined`, `v1.KeyTermRowJoined`),
  and Link to a shared word. A line opens the row: its words, its notes,
  written or, in a language, spoken (`v1.OrgKeyTermRowNoted`,
  `v1.KeyTermRowNoted`), Add note and Remove link. The key word's sheet over
  the recorder shows the same table, and Add a key word shows the rows a
  typed word is in, with + to put the new word in one. Links made before
  rows (`v1.OrgKeyTermLinked`, `v1.KeyTermSharedLinked`) read as rows of two.
- **A shared word can be said aloud**
  (`docs/decisions/2026-12-03-shared-key-words-are-recorded.md`). New, and
  Say a new word under + on a row, have Say the word beside the typed word;
  a word's page has Say the word until it has a recording, then ▶
  (`v1.OrgKeyTermRecordingSet`). A word in a language with no writing may be
  only said: its pill in the list shows a waveform and the recording's length
  in place of the word, plays on a tap (■ stops it and goes back to the
  start), and opens the word's page when pressed and held. The file is
  the organization's (`<org>/_org/<hash>.<ext>`): the phone that recorded it
  sends it, and another phone fetches it on the first tap. With the open
  language on the right, Say a new word says or types the team's word for
  the row instead.
- **A new word said instead of an older one marks the versions recorded
  before it** (`docs/decisions/2026-12-02-key-word-change-flags.md`, core
  `keyTermChanges.ts`, `apps/mobile/src/keyTerms/keyMarksModel.ts`). A
  written word added beside older ones says "Instead of" one of them or
  "As well as" (`v1.KeyTermWordReplaced`, with the passages the word's page
  lists whose newest version may say the older word). Each such passage's
  newest version, while older than the change, has a key mark: the amber
  key in the book list and My Work, and an amber row on the passage that
  opens Before, Now (with why) and the version, with Record again or Keep
  Version N (`v1.KeyTermUseKept`, an optional reason kept as a note on the
  key word). The word's page filters "Older word" and asks one teammate to
  record them again; Key Words counts them on the team's word.
- **Timings join any text to any recording.** A `timing@1` names the
  recording by SHA-256 and lists each verse's start and end, so any text in
  the same versification can be highlighted against it. Order of preference
  for a chapter: a person's correction, our aligner or FCBH's timestamps as
  stored in the source's book, then FCBH's live `/timestamps`.
- **Every item says its language, and each team has one** (decision 84).
  Sources, guides and collections name it (ISO 639-3) and `material@1` may;
  every list where someone chooses material shows it by name. A team's
  reference language is chosen on its own page (New language step 4, What
  will help them), kept as `sourceCode` and then `v1.ReferenceLanguageSet`,
  and drives what is offered. A guide set published in several languages
  (FIA) is one row that follows it (`apps/mobile/src/reference/guideSets.ts`).
- **A list of material is one row for each kind** (decision 146): Bibles,
  study guides, key words and notes each start closed, say what is on, and
  open in place. New language's step 4, a ready language's Reference material
  and Get ready's question 2 draw it with one component,
  `apps/mobile/src/reference/KindFold.tsx`; a new page that lists material by
  kind uses it too.
- **The record keeps what was used.** Publishing a version and recording a
  review add `v1.ReferencesUsed`: what was offered, and which items were
  opened or played. It is the record, not the work, so it never leaves the
  organization (decision 38).

## Sizes

A download says how large each type is before it fetches anything
(`docs/offline-content-plan.md`, section 5). A book's guides are a document
a passage and each names about a dozen files, so a phone cannot afford to
read the documents first.

- **One function says a document's size** (`documentSizeOf`,
  `packages/core/src/contentSizes.ts`): the bytes of its own text under its
  type, and the files it names by type, a source book's recordings a chapter
  at a time. A file counts with its size where the document names one
  (`bytes` on a file, `lowBytes` on a film) and as "no size" where it does
  not, so a sum knows that part of it is not counted. `sizeByType` sums a
  request's documents.
- **The server keeps each document's size** (`library_document_sizes`). A
  document is named by its hash and never changes, so it is worked out once.
  The Worker's ten-minute run takes up to ten batches of 60 documents with no
  size, one after another (`server/librarySizes.ts` `sizeLibraryRun`, about
  86,000 a day), and for a file the document names by hash
  without a size it looks in the file store, under each organization that
  reads the document and then LangQuest's copy: up to 4,000 look-ups a run,
  six at a time (`RUN_LOOKUPS`; a document whose files name no size takes
  about 20). Its job run says what it sized, the look-ups it made and the
  files they found, and how many documents are left (`worker_cron`'s
  `documentsSized`, `sizeLookups`, `sizeFound`, `documentsLeft`, -1 when the
  count failed). `npm run library:sizes` does
  the same at once without the file store, after a seed; the local stack runs
  it after its library step (`scripts/local-db.mjs`), since nothing fires the
  Worker's ten-minute run locally. A new version of
  `SIZES_VERSION` has every document worked out again.
- **A phone asks once for a request's documents** (`library_sizes`, at most
  2,000 hashes) and works out itself, with the same function, any the server
  has not reached: the team's own guide published a minute ago, say.
- **New documents name each file's size.** The guide editor writes the size
  of the copy a phone keeps (`apps/mobile/src/guides/files.ts`), the FIA
  seed the size of LangQuest's copy (`scripts/fia-files.ts`), and the BSB
  seed each chapter's MP3 (`library/bsb-audio.json`). The next seed
  therefore publishes a new version of each FIA guide and each BSB book:
  the text is the same and so are the files, by hash.

## What a download includes

A person chooses what comes with a download, by type and, where a type has
several items, by item (`docs/offline-content-plan.md`, section 2;
`docs/decisions/2026-12-11-reference-material-downloads-by-type-and-each-person-chooses.md`).

- **The choice** (`ContentChoice`, `packages/core/src/contentChoice.ts`) is
  a switch for a type and switches for items. An item follows its own
  switch, then its type's, then the type a new type was split from, then
  whether the type starts on (every type but videos). A switch on a type
  clears its items' switches.
- **A phone keeps two things for each language**
  (`apps/mobile/src/sync/contentChoice.ts`, in the phone's own storage and
  never synced): the choice it remembers, which fills the next sheet and
  speaks for the person's own work, and the choice each downloaded passage
  was kept with (`KeptChoices`). `choiceOfUnit` gives a passage its own
  choice, or the remembered one. The old videos switch is read into the
  remembered choice once.
- **The list** is worked out when the sheet opens, not before
  (`apps/mobile/src/study/useContentList.ts`). `askedItems`
  (`contentListModel.ts`) names the documents the passages need: each of the
  person's Bibles a book at a time with the chapters asked, each passage's
  guide, and of the items recommended to the language the part of a book of
  notes the passages are in, a dictionary's index and the articles on their
  verses, and a list of key words whole. It reads the items' own small
  documents first (four rounds at most). `listParts` sums the sizes by item
  and type, from the server's table for documents the phone lacks and with
  `documentSizeOf` for those it holds, leaving out the files already here.
  A type an item has files of for the passages keeps its row once all of
  them are here, and says "On this device": before 2026-12-16 a kept book's
  "What it includes" dropped Bible audio and Videos once they had come, so
  it listed less than its download had and neither could be turned off
  (Carl, 2026-12-16). `listRows` makes the rows: a type with one item is one row, a type with
  several a row each under it, videos always one row, and only the types
  the admins offer. A type's own row says what its items switched on come
  to, and with none on, what turning it on adds. A type with several items
  shows its total alone: each item folds under it, a tap away ("Show each
  one", `ContentRows.tsx`; Carl, 2026-12-15).
- **A row without a switch** is a Bible a licence keeps online ("Plays
  online only"). A Bible Brain Bible FCBH lets phones keep has a switch,
  and its size comes from the Worker (Bible Brain's sizes, below). That is
  a person's own pick the Worker last said
  may be kept, and one of LangQuest's editions from Bible Brain whose
  document says `offline: 'allowed'`, which the seed wrote when FCBH's
  `/download` allowed its text and audio. A Bible Brain Bible whose filesets
  are known (an edition's document, a pick this phone has seen) is listed
  only in the types it has for the passages' testament and books: one whose
  recordings are of the New Testament alone lists its text alone for
  Genesis, and a Bible with nothing of the passages is not listed. Once
  every chapter the passages are in is kept (its text read, its recording
  in the reference audio index), its row says "On this device".
- **A row's size** is what is still to fetch and is known, alone: where some
  of its files have no size it never says "or more" (Carl, 2026-12-14), and
  where nothing of it is known it says "Size not known yet". A size worked
  out rather than listed says "About" (a Bible Brain Bible's text; Carl,
  2026-12-15). A size under 1 KB is said as 1 KB (`rowSizeWords`).
- **A document already on the phone** counts none of its text, and of its
  files those the phone lacks at the size the document names. Where it names
  none, the list asks the server too (`library_sizes`): a copy LangQuest
  keeps is as large as the average of what the server's pass sized of that
  part of the document, and the row says "About" (`heldDocSize`,
  `study/contentListModel.ts`; 2026-12-16). FIA's key words seeded on
  2026-12-03 name LangQuest's copies without their sizes, and the list reads
  a key-word list to make itself, so before this their row always said "Size
  not known yet". Where the phone counts every file the server did, the
  server's size is taken as it is. A file named only by its address keeps no
  size, and offline nothing is asked.
- **The sheet's own size and button** (`KeepSheet`,
  `apps/mobile/src/sync/offline.tsx`; Carl, 2026-12-15). The size said large
  is the team's own files the passages need and the phone lacks
  (`LanguageSession.offlineCost`), under "Your team's recordings for N
  passages": a type's switch never changes it, since no library material is
  in it. The button says the download's size, recordings and what is
  switched on together. Where nothing would come now (no recordings to
  fetch, and nothing switched on left to fetch or of unknown size) it says
  "Keep for offline": the passages are kept, so their recordings come as
  they are made, no download sheet follows, and a toast says so
  (`keepConfirm`, `apps/mobile/src/sync/offlineModel.ts`). Download remembers
  the sheet's choice, so with every switch off the list says the next
  download starts that way and the person's own passages come with their
  recordings only (`listAllOff`); the list from a teammate's phone says the
  same. The book's own Download button, which opens the sheet, says the
  same size as the sheet's Download, from the list worked out with the size
  under the choice the sheet starts from, and no size until both are known
  (`groupButtonSize`). An outline section's mark says no size, so its list
  is still worked out at the first tap.
- **Bible Brain's sizes.** LangQuest keeps none of FCBH's content, so a
  Bible Brain Bible's size is asked of the Worker when the list is worked
  out, one book and type at a time, for the chapters not on the phone
  (`bibleBrainBooks`, `contentList.ts` `bibleBrainSizesFor`). Its
  recordings are exact: FCBH's `/download` lists a book's files with their
  sizes in one call (`/api/bible/sizes/audio`). Its text is about: FCBH
  lists no size for text, so the Worker measures the book's first chapter
  as a phone keeps it (`/api/bible/sizes/text`), and each chapter counts as
  that, verse for verse where the template's numbering says how many verses
  it has (`bibleBrainSizes`). The phone keeps both answers a week, so a list
  worked out offline still says them. A book the Worker cannot answer for
  (no connection, nothing of it on Bible Brain) has no size, as before.
  Decision: `docs/decisions/2026-12-15-bible-brain-sizes-before-download.md`.
- **What follows the choice.** Each fetcher asks, a passage at a time,
  whether the type is offered (`contentTypeOffered`) and the passage's
  choice includes it: reference audio and Bible text
  (`apps/mobile/src/sources/offline.ts`), guides and their files and videos
  (`apps/mobile/src/study/StudyPrefetch.tsx`), and notes, dictionary
  articles, key words and Bible Brain text
  (`apps/mobile/src/helps/helpsAhead.ts`, new with the list: until then
  these came only when a screen opened them). Bible Brain text is read
  ahead for the Bibles `textAheadOptions` names: LangQuest's editions whose
  document allows keeping, and a person's picks whose text FCBH allows.
- **A kept book's line opens the same list** ("What it includes") to add an
  item or remove one. On a phone the button is there once nothing of the
  book is left to download and nothing is coming: a third button beside
  "Download" and "Stop keeping" wrapped the row and moved the passages
  under it. A wide screen always shows it
  (`apps/mobile/src/sync/offline.tsx` `GroupOfflineBar`). Removing asks the sources to free the Bible
  recordings no kept passage on the phone wants any more (`askToFree`,
  `keysToFree`); nothing is freed unasked. Stop keeping, a book's or a
  passage's, asks nothing: what it lets go, Bible recordings too, stays
  until the device needs room, as its sheet says. Freeing them there made a
  book downloaded again fetch its Bible audio again (Carl, 2026-12-16).
  Guide files and videos that no
  kept passage needs are cleared by the rule they already had
  (`docs/blobs.md`, Cache eviction).
- **Sync and offline** shows the remembered choice and changes it
  (`apps/mobile/src/sync/ContentMineRow.tsx`). A book already downloaded
  keeps its own list.
- **A browser** has no Download button, so no list
  (`docs/decisions/2026-12-23-a-browser-offers-nothing-to-keep-for-offline.md`).

### From a teammate's phone

Offline, "Download from Sam's phone" on a book or a section opens the same
list (`apps/mobile/src/map/TeammateListSheet.native.tsx`), and the download
starts from it: the choice is kept with the book's passages and remembered,
as a download from the server's is (`useNearbySaveStart`). Nothing is asked
of Sam's phone when the sheet opens. `teammateListParts`
(`apps/mobile/src/nearby/teammateList.native.ts`) works the same items out
twice, once for what this phone lacks and once for what of that Sam's phone
holds, and `fromTeammate` joins them:

- A document this phone holds names its files, and of a key-word list or a
  set of pictures only those of the passages' chapters, as the server's list
  counts them (`passageFiles`). Those not here are still to fetch, and Sam's
  phone has the ones its last `lib-held` or `lib-list` named (`nearbyLibHeld`,
  `docs/nearby-sync-plan.md` 5.12 and 15.35). A newcomer keeps no such list from its
  join, whose `lib-held` names only the work it was given: until an ordinary
  session with Sam's phone says what it holds, each row keeps its switch and
  says what is still to fetch.
- A document this phone lacks, because its person left the item out, is
  known by what Sam's phone said of it in an earlier session (`doc-sizes`,
  `docs/nearby-sync-plan.md`, What a person left out).

A row then says its size when Sam's phone has all of it, "Sam's phone has
60 MB of 85 MB" when it has part, "Not on Sam's phone" with no switch when
it has none, and "Needs a connection" for what a licence keeps from passing
between phones (Bible Brain's text and recordings). Files Sam's phone holds
whose size nothing here says (FIA's guides and key words name none) take
the size Sam's phone said each is on it, beside its `lib-held`
(`lib-held-sizes`, `docs/nearby-sync-plan.md` 5.12; Carl, 2026-12-16: a
newcomer let in offline never asked the server, so it could size none of
them). One Sam's phone said no size of, as an older build says none, is some
of it, never none: the row keeps its switch and says its size is not known
yet (Carl, 2026-12-16). A part nothing here can size (the
two phones met only over Bluetooth) keeps its switch and says "Size not
known yet". The button's size is what Sam's phone will bring. A chapter's
or a passage's own mark still saves at one tap, with the remembered choice.

A kept book's "What it includes" works the same way offline (Carl,
2026-12-22; `ChangeSheet` in `apps/mobile/src/sync/offline.tsx`). The list
comes from the teammate in range whose phone holds the most
(`bestStocked`), what the book already takes keeps its switch
(`listRows`' `before`), and where that phone can bring something that is on
(`listBrings`) the button is "Download from Sam's phone"; otherwise it
saves the choice, and the sheet and its toast say when what was added
comes. A Bible Brain Bible whose chapters are all here says "On this
device".

What a type needs is named in its text, which this phone left out until
then, and a session brings text after the files. So a save first waits for
that text (`saveTextOf`, `NearbySave.text`), and once a session brought it
asks again for the files it names: 10 seconds later at the least, since the
passes that work them out run again a few seconds after a teammate's
documents come (`onTeammateDocs`), and 30 at the most. It is done only with
both. Without a save, the same text is a reason for the two phones to meet
(`docs/nearby-sync-plan.md`, `wantedHeld`).

### After a join offline

A person let in offline chooses on their own phone
(`docs/offline-content-plan.md`, section 7). The join brings what they need
to begin: the language, the team's names, the part of the organization the
language needs with the types the admins offer (`newcomerOrgState`), every
document the language uses, the recordings of the passages they were given,
and those passages' guide files and key words' audio. A Bible's recorded
chapters, the largest part, wait (`joinIncludes`,
`apps/mobile/src/nearby/nearbyPhone.native.ts`; a phone whose person has
answered a list before takes what that choice includes).

The join notes the passages given (`join-list:<org>/<language>`,
`apps/mobile/src/nearby/joinList.ts`). When the newcomer's Map opens while a
teammate's phone in range holds files those passages lack, it shows the
list for the book most of them are in (`joinListBook`,
`apps/mobile/src/map/JoinList.native.tsx`), from that teammate's phone as
above. Download keeps the choice with the passages and brings what was
included while the two are together. Closed, nothing is recorded: the
passages keep the remembered choice, what the join left comes with a later
sharing or a connection, and the book's line still offers "Download from
Sam's phone". The list is shown by itself once.

Share nearby while LangQuest is open follows the same choices with no
sheet: it asks a teammate for the files the kept passages' choices want
(`nearbyLibraryNeeds.native.ts` reads the same want lists the fetchers
write), and not for the documents below an item nobody on the phone
included.

Not in the list yet: an item an admin linked to single passages without
recommending it to the language, which comes when its passage opens, as
before.

### What comes with a kept passage that no guide names

Since 2026-12-11 (`docs/offline-content-plan.md` section 8) a kept passage's download also
takes, where its choice includes them, files that before came only when someone opened them
online, and a teammate's phone passes each of them on by hash:

- **Key words' recordings** (Notes and dictionaries). Of each key-word list the passage's
  download includes, the recordings of the words the list links to the passage's chapters
  (`apps/mobile/src/keyTerms/wordFilesModel.ts`, found by `useWordFilesAhead.ts`), by the hash of
  LangQuest's copy. By chapter, not by verse: reading every link of every word against every kept
  passage's verses was too slow for something that runs with the app. Before, a word's recording
  came on its first tap.
- **Pictures on verses** (Notes and dictionaries; UBS's). LangQuest's copy of each picture on the
  passage's chapters (`helpBook@1` rows' `pictureFile`, `apps/mobile/src/helps/helpPictures.ts`,
  worked out by the helps pass from the books the phone holds). The reader shows the phone's copy
  when it is here, fetches it when it is not, and falls back to the picture's address
  (`AddressPicture`). A set imported before 2026-12-11 names addresses alone and shows from the
  web as before, until LangQuest's import of UBS's pictures is run again.
- **Shared key words' recordings** (the team's work). The recordings of the organization's shared
  words that share a row with one of the language's own words (`sharedRecordingsLinked`), while
  the phone keeps any passage of the language. They are the organization's own, so no switch
  leaves them out.
- **Films** (Videos) were already kept where the passage's choice includes videos; since
  2026-12-11 a teammate's phone passes a film's phone copy and still picture on too.

All of them join the passage's guide files (`study/StudyPrefetch.tsx`,
`setGuideFilesWanted`), so the Map counts them in the passage's files, they are fetched from
the organization's files (LangQuest's copy where the organization has none), and Share nearby
treats them as files a kept passage needs. The download's list counts the same files: of a
key-word list and a book of pictures, LangQuest's copies on the passages' chapters
(`passageFiles`, `study/passageFilesModel.ts`; since 2026-12-16), so a row says what the
download takes, not the whole document's files. A set of pictures' book is read to make the
list, as a key-word list is; a book of notes is not, so until a passage reads it its pictures
count for the whole book.

## Bibles from Bible Aquifer

Bible Aquifer's open Bibles (CC0, CC BY, CC BY-SA) are library sources in
LangQuest's own library, shared for every organization to follow, brought
in by the `aquifer-bibles` importer (`docs/publisher-imports.md`,
`server/aquiferBibles.ts`,
`docs/decisions/2026-12-03-open-bibles-come-from-aquifer.md`): 33 Bibles in
19 languages, the seven LangQuest offers itself left out. What we hold to:

- Each is a `source@1` with a `sourceBook@1` a book, its numbering found in
  its own text, and its licence and credit shown with its text and audio.
- Text and recordings may be kept offline, as their licences allow.
- A chapter's recording is an MP3 on Aquifer's server
  (`cdn.aquifer.bible`), kept by its address: a phone fetches it when a
  passage plays or is kept; a browser plays it through the Worker
  (`/api/source-audio`, decision 201). Verse timings are not made yet.
- Since 2026-12-11 (`docs/offline-content-plan.md` section 8) the pass that
  makes a Bible's verse timings, which reads and hashes each chapter's
  recording (`timeBible` in `server/aquiferBiblesImport.ts`), also names
  that SHA-256 and the size on the chapter, beside the address, as the seed
  does for the BSB: the download's list says its size, and a teammate's
  phone may pass a chapter on. The recording itself stays on Aquifer's
  server. A Bible imported before names addresses alone until its import is
  run again; a recording that does not come is named by address alone.
- Add a Bible's **From LangQuest** list shows the Bibles in the team's
  languages first, then the rest by language and name; with more than eight,
  a field finds one by its name, language or language code
  (`reference/biblesModel.ts`).

## Bibles from eBible.org

Every Bible eBible.org lets anyone share is a library source in LangQuest's
own library, shared for every organization to follow, brought in by the
`ebible` importer (`docs/publisher-imports.md`, `server/ebibleBibles.ts`,
`docs/decisions/2026-12-08-ebible-bibles-come-in-with-their-licences.md`):
public domain, CC0 and Creative Commons licences, non-commercial and
no-derivatives ones too. What we hold to:

- Each is a `source@1` with a `sourceBook@1` a book, its words and
  punctuation as eBible has them, its numbering found in its own text.
- Its copyright, licence and its page on eBible show with its text, as
  the licence asks. LangQuest never sells it.
- Text may be kept offline, as every licence taken allows.
- eBible's copies of Bibles LangQuest offers already stay out.
- Each Bible and help has its own licence; the Terms of Use say the person
  using it follows it.

## Licence and credit

Each piece of reference material shows one licence by one name and one
short credit (LAN-2,
`docs/decisions/2026-12-15-one-licence-name-and-short-credit-per-source.md`).
Core's `sourceCredit.ts` reads the notices as publishers wrote them:
`sourceCredit` for a Bible, `libraryCredit` for anything in the library,
`sourceLineCredit` for a set's `source` line, `findLicence` and
`shortOwner` for the parts. The app says them (`sources/licence.ts`) and
shows the details (`sources/LicenceSheet.tsx`):

- Lists show the licence's name; a tap opens the details.
- Readers and the review screen show one short line: owners, licence,
  where it came from.
- The Record screen has a © beside the Bible's name.
- Sets of notes, pictures and words, dictionaries and guides end with
  their owners and their licence's name, which opens the details.
- A UBS picture shows its own credit (`pictureCredit`, from UBS's
  `ubs-release.xml`), its licence the set's where it names none.

## Bible Brain

Faith Comes By Hearing's API ([license](https://www.faithcomesbyhearing.com/bible-brain/license),
last modified 4/15/21). What we hold to:

- The key stays on the server (the Worker below); phones never see it.
- Streaming: any fileset the key reaches, free to users.
- Offline: only filesets `/download` returns for our key, kept inside the
  app's cache, never exportable, and purged if FCBH revokes it (the Worker
  reports `offline: false` from then on and the app drops the files).
- A phone keeps the answers (a chapter's text, a Bible's books, the verse
  starts) in a table of the file ledger's database
  (`apps/mobile/src/sources/answersKept.native.ts`), not among the saved
  keys: those hold 6 MB on Android, and the drafts are in them. A browser
  keeps them among its saved keys.
- Nothing of theirs is kept on our servers. The timing job fetches audio
  through `/download` (filesets that do not allow it are refused), deletes
  it when the job ends, and keeps only the timings, which are our numbers.
- Each fileset's copyright is shown with its text and audio, with the DBP
  terms a tap away.
- Filesets are chosen by testament: many Bibles have New Testament audio
  only, and asking for Genesis from one returns 404.

## The Worker's Bible routes

All `GET`, `Authorization: Bearer <Supabase access token>` (members of any
organization), JSON. `503 {"error"}` when the Worker has no
`BIBLE_BRAIN_ACCESS_KEY`. Implemented in `apps/web/worker/bible.ts`.

| Route | Answer |
| --- | --- |
| `/api/bible/languages?q=fra` | `{ languages: [{ code, name, autonym?, bibles }] }` (ISO 639-3 codes) |
| `/api/bible/languages/all` | the same for every language Bible Brain has Bibles in, most Bibles first (cached a day; about 18 FCBH calls). `bibles` is FCBH's own count, which takes in Bibles our key cannot open, so the app shows the length of `/bibles?lang=` instead |
| `/api/bible/bibles?lang=fra` | `{ bibles: [BibleSummary] }` |
| `/api/bible/bibles/:bibleId` | `{ bible: BibleDetail }` |
| `/api/bible/text/:filesetId/:book/:chapter` | `{ verses: [[verseStart, verseEnd, text], …] }` |
| `/api/bible/audio/:filesetId/:book/:chapter` | `{ url, durationMs?, bytes?, expiresAt, offline }` (a signed MP3 link without the key; through `/download` when `offline`). With `?offline=1`, as a phone asks to keep a chapter, `offline: false` means Bible Brain refused: a `/download` that fails is 502, and one with nothing of the chapter 404 |
| `/api/bible/timestamps/:filesetId/:book/:chapter` | `{ rows: [{ verse, seconds }] }`: FCBH's, or when FCBH has none, the passing chapter LangQuest's batch run made ("Timing jobs", below); 404 when neither has one |
| `/api/bible/file/:filesetId/:book/:chapter` | the MP3 itself, for a browser to keep (decisions.md 201): only when `/download` allows the fileset (403 otherwise), streamed through and never cached |
| `/api/bible/sizes/audio/:filesetId/:book` | `{ chapters: [{ chapter, bytes }] }`: each chapter's recording size, the first file FCBH's `/download/{fileset}/{book}` lists for it (one call, kept a week); a file with no size is left out. 403 when `/download` refuses the fileset, 404 when it has nothing of the book |
| `/api/bible/sizes/text/:filesetId/:book` | `{ sample: { chapter, verses, bytes } }`: the book's first chapter as the `text` route answers it, in UTF-8 bytes, and its verses, for a list to say each chapter's size about |

A browser cannot read FCBH's or OpenBible's links itself (the page's content
security policy), so it keeps a library source's audio through
`GET /api/source-audio?url=<link>` (`apps/web/worker/sourceAudio.ts`, the same
bearer token): only links on core's `SOURCE_AUDIO_HOSTS`, streamed through
and never cached. Phones download from the links themselves.

How the Worker reads FCBH (`apps/web/worker/bible.ts`):

- **Filesets per testament.** Size `C` counts for both testaments, `OT` and
  `NT` for one, portions (`NTP`, `NTOTP`) only when nothing whole exists.
  Text is `text_plain`. Audio is a file (`audio` or `audio_drama`), never a
  stream (FCBH's HLS playlists carry the key), preferring MP3 over opus
  (opus16 has no timestamps), then non-drama, then the higher bitrate.
- **Offline** for a fileset is whether `/download/{fileset}/{book}/{chapter}`
  answers 200 for our key (403 when it does not), probed once with the first
  chapter of its testament (or with the chapter asked for, on the audio
  route). An allowance is cached a day; a refusal (401/403) an hour, and so
  are a Bible's details that say a medium may not be kept and a streaming
  link: Bible Brain has refused one machine every Bible for half an hour
  (LAN-517), and a phone told `offline: false` deletes what it kept of the
  fileset (LAN-558). For the same reason only a refusal answers `offline:
  false` to a phone that asks to keep a chapter (`?offline=1`) or to the
  `file` route: any other failure of `/download` is an error, after which
  the phone keeps what it has and asks again (LAN-607). A person who only
  listens then gets the streaming link, which is not cached.
- **Every call to FCBH has 20 seconds** (`DBP_LIMIT_MS`), its body
  included; a call that takes longer answers 502, like any other FCBH
  failure. The app's client holds each request to its own 2-minute limit
  (`limitedFetch`), and shows the last list or details it kept when the
  answer is a failure, as it does offline (`fresh`,
  `apps/mobile/src/sources/bibleBrain.ts`).
- **Caching** uses the Workers Cache API under our own URLs, never the
  caller's token or the key: a day for languages, Bibles, text, timestamps,
  copyright and the offline probe that allowed (an hour when it refused);
  up to three hours for an audio link that may be kept, an hour for a
  streaming one (FCBH signs them for about a day; `expiresAt` comes from the
  link).
- **Every answer is checked not to contain the key**, and an audio link must
  be an https `.mp3` or `.webm` file, or the route answers 404.
- `abbreviation` is the Bible id without its three-letter language prefix
  (`ENGESV` → `ESV`). FCBH marks the deuterocanon `AP`; those books are
  listed with `testament: 'OT'`. FCBH's timestamps start with a verse `0` row
  (the chapter's heading), passed on as it comes.

```ts
type Testaments = { OT?: string; NT?: string };            // fileset ids
interface BibleSummary {
  bibleId: string; name: string; abbreviation: string; language: string; languageName: string;
  text: Testaments; audio: Testaments;                    // text_plain and non-drama MP3 audio preferred
  timestamps: { OT: boolean; NT: boolean };               // FCBH has timings for that audio
}
interface BibleDetail extends BibleSummary {
  books: { book: string; name: string; chapters: number; testament: 'OT' | 'NT' }[];
  copyright: { text?: string; audio?: string };
  offline: { text: boolean; audio: boolean };             // /download allowed for our key
}
```

## Timing jobs

`request_timings` (an admin with Manage Reference) queues one source's audio
for some books; `timing_jobs_for` lists them with progress. fia-align's
`worker` (genesis-ai-dev/fia) claims a job (`timing_job_claim`), reports
progress and finishes with `timing@1` documents (`timing_job_finish`), each
with `check.ok` from its proportion test. An admin's app then publishes the
passing ones (`timing_job_results`): each becomes a `timing@1` in the
library, its book's `sourceBook@1` gets the hash, and the source item gets a
new version, so subscribers follow it like any other update.

### The batch run

Every Bible Brain recording FCBH has no timestamps for is timed by a batch
run in GitHub Actions (`.github/workflows/timings.yml`,
docs/decisions/2026-12-16-verse-timings-for-every-bible-brain-recording.md):

- **Plan** (each Monday, and by hand): `scripts/timings-plan.ts` reads every
  Bible, picks its recordings as the Worker does (`chooseFilesets`), leaves
  out those FCBH timed and those `/download/list` does not allow for our
  key, and queues one job for each New Testament and four for each Old
  (`scripts/timingsPlan.ts`, groups of about 250 chapters), New Testaments
  first. A batch job is LangQuest's (`org_id` `langquest`, item
  `biblebrain.<bibleId>`, asked by `timings-batch`); one for LangQuest's own
  editions (`langquest.source.*`) also publishes into that item, as above.
  The queue never takes the same recording and books twice
  (`timing_jobs_add_batch`).
- **Align** (each hour while jobs wait): up to 8 runners (`TIMINGS_RUNNERS`)
  run `scripts/timings/runner.py` with fia-align (`tools/fia-align`, moved
  here from genesis-ai-dev/fia). Each claims a job (a
  person's request first), saves each chapter's `timing@1` as it is made
  (`timing_job_save`), and ends the job; near its time limit it lets go
  (`timing_job_release`), and the next run's claim gets the chapters saved
  so far and goes on. Bible Brain calls are paced, three seconds apart for
  each runner, since the app shares the key. A job that ends with an error (a
  chapter Bible Brain lacks, audio that does not match its text) is not run
  again: that recording has no timings there. The ops dashboard says so only
  when 10 or more fail in a day.
- **Door**: the runs reach the queue only through the Worker's
  `/api/timing-jobs` (`apps/web/worker/timingJobs.ts`), which lets in
  `timings.yml` on main by its OIDC token; GitHub holds no production key.
  `GET` says how far the queue is (`timing_batch_status`).
- **Phones**: the Worker's `/timestamps` route answers our passing chapters
  in FCBH's shape when FCBH has none (`bible_brain_timing`), and a Bible's
  `timestamps` is true for a recording whose jobs all ended
  (`bible_brain_timed_filesets`). A phone keeps the answer like FCBH's, and
  asks again a week after a chapter had none (`bibleBrain.ts`).
- **Checking by ear**: `/timings-review` (`timingReviewPage.ts`) lists one
  sample chapter for each language (`timing_samples`: Mark 1, John 3, Luke 2
  or Genesis 1 when timed, else the first chapter timed). A Global Viewer
  plays it, sees each verse light up at its timing, and says good, close or
  off (`/api/timing-review`, `timing_reviews`). Open it while a tab is
  signed in to the ops dashboard.

## Guide editor

Write a guide (`guide_editor`, reached from Reference Material, or from a
study guide's Edit for the organization's own and Copy to adapt for FIA's
and other organizations') makes `study@2` documents with everything FIA's
material has. Web first; on a phone it edits text and records step audio.

- **Draft.** A pure reducer (`src/guides/draftModel.ts`) over details, steps,
  media and glossary, saved on the device as it changes (`draftStore.ts`),
  one draft per guide per device. One person edits a guide at a time: two
  drafts never merge, and the later publish is simply the next version.
- **Methods.** A new guide starts from FIA's six steps (the same ids,
  phases and purposes as `scripts/fia-adapter.ts`), one empty step, or the
  steps of a guide the organization already has.
- **Text.** Markdown with a toolbar: bold, list, a callout of each kind in
  `CALLOUT_KINDS` (`> [!kind] text`), and links to pictures, maps and terms
  by ref (`[the well](#m1)`). The preview is the step screen's own
  rendering (`study/ui.tsx` `SectionBody`). Unknown callout words read as
  `action`, so FIA's localized `[! kitendo]` still reads as "Stop here".
- **Files.** Audio is recorded with the app's recorder or uploaded (web);
  pictures, maps and films are uploaded on the web. Everything is kept in
  the blob store by SHA-256, as recordings are. Pictures get a phone copy
  made in the browser (canvas, 500px longest side, JPEG) as `lowHash`;
  films have no phone copy yet. Publishing uploads the files to
  `<org>/_org/<hash>.<ext>` in R2 through the Worker (decisions.md 69), then publishes the version.
  Readers fetch a missing file from there once and keep it.
- **License.** A new guide takes the organization's license. Adapting FIA
  keeps FIA's credit and CC BY-SA 4.0, which cannot be changed
  (share-alike); a source that forbids adapting cannot be published.
- **Publishing** needs Manage Reference; core `validateDoc` runs first and
  any problem is said in plain words with a link to where to fix it.

## Where the code is

| Part | Where |
| --- | --- |
| Formats, events, derivations | `packages/core/src/libraryDocs.ts`, `references.ts` |
| The five types material downloads under, the files a document names by type, and what a licence allows | `packages/core/src/contentTypes.ts` |
| A person's choice, the list a download shows, and what fetches by it | `packages/core/src/contentChoice.ts`, `apps/mobile/src/sync/contentChoice.ts`, `apps/mobile/src/study/contentListModel.ts`, `contentList.ts`, `useContentList.ts`, `ContentRows.tsx`, `apps/mobile/src/helps/helpsAhead.ts` |
| The list from a teammate's phone, and the sizes phones tell each other | `apps/mobile/src/map/TeammateListSheet.native.tsx`, `useBookTeammate.native.ts`, `apps/mobile/src/nearby/teammateList.native.ts`, `nearbySizes.native.ts`, `nearbySizesModel.ts`, `packages/sync/src/nearbyCopyDocs.ts` (`takeDocSizes`, `docSizesText`), `packages/core/src/libraryInUse.ts` (`docsChoiceLeavesOut`) |
| The list after a join offline | `apps/mobile/src/map/JoinList.native.tsx`, `mapModel.ts` (`joinListBook`), `apps/mobile/src/nearby/joinList.ts`, `nearbyPhone.native.ts` (`joinIncludes`), `packages/core/src/nearbyJoin.ts` (`newcomerOrgState`) |
| A document's size by type, and the pass that keeps it | `packages/core/src/contentSizes.ts`, `server/librarySizes.ts`, `supabase/migrations/20261211190000_library_document_sizes.sql` |
| SQL | `supabase/migrations/20261005200000_reference_material.sql` |
| Bible Brain routes | `apps/web/worker/bible.ts` |
| Reader, sources, explore, record of use | `apps/mobile/src/sources/` |
| Admin: recommendations, coverage, passage links, timings | `apps/mobile/src/screens/config.tsx`, `apps/mobile/src/reference/` |
| Guide editor | `apps/mobile/src/guides/`; reading `study@2` in `apps/mobile/src/study/` |
| What comes with a kept passage that no guide names | `apps/mobile/src/keyTerms/wordFilesModel.ts`, `useWordFilesAhead.ts`, `WordFilesFinder.tsx`, `apps/mobile/src/helps/helpPictures.ts`, `helpPicturesModel.ts`, `apps/mobile/src/study/StudyPrefetch.tsx`, `packages/core/src/sharedKeyTerms.ts` (`sharedRecordingsLinked`), `packages/core/src/libraryInUse.ts` (`libraryFilesOf`) |
| Seeding LangQuest's sources | `scripts/library-seed.ts`, `scripts/sources-seed.ts` |
