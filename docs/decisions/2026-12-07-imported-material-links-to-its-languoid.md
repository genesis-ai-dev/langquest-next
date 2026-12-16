# Imported material names its languoid, found once from the code its source writes

Date: 2026-12-07 · By: Caleb Koster · Status: accepted

Reason: Caleb asked on 2026-12-07, as Bible Aquifer's material came in
in many languages: "are you also making an effort to link it to the relevant
glottolog-based entry from our own language/languoid database? That is
meant to be the central language reference point for everything in the
app." Until then an imported item kept only the code its source wrote
(`language`), and the app compared codes. Most of Aquifer's codes are ISO
639-3 codes the world's language list has (decision 73), but not all:
Aquifer writes Mandarin by script ("zht", "zhs"), which no team's language
goes by, so a team that reads Mandarin found none of it; and the list
files "nep", Nepali's macrolanguage code, under the Eastern Pahari family.
A team's own language already links to its languoid by id
(`v1.LanguageCodeSet`, decision 78); material did not.

What was chosen (Caleb chose the link on 2026-12-07, after the dictionary
pill):

- **On the document.** An item's top document (`source@1`,
  `collection@1`, `material@1`, `helps@1`, `dictionary@1`) may carry
  `languoid: { id, code }` (core `LanguoidRef`): the languoid's id and the
  code a language linked to it goes by. `language` stays the code the
  source wrote, so Traditional and Simplified Chinese stay two languages of
  one set and keep their names. Books, parts and guides under it are not
  changed, so a phone fetches one new document an item. Older phones ignore
  the field, as `validateDoc` names the fields it checks; a new phone
  refuses a `languoid` that is not an id and a code.
- **One lookup, for every importer.** `server/languoidLink.ts` finds the
  languoid from the source's code, in one read of `languoid_source` (name
  `iso639-3`) a step, a language before a dialect, never a family. A short
  table first files a macrolanguage under the language most people mean by
  it (as the app's `sameLanguage` reads it) and Aquifer's "zht" and "zhs"
  under Mandarin. A code the list has none for leaves the item unlinked and
  is logged; a database that does not answer fails the step, which is tried
  again, rather than publishing material with no link. The Aquifer
  importers use it now; DBL and eBible.org use the same function, not a
  copy of it.
- **The app reads both codes.** Where it asks whether material is in a
  language a team reads (`docInLanguages`), and which language of a set to
  suggest, it takes the document's own code or its languoid's. A team that
  reads Mandarin is offered Aquifer's Traditional Chinese.
- **Material already published** gets the link when its import runs again:
  a run rebuilds a language whole, and documents are named by their content,
  so only each item's top document is new.

Reverse if: the world's language list stops being the app's one reference
for languages, or a source's code turns out to name a different languoid
than the list's ISO 639-3 row does often enough that the link misleads
more than it helps (then a source would name its languoid itself).
