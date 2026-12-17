# A step's language links to the language list, as an organization's language does

Date: 2026-12-08 · By: Caleb Koster · Status: accepted

Reason: a step that makes something (a back translation) kept the language
it is made in only as a name, `produces.into` on `v1.ReviewKindDefined`
(docs/decisions/2026-12-04-back-translation-in-stages.md). Production on
2026-12-08 had "English" 60 times, "Anglais" once and "French" once, so the
app took "Anglais" and "English" for two languages. Partners also translate
to and from small languages no list in the app names yet. Caleb agreed
(2026-12-08) to keep a step's language as an organization's language is kept
(decision 78): linked to the language list when the list has it, else the
name typed, linked later.

- **`produces.languoid`** is an optional `{ id, code }` (`LanguoidRef`, the
  link imported material carries,
  docs/decisions/2026-12-07-imported-material-links-to-its-languoid.md) on
  `v1.ReviewKindDefined`. `into` stays the name people read, so an app from
  before it reads the name only. Core and the SQL `validate_payload` both
  refuse a link without a UUID and a lower-case code
  (`20261208193000_step_language_languoid.sql`). The shipped back
  translation is linked to English.
- **Two steps are in the same language** when both have a code and the
  codes name one language for a reader (`sameLanguage`: `swa` is `swh`),
  else when their names match (`sameStepLanguage` in
  `apps/mobile/src/checks/stepLanguageModel.ts`). A new step that makes
  something takes a team language no step uses yet by that rule.
- **The Language sheet** (`checks/IntoSheet.tsx`) offers the organization's
  own languages first, under the organization's name (all but removed ones
  and the language the step belongs to; linked when they are), then the
  team's reference languages under "Reference material", then the search.
  A reference language is linked when the phone can read its code's
  languoid (`useLanguoidLinks`, one read of `languoid_source`, a language
  before a dialect, never a family); offline it is kept by name. A linked
  choice shows its code.
- **Linking later**: when the language a step has is not linked and no
  choice offered is it, the sheet says "Not linked yet" on it and offers
  "Link it", a search of the list that keeps the step's name and adds the
  link, as linking an organization's language keeps its name.

Not in this change, each waiting on Caleb: sending a language the list
lacks to us as a request (agreed 2026-10-07, decision 78 "Not built"), and
linking the production languages that have a known code but no link.

Reverse if: steps need a language that is not one languoid (a mix of two
dialects), or partners pick the wrong language more often from the
organization's list than from the reference languages.

Amended (2026-12-09, Caleb Koster): sending a language the list lacks is
built, and the Language sheet's search offers it like every search of the
list ("Not found? Ask to add", decision
2026-12-08-a-missing-language-is-sent-to-langquest-as-a-request). A step may
link to the pending language it adds.
