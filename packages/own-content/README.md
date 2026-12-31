# packages/own-content

An organization's own files, read and made into the app's Bible, guides, notes,
questions and key words by rules it can save, and counted, so that an admin
sees what is in the app and what is not (`docs/own-content.md`).

- Pure TypeScript: no network, no DOM and no storage. The web page runs it in
  the browser (`apps/mobile/src/ownContent`), and nothing leaves the browser
  until the admin publishes. The one thing it needs of its host is
  `DecompressionStream`, for a Word or Excel file, which is an archive. A PDF is
  opened by the host too (`ReadHost.openPdf`): pdf.js is a program of its own.
- It may import `packages/core` and nothing else of ours.
- The order is always: files → `readGiven` (`read.ts`) → `ContentRules`, read
  off the files by `guessRules` or kept from last time (`rules.ts`) →
  `buildContent` → `contentDocs` → `countContent`. The same files and rules
  give the same documents, so no person and no assistant has to look at a
  second upload.
- A part's id (`source.ts`) comes from its words, not its place, so a choice
  about a paragraph still holds in the next edition of its file.
- Rules saved as a file and given among the files (`rulesFrom`) are rules, not
  content. The ZIP of a request to LangQuest (`unpack`, `content-<id>.zip`)
  gives the organization's own paths, so rules made from it fit its files.
- `online.ts` reads a website, app or API: `look` finds its lists, `gather` reads
  the chosen ones as files, `fingerprint` tells whether they changed. The caller
  gives the way to get an address (`Get`), so this package still has no network.
  The path of each file stays the same on each read, because rules name paths.
- `assistant.ts` is what the assistant reads (`outline`) and what its answer may change
  (`withChange`): the rules, never the content. An outline has samples of an
  organization's work, so it goes nowhere but to the Worker that asks the model.
- `about.ts` is all that the assistant knows of LangQuest: the data model and the ways to bring
  something in. A new part of the state, document format or kind of file does not compile until it
  has an entry there. `otherUpload.ts` finds files that were given to the wrong upload.
- `countContent` looks for the words in the documents that were made, not in
  what the build says it did: a fault in the build shows as red. Do not make it
  trust the trace.
- `usfm/` reads a Bible's book. Its marker list and its check of a file come from
  Aquilla (MIT, `usfm/LICENSE-aquilla.txt`: keep the notice). A word of the file
  is always in some piece, never dropped: `bible.test.ts` holds that for made-up
  files.
- `pdf/` finds the paragraphs of a PDF. `text.ts` and `blocks.ts` come from Aquilla
  (same notice) and `blocks.ts` says what LangQuest changed; `pages.ts` reads the pages and
  pictures from the opened file; `parts.ts` gives the same parts as `readWord.ts`.
- `readLexicon.ts` reads LIFT and TBX as a table that says itself what its columns are
  (`SourceFile.lexicon`).
- `recordings/` says where a team's own sound files go: `names.ts` reads a name, `plan.ts`
  puts the files at passages by the rules, `publish.ts` gives the events, `assistant.ts` is
  what the assistant reads and may change. It gets names and lengths, never sound.
- `numbering.ts` (also `@langquest-next/own-content/numbering`) says which standard
  numbering a Bible fits. The server's Bible imports use it too, so it may import
  only types of `packages/core`.
- `rules.ts` is a stored shape (`contentRules@1`, `content_rules.rules`): add
  to it, never change what a field means.
- Step ids come from the step's title and stay the same on each upload, because
  notes and "done" marks hang on them.
