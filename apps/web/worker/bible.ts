/**
 * Bible Brain through our server (docs/reference-material.md, "The Worker's
 * Bible routes"). Phones never see the key: every answer is built here from
 * Faith Comes By Hearing's API and checked not to carry it. Audio is handed
 * out only as a signed MP3 (or WebM) link, never an HLS playlist, because
 * FCBH's playlists embed the key in their segment URLs.
 *
 * Answers are cached with the Workers Cache API under our own URLs (route
 * and parameters, never the caller's token or the key): languages, Bibles,
 * text, timestamps and copyright for a day; audio links for a few hours,
 * since FCBH signs them for about a day; a book's recording sizes for a week.
 */

import { passAudioThrough } from './sourceAudio';
import { NUMBERED_BIBLES } from './bibleNumberings';

const DBP = 'https://4.dbt.io/api';
/** Our own cache namespace; bump to drop every cached answer. */
const CACHE_ROOT = 'https://bible-cache.langquest.internal/v1';
const DAY = 86_400;
const WEEK = 7 * DAY;
const AUDIO_TTL = 3 * 3600;
/**
 * How long a refusal of `/download` (401/403) is believed before it is asked again. Bible Brain has refused one
 * machine every Bible for half an hour (LAN-517), and a refusal believed a day told every phone to delete a Bible's
 * saved chapters and keep none (LAN-558). An allowance is still believed a day.
 */
const REFUSED_TTL = 3600;
/**
 * How long one call to FCBH may take, its body included, before the route answers 502. Its answers come in a
 * second or two; a call that hangs would hold the phone's request until the app's own 2-minute limit
 * (docs/decisions/2026-11-26-every-request-ends-and-a-network-change-stops-it.md).
 */
export const DBP_LIMIT_MS = 20_000;

type Testament = 'OT' | 'NT';
export type Testaments = { OT?: string; NT?: string };

interface BibleSummary {
  bibleId: string;
  name: string;
  abbreviation: string;
  language: string;
  languageName: string;
  text: Testaments;
  audio: Testaments;
  timestamps: { OT: boolean; NT: boolean };
  /** Its numbering, as the survey of its text found it (bibleNumberings.ts, decision 198); none when it offers none. */
  numbering?: string;
}

/** A Bible Find your Bible finds by name (`/numbered?q=`), with the numbering the survey found. */
interface NumberedBible {
  bibleId: string;
  name: string;
  /** Its name in its own language, when Bible Brain has another. */
  vname?: string;
  language: string;
  languageName: string;
  numbering: string;
}

const NUMBERING = new Map(NUMBERED_BIBLES.map((b) => [b[0], b[1]]));
/** How many Bibles one search answers with. */
const FOUND = 20;

interface BibleDetail extends BibleSummary {
  books: { book: string; name: string; chapters: number; testament: Testament }[];
  copyright: { text?: string; audio?: string };
  offline: { text: boolean; audio: boolean };
}

/** The part of the Workers Cache API we use (`caches.default`). */
export interface ResponseCache {
  match(key: Request): Promise<Response | undefined>;
  put(key: Request, response: Response): Promise<void>;
}

export interface BibleDeps {
  /** The Worker secret BIBLE_BRAIN_ACCESS_KEY; optional, so a deploy never waits for it (decision 51). */
  key: string | undefined;
  /** The profile a Supabase access token belongs to, or null. */
  profileOf(token: string): Promise<string | null>;
  fetch?: (url: string, init?: RequestInit) => Promise<Response>;
  cache?: ResponseCache | null;
  waitUntil?: (p: Promise<unknown>) => void;
  now?: () => number;
  /**
   * Told each time this request calls Bible Brain (its API or its file host), so the request tally times it
   * apart from an answer out of our cache (requestTally.ts `bible_brain`, LAN-382): Bible Brain's own time
   * is not our server being slow.
   */
  upstream?: () => void;
  /**
   * Our own verse timings for Bible Brain recordings FCBH has none for, made by the batch run of fia-align
   * (timingJobs.ts, docs/decisions/2026-12-16-verse-timings-for-every-bible-brain-recording.md): the
   * `/timestamps` route answers them in FCBH's shape when FCBH has none, and a Bible's `timestamps` says so.
   */
  ownTimings?: OwnTimings;
}

/** Our timings, as the database holds them (`bible_brain_timing`, `bible_brain_timed_filesets`). */
export interface OwnTimings {
  /** A chapter's passing `timing@1` document, or null. */
  chapter(fileset: string, book: string, chapter: number): Promise<{ introEndMs?: number; segments?: { verseStart: number; startMs: number }[] } | null>;
  /** Every recording whose jobs ended with passing chapters. */
  filesets(): Promise<string[]>;
}

/** A `timing@1` document's verse starts in FCBH's shape: a verse `0` row for the heading, then each segment's start. */
export function rowsOfTiming(doc: { introEndMs?: number; segments?: { verseStart: number; startMs: number }[] } | null): { verse: number; seconds: number }[] | null {
  const segments = (doc?.segments ?? []).filter((s) => Number.isInteger(s.verseStart) && s.verseStart > 0 && Number.isFinite(s.startMs));
  if (!segments.length) return null;
  return [{ verse: 0, seconds: 0 }, ...segments.map((s) => ({ verse: s.verseStart, seconds: Math.round(s.startMs) / 1000 }))];
}

/** One fileset as FCBH lists it under a Bible. */
export interface DbpFileset {
  id: string;
  type: string;
  size: string;
  codec?: string;
  container?: string;
  bitrate?: string;
}

class Answer extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

const notFound = (what = 'That is not in Bible Brain.') => new Answer(404, what);
const upstreamFailed = () => new Answer(502, 'Bible Brain did not answer just now. Try again.');

// ---- choosing filesets -----------------------------------------------------------------------

/** Which testaments a fileset's size code covers (C complete, OT, NT, and portions like NTP or NTOTP). */
export function coverage(size: string): { OT: boolean; NT: boolean; whole: boolean } {
  const s = (size ?? '').toUpperCase();
  if (s === 'C') return { OT: true, NT: true, whole: true };
  return { OT: s.includes('OT'), NT: s.includes('NT'), whole: s === 'OT' || s === 'NT' };
}

const isOpus = (f: DbpFileset) => /opus/i.test(f.id) || /opus/i.test(f.codec ?? '') || /webm/i.test(f.container ?? '');
const kbps = (f: DbpFileset) => Number(/(\d+)/.exec(f.bitrate ?? '')?.[1] ?? (/16$/.test(f.id) ? 16 : 64));

/**
 * The text and audio filesets to use per testament: plain text, and audio
 * that is a file (never a stream, whose playlists carry the key), preferring
 * whole testaments, then MP3 over opus (FCBH's opus16 files have no
 * timestamps), then non-drama, then the higher bitrate.
 */
export function chooseFilesets(filesets: DbpFileset[]): { text: Testaments; audio: Testaments } {
  const text: Testaments = {};
  const audio: Testaments = {};
  for (const t of ['OT', 'NT'] as const) {
    const texts = filesets.filter((f) => f.type === 'text_plain' && coverage(f.size)[t]);
    const tBest = [...texts].sort((a, b) => Number(coverage(b.size).whole) - Number(coverage(a.size).whole) || (a.id < b.id ? -1 : 1))[0];
    if (tBest) text[t] = tBest.id;
    const audios = filesets.filter((f) => (f.type === 'audio' || f.type === 'audio_drama') && coverage(f.size)[t]);
    const score = (f: DbpFileset) => [Number(coverage(f.size).whole), Number(!isOpus(f)), Number(f.type === 'audio'), kbps(f)];
    const aBest = [...audios].sort((a, b) => {
      const [x, y] = [score(a), score(b)];
      for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return y[i]! - x[i]!;
      return a.id < b.id ? -1 : 1;
    })[0];
    if (aBest) audio[t] = aBest.id;
  }
  return { text, audio };
}

/** Every fileset FCBH lists under a Bible, from all of its buckets (`dbp-prod`, `dbp-vid`). */
const allFilesets = (filesets: unknown): DbpFileset[] =>
  filesets && typeof filesets === 'object' ? Object.values(filesets as Record<string, DbpFileset[]>).flat().filter((f) => f && typeof f.id === 'string') : [];

/** Bible ids start with the language's three letters: ENGESV is the ESV. */
export const abbreviationOf = (bibleId: string) => (bibleId.length > 3 ? bibleId.slice(3) : bibleId);

/** `[verseStart, verseEnd, text]` rows from FCBH's verses; a bridge (38–39) is one row. */
export function versesOf(rows: unknown): [number, number, string][] {
  if (!Array.isArray(rows)) return [];
  const out: [number, number, string][] = [];
  for (const r of rows as Record<string, unknown>[]) {
    const start = Number(r['verse_start']);
    const end = r['verse_end'] === null || r['verse_end'] === undefined ? start : Number(r['verse_end']);
    if (!Number.isInteger(start) || !Number.isInteger(end) || typeof r['verse_text'] !== 'string') continue;
    out.push([start, Math.max(start, end), (r['verse_text'] as string).trim()]);
  }
  return out;
}

/** When a CloudFront signed link stops working (`Expires`, in seconds). */
function expiryOf(link: string, fallbackMs: number): number {
  try {
    const s = Number(new URL(link).searchParams.get('Expires'));
    return Number.isFinite(s) && s > 0 ? s * 1000 : fallbackMs;
  } catch {
    return fallbackMs;
  }
}

/** A link we may hand to a phone: https, an MP3 or WebM file, nothing that names the key. */
function mediaLink(path: unknown, key: string): string | null {
  if (typeof path !== 'string' || leaks(path, key)) return null;
  try {
    const u = new URL(path);
    if (u.protocol !== 'https:' || !/\.(mp3|webm)$/i.test(u.pathname)) return null;
    if (u.searchParams.has('key')) return null;
    return u.toString();
  } catch {
    return null;
  }
}

const leaks = (text: string, key: string) => key.length > 0 && (text.includes(key) || text.includes(encodeURIComponent(key)));

// ---- the handler -----------------------------------------------------------------------------

const ID = /^[A-Za-z0-9_-]{2,40}$/;
const BOOK = /^[A-Z0-9]{3}$/;

export async function handleBible(request: Request, deps: BibleDeps): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/bible/, '');
  const route = matchRoute(path);
  if (!route) return json(404, { error: 'Not found.' });
  if (request.method !== 'GET') return json(405, { error: 'Only GET is supported.' });
  const token = /^Bearer (.+)$/.exec(request.headers.get('authorization') ?? '')?.[1];
  const profileId = token ? await deps.profileOf(token) : null;
  if (!profileId) return json(401, { error: 'Sign in again.' });
  const key = deps.key?.trim();
  if (!key) return json(503, { error: 'Bible Brain is not set up on this server yet.' });

  const bible = new BibleBrain(key, deps);
  try {
    if (route.name === 'file') return await bible.file(route.fileset, route.book, route.chapter);
    const { body, maxAge } = await bible.answer(route, url.searchParams);
    return bible.respond(200, body, maxAge);
  } catch (e) {
    if (e instanceof Answer) return bible.respond(e.status, { error: e.message }, 0);
    console.error('bible:', e instanceof Error ? e.message : 'failed');
    return bible.respond(502, { error: 'Bible Brain did not answer just now. Try again.' }, 0);
  }
}

/**
 * What the agent teams may read of Bible Brain, through the ops dashboard's
 * log gate (`bible-brain`, apps/admin/src/logsApis.ts) and the JobStatus
 * entrypoint (jobStatus.ts): to check a cause against the source (LAN-381:
 * which Bibles Bible Brain holds for a language, and which of them More Bibles
 * shows). Read only, no sign-in, and never the key.
 *
 * - `path` alone: one of our own routes above, as a phone gets it (`/bibles`
 *   with `lang`, `/bibles/<id>`, `/languages`, `/text/<fileset>/<book>/<ch>`,
 *   `/sizes/<audio|text>/<fileset>/<book>`), but not audio: its answers are
 *   signed links to a file.
 * - `raw: true`: the same GET on Bible Brain's own API (`/bibles`,
 *   `/bibles/<id>`, `/bibles/<id>/book`, `/bibles/filesets/<id>/<book>/<ch>`,
 *   `/languages`, `/languages/<id>`, `/countries`), before our filters.
 */
export interface BibleReadAsk {
  path: string;
  raw?: boolean;
  query?: Record<string, string>;
}

const BIBLE_RAW_PATH = /^\/(languages(\/[A-Za-z0-9_-]{1,40})?|countries|bibles(\/[A-Za-z0-9_-]{2,40}(\/book)?)?|bibles\/filesets\/[A-Za-z0-9_-]{2,40}\/[A-Z0-9]{3}\/\d{1,3})$/;
const QUERY_NAME = /^[a-z_]{1,30}$/;
const QUERY_VALUE = /^[A-Za-z0-9_.,: -]{0,80}$/;

export async function bibleRead(ask: BibleReadAsk, deps: Omit<BibleDeps, 'profileOf'>): Promise<{ status: number; body: unknown }> {
  const key = deps.key?.trim();
  if (!key) return { status: 503, body: { error: 'Bible Brain is not set up on this server (BIBLE_BRAIN_ACCESS_KEY).' } };
  const path = typeof ask?.path === 'string' ? ask.path : '';
  const query: Record<string, string> = {};
  for (const [k, v] of Object.entries(ask?.query ?? {}).slice(0, 8)) {
    if (!QUERY_NAME.test(k) || k === 'key' || k === 'v' || typeof v !== 'string' || !QUERY_VALUE.test(v)) return { status: 400, body: { error: `query ${k}: a name of letters and a short plain value` } };
    query[k] = v;
  }
  const bible = new BibleBrain(key, { ...deps, profileOf: async () => null });
  try {
    if (ask.raw === true) {
      if (!BIBLE_RAW_PATH.test(path)) return { status: 400, body: { error: 'raw path: /bibles, /bibles/<id>, /bibles/<id>/book, /bibles/filesets/<id>/<BOOK>/<chapter>, /languages, /languages/<id> or /countries' } };
      return bible.checked(await bible.raw(path, query));
    }
    const route = matchRoute(path);
    if (!route || route.name === 'file' || route.name === 'audio') return { status: 400, body: { error: 'path: /languages, /languages/all, /bibles (lang=), /numbered (q=), /bibles/<id>, /text/<fileset>/<BOOK>/<chapter>, /timestamps/<fileset>/<BOOK>/<chapter> or /sizes/<audio|text>/<fileset>/<BOOK>' } };
    return bible.checked({ status: 200, body: (await bible.answer(route, new URLSearchParams(query))).body });
  } catch (e) {
    if (e instanceof Answer) return { status: e.status, body: { error: e.message } };
    return { status: 502, body: { error: 'Bible Brain did not answer just now.' } };
  }
}

type Route =
  | { name: 'languages' }
  | { name: 'allLanguages' }
  | { name: 'bibles' }
  | { name: 'numbered' }
  | { name: 'bible'; bibleId: string }
  | { name: 'text' | 'audio' | 'timestamps' | 'file'; fileset: string; book: string; chapter: number }
  | { name: 'audioSizes' | 'textSample'; fileset: string; book: string };

function matchRoute(path: string): Route | null {
  if (path === '/languages') return { name: 'languages' };
  if (path === '/languages/all') return { name: 'allLanguages' };
  if (path === '/bibles') return { name: 'bibles' };
  if (path === '/numbered') return { name: 'numbered' };
  let m = /^\/bibles\/([^/]+)$/.exec(path);
  if (m) return ID.test(m[1]!) ? { name: 'bible', bibleId: m[1]! } : null;
  m = /^\/sizes\/(audio|text)\/([^/]+)\/([^/]+)$/.exec(path);
  if (m) return ID.test(m[2]!) && BOOK.test(m[3]!) ? { name: m[1] === 'audio' ? 'audioSizes' : 'textSample', fileset: m[2]!, book: m[3]! } : null;
  m = /^\/(text|audio|timestamps|file)\/([^/]+)\/([^/]+)\/(\d{1,3})$/.exec(path);
  if (m && ID.test(m[2]!) && BOOK.test(m[3]!) && Number(m[4]) >= 1) {
    return { name: m[1] as 'text' | 'audio' | 'timestamps' | 'file', fileset: m[2]!, book: m[3]!, chapter: Number(m[4]) };
  }
  return null;
}

function json(status: number, body: unknown, maxAge = 0): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': maxAge > 0 ? `private, max-age=${maxAge}` : 'private, no-store' }
  });
}

/**
 * The surveyed Bibles whose id, name or language holds every word of `query`
 * ("hindi o.v.", "ENGKJV"), the id itself first. No call to Bible Brain: the
 * list is the survey's (bibleNumberings.ts).
 */
function numbered(query: string): NumberedBible[] {
  const q = query.trim().toLowerCase();
  if (q.length < 2 || q.length > 60) throw new Answer(400, 'Search with at least two letters.');
  const words = q.split(/\s+/);
  const hits = NUMBERED_BIBLES.filter(([id, , name, vname, iso, language]) => {
    const text = `${id} ${name} ${vname} ${iso} ${language}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
  const exact = hits.filter((b) => b[0].toLowerCase() === q);
  return [...exact, ...hits.filter((b) => !exact.includes(b))].slice(0, FOUND).map(([bibleId, numbering, name, vname, language, languageName]) => ({
    bibleId, name, ...(vname ? { vname } : {}), language, languageName, numbering
  }));
}

class BibleBrain {
  private readonly fetchImpl: (url: string, init?: RequestInit) => Promise<Response>;
  private readonly now: () => number;

  constructor(private readonly key: string, private readonly deps: BibleDeps) {
    const call = deps.fetch ?? ((u: string, i?: RequestInit) => fetch(u, i));
    this.fetchImpl = (u, i) => {
      deps.upstream?.();
      return call(u, i);
    };
    this.now = deps.now ?? Date.now;
  }

  /** The last line of defence: nothing that names the key leaves this Worker. */
  respond(status: number, body: unknown, maxAge: number): Response {
    const text = JSON.stringify(body);
    if (leaks(text, this.key)) return json(502, { error: 'Bible Brain answered with something we cannot pass on.' });
    return json(status, body, maxAge);
  }

  /** An answer for the agent teams (bibleRead), checked as `respond` checks one. */
  checked(a: { status: number; body: unknown }): { status: number; body: unknown } {
    return leaks(JSON.stringify(a.body), this.key) ? { status: 502, body: { error: 'Bible Brain answered with something we cannot pass on.' } } : a;
  }

  /** One GET on Bible Brain's own API, for bibleRead: its JSON, or its status with no body. */
  async raw(path: string, query: Record<string, string>): Promise<{ status: number; body: unknown }> {
    const r = await this.dbp(path, query);
    return r.status === 200 ? r : { status: r.status, body: { error: `Bible Brain answered HTTP ${r.status}.` } };
  }

  async answer(route: Route, q: URLSearchParams): Promise<{ body: unknown; maxAge: number }> {
    switch (route.name) {
      case 'languages': return { body: { languages: await this.languages(q.get('q') ?? '') }, maxAge: 3600 };
      case 'allLanguages': return { body: { languages: await this.allLanguages() }, maxAge: 3600 };
      case 'bibles': return { body: { bibles: await this.bibles(q.get('lang') ?? '') }, maxAge: 3600 };
      case 'numbered': return { body: { bibles: numbered(q.get('q') ?? '') }, maxAge: 3600 };
      case 'bible': return { body: { bible: await this.bible(route.bibleId) }, maxAge: 3600 };
      case 'text': return { body: { verses: await this.text(route.fileset, route.book, route.chapter) }, maxAge: 3600 };
      case 'timestamps': {
        const rows = await this.timestamps(route.fileset, route.book, route.chapter);
        if (!rows) throw notFound('Bible Brain has no timestamps for this chapter.');
        return { body: { rows }, maxAge: 3600 };
      }
      case 'audio': {
        const a = await this.audio(route.fileset, route.book, route.chapter, q.get('offline') === '1');
        return { body: a, maxAge: Math.max(0, Math.min(3600, Math.floor((Date.parse(a.expiresAt) - this.now()) / 1000) - 3600)) };
      }
      case 'audioSizes': return { body: { chapters: await this.audioSizes(route.fileset, route.book) }, maxAge: 3600 };
      case 'textSample': return { body: { sample: await this.textSample(route.fileset, route.book) }, maxAge: 3600 };
      case 'file': throw notFound();
    }
  }

  /**
   * A chapter's audio file itself, for a browser keeping it offline
   * (decisions.md 201): the page cannot read FCBH's links itself. Only a
   * fileset FCBH lets us download, and nothing is kept on the way.
   */
  async file(fileset: string, book: string, chapter: number): Promise<Response> {
    const a = await this.audio(fileset, book, chapter, true);
    if (!a.offline) throw new Answer(403, 'This Bible can be heard here, but not kept.');
    return passAudioThrough(this.fetchImpl, a.url);
  }

  // ---- upstream and cache --------------------------------------------------------------------

  /** One call to FCBH, held to `DBP_LIMIT_MS`. 200 gives the JSON; any other status is returned without its body. */
  private async dbp(path: string, query: Record<string, string> = {}): Promise<{ status: number; body: unknown }> {
    const u = new URL(`${DBP}${path}`);
    u.searchParams.set('v', '4');
    for (const [k, v] of Object.entries(query)) u.searchParams.set(k, v);
    u.searchParams.set('key', this.key);
    let res: Response;
    try {
      res = await this.fetchImpl(u.toString(), { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(DBP_LIMIT_MS) });
    } catch {
      throw upstreamFailed();
    }
    if (!res.ok) return { status: res.status, body: null };
    try {
      return { status: 200, body: await res.json() };
    } catch {
      throw upstreamFailed();
    }
  }

  private async dbpData(path: string, query: Record<string, string> = {}): Promise<unknown> {
    const r = await this.dbp(path, query);
    if (r.status === 404) throw notFound();
    if (r.status !== 200) throw upstreamFailed();
    return (r.body as { data?: unknown })?.data;
  }

  /** A value cached under our own URL for `ttl` seconds (or the seconds `ttl` gives for it); null is cached too. */
  private async cached<T>(name: string, ttl: number | ((v: T) => number), make: () => Promise<T>): Promise<T> {
    const cache = this.deps.cache;
    const req = new Request(`${CACHE_ROOT}/${name}`);
    if (cache) {
      const hit = await cache.match(req).catch(() => undefined);
      if (hit) return (await hit.json()) as T;
    }
    const value = await make();
    const seconds = typeof ttl === 'function' ? ttl(value) : ttl;
    const text = JSON.stringify(value ?? null);
    if (cache && seconds > 0 && !leaks(text, this.key)) {
      const put = cache.put(req, new Response(text, { headers: { 'content-type': 'application/json', 'cache-control': `max-age=${seconds}` } })).catch(() => undefined);
      if (this.deps.waitUntil) this.deps.waitUntil(put);
      else await put;
    }
    return value;
  }

  // ---- routes ----------------------------------------------------------------------------------

  private async languages(query: string) {
    const q = query.trim();
    if (q.length < 2 || q.length > 60) throw new Answer(400, 'Search with at least two letters, or a language code.');
    return this.cached(`languages/${encodeURIComponent(q.toLowerCase())}`, DAY, async () => {
      const rows: Record<string, unknown>[] = [];
      if (/^[a-z]{3}$/i.test(q)) {
        const exact = await this.dbp('/languages', { language_code: q.toLowerCase() });
        if (exact.status === 200) rows.push(...arr((exact.body as { data?: unknown }).data));
      }
      const found = await this.dbp(`/languages/search/${encodeURIComponent(q)}`);
      if (found.status === 200) rows.push(...arr((found.body as { data?: unknown }).data));
      else if (found.status !== 404 && rows.length === 0) throw upstreamFailed();
      const byCode = new Map<string, { code: string; name: string; autonym?: string; bibles: number }>();
      for (const r of rows) {
        const code = typeof r['iso'] === 'string' ? r['iso'] : '';
        if (!/^[a-z]{3}$/.test(code)) continue;
        const bibles = Number(r['bibles'] ?? 0) || 0;
        const seen = byCode.get(code);
        if (seen) {
          seen.bibles = Math.max(seen.bibles, bibles);
          continue;
        }
        const autonym = typeof r['autonym'] === 'string' && r['autonym'] ? r['autonym'] : undefined;
        byCode.set(code, { code, name: String(r['name'] ?? code), ...(autonym ? { autonym } : {}), bibles });
      }
      const code = q.toLowerCase();
      return [...byCode.values()].filter((l) => l.bibles > 0)
        .sort((a, b) => Number(b.code === code) - Number(a.code === code) || b.bibles - a.bibles || (a.name < b.name ? -1 : 1))
        .slice(0, 50);
    });
  }

  /**
   * Every language Bible Brain has Bibles in, one row per ISO code (the most
   * Bibles' name), most Bibles first, cached a day: what a language list
   * offers before anyone types. FCBH lists 150 languages a page, so this is
   * about 18 calls. Its count takes in Bibles our key cannot open: the app
   * counts a language's own list for the number it shows.
   */
  private allLanguages() {
    return this.cached('languages-all', DAY, async () => {
      const byCode = new Map<string, { code: string; name: string; autonym?: string; bibles: number }>();
      for (let page = 1; page <= 40; page++) {
        const r = await this.dbp('/languages', { limit: '150', page: String(page) });
        if (r.status !== 200) {
          if (page === 1) throw upstreamFailed();
          break;
        }
        const body = r.body as { data?: unknown; meta?: { pagination?: { total_pages?: number; last_page?: number } } };
        for (const row of arr(body.data)) {
          const code = typeof row['iso'] === 'string' ? row['iso'] : '';
          const bibles = Number(row['bibles'] ?? 0) || 0;
          if (!/^[a-z]{3}$/.test(code) || bibles <= 0) continue;
          const seen = byCode.get(code);
          if (seen && seen.bibles >= bibles) continue;
          const autonym = typeof row['autonym'] === 'string' && row['autonym'] ? row['autonym'] : seen?.autonym;
          byCode.set(code, { code, name: String(row['name'] ?? code), ...(autonym ? { autonym } : {}), bibles: Math.max(bibles, seen?.bibles ?? 0) });
        }
        const last = Number(body.meta?.pagination?.total_pages ?? body.meta?.pagination?.last_page ?? 1);
        if (page >= last || arr(body.data).length === 0) break;
      }
      return [...byCode.values()].sort((a, b) => b.bibles - a.bibles || (a.code < b.code ? -1 : 1));
    });
  }

  /** Every fileset FCBH has timestamps for (`GET /timestamps`), cached a day. */
  private timestamped(): Promise<string[]> {
    return this.cached('timestamped', DAY, async () => {
      const r = await this.dbp('/timestamps');
      const own = this.deps.ownTimings ? await this.deps.ownTimings.filesets().catch(() => []) : [];
      if (r.status !== 200) return own;
      const list = Array.isArray(r.body) ? r.body : arr((r.body as { data?: unknown })?.data);
      const fcbh = (list as unknown[]).map((x) => (typeof x === 'string' ? x : (x as { fileset_id?: unknown })?.fileset_id)).filter((x): x is string => typeof x === 'string');
      // Ours too: a Bible our batch run timed has verse timings as much as one FCBH timed.
      return [...new Set([...fcbh, ...own])];
    });
  }

  private async summaryOf(b: Record<string, unknown>, stamped: Set<string>): Promise<BibleSummary | null> {
    const bibleId = typeof b['abbr'] === 'string' ? b['abbr'] : '';
    if (!ID.test(bibleId)) return null;
    const { text, audio } = chooseFilesets(allFilesets(b['filesets']));
    return {
      bibleId,
      name: String(b['name'] ?? b['vname'] ?? bibleId),
      abbreviation: abbreviationOf(bibleId),
      language: String(b['iso'] ?? ''),
      languageName: String(b['language'] ?? b['iso'] ?? ''),
      text,
      audio,
      timestamps: { OT: !!audio.OT && stamped.has(audio.OT), NT: !!audio.NT && stamped.has(audio.NT) },
      ...(NUMBERING.has(bibleId) ? { numbering: NUMBERING.get(bibleId)! } : {})
    };
  }

  private async bibles(lang: string): Promise<BibleSummary[]> {
    if (!/^[a-z]{3}$/.test(lang)) throw new Answer(400, 'Name a language by its ISO 639-3 code (fra).');
    return this.cached(`bibles/${lang}`, DAY, async () => {
      const stamped = new Set(await this.timestamped());
      const out: BibleSummary[] = [];
      for (let page = 1; page <= 5; page++) {
        const r = await this.dbp('/bibles', { language_code: lang, limit: '100', page: String(page) });
        if (r.status === 404) break;
        if (r.status !== 200) throw upstreamFailed();
        const body = r.body as { data?: unknown; meta?: { pagination?: { last_page?: number; total_pages?: number } } };
        for (const b of arr(body.data)) {
          const s = await this.summaryOf(b, stamped);
          if (s && (s.text.OT || s.text.NT || s.audio.OT || s.audio.NT)) out.push(s);
        }
        const last = Number(body.meta?.pagination?.last_page ?? body.meta?.pagination?.total_pages ?? 1);
        if (page >= last) break;
      }
      return out;
    });
  }

  private async bible(bibleId: string): Promise<BibleDetail> {
    // A Bible that says a medium may not be kept is asked again as soon as the refusal is (REFUSED_TTL).
    const refuses = (d: BibleDetail) => (hasSome(d.text) && !d.offline.text) || (hasSome(d.audio) && !d.offline.audio);
    return this.cached(`bible/${bibleId}`, (d) => (refuses(d) ? REFUSED_TTL : DAY), async () => {
      const data = await this.dbpData(`/bibles/${encodeURIComponent(bibleId)}`);
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw notFound();
      const b = data as Record<string, unknown>;
      const summary = await this.summaryOf({ ...b, abbr: b['abbr'] ?? bibleId }, new Set(await this.timestamped()));
      if (!summary) throw notFound();
      // FCBH marks the deuterocanon 'AP'; it is listed with the Old Testament.
      const listed = arr(b['books']).flatMap((x) => {
        const book = String(x['book_id'] ?? '');
        const chapters = Array.isArray(x['chapters']) ? (x['chapters'] as unknown[]).filter((c) => Number.isInteger(Number(c))).length : 0;
        if (!BOOK.test(book) || chapters === 0) return [];
        return [{ book, name: String(x['name'] ?? book), chapters, testament: (x['testament'] === 'NT' ? 'NT' : 'OT') as Testament, raw: x['testament'] }];
      });
      const books = listed.map(({ raw: _raw, ...x }) => x);
      // Probe with a book the testament's fileset surely has (not the deuterocanon).
      const firstOf = (t: Testament) => listed.find((x) => x.raw === t)?.book;
      const allowed = async (sets: Testaments) => {
        const ids = (['OT', 'NT'] as const).flatMap((t) => (sets[t] ? [[sets[t]!, t] as const] : []));
        if (ids.length === 0) return false;
        for (const [id, t] of ids) {
          const book = firstOf(t);
          if (!book || !(await this.offlineAllowed(id, book, 1))) return false;
        }
        return true;
      };
      const pick = (sets: Testaments) => sets.NT ?? sets.OT;
      const [textCopy, audioCopy] = await Promise.all([pick(summary.text), pick(summary.audio)].map((id) => (id ? this.copyright(id) : Promise.resolve(undefined))));
      return {
        ...summary,
        books,
        copyright: { ...(textCopy ? { text: textCopy } : {}), ...(audioCopy ? { audio: audioCopy } : {}) },
        offline: { text: await allowed(summary.text), audio: await allowed(summary.audio) }
      };
    });
  }

  private copyright(fileset: string): Promise<string | undefined> {
    return this.cached(`copyright/${fileset}`, DAY, async () => {
      const r = await this.dbp(`/bibles/filesets/${encodeURIComponent(fileset)}/copyright`);
      if (r.status !== 200) return undefined;
      const c = (r.body as { copyright?: { copyright?: unknown } })?.copyright?.copyright;
      return typeof c === 'string' && c.trim() ? c.trim() : undefined;
    }).then((v) => v ?? undefined);
  }

  /**
   * Whether `/download` answers for our key, probed once per fileset (with the
   * chapter at hand): an allowance is cached a day, a refusal (401/403) an hour
   * (REFUSED_TTL). Only a refusal says no; a missing chapter says nothing about
   * the fileset.
   */
  private async offlineAllowed(fileset: string, book: string, chapter: number): Promise<boolean> {
    const known = await this.knownOffline(fileset);
    if (known !== undefined) return known;
    const r = await this.dbp(`/download/${encodeURIComponent(fileset)}/${book}/${chapter}`);
    if (r.status === 200) return this.rememberOffline(fileset, true);
    if (r.status === 401 || r.status === 403) return this.rememberOffline(fileset, false);
    return false;
  }

  private async knownOffline(fileset: string): Promise<boolean | undefined> {
    const cache = this.deps.cache;
    if (!cache) return undefined;
    const hit = await cache.match(new Request(`${CACHE_ROOT}/offline/${fileset}`)).catch(() => undefined);
    return hit ? Boolean(await hit.json()) : undefined;
  }

  private async rememberOffline(fileset: string, allowed: boolean): Promise<boolean> {
    return this.cached(`offline/${fileset}`, allowed ? DAY : REFUSED_TTL, async () => allowed);
  }

  private text(fileset: string, book: string, chapter: number) {
    return this.cached(`text/${fileset}/${book}/${chapter}`, DAY, async () => {
      const verses = versesOf(await this.dbpData(`/bibles/filesets/${encodeURIComponent(fileset)}/${book}/${chapter}`));
      if (verses.length === 0) throw notFound('Bible Brain has no text for this chapter.');
      return verses;
    });
  }

  private timestamps(fileset: string, book: string, chapter: number) {
    return this.cached(`timestamps/${fileset}/${book}/${chapter}`, DAY, async () => {
      const r = await this.dbp(`/timestamps/${encodeURIComponent(fileset)}/${book}/${chapter}`);
      // FCBH has none: ours, when the batch run timed the chapter and it passed its check.
      const own = async () => (this.deps.ownTimings ? rowsOfTiming(await this.deps.ownTimings.chapter(fileset, book, chapter)) : null);
      if (r.status === 404) return own();
      if (r.status !== 200) throw upstreamFailed();
      const rows = arr((r.body as { data?: unknown })?.data).flatMap((x) => {
        const verse = Number(x['verse_start']);
        const seconds = Number(x['timestamp']);
        return Number.isInteger(verse) && Number.isFinite(seconds) ? [{ verse, seconds }] : [];
      });
      return rows.length ? rows : own();
    });
  }

  /**
   * Each chapter's recording size in a book, before a phone downloads it (docs/reference-material.md, "Bible Brain's
   * sizes"): FCBH's `/download` with no chapter lists the book's files with `filesize_in_bytes`, in one call. A chapter
   * counts its first file, the one `audio` hands a phone; a file with no size is left out. Only a fileset FCBH lets
   * phones keep has sizes to say: a refusal is remembered as `audio` remembers it. Kept a week: FCBH seldom replaces a
   * file, and a size a little old still says how large a download is.
   */
  private async audioSizes(fileset: string, book: string): Promise<{ chapter: number; bytes: number }[]> {
    if ((await this.knownOffline(fileset)) === false) throw new Answer(403, 'This Bible can be heard here, but not kept.');
    return this.cached(`sizes/audio/${fileset}/${book}`, WEEK, async () => {
      const r = await this.dbp(`/download/${encodeURIComponent(fileset)}/${book}`);
      if (r.status === 401 || r.status === 403) {
        await this.rememberOffline(fileset, false);
        throw new Answer(403, 'This Bible can be heard here, but not kept.');
      }
      if (r.status === 404) throw notFound('Bible Brain has no audio for this book.');
      if (r.status !== 200) throw upstreamFailed();
      const first = new Map<number, number>();
      for (const row of arr((r.body as { data?: unknown })?.data)) {
        const chapter = Number(row['chapter_start']);
        if (!Number.isInteger(chapter) || chapter < 1 || first.has(chapter)) continue;
        first.set(chapter, Number(row['filesize_in_bytes']));
      }
      return [...first].filter(([, bytes]) => Number.isFinite(bytes) && bytes > 0).sort(([a], [b]) => a - b).map(([chapter, bytes]) => ({ chapter, bytes }));
    });
  }

  /**
   * A book's first chapter of text as a phone keeps it (the `text` answer, in UTF-8 bytes) and its verses: the list
   * says about how large each chapter is from its verses (docs/reference-material.md, "Bible Brain's sizes"). FCBH
   * lists no size for text, and one chapter is one call, kept a day as `text` keeps it.
   */
  private async textSample(fileset: string, book: string): Promise<{ chapter: number; verses: number; bytes: number }> {
    const verses = await this.text(fileset, book, 1);
    return { chapter: 1, verses: verses.length, bytes: new TextEncoder().encode(JSON.stringify({ verses })).length };
  }

  /**
   * A chapter's audio link. `keep`: the caller asks in order to keep the file (`?offline=1`, the `file` route), and a
   * phone told `offline: false` deletes every chapter it kept of the fileset. So such a caller hears it only when
   * Bible Brain refuses (401/403); a `/download` that failed, or has not got the chapter, is an error (LAN-607).
   * Whoever only listens gets the streaming link either way.
   */
  private audio(fileset: string, book: string, chapter: number, keep: boolean) {
    type Audio = { url: string; durationMs?: number; bytes?: number; expiresAt: string; offline: boolean };
    // A streaming-only link is kept no longer than the refusal behind it, so a phone hears soon that it may keep it.
    // One given because /download failed is not kept: the next phone that asks to keep the chapter would read it as a refusal.
    let refused = false;
    const ttl = (a: Audio) => (!a.offline && !refused ? 0 : Math.min(a.offline ? AUDIO_TTL : REFUSED_TTL, Math.floor((Date.parse(a.expiresAt) - this.now()) / 1000) - 3600));
    return this.cached<Audio>(`audio/${fileset}/${book}/${chapter}`, ttl, async () => {
      const path = `${encodeURIComponent(fileset)}/${book}/${chapter}`;
      let row: Record<string, unknown> | undefined;
      let offline = false;
      // Whether /download is allowed is learnt from the request itself the first time.
      const known = await this.knownOffline(fileset);
      refused = known === false;
      if (!refused) {
        const r = await this.dbp(`/download/${path}`);
        if (r.status === 200) {
          row = arr((r.body as { data?: unknown })?.data)[0];
          offline = true;
          if (known === undefined) await this.rememberOffline(fileset, true);
        } else if (r.status === 401 || r.status === 403) {
          refused = true;
          await this.rememberOffline(fileset, false);
        }
        if (keep && !row && !refused) throw r.status === 200 || r.status === 404 ? notFound('Bible Brain has no audio to keep for this chapter.') : upstreamFailed();
      }
      if (!row) {
        offline = false;
        row = arr(await this.dbpData(`/bibles/filesets/${path}`))[0];
      }
      if (!row) throw notFound('Bible Brain has no audio for this chapter.');
      const url = mediaLink(row['path'], this.key);
      if (!url) throw notFound('Bible Brain has no audio file for this chapter that can be passed on.');
      const duration = Number(row['duration']);
      const bytes = Number(row['filesize_in_bytes']);
      return {
        url,
        ...(Number.isFinite(duration) && duration > 0 ? { durationMs: Math.round(duration * 1000) } : {}),
        ...(Number.isFinite(bytes) && bytes > 0 ? { bytes } : {}),
        expiresAt: new Date(expiryOf(url, this.now() + 6 * 3600_000)).toISOString(),
        offline
      };
    });
  }
}

const hasSome = (t: Testaments) => !!(t.OT || t.NT);
const arr = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
