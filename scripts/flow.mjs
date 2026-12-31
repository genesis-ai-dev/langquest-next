// The flow that the agents follow: scripts/flow.json, which the map "Videos and issues" on the ops dashboard draws
// (docs/stage-map.md, "The flow runs the agents"). It is read from beside this file, so a step that holds a key reads
// the copy the workflow made before Claude ran, never what Claude left in the checkout. scripts/flow-code.mjs says what
// the code can do with it.
import { readFileSync } from 'node:fs';
import { limitOf } from './flow-code.mjs';

export const FLOW = JSON.parse(readFileSync(new URL('./flow.json', import.meta.url), 'utf8'));

/** A limit of a stage, as the approved flow has it: `limit('fix', 'tries')`. */
export const limit = (stage, key) => limitOf(FLOW, stage, key);
