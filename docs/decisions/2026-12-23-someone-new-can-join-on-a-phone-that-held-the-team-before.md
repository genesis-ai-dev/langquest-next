# Someone new can be let in offline on a phone that held this team before: its newer data stays, and older data gives way to the inviter's copy

Date: 2026-12-23 · By: Carl Sauder · Status: accepted

Reason: in Carl's test of 2026-12-23 a new person was let in offline on a phone
whose earlier account had been deleted. Deleting or signing out of an account
leaves the team's streams on the phone. The join checked that nobody was on the
phone and that no unsent work was, and let them in. Then the phone refused the
starting copy, because a stream with anything from the server took none
(docs/decisions/0242-a-starting-copy-holds-state-member.md,
docs/decisions/2026-11-24-a-lost-or-short-copy-is-taken-again-and-updates-wait.md).
Every teammate it met afterwards failed the same way, and the person never got
in. The record said only `Error`.

The rule exists so that nothing a teammate sends takes the place of what the
server gave a member. That still holds: `adoptStartingCopy` refuses as before,
and it is the door of every room a member's phone runs. Only the join, which
runs with nobody on the phone, uses `SyncClient.adoptAsNewcomer`. For each of
the two streams, the organization and the language:

- downloaded here to the server's newest, and at least as new as the copy: it
  is kept, and counts as copied;
- older than the copy, or cut short before it was whole: the copy takes its
  place in one commit. What the log holds past the copy stays when nothing is
  missing between the two, and otherwise it goes too.

Either way the server's first download has the last word, as for any starting
copy. Unsent work is never touched, and a phone that holds any is still not
empty, so nobody joins on it. A phone that keeps its organization shows the new
person the organization's stream as the server gave it, which the server gives
every member at first contact.

Not chosen: clearing the team's data when an account is deleted or signed out,
since a shared phone's next member would download it all again, and phones that
hold it already would still refuse; and refusing the join on such a phone,
which would leave a team in the field with nothing to do but uninstall.

Reverse if: field records show a copy taken over the server's data that the
first download did not mend, or people joining on a phone that shows them a
team's data they should not see.
