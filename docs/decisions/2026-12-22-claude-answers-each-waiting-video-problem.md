# Claude answers each waiting video problem every night, a fix passes when its own fault is gone, and a problem that is gone closes its issue

Date: 2026-12-22 · By: Caleb Koster · Status: accepted

Reason: on 2026-12-22 the team had 67 open issues about the tutorial videos.
Caleb (thread "Let Claude fix tutorial videos alone") asked which of them
Claude can finish alone and what stops it. Three things stopped it, all in
our own rules:

- **The yes.** 41 of 43 problems had no answer. Since 2026-12-14 the look
  may accept a waiting suggestion (`accept`), and it never did, because
  nothing asked it to. A wrong word in one language ("Pedir a a equipe") is
  a change to the app, so it always waited for a person.
- **The test.** A fix passed only when every language's test film had no
  fault at all. None of the first two passed: the one read in full was held
  in 15 of 16 languages for faults the video had before. The second and
  third try then stopped at once, since the closed first try's branch was
  still there. One short GitHub error had the same end.
- **The end.** 21 problems were gone and their issues stayed open, and 17
  "the tutorials-fr job failed" issues never closed, by design.

Caleb chose all three changes ("Yes go with your recommended path and build
those three changes"). Decided:

- **Every waiting problem gets an answer each night.** The look puts each in
  `accept`, `gone` or `waits` (with what a person must choose, which its card
  shows), and its check lists every one left out (`answerProblems` in
  `scripts/tutorial-review.mjs`). A problem's repeats share its answer. One
  that an admin edited, or that a comment asked for, stays with a person.
- **Wrong words in one language are clear.** Claude may accept and make a
  `code` suggestion about the app's words in ONE language other than English
  (`clearKind`, `ops.tutorial_clear_kind`). That fix may change only that
  language's words and what its videos say (`fixScope` `words`), under
  `wordsRefusal`, the second Claude, the tests and a test film as before.
  English words, layout, drawing and behaviour still wait for a person.
- **A fix passes when its own fault is gone and it made no new one**
  (`scripts/tutorial-review-test.mjs`). The film in the fault's own language
  must get to its end, and no other language's film may stop where it did
  not before. Then Claude, with no tools, says of each thing the frame check
  found: the fault itself, made by this change, or another. Another one does
  not stop the fix; the pull request lists it.
- **A try can follow a try.** A closed try's branch is taken out, an open one
  goes on, a test run counts only for the commit it filmed, and GitHub is
  asked again, up to four times, when it does not answer.
- **A problem that is gone ends, and its issue closes as done**, with a
  comment that says what Claude saw. The workflow checks each (`goneRefusal`):
  a film run after the problem got to its end, or a named change merged into
  main since and the video was tried after it.
- **The filming job's issue is about the job.** A video that failed or was
  held has a problem of its own, so it no longer files or keeps open "Nightly:
  the tutorials-fr job". That issue opens when the night did not get to its
  end, did not keep its films, or more than 10 videos failed (`filmsStatus` in
  `scripts/nightly-report.mjs`), and closes on the next good night. This
  amends decision 102 for these jobs only: no commit names them, so nothing
  else ever closed them.

This amends decision 186 and
`docs/decisions/2026-12-14-film-agents-fix-films-alone.md`.

Considered: comparing the frame check's findings with the last film's by
their words (the check says the same fault in other words each time, and
does not find the same ones); filming a fix only in its own language (a
shared change can stop another language's film); closing the 38 finished
issues by hand (the next ones would stay open too).

Reverse if: a fix that merged this way leaves its fault in the new film, or
an issue closes while its fault is still there, more than once a month; or a
native speaker takes back words Claude changed.

Amended (2026-12-22, Caleb Koster): a problem is gone only when it is proven.
The first look, four hours after this decision, closed 22 issues; Claude then
looked at the films and the words on main, and in 8 the fault was still
there. Each had been called gone because the newest film "passed the frame
check", which does not find the same faults each time (one of the 8 was held
again for the same fault that afternoon). So `gone` now needs a change on
main, named by its commit, made after the problem and seen in a newer film; or
a film that stopped and now gets to its end. A second Claude, with no tools,
reads the fault beside that change and must agree
(`scripts/tutorial-review-gone.mjs`). In doubt the problem stays: an issue
open too long costs a look, one closed too early leaves the fault in the
video. The look may no longer make a problem wait so that a person finds its
cause. Caleb had the 8 issues opened again ("Open the 8 issues again").

Amended (2026-12-22, Caleb Koster): English words, layout, drawing and
behaviour of the app no longer wait for a person when they are plainly wrong:
the look hands them to the agent team
(`docs/decisions/2026-12-22-film-checks-hand-app-faults-to-the-fix-team.md`).

Amended (2026-12-22, Caleb Koster): the look also judges each accepted change
that stopped, until its third try, and an old question no longer counts as the
answer to a newer film
(`docs/decisions/2026-12-22-the-look-reads-every-waiting-problem-again.md`).

Amended (2026-12-24, Caleb Koster): a change for several faults of a
video passes when at least one is gone and none is new, and its test film is
the video's new film
(`docs/decisions/2026-12-24-the-test-film-is-the-new-film.md`).

Amended (2026-12-26, Caleb Koster): each filming looks for the open problems
in the new film. Its answer that one is gone is proof when a second Claude
agrees, and `keep` is a new answer
(`docs/decisions/2026-12-26-each-filming-answers-the-open-problems.md`).

Amended (2026-12-28, Caleb Koster): a new stop in another language is judged
by its error, and closes the change only when the change can cause it
(2026-12-28-one-late-answer-stops-nothing).
