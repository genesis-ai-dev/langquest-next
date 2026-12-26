# A tutorial fix mends every known problem of its video, and its test film is the video's new film

Date: 2026-12-24 · By: Caleb Koster · Status: accepted

Reason: Claude filmed a corrected video as a test, merged the change, and then
filmed the same video again. Caleb (2026-12-24) asked why: "It was already
filmed. Even if it was just correcting one issue (and really, all issues with
it should be addressed in one refilming shot), then it should be able to go
directly to YouTube upload, shouldn't it?" The test film was thrown away only
because the release takes films made from main. The test was already the whole
video, in the same voice, with the same frame check; the second filming took a
place in a run of 7 to 11 hours. Asking "Is the film right?" before the merge,
in place of "Is the fault gone?", would stop most fixes: of the last 16
merged, 2 had every language's film right, because other faults were there
before. Caleb chose the recommended flow ("Yes, build this flow"). Decided:

- **One change for all known problems of a video** (`groupsOf` in
  `scripts/tutorial-review-group.mjs`), at most 6, so that a second Claude can
  still read it. A clear change from a comment stays alone, because it may
  change less (docs/decisions/2026-12-14-film-agents-fix-films-alone.md). The
  dashboard's number of changes is now a number of videos.
- **"Is the fault gone?" stays the gate of the merge.** With several faults,
  the change passes when at least one is gone and it made no new one. The
  ones still there keep their issues open and are tried again.
- **The test film is kept, and is the video's new film after the merge**
  (`e2e/tutorials/take-test-films.ts`). Then comes "Is the film right?", which
  the frame check answered already: right goes to YouTube, wrong goes to
  Claude's look. A wrong film of a video with no film yet goes up all the same
  (docs/decisions/2026-12-17-slightly-wrong-video-beats-no-video.md).
- **The video is filmed again only when a different change touched its script
  or its screens** between the test and the merge (`unusable` in
  `e2e/tutorials/test-films.ts`), or when the test's files are gone. The films
  still come into the release only through main's own code.
- **A wrong test film rests.** Each night filmed a held video again. A held
  test film waits for its next change, or for 3 days, because the frame check
  also holds some films that are right: 34 of 129 were right the next time.

This changes how a fix ends in decision 186 and in
docs/decisions/2026-12-22-claude-answers-each-waiting-video-problem.md; the
rest of both stands. A new line that a test film says is paid to Gemini once
more if the video is filmed again, since a test keeps no voice.

Reverse if: test films taken in are often wrong in a way a film from main is
not, or changes for several problems fail their test more often than single
ones did.

Amended (2026-12-25, Caleb Koster): a line translated on a runner is kept in
the language's release and said the same way from then on. The first night
showed why: 14 of 16 test films of one fix were left out, because main had no
translation of two older lines, each run had Gemini translate them again, and
the words differed. For the same reason every filming made all 50 Tagalog
videos again. A later fix's test film is also never replaced by an earlier
one's.

Amended (2026-12-26, Caleb Koster): a filming of a few named videos (after a
fix in the app) leaves what the last filming said of the others. It wrote "not
tried" for them on 2026-12-26, so four held test films in French and Bengali
were filmed again with no change, and 46 Tagalog videos had no state until
their next filming.

Amended (2026-12-26, Caleb Koster): while Claude makes a change to a video,
the nightly filming does not film that video for another reason, for a day at
most. The test film is then the one new film, with the correction in it
(`docs/decisions/2026-12-26-each-filming-answers-the-open-problems.md`).

Amended (2026-12-26, Caleb Koster): a held test film
that reads the same waits 14 days for another look, not 3, as every held film
does (`docs/decisions/2026-12-26-teams-first-and-less-work-for-a-person.md`).
