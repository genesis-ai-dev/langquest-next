import { describe, expect, it, vi } from 'vitest';
import { keepVideoPlaces } from '../worker/tutorialPlaces';

// Where each tutorial video is, kept every ten minutes for the slider on the ops dashboard's map
// (docs/decisions/2026-12-22-drag-the-video-map-through-the-last-72-hours.md).

const service = (answer: { data: unknown; error: unknown }) => ({ rpc: vi.fn(async () => answer) });
const lines = (places: () => Promise<[string, string, string][] | null>) => ({ lines: async () => [], places });

describe('keepVideoPlaces', () => {
  it('hands the dashboard\'s answer to the database, and says how many videos moved', async () => {
    const s = service({ data: 3, error: null });
    expect(await keepVideoPlaces(lines(async () => [['a', 'en', 'lyo']]), s as never)).toBe(3);
    expect(s.rpc).toHaveBeenCalledWith('ops_tutorial_places_note', { p_places: [['a', 'en', 'lyo']] });
  });

  it('writes nothing without the dashboard, before it has the call, or when it could not read the videos', async () => {
    const s = service({ data: 0, error: null });
    expect(await keepVideoPlaces(undefined, s as never)).toBe(0);
    expect(await keepVideoPlaces({ lines: async () => [] }, s as never)).toBe(0);
    expect(await keepVideoPlaces(lines(async () => null), s as never)).toBe(0);
    expect(await keepVideoPlaces(lines(async () => []), s as never)).toBe(0);
    expect(s.rpc).not.toHaveBeenCalled();
  });

  it('fails when the database refuses, so the tick reports it', async () => {
    await expect(keepVideoPlaces(lines(async () => [['a', 'en', 'n']]), service({ data: null, error: new Error('no') }) as never)).rejects.toThrow('no');
  });
});
