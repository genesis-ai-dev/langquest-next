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
