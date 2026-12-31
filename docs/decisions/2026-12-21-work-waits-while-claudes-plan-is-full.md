# Work for Claude waits while Claude's plan is full

Date: 2026-12-21 · By: Carl Sauder · Status: accepted

Reason: while the week of the Frontier Claude plan was used up (2026-12-20
and 21), the workflows went on taking work for a Claude that could not
start. The watch failed every 15 minutes at "Claude looks". An instruction
on a user issue was taken, and answered "Claude wrote no fix". A question
from Ask Claude counts a try each time a run takes it, and has two: after
ten minutes it was spent, though the dashboard said it was kept. The
dashboard's first answer was to turn off the buttons whose message would be
lost (`2026-12-21-the-dashboard-says-when-claudes-plan-is-used-up.md`). Carl
asked for the other half of his sentence, "stored in a way that will cause
them to be acted on automatically when Claude limits are reset", in this
change: "Keep instructions while Claude's plan is full".

- **Each workflow asks the plan before it takes work.** `node
  scripts/claude-plan.mjs gate` asks Claude Code the hourly reading's tiny
  question (no tools, Haiku) and writes `full` and `until` to the step's
  outputs (`fullOf`, `gateLines`). The plan is full while a window is 100%
  used and has not started again, or the session was refused. The question
  is asked with the token of the Claude it guards, since each token has its
  own plan.
- **Full: nothing is taken, so nothing is counted.** Every waiting thing
  stays as it was in the database, and the first run after the plan starts
  again takes it.
  - `user-issues.yml`: a job `plan` asks for the agent team's token. While
    it is full `follow` hands no pull request back to the fix team, and
    makes none a draft; the watch hands the fix jobs nothing (`file()`: as
    with the team off, so no instruction is taken) and does not ask the
    strategist. A second gate in the watch asks for the watch's own token
    when kinds wait to be judged: while it is full Claude judges none, they
    come back next run, and the run is green. The research job has the same
    gate and does no research that day.
  - `card-questions.yml`: the step that fetches the questions asks the plan
    when one waits, before it marks them taken; the resolved lines the same.
  - `tutorial-review.yml`: the queue asks when an accepted change waits, and
    starts none while the plan is full.
- **No reading is not a full plan.** A gate that fails, or gets no reading,
  lets the run go on as before (`continue-on-error`, a warning in the log).
  A wrong "full" would stop all of Claude's work silently; a wrong "room"
  costs what it cost before this decision.
- **A session the plan refused is not a try.** The plan can fill between
  the gate and Claude's start. A session with no tool use and a refusal
  (`scripts/claude-usage.mjs` `refusedOf`) did no work. A fix of a user
  issue then keeps its try number and comes back in 15 minutes, its card
  says "Claude could not start, because its plan is used up", and its
  instruction gets no answer, so the watch takes it again
  (`NO_START_NOFIX`, `tellNoStart`). A video's change is told nothing, so
  it is taken again after 3 hours instead of being marked failed.
- **The gate has its own job where the job writes.** `follow` writes to
  pull requests and runs no Claude, so the team's gate is a job of its own
  that holds only the Claude token and reads only. Where a step asks the
  plan itself (questions, videos), Claude Code gets only its token and what
  npx needs from the step's environment.
- **The dashboard's buttons are on again.** Nothing sent is lost now, so no
  button is off (`CLAUDE_OFF`, `claudeHolds` are gone). The line under the
  top bar stays and says that everything sent is kept; the answer to a tap
  says Claude starts on it after the plan starts again, and when.

What it costs: one tiny question each run of the watch (96 a day), and one
more only when something waits in the other workflows. The hourly reading
uses a few hundred tokens for the same question.

Not covered: an instruction that a run took in the minutes between the gate
and a refusal has used one of its two takes (`ops._user_issue_note_tries`),
and a video's change one of its three (`fix_tries`). Giving them back needs
a change to the database functions; the gate makes the case rare. The nightly look at the videos and the merge checks lose nothing:
the look only fails that night, and the merge checks have asked the plan
since 2026-12-16 (`2026-12-15-a-merge-check-proves-the-fix-before-it-closes.md`).

Not chosen: the gate reading the hourly reading from `claude-plan.yml`. It
is up to an hour old, and it is the agent team's plan only; the watch's
token has its own. Not chosen: a queue of its own for what waits. Each
thing already waits in its table until a run takes it; not taking it is the
whole of the change.

Reverse if: Claude Code tells a caller it is refused before any work is
taken (then the try can be given back where it was counted, with no
question asked first), or the questions become a cost worth saving.
