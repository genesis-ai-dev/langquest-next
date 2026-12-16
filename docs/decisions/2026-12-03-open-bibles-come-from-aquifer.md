# Bible Aquifer's open Bibles come in as library sources, each numbered by its own text

Date: 2026-12-03 · By: Caleb Koster · Status: accepted

Reason: Caleb's plan of 2026-12-02 (decision
2026-12-02-notes-on-verses-are-a-set-of-books) brings Bible Aquifer's open
Bibles, with their recordings, in fourth, through LangQuest's own
organization, after its notes (AOSN), unfoldingWord's notes and the UBS
lexicons and pictures. Aquifer publishes each Bible as JSON on GitHub, a
file a book, each verse an article of HTML (`<sup>16</sup>&nbsp;For God…`).
Its catalog lists 42 Bibles in 21 languages. What was chosen:

- **Which Bibles.** Every Bible with an open licence (CC0, CC BY, CC BY-SA;
  not one with NC or ND, so not the Tok Pisin Bible 2008), except the seven
  LangQuest already offers as sources of its own: the Berean Standard
  Bible, World English Bible, New Arabic Version, Hindi Contemporary
  Version, Louis Segond 1910, Terjemahan Baru and the Russian Synodal
  (`BIBLES_LANGQUEST_HAS`). Two copies of one Bible would be two rows in
  every list that offers it, and LangQuest's own have verse timings. That
  leaves 34 Bibles in 19 languages, whole Bibles, New Testaments, the
  unfoldingWord and Gateway texts, which are a few books each, and the
  Greek and Hebrew texts.
- **A library source each.** A Bible is a `source@1`
  (`aquifer-bible.<language>.<code>`, the code in lower case as item ids
  are), with a `sourceBook@1` a book: its verses by chapter, a bridge
  (`<sup>1-2</sup>`) as one row, and the book's name as the Bible writes it
  (`रूत`). It carries its licence and credit as the licence asks
  (`© 2019 Bridge Connectivity Solutions, CC BY-SA 4.0`), and it may be kept
  offline, since every licence taken allows it. Staff runs publish it in
  LangQuest's library, shared for every organization to follow, like the
  other Aquifer imports.
- **Its numbering is found in its text.** Aquifer gives no numbering for a
  Bible, so the importer judges it as decision 198's survey judges a Bible
  Brain Bible, but on every chapter, not about forty: each chapter's last
  verse and each book's count of chapters, against the library's six
  numberings, and one that parts from English only where 2 Corinthians 13
  or Revelation 12 ends is English. Reading every chapter finds what forty
  do not: a verse joined to the next chapter's first (Bislama, Genesis 1:31
  in 2:1), one more at a chapter's end (the Van Dyck's 1 Timothy 6:22), or
  verses moved (the World English Bible Updated has Romans 16:25-27 at
  14:24-26). Judged strictly, 12 of the 34 would fit no numbering. So a
  Bible that parts from the numbering it fits best only at the end of a
  chapter, by three verses or fewer (`NEAR_VERSES`), in two chapters or one
  in a hundred of its chapters (whichever is more), has that numbering.
  That gives 33 of the 34 a numbering. The Reina-Valera 1909 parts from
  English in 14 chapters, Job 40 by five verses: it has a numbering of its
  own and stays out until the library has it (decision 198). A Bible of
  passages (Aquifer's reference texts have parts of books) fits a numbering
  when none of its verses lies past the end of its chapter there. In a
  Bible with a near fit, a verse past a chapter's end stays in its text and
  shows on a passage that reaches past that chapter's numbered end.
- **Chapter recordings by their web address, no verse timings yet.** Two
  of the Bibles taken have a recording of each chapter (the Indian Revised
  Version in Hindi and the Nepali Unlocked Literal Bible), MP3 files on
  Aquifer's server (`cdn.aquifer.bible`) that a book's timing file names. A
  chapter gets its recording's address and length, and a phone keeps it for
  offline as it keeps any source's audio. A browser plays it through the
  Worker (decision 201, amended). The timing files also time each verse,
  but `timing@1` names the recording by its SHA-256, which needs every MP3
  read; that is a step of its own.
- **One Bible a step.** A language is a part of the run; each step builds
  one of its Bibles (10 to 18 MB of JSON, a file a book and, with
  recordings, a timing file a book; about 1 to 2 seconds of CPU) and keeps
  it, so a schedule takes about three Bibles before it has read
  `IMPORT_BYTES`. The Van Dyck's step (14.9 MB) and those of the two
  Bibles with recordings run with the heap held to 48 MB; the Van Dyck's
  fails at 32.
- **Found by language.** LangQuest's ready Bibles grow from 11 to 44, so
  Add a Bible's From LangQuest list puts those in the team's languages
  first, then the rest by language and name, and with more than eight a
  field finds one by its name or language, as pickers do.
- **LangQuest's own Bibles stay the first choice.** A new language's team
  gets one Bible ticked: the World English Bible still, not the World
  English Bible Updated, and in another language LangQuest's own before one
  from Aquifer, a whole Bible before a few books. A team that has chosen no
  Bible is offered shared ones in the same order (`orderOptions`), so a
  French team still opens Louis Segond first, not Aquifer's reference text.
  LangQuest's own have verse timings; Aquifer's have none yet.
- **The same scripts.** `aquifer-bibles` is an importer for LangQuest only:
  `npm run publisher-import -- request langquest aquifer-bibles all` asks
  for every language.

Reverse if: Aquifer gives each Bible's numbering (then use it); a team finds
a verse missing or misplaced in a Bible with a near fit (then add its
numbering to the library, decision 198); LangQuest offers one of these
Bibles itself (then add it to `BIBLES_LANGQUEST_HAS`); or a recording's
verse timings are wanted (hash the MP3s and make `timing@1` documents).

Amended (2026-12-08, Caleb Koster): eBible.org's Bibles come in with
non-commercial and no-derivatives licences too (decision
2026-12-08-ebible-bibles-come-in-with-their-licences): LangQuest is
non-commercial, and shares such a Bible unchanged, with its credit. This
importer still takes only open licences; Aquifer's NC or ND Bibles (the
Tok Pisin Bible 2008) stay out until someone asks for them.

Amended (2026-12-09, Caleb Koster): a Bible's recording now comes with its
verse timings, as "Reverse if" foresaw: the importer reads each chapter's
MP3 once to hash it and count its length from its frames, and makes a
`timing@1` a chapter from Aquifer's timing file, `source: manual` (Aquifer's
times are marked by hand, in whole seconds in the main), numbered by the
Bible's own numbering. The recording itself stays on Aquifer's server, by
its address, as before. The Hindi Indian Revised Version and the Nepali
Unlocked Literal Bible are the Bibles this brings timings to; the Berean
Standard Bible and the Open Hindi Contemporary Version are LangQuest's own
and keep theirs.

Amended (2026-12-11, Carl Sauder): the recordings of the two Bibles with audio will be named by hash in LangQuest's own copies, as the Berean Standard Bible's are, so that they pass between phones and can take verse timings (docs/decisions/2026-12-11-reference-material-downloads-by-type-and-each-person-chooses.md). Until phase 7 of docs/offline-content-plan.md is built they are named by address as above.

Amended (2026-12-11, Carl Sauder): phase 7 is built, as the Berean Standard Bible's recordings are in fact kept: the pass that makes the verse timings (above, 2026-12-09) already reads each chapter's MP3 and hashes it, and the chapter now names that SHA-256 and the size beside Aquifer's address (`timeBible`). LangQuest stores no copy of the recording: a phone still downloads it from Aquifer's server, and may pass it to a teammate's phone by its hash. Reverse to stored copies if Aquifer moves or removes recordings, as FIA did. A Bible imported before this names addresses alone until its import is run again.
