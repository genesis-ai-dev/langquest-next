# Key Words shows two languages side by side, with + on every row

Date: 2026-12-01 · By: Caleb Koster · Status: accepted

Reason: Caleb asked for the key words list in the app "as it's shown in the
first two images" of the 11-30 mockups (list-phone.png, list-web.png), and
for the + "in the rows even if there are already key terms linked there ...
like the artifact we were working on" (the Key Words List page). So the
Shared key words screen (`shared_key_words`) is now that list
(`apps/mobile/src/keyTerms/WordColumns.tsx`, logic in `columnsModel.ts`):
- **A language on each side.** A picker on each side with Swap between them.
  A column is one of the organization's shared languages, or, opened from a
  language's helps page, that language's own words. Two team languages never
  face each other, as a link never joins them
  (`docs/decisions/2026-11-30-shared-key-words.md`). Choosing the language
  already on the other side swaps the two. A list opens in a language on the
  shared language its words link to most, beside its own words; in the
  organization, on its two shared languages with the most words.
- **One row for each word on the left**, with the right language's words
  linked to it as pills. Only links show; a chain never puts a word in a
  cell. A team word's pill says the team's word (else its key term) and
  shows a star for Preferred or a red mark for Do not use, where the
  language shows Status.
- **+ on every row**, also on a row with links. It opens a picker: the
  words a chain reaches through a shared word first, as Suggested, then
  every word of the right language with the linked ones ticked. A tap links
  a word or takes the link off at once. A typed word that is not there is
  added and linked: a shared word in the organization's log, or a team word
  as a key term named by the row's word, with the typed word as the team's
  word.
- **All and No link** count the rows, and No link keeps the rows with
  nothing on the right. Search finds a word on either side, or its meaning.
  There is no Domains chip: Caleb left Domains out of the fields
  (2026-11-30).
- **New** in the header adds a shared word in the left column's language
  (else the right's).
- **What it does not change.** No event changes. A link and a word are
  written with the events that exist; the one new edge is a team word's pill
  opening its page (`shared_key_words -> key_term_detail`).
Reverse if: teams need to see more than two languages at once, or the
organization's list grows past what one scrolling table can show (then it
needs paging from the server).

Amended (2026-12-07, Caleb Koster): two columns are now two or more, each
head is its language's picker (Swap is gone; picking another column's
language swaps them), and a line is a row of words that mean the same thing,
not a word and its links. Suggested is gone: a chain no longer suggests. See
`docs/decisions/2026-12-07-key-words-in-rows.md`.
