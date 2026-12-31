# Claude checks each fix that waits for a person again, one time each day

Date: 2026-12-31 · By: Caleb Koster · Status: accepted

Reason: many fixes of the agent team wait days for a person's yes, and main
moves on. Nobody looked at a waiting fix again. On December 31, 3 of 28 waiting
fixes had a fault that showed only when somebody read them again (one took back a
newer change, one had a conflict with main), and one problem was already repaired
by another change. Caleb said yes to this: "Claude checks
each waiting repair again. Claude corrects the repair, or closes the card when
the problem is gone. Claude also asks if we now have a simpler way (you saw one:
Backblaze can bring back a lost recording)." And how often: "yes, perhaps just on
a daily basis (not after every single change to the main branch, or ai usage will
skyrocket)".

Decided (`docs/agent-team.md`, "The daily check of the fixes that wait"):

- **One time each day, before the admins' morning, and code first.** Code finds
  the fixes for which main changed, and the ones that conflict. Claude reads only
  those, all in one session for up to 10 fixes. On a day with nothing new, no
  Claude runs.
- **One of four findings for each fix**: still right, a fault now, the problem is
  gone, or a simpler way now.
- **A fault or a simpler way goes back to the issue's manager**, who writes the
  fix again on the same pull request. The rule reads the new version as a new
  fix, so one with no choice in it merges after its day
  (`2026-12-31-a-fix-with-no-choice-merges-after-one-day.md`). One that a person
  stopped or wrote about waits for their yes. A new version that does not pass
  leaves the old one as it was, and Claude writes a fix again at most as often as
  the flow's tries. Meanwhile it is no question on the ops dashboard.
- **"The problem is gone" closes nothing on one agent's word.** It goes to the
  proof that each merge already gets
  (`docs/decisions/2026-12-15-a-merge-check-proves-the-fix-before-it-closes.md`).
  The issue closes with that proof, and then its pull request closes too.
- **It lives in `linear-sync.yml`**, with that proof. Only that workflow may ask
  for a proof, so no other job gets more access to production.
- **The record is in the pull request**, so it needs no new table.

Considered: a check after each merge into main. On December 30 and 31 about 60
pull requests merged in 30 hours, so it would cost many times more, for fixes
that wait days. Considered: one session for each fix. Each would read main's
changes again. Considered: only the conflict that git finds. It misses an old copy
of a function that takes a change back, and a problem that is gone.

Reverse if: for a month the check finds nothing that a person would have missed,
or it sends good fixes back to be written again more often than bad ones.

Amended (2026-12-31, Caleb Koster): the line in the pull request stays, since the
fix team writes it there, but nobody else reads it. One reader puts it in the
database (`ops.pull_requests`, `server/pulls.ts`), and the dashboard reads that:
[the ops dashboard keeps each fact once](./2026-12-31-one-list-and-one-rule-for-the-dashboard.md).
