# Plan: a person chooses what reference material downloads, by type, from the server or a teammate's phone

Kind: plan · Status: built, phases 1 to 7, with Carl's answers in section 10 (2026-12-11); not yet run on phones, and two imports are to run again (below). Phases 1 to 6: the types (`packages/core/src/contentTypes.ts`), the admins' switches (`packages/core/src/references.ts`, `apps/mobile/src/reference/ContentTypesRow.tsx`), the sizes (`packages/core/src/contentSizes.ts`, `server/librarySizes.ts`), the download's list from the server with the choice a phone keeps (`packages/core/src/contentChoice.ts`, `apps/mobile/src/study/contentListModel.ts`, `apps/mobile/src/sync/contentChoice.ts`), the list from a teammate's phone, with a session that asks only for what was included (`packages/core/src/libraryInUse.ts`, `packages/sync/src/nearbyCopyDocs.ts`, `apps/mobile/src/nearby/teammateList.native.ts`, `apps/mobile/src/map/TeammateListSheet.native.tsx`), and the newcomer's list after a join offline (`apps/mobile/src/map/JoinList.native.tsx`, `packages/sync/src/nearbyFiles.ts` `joinIncludes`). How they work is in `docs/reference-material.md` (Sizes, What a download includes, From a teammate's phone, After a join offline) and `docs/nearby-sync-plan.md` (5.12, What a person left out). Phase 6 as built differs from section 7 in three ways: the list opens on the newcomer's Map once the join is over, not during it, and what they include comes in a session that follows while the two phones are together; a join still brings every document the language uses, and its passages' guide files and key words' audio, so only Bible audio waits for the list; and closing the list records nothing, so the passages keep the remembered choice. An item linked only to single passages is not in the list. On a phone a kept book's "What it includes" button shows only once nothing of the book is left to download and nothing is coming, since a third button wrapped the row; a book kept in part changes its list after the rest is down, or by Stop keeping and downloading again. Phases 5 and 6 have unit and two-phone session tests but no fleet scenario, and have not run on two real phones. Phase 7 (section 8): a kept passage's download takes along the recordings of the key words linked to its chapters and LangQuest's copies of the pictures on them, and a language's kept passages the shared key words' recordings its words link to (`apps/mobile/src/keyTerms/wordFilesModel.ts`, `apps/mobile/src/helps/helpPictures.ts`, `apps/mobile/src/study/StudyPrefetch.tsx`); between phones go films' phone copies, key words' recordings by hash, pictures' copies and the organization's shared recordings, and a guide file named by hash no longer goes by its address (`packages/core/src/libraryInUse.ts`, `packages/sync/src/nearbyFiles.ts`, `nearbyCopyDocs.ts` `libraryFilesNamed`); the `aquifer-ubs` importer keeps a copy of each picture and names it in every set, and the `aquifer-bibles` importer names each chapter's recording's hash and size beside Aquifer's address, from the pass that makes its verse timings (`server/aquiferUbsImport.ts`, `server/aquiferBiblesImport.ts`). Phase 7 as built differs from section 8 in two ways: key words' recordings and pictures are taken by the passage's chapters, not its verses; and Aquifer's Bible audio is hashed and stays on Aquifer's server, as the BSB's stays on its publisher's, so LangQuest stores no copy of it. Since 2026-12-16 the list counts a key-word list's recordings and a book's pictures as the download takes them, by the passages' chapters, and sizes a copy a document on the phone names without a size from the server's average (`docs/reference-material.md`, "A document already on the phone"). To do by the developer on the hosted project, since they write to it: run LangQuest's `aquifer-ubs` and `aquifer-bibles` imports again and publish them (`docs/publisher-imports.md`); until then UBS's pictures load from the web and Aquifer's Bible audio is named by address, as before. Not done: fleet scenarios for phases 5 to 7, UI tests for the sheets, and a run on two real phones; the two rights section 8 says each library item would state are still worked out per publisher in `contentTypes.ts`. The decision is `docs/decisions/2026-12-11-reference-material-downloads-by-type-and-each-person-chooses.md`.

## 1. Why

Carl's strategy (2026-12-11): everything a team makes, and all reference material its licence
allows, can be downloaded for offline and passed between phones with Share nearby, joining
offline included. Only a licence keeps material from a phone or from a teammate.

That can be a very large download. Berean Standard Bible audio is 127 MB for Matthew and
4.2 GB for the whole Bible (`library/bsb-audio.json`), and a passage's films are about 3 MB a
minute. So reference material is divided into a few types. Before a download starts the
person sees each type's size for what they asked for and includes or leaves out each one.
Admins of the organization and of the language decide which types are offered. The list is
the same whether the files come from the server or from a teammate's phone.

Where the app stands today, type by type, is in the table Carl and Caleb read on 2026-12-10
(the reference docs it was drawn from: `docs/blobs.md`, `docs/reference-material.md`,
`docs/nearby-sync-plan.md` sections 5.6, 5.12 and 10). In short:

- A book's download sheet says the size of its recordings and has one row for videos
  (`KeepSheet`, `apps/mobile/src/sync/offline.tsx`). Its reference material comes too,
  "though its size is not known before it does" (`keepAsk`, `sync/offlineModel.ts`).
- Study notes and dictionary articles are fetched when a passage opens them, not by a
  download.
- Films, Aquifer's Bible audio, UBS pictures and FIA's key-word recordings never pass between
  phones, for technical reasons and not for a licence.
- Bible Brain audio never passes between phones, by its licence.

## 2. What a person sees

A book's download sheet lists the team's recordings, then one row for each type of reference
material, each with its size and a switch. An example for "Download Matthew" (the sizes are
made up, except BSB audio):

| Row | Still to fetch | Choice |
|---|---|---|
| Recordings (the team's work) | 240 MB | Always comes |
| **Bible text** | | |
| Berean Standard Bible | 0.3 MB | On |
| Nepali ULB | 0.4 MB | Off |
| **Bible audio** | | |
| Berean Standard Bible | 127 MB | On |
| A Bible Brain recording | | Plays online only (licence) |
| **Study guides** (FIA) | 35 MB | On |
| **Notes and dictionaries** | | |
| Aquifer Open Study Notes | 1 MB | On |
| Aquifer Bible Dictionary | 2 MB | On |
| **Videos** | 310 MB | Off |
| Download | 405 MB | 6% of this phone's free space |

The rules:

- **The team's own work always comes.** Its text is already on every member's phone. Its
  recordings for the request are the first row, with no switch.
- **A type with one item is one row.** A type with two or more items configured for the
  language opens to a row for each item, so a person can take one Bible and leave another.
- **A size is what is still to fetch.** Files already on the phone are not counted. The
  button says the total, and the room line says the part of the free space it takes, as today.
- **A row that cannot come says why**, with no switch: "Plays online only" for a licence, or
  "Not on Sam's phone" from a teammate.
- **The choice is made for each download** and kept with the passages it downloaded, so
  Matthew can have its audio and Luke not. The phone remembers the last choice for each
  language and fills the next sheet with it.
- **In a person's first list every switch is on except Videos.**
- **A person's own work downloads with no sheet**, as today (passages asked of them or worked
  on, `defaultOfflineScope`). It follows the remembered choice, which Sync and offline shows
  and changes.
- **A kept book can change.** Its line opens the same list, to add an item (a further
  download) or remove one (which frees its files).
- **A passage's own button stays one tap** (decision 166) and uses the remembered choice. It
  takes the place of today's "Keep its reference material too" switch.
- **A browser shows no list.** It did, for what a browser can keep, until 2026-12-23
  (`docs/decisions/2026-12-23-a-browser-offers-nothing-to-keep-for-offline.md`).

## 3. The types

Five types, by what the material is for. Each library item belongs to one type, and an item
with films also feeds Videos.

| Type | The question it answers | Holds today | Size | Future material that fits |
|---|---|---|---|---|
| **Bible text** | Is it the Bible, to read? | BSB, Aquifer, eBible and DBL Bibles, other organizations' shared Bibles, Bible Brain text, verse timings | Small: under 1 MB a book | Interlinears, new translations |
| **Bible audio** | Is it the Bible, to hear or watch? | BSB, DBL, Aquifer and Bible Brain recordings | Large | Sign-language Bibles, dramatized recordings |
| **Study guides** | Does it lead someone through a passage, step by step? | FIA guides and a team's own guides, with their pictures and step recordings | Medium: an FIA guide names about 12 files a passage | Other methods, training courses, checklists |
| **Notes and dictionaries** | Does it explain a verse, a word or a place? | Study notes, question sets, dictionaries, lexicons, key-word lists and their recordings, UBS pictures | Small to medium | Commentaries, maps, translation manuals |
| **Videos** | Is it a film that one of the above shows? | FIA's guide films, the Video Bible Dictionary's films | Large | Any film in a guide or a note |

- **Bible audio is apart from Bible text** because it is the largest material by far, and its
  licences differ: Bible Brain audio may be kept only where FCBH allows, and never passed on.
- **Videos are apart from the items that show them**, so a guide's text, pictures and step
  recordings can come without its films. That is what the videos row does today.
- **Not reference material, so never in the list:** the language's own setup (its template,
  flow, book names, numbering and labels) is a few small documents and always comes. The
  team's own key words and their recordings are the team's work.

### 3.1 Adding or splitting a type later

Carl (2026-12-11): the five are good for now, and must be easy to extend.

- **One table in core defines the types.** Each entry has its id, its place in the list, its
  name's key in the catalogs, whether its switch starts on, and the item kinds and file
  formats that belong to it. The sheet, the admin screens, the size table and the offer
  between phones all read it, and nothing else names a type.
- **A type's id is a plain word in events, saved choices and messages**, not a fixed list in
  their shape. A new type needs no new event version: an entry in core's table, a line in
  the server's check, and its name in the catalogs.
- **A new type can name the type it came from.** If Notes and Dictionaries split, the new
  type starts with each admin's setting and each person's choice for the old one, so
  nobody's settings reset.
- **An older app ignores a type it does not know.** It keeps the setting, shows no row and
  fetches none of it. It could not read that material anyway, as with a document format it
  does not know today (`mayGoInStartingCopy`, `packages/core/src/libraryInUse.ts`).
- **A test holds the table whole.** Every document format and file format belongs to exactly
  one type, so new material cannot ship without one.

## 4. What admins set

Each type is on or off at two levels, and a type is in a person's list only when both are
on. The organization limits; a language narrows.

- **Organization.** A switch for each type, for all its languages, on the organization's
  reference material. An event on the organization's stream, a register per type, written
  with Manage Reference at the organization.
- **Language.** The same switches on the language's reference material, where "Videos on
  phones" is today. A type the organization turned off shows as off and locked, and says
  so. An event on the language's stream, written with Manage Reference, as the videos
  setting is.
- **Until an admin chooses, a type is on**, except Videos at the language, which stays off
  until its admin turns it on (Caleb, 2026-12-09).
- **Which items a type holds does not change.** They are what the language is offered today:
  what the organization recommends, what the language's admin adds or hides, and the Bibles
  a person chose for themself (`packages/core/src/references.ts`).
- **A switch stops new downloads, not kept files.** Turning a type off takes it out of the
  list. What a phone holds stays until the person removes it.
- **The receiving phone applies the switches.** They are about room, not secrecy, so a
  teammate's phone does not check them. Licence limits are held on both phones, as today.
- **Offline phones use the last setting they saw.** The organization's switches are
  organization changes, which reach a phone only from the server
  (`docs/nearby-sync-plan.md`, section 10). A newcomer's starting copy carries them.

This takes the place of the videos setting (`v1.VideoDownloadsSet`: always, never, each
person chooses). "Always" and "each person chooses" both read as Videos on, and "never" or
nothing as off. Nothing downloads without the person's own switch, so "always" goes. The old
event stays readable for good, and the app stops writing it.

## 5. Sizes

The phone must know each row's size before anything downloads, and today it knows two. This
is the plan's main technical risk.

| Content | Known before a download today |
|---|---|
| The team's recordings | Yes (`LanguageSession.offlineCost`) |
| Videos | Yes (each film's document names its phone copy's size, `lowBytes`) |
| Bible audio | Partly: a chapter's size is optional in its document |
| Guide pictures and step recordings | No |
| Notes, dictionaries, Bible text | No |

A guide's files are named in one document a passage, so sizing Luke's guides by reading
documents means fetching 97 of them first. The proposal:

1. **The server keeps a size table for each published version of an item**: for each book
   and chapter, the bytes of text, pictures, audio and video it names, by type. It is built
   when a version is published or seeded, and once by a job for what is published already.
2. **The phone asks for an item's table once and keeps it.** The sheet opens at once and
   says "about" sizes, summed over the request's chapters.
3. **The exact number follows.** Once an included item's text arrives, the phone works out
   which files it lacks, as it does today, and the progress counts those.
4. **From a teammate, the teammate's phone answers** (section 6). What matters there is what
   that phone holds, which only it knows.
5. **New documents name each file's size.** The seeds, the importers and the guide editor
   write it, so a table is a sum and never a probe.

Two caps stand in for a choice today and go: 1 GB of reference audio (`SOURCE_CACHE_BYTES`,
`apps/mobile/src/sources/offline.ts`) and the 256 MB of spare room for key-word recordings.
What a person chose is checked against the phone's room before it starts, as a book's
recordings are, and is kept until they remove it (decision 226). The limit on downloaded
recordings is not this plan's and stays.

## 6. Share nearby

"Download from Sam's phone" on the Map opens the same sheet, with the sizes of what Sam's
phone holds. Today that tap starts the download at once (`docs/book-download-plan.md`,
section 2).

- **A row says what the teammate has.** Whole: its size. In part: "Sam's phone has 60 of
  85 MB". None: "Not on Sam's phone". Kept from passing on by a licence: "Needs a
  connection".
- **A kept book's list is filled from that phone too** (Carl, 2026-12-22). Offline, "What it
  includes" shows what the teammate in range has, and where they have something that is on,
  Save is "Download from Sam's phone". With nobody in range it says that what is turned on
  comes when a teammate who has it is near, or once online.
- **A session asks only for what was included.** The sharing that runs while LangQuest is
  open follows each kept passage's choice too, as it follows kept passages today.
- **The team's own work does not change**: all of the language's events, and its recordings
  in today's order (needed, open for review, backups).
- **An excluded item's text is not sent.** Today every document the language uses travels
  (`docsThisLanguageUses`). Only an item's head would, so the list can name it.
- **A chosen download is outside the limit** a teammate has while LangQuest is open, as a
  save from a teammate's phone is today.
- **What a phone can pass on is what it downloaded.** Someone who downloads a book with
  every type in town can give all of it to the team, except what a licence keeps back.
- **Older apps carry on as today.** Both phones name a new ability in Hello, as they do for
  `library-files` and `join-work-set`, and the new messages (asking for an offer, and the
  offer: for the passages asked, what this phone holds of each item) go only when both do.
- **Organization changes still come only from the server.**

## 7. Joining offline

The newcomer chooses, on their own phone, with sizes from the phone letting them in.

1. The teammate picks "They will work on", as today.
2. The starting copy brings what the newcomer needs to begin: the language's state and its
   members' names, the part of the organization the language needs (now with the
   organization's type switches), the language's setup, and the chosen book's recordings.
3. The newcomer's phone then shows the list for that book. They choose, and the rest comes
   in the same meeting.
4. If they close the list, the text types come and the media wait. The book's line offers
   the list again.

## 8. What must change so everything can be kept and passed on

Nine kinds of content cannot be downloaded, or cannot pass between phones, for a technical
reason and not a licence.

| Content | Type | Today | Change |
|---|---|---|---|
| Study notes and question sets | Notes and dictionaries | A book is fetched only when a passage opens it. Nearby carries only the books a teammate happened to open. | A download fetches the kept passages' books. |
| Dictionaries and lexicons | Notes and dictionaries | Articles are fetched when opened. | A download fetches the kept books' indexes and articles. |
| Bible Brain text | Bible text | Kept once read. | A download fetches it where FCBH allows keeping. Never passed on. |
| Aquifer Bible audio (Hindi IRV, Nepali ULB) | Bible audio | Named by web address, so not passed on. | LangQuest keeps copies named by hash, as for BSB. |
| FIA guide pictures and step recordings | Study guides | Passed on by address, on the teammate's word. | Passed on by the hash of LangQuest's copy (docs/decisions/2026-12-02-langquest-keeps-the-files-its-fia-guides-name.md), checked. |
| FIA key-word recordings | Notes and dictionaries | Played from their address and never kept. | Kept and passed on by hash, with their passages. |
| Films | Videos | Kept where the admin allows. Never passed on. | Passed on by hash (the phone's copy and its still picture), over Wi-Fi as every file is. |
| UBS pictures | Notes and dictionaries | Web only, never kept. | LangQuest keeps copies named by hash; kept and passed on. |
| The organization's shared key words' recordings | The team's work | Play only if played once online. Not passed on. | Downloaded with the language's key words that link to them, and passed on by hash where the receiving phone's copy of the organization names them. |

What a licence still keeps back, and the list says so on the row:

- **Bible Brain audio and text** are kept only where FCBH's `/download` allows, never passed
  between phones, and purged if FCBH revokes them (`docs/reference-material.md`).
- **A DBL Bible** never leaves the organization that brought it in
  (docs/decisions/2026-12-04-an-organization-brings-in-dbl-bibles-with-its-own-key.md). Its
  members download it and pass it to each other.

Each library item would state two rights that the list and the sharing both read: whether it
may be kept, and whether it may be passed on. Today those rules are spread over the code for
each publisher. The other publishers' open licences are enough for both (Carl, 2026-12-11).

## 9. Phases

Each phase ships by itself. Phases 1 to 4 give the download from the server; 5 and 6 bring
it to Share nearby; 7 closes the gaps of section 8 and can run beside them.

1. **Types and rights in core.** One function gives an item's type and a file's type, and
   each item states whether it may be kept and passed on. No behaviour changes. A test
   holds that every document format and file format has a type.
2. **Admin switches.** The two events, their folds and the server's checks, the
   organization's and the language's screens, and reading the old videos setting as Videos
   on or off.
3. **Sizes.** The server's size table for each item version, the job that fills it for what
   is published, and the seeds, importers and guide editor writing each file's size.
4. **The list, from the server.** The sheet's rows by type and item, the remembered choice,
   the choice kept with each downloaded passage (in place of today's two kept lists), the
   own-work setting on Sync and offline, and adding or removing an item on a kept book. A
   download fetches notes, dictionary articles and Bible Brain text. The two caps give way
   to the room check.
5. **The list, from a teammate.** The offer messages, the sheet on "Download from Sam's
   phone", and a session that asks only for what was included.
6. **Joining offline.** The lighter starting copy, then the newcomer's list.
7. **Everything travels.** Aquifer audio and UBS pictures as LangQuest's copies by hash,
   FIA's files and key-word recordings by hash, films between phones, and shared key words'
   recordings.

Each phase carries its tests (core units, a fleet scenario for 5 and 6, UI tests for the
sheets), its words in all 16 catalogs, and its reference docs: `docs/blobs.md`,
`docs/reference-material.md`, `docs/library.md`, `docs/events.md` and
`docs/nearby-sync-plan.md`. Each checks the store declarations; nothing new is collected or
sent outside the team, so they probably stand.

## 10. Carl's answers (2026-12-11)

1. **Types are by purpose**, and a type with more than one item configured for the language
   lists each item to include or leave out.
2. **The five types of section 3 are good for now**, built so that one is easy to add.
3. **The organization limits and a language narrows.**
4. **An admin's setting for a type is on or off.** "Always" goes.
5. **The choice is made for each download**, filled in from the last one.
6. **A person's own work follows the remembered choice.**
7. **Every switch starts on except Videos.**
8. **Manage Reference at the organization** sets the organization's switches.
9. **The 1 GB limit on reference audio gives way to a check of the phone's room.**
10. **A newcomer joining offline chooses on their own phone.**
11. **The publishers' open licences are enough** to pass their files between a team's
    phones. Only Bible Brain, and DBL outside its organization, are kept back.

## 11. Decisions it amends

The new decision is `docs/decisions/2026-12-11-reference-material-downloads-by-type-and-each-person-chooses.md`.
Each of these has an amendment of the same day that says what changes for it, and that its
code stands until the phase named here is built:

| Decision | What changes | Phase |
|---|---|---|
| `2026-12-08-an-admin-chooses-whether-phones-download-videos` | On or off for each type at two levels takes the place of the three settings. An organization's setting, which it turned down, comes in. | 2 |
| `2026-11-20-a-book-has-its-own-download-button` | The two kept lists become a choice kept with each passage. The sheet gains the rows. The 1 GB of reference audio goes. | 4 |
| `2026-12-01-a-books-download-says-how-it-goes-and-how-it-ended` | A download from a teammate's phone opens the sheet first. | 5 |
| `2026-12-09-guide-files-go-only-to-phones-that-keep-the-book` | Stays, and narrows: only to phones whose choice includes the guide. | 5 |
| `2026-11-24-library-files-move-between-teammates-as-reference-files` | "Never a film" is reversed. FIA's files go by hash, checked. | 7 |
| `2026-12-03-ubs-pictures-are-a-set-on-verses` | The pictures are kept offline and passed on. | 7 |
| `2026-12-03-open-bibles-come-from-aquifer` | Its recordings are named by hash. | 7 |

Two rules it keeps as they are: organization changes reach a phone only from the server
(`docs/nearby-sync-plan.md`, section 10), and no shipped event changes shape (the videos
event stays, and the switches are new events).

## 12. Not in this plan

- **A whole dictionary on the phone**, so that looking up any word works offline. This plan
  fetches the articles of the kept books.
- **Carrying material a phone does not need itself**, for teammates. A person can already
  download a book with every type and pass it on.
- **The limit on downloaded recordings**, and a download of a testament or a whole language
  (`docs/decisions/2026-11-20-a-book-has-its-own-download-button.md` says a size budget comes
  first).
- **Tutorial videos**, which are on YouTube and are not reference material.
