// The speaker in a video stops when the finger stops the recording (speech.ts).
import { describe, expect, it } from 'vitest';
import { SCRIPTS } from './all';
import { heardSeconds, neverStopped } from './speech';

describe('the speaker in a video', () => {
  it('is heard until the recording is stopped, not to the end of what they read', () => {
    expect(heardSeconds({ t: 233.6, file: 'verses.wav', stopped: 249.1 }, 63.09)).toBeCloseTo(15.5);
  });

  it('is heard to the end of what they read when that ends first', () => {
    expect(heardSeconds({ t: 10, file: 'fox.wav', stopped: 14 }, 2.3)).toBe(2.3);
    expect(heardSeconds({ t: 10, file: 'fox.wav' }, 2.3)).toBe(2.3);
  });

  it('is found when no later step stops the recording', () => {
    expect(neverStopped([{ speak: 0 }, { atSpeech: 5 }, {}])).toEqual([1]);
    expect(neverStopped([{ speak: 0 }, { speak: 1 }, { atSpeech: 5, tap: true }])).toEqual([1]);
    expect(neverStopped([{ speak: 0 }, { atSpeech: 5 }, { atSpeech: 9, tap: true }])).toEqual([]);
  });

  it.each(Object.values(SCRIPTS).map((s) => [s.id, s] as const))('is stopped in %s', (_id, script) => {
    expect(neverStopped(script.steps)).toEqual([]);
  });
});
