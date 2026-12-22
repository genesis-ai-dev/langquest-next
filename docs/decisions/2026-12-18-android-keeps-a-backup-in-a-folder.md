# An Android phone keeps a backup in a folder the person picks

Date: 2026-12-18 · By: Carl Sauder · Status: accepted

Reason: a backup saved by hand is as old as the last time someone
remembered, and the plan sends no reminders (answer 5 in
`docs/backup-files-plan.md`). So on Android, Keep a backup in a folder takes
a folder the person picks once through the system picker (an SD card, a USB
stick), with no new permission, and their password once: the phone keeps the
backup's data key and header, device-only in the Keystore through
`deviceOnlyStorage`, so it can update without asking again. Each time the app goes
to the background, the folder is brought up to date: pieces are sealed one by
one and named by their id, so an update writes only what is new and a new
index, and removes what the server has confirmed (`updateBackupFolder`,
`packages/sync/src/backupWrite.ts`). If the folder is gone or full, the fold's
line says so, in amber, with no toast. A new password the phone learns while
the person is signed in (Edit Profile, a reset link) wraps the kept key for
it, and the next update writes the header again, so the folder never needs a
password the person no longer uses.

An iPhone keeps a folder too, but the person updates it by hand, with no
password: it has no card slot, keeps no access to a folder once the app
closes, and gives an app seconds after it leaves the screen (decision
`2026-12-18-an-iphone-keeps-a-backup-in-a-folder-updated-by-hand.md`). An
update writes nothing into a folder that holds another backup.

On a disguised phone the files are named plainly (`backup-20261217.bin`),
and the folder stays off unless the person turns it on, as everywhere.

Reverse if: the update after each session drains a phone's battery or wears
cards.

Amended (2026-12-21, Carl Sauder): the kept folder is a copy on the memory
card inside the phone, and says so. As "Update the backup automatically"
beside Save a backup it read as the better of the two, but a card that stays
in the phone goes with the phone: it guards against a phone that breaks or is
reset, not one that is lost or taken, which is what backups are for first. So
the button is "Keep a copy on this phone's memory card", a line under each
button says what it is for, and while the copy is on the fold says when the
person last saved a backup themselves, a date the phone now keeps apart from
the folder's. It is a line in the fold, not a reminder (answer 5 stands). A
stick is no longer offered here: it updates only while it fills the charging
port. A folder on the phone itself or in a cloud app is refused by its
address. Considered: offering it only on phones with a card slot. Android
tells an app which cards and sticks are in now, not whether there is a slot,
nor which of the two one is, and asking needs a native module and a store
build; the words do it for now.

Amended (2026-12-21, Carl Sauder): two changes. When the copy could not be
written, because the card is out or full, the Sync row on Me says so, where it
was said only inside the fold. That is not the reminder answer 5 left out: it
says a copy the person turned on has stopped, not that they should make one.
And the copy can be turned on again in the folder it was in, after a sign-out
or a switch turned off: the phone opens the backup there with the password
and goes on with it, where it used to refuse the folder as another backup's.
It goes on only with a folder this phone wrote or has restored; with any other
of the person's own, as on a card out of a lost phone, it says to restore that
one first. And an update no longer removes whatever this phone does not hold,
which was the last copy of a recording whose file the phone had lost, and of
what the person's other phone wrote to the same card. It removes only what is
known to be on the server, and leaves the rest, which a restore can still read
(`packages/sync/src/backupKeep.ts`); nor does it write over a whole recording
with a file the phone has only part of. While the card holds something this
phone does not, the fold says so, and to restore it. A piece may then
stay after the server has it; that costs some of the card's space and nothing
else.

Amended (2026-12-22, Carl Sauder): three changes. A folder renamed or removed
is told from a card that is out and from a full one, where all three said
"The memory card is out or full" and sent people to look at a card that was
well; and the folder can be chosen again there, with no password. The copy
stays under Save a backup when it is on, where it moved above it. And the
folder picker opens on the card or stick that is in, for the copy, for Save
and for a restore, where Android opened it on the phone's own folders, with
the card behind a menu. Which cards are in comes from Android's list of what
is mounted for the app (`/proc/self/mounts`), so none of it needs a
permission, a native module or a store build. That also answers what the
amendment of 2026-12-21 left open in part: the app can tell whether a card or
stick is in now, though still not whether the phone has a slot, nor which of
the two one is. Reverse the reading of that list for Android's
`StorageManager`, in a native module, if a phone is found that hides it.

Amended (2026-12-22, Carl Sauder): the copy also follows the work while the app
is open, 15 seconds after the last save or a minute at most while work goes on,
never with the microphone open (`copySoonModel.ts`). It followed only as the
app left the screen, and an app swiped away at once was closed by Android
before the copy was written, with nothing said. It costs more writes to the
card, each of only what is new, and none when the card has it all, so the
reversal above still watches battery and cards. And a backup signs its own work,
in every language, where the language open did it: a copy made as the app was
left while it started went out unsigned, and the web app rightly refused that
work to the admin who uploaded the card
(`2026-12-18-the-web-app-delivers-a-backup-by-the-relays-rule.md`, which
stands). What still cannot be signed is saved as before, and field diagnostics
now say so.
