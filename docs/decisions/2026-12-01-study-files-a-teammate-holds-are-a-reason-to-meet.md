# A library file a kept passage lacks, that a teammate's phone holds, is a reason to meet

Date: 2026-12-01 · By: Carl Sauder · Status: accepted

Reason: Carl's offline test of Share nearby, two Android phones up to date with each other. A
book let go lost 51 of its study files to the spare room the phone keeps for files no kept
passage needs (docs/decisions/2026-11-23-study-files-are-cleared-when-no-kept-passage-needs-them.md),
and when it was kept again the Map said "Waiting for a teammate's phone · 648 of 699" for good,
though the other phone held every one. A session brings a kept passage's library files from a
teammate that says it holds them (`lib-held`,
docs/decisions/2026-11-24-library-files-move-between-teammates-as-reference-files.md), but
nothing made the two meet: their summaries matched, and a phone's own reasons
(docs/decisions/2026-11-30-a-phones-own-reasons-to-meet-stand.md) counted only recordings. A
recording made on the other phone brought a session, and the files with it. Chosen:

- **Each phone keeps what a teammate said it holds.** The list a session's step 7 hears
  (`lib-held`, those of its own documents' files the teammate holds) is kept under the
  teammate's install key (`nearbyLibHeld:<org>/<language>`), as the passages it holds whole are
  (`nearbyUnits`). Only the first 16 characters of each key, at most 16 teammates, cleared at
  sign-out: a guide's files run to thousands a language.
- **A file kept passages need and lack, on that list, is a want.** The library files kept
  passages here need and do not have (their guides' files and source chapters by hash, the
  study files their guides name by address), against each teammate's list, join the passages
  that teammate holds whole in the room's want (`PartnerInRange.wantedHeld`). It is bounded the
  same way: a want that brought no file from that teammate is not met again in the run, a new
  one is.

Considered: meeting every teammate in range once a run while a kept passage lacks a library
file, with no list kept. Simpler, but a file nobody has (one its source refuses, once a restart
offline has forgotten the refusal) would meet every teammate every run for nothing. Making the
Map's "Save from Sam's phone" offer count library files: it needs the person to look, and the
book said it was waiting for a teammate's phone already.

Reverse if: teammates meet noticeably more often for little (a teammate's list is found stale
often enough that phones meet for files it no longer holds; then the want needs a list newer
than some age), or the kept lists take room people notice.

Amended (2026-12-22, Carl Sauder): text is a want too. Carl, on two iPhones offline with Share
nearby on, turned a type on in a kept book's "What it includes", and nothing came, though the
other phone had it. The files a type needs are named in its text (the library documents), which
the phone had left out until then, so no file was known to be lacking, and the two were up to
date. Now the documents the person's choice includes and this phone lacks, on the list of those
a teammate said it holds (`doc-sizes`), are a want with the files, under the same bound
(`docsWanted`, `docsWantedBy`). They also bring up the link that moves files
(`NearbyLibrary.wantsText`): over Bluetooth a session takes 256 KB of text, and a publisher's
guides are tens of MB. A document no teammate said it holds is still no reason to meet: every
phone lacks some that nobody near has. The same "Reverse if" stands.

Amended (2026-12-29, Carl Sauder): a teammate that never said what it holds is a reason to meet too,
once a run, while a kept passage here lacks a library file. Carl asked for Galatians on an Android
beside an iPhone that had it, the two up to date; the iPhone had never said so, so nothing was known
to be wanted of it, and the book never came. This is narrower than the meeting considered and left
out above, which met every teammate every run with no list kept: one that has said its list is met
only for what is on it, and since
docs/decisions/2026-12-29-phones-say-what-they-hold-over-bluetooth-too.md nearly every meeting
leaves a list, so a file nobody has costs one meeting with a phone not heard from before.
