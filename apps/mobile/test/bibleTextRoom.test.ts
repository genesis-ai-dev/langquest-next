import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SqlDriver } from '@langquest-next/sync';
import { hasContent, parseDraft, serializeDraft } from '../src/drafts/draftModel';
import type { Session } from '../src/shell/session';
import type { LanguageHandle } from '../src/sync/useLanguage';
import type { OrgHandle } from '../src/sync/useOrg';

// A translator keeps the New Testament of two Bibles from Bible Brain on an Android phone, then types a note. The
// saved keys, which the note's draft is in, are a SQLite file that Android's AsyncStorage holds to 6 MB
// (ReactDatabaseSupplier.java, `setMaximumSize`): the Bibles' text must not take that room. Faked: the Worker's
// answers, what the language offers, and the two databases, which are node's own SQLite.

const NEW_TESTAMENT: [string, number][] = [
  ['mat', 28], ['mrk', 16], ['luk', 24], ['jhn', 21], ['act', 28], ['rom', 16], ['1co', 16], ['2co', 13], ['gal', 6], ['eph', 6],
  ['php', 4], ['col', 4], ['1th', 5], ['2th', 3], ['1ti', 6], ['2ti', 4], ['tit', 3], ['phm', 1], ['heb', 13], ['jas', 5],
  ['1pe', 5], ['2pe', 3], ['1jn', 5], ['2jn', 1], ['3jn', 1], ['jud', 1], ['rev', 22]
];
const CHAPTERS = NEW_TESTAMENT.flatMap(([book, n]) => Array.from({ length: n }, (_, i) => `bible@1/${book}-${i + 1}`));
/** A chapter of a Hindi Bible as the phone keeps it: 14.7 KB on average over 12 chapters measured on 2026-12-27. */
const VERSES = Array.from({ length: 25 }, (_, i) => [i + 1, i + 1, 'क'.repeat(190)]);

const phone = vi.hoisted(() => ({ saved: null as unknown as import('node:sqlite').DatabaseSync, files: null as unknown as import('node:sqlite').DatabaseSync, asked: 0, online: true, noted: [] as string[] }));

vi.mock('@react-native-async-storage/async-storage', () => {
  const get = (k: string) => (phone.saved.prepare('select value from catalystLocalStorage where key = ?').get(k) as { value: string } | undefined)?.value ?? null;
  const remove = (k: string) => { phone.saved.prepare('delete from catalystLocalStorage where key = ?').run(k); };
  return { default: {
    getItem: async (k: string) => get(k),
    setItem: async (k: string, v: string) => { phone.saved.prepare('insert or replace into catalystLocalStorage values (?, ?)').run(k, v); },
    removeItem: async (k: string) => remove(k),
    getAllKeys: async () => (phone.saved.prepare('select key from catalystLocalStorage').all() as { key: string }[]).map((r) => r.key),
    multiGet: async (keys: string[]) => keys.map((k) => [k, get(k)]),
    multiRemove: async (keys: string[]) => { keys.forEach(remove); }
  } };
});
vi.mock('../src/storage/store', () => ({ fileLedgerDriver: async (): Promise<SqlDriver> => ({
  run: async (sql, params = []) => { phone.files.prepare(sql).run(...(params as never[])); },
  all: async <T,>(sql: string, params: unknown[] = []) => phone.files.prepare(sql).all(...(params as never[])) as T[]
}) }));
vi.mock('../src/diagnostics/report', () => ({ noteExpected: (where: string, _e: unknown, code?: string) => { phone.noted.push(`${where} ${code}`); }, reportError: () => null }));
vi.mock('../src/reports/reportsServer', () => ({ reportsServer: { baseUrl: 'https://w.test', token: async () => 'tok' } }));
vi.mock('../src/server/sessionSafeFetch', () => ({ limitedFetch: async (url: string) => {
  if (!phone.online) throw new TypeError('Network request failed');
  phone.asked++;
  const bible = /\/bibles\/(\w+)$/.exec(url)?.[1];
  return Response.json(bible ? { bible: { bibleId: bible, books: [], text: { NT: `${bible}N_ET` }, audio: {}, offline: { text: true, audio: false } } } : { verses: VERSES });
} }));
vi.mock('../src/recording/recorderState', () => ({ isRecording: () => false }));
vi.mock('../src/library/docStore', () => ({ heldDoc: async () => null, loadDocs: async () => new Map() }));
vi.mock('../src/study/contentList', () => ({ readAskedItems: async () => [] }));
vi.mock('../src/sync/contentChoice', () => ({ readContentChoices: async () => ({ kept: null, choice: null }) }));

const language = { state: {}, languageId: 'l1', orgId: 'o1', online: true, blobs: { scope: new Set(CHAPTERS), keptUnits: new Set<string>() } } as unknown as LanguageHandle;
const org = { state: {} } as unknown as OrgHandle;
const session = { actorId: 'a1' } as unknown as Session;

/** The app as it starts: its modules' own state is gone, what is saved is not. */
async function start() {
  vi.resetModules();
  // A phone's, not the browser's; said again at each start, as a mock outlives resetModules.
  vi.doMock('../src/sources/answersKept', () => import('../src/sources/answersKept.native'));
  const [{ default: AsyncStorage }, store, { helpsAheadPass }, counts] = await Promise.all([
    import('@react-native-async-storage/async-storage'), import('../src/sources/store'), import('../src/helps/helpsAhead'), import('../src/sync/bibleTextCounts')
  ]);
  return {
    ...store, helpsAheadPass, counts, AsyncStorage,
    /** As useHelpsAhead.ts runs it: again while a pass leaves chapters for the next. */
    download: async () => { let passes = 1; while (passes < 20 && (await helpsAheadPass(language, org, session))) passes++; return passes; },
    /** As useDraft.ts writes a draft, and reads it back when its screen opens. */
    typeNote: async (note: string) => { if (hasContent(note)) await AsyncStorage.setItem('note:a1', serializeDraft(note, 1)); },
    note: async () => parseDraft(await AsyncStorage.getItem('note:a1'), (x): x is string => typeof x === 'string')?.value
  };
}
type App = Awaited<ReturnType<typeof start>>;

async function chooseBibles(app: App, ids: string[]) {
  await app.AsyncStorage.setItem(app.myKey('a1', 'o1', 'l1'), JSON.stringify(ids.map((id) => ({ itemId: id, kind: 'biblebrain', bibleId: id, name: id, abbreviation: id, language: 'hin' }))));
  for (const id of ids) await app.bibleBrain!.bible(id);
}
const bibleKeysSaved = () => (phone.saved.prepare("select count(*) as n from catalystLocalStorage where key like 'biblebrain:%'").get() as { n: number }).n;
const NOTE = 'A long note about this passage. '.repeat(400);

/** The saved keys as a phone had them before: one Bible answer after another, until the 6 MB took no more. */
function fillAsBefore(): number {
  let n = 0;
  const add = phone.saved.prepare('insert into catalystLocalStorage values (?, ?)');
  try {
    for (const id of ['HINONE', 'HINTWO']) for (const unit of CHAPTERS) {
      const [book, chapter] = unit.slice('bible@1/'.length).split('-') as [string, string];
      add.run(`biblebrain:text:${id}N_ET:${book.toUpperCase()}:${chapter}`, JSON.stringify({ v: { verses: VERSES }, at: 1 }));
      n++;
    }
  } catch { /* full */ }
  return n;
}

describe('the room Bible Brain\'s text takes on an Android phone', () => {
  beforeEach(() => {
    vi.useRealTimers();
    phone.saved = new DatabaseSync(':memory:');
    phone.saved.exec(`pragma page_size = 4096; pragma max_page_count = ${(6 * 1024 * 1024) / 4096}; create table catalystLocalStorage (key text primary key, value text not null)`);
    phone.files = new DatabaseSync(':memory:');
    Object.assign(phone, { asked: 0, online: true, noted: [] });
  });

  it('a note is saved after the New Testaments of two Bibles came, and every chapter is on the phone', async () => {
    const app = await start();
    await chooseBibles(app, ['HINONE', 'HINTWO']);
    await app.download();
    await app.typeNote(NOTE);
    expect(await app.note()).toBe(NOTE);
    // After a restart, with no connection.
    phone.online = false;
    const again = await start();
    await again.loadKeptIndex();
    expect(['HINONEN_ET', 'HINTWON_ET'].flatMap((f) => NEW_TESTAMENT.flatMap(([b, n]) => Array.from({ length: n }, (_, i) => again.textKept(f, b.toUpperCase(), i + 1)))).filter(Boolean)).toHaveLength(520);
    expect(await again.bibleBrain!.text('HINTWON_ET', 'REV', 22)).toEqual(VERSES);
    expect(await again.note()).toBe(NOTE);
    // The download run again, before anything listed what is here: it finds all of it and asks for none.
    const third = await start();
    const asked = phone.asked;
    await third.download();
    expect([third.counts.bibleTextState().here.size, phone.asked - asked]).toEqual([520, 0]);
  });

  it('a phone already full of Bible text saves notes again, and loses no chapter it had', async () => {
    const had = fillAsBefore();
    expect(had).toBeLessThan(520);
    phone.online = false;
    vi.useFakeTimers();
    const app = await start();
    await expect(app.typeNote(NOTE)).rejects.toThrow('full');
    // Read while it waits to be moved.
    await app.loadKeptIndex();
    expect(app.textKept('HINONEN_ET', 'MAT', 1)).toBe(true);
    expect(await app.bibleBrain!.text('HINONEN_ET', 'MAT', 1)).toEqual(VERSES);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(bibleKeysSaved()).toBe(0);
    await app.typeNote(NOTE);
    expect(await app.note()).toBe(NOTE);
    expect((phone.files.prepare("select count(*) as n from bible_answers where key like 'biblebrain:text:%'").get() as { n: number }).n).toBe(had);
    const again = await start();
    await again.loadKeptIndex();
    expect(again.textKept('HINONEN_ET', 'REV', 22)).toBe(true);
    expect(await again.bibleBrain!.text('HINONEN_ET', 'REV', 22)).toEqual(VERSES);
  });

  it('a chapter the phone cannot keep is not said to be here, and the download stops instead of asking for it for ever', async () => {
    const app = await start();
    await chooseBibles(app, ['HINONE']);
    phone.files.exec(`pragma max_page_count = ${(phone.files.prepare('pragma page_count').get() as { page_count: number }).page_count}`);
    phone.saved.exec(`pragma max_page_count = ${(phone.saved.prepare('pragma page_count').get() as { page_count: number }).page_count}`);
    const before = phone.asked;
    expect(await app.download()).toBe(1);
    expect(phone.asked - before).toBeLessThan(5);
    expect(app.counts.bibleTextState().here.size).toBe(phone.asked - before - 1);
    expect(phone.noted).toContain('bible answers: keep nospace');
  });
});
