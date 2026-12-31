# The agents fix what can hurt a team first, and make less work for a person

Date: 2026-12-26 · By: Caleb Koster · Status: accepted

Reason: the agents are here so that a translation team loses no work and can
always go on, with as little of a developer's time as possible. On 2026-12-26
they did not do that. In 14 days Claude's own checks filed 234 issues and no
report came from a team. 30 fixes waited for a developer, against a limit of
10, so a fault that shows "All uploaded" while a recording still waits did not
start, and faults that a film check found did. A fix waited 56 hours (median)
for a merge; Claude needed 16 minutes to write one. Caleb asked if the agents'
own suggestions (more retries, higher limits) were right, read five changes in
their place, and said: "go ahead and implement the first 5 of the 6
recommendations you listed above".
Reverse if: a fix of a screen that merged with no person breaks a screen or a
UI test twice in a month, or a team reports a fault that a daily research
topic would have found.

1. **A small fix of a screen merges alone.** The file rule let a fix change
   the app and its unit tests, but not the web app's UI tests, the list of
   those tests, or the app's size limit. A fix of a screen must change those
   too, so it always waited. Now a fix may change a numbered UI test and its
   helpers, `docs/ui-test-suite`, and raise the size limit by at most 1,000
   bytes. The files every UI test runs on, and the sign-in and account
   helpers, still wait. The reviewer reads each one first, as before.
2. **What can hurt a team goes first.** An issue with priority Urgent or High
   starts also while more than 10 fixes wait. A film fault does not: it starts
   after those, one in a run, while 10 or fewer wait. The strategist names at
   most 5 issues that can hurt the teams, and the watch raises each to High
   once, with a comment. A person's later choice stays. A fix whose issue is
   closed does not count as one that waits.
3. **Fewer issues.** The research runs each Sunday, not each day, and only on
   lost work, privacy and security. It files an issue only for those three.
   The other topics run when a person starts them.
4. **One short list each day.** The dashboard's Overview shows the few things
   that wait on a developer, each with one recommended answer, and one button
   that accepts them.
5. **Film less.** The changes to a video's screens collect for 14 days after
   its film, and it is then filmed one time. A video with no film, a change to
   its script, a problem that waits for its next film and a video that a person
   names are filmed at once. A held film is not made again while the video
   reads the same. About 427 films were made each day and about 66 could be
   uploaded; in the newest filming of 8 languages, 103 of 121 films were held. About
   750 videos (50 in 15 languages) in 14 days are about 54 films a day.

Considered: raise the limit of 10 waiting fixes. Rejected: a longer queue does
not make a developer read faster, and two old fixes of one file then conflict.
Considered: stop the research completely. Rejected: it found the "All
uploaded" fault and several security holes. Considered: let any fix with a
green check merge. Rejected: sync, data and sign-in faults can lose work that
no one can record again.

Amended (2026-12-26, Caleb Koster): the fix team also gets the research's
issues with the most serious first. `ops_research_waiting()` named the 10
oldest, so a new issue of high severity (LAN-611) waited behind 10 older ones
of low and medium severity, whatever its priority. Now it names 30, by
severity and then by age.

Amended (2026-12-31, Caleb Koster): the limit of 10 waiting fixes in point 2
is gone. The most urgent issue starts first, and a film fault starts also
while many fixes wait
(`docs/decisions/2026-12-31-urgency-decides-which-fix-starts-first.md`).

Amended (2026-12-31, Caleb Koster): point 4 is replaced. The short list on the
Overview had at most 10 things, only those with one recommended answer, and
one button for all of them. Now one page, "Your questions", has everything
that waits for a person, and each thing has a picture and its own Yes and No
(`docs/decisions/2026-12-31-one-list-with-all-the-questions.md`).
