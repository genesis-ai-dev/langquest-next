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

/**
 * A Global Viewer opens the page: its own script loads the samples from the
 * real route and draws the first one. A stored timing is the aligner's
 * document, saved with only its format, book and chapter checked
 * (timing_job_save), so a verse number or a time that is not a number must
 * not become markup in a tab that holds the dashboard's sign-in (LAN-541).
 */
describe('the timing samples page draws what the database holds', () => {
  async function openPage(sample: Record<string, unknown>) {
    const html = await timingReviewPage({ supabaseUrl: 'https://abc.supabase.co', anonKey: 'anon' }).text();
    const script = /<script>([\s\S]*)<\/script>/.exec(html)![1]!;
    const els = new Map<string, Record<string, unknown>>();
    const el = (id: string) => els.get(id) ?? els.set(id, { id, innerHTML: '', textContent: '', value: '', hidden: true, addEventListener() {} }).get(id)!;
    const d: TimingReviewDeps = {
      profileOf: async (t) => (t === 'gv' ? 'p-gv' : null),
      globalViewerOn: async (t) => t === 'gv',
      rpc: async () => [sample]
    };
    const browser = {
      document: { getElementById: el, querySelectorAll: () => [], querySelector: () => null, addEventListener() {} },
      sessionStorage: { getItem: () => JSON.stringify({ access_token: 'gv', expires_at: Date.now() / 1000 + 3600 }), setItem() {} },
      localStorage: { getItem: () => null },
      BroadcastChannel: undefined,
      fetch: async (path: string, init?: RequestInit) => path === '/api/timing-review'
        ? handleTimingReview(new Request(`https://x${path}`, init), d)
        : Response.json({ url: 'https://audio.example/c.mp3', verses: [] })
    };
    new Function(...Object.keys(browser), script)(...Object.values(browser));
    for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
    return { list: String(el('items').innerHTML), detail: String(el('detail').innerHTML) };
  }
  const sample = (segments: unknown[], counts: Record<string, unknown> = {}) => ({
    language: 'kxf', bibleId: 'KXFWYI', bibleName: 'Kxf Bible', audioFileset: 'KXFWYIP1DA', textFileset: null, book: 'MRK', chapter: 1, ok: true,
    check: { ok: true, flags: [] }, durationMs: 60_000, introEndMs: 2000, segments, passed: 4, failed: 1, bibles: 1, verdict: null, ...counts
  });

  it('shows each verse with its number and start time', async () => {
    const { detail } = await openPage(sample([{ verseStart: 1, verseEnd: 1, startMs: 2000, endMs: 12_000, score: 0.8 }, { verseStart: 2, verseEnd: 3, startMs: 12_000, endMs: 60_000, score: 0.2 }]));
    expect(detail).toContain('<li data-seek="12000" data-k="1"><span class="n">2–3</span><span class="t muted">0:12</span>');
    expect(detail).toContain('data-v="2"');
    expect(detail).toContain('">1</span>');
  });

  const bad = '"><img src=x onerror="steal()">';
  it('never makes markup of a stored verse number or start time', async () => {
    const { detail } = await openPage(sample([
      { verseStart: bad, verseEnd: bad, startMs: 0, endMs: 12_000, score: 0.8 },
      { verseStart: 2, verseEnd: `2${bad}`, startMs: `1" onmouseover="steal()`, endMs: 20_000 }
    ]));
    expect(detail).not.toMatch(/<img|onerror|onmouseover/);
  });

  it('never makes markup of the counts beside a sample', async () => {
    const { list, detail } = await openPage(sample([{ verseStart: 1, verseEnd: 1, startMs: 0, endMs: 9000 }], { passed: bad, failed: bad, bibles: bad }));
    for (const html of [list, detail]) expect(html).not.toMatch(/<img|onerror/);
  });
});
