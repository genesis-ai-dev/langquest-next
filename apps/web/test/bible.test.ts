import { handleApi, type ApiDeps } from '../worker/api';
import { bibleRead, chooseFilesets, coverage, DBP_LIMIT_MS, rowsOfTiming, versesOf, type BibleDeps, type OwnTimings, type DbpFileset, type ResponseCache } from '../worker/bible';
import { RequestTally, timeRequest } from '../worker/requestTally';
import { routeRows, workerAlerts } from '../../admin/src/sources/ops';

/**
 * The Worker's Bible routes (docs/reference-material.md) against a fake
 * Bible Brain. The fake checks the key on every call, the way FCBH does, and
 * every answer is checked not to carry it.
 */

const KEY = 'sekret-key-123';
const NOW = Date.parse('2026-10-05T12:00:00Z');
const EXPIRES = Math.floor(NOW / 1000) + 40 * 3600;
const signed = (file: string) => `https://cdn.example/audio/${file}?x-amz-transaction=1&Expires=${EXPIRES}&Signature=abc&Key-Pair-Id=K`;

const ESV_FILESETS: DbpFileset[] = [
  { id: 'ENGESVN1DA-opus16', type: 'audio', size: 'NT', codec: 'opus', container: 'webm', bitrate: '16kbps' },
  { id: 'ENGESVN2DA', type: 'audio_drama', size: 'NT', codec: 'mp3', container: 'mp3', bitrate: '64kbps' },
  { id: 'ENGESVO1DA', type: 'audio', size: 'OT', codec: 'mp3', container: 'mp3', bitrate: '64kbps' },
  { id: 'ENGESVN1DA', type: 'audio', size: 'NT', codec: 'mp3', container: 'mp3', bitrate: '64kbps' },
  { id: 'ENGESVO1SA', type: 'audio_stream', size: 'OT' },
  { id: 'ENGESVO_ET', type: 'text_plain', size: 'OT' },
  { id: 'ENGESVN_ET', type: 'text_plain', size: 'NT' },
  { id: 'ENGESVN_ET-json', type: 'text_json', size: 'NT' }
];
/** Like the WEB: text for both testaments, audio (drama) for the New Testament only. */
const WEB_FILESETS: DbpFileset[] = [
  { id: 'ENGWEBN2DA', type: 'audio_drama', size: 'NT', codec: 'mp3', container: 'mp3' },
  { id: 'ENGWEBN2SA', type: 'audio_drama_stream', size: 'NT', codec: 'mp3' },
  { id: 'ENGWEBO_ET', type: 'text_plain', size: 'OT' },
  { id: 'ENGWEBN_ET', type: 'text_plain', size: 'NT' }
];
const BOOKS = [
  { book_id: 'GEN', name: 'Genesis', chapters: [1, 2, 3], testament: 'OT' },
  { book_id: 'MAT', name: 'Matthew', chapters: [1, 2], testament: 'NT' },
  { book_id: 'FRT', name: 'Front', chapters: [], testament: '' }
];

type Upstream = { calls: string[]; fetch: NonNullable<BibleDeps['fetch']>; overrides: Map<string, () => Response> };

function bibleBrain(): Upstream {
  const calls: string[] = [];
  const overrides = new Map<string, () => Response>();
  const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  const status = (n: number) => new Response(JSON.stringify({ error: { message: 'x', status_code: n } }), { status: n });
  const fetch = async (raw: string) => {
    const url = new URL(raw);
    // FCBH's signed links: the file itself, with no key.
    if (url.hostname === 'cdn.example') {
      calls.push(`cdn${url.pathname}`);
      const o = overrides.get(`cdn${url.pathname}`);
      if (o) return o();
      return new Response(`mp3 of ${url.pathname}`, { status: 200, headers: { 'content-type': 'audio/mpeg' } });
    }
    if (url.searchParams.get('key') !== KEY || url.searchParams.get('v') !== '4') return status(401);
    const path = url.pathname.replace(/^\/api/, '');
    calls.push(path);
    const o = overrides.get(path);
    if (o) return o();
    const audioRow = (fs: string, book: string, ch: string) => ({ book_id: book, chapter_start: Number(ch), path: signed(`${fs}_${book}_${ch}.mp3`), duration: 342, filesize_in_bytes: 2765464 });
    let m: RegExpExecArray | null;
    if (path === '/languages' && url.searchParams.get('language_code') === 'eng') return ok({ data: [{ iso: 'eng', name: 'English', autonym: 'English', bibles: 40 }] });
    if (path === '/languages' && !url.searchParams.get('language_code')) {
      const page = Number(url.searchParams.get('page'));
      const data = page === 1
        ? [{ iso: 'eng', name: 'English: British', bibles: 3 }, { iso: 'eng', name: 'English: USA', autonym: 'English', bibles: 50 }, { iso: 'fra', name: 'French', autonym: 'Français', bibles: 13 }]
        : [{ iso: 'swh', name: 'Kiswahili', bibles: 6 }, { iso: 'xyz', name: 'None yet', bibles: 0 }, { iso: 'e1', name: 'Not a code', bibles: 2 }];
      return ok({ data, meta: { pagination: { total_pages: 2, per_page: 150 } } });
    }
    if (path === '/languages/search/eng') return ok({ data: [{ iso: 'eng', name: 'English: USA', bibles: 3 }, { iso: 'enm', name: 'Middle English', bibles: 1 }, { iso: 'xxx', name: 'None', bibles: 0 }] });
    if (path === '/timestamps') return ok([{ fileset_id: 'ENGESVO1DA' }, { fileset_id: 'ENGWEBN2DA' }]);
    if (path === '/bibles' && url.searchParams.get('language_code') === 'eng') {
      return ok({
        data: [
          { abbr: 'ENGESV', name: 'English Standard Version®', iso: 'eng', language: 'English', filesets: { 'dbp-prod': ESV_FILESETS } },
          { abbr: 'ENGWEB', name: 'World English Bible', iso: 'eng', language: 'English', filesets: { 'dbp-prod': WEB_FILESETS } },
          { abbr: 'ENGVID', name: 'Video only', iso: 'eng', language: 'English', filesets: { 'dbp-vid': [{ id: 'ENGVIDP2DV', type: 'video_stream', size: 'NTP' }] } }
        ],
        meta: { pagination: { last_page: 1 } }
      });
    }
    if ((m = /^\/bibles\/(ENGESV|ENGWEB)$/.exec(path))) {
      return ok({ data: { abbr: m[1], name: m[1] === 'ENGESV' ? 'English Standard Version®' : 'World English Bible', iso: 'eng', language: 'English: USA', books: BOOKS, filesets: { 'dbp-prod': m[1] === 'ENGESV' ? ESV_FILESETS : WEB_FILESETS } } });
    }
    if ((m = /^\/bibles\/filesets\/([^/]+)\/copyright$/.exec(path))) return ok({ id: m[1], copyright: { copyright: `© ${m[1]} holder` } });
    if ((m = /^\/download\/([^/]+)\/([A-Z0-9]{3})$/.exec(path))) {
      // A whole book's files, each with its size: FCBH's /download with no chapter.
      if (!['ENGESVO_ET', 'ENGESVN_ET', 'ENGESVO1DA'].includes(m[1]!)) return status(403);
      const chapters = BOOKS.find((b) => b.book_id === m![2])?.chapters ?? [];
      if (chapters.length === 0) return status(404);
      return ok({
        data: [
          ...chapters.map((c) => ({ ...audioRow(m![1]!, m![2]!, String(c)), filesize_in_bytes: 1_000_000 * c })),
          // A second file of chapter 2 (a section): the phone fetches the first a chapter lists, so only it counts.
          { ...audioRow(m[1]!, m[2]!, '2'), filesize_in_bytes: 77 },
          { book_id: m[2], chapter_start: 9, path: signed('no-size.mp3') }
        ],
        meta: { pagination: { total: chapters.length + 2, last_page: 1 } }
      });
    }
    if ((m = /^\/download\/([^/]+)\/([A-Z0-9]{3})\/(\d+)$/.exec(path))) {
      // The ESV's text and OT audio may be downloaded; its NT audio and the WEB may not.
      if (!['ENGESVO_ET', 'ENGESVN_ET', 'ENGESVO1DA'].includes(m[1]!)) return status(403);
      if (m[1]!.endsWith('_ET')) return ok({ data: [{ verse_start: 1, verse_end: 1, verse_text: 'x' }] });
      return ok({ data: [audioRow(m[1]!, m[2]!, m[3]!)] });
    }
    if ((m = /^\/bibles\/filesets\/([^/]+)\/([A-Z0-9]{3})\/(\d+)$/.exec(path))) {
      const [, fs, book, ch] = m;
      if (fs!.endsWith('_ET')) {
        if ((fs!.includes('O_') && book !== 'GEN') || (fs!.includes('N_') && book !== 'MAT')) return ok({ data: [] });
        return ok({ data: [
          { book_id: book, chapter: Number(ch), verse_start: 1, verse_end: 1, verse_text: 'In the beginning. ' },
          { book_id: book, chapter: Number(ch), verse_start: 38, verse_end: 39, verse_text: 'A bridge.' },
          { book_id: book, chapter: Number(ch), verse_start: 40, verse_end: null, verse_text: 'No end.' }
        ] });
      }
      if (fs === 'ENGWEBN2DA' && book !== 'MAT') return status(404);
      if (fs === 'ENGESVO1SA') return ok({ data: [{ path: `https://cdn.example/x.m3u8?key=${KEY}` }] });
      return ok({ data: [audioRow(fs!, book!, ch!)] });
    }
    if ((m = /^\/timestamps\/([^/]+)\/([A-Z0-9]{3})\/(\d+)$/.exec(path))) {
      if (m[1] === 'ENGESVO1DA') return ok({ data: [{ verse_start: '0', timestamp: 0 }, { verse_start: '1', timestamp: 8.76 }, { verse_start: '2', timestamp: 9.96 }] });
      if (m[1] === 'NOPE') return status(404);
      return ok({ data: [] });
    }
    return status(404);
  };
  return { calls, fetch, overrides };
}

class MemoryCache implements ResponseCache {
  readonly store = new Map<string, { body: string; maxAge: number }>();
  async match(req: Request) {
    const hit = this.store.get(req.url);
    return hit ? new Response(hit.body) : undefined;
  }
  async put(req: Request, res: Response) {
    this.store.set(req.url, { body: await res.text(), maxAge: Number(/max-age=(\d+)/.exec(res.headers.get('cache-control') ?? '')?.[1]) });
  }
}

/** Every body any test saw, to check none names the key. */
const seen: string[] = [];

function setup(opts: { key?: string | undefined; cache?: MemoryCache; ownTimings?: OwnTimings } = {}) {
  const up = bibleBrain();
  const cache = opts.cache ?? new MemoryCache();
  const deps: ApiDeps = {
    profileOf: async (t) => (t === 'good' ? 'p1' : null),
    orgsOf: async () => [],
    reports: async () => null,
    bible: { key: 'key' in opts ? opts.key : KEY, fetch: up.fetch, cache, now: () => NOW, ...(opts.ownTimings ? { ownTimings: opts.ownTimings } : {}) }
  };
  const call = async (path: string, token: string | null = 'good', init: { origin?: string; method?: string } = {}) => {
    const headers: Record<string, string> = {};
    if (token) headers['authorization'] = `Bearer ${token}`;
    if (init.origin) headers['origin'] = init.origin;
    const res = await handleApi(new Request(`https://next.langquest.org${path}`, { method: init.method ?? 'GET', headers }), deps);
    const text = await res.text();
    seen.push(text, JSON.stringify([...res.headers]));
    return { status: res.status, body: text ? JSON.parse(text) : null, headers: res.headers };
  };
  return { up, cache, call };
}

describe('choosing filesets', () => {
  it('reads FCBH size codes, whole and partial', () => {
    expect(coverage('C')).toEqual({ OT: true, NT: true, whole: true });
    expect(coverage('NT')).toEqual({ OT: false, NT: true, whole: true });
    expect(coverage('NTOTP')).toEqual({ OT: true, NT: true, whole: false });
    expect(coverage('S')).toEqual({ OT: false, NT: false, whole: false });
  });

  it('prefers plain text, and non-drama MP3 audio files over drama, opus and streams', () => {
    expect(chooseFilesets(ESV_FILESETS)).toEqual({ text: { OT: 'ENGESVO_ET', NT: 'ENGESVN_ET' }, audio: { OT: 'ENGESVO1DA', NT: 'ENGESVN1DA' } });
    // MP3 drama beats opus non-drama: FCBH's opus files have no timestamps.
    expect(chooseFilesets([{ id: 'X-opus16', type: 'audio', size: 'NT', codec: 'opus' }, { id: 'XN2DA', type: 'audio_drama', size: 'NT', codec: 'mp3' }]).audio).toEqual({ NT: 'XN2DA' });
    expect(chooseFilesets([{ id: 'FRNTLS', type: 'text_plain', size: 'C' }]).text).toEqual({ OT: 'FRNTLS', NT: 'FRNTLS' });
  });

  it('gives an NT-only Bible no Old Testament audio', () => {
    expect(chooseFilesets(WEB_FILESETS)).toEqual({ text: { OT: 'ENGWEBO_ET', NT: 'ENGWEBN_ET' }, audio: { NT: 'ENGWEBN2DA' } });
  });

  it('turns verse bridges into one [start, end, text] row', () => {
    expect(versesOf([{ verse_start: 38, verse_end: 39, verse_text: 'b' }, { verse_start: '40', verse_end: null, verse_text: ' c ' }, { verse_start: 'x', verse_text: 'bad' }]))
      .toEqual([[38, 39, 'b'], [40, 40, 'c']]);
  });
});

describe('the Bible routes', () => {
  afterAll(() => {
    expect(seen.length).toBeGreaterThan(20);
    for (const text of seen) expect(text).not.toContain(KEY);
  });

  it('refuses a missing or bad token before anything else, and never calls Bible Brain', async () => {
    const { up, call } = setup();
    expect((await call('/api/bible/bibles?lang=eng', null)).status).toBe(401);
    expect((await call('/api/bible/text/ENGESVO_ET/GEN/1', 'forged')).status).toBe(401);
    expect(up.calls).toEqual([]);
  });

  it('answers 503 with a plain error when the Worker has no key', async () => {
    for (const key of [undefined, '', '  ']) {
      const { up, call } = setup({ key });
      const res = await call('/api/bible/languages?q=eng');
      expect(res.status).toBe(503);
      expect(res.body).toEqual({ error: expect.any(String) });
      expect(up.calls).toEqual([]);
    }
  });

  it('knows only its routes, GET, and well-formed ids', async () => {
    const { call } = setup();
    expect((await call('/api/bible/other')).status).toBe(404);
    expect((await call('/api/bible/text/ENGESVO_ET/gen/1')).status).toBe(404);
    expect((await call('/api/bible/text/ENGESVO_ET/GEN/1', 'good', { method: 'POST' })).status).toBe(405);
    expect((await call('/api/bible/bibles?lang=English')).status).toBe(400);
    expect((await call('/api/bible/languages?q=e')).status).toBe(400);
  });

  it('lists every language with Bibles, one row per ISO code with the name of its most Bibles, most first', async () => {
    const { call } = setup();
    const res = await call('/api/bible/languages/all');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ languages: [
      { code: 'eng', name: 'English: USA', autonym: 'English', bibles: 50 },
      { code: 'fra', name: 'French', autonym: 'Français', bibles: 13 },
      { code: 'swh', name: 'Kiswahili', bibles: 6 }
    ] });
  });

  it('finds languages by code or name, one row per ISO code, the exact code first', async () => {
    const { call } = setup();
    const res = await call('/api/bible/languages?q=eng');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ languages: [{ code: 'eng', name: 'English', autonym: 'English', bibles: 40 }, { code: 'enm', name: 'Middle English', bibles: 1 }] });
  });

  it('lists a language\'s Bibles with their filesets per testament and FCBH timestamps', async () => {
    const { call } = setup();
    const res = await call('/api/bible/bibles?lang=eng');
    expect(res.body.bibles).toEqual([
      { bibleId: 'ENGESV', name: 'English Standard Version®', abbreviation: 'ESV', language: 'eng', languageName: 'English',
        text: { OT: 'ENGESVO_ET', NT: 'ENGESVN_ET' }, audio: { OT: 'ENGESVO1DA', NT: 'ENGESVN1DA' }, timestamps: { OT: true, NT: false }, numbering: 'eng' },
      { bibleId: 'ENGWEB', name: 'World English Bible', abbreviation: 'WEB', language: 'eng', languageName: 'English',
        text: { OT: 'ENGWEBO_ET', NT: 'ENGWEBN_ET' }, audio: { NT: 'ENGWEBN2DA' }, timestamps: { OT: false, NT: true } }
    ]);
  });

  it('finds Bibles by name, language or id with the numbering the survey found, without asking Bible Brain', async () => {
    const { up, call } = setup();
    const kjv = await call('/api/bible/numbered?q=ENGKJV');
    expect(kjv.status).toBe(200);
    expect(kjv.body.bibles[0]).toEqual({ bibleId: 'ENGKJV', name: 'King James Version', language: 'eng', languageName: 'English: USA', numbering: 'eng' });
    // Every word, in any field: a Thai Bible by its language and its name in Thai.
    const thai = (await call('/api/bible/numbered?q=thai standard')).body.bibles;
    expect(thai.map((b: { bibleId: string }) => b.bibleId)).toContain('THATSV');
    expect(thai.find((b: { bibleId: string }) => b.bibleId === 'THATSV')).toMatchObject({ vname: 'เวอร์ชั่นไทยมาตรฐาน', numbering: 'eng' });
    expect((await call('/api/bible/numbered?q=bible')).body.bibles).toHaveLength(20);
    expect((await call('/api/bible/numbered?q=x')).status).toBe(400);
    // A Bible that fits none of the numberings offered is not found (ENGWEB has the deuterocanon numbered its own way).
    expect((await call('/api/bible/numbered?q=ENGWEB')).body.bibles.map((b: { bibleId: string }) => b.bibleId)).not.toContain('ENGWEB');
    expect(up.calls).toEqual([]);
  });

  it('describes one Bible: books, copyright, and whether /download allows its text and audio', async () => {
    const { call } = setup();
    const esv = (await call('/api/bible/bibles/ENGESV')).body.bible;
    expect(esv.books).toEqual([{ book: 'GEN', name: 'Genesis', chapters: 3, testament: 'OT' }, { book: 'MAT', name: 'Matthew', chapters: 2, testament: 'NT' }]);
    expect(esv.copyright).toEqual({ text: '© ENGESVN_ET holder', audio: '© ENGESVN1DA holder' });
    // Text allowed in both testaments; NT audio refused, so audio is not offline.
    expect(esv.offline).toEqual({ text: true, audio: false });
    const web = (await call('/api/bible/bibles/ENGWEB')).body.bible;
    expect(web.audio).toEqual({ NT: 'ENGWEBN2DA' });
    expect(web.offline).toEqual({ text: false, audio: false });
    expect((await call('/api/bible/bibles/ENGNONE')).status).toBe(404);
  });

  it('reads a chapter\'s text as rows, bridges as one row', async () => {
    const { call } = setup();
    const res = await call('/api/bible/text/ENGESVO_ET/GEN/1');
    expect(res.body).toEqual({ verses: [[1, 1, 'In the beginning.'], [38, 39, 'A bridge.'], [40, 40, 'No end.']] });
    expect(res.headers.get('cache-control')).toMatch(/^private/);
    expect((await call('/api/bible/text/ENGESVO_ET/MAT/1')).status).toBe(404);
  });

  it('hands out a /download link when the fileset allows it, else a streaming link, never the key', async () => {
    const { up, call } = setup();
    const ot = (await call('/api/bible/audio/ENGESVO1DA/GEN/1')).body;
    expect(ot).toEqual({ url: signed('ENGESVO1DA_GEN_1.mp3'), durationMs: 342_000, bytes: 2765464, expiresAt: new Date(EXPIRES * 1000).toISOString(), offline: true });
    expect(up.calls).toContain('/download/ENGESVO1DA/GEN/1');
    const nt = (await call('/api/bible/audio/ENGESVN1DA/MAT/1')).body;
    expect(nt.offline).toBe(false);
    expect(nt.url).toBe(signed('ENGESVN1DA_MAT_1.mp3'));
    expect(up.calls).toEqual(expect.arrayContaining(['/download/ENGESVN1DA/MAT/1', '/bibles/filesets/ENGESVN1DA/MAT/1']));
  });

  // 2026-12-02: a phone waited for ever on a link for Acts 20. Every call to FCBH has a limit, so a call that hangs
  // answers 502 ("try again") instead of holding the phone's request open.
  it('answers 502 when Bible Brain does not answer in time', async () => {
    const limit = new AbortController();
    const limits: number[] = [];
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms: number) => { limits.push(ms); return limit.signal; });
    try {
      // FCBH never answers: only the limit ends the call.
      const silent: NonNullable<BibleDeps['fetch']> = (_url, init) => new Promise((_, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
      });
      const deps: ApiDeps = { profileOf: async (t) => (t === 'good' ? 'p1' : null), orgsOf: async () => [], reports: async () => null, bible: { key: KEY, fetch: silent, cache: new MemoryCache(), now: () => NOW } };
      const answer = handleApi(new Request('https://next.langquest.org/api/bible/audio/ENGESVO1DA/GEN/1', { headers: { authorization: 'Bearer good' } }), deps);
      await vi.waitFor(() => expect(limits).toEqual([DBP_LIMIT_MS]));
      limit.abort(new DOMException('The operation timed out.', 'TimeoutError'));
      const res = await answer;
      expect(res.status).toBe(502);
      expect(await res.json()).toEqual({ error: expect.stringMatching(/did not answer/) });
    } finally {
      timeout.mockRestore();
    }
  });

  it('passes a chapter\'s file to a browser to keep, only when /download allows it, and keeps nothing (decisions.md 201)', async () => {
    const { up, cache, call } = setup();
    const file = async (path: string, token: string | null = 'good') => {
      const deps: ApiDeps = { profileOf: async (t) => (t === 'good' ? 'p1' : null), orgsOf: async () => [], reports: async () => null, bible: { key: KEY, fetch: up.fetch, cache, now: () => NOW } };
      const res = await handleApi(new Request(`https://next.langquest.org${path}`, { headers: token ? { authorization: `Bearer ${token}` } : {} }), deps);
      const text = await res.text();
      seen.push(text, JSON.stringify([...res.headers]));
      return { status: res.status, text, headers: res.headers };
    };
    const ot = await file('/api/bible/file/ENGESVO1DA/GEN/1');
    expect(ot.status).toBe(200);
    expect(ot.text).toBe('mp3 of /audio/ENGESVO1DA_GEN_1.mp3');
    expect(ot.headers.get('content-type')).toBe('audio/mpeg');
    expect(ot.headers.get('cache-control')).toBe('private, no-store');
    expect(up.calls).toContain('/download/ENGESVO1DA/GEN/1');
    // Streaming only: heard in the app, never kept, so never passed through.
    expect((await file('/api/bible/file/ENGESVN1DA/MAT/1')).status).toBe(403);
    expect(up.calls).not.toContain('cdn/audio/ENGESVN1DA_MAT_1.mp3');
    expect((await file('/api/bible/file/ENGESVO1DA/GEN/1', null)).status).toBe(401);
    // FCBH's file host failing is a gateway error, not audio.
    up.overrides.set('cdn/audio/ENGESVO1DA_GEN_2.mp3', () => new Response('<html>', { status: 200, headers: { 'content-type': 'text/html' } }));
    expect((await file('/api/bible/file/ENGESVO1DA/GEN/2')).status).toBe(502);
    // Some of FCBH's MP3s come as S3's default type (ENGWEBN2DA, LAN-241): still audio.
    up.overrides.set('cdn/audio/ENGESVO1DA_GEN_3.mp3', () => new Response('mp3 bytes', { status: 200, headers: { 'content-type': 'binary/octet-stream' } }));
    const untyped = await file('/api/bible/file/ENGESVO1DA/GEN/3');
    expect(untyped.status).toBe(200);
    expect(untyped.text).toBe('mp3 bytes');
    expect(untyped.headers.get('content-type')).toBe('audio/mpeg');
    // Only the link is cached, as before; never the bytes.
    expect([...cache.store.values()].some((v) => v.body.startsWith('mp3 of'))).toBe(false);
    expect((await call('/api/bible/audio/ENGESVO1DA/GEN/1')).body.offline).toBe(true);
  });

  it('has no Genesis audio for an NT-only Bible', async () => {
    const { call } = setup();
    expect((await call('/api/bible/audio/ENGWEBN2DA/GEN/1')).status).toBe(404);
    expect((await call('/api/bible/audio/ENGWEBN2DA/MAT/1')).body.offline).toBe(false);
  });

  it('never passes on a playlist or anything that names the key', async () => {
    const { up, call } = setup();
    const hls = await call('/api/bible/audio/ENGESVO1SA/GEN/1');
    expect(hls.status).toBe(404);
    // Bible Brain echoing the key anywhere in what we would pass on is refused outright.
    up.overrides.set('/bibles/filesets/ENGESVO_ET/GEN/2', () => new Response(JSON.stringify({ data: [{ verse_start: 1, verse_end: 1, verse_text: `see ?key=${KEY}` }] }), { status: 200 }));
    expect((await call('/api/bible/text/ENGESVO_ET/GEN/2')).status).toBe(502);
    up.overrides.set('/bibles/filesets/ENGESVN_ET/copyright', () => new Response(JSON.stringify({ copyright: { copyright: `key ${KEY}` } }), { status: 200 }));
    expect((await call('/api/bible/bibles/ENGESV')).status).toBe(502);
    up.overrides.set('/download/ENGESVO1DA/GEN/3', () => new Response(JSON.stringify({ data: [{ path: `https://cdn.example/a.mp3?key=${KEY}` }] }), { status: 200 }));
    expect((await call('/api/bible/audio/ENGESVO1DA/GEN/3')).status).toBe(404);
  });

  it('answers FCBH\'s verse timestamps, and 404 when it has none', async () => {
    const { call } = setup();
    expect((await call('/api/bible/timestamps/ENGESVO1DA/GEN/1')).body).toEqual({ rows: [{ verse: 0, seconds: 0 }, { verse: 1, seconds: 8.76 }, { verse: 2, seconds: 9.96 }] });
    expect((await call('/api/bible/timestamps/ENGBERO1DA/GEN/1')).status).toBe(404);
    expect((await call('/api/bible/timestamps/NOPE/GEN/1')).status).toBe(404);
  });

  it('answers our own timings in FCBH\'s shape when FCBH has none, and says a Bible we timed has timings', async () => {
    const asked: string[] = [];
    const ownTimings: OwnTimings = {
      chapter: async (fs, book, ch) => {
        asked.push(`${fs} ${book} ${ch}`);
        return fs === 'ENGWEBN2DA' && book === 'MAT' && ch === 1
          ? { introEndMs: 1500, segments: [{ verseStart: 1, startMs: 1500 }, { verseStart: 2, startMs: 7250 }, { verseStart: 4, startMs: 12_000 }] }
          : null;
      },
      filesets: async () => ['ENGESVN1DA']
    };
    const { call } = setup({ ownTimings });
    // FCBH's own come first, and ours are not asked for.
    expect((await call('/api/bible/timestamps/ENGESVO1DA/GEN/1')).body.rows).toHaveLength(3);
    expect(asked).toEqual([]);
    expect((await call('/api/bible/timestamps/ENGWEBN2DA/MAT/1')).body).toEqual({ rows: [{ verse: 0, seconds: 0 }, { verse: 1, seconds: 1.5 }, { verse: 2, seconds: 7.25 }, { verse: 4, seconds: 12 }] });
    expect((await call('/api/bible/timestamps/NOPE/GEN/1')).status).toBe(404);
    expect(asked).toEqual(['ENGWEBN2DA MAT 1', 'NOPE GEN 1']);
    const esv = (await call('/api/bible/bibles?lang=eng')).body.bibles.find((b: { bibleId: string }) => b.bibleId === 'ENGESV');
    expect(esv.timestamps).toEqual({ OT: true, NT: true });
  });

  it('turns a timing@1 into verse starts, and nothing into none', () => {
    expect(rowsOfTiming(null)).toBeNull();
    expect(rowsOfTiming({ segments: [] })).toBeNull();
    expect(rowsOfTiming({ segments: [{ verseStart: 1, startMs: 999.6 }] })).toEqual([{ verse: 0, seconds: 0 }, { verse: 1, seconds: 1 }]);
  });

  it('caches under its own URLs without the token: a day for text, a few hours for audio, and probes /download once per fileset', async () => {
    const cache = new MemoryCache();
    const first = setup({ cache });
    await first.call('/api/bible/text/ENGESVO_ET/GEN/1');
    await first.call('/api/bible/audio/ENGESVO1DA/GEN/1');
    await first.call('/api/bible/audio/ENGESVN1DA/MAT/1');
    await first.call('/api/bible/timestamps/ENGBERO1DA/GEN/1');
    const keys = [...cache.store.keys()];
    const kept = (end: string) => cache.store.get(keys.find((k) => k.endsWith(end))!)!;
    expect(keys.every((k) => !k.includes('good') && !k.includes(KEY))).toBe(true);
    expect(kept('/text/ENGESVO_ET/GEN/1').maxAge).toBe(86_400);
    const audio = kept('/audio/ENGESVO1DA/GEN/1').maxAge;
    expect(audio).toBeGreaterThan(3600);
    expect(audio).toBeLessThanOrEqual(3 * 3600);
    expect(kept('/offline/ENGESVO1DA')).toEqual({ body: 'true', maxAge: 86_400 });
    // A refusal, and the streaming link it gives, are kept an hour: Bible Brain's refusals can pass (LAN-558).
    expect(kept('/audio/ENGESVN1DA/MAT/1').maxAge).toBe(3600);
    expect(kept('/offline/ENGESVN1DA')).toEqual({ body: 'false', maxAge: 3600 });

    const second = setup({ cache });
    await second.call('/api/bible/text/ENGESVO_ET/GEN/1', 'good');
    await second.call('/api/bible/timestamps/ENGBERO1DA/GEN/1');
    await second.call('/api/bible/audio/ENGESVN1DA/MAT/2');
    // A known refusal skips /download and goes straight to the streaming link.
    expect(second.up.calls).toEqual(['/bibles/filesets/ENGESVN1DA/MAT/2']);
  });

  it("says each chapter's recording size in a book, from one call FCBH answers for the whole book, and keeps it a week", async () => {
    const { up, call, cache } = setup();
    const res = await call('/api/bible/sizes/audio/ENGESVO1DA/GEN');
    expect(res.status).toBe(200);
    // Chapter 9's file has no size: it is left out, and the phone says what is known.
    expect(res.body).toEqual({ chapters: [{ chapter: 1, bytes: 1_000_000 }, { chapter: 2, bytes: 2_000_000 }, { chapter: 3, bytes: 3_000_000 }] });
    expect(up.calls).toEqual(['/download/ENGESVO1DA/GEN']);
    const kept = [...cache.store].find(([k]) => k.endsWith('/sizes/audio/ENGESVO1DA/GEN'))![1];
    expect(kept.maxAge).toBe(7 * 86_400);
    // No signed link is kept or passed on: only numbers.
    expect(kept.body).not.toContain('cdn.example');
    await call('/api/bible/sizes/audio/ENGESVO1DA/GEN');
    expect(up.calls).toHaveLength(1);
  });

  it('gives no recording sizes for a Bible FCBH lets phones only stream, or a book it has none of', async () => {
    const { up, call } = setup();
    expect((await call('/api/bible/sizes/audio/ENGWEBN2DA/MAT')).status).toBe(403);
    // The refusal is remembered as the audio route remembers it: the next ask does not call FCBH.
    await call('/api/bible/sizes/audio/ENGWEBN2DA/MAT');
    expect(up.calls).toEqual(['/download/ENGWEBN2DA/MAT']);
    expect((await call('/api/bible/sizes/audio/ENGESVO1DA/FRT')).status).toBe(404);
  });

  // LAN-558: Bible Brain once refused one machine every /download for half an hour (LAN-517). The Worker took that
  // passing refusal as "this Bible may not be kept" and believed it a day: each phone that asked in that day was told
  // to delete its saved chapters and keep none. A refusal is now asked again after an hour.
  it('asks again an hour after Bible Brain refuses /download, so a passing refusal does not stop phones keeping a Bible for a day (LAN-558)', async () => {
    const up = bibleBrain();
    let clock = NOW;
    // A cache that forgets each answer when its max-age passes, as the Workers Cache API does.
    const store = new Map<string, { body: string; until: number }>();
    const cache: ResponseCache = {
      async match(req) {
        const hit = store.get(req.url);
        return hit && hit.until > clock ? new Response(hit.body) : undefined;
      },
      async put(req, res) {
        const maxAge = Number(/max-age=(\d+)/.exec(res.headers.get('cache-control') ?? '')?.[1]);
        store.set(req.url, { body: await res.text(), until: clock + maxAge * 1000 });
      }
    };
    // Bible Brain refuses every /download for 31 minutes, the ones it allows too, then answers as before.
    const refusedUntil = NOW + 31 * 60_000;
    const fetch: NonNullable<BibleDeps['fetch']> = async (url, init) =>
      clock < refusedUntil && new URL(url).pathname.startsWith('/api/download/') ? new Response('{}', { status: 403 }) : up.fetch(url, init);
    const deps: ApiDeps = { profileOf: async () => 'p1', orgsOf: async () => [], reports: async () => null, bible: { key: KEY, fetch, cache, now: () => clock } };
    const call = async (path: string) => {
      const res = await handleApi(new Request(`https://next.langquest.org${path}`, { headers: { authorization: 'Bearer good' } }), deps);
      const text = await res.text();
      seen.push(text);
      return { status: res.status, body: JSON.parse(text) };
    };

    // During the refusal: an admin opens the ESV, and a phone checks, as each session does, whether it may keep the
    // Old Testament audio it saved. Both are told no: the Worker cannot know yet that the refusal will pass.
    expect((await call('/api/bible/bibles/ENGESV')).body.bible.offline).toEqual({ text: false, audio: false });
    expect((await call('/api/bible/audio/ENGESVO1DA/GEN/1')).body.offline).toBe(false);
    expect((await call('/api/bible/sizes/audio/ENGESVO1DA/GEN')).status).toBe(403);
    // Within the hour the refusal is believed: no new call to /download.
    clock = NOW + 40 * 60_000;
    const before = up.calls.length;
    expect((await call('/api/bible/sizes/audio/ENGESVO1DA/GEN')).status).toBe(403);
    expect(up.calls.slice(before).filter((c) => c.startsWith('/download/'))).toEqual([]);

    // Two hours later Bible Brain allows it again, and the phone and the admin are told so.
    clock = NOW + 2 * 3600_000;
    const audio = (await call('/api/bible/audio/ENGESVO1DA/GEN/1')).body;
    expect(audio.offline).toBe(true);
    expect((await call('/api/bible/sizes/audio/ENGESVO1DA/GEN')).status).toBe(200);
    // The ESV's text may be kept again; its New Testament audio Bible Brain truly refuses, so it still may not.
    expect((await call('/api/bible/bibles/ENGESV')).body.bible.offline).toEqual({ text: true, audio: false });
    expect((await call('/api/bible/audio/ENGESVN1DA/MAT/1')).body.offline).toBe(false);
  });

  // LAN-607: `offline: false` makes a phone delete every chapter it saved of the fileset, so only a refusal says it. A
  // /download that failed (a rate limit, a server error) answered a phone the streaming link with `offline: false`.
  it('answers a phone that asks to keep a chapter 502 when /download fails, and still lets a person listen (LAN-607)', async () => {
    for (const status of [429, 500, 503]) {
      const { up, cache, call } = setup();
      const download = '/download/ENGESVO1DA/GEN/1';
      up.overrides.set(download, () => new Response('{}', { status }));
      // Someone listens: the streaming link. It is not kept, or the phone that asks next would be answered from it.
      const heard = await call('/api/bible/audio/ENGESVO1DA/GEN/1');
      expect(heard.body).toMatchObject({ url: signed('ENGESVO1DA_GEN_1.mp3'), offline: false });
      expect([...cache.store.keys()]).toEqual([]);
      expect((await call('/api/bible/audio/ENGESVO1DA/GEN/1?offline=1')).status).toBe(502);
      expect((await call('/api/bible/file/ENGESVO1DA/GEN/1')).status).toBe(502);
      // Bible Brain answers again: the phone is told at once that it may keep it.
      up.overrides.delete(download);
      expect((await call('/api/bible/audio/ENGESVO1DA/GEN/1?offline=1')).body.offline).toBe(true);
      // The fileset is now known to be allowed; another chapter failing says no more than before.
      up.overrides.set('/download/ENGESVO1DA/GEN/2', () => new Response('{}', { status }));
      expect((await call('/api/bible/audio/ENGESVO1DA/GEN/2?offline=1')).status).toBe(502);
    }
  });

  it('answers a phone that asks to keep a chapter 404 when /download has not got it, and offline: false only when refused (LAN-607)', async () => {
    const { up, call } = setup();
    up.overrides.set('/download/ENGESVO1DA/GEN/1', () => new Response('{}', { status: 404 }));
    expect((await call('/api/bible/audio/ENGESVO1DA/GEN/1?offline=1')).status).toBe(404);
    up.overrides.set('/download/ENGESVO1DA/GEN/2', () => new Response(JSON.stringify({ data: [] }), { status: 200 }));
    expect((await call('/api/bible/audio/ENGESVO1DA/GEN/2?offline=1')).status).toBe(404);
    // Truly refused, first asked and then known: the phone hears that it may only stream it.
    expect((await call('/api/bible/audio/ENGESVN1DA/MAT/1?offline=1')).body.offline).toBe(false);
    expect((await call('/api/bible/audio/ENGESVN1DA/MAT/2?offline=1')).body.offline).toBe(false);
  });

  it("measures a book's first chapter of text as a phone keeps it, for the list to say about how large its chapters are", async () => {
    const { call } = setup();
    const res = await call('/api/bible/sizes/text/ENGESVO_ET/GEN');
    const verses = (await call('/api/bible/text/ENGESVO_ET/GEN/1')).body;
    expect(res.body).toEqual({ sample: { chapter: 1, verses: 3, bytes: new TextEncoder().encode(JSON.stringify(verses)).length } });
    expect((await call('/api/bible/sizes/text/ENGESVO_ET/EXO')).status).toBe(404);
    expect((await call('/api/bible/sizes/video/ENGESVO_ET/GEN')).status).toBe(404);
  });

  it('says when a request waits on Bible Brain, and not when the cache answers it (LAN-382)', async () => {
    const up = bibleBrain();
    const cache = new MemoryCache();
    let waits = 0;
    const deps: ApiDeps = {
      profileOf: async (t) => (t === 'good' ? 'p1' : null), orgsOf: async () => [], reports: async () => null,
      bible: { key: KEY, fetch: up.fetch, cache, now: () => NOW, upstream: () => { waits++; } }
    };
    const get = async (path: string) => {
      const before = waits;
      const res = await handleApi(new Request(`https://next.langquest.org${path}`, { headers: { authorization: 'Bearer good' } }), deps);
      seen.push(await res.text());
      return { status: res.status, waited: waits > before };
    };
    expect(await get('/api/bible/bibles?lang=eng')).toEqual({ status: 200, waited: true });
    expect(await get('/api/bible/bibles?lang=eng')).toEqual({ status: 200, waited: false });
    expect(await get('/api/bible/text/ENGESVO_ET/GEN/1')).toEqual({ status: 200, waited: true });
    expect(await get('/api/bible/text/ENGESVO_ET/GEN/1')).toEqual({ status: 200, waited: false });
    // A search of the survey's list never calls Bible Brain.
    expect(await get('/api/bible/numbered?q=ENGKJV')).toEqual({ status: 200, waited: false });
    // A book's recording sizes wait on Bible Brain once, then come from the cache for a week.
    expect(await get('/api/bible/sizes/audio/ENGESVO1DA/GEN')).toEqual({ status: 200, waited: true });
    expect(await get('/api/bible/sizes/audio/ENGESVO1DA/GEN')).toEqual({ status: 200, waited: false });
    // A file comes from Bible Brain's file host each time, even with its link in the cache.
    await get('/api/bible/audio/ENGESVO1DA/GEN/1');
    expect(await get('/api/bible/file/ENGESVO1DA/GEN/1')).toEqual({ status: 200, waited: true });
  });

  /**
   * A day of Bible requests through the Worker's timing (index.ts `fetch`, requestTally.ts `timeRequest`), its
   * tally and the ops dashboard's warning, on a clock that only Bible Brain and the cache move: 60 requests
   * for 6 answers, each answer asked for 10 times.
   */
  async function bibleDay(o: { bibleBrainMs: number; cacheMs: number }) {
    let clock = NOW;
    const up = bibleBrain();
    const store = new MemoryCache();
    const cache: ResponseCache = { match: async (r) => { clock += o.cacheMs; return store.match(r); }, put: (r, res) => store.put(r, res) };
    const fetch: NonNullable<BibleDeps['fetch']> = async (u, i) => { clock += o.bibleBrainMs; return up.fetch(u, i); };
    const tally = new RequestTally(() => clock, 0);
    const paths = ['/api/bible/bibles?lang=eng', '/api/bible/bibles/ENGESV', '/api/bible/text/ENGESVO_ET/GEN/1', '/api/bible/text/ENGESVO_ET/GEN/2', '/api/bible/text/ENGESVN_ET/MAT/1', '/api/bible/timestamps/ENGESVO1DA/GEN/1'];
    for (let i = 0; i < 60; i++) {
      const request = new Request(`https://next.langquest.org${paths[i % paths.length]}`, { headers: { authorization: 'Bearer good' } });
      const res = await timeRequest(tally, request.method, new URL(request.url).pathname, (bibleBrainCalled) => handleApi(request, {
        profileOf: async (t) => (t === 'good' ? 'p1' : null), orgsOf: async () => [], reports: async () => null,
        bible: { key: KEY, fetch, cache, now: () => NOW, upstream: bibleBrainCalled }
      }), () => clock);
      expect(res.status).toBe(200);
      seen.push(await res.text());
    }
    return workerAlerts(routeRows(tally.take()?.n ?? {})).map((a) => a.text);
  }

  it('warns of slow Bible requests only when our server is slow, not when Bible Brain is (LAN-382)', async () => {
    // Bible Brain takes 1.5 s a call, as in production; our cache answers at once. The 6 first requests wait on
    // Bible Brain, 10.0% of 60: on main the dashboard said "bible" was slow.
    expect(await bibleDay({ bibleBrainMs: 1_500, cacheMs: 0 })).toEqual([]);
    // A slow cache is our server being slow: the 54 answers from it still warn, under "bible".
    expect(await bibleDay({ bibleBrainMs: 0, cacheMs: 1_200 })).toEqual(['bible: 100.0% of 54 timed requests took a second or more in the last day.']);
  });

  it('lets a local development origin call it, and nobody else', async () => {
    const { call } = setup();
    expect((await call('/api/bible/text/ENGESVO_ET/GEN/1', 'good', { origin: 'http://localhost:8081' })).headers.get('access-control-allow-origin')).toBe('http://localhost:8081');
    expect((await call('/api/bible/text/ENGESVO_ET/GEN/1', 'good', { origin: 'https://evil.example' })).headers.get('access-control-allow-origin')).toBeNull();
  });
});

describe('bibleRead (the agent teams, through the log gate)', () => {
  const read = (ask: Parameters<typeof bibleRead>[0], key: string | undefined = KEY) => {
    const up = bibleBrain();
    return { up, answer: bibleRead(ask, { key, fetch: up.fetch, cache: new MemoryCache(), now: () => NOW }) };
  };

  it('answers our route as a phone gets it, with no sign-in', async () => {
    const { answer } = read({ path: '/bibles', query: { lang: 'eng' } });
    const a = await answer;
    expect(a.status).toBe(200);
    expect((a.body as { bibles: { bibleId: string }[] }).bibles.map((b) => b.bibleId)).toEqual(['ENGESV', 'ENGWEB']);
    expect(JSON.stringify(a.body)).not.toContain(KEY);
  });

  it('answers Bible Brain\'s own answer with raw, before our filters', async () => {
    const { up, answer } = read({ path: '/bibles', raw: true, query: { language_code: 'eng' } });
    const a = await answer;
    expect(a.status).toBe(200);
    expect(JSON.stringify(a.body)).toContain('ENGVID');
    expect(up.calls).toEqual(['/bibles']);
  });

  it('refuses audio, files, other paths, the key as a query, and says when there is no key', async () => {
    for (const ask of [{ path: '/audio/ENGESVO1DA/GEN/1' }, { path: '/file/ENGESVO1DA/GEN/1' }, { path: '/download/ENGESVO1DA/GEN/1', raw: true }, { path: '/bibles', query: { key: 'x' } }]) {
      expect((await read(ask).answer).status).toBe(400);
    }
    expect((await read({ path: '/bibles' }, '').answer).status).toBe(503);
  });

  it('never passes on an answer that names the key', async () => {
    const up = bibleBrain();
    up.overrides.set('/countries', () => new Response(JSON.stringify({ data: [{ link: `https://x.example/?key=${KEY}` }] }), { status: 200 }));
    const a = await bibleRead({ path: '/countries', raw: true }, { key: KEY, fetch: up.fetch, cache: null, now: () => NOW });
    expect(a.status).toBe(502);
    expect(JSON.stringify(a.body)).not.toContain(KEY);
  });
});
