/**
 * What the assistant sees and what it may change (docs/own-content.md). It
 * never makes content: it reads an outline of the organization's files, a
 * sample of each kind with what our code made of them, and answers with a
 * change to the rules. Our code runs the rules, and counts again.
 *
 * The app writes the outline in the browser (`outline`) and puts the answer
 * into the rules (`withChange`); the Worker asks the model.
 */
import type { Built } from './build';
import { countGroups, type Count } from './count';
import { plainWords } from './inline';
import type { BookNames } from './passages';
import { documentRuleFor, tableRuleFor, type ContentRules, type DocumentRule, type Place, type TableRule } from './rules';
import { looseSounds } from './otherUpload';
import { fileName, type RowPart, type SourceFile, type SourcePart, type TextPart } from './source';

/** The outline at most: about 15,000 tokens, whatever was given. */
export const OUTLINE_CHARS = 45_000;
const PARTS = 60, WORDS = 110, SAMPLES = 2, ROWS = 3, NAMES = 40, GROUPS = 25;

const cut = (s: string, max = WORDS) => { const w = plainWords(s).replace(/\s+/g, ' ').trim(); return w.length > max ? `${w.slice(0, max - 1)}…` : w; };

/** One part on a line: what it looks like, what it became, its first words. */
function line(p: SourcePart, built: Built, ids: boolean): string {
  if (p.kind === 'row') return `row ${JSON.stringify(p.cells.map((c) => cut(c)))}`;
  const t = built.trace.get(p.id) ?? (p.kind === 'media' ? built.trace.get(p.file) : undefined);
  const went = !t || 'out' in t ? `NOT IN APP (${t && 'out' in t ? t.out : 'not_shown'})` : t.to === 'guide' ? `step ${(t.step ?? 0) + 1}` : t.to;
  const id = ids ? ` id=${p.id}` : '';
  if (p.kind === 'media') return `[file ${fileName(p.file)}] -> ${went}${id}`;
  const looks = [p.level !== undefined ? `h${p.level}` : '', p.style ? `style=${JSON.stringify(p.style)}` : '', p.bold ? 'bold' : '', p.list ? `${p.list} list` : '', p.place ?? ''].filter(Boolean).join(' ');
  return `[${looks || 'plain'}] -> ${went}${id}: ${cut(p.text)}`;
}

/** Documents that look alike: by the rule they go by and the looks they have, the largest group first. */
function alike(docs: readonly SourceFile[], rules: ContentRules): SourceFile[][] {
  const by = new Map<string, SourceFile[]>();
  for (const f of docs) {
    const looks = [...new Set(f.parts.flatMap((p) => (p.kind === 'text' ? [p.level !== undefined ? `h${p.level}` : p.style ?? ''] : [])))].sort().join('|');
    const key = `${rules.documents.indexOf(documentRuleFor(rules, f.path)!)}/${looks}`;
    by.set(key, [...(by.get(key) ?? []), f]);
  }
  return [...by.values()].sort((a, b) => b.length - a.length);
}

/** Every look the documents have, how often and an example, so a rule can name it though no sample shows it. */
function looks(docs: readonly SourceFile[]): string[] {
  const out = new Map<string, { n: number; example: string }>();
  for (const p of docs.flatMap((f) => f.parts).filter((x): x is TextPart => x.kind === 'text' && x.place !== 'page_edge')) {
    const start = /^([\p{L}\p{M}][\p{L}\p{M} ]{1,30}:)\s/u.exec(plainWords(p.text))?.[1];
    for (const key of [p.level !== undefined ? `heading ${p.level}` : p.style ? `style ${JSON.stringify(p.style)}` : p.bold ? 'bold' : null, start ? `starts ${JSON.stringify(start)}` : null]) {
      if (!key) continue;
      const had = out.get(key);
      if (had) had.n++; else out.set(key, { n: 1, example: cut(p.text, 60) });
    }
  }
  return [...out].sort((a, b) => b[1].n - a[1].n).slice(0, NAMES).map(([k, v]) => `${k}: ${v.n} times, as "${v.example}"`);
}

const some = (list: readonly string[], max = NAMES) => `${list.slice(0, max).join('; ')}${list.length > max ? `; and ${list.length - max} more` : ''}`;

/**
 * The files, the rules now and what they made, in words a model reads.
 * `open`: the file (and step, from 0) the admin has in front of them, which
 * is shown first and with its parts' ids, so "this picture" can be found.
 * `has`: what the organization has already (`whatOrgHas`).
 */
export function outline(files: readonly SourceFile[], rules: ContentRules, made: { built: Built; count: Count }, open?: { file: string; step?: number }, has: readonly string[] = []): string {
  const { built, count } = made;
  const docs = files.filter((f) => f.kind === 'document' && !f.problem);
  const tables = files.filter((f) => f.kind === 'table' && !f.problem);
  const out: string[] = [];
  let left = OUTLINE_CHARS;
  const say = (s: string) => { if (s.length + 1 <= left) { out.push(s); left -= s.length + 1; } };

  say('# The rules now');
  // What was put somewhere by hand is told as a number: it can be thousands, and stays as it is.
  say(JSON.stringify({ documents: rules.documents, tables: rules.tables, wordMark: rules.wordMark ?? '' }));
  say(`Put somewhere by hand: ${Object.keys(rules.places).length}. Left out by hand: ${rules.leaveOut.length}.`);
  say('# What they made');
  say(`${count.total} parts in ${count.files} files: ${count.by.in} in the app, ${count.by.changed} in the app but changed, ${count.by.out} not in the app, ${count.by.left_out} left out.`);
  say(`${built.guides.length} guides, ${built.notes.length} notes, ${built.questions.length} questions, ${built.words.length} key words.`);
  for (const g of built.guides.slice(0, 12)) say(`guide "${cut(g.title, 80)}" about ${g.ref}, steps: ${some(g.steps.map((s) => cut(s.title, 50)), 12)}`);
  for (const g of countGroups(count, 'out').slice(0, GROUPS)) {
    say(`not in the app, ${g.reason}: ${g.parts.length} ${g.kind}, as ${g.parts.slice(0, 4).map((p) => `"${cut(p.label, 60)}" id=${p.id}`).join('; ')}`);
  }
  for (const g of countGroups(count, 'changed').slice(0, 8)) say(`changed, ${g.reason}${g.detail ? ` (${g.detail})` : ''}: ${g.parts.length} ${g.kind}`);

  const show = (f: SourceFile, ids: boolean, from = 0) => {
    say(`## ${f.path}${from ? `, from part ${from + 1}` : ''}`);
    for (const p of f.parts.slice(from, from + PARTS)) say(line(p, built, ids));
    if (f.parts.length > from + PARTS) say(`and ${f.parts.length - from - PARTS} more parts`);
  };
  const front = files.find((f) => f.path === open?.file) ?? files.find((f) => f.parts.some((p) => p.id === open?.file));
  if (front?.kind === 'document') {
    // From where the step on screen starts, a little before it.
    const at = open?.step === undefined ? 0 : front.parts.findIndex((p) => { const t = built.trace.get(p.id); return !!t && 'to' in t && t.step === open.step; });
    say(`# In front of the admin now${open?.step === undefined ? '' : `: step ${open.step + 1}`}`);
    show(front, true, Math.max(0, at - 3));
  }
  if (tables.length) say('# Tables');
  for (const f of tables.slice(0, 20)) {
    const rows = f.parts.filter((p): p is RowPart => p.kind === 'row');
    say(`## ${f.path}: ${rows.length} rows, makes ${tableRuleFor(rules, f)?.makes ?? 'none'}\ncolumns ${JSON.stringify(f.columns ?? [])}`);
    for (const r of rows.slice(0, ROWS)) say(line(r, built, false));
  }
  if (docs.length) {
    say(`# Documents: ${docs.length}`);
    say(some(docs.map((f) => f.path)));
    say(`Looks in them:\n${looks(docs).join('\n')}`);
    for (const g of alike(docs, rules).slice(0, 8)) for (const f of g.filter((x) => x !== front).slice(0, SAMPLES)) show(f, false);
  }
  const loose = files.filter((f) => (f.kind === 'picture' || f.kind === 'recording' || f.kind === 'video') && !f.inside);
  if (loose.length) say(`# Pictures, recordings and videos beside them: ${loose.length}\n${some(loose.map((f) => `${f.path}${'out' in (built.trace.get(f.path) ?? { out: 1 }) ? ' (NOT IN APP)' : ''}`), 80)}`);
  const books = files.filter((f) => f.bible);
  if (books.length) say(`# Books of a Bible: ${books.length}. They become the organization's Bible by themselves\n${some(books.map((f) => `${f.path} (${f.bible!.code || 'no code'})`), 20)}`);
  const sounds = looseSounds(files, built);
  if (sounds.length) say(`# Sound files with no guide or key word: ${sounds.length}. Our code thinks they can be a team's own recordings, for the other upload\n${some(sounds, 20)}`);
  if (has.length) { say('# What the organization has in LangQuest now'); for (const h of has) say(h); }
  const unread = files.filter((f) => f.problem);
  if (unread.length) say(`# Files that cannot be read\n${some(unread.map((f) => `${f.path} (${f.problem})`), 20)}`);
  return out.join('\n');
}

/** What the assistant answers with: the whole lists of rules when they change, and what it puts, leaves out or brings back by hand. */
export interface RulesChange {
  documents: DocumentRule[];
  tables: TableRule[];
  wordMark: string;
  places: ({ id: string } & Place)[];
  leaveOut: string[];
  bringBack: string[];
}

/** The rules with the assistant's change in them. A place it gives for something that is not among the files is left; a passage it wrote in words is found as an admin's is. */
export function withChange(rules: ContentRules, change: RulesChange, files: readonly SourceFile[], names: BookNames): ContentRules {
  const known = new Set(files.flatMap((f) => [f.path, ...f.parts.map((p) => p.id)]));
  const places = { ...rules.places };
  for (const { id, ref, guide, ...rest } of change.places) {
    if (!known.has(id)) continue;
    const at = ref ? names.find(ref)?.ref : undefined, in_ = guide ? names.find(guide)?.ref : undefined;
    // A place with none of what it needs is no place.
    if ((ref && !at) || (guide && !in_)) continue;
    places[id] = { ...rest, ...(at ? { ref: at } : {}), ...(in_ ? { guide: in_ } : {}) };
  }
  const back = new Set(change.bringBack);
  const { wordMark: _mark, ...kept } = rules;
  return {
    ...kept, documents: change.documents, tables: change.tables, ...(change.wordMark ? { wordMark: change.wordMark } : {}), places,
    leaveOut: [...new Set([...rules.leaveOut.filter((x) => !back.has(x)), ...change.leaveOut.filter((x) => known.has(x))])]
  };
}
