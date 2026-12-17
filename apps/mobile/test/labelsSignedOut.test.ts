import { beforeEach, describe, expect, it, vi } from 'vitest';
import { errorCode } from '../src/diagnostics/errorCode';

/**
 * The library's names in the app's language, asked of the server only with a session
 * (labels.ts, decision 195). Why these tests: on 2026-12-16 a new team's four phones each
 * recorded a `library labels` fault with no code. Each was the server refusing a phone that
 * was not signed in yet (`sign in required`, 42501, HTTP 401 at the same seconds), and the
 * app had dropped the server's code, so the record could not say why.
 */

const fake = vi.hoisted(() => ({
  calls: 0, error: null as { message: string; code?: string } | null, noted: [] as { where: string; error: unknown }[]
}));

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async () => null, setItem: async () => undefined, multiSet: async () => undefined, removeItem: async () => undefined }
}));
vi.mock('../src/diagnostics/report', () => ({ noteExpected: (where: string, error: unknown) => { fake.noted.push({ where, error }); } }));
vi.mock('../src/server/library', () => ({
  allSharedItems: async () => { fake.calls++; return fake.error ? { data: null, error: fake.error } : { data: [], error: null }; }
}));
vi.mock('../src/library/docStore', () => ({ loadDocs: async () => new Map() }));

beforeEach(() => {
  fake.calls = 0;
  fake.error = null;
  fake.noted = [];
  vi.resetModules();
});

describe('library names and the sign-in', () => {
  it('a phone not signed in reads only its kept names, and asks the server once it signs in', async () => {
    const { loadLabels } = await import('../src/library/labels');
    await loadLabels('o1', 'fra', false);
    await loadLabels('o1', 'fra', false);
    expect(fake.calls).toBe(0);
    expect(fake.noted).toEqual([]);
    await loadLabels('o1', 'fra', true);
    expect(fake.calls).toBe(1);
    // Once read, the same session does not ask again.
    await loadLabels('o1', 'fra', true);
    expect(fake.calls).toBe(1);
  });

  it('a refusal keeps the server\'s code in the record, and the next try asks again', async () => {
    const { loadLabels } = await import('../src/library/labels');
    fake.error = { message: 'sign in required', code: '42501' };
    await loadLabels('o1', 'fra', true);
    expect(fake.noted.map((n) => n.where)).toEqual(['library labels']);
    expect(errorCode(fake.noted[0]!.error)).toBe('42501');
    fake.error = null;
    await loadLabels('o1', 'fra', true);
    expect(fake.calls).toBe(2);
  });

  it('a read that never reached the server still says offline', async () => {
    const { loadLabels } = await import('../src/library/labels');
    fake.error = { message: 'TypeError: Network request failed' };
    await loadLabels('o1', 'fra', true);
    expect(errorCode(fake.noted[0]!.error)).toBe('offline');
  });
});
