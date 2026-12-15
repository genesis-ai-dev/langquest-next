# A card says a cause is proven only when the issue manager wrote how it proved it

Date: 2026-12-15 · By: Caleb Koster · Status: accepted

Supersedes the state rule of
`docs/decisions/2026-12-14-every-card-says-whether-its-cause-is-proven.md`
(the dashboard named the state of the cause from the manager's verdict).

Reason: on 2026-12-15 Caleb asked Claude on the LAN-322 card (slow web syncs)
whether the cause was proven, and Claude answered no. An hour later the same
card's Steps said that Claude "proved the cause and wrote the fix" three days
before, and its Cause line said "Cause · proven". Caleb: "The cards need to
tell the truth, because they are my source of truth when investigating
issues in the app."

Claude's answer was right. The manager's record of 2026-12-13 had the
verdict `review` and a plan to find out whether hidden tabs are the cause;
its cause rested on one record, and production showed that the long waits
it explains are 26 of the 263 slow idle web syncs of 30 days. Two parts of
the dashboard made "proven" from data that never said so:

- `causeOf` (`apps/admin/src/pageIssues.ts`) said "Cause · proven" for any
  verdict past `unconfirmed` with a cause. But `review` and `decision` also
  go with a cause that is not proven: the skill sends every change to sync,
  diagnostics or a server to `review`, and a timing the plan needs too. The
  old decision named this risk under "Reverse if".
- The Steps (`apps/admin/src/pageSteps.ts`, from pull request 1173 of the
  same day) said "proved the cause and wrote the fix" for any fix step with
  a cause, also one whose cause began "Not proven yet". In production, 285
  fix steps of 78 issues said so, and none held a proof; 12 of them stood
  over a cause that began "Not proven". LAN-322 had four such steps, three
  of them over a cause that began "Not proven".

The same hour Caleb read LAN-378 (a second tap on the study guide shows
"cannot open here"): its card said "Cause · proven" and "Fix · proven", but
the only test checked one rule apart from the screen, nobody had tapped
twice in the app, and the reviewer had asked a developer to look. Caleb: "I
shouldn't have to ask claude within an issue if the issue was reproduced.
The agents should know that problems need to be reproduced or proven."

Decision:

- The issue manager reproduces the problem as the person hit it: on the
  same path (a UI test that taps what the person tapped, a test through
  the real hook, route or job, or the production records of the reported
  cases). A test of one helper or rule apart from that path proves neither
  the cause nor the fix. The reviewer does not agree when the proof says
  more than the test does.
- With a change the manager writes `card.proven` (the test does what the
  person did, and fails without the fix) or `card.notProven` (what its test
  proves and what it does not). The card says "Fix · proven" or "Fix · not
  proven" from which one it wrote; `notProven` never goes with the verdict
  `fix`.

- The issue manager says how it proved the cause in `card.causeProof`
  (plain words, numbers, and how many of the reported cases it explains).
  It writes it only when it proved the cause; the skill says what proves a
  cause and what does not (one example, part of the cases, a guess from the
  code, or the fix's own test). `scripts/card-words.mjs` refuses the
  verdict `fix` without it, a proof with no number, and a proof with
  `unconfirmed`. An answer to "is it proven?" agrees with the line.
- The card says "Cause · proven", with the proof under the cause, only with
  that line. Without it the card says "Cause · not proven yet" and shows the
  manager's cause as "What Claude found so far". The verdict no longer
  decides it.
- A fix of a cause that is not proven is "Fix · not proven": its test shows
  what the change does, not that the change ends the problem.
- The fix step holds `causeProof` (migration
  `20261215235900_cause_proof_step.sql`) and says "proved the cause" only
  with it, and "Cause, proven" or "Cause, not proven" under it.
- Linear's card text names the cause "(proven)" or "(not proven yet)" by
  the same rule.
- Records and steps from before hold no proof, so they show their cause as
  not proven. Nothing recorded a proof for them; Claude writes one at the
  issue's next try.

Reverse if: managers write `causeProof` for causes that later prove wrong;
then a second Claude checks the proof against production before the card
shows it.
