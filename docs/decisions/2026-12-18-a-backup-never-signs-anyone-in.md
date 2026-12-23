# A backup never signs anyone in, and comes back only to its owner

Date: 2026-12-18 · By: Carl Sauder · Status: accepted

Reason: a backup restores work, not a person. Someone signs in as today,
which needs the server, and downloads their languages; then Restore from a
backup works with no internet, on a new phone or the same one after a reset
(`docs/backups.md`). The sealed index names who saved it, and a phone
restores only its signed-in person's backups: anyone else's goes through the
web app, which checks what each uploader may deliver. Their own rows go in
`pending` and push when next online; teammates' go in as `nearby`, with
their files marked as nearby files (decision 226), delivered as Share
nearby's are (decision 236); rejected rows stay rejected. A restore only
inserts, so a backup restored twice, or a part restored after another, is the
same as once (`restoreBackupPart`, `packages/sync/src/backupRestore.ts`).

Signing in with no server was left out: it needed a spare key per person, a
new link in the certificate chain and rules to revoke it, and would have
changed decisions 213, 219, 237 and 243. There is no special move to a new
phone either: it downloads as today, and a backup carries only what the old
phone could not send. What this gives up: someone whose phone is lost far
from internet cannot work as themselves until they reach it; their work
waits on the card.

Reverse if: people lose phones far from internet often enough that working
before they reach it matters more than the keys it needs.

Amended (2026-12-21, Carl Sauder): a phone still restores only its signed-in
person's backups, but it can send any backup it cannot open to the server,
from Restore from a backup: one whose password is forgotten, or one someone
else saved. The server opens it with its own key and delivers what the sender
may deliver, by the web app's rule and routes, so nothing is granted that the
web app did not grant. Before this a forgotten password was a dead end on the
phone, though the server could always open the file, and the app told people
nobody could.
