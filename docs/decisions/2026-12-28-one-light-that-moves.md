# One light moves over a tutorial video's screen, and the film checks where it is

Date: 2026-12-28 · By: Caleb Koster · Status: accepted

Reason: Caleb watched "Bring in your own material" in Swahili and found "the
highlighting of the screen in general is all over the place". He asked for a
look at each frame, and for a better process if other videos have the same
fault. The look, frame by frame, found:

- **The light blinked.** `film.ts` took the light away after every line and
  put it back for the next, so the whole screen went from dark to bright to
  dark between steps. The 41 English videos in the release (53 minutes) had
  349 such flashes of 2 seconds or less, 6.6 a minute.
- **The finger landed after the light was gone.** Its ring also stayed on the
  next screen, or stood still for a second while the app drew it.
- **Lists jumped** to the next part while the camera already moved.
- **The first part was lit from the first word.** The voice spoke for 11
  seconds about what the video shows, with only a small tab bright.
- **The wrong part was lit** for 9 seconds: the row behind the open sheet,
  which says the same words. The script was corrected on 26 December, but the
  frame check had passed the film. It sees one still in the middle of each
  line and nothing between lines.

Decided:

- **There is one light and it moves** (`light` in `film.ts`): it closes in onto
  a part, glides from part to part while the screen stays the same, and opens
  out to the whole screen before the screen changes.
- **The order of a tap is: the ring on the lit part, the light opens, the screen
  changes.** Each tap takes 0.4 seconds more.
- **A tap with nothing said has only the finger's ring**, no light: it is over in
  a second, and the dimming for it was one more flash.
- **A list scrolls into place, with the light open, before the camera moves.**
- **The first part is lit as the voice comes to the second sentence**
  (`light-times.ts`), found by the pause in the recording.
- **The film checks its own light** (`litFault`): a part off the screen, or
  wholly behind something, stops a pull request's walk and holds a film at
  night. A change to the code that plays the videos walks every video.
- **The agents have rules for what a step lights**
  (`docs/tutorial-teaching.md`, "Where the light goes").

`FRAME` stays as it is (decision 191, amended 2026-11-13), so this change alone
films no video again: each video gets it with its next film.

Rejected: showing Claude more stills, from between the lines (more of the plan
for each film, and the code can know these faults without looking); the dimming
on all the time (after a tap the viewer must see the whole new screen); drawing
the light in `compose.ts` (it would have to follow parts that move, and know
their corners, after the app is closed).

Reverse if: viewers say that the moving light distracts them, or the part is
found late because the light waits for the voice.

Amended (2026-12-28, Caleb Koster): a film that the frame check held is made
again when the code that plays the scripts and moves the light changes
(`PLAYS` in `e2e/tutorials/collect.ts`). Four films of "Bring in your own
material" were held for a light on the wrong row, and the correction in
`film.ts` could not reach them: the rule of
2026-12-26-teams-first-and-less-work-for-a-person keeps a held film for 14
days while its words and its script stay the same. Films that passed are not
made again for this.

Amended (2026-12-29, Caleb Koster): of several parts lit as one, it is also a
fault when the first is out of sight and at most one other shows. The check let
a film pass while any of them did, so "Choose the languages to bring in." lit
one row, Bislama, in Burmese, Nepali, Bengali and Hindi: the script found the
rows by name, the app sorts them by their names in its own language, and the
list had scrolled away from English, the row that is ticked. A script now finds
a row of a sorted list by its place (`docs/tutorial-teaching.md`). Not "the
first must always show": a list's rows are rightly lit with its header out of
sight ("Hear, move and delete parts" in Spanish).
