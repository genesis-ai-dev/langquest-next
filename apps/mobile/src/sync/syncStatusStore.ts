// The part of a sync's status that changes while it works (decisions.md 104):
// counts that tick, the last result, the files here. It is not React state of
// the hook that opens the stream, so a tick redraws only the screens that show
// it (useSyncStatus.ts) and not every mounted screen through `ctx`.
import type { OfflineSummary, UnitOffline } from '@langquest-next/core';
import { NO_WORK, type PassageUploads, type SentEntry, type WaitingWork } from '@langquest-next/sync';

/** What changes during a sync or a transfer, for the language that is open. */
export interface LanguageSyncStatus {
  /** Events of this language not yet accepted by the server. */
  pending: number;
  /** The last sync's outcome, for the sync screen. */
  lastSync: string;
  /** This person's recordings waiting to go up (not a teammate's, which sign-out does not wait for) and audio waiting to come down. */
  pendingUp: number;
  pendingDown: number;
  /** Teammates' recordings here the server has not confirmed: Share nearby's "Holding for teammates" (docs/nearby-sync-plan.md 5.8). Android only; 0 elsewhere. */
  holding: number;
  /** Audio files on this phone now; a new set only when the session publishes (about twice a second at most). */
  present: ReadonlySet<string>;
  /** Recordings waiting to upload by passage, and what this device sent and when (decisions.md 166). */
  uploads: ReadonlyMap<string, PassageUploads>;
  sent: readonly SentEntry[];
  /** Passages with a file going up or coming down this moment: "Uploading" and moving downloads are said only then. */
  uploading: ReadonlySet<string>;
  downloading: ReadonlySet<string>;
  /** What waits to upload as people count their work, by passage (waitingWork.ts): what the icon and Uploads count. */
  work: WaitingWork;
  /**
   * The passages kept offline and how much of each one's audio is here, and
   * the whole scope at a glance; null until first counted. Counted from the
   * phone's table after changes (decisions.md 143), and again and again while
   * files come down: read them with useKeptOffline.ts.
   */
  keptOffline: ReadonlyMap<string, UnitOffline> | null;
  offlineSummary: OfflineSummary | null;
}

/** What the screens see: the open language's, and what the organization's stream has not sent. */
export interface SyncStatus extends LanguageSyncStatus {
  /** The organization's events not yet accepted, and the shared words' recordings here that the server lacks (OrgSession). */
  orgPending: number;
  /** Both as things done, one each. */
  orgWork: number;
}

const NO_FILES: ReadonlySet<string> = new Set();
const NO_UPLOADS: ReadonlyMap<string, PassageUploads> = new Map();

export const NO_LANGUAGE_STATUS: LanguageSyncStatus = {
  pending: 0, lastSync: 'never', pendingUp: 0, pendingDown: 0, holding: 0, present: NO_FILES, uploads: NO_UPLOADS, sent: [],
  uploading: NO_FILES, downloading: NO_FILES, work: NO_WORK, keptOffline: null, offlineSummary: null
};

/** One value that changes, and who wants to hear when it does. */
export class StatusStore<T extends object> {
  private current: T;
  private readonly listeners = new Set<() => void>();

  constructor(initial: T) {
    this.current = initial;
  }

  /** Stable between changes, as `useSyncExternalStore` requires. */
  readonly get = (): T => this.current;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  /** Replace the value, and tell listeners only when a field differs. */
  set(next: T): void {
    const a = this.current as Record<string, unknown>;
    const b = next as Record<string, unknown>;
    let differs = false;
    for (const k of Object.keys(b)) if (a[k] !== b[k]) { differs = true; break; }
    if (!differs) return;
    this.current = next;
    for (const l of [...this.listeners]) l();
  }
}

export type LanguageStatusStore = StatusStore<LanguageSyncStatus>;
export type OrgStatusStore = StatusStore<{ pending: number; work: number }>;
