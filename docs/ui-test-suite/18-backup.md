# 18. Backup and restore (BKUP)

Saving work that has not reached the server onto a card or stick, bringing it
back on this phone or a new one, and a teammate uploading it in the web app
(`docs/backups.md`).

Read [the README](README.md) first: G1 to G10, the fixture and the accounts
apply here.

Backups are off for every organization until staff turn them on. Where a test
says so, turn them on in the fixture's organization:

```bash
npm run org-feature -- grant <org> backup
```

The phone runner does it for ORG2 alone (`scripts/ui-fixture.ts
--second-org-features`), so the phone tests here use OWNER2, and every other
phone test runs with backups off (NEAR-002 checks that nothing shows). Share
nearby is on there too: a phone signs the work in a backup only where it is.
The keys are the local stack's own (`docs/environments.md`, The local stack's
keys).

The phone tests need a memory card. In the Android emulator the runner makes
one for the run (`scripts/maestro-ui.mjs`). The tests marked Device need a
real card, stick or phone.

Two words the tests keep apart, as the app does:
- **Save a backup**: one file, written once, for a card or stick that is then
  taken out and kept away from the phone. It helps when the phone is lost,
  stolen or broken.
- **Keep a copy on this phone's memory card**: a folder on a card that stays
  in the phone and is updated by itself. It helps when the phone breaks or is
  reset, and is lost with the phone.

---

## In the web app

### BKUP-001 Upload a teammate's backup
Roles: COORD, LADMIN · Priority: P1 · Platforms: Web · Run: Auto

Preconditions:
- Backup and Share nearby are on in ORG.
- TRANS's phone worked with no internet: it published Version 1 of P-NEW in
  two parts and added a note. None of it reached the server, and the phone is
  gone. TRANS had saved a backup.

Steps:
1. As COORD, open "Sync" and tap "Upload a backup".
2. Tap "Choose backup files" and choose the backup.
3. Wait for the result. Open P-NEW, then "Versions and history".
4. As LADMIN, in another browser, upload a copy of the same file.

Expected:
- 1: the fold's line says "No backups uploaded yet.".
- 2: "The server is opening it…", then "{n} changes delivered · 2 recordings
  stored", with no reload.
- 3: Version 1 is there, published, by TRANS and not by COORD. Both
  recordings are on the server.
- 4: "{n} were already on the server". P-NEW still has one version.

### BKUP-002 A file that is no backup, and an organization with backups off
Roles: ADMIN, OWNER2 · Priority: P1 · Platforms: Web · Run: Auto

Preconditions: Backup is on in ORG and off in ORG2.

Steps:
1. As ADMIN, open "Sync", "Upload a backup", and choose a photo.
2. As OWNER2, open "Sync".

Expected:
- 1: "That is not a LangQuest backup. Choose every file of the backup, or the
  folder it is kept in." Nothing is uploaded: "No backups uploaded yet."
  stays, and "Choose backup files" still works.
- 2: there is no "Upload a backup".

### BKUP-003 An upload that stopped goes on where it stopped
Roles: COORD · Priority: P1 · Platforms: Web · Run: Auto

Preconditions: Backup and Share nearby are on in ORG. TRANS's backup is over
5 MB, so it goes up in two parts.

Steps:
1. Choose the backup. The connection drops after the first part.
2. With the connection back, choose the same file again.

Expected:
- 1: "The connection dropped. Choose the same files again to go on where it
  stopped." The upload's row says "Not all of it was uploaded. Choose the same
  files again."
- 2: "{n} changes delivered · 1 recording stored". The first part was sent
  once.

### BKUP-004 Upload the folder a phone keeps a backup in
Roles: ADMIN · Priority: P1 · Platforms: Web · Run: Auto

Preconditions: Backup and Share nearby are on in ORG. A card holds the folder
that TRANS's phone kept up to date, inside a folder named Backup.

Steps:
1. Open "Upload a backup" and tap "Choose a backup folder".
2. Choose the card itself.

Expected:
- The backup in the folder inside is found: "{n} changes delivered · 1
  recording stored". The work is TRANS's, and the recording is on the server.

---

## On a phone

### BKUP-005 Save a backup, lose what the phone holds, and restore it
Roles: OWNER2 · Priority: P1 · Platforms: Android · Run: Auto

Preconditions: Backup is on in ORG2. A memory card is in the phone.

Steps:
1. Go offline and add a note to a passage of Charlie.
2. Open "Sync and offline", then "Backup". Tap "Save a backup", type the
   password, and choose a folder on the card.
3. Still offline, clear the app's data. Go online and sign in again. Look at
   the passage.
4. Go offline. Open "Backup", tap "Restore from a backup", then "Choose the
   backup folder", and choose the folder. Type a wrong password, then the
   right one. Tap "Restore".
5. Go online. Look at the passage.

Expected:
- 2: before, "Not on the server yet: 1 change." After, "Saved", "It holds 1
  change", "It is one file." and what to do before taking the card out. The
  fold says "All of it is in your last backup."
- 3: the note is gone: the passage has no History.
- 4: the wrong password says "That is not the password this backup was saved
  with." The right one says what the backup holds and when it was saved.
  Then "Restored" and "1 of your changes will go to the server when you are
  next online.", with no internet at any point.
- 5: "The server has all your work. Nothing to back up." The note is in the
  passage's History.

### BKUP-006 Keep a copy on the memory card
Roles: OWNER2 · Priority: P1 · Platforms: Android · Run: Auto

Preconditions: Backup is on in ORG2. A memory card is in the phone.

Steps:
1. Offline, with nothing waiting to upload, open "Backup" and tap "Keep a
   copy on this phone's memory card". Type the password.
2. In the picker, choose a folder of the phone's own storage.
3. Tap "Continue" and choose a folder on the card.
4. Add a note to a passage. Open "Backup" again.
5. Turn the switch off.

Expected:
- 1: "Save a backup" is not offered, since the server has all the work.
- 2: "That folder is not on a memory card." and where to find the card. The
  password is still typed.
- 3: "Saved", "Nothing to back up." The switch is on.
- 4: with no tap and no password, "All of it is on the card." within about a
  minute. The fold also says "If the phone is lost or taken, this copy goes
  with it." and still offers "Save a backup".
- 5: the switch goes off at once, and the button to turn it on is back.

### BKUP-007 A real memory card, left in the phone
Roles: any with Translate · Priority: P1 · Platforms: Android · Run: Device

Preconditions: An Android phone with a memory card slot. Backup is on.

Steps:
1. Turn on "Keep a copy on this phone's memory card". Record a part offline.
2. In the phone's storage settings, eject the card and take it out. Record
   another part. Look at Me, then at "Backup".
3. Put the card back. Look at "Backup" again.
4. In Android's Files app, rename the folder on the card. Look at "Backup",
   and follow what it offers.
5. Take the card out while a copy is being written.

Expected:
- 1: the copy is made by itself.
- 2: Me's "Sync and offline" row and the fold say "The backup's memory card is
  not in the phone".
- 3: the words go, and the second part is on the card, with no tap.
- 4: "The backup folder was renamed or removed". "Choose the backup folder"
  goes on in the renamed folder, with no password.
- 5: the fold says so. With the card back, the backup is whole: it restores.

### BKUP-008 A USB stick on an Android phone, taken away
Roles: any with Translate · Priority: P1 · Platforms: Android · Run: Device

Preconditions: An Android phone and a USB-C stick. Backup is on.

Steps:
1. Offline, record a passage. Plug the stick in. Tap "Save a backup".
2. Do what "Saved" says before taking the stick out. Take it out.
3. Record another part. Look at "Backup".
4. On another Android phone, signed in once in town as the same person and now
   offline, plug the stick in and restore.
5. Restore the same backup there again.

Expected:
- 1: the picker opens on the stick, not on the phone.
- 3: "Not in your last backup: 1 recording and …" so the person knows to save
  again.
- 4: the passage is back and plays, with no internet.
- 5: "{n} were already on this phone." Nothing is doubled.

### BKUP-009 A USB stick on an iPhone, kept up to date
Roles: any with Translate · Priority: P1 · Platforms: iOS · Run: Device

Preconditions: An iPhone with USB-C and a stick. Backup is on. Try a stick
formatted APFS, one FAT32 and one exFAT.

Steps:
1. Tap "Keep one backup up to date" and type the password. Read "Choose the
   USB stick", plug the stick in, and follow the numbered steps.
2. Take the stick out. Record a part offline. Tap "Update the backup".
3. Plug the stick in and tap it again.
4. Restore it on another iPhone.

Expected:
- 1: the page says "The USB stick is in the phone." and names it by its own
  name, in each format. The drawing matches the phone's own folders.
- 2: "The stick is not in the phone. Plug it in, wait a moment, then tap
  again."
- 3: the new part is written, with no password and no folder to choose.
- 4: the work is back and plays.

### BKUP-010 A backup over 4 GB on a FAT32 card
Roles: any with Translate · Priority: P2 · Platforms: iOS, Android · Run: Device

Preconditions: Over 4 GB of recordings not yet on the server. A card or stick
formatted FAT32, which holds no file over 4 GB.

Steps:
1. Save a backup.
2. On another phone, restore it, choosing all its files but one.
3. Restore the file left out.

Expected:
- 1: "It is {n} files. Keep them together."
- 2: "Files still missing: {files}. Restore them when you have them." The rest
  is restored.
- 3: everything is back.

### BKUP-011 Restore before the language is on the phone
Roles: any with Translate · Priority: P2 · Platforms: iOS, Android · Run: Device

Preconditions: A new phone, signed in, whose language has not downloaded.

Steps:
1. Restore a backup of work in that language.
2. Connect, and let the language download.

Expected:
- 1: "Download 1 more language to see all of it."
- 2: the work shows and goes to the server.

### BKUP-012 A backup from a phone that was revoked
Roles: ADMIN · Priority: P1 · Platforms: Web · Run: Device

Preconditions: A person saved a backup, their phone was taken, and its key was
then revoked.

Steps:
1. As a teammate, upload the backup.

Expected:
- The work made before the phone was revoked is delivered as that person's.
  What is refused is counted and said, and nothing is dropped in silence.

### BKUP-013 The time the password takes on the cheapest phone
Roles: any · Priority: P2 · Platforms: Android · Run: Device

Preconditions: The cheapest phone the field uses.

Steps:
1. Save a backup and restore it. Time "Checking…" and the bar each time.

Expected:
- A bar moves the whole time, and the phone answers to a tap on Cancel. Write
  the seconds in Notes.
