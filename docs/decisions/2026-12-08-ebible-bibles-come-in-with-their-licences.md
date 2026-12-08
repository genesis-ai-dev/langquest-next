# Every Bible eBible.org lets anyone share comes in, non-commercial and no-derivatives ones too

Date: 2026-12-08 · By: Caleb Koster · Status: accepted

Reason: Caleb asked on 2026-12-04 to bring in eBible.org's Bibles after
the DBL importer (decision 2026-12-04-an-organization-brings-in-dbl-bibles-with-its-own-key).
On 2026-12-08 he asked why Bibles that allow no changes or commercial use
should stay out, when Bible Brain's already come in. Bible Brain gives
LangQuest its licence through the API key, and LangQuest keeps no copy;
eBible has no such API, so a Bible's own licence is the only permission,
and LangQuest keeps a copy and shares it. A Creative Commons
non-commercial, no-derivatives licence lets anyone share the text in any
format, when the copyright and source are shown, the text is not sold,
and no word or punctuation changes. Caleb answered: LangQuest is
non-commercial, and LangQuest has no say over whether a team uses a Bible
as its only source or one of several. He chose "bring them all in", and a
line in the Terms of Use. What was chosen:

- **Which Bibles.** Every Bible on eBible's list (`translations.csv`) that
  can be downloaded, has a book, and whose copyright page
  (`ebible.org/<id>/copyright.htm`) grants the public domain, CC0 or a
  Creative Commons licence: CC BY, BY-SA, BY-ND, BY-NC, BY-NC-SA or
  BY-NC-ND. A page that grants none ("all rights reserved", "used by
  permission") leaves its Bible out. On 2026-12-07 that was about 1,290
  Bibles in about 1,020 languages; 261 had no such licence. The licence is
  read from the page each run, since the list has no column for it.
- **Not twice.** eBible's copies of Bibles LangQuest offers already, its
  own and Bible Aquifer's open Bibles (many came from eBible), are left out
  by eBible's id (`EBIBLE_LANGQUEST_HAS`, 27 ids), for the reason decision
  2026-12-03-open-bibles-come-from-aquifer gives.
- **The text as written.** A Bible is a `source@1`
  (`ebible.<language>.<id>`, the id in lower case) with a `sourceBook@1` a
  book, read from eBible's zip of USFM files: the words and punctuation as
  they are, a no-break space (`~`) kept. What is not the text stays out:
  notes, cross references, headings, the book's introduction and a word's
  attributes (`\w grace|strong="G5485"\w*` is "grace"). That is a change of
  format, which every licence taken allows; no word changes.
- **Its credit and licence on it.** The source's copyright is the page's
  copyright paragraph (holder, language, translator, contributor), the
  licence's name and the Bible's page on eBible ("Source:
  https://ebible.org/aai/"), which the licences ask be shown; `license`
  holds the licence's name. It may be kept offline: every licence taken
  lets anyone share it.
- **Its numbering is found in its text,** as decision
  2026-12-03-open-bibles-come-from-aquifer judges Aquifer's. When that test
  finds none, one more is tried: the library numbering whose chapters the
  Bible's verses never run past by more than three verses, in no more than
  one chapter in a hundred (at least two), with every chapter of each of
  its books (`numberingByOverruns`). A chapter that stops early is a verse
  the Bible leaves out (John 7:53), or verses given only a note: many of
  eBible's New Testaments do this, and the first test judged 4 of 37
  sampled Bibles to fit nothing for it. A Bible numbered as the Hebrew is
  runs past English's chapters in many places (the Psalms' titles,
  Malachi 3), so this does not take it as English. A Bible that still fits
  none is left out and logged.
- **A language a part, a run at a time.** As `aquifer-bibles`, a part is a
  language and a step one Bible. A run takes 40 languages at most and holds
  at most 200 items in a 64 KB cursor, as every run does, so eBible's
  languages come in runs of up to 40 languages and 120 Bibles: staff ask
  for the first (`request langquest ebible all`), and each time one is
  published the Worker asks for the next, as the same person, until every
  language eBible has is in a run (`continueEbible`). A failed run stops
  the chain; asking for `all` again goes on from there. The Worker tries
  for an hour after a run is published, so a failed try is tried again. A
  step keeps eBible's list for ten minutes, so a schedule reads its 0.7 MB
  once, not once a Bible. Requests name the importer
  (`LangQuest-Importer/1.0`); eBible refuses some unnamed scripts.
- **What is new.** The daily look compares each Bible's id and the date
  eBible last changed it (`<id>@<date>`) with the published run's. What it
  finds may now be 64 KB, not 8 KB: eBible rebuilds many Bibles on one day.

Cost: about 15 million verses, near 2.4 GB of text in `library_documents`
before Postgres compresses it (the table held 1.1 GB of text on
2026-12-08). The run takes some hours of the import schedule.

The Terms of Use gained a line (`TERMS_VERSION` 2026-12-08): each Bible
and help has its own licence, and the person using it follows it. A team's
own translation is its organization's, under its licence.

Reverse if: a licensor or eBible asks LangQuest to take a Bible down (then
withdraw its item), LangQuest starts to charge for the app (then the
non-commercial Bibles go), or eBible gives a licence column or an API
(then read the licence from it).

Rejected: one run of every language (up to 2,000): its cursor and list of
items would pass the limits every run keeps, and publishing 1,300 items
would be one long transaction. Only open licences (337 whole Bibles or New Testaments in 194
languages); Caleb's answers removed the reason to stop there. Only the
languages teams use: fewer rows, but a team that adds a language would
find no Bible until staff ran it again. Changing `numberingOf` for every
importer: Aquifer's and DBL's Bibles are in, and the extra test is needed
only for eBible's.
