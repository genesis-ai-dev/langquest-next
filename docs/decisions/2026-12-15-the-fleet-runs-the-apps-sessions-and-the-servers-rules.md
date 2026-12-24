# The fleet runs the app's own sessions against the server's rules, and the nightly holds its counts

Date: 2026-12-15 · By: Carl Sauder · Status: accepted

Reason: Carl asked whether the fleet simulator (`docs/fleet-simulation.md`)
was still worth its place and how its reach should grow, then for all of it
to be built. Each phone wired `SyncClient`, `SyncScheduler` and the transfer
workers by hand, a copy of `useLanguage.ts` from months before; the fake
server took every event from anyone; apps never closed; there was one
language and no organization stream; and the nightly ran one scenario whose
numbers nobody read. What was built is in the reference doc. These are the
choices in it that could have gone another way.

- **Each phone runs `OrgSession` and `LanguageSession`, not a copy of their
  wiring.** The sessions take their clock and timers as an option
  (`SessionTimers`, `packages/sync/src/sessionTimers.ts`; the platform's in
  the app), so the fleet runs them on simulated time. A copy drifts from the
  app the day the app changes; the sessions are the app. The cost is run
  time: `normalDay` takes about 20 s where it took 2.4, mostly the transfer
  workers' minute ticks, and `fleet.test.ts` about 45 s.
- **`FakeServer` holds who may write and read** (`rules`, on by default),
  in the order `append_events` checks them, from the organization stream it
  holds: membership and privileges, listing, the creator's bootstrap,
  grants no greater than the granter's. Without them a phone removed from a
  language was never refused, and `membershipChanged` never ran in any test
  that sends what was refused. It does not hold `validate_payload` (the
  client validates the same) or invites and passes, which the SQL smokes
  hold.
- **The person's stream is not modelled.** The phone app never syncs it
  (decision 37): a fleet of phones has nothing to say of it.
- **The nightly holds three runs to counts** (`npm run fleet:guard`,
  `scripts/fleet/expected.json`): agreement, errors and loss exactly, and
  each cost within 10% or 3. The counts are simulated, the same on every
  machine for a seed, so the band is for changes made on purpose, which
  update the file in the same pull request and so show their cost in
  review. Timing on the CI machine was not chosen: it moves with the
  machine. The job's failure is one line like the other nightly suites
  (decision 209).

Reverse if: the sessions' run time makes the unit tests a shard's slowest
by far, or the fleet's runs go past the nightly job's hour (then run fewer
phones, not a copy of the wiring); or the guarded counts move on most pull
requests that do not mean to change them, which would make the guard noise.

Amended (2026-12-23, Carl Sauder): the nightly holds a fourth run,
`nearbyCarry`: a team shares with no internet and one phone goes to town. Its
rule is that no change and no recording is lost on the way. The unit tests run
a small version of it; nothing ran the whole of it each night.
