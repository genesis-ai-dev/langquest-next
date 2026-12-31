# Each card's face is one chain from cause to effect, and the fresh reader says it back

Date: 2026-12-21 · By: Caleb Koster · Status: accepted

Reason: the face of the LAN-295 card kept every rule of `scripts/card-words.mjs`,
and the fresh reader of 2026-12-18 had read it. Caleb Koster still could not tell
what the problem was, and listed four ways that a developer could read it: do
all the nightly films fail, or one ("Three tutorial films stopped updating, so
the nightly filming fails each night"; in fact 3 of 50 videos failed and the rest
still filmed)? How does a page that "dropped the words 'Then ask for the peer
check'" make a film fail (the film test finds each step by its words)? Is the
problem that a film did not update after the page changed (yes)? Did his own
"merge it" of Dec 15 end this problem, or another (another: a false warning
about the YouTube upload job, ended by pull request 1152)? What you see named
admins and a failed test; the Fix line named translators and new films; the
face never said that translators see old films. The writer knew each link, so
the writer left each link out.

So each card's face is one chain that a reader who has seen none of the work
can say back (docs/card-words.md "A new reader follows the chain"): who sees
what and how much; what changed and what that change did, joined in one
sentence; a name taught before its use; the same people from the problem to
the fix; one problem on the face, an earlier one in `also`; literal words and
results in the past tense. The rules come from the plain-explanations rules
Caleb saved on 2026-12-17 (the curse of knowledge, known before new, teach-back,
no figures of speech, past tense for results).

Three parts keep it:

1. `chainProblems` in `scripts/card-words.mjs`: a proven cause's first sentence
   joins the change and its effect with "so", "because" or "which", and the
   fix line names a role that the first sentence of `problem` names. `FIGURES`
   lists figures of speech that every card refuses. These are the two links
   that a program can check; LAN-295's old face fails both.
2. The fresh reader (`scripts/card-reader.mjs`) says the card back in its own
   words before it asks, and asks also about the link, how much, an untaught
   name and lines that do not join. The writer gets those words with the
   card's facts, and writes a line again where the reader took it another
   way, also when the reader asked nothing (one try more on a clear card; in
   42 of 42 runs before, the reader asked anyway). The reader reads the title
   too, except a nightly test's name, which the issue keeps.
3. So far (`issueSoFar` in `apps/admin/src/pageFace.ts`) writes the events
   in the order of the days, names the pull request a message was about, says
   when the issue opened again after a merged fix and names the fix written
   since, and shows Claude's answer only whole and only when the message is
   the newest event.
4. A card about something a person can see shows a picture before and a
   picture after, each with one sentence under it (`card.beforeSays`,
   `card.afterSays`; Caleb Koster, 2026-12-21: "This is what users see in
   the videos now... this is what they should see since the UI was changed
   on ___"). For a tutorial video that shows an old screen, the picture
   before is a still of the published video (`.user-issues/film-still.json`,
   `scripts/film-still.mjs`), and the picture after is the screen on main.
   The pair shows also with no pull request.

Not covered: the watch's first card, Ask Claude's answers and the research
items get only `FIGURES`. Old cards keep their words until the manager writes
them again.

Reverse if: the say-back and the two checks make the faces of new cards
longer or slower to read for the admins, or the writer's extra try costs more
Claude use than the clear words save.
