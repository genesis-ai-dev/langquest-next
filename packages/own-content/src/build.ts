/**
 * The saved rules run on the files: study guides, notes, questions and key
 * words, and for every part of every file where it went (`trace`). The same
 * files and rules always give the same content, with the same ids: a
 * person's notes and "done" marks hang on a guide's step ids, so a step is
 * named by its title, not by its number.
 *
 * Pictures, recordings and videos are named by their file's path here;
 * docs.ts puts the stored file in.
 */
import { bookOrder, formatRef, parseRef, type SourceBookDoc, type VerseRange } from '@langquest-next/core';
import { plainWords, sameWords } from './inline';
import { overlaps, type BookNames } from './passages';
import { APP_BOOKS } from './usfm/bible';
import { htmlParts, looksLikeHtml, markdownParts } from './readText';
import { documentRuleFor, neededFields, tableRuleFor, type ContentRules, type ParagraphRule, type Shown, type StepRule, type TableRule } from './rules';
import { fileName, kindOfFile, namedByWords, stemOf, type MediaPart, type RowPart, type SourceFile, type SourcePart, type TextPart } from './source';

/** Why a part is not in the app. */
export type OutReason =
  | 'left_out' | 'no_rule' | 'no_book' | 'same_book' | 'blank_book' | 'verses_only' | 'outside_verse' | 'helper' | 'page_edge' | 'no_passage' | 'same_passage' | 'no_place' | 'missing_file' | 'missing_words' | 'not_shown' | 'copy'
  | NonNullable<SourceFile['problem']>;
/** What changed so that a part could be in the app. */
export type ChangeReason = 'table_to_list' | 'drawing_text' | 'footnote' | 'link_address' | 'columns' | 'first_step' | 'picture_in_text';

export type Trace =
  | { to: 'guide' | 'note' | 'word' | 'bible'; key: string; step?: number; block?: number; changed?: ChangeReason; /** Words the app says in its own way instead ("Question:"). */ dropped?: string }
  | { out: OutReason };

export interface Block { md: string; parts: string[] }
export interface BuiltStep { id: string; title: string; blocks: Block[]; recording?: string }
export interface BuiltMedia { ref: string; file: string; title: string }
export interface BuiltGuide { key: string; ref: string; title: string; file: string; steps: BuiltStep[]; media: BuiltMedia[]; terms: string[] }
export interface BuiltNote { id: string; book: string; ref: string; title?: string; quote?: string; text: string; answer?: string; part: string; file: string }
export interface BuiltWord { id: string; term: string; gloss: string; body?: string; match: string[]; refs: string[]; media: { file: string; title: string }[]; recording?: string; part: string; file: string }

/** A book of the organization's Bible, as the app shows it. */
export interface BuiltBook { book: string; name: string; file: string; chapters: SourceBookDoc['chapters'] }

export interface Built {
  bible: BuiltBook[];
  guides: BuiltGuide[];
  notes: BuiltNote[];
  questions: BuiltNote[];
  words: BuiltWord[];
  /** By a part's id, or a picture's, recording's, video's or unread file's path. */
  trace: Map<string, Trace>;
  /** The parts of each row that became a guide of its own (a website's article), by the row's id. */
  rowParts: Map<string, SourcePart[]>;
}

const isWeb = (s: string) => /^https:\/\/\S+$/.test(s);
/** Letters and digits with dashes between: what an id may hold. */
export const slug = (s: string): string => plainWords(s).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60);
const unique = (want: string, taken: Set<string>): string => { let id = want, n = 2; while (taken.has(id)) id = `${want}-${n++}`; taken.add(id); return id; };
/** "2. Background", "Step 2: Background": the app numbers the steps itself. */
const STEP_NUMBER = /^(?:(?:step|paso|passo|[ée]tape|langkah|hatua|session)\s*)?\d{1,2}\s*[.):–—-]\s*(?=\S)/i;

/** What a paragraph is by the rules: by hand first, then the first rule that fits it. */
function shownAs(p: TextPart, rules: ContentRules, list: readonly ParagraphRule[]): { as: Shown | null; dropped?: string } {
  const by = rules.places[p.id]?.as;
  if (by) return { as: by };
  const words = plainWords(p.text);
  for (const r of list) {
    if (r.style !== undefined && r.style !== p.style) continue;
    if (r.starts !== undefined && !words.toLowerCase().startsWith(r.starts.toLowerCase())) continue;
    return { as: r.as, ...(r.starts !== undefined && /[:.)\]]$/.test(r.starts) && words.length > r.starts.length + 1 && !['text', 'item', 'heading', 'leave_out'].includes(r.as) ? { dropped: words.slice(0, r.starts.length) } : {}) };
  }
  return { as: null };
}

/** Take words off the start of markdown that may have marks around them ("**Question:** What…"). */
function dropStart(md: string, words: string): string {
  let i = 0, left = words;
  while (left && i < md.length) { if (md[i] === left[0]) { left = left.slice(1); i++; } else if ('*_ '.includes(md[i]!)) i++; else return md; }
  return md.slice(i).replace(/^[*_]{2}\s*/, '').trim();
}

const startsStep = (rule: StepRule, p: TextPart): boolean => {
  if (p.place) return false;
  switch (rule.at) {
    case 'heading': return p.level === rule.level && p.style !== 'Title';
    case 'bold': return !!p.bold && p.text.length < 80;
    case 'starts': return plainWords(p.text).toLowerCase().startsWith(rule.words.toLowerCase()) && p.text.length < 160;
    case 'none': return false;
  }
};

class Builder {
  readonly out: Built = { bible: [], guides: [], notes: [], questions: [], words: [], trace: new Map(), rowParts: new Map() };
  /** Pictures, recordings and videos by their name in small letters, for a text or a cell that names one. */
  private readonly byName = new Map<string, string>();
  private readonly byPath = new Map<string, SourceFile>();
  private readonly left: Set<string>;
  private readonly terms = new Map<string, BuiltWord>();
  private readonly docOf = new Map<string, BuiltGuide>();

  constructor(private readonly files: readonly SourceFile[], private readonly rules: ContentRules, private readonly names: BookNames) {
    this.left = new Set(rules.leaveOut);
    for (const f of files) {
      this.byPath.set(f.path, f);
      if (['picture', 'recording', 'video'].includes(f.kind) && !f.inside) this.byName.set(fileName(f.path).toLowerCase(), f.path);
    }
  }

  run(): Built {
    const { trace } = this.out;
    for (const f of this.files) if (f.problem) trace.set(f.path, { out: this.left.has(f.path) ? 'left_out' : f.problem });
    for (const f of this.files) if (f.helper) trace.set(f.path, { out: 'helper' });
    const read = this.files.filter((f) => !f.problem && !f.helper);
    for (const f of read) if (f.bible) this.bible(f);
    this.out.bible.sort((a, b) => bookOrder(a.book) - bookOrder(b.book));
    // Key words first: a guide's marked words open them.
    const tables = read.filter((f) => f.kind === 'table');
    for (const f of tables) if (tableRuleFor(this.rules, f)?.makes === 'key_words') this.keyWords(f, tableRuleFor(this.rules, f)!);
    for (const f of tables) {
      const rule = tableRuleFor(this.rules, f);
      if (rule?.makes === 'key_words') continue;
      if (rule?.makes === 'guides') this.guideRows(f, rule);
      else if (rule?.makes === 'notes' || rule?.makes === 'questions') this.notes(f, rule);
      else for (const p of f.parts) trace.set(p.id, { out: this.isLeft(f.path, p.id) ? 'left_out' : 'no_rule' });
    }
    for (const f of read) if (f.kind === 'document') this.document(f);
    for (const f of read) if (['picture', 'recording', 'video'].includes(f.kind)) this.loose(f);
    return this.out;
  }

  private isLeft(path: string, part?: string) { return this.left.has(path) || (!!part && this.left.has(part)); }

  // ---- a Bible -----------------------------------------------------------------------------

  private bible(f: SourceFile): void {
    const { trace } = this.out;
    const { code, names, chapters } = f.bible!;
    const refuse = (out: OutReason) => { trace.set(f.path, { out }); };
    if (this.isLeft(f.path)) return refuse('left_out');
    // Front matter and a word list are books to Paratext.
    if (!APP_BOOKS.has(code)) return refuse(chapters.length ? 'no_book' : 'verses_only');
    // Paratext makes a file for each book of a project before anybody has written in it.
    if (!chapters.length) return refuse('blank_book');
    if (this.out.bible.some((b) => b.book === code)) return refuse('same_book');
    const dir = f.path.slice(0, f.path.length - fileName(f.path).length);
    const given = this.files.find((x) => x.bookNames && x.path.slice(0, x.path.length - fileName(x.path).length) === dir)?.bookNames;
    this.out.bible.push({ book: code, name: given?.[code] ?? names.h ?? names.toc2 ?? names.toc1 ?? names.mt ?? this.names.name(code), file: f.path, chapters });
    trace.set(f.path, { to: 'bible', key: code });
  }

  // ---- guides ------------------------------------------------------------------------------

  private document(f: SourceFile): void {
    const { trace } = this.out;
    const rule = documentRuleFor(this.rules, f.path);
    const refuse = (out: OutReason) => { for (const p of f.parts) if (p.kind === 'text' && !trace.has(p.id)) trace.set(p.id, { out: this.isLeft(f.path, p.id) ? 'left_out' : p.place === 'page_edge' ? 'page_edge' : out }); };
    if (!rule || rule.makes === 'none') return refuse('no_rule');
    const ref = this.passageOf(f);
    if (!ref) return refuse('no_passage');
    if (this.out.guides.some((g) => g.ref === ref)) return refuse('same_passage');
    const texts = f.parts.filter((p): p is TextPart => p.kind === 'text' && !p.place);
    const own = texts.find((p) => p.style === 'Title') ?? (() => {
      const first = texts.findIndex((p) => startsStep(rule.steps, p));
      return texts.slice(0, first < 0 ? 3 : first).find((p) => p.level !== undefined);
    })();
    this.guide(f.path, f.parts, ref, own ? plainWords(own.text) : this.titleOfFile(f.path, ref), rule.steps, rule.paragraphs, own?.id);
  }

  private titleOfFile(path: string, ref: string): string {
    const words = stemOf(path).replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
    return /\p{L}{3}/u.test(words) ? words : this.label(ref);
  }

  /** "Luke 10:25–37", in the content's own book names. */
  private label(ref: string): string { const r = parseRef(ref); return r ? `${this.names.name(r.book)} ${formatRef(r).slice(4)}` : ref; }

  /** The passage of a document: put there by hand, else named by its title or a heading, its file, or its first paragraphs. */
  private passageOf(f: SourceFile): string | null {
    const by = this.rules.places[f.path]?.ref;
    if (by) return by;
    const texts = f.parts.filter((p): p is TextPart => p.kind === 'text' && p.place !== 'page_edge').slice(0, 12);
    const titles = texts.filter((p) => p.level !== undefined).slice(0, 2).map((p) => plainWords(p.text));
    const stem = stemOf(f.path);
    // One with verses says more than a chapter, wherever it stands.
    const sure = [...titles, stem, ...texts.map((p) => plainWords(p.text))].map((s) => this.names.find(s)).find((r) => r && !r.whole);
    return (sure ?? [...titles, stem].map((s) => this.names.find(s)).find(Boolean))?.ref ?? null;
  }

  private guide(path: string, parts: readonly SourcePart[], ref: string, title: string, steps: StepRule, paragraphs: readonly ParagraphRule[], titlePart?: string): BuiltGuide {
    const { trace } = this.out;
    const g: BuiltGuide = { key: ref, ref, title, file: path, steps: [], media: [], terms: [] };
    const ids = new Set<string>();
    const step = (name: string): BuiltStep => { const s = { id: unique(slug(name) || `step-${g.steps.length + 1}`, ids), title: name, blocks: [] }; g.steps.push(s); return s; };
    let at: BuiltStep | null = null, before = false;
    // What stands before the first step opens that step, so step 2 of the file is step 2 of the app.
    const here = () => { if (!at) { at = step(title); before = true; } return at; };
    for (const p of parts) {
      if (p.kind === 'row') continue;
      if (p.kind === 'media') { if (!this.left.has(p.id)) this.inPlace(g, here, p); continue; }
      if (this.isLeft(path, p.id)) { trace.set(p.id, { out: 'left_out' }); continue; }
      const { as, dropped } = shownAs(p, this.rules, paragraphs);
      if (as === 'leave_out') { trace.set(p.id, { out: 'left_out' }); continue; }
      if (p.place === 'page_edge' && !as) { trace.set(p.id, { out: 'page_edge' }); continue; }
      if (p.id === titlePart) { trace.set(p.id, { to: 'guide', key: g.key }); continue; }
      if (!as && startsStep(steps, p)) {
        const words = plainWords(p.text);
        const number = STEP_NUMBER.exec(words)?.[0] ?? '';
        const name = words.slice(number.length);
        if (at && before) { ids.clear(); at.id = unique(slug(name) || 'step-1', ids); at.title = name; before = false; } else at = step(name);
        trace.set(p.id, { to: 'guide', key: g.key, step: g.steps.length - 1, ...(number ? { dropped: number.trim() } : {}) });
        continue;
      }
      const s = here();
      const linked = this.linkText(g, s, dropped ? dropStart(p.text, dropped) : p.text);
      const md = blockOf(p, as, linked.md);
      const i = s.blocks.push({ md, parts: [p.id] }) - 1;
      const changed: ChangeReason | undefined = p.place === 'table' ? 'table_to_list' : p.place === 'drawing' ? 'drawing_text' : p.place === 'footnote' ? 'footnote' : linked.lostLink ? 'link_address' : undefined;
      trace.set(p.id, { to: 'guide', key: g.key, step: g.steps.indexOf(s), block: i, ...(changed ? { changed } : {}), ...(dropped ? { dropped } : {}) });
    }
    if (!g.steps.length) here();
    this.out.guides.push(g);
    this.docOf.set(path, g);
    return g;
  }

  /** A picture or video where the document has it: a line of its own that opens it. A recording is the step read aloud. */
  private inPlace(g: BuiltGuide, here: () => BuiltStep, p: MediaPart): void {
    const { trace } = this.out;
    const path = this.byPath.has(p.file) || isWeb(p.file) ? p.file : this.mediaAt(p.file);
    if (!path) { trace.set(p.id, { out: 'missing_file' }); return; }
    if (this.isLeft(path)) { trace.set(path, { out: 'left_out' }); return; }
    const kind = this.byPath.get(path)?.kind ?? kindOfFile(path.replace(/[?#].*$/, ''));
    const s = here();
    if (kind === 'recording') { if (!s.recording) { s.recording = path; trace.set(path, { to: 'guide', key: g.key, step: g.steps.indexOf(s) }); } return; }
    if (this.byPath.get(path)?.problem) return;
    this.showMedia(g, s, path, p.label, [p.id]);
  }

  /** A picture's name in the app: what the document says of it, its file's own name when that is words, else the step's. */
  private showMedia(g: BuiltGuide, s: BuiltStep, path: string, label: string | undefined, parts: string[]): void {
    const m = this.resource(g, path, label ?? '', s.title);
    const i = s.blocks.push({ md: `[${m.title}](#${m.ref})`, parts }) - 1;
    this.out.trace.set(path, { to: 'guide', key: g.key, step: g.steps.indexOf(s), block: i });
  }

  private resource(g: BuiltGuide, path: string, label: string, fallback: string): BuiltMedia {
    const had = g.media.find((m) => m.file === path);
    if (had) return had;
    const words = stemOf(path.replace(/[?#].*$/, '')).replace(/[_-]+/g, ' ').trim();
    const own = /\p{L}{3}/u.test(words) && !/^(image|img|picture|photo|media|graphic|dsc|screenshot)\s*\d*$/i.test(words) ? words : '';
    const m = { ref: `m${g.media.length + 1}`, file: path, title: (label.replace(/[[\]\n]/g, ' ').trim().slice(0, 120) || own || fallback).replace(/[[\]]/g, '') };
    g.media.push(m);
    return m;
  }

  /** A paragraph's links and marked words: to a file given here its picture or video, to a key word its meaning; a website's address is lost, its words stay. */
  private linkText(g: BuiltGuide, s: BuiltStep, text: string): { md: string; lostLink: boolean } {
    let lostLink = false;
    const use = (path: string, label: string): string => {
      const kind = this.byPath.get(path)!.kind;
      if (this.isLeft(path)) { this.out.trace.set(path, { out: 'left_out' }); return label; }
      if (kind === 'recording') { if (!s.recording) { s.recording = path; this.out.trace.set(path, { to: 'guide', key: g.key, step: g.steps.indexOf(s) }); } return label; }
      const m = this.resource(g, path, label, label);
      if (!this.out.trace.has(path)) this.out.trace.set(path, { to: 'guide', key: g.key, step: g.steps.indexOf(s), block: s.blocks.length });
      return `[${label}](#${m.ref})`;
    };
    let md = text.replace(/\[([^\]]+)\]\(([^)]*)\)/g, (_all, label: string, href: string) => {
      let name = href; try { name = decodeURIComponent(href); } catch { /* as written */ }
      const path = this.mediaAt(name);
      if (path) return use(path, label);
      lostLink = true;
      return label;
    });
    // A file named in the words ("Film: jericho-road.mp4").
    md = md.replace(/[^\s[\]()"“”]+\.(?:jpe?g|png|webp|gif|mp4|webm|mp3|m4a|wav|ogg|aac)\b/gi, (name) => { const path = this.byName.get(name.toLowerCase()); return path ? use(path, name) : name; });
    const mark = this.rules.wordMark;
    if (mark && this.terms.size) {
      const re = new RegExp(`((?:[\\p{L}\\p{M}\\p{N}'’-]+ ){0,3}[\\p{L}\\p{M}\\p{N}'’-]+)(\\*{2})?${mark.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\*)`, 'gu');
      md = md.replace(re, (all, words: string, bold: string | undefined) => {
        const list = words.split(' ');
        for (let i = 0; i < list.length; i++) {
          const label = list.slice(i).join(' ');
          const w = this.terms.get(sameWords(label));
          if (!w) continue;
          if (!g.terms.includes(w.id)) g.terms.push(w.id);
          return `${list.slice(0, i).map((x) => `${x} `).join('')}[${label}](#${w.id})${bold ?? ''}`;
        }
        return all;
      });
      // A bold word that is now a link needs no bold around it.
      md = md.replace(/\*\*(\[[^\]]+\]\(#[^)]+\))\*\*/g, '$1');
    }
    return { md, lostLink };
  }

  // ---- rows --------------------------------------------------------------------------------

  private cell(f: SourceFile, r: RowPart, column: string | undefined): string {
    const i = column === undefined ? -1 : (f.columns ?? []).indexOf(column);
    return i < 0 ? '' : (r.cells[i] ?? '').trim();
  }

  /** A cell's words as markdown; `line`: all in one line. */
  private cellText(path: string, cell: string, line = false): string {
    if (!cell) return '';
    if (!looksLikeHtml(cell)) return line ? cell.replace(/\s+/g, ' ').trim() : cell.trim();
    const parts = htmlParts(path, cell).filter((p): p is TextPart => p.kind === 'text');
    return line ? parts.map((p) => plainWords(p.text)).join(' ') : parts.map((p) => blockOf(p, null, p.text)).join('\n\n');
  }

  private rowsOf(f: SourceFile, rule: TableRule): RowPart[] {
    const { trace } = this.out;
    return f.parts.filter((p): p is RowPart => {
      if (p.kind !== 'row') return false;
      if (this.isLeft(f.path, p.id)) { trace.set(p.id, { out: 'left_out' }); return false; }
      const missing = neededFields(rule.makes).find((k) => k !== 'ref' && !this.cell(f, p, rule.columns[k]));
      if (missing) { trace.set(p.id, { out: 'missing_words' }); return false; }
      return true;
    });
  }

  private keyWords(f: SourceFile, rule: TableRule): void {
    const { trace } = this.out;
    const taken = new Set(this.out.words.map((w) => w.id));
    const c = rule.columns;
    for (const r of this.rowsOf(f, rule)) {
      const term = this.cellText(f.path, this.cell(f, r, c.term), true);
      // A dictionary has a row for each meaning of a word, and each word of a meaning: the app has one key word.
      const had = f.lexicon ? this.terms.get(sameWords(term)) : undefined;
      if (had && had.file === f.path && sameWords(had.term) === sameWords(term)) { this.joinWord(f, r, rule, had); continue; }
      const body = this.cellText(f.path, this.cell(f, r, c.body));
      const refs: string[] = [];
      let book = '';
      for (const piece of this.cell(f, r, c.ref).split(/[;\n]|,\s*(?=\p{L}|\d+\s*[:.])/u)) {
        const hit = this.names.find(piece) ?? (book && /\d/.test(piece) ? this.names.find(`${book} ${piece}`) : null);
        if (hit) { refs.push(hit.ref); book = hit.ref.slice(0, 3); }
      }
      const w: BuiltWord = {
        id: unique(slug(this.cell(f, r, c.id) || term) || `word-${this.out.words.length + 1}`, taken), term, gloss: this.cellText(f.path, this.cell(f, r, c.gloss), true), ...(body ? { body } : {}),
        match: this.cellText(f.path, this.cell(f, r, c.match), true).split(/[,;|]/).map((s) => s.trim()).filter(Boolean), refs: [...new Set(refs)], media: [], part: r.id, file: f.path
      };
      for (const col of [c.picture, c.video]) {
        const path = this.mediaCell(this.cell(f, r, col));
        if (path && !this.isLeft(path)) { w.media.push({ file: path, title: term }); trace.set(path, { to: 'word', key: w.id }); }
      }
      const rec = this.mediaCell(this.cell(f, r, c.recording));
      if (rec && !this.isLeft(rec)) { w.recording = rec; trace.set(rec, { to: 'word', key: w.id }); }
      this.out.words.push(w);
      for (const form of [w.term, ...w.match]) if (!this.terms.has(sameWords(form))) this.terms.set(sameWords(form), w);
      trace.set(r.id, { to: 'word', key: w.id });
    }
  }

  /** Another row of a dictionary with the same word: what it adds. */
  private joinWord(f: SourceFile, r: RowPart, rule: TableRule, w: BuiltWord): void {
    const c = rule.columns;
    const add = (was: string, more: string, by: string) => (!more || was.split(by).includes(more) ? was : was ? `${was}${by}${more}` : more);
    w.gloss = add(w.gloss, this.cellText(f.path, this.cell(f, r, c.gloss), true), '; ');
    const body = add(w.body ?? '', this.cellText(f.path, this.cell(f, r, c.body)), '\n\n');
    if (body) w.body = body;
    const forms = this.cellText(f.path, this.cell(f, r, c.match), true).split(/[,;|]/).map((s) => s.trim()).filter(Boolean);
    w.match = [...new Set([...w.match, ...forms])];
    for (const form of forms) if (!this.terms.has(sameWords(form))) this.terms.set(sameWords(form), w);
    const picture = this.mediaCell(this.cell(f, r, c.picture)), recording = this.mediaCell(this.cell(f, r, c.recording));
    if (picture && !this.isLeft(picture) && !w.media.some((m) => m.file === picture)) { w.media.push({ file: picture, title: w.term }); this.out.trace.set(picture, { to: 'word', key: w.id }); }
    if (recording && !this.isLeft(recording) && !w.recording) { w.recording = recording; this.out.trace.set(recording, { to: 'word', key: w.id }); }
    this.out.trace.set(r.id, { to: 'word', key: w.id });
  }

  /** A picture, recording or video given here: the one at this path, else the one with this name. */
  private mediaAt(name: string): string | undefined {
    const path = name.replace(/^\//, '');
    const kind = this.byPath.get(path)?.kind;
    return kind && ['picture', 'recording', 'video'].includes(kind) ? path : this.byName.get(fileName(name).toLowerCase());
  }

  /** The file a cell names: one given here, or an `https://` address. */
  private mediaCell(cell: string): string | undefined {
    const v = cell.trim();
    if (!v) return undefined;
    const src = looksLikeHtml(v) ? /\bsrc="([^"]+)"/.exec(v)?.[1] ?? '' : v;
    return this.mediaAt(src) ?? [...this.byName].find(([n]) => n.replace(/\.[a-z0-9]+$/, '') === src.toLowerCase())?.[1] ?? (isWeb(src) ? src : undefined);
  }

  private notes(f: SourceFile, rule: TableRule): void {
    const { trace } = this.out;
    const list = rule.makes === 'questions' ? this.out.questions : this.out.notes;
    const taken = new Set(list.map((n) => `${n.book}/${n.id}`));
    const count = new Map<string, number>();
    // A sheet whose cells say "10:25" alone is about the book its name says.
    const book = this.names.book(f.path) ?? undefined;
    for (const r of this.rowsOf(f, rule)) {
      const c = rule.columns;
      const at = this.placeOf(this.rules.places[r.id]?.ref ?? this.cell(f, r, c.ref), book);
      if (!at) { trace.set(r.id, { out: 'no_passage' }); continue; }
      const given = slug(this.cell(f, r, c.id));
      const n = (count.get(`${at.book}/${at.ref}`) ?? 0) + 1;
      count.set(`${at.book}/${at.ref}`, n);
      let id = given || `${at.ref.replace(/[^\w]+/g, '.')}.${n}`;
      for (let i = 2; taken.has(`${at.book}/${id}`); i++) id = `${given || at.ref.replace(/[^\w]+/g, '.')}-${i}`;
      taken.add(`${at.book}/${id}`);
      const title = this.cellText(f.path, this.cell(f, r, c.title), true), quote = this.cellText(f.path, this.cell(f, r, c.quote), true), answer = this.cellText(f.path, this.cell(f, r, c.answer));
      list.push({ id, book: at.book, ref: at.ref, ...(title ? { title } : {}), ...(quote ? { quote } : {}), text: this.cellText(f.path, this.cell(f, r, c.text)), ...(answer ? { answer } : {}), part: r.id, file: f.path });
      trace.set(r.id, { to: 'note', key: `${at.book}/${id}` });
    }
  }

  /** A note's place in its book (core helpDocs.ts): "3:16-18", "3", "3:intro", "front:intro". */
  private placeOf(cell: string, book: string | undefined): { book: string; ref: string } | null {
    const v = cell.trim();
    if (book && /^(front|\d+):intro$/.test(v)) return { book, ref: v };
    const hit = this.names.find(v) ?? (book && /^\d/.test(v) ? this.names.find(`${book} ${v}`) : null);
    if (!hit) return null;
    const r: VerseRange = parseRef(hit.ref)!;
    if (hit.whole && r.start.chapter === r.end.chapter) return { book: r.book, ref: String(r.start.chapter) };
    return { book: r.book, ref: formatRef(r).slice(4) };
  }

  /** A guide a row: a website's articles, an API's answer. */
  private guideRows(f: SourceFile, rule: TableRule): void {
    const { trace } = this.out;
    for (const r of this.rowsOf(f, rule)) {
      const title = this.cellText(f.path, this.cell(f, r, rule.columns.title), true);
      const refCell = this.cell(f, r, rule.columns.ref);
      const ref = this.rules.places[r.id]?.ref ?? this.names.find(refCell)?.ref ?? (title ? this.names.find(title)?.ref : undefined);
      if (!ref) { trace.set(r.id, { out: 'no_passage' }); continue; }
      if (this.out.guides.some((g) => g.ref === ref)) { trace.set(r.id, { out: 'same_passage' }); continue; }
      const cell = this.cell(f, r, rule.columns.text);
      const parts = namedByWords(r.id, looksLikeHtml(cell) ? htmlParts(r.id, cell) : markdownParts(r.id, cell));
      this.out.rowParts.set(r.id, parts);
      const texts = parts.filter((p): p is TextPart => p.kind === 'text');
      const level = [1, 2, 3, 4, 5, 6].find((l) => texts.filter((p) => p.level === l).length >= 2) ?? texts.find((p) => p.level !== undefined)?.level;
      const g = this.guide(r.id, parts, ref, title || this.label(ref), rule.steps ?? (level ? { at: 'heading', level } : { at: 'none' }), rule.paragraphs ?? []);
      const rec = this.mediaCell(this.cell(f, r, rule.columns.recording));
      if (rec && g.steps[0] && !g.steps[0].recording) { g.steps[0].recording = rec; trace.set(rec, { to: 'guide', key: g.key, step: 0 }); }
      trace.set(r.id, { to: 'guide', key: g.key });
    }
  }

  // ---- pictures, recordings and videos no text names -----------------------------------------

  private loose(f: SourceFile): void {
    const { trace } = this.out;
    if (this.isLeft(f.path)) { trace.set(f.path, { out: 'left_out' }); return; }
    if (trace.has(f.path)) return;
    // Named by a document that is not in the app itself, or a copy of a file that is.
    const twin = f.hash ? this.files.find((x) => x.hash === f.hash && x.path !== f.path && trace.has(x.path) && 'to' in trace.get(x.path)!) : undefined;
    if (twin) { trace.set(f.path, { out: 'copy' }); return; }
    const by = this.rules.places[f.path];
    const stem = stemOf(f.path);
    const word = by?.word ? this.out.words.find((w) => w.id === by.word) : !by && !f.inside ? this.terms.get(sameWords(stem)) : undefined;
    if (word) {
      if (f.kind === 'recording') { if (!word.recording || by) { word.recording = f.path; trace.set(f.path, { to: 'word', key: word.id }); return; } }
      else { word.media.push({ file: f.path, title: word.term }); trace.set(f.path, { to: 'word', key: word.id }); return; }
    }
    const found = by?.guide || by?.ref
      ? { g: this.out.guides.find((x) => x.ref === (by.guide ?? by.ref)) ?? this.out.guides.find((x) => overlaps(x.ref, (by.guide ?? by.ref)!)), rest: '', step: by.step }
      : f.inside ? undefined : this.guideNamed(f.path);
    const g = found?.g;
    if (!g) { trace.set(f.path, { out: 'no_place' }); return; }
    const number = found.step ?? Number(/(\d{1,2})(?!.*\d)/.exec(found.rest)?.[1] ?? NaN);
    const titled = g.steps.findIndex((s) => found.rest && sameWords(found.rest).replace(/\d+/g, '').trim() === sameWords(s.title));
    const at = titled >= 0 ? titled : number >= 1 && number <= g.steps.length ? number - 1 : -1;
    const s = g.steps[Math.max(at, 0)]!;
    if (f.kind !== 'recording') { this.showMedia(g, s, f.path, undefined, []); return; }
    if (s.recording) { trace.set(f.path, { out: 'no_place' }); return; }
    s.recording = f.path;
    trace.set(f.path, { to: 'guide', key: g.key, step: g.steps.indexOf(s), ...(at < 0 && g.steps.length > 1 ? { changed: 'first_step' as const } : {}) });
  }

  /** The guide a file's name says: it starts as the guide's own file does ("Luke10b_step2.mp3", "Luke 10b neighbor.docx"), or names its passage. */
  private guideNamed(path: string): { g: BuiltGuide; rest: string; step?: number } | undefined {
    const stem = stemOf(path);
    const bare = (s: string) => sameWords(s).replace(/ /g, '');
    const lead = (s: string) => /^(\d?[\p{L}\p{M}]+0*\d+[a-z]?)(?![a-z])/u.exec(bare(s))?.[1]?.replace(/([\p{L}])0+(\d)/u, '$1$2');
    let best: { g: BuiltGuide; rest: string; n: number } | undefined;
    for (const [doc, g] of this.docOf) {
      const own = bare(stemOf(doc)), mine = bare(stem);
      const l = lead(stem);
      const n = own && mine.startsWith(own) ? own.length : l && l === lead(stemOf(doc)) ? l.length : 0;
      if (n > (best?.n ?? 0)) best = { g, n, rest: cutLetters(stem, n) };
    }
    if (best) return best;
    const hit = this.names.find(stem);
    if (hit) {
      const g = this.out.guides.find((x) => x.ref === hit.ref) ?? (hit.whole ? undefined : this.out.guides.find((x) => overlaps(x.ref, hit.ref)));
      if (g) return { g, rest: restAfter(stem, hit.index, hit.ref) };
    }
    // In a folder with the guide's own name or passage.
    const dir = path.split('/').slice(0, -1).pop();
    const inDir = dir ? this.names.find(dir) : null;
    const g = inDir && !inDir.whole ? this.out.guides.find((x) => x.ref === inDir.ref) : undefined;
    return g ? { g, rest: stem } : undefined;
  }
}

/** What is left of a name after its first `n` letters and digits. */
function cutLetters(s: string, n: number): string {
  let i = 0, left = n;
  while (left > 0 && i < s.length) { if (/[\p{L}\p{M}\p{N}]/u.test(s[i]!)) left--; i++; }
  return s.slice(i);
}
/** What is left of a name after the passage it names: its numbers are the chapter and verses, the next one a step. */
function restAfter(s: string, index: number, ref: string): string {
  const numbers = (ref.slice(4).match(/\d+/g) ?? []).length;
  const tail = s.slice(index).replace(/^\d?[^\d]*/, '');
  let i = 0;
  for (let n = 0; n < numbers; n++) { const m = /^\D*\d+[a-z]?/.exec(tail.slice(i)); if (!m) break; i += m[0].length; }
  return tail.slice(i);
}

/** One block of a step's markdown, as the app's reader breaks it up (apps/mobile src/study/text.ts). */
function blockOf(p: TextPart, as: Shown | null, text: string): string {
  const line = text.replace(/\s*\n\s*/g, ' ').trim();
  if (as === null) {
    if (p.place === 'footnote') return `> [!note] ${line}`;
    if (p.level !== undefined) return `### ${line}`;
    if (p.list === 'number') return `${p.n ?? 1}. ${line}`;
    if (p.list === 'bullet') return `- ${line}`;
    return p.bold ? `**${line.replace(/\*\*/g, '')}**` : line;
  }
  switch (as) {
    case 'heading': return `### ${plainWords(line)}`;
    case 'item': return p.list === 'number' ? `${p.n ?? 1}. ${line}` : `- ${line}`;
    case 'text': case 'leave_out': return line;
    default: return `> [!${as}] ${line}`;
  }
}

export const buildContent = (files: readonly SourceFile[], rules: ContentRules, names: BookNames): Built => new Builder(files, rules, names).run();
