/**
 * Is all of it in the app? Every part of every file that was given is looked
 * up in the documents the app will show, word by word, whatever the rules or
 * the assistant said about it: a part counts as in the app only when its own
 * words (or its own file) are found there. Our code counts; nobody else does.
 */
import { plainWords, sameWords } from './inline';
import { shownIn, type ContentDocs } from './docs';
import type { Built, ChangeReason, OutReason, Trace } from './build';
import { looksLikeHtml, htmlParts } from './readText';
import { tableRuleFor, type ContentRules } from './rules';
import { fileName, INSIDE, kindOfFile, type RowPart, type SourceFile, type SourcePart, type TextPart } from './source';

export type CountKind = 'verse' | 'bible_note' | 'bible_heading' | 'text' | 'picture' | 'recording' | 'video' | 'note' | 'key_word' | 'file';
export const COUNT_KINDS: readonly CountKind[] = ['verse', 'bible_note', 'bible_heading', 'text', 'picture', 'recording', 'note', 'key_word', 'video', 'file'];
/**
 * `left_out`: an admin said so, or it is there for a printed page or a program (a page's number, a Bible's
 * footnotes and headings, a file Paratext keeps for itself): neither missing nor in the app.
 */
export type CountStatus = 'in' | 'changed' | 'out' | 'left_out';

export interface CountedPart {
  /** The part's id, or a picture's, recording's, video's or unread file's path: what `leaveOut` and `places` name. */
  id: string;
  file: string;
  kind: CountKind;
  /** Its first words, or its file's name. */
  label: string;
  status: CountStatus;
  reason?: OutReason | ChangeReason;
  /** The columns not shown. */
  detail?: string;
}

const ASIDE: ReadonlySet<OutReason> = new Set(['left_out', 'page_edge', 'verses_only', 'blank_book', 'helper']);

export interface Count {
  parts: CountedPart[];
  files: number;
  total: number;
  by: Record<CountStatus, number>;
  kinds: Record<CountKind, Record<CountStatus, number>>;
}

const zero = (): Record<CountStatus, number> => ({ in: 0, changed: 0, out: 0, left_out: 0 });
const short = (s: string) => { const w = plainWords(s).replace(/\s+/g, ' ').trim(); return w.length > 90 ? `${w.slice(0, 88).trimEnd()}…` : w; };

/** The words of each document, once, spaces at both ends so a word is found whole. */
class Shown {
  private readonly words = new Map<string, string>();
  readonly files = new Set<string>();
  constructor(docs: ContentDocs, fileOf: (ref: { url?: string; hash?: string } | undefined) => string | undefined) {
    const add = (key: string, texts: string[]) => this.words.set(key, ` ${texts.map((t) => sameWords(readAs(t))).join(' ')} `);
    const file = (ref: { url?: string; hash?: string } | undefined) => { const f = fileOf(ref); if (f) this.files.add(f); };
    for (const b of docs.bible) for (const c of b.doc.chapters) for (const [verse, , text] of c.verses ?? []) this.words.set(`bible/${b.doc.book} ${c.chapter}:${verse}`, text.replace(/\s+/g, ' '));
    for (const g of docs.guides) {
      add(`guide/${g.ref}`, shownIn(g.doc));
      for (const s of g.doc.steps) file(s.audio);
      for (const r of g.doc.resources) {
        // A picture shows in the step whose text opens it.
        const opened = g.doc.steps.some((s) => s.text.includes(`(#${r.ref})`));
        if (opened) for (const m of r.media ?? []) file(m.file);
      }
    }
    for (const b of [...docs.notes, ...docs.questions]) for (const r of b.rows) add(`note/${b.book}/${r.id}`, shownIn(r));
    for (const w of docs.words) { add(`word/${w.id}`, shownIn(w)); file(w.audio); for (const m of w.media ?? []) file(m); }
  }
  /** Scripture is looked up letter by letter: its marks and signs are the text too. */
  hasVerse(key: string, words: string): boolean { return !!this.words.get(key)?.includes(words.replace(/\s+/g, ' ')); }
  has(key: string, words: string): boolean { const w = sameWords(words); return !w || !!this.words.get(key)?.includes(` ${w} `); }
}

/** Markdown as its words, block marks too ("> [!note] …", "### …"). */
const readAs = (md: string) => md.split('\n').map((l) => plainWords(l.replace(/^\s*(#{1,6}\s+|[-*]\s+|\d+\.\s+|>\s?(\[![^\]]*\]\s*)?)/, ''))).join(' ');

export function countContent(files: readonly SourceFile[], rules: ContentRules, built: Built, docs: ContentDocs, fileOf: (ref: { url?: string; hash?: string } | undefined) => string | undefined): Count {
  const shown = new Shown(docs, fileOf);
  const parts: CountedPart[] = [];
  const add = (c: CountedPart) => { parts.push(c); };
  const outOf = (t: Extract<Trace, { out: OutReason }>): Pick<CountedPart, 'status' | 'reason'> =>
    (ASIDE.has(t.out) ? { status: 'left_out', reason: t.out } : t.out === 'copy' ? { status: 'in' } : { status: 'out', reason: t.out });
  const textPart = (file: string, p: TextPart) => {
    const t = built.trace.get(p.id);
    const base = { id: p.id, file, kind: 'text' as const, label: short(p.text) };
    if (!t || 'out' in t) { add({ ...base, ...outOf(t && 'out' in t ? t : { out: 'not_shown' }) }); return; }
    let words = sameWords(plainWords(p.text));
    const dropped = t.dropped ? sameWords(t.dropped) : '';
    if (dropped && words.startsWith(dropped)) words = words.slice(dropped.length).trim();
    if (!shown.has(`${t.to}/${t.key}`, words)) add({ ...base, status: 'out', reason: 'not_shown' });
    else add({ ...base, status: t.changed ? 'changed' : 'in', ...(t.changed ? { reason: t.changed } : {}) });
  };
  const web = new Set<string>();
  const mediaPart = (file: string, p: Extract<SourcePart, { kind: 'media' }>, known: ReadonlySet<string>) => {
    // A file given here is counted as itself; one named by its web address, or not given at all, here.
    const t = built.trace.get(p.id);
    const kind = kindOfFile(p.file.replace(/[?#].*$/, ''));
    const as = kind === 'recording' || kind === 'video' ? kind : 'picture';
    if (t && 'out' in t) { add({ id: p.id, file, kind: as, label: p.label || fileName(p.file), ...outOf(t) }); return; }
    if (known.has(p.file) || !/^https:/.test(p.file) || web.has(p.file)) return;
    web.add(p.file);
    add({ id: p.file, file, kind: as, label: p.label || fileName(p.file), ...mediaStatus(p.file) });
  };
  const mediaStatus = (path: string): Pick<CountedPart, 'status' | 'reason'> => {
    const t = built.trace.get(path);
    if (!t || 'out' in t) return outOf(t && 'out' in t ? t : { out: 'no_place' });
    if (!shown.files.has(path)) return { status: 'out', reason: 'not_shown' };
    return t.changed ? { status: 'changed', reason: t.changed } : { status: 'in' };
  };
  const row = (f: SourceFile, p: RowPart) => {
    const rule = tableRuleFor(rules, f);
    const kind: CountKind = rule?.makes === 'key_words' ? 'key_word' : rule?.makes === 'notes' || rule?.makes === 'questions' ? 'note' : 'text';
    const columns = f.columns ?? [];
    const titleAt = columns.indexOf(rule?.columns.term ?? rule?.columns.title ?? rule?.columns.text ?? '');
    const base = { id: p.id, file: f.path, kind, label: short(readCell(p.cells[titleAt] || p.cells.find(Boolean) || '')) };
    const t = built.trace.get(p.id);
    if (!t || 'out' in t) { add({ ...base, ...outOf(t && 'out' in t ? t : { out: 'not_shown' }) }); return; }
    if (built.rowParts.has(p.id)) return;
    // Every cell with words is looked up; a place, an id and a file's name are used, not read.
    const used = new Set([rule?.columns.ref, rule?.columns.id, rule?.columns.picture, rule?.columns.video, rule?.columns.recording].flatMap((c) => (c ? [columns.indexOf(c)] : [])));
    const key = `${t.to}/${t.key}`;
    const missing = p.cells.flatMap((c, i) => {
      if (!c.trim() || used.has(i)) return [];
      const pieces = columns[i] === rule?.columns.match ? c.split(/[,;|]/) : [readCell(c)];
      return pieces.every((x) => shown.has(key, x)) ? [] : [columns[i]!];
    });
    if (missing.includes(rule?.columns.text ?? rule?.columns.term ?? '\0')) { add({ ...base, status: 'out', reason: 'not_shown' }); return; }
    if (missing.length) { add({ ...base, status: 'changed', reason: 'columns', detail: missing.join(', ') }); return; }
    const pictures = p.cells.some((c, i) => !used.has(i) && looksLikeHtml(c) && htmlParts(p.id, c).some((x) => x.kind === 'media'));
    add({ ...base, status: pictures ? 'changed' : 'in', ...(pictures ? { reason: 'picture_in_text' as const } : {}) });
  };

  /** A Bible's book: each verse, and what stands beside the verses. */
  const book = (f: SourceFile) => {
    const { code, pieces } = f.bible!;
    const t = built.trace.get(f.path);
    const out = t && 'out' in t ? t.out : null;
    // A book of front matter or a word list has no verse: it is one thing the app does not show.
    if (out && !f.bible!.chapters.length) { add({ id: f.path, file: f.path, kind: 'file', label: fileName(f.path), ...outOf({ out }) }); return; }
    const verses = new Map<string, { label: string; status: CountStatus; reason?: OutReason }>();
    pieces.forEach((p, i) => {
      const at = `${p.chapter}:${p.verse}`, id = `${f.path}#${at}`;
      if (p.kind === 'verse') {
        const had = verses.get(at);
        const shownHere = !out && shown.hasVerse(`bible/${code} ${at}`, p.text);
        if (had) { if (!shownHere && !out) verses.set(at, { ...had, status: 'out', reason: 'not_shown' }); return; }
        verses.set(at, { label: short(`${code} ${at} ${p.text}`), ...(out ? outOf({ out }) as { status: CountStatus; reason?: OutReason } : shownHere ? { status: 'in' } : { status: 'out', reason: 'not_shown' }) });
        return;
      }
      const why: OutReason = out ?? (p.kind === 'loose' ? (left.has(`${id}~${i}`) ? 'left_out' : 'outside_verse') : 'verses_only');
      add({ id: `${id}~${i}`, file: f.path, kind: p.kind === 'loose' ? 'verse' : p.kind === 'footnote' || p.kind === 'reference' ? 'bible_note' : 'bible_heading', label: short(`${code} ${at} ${p.text}`), ...outOf({ out: why }) });
    });
    for (const [at, v] of verses) add({ id: `${f.path}#${at}`, file: f.path, kind: 'verse', ...v });
  };

  const left = new Set(rules.leaveOut);
  const known = new Set(files.map((f) => f.path));
  for (const f of files) {
    if (f.helper) { add({ id: f.path, file: f.path, kind: 'file', label: fileName(f.path), ...outOf({ out: 'helper' }) }); continue; }
    if (f.bible && !f.problem) { book(f); continue; }
    if (f.problem) { add({ id: f.path, file: f.path, kind: 'file', label: fileName(f.path), ...outOf(built.trace.get(f.path) as Extract<Trace, { out: OutReason }> ?? { out: f.problem }) }); continue; }
    if (f.kind === 'picture' || f.kind === 'recording' || f.kind === 'video') { add({ id: f.path, file: f.inside ?? f.path, kind: f.kind, label: fileName(f.path), ...mediaStatus(f.path) }); continue; }
    for (const p of f.parts) {
      if (p.kind === 'row') { row(f, p); for (const x of built.rowParts.get(p.id) ?? []) { if (x.kind === 'text') textPart(f.path, x); else if (x.kind === 'media') mediaPart(f.path, x, known); } }
      else if (p.kind === 'text') textPart(f.path, p);
      else mediaPart(f.path, p, known);
    }
  }
  const by = zero();
  const kinds = Object.fromEntries(COUNT_KINDS.map((k) => [k, zero()])) as Count['kinds'];
  for (const p of parts) { by[p.status]++; kinds[p.kind][p.status]++; }
  return { parts, files: new Set(files.flatMap((f) => (f.inside ? [] : [f.path.split(INSIDE)[0]!]))).size, total: parts.length, by, kinds };
}

const readCell = (c: string): string => (looksLikeHtml(c) ? htmlParts('', c).flatMap((p) => (p.kind === 'text' ? [plainWords(p.text)] : [])).join(' ') : readAs(c));

export interface CountGroup { key: string; kind: CountKind; reason: OutReason | ChangeReason; detail?: string; parts: CountedPart[] }

/** The parts of one color, those with the same kind and reason together, the largest first. */
export function countGroups(count: Count, status: CountStatus, kind?: CountKind): CountGroup[] {
  const out = new Map<string, CountGroup>();
  for (const p of count.parts) {
    if (p.status !== status || !p.reason || (kind && p.kind !== kind)) continue;
    const key = `${p.kind}/${p.reason}/${p.detail ?? ''}`;
    const g = out.get(key) ?? { key, kind: p.kind, reason: p.reason, ...(p.detail ? { detail: p.detail } : {}), parts: [] };
    g.parts.push(p);
    out.set(key, g);
  }
  return [...out.values()].sort((a, b) => b.parts.length - a.parts.length);
}
