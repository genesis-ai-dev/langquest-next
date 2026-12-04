# A back translation can be made from another back translation, and "needs changes" goes to the translator unless the reviewer sends it to the back translator

Date: 2026-12-04 · By: Caleb Koster · Status: accepted

Reason: a partner translates into Kabwa, back-translates the Kabwa into
Swahili, then back-translates the Swahili into English, and each step has
its own review (Caleb, 2026-12-04). On main a back translation (a kind that
`produces`) was always made from the version, so the English one could not
be said from the Swahili. PR 96 (written translations and steps that turn
either into either) is older than the app it was built on and is not
continued here.

Caleb's view of what a back translation is for: "the back translation is
assumed to be faithful, and if it back translates poorly, then there was
something wrong with the original translation which was back translated. I
think the UI should assume this path, but allow for the reviewer to request
fixes to the back translation itself (a less obvious UI path)." The field
agrees, with a condition: unfoldingWord's checking manual says a back
translator who misunderstood shows that hearers will misunderstand too, but
also tells the checker to ask whether the back translation itself needs
correcting; consultants report back translations that hide errors or show
errors that are not there. So:

- **A step names what it is made from.** `produces.from` on
  `v1.ReviewKindDefined` names an earlier step that makes content; the step
  is then made from the newest content that step made, and from that
  content's version (`madeFromStep`, `newestContent` in
  `packages/core/src/passage.ts`). None, or a name that is not a step that
  makes content, or a loop: made from the version, as before. The back
  translation records the content it was made from as `of` on
  `v1.ReviewRecorded` (`produceContent` refuses content that is not on the
  record or is of another version). Each part plays what the source said
  for that part: the cards line up by `atMs`, so the English keeps the
  Kabwa version's parts.
- **Adding one is a row on the Checks list.** Add a check → "Another back
  translation" asks for the language, then adds the step, made from the
  last back translation in the list, and a check of its own after it
  (`newBackTranslation` in `apps/mobile/src/checks/model.ts`). A step's own
  page has "Made from" beside "Language".
- **"Needs changes" goes to the translator.** A check that hears a back
  translation still judges the version, and its feedback is the
  translator's (`awaitingResponse`), as it was.
- **The less obvious way.** On "What should change?", when the check hears
  a back translation of the version, a small "Goes to <name>" link opens a
  choice of the translator or whoever made that back translation. Sent to
  the back translator, the review carries `of` (only with needs changes);
  the feedback is theirs (`PassageState.madeFeedback`, a My Work item, and
  "Back-translate it again" on the passage), never the translator's, and a
  newer back translation from that step, or keeping it, answers it. A new
  version does not.

Both fields are optional fields of events that ship, the shape decision
149's anchors and `docs/decisions/2026-12-03-a-note-says-what-it-is-on.md`
use: an app from before them ignores both, so it makes from the version and
shows feedback sent to a back translator to the translator. Production had
four back translations and no chained steps when this shipped. Core and the
SQL `validate_payload` both refuse an empty `of` or `produces.from`
(`20261204060000_back_translation_in_stages.sql`). No reducer output
changes for an event already written, so `REDUCER_VERSION` stays;
`LINES_VERSION` is 2 because a line now carries `madeFeedback`.

Reverse if: reviewers send most feedback to the back translator (the
default is then wrong), or partners need a step made from more than one
earlier step, or from a written text.
