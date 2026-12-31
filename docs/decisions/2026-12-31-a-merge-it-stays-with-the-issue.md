# A "merge it" stays with the issue while the fix does the same thing

Date: 2026-12-31 · By: Caleb Koster · Status: accepted

Reason: a "merge it" on an issue's card merged one exact version of the code.
When main changed the same files, or a check failed, Claude put the same fix
on the newest code, and the word was gone: the card asked for it again. On
December 22 two fixes for backups got a "merge it", one of them twice, and
both still waited on December 31, though nothing a person sees in them had
changed. The person who writes "merge it" chooses what the fix does for
people, not its lines of code. Caleb: "ensure a merge it command stays with
the issue even after claude needs to change some things after".

Decided:

- **The word is for what the fix does.** It holds from the moment a person
  writes it until that fix is in main, over each new version Claude writes:
  after a conflict, a red check, or a new try (`mergeSaidAt` in
  `scripts/agent-team.mjs`).
- **Three things must agree that it is the same fix.** Code finds the version
  the person said yes to, on the fix's branch at that time (`approvedVersion`
  in `scripts/user-issues-fix.mjs`), and keeps it where the manager cannot
  write. The manager says whether the fix does the same thing for people. The
  reviewer, a second Claude that did not write it, compares the two versions,
  and that the new one takes back nothing main has now. Typecheck and the
  tests must have run, and guardrails still hold the merge.
- **A different fix asks again.** When the fix does something else for people,
  or a person asked for something else later, it waits, and the card says
  what is different.
- **It ends** when the fix is in main, when a person writes "don't merge" or
  "show me first", or when a person closes the pull request. A Claude thread's
  words never count as a "merge it", as before.

Considered: merging any later version with no second look. A rewritten
migration can put back an old copy of a function that main changed since, with
no conflict in git, so somebody must compare. Considered: asking the person
again with a short list of what changed. That is the wait this removes.

Reverse if: a fix merges by a kept "merge it" and does something the person
did not choose; then a changed fix waits again.
