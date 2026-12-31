// Why: a tap on "Update ready" waits up to 5 seconds for the phone's writes before it restarts the app. A translator who
// pressed record in that time was cut off mid-sentence, and the next launch had nothing of what they said (LAN-729).
// The real update line, recorder, journal and recovery run here; only React, the phone's modules and the restart are stood in.
import { randomUUID } from 'node:crypto';
import { MemoryStore } from '@langquest-next/sync';

const fake = vi.hoisted(() => ({
  /** The React stand-in that the mocked 'react' is, so hooks are drawn by the same one. */
  R: null as unknown as typeof import('./fakeReact'),
  store: null as unknown,
  /** Files on the phone's disk, by uri. */
  files: new Set<string>(),
  blobs: new Set<string>(),
  listeners: new Map<string, Set<(e: never) => void>>(),
  takeUri: '',
  /** One line per restart the app asked for: whether a recording was running then. */
  reloads: [] as { recording: boolean }[],
  isRecording: (() => false) as () => boolean
}));

vi.mock('react', async () => { fake.R = await import('./fakeReact'); return fake.R.fakeReact; });
const jsx = vi.hoisted(() => {
  const el = (type: unknown, props: unknown) => ({ type, props });
  return { jsx: el, jsxs: el, jsxDEV: el, Fragment: 'Fragment' };
});
vi.mock('react/jsx-runtime', () => jsx);
vi.mock('react/jsx-dev-runtime', () => jsx);
vi.mock('react-native', () => ({
  Platform: { OS: 'android' }, AppState: { addEventListener: () => ({ remove: () => {} }) },
  ActivityIndicator: 'ActivityIndicator', Pressable: 'Pressable', View: 'View',
  StyleSheet: { create: <T>(s: T) => s, hairlineWidth: 1 }
}));
// The phone's updater: an update is downloaded and waits for a restart.
vi.mock('expo-updates', () => ({
  isEnabled: true,
  useUpdates: () => ({ isUpdatePending: true }),
  reloadAsync: async () => { fake.reloads.push({ recording: fake.isRecording() }); }
}));
vi.mock('../src/appVersion/updatesHeld', () => ({ lookForUpdate: async () => {} }));
vi.mock('../src/appVersion/useUpdateDownload', () => ({ useUpdateDownload: () => null }));
vi.mock('../src/ui/text', () => ({ Text: 'Text' }));
vi.mock('../src/ui/theme', () => ({ C: {}, radius: {}, space: {}, type: {} }));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: { setItem: async () => {} } }));
vi.mock('../src/shell/nav', () => ({ navRef: { isReady: () => false } }));
vi.mock('expo-crypto', () => ({ randomUUID: () => randomUUID() }));
vi.mock('expo-keep-awake', () => ({ activateKeepAwakeAsync: async () => {}, deactivateKeepAwake: async () => {} }));
vi.mock('expo-audio', () => ({
  AudioModule: { requestRecordingPermissionsAsync: async () => ({ granted: true }), getRecordingPermissionsAsync: async () => ({ granted: true }) },
  RecordingPresets: { HIGH_QUALITY: {} },
  useAudioRecorder: () => null
}));
vi.mock('expo-file-system', () => ({
  Paths: { document: 'file:///doc' },
  File: class {
    readonly uri: string;
    constructor(...parts: string[]) { this.uri = parts.join('/'); }
    get exists() { return fake.files.has(this.uri); }
    delete() { fake.files.delete(this.uri); }
  }
}));
vi.mock('../modules/microphone-energy', () => {
  const ok = async () => {};
  return {
    default: {
      prepareSpeech: ok, configureVAD: ok, enableVAD: ok, disableVAD: ok, startEnergyDetection: ok, stopEnergyDetection: ok,
      startSegment: ok,
      stopSegment: async () => fake.takeUri,
      encodeAac: async (wav: string) => { const m4a = wav.replace(/\.wav$/, '.m4a'); fake.files.add(m4a); return m4a; },
      addListener: (name: string, fn: (e: never) => void) => {
        const set = fake.listeners.get(name) ?? new Set();
        fake.listeners.set(name, set.add(fn));
        return { remove: () => { set.delete(fn); } };
      }
    }
  };
});
vi.mock('../src/audio/audioSession', () => ({ holdMicrophone: () => {}, setSessionAudioMode: async () => {}, stopAudioPlayback: () => {} }));
vi.mock('../src/audio/wavCut', () => ({
  cutWav: async (uri: string, fromMs: number, toMs: number) => {
    if (!fake.files.has(uri)) throw new Error('no such file');
    const part = `${uri}.${fromMs}-${toMs}.wav`;
    fake.files.add(part);
    return part;
  },
  deleteRecorderFile: (uri: string) => { fake.files.delete(uri); }
}));
const blobStore = vi.hoisted(() => ({
  exists: (ref: { hash: string; format: string }) => fake.blobs.has(`${ref.hash}.${ref.format}`),
  storedSize: () => 100,
  ingest: async (uri: string, format: 'wav' | 'm4a', beforeMove: (ref: { hash: string; format: string }, size: number) => Promise<void>) => {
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
vi.mock('../src/diagnostics/report', () => ({ noteExpected: () => {}, reportError: () => 'E1' }));
vi.mock('../src/audio/audioTally', () => ({ countAudio: () => {} }));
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
const ME = '11111111-1111-4111-8111-111111111111';
const CHUNK = 'file:///doc/recording-staging/chunk_1.wav';
const TAKE = 'file:///doc/recording-staging/segment_1.wav';
const settled = () => vi.advanceTimersByTimeAsync(0);

/** The app as it runs: the update line above, the passage's recorder below, one shared "is recording". */
async function app() {
  const { UpdateBanner } = await import('../src/appVersion/UpdateBanner');
  const { useRecorder } = await import('../src/recording/useRecorder');
  const { isRecording } = await import('../src/recording/recorderState');
  const { keepSaves } = await import('../src/storage/savesBeforeRestart');
  fake.isRecording = isRecording;
  const cards: string[] = [];
  const { drawn, findElement } = fake.R;
  const banner = drawn(() => UpdateBanner({}), undefined);
  const recorder = drawn(() => useRecorder(async (card) => { cards.push(card.id); }, target), undefined);
  await settled();
  const tapUpdate = async () => {
    (findElement(banner.result(), 'Pressable')!.props.onPress as () => void)();
    await settled();
  };
  const line = () => ({ says: findElement(banner.result(), 'Text')!.props.children, tappable: !!findElement(banner.result(), 'Pressable') });
  return { rec: () => recorder.result(), cards, tapUpdate, line, keepSaves, isRecording };
}
type App = Awaited<ReturnType<typeof app>>;

function emit(name: string, e: unknown) { for (const fn of fake.listeners.get(name) ?? []) (fn as (e: unknown) => void)(e); }

/** Press record on the passage page (hands-free) and say one part, ended by a pause or still being said. */
async function pressRecordAndSpeak(a: App, pauseHeard: boolean) {
  await a.rec().toggleVad();
  let at = 0;
  const frames = (n: number, energy: number) => { for (let i = 0; i < n; i++) emit('onEnergyResult', { energy, quiet: 0.01, timestamp: at += 50 }); };
  fake.files.add(CHUNK); // The module writes the chunk as it hears.
  frames(5, 0.01);
  emit('onSegmentStart', { headMs: 0 });
  frames(20, 0.5);
  if (pauseHeard) emit('onSegmentComplete', { chunk: CHUNK, fromMs: 250, toMs: 1250 });
  await settled();
}

/** The translator stops and leaves the session: the module closes the part and the chunk. */
async function stopAndLeave(a: App, pauseHeard: boolean) {
  if (!pauseHeard) emit('onSegmentComplete', { chunk: CHUNK, fromMs: 250, toMs: 1250 });
  emit('onChunkComplete', { chunk: CHUNK, uri: CHUNK, duration: 1500 });
  await a.rec().endSession();
  await settled();
}

/** The next launch: a new journal over the same SQLite and files, and the recovery a language runs when it opens. */
async function nextLaunch() {
  vi.resetModules();
  const { RecordingJournal } = await import('../src/recording/recordingJournal');
  const { recoverRecordings } = await import('../src/sync/recoverRecordings');
  const journal = new RecordingJournal();
  const appended: string[] = [];
  const session = {
    hasRecording: () => false, refresh: async () => {}, triggerUpload: () => {},
    client: { append: async (_type: string, payload: { recordingId: string }) => { appended.push(payload.recordingId); } }
  };
  const { cutWav, deleteRecorderFile } = await import('../src/audio/wavCut');
  await recoverRecordings(session as never, blobStore as never, { ...target, actorId: ME }, {
    journal, cut: cutWav, deleteChunk: deleteRecorderFile, reportError: () => {}, noteExpected: () => {}
  });
  return { appended: appended.length, waiting: (await journal.all()).length };
}

/**
 * The same steps for every case. `writes` says when the sync's writes land: before record is pressed, while
 * the person speaks, or not before the 5-second limit. Answers what became of the one thing they said.
 */
async function play(how: { record: 'handsFree' | 'hold'; writes: 'beforeRecord' | 'whileSpeaking' | 'after5s'; pauseHeard?: boolean }) {
  vi.resetModules();
  fake.store = new MemoryStore();
  fake.files.clear(); fake.blobs.clear(); fake.listeners.clear(); fake.reloads.length = 0;
  const pauseHeard = how.pauseHeard ?? false;
  let a = await app();
  let land!: () => void;
  const landed = new Promise<void>((r) => { land = r; });
  a.keepSaves({ saved: () => landed });
  await a.tapUpdate();
  expect(fake.reloads).toEqual([]); // The tap was taken, and the app is waiting for the writes.
  const lines = [a.line()];

  if (how.writes === 'beforeRecord') {
    land();
    await settled();
    expect(fake.reloads).toEqual([{ recording: false }]);
    // The restarted app: new modules over the same store and files.
    vi.resetModules();
    fake.listeners.clear();
    a = await app();
  }
  const before = fake.reloads.length;

  if (how.record === 'handsFree') await pressRecordAndSpeak(a, pauseHeard);
  else { fake.takeUri = TAKE; fake.files.add(TAKE); await a.rec().manualDown(); }
  expect(a.isRecording()).toBe(true);
  lines.push(a.line());
  await vi.advanceTimersByTimeAsync(1000);

  if (how.writes === 'whileSpeaking') { land(); await settled(); }
  if (how.writes === 'after5s') await vi.advanceTimersByTimeAsync(5000);
  const restarts = fake.reloads.slice(before);

  // A restart ends the running app where it stands: nothing of it is called again. Otherwise they stop as usual.
  if (restarts.length === 0) {
    if (how.record === 'handsFree') await stopAndLeave(a, pauseHeard);
    else { await a.rec().manualUp(); await settled(); }
  }
  const reached = a.cards.length;
  if (restarts.length === 0) {
    // The update still waits, and a tap after the recording restarts the app.
    lines.push(a.line());
    land();
    await a.tapUpdate();
    expect(fake.reloads.slice(before)).toEqual([{ recording: false }]);
  }
  const next = await nextLaunch();
  return {
    restartedWhileRecording: restarts.filter((r) => r.recording).length,
    partsKept: reached + next.appended + next.waiting,
    lines
  };
}

const KEPT = { restartedWhileRecording: 0, partsKept: 1 };
const RESTARTING = { says: 'account.update.restarting', tappable: false };
const AFTER_RECORDING = { says: 'account.update.afterRecording', tappable: false };
const READY = { says: 'account.update.ready', tappable: true };

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] }); });
afterEach(() => { vi.useRealTimers(); });

describe('record pressed while the tapped update waits to restart', () => {
  it('the writes land before record is pressed: the app restarts first, and what is said after is kept', async () => {
    expect(await play({ record: 'handsFree', writes: 'beforeRecord' })).toMatchObject(KEPT);
    expect(await play({ record: 'hold', writes: 'beforeRecord' })).toMatchObject(KEPT);
  });

  it.each([
    { record: 'handsFree', writes: 'whileSpeaking' }, { record: 'handsFree', writes: 'after5s' },
    { record: 'hold', writes: 'whileSpeaking' }, { record: 'hold', writes: 'after5s' }
  ] as const)('the wait ends while the translator speaks: no restart, and the part is kept ($record, $writes)', async (how) => {
    expect(await play(how)).toMatchObject(KEPT);
  });

  it('the line says it restarts from the tap, waits for the recording, and is ready again after it', async () => {
    expect((await play({ record: 'hold', writes: 'after5s' })).lines).toEqual([RESTARTING, AFTER_RECORDING, READY]);
  });

  it('a hands-free part already ended by a pause is kept too', async () => {
    expect(await play({ record: 'handsFree', writes: 'whileSpeaking', pauseHeard: true })).toMatchObject(KEPT);
  });
});
