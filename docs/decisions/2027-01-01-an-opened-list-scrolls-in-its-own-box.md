# A long list that a person opens on the ops dashboard scrolls in its own box

Date: 2027-01-01 · By: Caleb Koster · Status: accepted

Reason: Caleb (2027-01-01): "on the overview page, when expanding the long
list of issues (e.g., 40 more), it should become a scrollable thing, not
expand the whole page like crazy. Apply this logic across the dashboard." On
sample data a tap on "40 more" made the Overview 2,700 px longer, so what was
under the list went away, and a tapped row's card was far above the row.

Decided (`apps/admin/src/pageMore.ts`):
- **An opened list is a box that scrolls.** It is at most 65% of the window's
  height (80% for a table or a grid, which is that long before the tap). A
  list shorter than that looks as before.
- **It holds for each list that a tap or a filter makes long**: the rows
  behind "N more" and "Show all N", each list under one tap ("N done",
  Resolved, earlier steps), and the list of the Issues page, whose filters
  stay in view.
- **Nothing moves by itself in a box either.** A change above the row that
  the person reads scrolls the box, not the page (`pageHold.ts`,
  `docs/decisions/2026-11-30-dashboard-moves-only-when-you-scroll.md`).

Not in a box: the reports and the emails of Messages, where a tap on a row
opens a whole card that needs the page's height, and the panel at the side,
which scrolls already.

Reverse if: people miss rows because they do not see that a box scrolls, or
the scroll stops in a box when they want to move the page.
