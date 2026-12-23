import { vi } from 'vitest';

/**
 * The player of one stopped box on the recording waveform (useBoxPlayer in
 * src/recording/useLiveParts.ts). A tap cuts the part, readies it and sets
 * the audio mode, each a wait; a stop, a second tap or leaving during any of
 * them must keep the part from playing, and the cut copy must go. React is a
 * small stand-in (one draw, state and refs), since the app's tests render no
 * components; the audio modules are faked.
 */

const fake = vi.hoisted(() => {
  const gate = () => {
    let open!: (v: string) => void;
    let fail!: (e: Error) => void;
    const p = new Promise<string>((resolve, reject) => { open = resolve; fail = reject; });
    return { p, open, fail };
  };
  return {
    gate,
    cut: gate(),
    ready: gate(),
    mode: gate(),
    deleted: [] as string[],
    made: [] as string[],
    played: 0,
    /** The player cannot be made (a native failure). */
    noPlayer: false
  };
});

vi.mock('react', () => ({
  useState: <T,>(init: T) => [init, () => undefined],
  useRef: <T,>(value: T) => ({ current: value }),
  useInsertionEffect: (run: () => void) => run(),
  useEffect: () => undefined
}));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' }, PanResponder: { create: () => ({}) } }));
vi.mock('../src/audio/audioSession', () => ({
  registerPlayback: () => () => undefined,
  stopAudioPlayback: () => undefined,
  setSessionAudioMode: () => fake.mode.p.then(() => undefined)
}));
vi.mock('../src/audio/wavCut', () => ({
  cutWav: () => fake.cut.p,
  deleteRecorderFile: (uri: string) => { fake.deleted.push(uri); }
}));
vi.mock('../src/audio/levelStore', () => ({ READY_MS: 500, playable: () => fake.ready.p }));
vi.mock('../src/audio/recordingPlayer', () => ({
  unlockRecordingPlayer: () => undefined,
  createRecordingPlayer: (uri: string) => {
    if (fake.noPlayer) throw new Error('no player');
    fake.made.push(uri);
    return { addListener: () => undefined, play: () => { fake.played++; }, remove: () => undefined };
  }
}));
vi.mock('../src/audio/playerErrorModel', () => ({ PlaybackError: Error, playerErrorCode: () => 'x' }));
vi.mock('../src/audio/audioTally', () => ({ noteRefused: () => undefined }));
vi.mock('../src/diagnostics/report', () => ({ noteExpected: () => undefined }));
vi.mock('../src/diagnostics/recorderFaultModel', () => ({ recorderFaultCode: () => 'x' }));
vi.mock('../src/recording/livePartsModel', () => ({
  liveClip: () => ({ chunk: 'file:///chunk-1.wav', uri: null, fromMs: 1000, toMs: 2500, from: 10 }),
  boxKey: (b: { index: number; silence?: boolean }) => `${b.silence ? 's' : 'p'}${b.index}`,
  clampFrames: (n: number) => n,
  hitTest: () => ({ kind: 'pan' })
}));

import { useBoxPlayer } from '../src/recording/useLiveParts';
import type { LiveState } from '../src/recording/livePartsModel';

/** Lets every wait that is already open run to its end. */
const settle = () => new Promise<void>((resolve) => { setTimeout(resolve, 0); });

beforeEach(() => {
  fake.cut = fake.gate();
  fake.ready = fake.gate();
  fake.mode = fake.gate();
  fake.deleted = [];
  fake.made = [];
  fake.played = 0;
  fake.noPlayer = false;
});

describe('a tapped box on the stopped recording', () => {
  it('plays when nothing stops it', async () => {
    const box = useBoxPlayer(true);
    box.play({} as LiveState, { index: 0, silence: false });
    fake.cut.open('file:///cut.wav');
    fake.ready.open('file:///cut-level.wav');
    fake.mode.open('');
    await settle();
    expect(fake.made).toEqual(['file:///cut-level.wav']);
    expect(fake.played).toBe(1);
    expect(fake.deleted).toEqual([]);
  });

  it('does not play when stopped while the audio mode is set, and deletes the cut copy', async () => {
    const box = useBoxPlayer(true);
    box.play({} as LiveState, { index: 0, silence: false });
    fake.cut.open('file:///cut.wav');
    fake.ready.open('file:///cut-level.wav');
    await settle();
    box.stop();
    fake.mode.open('');
    await settle();
    expect(fake.made).toEqual([]);
    expect(fake.played).toBe(0);
    expect(fake.deleted).toEqual(['file:///cut.wav']);
  });

  it('does not play when stopped while the part is cut', async () => {
    const box = useBoxPlayer(true);
    box.play({} as LiveState, { index: 0, silence: false });
    box.stop();
    fake.cut.open('file:///cut.wav');
    fake.ready.open('file:///cut-level.wav');
    fake.mode.open('');
    await settle();
    expect(fake.played).toBe(0);
    expect(fake.deleted).toEqual(['file:///cut.wav']);
  });

  it('deletes the cut copy when the audio mode cannot be set', async () => {
    const box = useBoxPlayer(true);
    box.play({} as LiveState, { index: 0, silence: false });
    fake.cut.open('file:///cut.wav');
    fake.ready.open('file:///cut-level.wav');
    fake.mode.fail(new Error('the session is busy'));
    await settle();
    expect(fake.played).toBe(0);
    expect(fake.deleted).toEqual(['file:///cut.wav']);
  });

  it('deletes the cut copy when the player cannot be made', async () => {
    fake.noPlayer = true;
    const box = useBoxPlayer(true);
    box.play({} as LiveState, { index: 0, silence: false });
    fake.cut.open('file:///cut.wav');
    fake.ready.open('file:///cut-level.wav');
    fake.mode.open('');
    await settle();
    expect(fake.played).toBe(0);
    expect(fake.deleted).toEqual(['file:///cut.wav']);
  });
});
