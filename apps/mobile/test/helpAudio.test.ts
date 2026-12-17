/**
 * Help mode's recorded voice asks the Worker once per run which lines a
 * language has (helpAudio.ts). That list is kept for the run, so one that
 * never came, on a connection that died without an error, left help silent in
 * that language until a restart: no play button, and on the web not even the
 * browser's voice. The app hands help its fetch held to the time limit
 * (decisions.md 105: help sits below src/server).
 */
import { createHash } from 'node:crypto';

const fake = vi.hoisted(() => ({ language: 'en', kept: new Map<string, string>() }));
vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async (k: string) => fake.kept.get(k) ?? null, setItem: async (k: string, v: string) => { fake.kept.set(k, v); } }
}));
vi.mock('expo-crypto', () => ({
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  digestStringAsync: async (_: string, text: string) => createHash('sha256').update(text).digest('hex')
}));
vi.mock('expo-audio', () => ({ createAudioPlayer: () => { throw new Error('no player here'); } }));
vi.mock('expo-file-system', () => ({ Directory: class {}, File: class {}, Paths: { cache: '' } }));
vi.mock('../src/i18n', () => ({ currentLanguage: () => fake.language }));
vi.mock('../src/ui/playback', () => ({ registerPlayback: () => () => {} }));

import { isRecorded, setHelpAudioFetch } from '../src/helpMode/helpAudio';
import { ANSWER_WITHIN_MS, limitedFetch, listenToStops } from '../src/server/sessionSafeFetch';

/** The file name of a line's recording, as helpAudio names it. */
const lineHash = (language: string, words: string) => createHash('sha256').update(`${language}\n${words}`).digest('hex').slice(0, 16);

const stops: string[] = [];
let unlisten = () => {};
beforeEach(() => {
  stops.length = 0;
  unlisten = listenToStops((why) => stops.push(why));
  vi.useFakeTimers();
  setHelpAudioFetch(limitedFetch);
});
afterEach(() => {
  unlisten();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('help audio asks for a language\'s list with the app\'s time limit', () => {
  it('a list on a dead connection ends in time, and help speaks from the list this device kept', async () => {
    fake.language = 'en';
    fake.kept.set('help-audio:en', JSON.stringify([lineHash('en', 'Record')]));
    vi.stubGlobal('fetch', (_url: string, init?: RequestInit) =>
      new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))));
    const recorded = isRecorded('Record').then((yes) => ({ yes }));
    await vi.advanceTimersByTimeAsync(ANSWER_WITHIN_MS + 1);
    expect(await Promise.race([recorded, Promise.resolve('still waiting')])).toEqual({ yes: true });
  });

  it('a language nobody has recorded answers 404, which is read, so it is never counted as a request that got no answer', async () => {
    fake.language = 'fr';
    vi.stubGlobal('fetch', async () => new Response('Not found.', { status: 404 }));
    expect(await isRecorded('Publier')).toBe(false);
    await vi.advanceTimersByTimeAsync(ANSWER_WITHIN_MS + 1);
    expect(stops).toEqual([]);
  });
});
