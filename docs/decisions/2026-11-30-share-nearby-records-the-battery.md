# Share nearby's room records say what each run cost the battery, read with expo-battery

Date: 2026-11-30 · By: Carl Sauder · Status: accepted

Reason: extends decision 235. The radio timing Carl chose for the one Share
nearby switch on 2026-11-29 (a meetup of constant scanning, then steady
bursts, then sleep) was a set of starting guesses, to be tuned from the
diagnostics. Those said how long the radios were on and scanning, but not
what that cost, and a phone left sharing all day at a meetup is the case the
timing must not drain. Carl asked for the battery in the diagnostics, in a
pull request of its own (2026-11-30). What was built:

- **The battery at each run's start and end.** A room reads the battery as it
  starts and as it stops, through `NearbyRoomOptions.battery`, and its `room`
  record says `batteryStart` and `batteryEnd` in whole percent, and `plugged`
  `yes` when the phone was on power at either end (`withBatteryOf`,
  packages/sync/src/nearbyDiag.ts). Both ways a room runs record it: Share
  nearby's screen and sharing while LangQuest is open.
- **A cost that sums.** On battery at both ends, the record also says
  `batteryUsed`, the percent it fell (never below 0), and `batterySec`, the
  seconds it ran. One run's whole percents say little; the sums over many runs
  say percent an hour, which `npm run diag`, its signals and the ops
  dashboard's Nearby sync part now say, once ten minutes on battery are summed.
  A run on power says only its levels, so charging never reads as a cost.
- **`expo-battery`.** Expo's module for SDK 58: the level and the charging
  state, no permission on either platform, nothing on a simulator. It loads on
  first use, so a phone whose build lacks its native half records no battery
  rather than failing to share. It is native code: with the app's runtime
  version set by fingerprint, updates made after this merges reach only builds
  that carry it, so testers need a new build.
- **Not recorded:** low power mode, the temperature, other apps' use. The
  percent is the phone's own, so a run with the screen on for other work costs
  that too; the sums over many runs and phones are what the timing is judged by.

The server allows the five fields (`20261130120000_diag_nearby_battery.sql`),
and diag.ops_nearby sums them for the dashboard. Numbers and a fixed word only:
nothing names a phone or a person (235).

Reverse if: the readings are too coarse to tell the timings apart (then a finer
measure, such as the phone's own energy counters), or reading the battery at
each start and stop shows up in the radios' or the app's own costs.
