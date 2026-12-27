# An issue card says when its problem is gone from the page, and shows Linear's title

Date: 2026-12-14 · By: Caleb Koster · Status: accepted

Reason: on 2026-12-14 Caleb asked whether the issues on the ops dashboard
tell the truth. Of the 22 open issues, 12 were filed for a dashboard line
that the page no longer showed: the build, workflow, slow-route and server
error lines of LAN-312, LAN-310, LAN-361, LAN-382, LAN-376, LAN-319,
LAN-327, LAN-225, LAN-406, LAN-354, LAN-331 and LAN-300. Their cards still
said, in the present tense, what was wrong when the watch filed them ("the
web app on Cloudflare does not have that merge yet"), with the pill "No fix
yet" or "Waits on you" and no word that the problem had gone. The live check
of 2026-11-26 (`docs/decisions/2026-11-26-the-live-check-decides-and-linear-follows.md`)
covered only the other way: a closed issue whose line shows again. Also, 14
of the 22 cards showed a title that Linear no longer had: the issue manager
and the team rename an issue in Linear once they know its cause, and the
dashboard took Linear's title only with a change of state.

- **The live check also says when a problem is gone.** An open issue whose
  every key is a dashboard line's, whose parts answered, and none of whose
  lines is on the page now (an admin's resolved line counts as on the page)
  is gone (`apps/admin/src/pageFixes.ts` `goneIssues`). Its card says so
  first, above the old words: "The problem is not on this page now, and no
  pull request fixed it. Close LAN-x if it is done, or tell Claude what to
  do", or that its pull request still waits, to stop it coming back
  (`pageIssues.ts` `goneSaid`). With no fix that waits, its pill is "Gone
  from the page" on Waits on you, since a person closes it
  (`issueWay`). An issue of a phone's own kinds is never marked: no line
  shows those, and the page holds no time of their last hit.
- **A person or a merge still closes an issue**, as the decision of
  2026-11-26 says. The card never says the problem is fixed, only that the
  page does not show it now; the Close button on the card is one tap.
- **The card shows Linear's title.** The page's read of Linear's states
  (`server/linear.ts` `states`, each 2 minutes while User issues is open)
  takes each issue's title too, and `ops_user_issue_states()` keeps it
  when it differs (migration
  `20261214170000_user_issue_titles_follow_linear.sql`).

Not chosen: closing an issue in Linear by itself when its line goes away
(the reasons of 2026-11-26 hold: a line can go for a part that did not
answer, or come and go); a new tab for gone issues (the cards keep the tabs
Caleb knows; Waits on you is where a person acts).

Reverse if: gone cards pile up on Waits on you and nobody closes them in a
week. Then the watch closes an issue whose lines stayed gone past two of
their checks, with no pull request open, and says so on the card.

Amended (2026-12-27, Caleb Koster): "Gone from the page" is no longer a pill,
and such an issue no longer waits on a person for that reason alone. Caleb saw
five issues with it on the timeline and could not tell what it meant or what
he had to do. Two of them hid a question that Claude had asked him (LAN-312,
LAN-330), and three waited on Claude (LAN-300, LAN-596, LAN-644): the fix team
takes an issue in its order whether or not its line shows. Now the pill says
who acts next, as for every other issue. That the problem does not show stays
on the card as a fact: "Does not show now." starts What you see, and Next says
that no pull request fixed it, so it can come back. When Claude stopped, What
to do still offers to close the issue. Still nothing closes an issue only
because its line went away.
