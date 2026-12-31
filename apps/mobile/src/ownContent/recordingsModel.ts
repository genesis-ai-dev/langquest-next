// A team's own recordings on the page (docs/own-content.md, Recordings):
// changing the rules by hand, and what each step lists. Pure.
import {
  emptyRules, fileName, RECORDING_OUTS, type ContentRules, type PassagePlan, type PlacedRecording, type RecordingOut, type RecordingPlace, type RecordingPlan, type RecordingRule, type RecordingRules
} from '@langquest-next/own-content';

/** Saved with the organization's other rules, as one part of them. */
export const kept = (recordings: RecordingRules): ContentRules => ({ ...emptyRules('eng'), recordings });

export const folderOf = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf('/')));
const pattern = (folder: string) => (folder ? `${folder}/*` : '*');

/** The rule of a whole folder, without one that says nothing. */
export function setFolder(rules: RecordingRules, folder: string, change: Pick<RecordingRule, 'language' | 'version' | 'passage'>): RecordingRules {
  const files = pattern(folder), was = rules.rules.find((r) => r.files === files && r.makes === 'recordings');
  const next: RecordingRule = { files, makes: 'recordings', ...was, ...change };
  for (const k of ['language', 'version', 'passage'] as const) if (next[k] === undefined) delete next[k];
  const says = !!(next.name || next.language || next.version !== undefined || next.passage);
  // The deepest folder comes first: the first rule that fits a file is its rule.
  const depth = (r: RecordingRule) => r.files.split('/').length;
  return { ...rules, rules: [...rules.rules.filter((r) => r !== was), ...(says ? [next] : [])].sort((a, b) => depth(b) - depth(a)) };
}

/** Every file of the upload is in this language, or (null) the names say it. */
export const setAllLanguage = (rules: RecordingRules, languageId: string | null): RecordingRules => setFolder(rules, '', { language: languageId ?? undefined } as Pick<RecordingRule, 'language'>);

export function setFile(rules: RecordingRules, path: string, change: RecordingPlace): RecordingRules {
  const next: RecordingPlace = { ...rules.places[path], ...change };
  for (const k of Object.keys(next) as (keyof RecordingPlace)[]) if (next[k] === undefined || next[k] === '') delete next[k];
  const { [path]: _was, ...places } = rules.places;
  return { ...rules, places: Object.keys(next).length ? { ...places, [path]: next } : places };
}

export const setLeftOut = (rules: RecordingRules, paths: readonly string[], out: boolean): RecordingRules => {
  const set = new Set(rules.leaveOut);
  for (const p of paths) if (out) set.add(p); else set.delete(p);
  return { ...rules, leaveOut: [...set] };
};

export interface OutGroup { why: RecordingOut; files: PlacedRecording[] }
/** The files that do not come in, by reason, the most first; what an admin left out is last. */
/** Not something to look at: the admin left it out, or it is a text file that explains the names. */
export const isAside = (why: RecordingOut): boolean => why === 'left_out' || why === 'not_sound';
export function outGroups(plan: RecordingPlan): OutGroup[] {
  return RECORDING_OUTS.map((why) => ({ why, files: plan.files.filter((f) => f.out === why) })).filter((g) => g.files.length)
    .sort((a, b) => Number(isAside(a.why)) - Number(isAside(b.why)) || b.files.length - a.files.length);
}

/** Our count, as the assistant's panel and the bar read it. */
export const countOf = (plan: RecordingPlan) => ({ in: plan.placed, changed: 0, out: plan.out, left_out: plan.leftOut });

export interface LanguageCount { languageId: string; passages: number; files: number }
export function byLanguage(passages: readonly PassagePlan[]): LanguageCount[] {
  const out = new Map<string, { passages: number; files: Set<string> }>();
  for (const p of passages) {
    const c = out.get(p.languageId) ?? { passages: 0, files: new Set<string>() };
    c.passages++;
    for (const v of p.versions) for (const x of v.parts) c.files.add(x.path);
    out.set(p.languageId, c);
  }
  return [...out].map(([languageId, c]) => ({ languageId, passages: c.passages, files: c.files.size }));
}

/** The languages the files name whose passages are not read yet. */
export const toRead = (plan: RecordingPlan, known: ReadonlySet<string>): string[] => [...new Set(plan.files.flatMap((f) => (f.languageId && f.out !== 'may_not' && !known.has(f.languageId) ? [f.languageId] : [])))];

/** "8:4–6", "8:4–9:2" and "8:4". */
export function versesShown(v: { from: string; to: string }): string {
  if (v.from === v.to) return v.from;
  return v.from.split(':')[0] === v.to.split(':')[0] ? `${v.from}–${v.to.split(':')[1]}` : `${v.from}–${v.to}`;
}

/** A name short enough for a row, with the folder it is in. */
export const shortPath = (path: string): string => { const f = folderOf(path).split('/').at(-1); return f ? `${f}/${fileName(path)}` : fileName(path); };
