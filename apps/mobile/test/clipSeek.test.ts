/**
 * A tap on a player's bar moves the handle and plays nothing (useClip's
 * `seekTo`). The bar says where the finger is twice, as it touches and as it
 * lifts (clipPlayer.tsx), so a second jump can come while the first is still
 * loading its file. It then took the first jump's load for playing: sound came
 * with the button still saying Play, and the tap on Play stopped it, at the end
 * of part 1 (found on the iPhone simulator, 2026-12-26).
 */
const fake = vi.hoisted(() => ({
  /** The files being got ready, in the order asked for. */
  loading: [] as (() => void)[],
  /** Every player made: whether its sound is on. */
  players: [] as { uri: string; at: number; on: boolean; gone: boolean }[]
}));

vi.mock('react', async () => (await import('./fakeReact')).fakeReact);
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
vi.mock('expo-audio', () => ({ createAudioPlayer: () => { throw new Error('reference material only'); } }));
vi.mock('@langquest-next/core', () => ({ isStored: () => true }));
vi.mock('@langquest-next/sync', () => ({ transferFailureCode: () => 'other' }));
vi.mock('../src/i18n', () => ({ t: (key: string) => key }));
vi.mock('../src/diagnostics/report', () => ({ noteExpected: () => undefined, reportError: (where: string, e: unknown) => { throw new Error(where, { cause: e }); } }));
vi.mock('../src/audio/audioFormat', () => ({ audioFormat: () => 'wav' }));
vi.mock('../src/audio/audioSession', () => ({
  LISTEN_PLAYER: {}, playerInRow: () => ({}), registerPlayback: () => () => undefined, setSessionAudioMode: async () => undefined, stopAudioPlayback: () => undefined
}));
vi.mock('../src/audio/audioTally', () => ({ countAudio: () => undefined, countLoadFail: () => undefined, noteRefused: () => undefined }));
vi.mock('../src/audio/clipsAvailable', () => ({ clipsAvailable: () => true }));
vi.mock('../src/audio/clipTime', () => ({ cardSeconds: () => [3, 3, 3] }));
vi.mock('../src/audio/levelStore', () => ({
  READY_MS: 500, prepare: () => undefined,
  playable: (_hash: string, uri: string) => new Promise<string>((resolve) => { fake.loading.push(() => resolve(uri)); })
}));
vi.mock('../src/audio/playWait', () => ({
  PlayWait: class { end() {} heard() {} played() {} link<T>(job: T) { return job; } copy<T>(job: T) { return job; } }
}));
vi.mock('../src/audio/recordingPlayer', () => ({
  unlockRecordingPlayer: () => undefined,
  createRecordingPlayer: (uri: string) => {
    const p = { uri, at: 0, on: false, gone: false };
    fake.players.push(p);
    return {
      duration: 3, get currentTime() { return p.at; },
      play: () => { p.on = true; }, pause: () => { p.on = false; }, remove: () => { p.on = false; p.gone = true; },
      seekTo: async (s: number) => { p.at = s; }, addListener: () => ({ remove: () => undefined })
    };
  }
}));
vi.mock('../src/audio/useFilesHere', () => ({ useFilesHere: () => '' }));

import { useClip } from '../src/audio/useClip';
import type { LanguageHandle } from '../src/sync/useLanguage';
import { drawn } from './fakeReact';

const language = { state: {}, online: true, blobs: { store: null, uriFor: ({ hash }: { hash: string }) => `file:///${hash}.wav` } } as unknown as LanguageHandle;
const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
/** Every file asked for so far is ready. */
const filesReady = async () => { for (const ready of fake.loading.splice(0)) ready(); await settle(); };
const sounding = () => fake.players.filter((p) => p.on).map((p) => [p.uri, p.at]);
const open = () => drawn(() => useClip(language, ['a', 'b', 'c']), {});

beforeEach(() => { fake.loading.length = 0; fake.players.length = 0; });

test('a tap on the bar while its file loads plays nothing', async () => {
  const clip = open();
  clip.result().seekTo(2.2);
  clip.result().seekTo(2.25);
  await filesReady();
  expect(sounding()).toEqual([]);
  expect(clip.result()).toMatchObject({ playing: false, elapsed: 2.25 });
});

test('Play after that tap plays on from there', async () => {
  const clip = open();
  clip.result().seekTo(2.2);
  clip.result().seekTo(2.25);
  await filesReady();
  clip.result().toggle();
  await settle();
  expect(clip.result().playing).toBe(true);
  expect(sounding()).toEqual([['file:///a.wav', 2.25]]);
});

test('Play tapped while the second jump still loads starts to play', async () => {
  const clip = open();
  clip.result().seekTo(2.2);
  const [first] = fake.loading.splice(0);
  clip.result().seekTo(2.25);
  first!();
  await settle();
  clip.result().toggle();
  await settle();
  await filesReady();
  expect(clip.result().playing).toBe(true);
  expect(sounding()).toHaveLength(1);
});

test('a jump to another part while one plays goes on playing there', async () => {
  const clip = open();
  clip.result().toggle();
  await settle();
  await filesReady();
  clip.result().seekTo(4);
  clip.result().seekTo(4.5);
  await filesReady();
  expect(clip.result().playing).toBe(true);
  expect(sounding()).toEqual([['file:///b.wav', 1.5]]);
});
