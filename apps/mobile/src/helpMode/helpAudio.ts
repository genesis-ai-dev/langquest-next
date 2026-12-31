// Help mode's recorded voice (LAN-42; decision 71 left "spoken help lines
// on a device" for this): help's play button says a part's name and
// explanation. A recording of a line is a file per language, named by a
// hash of the language and the exact words, so when the words change the old
// recording simply stops matching. The Worker lists each language's
// recordings (`/api/help-audio/<lang>/index.json`, apps/web/worker/
// helpAudio.ts) and `npm run help-audio` puts them there. A line nobody has
// recorded yet is only shown as words, and the browser reads it aloud on the
// web.
import { ORG_STREAM } from '@langquest-next/core';
import { classifyTransferFailure, transferFailureCode } from '@langquest-next/sync';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { CryptoDigestAlgorithm, digestStringAsync } from 'expo-crypto';
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import { currentLanguage } from '../i18n';
import { registerPlayback } from '../ui/playback';
import type { noteExpected as NoteExpected } from '../diagnostics/report';
import type { timedTransfer as TimedTransfer } from '../diagnostics/diagnostics';

/**
 * Where a failed or timed download is told to diagnostics. Help mode sits
 * below diagnostics (decisions.md 105), so the app hands these over at start
 * (shell/wiring.ts); until it does, nothing is reported.
 */
let reporting: { noteExpected: typeof NoteExpected; timedTransfer: typeof TimedTransfer } | null = null;
export function setHelpAudioReporting(to: NonNullable<typeof reporting>): void {
  reporting = to;
}
const noteExpected: typeof NoteExpected = (where, error, code) => reporting?.noteExpected(where, error, code);
const timedTransfer: typeof TimedTransfer = (dir, where, run) => reporting ? reporting.timedTransfer(dir, where, run) : run({});

/**
 * How help asks the Worker for a language's list. The app hands in its fetch held to the time limit
 * (`limitedFetch`, shell/wiring.ts), which help mode, below src/server, cannot import. The list is
 * kept for the run, so with a bare fetch one on a dead connection never came, and help said nothing
 * in that language until a restart.
 */
let ask: (input: string) => Promise<Response> = (input) => fetch(input);
export function setHelpAudioFetch(to: (input: string) => Promise<Response>): void {
  ask = to;
}

const apiUrl = process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, '') || (Platform.OS === 'web' ? '' : null);

/** The file name of a line's recording: the first 16 hex digits of SHA-256 over "<language>\n<words>". */
async function lineHash(language: string, words: string): Promise<string> {
  const hex = await digestStringAsync(CryptoDigestAlgorithm.SHA256, `${language}\n${words.trim()}`);
  return hex.slice(0, 16);
}

const lists = new Map<string, Promise<Set<string>>>();

/**
 * The organization open on this phone, so a line's download is tallied
 * under it for field diagnostics (`help` transfers). Help is the app's,
 * not an organization's; with none open, downloads are not tallied rather
 * than tallied under a made-up one.
 */
let tallyOrg: string | null = null;
export function setHelpAudioOrg(orgId: string | null | undefined): void {
  tallyOrg = orgId || null;
}

/** The lines recorded for a language, asked once per run and kept for offline; empty when none are known. */
function recorded(language: string): Promise<Set<string>> {
  let list = lists.get(language);
  if (!list) {
    list = (async () => {
      const key = `help-audio:${language}`; // i18n-ignore: storage key
      if (apiUrl !== null) {
        try {
          const res = await ask(`${apiUrl}/api/help-audio/${language}/index.json`);
          if (res.ok) {
            const body = (await res.json()) as { lines?: unknown };
            const lines = Array.isArray(body.lines) ? body.lines.filter((h): h is string => typeof h === 'string') : [];
            await AsyncStorage.setItem(key, JSON.stringify(lines));
            return new Set(lines);
          }
          // Read, so its limit ends now and is not counted later as a request that got no answer:
          // a language nobody has recorded answers 404.
          await res.text().catch(() => undefined);
        } catch (e) {
          noteExpected('help audio list', e);
        }
      }
      try { return new Set(JSON.parse((await AsyncStorage.getItem(key)) ?? '[]') as string[]); } catch { return new Set<string>(); }
    })();
    lists.set(language, list);
  }
  return list;
}

let player: AudioPlayer | null = null;
let generation = 0;
/** Ends the line playing now as stopped, so whoever awaits it moves on. */
let endPlaying: (() => void) | null = null;

/** Stop the help voice: help itself, or anything that stops all playback (leaving the screen, audioSession.ts). */
export function stopHelpAudio() {
  generation += 1;
  player?.remove();
  player = null;
  const end = endPlaying;
  endPlaying = null;
  end?.();
}

type Played = 'done' | 'failed' | 'stopped';

/** `more`: another line follows, so the session stays active when this one ends (audio/audioSession.ts playerInRow, which help sits below). */
function playOne(uri: string, run: number, more: boolean): Promise<Played> {
  return new Promise((resolve) => {
    if (run !== generation) { resolve('stopped'); return; }
    try {
      const p = createAudioPlayer({ uri }, more ? { keepAudioSessionActive: true } : {});
      player = p;
      const unregister = registerPlayback(stopHelpAudio);
      const stopped = () => { unregister(); resolve('stopped'); };
      endPlaying = stopped;
      const finish = (how: Played) => {
        unregister();
        if (endPlaying === stopped) endPlaying = null;
        p.remove();
        if (player === p) player = null;
        resolve(how);
      };
      p.addListener('playbackStatusUpdate', (s) => {
        if (s.error) finish('failed');
        else if (s.didJustFinish) finish(run === generation ? 'done' : 'stopped');
      });
      p.play();
    } catch (e) {
      noteExpected('help audio play', e);
      resolve('failed');
    }
  });
}

/** Whether every one of these lines has a recording in the language showing (so help's play button has something to play). */
export async function isRecorded(...lines: string[]): Promise<boolean> {
  const language = currentLanguage();
  const words = lines.map((l) => l.trim()).filter(Boolean);
  if (words.length === 0 || apiUrl === null) return false;
  const [have, hashes] = await Promise.all([recorded(language), Promise.all(words.map((w) => lineHash(language, w)))]);
  return hashes.every((h) => have.has(h));
}

/**
 * Say these words in the recorded voice, one after another (a part's name,
 * then what it does). Resolves false, having said nothing, when any of them
 * has no recording in the language showing: the caller shows the words, and
 * the web reads them instead. Resolves true when it has said them, or was
 * stopped (nothing more is to be said).
 */
export async function sayRecorded(...lines: string[]): Promise<boolean> {
  stopHelpAudio();
  const run = generation;
  const language = currentLanguage();
  const words = lines.map((l) => l.trim()).filter(Boolean);
  if (words.length === 0 || apiUrl === null) return false;
  const [have, hashes] = await Promise.all([recorded(language), Promise.all(words.map((w) => lineHash(language, w)))]);
  if (run !== generation) return true;
  if (!hashes.every((h) => have.has(h))) return false;
  for (const [i, h] of hashes.entries()) {
    const played = await playOne((await localCopy(language, h)).uri, run, i + 1 < hashes.length);
    if (played === 'failed') return false;
    if (played === 'stopped') return true;
  }
  return true;
}

/** The folder of the lines kept on a phone, one folder in it for each language. */
const KEPT = 'help-audio'; // i18n-ignore: folder name

/**
 * A phone keeps each line it plays (they never change), so help speaks in
 * the field without a connection once it has been heard; the web leaves it
 * to the browser's cache. A line that could not be fetched plays from its
 * address; `offline` says that the connection was why.
 */
async function localCopy(language: string, hash: string): Promise<{ uri: string; offline?: boolean }> {
  const url = `${apiUrl}/api/help-audio/${language}/${hash}.m4a`;
  if (Platform.OS === 'web') return { uri: url };
  try {
    const dir = new Directory(Paths.cache, KEPT, language);
    const file = new File(dir, `${hash}.m4a`);
    if (file.exists) return { uri: file.uri };
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
    const fetchLine = async () => { const got = await File.downloadFileAsync(url, file); return { bytes: got.size, uri: got.uri }; };
    const orgId = tallyOrg;
    const { uri } = await (orgId ? timedTransfer('down', { orgId, streamId: ORG_STREAM, src: 'help' }, fetchLine) : fetchLine());
    return { uri };
  } catch (e) {
    noteExpected('help audio download', e, transferFailureCode(e));
    return { uri: url, offline: classifyTransferFailure(e) === 'offline' };
  }
}

/**
 * Fetch every recorded line of the language showing, so help speaks offline (Ready for offline), until `signal`
 * ends it. A line that finds no connection ends it too, and it answers `later`: every line after it would fail the
 * same way (LAN-721).
 */
export async function keepHelpAudio(signal?: AbortSignal): Promise<'done' | 'later'> {
  if (Platform.OS === 'web' || apiUrl === null) return 'done';
  const language = currentLanguage();
  for (const h of await recorded(language)) {
    if (signal?.aborted || removed.has(language)) return 'done';
    if ((await localCopy(language, h)).offline) return 'later';
  }
  return 'done';
}

/** Languages whose lines were removed in this run: `keepHelpAudio` fetches no more of them. */
const removed = new Set<string>();

export interface KeptHelpAudio { language: string; bytes: number }

/** Below this, a few lines someone played over a data plan: not worth a question. */
const WORTH_ASKING = 1024 ** 2;

/**
 * The help audio on this phone that the app does not use in the language `next`: about 40 MB for
 * a language kept whole. Changing the app's language asks whether to remove it (account/uiLanguage.tsx).
 */
export function helpAudioNotIn(next: string): KeptHelpAudio[] {
  if (Platform.OS === 'web') return [];
  try {
    const kept = new Directory(Paths.cache, KEPT);
    if (!kept.exists) return [];
    return kept.list()
      .filter((d): d is Directory => d instanceof Directory && d.name !== next)
      .map((d) => ({ language: d.name, bytes: d.size ?? 0 }))
      .filter((k) => k.bytes >= WORTH_ASKING);
  } catch (e) {
    noteExpected('help audio sizes', e);
    return [];
  }
}

/**
 * Removes the kept lines of these languages, and their lists: without its lines, a list would offer
 * a play button that says nothing offline. Never throws: a change of language goes on without it.
 */
export async function removeHelpAudio(languages: readonly string[]): Promise<void> {
  for (const language of languages) {
    removed.add(language);
    try {
      const dir = new Directory(Paths.cache, KEPT, language);
      if (dir.exists) dir.delete();
      await AsyncStorage.removeItem(`help-audio:${language}`); // i18n-ignore: storage key
    } catch (e) {
      noteExpected('help audio remove', e);
    }
  }
}
