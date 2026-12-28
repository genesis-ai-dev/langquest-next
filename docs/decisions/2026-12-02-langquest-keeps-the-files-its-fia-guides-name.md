# LangQuest keeps the files its FIA guides name in its own file store, by hash, with FIA's address beside each

Date: 2026-12-02 · By: Carl Sauder · Status: accepted

Reason: LangQuest's FIA guides and key-word lists name their step
recordings, key-word recordings, pictures and maps by address on FIA's file
store (`s3.amazonaws.com/cbbt-er.public`), and a phone downloads them from
there (`study/studyFiles.ts`). FIA deletes a recording's folder when it
publishes a newer version, and its store answers 403 for a file it no
longer has. On 2026-12-02 a phone keeping Luke for Carl's Org said "20 files
can't come to this phone now". Of the English step recordings Bible
Aquifer names, 69 of Luke's 582 were gone, and 2,916 of 9,503 in every book,
mostly replaced on 2026-12-01 and 2026-11-20. Key-word
recordings move the same way (`terms/audio/eng/t127/v1`).

Fetching again from FIA only catches up, and not always. That same day FIA's
API gave Luke 1:5–25's revised English steps 2 to 5 no recording at all,
although the new ones were already on its store, and FIA's download site
offered the older text as PDFs, with no recordings. A step that names no
recording goes silent even on phones that kept the earlier one, since a
phone plays the file it kept under the step's address. However often we
publish, FIA can take its files away underneath us.

The choice:

- **The seed keeps every file.** `scripts/library-seed.ts --fia-files <dir>`
  (`scripts/fia-files.ts`) downloads each file a FIA guide or key-word list
  names into a folder, by hash, and stores it in R2 under the LangQuest
  organization (`langquest/_org/<sha256>.<ext>`, decision 69), through the
  Worker with the service-role key (`workerBlobs`, packages/sync), before
  the guides that name it are published. It publishes the guides as
  `study@2` with the hash beside FIA's address (`MediaRef`); key-word lists
  already carry a `MediaRef`. A file is fetched once and never changes, so a
  new version of a guide names new hashes only for the files FIA changed.
  Films stay at FIA's address, as phones never keep them.
- **The Worker finds a followed guide's file where LangQuest keeps it.** A
  phone asks for a guide file under its own organization
  (`<own organization>/_org/<hash>`, `fetchGuideFile` in
  `study/guideFileFetch.ts`), and the server lets it read one there when its
  organization may read a document that names the hash
  (`_library_media_readable`). When nothing is stored under that name, the
  Worker reads LangQuest's copy (`langquest/_org/<hash>.<ext>`). R2 keeps
  bytes only under their own hash, so it is the same file, and phones
  already in the field get it without an update: they count a guide's
  hashed files among a kept passage's files and wait for them. FIA's address
  stays beside each hash for when our copy cannot come.
- **A phone keeps what it has.** When a guide names both an address and a
  hash, a file kept under the address moves under the hash once its bytes
  hash to it, instead of being downloaded again (`adoptKept`,
  `study/guideFilesAhead.native.ts`), as reference audio does
  (`keepUnderHash`, `sources/offline.ts`). It no longer keeps such an
  address offline (`studyUrls`), and a screen waits for our copy before it
  falls back to FIA's address (`useStudyFileUri`).
- **Phones first.** The hosted guides with hashes are published only once
  phones run the build that moves what they kept: an older one keeps both
  copies of every file of every passage it keeps (`library/README.md`).
- **Nothing a published version names is deleted** from R2. Organizations
  that take updates themselves may stay on an older version.

Considered:

- Re-seeding from FIA's API whenever its files move, checked with
  `--compare` and `--check-files` (`library/README.md`). It is what we do
  now. Phones fail in between, and a step FIA's API gives no recording goes
  silent.
- Building the newer address from the version number ourselves. It plays
  the right file today, but it publishes recordings FIA has not released and
  breaks again at the next move.
- FIA's download site. On 2026-12-02 it was further behind than the API,
  its text comes as PDFs without the links to pictures, maps and key words
  that guides need, and its files are in Google Drive folders that bulk
  downloads run into quotas on.
- Asking Word Collective to keep every version at its address. Our phones
  would still depend on a store we do not run, and it asks them to change
  how they publish.

What it costs:

- **Storage.** FIA counted 824 hours of step audio in March 2026 (10,776
  steps; `output/audio_duration_by_language.md` in genesis-ai-dev/fia).
  The seed takes FIA's `vbr6` encoding, 57 kbps for 1 Chronicles 1:1–7, so
  that is about 21 GB, likely 25 to 30 GB now that English has grown.
  Pictures, maps and key-word recordings add little. At R2's $0.015 per
  GB-month, with nothing charged for reading out, that is under 50 cents a
  month, growing as old versions stay.
- **A first copy.** The seed downloads the whole set once from FIA's store,
  then only what changed. Phones download from our Worker rather than from
  S3.
- **Events in LangQuest's stream.** The Worker records every upload as
  `v1.BlobStored` in the uploader's organization stream, and the reconciler
  records any object that lacks one, so each FIA file adds an event to
  LangQuest's organization stream: about 20,000 small events. Only
  LangQuest's own members' phones pull that stream; organizations that
  follow FIA read the guides through the library.
- **Work.** The seed's upload, the Worker's look at LangQuest's copy, and
  `_library_media_readable`. That function found a hash by searching the
  text of every `study@2` document the organization may read, which with
  thousands of FIA guides is a scan on every read, and it never looked at
  key-word lists. It reads an index of the hashes each document names
  instead (a migration). The app plays a key word's stored file before its
  address, leaves out an address that has a hash when it takes files
  offline, and moves what it kept by address under the hash.
- **We host Word Collective's files.** CC BY-SA 4.0 allows it with
  attribution, which every guide carries, and Word Collective hears it from
  us before it ships. If LangQuest's FIA items move to Word Collective
  (decision 175), the files stay where they are and stay readable to every
  organization that may read a guide naming them.

This extends decision 69 to the files of the library's FIA guides. A file
FIA refuses stays handled as
docs/decisions/2026-12-01-offline-a-phone-stops-waiting-for-files-no-teammate-can-bring.md
says, for guides published before this and for other sources.

Reverse if: Word Collective asks us not to serve their files; FIA commits to
keeping every version at a stable address; or the files kept for old
versions cost enough to matter (more than a few dollars a month).

Amended (2026-12-08, Caleb Koster): a film no longer stays at FIA's address
alone. Its address stays, and LangQuest's 360-line phone copy is named beside
it and kept in `langquest/_org` like the guide's other files, so a phone can
keep it with a passage where the admin lets videos download
(docs/decisions/2026-12-08-an-admin-chooses-whether-phones-download-videos.md,
amended the same day). The film itself, at FIA's sizes, is still never kept.

Amended (2026-12-09, Caleb Koster): the guides published before the film
change get their films without a re-seed. `npm run library:fia-films`
(`scripts/fia-films-add.ts`) reads FIA's media items from its API and adds
each film, with LangQuest's phone copy, to the published guides for its
passages. Nothing else in a guide changes. A full re-seed needs a full,
current download of FIA's material, or it publishes older text and
recordings than the guides have now.

Amended (2026-12-11, Carl Sauder): a key word's recording no longer waits for its first tap. A kept passage whose download includes the key-word list takes along the recordings of the words the list links to its chapters, by the hash of LangQuest's copy (`keyTerms/wordFilesModel.ts`), and a teammate's phone passes a recording on by that hash whether or not FIA's address stands beside it; before, one with an address played from it and was never kept. Sparing field data is now the person's choice on the download's list, where Notes and dictionaries has its own switch and size. Films still play from FIA's address in a browser; a phone keeps LangQuest's phone copy, and since this date a teammate's phone passes that copy on (docs/decisions/2026-12-11-reference-material-downloads-by-type-and-each-person-chooses.md).

Amended (2026-12-28, Caleb Koster): a followed guide's file that is under neither the reader's organization nor LangQuest is read where its publisher stored it (`library_file_home`, docs/decisions/2026-12-28-the-api-takes-files-and-whole-sets.md).
