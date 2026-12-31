// A team's own sound files, made into what every phone plays (decisions 58
// and 106): AAC in M4A, one channel. Mediabunny reads MP3, WAV, OGG, FLAC and
// more in the browser and writes M4A; where the browser has no AAC encoder of
// its own (Firefox, Linux) Mediabunny's is used. Web only, as pickFiles.ts
// is. Neither program is in the app's JavaScript: the web export copies both
// to /mediabunny/ (scripts/export-web.mjs), and they load with the first
// sound file.
import { MAX_FILE_BYTES, RECORDING_BITRATE } from '@langquest-next/core';
import type { GivenFile } from '@langquest-next/own-content';
import type * as Bunny from 'mediabunny';
import type * as Aac from '@mediabunny/aac-encoder';

const PROGRAM = '/mediabunny/mediabunny.min.js', ENCODER = '/mediabunny/aac-encoder.min.js';
/** Below this speech is hard to follow: a file so long is not made smaller (server/audioConvert.ts). */
const LOWEST_BITRATE = 32_000;

/** The program is not there: not a fault of the file. */
export class NoSoundProgram extends Error {}
/** The file is no sound this browser reads, or is longer than one file may be. */
export class SoundRefused extends Error { constructor(readonly why: 'broken' | 'too_long', options?: ErrorOptions) { super(why, options); } }

const loads = new Map<string, Promise<void>>();
function load(src: string): Promise<void> {
  let p = loads.get(src);
  if (!p) {
    p = new Promise<void>((ok, no) => {
      const script = document.createElement('script');
      script.src = src;
      script.onload = () => ok();
      script.onerror = () => { loads.delete(src); script.remove(); no(new NoSoundProgram(`load ${src}`)); };
      document.head.appendChild(script);
    });
    loads.set(src, p);
  }
  return p;
}

async function bunny(): Promise<typeof Bunny> {
  await load(PROGRAM);
  const b = (window as unknown as { Mediabunny?: typeof Bunny }).Mediabunny;
  if (!b) throw new NoSoundProgram(`no ${PROGRAM}`);
  return b;
}

let encoder: Promise<void> | null = null;
/** An AAC encoder: the browser's, else Mediabunny's. */
const withEncoder = (b: typeof Bunny): Promise<void> => {
  encoder ??= (async () => {
    if (await b.canEncodeAudio('aac', { numberOfChannels: 1, sampleRate: 48_000, bitrate: RECORDING_BITRATE })) return;
    await load(ENCODER);
    (window as unknown as { MediabunnyAacEncoder: typeof Aac }).MediabunnyAacEncoder.registerAacEncoder();
  })().catch((e: unknown) => { encoder = null; throw e; });
  return encoder;
};

const blobOf = async (g: GivenFile): Promise<Blob> => g.blob ?? new Blob([await g.read()]);

const phonesOwn = async (b: typeof Bunny, input: Bunny.Input, track: Bunny.InputAudioTrack) => track.codec === 'aac' && (await input.getFormat()) === b.MP4;

async function opened<T>(g: GivenFile, then: (b: typeof Bunny, input: Bunny.Input, track: Bunny.InputAudioTrack, durationMs: number) => Promise<T>): Promise<T> {
  const b = await bunny();
  const input = new b.Input({ source: new b.BlobSource(await blobOf(g)), formats: b.ALL_FORMATS });
  try {
    const track = await input.getPrimaryAudioTrack();
    const durationMs = track ? Math.round(await track.computeDuration() * 1000) : 0;
    // A phone's own kind is stored as it is: every phone plays it, whatever this browser does.
    if (!track || durationMs <= 0 || !(await phonesOwn(b, input, track) || await track.canDecode())) throw new SoundRefused('broken');
    return await then(b, input, track, durationMs);
  } catch (e) {
    if (e instanceof SoundRefused || e instanceof NoSoundProgram) throw e;
    throw new SoundRefused('broken', { cause: e });
  } finally { input.dispose(); }
}

/** How long it plays, in milliseconds; null when it is no sound this browser reads. */
export async function soundLength(g: GivenFile): Promise<number | null> {
  try { return await opened(g, async (_b, _i, _t, ms) => ms); } catch (e) { if (e instanceof SoundRefused) return null; throw e; }
}

/** The file as a phone keeps a recording. One that is AAC in M4A already stays byte for byte as it is. */
export function phoneSound(g: GivenFile): Promise<{ bytes: Uint8Array<ArrayBuffer>; durationMs: number }> {
  return opened(g, async (b, input, track, durationMs) => {
    if (await phonesOwn(b, input, track) && !(await input.getPrimaryVideoTrack()) && g.bytes <= MAX_FILE_BYTES) return { bytes: await g.read(), durationMs };
    const fits = Math.floor((MAX_FILE_BYTES * 0.95 * 8) / (durationMs / 1000) / 1000) * 1000;
    if (fits < LOWEST_BITRATE) throw new SoundRefused('too_long');
    await withEncoder(b);
    const target = new b.BufferTarget();
    const output = new b.Output({ format: new b.Mp4OutputFormat({ fastStart: 'in-memory' }), target });
    const source = Math.ceil((g.bytes * 8) / (durationMs / 1000) / 1000) * 1000;
    const conversion = await b.Conversion.init({
      input, output, video: { discard: true }, tags: {},
      audio: { codec: 'aac', numberOfChannels: 1, bitrate: Math.max(LOWEST_BITRATE, Math.min(RECORDING_BITRATE, source, fits)), forceTranscode: true }
    });
    if (!conversion.isValid) throw new SoundRefused('broken');
    await conversion.execute();
    return { bytes: new Uint8Array(target.buffer!), durationMs };
  });
}
