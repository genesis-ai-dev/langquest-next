# 05 The passage record (`PASS`)

The passage record and everything one tap from it:
- each fixture passage's main button, per role
- the step sheet (a team check row on the path) and "Something else?"
- Ask someone, and asking for a check from Done
- Already happened, set aside, checkpoints, and taking them back from
  History
- "Versions and history", the version and review pages, and the passage's
  reference page

Read with the [README](README.md): its global preconditions G1–G10, the
fixture world and the role matrix hold for every test here.

- `{TRANS}`, `{REV}` and so on stand for that account's display name.
- "Alpha" is LANG-A. TRANS recorded every published fixture passage.
- A check is called by its one name on the record (decision 91,
  `checkName`): "Peer check", "Back translation", "Community check",
  "Consultant check", "Final approval". A button says it in lower case: "Do
  the peer check", "Ask for the back translation". The version and review
  pages say it too. The History entries and Already happened still say the
  library's kind names ("Peer Review", "Back Translation"); see PASS-062.
- The team's checks follow the recording's own steps on the same numbered
  line, one card per check, with the people on it (decision 91): a round
  state tile, the check's name, its status on its own line when something is
  happening with it, then its people, with space between the cards (decision
  127). The numbers go on from the recording's steps; checks that happen at
  the same time sit in one border with one number beside it (Caleb Koster,
  2026-12-18). No words say the order: no "Then the team", no "once you're
  done", no "after the … check". A card is spoken "{n}. {name}, {status}",
  or "{n}. {name}" while nothing is happening with it. The Peer check and Back
  translation have {REV} and {TREV}.
- Since decision 127 the recorder's "Publish" is "Done". Done opens a last
  look at the version whose main button asks the next check's usual people
  and publishes in the same tap ("Ask the Peer check team"); "Someone else"
  and "Done, don't ask anyone" finish it too. There is no "Version N published" page:
  every way out lands on the record's path (06 REC-011).
- Since decision 134 no toast offers Undo. A toast says what happened, with
  a close ✕, for about 3.5 s. What is done here is taken back from
  "Versions and history" → "History" ("Undo", or "Withdraw" on a request),
  from the step sheet's "Undo" under your own check, or from your own
  review's page.
- Since decision 91 the Translator role holds Review, so TRANS and KEPT may
  check other people's versions. Since decision 178 they may check their own
  too: "Review it myself", after the asking buttons.
- Recording, the review screens and the study belong to 06 REC, 07 REV and
  08 STUDY. Here a test only checks that the record's buttons open them, and
  that the record shows the result when they finish. The automated tests
  make the review itself through the server as that person, with a core
  command (`e2e/ui/05-passage-helpers.ts` `actAs`).
- Out of scope: `guest_review` (the "Review by Link" preview). Nothing in the
  app navigates to it (`flow.ts` declares `ask_someone → guest_review` but no
  screen calls it). Someone without the app answers on the Worker's page
  (PASS-042).

Automated in `e2e/ui/05-passage-record.spec.ts` (reading the fixture
as one role per test), `05-passage-asking.spec.ts` and `05-passage-checks.spec.ts`
(each with a world of its own, and spare Luke passages for tests that need a
fresh one), and Maestro flows `PASS-035`, `PASS-036` and `PASS-068`. The
role-by-passage tables (what each role's main button, path, the team's checks,
step sheets, "Something else?" and Versions page show) are held at the
screen-model layer (docs/testing.md, decision 102) in
`apps/mobile/test/passageRecordMatrix.test.ts`, on the fixture world built in
memory (`test/passageWorld.ts`) and read through `src/passage/recordModel.ts`;
the end-to-end test of each such spec reads one role, to prove the model
reaches the screen. A spec run only there says `Run: Auto (model)`.

Sources: `src/screens/passage.tsx`, `src/passage/` (`pathModel.ts`,
`recordModel.ts`, `recordTextModel.ts`, `versions.tsx`), `src/screens/review.tsx` (Already happened),
`src/screens/reference.tsx` (`PassageReference`), `src/offline.tsx`,
`src/reportSheet.tsx`, and core `passage.ts` (decisions 29, 56, 61, 71, 72,
80, 83).

## The main button for each passage, per role

The footer of every record holds the main button (when there is one), then
the quiet links "Something else?" and "Versions and history". In the tables
below, "none" means only those two links show. ADMIN behaves as COORD, and
KEPT as TRANS where TRANS is not the author, unless a row says otherwise.

### PASS-001 P-NEW: not started, asked of TRANS
Roles: TRANS, REV, TREV, COORD, LADMIN, VIEW · Priority: P0 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. Open Luke 13:1-9 from the Map (Luke → 13 → "Luke 13:1-9").
2. Read the header, the path, the team's checks and the footer.
3. Tap the main button if there is one. Note the screen it opens, then tap
   ✕.

Expected:
- The header has the title "Luke 13:1-9", the sub "Alpha", and a Back arrow.
- The path shows "Record" lit. Its sub reads:
  - TRANS: "{COORD} asked you. Tell it in your language."
  - COORD: "You asked {TRANS}. Tell it…"
  - Everyone else: "{COORD} asked {TRANS}. Tell it…"
- There is no "Done" step: Done is the button in the recording (Caleb Koster,
  2026-12-18).
- The team's checks go on down the line, one card per check (decision 91),
  each with its number, state tile, name and people, and no status: "Peer
  check" and "Back translation" sit in one border with one number, then "Community
  check", "Consultant check" (a lock) and "Final approval" (a lock), each one
  number more. The Peer check and Back translation cards show their people,
  "{REV}, {TREV}". Each card is spoken "{n}. {name}" ("3. Peer check").
- Nothing is recorded yet, so no card opens: none has a chevron, and a tap
  does nothing. Each status already says when its check comes (LAN-127).
- The main button:

  | Role | Main button | Opens |
  | --- | --- | --- |
  | TRANS, KEPT | "Record" | the recording workspace (06 REC) |
  | TREV, COORD, ADMIN, LADMIN | "Record" | the recording workspace |
  | REV | none | — |
  | VIEW | none | — |

- ✕ in the workspace returns to the record, unchanged.

### PASS-002 P-DRAFT: TRANS's unpublished takes
Roles: TRANS, REV, TREV, COORD, LADMIN, VIEW · Priority: P0 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. Open Luke 14:1-14.
2. Read the "Record" step and the footer.

Expected:
- The "Record" step is lit. Its sub is "Your parts are recorded, not
  published yet." for TRANS, and "Some parts are recorded, not published
  yet." for everyone else.
- The main button:

  | Role | Main button | Opens |
  | --- | --- | --- |
  | TRANS | "Continue recording" | the workspace on TRANS's draft |
  | TREV, COORD, ADMIN, LADMIN, KEPT | "Record" | the workspace, with a draft of their own |
  | REV, VIEW | none | — |

- Nobody but TRANS sees TRANS's takes in their workspace (06 REC holds the
  details).

### PASS-003 P-SUBMITTED: Version 1, Peer check asked of REV
Roles: TRANS, REV, TREV, COORD, LADMIN, KEPT, VIEW · Priority: P0 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. Open Luke 15:11-32.
2. Read the path and the footer. Tap the main button, note where it goes,
   and come back with ✕.

Expected:
- When FIA's study guide for this passage is offered, "Study" shows first,
  as passed ("–"), with the sub "{pattern} guide · {done} of {n} steps". It
  is passed because recording has started.
- "Record" is done, with the sub "Version 1 · Published {when} · asked {REV}"
  ("Published just now" when it is new; it read "Published Just now",
  REC-012), and Version 1's player, with its length, under it (LAN-128).
  There is no "Done" step.
- The team's checks: "Peer check" reads "asked {REV}"; "Back translation"
  sits in its border and reads nothing; "Community check" and "Consultant
  check" (a lock) read nothing, each one number more.
- On the Map the passage's disc counts these same numbers: "2/6" with the
  guide (Study and Record are behind it), "1/5" without one.
- The main button:

  | Role | Main button | Opens |
  | --- | --- | --- |
  | TRANS | "Ask for the back translation" | the ask page (PASS-015) |
  | REV | "Do the peer check" | the review screen, carrying REV's request (07 REV) |
  | TREV, COORD, ADMIN, LADMIN, KEPT | "Do the peer check" | the review screen, without a request |
  | VIEW | none | — |

### PASS-004 P-NEEDS: feedback waiting for TRANS
Roles: TRANS, REV, TREV, COORD, LADMIN, VIEW · Priority: P0 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. Open Luke 14:15-24.
2. Read the path, any amber line, and the footer.

Expected:
- TRANS's path adds two steps after "Record":
  - "Hear the feedback" (lit), with the sub "Peer check · needs changes".
    Inside it are "{REV}" (with "· 0:05" when the voice note's length is
    known on this device) and the quote "Verse 18 is too fast".
  - "Fix it, or keep it and say why", with no sub.
- Everyone else sees no such steps. They see the amber line "Waiting on
  {TRANS} to answer the Peer check feedback.".
- The "Peer check" card reads "needs changes" in amber.
- The main button:

  | Role | Main button | Opens |
  | --- | --- | --- |
  | TRANS | "Hear the feedback" | the review page, answerable (PASS-018) |
  | REV, TREV, COORD, ADMIN, LADMIN, KEPT | none, until TRANS answers | — |
  | VIEW | none | — |

- Fixed (2026-10-12): reviewers were offered "Do the peer review" on a
  version whose Peer Review already said "needs changes", and every role saw
  "Hear the feedback" and "Fix it" on its path. `openCheckFor` (record.ts)
  offers no check while feedback waits on the translator, and the feedback
  steps are only the author's (`pathModel.ts`).

### PASS-005 P-BT: Back translation asked of REV
Roles: TRANS, REV, TREV, COORD, LADMIN, KEPT, VIEW · Priority: P0 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. Open Luke 14:25-35.
2. Read the first two team check cards and the footer.

Expected:
- "Peer check" reads "looks good"; "Back translation" reads "asked {REV}".
- The main button:

  | Role | Main button | Opens |
  | --- | --- | --- |
  | REV | "Back-translate it" | the back translation screen, carrying the request |
  | TREV, COORD, ADMIN, LADMIN, KEPT | "Back-translate it" | the back translation screen |
  | TRANS | none (the next check is already asked for) | — |
  | VIEW | none | — |

### PASS-006 P-CHECK: at the Consultant check checkpoint
Roles: TRANS, REV, TREV, COORD, LADMIN, KEPT, VIEW · Priority: P0 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. Open Luke 15:1-10.
2. Read the team's checks and the footer.

Expected:
- "Peer check", "Back translation" and "Community check" read "looks good".
- "Consultant check" reads "next", with a lock.
- "Final approval" reads "after the consultant check", with a lock.
- The main button:

  | Role | Main button | Opens |
  | --- | --- | --- |
  | TRANS | "Ask for the consultant check" | the ask page |
  | REV, TREV, COORD, ADMIN, LADMIN, KEPT | "Do the consultant check" | the review screen |
  | VIEW | none | — |

- The checkpoint tests are PASS-052 to PASS-057.

### PASS-007 P-ASIDE: Community check set aside
Roles: TRANS, REV, COORD, LADMIN, VIEW · Priority: P0 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. Open Luke 16:1-15.
2. Tap the "Community check" card (on the path).
3. Close the sheet and read the footer.

Expected:
- The "Community check" card reads "set aside".
- Its sheet is titled "Community check", with the sub "This step is done.".
  The check's row reads "Community check", "Set aside: No community meeting
  this month", marked "Set aside", with no buttons. VIEW cannot open the
  sheet.
- The main button is the next check nobody has asked for yet (the Peer
  check, since step 1 is open):
  - TRANS: "Ask for the peer check".
  - REV, TREV, COORD, ADMIN, LADMIN, KEPT: "Do the peer check".
  - VIEW: none.

### PASS-008 P-DONE: every check complete
Roles: TRANS, REV, COORD, LADMIN, VIEW · Priority: P0 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. Open Luke 16:19-31.
2. Read the team's checks and the footer.
3. Tap "Something else?".

Expected:
- Every step reads "looks good" (or "answered").
- No role has a main button.
- "Something else?" offers no "Someone else should do this", "We already
  did this" or "Set the … aside", because nothing is left to do.
- TRANS, COORD and LADMIN are offered "Record a new version". REV and VIEW
  are not.

### PASS-009 The viewer's record is read-only
Roles: VIEW · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. Open P-SUBMITTED, then P-NEEDS, then P-ASIDE.
2. Tap each path step and each team check card.
3. Tap "Something else?", then ✕. Tap "Versions and history".

Expected:
- No main button on any of them.
- The "Record" step holds a player for the latest version ("Play Version 1"),
  so the passage is heard on the passage itself, without Record (LAN-128).
  Everyone who can see the passage has it, once a version is published.
- "Record", once ticked, opens the version page. Steps not done do nothing.
- team check cards do nothing.
- "Something else?" shows only the "What helps here" tile and the offline
  card. It has no "Add a note" tile and no "Say it instead" footer.
- "Versions" has no "New version" button, no "Edit", and no "Your draft".
- Its "History" shows no "Undo" and no "Withdraw".

## The path

### PASS-010 Steps, the team's checks, and what each tap opens
Roles: TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. Open P-SUBMITTED. Tap "Study" (when it shows, PASS-003).
2. Go back and tap "Record" (done).
3. Go back and tap the "Peer check" card.

Expected:
- "Study" opens the study (08 STUDY).
- "Record", once ticked, opens "Version 1" (PASS-064). There is no "Done" step.
- The card opens a sheet titled with the step's checks, "Peer check and back
  translation". An ordinary step has no sub: it is just its checks
  (decision 91).
- On P-NEW, "Record" (not done) opens the workspace.
- On P-NEEDS, "Hear the feedback" and "Fix it, or keep it and say why" both
  open the review page.

## Doing what the main button says

### PASS-011 Record opens the workspace, and the record updates after publishing
Roles: TRANS · Priority: P0 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. Open P-Q1 (Luke 13:10-17). Tap "Record".
2. Record one part and tap "Done" (06 REC does it step by step).
3. On the Done screen, tap "Done, don't ask anyone".

Expected:
- "Record" opens the recording workspace for Luke 13:10-17.
- "Done, don't ask anyone" publishes Version 1 and asks nobody: the toast reads
  "Version 1 published.", and the app returns to the record's path. There
  is no "Version 1 published" page (decision 127).
- The path's "Record" is done ("Version 1 · Published just now").
- My Work no longer lists Luke 13:10-17 for TRANS. COORD's "Waiting on
  others" drops by one.

Resets: P-Q1 now has Version 1.

### PASS-012 Done, then asking: the check's people are picked
Roles: TRANS · Priority: P0 · Platforms: iOS, Android, Web · Run: Auto

Preconditions (in addition to the global ones):
- A second device signed in as REV.

Steps:
1. Open P-DRAFT. Tap "Continue recording", then "Done" (06 REC).
2. Read the Done screen, before anything is published.
3. Tap "Ask the Peer check team".
4. Open "Versions and history" → "History" and tap "Withdraw" on the request
   to the Peer check team. Close with ✕.

Expected:
- The Done screen is titled "Luke 14:1-14", with the sub "Version 1" and ✕
  (06 REC-011).
- "Next check" is followed by a card for each open check of the next step,
  each with its people (decision 91): "Peer check" with "{REV}, {TREV}",
  then "Back translation" with the same. The first is picked; with more
  than one they are radios.
- The footer holds "Ask the Peer check team", then the quiet links "Someone
  else" and "Done, don't ask anyone".
- Tapping the button publishes Version 1 and asks, in one write. The app
  returns to the path and shows "Sent to the Peer check team — anyone on it
  will see it on My Work". The toast has no Undo. The "Peer check" card
  reads "asked the Peer check team".
- "Withdraw" takes back the asking, not the version: it shows "Request
  withdrawn" and the entry reads "withdrawn". Back on the path the card
  reads "next" again, Version 1 stays published, and REV's My Work (after
  Sync now) does not list Luke 14:1-14.
- Changed (2026-10-15, decision 127): the page after publishing (a big
  green ✓, "Version 1 published", its upload line, fixed 2026-10-12 in
  REC-034, and "Next, ask for a check") is gone. Asking happens on Done.
- Changed (2026-10-16, decision 134): no toast offers Undo; History's
  Withdraw takes the request back.

Resets: P-DRAFT is now Version 1, with the Peer check not asked.

### PASS-013 Done, then asking someone else
Roles: TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. Open P-Q2 (Luke 13:18-21). Record a part and tap "Done" (06 REC).
2. On the Done screen, tap "Someone else".

Expected:
- "Someone else" publishes Version 1, then Ask someone opens, titled "Ask
  for Peer check", with the sub "Luke 13:18-21 · Alpha" and ✕ (PASS-037).
- ✕ returns to the record's path, not to the Done screen. There is no
  "Version 1 published" page.

### PASS-014 Done, then send later
Roles: TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. Record a new version of any of TRANS's passages that has an unasked
   next check, and tap "Done".
2. On the Done screen, tap "Done, don't ask anyone".
3. Read the footer.

Expected:
- "Done, don't ask anyone" publishes the version and asks nobody: the toast reads
  "Version {n} published.", and the app returns to the path.
- The main button now reads "Ask for the {check}". Tapping it opens the
  ask page (PASS-015), with the header "Ask for a check" and ✕. No
  "Version {n} published" page shows at any point.

### PASS-015 Ask for the check from the main button
Roles: TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. Open P-SUBMITTED. Tap "Ask for the back translation".
2. Read the page.
3. Tap "Someone else".

Expected:
- The header is "Ask for a check", with the sub "Luke 15:11-32" and ✕.
- Under "Next, ask for a check" the card reads "Back translation" with its
  people, "{REV}, {TREV}" (decision 91).
- The footer is "Ask the Back translation team" (it sends in one tap, as
  PASS-022), then "Someone else" and "Not now".
- "Someone else" opens Ask someone for the Back translation ("Ask for Back
  translation").
- A check with nobody on it reads "Anyone", and the footer reads "Ask for the
  {check}", which opens Ask someone.
- Retired from this test: "Every check is done." and "The next check is
  already asked for." No button opens this page then (the main button and
  Versions offer it only while a check is open), so it cannot be reached.

### PASS-016 Do the check, and the record afterwards
Roles: REV · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. Open P-SUBMITTED. Tap "Do the peer check".
2. Give the verdict "Looks good" (07 REV).
3. Read the record, then open the "Peer check" card.

Expected:
- The review screen opens on the Peer check for Version 1 (its header is the
  passage, its sub "Peer check").
- Afterwards the record is back on top.
- The sheet shows the Peer check marked "Looks good". The Back translation is
  still "Not yet".
- The "Peer check" card reads "looks good", no longer "asked {REV}".
- REV's My Work no longer lists P-SUBMITTED. TRANS's bell gains "Peer
  Review: looks good" (after Sync).

Resets: P-SUBMITTED's Peer check is done.

### PASS-017 Back-translate it, and the record afterwards
Roles: REV, TREV · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. REV: open P-BT. Tap "Back-translate it".
2. Record the back translation and tap "Done" (07 REV).
3. TREV: do the same on a Version 1 whose Peer check looks good and whose
   back translation nobody was asked for.

Expected:
- The back translation screen opens for Version 1, with the sub "Back
  translation · into English".
- "Done" opens its sheet, titled "Back translation", with the sub "Of
  Version 1".
- REV holds no Send to reviewers, so the sheet offers no check to ask for:
  it has no "Next check", and its only button is "Finish the back
  translation". That shows "Back translation published." and returns to the
  record; there is no "Back translation published" page.
- Step 1 is now complete: the "Peer check" and "Back translation" cards
  read "looks good".
- TREV is offered the next check: the sheet's "Next check" holds the
  Community check, with "Ask {target}" (then "Someone else" and "Send
  later") or "Ask for the community check" (then "Done, don't ask anyone").
- Fixed (2026-10-12): the page after publishing showed "Next, ask for a
  check" with the Community Check card to someone who cannot ask. Done now
  lists checks only for someone who can ask.

Resets: P-BT's step 1 is complete.

### PASS-018 Hear the feedback
Roles: TRANS · Priority: P0 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. Open P-NEEDS. Tap "Hear the feedback".
2. Read the page.
3. Play "{REV}'s feedback".

Expected:
- The page has the title "Luke 14:15-24", ✕ and a report flag.
- An amber pill reads "Peer check · needs changes", with REV's avatar and
  name, and "{when} · Version 1".
- The feedback card has the player "{REV}'s feedback" (0:05) and the quote
  "Verse 18 is too fast".
- "Their answers to the questions" can be expanded, when the review answered
  any.
- The link "Hear Version 1, the version they heard" opens Version 1.
- The footer has "Record a fix" (primary) and "Keep it, say why".

### PASS-019 Record a fix
Roles: TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions (in addition to the global ones):
- A second device signed in as REV.

Steps:
1. On P-NEEDS's feedback page, tap "Record a fix".
2. Record a part for Version 2 and tap "Done" (06 REC).
3. Tap "Done, don't ask anyone". Open the "Peer check" card.

Expected:
- The workspace opens on P-NEEDS, tied to REV's review.
- On the Done screen, "What changed" starts from "Revised after the Peer
  check feedback.", so its buttons are enabled. "Next check" is the Peer
  check again, with "Ask the Peer check team": answered feedback keeps the
  check open (decided 2026-10-13, decisions.md 96).
- "Done, don't ask anyone" shows "Version 2 published." and returns to the record.
- On the path, "Hear the feedback" and "Fix it…" are gone.
- In the sheet, the Peer check is marked "Feedback answered".
- "Versions and history" → "History" lists "Revised after Peer Review".
- REV's bell shows "{TRANS} revised Luke 14:15-24" with "The new version
  answers your Peer Review feedback."

Resets: P-NEEDS is at Version 2.

### PASS-020 Keep it, say why, and Undo from History
Roles: TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions (in addition to the global ones):
- A passage with "needs changes" feedback on TRANS's latest version: P-NEEDS
  before PASS-019, or a fresh one made by REV (07 REV).

Steps:
1. Open the feedback page. Tap "Keep it, say why".
2. Read the page. Try to tap "Keep it".
3. Type "The pace is right for our listeners" in "Or type it". Tap "Keep
   it".
4. Open "Versions and history" → "History" and tap "Undo" on "Kept after
   Peer check". Close with ✕.

Expected:
- The page reads "Keep it as it is?" with "Say why. {REV} and the team will
  hear it.", a big "Tap and say why" button, and "Or type it".
- "Keep it" stays disabled until there is a voice note or text.
- The toast reads "Kept · your reason is on the record", with no Undo. The
  app returns to the record. "Hear the feedback" is gone, and the step sheet
  marks Peer Review "Feedback answered".
- History's "Undo" shows "Undone — the feedback is waiting again" (REV-044),
  and "Hear the feedback" is back.
- Android back on the keep page returns to the feedback page, not the
  record.

Changed (2026-10-16, decision 134): no toast offers Undo; History's Undo on the kept entry brings the feedback back.

## The step sheet (a team check on the path)

### PASS-021 What a step offers, per role
Roles: TRANS, REV, TREV, COORD, LADMIN, KEPT, VIEW · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. Open P-SUBMITTED (before PASS-016). Tap the "Peer check" card.
2. Read each check's sub and buttons.

Expected:
- The sheet's title is the step's checks, "Peer check and back
  translation". An ordinary step has no sub (decision 91).
- The Peer check is marked "Asked" in every case. Its sub is "{TRANS} asked
  you" for REV and "Waiting on {REV}" for everyone else.
- The Back translation is marked "Not yet", with the sub "A bilingual speaker
  records it in English — new content, not a verdict · the Consultant check
  reviews it".
- The buttons:

  | Role | Peer check (asked of REV) | Back translation (not asked) |
  | --- | --- | --- |
  | TRANS (author) | "Review it myself", "Already happened", "Set aside" | "Send to the Back translation team" (primary), "Send to someone else", "Back-translate it", "Already happened", "Set aside" |
  | REV | "Review it now" (primary), "Already happened", "Set aside" | "Back-translate it" (primary), "Already happened", "Set aside" |
  | TREV, COORD, ADMIN, LADMIN, KEPT | "Review it now", "Already happened", "Set aside" | "Back-translate it" (primary), "Already happened", "Ask someone", "Set aside" |
  | VIEW | the sheet does not open | — |

- The author is offered their own version's checks after the sending and
  asking buttons: "Review it myself" (or "Back-translate it"), never "Review
  it now" unless they were asked (decision 178). Before decision 178 the
  author was offered neither; from 2026-10-12 to 2026-10-27 that was
  treated as the rule.
- When a check has people (or one person usually does it), its author sees
  "Send to the {check} team" (or the name) as primary, and "Send to someone
  else" beside it, instead of "Ask someone".
- No "Move past this checkpoint…" on an ordinary step.

### PASS-022 Send to the check's people in one tap
Roles: TRANS, REV, TREV · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions (in addition to the global ones):
- P-DRAFT is Version 1, with the Peer check not asked (after PASS-012).
- A second device signed in as REV.

Steps:
1. TRANS: open P-DRAFT. Tap the "Peer check" card.
2. Tap "Send to the Peer check team".
3. REV and TREV: tap Sync now, then open My Work.

Expected:
- The sheet closes. The toast "Sent to the Peer check team — anyone on it
  will see it on My Work" shows, with no Undo.
- The "Peer check" card reads "asked the Peer check team".
- REV and TREV see Luke 14:1-14 on My Work, asked by {TRANS}.
- TRANS's My Work → "Waiting on others" lists it.
- Fixed (2026-10-13): that row names "someone", not the team. It is
  My Work's (NAV-015) and is checked there; REV's and TREV's My Work already
  read "For the Peer check team".

Resets: withdraw the request from History straight away ("Withdraw",
PASS-044), so that PASS-037 finds the Peer check not asked.

Changed (2026-10-16, decision 134): no toast offers Undo; History's Withdraw takes the request back.

### PASS-023 Set a check aside, with a reason, and Undo from History
Roles: TRANS, REV, COORD · Priority: P0 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. Open P-SUBMITTED. Tap the "Back translation" card.
2. On the Back translation, tap "Set aside".
3. Read the sheet. Try to tap "Set aside".
4. Tap "Not needed for this passage". Tap "Set aside".
5. Open "Versions and history" → "History" and tap "Undo" on "Back
   translation set aside". Close with ✕.

Expected:
- The step sheet closes, then the sheet "Set aside Back translation?" opens.
- Its sub reads "The flow suggests this step. Setting it aside is fine — say
  why so the next person understands."
- The quick reasons are "No one available for this right now", "Another
  review already covered this" and "Not needed for this passage". There is
  a voice note button and "Or type the reason".
- The footnote reads "This goes in the passage's record with your name. It
  can be undone later; the record keeps both."
- "Set aside" is disabled until a reason is chosen, typed or said.
- After confirming: the toast "Back translation set aside · reason saved",
  with no Undo. The check is marked "Set aside", with "Set aside: Not needed
  for this passage".
- History's "Undo" shows "Brought back — it's a suggested step again", and
  the check is "Not yet" again.
- History keeps both acts: "Back translation set aside · brought back just
  now".

Changed (2026-10-16, decision 134): no toast offers Undo; History's Undo brings the check back.

### PASS-024 Set aside with only a voice note
Roles: TRANS · Priority: P2 · Platforms: iOS, Android · Run: Device

Steps:
1. As PASS-023 steps 1–3, then record a 3-second voice note in the sheet and
   tap "Set aside".
2. Open "Versions and history" → "History".

Expected:
- "Set aside" becomes enabled once the voice note is recorded.
- The kind's line reads "Set aside: Explained in a voice note."
- The History entry plays the voice note.

Resets: undo it from History.

### PASS-025 Bring back a set-aside step from History
Roles: TRANS, REV, TREV, COORD, LADMIN, VIEW · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. Open P-ASIDE. Tap "Versions and history", then "History".
2. Find "Community Check set aside".
3. Tap "Undo" on it (every role but VIEW).

Expected:
- The entry reads "Community Check set aside", with "{TRANS-or-whoever} ·
  {when} — No community meeting this month".
- TRANS, REV, TREV, COORD and LADMIN see "Undo". VIEW sees none.
- "Undo" shows "Brought back — it's a suggested step again", with no Undo of
  its own.
- On the path, "Community Check" now reads "next" (or "after the …").

Resets: set Community Check aside again with "No community meeting this
month".

## Something else?

### PASS-026 Something else? on a passage nobody has recorded
Roles: TRANS, REV, TREV, COORD, LADMIN, VIEW · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. Open P-NEW. Tap "Something else?".
2. Read the page.

Expected:
- The header is "Something else?", with the sub "Luke 13:1-9 · Record" and
  ✕.
- "Someone else should do this" ("Ask a person on the team") shows for
  TRANS, TREV, COORD, ADMIN, LADMIN and KEPT. Not for REV or VIEW. It names
  nobody outside: a link for someone without the app is only for a check.
- No "We already did this", "Set the … aside" or "Record a new version"
  (nothing is recorded yet).
- Tiles: "Add a note" (everyone but VIEW) and "What helps here" (everyone).
- No offline card: whether the passage comes along offline is the line at
  the top of the passage (PASS-035, decision 166).
- No footnote "Each check on the path has its own options too":
  with nothing recorded, the checks do not open yet (LAN-127).
- The footer "Say it instead", with "A voice note on this passage. Your team
  hears it here.", shows for everyone but VIEW.

### PASS-027 Something else? on a recorded passage
Roles: TRANS, REV, TREV, COORD, LADMIN, KEPT, VIEW · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. Open P-BT. Tap "Something else?".

Expected:
- The sub reads "Luke 14:25-35" (no lit step on a recorded passage's own
  path).
- The options (the current check is the Back translation, already asked of
  REV):

  | Option | TRANS, KEPT | REV | TREV, COORD, ADMIN, LADMIN | VIEW |
  | --- | --- | --- | --- | --- |
  | "Someone else should do this" | no (it is already asked) | no | no (it is already asked) | no |
  | "I'll do this myself" ("Back translation: record it now") | TRANS only (its author, decision 178) | no | no | no |
  | "We already did this" ("Say when and how the back translation happened") | yes | yes | yes | no |
  | "Set the back translation aside" ("Say why. It goes on the record.", the skip mark) | yes | yes | yes | no |
  | "Record a new version" ("Reviews so far stay with the version they heard") | yes | no | yes | no |
  | "Move past a checkpoint" | no | no | COORD and ADMIN only, and only at a checkpoint | no |

- On a check nobody has been asked for, "Someone else should do this" reads
  "{Check}: ask a person, a group, or someone outside by WhatsApp or text",
  for everyone who may ask.
- Fixed (2026-10-12): when the current check was already asked of someone,
  "Someone else should do this" still opened Ask someone, making a second
  request. It is now offered only for a check nobody has been asked for, as
  the step sheet does (`elseChoices`, record.ts).

### PASS-028 Someone else should record it
Roles: COORD, TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. Open an unstarted Luke passage nobody was asked to record (P-S, Luke
   12:35-48). Tap "Something else?".
2. Tap "Someone else should do this".

Expected:
- Ask someone opens, titled "Ask someone to record", with the sub
  "{passage} · Alpha".
- The top card reads "Record it", with "They'll find it on their My Work,
  with the source and the study ready."
- There are no "Someone on the team" / "Someone without the app" chips (to
  record, only a team member can be asked) and no "They'll answer".
- The list holds people who can record in Alpha, without the asker: TRANS,
  TREV, KEPT, ADMIN, COORD and LADMIN, less whoever is asking. REV and VIEW
  are not in it.
- The footer is a disabled "Choose someone".
- Retired from this test: "Ask for a new version" on a recorded passage. No
  button asks someone to record a passage that already has a version.

### PASS-029 We already did this
Roles: TRANS, REV · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. Open P-BT. Tap "Something else?", then "We already did this".
2. Read the header. Tap ✕.

Expected:
- Already happened opens on the Back translation. Its header is the passage,
  its sub "Back translation · already happened", and it has ✕ (PASS-047
  onward).
- ✕ returns to "Something else?", with nothing saved.

### PASS-030 Set a check aside, from Something else?
Roles: TREV · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. Open a Version 1 of TRANS's whose Peer check nobody has asked for. Tap
   "Something else?", then "Set the peer check aside".
2. Choose "No one available for this right now". Tap "Set aside".
3. Tap ✕. Open "Versions and history" → "History" and tap "Undo" on "Peer
   check set aside".

Expected:
- The sheet "Set aside Peer check?" opens, as in PASS-023.
- The toast reads "Peer check set aside · reason saved", with no Undo.
- The page stays on "Something else?", on every platform.
- History's "Undo" shows "Brought back — it's a suggested step again", and
  the Peer check is no longer set aside.

Changed (2026-10-16, decision 134): no toast offers Undo; History's Undo brings the check back.

### PASS-031 Record a new version, or continue
Roles: TRANS · Priority: P2 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. Open P-DONE. Tap "Something else?", then "Record a new version".
2. Record one part, then tap ✕ (the draft is kept; nothing is published).
3. Read "Something else?" again.

Expected:
- The workspace opens on a new draft.
- Back on "Something else?", the option reads "Continue recording".
- On a passage whose feedback is TRANS's to answer (P-NEEDS before PASS-019),
  neither option shows.

Resets: delete the draft (PASS-060).

### PASS-032 Add a note
Roles: TRANS, REV, VIEW · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions (in addition to the global ones):
- A second device signed in as TREV.

Steps:
1. TRANS: open P-SUBMITTED. Tap "Something else?", then "Add a note".
2. Read the sheet. Try "Add note".
3. Type "Watch the names in verse 12" in "Or type it". Tap "Add note".
4. TREV: Sync now, open P-SUBMITTED, and read the path.

Expected:
- The sheet's sub reads "On the whole passage. It follows the passage into
  reviews and later versions." It has "Say it" and "Or type it".
- "Add note" is disabled until there is text or a voice note.
- The toast reads "Note added — it follows this passage", with no Undo.
- TREV's lit "Record" step (if not recorded), or History, shows "{TRANS}'s
  note". In History it is "Note · {anchor}", with a report flag (PASS-066).
  TRANS sees "Undo" on it instead: their own note, which they may take back
  (decisions.md 111). It shows "Undone.".
- REV can add a note. VIEW has no "Add a note" tile.

Changed (2026-10-16, decision 134): no toast offers Undo; History's Undo on your own note takes it back.

### PASS-033 Say it instead
Roles: TRANS · Priority: P2 · Platforms: iOS, Android · Run: Device

Steps:
1. Open P-NEW. Tap "Something else?", then "Say it instead".
2. Record a 4-second voice note. Tap "Add note".

Expected:
- The same note sheet opens, with the sub "Say what's going on. It stays on
  this passage, where your team hears it."
- The toast reads "Note added — it follows this passage". The note plays
  back on another device.

### PASS-034 What helps here (the passage's reference)
Roles: TRANS, VIEW, COORD, LADMIN · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. Open P-SUBMITTED. Tap "Something else?", then "What helps here".
2. Read the page.
3. COORD and LADMIN: on a study guide, tap "Hide here", then "Show here" on
   the same card.

Expected:
- The header is "What helps here", with the sub "Alpha" and Back. There is no
  tab bar on a phone.
- At the top the passage is one tap away: "{passage} · {Bible}" (Luke
  15:11-32 · BSB), which opens its text with key words and notes marked.
- Each help is a card: its name, its steps and language and where it comes
  from, and what it says on this passage (a guide's first step, a note's
  first words, the key words), above Show here / Hide here. The Bibles come
  last. With nothing recommended or placed here, translators get the study
  from the organization's library ("From your organization's library"). With
  nothing at all the page says "Nothing helps on this passage yet."
- TRANS and VIEW see the cards only, with no "Hide here", "Show here" or
  "Add a help".
- COORD and LADMIN (Reference material) get "Show here" / "Hide here" on each
  card; "Hide here" shows "{name} is hidden on this passage.", with no Undo.
  The card stays on their page, its line reading "Hidden here", and "Show
  here" restores the link ("{name} shows on this passage again."). They also
  get "Add a help" (a note for translators first, then the library; 08 STUDY
  covers adding). The automated test checks "Hide here" only when a card is
  offered.
- Back returns to "Something else?".
- Updated (2026-10-13): main's "Decide about a passage with its text open"
  (0a6934c, demo ADR-042, design principles 12 and 13): the page was titled
  "Reference" and listed groups ("Bibles · {n}") with an "Add" footer.
- Changed (2026-10-16, decision 134): no toast offers Undo; "Show here" on
  the same card brings a hidden help back.

### PASS-035 Keep a passage on this device
Roles: TRANS, VIEW · Priority: P1 · Platforms: iOS, Android · Run: Auto

Steps:
1. Open P-S (Luke 12:35-48: nobody asked for it or worked on it). Read the
   line at the top of the passage.
2. Tap it. Wait for the download.
3. Tap it again.
4. Open P-NEW (asked of TRANS) and tap its line.

Expected:
- At first the line reads "Download for offline", with an outline download
  button (decision 166). "Something else?" has no offline card.
- Tapping shows "Kept on this device. It downloads while you are
  connected." There is no Undo. The line shows "Downloading for offline ·
  {here} of {total} files" with an arrow wave, then a green "On this device".
- Tapping the green line (kept by choice) shows "No longer kept. Its audio
  may be removed to make room." and the line goes back to "Download for
  offline".
- On P-NEW the line is "On this device"; tapping it says "Kept because you
  were asked to work on it." and keeps it (only a chosen keep can be
  stopped).
- P-DONE is not a "not kept" passage for TRANS: TRANS recorded it, so
  tapping its line says "Kept because you've worked on it.".
- Web: there is no line (WEB-029).

### PASS-036 Offline indicators on the record
Roles: TRANS · Priority: P1 · Platforms: iOS, Android · Run: Auto

Steps:
1. Turn the network off.
2. Open P-S (not kept), then P-NEW (kept).
3. Read the top of each record, then "Something else?".

Expected:
- Decision 61: each passage says, without scrolling, whether it is on this
  device.
- P-S's line reads "Download for offline", offline too; P-NEW's reads "On
  this device" (decision 166).
- The record opens and its text, status and history show while offline.
- Just under the header, the record says "On this device" /
  "Downloading for offline · {here} of {total} files" / "Download for offline"
  (decision 166: the line is the passage's download button).
- Fixed (2026-10-12): the one-line indicator (`PassageOfflineLine` in
  `offline.tsx`) was imported by `passage.tsx` but never drawn; it now shows
  under the header on the path.

## Ask someone

### PASS-037 Ask someone for a check: who is listed first
Roles: TRANS · Priority: P0 · Platforms: iOS, Android, Web · Run: Auto

Preconditions (in addition to the global ones):
- P-DRAFT is Version 1, with the Peer check not asked (after PASS-012).

Steps:
1. Open P-DRAFT. Tap the "Peer check" card, then "Send to someone else".
2. Read the page top to bottom.

Expected:
- The title is "Ask for Peer check", with the sub "Luke 14:1-14 · Alpha" and
  ✕. There is no tab bar.
- The top card shows the check's icon, name and description.
- Under "Who" are the chips "Someone on the team" (on) and "Someone without
  the app".
- The check's team comes first (decision 91): "The Peer check team", with
  its people "{REV}, {TREV}". It is picked.
- Then the check's people one by one: REV ("Reviewer") and TREV
  ("Translator-Reviewer").
- Then "Everyone else" who holds Review in Alpha, sorted by name: ADMIN
  ("Organization Admin"), COORD ("Coordinator"), KEPT ("Translator") and
  LADMIN ("Language Lead").
- TRANS (the asker) and VIEW (no Review) are not listed.
- The rows are single-choice radios.
- "They'll answer" lists the questions the check already asks, and takes
  more.
- The footer reads "Ask the Peer check team".

### PASS-038 Ask a person, with directions and a question, and no due date
Roles: TRANS, TREV · Priority: P0 · Platforms: iOS, Android, Web · Run: Auto

Preconditions (in addition to the global ones):
- On Ask for Peer check for P-DRAFT, as PASS-037 leaves it.
- A second device signed in as TREV.

Steps:
1. Tap TREV's row.
2. Under "Directions · optional", type "Listen for the parable's ending" in
   "Or type them".
3. Under "They'll answer", type "Is the host's anger clear?" in "Ask
   something specific". Tap "Add question".
4. Check that there is no "By when" section and no date field.
5. Tap "Ask {TREV first name}".
6. TREV: Sync now, then open My Work.

Expected:
- The footer changes to "Ask {first name}" once TREV is picked.
- The question shows under "They'll answer", after the check's own
  questions, with "Yes/No" and ✕ ("Remove question").
- There is no "By when · optional", no date chip, no date field and no
  "Due {day}" line (decision 126).
- After sending, the toast reads "{TREV} will see it on their My Work", with
  no Undo. The app returns to P-DRAFT's record.
- The "Peer check" card reads "asked {TREV}".
- History shows "Asked {TREV} for Peer Review", "You · {when} — open", with
  "Withdraw": the way to take the request back.
- TREV's My Work lists "Luke 14:1-14", "… asked by {TRANS}". In
  the review the directions and the question appear (07 REV).

Changed (2026-10-16, decision 134): no toast offers Undo; History's Withdraw takes the request back.

### PASS-039 Ask someone to record, then withdraw it
Roles: COORD, LADMIN · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. Open an unstarted Luke passage nobody was asked to record. Tap "Something
   else?", then "Someone else should do this".
2. Pick KEPT ("Kept Person"). Tap "Ask Kept".
3. Open "Versions and history" → "History" and tap "Withdraw" on "Asked Kept
   Person to record". Close with ✕.

Expected:
- The toast reads "Kept Person will see it on their My Work", with no Undo.
  The app returns to the record's path, where "Record" reads "You asked Kept
  Person. Tell it…".
- "Withdraw" shows "Request withdrawn", and History shows the request as
  withdrawn. Back on the path the Record step has lost the "asked" line.
- LADMIN can do the same in Alpha (Assign work, Send to reviewers).
- Fixed (2026-10-12): asking from "Something else?" came back to "Something
  else?", not the path (`passage_record` now takes an `asked` param).
- Changed (2026-10-16, decision 134): no toast offers Undo; History's
  Withdraw takes the request back.

### PASS-040 Typing a due date (retired)
Removed with due dates (decision 126). The number is not reused.

### PASS-041 Your own questions
Roles: TRANS · Priority: P2 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. On Ask someone for any check, check that "Add question" is disabled with
   an empty field.
2. Tap "Answer: Yes/No" three times.
3. Add two questions, then tap ✕ on the first.

Expected:
- "Add question" is disabled until the field has text.
- The answer type cycles "Answer: Yes/No" → "Answer: Text" → "Answer: 1–5" →
  "Answer: Yes/No".
- ✕ removes only that question.

### PASS-042 Ask someone without the app
Roles: TRANS, and someone with no account · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions (in addition to the global ones):
- A Luke passage whose Version 1 TRANS published and the server has.

Steps:
1. Open the "Peer check" card and tap "Send to someone else". Tap "Someone
   without the app".
2. Under "Message · optional", type "Thank you for helping us".
3. Tap "Make a link", then "Share the link".
4. In another browser, with no account, open the link. Tap play, then
   "Good", type "Pastor Garang" and tap "Send".
5. TRANS: open the passage again.

Expected:
- Nothing has to be filled in first, and nothing asks for a phone number.
  "More options" reads "Counts toward the step · 14 days".
- After "Make a link", a card "Link ready" shows the whole message: "Hi there
  — could you listen to {passage} in Alpha and tell us what you
  understood?", the typed words, and the link. The footer reads "Share the
  link" (the share sheet; a browser copies the message).
- The link's page plays the version and thanks the person after "Send".
- The Peer check is done, under the name "Pastor Garang".
- Offline, "Make a link" says "You're offline. Connect to the internet to
  make a link." While the version's sound is not on the server yet, it says
  "This recording has not reached the server yet. …".

Changed (2026-12-26, LAN-112): the page asked for a name and a phone number
and only saved a request; now it makes a review link.

### PASS-074 A link for a back translation is feedback only
Roles: TRANS · Priority: P2 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. On P-DRAFT, open the "Back translation" card and tap "Send to someone
   else" (or "Ask someone"). Tap "Someone without the app".
2. Open "More options". Type "Pastor Garang" in "Who it is for · optional"
   and tap "30 days". Tap "Make a link".
3. Tap "7 days".

Expected:
- The page reads "Answers from this link are feedback. They do not finish
  this step.", and "More options" has no "Counts toward the step". The same
  holds at the check that hears the back translation, at a check that must
  pass, and at a step closed to links.
- After "7 days" the link is gone and "Make a link" is back: a link keeps
  the choices it was made with.

### PASS-075 Close a review link that went to the wrong people
Roles: TRANS, and someone with no account · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions (in addition to the global ones):
- A Luke passage whose Version 1 TRANS published and the server has.

Steps:
1. As in PASS-042, reach "Someone without the app". Open "More options",
   type "Kijiji group" in "Who it is for · optional" and tap "Make a link".
2. In another browser, with no account, open the link.
3. TRANS: under "Open links", tap "Close link", then "Close link" again.
4. In the other browser, load the page again.

Expected:
- Before step 1's link there is no "Open links". After it, one row reads
  "Kijiji group", with the check, the version and the day it closes.
- Step 3 asks "Close this link?" first. Then "Link closed." shows, the row
  and the "Link ready" card are gone, and "Make a link" is back.
- Step 4: "This link does not work", with nothing to play.
- Whoever gives out work in the language sees everyone's open links on the
  passage; anyone else, only their own (unit test).
- With no connection, the list says that it could not get the links and
  offers "Try again"; a link that could not be closed stays listed.

Added (2026-12-27, LAN-687).

Resets: none (a spare passage).

### PASS-043 Who may ask
Roles: TRANS, REV, TREV, COORD, LADMIN, KEPT, VIEW · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto (model)

Steps:
1. Open P-BT and P-NEW. Look for every way to ask: the main button, the step
   sheet ("Ask someone", "Send to …"), and "Someone else should do this".

Expected:
- TRANS, TREV, COORD, ADMIN, LADMIN and KEPT are offered a way to ask.
- REV and VIEW are offered none.
- None of them sees "You don't have permission to open that." (G10.6).

### PASS-044 Withdraw a request from History
Roles: TRANS, TREV, COORD, LADMIN · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions (in addition to the global ones):
- An open request made by TRANS to Pastor Garang, by name and number (older
  builds made these; the test makes one through the server), and COORD's
  open request to record P-Q4.

Steps:
1. TRANS: open the passage with TRANS's request. Tap "Versions and history"
   → "History".
2. Tap "Withdraw" on TRANS's request.
3. TRANS, then TREV: open P-Q4's History.
4. COORD, then LADMIN: open P-Q4's History. LADMIN taps "Withdraw" on
   COORD's request.

Expected:
- TRANS sees "Withdraw" on its own request. Tapping it shows "Request
  withdrawn", with no Undo, and the entry is marked withdrawn.
- On P-Q4, TRANS and TREV see no "Withdraw" on COORD's request (not theirs,
  and no Assign work).
- COORD and LADMIN (Assign work) can withdraw anyone's request. P-Q4 leaves
  TRANS's My Work after Sync.
- Request rows that carry directions show a report flag instead of
  "Withdraw", for someone who cannot withdraw them.

Resets: P-Q4's record request is withdrawn. Ask TRANS again if the fixture
must hold.

## Already happened

### PASS-047 A check that happened outside the app: Looks good
Roles: TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions (in addition to the global ones):
- P-DRAFT is Version 1 with Peer Review asked of TREV (PASS-038).

Steps:
1. Open P-DRAFT's first team check card. On Peer Review, tap "Already
   happened".
2. Read the first stage. In "Who reviewed it?", type "Peter Lual".
3. Tap "Next: questions" (or "Next: decide"), answer or skip each question,
   then tap "Looks good".

Expected:
- The header is "Luke 14:1-14", with the sub "Peer Review · already
  happened" and ✕.
- The stages read "Listen", "Questions" (when the kind has questions) and
  "Decide".
- The intro reads "For a Peer Review that happened outside the app — in
  person, on a call, at church. It goes on the record credited to whoever
  gave it."
- The player is titled "Version 1 · recorded by you".
- The verdict question is "Is it accurate and natural?". "Looks good" and
  "Needs changes" are disabled while a required question is open, with
  "{n} required question(s) left — answer, or say why not".
- Saving shows "Peer Review added to the record", with no Undo. The app
  returns to the record. Whoever logged a check may take it back with "Undo"
  on it in History, under their check in the step sheet, or on the review's
  page (decisions.md 111).
- Peer Review is marked "Looks good". TREV's request is done, and P-DRAFT
  leaves TREV's My Work after Sync.

Changed (2026-10-16, decision 134): no toast offers Undo; History's Undo on the logged review takes it back.

### PASS-048 A check that happened outside the app: Needs changes
Roles: REV · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. Open P-DRAFT. Tap the "Community Check" card (on the path), then
   "Already happened".
2. Set "How many listened?" to 12.
3. Go to "Decide". Tap "Needs changes".
4. Try "Send feedback". Then type "Listeners asked who the host was" in "Or
   type what people understood and asked about". Tap "Send feedback".

Expected:
- Community Check has "How many listened?" with a counter, instead of a
  person's name.
- "Needs changes" opens "What should change?", with "Say what they said.
  {TRANS} will hear it."
- "Send feedback" is disabled until something is said or typed.
- Saving shows "Community Check added to the record". The Community Check
  card reads "needs changes".
- TRANS's My Work gains "Feedback to hear", and the bell gains "Feedback on
  Luke 14:1-14".

### PASS-049 Add details: where and which version, on this passage only
Roles: TRANS · Priority: P2 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. On Already happened for a Peer Review, tap "Add details".
2. Type "Bor church, after service" in "Where".
3. Finish with "Looks good".

Expected:
- The sheet offers "Where — e.g. Bor church, after service", "Which version
  was played" (chips, only with more than one version) and "Evidence ·
  optional". It has no "Also covered in this session": a review goes on the
  one passage it is about, and another passage the session covered gets its
  own review there (decision 128).
- The toast reads "Peer Review added to the record".
- The passage's History shows the review, with the place.

### PASS-050 A back translation that happened outside the app
Roles: REV · Priority: P2 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. Open P-SUBMITTED's first team check card. On Back Translation, tap
   "Already happened".
2. Go to the "Record it" stage. Try "Done".
3. Record one part (G8). Tap "Done".

Expected:
- The stages end in "Record it", not "Decide". The heading reads "Record
  the {what}", with "It's what gets checked next, so it's the one thing this
  entry needs."
- "Done" is disabled until there is at least one part. Each part shows
  "Part {n}" and "Remove part {n}".
- "Done" shows "Back Translation added to the record". Back Translation is
  marked done on the record.
- Changed (2026-10-15, decision 127): the button read "Save to the record".

## Checkpoints

### PASS-052 A checkpoint is a hard stop
Roles: TRANS, REV, TREV, KEPT · Priority: P0 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. Open P-CHECK. Tap "Final approval" (on the path).
2. Close it. Tap "Consultant check".
3. Tap "Something else?".

Expected:
- "Final approval" reads "after the consultant check", with a lock.
- Its sheet's sub reads "Waits for the Consultant check checkpoint.". The
  Final approval is marked "Waits for checkpoint", reads "Starts after the
  Consultant check checkpoint" and has no buttons.
- "Consultant check"'s sheet's sub reads "Checkpoint — later steps wait for
  this one.". It has no "Set aside" button and no "Move past this
  checkpoint…".
- "Something else?" has no "Move past a checkpoint".
- Main buttons as PASS-006.

### PASS-053 A check logged afterwards never clears a checkpoint
Roles: TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. Open P-CHECK. Tap "Consultant check", then "Already happened".
2. Give the verdict "Looks good".
3. Read the team's checks, then open "Consultant check".

Expected:
- "Consultant Check added to the record" shows.
- "Consultant check" still reads "next", and "Final approval" "after the
  consultant check", with a lock.
- The Consultant check is not done: its sheet still offers its buttons, and
  TRANS's main button is still "Ask for the consultant check". Only approval
  given in the app clears a checkpoint (decision 72; core `derivePassage`).
- A reviewer's "Looks good" given in the app (07 REV) does clear it.
- Fixed (2026-10-12): the "Consultant check" read "looks good" and the
  sheet offered nothing after a logged check (`kindCleared`, record.ts).

Resets: P-CHECK has a logged Consultant check review.

### PASS-054 Move past a checkpoint, with a reason
Roles: COORD, ADMIN · Priority: P0 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. Open P-CHECK. Tap "Something else?" and read it, then ✕.
2. Tap "Consultant check". Tap "Move past this checkpoint…".
3. Read the sheet. Try "Move past checkpoint".
4. Tap "Consultant visit is months away; church needs it now". Tap "Move past
   checkpoint".
5. Read the record. Tap "Consultant check", then "Final approval".

Expected:
- "Move past a checkpoint" is offered on "Something else?" while the
  checkpoint is locked, with "Consultant check is a must-pass step. Say why,
  and it's on the record".
- The button is red. It opens the red sheet "Move past the checkpoint?",
  with "Checkpoints are the flow's hard stops. Your reason is recorded with
  your name, and anyone can see it on the record."
- The quick reasons are "Consultant visit is months away; church needs it
  now" and "Checked informally — will record it later". There is a voice
  note and a typed reason.
- "Move past checkpoint" is disabled until there is a reason.
- The toast reads "Moved past the checkpoint · reason saved", with no Undo.
  History's "Undo" takes it back (PASS-056).
- The team's checks read "Consultant check" "moved past · {reason}", in an
  amber tile with a flag (not a pass's green tick), and "Final approval"
  "next". A check set aside is a grey tile with the skip mark (UI audit,
  finding 86).
- "Consultant check"'s sheet's sub reads "Checkpoint moved past, with a
  reason — later steps can go ahead. Undo it from History."
- "Final approval"'s sheet is no longer locked, and offers its buttons.
- TRANS's main button on P-CHECK becomes "Ask for the final approval".
- History shows "Moved past a checkpoint" with the reason and COORD's name.
- Fixed (2026-10-12): the team's checks never showed "moved past"
  (`pathModel.ts` `teamSteps` now reads the override).
- Changed (2026-10-16, decision 134): no toast offers Undo; History's Undo
  brings the checkpoint back.

### PASS-055 A language lead may not move past a checkpoint
Roles: LADMIN · Priority: P0 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. Open P-CHECK. Tap "Consultant check".
2. Tap "Something else?".

Expected:
- The sheet offers "Review it now", "Already happened" and "Ask someone". It
  has no "Move past this checkpoint…" and no "Set aside".
- "Something else?" has no "Move past a checkpoint".
- Final approval stays locked.
- Its main button is "Do the consultant check" (LADMIN holds Review).

### PASS-056 Undo moving past a checkpoint
Roles: COORD, TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. Right after PASS-054, open "Versions and history" → "History".
2. On "Moved past a checkpoint", tap "Undo".
3. TRANS: open the history of a checkpoint COORD has moved past again.

Expected:
- "Undo" shows "The checkpoint is back — later steps wait for it again".
- Final approval is locked again.
- The entry now reads "… · brought back {when}". The record keeps both acts.
- TRANS sees no "Undo" on "Moved past a checkpoint", and the server
  refuses TRANS's undo ("may not emit v1.DepartureUndone"). Decided
  (2026-10-13, decisions.md 97): taking back an override needs Override
  checkpoints, as making one does. Undoing a set-aside does not.

### PASS-057 No setting aside at a checkpoint
Roles: TRANS · Priority: P2 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. Open P-CHECK. Tap "Something else?".

Expected:
- "Set the consultant check aside" is not offered at a checkpoint. The step
  sheet hides "Set aside" there, and only an override moves past one.
- Changed (UI audit, finding 88): this option was called "Not now", the
  same words and clock as the Ask page's button that only closes it; it is
  named for what it does, with the skip mark set-aside checks wear.
- Fixed (2026-10-12): "Something else?" offered "Not now" ("Set the
  consultant check aside. Say why") at a checkpoint (`elseChoices`,
  record.ts).

## Versions and history

### PASS-058 The Versions page, per role
Roles: TRANS, REV, COORD, VIEW · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. Open P-NEEDS. Tap "Versions and history".
2. Read the page. Tap Version 1.

Expected:
- The header is "Versions", with the sub "Luke 14:15-24" and ✕.
- TRANS, with no draft: no drafts section, and the footer "New version"
  (the line "No drafts. Edit a version below, or start a new one." went in
  decision 124).
- "Published" lists the versions newest first. The latest has the badge
  "Latest". Each shows "{name} · {when}", its length, and a summary of its
  reviews. Each has "Edit" for anyone who can record.
- Each version TRANS published has "Ask for review" (PASS-070), beside
  "Edit" and its trash (amended 2026-12-02,
  docs/decisions/2026-12-02-ask-for-review-on-any-version.md; it was
  "Ask for the {check}" on the latest only).
- REV and VIEW: no "New version" and no "Edit".
- COORD: "New version" and "Edit".
- Tapping a version opens it (PASS-064). "Edit" opens the workspace started
  from that version (06 REC).

### PASS-059 Several drafts of one passage
Roles: TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions (in addition to the global ones):
- On P-DONE, TRANS has started two drafts. Use "New version" twice, record a
  part in each, and close with ✕ (06 REC). Do the same on an unstarted
  passage for step 5.

Steps:
1. Open P-DONE. Tap "Something else?", then "Continue recording".
2. Read the page.
3. Tap "Draft 2" itself, then ✕.
4. On the unstarted passage with two drafts, tap the main button, then ✕,
   then the path's "Record" step.

Expected:
- With several drafts, "Continue recording" opens a page titled "Which
  draft?" to pick one, not the workspace. That is the main button where
  Record is lit, the "Record" step, and the "Something else?" option on a
  finished passage (P-DONE). Its big button is "Continue Draft 2" (the
  newest), a tap on a draft opens it, and "New version" is a quiet link
  under the button. Opened from "Versions and history", the page is
  "Versions" with "New version" as its button, as before (UI audit,
  finding 89).
- The page shows "Your drafts", with "Draft 1" and "Draft 2" in the order
  started. Each has a play button, "{n} parts · {m:ss} · from Version {n}"
  (or without "from"), "Saved {when}", "Edit", "Done" and a trash
  button.
- "Done" is disabled on a draft whose parts are the same as the latest
  version. Otherwise it opens that draft's Done screen (06 REC-011).
- "Edit", or a tap on the draft while picking, opens the workspace on that
  draft, named "Draft 2".
- Fixed (2026-10-12): the path's "Record" step skipped the picker and opened
  the workspace on the latest draft (`passage.tsx` `onStep`). (On P-DONE the
  done "Record" step opens the version, as it should.)

Resets: delete the unstarted passage's drafts.

### PASS-060 Delete a draft, asked first
Roles: TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. On P-DONE's Versions page (PASS-059), tap the trash on "Draft 1".
2. Tap "Cancel".
3. Tap the trash again, then "Delete Draft 1" in the sheet.

Expected:
- The trash is spoken "Delete Draft 1". Tapping it opens the sheet
  "Delete Draft 1?" with what it holds, "Delete Draft 1" and "Cancel".
- "Cancel" keeps both drafts.
- Step 3 shows "Draft 1 deleted." with no Undo, and the draft goes away.
  "Draft 2" is now the only draft, named "Draft".
- Only TRANS's own drafts have a trash button.

Changed (2026-10-16, decision 124): a whole draft, a whole version or every
part asks first instead of offering Undo.

Resets: delete both drafts.

### PASS-061 Reviews by version
Roles: TRANS · Priority: P2 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. On P-NEEDS's Versions page (two versions), expand "Reviews by version".
2. Tap a version label, then a cell.

Expected:
- The summary reads "{n} reviews across 2 versions" (or "No reviews yet · {n}
  versions").
- A grid has rows "v2" and "v1" with when, and a column per kind.
- A cell shows the latest review's mark ("Looks good", "Needs changes" or
  "Feedback answered"), with a count badge when there are several. It is
  spoken "{check} from {who}" ("Peer check from {REV}") or "{check} from
  {who} (latest of {n})".
- In the newest row, kinds set aside or asked show their mark.
- The legend lists "Looks good", "Needs changes", "Feedback answered",
  "Asked", "Set aside" and "{check} recorded" ("Back translation recorded").
- A version opens its page. A cell opens that review.

### PASS-062 History
Roles: TRANS · Priority: P2 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. Open P-ASIDE's Versions page and expand "History".
2. Tap a version entry, then a review entry.

Expected:
- The summary reads "{n} entries since {when}" (or "{n} entries · just
  now"). 20 entries show, then "Show 20 more · {left} left".
- The entries include "Version 1 published", "Asked {who} for {kind}" (with
  open, done or withdrawn), "{Kind} · looks good" and "Community Check
  set aside".
- Each sub reads "{who} · {when} — {detail}".
- A version entry opens the version. A review entry opens the review.
- History still names checks by the library's kind names ("Community Check",
  "Peer Review"), as does Already happened.
  Decision 91 makes "check" and `checkName` the one word on every screen, so
  these should become "Community check". Left for a change that also moves
  07 REV's screens (`passage/recordTextModel.ts` `kindName`, `screens/review.tsx`).

### PASS-063 The study, from Versions
Roles: TRANS · Priority: P2 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. Open P-SUBMITTED's Versions page.
2. Expand "{pattern} study". Tap a step row, then go back and tap "Open the
   study".

Expected:
- The disclosure's summary is the study's progress, or "Not started".
- A step row opens that study step. "Open the study" opens the study guide
  (08 STUDY).
- Passages with no study guide show no study disclosure.

## The version and review pages

### PASS-064 A version
Roles: TRANS, TREV · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. Open P-NEEDS (Version 2, after PASS-019). Tap "Record" on the path.
2. Read the page. Tap "Reviews of this version", then "Key terms".
3. Tap the passage name in the crumbs (wide), or Back (phone).

Expected:
- The title is "Version 2", with crumbs "Luke 14:15-24" › "Version 2" and the
  sub "{TRANS} · {when}". There is no tab bar on a phone.
- The card is labelled "What changed". It shows the change note, or "No note
  on what changed.", and "In response to the Peer check from {REV}". The
  link opens that review. On Version 1, the card is labelled "Note" and
  reads "First recording."
- "Recording": "Version 2" with "{n} parts · {m:ss}", then "Part {n}" rows
  and the sources-used line.
- "Details": "Key terms" ("{n} terms tied · …"), "Reviews of this version"
  (or "No reviews of this version yet.") and "Notes".
- The crumb (wide windows; crumbs are not drawn on a phone) or Back returns
  to the record.
- The report flag: TREV sees it, TRANS (the author) does not (PASS-066).

### PASS-065 A review that is not yours to answer
Roles: COORD, VIEW · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. Open P-NEEDS's Versions page. Expand "Reviews by version" and tap the
   Peer check cell on v1.
2. Read the page.
3. Repeat on P-CHECK's Back translation (made by REV).

Expected:
- The title is "Peer check" (decision 91), with crumbs and the sub {when}.
- The outcome band reads "Needs changes", with "{REV} · in the app".
- Badges show the place and "Asked by {name}" where known. "Reviewed
  Version 1" opens Version 1.
- The "Feedback" card holds the voice note and "Verse 18 is too fast".
  "Answers to the questions" shows "{n} answers · {n} left unanswered",
  each with its source, when there are any.
- After PASS-019, the response card reads "{TRANS} revised it", with "Open
  Version 2".
- There is no "Record a fix" or "Keep it, say why" for COORD or VIEW.
- For the Back translation: "New content made from the version, not a
  verdict on it. The Consultant check compares it with the source.", a player, "Made
  from Version 1", and "Note from the back translator".

### PASS-066 Report flags on other people's work only
Roles: TRANS, REV, VIEW · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. TRANS: open P-NEEDS's Version 1, then REV's review of it.
2. REV: open the same two pages.
3. TRANS: open History on P-SUBMITTED and find a note by someone else.
4. Tap a flag.

Expected:
- TRANS sees no flag on Version 1 (TRANS's own), and a flag on REV's review.
- REV sees a flag on Version 1, and none on REV's own review.
- Notes by others in History carry a flag. TRANS's own notes do not.
- A request row with directions, by someone else, carries a flag.
- The flag opens "Report or block", with "Report this version" (or review,
  note, request), "Report {name}" and "Block {name}" (13 MOD).
- VIEW sees the flags too. "Remove from the record" shows only for
  moderators (ADMIN, COORD, LADMIN).

### PASS-067 A passage that is missing or still loading
Roles: TRANS · Priority: P2 · Platforms: iOS, Android, Web · Run: Manual

Steps:
1. Fresh install. Sign in and open a passage from "Opened lately" before
   Alpha has finished loading (slow network, 12 SYNC).
2. Open a passage of another language from the Inbox while Alpha is open.

Expected:
- While the language loads: "Loading the language…".
- "This passage isn't in this language." shows only when it truly is not.
  It may flash while another language's stream opens. Note any flash longer
  than a second.

## Working offline on the record

### PASS-068 Asking, setting aside and noting offline
Roles: TRANS · Priority: P1 · Platforms: iOS, Android · Run: Auto

Steps:
1. Turn the network off. My Work's chip reads "Offline".
2. Open P-SUBMITTED. Set Back Translation aside with a reason.
3. Add a note.
4. Ask TREV for something on another passage.
5. Read My Work's chip. Turn the network on and wait 30 seconds.

Expected:
- Each act shows its usual toast at once, with no Undo. None of them waits
  for the network.
- The record shows each change straight away.
- My Work's sync icon reads "Offline, {n} passages waiting to upload".
- Online, the chip goes away. A second device sees every change (G10.3,
  G10.4).
- Sync and offline shows no "Refused by the server" (G10.2).

Resets: undo the set aside, and withdraw the request, from History.

Changed (2026-10-16, decision 134): no toast offers Undo; History's Undo and Withdraw take each act back.

### PASS-069 An admin deletes a version someone else published
Roles: ADMIN · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. TRANS publishes Version 1 of a spare passage.
2. As ADMIN, open that passage's Versions page.
3. Tap the trash on "Version 1", then "Delete Version 1" in the sheet.

Expected:
- ADMIN sees the trash "Delete Version 1" on TRANS's version. Tapping it
  opens the sheet "Delete Version 1?", as for the person who published it.
- Step 3 shows "Version 1 deleted.", and the passage is no longer recorded:
  it shows as not started.
- The deleted version stays in History, with who deleted it.
- COORD, TRANS's fellow translators and reviewers see no trash on a version
  they did not publish (held at the model layer:
  `apps/mobile/test/versionsModel.test.ts`, core `deletedVersions.test.ts`).

Added (2026-11-13, decision 124 amended): an admin clears work that should
not count, such as v2 work whose audio was lost.

Resets: none (a spare passage).

### PASS-076 A recording has one length
Roles: TRANS, and someone with no account · Priority: P2 · Platforms: iOS, Android, Web · Run: Auto

Preconditions (in addition to the global ones):
- A Luke passage with a version of three parts of 8.6 seconds each, by
  TRANS.

Steps:
1. Open the passage, then "Versions and history".
2. Open the version, and play it.
3. Web: make a review link (PASS-042) and open it in another browser.

Expected:
- Step 1: the version's card says "3 parts · 0:27".
- Step 2: each part's row says "0:09", the line over the player "3 parts ·
  0:27", and the end of the player's bar "0:27", before and while it plays.
- Step 3: the page says "0:00 / 0:27".

Added (2027-01-01, LAN-675).

Resets: none (web: a spare passage; phones: P-NEEDS, which no other phone
flow uses).

### PASS-070 Ask for review on an older version
Roles: TRANS, TREV · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. TRANS publishes Version 1 and Version 2 of a spare passage.
2. As TRANS, open its Versions page. Tap "Ask for review" on Version 1.
3. Tap "Back translation", then "Peer check". Tap the main button.
4. As TREV, open the passage. Tap "Do the peer check".

Expected:
- Each version has "Ask for review", "Edit" and its trash.
- Step 2 opens "Ask for review": Version 1 at the top to play, then every
  check of the flow. The check Version 1 needs next (Peer check) is picked.
  A check behind a checkpoint Version 1 has not cleared is shown locked.
- Step 3: the main button follows the check picked. Sending asks the Peer
  check about Version 1 (a `v2.RequestMade` with its `takeId`).
- Step 4: the Peer check row says "Version 1 · asked …", and the check
  plays Version 1, not the latest.

Added (2026-12-02): docs/decisions/2026-12-02-ask-for-review-on-any-version.md.

Resets: none (a spare passage).

### PASS-071 A new version can go to a check an earlier version passed
Roles: TRANS, REV · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. TRANS publishes Version 1 of a spare passage. REV says its Peer check
   looks good.
2. As TRANS, open its Versions page. Tap "Edit", record one part, tap Done.
3. Tap "Peer check". Say what changed. Tap the main button.

Expected:
- Step 2: "Next check" lists "Peer check" (with "checked version 1: looks
  good") and "Back translation". Back translation, the check the passage
  waits for, is picked: edits after review never force re-review.
- Step 3: the main button says "Ask the Peer check team again", and sending
  asks the Peer check. The passage has Versions 1 and 2.

Added (2026-12-11): docs/decisions/2026-12-11-a-new-version-may-go-to-any-check-again.md.

Resets: none (a spare passage).

### PASS-072 Ask someone to record from the Record step
Roles: COORD · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. Open an unstarted Luke passage nobody was asked to record.
2. Tap "Ask someone" on the Record step.
3. Pick KEPT ("Kept Person"). Tap "Ask Kept".

Expected:
- Step 1: the Record step shows "Ask someone" under its words, with an
  empty face, as each check on the path shows its people.
- Step 2: "Ask someone to record" opens.
- Step 3: the app returns to the path. The Record step's line shows Kept
  Person's face and name, and a tap on it opens "Ask someone to record"
  again.
- VIEW, who may not ask, does not see the line (unit test).

Added (2026-12-16): docs/decisions/2026-12-16-the-record-step-shows-who-records-it.md.

Resets: none (a spare passage).

### PASS-073 A check's team is named in the app's language
Roles: TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. With the app in French, open a spare passage whose Version 1 is
   published. COORD put the Peer check's people there in English.
2. Tap the main button, then the main button of the page it opens.

Expected:
- Step 2: the button, the message after it and the Peer check's row on the
  path name the team "Vérification par un pair", as the row's title does,
  never "Peer check".
- A check the organization made, and an older team, keep the name someone
  typed (unit test).

Resets: none (a spare passage).
