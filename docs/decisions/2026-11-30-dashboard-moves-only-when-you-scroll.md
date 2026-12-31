# The ops dashboard moves only when the person scrolls

Date: 2026-11-30 · By: Caleb Koster · Status: accepted

Reason: Caleb (2026-11-30, thread "Stop the dashboard issue list from
jumping"): "the list of issues seems to keep jumping around on its own
depending on what's going on with the other issue cards. The screen should
only move from what the user is looking at if the user intentionally
scrolls. Otherwise I'm reading something and it's suddenly gone and I'm left
trying to find it again." On sample data, with the card read 200 px from the
top of the screen, a live update moved it: a card above grew (140 px), a new
card came above (370 px), two cards above went (744 px), the list sorted
again (744 px), and the card itself changed state and left the open tab
(gone). The browser's own scroll anchor did not help: `redraw` puts in new
HTML, so the element the browser held on to is gone.

Decided (`apps/admin/src/pageHold.ts`):
- **The page holds its own anchor.** The card, row or box with a name
  (`data-card`, `data-href` or an id) at the person's reading line is the
  anchor. After each change to the page (a MutationObserver and a
  ResizeObserver on `main`), the page scrolls by as much as the anchor moved,
  before the browser paints. The browser's anchor is off
  (`overflow-anchor: none`), so the two never pull against each other.
- **The person's own action moves the page.** A click or a key lets the page
  change as it makes it for one second, and the anchor is taken again after.
  So is the page's own scroll to a card (`focusCard`) and a new page (`route`).
- **A list of cards keeps its order on the page.** A new card comes first; a
  card the part sorts again keeps its place. A new page shows the part's
  order.
- **The card the person reads stays.** A card that leaves the open tab while
  it is on the screen stays, marked "Moved to <tab>", until the person
  chooses a tab or opens another page.

Not chosen: freezing all live updates while the person scrolls, or a "new
changes" button. The person would read old states, and Caleb asked that the
page change in place but not move.

After the change, in the same five cases, the card read moved 0 px.

Reverse if: an anchor pulls the page back from a scroll the person made, or a
list must show a new order at once (then show a mark that the order changed).

Amended (2026-12-15, Caleb Koster): a window over the page holds the page
still too. Scrolling in an issue's card on the timeline (a modal dialog)
also scrolled the User issues page behind it, once the card reached its end,
and the wheel over the dark area around the window scrolled the page as
well. Caleb said it is a bug. While a modal dialog is open the page does not
scroll (`html:has(dialog:modal)` in `apps/admin/src/pageBase.ts`, which keeps
the room of the scroll bar so nothing moves sideways), and a scroll at the
end of a dialog, a side panel or a box over the page stops there
(`overscroll-behavior: contain`). The page is where it was when the window
closes.

Amended (2026-12-22, Caleb Koster): what the person opened stays open too.
"When I look at the details view for a while (e.g., the bpmn swim lanes for
an issue), suddenly the detailed view collapses. Make sure it stays open."
The page reads its parts again every 5 minutes, and each new answer closed
Details in a card in a window over a timeline. In the card list it knew an
open Details by its place on the page, so after a new issue came first, a
different card opened and the one the person read closed. Now the page knows
each part under a tap by its own card and its words, without the counts in
them (`pageHold.ts` `keepOf`, `keepBack`), and gives it back its state and how
far it was scrolled sideways, in the list and in both windows.
