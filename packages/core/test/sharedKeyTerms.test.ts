import { CommandError, commands, type EventSpec } from '../src/commands';
import type { AnyEvent, EventPayloads, EventType } from '../src/events';
import { EVENT_PRIVILEGE, emptyOrgState, foldOrg, ORG_EVENT_TYPES } from '../src/org';
import { referencedBlobs } from '../src/blobs';
import { filesNamedBy } from '../src/nearbyFilesNamed';
import { foldLanguage } from '../src/reducer';
import {
  languageLinksOf, languageWordsLinkedTo, linkNotesOf, sharedKeyTerm, sharedKeyTerms, sharedLanguageName, sharedLinksOf, suggestedSharedLinks
} from '../src/sharedKeyTerms';
import { emptyLanguageState, type LanguageState } from '../src/state';
import { validateEvent } from '../src/validate';
import { buildFixture, buildStep11Fixture } from './fixtures';

/**
 * Why: Caleb (2026-11-30) chose shared words in the organization: the
 * English list and the Nepali words belong to the organization, and each
 * language links its own words to them. A link joins exactly two words;
 * chains only suggest (2026-11-28). People make and remove links and notes
 * offline on many phones, so every phone must fold them the same in any
 * order, and a language's log must name only its own words and the
 * organization's.
 */
const HASH = 'b'.repeat(64);
const base = (): LanguageState => foldLanguage([...buildFixture(), ...buildStep11Fixture()].filter((e) => e.parentEventId === undefined), emptyLanguageState());
let n = 0;
const at = (s: EventSpec, actorId = 't1', hlc = `${900000000000000 + n++}:000000:dB`): AnyEvent =>
  ({ ...s, orgId: 'o', streamId: 'L1', actorId, deviceId: 'dB', hlc }) as AnyEvent;
const org = <T extends EventType>(id: string, type: T, payload: EventPayloads[T], hlc: string, actorId = 'lead'): AnyEvent =>
  ({ id, type, payload, orgId: 'o', streamId: '_org', actorId, deviceId: 'dA', hlc }) as AnyEvent;
const clock = (k: number) => `${900000000000000 + k}:000000:dA`;

const words = [
  org('w1', 'v1.OrgKeyTermDefined', { termId: 'eng-spirit', language: 'eng', term: 'spirit', gloss: 'The Spirit of God' }, clock(1)),
  org('w2', 'v1.OrgKeyTermDefined', { termId: 'eng-wind', language: 'eng', term: 'wind', gloss: 'Moving air' }, clock(2)),
  org('w3', 'v1.OrgKeyTermDefined', { termId: 'npi-atma', language: 'npi', term: 'आत्मा', gloss: '' }, clock(3)),
  org('l1', 'v1.OrgKeyTermLinked', { termId: 'eng-spirit', otherTermId: 'npi-atma', linked: true }, clock(4)),
  org('l2', 'v1.OrgKeyTermLinked', { termId: 'npi-atma', otherTermId: 'eng-wind', linked: true }, clock(5)),
  org('n1', 'v1.OrgKeyTermLinkNoted', { noteId: 'note-1', termId: 'npi-atma', otherTermId: 'eng-spirit', text: 'Used for the Holy Spirit' }, clock(6))
];

describe('shared key words', () => {
  it('the organization holds shared words in languages, linked in pairs, with notes on the links', () => {
    const s = foldOrg(words, emptyOrgState()).sharedKeyTerms;
    expect(sharedKeyTerms(s).map((t) => t.termId)).toEqual(['eng-spirit', 'eng-wind', 'npi-atma']);
    expect(sharedLinksOf(s, 'npi-atma').map((l) => l.termId)).toEqual(['eng-spirit', 'eng-wind']);
    expect(sharedLinksOf(s, 'eng-spirit').map((l) => l.termId)).toEqual(['npi-atma']);
    // Named either way round, it is the same link and the same note.
    expect(linkNotesOf(s!.notes, 'eng-spirit', 'npi-atma').map((x) => x.text)).toEqual(['Used for the Holy Spirit']);
  });

  it('a link is never inferred: a chain is only a suggestion', () => {
    const s = foldOrg(words, emptyOrgState()).sharedKeyTerms;
    // spirit - आत्मा - wind: spirit and wind are not linked, and wind is suggested to spirit through आत्मा.
    expect(sharedLinksOf(s, 'eng-spirit').map((l) => l.termId)).not.toContain('eng-wind');
    expect(suggestedSharedLinks(s, ['npi-atma'], ['eng-spirit'])).toEqual([{ termId: 'eng-wind', via: ['npi-atma'] }]);
    // A word skipped (its own language, or put away) is not suggested.
    expect(suggestedSharedLinks(s, ['npi-atma'], ['eng-spirit'], (id) => id.startsWith('eng-'))).toEqual([]);
  });

  it('folds the same in any order, and taking a link off is a later say', () => {
    const off = org('l3', 'v1.OrgKeyTermLinked', { termId: 'eng-wind', otherTermId: 'npi-atma', linked: false }, clock(7), 'kim');
    const rename = org('w4', 'v1.OrgKeyTermDefined', { termId: 'npi-atma', language: 'eng', term: 'आत्‍मा', gloss: 'spirit' }, clock(8));
    const put = org('a1', 'v1.OrgKeyTermArchived', { termId: 'eng-wind', archived: true }, clock(9));
    const all = [...words, off, rename, put];
    const a = foldOrg(all, emptyOrgState()).sharedKeyTerms;
    const b = foldOrg([...all].reverse(), emptyOrgState()).sharedKeyTerms;
    expect(b).toEqual(a);
    expect(sharedLinksOf(a, 'npi-atma').map((l) => l.termId)).toEqual(['eng-spirit']);
    // The language is set once; the word and its meaning are registers.
    expect(sharedKeyTerm(a, 'npi-atma')).toMatchObject({ language: 'npi', term: 'आत्‍मा', gloss: 'spirit' });
    expect(sharedKeyTerm(a, 'eng-wind')?.archived).toBe(true);
  });

  it("a language links its own words to shared words in its own log, with notes in words or a voice note", () => {
    const s = base();
    const link = commands(s).linkSharedKeyTerm({ commandId: 'c1', termId: 'kt-logos', sharedTermId: 'npi-atma', linked: true });
    expect(link).toHaveLength(1);
    const linked = foldLanguage(link.map((e) => at(e)), s);
    // Linking again changes nothing.
    expect(commands(linked).linkSharedKeyTerm({ commandId: 'c2', termId: 'kt-logos', sharedTermId: 'npi-atma', linked: true })).toEqual([]);
    const noted = foldLanguage([
      ...commands(linked).noteKeyTermLink({ commandId: 'c3', termId: 'kt-logos', sharedTermId: 'npi-atma', text: ' Our word is closer to breath ' }),
      ...commands(linked).noteKeyTermLink({ commandId: 'c4', termId: 'kt-logos', sharedTermId: 'npi-atma', text: '', blobHash: HASH })
    ].map((e) => at(e)), linked);
    expect(languageLinksOf(noted.sharedLinks, 'kt-logos').map((l) => l.termId)).toContain('npi-atma');
    expect(languageWordsLinkedTo(noted.sharedLinks, 'npi-atma').map((l) => l.termId)).toEqual(['kt-logos']);
    expect(linkNotesOf(noted.sharedLinks?.notes, 'kt-logos', 'npi-atma').map((x) => [x.text, x.blobHash ?? null])).toEqual([['Our word is closer to breath', null], ['', HASH]]);
    // The voice note is a file the language keeps, and the event names it for delivery.
    expect(referencedBlobs(noted).has(HASH)).toBe(true);
    expect(filesNamedBy({ type: 'v1.KeyTermLinkNoted', payload: { noteId: 'x', termId: 'a', sharedTermId: 'b', text: '', blobHash: HASH } })).toEqual([{ hash: HASH }]);

    // Off, in any order.
    const off = commands(noted).linkSharedKeyTerm({ commandId: 'c5', termId: 'kt-logos', sharedTermId: 'npi-atma', linked: false }).map((e) => at(e, 'lead'));
    const events = [...link.map((e, i) => at(e, 't1', `${800000000000000 + i}:000000:dB`)), ...off];
    expect(foldLanguage([...events].reverse(), s).sharedLinks).toEqual(foldLanguage(events, s).sharedLinks);
    expect(languageLinksOf(foldLanguage(events, s).sharedLinks, 'kt-logos').map((l) => l.termId)).not.toContain('npi-atma');
  });

  it('refuses what is not there or says nothing', () => {
    const s = base();
    expect(() => commands(s).linkSharedKeyTerm({ commandId: 'c', termId: 'nope', sharedTermId: 'x', linked: true })).toThrow(CommandError);
    expect(() => commands(s).noteKeyTermLink({ commandId: 'c', termId: 'kt-logos', sharedTermId: 'x', text: '  ' })).toThrow(CommandError);
  });

  it('checks the events at the door', () => {
    const ok = (type: EventType, payload: unknown) => validateEvent({ ...at({ id: 'e', type, payload } as EventSpec), streamId: type.startsWith('v1.Org') ? '_org' : 'L1' } as AnyEvent);
    expect(ok('v1.OrgKeyTermDefined', { termId: 't', language: 'eng', term: 'spirit', gloss: '' })).toBeNull();
    expect(ok('v1.OrgKeyTermDefined', { termId: 't', language: 'English', term: 'spirit', gloss: '' })).toMatch(/language/);
    expect(ok('v1.OrgKeyTermLinked', { termId: 't', otherTermId: 't', linked: true })).toMatch(/another word/);
    expect(ok('v1.OrgKeyTermLinkNoted', { noteId: 'n', termId: 'a', otherTermId: 'b', text: '' })).toMatch(/text/);
    expect(ok('v1.KeyTermSharedLinked', { termId: 'a', sharedTermId: 'b', linked: 'yes' })).toMatch(/linked/);
    expect(ok('v1.KeyTermLinkNoted', { noteId: 'n', termId: 'a', sharedTermId: 'b', text: '' })).toMatch(/text or a voice note/);
    expect(ok('v1.KeyTermLinkNoted', { noteId: 'n', termId: 'a', sharedTermId: 'b', text: '', blobHash: HASH })).toBeNull();
    expect(ok('v1.OrgKeyTermLanguageNamed', { language: 'x-rasuwa-tamang', name: 'Rasuwa Tamang' })).toBeNull();
    expect(ok('v1.OrgKeyTermLanguageNamed', { language: 'Rasuwa Tamang', name: 'Rasuwa Tamang' })).toMatch(/language/);
    expect(ok('v1.OrgKeyTermLanguageNamed', { language: 'tdg', name: '' })).toMatch(/name/);
  });

  // Why: Caleb (2026-12-03) wants a shared words' language from the whole
  // language list, or one typed in. A phone offline cannot search the list,
  // so the organization keeps the name; two people naming it offline must end
  // with the same name on every phone.
  it('a shared words\' language keeps the name the organization gave it, the later say in any order', () => {
    const names = [
      org('nm1', 'v1.OrgKeyTermLanguageNamed', { language: 'tdg', name: 'Western Tamang' }, clock(1)),
      org('nm2', 'v1.OrgKeyTermLanguageNamed', { language: 'x-rasuwa', name: 'Rasuwa' }, clock(2)),
      org('nm3', 'v1.OrgKeyTermLanguageNamed', { language: 'x-rasuwa', name: 'Rasuwa Tamang' }, clock(3), 'kim')
    ];
    const a = foldOrg(names, emptyOrgState()).sharedKeyTerms;
    expect(foldOrg([...names].reverse(), emptyOrgState()).sharedKeyTerms).toEqual(a);
    expect(sharedLanguageName(a, 'tdg')).toBe('Western Tamang');
    expect(sharedLanguageName(a, 'x-rasuwa')).toBe('Rasuwa Tamang');
    expect(sharedLanguageName(a, 'eng')).toBeNull();
    expect(sharedLanguageName(undefined, 'tdg')).toBeNull();
  });

  it('shared words are the organization stream\'s and need fill_reference', () => {
    for (const type of ['v1.OrgKeyTermDefined', 'v1.OrgKeyTermArchived', 'v1.OrgKeyTermLinked', 'v1.OrgKeyTermLinkNoted', 'v1.OrgKeyTermLanguageNamed'] as const) {
      expect(ORG_EVENT_TYPES).toContain(type);
      expect(EVENT_PRIVILEGE[type]).toBe('fill_reference');
    }
    for (const type of ['v1.KeyTermSharedLinked', 'v1.KeyTermLinkNoted'] as const) {
      expect(ORG_EVENT_TYPES).not.toContain(type);
      expect(EVENT_PRIVILEGE[type]).toBe('fill_reference');
    }
  });
});
