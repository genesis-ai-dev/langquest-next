---
name: field-diagnosis
description: Diagnose a problem someone in the field is having with LangQuest (slow downloads, sync that never finishes, crashes, a screen that will not open, missing work) from field diagnostics and server records, without asking them to describe it. Use when a report names an org, a language, a person's role, or an error code like "E-7K2Q01", or asks why the app is slow or failing for someone. Also use when changing what diagnostics record or how they are read (packages/sync/src/diagnostics.ts, the diag schema, scripts/diag.ts).
license: MIT
---

# Diagnosing a field report

Phones keep content-free records of sync, snapshots, blob transfers and
faults and deliver them to schema `diag` (docs/diagnostics.md, decisions.md
38). Read them with `npm run diag`, which goes through the `diag_reader`
role on a hosted database (`DIAG_DATABASE_URL`) or the local database.

## Rules

- **Read only through `diag`.** Use `npm run diag` or the `diag.*`
  functions. Do not query `events` payloads, `profiles`, storage objects or
  audio to diagnose a performance or crash report: they hold people's work
  and identity, and the diagnostics were built so you do not need them. If
  you believe you do, stop and ask the developer.
- **Refer to people by role and profile id,** never by looking up a name or
  email. If the person reporting names someone, ask which role and language
  instead. Claude cannot read them: a name, or a word of a report we do not
  know, is `[hidden]` (`docs/production-reads.md`). Never guess it; the
  original is on the ops dashboard.
- **Find who it is before you say "a person".** An install or job run from
  the store review account, Google Play's pre-launch robot, Claude's test
  account or a developer's build is not a person in the field: rule them
  out first (`docs/diagnostics.md`, "Who hit it").
- **Say how sure you are.** A signal is a hypothesis. State what the numbers
  show, what else would explain them, and what would confirm it.
- **Absence is a finding.** No records from a member usually means the phone
  never reached the server with a build that records, or diagnostics are
  off. Report the last event they pushed (`diag.members`) and say so.
- **Never change hosted data or settings to test a theory** without the
  developer's go-ahead (infrastructure-as-code). Reproduce locally.

## Steps

1. **Resolve** the org and language: `npm run diag -- find "<name>"`.
   Several matches: ask which, do not guess.
2. **Report**: `npm run diag -- report <org> <language> --days 14`. Widen
   `--days` if the problem is older. Read the signals first, then the
   install sections for the role in question.
   If the person never opened a language (no organization yet, a join
   request waiting, stuck at sign-in or on the organization stream), use
   `npm run diag -- org <org>` (every member's phones, and members never
   heard from) or `npm run diag -- person <profileId>`. Someone from
   LangQuest v2 waiting on Welcome back: `person` lists their v2 projects
   and where each stands; a project the transfer board never confirmed is
   never read by the import, so it waits until someone transfers it.
   `timeline <installId>` names the install's profile id.
3. **Narrow** to one phone: `--install <id>` on the report, then
   `npm run diag -- timeline <id> --days 3` to see the order of events
   around when it went wrong (sync outcomes, snapshot, transfer tallies,
   errors, app update ids).
   "Does this phone have the fix?" Every phone line names its build:
   `build 48 (2026.1030.1319) · OTA update 01a1827`, or `no OTA update`
   for the store build's own code. Say what that line says. A phone from
   before 2026-11-03 shows `build ? (runtime …)`: only EAS's build list
   turns that runtime into a build number, so say which you checked.
4. **An error code** someone read out: `npm run diag -- error <code>` gives
   the frames, the build and the 30 records before it. Map frames to source
   with the update id's source maps.
5. **Server side**: `diag.rpc_stats()` is in the report, and
   `npm run diag -- jobs` shows the server's own jobs (push delivery,
   projection passes, the v2 import, webhooks, invite email, Worker
   errors): last success, failure streaks, stale jobs. For a specific
   window, the hosted project's API and storage logs, filtered by time.
6. **Cross-check with code**: sync is `packages/sync/src/syncClient.ts`
   (`pullSlice`, `adoptServerSnapshot`), transfers are
   `apps/mobile/src/server/blobTransport.ts` and `transferWorker.ts`, snapshots
   `server/snapshotWorker.ts`. Use `systematic-debugging` before proposing
   a fix.
7. **Answer** with: what the person is experiencing, the cause with the
   numbers behind it, what to tell them now (keep the app open on Wi-Fi,
   free space, update), and the fix, if any, as a change for review.

## Reading the numbers

| Seen | Likely cause | Check |
| --- | --- | --- |
| `snapshot` outcome `none` on a language, or the language has no snapshot for the current reducer | Cold phone folds the whole log (the organization stream never has a snapshot: its `none` means nothing) | `language_health.snapshots`; run the snapshot worker |
| Snapshot cut `0 rows`, no passage lines for this build's `LINES_VERSION`, or "last projected" over an hour before the newest event | A big language's first download takes the whole snapshot instead of filling (fill `fallback` `no_cut`/`no_lines`) | `npm run diag -- jobs` for `projection`; the report's Language stream lines |
| Download `verifyMs` > `fetchMs` | The phone reading and hashing files in JS is the bottleneck, not the link | Model and OS in context; file sizes (`blobs.maxBytes`) |
| Download KB/s low, `failOffline` high | Weak or dropping link | Time of day in the timeline; other members on the same language |
| Sync `phoneBound` syncs (over 10 s on the phone, more than half again the network's; `ok` syncs only) | Folding and writing on the phone | `load` p95, events folded, free disk, `dbMb` |
| Sync `linkBound` syncs (over a minute on the network) | A slow link, or a server phase that times out | `errorCodes`, `rpc_stats` |
| `failAuth` on the language's lists | Session expired or signing refused (401/403) | Sync outcomes `refused`, `unrenewed`; membership |
| `failAuth` on `study` or `source` | The file host refused a stale link or a superseded version (FIA's 403s), not a sign-in | The file's address; re-seed of that source |
| `failHttp4xx` | Another refusal the Worker gives no meaning | The Worker's logs for the time window |
| Plays waited long for sound (`audio` `waits`, `maxWaitMs`, `longestWait`) | The largest part of the longest wait says where: `linkMs` the server's link, `copyMs` the even-loudness copy, `loadMs` the player loading the file, `busyMs` the app's own work holding the screen | Streamed against local averages; the language's audio sizes |
| An `error` with `fatal` | The app crashed there | `npm run diag -- error <id>` for the frames; a fault on several phones that began on one `firstUpdate` is that update's regression: roll it back first |
| A line marked `[our own account …]` or `[a development build]` | Not a person in the field ("Who hit it") | Rule it out before saying "a person" |
| `failHash` | Corrupt or truncated downloads | Storage object sizes vs `v1.BlobStored` (blob reconciler) |
| `too_old` outcomes | Build below `server_config.min_client_version` | Context `runtimeVersion`, `updateId` |
| `load` with `staleCheckpointSeq`, then a `snapshot` record | An update changed the reducer: the phone dropped its checkpoint and fetches the stream again (decisions.md 110); it looks partial until that finishes | Snapshot outcome `none` means it pulls the whole log: `language_health.snapshots` for the current reducer |
| Snapshot `moved` (from 2026-12-04) | The server made a newer snapshot while the phone downloaded one: what it saved was thrown away | Several in a row: the language's snapshot moves faster than this phone downloads it; the snapshot worker's schedule |
| Snapshot `cut_short`, `savedChunks` | A download stopped part-way; what was saved resumes | Not a fault alone; with a first download over hours, the link |
| Snapshot `stale` (from 2026-12-04 only this) | The server's newest snapshot is older than the phone needs: it pulls the log after it | The snapshot worker (`diag -- jobs`), `language_health.snapshots` |
| Open with `sessions` above 1 | A first download the app was closed during; its `ms` is the sessions' own time on it | The person closes the app during a first download: tell them to keep it open on Wi-Fi |
| Problems begin at a new `updateId` | Regression in an over-the-air update | Roll back the update first (error-tracking section 7) |
| `clockAheadS` large | Phone clock ahead; events refused `clock ahead` and re-stamped | Sync `rejected` |
| `freeDiskMb` < 500 | Recording and downloads constrained | `blobCacheMb`, `blobsWanted` |
| `expected` `download` `NoRoomError` (from 2026-12-16) | A recording the person's passages need does not fit in what the disk has free, so it is not fetched; it is tried again on the backoff, every 10 minutes at most | `freeDiskMb`, `blobsWanted`, `wantedStuckMin`: the person frees space, or keeps fewer passages |
| Sync outcome `unrenewed` | The sign-in could not be renewed: a rate limit, an Auth 5xx, or a captive portal answering with a page. Not "no signal" | `auth` renew records (`status`); time of day; other members on the same network |
| Transfer `failUnrenewed` (from 2026-12-04) | The same as `unrenewed` for a file: the request never went out. Before, it was counted as a dropped link | `auth` renew records; not the radio |
| Sync `error` with phase `fill` or `checkpoint`, code `sqlite<n>` (from 2026-12-04) | Filling in a big language's passages or writing a checkpoint failed; `sqlite13` is a full disk, `sqlite5` a locked database | `freeDiskMb`; `repeats` says how often the same failure was left out in the hour |
| Sync `errorCodes` like `pull:57014` | A statement timeout on the server for that phase | `rpc_stats`, the stream's size in `language_health` |
| `failTooLarge` on uploads | A recording over the Worker's limit, retried for ever | `blobs.maxBytes`; the recorder's format (WAV kept after `encodeFail`) |
| `failGone`, `lostFiles`, `lostRecordings` | Files removed behind the app's back (decision 92) | `freeDiskMb`, OS version; tell the person which passages to record again (the app's alert does) |
| `oldestUnsentMin` large | A recording is not reaching the server | Upload failures by cause; `auth` ended or renew records |
| `audio.micRefused` | Microphone permission off | Tell the person to allow it in the phone's settings |
| `audio.saveFail` / error code `nospace` | Disk full while recording | `freeDiskMb` |
| `auth` `ended` | Signed out by the server (a lost-phone code, a reused refresh token, a revoked session) | `pending`: unsent work waiting for the next sign-in |
| `auth` `redeem`/`join` `refused` with an attempt count | An invite refused for a reason the app retries | The code (42501, http5xx) |
| "Let in offline, online now, and still shows Offline": `auth` `first_contact` records (from 2026-11-25) | Until first contact the app counts every sync as offline on purpose. `ok` `session` says when the sign-in came (the record's time, against the `sync` outcomes `offline` before it) and on which turn; `ok` `certificate` that key sign-in is over. A refusal: `expired`, `used`, `not_found`, `retired`, or `refused` with the route's word as the code; `needs_code` means a helper's code signs them in | No `first_contact` record at all: it never reached the join route (no connection, a busy server, or the build predates the records). The `route` record right after a `session` is the app moving to the signed-in person |
| `auth` `courier` `gone`/`unreachable` | Work another person left on a shared phone cannot be handed over | `eventsLeft`, `uploadsLeft` |
| `expected` with a large count | The same shown-to-the-person failure, over and over | `where` and code name the screen and cause |
| `diagDropped` | The phone was offline long enough to drop records | The history is incomplete; widen nothing, ask nothing |
| `nearby` rooms with `heard` 0, stopped `idle` | Share nearby never found anyone: nobody else had it open on that language, or this phone's scan hears nothing | Teammates' installs in the same window; `adv` (a phone that cannot advertise is never heard); `blocked` reasons; `find:` codes |
| `nearby` rooms with `heard` above 0 and `echoed` 0 | Heard teammates, never echoed: one-way hearing, or the other phone cannot advertise | `maybe` against `taps`: the screen offers a tap |
| `nearby` `blocked` (`no-certificate`, `permission-blocked`, `bluetooth-off`) | The screen could not run | `no-certificate`: the phone has not reached the server since nearby was turned on (`npm run org-feature -- list`) |
| `nearby` `blocked` `limited` (from 2026-12-04) | No certificate yet: the Worker answered the ask for one 429, too many | The phone asks again later; many phones at once in one org is the Worker's rate limit, not the phone |
| `nearby` rooms with `stop` `failed` and a module code (from 2026-12-04) | Share nearby could not start; before, it read as `asked` | The code names the module's step; `blocked` records near it |
| "Sharing nearby is slow": a `nearby` session's `ms` beside `linkUpMs`, `docsMs`, `filesMs`, `ownMs` and the `*Kb` fields (from 2026-12-23; the `nearby sessions` and `while open` lines say them) | The largest part says where. `linkUpMs`: Wi-Fi took several attempts (`fallbacks`, `upCodes`). `ownMs`: the phone's own work, such as reading its library, inside the others, so the parts are no sum. `filesMs` with few `filesInKb`: each file costs more than its bytes | `filesInKb` and `filesOutKb` over `filesMs` is the speed; many small files on one model and not another is that phone's storage. None of the fields: an older app, or a join, which says no `ownMs` |
| `nearby` sessions ended `dropped`, `stalled` or with a module code | "It stops": the link went | `links` all `bluetooth` and `fallbacks` high: Wi-Fi Direct and the hotspot did not come up; the code names where, and from 2026-12-04 `upCodes` names why the faster link would not come up |
| `nearby` `strangers` | Connections that never passed the opening | Not a fault: a stranger, a replay, or a teammate on another discovery-key generation |
| `nearby` rooms with `mode` `open` and `heard` 0 | Shared while LangQuest was open with nobody near | Not a fault: the phone was open alone. `openTotals` `met` says how often it met anyone |
| "Sharing while open is on but it does not share", or a long gap before the first quiet room: `nearby` `wait` records (`openWaits` in the report) | The mode was wanted, the app in front and no screen owning the radios, yet no room ran for a minute or more (from 2026-11-25). The largest `held*Ms` says why: `heldAllowMs` or `heldRadiosMs`, the phone needs Share nearby opened once or a radio on; `heldAudioMs`, playing or recording held it (long while nothing plays is a stuck player); `heldRestMs` with `rest*` counts, rests after a failure, and `why` `no-certificate` or `no-key` when the room's pieces were missing; `heldReadyMs`, the language still opening; `startingMs`, the gate open and the start slow | No `wait` records and still a gap: the app was not in front (a locked screen counts as not), Share nearby or another screen held the radios, or the build predates them. The `room` records' `stop` and the timeline say when it did run |
| `nearby` `refusals` `open:window` | Sharing while LangQuest was open turned a teammate away: their certificate and the day they last met on Share nearby were over two weeks old (docs/nearby-sync-plan.md 15.8) | The team meets on Share nearby, or someone goes online; Share nearby's Teammates list says until when |
| `nearby` `refusals` `revoked`, `org`, `expired`, `other` | This phone turned away a phone whose certificate did not check | `revoked`: a lost phone reported or a member removed, nearby; ask the team |
| `nearby` `refusals` `join:used-up`, `join:said-no`, `join:no-tap` (from 2026-12-04) | A join on Let someone in stopped before the grant: the pass had let in all it may, the inviter tapped No, or no tap came in time | Not a fault. A newcomer never let in writes no record: the inviter's is the one that says why. `granted` 0 with `copyNo` `versions`: the two apps differ |
| `nearby` `refusals` `pass-expired` | This phone turned away someone let in offline whose 90 days from being let in ran out, or, let in by an older app, whose inviter's pass ran out (decision 240 as amended, 2026-11-24) | They reach the internet once, where an ordinary invite lets the same id in if the pass no longer does |
| "A guide or its pictures never reach a teammate offline": `nearby` `docsKept`, `docsMissing`, `libTheirs` against `libGot` (sessions, `openTotals`) | `docsMissing`: the teammate lacked those documents too, or could not answer; `docsCapped`: the rest waits for the next session; `libGot` under `libTheirs`: library files offered that did not arrive; `docsRefused`: a document that did not check, a fault; `docsUnreadable` (and a copy's `copyDocsUnreadable`): documents that came whole in a format this build cannot read, skipped until the app updates, so the phone needs a newer app to use them, not a fault | No fields at all: the session asked for no documents (it lacked none, or the teammate's build serves none), or one phone's build has no `library-files`; `fileFails`, `noRoom`, `newerApp` |
| "Joined offline and has less than the person who let them in", "let in but cannot work": `nearby` session records with `mode` `join`, one on each phone (`role` `r` the inviter, `i` the newcomer; the `nearby sessions` line's copies, or `npm run diag -- timeline <install>`) | `granted` 0: not let in (`refusal`, `bye`); `copyWhole` 0 with `copyNo`: why the copy stopped (`not-filled`: the inviter's own download never finished; `versions`: other app versions; `moved`: the teammate's checkpoint moved while the copy was taken, or its rows and state came from two checkpoints, and another teammate finishes it; none: the link dropped, `end`); `copyWhole` 1 with `copyDocsCut` 1: whole, and the link went during the names or documents after, which the next teammate gives; `exchanged` 0 beside a whole copy: the work newer than the copy and the files come from the next teammate met, or online, and the record says why they did not follow: `exchangeOlder` (the other phone's app is older), `exchangeNoPieces` (the newcomer's own language did not open; an `expected` "join: own language" says why when it threw, and if this is common the decision of 2026-11-24 on the join's link is reversed) or `exchangeLeft` (the person left the screen) | The inviter's record says `copyParts`, `copyNos` and `copyNo` too. The newcomer's record waits in its queue until its person is set and it is online, so it can arrive days later; a quiet room's session that moved a copy writes its own record (review of 2026-11-24, item 14) |
| `nearby` sessions ended `failed` with an `error` like `copy:Error:sqlite13` (from 2026-12-23) | This phone's own fault, not the teammate's: at which step (`copy`, `events`, `files`, `link`), the error's class and its code. `copy:` with `granted` 1 is a new person whose phone could not keep the starting copy, whoever gives it | `sqlite13` is a full disk (`freeDiskMb`); `copy:CopyNotKept` is a member's phone refusing a copy over the server's data. Before, the class alone: `Error` |
| A team's nearby sync as a whole, not one person | `npm run diag -- nearby <org>`: each language's phones together, quiet and Share nearby apart (runs, minutes on and off the air, how often anyone met, waits to meet, refusals, delivery) | Counts only: no record says who met whom |
| A test of Share nearby with several phones | `npm run diag -- room-test <org> <from> <to>` (UTC): what each phone got and gave, the longest it went with nothing arriving, and how often it was told `busy` (docs/nearby-stability-plan.md) | `npm run fleet:room` gives the same measures for simulated rooms |
| `diag -- jobs` shows a stale job | A cron, the GitHub projection job or a Worker stopped | The job's last error class; GitHub Actions or Cloudflare logs for that window |
| A job "did only part of its work in its last N runs" (`partial_streak`, from 2026-12-04) | Partial run after run: nothing finished since its last whole run | The job's `last_error_class`, its counts (`totals`); `fold_canary` `no_snapshot` means no language had a snapshot to compare |

## Changing what is recorded

Add a field to `DIAG_SCHEMA` (or, for Share nearby, `NEARBY_DIAG_SCHEMA` in
`packages/sync/src/nearbyDiag.ts`, which the web never carries) and to the
JSON in `diag.schema()` in a new migration (never edit a shipped one); `scripts/diagSchema.test.ts` fails
until both agree, and `scripts/playDeclarations.test.ts` until the facts
block in `docs/play-store-declarations.md` lists it. A new field must be a measurement or a code-written tag,
never something a person typed or said. Add a signal and a test in
`server/diagSignals.ts` if the field answers a question. Anything that
would identify a person, or record content, is a new decision
(`docs/decisions/`), not a field.
