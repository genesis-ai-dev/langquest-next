# Key words that mean the same thing are one row, shown in three or more columns

Date: 2026-12-07 · By: Caleb Koster · Status: accepted

Reason: Caleb (2026-12-04), from the partner's Kabwa Key Terms sheet (an
English, a Swahili and a Kabwa column): "Terms on the same row should all be
connected to the same entity. It's not necessarily that a is connected to b
and c and b is connected to c. It's that a b and c are all connected to the
same entity." He asked for a third column on the Key Words page that slides
freely ("a screen can show e.g. half, whole, half column"), and for the match
among three languages while translating and reviewing. On 2026-12-07 he
approved the rows model and the 12-04 mockups ("Looks good, go for it";
/mnt/project-files/key-words-three-columns/).

- **A row.** A row has an id and words as members. Each member is its own
  register (later clock wins), so two people can put words in one row
  offline. A word may be in more than one row ("Emuuma" is vow and oath).
  New events: `v1.OrgKeyTermRowJoined` and `v1.OrgKeyTermRowNoted` (org
  stream, shared words), `v1.KeyTermRowJoined` and `v1.KeyTermRowNoted`
  (language stream; a note there may be a voice note). All are
  `fill_reference`. Core: `keyTermRows`, `inOrgRow`, `rowNotesOf`
  (`packages/core/src/sharedKeyTerms.ts`). REDUCER_VERSION 28.
- **Old links stay.** No shipped event changes. A link from before
  (`v1.OrgKeyTermLinked`, `v1.KeyTermSharedLinked`) reads as a row of its two
  words, id `pair:<a>|<b>`; its notes are that row's notes. A language sees
  the organization's rows plus its own; for one word in one row the later
  clock wins.
- **Who writes where** (`apps/mobile/src/keyTerms/sharedWrites.ts`): a team
  word always in its language's stream. A shared word in the organization's
  stream for whoever may change shared words, else in the open language's.
  From a team word's page, and in one write with a team word, the shared
  words go in the language's stream too. A chain never makes a row: a person
  puts each word in.
- **The Key Words page** (`WordColumns.tsx`, `columnsModel.ts`): a column
  for each language, two or more. The column's head is its language picker
  (picking another column's language swaps the two), + after the last
  column adds one, and a column's picker has Remove this column while there
  are more than two. The table slides to the side with no snap. One table
  line for each row; a first-column word in no row shows alone. A word in
  more than one row shows how many. + in a cell opens the column's words,
  with the row's words on top and each word's other rows. No link counts
  the rows with an empty cell.
- **A word's page and sheets** (`RowTable.tsx`): a shared word's page and a
  team word's page show the word's rows as a small table, in every language
  the rows use; a line opens the row (its words, notes, Remove link). The
  key word's sheet over the recorder shows the same table ("Key Words").
  Add a key word shows the rows a typed word is in; + on a line puts the new
  word in that row in the same write.
- **Not changed.** The API and MCP tools still write the old two-word links
  (they read as rows); row events are not API-writable yet.

Reverse if: partners need a row to carry its own meaning or fields (then the
row becomes a thing with its own name), or rows grow past what a phone can
fold (then rows move to a stream of their own).
