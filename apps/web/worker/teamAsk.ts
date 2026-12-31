import { FOUND_LABEL } from '../../../scripts/watch-model.mjs';
import type { RunStart } from './startRun';

/**
 * "Send to the fix team" in the chat of the map (docs/stage-map.md, "Send to the fix team"): the change of the page
 * that a person asked for and Claude wrote down, filed as an issue in that person's name, with the same words as an
 * instruction to the agent team (docs/agent-team.md), which starts at once. A change that follows an instruction
 * waits for a person (scripts/agent-team.mjs gate).
 */

export interface TeamAsk { kind: 'team-ask'; title: string; text: string }

const TITLE_MAX = 120;
/** As ops.user_issue_notes keeps an instruction. */
const TEXT_MAX = 2000;
const textOf = (v: unknown, max: number) => (typeof v === 'string' && v.trim() && v.trim().length <= max ? v.trim() : null);

/** What the dashboard sent, checked; null when it is not a good request. */
export function parseTeamAsk(input: unknown): TeamAsk | null {
  const a = input as { title?: unknown; text?: unknown };
  const title = textOf(a.title, TITLE_MAX)?.replace(/\s+/g, ' ');
  const text = textOf(a.text, TEXT_MAX);
  return title && text ? { kind: 'team-ask', title, text } : null;
}

export const teamAskDescription = (text: string) => [
  'An admin asked for this in the chat with Claude on the ops dashboard\'s map of the videos and the issues, and sent it to the fix team from there.',
  text.split('\n').map((l) => `> ${l}`).join('\n'),
  'The page: `apps/admin/map` and `apps/admin/src/pageStageMap.ts` (`docs/stage-map.md`; `npm run build:map` after a change in `apps/admin/map`).'
].join('\n\n');

/** What a request needs (opsActions.ts ActionDeps has the rest). */
export interface TeamAskDeps {
  staffIssue(by: string, op: 'new' | 'change', p: Record<string, unknown>): Promise<unknown>;
  /** An instruction on an issue that the watch does not know yet (`ops_user_issue_instruct`, p_named): its id, or `full`. */
  instructNamed(issue: string, text: string, by: string): Promise<string>;
  startRun(workflow: 'user-issues.yml'): Promise<RunStart>;
  record(row: { profileId: string; action: string; target: string; result: 'ok' | 'refused' | 'error'; detail?: string }): Promise<void>;
}

/**
 * Files the issue, keeps the instruction and starts the agent team. The label comes last: the watch gives each open
 * issue that has it to the team (scripts/user-issues-text.mjs agentIssuesToAdd), and without the instruction a change
 * can merge with no person. With the label the issue has a card on the page User issues, where the change is merged.
 */
export async function sendToTeam(deps: TeamAskDeps, by: string, ask: TeamAsk): Promise<{ ok: true; result: string; run: RunStart }> {
  const made = await deps.staffIssue(by, 'new', { title: ask.title, description: teamAskDescription(ask.text), priority: 0, labels: [], assignee: null }) as { issue: string };
  await deps.record({ profileId: by, action: 'issue_new', target: 'new issue', result: 'ok', detail: made.issue });
  const note = await deps.instructNamed(made.issue, ask.text, by);
  await deps.staffIssue(by, 'change', { issue: made.issue, labelsAdd: [FOUND_LABEL] });
  const run = await deps.startRun('user-issues.yml').catch((): RunStart => 'error');
  await deps.record({ profileId: by, action: 'user_issue_note', target: made.issue, result: 'ok', detail: `note:${note}:run:${run}` });
  return { ok: true, result: made.issue, run };
}
