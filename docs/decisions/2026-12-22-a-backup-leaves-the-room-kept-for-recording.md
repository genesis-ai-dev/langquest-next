# A backup or restore stops while the 500 MB kept for recording is still free

Date: 2026-12-22 · By: an admin's choice on the ops dashboard (LAN-584) · Status: accepted

Reason: downloads, study files, library documents and nearby files never
take a phone under the 500 MB kept for new recordings
(`RECORDING_RESERVE_BYTES`, decision 226), but a backup wrote until the
disk said it was full. A translator who saved a backup of 3 GB of unsent
recordings to a folder on the phone, or restored one, could then find no
room to record the next verse. The admin chose, of three options, to stop
every backup copy and restore while 500 MB is still free; the others were
to check only the copy that updates by itself, or to keep it as it was.

So each write a backup or a restore makes to the phone's own storage asks
first, through one guard for the whole run (`roomGuard` in
`apps/mobile/src/backup/backupModel.ts`, `phoneRoom` and `roomFor` in
`backupPhone.native.ts`). It reads the free room again every 4 MB, counts
what went between, and stops the work with `phone-full` ("This phone is
full", already in every app language) before a write would eat into the
500 MB. The refused file is deleted at once, so no half piece keeps the
room it took. It guards a save to a folder on the phone, in another app's
folder (Google Drive, iCloud Drive: the file stays on the phone until that
app uploads it), in a folder the address does not place, an iPhone's kept
folder there, and a restore. A folder on a card or a stick is not
guarded: writing there takes nothing from the phone's own storage, and
Android's kept folder, the copy that updates by itself, is only ever
there (decision `2026-12-18-android-keeps-a-backup-in-a-folder.md`). A
phone that does not say its free room is not stopped, as for downloads.

Considered: refusing a save before it starts when its total does not fit.
A kept folder writes only what is new, and the total is known only inside
the writer, so the guard on each write covers every case with one rule.

Reverse if: translators who must restore a lost phone's work onto a phone
with little room cannot get it back (then a restore may take the phone
lower, and says so), or a phone's free room reads wrong and stops backups
that would fit.
