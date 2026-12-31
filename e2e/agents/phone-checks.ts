// What a machine sees at once on each screen an agent opens: things too small to tap, words that are cut off, and
// words left in English. Strict on purpose: a person reads what comes out, so what is not certain is left out.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CutOff } from '../ui/17-a11y-helpers';
import type { Seen } from './phone-eyes';

export interface Check { kind: 'small-target' | 'cut-off' | 'not-translated'; words: string; detail: string }

/** The least a finger needs, in pt (AGENTS.md); half a point is lost to rounding. */
const LEAST = 48;

export type Catalog = { [key: string]: string | Catalog };
const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'apps', 'mobile', 'src');
const read = (file: string) => JSON.parse(readFileSync(path.join(SRC, file), 'utf8')) as Catalog;
/** The app's words in one of its languages. */
export const catalog = (code: string): Catalog => read(`i18n/${code}.json`);

/** The words of the settings that are closed to agents, in every language the app speaks: the app's own, so they stay true. */
export function closedWords(): string[] {
  const all = readdirSync(path.join(SRC, 'disguise/i18n')).map((f) => Object.values(read(`disguise/i18n/${f}`))[0] as Catalog);
  return [...new Set(all.flatMap((c) => [c['row'], c['title'], c['rowHelp']]).filter((w): w is string => typeof w === 'string' && w !== ''))];
}

/** Every string of a catalog (apps/mobile/src/i18n/<code>.json) by its key. */
export function flat(c: Catalog, at = ''): Record<string, string> {
  return Object.assign({}, ...Object.entries(c).map(([k, v]) => (typeof v === 'string' ? { [at + k]: v } : flat(v, `${at}${k}.`)))) as Record<string, string>;
}

const bare = (s: string) => s.replace(/<\/?[a-z]+>/g, '').replace(/\s+/g, ' ').trim();
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const wordCount = (s: string) => (s.replace(/\{\{.*?\}\}/g, ' ').match(/\p{L}{2,}/gu) ?? []).length;
/** Whether a text is one of these strings, any {{value}} in them matching anything. */
function matcher(strings: readonly string[]): (text: string) => boolean {
  const exact = new Set(strings.filter((v) => !v.includes('{{')));
  const patterns = strings.filter((v) => v.includes('{{')).map((v) => new RegExp(`^${esc(v).replace(/\\\{\\\{.*?\\\}\\\}/g, '.+')}$`, 's'));
  return (text) => exact.has(text) || patterns.some((p) => p.test(text));
}

export interface Words {
  /** Whether a text is one of the app's own strings in this language. */
  own(text: string): boolean;
  /** Whether it is one that is still in English here. */
  english(text: string): boolean;
}

/**
 * The app's words in the language a person uses. English that is left over counts from three words up: a shorter one
 * can be a name the team gave (a check, a role), which nobody translates.
 */
export function appWords(en: Catalog, code: string, here: Catalog): Words {
  const a = flat(en), b = flat(here);
  const own = matcher(Object.values(b).map(bare).filter((v) => !v.includes('{{') || wordCount(v) >= 1));
  if (code === 'en') return { own, english: () => false };
  const left = matcher(Object.entries(a).filter(([k, v]) => b[k] !== v).map(([, v]) => bare(v)).filter((v) => wordCount(v) >= 3));
  return { own, english: (text) => left(text) && !own(text) };
}

const TAPPED = new Set<Seen['kind']>(['button', 'tab', 'link', 'switch', 'checkbox', 'choice']);

/** What is wrong on one screen. `cut` is what e2e/ui/17-a11y-helpers.ts `cutOff` measured there, `touch` a phone, not a mouse. */
export function screenChecks(items: readonly Seen[], cut: readonly CutOff[], words: Words, touch = true): Check[] {
  const out: Check[] = [];
  for (const i of touch ? items : []) {
    // A strip as tall as two fingers is a part of a drawing, as a piece of a recording is, and as wide as what it stands for.
    if (!TAPPED.has(i.kind) || i.inline || i.fullH >= LEAST * 2 || (i.fullW >= LEAST - 0.5 && i.fullH >= LEAST - 0.5)) continue;
    out.push({ kind: 'small-target', words: i.words.join(' · ') || i.label || i.id || '(no name)', detail: `${i.fullW} x ${i.fullH} pt, and a finger needs ${LEAST} x ${LEAST}` });
  }
  // A name or a note that a person wrote may be shortened in a list; the app's own words may not.
  for (const c of cut) {
    if (c.how === 'outside' || c.how === 'offscreen') out.push({ kind: 'cut-off', words: c.text, detail: `${c.by} pt run past ${c.how === 'outside' ? 'their box' : 'the side of the screen'}` });
    else if (words.own(c.text)) out.push({ kind: 'cut-off', words: c.text, detail: 'shortened with "…"' });
  }
  for (const i of items) for (const w of [...i.words, i.hint]) if (w && words.english(w)) out.push({ kind: 'not-translated', words: w, detail: 'still in English' });
  return out;
}
