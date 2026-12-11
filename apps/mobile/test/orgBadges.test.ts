/**
 * Blue checks (verified/orgBadges.ts, decisions.md 173 as amended 2026-12-10). Why these tests:
 * org_badges answers signed-in people only, and the card after scanning an invite asked it for a
 * newcomer with no sign-in, so the server refused every one (42501) and no check showed there.
 */
const fake = vi.hoisted(() => ({
  storage: new Map<string, string>(),
  session: null as { access_token: string } | null,
  asked: [] as string[][],
  noted: [] as string[],
  answer: [] as { org_id: string; domain: string; granted_at: string }[]
}));

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (k: string) => fake.storage.get(k) ?? null,
    setItem: async (k: string, v: string) => { fake.storage.set(k, v); }
  }
}));
vi.mock('../src/server/auth', () => ({ currentSession: async () => fake.session }));
vi.mock('../src/server/verification', () => ({
  orgBadges: async (ids: readonly string[]) => {
    fake.asked.push([...ids]);
    return fake.session ? { data: fake.answer, error: null } : { data: null, error: { message: 'permission denied', code: '42501', details: null, hint: null } };
  }
}));
vi.mock('../src/diagnostics/report', () => ({ noteExpected: (where: string) => { fake.noted.push(where); } }));

type Badges = typeof import('../src/verified/orgBadges');

/** The store as a fresh start loads it. */
async function fresh(): Promise<Badges> {
  vi.resetModules();
  return import('../src/verified/orgBadges');
}

/** Long enough for a batched ask (60 ms) and its answer. */
const settle = () => new Promise((r) => setTimeout(r, 120));

beforeEach(() => {
  fake.storage.clear();
  fake.session = null;
  fake.asked.length = 0;
  fake.noted.length = 0;
  fake.answer = [{ org_id: 'org-a', domain: 'example.org', granted_at: '2026-12-01T00:00:00Z' }];
});

describe('blue checks', () => {
  it('asks nothing without a sign-in, and asks once there is one', async () => {
    const b = await fresh();
    b.refreshOrgBadges(['org-a']);
    await settle();
    expect(fake.asked).toEqual([]);
    expect(fake.noted).toEqual([]);
    expect(b.orgBadgeOf('org-a')).toBeNull();
    fake.session = { access_token: 't' };
    b.refreshOrgBadges(['org-b']);
    await settle();
    // The id that waited goes with the next ask.
    expect(fake.asked).toEqual([['org-a', 'org-b']]);
    expect(b.orgBadgeOf('org-a')).toEqual({ domain: 'example.org', grantedAt: '2026-12-01T00:00:00Z' });
  });

  it('shows a check an invite\'s preview gave, and does not ask for it', async () => {
    const b = await fresh();
    b.learnOrgBadge('org-a', { domain: 'example.org', grantedAt: '2026-12-01T00:00:00Z' });
    b.refreshOrgBadges(['org-a']);
    fake.session = { access_token: 't' };
    await settle();
    expect(b.orgBadgeOf('org-a')).toEqual({ domain: 'example.org', grantedAt: '2026-12-01T00:00:00Z' });
    expect(fake.asked).toEqual([]);
    // Kept on the phone, as an asked check is.
    expect(JSON.parse(fake.storage.get('org-badges-v1') ?? '{}')['org-a'].badge.domain).toBe('example.org');
  });

  it('keeps "no check" from a preview as an answer too', async () => {
    const b = await fresh();
    b.learnOrgBadge('org-a', null);
    fake.session = { access_token: 't' };
    b.refreshOrgBadges(['org-a']);
    await settle();
    expect(b.orgBadgeOf('org-a')).toBeNull();
    expect(fake.asked).toEqual([]);
  });
});
