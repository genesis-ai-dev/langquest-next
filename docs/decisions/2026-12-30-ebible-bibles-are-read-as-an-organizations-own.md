# eBible's Bibles are read as an organization's own is, and 51 languages come in again

Date: 2026-12-30 · By: Caleb Koster · Status: accepted

Reason: Caleb asked whether the reader made for an organization's own Bible
(`2026-12-30-an-organization-brings-in-its-own-bible.md`) could check the eBible
Bibles LangQuest offers. All 1,222 were read both ways, 13.1 million verses: 72
Bibles in 51 languages had 3,160 verses wrong. 1,152 verses were missing, most
because they start right after a heading; others had lost words (a table's numbers,
a list's first line) or had words too many (a Hebrew letter's name in Psalm 119).
Caleb: "put it all in and fix the issues with the ebibles we currently have in
there." Chosen:

- **One reader.** `usfmBook` (`server/ebibleBibles.ts`) is now
  `readBook` of `@langquest-next/own-content/usfm`. In the other 1,150 Bibles every
  verse is the same, letter for letter and space for space. It takes about a quarter
  of a second for a Bible, three to four times what the first reader took.
- **The Worker brings the 51 languages in again by itself, once** (`EBIBLE_AGAIN`,
  `ebibleToReadAgain`): on its schedule, in runs of 40 languages and 120 Bibles at
  most, as the person who asked for the last run. A run asked for since
  `EBIBLE_AGAIN_SINCE` counts a language as done. Nobody runs a command, and the
  old reader cannot do it by mistake, because the same deploy brings both.
- **A corrected Bible is a new version** of its library item. A Bible that comes
  out the same makes none, since a document is named by its content.

A run that fails stops the chain, as before; staff ask for its languages again.

Rejected: only the 72 Bibles, since a run takes languages; every language, 1,100 of
them, for no change in the other Bibles; correcting the stored documents with a
migration, which would leave the reader wrong for the next import.

Reverse if: eBible's own files need a rule that would be wrong for the files
organizations bring.
