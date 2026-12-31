import { describe, expect, it, vi } from 'vitest';
import { copyOf, stageOf } from '../map/model';
import { realDifferences, requestText, shortRequest } from '../map/request';
import { applySteps, type Step } from '../map/steps';
import { TODAY } from '../map/today';

// A map that stays as it is: the approved one changes with no code (testFlow.ts).
vi.mock('../../../scripts/flow.json', () => import('../../../scripts/testFlow.json'));

const changed = (steps: Step[]) => {
  const done = applySteps(TODAY, steps);
  if (done.refused !== undefined) throw new Error(done.refused);
  return done.map;
};
const sent = { name: 'Shorter way', id: 'draft-1', version: 'version-9' };

describe('a draft that goes to Claude', () => {
  it('has nothing to say when it is the same as today\'s map', () => {
    expect(realDifferences(TODAY, copyOf(TODAY))).toEqual([]);
  });

  it('says the settings and the rules of a new stage, which nobody could build without', () => {
    const map = changed([
      { op: 'add_stage', id: 'small', kind: 'check', name: 'Can Claude do it?', after: 'who', settings: { question: 'Is the change one text?' }, exits: [{ id: 'y', label: 'yes', to: 'fix' }, { id: 'n', label: 'no', to: 'start' }], rules: [{ to: 'y', any: ['It is one text'] }], otherwise: 'n' }
    ]);
    const words = realDifferences(TODAY, map).join('\n');
    expect(words).toContain('Add "Can Claude do it?"');
    expect(words).toContain('"Is the change one text?"');
    expect(words).toContain('"yes" when: It is one text');
  });

  it('says that only the layout changed', () => {
    const map = copyOf(TODAY);
    stageOf(map, 'film')!.x += 40;
    expect(realDifferences(TODAY, map)).toEqual(['Layout only: put 1 stage where the draft has them.']);
  });

  it('names the draft, its version and each difference, and asks for a yes before the merge', () => {
    const text = requestText(sent, ['One.', 'Two.']);
    for (const words of ['Shorter way', 'draft-1', 'version-9', '1. One.\n2. Two.', 'before I say yes']) expect(text).toContain(words);
  });

  it('fits into a web address, and says how many differences are left out', () => {
    const all = Array.from({ length: 200 }, (_, i) => `"Étape ${i}": the line under the name is now "something else".`);
    const text = shortRequest(sent, all);
    expect(encodeURIComponent(text).length).toBeLessThanOrEqual(6000);
    const shown = text.match(/^\d+\. /gm)!.length;
    expect(text).toContain(`And ${200 - shown} more.`);
    expect(shown).toBeGreaterThan(20);
  });
});
