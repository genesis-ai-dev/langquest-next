// The pure side of Bring in our own content (docs/own-content.md): which
// files are given, what a part looks like on the preview, and the changes an
// admin makes to the saved rules. The reading, making and counting is
// packages/own-content's.
import { validateDoc } from '@langquest-next/core';
import {
  documentRuleFor, fileName, fits, kindOfFile, tableRuleFor, type BibleBook, type BiblePiece, type BibleProblem, type BibleRule, type Built, type BuiltGuide, type ContentDocs, type ContentRules, type CountGroup, type CountKind, type DocumentRule, type FileKind, type GivenFile,
  type ParatextProject, type Place, type Shown, type SourceFile, type SourcePart, type TableField, type TableRule, type TextPart
} from '@langquest-next/own-content';
import { studySections } from '../study/text';

/** Files given again take the place of the ones with their path. */
export function addGiven(was: readonly GivenFile[], more: readonly GivenFile[]): GivenFile[] {
  const now = new Map(was.map((g) => [g.path, g]));
  for (const g of more) now.set(g.path, g);
  return [...now.values()].sort((a, b) => a.path.localeCompare(b.path, 'en', { numeric: true }));
}

/** The files by kind, for the list before the preview. */
export function givenGroups(given: readonly GivenFile[]): { kind: FileKind; files: GivenFile[] }[] {
  const order: FileKind[] = ['bible', 'document', 'table', 'picture', 'recording', 'video', 'other'];
  return order.map((kind) => ({ kind, files: given.filter((g) => kindOfFile(g.path) === kind) })).filter((g) => g.files.length > 0);
}
export const givenBytes = (given: readonly GivenFile[]): number => given.reduce((n, g) => n + g.bytes, 0);

// ---- stored files in the preview -------------------------------------------------------------

/** Where the preview's documents say a file of the upload is, until it is published and has its own name. */
const HERE = 'https://own-content.invalid/';
export const hereUrl = (path: string): string => (/^https:\/\//.test(path) ? path : HERE + encodeURIComponent(path));
export const pathOfUrl = (url: string | undefined): string | undefined => (url?.startsWith(HERE) ? decodeURIComponent(url.slice(HERE.length)) : url);

/**
 * The guides that the library takes, and why it would refuse the others: the
 * count and the publishing both leave those out, so one long guide does not
 * stop the rest, and the count shows its parts as not included.
 */
export function takenGuides(docs: ContentDocs): { docs: ContentDocs; refused: string[] } {
  const refused: string[] = [];
  const guides = docs.guides.filter((g) => { const no = validateDoc(g.doc); if (no) refused.push(no); return !no; });
  return { docs: { ...docs, guides }, refused };
}

// ---- the same number beside a part in the file and in the app ----------------------------------

/** For one step: each section the app shows, by its id, to the block it came from (from 0). */
export function blockOfSection(guide: BuiltGuide, step: number, text: string): Map<string, number> {
  const out = new Map<string, number>();
  const sections = studySections(text);
  let at = 0;
  (guide.steps[step]?.blocks ?? []).forEach((b, i) => {
    const n = studySections(b.md).length;
    for (const s of sections.slice(at, at + n)) out.set(s.id, i);
    at += n;
  });
  return out;
}

export interface FilePart { part: SourcePart; /** Its block in the step shown, from 0. */ block?: number; status: 'here' | 'other_step' | 'out' | 'left_out' }

/** The parts of the guide's file, each with where it went. */
export function fileParts(parts: readonly SourcePart[], built: Built, guide: BuiltGuide, step: number): FilePart[] {
  return parts.map((part): FilePart => {
    const t = built.trace.get(part.id) ?? (part.kind === 'media' ? built.trace.get(part.file) : undefined);
    if (!t || 'out' in t) return { part, status: t && (t.out === 'left_out' || t.out === 'page_edge') ? 'left_out' : 'out' };
    if (t.to !== 'guide' || t.key !== guide.key || t.step !== step) return { part, status: 'other_step' };
    return { part, status: 'here', ...(t.block !== undefined ? { block: t.block } : {}) };
  });
}

/** From the step's first part to its last, with what stands between: the piece of the file to look at beside it. */
export function stepParts(parts: readonly FilePart[]): FilePart[] {
  const first = parts.findIndex((p) => p.status === 'here');
  if (first < 0) return [];
  const last = parts.length - 1 - [...parts].reverse().findIndex((p) => p.status === 'here');
  return parts.slice(first, last + 1);
}

/** The recordings, pictures and videos of a step that stand in no document: files beside it. */
export function besideFiles(built: Built, guide: BuiltGuide, step: number, inFile: ReadonlySet<string>): string[] {
  return [...built.trace].flatMap(([id, t]) => ('to' in t && t.to === 'guide' && t.key === guide.key && t.step === step && kindOfFile(id) !== 'other' && !id.includes('#') && !inFile.has(id)
    && ['recording', 'picture', 'video'].includes(kindOfFile(id)) ? [id] : []));
}

// ---- looks: the paragraphs that share a style or a first word ------------------------------------

export interface Look { style?: string; starts?: string; as: Shown | null; count: number; example: string }

const plain = (s: string) => s.replace(/\*\*/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');

/** Each look in a file, with what it shows as now (null: as the file has it). */
export function looksOf(parts: readonly SourcePart[], rule: DocumentRule | undefined): Look[] {
  const texts = parts.filter((p): p is TextPart => p.kind === 'text' && p.place !== 'page_edge');
  const out = new Map<string, Look>();
  for (const r of rule?.paragraphs ?? []) {
    if (r.starts === undefined) continue;
    const of = texts.filter((p) => plain(p.text).toLowerCase().startsWith(r.starts!.toLowerCase()));
    if (of.length) out.set(`starts ${r.starts}`, { starts: r.starts, as: r.as, count: of.length, example: plain(of[0]!.text) });
  }
  for (const p of texts) {
    if (!p.style || p.style === 'Title' || p.level !== undefined) continue;
    const key = `style ${p.style}`;
    const had = out.get(key);
    if (had) had.count++;
    else out.set(key, { style: p.style, as: rule?.paragraphs.find((r) => r.style === p.style && r.starts === undefined)?.as ?? null, count: 1, example: plain(p.text) });
  }
  return [...out.values()].sort((a, b) => b.count - a.count);
}

/** The words before a colon that a paragraph starts with ("Culture:"), a look to choose by. */
export const startOf = (text: string): string | null => /^([\p{L}\p{M}][\p{L}\p{M} ]{1,30}:)\s/u.exec(plain(text))?.[1] ?? null;

// ---- changes to the rules ---------------------------------------------------------------------------

const atFile = (rules: ContentRules, path: string, change: (r: DocumentRule) => DocumentRule): ContentRules => {
  const at = rules.documents.findIndex((r) => fits(r.files, path));
  if (at < 0) return { ...rules, documents: [change({ files: path, makes: 'guides', steps: { at: 'none' }, paragraphs: [] }), ...rules.documents] };
  return { ...rules, documents: rules.documents.map((r, i) => (i === at ? change(r) : r)) };
};

export const setSteps = (rules: ContentRules, path: string, steps: DocumentRule['steps']): ContentRules => atFile(rules, path, (r) => ({ ...r, steps }));

/** Show every paragraph of a look another way; null: as the file has it. */
export function setLook(rules: ContentRules, path: string, look: Pick<Look, 'style' | 'starts'>, as: Shown | null): ContentRules {
  return atFile(rules, path, (r) => {
    const rest = r.paragraphs.filter((p) => !(p.style === look.style && p.starts === look.starts));
    if (!as) return { ...r, paragraphs: rest };
    const now = { ...(look.style !== undefined ? { style: look.style } : {}), ...(look.starts !== undefined ? { starts: look.starts } : {}), as };
    // Words first: "Question:" says more than the color of its box.
    return { ...r, paragraphs: look.starts !== undefined ? [now, ...rest] : [...rest, now] };
  });
}

/** Put a part or a file somewhere by hand; null takes that back. */
export function setPlace(rules: ContentRules, id: string, place: Place | null): ContentRules {
  const places = { ...rules.places };
  if (place) places[id] = place; else delete places[id];
  return { ...rules, places, leaveOut: rules.leaveOut.filter((x) => x !== id) };
}

/** What leaving out a group names: a Bible's book by its file, when that is why none of it is in the app, else each part. */
export const idsToLeaveOut = (g: Pick<CountGroup, 'reason' | 'parts'>): string[] =>
  [...new Set(g.parts.map((p) => (g.reason === 'no_book' || g.reason === 'same_book' ? p.file : p.id)))];

export const leaveOut = (rules: ContentRules, ids: readonly string[]): ContentRules => ({ ...rules, leaveOut: [...new Set([...rules.leaveOut, ...ids])] });
export function bringBack(rules: ContentRules, ids: readonly string[]): ContentRules {
  const back = new Set(ids);
  return { ...rules, leaveOut: rules.leaveOut.filter((x) => !back.has(x)), places: Object.fromEntries(Object.entries(rules.places).filter(([k, p]) => !(back.has(k) && p.as === 'leave_out'))) };
}

export function setTable(rules: ContentRules, f: Pick<SourceFile, 'path' | 'columns'>, change: Partial<TableRule>): ContentRules {
  const now = tableRuleFor(rules, f);
  const at = now ? rules.tables.indexOf(now) : -1;
  if (at < 0) return { ...rules, tables: [...rules.tables, { files: f.path, makes: 'none', columns: {}, ...change }] };
  return { ...rules, tables: rules.tables.map((r, i) => (i === at ? { ...r, ...change } : r)) };
}

/** A column for a field; none takes the field away. A column holds one field. */
export function setColumn(rules: ContentRules, f: Pick<SourceFile, 'path' | 'columns'>, field: TableField, column: string | null): ContentRules {
  const columns = Object.fromEntries(Object.entries(tableRuleFor(rules, f)?.columns ?? {}).filter(([k, c]) => k !== field && (c !== column || field === 'ref' || k === 'ref')));
  return setTable(rules, f, { columns: column ? { ...columns, [field]: column } : columns });
}

export const stepRuleOf = (rules: ContentRules, path: string): DocumentRule['steps'] => documentRuleFor(rules, path)?.steps ?? { at: 'none' };

/** The heading levels a file has, for where its steps may start. */
export const levelsIn = (parts: readonly SourcePart[]): number[] =>
  [...new Set(parts.flatMap((p) => (p.kind === 'text' && p.level !== undefined && p.style !== 'Title' ? [p.level] : [])))].sort();

// ---- the color bar -----------------------------------------------------------------------------------

/** What a red or amber group can be given: a passage, a place in a guide, or nothing. */
export function fixFor(g: Pick<CountGroup, 'reason' | 'kind'>): 'passage' | 'place' | null {
  if (g.reason === 'no_passage') return 'passage';
  return g.reason === 'no_place' && (g.kind === 'picture' || g.kind === 'recording' || g.kind === 'video') ? 'place' : null;
}

/** What to give a passage: a document once, however many of its paragraphs wait; a row of a table by itself. */
export function toPlace(g: CountGroup): { id: string; label: string }[] {
  if (g.kind === 'text') return [...new Map(g.parts.map((p) => (p.id.includes('#r') && kindOfFile(p.file) === 'table' ? [p.id, p.label] : [p.file, fileName(p.file)]))).entries()].map(([id, label]) => ({ id, label }));
  return g.parts.map((p) => ({ id: p.id, label: p.label }));
}

export const COUNTED: readonly CountKind[] = ['verse', 'bible_note', 'bible_heading', 'text', 'picture', 'recording', 'note', 'key_word', 'video', 'file'];

/** Widths of the bar's colors, each wide enough to click however few its parts are. */
export function barShares(by: { in: number; changed: number; out: number; left_out: number }): { status: 'in' | 'changed' | 'out' | 'left_out'; count: number; share: number }[] {
  const total = by.in + by.changed + by.out + by.left_out;
  const some = (['in', 'changed', 'out', 'left_out'] as const).filter((s) => by[s] > 0).map((status) => ({ status, count: by[status], share: Math.max(by[status] / Math.max(total, 1), 0.05) }));
  const sum = some.reduce((n, s) => n + s.share, 0);
  return some.map((s) => ({ ...s, share: s.share / sum }));
}

// ---- where the preview is ------------------------------------------------------------------------------

export type PreviewTab = 'bible' | 'guides' | 'notes' | 'questions' | 'words';
/** `ref`: the guide's passage, so it stays in front when a change adds a guide before it. */
export interface PreviewPlace { tab: PreviewTab; guide: number; ref?: string; step: number; /** The Bible's book and chapter in front. */ book?: string; chapter?: number; /** The verse to bring into view. */ verse?: number }
export const PREVIEW_START: PreviewPlace = { tab: 'bible', guide: 0, step: 0 };
export function guideAt(at: PreviewPlace, guides: readonly { ref: string }[]): number {
  const i = at.ref ? guides.findIndex((g) => g.ref === at.ref) : -1;
  return i >= 0 ? i : Math.max(0, Math.min(at.guide, guides.length - 1));
}

// ---- a Bible ---------------------------------------------------------------------------------------------

/** A chapter as the file has it, in lines: a new one at each paragraph and each verse, a note after the line it stands in. */
export interface FileLine { marker: string; pieces: BiblePiece[] }
export function chapterLines(book: BibleBook, chapter: number): FileLine[] {
  const out: FileLine[] = [];
  let verse = -1;
  for (const p of book.pieces) {
    if (p.chapter !== chapter) continue;
    const last = out.at(-1);
    const beside = p.kind === 'footnote' || p.kind === 'reference' || p.kind === 'caption';
    // The words of a line go on after a note in it.
    if (last && (beside || (last.marker === p.marker && p.kind === 'verse' && p.verse === verse && !p.starts))) last.pieces.push(p);
    else out.push({ marker: p.marker, pieces: [p] });
    if (!beside) verse = p.verse;
  }
  return out;
}

/** The chapters of a book to go through: those with a verse, and any other the file has words in. */
export const chaptersIn = (book: BibleBook): number[] => [...new Set([...book.chapters.map((c) => c.chapter), ...book.pieces.flatMap((p) => (p.chapter ? [p.chapter] : []))])].sort((a, b) => a - b);

/** What to look at in a book, what is surely wrong first. */
export const problemsOf = (book: BibleBook): BibleProblem[] => [...book.problems].sort((a, b) => Number(a.severity === 'look') - Number(b.severity === 'look'));

/** The project's own words for the publish page: the first Paratext project given. */
export const projectOf = (files: readonly SourceFile[]): ParatextProject | undefined => files.find((f) => f.project)?.project;

/** A short name from a longer one: "Hope Bible Network" is HBN. */
export function shortName(name: string): string {
  const words = name.split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
  return (words.length > 1 ? words.map((w) => [...w][0]!).join('') : [...(words[0] ?? '')].slice(0, 4).join('')).toUpperCase().slice(0, 8);
}

export const setBible = (rules: ContentRules, change: BibleRule): ContentRules => {
  const bible = Object.fromEntries(Object.entries({ ...rules.bible, ...change }).filter(([, v]) => v)) as BibleRule;
  const { bible: _was, ...rest } = rules;
  return Object.keys(bible).length ? { ...rest, bible } : rest;
};
