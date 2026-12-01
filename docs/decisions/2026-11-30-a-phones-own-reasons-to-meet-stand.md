# A phone's own reasons to meet a teammate stand though that teammate's advert is from before their last session, and a passage kept offline that a teammate holds whole is one

Date: 2026-11-30 · By: Carl Sauder · Status: accepted

Reason: found while fixing the transfer cut partway
(docs/decisions/2026-11-30-a-share-cut-partway-is-picked-up-again.md). When a session ends, the
room counts every summary it heard from that teammate before as stale, so an advert from before
the session's work draws no new one, and `choose` passed over a stale teammate before any reason
was weighed. That is right for what the summaries say, which an old advert says wrongly, but it
also dropped this phone's own reasons, which say nothing of that advert: files gained here since
the two finished (`filesChanged`, docs/decisions/2026-11-25-text-goes-whole-and-recordings-go-by-want.md
as amended), and a teammate's list of passages held whole never said here (`unitsUnknown`,
docs/decisions/2026-11-30-save-from-a-teammates-phone-on-the-map.md). They counted only when the
teammate's advert happened to move after the session, so a phone that only received in it waited
for the next run. And a passage kept offline while two phones are up to date was no reason to meet
at all: holdings name only recordings the server lacks, so a kept passage's recordings, which the
server has, never made the teammate that holds them worth a session, though decision 2026-11-25
says any teammate's phone that holds a kept passage's files brings them. Chosen:

- **Own reasons stand.** Under an advert from before the last session with a teammate, this
  phone's own reasons (`filesChanged`, `unitsUnknown`, and the want below) still make it worth a
  session, and nothing the summaries say does (`PartnerInRange.stale`). Only once that session
  ended settled: done, with the partner line recorded. After one cut partway, refused, or done with
  no line (backups cut, the session's 100 MB used, documents again), only the room's bounded ways
  meet the pair again (`cutAgain`, `docsAgain`, an ask), so their limits hold, among them the three
  sessions a run after the 100 MB of a session while LangQuest is open.
- **A kept passage a teammate holds whole is a want.** The passages kept here whose own recordings
  are not all here (`NearbyFileMoves.keptLacking`), against each teammate's `units-held` list
  (`nearbyUnits`), make that teammate worth a session (`PartnerInRange.wantedHeld`), a moment after
  the last too, as files waiting are. A want that brought no file from that teammate is not met
  again in the run; a different want is (another book kept, say).

The room's facts read the lists and the passages lacking at most every half minute, the passages
again as soon as the files here change, so a want just met does not draw another session.

What was built is docs/nearby-sync-plan.md 5.11 (A phone's own reasons).

Reverse if: teammates meet noticeably more often for little (then own reasons wait out the gap
after a session, as `filesChanged` already does), or a list of passages held whole is found
stale often enough that phones meet teammates that no longer hold them (then the want needs a
list newer than some age).
