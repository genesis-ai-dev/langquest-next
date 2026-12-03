# A reviewer's note at a moment says what it is on: the part that played or one of its verses, a key word, a study step, a help or the whole passage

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
note was on but not open it. Three concepts were drawn
(`/mnt/project-files/tie-feedback/`): a note button on every row (A, which
decision 149 already found too cluttered), one Note whose sheet picks what
it is on (B), and a new verse-by-verse step (C). Caleb chose B:

- The player's Note stays the one button. Its sheet opens on the part that
  played ("Part 3 · 0:13"), with a chip for each verse that part holds
  ("20", "21"; "2:3" in a later chapter, `verseModel.ts` `verseName`), then
  a chip for each key word tied to the version, each study step the team
  answered or finished, each of the check's helps, and the whole passage,
  each only where the check shows it (decision 130). It picks the part, or
  its verse when it holds only one; a tap on a verse narrows the note to
  it, a second tap leaves the whole part; another chip moves the note
  there. The line that says where the note goes ends with what is picked
  ("Part 3 · 0:13 · Verse 20", "Key word · compassion"). The draft stays
  the moment's whatever is picked. `reviewing/noteOnModel.ts` holds the
  choices and the pick; `NotingSheet` shows them as `NoteOnChips` in
  `NoteSheet`'s new `on` slot.
- A verse is one more optional field on the version anchor, as decision
  149 added `part` and `at`: `{ kind: 'version', takeId, part, at, verse }`,
  `verse` as "chapter:verse" ("15:20"). The server checks only the anchor's
  kind and its required field, so it needs no migration; core reads it only
  when it is a string (`notePart`); an app from before shows such a note on
  its part. A study step is the study anchor there already was
  (`{ kind: 'study', guideId, stepId }`), a key word the term anchor, a help
  the passage anchor with `help`.
- Notes say it everywhere: "Your note at 0:13 · Verse 20" with the review,
  "Part 3 · 0:13 · Verse 20" and "Study · Step 1" in the translator's "Notes
  from <check>" (`noteAnchorText`, with `AnchorLook.verse` and `.step`).
- Each sent note opens what it is on (`noteOpen`): a key word opens its page
  (`key_term_detail`), a study step opens that step (`study_step`), both new
  app-only flow edges from `review_detail`; a part, while the review waits on
  a fix the viewer may record, opens the workspace with that part chosen to
  record over (`part` beside `reviewId`). A help or the whole passage opens
  nothing new: the review already shows them.
- From outside the app the same notes come with the review: the access-token
  API's and a review link's POST take `notes`, each with `on` (a part by
  number or a moment by `atMs`, with a verse or not; a key word; a study
  step; the whole passage) and text or a voice note
  (`apps/web/worker/agent/reviewNotes.ts`). Each becomes a `v1.NoteAdded`
  with the review's id, in the review's batch, so the translator sees it as
  a note made in the app; a retry records it once. Reading a passage gives
  each review's `notes` with what each is on (`docs/agent-api.md`). The
  review link's page shows under each voice clip a chip for each verse of
  the part it is in, as the app's sheet does, and a box for words; a clip
  with a verse or words goes as such a note, a bare clip as before. The page
  shows verses only when the passage's id names them within one chapter
  (`partVersesOf`): a whole chapter, or a passage across chapters, counts its
  verses by the language's verse numbering, which the link does not read.

Cost: the sheet has one more row or two of chips; on a passage with many
key words the chips wrap onto more lines. A study step is offered only when
the team answered or finished it, so a reviewer cannot note a step nobody
touched from the moment's sheet (Background's study still opens every
step).
Reverse if: reviewers mostly move a note off the part (most notes are on
key words or study steps); then those could open the sheet themselves, as
the helps' note buttons do.
