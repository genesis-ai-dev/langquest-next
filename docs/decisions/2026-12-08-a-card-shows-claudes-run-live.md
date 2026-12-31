# A card shows Claude's run live, and each card shows its pictures on its face

Date: 2026-12-08 · By: Caleb Koster · Status: accepted

Reason: Caleb sent an instruction from a user report's card (LAN-383). The
card had no box: "Tell Claude what to do" opened the issue's card on User
issues, so the report card showed nothing of it. Back on User issues the
words were above the box and out of view, and the only status was a line
written as if Claude said it. Then for 16 minutes nothing changed: the
steps table (`docs/decisions/2026-11-24-each-issue-card-shows-its-steps.md`)
keeps the run's start and its end, and nothing between. He asked that it be
obvious, in real time, what happens when a developer tells Claude what to do,
and that every card shows its pictures as the Prayer Robin dashboard does.

- **Every card of an issue has the same talk and box.** A user report's card
  has the issue's box (`issueTalk`), so each issue still keeps one talk; it
  is the same talk on both pages. The report card links the issue's card on
  User issues and does not send the person there to write.
- **After a send the card shows the run, read from GitHub.** Under the
  admin's words: a check line ("Claude got your words"), then the run's
  stages (reads your words, finds the cause and changes the code, tests,
  pictures, a second Claude reads it, the pull request opens), each with its
  state and how long it took, the step that runs now, and a link to the run.
  The Worker reads the run of `user-issues.yml` that started at the send
  from the GitHub API (`/ops/api/run`, `sources/claudeRun.ts`, with
  `ADMIN_GITHUB_TOKEN`) and the page reads it again each 10 seconds while a
  card shows one (`pageLive.ts`). When the run ends the page reads the talk
  again, and Claude's answer takes the place of the stages. The page
  follows the new words for 30 seconds after a send, until the person
  scrolls. No new table and no new secret: GitHub keeps the job steps.
- **Pictures sit on the card face, at the left.** Before and After, each
  with a caption; a tap opens both full size. Before is the job's picture of
  the problem, else the screenshot or picture the person sent. When there is
  no After, a dashed box says why. With no picture, the diagram of the steps
  takes the same place. Pictures are no longer under Details or behind
  "Show screenshot". This is how Prayer Robin's console draws a card
  (`web/admin/console.js`, its `ipic` column).

Not chosen: a database row for each GitHub step (the job log already has
them, and the run is the only writer that knows them); a push channel to the
page (a read each 10 seconds is enough for stages that take minutes).

Reverse if: GitHub's API limits stop the reads (one read each 10 seconds for
each open card with a run), or the work moves off GitHub Actions.

Amended (2026-12-21, LAN-327 fix by the agent team): the page reads a run
only until it sees the run end, since GitHub never changes an ended run. On 2026-12-21 an admin
told Claude to merge the fixes of 13 cards in 15 minutes. Their runs had all ended by 14:51,
but each card waited for an answer that did not come, because the watch's
Claude failed each run until 16:51. So the page read every ended run each
10 seconds, in two tabs, until the cards' 2 hours ran out at about 16:45.
That is two GitHub calls each read, against the dashboard's 5,000 an hour.
The Worker answered 6,741 of the reads with an error, in waves that start
each hour and stop near its end, as GitHub's hourly allowance runs out and
comes back. The reverse condition above came true. The
reads of runs that still run stay as they were.
