# The web app delivers a backup's signed work for anyone who may read its language, and unsigned work only from its author

Date: 2026-12-18 · By: Carl Sauder · Status: accepted

Reason: when a phone is lost or taken, its backup is often in a teammate's
hands, and the teammate is the one in town with a browser. So a signed-in
member uploads it through the web app's Upload a backup, and the server
delivers what that uploader may deliver (`docs/backups.md`). Signed batches are
checked as the relay checks them (the chain, the signature, every event's
digest) and appended per author through the relay's own path
(`relayAs` in `apps/web/worker/relay.ts`, decision 236), within decision 237's
limits, only into languages the uploader may read: the same rule Share nearby
already trusts, since a signature says who wrote the work whoever carries it.
Unsigned work goes only when the uploader is its author, as a push from them
(`backup_append_events`): the server's key is public, so anyone can seal a
file for it, and an unsigned event proves nothing about who wrote it. What the
uploader cannot deliver is listed as waiting, for its author's own phone or
backup. Recordings are stored as the relay stores them, only where an event on
the server names them for the uploader (`x-named-by`).

The upload goes in 50 MiB parts straight to storage (R2 multipart), so a
connection that drops loses one part, and an upload goes on where it stopped.
A kept folder goes up as one file: the browser packs the folder's header, a
list of its files and the files themselves, with no key, since each is sealed
already, and the job reads the pack as the folder (`BACKUP_PACK_MAGIC`,
`openBackupUpload`). The same folder packs to the same bytes, so it resumes
too; packed again after an update, it is a new size, and a done upload of
another size begins again.
Before taking any bytes, the Worker reads the header and checks that the
uploader is a live member of one of its organizations where backups are on
(`backup_may_upload`). Opening it is a server job (`backup-open`,
`server/backupOpen.ts`), not the Worker, whose memory and time do not fit
gigabytes (decision 141, `docs/server-jobs.md`). The server's private backup
keys are a Worker secret that goes only to that job; the Worker itself reads
no backup. The job opens every uploaded part of one backup together, and the
file is deleted once it is opened, and after 7 days at most, as the
organization export's is (`backup_uploads`).

Reverse if: carried backups prove to deliver work under the wrong author, or
organizations with nearby off need teammates to deliver each other's unsigned
work.

Amended (2026-12-21, Carl Sauder): four changes. An upload is told from
another of the same backup by a hash of its first bytes as well as its size,
since a kept folder can be updated and keep its size, and was then taken for
already uploaded (`head_sha256`); one sent while the server still opens the
earlier is refused, to be tried again. A phone uploads by the same
routes and rule (decision
`2026-12-18-a-backup-never-signs-anyone-in`, as amended). The parts are 5 MiB,
storage's smallest, not 50: under 50 MB the bar stayed at nothing until the
end, and a dropped connection began the file over. The database adds each part
to the upload's list (`backup_add_part`). And a recording whose change
reached the server before the backup was made is stored: no event in the
backup names it, so it was dropped with no word. The job now asks the database
which accepted event of that language names it (`backup_file_events`, the
service role's alone) and stores it under the same check as any other, the
uploader's right to carry it by that event (`x-named-by`). A recording no
event names is counted and shown as left out.

Amended (2026-12-22, an admin's choice on the ops dashboard, LAN-585): one
person may hold at most 10 uploads not yet opened (uploading, queued or
being opened, within their week), and at most 16 GiB in them
(`MAX_HELD_UPLOADS`, `MAX_HELD_BYTES` in `apps/web/worker/backups.ts`). A new
upload past either is refused (`too-many`, 429) before storage makes it, and
the person is told to finish the ones under way or wait for the server to
open them. Each upload holds its file for a week, and the job opens the
oldest queued upload of every organization first, so with no limit one
member could grow the storage bill and make a teammate's real backup wait
behind filler files. A backup is a few parts, and a stick of several kept
folders a few files, so four files at the 4 GB largest fit. Resuming an
upload, or the same file begun again in its own row's place, is never
refused. The other choices were a limit only on how often a person starts an
upload, which still lets one person hold much storage for a week, and no
limit until the bill shows misuse.

Amended (2026-12-22, the admin who chose on LAN-586): the job started only
when an upload completed or its uploader looked, so an upload left opening by
a run that died stayed, its work not delivered and its file not deleted,
until someone looked; expiry skipped it. The admin chose, on the ops
dashboard, to start the job again over letting it expire or saying so in the
privacy policy, because then the server delivers the work late and deletes
the file. So the Worker's ten-minute tick also starts the job when an upload
in its week waits: queued, or opening past the job's 2-hour limit
(`backupTick`). The job's own expiry route does not, since the job would
start itself. The 7 days stay the limit: an upload still opening by a dead run
when its week ends expires, with its file, so a backup the job cannot open is
not taken again every two hours.
