#!/usr/bin/env node
// The fresh reader of an issue card (docs/card-words.md "A fresh reader reads the face";
// docs/decisions/2026-12-18-a-fresh-reader-checks-each-issue-card.md).
// Plain Node, no packages and no imports but Node's own, so a workflow can copy this file next to its script.
//
// Caleb Koster, 2026-12-18, on the LAN-514 card ("An organization admin who ticks French while the language list
// still fills in can lose the tap."): "the explanation should go through some kind of check to see if the words could
// possibly be misunderstood to mean something other than what it means. E.g., Clicks French where exactly?"
//
// After the issue manager writes its card, a second Claude reads only the face of the card: the first sentence of
// `problem`, `known` and `solution`, which is all of Claude's words the dashboard shows until a person taps Details. That
// reader knows nothing of the issue, the code or the logs. It lists each group of words that a person could read in
// two ways, or that leaves the person asking where, which, who or what. The manager's own session (which knows the
// facts) then writes those sentences again, and the reader reads the new face. scripts/agent-sandbox.mjs `card-reader`
// runs the sessions; this file holds the words and the pure parts, which scripts/cardReader.test.ts tests.

/**
 * The face's lines that come from Claude's card, in the order the dashboard shows them (apps/admin/src/pageFace.ts).
 * The title is not among them: a nightly test's issue keeps the test's name as its title, whatever the card says
 * (scripts/user-issues-fix.mjs), and card-words.mjs checks a title on its own.
 */
export const READ_LINES = [
  ['see', 'What you see', 'problem'],
  ['why', 'Why', 'known'],
  ['fix', 'Fix', 'solution']
];
/** Questions a reader may ask in one read, mends of the manager in one run, and the minutes of each session. */
export const READER_LIMITS = { asked: 6, rounds: 2, readMinutes: 5, mendMinutes: 10, words: 30, question: 30 };

/**
 * The sentences of a text, as the dashboard's face splits them (apps/admin/src/pageFace.ts sentencesOf): a sentence
 * ends at . ! or ? before a space and a capital, a digit or a quote. A dot inside a word (4.2 s) does not end one.
 */
export function sentencesOf(text) {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!t) return [];
  return t.split(/(?<=[A-Za-z0-9)"'”’%][.!?])\s+(?=["'“‘(]?[A-Z0-9])/).map((s) => s.trim()).filter(Boolean);
}
/** The first sentence of a text: what the face shows of it. */
export const firstSaid = (text) => sentencesOf(text)[0] || '';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/** The card of a fix.json, or null when it has none. */
export const cardOf = (fix) => (isObj(fix) && isObj(fix.card) ? fix.card : null);

/** The face of a card, as [{ key, label, text }] with only the lines that have words. */
export function faceOf(card) {
  if (!isObj(card)) return [];
  return READ_LINES.map(([key, label, field]) => ({ key, label, field, text: firstSaid(card[field]) })).filter((l) => l.text);
}

/** The reader's instructions. The reader has no tool and no file: it sees only the face. */
export const READER_SYSTEM = [
  'You read one card of the ops dashboard of LangQuest, as a person who opens it fresh.',
  'LangQuest is an app for Bible translation teams, on phones and on the web. Translators record verses, reviewers and consultants check them, and an organization admin sets up the team and its languages.',
  'The ops dashboard shows the problems that people of the teams, or the nightly tests of the app, hit. Each card says what a person sees, why, and what the fix changes.',
  'You know nothing but the lines of the card. You did not see the problem, the code, the logs or the tests.',
  '',
  'Find each group of words in the card that a reader could understand in a different way from what the writer means, or that leaves the reader with a question that the line must answer. For example:',
  '- An action with no place: "taps Save" or "picks a Bible" with no screen or page named. Ask: on which screen?',
  '- A thing with no name: "the list", "the page", "the button", "the setting" when the card names no such thing. Ask: which list?',
  '- A word with two meanings here: "tap" (a touch, or a water tap), "lose", "drop", "check" (a test, or a tick), "the build", "the update".',
  '- A pronoun or "this" that can point to two things.',
  '- Who: a real person, or a nightly test? An admin of which team? Which app: the phone app or the web app?',
  '- A result that is not said: "the recording can go missing" (from where, and what does the person see?), "does not work" (what happens?).',
  '- The fix: what changes for which person, and where.',
  '',
  'Do not ask for file names, code, proof, numbers or history: the card keeps those under Details. Do not ask about style or length. Ask only what a reader needs to know to see the problem in their mind, without guessing.',
  `Ask at most ${READER_LIMITS.asked} questions, the most important first. When a line is clear, ask nothing about it.`,
  '',
  'Answer with JSON only, with no other words: {"asked":[{"line":"see|why|fix","words":"the exact words of the card","question":"the question a reader asks, at most 30 words"}]}',
  'When the card is clear, answer {"asked":[]}.'
].join('\n');

/** The prompt of one read: the face of the card, line by line. */
export function readerPrompt(face) {
  return ['The card:', '', ...face.map((l) => `${l.key} (${l.label}): ${l.text}`)].join('\n');
}

/** The reader's session arguments: no tool at all, no file, one answer. */
export function readerArgs(face) {
  return ['-p', readerPrompt(face), '--output-format', 'stream-json', '--verbose', '--model', 'opus', '--fallback-model', 'sonnet',
    '--effort', 'medium', '--tools', '', '--permission-mode', 'dontAsk', '--setting-sources', '', '--strict-mcp-config',
    '--no-session-persistence', '--append-system-prompt', READER_SYSTEM];
}

const words = (s) => String(s ?? '').split(/\s+/).filter(Boolean).length;

/**
 * The questions of a reader's answer, checked: only lines of the face, words that are in that line, a short question;
 * at most READER_LIMITS.asked. null when the answer is not the JSON asked for (the read failed).
 */
export function askedOf(answer, face) {
  const t = String(answer ?? '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const start = t.indexOf('{'), end = t.lastIndexOf('}');
  if (start < 0 || end < start) return null;
  let j;
  try { j = JSON.parse(t.slice(start, end + 1)); } catch { return null; }
  if (!isObj(j) || !Array.isArray(j.asked)) return null;
  const byKey = new Map(face.map((l) => [l.key, l]));
  const out = [];
  for (const a of j.asked) {
    if (!isObj(a)) continue;
    const line = byKey.get(String(a.line ?? ''));
    const w = String(a.words ?? '').replace(/\s+/g, ' ').trim();
    const q = String(a.question ?? '').replace(/\s+/g, ' ').trim();
    if (!line || !q || words(q) > READER_LIMITS.question) continue;
    // Words the line does not hold are the reader's own: the question stays, tied to the line.
    const held = w && words(w) <= READER_LIMITS.words && line.text.toLowerCase().includes(w.toLowerCase()) ? w : '';
    out.push({ line: line.key, field: line.field, words: held, question: q });
    if (out.length >= READER_LIMITS.asked) break;
  }
  return out;
}

/**
 * What the manager's own session is told, resumed, when the reader asked questions. The manager knows the facts, so
 * it writes the words again; it changes nothing but the card's words.
 */
export function mendPrompt(asked, { file = '.user-issues/fix.json', tool = 'node /srv/agent/tools/card-words.mjs' } = {}) {
  const lines = asked.map((a, i) => `${i + 1}. In \`card.${a.field}\`${a.words ? `, the words "${a.words}"` : ''}: ${a.question}`);
  return [
    'A second Claude read the face of your card as a person who opens the ops dashboard fresh: only the first sentence of `problem`, `known` and `solution`. It knows nothing of the issue. It asked these questions:',
    '',
    ...lines,
    '',
    `Write those words again in ${file}, so that the face answers each question and a reader cannot understand it in another way. Name the screen, the page or the control as the app shows it (its title on the screen), say which list or thing, say who did it (a person of a team, or a nightly test of the app) and in which app (the phone app or the web app), and say what the person sees. Use only facts you found. When a question asks for a fact you do not know, read the code to find it; never guess.`,
    'Keep each first sentence at most 20 words, and keep its whole point in it: the dashboard shows only the first sentence until a person taps Details. Change nothing else in the file: not the verdict, not the change, not the proof.',
    `Then run \`${tool} ${file}\` and mend each line it prints, until it prints none.`
  ].join('\n');
}

/** One line for the public log: counts only, never the words of the card or of the questions. */
export function readSaid(round, asked) {
  if (asked == null) return `the card reader, read ${round}: no answer it could read`;
  const by = {};
  for (const a of asked) by[a.line] = (by[a.line] ?? 0) + 1;
  const parts = Object.entries(by).map(([k, n]) => `${k} ${n}`).join(', ');
  return `the card reader, read ${round}: ${asked.length} question${asked.length === 1 ? '' : 's'}${parts ? ` (${parts})` : ''}`;
}
