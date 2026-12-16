# The nightly mutation run covers sync as well as core, and its line says each package's score

Date: 2026-12-15 · By: Carl Sauder · Status: accepted

Reason: Carl asked (2026-12-15) whether the Stryker run was worth keeping.
It was working again (core scored 73.3% to 74.2% each night from 2026-12-09,
over a floor of 68%), but nobody read what it found: the ops dashboard's line
said only that the night passed. Core code that only `packages/sync` or the
apps test showed as not covered, since Stryker runs core's own tests
(`Math.max` turned to `Math.min` in `HlcClock.receive` failed three sync tests
and no core test). Of the changes offered, Carl chose these:

1. **The line says the score.** `scripts/mutation-shards.mjs merge` writes one
   paragraph per night (`reports/mutation/detail.txt`): each package's score,
   its change since the last night that scored it, its floor, then the files
   (of 20 mutants or more) that fell 5 points or more and the new files under
   the floor, at most five of each. The last night's scores come from an
   Actions cache (`mutation-scores-`, `.github/workflows/guardrails.yml`).
   `scripts/nightly-report.mjs` puts the paragraph in the annotation as a
   `Detail:` line and in a failure's Linear issue, and the ops dashboard's
   Nightly tests table shows it under the result.
2. **Core's floor is 72%**, about two points under the nights' scores, as
   decision 167's amendment says the floor follows the score.
3. **Core's gaps are closed with core tests.** `HlcClock.receive`,
   `snapshot`'s `serverSeq` and `resume`, each of `validate`'s refusals by its
   reason, and `timingPublication` have tests in `packages/core/test` (a whole
   run of those four files: `hlc.ts` 60% to 95%, `snapshot.ts` 50% to 94%,
   `timingPublication.ts` 0% to 98%, `validate.ts` 83% to 89%).
4. **A mutant no test can kill is marked, with its reason, where the mark
   hides nothing else.** A line whose mutant is equivalent (the code means
   the same either way, as a filter that invariants 2 and 3 make harmless) or
   unreachable carries `// Stryker disable next-line <mutators>: <why>`. A
   mark covers every mutant of those kinds on the line, not one, so a line is
   marked only when a run without the mark shows each of them surviving;
   where an equivalent mutant sits beside one a test kills (`decodeHlc`'s
   check, `Checkpoints.readable`), it stays a survivor. A mutant that is only
   slower but still correct (`changes.ts` rebuilding everything instead of a
   part) is not marked: a test should hold the faster path.
5. **Sync has a run of its own.** `stryker.sync.config.json` mutates
   `packages/sync/src` (not `testing/`) with sync's own tests
   (`vitest.stryker.sync.config.ts`), less those that need the local stack,
   test another package's code, read the import graph, start child processes,
   or are the fleet, which `nightly-fleet` runs. A whole run on a laptop
   (2026-12-15, seven workers, 2 h 32 min): 22,176 mutants, 72.4% (15,429
   killed, 398 timed out, 5,166 survived, 873 that no test reaches). Its
   floor, 68%, is about four points under that one run, and rises once a
   week of nights has scored it. Its two weakest files that hold people's
   data got tests the same day: `checkpoints.ts` (a phone's own checkpoint)
   65% to 98%, and `orgExport.ts` (an organization's export of its work, decision
   206) 38% to 87%. It runs in eight shards dealt by cost, as
   core's are (`SLOW_SECONDS`, estimated from that run's test times and
   mutants): `syncClient.ts` alone takes about 70 minutes on a runner, so
   more shards would end no sooner. Each shard now has 120 minutes. The
   repository is public, so the runners cost no minutes; a night runs twelve
   mutation shards beside the other nightly jobs, well under the plan's
   limit. `npm run test:mutation:sync` runs it all on a laptop.

Not chosen (2026-12-15): mutating the lines a pull request changes, on each
pull request. It was offered and left out.

Reverse if: a sync shard runs out of its 120 minutes on a night with no
incremental file (measure again; Stryker can mutate a file by line ranges, so
`syncClient.ts` could be split); the Detail line goes unread as the old line
did; or a marked line turns out to hide a mutant a test could kill.
