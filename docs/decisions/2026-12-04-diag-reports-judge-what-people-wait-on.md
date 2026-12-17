# Field diagnostics judge each sync that reached the server, mark who is not a person, and record what a release build lost

Date: 2026-12-04 · By: Carl Sauder · Status: accepted

Reason: an audit of what phones record and what `npm run diag` makes of it
(docs/diagnostics.md, "Reading it") found reports that blamed the wrong
thing and faults a release build never sent. What was chosen:

- **A report judges each sync that reached the server.** A sync's timings
  (`p50Ms`, `p95Ms`, network and phone ms) come from `ok` syncs only, and
  a phone-bound or link-bound sync is counted one by one by the watch's own
  rule (`ops.user_issue_hits`): the phone's work over 10 s and half again
  the network's, or the network over 60 s and half again the phone's. An
  offline or failed sync's wait is in neither network ms, so window sums
  read every phone with hourly offline records as phone-bound, and doubled
  with `--days`. `diag.install_summary` in
  `supabase/migrations/20261204100000_diag_reports_read_right.sql` and
  `scripts/diagSignals.ts` hold it; the CLI and the watch now read one rule.
- **An install that is not a person in the field is marked, a level
  lower, never hidden.** Our own accounts (`ops.watch_ignored`, read through
  `diag.our_accounts()`, ids only) and a build on a channel other than
  production or web get `[our own account …]` or `[a preview build]` before
  each line, and a problem reads as a watch. Hiding them would hide a fault
  a person meets next; leaving them as they were sent support after the
  store review account ("Who hit it"). The members list leaves our accounts
  out, since "never heard from" says nothing about them.
- **A crash, a repeat and a fault on several phones are read apart.**
  `errors` count `fatal` records apart and name the update each began on;
  the same fault on two or more people's phones is a problem naming that
  update, so a regression in an over-the-air update shows as one.
- **Unhandled promise rejections are recorded in a release build.** React
  Native turns Hermes's rejection tracker on only in development
  (`react-native/Libraries/Core/polyfillPromise.js`), so a release build
  heard of none. `installGlobalHandlers` (`apps/mobile/src/diagnostics/report.ts`)
  turns it on outside development and reports each as `unhandled promise`;
  development keeps React Native's own tracker and its warnings.
- **What is not the app's fault is expected, not a fault.** A recorder
  another app or a call took over (`recorder:<stage>` `interrupted`), a
  browser that will not play before a tap (`refused`), a draft that could
  not be written for want of space (`nospace`): each is an `expected` tally
  with its code, and a player's failure says its cause
  (`apps/mobile/src/audio/playerErrorModel.ts`). Before, an interruption was
  a fault with an error id, and a browser's refusal a failed play.

- **A record measures what its name says, across app sessions.** Network ms
  are the time calls to the server were out (`withCallClock`,
  `packages/sync/src/requestLimit.ts`), pieces in parallel counted once, not
  hand-timed spans that held the phone's own writing. An open the app was
  closed during goes on in the next session, still cold, and its `ms` is the
  sessions' own time on it, never the hours the app was closed, so the
  dashboard's first download and the watch's slow first download keep
  their meaning. A tally closes at its window's end on a timer and when the
  app goes to the background, and is stamped when its window opened: before,
  it waited for a later sample, which a phone the system killed never took.
- **A record that says nothing is not written.** The organization's stream
  and a person's never have a snapshot, so they write no snapshot `none`;
  a repeated sync outcome is throttled per outcome, phase and code, with the
  ones left out counted (`repeats`); and a language a never-listed refusal
  sent back is not folded again when nothing else changed.

Reverse if: the watch and the report must disagree on what a slow sync is
(then one of them names a second rule), a person in the field turns out to
use an account in `ops.watch_ignored`, or Hermes's tracker reports
rejections a later handler catches, so release builds file faults that were
handled.
