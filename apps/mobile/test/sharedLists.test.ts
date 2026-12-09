/**
 * What other organizations share, one list per kind (src/library/sharedLists.ts): hooks asking for
 * the same list at once share one read. New language asked for some kinds three times as it opened,
 * and on a slow Android tablet its six steps came 8 s after the tap (2026-12-09).
 */
const fake = vi.hoisted(() => ({
  storage: new Map<string, string>(),
  getItem: vi.fn<(k: string) => Promise<string | null>>(),
  all: vi.fn<(kind: string) => Promise<{ data: unknown[] | null; error: { message: string } | null }>>()
}));

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: fake.getItem,
    setItem: async (k: string, v: string) => { fake.storage.set(k, v); },
    removeItem: async (k: string) => { fake.storage.delete(k); }
  }
}));
vi.mock('../src/diagnostics/report', () => ({ noteExpected: vi.fn() }));
vi.mock('../src/server/library', () => ({ allSharedItems: fake.all }));

const row = (org: string, item: string) => ({ org_id: org, item_id: item, kind: 'template', name: item, latest_hash: `h-${item}` });

async function lists() {
  vi.resetModules();
  return import('../src/library/sharedLists');
}

/** Lets the writes after a read finish. */
const settle = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

beforeEach(() => {
  fake.storage.clear();
  fake.getItem.mockReset();
  fake.getItem.mockImplementation(async (k) => fake.storage.get(k) ?? null);
  fake.all.mockReset();
});

describe('a kind\'s shared list', () => {
  it('reads asking at once share one server read, without the organization\'s own items, and keep it for offline', async () => {
    const { serverSharedList } = await lists();
    fake.all.mockResolvedValue({ data: [row('org1', 'mine'), row('org2', 'theirs')], error: null });
    fake.storage.set('library-shared-teammate:template', '1');
    const [a, b, c] = await Promise.all([serverSharedList('template', 'org1'), serverSharedList('template', 'org1'), serverSharedList('template', 'org1')]);
    expect(fake.all).toHaveBeenCalledTimes(1);
    expect(a.map((r) => r.item_id)).toEqual(['theirs']);
    expect(b).toBe(a);
    expect(c).toBe(a);
    await settle();
    expect(JSON.parse(fake.storage.get('library-shared:template')!)).toHaveLength(1);
    // The server's list replaces a teammate's rows (review item 9).
    expect(fake.storage.has('library-shared-teammate:template')).toBe(false);
  });

  it('asks again once a read has ended, and apart for another kind or organization', async () => {
    const { serverSharedList } = await lists();
    fake.all.mockResolvedValue({ data: [row('org2', 'theirs')], error: null });
    await serverSharedList('template', 'org1');
    await Promise.all([serverSharedList('template', 'org1'), serverSharedList('flow', 'org1'), serverSharedList('template', 'org2')]);
    expect(fake.all).toHaveBeenCalledTimes(4);
  });

  it('a failure reaches every read waiting on it, and the next read asks again', async () => {
    const { serverSharedList } = await lists();
    fake.all.mockResolvedValueOnce({ data: null, error: { message: 'offline' } });
    const both = await Promise.allSettled([serverSharedList('material', 'org1'), serverSharedList('material', 'org1')]);
    expect(both.map((r) => r.status)).toEqual(['rejected', 'rejected']);
    expect(fake.all).toHaveBeenCalledTimes(1);
    fake.all.mockResolvedValueOnce({ data: [row('org2', 'bible')], error: null });
    expect(await serverSharedList('material', 'org1')).toHaveLength(1);
  });

  it('the list kept on this phone is read once for every read asking at once, and is null when there is none', async () => {
    const { keptSharedList } = await lists();
    fake.storage.set('library-shared:names', JSON.stringify([row('org2', 'names')]));
    const [a, b] = await Promise.all([keptSharedList('names'), keptSharedList('names')]);
    expect(fake.getItem).toHaveBeenCalledTimes(1);
    expect(a).toHaveLength(1);
    expect(b).toBe(a);
    expect(await keptSharedList('flow')).toBeNull();
  });
});
