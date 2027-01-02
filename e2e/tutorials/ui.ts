// The app's own words in the language a film is made in (TUTORIAL_LANGUAGE,
// English when not set), from its catalogs, so a script finds what is on the
// screen in any of the app's languages.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from 'playwright';
import { appWords, type Catalog } from './words';

export const FILM_LANGUAGE = process.env['TUTORIAL_LANGUAGE'] ?? 'en';

const catalogs = { film: appWords(FILM_LANGUAGE), en: FILM_LANGUAGE === 'en' ? null : appWords('en') };

function lookUp(catalog: Catalog, key: string): string | undefined {
  let at: string | Catalog | undefined = catalog;
  for (const part of key.split('.')) at = typeof at === 'object' ? at[part] : undefined;
  return typeof at === 'string' ? at : undefined;
}

/** The line as the app has it, falling back to English as the app does. */
function template(key: string): string {
  const line = lookUp(catalogs.film, key) ?? (catalogs.en ? lookUp(catalogs.en, key) : undefined);
  if (line === undefined) throw new Error(`No catalog line ${key}`);
  return line;
}

/** The words exactly, with these values put in. */
export function uiText(key: string, values: Record<string, string> = {}): string {
  return template(key).replace(/\{\{\s*(\w+)[^}]*\}\}/g, (_, name: string) => values[name] ?? '');
}

/**
 * The whole line, with these values put in and anything in the other places. Portuguese joins "a" with the article of
 * the app's own words after it ("Pedir à equipe Peer check", apps/mobile/src/i18n/ownWords.ts), so "a" before a place
 * that takes anything is also "à".
 */
export function uiPattern(key: string, values: Record<string, string> = {}): RegExp {
  const parts = template(key).split(/(\{\{\s*\w+[^}]*\}\})/);
  const nameOf = (p: string | undefined) => /^\{\{\s*(\w+)/.exec(p ?? '')?.[1];
  const source = parts.map((p, i) => {
    const name = nameOf(p);
    const literal = name === undefined ? p : values[name];
    if (literal === undefined) return '.+?';
    const words = literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const next = nameOf(parts[i + 1]);
    return FILM_LANGUAGE === 'pt' && next !== undefined && values[next] === undefined ? words.replace(/(^|\s)a $/, '$1[aà] ') : words;
  }).join('');
  return new RegExp(`^${source}$`);
}

/** A line that counts, in any of its language's forms (one has a number in English and none in Arabic), wherever it stands in what the screen says. */
export function uiCounted(key: string): RegExp {
  const forms = ['zero', 'one', 'two', 'few', 'many', 'other'].filter((f) => lookUp(catalogs.film, `${key}_${f}`) !== undefined);
  if (!forms.length) throw new Error(`No catalog line ${key}_other`);
  return asIs(new RegExp(forms.map((f) => uiPattern(`${key}_${f}`).source.slice(1, -1)).join('|')));
}

// ---- a script's English, found in the film's language --------------------------------
//
// The scripts find things by the English the app shows ('Save', /^Peer check, /).
// In another language each of those is looked up in the catalogs and swapped
// for what the app shows there: words the app has as they are, a line with
// values in it ("Play Version 1") by the line it comes from with its values
// swapped too, and a pattern by every line it fits. What is not the app's
// words (people's and languages' names, Bible text) stays as written; asIs()
// keeps app words as written where the screen shows them so ("English" as a
// language from the library, not the app's name for it).

type Line = { key: string; en: string; film: string; pattern: RegExp; names: string[]; literal: number };
const flatten = (c: Catalog, prefix = '', into: [string, string][] = []): [string, string][] => {
  for (const [k, v] of Object.entries(c)) typeof v === 'string' ? into.push([prefix + k, v]) : flatten(v, `${prefix}${k}.`, into);
  return into;
};
export const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const untagged = (s: string) => s.replace(/<\/?\w+\s*\/?>/g, '');
const PLACE = /(\{\{[^}]*\}\})/;
const placeName = (p: string) => /^\{\{\s*(\w+)/.exec(p)?.[1];
let appLines: Line[] | undefined;
let filmLines: Map<string, string> | undefined;
/** The film catalog's own lines, with the plural forms English has no line for ("_few" in Arabic). */
const filmLine = (key: string) => (filmLines ??= new Map(flatten(catalogs.film))).get(key);

// The code each of the app's languages has in library/labels (CONTENT_CODES in apps/mobile/src/reference/languages.ts).
const LABELS_CODE: Record<string, string> = {
  es: 'spa', pt: 'por', fr: 'fra', ar: 'arb', sw: 'swa', ha: 'hau', am: 'amh', hi: 'hin', bn: 'ben', ne: 'npi', id: 'ind', 'zh-Hans': 'cmn', th: 'tha', my: 'mya', tl: 'tgl'
};
/**
 * What LangQuest's library items are called in the film's language (decision 195), as lines
 * keyed `library.<English>`: the screen shows "Circuit biblique standard" for Standard Bible
 * Flow. A numbering shows its name before " · " ("Like most English Bibles"), so that is a line too.
 */
function libraryLines(): [string, string][] {
  const code = LABELS_CODE[FILM_LANGUAGE];
  if (!code) return [];
  const file = JSON.parse(readFileSync(path.join('library', 'labels', `${code}.json`), 'utf8')) as { names: Record<string, string>; descriptions: Record<string, string> };
  return Object.entries({ ...file.names, ...file.descriptions }).flatMap(([en, theirs]) => {
    const [short, shortTheirs] = [en.split(' · ')[0]!, theirs.split(' · ')[0]!];
    return [[en, theirs], ...(short !== en ? [[short, shortTheirs]] : [])] as [string, string][];
  });
}

function lines(): Line[] {
  if (appLines) return appLines;
  const film = (filmLines ??= new Map(flatten(catalogs.film)));
  const library = libraryLines();
  for (const [en, theirs] of library) film.set(`library.${en}`, theirs);
  appLines = [...flatten(catalogs.en ?? catalogs.film), ...library.map(([en]): [string, string] => [`library.${en}`, en])].flatMap(([key, en]) => {
    const words = untagged(en).trim();
    const theirs = film.get(key);
    if (!words || theirs === undefined) return [];
    const names: string[] = [];
    const source = words.split(PLACE).map((p) => { const n = placeName(p); if (n) { names.push(n); return '(.+?)'; } return escape(p); }).join('');
    return [{ key, en: words, film: untagged(theirs).trim(), pattern: new RegExp(`^${source}$`, 's'), names, literal: words.replace(/\{\{[^}]*\}\}/g, '').trim().length }];
  });
  return appLines;
}
const DIGIT = '[0-9\\u0660-\\u0669\\u06F0-\\u06F9\\u0966-\\u096F\\u09E6-\\u09EF\\u1040-\\u1049\\u0E50-\\u0E59]';
/**
 * A pattern as the screen may show it. Digits as any script's: `\\d`, inside a set too, where a
 * comma ("[\\d,]") is any language's mark between thousands, and a digit written out ("0:\\d\\d"
 * is "০:১৪" in Bengali). A no-break space (French "Aide\u00a0: …", "«\u202fJean 3\u202f»") as any
 * space, as names on the screen have plain ones. Escapes ("\\u0660") and counts ("{2}") stay.
 */
const asShown = (source: string) => source.replace(/\\u[0-9a-fA-F]{4}|\\x[0-9a-fA-F]{2}|\\d|\\.|\[(?:[^\]\\]|\\.)*\]|\{\d+(?:,\d*)?\}|\d|[\u00a0\u202f]/g, (m) =>
  (m === '\\d' ? DIGIT : /^\d$/.test(m) ? DIGIT_OF(m) : /^[\u00a0\u202f]$/.test(m) ? '[\\s\\u00a0\\u202f]' : m.startsWith('\\') || m.startsWith('{') ? m
    : m.replace(/\\d/g, DIGIT.slice(1, -1) + (m.includes(',') ? '.\\s\\u00a0\\u202f\\u066c' : ''))));
// Where each script's digits start: Arabic, Persian, Devanagari, Bengali, Myanmar, Thai.
const ZEROS = [0x660, 0x6f0, 0x966, 0x9e6, 0x1040, 0xe50];
const DIGIT_OF = (d: string) => `[${d}${ZEROS.map((z) => `\\u${(z + Number(d)).toString(16).padStart(4, '0')}`).join('')}]`;
const keptAsIs = new WeakSet<RegExp>();
const made = new WeakSet<RegExp>();

/** A pattern's source without its anchors, to go inside another: every ^ and $ outside [...] is one here. */
function unanchored(source: string): string {
  let out = '';
  let inClass = false;
  for (let i = 0; i < source.length; i++) {
    const c = source[i]!;
    if (c === '\\') { out += c + (source[i + 1] ?? ''); i++; continue; }
    if (inClass) { if (c === ']') inClass = false; out += c; continue; }
    if (c === '[') { inClass = true; out += c; continue; }
    if (c !== '^' && c !== '$') out += c;
  }
  return out;
}

/** Words the screen shows as written in every language (a string exactly, or a pattern). */
export function asIs(words: string | RegExp): RegExp {
  const r = typeof words === 'string' ? new RegExp(`^${escape(words)}$`) : new RegExp(words.source, words.flags);
  keptAsIs.add(r);
  return r;
}

/** The words of each pattern `oneOf` made, so a value can be spelled another way. */
const choicesOf = new WeakMap<RegExp, string[]>();
const lowerFirst = (s: string) => s.charAt(0).toLocaleLowerCase(FILM_LANGUAGE) + s.slice(1);

/**
 * A value as the film language has it, or as written: a name from the library can be either. The film
 * language's words also with a small first letter: inside a sentence, French, Spanish and Portuguese
 * write a language's name so ("Bibles et guides en anglais", apps/mobile/src/i18n/ownWords.ts), where
 * the catalog has "Anglais" (films of 2026-12-11 on, LAN-295).
 */
function eitherOf(found: string | RegExp, english: string): string | RegExp {
  if (found === english) return english;
  const words = typeof found === 'string' ? [found] : choicesOf.get(found);
  const theirs = words ? [...new Set(words.flatMap((w) => [w, lowerFirst(w)]))].map(escape).join('|') : unanchored((found as RegExp).source);
  const r = new RegExp(`^(?:${theirs}|${escape(english)})$`);
  made.add(r);
  return r;
}

/** One of several, exactly. */
function oneOf(choices: string[]): string | RegExp {
  const unique = [...new Set(choices)];
  if (unique.length === 1) return unique[0]!;
  const r = new RegExp(`^(?:${unique.map(escape).join('|')})$`);
  made.add(r);
  choicesOf.set(r, unique);
  return r;
}

/** A line of the film's catalog as a pattern, with these values in their places and anything in the others. */
function filmPattern(line: Line, values: Record<string, string | RegExp>): string {
  let film = line.film;
  // A count's line in the film's language has the forms that language needs.
  const plural = /_(zero|one|two|few|many|other)$/.exec(line.key);
  if (plural && typeof values['count'] === 'string' && /^\d+$/.test(values['count'])) {
    const form = new Intl.PluralRules(FILM_LANGUAGE).select(Number(values['count']));
    const base = line.key.slice(0, -plural[0].length);
    film = untagged(filmLine(`${base}_${form}`)?.trim() ?? film);
  }
  return film.split(PLACE).map((p) => {
    const n = placeName(p);
    if (!n) return escape(p);
    const v = values[n];
    if (v === undefined) return '.+?';
    // A number is written in the film language's digits, perhaps grouped ("1.234").
    if (typeof v === 'string' && /^\d[\d.,]*$/.test(v)) return [...v.replace(/[.,]/g, '')].map((d) => `${DIGIT_OF(d)}[.,\\s\u00a0\u202f\u066c\u200e\u200f\u061c]?`).join('');
    return typeof v === 'string' ? escape(v) : `(?:${unanchored(v.source)})`;
  }).join('');
}

function inUiText(english: string, depth: number): string | RegExp {
  const words = english.trim();
  const same = lines().filter((l) => !l.names.length && l.en === words);
  if (same.length) return oneOf(same.map((l) => l.film));
  if (depth > 1) return english;
  if (words.includes(' · ')) return piecewise(words);
  // Pieces joined by a comma ("Parts 1–4, 4 parts"), when the app has every piece.
  if (words.includes(', ')) {
    const english = words.split(', ');
    if (english.every((p) => inUiText(p, 1) !== p)) return piecewise(words, ', ');
  }
  // A numbered row ("1. Peer check"): the number, then the row's words.
  const numbered = /^(\d+\. )(.+)$/.exec(words);
  if (numbered) {
    const rest = inUiText(numbered[2]!, depth);
    if (rest === numbered[2]) return english;
    const r = new RegExp(`^${escape(numbered[1]!)}${typeof rest === 'string' ? escape(rest) : `(?:${unanchored(rest.source)})`}$`, 's');
    made.add(r);
    return r;
  }
  // A mark the app puts before a line ("✓ 3 of 3 parts said"): the mark, then the line,
  // unless the catalog has lines that begin with that mark.
  const marked = /^([^\p{L}\p{N}\s]+ )(.+)$/su.exec(words);
  if (marked && !lines().some((l) => l.en.startsWith(marked[1]!))) {
    const rest = inUiText(marked[2]!, depth);
    if (rest !== marked[2]) {
      const r = new RegExp(`^${escape(marked[1]!)}${typeof rest === 'string' ? escape(rest) : `(?:${unanchored(rest.source)})`}$`, 's');
      made.add(r);
      return r;
    }
  }
  // A line with values in it: every line it fits ("Open Version 1" is "Open {{version}}"
  // on one screen and "Open Version {{n}}" on another), the most particular first.
  // A line of few words of its own ("{{step}} of {{total}}") fits only numbers.
  // A line whose own words are a small part of these ("{{a}} and {{b}}") is a poor fit,
  // unless it has one value, a long name, say ("{{name}}, active", "Play {{passage}}").
  const fitting = (l: Line) => (l.literal >= words.length / 4 || (l.names.length === 1 && l.literal >= 4)) && (l.literal >= 3 || (l.literal >= 2 && l.pattern.exec(words)!.slice(1).every((v) => /^\d[\d.,]*$/.test(v))));
  const fits = lines().filter((l) => l.names.length && l.literal >= 2 && l.pattern.test(words) && fitting(l)).sort((a, b) => b.literal - a.literal);
  // A value that runs over a sentence's end ("{{n}} languages" in "Kalu Hills. 2 languages")
  // is a poor fit: the app joins sentences it says apart, so each is looked up by itself first.
  const whole = fits.filter((l) => !l.pattern.exec(words)!.slice(1).some((v) => v.includes('. ')));
  if (!whole.length && words.includes('. ')) {
    const sentences = piecewise(words, '. ');
    if (sentences !== words) return sentences;
  }
  const chosen = (whole.length ? whole : fits).slice(0, 8);
  if (!chosen.length) return english;
  const sources = [...new Set(chosen.map((l) => {
    const got = l.pattern.exec(words)!.slice(1);
    const values = Object.fromEntries(l.names.map((n, i) => [n, eitherOf(inUiText(got[i]!, depth + 1), got[i]!)]));
    return filmPattern(l, values);
  }))];
  const r = new RegExp(`^(?:${sources.join('|')})$`, 's');
  made.add(r);
  return r;
}

/**
 * Marks between pieces as the film language writes them: the app joins some
 * pieces in code with English marks (", ", ". ", ": "), and the screen may show
 * its language's own ("، " in Arabic, "，" and "。" in Chinese, "။" in Burmese, a space
 * between sentences in Thai).
 */
const MARKS: [RegExp, string][] = [
  [/, /g, '(?:, ?|، ?|，|、|၊ ?|፣ ?)'],
  [/\\\. /g, '(?:\\. ?|。|। ?|။ ?|። ?| )'],
  [/(?<!\(\?): /g, '(?:[\\s\\u00a0\\u202f]?: ?|：|፦ ?)']
];
const widen = (source: string) => MARKS.reduce((s, [mark, any]) => s.replace(mark, any), source);
/** One mark after some words, or their end, as any language writes it. */
const EDGE_MARKS: Record<string, string> = { ',': '[,،，、၊፣]', '.': '[.。।။።]', ':': '[:：፦]', ';': '[;؛；]', $: '$' };

/** Words in pieces the app puts together ("Translator · Lumari", "Parts 1–4, 4 parts", "Kalu Hills. 2 languages"), each piece looked up by itself. */
function piecewise(words: string, between = ' · '): string | RegExp {
  const english = words.split(between);
  const pieces = english.map((p) => (p.trim() ? inUiText(p, 1) : p));
  if (pieces.every((p, i) => p === english[i])) return words;
  const r = new RegExp(`^${pieces.map((p) => (typeof p === 'string' ? escape(p) : `(?:${unanchored(p.source)})`)).join(escape(between))}$`, 's');
  made.add(r);
  return r;
}

/** A pattern's plain runs of words, and the rest. */
function runs(source: string): { text: string; plain: boolean }[] {
  const out: { text: string; plain: boolean }[] = [];
  const push = (text: string, plain: boolean) => {
    const last = out.at(-1);
    if (last && last.plain === plain) last.text += text; else out.push({ text, plain });
  };
  for (let i = 0; i < source.length; i++) {
    const c = source[i]!;
    if (c === '\\') {
      const next = source[i + 1] ?? '';
      i++;
      if (/[dDwWsSbB0-9pPuxk]/.test(next)) { push(c + next, false); continue; }
      if (/[?*+{]/.test(source[i + 1] ?? '')) { push(c + next, false); continue; }
      push(next, true);
      continue;
    }
    if (c === '[') { const end = source.indexOf(']', i + 1); push(source.slice(i, end + 1), false); i = end; continue; }
    if ('^$.*+?(){}|'.includes(c)) {
      // A quantifier takes the letter before it out of the plain run.
      if ('*+?{'.includes(c) && out.at(-1)?.plain) { const last = out.at(-1)!; const letter = last.text.slice(-1); last.text = last.text.slice(0, -1); if (!last.text) out.pop(); push(escape(letter), false); }
      push(c, false);
      continue;
    }
    push(c, true);
  }
  return out;
}

/** A choice with a letter that may be left out ("Verses? "), spelled with it and without. */
function spellings(choice: string): string[] {
  const at = choice.search(/(?<!\\)\p{L}\?/u);
  if (at < 0) return [choice];
  return [...spellings(choice.slice(0, at + 1) + choice.slice(at + 2)), ...spellings(choice.slice(0, at) + choice.slice(at + 2))];
}

function inUiPattern(english: RegExp): RegExp {
  if (keptAsIs.has(english) || made.has(english)) return english;
  // A row of the passage's path by any number ("^\\d+\\. Peer check"): the number the app puts before
  // the row's words (apps/mobile/src/passage/path.tsx), then those words as by themselves. Looked up
  // whole, "\\d+\\. Peer" was a value of "{{kind}} checks", and from 2026-12-18 the films of the path
  // found no Peer check row in any language but English (LAN-295).
  const row = /^\^(\\d\+|\d+)\\\. (.+)$/s.exec(english.source);
  if (row) {
    const rest = inUiPattern(new RegExp(`^${row[2]}`, english.flags));
    if (rest.source !== `^${row[2]}`) {
      const ended = row[2]!.endsWith('$') && !row[2]!.endsWith('\\$');
      const r = new RegExp(`^${row[1]}\\. (?:${unanchored(rest.source)})${ended ? '$' : ''}`, english.flags);
      made.add(r);
      return r;
    }
  }
  // Words, then a mark or the end ("^Part 2(,|$)"): the words open at their end, then the
  // film language's mark or the end, so "Record part 2" (Burmese "Part 2 ကို …") does not fit.
  const edge = /^(.+?)\((?:\?:)?([,.:;$](?:\|[,.:;$])*)\)$/s.exec(english.source);
  if (edge?.[2]!.includes('$')) {
    const open = inUiPattern(new RegExp(edge[1]!, english.flags));
    if (open.source !== edge[1]) {
      const marks = edge[2]!.split('|').map((m) => EDGE_MARKS[m]!);
      const r = new RegExp(`(?:${open.source})(?:${marks.join('|')})`, english.flags);
      made.add(r);
      return r;
    }
  }
  // One group of words to choose from ("^Do the consultant (check|review)$"): each choice by itself,
  // a letter that may be left out ("Verses? ") both ways.
  const group = /^(\^?)((?:[^()|\\]|\\.)*)\((?:\?:)?((?:[^()\\]|\\.)*)\)((?:[^()|\\]|\\.)*?)(\$?)$/.exec(english.source);
  const choices = group?.[3]!.split('|').flatMap(spellings);
  if (group && choices!.length > 1 && choices!.every((a) => runs(a).every((r) => r.plain))) {
    const each = choices!.map((a) => inUiPattern(new RegExp(`${group[1]}${group[2]}${a}${group[4]}${group[5]}`, english.flags)));
    const r = new RegExp(each.map((c) => `(?:${c.source})`).join('|'), english.flags);
    made.add(r);
    return r;
  }
  // A letter that may be left out outside a group ("^Published \\d+ items?$"): the pattern both ways,
  // as the app has a line for each ("Published {{count}} item", "… items").
  const optional = /(?<![\\\p{L}])(\p{L}+?)(\p{L})\?/u.exec(english.source);
  if (optional && !/[()|]/.test(english.source)) {
    const [before, after] = [english.source.slice(0, optional.index) + optional[1], english.source.slice(optional.index + optional[0].length)];
    const each = [before + optional[2] + after, before + after].map((s) => inUiPattern(new RegExp(s, english.flags)));
    const r = new RegExp(each.map((c) => `(?:${c.source})`).join('|'), english.flags);
    made.add(r);
    return r;
  }
  const anchored = english.source.startsWith('^');
  const ended = english.source.endsWith('$') && !english.source.endsWith('\\$');
  // Plain words (the start of a label, say): those words, as the line they come from has them.
  const parts = runs(english.source);
  const inner = parts.filter((r, i) => !((i === 0 && r.text === '^') || (i === parts.length - 1 && r.text === '$')));
  let plain: string | undefined;
  if (inner.length === 1 && inner[0]!.plain) {
    const found = inner[0]!.text.includes(' · ') ? piecewise(inner[0]!.text) : inUiText(inner[0]!.text, 0);
    if (found !== inner[0]!.text) plain = `${anchored ? '^' : ''}${typeof found === 'string' ? escape(found) : unanchored(found.source)}${ended ? '$' : ''}`;
  }
  // Words open at an end ("^Block Peter") can also be the start of a longer line.
  const sampled = plain && anchored && ended ? undefined : bySample(english, anchored, ended);
  // Lines the app joins with a comma ("^Part 1, 0:\\d\\d in English"), each looked up by itself;
  // open at an end ("^Peer check, asked"), the last can be the start of a longer line.
  let pieces: string | undefined;
  const body = english.source.slice(anchored ? 1 : 0, ended ? -1 : undefined);
  if ((!plain || !(anchored && ended)) && body.includes(', ') && !/[([|]/.test(body)) {
    const each = body.split(', ').map((piece, i, all) =>
      inUiPattern(new RegExp(`${anchored || i > 0 ? '^' : ''}${piece}${ended || i < all.length - 1 ? '$' : ''}`, english.flags)));
    const joined = each.map((r) => `(?:${unanchored(r.source)})`);
    if (joined.join(', ').replace(/\(\?:|\)/g, '') !== body) pieces = `${anchored ? '^' : ''}${joined.join(', ')}${ended ? '$' : ''}`;
  }
  if (plain || sampled || pieces) {
    const r = new RegExp(asShown([plain, sampled, pieces].filter(Boolean).map((x) => `(?:${x})`).join('|')), english.flags);
    made.add(r);
    return r;
  }
  // Every line of the app the pattern fits, its values filled with a number or a word,
  // with the values the pattern holds to ("Step 2 of \d+") kept.
  const fills = [...new Set(['1', 'Ab', '1–2', ...(english.source.match(/(?<!\\)\d+/g) ?? [])])];
  const fill = (l: Line, values: string[]) => { let i = 0; return l.en.replace(/\{\{[^}]*\}\}/g, () => values[i++]!); };
  const fits = lines().flatMap((l) => {
    if (l.literal < 4) return [];
    const c = fills.find((v) => english.test(fill(l, l.names.map(() => v))));
    if (c === undefined) return [];
    const values = Object.fromEntries(l.names.flatMap((n, i) => {
      const held = ['7', 'Zq', ''].every((other) => other === c || !english.test(fill(l, l.names.map((_, j) => (j === i ? other : c)))));
      return held ? [[n, c]] : [];
    }));
    return [filmPattern(l, values)];
  });
  let source: string;
  if (fits.length && fits.length <= 6) {
    source = `${anchored ? '^' : ''}(?:${[...new Set(fits)].join('|')})${ended ? '$' : ''}`;
  } else {
    // Otherwise the app's words inside it, swapped one by one.
    source = runs(english.source).map((r) => {
      if (!r.plain) return r.text;
      let text = r.text;
      const known = lines().filter((l) => !l.names.length && l.en.length >= 3 && /^[A-Z]/.test(l.en) && text.includes(l.en)).sort((a, b) => b.en.length - a.en.length);
      const swaps: string[] = [];
      for (const l of known) {
        const films = [...new Set(lines().filter((m) => !m.names.length && m.en === l.en).map((m) => m.film))];
        if (!new RegExp(`(^|\\W)${escape(l.en)}(\\W|$)`).test(text)) continue;
        text = text.replace(l.en, `\u0000${swaps.length}\u0000`);
        swaps.push(films.length === 1 ? escape(films[0]!) : `(?:${films.map(escape).join('|')})`);
      }
      return escape(text).replace(/\u0000(\d+)\u0000/g, (_, i: string) => swaps[Number(i)]!);
    }).join('');
  }
  // Some languages put a space before a percent sign ("34 %").
  // Arabic has its own sign, and marks that keep the sign beside its number ("34\u200e%\u200e").
  source = source.replace(/(?<!\\)%/g, '[\\s\\u00a0\\u202f\\u200e\\u200f\\u061c]*[%\\u066a][\\u200e\\u200f\\u061c]*');
  if (source === english.source && !source.includes('\\d')) return english;
  const r = new RegExp(asShown(source), english.flags);
  made.add(r);
  return r;
}

/**
 * A pattern of words and other parts ("^Recorded: \\d+ of \\d+, ") as the app's lines it
 * fits, with its words and its other parts in their places in the film's language. A
 * pattern open at its end (or start) fits the start (or end) of a line.
 */
let nesting = 0;
function bySample(english: RegExp, anchored: boolean, ended: boolean): string | undefined {
  const body = english.source.slice(anchored ? 1 : 0, ended ? -1 : undefined);
  const parts = runs(body);
  if (!parts.some((r) => r.plain) || parts.some((r) => !r.plain && /[()|^$]/.test(r.text.replace(/\\./g, '')))) return undefined;
  // Each part that is not words stands in the sample as one private-use letter.
  const stands: string[] = [];
  const isStand = (c: string) => c >= '\ue000' && c < '\uf000';
  const sample = parts.map((r) => (r.plain ? r.text : String.fromCharCode(0xe000 + stands.push(r.text) - 1))).join('');
  if (anchored && ended && !stands.length) return undefined;
  // Words from the middle of a line ("Bibles and study guides be in?"): the lines that hold them.
  if (!anchored && !ended) {
    if (stands.length || sample.length < 8) return undefined;
    const holding = lines().filter((l) => l.en.includes(sample)).sort((a, b) => a.literal - b.literal).slice(0, 12);
    return holding.length ? `(?:${[...new Set(holding.map((l) => filmPattern(l, {})))].join('|')})` : undefined;
  }
  // A value of words and other parts ("\ue000's feedback") can be a line of the app itself, looked up in turn.
  const unsaid = new Set<string>();
  const value = (got: string): string | RegExp => {
    if (![...got].some(isStand)) return eitherOf(inUiText(got, 2), got);
    const source = `^${[...got].map((c) => (isStand(c) ? `(?:${stands[c.charCodeAt(0) - 0xe000]})` : escape(c))).join('')}$`;
    const words = /[^\s\ue000-\uefff]/.test(got);
    const inner = words && nesting < 2 ? (nesting++, inUiPattern(new RegExp(source))) : undefined;
    if (inner) nesting--;
    const found = inner && inner.source !== source && inner.source !== asShown(source) ? inner : undefined;
    if (words && !found) unsaid.add(got);
    const r = new RegExp(found ? `(?:${found.source})|(?:${source})` : source);
    made.add(r);
    return r;
  };
  // The sample's words before its first other part (and after its last): a line it fits starts (ends) so.
  const lead = sample.split(/[\ue000-\uefff]/)[0]!;
  const tail = sample.split(/[\ue000-\uefff]/).at(-1)!;
  const found: { mixed: number; held: number; literal: number; source: string }[] = [];
  for (const l of lines()) {
    if (l.en.replace(/\{\{[^}]*\}\}/g, '').length < 3) continue;
    const pieces = l.en.split(PLACE);
    if (anchored && !(lead.startsWith(pieces[0]!) || pieces[0]!.startsWith(lead))) continue;
    if (ended && !(tail.endsWith(pieces.at(-1)!) || pieces.at(-1)!.endsWith(tail))) continue;
    // Where the line may be cut: anywhere but inside a {{value}}.
    const cuts: number[] = [];
    if (anchored && ended) cuts.push(l.en.length);
    else {
      let at = 0;
      for (const piece of pieces) {
        if (placeName(piece)) { at += piece.length; cuts.push(at); continue; }
        for (let k = at === 0 ? 0 : 1; k <= piece.length; k++) cuts.push(at + k);
        at += piece.length;
      }
      // The longest cut that fits first: it holds the most of the sample to the line's words.
      if (anchored) cuts.reverse();
    }
    for (const k of cuts) {
      const cut = anchored ? l.en.slice(0, k) : l.en.slice(k);
      // Some of the line's own words must be in the part that fits, not only its values.
      const own = cut.replace(/\{\{[^}]*\}\}/g, '');
      if (own.length < 3 || !/\p{L}/u.test(own)) continue;
      const names: string[] = [];
      const source = cut.split(PLACE).map((p) => { const n = placeName(p); if (n) { names.push(n); return '(.+?)'; } return escape(p); }).join('');
      const m = new RegExp(`^${source}$`, 's').exec(sample);
      if (!m) continue;
      const got = m.slice(1);
      const film = filmPattern(l, Object.fromEntries(names.map((n, i) => [n, value(got[i]!)])));
      // A value of words and other parts that is no line of the app ("2 of \\d+") is a sign of a poor fit.
      const mixed = got.filter((g) => unsaid.has(g)).length;
      found.push({ mixed, held: cut.replace(/\{\{[^}]*\}\}/g, '').length, literal: l.literal, source: film });
      break;
    }
  }
  if (!found.length) return undefined;
  found.sort((a, b) => a.mixed - b.mixed || b.held - a.held || a.literal - b.literal);
  const sources = [...new Set(found.filter((f) => f.mixed === found[0]!.mixed).map((f) => f.source))].slice(0, 40);
  return `${anchored ? '^' : ''}(?:${sources.join('|')})${ended ? '$' : ''}`;
}

/** What the screen shows in the film's language for what a script wrote in English. */
export function inUi<T extends string | RegExp>(english: T): string | RegExp {
  if (FILM_LANGUAGE === 'en') return english;
  if (typeof english !== 'string' && (keptAsIs.has(english) || made.has(english))) return forPlaywright(english);
  // A number by itself (a rating's button, "4"), in the digits of the film's language.
  if (typeof english === 'string' && /^\d+$/.test(english)) {
    const r = new RegExp(`^${[...english].map(DIGIT_OF).join('')}$`);
    made.add(r);
    return r;
  }
  const found = typeof english === 'string' ? inUiText(english, 0) : inUiPattern(english);
  if (found === english) {
    // No line of the app: a name the screen shows as written ("Lumari: "), its marks the film language's.
    if (typeof english === 'string' || widen(english.source) === english.source) return english;
    const r = new RegExp(widen(english.source), english.flags);
    made.add(r);
    return forPlaywright(r);
  }
  // Or the English: names the screen shows as written (a role, a book, a kind of
  // check from the library) are the app's words too, and stay English there.
  const theirs = typeof found === 'string' ? `^${escape(found)}$` : found.source;
  const ours = typeof english === 'string' ? `^${escape(english.trim())}$` : english.source;
  const r = new RegExp(`(?:${asShown(widen(theirs))})|(?:${widen(ours)})`, typeof found === 'string' ? '' : found.flags);
  made.add(r);
  return forPlaywright(r);
}

// Playwright reads a getByText pattern's i, g and m flags only; with any other it looks for the pattern's text as written.
function forPlaywright(r: RegExp): RegExp {
  if (!r.flags.includes('s')) return r;
  const plain = new RegExp(r.source, r.flags.replace('s', ''));
  made.add(plain);
  return plain;
}

/** Makes every getByText, getByRole name, getByLabel... of this page look for the film language's words. */
export function findInFilmLanguage(page: Page): void {
  if (FILM_LANGUAGE === 'en') return;
  for (const proto of [Object.getPrototypeOf(page.mainFrame()), Object.getPrototypeOf(page.locator('body')), Object.getPrototypeOf(page.frameLocator('iframe'))]) {
    if (proto.inFilmLanguage) continue;
    proto.inFilmLanguage = true;
    for (const m of ['getByText', 'getByLabel', 'getByPlaceholder', 'getByTitle', 'getByAltText']) {
      const find = proto[m];
      proto[m] = function (this: unknown, words: string | RegExp, options?: object) { return find.call(this, inUi(words), options); };
    }
    // Some test ids end in the words a row shows ('invite-role-Translators').
    const byTestId = proto.getByTestId;
    proto.getByTestId = function (this: unknown, testId: string | RegExp) {
      const named = typeof testId === 'string' ? /^(.*?-)([A-Z][^-]*)$/.exec(testId) : null;
      const found = named ? inUiText(named[2]!, 0) : undefined;
      if (!named || found === undefined || found === named[2]) return byTestId.call(this, testId);
      const theirs = typeof found === 'string' ? escape(found) : unanchored(found.source);
      return byTestId.call(this, new RegExp(`^${escape(named[1]!)}(?:${theirs}|${escape(named[2]!)})$`));
    };
    const byRole = proto.getByRole;
    proto.getByRole = function (this: unknown, role: string, options?: { name?: string | RegExp }) {
      return byRole.call(this, role, options?.name === undefined ? options : { ...options, name: inUi(options.name) });
    };
  }
}
