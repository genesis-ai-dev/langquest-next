import { beforeEach, describe, expect, it, vi } from 'vitest';

const storage = vi.hoisted(() => new Map<string, string>());
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (k: string) => storage.get(k) ?? null, setItem: async (k: string, v: string) => { storage.set(k, v); },
    removeItem: async (k: string) => { storage.delete(k); }
  }
}));
vi.mock('../src/diagnostics/report', () => ({ noteExpected: () => undefined }));

import { clearJoinList, noteJoinList, readJoinList } from '../src/nearby/joinList';

// A join offline whose download list is still to show on the newcomer's Map (docs/offline-content-plan.md section 7).

beforeEach(() => storage.clear());

describe('the list a join still owes', () => {
  it('keeps the passages given until the list is answered, for that language only', async () => {
    await noteJoinList('org', 'luk', ['u1', 'u2']);
    expect(await readJoinList('org', 'luk')).toEqual(['u1', 'u2']);
    expect(await readJoinList('org', 'act')).toBeNull();
    await clearJoinList('org', 'luk');
    expect(await readJoinList('org', 'luk')).toBeNull();
  });

  it('owes none for a join that gave no passages, or for what does not read', async () => {
    await noteJoinList('org', 'luk', []);
    expect(storage.size).toBe(0);
    storage.set('join-list:org/luk', '{"not":"a list"}');
    expect(await readJoinList('org', 'luk')).toBeNull();
    storage.set('join-list:org/luk', 'not json');
    expect(await readJoinList('org', 'luk')).toBeNull();
    storage.set('join-list:org/luk', JSON.stringify(['u1', 7, '']));
    expect(await readJoinList('org', 'luk')).toEqual(['u1']);
  });
});
