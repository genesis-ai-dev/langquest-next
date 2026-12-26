# One card and one Linear issue for each problem of a tutorial video

Date: 2026-12-16 · By: Caleb Koster · Status: accepted

Reason: on 2026-12-16 Caleb (thread "Make tutorial video cards clear and
short") looked at the English video "Choose the app's language" on the
Tutorial videos page. It showed two cards: "Change not made … Claude did not
understand the request" and "Suggestion … Show the turned-around Arabic
screen, not the loading spinner". He could not tell which came first, why an
English video had an Arabic suggestion, or what to do. Other videos had the
same problem two to four times, once for each language's film and each
night it was seen again. He asked that each problem of a video have its own
Linear issue, and that each card say, in order: what the video is about, why
it was filmed again, what went wrong (with its pictures), what to do, and the
pull request proven to fix it. Decided:

- **A problem is a suggestion and its repeats.** `ops.tutorial_suggestions`
  has a column `problem`: the suggestion it repeats (its lead). The nightly
  look writes `same` (an open suggestion's id, of the same video) on a new
  suggestion that is the same problem in another language's film, or the
  same problem seen again. The repeat joins the lead's problem and its
  issue (`ops_tutorial_reviewed`).
- **One card for each problem.** The dashboard (`groupProblems` in
  `apps/admin/src/sources/videos.ts`) draws a problem as one card: an
  admin's instruction and the change it asked for, a held or failing film
  and the suggestion about it, and the repeats. The card's lines are, in
  order: What the video teaches (the first line of its English description),
  Why it was filmed again (the pull requests, in plain words), What went
  wrong (with "You told Claude:", the pictures, and "The same problem, also
  seen:" by language and night), what to do, and The fix (its pull request,
  and Proven or Not proven, and how). When a newer film of the same video
  was not held, the card says that the problem may be gone.
- **One Linear issue for each problem.** A problem is filed in Linear when
  it waits on a person: a suggestion to answer, or a change Claude could not
  make (`ops.tutorial_problem_waits`, `fileProblems` in the Worker after
  each look and after a failed fix, and the comments job each day). Its
  repeats keep its issue. A fix's pull request says "Fixes LAN-N", so the
  issue closes when it merges. A problem that is rejected, or kept as it is,
  closes its issue as canceled (at once from the card, and the comments job
  closes any that are left: `ops_problem_issues_to_close`). An answer on the
  card answers the repeats too. Only problems from 2026-12-16 are filed by
  themselves; those that waited before are filed after an admin says so.
- **"Keep it as it is" is not a failure.** An admin's instruction to keep a
  video as it is ends as `unneeded` (`already` in fix.json), never as a
  failed change "Claude did not understand the request"
  (`.agents/skills/tutorial-review/SKILL.md`).

This amends decision 186 (suggestions on the dashboard) and
`docs/decisions/2026-11-19-the-tutorial-videos-page-opens-on-what-waits-on-you.md`:
a suggestion that is not about the app now has a Linear issue too.

Reverse if: the nightly look joins different problems into one card more
than once a week (an admin then answers the wrong problem), or the Linear
issues for video problems are more than the team reads.

Amended (2026-12-16, Caleb Koster): the problems that waited before this
decision are joined and filed too (Caleb's yes on the thread "Make tutorial
video cards clear and short", 01:14 UTC). Migration
`20261216034500_tutorial_problems_backlog.sql` joins 10 repeats to 5 problems
and files every problem that waits on a person while the dashboard lists it
(90 days). The jobs file them in Linear over the next day: 20 a day from the
comments job and 10 after each nightly look.

Amended (2026-12-26, Caleb Koster): a question about a video in every language
takes in a stopped film only when it is about that film
(`docs/decisions/2026-12-26-a-video-card-asks-its-question-first.md`).
