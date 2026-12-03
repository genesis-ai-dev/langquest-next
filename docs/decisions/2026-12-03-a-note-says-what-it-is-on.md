# A reviewer's note says what it is on: a hold on anything on Listen adds one, and Feedback lists them all

Date: 2026-12-03 · By: Caleb Koster · Status: accepted

Reason: Caleb asked (2026-12-03) that reviewers, consultants too, tie
feedback to the parts of what they review (verses, recordings, the key
words used, the study the translator answered), not only give general
feedback that names them. On main (decision 149) the player's Note kept a
moment as a part and a time ("Part 1 · 0:00"), the check's helps and
Background's key words had a note button, and a Bible verse in Background
had Note. A note could not name a verse of the recording, though the parts
show their verses; the translator's study answers open outside the review,
so a note there was not part of it; and the translator could read what a
note was on but not open it.

Three concepts were drawn (`/mnt/project-files/tie-feedback/`): a note
button on every row (A, which decision 149 already found too cluttered),
one Note whose sheet picks what it is on (B), and a new verse-by-verse step
(C). Caleb chose B, then found the first build "a good start but a bit
messy" and asked for it to hold up at scale ("100 verses in the passage?
25 key terms used?"), for the reviewer to "tap on any contribution made by
the translator (individual recording, study material contribution, linked
key term, etc.)", and for "all the feedback [to] accumulate in a
collapsible feedback section on both the bottom of the listen (1) page and
also the decide (2) page". Drawn as tiles, he said to keep the rows there
were: "just put a comment icon on the preexisting rows. Or better yet,
allow long-pressing on any commentable item and give a brief instruction or
first-time-use animated tutorial on long-pressing to leave a comment", and
"There should also be a small note indicating to long press to add a note
to anything." So:

- **A hold adds a note on the thing held.** On Listen, a hold (half a
  second) on a part, a key word, a study step, what changed in the version
  or one of the check's helps opens a note sheet on that one thing. A tap
  still does what it did: a part plays, a key word or a study step opens, a
  help opens. The row fills from the left while the finger is down
  (`ui/useHold.ts`, `ui/hold.tsx`; kit `Row` takes `hold`). A screen reader
  gets the hold as a named action, "Add a note"; in help mode a tap explains
  the row and a hold does nothing. The player's Note stays: it opens the
  sheet of the part playing, at that moment.
- **Said once, small, and shown the first time.** A muted line under the
  player, "Hold anything to add a note", stays on every review. The first
  time on a phone for each account, a dark line "Hold to add a note"
  stands there instead, pointing down at a finger that holds Part 1 again
  and again (still, with reduce motion on), until the first hold or a tap on
  the line (`reviewing/useHoldHint.ts`, kept on the phone). It sits above
  the parts, so it covers nothing.
- **One sheet for each thing, so a long passage stays short.** A part's
  sheet plays that part and has "Whole part" and a chip for each verse that
  part holds, never the passage's other verses ("20", "21"; "2:3" in a
  later chapter, `verseModel.ts` `verseName`). It starts on the verse when
  the part holds one; a tap on a verse narrows the note to it, a second tap
  leaves the whole part. A key word's sheet shows the translator's word,
  their note on it and their recording of it; a study step's shows who
  marked it and the team's answers; what changed shows the translator's
  words or voice note (`reviewing/noteTops.tsx`); each has a link that
  opens the thing itself after the sheet closes. `reviewing/noteOnModel.ts`
  holds a part's choices and the pick.
- **What was in Background is on Listen, once.** The key words tied to the
  version and the study steps the team answered are rows on Listen
  (`reviewing/listenRows.tsx`), and Background's Guide and Key words tabs
  are gone; Background keeps the passage in a Bible, the translator's notes
  and earlier checks. With more than four key words, a search shows, then
  four rows and "Show all 25 key words". Each row shows how many notes it
  has in the review, as a small amber count.
- **Feedback lists them all, at the bottom of Listen and of Decide.** One
  collapsible section, "Feedback · 5", groups the review's notes by what
  they are on (Recording, Key words, Study, What changed, the check's helps,
  Passage, Replies), each saying what in its group ("Part 3 · Verse 21",
  "compassion") with its words or voice note and a pencil that changes or
  removes it (`reviewing/feedbackModel.ts`, `FeedbackSection`,
  `EditNoteSheet`). Closed, it says how many each group has. It replaces
  "With your review" on Listen and "N notes go with your review" on Decide;
  the notes still go only with the verdict (decision 149).
- **A verse is one more optional field on the version anchor**, as decision
  149 added `part` and `at`: `{ kind: 'version', takeId, part, at?, verse? }`,
  `verse` as "chapter:verse" ("15:20"). The server checks only the anchor's
  kind and its required field, so it needs no migration; core reads it only
  when it is a string (`notePart`); an app from before shows such a note on
  its part. A study step is the study anchor there already was, a key word
  the term anchor, what changed the version anchor with `role: 'change'`, a
  help the passage anchor with `help`.
- **Each sent note opens what it is on** (`noteOpen`): a key word opens its
  page (`key_term_detail`), a study step opens that step (`study_step`),
  both app-only flow edges from `review_detail`; a part, while the review
  waits on a fix the viewer may record, opens the workspace with that part
  chosen to record over (`part` beside `reviewId`). The translator reads
  "Part 3 · Verse 20" and "Study · Step 1" in "Notes from <check>"
  (`noteAnchorText`).
- **From outside the app the same notes come with the review**: the
  access-token API's and a review link's POST take `notes`, each with `on`
  (a part by number or a moment by `atMs`, with a verse or not; a key word;
  a study step; the whole passage) and text or a voice note
  (`apps/web/worker/agent/reviewNotes.ts`). Each becomes a `v1.NoteAdded`
  with the review's id, in the review's batch; a retry records it once.
  Reading a passage gives each review's `notes` with what each is on
  (`docs/agent-api.md`). The review link's page shows under each voice clip
  a chip for each verse of the part it is in and a box for words, when the
  passage's id names its verses within one chapter (`partVersesOf`).

Cost: a hold is hidden until someone says it is there; the small line and
the first-time finger say it, and the player's Note still works for anyone
who never holds. Listen is longer by the key word and study rows that
Background held. A study step is listed only when the team answered or
finished it; "Open the study" opens the rest.
Reverse if: reviewers rarely hold (the notes sent are mostly at a moment
from the player's Note); then a small note button on each row, as Caleb
first suggested, would say it without a hold.
