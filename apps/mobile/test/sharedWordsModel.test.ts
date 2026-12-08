// The organization's shared key words as the screens show them
// (docs/decisions/2026-11-30-shared-key-words.md): a section per language,
// the main list first; what a new word's language may be; the words a
// word may be linked to. The rows a word is in: test/columnsModel.test.ts.
import { describe, expect, it } from 'vitest';
import type { SharedKeyTerm } from '@langquest-next/core';
import {
  languageNameMatches, linkChoices, sameNamedLanguage, sharedLanguageChoices, sharedSections, typedLanguageCode
} from '../src/keyTerms/sharedModel';

const word = (over: Partial<SharedKeyTerm>): SharedKeyTerm => ({ termId: 'x', language: 'eng', term: 'x', gloss: '', archived: false, ...over });

describe('shared key words on screen', () => {
  it('lists a section per language, the main list first, without words taken out of the list', () => {
    const words = [word({ termId: 'a', language: 'npi', term: 'ख' }), word({ termId: 'b', term: 'wind' }), word({ termId: 'c', term: 'Spirit' }), word({ termId: 'd', term: 'old', archived: true })];
    const sections = sharedSections(words, '', ['eng'], (x, y) => x.localeCompare(y));
    expect(sections.map((s) => [s.language, s.words.map((w) => w.term)])).toEqual([['eng', ['Spirit', 'wind']], ['npi', ['ख']]]);
    // What is typed finds the word or its meaning, without accents.
    expect(sharedSections([word({ term: 'esprit', gloss: 'Ésprit saint' })], 'esprit saint', [], (x, y) => x.localeCompare(y))).toHaveLength(1);
  });

  it('offers the languages the words use, then the teams\' and the reader\'s, each once', () => {
    expect(sharedLanguageChoices([word({ language: 'npi' })], ['eng', 'npi', null, 'Not a code', 'nep'])).toEqual(['npi', 'eng']);
  });

  it('the picker leaves out what is linked, the word itself, its own language and words out of the list', () => {
    const words = [word({ termId: 'a', language: 'npi' }), word({ termId: 'b' }), word({ termId: 'c', language: 'npi', archived: true }), word({ termId: 'd', language: 'npi' })];
    expect(linkChoices(words, { except: ['d'], notLanguage: 'eng', query: '' }).map((w) => w.termId)).toEqual(['a']);
  });

  // Why: Caleb (2026-12-03) wants any language, from the language list or
  // typed in. Two people who type the same name, offline, must add words to
  // one language, and any script must give a code the database accepts.
  it('gives a typed language one code from its name, in any script', () => {
    expect(typedLanguageCode('Rasuwa Tamang')).toBe('x-rasuwa-tamang');
    expect(typedLanguageCode('  rasuwa   TAMANG ')).toBe('x-rasuwa-tamang');
    expect(typedLanguageCode('Tamang (Rasuwa)')).toBe('x-tamang-rasuwa');
    expect(typedLanguageCode('Pɔkɔt')).toBe(typedLanguageCode('pɔkɔt'));
    const nepali = typedLanguageCode('तामाङ');
    expect(nepali).toMatch(/^x-[a-z0-9]+$/);
    expect(nepali).toBe(typedLanguageCode('तामाङ'));
    expect(nepali).not.toBe(typedLanguageCode('नेपाली'));
    for (const name of ['A', 'Rasuwa Tamang', 'तामाङ', 'x'.repeat(80), '中文方言']) expect(typedLanguageCode(name)).toMatch(/^[a-z0-9-]{2,40}$/);
  });

  it('finds a language by part of its name, and a typed name already here', () => {
    const names: Record<string, string> = { eng: 'English', npi: 'Nepali', 'x-rasuwa-tamang': 'Rasuwa Tamang' };
    expect(['eng', 'npi', 'x-rasuwa-tamang'].filter((c) => languageNameMatches(names[c]!, 'tama'))).toEqual(['x-rasuwa-tamang']);
    expect(languageNameMatches('Nepali', '')).toBe(true);
    expect(sameNamedLanguage(Object.keys(names), (c) => names[c]!, ' rasuwa  tamang ')).toBe('x-rasuwa-tamang');
    expect(sameNamedLanguage(Object.keys(names), (c) => names[c]!, 'Tamang')).toBeNull();
  });
});
