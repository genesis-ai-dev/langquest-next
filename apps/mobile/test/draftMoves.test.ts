// A study note's draft was kept by its part's place; it is kept by the part's words now, and one from before moves over.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readDraft } from '../src/drafts/keptDraft';

const { kept } = vi.hoisted(() => ({ kept: new Map<string, string>() }));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: {
  getItem: async (k: string) => kept.get(k) ?? null,
  setItem: async (k: string, v: string) => { kept.set(k, v); },
  removeItem: async (k: string) => { kept.delete(k); }
} }));

describe('a draft kept under another key before', () => {
  beforeEach(() => kept.clear());

  it('moves to its key once', async () => {
    kept.set('old', 'half an answer');
    expect(await readDraft('new', 'old')).toBe('half an answer');
    expect([...kept]).toEqual([['new', 'half an answer']]);
  });

  it('never replaces what is under its key', async () => {
    kept.set('old', 'older').set('new', 'newer');
    expect(await readDraft('new', 'old')).toBe('newer');
    expect(kept.get('old')).toBe('older');
  });

  it('is nothing when neither has one', async () => {
    expect(await readDraft('new', 'old')).toBeNull();
    expect(await readDraft('new')).toBeNull();
  });
});
