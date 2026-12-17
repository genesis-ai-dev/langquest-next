import { diagConnection, isMissing, withDiag } from '../db';
import { failed, off, ok, type Section } from '../section';
import type { Env } from '../env';

/**
 * One issue's flow through the agents, for the lanes on its card (pageFlow.ts,
 * docs/decisions/2026-12-17-each-issue-card-shows-its-agents-and-tokens.md): every kept step, the research item that
 * found it, its after-merge checks, the times of the instructions sent from its card, and the Claude sessions that
 * worked on it with their tokens, from diag.ops_issue_flow() as diag_reader. Facts, times and numbers; no words of a
 * person. Read only when an admin opens the lanes on a card.
 */

export const ISSUE = /^[A-Z]{1,10}-[0-9]{1,7}$/;
const FLOW_MIGRATION = 'Needs migration 20261217063000_claude_sessions.sql on this database.';

export async function issueFlowSection(env: Pick<Env, 'DIAG'>, issue: string): Promise<Section> {
  if (!ISSUE.test(issue)) return failed('Not an issue id');
  try {
    return await withDiag(diagConnection(env), async (query) => {
      const flow = await query<Record<string, unknown> | null>('select diag.ops_issue_flow($1) as v', [issue]);
      return ok({ ...(flow ?? { issue, steps: [], checks: [], notes: [], sessions: [] }), now: new Date().toISOString() }, []);
    });
  } catch (e) {
    return isMissing(e) ? off(FLOW_MIGRATION) : failed(e instanceof Error ? e.message : String(e));
  }
}
