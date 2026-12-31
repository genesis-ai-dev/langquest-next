/**
 * What the assistant reads of a team's recordings and what it may change
 * (docs/own-content.md, Recordings). It reads names, folders and the words of
 * the text files beside them. It hears nothing and places nothing itself: it
 * answers with rules, our code runs them, and an admin listens.
 */
import { plainWords } from '../inline';
import { OUTLINE_CHARS } from '../assistant';
import { forContent, type OtherFile } from '../otherUpload';
import type { SourceFile } from '../source';
import { isPattern } from './names';
import { grouped, type RecordingLanguage, type RecordingPlan, type PlacedRecording } from './plan';
import type { RecordingPlace, RecordingRule, RecordingRules } from './rules';

const NAMES = 160, OTHERS = 30, UNITS = 25, LANGUAGES = 80, WORDS = 9000;

/** A language's short name in the outline: ids are long, and the assistant gives them back. */
const shortIds = (languages: readonly RecordingLanguage[]) => new Map(languages.map((l, i) => [l.languageId, `L${i + 1}`]));

/** Files of every folder and every outcome, not the first of a long list. */
function spread(files: readonly PlacedRecording[], max: number): PlacedRecording[] {
  const groups = [...grouped(files, (f) => `${f.out ?? ''}\n${f.path.split('/').slice(0, -1).join('/')}`).values()];
  const out: PlacedRecording[] = [];
  for (let i = 0; out.length < max && groups.some((g) => g.length > i); i++) for (const g of groups) if (g[i] && out.length < max) out.push(g[i]!);
  return out;
}

/**
 * The names, where our code put each, the languages and passages there are, and the text files' words. `open`: the file in front of the admin;
 * `others`: the files that are no recordings; `has`: what the organization has already (`whatOrgHas`). */
export function recordingsOutline(plan: RecordingPlan, rules: RecordingRules, languages: readonly RecordingLanguage[], texts: readonly SourceFile[], more: { open?: string | undefined; others?: readonly OtherFile[]; has?: readonly string[] } = {}): string {
  const { open, others = [], has = [] } = more;
  const short = shortIds(languages), out: string[] = [];
  let left = OUTLINE_CHARS;
  const say = (s: string) => { if (s.length + 1 <= left) { out.push(s); left -= s.length + 1; } };
  const id = (x: string | undefined) => (x ? short.get(x) ?? '' : undefined);
  say('# The rules now');
  say(JSON.stringify({
    rules: rules.rules.map((r) => ({ ...r, ...(r.language ? { language: id(r.language) } : {}) })), languages: Object.fromEntries(Object.entries(rules.languages).map(([w, l]) => [w, id(l)])),
    books: rules.books, existing: rules.existing
  }));
  say(`Put somewhere by hand: ${Object.keys(rules.places).length}. Left out by hand: ${rules.leaveOut.length}.`);
  say('# What they made');
  say(`${plan.files.length} files: ${plan.placed} go to ${plan.passages.length} passages, ${plan.out} do not come in, ${plan.leftOut} left out.`);
  for (const [why, list] of grouped(plan.files.filter((f) => f.out), (f) => f.out!)) say(`${why}: ${list.length}, as ${list.slice(0, 3).map((f) => JSON.stringify(f.path)).join(', ')}`);
  const doubt = plan.passages.filter((p) => p.look.length);
  if (doubt.length) say(`To look at: ${doubt.slice(0, 10).map((p) => `${p.title} (${p.look.join(', ')})`).join('; ')}`);
  const used = new Set(plan.files.map((f) => f.languageId));
  say('# Languages');
  for (const l of [...languages].sort((a, b) => Number(used.has(b.languageId)) - Number(used.has(a.languageId))).slice(0, LANGUAGES)) {
    const units = used.has(l.languageId) || languages.length === 1 ? l.units ?? [] : [];
    const some = units.filter((_u, i) => i % Math.max(1, Math.ceil(units.length / UNITS)) === 0);
    say(`${short.get(l.languageId)}: ${JSON.stringify(l.name)} code ${l.code}${l.may ? '' : ' (this person may not record in it)'}${units.length ? `; ${units.length} passages, ${units.filter((u) => u.recorded).length} with a published recording, as ${some.map((u) => u.title).join('; ')}` : ''}`);
  }
  const line = (f: PlacedRecording) => `${JSON.stringify(f.path)} -> ${f.out ? `NOT IN (${f.out})` : 'in'} ${[id(f.languageId ?? undefined), f.says, f.verses ? `verses ${f.verses.from}-${f.verses.to}` : '', `version ${f.version}`, f.part ? `part ${f.part}` : ''].filter(Boolean).join(', ')}`;
  const front = plan.files.find((f) => f.path === open);
  if (front) { say('# In front of the admin now'); say(line(front)); }
  if (others.length) {
    say(`# Other files here, which are no recordings: ${others.length}`);
    // Some of each kind, so sixty books of a Bible do not hide one table.
    for (const [, list] of grouped(others, (f) => `${f.kind} ${f.explains}`)) {
      for (const f of list.slice(0, OTHERS / 5)) say(`${JSON.stringify(f.path)}: ${f.kind}${f.found ? `, ${f.found}` : ''} -> ${f.explains ? 'says what the names mean' : forContent(f) ? 'our code thinks it is for the other upload' : 'our code does not know what it is'}`);
      if (list.length > OTHERS / 5) say(`and ${list.length - OTHERS / 5} more of these`);
    }
  }
  if (has.length) { say('# What the organization has in LangQuest now'); for (const h of has) say(h); }
  if (texts.length) {
    say('# The words of the text files beside them');
    let words = WORDS;
    for (const t of texts.slice(0, 10)) {
      const all = [t.columns?.join(' | ') ?? '', ...t.parts.map((p) => (p.kind === 'row' ? p.cells.join(' | ') : p.kind === 'text' ? plainWords(p.text) : ''))].filter(Boolean).join('\n').slice(0, words);
      words -= all.length;
      if (all) say(`## ${t.path}\n${all}`);
    }
  }
  say(`# Names, ${Math.min(NAMES, plan.files.length)} of ${plan.files.length}`);
  for (const f of spread(plan.files, NAMES)) say(line(f));
  return out.join('\n');
}

/** What the assistant answers with: the whole list of rules, and the words and places that are new. Languages are the outline's short names. */
export interface RecordingsChange {
  rules: RecordingRule[];
  languages: { word: string; language: string }[];
  books: { word: string; book: string }[];
  places: ({ id: string } & RecordingPlace)[];
  leaveOut: string[];
  bringBack: string[];
  existing: RecordingRules['existing'];
}

/** The rules with the assistant's change in them: a language or file that is not there, and a pattern that cannot be read, are left. */
export function withRecordingsChange(rules: RecordingRules, change: RecordingsChange, languages: readonly RecordingLanguage[], paths: ReadonlySet<string>): RecordingRules {
  const long = new Map([...shortIds(languages)].map(([l, s]) => [s, l]));
  const language = (s: string | undefined) => (s ? long.get(s) : undefined);
  const back = new Set(change.bringBack);
  const places = { ...rules.places };
  for (const { id, language: l, ...rest } of change.places) {
    if (!paths.has(id)) continue;
    const to = language(l);
    places[id] = { ...places[id], ...rest, ...(to ? { language: to } : {}) };
  }
  return {
    rules: change.rules.flatMap(({ language: l, name, ...r }) => {
      const to = language(l);
      if ((l && !to) || (name && !isPattern(name))) return [];
      return [{ ...r, ...(name ? { name } : {}), ...(to ? { language: to } : {}) }];
    }),
    languages: { ...rules.languages, ...Object.fromEntries(change.languages.flatMap((w) => { const to = language(w.language); return to && w.word ? [[w.word, to]] : []; })) },
    books: { ...rules.books, ...Object.fromEntries(change.books.flatMap((b) => (b.word && /^[1-3A-Z][A-Z0-9]{2}$/.test(b.book) ? [[b.word, b.book]] : []))) },
    places, existing: change.existing,
    leaveOut: [...new Set([...rules.leaveOut.filter((x) => !back.has(x)), ...change.leaveOut.filter((x) => paths.has(x))])]
  };
}
