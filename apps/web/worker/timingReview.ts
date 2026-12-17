import { serviceClient, type Env } from './env';

/**
 * The samples of the batch run of verse timings, for a person to check by ear
 * (docs/decisions/2026-12-16-verse-timings-for-every-bible-brain-recording.md,
 * timingReviewPage.ts):
 *
 *   GET  /api/timing-review                                     one sample chapter for each language (timing_samples)
 *   POST /api/timing-review { fileset, book, chapter, verdict, note }   what the person heard (timing_review_set)
 *
 * Only a Global Viewer on an aal2 session (decisions.md 158) gets in, as on
 * the ops dashboard: the samples name Bibles and languages from every run,
 * and a verdict is kept under the person who gave it.
 */
export const TIMING_REVIEW_PATH = '/api/timing-review';
export const VERDICTS = ['good', 'close', 'off'] as const;
const FILESET = /^[A-Za-z0-9_-]{2,40}$/;
const BOOK = /^[A-Z0-9]{3}$/;

export interface TimingReviewDeps {
  /** The profile a Supabase access token belongs to, or null. */
  profileOf(token: string): Promise<string | null>;
  /** Whether the token is a Global Viewer's on an aal2 session. */
  globalViewerOn(token: string): Promise<boolean>;
  rpc(name: string, args?: Record<string, unknown>): Promise<unknown>;
}

const json = (status: number, body: unknown) => Response.json(body, { status, headers: { 'cache-control': 'private, no-store' } });

/** The verdict a POST body gives, or why it is refused. */
export function verdictOf(body: unknown): { fileset: string; book: string; chapter: number; verdict: (typeof VERDICTS)[number]; note: string } | string {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return 'an object';
  const b = body as Record<string, unknown>;
  const fileset = b['fileset'], book = b['book'], chapter = Number(b['chapter']), verdict = b['verdict'];
  if (typeof fileset !== 'string' || !FILESET.test(fileset)) return 'fileset: an audio fileset id';
  if (typeof book !== 'string' || !BOOK.test(book)) return 'book: a book code such as MRK';
  if (!Number.isInteger(chapter) || chapter < 1 || chapter > 200) return 'chapter: a chapter number';
  if (!VERDICTS.includes(verdict as (typeof VERDICTS)[number])) return `verdict: one of ${VERDICTS.join(', ')}`;
  const note = typeof b['note'] === 'string' ? b['note'].slice(0, 1000) : '';
  return { fileset, book, chapter, verdict: verdict as (typeof VERDICTS)[number], note };
}

export async function handleTimingReview(request: Request, deps: TimingReviewDeps): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'POST') return json(405, { error: 'Only GET and POST are supported.' });
  const token = /^Bearer (.+)$/.exec(request.headers.get('authorization') ?? '')?.[1];
  const profileId = token ? await deps.profileOf(token) : null;
  if (!token || !profileId) return json(401, { error: 'Sign in again.' });
  if (!(await deps.globalViewerOn(token))) return json(403, { error: 'Only a Global Viewer, signed in with the authenticator code, can check the samples.' });
  if (request.method === 'GET') return json(200, { samples: (await deps.rpc('timing_samples')) ?? [] });
  const text = await request.text();
  if (text.length > 4096) return json(413, { error: 'A verdict is at most 4 KB.' });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return json(400, { error: 'not JSON' });
  }
  const v = verdictOf(body);
  if (typeof v === 'string') return json(400, { error: v });
  await deps.rpc('timing_review_set', { p_profile: profileId, p_fileset: v.fileset, p_book: v.book, p_chapter: v.chapter, p_verdict: v.verdict, p_note: v.note });
  return json(200, { saved: true });
}

/** The database calls with the service role (index.ts). */
export function timingReviewRpc(env: Env): TimingReviewDeps['rpc'] {
  return async (name, args) => {
    const { data, error } = await serviceClient(env).rpc(name, args);
    if (error) throw new Error(`${name}: ${error.code ?? ''} ${error.message}`);
    return data;
  };
}
