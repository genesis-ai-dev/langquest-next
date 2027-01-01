# 12. Sync and offline (SYNC)

The Sync and offline screen, work done offline by each role, two devices
converging, Ready for offline, refused work, audio transfer, the update
banner and starting without a connection.

Read [the README](README.md) first: G1 to G10, the fixture and the accounts
apply here. G10.2 (nothing refused) is suspended only in the tests that say
they expect a refusal.

In quoted text, `{TRANS}`, `{REV}` and the like stand for that account's
display name.

The screen (docs/decisions/2026-11-18-sync-and-offline-one-screen.md):
- It is titled "Sync and offline". It opens from Me's "Sync and offline"
  row, the header's sync icon, and Sign out's "See what is
  waiting". "Sync" below is short for it. Me has no other Sync row.
- First a status card: a strip with this phone on the left and the cloud
  on the right, then the status word ("Live", "Connected", "Offline", "Not
  syncing"…) and its sentence. "Sync now" is the footer button.
- Then folds, each one line that opens in place: "Refused by the server"
  (only when something is refused), "Uploads" and "Ready for offline"; then
  the "Share nearby" row (where this phone may share). Each thing is said in
  one of them
  (docs/decisions/2026-12-10-sync-and-offline-says-each-thing-once.md): what
  is coming down is on "Ready for offline"'s line. The picture has no numbers
  (docs/decisions/2026-12-23-each-status-is-true-and-said-once.md). The running build is not
  here: it is the last thing on Me (ACCT-001).
- Only "Refused by the server" and the fold a link asks for arrive open.
  Nothing is remembered between visits.
- On the web it is titled "Sync", and has a card, "If the connection drops",
  in place of "Ready for offline": the web app cannot open without a
  connection, so it offers nothing to keep for offline
  (`docs/decisions/2026-12-23-a-browser-offers-nothing-to-keep-for-offline.md`,
  WEB-029). Tests here about downloads and Ready for offline are a phone's;
  their web tests open the page as one (`e2e/asPhone.ts`). Read "Sync" for
  "Sync and offline" in the others on the web.

How to go offline:
- iOS simulator: turn off the Mac's network for the simulator (Network Link
  Conditioner "100% Loss"), or airplane mode on a device.
- Android emulator: `adb shell svc wifi disable` and `adb shell svc data
  disable` (or airplane mode).
- Web: developer tools, Network, "Offline".

The rules these tests hold (PLAN.md section 4): no event is lost or dropped
silently (a refused one stays on the device, marked, with its reason, and is
shown); any order of the same events folds to the same state; the client
pushes in pages of at most 200 events.

---

## The Sync screen

### SYNC-001 The Sync screen, online
Roles: TRANS · Priority: P0 · Platforms: iOS, Android, Web · Run: Auto

Preconditions: None.

Steps:
1. Tap "Me", then "Sync and offline".
2. Tap "Ready for offline", then "What works offline".

Expected:
- Header "Sync and offline", with Back.
- The status card: the strip, with a tick on the line (nothing waits
  either way). Under it "Live" and its sentence "Changes from your team
  arrive as they happen, and yours go out right away." (or, before the
  live channel opens, "Connected" and its sentence). No ⓘ.
- No "The server refused this account for this organization." and no
  "Refused by the server" fold.
- The folds "Uploads" and "Ready for offline", each one line. "Uploads"
  says "All uploaded". "Ready for offline" says how many passages are on
  this device and, while files still come down, "{size} of audio to
  download", "Downloading for offline" and how fast. "Always on this device"
  does not show until step 2. No card in it says "Kept passages".
- No "Downloads" and no "Details", and no build line (it is on Me,
  ACCT-001).
- Step 2: "Always on this device" and "Needs a connection" (details in
  SYNC-017).
- A footer button "Sync now".
- The lines update by themselves within a few seconds.

### SYNC-002 The Sync screen, offline
Roles: TRANS · Priority: P0 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- The device is offline.

Steps:
1. Open "Sync and offline".
2. Tap "Sync now".

Expected:
- The status says "Offline", with "No connection. Everything you do is
  kept on this device and sends by itself when you are back online." The
  strip's line is broken.
- Step 2: the button says "Syncing…" briefly, then "Sync now" again. No
  error toast and no crash.
- The folds' lines keep what they said.

Fixed (2026-10-13): going offline is noticed only by the next try to
reach the server. Nothing tries when the network goes (`wake.ts` wakes sync
only when it comes back, decision 90), so until a write or Sync now the
banner still says "Live: changes arrive as they happen". Once a try fails,
the banner now says Offline even while the live channel still looks up
(fixed 2026-10-13 on the Sync screen).

### SYNC-003 Waiting work is listed until it goes
Roles: TRANS · Priority: P0 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- The device is offline.

Steps:
1. Add three notes to P-SUBMITTED (PASS).
2. Open "Sync and offline" and tap "Uploads".
3. Go online and watch the screen for 30 seconds.

Expected:
- Step 2: "Uploads" says "1 passage waiting to upload · Saved on this
  device" in amber: three notes on one passage are one passage waiting
  (docs/decisions/2026-12-01-sync-counts-work-by-passage.md). Opened,
  "Waiting to upload" lists P-SUBMITTED once, with no second "Saved on this
  device" (a passage with recordings waiting says "0 of {n} recordings
  uploaded"). No event's name shows.
- On a phone others have used, another person's work still waiting is one
  row, "Other people's work on this device". It is not in the count: it is
  theirs to upload (decision 60).
- Step 3: the row goes, and "Uploads" says "All uploaded".

### SYNC-004 The event count (retired)
Retired 2026-12-10: Sync and offline has no "Details", and no count of events
(docs/decisions/2026-12-10-sync-and-offline-says-each-thing-once.md). The
running build is on Me (ACCT-001).

### SYNC-005 Sync now
Roles: TRANS · Priority: P2 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- Device 2 is signed in as COORD.

Steps:
1. Device 2 (COORD): add a note to P-SUBMITTED.
2. Device 1 (TRANS): open "Sync and offline". Tap "Sync now".

Expected:
- The button says "Syncing…" and cannot be tapped again until it finishes.
- COORD's note shows on P-SUBMITTED on Device 1.

### SYNC-006 An app too old to sync says so
Roles: TRANS · Priority: P2 · Platforms: iOS, Android, Web · Run: Manual

Preconditions:
- On the local stack, the server is set to refuse this client's protocol
  version (the `LQ001` refusal). Ask the developer how for the current
  migration.

Steps:
1. Open "Sync and offline".

Expected:
- The header's sync icon is an amber cloud with a down arrow, named
  "Update the app", not "Not syncing" (UI audit, finding 119).
- The status says "Update the app", and under it one sentence, "Update
  the app to sync." (below the minimum version set in app_versions instead:
  "This app is too old to download your team's changes. Your own work still
  uploads.").
- On a phone the main button is "Update", which opens the store page; on
  the web "Sync now" is disabled.
- Work made now still saves on the device and shows as waiting.

Resets: undo the server setting.

### SYNC-007 My Work's sync chip shows only when it matters
Roles: TRANS · Priority: P0 · Platforms: iOS, Android, Web · Run: Auto

Preconditions: None.

Steps:
1. On My Work, look beside the bell.
2. Go offline. Wait 10 seconds.
3. Still offline, add a note to P-SUBMITTED. Return to My Work.
4. Tap the chip.
5. Go online and wait 30 seconds. Return to My Work.

Expected:
- Step 1: no chip.
- Step 2: a chip "Offline".
- Step 3: the icon says "Offline, 1 passage waiting to upload", and its ring
  does not turn: nothing moves while the device is offline.
- Step 4: opens "Sync and offline".
- Step 5: no chip.
- When the server refuses the account (SYNC-018), the chip says "Not
  syncing".
- The chip has a 48pt target and a screen reader reads its words.

Fixed (2026-10-13): step 2's chip does not appear until something
tries the server (a write, Sync now, or the offline poll), as in SYNC-002.

### SYNC-008 Changes from another device arrive by themselves
Roles: TRANS, COORD · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- Device 1 (TRANS) shows "Live" on Sync and offline.

Steps:
1. Device 1 (TRANS): open P-SUBMITTED.
2. Device 2 (COORD): add a note to P-SUBMITTED.

Expected:
- Within 10 seconds, without "Sync now", the note appears on Device 1.
- If Device 1 shows "Connected" instead, the note arrives within a minute.

---

## Work done offline, by each role

### SYNC-009 A translator records and publishes offline
Roles: TRANS, COORD · Priority: P0 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- Device 1 (TRANS) is offline. Device 2 (COORD) is online.

Steps:
1. Device 1 (TRANS): open P-NEW from My Work, record about 10 seconds in
   two parts, and publish Version 1 (REC).
2. Device 1: open P-NEW's record, then "Sync and offline".
3. Device 1: kill the app and open it again, still offline.
4. Device 1: go online. Wait 30 seconds.
5. Device 2 (COORD): tap "Sync now", open P-NEW and play Version 1.

Expected:
- Step 1: publishing works offline, with no error. P-NEW shows Version 1 on
  Device 1 at once, by "You".
- Step 2: "Uploads" says "1 passage waiting to upload · Saved on this
  device", never "Uploading": nothing moves offline (decision 166).
- Step 3: P-NEW still has Version 1, and it plays.
- Step 4: "Uploads" says "All uploaded". No "Refused by the server" shows.
- Step 5: Version 1 is there, by {TRANS}, and the whole recording plays.
  P-NEW's state on Device 2 matches Device 1's.
- Device 2's Inbox shows "{TRANS} recorded Luke 13:1-9" if COORD asked for
  it.

Resets: P-NEW has Version 1.

### SYNC-010 A reviewer reviews offline
Roles: REV, TRANS · Priority: P0 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- Device 1 (REV) is offline. Device 2 (TRANS) is online.
- P-SUBMITTED's audio is on Device 1 (REV opened it online before, or it is
  kept because REV was asked to review it).

Steps:
1. Device 1 (REV): from My Work, open the Peer Review of P-SUBMITTED. Tap
   "Do the peer check", listen, and finish with "Looks good" (REV).
2. Device 1: go online. Wait 30 seconds.
3. Device 2 (TRANS): tap "Sync now", then the bell on My Work.

Expected:
- Step 1 works offline, and the toast says "Looks good. {TRANS-name} gets
  it when this device is connected." P-SUBMITTED shows the Peer Review as
  done on Device 1.
- Step 2: nothing waits and nothing is refused.
- Step 3: TRANS's Inbox has "Peer Review: looks good" about P-SUBMITTED,
  unread, under "{REV first name} did the Peer Review you asked for". P-SUBMITTED shows the same state on both devices.

Resets: P-SUBMITTED's Peer Review is done.

### SYNC-011 A coordinator asks someone offline
Roles: COORD, TREV · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- Device 1 (COORD) is offline. Device 2 (TREV) is online.

Steps:
1. Device 1 (COORD): open Luke 17:11-19 (not started) and use "Ask
   someone" to ask TREV to record it (PASS).
2. Device 1: go online. Wait 30 seconds.
3. Device 2 (TREV): tap "Sync now". Open My Work and the bell.

Expected:
- Step 1 works offline; Luke 17:11-19's record shows the request at once.
- Step 3: TREV's My Work offers Luke 17:11-19 to record, and the Inbox has
  "{COORD first name} asked you to record".

Resets: Luke 17:11-19 has an open request.

### SYNC-012 A translator answers feedback offline
Roles: TRANS, REV · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- Device 1 (TRANS) is offline. Device 2 (REV) is online.

Steps:
1. Device 1 (TRANS): open P-NEEDS, listen to REV's feedback and voice note,
   and revise: record and publish Version 2 (REV file, answering feedback).
2. Device 1: go online. Wait 30 seconds.
3. Device 2 (REV): tap "Sync now", then the bell.

Expected:
- Step 1: REV's 5-second voice note plays offline (P-NEEDS is kept because
  TRANS worked on it).
- Step 3: REV's Inbox has "{TRANS first name} revised Luke 14:15-24" with
  "The new version answers your Peer Review feedback." Version 2 plays.

Resets: P-NEEDS has Version 2.

### SYNC-013 Two devices publish the same passage offline and agree
Roles: TRANS, TREV · Priority: P1 · Platforms: iOS, Android, Web · Run: Device

Preconditions:
- Both devices are offline: Device 1 (TRANS), Device 2 (TREV).
- Luke 17:20-37 is not started.

Steps:
1. Device 1 (TRANS): record and publish a version of Luke 17:20-37.
2. Device 2 (TREV): one minute later, record and publish a version of the
   same passage.
3. Bring Device 2 online first, wait 30 seconds, then Device 1.
4. On both devices, tap "Sync now", then open Luke 17:20-37 and its history.

Expected:
- Before step 3, each device shows its own version as "Version 1".
- After step 4, both devices show the same two versions, numbered the same
  way, by the same people, in the same order, with the same latest version
  and the same state.
- The history lists the same entries in the same order on both.
- Neither device shows anything refused. Repeating step 3 the other way
  round (Device 1 first) on a fresh fixture gives the same result.

Resets: Luke 17:20-37 has two versions.

### SYNC-014 Notes added offline on two devices end in the same order
Roles: REV, TRANS · Priority: P2 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- Both devices are offline: Device 1 (REV), Device 2 (TRANS).

Steps:
1. Device 1 (REV): add the note "A" to P-BT.
2. Device 2 (TRANS): add the note "B" to P-BT.
3. Device 1: add the note "C".
4. Bring both online. Tap "Sync now" on each.

Expected:
- P-BT's history shows "A", "B" and "C" in the same order on both devices,
  by the order they were made.

---

## Ready for offline

### SYNC-015 Me says how ready the device is
Roles: TRANS · Priority: P1 · Platforms: iOS, Android · Run: Auto

Preconditions:
- Fresh install, signed in as TRANS, online.

Steps:
1. Tap "Me" at once and read "Sync and offline".
2. Wait until the downloads finish ("Ready for offline" no longer says
   "Downloading for offline"). Read it again.
3. Open the Map for LANG-A and count the passages with the kept mark.
4. On Me, tap "Sync and offline". Read "Ready for offline", tap it, then
   tap "What works offline".

Expected:
- Step 1: "Checking this device…", then "{ready} of {n} passages ready on
  this device" while audio downloads.
- Step 2: "{n} passages on this device".
- {n} equals the count in step 3: P-NEW, P-Q1 to P-Q4 (asked of TRANS) and
  every passage TRANS has worked on, such as P-DRAFT, P-SUBMITTED and
  P-NEEDS.
- An account with no kept passages (VIEW) sees "No passages kept on this
  device yet".
- With work waiting to upload or refused, the row says that first instead
  (ACCT-011).
- Step 4: "Sync and offline" opens. "Ready for offline" says "{n} passages
  on this device" too. Opened, nothing says it again, and "What works
  offline" shows "Always on this device" and "Needs a connection".

### SYNC-016 Keep a passage offline, and stop keeping it
Roles: REV · Priority: P1 · Platforms: iOS, Android · Run: Auto

Preconditions:
- P-ASIDE is not kept on REV's device (REV was not asked to work on it and
  has not worked on it; REV reviewed P-DONE in the fixture, so P-DONE is
  kept already).

Steps:
1. Open P-ASIDE. Read the line at the top of the passage.
2. Tap it.
3. Wait until it finishes. Read the line, then Me's "Sync and offline".
4. Open P-ASIDE again and tap the line.

Expected:
- Step 1: "Download for offline", with an outline download button
  (decision 166).
- Step 2: the toast "Kept on this device. It downloads while you are
  connected." The line says "Downloading for offline · {here} of {total}
  files" with an arrow wave.
- Step 3: "On this device", green. Me's count went up by one.
- Step 4: the toast "No longer kept. Its audio may be removed to make
  room." Me's count goes back down.
- A passage kept because REV was asked to review it: tapping its line says
  "Kept because you were asked to work on it." and it stays kept.

### SYNC-017 The Sync screen lists what is always here and what needs a connection
Roles: TRANS · Priority: P2 · Platforms: iOS, Android · Run: Manual

Preconditions:
- At least one kept passage is still downloading.

Steps:
1. Open "Sync and offline" online. Read the "Ready for offline" line, then
   tap it.
2. Go offline and read it again.
3. Tap "What works offline".

Expected:
- Step 1: the line says what Me's row says ("{ready} of {n} passages ready
  on this device"), in amber, then what is left ("{size} of audio to
  download") and, while files come down, "Downloading for offline · {speed}".
  During a language's first download it counts all the language's passages
  ("{filled} of {total} passages ready on this device") and says
  "Downloading this language". Opened, no card says any of it again.
- "Always on this device" and "Needs a connection" do not show until
  step 3.
- Step 2: the line ends "Connect to finish downloading", and nothing says
  "Downloading for offline".
- Step 3: "Always on this device": "Every passage's text, status and
  history in Alpha. Audio, study pictures, maps and study audio of
  passages you were asked to work on, have worked on, or chose to keep."
  (phones).
- "Needs a connection" lists:
  - "Audio and study material of passages not downloaded." (phones)
  - "Study films." (phones)
  - "Reports."
  - "Other languages. Open one while connected to bring it up to date."
- Web: none of this shows (WEB-029).
- When a kept passage holds a recording that has not reached the server:
  "1 recording in your kept passages hasn't been uploaded from the device that
  made it yet, so no device can download it."
- Android, for someone who can let a new person in (Share nearby offers
  it): in the fold, "Install file for a new person" says
  whether this phone has the install file for this version. Online, "Get
  the install file" opens its screen; offline, "Getting the install file
  needs the internet." The "Ready for offline" line adds "Install file for
  a new person: not got yet" (or "…: for an older version") in amber until
  it has the file, then "Install file got"; while files come down it says
  those instead, still in amber.

### SYNC-036 What your passages take along: the person's own choice, for offline
Roles: VIEW · Priority: P1 · Platforms: iOS, Android · Run: Auto

Under Ready for offline, the types of reference material the person's own
passages (asked of them, or worked on) download for offline with, and a
sheet to change them. The choice is kept on the device, and the next book's
download list starts from it (`docs/offline-content-plan.md` section 2,
`docs/decisions/2026-12-11-reference-material-downloads-by-type-and-each-person-chooses.md`).
Only the types the admins offer are listed (SETUP-089). The web test is in
`e2e/ui/12-offline-content.spec.ts`.

Preconditions (in addition to the global ones):
- As MAP-037: Alpha recommends a Bible kept in the organization's library.
- Alpha's switches as they start: Videos off in the language, every other
  type on.

Steps:
1. VIEW: Me → Sync and offline. Open "Ready for offline" and read "What your
   passages take along".
2. Tap "Change what comes" and read the sheet.
3. Turn "Bible text" and "Notes and dictionaries" off. Close the sheet.
4. Reload the page (a phone: close the app and open it). Open Ready for
   offline again.
5. On Alpha's map, open Luke and tap "Download".

Expected:
- Step 1: "Passages you work on download for offline with: Bible text, Bible
  audio, Study guides and Notes and dictionaries."
- Step 2: the sheet says what downloads by itself and ends "Online, all of
  it still opens."; a switch for each of the four types, all on, and none for
  Videos; no sizes. Under them: "A book you already downloaded keeps its own
  list. Change it on the book."
- Step 3: "Passages you work on download for offline with: Bible audio and
  Study guides."
- Step 4: the same words.
- Step 5: "Bible text" in the sheet's list starts off.

### SYNC-038 Which passages this device keeps, with their sizes
Roles: VIEW · Priority: P1 · Platforms: iOS, Android · Run: Auto

Under Ready for offline, the passages of the open language that this device
keeps, in the language's order, with the size of each. The sizes count
recordings, reference audio and study files; Bible text is not counted. The
web test is in `e2e/ui/12-offline-content.spec.ts`.

Preconditions:
- VIEW keeps no passage on this device.

Steps:
1. VIEW: Me → Sync and offline. Open "Ready for offline".
2. Open P-SUBMITTED and tap "Download for offline". Wait for "On this
   device".
3. Open "Ready for offline" again.
4. Tap the download button on P-SUBMITTED's row, then tap it again.
5. Tap the row.

Expected:
- Step 1: no list of kept passages.
- Step 3: "Passages kept on this device · {size}", and P-SUBMITTED's name
  with "{size} on this device". A passage with audio still to come adds
  "{size} of audio to download"; one with no files says "No files yet".
- Step 4: the row says "No longer kept. Its audio may be removed to make
  room." and stays in its place; the second tap keeps the passage again. A
  passage that is the person's own work stays kept, and its button says why.
- Step 5: P-SUBMITTED opens.
- More than 5 kept passages: the first 5 show, with "Show … more" under
  them. Where passages share a file: "A file that several passages use
  counts in the size of each, and once in the total."

### SYNC-039 The space used by organization, language, book and passage: remove some, and never work not uploaded
Roles: TRANS · Priority: P0 · Platforms: iOS, Android · Run: Auto

"Space used on this device" under Ready for offline. The web test is in
`e2e/ui/12-offline-content.spec.ts`. The test gives the device 620 MB
of free space; the marks on the lines need a full phone, and are checked by
hand.

Preconditions:
- P-DONE is on this device. The device cannot upload recordings.

Steps:
1. TRANS: record and publish P-NEW. It stays on this device alone.
2. Me → Sync and offline. Open "Ready for offline". Open the language, then
   Luke.
3. Tap the trash button of P-DONE, then Cancel. Tap it again and confirm.
4. Tap the trash button of P-NEW.
5. Tap the trash button of the organization and confirm.
6. Close the app and open it again. Open "Ready for offline".
7. Let the device upload. Tap "Sync now".
8. By hand: fill the phone until less than 1 GB is free. Open the app.

Expected:
- Step 2: the organization, its languages, their books (or the template's
  folders) and passages, each with its size, the largest organization and
  language first. The lines above P-NEW say "1 passage has work that isn't
  uploaded yet".
- Step 3: the sheet says how much goes, and that the server keeps
  everything. Cancel removes nothing. After confirming, P-DONE is gone from
  the list, and "{size} removed from this device." shows.
- Step 4: "Nothing can be removed now.", with no red button.
- Step 5: the sheet names P-NEW as staying. Only P-NEW is left.
- Step 6: nothing that was removed came back.
- Step 7: P-NEW's recordings reach the server.
- Step 8: an amber mark on the sync cloud, on "Ready for offline" with the
  free space, and on the organization, language and book that use the most.
  Where LangQuest uses little, it says to remove photos, videos or other
  apps, and marks no line.
- On a phone, a bar shows the whole storage: LangQuest, other and free, each
  with its size.

---

### SYNC-018 Work refused after removal is kept and shown
Roles: TRANS, COORD · Priority: P0 · Platforms: iOS, Android, Web · Run: Auto (web; phones by hand)

This test expects a refusal (G10.2 does not apply).

Preconditions:
- Device 1 (TRANS) is offline. Device 2 (COORD) is online.

Steps:
1. Device 1 (TRANS): open P-Q1, record and publish Version 1.
2. Device 2 (COORD): "Manage", "Members", open TRANS, and use "Remove from
   language" for LANG-A (PEOPLE).
3. Device 1: go online. Wait 60 seconds.
4. Device 1: look at My Work, then open "Sync and offline" (from the chip
   or Me).
5. Device 1: open P-Q1.

Expected:
- Step 4: if the server refused the whole language, My Work's chip and the
  status card say "Not syncing", and the card "The server refused this
  account for this organization."
- "Refused by the server" comes first, already open, with "{n} change(s)".
  It lists P-Q1, with a red flag and "{n} change(s) · Not allowed for this
  role".
- "Uploads" does not count them, and they are not deleted.
- Me's "Sync and offline" row says "This account cannot sync this
  organization" when the whole language is refused.
- Step 5: Device 1 no longer shows Version 1 as published (refused work
  leaves the passage), but P-Q1 is still listed under "Refused by the
  server".
- Device 2 never shows Version 1 of P-Q1.

Known issue (2026-10-12): removing TRANS's only assignment may leave the
device with no privileges once it hears of the removal; the app then routes
to "Join your team", where Sync cannot be opened, so the refused work is
kept but cannot be seen. Record which happens.
Not reproduced on the web (2026-10-13): the device stayed in the
organization, the chip said "Not syncing" and Sync listed the refused
work.

Resets: TRANS is not in LANG-A. SYNC-020 puts TRANS back.

### SYNC-019 Work refused after a role change is kept and shown
Roles: TRANS, COORD · Priority: P0 · Platforms: iOS, Android, Web · Run: Auto (web; phones by hand)

This test expects a refusal (G10.2 does not apply).

Preconditions:
- Device 1 (TRANS) is offline. Device 2 (COORD) is online.

Steps:
1. Device 1 (TRANS): open P-Q2, record and publish Version 1.
2. Device 2 (COORD): change TRANS's role at LANG-A from Translator to
   Reviewer (PEOPLE).
3. Device 1: go online. Wait 60 seconds. Tap "Sync now".
4. Device 1: open "Sync and offline".
5. Device 1: open My Work, then Me.

Expected:
- "Refused by the server" comes first, already open, with "{n} change(s)".
  It lists P-Q2 with "{n} change(s) · Not allowed for this role", and a tap
  opens it. The server's own reason is English and stays in the log.
- The status still says "Live" (or "Connected"): the rest of this person's
  work still goes.
- P-Q2 on Device 1 no longer shows Version 1. Device 2 never does.
- The refused work is still on Device 1.
- Step 5: My Work's sync icon is the red warning, read out as "Live, Refused
  · {n}", and Me's "Sync and offline" row says "Refused · {n}" (PLAN.md
  invariant 1).

Fixed (2026-10-13): outside the Sync screen nothing says work was
refused: My Work's chip and Me's "More settings" count only waiting work and
whole-account refusals. A person who never opens Sync is not told
(PLAN.md invariant 1 asks that it be shown). Confirmed on the web
(2026-10-13); the fix needs a refused-event count on the language handle
(useLanguage.ts) for My Work's chip and Me. The Sync screen now reads
refused events from the device's log for every language of the
organization, not only from the open language's client (2026-10-13).

Resets: TRANS is a Reviewer at LANG-A. SYNC-020 puts TRANS back.

### SYNC-020 Refused work goes again when access returns
Roles: TRANS, COORD · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto (web; phones by hand)

Preconditions:
- SYNC-018 or SYNC-019 has just run, with work refused on Device 1.

Steps:
1. Device 2 (COORD): give TRANS the Translator role at LANG-A again.
2. Device 1 (TRANS): wait 60 seconds, then tap "Sync now" on Sync and
   offline twice.
3. Device 2: tap "Sync now" and open P-Q1 and P-Q2.

Expected:
- Step 2: the refused work goes, and "Refused by the server" is gone from
  the screen. My Work's sync icon is the plain one again.
- Step 3: Version 1 of each is there, by {TRANS}, and plays.
- If they stay refused, record the reasons shown.

---

## Audio transfer

### SYNC-021 Upload progress
Roles: TRANS · Priority: P0 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- The network is slowed to about 256 kbit/s up (Network Link Conditioner,
  the emulator's network speed, or Chrome's throttling).

Steps:
1. Record and publish 60 seconds on P-Q3.
2. Open "Sync and offline" at once, and tap "Uploads".

Expected:
- "Uploads" says "1 passage waiting to upload · Uploading · {speed}" (speed
  in "B/s", "KB/s" or "MB/s"). Opened, P-Q3 says "{m} of {n} recordings
  uploaded", with a box per recording that turns green as it goes.
- When done, "Uploads" says "All uploaded". COORD can play the recording.

### SYNC-022 An upload cut off by the network carries on
Roles: TRANS · Priority: P1 · Platforms: iOS, Android, Web · Run: Device

Preconditions:
- Slow network, as in SYNC-021.

Steps:
1. Record and publish 60 seconds on P-Q4. Open "Sync and offline" and tap
   "Uploads".
2. When about half the recordings have gone, go offline for 2 minutes.
3. Go online.

Expected:
- Step 2: "Uploads" still says what waits. Nothing is marked refused. The
  status says "Offline".
- Step 3: the upload carries on by itself without "Sync now", and ends at
  "All uploaded". COORD can play the whole recording, with no gap or repeat.

### SYNC-023 Killing the app during an upload
Roles: TRANS · Priority: P1 · Platforms: iOS, Android · Run: Device

Preconditions:
- Slow network, as in SYNC-021.

Steps:
1. Record and publish 60 seconds on Luke 17:1-10. Open "Sync and
   offline".
2. While "Uploads" says "Uploading", kill the app.
3. Open the app again.

Expected:
- The work is still there: Luke 17:1-10 shows the version, which plays from
  the device.
- "Uploads" says what is still to go and carries on, then "All uploaded".
- COORD can play the whole recording.

### SYNC-024 A large backlog goes in pages
Roles: ADMIN · Priority: P2 · Platforms: iOS, Android, Web · Run: Manual

Preconditions:
- Offline. More than 200 events waiting, which the screen does not count
  (it counts passages): make them by repeated work, such as notes and
  "Already happened", each taken back with "Undo" in "Versions and history"
  → "History", or any developer tool that writes ordinary events.

Steps:
1. Open "Sync and offline" and read "Uploads".
2. Go online and watch it.
3. Read the Worker or Supabase log for the append requests.

Expected:
- "Uploads" says "All uploaded" within a few minutes.
- No single request carries more than 200 events.
- No "Refused by the server" shows. COORD sees all of the work.

Changed (2026-10-16, decision 134): no toast offers Undo; History's Undo takes back each note and logged check.

### SYNC-025 Kept audio plays offline, other audio says it needs a connection
Roles: TRANS · Priority: P1 · Platforms: iOS, Android · Run: Device

Preconditions:
- Me says every kept passage is on this device. Then the device goes
  offline.

Steps:
1. Open P-NEEDS (kept) and play Version 1 and the feedback's voice note.
2. Open P-DONE (not kept by TRANS, unless TRANS worked on it) and try to
   play it.

Expected:
- Step 1: both play.
- Step 2: the offline line says "Audio not on this device" with "You can
  read it and record, but its audio needs a connection." (or "…its audio
  and study pictures need a connection."). Playing fails with a message,
  such as "Audio could not load. Check your connection and try again.",
  and no crash.

### SYNC-026 Audio another device made comes down by itself
Roles: TRANS, REV · Priority: P2 · Platforms: iOS, Android · Run: Auto

Automated as a Maestro flow; REV's voice note is made beside it with
`npx tsx e2e/ui/sync-wrap.ts rev-voice-note <world.json>`.

Preconditions:
- Device 1 (TRANS) is on Sync and offline (Me → "Sync and offline").

Steps:
1. Device 2 (REV): record a 30-second voice note as feedback on P-SUBMITTED
   (REV).
2. Watch Device 1's "Ready for offline" line.

Expected:
- It adds "{size} of audio to download · Downloading for offline · {speed}",
  then drops it (P-SUBMITTED is kept on TRANS's device).
- The voice note then plays on Device 1 offline.

---

## Starting without a connection

### SYNC-027 The app opens offline where it was
Roles: TRANS, VIEW · Priority: P1 · Platforms: iOS, Android · Run: Auto

Automated for TRANS as a Maestro flow in three parts (PART=a, b, c); the
local server is cut between them (its header says how). VIEW stays manual.

Preconditions:
- Signed in, and the home screen was reached online at least once.
- One note is waiting to upload.

Steps:
1. Kill the app. Go offline.
2. Open the app.

Expected:
- It opens on the remembered home: TRANS on "My Work", VIEW on "All
  Languages". It does not wait on a spinner or go to Sign In.
- My Work's sync icon says "Offline, 1 passage waiting to upload" (TRANS).
- Passages, the Map and Me work from what is on the device.
- Going online sends the note.
- Web: a reload needs a connection to load the page (no offline start on
  the web, decision 58).

### SYNC-028 Storage that will not open says so
Roles: TRANS · Priority: P2 · Platforms: iOS, Android · Run: Manual

Preconditions:
- A way to make the database fail to open (for example, on a debug build,
  a database file replaced by an unreadable one). Ask the developer.

Steps:
1. Open the app.
2. Tap "Try again".

Expected:
- A screen "LangQuest could not open its storage" with "Nothing was
  deleted. Try again; if it keeps happening, restart the app." and "Code for
  your team: {code}", the code selectable.
- "Try again" opens storage again; once the cause is gone, the app opens.
- No crash screen and no endless spinner.
- The web's version is WEB-014.

---

## The update banner

These need a build with updates turned on: a store build (TestFlight or
internal testing), not a dev client. Its next update is the one a merge into
`main` publishes; never publish one by hand.

### SYNC-029 A new update downloads and restarts on a tap
Roles: TRANS · Priority: P1 · Platforms: iOS, Android · Run: Manual

Preconditions:
- A newer update has been published to the build's channel.

Steps:
1. Open the app (or bring it back to the foreground).
2. Watch the top of the screen.
3. Tap the banner when it says the update is ready.

Expected:
- Step 2: a line "Downloading update…" (or "Downloading update… {percent}")
  with a spinner, then a coloured banner "Update ready — tap to restart".
- Step 3: "Restarting…", then the app opens on the new update. Sync's build
  line names the new update id.
- Work waiting before the restart is still waiting after it.
- With nothing new, no banner shows.

### SYNC-030 The update banner offline
Roles: TRANS · Priority: P2 · Platforms: iOS, Android · Run: Manual

Preconditions:
- The device is offline when the app comes to the foreground.

Steps:
1. Put the app in the background and bring it back.
2. Go online and bring the app back again.

Expected:
- Step 1: no update banner at all (decision 166). Offline is shown where it
  belongs: the sync icon, with its number when anything waits.
- Step 2: the app checks again; a download shows "Downloading update…",
  then "Update ready — tap to restart".
- The line adds a percentage that follows the bytes that came
  ("Downloading update… 42%"), never more than 99%
  (`updateDownloadModel.ts`). An iPhone build from before 2026-12-26 shows no
  number.

### SYNC-031 A failed update says nothing on screen
Roles: TRANS · Priority: P2 · Platforms: iOS, Android · Run: Manual

Preconditions:
- The update server answers with an error that is not a lost connection
  (for example, a broken update on the channel).

Steps:
1. Bring the app to the foreground.

Expected:
- No banner: nothing on screen could help, and Android words a lost
  connection as an error ("Unable to resolve host u.expo.dev"), so a
  failure is never shown (decision 166). Diagnostics get the reason.
- The next return to the app checks again. The app keeps working on the
  running build.

### SYNC-032 The web offers a reload for a new version
Roles: TRANS · Priority: P1 · Platforms: Web · Run: Auto

Runs against the exported web build only: the dev server's page has no
build id and never asks for `/version.json` (the test skips there).

Preconditions:
- Playwright answers `/version.json` with a `build` different from the
  running page's.

Steps:
1. Load the app. Wait for My Work.
2. Tap the banner.

Expected:
- Step 1: a banner "A new version of LangQuest is ready. Reload to use it."
- Step 2: the page reloads.
- The page never reloads by itself.
- The check runs again when the tab is shown again and every hour.
- While recording, the tap does nothing (WEB-026).

## Telling the truth offline

### SYNC-033 Offline, nothing claims a download, an upload or that nothing is new
Roles: TRANS · Priority: P0 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- The device has caught up, then goes offline.

Steps:
1. Open Luke 1:1–4 (not kept: nobody asked TRANS for it, and TRANS never
   worked on it). Read the line at the top, and tap it.
2. Record and publish a part on P-Q4.
3. Open "Sync and offline".

Expected:
- Step 1: the line reads "Download needs a connection" and does nothing when
  tapped: no download offered, no toast, no "Kept on this device"
  (decision 166). On a phone where Share nearby can run, keeping it is
  offered offline instead: the line reads "A teammate's phone can bring it",
  and once kept, "Waiting for a teammate's phone"
  (docs/decisions/2026-11-25-text-goes-whole-and-recordings-go-by-want.md);
  the web, where this test runs, never can.
- Step 2: the toast ends "Your team gets it when this device is connected."
  The sync icon says "Offline, {n} passage(s) waiting to upload" (the recording and its version
  are one passage), and no bar above the screen says it
  (docs/decisions/2026-12-03-the-sync-cloud-alone-says-what-waits-to-upload.md).
  Nothing says "Uploading". On Sync and offline, Uploads says the same, and P-Q4's row
  "0 of {n} recording(s) uploaded".
- Step 3: "Ready for offline" says how many passages are on this device
  and, where some are not ready, "Connect to finish downloading", never that
  it downloads. Nothing says "Up to date": what is new on the
  server cannot be known. Nowhere says "All uploaded".
- Online, "Uploading" and a moving download show only while a file is
  going up or coming down, and a kept passage says "On this device" only
  once the device has counted every file of it; until then "Checking this
  device…".

### SYNC-034 Connected but the server does not answer
Roles: TRANS · Priority: P0 · Platforms: iOS, Android, Web · Run: Auto (web; phones by hand)

Preconditions:
- The device has caught up and Sync says "Live".
- The web test holds back every request to the server and the live
  channel's answers while the browser stays online: a VPN with no internet
  behind it, a hotspot's sign-in page, a SIM out of data. On a phone, turn
  on a VPN whose server is unreachable.

Steps:
1. Cut the server off. Watch Sync.
2. Let the server answer again.

Expected:
- Step 1: within half a minute Sync says "Offline", though the phone says
  it is connected. The app asks the server itself after 20 seconds with no
  answer and waits 8 seconds (decision 166).
- Step 2: "Offline" goes within half a minute, and sync carries on.

### SYNC-040 A passage of another language opened from the Inbox as the connection drops
Roles: COORD · Priority: P1 · Platforms: iOS, Android, Web · Run: Auto

Preconditions:
- TRANS has recorded P-SUBMITTED in Alpha and asked COORD to check it.
- Bravo has the same passage, with nothing recorded. COORD has it open, on a
  device that has never opened Alpha.

Steps:
1. Go back, open the Inbox from the bell and tap the row about P-SUBMITTED
   ("In Alpha").
2. Lose the connection before Alpha has finished downloading.
3. Connect again.

Expected:
- Step 2: the passage's screen says "Not on this device yet" under what its
  line knows. It never shows the passage as not started, with "Record".
- Step 3: the same screen becomes the passage's record, with its version
  under "Versions and history".
- Added (2026-12-31).

### SYNC-037 A sync that spans a frozen hidden tab is not read as slow
Roles: TRANS · Priority: P2 · Platforms: Web · Run: Auto

Preconditions:
- The device has caught up: its next sync has nothing to move.
- The web test holds the language's next pull, and holds the app's first
  diagnostics delivery until the end, so the records written meanwhile go
  in the deliveries after it (the app delivers at most every 10 minutes).

Steps:
1. A sync starts, and its pull is out. Leave the tab for another; the
   browser freezes the hidden tab (the test says the tab is hidden and stops
   the page's JavaScript with the debugger, as headless Chromium neither
   hides nor freezes a tab).
2. About 12 seconds later the pull is answered, the tab runs again, and
   the translator comes back to it.
3. Another device adds a note to P-SUBMITTED, and this one pulls it.

Expected:
- No `sync` record of the language from step 1 on says the sync took
  10 seconds or more of its own: `ms`, `applyMs` and `pullNetMs` are each
  under 10 s (docs/diagnostics.md). The frozen time was nobody's wait.
- The frozen sync moved nothing, so it has a record only when its own time
  was 2 s or more; then it gives the time the tab was hidden as `awayMs`,
  10 s or more.
- Step 3's sync has its record (it pulled the note), which shows the
  deliveries held every record written before it.

### SYNC-035 The day to update by, and the days before the minimum version stops downloads
Roles: TRANS · Priority: P2 · Platforms: iOS, Android · Run: Manual

Preconditions:
- On the local stack, a store version above the phone's own is recorded as
  live 2 days ago, so it becomes the lowest version that may sync in 19
  days (docs/decisions/2026-12-10-the-minimum-version-rises-by-itself.md):
  `select record_app_release('<platform>', '2099.101.0', now() - interval '2 days', null)`
  and `update server_config set min_version_days_from = now() - interval '30 days'`.

Steps:
1. Close the app and open it again.
2. Record the version as live 15 days ago instead
   (`update app_releases set live_since = now() - interval '15 days' where version = '2099.101.0'`),
   then close the app and open it again.
3. Tap "Update".
4. Record the version as live 22 days ago instead, then close the app and
   open it again.
5. Set the phone's date one day ahead and open the app with a connection;
   then do it once more.

Expected:
- Step 1: a bar says "You will be required to update on <the day 19 days
  from now>", with "Update" and a close button.
- Step 2: the bar says the day 6 days from now, and has no close button,
  closed before or not. Sync carries on.
- Step 3: the store page opens.
- Step 4: a bar says "You are required to update now", with "Update" and
  no close button, and Sync still downloads.
- Step 5: after the second time, "Please update the app" covers the screen,
  and below it the phone still sends its own work (SYNC-006).

Resets: delete the row from app_releases, set min_version_days_from back to
when the migration ran, and set the phone's date back.
