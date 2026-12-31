# A list of next steps on the dashboard holds only the steps Claude chose

Date: 2026-12-26 · By: Caleb Koster · Status: accepted

Reason: Caleb wrote on a tutorial video's card "Keep it as is for now. Close
the issue." The card then listed "Claude changes the video" and "The tests and
a test film check the change, then it merges". Neither was to happen: every
message on a video had the same three steps. He asked that everywhere a list
of future items shows, Claude decides the items after it assessed what it
needs to do. The messages on a user issue have worked so since
`docs/decisions/2026-12-14-claude-chooses-the-steps-for-each-message.md`;
this makes it the rule for the whole dashboard.

- **Before Claude assessed a message, the list says only that Claude reads
  it.** Then it shows what Claude reads it as, and Claude's steps.
- **An instruction on a video gets its steps from a short question to Claude**
  in the job `queue` of `tutorial-review.yml`, as the change starts
  (`scripts/chosen-steps.mjs planChanges`). The steps go to the card, and to
  the Claude that does the work. The tests and the test film show only when a
  pull request waits on them.
- **A question on a card or a page gets its steps from the Claude that
  answers**, live, as a user issue's message does
  (`scripts/card-questions-steps.mjs`).
- **The rows of steps on the cards show no merge before a fix exists.** A user
  issue, a line and a video end their row at the step they wait at until there
  is a pull request (`stepsHtml`, `pageTrack.ts`). While a message waits for
  Claude, the dots end at Claude's work, unless a merge has started, which
  goes on by itself.

Not chosen: Claude writing its steps from the job that changes the video, as
the other two do. A process there would need the job's OIDC token beside a
Claude that reads what people wrote, and that job holds no key on purpose
(decisions.md 186). The decision of 2026-12-14 rejected a short question
before the run because the manager reads the issue anyway and the question
would need fixed kinds; here the job before the change has Claude's token
already, and the kinds are Claude's own words. Also not chosen: fixed lists
for each kind of message.

Reverse if: the steps Claude chose for a video often differ from what the
change did, or the short question holds up the changes.
