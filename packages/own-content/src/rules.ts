/**
 * The saved rules of an organization's content (docs/own-content.md): how the
 * files it has become the app's study guides, notes and key words. They are
 * data, not code: this package's own code reads them and makes the content
 * (build.ts), so the same rules make the same content again and again, with
 * no assistant, for next month's files too. An admin changes them on the
 * preview; the assistant, when it is there, writes them.
 */
import { CALLOUT_KINDS, type CalloutKind } from '@langquest-next/core';
import { SYSTEMS, type System } from './numbering';
import { recordingRulesError, type RecordingRules } from './recordings/rules';
import type { SourceFile } from './source';

/** What a paragraph shows as in the app. */
export type Shown = 'text' | 'heading' | 'item' | 'leave_out' | CalloutKind;
export const SHOWN: readonly Shown[] = ['text', 'heading', 'item', ...CALLOUT_KINDS, 'leave_out'];

/** Paragraphs told from the rest by their look, by the words they start with, or both. */
export interface ParagraphRule {
  style?: string;
  starts?: string;
  as: Shown;
}

/** Where a new step starts: at headings of a level, at paragraphs that are bold all through, at ones that start with a word, or nowhere. */
export type StepRule = { at: 'heading'; level: number } | { at: 'bold' } | { at: 'starts'; words: string } | { at: 'none' };

export interface DocumentRule {
  /** Which files: a name or a pattern (`Luke/*`, `*.docx`), the whole path; the first rule that fits a file is its rule. */
  files: string;
  makes: 'guides' | 'none';
  steps: StepRule;
  paragraphs: ParagraphRule[];
}

export type NoteField = 'ref' | 'id' | 'title' | 'text' | 'quote' | 'answer';
export type WordField = 'id' | 'term' | 'gloss' | 'body' | 'match' | 'ref' | 'picture' | 'video' | 'recording';
export type GuideField = 'ref' | 'id' | 'title' | 'text' | 'recording';
export type TableField = NoteField | WordField | GuideField;

export interface TableRule {
  files: string;
  makes: 'guides' | 'notes' | 'questions' | 'key_words' | 'none';
  /** Which column holds what, by the column's name. */
  columns: Partial<Record<TableField, string>>;
  /** For guides, one a row: how the text of a row divides. */
  steps?: StepRule;
  paragraphs?: ParagraphRule[];
}

/** Where an admin put something our code could not place. */
export interface Place {
  /** A document's passage, or a loose file's. */
  ref?: string;
  /** A picture, recording or video put into a guide (by the passage of the guide) at a step (from 1), or on a key word. */
  guide?: string;
  step?: number;
  word?: string;
  /** A paragraph's look, for that paragraph alone. */
  as?: Shown;
}

/** What an admin said about the Bible in the files, for the next upload too. */
export interface BibleRule {
  /** How its verses are numbered, when the text alone does not say. */
  numbering?: System;
  /** Its short name ("HBN"), and the line under its text that says whose it is. */
  short?: string;
  copyright?: string;
}

export interface ContentRules {
  format: 'contentRules@1';
  /** ISO 639-3 language of the words. */
  language: string;
  documents: DocumentRule[];
  tables: TableRule[];
  /** Words with this mark right after them ("priest*") open the key word of that name. */
  wordMark?: string;
  bible?: BibleRule;
  /** These rules are for a team's own recordings (recordings/rules.ts), and for nothing else. */
  recordings?: RecordingRules;
  /** What an admin placed or left out by hand, by the file's path or the part's id. */
  places: Record<string, Place>;
  leaveOut: string[];
}

export const emptyRules = (language: string): ContentRules => ({ format: 'contentRules@1', language, documents: [], tables: [], places: {}, leaveOut: [] });

const patterns = new Map<string, RegExp>();
/** Does a file's path fit a rule's `files`? `*` stands for anything; capitals and small letters are the same. */
export function fits(pattern: string, path: string): boolean {
  let re = patterns.get(pattern);
  if (!re) {
    if (patterns.size > 500) patterns.clear();
    re = new RegExp(`^${pattern.split(/\*+/).map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`, 'iu');
    patterns.set(pattern, re);
  }
  return re.test(path);
}

export const documentRuleFor = (rules: ContentRules, path: string): DocumentRule | undefined => rules.documents.find((r) => fits(r.files, path));
/** A table's rule: by its name, else (next month's file has another name) the one whose columns it has. */
export const tableRuleFor = (rules: ContentRules, f: Pick<SourceFile, 'path' | 'columns'>): TableRule | undefined =>
  rules.tables.find((r) => fits(r.files, f.path)) ?? rules.tables.find((r) => { const c = Object.values(r.columns); return c.length > 1 && c.every((x) => f.columns?.includes(x)); });

// ---- are these rules? (what the server keeps, and what the assistant answers) ----------------

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown, max = 400): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;
const only = (o: Record<string, unknown>, keys: readonly string[]) => Object.keys(o).find((k) => !keys.includes(k));

function stepsError(s: unknown): string | null {
  if (!isObj(s)) return 'steps must be an object';
  switch (s['at']) {
    case 'heading': return Number.isInteger(s['level']) && (s['level'] as number) >= 1 && (s['level'] as number) <= 6 ? null : 'steps at a heading need its level, 1 to 6';
    case 'starts': return text(s['words'], 80) ? null : 'steps at words need the words';
    case 'bold': case 'none': return null;
    default: return 'steps start at: heading, bold, starts or none';
  }
}

function paragraphsError(list: unknown): string | null {
  if (!Array.isArray(list) || list.length > 100) return 'paragraphs must be a list of at most 100 rules';
  for (const p of list as unknown[]) {
    if (!isObj(p) || only(p, ['style', 'starts', 'as'])) return 'a paragraph rule has style, starts and as';
    if (!(SHOWN as readonly unknown[]).includes(p['as'])) return `a paragraph shows as one of: ${SHOWN.join(', ')}`;
    if (p['style'] === undefined && p['starts'] === undefined) return 'a paragraph rule needs a style or the words it starts with';
    if ((p['style'] !== undefined && !text(p['style'], 120)) || (p['starts'] !== undefined && !text(p['starts'], 80))) return 'style and starts are short text';
  }
  return null;
}

const FIELDS: Record<TableRule['makes'], readonly TableField[]> = {
  notes: ['ref', 'id', 'title', 'text', 'quote'], questions: ['ref', 'id', 'text', 'answer', 'quote'],
  key_words: ['id', 'term', 'gloss', 'body', 'match', 'ref', 'picture', 'video', 'recording'], guides: ['ref', 'id', 'title', 'text', 'recording'], none: []
};
export const fieldsOf = (makes: TableRule['makes']): readonly TableField[] => FIELDS[makes];
/** The columns a table must name to make anything. */
export const neededFields = (makes: TableRule['makes']): readonly TableField[] =>
  (makes === 'key_words' ? ['term'] : makes === 'none' ? [] : ['ref', 'text']);

/** Why a value is not saved rules, or null. */
export function rulesError(v: unknown): string | null {
  if (!isObj(v) || v['format'] !== 'contentRules@1') return 'format must be contentRules@1';
  const extra = only(v, ['format', 'language', 'documents', 'tables', 'wordMark', 'bible', 'recordings', 'places', 'leaveOut']);
  if (extra) return `${extra} is not part of the rules`;
  if (typeof v['language'] !== 'string' || !/^[a-z0-9]{3,8}$/.test(v['language'])) return 'language must be an ISO 639-3 code';
  if (!Array.isArray(v['documents']) || v['documents'].length > 200) return 'documents must be a list of at most 200 rules';
  for (const d of v['documents'] as unknown[]) {
    if (!isObj(d) || !text(d['files']) || only(d, ['files', 'makes', 'steps', 'paragraphs'])) return 'a document rule has files, makes, steps and paragraphs';
    if (d['makes'] !== 'guides' && d['makes'] !== 'none') return 'a document makes guides or none';
    const e = stepsError(d['steps']) ?? paragraphsError(d['paragraphs']);
    if (e) return e;
  }
  if (!Array.isArray(v['tables']) || v['tables'].length > 200) return 'tables must be a list of at most 200 rules';
  for (const t of v['tables'] as unknown[]) {
    if (!isObj(t) || !text(t['files']) || only(t, ['files', 'makes', 'columns', 'steps', 'paragraphs'])) return 'a table rule has files, makes, columns, steps and paragraphs';
    if (typeof t['makes'] !== 'string' || !(t['makes'] in FIELDS)) return `a table makes one of: ${Object.keys(FIELDS).join(', ')}`;
    if (!isObj(t['columns']) || !Object.values(t['columns']).every((c) => text(c))) return 'columns name the table\'s columns';
    const bad = only(t['columns'], FIELDS[t['makes'] as TableRule['makes']]);
    if (bad && t['makes'] !== 'none') return `${bad} is not a field of ${t['makes']}`;
    const e = (t['steps'] === undefined ? null : stepsError(t['steps'])) ?? (t['paragraphs'] === undefined ? null : paragraphsError(t['paragraphs']));
    if (e) return e;
  }
  if (v['wordMark'] !== undefined && !text(v['wordMark'], 3)) return 'wordMark is a mark of at most 3 characters';
  const b = v['bible'];
  if (b !== undefined && (!isObj(b) || only(b, ['numbering', 'short', 'copyright']) || (b['numbering'] !== undefined && !(SYSTEMS as readonly unknown[]).includes(b['numbering']))
    || (b['short'] !== undefined && !text(b['short'], 40)) || (b['copyright'] !== undefined && !text(b['copyright'], 2000)))) return 'bible says numbering, short and copyright';
  if (v['recordings'] !== undefined) { const e = recordingRulesError(v['recordings']); if (e) return e; }
  if (!isObj(v['places']) || !Object.values(v['places']).every((p) => isObj(p) && !only(p, ['ref', 'guide', 'step', 'word', 'as'])
    && ['ref', 'guide', 'word'].every((k) => p[k] === undefined || text(p[k])) && (p['step'] === undefined || Number.isInteger(p['step'])) && (p['as'] === undefined || (SHOWN as readonly unknown[]).includes(p['as'])))) {
    return 'places say ref, guide, step, word or as';
  }
  if (!Array.isArray(v['leaveOut']) || !(v['leaveOut'] as unknown[]).every((x) => text(x, 1000))) return 'leaveOut must be a list of paths and parts';
  return null;
}
