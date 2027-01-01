# Field diagnostics

Kind: reference

When a translator somewhere without reliable signal says "downloading is
really slow", support should be able to answer from records instead of from
a phone call: which phone, which build, how long it spent on the network and
how long working on the phone, whether a snapshot existed, how many files
failed and why. This is how the app collects that without collecting the
people or their work. The decision behind it is `decisions.md` 39.

## What a phone records

Small, content-free records (`packages/sync/src/diagnostics.ts`), each one
of these kinds, each with a fixed list of fields (`DIAG_SCHEMA`):

| Kind | When | Fields |
| --- | --- | --- |
| `sync` | A sync that moved events, took over 2 s, ended a spell offline, or changed outcome. A repeated offline or refused outcome at most once an hour. | total ms; network ms for push and pull; phone ms (fold and write); pushed, rejected (and by reason: not a member, not allowed, language not listed, invalid, other; clock-ahead refusals are counted apart, as they are stamped again rather than rejected), requeued, pulled; pages; outbox size; how long it was offline; outcome (`ok`, `offline`, `unrenewed`: the sign-in could not be renewed, `refused`, `too_old`, `error`); on an error its class, its SQLSTATE or PostgREST code or `http<status>`, and the phase (push, pull, snapshot, checkpoint, load, store). From 2026-12-04 (an audit of what went unrecorded): a failed step filling in a big language's passages or writing a checkpoint is an `error` record of its own, phase `fill` or `checkpoint`, and carrying teammates' nearby work phase `deliver`; a phone's database error says `sqlite<n>`; the hourly throttle is per outcome, phase and code, and `repeats` counts the records it left out since the last; a sync that stopped says what it pushed, rejected and pulled before it stopped; a refusal says its phase; network ms are the time calls to the server were out, pieces in parallel counted once and the phone's own writing left out, the relay counted as push; `offlineMs` goes on across app sessions; time the app was off the screen (a hidden browser tab, an app in the background, which the system may slow or freeze for minutes) is left out of `ms` and its parts, the app's own work first, then pull, then push, and given as `awayMs` (LAN-322) |
| `load` | A language's (or the org's) log is folded | ms, split into reading the store and folding; events folded; whether from a checkpoint (`none`, `ok`, `old_reducer`); why it ran (`open`, `rejected`, `requeue`, `redaction`, `snapshot`, `membership`, `other`); `staleCheckpointSeq` when an update dropped the checkpoint (decision 110) |
| `checkpoint` | The phone rolls its confirmed prefix into a checkpoint and prunes | ms, size in KB, seq, events pruned, fast or slow path |
| `open` | A stream is opened, until its first full pull | ms, syncs, events pulled, snapshot and load ms, whether it started cold; from 2026-12-04 an open the app was closed during goes on in the next session, still cold if it began so, and says the app `sessions` it took, its `ms` the sessions' own time on it (never the hours the app was closed), its syncs those of the last session. The ms holds the time the phone waited with no connection: the `sync` record of the same moment gives that wait (`offlineMs`), and the ops dashboard takes it off a first download's time (`diag.open_wait_ms`) |
| `snapshot` | A server snapshot is fetched | fetch ms, pieces, pieces resumed after a dropped link, bytes, seq; `none` when there was none to use; why (`cold`, `redaction`, `reducer`). From 2026-12-04: `ok` is written once the snapshot is saved, with `writeMs`; `stale` only when the server's newest is older than the phone needs (asked of its head first, so the phone downloads none it cannot use), once for each; `cut_short` when a download stopped part-way, with `savedChunks`, which resume (at most once an hour, `repeats` the rest); `moved` when the server made a newer snapshot part-way and the pieces saved were thrown away, once a snapshot; the organization's stream and a person's never have a snapshot, so they write no `none` |
| `fill` | A big language's first download by fill (decisions.md 147) | `start` when the Map opens: ms to the Map, head size in KB, passages and rows to fill, why (`cold`, `redaction`, `reducer`); `done` when every passage's rows are here: ms since the start, across sessions; `fallback` when the phone downloads the whole snapshot instead, with the reason (`no_rpc`, `no_cut`, `no_lines`, `old_lines`, `error`); `restart` when the cut it filled from went away (`cut_gone`) |
| `transfer` | Blob uploads or downloads, tallied per minute or 50 files, per source | files, bytes, ms, slowest (from the build after 2026-12-17, ms and slowest leave out the time the app was in the background or its tab hidden, when the system may stop it: LAN-439); download split into network and verifying on the phone (and, before 2026-12-11, asking for its link, `signMs`, which a `stream` still has; from 2026-12-15 an iPhone's `stream` is the whole file, fetched in one request with its bytes, network and verifying times and no link, LAN-323); failures by cause (link, sign-in refused 401/403, not found 404, too large 413, bad digest 422, other 4xx, 5xx, hash, gone from the device, disk, other, and from 2026-12-04 `failUnrenewed`, the sign-in could not be renewed so the request never went out, which was counted as a dropped link; a link OkHttp or iOS cut mid-answer is a dropped link); source (`lang`, `guide`, `handover`, `stream`, `source`, `help`, `study`) |
| `device` | Each delivery | free and total disk (not on the web), audio cache size (from 2026-12-11 left out of a delivery in the first seconds after a phone starts, before its files' sizes are read), files still wanted; files lost behind the app's back and unsent recordings among them (decision 92); takes mid-save and recoveries that failed; uploads waiting and the oldest unsent recording's age; the oldest wanted download's age; streams, events and database size held; diagnostics queued, and dropped past the 3000 bound |
| `error` | A fault reaches `reportError` (`apps/mobile/src/diagnostics/report.ts`) | error class, where, the id shown to the person, fatal or not, a fixed code (a recorder's `nospace`, a SQLSTATE), stack frames. From 2026-12-04 (an audit of what went unrecorded): a promise nobody caught is `unhandled promise` in a release build too (React Native turns Hermes's tracker on only in development); the same error reported twice (a language's open that failed, then the app's error boundary) is one record, and the boundary shows its id; PostgREST's plain answer is named `PostgrestError`; with no code of its own an error says `http<status>`, `unrenewed` or `offline` (`apps/mobile/src/diagnostics/errorCode.ts`); new wheres `open language`, `open organization stream`, `recording recovery`, `files: ledger open`, `update emergency launch` (code `emergency_launch`, once a run), `lock: remember password` (was `remember password`), `lock: new address`, `lock: signed in`, `lock: hand-over done`, `lock: session gone` |
| `expected` | A failure already shown to the person (`noteExpected`), tallied per hour | where, error class, code; how many. For a file that would not come, the code is its cause as `transfer` counts it, or, for one no cause places, the short class name of the native exception the platform's error names (`IOException`), else the error's own code (`transferFailureCode`, LAN-220). From 2026-12-04 a tally of the sync client's (`sync request` with no answer, `passage lines`, `storage reclaim`, from 2026-12-15 `kept sweep`: the background deletion of a language's old kept rows, LAN-385, and from 2026-12-16 `download` with the class `NoRoomError`: a recording the phone had no room for, not fetched, at each try of its backoff) is kept per language and filed under it. From 2026-12-04 (an audit of what went unrecorded) a player that could not load says why as its code (`aborted`, `network`, `decode`, `unsupported`, `native`, `other`, `apps/mobile/src/audio/playerErrorModel.ts`) under `… load` (`clip player`, `simple clip`, `audio clip`, `review clip`, `source player`, `live parts: box`), and a browser that would not play before a tap `refused` under `… refused`; a stream's failure says its transfer cause (`transferFailureCode`); a recorder another app or a call took over is `recorder:<stage>` `interrupted`, not a fault; a draft, kept form, guide draft or Bible that could not be written for want of space is `nospace`, and any other cause is reported once for that draft and then noted as `write`; `reports: load` (`offline`, `http<status>`), `reports: language setting`, `move offer` and `move accept` (the server's reason), `study audio: load` and `: play` (`web` or `kept`), `library upload` (`offline`, `rate_limited` or the PostgREST code), `org export: list`, `: start` and `: link` (`http<status>`, `no_server`, `signed_out`), and a reference or source reader's failure once, under the caller's label (`offline` or the Bible's kind); `update check` and `update download` (a transfer cause), once a check; the Inbox badge's `open report count` and `pending request count`, read again every 15 seconds while one fails, from 2026-12-10 count a failure that never reached the server (`offline`, `unrenewed`) once until a read answers or the server refuses one (`retriedRead`), so before then one phone without a connection counted about four an hour; `diagnostics delivery` (the delivery that failed, sent with the next that succeeds); `secure storage: unreadable` (`unreadable`, once a key); `files: ledger work`; `membership change requeue`; `hand-overs`; `hand-over upload refused`; `flow blocked: no edge` and `flow blocked: gate` with the move as `<from>/<to>`; Share nearby's relay answering a body it cannot read is `bad_body` |
| `audio` | Recording and playback, tallied per hour per language | takes and their total length, takes too short to keep, microphone refused, start, stop, save and compression failures, WAV kept, interruptions; plays, playback failures, taps on audio not yet on the phone, stream failures; plays that reached sound, how long they waited for it added up, and the longest wait (decision 182, amended 2026-11-04); plays streamed from the server and their waits; the longest wait in parts: getting the server's link (on an iPhone from 2026-12-15, the whole file, LAN-323), the even-loudness copy, the player loading the file, the longest time the app's own work held the page, and whether it streamed (`apps/mobile/src/audio/playWait.ts`, LAN-323). From 2026-12-04 every player counts its plays and waits: the source reader and a passage's source audio, the review chips, study and key-word audio, another person's voice in live parts; a browser that would not play before a tap is not a `playFail`, and an interruption is counted as one, not as the step that failed |
| `nearby` | Share nearby, on Android (docs/nearby-sync-plan.md sections 9 and 11). Its fields live in the nearby entry (`NEARBY_DIAG_SCHEMA`, `packages/sync/src/nearbyDiag.ts`) so the web carries none, and a recorder takes the kind with `Diagnostics.allow` | `event` says which: `room` when a room stops (why: `asked`, `idle`, `wait`, `no-key`, with a disguised phone's run limit and "Up to date" stops read as `asked`; ms it ran and ms to its first "Up to date", each at most ten minutes; teammates' phones heard and how many echoed, bare adverts heard alone (an iPhone's, one per salt, which "heard" leaves out; 2026-11-19), taps offered and taken, the most salts of this form no key matched at once, Bluetooth connections that would not open with the last module code, strangers' openings that never checked, teammates turned away while busy, openings with no answer, sessions and how many finished; whether the radio can advertise, use Wi-Fi Direct and host a hotspot; from phase 10 its `mode`, `screen` for Share nearby or `open` for sharing while LangQuest is open (docs/nearby-sync-plan.md 15.6), and for `open` the minutes it ran, `openMin`, and of them the minutes spent scanning, `scanMin`, at most a day each, uncapped by the ten minutes since only a phone with no cover runs that way, decision 235 as amended; a quiet room stopped because a cover went on records nothing; from 2026-11-24, `greets`, sessions Share nearby began only to note a teammate's day again, `maxMeetMs`, the longest wait from first hearing a teammate to the first session this phone began with it, `stop` `rest` for the quiet mode stopping to rest, and for `open` `pauseMin`, the minutes its radios were off at "Up to date", and the sums of its finished sessions, `events`, `sent`, `files`, `served`, `fileFails`, `fallbacks`, `viaDirect` (over Wi-Fi Direct) and `syncMin`, since while open a session that finished writes no record of its own, so weeks offline do not fill the queue); `session` when one of this phone's sessions ends (role, how it ended with its `bye` reason, the module's code, or a store fault's class; the link that moved the work after how many fallbacks; events and files in and out, refused, over budget, failed files; flags for no room, backups cut, older work from the server, a clock off by over five minutes, a newer app needed; from 2026-11-24 the room's `mode`, and when this phone turned a phone away as `identity` a `refusal`: `window` (its certificate and the day met past the quiet mode's two weeks), `revoked`, `org`, `expired`, `pass-expired` (a newcomer's join pass, or the 90 days from their invite link, ran out) or `other`; from 2026-11-24 too, when the session asked a teammate for library documents its language uses, `docsKept`, `docsRefused` (a text that did not check), `docsMissing` (the teammate could not give it) and `docsCapped` (0 or 1, it stopped at its cap), and with `library-files` on both sides `libHeld` (library files it said it holds), `libTheirs` (of the teammate's, how many it could use), `libGot` and `libServed`, while `files` and `served` count only the language's recordings; neither set is there when the session asked for no documents or exchanged no library files, and a room while LangQuest is open sums the documents and the library files got and served of its finished sessions, never what a phone holds; also from 2026-11-24, a join on Let someone in writes a `session` record on both phones with `mode` `join` (the inviter's `role` `r`, the newcomer's `i`), `granted` (0 or 1) and `exchanged` (1 when the ordinary steps ran on the join's link after a whole copy, docs/decisions/2026-11-24-the-join-link-runs-the-ordinary-exchange.md) or, when they did not, why, as one count of `exchangeOlder` (the other phone's app is older), `exchangeNoPieces` (the newcomer's own language did not open for them, or came short) and `exchangeLeft` (the newcomer's person left first), each said only after a whole copy, the last two by the newcomer alone and `exchangeOlder` by the inviter only once the newcomer ended a copy it gave whole, and any session that moved a starting copy says what of it: on the phone that took it `copyWhole` (0 or 1), `copyFilled` (passages filled), `copyDocsKept`, `copyDocsMissing` and `copyDocsRefused`, from 2026-11-24 (review items 3 and 28) also `copyDocsCut` (0 or 1: the copy was whole once its passages were filled, and the link went during the names or documents after, which the next teammate gives) and `copyDocsUnreadable` (documents that came whole, hashing to their names, in a format this build cannot read, skipped and remembered until the app updates, never refused), on the phone that gave it `copyParts` and `copyNos` (asks it answered no), and on either `copyNo`, the word for why a teammate gave no more (`versions`, `not-filled`, `not-allowed`, `not-here`, `malformed`, and from 2026-11-24 `moved`: its checkpoint moved while this phone took its copy, or its rows and state came from two checkpoints, so another teammate finishes it); a member's documents say `docsUnreadable` likewise, which a quiet room sums; a room while LangQuest is open writes such a session's own record even when it finished, rather than adding it to its sums, and the newcomer's record waits in the queue until its person is set and the phone is online); `find` when Find fails natively (the module's code); `blocked` when the screen cannot run (the phone's reason, no certificate, a radio off, permissions refused or approximate); `deliver` when a sync delivered teammates' signed work to the server (docs/nearby-sync-plan.md section 6: ms, events sent, events the server took as new, refused here, of them stamped too far ahead and a revoked key's later work or past its cap, batches the relay did not try and batches it answered, and the class of what stopped it early, `later` for not yet); `wait`, from 2026-11-25, `mode` `open`, when sharing while LangQuest is open was wanted, the app in front and no screen owning the radios, yet no room ran for a minute or more (the app's `openWaitModel`, written as the wait ends: `waitMs`, uncapped since the mode never runs under a cover; how long each gate input held it, `heldFeatureMs`, `heldSwitchMs`, `heldAllowMs`, `heldRadiosMs`, `heldOfferedMs`, `heldAudioMs`, `heldRestMs`, `heldReadyMs`, and `startingMs`, the gate open with no room yet; the rests that began, `restPieces`, `restStart`, `restRadio`, `restUnwelcome`, `restStopped`; and `why`, `no-key` or `no-certificate`, when the room's pieces were missing; a locked screen, the app lock (time behind it would say the person uses it), Share nearby, online and a cover are no wait, and a wait a cover ended records nothing); also from 2026-11-25, a session that stopped asking for files at its limit of about 100 MB while LangQuest is open says `filesCapped` 1, and a quiet room sums them (docs/decisions/2026-11-25-text-goes-whole-and-recordings-go-by-want.md); from 2026-11-30, a `room` record from a phone that can read its battery (`expo-battery`) says `batteryStart` and `batteryEnd`, the whole percent as the run started and stopped, and `plugged` (`yes` when it was on power at either), and on battery at both `batteryUsed`, the percent it fell, and `batterySec`, the seconds it ran, so their sums over many runs say percent an hour (docs/decisions/2026-11-30-share-nearby-records-the-battery.md); from 2026-12-04 (decision 235 as amended, an audit of what went unrecorded), `blocked` `why` `limited` (no certificate, and the Worker answered the ask for one 429), and the screen's `blocked` also when the room's pieces turned out missing as it started; `find` says its `mode`, and while LangQuest is open is written at most once an hour for each code in a language, the room it stopped carrying the code; a room whose start failed says `stop` `failed` with the module's code, where it said `asked` with none; `pipeFails` also counts connections to this phone that went before their opening checked, other than a stranger's silence and busy, with their code; a session says `upCode`, the module's code of the last attempt at Wi-Fi Direct, a hotspot or awdl that would not come up, so a session that fell back to Bluetooth says why, and a room while LangQuest is open keeps its finished sessions' last; a session's `farAhead` counts only the authors this session took work from stamped far ahead (before, the phone's running list, which every later session repeated and summaries multiplied); a room while LangQuest is open also sums its finished sessions' `refused`, `overBudget`, `keyRefused`, `farAhead`, `noRoom`, `clockOff`, `older` and `cutBackups`, so a full phone or a teammate's wrong clock shows in that mode too; a join says `granted` 0 when it ended before Hello, `copyNo` `versions` when the two apps' versions differ, and when this phone stopped it before the grant a `refusal`: `used-up` (the inviter's pass had let in all it may), `said-no` (the inviter tapped No) or `no-tap` (no tap came in time), `stopped` with none being a person who left; and a newcomer never let in writes no record, having no organization to file it under nor a person to send it, so the inviter's record is the one that says why. Never a tag, salt, key, install key, profile or device id, name, summary or file, so nothing says who was met or what moved; not whether the phone wears a disguise, nor its "Hold teammates' recordings" row. Share nearby's failures already shown to the person are `expected` tallies (`nearby: ready to carry`, `nearby: history`, `nearby_attest`); from 2026-12-04 `nearby certificate` gives each cause its own code (`http503`, `answer`, `chain`, `pass`, `revocations`), `carried apk: keep file` the module's code, `give app: start` its word (`wifi-off`, `permission`, `blocked`; never the permission a phone that wears a cover has not allowed, which would mark it) and `give app: ended` `phone` when the phone stopped the group by itself; from 2026-12-08 (docs/decisions/2026-12-08-share-nearby-is-one-switch.md) a room's `mode` is `open` for the one switch and `run` for a share a person tapped for on one of Share nearby's cards (`screen` stays a covered phone's page): a `run` room says `card`, the card whose button began it (`recordings`, `keep` or `all`), and `aim`, `one` teammate or `all` here; an `open` room says how many cards it showed, `cardsRecordings`, `cardsKeep` (a teammate's Keep sharing, or everyone's), `cardsConnect` and `cardsSettings` (an iPhone sent to its Local Network setting), and `awakeWorkMin`, the minutes it kept the screen on for a card; an iPhone's room says `localNet`, its Local Network answer (`granted`, `denied`, `unknown`); a session that ended with recordings no Wi-Fi link could carry says about how many each way, `waitingMine` and `waitingTheirs`, and `tap`, whose tap would bring a link up (`here`, `there`, `either`, `none`), a session whose limit on files was set by the battery says its tier, `limit` (`mid` below half, `low` below a fifth, recordings alone), and `hostedForRun` 1 when this phone made a hotspot under the switch for a partner whose person tapped. From 2026-12-23 a session says where its time went, `linkUpMs` (bringing up the link that moves files, every attempt), `docsMs` (documents), `filesMs` (files) and `ownMs` (this phone's own work, such as reading its library, which falls inside the others and between them, so the four are no sum of `ms`; a join leaves it out, since it would hold how long a person took to tap), and how much crossed the radio, `filesInKb` and `filesOutKb` for files and `textInKb` and `textOutKb` for everything else; a room while LangQuest is open sums them. The counts of cards, limits and battery are what the starting guesses (the battery tiers, a card's ten minutes, the hotspot's fifteen) are tuned from |
| `backup` | A backup saved, a kept folder updated, or a restore, on a phone (`docs/backups.md`). Its fields live in the backup entry (`BACKUP_DIAG_SCHEMA`, `packages/sync/src/backupDiag.ts`) so the web carries none, and a recorder takes the kind with `Diagnostics.allow` | `event` (`save`, `folder`, `restore`) and `outcome` (`ok`, `nothing`, `wrong-password`, `no-key`, `not-a-backup`, `newer`, `unfinished`, `damaged`, `someone-else`, `no-room`, `phone-full`, `gone`, `other-backup`, `restore-first`, `key-gone`, `cancelled`, `failed`), with an error's class; ms, and `kdfMs` the password's key derivation took; for a save `bytes`, `parts`, `pieces`, `recordings`, `changes`, `people`; for a folder `wrote`, `kept`, `removed`; from 2026-12-22, for both, `unsigned`, how many of its changes it holds that only their author can deliver through the web app, and with any, how the `signing` went (`ok`, `no-key`, `no-certificate`, as where nearby is off, or `failed` with the error's class); for a restore `parts`, `own`, `teammates`, `rejected`, `already`, `waiting`, `refused`, `files`, `filesAlready`, `damaged`. Never a name, password, key, backup id or file |
| `auth` | Signing in and staying in | what was tried (`sign_in`, `sign_up`, `code`, `v2`, `redeem`, `join`, `renew`, `ended`, `courier`, `outbox`, `route`, `delete`, `org_list`, `first_contact`), how it ended, an Auth error code, SQLSTATE or our own code; ms, HTTP status, attempt, ages; for a hand-over, how much another person's sign-in left to send (from 2026-12-04 `eventsLeft` across all their streams, and `eventsRefused`, the events the server refused), never who; a sign-in from the phone's lock (decisions.md 168) is `sign_in` with action `lock_pattern` or `lock_password`, and from 2026-12-04 the sign-in after a password reset `sign_in` with action `reset`; from 2026-11-25, `first_contact` is a person let in offline reaching the server (docs/nearby-sync-plan.md 14.1, 6): `ok` with action `session` when the join route's session was saved and `certificate` when the certificate route answered, or a refusal, `expired`, `used`, `not_found`, `retired` or else `refused`, with the route's word as the code (`needs_code`: the account's key sign-in is over, so a helper's code signs them in), with the call's ms and the turn since the app started as `attempt`; tries that found no connection or a busy server record nothing |

Every delivery also sends the phone's context: install id, OS and version,
model (Android), the store build installed (`appVersion`: the store's
version and the build number, `2026.1030.1319 (48)`, since 2026-11-03),
runtime version, EAS update id and channel (`development` for a development
build, since 2026-12-22), whether the embedded bundle is running, reducer and
protocol versions. Feedback carries the same.

**The update a record was made on:** each record also names the EAS update
the app ran when it made it (`updateId`, none on the web), and the server
files the record under that update, else under the delivery's. A record can
wait on the phone past a restart into another update: a fatal error goes
out on the next launch, which may run a newer update or a rolled-back one.
Before 2026-12-17 every record took the update of the delivery that sent
it, so crashes and installs by update could name the next update (LAN-425,
migration `20261217160100_diag_record_update.sql`).

**Sign-in records on the ops dashboard:** the database gives each `auth`
record one class (`diag.sign_in_class`, migration
`20261119192147_sign_in_trouble.sql`), and the chart, its table, the records
behind a point and the line on the Overview all read that one rule
(`docs/decisions/2026-11-19-sign-in-trouble-is-one-rule.md`). A step that
went as designed (`ok`, `done`, `keep`, `home`, `needs_name`, `no_org`) is
counted nowhere. "Sign-in steps refused or with no connection" counts what
is no fault of the server or the app: `offline`, `unreachable`, `retry`,
`org_unknown`, an entry the server refused (`refused` on `sign_in`,
`sign_up`, `code`, `v2`) and an invite that cannot be used (`expired`,
`used`, `not_found`, `retired`). "Sign-in trouble" counts all the rest, and
each kind of it in the week is a line. An outcome the rule does not name is
trouble, so add a new one to the rule or to `TROUBLE_OUTCOMES` in
`scripts/diagSchema.test.ts`, which fails until it is in one.

Every report line about a phone names its build the way support asks it
(`buildLabel`, `server/diagSignals.ts`): `build 48 (2026.1030.1319) · OTA
update 01a1827 (production)`, or `no OTA update` when it runs the store
build's own code. The update is cut to the seven characters the app shows
under Sync, Details, so it matches what a person reads out. A phone from
before the store build was sent shows `build ? (runtime fede04f0)`: its
runtime names the store builds it can be, and only EAS's build list says
which.

**Web builds:** a browser has no expo-updates, so a record's
`runtimeVersion` is the commit the web build was made from (its
`/version.json`) and its `channel` is `web`. Web stack frames are from a
minified bundle; the source maps are written to `apps/mobile/dist-sourcemaps/`
and never served, so rebuild that commit with `npm run export:web` to read
one. A frame in `lasting-….js` is a library's, and one in `index-….js` is
usually the app's; each has its own map.

**Never recorded:** audio or blob bytes, event payloads, anything typed
(titles, notes, comments, transcripts), names, emails, phone numbers, invite
codes, tokens, IP addresses, location, screenshots, file names or hashes,
and on a shared phone the other person's id. Share nearby records nothing
about the teammate's phone it met (no tag, salt, key, install key, profile
or device id), and nothing that would mark a phone as wearing a disguise. Error messages are not
recorded, because they can quote what someone typed; only the class name
and the stack frames, with the message line removed and file paths cut to
file names. A failed file's class name may be read from its message, where
a native exception's name starts it or follows a space; nothing else is.

This is enforced as an allowlist, twice: `sanitizeDiag` on the phone before
a record is written, and `diag.clean` on the server before it is stored.
Tag values are either from a fixed set or short code-like tokens. A field
added on one side only fails `scripts/diagSchema.test.ts`.

## Who a record is about

Records are keyed by the **install id**, which is the event envelope's
`deviceId`: random, one per install, already on every event the phone has
pushed. The server also stores the **profile id** of the account that
delivered the records (from the session, never from the phone). No name or
email is stored with diagnostics. Support finds "a translator in this
language" through membership (`diag.members`), which lists profile ids and
roles only.

That is pseudonymous, not anonymous: we can link a record to an account, so
under GDPR-style rules it is still personal data. What keeps it proportionate:

- only operational measurements, no content (above);
- a record may name an org only if the delivering account belongs to it;
- kept 90 days after arrival (`diag.prune`, run on every ingest), installs
  forgotten after 180 days without a delivery; what the ops dashboard keeps
  longer is totals by day (`diag.daily`, decisions.md 254): counts and levels
  for the whole fleet, by platform, job, error kind or route, never by
  install or person; its counts every 10 minutes keep two small tables for
  each install (`diag.install_updates`, 90 days, and `diag.install_device`,
  7 days, docs/decisions/2026-11-17-ops-phone-counts-every-10-minutes.md), which go with the install and lose what a
  deleted account's records said;
- readable only by the `diag_reader` role and the database owner, never by
  the app's API roles;
- the person can turn it off on Me › This device › Send diagnostics
  (`setDiagnosticsEnabled(false)` in `apps/mobile/src/diagnostics/diagnostics.ts`),
  which stops recording and sending and deletes what is waiting. The choice
  is kept on the phone (`diag:off`) and survives a restart.

The privacy policy (`https://next.langquest.org/privacy`, from
`apps/mobile/public/privacy.html`; decisions.md 46) describes this: what
is sent, that it can be turned off, and the 90 and 180 day retention. Change
it with any change to what is recorded or how long it is kept.

### Who hit it: a person, our own accounts, or a store's robot

Not every record or failed job is a person in the field. Before a
diagnosis says "a person", "one translator" or "someone cannot", find the
account and the phone, and rule these out (LAN-354, 2026-12-01: nine refused
reset emails read as "one person has no way back" were Google Play's robot):

- **Our own accounts.** `ops.watch_ignored` lists the store review account
  and Claude's production test account. A record delivered by one of them,
  or a job run that matches one of their phones in time, is not a person.
- **Google Play's pre-launch robot.** On every new Android build, Play signs
  in as the store review account on a few test phones and taps every
  button for about 10 minutes. In `diag.installs` that is a new install of
  the review account's profile per build, on `sdk_gphone64_arm64` emulators
  and `OnePlus8Pro` phones, first seen within an hour or two of the build.
  It asks for reset links, sends invites to addresses it makes up and opens
  every screen; since PR 803 the server sends it no email
  (`docs/decisions/2026-12-01-no-email-for-the-store-review-account.md`).
- **The team's own phones and builds.** Development builds and other
  channels than `production` (`diag.installs.context`) are a developer. Before
  2026-12-22 a development build made on a developer's machine sent no channel,
  so older records of one can read as a phone in the field.

A server job run that acts for one account names it in
`diag.job_runs.profile_id`: the reset, invite and code emails (since
2026-12-01, `docs/decisions/2026-12-01-job-runs-name-the-account.md`).
`diag.jobs`, which the watch and the ops dashboard read, leaves out the runs
of the accounts in `ops.watch_ignored`. Other runs hold no account and no
install: compare a run's time with the installs active then (the review
account's installs from `first_seen` to `last_seen` plus a few minutes, for
example). Say what you matched, and say "a person" only when no own account,
robot or developer explains every run.

The ops dashboard's Phones and browsers part leaves out the same accounts'
phones (LAN-555, since 2026-12-19): its tables and lines
(`diag.ops_clients`), the `clients` totals of its charts and the lost files
and recordings (`diag.daily_compute`), and the records behind a tapped point
(`diag.detail_filters`) read no record of an account in `ops.watch_ignored`,
and no install whose last account is one. Their records stay in
`diag.records`. The fleet's numbers (updates, first downloads) still count
them.

## Delivery

- Records wait in their own SQLite file (`langquest-diagnostics.db`), so a
  diagnostics write never holds a lock an event commit needs. At most 3000
  are kept; past that the oldest go first and errors go last.
- They are sent once the phone's own work has had its turn: after a
  language sync that reached the server, left the outbox empty and has no
  upload that has not yet been tried (an upload that keeps failing does not
  hold them: it is exactly what support needs to hear about), after a
  refused or "app too old" sync (such a phone never empties its outbox),
  when the organization stream settles, and on sign-in, so a
  phone that never opens a language still reports. At most one attempt
  every 10 minutes, 3 batches of 100.
- A batch is deleted on the phone only after the server accepted it; the
  server ignores ids it already has, so a resend is harmless.
- Recording never throws and never blocks the caller.
- A tally (`transfer`, `audio`, `expected`) closes at its window's end, on
  a timer, and from 2026-12-04 when the app goes to the background
  (`pagehide` on the web), so a phone the system kills keeps what it
  counted. Its record's time is when its window opened. Before, a tally
  closed only when a later sample came, and was stamped then. A record the
  store refused counts in `diagDropped`.

## The server

`supabase/migrations/20260929180000_field_diagnostics.sql`:

- schema `diag`, not exposed by PostgREST (`supabase/config.toml` `[api]
  schemas`; the hosted project's "exposed schemas" must not include it);
- `diag.installs` (latest context per install) and `diag.records`;
- `public.diag_ingest(context, records)`: the one way in. Signed-in callers
  only, at most 200 records a call, 8 KB a record, 5000 records per install
  per day and 20000 per person per day, across installs;
- report functions for `diag_reader`: `diag.find`, `diag.language_health`
  (with when the language was last projected), `diag.members`,
  `diag.summary` (a language: the installs that recorded something about it,
  and every member's install that recorded anything, so a phone stuck on the
  organization stream is there too), `diag.org_summary` (every member's
  installs, and members never heard from), `diag.person` (one account's
  installs, for someone in no organization yet), `diag.timeline`,
  `diag.error`, `diag.rpc_stats` (server-side timings of the RPCs phones and
  jobs call, all orgs, from `pg_stat_statements`).

From 2026-12-04 (`supabase/migrations/20261204100000_diag_reports_read_right.sql`,
docs/decisions/2026-12-04-diag-reports-judge-what-people-wait-on.md), the
reports read the records the way the watch for user issues and the ops
dashboard do. A sync's timings come from the syncs that reached the server,
and `phoneBound` and `linkBound` count syncs one by one. A fold is counted
in a window with no open, and an open says whether it was a first download
and how long it waited with no connection. Errors count crashes apart and
name the update each began on. Audio's longest wait keeps its parts
together. `diag.org_summary` adds `quiet`, members heard from before but not
in the window. `diag.our_accounts()` gives the profile ids of our own
accounts, ids only, so a report can mark them. `diag.rpc_stats` also times
the RPCs a big language's first download and the projection pass call.

The second pass (decision 112) is
`supabase/migrations/20261016000000_diag_gaps.sql` (the new kinds and
reports) and `20261016010000_diag_jobs.sql`, the server's own jobs:

- `diag.job_runs`, one row per run of a server job: its outcome (`ok`,
  `partial`, `error`), ms, counts, an error's class or code (never its
  message) and, where it is about one, the organization and stream. Written
  only through `public.diag_job_ingest`, which only the service role may
  call (`server/jobRuns.ts`; writing never fails or slows the job). Kept 90
  days, like records.
- Writers: the projection pass (`projection`, every 5 minutes in the job
  container behind the app's Worker, decisions.md 141; every minute on
  a local stack's Edge Function; `projection_large` is retired; its numbers
  include `maxPeakRssMb` and `maxHeapLimitMb` (named `max…` so the totals keep
  the largest, not a sum), and a run stopped early by a deploy says `sigterm`
  and exits 75; a run without a failure
  names the language that raised its peak memory; it also samples what
  arrived since its last run, since `public.events` has no index on
  `received_at`: `newEvents`, `arrivalsSampled`, the upload delay
  `maxUploadDelayP50Ms`, `maxUploadDelayP95Ms` and `maxUploadDelayMs`
  (`received_at` against the HLC's wall clock), and `futureStamped` and
  `futureStampedInstalls`, events stamped over 5 minutes ahead of the
  server's clock, `server/arrivals.ts`), the nightly fold canary
  (`fold_canary`: three random languages, the largest on Sundays, folded
  afresh and compared with their stored snapshot and passage lines;
  `languages`, `events`, `mismatched`, and the database's sizes from
  `ops_sizes()`, `dbBytes`, `eventsBytes`, `eventsRows`, `snapshotsBytes`;
  `mismatch` names the first language that differs, `server/foldCanary.ts`),
  the nightly R2 check (`blob_reconcile`: `streams`, `objects`, `missing`,
  recordings the server once confirmed and R2 lacks once the run has repaired
  what it can, `restored`, recordings R2 had lost that the run brought back
  from Backblaze, not counted as missing, `marked`, missing ones Backblaze
  does not have either, which the run told phones are gone, `not_asked`,
  missing ones Backblaze gave no answer for, which the next run asks for
  again, `orphaned`, files R2 had that the log did not, `repaired`, files the
  run copied to the file type the log names, `unreadable`, copies that still
  failed after two more tries, `server/reconcileJob.ts`), the second copy of
  the recordings at Backblaze (`second_copy`, every six hours: `objects`,
  `there`, `copied`, `copied_mb`, `left`, `failed`, `corrupt`, `read_back`,
  `read_back_bad`, `only_there`; `docs/blobs.md`, The second copy), the
  repository's pull requests read from GitHub (`github_pulls`, at least every
  five minutes: `read`, `changed`, `unread`; `docs/dashboard-truth.md`), the
  starts of the agents (`agent_starts`, at least each quarter of an hour:
  `look`, problems the watch's look found, `started`, `refused`; the same
  document), the comparison with GitHub each night (`github_compare`: `read`,
  `corrected`, `differences`), the snapshot purge (`snapshot_purge`: `snapshots`, `rows` and `staged`
  removed, every 10 minutes in the database, `ops.purge_snapshots`, decision
  204), the ops dashboard's totals (`daily_totals`: `hours`, `days` and
  `rows` counted, every 10 minutes in the database, `diag.daily_fill`,
  decision 254), the ops dashboard's phone counts (`ops_counts`: `updates`
  and `devices` added, `clientsMs` and `fleetMs`, every 10 minutes in the
  database, `diag.ops_cache_fill`, docs/decisions/2026-11-17-ops-phone-counts-every-10-minutes.md), the
  ops dashboard's upload counts (`ops_uploads`: `events`, `streams`,
  `recordings` and `files` counted, every 10 minutes in the database,
  `diag.ops_uploads_fill`, docs/decisions/2026-12-11-ops-dashboard-uploads-page.md), the ops
  dashboard's new people and retention (`ops_growth`, every hour in the
  database, `diag.growth_fill`,
  docs/decisions/2026-12-26-new-people-and-retention-by-week.md), each account deletion
  (`account_delete`, written by `_delete_account` with no id at all), the
  Worker's job tick (`job_starts`: jobs `started`, found `running`, found
  running past their time limit, `overdue`, switched off, or that could not
  start, `failed`, each also per job as `started_<job>`, `running_<job>`,
  `overdue_<job>` and `failed_<job>`; its class is the first failure's,
  `<job>:not_configured`, `<job>:max_instances` or the error's class), push
  delivery (`push_delivery`, every minute: claimed, sent, no token, failed
  by cause, receipts; a partial run's class is the commonest failure or
  `receipts_unread`, and a call with the wrong secret leaves an
  `unauthorized` run, at most one a minute), the v2 import (`v2_import`),
  the app's Worker's cron (`worker_cron`, its class from the first part
  that failed, in a fixed order), webhook delivery per batch
  (`webhook_dispatch`; a scan that failed is a run of its own, `scanFailed`), the
  Worker's requests by route and status class, at most once a minute per
  isolate (`worker_requests`: `<route>_<2xx…5xx>`, `<route>_429` for a rate
  limit's refusal, and the time taken as `<route>_lt100ms`, `_lt1s`,
  `_lt10s` or `_over10s`; routes include `device` and `links`, the two
  rate-limited ones, `bible`, the Worker's Bible routes answered with no
  call to Bible Brain (from its cache), `bible_brain`, a Bible request that waited on Faith Comes By
  Hearing (its time does not make the ops dashboard call a route slow,
  LAN-382), `reads`, the ops dashboard's read gate that only the agent
  team uses (its failed reads of GitHub, App Store Connect or Google Play
  are not the dashboard failing, LAN-327), and `ops`, the ops
  dashboard's pages and actions), invitation email (`invite_email`, from
  `send-invite`, with the email service's code), Forgot password email
  (`password_reset_email`, from `password-reset`, likewise, and `askedV2`
  when it asked LangQuest v2 to send its own reset), and an organization's
  address check (`verification_email`, from `verify-org-email`). An email
  run's class is the email service's code or `http<status>`, `unreached`
  (a time limit or lost connection), `not_configured`, `pending` (a partial
  run: the service has the email under way), or `<call>:<SQLSTATE>` for a
  database call (`emailFailureClass`, `server/jobRuns.ts`). The email
  functions write it as every other job does, with `server/jobRuns.ts`
  bundled into them (`npm run build:edge`); their
  `supabase/functions/_shared/jobRun.ts` hands the write to the runtime
  (`EdgeRuntime.waitUntil`) so the answer cannot end it unwritten.
- What a run says when it goes wrong. A run keeps at most 100 numbers, the
  `_5xx` and `_429` ones first (`diag.numbers`). An error's class
  (`errorClassOf`, `server/jobRuns.ts`) is what it was doing (a DbError's
  call, a name set as a code, or the call a message starts with), then its
  SQLSTATE or code, its cause's too (`fetch_failed:ECONNRESET`), else its
  HTTP status (`http503`); never its message. A container job that throws
  before it has written its run still leaves an `error` run
  (`server/jobCrash.ts`), and one whose process ended in a way it did not
  record leaves one from the job runner (`crashed`, `killed:137`, `exit:<n>`,
  docs/server-jobs.md). The database's own jobs (`snapshot_purge`,
  `daily_totals`, `ops_counts`, `ops_uploads`, `ops_growth`) leave an `error` run with the SQLSTATE when
  they fail, and an `ok` run with `skipped: 1` when another run held their
  lock (migration `20261204110000_job_runs_tell_more.sql`). The fold canary
  is `partial` (`no_snapshot` or `no_languages`) when it compared nothing;
  the organization export is `error` when no export was made, with the
  first failure's class and organization, `missing` files, and `sigterm`
  when stopped.
- `diag.job_schedule` says how often each runs; `diag.jobs()` gives each
  job's runs, failures, failure streak, `partial_streak` (runs since the
  last `ok`, so a job that only ever does part of its work shows), last
  success and `stale`: no run that was not an error has ended for over
  twice its schedule plus its slack, timed from the run's end so a long run
  is not stale while it ran, and held off while the job tick's last word
  (within twice the schedule plus the slack) found a run of the job going
  and not past its time limit; a hung run (`overdue`) does not hold it off.
  `diag.job_history` gives one job's runs.
- `diag.inbox_health(org)`: push delivery for an organization, counts and
  ages only (pending, oldest pending, those only the Inbox will show
  (`inboxOnly`), attempts, the last errors by code, members with no push
  token). Notifications carry `push_attempts` (ten at
  most, then the row only waits in the Inbox) and `push_last_error` (a fixed
  code), and `projection_marks` `projected_at`.
- `diag.v2_import_status()`: the v2 import per project, running, cut off,
  failed or done, with its counts; no messages, no names.
- `diag.v2_person(profile)`: one account's v2 projects, as Welcome back
  sees them, and where each stands: not on the transfer board, Not coming
  over, on the board and not confirmed, confirmed and not transferred yet,
  transferred and not projected, here without a membership, or here
  (migration `20261117230000_diag_v2_person.sql`, LAN-250). `person` shows
  it, and `timeline` names the install's profile id to ask it with.
- The ops dashboard's report functions (migration
  `20261023100000_ops_dashboard.sql`, `docs/ops-dashboard-plan.md`):
  `diag.ops_people`, `ops_orgs`, `ops_org`, `ops_pipeline`, `ops_cron`,
  `ops_database`, `ops_push`, `ops_integrations`, `ops_support`,
  `ops_limits`, `ops_sizes`, `migrations_applied`, and `lookup_email`, which
  answers an email with the profile id only. Counts, ids, timings, codes,
  and organization and language names; never a person's name or email, a
  report's reporter or details, or a command's text
  (`server/opsDashboardSmoke.sql` holds them to it).
- The line of merges on the ops dashboard's Releases page:
  `diag.ops_release_line(p_days)` (migration
  `20261126233000_ops_release_line.sql`), for the last 1 to 90 days: when
  production iPhones and Android phones first ran each over-the-air update
  and store build, with how many, and the failure counts by hour and by day.
  Times and counts only, never an install or profile id
  (`server/releaseLineSmoke.sql`).

`server/diag-smoke.sql` covers ingest, the allowlist, refusals, the report
functions, the role boundaries, retention and job runs, and
`server/jobRunsSmoke.sql` what a run says when it goes wrong, `stale`,
`partial_streak` and who may read `diag.jobs` (`npm run db:test`).

## Reading it

Staff can see it all in one page at `https://app.langquest.org/ops-dashboard`
(`docs/admin.md`): the server's jobs, every install together, the
database's RPC timings, the v2 import, and a box for an error code, an
install id or a name. It reads as `diag_reader`, like the commands below.

```sh
npm run diag -- find "Dinka"                       # org and language ids by name
npm run diag -- report "LangQuest Sample" Dinka    # the report, signals first
npm run diag -- report <org> <lang> --days 30 --install <id> --json
npm run diag -- org "LangQuest Sample"            # every member's phones, whatever they opened
npm run diag -- nearby "LangQuest Sample"         # each language's team on nearby sync together: quiet and Share nearby apart
npm run diag -- room-test <org> 2026-12-24T02:10 2026-12-24T03:15  # a test of Share nearby with several phones, scored between two moments (UTC)
npm run diag -- person <profileId>                 # one account: no organization yet, a join request waiting, v2 work on its way
npm run diag -- jobs                               # the server's own jobs; --job <name> for its runs
npm run diag -- inbox "LangQuest Sample"          # push delivery for an organization
npm run diag -- v2                                 # the v2 import, per project
npm run diag -- error E-7K2Q01                     # the code a person read out
npm run diag -- timeline <installId> --days 3      # one phone and its build, then its records in order
```

Without `DIAG_DATABASE_URL` it reads the local database. For the hosted
database, someone with access to the linked project runs
`scripts/diag-access.sh` once, after this migration is deployed. It gives the role a
generated password and encrypts the connection string (Supavisor, user
`diag_reader.<project-ref>`) into the root `.env.production` with dotenvx,
printing nothing secret. It is a support credential, so never in
`apps/mobile/.env.*`, which EAS receives. Then `npm run diag -- --hosted
report …` reads the hosted records; running `diag-access.sh` again rotates
the password.

`diag_reader` can read the diag tables and run the report functions. It
cannot read the event log, profiles, storage or anything else, and cannot
delete.

The report leads with **signals** (`server/diagSignals.ts`), ranked
hypotheses drawn from the numbers:

- **No snapshot for the current reducer**, or one far behind: every new
  phone folds the log from the start. Check the snapshot worker. A phone
  that found none for a language says so (a problem past 2000 events,
  information below); the organization stream never has one, so its "none"
  is never a finding.
- **No cut, no lines, or a projection behind**: the current snapshot with no
  cut rows, no passage lines for the build's `LINES_VERSION`, or the
  language last projected over an hour before its newest event. Each makes a
  big language's first download take the whole snapshot instead of filling.
- **A fill that fell back, started over or will not finish**: a first
  download that took the whole snapshot because the server had no cut or
  lines for the language (check the projection pass on the job host), a
  fill that started over because its cut went away, one still running a
  day after it began by the phone's last delivery (decisions.md 147), and a
  Map that took over two minutes to open.
- **Slow link**: downloads under 20 KB/s on the network (a problem from a
  megabyte up, a watch below, where one small file's slow first answer can
  explain it); uploads under 10 KB/s over a megabyte; signing links that
  took longer than downloading.
- **Phone-bound**: verifying downloads (read and hash in JS) takes longer
  than fetching them, or syncs that spent over 10 s folding and writing and
  more than half again their network time, counted sync by sync and only
  over syncs that reached the server (`ok`), by the same rule as the watch
  for user issues. **Link-bound**: syncs that waited over a minute on the
  network. An offline or failed sync's wait is not in its network time, so
  it is left out of every sync timing.
- **Failures by cause**: link drops, sign-in refused (401/403), not on the
  server (404), too large to upload (413, retried for ever), the server
  saw a different file (422), other 4xx, 5xx, hash mismatch, gone from the
  device, disk; for the language's lists and each other source. For study
  files and source audio a 401/403 is the file host refusing a stale link or
  a superseded version, not a sign-in, and is a watch.
- **Sign-in that cannot be renewed** (`unrenewed`), and sync errors by
  phase and code (`pull:57014`, a statement timeout). A renewal that found
  no connection is no finding.
- **Work refused** for membership, as invalid, for a language the
  organization does not list, for a reason the app does not know (a
  problem), or for a clock ahead.
- **Low disk**, **clock ahead**, **refused** or **too old** syncs, several
  app updates in the window.
- **Faults**: a crash (`fatal`) is a problem, a fault seen twice or more is
  a problem, a one-off a watch, each with its code, id, and when and on which
  update it began. The same fault on two or more phones is one problem line
  naming the update it began on: if that update is recent, roll it back
  first (error-tracking skill, section 7).
- **Lost files** and unsent recordings among them, recordings that could not
  be recovered, a recording waiting over a day to upload, a download wanted
  over a day, records dropped on the phone (the history is incomplete), and
  a queue near its 3000 bound.
- **Recording**: the microphone refused, takes that failed to start, stop
  or save, compression failures, many takes too short; playback failures.
- **Waiting for sound**: plays that waited over 1.5 s on average, or one
  over 3 s, with the streamed plays apart and the longest wait's largest
  part named (the server's link, the even-loudness copy, the player loading
  the file, or the app's own work holding the screen; decision 182).
- **Sign-in**: signed out by the server with work unsent, invites refused,
  the organization list failing, the app landing somewhere other than home,
  hand-over that cannot deliver, account changes refused or retried for a
  day; any `expected` failure seen ten times or more.
- **Updates**: a checkpoint dropped after a reducer update (decision 110),
  folds repeated after rejections, slow checkpoints, a first download over
  five minutes once the time with no connection is taken off
  (`diag.open_wait_ms`, as the ops dashboard reads it).
- **Organization stream**: its syncs refused, failing or slow, and a
  member's phone that syncs the organization but never opened the language.
- **Members with no diagnostics**: never delivered (the phone never synced
  since installing a build that has this, or has it turned off), or
  delivered before and nothing in the window (`quiet` in the organization
  report). Their last pushed event is shown as a fallback. A report
  narrowed to one install (`--install`) leaves the members out.
- **Server**: RPCs averaging over 500 ms (the fill's `get_snapshot_head`,
  `get_snapshot_rows` and `get_snapshot_passages` among them); jobs that
  stopped, failed three times running or often, push delivery that sends
  little of what it claims.

A phone that is not a person in the field ("Who hit it": an install of an
account in `ops.watch_ignored`, read through `diag.our_accounts()`, or a
build from another channel than `production`) keeps its signals, marked
with whose it is and a level lower, and our own accounts are left out of
the members with no diagnostics. `npm run diag -- timeline` gives the
newest 500 records by default (`--limit`, up to 2000) and says when it cut
older ones off.

Server-side request logs (API gateway, storage, Postgres) are in Supabase's
log explorer for the hosted project, kept for the plan's log retention; use
the install's timeline to pick the time window.

## Feedback from help mode

What people choose to tell us is not a diagnostics record, and nothing above
changes for it (decisions.md 145). While help is on, Send feedback opens a
sheet for a problem or an idea, typed or said in a voice note (at most two
minutes); the report is an account change (it waits
offline and goes as its author, like a profile change) and arrives in
`diag.feedback` with the **install id** above, so its phone's records are
one lookup away. A screenshot and the person's name and email come only when
they turn those switches on, and a picture of their own only when they add
one (LAN-198). `public.feedback_submit` is the one way in
(signed in, 20 a day per account); `diag.feedback()` and
`diag.feedback_screenshot()`, `diag.feedback_picture()` and `diag.feedback_voice()` are for the ops
dashboard, whose User reports page shows staff the report whole. The
command line reads `masked.feedback`, since Claude runs it too: who sent a
report is not there, a word we do not know is `[hidden]`, and a screenshot, a
picture or a voice note is only named
(`docs/production-reads.md`, "What people write"):

```sh
npm run diag -- feedback --days 30                # newest first, with each install id
npm run diag -- feedback --install <installId>    # one phone's
npm run diag -- timeline <installId> --days 2     # then what that phone recorded
```

Kept a year, and deleted with the account. Seen and done are set from the
admin page (`public.feedback_set_status`, service role).

## The watch for user issues

Nobody has to remember to look (decisions.md 202). Every 15 minutes the
app's Worker looks for what is new, and starts
`.github/workflows/user-issues.yml` when something waits (`docs/dashboard-truth.md`,
"What starts an agent"). That asks the Worker for the same answer
(`GET /api/user-issues`, which lets in only that workflow on main by its
GitHub OIDC token; `apps/web/worker/userIssues.ts`). The database
(`public.ops_user_issue_watch`, migration `*_user_issues.sql`) groups the
last 7 days into **kinds**, named by the records' code-like tags:

| Family | A kind, for example | From |
| --- | --- | --- |
| `error` | `error:TypeError@record:-` | an error record: name, where, code |
| `sync` | `sync:error:pull:57014:ServerError`, `sync:unrenewed` | syncs that failed, were refused, too old or could not renew |
| `transfer` | `transfer:down:source:failOther` | file transfers that failed, not offline |
| `auth` | `auth:renew:server:-` | sign-in, joining and account changes the dashboard's one rule calls trouble (`diag.sign_in_class`) |
| `expected` | `expected:<where>:<name>:<code>` | failures already shown to the person, from 10 |
| `audio` | `audio:saveFail`, `audio:playNotHere` | recording and playback failures; over 10 taps in an hour on a recording not yet on the phone |
| `fill` | `fill:fallback:no_cut` | first downloads that fell back or started over |
| `device` | `device:lostRecordings`, `device:uploadWaitingOverADay`, `device:diagDropped` | work lost or stuck on a phone; records a phone dropped past its 3000 |
| `slow` | `slow:sync:phone`, `slow:audio:firstSound` | slowness, by the field report's limits (`server/diagSignals.ts`): a sync whose phone work passed 10 s or network 60 s, a language open over 5 s, a language folded again over 20 times a day, a checkpoint over 3 s, a language's first download (`diag.first_download`: not the organization's stream or a person's) over 15 minutes without the time offline, a fill over a day, one file over 2 minutes, a play that waited over 3 s for its first sound |
| `snapshot` | `snapshot:stale:redaction` | a server snapshot older than the phone needs |
| `job` | `job:projection:failing` | a server job failing three times running, or stopped |
| `worker` | `worker:blobs_get:5xx` | a Worker route answering 5xx at least 5 times in a day |
| `feedback` | `feedback:<id>` | a problem sent from help mode (bugs, not ideas) |
| `email` | `email:<id>` | an email to contact@langquest.org, without who sent it (`docs/decisions/2026-12-21-staff-mark-reports-and-emails-and-the-watch-reads-emails.md`) |
| `ops` | `ops:r2-missing`, `ops:workflow-failed:guardrails` | a line of the ops dashboard the records do not hold, passed in by the app Worker (`OpsLines`, `docs/decisions/2026-11-17-each-ops-line-has-a-linear-issue.md`) |

`nearby` records are not a family: they are for reading a field report, and
a dropped radio link or a teammate out of range is not a bug to file. Only
Share nearby's `expected` tallies reach the watch, as every `expected` does
(docs/nearby-sync-plan.md section 9). The ops dashboard's Nearby sync part
(`diag.ops_nearby`) raises two `ops` lines from them that are not a radio's
doing, Find failing on several phones in a day and teammates' work refused
as stamped ahead, and a third, a revoked phone near a team, that a person
decides and that files nothing (decision 235, as amended 2026-11-24).

Development builds and the accounts in `ops.watch_ignored` (the store
review account and Claude's production test account; an operator adds
others with SQL) are left out. A kind is
handed over when it was never looked at, at most 20 at a time, problems from
help mode first. Since 2026-11-21 that is from any of the 7 days, not only
the last one, the newest first, so a
kind that waited past the 20, or through a day the watch did not run, is not
lost; the watch says how many wait (`waiting`), and the ops dashboard shows
it as a line ("Problems wait for the watch for user issues"). An error
kind also carries the top line of each of its stacks (`tops`), since one
name and place can be two bugs.

When something is new, Claude (`anthropics/claude-code-action`, the plan
token of the tutorial review) reads the kinds and the team's Linear issues,
follows the `user-issues` skill, and writes what it decided: a new problem,
one the team already has, noise, or already fixed. Already fixed means a
pull request merged into main after the reports fixes it (Claude reads
main's merges with `git log`, 600 commits deep): nothing is filed, and the
kind keeps the pull request's number and when it merged. `scripts/user-issues.mjs` then files
each new problem in Linear's LangQuest Next team with the label **User
issue**, unassigned (the workflow can name an assignee; it names none, since any developer on the team takes one), and comments on
an issue that a known kind belongs to. Then it tells the Worker what was
done (`POST`), kept in `ops.user_issues`, so each kind is looked at once. A
kind comes back when at least twice as many people (and two more) hit it: a
filed one as a comment on its issue with the new numbers, noise to be
judged again. Server kinds come back after a week; noise is forgotten after
90 days.

**The live check decides, and Linear follows it.** A server kind or ops
line whose issue closed in Linear, but which is still on the ops dashboard
past the check that would clear it, comes back to Claude at the next run,
not after a week. Claude opens the issue again (or files a new one) and
writes its card again for what is true now, and the fix team takes it
first. An admin's instruction on a closed issue opens it again too. The
dashboard counts a close in Linear with no pull request as a close, never
as a fix (docs/decisions/2026-11-26-the-live-check-decides-and-linear-follows.md).

**The logs of the moment.** Before Claude looks, the watch reads the logs
(Worker errors and warnings, Supabase's errors, a day of the lines that name
a job or a route, a failed Workers Build's log, and what it saw of the failure) and the database keeps
them with each kind for 30 days, with personal data out. It does the same
when the server job or ops line of an open issue fails again, and that
issue goes to the fix team first. The Worker logs keep only a day; the fix
team reads these later (docs/agent-team.md "The logs of the moment",
docs/decisions/2026-11-25-the-watch-keeps-the-logs-of-the-moment-a-failure-starts.md).

**A merge closes what it proves it fixed.** After each push to main, Claude
checks the merge against every open item of the dashboard: each open issue in
Linear, also those no commit names, and the research items and tutorial
suggestions with no Linear issue. Each item the merge may fix waits for a
proof: a second Claude, in a machine of its own with the tests and production
reads, proves it with records after the merge shipped, a test that fails
before it, or a reproduction, or says what is missing and when it looks again
(each hour's run takes it then, three times at most). Only a proven fix moves
the issue to Deploying or Live there, and each card shows the line "After the
merge" with what the check found. A developer can also start a check of every
open item, with no merge: is it still a problem now? (`linear-sync.yml`, mode
`recheck-all`; docs/decisions/2026-11-24-a-merge-closes-the-issues-it-fixes.md,
docs/decisions/2026-12-15-a-merge-check-proves-the-fix-before-it-closes.md).
The watch's rows follow that state like any other, below.

**Copied words go with the original.** An issue quotes what a person wrote:
the watch, Turn into an issue and the tutorial videos' issues each put the
words in `ops.issues` or a comment. When the original is deleted (the account
is deleted, a report or an email is a year old, a YouTube comment is 30 days
old), a trigger on `diag.feedback`, `ops.contact_emails` and
`ops.tutorial_inputs` takes the quote out in the same transaction
(`ops.copied_words_go`), with an email's subject, what the phone did just
before, and the title of an issue that staff made from the person's words. The
issue, its summary and its kinds stay. The nightly expiry of the emails does
it again. The database finds a quote by the line above it, so a new writer of
such a quote keeps that line (`apps/web/test/copiedWords.test.ts`). Claude's
own summary of a problem stays, as do words someone typed again by hand.

**Closed stays closed.** The issues list (`ops.issues`) says how each issue
is, and the watch's rows follow it in the same transaction
(`docs/dashboard-truth.md`, One issues list). An issue that closes (Live,
Canceled or Duplicate; not Outage, which says a deploy failed) closes its
kinds too: they become already fixed, with the newest merge on main that is
for the issue, and a problem sent from help mode about it is marked done. An
issue opened again is open for the watch again. A fixed kind, by
Claude or by its issue, comes back only for people who hit it more than a day
after the fix (time for browsers to reload and phones to take the update),
at least twice as many as when it was last looked at and at least two. A
close counts the people from 0 again, so two people bring a closed kind
back; a kind of a failure the app handles and counts (`expected`) keeps its
people at the close and comes back only when more people hit it after the
fix than before (`docs/decisions/2026-12-04-a-handled-failure-comes-back-only-with-more-people.md`).
Claude then compares the builds they ran with the fix: builds from before
it leave it closed; builds that have it mean the fix did not hold, and the
script comments on the issue and moves it back to Todo. A build is a
browser's commit (`web 4df4afdeaf0f`), a phone's update (`android update
1a2b3c4d`) or store build by its runtime (`ios store build 492c168b`); the
watch does not read the store build number phones send since 2026-11-03.

The ops dashboard's **User issues** section (`diag.ops_user_issues()`)
lists every issue the watch filed or commented on and every kind it found
already fixed, the last 90 days: its state in Linear, the pull request that
fixed it and when, and the last look. Its `lines` say what the watch decided
about each kind a dashboard line can name (`ops`, `job` and `worker` keys):
the start page shows each line's Linear issue from them, and lists the lines
gone from the page under Resolved.

**Each issue in three lines** (decisions.md 202, amended 2026-11-18;
migration `20261118070000_user_issue_words.sql`). With a new issue Claude
writes `context` (what the person was doing, and where), `problem` (what
goes wrong) and `solution` (what fixes it, or what a person must decide),
each at most 300 characters, in its own words: never what a person wrote,
an id or an address (`linesOf` in `scripts/user-issues-text.mjs` cuts an address
out, `parseLooked` refuses one). The database keeps them with the issue's
kind, and the dashboard's card for the issue leads with them. A later look
that sends none keeps them. An issue filed before this has none: its card
shows the counts and the kind's keys.

**An admin's instruction** (`docs/decisions/2026-11-18-an-admin-tells-claude-what-to-do-with-a-user-issue.md`,
migration `20261118073000_user_issue_notes.sql`). An open issue's card on
the ops dashboard has a box, "Tell Claude what to do". What an admin sends
there is kept in `ops.user_issue_notes`. At its next run the watch names the
issue (`notes` in what `GET /api/user-issues` answers), and `file` hands it
to the fix jobs after the new issues, at most three issues a run. The step
before Claude reads the instruction (`GET /api/user-issues?notes=<issue>`)
and puts the issue's draft fix on the checkout. Claude answers in
`fix.json` (`answer`) and may change the draft fix or write one. `open`
then pushes one commit to the draft fix's branch, makes its pull request a
draft again when it was not, and posts the answer to the Worker (`notes` in
the POST), for the card. A run takes an instruction at most twice: when two
runs stop before they answer, the card says so and the admin sends it
again. The admin's words go to Claude and stay out of GitHub and Linear.

**Claude sees the records of each problem's phones** (decisions.md 202).
Before Claude looks, the step before it asks the Worker for them and keeps
them in `.user-issues/evidence` on the runner:

| Asked for | Answered by | What it is |
| --- | --- | --- |
| `GET /api/user-issues?phone=<install>&at=<time>` | `public.ops_user_issue_phone` | that phone's build, model and OS, and its records from three days before the time to an hour after, newest first, at most 400, without organization or stream ids |

The phones are each problem's own and up to two of every other kind's, at
most 12 a run (`scripts/user-issues-evidence.mjs` `evidencePlan`). Claude opens the
records before it judges, and says what they show. It gets no screenshot,
picture or voice note a person sent, only that there is one
(`docs/decisions/2026-12-31-claude-gets-no-personal-data.md`). For a
problem sent from help mode the script also writes that phone's half hour
before the report into the issue, from the records alone (`phoneFacts`):
downloads and uploads with their count, size and seconds per file, plays and
recordings, opens and syncs, the disk. The draft fix job asks for the same
for the issue's problem and phones, by the ids in its Agent notes, with its
own OpenID Connect token before Claude runs. None of it goes into a log or
an artifact, and the patch step drops a draft fix that carries the
person's words (six in a row) or one of those ids, since the repository is
public; a draft fix may add no picture or recording.

An issue says what went wrong in plain words, what the watch counted
(people, installs, platforms, builds, first and last seen), the
person's own words for a problem from help mode (each word we do not know as
`[hidden]`) with that phone's numbers, and, in its Agent notes, the kinds' keys (how later runs find it),
a few install ids for `npm run diag -- --hosted timeline <installId>`, the
newest stack, and where Claude thinks it comes from in the code. The
repository is public, so the workflow's log says only counts, keys and
issue ids.

**A draft fix comes with each new issue** (at most three a run). After
filing, the workflow hands each new issue back to Claude in a fresh checkout
of main, following the skill's "Writing a draft fix": the smallest change
that fixes it, with a test, or a reason why there is none (the cause is
unclear, or it needs a person's decision, a store build or a dashboard).
What people wrote shapes that code, so three jobs trust each other less as
they go:

| Job | Holds | Does |
| --- | --- | --- |
| `fix` | the Linear key, in a step before Claude; the Claude token | Claude edits the checkout with no shell but `git log`, `show` and `diff`; the patch is taken with the script and the repository copied before Claude ran |
| `check` | no key; reads only | refuses a patch that changes `.github/`, hooks, packages, `.env*`, agents' instructions or the watch, then applies it, lets the git hooks rebuild what they rebuild, and runs typecheck and `vitest related` |
| `open` | the Linear key; writes branches and pull requests | runs nothing of the patch: pushes it to `user-issue/<issue>`, opens it as a draft pull request titled with the issue's id, and links it on the issue with a comment |

A pull request the built-in token opens starts no checks. Guardrails start
when a person, having read the change, marks it Ready for review
(`ready_for_review` in `guardrails.yml`); merging moves the issue on like any
change whose commit names it. When there is no fix, the issue says why.
Opening the pull request needs "Allow GitHub Actions to create and approve
pull requests" (`.github/actions-permissions.json`, `npm run github:rules
-- --apply`); without it the branch is pushed, the issue links it, and the
run says "Needs you".

The watch's runs are the ops dashboard's `user_issue_watch` job (it is
stale after an hour without one) and `user_issue_look`. Without
`CLAUDE_CODE_OAUTH_TOKEN`, or with one Claude refuses, a run fails with
"Needs you: Claude token". To run it by hand: Actions → user-issues → Run
workflow.

**The agent team** (`docs/agent-team.md`,
`docs/decisions/2026-11-19-an-agent-team-fixes-user-issues.md`). The look is
the team's coordinator; each issue has a manager that starts workers; the
job `vet` is a reviewer that reads only the change; and `gate()` in
`scripts/agent-team.mjs` decides whether the fix merges without a person or
waits for a developer, as the approved flow says (`scripts/flow.json`). Each fix's record is on the issue's card on the ops dashboard.

## Not built yet

- **A phone that never reaches the server** delivers nothing. A "send
  diagnostics" action that exports the waiting records as a file for the
  share sheet (WhatsApp, email) would cover it; it needs `expo-sharing`,
  which means a native build.
- **Native crashes** (out of memory, audio session, SQLite) are invisible to
  JS. If they turn out to matter, a native crash reporter is its own
  decision.
- **Failures before sign-in** are recorded but only delivered once someone
  signs in on that phone (they then go at once). Accepting records with the
  public key before sign-in was turned down (decision 112).
- **Native recorder codes**: the microphone module's errors are mapped to
  codes from their text in JS (`diagnostics/recorderFaultModel.ts`); a code
  sent by the module itself needs a native build.
- **Request ids**: records carry times, not the gateway's request id, so
  matching a record to a server log line is by install and time window.
