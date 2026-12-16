# A closed issue of a failure the app handles comes back only when more people hit it than before

Date: 2026-12-04 · By: the admin who claimed LAN-350 · Status: accepted

Reason: LAN-350 counts the requests the app stops when the server gives no
answer in time (`expected:request stopped:TypeError:no_answer`, decision
`2026-11-26-every-request-ends-and-a-network-change-stops-it`). Its first fix
(PR 745) cut the stops from about 2,700 a day to a few, and the merge closed
the issue. A few stops on slow links are correct, and they stay every day. A
close set the kind's people to 0, so decision 202's "back only after the fix,
at least twice as many as when last looked at (and two)" meant two people. Two
people a day after the fix opened the issue again on 2026-12-04, and every close
would do the same. Claude offered three choices on the issue's card; the admin
chose the first: for a failure the app handles and counts, a closed issue opens
again only when more people hit it than before the close.

- A close keeps the people of a kind of the family `expected`
  (`ops.user_issue_keep_people`, a trigger on `ops.user_issues`, so the watch's
  close and the card's close both keep them). Every other family is still
  counted from 0 at a close, as decision 202 says.
- `ops_user_issue_watch()` hands a fixed `expected` kind back only when the
  people who hit it more than a day after the fix are more than the kind had
  before (at least two). Other families keep twice as many, and at least two.
- Kinds of that family closed in the week before the migration get their
  people back from the week before their fix.

Migration `20261204163000_user_issue_expected_back_on_more_people.sql`;
`docs/diagnostics.md` (Closed in Linear stays closed) says the rule.

Considered: cancel the issue after the fix, so the watch calls a small count
noise and looks again when the number of people doubles (the issue then says
the problem needs no fix, which hides a real fix that did not hold); change
nothing (each close brings the issue back).

Reverse if: a fix of a handled failure that did not hold stays closed for a
week while the number of people climbs back to what it was, or a handled
failure's count is a real fault for most people who hit it.
