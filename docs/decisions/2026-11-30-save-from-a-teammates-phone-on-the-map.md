# On the Map, a person can save passages from a teammate's phone nearby, at once and with no limit, and phones say which passages they hold whole

Date: 2026-11-30 · By: Carl Sauder · Status: accepted

Reason: extends docs/decisions/2026-11-25-text-goes-whole-and-recordings-go-by-want.md
and docs/decisions/2026-11-29-one-switch-for-sharing-nearby.md. Keeping a passage
offline while offline was already a want any teammate's phone could fill, but only at
the next quiet session, behind the 100 MB limit, and a phone could not tell which
teammate held what: holdings name only recordings the server has not confirmed. Carl
asked that the Map, while in contact with a nearby phone, offer to save the chapters
and books that phone has and this one lacks, move them in real time, and say how it
goes and how it ended (2026-11-29). He chose, on the plan he was shown, per book and
per chapter, and only offline with the switch on, as all sharing is (2026-11-29). What
was built:

- **Phones say what they hold whole.** After `done` and before `final`, two phones
  whose Hellos both name `units-held` each send the passages whose own recordings are
  all on the phone, at least one (`NearbyFileMoves.unitsHeld`), in parts of 2,000 and
  at most 20,000. Each keeps the other's list under its install key in
  `nearbyUnits:<org>/<language>`, the newest in place of the one before, for at most
  64 teammates; a sign-out clears it, as `nearbyPeers`. A phone that names
  `units-held` and meets one that does not keeps an empty list for it. A known
  teammate with no list kept is worth one session a run (`unitsUnknown`), so a pair
  that finished before this build still learns what the other holds.
- **The Map offers it.** While a teammate the quiet room heard in the last two minutes
  holds passages of a book that this phone does not hold whole, the book offers "Save
  from Sam's phone" with how many passages, from the teammate who holds most of them
  (`bookOfferOf`), and each such chapter's download button becomes one that saves that
  chapter from that phone (`PassageSaveButton`). Nothing is offered while the language
  is still filling in, since the phone cannot yet say what a passage's recordings are,
  and nothing for another language than the one open. Only phones: the web keeps its
  download buttons.
- **A tap saves now.** The passages are kept offline, after the same room check as a
  book's download, and the room is asked to meet that teammate (`NearbyRoom.ask`): the
  pair is worth a session whatever the two last finished with, this phone connects as
  soon as the teammate has echoed, and a meetup begins, so a room asleep or paused at
  "Up to date" scans all the time again. In any session, the asked passages' files go
  first and do not count toward the 100 MB limit (`NearbyFileMoves.asked`). The ask
  stands until a session with that teammate ends done or moves a file. One save at a
  time.
- **It says how it goes and how it ended.** The book shows "Waiting for Sam's phone",
  then "Saving Matthew from Sam's phone" with the files here of all its files, and
  Stop, which ends the ask and that session and lets go of the passages the save kept.
  It ends "Matthew is on this phone", "Sam's phone did not have all of Matthew",
  "Sam's phone went out of range" (also after two minutes waiting for a teammate no
  longer heard), or "No room on this phone", the last three with "The rest comes the
  next time you meet", since the passages stay kept (`nearbySaveModel.ts`). An
  outcome goes after ten minutes, or when closed.

Not built, from the plan: passage records for a passage a member's phone never filled
(the fill itself goes on at the next meeting, and the Map offers nothing until it
ends), and the library chapters a phone holds in the list (a kept passage's reference
material already comes on `lib-held`). Neither held the feature back: Carl asked for
the save of recordings.

What was built is docs/nearby-sync-plan.md 15.16.

Reverse if: the lists cost a session noticeable time or battery, offers point to a
teammate who no longer holds what it said (lists too stale), people save more than
their phones can hold because the limit does not apply, or a team wants a teammate's
phone not to say which passages it holds.

Amended (2026-12-01, Carl Sauder): the save is the book's download button, "Download from Sam's phone", with the download sheet and its results; a teammate's offer counts the study files and reference audio its phone holds, and a save asks for them outside the limit too (docs/decisions/2026-12-01-a-books-download-says-how-it-goes-and-how-it-ended.md).

Amended (2026-12-02, Carl Sauder): "Sam's phone went out of range" means only that the teammate has not been heard for two minutes while the save waited. In Carl's offline save of Matthew, two Android phones inches apart, the sheet said it mid-way, and the files then came by themselves. Production diagnostics showed why: the newcomer refused the last file it asked for (too big for the room left), sent `files-done`, and moved to step 8; Carl's phone heard the refusal a moment later and answered `file-no`, which the newcomer read as a protocol error (`file-no in holdings`) and ended the session with `bye` `protocol`. Because a file had moved, the Map read every end short of done as out of range. Now a session refuses nothing for a teammate's `file-no` to an ask it already gave up on (`NearbySession`, docs/nearby-sync-plan.md step 7). A session with the save's teammate that ends short of done, whatever it moved, puts the save back to waiting, and the room is asked for that teammate again, since it let go of the ask once a recording moved (`saveAfter`, `nearbySaveHeard`). Reverse if a save waits on a teammate whose sessions keep being cut, and people would rather be told at once.

Amended (2026-12-02, Carl Sauder): a save asks the teammate only once this phone knows what its passages need. In Carl's offline test a newcomer tapped "Download from Carl Sauder's phone" on Matthew. The room met that phone at once, before the newcomer had looked up the guides of the passages it had just kept, and a session asks for what the save names when it begins: it asked for the 38 files the phone knew of then, and 7 recordings and 30 library files came. Since a passage whose guide is not looked up counts no study files, the save said it was done. Seconds later the book read 2 of 28 on this device, and 228 study files and reference audio the carrier held were still to come, which a second tap brought. (Why the rest, tried as spare files, were refused in that session is in docs/decisions/2026-11-24-library-files-move-between-teammates-as-reference-files.md, amended the same day.) Now the room is asked once every passage of the save is worked out (its guide looked up and its reference audio worked out, with the library files they lack), or 30 seconds after the tap, so a passage the phone cannot work out offline does not hold back the rest (`saveAskDue`, `NEARBY_SAVE_SETTLE_MS`). A session that began before the ask ends the save only when every file came or room ran out; otherwise the save waits on and asks the room again. And a save is done only once each of its passages is worked out, as the book's line already counts it (`saveProgressOf`). Carl asked for the fix.

Amended (2026-12-02, Carl Sauder): "in range" and "out of range" go by when the teammate was last heard, and the Map now learns that. The quiet room said who it heard only when its list changed, so a teammate who stayed in range counted as last heard when it first appeared or when its last session ended. A save waiting on it read "went out of range" two minutes on, offers left the Map after two minutes, and a save tapped while a session with that teammate was already moving files waited, and then read out of range in the middle of the transfer. Now the room says its list again every 30 seconds while anyone is on it (`seenAgainMs`), the teammate of a session under way counts as heard (the room stops scanning while it runs), and a save tapped mid-session begins moving (docs/nearby-sync-plan.md 15.16). Reverse if the repeated list costs the phone noticeable work.

Amended (2026-12-03, Carl Sauder): a book's "Download from Sam's phone" keeps the whole book and saves all of it that Sam's phone holds, as the book's download from the server keeps the whole book. In Carl's offline test a newcomer tapped it on Matthew. The save took only the passages whose recordings the carrier held and this phone lacked, and passages already kept that lacked library files, so most of Matthew's study files and reference audio were never asked for. It ended "Matthew is on this phone", and a second download brought the rest. The teammate offered is still the one who holds most of what the book lacks (`bookOfferOf`), and a chapter's button still saves its chapter. Also, a save that ends done or partial, offline, with reference audio that cannot come now says so on its line: the Bible audio comes once the phone is online, since Bible Brain's license keeps it from moving between phones (docs/decisions/2026-12-01-offline-a-phone-stops-waiting-for-files-no-teammate-can-bring.md). Once online, the newcomer downloaded many of Matthew's files again, and nothing had said why (`bibleAudioLater`, `saveDownloadWords`). Carl asked for both. Reverse if a whole book often will not fit where the passages the teammate holds would: the room check now weighs the whole book.

Amended (2026-12-16, Carl Sauder): a save's sheet counts the files here of what the teammate's phone can bring, not of all the passages' files. A newcomer downloaded Genesis from Carl Sauder's phone offline, and the sheet ended "Carl Sauder's phone did not have all of Genesis" with 39 of 1,821 files here. Both phones' records said the session ended done with 928 library files and 8 recordings moved and none failed. Two things were wrong. A guide file that landed from a teammate's phone told no count, so the count stayed where the last recording left it (fixed: the guide files pass hears the file store). And the 1,821 held files that phone never had. Carl asked that the total be the number expected from the other phone, without files that will never arrive from it. Now each row counts its files here, and of those to come only the recordings of the passages that phone said it holds whole and the library files its last `lib-held` named; Bible text comes as documents ahead of any file, so only what came counts (`partsFromTeammate`). A file it did not name that comes all the same counts once here. Done and partial still mean every file of the passages, and partial now says "928 of the 928 files it had are here. The rest comes from another teammate or online." Reverse if a teammate's lists are often stale enough that files it holds go uncounted until they arrive, and people read the jump as a fault.

Amended (2026-12-16, Carl Sauder): an iPhone asked to save from an Android no longer connects to it at once. Its name calls the Android, which connects, and the iPhone connects itself only after its wait for an Android. A save whose session with its teammate left the files waiting for a faster link waits, and is not partial. Where this phone's tap brings that link, the save starts the full-speed share with that teammate. Where the teammate's tap is needed, the sheet asks for it (docs/decisions/2026-12-16-an-iphone-calls-an-android-and-a-save-starts-the-fast-share.md). In Carl's test of 2026-12-16, an iPhone's ask brought the Android 16 KB1004S's pairing request, and the save, which moved nothing over Bluetooth, was about to read partial.

Amended (2026-12-23, Carl Sauder): "Download from Sam's phone" shows when a tap would add something, and only then. In Carl's test of three phones it was wrong both ways. It stood on a book while that book's files were arriving, though every passage was kept and the session was already asking for all they lacked; now the book's progress shows, and the offer stays only where a passage is not kept. And it was missing from a book nobody had downloaded on that phone, because the book's recordings had come as backups and only kept passages count what else they lack; now such a book's page reads the book's guides against what up to three teammates in range said they hold, and offers the one whose phone brings most. An outline's sections do not do this, since all of them show at once and each would read its own guides. The sheet also says when Sam's phone is sharing with someone else (docs/nearby-sync-plan.md 15.31). Reverse if working out a book's offer slows opening the book on a small phone, or a person needs the button to hurry a book that a session is already bringing.

Amended (2026-12-23, Carl Sauder): a save whose session ended so that a third phone could go next waits, and is not partial: it says that Sam's phone is sharing with someone else, and goes on by itself at the pair's next turn (docs/decisions/2026-12-23-phones-that-share-nearby-take-turns.md).
