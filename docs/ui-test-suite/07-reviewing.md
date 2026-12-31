# 07 · Reviewing

Review it (`review_capture`): Listen, Questions and Decide, notes at a
moment, on a help, a key word, a verse or another note, all sent with the
verdict (decision 149), Background, "Looks good" and "Needs changes" with "What should
change?". Back translation (`back_translation`), said part by part and
finished with Done for the next check. And the translator answering feedback:
"Hear the feedback", then "Record a fix" or "Keep it, say why".

Read with [the README](README.md): the global preconditions G1 to G10, the
fixture and the role matrix apply to every test here. Decision 71's second
amendment (8 October) is the specification for these screens.

Code under test: `src/screens/review.tsx` (ReviewCapture),
`src/reviewing/*`, `src/recording/btWorkspace.tsx` and `useBackTranslation*.ts`,
`src/screens/passage.tsx` (ReviewDetail, KeepPage) and
`src/screens/translate.tsx` (Workspace when answering feedback).

**Order and shared state.** Tests run in number order.
- P-SUBMITTED gets REV's "Looks good" in REV-003, then a Version 2 (with
  the library's worked study and a note by TRANS) for REV-011.
- P-Q1 (TRANS's Version 1) gets REV's "Needs changes" in REV-005, and
  TRANS keeps it in REV-043.
- P-Q2 (TRANS's Versions 1 and 2, what changed said by voice) gets "Needs
  changes" in REV-006, a fix in REV-042 and a kept reason in REV-045.
- REV-052 to REV-056 each take a passage nobody has recorded and the fixture
  does not name, and give it a version of TRANS's that REV's device does not
  hold (LAN-317).
- P-Q3 (TRANS's Version 1) gets "Needs changes" with a retelling in REV-007
  and is back-translated in REV-034 to REV-039.
- P-NEW (Versions 1 and 2, what changed typed) is opened in REV-008, REV-010
  and REV-024, which send nothing (REV-024 leaves a draft on its device). P-ASIDE's Peer check is REV-009's. P-S
  (Versions 1 and 2, said by voice) is REV-010's, then REV-022's.
- P-CHECK's Consultant check is used for questions (REV-012 to REV-018) and
  is completed in REV-017.
- P-BT gets its back translation in REV-032.
- P-NEEDS is answered with "Record a fix" in REV-041; "Keep it, say why"
  uses P-Q1's feedback (REV-043), and P-Q1 gets Version 2 in REV-048.
When a test is run alone, bring its passage to the state its Preconditions
name by following the test that creates it. The automated tests
(`e2e/ui/07-reviewing.spec.ts`) make these versions and requests
through the server as the person who would.

**Questions in the fixture.** LangQuest's checks come with no questions
(LAN-85): only questions a team writes on a check (decision 91) are asked.
Peer check and Community check have none. Consultant check has the four
COORD wrote on it, each shown with the source "Language team": a 1 to 5
rating "How well does this draft hold up against the source in the hardest
verses?", a Yes/No "Are the key terms aligned with the language's key terms
list?", a text "Notes for the translation team", and a required Yes/No
"Does it carry the meaning of the original?", shown with "Required".

**One word for a check (decision 91).** Screens name a review stage with
its check's name: "Peer check", "Consultant check", "Do the peer check".

---

## Review it: Listen

### REV-001 "Do the peer check" opens Review it on Listen
Roles: REV · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- P-SUBMITTED has Version 1 by TRANS, and the Peer check is asked of REV (fixture).

Steps:
1. On My Work, find P-SUBMITTED (Luke 15:11-32) and open it.
2. On the record, tap "Do the peer check".

Expected:
- The record's main button reads "Do the peer check" (decision 91: "check" is the one word for a review stage).
- Review it opens. Header title "Luke 15:11-32", sub "Peer check", with ✕.
- Under the header, the step strip shows two steps, "Listen" and "Decide" (no "Questions", because the Peer check has none here). "Listen" is current.
- A large player titled "Version 1 · recorded by {TRANS first name}", with the sub "Listen to all of it first", a timeline, "Back 10 seconds" and "Note".
- If whoever asked left directions, a banner "{name} asked" with "Play their directions" shows above the player.
- If the check has helps linked to it (decision 91), they are listed under "For Peer check" above Background, each opening its note, guide or Bible.
- A "Background" row whose sub lists what is there, for example "The passage, the team's study, {TRANS first name}'s notes, key words".
- A dashed row "Who is listening?" with "optional".
- The footer is "Next: decide".
- Nothing is written by opening the screen.

### REV-002 My Work's check row opens the same screen
Roles: REV · Priority: P2 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- As REV-001.

Steps:
1. On My Work, tap P-SUBMITTED's row under "Then" ("Check Luke 15:11–32", sub "Peer check · asked by {TRANS-name}"), or the "Next for you" card when it is P-SUBMITTED.

Expected:
- Review it opens on Listen for Luke 15:11-32, as in REV-001.
- ✕ returns to My Work.

### REV-003 Looks good
Roles: REV · Priority: P0 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- As REV-001. Online.

Steps:
1. Open P-SUBMITTED and tap "Do the peer check".
2. Play the version to the end.
3. Tap "Next: decide".
4. Tap "Looks good".

Expected:
- Step 3 shows Decide: the heading "Is it accurate and natural?" with a speak button, a green "Looks good" card, an amber "Needs changes" card and a dashed row "Say something about it" with the sub "{TRANS first name} hears it with your answer" and "optional".
- The strip shows "Listen" done (green check, accessibility label "Listen, done. Go back").
- Step 4 saves at once, with no further screen. The toast reads "Looks good · sent to {TRANS-name}", with no Undo: REV takes it back from the review's page, the step sheet or History (REV-049).
- The app returns to P-SUBMITTED's record, where the team's first step reads "Peer check looks good".
- Within 30 seconds nothing waits to upload. TRANS, on a second device after Sync now, sees an update that the Peer check looks good in the Inbox (from the bell), and the record shows it.
- The request to REV is done: P-SUBMITTED leaves REV's My Work.
- Resets: P-SUBMITTED's Peer check is "looks good".

Changed (2026-10-16, decision 134): no toast offers Undo; REV's Undo on the review's page, the step sheet or History takes it back.

### REV-004 A note at a moment while listening, kept with the review
Roles: REV · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- P-Q1 has Version 1 by TRANS (REC-033, three parts), and nobody has reviewed it.

Steps:
1. Open P-Q1 and tap "Do the peer check".
2. Before playing, tap the player's "Note". In Part 1's sheet, type "Starts too quietly" under "Or type it" and tap "Add a note".
3. Tap "Feedback · 1" at the bottom of Listen. Tap the pencil "Change your note: Part 1 · 0:00", then "Remove".
4. Tap "Note" again, tap "Say it", speak for 4 seconds, stop, and tap "Add a note".

Expected:
- The sheet's sub reads "Say what you noticed here. {TRANS first name} hears it with your review."; the line under its title ends "Part 1 · 0:00".
- Step 2: the toast "Added to your review."; Part 1's row shows an amber count 1. Nothing is sent: the device's log is unchanged.
- Step 3: Feedback opens on "Recording · 1" with "Part 1 · 0:00" and the words; the pencil opens "Your note"; Remove takes it out, and Feedback reads "Feedback · 0".
- Step 4: Feedback lists "Part 1 · 0:00" with "Play note". Still nothing sent.
- The note keeps the part its moment falls in and the time in that part (decision 149), for REV-005's translator view.

Changed (2026-10-20, decision 149): the player's Note can be typed too; whatever is noted in the review is listed together as part of it and sent with the verdict.
Changed (2026-12-03, docs/decisions/2026-12-03-a-note-says-what-it-is-on.md): the note opens on the part playing, and the review's notes wait in Feedback at the bottom of Listen and Decide.

### REV-005 Needs changes, said and typed
Roles: REV · Priority: P0 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- P-Q1's Version 1 has no review yet (REV-004 sends nothing).

Steps:
1. Open P-Q1's Peer check. Tap "Note", type "Slow down here", tap "Add a note". Tap "Next: decide": Decide shows "Feedback · 1".
2. Tap "Needs changes".
3. Tap "Tap and speak", speak for 5 seconds, tap to stop.
4. Tap "Or type it", type "Verse 12 is too fast".
5. Tap "Send feedback".

Expected:
- Step 2 opens "What should change?": an amber pill "Needs changes", the heading "What should change?", and "Say it in your words. {TRANS first name} will hear it.". The step strip and ✕ are gone; the header's back arrow remains.
- Before steps 3 and 4, "Send feedback" is already on: the note says what
  should change (UI audit, finding 5). Without a note it waits for words
  (REV-006).
- After step 3 the big mic is replaced by a chip "Your feedback · 0:05" and "Record again".
- Step 4's field has the placeholder "Or type it — what worked, what didn't".
- A dashed row "Record a listener retelling" with "optional" is under it.
- Step 5 shows the toast "Feedback sent to {TRANS-name}", with no Undo (REV takes it back as in REV-049), and returns to P-Q1's record.
- The record's first step reads Peer check "needs changes", with REV's name.
- TRANS, on a second device after Sync now, sees an Inbox update that Peer check suggests changes ("… suggests changes — revise, or keep it and say why."), and P-Q1's main button reads "Hear the feedback".
- Decide and "What should change?" both show "1 note goes with your review".
- In TRANS's "Hear the feedback", the voice feedback plays, "“Verse 12 is too fast”" shows, and under "Notes from Peer check" the note reads "Part 1 · 0:00" with "Slow down here" (decision 149).
- TRANS's "Record a fix": Part 1's row has an amber "1" ("1 note on Part 1"); tapping it opens "Notes on Part 1" with REV's note and "Reply".
- Resets: P-Q1's Version 1 has needs-changes feedback from REV, not yet answered.

Changed (2026-10-16, decision 134): no toast offers Undo; REV's Undo on the review's page, the step sheet or History takes it back.

### REV-078 A note alone is the feedback
Roles: REV, TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- TRANS published Version 1 (three parts) of a passage nobody else has touched.

Steps:
1. REV: open the passage and tap "Do the peer check". Hold "Part 2", type "Slow down here", tap "Add a note".
2. Tap "Next: decide", then "Needs changes".
3. Without saying or typing anything more, tap "Send feedback".
4. TRANS: open the passage, then tap "Hear the feedback".

Expected:
- Step 2: "1 note goes with your review" shows, and "Send feedback" is on.
- Step 3 shows "Feedback sent to {TRANS-name}" (LAN-731: it answered "Not saved: Say what to change."), and the server refuses nothing.
- Step 4: the passage's lit step shows REV's name with "“Slow down here”". "Hear the feedback" lists the note under "Notes from Peer check", and does not say "No words with this one."
- A note said aloud and not on this phone holds "Keep it, say why" as spoken feedback does (REV-057); `apps/mobile/test/reviewModel.test.ts` holds that case.

### REV-006 "Send feedback" needs words; text alone is enough
Roles: REV · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- P-Q2 has Version 2 by TRANS (REC-017), not yet reviewed by REV.

Steps:
1. Open P-Q2, tap "Do the peer check", then "Next: decide", then "Needs changes".
2. Try "Send feedback".
3. Tap "Or type it" and type a single space.
4. Type "Verse 19 says 'tree' twice".
5. Tap "Send feedback".

Expected:
- Steps 2 and 3: "Send feedback" stays disabled (blank text does not count).
- After step 4 it is enabled without any voice.
- Step 5 shows "Feedback sent to {TRANS-name}" and returns to the record.
- Resets: P-Q2's Version 2 has needs-changes feedback.

### REV-007 A listener retelling with the feedback
Roles: REV · Priority: P2 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- P-Q3 has a published version by TRANS (publish TRANS's draft from REC-044 if needed), not yet reviewed.

Steps:
1. Open P-Q3, tap "Do the peer check", "Next: decide", "Needs changes".
2. Tap "Record a listener retelling".
3. In its sheet, tap "Tap and record the retelling", speak for 6 seconds, stop.
4. Tap "Remove" on the chip, then record it again.
5. Type "They missed the narrow door", tap "Send feedback".

Expected:
- The sheet's sub reads "Ask someone who listened to tell it back in their own words. It goes with your review."
- After step 3 the row is replaced by a chip "Listener retelling" with "Remove" (accessibility label "Remove the retelling").
- Step 5 saves; TRANS sees the retelling as a recording with the review.

### REV-008 Back from "What should change?" returns to Decide
Roles: REV · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- A version REV has not reviewed is open in Review it (for example P-NEW's Version 2 from REC-016).

Steps:
1. Tap "Next: decide", then "Needs changes".
2. Type "Too quiet at the start".
3. Tap the header's back arrow.
4. Tap "Needs changes" again.
5. Android only: press the system Back button.

Expected:
- Step 3 returns to Decide, with the strip and ✕ back. Nothing is sent.
- After step 4 the typed text is still in the field.
- Step 5 should return to Decide, as the header's back arrow does.
- Steps 1 to 4 run in Playwright; step 5 is the Maestro flow `flows/REV-008.yaml` (on iOS it uses the header's arrow).

Fixed (2026-10-12): `review.tsx` now handles the phone's Back on "What should change?" (back to Decide). Since decision 127 a Back or ✕ that leaves keeps the review as a draft instead of asking first (REV-024); the Maestro flow ends by leaving and opening it again.

### REV-075 The retelling row shows its whole title in Tagalog
Roles: REV · Priority: P2 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- The app's language is Tagalog. REV was asked for P-SUBMITTED's Peer check.

Steps:
1. Open the check from My Work, tap "Next: decide", then "Needs changes" (in Tagalog).
2. Look at the dashed row for a listener retelling, at 430 pt and at 360 pt wide.

Expected:
- The row's title shows whole, on as many lines as it needs, with "optional" beside it. No words on the screen end in "…" (LAN-601).

### REV-009 Who is listening
Roles: REV · Priority: P2 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- P-NEW's Version 2 is open in Review it on Listen.

Steps:
1. Tap "Who is listening?".
2. Tap "One more person" three times, then "One fewer person" once.
3. In "Where — e.g. Bor church, after service", type "Bor church".
4. Tap "Done".
5. Tap "Next: decide", then "Looks good".

Expected:
- The sheet is titled "Who is listening?". Its counter reads "2 people" after step 2, and its buttons are labelled "One more person" and "One fewer person".
- After step 4 the row reads "2 people · Bor church" with "Change" on the right.
- Step 5 saves with the toast "Looks good · sent to {TRANS-name}".
- The review on the record shows the badges "2 people" and "Bor church".
- Resets: P-NEW's Version 2 Peer check is "looks good".

### REV-059 Who is listening, said aloud
Roles: REV · Priority: P2 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- On a passage nobody has recorded, TRANS published Version 1. REV opens it and taps "Do the peer check".

Steps:
1. Tap "Who is listening?".
2. Tap "One more person" twice.
3. Tap "Say who is listening and where", speak, then tap "Stop recording".
4. In "Where — e.g. Bor church, after service", type "Bor church".
5. Tap "Done", then "Next: decide", then "Looks good".

Expected:
- After step 3 the sheet shows the recording with a play button and a delete button, in place of the record button.
- After step 5's "Done" the row reads "2 people · Bor church · Said aloud".
- Step 5 saves with the toast "Looks good · sent to {TRANS-name}".
- The review keeps the recording as its last recording, and its where names it: "Bor church (said aloud · 0:04 · recording 1)" (decision 71's form for an answer said aloud).
- The review on the record shows the badges "2 people" and "Bor church", and a "Who is listening" play row.
- Nothing is refused by the server.

### REV-073 Who is listening said aloud, and nothing else, is kept when the reviewer leaves
Roles: REV · Priority: P2 · Platforms: Web · Run: Auto

Preconditions:
- On a passage nobody has recorded, TRANS published Version 1. REV opens it and taps "Do the peer check".

Steps:
1. Tap "Who is listening?".
2. Tap "Say who is listening and where", speak, then tap "Stop recording". Leave the count and the place empty.
3. Tap "Done".
4. Tap ✕.
5. On the passage, tap "Continue the peer check".
6. Tap "Who is listening?".

Expected:
- After step 3 the row reads "Said aloud".
- Step 4 leaves with the toast "Your review is kept on this phone. It is not sent yet.", and sends nothing (decision 127).
- After step 5 the row reads "Said aloud" again, and step 6 shows the recording with its play button (LAN-418).

### REV-077 A voice note that did not save is tried again, and is back after the app closes
Roles: REV · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- On a passage nobody has recorded, TRANS published Version 1. REV opens it and taps "Do the peer check", on a device with no room left.

Steps:
1. Tap "Who is listening?", then "Say who is listening and where", speak, and tap "Stop recording".
2. Make room for the recording and tap "Retry saving".
3. Kill the app (iOS, Android) or reload (Web) while the review itself still has no room to be kept.
4. Make room, open the review again and tap "Who is listening?".

Expected:
- Step 1 says what went wrong and offers "Retry saving". Nobody has to say it again.
- After step 2 the recording is there with its play button, and "Retry saving" is gone.
- After step 4 the recording is there again, and "Done" shows "Said aloud".
- The same holds for every voice note in something kept on the device until it is done (decision 127): notes on a passage, a verse or a study, a question's answer, "What should change?", key words, a back translation's note, and what changed in a version. Another account on the same device never gets it, and sending or finishing drops it.

How: the recording journal keeps which draft, and which of its notes, a recording is for (`JournalPlace`, `noteKeyOf`) until the draft is written; the note's microphone takes back what waits for it (`useNoteRecorder.ts`). In a form that keeps nothing on the device, "Retry saving" works while the form is open. The full phone itself is in `apps/mobile/test/recorderSaves.test.ts`.

### REV-010 What changed in a later version
Roles: REV · Priority: P2 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- P-Q2's Version 2 was published with what changed said by voice (REC-017).

Steps:
1. Open P-Q2 and review it: "Do the peer check".
2. Read the Listen page under the player.
3. Tap "Play what changed".

Expected:
- A card "What changed in Version 2: said in a voice note" shows under the player.
- Step 3 plays the voice note.
- For a typed note (P-NEW's Version 2) the card reads "What changed in Version 2: Added verse 9 again, slower".

### REV-011 Background
Roles: REV · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- P-SUBMITTED has the worked study for Luke 15:11-32 (the local library's "Example study guides (English)", followed by the organization; FIA's own English guides there cover only Genesis 2:4-25), at least one note by TRANS, and a version REV has not reviewed. Review it is open on Listen (the review need not be saved). A later version does not reopen a passage's Peer check once it looks good, so after REV-003 the automated test uses John 3:9–21, which the same worked study covers, with a note and Version 1 by TRANS.

Steps:
1. Tap "Background".
2. Tap each chip: "Passage", "Notes · N", "Earlier · N".
3. On "Passage", select verse 18 and leave a note: tap "Note", type "Is 'heaven' clear here?" and tap "Add a note".
4. On "Passage", open the Bible picker, tap "More Bibles", then come back.
5. Close the sheet.

Expected:
- Listen shows the team's study itself: "Study" with a row for each step the team answered, then "Open the study". The key words tied to the version are rows there too ("Key words · N"); none here.
- The Background row reads "The passage, {TRANS first name}'s notes…". There is no "Guide" or "Key words" chip.
- A sheet "Background" opens on "Passage": the Bible's player and verses, a Bible picker ("Choose a Bible, now {Bible}") and, in the picker, "More Bibles". The Bible's line reads "The source {TRANS first name} used" when the version records which Bible TRANS played (`v1.ReferencesUsed`), and the Bible's name otherwise.
- An empty chip says so: "No notes on this passage yet.".
- "Earlier" lists every version of the passage and what was said about each (decision 91).
- Step 3 shows the toast "Added to your review.": the verse note waits with the review and is sent with the verdict (decision 149); then TRANS sees it on the record.
- Step 4 opens "More Bibles" (STUDY-033); Back returns to Review it, still on Listen, with the sheet closed or open as it was.
- Step 5 returns to Listen. The verse note is listed in Feedback, with any note at a moment.
- When the review is saved, what Background offered and what was opened goes on the record with it (`v1.ReferencesUsed`).

### REV-012 Questions, one per screen
Roles: REV · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- P-CHECK is at Consultant check, with no consultant review (fixture).

Steps:
1. Open P-CHECK (Luke 15:1-10) and tap "Do the consultant check".
2. Tap "Next: questions".
3. On question 1, look at the card, then tap "4".
4. Tap "Next question".
5. On question 2, tap "Yes", then "Next question".
6. On question 3, look at the answer area, then tap "Next question".

Expected:
- The strip shows "Listen", "Questions", "Decide". The Listen footer is "Next: questions".
- Each question has its own screen with dots for the count (four dots, accessibility label "Question 1 of 4"), and the question text. The shipped questions come from the organization and show no source line; the language team's shows "Language team".
- Question 1 is a 1 to 5 rating, with "1 · not at all" and "5 · very well" at the ends. An optional question never holds the way forward: "Next question" is enabled before a value is chosen (only a required question waits, REV-016).
- Question 2 shows "Yes" and "No".
- Question 3 (text) shows a big mic "Tap and record the answer" and "Or type it".
- Question 4 is the required "Does it carry the meaning of the original?".
- The footer has "Skip" on the left and "Next question" on the right; on the last question the right button reads "Next: decide".
- On the web, each question also has "Hear it", which reads it aloud; on iOS and Android "Hear it" is not shown.

### REV-013 A text answer said aloud, or typed
Roles: REV · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- REV-012 is on question 3.

Steps:
1. Tap "Tap and record the answer", speak for 4 seconds, tap to stop.
2. Tap "Record again", and record 3 seconds instead.
3. Tap "Or type it" and type "Verse 7 'joy in heaven' is clear".
4. Tap "Next question", tap "Yes" on the required question, then "Next: decide".

Expected:
- After step 1 a chip "Their answer · 0:04" and "Record again" show.
- After step 2 the chip reads "Their answer · 0:03".
- Step 3 shows a field with the placeholder "Type the answer"; both the clip and the text are kept.
- Step 4 goes to Decide with the heading "Does it carry the meaning?".

### REV-014 Back to an earlier stage keeps the answers
Roles: REV · Priority: P2 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- REV-013 is on Decide.

Steps:
1. Tap "Questions" in the strip ("Questions, done. Go back").
2. Tap "Previous question" back to question 1.
3. Tap "Listen" in the strip.

Expected:
- Step 1 opens the questions at the last one shown, with its answer kept
  (UI audit, finding 11: it used to start again at question 1); question 1
  still shows "4" chosen.
- Step 3 opens Listen, and moving forward again reaches Decide with every answer kept.

### REV-015 Skipping an optional question just moves on
Roles: REV · Priority: P2 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- REV-014 is on question 2.

Steps:
1. Tap "Skip".

Expected:
- No sheet opens; question 3 shows.
- On Decide, nothing says a question was left, and "Looks good" is enabled.

### REV-016 An open required question holds the way forward
Roles: REV · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- The Consultant check carries the required Yes/No question "Does it carry the meaning of the original?" that COORD added on the check (fixture, decision 91; stored as `[yesno!] Does it carry the meaning of the original?`).
- P-CHECK's Consultant check has no review yet.

Steps:
1. Open P-CHECK, tap "Do the consultant check", then "Next: questions".
2. Answer or skip the three shipped questions and reach "Does it carry the meaning of the original?".
3. Without answering, look at the footer and the strip.
4. Tap "Yes", then "Next: decide".
5. Tap ✕.

Expected:
- On the required question, the right-hand footer button ("Next: decide") is disabled until it is answered or skipped. "Skip" is enabled.
- "Decide" in the strip cannot be tapped (only finished stages can).
- If Decide is ever reached with a required question still open, it shows "1 required question left — answer, or say why not" (tapping it opens that question), and both "Looks good" and "Needs changes" are dimmed and disabled.
- After step 4 Decide shows no such line, and both cards are enabled.
- Step 5 leaves at once, with nothing to answer first: the answers stay on this device as a draft (REV-024), and nothing is sent.

### REV-017 A required question skipped with a reason
Roles: REV · Priority: P0 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- The Consultant check carries the required question "Does it carry the meaning of the original?" (fixture).
- P-CHECK's Consultant check has no review yet (REV-016 sends nothing).

Steps:
1. Open P-CHECK, tap "Do the consultant check", then "Next: questions".
2. Answer or skip the three shipped questions, then reach "Does it carry the meaning of the original?".
3. Tap "Skip".
4. In the sheet, try "Skip question" without a reason.
5. Tap the quick reason "Listeners weren't able to judge this".
6. Tap "Skip question".
7. Tap "Next: decide", then "Looks good".

Expected:
- The question shows a "Required" badge and the source "Language team".
- Step 3 opens the sheet "Leave this question unanswered?" with "Required questions can be skipped — the reason is saved with your review.", the quick reasons "Listeners weren't able to judge this", "Not relevant for this passage" and "Ran out of time in the session", a field "Or type the reason", and "The reason is saved with your review.".
- Step 4: "Skip question" is disabled until there is a reason.
- After step 6 the question reads "Left unanswered: Listeners weren't able to judge this" with "Answer it".
- Step 7 saves with "Looks good · sent to {author-name}".
- The saved review (Versions and history → Reviews by version → the Consultant check) counts "1 left unanswered" on its "Answers to the questions" row; opened, it lists the question with "Left unanswered: Listeners weren't able to judge this".
- Nothing is refused by the server: the Consultant check passes ("looks good" in the app clears the checkpoint).
- Resets: P-CHECK's Consultant check has REV's review.

### REV-018 "Answer it" after skipping
Roles: REV · Priority: P2 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- A required question has been skipped, as in REV-017 step 6 (before step 7). The automated test uses P-CHECK's Final approval, open once REV-017 passed the Consultant check, after COORD adds a required Yes/No question to it ("Is it ready to share?").

Steps:
1. Skip the required question with a quick reason, then tap "Answer it".

Expected:
- The reason is cleared; the "Yes" and "No" choices show again.
- "Next: decide" is disabled until it is answered or skipped again.

### REV-019 "Can't answer this?" as the specification names it
Roles: REV · Priority: P2 · Platforms: iOS, Android, Web · Run: Manual

Preconditions:
- A question screen with a required question is open.

Steps:
1. Look for the way to say a question cannot be answered.

Expected:
- `docs/ux/screen-path.md` names it "Can't answer this?" under Review it's rarer actions.

Known issue (2026-10-12): the screen shows "Skip" in the footer and, for a required question, the sheet "Leave this question unanswered?". No screen says "Can't answer this?": its words went with the question list that no screen used. Either the screen or `screen-path.md` should change; record which is intended.

### REV-020 Verdict headings for each kind
Roles: REV · Priority: P2 · Platforms: iOS, Android, Web · Run: Manual

Preconditions:
- Versions waiting for each kind: Peer check (any new version), Community check (P-BT once step 1 is done, after REV-032), Consultant check (P-CHECK), Final approval (a passage at step 4, if one exists).

Steps:
1. Open each kind's Review it and go to Decide.

Expected:
- Peer check: "Is it accurate and natural?".
- Consultant check: "Does it carry the meaning?" (P-CHECK is used up by REV-017; use a fresh fixture or check it there).
- Final approval: "Is it ready to share?".
- Community check: "Is it clear?", and its Listen sub reads "Play it for the group" instead of "Listen to all of it first".
- Community check has no Questions step (LangQuest's checks come with no questions, LAN-85).

---

## Review it: edges and failures

### REV-021 Nothing to review yet, and kinds that are not verdicts
Roles: REV, COORD · Priority: P2 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- COORD has asked REV for Peer check of P-Q4 before any version (if P-Q4 has a version from REC-030, use another passage that is not started, for example Luke 12:35-48).

Steps:
1. REV: open that passage and tap "Do the peer check".

Expected:
- Review it shows "There's no recording to review yet." and "Once a version is published, it can be reviewed here.", with ✕.
- Nothing is written.
- Back translation never opens in Review it: if reached there, it shows "Back translation makes a recording" and "It isn't a verdict, so it isn't reviewed here. Use Back-translate it on the passage's record."

### REV-022 Review offline
Roles: REV · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- P-Q3's version was opened online once, so its audio is on the device (or P-Q3 is kept offline).
- Airplane mode on.

Steps:
1. Open P-Q3, tap "Do the peer check", play it, "Next: decide", "Looks good".
2. Turn airplane mode off and wait 30 seconds.

Expected:
- Step 1 works as online, and the toast says when it goes: "Looks good. {TRANS-name} gets it when this device is connected." (decision 166).
- My Work shows the sync chip until step 2.
- After step 2 nothing waits to upload, and TRANS sees the review after Sync now.
- If the version's audio is not on the device and it was not played in this review, the review is held on Listen (LAN-317): REV-052. The automated test keeps P-S on the device first, so this test is about working offline, not about missing audio.

Changed (2026-11-20, LAN-317): until then only Next waited while the audio was away (UI audit, finding 9); now the player's Note waits too, a draft left past Listen opens on Listen, and the footer says which of two reasons it is (REV-052 to REV-055).

### REV-023 A review the server refuses is not lost silently
Roles: REV, COORD · Priority: P2 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- Two devices. REV on device 1 has a version open in Review it, offline, with the passage kept on the device so it plays (REV-022). COORD on device 2.

Steps:
1. Device 2 (COORD): change REV's role at LANG-A to Viewer.
2. Device 1 (REV, still offline): tap "Next: decide", "Looks good".
3. Device 1: go online and wait for sync.

Expected:
- Step 2 saves on the device (the device does not yet know the role changed).
- After step 3, Sync and offline (Me → "Sync and offline") shows the review as refused by the server, with a reason, and the app says so (PLAN.md invariant 1: nothing is dropped silently).
- If the device already knew of the change, step 2 shows "Not saved: {reason}" instead and stays on Decide.
- Resets: COORD gives REV back the Reviewer role; clear the refused item from Sync as the SYNC tests describe.

Fixed (2026-10-13), the Sync screen now reads refusals from the device log: after COORD makes REV a Viewer while REV is offline, the review is refused (the device's events table holds it as rejected), but the Sync screen (Me → More settings → Sync) shows "0 refused by the server" and "0 latest confirmed", as if it read another, unsynced language client. My Work and Me do not say so either (SYNC-019).

### REV-024 Leaving a review keeps it; opening it again brings it back
Roles: REV · Priority: P2 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- A version REV has not reviewed is open in Review it (P-NEW in the automated test).

Steps:
1. Tap "Next: decide", then "Needs changes", and type "Too quiet at the start" under "Or type it".
2. Tap the header's back arrow (to Decide), then ✕.
3. Kill the app (iOS, Android) or reload (Web), relaunch, open the passage and tap "Continue the peer check".
4. Tap "Needs changes", then go back to Listen.

Expected:
- While it is made, the header's saved mark turns from a spinner into a check: what is said, typed or answered is kept on this device as a draft only REV sees (decision 127).
- Step 2 leaves at once, with nothing to answer first; nothing is sent (the device's log is unchanged). A phone's Back goes back a question or a stage instead (decision 137), and from Listen leaves the same way.
- Step 3: the passage's button reads "Continue the peer check" rather than "Do the peer check" while the draft waits (UI audit, finding 7), and opens the review where it was left, on Decide.
- Step 4: the typed words are back in the field. Notes added in the review are kept in the same draft and come back too (decision 149).
- Sending the review drops the draft; a draft about a version that is gone is dropped and the review starts fresh.
- The phone steps are in the Maestro flow `flows/REV-008.yaml` (after REV-008's Back).

Changed (2026-10-15, decision 127): "Leave without saving?" with "Keep reviewing" and "Leave" is gone; leaving keeps the review instead (`reviewing/reviewDraft.ts`). A voice answer or note that ended, or whose save failed, comes back too when the app is killed (REV-077); one still being spoken is lost (REC-023).

### REV-074 Words typed just before an update's restart are kept with the review
Roles: REV · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

A review's draft is written a moment after each change (decision 127). The
update line's restart writes every draft that still waits first
(`drafts/flushDrafts.ts`), so words typed just before the tap are kept
(LAN-505).

Preconditions (in addition to the global ones):
- A newer build of the app is waiting (on the web, `/version.json` names
  another build).
- A version REV has not reviewed (in the automated test, a passage nobody
  had recorded, with TRANS's Version 1).

Steps:
1. Open the passage, tap "Do the peer check", "Next: decide", "Needs changes" and "Or type it".
2. Type "Verse 2 is too fast" under "Or type it", and at once, while the header's mark still spins, tap "A new version of LangQuest is ready. Reload to use it." (on a phone, the update line's restart).
3. When the app is back, tap "Needs changes".

Expected:
- Step 2: the app restarts.
- Step 3: the review is open again on Decide, and the field holds "Verse 2 is too fast". With the restart's write gone, the review opens on Listen with nothing kept.

### REV-052 Offline, a version not on this device is not checked; online again, it opens by itself
Roles: REV · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Decided 2026-11-20 (LAN-317, `docs/decisions/2026-11-20-unheard-recordings-are-not-judged-or-changed.md`): a version that cannot be heard on this device is not checked from it.

Preconditions:
- A passage nobody asked REV about and REV never worked on, with TRANS's Version 1 (the automated test takes one the fixture does not name). Its record reads "Download for offline": the audio is not on the device.
- The device is up to date, then airplane mode on.

Steps:
1. Open the passage and tap "Do the peer check".
2. Turn airplane mode off, and stay on the screen.
3. Tap "Next: decide".

Expected:
- Step 1 opens on Listen. The big player is off: its play button reads "Audio is not on this device yet" with a download icon, and its "Note" is off.
- Above the footer: "The recording is not on this phone yet. It plays here once the phone is online.", and "Next: decide" is off.
- After step 2, without opening the review again, the player plays from the server, "Note" works, the sentence goes and "Next: decide" comes on.
- Step 3 opens Decide.

### REV-053 A version not uploaded yet from the device it was made on is not checked until it is
Roles: REV · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- A passage nobody asked REV about, with TRANS's Version 1 made on a phone that has not been online since: its events reached the server, its parts did not (the automated test sends the events through the server and keeps the files back).
- Online.

Steps:
1. Open the passage and tap "Do the peer check".
2. TRANS's phone comes online and uploads the parts. Stay on the screen.

Expected:
- Step 1 holds Listen as in REV-052, with the other reason: "The recording has not been uploaded yet from the device it was made on. It plays here once that device has been online."
- After step 2, without opening the review again, the player plays, "Note" works, the sentence goes and "Next: decide" comes on.

### REV-054 A review left past Listen opens on Listen when the version cannot be heard
Roles: REV · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- As REV-052, online.

Steps:
1. Tap "Do the peer check" and, without playing the version, "Next: decide", "Needs changes", "Or type it", and type "Verse 3 is hard to follow".
2. Tap the header's back arrow (to Decide), then ✕.
3. Turn airplane mode on, then tap "Continue the peer check".
4. Turn airplane mode off and stay on the screen. Then tap "Needs changes".

Expected:
- Step 3 opens on Listen, not on Decide where it was left: Listen is held as in REV-052, and Decide's "Is it accurate and natural?" does not show.
- Step 4: once the version plays, the review goes back by itself to Decide, where it was left, and after "Needs changes" the typed words are still in the field (the draft is kept as it was, decision 127).
- Opened on a question, a draft opens on Listen the same way. `apps/mobile/test/reviewCapture.test.ts` holds both ("keeps the review on Listen, wherever its draft was left").

### REV-055 A version played in the review can be checked offline without its audio
Roles: REV · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- As REV-052, online.

Steps:
1. Tap "Do the peer check", play the version, then "Next: decide", "Needs changes", "Or type it", and type "Clear enough".
2. Tap the header's back arrow (to Decide), then ✕.
3. Turn airplane mode on, then tap "Continue the peer check".
4. Tap "Listen, done. Go back".
5. Tap "Next: decide", then "Looks good", and "Leave it out" (the typed words were about what should change).
6. Turn airplane mode off.

Expected:
- Step 3 opens on Decide, where it was left: the version was heard in this review, so it is not held.
- Step 4: the player is off ("Audio is not on this device yet"), and still no sentence holds "Next: decide", which is on.
- Step 5 saves on the device: "Looks good. {TRANS-name} gets it when this device is connected."
- After step 6 nothing waits to upload and nothing is refused.
- A check logged with "Already happened" was heard elsewhere and is not held either; `apps/mobile/test/reviewCapture.test.ts` holds that case ("holds nothing for a review logged afterwards").

### REV-025 A phone call while recording feedback
Roles: REV · Priority: P2 · Platforms: iOS, Android · Run: Device

Preconditions:
- A real phone with a SIM. REV on "What should change?" for a version not yet reviewed.

Steps:
1. Tap "Tap and speak" and speak for 3 seconds.
2. Receive a call, answer it, hang up after 10 seconds, return to LangQuest.

Expected:
- Recording has stopped. Either the 3 seconds are kept as "Your feedback · 0:03", or the big mic is back with nothing kept; in neither case is the phone call recorded.
- No crash, and "Send feedback" works after recording again.

### REV-026 Voice answers and notes sound right
Roles: REV · Priority: P2 · Platforms: iOS, Android · Run: Device

Preconditions:
- A version not yet reviewed is open in Review it.

Steps:
1. Leave a 5-second note at a moment, a 5-second voice feedback and a 5-second retelling, then send the feedback.
2. On a second device as TRANS, play each from "Hear the feedback".

Expected:
- Each plays in full, clearly, with the first and last word intact.
- Each is credited to REV, with its moment ("at 0:04") where it has one.

---

## Who may review

### REV-027 A translator checks their own version only from the check, after asking
Roles: TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Since decision 91 the Translator role holds Review, so TRANS may be on a check and review a teammate's version. Since decision 178 TRANS may also check their own version, by choice: on a team, asking someone comes first.

Preconditions:
- P-SUBMITTED, P-CHECK and P-BT as in the fixture (each is TRANS's Version 1).

Steps:
1. Open each of P-SUBMITTED, P-CHECK and P-BT.
2. On P-CHECK, tap the "Consultant check" card.
3. Look at My Work.

Expected:
- No record's main button is a review action: no "Do the peer check", "Do the consultant check", "Back-translate it", or "Review it now". The team has other reviewers, so asking leads.
- The Consultant check's sheet offers "Review it myself" after "Ask someone" and "Already happened", and never "Review it now" (nobody asked TRANS).
- My Work offers TRANS no review of these passages.

Changed (2026-10-27, decision 178): before, no step sheet offered the author a review action.

### REV-028 A viewer sees no record or review controls
Roles: VIEW · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- Fixture passages as they are after the tests above.

Steps:
1. From the Map, open P-SUBMITTED, P-NEEDS, P-BT and P-CHECK.
2. Open each review listed under "Versions and history".

Expected:
- No main action that records, reviews, back-translates, answers feedback, asks or logs is offered: no "Record", "Continue recording", "Do the …", "Back-translate it", "Hear the feedback", "Record a fix", "Keep it, say why", "Ask for the …", "Already happened" or "Something else?" actions that change the record.
- Versions and reviews can be played.
- A review opened from the list shows its outcome and feedback with no footer buttons.

### REV-029 A reviewer cannot reach the recording workspace
Roles: REV · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- P-NEEDS has REV's needs-changes review, unanswered (fixture).

Steps:
1. Open P-NEEDS (Luke 14:15-24).
2. Open its review from "Versions and history" → reviews.

Expected:
- The record's main button is not "Hear the feedback" (that is the author's). REV sees the step as "needs changes".
- The review shows "Needs changes", REV's own feedback, and no "Record a fix" or "Keep it, say why".
- No route in this run opens the workspace; if one is forced, "You don't have permission to open that." shows (G10.6).

### REV-030 A translator-reviewer reviews their own version
Roles: TREV, COORD · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- P-T (Luke 12:49-59) has Version 1 by TREV (REC-052).
- COORD has asked TREV, by name, for Peer check of P-T (Ask someone → choose TREV).

Steps:
1. TREV: open P-T, tap "Do the peer check".
2. Tap "Next: decide".
3. Tap "Needs changes", read the page, tap the back arrow.
4. Tap "Looks good".

Expected:
- The player reads "Version 1 · recorded by you".
- Decide's "Say something about it" row reads "It goes on the record with your answer".
- "What should change?" reads "Say it in your words. It goes on the record." (no name, because the version is TREV's own).
- Step 4 shows the toast "Looks good · on the record".
- The record shows Peer check "looks good" by TREV.
- Resets: P-T's Peer check is "looks good".

### REV-051 Alone in the organization, finishing a recording checks it
Roles: one Organization Admin with nobody else in the organization · Priority: P1 · Platforms: iOS, Android, Web · Run: Manual

Decision 178. The fixture world has a team, so this runs on an organization of one (a fresh sign-up, a language from New language with the Standard Bible Flow).

Steps:
1. Record a passage and tap "Done".
2. Tap "Do the peer check", listen, tap "Next: decide", then "Looks good".
3. On the record, tap the next check's card, then "Something else?".

Expected:
- Step 1: Done's main button reads "Do the peer check", with "Ask someone" and "Done, don't ask anyone" under it.
- Step 2: the version is published and the review opens on it: "Version 1 · recorded by you". The toast reads "Looks good · on the record", and the record shows the Peer check "looks good".
- Step 3: the record's main button does the next check ("Back-translate it"); its sheet offers that first, with "Ask someone" beside it. "Something else?" does not offer "I'll do this myself" again.

---

## Back translation

### REV-031 "Back-translate it" opens the back translation
Roles: REV · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- P-BT has Version 1 by TRANS with Peer check "looks good", and Back translation is asked of REV (fixture). Version 1 has N parts (N is 2 or more).

Steps:
1. Open P-BT (Luke 14:25-35).
2. Tap "Back-translate it".

Expected:
- The record's main button reads "Back-translate it".
- The screen opens split like the workspace. Header title "Luke 14:25-35", sub "Back translation · into English" (on a wide window: "Alpha → English"), with ✕.
- Top: a player "Alpha · Version 1 · part 1" with the sub "{TRANS first name} · drag back and forth as often as you like", and no sentence about what is hidden (decision 130).
- Bottom: a card per part, "Part 1" to "Part N". Part 1 is open, with "Saying it next".
- The footer has a big red record button (accessibility label "Record part 1") and "Done", disabled.
- No notes, earlier reviews or study are shown anywhere on this screen.

Known issue (2026-10-12): `docs/ux/screen-path.md` calls the secondary action "Save back translation", and `flow.ts`'s edge comment says "tap Save back translation". The screen's button reads "Done" (it was "Publish" until decision 127), and its sheet's "Finish the back translation" or, for someone who may ask, "Ask …" for the next check. The test passes on "Done"; the doc is the issue.

### REV-032 Say each part, then finish the back translation
Roles: REV · Priority: P0 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- As REV-031, on the back translation screen with nothing said.

Steps:
1. Tap the player's play button and listen to part 1.
2. Tap "Record part 1". Speak for 4 seconds, pause 2 seconds, speak for 3 seconds, pause 2 seconds.
3. Tap "Stop recording", then "Done".
4. For each remaining part, listen, then record it the same way.
5. Tap "Done".
6. In the sheet, type "The word for 'salt' has no match" under "Anything that was hard to say back? Optional".
7. Tap "Finish the back translation".

Expected:
- While recording, the bottom shows the red recording view (decision 124, the workspace's too): "Part 1", a pulsing dot and its status, the elapsed time (accessibility label "Recorded for 0:07"), a check "Done", and the live waveform. Its label reads "Part 1. Recording…" while speaking and "Part 1. Listening for you · pause between parts" while silent.
- Every piece said in one recording goes to the part it started on, however many pauses it has.
- The footer shows "Stop recording". (The sensitivity line and the pause choices went in decision 124, with the recording thread's levels learned as you speak.)
- After "Stop recording" the session is still open (decision 129): the pane says "Stopped" and its pieces are boxes to hear, move or drop; "Done" keeps them.
- After step 3 Part 1 reads "0:07 in English · record to add more", with "Play your part 1", "Hear what you said" and a trash button "Delete part 1 to say it again". Focus moves to Part 2 ("Saying it next").
- Said parts that are not open read "0:07 in English".
- "Done" is enabled after the first part is said.
- Step 5 opens the sheet "Back translation", sub "Of Version 1", with "✓ N of N parts said" and the header's saved mark (what is typed there is kept as it is typed). REV may not ask for checks, so it has no "Next check" and its only button is "Finish the back translation" (REV-033).
- Step 7 shows the toast "Back translation published.", with no Undo, and returns to the record: there is no page of its own after Done. REV takes it back with "Undo" on it in "Versions and history" → "History".
- Afterwards, the record shows Back translation done ("Back translation recorded") on Version 1, and step 1 is complete.
- COORD, on a second device after Sync now, can play the back translation from the review, in part order, and reads the note.
- Resets: P-BT has its back translation.

Fixed (2026-10-12): a recording started on a part with nothing picked followed "the next part to say", so after its first piece landed every later piece went to the next part (Part 1, 2 and 3 each got a piece of one recording). The session now keeps to the part it started on (`btWorkspace.tsx`). The sheet names the next check by its check name, "Consultant check" (decision 91).

Changed (2026-10-16, decision 134): no toast offers Undo; History's Undo on the back translation takes it back.

### REV-033 A reviewer who cannot ask is not offered to ask
Roles: REV · Priority: P2 · Platforms: iOS, Android, Web · Run: Manual

Preconditions:
- REV has said P-BT's back translation, not yet finished (as REV-032 before step 5).

Steps:
1. Tap "Done" and read the sheet.

Expected:
- A reviewer without Send to reviewers or Assign work is not invited to ask: the sheet has no "Next check", and its only button is "Finish the back translation". Someone who may ask gets "Ask {usual people}" (or "Ask for the {check}") with "Done, don't ask anyone" under it (decision 127).

Changed (2026-10-15, decision 127): the published page after publishing is gone; asking for the next check is on Done itself.

Fixed (2026-10-13): the page shows "Next, ask for a check" and the Community check card ("Choose who checks it" or its usual team) even though REV cannot ask; the only button is "Done". The section is shown whenever there is a next check (`passage.tsx`, `page === 'ask'`), without checking `can.ask`.

### REV-034 Delete a part of the back translation, then Undo
Roles: REV · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- REV has started a back translation of a version with two or more parts and said Part 1 and Part 2, not published. (P-BT's is published by REV-032, so have COORD ask REV for Back translation of another published passage, for example P-Q3.)

Steps:
1. Tap Part 2 to open it, then tap "Delete part 2 to say it again".
2. Tap the Undo arrow left of the red button.
3. Tap Part 2 and delete it again.
4. Tap "Record part 2", say it again, stop.

Expected:
- After step 1 no toast shows. Part 2 reads "Saying it next". The Undo arrow is dark (its label "Undo: Part 2 deleted."), Redo is grey. A screen reader hears "Part 2 deleted.".
- Step 2 brings it back ("0:0x in English"), shaded faintly red. The Redo arrow beside it is dark (its label "Redo: Part 2 deleted."). A screen reader hears "Undone: Part 2 deleted.".
- Step 3 deletes it again: Part 2 reads "Saying it next".
- Step 4 records a new Part 2.
- If it cannot delete, the toast "Not deleted: {reason}"; if it cannot undo, "Not undone. {reason}".

Changed (2026-10-16, decision 134): no toast offers Undo; the back translation screen's own Undo arrow left of the red button brings a deleted part back, as REC-007.

### REV-035 Notes at a moment, for the consultant
Roles: REV · Priority: P2 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- A back translation in progress, as in REV-034.

Steps:
1. Play part 2 of the version and tap "Note" at about 0:07.
2. In the sheet "A note at 0:07 in part 2", say it ("Say it"), tap "Add note".
3. Leave a second note at another moment: type "No word for 'disciple'", tap "Add note".
4. Tap "Done" and read the sheet.

Expected:
- The sheet's sub reads "What was hard to say here? The Consultant check hears it with your back translation." and its field "Or type it — e.g. a word with no English match". "Add note" is disabled until something is said or typed.
- Under the parts: "2 notes for the Consultant check". They are kept on this device as they are added (decision 127), and go with the back translation when it is finished.
- Done's sheet shows "✓ 2 notes at moments".
- The published note lists each note with its part and time ("Part 2 · 0:07: No word for 'disciple'").
- The second note's sheet, and Done's "Anything hard to say back?", read "One spoken note per back translation for now: type this one." and offer no "Say it".

Decided (2026-10-13, decisions.md 99, interim): a back translation carries one spoken note; the first said aloud keeps it and later notes are typed. A voice per moment still needs a change to what the event carries.

Known issue (2026-10-12, before the decision): the notes at moments and the publish sheet share one voice recording (`btWorkspace.tsx` `noteHash`). The second voice note replaces the first, the publish sheet opens already holding it, and a voice-only note at a moment is saved as the text "said in the voice note". Notes at moments are also kept only on screen: ✕ or a crash loses them, though the parts are kept. Not fixed here: `produceContent` records one note recording (`commentBlobHash`), and its artifacts are the back translation's own parts, so keeping a voice per moment needs a change to what the event carries (a design decision, PLAN.md section 6).

### REV-036 Done with parts not said
Roles: REV · Priority: P2 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- A back translation in progress of a version with three or more parts, with only Part 1 said.

Steps:
1. Tap "Done".

Expected:
- The sheet shows "✓ 1 of N parts said" and, in amber, "Nothing yet for part 2, 3" (the missing parts).
- "Finish the back translation" is still enabled; the reviewer may finish with what they have.
- ✕ on the sheet returns to the parts.

### REV-037 Parts are kept on the device until Done
Roles: REV · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- A back translation in progress with two parts said.

Steps:
1. Tap ✕.
2. Reopen the back translation from the record.
3. Kill the app (iOS, Android) or reload (Web), relaunch, and reopen it.

Expected:
- After step 2 both parts are there ("Loading your parts…" may show first).
- After step 3 both parts are still there.
- If the device's copy cannot be read, the screen shows "Your earlier parts could not be read on this device (code X). Nothing was deleted." and does not crash.

Known issue (2026-10-12): a part still being spoken when the app is killed is lost (REC-023). A piece that ended, or whose save failed, comes back (REV-076).

### REV-076 A part whose save failed is back after the app closes
Roles: REV · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- A back translation in progress of a version with three or more parts, on a device with no room left.

Steps:
1. Tap Part 3, record a piece of it and tap "Done".
2. Without "Retry saving", kill the app (iOS, Android) or reload (Web).
3. Make room, relaunch and reopen the back translation.
4. Kill or reload again, reopen it, and tap Undo.

Expected:
- Step 1 says that the part did not save and offers "Retry saving".
- After step 3 the piece is in Part 3, where it was said, and "Retry saving" is gone. On a device still full, step 3 offers "Retry saving" again.
- After step 4 the piece is there once, and Undo takes it out.
- Another account on the same device never gets the piece.

How: the recording journal keeps the draft and the part with each piece (`JournalPlace`), and the draft's screen takes back what waits for it (`useWaitingTakes.ts`). On the web a piece whose sound never reached the browser's files does not outlive a reload. The full phone itself is in `apps/mobile/test/recorderSaves.test.ts`.

### REV-038 Hearing the version while saying a part
Roles: REV · Priority: P2 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- A back translation in progress, recording a part.

Steps:
1. While recording, tap the player's play button.
2. Let it play 3 seconds, then pause it.
3. Play it again and tap "Resume now".

Expected:
- During playback the panel reads "Paused while the source plays" with "Recording starts again when the source stops." and "Resume now".
- Nothing of the version's audio is in the part.
- After step 2 recording resumes by itself; step 3 stops playback and resumes at once.

### REV-039 Parts made from an older version
Roles: REV, TRANS · Priority: P2 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- COORD has asked REV for Back translation of a passage of TRANS's whose latest is Version 1 (for example P-Q3), and REV has said Part 1 without publishing.

Steps:
1. TRANS (second device): open that passage, record one more part and publish Version 2.
2. REV: after sync, reopen the back translation.

Expected:
- An amber banner reads "Your parts were made from Version 1" with "Version 2 is out now, and publishing puts your back translation with it. Listen again and redo any part that changed."
- The player now plays Version 2.

### REV-056 A part that cannot be heard on this device is not said back from it
Roles: REV · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Decided 2026-11-20 (LAN-317): Record and Note wait for a part that cannot be heard on this device; what was already said stays, and Done still sends it.

Preconditions:
- A passage with TRANS's Version 1 of two parts, made on a phone that has not been online since (its events reached the server, its parts did not), and Back translation asked of REV. (A passage asked of REV is kept on REV's device, so with its parts uploaded they would come down before REV went offline.)
- REV's device is up to date, then airplane mode on.

Steps:
1. Open the passage and tap "Back-translate it".
2. Turn airplane mode off, and stay on the screen.
3. TRANS's phone comes online and uploads the parts. Stay on the screen.

Expected:
- Step 1: the player shows "Alpha · Version 1 · part 1", and its "Note" is off. Above the footer: "Part 1 is not on this device yet. You can say it back once the device is online.", and the big "Record part 1" is off.
- After step 2: "Part 1 has not been uploaded yet from the device it was made on. You can say it back once that device has been online.", and "Record part 1" is still off.
- After step 3, without leaving the screen, the sentence goes, and "Record part 1" and "Note" come on.
- Done with what was already said is not held (REV-036): the automated test does not say a part first, since every part of its version is away.
- A part already said keeps its pieces while it cannot be heard: the bin beside "Hear what you said" is off (amended 2026-11-25; checked by hand), and Undo still works.

---

## Answering feedback

### REV-057 Feedback said only aloud is heard before the version is kept as it is
Roles: TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Decided 2026-11-25 (LAN-317, `docs/decisions/2026-11-20-unheard-recordings-are-not-judged-or-changed.md`, amended): spoken feedback that cannot be heard on this device is not set aside from it. Typed words can be read, so feedback with them is not held.

Preconditions:
- A passage with TRANS's Version 1, its parts on the server, and REV's "needs changes" said only as a voice note, from a phone that has not been online since (the review reached the server, the voice note did not).

Steps:
1. TRANS: open the passage and tap "Hear the feedback".
2. REV's phone comes online and uploads the voice note. Stay on the screen.

Expected:
- Step 1: "This feedback was spoken, and it has not been uploaded yet from the device it was made on. Listen to it before you keep the version as it is." above "Keep it, say why", which is off. "Record a fix" is on.
- Offline with the voice note not on the device, the sentence is "This feedback was spoken, and it is not on this device. Go online and listen to it before you keep the version as it is." (checked by hand).
- After step 2, without leaving the screen, the sentence goes and "Keep it, say why" comes on.

### REV-058 Done says when the feedback it answers was said aloud and is not on this device
Roles: TRANS · Priority: P2 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- As REV-057: REV's spoken-only feedback on TRANS's Version 1, its voice note not uploaded.

Steps:
1. TRANS: open the passage, "Hear the feedback", "Record a fix".
2. Record a part and tap "Done".
3. Tap "Done, don't ask anyone".

Expected:
- Step 2: under "Answers the Peer check feedback from ...", "The spoken feedback is not on this device yet."
- Step 3 publishes "Version 2 published.": the line says so, and does not hold Done.

### REV-040 "Hear the feedback" opens what the reviewer said
Roles: TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- P-NEEDS: Version 1 by TRANS, reviewed by REV as needs changes with "Verse 18 is too fast" and a 5-second voice note, not answered (fixture).

Steps:
1. On My Work, open P-NEEDS (Luke 14:15-24).
2. Tap "Hear the feedback".

Expected:
- The record's path shows "Hear the feedback" ("Peer check · needs changes") and "Fix it, or keep it and say why" (no sub). The main button reads "Hear the feedback".
- The review opens: header "Luke 14:15-24" with ✕, an amber pill "Peer check · needs changes", REV's picture and name, "{when} · Version 1".
- A feedback card with a player "{REV-name}'s feedback" that plays the 5-second note, and "“Verse 18 is too fast”".
- "Hear Version 1, the version they heard" opens Version 1.
- The footer has "Record a fix" (primary) and "Keep it, say why".

Fixed (2026-10-13): the review's pill reads "Peer Review · needs changes", and a review opened from Versions and history is headed "Peer Review" / "Consultant Check": `ReviewDetail` (`passage.tsx`) names the kind by `kind.name`, not by its check name (`checkName`, decision 91), while the path above it says "Peer check".

### REV-041 Record a fix answers the feedback with Version 2
Roles: TRANS · Priority: P0 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- As REV-040, on the review.

Steps:
1. Tap "Record a fix".
2. Look at the workspace.
3. Delete the part with verse 18 (or the last part) and record it again, slower: speak for 4 seconds, pause, stop.
4. Tap "Done".
5. Look at the Done screen.
6. Tap "Done, don't ask anyone".

Expected:
- Step 1 opens the workspace with sub "Recording Version 2", on the "Earlier" chip, with REV's needs-changes review highlighted in amber.
- Version 1's parts are in the card, and "These are Version 1's parts. Record a new part or delete one to publish a new version." shows until something changes.
- Step 5: the row already reads "What changed" with "“Revised after the Peer check feedback.”" (prefilled, so the buttons are enabled), and a green check line "Answers the Peer check feedback from {REV-name}". Under "Next check" is the Peer check, and the main button asks for it ("Ask {usual people}", which publishes and asks in one tap), with "Done, don't ask anyone" under it.
- Step 6 shows "Version 2 published." and returns to the record.
- Afterwards, the feedback is answered: the record no longer shows "Hear the feedback", and the review shows "{TRANS-name} revised it · {when}" with "Open Version 2".
- REV, on a second device after Sync now, sees the update and can review Version 2; its Listen page shows "What changed in Version 2: Revised after the Peer check feedback.".
- Resets: P-NEEDS has Version 2 answering REV's feedback.

### REV-042 Record a fix offline
Roles: TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- P-Q2's Version 2 has REV's needs-changes feedback (REV-006).
- P-Q2 is kept on the device ("Download for offline" on its record, until it reads "On this device"): a fix starts from Version 2's parts, and a draft with a part that is not on the device is locked offline (REC-062).
- Airplane mode on.

Steps:
1. Open P-Q2, "Hear the feedback", "Record a fix".
2. Record a part, "Done", "Done, don't ask anyone".
3. Go online and wait 30 seconds.

Expected:
- The voice feedback, if not on the device, shows "Audio is not on this device yet." with a disabled player; the typed feedback still shows.
- Step 2 reads as online and publishes Version 3 answering the feedback.
- After step 3 nothing waits to upload; REV sees Version 3 and the answer.

### REV-043 Keep it, say why
Roles: TRANS · Priority: P0 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- P-Q1's Version 1 has REV's needs-changes feedback (REV-005), unanswered.

Steps:
1. Open P-Q1, tap "Hear the feedback".
2. Tap "Keep it, say why".
3. Try "Keep it".
4. Tap "Tap and say why", speak for 5 seconds, tap to stop.
5. Type "Verse 12 is at the speed the elders asked for" in "Or type it".
6. Tap "Keep it".

Expected:
- Step 2 opens a page: header "Luke 13:10-17" with sub "Keep it, say why" and a back arrow (no ✕), the heading "Keep it as it is?", "Say why. {REV-name} and the team will hear it.", a big mic "Tap and say why" and a field "Or type it".
- Step 3: "Keep it" is disabled until something is said or typed.
- Step 6 shows the toast "Kept · your reason is on the record", with no Undo, and returns to the record. History's "Undo" takes it back (REV-044).
- The record no longer shows "Hear the feedback". The review shows "{TRANS-name} kept it · {when}", the typed reason, and "Their answer, said aloud" playing the voice reason.
- REV, on a second device after Sync now, hears and reads the reason.
- No new version was made.
- Resets: P-Q1's feedback is kept (answered by keeping).

Changed (2026-10-16, decision 134): no toast offers Undo; History's Undo on the kept entry brings the feedback back.

### REV-044 Undo after keeping
Roles: TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- Right after REV-043, on P-Q1's record.

Steps:
1. Open "Versions and history" → "History" and tap "Undo" on "Kept after Peer check". Close with ✕.

Expected:
- The toast reads "Undone — the feedback is waiting again", and the entry reads "… · brought back just now".
- The record's main button is "Hear the feedback" again, and the review offers "Record a fix" and "Keep it, say why".
- A second device shows the feedback waiting again after Sync now (G10.5).
- Then keep it again (as REV-043) so later tests find it kept.

Fixed (2026-10-13), via `ctx.act`'s new `undone` argument: the toast's Undo said only "Undone." The specific line "Undone — the feedback is waiting again" (`passage.page.undone.keep`) shows only when the keep is undone from the record's history, because `ctx.act` has no way to name what an Undo brings back (`passage.tsx` `keep`, `ctx.ts`). The automated test (a fresh request for changes on P-Q1 first, since REV-043's is kept) fails there.

Changed (2026-10-16, decision 134): no toast offers Undo; History's Undo on the kept entry brings the feedback back, with its own words.

### REV-045 Keep it: a voice reason alone, and the way back
Roles: TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- P-Q2's Version 3 (REV-042), reviewed by REV as needs changes (have REV send feedback on it first), unanswered.

Steps:
1. Open P-Q2, "Hear the feedback", "Keep it, say why".
2. Tap the header's back arrow.
3. Tap "Keep it, say why" again. Android only: press the system Back button.
4. Tap "Keep it, say why" again, record a 3-second reason by voice only, tap "Keep it".

Expected:
- Step 2 returns to the review, not to the record.
- Step 3 (Android): the system Back button returns to the review too.
- Step 4: "Keep it" is enabled with only the voice reason, and saves with "Kept · your reason is on the record".
- The review shows the voice reason; the stored reason text is "Said by voice".

### REV-046 Only the author answers feedback
Roles: TREV · Priority: P2 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- A version by TRANS has unanswered needs-changes feedback (for example P-Q3 after REV-007).

Steps:
1. TREV: open P-Q3.
2. Open the review.

Expected:
- TREV holds Translate, but the version is TRANS's: the record does not offer "Hear the feedback", and the review shows no "Record a fix" or "Keep it, say why".
- TREV may still record a new version from Versions and history; that does not answer TRANS's feedback.

### REV-047 One review screen answers feedback; the older footer is unreachable
Roles: TRANS · Priority: P2 · Platforms: iOS, Android, Web · Run: Manual

Preconditions:
- Any unanswered needs-changes feedback on TRANS's latest version.

Steps:
1. Reach the review by every route: the record's main button, the path's "Hear the feedback" and "Fix it…" rows, Versions and history → reviews, the Inbox update.

Expected:
- Every route opens the same "Feedback came back" layout (REV-040) with "Record a fix" and "Keep it, say why".

Known issue (2026-10-12): `ReviewDetail` also has an older footer ("Keep it" beside "Record a fix") that opens `KeepSheet` ("Keep and send reason"). Whenever the footer would show, the newer layout is returned first, so `KeepSheet` is dead code. Nothing to fail on screen; flag it for removal.

### REV-048 Answering feedback on P-Q1 with a new version
Roles: TRANS · Priority: P2 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- P-Q1's Version 1 feedback was kept (REV-043). REV has given new needs-changes feedback on Version 1 (review it again from REV's device).

Steps:
1. TRANS: open P-Q1, "Hear the feedback", "Record a fix".
2. Change a part, "Done", "Done, don't ask anyone".

Expected:
- The Done screen lists one "Answers the Peer check feedback from {REV-name}" line for each open feedback on Version 1 (only the unanswered one here).
- Version 2 publishes and answers it.
- Resets: P-Q1 has Version 2.

### REV-049 Take back a review
Roles: REV · Priority: P0 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- TRANS published P-DRAFT and asked REV for its Peer check.

Steps:
1. Do the peer check on P-DRAFT and tap "Looks good". Open "Versions and history" → "Reviews by version", tap "Peer check from You", and tap "Undo" on the review's page.
2. Do it again and tap "Looks good". Tap the Peer check row on the path, and tap "Undo" in the sheet.
3. Close the sheet. Do it a third time, then open "Versions and history" → "History" and tap "Undo" on the review.

Expected:
- Step 1: the toast after "Looks good" has no Undo. The review's page shows "Undo" (REV's own review only); after it, "Undone.", the review reads crossed out, "undone just now", and the record offers "Do the peer check" again.
- Step 2: the sheet shows "Undo" under REV's own check (no one else sees it, decisions.md 111). After it, the row reads "Tom Translator asked you" with "Review it now".
- Step 3: "Undone." Each review taken back stays in the history, crossed out, "undone just now".
- Afterwards P-DRAFT has no peer review that counts, three taken back, and TRANS's request to REV is open: P-DRAFT is back on REV's My Work, and TRANS's "reviewed" update is gone.
- Nothing is refused by the server.

Changed (2026-10-16, decision 134): no toast offers Undo; the review's page, the step sheet's row and History each have Undo.

### REV-050 Notes on a check's help, a key word, and a reply, sent with the verdict
Roles: REV · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- COORD has written a note "What to listen for" and linked it to the Peer check (decision 91).
- On a passage nobody has recorded, TRANS added a key word "feast" (their word "big meal"), a note on the passage ("Not sure about the names"), and Version 1, with "feast" tied to it.

Steps:
1. REV: open the passage, tap "Do the peer check".
2. Hold "What to listen for" under "For Peer check", type "Ask about the names too", tap "Add a note".
3. Hold "feast" under "Key words · 1", type "Use the same word in every verse", tap "Add a note".
4. Open Background, then Notes. Tap "Reply" on TRANS's note, type "The names sound right", tap "Add a note". Close Background.
5. Tap "Feedback · 3". Tap "Next: decide", then "Looks good".

Expected:
- Steps 2 to 4: each sheet says the note goes with the review; each add shows "Added to your review."; the sheets are "Note on What to listen for", "Key word · feast" (with "big meal", TRANS's word) and "Reply to Tom". Nothing is sent.
- Step 5: Feedback lists "For Peer check · 1" with "What to listen for", "Key words · 1" with "feast" and "Replies · 1" with "Reply to Tom", each with its words. Decide shows "Feedback · 3".
- Step 5 sends the review and the three notes together. On the server each note names the review (`reviewId`) and points at the help (`material:<id>`), the key word, and TRANS's note (`replyTo`).
- Nothing is refused by the server.

### REV-060 A hold on a part or a key word adds a note on it, listed in Feedback, and it opens there
Roles: REV, TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- On a passage of one chapter nobody has recorded, TRANS added a key word "mercy" (their word "kind heart") and Version 1 (three parts), with "mercy" tied to it. Part 1 holds the passage's first two verses, Part 2 the third, Part 3 the rest.
- REV has not held anything on Listen on this phone before.

Steps:
1. REV: open the passage, tap "Do the peer check".
2. Hold "Part 1" until its sheet opens. Tap the chip of the passage's second verse, type "A word is missing here", tap "Add a note".
3. Hold "mercy" under "Key words · 1" until its sheet opens. Type "Is this the word the team uses?", tap "Add a note".
4. Tap "Feedback · 2" at the bottom of Listen.
5. Tap "Next: decide", "Needs changes", "Or type it", type "Check the first verses", tap "Send feedback".
6. TRANS: open the passage, tap "Hear the feedback". Tap "mercy" on the key word's note, then Back.
7. Tap "Part 1" on the first note.

Expected:
- Step 1: above the parts, a dark line "Hold to add a note" points down at a finger that holds Part 1 again and again (docs/decisions/2026-12-03-a-note-says-what-it-is-on.md).
- Step 2: the row fills while held; the sheet plays Part 1 and shows "Whole part" on and two verse chips. After the tap that verse's chip is on, and the line under the title reads "{passage} · Part 1 · Verse {n}". After the add, the dark line is gone for good and the small line "Hold anything to add a note" shows instead.
- Step 3: the sheet is "Key word · mercy" and shows "Their word" with "kind heart" and "Open the key word".
- Step 4: Feedback lists "Recording · 1" with "Part 1 · Verse {n}" and "Key words · 1" with "mercy", each with its words and a pencil.
- Step 5: Decide shows the same Feedback. On the server the notes point at the version's first part with the verse ("{chapter}:{n}"), and at the key word.
- Step 6: under "Notes from Peer check" the notes read "Part 1 · Verse {n}" and "Key word · mercy". "mercy" opens the key word's page with "kind heart".
- Step 7: the workspace opens with Part 1 chosen: "Record Part 1 again" is on.

### REV-061 A step makes something from an earlier step, and a check of its own checks it
Roles: COORD, REV · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- Alpha's back translation says into Swahili.
- On a passage nobody has recorded, TRANS published Version 1 (three parts), and TREV made its Swahili back translation, one piece for each part.

Steps:
1. COORD: open Alpha, then its checks, and tap "Edit".
2. Tap "Add a check". Under "Something else" type "Back translation", tap "Make something", then "Add Back translation".
3. Tap "Made from", then close the sheet. Go back to the list.
4. Tap "Review Swahili to English back translation", then "What to check", then close the sheet.
5. REV: open the passage, tap "Record Swahili to English back translation", then "Record it".

Expected:
- Step 1: each card shows by its icon what people do there, a microphone to make something and a magnifying glass to check something, with an arrow down to each step and none between checks done at the same time. The "Back translation" card shows "Swahili", what goes in, "The version" with "Alpha", and which check hears it, "Consultant check" (docs/decisions/2026-12-04-back-translation-in-stages.md).
- Step 2: the sheet has "Check something" and "Make something", and the button reads "Add Back translation". The new step's page opens with "Made from" "Back translation" with "Swahili", "Language" "English" and "Checked at" "Review Swahili to English back translation".
- Step 3: the sheet offers "The version" with "Alpha" and "Back translation" with "Swahili". On the list, the second "Back translation" card shows "English" (in from "Back translation" with "Swahili", heard at "Review Swahili to English back translation"), and "Review Swahili to English back translation" (in from "Back translation" with "English") comes right after it, before "Community check".
- Step 4: the check's page has "What to check" with "Back translation" and "English"; its sheet offers "The version", "Back translation" with "Swahili" and "Back translation" with "English", which is on.
- Step 5: the passage's rows read "Record Alpha to Swahili back translation", "Review Alpha to Swahili back translation", "Record Swahili to English back translation" and "Review Swahili to English back translation". The player above the parts reads "Swahili · Version 1 · part 1" and plays the Swahili piece for part 1, with "Trevor · drag back and forth as often as you like".
- Nothing is refused by the server.

### REV-062 Needs changes goes to the translator, or to whoever made what the check hears
Roles: TREV, REV · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- Alpha's back translation says into Swahili, then a second "Back translation" into English is made from it, with "Review Swahili to English back translation" after it, both right after the step with Back translation.
- On a passage nobody has recorded, TRANS published Version 1 (three parts). TREV made the Swahili back translation and REV made the English one from it.

Steps:
1. TREV: open the passage, tap "Review Swahili to English back translation", then "Review it now".
2. Go on to Decide and tap "Needs changes".
3. Tap "Goes to Tom".
4. Tap "Rita Reviewer". Tap "Or type it", type "Verse 3 is missing in the English.", tap "Send feedback".
5. REV: open the passage and tap "Record it again".

Expected:
- Step 1: Listen plays the English and "Play the Swahili it was made from", each named by its language.
- Step 2: "What should change?" reads "Say it in your words. Tom will hear it." and has the small link "Goes to Tom".
- Step 3: the sheet "Who changes it?" has "Tom Translator" (Version 1) on, and "Rita Reviewer" (Back translation).
- Step 4: the line reads "Say it in your words. Rita will hear it." and the link "Goes to Rita". Sending shows "Feedback sent to Rita Reviewer". On the server the review names the English (`of`), and TRANS has no feedback to answer.
- Step 5: the workspace shows "Trevor Both asks for changes · Review Swahili to English back translation" with "Verse 3 is missing in the English." above the parts, which still play the Swahili.
- Nothing is refused by the server.

### REV-079 A note alone, sent to whoever made the back translation
Roles: TREV, REV · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- As REV-062.

Steps:
1. TREV: open the passage, tap "Review Swahili to English back translation", then "Review it now". Tap the player's "Note", type "The end is missing in the English.", tap "Add a note".
2. Go on to Decide, tap "Needs changes", "Goes to Tom", then "Rita Reviewer". Tap "Send feedback" with nothing more said.
3. REV: open the passage and tap "Record it again".

Expected:
- Step 2: "Feedback sent to Rita Reviewer". On the server the review names the English (`of`) and has no comment.
- Step 3: above the parts, "Trevor Both asks for changes · Review Swahili to English back translation", then "Notes from Review Swahili to English back translation" with the note and what it is on. The note is only read or heard there: it has no "Reply" and opens nothing.
- Nothing is refused by the server.

### REV-063 By default needs changes from that check goes to the translator
Roles: TREV, TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- As REV-062.

Steps:
1. TREV: open the passage, tap "Review Swahili to English back translation", then "Review it now", go on to Decide and tap "Needs changes".
2. Tap "Or type it", type "Verse 3 is missing.", tap "Send feedback".
3. TRANS: open the passage.

Expected:
- Step 2: "Feedback sent to Tom Translator". On the server TRANS answers it, and nobody else has feedback to answer.
- Step 3: the main button reads "Hear the feedback".
- Nothing is refused by the server.

### REV-064 A step's language: the organization's languages first, then the team's, and an unlinked one is linked later
Roles: COORD · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Decided 2026-12-08 (docs/decisions/2026-12-08-a-steps-language-links-to-the-language-list.md): a step's language is kept as an organization's language is, linked to the language list when the list has it.

Preconditions:
- As REV-061, with the English step and its check. The team also reads Swahili. The English step's language was typed as "Anglais" and is not linked.

Steps:
1. COORD: open Alpha's Checks, open "Back translation" (Anglais), tap "Language".
2. Tap "Link it".
3. Where the stack has the language list: pick English.
4. Open "Language" again and pick "Bravo".

Expected:
- Step 1: under the organization's name, Bravo (not Alpha, the step's own language); under "Reference material", English and Swahili; last, "Anglais", picked, with "Not linked yet", and "Link it".
- Step 2: the search field holds "Anglais".
- Step 3: the step keeps the name "Anglais" and is linked to English (`produces.languoid.code` is "eng"); English is picked in the sheet.
- Step 4: the Language row reads Bravo.
- Nothing is refused by the server.

### REV-070 A reviewer who knows French sees French helps and the French Bible first
Roles: REV, COORD, ADMIN · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Decided 2026-12-04 (docs/decisions/2026-12-04-each-person-sees-their-languages-first.md): each person's own helps and Bibles come first; the others wait under Other languages; nothing is hidden.

Preconditions:
- The organization has notes and a Bible in English, French and Swahili; the Bibles are offered to every language, and COORD put the three notes on the Peer check.
- P-SUBMITTED is asked of REV for the Peer check.

Steps:
1. REV: open Me. Tap "Languages I know".
2. Tap "Another language", then tap it again.
3. Tap the "French" pill (+), tap the × beside "English", tap "Done".
4. Open P-SUBMITTED, tap "Do the peer check".
5. Tap "Other languages".
6. Tap "Background", then the Bible's name.

Expected:
- Step 1: the row reads "English" (the app's language). In the sheet, the list holds "English" with no ×; the other languages are pills with +.
- Step 2: the common languages (Spanish and others) show as pills with +, with a search under them; the second tap takes them away.
- Step 3: "French" moves up into the list with an ×; "English" goes down to the pills with +. Me's row reads "French".
- Step 4: under "For Peer check", "Notes de traduction" comes first, then "Other languages" with 2.
- Step 5: "Translation notes" and "Maelezo ya tafsiri" show under it.
- Step 6: Background opens on "Bible de test" (BDT); its list shows BDT first, then "Other languages".

### REV-071 A reviewer of the same check who knows Swahili sees Swahili first
Roles: TREV · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- As REV-070. TREV is one of the Peer check's people.

Steps:
1. TREV: open Me, tap "Languages I know", tap the "Swahili" pill (+), tap the × beside "English", tap "Done".
2. Open P-SUBMITTED, tap "Do the peer check", then "Background".

Expected:
- Step 2: under "For Peer check", "Maelezo ya tafsiri" comes first, then "Other languages"; "Notes de traduction" is not shown until Other languages is tapped. Background opens on "Biblia ya majaribio" (BYM).

### REV-072 Someone who chose no language sees the app's language, and the choice follows the account
Roles: COORD, REV · Priority: P2 · Platforms: iOS, Android, Web · Run: Auto

Steps:
1. COORD: open Me.
2. Sign in as REV on another device (after REV-070).

Expected:
- Step 1: "Languages I know" reads "English".
- Step 2: the account's languages are French: the server's `get_user_state` gives `languagesKnown` ["fra"], which a new phone keeps.
