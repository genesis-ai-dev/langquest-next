import type { ProducesSpec } from '@langquest-next/core';
import {
  firstFreeLanguage, orgChoice, referenceChoice, sameAsSaved, sameStepLanguage, stepLanguageChoices, stepLanguageOf, withStepLanguage
} from '../src/checks/stepLanguageModel';
import { linksFromRows, type CodeRow } from '../src/org/languoidModel';
import { sameCodes } from '../src/reference/languageCodesModel';

const ENG = { id: 'fd3b1f58-0d2e-4798-b593-a51f7a37a2c1', code: 'eng' };
const SWH = { id: 'db0ae9dd-35f5-4f04-8f2e-e014c7fb0110', code: 'swh' };
const made: ProducesSpec = { what: 'back translation', into: 'English', action: 'Record it', checkedBy: 'bt_check' };

describe("a step's language (docs/decisions/2026-12-08-a-steps-language-links-to-the-language-list.md)", () => {
  it('is the same language by its code when both are linked, else by its name', () => {
    expect(sameStepLanguage({ name: 'Anglais', languoid: ENG }, { name: 'English', languoid: ENG })).toBe(true);
    expect(sameStepLanguage({ name: 'Swahili', code: 'swa' }, { name: 'Kiswahili', languoid: SWH })).toBe(true);
    expect(sameStepLanguage({ name: 'English' }, { name: ' english ', languoid: ENG })).toBe(true);
    expect(sameStepLanguage({ name: 'Anglais' }, { name: 'English', languoid: ENG })).toBe(false);
  });

  it('keeps the name and the link, and drops a link it no longer has', () => {
    const linked = withStepLanguage(made, { name: 'Anglais', languoid: ENG });
    expect(linked).toEqual({ ...made, into: 'Anglais', languoid: ENG });
    expect(stepLanguageOf(linked)).toEqual({ name: 'Anglais', languoid: ENG });
    const typed = withStepLanguage(linked, { name: 'Kabwa' });
    expect(typed).toEqual({ ...made, into: 'Kabwa' });
    expect('languoid' in typed).toBe(false);
    expect(sameAsSaved(stepLanguageOf(linked), { name: 'Anglais', languoid: ENG })).toBe(true);
    expect(sameAsSaved({ name: 'English' }, { name: 'English', languoid: ENG })).toBe(false);
  });

  it("offers the organization's languages first, then reference languages that are not one of them, then the one it has", () => {
    const org = [
      orgChoice({ languageId: 'l1', name: 'Kiswahili', code: 'SWH', languoidId: SWH.id }),
      orgChoice({ languageId: 'l2', name: 'Kabwa', code: 'cwy', languoidId: null })
    ];
    expect(org[0]!.languoid).toEqual(SWH);
    expect(org[1]!.languoid).toBeUndefined();
    const reference = ['swa', 'eng'].map((c) => referenceChoice(c, c === 'eng' ? 'English' : 'Swahili', { eng: ENG }));
    const shown = stepLanguageChoices({ current: { name: 'Anglais' }, org, reference });
    expect(shown.org.map((c) => c.name)).toEqual(['Kiswahili', 'Kabwa']);
    expect(shown.reference.map((c) => [c.name, c.languoid?.code ?? null])).toEqual([['English', 'eng'], ['Anglais', null]]);
    // The one it has is not repeated when it is offered.
    expect(stepLanguageChoices({ current: { name: 'English', languoid: ENG }, org, reference }).reference.map((c) => c.name)).toEqual(['English']);
  });

  it('makes a new step in a reference language no step makes something in yet, linked when the list answered', () => {
    const reference = ['swh', 'eng'].map((c) => referenceChoice(c, c, { swh: SWH, eng: ENG }));
    expect(firstFreeLanguage(reference, [{ name: 'Swahili' }], 'Kabwa')).toEqual({ name: 'swh', languoid: SWH });
    expect(firstFreeLanguage(reference, [{ name: 'Kiswahili', languoid: SWH }], 'Kabwa')).toEqual({ name: 'eng', languoid: ENG });
    expect(firstFreeLanguage([], [], 'Kabwa')).toEqual({ name: 'Kabwa' });
  });
});

describe("a code's languoid", () => {
  const row = (code: string, id: string, level: string, active = true): CodeRow => ({ unique_identifier: code, languoid_id: id, languoid: { level, active } });
  it('is a language before a dialect, never a family, and found by a code a reader takes for it', () => {
    const rows = [row('swh', SWH.id, 'language'), row('eng', 'd', 'dialect'), row('eng', ENG.id, 'language'), row('nep', 'f', 'family'), row('xyz', 'x', 'language', false)];
    expect(linksFromRows(['swa', 'eng', 'nep', 'xyz'], rows, sameCodes)).toEqual({ swa: SWH, eng: ENG });
  });
});
