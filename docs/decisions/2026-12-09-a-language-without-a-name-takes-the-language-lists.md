# A language the app cannot name takes the language list's name, and New language's languages list ten and search the whole list

Date: 2026-12-09 · By: Caleb Koster · Status: accepted

Reason: Caleb saw New language's "Which languages do …'s translators use?"
start with names, then show bare codes (SAN, CAK, RMY). The shared library
now gives that page 1,015 languages (the Bible and Aquifer imports). The app names about 45 languages itself (`appLanguageName`); for
the rest `languageLabel` asked the platform (`Intl.DisplayNames`), which
Hermes on phones may not have. In Chromium, on production with Claude's
test account, 935 of the 1,015 rows showed a code. So every list of
languages showed codes: New
language's steps 1 and 4, Get ready's What will help them, Reference
material, Add a Bible's chips, the study guide language sheet, Me →
Languages I know and the Bible sheet. Caleb also asked (2026-12-09) for "a
search option of our glottolog database of languages, where each result
shows how many resources are available. The most popular 10 languages can
still be listed at the top".

- **Names come from the language list.** `languageLabel` is the app's
  name, else the platform's, else the language list's
  (`reference/listNamesModel.ts`), else the code. A code it cannot name is
  noted; `useListNames` (called by every screen's host in `App.tsx`) reads
  the noted codes' names from `languoid_source` (ISO 639-3 codes,
  glottocodes, and the `langquest` codes "x-..." of a language someone asked
  to add, pending or added; a language's name before a
  dialect's, never a family's), keeps them on the phone (AsyncStorage), and
  the screen draws again. Offline, a name seen once still shows; a name
  never seen shows the code until the phone is online. A phone keeps only
  names a screen showed, not the whole list: a search's matches are named
  from the names the phone already keeps (`knownLanguageLabel`).
- **The reference language page lists ten, then searches everything.**
  `ReferenceLanguagePage` (New language steps 1 and 4, Get ready) lists the
  ten languages with the most to read (`TOP_LANGUAGES`, the order
  `languageChoices` already gave), the starting language, and the languages
  chosen when it opened or found by typing. "Popular" is read as "most
  to read"; teams' use was not counted. A search field is always under the
  list. It finds any language in the language list, not only those with
  Bibles or guides (`offeredHits(..., all)`), and each result says what it
  has, or "Nothing in this language yet" once Bible Brain says it has no
  Bible. This replaces, for this page only, decision 84's amendment of
  2026-10-19 that narrowed the search to languages with something in them;
  Add a Bible and More Bibles stay narrowed. As a whole-list search, it
  ends with "Not found? Ask to add" (`requestable: all`;
  docs/decisions/2026-12-08-a-missing-language-is-sent-to-langquest-as-a-request.md),
  and a pending language keeps its "Pending" mark.

Rejected: shipping a table of every ISO 639-3 name in the app (about 8,000
names): it breaks the 64 KB file limit and the web budgets, and the names
would be a second copy of the language list.

Reverse if: the language list's English names read wrong in other app
languages often enough to need translated names (then the list's aliases
by language, or the catalogs, come first).
