import { limitOf, videoTries } from '../scripts/flow-code.mjs';
import flow from '../scripts/flow.json';

/**
 * The limits of the approved flow (scripts/flow.json, docs/stage-map.md "The flow runs the agents") that the Worker,
 * the dashboard and the database count to, so each number is written in the flow only.
 */
export const FLOW_LIMITS = {
  /** How often Claude tries one issue: to prove its cause, and to write its fix. */
  tries: limitOf(flow, 'fix', 'tries'),
  /** How many issues Claude starts at a time. */
  issues: limitOf(flow, 'fix', 'max'),
  /** How many fixes may wait for a person's yes before Claude starts only what a person sent. */
  waiting: limitOf(flow, 'fix', 'pauseMax'),
  /** How often a merge is checked for one item. */
  checks: limitOf(flow, 'gone', 'max'),
  /** How often Claude tries one change of a video. */
  changes: videoTries(flow)
};
