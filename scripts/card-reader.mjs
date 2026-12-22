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
// two ways, or that leaves the person asking where, which, who or what. A short writer session then writes those
// sentences again from the whole card (the facts the manager wrote under Details), and the reader reads the new face.
// scripts/agent-sandbox.mjs `card-reader` runs the sessions; this file holds the words and the pure parts, which
// scripts/cardReader.test.ts tests.
//
// Caleb Koster, 2026-12-21 (yes to "Rewrite in a short new session"): the manager's own session, resumed to write
// the words again, read its whole long session each time: 10 to 27 million tokens a try, 498 million in four days,
// 45% of the Claude plan. The writer has no tool and sees only the card, so a try costs a few thousand tokens.

/**
 * The face's lines that come from Claude's card, in the order the dashboard shows them (apps/admin/src/pageFace.ts).
 * The title is among them since 2026-12-21 (Caleb Koster, on LAN-295's title "Three tutorial films stopped updating, so
 * the nightly filming fails each night": "Is it saying that this is the reason why all of the nightly films are
 * failing each night, or one in particular?"). A nightly test's issue keeps the test's name as its title, whatever
 * the card says (scripts/user-issues-fix.mjs), so the reader skips a title that starts with "Nightly" (nightlyTitle).
 */
export const READ_LINES = [
  ['title', 'Title', 'title'],
  ['see', 'What you see', 'problem'],
  ['why', 'Why', 'known'],
  ['fix', 'Fix', 'solution']
];
/** Questions a reader may ask in one read, the writer's tries in one run, and the minutes of each session. */
export const READER_LIMITS = { asked: 6, rounds: 2, readMinutes: 5, mendMinutes: 5, words: 30, question: 30, first: 20, said: 90, title: 12 };
/** The card's fields the writer reads as its facts: the face and what the dashboard keeps under Details. */
export const FACT_FIELDS = ['title', 'context', 'problem', 'known', 'also', 'solution', 'proven', 'notProven', 'causeProof'];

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

/** Whether a card's title is a nightly test's name, which the issue keeps whatever the card says. */
export const nightlyTitle = (title) => /^nightly\b/i.test(String(title ?? '').trim());

/** The card of a fix.json, or null when it has none. */
export const cardOf = (fix) => (isObj(fix) && isObj(fix.card) ? fix.card : null);

/** The face of a card, as [{ key, label, text }] with only the lines that have words. */
export function faceOf(card) {
  if (!isObj(card)) return [];
  return READ_LINES.map(([key, label, field]) => ({ key, label, field, text: key === 'title' ? String(card.title ?? '').replace(/\s+/g, ' ').trim() : firstSaid(card[field]) }))
    .filter((l) => l.text && !(l.key === 'title' && nightlyTitle(l.text)));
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
  '- The link: the why line says what changed, but not how that change made the problem. Ask: how does the change cause what the person sees?',
  '- How much: "the upload fails", "the sync breaks". All of it, or a part? Which ones, of how many?',
  '- A name that the card did not teach: "the watch", "the projection pass". Ask: what is it, and what does it do?',
  '- Lines that do not join: the fix helps a person whom the see line does not name, or ends a problem that the see line does not say.',
  '',
  'First, say the card back in your own words, as you would tell a friend, in at most 3 sentences: what changed, what that change did, who sees what now and how much, and what the fix changes for that person. A part that you cannot say from the card is a question.',
  '',
  'Do not ask for file names, code, proof or history: the card keeps those under Details. Do not ask about style or length. Ask only what a reader needs to know to see the problem in their mind, without guessing.',
  `Ask at most ${READER_LIMITS.asked} questions, the most important first. When a line is clear, ask nothing about it.`,
  '',
  'Answer with JSON only, with no other words: {"said":"the card in your own words, at most 3 sentences","asked":[{"line":"title|see|why|fix","words":"the exact words of the card","question":"the question a reader asks, at most 30 words"}]}',
  'When the card is clear, answer with your words in "said" and "asked":[].'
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
 * The reader's card in its own words (teach-back: a person who has seen none of the work says the idea back, and the
 * writer compares that with the facts; Caleb Koster, 2026-12-21, on LAN-295, docs/card-words.md "A new reader follows
 * the chain"). At most READER_LIMITS.said words; '' when the answer has none or is not the JSON asked for.
 */
export function saidBackOf(answer) {
  const t = String(answer ?? '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const start = t.indexOf('{'), end = t.lastIndexOf('}');
  if (start < 0 || end < start) return '';
  let j;
  try { j = JSON.parse(t.slice(start, end + 1)); } catch { return ''; }
  const said = isObj(j) && typeof j.said === 'string' ? j.said.replace(/\s+/g, ' ').trim() : '';
  return said && words(said) <= READER_LIMITS.said ? said : '';
}

/** The writer's instructions. The writer has no tool and no file: it sees only the card and the reader's questions. */
export const WRITER_SYSTEM = [
  'You write again the first sentences of one card of the ops dashboard of LangQuest, an app for Bible translation teams, on phones and on the web.',
  'The dashboard shows only the first sentence of three lines until a person taps Details: see (what a person sees), why (the cause) and fix (what the fix changes). A second reader read those sentences fresh and asked questions about them.',
  'You get the whole card: its lines in full and its Details. They hold the facts that the writer of the card found. Use only those facts. Never guess, and never add a fact the card does not hold.',
  '',
  'For each line that a question is about, write its first sentence again so that it answers the question: name the screen, the page or the control as the app shows it, say which list or thing, say who (a person of a team, or a nightly test of the app) and in which app (the phone app or the web app), and say what the person sees.',
  'The reader also said the card back in its own words. Compare those words with the facts of the card. Where they differ (who, how much, which ones, what caused what), write that line again so that no reader can take it that way. When the reader\'s words match the facts and the reader asked nothing, change nothing.',
  'The three lines are one chain: see says who sees what, and how much; why says what changed and what that change did, joined by "so" or "because"; fix says what changes for the same person that see names. Teach a name before you use it. Use literal words, no figures of speech. Say a result in the past tense.',
  `Each sentence has 4 to ${READER_LIMITS.first} words, one sentence, in plain words: no code, no file names. A title has 4 to ${READER_LIMITS.title} words and no full stop. When the card does not hold the fact a question asks for, leave that line out.`,
  '',
  'Answer with JSON only, with no other words: {"lines":[{"line":"title|see|why|fix","said":"the new first sentence, or the new title"}]}',
  'When you can answer no question from the card, answer {"lines":[]}.'
].join('\n');

/** The prompt of one try: the whole card as facts, the face as it is, the reader's own words and its questions. */
export function writerPrompt(card, face, asked, said = '') {
  const facts = FACT_FIELDS.map((f) => [f, String(card?.[f] ?? '').replace(/\s+/g, ' ').trim()]).filter(([, t]) => t);
  return [
    'The whole card:', '', ...facts.map(([f, t]) => `${f}: ${t}`), '',
    'The face as the dashboard shows it:', '', ...face.map((l) => `${l.key} (${l.label}): ${l.text}`), '',
    ...(said ? ['The reader said the card back as:', '', said, ''] : []),
    'The reader asked:', '', ...(asked.length ? asked.map((a, i) => `${i + 1}. ${a.line}${a.words ? `, the words "${a.words}"` : ''}: ${a.question}`) : ['Nothing.'])
  ].join('\n');
}

/** The writer's session arguments: no tool at all, no file, one answer. */
export function writerArgs(card, face, asked, said = '') {
  return ['-p', writerPrompt(card, face, asked, said), '--output-format', 'stream-json', '--verbose', '--model', 'opus', '--fallback-model', 'sonnet',
    '--effort', 'medium', '--tools', '', '--permission-mode', 'dontAsk', '--setting-sources', '', '--strict-mcp-config',
    '--no-session-persistence', '--append-system-prompt', WRITER_SYSTEM];
}

/**
 * The new first sentences of a writer's answer, checked: only lines of the face, one sentence each, 4 to
 * READER_LIMITS.first words. {} when there are none; null when the answer is not the JSON asked for.
 */
export function writtenOf(answer, face) {
  const t = String(answer ?? '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const start = t.indexOf('{'), end = t.lastIndexOf('}');
  if (start < 0 || end < start) return null;
  let j;
  try { j = JSON.parse(t.slice(start, end + 1)); } catch { return null; }
  if (!isObj(j) || !Array.isArray(j.lines)) return null;
  const byKey = new Map(face.map((l) => [l.key, l]));
  const out = {};
  for (const l of j.lines) {
    if (!isObj(l)) continue;
    const line = byKey.get(String(l.line ?? ''));
    const said = String(l.said ?? '').replace(/\s+/g, ' ').trim();
    if (line?.key === 'title') {
      // A title: one line of 4 to READER_LIMITS.title words, with no full stop at its end.
      const title = said.replace(/[.!]+$/, '').trim();
      const n = words(title);
      if (title && sentencesOf(title).length === 1 && n >= 4 && n <= READER_LIMITS.title) out.title = title;
      continue;
    }
    if (!line || !said || sentencesOf(said).length !== 1 || !/[.!?]["'”’)]?$/.test(said)) continue;
    const n = words(said);
    if (n < 4 || n > READER_LIMITS.first) continue;
    out[line.field] = said;
  }
  return out;
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A text with its first sentence (as the face shows it) put in place of the old one; the rest stays as it was. */
export function withFirstSaid(text, said) {
  const t = String(text ?? '');
  const first = firstSaid(t);
  if (!first) return said;
  const m = new RegExp(first.split(' ').map(escapeRe).join('\\s+')).exec(t);
  return m ? `${t.slice(0, m.index)}${said}${t.slice(m.index + m[0].length)}` : t;
}

/** The fix.json with each written first sentence in its card; nothing else changes. */
export function mendedFix(fix, written) {
  const card = cardOf(fix);
  if (!card || !written) return fix;
  const next = { ...card };
  for (const [field, said] of Object.entries(written)) {
    if (field === 'title') { if (!nightlyTitle(card.title)) next.title = said; continue; }
    if (READ_LINES.some(([, , f]) => f === field)) next[field] = withFirstSaid(card[field], said);
  }
  return { ...fix, card: next };
}

/** One line for the public log: counts only, never the words of the card or of the questions. */
export function readSaid(round, asked) {
  if (asked == null) return `the card reader, read ${round}: no answer it could read`;
  const by = {};
  for (const a of asked) by[a.line] = (by[a.line] ?? 0) + 1;
  const parts = Object.entries(by).map(([k, n]) => `${k} ${n}`).join(', ');
  return `the card reader, read ${round}: ${asked.length} question${asked.length === 1 ? '' : 's'}${parts ? ` (${parts})` : ''}`;
}
