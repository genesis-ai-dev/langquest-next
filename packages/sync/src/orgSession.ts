import {
  applyOrgEvent, emptyOrgState, foldOrg, mayWriteFiles, ORG_STREAM, REDUCER_VERSION, sharedRecordingsToSend,
  type AnyEvent, type BlobRef, type EventPayloads, type OrgEventType, type OrgState
} from '@langquest-next/core';
import { filesWaitingKey } from './languageSession';
import { SyncClient, type Materializer, type SyncClientOptions, type SyncResult } from './syncClient';
import { schedulerTimers, type SessionTimers } from './sessionTimers';
import { SyncScheduler } from './syncScheduler';
import { unsentFilesKey, unsentFilesText } from './unsentFiles';
import { waitingOrgWork } from './waitingWork';
import type { EventStore, SyncInspection, Transport } from './types';

/** The organization stream's fold: roles, memberships, languages, the library. */
export const ORG_MATERIALIZER: Materializer<OrgState> = {
  empty: emptyOrgState,
  apply: applyOrgEvent,
  fold: foldOrg,
  compact: (s) => {
    s.appliedEventIds = {};
  },
  version: REDUCER_VERSION
};

export interface OrgStatus {
  /** Events not yet accepted, and the shared words' recordings here that the server lacks (`unsentFiles`): nothing may forget this device while there are any. */
  pending: number;
  /** Both as things done, one for each (waitingWork.ts): what the sync icon and the Uploads fold count. */
  work: number;
  /** The realtime channel is up. */
  live: boolean;
  /** Read up to date from the server at least once this session. */
  pulled: boolean;
  /** The first sync attempt has finished, reached or not: the local fold is as good as it will get offline. */
  settled: boolean;
  /** Bumped when a pulled event changed a membership or a role (the open language re-queues refused work). */
  membershipEpoch: number;
}

export interface OrgSessionOptions {
  orgId: string;
  actorId: string;
  deviceId: string;
  store: EventStore;
  transport: Transport;
  /** Passed to the SyncClient. */
  client?: Pick<SyncClientOptions<OrgState>, 'newId' | 'diag' | 'clock' | 'now' | 'heardAt'>;
  /** The clock and timers its scheduler waits on: the platform's when absent, the fleet's simulated ones there. */
  timers?: SessionTimers;
  /** Wraps every `client.sync()`, for a test-state probe. */
  aroundSync?: (run: () => Promise<SyncResult>) => Promise<SyncResult>;
  /**
   * A moment to send diagnostics, as a language session has one: a sync the
   * server answered left nothing of this person's to send, or the server
   * refused this person or this build. A phone that never opens a language
   * still delivers through this.
   */
  onSettled?: () => void;
}

/**
 * How long the organization stream waits between polls while its realtime
 * channel is up: half an hour, not the language's five minutes. A poke brings
 * every change at once, the channel coming back up and the app waking each
 * sync, so the poll only catches a poke lost on a channel that stayed up. A
 * stream with a few events a week was pulled almost as often as the
 * language (docs/decisions/2026-12-16-the-organization-stream-polls-every-half-hour.md).
 */
export const ORG_LIVE_POLL_MS = 30 * 60_000;

/**
 * The organization stream on this device (decisions.md 63, 104): the same
 * sync client as a language, a different fold, small enough to pull whole,
 * with its scheduler and realtime watch. `open` loads it, `start` begins
 * syncing, `close` stops.
 */
export class OrgSession {
  private readonly listeners = new Set<(what: 'state' | 'status') => void>();
  private readonly scheduler: SyncScheduler;
  private readonly stops: (() => void)[] = [];
  private online: boolean | null = null;
  private current: OrgStatus = { pending: 0, work: 0, live: false, pulled: false, settled: false, membershipEpoch: 0 };
  private closed = false;

  static async open(o: OrgSessionOptions): Promise<OrgSession> {
    let session: OrgSession | null = null;
    const client = new SyncClient<OrgState>({
      ...o.client,
      materializer: ORG_MATERIALIZER,
      orgId: o.orgId,
      streamId: ORG_STREAM,
      actorId: o.actorId,
      deviceId: o.deviceId,
      store: o.store,
      transport: o.transport,
      onMembershipChanged: () => session?.set({ membershipEpoch: session.current.membershipEpoch + 1 })
    });
    await client.trackOpen();
    await client.load('open');
    session = new OrgSession(o, client);
    return session;
  }

  private constructor(private readonly o: OrgSessionOptions, readonly client: SyncClient<OrgState>) {
    this.scheduler = new SyncScheduler({
      ...(o.timers ? schedulerTimers(o.timers) : {}),
      livePollMs: ORG_LIVE_POLL_MS,
      run: async () => { await this.sync(); return { offline: this.online === false }; }
    });
  }

  start(): void {
    const unwatch = this.o.transport.watch?.(this.o.orgId, ORG_STREAM, {
      onPoke: () => this.scheduler.nudge(),
      onStatus: (connected) => { this.set({ live: connected }); this.scheduler.connection(connected); }
    });
    if (unwatch) this.stops.push(unwatch);
    void this.counts();
    this.scheduler.start();
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const stop of this.stops.splice(0)) stop();
    this.scheduler.stop();
    this.listeners.clear();
  }

  /** The live fold, changed in place. */
  get state(): OrgState {
    return this.client.getState();
  }

  get status(): OrgStatus {
    return this.current;
  }

  /** Be told after a change to the fold (`state`) or only to `status`. */
  subscribe(listener: (what: 'state' | 'status') => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  wake(): void {
    this.scheduler.wake();
  }

  async sync(): Promise<void> {
    let changed = true;
    try {
      const r = await (this.o.aroundSync ? this.o.aroundSync(() => this.client.sync()) : this.client.sync());
      this.online = !r.offline;
      const first = !this.current.pulled;
      if (!r.offline && !r.refused && !r.more) this.set({ pulled: true });
      changed = (first && this.current.pulled) || r.pushed > 0 || r.pulled > 0 || r.rejected > 0;
      const settled = this.o.onSettled;
      if (!r.offline && !r.more && settled) {
        if (r.refused !== null || r.tooOld) settled();
        else void this.client.pendingCount().then((n) => { if (n === 0) settled(); }).catch(() => {});
      }
    } catch {
      // Offline or refused: state is whatever the local log says. Honest and quiet.
    }
    if (changed) await this.counts();
    this.set({ settled: true });
  }

  async append<T extends OrgEventType>(type: T, payload: EventPayloads[T]): Promise<void> {
    const written = this.client.append(type, payload);
    // The fold changed in memory already: show it before the disk write lands.
    this.changed();
    await written;
    await this.counts();
    this.scheduler.nudge();
  }

  inspect(): Promise<SyncInspection> {
    return this.client.inspect();
  }

  /**
   * The shared words' recordings on this device that the server has not said it keeps, and that this person may
   * send. A change goes up before its file, so these wait on their own: signing out of a browser, or deleting the
   * account, would lose them (LAN-779).
   */
  unsentFiles(): BlobRef[] {
    return mayWriteFiles(this.state, this.o.actorId, ORG_STREAM) ? this.lacked().map((f) => ({ ...f, unitId: '' })) : [];
  }

  /** Every recording of the shared words here that the server lacks, whoever may send it. */
  private lacked(): { hash: string; format: BlobRef['format'] }[] {
    return this.hasFile ? sharedRecordingsToSend(this.state.sharedKeyTerms, this.state.files, this.hasFile) : [];
  }

  private async counts(): Promise<void> {
    this.changed();
    this.filesChanged();
    void this.client.pendingCount().then((n) => { this.events = n; this.filesChanged(); }).catch(() => {});
    void this.client.ownPending().then((events) => { this.own = events; this.filesChanged(); }).catch(() => {});
  }
  /** How many events are not yet accepted, and this person's own, as last read. */
  private events = 0;
  private own: readonly AnyEvent[] = [];

  /** Whether a file is on this device; null until its files are read (`filesChanged`). */
  private hasFile: ((hash: string) => boolean) | null = null;

  /** Count what waits again: the events changed, or the files on this device did, which `hasFile` looks up. */
  filesChanged(hasFile = this.hasFile): void {
    if (this.closed) return;
    this.hasFile = hasFile;
    const files = this.unsentFiles();
    this.set({ pending: this.events + files.length, work: waitingOrgWork(this.own, files) });
    if (hasFile && this.current.pulled) this.saving = this.saving.then(() => this.saveFiles()).catch(() => {});
  }
  private saving: Promise<void> = Promise.resolve();

  /**
   * Which recordings wait, kept in the store as a language's session keeps its own (unsentFiles.ts): a backup holds
   * them, and another organization's sign-out waits for them. Written only once this organization is read up to date:
   * until then a recording that a restore listed may have no word here that names it, and one said since has its
   * unsent change, which names it in a backup.
   */
  private async saveFiles(): Promise<void> {
    if (this.closed) return;
    const { store, orgId } = this.o;
    const key = unsentFilesKey(orgId, ORG_STREAM);
    const files = this.lacked();
    const text = unsentFilesText(files);
    if (text !== ((await store.meta(key)) ?? '[]')) await store.commit({ meta: { [key]: text, [filesWaitingKey(orgId, ORG_STREAM)]: String(files.length) } });
  }

  /** The fold changed: subscribers read `state` again. */
  private changed(what: 'state' | 'status' = 'state'): void {
    if (this.closed) return;
    for (const l of this.listeners) l(what);
  }

  private set(change: Partial<OrgStatus>): void {
    if (this.closed) return;
    const differs = (Object.keys(change) as (keyof OrgStatus)[]).some((k) => this.current[k] !== change[k]);
    if (!differs) return;
    this.current = { ...this.current, ...change };
    this.changed('status');
  }
}
