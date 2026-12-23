# A tutorial video that is not on YouTube goes first at every stage, and stands out on the dashboard

Date: 2026-12-22 · By: Caleb Koster · Status: accepted

Reason: Caleb saw on the map that some videos have never been on YouTube, and
asked: "Is there a way to prioritize the videos that haven't been uploaded
yet?", with their squares highlighted in the other groups "so a dev knows
that that video is not yet uploaded", and "agents should be aware of these as
well so as to prioritize them". An older film is still a film that people can
watch; a missing one is nothing. The upload took missing videos first already
(decision 180, amended 2026-12-17), but Claude's look took the videos with
the most failed films first, its changes went by age, and the filming took
the languages by their letters, so Tagalog, with almost all the missing
videos, was near the end.

Decided:

- **One list says which they are**, `ops.tutorial_not_up()`: from the places
  that are kept every ten minutes
  (2026-12-22-drag-the-video-map-through-the-last-72-hours), so a video with
  no film yet counts too, less any that went up since.
- **Every stage takes them first**: the nightly look's list of films
  (each marked `notOnYouTube`), Claude's changes, and the languages of the
  filming, those with the most missing videos first. Behind them the order of
  each stage stays.
- **One color, pink, means "not on YouTube yet" in every place**: the squares
  on the map and the slider, where they stand first in their line; the
  outline of a square in the grid; and the mark on a tile, a card and a
  video's window. A card about such a video comes first in its tab.

Considered: only the color, with no change of order (a person would then
start each one by hand); a line of its own for them (a video still waits for
the same stages, so the map would say less); uploading past YouTube's limit
for a new channel (not possible: a new channel gets about 10 a day).

Reverse if: a language with many missing videos keeps the others from being
answered for a week.
