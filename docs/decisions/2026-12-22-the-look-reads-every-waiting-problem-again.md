# The nightly look reads every waiting problem again: an old question hides no new fault, and a stopped change may start again

Date: 2026-12-22 · By: Caleb Koster · Status: accepted

Reason: Caleb looked at "Follow progress as a viewer" in Tagalog, which stood
in the line "A person answers", and asked if the look that night would also
read the problems that wait for a person, "to see if an agent can now do them".
Of that video he said: "the solution seems pretty obvious, like an agent
should be able to take care of it." He was right: Claude already made
that change. The page and the look each had a fault:

- **One question stood for sixteen films.** 77 videos were in "A person
  answers"; 63 of them came from questions about 4 videos. A suggestion with
  no language is about the video in every language, so one question ("Must it
  also say how to come back?") put all sixteen squares in that line.
- **An old question hid a new fault.** A failed or held film counted as
  answered while any suggestion about its video waited, however old and
  whatever it was about. So the look never read, for example, the Spanish
  film of "Record a passage", whose light cut a button.
- **A change that stopped was read by nobody.** The look judged each
  suggestion with no answer, but not an accepted change that failed. "Pedir a
  a equipe" stopped when the second Claude refused one extra word of the
  first try, and then waited for a person.

Decided:

- **A stopped film needs a look, unless something newer answers it**
  (`filmAnswer` in `server/tutorialStages.ts`): a change on its way, or a
  suggestion made or judged since that film. When only older ones wait, the
  look gets the film with their ids (`waiting`) and says that it shows the
  same fault (`sameFault`), or writes a new suggestion. Films that no
  suggestion is about come first.
- **A change to a problem of every language counts in every language**,
  whichever language's film it was first seen in.
- **A question about a video in every language waits on its English square**,
  and on each stopped film that a look says it is about.
- **The look judges a stopped change too, each night.** It starts it again and
  says what the next try does another way (`accept` with `how`), says what a
  person must choose (`waits`), or proves that the fault is gone. The same 3
  tries count (Caleb, 2026-12-11: agents retry until the fix is confirmed, and
  after 3 failed tries a developer looks). Claude recommended this limit and
  Caleb had not yet answered for this case; he can change it.

This amends
`docs/decisions/2026-12-22-claude-answers-each-waiting-video-problem.md` and
`docs/decisions/2026-12-22-the-video-queues-as-a-map-and-a-calendar.md`. A
person's no, an admin's edit and what a YouTube comment asked for still stay
with a person.

Considered: starting each stopped change again with no reading (the same try
fails the same way, and uses its 3 tries); a new suggestion for each film with
an old question (two cards and two issues for one problem).

Reverse if: started-again changes pass their test film less than one time in
five over a month; or the look writes the same fault twice more than once a
week.

Amended (2026-12-23, Caleb Koster): a problem with nothing to choose asks no
person. The first look with this decision left 15 problems to a person, and 7
of them had no choice in them: "the fix is made, wait for a new film", or "you
can reject this card". It also made a new card that said "you need to change
nothing", which stood for 12 films, and each question it judged again counted
as the answer to all stopped films of its video. So:

- `mended` is a new answer: a named change on main mended it and no film shows
  it yet. The card asks nobody, and the next look judges the new film. The
  workflow checks that the change is on main, touches a video or the app, and
  is newer than the film. Nothing closes on it.
- `gone` also takes a fault that never was one, with the lines of the app that
  show it is on purpose; the second Claude reads them and must agree.
- The look's check refuses a `waits` that leaves nothing to choose, and a new
  suggestion that asks for no change.
- That a look judged a question about a video in every language no longer
  answers its films. Only a film a look saw that fault in counts (`seen_in`).

Amended (2026-12-26, Caleb Koster): a question about a video's script or
screens waits for a person only until the video is filmed again; then the look
answers it
(`docs/decisions/2026-12-26-each-filming-answers-the-open-problems.md`).
