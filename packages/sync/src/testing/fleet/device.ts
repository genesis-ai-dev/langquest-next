import {
  keptVerdict, PART_OF_KIND, putEntry, withOwnParts,
  type AnyEvent, type BlobRef, type LanguageState
} from '@langquest-next/core';
import { Diagnostics, MemoryDiagStore } from '../../diagnostics';
import { FILE, PART_KINDS } from '../../keptLanguage';
import { LanguageFiles } from '../../languageFiles';
import { LanguageSession, type LocalFiles } from '../../languageSession';
import { MemoryStore } from '../../memoryStore';
import { nearbyClient } from '../../nearbyClient';
import type { NearbyPlatform } from '../../nearbyUpkeep';
import { OrgSession } from '../../orgSession';
import type { SessionTimers } from '../../sessionTimers';
import { LANGUAGE_MATERIALIZER, SyncClient, type SyncResult } from '../../syncClient';
import { DEFAULT_TRANSFER_BUDGET_BYTES, TransferBudget } from '../../transferWorker';
import { OfflineError, type EventStore, type Transport } from '../../types';
import type { FakeServer } from '../fakeServer';
import type { Random } from '../random';
import { LinkPipe, shapeTransport } from '../shapedTransport';
import type { VirtualTime } from '../virtualTime';
import type { Link } from './links';
import type { Persona } from './personas';

/** When a person uses the app: weekdays (0 = Sunday) and hours, UTC, and how often they act. */
export interface WorkPattern {
  days: readonly number[];
  startHour: number;
  endHour: number;
  /** Mean minutes between actions while working. */
  everyMinutes: number;
}

export const OFFICE_HOURS: WorkPattern = { days: [1, 2, 3, 4, 5], startHour: 8, endHour: 16, everyMinutes: 30 };

/** A phone's storage: how much its disk holds, and the app's limits (LanguageSessionOptions.limits). */
export interface StorageShape {
  /** The disk's room for the app's files, in bytes. */
  diskBytes: number;
  /** Keep this much free for recording. */
  minFreeBytes: number;
  /** The cap on the cache. */
  maxTotalBytes: number;
}

/** What the fleet shares with its devices. */
export interface FleetContext {
  time: VirtualTime;
  server: FakeServer;
  orgId: string;
  /** The first language's stream; most fleets have only it. */
  streamId: string;
  /** Every language's stream, in order. */
  languages: readonly string[];
  /** When each event was appended on its phone, for propagation times. */
  appendedAt: Map<string, number>;
  /** Each phone's `checkpointEvery`; the app's 2000 when undefined. */
  checkpointEvery?: number;
  /** Realtime pokes: on, and how long they take to arrive. */
  realtime: { on: boolean; delayMs: number };
  /** False once the fleet is settling: people stop working. */
  working: () => boolean;
  /** Audio files move too: their size per second of recording. Null: events only. */
  audio: { bytesPerSecond: number } | null;
  /** When each audio file was recorded, for the time until it is on the server and on another phone. */
  recordedAt: Map<string, number>;
  /** Does the phone at this place in the fleet keep the language on disk (decisions.md 143)? */
  keepsOnDisk: (index: number) => boolean;
  /** Phones can share nearby (docs/nearby-sync-plan.md): what their SyncClient takes for it. Absent, a fleet runs as it always did. */
  nearbyPlatform?: NearbyPlatform;
  /** The server holds each phone to its caller (FakeServer `rules`): each transport is made for its person. */
  rules: boolean;
  /**
   * When the app is open: `always` (every app open all day), or `working`: opened when its person
   * picks the phone up to work, and closed `closeAfterMs` after they last did.
   */
  appOpen: { mode: 'always' } | { mode: 'working'; closeAfterMs: number };
  /** Each phone's storage; null: room for everything, as before. */
  storage: (index: number) => StorageShape | null;
}

/** One device's numbers. CPU is real milliseconds in this process; delays are simulated milliseconds. */
export class DeviceMetrics {
  syncs = 0;
  offlineSyncs = 0;
  /** Syncs of the organization stream, which the counts above leave out. */
  orgSyncs = 0;
  syncErrors = 0;
  /** Real CPU per sync run, network waits excluded. */
  syncCpuMs: number[] = [];
  /** Real CPU per local append (fold, commit, publish). */
  appendCpuMs: number[] = [];
  appended = 0;
  pulled = 0;
  pushedDuplicates = 0;
  /** From append on another phone to arriving here. */
  propagationMs: number[] = [];
  /** From append here to the server accepting it. */
  pushDelayMs: number[] = [];
  maxPending = 0;
  bytesDown = 0;
  /** Cold starts: simulated ms to catch up to where the server was when it began. */
  coldStarts: { ms: number | null; startedAt: number; targetSeq: number; languageId: string }[] = [];
  uploads = 0;
  uploadBytes = 0;
  uploadFailures = 0;
  /** From recording here to the server holding the file. */
  uploadDelayMs: number[] = [];
  downloads = 0;
  downloadBytes = 0;
  downloadFailures = 0;
  /** Of those, downloads refused for want of room on the phone. */
  downloadsNoRoom = 0;
  /** Downloads of a file this phone had held before and freed. */
  redownloads = 0;
  /** From recording on another phone to the file being playable here. */
  playableMs: number[] = [];
  /** Lists of files to move the transfer workers worked out, and their real CPU. */
  workLists = 0;
  workListCpuMs = 0;
  /** Counts of what each phone keeps offline (LanguageSession.countOffline), and their CPU. */
  offlineCounts = 0;
  offlineCountCpuMs = 0;
  /** Files the phone freed when its storage ran short (LocalFiles.reclaim), and their bytes. */
  evicted = 0;
  evictedBytes = 0;
  /** Times the app was opened after the install, and how long it stayed open in all, simulated ms. */
  opens = 0;
  openMs = 0;
  /** From append on another phone to arriving here from a nearby teammate. */
  nearbyPropagationMs: number[] = [];
  /** Teammates' events this phone delivered that the server took as new (docs/nearby-sync-plan.md section 6). */
  delivered = 0;
  /** Its person's events the server refused, by reason, as the phone recorded them. */
  refused: Record<string, number> = {};
}

/**
 * A phone's files in memory: the app's `LocalFiles`, with a disk of a given size and a reclaim
 * that frees as the app's store does (the cap from the first list only, `uncapped` left out).
 * Its files outlive a reinstall and an update, as the app's blob folder does.
 */
export class SimFiles implements LocalFiles {
  readonly present = new Set<string>();
  readonly sizeMap = new Map<string, number>();
  /** Every file this phone ever held, to count a download of one it had freed. */
  readonly held = new Set<string>();
  version = 0;
  private readonly listeners = new Set<() => void>();
  constructor(private readonly diskBytes: number, private readonly onFreed: (hash: string, bytes: number) => void) {}

  snapshot(): ReadonlySet<string> { return new Set(this.present); }
  presentView(): ReadonlySet<string> { return this.present; }
  sizes(): ReadonlyMap<string, number> { return this.sizeMap; }
  sizeOf(hash: string): number | undefined { return this.sizeMap.get(hash); }
  formatOf(hash: string): string | undefined { return this.present.has(hash) ? 'm4a' : undefined; }
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  /** Bytes the app's files take now. */
  used(): number {
    let n = 0;
    for (const hash of this.present) n += this.sizeMap.get(hash) ?? 0;
    return n;
  }

  free(): number {
    return this.diskBytes - this.used();
  }

  freeBytes(): number | null {
    return this.free();
  }

  /** A file lands here (a recording, a download, or one from a teammate nearby). */
  put(hash: string, size: number): void {
    this.present.add(hash);
    this.held.add(hash);
    this.sizeMap.set(hash, size);
    this.changed();
  }

  /** A person removed offline content (`LanguageSpace.remove`). */
  remove(refs: readonly { hash: string }[]): void {
    for (const { hash } of refs) if (this.present.delete(hash)) { this.onFreed(hash, this.sizeMap.get(hash) ?? 0); this.sizeMap.delete(hash); }
    this.changed();
  }

  /** The set changed outside `put` (a file a nearby teammate's link wrote): tell the session. */
  changed(): void {
    this.version += 1;
    for (const l of [...this.listeners]) l();
  }

  short(limits: { minFreeBytes: number; maxTotalBytes: number }): boolean {
    return this.free() < limits.minFreeBytes || this.used() > limits.maxTotalBytes;
  }

  reclaim(lists: readonly (readonly { hash: string; format: string }[])[], limits: { minFreeBytes: number; maxTotalBytes: number; uncapped?: ReadonlySet<string> }): string[] {
    let total = 0;
    for (const hash of this.present) if (!limits.uncapped?.has(hash)) total += this.sizeMap.get(hash) ?? 0;
    let short = limits.minFreeBytes - this.free();
    let over = total - limits.maxTotalBytes;
    const gone: string[] = [];
    lists.forEach((list, i) => {
      for (const { hash } of list) {
        if ((short <= 0 && (i > 0 || over <= 0)) || !this.present.has(hash) || gone.includes(hash)) continue;
        const n = this.sizeMap.get(hash) ?? 0;
        gone.push(hash);
        short -= n;
        if (i === 0) over -= n;
      }
    });
    for (const hash of gone) {
      this.present.delete(hash);
      this.onFreed(hash, this.sizeMap.get(hash) ?? 0);
    }
    if (gone.length) this.changed();
    return gone;
  }
}

/**
 * The app's process ended (`SimDevice.closeApp`): what its sessions still had running writes
 * nothing more to the database, as a killed app writes nothing after its last transaction.
 * Reads still answer, so the fleet can look at a closed phone's database.
 */
export class AppClosedError extends Error {
  override name = 'AppClosedError';
}

/** A stream's realtime channel as the transport's `watch` opens it. */
interface Watch {
  onPoke: () => void;
  onStatus: (connected: boolean) => void;
}

/**
 * A phone: the app's own `OrgSession` and `LanguageSession` (packages/sync), on a MemoryStore,
 * over a shaped link to the fake server, on simulated time. Wired as the app wires them
 * (`apps/mobile/src/sync/openLanguage.ts`, `useLanguage.ts`, `useOrg.ts`): one transport for both
 * streams, a realtime channel per stream (`watch`), the sessions woken when the signal returns,
 * and the language's refused work retried when the organization's memberships change. Only one
 * language is open at a time, as in the app: a phone that works in two opens one, then the other.
 */
export class SimDevice {
  readonly metrics = new DeviceMetrics();
  /** Every diagnostics record this device's languages made, across reinstalls (a phone would lose them; the fleet keeps them to count). */
  readonly diag = new MemoryDiagStore();
  /** The organization stream's records, kept apart so the language's counts read as before. */
  readonly orgDiag = new MemoryDiagStore();
  /** The language open now, and the organization's session; null while the app is closed. */
  session: LanguageSession | null = null;
  org: OrgSession | null = null;
  /** The language this phone has open, or opens next. */
  languageId: string;
  private linkTimer: unknown = null;
  private workTimer: unknown = null;
  private closeTimer: unknown = null;
  private openedAt = 0;
  private everOpened = false;
  /**
   * Real milliseconds with a call of the stream on the wire, per stream: the org's and a language's syncs overlap on
   * one transport, and a stream's own calls can overlap each other, so each instant counts once (`netMs`).
   */
  private readonly net = new Map<string, { ms: number; inFlight: number; since: number }>();
  /** Snapshot outcomes already looked at, to notice an adoption. */
  private snapshotsSeen = 0;
  /** The newest seq seen per stream, for propagation times. */
  private readonly maxSeen = new Map<string, number>();
  private installs = 0;
  /** The app's database; a reinstall starts a new one, an update keeps it. */
  private store = new MemoryStore();
  /** The database as the open app's sessions reach it: shut when the app closes (`AppClosedError`). */
  private live: { store: EventStore; closed: boolean } | null = null;
  /** The reducer version of the app on this phone. */
  private reducerVersion = LANGUAGE_MATERIALIZER.version;
  /** Audio files on this phone: they survive a reinstall and an update. */
  readonly files: SimFiles;
  /** The link's bandwidth each way, shared by sync and audio. */
  private readonly pipes = { up: new LinkPipe(), down: new LinkPipe() };
  /** One budget for every language's workers, as the app has (`platform.budget`). */
  private readonly budget = new TransferBudget(DEFAULT_TRANSFER_BUDGET_BYTES);
  private transport: Transport | null = null;
  private readonly watches = new Map<string, Watch>();
  /** The organization's membership epoch last acted on. */
  private membershipEpoch = 0;
  /** Events a nearby teammate handed this phone that its person has already seen. */
  private readonly heardNearby = new Set<string>();
  /** How far this phone's date is off: its SyncClient reads the fleet's time plus this. Set before `install` or `restart`. */
  clockOffsetMs = 0;
  /** The people on this phone, one per language they work in (most work in one). */
  readonly personas: Map<string, Persona>;

  constructor(
    readonly id: string,
    readonly actorId: string,
    persona: Persona | Map<string, Persona>,
    readonly work: WorkPattern,
    public link: Link,
    private readonly fleet: FleetContext,
    private readonly random: Random,
    private readonly index = 0
  ) {
    this.personas = persona instanceof Map ? persona : new Map([[fleet.streamId, persona]]);
    this.languageId = [...this.personas.keys()][0]!;
    this.files = new SimFiles(fleet.storage(index)?.diskBytes ?? Number.MAX_SAFE_INTEGER, (_hash, bytes) => {
      this.metrics.evicted += 1;
      this.metrics.evictedBytes += bytes;
    });
  }

  /** The id this install's events carry, which its nearby certificate names. */
  get deviceId(): string {
    return `${this.id}.${this.installs}`;
  }

  /** The person working in the open language. */
  get persona(): Persona {
    return this.personas.get(this.languageId)!;
  }

  /**
   * The open language's SyncClient (Share nearby's port, the fleet's checks). With the app closed,
   * the last one's: it still reads this phone's database.
   */
  get client(): SyncClient {
    const client = this.session?.client ?? this.lastClient;
    if (!client) throw new Error(`${this.id}: the app was never opened`);
    return client;
  }

  /** The SyncClient of the language session closed last, for reading the phone while the app is closed. */
  private lastClient: SyncClient | null = null;

  /** Is the app open now? */
  get open(): boolean {
    return this.session !== null;
  }

  /** Keeps the language on disk, as the app does (decisions.md 143)? */
  get keepsOnDisk(): boolean {
    return this.fleet.keepsOnDisk(this.index);
  }

  /** The language as this phone has it: memory, and for a phone that keeps it on disk, every kept row combined in. */
  async wholeState(): Promise<LanguageState> {
    const live = this.client.getState();
    if (!this.keepsOnDisk) return live;
    const s = withOwnParts(structuredClone(live));
    const { orgId } = this.fleet;
    const streamId = this.languageId;
    for (const kind of PART_KINDS) for (const row of await this.store.keptAll(orgId, streamId, kind)) putEntry(s, PART_OF_KIND.get(kind)!, row.id, JSON.parse(row.json));
    for (const row of await this.store.keptAll(orgId, streamId, FILE)) {
      const kept = JSON.parse(row.json) as LanguageState['blobs'][string];
      const here = s.blobs[row.id];
      s.blobs[row.id] = here ? keptVerdict(kept, here) : kept;
    }
    return s;
  }

  /** Install the app and open the language. */
  async install(): Promise<void> {
    this.installs += 1;
    await this.openApp();
  }

  /** The sessions' clock and timers: the fleet's simulated ones. */
  private timers(): SessionTimers {
    const { time } = this.fleet;
    return { now: time.now, setTimeout: time.setTimeout, clearTimeout: time.clearTimeout, random: this.random };
  }

  /** The phone's clock as its SyncClients read it. */
  private clientNow(): () => number {
    const { time } = this.fleet;
    // A phone's clock reads whole milliseconds, as Hello's `wallMs` must; fleets without nearby keep the time as they always read it.
    return this.fleet.nearbyPlatform || this.clockOffsetMs !== 0 ? () => Math.floor(time.now()) + this.clockOffsetMs : time.now;
  }

  /**
   * Open the app on what this phone already holds: the organization's session, then the language
   * last open, as the app opens them. Nothing happens when it is open already.
   */
  async openApp(): Promise<void> {
    if (this.session) { this.touch(); return; }
    const { time, orgId } = this.fleet;
    if (this.everOpened) this.metrics.opens += 1;
    this.everOpened = true;
    this.transport = this.makeTransport();
    this.live = this.gate(this.store);
    this.org = await OrgSession.open({
      orgId, actorId: this.actorId, deviceId: this.deviceId, store: this.live.store, transport: this.transport, timers: this.timers(),
      client: { newId: () => this.random.uuid(), now: this.clientNow(), diag: new Diagnostics({ store: this.orgDiag, newId: () => this.random.uuid(), now: time.now, maxRecords: Infinity }) },
      aroundSync: (run) => this.aroundOrgSync(run)
    });
    this.membershipEpoch = this.org.status.membershipEpoch;
    // useLanguage: a pulled membership or role change re-queues the language's refused work.
    this.org.subscribe((what) => {
      if (what !== 'status' || !this.org) return;
      const epoch = this.org.status.membershipEpoch;
      if (epoch === this.membershipEpoch) return;
      this.membershipEpoch = epoch;
      void this.session?.membershipChanged().catch((err: unknown) => this.fleet.time.errors.push(err));
    });
    this.org.start();
    await this.openSession(this.languageId);
    this.openedAt = time.now();
    this.applyLink();
    this.scheduleWork();
    this.touch();
  }

  /** Simulated ms the app has been open in all, the time open now included. */
  openMsNow(): number {
    return this.metrics.openMs + (this.session ? this.fleet.time.now() - this.openedAt : 0);
  }

  /** The app closed: nothing syncs, moves or polls until it opens again. Its files and database stay. */
  closeApp(): void {
    if (!this.session) return;
    this.metrics.openMs += this.fleet.time.now() - this.openedAt;
    // A sync or transfer in flight ends here, as the process does: nothing more reaches the database.
    if (this.live) this.live.closed = true;
    this.live = null;
    this.session.close();
    this.org?.close();
    this.session = null;
    this.org = null;
    for (const w of this.watches.values()) w.onStatus(false);
    this.watches.clear();
    this.fleet.time.clearTimeout(this.linkTimer);
    this.fleet.time.clearTimeout(this.closeTimer);
  }

  /** Open another of this person's languages in place of the one open (the app holds one at a time). */
  async switchLanguage(languageId: string): Promise<void> {
    if (!this.personas.has(languageId)) throw new Error(`${this.id} does not work in ${languageId}`);
    if (languageId === this.languageId && this.session) return;
    this.languageId = languageId;
    if (!this.session) return;
    this.session.close();
    this.session = null;
    await this.openSession(languageId);
    this.applyLink();
  }

  private async openSession(languageId: string): Promise<void> {
    const { orgId, time } = this.fleet;
    const session = await LanguageSession.open({
      orgId, languageId, actorId: this.actorId, deviceId: this.deviceId, store: this.live!.store, transport: this.transport!,
      files: this.files,
      upload: (ref) => this.upload(languageId, ref),
      download: (ref) => this.download(languageId, ref),
      budget: this.budget,
      limits: this.limits(),
      timers: this.timers(),
      ...(this.keepsOnDisk ? { keepOnDisk: true } : {}),
      client: {
        newId: () => this.random.uuid(),
        now: this.clientNow(),
        materializer: { ...LANGUAGE_MATERIALIZER, version: this.reducerVersion },
        ...(this.fleet.checkpointEvery !== undefined ? { checkpointEvery: this.fleet.checkpointEvery } : {}),
        ...(this.fleet.nearbyPlatform ? { nearby: nearbyClient(this.fleet.nearbyPlatform) } : {}),
        diag: new Diagnostics({ store: this.diag, newId: () => this.random.uuid(), now: time.now, maxRecords: Infinity })
      },
      aroundSync: (run) => this.aroundSync(languageId, run),
      aroundWork: async (_which, run) => {
        const started = performance.now();
        try {
          return await run();
        } finally {
          this.metrics.workListCpuMs += performance.now() - started;
          this.metrics.workLists += 1;
        }
      },
      aroundCount: async (run) => {
        const started = performance.now();
        try {
          await run();
        } finally {
          this.metrics.offlineCountCpuMs += performance.now() - started;
          this.metrics.offlineCounts += 1;
        }
      }
    });
    this.session = session;
    this.lastClient = session.client;
    session.start();
    await this.keepWanted();
  }

  /** The store behind a gate the app's close shuts to writes. */
  private gate(store: MemoryStore): { store: EventStore; closed: boolean } {
    const live = { store: store as EventStore, closed: false };
    live.store = new Proxy(store, {
      get: (target, prop) => {
        const value = Reflect.get(target, prop, target) as unknown;
        if (typeof value !== 'function') return value;
        const writes = STORE_WRITES.has(String(prop));
        return (...args: unknown[]) => (writes && live.closed ? Promise.reject(new AppClosedError('the app is closed')) : (value as (...a: unknown[]) => unknown).apply(target, args));
      }
    });
    return live;
  }

  private limits(): { minFreeBytes: number; maxTotalBytes: number } {
    const s = this.fleet.storage(this.index);
    return s ? { minFreeBytes: s.minFreeBytes, maxTotalBytes: s.maxTotalBytes } : { minFreeBytes: 0, maxTotalBytes: Number.MAX_SAFE_INTEGER };
  }

  /** The person used the app: with `appOpen` `working`, it closes a while after they last did. */
  private touch(): void {
    const open = this.fleet.appOpen;
    if (open.mode !== 'working') return;
    const { time } = this.fleet;
    time.clearTimeout(this.closeTimer);
    this.closeTimer = time.setTimeout(() => this.closeApp(), open.closeAfterMs);
  }

  /** PUT to the Worker: the bytes cross the link, then the server keeps the file and says so (v1.BlobStored). */
  private async upload(languageId: string, ref: BlobRef): Promise<void> {
    const { time, server } = this.fleet;
    const size = this.files.sizeOf(ref.hash) ?? 0;
    if (!this.link.online(time.now())) throw new OfflineError('offline');
    await this.pipes.up.carry(size + REQUEST_OVERHEAD, this.link, time.now, time.sleep);
    if (!this.link.online(time.now()) || this.random() < this.link.dropRate) {
      this.metrics.uploadFailures += 1;
      throw new OfflineError('fetch failed');
    }
    server.storeBlob(this.fleet.orgId, languageId, ref.hash, size);
    this.metrics.uploads += 1;
    this.metrics.uploadBytes += size;
    const at = this.fleet.recordedAt.get(ref.hash);
    if (at !== undefined) this.metrics.uploadDelayMs.push(time.now() - at);
  }

  /** GET from the Worker: the file the server confirmed crosses the link and is kept here. */
  private async download(_languageId: string, ref: BlobRef): Promise<void> {
    const { time, server } = this.fleet;
    const size = server.blobs.get(ref.hash) ?? this.session?.client.getState().blobs[ref.hash]?.size ?? 0;
    if (!this.link.online(time.now())) throw new OfflineError('offline');
    if (!server.blobs.has(ref.hash)) throw new Error('404 not found');
    if (this.files.free() < size) {
      this.metrics.downloadFailures += 1;
      this.metrics.downloadsNoRoom += 1;
      throw new Error('no room on the phone');
    }
    await this.pipes.down.carry(size + REQUEST_OVERHEAD, this.link, time.now, time.sleep);
    if (!this.link.online(time.now()) || this.random() < this.link.dropRate) {
      this.metrics.downloadFailures += 1;
      throw new OfflineError('fetch failed');
    }
    if (this.files.held.has(ref.hash)) this.metrics.redownloads += 1;
    this.files.put(ref.hash, size);
    this.metrics.downloads += 1;
    this.metrics.downloadBytes += size;
    const at = this.fleet.recordedAt.get(ref.hash);
    if (at !== undefined) this.metrics.playableMs.push(time.now() - at);
  }

  /**
   * A fresh install: an empty store that catches up through the server
   * snapshot. The person (persona) is the same, and so are the files.
   */
  async reinstall(): Promise<void> {
    this.stop();
    this.metrics.coldStarts.push({ ms: null, startedAt: this.fleet.time.now(), targetSeq: this.fleet.server.head(this.fleet.orgId, this.languageId), languageId: this.languageId });
    this.store = new MemoryStore();
    await this.install();
  }

  /**
   * An app update that changes the reducer: the same database, log,
   * checkpoint, outbox and clock, opened by a reducer that cannot read the
   * checkpoint (decisions.md 110). Counted as a cold start: the phone
   * catches up again from the server.
   */
  async update(reducerVersion: number): Promise<void> {
    this.stop();
    this.metrics.coldStarts.push({ ms: null, startedAt: this.fleet.time.now(), targetSeq: this.fleet.server.head(this.fleet.orgId, this.languageId), languageId: this.languageId });
    this.reducerVersion = reducerVersion;
    await this.openApp();
  }

  /**
   * The app closed and opened again on the same store and build: the load a person waits
   * for, read in its `load` diagnostics record.
   */
  async restart(): Promise<void> {
    this.stop();
    await this.openApp();
  }

  /**
   * How long this phone's app takes to open the language from its store, in real
   * milliseconds on this machine: a second client on the same store runs the app's own
   * `load` with a clock that moves with the CPU, and its `load` record is returned
   * (`ms`, `readMs`, `foldMs`, `events`). The fleet's clock stands still during a load, so
   * the phone's own record says 0. Nothing is written but what `load` itself writes.
   */
  async timeLoad(): Promise<Record<string, number>> {
    const sim = this.fleet.time.now();
    const started = performance.now();
    const now = () => sim + (performance.now() - started);
    const diag = new MemoryDiagStore();
    const client = new SyncClient({
      orgId: this.fleet.orgId,
      streamId: this.languageId,
      actorId: this.actorId,
      deviceId: this.deviceId,
      store: this.store,
      materializer: { ...LANGUAGE_MATERIALIZER, version: this.reducerVersion },
      ...(this.keepsOnDisk ? { keepOnDisk: true } : {}),
      ...(this.fleet.checkpointEvery !== undefined ? { checkpointEvery: this.fleet.checkpointEvery } : {}),
      transport: this.fleet.server.transportFor(),
      now,
      ...(this.fleet.nearbyPlatform ? { nearby: nearbyClient(this.fleet.nearbyPlatform) } : {}),
      newId: () => this.random.uuid(),
      diag: new Diagnostics({ store: diag, newId: () => this.random.uuid(), now, maxRecords: Infinity })
    });
    await client.load();
    return { ...diag.records.find((r) => r.kind === 'load')!.n };
  }

  /** Audio files on this phone, and their sizes: what nearby sharing serves and fills (`fleet/nearby.ts`). */
  get audioHere(): Set<string> {
    return this.files.present;
  }

  get audioSizes(): Map<string, number> {
    return this.files.sizeMap;
  }

  /** A nearby teammate's events reached this phone: its person sees them as they would after a pull. */
  heard(events: readonly AnyEvent[]): void {
    const { time, appendedAt } = this.fleet;
    for (const e of events) {
      if (this.heardNearby.has(e.id)) continue;
      this.heardNearby.add(e.id);
      const at = appendedAt.get(e.id);
      if (at !== undefined && !e.deviceId.startsWith(`${this.id}.`)) this.metrics.nearbyPropagationMs.push(time.now() - at);
      this.personas.get(e.streamId)?.observe(e);
    }
  }

  /** A file landed from a nearby teammate (written into `audioHere`): what can go up and play now has changed. */
  filesChanged(): void {
    for (const hash of this.files.present) this.files.held.add(hash);
    this.files.changed();
  }

  setLink(link: Link): void {
    this.link = link;
    this.applyLink();
  }

  /** A realtime poke for a stream reached the phone: the session watching it syncs. */
  poke(streamId: string = this.languageId): void {
    if (this.link.online(this.fleet.time.now())) this.watches.get(`${this.fleet.orgId}/${streamId}`)?.onPoke();
  }

  /** Everything stops: the app closes and the person stops picking the phone up. */
  stop(): void {
    this.closeApp();
    this.fleet.time.clearTimeout(this.workTimer);
    this.fleet.time.clearTimeout(this.linkTimer);
  }

  /**
   * Has this phone everything the server has of the open language and the organization, sent
   * everything it made there, and nothing from a teammate the server has not confirmed?
   * `unsentBy` names authors whose work only they can send (a lost phone, before delivery):
   * their nearby rows may stay.
   */
  async caughtUp(o: { unsentBy?: ReadonlySet<string> } = {}): Promise<boolean> {
    if (!this.session || !this.org) return false;
    const { server, orgId } = this.fleet;
    const orgView = await this.org.inspect();
    if (orgView.pending.length > 0 || orgView.cursor < server.head(orgId, '_org')) return false;
    const view = await this.client.inspect();
    // A first download is done when every passage's rows are here too (decisions.md 147).
    const events = view.pending.length === 0 && view.cursor >= server.head(orgId, this.languageId)
      && this.client.fillProgress() === null && (view.nearby === 0 || (o.unsentBy !== undefined && (await this.nearbyRows()).every((e) => o.unsentBy!.has(e.actorId))));
    if (!events || !this.fleet.audio) return events;
    const plan = this.plan();
    if ((await plan.upload(this.files.present, this.files.sizeMap)).length > 0) return false;
    // A phone short of room keeps what fits: it is caught up once it holds nothing only it has.
    if (this.fleet.storage(this.index)) return true;
    return (await plan.download(this.files.present, await this.offlineScope())).length === 0;
  }

  /** Which files the open language would move: the app's own planning (`LanguageFiles`), as its workers ask it. */
  private plan(): LanguageFiles {
    return new LanguageFiles(this.client, this.store, this.fleet.orgId, this.languageId);
  }

  /** Every event of the open language this phone holds, whatever its status, but those refused. */
  async eventIds(): Promise<Set<string>> {
    // At once, not by page: the MemoryStore sorts the whole stream for each page, and a team over budget holds 70,000.
    return new Set((await this.store.all(this.fleet.orgId, this.languageId)).map((l) => l.event.id));
  }

  /** Every teammate's event of the open language this phone holds that the server has not confirmed. */
  async nearbyRows(): Promise<AnyEvent[]> {
    return (await this.store.all(this.fleet.orgId, this.languageId)).filter((l) => l.status === 'nearby').map((l) => l.event);
  }

  /** What the app keeps offline for this person in the open language, plus what they chose to keep. */
  async offlineScope(): Promise<Set<string>> {
    const scope = new Set(await this.plan().scope(this.actorId));
    for (const unitId of this.session?.status.keptUnits ?? []) scope.add(unitId);
    return scope;
  }

  /**
   * After adopting a server snapshot, the events inside it were never
   * pulled one by one, so the person learns what is on their phone from the
   * fold, as they would from its screens. Without this, a phone whose first
   * contact came after the first snapshot never saw the language's
   * passages, and its person never worked.
   */
  private async observeFold(languageId: string): Promise<void> {
    const session = this.session;
    const persona = this.personas.get(languageId);
    if (!session || !persona || languageId !== this.languageId) return;
    // A phone that keeps the language on disk reads it all back: the person looks through every screen.
    const s = this.keepsOnDisk ? await session.client.withPassages(Object.keys(session.client.getState().units)) : session.client.getState();
    const seen = (type: string, payload: unknown, actorId = '', id = '') => persona.observe({ id, type, payload, actorId, streamId: languageId } as AnyEvent);
    for (const [unitId, u] of Object.entries(s.units)) seen('v1.UnitAdded', { unitId, ...u });
    for (const [takeId, t] of Object.entries(s.takes)) if (t.unitId) seen('v1.TakeComposed', { takeId, unitId: t.unitId, cardHashes: t.cardHashes, parentTakeId: t.parentTakeId }, t.actorId);
    const mine = new Set(Object.values(s.kindReviews).filter((r) => r.by === this.actorId).map((r) => r.takeId));
    for (const sub of Object.values(s.submissions)) if (!mine.has(sub.takeId)) seen('v1.TakeSubmitted', { takeId: sub.takeId }, sub.actorId);
    for (const r of Object.values(s.kindReviews)) seen('v1.ReviewRecorded', { reviewId: r.id, takeId: r.takeId, kindId: r.kindId, outcome: r.outcome, via: r.via }, r.by);
    for (const n of Object.values(s.notes)) seen('v1.NoteAdded', { noteId: n.id, unitId: n.unitId, anchor: n.anchor }, n.by, n.eventId);
  }

  /** Audio recorded here that the server does not hold: a lost recording if the phone were lost now. */
  unsentAudio(): number {
    return [...this.files.present].filter((hash) => this.fleet.recordedAt.has(hash) && !this.fleet.server.blobs.has(hash)).length;
  }

  /**
   * Around every language sync the session runs (`aroundSync`): counts, real CPU with network
   * waits taken out, what a snapshot told the person, and when a cold start caught up.
   */
  private async aroundSync(languageId: string, run: () => Promise<SyncResult>): Promise<SyncResult> {
    const started = performance.now();
    const net = this.netMs(languageId);
    let r: SyncResult;
    try {
      r = await run();
    } catch (err) {
      if (!(err instanceof AppClosedError)) {
        this.metrics.syncErrors += 1;
        this.fleet.time.errors.push(err);
      }
      throw err;
    }
    this.metrics.syncs += 1;
    if (r.offline) this.metrics.offlineSyncs += 1;
    this.metrics.syncCpuMs.push(performance.now() - started - (this.netMs(languageId) - net));
    await this.noticeSnapshot(languageId);
    const session = this.session;
    if (session) {
      this.metrics.maxPending = Math.max(this.metrics.maxPending, await session.client.pendingCount());
      await this.checkColdStart(languageId);
      await this.keepWanted();
    }
    return r;
  }

  private async aroundOrgSync(run: () => Promise<SyncResult>): Promise<SyncResult> {
    const r = await run();
    this.metrics.orgSyncs += 1;
    return r;
  }

  /** The person's "Keep offline": what they mean to work on next (a reviewer's waiting versions), kept and let go. */
  private async keepWanted(): Promise<void> {
    const session = this.session;
    const wants = this.persona.wants?.();
    if (!session || !wants) return;
    const want = new Set(wants);
    const kept = session.status.keptUnits;
    const add = [...want].filter((u) => !kept.has(u));
    const drop = [...kept].filter((u) => !want.has(u));
    if (add.length) await session.keepOffline(add, true);
    if (drop.length) await session.keepOffline(drop, false);
  }

  private async checkColdStart(languageId: string): Promise<void> {
    const open = this.metrics.coldStarts.find((c) => c.ms === null && c.languageId === languageId);
    if (!open || !this.session) return;
    if ((await this.session.client.inspect()).cursor >= open.targetSeq) open.ms = this.fleet.time.now() - open.startedAt;
  }

  /** One transport for the phone's streams, made for its person, shaped by its link, watched for the counts, with realtime channels. */
  private makeTransport(): Transport {
    const { time } = this.fleet;
    const shaped = shapeTransport(this.fleet.server.transportFor(this.fleet.rules ? this.actorId : undefined), {
      link: () => this.link,
      now: time.now,
      sleep: time.sleep,
      random: this.random,
      pipes: this.pipes
    });
    return {
      ...this.observed(shaped),
      // The realtime channel the app opens per stream: the fleet pokes it, and the link says whether it is up.
      watch: (orgId, streamId, handlers) => {
        const key = `${orgId}/${streamId}`;
        this.watches.set(key, handlers);
        handlers.onStatus(this.fleet.realtime.on && this.link.online(this.fleet.time.now()));
        return () => { if (this.watches.get(key) === handlers) this.watches.delete(key); };
      }
    };
  }

  /** Real milliseconds so far with at least one call of the stream on the wire, the one under way included. */
  private netMs(streamId: string): number {
    const n = this.net.get(streamId);
    return n ? n.ms + (n.inFlight > 0 ? performance.now() - n.since : 0) : 0;
  }

  /** Watch what crosses the wire: wait time (to keep it out of CPU), arrivals, acceptances, refusals. */
  private observed(t: Transport): Transport {
    const { time, appendedAt } = this.fleet;
    const timed = async <T>(streamId: string, f: () => Promise<T>): Promise<T> => {
      let n = this.net.get(streamId);
      if (!n) this.net.set(streamId, (n = { ms: 0, inFlight: 0, since: 0 }));
      if (n.inFlight++ === 0) n.since = performance.now();
      try {
        return await f();
      } finally {
        if (--n.inFlight === 0) n.ms += performance.now() - n.since;
      }
    };
    return {
      append: async (events) => {
        const results = await timed(events[0]?.streamId ?? '', () => t.append(events));
        for (const r of results) {
          if (r.reason === 'duplicate') this.metrics.pushedDuplicates += 1;
          else if (r.accepted) this.metrics.pushDelayMs.push(time.now() - (appendedAt.get(r.id) ?? time.now()));
          else {
            const why = (r.reason ?? 'unknown').replace(/ v[0-9]+\.[A-Za-z]+.*$/, '');
            this.metrics.refused[why] = (this.metrics.refused[why] ?? 0) + 1;
          }
        }
        return results;
      },
      pull: async (orgId, streamId, after, limit) => {
        const page = await timed(streamId, () => t.pull(orgId, streamId, after, limit));
        this.metrics.pulled += page.length;
        this.metrics.bytesDown += JSON.stringify(page).length;
        for (const e of page) this.arrived(e);
        return page;
      },
      snapshotMeta: (...a) => timed(a[1], () => t.snapshotMeta(...a)),
      snapshotChunk: async (...a) => {
        const text = await timed(a[1], () => t.snapshotChunk(...a));
        this.metrics.bytesDown += text?.length ?? 0;
        return text;
      },
      // The server's cut (decisions.md 147): what a first download by fill takes instead of the pieces.
      ...(t.snapshotHead ? { snapshotHead: async (...a: Parameters<NonNullable<Transport['snapshotHead']>>) => {
        const head = await timed(a[1], () => t.snapshotHead!(...a));
        this.metrics.bytesDown += JSON.stringify(head)?.length ?? 0;
        return head;
      } } : {}),
      ...(t.snapshotRows ? { snapshotRows: async (...a: Parameters<NonNullable<Transport['snapshotRows']>>) => {
        const page = await timed(a[1], () => t.snapshotRows!(...a));
        this.metrics.bytesDown += JSON.stringify(page)?.length ?? 0;
        return page;
      } } : {}),
      ...(t.snapshotPassages ? { snapshotPassages: (...a: Parameters<NonNullable<Transport['snapshotPassages']>>) => timed(a[1], () => t.snapshotPassages!(...a)) } : {}),
      ...(t.knownEvents ? { knownEvents: async (...a: Parameters<NonNullable<Transport['knownEvents']>>) => {
        const known = await timed(a[1], () => t.knownEvents!(...a));
        this.metrics.bytesDown += JSON.stringify(known)?.length ?? 0;
        return known;
      } } : {}),
      ...(t.attest ? { attest: async (...a: Parameters<NonNullable<Transport['attest']>>) => {
        const answer = await timed(a[1], () => t.attest!(...a));
        this.metrics.bytesDown += JSON.stringify(answer)?.length ?? 0;
        return answer;
      } } : {}),
      // Delivery through a teammate (docs/nearby-sync-plan.md section 6): what it sends counts up.
      ...(t.relay ? { relay: async (...a: Parameters<NonNullable<Transport['relay']>>) => {
        const answer = await timed(a[1], () => t.relay!(...a));
        for (const b of answer ?? []) for (const v of b.verdicts ?? []) if (v.accepted && v.reason !== 'duplicate') this.metrics.delivered += 1;
        this.metrics.bytesDown += JSON.stringify(answer)?.length ?? 0;
        return answer;
      } } : {})
    };
  }

  private arrived(e: AnyEvent): void {
    const seq = e.serverSeq ?? 0;
    const key = e.streamId;
    if (seq <= (this.maxSeen.get(key) ?? 0)) return;
    this.maxSeen.set(key, seq);
    const at = this.fleet.appendedAt.get(e.id);
    if (at !== undefined && !e.deviceId.startsWith(`${this.id}.`)) this.metrics.propagationMs.push(this.fleet.time.now() - at);
    this.personas.get(e.streamId)?.observe(e);
  }

  /** The link changed: each realtime channel is up or down with it, and a signal back wakes the sessions, as `networkWake` does. */
  private applyLink(): void {
    const { time, realtime } = this.fleet;
    time.clearTimeout(this.linkTimer);
    if (!this.session) return;
    const up = this.link.online(time.now());
    for (const w of [...this.watches.values()]) w.onStatus(up && realtime.on);
    if (up) {
      this.org?.wake();
      this.session.wake();
    }
    const next = this.link.nextChange(time.now());
    if (Number.isFinite(next)) this.linkTimer = time.setTimeout(() => this.applyLink(), next - time.now());
  }

  /** Did the last sync adopt a server snapshot? Then read the fold (observeFold). */
  private async noticeSnapshot(languageId: string): Promise<void> {
    const records = this.diag.records;
    let adopted = false;
    for (let i = this.snapshotsSeen; i < records.length; i++) {
      const r = records[i]!;
      if (r.kind === 'snapshot' && r.t.outcome === 'ok') adopted = true;
    }
    this.snapshotsSeen = records.length;
    if (adopted && this.session) {
      await this.observeFold(languageId);
      this.maxSeen.set(languageId, Math.max(this.maxSeen.get(languageId) ?? 0, (await this.session.client.inspect()).cursor));
    }
  }

  /** The cards just recorded are files on this phone, as big as their audio. */
  private recorded(events: AnyEvent[]): void {
    const audio = this.fleet.audio!;
    for (const e of events) {
      if (e.type !== 'v1.RecordingAdded') continue;
      for (const card of e.payload.cards) {
        this.fleet.recordedAt.set(card.hash, this.fleet.time.now());
        this.files.put(card.hash, Math.round((card.durationMs / 1000) * audio.bytesPerSecond));
      }
    }
  }

  private scheduleWork(): void {
    const { time } = this.fleet;
    time.clearTimeout(this.workTimer);
    const at = nextWorkTime(time.now(), this.work, this.random);
    this.workTimer = time.setTimeout(() => void this.act(), at - time.now());
  }

  /**
   * The person picks the phone up and does the next thing: in the language open, or, with nothing
   * to do there, in another of theirs, which they open first.
   */
  private async act(): Promise<void> {
    if (!this.fleet.working()) return;
    try {
      if (!this.session) await this.openApp();
      this.touch();
      let action = await this.next();
      if (!action && this.personas.size > 1) {
        for (const languageId of this.personas.keys()) {
          if (languageId === this.languageId) continue;
          await this.switchLanguage(languageId);
          action = await this.next();
          if (action) break;
        }
      }
      if (action && this.session) {
        const started = performance.now();
        const events = await this.session.appendMany(action);
        this.metrics.appendCpuMs.push(performance.now() - started);
        this.metrics.appended += events.length;
        for (const e of events) this.fleet.appendedAt.set(e.id, this.fleet.time.now());
        if (this.fleet.audio) this.recorded(events);
      }
    } catch (err) {
      if (!(err instanceof AppClosedError)) this.fleet.time.errors.push(err);
    }
    this.scheduleWork();
  }

  /** What the person of the open language does next, from what this phone shows them. */
  private async next() {
    await this.keepWanted();
    return this.persona.next(this.fleet.audio ? { hasAudio: (hashes) => hashes.every((h) => this.files.present.has(h)) } : undefined);
  }
}

/** The EventStore methods that write (`commit` and the conveniences over it). */
const STORE_WRITES: ReadonlySet<string> = new Set(['commit', 'put', 'putMany', 'setCursor', 'prune', 'sweepKept', 'setMeta', 'clearMeta']);

/** Headers and the signed URL a transfer carries besides the file. */
const REQUEST_OVERHEAD = 1_000;

const HOUR = 3_600_000;

/** The next moment this person acts: soon if they are at work, else some way into their next working hours. */
export function nextWorkTime(now: number, w: WorkPattern, random: Random): number {
  const gap = Math.max(1, Math.round(w.everyMinutes * (0.5 + random()))) * 60_000;
  const t = now + gap;
  if (atWork(t, w)) return t;
  // Start of the next working day, plus up to one gap.
  const day = Math.floor(t / (24 * HOUR));
  for (let d = day; d < day + 8; d++) {
    const start = d * 24 * HOUR + w.startHour * HOUR;
    if (start > t && w.days.includes(new Date(start).getUTCDay())) return start + Math.round(random() * gap);
  }
  return t + 24 * HOUR;
}

function atWork(t: number, w: WorkPattern): boolean {
  const d = new Date(t);
  const h = d.getUTCHours() + d.getUTCMinutes() / 60;
  return w.days.includes(d.getUTCDay()) && h >= w.startHour && h < w.endHour;
}
