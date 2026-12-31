/**
 * Dictionaries and word lists in XML, as a table with a row for each meaning:
 * LIFT, what FieldWorks Language Explorer (FLEx) writes, and TBX, what
 * translation programs write. Which elements hold what is after Aquilla
 * (github.com/genesis-ai-dev/aquilla, src/lib/terminology/lift.ts and tbx.ts;
 * MIT, usfm/LICENSE-aquilla.txt). Aquilla keeps one language's meanings; here
 * each language has columns of its own, and `lexicon` says which of them make
 * key words for a reader of which language.
 */
import { tokens } from './markup';
import { INSIDE, fileName, type Lexicon, type RowPart, type SourceFile } from './source';

interface Element { name: string; attrs: Record<string, string>; children: Element[]; /** Its own words and those inside it, in order. */ text: string }

export const looksLikeLift = (start: string): boolean => /<lift[\s>]/.test(start.slice(0, 4096));
export const looksLikeTbx = (start: string): boolean => /<(martif|tbx)[\s>]/i.test(start.slice(0, 4096));

/** Every outermost element of these names, whole: a dictionary of 50 MB is read an entry at a time. */
function* elementsOf(xml: string, names: ReadonlySet<string>): Generator<Element> {
  const open: Element[] = [];
  for (const k of tokens(xml)) {
    if (k.t === 'text') { for (const e of open) e.text += k.text; continue; }
    const name = localName(k.name);
    if (k.t === 'open') {
      if (!open.length && !names.has(name)) continue;
      const e: Element = { name, attrs: k.attrs, children: [], text: '' };
      open.at(-1)?.children.push(e);
      if (!k.empty) open.push(e); else if (!open.length) yield e;
      continue;
    }
    const at = open.map((e) => e.name).lastIndexOf(name);
    if (at < 0) continue;
    const done = open[0]!;
    open.length = at;
    if (at === 0) yield done;
  }
}

/** "min:partOfSpeech" is "partOfSpeech". */
const localName = (s: string) => s.slice(s.indexOf(':') + 1);
const inside = (e: Element, ...names: string[]): Element[] => e.children.filter((c) => names.includes(c.name));
/** Those anywhere under it, but not inside another of `stop`. */
const under = (e: Element, name: string, stop?: ReadonlySet<string>): Element[] => e.children.flatMap((c) => (c.name === name ? [c] : stop?.has(c.name) ? [] : under(c, name, stop)));
const words = (e: Element | undefined): string => (e?.text ?? '').replace(/\s+/g, ' ').trim();
const langOf = (e: Element): string => e.attrs['lang'] ?? e.attrs['xml:lang'] ?? '';
const all = (list: readonly string[], by: string): string => [...new Set(list.map((s) => s.trim()).filter(Boolean))].join(by);

/** Rows whose cells are put in by a column's name; the columns stand in the order of `order`, then as they came. */
class Sheet {
  private readonly columns = new Map<string, number>();
  readonly rows: Map<string, string>[] = [];
  row(cells: Iterable<[string, string]>): void {
    const r = new Map<string, string>();
    for (const [name, v] of cells) if (v) { r.set(name, v); this.columns.set(name, (this.columns.get(name) ?? 0) + 1); }
    if (r.size) this.rows.push(r);
  }
  /** How many rows have words in a column. */
  filled(name: string): number { return this.columns.get(name) ?? 0; }
  /** The languages of a kind of column ("Meaning"), the one most rows have first. */
  languages(kind: string): string[] {
    return [...this.columns].flatMap(([c, n]) => { const m = /^(.+) \((.+)\)$/.exec(c); return m?.[1] === kind ? [{ lang: m[2]!, n }] : []; }).sort((a, b) => b.n - a.n).map((x) => x.lang);
  }
  file(path: string, bytes: number, order: readonly string[], lexicon: Lexicon[]): SourceFile {
    const place = (c: string) => { const i = order.indexOf(c.replace(/ \(.+\)$/, '')); return i < 0 ? order.length : i; };
    const columns = [...this.columns.keys()].sort((a, b) => place(a) - place(b));
    const parts = this.rows.map((r, i): RowPart => ({ kind: 'row', id: `${path}#${i}`, cells: columns.map((c) => r.get(c) ?? '') }));
    return { path, kind: 'table', bytes, columns, parts, lexicon, ...(parts.length ? {} : { problem: 'empty' as const }) };
  }
}

const col = (kind: string, lang: string) => (lang ? `${kind} (${lang})` : kind);

// ---- LIFT ----------------------------------------------------------------------------------------

/** The words under `form`, by language. A language may be a recording's ("seh-Zxxx-x-audio"): its words are a file's name. */
const formsOf = (e: Element | undefined): Map<string, string> => new Map((e ? inside(e, 'form') : []).map((f) => [langOf(f), words(inside(f, 'text')[0] ?? f)] as const).filter(([, w]) => w));
const isAudio = (lang: string) => /-x?-?audio$/i.test(lang);
/** FLEx writes "pictures\light.jpg". */
const mediaName = (href: string) => fileName(href.replace(/^file:\/\//, '').replace(/\\/g, '/'));

/** A dictionary from FLEx: a row for each sense of each entry. What FLEx keeps for itself (dates, states, how entries hang together) is passed over. */
export function readLift(path: string, bytes: number, xml: string): SourceFile {
  const sheet = new Sheet();
  for (const entry of elementsOf(xml, new Set(['entry']))) {
    if (entry.attrs['dateDeleted']) continue;
    const word = new Map([...formsOf(inside(entry, 'lexical-unit')[0]), ...formsOf(inside(entry, 'citation')[0])]);
    const forms = new Map<string, string[]>();
    for (const v of inside(entry, 'variant')) for (const [lang, w] of formsOf(v)) if (w !== word.get(lang)) forms.set(lang, [...(forms.get(lang) ?? []), w]);
    const sound = [...inside(entry, 'pronunciation').flatMap((p) => inside(p, 'media').map((m) => mediaName(m.attrs['href'] ?? ''))), ...[...word].filter(([lang]) => isAudio(lang)).map(([, w]) => mediaName(w))];
    const senses = under(entry, 'sense').flatMap((s) => [s, ...under(s, 'subsense')]);
    for (const s of senses.length ? senses : [undefined]) {
      const cells: [string, string][] = [['Id', s?.attrs['id'] ?? entry.attrs['guid'] ?? entry.attrs['id'] ?? '']];
      for (const [lang, w] of word) if (!isAudio(lang)) cells.push([col('Word', lang), w]);
      for (const [lang, list] of forms) if (!isAudio(lang)) cells.push([col('Other forms', lang), all(list, ', ')]);
      if (s) {
        cells.push(['Part of speech', all(inside(s, 'grammatical-info').map((g) => g.attrs['value'] ?? ''), ', ')]);
        for (const lang of new Set(inside(s, 'gloss').map(langOf))) cells.push([col('Meaning', lang), all(inside(s, 'gloss').filter((g) => langOf(g) === lang).map((g) => words(inside(g, 'text')[0] ?? g)), '; ')]);
        for (const [lang, w] of aboutOf(s)) cells.push([col('Definition', lang), w]);
        cells.push(['Subject', all(inside(s, 'trait').filter((t) => /^semantic-domain/.test(t.attrs['name'] ?? '')).map((t) => t.attrs['value'] ?? ''), ', ')]);
        cells.push(['Picture', inside(s, 'illustration').map((p) => mediaName(p.attrs['href'] ?? ''))[0] ?? '']);
      }
      cells.push(['Notes', all([entry, ...(s ? [s] : [])].flatMap((e) => inside(e, 'note', 'field').flatMap((n) => [...formsOf(n).values()])), ' · ')]);
      cells.push(['Recording', sound.find(Boolean) ?? '']);
      sheet.row(cells);
    }
  }
  const [own] = sheet.languages('Word');
  const meanings = [...new Set([...sheet.languages('Meaning'), ...sheet.languages('Definition')])];
  const lexicon: Lexicon[] = [];
  const has = (c: string) => (sheet.filled(c) ? c : undefined);
  const rest = pick({ id: 'Id', picture: has('Picture'), recording: has('Recording') });
  if (own !== undefined) {
    const meaning = meanings[0];
    const gloss = meaning === undefined ? undefined : has(col('Meaning', meaning)), about = meaning === undefined ? undefined : has(col('Definition', meaning));
    lexicon.push({ language: own, columns: { ...pick({ term: col('Word', own), gloss: gloss ?? about, body: gloss ? about : undefined, match: has(col('Other forms', own)) }), ...rest } });
    // For a team that reads English and translates into the dictionary's language: the English word opens the team's own.
    for (const m of sheet.languages('Meaning')) if (m !== own) lexicon.push({ language: m, columns: { ...pick({ term: col('Meaning', m), gloss: col('Word', own), body: has(col('Definition', m)) }), ...rest } });
  }
  return sheet.file(path, bytes, ['Word', 'Other forms', 'Meaning', 'Definition', 'Part of speech', 'Subject', 'Notes', 'Picture', 'Recording', 'Id'], lexicon);
}

/** A sense's definition with its examples under it, in each language that explains. */
function aboutOf(sense: Element): Map<string, string> {
  const about = formsOf(inside(sense, 'definition')[0]);
  const out = new Map<string, string>(about);
  for (const x of inside(sense, 'example')) {
    const own = [...formsOf(x)].filter(([lang]) => !isAudio(lang)).map(([, w]) => w)[0] ?? '';
    const said = new Map(inside(x, 'translation').flatMap((t) => [...formsOf(t)]));
    const langs = said.size ? [...said.keys()] : [...about.keys()];
    for (const lang of langs) out.set(lang, [out.get(lang), `- ${[own, said.get(lang)].filter(Boolean).join(' = ')}`].filter(Boolean).join('\n'));
  }
  return out;
}

const pick = (o: Lexicon['columns'] | Record<string, string | undefined>): Lexicon['columns'] => Object.fromEntries(Object.entries(o).filter(([, v]) => v));

// ---- TBX -----------------------------------------------------------------------------------------

/** What a note or description is of: its `type`, or its own name in the newer form ("min:partOfSpeech"). */
const kindOf = (e: Element) => (e.attrs['type'] ?? e.name).toLowerCase();
const LANGS: ReadonlySet<string> = new Set(['langSet', 'langSec']);
const TERMS: ReadonlySet<string> = new Set(['tig', 'ntig', 'termSec']);

/** A word list from a translation program: a row for each concept. */
export function readTbx(path: string, bytes: number, xml: string): SourceFile {
  const sheet = new Sheet();
  const first: string[] = [];
  for (const entry of elementsOf(xml, new Set(['termEntry', 'conceptEntry']))) {
    const cells: [string, string][] = [['Id', entry.attrs['id'] ?? '']];
    const about = (e: Element, stop: ReadonlySet<string>, lang: string) => {
      const list = ['descrip', 'definition', 'subjectField', 'context', 'note'].flatMap((n) => under(e, n, stop));
      const of = (test: (k: string) => boolean) => all(list.filter((d) => test(kindOf(d))).map(words), '\n');
      cells.push([col('Definition', lang), of((k) => k === 'definition')], [col('Subject', lang), of((k) => k === 'subjectfield')], [col('Notes', lang), of((k) => k !== 'definition' && k !== 'subjectfield')]);
    };
    about(entry, LANGS, '');
    cells.push(['Picture', under(entry, 'xref').filter((x) => /graphic/i.test(kindOf(x))).map((x) => mediaName(x.attrs['target'] ?? ''))[0] ?? '']);
    for (const set of [...LANGS].flatMap((n) => under(entry, n))) {
      const lang = langOf(set);
      if (!first.includes(lang)) first.push(lang);
      const good: string[] = [], bad: string[] = [];
      for (const t of [...TERMS].flatMap((n) => under(set, n))) {
        const term = words(under(t, 'term')[0]);
        const status = words([...under(t, 'termNote'), ...under(t, 'administrativeStatus')].find((n) => kindOf(n) === 'administrativestatus')).toLowerCase();
        if (!term) continue;
        if (/^(deprecated|superseded|forbidden)/.test(status)) bad.push(term);
        else if (/^preferred/.test(status)) good.unshift(term);
        else good.push(term);
        about(t, new Set(), lang);
      }
      cells.push([col('Word', lang), good[0] ?? ''], [col('Other forms', lang), all(good.slice(1), ', ')], [col('Do not use', lang), all(bad, ', ')]);
      about(set, TERMS, lang);
    }
    sheet.row(joined(cells));
  }
  const has = (c: string) => (sheet.filled(c) ? c : undefined);
  const lexicon = first.filter((l) => has(col('Word', l))).map((language): Lexicon => {
    const definition = has(col('Definition', language)) ?? has('Definition');
    const other = first.find((l) => l !== language && has(col('Word', l)));
    return { language, columns: pick({ id: 'Id', term: col('Word', language), gloss: definition ?? (other === undefined ? undefined : col('Word', other)), match: has(col('Other forms', language)), picture: has('Picture') }) };
  });
  return sheet.file(path, bytes, ['Word', 'Other forms', 'Do not use', 'Definition', 'Subject', 'Notes', 'Picture', 'Id'], lexicon);
}

/** One cell for each column, whatever level of the entry its words stood at. */
function joined(cells: readonly [string, string][]): Map<string, string> {
  const out = new Map<string, string>();
  for (const [c, v] of cells) if (v) out.set(c, all([out.get(c) ?? '', v], '\n'));
  return out;
}

/** What FLEx writes beside a dictionary: its lists of choices and its languages' settings. */
export const isLexiconHelper = (path: string): boolean => /\.(lift-ranges|ldml)$/i.test(path.split(INSIDE).pop()!);
