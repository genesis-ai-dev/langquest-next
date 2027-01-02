import { drawn } from './fakeReact';

/**
 * Tapping Join again when the first reply was lost (src/invites/useHeldInvite.ts). Why: after an hour the `join` function
 * answers that the join was used, by this same person. Read as an invite someone else used, the app sent them for another
 * invite, which makes a second account (LAN-780).
 */
const fake = vi.hoisted(() => ({ kept: new Map<string, string>(), answers: [] as string[], asked: [] as string[] }));

vi.mock('react', async () => (await import('./fakeReact')).fakeReact);
vi.mock('react-native', () => ({ AppState: { addEventListener: () => ({ remove: () => undefined }) } }));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: {
  getItem: async (k: string) => fake.kept.get(k) ?? null,
  setItem: async (k: string, v: string) => { fake.kept.set(k, v); },
  removeItem: async (k: string) => { fake.kept.delete(k); }
} }));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'join-1' }));
vi.mock('../src/server/auth', () => ({ setSession: async () => ({ data: {}, error: null }) }));
vi.mock('../src/diagnostics/report', () => ({ noteExpected: () => undefined, errorCode: () => undefined }));
vi.mock('../src/diagnostics/authDiag', () => ({ recordAuth: () => undefined, recordAuthFailure: () => undefined, since: () => 0 }));
vi.mock('../src/invites/invites', () => {
  class FunctionError extends Error { needsName = false; }
  return {
    FunctionError,
    redeemInvite: async () => { throw new Error('not signed in'); },
    joinByInvite: async (_token: string, joinId: string) => { fake.asked.push(joinId); throw new FunctionError(fake.answers.shift()); }
  };
});

const { useHeldInvite } = await import('../src/invites/useHeldInvite');
const settle = () => new Promise((r) => setTimeout(r, 0));

async function joinTwice(second: string) {
  fake.kept.clear();
  fake.asked.length = 0;
  fake.answers = ['Failed to send a request to the Edge Function', second];
  const joined = async () => undefined;
  const screen = drawn(() => useHeldInvite(null, joined), undefined);
  await settle();
  await screen.result().scan({ token: 'c'.repeat(64) });
  const lost = await screen.result().joinAsNew('Ana');
  const again = await screen.result().joinAsNew('Ana');
  return { lost, again, status: screen.result().status, held: screen.result().held };
}

describe('Join again after the first reply was lost', () => {
  it('after an hour: ask for a code to sign back in, never for a new invite', async () => {
    const { lost, again, status, held } = await joinTwice('This join was already used. Ask whoever invited you for a code to sign back in.');
    const words = 'This join was already used. Ask whoever invited you for a code to sign back in.';
    expect(lost?.message).toBe('Joining needs a connection. Your invite is saved on this device.');
    expect(again).toEqual({ message: words });
    expect(status).toEqual({ kind: 'dead', message: words });
    expect(held).toBeNull();
    expect(fake.asked).toEqual(['join-1', 'join-1']);
  });

  it('an invite someone else used meanwhile still says to ask for a new one', async () => {
    const { again } = await joinTwice('invite already used');
    expect(again).toEqual({ message: 'This invite has already been used. Ask for a new one.' });
  });
});
