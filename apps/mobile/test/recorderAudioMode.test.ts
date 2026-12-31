import { vi } from 'vitest';

/**
 * The audio session's mode around a voice-detected start (toggleVad in
 * src/recording/useRecorder.ts). The start sets the session to record before
 * it opens the microphone; leaving the screen during that wait must put the
 * session back to playing only, as a hold-to-record start does (manualDown's
 * finally). React is a small stand-in (one draw, state, refs, and effects
 * whose cleanups are leaving), since the app's tests render no components;
 * the microphone, the session and the stores are faked.
 */

const fake = vi.hoisted(() => {
  let open!: () => void;
  return {
    /** What each mode change asked for: true to record, false to play only. */
    modes: [] as boolean[],
    /** The first mode change waits until the test opens it. */
    first: null as Promise<void> | null,
    open: () => open(),
    gate: () => { fake.first = new Promise<void>((resolve) => { open = resolve; }); },
    effects: [] as (() => unknown)[],
    listening: false,
    held: false
  };
});

vi.mock('react', () => ({
  useState: <T,>(init: T | (() => T)) => [typeof init === 'function' ? (init as () => T)() : init, () => undefined],
  useRef: <T,>(value: T) => ({ current: value }),
  useInsertionEffect: (run: () => void) => run(),
  useCallback: <T,>(fn: T) => fn,
  useEffect: (fn: () => unknown) => { fake.effects.push(fn); }
}));
vi.mock('react-native', () => ({
  Platform: { OS: 'ios' },
  AppState: { addEventListener: () => ({ remove: () => undefined }) }
}));
vi.mock('@langquest-next/core', () => ({ RECORDING_BITRATE: 64000 }));
vi.mock('expo-audio', () => ({
  AudioModule: {
    requestRecordingPermissionsAsync: () => Promise.resolve({ granted: true }),
    getRecordingPermissionsAsync: () => Promise.resolve({ granted: true })
  },
  RecordingPresets: { HIGH_QUALITY: {} },
  useAudioRecorder: () => null
}));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'id' }));
vi.mock('expo-file-system', () => ({ File: class { exists = false; delete() { /* nothing */ } } }));
vi.mock('expo-keep-awake', () => ({ activateKeepAwakeAsync: () => Promise.resolve(), deactivateKeepAwake: () => Promise.resolve() }));
vi.mock('../src/audio/audioSession', () => ({
  holdMicrophone: (on: boolean) => { fake.held = on; },
  stopAudioPlayback: () => undefined,
  setSessionAudioMode: (mode: { allowsRecording: boolean }) => {
    fake.modes.push(mode.allowsRecording);
    return fake.modes.length === 1 && fake.first ? fake.first : Promise.resolve();
  }
}));
vi.mock('../modules/microphone-energy', () => ({
  default: {
    prepareSpeech: () => Promise.resolve(),
    addListener: () => ({ remove: () => undefined }),
    configureVAD: () => Promise.resolve(),
    startEnergyDetection: () => { fake.listening = true; return Promise.resolve(); },
    stopEnergyDetection: () => { fake.listening = false; return Promise.resolve(); },
    enableVAD: () => Promise.resolve(),
    disableVAD: () => Promise.resolve()
  }
}));
vi.mock('../src/audio/audioFormat', () => ({ preferredRecordingType: () => undefined }));
vi.mock('../src/sync/blobs', () => ({ getBlobStore: () => Promise.reject(new Error('not here')) }));
vi.mock('../src/i18n', () => ({ t: (key: string) => key }));
vi.mock('../src/session/useReadOnly', () => ({ useReadOnly: () => false }));
vi.mock('../src/recording/recordingJournal', () => ({
  liveParts: new Set<string>(),
  getRecordingJournal: () => ({ put: () => Promise.resolve(), remove: () => Promise.resolve(), all: () => Promise.resolve([]) })
}));
vi.mock('../src/recording/silenceSetting', () => ({
  silencePartsOn: () => false,
  loadSilenceParts: () => Promise.resolve(false),
  keepSilenceParts: () => undefined
}));
vi.mock('../src/audio/wavCut', () => ({ cutWav: () => Promise.reject(new Error('no cut')), deleteRecorderFile: () => undefined }));
vi.mock('../src/audio/barsOfFile', () => ({ barsOfFile: () => Promise.resolve(null) }));
vi.mock('../src/audio/barsModel', () => ({ barsFromLevels: () => null }));
vi.mock('../src/audio/barsStore', () => ({ rememberBars: () => undefined }));
vi.mock('../src/audio/loudnessOfFile', () => ({ loudnessOfFile: () => Promise.resolve(null) }));
vi.mock('../src/audio/loudnessStore', () => ({ rememberSound: () => undefined }));
vi.mock('../src/diagnostics/report', () => ({ noteExpected: () => undefined }));
vi.mock('../src/mic/heardLevels', () => ({
  cachedHeardLevels: () => null,
  keepHeardLevels: () => undefined,
  loadHeardLevels: () => Promise.resolve(null)
}));
vi.mock('../src/web/webAudio', () => ({ storableRecording: () => Promise.reject(new Error('not a browser')) }));
vi.mock('../src/web/tabBusy', () => ({ holdTab: () => () => undefined }));
vi.mock('../src/recording/recorderState', () => ({
  claimVad: () => undefined,
  MicrophoneRefused: class extends Error {},
  recorderProblem: () => 'the recorder failed',
  vadOwner: null,
  startActivity: () => () => undefined
}));
vi.mock('../src/audio/audioTally', () => ({ countAudio: () => undefined }));

import { useRecorder } from '../src/recording/useRecorder';

/** Lets every wait that is already open run to its end. */
const settle = () => new Promise<void>((resolve) => { setTimeout(resolve, 0); });

/** The screen with the recorder on it: one draw and its effects, and leaving it (their cleanups). */
function open() {
  fake.effects = [];
  const recorder = useRecorder(() => undefined);
  const cleanups = fake.effects.map((effect) => effect());
  const leave = () => { for (const c of cleanups) if (typeof c === 'function') (c as () => void)(); };
  return { recorder, leave };
}

beforeEach(() => {
  fake.modes = [];
  fake.first = null;
  fake.listening = false;
  fake.held = false;
});

describe('the audio mode around a voice-detected start', () => {
  it('records when the screen stays', async () => {
    const { recorder } = open();
    await recorder.toggleVad();
    expect(fake.modes).toEqual([true]);
    expect(fake.listening).toBe(true);
    expect(fake.held).toBe(true);
  });

  it('plays only again when the screen is left while the mode is set to record', async () => {
    fake.gate();
    const { recorder, leave } = open();
    const start = recorder.toggleVad();
    await settle();
    expect(fake.modes).toEqual([true]);
    leave();
    fake.open();
    await start;
    await settle();
    expect(fake.listening).toBe(false);
    expect(fake.modes).toEqual([true, false]);
  });
});
