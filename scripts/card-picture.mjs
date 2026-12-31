// The picture on an issue's card: what a person sees today, beside what they see with the fix (docs/card-words.md
// "The picture on a card", docs/decisions/2026-12-31-each-issue-card-has-a-picture.md).
//
// A picture is data, never markup: one sentence and two scenes, each of at most three pieces from the closed list
// below. This file is the one place that says what a picture may hold. The job that draws (card-pictures.mjs), the
// app's Worker that keeps it (apps/web/worker/cardPictures.ts), the ops dashboard that shows it
// (apps/admin/src/sources/ops.ts) and the tests all ask it, so it imports nothing that a Worker does not have. The
// rules for its words are in card-picture-words.mjs. apps/admin/src/pageCardPicture.ts turns a picture into HTML.
import { DISGUISE, EMAIL } from './watch-model.mjs';

/**
 * The pieces of a scene, from left to right. `text`: the most letters in its label (`must`: it needs one). `looks`:
 * the ways it can look other than plain. `mark`: whether a green tick (ok) or a red cross (no) can sit on it.
 * `parts`: the most parts inside it.
 */
export const PIECES = {
  phone: { text: 24, must: true, looks: [], mark: true, parts: 4 },
  computer: { text: 24, must: true, looks: [], mark: true, parts: 4 },
  box: { text: 26, must: true, looks: [], mark: true, parts: 4 },
  person: { text: 24, must: true, looks: [], mark: true, parts: 1 },
  arrow: { text: 22, must: false, looks: ['cut', 'back', 'heavy', 'slow'], mark: false, parts: 0 },
  speech: { text: 60, must: true, looks: [], mark: false, parts: 0 }
};

/** The parts inside a phone, a computer or a box, from top to bottom (a person holds at most one). `full`: how full a bar is, 0 to 100. */
export const PARTS = {
  row: { text: 26, must: true, small: 30, looks: ['bad', 'warn', 'gone', 'focus'], mark: true },
  button: { text: 18, must: true, looks: ['on', 'red'], mark: false },
  note: { text: 34, must: true, looks: ['bad'], mark: false },
  question: { text: 34, must: true, small: 40, looks: [], mark: false },
  code: { text: 8, must: true, looks: [], mark: false },
  sound: { looks: [], mark: false },
  film: { looks: [], mark: false },
  mic: { looks: ['off'], mark: false },
  lines: { looks: ['one'], mark: false },
  bar: { full: true, looks: ['bad', 'warn'], mark: false }
};

/** The most pieces in a scene, letters in one word of a piece, words in the first sentence, and words and sentences in a caption. */
export const PICTURE_LIMITS = { pieces: 3, word: 14, say: 25, caption: 26, sentences: 2, letters: 220 };
/** The longest a picture can be as JSON: far more than one that keeps the limits. */
export const PICTURE_BYTES = 6000;
export const MARKS = ['ok', 'no'];

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const CONTROL = /[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/;

/** Pure: what is wrong with one text: not a text, empty, too long, or with a word too long for its piece. */
function textProblems(at, value, most, { word = 0 } = {}) {
  if (typeof value !== 'string' || !value.trim()) return [`${at}: Missing.`];
  if (CONTROL.test(value)) return [`${at}: Has a line end or a hidden letter. Write one line of plain text.`];
  const out = [];
  if (value.length > most) out.push(`${at}: Has ${value.length} letters. Use ${most} or fewer.`);
  const long = word ? value.split(/[\s/–—-]+/).find((w) => w.length > word) : null;
  if (long) out.push(`${at}: The word "${long}" has ${long.length} letters and does not fit. Use words of at most ${word}.`);
  return out;
}

/** Pure: what is wrong with a piece or a part against its rule: an unknown field, look or mark, or a text that does not fit. */
function thingProblems(at, thing, rule, fields) {
  const extra = Object.keys(thing).find((k) => !fields.includes(k));
  if (extra) return [`${at}: Has the field "${extra}", which a ${thing.kind} does not have.`];
  const out = [];
  if (thing.look !== undefined && !rule.looks.includes(thing.look)) out.push(`${at}.look: ${rule.looks.length ? `Use one of ${rule.looks.join(', ')}, or leave it out.` : `A ${thing.kind} has no look. Leave it out.`}`);
  if (thing.mark !== undefined && !(rule.mark && MARKS.includes(thing.mark))) out.push(`${at}.mark: ${rule.mark ? 'Use ok or no, or leave it out.' : `A ${thing.kind} has no mark. Leave it out.`}`);
  if (rule.text && (rule.must || thing.text !== undefined)) out.push(...textProblems(`${at}.text`, thing.text, rule.text, { word: PICTURE_LIMITS.word }));
  if (rule.small && thing.small !== undefined) out.push(...textProblems(`${at}.small`, thing.small, rule.small, { word: PICTURE_LIMITS.word }));
  if (rule.full && !(Number.isInteger(thing.full) && thing.full >= 0 && thing.full <= 100)) out.push(`${at}.full: Give a whole number from 0 to 100.`);
  return out;
}
const fieldsOf = (rule) => ['kind', ...(rule.text ? ['text'] : []), ...(rule.small ? ['small'] : []), ...(rule.full ? ['full'] : []), ...(rule.looks.length ? ['look'] : []), ...(rule.mark ? ['mark'] : []), ...(rule.parts ? ['parts'] : [])];

/** Pure: what is wrong with one side: its scene and its caption. */
function sideProblems(at, side) {
  if (!isObj(side)) return [`${at}: Missing.`];
  const extra = Object.keys(side).find((k) => k !== 'scene' && k !== 'caption');
  if (extra) return [`${at}: Has the field "${extra}". A side has only a scene and a caption.`];
  const out = textProblems(`${at}.caption`, side.caption, PICTURE_LIMITS.letters);
  const scene = side.scene;
  if (!Array.isArray(scene) || !scene.length || scene.length > PICTURE_LIMITS.pieces) return [...out, `${at}.scene: Give 1 to ${PICTURE_LIMITS.pieces} pieces.`];
  for (const [i, piece] of scene.entries()) {
    const here = `${at}.scene[${i}]`, rule = isObj(piece) && Object.hasOwn(PIECES, piece.kind) ? PIECES[piece.kind] : null;
    if (!rule) { out.push(`${here}.kind: Use one of ${Object.keys(PIECES).join(', ')}.`); continue; }
    if (piece.kind === 'arrow' && (i === 0 || i === scene.length - 1)) out.push(`${here}: An arrow stands between two pieces.`);
    out.push(...thingProblems(here, piece, rule, fieldsOf(rule)));
    if (!rule.parts || piece.parts === undefined) continue;
    if (!Array.isArray(piece.parts) || piece.parts.length > rule.parts) { out.push(`${here}.parts: A ${piece.kind} holds at most ${rule.parts}.`); continue; }
    for (const [j, part] of piece.parts.entries()) {
      const inside = `${here}.parts[${j}]`, partRule = isObj(part) && Object.hasOwn(PARTS, part.kind) ? PARTS[part.kind] : null;
      if (!partRule) out.push(`${inside}.kind: Use one of ${Object.keys(PARTS).join(', ')}.`);
      else out.push(...thingProblems(inside, part, partRule, fieldsOf(partRule)));
    }
  }
  return out;
}

/** Pure: every text of a picture that keeps its shape, each with where it stands and whether it is a full sentence. */
export function pictureTexts(picture) {
  const out = [{ at: 'say', text: picture.say, sentence: true }];
  for (const side of ['now', 'fix']) {
    out.push({ at: `${side}.caption`, text: picture[side].caption, sentence: true });
    for (const [i, piece] of picture[side].scene.entries()) {
      for (const [at, t] of [[`${side}.scene[${i}]`, piece], ...(piece.parts ?? []).map((p, j) => [`${side}.scene[${i}].parts[${j}]`, p])]) {
        if (t.text) out.push({ at: `${at}.text`, text: t.text, sentence: false, ...(t.kind === 'code' ? { code: true } : {}) });
        if (t.small) out.push({ at: `${at}.small`, text: t.small, sentence: false });
      }
    }
  }
  return out;
}

/** What no picture shows, whoever drew it: a link, an address, a phone number, an issue or pull request number, and how the app hides. */
const NEVER = [
  [EMAIL, 'an email address'], [/\bhttps?:|\bwww\.|\b[a-z0-9-]+\.(?:org|com|net|io|dev|app|me)\b/i, 'a link'],
  [/\+?\d[\d ().-]{7,}\d/, 'a phone number'], [/\bLAN-\d+|\bPR\s*#?\d+|\bpull request\b/i, 'an issue or a pull request'], [DISGUISE, 'how the app hides']
];

/**
 * Pure: what is wrong with a picture's shape, each as a line that says what to do. Empty for one the dashboard can
 * draw. The Worker refuses a picture with any, and the dashboard does not show it.
 */
export function shapeProblems(picture) {
  if (!isObj(picture)) return ['The picture is not an object.'];
  const extra = Object.keys(picture).find((k) => !['say', 'now', 'fix'].includes(k));
  if (extra) return [`Has the field "${extra}". A picture has only say, now and fix.`];
  const out = [...textProblems('say', picture.say, PICTURE_LIMITS.letters), ...sideProblems('now', picture.now), ...sideProblems('fix', picture.fix)];
  if (out.length) return out;
  if (new TextEncoder().encode(JSON.stringify(picture)).length > PICTURE_BYTES) return ['The picture is too long.'];
  return pictureTexts(picture).flatMap(({ at, text }) => NEVER.filter(([re]) => re.test(text)).map(([, what]) => `${at}: Shows ${what}. Leave it out.`));
}
