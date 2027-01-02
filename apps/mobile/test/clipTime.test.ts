import { describe, expect, it } from 'vitest';
import { elapsedClock, lengthClock } from '../src/audio/clipTime';
import { mmss, totalMs } from '../src/recording/model';

describe('a player\'s whole length (audio/clipTime.ts)', () => {
  it('is the clips\' lengths together once each is known', () => {
    expect(lengthClock([3, 62])).toBe('1:05');
  });

  it('is not known while a clip has no length yet, never 0:00', () => {
    // Why: Ruth's feedback, a voice note with no length on the record, read "0:00" until it played (the Answer feedback video, 2026-11-02).
    expect(lengthClock([0])).toBeNull();
    expect(lengthClock([12, 0])).toBeNull();
    expect(lengthClock([])).toBeNull();
  });

  it('is the length the version\'s card says: each part as its row shows it', () => {
    // Why: a card said 0:27 and the player under it 0:26 for the same three parts (LAN-675).
    for (const [parts, says] of [[[8.6, 8.6, 8.6], '0:27'], [[8.4, 8.4, 8.4], '0:24'], [[8.6], '0:09']] as const) {
      expect(lengthClock(parts)).toBe(says);
      expect(mmss(totalMs(parts.map((l) => l * 1000)))).toBe(says);
    }
  });

  it('is never passed by where the player is', () => {
    expect(elapsedClock(25.2, [8.4, 8.4, 8.4])).toBe('0:24');
    expect(elapsedClock(12.2, [8.4, 8.4, 8.4])).toBe('0:12');
    // A length not known yet holds nothing back.
    expect(elapsedClock(5, [0])).toBe('0:05');
  });
});
