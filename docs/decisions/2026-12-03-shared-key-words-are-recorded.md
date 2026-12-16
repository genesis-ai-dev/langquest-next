# A shared key word can be said aloud, and its recording is one of the organization's files

Date: 2026-12-03 · By: Caleb Koster · Status: accepted

Reason: Caleb reported from the Shared key words screen that key words
should be captured as audio as well, and then asked for audio input when a
new word is added to the shared key words list (LAN-373). A team's own word
could already be said; a shared word could not, because "the organization
stream keeps no files" (`docs/decisions/2026-11-30-shared-key-words.md`, which
named this as its reason to reverse). So
(`packages/core/src/sharedKeyTerms.ts`):
- **A recording is a register per word.** `v1.OrgKeyTermRecordingSet`
  `{ termId, blobHash, format, durationMs }`, in the organization stream,
  says the word's recording; the later clock wins, and an empty `blobHash`
  takes it off. It is `fill_reference` at org scope, as adding the word is.
- **A word may be only said.** Caleb (2026-12-03): "Because we're working
  with some low-resource target languages that have no writing system, we
  should allow recordings only." So `v1.OrgKeyTermDefined` now accepts an
  empty `term`, and a word shows when it has a language and is typed or
  said. Its fields and their types do not change, so this is not a new
  version: an older phone folds such an event as it is and hides the word,
  because its list needs a typed word, which is what a new version would
  also give it. The server and core check that `term` is a string.
  Where the word's text would show, a pill shows a waveform and the
  recording's length; a title, a toast or a screen reader says "Recorded
  word" and the length (`sharedName.ts`). An API that adds a word still
  needs a typed one, because the API takes no recording.
- **The file is the organization's.** It goes to `<org>/_org/<hash>.<ext>`,
  where the guide editor's files already live and where every member may read.
  `blob_access` and core `mayWriteFiles` let whoever holds `fill_reference`
  at org scope upload there, beside the manage privileges.
- **A phone sends what it recorded.** The organization stream moves no files
  in `packages/sync`, so the app sends a shared word's recording itself
  (`useSharedRecordingUploads.ts`) until the server's `v1.BlobStored` on the
  organization stream says it is kept; the organization's fold now keeps that
  word per file (`OrgState.files`), so `REDUCER_VERSION` goes to 27 (26
  was the shared words' language names, merged first).
- **A phone fetches it when it is played.** Like a key-word list's
  recording, it is fetched on the first tap and kept (`useKeyWordAudio.ts`),
  not downloaded ahead with a language: the organization's list can be long,
  and most phones never play most of it.
- **Where it shows.** Say the word in the sheet that adds or changes a word;
  ▶ on its page; in the list in two columns, a word that is only said plays
  from its pill (a tap plays it and shows ■, a tap on ■ stops it, a stopped
  pill goes back to the start, also when another recording starts, and press
  and hold opens the word's page), and the list shows no ▶ (Caleb,
  2026-12-03: "don't include the play circle in the two-column list"); Say a new word
  under + on a row, which also says a team's word for the row when the open
  language is on the right; `recording` on a shared word in the API
  (read only).
Reverse if: shared words must play offline before anyone has played them
(then a phone downloads the organization's recordings ahead, as it does a
language's), or an older phone must show a word that is only said (then the
apps that do not show one are retired first).

Amended (2026-12-11, Carl Sauder): shared words now play offline before anyone has played them, the reversal named above, for the words a language uses: a phone that keeps any passage of a language downloads the recordings of the shared words that share a row with one of that language's own words (`sharedRecordingsLinked`, `study/StudyPrefetch.tsx`), and a teammate's phone passes the organization's shared recordings on by hash, each phone asking only for those its own copy of the organization names (`libraryFilesNamed`). A recording counts as the organization's file on the phone that made it once the server has taken it. A shared word no word of the language is in a row with still comes on its first tap. Carl's strategy of this date is that everything a team makes can be kept and passed on (docs/decisions/2026-12-11-reference-material-downloads-by-type-and-each-person-chooses.md).
