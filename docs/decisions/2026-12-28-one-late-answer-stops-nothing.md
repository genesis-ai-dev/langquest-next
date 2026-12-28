# One failed answer from a source stops no import, and stops no correct change to a video

Date: 2026-12-28 · By: Caleb Koster · Status: accepted

Reason: the Swahili voice of "Bring in your own material" said "Gusa Ingiza"
while the button said "Leta lugha 1". Claude corrected the words (PR 1647),
and the Swahili test film was right. The change was closed all the same, as
the last of its 3 tries: the French, Spanish and Indonesian test films had
stopped. Their logs show the cause. The import in that video reads hundreds of
files from GitHub, GitHub answered HTTP 503 to one of them, and the import
stopped. An organization's own import has the same weakness. The words were
also wrong in Bengali, Hindi and Nepali.

Caleb: "Fix the root of this whole messy chain of problems please".

Decided:

- **An importer asks its source again** (`sourceFetch` in
  `server/importDocs.ts`): after an answer of 500 or more, or a broken
  connection, it waits 1, 4 and 15 seconds. HTTP 429 waits ten minutes as
  before. After the last try the step fails and counts, as before.
- **A test film that stops says why** (`stopped.error` in
  `status-<language>.json`, from the film's log), and Claude reads the error
  before it judges the change (`scripts/tutorial-review-test.mjs`). A stop is
  "other" only when its error shows a cause outside the change. A stop with no
  error closes the change, as before, and so does one in the fault's own
  language. This amends
  `docs/decisions/2026-12-22-claude-answers-each-waiting-video-problem.md`.
- **A line that says to tap a button uses a word of that button**, in each
  language (`e2e/tutorials/catalog-lines.test.ts`), so the fault is found
  before a film is made.

Considered: test films only in the languages a change touches. A change to a
step's code can stop another language's film, so those films are still made.

Reverse if: Claude calls a stop "other" that the change caused, and a broken
film goes into main.
