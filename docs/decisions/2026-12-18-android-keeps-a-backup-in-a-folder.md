# An Android phone keeps a backup in a folder the person picks

Date: 2026-12-18 · By: Carl Sauder · Status: accepted

Reason: a backup saved by hand is as old as the last time someone
remembered, and the plan sends no reminders (answer 5 in
`docs/backup-files-plan.md`). So on Android, Keep a backup in a folder takes
a folder the person picks once through the system picker (an SD card, a USB
stick), with no new permission, and their password once: the phone keeps the
backup's data key and header, device-only in the Keystore through
`secureStorage`, so it can update without asking again. Each time the app goes
to the background, the folder is brought up to date: pieces are sealed one by
one and named by their id, so an update writes only what is new and a new
index, and removes what the server has confirmed (`updateBackupFolder`,
`packages/sync/src/backupWrite.ts`). If the folder is gone or full, the fold's
line says so, in amber, with no toast. A new password the phone learns while
the person is signed in (Edit Profile, a reset link) wraps the kept key for
it, and the next update writes the header again, so the folder never needs a
password the person no longer uses.

An iPhone saves only by hand, because it has no card slot. The only folders
always there are on the phone itself, lost with it, or in a cloud drive,
which needs a connection and puts the work in someone's own account. A USB
stick would rarely be plugged in when an update came. Keeping a folder would
also take a native module of our own: iOS can reopen a picked folder with a
bookmark, but Expo's picker keeps access only until the app closes
(`expo-file-system`, `ios/FilePickingUtils.swift`). And iOS gives an app
seconds, not minutes, after it leaves the screen, too little for a first save
with recordings.

On a disguised phone the files are named plainly (`backup-20261217.bin`),
and the folder stays off unless the person turns it on, as everywhere.

Reverse if: the update after each session drains a phone's battery or wears
cards, or people want it on iPhones through a different route.
