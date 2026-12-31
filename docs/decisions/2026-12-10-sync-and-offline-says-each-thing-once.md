# Sync and offline says each thing once: no Details, no Downloads fold, and refused work does not turn the whole status red

Date: 2026-12-10 · By: Carl Sauder · Status: accepted

Reason: Carl asked which cards on Sync and offline repeat each other or give
nothing of value, and chose (2026-12-10) to take out what does. The screen had
grown to seven parts, and several said the same thing in different numbers:

- **Details repeated the folds above it and disagreed with them.** Its tiles
  and Waiting list counted events, while the cards above count passages
  (docs/decisions/2026-12-01-sync-counts-work-by-passage.md), so one
  recording read "1 passage" in one place and several changes in the other.
  It was there for support, but support reads field diagnostics
  (`npm run diag`) and asks nobody to open it. It is gone. Two things it alone said moved to Uploads:
  the upload speed, and another person's unsent work on a shared phone, as
  one row that no count includes, since it is theirs to send (decision 60).
- **Downloads repeated Ready for offline.** Both said whether this phone has
  its files, and Downloads opened nothing. It also said "Up to date" while a
  language's first passages were still arriving. Ready for offline's line now
  says how many files are still to come and how fast, and counts the first
  download's passages while that runs. Caleb's count of every file (2026-12-03)
  stays; only its place changed.
- **Refused by the server spoke to a developer.** Its rows were event names
  with the server's English errors, and a teammate's refused work was in a
  card with no title at the foot of the screen. Rows are now the passages,
  with how many changes and why in the reader's words, and teammates' refused
  work is in the same fold. The server's own words stay in the log.
- **One refused change turned the whole status to "Not syncing"**, though
  everything else still went. The status now says where the phone stands with
  the server. The sync icon in every header still warns of refused work and
  says how much, since refused work must be shown (PLAN.md invariant 1).
- **Uploads** drops "Holding for teammates" (Share nearby's Ready to carry
  says it) and the "Other changes" rows under Uploaded, which had only a time
  to say.
- **Give LangQuest to a new person** is on Share nearby alone, which the row
  above it opens.
- **An app too old to receive** said so twice; it says so once.

Amends docs/decisions/2026-11-18-sync-and-offline-one-screen.md,
docs/decisions/2026-11-30-share-nearby-in-every-header.md and
docs/decisions/2026-12-01-sync-counts-work-by-passage.md.

Reverse if: support finds it needs a person to read the events waiting or
refused from the phone itself; people miss what is coming down on Ready for
offline's line; people whose work was refused do not notice, since the status
no longer says so in words; or people cannot find how to give LangQuest to a
new person.

Amended (2026-12-23, Carl Sauder): Ready for offline's line says how much
audio is left and, offline, "Connect to finish downloading", in place of how
many files are still to come; the "Kept passages" card inside the fold, which
said the same again, is gone. "Update to receive" is "Update the app"
(docs/decisions/2026-12-23-each-status-is-true-and-said-once.md).
