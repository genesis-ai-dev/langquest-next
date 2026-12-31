/**
 * testFlow.ts with a stage `day`: the approved rules of 2026-12-31 (docs/decisions/2026-12-31-a-fix-with-no-choice-merges-after-one-day.md),
 * for the tests of what the code does with a repair that merges after one day. It stays as it is, as testFlow.json does.
 */
import { limitOf, type Flow } from './flow-code.mjs';
import base from './testFlow.json';

const rule = (is: string) => ({ text: is, is });
const flow = structuredClone(base) as unknown as Flow;
const may = flow.stages.find((s) => s.id === 'may')!;
may.exits = [{ id: 'alone', label: 'alone', to: 'merge' }, { id: 'day', label: 'after one day', to: 'day' }, { id: 'person', label: 'a person', to: 'yes' }];
may.rules = [
  { to: 'person', any: ['paths', 'looks', 'choice', 'claimed', 'ask-first', 'told'].map(rule) },
  { to: 'day', any: ['deep', 'review'].map(rule) },
  { to: 'alone', any: ['own', 'film', 'fix-it'].map(rule) }
];
may.otherwise = 'day';
flow.stages.push({
  id: 'day', kind: 'auto', area: 'issues', name: 'It waits one day', settings: { limit: '24 hours' },
  exits: [{ id: 'ok', label: 'nobody stopped it', to: 'merge' }, { id: 'stop', label: 'a person stopped it', to: 'yes' }]
});

export const FLOW = flow;
export const limit = (stage: string, key: string) => limitOf(FLOW, stage, key);
