import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A review being made is one state, kept as a draft on the phone (reviewing/useReviewState.ts, decision 127):
 * nothing copies it, so a draft that is read late never empties what was said meanwhile, and where you are is
 * kept with what you said, never alone.
 */
const store = vi.hoisted(() => ({ data: new Map<string, string>(), writes: 0, removes: 0, wait: null as Promise<void> | null }));
vi.mock('react', async () => (await import('./fakeReact')).fakeReact);
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (k: string) => { if (store.wait) await store.wait; return store.data.get(k) ?? null; },
    setItem: async (k: string, v: string) => { store.writes += 1; store.data.set(k, v); },
    removeItem: async (k: string) => { store.removes += 1; store.data.delete(k); }
  }
}));
vi.mock('../src/diagnostics/report', () => ({ reportError: () => undefined }));
vi.mock('../src/drafts/draftFailure', () => ({ draftWriteFailed: () => undefined }));

import { serializeDraft } from '../src/drafts/draftModel';
import { emptyReview, reviewDraftOf, type ReviewDraft } from '../src/reviewing/reviewDraft';
import { useReviewState } from '../src/reviewing/useReviewState';
import { drawn } from './fakeReact';

type P = Parameters<typeof useReviewState>[1];
const passage = (...takeIds: string[]) => {
  const versions = takeIds.map((takeId, i) => ({ takeId, n: i + 1 }));
  return { versions, latest: versions.at(-1) } as unknown as P;
};
interface Opened { key: string | null; p: P; opened?: string; asked?: string }
const open = (o: Opened) => drawn((x: Opened) => useReviewState(x.key, x.p, x.opened, x.asked), o);
const kept = (key = 'k') => { const raw = store.data.get(key); return raw ? (JSON.parse(raw) as { value: ReviewDraft }).value : null; };
const settle = async () => { await vi.advanceTimersByTimeAsync(1000); };

beforeEach(() => {
  vi.useFakeTimers();
  store.data.clear();
  store.writes = 0;
  store.removes = 0;
  store.wait = null;
});

describe('the review on the screen and its draft are one state', () => {
  it('writes nothing for where you are or what was played, and all of it once something is said', async () => {
    const page = open({ key: 'k', p: passage('t1') });
    await settle();
    page.result().change({ played: true });
    page.result().change({ stage: 'questions', qi: 1 });
    await settle();
    expect([store.writes, store.removes]).toEqual([0, 0]);
    expect(page.result().draft.status).toBe('idle');
    page.result().change((s) => ({ answers: { ...s.answers, q1: 'Yes' } }));
    expect(page.result().draft.status).toBe('saving');
    await settle();
    expect(page.result().draft.status).toBe('saved');
    expect(kept()).toMatchObject({ takeId: 't1', stage: 'questions', qi: 1, answers: { q1: 'Yes' }, played: true });
    // Taken back: nothing is said any more, so nothing is kept.
    page.result().change({ answers: {} });
    await settle();
    expect(kept()).toBeNull();
    expect(page.result().said.stage).toBe('questions');
  });

  it('keeps each change made at the same moment', async () => {
    const page = open({ key: 'k', p: passage('t1') });
    await settle();
    const { change } = page.result();
    change({ comment: 'Clear' });
    change((s) => ({ skipped: { ...s.skipped, q1: 'Not asked' } }));
    change((s) => ({ skipped: { ...s.skipped, q2: 'Nobody knew' } }));
    await settle();
    expect(kept()).toMatchObject({ comment: 'Clear', skipped: { q1: 'Not asked', q2: 'Nobody knew' } });
    expect(store.writes).toBe(1);
  });

  it('comes back as it was left, and opening it writes nothing', async () => {
    const left = reviewDraftOf({ ...emptyReview(undefined), stage: 'decide', comment: 'Good', people: 4 }, 't1', undefined)!;
    store.data.set('k', serializeDraft(left, 1000));
    const page = open({ key: 'k', p: passage('t1') });
    expect(page.result().said.comment).toBe('');
    await settle();
    expect(page.result().said).toMatchObject({ stage: 'decide', comment: 'Good', people: 4 });
    expect(page.result().draft).toMatchObject({ status: 'saved', restoredAt: 1000 });
    expect([store.writes, store.removes]).toEqual([0, 0]);
  });

  it('keeps what is said before the stored draft is read, and lets the stored one in when nothing was', async () => {
    const left = reviewDraftOf({ ...emptyReview(undefined), comment: 'Yesterday' }, 't1', undefined)!;
    store.data.set('k', serializeDraft(left, 1000));
    let read = () => undefined as void;
    store.wait = new Promise((r) => { read = r; });
    const said = open({ key: 'k', p: passage('t1') });
    const played = open({ key: 'k', p: passage('t1') });
    said.result().change({ comment: 'Today' });
    played.result().change({ played: true });
    read();
    await vi.advanceTimersByTimeAsync(0);
    expect(said.result().said.comment).toBe('Today');
    expect(played.result().said.comment).toBe('Yesterday');
  });

  it('starts fresh when the version it was about is gone, and forgets that draft', async () => {
    const left = reviewDraftOf({ ...emptyReview(undefined), comment: 'About the old one' }, 'gone', undefined)!;
    store.data.set('k', serializeDraft(left, 1000));
    const page = open({ key: 'k', p: passage('t1') });
    await settle();
    expect(page.result().said).toEqual(emptyReview(undefined));
    expect(kept()).toBeNull();
    expect(page.result().draft.status).toBe('idle');
  });

  it('stays on the version it is about when a newer one arrives', async () => {
    const left = reviewDraftOf({ ...emptyReview(undefined), comment: 'Good' }, 't1', undefined)!;
    store.data.set('k', serializeDraft(left, 1000));
    const page = open({ key: 'k', p: passage('t1', 't2') });
    await settle();
    expect(page.result().about?.takeId).toBe('t1');
    expect(page.result().said.takeId).toBe('t1');
  });

  it('hears the version a request asked about, until another is chosen', async () => {
    const page = open({ key: 'k', p: passage('t1', 't2', 't3'), asked: 't2' });
    await settle();
    expect(page.result().about?.takeId).toBe('t2');
    page.result().change({ takeId: 't1' });
    await settle();
    expect(page.result().about?.takeId).toBe('t1');
    expect(kept()).toMatchObject({ takeId: 't1' });
  });

  it('is not written while the passage loads, and forgotten once sent', async () => {
    const page = open({ key: null, p: undefined });
    await settle();
    expect(page.result().draft.loaded).toBe(true);
    page.props({ key: 'k', p: passage('t1') });
    await settle();
    page.result().change({ comment: 'Good' });
    await settle();
    expect(kept()).not.toBeNull();
    await page.result().draft.clear();
    await settle();
    expect(kept()).toBeNull();
  });

  it('writes what is waiting when the screen closes', async () => {
    const page = open({ key: 'k', p: passage('t1') });
    await settle();
    page.result().change({ place: 'Juba' });
    page.close();
    await vi.advanceTimersByTimeAsync(0);
    expect(kept()).toMatchObject({ place: 'Juba' });
  });
});
