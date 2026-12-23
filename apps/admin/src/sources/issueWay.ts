/**
 * The way that one issue went over the map of the videos and the issues ("Follow one issue", docs/stage-map.md): from
 * its source, each stage that a kept record puts it at, and when. The records are the changes of its state
 * (diag.ops_issue) and the steps of the watch and the fix team (diag.ops_issue_flow), both as diag_reader. The rules
 * that turn a record into a stage are those of the replay (stageMap.ts). Read when an admin chooses the issue; no text
 * of the issue goes out but its title.
 */
import type { IssueWay, WayStep } from '../../map/host';
import { diagConnection, isMissing, withDiag } from '../db';
import type { Env } from '../env';
import { failed, off, ok, type Section } from '../section';
import { SOURCE_STAGE, sourceOf, stageAfter } from './stageMap';

/** What the way needs of diag.ops_issue(). */
export interface WayIssue {
  number: number; title: string; state: string; stateType: string; closed: boolean; createdAt: string;
  events: { at: string; toState: string | null }[];
}
/** What it needs of diag.ops_issue_flow(). */
export interface WayFlow { steps: { at: string; kind: string; detail: Record<string, unknown> | null; pr: number | null }[] }

const seconds = (at: string) => Math.floor(Date.parse(at) / 1000);
const word = (v: unknown) => (typeof v === 'string' ? v : undefined);
/** The states of an issue that nobody closed, and that no change brings live now. */
const WAITS = new Set(['Backlog', 'Todo', 'In Progress']);
const ENDS = new Set(['closed', 'canceled']);
/** Records this close together are of one moment. */
const MOMENT_S = 300;

export function wayOf(issue: WayIssue, flow: WayFlow): IssueWay {
  const kinds = flow.steps.map((s) => word(s.detail?.family)).filter((k) => k !== undefined);
  const [title] = /^(Tutorial feedback|Nightly|Research|User issue)/.exec(issue.title) ?? [];
  const source = sourceOf({ ...(title ? { title } : {}), kinds });
  // The look at the films gives an issue to a person, or to the fix team as any other issue.
  const first = source === 'film' ? 'vperson' : 'start';
  const made = seconds(issue.createdAt);
  // The issue's own changes of state are exact. The watch writes the same changes down later, in its steps.
  const records: WayStep[] = [
    ...issue.events.flatMap((e): WayStep[] => (e.toState ? [{ at: seconds(e.at), to: '', k: 'state', st: e.toState }] : [])),
    ...flow.steps.filter((s) => s.kind !== 'state').map((s): WayStep => {
      const dec = word(s.detail?.decision);
      return { at: seconds(s.at), to: '', k: s.kind, ...(dec ? { dec } : {}), ...(s.pr ? { pr: s.pr } : {}) };
    })
  ].sort((a, b) => a.at - b.at);

  const steps: WayStep[] = [];
  let here = '';
  let tried = false;
  for (const r of records) {
    const last = steps[steps.length - 1];
    let to = stageAfter(r, false);
    if (r.k === 'handed' || r.k === 'taken') tried = true;
    // The watch writes down later what closed an issue. Only new work moves it on from there.
    if (ENDS.has(here) && ['fix', 'merged', 'closed'].includes(r.k)) continue;
    if (r.k === 'state' && WAITS.has(r.st!)) {
      if (ENDS.has(here)) { to = tried ? 'fix' : first; r.k = 'again'; } else if (r.st === 'In Progress' && (here || first) === 'start') { to = 'start'; r.k = 'began'; }
    }
    // "Live" for a moment, and then on its way again: the change was not live yet.
    if (to === 'live' && last?.to === 'closed' && r.at - last.at < MOMENT_S) { steps.pop(); here = steps[steps.length - 1]?.to ?? ''; }
    if (!to || (to === here && r.k !== 'began')) continue;
    // A fix that a person must look at comes from the rule "May it merge with no person?".
    steps.push({ ...r, to, ...(to === 'yes' ? { via: 'may' } : {}) });
    here = to;
  }
  // A new issue goes from its source to its first stage. With no record at that time, a person must start it.
  const start = steps[0];
  if (start && (start.k === 'filed' || start.at - made < MOMENT_S)) start.at = Math.max(start.at, made);
  else steps.unshift({ at: made, to: first, k: 'made' });
  const end = issue.closed ? (issue.stateType === 'completed' ? 'closed' : 'canceled') : null;
  if (end && steps[steps.length - 1]!.to !== end) steps.push({ at: records[records.length - 1]?.at ?? made, to: end, k: 'state', st: issue.state });
  return { n: issue.number, title: issue.title, state: issue.state, closed: issue.closed, made, from: SOURCE_STAGE[source], steps };
}

export async function issueWaySection(env: Pick<Env, 'DIAG'>, n: number): Promise<Section> {
  try {
    const { issue, flow } = await withDiag(diagConnection(env), async (query) => ({
      issue: await query<WayIssue | null>('select diag.ops_issue($1::int) as v', [n]),
      flow: await query<WayFlow | null>('select diag.ops_issue_flow($1) as v', [`LAN-${n}`])
    }));
    return issue ? ok(wayOf(issue, flow ?? { steps: [] }), []) : failed('No such issue');
  } catch (e) {
    return isMissing(e) ? off('Needs migration 20261221235500_issue_doors.sql on this database.') : failed(e instanceof Error ? e.message : String(e));
  }
}
