import { randomUUID } from 'node:crypto';
import { MemoryStore } from '@langquest-next/sync';
import type { JournalEntry } from '../src/recording/recordingJournalModel';

/**
 * The recorder's saves, through the hook the recording screens use (src/recording/useRecorder.ts):
 * a take or a session's parts go to the journal, the phone's AAC copy, the blob store and the
 * screen's handler, and a save that fails waits for Retry or for the next launch
 * (src/sync/recoverRecordings.ts). React is a small stand-in, as in nearbyIdentityHook.test.ts,
 * since the app's own tests render no components. The microphone module, the files on disk and
 * the blob store are faked; the journal, its SQLite meta (a MemoryStore), the session's parts and
 * the recovery after a restart are the app's own.
 */

const react = vi.hoisted(() => {
  interface Effect { deps: readonly unknown[] | undefined; cleanup: unknown }
  class Root {
    slots: unknown[] = [];
    at = 0;
    pending: (() => void)[] = [];
    drawing = false;
    again = false;
    constructor(readonly render: () => void) {}
    draw(): void {
      if (this.drawing) { this.again = true; return; }
      this.drawing = true;
      try {
        do {
          this.again = false;
          current = this;
          this.at = 0;
          this.render();
          current = null;
          for (const effect of this.pending.splice(0)) effect();
        } while (this.again);
      } finally {
        this.drawing = false;
      }
    }
    /** The screen goes: every effect is cleaned up. */
    close(): void {
      for (const s of this.slots) {
        const cleanup = (s as Effect | null | undefined)?.cleanup;
        if (typeof cleanup === 'function') (cleanup as () => void)();
      }
    }
  }
  let current: Root | null = null;
  const slot = (): [Root, number] => { const r = current!; return [r, r.at++]; };
  const same = (a: readonly unknown[] | undefined, b: readonly unknown[] | undefined) =>
    !!a && !!b && a.length === b.length && a.every((d, i) => Object.is(d, b[i]));
  function useState<T>(init: T | (() => T)): [T, (v: T | ((before: T) => T)) => void] {
    const [r, k] = slot();
    if (!(k in r.slots)) r.slots[k] = typeof init === 'function' ? (init as () => T)() : init;
    const set = (v: T | ((before: T) => T)) => {
      const next = typeof v === 'function' ? (v as (before: T) => T)(r.slots[k] as T) : v;
      if (Object.is(next, r.slots[k])) return;
      r.slots[k] = next;
      r.draw();
    };
    return [r.slots[k] as T, set];
  }
  function useRef<T>(value: T): { current: T } {
    const [r, k] = slot();
    if (!(k in r.slots)) r.slots[k] = { current: value };
    return r.slots[k] as { current: T };
  }
  function useEffect(fn: () => unknown, deps?: readonly unknown[]): void {
    const [r, k] = slot();
    const before = r.slots[k] as Effect | undefined;
    if (before && same(before.deps, deps)) return;
    r.pending.push(() => {
      if (typeof before?.cleanup === 'function') (before.cleanup as () => void)();
      r.slots[k] = { deps, cleanup: fn() } satisfies Effect;
    });
  }
  function useMemo<T>(make: () => T, deps: readonly unknown[]): T {
    const [r, k] = slot();
    const before = r.slots[k] as { deps: readonly unknown[]; value: T } | undefined;
    if (before && same(before.deps, deps)) return before.value;
    const value = make();
    r.slots[k] = { deps, value };
    return value;
  }
  return { Root, useState, useRef, useEffect, useMemo, useCallback: <T>(fn: T, deps: readonly unknown[]) => useMemo(() => fn, deps) };
});

const fake = vi.hoisted(() => ({
  store: null as unknown,
  /** Files on the phone's disk, by uri. */
  files: new Set<string>(),
  /** Recordings in the blob store, by `hash.format`. */
  blobs: new Set<string>(),
  ingests: 0,
  /** What the next ingests throw, one each; empty: they work. */
  ingestErrors: [] as Error[],
  /** What the next AAC encodings throw, one each; empty: they work. */
  encodeErrors: [] as Error[],
  /** A cut of a part that starts at one of these (ms) throws. */
  cutFails: new Set<number>(),
  chunksDeleted: [] as string[],
  counts: new Map<string, number>(),
  listeners: new Map<string, (e: never) => void>(),
  takeUri: '',
  /** What the module does as the detector stops: it marks the part being said and finishes the chunk. */
  onStop: null as (() => void) | null,
  noted: [] as string[],
  /** What drafts/useDraft.ts keeps on the phone, and whether writing it fails. */
  drafts: new Map<string, string>(),
  draftsFull: false,
  /** The phone's free space, and the file whose room the journal can still use when there is none (recordingJournal.ts). */
  freeBytes: Infinity,
  spareBytes: 0,
  /** No room for the list, not even that of the spare file. */
  listFull: false
}));
const SPARE = 'file:///doc/recording-journal.spare';

vi.mock('react', () => ({ useState: react.useState, useRef: react.useRef, useEffect: react.useEffect, useInsertionEffect: react.useEffect, useMemo: react.useMemo, useCallback: react.useCallback }));
vi.mock('react-native', () => ({ Platform: { OS: 'android' }, AppState: { addEventListener: () => ({ remove: () => {} }) } }));
vi.mock('expo-crypto', () => ({ randomUUID: () => randomUUID() }));
vi.mock('expo-keep-awake', () => ({ activateKeepAwakeAsync: async () => {}, deactivateKeepAwake: async () => {} }));
vi.mock('expo-audio', () => ({
  AudioModule: { requestRecordingPermissionsAsync: async () => ({ granted: true }), getRecordingPermissionsAsync: async () => ({ granted: true }) },
  RecordingPresets: { HIGH_QUALITY: {} },
  useAudioRecorder: () => null
}));
vi.mock('expo-file-system', () => ({
  Paths: { document: 'file:///doc', get availableDiskSpace() { return fake.freeBytes; } },
  File: class {
    readonly uri: string;
    constructor(...parts: string[]) { this.uri = parts.join('/'); }
    get exists() { return fake.files.has(this.uri); }
    writeSync(bytes: Uint8Array) { fake.files.add(this.uri); fake.spareBytes = bytes.length; }
    delete() { fake.files.delete(this.uri); }
  }
}));
vi.mock('../modules/microphone-energy', () => {
  const ok = async () => {};
  return {
    default: {
      prepareSpeech: ok, configureVAD: ok, enableVAD: ok, disableVAD: async () => { const stop = fake.onStop; fake.onStop = null; stop?.(); }, startEnergyDetection: ok, stopEnergyDetection: ok,
      startSegment: ok,
      stopSegment: async () => fake.takeUri,
      // The phone's AAC copy: a new file beside the WAV.
      encodeAac: async (wav: string) => {
        const e = fake.encodeErrors.shift();
        if (e) throw e;
        const m4a = wav.replace(/\.wav$/, '.m4a');
        fake.files.add(m4a);
        return m4a;
      },
      addListener: (name: string, fn: (e: never) => void) => { fake.listeners.set(name, fn); return { remove: () => {} }; }
    }
  };
});
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => fake.drafts.get(key) ?? null,
    setItem: async (key: string, value: string) => { if (fake.draftsFull) throw new Error('database or disk is full'); fake.drafts.set(key, value); },
    removeItem: async (key: string) => { fake.drafts.delete(key); }
  }
}));
vi.mock('../src/audio/audioSession', () => ({ holdMicrophone: () => {}, setSessionAudioMode: async () => {}, stopAudioPlayback: () => {} }));
vi.mock('../src/audio/wavCut', () => ({
  cutWav: async (uri: string, fromMs: number, toMs: number) => {
    if (fake.cutFails.has(fromMs)) throw new Error('Could not create the part\'s file');
    if (!fake.files.has(uri)) throw new Error('no such file');
    const part = `${uri}.${fromMs}-${toMs}.wav`;
    fake.files.add(part);
    return part;
  },
  deleteRecorderFile: (uri: string) => { fake.files.delete(uri); fake.chunksDeleted.push(uri); }
}));
// The blob store moves a file in under its hash, writing the hash down first (blobs.ts).
const blobStore = vi.hoisted(() => ({
  exists: (ref: { hash: string; format: string }) => fake.blobs.has(`${ref.hash}.${ref.format}`),
  storedSize: () => 100,
  ingest: async (uri: string, format: 'wav' | 'm4a', beforeMove: (ref: { hash: string; format: string }, size: number) => Promise<void>) => {
    fake.ingests++;
    const e = fake.ingestErrors.shift();
    if (e) throw e;
    if (!fake.files.has(uri)) throw new Error('no such file');
    const ref = { hash: `h-${uri.split('/').pop()!}`, format };
    await beforeMove(ref, 100);
    fake.files.delete(uri);
    fake.blobs.add(`${ref.hash}.${format}`);
    return { ref, size: 100 };
  }
}));
vi.mock('../src/sync/blobs', () => ({ getBlobStore: async () => blobStore }));
vi.mock('../src/storage/store', () => ({ getStore: async () => fake.store }));
vi.mock('../src/diagnostics/diagnostics', () => ({ registerDeviceProbe: () => {}, diagnostics: {} }));
vi.mock('../src/diagnostics/report', () => ({
  noteExpected: (where: string) => { fake.noted.push(where); },
  reportError: () => 'E1'
}));
vi.mock('../src/audio/audioTally', () => ({
  countAudio: (_language: unknown, counter: string, by = 1) => { fake.counts.set(counter, (fake.counts.get(counter) ?? 0) + by); }
}));
vi.mock('../src/i18n', () => ({ t: (key: string) => key }));
vi.mock('../src/i18n/coreText', () => ({ commandErrorText: () => 'refused' }));
vi.mock('../src/session/useReadOnly', () => ({ useReadOnly: () => false }));
vi.mock('../src/recording/silenceSetting', () => ({ silencePartsOn: () => false, loadSilenceParts: async () => false, keepSilenceParts: () => {} }));
vi.mock('../src/audio/barsOfFile', () => ({ barsOfFile: async () => [1, 2, 3] }));
vi.mock('../src/audio/barsStore', () => ({ rememberBars: () => {} }));
vi.mock('../src/audio/loudnessOfFile', () => ({ loudnessOfFile: async () => null }));
vi.mock('../src/audio/loudnessStore', () => ({ rememberSound: () => {} }));
vi.mock('../src/mic/heardLevels', () => ({ cachedHeardLevels: () => null, keepHeardLevels: () => {}, loadHeardLevels: async () => null }));
vi.mock('../src/web/webAudio', () => ({ storableRecording: async () => { throw new Error('web only'); } }));
vi.mock('../src/web/tabBusy', () => ({ holdTab: () => () => {} }));

const target = { orgId: 'org', languageId: 'lang', unitId: 'passage' };
/** Part 3 of a back translation: its audio is no passage's take, and waits in a draft on this phone (decision 30). */
const place = { key: 'bt-draft:v1:lang:me:passage:bt', takeId: 'version-1', atMs: 8000 };
const ME = '11111111-1111-4111-8111-111111111111';
const FULL = () => new Error('ENOSPC: no space left on device');
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

/** The phone is full: its database takes nothing more, but for the room that the journal's spare file gives back. */
function fillPhone() {
  fake.freeBytes = 0;
  const store = fake.store as MemoryStore;
  const write = store.setMeta.bind(store);
  store.setMeta = async (key, value) => {
    if (fake.listFull || (fake.freeBytes === 0 && fake.files.has(SPARE))) throw new Error('database or disk is full');
    await write(key, value);
  };
}

type Recorder = ReturnType<typeof import('../src/recording/useRecorder').useRecorder>;

/** A recording screen with the recorder for one passage, or for a draft (`at`); `cards` are what its handler was given. */
async function screen(handler?: (card: { id: string }) => Promise<void>, at?: typeof place) {
  const { useRecorder } = await import('../src/recording/useRecorder');
  const cards: { id: string; ref: { hash: string; format: string }; place?: typeof place }[] = [];
  const onCard = async (card: (typeof cards)[number]) => { await handler?.(card); cards.push(card); };
  let shown: Recorder | null = null;
  const root = new react.Root(() => { shown = at ? useRecorder(onCard, undefined, target, at) : useRecorder(onCard, target); });
  root.draw();
  await settled();
  const now = () => shown!;
  return { now, cards, close: () => root.close() };
}

/** Hold record, say something for a second, let go: the module's take is a WAV on disk. */
async function holdToRecord(now: () => Recorder, uri: string) {
  fake.takeUri = uri;
  fake.files.add(uri);
  await now().manualDown();
  vi.setSystemTime(Date.now() + 1000);
  await now().manualUp();
}

function emit(name: string, e: unknown) { (fake.listeners.get(name) as (e: unknown) => void)(e); }

/** Hands-free: two parts said into one chunk, then the chunk's file is written. */
async function sayTwoParts(now: () => Recorder, chunk: string) {
  await now().toggleVad();
  let at = 0;
  const frames = (n: number, energy: number) => { for (let i = 0; i < n; i++) emit('onEnergyResult', { energy, quiet: 0.01, timestamp: at += 50 }); };
  frames(5, 0.01);
  emit('onSegmentStart', { headMs: 0 });
  frames(20, 0.5);
  emit('onSegmentComplete', { chunk, fromMs: 250, toMs: 1250 });
  frames(5, 0.01);
  emit('onSegmentStart', { headMs: 0 });
  frames(20, 0.5);
  emit('onSegmentComplete', { chunk, fromMs: 1500, toMs: 2500 });
  frames(5, 0.01);
  fake.files.add(chunk);
  emit('onChunkComplete', { chunk, uri: chunk, duration: 2750 });
  await settled();
}

/** The app opened again: a new journal over the same SQLite, and the recovery a language runs when it opens. */
async function restart() {
  vi.resetModules();
  const { RecordingJournal } = await import('../src/recording/recordingJournal');
  const { recoverRecordings } = await import('../src/sync/recoverRecordings');
  const journal = new RecordingJournal();
  const appended: { recordingId: string; cards: { hash: string; format: string }[] }[] = [];
  const session = {
    hasRecording: () => false,
    refresh: async () => {},
    triggerUpload: () => {},
    client: { append: async (_type: string, payload: never) => { appended.push(payload); } }
  };
  const { cutWav, deleteRecorderFile } = await import('../src/audio/wavCut');
  const recovered = await recoverRecordings(session as never, blobStore as never, { ...target, actorId: ME }, {
    journal, cut: cutWav, deleteChunk: deleteRecorderFile, reportError: () => {}, noteExpected: () => {}
  });
  return { recovered, appended, waiting: await journal.all() };
}

const journalNow = async (): Promise<readonly JournalEntry[]> =>
  (await import('../src/recording/recordingJournal')).getRecordingJournal().all();

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ['Date'] });
  fake.store = new MemoryStore();
  fake.files.clear();
  fake.blobs.clear();
  fake.ingests = 0;
  fake.ingestErrors.length = 0;
  fake.encodeErrors.length = 0;
  fake.cutFails.clear();
  fake.chunksDeleted.length = 0;
  fake.counts.clear();
  fake.listeners.clear();
  fake.noted.length = 0;
  fake.onStop = null;
  fake.drafts.clear();
  fake.draftsFull = false;
  fake.freeBytes = Infinity;
  fake.listFull = false;
});

afterEach(() => { vi.useRealTimers(); });

describe('a take whose save fails on a full phone', () => {
  it('is kept, said once however often Retry fails, and saved once by Retry', async () => {
    const { now, cards } = await screen();
    fake.ingestErrors.push(FULL());
    await holdToRecord(now, 'file:///rec/take.wav');

    expect(cards).toEqual([]);
    expect(now().failureCount).toBe(1);
    const said = now().error;
    expect(said).not.toBe('');
    expect(fake.counts.get('saveFail')).toBe(1);
    // The AAC copy is what waits; the WAV it came from is gone, and the journal names the copy.
    expect(fake.files.has('file:///rec/take.m4a')).toBe(true);
    expect(fake.files.has('file:///rec/take.wav')).toBe(false);
    expect(await journalNow()).toMatchObject([{ uri: 'file:///rec/take.m4a', format: 'm4a', stage: 'recorded', target }]);

    // Retry on a phone still full: the same words, one take still waiting, not counted again.
    fake.ingestErrors.push(FULL());
    await now().retryFailed();
    expect(now().failureCount).toBe(1);
    expect(now().error).toBe(said);
    expect(fake.counts.get('saveFail')).toBe(1);
    expect(cards).toEqual([]);

    // Room again: Retry saves the take, once, and nothing waits.
    await now().retryFailed();
    expect(cards).toHaveLength(1);
    expect(cards[0]!.ref).toEqual({ hash: 'h-take.m4a', format: 'm4a' });
    expect(now().failureCount).toBe(0);
    expect(now().error).toBe('');
    expect(fake.counts.get('takes')).toBe(1);
    expect(await journalNow()).toEqual([]);
  });

  it('is saved once by the next launch when Retry is never tapped', async () => {
    const { now, cards } = await screen();
    fake.ingestErrors.push(FULL());
    await holdToRecord(now, 'file:///rec/take.wav');
    expect(now().failureCount).toBe(1);
    const id = (await journalNow())[0]!.id;

    const after = await restart();
    expect(after.recovered).toBe(true);
    expect(after.appended).toHaveLength(1);
    expect(after.appended[0]!.cards).toEqual([expect.objectContaining({ hash: 'h-take.m4a', format: 'm4a', durationMs: 1000 })]);
    expect(after.appended[0]!.recordingId).toContain(id);
    expect(after.waiting).toEqual([]);
    expect(cards).toEqual([]);
  });
});

describe('a take whose screen could not take it', () => {
  it('is stored once: Retry hands the same recording to the screen again', async () => {
    let refuse = true;
    const { now, cards } = await screen(async () => { if (refuse) throw new Error('the passage is busy'); });
    await holdToRecord(now, 'file:///rec/take.wav');
    expect(now().failureCount).toBe(1);
    expect(await journalNow()).toMatchObject([{ stage: 'ingested', hash: 'h-take.m4a' }]);

    refuse = false;
    await now().retryFailed();
    expect(cards).toHaveLength(1);
    expect(fake.ingests).toBe(1);
    expect(await journalNow()).toEqual([]);
  });
});

describe('a take the phone cannot make an AAC copy of', () => {
  it('is saved as its WAV, and the WAV is counted as kept', async () => {
    const { now, cards } = await screen();
    fake.encodeErrors.push(new Error('ENCODE_ERROR: AAC encoding failed'));
    await holdToRecord(now, 'file:///rec/take.wav');

    expect(now().failureCount).toBe(0);
    expect(now().error).toBe('');
    expect(cards).toHaveLength(1);
    expect(cards[0]!.ref).toEqual({ hash: 'h-take.wav', format: 'wav' });
    expect(fake.counts.get('encodeFail')).toBe(1);
    expect(fake.counts.get('wavKept')).toBe(1);
    expect(await journalNow()).toEqual([]);
  });
});

describe('leaving a session with a part that cannot be cut', () => {
  it('saves the parts it cut, keeps the chunk and the other part, and the next launch saves that part', async () => {
    const { now, cards } = await screen();
    await sayTwoParts(now, 'file:///rec/chunk-1.wav');
    expect(now().sessionKept).toBe(2);
    fake.cutFails.add(1500);
    await now().endSession();

    expect(cards).toHaveLength(1);
    expect(now().error).not.toBe('');
    expect(fake.counts.get('saveFail')).toBe(1);
    // The chunk stays on disk, and the journal still names the part in it, where its box stood.
    expect(fake.chunksDeleted).toEqual([]);
    expect(fake.files.has('file:///rec/chunk-1.wav')).toBe(true);
    expect(await journalNow()).toMatchObject([{ uri: 'file:///rec/chunk-1.wav', stage: 'recorded', range: { fromMs: 1500, toMs: 2500 } }]);

    fake.cutFails.clear();
    const after = await restart();
    expect(after.appended).toHaveLength(1);
    // The next launch cuts it as its box stood and saves the cut as it is, a WAV (recoverRecordings.ts makes no AAC copy).
    expect(after.appended[0]!.cards).toEqual([expect.objectContaining({ hash: 'h-chunk-1.wav.1500-2500.wav', format: 'wav', durationMs: 1000 })]);
    expect(after.waiting).toEqual([]);
    // Every part of the chunk is saved now: the chunk goes.
    expect(fake.chunksDeleted).toEqual(['file:///rec/chunk-1.wav']);
  });

  it('with every part cut, saves both and deletes the chunk at once', async () => {
    const { now, cards } = await screen();
    await sayTwoParts(now, 'file:///rec/chunk-1.wav');
    await now().endSession();

    expect(cards).toHaveLength(2);
    expect(now().error).toBe('');
    expect(fake.chunksDeleted).toEqual(['file:///rec/chunk-1.wav']);
    expect(await journalNow()).toEqual([]);
  });
});

describe('a phone that fills while a session is recorded', () => {
  const chunk = 'file:///rec/chunk-1.wav';
  const full = { message: 'Could not save recording (chunk-1.wav): write failed: ENOSPC (No space left on device)' };

  /** One part said, a second begun, and the phone full: the chunk's file holds `ms`, however much was heard after. */
  async function fillsWhileSpeaking(now: () => Recorder, ms: number) {
    await now().toggleVad();
    let at = 0;
    const frames = (n: number, energy: number) => { for (let i = 0; i < n; i++) emit('onEnergyResult', { energy, quiet: 0.01, timestamp: at += 50 }); };
    frames(5, 0.01);
    emit('onSegmentStart', { headMs: 0 });
    frames(20, 0.5);
    emit('onSegmentComplete', { chunk, fromMs: 250, toMs: 1250 });
    frames(5, 0.01);
    emit('onSegmentStart', { headMs: 0 });
    frames(20, 0.5);
    await settled();
    fake.files.add(chunk);
    fake.onStop = () => {
      emit('onSegmentComplete', { chunk, fromMs: 1500, toMs: 2500 });
      emit('onChunkComplete', { chunk, uri: chunk, duration: ms });
    };
    emit('onError', full);
    await vi.waitFor(() => { expect(now().vadOn).toBe(false); });
    await settled();
  }

  it('stops at once, says so, and keeps the part before and the start of the part being said', async () => {
    const { now, cards } = await screen();
    await fillsWhileSpeaking(now, 2000);
    expect(now().error).toBe('offline.group.noRoom');
    expect(fake.counts.get('saveFail')).toBe(1);
    expect(now().sessionOpen).toBe(true);
    expect(now().sessionKept).toBe(2);
    // The app closed here finds both in the chunk, the second only as far as the file goes.
    expect(await journalNow()).toMatchObject([{ uri: chunk, range: { fromMs: 250, toMs: 1250 } }, { uri: chunk, range: { fromMs: 1500, toMs: 2000 }, durationMs: 500 }]);

    await now().endSession();
    expect(cards).toMatchObject([{ durationMs: 1000 }, { durationMs: 500 }]);
    expect(await journalNow()).toEqual([]);
    expect(fake.chunksDeleted).toEqual([chunk]);
  });

  it('writes down the part being said though the phone has no room for the list, and the next launch saves both', async () => {
    const { now, cards } = await screen();
    await now().toggleVad();
    await now().discardSession();
    await journalNow();
    expect(fake.files.has(SPARE)).toBe(true);
    expect(fake.spareBytes).toBe(1024 * 1024);

    fillPhone();
    await fillsWhileSpeaking(now, 2000);
    expect(fake.files.has(SPARE)).toBe(false);
    expect(await journalNow()).toMatchObject([{ range: { fromMs: 250, toMs: 1250 } }, { range: { fromMs: 1500, toMs: 2000 } }]);
    fake.cutFails.add(250).add(1500);
    await now().endSession();
    expect(cards).toEqual([]);

    fake.cutFails.clear();
    fake.freeBytes = Infinity;
    const after = await restart();
    expect(after.appended.flatMap((a) => a.cards)).toMatchObject([{ durationMs: 1000 }, { durationMs: 500 }]);
    expect(after.waiting).toEqual([]);
    // Room again: the file is back for the next time.
    expect(fake.files.has(SPARE)).toBe(true);
  });

  it('leaves no cut copy behind when the list cannot say where it is, and cuts the part at the next launch', async () => {
    const { now, cards } = await screen();
    await fillsWhileSpeaking(now, 2000);
    fillPhone();
    fake.files.delete(SPARE);
    fake.listFull = true;
    await now().endSession();
    expect(cards).toEqual([]);
    expect([...fake.files]).toEqual([chunk]);

    fake.listFull = false;
    fake.freeBytes = Infinity;
    const after = await restart();
    expect(after.appended.flatMap((a) => a.cards)).toMatchObject([{ durationMs: 1000 }, { durationMs: 500 }]);
  });

  it('makes no spare file on a phone that is nearly full', async () => {
    fake.freeBytes = 10 * 1024 * 1024;
    await journalNow();
    expect(fake.files.has(SPARE)).toBe(false);
  });

  it('keeps no empty part for what was said after the file ended', async () => {
    const { now, cards } = await screen();
    await fillsWhileSpeaking(now, 1400);
    expect(now().sessionKept).toBe(1);
    expect(await journalNow()).toMatchObject([{ range: { fromMs: 250, toMs: 1250 } }]);
    await now().endSession();
    expect(cards).toMatchObject([{ durationMs: 1000 }]);
    expect(await journalNow()).toEqual([]);
  });

  it('stops a take held down too, and keeps what it holds', async () => {
    const { now, cards } = await screen();
    fake.takeUri = 'file:///rec/take.wav';
    fake.files.add(fake.takeUri);
    await now().manualDown();
    vi.setSystemTime(Date.now() + 1000);
    emit('onError', full);
    await vi.waitFor(() => { expect(cards).toHaveLength(1); });
    expect(now().manualOn).toBe(false);
    expect(now().error).toBe('offline.group.noRoom');
  });

  it('still full when the session is left, saves the parts at the next launch', async () => {
    const { now, cards } = await screen();
    await fillsWhileSpeaking(now, 2000);
    fake.cutFails.add(250).add(1500);
    await now().endSession();
    expect(cards).toEqual([]);
    expect(fake.files.has(chunk)).toBe(true);

    fake.cutFails.clear();
    const after = await restart();
    expect(after.appended.flatMap((a) => a.cards)).toMatchObject([{ durationMs: 1000 }, { durationMs: 500 }]);
    expect(after.waiting).toEqual([]);
    expect(fake.chunksDeleted).toEqual([chunk]);
  });
});

describe('a back translation part whose save fails on a full phone', () => {
  /** The draft's screen opened again, as useBackTranslation does once its draft is read. */
  async function openAgain(at = place) {
    const s = await screen(undefined, at);
    await s.now().takeWaiting(at.key);
    await vi.waitFor(() => { expect(s.now().busy).toBe(false); });
    return s;
  }

  it('is back in its part when the draft opens after the app closed, and nowhere else', async () => {
    const { now, cards } = await screen(undefined, place);
    fake.ingestErrors.push(FULL());
    await holdToRecord(now, 'file:///rec/take.wav');
    expect(now().failureCount).toBe(1);
    expect(cards).toEqual([]);

    // The next launch puts nothing on the record for it: it is the draft's.
    const after = await restart();
    expect(after.appended).toEqual([]);
    expect(after.waiting).toMatchObject([{ uri: 'file:///rec/take.m4a', place }]);
    expect((await openAgain({ ...place, key: 'bt-draft:v1:lang:someone-else:passage:bt' })).cards).toEqual([]);

    const back = await openAgain();
    expect(back.cards).toMatchObject([{ ref: { hash: 'h-take.m4a', format: 'm4a' }, durationMs: 1000, place }]);
    expect(await journalNow()).toEqual([]);
    expect((await openAgain()).cards).toEqual([]);
  });

  it('still full, is said and kept for Retry, and goes to the part it was said for', async () => {
    const first = await screen(undefined, place);
    fake.ingestErrors.push(FULL());
    await holdToRecord(first.now, 'file:///rec/take.wav');
    await restart();

    fake.ingestErrors.push(FULL());
    // The screen is on part 1 now.
    const back = await openAgain({ ...place, atMs: 0 });
    expect(back.now().failureCount).toBe(1);
    expect(back.now().error).not.toBe('');
    await back.now().retryFailed();
    expect(back.cards).toMatchObject([{ place }]);
    expect(await journalNow()).toEqual([]);
  });

  it('is taken back when the screen was only left, but not while a screen still offers Retry', async () => {
    const first = await screen(undefined, place);
    fake.ingestErrors.push(FULL());
    await holdToRecord(first.now, 'file:///rec/take.wav');
    expect((await openAgain()).cards).toEqual([]);
    first.close();
    expect((await openAgain()).cards).toHaveLength(1);
  });

  it('that could not be cut from its session is cut and back at the next launch, and the chunk goes', async () => {
    const { now, cards } = await screen(undefined, place);
    await sayTwoParts(now, 'file:///rec/chunk-1.wav');
    fake.cutFails.add(1500);
    await now().endSession();
    expect(cards).toHaveLength(1);
    expect(fake.chunksDeleted).toEqual([]);

    fake.cutFails.clear();
    await restart();
    const back = await openAgain();
    expect(back.cards).toMatchObject([{ durationMs: 1000, place }]);
    expect(await journalNow()).toEqual([]);
    expect(fake.chunksDeleted).toEqual(['file:///rec/chunk-1.wav']);
  });

  it('whose sound is gone stays in the journal and says nothing', async () => {
    const { now } = await screen(undefined, place);
    fake.ingestErrors.push(FULL());
    await holdToRecord(now, 'file:///rec/take.wav');
    await restart();
    fake.files.clear();
    const back = await openAgain();
    expect(back.cards).toEqual([]);
    expect(back.now().error).toBe('');
    expect(fake.noted).toContain('recording recovery entry');
    expect(await journalNow()).toHaveLength(1);
  });
});

describe('a voice note whose save fails on a full phone', () => {
  const KEY = 'draft:v1:note:me:lang:passage:verse:1';

  /** A form with a voice note in a draft on this phone, as the notes on a passage are (reviewing/review.tsx). */
  async function form(key = KEY, about?: string) {
    const { useDraft } = await import('../src/drafts/useDraft');
    const { EMPTY_NOTE, isNoteDraft } = await import('../src/drafts/draftModel');
    const { noteIn } = await import('../src/recording/notePlace');
    const { useNoteRecorder } = await import('../src/recording/useNoteRecorder');
    let shown: { rec: Recorder; hash: string | null; put: (hash: string | null) => void; clear: () => Promise<void> } | null = null;
    const root = new react.Root(() => {
      const draft = useDraft(key, EMPTY_NOTE, isNoteDraft);
      const put = (hash: string | null) => draft.set((d) => ({ ...d, hash }));
      const rec = useNoteRecorder((card) => put(card.ref.hash), target, { ...noteIn(draft), ...(about ? { takeId: about } : {}) }, !draft.value.hash);
      shown = { rec: rec as Recorder, hash: draft.value.hash, put, clear: draft.clear };
    });
    root.draw();
    const now = () => shown!;
    const quiet = async () => { await settled(); await settled(); await vi.waitFor(() => { expect(now().rec.busy).toBe(false); }); await settled(); };
    await quiet();
    return { now, rec: () => now().rec, quiet, close: () => root.close() };
  }

  /** The app closed, and the same form opened at the next launch. */
  async function nextLaunch(key = KEY, about?: string) {
    const after = await restart();
    expect(after.appended).toEqual([]);
    return form(key, about);
  }

  it('offers Retry, and Retry keeps it', async () => {
    const { now, rec, quiet } = await form();
    fake.ingestErrors.push(FULL());
    await holdToRecord(rec, 'file:///rec/said.wav');
    expect(rec().failureCount).toBe(1);
    expect(now().hash).toBeNull();
    await rec().retryFailed();
    await quiet();
    expect(now().hash).toBe('h-said.m4a');
    expect(rec().failureCount).toBe(0);
    expect(await journalNow()).toEqual([]);
  });

  it('is back in its own draft when the form opens after the app closed, once', async () => {
    const first = await form();
    fake.ingestErrors.push(FULL());
    await holdToRecord(first.rec, 'file:///rec/said.wav');

    expect((await nextLaunch('draft:v1:note:someone-else:lang:passage:verse:1')).now().hash).toBeNull();
    expect((await form('draft:v1:note:me:lang:passage:verse:12')).now().hash).toBeNull();
    const back = await form();
    expect(back.now().hash).toBe('h-said.m4a');
    expect(await journalNow()).toEqual([]);
    // Taken off, it stays off.
    back.now().put(null);
    await back.quiet();
    expect(back.now().hash).toBeNull();
  });

  it('is back after the app closed on a phone with no room even for the list', async () => {
    const first = await form();
    fillPhone();
    fake.ingestErrors.push(FULL());
    await holdToRecord(first.rec, 'file:///rec/said.wav');
    expect(await journalNow()).toMatchObject([{ stage: 'recorded', place: { key: `${KEY}#note` } }]);

    fake.freeBytes = Infinity;
    expect((await nextLaunch()).now().hash).toBe('h-said.m4a');
    expect(await journalNow()).toEqual([]);
  });

  it('is on the phone before the journal lets it go: closing the app at once loses nothing', async () => {
    const { rec } = await form();
    await holdToRecord(rec, 'file:///rec/said.wav');
    expect(await journalNow()).toEqual([]);
    expect(fake.drafts.get(KEY)).toContain('h-said.m4a');
  });

  it('comes back when its draft could not be written, and only at the next launch', async () => {
    const { now, rec, quiet } = await form();
    fake.draftsFull = true;
    await holdToRecord(rec, 'file:///rec/said.wav');
    await quiet();
    // The form has it, and says nothing failed but its draft's mark; saying it again is not undone by the first one.
    expect(now().hash).toBe('h-said.m4a');
    now().put(null);
    await quiet();
    expect(now().hash).toBeNull();
    fake.draftsFull = false;
    fake.drafts.clear();
    expect((await nextLaunch()).now().hash).toBe('h-said.m4a');
  });

  it('is not kept beside one said again after it', async () => {
    const { now, rec, quiet } = await form();
    fake.ingestErrors.push(FULL());
    await holdToRecord(rec, 'file:///rec/first.wav');
    await holdToRecord(rec, 'file:///rec/second.wav');
    await quiet();
    expect(now().hash).toBe('h-second.m4a');
    expect(rec().failureCount).toBe(0);
    expect(await journalNow()).toEqual([]);
    expect([...fake.files]).toEqual([SPARE]);
  });

  it('goes with the draft when the form is finished without it', async () => {
    const { now, rec } = await form();
    fake.ingestErrors.push(FULL());
    await holdToRecord(rec, 'file:///rec/said.wav');
    await now().clear();
    expect(await journalNow()).toEqual([]);
    expect((await nextLaunch()).now().hash).toBeNull();
  });

  it('about one version does not come back in the review of the next one', async () => {
    const first = await form(KEY, 'version-1');
    fake.ingestErrors.push(FULL());
    await holdToRecord(first.rec, 'file:///rec/said.wav');
    expect((await nextLaunch(KEY, 'version-2')).now().hash).toBeNull();
    expect((await form(KEY, 'version-1')).now().hash).toBe('h-said.m4a');
  });
});
