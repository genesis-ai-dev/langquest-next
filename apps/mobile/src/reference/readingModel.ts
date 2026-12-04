// The languages a person reads (Me → Languages I read,
// docs/decisions/2026-12-04-each-person-sees-their-languages-first.md): in a
// review, the check's helps and the Bibles in those languages come first, and
// the others wait under Other languages. Nothing is hidden or sent to one
// person only; each phone sorts for the person using it. Pure, so it is tested.
import { sameLanguage } from './languageCodesModel';

/** At most this many languages in the list (the server holds it too). */
export const READING_LIMIT = 20;

/** A code the list keeps: an ISO 639 code or a glottocode, lower case. */
export function readingCode(code: string): string | null {
  const c = code.trim().toLowerCase();
  return /^[a-z0-9-]{2,16}$/.test(c) ? c : null;
}

/** Each code once (a macrolanguage and its usual language count as one), in order. */
export function uniqueCodes(codes: readonly string[]): string[] {
  const out: string[] = [];
  for (const raw of codes) {
    const c = readingCode(raw);
    if (c && !out.some((x) => sameLanguage(x, c))) out.push(c);
  }
  return out;
}

/** The list as kept: `uniqueCodes`, at most READING_LIMIT. */
export function cleanReading(codes: readonly string[]): string[] {
  return uniqueCodes(codes).slice(0, READING_LIMIT);
}

/** The person's languages, or the app's own language when they chose none. */
export function readingOrApp(chosen: readonly string[] | null | undefined, app: string): string[] {
  return chosen && chosen.length ? [...chosen] : [app];
}

/** Add a language to the list, or take it away. */
export function toggleReading(list: readonly string[], code: string): string[] {
  return list.some((x) => sameLanguage(x, code)) ? list.filter((x) => !sameLanguage(x, code)) : cleanReading([...list, code]);
}

/**
 * Items in the person's languages first (`mine`), then the others (`other`),
 * each in its own order. An item that names no language is the person's. When
 * no item is in the person's languages, all of them are `mine`, as before.
 */
export function readsFirst<T>(items: readonly T[], languageOf: (item: T) => string | null | undefined, reads: readonly string[]): { mine: T[]; other: T[] } {
  const isMine = (x: T) => { const l = languageOf(x); return !l || reads.some((r) => sameLanguage(r, l)); };
  const mine = items.filter(isMine);
  if (!items.some((x) => languageOf(x) && isMine(x))) return { mine: [...items], other: [] };
  return { mine, other: items.filter((x) => !isMine(x)) };
}

/**
 * The Bible a reviewer opens on: the one the translator used when the
 * reviewer reads its language, else the first in a language the reviewer
 * reads, else the translator's, else the first.
 */
export function firstToRead<T extends { itemId: string; language: string }>(options: readonly T[], theirs: string | null | undefined, reads: readonly string[]): T | undefined {
  const reads1 = (o: T) => reads.some((r) => sameLanguage(r, o.language));
  const used = options.find((o) => o.itemId === theirs);
  if (used && reads1(used)) return used;
  return options.find(reads1) ?? used ?? options[0];
}
