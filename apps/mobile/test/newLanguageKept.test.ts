import { describe, expect, it } from 'vitest';
import { parseDraft, serializeDraft } from '../src/drafts/draftModel';
import { ADDED_KEPT_MS, isNewLanguageKept, keepRestoring, keptOrNothing, type NewLanguageKept } from '../src/org/newLanguageDraftModel';

const kept: NewLanguageKept = {
  v: 1, step: 2, languagePage: 'team', name: 'Dinka', code: 'din',
  picked: { id: 'dink1262', name: 'Dinka', dialect: false, parentName: null, alsoCalled: null, code: 'din' }, filled: 'Dinka',
  many: false, joins: null, newCluster: '', clusterTitle: '', batch: [], existing: [], scope: 'custom', chosenBooks: ['MRK', 'LUK'],
  materialPage: 'material', ticked: { fia: false }, flowPage: 'pick', flowKey: null, moreFlows: false, readsPicked: ['eng', 'ara'],
  translate: { numberingCode: 'eng', everyLanguage: false, what: 'bible', key: null, outlineKey: null, page: 'numbered', found: {}, quizTrail: ['start'] },
  checks: { name: 'Dinka', reads: ['eng'], actorId: 'a', from: 'flow-1', startedMs: 5, given: 1, specs: [{ id: 'e1', type: 'v1.FlowCopied', payload: {} } as never] },
  made: [], created: null
};

describe('New language kept on the phone while it is set up (docs/decisions/2026-12-03-an-update-keeps-the-page-and-new-language.md)', () => {
  it('reads back every answer, the page it was on and its checks', () => {
    const back = parseDraft(serializeDraft(kept, 10), isNewLanguageKept);
    expect(back?.value).toEqual(kept);
  });

  it('keeps nothing for the overview before anything is answered', () => {
    expect(keptOrNothing({ ...kept, step: 0 }, false)).toBeNull();
    expect(keptOrNothing({ ...kept, step: 0 }, true)).not.toBeNull();
    expect(keptOrNothing({ ...kept, step: 1 }, false)).not.toBeNull();
  });

  it('drops a kept set-up this version cannot read, rather than show it half', () => {
    expect(isNewLanguageKept({ ...kept, v: 2 })).toBe(false);
    expect(isNewLanguageKept({ ...kept, step: 9 })).toBe(false);
    expect(isNewLanguageKept({ ...kept, scope: 'some' })).toBe(false);
    expect(isNewLanguageKept({ ...kept, chosenBooks: 'MRK' })).toBe(false);
    expect(isNewLanguageKept({ ...kept, step: 5, created: null })).toBe(false);
    const { translate: _gone, ...noTranslate } = kept;
    expect(isNewLanguageKept(noTranslate)).toBe(false);
  });

  it('opens on the invite page after a restart only soon after the languages were added', () => {
    const added: NewLanguageKept = { ...kept, step: 5, created: { languages: [{ languageId: 'L-din-1', name: 'Dinka' }], cluster: null } };
    expect(isNewLanguageKept(added)).toBe(true);
    expect(keepRestoring(added, 0, ADDED_KEPT_MS - 1)).toBe(true);
    expect(keepRestoring(added, 0, ADDED_KEPT_MS + 1)).toBe(false);
    expect(keepRestoring(kept, 0, ADDED_KEPT_MS * 100)).toBe(true);
  });
});
