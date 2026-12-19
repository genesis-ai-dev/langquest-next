# A backup holds only the work the server lacks

Date: 2026-12-18 · By: Carl Sauder · Status: accepted

Reason: a backup exists so a lost or taken phone loses no offline work, and
the work the server already has is safe without one (`docs/backups.md`). So a
backup holds every `pending`, `nearby` and `rejected` row on the phone in the
organizations whose backups are on (rejected stays marked, since invariant 1
shows it), and the recordings those rows name that the server has not
confirmed: the ones unsent rows name, and the open language's upload list.
With nearby on, rows go as the signed batches Share nearby sends, and the
phone signs what is still unsigned first, so whoever delivers them delivers
them as their authors'. It leaves out the language's text (checkpoint,
passages, names, library documents), so nothing in a backup depends on the
reducer's version and a restore assumes the language was downloaded; every
session, token and key, so a backup never signs anyone in; the phone's lock,
the disguise code and diagnostics. The rows are read with `unsentStreams` and
`backupContentsOf` (`packages/sync/src/backupContents.ts`).

Holding the text too would let a restore work before a download, but it would
make a backup as large as the language, and tie it to the app version that
saved it; a new phone needs the server to sign in anyway (decision
`2026-12-18-a-backup-never-signs-anyone-in`).

Reverse if: people in the field need to restore on a phone that never
downloaded the language, often enough to carry its text.
