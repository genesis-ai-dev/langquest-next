# Claude fixes a held or failed tutorial film by itself, tests the fix with a film first, and tries 3 times before it asks a person

Date: 2026-12-14 · By: Caleb Koster · Status: accepted

Reason: on 2026-12-11 pull requests 1079 and 1082 wrote language names with
a small first letter ("en anglais", "en inglés"). Two French and two Spanish
films failed each night after that, because their script looked for a
capital letter. The fix was one line in `e2e/tutorials/ui.ts`, the code that
all films share. Claude could not make it: the clear-fix rule (decision
186, amended 2026-11-16) let Claude change only the video's own file and
its lines. So the fix waited for a person inside pull request 999, together
with a change to the upload order that does need a person. Caleb
(2026-12-14, thread "Give film agents more autonomy to fix films") asked
that the agents of the filming fix such problems by themselves. Decided:

- **What Claude may change alone.** For a held or failed film, or any
  change a person accepted or wrote (every fix but a clear one that a
  comment asked for), a fix may change the
  video's file, `e2e/tutorials/lines/`, the films' shared code in
  `e2e/tutorials/` and its tests, and the words of ONE app language other
  than English (`apps/mobile/src/i18n/<language>.json`).
  `fixRefusal` and `FILM_PIPELINE` in `scripts/tutorial-review-fix.mjs`
  hold the rule. A clear fix from a comment, which no person saw, stays
  inside the video's own files, as before, because anyone can write a
  comment. Claude never changes the
  pipeline (filming, the frame check, voices, tune, upload, playlists),
  English words, other app code, workflows or settings alone.
- **App words have their own check** (`wordsRefusal`): the same keys, the
  same `{{holes}}`, `$t(...)` and tags, no web address, at most 20 texts.
  Every added line of film code still passes `codeRefusal`, now in each
  film file of the patch, not only the video's.
- **A test film is the gate.** The fix's pull request opens without
  auto-merge. The open job starts `tutorials.yml` on the fix's branch with
  `test: true`: it films the video (all languages for a code change, else
  the changed languages) and runs the frame check, but puts nothing on
  YouTube, in the release, in LangQuest or in Linear. The queue job reads
  that run: when it passes, it turns auto-merge on with the App's token;
  when it fails, it closes the pull request and the fix is `failed` with
  `why=filmHeld`; with no run after 30 minutes, it starts the test again.
- **3 tries, in one night.** A fix that failed for a film, a check, slowness
  or a broken patch goes back to the fix job 20 minutes later
  (`ops.tutorial_fix_retries`, migration
  `20261214190000_tutorial_film_agent_tries.sql`, counted in `fix_tries`),
  with the failed test film's pictures, up to 3 tries within 3 days. After
  that it waits on an admin's card, as before. The dashboard shows a retry
  as a worker's item ("Claude tries the change again, try N of 3").
- **The look judges again.** Its `review.json` may list `accept`: waiting
  suggestions about a held or failed film that are clear by this rule. The
  database accepts each one as clear, as for a new clear suggestion, and
  never one an admin edited or one with a comment as input.
- **A pull request sees what it breaks** (`.github/workflows/film-steps.yml`,
  `e2e/tutorials/affected.ts`): a change to the app or the films walks,
  without voice or film, each video whose script or film code, screens' own
  code or named app words it changes, and every video when it changes the
  code that writes the app's words (as 1079 and 1082 did), in each language
  filmed each night. A video that stops makes the check red, with the
  screen where it stopped. It is not a check the merge queue needs.
- **Never bundle.** A fix that needs a person and one that does not go in
  separate pull requests.

Still waits for a person: what a video teaches, an app layout or behaviour,
English words, the voice, the tune, the upload order, the YouTube quota and
the workflows. The agent team's mode (`.github/agent-team.json`) is not
changed by this decision.

Considered: walking every video in every language on each pull request
that changes the app (about 40 minutes a language): about half the merges
change code that many screens share, so the runners would be held for hours
each day. Built instead: the walk of only the videos a change may break (above). Turning the clear rule on for comment fixes too:
refused, as a comment could steer the code Claude writes.
Reverse if: a fix that merged alone has to be taken back more than once a
month, or test films hold the GitHub runners so long that the nightly
filming starts late.

Amended (2026-12-22, Caleb Koster): a fix passes when its own fault is gone
and it made no new one, not only when the test film has no fault at all;
the look must answer every waiting problem; and wrong words of the app in
one language are clear too
(docs/decisions/2026-12-22-claude-answers-each-waiting-video-problem.md).

Amended (2026-12-22, Caleb Koster): a fault of the app itself that a film
shows goes to the agent team with no person, on that team's rule
(`docs/decisions/2026-12-22-film-checks-hand-app-faults-to-the-fix-team.md`).

Amended (2026-12-24, Caleb Koster): the test film is kept, and is the
video's new film once the fix merges; one fix mends all known problems of its
video
(`docs/decisions/2026-12-24-the-test-film-is-the-new-film.md`).
