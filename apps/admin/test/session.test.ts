import { describe, expect, it } from 'vitest';
import { page } from '../src/page';
import { SESSION_LOGIC } from '../../../server/dashboardSession';

interface Session { access_token: string; refresh_token: string; expires_at: number }
interface Answer { status: number; body: unknown }
type Token = () => Promise<string | null>;
interface Tab { read: () => Session | null; keep: (s: Session) => void; drop: () => void; refuse: (t: string) => void; end: () => Session | null; ask: () => Promise<boolean>; alone: <V>(work: () => Promise<V>) => Promise<V> }
interface Channel { postMessage: (m: unknown) => void; onmessage: ((e: { data: unknown }) => void) | null }
interface Store { getItem: (k: string) => string | null; setItem: (k: string, v: string) => void; removeItem: (k: string) => void }
const logic = new Function(`${SESSION_LOGIC}; return { tabSession, sessionTokens, renewalRefused };`)() as {
  tabSession: (o: {
    shared: Store; own: Store; now: () => number; key: string; channel: Channel | null; locks: unknown; wait: (ms: number) => Promise<void>; opened: () => void; ended: () => void;
  }) => Tab;
  sessionTokens: (o: { tab: Tab; borrowed: () => string | null; now: () => number; post: (refreshToken: string) => Promise<Answer> }) => Token;
  renewalRefused: (status: number) => boolean;
};

const NOW = 1_800_000_000_000;

function store(first: string | null = null): Store & { text: () => string | null } {
  let text = first;
  return { getItem: () => text, setItem: (_k, v) => { text = v; }, removeItem: () => { text = null; }, text: () => text };
}

/** One browser: its tabs share one store and one lock, and hear each other (structured copies, never themselves). */
function browser(clock: { now: number } = { now: NOW }) {
  const shared = store();
  const channels: Channel[] = [];
  let held: Promise<unknown> = Promise.resolve();
  const locks = {
    request: (_name: string, _opts: unknown, work: () => Promise<unknown>) => {
      const run = held.then(work);
      held = run.catch(() => undefined);
      return run;
    }
  };
  return {
    /**
     * Opens a tab, with what an older page left in its own store; one whose `heard.asleep` is true hears
     * nothing, as a tab the browser put to sleep.
     */
    open(first: Session | null = null) {
      const own = store(first && JSON.stringify(first));
      const heard = { opened: 0, ended: 0, asleep: false };
      const channel: Channel = {
        onmessage: null,
        postMessage: (m) => { const data = JSON.parse(JSON.stringify(m)) as unknown; for (const c of channels) if (c !== channel) c.onmessage?.({ data }); }
      };
      const tab = logic.tabSession({
        shared, own, now: () => clock.now, key: 'k', channel, locks, wait: () => new Promise((r) => setTimeout(r, 5)),
        opened: () => { heard.opened += 1; }, ended: () => { heard.ended += 1; }
      });
      const hear = channel.onmessage;
      channel.onmessage = (e) => { if (!heard.asleep) hear?.(e); };
      channels.push(channel);
      const session = (text: string | null) => (text ? (JSON.parse(text) as Session) : null);
      return { tab, heard, stored: () => session(shared.text() ?? own.text()), kept: () => session(shared.text()) };
    }
  };
}

/** A tab whose session runs out in `leftMs`, and a renewal that answers `answer` once `release` is called. */
function tab(leftMs: number, answer: () => Promise<Answer>) {
  const one = browser().open({ access_token: 'old-access', refresh_token: 'old-refresh', expires_at: (NOW + leftMs) / 1000 });
  const posts: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  const token = logic.sessionTokens({
    tab: one.tab, borrowed: () => null, now: () => NOW,
    post: async (refreshToken) => { posts.push(refreshToken); await gate; return answer(); }
  });
  return { token, posts, release, stored: one.stored };
}

const renewed: () => Promise<Answer> = async () => ({ status: 200, body: { access_token: 'new-access', refresh_token: 'new-refresh', expires_at: (NOW + 3_600_000) / 1000 } });

describe('the dashboard keeps its sign-in live', () => {
  it('renews once when twenty reads ask at the same time, and gives each of them the new token', async () => {
    const t = tab(30_000, renewed);
    const asks = Array.from({ length: 20 }, () => t.token());
    t.release();
    expect(await Promise.all(asks)).toEqual(Array(20).fill('new-access'));
    expect(t.posts).toEqual(['old-refresh']);
    expect(t.stored()?.refresh_token).toBe('new-refresh');
  });

  it('asks Auth nothing while the token has more than a minute left', async () => {
    const t = tab(120_000, renewed);
    expect(await t.token()).toBe('old-access');
    expect(t.posts).toEqual([]);
  });

  it('keeps the sign-in when a renewal gets no answer or a server error, and uses the token while it lasts', async () => {
    for (const answer of [() => Promise.reject(new TypeError('Failed to fetch')), async () => ({ status: 500, body: { error_code: 'unexpected_failure' } }), async () => ({ status: 429, body: {} })]) {
      const t = tab(30_000, answer);
      const asks = [t.token(), t.token()];
      t.release();
      expect(await Promise.all(asks)).toEqual(['old-access', 'old-access']);
      expect(t.posts).toHaveLength(1);
      expect(t.stored()?.refresh_token).toBe('old-refresh');
    }
  });

  it('keeps the sign-in when the token ran out and the renewal failed, so the next load renews again', async () => {
    const t = tab(-5_000, async () => ({ status: 500, body: {} }));
    const ask = t.token();
    t.release();
    await expect(ask).rejects.toThrow(/renew/);
    expect(t.stored()?.refresh_token).toBe('old-refresh');
    expect(t.posts).toHaveLength(1);
    const again = t.token();
    await expect(again).rejects.toThrow(/renew/);
    expect(t.posts).toHaveLength(2);
  });

  it('ends the sign-in only when Auth refuses the refresh token', async () => {
    const t = tab(30_000, async () => ({ status: 400, body: { error_code: 'refresh_token_not_found' } }));
    const ask = t.token();
    t.release();
    expect(await ask).toBeNull();
    expect(t.stored()).toBeNull();
    expect([400, 401, 403].map(logic.renewalRefused)).toEqual([true, true, true]);
    expect([408, 429, 500, 502, 503].map(logic.renewalRefused)).toEqual([false, false, false, false, false]);
  });

  it('is the token every read of the page uses', async () => {
    const html = await page({ supabaseUrl: 'https://abc.supabase.co', anonKey: 'anon' }, 'n').text();
    expect(html).toContain('function sessionTokens(o)');
    expect(html).toContain('const { tab, token, borrowed } = pageSession({');
    // The web app's own session is only read.
    expect(html).not.toMatch(/localStorage\.setItem\(APP_KEY/);
    expect(html).not.toContain("auth('refresh_token'");
  });
});

const jwt = (c: { aal: string; sub: string; session_id: string; n?: number }) => `h.${btoa(JSON.stringify(c))}.s`;
/** A session of `sub`, good for `leftMin` minutes; `n` counts its renewals. */
const signIn = (leftMin: number, n = 0, over: { aal?: string; sub?: string; session_id?: string } = {}): Session => ({
  access_token: jwt({ aal: 'aal2', sub: 'caleb', session_id: 's1', ...over, n }), refresh_token: `r${n}`, expires_at: NOW / 1000 + leftMin * 60
});

describe('the tabs of the dashboard share one sign-in, kept for 7 days', () => {
  it('opens a new tab signed in, though no other tab is open or awake to answer', () => {
    const b = browser();
    const first = b.open();
    first.tab.keep(signIn(60));
    first.heard.asleep = true;
    expect(b.open().tab.read()).toEqual(first.stored());
  });

  it('ends 7 days after the last token ran out, and each renewal starts the 7 days again', () => {
    const clock = { now: NOW }, day = 24 * 3_600_000;
    const b = browser(clock);
    b.open().tab.keep(signIn(60));
    clock.now = NOW + 7 * day;
    expect(b.open().tab.read()?.refresh_token).toBe('r0');
    b.open().tab.keep(signIn(7 * 24 * 60 + 60, 1));
    clock.now = NOW + 14 * day;
    expect(b.open().tab.read()?.refresh_token).toBe('r1');
    clock.now = NOW + 14 * day + 3_600_000;
    const late = b.open();
    expect(late.tab.read()).toBeNull();
    expect(late.kept()).toBeNull();
  });

  it('keeps a password without its code in its own tab only', async () => {
    const b = browser();
    const first = b.open();
    first.tab.keep(signIn(50, 0, { aal: 'aal1' }));
    expect(first.tab.read()).not.toBeNull();
    expect(first.kept()).toBeNull();
    const second = b.open();
    expect(await second.tab.ask()).toBe(false);
    expect(second.tab.read()).toBeNull();
    first.tab.keep(signIn(60, 1));
    expect(first.kept()?.refresh_token).toBe('r1');
  });

  it('opens a tab that waits at the sign-in once another tab signs in', () => {
    const b = browser();
    const first = b.open();
    const second = b.open();
    first.tab.keep(signIn(60));
    expect(second.heard.opened).toBe(1);
  });

  it('moves the sign-in a tab kept to itself before this, unless the browser has a newer one', () => {
    const b = browser();
    b.open(signIn(50, 1));
    expect(b.open().tab.read()?.refresh_token).toBe('r1');
    b.open(signIn(10, 0));
    expect(b.open().tab.read()?.refresh_token).toBe('r1');
    // One left from more than 7 days ago is not brought back.
    const old = browser();
    expect(old.open(signIn(-8 * 24 * 60)).stored()).toBeNull();
  });

  it('renews once for all the tabs, and each has the new session', async () => {
    const b = browser();
    const tabs = [b.open(signIn(0.5)), b.open(), b.open()];
    const posts: string[] = [];
    const next = signIn(60, 1);
    const tokens = tabs.map((t) => logic.sessionTokens({ tab: t.tab, borrowed: () => null, now: () => NOW, post: async (r) => { posts.push(r); return { status: 200, body: next }; } }));
    expect(await Promise.all(tokens.map((t) => t()))).toEqual(Array(3).fill(next.access_token));
    expect(posts).toEqual(['r0']);
    expect(tabs[0]!.kept()?.refresh_token).toBe('r1');
  });

  it('stays signed out when a tab signs out while another one renews', async () => {
    const b = browser();
    const first = b.open(signIn(0.5));
    const second = b.open();
    const token = logic.sessionTokens({ tab: first.tab, borrowed: () => null, now: () => NOW, post: async () => { second.tab.end(); return { status: 200, body: signIn(60, 1) }; } });
    expect(await token()).toBeNull();
    expect(first.kept()).toBeNull();
  });

  it('signs every tab of the session out, and tells each once', () => {
    const b = browser();
    const first = b.open(signIn(50));
    const same = b.open();
    const waits = b.open();
    same.tab.read();
    first.tab.end();
    expect(first.kept()).toBeNull();
    expect([first.heard.ended, same.heard.ended, waits.heard.ended]).toEqual([0, 1, 0]);
  });

  it('is never replaced by another account or an older copy that a tab still holds', () => {
    const b = browser();
    const mine = b.open(signIn(50, 3));
    b.open(signIn(60, 1, { sub: 'carl', session_id: 's2' }));
    b.open(signIn(10, 1));
    expect(mine.kept()?.refresh_token).toBe('r3');
  });

  it('forgets a session the server refused, but not a newer one', () => {
    const b = browser();
    const first = b.open(signIn(50));
    const spent = first.stored()!.access_token;
    first.tab.keep(signIn(60, 1));
    first.tab.refuse(spent);
    expect(first.kept()?.refresh_token).toBe('r1');
    first.tab.refuse(first.kept()!.access_token);
    expect(first.kept()).toBeNull();
  });
});
