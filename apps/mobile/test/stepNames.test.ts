import { describe, expect, it } from 'vitest';
import type { KindDef } from '@langquest-next/core';
import { nameInSentence } from '../src/i18n/format';
import { kindInSentence } from '../src/passage/passageView';
import { fromLanguage, made, madeInSentence, makeLabel, outputLanguage, reviewLabel } from '../src/checks/stepNames';

/**
 * A step that makes something is named for the work by what it makes and its two languages (Caleb Koster,
 * 2026-12-07; docs/decisions/2026-12-04-back-translation-in-stages.md). Why: "Back translation · make it" said
 * neither what to do nor in which languages, and two steps with the same name must still read apart.
 */
describe('a step that makes something, named for the work', () => {
  const kind = (id: string, name: string, produces?: KindDef['produces']): KindDef => ({ id, name, description: '', usualReviewer: '', ...(produces ? { produces } : {}) });
  const kinds = [
    kind('peer', 'Peer check'),
    kind('bt', 'Back translation', { what: 'back translation', into: 'Swahili', action: 'Back-translate it', checkedBy: 'consultant' }),
    kind('back_translation', 'Back translation', { what: 'Back translation', into: 'English', action: 'Record it', checkedBy: 'back_translation_check', from: 'bt' }),
    kind('back_translation_check', 'Review Swahili to English back translation'),
    kind('consultant', 'Consultant check')
  ];

  it('reads its languages from what it is made from', () => {
    expect(outputLanguage(kinds, undefined, 'Kabwa')).toBe('Kabwa');
    expect(outputLanguage(kinds, 'bt', 'Kabwa')).toBe('Swahili');
    expect(fromLanguage(kinds, 'bt', 'Kabwa')).toBe('Kabwa');
    expect(fromLanguage(kinds, 'back_translation', 'Kabwa')).toBe('Swahili');
  });

  it('names the work, its review and itself in a sentence', () => {
    const first = made(kinds, 'bt', 'Kabwa');
    const second = made(kinds, 'back_translation', 'Kabwa');
    expect(makeLabel(first)).toBe('Record Kabwa to Swahili back translation');
    expect(reviewLabel(first)).toBe('Review Kabwa to Swahili back translation');
    expect(makeLabel(second)).toBe('Record Swahili to English back translation');
    expect(reviewLabel(second)).toBe('Review Swahili to English back translation');
    expect(madeInSentence(second)).toBe('Swahili to English back translation');
  });

  it('says a check the app named that way, inside a sentence, as a review of it', () => {
    expect(nameInSentence('Review Swahili to English back translation')).toBe('review of the Swahili to English back translation');
    expect(kindInSentence('Review Kabwa to Swahili back translation')).toBe('review of the Kabwa to Swahili back translation');
  });

  it('lowers a name in a sentence from its first letter, and a name with every word capitalised whole', () => {
    expect(nameInSentence('Peer check')).toBe('peer check');
    expect(nameInSentence('Retelling')).toBe('retelling');
    expect(nameInSentence('Final Approval')).toBe('final approval');
    expect(nameInSentence('Elder check with Swahili')).toBe('elder check with Swahili');
  });
});
