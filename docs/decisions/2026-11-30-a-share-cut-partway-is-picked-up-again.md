# A share between teammates that was cut partway, or turned away busy, is picked up again in the same run, and the Map says whether a book's files are coming

Date: 2026-11-30 · By: Carl Sauder · Status: accepted

Reason: in Carl's offline test of Share nearby on 2026-11-30 (two Android phones and an iPhone,
the same language open on all three), a phone's files for a book kept offline began to come from
a teammate's phone, then stopped. The book said "x of y files" and "Waiting for a teammate's
phone" from then on, with the teammate in range: nobody could tell whether the transfer was
moving or had stopped, and nothing could start it again. The cause was in the room
(`NearbyRoom`). When any session ends, the room counts every summary it heard from that teammate
before as stale, so an advert from before the session's work draws no new session, and `choose`
passes over a stale summary before the back-off, `filesChanged` or a want is weighed. Files move
under no summary, so a session cut partway (the link dropped, or went quiet until `fileStallMs`,
the store failed, or the teammate stopped) was never picked up again in that run, though its
work was not finished; nor was a teammate that answered `busy`, though docs/nearby-sync-plan.md
5.11 says both are tried again later. An iPhone heard by its advert alone has an empty summary,
stale after any session until its next salt. And `units-held` comes after a session's files, so a
first session cut while they moved left the Map no list from which to offer "Save from Sam's
phone" (docs/decisions/2026-11-30-save-from-a-teammates-phone-on-the-map.md). Chosen:

- **A cut session is met again.** A session cut partway with a teammate whose Hello checked
  (`cutPartway`), and a `busy` answer, keep the pair worth a session in the same run whatever the
  summaries say (`PartnerInRange.cutAgain`), after the usual back-off. One that moved anything
  starts the back-off and the count of tries again, so a long transfer on a link that keeps going
  goes on while it moves; after three cut sessions in a row that moved nothing (`cutAgainMax`)
  the pair waits for its summaries, as before, so a link that never holds does not try for ever.
  A `busy` answer counts no try: the teammate is there, and its link works.
- **The Map says what is happening, and offers a try.** A book whose kept passages still wait
  for files, with no save under way, says what the quiet room's session is doing for them: files
  coming from Sam's phone and when the last came, so a link gone quiet shows as a last file
  minutes ago; or, for ten minutes, how one ended short: stopped sharing, the rest at the next
  meeting (the 100 MB of a session while LangQuest is open), or no room. Its header says the
  files are coming while they are. After a cut or the 100 MB, "Try again" saves the passages still
  to come from that teammate's phone, a save as the Map already offers it, so they come first and
  outside the 100 MB: the person chose to spend the time, as with any save. `NearbyRoom.ask` now
  clears that teammate's back-off, so the try does not wait out the cut it tries again.

Left as they were: the 100 MB a quiet session and the three sessions a run that follow one
(docs/decisions/2026-11-25-text-goes-whole-and-recordings-go-by-want.md); and `fileStallMs`, ten
minutes while a file moves, since the native link reports no bytes in flight, and a shorter wait
could cut a slow file that is still moving. The screen now shows such a wait as a last file
minutes ago.

What was built is docs/nearby-sync-plan.md 5.11 (A transfer cut partway) and 15.16.

Reverse if: phones whose link keeps failing spend noticeable battery on the tries (then fewer
tries, or a longer back-off), a busy teammate asked again and again costs noticeable radio time
in a room of many phones, or people tap Try again to get round the 100 MB and teammates'
phones fill.

Amended (2026-12-07, Carl Sauder): a session this phone's room cut because a
recording began counts as cut partway here too, as its teammate counts it.
It ended `bye` `stopped` said, which did not count, so only the teammate met
again, and where the tags said the recording phone connects, only after
`waitToConnectMs` (LAN-388,
docs/decisions/2026-12-07-a-session-sends-the-work-first-and-the-library-last.md).

Amended (2026-12-23, Carl Sauder): a file no longer has ten minutes before its session counts as stalled, but a minute and the time its size needs at 20 KB a second, at most the same ten (`stallAfter`). An Android in the middle of sending to a phone that went out of range hears nothing of it from the system, as emulators running the app's radio code showed, and it answered `busy` to the rest of the team for all of that time (docs/decisions/2026-12-23-phones-that-share-nearby-take-turns.md).
