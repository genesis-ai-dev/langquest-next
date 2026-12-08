# A phone keeps when it last finished a session with each teammate, for 14 days, and Share nearby's Teammates list says it

Date: 2026-11-30 · By: Carl Sauder · Status: accepted

Reason: with one Teammates list on Share nearby
(docs/decisions/2026-11-30-teammates-on-share-nearby.md), Carl asked that each
teammate's row say when the two phones last finished a nearby session, and
flag it when the latest try did not finish. A hung or dropped transfer
otherwise leaves a person unsure whether the two are up to date. Decision 230
keeps every meeting time off the phone, so that a taken phone does not say who
was together and when; its amendment of 2026-11-24 already keeps the day each
teammate was met on Share nearby for 14 days. Carl chose (2026-11-30):

- **Kept on the phone for 14 days**, with the same limits as the day-met note:
  none under a cover, and gone at any sign-out. Not only for as long as the app
  is open, which a restart would lose. Not until sign-out, which would say more
  about when than the day-met note does.
- **Day and time**, not the day alone.
- **Both kinds of session count**: on Share nearby, and quietly while
  LangQuest is open.
- **"Unknown"** when no session with that teammate finished in the last 14
  days.

What is built:

- **`nearbyLast:<org>/<language>`**, one line per teammate: `profileId`, when
  the last session with them finished (`okAt`), and when a later try did not
  (`failedAt`). Nothing else: no device, place or count. Written when a session
  with a known teammate ends, from both rooms' reports (`noteLastSession`,
  `nearbyCarry.native.ts`). A finished session sets `okAt` and clears
  `failedAt`. Any other end sets `failedAt`, except a teammate busy with someone
  else, which turned this phone away before anything was tried. A stranger or
  an unknown phone notes nothing. Times older than 14 days are forgotten at each
  read and each write (`lastSessionsKept`), and at most 64 teammates are kept.
- **It is cleared** the moment a cover is on and at every start while it is
  (`useNoMetUnderCover`), at any sign-out (`nearbySignOut.ts`), and at "Remove
  me from this phone" (`removeLocalPerson`).
- **Each row on Share nearby** shows, under the name, "Last shared today at
  3:10 PM", "Last shared Nov 28, 3:10 PM" or "Last shared: unknown". An amber
  line follows when a try after that did not finish: "The last try did not
  finish (4:02 PM)", or this run's "Did not finish. It will try again." Then
  comes what this phone holds of their work, and the until-when line (15.8).
  The row's help says both what "last shared" means and that it is unknown
  after 14 days; it replaces the old help, which said the row was not when
  the two last shared. A phone with a cover keeps nothing, so its rows say
  only what it holds.
- **Words:** five new lines in all 16 catalogs (`nearby.last.*`).
  `nearby.carry.teamHelp` goes. "Nothing new from them since you were last
  online" claimed what a teammate did, which a phone that has not met them
  cannot know, and beside "Last shared: unknown" it could be false (Carl). It
  now says what the phone holds: "This phone has none of their work from after
  you were last online".

What it costs: a taken phone now says when, to the minute, it last finished a
session with each teammate in the last 14 days, and when a try after that
failed. The day-met note already gave up the day for Share nearby meetings, so
this adds the time of day and the quiet meetings. Nothing leaves the phone:
no diagnostic names a teammate (235), and no store answer changes, since the
record is never sent anywhere.

This amends decision 230. What was built is docs/nearby-sync-plan.md 15.20.

Reverse if: a team's phones are taken and what this record says puts people at
risk, or people read "Last shared" as a promise that the two hold the same work
(it is when a session finished, not what each phone holds).

Amended (2026-12-08, Carl Sauder): a session cut once all its work had gone
across counts as finished. Since 2026-12-07
(docs/decisions/2026-12-07-a-session-sends-the-work-first-and-the-library-last.md)
the rest of a language's guides and Bible books come after the recordings, and
over the Bluetooth pipe they can take a minute. A session cut then said "Did not
finish. It will try again." in amber, and "The last try did not finish", though
every change and recording had come across. Carl asked for words that do not
put the work in doubt. A session now reports `workDone` once every change and
file either phone wanted came across, both ways, with none failed, capped, cut
for a waiting teammate or short of room, or once both said they wanted no files.
Such a session sets `okAt` and clears `failedAt`, as a finished one does
(`sessionOutcomeOf`). This run's line under the row, and its card in What was
shared, say "Changes and recordings shared. The rest finishes next time." in
grey (`nearby.state.shared`, the teammate state `shared`). The room still meets
the pair again to finish, since the session was cut. "Last shared" stays when
the work last went across, not a promise that the two hold the same library.
Reverse if: people find a guide missing after "Changes and recordings shared"
and read it as the phone's fault, or `workDone` is seen on a session whose
recordings did not all come.
