# The User issues page has a timeline: one row for each issue, its states over time, its card over the page

Date: 2026-12-15 · By: Caleb Koster · Status: accepted

Reason: Caleb asked for a timeline view on the User issues page, with each
issue on its own line, zoom like the Releases page, a row that is free again
for a later issue once its issue is resolved, each issue's bar showing how
its state changed, and a tap that shows the issue's full card. He saw a
concept built from the real history of the 69 issues and said "do it", with
the card as a window over the page that a tap outside closes, not a detail
under the timeline. The choices:

1. **Beside the cards, not in place of them.** A "Cards | Timeline" switch
   sits at the right of the tabs; the tabs and the cards stay as they were,
   and the tabs choose which issues the timeline shows too. The browser keeps
   the admin's choice.
2. **The states come from the steps.** The page keeps no record of each pill
   a card showed. `diag.ops_user_issue_line()` (migration
   `20261215050000_ops_user_issue_line.sql`) gives every kept step of each
   issue with a step in the last 90 days, with only the facts that decide a
   state (kind, the fix's decision and verdict, Linear's state, the pull
   request), and no words. The page turns them into the card pill's words:
   found = No fix yet; a try = Claude acts next; a plan = Claude proves the
   cause; a fix that keeps the rules = Merges when checks pass; a fix a
   developer must read, or a person must decide = Waits on you; a merge or
   Deploying = Merged; Live or a close ends the bar. The open bar ends in the
   state the card's pill says now, so the bar and the card agree. "Gone from
   the page" has no history, so it shows only as the open bar's end.
3. **Its own read, only when the timeline opens.** The Worker answers it at
   `/ops/api/issueline` (`apps/admin/src/sources/issueLine.ts`); the cards'
   own read (`diag.ops_user_issue_steps()`, the last 25 steps for each card)
   is unchanged.
4. **One row for each issue.** Issues take the first row whose last issue
   closed at least 8 hours before they start; an open issue keeps its row. An
   issue closed and then open again stays one bar, with a dashed line for the
   closed time.
5. **The card is the card.** A tap moves the issue's own card from the
   hidden card list into a window over the page (`pageIssueLine.ts` ilOpen),
   so every button, the talk with Claude and its steps work as in the list.
   A redraw of the page puts the new card in the window, with what the admin
   typed. A tap outside the card, the × or Escape closes it.

Not chosen: drawing the timeline in its own element like the Releases line;
it lives in the User issues part, so the tabs and the cards it opens are the
ones the page already draws. A record of each pill over time was not added:
the steps hold the same facts.

Reverse if: admins never open the timeline, or the bars and the cards' pills
disagree often enough that the page would need a stored record of each pill.

Amended (2026-12-15, Caleb Koster): Caleb asked for the Timeline, not the
Cards, as the view the page opens with, and for the last week, not All, as
the first zoom. The page now opens on the Timeline with "1 week" on screen
and the newest time at the right; "1 week" joins the zoom buttons between
"2 weeks" and "3 days". The browser still keeps the admin's choice of Cards
or Timeline, under a new name (`lq-issue-view2`), so a Cards chosen while
the cards were the first view does not hide the timeline once.

Amended (2026-12-16, Caleb Koster): after Caleb merged a fix from an issue's
card, the timeline showed the new state only in a thin part at the bar's end,
so he had to zoom in to see that the issue no longer waited on him. Each
issue's name on the timeline now starts with a pill of its state now, in the
card pill's words and the bar's colour, and the arrow at an open bar's end
has that colour. The name stays at the left of the screen while its bar goes
on there, so the state shows at every zoom. The bars are as they were.

Amended (2026-12-16, Caleb Koster): Caleb asked for a way to find an issue
from the timeline. A find box now sits over the timeline. While it holds a
word, the timeline shows only the issues whose LAN number, title or card has
every word typed, from every tab, and the box says how many it found. A
search finds an issue in any state, so a closed issue shows while the open
tab is chosen. When no issue found is on the screen, the timeline moves to the
newest one; Enter opens the card when the search finds one issue. The tabs,
the zoom and the bars are as they were.

Amended (2026-12-22, Caleb Koster): Caleb asked for a filter on the timeline
by who claimed an issue: you, each other team member, or no one. A "Claimed
by" row now sits under the find box, with All chosen first. It has a name for
each developer who has a claim now, since the page knows the team only by its
claims (`docs/decisions/2026-11-24-claim-issues-and-see-claudes-replies.md`).
The row works together with the open tab, or with the words in the find box,
and each choice shows how many of those issues it holds. The choice is not
kept after the page is closed, so nobody comes back to a timeline that hides
issues. The tabs, their counts and the cards are as they were.

Amended (2026-12-27, Caleb Koster): "The dashboard isn't clear about what
action I should take here, if any." The striped gold bar of "Gone from the
page" had no note in the legend and is taken out: every colour of an open bar
is in the legend, which a test holds. An issue that waits on the admin now
names the action in its pill ("Waits on you: merge pull request 12", "choose a
way", "tap Write the fix again"), from the card's own What to do, so the two
cannot differ. The note under the pointer says since when, the card's whole
What to do, and whether the dashboard shows the problem now. The line under
the timeline counts the issues that wait on the admin. An issue whose own fix
merged no longer waits on the admin because another issue's open pull request
names it (LAN-552).

Amended (2026-12-31, Caleb Koster): the timeline is the view Timeline of the page Issues, beside List
and Map
(`docs/decisions/2026-12-31-nine-pages-and-one-name-for-who-acts-next.md`).
