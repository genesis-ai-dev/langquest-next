/**
 * A flow that stays as it is, for the tests of how the code follows one: the approved flow of 2026-12-24. The approved
 * flow itself (flow.json) changes when a person applies a draft of the map (docs/stage-map.md), with no code, so only
 * flow.test.ts looks at it. A test file takes this one with
 * `vi.mock('./flow.mjs', () => import('./testFlow'))`, or for what the servers read,
 * `vi.mock('../../../scripts/flow.json', () => import('../../../scripts/testFlow.json'))`.
 */
import { limitOf } from './flow-code.mjs';
import flow from './testFlow.json';

export const FLOW = flow;
export const limit = (stage: string, key: string) => limitOf(FLOW, stage, key);
