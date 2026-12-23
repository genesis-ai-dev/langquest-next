import { diagConnection, isMissing, withDiag } from '../db';
import { failed, off, ok, type Alert, type Section } from '../section';
import type { Env } from '../env';

/**
 * The Verse timings page (Caleb, 2026-12-16): how far the batch run of verse timings is
 * (docs/decisions/2026-12-16-verse-timings-for-every-bible-brain-recording.md, .github/workflows/timings.yml)
 * and about when it ends, from diag.ops_timings() as diag_reader.
 */
export interface Timings {
  jobs: { total: number; waiting: number; running: number; finished: number; failed: number };
  bibles: number;
  languages: number;
  languagesDone: number;
  chapters: { passed: number; failed: number };
  /** Chapters still to time, about: what each open job's aligner counted, else what its books hold. */
  remaining: number;
  /** Chapters an hour over the last 6 hours. */
  perHour: number;
  lastHour: number;
  lastSavedAt: string | null;
  days: { day: string; n: number }[];
  /** Chapters saved in each hour of the last 60 days (the hour's start), for the line of chapters timed over time. */
  hours?: { at: string; n: number }[];
  /** Chapters saved before the first of those hours, or before the save time was kept: where the line starts. */
  before?: number;
  /** The latest verdict on each sample chapter (/timings-review). */
  reviews: { good: number; close: number; off: number };
  failedJobs: { bibleId: string; bibleName: string | null; language: string; fileset: string; books: number; error: string; at: string }[];
}

const MIGRATION = 'Needs migration 20261217060000_ops_timings.sql on this database.';
export const TIMINGS_WORKFLOW = 'https://github.com/genesis-ai-dev/langquest-next/actions/workflows/timings.yml';
/** Jobs wait and nothing was saved for this long: the aligners do not run. */
const STALLED_MS = 3 * 3600_000;
/**
 * A job now and then ends with an error: Bible Brain lacks a chapter, or its audio and text do not match. LangQuest
 * lives with that (Caleb, 2026-12-22, LAN-517): the recording has no timings there, and the page lists the job. So
 * many in a day is a fault of ours or of the run, as on 2026-12-19 (606 in half an hour).
 */
const MANY_FAILED = 10;
const FAILED_MS = 24 * 3600_000;
/** diag.ops_timings lists the newest 30 only. */
const LISTED = 30;

/** About how many days the chapters left take at this pace, or null when the run has no pace yet. */
export function daysLeft(t: Pick<Timings, 'remaining' | 'perHour'>): number | null {
  if (!t.remaining) return 0;
  return t.perHour > 0 ? t.remaining / t.perHour / 24 : null;
}

export function timingsAlerts(t: Timings, now = Date.now()): Alert[] {
  const out: Alert[] = [];
  const open = t.jobs.waiting + t.jobs.running;
  const last = t.lastSavedAt ? Date.parse(t.lastSavedAt) : null;
  if (open > 0 && (last === null || now - last > STALLED_MS)) {
    out.push({ level: 'problem', key: 'timings-stalled', link: TIMINGS_WORKFLOW,
      text: `${open} verse timing jobs wait, but no chapter was timed for 3 hours: the aligners on GitHub do not run (Verse timings).` });
  }
  const lately = t.failedJobs.filter((j) => now - Date.parse(j.at) < FAILED_MS).length;
  if (lately >= MANY_FAILED) {
    out.push({ level: 'watch', key: 'timings-jobs-failed', link: TIMINGS_WORKFLOW,
      text: `${lately}${lately >= LISTED ? ' or more' : ''} verse timing jobs ended with an error in the last 24 hours (Verse timings).` });
  }
  return out;
}

export async function timingsSection(env: Pick<Env, 'DIAG'>): Promise<Section> {
  try {
    return await withDiag(diagConnection(env), async (query) => {
      const t = await query<Timings>('select diag.ops_timings() as v');
      return ok(t, timingsAlerts(t));
    });
  } catch (e) {
    return isMissing(e) ? off(MIGRATION) : failed(e instanceof Error ? e.message : String(e));
  }
}
