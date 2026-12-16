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

Caleb, 2026-12-07, on the second screens: options name what people do, not
what a step does ("Check something", not "Checks something": "it's not the
step that's doing it, it's the person or people involved"); "Checks" on a
check's page reads as a noun or a verb; "English back translation · make it"
is unnatural ("Back translate Swahili to English" and "Review Swahili to
English back translation" read better); the Made from choices show the
language of what each is; and the cards show by an icon whether people make
or check there, with arrows between steps in place of numbers. Apple's
guidelines start a button's label with a verb; Microsoft's Windows
guidelines give a set of options parallel phrasing; Microsoft's Spanish
style guide uses the infinitive when the person tells the program what to
do. So each of the 16 catalogs says these options in its own form for an
action: the infinitive in Spanish, French and Portuguese, the polite
command in Hindi, Nepali and Bengali, the bare verb in Indonesian, Swahili,
Hausa and Tagalog, the verbal noun in Amharic and Arabic.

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
- **Adding a step: people check or make.** Add a check → under "Something
  else" a name, and "Check something" or "Make something". One that makes
  something is made from the last step in the list that makes something
  (the version when none does), in a team language no other step makes
  something in yet, with a check of its own right after it, all before any
  check that must pass (`newMaker` in `apps/mobile/src/checks/model.ts`); its
  page opens to change any of these. Its button says "Record it", and the
  person who makes it again sees "Record it again".
- **The work is named by what is made and its two languages.** On a
  passage, a step that makes something reads "Record Swahili to English back
  translation" and the check of it "Review Swahili to English back
  translation" (`checks/stepNames.ts`): the app knows the step's name ("Back
  translation") and the languages, but no verb for every name, so it says
  "Record" for every step that makes something. The new step's own check is
  given that review name, and keeps following the step's languages while
  nobody renames it; a sentence says it "the review of the Swahili to
  English back translation" (`nameInSentence`, which also keeps a language's
  capital inside a name). Two steps may share a name; their languages tell
  them apart.
- **Each step says what goes in and what comes out.** On the Checks list
  each card has a microphone (people make something) or a magnifying glass
  (people check something) where its number was, with an arrow down to each
  step (none between checks done at the same time). A tick would read as
  done (Caleb Koster, 2026-12-08). The passage's team rows show the same two
  icons; the row's colour and a small mark on its icon (a tick when done, a
  lock, a clock) still say its state. A card that makes something
  shows its language, what it is made from (←) and which check hears it (→);
  a check that hears one says so (←); each with its language. A step's page
  that makes something has "Made from", "Language" and "Checked at"; a
  check's page has "What to check": the version, or what an earlier step
  made. Each choice in their sheets shows its language. Every step that makes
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
(`20261208180000_back_translation_in_stages.sql`). No reducer output
changes for an event already written, so `REDUCER_VERSION` stays;
`LINES_VERSION` is 2 because a line now carries `madeFeedback`.

Reverse if: reviewers send most feedback to whoever made the content (the
default is then wrong), or partners need a step made from more than one
earlier step, or from a written text, or a step that makes something with no
check.
