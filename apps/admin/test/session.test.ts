import { describe, expect, it } from 'vitest';
import { page } from '../src/page';
import { SESSION_LOGIC } from '../src/pageSession';

interface Session { access_token: string; refresh_token: string; expires_at: number }
interface Answer { status: number; body: unknown }
type Token = () => Promise<string | null>;
const logic = new Function(`${SESSION_LOGIC}; return { sessionTokens, renewalRefused };`)() as {
  sessionTokens: (o: {
    read: () => Session | null; borrowed: () => string | null; keep: (s: Session) => void; drop: () => void;
    now: () => number; post: (refreshToken: string) => Promise<Answer>;
  }) => Token;
  renewalRefused: (status: number) => boolean;
};

const NOW = 1_800_000_000_000;

/** A tab whose session runs out in `leftMs`, and a renewal that answers `answer` once `release` is called. */
function tab(leftMs: number, answer: () => Promise<Answer>) {
  let stored: Session | null = { access_token: 'old-access', refresh_token: 'old-refresh', expires_at: (NOW + leftMs) / 1000 };
  const posts: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  const token = logic.sessionTokens({
    read: () => stored, borrowed: () => null, now: () => NOW,
    keep: (s) => { stored = { access_token: s.access_token, refresh_token: s.refresh_token, expires_at: s.expires_at }; },
    drop: () => { stored = null; },
    post: async (refreshToken) => { posts.push(refreshToken); await gate; return answer(); }
  });
  return { token, posts, release, stored: () => stored };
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
    expect(html).toContain('const token = sessionTokens({');
    expect(html).not.toContain("auth('refresh_token'");
  });
});
