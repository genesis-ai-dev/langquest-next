import {
  audioFormatsFor, changesByPassage, concerning, decodeHlc, filePlanOf, languageLines, updatesFor, uploadWorkOf,
  type AnyEvent, type BlobRef, type EventPayloads, type EventSpec, type EventType, type LanguageState,
  type LostFilesView, type OfflineSummary, type PassageLine, type PassageLines, type SharedFiles, type UnitOffline, type Update
} from '@langquest-next/core';
import type { HoldChoice } from '@langquest-next/core/nearby';
import { RECORD_KINDS } from './keptLanguage';
import { LanguageFiles } from './languageFiles';
import { keepKey, LanguageSpace, readLetGo, type LetGo } from './offlineSpace';
import type { NearbyFetchFile, NearbyFilesMaker, NearbyFilesPart } from './nearbyFiles';
import { noteSent, readSentLog, sameUploads, uploadsByPassage, type PassageUploads, type SentEntry } from './sentLog';
import { UnsentList } from './unsentFiles';
import { NO_WORK, sameWork, waitingWork, workWaitingKey, type WaitingWork } from './waitingWork';
import { diagCodeOf, SyncClient, type SyncClientOptions, type SyncResult } from './syncClient';
import { PLATFORM_TIMERS, schedulerTimers, workerTimers, type SessionTimers } from './sessionTimers';
import { SyncScheduler } from './syncScheduler';
import { DOWNLOAD_DEFAULTS, listPace, TransferWorker, UPLOAD_DEFAULTS, type TransferBudget } from './transferWorker';
import { NoRoomError, type EventStore, type SyncInspection, type Transport } from './types';

/** The files a language's recordings are kept in on this device: the phone's blob store, a fake in tests. */
export interface LocalFiles {
  /** Hashes of the files here now, as a copy that will not change. */
  snapshot(): ReadonlySet<string>;
  /**
   * The same hashes without a copy: the live set, to be read at once and never
   * kept or changed. Work lists, reclaim and the scope ask after every file
   * that lands; a copy of 61,000 entries each time was O(files squared).
   */
  presentView?(): ReadonlySet<string>;
  /** Changes whenever the set of files does: lets a copy be skipped when nothing changed. */
  readonly version?: number;
  /** Sizes of the files here, possibly the live map: read at once, never kept or changed. One may be missing for a moment after the app starts; `sizeOf` always has it. */
  sizes(): ReadonlyMap<string, number>;
  sizeOf(hash: string): number | undefined;
  /** The format a file was stored in, which can differ from the one asked for (WAV on a browser without MP4). */
  formatOf(hash: string): string | undefined;
  /**
   * Free space from these lists in order, using up each before the next, worked out once
   * (docs/nearby-sync-plan.md 5.6): level 1, files the server still has, largest first, then
   * level 2, teammates' files in the order core gives. The cap on the store frees from the
   * first list only, and leaves `uncapped` (teammates' files) out of the total. Answers the
   * hashes it freed, where the store can say.
   */
  reclaim(lists: readonly (readonly { hash: string; format: string }[])[], limits: { minFreeBytes: number; maxTotalBytes: number; uncapped?: ReadonlySet<string> }): unknown;
  /** Would `reclaim` free anything now? Asked first, so a phone with room to spare works out no list. Left out: always ask. */
  short?(limits: { minFreeBytes: number; maxTotalBytes: number }): boolean;
  /** Free space on the device now, all of it; null where it cannot say (a browser). A download that cannot fit is not fetched. Left out: never asked. */
  freeBytes?(): number | null;
  /** Delete these files. Only `LanguageSpace.remove` asks, for a person who removes offline content; left out where nothing can be removed. */
  remove?(refs: readonly BlobRef[]): unknown;
  onChange(listener: () => void): () => void;
}

/** What a screen shows about a language's sync, beyond its state. */
export interface LanguageStatus {
  /** Fold revision, bumped on every local or pulled change. */
  revision: number;
  /** Events not yet accepted by the server. */
  pending: number;
  /** Events the server refused. */
  refusedEvents: number;
  /** The last sync's outcome, for the sync screen and diagnostics. */
  lastSync: string;
  /** Did the server answer? null until the first sync attempt. A refusal is an answer. */
  online: boolean | null;
  /** The server refuses this app version. */
  tooOld: boolean;
  /** The server refused this actor for this language, with its reason. */
  refused: string | null;
  /** Read up to date from the server at least once this session. */
  pulled: boolean;
  /** The realtime channel is up. */
  live: boolean;
  /** This person's own recordings waiting to go up: a teammate's, marked nearby, are not theirs to wait for (5.2). */
  pendingUp: number;
  pendingDown: number;
  /** Teammates' recordings here the server has not confirmed: "Holding N for teammates" (docs/nearby-sync-plan.md 5.8). */
  holding: number;
  /** Hashes of the files on this device now. */
  present: ReadonlySet<string>;
  /**
   * Units this person chose to keep offline, beyond their own work: one by
   * one, or a book's or a section's at once. Each takes its reference
   * material along (study guide, reference audio).
   */
  keptUnits: ReadonlySet<string>;
  /**
   * The passages kept offline and how much of each one's audio is here,
   * the whole scope at a glance, and the passages this person keeps by
   * default (asked of them or worked in); worked out after changes, so a
   * screen reads them without waiting. Null and empty until first counted.
   */
  keptOffline: ReadonlyMap<string, UnitOffline> | null;
  offlineSummary: OfflineSummary | null;
  scope: ReadonlySet<string>;
  /**
   * Each passage's line: what lists of passages read (Map, Progress, My
   * Work), so none of them needs every passage's record in memory
   * (decisions.md 143). A new object whenever any line changed.
   */
  lines: PassageLines;
  /**
   * Passages filled in of those the server has rows for, while a first
   * download fills them in (decisions.md 147): the Map's and Settings'
   * "Downloading this language". Null when every passage is here.
   */
  fill: { filled: number; total: number } | null;
  /**
   * Recordings waiting to upload, by passage, with how many there were since
   * the passage's queue was last empty: "7 of 9 uploaded" (decisions.md 166).
   */
  uploads: ReadonlyMap<string, PassageUploads>;
  /** What this device sent of the language, newest first: the Sync screen's "Uploaded" (sentLog.ts). */
  sent: readonly SentEntry[];
  /**
   * Passages with a file going up or coming down at this moment: a screen
   * says "Uploading" or shows a download moving only while one is
   * (decisions.md 166), never because work is merely waiting.
   */
  uploading: ReadonlySet<string>;
  downloading: ReadonlySet<string>;
  /**
   * What waits to upload as people count their work: passages, a teammate's passages held here,
   * and things done about no passage (waitingWork.ts). The sync icon, the upload bar and Sync's
   * Uploads fold count these, not events and files.
   */
  work: WaitingWork;
}

export interface LanguageSessionOptions {
  orgId: string;
  languageId: string;
  actorId: string;
  deviceId: string;
  store: EventStore;
  transport: Transport;
  files: LocalFiles;
  /** Send one recording to the server, and fetch one; each rejects when it could not. */
  upload: (ref: BlobRef) => Promise<void>;
  download: (ref: BlobRef) => Promise<void>;
  /**
   * And a teammate's, over a nearby link: where it lands and how it is kept (docs/nearby-sync-plan.md
   * 5.6). Only with `nearbyFiles`, which only the Android app passes.
   */
  fetchFile?: NearbyFetchFile;
  /** The language's nearby files (`nearbyFiles(platform)` from `@langquest-next/sync/nearby`): marks, the third worker, level 2 and shedding. */
  nearbyFiles?: NearbyFilesMaker;
  /** "Hold teammates' recordings" (Carl's answer 14); null while not known, which sheds nothing. */
  holdChoice?: () => HoldChoice | null;
  /**
   * May this person write files in this language (core `mayWriteFiles`)? Someone who only views can
   * hold teammates' files, which the server would refuse them forever, so those stay off the upload
   * list. Their own files stay on it whatever this says (5.4's trap table).
   */
  mayUpload?: () => boolean;
  /** One budget per device, shared by every language's workers. */
  budget?: TransferBudget;
  /** Keep this much free for recording, and cap the cache. */
  limits: { minFreeBytes: number; maxTotalBytes: number };
  /** Recording and local saves come first: transfers and checkpoints wait while this is true. */
  isDeferred?: () => boolean;
  /** Passed to the SyncClient. `nearby` only from the Android app (`nearbyClient`, docs/nearby-sync-plan.md 5.12). */
  client?: Pick<SyncClientOptions, 'newId' | 'yieldBetweenPages' | 'diag' | 'clock' | 'now' | 'nearby' | 'requestLimitMs' | 'heardAt' | 'materializer' | 'checkpointEvery'>;
  /**
   * The clock and timers the session, its scheduler and its workers wait on: the platform's when
   * absent. The fleet gives simulated ones (docs/fleet-simulation.md).
   */
  timers?: SessionTimers;
  /** Wraps every `client.sync()`, for a test-state probe. */
  aroundSync?: (run: () => Promise<SyncResult>) => Promise<SyncResult>;
  /** Wraps every list of files a worker works out to move: the fleet counts them and their CPU. */
  aroundWork?: (which: 'upload' | 'download', run: () => Promise<BlobRef[]>) => Promise<BlobRef[]>;
  /** Wraps every count of what is kept offline (the marks and Settings' summary): the fleet counts them and their CPU. */
  aroundCount?: (run: () => Promise<void>) => Promise<void>;
  /**
   * A moment to send diagnostics: a sync the server answered left nothing
   * of this person's to send, and every upload waiting has been tried at
   * least once; or the server refused this person or this build, which
   * syncing again will not change. Never offline, never with more to pull.
   */
  onSettled?: (o: { blobsWanted: number }) => void;
  /**
   * The server answered a sync, at `at` (the client's `now`). Every time,
   * though nothing else changed: how recently it answered is what says the
   * device is still online (decisions.md 166), and a status change per sync
   * would redraw every screen.
   */
  onAnswered?: (at: number) => void;
  /** Poll interval and backoff for the scheduler; its defaults otherwise. */
  scheduler?: { pollMs?: number };
  /**
   * Keep the language's recordings and file verdicts on disk, holding in
   * memory only the passages `loadUnits` asks for (decisions.md 143).
   */
  keepOnDisk?: boolean;
  /** A name for this launch, in development only (`SyncClientOptions.build`). */
  build?: string;
}

/** How long after a change the offline counts are worked out again: one count for a burst of changes. */
const OFFLINE_RECOUNT_MS = 750;
/** Passages read from disk at once for the Inbox: a bounded slice of the language in memory. */
const INBOX_PASSAGES_PER_READ = 25;
/** How long file arrivals are gathered before screens are told, and between storage reclaims. */
export const FILE_NEWS_MS = 500;

/**
 * Keep passages offline for a language not open yet, merged with what it keeps; read when it opens
 * (docs/decisions/2026-11-25-text-goes-whole-and-recordings-go-by-want.md). A newcomer let in
 * offline keeps the passages the inviter chose before the join's steps after the copy open the
 * language, so their recordings are wanted on that link.
 */
export async function keepOfflineUnopened(store: Pick<EventStore, 'meta' | 'setMeta'>, orgId: string, languageId: string, unitIds: readonly string[]): Promise<void> {
  if (unitIds.length === 0) return;
  const kept = new Set<string>(JSON.parse((await store.meta(keepKey(orgId, languageId))) || '[]') as string[]);
  const before = kept.size;
  for (const unitId of unitIds) kept.add(unitId);
  if (kept.size !== before) await store.setMeta(keepKey(orgId, languageId), JSON.stringify([...kept]));
}
/**
 * Where a book's button kept its passages, for their recordings alone, until
 * every kept passage took its reference material along
 * (docs/decisions/2026-11-20-a-book-has-its-own-download-button.md, amended
 * 2026-11-23). Read once when a language opens and folded into `keepKey`'s.
 */
const keepRecordingsKey = (orgId: string, languageId: string) => `keep-recordings:${orgId}/${languageId}`;
const sentKey = (orgId: string, languageId: string) => `sent:${orgId}/${languageId}`;
/** Recordings of a language still to upload, as its session last counted them: what other languages' screens say is waiting there. */
export const FILES_WAITING = 'files-waiting:';
export const filesWaitingKey = (orgId: string, languageId: string) => `${FILES_WAITING}${orgId}/${languageId}`;
/** How long what went up gathers before the log is written to the store. */
const SENT_SAVE_MS = 1000;
/** How long after a passage's last file it is said to have stopped moving. */
const MOVING_STOPPED_MS = 300;

/**
 * One language's stream on this device, kept and moved (decisions.md 37,
 * 104): its SyncClient, the upload and download workers for its
 * recordings, the scheduler that decides when to sync, the realtime
 * watch, storage reclaim, and which units are kept offline. Platform
 * pieces (the store, transport, files and transfers) are passed in.
 *
 * `open` loads the log; `start` begins syncing and transferring; `close`
 * stops everything. A screen subscribes and reads `state` and `status`.
 */
export class LanguageSession {
  private readonly listeners = new Set<() => void>();
  private readonly up: TransferWorker;
  private readonly down: TransferWorker;
  private readonly scheduler: SyncScheduler;
  private readonly stops: (() => void)[] = [];
  private pulling = false;
  private current: LanguageStatus;
  private closed = false;
  /** The room this language takes, passage by passage, and removing it by hand (offlineSpace.ts). */
  readonly space: LanguageSpace;
  /** Which files to send, fetch or free, from memory and, for a language kept on disk, the phone's table. */
  private readonly plan: LanguageFiles;
  private recountAt: unknown;
  /** The upload worker's last work list: what `probe` reports for a language kept on disk. */
  private lastUnsent: BlobRef[] = [];
  /** All the server lacks, teammates' files this person may not upload included: what a backup holds. */
  private lacked: BlobRef[] = [];
  /** Files sent this session that the server has not confirmed yet: uploaded, though still on the upload list. */
  private readonly sentFiles = new Set<string>();
  /** Each passage's most recordings waiting since its queue was last empty. */
  private readonly upPeaks = new Map<string, number>();
  private sentSaveTimer: unknown = null;
  /** Trailing timers: the file set shown to screens, and reclaim after file changes. */
  private presentTimer: unknown = null;
  private reclaimTimer: unknown = null;
  private lastReclaim = -Infinity;
  /** The file set last published, to skip a copy when nothing changed since. */
  private publishedVersion: number | undefined;
  /** Teammates' files from nearby phones: Android only, null everywhere else. */
  private readonly near: NearbyFilesPart | null;
  /** The clock and timers it waits on (`LanguageSessionOptions.timers`). */
  private readonly t: SessionTimers;

  static async open(o: LanguageSessionOptions): Promise<LanguageSession> {
    // The person's offline scope fills in first, after what a screen asks for (decisions.md 61, 147).
    let session: LanguageSession | null = null;
    const client = new SyncClient({
      fillFirst: () => session?.fillFirst() ?? [],
      ...o.client,
      orgId: o.orgId,
      streamId: o.languageId,
      actorId: o.actorId,
      deviceId: o.deviceId,
      store: o.store,
      transport: o.transport,
      ...(o.isDeferred ? { deferCheckpoint: o.isDeferred } : {}),
      ...(o.keepOnDisk ? { keepOnDisk: true } : {}),
      ...(o.build ? { build: o.build } : {}),
      onSent: (events) => session?.changesSent(events)
    });
    await client.trackOpen();
    await client.load('open');
    const light = JSON.parse((await o.store.meta(keepRecordingsKey(o.orgId, o.languageId))) || '[]') as string[];
    const kept = new Set<string>([...JSON.parse((await o.store.meta(keepKey(o.orgId, o.languageId))) || '[]') as string[], ...light]);
    if (light.length) {
      // The old list joins the one list before it is emptied, so an app stopped between the two writes still keeps them.
      await o.store.setMeta(keepKey(o.orgId, o.languageId), JSON.stringify([...kept]));
      await o.store.setMeta(keepRecordingsKey(o.orgId, o.languageId), '[]');
    }
    const sent = readSentLog(await o.store.meta(sentKey(o.orgId, o.languageId)));
    session = new LanguageSession(o, client, kept, sent, await readLetGo(o.store, o.orgId, o.languageId));
    await session.near?.load();
    return session;
  }

  /** What fills in first: the passages this person keeps offline, by default and by choice, and those whose record concerns them. */
  private fillFirst(): string[] {
    const lines = this.client.passageLines();
    return [...this.current.scope, ...this.current.keptUnits, ...concerning(lines, this.o.actorId)];
  }

  private constructor(
    private readonly o: LanguageSessionOptions, readonly client: SyncClient, kept: ReadonlySet<string>, sent: readonly SentEntry[], letGo: LetGo
  ) {
    this.t = o.timers ?? PLATFORM_TIMERS;
    this.unsentList = new UnsentList(o.store, o.orgId, o.languageId);
    this.current = {
      revision: client.publishedRevision, pending: 0, refusedEvents: 0, lastSync: 'never',
      online: null, tooOld: false, refused: null, pulled: false, live: false,
      pendingUp: 0, pendingDown: 0, holding: 0, present: o.files.snapshot(), keptUnits: kept,
      keptOffline: null, offlineSummary: null, scope: new Set(), lines: client.passageLines(), fill: client.fillProgress(),
      uploads: new Map(), sent, uploading: new Set(), downloading: new Set(), work: NO_WORK
    };
    this.publishedVersion = o.files.version;
    const files = o.files;
    const plan = new LanguageFiles(client, o.store, o.orgId, o.languageId);
    this.plan = plan;
    plan.letGo = letGo;
    this.space = new LanguageSpace({
      client, plan, store: o.store, orgId: o.orgId, languageId: o.languageId, actorId: o.actorId, files,
      kept: () => this.current.keptUnits,
      changed: (keptUnits) => { this.set({ keptUnits }); this.down.relist(); this.recount(); }
    });
    // Everything nearby lives behind the nearby entry, so the web carries none of it.
    this.near = o.nearbyFiles?.({
      o, client, plan,
      scope: () => this.scope(),
      level1: async () => this.level1(await this.scope()),
      closed: () => this.closed,
      holding: (holding) => this.set({ holding }),
      nudge: () => this.up.nudge()
    }) ?? null;
    const around = (which: 'upload' | 'download', run: () => Promise<BlobRef[]>) => (o.aroundWork ? o.aroundWork(which, run) : run());
    const common = {
      isOnline: () => this.current.online !== false,
      isPulling: () => this.pulling,
      ...workerTimers(this.t),
      ...(o.isDeferred ? { isDeferred: o.isDeferred } : {}),
      ...(o.budget ? { budget: o.budget } : {}),
      // Each list reads every file here, so a pile of thousands is not listed again after each file.
      relistMs: () => this.pace(),
      // Upload size from disk; download size from the server's confirmation.
      sizeOf: (ref: BlobRef) => files.sizeOf(ref.hash) ?? plan.sizeOf(ref.hash)
    };
    this.up = new TransferWorker({
      ...UPLOAD_DEFAULTS,
      ...common,
      refused: (error) => (error as { refused?: unknown } | null)?.refused === true,
      // Size from the confirmation versus the file here: a mismatch reopens the upload.
      work: () => around('upload', async () => {
        const { whole } = this;
        const all = await plan.upload(this.here(), files.sizes());
        this.lackedAll = whole;
        const list = this.near ? this.near.uploadable(all) : all;
        this.lastUnsent = list;
        this.lacked = all;
        this.countUploads();
        return list;
      }),
      transfer: async (ref) => {
        await this.moving('uploading', ref, () => o.upload(ref));
        this.sentFiles.add(ref.hash);
        this.noteSent({ unitId: ref.unitId || null, files: 1 });
        this.countUploadsSoon();
      },
      onChange: (n) => {
        // The sign-out check and a hand-over wait only for this person's own (5.2).
        this.set({ pendingUp: this.near ? this.near.own(n, this.lastUnsent) : n });
      }
    });
    this.down = new TransferWorker({
      ...DOWNLOAD_DEFAULTS,
      ...common,
      // Rule 10: by scope, never the whole language. Scope is the actor's
      // own units plus what they explicitly chose to keep offline.
      work: () => around('download', async () => plan.download(this.here(), await this.scope(), this.current.keptUnits, this.roomForFinished())),
      transfer: (ref) => {
        // A file that cannot fit is not fetched: on a phone its bytes came before the write failed, at every
        // retry. It waits on the backoff ladder like any failure, and is counted for field diagnostics.
        const free = files.freeBytes?.() ?? null;
        const size = plan.sizeOf(ref.hash);
        if (free !== null && size !== undefined && size > free) {
          o.client?.diag?.expected('download', 'NoRoomError', undefined, { orgId: o.orgId, streamId: o.languageId });
          return Promise.reject(new NoRoomError(`no room for ${ref.hash}: ${size} bytes, ${free} free`));
        }
        return this.moving('downloading', ref, () => o.download(ref));
      },
      onChange: (n) => this.set({ pendingDown: n })
    });
    // Sync on a poke from the server, after a local append, and on a
    // fallback poll that backs off while offline.
    this.scheduler = new SyncScheduler({
      ...schedulerTimers(this.t),
      ...o.scheduler,
      run: async () => { const { more } = await this.sync(); return { offline: this.current.online === false, more }; }
    });
  }

  /** Begin syncing, transferring and reclaiming. */
  start(): void {
    const { client, o } = this;
    const files = o.files;
    // The client publishes after every fold change and every commit; the
    // screen follows the fold's revision, not the call sites. Nothing on
    // screen shows that a write is still on its way to disk, so that news
    // changes nothing here: it redrew the whole app twice per commit.
    this.stops.push(client.subscribe((s) => { this.set({ revision: s.revision, lines: s.lines ?? languageLines(s.state), fill: s.fill ?? null }); this.recount(); }));
    this.up.start();
    this.down.start();
    this.near?.start();
    this.stops.push(files.onChange(() => {
      this.up.nudge();
      this.down.nudge();
    }));
    // Storage pressure must never reach the recorder: after any change to
    // what is on disk, give back out-of-scope files the server still has.
    void this.reclaim();
    this.stops.push(files.onChange(() => this.reclaimSoon()));
    // What is on this device, for the offline marks on passages and in Settings.
    // Told once per window however many files landed in it: a copy per file
    // (and a redraw per copy) made a full download quadratic. What is kept is counted again once it is told.
    this.stops.push(files.onChange(() => this.presentSoon()));
    const unwatch = o.transport.watch?.(o.orgId, o.languageId, {
      onPoke: () => this.scheduler.nudge(),
      onStatus: (connected) => { this.set({ live: connected }); this.scheduler.connection(connected); }
    });
    if (unwatch) this.stops.push(unwatch);
    void this.counts();
    this.recount();
    this.scheduler.start();
  }

  close(): void {
    if (this.closed) return;
    // What went up since the last count, so the lists kept for a closed language do not say it still waits.
    // And what failed to save: closed, nothing counts again until this language is next open.
    if (this.uploadsTimer || this.waitingUnsaved) { this.t.clearTimeout(this.uploadsTimer); this.uploadsTimer = null; this.countUploads(); }
    if (this.workCountTimer || this.workUnsaved) { this.t.clearTimeout(this.workCountTimer); this.workCountTimer = null; this.countWork(); }
    this.closed = true;
    if (this.workTimer) { this.t.clearTimeout(this.workTimer); this.workTimer = null; }
    if (this.recountAt) this.t.clearTimeout(this.recountAt);
    for (const stop of this.stops.splice(0)) stop();
    this.up.stop();
    this.down.stop();
    this.near?.stop();
    this.scheduler.stop();
    if (this.presentTimer) this.t.clearTimeout(this.presentTimer);
    if (this.reclaimTimer) this.t.clearTimeout(this.reclaimTimer);
    if (this.sentSaveTimer) { this.t.clearTimeout(this.sentSaveTimer); this.sentSaveTimer = null; void this.saveSent(); }
    this.presentTimer = this.reclaimTimer = null;
    this.listeners.clear();
  }

  /** The live fold. It mutates in place: copy it before handing it to anything that compares by identity. */
  get state(): LanguageState {
    return this.client.getState();
  }

  get status(): LanguageStatus {
    return this.current;
  }

  /** Be told after any change to `state` or `status`. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  /** One bounded sync slice. Resolves to whether work remains. */
  async sync(): Promise<{ more: boolean }> {
    const { client, o } = this;
    let changed = true;
    let more = false;
    try {
      this.pulling = true;
      const r = await (o.aroundSync ? o.aroundSync(() => client.sync()) : client.sync());
      this.pulling = false;
      more = r.more;
      changed = r.pushed > 0 || r.pulled > 0 || r.rejected > 0;
      let { filling } = r;
      // Up to date with passages still to fill in: a slice of the fill, outside the pull, so audio moves meanwhile (decisions.md 147).
      if (r.filling && !r.offline && !r.more && r.refused === null) {
        const f = await client.fillSome();
        filling = f.filling;
        more = f.filling && !f.offline;
        if (f.filled > 0) changed = true;
      }
      this.whole = !r.offline && r.refused === null && !r.more && !filling && !(await client.holdsCopy());
      const wasOnline = this.current.online;
      // Online is exactly "the server answered". A refusal is an answer, so a
      // device whose membership is missing is online and says so; it must not
      // be shown, or treated, as offline.
      this.set({
        tooOld: r.tooOld,
        refused: r.refused,
        online: !r.offline,
        ...(!r.offline && !r.refused && !r.more ? { pulled: true } : {}),
        lastSync: r.offline
          ? 'offline'
          : r.refused
            ? `refused: ${r.refused}`
            : r.pushed === 0 && r.pulled === 0 && r.rejected === 0
              ? 'up to date'
              : `pushed ${r.pushed}, pulled ${r.pulled}, rejected ${r.rejected}`
      });
      if (!r.offline) o.onAnswered?.(o.client?.now?.() ?? this.t.now());
      // Confirmations may have come: a backup the server holds goes now, and with the row off, what need not be kept.
      if (!r.offline) await this.near?.afterSync();
      // Diagnostics go after this device's own work has had its turn: the
      // outbox empty and every waiting upload tried. An upload that fails
      // every time (they retry forever) must not hold them back for good: it
      // is what support most needs to hear about. A refusal or a build the
      // server no longer takes is an answer that syncing will not change.
      // Asked of the worker, not `pendingUp`: a sync right after recording
      // runs before the worker's first pass has counted the new file.
      if (!r.offline && !r.more && o.onSettled) {
        const settled = () => o.onSettled?.({ blobsWanted: this.current.pendingDown });
        if (r.refused !== null || r.tooOld) settled();
        else {
          void this.up.hasUntried()
            .then(async (untried) => { if (!untried && (await client.pendingCount()) === 0) settled(); })
            .catch(() => {});
        }
      }
      // New confirmations may have arrived: re-derive. Reconnect retries now,
      // which clears waits. A finished sync while not deferred runs the
      // waiting upload pass now: nudge()'s debounce, restarted by every
      // following sync, held a just-recorded file until the minute tick.
      // Failure backoff stays put; only trigger() clears it. Back in reach,
      // downloads that failed while the server was away go now too, not at
      // the end of a wait of up to ten minutes (docs/blobs.md rule 4).
      const back = !r.offline && wasOnline === false;
      if (back) this.up.trigger();
      else if (!r.offline && !o.isDeferred?.()) this.up.nudge(0);
      else this.up.nudge();
      if (back) this.down.trigger();
      else this.down.nudge();
    } catch (err) {
      // Not a transport failure: those come back as `offline` above. Whether
      // the server is reachable is unknown, so the flag stays where it was.
      this.pulling = false;
      this.set({ lastSync: `error: ${(err as Error).message}` });
    }
    if (changed) await this.counts();
    return { more };
  }

  /** Back on screen or back online: sync now rather than at the end of a backoff. */
  wake(): void {
    this.scheduler.wake();
  }

  /** Someone's membership or a role changed: work refused for want of one may pass now. */
  async membershipChanged(): Promise<void> {
    const n = await this.client.retryRejected(['NOT_MEMBER', 'NOT_ALLOWED'], 'membership');
    if (n > 0) this.scheduler.nudge();
  }

  async append<T extends EventType>(type: T, payload: EventPayloads[T], parentEventId?: string): Promise<void> {
    const formats = this.formatsFor([{ type, payload }]);
    if (formats.length) await this.client.appendMany(formats);
    await this.client.append(type, payload, parentEventId);
    await this.space.workedOn([{ type, payload }]);
    await this.written();
  }

  /** Many events, one store transaction. Answers the events written. */
  async appendMany<T extends EventType>(items: { type: T; payload: EventPayloads[T] }[]): Promise<AnyEvent[]> {
    if (items.length === 0) return [];
    const events = await this.client.appendMany<EventType>([...this.formatsFor(items), ...items]);
    await this.space.workedOn(items);
    await this.written();
    return events;
  }

  /** A command's events (core `commands()`), one store transaction, with the command's stable ids. Answers the events written. */
  async run(specs: EventSpec[]): Promise<AnyEvent[]> {
    if (specs.length === 0) return [];
    const events = await this.client.appendMany<EventType>([...this.formatsFor(specs), ...specs]);
    await this.space.workedOn(specs);
    await this.written();
    return events;
  }

  /**
   * Keep a passage offline, or stop keeping it. A book's or a section's
   * passages go as one list (docs/decisions/2026-11-20-a-book-has-its-own-download-button.md):
   * one write, one download pass and one recount, however many they are.
   * Each kept passage takes its reference material along, however it was
   * kept (amended 2026-11-23).
   */
  async keepOffline(unitIds: string | readonly string[], keep: boolean): Promise<void> {
    const kept = new Set(this.current.keptUnits);
    const units = typeof unitIds === 'string' ? [unitIds] : unitIds;
    // Kept by choice again, one removed from this phone by hand is no longer let go.
    if (keep) await this.space.wanted(units);
    let changed = false;
    for (const unitId of units) {
      if (keep ? kept.has(unitId) : !kept.has(unitId)) continue;
      if (keep) kept.add(unitId);
      else kept.delete(unitId);
      changed = true;
    }
    // Nothing to write: a second tap on a book already kept, or one let go.
    if (!changed) return;
    this.set({ keptUnits: kept });
    const { store, orgId, languageId } = this.o;
    await store.setMeta(keepKey(orgId, languageId), JSON.stringify([...kept]));
    // Asked for by a person: listed now, however many files are here.
    this.down.relist();
    this.recount();
  }

  /**
   * What keeping these passages would bring down: the files of theirs the
   * server has and this device does not, each counted once however many of
   * the passages play it. Said before a whole book is kept, so the size is
   * known before the tap. `freeable`: the bytes this device would free for
   * them by itself when space ran short (level 1: files here that the server
   * has and no kept passage would need, these passages kept too, and the
   * person's own finished passages), so a book
   * is not refused for want of room the device would make. Nothing is kept
   * by asking.
   */
  async offlineCost(unitIds: readonly string[]): Promise<{ files: number; bytes: number; freeable: number; here: number }> {
    const present = this.here();
    const cost = await this.plan.cost(unitIds, present);
    const scope = new Set(await this.scope());
    for (const unitId of unitIds) scope.add(unitId);
    const sizes = this.o.files.sizes();
    const chosen = new Set([...this.current.keptUnits, ...unitIds]);
    const free = [...await this.plan.evictable(present, scope, sizes), ...await this.plan.clearable(present, scope, chosen, sizes)];
    return { ...cost, freeable: free.reduce((bytes, ref) => bytes + (sizes.get(ref.hash) ?? 0), 0) };
  }

  /** Each of these passages' audio files on this device, by hash: what the Sync screen's list of kept passages adds the sizes of. */
  filesHere(unitIds: readonly string[]): Promise<Map<string, string[]>> {
    return this.plan.filesHere(unitIds, this.here());
  }

  /**
   * Hold these passages' recordings in memory: the one a screen shows and
   * those next to it (decisions.md 143). Others stay on the phone's disk.
   */
  async loadUnits(unitIds: readonly string[]): Promise<void> {
    await this.client.loadUnits(unitIds);
  }

  /** Is this passage's whole record in memory, so a screen may read it from `state`? */
  isLoaded(unitId: string): boolean {
    return this.client.isLoaded(unitId);
  }

  /** Are all this passage's rows on this device, or still on the server while the language fills in (decisions.md 147)? */
  isFilled(unitId: string): boolean {
    return this.client.isFilled(unitId);
  }

  /**
   * The language with these passages' records read in from disk, for a
   * screen that lists a few passages beyond those in memory. The session's
   * own state is not changed.
   */
  withPassages(unitIds: readonly string[]): Promise<LanguageState> {
    return this.client.withPassages(unitIds);
  }

  /** The passage a take is in, from memory or disk; null when it is nowhere. */
  passageOfTake(takeId: string): Promise<string | null> {
    const kept = this.client.keptRecords();
    if (!kept) return Promise.resolve(this.client.getState().takes[takeId]?.unitId || null);
    return kept.passageOf(this.client.getState(), { take: takeId });
  }

  /** Passages whose versions tied in this key term (TERM-5): its uses are read from them. */
  async passagesLinkingTerm(termId: string): Promise<string[]> {
    const state = this.client.getState();
    const units = new Set<string>();
    for (const [takeId, byTerm] of Object.entries(state.keyTermLinks)) {
      if (!byTerm[termId]) continue;
      const u = await this.passageOfTake(takeId);
      if (u) units.add(u);
    }
    if (this.client.keptRecords()) {
      for (const r of await this.o.store.keptByRef(this.o.orgId, this.o.languageId, 'termLink', [termId])) units.add(r.unitId);
    }
    return [...units];
  }

  /** What each passage's Inbox entries were worked out from: its line then. */
  private inbox = { actorId: '', byUnit: new Map<string, { line: PassageLine; updates: Update[] }>() };

  /**
   * What happened that concerns this person (core `updatesFor`), newest
   * first. A language kept on disk reads only the passages whose line says
   * they concern the person, a slice at a time, and reads a passage again
   * only when its line changed.
   */
  async updatesFor(actorId: string): Promise<Update[]> {
    if (!this.client.keptRecords()) return updatesFor(this.client.getState(), actorId);
    if (this.inbox.actorId !== actorId) this.inbox = { actorId, byUnit: new Map() };
    const lines = this.client.passageLines();
    const units = concerning(lines, actorId);
    const known = this.inbox.byUnit;
    const need = units.filter((u) => known.get(u)?.line !== lines.get(u));
    for (let i = 0; i < need.length; i += INBOX_PASSAGES_PER_READ) {
      const slice = need.slice(i, i + INBOX_PASSAGES_PER_READ);
      const view = await this.client.withPassages(slice, RECORD_KINDS);
      const found = updatesFor(view, actorId);
      for (const u of slice) known.set(u, { line: lines.get(u), updates: found.filter((x) => x.unitId === u) });
    }
    const wanted = new Set(units);
    for (const u of [...known.keys()]) if (!wanted.has(u)) known.delete(u);
    return units.flatMap((u) => known.get(u)?.updates ?? [])
      .sort((a, b) => (a.hlc < b.hlc ? 1 : a.hlc > b.hlc ? -1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }

  /** Does the language hold this recording, in memory or on disk? (A recovered recording's check.) */
  hasRecording(id: string, unitId: string): Promise<boolean> {
    return this.plan.hasRecording(id, unitId);
  }

  /** What these files a phone lost were (decisions.md 92). A teammate's file is not this person's to record again. */
  lost(hashes: readonly string[]): Promise<LostFilesView> {
    return this.plan.lost(hashes, this.near?.marked());
  }

  /** For a nearby exchange in this language; null where there are no nearby files. */
  nearbyMoves(): ReturnType<NearbyFilesPart['moves']> | null {
    return this.near?.moves() ?? null;
  }

  /** After recording, and Sync now: clear upload backoff and start a pass now. */
  triggerUpload(): void {
    this.up.trigger();
  }

  /**
   * Sync now: clear download backoff and start a pass now. A file that failed
   * while the file server could not be reached (the events still syncing, so
   * nothing looked offline) otherwise waited out its backoff, up to ten
   * minutes, with its passage amber and "to receive" on the Sync screen
   * (Carl's simulator, 2026-11-23).
   */
  triggerDownload(): void {
    this.down.trigger();
  }

  /** This person's recordings here the server has not confirmed: what a hand-over must still send. A teammate's waits for the next session on the phone (5.2). */
  async unsent(): Promise<BlobRef[]> {
    const all = await this.plan.upload(this.o.files.snapshot(), this.o.files.sizes());
    return this.near ? this.near.mine(all) : all;
  }

  inspect(): Promise<SyncInspection> {
    return this.client.inspect();
  }

  /**
   * This language's part of the `device` diagnostics record: recordings
   * waiting to go up, how long the oldest has waited, and how long the
   * download waiting longest has, in minutes. A recording's age is from
   * when it was recorded (its event's clock) while its recording is in
   * memory, so it survives a restart; for a recording on disk
   * (decisions.md 143), or a file no recording names, from when this
   * session first saw it. A language kept on disk answers with the upload
   * worker's last list, since the list is worked out from the phone's table.
   */
  probe(): { uploadsWaiting: number; oldestUnsentMin?: number; wantedStuckMin?: number } {
    const unsent = this.client.keptRecords() ? this.lastUnsent : uploadWorkOf(filePlanOf(this.client.getState()), this.here(), this.o.files.sizes());
    const now = this.o.client?.now?.() ?? this.t.now();
    const minutes = (ms: number) => Math.max(0, Math.round(ms / 60_000));
    const out: { uploadsWaiting: number; oldestUnsentMin?: number; wantedStuckMin?: number } = { uploadsWaiting: unsent.length };
    if (unsent.length > 0) {
      const waiting = new Set(unsent.map((r) => r.hash));
      const recordedAt = new Map<string, number>();
      for (const rec of Object.values(this.client.getState().recordings)) {
        for (const card of rec.cards) if (waiting.has(card.hash)) recordedAt.set(card.hash, decodeHlc(rec.hlc).wallMs);
      }
      let oldest = now;
      for (const hash of waiting) oldest = Math.min(oldest, recordedAt.get(hash) ?? this.up.waitingSince(hash) ?? now);
      out.oldestUnsentMin = minutes(now - oldest);
    }
    const stuck = this.down.oldestWaitingMs();
    if (stuck !== null) out.wantedStuckMin = minutes(stuck);
    return out;
  }

  /** The files here, read at once and not kept: the live set where the store offers one, else a copy. */
  private here(): ReadonlySet<string> {
    return this.o.files.presentView?.() ?? this.o.files.snapshot();
  }

  /** The last scope given and what it was made of, so the file lists ask with the same Set while it holds (`forScope`). */
  private lastScope: { mine: ReadonlySet<string>; chosen: ReadonlySet<string>; scope: ReadonlySet<string> } | null = null;

  /** The passages kept offline: this person's own and asked-of, and the ones they chose; the same Set while none of them changes. */
  private async scope(): Promise<ReadonlySet<string>> {
    const mine = await this.plan.scope(this.o.actorId);
    const chosen = this.current.keptUnits;
    if (chosen.size === 0) return mine;
    const last = this.lastScope;
    if (last && last.mine === mine && last.chosen === chosen) return last.scope;
    const scope = new Set(mine);
    for (const u of chosen) scope.add(u);
    this.lastScope = { mine, chosen, scope };
    return scope;
  }

  private async reclaim(): Promise<void> {
    const files = this.o.files;
    this.lastReclaim = this.t.now();
    try {
      // With room to spare there is nothing to free, and the list costs a plan of every file here, twice a second while files come down.
      if (files.short?.(this.o.limits) === false) return;
      const level1 = await this.level1(await this.scope());
      // The plan was read from the phone's table; a session closed meanwhile frees nothing.
      if (this.closed) return;
      // With nearby files, level 2 follows (5.6): teammates' files, once level 1 cannot free enough, never for the cap.
      if (this.near) await this.near.reclaim(level1);
      else files.reclaim([level1], this.o.limits);
    } catch (err) {
      // Disk queries can fail on some devices; tried again at the next change, and counted, so one that always fails shows.
      const code = diagCodeOf(err);
      this.o.client?.diag?.expected('storage reclaim', err instanceof Error ? err.name : 'non-error', code, { orgId: this.o.orgId, streamId: this.o.languageId });
    }
  }

  /**
   * Level 1: files the server still has that no kept passage needs, largest first, so the fewest go. Where all of them
   * would leave too little free space, then the person's own finished passages, and no more of those than the space
   * asks for: the cap on the store frees from this list too, and never takes them on its own
   * (docs/decisions/2026-12-26-a-phone-short-of-room-clears-finished-passages.md).
   */
  private async level1(scope: ReadonlySet<string>): Promise<BlobRef[]> {
    const sizes = this.o.files.sizes();
    const list = [...await this.plan.evictable(this.here(), scope, sizes)].sort((a, b) => (sizes.get(b.hash) ?? 0) - (sizes.get(a.hash) ?? 0));
    const free = this.o.files.freeBytes?.() ?? null;
    if (free === null) return list;
    let short = this.o.limits.minFreeBytes - free;
    for (const ref of list) short -= sizes.get(ref.hash) ?? 0;
    if (short <= 0) return list;
    for (const ref of await this.plan.clearable(this.here(), scope, this.current.keptUnits, sizes)) {
      if (short <= 0) break;
      list.push(ref);
      short -= sizes.get(ref.hash) ?? 0;
    }
    return list;
  }

  /**
   * Bytes that finished passages' missing recordings may come to and still be fetched: what is free above twice what
   * recording keeps, so one cleared to make room does not come back only to be cleared again. No limit where the device
   * cannot say (a browser).
   */
  private roomForFinished(): number {
    const free = this.o.files.freeBytes?.() ?? null;
    return free === null ? Infinity : free - 2 * this.o.limits.minFreeBytes;
  }

  /**
   * The offline marks and Settings' summary, worked out after a burst of
   * changes rather than on every draw. One already coming sees this change
   * too, so changes that never pause for long (files coming down) are still
   * counted as they go; one under way is followed by another.
   */
  private recount(): void {
    if (this.closed || this.recountAt) return;
    if (this.counting) { this.countAgain = true; return; }
    this.recountAt = this.t.setTimeout(() => {
      this.recountAt = undefined;
      // A publish that changed nothing the count reads (a write reaching disk) has nothing to count: three in
      // four were such, each a pass over the whole language (docs/fleet-simulation.md, 2026-12-15).
      const from = this.countInputs();
      if (this.countedFrom?.every((x, i) => x === from[i])) return;
      this.counting = true;
      const count = () => this.countOffline();
      void (this.o.aroundCount ? this.o.aroundCount(count) : count()).then(() => { this.countedFrom = from; }).catch(() => { /* counted again after the next change */ }).finally(() => {
        this.counting = false;
        if (!this.countAgain) return;
        this.countAgain = false;
        this.recount();
      });
    }, Math.max(OFFLINE_RECOUNT_MS, this.pace()));
  }

  private counting = false;
  private countAgain = false;
  /** What the last offline count read, as `countInputs` gives it; null until one finished. */
  private countedFrom: readonly unknown[] | null = null;

  /**
   * Everything `countOffline` reads: the fold, by its revision (the reducer changes the state in
   * place, so each event it takes moves the revision, not the object) and by the object (a refold
   * replaces it); the files here and the passages kept; a language kept on disk's lines (worked out
   * after its fold); and how far its first download is. A write reaching disk changes none of them.
   */
  private countInputs(): readonly unknown[] {
    const fill = this.current.fill;
    return [
      this.client.publishedRevision, this.client.getState(), this.current.present, this.current.keptUnits, this.plan.letGo,
      this.client.keptRecords() ? this.client.passageLines() : null,
      fill ? `${fill.filled}/${fill.total}` : null
    ];
  }

  /** What did not change stays the same object, so only what shows a passage whose count moved is drawn again. */
  private async countOffline(): Promise<void> {
    // The window's published copy of the files here (`presentSoon`), not another copy per recount.
    const { mine, counted, summary } = await this.plan.offline(this.current.present, this.o.actorId, this.current.keptUnits, this.roomForFinished());
    // "On this device" is a passage's rows as well as its audio (decisions.md 147): one a first download has not reached is not ready.
    let waiting = 0;
    for (const [u, x] of counted) {
      if (!x.ready || this.client.isFilled(u)) continue;
      counted.set(u, { ...x, ready: false });
      waiting += 1;
    }
    const offlineSummary = waiting ? { ...summary, ready: Math.max(0, summary.ready - waiting) } : summary;
    const now = this.current;
    this.set({
      keptOffline: sameCounts(now.keptOffline, counted),
      offlineSummary: now.offlineSummary && sameFields(now.offlineSummary, offlineSummary) ? now.offlineSummary : offlineSummary,
      scope: sameMembers(now.scope, mine) ? now.scope : mine
    });
  }

  /**
   * After a file change: reclaim now if it has been a while, else once more
   * when the window ends. Storage pressure is still answered within
   * FILE_NEWS_MS, and a burst of arrivals costs one pass, not one per file.
   */
  private reclaimSoon(): void {
    if (this.closed || this.reclaimTimer) return;
    const wait = this.lastReclaim + Math.max(FILE_NEWS_MS, this.pace()) - this.t.now();
    if (wait <= 0) { void this.reclaim(); return; }
    this.reclaimTimer = this.t.setTimeout(() => { this.reclaimTimer = null; if (!this.closed) void this.reclaim(); }, wait);
  }

  /** Tell screens which files are here, once per window. */
  private presentSoon(): void {
    if (this.closed || this.presentTimer) return;
    this.presentTimer = this.t.setTimeout(() => {
      this.presentTimer = null;
      const version = this.o.files.version;
      if (version !== undefined && version === this.publishedVersion) return;
      this.publishedVersion = version;
      this.set({ present: this.o.files.snapshot() });
      this.recount();
    }, FILE_NEWS_MS);
  }

  /**
   * A voice note this device stored as WAV (a browser without MP4) goes
   * with an event saying so, ahead of the event that names it (decisions.md 77).
   */
  private formatsFor(items: readonly { type: EventType; payload: unknown }[]) {
    return audioFormatsFor(this.client.getState(), items, (hash) => this.o.files.formatOf(hash));
  }

  private async written(): Promise<void> {
    await this.counts();
    this.scheduler.nudge();
  }

  /** Read the revision and counts again, after a write made outside the session (a recovered recording). */
  async refresh(): Promise<void> {
    await this.counts();
  }

  /** A restore wrote changes, files and the list of what waits, all outside the session: fold them in, count, and send. */
  async restored(): Promise<void> {
    this.filesWaitingSaved = -1;
    this.unsentList.forget();
    await this.client.load();
    await this.written();
    this.up.trigger();
  }

  /** The counts are queries; they must not hold a state update. */
  private async counts(): Promise<void> {
    this.set({ revision: this.client.publishedRevision });
    void this.client.pendingCount().then((pending) => this.set({ pending })).catch(() => {});
    void this.client.refusedCount().then((refusedEvents) => this.set({ refusedEvents })).catch(() => {});
    this.readWaiting();
  }

  /**
   * This person's waiting events read and counted again, once per pace: each sync of a long outbox
   * sends a few hundred of them, and reading all that wait after each cost the square of the outbox.
   */
  private readWaiting(): void {
    if (this.closed || this.workTimer) return;
    const wait = this.workReadAt + listPace(this.waitingEvents.length) - this.t.now();
    if (wait > 0) {
      this.workTimer = this.t.setTimeout(() => { this.workTimer = null; this.readWaiting(); }, wait);
      return;
    }
    this.workReadAt = this.t.now();
    void this.client.ownPending().then((events) => { this.waitingEvents = events; this.countWorkSoon(); }).catch(() => {});
  }
  private workTimer: unknown = null;
  private workReadAt = -Infinity;

  /** The least time between two works that read every file here (`listPace`). */
  private pace(): number {
    return listPace(this.here().size);
  }

  /** This person's events not yet accepted, as last read: what their waiting work is made of. */
  private waitingEvents: readonly AnyEvent[] = [];

  /**
   * Count the waiting work: at once for a small pile. One recording changes the events and the files
   * that wait one after the other, so a big pile is counted once for both.
   */
  private countWorkSoon(): void {
    if (this.closed) return;
    if (listPace(this.waitingEvents.length + this.lastUnsent.length) === 0) { this.countWork(); return; }
    this.workCountTimer ??= this.t.setTimeout(() => { this.workCountTimer = null; this.countWork(); }, OFFLINE_RECOUNT_MS);
  }
  private workCountTimer: unknown = null;

  /** The waiting work again, from the events last read and the files on the upload list (waitingWork.ts). */
  private countWork(): void {
    if (this.closed) return;
    const listed = this.lastUnsent.filter((r) => !this.sentFiles.has(r.hash));
    const mine = new Set((this.near ? this.near.mine(listed) : listed).map((r) => r.hash));
    const work = waitingWork(this.client.getState(), this.waitingEvents, listed.map((r) => ({ unitId: r.unitId, mine: mine.has(r.hash) })));
    const same = sameWork(work, this.current.work);
    if (same && !this.workUnsaved) return;
    if (!same) this.set({ work });
    // Kept for the organization's other languages' screens, as the files waiting are. One that fails is owed to the next count.
    this.workUnsaved = false;
    void this.o.store.setMeta(workWaitingKey(this.o.orgId, this.o.languageId), JSON.stringify(work)).catch(() => { this.workUnsaved = true; });
  }
  private workUnsaved = false;

  /** Files in flight by passage, so "Uploading" and a moving download are said only while one moves. */
  private readonly inFlight = { uploading: new Map<string, number>(), downloading: new Map<string, number>() };

  private async moving(way: 'uploading' | 'downloading', ref: BlobRef, transfer: () => Promise<void>): Promise<void> {
    const counts = this.inFlight[way];
    const unit = ref.unitId || '';
    counts.set(unit, (counts.get(unit) ?? 0) + 1);
    this.tellMoving(way);
    try {
      await transfer();
    } finally {
      const left = (counts.get(unit) ?? 1) - 1;
      if (left > 0) counts.set(unit, left);
      else counts.delete(unit);
      // A passage's next file is usually right behind: it has stopped only once none came.
      if (left <= 0) this.t.setTimeout(() => this.tellMoving(way), MOVING_STOPPED_MS);
    }
  }

  /** Say which passages have a file moving, only when that changed: each telling redraws what shows transfers. */
  private tellMoving(way: 'uploading' | 'downloading'): void {
    const now = new Set(this.inFlight[way].keys());
    const told = this.current[way];
    if (now.size === told.size && [...now].every((unit) => told.has(unit))) return;
    this.set({ [way]: now } as Partial<LanguageStatus>);
  }

  /** After a file went up: count at once for a small pile, else once per pace however many go in it. */
  private countUploadsSoon(): void {
    if (this.uploadsTimer) return;
    const wait = this.uploadsCountedAt + listPace(this.lastUnsent.length) - this.t.now();
    if (wait <= 0) { this.countUploads(); return; }
    this.uploadsTimer = this.t.setTimeout(() => { this.uploadsTimer = null; if (!this.closed) this.countUploads(); }, wait);
  }
  private uploadsTimer: unknown = null;
  private uploadsCountedAt = -Infinity;

  /** Recordings waiting by passage, from the last upload list less what went up since (decisions.md 166). */
  private countUploads(): void {
    this.uploadsCountedAt = this.t.now();
    const listed = new Set(this.lastUnsent.map((r) => r.hash));
    // Confirmed: off the list, so no longer counted as sent and waiting for the server.
    for (const h of [...this.sentFiles]) if (!listed.has(h)) this.sentFiles.delete(h);
    const uploads = uploadsByPassage(this.lastUnsent, this.sentFiles, this.upPeaks);
    for (const unitId of [...this.upPeaks.keys()]) if (!uploads.has(unitId)) this.upPeaks.delete(unitId);
    for (const [unitId, u] of uploads) this.upPeaks.set(unitId, u.of);
    if (!sameUploads(uploads, this.current.uploads)) this.set({ uploads });
    this.countWorkSoon();
    let files = 0;
    for (const u of uploads.values()) files += u.waiting;
    // One at a time, each from what the one before left.
    this.saving = this.saving.then(() => this.saveWaiting(files)).then(() => { this.waitingUnsaved = false; }, () => { this.waitingUnsaved = true; });
  }
  /** The last save of what waits failed: the next count saves it, or the close. */
  private waitingUnsaved = false;
  private saving: Promise<void> = Promise.resolve();
  private filesWaitingSaved = -1;
  private readonly unsentList: UnsentList;
  /** Whether the last sync left all of the language here: only then does a file no record names wait for nothing. And whether it had when `lacked` was read. */
  private whole = false;
  private lackedAll = false;

  /**
   * What waits here, kept for when this language is closed: how many files, for other languages'
   * screens, and which, for a backup (unsentFiles.ts). A file listed before and still here stays
   * listed while the language is not all here to name it: a recording restored before its language
   * came down, or one whose language is read again by a new build, would otherwise be in no list
   * at all, and be taken for sent.
   */
  private async saveWaiting(files: number): Promise<void> {
    const { store, orgId, languageId } = this.o;
    const unsent = this.lacked.filter((r) => !this.sentFiles.has(r.hash));
    if (!this.lackedAll) {
      const here = this.here();
      const listed = new Set(unsent.map((r) => r.hash));
      const before = (await this.unsentList.read()).filter((f) => here.has(f.hash) && !listed.has(f.hash) && !this.sentFiles.has(f.hash));
      const unnamed = before.length ? await this.plan.unnamed(before.map((f) => f.hash)) : null;
      const kept = before.filter((f) => unnamed?.has(f.hash));
      files += kept.length;
      unsent.push(...kept.map((f) => ({ ...f, unitId: '' }) as BlobRef));
    }
    if (files !== this.filesWaitingSaved) {
      await store.setMeta(filesWaitingKey(orgId, languageId), String(files));
      // Only once it landed: marked before, a write that failed was never tried again.
      this.filesWaitingSaved = files;
    }
    await this.unsentList.write(unsent);
  }

  /** The server accepted these events of this device's: noted by passage, as far as memory says which. */
  private changesSent(events: readonly AnyEvent[]): void {
    const state = this.client.getState();
    const byUnit = changesByPassage(state, events);
    for (const [unitId, changes] of byUnit) this.noteSent({ unitId, changes });
  }

  private noteSent(sent: { unitId: string | null; files?: number; changes?: number }): void {
    if (this.closed) return;
    this.set({ sent: noteSent(this.current.sent, { at: this.t.now(), ...sent }) });
    if (this.sentSaveTimer) return;
    this.sentSaveTimer = this.t.setTimeout(() => { this.sentSaveTimer = null; void this.saveSent(); }, SENT_SAVE_MS);
  }

  private async saveSent(): Promise<void> {
    await this.o.store.setMeta(sentKey(this.o.orgId, this.o.languageId), JSON.stringify(this.current.sent)).catch(() => {});
  }

  /** Change the status and tell subscribers, only when something changed. */
  private set(change: Partial<LanguageStatus>): void {
    if (this.closed) return;
    let differs = false;
    for (const k of Object.keys(change) as (keyof LanguageStatus)[]) {
      if (this.current[k] !== change[k]) { differs = true; break; }
    }
    if (!differs) return;
    this.current = { ...this.current, ...change };
    for (const l of this.listeners) l();
  }
}

/** Two flat objects with the same values. */
function sameFields<T extends object>(a: T, b: T): boolean {
  const keys = Object.keys(b) as (keyof T)[];
  return Object.keys(a).length === keys.length && keys.every((k) => a[k] === b[k]);
}

function sameMembers(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false;
  for (const x of a) if (!b.has(x)) return false;
  return true;
}

/** `next`, with each passage's count that says what `before` said as `before` had it; `before` itself when every one does. */
function sameCounts(before: ReadonlyMap<string, UnitOffline> | null, next: Map<string, UnitOffline>): ReadonlyMap<string, UnitOffline> {
  if (!before) return next;
  // Most passages share one list of files, the whole language's: compared once, not once a passage.
  let last: { was: SharedFiles; now: SharedFiles; same: boolean } | null = null;
  const sameShared = (was: SharedFiles | undefined, now: SharedFiles | undefined): boolean => {
    if (was === now) return true;
    if (!was || !now) return false;
    if (last?.was !== was || last.now !== now) last = { was, now, same: sameList(was.here, now.here) && sameList(was.toFetch, now.toFetch) && sameList(was.notSent, now.notSent) };
    return last.same;
  };
  let same = before.size === next.size;
  for (const [key, { shared, ...counts }] of next) {
    const was = before.get(key);
    if (was && sameShared(was.shared, shared) && sameFields({ ...was, shared: undefined }, { ...counts, shared: undefined })) next.set(key, was);
    else same = false;
  }
  return same ? before : next;
}

const sameList = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);
