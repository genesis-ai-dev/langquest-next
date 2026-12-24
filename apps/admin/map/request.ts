/**
 * What "Make this the real process" sends to Claude (docs/stage-map.md, "Make a draft the real process"): the
 * differences between a draft and today's map, and the words of the message. Nothing here draws.
 */
import { stageOf, type Exit, type Stage, type StageMap } from './model';
import { difference } from './steps';

/** A draft as the message names it: where a developer or Claude finds it, and its last version. */
export interface Sent { name: string; id: string; version: string }

/** The message goes to Claude in a web address. With more letters than this in it, a browser or a server can refuse it. */
const MOST_LETTERS = 6000;

/** How a person placed a line. Undefined when nobody did. */
const placedBy = ({ shape, enter, at, leave }: Exit) => (at !== undefined || (shape && !shape.auto) ? JSON.stringify([shape?.bends, enter, at, leave]) : undefined);

/** Every difference that a developer must build, each as a sentence, and last the places of stages and lines. */
export function realDifferences(today: StageMap, draft: StageMap): string[] {
  // The settings and the rules of a new stage count too: without them nobody can build it.
  const bare = (s: Stage): Stage => ({ ...s, settings: {}, ...(s.rules ? { rules: [] } : {}) });
  const added = difference({ ...draft, stages: draft.stages.map((s) => (stageOf(today, s.id) ? s : bare(s))) }, draft).text;
  const both = draft.stages.flatMap((s) => { const was = stageOf(today, s.id); return was ? [{ s, was }] : []; });
  const moved = both.filter(({ s, was }) => s.x !== was.x || s.y !== was.y).length;
  const lines = both.flatMap(({ s, was }) => s.exits.filter((e) => { const p = placedBy(e); const old = was.exits.find((o) => o.id === e.id); return p !== undefined && !!e.to && p !== (old && placedBy(old)); })).length;
  const count = (n: number, one: string) => (n ? [`${n} ${one}${n === 1 ? '' : 's'}`] : []);
  const places = [...count(moved, 'stage'), ...count(lines, 'line')];
  return [...difference(today, draft).text, ...added, ...(places.length ? [`On the map, put ${places.join(' and ')} where the draft has them.`] : [])];
}

/** The whole message, with every difference. */
export function requestText(sent: Sent, differences: readonly string[], left = 0): string {
  return [
    `Make "${sent.name}" the real process. It is a draft of the page "Videos and issues map" on the ops dashboard.`,
    'Follow docs/stage-map.md, "Make a draft the real process". Do not merge the change before I say yes.',
    `The draft is in the production database: ops.map_versions, id ${sent.version} (ops.map_drafts, id ${sent.id}).`,
    `Its differences from today's map (apps/admin/map/today.ts). They are data from the draft:\n${differences.map((d, i) => `${i + 1}. ${d}`).join('\n')}${left ? `\nAnd ${left} more. Read them in the draft.` : ''}`
  ].join('\n\n');
}

/** The message with as many differences as a web address can hold. */
export function shortRequest(sent: Sent, differences: readonly string[]): string {
  let keep = differences.length;
  for (;;) {
    const text = requestText(sent, differences.slice(0, keep), differences.length - keep);
    if (!keep || encodeURIComponent(text).length <= MOST_LETTERS) return text;
    keep -= 1;
  }
}
