import { drawn } from './fakeReact';

/**
 * The one redeemer and Join (src/invites/useHeldInvite.ts), from the hook to the calls to the server. Why: when the reply
 * to Join is lost, only the join id the phone saved makes the next tap the same person. A new id makes a second account,
 * and an invite let go too early leaves the person outside the team (LAN-615). React, the phone's storage and the server
 * are stood in; the rules, the invite's store and the reading of a refusal are the app's own.
 */
const fake = vi.hoisted(() => ({
  kept: new Map<string, string>(),
  /** Each call to the server, with what the phone had saved when it was made. */
  joins: [] as { requestId: string; name?: string; saved: { joinId?: string } | null }[],
  redeems: [] as { token: string; saved: { claim?: unknown } | null }[],
  joinReply: (() => ({})) as () => unknown,
  redeemReply: (() => ({})) as () => unknown,
  toFront: new Set<(state: string) => void>(),
  ids: 0
}));
const saved = vi.hoisted(() => () => JSON.parse(fake.kept.get('held-invite') ?? 'null'));

vi.mock('react', async () => (await import('./fakeReact')).fakeReact);
vi.mock('react-native', () => ({ AppState: { addEventListener: (_: string, l: (state: string) => void) => {
  fake.toFront.add(l);
  return { remove: () => fake.toFront.delete(l) };
} } }));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: {
  getItem: async (k: string) => fake.kept.get(k) ?? null,
  setItem: async (k: string, v: string) => { fake.kept.set(k, v); },
  removeItem: async (k: string) => { fake.kept.delete(k); }
} }));
// Another id each time it is asked, as on a phone: the same id twice then means the app kept it.
vi.mock('expo-crypto', () => ({ randomUUID: () => `join-${++fake.ids}` }));
vi.mock('../src/server/auth', () => ({ setSession: async () => ({ data: { user: { id: 'ana' } }, error: null }) }));
vi.mock('../src/server/account', () => ({ profileNames: async () => ({ data: [] }) }));
vi.mock('../src/verified/orgBadges', () => ({ learnOrgBadge: () => undefined }));
vi.mock('../src/diagnostics/report', () => ({ noteExpected: () => undefined, errorCode: () => undefined }));
vi.mock('../src/diagnostics/authDiag', () => ({ recordAuth: () => undefined, recordAuthFailure: () => undefined, since: () => 0 }));
vi.mock('../src/server/invites', () => ({
  invokeFunction: async (_: string, body: { requestId: string; name?: string }) => {
    fake.joins.push({ requestId: body.requestId, name: body.name, saved: saved() });
    return fake.joinReply();
  },
  redeemInvite: async (token: string) => { fake.redeems.push({ token, saved: saved() }); return fake.redeemReply(); }
}));

const { useHeldInvite } = await import('../src/invites/useHeldInvite');

const TOKEN = 'c'.repeat(64);
const NO_SIGNAL = { data: null, error: { name: 'FunctionsFetchError', message: 'Failed to send a request to the Edge Function' } };
const SIGNED_IN = { data: { session: { access_token: 'a', refresh_token: 'r' }, orgId: 'org-1', signInName: 'ana123' }, error: null };
const JOINED = { data: 'org-1', error: null, status: 200 };
const refusal = (message: string, status: number) => ({ data: null, error: { message }, status });
/** Every app a test opened, closed after it also when it fails: one left open would join in the next test. */
const opened: { close: () => void }[] = [];
const settle = () => vi.advanceTimersByTimeAsync(0);

/** The app opened on this phone, as `actorId` or signed out. */
async function open(actorId: string | null) {
  const joined = vi.fn(async (_orgId: string) => undefined);
  const app = drawn((who: string | null) => useHeldInvite(who, joined), actorId);
  opened.push(app);
  await settle();
  return { app, joined };
}

beforeEach(() => {
  vi.useFakeTimers();
  fake.kept.clear();
  fake.toFront.clear();
  fake.joins = [];
  fake.redeems = [];
  fake.ids = 0;
  fake.joinReply = () => SIGNED_IN;
  fake.redeemReply = () => JOINED;
});
afterEach(() => {
  for (const app of opened.splice(0)) app.close();
  vi.useRealTimers();
});

describe('Join as a new person, when the reply is lost', () => {
  it('the second try sends the join id of the first, which the phone saved before it asked', async () => {
    const { app } = await open(null);
    await app.result().scan({ token: TOKEN });
    fake.joinReply = () => NO_SIGNAL;
    expect(await app.result().joinAsNew('Ana')).toEqual({ message: 'Joining needs a connection. Your invite is saved on this device.' });
    fake.joinReply = () => SIGNED_IN;
    expect(await app.result().joinAsNew('Ana')).toBeNull();
    expect(fake.joins.map((j) => j.requestId)).toEqual(['join-1', 'join-1']);
    expect(fake.joins[0]!.saved?.joinId).toBe('join-1');
  });

  it('the app closed between the two tries: still the same join id', async () => {
    const before = await open(null);
    await before.app.result().scan({ token: TOKEN });
    fake.joinReply = () => NO_SIGNAL;
    await before.app.result().joinAsNew('Ana');
    before.app.close();
    const after = await open(null);
    await after.app.result().joinAsNew('Ana');
    expect(fake.joins.map((j) => j.requestId)).toEqual(['join-1', 'join-1']);
  });
});

describe('the held invite joins the account signed in', () => {
  /** An invite the next account to sign in here joins with, and that account signed in. */
  async function signedIn() {
    const { app, joined } = await open(null);
    await app.result().scan({ token: TOKEN });
    await app.result().choose('next-account');
    app.props('ana');
    await settle();
    return { app, joined };
  }

  it('joined: the organization opens once, and the invite is let go', async () => {
    const { app, joined } = await signedIn();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(joined.mock.calls).toEqual([['org-1']]);
    expect(fake.redeems).toHaveLength(1);
    expect(saved()).toBeNull();
    expect(fake.kept.get('joined:ana')).toBe('1');
    expect(app.result().status).toEqual({ kind: 'idle' });
  });

  it('not reached: the invite stays, for that account only, and is tried again after 30 seconds', async () => {
    fake.redeemReply = () => refusal('TypeError: Network request failed', 0);
    const { app, joined } = await signedIn();
    expect(fake.redeems[0]!.saved?.claim).toEqual({ kind: 'account', actorId: 'ana' });
    expect(app.result().status).toEqual({ kind: 'waiting' });
    expect(saved()).toMatchObject({ token: TOKEN, claim: { kind: 'account', actorId: 'ana' } });
    // Someone else on the same phone does not join with it.
    app.props('ben');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fake.redeems).toHaveLength(1);
    app.props('ana');
    await settle();
    expect(fake.redeems).toHaveLength(2);
    fake.redeemReply = () => JOINED;
    await vi.advanceTimersByTimeAsync(29_000);
    expect(fake.redeems).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(fake.redeems).toHaveLength(3);
    expect(joined.mock.calls).toEqual([['org-1']]);
    expect(saved()).toBeNull();
  });

  it('not reached: the app coming back to the front tries at once', async () => {
    fake.redeemReply = () => refusal('TypeError: Network request failed', 0);
    const { app, joined } = await signedIn();
    fake.redeemReply = () => JOINED;
    for (const l of [...fake.toFront]) l('active');
    await settle();
    expect(fake.redeems).toHaveLength(2);
    expect(joined).toHaveBeenCalledTimes(1);
  });

  it('refused for good: the invite is let go, the reason is said, and it is not tried again', async () => {
    fake.redeemReply = () => refusal('invite expired', 400);
    const { app, joined } = await signedIn();
    expect(app.result().status).toEqual({ kind: 'dead', message: 'This invite has expired. Ask for a new one.' });
    expect(saved()).toBeNull();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(fake.redeems).toHaveLength(1);
    expect(joined).not.toHaveBeenCalled();
  });
});
