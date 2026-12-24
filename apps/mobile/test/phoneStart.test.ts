/**
 * A phone's start-up, from a new install to its first language, on the app's own code: its three databases
 * as `src/storage/store.ts` opens them, the file store (`src/sync/blobs.ts`) and its ledger, where library
 * files came from (`src/library/libraryOrigins.native.ts`), guide files fetched as the download ahead
 * fetches them (`src/study/guideFileFetch.ts`), the organization opened as `useOrg` opens it, and the
 * language as `useLanguage` opens it (`keepOpening`, `openLanguage`) with the nearby half a phone gives it.
 *
 * Only what node cannot run is a stand-in: expo-sqlite (each connection is a node:sqlite connection to a
 * file, with no busy timeout unless a pragma sets one, and each call answers on a later turn, as from
 * expo's own thread), expo-file-system (a folder), expo-crypto, and the server (`FakeServer`, and a
 * download that lands as the real one does). So two connections to one file wait on each other's locks as
 * on a phone, which the web never shows: its driver runs every statement behind one lock, and it opens no
 * file ledger at all.
 *
 * 2026-12-04: new phones stayed on "Loading…" after signing in. Opening the language opened the nearby
 * marks while the library record made its table, and the marks made theirs on the main connection, which
 * waits for no lock: "database is locked", and the language never opened (decision 92, amended). No test
 * opened those pieces together on two connections, and no check on a pull request starts the app on a phone.
 *
 * Not here: native modules, screens, permissions, the radios (the phone flows, `apps/mobile/test/maestro`);
 * and `nearbyFilesFor`'s study-file and source parts (`nearbyPhone.native.ts`), whose modules reach most of the
 * app. Its database work is here: the marks and the library record, opened together as it opens them.
 */
/** The phone's disk: a folder for this test, the files the server holds, and every connection opened, to close at a relaunch. */
const disk = vi.hoisted(() => ({
  dir: '',
  serverFiles: new Map<string, Uint8Array>(),
  connections: [] as { close(): void; isOpen: boolean }[],
  /** This launch's `libraryOrigins.native` module: a mock's factory runs once per file, not once per launch. */
  origins: null as null | typeof import('../src/library/libraryOrigins.native')
}));
/** What the app reported (`reportError`) and counted as expected (`noteExpected`): a clean start reports nothing. */
const said = vi.hoisted(() => ({ errors: [] as string[], expected: [] as string[] }));

// A release build, as people run it (testBuild.ts).
vi.stubGlobal('__DEV__', false);
vi.mock('react-native', () => ({ Platform: { OS: 'android' } }));

vi.mock('expo-sqlite', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const { join } = await import('node:path');
  const { rmSync } = await import('node:fs');
  /** Each call answers on a later turn, as expo-sqlite's do from their own thread, so other work runs in between. */
  const later = <T,>(work: () => T): Promise<T> => new Promise((resolve, reject) => {
    setImmediate(() => { try { resolve(work()); } catch (e) { reject(e); } });
  });
  const bind = (params: unknown) => (params === undefined ? [] : params) as never[];
  /** One connection, as `openDatabaseAsync` opens one: expo-sqlite sets no busy timeout, so a locked database answers at once. */
  const connection = (file: string) => {
    const db = new DatabaseSync(file);
    disk.connections.push(db);
    return {
      execAsync: (sql: string) => later(() => { db.exec(sql); }),
      prepareAsync: (sql: string) => later(() => {
        const statement = db.prepare(sql);
        return {
          executeAsync: (params?: unknown) => later(() => statement.run(...bind(params))),
          finalizeAsync: () => later(() => undefined)
        };
      }),
      getAllAsync: (sql: string, params?: unknown) => later(() => db.prepare(sql).all(...bind(params))),
      closeAsync: () => later(() => { if (db.isOpen) db.close(); })
    };
  };
  return {
    openDatabaseAsync: async (name: string) => connection(join(disk.dir, name)),
    deleteDatabaseAsync: async (name: string) => { rmSync(join(disk.dir, name), { force: true }); }
  };
});

vi.mock('expo-file-system', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const pathOf = (parts: readonly (string | { uri: string })[]) =>
    path.join(...parts.map((p) => (typeof p === 'string' ? p : p.uri).replace(/^file:\/\//, '')));
  // Kept before any test takes the clock over.
  const later = setTimeout;
  class File {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) { this.uri = `file://${pathOf(parts)}`; }
    private get at(): string { return this.uri.slice('file://'.length); }
    get name(): string { return path.basename(this.at); }
    get exists(): boolean { return fs.existsSync(this.at) && fs.statSync(this.at).isFile(); }
    get size(): number | null { return this.exists ? fs.statSync(this.at).size : null; }
    create(): void { fs.writeFileSync(this.at, new Uint8Array()); }
    write(bytes: Uint8Array): void { fs.writeFileSync(this.at, bytes); }
    writeSync(bytes: Uint8Array): void { fs.writeFileSync(this.at, bytes); }
    async bytes(): Promise<Uint8Array> { return new Uint8Array(fs.readFileSync(this.at)); }
    delete(): void { fs.rmSync(this.at); }
    /** As the library's: the file moves on another thread, some time after this answers. */
    async move(dest: { uri: string }): Promise<void> { await new Promise((done) => { later(done, 50); }); this.moveSync(dest); }
    moveSync(to: { uri: string }): void { fs.renameSync(this.at, to.uri.slice('file://'.length)); this.uri = to.uri; }
  }
  class Directory {
    readonly uri: string;
    constructor(...parts: (string | { uri: string })[]) { this.uri = `file://${pathOf(parts)}`; }
    private get at(): string { return this.uri.slice('file://'.length); }
    get exists(): boolean { return fs.existsSync(this.at) && fs.statSync(this.at).isDirectory(); }
    create(): void { fs.mkdirSync(this.at, { recursive: true }); }
    list(): (File | Directory)[] {
      return fs.readdirSync(this.at, { withFileTypes: true }).map((e) => (e.isDirectory() ? new Directory(this, e.name) : new File(this, e.name)));
    }
  }
  const Paths = {
    get document() { return new Directory(path.join(disk.dir, 'documents')); },
    availableDiskSpace: 32 * 1024 ** 3
  };
  return { File, Directory, Paths };
});
vi.mock('expo-file-system/legacy', async () => {
  const fs = await import('node:fs');
  return { readDirectoryAsync: async (uri: string) => fs.readdirSync(uri.replace(/^file:\/\//, '')) };
});
vi.mock('expo-crypto', async () => {
  const crypto = await import('node:crypto');
  return {
    CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
    digest: async (_algorithm: string, data: ArrayBufferView) => {
      const hash = crypto.createHash('sha256').update(new Uint8Array(data.buffer, data.byteOffset, data.byteLength)).digest();
      return hash.buffer.slice(hash.byteOffset, hash.byteOffset + hash.byteLength);
    },
    randomUUID: () => crypto.randomUUID(),
    getRandomBytes: (n: number) => new Uint8Array(crypto.randomBytes(n))
  };
});

vi.mock('../src/diagnostics/report', () => ({
  reportError: (where: string, error: unknown) => { said.errors.push(`${where}: ${String(error)}`); },
  noteExpected: (where: string, error: unknown) => { said.expected.push(`${where}: ${String(error)}`); }
}));
vi.mock('../src/diagnostics/diagnostics', () => ({ timedTransfer: async (_dir: string, _where: unknown, run: (t: object) => Promise<unknown>) => run({}) }));
vi.mock('../src/sync/wake', () => ({ onWake: () => () => undefined }));
vi.mock('../src/web/webFiles', () => ({ webFiles: () => { throw new Error('no web files on a phone'); } }));
// On a phone Metro takes the `.native` file; node takes the web one unless told. This launch's, called through.
vi.mock('../src/library/libraryOrigins', () => ({
  libraryOrigins: () => disk.origins!.libraryOrigins(),
  noteLibraryFiles: (hashes: readonly string[]) => disk.origins!.noteLibraryFiles(hashes),
  libraryFilesKnown: (hashes: readonly string[]) => disk.origins!.libraryFilesKnown(hashes)
}));
// The server's half of a download: the real one fetches a signed address into the staging name, checks the hash and commits it (blobTransport.ts).
vi.mock('../src/server/blobTransport', () => ({
  downloadBlob: async (_orgId: string, _streamId: string, ref: { hash: string; format: string }, store: import('../src/sync/blobs').BlobStore) => {
    const bytes = disk.serverFiles.get(ref.hash);
    if (!bytes) throw new Error(`404 for ${ref.hash}`);
    const staged = store.stagingFor(ref as never);
    if (staged.exists) staged.delete();
    staged.write(bytes);
    store.commitStaged(ref as never, bytes.byteLength);
  },
  uploadBlob: async () => undefined
}));

import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HlcClock, type EventPayloads, type EventType } from '@langquest-next/core';
import { DEFAULT_TRANSFER_BUDGET_BYTES, MemoryStore, OrgSession, SyncClient, TransferBudget, ensureDeviceId, type LanguageSession } from '@langquest-next/sync';
import { nearbyClient, nearbyFiles, SqliteNearbyMarks, type NearbyMarks } from '@langquest-next/sync/nearby';
import { FakeServer } from '@langquest-next/sync/src/testing';
import type { LanguagePlatform, OpenedLanguage } from '../src/sync/openLanguage';
import { RateMeter } from '../src/sync/rate';

const ORG = 'org1';
const LANGUAGE = 'luke';
const ME = 'akol';

const until = async (ok: () => boolean | Promise<boolean>, what: string, ms = 5000): Promise<void> => {
  const end = Date.now() + ms;
  while (!(await ok())) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
};

let teammateIds = 1000;
/** A teammate's phone: one event, sent at once. */
async function teammate<T extends EventType>(server: FakeServer, type: T, payload: EventPayloads[T]): Promise<void> {
  const c = new SyncClient({
    orgId: ORG, streamId: LANGUAGE, actorId: 'rita', deviceId: 'd-rita', store: new MemoryStore(), transport: server.transportFor(),
    clock: new HlcClock('d-rita', () => (teammateIds += 1)), newId: () => `t${(teammateIds += 1)}`
  });
  await c.load();
  await c.append(type, payload);
  await c.push();
}

const unit = (label: string, order: string) => ({ unitId: label, parentUnitId: null, kind: 'passage', label, order });

/** A guide file the organization keeps: on the server, by its hash. */
function guideFile(text: string): { hash: string; format: 'jpg' } {
  const bytes = new TextEncoder().encode(text);
  const hash = createHash('sha256').update(bytes).digest('hex');
  disk.serverFiles.set(hash, bytes);
  return { hash, format: 'jpg' };
}

/**
 * One launch of the app: its modules loaded fresh, as a process starting, over whatever the disk holds.
 * Then what the person does next: sign in, which opens the organization, the language, and the download ahead.
 */
async function launch() {
  vi.resetModules();
  const store = await import('../src/storage/store');
  const blobs = await import('../src/sync/blobs');
  const origins = await import('../src/library/libraryOrigins.native');
  disk.origins = origins;
  const { fetchGuideFile } = await import('../src/study/guideFileFetch');
  const { keepOpening, openLanguage } = await import('../src/sync/openLanguage');
  // Before anyone signs in: the event log for the session, and diagnostics for the first record.
  const opening = Promise.all([store.getStore(), store.getDiagStore()]);
  let marks: NearbyMarks | null = null;

  /** `appLanguagePlatform` and `nearbyPhone.native.ts`, with the server's half from `server`. */
  const platform = async (server: FakeServer): Promise<LanguagePlatform> => ({
    store: await store.getStore(),
    files: await blobs.getBlobStore(),
    transport: server.transportFor(),
    budget: new TransferBudget(DEFAULT_TRANSFER_BUDGET_BYTES),
    limits: { minFreeBytes: 0, maxTotalBytes: 2 * 1024 ** 3 },
    isDeferred: () => false,
    client: { newId: () => crypto.randomUUID(), yieldBetweenPages: () => new Promise<void>((resolve) => setTimeout(resolve, 0)) },
    aroundSync: (run) => run(),
    build: 'test',
    newId: () => crypto.randomUUID(),
    send: async () => undefined,
    fetch: async (orgId, languageId, ref, files) => {
      const { downloadBlob } = await import('../src/server/blobTransport');
      await downloadBlob(orgId, languageId, ref, files);
    },
    timedTransfer: async (_dir, _where, run) => run({}),
    registerProbe: () => () => undefined,
    settled: () => undefined,
    reportError: (where, error) => { said.errors.push(`${where}: ${String(error)}`); },
    nearby: async () => nearbyClient(),
    // As `nearbyFilesFor` opens them: the marks and the library record at once, on the file ledger's database.
    nearbyFiles: async () => {
      const [held, known] = await Promise.all([
        store.fileLedgerDriver().then((driver) => SqliteNearbyMarks.open(driver)),
        origins.libraryOrigins()
      ]);
      marks = held;
      return { nearbyFiles: nearbyFiles({ marks: held, libraryOrigins: known }) };
    }
  });

  /** Sign in: `useOrg` and `useLanguage` open in one render, and the download ahead fetches the kept passages' guide files. */
  const signIn = async (server: FakeServer, guides: readonly { hash: string; format: 'jpg' }[]) => {
    await opening;
    const openOrg = (async () => {
      const s = await store.getStore();
      const deviceId = await ensureDeviceId(s, () => crypto.randomUUID());
      const org = await OrgSession.open({ orgId: ORG, actorId: ME, deviceId, store: s, transport: server.transportFor(), client: { newId: () => crypto.randomUUID() } });
      org.start();
      return org;
    })();
    let changes = 0;
    const openFirstLanguage = keepOpening<OpenedLanguage>(async () => openLanguage({
      orgId: ORG, languageId: LANGUAGE, actorId: ME,
      upMeter: new RateMeter(), downMeter: new RateMeter(),
      onAnswered: () => undefined, onOpen: () => undefined, onChange: () => { changes += 1; }, onUrlReady: () => undefined
    }, await platform(server)), () => false, (error) => { said.errors.push(`language: open: ${String(error)}`); }, async () => undefined);
    const files = await blobs.getBlobStore();
    const fetched = guides.map((ref) => fetchGuideFile(ORG, ref, files));
    const [org, language] = await Promise.all([openOrg, openFirstLanguage, ...fetched]);
    return { org, language: language!, files, changes: () => changes };
  };

  return { store, blobs, origins, signIn, marks: () => marks };
}

/** The process ends: every session stops and every connection closes, with whatever was written on the disk. */
function quit(...sessions: { close(): void }[]): void {
  for (const s of sessions) s.close();
  for (const c of disk.connections.splice(0)) if (c.isOpen) c.close();
}

beforeEach(() => {
  disk.dir = mkdtempSync(join(tmpdir(), 'phone-start-'));
  disk.serverFiles.clear();
  said.errors.length = 0;
  said.expected.length = 0;
});

afterEach(() => {
  for (const c of disk.connections.splice(0)) if (c.isOpen) c.close();
  rmSync(disk.dir, { recursive: true, force: true });
});

describe('a phone starts (src/storage/store.ts, openLanguage, useOrg)', () => {
  it('a new phone signs in: every database and table opens at once, and its first language comes up', async () => {
    const server = new FakeServer();
    await teammate(server, 'v1.UnitAdded', unit('Luke 15:1–10', 'a'));
    await teammate(server, 'v1.UnitAdded', unit('Luke 15:11–32', 'b'));
    const guides = ['a map of Galilee', 'a fishing boat', 'a shepherd'].map(guideFile);

    const phone = await launch();
    const { org, language, files } = await phone.signIn(server, guides);
    const session: LanguageSession = language.session;
    await until(() => session.status.pulled && org.status.pulled, 'the first pulls');
    await files.settle();

    expect(said.errors, 'nothing failed to open').toEqual([]);
    expect(said.expected, 'nothing counted as expected').toEqual([]);
    expect(new Set(Object.keys(session.state.units))).toEqual(new Set(['Luke 15:1–10', 'Luke 15:11–32']));
    // The file ledger wrote the guide files down, and the library record knows where they came from.
    const ledger = await phone.store.getFileLedger();
    expect(new Set((await ledger.kept()).keys())).toEqual(new Set(guides.map((g) => g.hash)));
    expect(await phone.origins.libraryFilesKnown(guides.map((g) => g.hash))).toEqual(new Set(guides.map((g) => g.hash)));
    // The marks' table is there and takes a mark.
    const marks = phone.marks();
    expect(marks, 'the language opened with its nearby files').not.toBeNull();
    await marks!.put([{ hash: guides[0]!.hash, format: 'jpg', languageId: LANGUAGE, group: 'backup', copies: 0 }]);
    expect(await marks!.all()).toHaveLength(1);
    // Diagnostics have their own file, and it takes a record.
    const diag = await phone.store.getDiagStore();
    await diag.addDiag({ id: 'r1', kind: 'expected', at: 1 }, 100);
    expect(await diag.diagCount()).toBe(1);
    quit(language, org);
  });

  it('the next launch opens what the first made, with no connection', async () => {
    const server = new FakeServer();
    await teammate(server, 'v1.UnitAdded', unit('Luke 15:1–10', 'a'));
    const guides = ['a map of Galilee', 'a fishing boat'].map(guideFile);

    const first = await launch();
    const one = await first.signIn(server, guides);
    await until(() => one.language.session.status.pulled, 'the first pull');
    await one.files.settle();
    // Where the guide files came from is written down after them, never waited for (`noteLibraryFiles`).
    const hashes = guides.map((g) => g.hash);
    await until(async () => (await first.origins.libraryFilesKnown(hashes)).size === hashes.length, 'the library record');
    const deviceId = await ensureDeviceId(await first.store.getStore(), () => 'a second id');
    quit(one.language, one.org);

    server.offline = true;
    const second = await launch();
    const two = await second.signIn(server, []);
    await two.files.settle();

    expect(said.errors, 'nothing failed to open').toEqual([]);
    expect(said.expected.filter((e) => e.startsWith('files: lost')), 'no file counted as lost').toEqual([]);
    expect(Object.keys(two.language.session.state.units)).toEqual(['Luke 15:1–10']);
    expect(await ensureDeviceId(await second.store.getStore(), () => 'a new id'), 'the same install').toBe(deviceId);
    for (const g of guides) expect(two.files.has(g.hash), 'the guide files are still here').toBe(true);
    expect(new Set((await (await second.store.getFileLedger()).kept()).keys())).toEqual(new Set(guides.map((g) => g.hash)));
    expect(await second.origins.libraryFilesKnown(guides.map((g) => g.hash))).toEqual(new Set(guides.map((g) => g.hash)));
    quit(two.language, two.org);
  });
});
