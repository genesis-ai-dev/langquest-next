/**
 * What the name of a sound file says: its language, passage, version and
 * part. By a rule's pattern when there is one, else by itself, in the ways
 * teams name files: "Luke 8_4-15 take 2.mp3", "LUK/08/v04a.wav",
 * "Zulu/Luke 8/3.m4a", "B03___08_Luke_______ZULABC.mp3".
 */
import { latinDigits } from '@langquest-next/core';
import { bare, type BookNames } from '../passages';

export interface NameSays {
  /** The word a pattern has as the language. */
  language?: string;
  /** The passage: "LUK 8:4-15"; `whole` when it names only a chapter. */
  ref?: string;
  whole?: boolean;
  version?: number;
  part?: number;
}

/** "Older" and "final" say an order without a number: before every numbered version, and after every one. */
export const OLDEST = 0, NEWEST = 9999;

const VERSION = /(?<![\p{L}\p{M}])(?:take|tk|version|vers|ver|v|rev|revision|revisión|draft|toma|prise|versión|versão|versao|versi|toleo)[\s._-]*(\d{1,3})(?!\d)/iu;
const COPY = /\((\d{1,2})\)\s*$/;
const PART = /(?<![\p{L}\p{M}])(?:part|pt|parte|partie|bagian|sehemu|p)[\s._-]*(\d{1,3}|[a-h])(?![\p{L}\p{N}])/iu;
const OLD = /(?<![\p{L}\p{M}])(?:old|older|previous|superseded|viejo|viejas|antiguo|antiguos|ancien|anciens|antigo|antigos|lama|zamani)(?![\p{L}\p{M}])/iu;
const LAST = /(?<![\p{L}\p{M}])(?:final|finals|newest|latest|corrected|revised|definitivo|corregido|corrigé|corrigido|définitif)(?![\p{L}\p{M}])/iu;

const partOf = (s: string) => (/^\d+$/.test(s) ? Number(s) : s.toLowerCase().charCodeAt(0) - 96);
export const withoutEnding = (path: string) => path.replace(/\.[\p{L}\p{N}]{1,5}$/u, '');

/** The version and part that what is left of a name says, once its passage is taken out. */
function orderOf(rest: string, folders: string, letters = true): Pick<NameSays, 'version' | 'part'> {
  const v = VERSION.exec(rest) ?? VERSION.exec(folders), copy = COPY.exec(rest);
  const version = v ? Number(v[1]) : OLD.test(rest) || OLD.test(folders) ? OLDEST : LAST.test(rest) || LAST.test(folders) ? NEWEST : copy ? Number(copy[1]) + 1 : undefined;
  const left = rest.replace(VERSION, ' ').replace(COPY, ' ');
  const p = PART.exec(left) ?? (letters ? /^[\s._-]*(\d{1,3}|[a-h])(?![\p{L}\p{N}])/iu : /^[\s._-]*(\d{1,3})(?![\p{L}\p{N}])/u).exec(left);
  return { ...(version !== undefined ? { version } : {}), ...(p ? { part: partOf(p[1]!) } : {}) };
}

/** The Digital Bible Platform's names: "B03___08_Luke________ZULABC". */
const DBP = /^[AB]\d{2}_+(\d{1,3})_+(\p{L}[\p{L}\p{N}]*|\d\p{L}[\p{L}\p{N}]*)_/u;

/** What a name says by itself: read from the file's own name, else with the folders it is in. */
export function readName(path: string, names: BookNames): NameSays {
  const full = latinDigits(withoutEnding(path));
  const cut = full.lastIndexOf('/');
  const stem = full.slice(cut + 1), folders = cut < 0 ? '' : full.slice(0, cut);
  const dbp = DBP.exec(stem);
  if (dbp) { const hit = names.find(`${dbp[2]} ${dbp[1]}`); if (hit) return { ref: hit.ref, whole: hit.whole }; }
  // "LUK/08/v04a": the folders say the start of what the file goes on with, so the nearest folders are tried first.
  const steps = folders ? folders.split('/') : [];
  let chapter: NameSays | null = null;
  for (let n = 0; n <= Math.min(3, steps.length); n++) {
    const text = [...steps.slice(steps.length - n), stem].join(' ');
    // "4-15_2" is verses 4 to 15 and a second file, not a passage that ends at 15:2, unless that is all it can be.
    const hit = names.find(text.replace(/([-–]\d{1,3})_(?=\d)/g, '$1 ')) ?? names.find(text);
    if (!hit) continue;
    const letter = /\d([a-h])$/i.exec(text.slice(0, hit.end))?.[1];
    // A passage that a folder alone says leaves the file's whole name to say the part.
    const own = Math.max(hit.end, text.length - stem.length);
    const says: NameSays = { ref: hit.ref, whole: hit.whole, ...orderOf(text.slice(own), steps.join('/')), ...(letter ? { part: partOf(letter) } : {}) };
    if (!hit.whole) return says;
    // "Luke 8" in the name and nothing nearer: a folder more can only repeat it.
    chapter ??= says;
    if (n === 0) break;
  }
  return chapter ?? orderOf(stem, folders, false);
}

type Field = 'language' | 'passage' | 'book' | 'chapter' | 'verse' | 'toVerse' | 'version' | 'part';
const FIELD: Record<Field, string> = {
  language: '([^/]+?)', passage: '([^/]+?)', book: '([^/]+?)', chapter: '(\\d{1,3})', verse: '(\\d{1,3})', toVerse: '(\\d{1,3})', version: '(\\d{1,4})', part: '(\\d{1,4}|[a-h])'
};
const patterns = new Map<string, { re: RegExp; fields: Field[] } | null>();

function patternOf(name: string): { re: RegExp; fields: Field[] } | null {
  if (patterns.has(name)) return patterns.get(name)!;
  if (patterns.size > 500) patterns.clear();
  const fields: Field[] = [];
  let ok = true;
  const source = name.split(/(\{[^}]*\}|\*+)/).map((s) => {
    if (/^\*+$/.test(s)) return '.*?';
    if (!/^\{.*\}$/.test(s)) return s.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
    const f = s.slice(1, -1) as Field;
    if (!(f in FIELD) || fields.includes(f)) { ok = false; return ''; }
    fields.push(f);
    return FIELD[f];
  }).join('');
  const made = ok && fields.length ? { re: new RegExp(`^${source}$`, 'iu'), fields } : null;
  patterns.set(name, made);
  return made;
}

/** Is this a pattern `readByPattern` can use? */
export const isPattern = (name: string): boolean => patternOf(name) !== null;

/** What a name says by a rule's pattern; null when the pattern does not fit it. */
export function readByPattern(name: string, path: string, names: BookNames): NameSays | null {
  const p = patternOf(name);
  const m = p?.re.exec(latinDigits(withoutEnding(path)));
  if (!p || !m) return null;
  const got: Partial<Record<Field, string>> = {};
  p.fields.forEach((f, i) => { got[f] = m[i + 1]!; });
  const verses = got.verse ? `:${got.verse}${got.toVerse && got.toVerse !== got.verse ? `-${got.toVerse}` : ''}` : '';
  const hit = got.passage ? names.find(got.passage) : got.book && got.chapter ? names.find(`${got.book} ${got.chapter}${verses}`) : null;
  return {
    ...(got.language ? { language: got.language } : {}), ...(hit ? { ref: hit.ref, whole: hit.whole } : got.passage ? { ref: got.passage } : {}),
    ...(got.version ? { version: Number(got.version) } : {}), ...(got.part ? { part: partOf(got.part) } : {})
  };
}

/** The language a path names: the longest of these names that stands in it as whole words. */
export function languageIn(path: string, known: readonly { word: string; id: string }[]): string | null {
  const tokens = withoutEnding(path).split(/[^\p{L}\p{M}\p{N}]+/u).map(bare).filter(Boolean);
  let best: { id: string; length: number } | null = null;
  for (const { word, id } of known) {
    const w = bare(word);
    if (w.length < 2 || (best && w.length <= best.length)) continue;
    for (let i = 0; i < tokens.length; i++) {
      let joined = '';
      for (let j = i; j < tokens.length && joined.length < w.length; j++) joined += tokens[j]!;
      if (joined === w) { best = { id, length: w.length }; break; }
    }
  }
  return best?.id ?? null;
}
