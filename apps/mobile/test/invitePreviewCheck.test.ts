/**
 * The card after scanning an invite takes its blue check from the invite's preview
 * (invites/invites.ts `previewInvite`, decisions.md 173 as amended 2026-12-10): a newcomer has no
 * sign-in to ask org_badges with.
 */
const fake = vi.hoisted(() => ({ answer: null as unknown, learnt: [] as [string, unknown][] }));

vi.mock('../src/server/invites', () => ({ previewInvite: async () => ({ data: fake.answer, error: null }) }));
vi.mock('../src/server/account', () => ({ profileNames: async () => ({}) }));
vi.mock('expo-crypto', () => ({}));
vi.mock('../src/diagnostics/report', () => ({ noteExpected: () => undefined }));
vi.mock('../src/verified/orgBadges', () => ({ learnOrgBadge: (orgId: string, badge: unknown) => { fake.learnt.push([orgId, badge]); } }));

const { previewInvite } = await import('../src/invites/invites');

beforeEach(() => { fake.learnt.length = 0; });

describe('an invite\'s preview and its blue check', () => {
  it('gives the store the check, or that there is none', async () => {
    fake.answer = { status: 'ok', orgId: 'org-a', orgName: 'A', verified: { domain: 'example.org', grantedAt: '2026-12-01T00:00:00Z' } };
    await previewInvite('a'.repeat(64));
    fake.answer = { status: 'ok', orgId: 'org-b', orgName: 'B', verified: null };
    await previewInvite('b'.repeat(64));
    expect(fake.learnt).toEqual([['org-a', { domain: 'example.org', grantedAt: '2026-12-01T00:00:00Z' }], ['org-b', null]]);
  });

  it('says nothing for a server that does not send it, or an invite not found', async () => {
    fake.answer = { status: 'ok', orgId: 'org-a', orgName: 'A' };
    await previewInvite('a'.repeat(64));
    fake.answer = { status: 'not_found' };
    await previewInvite('c'.repeat(64));
    expect(fake.learnt).toEqual([]);
  });
});
