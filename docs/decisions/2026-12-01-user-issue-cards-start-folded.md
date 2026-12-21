# Each card on User issues starts folded to its title and the line under it, and opens on a tap

Date: 2026-12-01 · By: Carl Sauder · Status: accepted

Reason: Carl (2026-12-01): the User issues page of the ops dashboard "can be
a long list". He asked that each issue start as a card with only its Linear
number, title, status and time seen, with a control to open and fold it, so
an admin sees about 20 issues on one screen and opens the ones to look at or
work on. By time seen he meant the line under the card's title ("First seen
12 h ago · No fix yet", "1 person · First seen 4 h ago · The fix waits on its
merge"). He then asked that the product area pill (where the watch found
the problem: Phones and browsers, Server jobs, Web traffic, A person sent
it) go on that line too. Each short card
(`docs/decisions/2026-11-21-short-user-issue-cards.md`), with its lines,
buttons, talk and steps, was so high that a screen held only a few.
Decided (`apps/admin/src/pageIssues.ts` `foldCard`):

- **A card starts folded**: the Linear number, the title with the card's
  line under it (the people, when it was first seen and the step in words),
  the product area, and who acts next (the same pill the page's tabs sort by:
  Waits on you, No fix yet, Merged, Closed). Linear's own state stays in the opened card,
  under Details. A kind fixed before the watch saw it has no number and shows
  a dash. A folded card is 42 px high, so 19 fit in a 900 px screen.
- **The line is one button** (`aria-expanded`, `aria-controls`) that opens
  the card under it, and folds it again. Opened, the card is the short card:
  who claimed it, then Wrong, Known and Next, the buttons, Details, the talk
  with Claude and the steps. It does not repeat the number, the line under
  the title or the product area, which are on the folded line; Open in Linear
  is a button.
- **An opened card stays open** through each redraw while the page is open
  (`issueOpen`); a new page load starts with every card folded. A link that
  opens a card (`pageCards.ts` `focusCard`, from an Overview row or a user
  report) opens it.
- **Only User issues folds.** The line cards of the Overview and the cards
  of User reports and Tutorial videos keep their layout.

Not chosen: a `details` element for the fold (the page's redraw restores a
`details` by its summary's words, which change as the time and the state
change); keeping opened cards across a reload (the list would open on cards
the admin finished with).

Reverse if: admins open most cards to decide what to do (then the line needs
Next on it), or the list stays short enough that the open cards fit.

Amended (2026-12-21, Carl Sauder): every list of cards on the ops dashboard
now folds this way and starts folded, not only User issues: a page's lines
(Needs you, You decide, On its way, Watching), User reports, each message as
it came in, Research and the Tutorial videos lists. Carl asked that lists of
issues and items anywhere on the dashboard be "collapsible like the ones in
User issues" and "start collapsed to make dashboard sections smaller when
opened". A list with no Linear numbers leaves the number column out; a card
shown alone (under a video's square, in a timeline's window) stays whole
(`docs/decisions/2026-12-21-ops-dashboard-says-each-thing-once.md`).
