import { CommandError, commands, type EventSpec } from '../src/commands';
import type { AnyEvent, EventPayloads, EventType } from '../src/events';
import { EVENT_PRIVILEGE, emptyOrgState, foldOrg, mayWriteFiles, ORG_EVENT_TYPES } from '../src/org';
import { referencedBlobs } from '../src/blobs';
import { filesNamedBy } from '../src/nearbyFilesNamed';
import { foldLanguage } from '../src/reducer';
import {
  inOrgRow, keyTermRows, languageLinksOf, linkNotesOf, pairRowId, rowNotesOf, sharedKeyTerm, sharedKeyTerms, sharedLanguageName, sharedLinksOf, sharedRecordings, sharedRecordingsLinked, sharedRecordingsToSend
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

  it('a link is never inferred from a chain', () => {
    const s = foldOrg(words, emptyOrgState()).sharedKeyTerms;
    // spirit - आत्मा - wind: spirit and wind are not linked.
    expect(sharedLinksOf(s, 'eng-spirit').map((l) => l.termId)).not.toContain('eng-wind');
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
    expect(ok('v1.OrgKeyTermDefined', { termId: 't', language: 'eng', term: '', gloss: '' })).toBeNull();
    expect(ok('v1.OrgKeyTermDefined', { termId: 't', language: 'eng', gloss: '' })).toMatch(/term/);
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
    for (const type of ['v1.OrgKeyTermDefined', 'v1.OrgKeyTermArchived', 'v1.OrgKeyTermLinked', 'v1.OrgKeyTermLinkNoted', 'v1.OrgKeyTermRecordingSet', 'v1.OrgKeyTermLanguageNamed'] as const) {
      expect(ORG_EVENT_TYPES).toContain(type);
      expect(EVENT_PRIVILEGE[type]).toBe('fill_reference');
    }
    for (const type of ['v1.KeyTermSharedLinked', 'v1.KeyTermLinkNoted'] as const) {
      expect(ORG_EVENT_TYPES).not.toContain(type);
      expect(EVENT_PRIVILEGE[type]).toBe('fill_reference');
    }
  });
});

/**
 * Why: Caleb (2026-12-03, LAN-373) asked for audio input when a new word is
 * added to the shared key words list. The recording is a register per word:
 * the latest says, offline on many phones in any order; an empty hash takes
 * it off. Its file is the organization's, so whoever adds shared words may
 * upload it, and the phone knows it is up from the server's BlobStored on the
 * organization stream.
 */
describe('a shared word said aloud', () => {
  const H1 = 'c'.repeat(64);
  const H2 = 'd'.repeat(64);
  const said = [
    ...words,
    org('r1', 'v1.OrgKeyTermRecordingSet', { termId: 'eng-spirit', blobHash: H1, format: 'm4a', durationMs: 900 }, clock(7)),
    org('r2', 'v1.OrgKeyTermRecordingSet', { termId: 'eng-spirit', blobHash: H2, format: 'wav', durationMs: 1100 }, clock(8)),
    org('r3', 'v1.OrgKeyTermRecordingSet', { termId: 'eng-wind', blobHash: H1, format: 'm4a', durationMs: 900 }, clock(9)),
    org('r4', 'v1.OrgKeyTermRecordingSet', { termId: 'eng-wind', blobHash: '', format: 'm4a', durationMs: 0 }, clock(10))
  ];

  it('the latest recording stands, in any order, and an empty one takes it off', () => {
    for (const events of [said, [...said].reverse()]) {
      const s = foldOrg(events, emptyOrgState()).sharedKeyTerms;
      expect(sharedKeyTerm(s, 'eng-spirit')?.recording).toEqual({ blobHash: H2, format: 'wav', durationMs: 1100 });
      expect(sharedKeyTerm(s, 'eng-wind')?.recording).toBeUndefined();
      expect(sharedKeyTerms(s).find((t) => t.termId === 'eng-spirit')?.recording?.blobHash).toBe(H2);
      expect(sharedRecordings(s)).toEqual([{ termId: 'eng-spirit', blobHash: H2, format: 'wav', durationMs: 1100 }]);
    }
  });

  it('a recording alone does not make a word', () => {
    const s = foldOrg([org('r', 'v1.OrgKeyTermRecordingSet', { termId: 'lone', blobHash: H1, format: 'm4a', durationMs: 900 }, clock(1))], emptyOrgState()).sharedKeyTerms;
    expect(sharedKeyTerm(s, 'lone')).toBeNull();
    expect(sharedKeyTerms(s)).toEqual([]);
  });

  // Caleb (2026-12-03): some target languages have no writing, so a word may be only a recording.
  it('a word with no writing is shown once it is said, and not while it is neither typed nor said', () => {
    const unwritten = [
      org('u1', 'v1.OrgKeyTermDefined', { termId: 'xyz-spirit', language: 'xyz', term: '', gloss: 'spirit' }, clock(1)),
      org('u2', 'v1.OrgKeyTermRecordingSet', { termId: 'xyz-spirit', blobHash: H1, format: 'm4a', durationMs: 900 }, clock(2))
    ];
    for (const events of [unwritten, [...unwritten].reverse()]) {
      const s = foldOrg(events, emptyOrgState()).sharedKeyTerms;
      expect(sharedKeyTerm(s, 'xyz-spirit')).toMatchObject({ language: 'xyz', term: '', gloss: 'spirit', recording: { blobHash: H1 } });
      expect(sharedKeyTerms(s).map((t) => t.termId)).toEqual(['xyz-spirit']);
    }
    const typedOnly = foldOrg(unwritten.slice(0, 1), emptyOrgState()).sharedKeyTerms;
    expect(sharedKeyTerm(typedOnly, 'xyz-spirit')).toBeNull();
    const takenOff = foldOrg([...unwritten, org('u3', 'v1.OrgKeyTermRecordingSet', { termId: 'xyz-spirit', blobHash: '', format: 'm4a', durationMs: 0 }, clock(3))], emptyOrgState()).sharedKeyTerms;
    expect(sharedKeyTerms(takenOff)).toEqual([]);
  });

  it('the server says when the organization keeps the file, the later say standing', () => {
    const blob = (id: string, type: 'v1.BlobStored' | 'v1.BlobInvalidated', k: number) =>
      ({ id, type, payload: type === 'v1.BlobStored' ? { hash: H2, size: 10 } : { hash: H2 }, orgId: 'o', streamId: '_org', actorId: 'server', deviceId: 'server', hlc: clock(k) }) as AnyEvent;
    const stored = foldOrg([blob('s1', 'v1.BlobStored', 20)], emptyOrgState());
    expect(stored.files?.[H2]?.value).toBe(true);
    const lost = foldOrg([blob('s1', 'v1.BlobStored', 20), blob('s2', 'v1.BlobInvalidated', 21)].reverse(), emptyOrgState());
    expect(lost.files?.[H2]?.value).toBe(false);
  });

  it('a phone sends the recordings it holds that the server does not keep yet', () => {
    const s = foldOrg(said, emptyOrgState()).sharedKeyTerms;
    // H1 is no longer any word's recording; H2 is spirit's.
    expect(sharedRecordingsToSend(s, undefined, () => true)).toEqual([{ hash: H2, format: 'wav' }]);
    expect(sharedRecordingsToSend(s, undefined, () => false)).toEqual([]);
    expect(sharedRecordingsToSend(s, { [H2]: { value: true, hlc: clock(30), eventId: 's' } }, () => true)).toEqual([]);
    // Found missing on the server: sent again.
    expect(sharedRecordingsToSend(s, { [H2]: { value: false, hlc: clock(30), eventId: 's' } }, () => true)).toEqual([{ hash: H2, format: 'wav' }]);
  });

  it('checks the recording at the door', () => {
    const ok = (payload: unknown) => validateEvent({ ...org('e', 'v1.OrgKeyTermRecordingSet', payload as EventPayloads['v1.OrgKeyTermRecordingSet'], clock(1)) } as AnyEvent);
    expect(ok({ termId: 't', blobHash: H1, format: 'm4a', durationMs: 900 })).toBeNull();
    expect(ok({ termId: 't', blobHash: '', format: 'm4a', durationMs: 0 })).toBeNull();
    expect(ok({ termId: 't', blobHash: 'nothex', format: 'm4a', durationMs: 900 })).toMatch(/blobHash/);
    expect(ok({ termId: 't', blobHash: H1, format: 'mp3', durationMs: 900 })).toMatch(/format/);
    expect(ok({ termId: 't', blobHash: H1, format: 'm4a', durationMs: 0 })).toMatch(/durationMs/);
    expect(ok({ termId: 't', blobHash: '', format: 'm4a', durationMs: 900 })).toMatch(/durationMs/);
    expect(ok({ termId: 't', blobHash: H1, format: 'm4a', durationMs: 30_001 })).toMatch(/durationMs/);
  });

  it('whoever fills in reference material at org scope may upload the organization\'s files', () => {
    const state = foldOrg([
      org('o1', 'v1.RoleDefined', { roleId: 'filler', name: 'Filler', privileges: ['fill_reference'] }, clock(1)),
      org('o2', 'v1.RoleDefined', { roleId: 'translator', name: 'Translator', privileges: ['translate'] }, clock(2)),
      org('o3', 'v1.MemberAdded', { profileId: 'f', roleId: 'filler', scope: { level: 'org' } }, clock(3)),
      org('o4', 'v1.MemberAdded', { profileId: 't', roleId: 'translator', scope: { level: 'org' } }, clock(4))
    ], emptyOrgState());
    expect(mayWriteFiles(state, 'f', '_org')).toBe(true);
    expect(mayWriteFiles(state, 't', '_org')).toBe(false);
  });
});

/**
 * Why: Caleb (2026-12-04, from the Kabwa team's key terms sheet) wants the
 * words on one row "all connected to the same entity", not a-b, a-c and b-c
 * pairs, and said yes to rows on 2026-12-07. One word can mean two rows'
 * things ("Emuuma" is vow and oath), so a row must never chain into another.
 * People join and leave rows offline on many phones, so every phone folds
 * them the same in any order; pairs linked before rows stay, as rows.
 */
describe('key words in rows', () => {
  const kab = [
    org('k1', 'v1.OrgKeyTermDefined', { termId: 'eng-vow', language: 'eng', term: 'vow', gloss: '' }, clock(1)),
    org('k2', 'v1.OrgKeyTermDefined', { termId: 'eng-oath', language: 'eng', term: 'oath', gloss: '' }, clock(2)),
    org('k3', 'v1.OrgKeyTermDefined', { termId: 'swh-nadhiri', language: 'swh', term: 'nadhiri', gloss: '' }, clock(3)),
    org('k4', 'v1.OrgKeyTermDefined', { termId: 'swh-kiapo', language: 'swh', term: 'kiapo', gloss: '' }, clock(4)),
    org('j1', 'v1.OrgKeyTermRowJoined', { rowId: 'r-vow', termId: 'eng-vow', joined: true }, clock(5)),
    org('j2', 'v1.OrgKeyTermRowJoined', { rowId: 'r-vow', termId: 'swh-nadhiri', joined: true }, clock(6)),
    org('j3', 'v1.OrgKeyTermRowJoined', { rowId: 'r-oath', termId: 'eng-oath', joined: true }, clock(7)),
    org('j4', 'v1.OrgKeyTermRowJoined', { rowId: 'r-oath', termId: 'swh-kiapo', joined: true }, clock(8)),
    org('j5', 'v1.OrgKeyTermRowNoted', { noteId: 'rn-1', rowId: 'r-vow', text: 'A promise made to God' }, clock(9))
  ];

  it('each word joins a row, one word may be in two rows, and no row chains into another', () => {
    const s = foldOrg(kab, emptyOrgState());
    expect(foldOrg([...kab].reverse(), emptyOrgState())).toEqual(s);
    expect(keyTermRows(s.sharedKeyTerms)).toEqual([{ rowId: 'r-vow', termIds: ['eng-vow', 'swh-nadhiri'] }, { rowId: 'r-oath', termIds: ['eng-oath', 'swh-kiapo'] }]);
    // The team's word Emuuma joins both rows in the language's own log.
    const lang = foldLanguage(commands(base()).joinKeyTermRow({ commandId: 'c1', rowId: 'r-vow', termIds: ['kt-emuuma'], joined: true })
      .concat(commands(base()).joinKeyTermRow({ commandId: 'c2', rowId: 'r-oath', termIds: ['kt-emuuma'], joined: true })).map((e) => at(e)), base());
    const rows = keyTermRows(s.sharedKeyTerms, lang.sharedLinks).filter((r) => r.rowId.startsWith('r-'));
    expect(rows.map((r) => r.termIds)).toEqual([['eng-vow', 'swh-nadhiri', 'kt-emuuma'], ['eng-oath', 'swh-kiapo', 'kt-emuuma']]);
    // The organization alone does not see the language's word.
    expect(keyTermRows(s.sharedKeyTerms).flatMap((r) => r.termIds)).not.toContain('kt-emuuma');
    // Joining again changes nothing.
    expect(commands(lang).joinKeyTermRow({ commandId: 'c3', rowId: 'r-vow', termIds: ['kt-emuuma'], joined: true })).toEqual([]);
    expect(rowNotesOf(s.sharedKeyTerms, lang.sharedLinks, 'r-vow').map((x) => [x.text, x.org])).toEqual([['A promise made to God', true]]);
  });

  // docs/offline-content-plan.md section 8: a phone that keeps a language's passages keeps these, so the word plays offline.
  it('a language\'s linked shared words\' recordings are those of the rows its own words are in, each once', () => {
    const HA = 'a'.repeat(64);
    const HB = 'e'.repeat(64);
    const HC = 'f'.repeat(64);
    const s = foldOrg([
      ...kab,
      org('q1', 'v1.OrgKeyTermRecordingSet', { termId: 'eng-vow', blobHash: HB, format: 'm4a', durationMs: 900 }, clock(20)),
      org('q2', 'v1.OrgKeyTermRecordingSet', { termId: 'swh-nadhiri', blobHash: HA, format: 'wav', durationMs: 900 }, clock(21)),
      org('q3', 'v1.OrgKeyTermRecordingSet', { termId: 'eng-oath', blobHash: HC, format: 'm4a', durationMs: 900 }, clock(22)),
      org('q4', 'v1.OrgKeyTermRecordingSet', { termId: 'swh-kiapo', blobHash: '', format: 'm4a', durationMs: 0 }, clock(23))
    ], emptyOrgState()).sharedKeyTerms;
    // No word of the language is in a row yet: nothing.
    expect(sharedRecordingsLinked(s, base().sharedLinks, ['kt-emuuma'])).toEqual([]);
    const lang = foldLanguage(commands(base()).joinKeyTermRow({ commandId: 'c1', rowId: 'r-vow', termIds: ['kt-emuuma'], joined: true }).map((e) => at(e)), base());
    // In the vow row only: its two shared words' recordings, sorted by hash; the oath row's stays out.
    expect(sharedRecordingsLinked(s, lang.sharedLinks, ['kt-emuuma'])).toEqual([{ hash: HA, format: 'wav' }, { hash: HB, format: 'm4a' }]);
    // A word the language does not have, or no organization words at all: nothing.
    expect(sharedRecordingsLinked(s, lang.sharedLinks, ['kt-other'])).toEqual([]);
    expect(sharedRecordingsLinked(undefined, lang.sharedLinks, ['kt-emuuma'])).toEqual([]);
    expect(sharedRecordingsLinked(s, lang.sharedLinks, [])).toEqual([]);
    // In both rows: the oath row's one recording too (kiapo's was taken off).
    const both = foldLanguage(commands(lang).joinKeyTermRow({ commandId: 'c2', rowId: 'r-oath', termIds: ['kt-emuuma'], joined: true }).map((e) => at(e)), lang);
    expect(sharedRecordingsLinked(s, both.sharedLinks, ['kt-emuuma']).map((f) => f.hash)).toEqual([HA, HB, HC]);
  });

  it('the later say of the two streams stands for one word in one row', () => {
    const s = foldOrg(kab, emptyOrgState()).sharedKeyTerms;
    // The language takes the organization's nadhiri out of the vow row, as it sees it; the organization keeps it.
    const out = foldLanguage(commands(base()).joinKeyTermRow({ commandId: 'c1', rowId: 'r-vow', termIds: ['swh-nadhiri'], joined: false }).map((e) => at(e)), base());
    expect(keyTermRows(s, out.sharedLinks).find((r) => r.rowId === 'r-vow')?.termIds).toEqual(['eng-vow']);
    expect(inOrgRow(s, 'r-vow', 'swh-nadhiri')).toBe(true);
    // A later say of the organization puts it back.
    const again = foldOrg([...kab, org('j6', 'v1.OrgKeyTermRowJoined', { rowId: 'r-vow', termId: 'swh-nadhiri', joined: true }, '999999999999999:000000:dA')], emptyOrgState()).sharedKeyTerms;
    expect(keyTermRows(again, out.sharedLinks).find((r) => r.rowId === 'r-vow')?.termIds).toEqual(['eng-vow', 'swh-nadhiri']);
  });

  it('a pair linked before rows is a row of its two words, and a third word can join it', () => {
    const s = foldOrg(words, emptyOrgState()).sharedKeyTerms;
    const rowId = pairRowId('npi-atma', 'eng-spirit');
    expect(rowId).toBe(pairRowId('eng-spirit', 'npi-atma'));
    expect(keyTermRows(s).map((r) => r.termIds)).toEqual([['eng-spirit', 'npi-atma'], ['eng-wind', 'npi-atma']]);
    // Its notes are the row's.
    expect(rowNotesOf(s, null, rowId).map((x) => x.text)).toEqual(['Used for the Holy Spirit']);
    const third = foldLanguage(commands(base()).joinKeyTermRow({ commandId: 'c1', rowId, termIds: ['kt-logos'], joined: true }).map((e) => at(e)), base());
    expect(keyTermRows(s, third.sharedLinks).find((r) => r.rowId === rowId)?.termIds).toEqual(['eng-spirit', 'npi-atma', 'kt-logos']);
  });

  it('checks the events at the door, and a row note may be a voice note the language keeps', () => {
    const ok = (type: EventType, payload: unknown) => validateEvent({ ...at({ id: 'e', type, payload } as EventSpec), streamId: type.startsWith('v1.Org') ? '_org' : 'L1' } as AnyEvent);
    expect(ok('v1.OrgKeyTermRowJoined', { rowId: 'r', termId: 't', joined: true })).toBeNull();
    expect(ok('v1.OrgKeyTermRowJoined', { rowId: '', termId: 't', joined: true })).toMatch(/rowId/);
    expect(ok('v1.OrgKeyTermRowJoined', { rowId: 'r'.repeat(301), termId: 't', joined: true })).toMatch(/rowId/);
    expect(ok('v1.KeyTermRowJoined', { rowId: 'r', termId: 't', joined: 'yes' })).toMatch(/joined/);
    expect(ok('v1.OrgKeyTermRowNoted', { noteId: 'n', rowId: 'r', text: '' })).toMatch(/text/);
    expect(ok('v1.KeyTermRowNoted', { noteId: 'n', rowId: 'r', text: '' })).toMatch(/text or a voice note/);
    expect(ok('v1.KeyTermRowNoted', { noteId: 'n', rowId: 'r', text: '', blobHash: HASH })).toBeNull();
    const noted = foldLanguage(commands(base()).noteKeyTermRow({ commandId: 'c1', rowId: 'r', text: '', blobHash: HASH }).map((e) => at(e)), base());
    expect(referencedBlobs(noted).has(HASH)).toBe(true);
    expect(filesNamedBy({ type: 'v1.KeyTermRowNoted', payload: { noteId: 'x', rowId: 'r', text: '', blobHash: HASH } })).toEqual([{ hash: HASH }]);
    expect(() => commands(base()).noteKeyTermRow({ commandId: 'c2', rowId: 'r', text: ' ' })).toThrow(CommandError);
    for (const type of ['v1.OrgKeyTermRowJoined', 'v1.OrgKeyTermRowNoted'] as const) {
      expect(ORG_EVENT_TYPES).toContain(type);
      expect(EVENT_PRIVILEGE[type]).toBe('fill_reference');
    }
    for (const type of ['v1.KeyTermRowJoined', 'v1.KeyTermRowNoted'] as const) {
      expect(ORG_EVENT_TYPES).not.toContain(type);
      expect(EVENT_PRIVILEGE[type]).toBe('fill_reference');
    }
  });
});
