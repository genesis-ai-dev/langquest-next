# The organization keeps shared key words, and each language links its own words to them

Date: 2026-11-30 · By: Caleb Koster · Status: accepted

Reason: Caleb's setup has one organization with a controlling English list,
Nepali words that several of its languages use, and team languages such as
Rasuwa Tamang that translate from Nepali. He wants a link to join exactly two
words in two languages, never inferred: English to Nepali and Nepali to
Tamang do not make English to Tamang; that chain is only a suggestion a
person accepts (2026-11-28). On 2026-11-30 he chose, from three ways, shared
words in the organization over links between any two team languages, which
would make a phone download a language it does not open and break
invariant 6. So (`packages/core/src/sharedKeyTerms.ts`):
- **Shared words are the organization's.** `v1.OrgKeyTermDefined` adds a
  word in a language named by its code ("eng", "npi"), in the organization
  stream that every phone pulls whole. Its language is set once (earliest
  wins); its word and meaning are registers; `v1.OrgKeyTermArchived` takes
  it out of the list and back.
- **A link is a register per pair of words.** Two shared words in two
  languages link with `v1.OrgKeyTermLinked`, in the organization stream; a
  language's own word links to a shared word with `v1.KeyTermSharedLinked`,
  in the language's stream. On or off, the later clock wins, with who set
  it. Two team languages never link directly: a shared word between them
  only suggests a link.
- **Suggestions are worked out, never stored.** A word's suggestions are the
  shared words one more link away from its links, not in its own language
  and not taken out of the list (`suggestedSharedLinks`).
- **Notes on links** are grow-only by id: `v1.OrgKeyTermLinkNoted` (written)
  between two shared words, `v1.KeyTermLinkNoted` (written, a voice note, or
  both) on a language's link. A voice note needs files, and files belong to a
  language (the organization stream keeps none), so the organization's notes
  are written only. A language's voice note goes to the phones its word's
  recordings go to (`blobs.ts`). Notes on links is a built-in field, so
  admins can hide it like the others
  (`docs/decisions/2026-11-30-key-word-fields.md`).
- **Who may change them.** All six events are `fill_reference`; the
  organization's at org scope.
- **What it does not change.** No shipped event changes shape. The fold
  stays order-independent (`sharedKeyTerms.test.ts`), so `REDUCER_VERSION`
  goes to 23 only because an older reducer skips these events while it marks
  them seen. A shared word has no recording yet, because the organization
  stream keeps no files.
Reverse if: teams need to link two team languages without a shared word
between them (then links cross language streams and a phone must download
the other language), or shared words need recordings (then the organization
stream must keep files, or shared words move to a stream of their own).

Amended (2026-12-03, Caleb Koster): a shared word can now have a recording,
kept in the organization's files (`<org>/_org/<hash>.<ext>`); see
`docs/decisions/2026-12-03-shared-key-words-are-recorded.md`.

Amended (2026-12-07, Caleb Koster): words that mean the same thing are now
one row, not links between two words; old links read as rows of two. See
`docs/decisions/2026-12-07-key-words-in-rows.md`.

Amended (2026-12-10, Carl Sauder): suggestions are not built yet. No screen
showed them, so `suggestedSharedLinks` was removed with the code only tests
called; the rule above stands, and the function comes back with the screen
that shows suggestions.
