# Backups

Kind: reference

A backup is a sealed copy of the work on a phone that the server does not have yet, saved to a
memory card or a USB stick, so a lost or taken phone loses none of it. It is the way back when
Share nearby cannot help: the whole team's phones taken at once, or a phone lost before anyone
shared with it. The plan and its reasons are `docs/backup-files-plan.md`. The decisions:

- `docs/decisions/2026-12-18-backups-are-sealed-for-the-server-and-the-password.md`
- `docs/decisions/2026-12-18-a-backup-holds-only-unsent-work.md`
- `docs/decisions/2026-12-18-backups-are-off-until-staff-turn-them-on.md`
- `docs/decisions/2026-12-18-android-keeps-a-backup-in-a-folder.md`
- `docs/decisions/2026-12-18-an-iphone-keeps-a-backup-in-a-folder-updated-by-hand.md`
- `docs/decisions/2026-12-18-a-backup-never-signs-anyone-in.md`
- `docs/decisions/2026-12-18-the-web-app-delivers-a-backup-by-the-relays-rule.md`
- the amendments to decisions 168 and 236.

## Where it differs from the plan

- **The container is LangQuest's own, not a zip**, and a file is whole when its trailer and index
  open, not after a rename: Android's storage framework cannot rename a file once written.
- **No share sheet.** The person picks a folder (a card, a stick, Downloads); Quick Share and
  AirDrop wait for a sharing module the app does not have.
- **scrypt, not Argon2id**, its mixing in the app's own native code (`modules/backup-native`), or in
  JavaScript (`scryptModel.ts`) at a third of the cost in a build made before that module; its time
  on the cheapest field phone is still to measure, and a later file can ask more.
- **The kept folder keeps the backup's data key**, not a key derived from the password, and any
  sign-out drops it.
- **An iPhone keeps a folder too**, updated by hand with no password, where the plan had iPhones
  save only by hand.
- **The web app takes a kept folder too**, packed into one upload in the browser.
- **A phone can send a backup to the server** when it cannot open it itself (a forgotten password,
  someone else's backup), where the plan had only the web app.
- **Me says when the kept copy could not be written**, where the plan had no reminders.

## Who has it

Nobody until staff turn it on for an organization:

~~~sh
npm run org-feature -- grant <org> backup
~~~

The phone learns of it from `get_user_state`'s `orgFeatures` (`apps/mobile/src/nearby/nearbyFlag.ts`)
and keeps the answer (`backupOrgs:<profileId>` in the log's meta), so Backup works offline. A
build saves a backup only when it carries the server's public key (`EXPO_PUBLIC_BACKUP_KEYS`):
`docs/environments.md`, The backup key. The local stack and the phone test build have a pair of
their own (The local stack's keys, there).

## What a backup holds

| Holds | Leaves out |
| --- | --- |
| Every `pending`, `nearby` and `rejected` row, in the organizations whose backups are on | The language's text: checkpoint, passages, names, library documents |
| With nearby on: those rows as the signed batches Share nearby sends, signed first where still unsigned | Every session, token and key |
| The recordings the server has not confirmed, in every language: those the rows name, and those whose change went up first and whose upload is still waiting, with a teammate's nearby mark | The lock, the disguise code, diagnostics |

`packages/sync/src/backupContents.ts` reads it (`backupContentsOf`, with the store's
`unsentStreams`). A change goes up before its recording, and a phone syncs only the language it
has open, so the second kind matters: each language's session keeps its upload list in the
store's meta (`packages/sync/src/unsentFiles.ts`), and a save, the count in the fold and the kept
copy's update all read every language's from there. A long list is kept in parts, so that one
file sent writes one small part. The organization's session keeps the same list for the shared
words' recordings (`OrgSession.unsentFiles`, under `_org`). The list is all the server lacks, a teammate's
file this person may not send among it. A restore adds the recordings it brought back to it, and
those it found here already, since a restore the phone stopped may have brought them; else
nothing would say they are here while their language is closed. One open on screen is read again
(`LanguageSession.restored`), so what came back counts and goes at once, and the copy on the card
is brought up to date as the restore sheet closes. A language that is not all on the
phone yet (just restored, opened offline, its download cut off) keeps on the list what it cannot
name so far, and drops it once a sync left all of it here. A file the server has at another size is
still to upload. Until 2026-12-21 only a save by hand added
them, and only the open language's: the kept copy's update removed recordings the server did not
have, and the fold could say the server had all the work when it did not.

## The file

LangQuest's own container (`packages/core/src/backupFormat.ts`), one file or a folder:

| Part | What | Sealed |
| --- | --- | --- |
| Header | `LQBACKUP`, the format, the organization ids, part number, both wraps of the data key | No |
| Pieces | Events (signed batches or unsigned rows, at most 500 rows each) and files, each in 1 MiB AES-256-GCM chunks | Yes |
| Index | Who saved it and when, each piece's kind, place, size and hash | Yes |
| Trailer | `LQBKEND1` and where the index starts | No |

- **Whole or refused.** A file is whole only when its trailer and index open. Android's storage
  framework cannot rename a file, so a file cut short (a card pulled out) is refused as
  `unfinished`, never half restored.
- **Each piece once.** Until 2026-12-22 a phone that had signed several batches in a language
  wrote each of them once for every batch there was, and the reader refused an index that names a
  piece twice, so such a backup opened nowhere. Now a piece listed again as it was is read once, so
  those files and folders open; one id over two different pieces is still refused. A save whose own
  index would not read back fails (`sealedIndex`), and is never said to be saved.
- **Parts.** A file over 2 GB goes in parts (`…-part2.lqb`), each with its own header and index,
  for FAT32 sticks and messaging apps. Each part restores what it holds; a restore says which
  files are still missing, as saving calls them, by how their names end (`…-part2`; the first has
  no number). A damaged piece is refused alone, and the restore says what it lost as changes (the
  index's `rows` of each damaged events piece) and recordings, never as pieces.
- **A folder** (a kept folder) holds the same pieces, each its own file named by its id, with
  `header.bin` and `index-N.bin`, so an update writes only what is new. Each update's index is
  sealed under its own number; saving the same file again under a kept key would seal a second
  index with the first one's key and nonce, so a key is kept only for a folder. An update writes
  nothing into a folder whose header is another backup's (`BackupFolderHeld`); a header that does
  not read is written again. An update writes the new pieces, then the index, then a header that
  changed, and only then removes what went and the older index. So a card pulled out at any moment
  leaves an index that opens, and a reader takes the newest that does.
- **A folder packed into one upload**, for the web app: the folder's `header.bin`, so the upload's
  head reads as a file's, then `LQBKPACK`, the list's length and the list (`[name, size]` pairs),
  then each file in the list's order (`readBackupPackList`; the browser writes it in
  `apps/mobile/src/backup/backupFolderPack.ts`, since the web app may not import core's backup
  entry). The two newest indexes go, as a reader may need the older. No key is needed to make one: every file is sealed.
- **Names.** `langquest-backup-2026-12-17-1430.lqb`; on a disguised phone `backup-20261217.bin`
  (`backupFileName`, `apps/mobile/src/backup/backupModel.ts`).

## The seal

`packages/core/src/backupSeal.ts`. A random 256-bit data key seals every piece; each chunk's
nonce and associated data bind the piece, the chunk's number and whether it is the last. The
data key is wrapped twice:

- **For the server:** X25519MLKEM768 to the newest key in `EXPO_PUBLIC_BACKUP_KEYS` (`kid:` and
  the 32-byte X25519 and 1184-byte ML-KEM-768 public halves). The private halves are
  `BACKUP_SERVER_KEYS`, applied by a person (`scripts/backup-key.sh production
  [--rotate]`); a retired id stays listed while backups made under it may exist.
- **For the person:** their password, normalized to NFC, through scrypt. The cost is stored in the
  file: N=2^15, r=8, p=3 where the build mixes in native code (`BACKUP_SCRYPT_NATIVE`), one of the
  settings OWASP's Password Storage Cheat Sheet gives as equal to its main one, and p=1 where it
  mixes in JavaScript (`BACKUP_SCRYPT`). Both take 32 MiB. Either build opens the other's files; one
  that mixes in JavaScript takes three times as long over a p=3 file.

On a phone, AES-GCM is expo-crypto's native one and the rest is noble's
(`apps/mobile/src/backup/backupCryptoModel.ts`), but for scrypt's mixing, written out for the
phone's JavaScript engine (`scryptModel.ts`), which takes a third less time than noble's there, and
again in Kotlin and Swift in the module `apps/mobile/modules/backup-native`, which the app uses when
the build has it. A native mixing that fails (too little memory left) is finished in JavaScript.
`apps/mobile/test/backupCryptoModel.test.ts` and `scryptModel.test.ts` check them against Node's,
which the server's job runs, and RFC 7914's vectors; the Kotlin and Swift are held to the module's
`test-vectors.json`, as the JavaScript is (the `android-native` and `ios-native` jobs).

## On a phone

The **Backup** fold on Sync and offline (`apps/mobile/src/backup/BackupFold.tsx`), shown where
backups are on. Its line says when the last backup was saved, or what is wrong with the kept folder
(amber); nothing nudges. Inside, it counts what a save would hold now, without sealing
anything (`unsentHere`: the same unsent changes and recordings a save gathers), as the fold opens,
after a save and as the open language's queue moves. With nothing unsent, the line and the fold
say the server has all the work, and there is no Save: it would ask for a password and a folder
only to write nothing. Work of an organization where backups are off is counted apart (`off`): the
fold says it is not on the server and that no backup holds it, and never that the server has it all.
Nor does it say so while the kept folder holds something this phone does not and the server is not
known to have (`only`, counted at each update): the fold says how much, and to restore it.
Otherwise the fold names what is not on the server yet, and while sync is
live, that it is going there now, unless all of it was refused; Save stays, since a send can stall
or be refused (`backupNow`). Being online alone decides nothing. Under that it says whether a
backup has it already: all of it, or what is not in the last one kept apart from the phone, and
with the copy on the card on, what is not on the card yet (`inBackupLine`). For that the phone
keeps short marks of what each holds, not the ids (`backupHeld.ts`).

When the kept copy could not be written, or stopped by itself because its
key is gone from the phone (`lost`), the Sync row on Me says so too, in the fold's words, and opens the fold (`useBackupTrouble`): nobody opens the fold while they
trust the copy to update by itself. Refused work comes before it.

On Android those words say which it is (`folderWhy`, `keptTrouble`): the card is full; the card is not
in the phone; the card is in and the folder is not on it, so it was renamed or removed; or, when the
phone does not say, only that the copy could not be updated. Whether a card is in comes from Android's
list of what is mounted for the app, `/proc/self/mounts`, which an app may read of itself with no
permission (`cardsIn`). Beside the words, **Choose the backup folder** goes on with the folder under
its new name, or writes all of it into another one, with the key the phone kept and no password. The
fold and Me look at the folder as they are looked at (`lookAtKept`), so a folder renamed since the last
update is said at once, and a card put back in clears the words.

Nothing a backup writes to the phone's own storage takes it under the 500 MB kept for recording
(`RECORDING_RESERVE_BYTES`), which downloads and study files keep too: a save to a folder on the phone,
in another app's folder (which keeps the file on the phone until it uploads it) or in one its address
does not place, an iPhone's kept folder there, and a restore. Each write asks first, and the free room
is read again every 4 MB (`roomGuard`, `roomFor`, `phoneRoom` in `backupPhone.native.ts`); a write
that would eat into the 500 MB stops the work with "This phone is full" (`phone-full`), and its half
file goes at once. A save leaves nothing; a kept folder keeps the whole pieces it wrote and opens as
before; a restore keeps what came back. A card or a stick is not the phone's own storage, so writing
there is not stopped: Android's kept folder is only ever there, and its full card says so as before.

Whatever takes long shows how far it is, keeps the screen awake (`useKeepAwake`) and has a Cancel,
which takes hold between two chunks and leaves no half a backup behind; what did not go through
offers Try again, with the password still typed (`useBackupWork`, `mayWorkAgain`).

- **Save a backup.** The person types their password, checked offline against their password
  wrap (decision 168 as amended); someone with none sets one first, which becomes the account's
  password when next online if the account has none. Someone who joined by invite is told the
  sign-in name to type with it, which nothing showed them before (decision 59;
  `setPasswordLine`), as Edit Profile tells them. They pick a folder through the system
  picker (no new permission; Android's, left to itself, opens on the phone's own folders and keeps the
  card behind its menu, so it is opened on the card or stick that is in, or in the folder picked last
  when that is there, `pickerStart`; it takes no card without a folder on it, so the password sheet
  says to choose one or make one, and with no card in, where to tap), and the phone writes the file there, with progress, then says what
  it holds: "12 recordings and 340 changes, from 3 people · 410 MB". The sheet does one thing at
  a time: the button tapped says it is working (Checking…, Opening…, a spinner), a second tap does
  nothing, and nothing closes the sheet until the work is done. While Continue says Checking…, a
  bar above it fills with the rounds of stretching the password takes (`Stretching` in `lock.ts`;
  a password set here is stretched once, for its wrap, and not again to check it). A password
  field starts in small letters (the kit's `Field`). Then the sheet says Saving a backup, and the
  folder picker opens over it: the password's scrypt, the slowest part on a cheap phone, runs while
  the person picks (`startSeal`), resting every few moments, so the app hears the folder at once and
  a bar that fills shows how far it is when the picker closes (`backupWorking`). It used to hold
  JavaScript until done, and the picker closed on the password sheet, which stood there. A picker
  closed with no folder, or a wrong one, goes back to the password, and the next try uses the seal
  already made. A moving bar follows while the phone gathers the work.
  An iPhone's picker opens on an empty page the first time, with its button greyed out, and one tap
  from there is the phone's own storage, where a backup is lost with the phone. No app can change
  that, nor open it on a stick the person has not picked from before (tried on an iPhone with iOS 27).
  So a step comes before it, **Choose the USB stick** (`StickSteps.tsx`): whether the stick is in, as
  it is plugged in (`useStick`); a drawing of the picker with three numbers where to tap; and a line
  for each, with the stick's own name (`sticks` in the backup-native module, from the phone's list of
  what is mounted). The lines name a place and a colour, not the picker's own words, which are in the
  phone's language and not always the app's; the drawing flips in Arabic as the picker does. The
  scrypt runs while the person reads, and a picker closed with no folder comes back to this step.
  Restore shows the same steps under its two buttons. After the first time the phone keeps the way back
  to the folder on the stick (Apple's security-scoped bookmark, `keepWay` and `takeWay`: that one
  folder, for this app on this phone), and the picker opens in it, for saving, keeping and restoring
  (`stickStarts`). A build without the module's part says less: it cannot tell that a stick is in, and
  leaves the iPhone to open where it was last.
- **A kept folder**, one backup kept up to date: **Keep a copy on this phone's memory card** on
  Android, **Keep one backup up to date** on an iPhone. The two buttons say in sight, under each,
  what they are for, since they do not guard against the same thing: Save, kept apart, is for a
  phone that is lost, stolen or broken; the copy on the card inside the phone is only for a phone
  that breaks or is reset, because the card goes with the phone. The card's line opens with what
  sets it apart, that it updates by itself, and calls it a card plugged into the phone, not one built in. A save ends by saying
  what to do with where it went (`folderPlace`, `apartLine`): eject the card or stick in the phone's
  storage settings before taking it out, and keep it away
  from the phone; on an iPhone, which has no eject, wait a few seconds first; in another app's folder
  (Drive, iCloud), that it is safe once that app has uploaded it; on the phone itself, that it is
  lost with the phone; and where the address does not say, to check it is not on the phone. While the copy on the card is on and there is unsent
  work, the fold says the copy goes with the phone and when the person last saved a backup
  themselves (`cardGoesLine`); the phone keeps that date apart from the kept folder's
  (`backupRecords`), which moves after each session. One saved on the phone, or on the card the
  copy is on, does not count (`goesWithPhone`). With a stick in as well, Save's picker opens on the
  stick.
  It stays under Save, on or off. Off, it is a button, since turning it on picks a folder and asks for
  the password as Save does; on, it is a switch that says so and turns it off at once.
  The person picks a folder and types their password once; the
  phone keeps that backup's data key and header for this device only (`deviceOnlyStorage`: the
  Keystore, or the Keychain where no iCloud backup carries it). Android refuses a folder on the
  phone itself or in a cloud app, by the folder's address; it cannot refuse a
  stick, which Android does not tell from a card, and no app can ask whether a phone has a card
  slot, so the words under the button say which card is meant. Android updates the folder each
  time the app goes to the background (`useBackupUpkeep`), and soon after work is saved
  (`useCopySoon`): once nothing more was saved for 15 seconds, or a minute at most while work goes on,
  and never with the microphone open. That one writes nothing when the folder has all of it. An app
  swiped away at once is closed by Android before the first can finish; the second leaves it less to lose. An iPhone has **Update the backup**:
  with the stick in, what is new is written at once, with no password and no picker (`keptHere`);
  with it out, the fold says to plug it in, and a second tap opens the picker. An iPhone lets an app into a folder only until the app
  closes, so without the way back (a build before it, or a folder kept before it) the picker opens and
  the person taps its blue button, which keeps the way for the next time. Turned on again
  in a folder that holds the person's own backup, the phone goes on with it: it opens it with the
  password and keeps that backup's key. It goes on only with a folder it wrote itself or has
  restored all of (`backupFoldersKnown:<profileId>`); otherwise the card may hold the only copy of a
  lost phone's work, which the person would think was on this one, and the sheet says to restore it
  first, with a button for it (`restore-first`). An update removes a piece only when what it holds is
  known to be elsewhere (`packages/sync/src/backupKeep.ts`): a change that is in this phone's log, or
  that it held unsent and holds no more, which only the server's having it brings about; a recording
  that the server has at the same size, or whose file is on this phone, was on its lists when it last
  made a backup, and is no more. Anything else stays and still restores: a recording whose file the phone lost, or what another phone of the same person
  wrote to the card. What stays longer than it must does no harm, since a restore finds it already
  on the server. Work of an organization the person left, or whose backups were turned off, goes: the
  header no longer covers it. Nor is a recording written over with the phone's file when that no
  longer matches its hash: one cut short on the phone would replace the whole one. New pieces are
  written before the old ones are looked at, so an update the phone stops goes on from there. A folder that holds anyone else's backup, or one the
  password does not open, is refused, in words. An update that finds the person's organizations
  changed writes the header again, which names them, so no piece is one the header does not cover.
  Any sign-out drops the key and stops the folder (`backupSignOut.ts`). When the key is not on the
  phone though the folder is on, as after a phone is set up again from an iCloud or Google backup, the folder
  is turned off and the sheet, or Me and the fold when no sheet is open, says to turn it on again (`key-gone`). A password the phone learns while signed in (Edit
  Profile, a reset link) wraps the kept key for it (`rewrapFolder`), and the next update writes
  the header again, so the folder opens with the password the person has now; no piece is
  written again. A backup saved by hand keeps the password of the day it was saved.
- **Restore from a backup.** Works offline, after the person has signed in and downloaded their
  languages once. They pick every file of the backup, or a folder: a kept folder, or one with
  backups saved by hand in it. The phone looks at what they picked at once (`lookAtPicked`), so a
  folder with no backup says so before any password. Then they type the password the backup was
  saved with; the phone shows what each one it opened holds and restores them all, one after another
  with one bar (`restoreBackups`), and says how many the password did not open, how many are
  someone else's, and how many of the files they picked do not read, and why. In a folder it looks in
  the folders inside too. Only the signed-in person's own backups restore here. A phone with no room left,
  or none above the 500 MB kept for recording, says so, and what was not restored is still in the backup. Their rows go in `pending`; teammates' as `nearby`, checked
  as Share nearby checks a batch, with their recordings marked as nearby files; rejected rows stay
  rejected. A restore only inserts, so twice is the same as once. A language the phone never
  downloaded is named as waiting; its work shows once it downloads.
- **Send it to the server**, from Restore from a backup, for a backup this phone cannot open: the
  person does not know its password, or someone else saved it. The server has its own key, so the
  phone uploads the file, or the folder packed as the web app packs it, by the web app's routes and
  rule (Through the web app, below), waits up to 90 seconds for what the server did with it, and
  says so, or that the server takes the work in within a few minutes (`backupSend.ts`,
  `uploadBackups.ts`, which both share). It needs internet; a try that stopped goes on where it was.

**On the card before "Saved".** A file that is closed can still be only in the phone's memory for up to
half a minute. In a build with `modules/backup-native` the phone forces each file onto the card or
stick as it closes it (`writer` in `backupPhone.native.ts`), so the index is never there before the
pieces it names, and a card that fails or is pulled out is said at once. The file that failed is
deleted, or an update would keep it for its right size. A cloud app's folder cannot say, so nothing
is forced there. An older build cannot do this, so the sheet asks everyone to eject first.

The engine is `apps/mobile/src/backup/backupPhone.native.ts` (saving, the kept folder) and
`backupRestorePhone.native.ts` (restoring); the web has a stub (`backupPhone.ts`). The sheets are
`SaveSheet.tsx` and `RestoreSheet.tsx`. Every backup signs its unsent work first (`signUnsent`,
`packages/sync/src/backupSign.ts`), in every language and with none open, since the store and the
phone's certificate are all it needs; it takes turns with a language's sync, and work saved between
the signing and the reading is signed and read again. Nothing it meets stops the backup: what stays
unsigned is saved so, and field diagnostics say how much and why (`unsigned`, `signing`). Until
2026-12-22 only the language open was signed, so a copy made as the app was left while it started
held work that only its author could deliver.
The words are in `apps/mobile/src/backup/i18n`, apart from the app's catalogs, so the web loads them
only with this fold (`docs/localization.md`), and in English only the two sections it shows
(`webWords.json`). The rules are in sync: `writeBackupFile`, `updateBackupFolder`,
`openBackupFile`, `openBackupFolder` and `restoreBackupPart`.

## Through the web app

**Upload a backup** on the web app's Sync screen (`apps/mobile/src/backup/BackupFold.web.tsx`),
shown to a member of an organization where backups are on. A browser saves and restores no
backup, since it forgets everything on sign-out (decision 11); it brings in a teammate's when
their phone is lost or taken. The person chooses every file of the backup; each goes up whole in
5 MiB parts, so the bar moves and a dropped connection costs little, then each is handed to the
server's job, one right after another. Choosing the same
files again goes on where an upload stopped. While the server opens one, a moving bar says it
usually takes less than a minute and that the result shows by itself; the page reads the list every
3 seconds, and past 3 minutes every 15, saying it takes longer than usual and that the person may
leave (`waitLine`, `readAgainMs`). The list under the button says what the server
delivered, stored, already had, refused, what waits for its author, and any recording it could not
store because no change on the server names it. **Choose a backup folder**
(where the browser can choose one) takes a kept folder, or a stick holding several: each backup
in it goes up packed into one file (`packBackupFolders`), which the job opens as the folder it
came from (`openBackupUpload`). The same folder packs to the same bytes, so it resumes as a file
does; packed again after the phone updated it, its size or its first bytes differ (the Worker keeps
their hash, `head_sha256`), and the upload begins again. While the server still opens the one
before, it is refused (`busy`) and the person is told to try in a few minutes: answered with the
earlier upload, they would read that one's result as this one's.
One person may hold at most 10 uploads the server has not opened yet (uploading, queued or
being opened), and at most 16 GiB in them (`MAX_HELD_UPLOADS`, `MAX_HELD_BYTES`): a new one past
either is refused (`too-many`) and the person is told to finish the ones under way or wait, so
one member's filler files cannot grow the bill or hold a teammate's backup behind them in the
job's queue (LAN-585). Resuming an upload is never refused.

| Route (`apps/web/worker/backups.ts`) | What |
| --- | --- |
| `POST /api/backups` | The file's first 64 KiB and `x-backup-size`: the Worker reads the header, checks `backup_may_upload` for its organizations, and begins an R2 multipart upload, or finds the one begun |
| `PUT /api/backups/:id/parts/:n` | One 5 MiB part (the last shorter), noted by `backup_add_part` under the row's lock. An upload begun with 50 MiB parts before 2026-12-21 goes on with them (`partBytesOf`) |
| `POST /api/backups/:id/complete` | Ends the upload and starts the `backup-open` job |
| `GET /api/backups`, `GET /api/backups/:id` | The person's uploads, newest first, with each one's result; removes what is past 7 days |

The job (`server/backupOpen.ts`, `docs/server-jobs.md`) opens every uploaded part of one backup
together with `BACKUP_SERVER_KEYS`, which goes only to it (the Worker reads only the key ids, to
refuse a file sealed for a key the server lacks). It reads the file, and delivers, through routes
only the service key opens (`/api/backup-files/:id`, `…/deliver`), and only while the upload is
being opened. For each piece:

- **Signed batches** are checked as the relay checks them and appended through the relay's path
  as the uploader (`relayAs`, decision 236 as amended), only into languages the uploader may read.
- **Unsigned rows** go only when the uploader is their author (`backup_append_events`, as a push
  from them); anyone else's wait for their author.
- **Recordings** are stored as the relay stores them, where an event on the server names them for
  the uploader. The event is usually in the same backup; for a recording whose change went up
  before the backup was made, the job asks the database which event names it
  (`backup_file_events`). One that none names is counted as left out, never dropped in silence.

The result is counts and fixed codes only, per author and language (`backup_uploads.result`); the
file is deleted once opened. Past its 7 days an upload expires: its file goes (an unfinished one
aborted), then its row, so no record of who uploaded what, or whose work it held, stays. The
Worker's ten-minute tick runs this for everyone (`expireBackups`), as the job does when it starts
and the list does for its uploader; a row whose file did not go stays expired until the next pass.
The job starts when an upload completes, and the same tick also starts it for an upload in its
week that waits: one queued, or one a run left opening when it died, past the job's 2-hour limit
(`backupTick`). The job takes that one again and delivers it late, so no one has to look at the
upload again. One still opening by a dead run when its week ends expires, with its file; one a run
may still be opening is left to the job. Deleting an account dates the uploads it made now
(`_delete_account`), so the next tick removes them; one being opened goes once the job settles it. R2's default rule also drops a multipart
upload left unfinished for 7 days.

## Diagnostics

Kind `backup`, phones only (`BACKUP_DIAG_SCHEMA`, `packages/sync/src/backupDiag.ts`): the event
(`save`, `folder`, `restore`), its outcome, how long it took and how long the key derivation
took, sizes and counts. No name, password, key or content.

## Testing

- `packages/core/test/backup.test.ts`: the format, the seal, the index's nonces, the restore plan.
- `packages/sync/test/backup.test.ts`: contents, writing, reading, restoring on both stores, owner
  only, cut-short and tampered files, parts, folder updates, a new password's header, a folder
  holding another backup, packed folders. `languageSession.test.ts` and `storeContract.test.ts`: each
  language's upload list, kept in the store.
- `apps/mobile/test/backupFolderPack.test.ts`: the browser's pack opens in the job's reader.
- `apps/mobile/test/backupModel.test.ts`, `backupCryptoModel.test.ts`, `backupUploadModel.test.ts`;
  `copySoon.test.ts`: when the copy follows work just saved.
- `apps/mobile/test/backupNative.test.ts`: both platforms link the module, and the app goes on without
  it. Its own JUnit and XCTest cases run in CI; on a Mac, `swift test` in its `ios` folder.
- `apps/mobile/test/backupKeptFolder.test.ts` and `backupRestorePhone.test.ts`: the phone's engine
  over made-up files (`backupPhoneFakes.ts`): the kept folder updated, turned on again and refused;
  several backups restored, a folder looked at before the password, a phone that is full.
- `apps/web/test/backups.test.ts` and `backupOpen.test.ts`: the routes and the job.
- `server/backupSmoke.sql`: the feature, the uploads table and its parts, `backup_append_events`,
  `backup_file_events`.
- `apps/mobile/test/backupSend.test.ts`: uploading parts, going on where it stopped, and each answer
  of the server; `backupUpkeep.test.ts`: when the kept copy is written, and what a sign-out or a new
  password does to it.
- `docs/ui-test-suite/18-backup.md`: in the web app, a backup written by a phone without a screen
  (`e2e/ui/offline-phone.ts`) is uploaded and opened by the real Worker and job
  (`e2e/ui/18-backup-upload.spec.ts`); on the Android emulator, save, wipe and restore, and the copy
  on a memory card (`BKUP-005`, `BKUP-006`).

**Before release, on real phones:** BKUP-007 to BKUP-013 in the same file, which are in each release's
run sheet (`docs/ui-test-suite/run-sheets/`). Seen so far: a stick on an iPhone with iOS 27, formatted
APFS, kept as a folder and updated after it was out and back.
