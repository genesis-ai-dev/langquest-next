/**
 * How work on LangQuest's tutorial videos and issues goes: the approved flow, scripts/flow.json, which is the map a
 * person sees first and the base of each draft (docs/stage-map.md, "The flow runs the agents"). The agents' scripts read
 * the same file (scripts/flow.mjs), so the map and the process cannot differ in what the code reads from it. The numbers
 * of what waits are not here: sources/stageMap.ts reads them.
 */
import flow from '../../../scripts/flow.json';
import type { StageMap } from './model';

export const TODAY = flow as StageMap;
