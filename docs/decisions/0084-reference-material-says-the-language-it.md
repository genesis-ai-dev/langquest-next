# 84. Reference material says the language it is in, and FIA is chosen with its language

Date: 2026-10-10 · By: Caleb Koster · Status: accepted

Reason: nobody chose the language of the FIA guides a team read. `bestGuide`
preferred English for every team because its one caller passed no language,
and a new language was offered English guides only because `sourceCode` on
`v1.LanguageAdded` is always `eng`. LangQuest publishes FIA as one
collection per language (fourteen of them), so admins saw look-alike rows
for each language. Notes, question sets and other material said nothing
about their language at all. Caleb chose (2026-10-10): turning FIA on asks
which language it should be in, defaulting to the admin's own (the app
language, decision 81), and every piece of reference material is tied to a
language that shows wherever someone chooses it. So:
- The language a team's reference material is in is a setting with a page
  of its own (Caleb, 2026-10-10: "give the language setting its own page
  (for reference material in general)"): step 4 of New language, and the
  first page of What will help them. It lists every language LangQuest or
  the organization has material in, each saying what is there (a guide
  set's passages, Bibles, other guides), and starts on the admin's app
  language when there is anything in it, else English
  (`apps/mobile/src/reference/ReferenceLanguagePage.tsx`). New language
  writes it as `sourceCode` on `v1.LanguageAdded`; changing it later is
  `v1.ReferenceLanguageSet { language }`, a register in the language's
  stream (Manage Reference). It decides what New language offers (a Bible
  and FIA in that language, nothing in a language with none), which
  language FIA follows when the team has FIA on, which Bibles are listed
  first, which other organizations' guides are shown, and which guide a
  passage prefers when several fit as well.
- Collections that follow one method from one organization (`pattern` and
  `language`, such as LangQuest's `langquest.fia.<code>`) form one guide set
  (`apps/mobile/src/reference/guideSets.ts`). What will help them shows the
  set as one row; tapping it opens a sheet listing each language with how
  many passages it covers, for a team that wants FIA in a language other
  than its own.
- Choosing a language writes the team's say in its own log with
  `v1.ReferenceSet`, so there is no new event. The chosen collection is
  recommended (followed from LangQuest first when needed), and the set's
  other collections in the library are hidden. A team has one language per
  set. Passages the chosen language does not cover show no guide rather than
  another language's: `chosenOnly` leaves a set's unchosen languages out of
  the library fallback of decision 62.
- `material@1` gains an optional `language` (ISO 639-3). The library
  material editor, the in-app material editor (when the material goes to
  the library) and the guide editor ask for it, starting with the writer's
  app language. The lists of Bibles, guides and notes, a passage's reference
  page, the library and the translator's Bible picker name each item's
  language, or say "Language not given". LangQuest's seeded question sets
  now say English; production gets that with the next hosted seed.
- Language names come from the catalogs (all fourteen of FIA's), else the
  platform's `Intl.DisplayNames`, else the code.
Toasts stay clear of a screen's buttons on phones too: they sit just above
its footer, show a bar counting down to their going, and have an X.
Reverse if: teams need two languages of one set at once (then the sheet
becomes a pick-many and `bestGuide` ranks the team's languages), or teams
want another language's guide where theirs has none (then `chosenOnly`
keeps the rest of the set as a fallback).

Amended (2026-10-19, Caleb Koster): a language's Bibles on the reference
language page are every Bible the team could add, not only the library's.
Caleb asked why English showed 5 Bibles and other languages 1 when Bible
Brain has more: the page counted only LangQuest's seeded sources. It now
adds Bible Brain's Bibles in that language that the library does not have
(`biblesFor`, each edition counted once; English 21, French 6, Portuguese
12). Wherever a language shows a Bible count from Bible Brain (Add a
Bible's chips, the translator's More Bibles), the count is the length of
the list that opens for it (`useBibleBrainBibles`), because Bible Brain's
language search counts Bibles our key cannot open (English 51, of which
20 open); its number is kept for order only.
Then (Caleb, 2026-10-19: "allow the user to type in the language, but have
a dropdown similar when selecting a language from the glottolog-based
languoid system ... only shows languages ... that have translations"):
Add a Bible, More Bibles and the reference language page's Another
language find a language by typing it, in the language list's own
dropdown (`LanguoidPicker`) narrowed to languages that have something to
pick (`useOfferedLanguageSearch`, `offeredLanguagesModel.ts`). What is on
offer comes from the data: every language Bible Brain has Bibles in
(`/api/bible/languages/all`, kept a day) and the languages the library's
material is in. A language is found by the world list's names and aliases
(Glottolog) and by its own names where a word starts; each says its code
and what it has ("FRA · 6 Bibles"), and one none of whose Bibles open is
dropped. Add a Bible opens on the team's language with its Bibles listed.
Then (Caleb, 2026-10-20: should flows and templates be linked to languages
"in the backend ... yes, absolutely"): `flow@1`, `template@1` and
`template@2` take the same optional `language` as `material@1`, in the
document (no new event). The flow and template editors ask "Written in"
(a new flow starts in the writer's app language). A language's Checks,
review flow page and Get ready's checks offer only flows in the team's
languages or saying none, and always the one in use (`useCheckChoices`).
The organization's Templates and Flows lists name each one's language.
Template choices in New language and Get ready are not narrowed: the
template is picked before the team's languages are asked (Caleb's setup
order). LangQuest's own flows and templates say no language until the
library seed gives them one.


Amended (2026-10-30, Caleb Koster): New language now asks the team's
languages right after the language's name (decision 193), so template
choices in New language and Get ready are narrowed as flows are: templates
in the team's languages or saying none, and the one in use, the rest one
tap away.

Amended (2026-12-04, Caleb Koster): More Bibles lists Bible Brain's
Bibles in every one of the team's reference languages: the one the
person reads the app in first when it is one of them, then the main one,
then each one the team added (decision 130's `teamLanguages`),
each language asked by every code it is written with (`sameCodes`: FIA's
`swa`, Bible Brain's `swh`). Before, More Bibles opened on the main
language only, and a team's added language took a search. LAN-381: a
Kabwa team that reads English and Swahili, on Exodus 1, saw only English
Bibles there, and its one Swahili Bible (Biblia Habari Njema) has New
Testament audio only. Bible Brain has a Swahili Bible with Old Testament
audio (Bible Society of Tanzania and Kenya), and no Swahili Old Testament
text. So every list of Bibles to choose from (New language, Get ready,
the reference material page, More Bibles) says what each Bible holds by
testament ("Audio only · Old Testament only"), and a passage's Bible list
says "nothing for this passage" for a Bible with nothing for the book,
where it said "no audio · needs connection".

Amended (2026-12-04, Caleb Koster): More Bibles shows one language's Bibles
at a time, with a chip for each team language at the top, in the same order,
in place of one section under the other. Bible Brain has dozens of English
Bibles, and a section for each language put the Swahili ones below a long
English list. A language found by a search gets a chip of its own.

Amended (2026-12-08, Caleb Koster): a study guide set (FIA) may be offered
to a team in several languages, ticked as a dictionary's are, in place of
one. Reviewers on one team can know different languages, so each person
reads a passage's guide in the first language they know (Me → Languages I
know), else in the team's reference language. Where a passage has no guide
in the person's language, the team's shows, with a mark: the person's
language struck through, then the one shown. With one language ticked,
nothing changes. A team's change of reference language still moves a set
that has one language, and leaves a set with several as it is
(docs/decisions/2026-12-04-each-person-sees-their-languages-first.md).

Amended (2026-12-09, Caleb Koster): the reference language page lists the
ten languages with the most to read, and its search finds any language in
the language list, each saying what it has; languages the app cannot name
take the language list's name
(docs/decisions/2026-12-09-a-language-without-a-name-takes-the-language-lists.md).

Amended (2026-12-16, Carl Sauder): a passage that none of the chosen
languages of a guide set has a guide for says so on its record, in one
muted line over the path: "No FIA guide in Swahili for this passage", each
chosen language named when there are several. The admin who answered
LAN-383 asked for it. The line is not a numbered step, so Record stays
step 1 and there is nothing to open. Before, `chosenOnly` left English FIA
out once a team chose Swahili FIA, and the path dropped Study with no word,
so a team on Exodus (Swahili FIA has only Mark and Luke) saw its Study step
vanish. The rule that a team is not handed a language it did not choose
where its chosen ones have none stays; the admin asked only that the app
say so. The line shows only once the passage's guides are looked up, in the
place the line that a guide may still come takes, so it never flashes while
documents load.

Amended (2026-12-16, Carl Sauder): the same line shows in two more places
a guide would be. The Study screen, opened from a check's guide row, says
it as its title, where it said there is no guide and pointed at the
organization's material. What helps says it where the guide card would be,
where it showed no card and no word. As on the path, the Study screen says
a guide is coming until the passage's guides are looked up (or that it needs
a connection, after a read failed), where it said there was none while one
loaded. Key words and the Guide chip stay as
they are: a team gets only the word lists chosen for it, so none are hidden,
and every reference chip with nothing behind it is left out without a word.

Amended (2026-12-22, Caleb Koster): above the material itself, the
languages chosen are "Resource languages": a pill for each with × to take it
off, and + to add another, in place of the line "Bibles and guides in
English and French · Change", which opened a page of its own. Caleb asked
for it, so a language is added or taken off right where its Bibles show. New
language's step 4, a ready language's Reference material and Get ready's
question 2 share it (`reference/ResourceLanguages.tsx`). + opens a sheet with
the languages that have the most to read, less those chosen, and the search
of every other. The first language is still the main one, which a guide set
follows, and the last one left has no ×. On a ready language each change is
saved at once; choosing the earlier languages again is the way back
(decision 134). The page that asks the languages first stays in New language,
in Get ready and from a language's Languages.
