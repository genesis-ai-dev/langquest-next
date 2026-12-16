# A developer's Claude thread watches the fix team and steers it with notes, as an admin does from a card

Date: 2026-12-14 · By: Caleb Koster · Status: accepted

Reason: Caleb told the dashboard's Claude to make LAN-385's recommended fix,
and asked a Claude thread to watch the fix team's work, judge it as a senior
reviewer, and steer it when it falls short; "if you're not able to babysit
agentic activity from the dashboard, build in this capability". A thread
could read the run's jobs on GitHub and the notes in production, but not
answer: a note goes in only from the ops dashboard, which needs a Global
Viewer's sign-in with an authenticator, and a thread cannot sign in. Its only
other ways were to take over the fix (which skips the team it was asked to
watch) or to change the skill for the next issue (which leaves this one as
it is).

- **A thread sends a note through a workflow of its own.** `npm run fix-team
  -- note LAN-12 "words"` dispatches `fix-team-note.yml` on main; it sends the
  words to the Worker's `POST /api/user-issues?note=1` with GitHub's OIDC
  token. The Worker lets in only that workflow for that path
  (`FIX_NOTE_RULE` in `apps/web/worker/userIssues.ts`), only for a run started
  by hand, and keeps the words as a note of the run's `actor`, the GitHub
  login that dispatched it (`ops.user_issue_notes.thread`, migration
  `20261214223000_thread_notes.sql`), with the checks an admin's note has (an
  issue the watch knows; three waiting at most). No new key: dispatching a
  workflow needs write access to the repository, which a thread already
  has to push code.
- **Not a run of `user-issues.yml` itself.** That workflow's runs share one
  concurrency group without cancel: while a fix runs (up to 150 minutes),
  each scheduled watch replaces the one that waits, and a dispatched run with
  a note in it would be dropped.
- **The team takes it as a developer's review.** The next run hands it to the
  issue's manager as an instruction with `from: thread` and the login; the
  skill says to do what it says or answer why the code shows otherwise. A
  thread's words never count as "merge it" (`saysMerge`): the gate's rules
  for a merge without a person stay a person's.
- **The card says who wrote it**: "Claude thread of <login>", not "An admin".
- **Watching needs no new access**: `npm run fix-team -- watch LAN-12` reads
  the notes with Claude's steps live, the runs and the step each job is on,
  the last fix record and its pull request, as claude_reader and with `gh
  api`.

Reverse if: a thread's notes push the team to worse fixes than an admin's
would (read the answers to thread notes against the reviews that follow), or
the repository gets writers who must not steer the fix team; then let in
only a list of logins.
