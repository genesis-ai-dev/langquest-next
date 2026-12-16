# Fleet baselines

Kind: report

Date: 2026-12-16. By: Carl Sauder, with Claude. Measured on an Apple M5 Pro
(48 GB, Node 24.22.3) with `npm run fleet:baselines`, at commit `7d9feafec`
(every fleet phone runs the app's own sessions, with their idle file work
cut) plus the change that has the organization stream poll every half hour
(`docs/decisions/2026-12-16-the-organization-stream-polls-every-half-hour.md`).
These are the numbers to compare against before and after the next
performance change. The sets from 2026-10-12 and before follow them.

Rerun them, or a subset, with:

```
npm run fleet:baselines
npm run fleet:baselines -- --only=slow --out=/tmp/fleet-after
npm run fleet:baselines -- --only=normalDay-default,orgWeek
npm run fleet:baselines -- --tables --out=/tmp/fleet-after
```

`--tables` runs nothing and writes the tables from the reports already in
`--out`: the large runs, half an hour or more each, can run side by side as
separate commands into one folder.

The configurations live in `scripts/fleet/baselines.ts`. Each runs in its own
process, one after another. What the scenarios model and what each column
means is in `fleet-simulation.md`.

## How to compare

- **Counts are exact.** Events, syncs, snapshots taken, pieces fetched,
  minutes and megabytes are the same on every run for a seed. A change to
  any of them means behaviour changed.
- **Real seconds are mostly the simulator.** Each simulated timer takes one
  turn of Node's event loop (`VirtualTime` waits with `setImmediate`), and on
  this Mac a turn takes about 12.5 µs of wall time for 1.5 µs of CPU: the
  thread sleeps in `kevent` each time. `village-default` takes 15.4 s of
  wall time and 7.6 s of CPU. Read the CPU columns for what phones spend;
  real seconds say how long a run takes, and they grow with the timers
  phones set, not only with the work.
- **Times are approximate.** Real seconds and CPU depend on the machine and
  what else it is doing. A rerun of `village-small` measured 31 ms of sync
  CPU while draining where the first run measured 21 ms. Compare the large
  runs, and rerun before reading a small difference as real.
- **Agreement must stay "yes".** Every phone ended with the server's state
  in every run of every set.
- **Three sets.** "Current" (2026-12-16) runs the app's sessions on every
  phone, with their idle file work cut and the organization stream polling
  every half hour, and is what the next change compares against. "Before the app's
  sessions" (2026-10-12) is today's code then, with every LAN-47 fix and the
  persona fix below. "Before LAN-47's fixes" is the first set, kept for the
  before-and-after sections that follow it. `-oldRule` runs use the snapshot rule from
  before decision 88; with the persona fix they come close to the first
  set's numbers but no longer match them exactly.
- **The persona fix (2026-10-12).** In the first set a phone that caught
  up through a server snapshot told its person nothing of what was in
  it, so a translator whose phone first connected after the first
  snapshot never worked. Its comparisons hold (both sides ran the same
  people), but it counts less work: `normalDay` appended 1,415 events
  where it now appends 1,842.
- **Runs with a different snapshot rule are close, not identical.** A
  phone that adopts a snapshot instead of pulling learns of the work at a
  different moment, so its persona acts at different moments, and events
  and syncs differ slightly between those pairs.

## Current (2026-12-16, the app's sessions on every phone, idle file work cut, the organization polled every half hour)

Each phone runs the app's `OrgSession` and `LanguageSession` against a
server that holds the organization's rules (`fleet-simulation.md`). On
2026-12-16 the sessions stopped doing file work they could not use: no
tick while offline, no second work list after a pass that moved nothing,
no download that cannot fit, no offline count of nothing new. Later that
day the organization stream's poll while its channel is up went from five
minutes to half an hour. Every run of the set ran, the large ones too.

- **Against the set made after the idle work was cut, the organization
  stream's syncs fell.** By about five in six where phones are online all
  day (`normalDay` 20,977 to 5,104; at 45 phones 57,590 to 17,995), and by
  a quarter in the village runs (`village-default` 15,561 to 11,809), whose
  phones spend days offline and sync then on the offline backoff. The pulls
  the server answered fell by 20 to 40 per cent (`normalDay` 41,907 to
  25,931). Events and language syncs moved by a few in a thousand, as a
  phone that syncs at another moment has its person act at another moment
  (`membership`'s refused work still reached the server within a minute
  of its person being put back). Real time moved little (`normalDay` 14.5
  to 13.4 s, at 45 phones 111 to 105 s).
- **The large runs ran again, the first time since 2026-10-12**, three at a
  time side by side (their real seconds include that). Every phone agreed
  with the server. `normalDay-131` took 2,605 s (59 s on 2026-10-12),
  `bump-large` 2,118 s (53 s), `slow-large` 2,237 s (54 s) and
  `village-large` 112 s (11 s). In the runs online all day, 83 to 85 per
  cent of that is file work: one work list cost about 1 ms at 3,000
  passages, against 0.03 to 0.12 ms at 1,000 to 1,200, and one offline
  count 1.1 to 1.5 ms (`fleet-simulation.md`, What it found). In
  `village-large` the phones spend most of the month offline, where they
  make no work lists, and most of its 112 s is the simulator waiting (How
  to compare).

- **Against 2026-12-15, only the idle work moved.** Events, syncs,
  snapshots, propagation and agreement are the same in every run. Work
  lists fell by half or more where phones are online all day (`normalDay` 566,081
  to 238,748; at 45 phones 1,692,061 to 640,118) and by about nine in ten
  where they spend days offline (`village-default` 785,729 to 77,422).
  Offline counts are new in the report (at 45 phones, 35,283 for 11.3 s
  of CPU; about 74,000 for 28 s before, by a profile). `orgWeek` makes no
  download that cannot fit (79,072 failed downloads to 65), and the same
  1,710 land. Real time fell with them: `normalDay` 18.8 to 14.5 s,
  `village-default` 43.9 to 14.4 s, at 45 phones 154 to 111 s.

Against the 2026-10-12 set:

- **Runs with no audio take 2 to 13 times as long as they did**
  (`normalDay` 2.2 to 13.4 s, `village-default` 2.2 to 14.4 s, at 45 phones
  8.4 to 105 s), and the heap is larger; the large runs 10 to 45 times
  (above). Their phones now run the transfer
  workers every minute while online, as phones with audio already did, and
  count what is kept offline after each change; both cost in proportion to
  the language's size (`fleet-simulation.md`, What it found). Runs with
  audio changed less (`normalDay-audio` 60.9 to 19 s, `village-audio`
  47.1 to 38 s).
- **Counts moved little.** Language syncs and events are within a few per
  cent. Append calls to drain a village's backlog went from 5 to 10 (small)
  and 20 to 30 (default); it still drained within a minute. The
  organization stream's syncs are new: about as many as the language's
  while it polled every five minutes, a fifth to three quarters of them
  since it polls every half hour. Refolds fell (`refold-default` 496 to 302; one refold while
  unlisted, not 120): the client no longer folds again for events refused
  again as not listed. These sets also differ by two months of changes on
  `main`, not only by the fleet's.
- **Snapshot outcomes have new names.** What 2026-10-12 counted as `stale`
  (the snapshot moved on during the download) is `moved` now, and a
  download that failed part-way is `cut_short`.
- **Every run's counts repeat exactly.** Two runs of the 2026-12-15 set gave
  the same counts; real seconds and CPU moved by a few per cent.

### Audio (runs with --audio=1)

| Run | Recorded | Lost | MB up | MB down | Failed transfers | To server p50 min | To server p95 min | Playable elsewhere p50 min | Playable elsewhere p95 min | Work lists | Work-list CPU s |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| normalDay-audio | 1,102 | 0 | 133 | 667 | 68 | 0.03 | 3,071 | 0.13 | 3,147 | 259,527 | 5.75 |
| village-audio | 3,637 | 0 | 432 | 2,594 | 70 | 15,457 | 19,929 | 15,461 | 19,932 | 94,178 | 11.84 |
| orgWeek-default | 1,136 | 0 | 140 | 210 | 65 | 0.03 | 2,496 | 116 | 4,439 | 34,983 | 1.41 |

### The organization, the apps and the transfer workers (every run)

| Run | Org events | Org syncs | Language syncs | Reads refused | Events refused | App opens | Hours open a day | Work lists | Work-list CPU s | Offline counts | Count CPU s |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| normalDay-default | 21 | 5,104 | 24,773 | 1 | 0 | 0 | 24 | 238,254 | 2.58 | 5,646 | 0.52 |
| normalDay-45 | 52 | 17,995 | 84,523 | 1 | 0 | 0 | 24 | 639,606 | 52.38 | 35,200 | 10.78 |
| normalDay-131 | 138 | 55,769 | 378,586 | 1 | 0 | 0 | 24 | 2,005,307 | 1,813 | 241,491 | 355 |
| normalDay-audio | 21 | 5,106 | 34,186 | 1 | 0 | 0 | 24 | 259,527 | 5.75 | 10,690 | 1.08 |
| village-small | 16 | 3,217 | 5,287 | 1 | 0 | 0 | 24 | 33,507 | 0.16 | 327 | 0.04 |
| village-default | 24 | 11,809 | 16,161 | 1 | 0 | 0 | 24 | 77,321 | 0.87 | 1,316 | 0.38 |
| village-large | 73 | 90,207 | 100,137 | 1 | 0 | 0 | 24 | 297,464 | 6.56 | 3,920 | 6.23 |
| village-audio | 24 | 11,809 | 24,904 | 1 | 0 | 0 | 24 | 94,178 | 11.84 | 5,559 | 5.9 |
| bump-default | 21 | 3,061 | 26,928 | 1 | 0 | 14 | 24 | 229,527 | 7.31 | 12,323 | 1.37 |
| bump-oldRule | 21 | 3,061 | 26,928 | 1 | 0 | 14 | 24 | 229,527 | 7.42 | 12,318 | 1.39 |
| bump-slow5KBps | 21 | 3,045 | 26,938 | 1 | 0 | 14 | 24 | 229,537 | 7.23 | 12,112 | 1.37 |
| bump-slow5KBps-oldRule | 21 | 3,049 | 26,884 | 1 | 0 | 14 | 24 | 229,469 | 7.16 | 12,141 | 1.33 |
| bump-large | 73 | 14,373 | 340,799 | 1 | 0 | 66 | 24 | 1,505,243 | 1,509 | 266,314 | 289 |
| bump-large-oldRule | 73 | 14,378 | 342,055 | 1 | 0 | 66 | 24 | 1,507,628 | 1,535 | 267,487 | 298 |
| slow-default | 21 | 2,996 | 26,489 | 1 | 0 | 3 | 24 | 228,702 | 7.3 | 11,826 | 1.4 |
| slow-oldRule | 21 | 2,999 | 26,608 | 1 | 0 | 3 | 24 | 228,981 | 7.36 | 11,892 | 1.45 |
| slow-8KBps-256KB | 21 | 2,994 | 26,564 | 1 | 0 | 3 | 24 | 228,841 | 7.09 | 11,938 | 1.39 |
| slow-large | 73 | 14,119 | 343,830 | 1 | 0 | 5 | 24 | 1,511,632 | 1,604 | 272,130 | 309 |
| slow-large-oldRule | 73 | 14,125 | 343,686 | 1 | 0 | 5 | 24 | 1,512,197 | 1,587 | 272,399 | 299 |
| refold-default | 21 | 2,064 | 18,237 | 1 | 24,000 | 0 | 24 | 157,140 | 3.03 | 8,075 | 0.61 |
| refold-large | 40 | 4,872 | 69,131 | 1 | 24,000 | 0 | 24 | 421,419 | 51.11 | 46,688 | 10.14 |
| membership-default | 19 | 1,189 | 8,314 | 37 | 73 | 0 | 24 | 83,897 | 0.46 | 2,082 | 0.1 |
| orgWeek-default | 24 | 3,362 | 8,095 | 1 | 0 | 1,032 | 2.84 | 34,983 | 1.41 | 3,872 | 0.25 |

### normalDay

| Run | Phones | Passages | Sim days | Real s | Heap MB | Events | Syncs | Sync CPU s | Sync CPU p95 ms | Refolds | MB down | Reach server p95 min | Reach others p95 min | Agree |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| normalDay-default | 14 | 300 | 7 | 13.45 | 230 | 1,846 | 24,773 | 0.8 | 0.06 | 0 | 10.53 | 2,946 | 3,415 | yes |
| normalDay-45 | 45 | 1,000 | 7 | 105 | 1,108 | 5,677 | 84,523 | 4.8 | 0.12 | 0 | 101 | 2,933 | 3,409 | yes |
| normalDay-131 | 131 | 3,000 | 7 | 2,605 | 8,032 | 16,588 | 378,586 | 68.8 | 0.38 | 0 | 852 | 2,916 | 3,205 | yes |
| normalDay-audio | 14 | 300 | 7 | 19 | 138 | 2,957 | 34,186 | 1.1 | 0.08 | 0 | 15.69 | 2,884 | 3,267 | yes |

### villageReconnect

| Run | Phones | Passages | Sim days | Real s | Heap MB | Events | Syncs | Sync CPU s | Sync CPU p95 ms | Refolds | MB down | Reach server p95 min | Reach others p95 min | Agree |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| village-small | 9 | 300 | 7.29 | 3.9 | 48 | 1,213 | 5,287 | 0.2 | 0.1 | 0 | 4.89 | 9,903 | 9,903 | yes |
| village-default | 17 | 1,200 | 14.29 | 14.4 | 251 | 4,835 | 16,161 | 1.2 | 0.11 | 0 | 36.77 | 19,871 | 19,863 | yes |
| village-large | 66 | 3,000 | 28.29 | 112 | 3,130 | 12,080 | 100,137 | 11.7 | 0.15 | 0 | 360 | 40,100 | 40,109 | yes |
| village-audio | 17 | 1,200 | 14.3 | 37.95 | 231 | 8,472 | 24,904 | 2.2 | 0.14 | 0 | 58.42 | 19,871 | 19,863 | yes |

| Run | Backlog at reconnect | Minutes to drain | Append calls to drain | Sync CPU while draining, total ms | p95 ms | max ms |
| --- | --- | --- | --- | --- | --- | --- |
| village-small | 900 | 1 | 10 | 30.15 | 3.47 | 3.47 |
| village-default | 3,600 | 1 | 31 | 255 | 8.02 | 16.39 |
| village-large | 9,000 | 1 | 82 | 3,156 | 13.42 | 30.36 |
| village-audio | 3,600 | 1 | 31 | 1,220 | 0.17 | 18.49 |

### reducerBump

| Run | Phones | Passages | Sim days | Real s | Heap MB | Events | Syncs | Sync CPU s | Sync CPU p95 ms | Refolds | MB down | Reach server p95 min | Reach others p95 min | Agree |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| bump-default | 14 | 600 | 4.38 | 18.73 | 190 | 2,656 | 26,928 | 1.2 | 0.08 | 0 | 24.46 | 0.01 | 0.16 | yes |
| bump-oldRule | 14 | 600 | 4.38 | 20.59 | 212 | 2,656 | 26,928 | 1.2 | 0.09 | 0 | 24.41 | 0.01 | 0.16 | yes |
| bump-slow5KBps | 14 | 600 | 4.38 | 18.93 | 284 | 2,621 | 26,938 | 1.3 | 0.09 | 0 | 24.11 | 0.02 | 0.59 | yes |
| bump-slow5KBps-oldRule | 14 | 600 | 4.38 | 20.17 | 144 | 2,618 | 26,884 | 1.2 | 0.09 | 0 | 25.54 | 0.02 | 0.59 | yes |
| bump-large | 66 | 3,000 | 4.38 | 2,118 | 4,841 | 13,042 | 340,799 | 71.5 | 0.45 | 0 | 564 | 0.03 | 0.34 | yes |
| bump-large-oldRule | 66 | 3,000 | 4.38 | 2,180 | 4,872 | 13,050 | 342,055 | 75.3 | 0.43 | 0 | 597 | 0.03 | 0.34 | yes |

| Run | Cold starts | Never caught up | Worst minutes | Snapshots ok | Cut short | Moved | Stale | Snapshot pieces fetched | Snapshots taken |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| bump-default | 14 | 0 | 0.8 | 13 | 2 | 0 | 0 | 39 | 38 |
| bump-oldRule | 14 | 0 | 0.8 | 13 | 2 | 0 | 0 | 39 | 364 |
| bump-slow5KBps | 14 | 0 | 2.33 | 13 | 3 | 0 | 0 | 222 | 38 |
| bump-slow5KBps-oldRule | 14 | 0 | 4.78 | 11 | 2 | 2 | 0 | 226 | 345 |
| bump-large | 66 | 0 | 2.73 | 65 | 13 | 0 | 0 | 719 | 55 |
| bump-large-oldRule | 66 | 0 | 6.54 | 57 | 13 | 12 | 0 | 734 | 397 |

### slowLink

| Run | Phones | Passages | Sim days | Real s | Heap MB | Events | Syncs | Sync CPU s | Sync CPU p95 ms | Refolds | MB down | Reach server p95 min | Reach others p95 min | Agree |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| slow-default | 14 | 1,200 | 4.38 | 18.97 | 371 | 3,212 | 26,489 | 1.3 | 0.09 | 0 | 20.64 | 0.02 | 0.05 | yes |
| slow-oldRule | 14 | 1,200 | 4.38 | 21.43 | 263 | 3,220 | 26,608 | 1.3 | 0.09 | 0 | 22.19 | 0.02 | 0.05 | yes |
| slow-8KBps-256KB | 14 | 1,200 | 4.38 | 18.63 | 288 | 3,234 | 26,564 | 1.2 | 0.09 | 0 | 20.78 | 0.02 | 0.05 | yes |
| slow-large | 66 | 3,000 | 4.38 | 2,237 | 2,234 | 13,125 | 343,830 | 68.1 | 0.39 | 0 | 393 | 0.03 | 0.08 | yes |
| slow-large-oldRule | 66 | 3,000 | 4.38 | 2,220 | 2,159 | 13,115 | 343,686 | 68.7 | 0.38 | 0 | 403 | 0.03 | 0.08 | yes |

| Run | Snapshot KB at join | Joiner minutes | Joiner MB down | Joiner snapshot outcomes | Snapshots taken |
| --- | --- | --- | --- | --- | --- |
| slow-default | 615 | 6, 10, 6 | 0.9, 0.9, 0.9 | cut_short+ok, cut_short+ok, cut_short+ok | 38 |
| slow-oldRule | 629 | 10, 10, 10 | 1.4, 1.4, 1.4 | moved, moved, moved | 361 |
| slow-8KBps-256KB | 615 | 1, 1, 1 | 0.9, 0.9, 0.9 | ok, ok, ok | 38 |
| slow-large | 2,809 | 24, 25, 24, 25, 26 | 4, 4, 4, 4, 4 | cut_short+ok, cut_short+ok, cut_short+ok, cut_short+ok, cut_short+ok | 54 |
| slow-large-oldRule | 2,818 | 42, 45, 44, 40, 51 | 5.8, 6.3, 5.8, 5.8, 6.4 | moved, cut_short+moved+moved, moved, moved, cut_short+moved+moved | 397 |

### refoldTriggers

| Run | Phones | Passages | Sim days | Real s | Heap MB | Events | Syncs | Sync CPU s | Sync CPU p95 ms | Refolds | MB down | Reach server p95 min | Reach others p95 min | Agree |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| refold-default | 14 | 300 | 3 | 11.15 | 238 | 1,638 | 18,237 | 1.6 | 0.09 | 317 | 10.08 | 600 | 600 | yes |
| refold-large | 33 | 1,200 | 3 | 92.42 | 414 | 4,568 | 69,131 | 6.3 | 0.11 | 784 | 530 | 600 | 600 | yes |

| Run | Hours unlisted | Refolds while unlisted | Worst phone | Redactions | Refolds after listing | Per phone | Sync CPU after listing, ms | Empty snapshot lookups |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| refold-default | 10 | 1 | 1 | 21 | 316 | 23 | 1,536 | 1,681 |
| refold-large | 10 | 1 | 1 | 23 | 1,410 | 43 | 6,212 | 3,961 |

### membership

| Run | Phones | Passages | Sim days | Real s | Heap MB | Events | Syncs | Sync CPU s | Sync CPU p95 ms | Refolds | MB down | Reach server p95 min | Reach others p95 min | Agree |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| membership-default | 8 | 120 | 3 | 3.71 | 48 | 778 | 8,314 | 0.2 | 0.06 | 9 | 2.77 | 187 | 300 | yes |

| Run | Translator's events refused while out | Reviewer's | Reads refused | Minutes after being put back until all on the server | Lost |
| --- | --- | --- | --- | --- | --- |
| membership-default | 42 | 31 | 37 | 0, 0 | 0 |

### orgWeek

| Run | Phones | Passages | Sim days | Real s | Heap MB | Events | Syncs | Sync CPU s | Sync CPU p95 ms | Refolds | MB down | Reach server p95 min | Reach others p95 min | Agree |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| orgWeek-default | 13 | 200 | 7 | 6.03 | 145 | 3,148 | 8,095 | 0.4 | 0.15 | 0 | 9.74 | 1,696 | 2,904 | yes |

| Run | Taken back | App opens | Files freed | MB freed | Fetched again | Downloads with no room | Found gone on the server | Audio lost |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| orgWeek-default | 34 TakeArchived, 23 BlobInvalidated, 23 UnitHidden, 15 ReviewWithdrawn, 12 NoteWithdrawn | 1,032 | 359 | 44.1 | 136 | 0 | 23 | 0 |

## Before the app's sessions (2026-10-12, after LAN-47's fixes, with the persona fix and audio)

### Audio (runs with --audio=1)

| Run | Recorded | Lost | MB up | MB down | Failed transfers | To server p50 min | To server p95 min | Playable elsewhere p50 min | Playable elsewhere p95 min | Work lists | Work-list CPU s |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| normalDay-audio | 1,105 | 0 | 134 | 669 | 68 | 0.08 | 3,093 | 0.3 | 3,145 | 581,439 | 48.02 |
| village-audio | 3,637 | 0 | 432 | 2,594 | 130 | 15,422 | 19,923 | 15,427 | 19,930 | 790,156 | 21.29 |

### normalDay

| Run | Phones | Passages | Sim days | Real s | Heap MB | Events | Syncs | Sync CPU s | Sync CPU p95 ms | Refolds | MB down | Reach server p95 min | Reach others p95 min | Agree |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| normalDay-default | 14 | 300 | 7 | 2.2 | 49 | 1,842 | 24,876 | 0.6 | 0.05 | 0 | 9.97 | 2,943 | 3,278 | yes |
| normalDay-45 | 45 | 1,000 | 7 | 8.4 | 274 | 5,684 | 84,790 | 2.4 | 0.06 | 0 | 95.98 | 2,942 | 3,437 | yes |
| normalDay-131 | 131 | 3,000 | 7 | 59.2 | 2,778 | 16,563 | 377,944 | 26.6 | 0.15 | 0 | 810 | 2,908 | 3,193 | yes |
| normalDay-audio | 14 | 300 | 7 | 60.9 | 126 | 2,959 | 34,109 | 0.9 | 0.06 | 0 | 15.19 | 2,909 | 3,269 | yes |

### villageReconnect

| Run | Phones | Passages | Sim days | Real s | Heap MB | Events | Syncs | Sync CPU s | Sync CPU p95 ms | Refolds | MB down | Reach server p95 min | Reach others p95 min | Agree |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| village-small | 9 | 300 | 7.29 | 0.46 | 34 | 1,213 | 5,289 | 0.1 | 0.03 | 0 | 4.65 | 9,886 | 9,887 | yes |
| village-default | 17 | 1,200 | 14.29 | 2.19 | 120 | 4,835 | 16,206 | 0.8 | 0.06 | 0 | 35.15 | 19,858 | 19,858 | yes |
| village-large | 66 | 3,000 | 28.29 | 11.33 | 755 | 12,080 | 100,130 | 3.5 | 0.02 | 0 | 343 | 40,114 | 40,114 | yes |
| village-audio | 17 | 1,200 | 14.3 | 47.14 | 139 | 8,472 | 23,271 | 1.3 | 0.1 | 0 | 56.8 | 19,858 | 19,858 | yes |

| Run | Backlog at reconnect | Minutes to drain | Append calls to drain | Sync CPU while draining, total ms | p95 ms | max ms |
| --- | --- | --- | --- | --- | --- | --- |
| village-small | 900 | 1 | 5 | 21.27 | 2.99 | 2.99 |
| village-default | 3,600 | 1 | 20 | 186 | 6.21 | 12.18 |
| village-large | 9,000 | 1 | 80 | 1,842 | 7.67 | 16.71 |
| village-audio | 3,600 | 1 | 20 | 560 | 0.27 | 11.88 |

### reducerBump

Measured when the scenario modelled the update as a reinstall with an empty store; it now keeps each phone's store (decision 110), and `--keepStore=0` gives the old model. On 2026-10-15 `bump-default` kept-store came to 2,595 events, 22.51 MB down, every phone agreeing.

| Run | Phones | Passages | Sim days | Real s | Heap MB | Events | Syncs | Sync CPU s | Sync CPU p95 ms | Refolds | MB down | Reach server p95 min | Reach others p95 min | Agree |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| bump-default | 14 | 600 | 4.38 | 2.62 | 65 | 2,578 | 26,893 | 0.8 | 0.06 | 0 | 22.42 | 0.01 | 0.15 | yes |
| bump-oldRule | 14 | 600 | 4.38 | 3.58 | 112 | 2,610 | 27,026 | 0.8 | 0.06 | 0 | 22.57 | 0.01 | 0.15 | yes |
| bump-slow5KBps | 14 | 600 | 4.38 | 2.65 | 73 | 2,616 | 26,949 | 0.8 | 0.06 | 0 | 22.79 | 0.02 | 0.54 | yes |
| bump-slow5KBps-oldRule | 14 | 600 | 4.38 | 3.64 | 141 | 2,646 | 27,115 | 0.8 | 0.06 | 0 | 23.45 | 0.02 | 0.54 | yes |
| bump-large | 66 | 3,000 | 4.38 | 52.59 | 1,086 | 12,979 | 339,006 | 28.1 | 0.18 | 0 | 538 | 0.03 | 0.32 | yes |
| bump-large-oldRule | 66 | 3,000 | 4.38 | 59.3 | 984 | 13,025 | 339,597 | 28.6 | 0.18 | 0 | 565 | 0.03 | 0.32 | yes |

| Run | Cold starts | Never caught up | Worst minutes | Snapshots ok | Snapshots stale | Snapshot pieces fetched | Snapshots taken |
| --- | --- | --- | --- | --- | --- | --- | --- |
| bump-default | 14 | 0 | 0.77 | 14 | 0 | 41 | 38 |
| bump-oldRule | 14 | 0 | 0.77 | 14 | 0 | 43 | 356 |
| bump-slow5KBps | 14 | 0 | 2.73 | 14 | 0 | 240 | 38 |
| bump-slow5KBps-oldRule | 14 | 0 | 3.7 | 13 | 1 | 230 | 358 |
| bump-large | 66 | 0 | 3.52 | 66 | 0 | 731 | 54 |
| bump-large-oldRule | 66 | 0 | 6.81 | 59 | 7 | 717 | 397 |

### slowLink

| Run | Phones | Passages | Sim days | Real s | Heap MB | Events | Syncs | Sync CPU s | Sync CPU p95 ms | Refolds | MB down | Reach server p95 min | Reach others p95 min | Agree |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| slow-default | 14 | 1,200 | 4.38 | 2.81 | 130 | 3,249 | 26,720 | 0.9 | 0.07 | 0 | 19.93 | 0.01 | 0.04 | yes |
| slow-oldRule | 14 | 1,200 | 4.38 | 4.14 | 113 | 3,223 | 26,516 | 0.9 | 0.07 | 0 | 23.56 | 0.01 | 0.04 | yes |
| slow-8KBps-256KB | 14 | 1,200 | 4.38 | 2.79 | 100 | 3,239 | 26,671 | 0.8 | 0.07 | 0 | 19.87 | 0.01 | 0.04 | yes |
| slow-large | 66 | 3,000 | 4.38 | 54.28 | 793 | 13,180 | 344,841 | 29.3 | 0.19 | 0 | 376 | 0.03 | 0.06 | yes |
| slow-large-oldRule | 66 | 3,000 | 4.38 | 61.05 | 734 | 13,183 | 345,369 | 29.8 | 0.19 | 0 | 388 | 0.03 | 0.06 | yes |

| Run | Snapshot KB at join | Joiner minutes | Joiner MB down | Joiner snapshot outcomes | Snapshots taken |
| --- | --- | --- | --- | --- | --- |
| slow-default | 614 | 6, 5, 6 | 0.8, 0.8, 0.8 | ok, ok, ok | 38 |
| slow-oldRule | 624 | 14, 14, 29 | 1.8, 1.9, 2.7 | stale, stale, stale | 351 |
| slow-8KBps-256KB | 614 | 2, 1, 2 | 0.8, 0.8, 0.8 | ok, ok, ok | 38 |
| slow-large | 2,727 | 25, 24, 26, 26, 25 | 3.9, 3.9, 3.9, 3.9, 3.9 | ok, ok, ok, ok, ok | 55 |
| slow-large-oldRule | 2,738 | 48, 43, 45, 48, 43 | 6.6, 6.1, 6, 6.6, 6.1 | stale, stale, stale, stale, stale | 397 |

### refoldTriggers

| Run | Phones | Passages | Sim days | Real s | Heap MB | Events | Syncs | Sync CPU s | Sync CPU p95 ms | Refolds | MB down | Reach server p95 min | Reach others p95 min | Agree |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| refold-default | 14 | 300 | 3 | 2.58 | 38 | 1,637 | 18,381 | 1.2 | 0.07 | 496 | 9.53 | 600 | 600 | yes |
| refold-large | 33 | 1,200 | 3 | 10.65 | 393 | 4,597 | 69,407 | 5.5 | 0.07 | 903 | 537 | 600 | 600 | yes |

| Run | Hours unlisted | Refolds while unlisted | Worst phone | Redactions | Refolds after listing | Per phone | Sync CPU after listing, ms | Empty snapshot lookups |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| refold-default | 10 | 120 | 120 | 25 | 376 | 27 | 1,139 | 1,681 |
| refold-large | 10 | 120 | 120 | 23 | 1,410 | 43 | 5,186 | 3,961 |

## Before LAN-47's fixes

### normalDay

| Run | Phones | Passages | Sim days | Real s | Heap MB | Events | Syncs | Sync CPU s | Sync CPU p95 ms | Refolds | MB down | Reach server p95 min | Reach others p95 min | Agree |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| normalDay-default | 14 | 300 | 7 | 2.71 | 44 | 1,415 | 32,288 | 0.5 | 0.04 | 0 | 7.29 | 0.01 | 2,829 | yes |
| normalDay-45 | 45 | 1,000 | 7 | 10.96 | 260 | 4,018 | 116,895 | 2.5 | 0.06 | 0 | 62.92 | 150 | 2,768 | yes |
| normalDay-131 | 131 | 3,000 | 7 | 60.46 | 1,778 | 11,402 | 461,226 | 21.4 | 0.13 | 0 | 511 | 170 | 2,754 | yes |

### villageReconnect

| Run | Phones | Passages | Sim days | Real s | Heap MB | Events | Syncs | Sync CPU s | Sync CPU p95 ms | Refolds | MB down | Reach server p95 min | Reach others p95 min | Agree |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| village-small | 9 | 300 | 7.29 | 1.25 | 28 | 1,213 | 19,126 | 0.2 | 0.02 | 0 | 4.65 | 9,886 | 9,886 | yes |
| village-default | 17 | 1,200 | 14.29 | 6.34 | 137 | 4,835 | 70,802 | 1.7 | 0.04 | 0 | 35.15 | 19,853 | 19,853 | yes |
| village-large | 66 | 3,000 | 28.29 | 39.29 | 774 | 12,080 | 540,118 | 6.6 | 0.02 | 0 | 343 | 40,115 | 40,116 | yes |

| Run | Backlog at reconnect | Minutes to drain | Append calls to drain | Sync CPU while draining, total ms | p95 ms | max ms |
| --- | --- | --- | --- | --- | --- | --- |
| village-small | 900 | 1 | 5 | 20.6 | 2.7 | 2.7 |
| village-default | 3,600 | 1 | 20 | 174 | 5.96 | 11.28 |
| village-large | 9,000 | 1 | 81 | 1,728 | 6.52 | 16.09 |

### reducerBump

| Run | Phones | Passages | Sim days | Real s | Heap MB | Events | Syncs | Sync CPU s | Sync CPU p95 ms | Refolds | MB down | Reach server p95 min | Reach others p95 min | Agree |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| bump-default | 14 | 600 | 4.38 | 3.54 | 139 | 2,610 | 27,026 | 0.8 | 0.06 | 0 | 22.57 | 0.01 | 0.15 | yes |
| bump-minNew200 | 14 | 600 | 4.38 | 2.54 | 68 | 2,595 | 26,944 | 0.8 | 0.05 | 0 | 22.63 | 0.01 | 0.15 | yes |
| bump-slow5KBps | 14 | 600 | 4.38 | 3.67 | 114 | 2,646 | 27,115 | 0.8 | 0.06 | 0 | 23.45 | 0.02 | 0.54 | yes |
| bump-slow5KBps-minNew200 | 14 | 600 | 4.38 | 2.54 | 89 | 2,633 | 27,017 | 0.8 | 0.05 | 0 | 23.07 | 0.02 | 0.54 | yes |
| bump-large | 66 | 3,000 | 4.38 | 60.46 | 1,169 | 13,045 | 340,327 | 29.6 | 0.18 | 0 | 571 | 0.03 | 0.33 | yes |

| Run | Cold starts | Never caught up | Worst minutes | Snapshots ok | Snapshots stale | Snapshot pieces fetched | Snapshots taken |
| --- | --- | --- | --- | --- | --- | --- | --- |
| bump-default | 14 | 0 | 0.77 | 14 | 0 | 43 | 356 |
| bump-minNew200 | 14 | 0 | 0.77 | 14 | 0 | 28 | 10 |
| bump-slow5KBps | 14 | 0 | 3.7 | 13 | 1 | 230 | 358 |
| bump-slow5KBps-minNew200 | 14 | 0 | 2.77 | 14 | 0 | 226 | 10 |
| bump-large | 66 | 0 | 7.13 | 57 | 9 | 704 | 398 |

### slowLink

| Run | Phones | Passages | Sim days | Real s | Heap MB | Events | Syncs | Sync CPU s | Sync CPU p95 ms | Refolds | MB down | Reach server p95 min | Reach others p95 min | Agree |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| slow-default | 14 | 1,200 | 4.38 | 4.09 | 137 | 3,223 | 26,516 | 0.9 | 0.07 | 0 | 23.56 | 0.01 | 0.04 | yes |
| slow-minNew200 | 14 | 1,200 | 4.38 | 2.65 | 76 | 3,249 | 26,720 | 0.8 | 0.07 | 0 | 19.95 | 0.01 | 0.04 | yes |
| slow-8KBps-256KB | 14 | 1,200 | 4.38 | 4.04 | 76 | 3,239 | 26,671 | 0.8 | 0.07 | 0 | 19.85 | 0.01 | 0.04 | yes |
| slow-large | 66 | 3,000 | 4.38 | 59.54 | 999 | 13,070 | 341,897 | 28.8 | 0.18 | 0 | 384 | 0.03 | 0.06 | yes |

| Run | Snapshot KB at join | Joiner minutes | Joiner MB down | Joiner snapshot outcomes | Snapshots taken |
| --- | --- | --- | --- | --- | --- |
| slow-default | 624 | 14, 14, 29 | 1.8, 1.9, 2.7 | stale, stale, stale | 351 |
| slow-minNew200 | 596 | 6, 6, 6 | 0.9, 0.9, 0.9 | ok, ok, ok | 10 |
| slow-8KBps-256KB | 624 | 2, 1, 2 | 0.8, 0.8, 0.8 | ok, ok, ok | 352 |
| slow-large | 2,736 | 43, 48, 42, 43, 51 | 5.8, 6.5, 6, 6, 6.4 | stale, stale, stale, stale, stale+stale | 397 |

### refoldTriggers

| Run | Phones | Passages | Sim days | Real s | Heap MB | Events | Syncs | Sync CPU s | Sync CPU p95 ms | Refolds | MB down | Reach server p95 min | Reach others p95 min | Agree |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| refold-default | 14 | 300 | 3 | 2.74 | 52 | 1,638 | 18,153 | 1 | 0.06 | 436 | 9.55 | 600 | 600 | yes |
| refold-large | 33 | 1,200 | 3 | 286 | 441 | 4,632 | 142,923 | 236 | 5.3 | 74,271 | 901 | 600 | 600 | yes |

| Run | Hours unlisted | Refolds while unlisted | Worst phone | Redactions | Refolds after listing | Per phone | Sync CPU after listing, ms | Empty snapshot lookups |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| refold-default | 10 | 120 | 120 | 21 | 316 | 23 | 993 | 1,705 |
| refold-large | 10 | 73,555 | 73,555 | 21 | 1,277 | 39 | 13,064 | 77,460 |

## Core and server benchmarks

`npm run bench:core`, synthetic language (per passage: a unit, two
recordings and takes, two submissions, four reviews, two notes), median of
five runs:

| Passages | Events | Fold ms | Rebuild per publish ms | offlineSummary ms | Snapshot KB | Snapshot KB by key |
| --- | --- | --- | --- | --- | --- | --- |
| 1,200 | 15,635 | 31.3 | 8 | 38.45 | 3,369 | recordings 931, takes 804, kindReviews 802, notes 454, submissions 236, units 142 |
| 5,000 | 65,130 | 125.74 | 36.48 | 582.91 | 14,195 | recordings 3,897, kindReviews 3,393, takes 3,371, notes 1,931, submissions 996, units 606 |

`npm run bench:server`, local Postgres, an empty organization (the best
case for every lookup), one transaction rolled back:

| Measure | ms |
| --- | --- |
| append 200 UnitAdded | 19.3, 16.9, 17.9, 16.3, 16.2 |
| append 200 RecordingAdded | 27, 26.6, 27.7, 31.9, 32.8 |
| pull 500 events | 0.7 |
| put_snapshot | 122.5 |
| get_snapshot_meta | 122.5 |
| get_snapshot_chunk (first, middle, last) | 61.7, 69.1, 77.5 |

## After item 5: the snapshot schedule and retention (decision 88)

Same seeds, same machine, `npm run fleet:baselines -- --only=bump` and
`--only=slow`. Each pair runs the new rule and the rule before it.

| Run | Rule | Snapshots stale | Worst cold start, min | Snapshots written | MB down |
| --- | --- | --- | --- | --- | --- |
| `bump-default` | new | 0 | 0.77 | 38 | 22.42 |
| `bump-oldRule` | old | 0 | 0.77 | 356 | 22.57 |
| `bump-slow5KBps` | new | 0 | 2.73 | 38 | 22.79 |
| `bump-slow5KBps-oldRule` | old | 1 | 3.7 | 358 | 23.45 |
| `bump-large` | new | 0 | 3.69 | 54 | 541 |
| `bump-large-oldRule` | old | 9 | 7.13 | 398 | 571 |

| Run | Rule | Joiner minutes | Joiner MB down | Joiner snapshots |
| --- | --- | --- | --- | --- |
| `slow-default` (1,200 passages) | new | 6, 5, 6 | 0.8 each | ok, ok, ok |
| `slow-oldRule` | old | 14, 14, 29 | 1.8, 1.9, 2.7 | stale, stale, stale |
| `slow-large` (3,000 passages) | new | 26, 27, 27, 25, 25 | 3.8 each | all ok |
| `slow-large-oldRule` | old | 43, 48, 42, 43, 51 | 5.8 to 6.5 | all stale (one twice) |

At 2 KB/s a 2.7 MB snapshot takes about 23 minutes to download, so 25 to
27 minutes is close to what the link allows.

## After item 4: snapshot pieces stored once (decision 89)

`npm run bench:server`, the same 14 MB snapshot of 55 pieces:

| Measure | Before, ms | After, ms |
| --- | --- | --- |
| `put_snapshot` | 122.5 | 335.8 |
| `get_snapshot_meta` | 122.5 | 0.5 |
| `get_snapshot_chunk` (first, middle, last) | 61.7, 69.1, 77.5 | 0.3, 0.1, 0.1 |

A full download goes from about 4 s of database time to under 10 ms. The
fleet's fake server already served pieces from memory, so its numbers do
not change.

## After item 6: offline planning indexed

`npm run bench:core`, `offlineSummary`:

| Passages | Before, ms | After, ms |
| --- | --- | --- |
| 1,200 | 38.45 | 4.63 |
| 5,000 | 582.91 | 21.06 |

## After item 8 (in part): one poke per push, one index fewer

`npm run bench:server`:

| Measure | Before | After |
| --- | --- | --- |
| Realtime messages per 200-event push | 200 | 1 |
| Append 200 units, ms | 15.3 to 17.2 | 12.7 to 14.5 |
| Append 200 recordings, ms | 26.6 to 29.1 | 22.3 to 26.8 |

## What these show

- **The phones' own work (2026-12-15, cut 2026-12-16):** with the app's
  sessions, a phone spent more CPU working out which files to move than
  syncing, with no files to move: at 45 phones and 1,000 passages, 74 s of
  work lists and 28 s of offline recounts against 5.3 s of syncing in a
  week (`fleet-simulation.md`, What it found). After the cut, 54 s and
  11 s: what is left is an online phone's minute tick, the catch-all, and
  counts after real changes. The large runs show the rest grows faster
  than the language: about 1 ms a work list at 3,000 passages, and file
  work 83 to 85 per cent of the runs online all day.
- **The organization stream (2026-12-16):** polled every five minutes while
  its channel was up, it was pulled nearly as often as the language for a
  few events a week. Polled every half hour, its syncs fell by about five
  in six where phones are online all day, and the server answers 20 to 40
  per cent fewer pulls.
- **`membership` (2026-12-15):** work refused while its person was off the
  team (42 of the translator's events, 31 of the reviewer's) reached the
  server within a minute of their being put back, and nothing was lost.
- **`orgWeek` (2026-12-15):** six phones short of room made 79,007 downloads
  that could not fit in a week, against 1,710 that landed (none since
  2026-12-16: a download that cannot fit is not fetched); 368 files were
  freed and 169 fetched again. Apps open about 2.9 hours a day opened 1,040
  times.
- **`normalDay`:** sync CPU grows faster than the team. Going from 14 to 131
  phones multiplied phones by 9 and total sync CPU by about 40 (0.5 s to
  21 s): every event pokes every phone, and each sync works over a bigger
  state.
- **`villageReconnect`:** draining is fast on the clients. Even a 9,000-event
  backlog from 66 phones drained within a minute in 81 append calls. What
  this does to the real server's per-stream lock is not measured here
  (`performance-audit.md` item 8). The cost of the offline stretch is the
  wakes: 540,000 syncs over 28 days for 66 phones, nearly all with no
  signal. That assumes every app stays open all day, so it is an upper
  bound.
- **`reducerBump`:** at 600 passages, cold starts are cheap whatever the
  snapshot rule. At 3,000 passages, 9 of 66 phones threw a download away
  (`stale`), and the worst took 7 minutes.
- **`refoldTriggers`:** a hot loop. With a 1,200-passage template queued
  while the language was not listed, one phone refolded 73,555 times in
  10 hours (`performance-audit.md` item 7). Each redaction refolds every
  phone that pulls it.
- **Benchmarks:** `offlineSummary` is quadratic (38 ms at 1,200 passages,
  582 ms at 5,000), and every snapshot piece costs the server as much as
  serializing the whole snapshot (62 to 77 ms each, 55 pieces).
- **`slowLink`:** today's snapshot rule fails slow joiners, and it gets worse
  with size. With a 2.7 MB snapshot (3,000 passages), all 5 joiners' downloads
  went stale (one of them twice). Each then pulled the log: 42 to 51 minutes
  and about 6 MB each. Waiting for 200 new events before a new snapshot
  (`slow-minNew200`) let every joiner adopt it in 6 minutes for 0.9 MB, at
  1,200 passages.
