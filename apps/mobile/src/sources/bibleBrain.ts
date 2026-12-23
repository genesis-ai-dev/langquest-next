// Bible Brain through our Worker (docs/reference-material.md, "The Worker's
// Bible routes"). The key stays on the server; the phone sends the person's
// Supabase access token, as the reports client does. JSON answers that do
// not change (a chapter's text, FCBH's timestamps, a Bible's books) are kept
// on the device, so text keeps working offline once seen. Audio links expire
// and are never kept; their bytes go through offline.ts, and only when the
// Worker says the fileset may be kept.
//
// No React Native here: the cache and fetch are given, so tests run it
// against a small fake Worker. Errors are worded in the language showing;
// the Worker's own error text is English, so it is never shown.
import { t } from '../i18n';

type Testaments = { OT?: string; NT?: string };

export interface BibleSummary {
  bibleId: string;
  name: string;
  abbreviation: string;
  language: string;
  languageName: string;
  text: Testaments;
  audio: Testaments;
  timestamps: { OT: boolean; NT: boolean };
  /** Its numbering, as the survey of its text found it (decision 198); none when it fits none offered. */
  numbering?: string;
}

/** A Bible the survey numbered, found by name (Find your Bible, decision 198). */
export interface NumberedBible {
  bibleId: string;
  name: string;
  /** Its name in its own language, when Bible Brain has another. */
  vname?: string;
  /** ISO 639-3. */
  language: string;
  languageName: string;
  numbering: string;
}

export interface BibleDetail extends BibleSummary {
  books: { book: string; name: string; chapters: number; testament: 'OT' | 'NT' }[];
  copyright: { text?: string; audio?: string };
  /** `/download` allowed for our key: phones may keep it. */
  offline: { text: boolean; audio: boolean };
}

export interface BibleLanguage {
  code: string;
  name: string;
  autonym?: string;
  /** Bible Brain's own count, which takes in Bibles our key cannot open: for order only (useBibleBrainBibles counts what opens). */
  bibles: number;
}
interface AudioLink { url: string; durationMs?: number; bytes?: number; expiresAt: string; offline: boolean }
type VerseText = [number, number, string];

/** Why an answer did not come: no connection, Bible Brain not set up on the server (or its routes not deployed), nothing there, or signed out. Its message is for the person. */
type BibleErrorKind = 'offline' | 'unavailable' | 'not_found' | 'signed_out' | 'failed';

export class BibleError extends Error {
  override name = 'BibleError';
  constructor(message: string, readonly kind: BibleErrorKind, readonly status: number | null = null) {
    super(message);
  }
}

/** A small key-value store for JSON text (AsyncStorage in the app, a Map in tests). */
export interface JsonCache {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

interface BibleBrainServer {
  /** The Worker's origin without a trailing slash; '' for the page's own origin. */
  baseUrl: string;
  token(): Promise<string | null>;
  fetch?: typeof fetch;
}

/** Every key this client writes starts with this, so a listing finds them. */
export const CACHE_PREFIX = 'biblebrain:';

/** A Bible's detail is asked again after this long when connected: FCBH may withdraw `/download`. */
const DETAIL_FRESH_MS = 24 * 60 * 60 * 1000;
/** A book's sizes before it comes are asked again after this long when connected: FCBH seldom replaces a file. */
const SIZES_FRESH_MS = 7 * 24 * 60 * 60 * 1000;
/** A chapter with no verse timings is asked again after a week: LangQuest's batch run may have timed it since. */
const NO_TIMESTAMPS_FRESH_MS = 7 * 24 * 60 * 60 * 1000;
/** Bible Brain's whole language list is asked again after this long when connected. */
const LANGUAGES_FRESH_MS = 24 * 60 * 60 * 1000;

export class BibleBrainClient {
  constructor(private readonly server: BibleBrainServer, private readonly cache: JsonCache, private readonly now: () => number = Date.now) {}

  private async ask<T>(path: string): Promise<T> {
    const token = await this.server.token();
    if (!token) throw new BibleError(t('sources.bibleBrain.signIn'), 'signed_out', 401);
    let res: Response;
    try {
      res = await (this.server.fetch ?? fetch)(`${this.server.baseUrl}/api/bible/${path}`, { headers: { authorization: `Bearer ${token}` } });
    } catch {
      throw new BibleError(t('sources.bibleBrain.noConnection'), 'offline');
    }
    let body: (T & { error?: string }) | null;
    try {
      body = (await res.json()) as T & { error?: string };
    } catch (e) {
      // A body that stopped coming (the connection went, or the app's time limit stopped it) is no connection, not a bad answer.
      if (e instanceof TypeError) throw new BibleError(t('sources.bibleBrain.noConnection'), 'offline');
      body = null;
    }
    if (res.status === 503) throw new BibleError(t('sources.bibleBrain.notSetUp'), 'unavailable', 503);
    if (res.status === 404) {
      // A route that is not deployed answers 404 without our JSON shape; an empty chapter answers with it.
      if (!body || typeof body !== 'object' || !('error' in body)) throw new BibleError(t('sources.bibleBrain.notAvailable'), 'unavailable', 404);
      throw new BibleError(t('sources.bibleBrain.notFound'), 'not_found', 404);
    }
    if (res.status === 401 || res.status === 403) throw new BibleError(t('sources.bibleBrain.signIn'), 'signed_out', res.status);
    if (!res.ok || !body) {
      throw new BibleError(res.status === 502 ? t('sources.bibleBrain.noAnswer') : t('sources.bibleBrain.serverAnswered', { status: res.status }), 'failed', res.status);
    }
    return body;
  }

  /** Kept answers first; a miss asks the Worker and keeps what it says. */
  private async kept<T>(key: string, path: string): Promise<T> {
    const hit = await this.cache.get(CACHE_PREFIX + key).catch(() => null);
    if (hit) {
      try { return (JSON.parse(hit) as { v: T }).v; } catch { /* a damaged entry is asked again */ }
    }
    const v = await this.ask<T>(path);
    await this.cache.set(CACHE_PREFIX + key, JSON.stringify({ v, at: this.now() })).catch(() => undefined);
    return v;
  }

  /** Ask the Worker when connected and keep the answer; offline, or when Bible Brain does not answer, the last answer kept. */
  private async fresh<T>(key: string, path: string, maxAgeMs = 0): Promise<T> {
    const raw = await this.cache.get(CACHE_PREFIX + key).catch(() => null);
    let held: { v: T; at: number } | null = null;
    if (raw) { try { held = JSON.parse(raw); } catch { held = null; } }
    if (held && maxAgeMs > 0 && this.now() - held.at < maxAgeMs) return held.v;
    try {
      const v = await this.ask<T>(path);
      await this.cache.set(CACHE_PREFIX + key, JSON.stringify({ v, at: this.now() })).catch(() => undefined);
      return v;
    } catch (e) {
      // `failed` too: Bible Brain did not answer in time, or the Worker failed, which says nothing of what was kept (LAN-581).
      if (held && e instanceof BibleError && (e.kind === 'offline' || e.kind === 'unavailable' || e.kind === 'failed')) return held.v;
      throw e;
    }
  }

  languages(q: string): Promise<BibleLanguage[]> {
    return this.fresh<{ languages: BibleLanguage[] }>(`languages:${q.toLowerCase()}`, `languages?q=${encodeURIComponent(q)}`).then((r) => r.languages);
  }

  /** Every language Bible Brain has Bibles in, most Bibles first: what a language list offers to pick from. */
  allLanguages(): Promise<BibleLanguage[]> {
    return this.fresh<{ languages: BibleLanguage[] }>('languages-all', 'languages/all', LANGUAGES_FRESH_MS).then((r) => r.languages);
  }

  bibles(lang: string): Promise<BibleSummary[]> {
    return this.fresh<{ bibles: BibleSummary[] }>(`bibles:${lang}`, `bibles?lang=${encodeURIComponent(lang)}`).then((r) => r.bibles);
  }

  /** The surveyed Bibles whose id, name or language holds every word typed; kept, so a search seen once answers offline. */
  numbered(q: string): Promise<NumberedBible[]> {
    return this.fresh<{ bibles: NumberedBible[] }>(`numbered:${q.trim().toLowerCase()}`, `numbered?q=${encodeURIComponent(q.trim())}`).then((r) => r.bibles);
  }

  bible(bibleId: string): Promise<BibleDetail> {
    return this.fresh<{ bible: BibleDetail }>(`bible:${bibleId}`, `bibles/${encodeURIComponent(bibleId)}`, DETAIL_FRESH_MS).then((r) => r.bible);
  }

  /** The last detail this phone saw, without asking. */
  async keptBible(bibleId: string): Promise<BibleDetail | null> {
    const raw = await this.cache.get(`${CACHE_PREFIX}bible:${bibleId}`).catch(() => null);
    if (!raw) return null;
    try { return (JSON.parse(raw) as { v: { bible: BibleDetail } }).v.bible; } catch { return null; }
  }

  text(filesetId: string, book: string, chapter: number): Promise<VerseText[]> {
    return this.kept<{ verses: VerseText[] }>(textKey(filesetId, book, chapter), `text/${encodeURIComponent(filesetId)}/${book}/${chapter}`).then((r) => r.verses);
  }

  /**
   * The verse starts for a chapter's audio, FCBH's or, when FCBH has none, those LangQuest's batch run made
   * (the Worker answers both alike); null when there are none. Kept either way; "none" is asked again after a
   * week when connected, since the batch run times recordings FCBH never did.
   */
  async timestamps(filesetId: string, book: string, chapter: number): Promise<{ verse: number; seconds: number }[] | null> {
    const key = CACHE_PREFIX + `timestamps:${filesetId}:${book}:${chapter}`;
    const raw = await this.cache.get(key).catch(() => null);
    let held: { v: { rows: { verse: number; seconds: number }[] }; at?: number } | null = null;
    if (raw) { try { held = JSON.parse(raw); } catch { held = null; } }
    if (held && Array.isArray(held.v?.rows)) {
      if (held.v.rows.length > 0) return held.v.rows;
      if (this.now() - (held.at ?? 0) < NO_TIMESTAMPS_FRESH_MS) return null;
    }
    try {
      const v = await this.ask<{ rows: { verse: number; seconds: number }[] }>(`timestamps/${encodeURIComponent(filesetId)}/${book}/${chapter}`);
      await this.cache.set(key, JSON.stringify({ v, at: this.now() })).catch(() => undefined);
      return v.rows.length ? v.rows : null;
    } catch (e) {
      if (e instanceof BibleError && e.kind === 'not_found') {
        await this.cache.set(key, JSON.stringify({ v: { rows: [] }, at: this.now() })).catch(() => undefined);
        return null;
      }
      // Offline with "none" kept: still none.
      if (held) return null;
      throw e;
    }
  }

  /**
   * Each chapter's recording size in a book, as FCBH lists its files (`/sizes/audio`): what a download's list says
   * before the recordings come. Kept, and asked again after a week when connected; `online: false` reads only what is
   * kept, and null when nothing is.
   */
  async audioSizes(filesetId: string, book: string, online = true): Promise<{ chapter: number; bytes: number }[] | null> {
    const key = `sizes:audio:${filesetId}:${book}`;
    if (!online) return (await this.held<{ chapters: { chapter: number; bytes: number }[] }>(key))?.chapters ?? null;
    return (await this.fresh<{ chapters: { chapter: number; bytes: number }[] }>(key, `sizes/audio/${encodeURIComponent(filesetId)}/${book}`, SIZES_FRESH_MS)).chapters;
  }

  /** A book's first chapter of text measured as this phone keeps it (`/sizes/text`), for its chapters' size about; kept as `audioSizes` is. */
  async textSample(filesetId: string, book: string, online = true): Promise<{ chapter: number; verses: number; bytes: number } | null> {
    type Sample = { sample: { chapter: number; verses: number; bytes: number } };
    const key = `sizes:text:${filesetId}:${book}`;
    if (!online) return (await this.held<Sample>(key))?.sample ?? null;
    return (await this.fresh<Sample>(key, `sizes/text/${encodeURIComponent(filesetId)}/${book}`, SIZES_FRESH_MS)).sample;
  }

  /** The answer kept under `key`, without asking; null when none is. */
  private async held<T>(key: string): Promise<T | null> {
    const raw = await this.cache.get(CACHE_PREFIX + key).catch(() => null);
    if (!raw) return null;
    try { return (JSON.parse(raw) as { v: T }).v; } catch { return null; }
  }

  /** A signed link to a chapter's MP3 (never kept: it expires). `offline` asks for a link through `/download`. */
  audio(filesetId: string, book: string, chapter: number, opts: { offline?: boolean } = {}): Promise<AudioLink> {
    return this.ask<AudioLink>(`audio/${encodeURIComponent(filesetId)}/${book}/${chapter}${opts.offline ? '?offline=1' : ''}`);
  }
}

export const textKey = (filesetId: string, book: string, chapter: number) => `text:${filesetId}:${book}:${chapter}`;

/** Plain words for a failure, for the reader's state line. */
export function bibleErrorText(e: unknown): string {
  if (e instanceof BibleError) {
    switch (e.kind) {
      case 'offline': return t('sources.bibleBrain.offline');
      case 'unavailable': return t('sources.bibleBrain.unavailable');
      case 'not_found': return t('sources.bibleBrain.notInBible');
      case 'signed_out': return t('sources.bibleBrain.signIn');
      default: return e.message;
    }
  }
  return t('sources.bibleBrain.failed');
}
