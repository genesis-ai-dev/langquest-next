# Each filming answers the open problems of its video, so no problem waits beside a newer film

Date: 2026-12-26 · By: Caleb Koster · Status: accepted

Reason: Caleb looked at a card of 17 November that still waited for him. It
said "Maybe gone. The film was made again after this problem was found, and
the frame check passed it." He said that this whole approach, "where things
that need a dev's attention keeps stacking up", must change: "any refilming
that occurs should take these items into consideration when refilming." The
filming knew nothing of the problems that waited. It filmed the video, looked
for faults in general, and left a person to compare the old problem with the
new film. Decided:

- **A new film is looked at for each open problem of its video.** The filming
  gets the problems from the app's Worker with its OIDC token, and the frame
  check says of each: still there, gone, or not seen (`openPrompt` in
  `e2e/tutorials/frame-check.ts`). The answer goes into the language's status
  file. It holds no film: a question is not a fault.
- **After a new film Claude answers, not a person** (`claudeDecides` in
  `server/tutorialRefilm.ts`). For a question about the script or the screens,
  the look makes the change it recommends, proves that the problem is over, or
  keeps the video as it is (`keep`, when a second Claude agrees that a viewer
  is told nothing false). `check` refuses to hand it to a person again.
- **The film's own answer is proof that a problem is gone**, with a second
  Claude. That a film passed the check in general is still no proof: 8 of 22
  issues closed wrongly for that reason on 2026-12-22.
- **One filming, with the correction in it.** While Claude makes an accepted
  change to a video, the filming leaves that video alone for at most a day.
- **No card says "Maybe gone".** It says what the new film shows, and that
  Claude acts next.

A person still answers what a YouTube comment asked for, what an admin edited,
how a voice sounds, and a choice about the app. The problems found before
2026-12-27 stay with Caleb: he asked for a list, to answer them together.

That Claude takes the choice itself after a new film was Claude's
recommendation, from Caleb's words that nothing may stack up; he can change it.
A test film changes nothing without its checks, and `git revert` undoes a change.

Considered: only the check, with a person who still answers (the cards still
stack up); closing each problem when its video is filmed again (hides faults
that are still there); writing the correction inside the filming itself (a
change with no pull request, no second Claude and no test).

Reverse if: people change back more than one in ten of the choices Claude
makes this way, or a problem that ended comes back more than once a month.
