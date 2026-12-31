// The pass that takes kept passages' texts along says what is still coming (sync/bibleTextCounts.ts), and stops saying
// so however it ends: "Downloading" is said only while a file comes
// (docs/decisions/2026-12-23-each-status-is-true-and-said-once.md).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LanguageHandle } from '../src/sync/useLanguage';
import type { OrgHandle } from '../src/sync/useOrg';
import type { Session } from '../src/shell/session';

const phone = vi.hoisted(() => ({ recording: false, readFails: false, kept: new Set<string>(), onRead: null as null | (() => void) }));

vi.mock('../src/recording/recorderState', () => ({ isRecording: () => phone.recording }));
vi.mock('../src/diagnostics/report', () => ({ noteExpected: () => {} }));
vi.mock('../src/library/docStore', () => ({ heldDoc: async () => null, loadDocs: async () => new Map() }));
vi.mock('../src/study/contentList', () => ({ readAskedItems: async () => [] }));
vi.mock('../src/sync/contentChoice', () => ({
  readContentChoices: async () => { if (phone.readFails) throw new Error('storage'); return { kept: null, choice: null }; }
}));
vi.mock('../src/sources/store', () => ({
  myKey: () => 'mine',
  readMine: async () => [{ itemId: 'bb', kind: 'biblebrain', bibleId: 'ENGBSB', name: 'BSB', abbreviation: 'BSB', language: 'eng' }],
  textKept: (fileset: string, book: string, chapter: number) => phone.kept.has(`${fileset}/${book}/${chapter}`),
  bibleBrain: {
    keptBible: async () => ({ books: [], text: { OT: 'OTTEXT', NT: 'NTTEXT' }, audio: {}, offline: { text: true, audio: false } }),
    text: async (fileset: string, book: string, chapter: number) => { phone.onRead?.(); phone.kept.add(`${fileset}/${book}/${chapter}`); }
  }
}));

const { helpsAheadPass } = await import('../src/helps/helpsAhead');
const { bibleTextComingCount } = await import('../src/sync/bibleTextCounts');

// More chapters than one pass reads (60): the rest is left for the next.
const psalms = Array.from({ length: 70 }, (_, i) => `bible@1/psa-${i + 1}`);
const language = (over: Partial<LanguageHandle> = {}) => ({
  state: {}, languageId: 'l1', orgId: 'o1', online: true, blobs: { scope: new Set(psalms), keptUnits: new Set<string>() }, ...over
}) as unknown as LanguageHandle;
const org = { state: {} } as unknown as OrgHandle;
const session = { actorId: 'a1' } as unknown as Session;

describe('what the pass for kept passages says is coming', () => {
  beforeEach(async () => {
    Object.assign(phone, { recording: false, readFails: false, onRead: null });
    phone.kept.clear();
    await helpsAheadPass(language({ state: null }), org, session);
  });

  it('counts the text while it comes, over as many passes as it takes', async () => {
    const seen: number[] = [];
    phone.onRead = () => seen.push(bibleTextComingCount());
    expect(await helpsAheadPass(language(), org, session)).toBe(true);
    expect([seen[0], seen.length, bibleTextComingCount()]).toEqual([70, 60, 10]);
    expect(await helpsAheadPass(language(), org, session)).toBe(false);
    expect([seen.length, bibleTextComingCount()]).toEqual([70, 0]);
  });

  it.each([
    ['a recording starts', () => { phone.recording = true; }, {}],
    ['the connection goes', () => {}, { online: false }],
    ['the language closes', () => {}, { state: null }]
  ] as const)('nothing is coming once %s before the next pass', async (_, happens, over) => {
    expect(await helpsAheadPass(language(), org, session)).toBe(true);
    happens();
    expect(await helpsAheadPass(language(over as Partial<LanguageHandle>), org, session)).toBe(false);
    expect(bibleTextComingCount()).toBe(0);
  });

  it('nothing is coming once a pass fails, nor when a recording stops it halfway', async () => {
    expect(await helpsAheadPass(language(), org, session)).toBe(true);
    phone.readFails = true;
    await expect(helpsAheadPass(language(), org, session)).rejects.toThrow('storage');
    expect(bibleTextComingCount()).toBe(0);
    phone.readFails = false;
    phone.onRead = () => { phone.recording = true; };
    expect(await helpsAheadPass(language(), org, session)).toBe(false);
    expect(bibleTextComingCount()).toBe(0);
  });
});
