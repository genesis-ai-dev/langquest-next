# 04 The Map (`MAP`)

All languages ("Progress"), a language's map, a book's chapters, search,
the filter and its key, and the marks for passages kept on this device.

Read with the [README](README.md): its global preconditions G1–G10, the
fixture world and the role matrix hold for every test here.

- `{TRANS}`, `{COORD}` and so on stand for that account's display name.
- "Alpha" is LANG-A, "Bravo" is LANG-B.
- Counts quoted "with the fixture" assume the passage states in the README
  and nothing else recorded in Luke.

With the fixture, Luke's chapters stand like this:

| Chapter | Passages (FIA) | Stage |
| --- | --- | --- |
| 13 | P-NEW, P-Q1..P-Q4 | not started |
| 14 | P-DRAFT, P-NEEDS, P-BT | started (drafting, feedback, in review) |
| 15 | P-CHECK, P-SUBMITTED | started (in review) |
| 16 | P-ASIDE, Luke 16:16-18 (if FIA splits it so), P-DONE | started |
| the rest | not started | not started |

No chapter is done in the fixture. MAP-020 makes one done first.

Sources: `src/screens/map.tsx` (`StatusHome`, `MapHome`, `BookMap`),
`src/simple/mapParts.tsx`, `src/canon.ts` (search and filters) and
`src/offline.tsx` (marks). Decisions 61, 71 and 74.

Layers (decision 102): which Map each role lands on (MAP-001, MAP-010), who
may "Divide differently" (MAP-024) and what a viewer cannot take
(MAP-035) are held by `apps/mobile/test/navMatrix.test.ts`, one `it` per
spec ID. The web tests prove a role or two reaches the glass; tests that
read a screen's contents run once per role.

## All languages

### MAP-001 All languages, per role
Roles: ADMIN, COORD, VIEW (LADMIN: see the last line) · Priority: P0 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. Tap "Map" (VIEW is already there).
2. Read the screen.
3. Tap "Alpha".

Expected:
- The header is "Progress", with the sub "UI Test Org · All languages" and
  no Back.
- The summary card shows "Across 2 languages · {n} passages" (or "1 of 2
  languages counted · …" until the server has Bravo's figures), "{%}
  recorded", "{%} done" and "{n} with reviewers".
- Under "Languages", Alpha's card reads "{n} passages · Standard Bible Flow",
  with a clock count of 2 (P-SUBMITTED and P-BT are with reviewers), a bar,
  and a legend: "Recorded", the four step names (a lock on "Consultant
  Check") and "Done".
- The bar fills from the left in English and from the right in Arabic, as
  the book bars on a language's map do (LAN-649).
- Every stage with a passage shows in the bar, in its legend's colour, also
  where a few passages of many are recorded: a stage with more passages shows
  past the one with fewer.
- Bravo's card has a download icon and "Open it to bring it onto this
  device" (or "{n} passages · as of {ago}" when the server has figures).
- Tapping Alpha opens its map with a Back arrow to "Progress".
- On a desktop-wide window (Wide), Alpha's map opens beside the list, and
  Alpha's card is marked as the one open.
- Progress lists only the languages a role of the person's covers
  (NAV-042). LADMIN, whose role covers Alpha alone, does not see Progress
  from the Map tab: it opens Alpha's map, with no Back (NAV-002).

### MAP-002 Finding a language among many
Roles: ADMIN · Priority: P2 · Platforms: iOS, Android, Web · Run: Auto

Preconditions (in addition to the global ones):
- ORG has at least 6 languages (add four more in 09 SETUP), and at least 26
  for the paging step.

Steps:
1. Open "Progress". Type "alp" in "Find a language".
2. Type "zzz".
3. Clear the field and scroll to the end of the list.

Expected:
- "Find a language" shows only with more than 5 languages.
- "alp" leaves Alpha alone. The search matches the name or the 3-letter
  code (the automated test adds languages with codes q00, q01, … and finds
  one by its code).
- "zzz" shows "No language matches “zzz”."
- With more than 25 languages, the list ends with "Show {n} more · {left}
  left", {n} being at most 25: with 26, "Show 1 more · 1 left".

### MAP-003 No languages yet
Roles: NEW · Priority: P2 · Platforms: iOS, Android, Web · Run: Auto

Preconditions (in addition to the global ones):
- NEW is the Organization Admin of "UI Empty Org", which has no language
  (NAV-021).

Steps:
1. Tap "Map".

Expected:
- "Progress" shows "No languages yet" with "Once a language is added, its
  progress shows here."
- No summary card and no footer text.

## A language's map

### MAP-010 The language map's header and Back, per role
Roles: TRANS, REV, TREV, KEPT, COORD · Priority: P0 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. TRANS, REV, TREV, KEPT: tap "Map".
2. COORD: tap "Map", then "Alpha".
3. Read the header and the top of the screen.

Expected:
- The title is "Alpha". Workers have no Back. COORD has Back, which returns
  to "Progress".
- On the right of the header is a quiet "Filter" link.
- Under the header is the search field "Find “John 3”", then "Next: {passage}"
  (MAP-013), then the book list.
- No language chips show (each of these roles opens one language here).
- Luke's row shows the book's name, a bar (done in green, recorded in the
  brand colour) and "6/{n}". Its spoken label is "Luke. 6 of {n} recorded, 1
  done." with "{n} for you" and "1 with feedback" where they apply.
- A book with nothing recorded shows no count. Its spoken label says "Not
  started".

### MAP-011 Finding a passage by search
Roles: TRANS, VIEW · Priority: P0 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. On Alpha's map, type "Luke 15" in "Find “John 3”".
2. Read the results.
3. Tap "Luke 15:11-32".

Expected:
- While typing, the Next link, the pills, the filter chip and the book list
  are replaced by the results.
- The header line reads "2 passages". The rows are Luke 15:1-10 (P-CHECK)
  and Luke 15:11-32 (P-SUBMITTED), each with its summary, its disc and
  step marks. The disc counts the steps numbered on the passage's page that
  are behind it: Study when it has a guide, Record, then the checks. Where
  no study guide is offered, P-CHECK is "3/5" and P-SUBMITTED "1/5".
- The marks are a green microphone for the recording, then one for each step
  of the checks. P-CHECK: two green ticks, an outlined empty ring (the
  checkpoint) and a lock. P-SUBMITTED: a clock (its Peer Review is asked),
  an empty ring, an outlined empty ring and a lock.
- Tapping a row opens that passage's record. Back returns to the map with
  the search still typed.
- "luk 15" and "luke 15:3" find the same passages: a book's name is matched
  from its start, and the search works by chapter (a verse narrows nothing).
  Abbreviations that are not the start of the name ("lk") find nothing.

### MAP-012 Searching by book, and no match
Roles: TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. Type "luk".
2. Type "zzz".
3. Type "ruth 1:1".
4. Clear the field.

Expected:
- "luk" shows "1 book · add a chapter number to jump straight to it", and
  Luke's row. Tapping it opens Luke's chapters.
- "zzz" shows "No book by that name in this language".
- "ruth 1:1" shows "No passage matches — try a book name, then a chapter"
  (Alpha's template covers the New Testament only; 1 Corinthians is in it).
- Clearing the field brings back the Next link and the book list.

### MAP-013 Next on the map
Roles: TRANS, REV, TREV, ADMIN, VIEW · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. Open Alpha's map.
2. Read the link above the books.
3. Tap it.

Expected:
- TRANS: "Next: {passage}" with a mic disc, the same passage as My Work's
  Next for you.
- REV: "Next: Luke 15:11-32" or "Next: Luke 14:25-35", with a check or globe
  disc, the same as My Work's Next for you.
- TREV and ADMIN: the first passage nobody has recorded, with a mic.
- VIEW: no Next link.
- Tapping it opens that passage's record.

### MAP-014 Testament pills
Roles: TRANS · Priority: P2 · Platforms: iOS, Android, Web · Run: Auto

Step 1 is automated; step 2 waits for a way to list an Old Testament book
in Alpha from the test (09 SETUP's book choice).

Preconditions (in addition to the global ones):
- For step 2, an Old Testament book (Ruth) is listed in Alpha, divided or
  waiting (09 SETUP).

Steps:
1. With the fixture, open Alpha's map.
2. With Ruth listed, open it again. Tap "Old Testament", then "New
   Testament".

Expected:
- With only New Testament books, there are no pills.
- With both, the pills "Old Testament" and "New Testament" show, in that
  order (Old on the left; on the right in a right-to-left language), with
  Old Testament chosen first.
- Each pill shows only its testament's books.
- With a filter on, each pill says how many of its books match ("Old
  Testament · 1"), and the map opens on a testament that has matches rather
  than on "Nothing here matches" while the other holds them; a pill picked
  by hand stays picked (UI audit, finding 121).

### MAP-015 The filter, one tap deeper
Roles: TRANS, COORD · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. On Alpha's map, tap "Filter".
2. Read the sheet.
3. Tap "Feedback waiting".
4. Read the map, then tap Luke.
5. Back on the map, tap ✕ on the filter chip.

Expected:
- The sheet is titled "Filter", with the sub "Show only the passages that
  match".
- Its lines are "{recorded} of {total} recorded · {done} done · {waiting}
  with reviewers" and "FIA passages (English) · Standard Bible Flow".
  In Spanish and Portuguese the word for done is singular for one passage
  ("1 listo", "1 pronta") (LAN-648).
- The chips, with the fixture's counts: "All", "Feedback waiting · 1" (with
  a chat icon), "With reviewers · 2", "In review · 5", "Done · 1", "Not
  recorded · {n}". A chip with a count of 0 is not shown.
- Picking a chip closes the sheet.
- The map shows the chip "Feedback waiting" with its count, spoken as
  "Filter: Feedback waiting. Change it", and a ✕ spoken as "Clear filter".
  Only books with a match show. Luke's count reads "1", and its spoken
  label says "1 with feedback" once.
- Fixed (2026-10-12): with the feedback filter set, Luke's spoken label said
  "1 with feedback" twice (`map.tsx` `BookRow`).
- Luke's passages open with the filter set: only the passages that match
  are listed (P-NEEDS, not P-NEW).
- ✕ clears the filter and every book shows again.
- A filter with no match anywhere shows "Nothing here matches this filter."

## A book's passages and chapters

### MAP-020 A book divided into passages lists them, each with its download button
Roles: TRANS, VIEW · Priority: P0 · Platforms: iOS, Android, Web · Run: Auto

Preconditions (in addition to the global ones):
- Luke 3's passages are done. If the fixture has none, take every passage of
  one short chapter through all four steps (JRN-09). The automated test
  finishes Luke 3 (three passages) through the server.

Steps:
1. On Alpha's map, tap "Luke".
2. Read the header, the line under it and the list.

Expected:
- The header is "Luke", with the sub "Alpha · {recorded} of {n} recorded"
  ("Alpha · 9 of 97 recorded" once Luke 3 is done) and under it where the
  passages stand on this device (MAP-036), "Filter" at its end, and
  Back. On a wide window, crumbs "Alpha" › "Luke" show above the title (the
  kit draws crumbs only there) and the sub drops the language (UI audit,
  findings 123 and 124).
- The fixture's template divides Luke into FIA's passages, which can run
  across chapters, so Luke lists its 97 passages as rows, not chapter tiles
  (decision 166), 25 at a time with "Show 25 more · 72 left" under them (UI
  audit, finding 122). A passage across two chapters (Luke 7:36–8:3) is one
  row.
- Over the list is the book's download button (MAP-036), with no words
  over it: "Download", for the whole book or what is not kept yet (TRANS's
  requests are), with the size of the recordings to come once it is known.
- Each row has the passage's disc (dashed mic; the page's steps behind it,
  as "2/6"; ✓ when done), its
  title and where it stands, and its download button at the end: an outline
  ("Download for offline"), an arrow wave while it downloads ("Downloading
  for offline · {here} of {total} files"), green when it is here ("On this
  device").
- Web: no line on where the passages stand on this device, no download button
  over the list or on a row, which ends with its chevron (WEB-029). The web
  test opens the page as a phone (`e2e/asPhone.ts`).
- A book whose passages are its chapters one each still shows chapter tiles,
  four across on a phone, each with its download button, and the short key
  ("✓ Done • Started") above them. With a filter on, a chapter outside it
  is grey with its number still readable, and a tap shows its passage in a
  sheet marked "Outside the filter" rather than opening it (UI audit,
  findings 123 and 125).

### MAP-021 A book of passages: the filters one tap deeper, and each row says where it stands
Roles: TRANS · Priority: P2 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. On Luke's passages, tap "Filter".
2. Read the sheet, then close it.
3. With a screen reader on, move to P-NEEDS, P-NEW and P-DRAFT.

Expected:
- The sheet has the filters, and no "Key" (the key is the chapter tiles').
- Each row's spoken label says where it stands: P-NEEDS "Feedback for you to
  answer. For you", P-NEW "… For you", P-DRAFT "Recording in progress".

### MAP-022 A passage opens from its row, and Back comes to the book
Roles: TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. On Luke's passages, find Luke 14's.
2. Tap P-NEEDS, then Back.

Expected:
- P-BT shows "1/5", as its page numbers its steps: Record is behind it, and
  its first step is not (its Peer Review is done and its Back Translation is
  still asked). That step's mark is half green.
- Tapping a row opens its record; Back comes to Luke's passages.

### MAP-023 A book not broken up yet
Roles: ADMIN, COORD, LADMIN, TRANS, REV, VIEW · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions (in addition to the global ones):
- A book of Alpha (for example Jude) is listed but not yet broken up (09
  SETUP). It shows on the map as "Waiting to be divided" in amber. The
  automated test leaves Jude so by hiding its passages.

Steps:
1. Open Alpha's map. Find the book's row.
2. Tap it.

Expected:
- On the map, the row has no bar. It shows "Waiting to be divided" in
  amber, and stays shown even while a filter is set.
- The book's header sub reads "Waiting to be divided" (on a phone, "Alpha ·
  Waiting to be divided": the language comes first, as the crumbs show it on a
  wide window).
- The empty state reads "Jude isn't divided yet".
- ADMIN and COORD read "Choose how Jude is cut into pieces, by chapter,
  FIA's passages or another way. Then it can be recorded." They also get the
  footer button "Divide Jude", which opens book structure at "How should
  Jude be divided?" (09 SETUP).
- LADMIN, TRANS, REV and VIEW read "A coordinator decides how Jude is cut
  into pieces. Then you can record it." They get no button. Breaking a book
  up publishes the template in the organization's library, which needs the
  privilege at organization scope (decision 74, README role matrix "Library
  writes"; book structure's `canBreak`).
- Fixed (2026-10-12): LADMIN was offered "Divide Jude", which opened book
  structure read-only ("A coordinator breaks up Jude before anyone records
  it.").

### MAP-024 Edit passages ("Divide differently") only for those who shape templates
Roles: ADMIN, COORD, LADMIN, TRANS, TREV, VIEW · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. Open Luke's chapters.
2. Read the header and the quiet link under the list.

Expected:
- Everyone sees "Filter" in the header.
- ADMIN and COORD see "Divide differently" under the list. It opens Luke's
  "Change how Luke is divided" choices at once, and their Back (or "Not
  now") returns to the book (UI audit, finding 127).
- LADMIN, TRANS, TREV and VIEW do not see it: dividing a book publishes the
  template in the organization's library, which needs that privilege at
  organization scope (decision 74, as for "Divide Jude" in MAP-023).
- The screen-path doc calls this link "Edit passages". The app's words are
  "Divide differently".

### MAP-025 Passages outside any book ("Other")
Roles: TRANS · Priority: P2 · Platforms: iOS, Android, Web · Run: Auto

Not automated yet: it needs a passage outside the Bible's books, added in
the template editor (09 SETUP).

Preconditions (in addition to the global ones):
- Alpha has at least one passage outside the Bible's books (for example a
  story added in the template editor, 09 SETUP).

Steps:
1. Open Alpha's map and scroll past the books.
2. Tap the row under "Other".

Expected:
- A section "Other" holds one row, named "Other", with its bar and count.
- It opens a flat list of passages, not a chapter grid. The list honours the
  filter, and shows 25 at a time with "Show 25 more · {left} left".

## Scale, offline and other languages

### MAP-030 A whole Bible's worth of passages
Roles: TRANS · Priority: P2 · Platforms: iOS, Android, Web · Run: Manual

Preconditions (in addition to the global ones):
- A language whose template divides every book of the Bible. Use a sample
  language made by `npm run sample:org`, with TRANS added as its Translator.

Steps:
1. Open its map. Scroll the New Testament, then switch to "Old Testament".
2. Open Psalms. Scroll to chapter 150.
3. Search "john 3", then "ps".

Expected:
- The map lists books per testament. It never renders every passage at
  once.
- Opening the map and switching testaments each take under a second on the
  low-end Android emulator.
- Psalms shows 150 tiles, in rows of 5, without lag while scrolling.
- Any list longer than 25 (passage search results, "Other", outline
  sections) shows 25, then "Show 25 more · {left} left".
- "ps" lists the matching books ("Psalms" among them) as book rows, not
  passages.

### MAP-031 Download buttons for passages kept on this device
Roles: TRANS, VIEW · Priority: P1 · Platforms: iOS, Android · Run: Auto

Steps:
1. TRANS: wait until Sync shows nothing left to download. Open Luke's
   passages.
2. Read Luke 13's rows and their spoken labels.
3. VIEW: open Luke's passages, then P-DONE, and tap its line "Download for
   offline". Go back to the list.

Expected:
- TRANS's five requests in Luke 13 are kept (asked of them): their download
  buttons are green once every file is here, an arrow wave while they
  download, and are spoken as "On this device" or "Downloading for offline ·
  {here} of {total} files". Others have an outline button, spoken as
  "Download for offline". The row's own label leaves this to its button.
- VIEW at first: P-DONE's button says "Download for offline".
- After "Download for offline": the toast "Kept on this device. It downloads
  while you are connected.", the line turns green "On this device" once the
  audio is in, and the row's button is green.
- Web: no buttons (WEB-029).

### MAP-032 Bravo, a language that is not ready
Roles: COORD, ADMIN · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. On "Progress", tap "Bravo".
2. Wait for it to load.
3. Read the screen. Tap Back.

Expected:
- "Loading…" shows while Bravo's stream comes down. Alpha's books never show
  under Bravo's name.
- Bravo's map reads "No passages yet" with "Once Bravo has passages to
  record, they show here by book and chapter."
- There is no "Filter" link and no search.
- Back returns to "Progress". Bravo's card now shows its figures, as it is
  open on this device.
- My Work now leads with "Get Bravo ready" (NAV-018).

### MAP-033 Opening a language that is not on this device, offline
Roles: COORD · Priority: P2 · Platforms: iOS, Android · Run: Auto

Preconditions (in addition to the global ones):
- Fresh install, signed in, with Alpha open. Bravo has never been opened on
  this device.

Steps:
1. Turn the network off.
2. On "Progress", tap "Bravo".
3. Wait 30 seconds, then turn the network on.

Expected:
- Offline, the app does not crash and never shows Alpha's content under
  Bravo's name.
- It shows "Bravo isn't on this device yet" with "Connect to the internet
  to bring it here. It opens on its own once you're connected."
- Once online, Bravo loads without leaving the screen ("No passages yet").
- Fixed (2026-10-12): nothing on the map said that the language needs a
  connection to come onto this device; it showed Bravo's empty map. The map
  now says so while the language has not been read from the server and the
  server cannot be reached (`simple/mapModel.ts` `needsConnection`).

### MAP-034 Switching language from the map
Roles: TRANS · Priority: P2 · Platforms: iOS, Android, Web · Run: Auto

Preconditions (in addition to the global ones):
- TRANS also holds Translator at Bravo's scope, and Bravo has a template
  (09 SETUP and 10 PEOPLE). The automated test gives TRANS the role by
  invite and leaves Bravo without a template, so Bravo's map is empty.

Steps:
1. Tap "Map".
2. Read the chips under the header. Tap "Bravo".
3. Tap "Work".

Expected:
- Chips "Alpha" and "Bravo" show, with Alpha on. Chips show only on the Map
  tab's own map, when the person can open more than one language.
- Tapping "Bravo" switches the map in place, with the toast "Now in
  Bravo": the chip changes the language the whole app works in, and its
  help says My Work follows (UI audit, finding 126). The search clears.
- My Work's sub now reads "Bravo · UI Test Org".

### MAP-035 The viewer's map is read-only
Roles: VIEW · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. On "Progress", tap "Alpha", then "Luke", then chapter 15, then
   "Luke 15:11-32".
2. Tap each team check row on the record.
3. Tap "Something else?".

Expected:
- The map has no Next link. The chapter grid has no "Divide differently".
- The record has no main button. Its footer holds only "Something else?" and
  "Versions and history".
- Team rows are not tappable: tapping one opens nothing.
- "Something else?" offers only "What helps here" and the offline card, with
  no "Say it instead" footer (PASS-009).

### MAP-036 A whole book downloads for offline with one button
Roles: VIEW · Priority: P1 · Platforms: iOS, Android · Run: Auto

A book has its own download button, and so has a section of a language with
its own outline (`docs/decisions/2026-11-20-a-book-has-its-own-download-button.md`,
LAN-316). It keeps each passage as a passage's own button does, with its
reference material (its study guide's files, reference audio). The fixture
has no outline language, so a section's button is checked by hand on one:
since 2026-12-09 its round mark takes a book's flow, so a tap opens the same
size sheet as a book's "Download", then the sheet that follows the download,
and offline it offers a teammate's phone in range or "Get when possible" as a
book does.
The web app has none of these buttons (WEB-029); the web test opens the page as
a phone (`e2e/asPhone.ts`).
Step 6 needs a phone short of storage and is also checked by hand;
`apps/mobile/test/offlineTruth.test.ts` holds its words.

Steps:
1. VIEW (nothing kept): on Alpha's map, tap "Luke". Read the header's second
   line and the buttons over the list. Open Filter, read the key under it,
   and close it.
2. Tap the download button of one passage's row, and watch the header, the
   buttons and the list under them.
3. Tap the book's "Download" and read the sheet. Tap Cancel, then tap
   "Download" again and the sheet's "Download". Read the header again, the
   row over the list, and the rows' download buttons.
4. Open P-NEW. Read the line at the top. Go back.
5. Tap the book's "Stop keeping", read the sheet, and tap its "Stop
   keeping".
6. Phone, on a device with little free storage: open a book
   whose audio is larger than the room left.
7. Phone: download a book, then keep a passage whose study guide names a
   file its source no longer has (Matthew 13 in FIA's English guides, on
   2026-11-20).
8. Phone: download a book of FIA passages, and move about the Map and the
   book while its study files come down.

Expected:
- Step 1: the header says "Alpha · 9 of 97 recorded" and under it where the
  passages stand on this device, in the words a passage's own mark uses:
  "Checking this device…" until the device has counted, then "Not on this
  device" (none here), "{ready} of 97 on this device" (some) or "On this
  device" (all). Before the person has chosen any of the book, passages kept
  as their work (asked of them, or worked on) say so while they come:
  "Downloading your passages · {here} of {kept} passages", or "Waiting to
  download your passages · {here} of {kept} passages", counting those
  passages, not the book's.
  The book's counts are all in the header; neither line says
  "ready". Over the list is a card titled "Offline storage" with only
  buttons on it, no other words: "Download",
  dimmed until the device has counted (a tap says "Checking this device…"),
  then "Download · {size}" once the size of the recordings Luke's server has
  and this device lacks, and the list of reference material under the choice
  the sheet starts from, are both worked out: the size the sheet's Download
  says. It reads "Download" when nothing is to fetch (nobody has recorded
  any, or a book let go keeps them here until room is needed, and nothing
  switched on has a size). Reference material comes with it, as help mode says. No link
  over the list explains the marks: the key is under Filter, for a book of
  chapter tiles and of passage rows, and names every mark a download button
  shows, each drawn as the buttons draw it: "Download for offline",
  "Downloading for offline", "Only some files here", "On this device",
  "Download needs a connection" and "Checking this device…", each with what
  it means, and that a tap on a green one removes that passage's files.
  There is no "Recordings on this device".
- Step 2: the row's button turns to the arrow wave, then green. The header
  reads "Downloading for offline · 0 of 97 passages" (or "Waiting to
  download · 0 of 97 passages" until a file starts) and "1 of 97 on this device" once it is here,
  never "Not on this device" while it is kept and coming, and the book's button
  reads "Download", then "Download · {size}" for the other 96, with "Stop
  keeping" beside it on the same row. Neither the header's line nor the row
  of buttons changes height: the rows under them do not move.
  "Stop keeping" asks first, as in step 5, and lets go only the passages chosen; the
  toast counts only kept passages that are the person's work as staying. On a book of chapter tiles
  the same holds for the tiles under the line.
- Step 3: the tap opens "Download Luke for offline?" at once when the
  button shows a size that fits, then says the size and room asked again
  (it closes, with the toast for too little room, where they no longer
  fit); with no size shown yet it opens once they are asked: the size of the
  recordings to come said large (none when there are none to fetch), with
  "Your team's recordings for 96 passages" under it, then "Their reference material
  comes too. Its size isn't known until it arrives." and, on a phone that
  can say, "This device has room for {room}."; "Download · {size}" (or
  "Download") and Cancel. Where there is no size it says why: "Their
  recordings are on this device already.", "None are recorded yet.
  Recordings come as they are made." or "Their size couldn't be worked out
  now." Cancel closes it and downloads nothing: "Download" is still
  offered. The sheet's "Download" closes it. The book's Download button
  goes, "Stop keeping" stays, and in the button's place "Checking this
  device…" over a moving bar until the device has counted the passages,
  then "{here} of {total} files" over a bar counts the files they need
  (recordings, study files, reference audio, Bible text) until every passage
  is here, blue while files come down and amber while none do. A file that
  several passages use counts once. While the bar shows, the header says the
  state with no count of its own: "Downloading for offline" while a file of
  any of them comes down, "Waiting to download" (amber) when none is moving
  (offline: "Connect to finish downloading"), and "On this device" (green) once every one is here, its
  reference audio counted with the rest. Where some passage's reference
  audio cannot come (the web UI tests' Bible Brain is out of reach), the
  header still turns green once the rest is here, and reads "On this device
  · some reference audio can't be downloaded". No row offers "Download for
  offline" any more, and each row is marked as a passage kept by its own
  button is: green "On this device" once its recordings and study files are
  here.
- Step 4: the line reads "On this device" once its recordings, study files
  and reference audio are here, and there is no switch under it. A chapter
  of reference audio that cannot be downloaded now is named under it ("Some
  of its reference audio can't be downloaded now. It plays with a
  connection.") and does not keep it amber; offline, a passage opened
  before its reference audio was worked out reads "Not on this device yet".
  A passage with a recording not yet uploaded from the device that made it is
  green too, and its line says "1 recording hasn't been uploaded from the
  device that made it yet."; a book's header then reads "On this device ·
  some recordings not uploaded yet".
- Step 5: once every passage is kept only "Stop keeping" is left over the
  list. It opens "Stop keeping Luke on this device?": "Its recordings and
  reference material are cleared when this device needs room. Until then
  some may still play without a connection. Everything stays on the
  server.", for TRANS also "{n} passages that are your work stay on this
  device.", a red "Stop keeping" and Cancel. Nothing is deleted at the tap.
  Cancel changes nothing. "Stop keeping" shows the toast "No
  longer kept. Their audio may be removed to make room.", the header reads
  "Not on this device", and "Download" offers the whole book again. For TRANS, whose requests stay kept, the toast ends
  "except {n} passages that are your work.", and "Download" offers the
  rest. An outline section's round button asks the same before it lets
  its passages go.
- Offline, with passages not kept: "Download" is dimmed, and a tap says
  "Download needs a connection".
- Step 6: "Download · {size}" is dimmed, and the header still says where
  the passages stand. A tap asks again and says "Not enough room on this
  device. Its audio is {size}. This device has room for {room}." as a toast
  while it still does not fit; once
  room is made, a tap downloads the book. The room is what is free less the
  500 MB kept for recording, and what the device would free by itself. A
  browser cannot say how much room it has, so the web never shows this.
- While a language's first download is still running: "Download" is
  dimmed, and a tap says "Downloading this language. Stay connected until
  this finishes."
- Step 8: the Map and the book stay quick while the book's study files come
  down (over a thousand for Luke): screens are told of them at most twice a
  second.
- Step 7: the passage's line turns green, "On this device", once every file
  that can come has, with "{n} study files can't be downloaded: their source
  doesn't have them." under it; its tile turns green too. It does not stay
  amber at "Only {here} of {total} files". The phone asks for those files
  again a day later.

---

### MAP-037 A book's download list: a type turned off stays behind, and a kept book changes its list
Roles: VIEW · Priority: P1 · Platforms: iOS, Android · Run: Auto

A book's download sheet lists the reference material its passages take
along: a row for each type the admins offer (SETUP-089), with its size and a
switch. What is switched off does not download, and a kept book can change
its list later (`docs/offline-content-plan.md` section 2,
`docs/decisions/2026-12-11-reference-material-downloads-by-type-and-each-person-chooses.md`).
A book's document is its text and names its recordings, so it comes while
the passages take either: a Bible's text can be on the device with Bible
text off, while Bible audio is on (`apps/mobile/src/sources/offlineModel.ts`).
The web test is in `e2e/ui/12-offline-content.spec.ts`.

Preconditions (in addition to the global ones):
- Alpha recommends a Bible kept in the organization's library, with Luke's
  text and offline use allowed (the web test's "Test Library Bible", Luke
  15 only).

Steps:
1. VIEW (nothing kept): on Alpha's map, tap "Luke", then "Download". Read
   the sheet.
2. Turn "Bible text" off, and tap the sheet's "Download".
3. Wait until nothing is left to come, then tap "Change". Read the sheet.
4. Turn "Bible text" on and tap "Save". Tap "Change" again.

Expected:
- Step 1: "Download Luke for offline?", "Your team's recordings for 97 passages", then
  "Reference material to include" with a row "Bible text", the Bible's name
  under it, its size and a switch, on. A size is the size that is known,
  never "or more"; with none known the row says "Size not known yet".
- Step 2: the switch turns off; the sheet closes and the book downloads.
- Step 3: "What Luke includes", "What you turn on downloads now. What you
  turn off is no longer kept, so this device can clear it.", and "Bible
  text" with its switch off, then "Save" and "Cancel".
- Step 4: toast "Saved. This device is updating what it keeps."; the sheet
  shows "Bible text" on, and "On this device" once it is here.

### MAP-038 Folders and lessons are added, moved and removed on the map
Roles: ADMIN, COORD, TRANS, VIEW · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions (in addition to the global ones):
- "Tessa", a language whose template is an outline with its own words:
  sections "Clean water" and "Healthy children", each with two lessons.

Steps:
1. Open Tessa's map. Tap "Add lesson" under "Clean water", type "Store the
   water" and tap "Add".
2. Tap "Move or remove". Tap "Good food", then "Move to another place", then
   "Clean water", then "Done".
3. Tap "Rest and sleep", then "Remove this item". Tap "Save", then "Remove".

Expected:
- The buttons say the template's own words ("Add lesson", "Add section"),
  never "story". Each folder's name has "Rename" beside it.
- Save names what goes before it is saved. Back with changes not saved asks
  "Leave without saving?".
- The map shows the new lesson, the moved one in its new folder, and the
  removed one no more. Other languages that use the template do not change.
- TRANS and VIEW see none of these buttons.

### MAP-039 A title in the team's language, typed or said
Roles: TRANS, COORD, ADMIN, VIEW · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions: as MAP-038, for a language where TRANS translates.

Steps:
1. On the map, tap "Translate titles", then "Boil the water". Type a title
   and tap "Save and go to the next".
2. For the next title tap "Record the title", say it, stop, and save.
3. Go back to the map. Tap ▶ beside the second lesson.

Expected:
- The list says how many titles are translated, and each row shows the
  template's title under the team's.
- The map shows the typed title in place of the template's. The one only said
  keeps the template's words, and ▶ plays the recording.
- VIEW does not see "Translate titles".
