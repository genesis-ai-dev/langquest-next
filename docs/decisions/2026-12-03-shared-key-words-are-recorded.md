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
  takes it off. Typing the word stays required: a recording alone makes no
  word (Caleb's choice of the two was asked on 2026-12-03). It is
  `fill_reference` at org scope, as adding the word is.
- **The file is the organization's.** It goes to `<org>/_org/<hash>.<ext>`,
  where the guide editor's files already live and where every member may read.
  `blob_access` and core `mayWriteFiles` let whoever holds `fill_reference`
  at org scope upload there, beside the manage privileges.
- **A phone sends what it recorded.** The organization stream moves no files
  in `packages/sync`, so the app sends a shared word's recording itself
  (`useSharedRecordingUploads.ts`) until the server's `v1.BlobStored` on the
  organization stream says it is kept; the organization's fold now keeps that
  word per file (`OrgState.files`), so `REDUCER_VERSION` goes to 26.
- **A phone fetches it when it is played.** Like a key-word list's
  recording, it is fetched on the first tap and kept (`useKeyWordAudio.ts`),
  not downloaded ahead with a language: the organization's list can be long,
  and most phones never play most of it.
- **Where it shows.** Say the word in the sheet that adds or changes a word;
  ▶ beside the word in the list in two columns and on its page; Say a new word
  under + on a row, which also says a team's word for the row when the open
  language is on the right; `recording` on a shared word in the API
  (read only).
Reverse if: shared words must play offline before anyone has played them
(then a phone downloads the organization's recordings ahead, as it does a
language's), or a word must be only a recording (then a new versioned
`OrgKeyTermDefined` allows an empty word).
