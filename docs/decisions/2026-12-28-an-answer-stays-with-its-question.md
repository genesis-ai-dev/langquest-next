# An answer on a study guide keeps the words of its question, and is found by them

Date: 2026-12-28 · By: Caleb Koster · Status: accepted

Reason: a note or an answer on a part of a study step named the part by its
place in the step (`sectionId`, "s3"). A guide keeps its id when it is
published again, so its notes carry over: with one paragraph added at the
top, every answer below it stood under the question before its own, and an
answer past the last paragraph showed nowhere. Organizations will publish
their own guides again often (bring in your own content), so Caleb asked for
the fix first ("Yes, do the fix").

So a new note also keeps the words of its part (`sectionText`, the first 300
characters) and, when the step says those words more than once ("Stop here
and discuss."), the words of the part before it (`sectionAfter`). The step's
reader finds the part by them (`apps/mobile/src/study/sectionNotesModel.ts`);
capitals and punctuation do not count, digits do. When no part has the words
any more, the note shows at the end of the step with the words it was on: we
do not guess the nearest question, because two questions often differ by one
word ("scene 1", "scene 2") and a wrong place is worse than an honest one. A
half-written answer kept on the phone follows its question the same way.

They are optional fields on `v1.NoteAdded`'s study anchor, as decision 149's
were: `sectionId` stays, so an app from before shows such a note where it did,
and the server's check is unchanged. A note from before has only its place, so
it is still read by its place, and shows at the end of the step when there is
no such part.

Not chosen: an id for each paragraph inside the guide's document. Every guide
there is (FIA's, Aquifer's) has none, and each importer would have to give the
same paragraph the same id on every run.

Reverse if: guides carry paragraph ids that their publishers keep.
