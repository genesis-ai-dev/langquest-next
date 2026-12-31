import { diagConnection, isMissing, withDiag } from '../db';
import { failed, off, ok, type Section } from '../section';
import type { Env } from '../env';

/**
 * The page Agent sessions (docs/app-agents.md, "Each session on the dashboard", pageAgentSessions.ts): the newest 40
 * records of the weekly groups of agents that use the app, each with its sessions, from diag.ops_agent_runs() as
 * diag_reader. It has no lines of its own: what a group finds is an issue, and a run that fails is a line of the
 * automatic jobs (pageCode.ts JOB_SAID).
 */
export interface AgentRunRecord {
  /** The run on GitHub, and the group (scripts/app-agents/groups.mjs). */
  run: number;
  group: string;
  at: string;
  situation: string | null;
  /** What the group found, with the issue it became or that had it already; null when it was not filed. */
  findings: { title: string; issue: string | null }[];
  sessions: {
    n: number; who: string; goal: string; ended: 'done' | 'stopped' | 'failed'; steps: number | null; minutes: number | null; did: string | null; features: string[];
    /** The finding it led to: its place in findings, from 0. */
    finding: number | null;
    /** A picture's path for /ops/api/issue-file, and a team's own page here. */
    picture: string | null; look: string | null;
  }[];
}

const MIGRATION = 'Needs migration 20261231041700_agent_runs.sql on this database.';

export async function agentRunsSection(env: Pick<Env, 'DIAG'>): Promise<Section> {
  try {
    return await withDiag(diagConnection(env), async (query) => ok(await query<AgentRunRecord[]>('select diag.ops_agent_runs() as v')));
  } catch (e) {
    return isMissing(e) ? off(MIGRATION) : failed(e instanceof Error ? e.message : String(e));
  }
}
