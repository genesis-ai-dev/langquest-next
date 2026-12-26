# The map of the tutorial videos plays its last 72 hours, and each video opens with a box for Claude

Date: 2026-12-22 · By: Caleb Koster · Status: accepted

Reason: Caleb asked for both on the day the map came: "I should be able to
drag a slider through a timeline of the last 72 hours and see in real time
animated how the dots have moved through the different stages", and "I should
be able to open up each individual video item to see what's going on and
direct claude within that card as to what should happen with it". The map
showed only now, so a person could not see whether the lines move or stand
still. A tile showed a picture, and most videos had no place to tell Claude
anything.

Decided:

- **Each move is kept.** The app Worker's ten-minute tick asks the ops
  dashboard's Worker where every video is (`OpsLines.places`, the same read
  as the page's) and the database keeps the videos that moved
  (`ops.tutorial_places`, 30 days). A language whose nightly state could not
  be read is left out, so a failed read never looks like a move.
- **The 72 hours before this came are worked out once, from the records**:
  when each film was made and put up, when each change was suggested,
  answered and made, and what each filming stopped at. The page says until
  when its past comes from those dates. After 72 hours that line goes away.
- **One slider under the map**, with a bar for the moves of each hour, Play,
  and Now. A square that moves flies from the line it left through that
  stage's box to its new line. The past shows only what was kept: a stage's
  speed and its panel are about now, so they hide or bring the map back to
  now. With reduced motion set, squares change places without a flight.
- **A video opens in a window**: where it is and since when, its own problem
  with the picture, what happened to it, the cards of its problems, and a box
  "Tell Claude what to do with this video" on every video, also one with no
  problem. A message is the instruction it already was from a problem's card:
  about this video in this language, accepted at once, and written by the next
  fix run.

This amends
`docs/decisions/2026-12-22-the-video-queues-as-a-map-and-a-calendar.md`.

Considered: working out the past from the records at each read (a film's
answer by Claude's look and a held film's end keep no date, so moves would be
missing for ever); a row for every video at each tick (117,000 rows a day, for
about 300 moves); one card for each language in place of a problem's one card
(the same fault in five languages is one problem, and the box in the window
already speaks to one language).

Reverse if: nobody opens the slider for a month, or the table grows past
100,000 rows.

Amended (2026-12-26, Caleb Koster): the slider of the Tutorial videos page is
gone with its map. The replay of the Videos and issues map shows the same moves
of the videos, together with the issues. The window of a video stays as it is
(`docs/decisions/2026-12-26-one-map-for-the-videos-and-the-issues.md`).
