import { beforeEach, describe, expect, it, vi } from 'vitest';

// The library's shared items, read a page at a time (src/server/library.ts `allSharedItems`):
// one call answers at most 200, and the library shares more than that of open Bibles.
const fake = {
  total: 0, failAt: -1, failError: { message: 'offline', code: '' } as { message: string; code: string; details?: string },
  calls: [] as { p_limit: number; p_offset: number }[]
};

vi.mock('../src/server/supabase', () => ({
  supabase: {
    rpc: async (fn: string, args: { p_kind: string; p_limit: number; p_offset: number }) => {
      if (fn !== 'library_shared_items') throw new Error(fn);
      fake.calls.push({ p_limit: args.p_limit, p_offset: args.p_offset });
      if (fake.calls.length - 1 === fake.failAt) return { data: null, error: fake.failError };
      const n = Math.max(0, Math.min(args.p_limit, fake.total - args.p_offset));
      return { data: Array.from({ length: n }, (_, i) => ({ item_id: `item-${args.p_offset + i}` })), error: null };
    }
  }
}));

const { allSharedItems, SHARED_PAGE } = await import('../src/server/library');

describe('every shared item of a kind', () => {
  beforeEach(() => { fake.total = 0; fake.failAt = -1; fake.failError = { message: 'offline', code: '' }; fake.calls = []; });

  it('reads past the first 200, a page at a time, until a page comes back short', async () => {
    fake.total = 443;
    const { data, error } = await allSharedItems('material');
    expect(error).toBeNull();
    expect(data).toHaveLength(443);
    expect(new Set((data as { item_id: string }[]).map((r) => r.item_id)).size).toBe(443);
    expect(fake.calls).toEqual([0, 200, 400].map((p_offset) => ({ p_limit: SHARED_PAGE, p_offset })));
  });

  it('asks once more when the last page is exactly full, and once for a short list', async () => {
    fake.total = 400;
    expect((await allSharedItems('material')).data).toHaveLength(400);
    expect(fake.calls).toHaveLength(3);
    fake.calls = [];
    fake.total = 12;
    expect((await allSharedItems('labels')).data).toHaveLength(12);
    expect(fake.calls).toHaveLength(1);
  });

  it('fails the whole read when a page fails, so a list cut short is never kept as the whole', async () => {
    fake.total = 443;
    fake.failAt = 1;
    expect(await allSharedItems('material')).toEqual({ data: null, error: { message: 'offline' } });
  });

  it('keeps the server\'s code with a refusal, so a fault record can say why', async () => {
    fake.total = 12;
    fake.failAt = 0;
    fake.failError = { message: 'sign in required', code: '42501', details: '' };
    expect(await allSharedItems('labels')).toEqual({ data: null, error: { message: 'sign in required', code: '42501' } });
  });
});
