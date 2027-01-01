# A second copy of the recordings is kept at Backblaze, and nothing deletes it

Date: 2026-12-29 · By: Caleb Koster · Status: accepted

Reason: R2 held the only copy of every recording (about 450 GB in 1.2 million files). R2 keeps no
versions and copies nothing elsewhere, so a fault in our code, a wrong command, a stolen key or a
lost Cloudflare account could end a team's work for good. The v2 import can bring some of it back
only while v2 still has it.

Caleb chose Backblaze B2: another company, so one account's loss is not both copies' loss; about
$7 a terabyte a month, about $3 for what we have; uploads are free.

- **It adds, and never deletes.** The key on the Worker may list, read and add files in one bucket,
  and `scripts/second-copy-key.ts` refuses to hand over a key that can delete. B2 keeps the older
  version when a name is written again, so whoever takes the key cannot destroy the copy. A file
  removed from R2 stays at Backblaze; a person removes it there by hand.
- **The bucket is the list.** `server/secondCopyJob.ts` walks both listings side by side in the
  order of their names and copies what is missing. No table says what was copied, so none can be wrong.
- **Bytes are checked.** A file is hashed against its name before it goes up, B2 checks it on
  arrival, and each run reads 25 files back at random and hashes them.
- **A job of its own**, `second-copy` in the job container, every six hours. Copying on each upload
  was rejected: it would tie a phone's upload to a second company's answer, and would still need
  this walk for what it missed. A lock on the R2 bucket was rejected as the only guard: it does not
  cover the loss of the account, and it refuses the second PUT a phone sends when a confirmation was lost.

Left out: exports, uploaded backups and the files of content requests, which we promise to delete,
and tutorial films, which can be made again.

Reverse if: the copy costs more than $20 a month, or R2 gets versions or copies in another account.

Amended (2026-12-31, Caleb Koster): the copy is no longer only for a person to restore from. The nightly
check brings a file that R2 lost back from it by itself, with the same key
(`docs/decisions/2026-12-31-a-lost-recording-comes-back-from-the-second-copy-first.md`). So a person who
deletes a file for good deletes it at Backblaze first and then in R2: the other way round, the check
would bring it back.
