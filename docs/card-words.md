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
- A card line has 70 words or fewer; a title has 20 or fewer.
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
  standard, and Claude mends them before the look is sent.
- The watch for user issues runs
  `node scripts/card-words.mjs .user-issues/decisions.json` and mends each
  line it prints before it finishes. The issue manager does the same on
  `.user-issues/fix.json`, whose `card` replaces the watch's card.
- On a card, Claude's plain words that break the standard go under Details;
  the fixed words of the reason stay in view.
