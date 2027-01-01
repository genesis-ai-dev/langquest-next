# The stages of the videos are on one map, the Videos and issues map

Date: 2026-12-26 · By: Caleb Koster · Status: partly superseded by 2026-12-31-nine-pages-and-one-name-for-who-acts-next

Reason: the Tutorial videos page and the Videos and issues map both drew the
stages of the videos, with the videos that wait and the last 72 hours. Caleb
saw the overlap and asked how to keep the dashboard free of duplicates. Two
maps also said two things: 51 videos stood at "A person answers", and no card
waited for a person.

Decided:

- **One map.** The Videos and issues map (`#stages`) shows the stages. The
  Tutorial videos page keeps what the map does not have: the calendar, the grid
  of the videos on YouTube, the cards, and the use of YouTube. Its top has a
  link that opens the video part of the map, and each stage of the calendar
  opens that stage.
- **What only the old map had is on the new one**: Run now on each stage or why
  it cannot start, the last 14 days, the picture of each video's problem, and
  the three numbers that an admin can set.
- **A video waits for a person only when a person has a card to answer.** A held
  film whose fault is fixed in the app waits for the next filming. The count and
  the cards come from the same list.
- **These parts stay the dashboard's code** (`apps/admin/src/pageStageVideos.ts`)
  and go into the map through its host, as its other data does. The map stays a
  program that a test page can run.

This amends
`docs/decisions/2026-12-22-the-video-queues-as-a-map-and-a-calendar.md`,
`docs/decisions/2026-12-22-drag-the-video-map-through-the-last-72-hours.md`,
`docs/decisions/2026-12-23-run-now-on-each-stage-of-the-tutorial-videos.md` and
`docs/decisions/2026-12-24-the-approved-flow-runs-the-agents.md`.

Considered: keep both maps and draw them from one source. The numbers then
agree, but a person still has two places to look and to press.

Reverse if: people who work only with the videos ask for their own map again.

Amended (2026-12-31, Caleb Koster): the map has no menu line of its own. It is a tab of Issues and
of Claude's work. It is still one map
(`docs/decisions/2026-12-31-nine-pages-and-one-name-for-who-acts-next.md`).
