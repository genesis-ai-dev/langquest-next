# Each stage of the tutorial videos has Run now, and says why when it cannot start early

Date: 2026-12-23 · By: Caleb Koster · Status: accepted

Reason: Caleb asked that on each stage of the video process a person can
"click 'run now' or something on it to get it to fire early (if it can be
fired early)". Three stages had such a button, each with a name of its own
and only inside the stage's panel; the changes and the test films had none.

Decided:

- **One button, Run now, in each stage's box** (`stRun` in
  `apps/admin/src/pageVideoStages.ts`): on the map, the calendar, the
  phone's list and the panel. Where a person answers, it says Answer now and
  opens the cards.
- **A stage that cannot start early says why in the button's place**: it runs
  or starts now, nothing waits, YouTube's day is full, or Claude's plan is.
  A button that does nothing would look like a fault.
- **The test films share the run of the changes.** They are filmed as soon as
  the change is written, so nothing there can be filmed earlier. What waits
  is the reading of a finished test film, and the :20 and :50 run does that.
- **A run of `tutorial-review.yml` is the look or the changes, not both**,
  each in a concurrency group of its own. In one group GitHub keeps only one
  run waiting, so a start of the changes could remove a look that waits, and
  a change waited for the whole look. The two already ran side by side in one
  run, so nothing new happens at the same time.

A start of the changes is recorded as `run_job` with the target
`tutorial-changes`, a name `ops.actions` already allows, so no migration.

This amends
`docs/decisions/2026-12-22-the-video-queues-as-a-map-and-a-calendar.md`.

Considered: a start for one video only (each stage already takes the videos
that are not on YouTube first, and an admin tells Claude about one video in
its window).

Reverse if: people start stages early so often that Claude's plan is used up
before the week ends.

Amended (2026-12-26, Caleb Koster): Run now is on the Videos and issues map, on
the card of the stage and in its panel. The calendar of the Tutorial videos page
opens the stage there
(`docs/decisions/2026-12-26-one-map-for-the-videos-and-the-issues.md`).
