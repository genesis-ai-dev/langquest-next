# A phone takes guide files only for the books it keeps, a join brings the book the new person will work on, and that choice is required

Date: 2026-12-09 · By: Carl Sauder · Status: accepted

Reason: Carl let someone in offline without choosing what they would work
on, and the join sent hundreds of files. Since
docs/decisions/2026-11-24-the-join-link-runs-the-ordinary-exchange.md the
join's link runs the ordinary steps after a whole copy, so the new phone took
every recording the server had not confirmed (backups) and every guide
picture and audio file the inviter's phone held, for every book, up to the
256 MB spare room (`LIBRARY_SPARE_BYTES`) and the study folder's. Not choosing
a book made the join no smaller; the choice only added that book's
recordings. Carl chose (2026-12-09):

- **Every phone takes guide files only for the passages it keeps.** A
  teammate's guide file (a `study@2` document's, by hash or, for FIA's, by
  address) comes to a phone only when one of its own kept passages needs it
  (`guideFilesWanted`, the study folder's `neededNow`), as a phone under a
  cover already did (decision 171). In Carl's example, a carrier that
  downloaded three books no longer fills a new phone that works on one with
  the other two books' guides, during the join or after it. A source's
  chapter audio still comes only for chapters a kept passage wants, and a
  key-word list's audio (`material@1`, now `kind: 'words'` in
  `libraryFilesOf`, `NEARBY_HEAD_VERSION` 3) still comes within the spare
  room, and not under a cover. Files already on a phone stay, and it still
  serves what it holds. This replaces part of Carl's request of 2026-11-24
  for "all the ref material ... that the carrier's device has stored"
  (docs/decisions/2026-11-24-library-files-move-between-teammates-as-reference-files.md):
  a book's guides now reach a teammate from a phone that keeps that book, or
  from the internet, and no phone carries another book's guides to them.
- **The join brings the chosen book's guides, and the rest as before.** On a
  QR link both Hellos name a new ability, `join-work-set`. The inviter's
  `lib-held` names only the library files of the passages it gave the new
  person (`NearbyJoinInviter.keptLibrary`, worked out by `libraryKeysOf` from
  what its own kept passages need) and key words' audio; the newcomer, whose
  app has not yet worked out what its passages need, takes all of them as
  its kept passages' (`reference.lacking`'s and the study links' `join`),
  outside the spare room. The inviter knows a book's guide files only if it
  keeps that book; otherwise none go, and the screens say they come later.
  Backups and takes waiting for review still go on the join: Carl's rule is
  that what a later Share nearby would send anyway may as well go while the
  two phones are together. On the newcomer, the book's chapter audio now
  comes before backups.
- **Start now.** The new person cannot use LangQuest until the join ends,
  since setting the person restarts the app. Once backups are next, the
  newcomer's report says so (`files.backupsBegan`), and its screen says what
  it needs to start is here and offers Start now, which stops the session;
  the copy is whole, so the person is set, as when they leave the screen.
  The inviter's screen then says they are in.
- **"They will work on" is required.** Show the code waits for it as it
  waits for the role (`letInReady`) wherever the language has a book to
  offer, so the inviter cannot overlook it. "Nothing for now" stays, chosen
  on purpose: then no guide files go on the join. Let someone else in clears
  the choice; a new code for the same person keeps it.

An older inviter names no `join-work-set` and offers every library file it
holds: a newer newcomer then takes only what any phone takes, which on a new
phone is key words' audio, and its book's guides come once its app has
worked out what its passages need. An older newcomer facing a newer inviter
takes the one book's files it is offered.

Reverse if: new people's guides are often missing for weeks because no
phone nearby keeps their book (then let phones carry other books' guides
again, within the spare room), or the join with backups keeps people
waiting so long that Start now is the usual way out (then move backups out
of the join).

Amended (2026-12-11, Carl Sauder): this will narrow once more: a guide's files go only to a phone that keeps the book and whose choice for it includes the guide (docs/decisions/2026-12-11-reference-material-downloads-by-type-and-each-person-chooses.md). On a join the newcomer chooses on their own phone after the starting copy, so the book's guide files no longer come before they are asked for. Until phases 5 and 6 of docs/offline-content-plan.md are built the code stands as above.

Amended (2026-12-16, Carl Sauder): a newcomer no longer keeps its inviter's `lib-held` from the join as the list of what that phone holds (`nearbyLibHeld`). The list names only the work it was given and key words, which the newcomer takes in full, so a download's list from that phone read every other file as missing and said "Not on" its phone for guides and key words it held. With no list kept, the newcomer's download list from that phone keeps its switches until an ordinary session says what the phone holds. What the inviter offers on the join is unchanged.
