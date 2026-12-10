import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanUp } from '../modules/microphone-energy/src/cleanUp.web';
import { pcm16 } from '../modules/microphone-energy/src/deepFilter';
import { isNotLoaded, throwNotLoaded } from '../modules/microphone-energy/src/notLoaded';
import { encodeWav } from '../modules/microphone-energy/src/vadCore';

// A browser fetches Clean up's code, runtime and model on first use (decision
// 179). With no connection the fetch fails; the app must tell that from a
// fault in cleaning (useCleanUp.ts), so the failure carries a mark.

const PART = 'blob:part';
const wav = () => new Response(encodeWav(pcm16(new Float32Array(4800).fill(0.1)), 48_000) as Uint8Array<ArrayBuffer>);

afterEach(() => { vi.unstubAllGlobals(); });

describe("Clean up's files on the web", () => {
  it('marks a model that cannot be fetched (no connection) as not loaded, and keeps the error as it was', async () => {
    const offline = new TypeError('Failed to fetch');
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url === PART) return wav();
      throw offline;
    }));
    const failed = await cleanUp('a', PART, () => undefined).then(() => null, (e: unknown) => e);
    expect(failed).toBe(offline);
    expect(isNotLoaded(failed)).toBe(true);
  });

  it('does not mark a model the build left out: that is a fault', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url === PART) return wav();
      return new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } });
    }));
    const failed = await cleanUp('b', PART, () => undefined).then(() => null, (e: unknown) => e);
    expect(failed).toBeInstanceOf(Error);
    expect(isNotLoaded(failed)).toBe(false);
  });

  it('marks only what it is given, and throws it on', () => {
    const e = new Error('chunk');
    expect(() => throwNotLoaded(e)).toThrow(e);
    expect(isNotLoaded(e)).toBe(true);
    expect(isNotLoaded(new Error('other'))).toBe(false);
    expect(isNotLoaded('text')).toBe(false);
    expect(isNotLoaded(null)).toBe(false);
  });
});
