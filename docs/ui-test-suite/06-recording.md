# 06 · Recording

The recording workspace (`workspace`): the reference on top, the recorder
below, voice detection that keeps each part by itself (decision 125), verse
labels on parts (decision 82), several drafts (decision 83), Done as a
screen inside the workspace, and what happens when the field interrupts a
recording.

Read with [the README](README.md): the global preconditions G1 to G10, the
fixture and the role matrix apply to every test here.

Code under test: `src/screens/translate.tsx` (Workspace),
`src/simple/{recorder,publish,reference,verseParts,model,parts}.tsx`,
`src/recording/*`, and the
passage record's published page (`src/screens/passage.tsx`).

**Order and shared state.** Tests run in number order. REC-011 publishes
Version 1 of P-NEW and REC-016 publishes Version 2 of it; later tests in
this file, and REV tests that say so, start from that state. P-Q1 to P-Q4
are used where a test needs a passage nobody has touched. When a test is run
alone, bring its passage to the state its Preconditions name by following
the test that creates it.

**Words used here.**
- "The record" is the passage record (`passage_record`).
- "Speak for N seconds" follows G8.
- A "part" is one stretch of speech that voice detection kept by itself.
  Voice detection asks a speech model whether the sound is speech (decision
  135). The test microphones (G8's tone, the web suite's tones) are not
  speech to it, so the web suites' builds leave the model out
  (`NO_SPEECH_MODEL=1`) and parts follow the level alone. The phones always
  carry the model: the flows tagged `voice` make no parts until G8 plays a
  recorded voice.
- `{TRANS-name}` and similar are the fixture accounts' display names.

---

## Opening the workspace

### REC-001 Record opens the workspace for a passage nobody has recorded
Roles: TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- P-NEW is not started (fixture).

Steps:
1. On My Work, tap P-NEW (Luke 13:1-9) in "Next for you", or open it from the Map.
2. On the record, tap "Record". If the main button reads "Study" (the passage has a study guide), tap the "Record" step row under it instead.

Expected:
- The workspace opens. Header title "Luke 13:1-9", sub "Recording Version 1", a ✕ ("Close") on the left. There is no Save button (decision 127); the saved mark on the right shows nothing until a part is kept.
- The divider sits at half: the reference on top, the recorder below.
- The chips over the reference show at least "Bible", "Key words" and "Notes". "Earlier" is not shown, because nothing has been recorded or reviewed yet.
- The "Bible" chip is selected.
- The recorder shows a lit card "Part 1" with "Recording next".
- No line explains it (decision 124). There is no "Set up the microphone" link (LAN-82).
- The footer shows "Part 1" on the left, the big red button (accessibility label "Record") in the middle, and "Done" on the right, dimmed and disabled.
- The passage record is unchanged (nothing is written by opening the workspace).

### REC-002 My Work's Start opens the same workspace
Roles: TRANS · Priority: P2 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- P-NEW and P-Q1 to P-Q4 are not started, and COORD's requests to record them are open (fixture). The newest request leads "Next for you" (P-Q4 in the fixture, which asked P-NEW first).

Steps:
1. On My Work, find the "Next for you" card (one of P-NEW, P-Q1 to P-Q4).
2. Tap its "Start".
3. If the record opens, tap "Record" (or the "Record" step row).

Expected:
- The workspace for that passage opens with sub "Recording Version 1".
- Choose the "Notes" chip: COORD's request shows at the top of the notes: "Cora Coordinator asked", with no due date (decision 126).
- Tapping ✕ returns to the screen the test came from (My Work or the record), and nothing is written.

### REC-003 Continue recording opens the draft already on the device
Roles: TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- P-DRAFT has TRANS's draft with two parts and no version (fixture).

Steps:
1. Open P-DRAFT (Luke 14:1-14).
2. Tap "Continue recording".

Expected:
- The record's main button reads "Continue recording", and its Record step says "Your parts are recorded, not published yet."
- The workspace opens with sub "Recording Version 1".
- The recorder shows one card "Parts 1–2" with "2 parts · {total length}" and a play button "Play Parts 1–2". The parts show under it at every size of the pane (decision 133), so its toggle reads "Hide the parts" ("Show the parts" when folded).
- The footer reads "Part 3", and "Done" is enabled.
- The "Tap the red button and speak…" hint is not shown.

### REC-066 In Burmese, the parts cards keep room round their two lines
Roles: TRANS · Priority: P2 · Platforms: iOS, Android, Web · Run: Auto

LAN-653: a Burmese line is almost twice as tall as a Latin one, and the second line of the next part's card ran into the card's border.

Preconditions:
- As REC-003, with the app in Burmese.

Steps:
1. Open P-DRAFT and tap its main button ("Continue recording").
2. Tap the arrow on the parts' card, "Hide the parts".

Expected:
- The next part's card (Part 3, "Recording next") and the closed card of the parts show both their lines whole, with room between the words and the border above and below. The web test gives the titles the height a Burmese font draws, since the machine may have none.

---

## Recording parts

### REC-004 Record parts with voice detection
Roles: TRANS · Priority: P0 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- REC-001's workspace for P-NEW is open, with nothing recorded.

Steps:
1. Tap the red "Record" button.
2. Speak for 4 seconds, then stay silent for 2 seconds.
3. Speak for 4 seconds, then stay silent for 2 seconds.
4. Speak for 3 seconds, then stay silent for 2 seconds.
5. Tap the red button again ("Stop recording").
6. Tap the check, "Done".

Expected:
- After step 1 the button turns to a stop button (accessibility label "Stop recording"), and the red recording view opens with no part named at its top (decision 124, amended 2026-11-01). The Undo and Redo arrows left of the red button are out of the way while it records (decision 133).
- The lit card reads "Listening for you · pause between parts" while silent, and "Recording…" with a moving level meter while speaking.
- Each pause ends a part. Within 2 seconds of each pause the card above counts it: "Part 1", then "Parts 1–2", then "Parts 1–3", and the lit card moves to the next part number.
- After step 5 the session is still open (decision 129): the pane says "Stopped", the waveform shows the three parts boxed and numbered 1, 2 and 3, its status reads "3 parts so far" to a screen reader, the button reads "Record", and the footer has no "Done" (the recording view's check is the only one).
- After step 6 the card reads "Parts 1–3" with "3 parts · 0:1x" (about 11 seconds in total), and the footer reads "Part 4" in grey.
- The footer's "Done" is enabled.
- The saved mark in the header ends on its check ("Saved") once the parts are kept.
- No part is shorter than 1 second, and no part is empty.
- Afterwards, on the record, the main button reads "Continue recording" and the Record step says "Your parts are recorded, not published yet."
- On a second device signed in as COORD, after Sync now, P-NEW's record says "Some parts are recorded, not published yet." (the draft is on the record; G10.4).

Decided (2026-10-13), the docs were stale: decision 71's amendment of 2026-10-08 ("the recording workspace, Publish, the study and microphone setup now follow the agreed images") makes the lit part card and its meter the agreed recording view; the full-screen voice-detection panel (`VadPanel`) is back translation's. This test checks the lit card and the meter.

Changed (2026-10-16, decision 124): while recording, the pane below the divider is the red recording view (`RecordingView.tsx`) in the workspace and in back translation alike: its top row names the part being said ("Part 2", with its verses when it fills a place), the time and a check, Done; the live waveform fills the rest. Its label reads "Part 2. Recording…" or "Part 2. Listening for you · pause between parts"; the parts card returns when recording stops.

Changed (2026-11-01, decision 124 amended): the recording view's top row names no part. After Stop it named the next part to record ("Part 2" over the box numbered 1), so it read as the wrong number. The top row now says how the recording stands (recording, listening, stopped) beside the time and Done, and the boxes carry the numbers. Screen readers hear "Listening for you. 3 parts so far", and the tests count parts from that while the card is away.

Changed (2026-10-16, decision 129): Stop no longer ends the session. Its parts stay boxes on the waveform, to hear, move or drop (REC-053), and are cut and saved, in order, when the session is left: Done, leaving the screen, or on a phone the next launch after a crash.

Fixed (2026-10-13), G10.3: on the web a part recorded while uploads are held back (they wait while the microphone is open) sometimes goes up only at the upload worker's next one-minute tick, so "waiting to upload" can stay above 0 for up to a minute after stop. Fixed in part (2026-10-13): the workspace asks for an upload when a session ends and after publishing (`translate.tsx`); the rest is in `useLanguage.ts` / the transfer worker. The web suite records it as a soft failure naming the recordings.

### REC-005 Parts can be heard together and one by one
Roles: TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- P-NEW has TRANS's draft with three parts (REC-004).

Steps:
1. In the workspace, tap the play button on the "Parts 1–3" card ("Play Parts 1–3").
2. While it plays, tap it again ("Pause").
3. Look at the parts under the card (they show by themselves).
4. Tap Part 2's play button ("Play Part 2").
5. Tap "Hide the parts", then "Show the parts".

Expected:
- Step 1 plays the three parts one after another, without gaps longer than half a second between them.
- Step 2 pauses playback.
- In step 3, each part is a row that reads as a voice message: its verse space on the left (decision 82), a play button, the part's sound as bars with its length ("0:04", "0:04", "0:03"), and the grip (six dots, decision 136 as amended for LAN-132) at the right end. No row shows a name or a bin: a part is deleted by sliding its row aside to its bin, or from the sheet that holding its verse space opens ("Delete Part 2"; decision 82).
- Step 4 plays Part 2 only, its bars filling from the left as it plays.
- Step 5 folds the rows into the card and opens them again.
- No playback starts the microphone. The record button stays "Record".

### REC-006 What was recorded is clear and complete
Roles: TRANS · Priority: P1 · Platforms: iOS, Android · Run: Device

Preconditions:
- A quiet room. The person reads Luke 13:1-3 aloud in three sentences, pausing about a second between them.

Steps:
1. Open P-Q1 (Luke 13:10-17) and tap "Record" to open the workspace.
2. Tap the red button and read the three sentences, pausing between them.
3. Tap stop.
4. Play each part.

Expected:
- Three parts, one per sentence.
- No part cuts off the first or last syllable.
- No part has a click, a gap or a stutter where the device switched between listening and recording.
- The volume is even from part to part.
- Resets: P-Q1 now has TRANS's draft. Delete it from Versions and history before a fresh run.

### REC-007 Delete a part, then Undo and Redo
Roles: TRANS · Priority: P0 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- P-NEW has TRANS's draft with three parts (REC-004).

Steps:
1. In the workspace, look at the parts (tap "Show the parts" if they are folded).
2. Slide Part 2's row to the left, then tap the row. Slide it to the right and tap the red bin it shows ("Delete Part 2").
3. Close the workspace with ✕, then open it again with "Continue recording".
4. Tap the Undo arrow left of the red button.
5. Tap the Redo arrow beside it, then Undo again.

Expected:
- In step 2, sliding either way shows a red bin behind the row and stops there; a tap on the row closes it and nothing is deleted. Only a tap on the bin deletes. No + mark lies on the bin: slid left, the row has none on the lines above and below it until it closes (in Arabic, slid right).
- After step 2 no toast shows. Part 2's place stays, numbered ("Record Part 2 here"), as a pill with space around it, and the card reads "Parts 1–3, 2 parts". The Undo arrow is dark (its label "Undo: Part 2 deleted."), Redo is grey.
- After step 3 Undo is still dark: the history is kept with the draft on this phone, through leaving the screen and the app being closed, until the draft is published or deleted.
- After step 4 the card reads three parts again, in the original order, and Part 2 is shaded faintly red. Redo is dark. Playing Part 2 plays the second sentence again.
- Step 5 deletes Part 2 again, then brings it back. Each Undo and Redo is a new change on the record, never a removed one.
- Every step is on the record: a second device, after Sync now, shows the same three parts in the same order (G10.4, G10.5).

Changed (2026-10-16, decision 133): no toast offers an Undo that runs out; the recording screen has its own Undo and Redo.
Changed (2026-10-16, decision 136): a part is deleted by sliding its row to its bin; no row has a bin of its own.

### REC-008 Parts cannot be deleted while recording
Roles: TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- P-NEW has TRANS's draft with three parts.

Steps:
1. In the workspace, look at the parts (tap "Show the parts" if they are folded).
2. Tap the red button to start recording, and stay silent.
3. Look for Part 1's verse space, its play button and its bin.
4. Tap stop.

Expected:
- While recording, the pane under the divider is the recording view (LAN-83): the parts list is not on screen, so no verse space, play button or bin can be reached; its ✕ ("Throw away this recording") asks before it throws the recording away. No sheet opens, no toast shows, and no part is removed.
- While recording the footer has no "Done" (the recording view's check is Done); afterwards it is back and the saved mark shows its check.
- After step 4 every control is back and enabled, and the draft still has three parts.

### REC-009 Deleting the only part leaves nothing to publish
Roles: TRANS · Priority: P2 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- P-Q2 (Luke 13:18-21) is not started.

Steps:
1. Open P-Q2 and tap "Record" (or the Record step row).
2. Record one part: speak for 3 seconds, then stop.
3. Slide Part 1's row aside and tap its bin.
4. Tap the Undo arrow left of the red button.

Expected:
- After step 3 the parts card is gone, the lit card reads "Part 1", and "Done" is disabled. No toast shows.
- After step 4 Part 1 is back, shaded, and "Done" is enabled.
- Resets: P-Q2 now has TRANS's draft.

### REC-010 Leaving keeps the draft, and the mark says so
Roles: TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- P-NEW has TRANS's draft with three parts, and it is TRANS's only draft of P-NEW.

Steps:
1. In the workspace, look at the header.
2. Tap ✕.
3. On the record, tap "Continue recording".

Expected:
- Step 1: the saved mark on the right of the header shows its check ("Saved"); there is no Save button (decision 127).
- Step 2 returns to the record with no toast. Nothing is lost: every part was already kept when it was recorded.
- Step 3 opens the same three parts.

---

## Publishing

### REC-011 Done, then ask the usual people for the peer check
Roles: TRANS · Priority: P0 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- P-NEW has TRANS's draft with three parts (REC-004 and REC-007).
- Online.

Steps:
1. In the workspace, tap "Done".
2. Look at the Done screen without changing anything.
3. Tap "Ask {usual target}".

Expected:
- Step 1 opens the Done screen inside the workspace (decision 127). Header title "Luke 13:1-9", sub "Version 1", with ✕.
- A player for the whole version, titled "Version 1", with the sub "3 parts · 0:11 · recorded with the {abbr} Bible" (the Bible's abbreviation, when one is offered).
- A row "Say something about it" with the sub "Optional · the team hears it with this version". The row has no amber border.
- "Next check", with a card for each check that comes next ("Peer check" and "Back translation", decision 91) and its people (in the fixture "Trevor Both, Rita Reviewer"). No sentence explains publishing.
- The footer offers "Ask {usual target}" (in the fixture "Ask the Peer check team"), enabled, then the quiet link "Someone else", then "Done, don't ask anyone", a button of its own (LAN-136).
- Step 3 publishes Version 1 and asks for the peer check in one write: the toast reads "Sent to {target} — anyone on it will see it on My Work" (a team) or "Sent to {target} — they will see it on My Work" (a person), with no Undo: the asking is taken back from History ("Withdraw"), the version is not (decision 134).
- It returns to the record's path; there is no "Version 1 published" page.
- The draft is gone from Versions and history; Version 1 is listed under "Published" with "Latest".
- Within 30 seconds, Sync shows nothing waiting to upload (G10.3). On a second device as REV, after Sync now, P-NEW's record shows Version 1 and its audio plays.
- Resets: P-NEW now has Version 1 by TRANS, and its Peer check is asked.

### REC-012 After Done, the record says who was asked, and they find it on My Work
Roles: TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- REC-011 has just finished P-NEW's Version 1 and asked for its Peer check; the record shows.

Steps:
1. Look at the record's path.
2. As REV, on a second device, Sync now and open My Work.

Expected:
- The Record step reads "Version 1 · Published just now · asked {target}". There is no Done step.
- The record does not offer "Ask for the peer check" again.
- REV finds P-NEW on My Work as a Peer check to do.

### REC-013 Done's ✕ and Android back return to the workspace and keep everything
Roles: TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- P-Q2 has TRANS's draft with one part (REC-009).

Steps:
1. Open P-Q2's workspace and tap "Done".
2. Tap "Say something about it", type "Draft for the team", tap "Done".
3. Tap ✕.
4. Tap "Done" again.
5. Android only: press the system Back button.

Expected:
- Step 3 returns to the workspace, not the record. The part is still there, and nothing was published.
- After step 4 the Done screen opens with what was typed kept (decision 127): the row reads "What you said about it" with "“Draft for the team”".
- Step 5 returns to the workspace too; it never leaves past it.
- No version exists on the record.

### REC-014 Say something about Version 1 by voice
Roles: TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- P-Q2 has TRANS's draft with one part.

Steps:
1. In P-Q2's workspace, tap "Done".
2. Tap the row "Say something about it".
3. In the sheet "Say something about it" (sub "Anything the team should know. They hear it with this version."), tap "Say it", speak for 3 seconds, tap to stop.
4. Tap "Done".
5. Tap "Done, don't ask anyone".

Expected:
- After step 4 the row reads "What you said about it" with the sub "Voice note", and its icon is a green check.
- Step 5 shows "Version 1 published." and asks nobody: the record's main button reads "Ask for the peer check".
- On the record, Versions and history → Version 1 plays the voice note with the version.
- REV, on a second device, hears the voice note on Version 1 after Sync now.
- Resets: P-Q2 now has Version 1.

### REC-015 A note at a moment of the version, while publishing
Roles: TRANS · Priority: P2 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- P-Q3 (Luke 13:22-30) has TRANS's draft with two parts (record them as in REC-004).

Steps:
1. In P-Q3's workspace, tap "Done".
2. Play the version, and at about 0:05 tap "Note" on the player.
3. In the sheet, type "verse 24 needs a slower pace", tap "Done".
4. Tap ✕ without publishing.

Expected:
- Step 2 pauses nothing that matters and opens the sheet with its text field already holding "At 0:05: ".
- After step 3 the row reads "What you said about it" with the sub "“At 0:05: verse 24 needs a slower pace”".
- Step 4 returns to the workspace and publishes nothing.

### REC-016 Version 2 needs "what changed"
Roles: TRANS · Priority: P0 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- P-NEW has Version 1 by TRANS (REC-011), and TRANS has no draft of it.

Steps:
1. Open P-NEW. Open Versions and history and tap "Edit" on Version 1. (Once a version is published, the Record step row opens that version, not the workspace.)
2. Look at the workspace before recording.
3. Record one more part: speak for 3 seconds, then stop.
4. Tap "Done".
5. Look at the row under the player, and at the footer.
6. Tap the row, type "Added verse 9 again, slower", tap "Done".
7. Tap "Done, don't ask anyone".

Expected:
- Step 1 opens the workspace with sub "Recording Version 2" and Version 1's parts already in the card.
- Step 2 shows "These are Version 1's parts. Record a new part or delete one to publish a new version.", and "Done" is disabled.
- After step 3 that line is gone, the card counts one more part, and "Done" is enabled.
- Step 5: the row reads "Say what changed" with the sub "Needed · since Version 1, so the team knows what to listen for", with an amber border. The footer's "Ask …" and "Done, don't ask anyone" are disabled.
- The sheet opened in step 6 is titled "What changed?" with the sub "Since Version 1. The team hears it with this version.", and its voice button reads "Say what changed".
- After step 6 the row reads "What changed" with "“Added verse 9 again, slower”", and the footer's "Ask …" is enabled.
- Step 7 shows "Version 2 published." and returns to the record.
- Afterwards, Versions and history lists Version 2 as latest and Version 1 under it. Version 1 is unchanged (decision 83: a published version never changes).
- A reviewer opening Version 2 for review sees "What changed in Version 2:" followed by the typed note (REV-010).
- Resets: P-NEW now has Version 2.

### REC-017 What changed can be said instead of typed
Roles: TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- P-Q2 has Version 1 by TRANS (REC-014).

Steps:
1. Open P-Q2's Versions and history and tap "Edit" on Version 1 (it opens Version 1's parts).
2. Record one more part, then tap "Done".
3. Tap "Say what changed", tap "Say what changed" in the sheet, speak for 3 seconds, stop, tap "Done".
4. Tap "Done, don't ask anyone".

Expected:
- After step 3 the row reads "What changed" with the sub "Voice note", and the footer's "Ask …" is enabled with nothing typed.
- Step 4 shows "Version 2 published.".
- REV's review of Version 2 shows "What changed in Version 2: said in a voice note" and a "Play what changed" button that plays it.

### REC-018 Changing a published version's parts makes a new draft
Roles: TRANS · Priority: P2 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- P-Q2 has Version 2 by TRANS, with at least two parts.

Steps:
1. Open P-Q2's Versions and history and tap "Edit" on Version 2 (it opens Version 2's parts, sub "Recording Version 3").
2. Delete the last part (hold its verse space, "Delete Part 2").
3. Tap ✕.

Expected:
- After step 2 "Done" is enabled, because the list differs from Version 2, and the saved mark shows its check.
- Step 3 goes back to where the workspace was opened from (the Versions page), with the draft kept.
- Version 2 still has all its parts when played from Versions and history.
- Versions and history shows "Your draft" with one fewer part than Version 2. ("from Version N" is added only when the draft started from a version other than the latest; Version 2 is the latest.)

### REC-019 Several drafts of one passage
Roles: TRANS · Priority: P2 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- P-Q2 has TRANS's draft from REC-018.

Steps:
1. Open P-Q2. Open "Versions and history" and tap "New version".
2. Record one part, then tap ✕.
3. Go back to the record, then open "Versions and history".

Expected:
- Step 1 opens an empty workspace with the header sub "New draft"; once its first part is kept it reads "Draft 2" (the person now keeps more than one).
- Step 2 goes back to the Versions page, which lists "Your drafts" with both (the saved mark had shown the part kept).
- In step 3 the record still leads with "Ask for the peer check" (Version 2 is not asked yet), so "Continue recording" is not offered; Versions and history lists "Your drafts" with both, each with play, Edit, Done and Delete. (Record with several drafts opening this page is PASS-059's.)
- Deleting one asks first ("Delete {name}?", with Delete and Cancel; decision 124). Once deleted it shows "{name} deleted." with no Undo (decision 134), and the other draft stays.

---

## Microphone permission

### REC-020 Microphone permission refused
Roles: TRANS · Priority: P0 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- Fresh install (G4), so the app has not asked for the microphone yet.
- P-Q4 (Luke 13:31-35) is not started.

Steps:
1. Open P-Q4 and tap "Record" (or the Record step row).
2. Tap the red button.
3. When the system asks for the microphone, choose "Don't Allow" (iOS), "Don't allow" (Android) or "Block" (Chrome).
4. Tap the red button again.

Expected:
- After step 3 the recorder shows "Microphone permission is required." in place of a part.
- The button returns to "Record". No part is made, and "Done" stays disabled.
- Step 4 shows the same message again without a crash. On iOS and Android the system does not ask a second time.
- The app does not hang: ✕ still returns to the record, and nothing is written.
- Automation: phones, `apps/mobile/test/maestro/flows/REC-020.yaml` (Maestro grants permissions at launch, so the app is started again with the microphone denied). Web, `e2e/ui/06-recording-mic.spec.ts`: Chrome runs with `--use-fake-ui-for-media-stream`, which answers every prompt "Allow" even with the site's permission set to denied through DevTools, so "Block" is the page's microphone refusing (getUserMedia fails with NotAllowedError, as after a person blocks it).

### REC-021 Recording works once the microphone is allowed in Settings
Roles: TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- REC-020 has just refused the microphone.

Steps:
1. Leave the app. In the system Settings (iOS, Android) or the site's settings (Chrome), allow the microphone for LangQuest.
2. Return to the app (on the web, reload the page and reopen P-Q4's workspace).
3. Tap the red button, speak for 3 seconds, then stop.

Expected:
- The error message is gone once recording starts.
- One part is recorded, and "Done" is enabled.
- On Android, if the app restarts when the permission changes, it reopens without a crash and P-Q4's workspace opens normally.

### REC-022 Microphone permission taken away while the app is in the background
Roles: TRANS · Priority: P2 · Platforms: iOS, Android · Run: Device

Preconditions:
- The microphone is allowed. P-Q4's workspace is open with one part.

Steps:
1. Leave the app. In system Settings, turn the microphone off for LangQuest.
2. Return to the app (Android may restart it).
3. Open P-Q4's workspace and tap the red button.

Expected:
- "Microphone permission is required." shows. No crash, no crash screen.
- The earlier part is still in the draft.

---

## Interruptions and field conditions

### REC-023 The app killed mid-recording keeps every part that ended
Roles: TRANS · Priority: P0 · Platforms: iOS, Android · Run: Auto

Preconditions:
- P-Q3 has TRANS's draft with two parts (REC-015).
- `adb shell am force-stop` (Android) or `xcrun simctl terminate` (iOS) is ready, or Maestro's `killApp`.

Steps:
1. Open P-Q3's workspace and tap the red button.
2. Speak for 3 seconds, pause 2 seconds (a third part ends), speak for 3 seconds, pause 2 seconds (a fourth part ends).
3. Start speaking again, and while speaking, kill the app.
4. Launch the app again and open LANG-A's map.
5. Open P-Q3 and tap "Continue recording".

Expected:
- The app starts without a crash and without a "This screen could not open" screen.
- Within 30 seconds of opening the language, the draft holds four parts: the two from before and the two that ended in step 2.
- No part appears twice, and no part is empty or silent.
- Each part plays.
- Within 30 seconds online, Sync shows nothing waiting to upload, and a second device sees four parts after Sync now.

Phones: `apps/mobile/test/maestro/flows/REC-023.yaml`, on P-T (which no other phone flow touches; it starts empty, so the parts that ended are "Parts 1–2").

Known issue (2026-10-12), still open 2026-10-13: the part being spoken when the app is killed (step 3) is lost. A part is written to the recording journal only once voice detection ends it (`useTakeDelivery.ts` `deliver`), so audio still being captured has no journal entry to resume. The fix is native: the microphone module (`modules/microphone-energy`) keeps the open segment in memory; it would have to stream it to a staging file named in the journal when the segment starts, so a restart can ingest what was captured. The test passes if every part that ended before the kill is kept exactly once; it records the lost in-progress part as this known issue.

### REC-024 A part killed while it was being saved is finished on the next launch
Roles: TRANS · Priority: P1 · Platforms: iOS, Android · Run: Device

Preconditions:
- P-Q3 has TRANS's draft with four parts.
- A slow device, or Android's "Don't keep activities" with a large part, so that saving takes a moment.

Steps:
1. In P-Q3's workspace, record one part of about 60 seconds, then tap stop.
2. Within half a second of tapping stop, kill the app.
3. Launch the app and open LANG-A's map, then P-Q3, then "Continue recording".

Expected:
- The 60-second part is in the draft, once, and plays to the end (the journal finished its save: `recordingJournalModel.ts` resumes by recording id).
- No duplicate part, and nothing waits to upload after 30 seconds online.
- If the audio file itself was lost (the device never wrote it), the part is absent and the app does not crash; the journal keeps the entry and does not show an error on every launch.

### REC-025 Web: closing the tab while recording asks first
Roles: TRANS · Priority: P1 · Platforms: Web · Run: Auto

Preconditions:
- P-Q3's workspace is open in Chrome.

Steps:
1. Tap the red button and speak for 3 seconds without pausing.
2. Close the tab (or reload) while still speaking.
3. Cancel the browser's "Leave site?" dialog.
4. Pause for 2 seconds, tap Done, then reload the page and open P-Q3's workspace.
5. Tap the red button again; once a part has ended, tap Done, then close the tab outright, the way a browser that is killed does (no dialog), and open LangQuest again in the same browser and P-Q3's workspace.

Expected:
- Step 2 shows Chrome's "Leave site?" (or "Reload site?") dialog, because recording is in progress.
- After step 3 recording continues.
- After step 4 the part spoken in steps 1 to 4 is in the draft.
- With the recorder idle and nothing waiting to send, closing the tab (or reloading) shows no dialog. (While work waits to send, the web's leave guard asks too, `storageGate.tsx` `useLeaveGuard`; that is intended.)
- After step 5 the part kept when the session was left is in the draft, once (the web keeps its files in the browser; `recordingJournal.ts`).
- Changed (2026-10-16, decision 129): on the web a session not yet left lives in the page, so the browser asks before the tab closes; a tab killed outright before Done loses that session's parts. A phone keeps them in its journal (REC-023).
- Note: on the web, a part that ended but had not yet been stored in the browser before a reload is lost (`recordingJournal.ts`: a blob URL does not outlive the page). This is expected on the web.

### REC-026 Putting the app in the background stops recording and keeps the last part
Roles: TRANS · Priority: P1 · Platforms: iOS, Android · Run: Auto

Preconditions:
- P-Q3's workspace is open. (The phone flow, `flows/REC-026.yaml`, uses P-DRAFT, which no other phone flow touches.)

Steps:
1. Tap the red button and speak for 4 seconds without pausing.
2. While still speaking, press Home (swipe up on iOS).
3. Wait 10 seconds, then return to the app.

Expected:
- Recording has stopped on return: the button reads "Record" and the pane says "Stopped" (decision 129: the session is still open, its parts boxes on the waveform).
- After Done, the part spoken before step 2 is in the draft, as the last part, and plays.
- No part is recorded while the app was in the background (the 10 seconds are not in the draft).
- The OS's "microphone in use" indicator (iOS orange dot, Android green dot) goes off within 2 seconds of step 2.

### REC-027 Pulling down Control Center or the notification shade while recording
Roles: TRANS · Priority: P2 · Platforms: iOS, Android · Run: Device

Preconditions:
- P-Q3's workspace is open.

Steps:
1. Tap the red button and speak for 3 seconds.
2. Pull down Control Center (iOS) or the notification shade (Android), wait 3 seconds, close it.
3. Speak for 3 seconds, pause 2 seconds, then tap stop if still recording.

Expected:
- iOS: the app becomes inactive, so recording stops at step 2 and the part so far is kept in the open session (Done saves it, decision 129). After step 2 the button reads "Record"; step 3 records nothing until the person taps the button again.
- Android: the app stays active, recording continues, and the speech in step 3 becomes a part.
- On both, no part is lost, none is duplicated, and there is no crash.
- If iOS stopping on Control Center is judged a problem in the field, report it against `useRecorder.ts` (it stops on any AppState other than "active").
- A Maestro flow drives the gestures on a simulator or emulator and checks the recorder's state (`flows/REC-027.yaml`, on P-DRAFT); a person confirms the audio on a device.

### REC-028 A phone call during a recording
Roles: TRANS · Priority: P1 · Platforms: iOS, Android · Run: Device

Preconditions:
- A real phone with a SIM, and a second phone to call it.
- P-Q3's workspace is open.

Steps:
1. Tap the red button and speak for 3 seconds.
2. Call the phone from the second phone. Answer, talk for 10 seconds, hang up.
3. Return to LangQuest.

Expected:
- Recording stops when the call comes in. The part spoken before the call is kept and plays.
- Nothing from the phone call (either voice) is in the draft.
- On return the recorder is idle ("Record"), and tapping it records normally.
- No crash, and no "A part did not save." message.

Known issue (2026-10-12), suspected: the recorder stops only on app state changes (`AppState`), and nothing handles the audio session being interrupted or losing audio focus. On Android an incoming call screen may leave the app "active", so the detector may keep running on a muted microphone, or fail with "The microphone could not start." on return. Record what happens on each platform. Reviewed 2026-10-13: still open, and only a device run can tell. A fix belongs in the native microphone module (`modules/microphone-energy`: iOS `AVAudioSession.interruptionNotification`, Android audio-focus loss), emitting an event `useRecorder.ts` stops on as it does for AppState.

### REC-029 A Bluetooth headset's microphone
Roles: TRANS · Priority: P2 · Platforms: iOS, Android · Run: Device

Preconditions:
- A Bluetooth headset with a microphone, paired and connected.

Steps:
1. Open P-Q3's workspace and record two parts, speaking into the headset.
2. Play the parts on the headset.
3. Start recording again, and halfway through a part, switch the headset off.
4. Speak for 3 seconds into the phone, pause, and stop.

Expected:
- Step 1 records from the headset: the parts are audible and not clipped.
- Step 2 plays through the headset.
- Step 3 does not crash the app. Either recording continues from the phone's microphone or it stops with the part so far kept; it never shows "This screen could not open".
- No part is empty or silent.

### REC-030 A five-minute part, and a five-minute session of many parts
Roles: TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- P-Q4 has no draft (delete it from Versions and history if REC-021 left one).
- A 5 minute 20 second speech file with no pause longer than half a second (for the first half), and a 5-minute file with a 1.5-second pause every 10 seconds (for the second half).

Steps:
1. Open P-Q4's workspace and tap the red button.
2. Play the 5:20 file into the microphone, then 2 seconds of silence. Tap stop.
3. Tap the red button again. Play the 5-minute file with pauses, then tap stop.
4. Tap the parts card's play button and listen to the first 10 seconds and the last 10 seconds of Part 1.

Expected:
- After step 2 there is one part of about 5:20 ("Part 1 · 5:20").
- After step 3 there are about 31 parts in all, and the card reads "Parts 1–31" with "31 parts · " and about ten minutes (a little under: most of each pause is trimmed off its part, so 9:3x to 10:xx).
- The workspace stays responsive: the lit card and meter keep moving, and taps answer within half a second, through all ten minutes.
- Part 1 plays from start to end without gaps.
- "Show the parts" lists every part and scrolls smoothly.
- "Done" then "Done, don't ask anyone" succeeds, and REV on a second device can play the whole version after Sync now.
- Resets: P-Q4 now has Version 1.

### REC-031 Tapping record and stop very fast
Roles: TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- P-Q1's workspace is open with TRANS's draft (REC-006, or record one part).

Steps:
1. Note the part count.
2. Tap the red button 10 times as fast as possible, with no speech.
3. Wait 3 seconds.
4. Tap the red button once, speak for 3 seconds, pause, tap stop.

Expected:
- After step 3 the button is in one clear state ("Record" or "Stop recording") that matches what the microphone is doing (the OS indicator agrees).
- No empty, silent or zero-length part was added, and the count is unchanged.
- No error message and no crash.
- Step 4 adds exactly one part.

### REC-032 Low storage: a part that cannot be saved says so and can be retried
Roles: TRANS · Priority: P1 · Platforms: Android · Run: Device

Preconditions:
- The Android emulator's storage is filled until under 5 MB is free (for example with `adb shell fallocate` on a large file in /sdcard).
- P-Q1's workspace is open.

Steps:
1. Tap the red button, speak for 20 seconds, pause, tap stop.
2. Free space by deleting the large file.
3. Tap "Retry saving".

Expected:
- The app does not warn before recording; there is no low-storage check today.
- If the phone fills while the part is said, recording stops at once and the recorder shows "Not enough room on this device". The parts said before that stay boxed, and the part being said ends where the phone filled. Leaving the session saves them; with still no room for that, they are saved the next time the language opens with room. The same holds when the app is closed by force on the full phone, and for a voice note. A voice note that stopped this way is saved, and the message stays below it, so that the person knows that the rest is not there.
- If a part cannot be saved after recording stopped, the recorder shows "Not enough room on this device" with "Retry saving". The red button and "Done" are disabled while a part is unsaved.
- If the part was saved but the draft could not be written, the recorder shows "Your takes are saved on this device but not yet in your draft. {reason}" with "Try again".
- After step 3 the part is saved, the message goes away, and the part plays.
- No earlier part was removed to make room (a recording goes only once its passage is finished and the server has confirmed it).
- If storage cannot be opened at all, the app shows "LangQuest could not open its storage" instead of a crash.

### REC-033 Record and publish in airplane mode
Roles: TRANS · Priority: P0 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- P-Q1 has TRANS's draft, kept on the device ("Download for offline" on its record, until it reads "On this device"), with its Bible text. A draft with a part that is not on the device is locked offline (REC-062).
- Airplane mode on (Web: DevTools → Network → Offline).

Steps:
1. Open P-Q1's workspace and record two more parts.
2. Delete one part, then tap the Undo arrow.
3. Tap "Done", then "Done, don't ask anyone".
4. Turn airplane mode off and wait 30 seconds.

Expected:
- Steps 1 to 3 behave and read exactly as online: the same parts, the part gone and back, then "Version 1 published.".
- It returns to the record, where the version shows as published; its events wait on the device until there is a connection.
- My Work shows the sync chip while offline, and Sync shows the events waiting to upload.
- After step 4 nothing waits to upload, and a second device as REV, after Sync now, sees Version 1 and can play every part.
- Sync shows nothing refused (G10.2).
- Resets: P-Q1 now has Version 1.

### REC-034 Nothing says "waits for a connection" while online
Roles: TRANS · Priority: P2 · Platforms: iOS, Android, Web · Run: Manual

Preconditions:
- Online. A passage with a draft ready to publish (for example P-Q3).

Steps:
1. Tap "Done", then "Done, don't ask anyone".
2. Read the record and the sync mark.

Expected:
- While online, nothing says the version waits for a connection; the sync mark settles once it has gone.

Changed (2026-10-16, decision 127): Done returns straight to the record, so the published page and its line are gone.

Fixed (2026-10-13): the line always reads "{title} · saved on this device · sends when you're online" (`passage.published.savedHere`), even online, after the upload has finished.

Fixed (2026-10-13): online, the published page reads "{title} · sent to the team" once the upload has gone, and "{title} · sending now" while it is going (`screens/passage.tsx`). Offline it still says it sends when you're online.

### REC-035 A success toast with nothing written while the language is still loading
Roles: TRANS · Priority: P2 · Platforms: iOS, Android, Web · Run: Manual

Preconditions:
- Fresh install (G4). TRANS signed in, on a slow network (Android emulator network speed "EDGE", or Chrome "Slow 3G").

Steps:
1. As soon as My Work shows P-DRAFT, open it, tap "Continue recording", then "Show the parts" and delete a part.
2. Tap the Undo arrow.
3. Wait until loading finishes, then reopen the workspace.

Expected:
- Either the action is not offered until the language has loaded, or it is saved: the draft after step 3 matches what the screen showed.

Fixed (2026-10-13): `language.run` (`useLanguage.ts`) returns without writing when the language's sync client is not ready yet, so `ctx.act` can toast success ("Part 2 deleted.", "Version N published.") for a change that was never written. Record whether the draft matches the toasts. Reported 2026-10-13 with a proposed patch for `useLanguage.ts`: `run`, `append` and `appendMany` throw a "still loading" error when the client is not ready, so `ctx.act` shows a failure toast instead of success.

### REC-062 A draft with a part not on this device is locked until the part can be heard
Roles: TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Decided 2026-11-20 (LAN-317, `docs/decisions/2026-11-20-unheard-recordings-are-not-judged-or-changed.md`): when any part of a draft cannot be heard on this device, the whole draft is locked.

Preconditions:
- A passage nobody else has recorded, with TRANS's draft of two parts made on another phone that has not been online since: its events reached the server, its parts did not (the automated test sends the events through the server and keeps the files back).
- TRANS's device is up to date, then airplane mode on.

Steps:
1. Open the passage and tap "Continue recording".
2. Turn airplane mode off, and stay in the workspace.
3. The other phone comes online and uploads the parts. Stay in the workspace.

Expected:
- Step 1 opens the draft with its two parts, and at the top of the recorder a banner "Part of this recording is not on this device yet" with "It cannot be changed or sent from here until this device is online and has it. To record without it, tap New version." and a "New version" button (REC-064).
- The red Record button and Done are off. Undo and Redo, deleting, moving, inserting, recording over a part, verse labels and Clean up are off too; parts that are on the device still play, and the reference half works (checked by hand; the automated test checks Record and Done).
- After step 2 the banner reads "You recorded it on another device, and it has not been uploaded from there yet. Open LangQuest on that device while it is online, and it comes here by itself. Until then it cannot be changed or sent from here. To record without it, tap New version.", since the parts are TRANS's own (amended 2026-11-25), and it stays locked.
- After step 3, without leaving the workspace, the banner goes and Record and Done come on, with the same two parts.
- Nothing is written while it is locked.

### REC-063 A new version started empty offline is not locked by a draft that cannot be heard
Roles: TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- As REC-062: a draft of TRANS's whose parts are on no device but the one it was made on. Airplane mode on.

Steps:
1. Open the passage, "Versions and history", "New version".
2. Record a part, tap "Done", then "Done, don't ask anyone".
3. Turn airplane mode off and wait 30 seconds.

Expected:
- Step 1 opens "New draft" with no banner, and Record is on: an empty draft has no part to hear.
- Step 2 publishes "Version 1 published." as REC-033 does, and nothing locks on the way.
- After step 3 nothing waits to upload and nothing is refused.
- Versions and history shows the draft that cannot be heard with its "Done" dimmed; a tap on it says "Part of this recording is not on this device yet" and opens nothing (checked by hand).

### REC-064 A locked draft's banner starts a new version there, empty
Roles: TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Decided 2026-11-25 (LAN-317, `docs/decisions/2026-11-20-unheard-recordings-are-not-judged-or-changed.md`, amended): the lock banner's own button starts the new version, instead of sending the person to Versions and history.

Preconditions:
- A passage nobody else has recorded, with TREV's Version 1 of two parts published from a phone that has not been online since: its events reached the server, its parts did not.
- TRANS's device is up to date and online.

Steps:
1. Open the passage, "Versions and history", and "Edit" on Version 1 (TRANS has no draft of it, so the workspace starts from Version 1's parts).
2. In the banner, tap "New version".
3. Record a part, tap "Done", say what changed, then "Done, don't ask anyone".

Expected:
- Step 1 shows the two parts, locked, with "It has not been uploaded yet from the device it was made on, so it cannot be changed or sent from here. It comes here once that device is online. To record without it, tap New version." (the parts are TREV's, so it does not say they are on another device of TRANS's).
- After step 2 the workspace is empty, with no banner, and Record is on.
- Step 3 publishes "Version 2 published." with the one part said.
- The button is off while something just said is still being kept.

### REC-065 Clean up with no connection says that it needs one
Roles: TRANS · Priority: P1 · Platforms: Web · Run: Auto

LAN-333: a browser fetches Clean up's code, runtime and model the first time a tab cleans a part (decision 179). A translator lost the connection after the tab opened, and Clean up showed "Something went wrong" on each part.

Preconditions:
- Luke 13:1-9, called P-NEW below, in its own world (`06-recording-clean-up.spec.ts`). The tab has not cleaned a part yet.

Steps:
1. Open P-NEW, tap "Record", record two parts and tap "Done".
2. Take the browser offline.
3. Tap "More for these parts", then "Clean up".

Expected:
- Each part says "Clean up needs a connection the first time. Try again when you have one.", and none says "Something went wrong".
- The app reports no fault: the failure is noted as expected.

---

## Listening while recording

### REC-036 Playing the Bible while recording pauses the microphone
Roles: TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- P-Q3's workspace is open on the "Bible" chip. LANG-A's English Bible has audio for Luke 13 (online, or kept offline).

Steps:
1. Tap the red button and speak for 3 seconds, pause 2 seconds.
2. Tap the Bible's play button.
3. Let it play 5 seconds, then pause it.
4. Speak for 3 seconds, pause 2 seconds.
5. Tap play on the Bible again, then tap "Resume" on the lit card.
6. Speak for 3 seconds, pause, tap stop.

Expected:
- During step 2 the lit card reads "Paused while the Bible plays" with an amber "Resume" button (accessibility label "Resume recording now"), and the meter is gone.
- Nothing the Bible plays is recorded as a part.
- After step 3 the card reads "Listening for you · pause between parts" again: recording resumed by itself.
- Step 4 adds a part.
- Step 5 stops the Bible and resumes recording at once; step 6 adds a part.
- Played aloud (Device), none of the parts contain the Bible's audio.
- Web run: skipped when the world offers no Bible with audio. The local library (2026-10-13) holds no English source, so the fixture's "an English Bible" is not offered and the workspace says "No Bible for this passage yet"; the test then reports the precondition rather than passing or failing.

### REC-037 The Bible in the reference pane
Roles: TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- P-Q3's workspace is open on the "Bible" chip, recorder idle.

Steps:
1. Tap the Bible's play button, wait 15 seconds, tap "Back 10 seconds".
2. Tap the Bible picker ("Bible: {abbr}. Choose another").
3. Close the sheet. Tap verse 25's text.
4. Tap "Add a note here", type "Hard to say 'Lord, open to us'", save.
5. Start recording and look for "Add a note here".

Expected:
- Step 1 plays; the player shows "{Bible} · 0:15 / {total}", then about 0:05 after Back 10.
- Step 2 opens the sheet "Choose a Bible", listing each offered Bible, and "More Bibles" at the end.
- Step 3 plays from verse 25 (if the Bible has verse timings) and selects the verse.
- Step 4 shows the toast "Note added." Verse 25 then shows "● 1", and the "Notes" chip's count goes up by one.
- Step 5: "Add a note here" is gone while recording. It comes back after stop.
- The player stays at the top of the pane: only the verses under it scroll (LAN-130). The back translation's Bible chip is the same.
- While it plays, the verse being read is scrolled into view when it reaches the edge of what shows. Scrolling by hand stops that until the verse being read is back in view or play is pressed again (LAN-131).
- The copyright line and "Bible Brain terms" show under the verses when the Bible comes from Bible Brain.
- Web run: skipped when the world offers no Bible, as REC-036.

### REC-038 The reference reaches every chip
Roles: TRANS · Priority: P2 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- P-NEW has Version 2 (REC-016). P-NEW has an FIA study guide (the record shows a Study step).

Steps:
1. Open P-NEW's workspace.
2. Tap each chip in turn: "Bible", "Guide", "Key words", "Notes · N", "Earlier".

Expected:
- All five chips show, in that order.
- "Guide" shows the step bar ("Previous step", "{n}/{total} {title} ▾", "Next step") and the step's text, then "Open the study".
- "Key words" shows a tile for each word in the passage, or "No key words in this passage yet. Add one your team should say the same way every time.".
- "Notes · N" lists notes, newest first, with "Add a note" at the end.
- "Earlier" lists Version 2 and Version 1, with "What changed in Version 2".
- On a passage with nothing recorded (P-Q4 before REC-030), "Earlier" is not offered.

Decided (2026-10-13), the docs were stale: decision 71's amendment of 2026-10-08 names the workspace's chips (Bible, Guide, Key words, Notes and Earlier) as the agreed design, so the chips are right and `docs/ux/screen-path.md`'s "Help (key terms, study, notes, history)" tray is out of date. The old Help tray (`src/recording/WorkspaceTray.tsx`) and its `recording.tray.*` words, which no screen used, are gone. In the fixture world P-NEW has no FIA guide (no Study step), so "Guide" is not offered there; the web run then checks the other four and notes the precondition.

### REC-039 Notes from the workspace
Roles: TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- P-Q3's workspace is open, recorder idle.

Steps:
1. Tap the "Notes" chip, then "Add a note".
2. In the sheet, tap "Or type it", type "The fig tree means Israel here", tap "Add a note".
3. Start recording and look at "Add a note".

Expected:
- Step 2 shows the toast "Note added." and the note is first in the list, as yours.
- The chip reads "Notes · {N+1}".
- In Bahasa Indonesia and Português (Brasil), "Bible", "Key words" and "Notes · {N+1}" all show whole, with nothing past the screen's sides (LAN-647).
- During step 3 "Add a note" is disabled.
- REV sees the note in Background → Notes when reviewing P-Q3 (after it is published).

### REC-040 The divider, its five stops and its one-line ends
Roles: TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- P-Q3's workspace is open with at least three parts.

Steps:
1. Drag the divider all the way up.
2. Tap the Bible bar.
3. Drag the divider all the way down.
4. Tap the red button on the recorder bar, speak 3 seconds, pause, tap it again.
5. Tap the recorder bar's text.
6. Drag the divider to about two thirds down, leave with ✕, reopen the workspace.
7. Screen reader on: focus the divider and swipe up and down.

Expected:
- Step 1 leaves the reference as one line: "Play the Bible", "Bible · {abbr}" and Back 10 when the passage has Bible audio (it does here); without it, "Drag down for the guide, key words, notes and earlier recordings" (LAN-81).
- Step 2 opens the divider back to half.
- Step 3 leaves the recorder as one line: "Part 4" with "3 parts recorded", and a 56-point red button. The footer (record and Done) is hidden.
- Step 4 records a part from the bar; the bar reads "Recording…" while capturing.
- Step 5 reopens the divider to half.
- Step 6: the divider snaps to one of 0, 35, 50, 65 or 100 percent, and reopens where it was left (for the rest of this app session).
- Step 7: the divider's label is "Divider between reference and your recording", its hint "Drag up or down to give either one more room", and its value reads "Source 35%" (and so on), "Reference as one line", "Recorder as one line".
- The divider's touch area is at least 48 points tall.
- Fixed (2026-10-13): on the web the divider had no value for a screen reader (react-native-web reads `aria-valuetext`, not `accessibilityValue`); `SplitPane.tsx` now gives both. Step 7's swipes are a device check; the web run checks the label and the value at each stop.
- Fixed (2026-11-13, LAN-117): on the web a mouse drag of the divider selected the page's text, and the next drag (step 3) then dragged that text, so the browser ended the divider's drag where it began. The divider now keeps a mouse press from the browser; the web run checks that step 1 selects no text.
- When the recorder pane is shorter than 360 points, the parts card shows closed ("Parts 1–4, 4 parts · 0:16"); tapping it opens it and gives the recorder the room (the reference goes to one line). Changed (2026-10-16, LAN-83): the card no longer gives way to "Parts 1–4 recorded · drag up to see them".

---

## Verse labels on parts (decision 82)

### REC-041 Tap a part's space to give it the next verse
Roles: TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- P-Q3 has TRANS's draft with at least three parts and no verse labels. LANG-A's Bible names Luke 13:22-30's verses.

Steps:
1. In the workspace, look at the parts (tap "Show the parts" if they are folded).
2. Tap the empty space left of Part 1.
3. Tap the empty space left of Part 2.
4. Tap the Undo arrow left of the red button.
5. Tap Part 2's space again, then tap the number now shown on Part 2.

Expected:
- Each part has an empty space on its left (accessibility label "Part 1, no verse yet", hint "Tap to give it the next verse. Hold to choose.").
- Step 2: Part 1 shows 22 in a soft grey tile. No toast: a verse is plain to see and easy to change again (Caleb, 2026-10-16). The first tap on this phone or browser is followed by a picture of the hold, with no words: a fingertip holds Part 1's space while a ring fills round it, twice, then it is gone; it does not show again (LAN-133).
- Pressing and holding any space fills the same ring until the part's verses open.
- Step 3: Part 2 shows 23.
- Step 4: Part 2's space is empty again; Part 1 keeps 22.
- Step 5: the first tap gives 23; tapping the number then makes Part 2 the same verse as the part above (label "Part 2, Verse 22, same as the part above"), shown hollow and grey.
- Labels are on the record (`v1.CardVerseSet`): a second device shows the same numbers after Sync now.

### REC-059 Help numbers only the parts that matter on the recording screen
Roles: TRANS · Priority: P2 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- REC-041's draft.

Steps:
1. In the workspace, tap the ?.
2. Tap Part 1's grip.
3. Tap the ? again.

Expected:
- Step 1 numbers at most seven parts (LAN-135): the open reference tab, its play button, the first part's verse space and play button, the part recorded next, Record and Done. The rest (Back, the saved mark, the other tabs, the verses, the divider, the parts card's head, a part's bars, marks and grip, the + marks, the bin, Undo and Redo) stay dim and unnumbered.
- Step 2 explains the grip ("Move Part 1. …") instead of acting, as a dim row of a list does.
- Step 3 turns help off: no numbers show.

### REC-042 Hold a part to choose its verses, Auto, None or Delete
Roles: TRANS · Priority: P2 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- REC-041's draft.

Steps:
1. Hold Part 3's space.
2. In the sheet "Part 3", tap verse 25, then verse 26.
3. Tap "Auto".
4. Tap "None".
5. Tap "Auto", then "Done". Hold Part 3's space again.
6. Tap "Delete Part 3", then the Undo arrow left of the red button.

Expected:
- Step 1 opens a sheet titled "Part 3" with the passage's verses as chips, "Auto", "None" and "Delete Part 3", and "Done" at the bottom. It has no ✕, which would read as Cancel (LAN-134).
- Each tap applies at once, with no toast: step 2 ends with Part 3 as verses 25–26.
- Step 3 lets the app work it out from the neighbours.
- Step 4 clears it.
- Step 5: "Done" closes the sheet and Part 3 keeps the verses Auto gave it. (A verse picked past a gap would leave the verses between out, as a place of its own before it.)
- Step 6 deletes the part and Undo restores it.
- A later part whose label no longer fits after a chosen verse loses its label instead of breaking the order.

### REC-043 Slide down the spaces to number many parts
Roles: TRANS · Priority: P2 · Platforms: iOS, Android · Run: Auto

Preconditions:
- P-Q3's draft has at least five parts, with no labels after Part 2. (The phone flow, `flows/REC-043.yaml`, slides over P-DRAFT's two parts.)

Steps:
1. Press on Part 3's space and slide down to Part 5's space without lifting.

Expected:
- No toast shows; one Undo takes back the whole slide.
- Parts 3 to 5 take the next verses in order.
- A space that cannot take a verse (every verse is used) shakes when tapped and changes nothing.

Fixed (2026-12-10): on a phone the slide never started, because the app read where the finger went down before React Native had noted it. It reads the touch itself now, and the pane stays still under the finger, so the rows stay where they were measured (`verseParts.tsx`). The phone flow had needed a microphone signal, so no run had shown it.

### REC-044 A verse left for later, then tap its place and record
Roles: TRANS · Priority: P2 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- P-Q3's draft has Part 1 as verse 22 and Part 2 as verse 24 (choose them by holding).

Steps:
1. Look between Part 1 and Part 2.
2. Tap that place ("Record Part 2 here").
3. Tap the red button, speak for 3 seconds, pause, tap stop.

Expected:
- A row for the place left out shows between the two parts: verse 23's number, a dashed microphone and "Part 2"; the old Part 2 reads "Part 3".
- Step 2 chooses it: it is tinted, its microphone is filled and it reads "Recording next"; the footer reads "Part 2"; the end card is dashed.
- After step 3 the new part sits between Part 1 and the old Part 2, labelled verse 23, and the place is gone.
- Recording again, with nothing chosen, adds parts at the end.

Changed (2026-10-16, decision 124): the amber "Verse 23 · left for later" row and its "Record here" button became a place to tap; the red button records there.

---

## A stopped session (decision 129)

### REC-053 A stopped session: hear a part, move its edge, drop one, carry on, then Done
Roles: TRANS · Priority: P0 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- Luke 12:35-48, called P-S below, is not started.

Steps:
1. Open P-S and tap "Record" (or the Record step row).
2. Tap the red button. Speak for 3 seconds, pause, three times.
3. Tap the red button ("Stop recording").
4. Tap part 2's box on the waveform.
5. Drag part 1's right edge to the right.
6. Tap the × in part 3's box.
7. Tap the red button, speak for 3 seconds and pause.
8. Tap the check, "Done".

Expected:
- After step 3 the pane says "Stopped" and the waveform shows the whole session with parts 1 to 3 boxed and numbered, each with handles on its edges and an × in its corner. The footer has no "Done".
- Step 4 plays part 2 as it would be kept, with a line moving through its box; a second tap stops it.
- After step 5 part 1's box is longer; its edge stops at the room kept around it and never runs into part 2.
- After step 6 part 3's box is gone, its sound shows as not kept, and the title reads "Part 3": its place and number are kept for what is said next.
- After step 7 the new part is boxed as part 3.
- After step 8 the card reads "Parts 1–3" with "3 parts", part 1 as long as its box, and part 3 the one said in step 7.

### REC-054 Throw away a session: the ✕ asks first, then nothing said in it is kept
Roles: TRANS · Priority: P0 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- P-DRAFT, TRANS's fixture draft of two parts (REC-003).

Steps:
1. Open P-DRAFT and tap "Continue recording".
2. Tap the red button. Speak for 2.5 seconds, pause, twice.
3. Tap the ✕ at the left of the red view ("Throw away this recording").
4. Tap "Cancel".
5. Tap the ✕ again, then "Throw away".

Expected:
- Step 3 stops recording (the button reads "Record") and asks "Throw away this recording?" with "2 parts · 0:0x", "Throw away" and "Cancel".
- After step 4 the session is still open and stopped, with parts 3 and 4 boxed.
- After step 5 the red view is gone and the card reads "Parts 1–2" as before: nothing said in the session is kept, and no event is written.
- A session that kept no part (nothing said, or only taps) goes at the ✕ without asking.

## Moving parts, recording between them, Undo and Redo (decision 133)

### REC-055 Drag a part by its grip; it loses its verse, the others keep theirs; Undo and Redo
Roles: TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- TRANS's draft of P-S has three parts (REC-053), labelled verses 35, 36 and 37 (tap each space once).

Steps:
1. Tap the grip (six dots) at the right end of Part 3's row. Then press it and drag it up above Part 1, then let go.
2. Tap the Undo arrow left of the red button.
3. Tap the Redo arrow beside it.

Expected:
- The tap moves nothing: the dots turn to arrows pointing up and down, which bounce twice, then are dots again (LAN-132).
- While dragging, the part is lifted with a shadow and the parts it passes move out of its way; the + marks between parts are hidden. No toast shows when it is dropped.
- After step 1 the moved part is Part 1 with no verse ("Part 1, no verse yet"), so it can be labelled again; the others keep theirs: Part 2 is verse 35, Part 3 verse 36. Verse 37 now shows as a place left for later.
- After step 2 the parts are back in their order, Part 3 is verse 37 again, and the moved part is shaded.
- After step 3 the move is made again.
- A screen reader reaches the grip as "Move Part 3", with "Move up" and "Move down" actions.

### REC-056 Record between two parts with the mark on the line; Undo takes the whole recording back
Roles: TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- TRANS's draft of P-S (REC-055).

Steps:
1. Tap the small + on the line between Part 1 and Part 2.
2. Tap the red button, say two parts, stop, and tap the check, "Done".
3. Tap the Undo arrow.
4. Tap the Redo arrow.

Expected:
- Each line between two parts (and above the first) has a small + on the card's right edge, half off the card, labelled "Record a new part before Part 2". A line beside a place already open has none.
- After step 1 the line opens into a place: a pill with space all around it, the purple microphone, "Part 2" and "Recording next", unlike any part. The parts after it are numbered as they will be (the old Part 2 is now "Part 3").
- After step 2 the card is open, whatever the split, with the first new part in view. The two new parts are Parts 2 and 3, faintly red-shaded until the next recording, with no verses; the parts around them keep theirs. Undo's label reads "Undo: New recording".
- Step 3 takes both new parts back in one tap; step 4 puts both back.
- A part said between two pieces of one verse is labelled as more of that verse, so the piece after it keeps its verse.

### REC-057 The silence switch boxes the pauses between parts and keeps them as parts
Roles: TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- Luke 12:35-48, called P-S below, is not started (a world of its own on the web, `06-recording-silence.spec.ts`).

Steps:
1. Open P-S and tap "Record" (or the Record step row).
2. Tap the red button, then the switch right of it (a flat line in a dashed box, "Silence as parts").
3. Speak for 3 seconds, pause, twice.
4. Tap the red button ("Stop recording").
5. Tap the switch, then tap it again.
6. Tap the dashed box between the two parts.
7. Tap the check, "Done".

Expected:
- While a session is open the switch sits right of the red button, where Done is once it is left; it is off the first time, and the phone or browser keeps it as it was left (decision 194).
- After step 3 the pause between the parts has a dashed box with its number in an outlined pill, 2, and the second part is 3. The pause after the last part grows, numbered 4, until something is said.
- After step 4 the boxes are 1, 2 (dashed) and 3; nothing grows after the last part, and the dashed box has no handles (its × is REC-058).
- Step 5 takes the dashed box away (the parts are 1 and 2), then brings it back.
- Step 6 plays the pause, as recorded, never turned up.
- After step 7 the card reads "Parts 1–3" with "3 parts"; Part 2 is the pause, its bars flat.

### REC-058 Stopped, any box can go, a box stretches over a dropped one, and a + adds a box
Roles: TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- Luke 12:49-59, called P-T below, is not started (the silence switch's world on the web, `06-recording-silence.spec.ts`).

Steps:
1. Open P-T and tap "Record". Tap the red button, speak for 3 seconds and pause for 2, three times, then tap the red button ("Stop recording").
2. Turn the silence switch on, then tap the × on the dashed box between Parts 1 and 3.
3. Turn the switch off. Tap the × on Part 2.
4. Tap the + in the room where Part 2 was.
5. Tap the × on Part 2 again, then drag Part 1's right edge to the right, past where Part 2 was.
6. Tap the check, "Done".

Expected:
- The first time a phone stops a session, two fingertips spread apart over the waveform twice, then go (pinch to bring it nearer); a touch ends them early. The web shows none.
- After step 2 the pause goes alone: the boxes are 1, 2 (the second part), 3 (dashed) and 4. Turning the switch on again later boxes every pause again.
- With the switch off, a + sits in each stretch of room that no box covers and that is wide enough on screen (pinch nearer for a narrow one), on the row of the ×s; with the switch on there is none.
- After step 3 Part 2's room is free and has a +. Step 4 boxes that room as Part 2, in its old place; it is a part like any said (with the switch on, the pauses either side of it are boxed).
- In step 5 Part 1's edge passes over the dropped part's sound and stops at Part 3's edge: boxes never overlap.
- After step 6 the card reads "Parts 1–2" with "2 parts"; Part 1 holds the sound it was stretched over.

### REC-060 Verses, a place opened beside a part and playing back never take a part away
Roles: TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

LAN-125: a part went missing on an iPhone after one session was cut into
three parts, a verse range was given, a + was tapped and parts were played.
Only a delete takes a part off the list.

Preconditions:
- Luke 13:1-9, called P-NEW below, is not started (the silence switch's world on the web, `06-recording-silence.spec.ts`).

Steps:
1. Open P-NEW and tap "Record". Tap the red button, speak for 2 seconds and pause for 2, three times, then stop and tap "Done".
2. Hold Part 1's verse space, tap "Verse 1" and "Done". Hold Part 2's, tap "Verse 2" then "Verse 3", and tap "Done".
3. Tap the + on the line below Part 2 ("Record a new part before Part 3").
4. Tap play on Parts 1, 2 and 4 in turn, pausing each.
5. Tap "Record Part 3 here" to close the place again.
6. Reload the page and open P-NEW again ("Continue recording").

Expected:
- After step 1 the card counts 3 parts, and the draft on the device holds three recordings.
- After step 2 Part 1 reads "Verse 1" and Part 2 "Verses 2–3". (Had Part 1 no verse, verse 1 would be left out, and a place for it would stand before Part 2: decision 82.)
- After step 3 the place "Record Part 3 here" is chosen, Part 2 still reads "Verses 2–3", and the last part is Part 4.
- After step 5 the card counts 3 parts again, with their verses, and the draft holds the same three recordings in the same order.
- After step 6 the same: 3 parts, Part 2 "Verses 2–3", no open place.

## Microphone setup

### REC-045 Set up the microphone by ear (retired)
Retired 2026-10-16: decision 125 removed microphone setup (LAN-82). Parts split by the room and the voice the microphone hears, learned while recording (`modules/microphone-energy/src/splitter.ts` and its two native ports, tested in `apps/mobile/test/splitter.test.ts`); nothing is set.

### REC-046 Microphone setup when nothing is heard, or every try sounds bad (retired)
Retired 2026-10-16: decision 125 removed microphone setup (LAN-82). Parts split by the room and the voice the microphone hears, learned while recording (`modules/microphone-energy/src/splitter.ts` and its two native ports, tested in `apps/mobile/test/splitter.test.ts`); nothing is set.

### REC-047 Adjust the microphone by hand (retired)
Retired 2026-10-16: decision 125 removed microphone setup (LAN-82). Parts split by the room and the voice the microphone hears, learned while recording (`modules/microphone-energy/src/splitter.ts` and its two native ports, tested in `apps/mobile/test/splitter.test.ts`); nothing is set.

### REC-061 A key word opens in place while recording, and the recording goes on
Roles: TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

LAN-233: a tap on a key word's row opened its page and so ended the recording
session. A key word now opens as a sheet over the workspace (docs/decisions/2026-11-17-key-words-tiles-sheet-in-place.md).

Preconditions:
- P-Q3's workspace is open on the "Key words" chip. The team has the key word "Lord" with the word "Nkosi" for Luke 13.

Steps:
1. Tap the red button and speak.
2. Tap the "Lord" tile.
3. Close the sheet and carry on speaking, then pause. Tap "Done" on the recording view.
4. Tap the "Lord" tile again and "Open the word's page".

Expected:
- Step 2 opens a sheet over the workspace with the meaning and a line saying the passages and the word's page open after Done. The sheet has no "Open the word's page". The status still reads "Recording…" and the red button still reads "Stop recording".
- Step 3 keeps the part said: the recording was never stopped.
- Step 4 (not recording) opens the word's page.
- A word's ▶ in the tile or the sheet pauses the microphone first and lets it carry on when it ends, as the Bible does (REC-036; Device).

### REC-048 Microphone setup without microphone permission (retired)
Retired 2026-10-16: decision 125 removed microphone setup (LAN-82). Parts split by the room and the voice the microphone hears, learned while recording (`modules/microphone-energy/src/splitter.ts` and its two native ports, tested in `apps/mobile/test/splitter.test.ts`); nothing is set. REC-020 still covers a refused microphone.

### REC-049 Very short parts suggest setting up the microphone (retired)
Retired 2026-10-16: decision 125 keeps every part with speech in it, a one-word answer included, so there is no "very short" box or "Too short to keep" message; only a tap or a bump makes no part.

### REC-050 Reviewers and viewers are not offered recording
Roles: REV, VIEW · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- P-DRAFT has TRANS's draft; P-NEW has Version 2.

Steps:
1. Open P-DRAFT's record.
2. Open P-NEW's record, then "Versions and history".
3. Tap the Record step row on each.
4. REV only: on My Work, look at every card.

Expected:
- Neither record offers "Record", "Continue recording", "Record a fix", "Edit" on a version, "New version" or a header "More → record a new version".
- Tapping the Record step row does nothing, or opens the version (when one is published); it never opens the workspace.
- No screen in this run reaches "Recording Version …".
- My Work offers REV no recording work.
- VIEW sees the passage read only (G10.6).

### REC-051 A role changed while the record is open
Roles: TREV, COORD · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- Two devices: TREV on device 1, COORD on device 2. TREV has Translate (fixture).

Steps:
1. Device 1 (TREV): open P-Q4's record and leave it open.
2. Device 2 (COORD): change TREV's role at LANG-A to Reviewer (PEOPLE tests describe how).
3. Device 1: wait for sync (or pull to refresh), then tap the "Record" step row or "Continue recording" if it is still on screen.

Expected:
- After sync, the record no longer offers recording.
- If the old button is still tapped before the screen updates, the app shows "You don't have permission to open that." and stays on the record. No crash (G10.6).
- Resets: COORD gives TREV back the "Translator-Reviewer" role.

### REC-052 A translator-reviewer records and publishes
Roles: TREV · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- TREV holds Translate and Review (fixture, restored after REC-051).
- Luke 12:49-59, called P-T below, is not started (every passage the fixture does not name is untouched).

Steps:
1. Open P-T and tap "Record" (or the Record step row).
2. Record two parts and tap "Done", then "Done, don't ask anyone".

Expected:
- The workspace and Done behave exactly as for TRANS (REC-004, REC-011).
- The published page offers "Ask {usual target}".
- REV-030 continues from here (TREV reviewing their own version).
- Resets: P-T has Version 1 by TREV.
