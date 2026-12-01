# Offline, a phone stops waiting for reference material no teammate can bring: Bible Brain chapters, and study files their source refused

Date: 2026-12-01 · By: Carl Sauder · Status: accepted

Reason: Carl let a newcomer in offline on two Android phones and asked it to
download all of Matthew. It got every library file the inviter's phone held,
yet stayed at "Waiting for a teammate's phone · 0 of 28" for good. Two kinds of
file could never come, and each passage counted them as files to come:

- **Bible Brain chapters.** The language's reference Bible is the World English
  Bible, whose library source takes its audio from Bible Brain. Bible Brain
  audio never moves between phones (its license, Carl's answer of 2026-11-06),
  so a phone that never downloaded a chapter itself cannot have it offline.
  The decision of 2026-11-20 as amended 2026-11-23 already names reference
  audio that "cannot be downloaded now" and lets the passage be ready without
  it, but an offline phone did not count as one that cannot download.
- **Study files their source refused.** FIA's file store answers 403 for 51 of
  the 1,020 addresses Matthew's English guides name. A phone that asked counts
  them as refused (amendment of 2026-11-20, third), but it knew only while the
  app was open, and a phone that never asked, as a newcomer let in offline,
  had no way to learn it.
  docs/decisions/2026-12-01-study-files-a-teammate-holds-are-a-reason-to-meet.md
  had named this case and left it.

Carl chose (2026-12-01) to fix both:

- **Offline, a Bible Brain chapter not on the phone cannot come.** It is named
  on the passage's line ("Some of its reference audio can't be downloaded now.
  It plays with a connection.") and left out of its count, as a failed link is
  (`pass`, sources/offline.ts). Online it is a file to come again. Only while
  the phone is offline, not while it records, which also holds the pass's
  fetching.
- **A phone keeps the addresses its source refused**, with when, across
  restarts (`study-files:refused`, at most 4,000, study/studyFiles.ts), and
  asks one again only a day after, online, as before.
- **It tells a teammate's phone**: on the first `lib-held` of step 7, between
  phones whose Hellos both name `links-refused`, the keys of the addresses its
  documents name that its source refused, with when (`NEARBY_LINKS_REFUSED_MAX`,
  nearbyWire.ts). The other keeps those its own documents name as refused
  (`noteStudyRefused`), with the teammate's time and never later than its own
  clock, so online it asks again a day after the teammate was refused. A refused
  address is no reason to meet and does not bring up the link that moves files
  (`neededMissing`, `neededLacking`, nearbyStudyFiles.native.ts).

Considered: dropping the dead addresses from the library's guides on the
server, which needs no change between phones but reaches a phone only through
a library update, and the newcomer already held the old guides; and counting
any file no teammate in range holds as unable to come, which would call a book
ready while a teammate who holds the rest is a day away.

What it costs: a teammate's word that an address is refused is taken as
FIA's files themselves are, on the teammate's word (2026-11-24). A phone that
lied would only make another stop waiting for those files until it is online,
where it asks the source again a day later. Nothing new leaves the phone but
the keys of addresses its documents name and when its source refused them.

This amends docs/decisions/2026-11-20-a-book-has-its-own-download-button.md and
docs/decisions/2026-11-24-library-files-move-between-teammates-as-reference-files.md.
What was built is docs/nearby-sync-plan.md 15.21.

Reverse if: people read a passage as ready offline and miss that its reference
audio plays only with a connection (then the book's header says so beside "On
this device"), or a source answers 403 for files it has (then a refusal heard
from a teammate expires sooner than a day).
