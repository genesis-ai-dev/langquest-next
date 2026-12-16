# Every card of the ops dashboard shows five short lines, and the rest under Details

Date: 2026-12-16 · By: Caleb Koster · Status: accepted

Reason: Caleb opened an issue card on 2026-12-16 and found more than 1,100
words in view: the cause in code words, the steps, the talk with Claude and
"After the merge" all at once. He wrote: "I open the card and get assaulted
with this wall of text. Like wtf am I supposed to do with this? ... We're
looking for max digestibility here." The card's title also named a code
problem while its text spoke of another, and its line "merges when its
checks pass" was false: the pull request was a draft with a conflict.
He approved a short shape (What you see, Why, Fix, What to do, then
Details), and asked for one more line, "an equally brief summary of the
history of the problem and what Claude's attempted to do, and past
conversation with the agent".

Research (read 2026-12-16): GOV.UK finds readers understand more than 90%
of a sentence of 14 words and much less of one of 25 or more; military and
business reports put the bottom line up front (BLUF); incident report
templates give the impact, the state and the next step first.

The choices:

1. **Five lines on the face, Details closed.** What you see, Why, Fix,
   So far, What to do. Each line one sentence of at most 25 words; So far
   at most 45; the face at most 110; a title at most 12. The face reads the
   first sentence of the card's existing `problem`, `known` and `solution`
   (research items: the first and the last sentence of `why`), so no table
   or event changes. Everything else goes under one Details tap.
2. **The page writes So far and What to do.** Both come from the true state
   at each load: the steps, the talk, and the pull request (draft, merged,
   checks, and now a conflict, read from GitHub's `mergeable_state`). A
   pull request with a conflict hides its Merge button, so the card never
   says a fix will merge when it cannot. A fix that nobody proved never asks
   a person to merge it (Caleb, the same day: "The cause and the solution
   always need to be proven ... I'd say, 'Do your job'").
3. **The rules are code.** `FACE_LIMITS` and `firstSentenceProblems` in
   `scripts/card-words.mjs` fail a first sentence of more than 20 words and
   a title of more than 12; the agents (watch, issue manager, research,
   tutorial look, Ask Claude) run it before they finish and their skills
   say the first sentence carries the point. `apps/admin/test/face.test.ts`
   keeps the page's limits the same as the script's and checks the
   LAN-295 card's face.

Not chosen: a new short field on each card (a "face" text the agents write).
It would need a migration and would go stale when a pull request changes;
the first sentence of the existing fields and the page's own two lines do
not.

Rejected: shortening the long lines in place. Developers still need the
code detail, so it stays, one tap away.

Consequences: an old card whose first sentence is long shows a long line
until its words are written again; the open cards' words were rewritten in
the same change. `docs/card-words.md` part "The face of a card" holds the
standard.

Reverse if: admins and developers say the five lines leave out what they need
to act, and they open Details on most cards to find it.
