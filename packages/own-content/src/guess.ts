/**
 * The first rules for files nobody has written rules for: read off the files
 * themselves (which headings repeat, what the columns hold). They need no
 * assistant, so an upload gives a first preview wherever the app runs.
 */
import { type BookNames } from './passages';
import { plainWords, sameWords } from './inline';
import { looksLikeHtml } from './readText';
import { emptyRules, type ContentRules, type DocumentRule, type ParagraphRule, type Shown, type StepRule, type TableField, type TableRule } from './rules';
import type { RowPart, SourceFile, TextPart } from './source';

const texts = (f: SourceFile) => f.parts.filter((p): p is TextPart => p.kind === 'text' && !p.place);

/** Words that name a kind of box, in a style's name or before a colon. */
const KIND_WORDS: [Shown, RegExp][] = [
  ['question', /^(discussion |discuss )?(question|pregunta|pergunta|swali|pertanyaan)s?$/i],
  ['warning', /^(warning|caution|important|attention|advertencia|cuidado|aten[cç][aã]o|avertissement)$/i],
  ['culture', /^(culture|cultural (note|background)|cultura|culturel?)$/i],
  ['action', /^(action|activity|do this|stop( here)?|pause|actividad|atividade|activit[eé])$/i],
  ['note', /^(note|notes|tip|info|information|callout|remember|nota|remarque|observaci[oó]n)$/i]
];
const kindOf = (words: string): Shown | null => KIND_WORDS.find(([, re]) => re.test(words.trim()))?.[0] ?? null;

/** Where the steps of a kind of document start: at the biggest heading that most of them have twice or more. */
export function guessSteps(docs: readonly TextPart[][]): StepRule {
  if (!docs.length) return { at: 'none' };
  const has = (test: (p: TextPart) => boolean, times: number) => docs.filter((d) => d.filter(test).length >= times).length >= Math.max(1, docs.length / 2);
  for (let level = 1; level <= 6; level++) if (has((p) => p.level === level && p.style !== 'Title', 2)) return { at: 'heading', level };
  for (const words of ['Step', 'Paso', 'Passo', 'Étape', 'Etape', 'Langkah', 'Hatua', 'Session']) {
    if (has((p) => p.text.length < 120 && new RegExp(`^${words}\\s*\\d`, 'i').test(plainWords(p.text)), 2)) return { at: 'starts', words };
  }
  if (has((p) => !!p.bold && p.text.length < 80 && !/[.?!:]$/.test(p.text), 2)) return { at: 'bold' };
  return { at: 'none' };
}

/** What the looks of these documents' paragraphs stand for, where their names or first words say. */
export function guessParagraphs(docs: readonly TextPart[][]): ParagraphRule[] {
  const out: ParagraphRule[] = [];
  const styles = new Set<string>(), starts = new Map<string, number>();
  for (const p of docs.flat()) {
    if (p.level !== undefined) continue;
    if (p.style) styles.add(p.style);
    const m = /^([\p{L} ]{2,24}):\s/u.exec(plainWords(p.text));
    if (m && kindOf(m[1]!)) starts.set(m[1]!, (starts.get(m[1]!) ?? 0) + 1);
  }
  // Words first: a box that says "Question:" is a question whatever its color.
  for (const s of starts.keys()) out.push({ starts: `${s}:`, as: kindOf(s)! });
  for (const s of [...styles].sort()) {
    const as = kindOf(s.replace(/(style|box|text|para(graph)?)$/i, '').trim());
    if (as) out.push({ style: s, as });
    else if (s.startsWith('box') || /quote|quotation/i.test(s)) out.push({ style: s, as: 'note' });
  }
  return out;
}

/** By column name; `question` is the text of a table of questions. */
const HEADS: [TableField | 'question', RegExp][] = [
  ['ref', /^(ref(erence)?s?|passages?|verses?|scriptures?|bible( ?ref(erence)?)?|location|place|referencia|refer[eê]ncia|r[eé]f[eé]rence|vers[ií]culos?|versets?|ayat|osis)$/i],
  ['term', /^(term|word|key ?word|key ?term|lemma|entry|headword|t[eé]rmino|termo|palabra|palavra|mot|kata|neno)s?$/i],
  ['gloss', /^(gloss|short( ?(meaning|definition))?|brief|summary|meaning|significado|sens|arti|maana)$/i],
  ['body', /^(definition|full ?(meaning|definition)|explanation|description|details?|body|definici[oó]n|defini[cç][aã]o|d[eé]finition|penjelasan)$/i],
  ['match', /^(other ?forms?|forms?|synonyms?|alias(es)?|variants?|also)$/i],
  ['question', /^(questions?|pregunta|pergunta|swali|pertanyaan)$/i],
  ['answer', /^(answers?|response|respuesta|resposta|r[eé]ponse|jawaban|jibu)$/i],
  ['quote', /^(quote|phrase|snippet|words|cita|citation|gl ?quote|original ?quote)$/i],
  ['title', /^(title|name|heading|t[ií]tulo|titre|judul|nombre)$/i],
  ['text', /^(text|notes?|content|body|comment(ary)?|html|markdown|message|nota|contenido|conte[uú]do|contenu|isi|catatan|(content|body|text|notes?)[._ ](rendered|html|text|value|markdown|body))$/i],
  ['picture', /^(picture|image|photo|illustration|imagen|imagem|gambar)s?(\W?(file|name|url|src))?$/i],
  ['video', /^(video|film)s?(\W?(file|name|url|src))?$/i],
  ['recording', /^(audio|recording|sound|mp3)s?(\W?(file|name|url|src))?$/i],
  ['id', /^(id|_id|uuid|key|number|no\.?|#)$/i]
];
const tidy = (c: string) => c.replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim();

/** "en-GB" and "eng" are both "en": a dictionary writes the short code, and the rules the long one. */
const tongue = (code: string): string => { try { return Intl.getCanonicalLocales(code)[0]!.split('-')[0]!; } catch { return code.toLowerCase(); } };
const sameTongue = (a: string, b: string): boolean => tongue(a) === tongue(b);

/** What a table's rows are, by its columns' names and what they hold. Null when nothing says. */
export function guessTable(f: SourceFile, names: BookNames, language: string): TableRule {
  const lexicon = f.lexicon?.find((l) => sameTongue(l.language, language)) ?? f.lexicon?.[0];
  if (lexicon) return { files: f.path, makes: 'key_words', columns: lexicon.columns };
  const columns = f.columns ?? [];
  const rows = f.parts.filter((p): p is RowPart => p.kind === 'row').slice(0, 60);
  const cells = (i: number) => rows.map((r) => r.cells[i] ?? '').filter(Boolean);
  const share = (i: number, test: (c: string) => boolean) => { const c = cells(i); return c.length ? c.filter(test).length / c.length : 0; };
  const found = new Map<string, number>();
  const claim = (field: string, i: number) => { if (!found.has(field) && ![...found.values()].includes(i)) found.set(field, i); };
  // One name of a column says it when the whole does not: "title.rendered", "article.title".
  const pieces: ((c: string) => string)[] = [(c) => c, (c) => c.split('.').pop()!, (c) => c.split('.')[0]!];
  for (const piece of pieces) {
    for (const [field, re] of HEADS) {
      const i = columns.findIndex((c, j) => ![...found.values()].includes(j) && re.test(tidy(piece(c))) && cells(j).length > 0);
      if (i >= 0) claim(field, i);
    }
  }
  const isRef = (c: string) => { const r = names.find(c.slice(0, 80)); return !!r && c.length < 80; };
  const refAt = found.get('ref');
  if (refAt === undefined || share(refAt, isRef) < 0.3) {
    found.delete('ref');
    const i = columns.findIndex((_c, j) => share(j, isRef) >= 0.5);
    if (i >= 0) {
      // "Luke 10:25-37 Who is my neighbor?" is both the place and the title.
      const both = found.get('title') === i && share(i, (c) => c.trim().split(/\s+/).length >= 4) >= 0.5;
      for (const [k, v] of found) if (v === i && !(both && k === 'title')) found.delete(k);
      found.set('ref', i);
    }
  }
  const length = (i: number) => { const c = cells(i); return c.length ? c.reduce((n, x) => n + x.length, 0) / c.length : 0; };
  const free = () => columns.map((_c, i) => i).filter((i) => ![...found.values()].includes(i)).sort((a, b) => length(b) - length(a));
  const pick = (fields: Partial<Record<TableField, string | undefined>>) => Object.fromEntries(Object.entries(fields)
    .flatMap(([k, from]) => { const i = found.get(from ?? k); return i === undefined ? [] : [[k, columns[i]!]]; })) as TableRule['columns'];
  const files = f.path;

  if (found.has('term') && !found.has('question')) {
    if (!found.has('gloss') && !found.has('body')) { const [i] = free(); if (i !== undefined && length(i) > 8) found.set('gloss', i); }
    const all = pick({ id: 'id', term: 'term', gloss: 'gloss', body: 'body', match: 'match', ref: 'ref', picture: 'picture', video: 'video', recording: 'recording' });
    if (!all.gloss && all.body) { all.gloss = all.body; delete all.body; }
    if (!all.body && found.has('text')) all[all.gloss ? 'body' : 'gloss'] = columns[found.get('text')!]!;
    return { files, makes: 'key_words', columns: all };
  }
  if (!found.has('text')) { const i = found.get('body') ?? free()[0]; if (i !== undefined && length(i) > 12) { found.delete('body'); found.set('text', i); } }
  if (found.has('question') && found.has('ref')) return { files, makes: 'questions', columns: pick({ ref: 'ref', id: 'id', text: 'question', answer: 'answer', quote: 'quote' }) };
  if (found.has('text')) {
    const i = found.get('text')!;
    const long = share(i, (c) => /<h[1-6]\b/i.test(c) || /^#{1,6} /m.test(c)) >= 0.4 || (length(i) > 1500 && share(i, looksLikeHtml) > 0.4);
    // A title may be what names the passage: "Luke 10:25-37 Who is my neighbor?".
    if (!found.has('ref') && found.has('title') && share(found.get('title')!, (c) => !!names.find(c)) >= 0.5) {
      const columnsOf = pick({ id: 'id', title: 'title', text: 'text' });
      return { files, makes: long ? 'guides' : 'notes', columns: { ...columnsOf, ref: columnsOf.title! } };
    }
    if (long || !found.has('ref')) return { files, makes: long ? 'guides' : 'none', columns: long ? pick({ id: 'id', ref: 'ref', title: 'title', text: 'text', recording: 'recording' }) : {} };
    return { files, makes: 'notes', columns: pick({ ref: 'ref', id: 'id', title: 'title', text: 'text', quote: 'quote' }) };
  }
  return { files, makes: 'none', columns: {} };
}

/** Files of a kind go by one rule: the folder's, when the upload has folders that differ, else all of them. */
function groups(files: readonly SourceFile[]): { files: string; of: SourceFile[] }[] {
  const dirs = new Map<string, SourceFile[]>();
  for (const f of files) { const d = f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : ''; dirs.set(d, [...(dirs.get(d) ?? []), f]); }
  return [...dirs].map(([d, of]) => ({ files: d ? `${d}/*` : '*', of })).sort((a, b) => b.files.length - a.files.length);
}

export function guessRules(files: readonly SourceFile[], names: BookNames, language: string): ContentRules {
  const rules = emptyRules(language);
  const docs = files.filter((f) => f.kind === 'document' && !f.problem);
  const made = groups(docs).map((g): DocumentRule => {
    const all = g.of.map(texts);
    return { files: g.files, makes: 'guides', steps: guessSteps(all), paragraphs: guessParagraphs(all) };
  });
  // Folders whose rules are the same need one rule.
  const same = made.every((r) => JSON.stringify({ ...r, files: '' }) === JSON.stringify({ ...made[0]!, files: '' }));
  rules.documents = same || !made.length ? [made[0] ? { ...made[0], files: '*' } : { files: '*', makes: 'guides', steps: { at: 'heading', level: 1 }, paragraphs: [] }] : made;
  rules.tables = files.filter((f) => f.kind === 'table' && !f.problem).map((f) => guessTable(f, names, language));
  const terms = new Set(rules.tables.filter((t) => t.makes === 'key_words').flatMap((t) => {
    const f = files.find((x) => x.path === t.files);
    const i = f?.columns?.indexOf(t.columns.term ?? '') ?? -1;
    return i < 0 ? [] : f!.parts.flatMap((p) => (p.kind === 'row' && p.cells[i] ? [sameWords(p.cells[i])] : []));
  }));
  if (terms.size && docs.some((f) => texts(f).some((p) => [...plainWords(p.text).matchAll(/([\p{L}\p{M}'’-]+)\*/gu)].some((m) => terms.has(sameWords(m[1]!)))))) rules.wordMark = '*';
  return rules;
}
