# A language the language list lacks is sent to LangQuest as a request, staff add it, and the app links it

Date: 2026-12-08 · By: Caleb Koster · Status: accepted

Reason: people translate into and from low-resource languages that the
language list (Glottolog's 8,618 languages and 13,706 dialects,
docs/languoids.md) may not have. Today such a language is added unlinked
(decision 78) and stays unlinked. Sending it to us was agreed on 2026-10-07
and never built; Caleb said "you can build 3" on 2026-12-08 for: a
coordinator sends the name and where people speak it, we add it to the
list, and the app links the language. Built
(`supabase/migrations/20261208231500_language_requests.sql`,
`apps/mobile/src/org/LanguoidRequestSheet.tsx`, `scripts/language-requests.ts`):
- **Asking.** On a language's page, Languages → "They translate into" →
  the link sheet has "Not in the list? Ask LangQuest to add it" under the
  search. Whoever may link the language (`manage_structure` there or for the
  organization, as `mayRenameLanguage`) sends its name, its other names (one
  a line) and where people speak it, with the language's country when it has
  one. One request waits at a time for a language; an organization sends
  twenty a day at most. It may be taken back while it waits. Online only, as
  searching the list is (decision 73).
- **Staff decide.** Requests are server state, not events: nothing goes in
  any organization's log, as for blue checks (decision 173). Staff search the
  list first, since a language is often there under another name. Then, on
  the ops dashboard (Support, Language requests: Add or Decline) or with
  `npm run language-requests -- found | add | decline`, they say which
  languoid it is, add it as sent, or decline it. The dashboard never shows
  who asked (decision 39).
- **What "add" writes.** A languoid with the name (level language, or
  dialect with `--dialect`, under `--parent` when staff know it), the other
  names as aliases in no stated language, the place as the property
  `spoken_in`, the country as a `languoid_region` row, and the asker's
  profile as its `creator_id`. Its code is a `languoid_source` row named
  `langquest`: `x-` and the name in Latin letters (`x-rasuwa-tamang`), as a
  typed shared word language's code is (decision
  2026-12-03-shared-words-in-any-language), with `-2` when taken. A languoid
  with no glottocode and a creator is left alone by every Glottolog release.
  The languoid tables stay the service role's to write (docs/languoids.md): staff
  write through these functions only.
- **The app links it.** `languoid_requests_of(org)` tells every member
  where each language's request stands, and the languoid once it is in the
  list. The phone of someone who may link the language writes the usual
  `v1.LanguageCodeSet` when it reads an answered request and the language is
  still unlinked (on the organization's home or the language's page), and
  says so in a toast. A language someone linked meanwhile is left as it is.
  `search_languoids` finds the new languoid by its code too, and its
  `glottocode` column carries the `langquest` code when there is no
  glottocode, so older app builds can link to it by hand as well.
- **What it does not change.** No event is added or changed. New language
  still adds an unlinked language when the list has no match; its note now
  says the request is on the language's page. A step's language (the sheet
  `IntoSheet`) does not send requests: its language list leads with the
  organization's own languages, where the request lives.
Reverse if: staff cannot keep up with requests (then a request could add
the languoid at once, marked unchecked, and staff check later), or teams
need a step's language that is not one of their organization's languages
and not in the list (then the step's sheet sends a request too).
