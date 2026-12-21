import { diagConnection, isMissing, withDiag } from '../db';
import { failed, off, ok, type Section } from '../section';
import type { Env } from '../env';

/**
 * The Frontier Claude plan's hourly readings over a time, for the window the top line's "Claude plan" button opens on
 * every page (pagePlanLine.ts, docs/decisions/2026-12-21-every-dashboard-page-shows-the-claude-plan-line.md): the
 * share used of each 5-hour window and of the week, and the runs that could not read it (the plan was full), from
 * diag.ops_claude_plan() as diag_reader. Numbers and times only. Read only when an admin opens the window.
 */

/** How far back the window may ask, in days: the drawing's longest range is 4 weeks. */
export const PLAN_LINE_DAYS = { least: 1, most: 35, usual: 7 } as const;
const PLAN_LINE_MIGRATION = 'Needs migration 20261221173000_claude_plan_readings.sql on this database.';

/** The days the page asked for, as a whole number in range, or the usual. */
export function planLineDays(asked: string | null): number {
  const n = Number(asked);
  if (!asked || !Number.isInteger(n)) return PLAN_LINE_DAYS.usual;
  return Math.min(PLAN_LINE_DAYS.most, Math.max(PLAN_LINE_DAYS.least, n));
}

export async function claudePlanLineSection(env: Pick<Env, 'DIAG'>, days: number, now = new Date()): Promise<Section> {
  // A window's start lies 5 hours, and the week's 7 days, before the first reading the range shows.
  const since = new Date(now.getTime() - (days + 7) * 86_400_000).toISOString();
  try {
    return await withDiag(diagConnection(env), async (query) => {
      const readings = await query<unknown[] | null>('select diag.ops_claude_plan($1::timestamptz) as v', [since]);
      return ok({ days, since, readings: readings ?? [], now: now.toISOString() }, []);
    });
  } catch (e) {
    return isMissing(e) ? off(PLAN_LINE_MIGRATION) : failed(e instanceof Error ? e.message : String(e));
  }
}
