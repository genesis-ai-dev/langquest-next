# Claude's advice on the process puts teams first, and is checked each night

Date: 2026-12-26 · By: Caleb Koster · Status: accepted

Reason: Caleb asked if Claude's advice on the map of the videos and the issues
was on the right track. It was not. It wanted more work done, it gave the work
to a person, and for two nights it asked a developer to merge a pull request
that was already merged. The process was corrected that day
(`2026-12-26-teams-first-and-less-work-for-a-person.md`), but not the
instructions that the advice comes from (`2026-12-24-claude-looks-for-stuck-work-each-night.md`), so the next advice could have the same
faults. Caleb read four corrections and said: "Yes, please".
Reverse if: over a month, most warnings are judged "no help" or "not done", or
a fault that can hurt a team waited at a stage and no warning named it.

1. **One objective for both Claudes.** The look of each night had the goal
   "each issue and each video gets in and out as soon as possible", and the
   chat on the map had none. Both now read `scripts/advice.mjs`: a team loses
   no work and can always go on, with as little of a developer's time as
   possible.
2. **First a way with no person.** Each warning says how many minutes of
   people it needs in 30 days, and each suggestion of the chat says it too.
3. **GitHub says where a pull request is.** Our records keep a merge only when
   the issue closes after it: 65 of the 98 fixes that merged in 30 days had no
   such record. A script asks GitHub before Claude writes, and leaves out a
   warning that asks for work on a pull request that is not open.
4. **Claude judges its earlier advice each night, and drops what was no
   help.** Code holds the drop for 30 days, so it does not depend on Claude's
   memory. Advice that nobody did is not dropped: it can still be right, so
   Claude looks for a way with less work.

Considered: record each merge in our own steps and read only those. Rejected
for this: a record can be missed again, and GitHub is where the merge happens.
Considered: a column of its own for what became of the advice. Rejected: the
list of a look can hold it, with no change of the database.
