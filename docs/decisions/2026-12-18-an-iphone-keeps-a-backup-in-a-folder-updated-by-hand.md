# An iPhone keeps a backup in a folder too, and the person updates it by hand

Date: 2026-12-18 · By: Carl Sauder · Status: accepted

Reason: on an iPhone every backup was saved by hand and asked for the
password, so someone refreshing the backup on the same stick typed it every
time. Keep a backup in a folder now works on an iPhone as on Android: the
person picks a folder on the stick and types their password once, and the
phone keeps that backup's data key and header in the Keychain for this device
only (`deviceOnlyStorage`, which neither an iCloud backup nor a move to a new
iPhone carries). What differs is the update. Update the backup opens the
system picker at that folder; the person taps Open, and the phone writes what
is new, with no password. It does not update by itself: an iPhone has no card
slot, so a stick is rarely plugged in when an update would come; Expo's picker
keeps access to a folder only until the app closes (`expo-file-system`,
`ios/FilePickingUtils.swift`); and iOS gives an app seconds, not minutes,
after it leaves the screen.

It is a folder, not the same file saved again. A file seals its index under
one name, so saving it again under the kept key would seal a different index
with the same key and nonce, which undoes AES-GCM; a folder seals each
update's index under its own (`indexSealIdOf`). An update also writes only
what is new.

An update writes nothing into a folder that holds another backup, a stick
several people use or a folder picked by mistake, since it would remove that
backup's pieces (`BackupFolderHeld`, `packages/sync/src/backupWrite.ts`).
Android's kept folder takes the same check. A new password the phone learns
reaches the kept key on both, as decision
`2026-12-18-android-keeps-a-backup-in-a-folder.md` says.

Considered: a bookmark kept through a native module of our own, so Update
the backup needs no picker. Left for later: it needs a store build, and the
picker costs one tap.

Reverse if: people update it as rarely as they saved by hand, or the picker
step confuses them (then add the bookmark).
