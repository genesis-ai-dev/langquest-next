# Publisher imports

Kind: reference

A publisher keeps its material in an organization of its own, with its blue
check (docs/verified-organizations.md), and brings it in with an importer
LangQuest staff turn on for that organization (decisions.md 174). Other
organizations follow what it publishes, as they follow any shared library
item, and get each new import as an update.

## Turning an importer on

Staff check that the organization owns the material the importer reads
(its blue check says its admins speak for its website), then:

```sh
npm run publisher-import -- grant <organization id> fia --hosted          # Bible Aquifer's FIA
npm run publisher-import -- grant <organization id> fia --source <owner>  # another GitHub owner's copy
npm run publisher-import -- grant langquest aquifer-notes --hosted        # Aquifer Open Study Notes, into LangQuest's library
npm run publisher-import -- grant langquest aquifer-uw --hosted           # unfoldingWord's notes, words and questions, LangQuest's only
npm run publisher-import -- grant langquest aquifer-ubs --hosted          # the UBS lexicons of animals, plants and human-made things, and UBS Images, LangQuest's only
npm run publisher-import -- grant langquest aquifer-bibles --hosted       # Bible Aquifer's open Bibles, with their chapter recordings, LangQuest's only
npm run publisher-import -- grant langquest aquifer-dict --hosted         # Bible Aquifer's Bible dictionaries and lexicons, LangQuest's only
npm run publisher-import -- grant langquest ebible --hosted               # every Bible eBible.org lets anyone share, LangQuest's only
npm run publisher-import -- list --hosted
npm run publisher-import -- revoke <organization id> fia --hosted
```

The Digital Bible Library (`dbl`) is the exception: an admin with Manage
Reference turns it on by entering the organization's DBL key on Reference
Material. The Worker checks the key with DBL, then keeps it in Vault
(`POST /api/orgs/<org>/dbl/key`, `dbl_key_put`); the sheet lists the Bibles
it opens (`GET /api/orgs/<org>/dbl/bibles`). Removing the key in the sheet
(`dbl_key_remove`) turns the importer off. The local stack points the Worker
at a stand-in for DBL (`DBL_API_URL`, `e2e/fixtures/fakeDbl.ts`).

Revoking stops runs under way at their next step; what the organization
already published stays. The script puts your `git config user.name` on
each change.

| Importer | Reads | Makes |
| --- | --- | --- |
| `fia` | `github.com/<source>/FIATranslationGuide`, `FIAKeyTerms`, `FIAImages`, `FIAMaps` (raw files, no key) | one `collection@1` per language (`fia.<language>`, "FIA study guides (English)") listing a `study@1` guide per passage, with each step's audio, the key terms, pictures and maps its text points at |
| `aquifer-notes` | `github.com/<source>/AquiferOpenStudyNotes`, `AquiferOpenStudyNotesBookIntros`, `AquiferOpenStudyNotesBookIntroSummaries`, `AquiferOpenStudyNotesProfiles` (raw files, one file a book), and Aquifer's catalog (`catalog.aquifer.bible/api/catalog`) | per language, a `helps@1` (`aosn.<language>`, "Aquifer Open Study Notes (English)") listing a `helpBook@1` per book: its summary and introduction, then its notes where each starts; and the people as a key-word list (`aosn-people.<language>`, `material@1` of kind `key_terms`, decision 172), each linked to the verses it cites. Every item's `source` carries Aquifer's licence and credit (CC BY-SA 4.0, adapted from Tyndale Open Study Notes) |
| `aquifer-uw` (LangQuest only: the app has no page for it) | `github.com/<source>/UWTranslationNotes` and `UWTranslationQuestions` (one file a book), `UWTranslationWords` (one file a run of the alphabet), and Aquifer's catalog | per language, a `helps@1` (`uwtn.<language>`, "unfoldingWord® Translation Notes (English)") listing a `helpBook@1` per book, or per run of chapters when the book is over 600 KB: each book's and chapter's introduction, then each note where it starts, in unfoldingWord's order, with the words it is about as its `quote`; and the words as a key-word list (`uwtw.<language>`), each found by its forms, linked to the words it names and to its verses; and the questions as a `helps@1` of kind `questions` (`uwtq.<language>`) in the same way, each question over its answer, in unfoldingWord's order. Every item's `source` carries unfoldingWord's licence (CC BY-SA 4.0) and who adapted it into the language, from the catalog (decision 2026-12-03-unfoldingword-notes-come-from-aquifer) |
| `aquifer-ubs` (LangQuest only: the app has no page for it) | `github.com/<source>/UBSFaunaLexicon`, `UBSFloraLexicon`, `UBSRealiaLexicon` and `UBSImages` (a folder a language), and Aquifer's catalog | per language, one lexicon a step, then its pictures (below), each a key-word list (`material@1` of kind `key_terms`, a set of its own: `ubs-fauna.<language>` "Animals in the Bible (English)", `ubs-flora.<language>` "Plants and Trees in the Bible", `ubs-realia.<language>` "Human-made Things in the Bible"): an entry a word, found by each of its names, its Hebrew, Aramaic and Greek words with their verses, what it is and how to translate it, linked to its verses (an entry only in the deuterocanonical books by its name alone) and to the lexicon's other entries. Each item's `source` carries the United Bible Societies' licence and credit (CC BY-SA 4.0, adapted from the UBS handbooks by Hope, Koops and Pritz) (decision 2026-12-03-ubs-lexicons-are-key-word-lists). UBS Images become a set of pictures on verses a language (`helps@1` of kind `pictures`, `ubs-images.<language>` "UBS Images (French)", a row for each run of verses a picture shows, its title the row's text, the picture by its address on Aquifer's server): the run's first pictures step reads the English pictures once, a file each (1,054 files), and keeps them as the English set (`cursor.pictures`); each language's step reads them back (`import_run_documents`), eight books at a time so that it holds no more, and gives them that language's titles from the English folder's `metadata.json`. A schedule takes no new step past `IMPORT_REQUESTS` files (decision 2026-12-03-ubs-pictures-are-a-set-on-verses) Since 2026-12-11 the run also keeps a copy of each picture in LangQuest's files (`langquest/_org/<sha256>.<ext>`, `copyPictures`), 40 a step, after it has read the English pictures and before it builds any language's set; each set, English too, then names the copy beside the picture's address (`pictureFile`), so phones keep pictures with kept passages and pass them on. A picture Aquifer does not answer for keeps its address alone. The copies made so far are in the run's cursor (`pictureFiles`, `picturesCopied`). Since 2026-12-15 the step that reads the English pictures also reads UBS's own list of its pictures (`ubs-release.xml` in `github.com/ubsicap/ubs-open-license`, 5.8 MB) and puts each picture's credit and licence on its rows (`pictureCredit`, matched by file name); a picture the list does not name is under the set's credit, and a list that cannot be read leaves the run as before (decision 2026-12-15-one-licence-name-and-short-credit-per-source). |
| `aquifer-bibles` (LangQuest only: the app has no page for it) | `github.com/<source>/<Bible>` for each Bible Aquifer's catalog lists in the language with an open licence (CC0, CC BY, CC BY-SA), except those LangQuest offers itself (`BIBLES_LANGQUEST_HAS`): its books (one file a book) and, where it has a recording, each book's timing file | one Bible a step, each a `source@1` (`aquifer-bible.<language>.<code>`, the code in lower case, "Indian Revised Version") listing a `sourceBook@1` per book: its verses by chapter, a bridge as one row, the book's name as the Bible writes it, and each chapter's recording by its address on Aquifer's server (`cdn.aquifer.bible`) with its length, and its verse timings: a `timing@1` a chapter from the book's timing file (where each verse starts and ends, marked by hand, so `source: manual`), named by the recording's SHA-256 and its length counted from its MP3 frames. A Bible with a recording keeps its books first, then reads its recordings about 30 MB (or 40 chapters) a step to measure them, keeping each book again once its chapters are timed, each chapter then naming its recording's SHA-256 and size beside the address (since 2026-12-11, docs/offline-content-plan.md section 8: a phone that keeps the chapter can pass it on by Share nearby, and a download says how large it is; nothing is copied) (the Hindi Indian Revised Version's 1,189 chapters are about 1.4 GB, about 50 steps). Its numbering is the library numbering its text fits (every chapter's last verse and every book's chapter count, as decision 198's survey judges, allowing a few chapters that end up to three verses off); a Bible that fits none is left out and logged. It may be kept offline, and carries its licence and credit (decision 2026-12-03-open-bibles-come-from-aquifer) |
| `aquifer-dict` (LangQuest only: the app has no page for it) | `github.com/<source>/AquiferOpenBibleDictionary` (13 languages) and `DictionaryBibleThemes` (English), one file a run of the alphabet, and Aquifer's catalog | one dictionary a step, each a `dictionary@1` (`aobd.<language>`, "Aquifer Open Bible Dictionary (English)"; `dbt.eng`) holding its words for search, its articles as markdown in the order of their headwords in `dictionaryPart@1` parts of about 300 KB, and a `dictionaryBook@1` index a book of the passages each article is about (Aquifer's `associations.passage`). A link to another article of the same dictionary is a link to it. English's 6,130 articles make 34 parts and 66 indexes, 10.7 MB together. The lexicons of the original words (`ubsdgnt.<language>` in 5 languages, `ubsdbh.<language>` in 6, `asl.eng`, `bdb.eng`, `bdba.eng`) are dictionaries of kind `lexicon`: each article is a Greek, Hebrew or Aramaic word, kept with its Strong's number where it names one and its first meaning; its ids are made short (UBS's `003480000000000` is `3480`, BDB's `BDB02375` is `2375`); its index a book comes from Aquifer's alignments of the original text (SBLGNT, WLC) to it (`alignments/json/<NN>.alignment.json`, a book a file, read and kept a book at a time), a row a verse numbered by LangQuest's `org` versification, its words in the order they stand, and each word counts the verses it is in (`n`), so a passage shows its rarest words first. Articles are read one at a time as each file arrives (`jsonArrayItems`): UBS's Hebrew lexicon has a 14 MB file. Locally, held to a 40 MB heap, UBS's Hebrew (7,932 words, 10.2 MB to download) and BDB's Hebrew (3,005 words, 11.8 MB) each take one step of about 8 s of CPU. The Video Bible Dictionary (`vbd.<language>`, 18 languages, FIA's 99 films) is a dictionary of kind `videos`: an article is its film, by FIA's address, its length and its still picture; once the `video-copies` workflow has made LangQuest's small copy of a film (360 lines, about 3 MB a minute, in the repository's `video-copies` release with `manifest.json`), the import first copies each copy and still picture into LangQuest's files (`langquest/_org/<hash>.<ext>`), a dozen films a step and each once, and the article names them by hash (`lowHash`, `lowBytes`, `poster`). Run the workflow before the import; a film with no copy plays from FIA's address. Biblica's Key Terms (`BiblicaStudyNotesKeyTerms`, 551 terms in 12 languages) come last in each language, a step of their own, as a key-word list (`material@1` of kind `key_terms`, `bkt.<language>`, "Biblica Key Terms (English)"): each term's first sentence its short meaning, the article its meaning; a language with fewer than 50 terms gets none. Every item carries its licence and credit (decision 2026-12-07-dictionaries-are-a-kind-of-reference-material) |
| `dbl` (any organization, with its own key: no staff step) | DBL's API (`api.library.bible/v1`) with the organization's DBL key, kept in Vault: the text entries it opens, and for each Bible asked for, the files of its latest release (`/content-entries/<id>/files`): one USX file a book, `versification.vrs` | one Bible a step, each a `source@1` (`dbl.<language>.<DBL id>`, the Bible's own name) listing a `sourceBook@1` per book: its verses by chapter from the USX (2 or 3), a bridge as one row and a verse in parts (`4a`, `4b`) as one, no notes, headings or alternate numbers, the book's name from its running header. Its numbering is the library numbering its `versification.vrs` gives in every chapter of every book, else the one its text fits; a Bible that fits none is left out and logged. It carries DBL's copyright statement, may be kept offline, and is published into the organization's own library only: the server refuses to share it (decision 2026-12-04-an-organization-brings-in-dbl-bibles-with-its-own-key). A part may join a recording to the Bible (`<text id>-<audio id>`) or be a recording alone: each chapter's file (`release/audio/MAT/MAT_001.mp3`, or Faith Comes By Hearing's `B01___01_Matthew…mp3`) is copied, ten a step, into the organization's files (`<org>/_org/<hash>.mp3`), and each chapter of the book names it by hash; a recording alone is numbered as English is |
| `ebible` (LangQuest only: the app has no page for it) | eBible.org's list of Bibles (`ebible.org/Scriptures/translations.csv`, kept ten minutes by a step), and for each Bible of the language that can be downloaded, its copyright page (`ebible.org/<id>/copyright.htm`) and its zip of USFM files (`ebible.org/Scriptures/<id>_usfm.zip`), asked for as `LangQuest-Importer/1.0` | one Bible a step, each a `source@1` (`ebible.<language>.<id>`, the id in lower case, the Bible's own title) listing a `sourceBook@1` per book: its verses by chapter from the USFM (read by `@langquest-next/own-content/usfm`, as an organization's own Bible is), a bridge as one row and a verse in parts as one, the words and punctuation as written, no notes, cross references, headings, introduction or word attributes, the book's name from its running header. A Bible whose page grants no public domain, CC0 or Creative Commons licence is left out, and so are eBible's copies of Bibles LangQuest offers (`EBIBLE_LANGQUEST_HAS`). A Bible eBible files under a wrong language code is filed under the right one (`EBIBLE_LANGUAGE_FIXES`: Larrakia, eBible's "lng", is "lrg"; Zul, eBible's retired "plj", is "zlu"). Its numbering is the library numbering its text fits, as `aquifer-bibles` judges, else the one its chapters run past by three verses or fewer in few chapters (`numberingByOverruns`); a Bible that fits none is left out and logged. It carries its licence and credit (holder, language, contributors, its page on eBible) and may be kept offline. Staff ask for the first 40 languages; each time a run is published, the Worker asks for the next 40 (120 Bibles at most), until every language is in a run (`continueEbible`, decision 2026-12-08-ebible-bibles-come-in-with-their-licences). The languages of `EBIBLE_AGAIN` come in once more, since the first reader got a Bible of theirs wrong (decision 2026-12-30-ebible-bibles-are-read-as-an-organizations-own) |

Every Aquifer importer puts each item's languoid on its top document (`languoid: { id, code }`, `server/languoidLink.ts`, decision 2026-12-07-imported-material-links-to-its-languoid); an item whose code the world's language list lacks is left unlinked and logged.

LangQuest brings Bible Aquifer's open collections in through its own
organization, `langquest`, shared for every organization to follow (Caleb,
2026-12-02). When a publisher later keeps its material in an organization
of its own, the items move there (decisions.md 175) and followers keep
following them.

## LangQuest's own imports

Nobody administers `langquest` in the app, so nobody could ask for its runs
or publish them there. Staff ask from the script, after granting:

```sh
npm run publisher-import -- request langquest aquifer-notes all --hosted       # or eng,fra
npm run publisher-import -- request langquest aquifer-uw all --hosted          # unfoldingWord's notes, words and questions
npm run publisher-import -- request langquest aquifer-ubs all --hosted         # the UBS lexicons, in English and Chinese, and UBS Images, in 18 languages
npm run publisher-import -- request langquest aquifer-bibles all --hosted      # 34 open Bibles in 19 languages
npm run publisher-import -- request langquest aquifer-dict all --hosted        # 2 dictionaries in 14 languages, 5 lexicons, the video dictionary in 18 and Biblica Key Terms in 12
npm run publisher-import -- request langquest ebible all --hosted              # the first 40 of about 1,100 languages; the Worker asks for the rest
npm run publisher-import -- list --hosted                                      # how far it has got
```

`request` (`import_request_staff`, service role) takes only `langquest`,
checks the languages as the app's sheet does, and puts "staff: " and your
`git config user.name` on the run; `all` is every language the importer
offers. The Worker's schedule builds it as any run, and once it is ready the
same schedule publishes it (`publishStaffImports`, `import_publish_staff_runs`):
the documents become LangQuest's, and for each item the server appends, as
`service`, its name when new or changed, the new version, and sharing for
every organization to follow, named by the run and the item so nothing is
appended twice. That is what an admin's **Publish** does with **Share with
other organizations** on, and how the Worker already publishes the verse
timings asked for LangQuest's sources (decisions.md 62). Another
organization's runs stay its admins' to ask for and to publish. To bring in
what is new at Aquifer, ask again.

## Importing

Someone with Manage Reference at the organization's level sees
**Import from FIA** under Setup → Reference Material (`imports/ImportRows.tsx`).
The sheet:

1. **Choose.** The languages Aquifer publishes FIA in, English first; a
   language already in the library says so, and importing it again makes a
   new version. **Import** asks for a run (`import_request`); an
   organization has one open run per importer.
2. **Importing.** The app Worker's import tick, every minute (`IMPORT_TICK`,
   `apps/web/worker/index.ts`), builds open runs for up to eight minutes
   (`server/publisherImport.ts`, the run queue; each importer's steps are
   `server/<importer>Import.ts` beside the pure code that builds its
   documents, `server/fiaImport.ts`, `aquiferNotesImport.ts` and so on):
   `import_run_next` hands it the oldest run no step holds and holds it for
   15 minutes; each step builds one language and saves where it got to
   (`import_run_save`). Aquifer's notes are bigger: a step builds 12 books
   of a language (`BOOKS_PER_STEP`) and saves the books built so far in the
   run's cursor (`at`); the step after the last book builds the language's
   set and its people. A language Aquifer's catalog does not have is passed
   over with no file read. A schedule takes no new step once it has read
   40 MB of the source's JSON (`IMPORT_BYTES`): parsing and converting it is
   most of a step's CPU, and a Worker's CPU is limited. A step that dies leaves the run to the next schedule,
   which builds that language again (documents are named by their content,
   so nothing is kept twice); a language that fails three times fails the
   run. The sheet asks again every 15 seconds and may be closed.
3. **Ready.** Nothing is in the library yet. The sheet lists the items the
   run made, new or an update, and **Share with other organizations** (on).
   **Publish** moves the run's documents to the organization
   (`import_run_accept`), then the admin's app appends
   `v1.LibraryItemDefined` and `v1.LibraryVersionPublished` (and
   `v1.LibrarySharingSet`) as the organization (`useLibrary.publishHeld`).
   **Don't publish this import** throws it away.

## What is new at the source

Each language a run builds keeps the source's names for the guides it took
(`import_run_parts`; Aquifer puts a guide's version in its name,
`eng-1ch-p17-v1.1`). Once a day for each importer with a published import,
the Worker's schedule (`checkImports` in `server/publisherImport.ts`) takes
it with `import_check_next`, reads each published language's
`metadata.json` (1.3 MB for English) and saves, with `import_check_save`,
how many guides are for passages the import did not have and how many are at
a new version. The app reads that with `org_importers`: the importer's row
says "16 new or updated guides since your last import" with a **New** badge,
and its sheet ticks those languages. Publishing a run makes its lists the
ones the next look compares with, and clears what they took from the count.

Aquifer's notes and unfoldingWord's are looked at in Aquifer's catalog
instead (its English notes' `metadata.json` is 12 MB, unfoldingWord's 40 MB): a language keeps each resource's release and size
(`AquiferOpenStudyNotes@v2026-11-30#16923`), and a look counts articles
added and resources at a new release (`releaseChanges`). The catalog does not
say which notes changed, so the row says "New at Bible Aquifer since your
last import" and gives no count.

Importing a language again rebuilds it whole. Unchanged guides come out as
the same documents, named by their content, so nothing is kept twice, and
organizations following it get the new version as an update.

`npm run publisher-import -- check` looks now, on a local stack.

## Where a run keeps its documents

In `library_documents`, like everything in the library, with access rows in
`library_document_access` under the run's own key, `_import.<run id>`,
instead of an organization's. So `_library_store` checks them as it checks
any organization's (format, size, and that what a document depends on is the
run's too), and nobody can read them: no person is a member of that key.
Publishing moves the rows to the organization; withdrawing or failing drops
them. The server writes nothing into an organization's library (decisions.md
62); the events that publish are the admin's, except in LangQuest's own
library, which staff run (above).

A run copies LangQuest's English versification (`langquest.versification.eng`)
because FIA numbers its passages by it. An open Bible's run copies the numbering
its text fits (`langquest.versification.<code>`), which its source names.

## Sizes

Measured on a local stack (2026-10-26): English FIA is 1,523 guides and
47 MB of documents, built in 48 seconds; French took 27 seconds, about
6 seconds of CPU and a 57 MB heap, inside a Worker's limits.

Aquifer Open Study Notes, measured on a local stack (2026-12-02), English
and French in one run: 13 steps over two schedules (the first stopped once
it had read 47 MB of JSON), about 3.5 seconds of CPU in all and a heap of
30 MB at most. Each language is about 17,000 notes in 66 books, and the two
made 132 `helpBook@1` documents, 13 MB together, the biggest 403 KB, well
under the 4 MB limit; each `helps@1` set is about 12 KB, and the list of the 124 people of the
Bible is 425 KB in English. A phone keeps the set and only the books its
passages need.

unfoldingWord's notes and words, measured on a local stack (2026-12-03) as
the Worker's schedules run them, with a 64 MB heap limit: English took 10
steps over four schedules, read 152 MB of JSON (at most 54 MB a schedule),
and used about 25 seconds of CPU in all (at most 9.5 a schedule). Its 91,778
notes made 104 `helpBook@1` documents in 61 books, 38 MB together, the
biggest 596 KB (Psalms is 7 parts); the set is 20 KB, and the 953 words are
2.6 MB. The words step once ran out of memory while it kept every article
whole; it now keeps only what the list takes (`wordArticle`). Indonesian (8,371
notes and its words) and Swahili's words took one schedule. All ten languages'
notes and eleven languages' words come to about 200 MB of documents.
With the questions, English's 15,882 made 66 more `helpBook@1` documents,
3.1 MB together, the biggest 301 KB, and a 12 KB set; a run of English,
Indonesian and Nepali took 23 steps over five schedules, at most 45 MB of
JSON and 8.8 seconds of CPU a schedule. Reading a book's notes and its
questions at once ran out of memory on Psalms with a 64 MB heap; the step
now reads one file at a time.
The 4 MB limit is in UTF-8 bytes, and Gujarati and Hindi letters take three
each: on production (2026-12-04) Gujarati's 1,011 words were 4.04 MB and its
last step failed. An article no longer starts with its title (the list shows
the word above it), which makes Gujarati's 3.98 MB and Hindi's 3.46 MB; a
list still over the limit is left out with a warning in the Worker's log, so
the language's notes and questions still come in.

Bible Aquifer's open Bibles, measured on a local stack (2026-12-03) as the
Worker's schedules run them, with the heap held to 48 MB
(`--max-old-space-size=48 --max-semi-space-size=4`): all 19 languages took
35 steps over eight schedules, 315 MB of JSON (at most 52 MB a
schedule) and at most 3.9 seconds of CPU a schedule. A Bible's step reads 10
to 18 MB; the Van Dyck's fails with the heap held to 32 MB. The 33 Bibles
made 1,601 `sourceBook@1` documents, 137 MB together, the biggest (a Psalms)
0.69 MB; each `source@1` is at most 13 KB. A phone fetches a source's books
one at a time, as a passage needs them. The figures above that say "a 64 MB
heap" came from `node --max-heap-size=64`, which does not hold the heap in
Node 24: they are what the steps used, not a limit they were tested under.
Hold the heap as the Bibles' figures say.

## Trying it locally

```sh
npm run publisher-import -- grant <organization id> fia --workdir <stack>   # or aquifer-notes
# ask for a run in the app (Setup → Reference Material → Import from FIA), then build it now:
SUPABASE_URL=http://127.0.0.1:<api port> SUPABASE_SERVICE_ROLE_KEY=<local key> npm run publisher-import -- step
# `step` builds each waiting run to its end, with no schedule's share of the
# source (a local stack has no next schedule), and stops only after 30 minutes
# LangQuest's own: ask from here; `step` also publishes it once it is ready
npm run publisher-import -- request langquest aquifer-notes eng   # or aquifer-uw
# after publishing it, look at the source for what is new:
SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… npm run publisher-import -- check
```

`server/publisherImportSmoke.sql` holds the server's side: who may ask,
what only the Worker may do, that nobody reads a run's documents early,
publishing, what is new at the source, withdrawing and revoking, and
LangQuest's own runs, which staff ask for and the Worker publishes.

## Not yet

- unfoldingWord's Translation Academy, which the notes point at: a note
  keeps its pointer's words. Door43's zip files (converters on branch
  `claude/project-thread-ipwajx`) would need the job container (decisions.md
  141); Aquifer's JSON copies do not.
- A passage's Translation Questions in a request for review: the questions
  show only under "What helps here".
- LangQuest's own copies of FIA, which teams follow: what happens to them
  once Word Collective publishes its own is Caleb's call.
