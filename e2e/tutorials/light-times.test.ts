import { pausesIn, secondSentence, secondSentenceAt } from './light-times';

/** When a video's first part is lit (light-times.ts, docs/tutorial-videos.md "The light"). */

/** A WAV recording at 24,000 samples a second: each stretch loud (true) or quiet, so many seconds long. */
function wav(...stretches: [boolean, number][]): Buffer {
  const samples = stretches.flatMap(([loud, seconds]) => Array.from({ length: Math.round(seconds * 24_000) }, (_, i) => (loud ? Math.round(9000 * Math.sin(i / 8)) : i % 5)));
  const head = Buffer.alloc(44);
  head.write('RIFF', 0, 'ascii');
  head.writeUInt32LE(36 + samples.length * 2, 4);
  head.write('WAVEfmt ', 8, 'ascii');
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(24_000, 24);
  head.writeUInt32LE(48_000, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write('data', 36, 'ascii');
  head.writeUInt32LE(samples.length * 2, 40);
  const body = Buffer.alloc(samples.length * 2);
  samples.forEach((s, i) => body.writeInt16LE(s, i * 2));
  return Buffer.concat([head, body]);
}

describe('when the first part is lit', () => {
  it('finds where the second sentence starts, in every script', () => {
    const after = (words: string) => { const share = secondSentence(words); return share === null ? null : words.slice(Math.round(share * words.length)); };
    expect(after("Here's how to invite your team. Tap Manage.")).toBe('Tap Manage.');
    expect(after('LangQuest works without internet. This cloud shows it. A green dot means it is sent.')).toBe('This cloud shows it. A green dot means it is sent.');
    expect(after('ከቡድንዎ ጋር እንዴት እንደሚሠሩ ይህ ነው። አስተዳድርን ይንኩ።')).toBe('አስተዳድርን ይንኩ።');
    expect(after('यह तरीका है। प्रबंधन दबाएँ।')).toBe('प्रबंधन दबाएँ।');
    expect(after('ဒီလို လုပ်ပါ။ စီမံရန် ကို နှိပ်ပါ။')).toBe('စီမံရန် ကို နှိပ်ပါ။');
    expect(after('هكذا تدعو فريقك. اضغط على إدارة.')).toBe('اضغط على إدارة.');
    // Chinese puts no space after a sentence, Thai no mark.
    expect(after('这是邀请团队的方法。点按管理。')).toBe('点按管理。');
    expect(after('นี่คือวิธีเชิญทีมของคุณ แตะจัดการ')).toBe('แตะจัดการ');
    expect(after("Here's how to give each part its verse.")).toBeNull();
    expect(after('')).toBeNull();
  });

  it('finds the pauses in a recording', () => {
    const pauses = pausesIn(wav([true, 1], [false, 0.06], [true, 2], [false, 0.5], [true, 1]));
    expect(pauses).toHaveLength(1);
    expect(pauses[0]!.from).toBeCloseTo(3.06, 1);
    expect(pauses[0]!.to).toBeCloseTo(3.56, 1);
  });

  it('lights the part as the voice starts the second sentence: after the pause nearest to where its words are', () => {
    const line = "Here's how a publisher brings its own material into LangQuest. Tap Manage.";
    // A comma's short pause at 3 s, the full stop's at 8 s, of 10.
    expect(secondSentenceAt(line, 10, [{ from: 3, to: 3.3 }, { from: 8, to: 8.5 }])).toBe(8.5);
    // Of two about as near, the longer one is the full stop.
    expect(secondSentenceAt(line, 10, [{ from: 7.6, to: 7.75 }, { from: 8.6, to: 9.2 }])).toBe(9.2);
    // No pause near: where the words put it.
    expect(secondSentenceAt(line, 10, [{ from: 1, to: 1.4 }])).toBeCloseTo(8.5, 0);
    expect(secondSentenceAt('Tap Manage.', 2, [])).toBe(0);
  });
});
