# Fleet simulation

Kind: reference

Many phones and one server in one process, on simulated time. Every phone
runs the app's own sessions from `packages/sync`: an `OrgSession` for the
organization's stream and a `LanguageSession` for the language it has open,
with their `SyncClient`s, `SyncScheduler`s, transfer workers and
`Diagnostics`, opened as `apps/mobile/src/sync/openLanguage.ts` opens them
and told of membership changes as `useLanguage.ts` tells them. Their clocks
and timers are the fleet's simulated ones (`SessionTimers`). The people on
the phones are personas, the server is the in-memory `FakeServer` holding
the organization's rules, and each phone talks to it over a shaped link
(latency, bandwidth, lost calls, no signal). A month offline takes seconds
to minutes. Why it runs the app's sessions and the server's rules, and why
the nightly holds its counts:
`docs/decisions/2026-12-15-the-fleet-runs-the-apps-sessions-and-the-servers-rules.md`.

It answers questions about the clients and the protocol: does every phone
end with the same state, how long does work take to reach the others, what
does a backlog cost to drain, and what happens to cold starts when the
snapshot moves. It does not measure Postgres, the Worker or a phone's
speed. Those are the real-server fleet and the device runs that
`performance-audit.md` (section 2) describes, still to build.

## Running it

```
npm run fleet -- --list
npm run fleet -- normalDay
npm run fleet -- slowLink --snapshotMinNew=200 --json=/tmp/slow.json
```

Every setting a scenario lists can be set with `--name=value`. A run is
deterministic for a seed. `npm run fleet` gives Node a 16 GB heap ceiling
(the default here is about 4 GB). Each phone holds about 18 MB for a
3,000-passage language, so that is room for roughly 800 such phones;
garbage collection stayed near 2% of a run up to 196 phones. It exits non-zero if any phone disagrees with
the server or an error was thrown. `packages/sync/test/fleet.test.ts`
runs small fleets in `npm test` (18 tests, about 37 seconds) and checks that
every phone agrees with the server, that a seed gives the same run twice,
that a village that reconnects drains its backlog, that refused work comes
back after a membership change, two languages, apps closing, take-backs,
lost files and full phones, and the nearby cases.

Baseline numbers for every scenario at several sizes are in
`fleet-baselines.md`; `npm run fleet:baselines` reruns them. The nightly
holds four runs to counts (see The nightly guard).

## Scenarios

| Scenario | Models | Read |
| --- | --- | --- |
| `normalDay` | A team on mixed links (phone signal, a town trip every 3 days, a patchy slow signal) working office hours for a week | Sync CPU per run, time for work to reach the others, wakes with no signal |
| `villageReconnect` | Everyone sets up in town, works out of reach for two weeks, and comes back into signal on the same morning | Backlog size, minutes to drain it, append calls, sync CPU while draining |
| `reducerBump` | An update changes the reducer: the server first, then every phone over an hour, each keeping its store but not its checkpoint (decision 110), so it catches up through the server snapshot while the team works and the server writes snapshots on its schedule (decision 88). `--keepStore=0` reinstalls instead | Snapshot outcomes, minutes to catch up, megabytes |
| `slowLink` | Phones on a 2 KB/s link join a busy language | Whether each joiner's snapshot went `stale`, minutes, megabytes |
| `refoldTriggers` | The language is not listed for its first 10 hours (its events refused and re-queued), then the coordinator redacts notes as it goes | Refolds while unlisted and after, the sync CPU they cost, empty snapshot lookups |
| `membership` | A translator is taken off the team and a reviewer made a viewer while both work out of signal, then both are put back (`Fleet.setMember`) | Their events the server refused while they were out, reads refused as not a member, minutes after being put back until all their work was on the server, nothing lost |
| `orgWeek` | An organization's week: two languages, some people in both, apps that close 15 minutes after their person last used them, take-backs (`churn`), files the server finds gone (`lostOnServer`), every other phone short of room, half the phones keeping the language on disk | App opens and hours open, the take-backs on the server, files freed, fetched again and found gone, downloads with no room, agreement on each language and the organization |
| `villageMonth` | A team with no server for a month meets with Share nearby open each evening, then makes one trip to town; `--atBudget=1` (the default) has one member write notes up to the budget per signer (decision 216) | Meetings and pairings, radio megabytes, nearby rows on each phone, load and fold time before town (`SimDevice.timeLoad`), agreement with nothing nearby after |
| `villageDay` | The same team offline for five days, three ways on one seed: sharing while LangQuest is open (each phone open `windows` times a day for `windowMin` minutes, near the team with the chance `together`, its room run as the app runs it then: no tap, no idle stop, scans in bursts at "Up to date"), Share nearby each evening (each phone comes with the chance `eveningRate`), and both (docs/nearby-sync-plan.md 15.10) | Per way: reviews that reached the phone of the person whose version they review and the hours it took, recordings on one phone only before town, radio megabytes, phone-minutes with the radios on, agreement with nothing nearby after |
| `wrongDate` | One phone's date is half a year ahead (`yearsOff`; a year or more and its Hello refuses every teammate's certificate as expired, so it shares nothing); the server refuses a clock over 5 minutes ahead (`clockAhead`) and that phone re-stamps | Far-ahead rows teammates held, teammates' stamps (none ahead), sessions warned of the clock, events ahead on the server after (none) |
| `fiveInRoom` | Five phones with no signal meet in one room, then again after one went to town, then once with nothing new; `--open=1` runs every room as it runs while LangQuest is open (docs/nearby-sync-plan.md 15.6) | Pairings and minutes to level against 6 (a good order) and 10 (every pair), review audio ahead of backups in each session, the cost of the gap a trip to town opens |
| `lostPhone` | A phone is lost after sharing nearby (`Fleet.lose`); with `delivery` (on by default, phase 4) the survivors deliver its work | Survivors hold all it shared; after town the server holds every event and file it shared, nothing stays nearby, and what never left that phone is reported (`delivery=0`: survivors agree on the log plus its work, which stays nearby) |
| `nearbyCarry` | A village team shares nearby each evening, then one phone alone reaches the server (docs/nearby-sync-plan.md section 6) | Events and files the team made missing from the server after that phone's trip (none), how many it delivered, minutes in town, then agreement with nothing nearby |
| `nearbyTown` | The same team, with a different phone going to town each morning for `hours` hours | Per trip, teammates' rows that phone held and how many the server then lacked (none), events delivered, then agreement with nothing nearby |
| `nearbyNewcomer` | A team goes to a village; a new person's phone with nobody on it is let in by a teammate over a QR link and takes a starting copy, then on the same link the work newer than it and the files (2026-11-24), works and shares nearby, then everyone reaches the server (docs/nearby-sync-plan.md 14.1). `forged=1` lies in the copy; `kept`, `serverCut` pick the copy's and first contact's path | The copy whole, the steps after it run (`exchanged`, with the events and files they brought), the newcomer's events on each teammate before town and on the server after, the copy gone and nothing forged left on any phone, then agreement |

The nearby scenarios run the app's own room and sessions (`packages/sync/src/testing/fleet/nearby.ts`):
memory radios, each link carrying its bytes at its kind's speed (Bluetooth 40 KB/s, Wi-Fi
Direct 5 MB/s, from the reports in `nearby-sync-plan.md` section 4), a fake-worker certificate
per phone, signed at the simulated time so it expires a year on as the Worker's do (2026-11-24),
and the door's privileges from each persona's fixed role. A fleet with no `nearby` option runs
exactly as before.

## Reading the report

- **Sync CPU and append CPU** are real milliseconds in this process (Node,
  V8), with network waits taken out. Compare runs with each other, not with
  a phone.
- **Reach others** is the simulated time from an append on one phone to its
  arrival on another; **reach server** is from the append to the server
  accepting it.
- **Refolds** are full refolds of the local log beyond the load at install
  and after adopting a snapshot (audit item 7).
- **Snapshots** counts the outcomes the phones recorded: `none` (no
  snapshot existed), `ok` (adopted), `cut_short` (the download failed
  part-way; the next sync goes on from the pieces already here), `moved`
  (the server's snapshot moved on during the download, so what came was
  dropped), `stale` (the newest snapshot is older than a redaction the
  phone waits past). Before 2026-11, `stale` meant what `moved` means now.
- **Organization** is the organization stream: its events, the phones'
  syncs of it (each phone's `OrgSession` is poked like the language, and
  polls every half hour while its channel is up, the language every five
  minutes), and reads the server refused as not a member (any stream).
- **Refused** counts the phones' events the server refused, by reason, each
  time it refused one: an event pushed again and refused again counts again.
- **Apps** counts the times an app was opened after its install, the hours
  each phone's app was open a day, the transfer workers' work lists and the
  counts of what each phone keeps offline (`LanguageSession.countOffline`),
  with their CPU. The workers run whether or not the fleet moves audio.
- **Storage** (with audio): files a phone short of room freed, files fetched
  again after being freed, downloads refused for want of room, and files the
  server found gone.
- **Agreement** folds the server's log from scratch and compares every
  phone's state with it, leaving out `appliedEventIds`. This is invariant 2
  across a fleet.

## What it showed first (2026-10-12)

- `slowLink` reproduced audit item 5. With the rule of the time (a new
  snapshot after any new event, the old one deleted at once), every slow
  joiner's download went `stale`, and each then pulled the whole log: 14 to
  29 minutes and 1.8 to 2.7 MB each. Decision 88 changed the rule; the same
  joiners now take 5 to 6 minutes for 0.8 MB (`fleet-baselines.md`). The
  scenarios model the server's rule by default and the old one with
  `--snapshotMinNew=1 --snapshotMaxAgeMin=0 --snapshotRetainHours=0`.
- Bigger teams cost far more than their size, and audit item 3 is why.
  Every append pokes every phone, so syncs grow with phones × appends, and
  every sync that pulls parses the phone's whole checkpoint
  (`syncClient.ts:681`) to read one number. In `normalDay` with 45 phones,
  that parse was 81% of the run. Fixed the same day: the seq is now kept
  beside the checkpoint. With the fix, 45 phones take 11 s instead of 55 s,
  and 131 phones (3,000 passages) 60 s instead of 923 s.
- At 131 phones the run still holds a 2.3 GB heap: every phone keeps its
  state and its checkpoint text in memory (`MemoryStore`). That is the
  simulator's limit on fleet size in one process, not a phone's.
- `villageReconnect`: while the app is open, a phone with no signal wakes
  about every 5 minutes, the scheduler's backoff ceiling. The simulator
  keeps every app open all day, so its count (about 280 a day) is an upper
  bound; a real phone pays it only for the hours the app is open. On a
  phone, sync woke when the app came to the front but not when the
  network returned (`apps/mobile/src/sync/wake.ts` listened for that only on
  the web). Fixed the same day (LAN-47): a phone now wakes sync when its
  network comes back (expo-network, `networkWake.ts`), and the offline poll
  backs off to 30 minutes. `village-small`: 2,962 wakes with no signal
  instead of 16,799, and work reaches the server as soon as before.

- `refoldTriggers` found a hot loop (`performance-audit.md` item 7). While
  a language is not listed, a phone with more than 1,000 queued events
  re-runs sync at once, again and again, each time pushing five refused
  batches and refolding: 73,555 refolds in 10 hours on one phone with a
  1,200-passage template.

## Audio

`--audio=1` on `normalDay` and `villageReconnect` moves the audio as well as
the events (`--audioKBps`, 16 by default: the app records AAC at about
128 kbit/s). Each card a translator records becomes a file on their phone,
as big as its duration. Each phone runs the app's own `TransferWorker`s
with its upload and download defaults (`useLanguage.ts`), on simulated
time:

- **Uploads:** what was recorded on the phone and is not confirmed yet
  (`deriveUploadWork`). The bytes cross the phone's link, then the fake
  server keeps the file and appends `v1.BlobStored`, as the Worker does.
- **Downloads:** what the person's offline scope needs and the server holds
  (`deriveDownloadWork`). A reviewer keeps the passages waiting for them
  offline, and reviews a version only once its audio is on the phone.
- **One link, both ways.** Sync calls and audio share the link's
  bandwidth in each direction (`LinkPipe`). Transfers pause while a sync
  runs, and wait while the last sync could not reach the server, as on
  the phone.

The report's audio section counts files recorded, on the server and
**lost** (still only on a phone at the end; a run with any lost fails),
megabytes and failed transfers each way, the time from recording to the
server and to being playable on another phone, and the real CPU the
workers spent working out what to move.

First runs (2026-10-12):

- **Working out what to move costs more than syncing.** Every pass of each
  worker scans the whole language's audio (`deriveUploadWork`,
  `deriveDownloadWork`), and a pass follows every sync, every poke and
  every minute's tick. `normalDay`: 581,439 work lists and 45.6 s of CPU
  across 14 phones in a week, against about 2 s of sync CPU.
- **Audio did not hold events back at these sizes.** A card is 64 to 190 KB.
  Events reached the server as fast with audio as without, and after
  14 days out of signal the village's 3,637 files (432 MB) were all on the
  server 7 minutes after it reconnected; its events took one.
- **Reviewers download a lot.** Every version under review comes down to
  each reviewer of it: 2.6 GB across 6 reviewers in `villageReconnect`.

## Phones that keep the language on disk

`keepOnDisk: 'half'` (or `true`) makes every other phone keep the language
on its disk as the app does (decisions.md 143): each passage's record in
the phone's table, memory only what arrived since the last checkpoint, and
the transfer workers planning from file lists (`LanguageFiles`). At the
end each such phone's language is its memory combined with everything it
kept, and must equal the server's log folded from scratch, like any other
phone's. `checkpointEvery` makes checkpoints come sooner than the app's
2,000 events, so a short run puts its work through them. `npm test` runs
one such fleet (`fleet.test.ts`), which also checks every passage's line.

## The organization and who may write

Each fleet makes its organization as the app does (`createOrg.ts`): the
coordinator's phone writes `OrgCreated`, the seed roles and itself as
Organization Admin, lists each language (`LanguageAdded`), and adds every
other person in the languages they work in, as translator or reviewer.
The other phones are installed after that. The fake server holds what
`append_events` and `pull_events` hold (`FakeServer.rules`, on unless
`rules: false`): an event's author must hold its privilege where it is
written (`may_emit`), else it is refused `not a member` or
`may not emit <type>`; nobody grants more than they hold; a language
stream's events wait until the organization lists it
(`language not listed yet`); the organization's creator may create it
before anyone is a member; a phone may write only as its own person; and
a pull, a snapshot or a cut is refused `not a member` to someone who
cannot read the stream. A newcomer let in over a nearby pass is made a
member as the server does when the pass is redeemed (`invitemember:`,
written as `service`).

`Fleet.setMember(device, roleId | null)` changes a person's place from the
coordinator's phone. Their phone hears of it when its organization session
pulls; a change bumps the session's membership epoch, and the language
session sends again what was refused `not a member` or `may not emit`
(`LanguageSession.membershipChanged`), as `useLanguage.ts` does. Every
phone's fold of the organization stream must equal the server's, as each
language's must.

## Apps that close

`appOpen: { mode: 'working', closeAfterMs }` closes an app that long after
its person last used it, and opens it when they pick the phone up to work
(`SimDevice.closeApp`, `openApp`). A closed app syncs, moves files and
polls nothing, and hears no poke; its database and files stay. Closing ends
the app's process: a sync or transfer still running writes nothing more
(`AppClosedError`), while the fleet can still read the phone's database.
Opening runs the app's own load from what the phone holds. The default
(`always`) keeps every app open all day, as before.

## Several languages

`languages: n` gives the organization n languages, each its own stream
(decision 37). Translators are spread over them, the first `bilingual` of
them work in two, and each reviewer works in one. A phone opens one
language at a time, as the app does: a person with nothing to do in the
one open opens their other (`SimDevice.switchLanguage`). The snapshot pass,
settling and agreement run per language. The person's own stream
(`_person`) is not modelled: the phone app never syncs it.

## Take-backs and lost files

`churn` is the share of each person's turns on which they take something
back: a translator archives a version it replaced (`TakeArchived`), a
reviewer withdraws its last review, and reviews that version again later,
or its last note (`ReviewWithdrawn`, `NoteWithdrawn`), and the coordinator
hides a passage or shows one again (`UnitHidden`). `lostOnServer` is the
share of stored files the reconciler finds gone a few hours after they
landed (`FakeServer.invalidateBlob`, `BlobInvalidated`); a phone that
holds the file sends it again.

## Full phones

`storage` gives a phone a disk of a given size and the app's limits
(`minFreeBytes`, `maxTotalBytes`, as `LanguageSessionOptions.limits`).
Its files are a `LocalFiles` (`SimFiles`) whose `reclaim` frees as the
app's store does, files the server holds first. Its `freeBytes` is what
the disk has left, so the language session fetches nothing that cannot fit
(since 2026-12-16); a download that still does not fit (two at once) fails
as a full disk does. Such a phone is caught up once it holds nothing only it
has; it is not asked to hold every file its person wants.

## The nightly guard

`npm run fleet:guard` runs `normalDay`, `membership`, `orgWeek` and
`nearbyCarry` at their defaults and holds them to `scripts/fleet/expected.json`. What must always
hold is held exactly: every phone agrees with the server, no errors, nothing
lost, every event on the server. `nearbyCarry` adds its own (`NONE_OF` in
`guard.ts`): no change and no recording the team made with no internet is
missing from the server after one phone's trip to town, and nothing stays
marked nearby once everyone has synced. What a run costs (syncs, pulls, refolds,
kilobytes down, work lists, offline counts, snapshot outcomes, refusals, app opens,
propagation p95 and the rest) fails when it moves more than 10%, or 3 for a
small count, either way. The counts are simulated, not CPU or real time, so
they are the same on any machine for a seed. A change that moves a cost on
purpose runs `npm run fleet:guard -- --update` and commits the file in the
same pull request, which shows the change in cost in review. The
`nightly-fleet` job runs the guard and keeps every report as an artifact.

## What it found (2026-12-15)

The first runs with the app's sessions on every phone:

- **Opening a language could delete every passage kept on disk.** A
  checkpoint keeps an entry whose passage it cannot find yet. A review's
  withdrawal that arrives with the review, of a version already on disk,
  is one: the review goes to disk in that same write. On the next open the
  load found the review, placed the withdrawal, and took the checkpoint
  for one from before records were kept on disk: it replaced every kept
  row with that one. The phone lost every passage's records for good (the
  server still had them). It took take-backs, frequent checkpoints, apps
  that reopen and phones that keep the language on disk together, which no
  fleet had before. Fixed the same day: only a checkpoint tagged with the
  plain reducer version is moved to disk (`Checkpoints.whole`;
  `keptLanguage.test.ts` holds it on memory and SQLite).
- **The phones' sessions spend more CPU on files than on syncing, with no
  files to move.** Each transfer worker works out its whole list every
  minute before it looks at the signal, with or without audio, and every
  change to the language recounts the offline summary over the whole
  language 750 ms later (`LanguageSession.countOffline`). In `normalDay` at
  45 phones and 1,000 passages, a week took 74 s of CPU for 1.69 million
  work lists and 28 s for 74,134 recounts (0.38 ms each), against 5.1 s
  for syncing (all on an M5 Pro). Both grow with the language's size, so a
  big language pays more for each; a phone with its app open and no signal
  still works out its lists twice a minute. This is why the fleet's large
  runs now take an hour or more (`fleet-baselines.md`). Cut on 2026-12-16
  (`docs/decisions/2026-12-16-a-phone-does-no-file-work-it-cannot-use.md`):
  an offline phone's tick passes not at all, a pass that tried no file does
  not work its list out again at its end, and a count whose inputs did not
  change (three in four: the client tells its listeners of writes too) is
  not made. In `normalDay` at its defaults, 566,081 work lists became
  238,748 and 22,955 counts 5,770, every other count the same. What is left
  is an online phone's minute tick, the catch-all (`blobs.md` rule 6).
- **A full phone tries again and again to download what cannot fit.** In
  `orgWeek` six phones short of room made 79,007 downloads refused for want
  of room in a week, against 1,710 that landed: the download worker does
  not know about room, and a person's offline scope can be bigger than it.
  The app's download writes the file as it comes, so on a phone the bytes
  may come before the write fails. Fixed on 2026-12-16: the session asks
  how much the device has free (`LocalFiles.freeBytes`) and fetches nothing
  that cannot fit; it waits on the backoff ladder like a failure, tallied in
  diagnostics as `download` `NoRoomError`. In `orgWeek` no download is
  refused for want of room, and the same 1,710 land.
- **A work list cost a walk of every passage with work, after each change.**
  The download worker's list needs the person's scope, and in a language
  held in memory the passages asked of them came from every worked
  passage's line (`unitsAskedOf`), all worked out again whenever the
  language changed. In the large runs (`fleet-baselines.md`, 2026-12-16)
  one work list cost about 1 ms at 3,000 passages, and file work was 83 to
  85 per cent of the runs online all day. Cut on 2026-12-16: the scope reads
  only the passages with a request to the person (the record indexes'
  `requestsTo`) and their derived state, which is kept until an event
  touches it; a property test holds the answer equal to the lines'
  (`incrementalViews.test.ts`). In `normalDay` at 3,000 passages for two
  days, work lists took 17 s of CPU instead of 53 s and offline counts 6.8 s
  instead of 10, every count the same. The rest of a list was cut the same
  day: the file plan and each person's worked-in passages are kept between
  changes and patched from the change log
  (`docs/decisions/2026-12-16-the-file-plan-is-patched-from-the-change-log.md`).
  One list after one event takes 0.51 ms at 10,000 passages instead of
  11.7, and in the same `normalDay` work lists take 3.8 s of CPU instead of
  21.6 (on a later `main`), every count the same. In `normalDay-131` (131
  phones for a week), with the cut before it, work lists take 59 s of CPU
  instead of 1,813 and offline counts 221 s instead of 355, every count as
  in `fleet-baselines.md`. What is left grows with the language: the record
  indexes copy the maps a change edits.
- **The organization stream costs nearly as many pulls as the language.**
  Every phone's `OrgSession` polls on its own scheduler: in `normalDay`
  20,977 organization syncs against 24,976 of the language, for 21 events.
  Nearly all were its fallback poll of five minutes while the channel was
  up. Cut on 2026-12-16
  (`docs/decisions/2026-12-16-the-organization-stream-polls-every-half-hour.md`):
  a poke, the channel coming back and the app waking bring its changes, so
  it polls every half hour while its channel is up. In `normalDay`
  organization syncs went from 20,977 to 5,104 and the server's pulls from
  41,907 to 25,931; in `membership` refused work still reached the server
  within a minute of its person being put back.

## Rooms

`npm run fleet:room` runs rooms of phones that share nearby with no internet, on the same simulated time. The app's own
`NearbyRoom`, `NearbySession`, room facts, cards and switch rules run on every phone. Three things are models: the radios,
what a file or a document costs each kind of phone, and how people tap. `room/field.ts` says of each number whether it
comes from field records or is a guess.

```sh
npm run fleet:room -- --list
npm run fleet:room -- fieldTest --timeline            # the test of 2026-12-24, session by session
npm run fleet:room -- book --phones=5 --seeds=12      # a whole book to a team
npm run fleet:room -- day --phones=8 --seeds=12       # a day's work
npm run fleet:room -- book --phones=4 --files=500 --leavesAtS=170 --seeds=24   # someone walks off mid-file
npm run fleet:room -- laterBook --seeds=20            # the test of 2026-12-29: a book asked for once all are up to date
```

Each rule has a knob that turns it off (`--turnS=0 --busyWaitMin=0 --lookUpS=0 --lookAgainS=0 --fileSlowKb=0
--shortKb=0`), and `--bluetoothKb=7` slows Bluetooth to the slowest real phones showed (16 is their fastest), so a change is judged against the same rooms without it. The report gives the measures of
[nearby-stability-plan.md](./nearby-stability-plan.md), section 2, and `npm run diag -- room-test` gives the same for a
real test. `scripts/fleetRooms.test.ts` holds small rooms to limits on every pull request.

What a room cannot show: real range and interference, how the phones' Bluetooth and Wi-Fi drivers fail, and how fast a
model of phone nobody has tested takes files. The replay of the one real test came within 5 minutes of its 49; it is one
test, so another may move the numbers.

Until 2026-12-29 a simulated phone's clock gave fractions of a millisecond, and the app does not read back a teammate's list
kept under such a time, so no phone here knew what another held. Rooms measured before then lack every rule that rests on it.

## Real radios

`npm run fleet:radios` runs one of those rooms on Android emulators, in real time. The room, the sessions and the app's
radio adapter run on the Mac, as they are; the module's own Kotlin (`apps/mobile/modules/nearby-link/android`) runs on
the emulators behind a small test app, and Bluetooth, Wi-Fi Direct and the hotspot are the emulators' own, which reach
each other. It needs a Mac with Android Studio and three virtual devices (tried with Android 15 and 16). It is not run in CI.

```sh
cd scripts/fleet/radios
./emulators.sh build                                        # the test app, from the module's Kotlin as it is now
./emulators.sh up <avd>:5580 <avd>:5582 <avd>:5584          # read-only copies: nothing in the avd changes
./emulators.sh put 5580 5582 5584
npm run fleet:radios -- 5580 5582 5584 --files=60 --turnS=20          # two phones take a book from a third
npm run fleet:radios -- 5580 5582 5584 --links=1 --fileKb=8000 --goneAtS=18   # a hotspot, and a phone vanishes mid-file
npm run fleet:radios -- 5580 5582 5584 --links=0 --fileKb=1 --docKb=900        # Bluetooth alone: documents, no files
npm run fleet:radios -- 5580 5582 5584 --files=60 --turnS=20 --modelled=1     # the same room in the simulator
./emulators.sh down
```

`--goneAtS` turns an emulator off in the middle of a session, which its partner hears nothing of (`--stopped=1` closes
LangQuest instead); start it again with `up` and `put` before the next run. `RADIOS_KOTLIN` builds the test app from
another copy of the Kotlin. A run ends with exit code 2 when a phone's test app ended by itself: it then says nothing of
the radios.

It shows how the radios' own code behaves with three phones: who can connect while two share, what a phone hears when
another vanishes, what a reopened connection does. It shows **nothing** about iPhones, range, other radios nearby, a
phone's own Bluetooth and Wi-Fi drivers, or real speed: a file here takes as long as the Mac needs. What it found is in
[nearby-stability-plan.md](./nearby-stability-plan.md), section 5.

## Where the code is

- `packages/sync/src/testing/`: the engine, Node only; the app never
  imports it.
  - `fakeServer.ts`: the in-memory server the client tests also use.
  - `virtualTime.ts`: simulated timers.
  - `random.ts`: seeded randomness.
  - `shapedTransport.ts`: a link around any `Transport`.
  - `fleet/links.ts`: link schedules.
  - `fleet/personas.ts`: coordinator, translator, reviewer, and what each
    takes back with `churn`.
  - `fleet/device.ts`: one phone: the app's `OrgSession` and
    `LanguageSession` on its database, its files (`SimFiles`), its link,
    realtime channels, the app opening and closing, and its numbers.
  - `fleet/fleet.ts`: the organization's making, the server's snapshot pass,
    realtime pokes per stream, membership changes, settling, agreement on
    each language and the organization, and the report.
- `packages/sync/src/sessionTimers.ts`: the clock and timers the sessions
  wait on; the platform's in the app.
- `scripts/fleet/`: the command (`run.ts`), the scenarios, the baselines
  (`baselines.ts`) and the nightly guard (`guard.ts`, `expected.json`).
- `scripts/fleet/room/`: rooms that share nearby: the radios (`air.ts`), a
  phone and its person (`phone.ts`), the room (`world.ts`), the numbers from
  the field (`field.ts`), the scenarios and the command.
- `scripts/fleet/radios/`: the same rooms on emulators: the test app
  (`app/Main.kt`), one emulator (`emulator.ts`), the radios and the clock the
  room is given (`radios.ts`), building and starting (`emulators.sh`).

## Limits

- **Apps are open all day unless a scenario says otherwise.** Only
  `orgWeek` closes them (`appOpen`); in the others, counts of syncs with no
  signal and of work lists are upper bounds.
- **The server's rules are the membership rules only.** The fake server
  holds who may write and read, listing, the organization's creation and
  grants. Not `validate_payload` (the client validates the same), invites
  and passes, the allowance for new organizations, API tokens, rate limits
  or the person's stream.
- **Audio is sizes, not files.** No hashing or decoding: those are the
  phone's own costs and need a device run. Source Bible audio and study
  guides are not downloaded.
- **`villageMonth` at its defaults runs for hours.** Its member at the
  nearby budget leaves 70,000 rows on every phone, and the `MemoryStore`
  sorts a stream's every row for each page it reads, so each fold of the log
  takes seconds: three simulated days took 840 s on an M5 Pro (954 s before
  the fleet ran the app's sessions). Run it with `--days` for a quicker
  look; it is not in the nightly guard.
- **Nearby moves files its own way.** The nearby scenarios move files
  between phones themselves (`fleet/nearby.ts`), not through the Android
  app's third transfer worker (`nearbyFiles`), so the language session's
  nearby file planning and marks are not run.
- **Personas are simple.** Translators record each assigned passage and
  re-record what is sent back; reviewers review submitted versions for
  one kind and sometimes leave a note. A person knows what reached their
  phone: the events it pulled, and after it adopts a server snapshot, the
  fold (`SimDevice.observeFold`). Until 2026-10-12 a phone that caught up
  through a snapshot told its person nothing of what was in it, so a
  translator whose phone first connected after the first snapshot never
  worked; the baselines were rerun with the fix. A synthetic language's snapshot is
  far smaller than a Bible's, so `--chunkKB` stands in for the number of
  pieces a large one has.
- **Phone storage is MemoryStore, not SQLite.** Commit costs on a device
  (audit item 1) do not show here.
