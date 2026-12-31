// The files on an agent's phone: small and invented, one of each kind the app takes. When the app asks for a file, the
// phone gives the one that fits, as a person would pick it.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { VOICE_WAV } from '../fixtures/voice';

export interface PhoneFile { name: string; mimeType: string; buffer: Buffer }

const text = (name: string, mimeType: string, words: string): PhoneFile => ({ name, mimeType, buffer: Buffer.from(words) });
const PICTURE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'carob-pods.png');

/** What the phone gives for `accept`, the kinds an input takes ('' for any). Null when it has nothing of that kind. */
export function filesFor(accept: string, several: boolean): PhoneFile[] | null {
  const wants = (kind: RegExp) => kind.test(accept);
  if (wants(/image/)) return [{ name: 'carob pods.png', mimeType: 'image/png', buffer: readFileSync(PICTURE) }];
  if (wants(/audio/)) return [{ name: 'my voice.wav', mimeType: 'audio/wav', buffer: readFileSync(VOICE_WAV) }];
  const own = [
    text('08-RUT.usfm', 'text/plain', '\\id RUT An invented draft\n\\h Ruth\n\\mt1 Ruth\n\\c 1\n\\p\n\\v 1 A family left their town, for there was no food.\n\\v 2 The man was Elimelech, and his wife was Naomi.\n\\v 3 Then Elimelech died, and Naomi stayed with her two sons.\n'),
    text('key words.csv', 'text/csv', 'Word,Meaning,Notes\nfamine,a time with no food,Use the word farmers use\ngleaner,a person who picks up grain that others left,\n'),
    text('notes on Ruth 1.txt', 'text/plain', 'Ruth 1: Naomi goes home\n\nWhy did the family leave their town?\nWhat would you do with no food at home?\n')
  ];
  if (!accept || wants(/\*\/\*|text|csv|usfm|sfm/)) return several ? own : own.slice(0, 1);
  return null;
}
