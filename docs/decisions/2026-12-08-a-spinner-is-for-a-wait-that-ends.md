# A spinner is for a wait that ends; a state that lasts shows a steady mark

Date: 2026-12-08 · By: Carl Sauder · Status: accepted

Reason: with the Share nearby switch on and no internet, the page said "Looking for teammates" beside a spinner, and it
turned for as long as the switch stayed on, hours at a time, since the switch's room looks with no end
(the one switch of main's newer build, not in this one: here Automatically and Meeting look the same way). Carl pointed out that a spinner that lasts a long time
reads as a phone that hung, though the work behind it was going on (2026-12-08). The same day his Android showed
"Starting…" for good while the sharing room waited for a permission it had missed, and nothing on the page told that
apart from a slow start. He chose: a spinner only where the wait ends by itself soon (a share under way, a start); a
state that lasts (looking for teammates) shows a steady mark and says what will happen ("Shares by itself when a
teammate comes close"); and a wait that outlasts what it should says so instead of spinning on. "Starting…" still up
after `NEARBY_SLOW_START_MS` (a whole start and five seconds, `startingLookModel.ts`) says it is slow, or that the
room stopped for a moment and tries again within a minute where it rests (`useWhileOpenHeld`). A newcomer's Look in
Join offline keeps its spinner: the person waits there on purpose, with a Stop looking button.
Reverse if: people take the steady mark for sharing that is off, or field records show starts that are often slower
than `NEARBY_SLOW_START_MS` without anything wrong.
