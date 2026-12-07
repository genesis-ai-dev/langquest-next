# A step makes something or checks something: a step can be made from what an earlier step made, and "needs changes" goes to the translator unless the reviewer sends it to whoever made it

Date: 2026-12-04 · By: Caleb Koster · Status: accepted

Reason: a partner translates into Kabwa, back-translates the Kabwa into
Swahili, then back-translates the Swahili into English, and each step has
its own review (Caleb, 2026-12-04). On main a step that makes something (a
kind that `produces`, such as the back translation) was always made from
the version, so the English could not be said from the Swahili. PR 96
(written translations and steps that turn either into either) is older than
the app it was built on and is not continued here.

Caleb, 2026-12-07, on the first screens, which added "Another back
translation": "The fundamental concept ... is that you can make a stage that
produces something from something else, [and] you can make a stage for
reviewing the output of another stage that produced output ... Generalize
appropriately." So the app names no back translation where it sets steps
up: a step either makes something or checks something.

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

- **A step that makes something names what it is made from.**
  `produces.from` on `v1.ReviewKindDefined` names an earlier step that makes
  something; the step is then made from the newest content that step made,
  and from that content's version (`madeFromStep`, `newestContent` in
  `packages/core/src/passage.ts`). None, a name that is not a step that
  makes something, or a loop: made from the version, as before. The content
  records what it was made from as `of` on `v1.ReviewRecorded`
  (`produceContent` refuses content that is not on the record or is of
  another version). Each part plays what the source said for that part: the
  cards line up by `atMs`, so the English keeps the Kabwa version's parts.
- **Adding a step: it checks or it makes.** Add a check → under "Something
  else" a name, and "Checks something" or "Makes something". One that makes
  something is made from the last step in the list that makes something
  (the version when none does), in a team language no other step makes
  something in yet, with a check of its own right after it, all before any
  check that must pass (`newMaker` in `apps/mobile/src/checks/model.ts`); its
  page opens to change any of these. Its button says "Record it", and the
  person who makes it again sees "Record it again".
- **Each step says what goes in and what comes out.** On the Checks list a
  card that makes something says what it is made from (←) and which check
  hears it (→); a check that hears one says so (←). A step's page that makes
  something has "Made from", "Language" and "Checked at"; a check's page has
  "Checks": the version, or what an earlier step made. Every step that makes
  something keeps a check (`produces.checkedBy` is required): when a check
  stops hearing one, the next check after it that hears nothing else hears
  it, or a new check of its own right after it (`nextChecker`).
- **"Needs changes" goes to the translator.** A check that hears what a step
  made still judges the version, and its feedback is the translator's
  (`awaitingResponse`), as it was.
- **The less obvious way.** On "What should change?", when the check hears
  what a step made from the version, a small "Goes to <name>" link opens a
  choice of the translator or whoever made it. Sent to them, the review
  carries `of` (only with needs changes); the feedback is theirs
  (`PassageState.madeFeedback`, a My Work item, and "<button> again" on the
  passage), never the translator's, and newer content from that step, or
  keeping it, answers it. A new version does not.

Both fields are optional fields of events that ship, the shape decision
149's anchors and `docs/decisions/2026-12-03-a-note-says-what-it-is-on.md`
use: an app from before them ignores both, so it makes from the version and
shows feedback sent to whoever made it to the translator. Production had
four back translations and no chained steps when this shipped. Core and the
SQL `validate_payload` both refuse an empty `of` or `produces.from`
(`20261207233000_back_translation_in_stages.sql`). No reducer output
changes for an event already written, so `REDUCER_VERSION` stays;
`LINES_VERSION` is 2 because a line now carries `madeFeedback`.

Reverse if: reviewers send most feedback to whoever made the content (the
default is then wrong), or partners need a step made from more than one
earlier step, or from a written text, or a step that makes something with no
check.
