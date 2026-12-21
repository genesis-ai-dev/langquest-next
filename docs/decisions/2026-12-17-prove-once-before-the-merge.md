# The fix team proves a fix once, before the merge, and stops after three tries

Date: 2026-12-17 · By: Caleb Koster · Status: accepted

Reason: on 2026-12-16 the Claude plan's week was on pace to run out before
it reset. PR 1282 made each Claude session note its exact tokens, and the
counts showed where they went (the page "Claude use by agent"):

- LAN-458's fix was proved twice: 11.6 million tokens. The second proof ran
  only because the first answer did not reach the card (repaired by PR
  1288). One proof, before the merge, used 3.8 million.
- The merge checks tested LAN-418 again while its fix, PR 1090, waited for a
  developer: about 1.2 million tokens to say "still a problem" again.
- The fix team wrote PR 1295 for LAN-508 while a developer's thread merged
  PR 1294 for the same problem: 2.1 million tokens for nothing.
- A merge proof session proved 6 items for about 0.95 million tokens each,
  also for a fix whose own job had proved it before the merge.
- Plans that did not prove a cause came back every 2 hours, then once a day,
  with no end (LAN-295 got 7 jobs). Each job reads its whole conversation
  again at each turn: about 97% of its tokens.
- Nightly test failures took the most sessions of any kind of issue (4.3 on
  average), and the fix team started on each at once.

Caleb asked for the change ("go ahead and make the overhaul to the
process"), after he caught a first proposal that proved a fix only after
the merge: "Doesn't your proposal mean that we have no proof that a fix
will work or not until it's in production?" A merge to main is a release,
so the proof must come first. On the card "After 3 failed fix jobs on one
issue, what should happen?" he chose "Stop; try again on new facts".

What changes:

- **One proof, before the merge.** The fix job proves the problem and the
  fix in one session: the test fails on main and passes with the change
  (card.causeProof and card.proven, as in
  `2026-12-15-a-cause-is-proven-only-with-its-proof.md`). It keeps the
  session short.
- **After the merge, records only.** When the merged pull request is the
  fix team's own fix of the item, with its proof in its body, the merge
  check gets that proof (`fixProof`) and confirms with production records,
  or with the fix's test, which ran on main in the merge's checks. It does
  not run the proof again.
- **No recheck while the fix waits.** A recheck (no pull request) of an item
  whose linked fix pull request is open is held for a day, with no try
  counted (`held`). A merge that may fix it is still checked: that is a new
  fact.
- **Look at others' work first.** The fix job lists the open pull requests
  and the merges of the last 48 hours, with their files, in
  `others-work.json`. When one already removes the cause, the manager
  changes nothing and says which.
- **Three tries, then a new fact.** `PLAN_TRIES` is 3. A try an admin's
  instruction started does not count. At the third try the plan's timer
  stops (`next_at` is `infinity`). The next try starts only on a new fact:
  the failure comes back, a merge check finds a merge did not fix it, or an
  admin sends an instruction. The card says "Claude stopped after 3 tries",
  what Claude found and what it needs. It never says only "a developer
  decides".
- **A nightly failure waits a night.** The fix team takes a "Nightly:" issue
  only when it is older than a night and did not pass since: the next
  night's run is the test run again, at no cost of Claude.

Amends `2026-11-22-an-issue-card-never-ends-at-no-fix.md` (the watch now
stops after 3 tries; its condition "Reverse if ... they use a large part of
the Frontier plan's week" came true) and
`2026-12-15-a-merge-check-proves-the-fix-before-it-closes.md`.

Not done here: a weekly limit for each agent, set from a week of exact
counts.

Reverse if: a fix proven only before its merge turns out broken in
production more than once a month, or stopped plans leave real problems
with no new try for more than two weeks.

Amended (2026-12-21, Caleb Koster): a failure that comes back is no new
fact. LAN-517's batch job failed every 12 hours; each time the order's
`back` handed the issue to the fix team first, after its plan had stopped at
3 tries, while its own fix waited for a developer: 9 runs and about 132
million tokens, with nothing new found. Caleb Koster: "Count a failure that
comes back as one of the 3 tries". So `back` hands an issue over at most 3
times in a row (`ops.user_issue_tries.backs`) and never once its plan
stopped. An admin's instruction and a merge check that finds the failure
still there are the new facts that start it again
(migration `20261221214500_back_counts_as_a_try.sql`).

