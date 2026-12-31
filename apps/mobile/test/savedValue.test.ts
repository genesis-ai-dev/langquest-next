import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Values this device keeps (storage/savedValue.ts), and the pages that read them: the passages opened
 * lately and the Bible chosen for a language. The kept value is read in a moment, not at once; what a
 * person does in that moment must not be lost to it, and an answer for one key must not land in another.
 */
const disk = vi.hoisted(() => ({
  kept: new Map<string, string>(),
  reads: [] as { key: string; answer: () => void; fail: () => void }[]
}));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: (key: string) => new Promise<string | null>((resolve, reject) => {
      disk.reads.push({ key, answer: () => resolve(disk.kept.get(key) ?? null), fail: () => reject(new Error('no storage')) });
    }),
    setItem: async (key: string, value: string) => { disk.kept.set(key, value); }
  }
}));
vi.mock('react', async () => (await import('./fakeReact')).fakeReact);

import { savedValue, TEXT, type Codec } from '../src/storage/savedValue';
import { useRecentPassages } from '../src/shell/useRecentPassages';
import { useChoice } from '../src/sources/useSourceChoice';
import { drawn } from './fakeReact';

vi.mock('../src/sources/useSources', () => ({ useSources: () => null }));

const LIST: Codec<string[]> = { read: (raw) => (raw ? JSON.parse(raw) as string[] : []), write: (v) => JSON.stringify(v) };
const settle = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
/** Storage answers every read asked for so far. */
const answerAll = async () => { for (const r of disk.reads.splice(0)) r.answer(); await settle(); };

beforeEach(() => { disk.kept.clear(); disk.reads.length = 0; });

describe('a value kept on this device', () => {
  it('is empty until it is read, then what was kept', async () => {
    disk.kept.set('k', '["a"]');
    const v = savedValue('k', LIST);
    v.load();
    expect(v.get()).toEqual({ value: [], loaded: false });
    await answerAll();
    expect(v.get()).toEqual({ value: ['a'], loaded: true });
  });

  it('keeps a change made before it was read, beside what was kept', async () => {
    disk.kept.set('k', '["a"]');
    const v = savedValue('k', LIST);
    v.load();
    v.change((list) => ['b', ...list]);
    expect(v.get().value).toEqual(['b']);
    expect(disk.kept.get('k')).toBe('["a"]');
    await answerAll();
    expect(v.get().value).toEqual(['b', 'a']);
    expect(disk.kept.get('k')).toBe('["b","a"]');
  });

  it('starts empty when what was kept cannot be read, or storage fails', async () => {
    disk.kept.set('bad', '{not json');
    const bad = savedValue('bad', LIST);
    bad.load();
    await answerAll();
    expect(bad.get()).toEqual({ value: [], loaded: true });
    const failed = savedValue('k', LIST);
    failed.load();
    for (const r of disk.reads.splice(0)) r.fail();
    await settle();
    expect(failed.get()).toEqual({ value: [], loaded: true });
  });

  it('is read once, tells who listens, and writes nothing for a change that changes nothing', async () => {
    const v = savedValue('k', TEXT);
    const heard = vi.fn();
    const stop = v.subscribe(heard);
    v.load();
    v.load();
    expect(disk.reads).toHaveLength(1);
    await answerAll();
    expect(heard).toHaveBeenCalledTimes(1);
    v.change((x) => x);
    expect(heard).toHaveBeenCalledTimes(1);
    expect(disk.kept.has('k')).toBe(false);
    v.change(() => 'x');
    expect(heard).toHaveBeenCalledTimes(2);
    expect(disk.kept.get('k')).toBe('x');
    stop();
    v.change(() => 'y');
    expect(heard).toHaveBeenCalledTimes(2);
  });
});

describe('passages opened lately', () => {
  it('keeps the earlier ones when a passage is opened before the list is read', async () => {
    disk.kept.set('recent:me:org', JSON.stringify([{ unitId: 'old', languageId: 'l', at: 1 }]));
    const page = drawn(() => useRecentPassages('me', 'org'), null);
    page.result().remember('new', 'l');
    await answerAll();
    expect(page.result().recent.list().map((r) => r.unitId)).toEqual(['new', 'old']);
    expect((JSON.parse(disk.kept.get('recent:me:org')!) as { unitId: string }[]).map((r) => r.unitId)).toEqual(['new', 'old']);
  });

  it('draws again when the list is read, and not when a passage is opened', async () => {
    const draw = vi.fn(() => useRecentPassages('me', 'org'));
    const page = drawn(draw, null);
    const first = page.result().recent;
    await answerAll();
    expect(page.result().recent).not.toBe(first);
    const before = draw.mock.calls.length;
    page.result().remember('a', 'l');
    page.result().remember('a', 'l');
    expect(draw.mock.calls.length).toBe(before);
    expect(page.result().recent.list()).toHaveLength(1);
  });
});

describe('the Bible chosen for a language', () => {
  it('is that language\'s own when the language changes under an open page', async () => {
    disk.kept.set('choice:one', 'bible-a');
    const page = drawn((key: string) => useChoice(key), 'choice:one');
    await answerAll();
    expect(page.result()[0]).toBe('bible-a');
    page.props('choice:two');
    expect(page.result()[0]).toBeNull();
    await answerAll();
    expect(page.result()[0]).toBeNull();
    page.result()[1]('bible-b');
    expect(page.result()[0]).toBe('bible-b');
    page.props('choice:one');
    expect(page.result()[0]).toBe('bible-a');
    expect(disk.kept.get('choice:one')).toBe('bible-a');
    expect(disk.kept.get('choice:two')).toBe('bible-b');
  });

  it('is chosen before the kept one is read, and stays', async () => {
    disk.kept.set('choice:three', 'bible-old');
    const page = drawn((key: string) => useChoice(key), 'choice:three');
    page.result()[1]('bible-new');
    await answerAll();
    expect(page.result()[0]).toBe('bible-new');
    expect(disk.kept.get('choice:three')).toBe('bible-new');
  });
});
