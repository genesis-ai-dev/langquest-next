import { NotAuthorizedError, OfflineError, UNRENEWED_TEXT, UnrenewedError } from '@langquest-next/sync';
import { Platform } from 'react-native';
import { accessToken } from './accessToken';
import { isStoppedRequest, limitedFetch } from './sessionSafeFetch';
import { hasSavedSignIn, supabase } from './supabase';

/**
 * Nearby sync's calls to the app's Worker (docs/nearby-sync-plan.md 5.10, 5.12 "The server's
 * names" and "Claims"; apps/web/worker/nearby.ts). Plain calls with no hooks; the routes are
 * written out whole so `server-calls` records them (decisions.md 151). Nothing here logs a key
 * or a signature.
 */

/** The Worker's address, as blobTransport.ts reads it. */
const apiUrl = process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, '') || (Platform.OS === 'web' ? '' : null);

/**
 * A bearer-token POST to the Worker; `OfflineError` when it cannot be reached or does not answer
 * in time (`limitedFetch`), or while a saved sign-in waits to renew (accessToken.ts). Read its
 * body with `bodyOf`.
 */
export async function post(path: string, body: unknown): Promise<Response> {
  if (apiUrl === null) throw new Error('No Worker is set up for this build (EXPO_PUBLIC_API_URL).');
  let token: string;
  try {
    token = await accessToken(supabase, () => hasSavedSignIn(supabase));
  } catch (e) {
    // Offline for every caller, which reads `OfflineError` as no connection.
    if (e instanceof TypeError && UNRENEWED_TEXT.test(e.message)) throw new UnrenewedError(e.message);
    throw e;
  }
  try {
    return await limitedFetch(`${apiUrl}${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
  } catch (e) {
    // i18n-ignore: the error's message, for diagnostics
    throw new OfflineError(e instanceof Error ? e.message : 'The Worker could not be reached.');
  }
}

/** An answer's JSON; `OfflineError` when its body stopped coming in time, as a lost network does. */
export async function bodyOf(res: Response): Promise<unknown> {
  try {
    return await res.json() as unknown;
  } catch (e) {
    if (isStoppedRequest(e)) throw new OfflineError(e.message);
    throw e;
  }
}

/**
 * The Worker answered and did not give what was asked; its status says why. `code` says what a
 * status cannot: `bad_body` for a 200 whose body was not the answer (errorCode reads it first).
 */
export class NearbyCallError extends Error {
  override name = 'NearbyCallError';
  // i18n-ignore: the error's message, for logs and diagnostics; no screen shows it
  constructor(readonly status: number, readonly code?: string) { super(`The nearby call failed (${status}).`); }
}

export interface CertificateRequest {
  /** This install's public key, base64url. */
  publicKey: string;
  deviceId: string;
  /** `<orgId>/<languageId>` of the languages this phone holds, at most 500. */
  languages: string[];
  /** The install key's signature over the certificate request text. */
  proof: string;
}

/**
 * `POST /api/nearby/certificate`: the answer's body, which src/nearby checks before keeping
 * anything, or `later` on 429 and 503, when the phone keeps what it holds and asks again at its
 * next check. A 429 says `limited` when the server signs no more new keys for this person today
 * (five a day, `nearby_certificate_facts`), so the Sync row can say so. Anything else throws:
 * `OfflineError` with no connection, `NearbyCallError` with the status otherwise.
 */
export async function requestCertificate(request: CertificateRequest): Promise<{ kind: 'answer'; body: unknown } | { kind: 'later'; status: number; limited: boolean }> {
  const res = await post('/api/nearby/certificate', request);
  if (res.status === 429 || res.status === 503) {
    const body = res.status === 429 ? await bodyOf(res).catch(() => null) : null;
    return { kind: 'later', status: res.status, limited: typeof body === 'object' && body !== null && (body as Record<string, unknown>)['limited'] === true };
  }
  if (res.status !== 200) throw new NearbyCallError(res.status);
  return { kind: 'answer', body: await bodyOf(res) };
}

const isText = (v: unknown, max: number): v is string => typeof v === 'string' && v.length >= 1 && v.length <= max;

/**
 * `POST /api/nearby/attest`: the Worker's word for up to 200 rows of this stream past
 * `afterSeq`, which it read itself. Null when nearby sync is off for the organization or the
 * Worker cannot answer yet (503). `NotAuthorizedError` for someone who may not read the
 * stream (403), `OfflineError` with no connection, and `NearbyCallError` for anything else,
 * which costs claims and nothing more (`attestNearby`).
 */
export async function attestPulled(orgId: string, streamId: string, afterSeq: number): Promise<{ text: string; kid: string; sig: string } | null> {
  const res = await post('/api/nearby/attest', { orgId, streamId, afterSeq });
  if (res.status === 503) return null;
  // i18n-ignore: the error's message, for diagnostics
  if (res.status === 403) throw new NotAuthorizedError('Not allowed to read this language.');
  if (res.status !== 200) throw new NearbyCallError(res.status);
  const body = await bodyOf(res);
  if (body === null) return null;
  const { text, kid, sig } = (typeof body === 'object' ? body : {}) as Record<string, unknown>;
  if (!isText(text, 1_000_000) || !isText(kid, 64) || !isText(sig, 200)) throw new NearbyCallError(res.status, 'bad_body');
  return { text, kid, sig };
}

export interface JoinRequest {
  /** The newcomer's two-link chain: the inviter's certificate and the invite link. */
  chain: unknown[];
  /** The install key's signature over the First contact text. */
  proof: string;
  profileId: string;
  /** A UUID, the same at every try, so a repeat is a repeat. */
  requestId: string;
  /** An ordinary invite's token, for someone a pass no longer takes (decision 59). */
  token?: string;
}

/**
 * `POST /api/nearby/join` (docs/nearby-sync-plan.md 14.1, 6), signed out: a local person's
 * first contact. The status and body as the Worker answered, for the caller to read
 * (session/firstContactModel.ts); `OfflineError` when it cannot be reached. Nothing is logged:
 * the answer may hold a session.
 */
export async function joinNearby(request: JoinRequest): Promise<{ status: number; body: unknown }> {
  if (apiUrl === null) throw new Error('No Worker is set up for this build (EXPO_PUBLIC_API_URL).');
  let res: Response;
  try {
    res = await limitedFetch(`${apiUrl}/api/nearby/join`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request) });
  } catch (e) {
    // i18n-ignore: the error's message, for diagnostics
    throw new OfflineError(e instanceof Error ? e.message : 'The Worker could not be reached.');
  }
  return { status: res.status, body: await res.json().catch(() => null) as unknown };
}
