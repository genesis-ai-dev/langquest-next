# unfoldingWord's Translation Notes and Words come from Bible Aquifer's copies, a book or a run of the alphabet a file, built by the Worker

Date: 2026-12-03 · By: Caleb Koster · Status: accepted

Reason: Caleb's plan of 2026-12-02 (decision
2026-12-02-notes-on-verses-are-a-set-of-books) brings unfoldingWord's
notes, words and questions in second, through LangQuest's own
organization. unfoldingWord publishes them on Door43 as zip files of
markdown and TSV, about 450 MB of documents in all, which the never-merged
branch `claude/project-thread-ipwajx` converted and which would need the
job container (decision 141) rather than the Worker. Bible Aquifer
republishes the same works, CC BY-SA 4.0, as JSON on GitHub: Translation
Notes one file a book in ten languages (English 91,778 notes; Persian
1,816), Translation Words one file a run of the alphabet in eleven (953
words in English), with its catalog naming each language's release and who
adapted it. What was chosen:

- **Aquifer's copies, in Worker steps.** A new importer, `aquifer-uw`, uses
  decision 174's runs as `aquifer-notes` does: a language a part, 12 books
  or 20 MB of JSON a step, 40 MB a schedule; the words in a step of their
  own (English's are 17 MB of JSON in 25 files). What is new comes from the
  catalog. A step that cannot read the catalog tries again later, since the
  credit comes from it.
- **Notes are a set of books.** Each language is a `helps@1` of kind
  `notes` (`uwtn.<language>`, pattern `UW`), each book a `helpBook@1`. A
  book over 600 KB of JSON comes in parts of whole chapters (English Psalms
  is 8,212 notes in 7 parts of about 550 KB), each part listed with its
  chapters, so a phone fetches only the part a passage needs. A note's
  leading bold lines are the words it is about (the original language's,
  then a translation's); the translation's become the row's `quote`, which
  the notes sheet shows over the note and a passage's preview puts first.
  The notes on the same words keep unfoldingWord's order, which follows the
  verse: by its note number (Aquifer's numeric `reference_id`, the English
  note's in every language), else the "(#3)" a title ends with, since
  Aquifer's file does not keep it.
- **Words are a key-word list.** Each language is a `material@1` of kind
  `key_terms` (`uwtw.<language>`, decision 172): an article a word, found by
  each of its forms ("priest, priesthood"), its first sentence the short
  meaning, the article the meaning, with a word it names linked to that
  word and the verses it is in joined into ranges. The Bible stories'
  frames each article lists are left out: a Bible's translators do not have
  those stories.
- **The credit names who adapted it.** Every item's `source` says
  "unfoldingWord® … © 2022 unfoldingWord, CC BY-SA 4.0", and in a language
  other than English "adapted into … by" the publisher the catalog names
  (Mission Mutual for unfoldingWord's own; Transform Iran for Persian).
- **LangQuest's only.** The app has no import page for it, so the script
  turns it on only for `langquest`; staff ask for its runs and the Worker
  publishes them (decision 174 as amended 2026-12-03).
- Translation Questions come next, with the app showing a question's
  answer; Translation Academy, which the notes point at, is not imported:
  a note keeps the words of its pointer.

Reverse if: Aquifer stops publishing unfoldingWord's works or falls far
behind Door43's releases; a team needs a note's pointer to Translation
Academy to open the article; or a book part passes the 4 MB document limit
(a chapter alone would have to split).

Amended (2026-12-03, Caleb Koster): Translation Questions come in the same
importer, `aquifer-uw`, as the notes: each language's questions are a
`helps@1` of kind `questions` (`uwtq.<language>`, pattern `UW`), each book
a `helpBook@1` whose rows are a question and its answer, built in the same
steps as that book's notes, in unfoldingWord's order (Aquifer's numeric
`reference_id`). Aquifer has them in nine languages (English 15,882
questions; Nepali, which has no notes or words there, 1,374). They show
under "What helps here" as the notes do: a passage's card says how many
questions it has, and its sheet shows each question over its answer. They
are one family with the notes and the words (`langquest|UW`, decision 172),
so turning on one turns on the others, in its language where they have it. A set
of questions in one language is a row of its own, as a set of notes is;
an older question list in the library (`material@1`) still is not.
