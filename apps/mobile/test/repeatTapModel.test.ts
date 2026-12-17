import { edgeFor } from '../src/shell/flow';
import { alreadyThere } from '../src/shell/repeatTapModel';

describe('a second tap for the screen on top (LAN-378)', () => {
  const scope = { unitId: 'u-9', languageId: 'lang-2' };

  it('the flow has no edge from the study to itself, so the move would be refused', () => {
    expect(edgeFor('study_guide', 'study_guide')).toBeUndefined();
  });

  it('is the move made already when the study with the same passage is on top', () => {
    expect(alreadyThere({ name: 'study_guide', params: { ...scope } }, 'study_guide', { ...scope })).toBe(true);
    expect(alreadyThere({ name: 'study_guide', params: { languageId: 'lang-2', unitId: 'u-9' } }, 'study_guide', scope)).toBe(true);
    expect(alreadyThere({ name: 'profile_edit' }, 'profile_edit')).toBe(true);
    expect(alreadyThere({ name: 'profile_edit', params: {} }, 'profile_edit', undefined)).toBe(true);
  });

  it('is not when another screen is on top: that move goes along its edge', () => {
    expect(alreadyThere({ name: 'passage_record', params: scope }, 'study_guide', scope)).toBe(false);
    expect(alreadyThere(undefined, 'study_guide', scope)).toBe(false);
  });

  it('is not when the screen on top shows something else: that move is still refused and said', () => {
    expect(alreadyThere({ name: 'study_guide', params: scope }, 'study_guide', { ...scope, unitId: 'u-10' })).toBe(false);
    expect(alreadyThere({ name: 'study_guide', params: scope }, 'study_guide', { ...scope, stepId: 's-1' })).toBe(false);
    expect(alreadyThere({ name: 'study_guide', params: { ...scope, stepId: 's-1' } }, 'study_guide', scope)).toBe(false);
  });
});
