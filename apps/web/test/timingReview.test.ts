import { readBeside } from '../../../scripts/testFiles';
import { describe, expect, it } from 'vitest';
import { ownsResponse } from '../worker/securityHeaders';
import { handleTimingReview, verdictOf, type TimingReviewDeps } from '../worker/timingReview';
import { timingReviewPage } from '../worker/timingReviewPage';

/**
 * The samples of the batch run of verse timings, checked by ear
 * (docs/decisions/2026-12-16-verse-timings-for-every-bible-brain-recording.md): only a Global Viewer reads them
 * or says what they heard, and a verdict is kept under that person.
 */

function deps(viewer = true) {
  const calls: { name: string; args: Record<string, unknown> | undefined }[] = [];
  const d: TimingReviewDeps = {
    profileOf: async (token) => (token === 'gv' || token === 'member' ? `p-${token}` : null),
    globalViewerOn: async (token) => viewer && token === 'gv',
    rpc: async (name, args) => { calls.push({ name, args }); return name === 'timing_samples' ? [{ language: 'kxf' }] : null; }
  };
  return { d, calls };
}
const req = (method: string, auth: string | null, body?: unknown) =>
  new Request('https://app.langquest.org/api/timing-review', { method, headers: auth ? { authorization: `Bearer ${auth}` } : {}, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) });
const ask = { fileset: 'KXFWYIP1DA', book: 'MRK', chapter: 1, verdict: 'close', note: 'verse 4 late' };

describe('the timing samples route', () => {
  it('lets in only a Global Viewer', async () => {
    const { d, calls } = deps();
    expect((await handleTimingReview(req('GET', null), d)).status).toBe(401);
    expect((await handleTimingReview(req('GET', 'stranger'), d)).status).toBe(401);
    expect((await handleTimingReview(req('GET', 'member'), d)).status).toBe(403);
    expect((await handleTimingReview(req('POST', 'member', ask), d)).status).toBe(403);
    expect((await handleTimingReview(req('PUT', 'gv'), d)).status).toBe(405);
    expect(calls).toEqual([]);
  });

  it('gives the samples, and keeps a verdict under the person who gave it', async () => {
    const { d, calls } = deps();
    expect(await (await handleTimingReview(req('GET', 'gv'), d)).json()).toEqual({ samples: [{ language: 'kxf' }] });
    expect((await handleTimingReview(req('POST', 'gv', ask), d)).status).toBe(200);
    expect(calls[1]).toEqual({ name: 'timing_review_set', args: { p_profile: 'p-gv', p_fileset: 'KXFWYIP1DA', p_book: 'MRK', p_chapter: 1, p_verdict: 'close', p_note: 'verse 4 late' } });
  });

  it('refuses a verdict it cannot keep', async () => {
    const { d, calls } = deps();
    expect((await handleTimingReview(req('POST', 'gv', 'not json'), d)).status).toBe(400);
    expect((await handleTimingReview(req('POST', 'gv', { ...ask, verdict: 'great' }), d)).status).toBe(400);
    expect((await handleTimingReview(req('POST', 'gv', 'x'.repeat(5000)), d)).status).toBe(413);
    expect(calls).toEqual([]);
    expect(verdictOf({ ...ask, book: 'mrk' })).toMatch(/^book/);
    expect(verdictOf({ ...ask, fileset: '../x' })).toMatch(/^fileset/);
    expect(verdictOf({ ...ask, chapter: 0 })).toMatch(/^chapter/);
    expect(verdictOf({ ...ask, note: 'n'.repeat(2000) })).toMatchObject({ note: 'n'.repeat(1000) });
  });
});

describe('the timing samples page', () => {
  it('is the Worker\'s own, on both hosts', () => {
    expect(ownsResponse(new URL('https://x/timings-review'), { method: 'GET' })).toBe(true);
    const wrangler = readBeside('../wrangler.jsonc', import.meta.url);
    expect(wrangler).toContain('"/timings-review"');
  });

  it('streams audio from Bible Brain\'s host and reaches only this Worker and Supabase Auth', async () => {
    const res = timingReviewPage({ supabaseUrl: 'https://abc.supabase.co', anonKey: 'anon' });
    const csp = res.headers.get('content-security-policy')!;
    expect(csp).toContain("connect-src 'self' https://abc.supabase.co;");
    expect(csp).toContain('media-src https:;');
    expect(csp).toContain("frame-ancestors 'none'");
    const html = await res.text();
    expect(html).toContain("const KEY = 'lq-admin-session'");
    expect(html).not.toMatch(/<\/script>[\s\S]*<script/);
  });
});
