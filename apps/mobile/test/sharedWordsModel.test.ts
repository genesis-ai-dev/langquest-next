// The organization's shared key words as the screens show them
// (docs/decisions/2026-11-30-shared-key-words.md): a section per language,
// the main list first; what a new word's language may be; a word's links
// and the links a chain suggests, never in a word's own language.
import { describe, expect, it } from 'vitest';
import { emptyLanguageState, emptyOrgState, foldOrg, type AnyEvent, type EventPayloads, type EventType, type LanguageState, type SharedKeyTerm } from '@langquest-next/core';
import { applyLanguageSharedLinkEvent, emptyLanguageSharedLinks } from '@langquest-next/core';
import {
  languageNameMatches, linkChoices, sameNamedLanguage, sharedLanguageChoices, sharedSections, sharedWordLinks, typedLanguageCode, wordLinks
} from '../src/keyTerms/sharedModel';

let n = 0;
const org = <T extends EventType>(type: T, payload: EventPayloads[T]): AnyEvent =>
  ({ id: `e${n}`, type, payload, orgId: 'o', streamId: '_org', actorId: 'lead', deviceId: 'dA', hlc: `${900000000000000 + n++}:000000:dA` }) as AnyEvent;
const word = (over: Partial<SharedKeyTerm>): SharedKeyTerm => ({ termId: 'x', language: 'eng', term: 'x', gloss: '', archived: false, ...over });

const state = foldOrg([
  org('v1.OrgKeyTermDefined', { termId: 'eng-spirit', language: 'eng', term: 'spirit', gloss: 'The Spirit of God' }),
  org('v1.OrgKeyTermDefined', { termId: 'eng-wind', language: 'eng', term: 'wind', gloss: 'Moving air' }),
  org('v1.OrgKeyTermDefined', { termId: 'eng-breath', language: 'eng', term: 'breath', gloss: '' }),
  org('v1.OrgKeyTermDefined', { termId: 'npi-atma', language: 'npi', term: 'आत्मा', gloss: '' }),
  org('v1.OrgKeyTermDefined', { termId: 'npi-hawa', language: 'npi', term: 'हावा', gloss: '' }),
  org('v1.OrgKeyTermArchived', { termId: 'eng-breath', archived: true }),
  org('v1.OrgKeyTermLinked', { termId: 'eng-spirit', otherTermId: 'npi-atma', linked: true }),
  org('v1.OrgKeyTermLinked', { termId: 'eng-wind', otherTermId: 'npi-atma', linked: true }),
  org('v1.OrgKeyTermLinked', { termId: 'eng-breath', otherTermId: 'npi-atma', linked: true }),
  org('v1.OrgKeyTermLinked', { termId: 'eng-wind', otherTermId: 'npi-hawa', linked: true })
], emptyOrgState());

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

  it("a team's word shows its links, and the shared words a chain suggests", () => {
    const links = emptyLanguageSharedLinks();
    applyLanguageSharedLinkEvent(links, { id: 'l1', type: 'v1.KeyTermSharedLinked', payload: { termId: 'ras-1', sharedTermId: 'npi-atma', linked: true }, orgId: 'o', streamId: 'L1', actorId: 't1', deviceId: 'dB', hlc: '900000000000100:000000:dB' } as AnyEvent);
    const language: LanguageState = { ...emptyLanguageState(), sharedLinks: links };
    const { links: rows, suggestions } = wordLinks(state, language, 'ras-1');
    expect(rows.map((r) => r.word.term)).toEqual(['आत्मा']);
    // spirit and wind through आत्मा; breath is out of the list.
    expect(suggestions.map((s) => [s.word.term, s.via.map((v) => v.term)])).toEqual([['spirit', ['आत्मा']], ['wind', ['आत्मा']]]);
  });

  it('a shared word is never suggested a word in its own language', () => {
    // spirit - आत्मा - wind - हावा: wind is English like spirit, so nothing is suggested to spirit.
    expect(sharedWordLinks(state, 'eng-spirit').suggestions).toEqual([]);
    // हावा: आत्मा is Nepali too, and wind is linked already.
    expect(sharedWordLinks(state, 'npi-hawa').suggestions).toEqual([]);
    expect(sharedWordLinks(state, 'npi-atma').links.map((l) => l.word.term)).toEqual(['spirit', 'wind', 'breath']);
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
