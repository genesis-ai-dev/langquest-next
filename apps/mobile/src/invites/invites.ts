import type { Scope } from '@langquest-next/core';
import * as Crypto from 'expo-crypto';
import { functionRefusal, type InvitePreview } from './heldInvite';
import { parseInvite } from './inviteCode';
import { RpcError } from '../session/authOutcome';
import { noteExpected } from '../diagnostics/report';
import { profileNames } from '../server/account';
import { learnOrgBadge } from '../verified/orgBadges';
import * as server from '../server/invites';

/**
 * Invites and join requests (docs/flow-coverage-audit.md 5.B). A person who is
 * not a member yet cannot append to the log, so the two tables here hold the
 * pending state; the RPCs behind them append `v1.InviteIssued`,
 * `v1.InviteRedeemed` and `v1.JoinDecided` so the log still says how everyone
 * got in. Migration 20260915120000.
 *
 * Issuance stores only the token hash. Redemption and optional email
 * delivery transmit the raw token over HTTPS; application logs and
 * delivery receipts must never retain it.
 */

/** Re-exported so screens have one import for everything invite-shaped. */
export { inviteUri, parseInvite } from './inviteCode';

export interface NewInvite {
  inviteId: string;
  /** Shown once, never readable again: only its hash is stored. */
  token: string;
  expiresAt: string;
}

export interface PendingRequest {
  id: string;
  profileId: string;
  message: string;
  createdAt: string;
  /** Their profile name, read with the request: it may be newer than the names the app read (decisions.md 65). */
  name?: string;
}

const DEFAULT_TTL_DAYS = 7;

async function sha256Hex(input: string): Promise<string> {
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, input, {
    encoding: Crypto.CryptoEncoding.HEX
  });
}

/** 32 random bytes as hex: long enough that guessing is not a threat model. */
function newToken(): string {
  const bytes = Crypto.getRandomBytes(32);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Issue an invite. The id and the token are made here so the caller can show
 * the code immediately; the server only ever sees the hash.
 */
export async function issueInvite(
  orgId: string,
  roleId: string,
  scope: Scope = { level: 'org' },
  options: { label?: string; maxUses?: number; ttlDays?: number; checks?: readonly string[] } = {}
): Promise<NewInvite> {
  const inviteId = Crypto.randomUUID();
  const token = newToken();
  const expiresAt = new Date(Date.now() + (options.ttlDays ?? DEFAULT_TTL_DAYS) * 86_400_000).toISOString();
  // The label (who it is for) is shown to whoever scans it, from the server,
  // and kept out of the log (docs/invites-and-accounts.md section 4).
  const { error } = await server.issueInvite({
    orgId,
    inviteId,
    tokenHash: await sha256Hex(token),
    roleId,
    scope,
    expiresAt,
    label: options.label?.trim() || null,
    maxUses: options.maxUses ?? 1,
    ...(options.checks?.length ? { checks: options.checks } : {})
  });
  if (error) throw new RpcError(error);
  return { inviteId, token, expiresAt };
}

/**
 * Run as the person joining. Accepts a scanned link or a pasted code, and
 * returns the org they just joined. The membership is granted under the
 * service actor: a newcomer holds no privilege to grant themselves anything.
 */
export async function redeemInvite(input: string): Promise<{ orgId: string }> {
  const parsed = parseInvite(input);
  if (!parsed) throw new Error('That does not look like an invite code.');
  const { data, error, status } = await server.redeemInvite(parsed.token);
  if (error) throw new RpcError(error, status);
  const orgId = data as string | null;
  if (!orgId) throw new Error('invite not found');
  return { orgId };
}

/**
 * What the server says a key means, for the scan screen. Null when it could
 * not be asked (offline): the screen then claims nothing.
 */
export async function previewInvite(token: string): Promise<InvitePreview | null> {
  const { data, error } = await server.previewInvite(token);
  // Counted by its code, so a pattern (every check refused, every one offline) reaches support.
  if (error) noteExpected('invite preview', error);
  if (error || !data) return null;
  const preview = data as InvitePreview;
  // The card's blue check: a newcomer has no sign-in to ask org_badges with.
  if (preview.orgId && preview.verified !== undefined) learnOrgBadge(preview.orgId, preview.verified);
  return preview;
}

/**
 * A sign-in key for a looked-after member (flow F), made by anyone who may
 * invite them where they are (decisions.md 59). Only the hash leaves the
 * phone; the code is shown once, as a QR. `lost`: the old phone is lost or
 * stolen, and using the key signs it out. Returns the person's sign-in name.
 */
export async function issueSignInCode(profileId: string, lost = false): Promise<{ code: string; signInName: string }> {
  const code = newToken();
  const { data, error } = await server.issueSignInCode(profileId, await sha256Hex(code), lost);
  if (error) throw new RpcError(error);
  return { code, signInName: data as string };
}

/**
 * The sign-in name of someone who joined by invite, for whoever may help them sign in
 * (decisions.md 59, amended 2026-12-18): with a password they set, they sign in with it. Null for
 * anyone else, and on any doubt.
 */
export async function helpSignInName(profileId: string): Promise<string | null> {
  const { data, error } = await server.signInNameFor(profileId);
  return !error && typeof data === 'string' && data ? data : null;
}

/** May this session help that person sign in? False on any doubt. */
export async function canHelpSignIn(profileId: string): Promise<boolean> {
  const { data, error } = await server.canHelpSignIn(profileId);
  return !error && data === true;
}

/** What `join` and `sign-in-code` hand back: the session the phone signs in with. */
interface Tokens { access_token: string; refresh_token: string }

/**
 * An Edge Function's refusal, in the function's own words (they are in the
 * response body). `status`: the reply's HTTP status; `code` is `offline`
 * when the function was never reached. For diagnostics, never shown.
 */
export class FunctionError extends Error {
  constructor(message: string, readonly needsName = false, readonly status?: number, readonly code?: string) { super(message); }
}

async function invoke<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await server.invokeFunction(name, body);
  if (error) {
    const status = (error as { context?: { status?: unknown } }).context?.status;
    const unreached = (error as { name?: string }).name === 'FunctionsFetchError';
    throw new FunctionError(...await functionRefusal(error), typeof status === 'number' ? status : undefined, unreached ? 'offline' : undefined);
  }
  return data as T;
}

/**
 * Join with an invite as a new person (flow A, decisions.md 59): no email, no
 * password. The server makes the account, adds the membership and returns a
 * session. `joinId` is the same for every try with this invite, so a retry
 * after a lost reply signs the same account in. A group invite needs `name`
 * (FunctionError.needsName says so).
 */
export async function joinByInvite(token: string, joinId: string, name?: string): Promise<{ session: Tokens; orgId: string; signInName: string }> {
  return invoke('join', { token, requestId: joinId, ...(name?.trim() ? { name: name.trim() } : {}) });
}

/**
 * Use a helper's sign-in key, signed out (flow F): nothing to type. Returns
 * the session, who helped, and whether the old phone was signed out.
 * `profileId`, from a local person's phone: the function refuses a code
 * made for anyone else before taking it (docs/nearby-sync-plan.md 14.1, 6).
 */
export async function redeemSignInCode(code: string, profileId?: string): Promise<{ session: Tokens; signInName: string; helper: string | null; oldPhoneSignedOut?: boolean }> {
  return invoke('sign-in-code', { code, ...(profileId ? { profileId } : {}) });
}

/** Pending requests an admin may act on. Empty for everyone else, by RLS. */
export async function pendingRequests(orgId: string): Promise<PendingRequest[]> {
  const { data, error } = await server.joinRequests(orgId);
  if (error) throw new RpcError(error);
  const ids = (data ?? []).map((r) => r.profile_id as string);
  // Without names the requests still show, under placeholders.
  const { data: profiles } = ids.length
    ? await profileNames(ids)
    : { data: [] };
  const names = new Map((profiles ?? []).map((p) => [p.id as string, p.display_name as string]));
  return (data ?? []).map((r) => ({
    id: r.id as string,
    profileId: r.profile_id as string,
    message: (r.message as string) ?? '',
    createdAt: r.created_at as string,
    ...(names.has(r.profile_id as string) ? { name: names.get(r.profile_id as string)! } : {})
  }));
}

/**
 * Admit or turn away one request. A role is required to accept, because a
 * membership without one would be a member who can do nothing. The scope is
 * the organization unless one language is named.
 */
export async function decideRequest(id: string, accepted: boolean, roleId?: string, scope: Scope = { level: 'org' }): Promise<void> {
  if (accepted && !roleId) throw new Error('Pick a role before admitting someone.');
  const { error } = await server.decideJoinRequest(id, accepted, accepted ? roleId ?? null : null, scope);
  if (error) throw new RpcError(error);
  for (const listener of requestListeners) listener();
}

export const requestListeners = new Set<() => void>();

