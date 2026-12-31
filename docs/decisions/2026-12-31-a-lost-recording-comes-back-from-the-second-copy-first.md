# A lost recording comes back from the second copy first, and phones are asked only when it has none

Date: 2026-12-31 · By: Caleb Koster · Status: accepted

Reason: people in the field pay for their data, so a phone sends again only what no server has. When
R2 loses a recording that the server once confirmed, the nightly check (`bringBackOrTell`,
`packages/sync/src/blobReconciler.ts`) first asks Backblaze, which holds the second copy
(`docs/decisions/2026-12-29-a-second-copy-of-the-recordings-at-backblaze.md`), and puts the file back.
Only when Backblaze has no good copy does the log say that the file is gone (`v1.BlobInvalidated`),
and a phone that holds it keeps it and sends it again.

- **No answer is not a no.** When Backblaze is down, refuses the key or has a cap, phones hear nothing,
  and the next night asks again. The job run counts these files.
- **At most 1,000 newly lost files a night**, and as many that phones were told about before. More is
  not an accident to one file but a wrong bucket or an empty listing, and a person must look. It then
  must not copy 1.2 million files back, nor have every phone send its own.
- **What a person removed stays removed.** A file that a redacted event named, and that nothing in the
  record uses any more, is not lost. Whoever deletes a recording for good takes it out of the record,
  deletes it at Backblaze, and then in R2 (`docs/blobs.md`, When a file must go for good).

Asking phones first was rejected: it costs the people who recorded their own data, for a file we already
have.

Reverse if: the second copy ends, or Backblaze so often gives no answer that lost files wait for days.
