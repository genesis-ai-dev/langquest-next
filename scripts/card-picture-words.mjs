// The words of a picture on an issue's card (docs/card-words.md "The picture on a card"): the card's word standard, a
// person in the case, and no number that the card does not say. scripts/card-picture.mjs holds the picture's shape. Only
// the job that draws asks this (card-pictures.mjs), and hands what is wrong back to Claude.
import { PICTURE_LIMITS, pictureTexts, shapeProblems } from './card-picture.mjs';
import { cardWordProblems, peopleProblems, sentencesOf } from './card-words.mjs';

/** The numbers in a text, as they are written, without a comma or a dot at the end: "1,200", "4.2". */
const numbersOf = (text) => String(text).match(/\d+(?:[.,:]\d+)*/g) ?? [];
/** The numbers a card says in words ("two minutes"), so that a picture may write them as a digit. */
const SAID = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
/** One digit that names a thing and counts nothing: "Part 3 lost", "1. Record", or a line that is only "2"; not "Lost 3 parts". */
const LABEL = /^\d(?:$|[.)]\s|\s*·)|^[A-Z][a-z]+ \d\b(?![.,:]\d|\s+(?!waits\b)[a-z]+s\b)/;

/**
 * Pure: what is wrong with a picture's words, once its shape is right: the card's word standard, the person the case
 * starts from, and a number that the card's own words do not say. `words`: the card's words that the picture was drawn from.
 */
export function wordProblems(picture, words) {
  const said = new Set([...numbersOf(words), ...SAID.flatMap((w, n) => (new RegExp(`\\b${w}\\b`, 'i').test(words) ? [String(n)] : []))]);
  const out = [...peopleProblems(picture.say, { letsSay: true }).map((p) => `say: ${p}`)];
  for (const { at, text, sentence, code } of pictureTexts(picture)) {
    // A label is not a sentence: "This phone" may stand on one.
    out.push(...cardWordProblems(text, { max: at === 'say' ? PICTURE_LIMITS.say : PICTURE_LIMITS.caption }).filter((p) => sentence || !p.startsWith('Starts with')).map((p) => `${at}: ${p}`));
    const invented = code || (!sentence && LABEL.test(text) && numbersOf(text).length === 1) ? null : numbersOf(text).find((n) => !said.has(n));
    if (invented) out.push(`${at}: Says ${invented}, which the card does not say. Take only the card's own numbers.`);
    if (at.endsWith('.caption')) {
      const n = sentencesOf(text).length;
      if (n > PICTURE_LIMITS.sentences) out.push(`${at}: Has ${n} sentences. Use ${PICTURE_LIMITS.sentences} or fewer.`);
      if (/\b(?:claude|the fix|this fix|patch|merge[ds]?)\b/i.test(text)) out.push(`${at}: Speaks of the work on the issue. Say what the person sees or has.`);
    }
  }
  if (JSON.stringify(picture.now) === JSON.stringify(picture.fix)) out.push('now and fix are the same. Show what changes for the person.');
  return out;
}

/** Pure: everything wrong with a picture for a card with these words. */
export function pictureProblems(picture, words) {
  const shape = shapeProblems(picture);
  return shape.length ? shape : wordProblems(picture, words);
}
