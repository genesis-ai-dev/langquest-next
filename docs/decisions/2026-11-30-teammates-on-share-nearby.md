# Teammates are one list on Share nearby, and Sync and offline has no Teammates fold

Date: 2026-11-30 · By: Carl Sauder · Status: accepted

Reason: testing Share nearby offline on 2026-11-30, Carl found that Sync and
offline's Teammates card (15.4) mostly repeated what Share nearby shows of
teammates. Share nearby itself showed them twice: under "Teammates nearby",
those heard this run and how it stood with each ("Up to date"), and under
Ready to carry, a row for each teammate saying what this phone holds of their
work. He asked for one simple view on Share nearby of how this phone stands
with each teammate, and for the card on Sync and offline to go.

- **One Teammates list on Share nearby** (`teammateRowsOf`,
  `apps/mobile/src/screens/nearby.tsx`). Teammates heard this run come first,
  in the order the room heard them. Every other teammate Ready to carry lists
  follows, in its order. A person heard under two tags is one row.
- **Each row** shows the teammate's picture and name, and what this phone holds
  of their work, as Ready to carry said (`teammateSub`). A teammate heard this
  run has a badge saying how it stands with them: "Nearby", "Sharing now" or
  "Up to date". "Did not finish. It will try again." is too long for a badge,
  so it is an amber line under the row. Offline, where this phone shares while
  LangQuest is open, a line says until when, as the fold said (`quietWords`,
  15.8). "A teammate may be nearby" keeps its Connect.
- **Ready to carry keeps its card** ("What this phone holds": everything held,
  or what is missing and why), with no teammate rows. What was shared does not
  change.
- **Sync and offline has no Teammates fold.** It keeps Share nearby's row, Give
  LangQuest to a new person, and Me's "Recordings only on this phone" (15.5).
  `useNearbyTeammates`, `teammatesFoldLine` and the fold's words go.
- **Words:** only keys that already exist. The fold's three closed lines and
  "Teammates nearby" leave all 16 catalogs. The list's title is the fold's,
  "Teammates", and each row's help was the fold's help.

What it costs: a person sees how they stand with each teammate only on Share
nearby, one tap from the header's Share nearby button, where Sync and offline
used to answer it too. That includes the nudge to open Share nearby together
before the while-open window lapses (15.8).

This amends docs/decisions/2026-11-18-sync-and-offline-one-screen.md (its
2026-11-23 amendment added the fold),
docs/decisions/2026-11-23-share-while-langquest-is-open.md and decision 230
(the until-when line moves), and
docs/decisions/2026-11-30-share-nearby-in-every-header.md ("The Teammates
fold stays"). What was built is docs/nearby-sync-plan.md 15.19.

Reverse if: people want to know how they stand with teammates without opening
Share nearby, or teams let the while-open window lapse because the nudge no
longer shows on Sync and offline.

Amended (2026-11-30, Carl Sauder): each row also says when this phone last
finished a session with that teammate, or "unknown" with none in 14 days, and
flags a later try that did not finish. Its help is `nearby.last.help`, which
replaces the fold's help (docs/decisions/2026-11-30-a-phone-keeps-its-last-session-with-each-teammate.md).

Amended (2026-12-21, Carl Sauder): a teammate's row is the only place on Share
nearby that says how sharing with them stands and what went across. In Carl's
test the numbers for the other phone stood in three or four places (the card at
the top, the row, and a "What was shared" card for every session), and nothing
said plainly that a recording was sent or received. He asked for one place. The
row now counts recordings sent and received first, then changes and the rest,
each only once there is one, as they move and after, added up over every
session with that teammate since LangQuest opened. Why the last session ended
short, and what did not come, are lines under them. "What was shared" and the
"Up to date" banner go: the badge says it, and the switch's line still does. A
teammate whose recordings wait is not "Up to date": an amber line says so. The
badge sits under the name, since beside the counts it left them too little
width on a small phone. A teammate shared with keeps a row after they leave.
