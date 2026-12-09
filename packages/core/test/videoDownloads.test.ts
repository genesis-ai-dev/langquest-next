import { videoDownloadsOf } from '../src';

describe('whether phones download videos', () => {
  it('is never until an admin chooses (Caleb, 2026-12-09)', () => {
    expect(videoDownloadsOf(undefined)).toBe('never');
    expect(videoDownloadsOf(null)).toBe('never');
    expect(videoDownloadsOf({})).toBe('never');
  });

  it('is what the admin chose', () => {
    for (const value of ['always', 'never', 'person'] as const) {
      expect(videoDownloadsOf({ videoDownloads: { value, hlc: '0' as never, eventId: 'e' } })).toBe(value);
    }
  });
});
