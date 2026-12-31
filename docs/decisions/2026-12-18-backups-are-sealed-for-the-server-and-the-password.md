# A backup is sealed for the server and for its maker's password

Date: 2026-12-18 · By: Carl Sauder · Status: accepted

Reason: a backup is a file anyone may copy off a card and attack at leisure,
and it must still open years later on a new phone with no server, and on the
server when the phone is gone (`docs/backups.md`). So every piece is sealed
with a random 256-bit data key, AES-256-GCM in 1 MiB chunks whose piece, number
and last-ness are bound into each, so pieces cannot be reordered, swapped or
cut short unnoticed. The data key is wrapped twice. For the server, with
X25519MLKEM768 to the server's backup key, the hybrid nearby sessions use
(`docs/decisions/2026-12-10-nearby-opens-only-with-x25519mlkem768.md`): a card
can sit in a drawer for years, so later quantum attacks matter. The private
half is a secret a person applies (decision 51, `scripts/backup-key.sh`); the
public halves ship with key ids in `EXPO_PUBLIC_BACKUP_KEYS`, so the key can
rotate, and a retired id stays listed while backups made under it may exist.
For the person, with their password through scrypt, N=2^15, r=8, p=1, its
cost stored in each file so a later file can ask more: decision 168's PBKDF2
at 10,000 rounds is too weak for a file that leaves the phone. The phone
checks the password against the person's password wrap first, offline, so a
mistyped one never makes a backup nobody can open.

The file is LangQuest's own container, not a zip (`packages/core/src/backupFormat.ts`):
a header in the clear (the format, the organization ids, both wraps), sealed
pieces, a sealed index naming each piece with its kind, size and hash, and a
trailer. A file is whole only when its trailer and index open, since Android's
storage framework cannot rename a file once it is written; a file cut short is
refused as unfinished, never half restored. A file over 2 GB goes in parts, for
FAT32 sticks and messaging apps, and each part restores what it holds. The
seal is `packages/core/src/backupSeal.ts`; AES on a phone is expo-crypto's
native one, the rest noble's (`apps/mobile/src/backup/backupCryptoModel.ts`).

Reverse if: scrypt at this cost proves too slow on the cheapest field phone
(it was not measured on one before release), or a later need (a spare key, a
second server) wants a third wrap.

Amended (2026-12-21, Carl Sauder): scrypt's mixing on a phone is the app's own
(`apps/mobile/src/backup/scryptModel.ts`), not noble's; the function and its
cost are the same, so every backup opens as before. On a real phone the sheet
stood on the password for a long time after the folder was picked. noble's
scrypt gives way only to promises, so the app could not hear the picker or
draw, and it calls a function for each of 134 million rotations, which Hermes,
with no machine code, pays for in full. Written in place it takes 2.3 s
instead of 3.5 as release bytecode on an Android emulator, and it rests on a
native call, so the app goes on meanwhile. Its answers are held to RFC 7914's
vectors and Node's. A native scrypt would take a fraction of a second, but
needs a store build, so phones would get it only from the store.

Amended (2026-12-21, Carl Sauder): a build with the native module
`apps/mobile/modules/backup-native` mixes in Kotlin or Swift and gives a new
backup N=2^15, r=8, p=3. The audit of backups found p=1 to be about a third of
what OWASP's Password Storage Cheat Sheet asks, for a file anyone may attack
at leisure, and JavaScript cannot do more in a time a person waits for. p=3 at
this N is one of the settings OWASP gives as equal to its main one, N=2^17,
p=1, which takes 128 MiB, more than a cheap phone can spare; p=3 stays at 32.
A build without the module still writes p=1 and opens p=3, three times slower,
so a new phone's backup restores on an old build, and every file saved before
opens as it did. The same module forces each file onto the card as it is
closed, so "Saved" is not said of bytes still in the phone's memory. Reaching
phones only from the stores, it went in on its own, after the fixes that could
go out as an update (decision 155).
