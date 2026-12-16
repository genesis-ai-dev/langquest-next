# The Research, Tutorial videos and Uploads pages have a timeline like the User issues page's

Date: 2026-12-15 · By: Caleb Koster · Status: accepted

Reason: after the User issues page got its timeline
(docs/decisions/2026-12-15-user-issues-timeline.md), Caleb said "Sure, put a
timeline on all these pages" to three more pages: Research (each research
item, from found to answered), Tutorial videos (each change to a film, from
the failure to the fix) and Uploads (each language's uploads, day by day). The
choices:

1. **One timeline for the three pages.** `apps/admin/src/pageLine.ts` draws a
   bar for each thing, its parts in the states over time, with the zoom, the
   strip of all the time and the window over the page of the User issues
   timeline. Each page gives it a spec (`pageLineResearch.ts`,
   `pageLineVideos.ts`, `pageLineUploads.ts`): its states and words, its bars,
   and what a tap opens. `pageIssueLine.ts` stays as it is.
2. **Beside the page's own view, opening on the timeline, 1 week on screen.**
   Research and Uploads get a switch ("Cards | Timeline", "Table |
   Timeline"); the browser keeps the choice. The Tutorial videos page's views
   are tabs, so the timeline is a fifth tab, Timeline; the page still opens on
   Waits on you (docs/decisions/2026-11-19-the-tutorial-videos-page-opens-on-what-waits-on-you.md).
3. **Research: the steps the agent team keeps.** An item's bar starts when the
   team found it (Waits on you for a choice the team asks, else Waits on the
   fix team), then follows its Linear issue's steps (`/ops/api/issueline`, the
   User issues timeline's read) and the instructions sent from its card, and
   ends Fixed or Rejected. The open bar ends in the state the card's pill
   says. The page's tabs choose the bars; a tap opens the item's own card.
4. **Tutorial videos: what `ops.tutorial_suggestions` keeps.** A change starts
   when it was asked (a suggestion, or an admin's instruction): Waits on you
   until an answer, then Claude, the test film, the merge, and ends at the
   next film of the video, or Rejected, Closed, No change needed, or Sent to
   Linear. The table keeps only the last move of a fix, so earlier moves of a
   fix are not on the bar. The server sends the moments
   (`apps/admin/src/sources/videoLine.ts`); a tap opens the change's cards
   that wait on someone, with their buttons, and what happened to it.
5. **Uploads: a row of days for each language.** The boxes are UTC days, as on
   the rest of the page, and their colour compares the day with the language's
   usual day (its usual week over 7; for days recorded, the mean of the days
   before the last 7). The days recordings arrived needed a new list:
   `diag.ops_uploads()` adds `arrivedDays` (migration
   `20261215233000_ops_uploads_arrived_days.sql`, read only). A tap opens the
   language in a window.

Not chosen: a stored history of each card's pill on these pages; the facts
the tables keep give the bars. A new tab on Research and Uploads: their lists
are in one part of the page, so a switch beside it is enough.

Reverse if: admins do not open the timelines, or a bar and its card disagree
often enough that the page needs a stored record of each state.

Amended (2026-12-16, Caleb Koster): a message to Claude from a card changes
its bar where the card changes, at the time of the send. Caleb sent an
instruction from a Tutorial videos card, and its bar stayed "Waits on you"
after a reload: the bar read only the change's own row, and the instruction is
a row of its own. Now an instruction carries on the bar of each change Claude
could not make on that video in that language, as the card takes it
(sources/videoLine.ts changeLine), and has no bar of its own; an instruction on
an app fix's Linear issue makes it Claude's until the answer. Before the server
has a message, the page puts it on the bar from the moment it was sent
(pageLineVideos.ts vlLife). On the User issues page the bar kept the
developer's wait only up to the instruction, not up to the last step
(pageIssueLine.ts ilLife). Research already did this; Uploads has no messages.

Amended (2026-12-16, Caleb Koster): each bar's name starts with a pill of its
state now, as on the User issues timeline (decision
2026-12-15-user-issues-timeline, amended 2026-12-16). Caleb tapped Fix it on a
Tutorial videos card, and the bar looked the same: the server had the new
state, but it was a few minutes at the end of a bar weeks long, too thin to see
at one week. The pill has the state's words and the bar's colour, solid; a bar
that ended names its end. The arrow at the end of a bar that goes on has the
colour of its state now (pageLine.ts lnNowPill). Research and Tutorial videos
get it from the shared timeline; Uploads shows day boxes, not states, so it has
no pill.
