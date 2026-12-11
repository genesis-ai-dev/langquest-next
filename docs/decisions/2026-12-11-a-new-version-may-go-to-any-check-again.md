# A new version may go to any check again, from Done and from the record

Date: 2026-12-11 · By: Caleb Koster · Status: accepted

Reason: Caleb found in a demo on 2026-12-11 that, with the peer check and the
back translation in one step, Version 1 passed the peer check and Version 2's
Done offered only the back translation. Its button was dimmed until he said
what changed, so it looked disabled. He could not send Version 2 to the peer
check again from Done. He called it a bug. Anyone can ask anyone for
feedback, and the Versions page already lets any version go to any check
(docs/decisions/2026-12-02-ask-for-review-on-any-version.md).

What was chosen:
- Done (`recordModel.ts nextAfterDone`, publishing) lists, in flow order,
  the checks of the step the passage waits at that nobody is asked for yet,
  and every check an earlier version passed (or that was set aside) up to
  and including that step. When every step is done, it lists every check.
  A check already asked for, or whose feedback waits for its answer, is
  left out as before.
- The pick stays the step the passage waits at (`pick`): edits after review
  never force re-review. A check offered again is never picked for the
  person. When nothing is left to do, nothing is picked, and the button
  finishes the version until a check is tapped.
- The record's ask page (`recordModel` `nextKinds`) offers the same again
  for the latest version: a check passed only on an earlier version, up to
  the step the passage waits at. The main button still asks for the step's
  check.
- No event or fold changes. Asking about the latest version writes
  `v1.RequestMade`, as before. The back translation's own Done
  (`recordedKindId`) is unchanged.

Not chosen: picking the check the new version has not passed (as the
Versions page does): it reads as if each edit needs review again.

Reverse if: teams send each new version back to checks it does not need,
and the list of checks at Done gets in the way.
