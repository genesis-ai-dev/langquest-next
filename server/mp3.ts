/**
 * How long an MP3 plays, from its frames: each MPEG audio frame header says
 * its bitrate, sample rate and padding, so its length in bytes, and each
 * frame holds a fixed number of samples. Walking the frames counts every
 * sample, for a file of constant or variable bitrate alike. A tag at the
 * start (ID3v2) is skipped; anything that is not a frame ends the walk.
 * Pure: bytes in, milliseconds out.
 */

/** Kilobits a second, by MPEG version group (1, or 2 and 2.5) and layer (1, 2, 3), for bitrate indexes 1 to 14. */
const BITRATES: Record<string, readonly number[]> = {
  '1-1': [32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448],
  '1-2': [32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384],
  '1-3': [32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  '2-1': [32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256],
  '2-2': [8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
  '2-3': [8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]
};
/** Samples a second, by version (3 = MPEG 1, 2 = MPEG 2, 0 = MPEG 2.5) and sample rate index. */
const RATES: Record<number, readonly number[]> = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };

/** Where the audio starts: past an ID3v2 tag, if the file has one. */
function audioStart(b: Uint8Array): number {
  if (b.length >= 10 && b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) {
    const size = ((b[6]! & 0x7f) << 21) | ((b[7]! & 0x7f) << 14) | ((b[8]! & 0x7f) << 7) | (b[9]! & 0x7f);
    return 10 + size + ((b[5]! & 0x10) ? 10 : 0);
  }
  return 0;
}

/** The milliseconds an MP3 plays, or null when no frame is found. */
export function mp3DurationMs(b: Uint8Array): number | null {
  let at = audioStart(b);
  let seconds = 0;
  let frames = 0;
  while (at + 4 <= b.length) {
    if (b[at] !== 0xff || (b[at + 1]! & 0xe0) !== 0xe0) {
      // Before the first frame, junk is skipped a byte at a time; after it, the audio has ended (a tag at the end, ID3v1 or APE).
      if (frames === 0 && at < 64 * 1024) { at++; continue; }
      break;
    }
    const version = (b[at + 1]! >> 3) & 3;
    const layer = 4 - ((b[at + 1]! >> 1) & 3);
    const bitrateIndex = b[at + 2]! >> 4;
    const rateIndex = (b[at + 2]! >> 2) & 3;
    const padding = (b[at + 2]! >> 1) & 1;
    if (version === 1 || layer === 4 || bitrateIndex === 0 || bitrateIndex === 15 || rateIndex === 3) {
      if (frames === 0) { at++; continue; }
      break;
    }
    const kbps = BITRATES[`${version === 3 ? 1 : 2}-${layer}`]![bitrateIndex - 1]!;
    const rate = RATES[version]![rateIndex]!;
    const samples = layer === 1 ? 384 : layer === 3 && version !== 3 ? 576 : 1152;
    const length = layer === 1 ? (Math.floor((12 * kbps * 1000) / rate) + padding) * 4 : Math.floor((samples / 8) * kbps * 1000 / rate) + padding;
    if (length < 4) break;
    seconds += samples / rate;
    frames++;
    at += length;
  }
  return frames ? Math.round(seconds * 1000) : null;
}
