import { describe, expect, it } from 'vitest';
import { mp3DurationMs } from '../../../server/mp3';

/** `n` frames from one header: each frame's length comes from it, padding adding a byte. */
function frames(n: number, header: number[], length: number): Uint8Array {
  const b = new Uint8Array(n * length);
  for (let i = 0; i < n; i++) b.set(header, i * length);
  return b;
}

describe('how long an MP3 plays', () => {
  it('counts every frame\'s samples: MPEG 1 layer 3 at 128 kbit/s and 44.1 kHz', () => {
    // 417 bytes and 1,152 samples a frame: 100 frames are 2,612 ms.
    expect(mp3DurationMs(frames(100, [0xff, 0xfb, 0x90, 0x00], 417))).toBe(2612);
  });

  it('reads MPEG 2 at its own sample rate and samples a frame, past an ID3v2 tag, and stops at a tag at the end', () => {
    // MPEG 2 layer 3, 32 kbit/s, 22.05 kHz: 576 samples and floor(72 * 32000 / 22050) = 104 bytes a frame.
    const audio = frames(50, [0xff, 0xf3, 0x40, 0x00], 104);
    const tag = new Uint8Array([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 6, 1, 2, 3, 4, 5, 6]);
    const end = new TextEncoder().encode('TAG' + ' '.repeat(125));
    const file = new Uint8Array(tag.length + audio.length + end.length);
    file.set(tag); file.set(audio, tag.length); file.set(end, tag.length + audio.length);
    expect(mp3DurationMs(file)).toBe(Math.round((50 * 576 / 22050) * 1000));
  });

  it('answers null for bytes that hold no frame', () => {
    expect(mp3DurationMs(new TextEncoder().encode('404: Not Found'))).toBeNull();
    expect(mp3DurationMs(new Uint8Array(0))).toBeNull();
  });
});
