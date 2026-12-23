/**
 * Claude's tools of the map as they run on GitHub's machine (docs/stage-map.md, "Claude in the chat"): the same
 * steps and checks as the page, on the map that came with the question. So Claude reads at once whether a change
 * works, and the page gets only changes that do. `npm run build:map` bundles this into src/generated/mapTools.mjs,
 * which scripts/map-chat.mjs runs with no `npm ci`.
 */
import type { Live } from './checks';
import { findingsOf } from './checks';
import type { StageMap } from './model';
import { applySteps, listGiven, teamAskGiven, type Step } from './steps';

export { MAP_PROMPT, MAP_TOOLS } from './prompt';

/** One use of a tool: what Claude reads, and whether it was refused. A refused one never reaches the page. */
export interface Used { text: string; refused: boolean }

export class MapTools {
  constructor(private map: StageMap, private readonly live: Live) {}

  use(name: string, input: unknown): Used {
    try {
      if (name === 'change_map') return answer(this.change(listGiven(input, 'steps') as Step[]));
      if (name === 'suggest_map') return answer(this.suggest(listGiven(input, 'suggestions')));
      if (name === 'ask_team') {
        const { title } = teamAskGiven(input);
        return answer({ shown: title, next: 'The person sees your text with the button "Send to the fix team". Nothing is sent before the person presses it.' });
      }
      return { text: `There is no tool ${name}.`, refused: true };
    } catch (e) { return { text: e instanceof Error ? e.message : String(e), refused: true }; }
  }

  private change(steps: Step[]): object {
    const applied = applySteps(this.map, steps);
    if (applied.refused !== undefined) throw new Error(applied.refused);
    this.map = applied.map;
    return { did: applied.done, problems: this.problems(this.map) };
  }

  /** Each suggestion is tried on the map with those before it, as the page shows them. */
  private suggest(list: unknown[]): object {
    let map = this.map;
    const doNotWork = list.slice(0, 8).flatMap((idea, n) => {
      const applied = applySteps(map, (idea as { steps?: unknown }).steps);
      if (applied.refused !== undefined) return [`${n + 1}: ${applied.refused}`];
      map = applied.map;
      return [];
    });
    return { shown: Math.min(8, list.length), doNotWork, problemsWithAll: this.problems(map) };
  }

  private problems(map: StageMap): string[] { return findingsOf(map, this.live).filter((f) => f.bad).map((f) => f.text); }
}

const answer = (value: object): Used => ({ text: JSON.stringify(value), refused: false });
