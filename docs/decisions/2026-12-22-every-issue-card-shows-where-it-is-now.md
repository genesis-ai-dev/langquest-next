# Every issue card shows where the issue is now, as a row of dots

Date: 2026-12-22 · By: Caleb Koster · Status: accepted

Reason: Caleb tapped "merge it" on the LAN-300 card. The card said "Nothing.
Claude works on your message now." while the run that took the message had
failed (the watch stopped at a name it did not import), and its So far said
that pull request 1312 merged on Dec 17, though 1312 was an open draft. Claude's
run was shown only under Details, in the talk. He asked that a card show at
once what happens now, "even a timeline of dots of significant developments
with a pulsing dot on the current thing happening", so the reader knows
whether to act, on every issue.

- **A row of dots leads every opened card of an issue** (`pageTrack.ts`),
  above the face (`docs/decisions/2026-12-16-every-card-face-is-five-short-lines.md`):
  Found, Fix written, Merge started, Checks, Merged, Live. While a message
  waits for Claude's answer, two dots go after the last done one: the
  message, and Claude's work on it (waits for Claude, works on it, the run
  failed, Claude did not answer). The dot of what happens now pulses, a dot
  that waits on a person is amber, a dot that failed is red. A word at the
  end says who acts: Nothing for you to do now, Your turn, Failed · Claude
  tries again, Failed · tell Claude, Done. The pill of the folded card has a
  small dot too: it pulses while something happens, red when a step failed.
- **What to do says what the dots say** (`pageFace.ts issueTodo` reads the
  dots): a failed run, a message no run answered, failed checks.
- **The dots come from what is true now**: the issue's way, the pull
  request as GitHub says it (`sources/fixes.ts`: draft, conflict, auto-merge,
  and the checks of a pull request whose merge started, one read each), the
  messages, and Claude's run as the page reads it (`pageLive.ts`). The page
  draws the dots again each 2 seconds from what it read, and reads the pull
  requests again each 2 minutes while a dot waits on GitHub.
- **A step the database kept is not a merge GitHub denies**: a `merged` step
  whose pull request GitHub says is open is left out of So far and named as
  what it was in Steps. The step came from Linear: `server/linear.ts` takes
  the highest pull request linked to an issue as its fix when the issue is
  set done, merged or not.

Not chosen: a new table of states (each fact already has its source, and a
copy would go stale, as the `merged` step did); reading every pull request's
checks (only one whose merge started needs them, and each read spends the
dashboard's GitHub allowance).

Reverse if: admins say the dots and What to do disagree with what happens,
or the reads of the checks run out the dashboard's GitHub allowance; then the
dots keep what the page reads already and leave out the checks.

Amended (2026-12-22, Caleb Koster): on the LAN-295 card he asked to see "how
long a step in progress has been running for", and found that the timeline
said "Waits on you" while the dots said that the checks run.

- **Under the dot of what happens now stands how long it goes on** ("running
  for 7 min"). The checks count from the first check of the newest commit,
  the merge queue from the pull request's entry into it, the deploy from the
  merge, Claude's work from the start of its run. Between two tries to prove
  a cause nothing runs, so that dot says when the last try was. A step whose
  start nobody knows says no time.
- **One rule says who acts, for the pill, What to do, the dots and the
  timeline** (`pageIssues.ts issueWay`). An open pull request waits on a
  person only until its merge started. With auto-merge on, it merges when its
  checks pass, whoever wrote it. After a conflict or a failed check it waits
  on a person again, but a fix that Claude merges alone goes back to Claude.
- **The timeline changes colour when the merge started**, a time GitHub
  gives. The page reads the events of each pull request whose merge started:
  one more read each.
- **The card follows the pull request that Claude's record names as the
  fix**, when several open ones name the issue. LAN-295's card followed pull
  request 1383, which named the issue only as an example, while the fix,
  1381, was a draft that waited for a yes.
- **Claude's work on a message shows at the top of the opened card**, under
  the dots: that Claude got the words, how it reads them, and each step with
  its time (`pageLive.ts`). It was only under Details, where he found it and
  asked for it on the card. The talk under Details says where it is.

Amended (2026-12-26, Caleb Koster): the dots after Fix written show only when
a pull request exists, and while a message waits for Claude only when a merge
has started (`docs/decisions/2026-12-26-a-list-of-next-steps-holds-only-claudes-own.md`).
