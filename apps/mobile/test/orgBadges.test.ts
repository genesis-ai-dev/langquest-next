import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  session: null as object | null,
  listener: null as ((e: string, s: object | null) => void) | null,
  asked: [] as string[][],
  expected: [] as string[],
}));

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async () => null, setItem: async () => undefined },
}));
vi.mock('../src/diagnostics/report', () => ({ noteExpected: (where: string) => { state.expected.push(where); } }));
vi.mock('../src/server/auth', () => ({
  currentSession: async () => state.session,
  onAuthChange: (l: (e: string, s: object | null) => void) => { state.listener = l; return () => { state.listener = null; }; },
}));
vi.mock('../src/server/verification', () => ({
  orgBadges: async (ids: string[]) => {
    state.asked.push([...ids]);
    return { data: [{ org_id: ids[0], domain: 'example.org', granted_at: '2026-01-01' }], error: null };
  },
}));

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// LAN-375: the blue check was asked of the server before sign-in finished, and refused.
describe('blue checks while signing in', () => {
  beforeEach(() => { state.asked.length = 0; state.expected.length = 0; });
  it('does not ask without a session, and asks once the person is signed in', async () => {
    const { refreshOrgBadges, orgBadgeOf } = await import('../src/verified/orgBadges');
    refreshOrgBadges(['org-1']);
    await wait(150);
    expect(state.asked).toEqual([]);
    expect(state.expected).toEqual([]);
    expect(state.listener).not.toBeNull();
    state.session = {};
    state.listener!('SIGNED_IN', state.session);
    await wait(50);
    expect(state.asked).toEqual([['org-1']]);
    expect(orgBadgeOf('org-1')?.domain).toBe('example.org');
  });
});
