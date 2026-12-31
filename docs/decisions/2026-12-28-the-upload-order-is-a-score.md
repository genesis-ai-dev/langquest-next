# The upload order of the tutorial videos is a score: how untrue the YouTube film is × views

Date: 2026-12-28 · By: Caleb Koster · Status: accepted

Reason: YouTube takes about 65 films a day for all 16 channels, and on
2026-12-28 there were 573 films that waited. The order until then was made of
fixed rules: English and French first, and a film less than 7 days on YouTube
last. A Swahili film with a highlight that cut off the check boxes had place
305, while English (33 views in all) and French (21) went first; Burmese has
447 views. Of 2,287 uploads, 575 replaced a film less than 7 days old.

Caleb: "This whole 30 day 7 day thing seems arbitrary." And the goal: "to
prioritize making films the greatest number of films to be as truthful as
possible. Truthfulness (or accuracy) can be found in correct highlighting,
but it can also be in keeping films up to date with changes in the app. But
there's also a balance there because some updates to the app are so minor
that they don't warrant an urgently updated video".

Decided:

~~~
score = W × (V + 1)
~~~

- **W** is how untrue the film on YouTube is beside the newest film
  (`WRONG` in `server/tutorialTruth.ts`). **3**: the viewer does the wrong
  thing, or looks for something that is not there; a highlight on the wrong
  place, or on only a part of the button, is a 3 too. **1**: a difference, but
  the viewer can still do the task. **0**: a viewer does not notice it. A
  fault of the filming and a change of the app count the same.
- **V** is all views of the language's channel. The + 1 keeps a channel with
  no views yet in the order.
- **The order:** first a video with nothing on YouTube in its language
  (2026-12-17-slightly-wrong-video-beats-no-video); then each film with W 3,
  the highest score first; then each film with W 1, the highest score first.
  A film with W 0 uses no upload. At the same score, the older film on
  YouTube is replaced first, then the plan's order.
- **Claude says W** from stills of the two films (`scripts/tutorial-truth.mjs`,
  each 30 minutes). Until it has, a film made before 2026-11-01 18:30 UTC,
  when the highlight was mended, counts as 3, and any other as 1.
- **One place has the order:** `ops.tutorial_queue()`. The upload reads it,
  and the ops dashboard shows each film's score, place and reason, with this
  formula, so that nobody changes the order without its reason.

The method is Cost of Delay. Theory of Constraints says where to look: the
uploads limit the work, so each must do the most good. Weighted Shortest Job
First then divides the harm of a day's wait by the size of the job; each film
is one upload, so only the harm is left. "User-Centric Web Crawling" (Pandey
and Olston, 2005) orders the pages that a search engine reads again in the
same way. The numbers 3, 1 and 0 are our own.

This takes the place of the order in decision 180 and its amendments: no
language goes first by its name, and no age of a film is a rule.

Considered: one list by the score alone. Then a new icon in a language with
many views (1 × 448) goes before a wrong button in one with few (3 × 14), and
the second film stays untrue. Also considered: each video's own views. Most
videos have under 10, so the number says more about chance than about people.

Reverse if: the uploads stop being the limit (every film goes up on the day
it is made), or a channel with few views gets no upload for weeks while its
films are untrue.

Amended (2026-12-28, Caleb Koster): a highlight on the wrong place is always
a 3. The first run gave 1 to a film whose light was behind the open window,
because "the steps are the same". Caleb had named that fault as a clear
problem: "buttons being highlighted which aren't on the screen, or things not
being properly bounded". When the question to Claude changes,
`ops.tutorial_truth_from()` gets a new time, and the films that got 1 or 0
before it are compared again first.
