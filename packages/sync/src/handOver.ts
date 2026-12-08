import type { BlobRef } from '@langquest-next/core';
import { deliverQueued } from './courier';
import type { AccountAction } from './durableOutbox';
import type { EventStore, Transport } from './types';

/**
 * Someone signed out of a shared phone with work still to send
 * (decisions.md 60). The phone keeps their session, under its own key,
 * only until that work has gone; nothing on screen can use it. Their
 * events wait in the phone's log as always; this lists what the log does
 * not know about: the recordings the server had not confirmed, and the
 * notifications still pointed at this phone.
 */
export interface HandOver {
  actorId: string;
  uploads: PendingUpload[];
  /** Their notifications, still pointed at this phone because it was offline at sign-out. */
  pushToken?: string;
  /** When they first handed over work still kept here (ISO): the age of the oldest of it. */
  savedAt: string;
}
export interface PendingUpload { orgId: string; languageId: string; ref: BlobRef }

/** What one attempt to send their work found. */
export interface HandOverAttempt {
  /** Their session is gone for good: the server refused to renew it. */
  sessionGone: boolean;
  /** Events and account changes of theirs still queued afterwards. */
  eventsLeft: number;
  accountLeft: number;
  /** Events of theirs the server refused this attempt (kept, marked refused, as any push does). */
  eventsRefused?: number;
  /** Uploads that landed this time, or whose file is no longer here, by hash. */
  finished: string[];
  /** Their notifications no longer come to this phone. */
  unregistered: boolean;
}

type Next =
  /** Some of it is still to go: try again later. */
  | { kind: 'keep'; handOver: HandOver }
  /** All of it went: end their session and forget it. */
  | { kind: 'done' }
  /** It cannot go as them any more; it waits on the phone for their next sign-in. */
  | { kind: 'drop' };

export function afterAttempt(h: HandOver, a: HandOverAttempt): Next {
  if (a.sessionGone) return { kind: 'drop' };
  const handOver = withoutFinished(h, a.finished, a.unregistered);
  if (a.eventsLeft === 0 && a.accountLeft === 0 && handOver.uploads.length === 0 && !handOver.pushToken) return { kind: 'done' };
  return { kind: 'keep', handOver };
}

export function withoutFinished(h: HandOver, finished: readonly string[], unregistered: boolean): HandOver {
  const done = new Set(finished);
  const { pushToken, ...rest } = h;
  return { ...rest, uploads: h.uploads.filter((u) => !done.has(u.ref.hash)), ...(pushToken && !unregistered ? { pushToken } : {}) };
}

/**
 * Add or replace one person's hand-over. Signing out twice before the
 * phone is online keeps one record, with every recording either time named,
 * dated from the first time.
 */
export function withHandOver(list: HandOver[], h: HandOver): HandOver[] {
  const before = list.find((x) => x.actorId === h.actorId);
  const seen = new Set(h.uploads.map((u) => u.ref.hash));
  const uploads = [...h.uploads, ...(before?.uploads ?? []).filter((u) => !seen.has(u.ref.hash))];
  const pushToken = h.pushToken ?? before?.pushToken;
  const savedAt = before && before.savedAt < h.savedAt ? before.savedAt : h.savedAt;
  return [...list.filter((x) => x.actorId !== h.actorId), { ...h, uploads, savedAt, ...(pushToken ? { pushToken } : {}) }];
}

/**
 * One courier attempt as field diagnostics say it (`auth`, op `courier`):
 * how it ended and what is left, counted, never whose work it is. `ageH`:
 * how long the oldest of it has waited on this phone.
 */
export interface CourierReport {
  outcome: 'done' | 'keep' | 'offline' | 'gone';
  eventsLeft: number;
  uploadsLeft: number;
  accountLeft: number;
  /** Events the server refused this attempt, when the attempt counted them. */
  eventsRefused?: number;
  ageH?: number;
}

export function courierReport(h: HandOver, result: { attempt: HandOverAttempt; offline: boolean }, next: Next, now: number): CourierReport {
  const saved = Date.parse(h.savedAt);
  const ageH = Number.isFinite(saved) ? Math.max(0, Math.round((now - saved) / 3_600_000)) : undefined;
  const left = next.kind === 'keep' ? next.handOver.uploads.length : next.kind === 'drop' ? h.uploads.length : 0;
  const outcome = next.kind === 'done' ? 'done' : next.kind === 'drop' ? 'gone' : result.offline ? 'offline' : 'keep';
  const refused = result.attempt.eventsRefused;
  return {
    outcome, eventsLeft: result.attempt.eventsLeft, uploadsLeft: left, accountLeft: result.attempt.accountLeft,
    ...(refused !== undefined ? { eventsRefused: refused } : {}),
    ...(ageH !== undefined ? { ageH } : {})
  };
}

/** A torn write or garbage reads as no hand-overs, never a crash on launch. */
export function parseHandOvers(raw: string | null | undefined): HandOver[] {
  if (!raw) return [];
  try {
    const list: unknown = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    return list.filter((h): h is HandOver =>
      typeof h === 'object' && h !== null && typeof (h as HandOver).actorId === 'string' && Array.isArray((h as HandOver).uploads));
  } catch {
    return [];
  }
}

/** What one delivery attempt needs from the platform, all of it acting as the person who handed over. */
export interface HandOverDeps {
  store: EventStore;
  /** Signed in as the hand-over's author: the server accepts an event only from its author. */
  transport: Transport;
  deviceId: string;
  /** Stop their notifications coming to this phone; false when the server could not be reached. */
  unregisterPush: (token: string) => Promise<boolean>;
  /** Their account outbox (durableOutbox.ts). */
  outbox: { flush(): Promise<boolean>; list(): Promise<AccountAction[]> };
  /** Whether the recording is still on this phone. */
  hasFile: (ref: BlobRef) => boolean;
  /** Upload one recording as them. `refused`: they are no longer a member there, so it stays on the phone. Throws when out of reach. */
  upload: (u: PendingUpload) => Promise<'sent' | 'refused'>;
  /** An expected failure (offline, refused), for diagnostics. */
  note?: (where: string, e: unknown) => void;
}

/**
 * One attempt to send what a person left on a shared phone, as them
 * (decisions.md 60): their queued events, their notifications, their
 * account changes, then their recordings once the server has answered.
 * `offline` says the server was out of reach somewhere along the way, so
 * the caller tries again later; `attempt` goes to `afterAttempt`.
 */
export async function deliverHandOver(h: HandOver, deps: HandOverDeps): Promise<{ attempt: HandOverAttempt; offline: boolean }> {
  let offline = false;
  let eventsLeft = 0;
  // Counted as each push answers, so a delivery the link cut short still says what the server refused before it.
  let eventsRefused = 0;
  try {
    eventsLeft = (await deliverQueued({
      store: deps.store, transport: deps.transport, actorId: h.actorId, deviceId: deps.deviceId,
      onPushed: (r) => { eventsRefused += r.rejected; }
    })).left;
  } catch (e) {
    offline = true;
    // Events, as on success, not the streams that hold them.
    for (const { orgId, streamId } of await deps.store.pendingStreamsBy(h.actorId)) eventsLeft += await deps.store.pendingCountBy(orgId, streamId, h.actorId);
    deps.note?.('hand-over events', e);
  }
  let unregistered = false;
  if (h.pushToken) {
    if (await deps.unregisterPush(h.pushToken)) unregistered = true;
    else offline = true;
  }
  if (!await deps.outbox.flush()) offline = true;
  const accountLeft = (await deps.outbox.list()).filter((a) => a.status === 'queued').length;
  const finished: string[] = [];
  for (const u of h.uploads) {
    if (offline) break;
    // Still unconfirmed, so nothing evicts it; gone only if the app's data was cleared.
    if (!deps.hasFile(u.ref)) { finished.push(u.ref.hash); continue; }
    try {
      await deps.upload(u);
      // Sent, or refused: either way it is no longer this hand-over's to send.
      finished.push(u.ref.hash);
    } catch (e) {
      offline = true;
      deps.note?.('hand-over upload', e);
    }
  }
  return { attempt: { sessionGone: false, eventsLeft, accountLeft, eventsRefused, finished, unregistered }, offline };
}
