# A video's window asks its question first, with its answers, and an answer ends the problem

Date: 2026-12-26 · By: Caleb Koster · Status: accepted

Reason: Caleb tapped "Work without internet" (English) under "A person
answers" and had "no idea what's going on": the window said "Change not made"
and "Up to date", and its first box asked nothing. The question, whether the
voice's pauses stay, stood in a second card further down, with pictures of
other faults in the Tagalog and Burmese films. He asked for a dashboard from
which he can fix the video's issue himself. Decided:

- **What a person must answer comes first** (`vsWindow` in
  `apps/admin/src/pageVideoStages.ts`), with its own buttons and box. The box
  about the video in general is folded under it.
- **An old question about every language does not take in a new film's fault**
  (`groupProblems` in `apps/admin/src/sources/videos.ts`), by the same rule
  that says which films Claude's look must read (`filmAnswer`). This narrows
  `docs/decisions/2026-12-16-one-card-and-one-issue-for-each-video-problem.md`,
  which put every held film with any question about its video.
- **A stopped change has an answer that ends it**: "Keep the video as it is".
  When a look has named the choice, "Try again" and "Fix it in the app" leave
  the card, since neither answers it.
- **An instruction ends the change it answers** when its own change merges or
  needs none (`answers`, a trigger in
  `20261226220000_tutorial_stopped_ends.sql`). Before, the stopped change stood
  in the line for good, and its card came back after 30 days. An answer an admin gave before
  this change counts too: the migration ends the stopped change it was about.

Considered: ending the stopped change as soon as an instruction is sent (an
instruction that fails would then lose the problem).

Reverse if: more than one film a week gets a card of its own for a fault that a
waiting question already names.
