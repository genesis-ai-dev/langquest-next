# An admin chooses whether the team's phones download videos; where each person chooses, it is on until they turn it off

Date: 2026-12-08 · By: Caleb Koster · Status: partly superseded by 2026-12-11-reference-material-downloads-by-type-and-each-person-chooses

Reason: videos are large. A passage's films are 3 MB a minute even in
LangQuest's small copies (docs/decisions/2026-12-07-dictionaries-are-a-kind-of-reference-material.md,
amended 2026-12-08), and a book's passages name dozens. Caleb asked on
2026-12-07 that a phone show the size and the part of its free space a
download takes, and that videos download by default, with an admin setting:
always, never (no switch for anyone), or each person chooses.

What was chosen:

- **A register on the language's stream.** `v1.VideoDownloadsSet {
  downloads }`, `always`, `never` or `person`, written by whoever manages
  the language's reference material (`manage_reference`). None written is
  `person`. A row "Videos on phones" on the language's reference material,
  once the team has a dictionary of videos, opens the three choices.
- **Each person's choice is the phone's.** Where the admin lets each person
  choose, a switch on a book's download sheet turns videos on or off on that
  phone, on until turned off; the phone keeps it
  (`videos-download:<org>/<language>`), as its room is its own. It is not an
  event: nobody else needs it, and a phone that is not the person's own
  (lent, shared) chooses for itself.
- **The download sheet says what comes.** A book's sheet keeps what it said
  (the recordings' size, the reference material, the room) and adds the
  videos: how many, how long, their size, and the switch where the person
  chooses; then the device's free room and the part of it the download
  takes, as words and a bar. The button's size counts the videos while they
  come. In the browser the room is what the browser lets the app keep.
- **Kept passages take their videos along** while videos download: their
  copies and still pictures are fetched into the blob store with the
  passage's guide files (`StudyPrefetch.tsx`), and the passage is ready only
  once they are here. A video not kept plays as a stream, from LangQuest's
  copy.

Considered: an organization-wide setting (a language's team decides what its
reference material is, decision 62, and teams differ in how they connect);
a switch on every passage (Caleb asked for one choice, not one a passage).

Reverse if: teams ask to choose videos a passage at a time, or phones need
videos the person turned off (then the person's choice moves to the person
stream).

Amended (2026-12-08, Caleb Koster): the films FIA's study guides show count
as a passage's videos too, under the same choice. Caleb asked on 2026-12-08
for FIA's films "in a similar way" to the dictionary's. FIA's API names each
film's 720-line, 480-line and original files where it names a picture's
500-pixel one, and the seed read only that size, so every film was left out
of LangQuest's FIA guides. FIA's store has 100 films; the Video Bible
Dictionary names 95 of them, by the same 720-line addresses. Now the seed
(`scripts/fia-films.ts`) names each guide film's phone copy, from the same
`video-copies` release, beside FIA's address (`lowHash`, `lowBytes`,
`poster`, `seconds`, `StudyFilmFile`), and puts the copies in
`langquest/_org` with FIA's other files. A phone counts and keeps a kept
passage's guide films with its dictionary's (`guideFilmsOf`,
`useKeptVideos.ts`), and a film both show is one file. A film with no copy
yet plays from FIA's address; the seed names those films and the command
that makes their copies (`video-copies.yml`, input `films`). A phone looks
for a kept passage's films whether or not the team has a dictionary of
videos, since its guides may show them.

Amended (2026-12-09, Caleb Koster): until an admin chooses, the setting is
`never`, not `person` (`videoDownloadsOf` in packages/core/src/references.ts).
A team with FIA guides does not start downloading films when the films come
into its guides; its admin turns them on with "Always download" or "Each
person chooses". Where each person chooses, the phone's switch is still on
until the person turns it off.

Amended (2026-12-11, Carl Sauder): the three settings, and the choice against an organization's setting, are superseded (docs/decisions/2026-12-11-reference-material-downloads-by-type-and-each-person-chooses.md). Every type of reference material, videos among them, is on or off at the organization and at the language, and a person switches each on their own download sheet; "always" goes, since nothing downloads without that switch. `always` and `person` will read as Videos on, `never` and nothing written as off. What stays: the sheet says what comes and its size, a person's choice is the phone's, and kept passages take their videos along. Until phase 2 of docs/offline-content-plan.md is built the app still writes and reads this setting as above.
