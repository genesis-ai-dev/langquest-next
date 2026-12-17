# Claude chooses the steps for each message an admin sends on a user issue

Date: 2026-12-14 · By: Caleb Koster · Status: accepted

Reason: Caleb asked a question in "Talk with Claude" on LAN-385's card: does
the delete of old rows in small steps run on another thread, and do the old
rows change how the app reduces events? The card showed the six stages of a
code change, the last one "The pull request opens"
(`docs/decisions/2026-12-08-a-card-shows-claudes-run-live.md`). The stages
were the jobs of `user-issues.yml`, the same for every message, so a question
looked like an order to change the code. Claude did answer in words and
changed nothing, but the card said otherwise while it worked, and after the
run it showed the tests, the pictures, the second Claude and the pull request
as done though none of them ran. Caleb: a question must get an answer, not a
pull request; and there may be more kinds than questions and instructions:
"the agent should dynamically determine the steps it needs to follow next".

- **Claude reads what the message is, and chooses its steps.** The issue
  manager names what it reads the message as, in its own words (`kind`: "a
  question", "a change to the draft fix", "a fact for the team"), and writes
  the steps it will take to `.user-issues/steps.json`, before any other work.
  It writes the file again as each step starts and ends, and adds or drops
  steps as it learns more. No list of kinds and no list of words: Claude
  decides from meaning (`docs/decisions/2026-11-24-a-message-to-claude-starts-its-run-at-once.md`).
- **The steps go to the card live.** Claude's shell cannot reach the Worker
  (claude-code-action takes the job's OIDC request variables out of it), so
  a small process started before Claude (`scripts/user-issues-steps.mjs`, as
  `prod-read-relay.mjs` does for reads) reads the file each 3 seconds and
  sends it when it changed, with the job's OIDC token, to
  `POST /api/user-issues?steps=1`. The Worker keeps the steps only on the
  notes on that issue that the same run took
  (`ops_user_issue_note_steps`, migration `20261214180000_user_issue_note_steps.sql`).
  The page's live read (`/ops/api/run`) adds them from the database.
- **The card shows Claude's steps in the place of the manager's stage.**
  "Claude gets your words", then "Claude reads this as a question." and
  Claude's steps; before Claude wrote them, "Claude reads your words and
  chooses the steps". The stages after it (the tests, the pictures, the
  second Claude, the pull request) show only when they run: a job whose
  work step was skipped, and the pull request's job when there was no change
  to test, was not needed (`sources/claudeRun.ts` `WORK_STEPS`). A step that
  Claude left open when its job ended never shows as done.
- **A question gets an answer, and may offer a change.** The skill tells the
  manager to change no code for a question and to answer it result first.
  When the answer finds a change worth making, the manager names it in
  `offer` (one sentence). The card shows it under the newest answer with
  "Make this change"; the tap sends "Make this change: ..." back as a new
  message, which starts the normal run.

Not chosen: a separate quick Claude call to sort each message before the
run (it would need its own token and a fixed set of kinds, and the manager
reads the issue anyway); fixed step lists for each kind (Caleb asked for the
agent to choose); writing the steps to the run's log for the page to read
(GitHub serves a job's log only after the job ends).

Reverse if: the agent team's work moves off GitHub Actions, or the
manager's steps do not match what it does (the card must tell the truth).
