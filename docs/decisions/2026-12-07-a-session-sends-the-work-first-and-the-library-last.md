# A nearby session sends the work first and the library last: the events, the few documents a language is set up with, the recordings, then the rest of the documents

Date: 2026-12-07 · By: Carl Sauder · Status: accepted

Reason: amends docs/decisions/2026-11-24-a-starting-copy-carries-every-library-document-a-language-uses.md
(where a member's documents go in a session) and
docs/decisions/2026-11-24-nearby-sessions-spare-the-radios-and-the-round-trips.md
(whose first reverse condition came true), for LAN-388. In a field test on 2026-12-07
an Android phone recorded takes offline, and a teammate's Android phone met
it again and again while LangQuest was open. Every session
stayed on the Bluetooth pipe and the takes came, but no recording did. Over
the pipe a session went: events, then the documents the language uses, then
`wants`, which brings up the Wi-Fi link that moves files. The documents
include every guide in each collection a phone holds and every book of each
Bible it reads (FIA's English guides alone are over 1,500), and a session
could spend about a minute on them. Each session was cut before `wants`: Share
nearby opened or closed, a recording began, or Bluetooth dropped. Over Wi-Fi
the documents went first, before the events, with no limit.

The user-issue watch's draft fix (PR 944) brought Wi-Fi up before the events
whenever a recording waited. Carl chose instead to put the session in the
order of what matters, in this pull request, and to close that draft. Its way
would have made the events wait on the link (up to 30 seconds an attempt, and
a session cut then loses them too), and over that link the documents would
still have gone first. He chose:

- **The order.** Hello; a starting copy, only for a phone that has none of
  the language; the events, both ways; the few documents the language is set
  up with; `wants`, and the link that moves files if either wants files;
  holdings; recordings and library files in their order (asked for, needed,
  open for review, a team's guide pictures and audio, backups, Bible chapter
  audio, as 5.6 and 2026-11-25 already have it); the rest of the documents;
  then `done`, holdings, the passages held whole and `final`.
- **What a language is set up with** (`docsThisLanguageSetsUp`): what it
  names, its templates, flow, book names and the items it chose, and what
  those refer to, such as a template's numbering, but nothing below a guide
  collection, a Bible, study notes or a dictionary, whose guides, books and
  parts a screen reads one passage at a time, as the app fetches them online.
  These go where all the documents went before, so a template an event names
  still comes in the same session. Usually none is lacking.
- **The rest after the files, on any link**: over the pipe within its share,
  over Wi-Fi with none, what the language is set up with first. A guide for a
  passage kept offline then comes at the end of the session, and its pictures
  at the next.
- **A new ability, `docs-after-files`**, which both phones must say. Each
  says `done` once it has asked all it will, answers asks until the other's,
  and only then says its holding. An older teammate's sessions go as before.
  No event changes, and `NEARBY_PROTOCOL` stays.
- **A session cut for a recording counts as cut on both phones.** The phone
  that recorded stopped the session itself, which did not count as cut
  partway there, though its teammate counted it. The tags say which of two
  phones connects again, so where they said the recording phone, the two met
  again only after `waitToConnectMs` (`NearbyRoom.cutForRecording`).

The order between the documents and the files is a change to the wire's
sequence, so only phones on this build follow it; both phones of a pair
need the update. A Bluetooth link that drops in the first seconds still loses that
session. What was built is docs/nearby-sync-plan.md 5.12 (In the order of
what matters, A transfer cut partway).

Reverse if: phones that keep passages offline, or that a teammate gives a
guide, show passages without their guides because the rest of the documents
never come before the session ends (then a kept passage's guides join what a
language is set up with), or a meeting's backups and Bible audio leave the
documents waiting session after session (then the rest come before the Bible
audio).

Amended (2026-12-23, Carl Sauder): the files of guides that came in a session come in that session too, not "at the next". The library still goes last, and its files now follow it. In Carl's test of three phones with no internet, an iPhone took a book's guides from an Android at the end of one session, and their pictures and audio waited for another, for which iOS asked its person again to join the Android's Wi-Fi. Now, once the rest of the documents are across, each phone says once more whether it wants files, and those the new documents name move on the same link before `done` (a new ability, `files-after-docs`, which both phones must say). A phone that documents came to first waits, 30 seconds at most, until the app has read the new guides and worked out what its kept passages need. Its reason is the question an iPhone asks at each session, and a book that is whole after one meeting. What it costs is up to those 30 seconds at the end of a session that brought documents, on a link both phones hold open (docs/nearby-sync-plan.md 5.12, The files of documents that came). Reverse if that wait keeps phones from meeting a third teammate, or sessions are often cut in it.
