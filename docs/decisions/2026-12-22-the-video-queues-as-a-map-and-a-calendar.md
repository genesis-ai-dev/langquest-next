# The Tutorial videos page opens on the queues, as a map or a calendar, and an admin sets how much each stage does

Date: 2026-12-22 · By: Caleb Koster · Status: accepted

Reason: Caleb looked at the grid of squares and could not see where the
videos are, or which process they wait for: one purple meant "Claude or the
filming has it", and most of those squares only waited for YouTube. From five
pictures Caleb chose two ("I like concepts 2 and 4. People should be able to
toggle between them"), and asked that a person can open each stage, see how
it works, its capacity and its history, and change there what can change.

Decided:

- **One place for the path.** Filming, then YouTube; or Claude's look, a
  person, Claude's change and its test film, then filming again
  (`apps/admin/src/sources/videoStages.ts`). A video's square stands before
  the stage it waits for. After YouTube every video shows: up to date, an
  older film, or not up yet. The grid below uses the same colors, so waiting
  for YouTube is no longer the color of Claude's work.
- **A map and a calendar of the same lines, with one switch**, which the
  browser remembers.
- **An admin sets how much a stage does**: films at each look, languages
  filmed together, changes at each start (`ops.tutorial_settings`, limits in
  the table), and starts the look or the filming now. The workflows ask the
  Worker for the numbers, so no change needs a merge. The limits keep the
  Claude plan and GitHub's machines from a mistake. YouTube's limit is
  Google's, so the page shows it and offers no control.
- **The look answers every failed or held film.** On this day 100 of 130 had
  no answer, since nothing asked for one. The look now gets a list, with the
  videos that have the most such films first, and its check names each film
  left out. A film waits on a person only after a person rejected the answer.
- **Every video card shows a picture on its face**: the problem's own, the
  screen where the filming stopped, or a still of the film. Until now a
  problem's pictures were under Details.

This amends decision 186,
`docs/decisions/2026-11-19-the-tutorial-videos-page-opens-on-what-waits-on-you.md`
(the queues come first, then what waits on you) and
`docs/decisions/2026-12-22-claude-answers-each-waiting-video-problem.md`.

Considered: a line for each process, the grid sorted by line, and the lines
over time (Caleb chose the two others); the numbers as GitHub variables (an
admin cannot change those on the dashboard, and nothing records who did).

Reverse if: admins use only one of the two views for a month, or a look with
more films gives worse answers than one with fewer.

Amended (2026-12-26, Caleb Koster): the map and the panel of a stage are on the
Videos and issues map only, and the numbers are set there. The Tutorial videos
page keeps the calendar and has a link to the map
(`docs/decisions/2026-12-26-one-map-for-the-videos-and-the-issues.md`).
