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
line says so, in amber, with no toast. An iPhone saves only by hand, since
iOS gives an app no lasting access to a folder outside it.

On a disguised phone the files are named plainly (`backup-20261217.bin`),
and the folder stays off unless the person turns it on, as everywhere.

Reverse if: the update after each session drains a phone's battery or wears
cards, or people want it on iPhones through a different route.
