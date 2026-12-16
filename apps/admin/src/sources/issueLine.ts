import { diagConnection, isMissing, withDiag } from '../db';
import { failed, off, ok, type Section } from '../section';
import type { Env } from '../env';

/**
 * The timeline of the User issues page (docs/decisions/2026-12-15-user-issues-timeline.md, pageIssueLine.ts):
 * every kept step of each issue with a step in the last 90 days, the oldest first, from
 * diag.ops_user_issue_line() as diag_reader. Only the facts that decide an issue's state on a day: the kind of
 * step, the fix's decision and verdict, Linear's state and the pull request; no words. Read only when an admin
 * opens the timeline, so the page's other reads do not wait on it.
 */

/** One step: its time, kind (ops.user_issue_steps.kind), the fix's decision and verdict, Linear's state, the pull request. */
export interface LineStep { at: string; k: string; dec?: string; ver?: string; st?: string; pr?: number }

const LINE_MIGRATION = 'Needs migration 20261215050000_ops_user_issue_line.sql on this database.';

export async function issueLineSection(env: Pick<Env, 'DIAG'>): Promise<Section> {
  try {
    return await withDiag(diagConnection(env), async (query) => {
      const steps = await query<Record<string, LineStep[]> | null>('select diag.ops_user_issue_line() as v');
      return ok({ steps: steps ?? {}, now: new Date().toISOString() }, []);
    });
  } catch (e) {
    return isMissing(e) ? off(LINE_MIGRATION) : failed(e instanceof Error ? e.message : String(e));
  }
}
