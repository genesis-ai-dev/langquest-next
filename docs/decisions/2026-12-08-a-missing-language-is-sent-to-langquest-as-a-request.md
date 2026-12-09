# A language the language list lacks is asked for from any search of the list, is in the list at once as pending, and staff check it later

Date: 2026-12-08 · By: Caleb Koster · Status: accepted

Reason: people translate into and from low-resource languages that the
language list (Glottolog's 8,618 languages and 13,706 dialects,
docs/languoids.md) may not have. Before this, such a language was added
unlinked (decision 78) and stayed unlinked. Caleb said "you can build 3" on
2026-12-08 for: someone sends the name and where people speak it, we add it
to the list, and the app links the language. A first build put the request
on a language's page only, and staff added the language before anyone could
link it. On 2026-12-09 Caleb said: "the general access point of requesting
a new language should be anywhere the user can search the database for
their language. A kind of, 'Not found. Request it to be added?' And others
can then link to that pending language (marked as such). It shouldn't be
restricted to a specific page or other feature in the app." Built
(`supabase/migrations/20261208231500_language_requests.sql`,
`apps/mobile/src/org/languoidPicker.tsx`, `apps/mobile/src/org/LanguoidAsk.tsx`,
`apps/mobile/src/org/useLanguoidStates.ts`, `scripts/language-requests.ts`):
- **Asking, from every search of the whole list.** The one search of the
  list (`LanguoidPicker` with `useLanguoidSearch`) ends with "Not found?
  Ask to add "…"" under its matches, or under "nothing matched". So New
  language, a language's link sheet, a step's language, the languages a
  person knows, shared key words' languages and a material's language all
  offer it. A list that offers only some languages (Bibles, guides:
  `useOfferedLanguageSearch`) does not: a language the list lacks has none
  of them. A short form in place of the matches asks for its name, its
  other names (one a line) and where people speak it. Anyone signed in may
  ask, ten times a day. Online only, as searching the list is (decision 73).
- **In the list at once, pending.** `languoid_request_send` writes the
  languoid right away: the name (level language), the other names as
  aliases in no stated language, the place as the property `spoken_in`, the
  asker's profile as `creator_id`, and a code: a `languoid_source` row named
  `langquest`, `x-` and the name in Latin letters (`x-rasuwa-tamang`), as a
  typed shared word language's code is (decision
  2026-12-03-shared-words-in-any-language), with `-2` when taken. The
  search then picks it, so the screen goes on as with any match. Asking
  again for a pending name answers the one there. `search_languoids` gives
  every match a `pending` column, and the app marks those "Pending" in
  results, in the picked row and on a language's page. Anyone may link to a
  pending language. Pending is where its request stands
  (`languoid_requests.status`, server state, not events), never a column on
  the languoid. The languoid tables stay the service role's to write
  (docs/languoids.md): people and staff write through these functions only.
  A Glottolog release leaves such a languoid alone: it has no glottocode.
- **Staff decide later.** Nothing goes in any organization's log, as for
  blue checks (decision 173). Staff search the list first, since a language
  is often there under another name. Then, on the ops dashboard (Support,
  Language requests: Add or Decline) or with
  `npm run language-requests -- found | add | decline`: **add** confirms it
  (a language, or a dialect under a parent); **found** merges it into the
  languoid the list has (the pending one is retired with the property
  `merged_into`, and its name becomes an alias of that one); **decline**
  retires it. The dashboard shows how many organization languages link to
  each, never who asked (decision 39).
- **The apps follow.** `languoid_states(ids)` says whether a languoid is
  listed, pending, merged (into which) or gone. The phone of someone who may
  link a language (`mayRenameLanguage`) reads it, on the organization's home
  and the language's page, for languages linked to a languoid with an `x-`
  code, and writes the usual `v1.LanguageCodeSet`: to the languoid it was
  merged into, or unlinked (code kept) when it was declined. A toast says so.
- **What it does not change.** No event is added or changed. New language
  still adds an unlinked language when nothing is picked.
Reverse if: people link to pending languages that staff then decline so
often that teams lose their links (then a request could wait for staff
before anyone links), or requests come in faster than staff check them.
