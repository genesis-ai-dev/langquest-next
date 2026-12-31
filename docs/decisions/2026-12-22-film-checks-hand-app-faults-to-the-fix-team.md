# A fault of the app that a film check finds goes to the agent team with no person

Date: 2026-12-22 · By: Caleb Koster · Status: accepted

Reason: since 2026-12-22 Claude makes the clear changes to the tutorial
videos, and the app's words of one language, with no person
(`2026-12-22-claude-answers-each-waiting-video-problem`). A fault of the app
itself did not go on: a round arrow that covers a card, avatar letters in
another style, a word doubled by the app's code. The look wrote "the app must
change" on its card and waited for an admin to tap Fix it. On 2026-12-22, 12
problems waited so. Caleb asked that day to give the agents more "autonomy in
resolving issues that film checks discover in the app's UI itself".

The agent team can already fix the app, prove the fix and merge it under its
rule. Only the first yes was missing. Decided:

- **The look hands the fault over.** `app: true` on an `accept`, or on a new
  `code` suggestion, starts what an admin's Fix it starts
  (`ops_tutorial_reviewed`, `app_by_claude`). So does the video fix run when
  the cause of a change that Claude accepted itself is in the app
  (`ops_tutorial_fix_to_app`). Never what a comment asked for, since anyone
  may write one, and never what an admin edited.
- **"The app must change" is no reason to wait.** `answerProblems` in
  `scripts/tutorial-review.mjs` sends such an answer back to the look. A wish,
  a choice between two good words, and a screen that is as designed still
  wait for a person.
- **The rule of the merge does not move.** `gate()` in
  `scripts/agent-team.mjs` holds such a fix to every part of the rule after
  Fix it: only app screens, the dashboard, the core and tests; a proven cause;
  a test, or the pictures before and after; a second Claude; all checks.
  Caleb's rule of 2026-11-19 stays: a plain display fault may merge alone, and
  a change of appearance, user experience, navigation or meaning waits for a
  developer. Then the card has the recommended change and a Merge button.
- **A person turns the merge on, and can turn it off.** `films` in
  `.github/agent-team.json` must say `on`. Without it each such fix waits for
  a developer, ready to merge, and starts only while 10 fixes or fewer wait
  (`notesWhilePullsWait`). With it, it starts at once, since it adds no fix
  that waits; this amends `2026-12-21-no-new-fix-while-ten-fixes-wait`. As
  for `mode`, only a pull request that a person merges changes that file, so
  this change does not set it.
- **It never pushes people's reports back.** At most one such fault in a run,
  after what people sent (`FILM_FAULTS_MAX`). The team tries it 3 times by
  itself (`ops._note_tries`), and Claude's own words change nothing in the
  issue and teach the team no rule.

This amends decision 186,
`2026-11-21-fix-it-sends-a-video-suggestion-to-the-agent-team` (a clear fix
whose cause is in the app no longer stays failed) and
`2026-12-14-film-agents-fix-films-alone`.

Considered: turning the team's mode to `on` (every fix of every issue would
merge with no person, which nobody asked for); letting the video fix run
change the app (its pull requests are checked by a test film, not by the app's
own tests and the team's reviewer); a tap on each card (the wait this takes
away).

Reverse if: a fix that merged this way takes away something that was designed,
or breaks something people use; or the team finds that most of what the look
hands over is no fault.

Amended (2026-12-24, Caleb Koster): `films` is the rule "A film check found
the fault" of the check "May it merge with no person?" in the approved flow,
`scripts/flow.json`. A person turns it off when they move that rule to the
exit "a person looks" (`docs/decisions/2026-12-24-the-approved-flow-runs-the-agents.md`).

Amended (2026-12-26, Caleb Koster): a film fault
no longer passes the limit of 10 waiting fixes. Most of those fixes did not
merge alone, so they filled the queue and stopped what can hurt a team. It
starts after what a person sent and what has priority Urgent or High, one in a
run, while 10 or fewer wait
(`docs/decisions/2026-12-26-teams-first-and-less-work-for-a-person.md`).
