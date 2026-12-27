# The LangQuest organization's library

What the official LangQuest organization (`langquest`) publishes for every
other organization to copy or subscribe to: versifications, content
templates, Bible book names, review flows, question sets, FIA study material and sources to
read and hear (Bibles with text and audio). None of it
ships in the app. `scripts/library-seed.ts` builds it into library documents
and publishes them; `docs/library.md` explains items, versions and documents.

## What is here

| Path | What | Source and license |
| --- | --- | --- |
| `versifications/*.json` | The six standard systems: `org`, `eng`, `lxx`, `vul`, `rso`, `rsc` (Copenhagen Alliance JSON) | Frontier's versification-tool, MIT. Do not edit; replace from upstream. |
| `versifications/paratext/*.vrs` | The same six systems as Paratext ships them | SIL's libpalaso, MIT. The seed adds the mapping lines the JSON files lost (a verse that holds two Original verses is two lines; a JSON object keeps one; 96 lines, decision 80). Do not edit; replace from upstream. |
| `books.eng.json` | English names for every book any of them lists, deuterocanon included | Written for this repo. |
| `names/<code>.json` | The 66 books' names in each of the app's other 15 languages (`npi` Nepali, `hin` Hindi, `swa` Swahili and the rest), by USFM code | The app's own catalogs (`apps/mobile/src/i18n`, `books.*`), machine translations Caleb approved on 2026-10-10 (decision 81); `tgl` Tagalog on 2026-11-04 (LAN-223). |
| `labels/<code>.json` | What LangQuest's templates, ways to break up the Bible, numberings, review flows and book name sets are called in each of the app's other 15 languages (`names`, by English name), and the flows' descriptions (`descriptions`) | Written for this repo on 2026-10-30 (decision 195), Tagalog on 2026-11-04; brand names and published titles left as they are. |
| `fia/pericope_*.json` | FIA API pericopes, as the API returns them (`{ "pericope": … }`) | fia.bible; © 2025 Word Collective, CC BY-SA 4.0 (as stated on FIA's Aquifer releases, e.g. github.com/BibleAquifer/FIATranslationGuide). Every guide's `source` carries that attribution, and adaptations must stay CC BY-SA. `pericope_gen-p2.json` is the copy the app used to bundle. |
| `fia/pericopes.tsv` | FIA's passage list from its API (`list_content.py` in genesis-ai-dev/fia, 2026-10-09): 2,376 passages in 46 books, in FIA's order | fia.bible; © 2025 Word Collective, CC BY-SA 4.0 |
| `divisions/unfoldingword-chunks.json` | Where each chunk starts, every book, from unfoldingWord's Unlocked Literal Bible (`api.unfoldingword.org/bible/txt/1/<book>/chunks.json`, fetched 2026-10-08) | unfoldingWord; the ULB is CC BY-SA 4.0 (the chunk files state no licence of their own), attributed in the template's description |
| `divisions/openbible-section-counts.tsv` | For every section, how many of 20 English Bibles start it there (BSB, ESV, NIV, NLT, NRSVue, NET, NABRE and more) | OpenBible.info (openbible.info/labs/bible-section-sankeys), CC BY 4.0, attributed in each template's description. Also bundled per verse in core (`packages/core/src/bibleBreaksData.ts`, `scripts/bible-breaks.ts`) for the dashed lines when a book is divided your own way, credited on that screen |
| `bsb-audio.json` | Each BSB chapter's MP3 by `BOOK.chapter`: its SHA-256 and size, so the seed names each chapter by hash as well as by address and a phone may pass one to a teammate. Absent until `npm run library:bsb-audio` writes it (about 1,189 downloads, 5 GB; run it again to fill what failed); only the hashes are kept, never the audio. | Hashes of openbible.com's recordings by Frederick Surrey, CC0 1.0. |
| `fia/demo_*.study.json` | Luke 15:11–32 and John 3:1–21, written for the partner demo in FIA's format (their notes are the demo's, not FIA's) | Converted from the app's former `src/study/fia.ts`; `versification` names a code, which the seed turns into a hash. |

Built from core as well: the flows (`FLOWS` and `DEFAULT_KINDS` in
`packages/core/src/record.ts`) and the FIA passage list (`FIA_PERICOPES`).
LangQuest publishes no question sets: a team writes its own on each check
(LAN-85).

## What it publishes

The [Open Bible Media import](../docs/open-bible-media.md) publishes five
separate resources under `open-media.*.eng`. It shares the seed's publisher,
version events and file store. The regular seed needs no media cache.

Item ids are `langquest.<kind>.<slug>`:

- `langquest.versification.<code>`: each versification.
- `langquest.template.bible-chapters-<code>`: every book the versification
  has, by chapter; `bible-books-eng` (the 66 books, one part each);
  `nt-chapters-eng`; `fia-passages-eng` (FIA's passages, in FIA's order).
- `langquest.numbering.<id>` (`versification@1`, decision 80): the
  numberings an admin chooses from, each a source system with exactly one
  tradition's books and every Paratext mapping line: `eng-66`, `org-66`,
  `vul-73` (Catholic), `rsc-66`, `rso-77` (Orthodox).
- `langquest.bible.<way>` (`template@2`, decision 74): the ways to break up
  the Bible: `chapters`, `fia` (FIA's full list; books it has none for
  wait), `unfoldingword`, `openbible-long`, `openbible-usual`,
  `openbible-short`, and `book-by-book` (every book waiting). Each is in
  English numbering; `langquest.bible.<way>.<numbering>` is the same way in
  another numbering (core `convertWay`, the rules in
  `docs/breaking-up-the-bible.md`). The older
  `langquest.template.*` items above are kept as they are for the languages
  that use them.
- `langquest.names.<code>` (`names@1`, decision 193): "Bible book names
  (Nepali)" and so on, one per app language: English from
  `books.eng.json`, the others from `names/<code>.json`.
- `langquest.flow.<id>`: each core flow, carrying the review kinds it uses.
- `langquest.labels.<code>` (`labels@1`, decision 195): "Library names
  (Hindi)" and so on, one per app language but English, from
  `labels/<code>.json`. The seed stops when an item above, other than
  reference material, has no name in one of them.
- `langquest.fia.<language>`: "FIA study guides (English)" and so on, one
  collection per language FIA renders, whose entries are `study@1`
  documents made by `scripts/fia-adapter.ts`, numbered in English.
- `langquest.examples.eng`: "Example study guides (English)", the two
  guides written for the partner demo (not FIA's content). Published
  locally; a hosted seed leaves it out unless given `--with-examples`.

- `langquest.source.<abbr>`: sources to read and hear (`source@1`,
  docs/reference-material.md), built by `scripts/sources-seed.ts` with
  `--sources`:
  - Bible Brain editions, linked, with none of their text or audio stored:
    `esv`, `kjv`, `web` (New Testament audio only), `bsb` (FCBH's ENGBER),
    and one gateway-language Bible each where FCBH has text and Old and New
    Testament audio that `/download` allows for our key, by FCBH id:
    `frntls` (French, Louis Segond 1910, drama), `porbbs` (Portuguese, NAA;
    its text may not be downloaded, so it streams), `hinohc` (Hindi),
    `indasv` (Indonesian, 1974; streams), `russyn` (Russian Synodal,
    numbered as `rsc`), `arbbib` (Arabic). Spanish and Swahili had none
    (2026-10-05). The seed reads FCBH's API each run: the filesets per
    testament, books, copyright lines, and `offline: 'allowed'` only when
    `/download` allows both text and audio. A gateway Bible that no longer
    qualifies is left out and said so.
  - `bsb-fs`: the Berean Standard Bible read by Frederick Surrey, ours to
    keep (text public domain since April 30, 2023; audio CC0): one
    `sourceBook@1` per book with each chapter's verses and its MP3 on
    openbible.com, and the verse timings fia-align made for it.

Every item is shared and subscribable.

## Seeding

```sh
npm run library:seed -- --dry-run                 # counts and hashes, no network
npm run library:seed -- --dry-run --fia-dir ../fia/output   # with more FIA pericopes
npm run library:seed -- --dry-run --fia-dir ../fia/output/pericopes-2026-10   # every FIA pericope (2,376; 3,956 guides in 14 languages)
```

Locally (after `npm run db:start`), take the URL and service role key from
`npx supabase status -o env` (`API_URL`, `SERVICE_ROLE_KEY`):

```sh
eval "$(npx supabase status -o env | sed -n 's/^API_URL=/export SUPABASE_URL=/p; s/^SERVICE_ROLE_KEY=/export SUPABASE_SERVICE_ROLE_KEY=/p')"
npm run library:seed
```

Running it again changes nothing: document names and event ids come from
their content. A changed source publishes a new version of its item.
`--only <itemId>` (repeatable) publishes just those items and the documents
they need, so a hosted project can take one change (a new version of the
Spoken Oral Method, say) without everything else that changed since it was
last seeded:

```sh
npm run library:seed -- --only langquest.flow.spoken_oral --dry-run
```

`--check-files` asks for every file the guides and key-word lists name
(step audio, pictures, maps, key-word recordings) before anything is
published, and needs the network even with `--dry-run`. FIA deletes a
step's recording when it publishes a newer version of it, so an address
that loaded when the guides were fetched can answer 403 by the time they are
published. If any file does not load, the seed prints how many, by answer,
kind and language, writes every one with the guides that name it to
`$TMPDIR/langquest-seed-files-<time>.tsv`, and publishes nothing. Run it
again without `--check-files` to publish anyway.

```sh
npm run library:seed -- --dry-run --fia-dir ../fia/output/pericopes-2026-12 --only langquest.fia.eng --check-files
```

`--compare` reads the version of each guide collection published now at
`SUPABASE_URL` and compares it, guide by guide, with the one the seed would
publish. It stops, publishing nothing, if a step that names a recording now
would name none, or a passage would be left out, and lists every one in
`$TMPDIR/langquest-seed-compare-<time>.tsv`. A phone plays a step's
recording from the file it kept under that step's address, so a step left
without one goes silent even where the recording was downloaded (FIA's API
gave Luke 1:5–25's revised English steps 2 to 5 none on 2026-12-02). What
else changed it counts: guides changed, recordings moved or gained, steps
whose text changed. It reads with the service role key, so against a hosted
project it needs `--hosted`, even with `--dry-run`. Run it again without
`--compare` to publish anyway. Before a hosted FIA re-seed, run both on a
dry run.

A passage FIA's material lacks is not left out when a guide for it is
published now: before building, the seed reads each FIA collection's
published version at `SUPABASE_URL` and keeps every guide whose verses no
passage of FIA's material covers (`scripts/seed-carry.ts`,
docs/decisions/2026-12-03-the-seed-keeps-a-published-fia-guide-fias-api-cannot-give.md).
FIA's API answered Numbers 5:5–10, 5:11–31 and 20:1–13 with an error in
every language on 2026-12-02. The seed names each guide it keeps. A guide a
passage of FIA's material overlaps gives way to FIA's own. A dry run that
cannot reach the database says so and keeps none.

```sh
npm run library:seed -- --dry-run --hosted --fia-dir ../fia/output/pericopes-2026-12 --only langquest.fia.eng --compare --check-files
```

When a run has already published a version without such a guide, the
version published now no longer has it. `--keep-from <hash>` (repeatable,
one per collection) names an earlier published version of an FIA
collection the run builds, and the seed keeps that collection's guides from
it instead. On 2026-12-03 English was published by a seed from before
keeping, without the three Numbers guides; the version before it,
`67f9f474e35d4f48e948371eb36045890bc9ce1a4ab43401494fadcc4b708a26`, has
them. A hash that is no published version of a collection the run builds
stops the run.

```sh
npm run library:seed -- --dry-run --hosted --fia-dir ../fia/output/pericopes-2026-12 --only langquest.fia.eng --keep-from 67f9f474e35d4f48e948371eb36045890bc9ce1a4ab43401494fadcc4b708a26 --compare
```

`--fia-files <dir>` keeps FIA's files for LangQuest
(docs/decisions/2026-12-02-langquest-keeps-the-files-its-fia-guides-name.md,
`scripts/fia-files.ts`). The seed downloads every step recording, picture,
map and key-word recording that FIA's guides and key words name into the
folder. Each file is named by its SHA-256, and `index.json` maps each
address to its file, so a second run downloads only what is new. A film
stays at FIA's address, with LangQuest's 360-line phone copy named beside it
(`scripts/fia-films.ts`): the seed reads the `video-copies` release's
`manifest.json` (or `VIDEO_COPIES_URL`), brings each copy and still picture
into the folder, and puts them in R2 with the rest. It names the films that
have no copy yet, with the command that makes them
(`gh workflow run video-copies.yml -f films=<ids>`). The guides become `study@2`, which names each file by hash
beside FIA's address, and the key words name their recordings the same way.
Before anything is published, every file not yet in R2 goes to
`langquest/_org/<sha256>.<ext>`. It goes through the Worker at `API_URL`
(`http://127.0.0.1:8787` locally, `npm run web:dev`) with the service role
key. The Worker serves LangQuest's copy to a person whose organization may
read a guide that names it.

A file that does not download (FIA answers 403 for a version it deleted)
stops the run, with every such file listed in
`$TMPDIR/langquest-seed-fia-files-<time>.tsv`; run it again to try them
again. `--allow-missing-files` publishes those at FIA's address alone, and
`--check-files` does not ask for them again (a kept guide may name a file
FIA has since deleted, as Numbers 5:11–31 and 20:1–13 did). With
`--dry-run` the files download and nothing is uploaded. One English passage
is about 20 MB, mostly step and key-word recordings. With `--hosted` the
seed will not publish FIA's guides or key words without `--fia-files`.

```sh
npm run library:seed -- --dry-run --fia-dir ../fia/output/pericopes-2026-12 --fia-terms ../fia/output/terms.json --only langquest.fia.eng --only langquest.fia-words.eng --fia-files ../fia/output/files
```

### Films in the published FIA guides

`npm run library:fia-films` adds FIA's films to the FIA guides published
now, and changes nothing else in them (`scripts/fia-films-add.ts`). The
guides published before 2026-12-08 have no film: the seed read only a
picture's size. A full re-seed puts the films in, but it builds every
guide again from a full download of FIA's material. This reads only FIA's
media items now: from FIA's API with `FIA_ACCESS_KEY`, a pericope at a time (one query for
every media item answered "An internal error occurred"), or from the
pericopes in `--fia-dir`. It puts each film into each published guide for
the film's passages, where FIA puts it among the pictures, with
LangQuest's phone copy beside it. It puts the copies in R2 through the
Worker at `API_URL`, then publishes each changed collection's new version.
Steps, text, recordings, pictures, maps and key words stay as published,
and the name, description and sharing of each collection stay too. It
prints the same comparison as `--compare` and stops if a step would lose
its recording. A second run publishes nothing new. `--only <itemId>` limits
it to one collection; `--files <dir>` is where the copies download (a
folder in `$TMPDIR` by default).

FIA's API answers "An internal error occurred" when asked for its list of
pericopes (2026-12-11), so `--pericopes-from <dir>` takes the ids from the
names of a download's `pericope_*.json` files; the films are still read
from the API.

```sh
FIA_ACCESS_KEY=… npm run library:fia-films -- --dry-run --hosted --pericopes-from ../fia/output/pericopes-2026-10
```

Publish FIA's guides with their files to a hosted project only once phones
run a build that moves a file kept by FIA's address over to its hash
(`adoptKept` in `apps/mobile/src/study/guideFilesAhead.native.ts`) and
stops keeping an address that has a hash (`studyUrls` in
`apps/mobile/src/study/studyFiles.ts`). An older build keeps both. It
downloads LangQuest's copy of every file of every passage it keeps, as well
as the copy it kept by address.

Apply the migration that indexes the files each document names
(`supabase/migrations/20261202180000_library_document_files.sql`,
`npm run db:apply`) before that, too; `npm run db:check` says whether the
hosted project is behind `main`. Without it the server's check never looks
at key-word lists, so the Worker refuses a key-word recording named by hash
and the app falls back to FIA's address, and every read of a guide file
searches the text of every guide the organization may read.

The sources need the network (even with `--dry-run`) and Faith Comes By
Hearing's key in the environment; without the key only `bsb-fs` is built.
Load the key inside the command so it is never shown, and never put it in a
file here:

```sh
export BIBLE_BRAIN_ACCESS_KEY="$(set -a; . ../fia/.env; printf %s "$BIBLE_BRAIN_ACCESS_KEY")"
npm run library:seed -- --sources [--timings <dir>] [--bsb-text <file>]
```

The BSB text is berean.bible's `bsb.txt`, downloaded once into
`$TMPDIR/langquest-sources/` (or given with `--bsb-text`). `--timings`
takes a directory of fia-align `timing@1` JSON files (one document, or a
list, per file) whose `versification` is a code (`eng`); the seed replaces
it with that versification's document hash and attaches each timing to its
chapter. A timing whose `audio.source.url` names another recording than
the chapter's MP3 is left out.

Seeding a hosted project needs its service role key and the owner's
go-ahead. The script refuses a non-local `SUPABASE_URL` unless it is given
`--hosted`; never put the key in a file here.

Publish to a hosted project from `main`, up to date. The seed fetches
`main` and refuses to publish to a hosted project from a checkout that lacks
a change `main` has made to what it builds or publishes: the seed and the
scripts it imports, `packages/core/src`, the Worker upload and `library/`
(`SEED_PATHS` in `scripts/seed-guards.ts`). A dry run is not refused, so a
branch can be tried against the hosted project first. The seed also stops on
an option it does not know, or one left without its value. A seed from
before these checks ignores an option it does not know: on 2026-12-03 one
from 2026-11-25, on another branch, published English's FIA guides without
`--fia-files` or the guides it keeps.

With `--hosted` (and `--dry-run --hosted`), the seed will not publish
FIA's guide collections (`langquest.fia.<language>`) without `--fia-dir`,
or its key-word lists (`langquest.fia-words.<language>`) without
`--fia-terms`. Without them they are built from the one passage in
`library/fia` (Genesis 2:4–25) and published as the next version of
collections that hold every passage, and the server moves every
organization that follows them with automatic updates to that one passage.
Nor will it publish either without `--fia-files`: guides that name FIA's
addresses alone stop playing when FIA publishes a newer version. To publish
other items, name them with `--only`.

Publish `bsb-fs` with the hashes from `bsb-audio.json` to a hosted project
only once phones run a build that moves a chapter downloaded by its address
over to its hash (`keepUnderHash` in `apps/mobile/src/sources/offline.ts`,
2026-11-25). An older build does not count a chapter it fetched by address
as the hash's, so it downloads every chapter it keeps again. Near its cap,
it then clears the old entry, which deletes the file the new entry plays,
and downloads it once more.

## Verse timings

`timings/bsb-fs/` holds fia-align `timing@1` output for the BSB read by
Frederick Surrey (OpenBible's CC0 audio, BSB text from berean.bible), made
on 2026-10-05 with `fia-align chapter --text-file … --audio-file …`; every
chapter passed the proportion check. Seed them with
`npm run library:seed -- --sources --timings library/timings/bsb-fs`.
