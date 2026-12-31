import { classifyTransferFailure } from '@langquest-next/sync';
import { Platform } from 'react-native';
import { accessToken } from './accessToken';
import { limitedFetch } from './sessionSafeFetch';
import { hasSavedSignIn, supabase } from './supabase';

/**
 * Review links (decisions.md 72 and
 * docs/decisions/2026-12-26-someone-without-the-app-gets-a-review-link.md):
 * the Worker makes a `/r/<code>` link to one version of a passage, for one
 * check, that anyone holding it opens in a browser without an account and
 * answers under a name they type there. apps/web/worker/agent/links.ts keeps
 * the link and checks who may share it, and who may close it.
 */

/** The Worker's address, as blobTransport.ts reads it. */
const apiUrl = process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, '') || (Platform.OS === 'web' ? '' : null);

export interface ReviewLinkSpec {
  orgId: string;
  languageId: string;
  unitId: string;
  /** The version the link plays. */
  takeId: string;
  kindId: string;
  /** Answers count toward the step (true) or are feedback only (false). */
  counts: boolean;
  /** Who it is for; the link's page shows it. */
  label?: string;
  expiresInDays: number;
}

/**
 * The link, or why there is none: `offline`, `no_version` (the server does
 * not have that version yet), or `failed`.
 */
export type ReviewLinkAnswer = { id: string; url: string } | { problem: 'offline' | 'no_version' | 'failed' };

/** A link of a passage, as the server lists it: never its address, which only its maker was given. */
export interface PassageLink {
  id: string;
  takeId: string;
  kindId: string;
  label: string | null;
  createdBy: string;
  expiresAt: string;
  revokedAt: string | null;
}

/** Ask the Worker as the signed-in person. Throws when no answer comes. */
async function ask(path: string, init: { method: 'GET' | 'POST'; body?: string }): Promise<Response> {
  const token = await accessToken(supabase, () => hasSavedSignIn(supabase));
  return limitedFetch(`${apiUrl}/api/v1/session/review-links${path}`, {
    ...init, headers: { Authorization: `Bearer ${token}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) }
  });
}

/** Make a review link as the signed-in person. */
export async function makeReviewLink(spec: ReviewLinkSpec): Promise<ReviewLinkAnswer> {
  if (apiUrl === null) return { problem: 'failed' };
  let res: Response;
  try {
    res = await ask('', { method: 'POST', body: JSON.stringify(spec) });
  } catch (e) {
    // Read from its words: a browser's lost network is a TypeError, a phone's is Expo's own FetchError, and a
    // sign-in that waits to renew says so (accessToken.ts).
    return { problem: classifyTransferFailure(e) === 'offline' ? 'offline' : 'failed' };
  }
  const body = await res.json().catch(() => null) as { id?: string; url?: string; code?: string } | null;
  if (res.ok && body?.url && body.id) return { id: body.id, url: body.url };
  return { problem: body?.code === 'no_version' || body?.code === 'no_passage' ? 'no_version' : 'failed' };
}

/** A passage's links, closed and expired ones too, newest first; null when the server gave no list. */
export async function linksOfPassage(of: { orgId: string; languageId: string; unitId: string }): Promise<PassageLink[] | null> {
  if (apiUrl === null) return null;
  try {
    const res = await ask(`?${new URLSearchParams(of).toString()}`, { method: 'GET' });
    const body: unknown = res.ok ? await res.json() : null;
    return Array.isArray(body) ? body as PassageLink[] : null;
  } catch {
    return null;
  }
}

/** Close a link: from then on it plays nothing and takes no answer. False when the server did not say it is closed. */
export async function closeReviewLink(id: string): Promise<boolean> {
  if (apiUrl === null) return false;
  try {
    return (await ask(`/${encodeURIComponent(id)}/revoke`, { method: 'POST' })).ok;
  } catch {
    return false;
  }
}
