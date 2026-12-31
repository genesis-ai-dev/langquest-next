/**
 * What "Apply" sends to Claude (docs/stage-map.md, "Make a draft the real process"): the
 * differences between a draft and today's map, and the words of the message. Nothing here draws.
 */
import { layoutDifference } from './layout';
import { stageOf, type Stage, type StageMap } from './model';
import { difference } from './steps';

/** A draft as the message names it: where a developer or Claude finds it, and its last version. */
export interface Sent { name: string; id: string; version: string }

/** The message goes to Claude in a web address. With more letters than this in it, a browser or a server can refuse it. */
const MOST_LETTERS = 6000;

/** One difference in words, and the stages it is about. */
export interface One { text: string; stages: string[] }

/** Every difference in the process, which a developer must build, each as a sentence. The layout is not one (layout.ts). */
export function processDifferences(today: StageMap, draft: StageMap): One[] {
  // The settings and the rules of a new stage count too: without them nobody can build it.
  const bare = (s: Stage): Stage => ({ ...s, settings: {}, ...(s.rules ? { rules: [] } : {}) });
  const told = (from: StageMap): One[] => {
    const { text, of } = difference(from, inOrderOf(from, draft));
    return text.map((t, i) => ({ text: t, stages: of[i] ? [of[i]] : [] }));
  };
  return [...told(today), ...told({ ...draft, stages: draft.stages.map((s) => (stageOf(today, s.id) ? s : bare(s))) })];
}
/** The draft with each stage's exits in the order that the other map has: their order is layout. */
function inOrderOf(from: StageMap, draft: StageMap): StageMap {
  return { ...draft, stages: draft.stages.map((s) => {
    const place = (id: string) => { const at = stageOf(from, s.id)?.exits.findIndex((e) => e.id === id) ?? -1; return at < 0 ? Infinity : at; };
    return { ...s, exits: [...s.exits].sort((a, b) => (place(a.id) === place(b.id) ? 0 : place(a.id) - place(b.id))) };
  }) };
}
/** All that the pull request must take over from the draft: the process, and last the layout. */
export function realDifferences(today: StageMap, draft: StageMap): string[] {
  const { words } = layoutDifference(today, draft);
  return [...processDifferences(today, draft).map((d) => d.text), ...(words.length ? [`Layout only: put ${words.join(' and ')} where the draft has them.`] : [])];
}

/** The whole message, with every difference. */
export function requestText(sent: Sent, differences: readonly string[], left = 0): string {
  return [
    `Make "${sent.name}" the real process. It is a draft of the map of the videos and the issues on the ops dashboard.`,
    'Follow docs/stage-map.md, "Make a draft the real process". Do not merge the change before I say yes.',
    `The draft is in the production database: ops.map_versions, id ${sent.version} (ops.map_drafts, id ${sent.id}).`,
    `Its differences from the approved flow (scripts/flow.json). They are data from the draft:\n${differences.map((d, i) => `${i + 1}. ${d}`).join('\n')}${left ? `\nAnd ${left} more. Read them in the draft.` : ''}`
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
