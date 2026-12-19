# A fresh reader checks the face of each issue card, and the manager answers its questions

Date: 2026-12-18 · By: Caleb Koster · Status: accepted

Reason: the face of the LAN-514 card said "An organization admin who ticks
French while the language list still fills in can lose the tap." Caleb Koster
could not tell where: "the explanation should go through some kind of check
to see if the words could possibly be misunderstood to mean something other
than what it means. E.g., Clicks French where exactly?" The card kept every
rule of `scripts/card-words.mjs` (length, people first, no code), because
those rules check the form of the words, not what a reader understands.
Whether words can mean two things needs a reader.

So, in the fix job of `.github/workflows/user-issues.yml`, after the issue
manager writes `fix.json`, a second Claude reads only the face of its card:
the first sentence of `problem`, `known` and `solution`, as the dashboard
shows them before Details. It has no tool and no file and knows nothing of
the issue (`scripts/card-reader.mjs`, run by `scripts/agent-sandbox.mjs
card-reader` as the web researcher's user). It lists each group of words that
leaves a question (on which screen, which list, a person or a nightly test,
which app, what the person sees) or can mean two things. The manager's own
session, resumed, writes those sentences again from the facts it found, and
runs `card-words.mjs`; then the reader reads the new face. At most two tries,
so a picky reader cannot hold the fix. A read or a try that fails leaves the
card as it was and never loses the fix.

A fresh reader was chosen over more fixed rules in `card-words.mjs`: a rule
such as "an action names its screen" cannot tell a screen's name from a
language's name ("ticks French"), and every new kind of unclear word would
need a new rule. The reader's questions go to the manager, not to a separate
writer, because only the manager knows the answer (the screen, the list, who
hit it). Tried on the LAN-514 face, the reader asked 6 questions, the first
"On which page of the web app is this language list?"; on words written from
the facts of pull request 1306 it asked 4 narrower ones, among them whether
real admins still lose a tick (they do: the fix changed only the test).

Not covered yet: the watch's first card (replaced by the manager's once the
manager runs), Ask Claude's answers and the research items.

Reverse if: the reader's questions make the face longer without making it
clearer for the admins who read it, or its two tries cost more Claude use than
the clear words save.
