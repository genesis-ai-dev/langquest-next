# Claude's replies in Talk with Claude, and the words beside their button, follow the card words

Date: 2026-12-22 · By: Caleb Koster · Status: accepted

Reason: Claude's reply on LAN-539 kept every rule of form, and Caleb Koster
could not follow it: "I have no idea what it's talking about. Is it just
saying that it could not reproduce the issue? The recommended action at the
bottom is indecipherable to me." He said yes to the same plain-words rule for
the chat replies and the button texts as for the cards. Until now only the
face of a card had a fresh reader
(2026-12-18-a-fresh-reader-checks-each-issue-card.md), and the skill told the
manager to leave out of a reply what the card already says, so a reply made
no sense alone.

- **A reply stands alone**: the answer first, then what went wrong, what
  Claude did and what that shows, then what the admin must do
  (`docs/card-words.md` "A reply in Talk with Claude").
- **The words beside "Make this change"** say what Claude does after the tap,
  and what is different after it and for whom.
- **The fresh reader and the short writer read the reply and the offer too**,
  in the same step of the fix job, only in a run with an admin's message. A
  program keeps the writer's words only when the yes or no, the numbers and
  the commands are the same as before (`writtenChatOf`), because no person reads the
  reply before the admin does.
- **An offer must be a change that the workflow can make.** The LAN-539 offer
  was to undo the draft fix. An empty change leaves a draft fix as it is, so
  the tap would have changed nothing. So `closeDraft` in `fix.json` closes the
  draft's pull request, only in a run with an admin's message and only while
  it is a draft. An offer about a draft fix that is closed no longer shows.

Not chosen: only more rules in `card-words.mjs` (the LAN-539 reply passed most
of them; whether a reader can follow words needs a reader); rewriting the old
replies (they are a record of what was said).

Not covered: the answers of Ask Claude and of the Tutorial videos page, which
have checks of their own.

Reverse if: the writer changes what a reply means, or the two short sessions
cost more Claude use than the clear words save.
