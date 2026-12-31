# One card holds one problem, and Claude repairs it everywhere

Date: 2026-12-31 · By: Caleb Koster · Status: accepted

Reason: one fault often stood in several places of the app, and each place came
to a person as a card of its own, days apart, with the same question. Other
cards held two problems, so a yes to one was a yes to both. Caleb Koster said
yes to this on the page "How repairs reach you": Claude looks for the same fault
in other places and repairs all of them on one card, and two different problems
get two cards.

- **The same mistake goes into one change.** The issue manager repairs each
  place it confirmed, also when a place needs a repair that differs a little,
  and also when it always waits for a person: then the whole fix waits, with one
  question. This changes the decision of 2026-12-11 (a team that finds an issue
  fixes it), which left such places out for the weekly research.
- **The reviewer looks for a place left behind** and refuses the fix when it
  finds one that `twins` does not name with a reason.
- **A different problem gets an issue of its own.** The manager names it in
  `others` of `fix.json`, at most two a try, in the words of a card and with
  what shows it. The job `open` files it with the label "Found by Claude", so
  the fix team takes it, and the first card names it
  (`scripts/user-issues-others.mjs`). An open issue with the same title gets no
  second one.

Rejected: a new Claude session after each fix that looks only for the same
mistake. The manager has a worker for that already, and a session more for each
fix costs as much as the reviewer.

Reverse if: fixes become so large that a person cannot read one, or most of the
issues filed from `others` turn out not to be problems.
