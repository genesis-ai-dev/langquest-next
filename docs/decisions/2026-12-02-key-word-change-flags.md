# A key word's new word, said instead of an older one, marks the versions recorded before it

Date: 2026-12-02 · By: Caleb Koster · Status: accepted

Reason: Caleb asked on 2026-12-02 for a way to flag translations that use a
key word whose word the team changed after the translation was made: a team
says a key word one way in Genesis, then in Leviticus finds a better way, and
must keep the two consistent. He agreed the mocks ("key-word-flags": the
key mark in the book list and My Work, the passage's amber row, the two words
beside the version with Record again or Keep, the word page's "Older word"
filter and "Ask to record again", the count on Key Words) and asked for it
to be built as shown. He added that a new word must say "Instead of" or
"As well as", and only "Instead of" marks versions: a key word's words only
add (materials.ts), and a team may say a term two ways in two places.

What was chosen:
- Two new language events (core `keyTermChanges.ts`, migration
  `20261202233000_key_word_change_flags.sql`):
  `v1.KeyTermWordReplaced` { termId, wordId, replacedWordId, replaced,
  unitIds }, a register per (key word, word, older word), on or off so it
  can be taken back, later clock wins; and `v1.KeyTermUseKept` { takeId,
  termId, wordId }, grow-only, the earliest stands. A replacement is
  `fill_reference`, as adding the word is; a keep is `translate`, as
  publishing the version is. The API may say a way instead of another
  (`manage:key_words`); it does not keep versions.
- Both live with the whole language, not with a passage, so lists of
  passages read them without the passages' records (decisions.md 143).
- A key mark is on a passage when a replacement that names it is newer than
  the passage's newest version (its line, decision 147), unless someone kept
  that version for the replacement's word since. The newest replacement is
  the one shown; keeping it answers the older ones. Recording a new version
  clears the mark.
- Which passages: the replacement names them (`unitIds`, at most 1000), as
  the key word's page listed them when the person saved it (its list's
  links, the team's Bible, the versions that marked it, decision 172), less
  those whose newest version marked a word the change leaves alone
  (`usesWordBefore`, with the chain c3 instead of c2 instead of c1). The
  team's Bible is on a phone that chose it, and a version's marks are with
  its passage; saving the passages once lets the book list, My Work, the
  passage, Key Words and the API show the same marks without either. A
  version's marks do not change once it is published, so this stays true.
  The API names the passages itself (`unitIds`); it has no Bible text.
- Screens: "Instead of" (one row per older word) or "As well as" when a
  written word is added beside older ones; Save waits for the choice. The
  amber key after a passage's title in the book list and My Work, with its
  help in help mode. On the passage, one amber row per key word opens the
  two words (Before, Now with why) and the version with its parts: Record
  again opens the recorder; Keep Version N takes an optional reason, said or
  typed, kept as a note on the key word. The word page's "Older word" filter
  lists the marked passages and "Ask to record again" asks one teammate to
  record each one nobody was asked to record. Key Words shows the count on
  the team's word. The API's passages have `keyWordFlags`, and its key words'
  ways `insteadOf`.

Not chosen: every new word marks older versions (a second way of saying a
term is not a change); finding the passages again on every screen from the
Bible text (only the phone that chose a Bible has it, and lists would read
every passage's record); a mark per verse rather than per passage's newest
version (a version's parts are not tied to key words).

Reverse if: teams find passages the key word's page did not list at save
time and expect them marked; or a key word is in more than 1000 recorded
passages.
