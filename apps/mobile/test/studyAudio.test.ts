import { vi } from 'vitest';

/**
 * The player of a study's audio (useStudyAudio in src/study/useStudyAudio.ts).
 * A tap on Play waits for the session before it makes or plays the player; a
 * pause and a new tap meanwhile start a newer run, and the older run failing
 * after that must not stop the newer one or say it failed. React is a small
 * stand-in (one draw, state and refs), since the app's tests render no
 * components; the playback core (usePlayback) and the player are faked.
 */

const fake = vi.hoisted(() => {
  const gate = () => {
    let open!: (v: boolean) => void;
    let fail!: (e: Error) => void;
    const p = new Promise<boolean>((resolve, reject) => { open = resolve; fail = reject; });
    return { p, open, fail };
  };
  return {
    gate,
    /** Each run's wait for the session, by run. */
    ready: new Map<number, ReturnType<typeof gate>>(),
    run: 0,
    made: [] as string[],
    played: [] as string[],
    removed: [] as string[],
    stopped: 0,
    counted: [] as string[]
  };
});

vi.mock('react', () => ({
  useState: <T,>(init: T | (() => T)) => [typeof init === 'function' ? (init as () => T)() : init, () => undefined],
  useRef: <T,>(value: T) => ({ current: value }),
  useInsertionEffect: (run: () => void) => run(),
  useEffect: () => undefined,
  useSyncExternalStore: () => undefined
}));
vi.mock('expo-audio', () => ({
  createAudioPlayer: () => {
    const name = `player ${fake.made.length + 1}`;
    fake.made.push(name);
    return {
      duration: 0, currentTime: 0,
      addListener: () => undefined,
      seekTo: () => Promise.resolve(),
      play: () => { fake.played.push(name); },
      pause: () => undefined,
      remove: () => { fake.removed.push(name); }
    };
  }
}));
vi.mock('../src/audio/audioSession', () => ({ stopAudioPlayback: () => undefined }));
vi.mock('../src/audio/playerErrorModel', () => ({ PlaybackError: Error, playerErrorCode: () => 'x' }));
vi.mock('../src/audio/playWait', () => ({ PlayWait: class { link() { return Promise.resolve(); } } }));
vi.mock('../src/diagnostics/report', () => ({ noteExpected: () => undefined }));
vi.mock('../src/study/studyFiles', () => ({
  onStudyFiles: () => () => undefined,
  studyRevision: () => 0,
  studyUri: (address: string | undefined) => address
}));
// The playback core as useClip.ts has it, as far as a study's play uses it: every start and halt is a newer run.
vi.mock('../src/audio/useClip', () => ({
  usePlayback: () => {
    const player: { current: { play: () => void; pause: () => void; remove: () => void } | null } = { current: null };
    return {
      playing: false,
      player,
      start: () => ++fake.run,
      ready: (run: number) => {
        const g = fake.gate();
        fake.ready.set(run, g);
        return g.p;
      },
      current: (run: number) => fake.run === run,
      halt: () => { fake.run++; player.current?.pause(); },
      stopped: () => { fake.stopped++; },
      drop: () => { player.current?.remove(); player.current = null; },
      play: (p: { play: () => void }) => p.play(),
      count: (counter: string) => { fake.counted.push(counter); },
      heard: () => undefined,
      setPlaying: () => undefined,
      reset: () => undefined,
      release: () => undefined
    };
  }
}));

import { useStudyAudio } from '../src/study/useStudyAudio';

/** Lets every wait that is already open run to its end. */
const settle = () => new Promise<void>((resolve) => { setTimeout(resolve, 0); });

beforeEach(() => {
  fake.ready = new Map();
  fake.run = 0;
  fake.made = [];
  fake.played = [];
  fake.removed = [];
  fake.stopped = 0;
  fake.counted = [];
});

describe('a study audio play that fails', () => {
  it('stops and says so when nothing newer took over', async () => {
    const audio = useStudyAudio('https://example.org/step-1.mp3', 30);
    audio.play();
    fake.ready.get(1)!.fail(new Error('the session is busy'));
    await settle();
    expect(fake.stopped).toBe(1);
    expect(fake.counted).toContain('playFail');
  });

  it('does not stop a newer tap that plays, when the older one fails after it', async () => {
    const audio = useStudyAudio('https://example.org/step-1.mp3', 30);
    audio.play();
    audio.pause();
    audio.play();
    fake.ready.get(3)!.open(true);
    await settle();
    expect(fake.played).toEqual(['player 1']);
    fake.ready.get(1)!.fail(new Error('the session is busy'));
    await settle();
    expect(fake.removed).toEqual([]);
    expect(fake.stopped).toBe(0);
    expect(fake.counted).not.toContain('playFail');
  });
});
