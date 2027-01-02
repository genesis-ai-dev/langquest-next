# The words on a dashboard card

Kind: reference

Every card on the ops dashboard, and every line Claude writes for one, follows
this standard. Caleb Koster set it on 2026-11-24, after a card said "Claude
could not make the change" with no reason and a paragraph of file paths
(docs/decisions/2026-11-24-every-dashboard-card-follows-one-word-standard.md).

Caleb Koster added the first rule on 2026-12-14, after a research card
(LAN-448) about the server jobs' Node image told him nothing about who it
touched: "It all comes back to the people and their data. Every issue
must be tied to this."
(docs/decisions/2026-12-14-every-card-starts-from-the-people.md).

The reader opens the card fresh. The reader does not know the code, the
logs or what happened before. The reader often reads on a phone, between
other work.

## Start from the people

Every card, issue, research item and answer starts from a person in
LangQuest and their work, and ends with the code:

1. **Who.** A real role: a translator, a reviewer, a consultant, an
   organization admin, a partner program, a developer of the team. For a
   security hole, the person who wants to do harm, and the person whose
   work is at risk. For data at risk, the person whose data it is. "A
   person" alone names nobody.
2. **Their day.** What that person does in LangQuest when it happens:
   records verses offline, reviews a passage, downloads a language, sends
   feedback, joins a team, opens the ops dashboard.
3. **What they see or lose**, with numbers.
4. **How**, in common words.
5. **The code last**: files, lines, packages and versions, under Details
   or "What Claude found".

A risk that nobody hit yet is a case that starts "Let's say": "Let's say a
person who wants to do harm changes the Node system that our server jobs
start from. Each day translators record and review passages, and the
server jobs keep that work. At the next merge, the server jobs run that
person's code with the database key." A problem people hit says who hit
it: "A translator taps Play on the reference audio in the web app. The
audio does not download."

| Kind of card | Who it starts from |
| --- | --- |
| A security hole | The person who wants to do harm, and the person whose work is at risk |
| Data at risk, privacy | The person whose data it is |
| A bug people hit | The role who hit it, on which screen, doing what |
| A slow or costly path | Who waits, or who pays, and how much |
| A missing test, a cleanup | The developer who changes the code next, and the translator who would lose work if the change breaks |
| A store rule or a date | The teams who would lose the app, or an update, and when |

### What the fix changes

A card with a fix of Claude's says, first on its Next line, what the fix
changes for the people once it merges: the issue manager's `card.solution`
(Caleb Koster, 2026-12-15, on LAN-295). It starts from the role and what
that person sees after the merge ("An admin of the team sees the YouTube
upload warning only when a tutorial video upload fails."), and never says who
merges or reviews it, or that it waits: the card says that beside it, with
the button "Merge pull request N". `fixWordsProblems` in
`scripts/card-words.mjs` checks it.

Beside the cause, the card says whether Claude proved that the fix works,
and how: "Fix · proven" or "Fix · not proven", with the manager's `proven`
line ("A new test taps Start the study twice, as the translator did. The
test fails without the fix and passes with it."). Never only "Claude wrote
the fix" (Caleb Koster, 2026-12-15, on LAN-378). A fix of a cause that is not
proven is "Fix · not proven": its test shows what the change does, not that
the change ends the problem (LAN-322). A test that does less than the person
did (one rule, apart from the screen the person used) is "Fix · not proven",
with the manager's `notProven` words: what it proves and what it does not
(Caleb Koster, 2026-12-15, on LAN-378: "problems need to be reproduced or
proven").

## Find, prove and explain the cause

Caleb Koster, 2026-12-14, on LAN-380 (the Notifications switch on Me goes
back to off on Android): "the root cause of any issue needs to be determined
by the agentic team(s). If it cannot be determined, it needs to explain why,
or what I need to do to enable the agents to have the tools they need". The
issue manager had proven the cause, but the card showed the watch's first
guess, a wrong fact ("All hits are on one update"), a stale idea of a fix,
and a choice cut off in the middle. He approved this card in its place:

> **LAN-380 The Notifications switch never turns on for Android phones**
> 3 people and Google's test robot · since 29 October · cause proven · waits on your choice
> **Wrong:** A reviewer on Android turns on Notifications on Me. The phone shows a failure message, and the switch goes back to off. The reviewer gets no alert on the lock screen. The Inbox still shows the request.
> **Cause (proven):** Android gives a push address only to apps that have a Google push project. Our Android app has none. All 11 failures are on Android, on 6 app versions.
> **Also found:** No alert has reached any phone. Expo refused all 114 alerts to the one iPhone that has a push address.
> **Choose:** 1. Remove the switch. Alerts stay in the Inbox only. 2. Make alerts work: you make the Google push project, and Claude finds why the iPhone alerts fail.

The rules that card keeps, for every issue card of every agent team:

1. **Diagnose: say the state of the cause.** Every card says on its top
   line and on its Cause line one of: the cause is proven, the cause is not
   proven yet, or there is no bug. The dashboard says "proven" only when
   the manager wrote how it proved the cause (`card.causeProof`), never from
   its verdict (`causeOf` in `apps/admin/src/pageIssues.ts`; Caleb Koster,
   2026-12-15, on LAN-322: the card said proven, and Claude on the same
   card said not). The Steps say "proved the cause" by the same rule.
2. **Prove it with numbers.** A proven cause comes with its proof in one
   sentence: what the records or a test show, how many of the reported
   cases it explains, on which phones or versions, since when. One example,
   or a cause that explains only some of the cases, is not a proof.
   `card-words.mjs` refuses a manager's cause or proof with no number in
   it, the verdict `fix` with no proof, and a proof with `unconfirmed`.
3. **Not proven yet: say what is missing.** Say what Claude checked, what
   the records do not show, and what Claude does next and when (the plan);
   or, when only a person can give Claude what it needs (a setting, a
   dashboard, a key), say what that is and what Claude does once it is
   there. Never a guess as a cause.
4. **Only facts the run read.** Every number, and every "all", "every",
   "none", "only" or "one", comes from a read in the same run. Count the
   people apart from test accounts and Google's or Apple's test robots, and
   name those apart.
5. **Say what the part does.** When the problem is a control or a feature
   (a switch, a button, a job), the card says what it does for the person,
   read from the code, so a reader knows what "it does not work" takes away.
6. **Look at the whole path: the prognosis.** Before a fix or a choice,
   follow the person's goal to its end (for a switch that turns on alerts:
   that an alert reaches the phone, not only that the switch stays on). Say
   in "Also found" what else stands between the person and what they
   expected, and whether the fix gives it to them.
7. **Choose in a few words.** A choice has at most three options. Each
   option says who does what, and what the people get. One is recommended
   when Claude can tell.
8. **Short and whole.** The face of the card is five short lines with at
   most 110 words in all (part "The face of a card"), and a choice at most 70.
   Nothing is cut in the middle of a word or a sentence: a text that is
   too long is shortened by Claude before it is saved
   (`card-words.mjs`), and a cut ends at a whole sentence.
9. **Claude's proven cause replaces the first guess.** Once the manager
   proves the cause, its card replaces the watch's lines, and the watch's
   old idea of a fix leaves the card's face.

## The face of a card

Caleb Koster, 2026-12-16, on LAN-295: "I open the card and get assaulted
with this wall of text. ... We're looking for max digestibility here." The
card had 1,104 words in view. Readers understand more than 90% of a
sentence of 14 words and less of a longer one (GOV.UK, "Writing for
GOV.UK"); a report puts the main point first (BLUF), then the impact, the
state and the next step (incident report templates).

Every card of the ops dashboard (user issues, research items, tutorial
videos, the Overview's lines and reports) shows only these five lines
until a person taps Details:

| Line | What it says | From |
| --- | --- | --- |
| What you see | What the person sees go wrong. | First sentence of `problem` (research: of `why`) |
| Why | The cause, with "Proven." or "Not proven yet." in front. | First sentence of `known` (research: last sentence of `why`) |
| Fix | The pull request, "Proven." or "Not proven.", and what the fix changes. | First sentence of `solution` |
| So far | When it was found, how many people hit it, what Claude tried, and the last message with Claude's answer. | The page, from the steps and the talk |
| What to do | One action, or "Nothing." with the reason. | The page, from the true state of the pull request and the talk |

- A line has at most 25 words: one sentence. The first sentence of
  `problem`, `known` and `solution` has at most 20 words and says its whole
  point alone; the sentences after it show only under Details.
- So far has at most 45 words, and the face at most 110. A title has at
  most 12 words and names the problem the person has, not a part of the
  code.
- The page writes So far and What to do from the true state at each load,
  so they never go stale: a pull request with a conflict says so, and its
  Merge button hides. A fix whose cause or effect nobody proved never asks a
  person to merge it: What to do says that Claude proves both first, or asks
  the person to tell Claude to (Caleb Koster, 2026-12-16: "The cause and the
  solution always need to be proven").
- When What to do asks the person to send Claude known words (write the fix
  again, fix the checks, prove the cause and the fix, send a message again),
  a button under the line sends them, and the line names the button: "Tap
  Write the fix again." Only a line that needs the person's own words points
  to the box (`docs/decisions/2026-12-22-what-to-do-has-a-button-for-known-words.md`).
  A question with numbered ways ("1. Wait. 2. Skip.") has a button for each
  way, and a change Claude offered in its last answer has "Make this change".
- What you see starts with "Does not show now." when the dashboard does not
  show the problem at this moment. The pill never says that: it says who acts
  next.
- Details is closed at first. It holds the long lines, the steps, the talk
  with Claude, the code detail and the records. The box to tell Claude what
  to do stays in view under Details.
- `FACE_LIMITS` in `scripts/card-words.mjs` and in
  `apps/admin/src/pageFace.ts` hold the numbers; `apps/admin/test/face.test.ts`
  keeps the two the same.

### Every card has words

An issue can reach the dashboard before Claude writes its card. The card
then takes its words from what is known, never an empty line or only the
issue's number (LAN-756, 2027-01-01: Why was "(LAN-756)" and nothing else):

- **A line whose issue the watch does not have** (a night of tests that
  broke): the line's own two sentences, what happened and what it means for
  people, and who acts next by the one rule (`lineRow` in
  `apps/admin/src/pageCards.ts`, `suiteSaid` in
  `apps/admin/src/sources/nightly.ts`). When nobody has it, What to do has
  the button Start Claude.
- **An issue that another agent filed**: the first paragraph of its text is
  What you see (`wordsOfIssue` in `apps/admin/src/sources/ops.ts`), until the
  fix team writes the card.

A line's text never holds its issue's number: the card and the row show it
beside the words.

## The picture on a card

Caleb Koster, 2026-12-31, on a page of waiting fixes with one drawing each:
"this artifact and its illustrations are amazing and should be employed in
the issue cards on the dashboard". So the face of a card starts with a
picture, above the five lines
(`docs/decisions/2026-12-31-each-issue-card-has-a-picture.md`):

1. One sentence that starts with "Let's say" and names a person in
   LangQuest and what they do.
2. **Today**: 1 to 3 pieces that show what goes wrong, and one caption.
3. **With the fix**: 1 to 3 pieces that show what the person gets, and one
   caption. A card with no pull request yet says **What should happen**, so
   a drawing never says that a fix exists. When the issue is closed, or its
   problem does not show now, the first side says **Before**.

The five lines stay as they are. The pictures at the left (a screen, a still
of a video) stay as they are too: they are photographs of the real app, and
this one is a drawing.

- **A picture is data, never markup.** Claude writes JSON from a closed list
  of pieces: a phone, a computer, a box, a person, an arrow and spoken
  words. In a phone, a computer or a box go rows, buttons, a note, a
  question, a code, a recording, a film, the microphone, lines of text and a
  bar. `scripts/card-picture.mjs` holds the list, the limits and every
  check. `apps/admin/src/pageCardPicture.ts` turns the data into HTML and
  escapes each text.
- **It says what the card says, and nothing more.** No number and no name
  that the card does not have, no email address, link or phone number, and
  no words from the code (`scripts/card-picture-words.mjs`, with the word
  rules of `scripts/card-words.mjs`).
- **It belongs to its words.** The picture is kept with the hash of the words
  that it was drawn from (`ops.issue_card_words()`). When the words change,
  the card shows no picture until Claude draws a new one.
- **A second Claude looks at it.** That session gets only the image and the
  card's words, and says if the picture is true, clear and not misleading.
  After two bad drawings the card stays without a picture. Claude tries
  again when the words change, or after 7 days.
- A screen reader says the sentence, the two labels and the two captions. The
  drawing itself is hidden from it.

`docs/agent-team.md`, "The drawing on each card", says who draws and when.

## A fresh reader reads the face

Caleb Koster, 2026-12-18, on LAN-514 ("An organization admin who ticks French
while the language list still fills in can lose the tap."): "Clicks French
where exactly?" The rules above check the form of the words. Only a reader
can tell whether words can mean two things
(docs/decisions/2026-12-18-a-fresh-reader-checks-each-issue-card.md).

So after the issue manager writes its card, a second Claude reads only the
face: the title (not a nightly test's name) and the first sentence of
`problem`, `known` and `solution`. It says the card back first (part "A new
reader follows the chain"). It knows
nothing of the issue, and has no tool and no file. It asks what a person
cannot tell from the words:

- **Where:** an action with no screen ("ticks French": on which page?).
- **Which:** "the list", "the page", "the button" with no name.
- **Who:** a person of a team, or a nightly test; which app, the phone app
  or the web app.
- **What then:** what the person sees ("can lose the tap": does French stay
  unticked?).
- **Two meanings:** a word such as "tap", "drop" or "check".

A short writer (a second session with no tool) gets the questions and the
whole card, the facts the manager wrote under Details, and writes the
face's sentences again from those facts only. Words that `card-words.mjs`
finds more wrong with are not kept; then the reader reads again. At most
two tries. The manager's own session is not resumed: it read its whole
long session each try (Caleb Koster, 2026-12-21). `scripts/card-reader.mjs` holds the reader's
words, and `scripts/agent-sandbox.mjs card-reader` runs it in the fix job.

## A new reader follows the chain

Caleb Koster, 2026-12-21, on LAN-295 (docs/decisions/2026-12-21-each-card-face-is-one-chain-from-cause-to-effect.md).
The card's face said:

> **Three tutorial films stopped updating, so the nightly filming fails each night**
> **What you see:** LangQuest's own admins see the nightly test that films the tutorial videos fail on the ops dashboard since Dec 18.
> **Why:** Proven. On Dec 18 a passage's page dropped the words "Then ask for the peer check" and numbered its review checks.
> **Fix:** Proven. PR 1381. Translators who tap Watch how in the phone or web app get new films of three videos.
> **So far:** Found Nov 17. Pull request 1152 merged on Dec 17. Dec 15, an admin wrote "merge it". Claude: I approved the draft fix in pull request 1152 as…

Each line was true. A developer could still read it in four ways, and Caleb
listed them: do all the nightly films fail, or one? How does a page change
make a film fail? Is the problem that a film did not update after the page
changed? Did "merge it" end this problem, or another? The writer knew the
links, so the writer left them out (the curse of knowledge: in Newton's
1990 study, people who tapped a song's rhythm expected listeners to name 1
song in 2; listeners named 3 of 120).

So the face is one chain, and a reader who has seen none of the work can
say it back:

1. **Who sees what, and how much.** The title and What you see name the
   people and what they see, with how many of how many ("3 of the 50
   videos", "only in Spanish"). Never "the filming fails" when a part of
   it works.
2. **What changed, and what that change did.** The Why line joins the two
   in one sentence with "so", "because" or "which": "Each night a test
   films the videos by finding each step's words, so the passage page's
   new words stop it." A change alone leaves the reader to guess the link.
3. **A name before its use.** A part the reader may not know ("the nightly
   filming", "the watch") gets a few words on what it does, the first time
   (Mayer: teaching the names first helped in 10 of 10 tests).
4. **The same people, from the problem to the fix.** The Fix line names a
   person whom What you see names. A fix for translators on a card about
   admins answers a problem that the face never said.
5. **One problem on a card.** When an issue held an earlier problem that a
   merged fix ended, the face is about the problem now, and the earlier
   one goes in `also`. So far writes the events in the order of the days,
   names the pull request that a message was about, and says when the
   issue opened again after a merge.
6. **Literal words, results in the past tense.** "No longer shows the
   words", not "dropped the words". "8 of 10 tapped head", not "8 of 10 tap
   head" (which can read as the next step). Known first, new last: each
   sentence starts from what the line before said (Clark and Haviland
   1977).

How it is kept:

- `chainProblems` in `scripts/card-words.mjs` refuses a proven cause whose
  first sentence has no link word, and a fix line whose role is not in the
  first sentence of `problem`. `FIGURES` lists figures of speech that
  `cardWordProblems` refuses on every card.
- The fresh reader (below) first says the card back in its own words, in at
  most three sentences: what changed, what that did, who sees what and how
  much, and what the fix changes. A part it cannot say is a question. The
  writer compares those words with the card's facts, and writes a line
  again where the reader took it in another way, also when the reader
  asked nothing. The reader reads the title too, except a nightly test's
  name.
- The page writes So far (`issueSoFar` in `apps/admin/src/pageFace.ts`);
  Claude's answer to a message shows only when the message is the newest
  event and the answer's whole first sentence fits.

### Pictures before and after

A reader follows a chain faster with a picture of each end (Caleb Koster,
2026-12-21, on LAN-295: "The issue card should really be showing before
and after images ... 'This is what users see in the videos now... this is
what they should see since the UI was changed on ___'"). So a card about
something a person can see shows two pictures, each with one sentence under
it that says whose screen it is and when:

- A screen of the app: the picture job takes the screen on main and, with a
  change, the screen with it (`picture.spec.ts`).
- A tutorial video that shows an old screen: the picture before is a still
  of the video people watch now (`film-still.json`, taken by
  `scripts/film-still.mjs`), and the picture after is the screen on main.
- The words: `card.beforeSays` ("What translators see in the video now.")
  and `card.afterSays` ("What the app shows since Dec 18."). The card shows
  them under the pictures and in the full-size view. `chainProblems` asks
  for both or neither, and for each to name a person or the app, page,
  screen or video.

## A reply in Talk with Claude

Caleb Koster, 2026-12-22, on LAN-539
(docs/decisions/2026-12-22-claudes-replies-follow-the-card-words.md): "To be
honest, I have no idea what it's talking about. Is it just saying that it
could not reproduce the issue? The recommended action at the bottom is
indecipherable to me." The chat said:

> No. The failure did not happen again in 11 Android runs today, and the draft fix's reason is wrong.
> Android asked again at once in all 11 runs, and close went back each time. A tap outside Android's question leaves the question open, so the question cannot take the close tap. [...]
>
> Put back main's steps in the microphone test, so that the test keeps no wait that was made for the wrong reason. **[Make this change]**

Each word was short and each sentence kept the rules of form. But the reply
took as known the problem, the earlier guess and the draft fix. A reply is
for a person who sees only the title of the issue, their own words and the
reply:

1. **The answer first**, in one sentence that names what it is about: "No.
   I could not make the test fail again, so the cause is still unknown."
2. **Then what a reader needs to follow it**, in at most four short
   sentences: what went wrong, for whom and when; what Claude did now; what
   that shows. An earlier guess is said before it is called wrong.
3. **Then what the admin must do**, or that there is nothing to do.
4. **The words beside "Make this change"** say what Claude does after the
   tap, then what is different after it and for whom, or that the problem
   stays. An offer is only a change that Claude recommends and that the
   workflow can make. A draft fix with a wrong reason is offered to be
   closed (`closeDraft` in `fix.json`), never to be undone line by line.

`chatProblems` in `scripts/card-words.mjs` checks the form (at most
`CHAT_LIMITS` words, no code words, no "main's", a person in each offer).
Then the fresh reader reads the chat as the dashboard shows it, says it back
and asks; a short writer writes the reply and the offer again from the run's
facts. The new words are kept only when they start with the same yes or no,
hold no number that the facts do not hold, and keep each command
(`writtenChatOf` in `scripts/card-reader.mjs`). An offer about a draft fix that is
closed no longer shows on the card.

## The shape of a card

1. **What this is about.** Start from high up: who it touches, which part
   of the system (a tutorial video, the app, a server job, a store), which
   language or screen, and what that person sees. One or two sentences.
2. **What is wrong, or what was asked.** Zoom in one step: what goes wrong,
   for whom, and how much. Two or three sentences.
3. **Why Claude stopped**, on a card that says Claude could not act. Say one
   of the reasons below, never only "Claude could not".
4. **What you can do.** One recommended action, as the card's main button.
   Other actions are smaller, or behind a tap.
5. **Details**, folded: files, code words, ids, commands, logs and runs.
   Only a developer needs them.

## The words

- Sentences of 25 words or fewer; one fact in each sentence.
- The active voice: the person or the thing that acts comes first
  ("The filming draws the light", not "The light is drawn by the filming").
- One name for each thing, and the name a person uses. No coined labels,
  no idioms.
- Start with the name of the thing, not "It", "This" or "They".
- Never say "it" or "they" for the thing that acts, in any sentence. Say
  its name again ("the Swahili Bible", "the team"). Caleb Koster,
  2026-12-04, on LAN-381: "does 'it' mean the Swahili Bible or the team?"
  As the object ("people see it"), "it" may stay.
- No file path, file name, code word, id, commit, table, token, command or
  SQL outside Details.
- No time as minutes only (":20"). Say "within 30 minutes" or "at 10:00 UTC".
- A card line has 70 words or fewer (under Details); a title has 12 or
  fewer.
- A choice that only a person can make is a numbered list of options, the
  recommended one first. Never ask a person to do a step Claude can do.

## Why Claude stopped

A card that says Claude did not act names one reason
(`scripts/card-words.mjs` `WHY_STOPPED`). Each reason has fixed plain words,
what the person can do, and the recommended action.

| Reason | Who gives it | Recommended action |
| --- | --- | --- |
| A person must choose | Claude | Tell Claude which way to take |
| The cause is in the app | Claude | Fix it in the app |
| The video needs new test data | Claude | Try again, after the data is added |
| Claude did not see the problem | Claude | Tell Claude where it shows |
| Claude did not understand the request | Claude | Tell Claude in other words |
| The tests failed | The workflow | Try again |
| The change did not merge in time | The workflow | Try again |
| A safety check stopped it | The workflow | Try again, or tell Claude |
| Claude did not have access | The workflow | Repair the access, then try again |
| The job stopped with an error | The workflow | Try again |
| No reason recorded | Older records | Read Details, then try again |

Claude gives its reason in `fix.json` as `why`, with `plain`: one to three
sentences for the card. For "A person must choose", `plain` lists the
choices as "1. ... 2. ...", the recommended one first. The technical reason
stays in `noFix`, which goes under Details.

When Claude wrote a fix and the workflow did not keep it (it changed a file
that a fix may not change, or it was too big), the issue's card and its
answer say so first: that Claude wrote a fix, that no pull request was
made, why in a person's words (the kind of file, never its path), and that
Claude writes the fix again by itself (up to 3 tries; after that, send a new
message) (`scripts/user-issues-fix.mjs` `refusalSaid`). When the system left
out only a part of the fix and kept the rest, the card and the pull request
start with that part, by the kind of file (`leftOutSaid`). Before 2026-12-14 the card
showed Claude's "I wrote the fix" and then the workflow's own words,
`refused the draft fix: it changes .env.development, ...`, which a reader
could not follow.

## How the standard is kept

- `scripts/card-words.mjs` holds the rules. `peopleProblems` checks a
  people line: its first sentence names a role (`PEOPLE`), its first two
  sentences what the person does or owns (`DAILY`), and a case starts
  with "Let's say". The command line checks the `problem` line of each
  file with it, and `researchItemProblems` checks a research item's
  title, `why` and choice.
- The research team's report is checked in code: after the editor and
  after the twins lead, one session writes again each item whose words
  break the standard (`scripts/research-run.mjs` `mend`). The dashboard, the checks of
  what Claude wrote, and the tests use this one file.
- `apps/admin/test/cardWords.test.ts` reads every fixed text the Tutorial
  videos page builds. A text that breaks the standard fails the test.
- The tutorial look's `check` step lists Claude's words that break the
  standard, and Claude mends them before the look is sent. A suggestion's
  detail starts from the people too (`peopleProblems`, since 2026-12-15).
- The watch for user issues runs
  `node scripts/card-words.mjs .user-issues/decisions.json` and mends each
  line it prints before it finishes. The issue manager does the same on
  `.user-issues/fix.json`, whose `card` replaces the watch's card.
- Ask Claude (the box on each card) runs
  `node scripts/card-words.mjs .questions/answers.json` on its answers.
  An answer may be long, so `answerProblems` checks only its first
  paragraph as card words, the people and their daily work in the first two
  paragraphs, and each sentence's length; code, tables and steps stay. The
  workflow's step `words` checks the answers again, and a Claude that only
  mends words mends what still breaks the standard. A problem the answer
  sends to the fix team (`fix`) is filed only when its title and problem
  keep the standard (`foundFixProblems`).
- On a card, Claude's plain words that break the standard go under Details;
  the fixed words of the reason stay in view.
