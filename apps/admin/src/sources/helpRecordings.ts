import { diagConnection, isMissing, withDiag } from '../db';
import { failed, off, ok, type Alert, type Section } from '../section';
import type { Env } from '../env';
import { LANGUAGE_NAMES } from './videos';

/**
 * The page Help recordings (docs/localization.md "Help audio", pageHelpRecordings.ts): the runs of the weekly job that
 * records help mode's new words (.github/workflows/help-recordings.yml), from diag.ops_help_recordings() as
 * diag_reader. A run that fails is a line of the automatic jobs (pageCode.ts JOB_SAID); this part has the one that a
 * failed run cannot raise: no run at all.
 */
export interface HelpRecordingRun {
  /** The run on GitHub. */
  run: number;
  startedAt: string;
  /** When the job last said how far it is; and when it ended, null while it works or when it was cut off. */
  savedAt: string;
  finishedAt: string | null;
  /** What Gemini bills for it, in US dollars. */
  usd: number;
  problem: string | null;
  languages: {
    language: string;
    /** Its English name, for the page. */
    name?: string;
    /** The lines help can say, those of them that had no recording when the run began, and what became of these. */
    lines: number; missing: number; made: number; failed: number; bytes: number;
    /** Some of the lines it recorded: the file's name and the words. Only on the newest runs. */
    examples?: [string, string][];
  }[];
}

const MIGRATION = 'Needs migration 20261231183000_help_recording_runs.sql on this database.';
const WORKFLOW = 'https://github.com/genesis-ai-dev/langquest-next/actions/workflows/help-recordings.yml';
/** The job runs each Sunday; GitHub starts a scheduled run up to a few hours late, and one takes up to 4 hours. */
const LATE_MS = 8 * 24 * 3600_000;

export function helpRecordingsAlerts(runs: HelpRecordingRun[], now = Date.now()): Alert[] {
  const newest = runs[0];
  if (!newest || now - Date.parse(newest.startedAt) < LATE_MS) return [];
  return [{ level: 'watch', key: 'help-recordings-late', link: WORKFLOW,
    text: `The weekly job that records new help words last ran ${Math.floor((now - Date.parse(newest.startedAt)) / 86_400_000)} days ago. New help words have no play button on phones until it runs.` }];
}

export async function helpRecordingsSection(env: Pick<Env, 'DIAG'>): Promise<Section> {
  try {
    return await withDiag(diagConnection(env), async (query) => {
      const runs = await query<HelpRecordingRun[]>('select diag.ops_help_recordings() as v');
      return ok(runs.map((r) => ({ ...r, languages: r.languages.map((l) => ({ ...l, name: LANGUAGE_NAMES[l.language] ?? l.language })) })), helpRecordingsAlerts(runs));
    });
  } catch (e) {
    return isMissing(e) ? off(MIGRATION) : failed(e instanceof Error ? e.message : String(e));
  }
}
