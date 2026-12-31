/**
 * The saved rules of a team's own recordings (docs/own-content.md,
 * Recordings): how the files of a folder become recordings of passages. Data,
 * not code, as the rest of the rules are: names.ts and plan.ts read them, so
 * the same folder goes the same way again, and next month's folder too.
 */
export interface RecordingRule {
  /** Which files: the whole path or a pattern (`Zulu/*`); the first rule that fits a file is its rule. */
  files: string;
  makes: 'recordings' | 'none';
  /**
   * How their names read, as `{language}/{book} {chapter}_{verse}-{toVerse} v{version}`: the path without
   * its ending. Left out: names.ts reads the name by itself.
   */
  name?: string;
  /** The language (its id), passage and version of every file it fits, whatever the names say. */
  language?: string;
  passage?: string;
  /** A later version has a greater number: 1 when nothing says it, 0 for one before it, 9999 for one after all. */
  version?: number;
}

/** What an admin or the assistant said about one file. */
export interface RecordingPlace { language?: string; passage?: string; version?: number; part?: number }

export interface RecordingRules {
  rules: RecordingRule[];
  /** What a word of the names stands for: a language's id, or a book's code. */
  languages: Record<string, string>;
  books: Record<string, string>;
  places: Record<string, RecordingPlace>;
  leaveOut: string[];
  /** A passage that has a published recording already: leave these files out, or add them as its newest version. */
  existing: 'leave_out' | 'newest';
}

export const emptyRecordingRules = (): RecordingRules => ({ rules: [], languages: {}, books: {}, places: {}, leaveOut: [], existing: 'leave_out' });

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown, max = 400): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;
const only = (o: Record<string, unknown>, keys: readonly string[]) => Object.keys(o).every((k) => keys.includes(k));
const optional = (v: unknown, max = 400) => v === undefined || text(v, max);
const number = (v: unknown) => v === undefined || (Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 9999);
const words = (v: unknown, max: number) => isObj(v) && Object.keys(v).length <= 1000 && Object.entries(v).every(([k, x]) => text(k, 120) && text(x, max));

/** Why a value is not the rules of recordings, or null. */
export function recordingRulesError(v: unknown): string | null {
  if (!isObj(v) || !only(v, ['rules', 'languages', 'books', 'places', 'leaveOut', 'existing'])) return 'recordings say rules, languages, books, places, leaveOut and existing';
  if (!Array.isArray(v['rules']) || v['rules'].length > 200) return 'rules must be a list of at most 200 rules';
  for (const r of v['rules'] as unknown[]) {
    if (!isObj(r) || !text(r['files']) || !only(r, ['files', 'makes', 'name', 'language', 'passage', 'version'])) return 'a rule of recordings has files, makes, name, language, passage and version';
    if (r['makes'] !== 'recordings' && r['makes'] !== 'none') return 'files make recordings or none';
    if (!optional(r['name']) || !optional(r['language']) || !optional(r['passage']) || !number(r['version'])) return 'name, language and passage are short text, and version is a number';
  }
  if (!words(v['languages'], 200)) return 'languages say what a word stands for';
  if (!words(v['books'], 3)) return 'books say which book code a word stands for';
  if (!isObj(v['places']) || !Object.values(v['places']).every((p) => isObj(p) && only(p, ['language', 'passage', 'version', 'part'])
    && optional(p['language']) && optional(p['passage']) && number(p['version']) && number(p['part']))) return 'places of recordings say language, passage, version and part';
  if (!Array.isArray(v['leaveOut']) || !(v['leaveOut'] as unknown[]).every((x) => text(x, 1000))) return 'leaveOut must be a list of paths';
  if (v['existing'] !== 'leave_out' && v['existing'] !== 'newest') return 'existing is leave_out or newest';
  return null;
}
