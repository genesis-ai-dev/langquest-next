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

Amended (2026-12-23, Carl Sauder): the picker did confuse people, and before
it was a folder's update: the first time, it opens on an empty page with its
button greyed out, and the nearest folder is on the phone itself. Tried on an
iPhone with iOS 27: the picker opens on no stick the app has not been let
into, so the first time a step before it shows where to tap, whether the
stick is in and what it is called. After that the bookmark this file left for
later is kept: Update the backup writes to the stick with no picker, also
after the app closed or the stick was out, and the picker opens in the folder
used last on a stick, for a backup saved by hand and a restore too. It needs
a store build; one without it opens the picker as before.

iOS has no call that says a stick is in. The app reads the phone's list of
what is mounted (`getfsstat`), where iOS puts sticks under a folder of its
own. Apple does not promise that place, so nothing is refused for it: the
step leaves the stick's name out and still opens the picker, and Update,
which says once that the stick is out, opens the picker at the next tap.

It still does not update by itself: what is said above of a stick that is
rarely in, and of the seconds iOS gives an app in the background, holds.
