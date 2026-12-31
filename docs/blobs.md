# Recordings and other files: uploads, downloads and what a phone keeps

Kind: reference

How a phone moves files (recorded parts, voice notes, guide media) to and
from the server, and what it may delete when space runs short. Moved here
from PLAN.md section 14 on 2026-11-19
(`docs/decisions/2026-11-19-each-doc-answers-one-question.md`); the rules
keep their numbers, since code cites them ("PLAN.md section 14 rule 2"). The
code is `TransferWorker` and the file ledger in `packages/sync`, and core's
`blobs.ts`.

Carried over from the LangQuest v2 attachment rewrite (August 2026, PRs 921,
928, 930), which replaced a persisted attachment queue with derived work
lists after the queue kept disagreeing with disk and database. Every rule
below was earned in production there.

1. **No persisted queue.** The upload list is derived on every pass from the
   fold: card hashes referenced by `RecordingAdded` events that the server has
   not confirmed, intersected with files present on this device. Recording a
   card *is* the enqueue. Only disposable in-memory retry state exists, and
   losing it costs one idempotent attempt. The plan the lists are read from
   (core `FilePlan`) is kept in memory between changes and patched from the
   fold's change log, so a list after a change does not walk the language;
   it always equals a plan derived from nothing (`keptFilePlan.test.ts`,
   `docs/decisions/2026-12-16-the-file-plan-is-patched-from-the-change-log.md`).
2. **The server confirms, never the client, and the bytes are checked.** A
   blob is uploaded when the server says so. The confirmation carries the
   stored size; a device whose file differs in size uploads again. Every
   download is hashed before the file is trusted; a mismatch is deleted and
   retried. `server/blobReconciler.ts` (`npm run reconcile`, `--verify` to
   hash every object) lists R2 through the Worker independently of the
   confirmation each upload gets, confirms anything unconfirmed, and appends
   `v1.BlobInvalidated` for objects whose bytes hash wrong, removing them.
   The nightly run (`server/reconcileJob.ts`) hashes nothing, and looks
   after the confirmed files that R2 no longer has (A file R2 lost, below).
   `PUT /api/blobs/<org>/<stream>/<hash>.<ext>` on the app's Worker is
   idempotent (content-addressed, so a re-upload is a byte-identical
   overwrite), and R2 refuses bytes that do not hash to their name
   (decisions.md 69). Confirmation arrives as a
   `BlobStored {hash, size, storedAt}` event appended by the server into the
   language's stream, so it reaches every device through the normal pull. Clients
   have no way to write it: `append_events` refuses `BlobStored` from any
   non-service caller.
3. **Grace, not flags.** After a successful PUT the uploader leaves the hash
   alone for a grace window (10 min in v2) and then re-derives; if the
   confirmation never arrived, it re-uploads. Lost confirmations self-heal.
4. **Two wake-up verbs.** `trigger()` clears backoff waits (reconnect, app
   foreground, after recording, and Sync now, for uploads and downloads
   alike); `nudge()` asks for a pass without touching backoff or grace.
   Confusing the two caused retry storms in v2.
5. **Backoff ladder, never terminal.** Upload 30 s, 1 m, 5 m, 30 m cap;
   download 30 s, 2 m, 10 m cap. Failure counts survive a trigger; only the
   wait is cleared.
   With no connection an upload fails in milliseconds, so three failures in a
   row, with no file sent between them, pause the files not yet tried: 5 s, then
   10, 20, 40 and 60 s, one file tried after each. Without the pause the whole
   pile fails within seconds and waits out its ladder with the connection long
   back. A trigger ends the pause, and a file the server refuses does not count.
6. **Pacing.** Uploads go up to 5 at once, downloads 2, plus a shared bytes-in-flight
   budget (`TransferBudget`, 24 MB) across every worker on the device; v2 ran
   4 and 25 with whole files in memory, which is the peak-memory risk on a
   weak phone (a phone's upload here is read from disk by the system). Uploads
   start with one, take one more after each file that went in under 4 s, one
   fewer after one that took over 10 s, and half after a failure, so a poor
   connection carries one at a time (`AtOnce`,
   `docs/decisions/2026-12-27-a-phone-sends-up-to-five-recordings-at-once.md`).
   Tune upward only from measurements on a representative
   device. Debounce 2 s up, 0.5 s down. A 60 s periodic tick as the
   catch-all, while online (rule 8). Re-entrancy via a draining/dirty flag so a signal mid-pass
   schedules exactly one more pass; a pass that tried no file works its list
   out once, at its start
   (`docs/decisions/2026-12-16-a-phone-does-no-file-work-it-cannot-use.md`). Transfers also pause while the
   microphone is open or a recording is being saved (`isDeferred`).
7. **Stop while pulling.** No transfers while a pull is in progress, and the
   check repeats before each file inside a batch: a batch of thousands of
   stale entries after an upgrade must end early, not run to completion on a
   metered link. This was the "runaway train" incident.
8. **Offline is honest and quiet.** Report the pending count, attempt
   nothing, leave backoff untouched. Online means HTTPS reachability, not the
   sync channel being connected. The minute tick does not pass offline: a
   change to the work asks for its own pass (a file's news, a sync attempt, a
   passage kept), which counts it, and the way back online calls `trigger`.
   A download that cannot fit in the space the device has free
   (`LocalFiles.freeBytes`) is not fetched either: it fails at once
   (`NoRoomError`) and waits on rule 5's ladder, since on a phone its bytes
   came before the write failed, at every try.
9. **Local file index.** One directory listing at startup, additive after.
   A phone lists names alone, so a launch does not wait on thousands of
   files; their sizes are read just after, and nothing is freed until then.
   The on-disk path is a pure function of the hash; no table maps names to
   paths. A missing local file is simply absent from the upload list and
   surfaces as a visible pending count, never an error state.
10. **Download by scope, not by demand.** Confirmed blobs for the units the
    user is assigned to or has worked in (`defaultOfflineScope`) plus units
    they chose to keep offline (`keepOffline`); playback resolves the local
    path or streams. Nothing marks a download done except the file being on
    disk. A recording that can do neither on a device (offline and not kept
    there, or a part not uploaded yet) is not checked, said back or changed
    from it: `clipReach` in `apps/mobile/src/audio/clipReachModel.ts` says
    which, and the review, back translation and recording screens, and
    keeping a version despite spoken feedback, hold back and say why
    (`docs/decisions/2026-11-20-unheard-recordings-are-not-judged-or-changed.md`).
    A book's download button keeps each of its passages, in one write
    (`docs/decisions/2026-11-20-a-book-has-its-own-download-button.md`), as
    a passage's own button keeps one (the person's own passages of the book
    too, so none is cleared for room): with the reference material its choice
    includes (`docs/reference-material.md`, What a download includes),
    which follows every kept passage (`referenceUnits`). A passage is "on this device" only once its
    recordings, study guide files and reference audio are here; reference
    audio is worked out per passage from what the device holds, offline too
    (`sync/referenceCounts.ts`), and a chapter that cannot come (no room
    left above what recording keeps, or not downloadable now) is
    named on the passage's line instead of keeping it amber, as a study file
    its source refuses is. A chapter whose connection dropped (its link got
    no answer in time, or its download stopped coming) is still to come:
    the pass stops asking, shows nothing coming, and runs again 30 seconds
    later (`sources/passRunner.ts`); after three drops in a session it
    cannot come until the app restarts. It says first how much its recordings are
    (`offlineCost`, on its button and in the sheet that asks before it runs;
    the sheet lists the reference material by type, each with its size and
    a switch), and does not
    run when that would not fit in what is free above the 500 MB kept for
    recording (`BlobStore.roomBytes`) and what the device would free by
    itself (`freeable`), since kept files are never
    deleted to make room: its button is dimmed, and a tap asks again.
    A person can also remove what an organization, a language, a book or
    folder, or a passage takes, under Ready for offline (`LanguageSpace` in
    `packages/sync/src/offlineSpace.ts`, `apps/mobile/src/offlineSpace/`):
    never a passage with a file the server has not confirmed, and what is
    removed is let go, so scope does not download it again by itself
    (`docs/decisions/2026-12-31-a-person-removes-offline-content-by-hand.md`).
11. **Audio is immutable.** Already PLAN.md invariant 4. It is what makes the
    confirmation monotonic and the upsert safe; v2 had to document the
    re-record-in-place case as unhandled.
12. **Measure from server truth.** Load tests count confirmed blobs on the
    server and files on disk, never client counters, so the same harness
    works across rewrites.
13. **A big pile costs no more for each file.** Nothing that reads every file
    here may run after each file: with thousands waiting that is work by the
    square, as in the old app. The work lists, the counts by passage and the
    offline counts are at least `listPace` apart (`transferWorker.ts`): none
    for fewer than 500 files, 10 s for 50,000. A pass that a pull stopped goes
    on with its list. `trigger()` (a part just recorded, back online, Sync now)
    and `relist()` (a passage just kept) list at once. The list of what waits that a
    backup reads is kept in parts, and one file writes one part
    (`unsentFiles.ts`). `packages/sync/test/uploadPile.test.ts` holds it, and
    `npm run bench:uploads` measures it
    (`docs/decisions/2026-12-26-a-pile-of-uploads-costs-the-same-for-each-file.md`).

Cache eviction (closing a v2 gap): the device keeps 500 MB free for
recording and caps the blob cache at 2 GB. Only files core `evictableOf`
names may go: referenced by this language, confirmed intact on the server,
outside the offline scope, and not upload work. When those cannot free the
500 MB, the files of the person's own finished passages go next
(`finishedEvictableOf`, `packages/core/src/finishedAudio.ts`;
`docs/decisions/2026-12-26-a-phone-short-of-room-clears-finished-passages.md`):
a passage with every step done and nothing open on it, that the person did
not choose to keep, whose files here the server has all confirmed at the size
they have here. The oldest passage goes first, no more go than the space
asks for, and the 2 GB cap alone never takes one. Such a passage then reads
as not kept, and comes back by itself only once what is missing fits in what
is free above 1 GB (twice the 500 MB), so it is not fetched to be cleared
again. Unsynced recordings, other kept units, and other languages' files are
never touched. Downloads land in a
`.part` staging name and are renamed only after their hash matches;
startup deletes leftover staging files.

Study guide files (pictures, maps and step audio of a kept passage's guide,
`study/studyFiles.ts`) live outside the blob store, named by their web
address, and are cleared by the same rule
(`docs/decisions/2026-11-23-study-files-are-cleared-when-no-kept-passage-needs-them.md`):
only files no kept passage needs, in any language on the phone, when the
device is short of the 500 MB kept for recording or when such files come to
more than 256 MB, oldest first. Each language saves the list of files its
kept passages need once that list is whole (`wishListWhole`), and a file any
list names stays; a file from before the phone first saved such lists is
never cleared. Reference audio has no share of its own (it had 1 GB until 2026-12-11): a
chapter a kept passage's choice includes comes while the device has room
above what recording keeps (`BlobStore.roomBytes`), stays while any kept
passage on the phone wants it, and is freed when the person takes it out of
what they keep (`askToFree`, `sources/offline.ts`).

A kept passage's guide files in the blob store (a team's guide's, and LangQuest's copies of
FIA's) are the list `guideFilesAhead` keeps by passage. Since 2026-12-11
(`docs/offline-content-plan.md` section 8) that list also holds, where the passage's download
includes them: its films' phone copies and still pictures, the recordings of the key words
linked to its chapters, LangQuest's copies of the pictures on its chapters, and, under a name
of their own, the recordings of the organization's shared key words the language links to
(`docs/reference-material.md`, What comes with a kept passage that no guide names). All are
fetched from the organization's files (`<org>/_org/<hash>.<ext>`, LangQuest's copy where the
organization has none), and Share nearby keeps and passes them as files a kept passage needs.

Files from a teammate's phone (since 2026-11-07): files that came from a
teammate's phone over a nearby link (`docs/nearby-sync-plan.md` 5.6) are
marked in the file ledger, and when space runs short they go in three
levels: first the files `evictableOf` names, then the person's own finished
passages, as above; then, only once those cannot free enough, marked files outside the offline scope (a marked
file no reference names first, then backups, then files open for review,
the most known copies first); never this person's own unsynced recordings,
another person's on a shared phone, kept units, or a needed nearby file. So
a backup can go before the server has it, possibly its last copy, because
the person's own recording has to win. The 2 GB cap leaves marked files out
of its total and frees from the first level only. A marked backup the server
confirms at the size held here goes at once, on every phone, and with "Hold
teammates' recordings" off a phone also sheds marked files outside what it
needs and a small window of review once the server or another person keeps
them (Carl's answer 14). Another language's marked level 2 files can go from
the mark alone. Nearby files land in `<hash>.<format>.nearby.part`.

Library files from a teammate's phone (since 2026-11-24): a team's guide's
pictures and audio and its key words' audio can come over a nearby link too
(`docs/nearby-sync-plan.md` 5.12, Library files). They land through the same
staging name but with no mark, as if fetched from the organization's guide
files: nothing nearby deletes them, the 2 GB cap counts them as it counts a
guide file fetched online, and they never make room by deleting. A phone
passes one on only if no `audio` row in any language on it names the hash,
so a recording never leaves as a library file.

Known v2 gap still open: no server-side garbage collection of blobs nothing
references (a redacted recording's blobs stay in the bucket until that
exists).

Load harness: `npx tsx scripts/loadtest.ts 100000` folds a synthetic Bible-scale log.
On a laptop, 100k events replay in 0.2 to 1.3 s with a 13 MB snapshot
(1.1 MB gzipped, which is what HTTP compression sends) and a 250 MB heap.
The gate is the same run on the slowest partner Android.

## A file R2 lost

Each night at 04:35 UTC the server compares the files it once confirmed with
the files R2 lists (`server/reconcileJob.ts`, `bringBackOrTell` in
`packages/sync/src/blobReconciler.ts`). For each file that R2 does not have,
looked for twice
(`docs/decisions/2026-12-31-a-lost-recording-comes-back-from-the-second-copy-first.md`):

1. It asks Backblaze, which holds the second copy (below). When the file is
   there, the job checks its bytes against its name and puts it into R2. It
   counts as `restored`, and phones hear nothing. When the log had already
   said that the file is gone, the log says that it is stored again, so no
   phone sends it.
2. When Backblaze says that it has no such file, or its bytes are wrong, the
   job appends `v1.BlobInvalidated`. A phone that holds the file keeps it and
   sends it again. The file counts as `missing` until it is back, and is
   asked for at Backblaze again each night.
3. When Backblaze gives no answer (it is down, it refuses the key, the account
   has a cap), nothing changes for the file. It counts as `missing` and as
   `not_asked`, and the next night asks again. After three files in a row with
   no answer, or at a cap, the job asks nothing more that night.

`record_blob` counts a file's invalidations in its event's id, so each return
is confirmed once more. A job with no Backblaze key (a developer's machine)
does step 2 at once.

One night takes at most 1,000 newly lost files in hand, and at most 1,000 that
phones were told about before. It takes no more after 90 minutes or on SIGTERM.
The rest stay `missing`, for the ops dashboard's urgent line and the next
night. So a wrong bucket or an empty listing does not copy everything back. To
bring back more at once, use `npm run second-copy:restore` (below).

A file is not lost when the log says that somebody removed it: an event that
named it is redacted (`v1.Redacted`), and no version, note or other record
uses it any more (core `filesInUse`). The job does not count it, does not
bring it back, and does not ask phones for it. The files of a removed language
or organization do come back, since a removal deletes nothing and a restore
must give everything back.

## The second copy

R2 holds the first copy of each file. Backblaze B2 holds a second one, in the
private bucket `langquest-next-second-copy`
(`docs/decisions/2026-12-29-a-second-copy-of-the-recordings-at-backblaze.md`).
The job `second-copy` (`server/secondCopy.ts`, `docs/server-jobs.md`) runs at
05:20, 11:20, 17:20 and 23:20 UTC, once `SECOND_COPY_B2_KEY` is on the app's
Worker (`docs/environments.md`, The Backblaze key):

- It copies each `<org>/<stream>/<sha256>.<ext>` that Backblaze does not
  have, under the same name. Nothing is ever deleted there. Exports, uploaded
  backups, files of content requests and tutorial films are not copied.
- It stops taking new files after five hours and says how many are `left`;
  the next run goes on. The first copy of everything takes several runs. A
  run that Cloudflare stopped goes on five minutes later.
- It reads 25 files back at random and hashes them.
- Its `second_copy` job run counts `objects`, `there`, `copied`, `copied_mb`,
  `left`, `failed`, `corrupt` (R2's bytes do not hash to their name),
  `read_back`, `read_back_bad` and `only_there` (at Backblaze, not in R2). It
  is `ok` only when every file has its second copy. `b2_cap_exceeded` or
  `b2_transaction_cap_exceeded` means the Backblaze account has a cap or no
  payment card.

The nightly check brings back by itself what R2 lost (A file R2 lost, above).
To do it by hand, at once or for more files, export
`SUPABASE_SERVICE_ROLE_KEY`, `API_URL` and `SECOND_COPY_B2_KEY`, then
`npm run second-copy:restore` counts them and
`npm run second-copy:restore -- --apply` puts them into R2
(`--prefix <org>/<stream>/` for one language). It goes through the app's
Worker, which checks and confirms each file as it does a phone's upload. It
does not read the log, so it also brings back a file that was deleted from R2
on purpose and is still at Backblaze.

### When a file must go for good

Someone asks us to delete a recording, and a person does it by hand. No code
deletes a good recording from R2. Keep this order:

1. Take it out of the record. In the app, a moderator opens the version,
   review, note or request, taps its flag and chooses Remove from the record;
   LangQuest staff use `npm run moderation -- remove <report id>`. If it came
   from LangQuest v2 and is still there, delete it there too: the import's
   nightly whole read puts back each file that v2 has and R2 does not. Without
   this step the nightly check asks phones for the file, and a phone that
   holds it sends it again.
2. Delete it from the bucket on Backblaze's site, every version of it. The
   job's key cannot.
3. Delete it from R2, right after: on Cloudflare's site, or `DELETE
   /api/blobs/<org>/<stream>/<sha256>.<ext>` with the service key.
4. Look at Backblaze once more after the next `second-copy` run.

Backblaze comes first because it is where lost files come back from: a file
that is gone from R2 alone is, for the nightly check, a file that R2 lost. Do
steps 2 and 3 together, and not while `second-copy` runs (its times are
above): it copies to Backblaze what R2 still has.

A file that is not in the record of a language, such as a guide's file, has no
step 1. After it is deleted it counts as missing on the ops dashboard.
