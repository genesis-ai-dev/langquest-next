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
- **scrypt in JavaScript** (`scryptModel.ts`) at N=2^15, not native Argon2id; its time on the
  cheapest field phone is still to measure, and a later file can ask more.
- **The kept folder keeps the backup's data key**, not a key derived from the password, and any
  sign-out drops it.
- **An iPhone keeps a folder too**, updated by hand with no password, where the plan had iPhones
  save only by hand.
- **The web app takes a kept folder too**, packed into one upload in the browser.

## Who has it

Nobody until staff turn it on for an organization:

~~~sh
npm run org-feature -- grant <org> backup
~~~

The phone learns of it from `get_user_state`'s `orgFeatures` (`apps/mobile/src/nearby/nearbyFlag.ts`)
and keeps the answer (`backupOrgs:<profileId>` in the log's meta), so Backup works offline. A
build saves a backup only when it carries the server's public key (`EXPO_PUBLIC_BACKUP_KEYS`);
development has none, as it has no nearby key (`docs/environments.md`, The backup key).

## What a backup holds

| Holds | Leaves out |
| --- | --- |
| Every `pending`, `nearby` and `rejected` row, in the organizations whose backups are on | The language's text: checkpoint, passages, names, library documents |
| With nearby on: those rows as the signed batches Share nearby sends, signed first where still unsigned | Every session, token and key |
| The recordings those rows name that the server has not confirmed, with a teammate's nearby mark | The lock, the disguise code, diagnostics |

`packages/sync/src/backupContents.ts` reads it (`backupContentsOf`, with the store's
`unsentStreams`). The app adds the open language's upload list (`blobs.unsent()`).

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
  not read is written again.
- **A folder packed into one upload**, for the web app: the folder's `header.bin`, so the upload's
  head reads as a file's, then `LQBKPACK`, the list's length and the list (`[name, size]` pairs),
  then each file in the list's order (`readBackupPackList`; the browser writes it in
  `apps/mobile/src/backup/backupFolderPack.ts`, since the web app may not import core's backup
  entry). Only the newest index goes. No key is needed to make one: every file is sealed.
- **Names.** `langquest-backup-2026-12-17-1430.lqb`; on a disguised phone `backup-20261217.bin`
  (`backupFileName`, `apps/mobile/src/backup/backupModel.ts`).

## The seal

`packages/core/src/backupSeal.ts`. A random 256-bit data key seals every piece; each chunk's
nonce and associated data bind the piece, the chunk's number and whether it is the last. The
data key is wrapped twice:

- **For the server:** X25519MLKEM768 to the newest key in `EXPO_PUBLIC_BACKUP_KEYS` (`kid:` and
  the 32-byte X25519 and 1184-byte ML-KEM-768 public halves). The private halves are
  `BACKUP_SERVER_KEYS`, applied by a person (`scripts/backup-key.sh <preview|production>
  [--rotate]`); a retired id stays listed while backups made under it may exist.
- **For the person:** their password, normalized to NFC, through scrypt (N=2^15, r=8, p=1,
  stored in the file).

On a phone, AES-GCM is expo-crypto's native one and the rest is noble's
(`apps/mobile/src/backup/backupCryptoModel.ts`), but for scrypt's mixing, written out for the
phone's JavaScript engine (`scryptModel.ts`), which takes a third less time than noble's there.
`apps/mobile/test/backupCryptoModel.test.ts` and `scryptModel.test.ts` check them against Node's,
which the server's job runs, and RFC 7914's vectors.

## On a phone

The **Backup** fold on Sync and offline (`apps/mobile/src/backup/BackupFold.tsx`), shown where
backups are on. Its line says when the last backup was saved, or that the kept folder is missing
or full (amber); nothing nudges. Inside, it counts what a save would hold now, without sealing
anything (`unsentHere`: the same unsent changes and recordings a save gathers), as the fold opens,
after a save and as the open language's queue moves. With nothing unsent, the line and the fold
say the server has all the work, and there is no Save: it would ask for a password and a folder
only to write nothing. Otherwise the fold names what is not on the server yet, and while sync is
live, that it is going there now; Save stays, since a send can stall or be refused (`backupNow`).
Being online alone decides nothing.

- **Save a backup.** The person types their password, checked offline against their password
  wrap (decision 168 as amended); someone with none sets one first, which becomes the account's
  password when next online if the account has none. Someone who joined by invite is told the
  sign-in name to type with it, which nothing showed them before (decision 59;
  `setPasswordLine`), as Edit Profile tells them. They pick a folder through the system
  picker (no new permission; Android's opens on the phone itself, keeps the card behind its menu
  and takes no card without a folder on it, so the password sheet says where to tap first), and the phone writes the file there, with progress, then says what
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
- **A kept folder**, one backup kept up to date: **Keep a copy on this phone's memory card** on
  Android, **Keep one backup up to date** on an iPhone. The two buttons say in sight, under each,
  what they are for, since they do not guard against the same thing: Save, kept apart, is for a
  phone that is lost, stolen or broken; the copy on the card inside the phone is only for a phone
  that breaks or is reset, because the card goes with the phone. The card's line opens with what
  sets it apart, that it updates by itself, and calls it a card the person adds, not one built in. A save ends by saying to take the
  card or stick out and keep it away from the phone, or, where the folder was on the phone itself,
  that it is lost with the phone (`apartLine`). While the copy on the card is on and there is unsent
  work, the fold says the copy goes with the phone and when the person last saved a backup
  themselves (`cardGoesLine`); the phone keeps that date apart from the kept folder's
  (`backupRecords`), which moves after each session. One saved on the phone, or on the card the
  copy is on, does not count (`goesWithPhone`): Android's picker opens at the folder picked last.
  Off, it is a button under Save, since turning it on picks a folder and asks for the password
  as Save does; on, it is a switch at the top of the fold that says so and turns it off at once.
  The person picks a folder and types their password once; the
  phone keeps that backup's data key and header for this device only (`deviceOnlyStorage`: the
  Keystore, or the Keychain where no iCloud backup carries it). Android refuses a folder on the
  phone itself or in a cloud app, by the folder's address (`folderPlace`); it cannot refuse a
  stick, which Android does not tell from a card, and no app can ask whether a phone has a card
  slot, so the words under the button say which card is meant. Android updates the folder each
  time the app goes to the background (`useBackupUpkeep`). An iPhone has **Update the backup**:
  the picker opens at the folder, the person taps Open, and what is new is written, with no
  password; an iPhone keeps no access to a folder once the app closes. A folder that holds
  another backup is refused, in words. Any sign-out drops the key and stops the folder
  (`backupSignOut.ts`). A password the phone learns while signed in (Edit
  Profile, a reset link) wraps the kept key for it (`rewrapFolder`), and the next update writes
  the header again, so the folder opens with the password the person has now; no piece is
  written again. A backup saved by hand keeps the password of the day it was saved.
- **Restore from a backup.** Works offline, after the person has signed in and downloaded their
  languages once. They pick every file of the backup, or its folder, and type the password the
  backup was saved with; the phone shows what it holds and restores it. Only the signed-in
  person's own backups restore here. Their rows go in `pending`; teammates' as `nearby`, checked
  as Share nearby checks a batch, with their recordings marked as nearby files; rejected rows stay
  rejected. A restore only inserts, so twice is the same as once. A language the phone never
  downloaded is named as waiting; its work shows once it downloads.

The engine is `apps/mobile/src/backup/backupPhone.native.ts`; the web has a stub
(`backupPhone.ts`). The rules are in sync: `writeBackupFile`, `updateBackupFolder`,
`openBackupFile`, `openBackupFolder` and `restoreBackupPart`.

## Through the web app

**Upload a backup** on the web app's Sync and offline (`apps/mobile/src/backup/BackupFold.web.tsx`),
shown to a member of an organization where backups are on. A browser saves and restores no
backup, since it forgets everything on sign-out (decision 11); it brings in a teammate's when
their phone is lost or taken. The person chooses every file of the backup; each goes up whole in
50 MiB parts, then each is handed to the server's job, one right after another. Choosing the same
files again goes on where an upload stopped. The list under the button says what the server
delivered, stored, already had, refused, and what waits for its author. **Choose a backup folder**
(where the browser can choose one) takes a kept folder, or a stick holding several: each backup
in it goes up packed into one file (`packBackupFolders`), which the job opens as the folder it
came from (`openBackupUpload`). The same folder packs to the same bytes, so it resumes as a file
does; packed again after the phone updated it, it is another size, and the upload begins again.

| Route (`apps/web/worker/backups.ts`) | What |
| --- | --- |
| `POST /api/backups` | The file's first 64 KiB and `x-backup-size`: the Worker reads the header, checks `backup_may_upload` for its organizations, and begins an R2 multipart upload, or finds the one begun |
| `PUT /api/backups/:id/parts/:n` | One 50 MiB part (the last shorter) |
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
  the uploader.

The result is counts and fixed codes only, per author and language (`backup_uploads.result`); the
file is deleted once opened. Past its 7 days an upload expires: its file goes (an unfinished one
aborted), then its row, so no record of who uploaded what, or whose work it held, stays. The
Worker's ten-minute tick runs this for everyone (`expireBackups`), as the job does when it starts
and the list does for its uploader; a row whose file did not go stays expired until the next pass.
Deleting an account dates the uploads it made now (`_delete_account`), so the next tick removes
them; one being opened goes once the job settles it. R2's default rule also drops a multipart
upload left unfinished for 7 days.

## Diagnostics

Kind `backup`, phones only (`BACKUP_DIAG_SCHEMA`, `packages/sync/src/backupDiag.ts`): the event
(`save`, `folder`, `restore`), its outcome, how long it took and how long the key derivation
took, sizes and counts. No name, password, key or content.

## Testing

- `packages/core/test/backup.test.ts`: the format, the seal, the index's nonces, the restore plan.
- `packages/sync/test/backup.test.ts`: contents, writing, reading, restoring on both stores, owner
  only, cut-short and tampered files, parts, folder updates, a new password's header, a folder
  holding another backup, packed folders.
- `apps/mobile/test/backupFolderPack.test.ts`: the browser's pack opens in the job's reader.
- `apps/mobile/test/backupModel.test.ts`, `backupCryptoModel.test.ts`, `backupUploadModel.test.ts`.
- `server/backupSmoke.sql`: the feature, the uploads table, `backup_append_events`.

**Before release, on real phones:** an SD card and a USB-C stick on Android, and a stick on an
iPhone, kept as a folder and updated after the stick was out and back (whether the picker
reopens at the folder); a backup of over 4 GB onto a FAT32 stick; a card pulled out while a backup is written; a
restore before the language has downloaded; a restore with no internet on a new phone signed in
once in town; one backup restored twice; a backup uploaded through the web app by a teammate
after the old phone's key was revoked; and how long scrypt takes on the cheapest field phone.
