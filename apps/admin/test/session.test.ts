import { describe, expect, it, vi } from 'vitest';
import { page } from '../src/page';
import { SESSION_LOGIC } from '../src/pageSession';

interface Saved { access_token: string; refresh_token: string; expires_at: number }
type Token = () => Promise<string | null>;

const logic = new Function(`${SESSION_LOGIC}; return { tokenSource, renewalEnds, RENEWAL_FAILED };`)() as {
  tokenSource: (deps: {
    session: () => Saved | null;
    borrowed: () => string | null;
    renew: (refresh: string) => Promise<{ access_token: string }>;
    forget: () => void;
    now: () => number;
  }) => Token;
  renewalEnds: (status: unknown) => boolean;
  RENEWAL_FAILED: string;
};

const NOW = 1_800_000_000_000;
const expired: Saved = { access_token: 'old', refresh_token: 'r1', expires_at: NOW / 1000 - 10 };

/** A tab whose saved session `saved` has, and a renewal the test settles itself. */
function tab(saved: Saved | null) {
  let settle: { ok: (s: { access_token: string }) => void; fail: (e: unknown) => void } | null = null;
  const renew = vi.fn(() => new Promise<{ access_token: string }>((ok, fail) => { settle = { ok, fail }; }));
  const forget = vi.fn();
  const token = logic.tokenSource({ session: () => saved, borrowed: () => null, renew, forget, now: () => NOW });
  return { token, renew, forget, settle: () => settle! };
}

/** A failed answer as page.ts's auth() throws it: with the answer's status, or none for a lost network. */
const failure = (status?: number) => Object.assign(new Error('failed'), status === undefined ? {} : { status });

describe("the ops dashboard's sign-in (LAN-351)", () => {
  it('sends one renewal for all the reads a load starts at once, and gives each the new token', async () => {
    const t = tab(expired);
    const reads = Array.from({ length: 24 }, () => t.token());
    expect(t.renew).toHaveBeenCalledTimes(1);
    expect(t.renew).toHaveBeenCalledWith('r1');
    t.settle().ok({ access_token: 'new' });
    expect(await Promise.all(reads)).toEqual(Array(24).fill('new'));
  });

  it('renews again on a later read once the first renewal is done', async () => {
    const t = tab(expired);
    const first = t.token();
    t.settle().ok({ access_token: 'new' });
    await first;
    void t.token();
    expect(t.renew).toHaveBeenCalledTimes(2);
  });

  it('keeps the sign-in when the network drops the renewal, and the reads fail with a message', async () => {
    const t = tab(expired);
    const reads = [t.token(), t.token(), t.token()];
    t.settle().fail(failure());
    const said = (await Promise.allSettled(reads)).map((r) => (r.status === 'rejected' ? (r.reason as Error).message : r.value));
    expect(said).toEqual(Array(3).fill(logic.RENEWAL_FAILED));
    expect(t.renew).toHaveBeenCalledTimes(1);
    expect(t.forget).not.toHaveBeenCalled();
  });

  it('keeps the sign-in on a server error, a timeout or a rate limit', async () => {
    for (const status of [500, 503, 408, 429]) {
      const t = tab(expired);
      const read = t.token();
      t.settle().fail(failure(status));
      await expect(read).rejects.toThrow(logic.RENEWAL_FAILED);
      expect(t.forget).not.toHaveBeenCalled();
    }
  });

  it("ends the sign-in only on Supabase Auth's own refusal", async () => {
    const t = tab(expired);
    const reads = [t.token(), t.token()];
    t.settle().fail(failure(400));
    expect(await Promise.all(reads)).toEqual([null, null]);
    expect(t.forget).toHaveBeenCalledTimes(1);
  });

  it('uses a token that is still good without renewing, and the borrowed one with no session', async () => {
    const t = tab({ access_token: 'live', refresh_token: 'r1', expires_at: NOW / 1000 + 3600 });
    expect(await t.token()).toBe('live');
    expect(t.renew).not.toHaveBeenCalled();
    const none = logic.tokenSource({ session: () => null, borrowed: () => 'app', renew: vi.fn(), forget: vi.fn(), now: () => NOW });
    expect(await none()).toBe('app');
  });

  it('tells a refusal from an answer that is not one', () => {
    expect([400, 401, 403, 404].map(logic.renewalEnds)).toEqual([true, true, true, true]);
    expect([undefined, 200, 408, 429, 500, 502].map(logic.renewalEnds)).toEqual([false, false, false, false, false, false]);
  });

  it('is what the page uses', async () => {
    const html = await page({ supabaseUrl: 'https://x.supabase.co', anonKey: 'k' }, 'n').text();
    expect(html).toContain(SESSION_LOGIC);
    expect(html).toContain('const token = tokenSource(');
    expect(html).toContain('err.status = res.status;');
  });
});
