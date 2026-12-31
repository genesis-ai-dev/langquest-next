// When the light of a tutorial video goes on and how long it moves (film.ts,
// docs/tutorial-videos.md "The light"): the light goes where the voice is. A
// video opens on a sentence that says what it shows and then names the first
// part ("Here's how to invite your team. Tap Manage."), so the first part is
// lit as the voice comes to it, not from the first word.
import { readFileSync } from 'node:fs';

/** The light closes in on a part, or glides from one part to the next, in this long (milliseconds). */
export const GLIDE = 450;
/** The light opens out to the whole screen in this long. */
export const OPEN = 300;
/** A finger's ring shows this long on the lit part before the light opens. */
export const RING = 260;
/** A list scrolls the next part into view in this long. */
export const SCROLL = 450;

/** The marks a sentence ends with, in the scripts of the app's languages. */
const SENTENCE = /[.!?…。!?。।॥။።؟۔]+["'”’»)\]]*(?:\s+|(?=[^\s"'”’»)\]]))/u;
/** Thai writes no mark: a space parts its sentences. */
const THAI = /[฀-๿]/u;

/** How far into the words (0 to 1) the second sentence starts; null when there is one sentence only. */
export function secondSentence(words: string): number | null {
  const line = words.trim();
  const mark = SENTENCE.exec(line);
  const at = mark ? mark.index + mark[0].length : THAI.test(line) ? line.indexOf(' ') + 1 : 0;
  return at > 0 && at < line.length ? at / line.length : null;
}

/** The pauses in a WAV recording (16 bits a sample), in seconds: each 20 ms under a thirtieth of its loudest, 0.12 s long or more. */
export function pausesIn(bytes: Buffer): { from: number; to: number }[] {
  let [rate, channels, bits] = [0, 1, 16];
  for (let at = 12; at + 8 <= bytes.length;) {
    const chunk = bytes.toString('ascii', at, at + 4);
    const size = bytes.readUInt32LE(at + 4);
    if (chunk === 'fmt ') [channels, rate, bits] = [bytes.readUInt16LE(at + 10), bytes.readUInt32LE(at + 12), bytes.readUInt16LE(at + 22)];
    if (chunk === 'data') {
      if (!rate || bits !== 16) return [];
      const step = Math.round(rate * 0.02) * channels;
      const samples = Math.floor(Math.min(size, bytes.length - at - 8) / 2);
      const loud: number[] = [];
      for (let i = 0; i + step <= samples; i += step) {
        let most = 0;
        for (let j = i; j < i + step; j++) most = Math.max(most, Math.abs(bytes.readInt16LE(at + 8 + j * 2)));
        loud.push(most);
      }
      const quiet = loud.reduce((a, b) => Math.max(a, b), 0) / 30;
      const out: { from: number; to: number }[] = [];
      let from = -1;
      for (let i = 0; i <= loud.length; i++) {
        if (i < loud.length && loud[i]! < quiet) {
          if (from < 0) from = i;
        } else if (from >= 0) {
          if ((i - from) * 0.02 >= 0.12) out.push({ from: from * 0.02, to: i * 0.02 });
          from = -1;
        }
      }
      return out;
    }
    at += 8 + size + (size % 2);
  }
  return [];
}

/**
 * When the voice starts the line's second sentence, in seconds: after the pause nearest to where its words put it, and
 * the longer of two about as near; where the words put it when there is no pause near. 0 when the line is one sentence.
 */
export function secondSentenceAt(words: string, seconds: number, pauses: readonly { from: number; to: number }[]): number {
  const share = secondSentence(words);
  if (share === null) return 0;
  const about = share * seconds;
  const far = (p: { from: number; to: number }) => Math.abs((p.from + p.to) / 2 - about) - 2 * (p.to - p.from);
  const near = pauses.filter((p) => p.from > 0.3 && p.to < seconds - 0.2 && Math.abs((p.from + p.to) / 2 - about) <= Math.max(0.8, 0.2 * seconds));
  const best = [...near].sort((a, b) => far(a) - far(b))[0];
  return best ? best.to : about;
}

/** As secondSentenceAt, of a recording. */
export const namedAt = (words: string, seconds: number, file: string): number =>
  secondSentence(words) === null ? 0 : secondSentenceAt(words, seconds, pausesIn(readFileSync(file)));
