# Shared key words may be in any language, and the organization names the ones the app does not know

Date: 2026-12-03 · By: Caleb Koster · Status: accepted

Reason: Caleb asked (2026-12-03) that whoever views the shared key words can
choose any language from the language list (Glottolog, docs/languoids.md),
not only the short list of languages in use, or write a language of their
own, as New language does for a language of the organization. A shared
word's language is a code (`v1.OrgKeyTermDefined`, decision
2026-11-30-shared-key-words), and the app names only a few codes itself; a
phone offline cannot search the language list for a name. So
(`packages/core/src/sharedKeyTerms.ts`,
`apps/mobile/src/keyTerms/SharedLanguageSearch.tsx`):
- **Any code from the language list.** A language picked from the list goes
  by its ISO 639-3 code, else its glottocode, as a linked language does.
- **A typed language gets a code from its name**: `x-` and the name in Latin
  letters (`x-rasuwa-tamang`), else a number made from the name
  (`typedLanguageCode`). The same name gives the same code on every phone, so
  two people who type it offline add words to one language. `x-` is the
  private-use prefix of BCP 47, so it never matches a real code.
- **The organization keeps the name.** `v1.OrgKeyTermLanguageNamed`
  `{ language, name }` is a register per code in the organization stream
  (later clock wins), `fill_reference` as adding a shared word is. The app
  writes it with the first word saved in a language that neither the app
  nor the organization names; only looking at a language writes nothing. The
  app's own names stay first, so they show in the language of the screen.
- **What it does not change.** No shipped event changes shape.
  `REDUCER_VERSION` goes to 26 because an older reducer skips this event
  while it marks it seen.
Reverse if: shared words need a language's other facts (its place in the
language list, its country), so the organization should link a shared
language to a languoid as `v1.LanguageCodeSet` does; or people rename a
typed language often enough that its code should not come from its name.
