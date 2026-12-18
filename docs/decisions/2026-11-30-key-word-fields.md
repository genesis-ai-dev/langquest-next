# A key word has a few built-in fields, organizations and languages add their own, and admins choose which show

Date: 2026-11-30 · By: Caleb Koster · Status: accepted

Reason: the key-word mockups showed 20 fields taken from the industry lists
(TBX, Paratext, UBS). After talking with the team, Caleb (2026-11-30) found
that those fields are arbitrary and Western and Greek in their thinking, and
miss the categories of thought that other cultures and languages use. So a
key word starts with a small set and anything else is added by the people who
need it. Caleb picked the built-in fields: Recording, Definition, Proper noun,
Status (Preferred, In use, Do not use), Other forms, Notes on this word,
Notes on links and History; Picture comes later; Passages is no field,
because which passages a word belongs to comes from the words people use there
while translating and reviewing. Notes on links waits for links to the
organization's shared words (below).
- **Fields people add.** An organization adds a field for every language's
  key words (`v1.OrgKeyTermFieldDefined`, its stream) and a language for its
  own (`v1.KeyTermFieldDefined`). A field is one of four kinds: text, one
  choice from a list, several choices, or links to other key words of the
  same language. Its kind is set once (earliest wins), its name is a
  register, and each choice is a register per (field, choice)
  (`v1.…FieldOptionSet`), so two admins adding choices offline both land. A
  field someone adds never takes a built-in id; `picture` and `linkNotes`
  are kept for the fields to come.
- **Which show.** As reference material is recommended (decision 62): the
  organization says for every language (`v1.OrgKeyTermFieldShown`), and a
  language shows, hides or follows the organization for its team
  (`v1.KeyTermFieldShown`, register per field, `inherit` by default). Every
  field shows until someone hides it. Admins hold `manage_reference`, at
  org scope for the organization's.
- **Values on a word.** `v1.KeyTermValueSet` holds a field's one value (text,
  a choice, yes or no) and `v1.KeyTermItemSet` one item of a field that holds
  several (choices, linked words, other forms), so two people adding
  different items never lose one. Both are kept whole by event id
  (grow-only) and the value is worked out at read time, the latest clock per
  field, or per field and item. That costs one entry per change, and gives
  the word its History. Values are `fill_reference`, as the other key-term
  events. A value names a field by id; a field nobody defined is not shown.
  Definition falls back to the meaning written when the word was made
  (`gloss`), which keeps its shape.
- **What it does not change.** No shipped event changes shape. The fold
  stays order-independent (`keyTermFields.test.ts`), so `REDUCER_VERSION`
  goes to 22 only because an older reducer skips these events while it marks
  them seen.
- **On screen.** Reference material has a Key word fields row for admins
  (`key_word_fields`): at the organization a switch shows or hides a field
  in every language; in a language a switch differs from the organization
  only there, and turning it back follows the organization again. A field
  is renamed and its choices changed only where it was made. A word's page
  shows Proper noun, Status, Other forms and the added fields as rows that
  whoever fills in key words taps to set; Recording, Definition, the notes
  and History stay the page's own parts, hidden when their field is. The
  word's sheet over the recorder shows only the fields that hold something.
- **Links between languages** (Caleb's choice on 2026-11-30, for the change
  after this one): English and Nepali key words become the organization's
  shared words, and each language links its own words to them; two team
  languages get only suggestions through a shared word. A language's log
  still names only its own work and the organization's (invariant 6).
- **Importing** a UBS or Paratext list will ask which of the list's fields to
  bring in, and make a field for each one chosen; the importer is not built
  yet.
Reverse if: teams fill the same few fields everywhere and added fields go
unused (then a fixed set is simpler), or a field's value needs more than one
kind (then a field gets a value type of its own).

Amended (2026-11-30, Caleb Koster): Notes on links is now a built-in field
(`linkNotes`, after Notes on this word), shown until an admin hides it, as
links to the organization's shared words exist
(`docs/decisions/2026-11-30-shared-key-words.md`). `picture` stays the one id
kept for a field to come.

Amended (2026-12-18, Caleb Koster): Picture is built, as the built-in field
Pictures and videos (`picture`, after Definition). Its value is not a word's
value: a word shows the pictures and videos its key-word list has for it
(`KeyWordDoc.media`), and no one puts one on a word in the app
(docs/decisions/2026-12-18-a-key-word-shows-pictures-and-videos.md). No id is
kept for a field to come now: every built-in id is a field.
