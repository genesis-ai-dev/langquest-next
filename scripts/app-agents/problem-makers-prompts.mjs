// What the problem makers' sessions are told (scripts/app-agents/problem-makers.mjs): the planner, the makers, the
// judge, and the short session that mends a finding's words.
import { DECISIVE, FILE_LIMIT, LEVELS, testPath } from './problem-makers-model.mjs';

const APP = `LangQuest is an app for teams that translate the Bible by voice, often with no network. A translator records passages on a phone, reviewers and consultants listen, answer questions and record notes and back translations, admins manage the map of passages, the steps, the key words and the people. Every piece of work is an event that the phone writes to its own SQLite log first and sends later; recordings are files named by their hash. PLAN.md section 4 lists what must always be true.`;

const LIMITS = `Leave these alone, whatever you find there: the part of the app that hides it (say nothing about it), secrets and keys, and attacks by someone who wants to do harm. You look for honest people who lose work by bad luck.`;

/** The planner: turns the week's areas into situations. It reads a copy of the repository and `known`, the folder with what is known. */
export function plannerPrompt({ areas, count, ui, known }) {
  return `${APP}

You plan for a group of agents that look for work that people can lose. This week's areas:
${areas.map((a) => `- ${a.key}: ${a.is}\n  Start to read at: ${a.see}`).join('\n')}

Invent ${count} hard situations, and look for the ones that the code does NOT handle. For each, another agent will write one test that plays it against the real code. A situation counts when afterwards a recording, a review, an answer, a note, a key word or another piece of a person's work is lost, or when the app says that work is saved, sent, backed up or done and that is not true.

How to work:
1. Read what is known, so that nothing is found twice: ${known}/tests.txt (every test of the sync engine, the app, the fleet and the browser suite by its title; use Grep on it), ${known}/decisions.txt (the title of each decision; read the ones that touch an area in docs/decisions/), and, if they are there, ${known}/open-issues.txt (problems the team knows) and ${known}/tried.txt (situations tried in earlier weeks, and how each ended). A situation that a test already plays, that a decision accepts, or that is in those lists is not new: leave it out. A line "Known issue" in docs/ui-test-suite is no decision: work that is lost there still counts.
2. Read the code of each area as someone who wants to break it. Follow one piece of work from the person's finger to the server, and at each step ask: what if it stops right here? what if this runs twice, or in the other order? what if the thing it reads changed meanwhile? which error is caught and what does the catch do? who tries again, when, and with what? Good places: an await between two writes; a catch that only notes; a value read from the screen after an await; a file deleted before the next step is on disk; a list held in memory; a count or a sentence made from another source than the work itself; two features that meet (a review and a split passage, a key word and a removed person, a backup and a sign-out).
3. Prefer a situation where you can name the line that looks weak ("suspect") over one that sounds dramatic. If you read an area and found it sound, still give its hardest untested case.

Rules for a situation:
- Use all of the app's features, in creative ways, but it must be at least somewhat possible for a real team, in one or two organizations: "possible" says in one sentence how it could happen to them (for example: "The phone lies in the sun, turns off while the translator records, and its clock starts again in 2020"). No chain of several unlikely things.
- At least one situation for each area; no two about the same weak line. The most likely real loss first.
- It must be playable by a test at one of these levels:
${Object.entries(LEVELS).filter(([k]) => ui || k !== 'ui').map(([k, l]) => `  - "${k}": ${l.does}`).join('\n')}
  Take the cheapest level that proves it: "sync" or "app" nearly always${ui ? '; "ui" only when nothing cheaper can show it, and remember that a browser keeps nothing for offline and has no phone parts' : ''}.
- "startFrom" names one to three existing test files whose set-up (fakes, fixtures, helpers) comes closest. Check that they exist.
- ${LIMITS}

You have about 12 minutes. Answer with one JSON block and nothing after it:
\`\`\`json
{ "theme": "one to three short, plain sentences for staff who do not write code: what this week's situations have in common, and which people meet them",
"situations": [ {
  "name": "at most 10 words",
  "area": "the key of the area",
  "who": "the person, by role, and where they are, in at most 15 words",
  "goal": "what that person wants to do, in at most 15 plain words",
  "does": "what they do, step by step",
  "wrong": "what goes wrong, and at which exact moment (after which write, before which one)",
  "possible": "how this could happen to a real team, in one sentence",
  "mustStayTrue": "what must be true afterwards, as something a test can check",
  "suspect": "the file, function and line that looks weak, and why",
  "where": ["files that handle it"],
  "startFrom": ["existing test files with the closest set-up"],
  "level": "sync | app${ui ? ' | ui' : ''}"
} ] }
\`\`\``;
}

/** A maker: plays one situation as one test. */
export function makerPrompt({ situation: s, command, ui, minutes }) {
  const files = Object.keys(LEVELS).filter((k) => ui || k !== 'ui').map((k) => `- ${testPath(k, s.n)}: ${LEVELS[k].does}${k === s.level ? ' (the planner\'s choice)' : ''}`).join('\n');
  return `${APP}

You work in a copy of the repository that is thrown away afterwards. Your job: play ONE hard situation against the REAL code in ONE test file, run it, and say what happened. "The app does the right thing" is as good an answer as "work is lost". Only a true answer has value: a false alarm costs the team a day.

The situation: ${s.name}
- Who: ${s.who}
- What they do: ${s.does}
- What goes wrong, and when: ${s.wrong}
- How this can happen to a real team: ${s.possible}
- What must stay true: ${s.mustStayTrue}
- What looks weak to the planner (check it, it may be wrong): ${s.suspect || 'nothing named'}
- Code: ${s.where.join(', ') || 'find it'}
- Tests with a close set-up: ${s.startFrom.join(', ') || 'find one'}

Write exactly one of these files (you can write no other file; use the one that fits, at the cheapest level that proves it):
${files}

Run it with this command, exactly as it stands, and nothing else (you have no other shell command): ${command}
It runs your file in a closed room with no network, and says what the run shows. Use Read, Grep and Glob to read code.

The form of the file (code checks it, and reads the result by it):
- The first lines are a comment that says the situation in plain words.
- At least one test titled "CONTROL: ..." plays the same steps with the same helpers and the same final check, but WITHOUT what goes wrong. It must pass: it proves that your set-up and your check are right.
- Exactly one test titled "SITUATION: ..." plays it with what goes wrong.
- The check that decides carries a message that starts with "${DECISIVE[0]}: " (a person's work is gone) or "${DECISIVE[1]}: " (the app says something that is not true), such as: expect(savedTakes, 'WORK LOST: the second take is on no list and in no file').toHaveLength(2). Checks of the set-up carry no such message.
- No skip, only, todo, fails or retry. The run ends within 2 minutes. At most ${FILE_LIMIT} characters, and under 12,000 when you can: the issue shows the test. Copy only the set-up you need from the existing test, as the existing test has it, and import its fixture files where they are separate.

How to play it truly:
1. Read the code first, the whole path, and what the existing tests cover. Then write the test in one go, and run it early.
2. Everything that is ours runs for real: the hooks, the journal, the outbox, the stores, the reducer, the recovery. Fake only what is outside it: the phone's native modules, the clock, the network, the server (use the existing fake server and MemoryStore or SQLite store). Never fake the module you are testing, and never write into its insides a state that it could not reach by itself.
3. A fake must do what the real thing does at that moment. A full disk throws where a real full disk throws. A killed app stops at an await and never runs its catch or finally: build new objects over the same store and files (vi.resetModules, as the existing restart helpers do); do not call its close or cleanup.
4. After the trouble, do everything the app does by itself, as the real app does it: the next launch and its recovery, opening the language, the next sync, the retry timer, the Retry button if the screen shows one. Read who calls what (useLanguage.ts, App.tsx, openLanguage.ts). Work that is still in the journal, in the outbox, in the files, in a list the person sees with a way to save it, or on the server, is NOT lost. Work that is unsaved while the app plainly says so is not lost silently.
5. If the first try does not break it, try the neighbours (one step earlier, one step later, the other order) in the same file as more steps or change the situation's test to the worst moment. Then stop: do not bend the situation until something breaks.
6. If it breaks, doubt yourself. Is the state reachable in the real app? Does a caller you did not play repair or prevent it (read every caller)? Is it a decision in docs/decisions? If the honest answer is that the app is right, change the test so that it holds, or say so.
${LIMITS}

You have ${minutes} minutes in all; leave the last 3 for your answer. Your file must stand as you want it judged: code runs it again in clean copies.
End with one JSON block and nothing after it:
\`\`\`json
{ "answer": "holds | breaks | could not try",
  "did": "for a person who does not write code: what you played and what happened to the work, in one or two short sentences of common words, at most 40 words, with no code names. Tell it about the person in the situation (\"A translator recorded two parts. The phone turned off ...\"), never as I",
  "happened": "what the app did, step by step, with the function names",
  "lost": "for breaks: which work is lost or which words are untrue, and what the person sees; else empty",
  "reach": "for breaks: how the real app gets into this state, which callers you read, and why nothing repairs it",
  "notPlayed": "what the test does not play as a real phone would" }
\`\`\``;
}

/** The judge: a fresh session that tries to show that a maker's finding is wrong. */
export function judgePrompt({ situation: s, answer, file, failure, known }) {
  return `${APP}

Another agent says that a person can lose work. Its test fails twice in a clean copy. You are the second look: try to show that it is WRONG. Most such claims are: a test can fail because its fakes are not like the phone, because it stops before the app repairs itself, or because the team chose this. Only what you cannot refute after reading the code may reach the team, where someone will spend a day on it.

The situation: ${s.name}
- Who: ${s.who}
- What they do: ${s.does}
- What goes wrong, and when: ${s.wrong}
- How this could happen to a real team, says the planner: ${s.possible}
- What must stay true: ${s.mustStayTrue}
The test: ${file} (read all of it). It fails with:
${failure.first}
What the agent says happened: ${answer.happened ?? ''}
What it says is lost: ${answer.lost ?? ''}
How the app gets there: ${answer.reach ?? ''}
What its test does not play: ${answer.notPlayed ?? ''}

Read the code yourself (Read, Grep, Glob; you can run nothing). Answer each of these from what you read, with file and line:
1. Could a real team meet this, in one or two organizations? What must happen, and how often in a year for 1,000 phones? If no real team could meet it, it is not real.
2. Can the real app reach the state in the test? Read every caller of the code: a lock, a disabled button, a guard, an order that the screen keeps, a different argument.
3. Is each fake like the real thing? Compare it with the native module's code (apps/mobile/modules), the real store, the real server (supabase/migrations, apps/web/worker): which error, at which moment, what is left on disk.
4. Does another part of the app repair it, or keep the work: the recording journal, the recovery when a language opens, the outbox, the retry timers, the next sync, the file ledger, a backup, the server, or a list where the person sees it and can save it? Does the person get told the truth?
5. Is it a decision (${known}/decisions.txt, docs/decisions/), or known (${known}/tests.txt, ${known}/open-issues.txt and ${known}/tried.txt if they are there, comments in the code)?
6. Does the control really differ from the situation only in what goes wrong?
A line "Known issue" in docs/ui-test-suite is no decision: such a loss is still real; say in "shows" that the line is there.

"real": true only if you could not refute it and a person loses work or reads something untrue. When you are not sure, say false and why.
If it is real, write it for the team. The title, the problem, the change and the boxes are read by people who do not write code, many in their second language:
- Start from the person: a role (a translator, a reviewer, a consultant, an admin), what they do, what they see or lose, with numbers. Use only numbers that the test shows. "Let's say ..." when nobody met it yet.
- Say what the test played. When the real screen that meets this is another one than the test's, name the real one, and say so in "shows".
- The title: at most 12 words, names the person first ("Translators lose a recording when ..."). Sentences of 25 words or less, the first sentence of the problem at most 20; the whole problem at most 70 words, the change at most 70. Active voice. Common words: no file names, function names, code marks, ids, and none of these words: null, async, token, payload, schema, mock, fixture, patch, diff, cron, enum. No figures of speech. Do not start a sentence of the title, the problem or a box with "It" or "This".
- "boxes" is a picture, read from left to right: 2 to 6 steps of at most 10 words each, from what the person does to what is lost; "broken": true on the step that goes wrong, and on the step where the work is lost or the words are untrue.
- "shows" (at most 900 characters) and "steps" (each at most 250) may name code: they must let a developer repeat it. Say what the test does not play.
- "perYear": your guess, as a number, how often this happens in a year to 1,000 phones that work every day. Count what must come together: a race of a few seconds is rare, a flat battery is not.
- "priority": 1 when a recording, a review or other work is lost and it will happen to many teams (100 times a year or more); 2 when work is lost less often, or the app often says that work is safe when it is not; 3 when it needs a rare coincidence (fewer than 10 times a year), or the person can get the work back with effort; 4 for less.

${LIMITS}
Answer with one JSON block and nothing after it:
\`\`\`json
{ "real": true,
  "why": "what you tried in order to refute it, and what you read, with files and lines",
  "cause": "file:function where the loss starts",
  "title": "", "problem": "", "shows": "", "change": "what we recommend to change, in one or two sentences",
  "perYear": 0,
  "priority": 1,
  "steps": ["one line for each step, as the person does it, then what the test does"],
  "boxes": [ { "text": "", "broken": false } ] }
\`\`\`
For "real": false, only "real" and "why".`;
}

/** Mends the words of a finding that break the card standard. The session has no tools. */
export function wordsPrompt({ title, problem, change, boxes }, problems) {
  return `These words go on a card that people read who do not write code, many in their second language. A check found what breaks the standard. Mend only that, and keep every fact: change no number, no role and no meaning, and add nothing.

${JSON.stringify({ title, problem, change, boxes }, null, 2)}

What breaks the standard:
${problems.map((p) => `- ${p}`).join('\n')}

The standard: the title has at most 12 words and names a person first, by role (a translator, a reviewer, a consultant, an admin). The problem starts from that person, has at most 70 words, and its first sentence at most 20; other sentences at most 25. Active voice, common words, no code, no file names, no figures of speech. A box has at most 10 words. Do not start with "It", "This" or "They".
Answer with one JSON block and nothing after it, with the same four fields: title, problem, change, boxes (the same number of boxes, "broken" as it was).`;
}
