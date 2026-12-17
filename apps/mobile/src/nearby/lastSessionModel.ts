/**
 * When this phone last finished a nearby session with each teammate, and when a try after that did
 * not finish (docs/decisions/2026-11-30-a-phone-keeps-its-last-session-with-each-teammate.md,
 * decision 230 as amended). Share nearby's Teammates list says it on each row: "Last shared today at
 * 3:10 PM", "Last shared: unknown" with nothing in the last 14 days, and an amber line when the
 * latest try did not finish. Sessions on Share nearby and those while LangQuest is open both count.
 *
 * `nearbyLast:<org>/<language>` holds one line per teammate: the person and two times, nothing
 * else. None is older than 14 days, a phone with a cover keeps none, and every sign-out clears them.
 * Pure: the store's read and write are in nearbyCarry.native.ts.
 */

const DAY_MS = 86_400_000;

/** How long a session is remembered: as long as the day-met note (15.8), so a taken phone says no more about when than that. */
export const LAST_SESSION_KEPT_MS = 14 * DAY_MS;

/** Teammates remembered at most: far above a team. The one heard from longest ago goes first. */
export const LAST_SESSIONS_KEPT = 64;

export function lastSessionKey(orgId: string, languageId: string): string {
  return `nearbyLast:${orgId}/${languageId}`;
}

export interface LastSession {
  profileId: string;
  /** When the last session with them finished; null with none in 14 days. */
  okAt: number | null;
  /** When a try after that did not finish; null when the latest one finished. */
  failedAt: number | null;
}

/** What a session's end says for this record. */
export interface SessionEndLike {
  ended: { how: string; reason?: string };
  peer: { profileId: string } | null;
  /** All the work went across before it ended (sync's `workDone`). */
  workDone?: boolean;
}

/**
 * A session counts once its teammate is known: finished (`done`), or a try that did not finish. A
 * teammate busy with someone else turned this one away before anything was tried, so that is no try.
 * One cut once all the work had gone across (`workDone`) counts as finished (2026-12-08): since the
 * rest of the documents come after the recordings, "The last try did not finish" there said the work
 * was in doubt when it was not.
 */
export function sessionOutcomeOf(r: SessionEndLike): { profileId: string; ok: boolean } | null {
  if (!r.peer) return null;
  if (r.ended.how === 'done') return { profileId: r.peer.profileId, ok: true };
  if ((r.ended.how === 'said' || r.ended.how === 'heard') && r.ended.reason === 'busy') return null;
  return { profileId: r.peer.profileId, ok: r.workDone === true };
}

const isTime = (v: unknown): v is number | null => v === null || (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0);

/** The stored lines; anything that does not read as one is nothing, since the record only informs. */
export function parseLastSessions(raw: string | null): LastSession[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return parsed.filter((e): e is LastSession => {
    const r = e as Partial<LastSession> | null;
    return typeof r === 'object' && r !== null && typeof r.profileId === 'string' && isTime(r.okAt) && isTime(r.failedAt);
  }).map((e) => ({ profileId: e.profileId, okAt: e.okAt, failedAt: e.failedAt }));
}

/** The lines with every time older than 14 days forgotten, and a teammate with neither time left out. */
export function lastSessionsKept(list: readonly LastSession[], nowMs: number): LastSession[] {
  const from = nowMs - LAST_SESSION_KEPT_MS;
  const keep = (at: number | null) => (at !== null && at >= from ? at : null);
  return list.map((e) => ({ profileId: e.profileId, okAt: keep(e.okAt), failedAt: keep(e.failedAt) })).filter((e) => e.okAt !== null || e.failedAt !== null);
}

/**
 * The lines after a session with one teammate ended at `atMs`: a finished one sets when and clears a
 * failed try, one that did not finish notes when. Their line moves to the end, most recent last.
 */
export function lastSessionsAfter(list: readonly LastSession[], outcome: { profileId: string; ok: boolean }, atMs: number): LastSession[] {
  const kept = lastSessionsKept(list, atMs);
  const before = kept.find((e) => e.profileId === outcome.profileId);
  const line: LastSession = outcome.ok
    ? { profileId: outcome.profileId, okAt: atMs, failedAt: null }
    : { profileId: outcome.profileId, okAt: before?.okAt ?? null, failedAt: atMs };
  return [...kept.filter((e) => e.profileId !== outcome.profileId), line].slice(-LAST_SESSIONS_KEPT);
}
