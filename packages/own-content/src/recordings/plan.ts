/**
 * Where each sound file goes (docs/own-content.md, Recordings): its language,
 * passage, verses, version and place in it, by the rules and by its name.
 * What has no sure place is left out with the reason, never put at a guess.
 */
import { formatRef, parseRef, type VerseRange } from '@langquest-next/core';
import { bare, bookNames, type BookNames } from '../passages';
import { fits } from '../rules';
import { languageIn, readByPattern, readName, type NameSays } from './names';
import type { RecordingRules } from './rules';

/** A passage a language records. `range` is null for one that is no part of the Bible. */
export interface RecordingUnit { unitId: string; title: string; range: VerseRange | null; recorded: boolean }

export interface RecordingLanguage {
  languageId: string;
  name: string;
  code: string;
  /** May this person record in it? */
  may: boolean;
  /** Its passages; null until they are read. */
  units: readonly RecordingUnit[] | null;
}

export const RECORDING_OUTS = ['no_language', 'may_not', 'no_passage', 'not_in_language', 'many_passages', 'has_recording', 'broken', 'not_sound', 'left_out'] as const;
/** Why a file is not brought in. */
export type RecordingOut = (typeof RECORDING_OUTS)[number];

export interface PlacedRecording {
  path: string;
  languageId: string | null;
  unitId: string | null;
  /** The passage its name or a rule says, as "Luke 8:4-15"; empty when there is none. */
  says: string;
  /** The verses it holds, when it is less than the passage. */
  verses?: { from: string; to: string };
  version: number;
  part: number | null;
  out?: RecordingOut;
}

export interface RecordingPart { path: string; verses?: { from: string; to: string }; mark: 'set' | 'join' | null }
/** What to look at first: two files of one version say the same verses, or verses of the passage are in no file. */
export type RecordingLook = 'same_verses' | 'missing_verses';

/** The files of one passage: its versions, the oldest first, each with its parts in playing order. */
export interface PassagePlan {
  key: string;
  languageId: string;
  unitId: string;
  title: string;
  versions: { parts: RecordingPart[] }[];
  look: RecordingLook[];
}

export interface RecordingPlan { files: PlacedRecording[]; passages: PassagePlan[]; placed: number; out: number; leftOut: number }

export function grouped<T, K>(list: readonly T[], by: (x: T) => K): Map<K, T[]> {
  const out = new Map<K, T[]>();
  for (const x of list) { const k = by(x), had = out.get(k); if (had) had.push(x); else out.set(k, [x]); }
  return out;
}

const at = (p: { chapter: number; verse: number }) => p.chapter * 1000 + p.verse;
const keyOf = (p: { chapter: number; verse: number }) => `${p.chapter}:${p.verse}`;

/** The passage a range of verses is in: the smallest that holds all of it, or why there is none. */
function unitFor(units: readonly RecordingUnit[], r: VerseRange, whole: boolean): { unit: RecordingUnit; part: VerseRange | null } | RecordingOut {
  const meets = units.filter((u) => u.range && u.range.book === r.book && at(u.range.start) <= at(r.end) && at(r.start) <= at(u.range.end));
  if (!meets.length) return 'not_in_language';
  const size = (u: RecordingUnit) => at(u.range!.end) - at(u.range!.start);
  // A chapter may end a verse or two later in another numbering.
  const slack = whole ? 3 : 0;
  const holds = meets.filter((u) => at(u.range!.start) <= at(r.start) && at(r.end) - slack <= at(u.range!.end)).sort((a, b) => size(a) - size(b));
  const unit = holds[0] ?? (meets.length === 1 ? meets[0]! : null);
  if (!unit) return 'many_passages';
  const u = unit.range!;
  const from = at(r.start) > at(u.start) ? r.start : u.start, to = at(r.end) < at(u.end) ? r.end : u.end;
  const all = at(from) === at(u.start) && (at(to) === at(u.end) || (whole && at(u.end) - at(to) <= slack));
  return { unit, part: all ? null : { book: r.book, start: from, end: to } };
}

/** A passage that is no part of the Bible, by its title in the file's path: "Story 3". */
function titled(units: readonly RecordingUnit[], path: string): RecordingUnit | null {
  const words = bare(path);
  let best: RecordingUnit | null = null, length = 3;
  for (const u of units) {
    const w = bare(u.title);
    if (w.length <= length) continue;
    const i = words.indexOf(w);
    // "Story 1" is not in "Story 12".
    if (i < 0 || (/\d$/.test(w) && /\d/.test(words[i + w.length] ?? ''))) continue;
    best = u; length = w.length;
  }
  return best;
}

const natural = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

export interface PlanInput {
  /** Every file given, in any order; `sound` false for one that is no recording, `broken` for one that does not play. */
  files: readonly { path: string; sound: boolean; broken?: boolean }[];
  languages: readonly RecordingLanguage[];
  /** What the books are called in the languages, beside their English names. */
  books: readonly { book: string; name: string }[];
}

export function planRecordings(given: PlanInput, rules: RecordingRules): RecordingPlan {
  const names: BookNames = bookNames([...Object.entries(rules.books).map(([name, book]) => ({ name, book })), ...given.books]);
  const languages = new Map(given.languages.map((l) => [l.languageId, l]));
  const known = [
    ...Object.entries(rules.languages).map(([word, id]) => ({ word, id })),
    ...given.languages.flatMap((l) => [{ word: l.name, id: l.languageId }, { word: l.code, id: l.languageId }])
  ].filter((k) => languages.has(k.id));
  const gone = new Set(rules.leaveOut);
  const own = given.languages.filter((l) => l.may);

  const files = given.files.map(({ path, sound, broken }): PlacedRecording => {
    const place = rules.places[path], rule = rules.rules.find((r) => fits(r.files, path));
    const none = { path, languageId: null, unitId: null, says: '', version: 1, part: null };
    if (gone.has(path) || rule?.makes === 'none') return { ...none, out: 'left_out' };
    if (!sound) return { ...none, out: 'not_sound' };
    if (broken) return { ...none, out: 'broken' };
    const said: NameSays = (rule?.name ? readByPattern(rule.name, path, names) : null) ?? readName(path, names);
    const languageId = [place?.language, rule?.language].find((id) => id && languages.has(id))
      ?? (said.language ? languageIn(said.language, known) : null) ?? languageIn(path, known) ?? (own.length === 1 ? own[0]!.languageId : null);
    const told = place?.passage ?? rule?.passage;
    const hit = told ? names.find(told) : null;
    // A folder's passage and a name's verses: "all of these are Luke 8", and the file says 8:4.
    const inside = !place?.passage && hit && said.ref && !said.whole && parseRef(said.ref);
    const ref = told ? (inside && hit && overlapsRange(hit.ref, said.ref!) ? said.ref : hit?.ref) : said.ref;
    const whole = ref === hit?.ref ? hit?.whole ?? false : said.whole ?? false;
    const range = ref ? parseRef(ref) : null;
    const order = { version: place?.version ?? rule?.version ?? said.version ?? 1, part: place?.part ?? said.part ?? null };
    const says = range ? `${names.name(range.book)} ${formatRef(range).slice(4)}` : told ?? said.ref ?? '';
    const base = { path, languageId, unitId: null, says, ...order };
    if (!languageId) return { ...base, out: 'no_language' };
    const language = languages.get(languageId)!;
    if (!language.may) return { ...base, out: 'may_not' };
    const units = language.units ?? [];
    const byTitle = titled(units.filter((u) => !u.range), told ?? path);
    const to = range ? unitFor(units, range, whole) : byTitle ? { unit: byTitle, part: null } : told || said.ref ? 'not_in_language' : 'no_passage';
    if (typeof to === 'string') return { ...base, out: to };
    const placed = { ...base, unitId: to.unit.unitId, ...(to.part ? { verses: { from: keyOf(to.part.start), to: keyOf(to.part.end) } } : {}) };
    return to.unit.recorded && rules.existing === 'leave_out' ? { ...placed, out: 'has_recording' } : placed;
  });

  const by = grouped(files.filter((f) => !f.out), (f) => `${f.languageId}\n${f.unitId}`);
  const passages = [...by].map(([key, list]): PassagePlan => {
    const { languageId, unitId } = list[0]!;
    const unit = languages.get(languageId!)!.units!.find((u) => u.unitId === unitId)!;
    return { key, languageId: languageId!, unitId: unitId!, title: unit.title, ...versionsOf(list, unit) };
  });
  const order = new Map<string, number>(given.languages.flatMap((l) => (l.units ?? []).map((u, i) => [`${l.languageId}\n${u.unitId}`, i] as const)));
  passages.sort((a, b) => natural.compare(languages.get(a.languageId)!.name, languages.get(b.languageId)!.name) || order.get(a.key)! - order.get(b.key)!);
  const leftOut = files.filter((f) => f.out === 'left_out').length, placed = files.filter((f) => !f.out).length;
  // The text files that explain the names are no recordings, and no recording is missing for them.
  const others = files.filter((f) => f.out === 'not_sound').length;
  return { files, passages, placed, leftOut, out: files.length - placed - leftOut - others };
}

function overlapsRange(a: string, b: string): boolean {
  const x = parseRef(a), y = parseRef(b);
  return !!x && !!y && x.book === y.book && at(x.start) <= at(y.end) && at(y.start) <= at(x.end);
}

const startOf = (f: PlacedRecording) => { const [c, v] = (f.verses?.from ?? '0:0').split(':'); return Number(c) * 1000 + Number(v); };
const spanOf = (f: Pick<PlacedRecording, 'verses'>) => (f.verses ? `${f.verses.from}-${f.verses.to}` : '');

/**
 * The versions of a passage. A later version has what changed in it, and the
 * earlier recording of every verse that did not: a second take of verse 5
 * alone makes a version with all the other verses as they were.
 */
function versionsOf(list: readonly PlacedRecording[], unit: RecordingUnit): Pick<PassagePlan, 'versions' | 'look'> {
  const look = new Set<RecordingLook>();
  const numbers = [...new Set(list.map((f) => f.version))].sort((a, b) => a - b);
  const slot = (f: PlacedRecording) => `${spanOf(f)}/${f.part ?? ''}`;
  const now = new Map<string, PlacedRecording[]>();
  const versions = numbers.map((n) => {
    const mine = grouped(list.filter((f) => f.version === n), slot);
    // A whole passage in one new version takes the place of everything before it.
    if ([...mine.values()].flat().some((f) => !f.verses)) now.clear();
    // Verses said in other pieces than before: the new pieces stand for all of them.
    const spans = new Set([...mine.values()].flat().map(spanOf));
    for (const [k, was] of now) if (was.some((f) => spans.has(spanOf(f)))) now.delete(k);
    for (const [k, fs] of mine) {
      if (fs.length > 1) look.add('same_verses');
      now.set(k, fs);
    }
    const parts = [...now.values()].flat().sort((a, b) => startOf(a) - startOf(b) || (a.part ?? 0) - (b.part ?? 0) || natural.compare(a.path, b.path));
    return { parts: marked(parts) };
  });
  if (unit.range && versions.some((v) => misses(v.parts, unit.range!))) look.add('missing_verses');
  return { versions, look: [...look] };
}

/** Which verses each part is marked with: its own, "the same as the part above", or none when they would run backwards. */
function marked(parts: readonly PlacedRecording[]): RecordingPart[] {
  let above = '', end = 0;
  return parts.map((f) => {
    if (!f.verses) return { path: f.path, mark: null };
    const span = spanOf(f), from = startOf(f);
    const [c, v] = f.verses.to.split(':');
    const mark = span === above ? 'join' : from > end ? 'set' : null;
    if (mark === 'set') { above = span; end = Number(c) * 1000 + Number(v); } else if (!mark) above = '';
    return { path: f.path, verses: f.verses, mark };
  });
}

/** Do the parts of a version leave out verses of the passage? Chapter ends are not known here, so only gaps inside a chapter and at the passage's start and end count. */
function misses(parts: readonly RecordingPart[], r: VerseRange): boolean {
  if (parts.some((p) => !p.verses)) return false;
  let c = r.start.chapter, v = r.start.verse;
  for (const p of parts) {
    const [fc, fv] = p.verses!.from.split(':').map(Number) as [number, number], [tc, tv] = p.verses!.to.split(':').map(Number) as [number, number];
    if (fc === c ? fv > v : fc > c && fv !== 1) return true;
    if (tc > c || (tc === c && tv >= v)) { c = tc; v = tv + 1; }
  }
  return c < r.end.chapter || (c === r.end.chapter && v <= r.end.verse);
}
