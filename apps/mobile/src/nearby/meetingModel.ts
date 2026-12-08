import type { SessionReportLike } from './nearbyRunModel';

/**
 * A meeting (docs/decisions/2026-12-04-a-meeting-switch-and-share-nearby-a-view.md): Share nearby at full speed for a
 * while, turned on with the Meeting switch on Share nearby. It runs the one room for the open language with what only a
 * person beside their teammates should have (Connect, the hotspot, an iPhone joining an Android's Wi-Fi, no limit on
 * files, the screen kept on, looking all the time), whether or not the Automatically switch is on. It turns itself off
 * `NEARBY_MEETING_MS` after the last session that moved anything, or that long after it was turned on if nothing moved,
 * and never while a session is under way. Locking the phone stops the radios as it stops every room; the time goes on.
 * Kept in memory only: LangQuest closed ends a meeting.
 */
export const NEARBY_MEETING_MS = 10 * 60_000;

export interface Meeting {
  /** When it turns itself off, unless a session is under way then. */
  until: number;
  /** A session is under way: it waits for it to end. */
  sharing: boolean;
}

/** The Meeting switch turned on now. */
export function meetingStarted(now: number): Meeting {
  return { until: now + NEARBY_MEETING_MS, sharing: false };
}

/** What a meeting hears of its room: a session begun, one ended (and whether it moved anything), or the room stopped. */
export type MeetingHeard = { t: 'session' } | { t: 'ended'; moved: boolean } | { t: 'stopped' };

export function meetingAfter(m: Meeting, e: MeetingHeard, now: number): Meeting {
  switch (e.t) {
    case 'session': return m.sharing ? m : { ...m, sharing: true };
    case 'ended': return { until: e.moved ? Math.max(m.until, now + NEARBY_MEETING_MS) : m.until, sharing: false };
    case 'stopped': return m.sharing ? { ...m, sharing: false } : m;
  }
}

/** Whether a meeting is over now: its time is up and no session is under way. */
export function meetingOver(m: Meeting | null, now: number): boolean {
  return m !== null && !m.sharing && now >= m.until;
}

/** Whether a session moved anything either way: events, recordings or the library's files. */
export function movedAnything(r: Pick<SessionReportLike, 'got' | 'sent' | 'files' | 'libraryFiles'>): boolean {
  return r.got.events + r.sent.events + r.files.got + r.files.served + (r.libraryFiles?.got ?? 0) > 0;
}
