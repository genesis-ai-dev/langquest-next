import { buildIndexes, forScope, MAX_FILE_BYTES, openForReviewOf, type BlobRef, type FilePlan, type LibraryFile, type OrgState } from '@langquest-next/core';
import {
  backupsConfirmedOf, copiesOf, filesNamedBy, holdingsInForce, nearbyEvictableOf, nearbyGroupOf, nearbyShedOf, wantedFilesOf, type HoldChoice, type Holdings, type NearbyMark, type WantedFile
} from '@langquest-next/core/nearby';
import { AUDIO } from './keptLanguage';
import type { LanguageFiles } from './languageFiles';
import type { LibraryFileOrigins } from './libraryFileOrigins';
import type { LanguageSessionOptions } from './languageSession';
import { nearbyKeepOf } from './nearbyKeep';
import type { NearbyMarks } from './nearbyMarks';
import { filesFingerprint } from './nearbyPartners';
import { PLATFORM_TIMERS, workerTimers, type SessionTimers } from './sessionTimers';
import type { NearbyFileMoves, NearbyFetchJob } from './nearbySessionTypes';
import type { SyncClient } from './syncClient';
import { TransferWorker } from './transferWorker';
import { OfflineError } from './types';

/**
 * A language session's nearby files (docs/nearby-sync-plan.md 5.6): the marks, the wanted list,
 * what a phone serves, the third transfer worker, level 2 when space runs short, a backup going
 * once the server confirms it, and shedding with "Hold teammates' recordings" off. Behind
 * `@langquest-next/sync/nearby`, so the web app, which shares nothing nearby, carries none of it.
 * A `LanguageSession` made with `nearbyFiles: nearbyFiles(platform)` and a `fetchFile` hands this
 * its port; without both, nothing here runs and no file is ever marked.
 *
 * Only this phone deletes anything: when it runs short of space, when the server confirms a
 * backup, or with the row off. Nothing here ever lists a file with no mark, so this person's own
 * unsent work, and another person's on a shared phone, are never among them.
 */

/** Of these, each one's size where `sizeOf` knows it, and is more than nothing. */
function sizesOf(keys: readonly string[], sizeOf: (key: string) => number | null | undefined): Map<string, number> {
  const out = new Map<string, number>();
  for (const k of keys) {
    const n = sizeOf(k);
    if (typeof n === 'number' && Number.isSafeInteger(n) && n > 0) out.set(k, n);
  }
  return out;
}

/** The app's half of a nearby file move (the `fetchFile` argument beside `upload` and `download`). The native write arrives with the radios. */
export interface NearbyFetchFile {
  /** Where a nearby file lands: `<hash>.<format>.nearby.part`, its own name, because a download deletes any `.part` of the same name. Null for a name the store does not make. */
  stagingUri(file: { hash: string; format: string }): string | null;
  /** Native wrote it and its hash matched: rename it to its name and index it. */
  commit(file: { hash: string; format: string }, stagingUri: string, size: number): Promise<void>;
  discard(stagingUri: string): Promise<void>;
  /** Where a file here is read from to serve it. Null when it is not here. */
  uriOf(file: { hash: string; format: string }): string | null;
  /** Bytes free on the volume now; null when it cannot say. */
  freeBytes(): number | null;
  /** Delete these whatever the space: shed, or a backup the server confirmed. Answers what went. */
  remove(files: readonly { hash: string; format: string }[]): readonly string[];
}

/**
 * The app's study folder, for files documents name only by web address (FIA's): kept by address,
 * their bytes on a teammate's word until the phone fetches them again online (2026-11-24).
 */
export interface NearbyStudyLinks {
  /** Of these addresses, the ones whose file is here. */
  held(urls: readonly string[]): string[];
  /** A fingerprint of every file here by address (`filesFingerprint`, 2026-12-29), so one gained makes teammates meet again and hear of it. Absent, none counts. */
  fingerprint?(): string;
  /**
   * Of these addresses, the ones whose file is not here that a kept passage needs (2026-12-09). `join`: a newcomer's on
   * its join, from an inviter that offered only its work's (`join-work-set`): every one not here, which `stage` then
   * takes as a kept passage's.
   */
  lacking(urls: readonly string[], o?: { join?: boolean }): string[];
  /** Where to read one to serve it. */
  serve(url: string): { uri: string; size: number } | null;
  /** The size of the file here under this address; undefined when it is not here or cannot be read. */
  sizeOf?(url: string): number | undefined;
  /** Where one lands, or null when it would leave too little room, or overrun the room kept for files no kept passage needs. */
  stage(url: string): { stagingUri: string; maxBytes: number; minFreeBytes: number } | null;
  /** It came: take it under its address, to be fetched again once online. */
  adopt(url: string, stagingUri: string, size: number): Promise<void>;
  /**
   * The radio refused one as bigger than `stage`'s `maxBytes` (2026-12-02). True when that was the room left, which then
   * takes no more until a session works it out again (`lacking`); false when it is over the most a teammate's file may be.
   */
  tooBig?(url: string): boolean;
  /** Whether any of these addresses a kept passage needs is not here (review P3). */
  neededLacking?(urls: readonly string[]): boolean;
  /** The addresses kept passages need whose file is not here (2026-12-01): a teammate that said it holds one is worth a session. */
  neededMissing?(): readonly string[];
  /** Of these addresses, those not here whose source refused them (403 or 404), and when by this phone's clock (2026-12-01). */
  refused?(urls: readonly string[]): readonly { url: string; at: number }[];
  /** A teammate's phone said these addresses' source refused them: no teammate will bring them, so they stop counting as to come (2026-12-01). */
  noteRefused?(refused: readonly { url: string; at: number }[]): void;
}

/** What the phone gives once per person and organization. */
export interface NearbyFilesPlatform {
  marks: NearbyMarks;
  /** This install's nearby key; null until one is made, and then no holdings entry speaks for anyone. */
  installKey(): string | null;
  /** May this person review in this language? Files open for review are then their own group, ahead of backups. */
  canReview(languageId: string): boolean;
  /** This organization's fold, when it is read: a teammate's holdings stop counting once they are removed in it. */
  org?(): OrgState | null;
  /** The study folder, for files named by address. Absent, none move. */
  studyLinks?: NearbyStudyLinks;
  /**
   * The phone wears a cover now (decision 171): it takes no library file a kept passage of its own
   * does not need (2026-11-24), so a search finds no more than its own work asks for. It still
   * serves what it holds.
   */
  worn?(): boolean;
  /**
   * Which files came from the library (`LibraryFileOrigins`): only those are passed on as library
   * files, and one taken from a teammate is added. Absent, none are passed on.
   */
  libraryOrigins?: LibraryFileOrigins;
  /**
   * The source chapters' audio this phone's kept passages want and lack, by hash (sources/offline.ts):
   * the only source audio it takes from a teammate, as it would download it online, within the
   * sources' share. Absent, it takes none.
   */
  sourceAudioWanted?(): ReadonlySet<string>;
  /**
   * On a newcomer's join, the kinds of library file the person chose to bring (docs/offline-content-plan.md section 7):
   * `guides` (a guide's pictures and recordings, by hash or by address), `bible-audio` (a source's chapters),
   * `helps` (a key-word list's audio) and `videos` (a film's phone copy and still picture). A kind it says no to
   * waits for the person's download list. Absent, the join takes every file of the work it was given, as before
   * 2026-12-11.
   */
  joinIncludes?(): (type: 'guides' | 'bible-audio' | 'helps' | 'videos') => boolean;
  /**
   * The team guide files this phone's kept passages need, by hash (the app's guide files ahead):
   * asked for before other library files, and the only ones a phone under a cover takes
   * (2026-11-24 review, item 20). Absent, none is known by passage.
   */
  guideFilesWanted?(): ReadonlySet<string>;
  /**
   * A session's documents came this long ago (2026-12-23): whether `guideFilesWanted`, `sourceAudioWanted` and the study
   * links say by now what the kept passages need of them, or have had long enough. Absent, they do.
   */
  needsSettled?(waitedMs: number): boolean;
  /**
   * The library files this phone keeps for its own reasons, by hash: its kept passages' guide
   * files and every source chapter the sources keep. Any other library file here is spare: all
   * of them stay within `LIBRARY_SPARE_BYTES`, and they give way before teammates' recordings
   * (2026-11-24 review, item 24). Null while it cannot say, and absent, no library file is spare.
   */
  libraryFilesKept?(): ReadonlySet<string> | null;
  /**
   * The passages of this language the person asked to save from a teammate's phone now, on the Map (2026-11-30): their
   * files go first in a session with any teammate, outside its limit of file bytes. Absent or empty, none.
   */
  asked?(orgId: string, languageId: string): ReadonlySet<string>;
  /**
   * The library files those passages lack, by the key a session names each by (a file's hash, an address's SHA-256):
   * first too, and outside the limit, so a book saved from a teammate's phone brings its study files and reference audio
   * with its recordings (docs/book-download-plan.md, 2026-12-01). Absent or empty, none.
   */
  askedLibrary?(orgId: string, languageId: string): ReadonlySet<string>;
}

/**
 * The most the library files no kept passage needs (`libraryFilesKept`) may take on a phone, as
 * the study folder's spare room does for files named by address: a teammate's are taken only
 * within it (2026-11-24 review, item 24).
 */
export const LIBRARY_SPARE_BYTES = 256 * 1024 * 1024;

/** Exactly what the nearby files reach of their `LanguageSession`. */
export interface NearbyFilesPort {
  /** The session's options: its language and person, files, `fetchFile`, limits, `holdChoice`, `mayUpload`, `isDeferred`. */
  readonly o: Pick<LanguageSessionOptions, 'orgId' | 'languageId' | 'actorId' | 'files' | 'fetchFile' | 'limits' | 'holdChoice' | 'mayUpload' | 'isDeferred' | 'store' | 'timers'>;
  readonly client: Pick<SyncClient, 'getState' | 'passageLines' | 'nearbyMeta' | 'writeNearbyMeta'>;
  readonly plan: Pick<LanguageFiles, 'plan' | 'sizeOf'>;
  /** The passages kept offline: asked of this person, worked in, or chosen. */
  scope(): Promise<ReadonlySet<string>>;
  /** Level 1 for the scope now: files the server still has that no kept passage needs, largest first. */
  level1(): Promise<{ hash: string; format: string }[]>;
  closed(): boolean;
  /** "Holding N for teammates" changed. */
  holding(n: number): void;
  /** Marks moved: the upload worker counts again. */
  nudge(): void;
}

/** What a `LanguageSession` asks of its nearby files. */
export interface NearbyFilesPart {
  load(): Promise<void>;
  start(): void;
  stop(): void;
  /** Every marked hash, in any language: the 2 GB cap leaves these alone, and a lost one is not this person's. */
  marked(): ReadonlySet<string>;
  /**
   * The upload list less teammates' files when this person may not write files (`mayUpload`); their own
   * stay, and so does a teammate's file an accepted event names, carrying that event's id (`namedBy`).
   */
  uploadable(list: BlobRef[]): BlobRef[];
  /** This person's own: the list less teammates' files. */
  mine(list: BlobRef[]): BlobRef[];
  /** The upload worker's count `n` of `list` less teammates' files, never below what of this person's is left. */
  own(n: number, list: readonly BlobRef[]): number;
  /** Free space: level 1 as given, then level 2, in one pass; marks of what went, go. Answers the bytes freed. */
  reclaim(level1: readonly { hash: string; format: string }[]): Promise<number>;
  /** At the end of each sync the server answered: confirmed backups go, and with the row off, what need not be kept. Never rejects. */
  afterSync(): Promise<void>;
  /** For a `NearbySession` in this language. */
  moves(): NearbyFileMoves;
}

/** Null without a `fetchFile`: then no file is ever marked. */
export type NearbyFilesMaker = (port: NearbyFilesPort) => NearbyFilesPart | null;

/** Confirmed events read at once when looking for what names a teammate's file. */
const NAMED_PAGE = 500;

/**
 * How often, at most, files landing are counted again (2026-12-11). A count asks the store about every teammate's file
 * here, so one for each of a session's thousand files made the thousandth ask about a thousand.
 */
const RECOUNT_MS = 1_000;

/** With the row's choice not known yet, a phone asks as it would with the row off, and sheds nothing. */
const UNKNOWN_CHOICE: HoldChoice = { hold: false, reviewWindow: 5 };

/**
 * Three files asked for at once (2026-12-11): the teammate sends one after another, so while one is
 * moving the next two are already asked for, and the link has no round trip to wait out between
 * files. A dropped link ends the job, so backoff matters only across jobs.
 */
const NEARBY_WORKER = { concurrency: 3, backoffMs: [5_000, 30_000], graceMs: 0, debounceMs: 0, tickMs: 60_000 } as const;

export function nearbyFiles(platform: NearbyFilesPlatform): NearbyFilesMaker {
  return (port) => (port.o.fetchFile ? new LanguageNearbyFiles(platform, port, port.o.fetchFile) : null);
}

interface Job extends NearbyFetchJob {
  byHash: Map<string, WantedFile>;
  tried: Set<string>;
  noRoom: boolean;
  /** Library files and files named by address that waited for want of room. */
  short: number;
  /** Files of the list not here when it came and not tried yet: none left finishes the job, with no walk of the list (review P10). */
  left: number;
  /** Files asked for and not landed yet, with the room each is to take: the job ends only once none is. */
  readonly moving: Map<string, number>;
  /** Stopped, or out of room: no more files are asked for, and the job ends as the last one asked for lands. */
  over: boolean;
  finish(error?: unknown): void;
}

class LanguageNearbyFiles implements NearbyFilesPart {
  private readonly all = new Map<string, NearbyMark>();
  private readonly worker: TransferWorker;
  private job: Job | null = null;
  /** For someone who only views: teammates' files held here that an accepted event names, with its id (docs/nearby-sync-plan.md section 6). */
  private namedBy = new Map<string, string>();
  /** Every file a confirmed event here names, by hash, read forward by `serverSeq` from `namedSeq`. */
  private readonly named = new Map<string, string>();
  private namedSeq = 0;
  /** The recount `changed` asked for, while one waits or runs. */
  private recounting: { timer: unknown } | true | null = null;
  /** The clock and timers the session waits on: simulated ones in the fleet. */
  private readonly t: SessionTimers;
  private changedSince = false;
  /** The last file of those taken one at a time (`oneAtATime`). */
  private lastAlone: Promise<unknown> = Promise.resolve();

  constructor(private readonly platform: NearbyFilesPlatform, private readonly port: NearbyFilesPort, private readonly fetchFile: NearbyFetchFile) {
    const { isDeferred } = port.o;
    this.t = port.o.timers ?? PLATFORM_TIMERS;
    this.worker = new TransferWorker({
      ...NEARBY_WORKER,
      ...workerTimers(this.t),
      // Link up, not the server: a nearby file moves with no internet at all (5.4's trap table).
      isOnline: () => this.job?.linkUp() ?? false,
      // Its own: the session's flips true on every offline sync attempt.
      isPulling: () => false,
      ...(isDeferred ? { isDeferred } : {}),
      // No shared byte budget: it bounds bytes held in JavaScript, and a native move holds none.
      work: () => this.jobWork(),
      transfer: (ref) => this.fetchOne(ref)
    });
  }

  async load(): Promise<void> {
    for (const m of await this.platform.marks.all()) this.all.set(m.hash, m);
    // "Holding N" from what is here at open, or a restart counts teammates' recordings as none until something moves.
    if (this.all.size > 0) void this.holding().then((n) => { if (!this.port.closed()) this.port.holding(n); }).catch(() => {});
  }

  start(): void { this.worker.start(); }

  stop(): void {
    this.worker.stop();
    if (this.recounting !== null && this.recounting !== true) this.t.clearTimeout(this.recounting.timer);
    this.recounting = null;
    this.job?.finish(new OfflineError('the language closed'));
  }

  marked(): ReadonlySet<string> { return new Set(this.all.keys()); }

  uploadable(list: BlobRef[]): BlobRef[] {
    if (this.port.o.mayUpload?.() ?? true) return list;
    return list.flatMap((r) => {
      if (!this.all.has(r.hash)) return [r];
      const by = this.namedBy.get(r.hash);
      return by === undefined ? [] : [{ ...r, namedBy: by }];
    });
  }

  mine(list: BlobRef[]): BlobRef[] {
    // Most phones hold no teammate's file, and this is asked after every file that goes up.
    return this.all.size === 0 ? list : list.filter((r) => !this.all.has(r.hash));
  }

  /** The worker counts down as files go, in any order, so the smaller of the two is never below what of this person's is left. */
  own(n: number, list: readonly BlobRef[]): number {
    return this.all.size === 0 ? Math.min(n, list.length) : Math.min(n, list.filter((r) => !this.all.has(r.hash)).length);
  }

  private get files() { return this.port.o.files; }
  private get languageId() { return this.port.o.languageId; }

  private here(): ReadonlySet<string> {
    return this.files.presentView?.() ?? this.files.snapshot();
  }

  private marksHere(): NearbyMark[] {
    return [...this.all.values()].filter((m) => m.languageId === this.languageId);
  }

  /** Marks or files moved: "Holding N" and this person's own count again, soon, and once for however many moved meanwhile. */
  private changed(): void {
    if (this.port.closed()) return;
    this.changedSince = true;
    if (this.recounting === null) this.recounting = { timer: this.t.setTimeout(() => void this.recount(), RECOUNT_MS) };
  }

  private async recount(): Promise<void> {
    this.recounting = true;
    this.changedSince = false;
    this.port.nudge();
    try {
      const n = await this.holding();
      if (!this.port.closed()) this.port.holding(n);
    } catch { /* disk queries can fail on some devices; the next file to land counts again */ }
    this.recounting = null;
    if (this.changedSince) this.changed();
  }

  /**
   * What teammates' phones said they hold, less entries from a key revoked or a person removed since
   * (`holdingsInForce`). None when they cannot be read: then nothing is shed for another's sake, and
   * copies count as none.
   */
  private async holdings(): Promise<Holdings> {
    const { client } = this.port;
    const { orgId, languageId } = this.port.o;
    try {
      const keep = nearbyKeepOf({ nearbyMeta: (k) => client.nearbyMeta(k), writeNearbyMeta: (r) => client.writeNearbyMeta(r) }, { orgId, streamId: languageId });
      return holdingsInForce(await keep.holdings(), { revoked: (await keep.revoked())?.list ?? null, org: this.platform.org?.() ?? null });
    } catch {
      return new Map();
    }
  }

  /** Stored at the size held here, as `evictableOf` asks. */
  private storedHere(plan: FilePlan): (hash: string) => boolean {
    const sizes = this.files.sizes();
    return (hash) => {
      const v = plan.verdict(hash);
      return v?.stored === true && sizes.get(hash) === v.size;
    };
  }

  private async holding(): Promise<number> {
    const present = this.here();
    const hashes = this.marksHere().map((m) => m.hash).filter((h) => present.has(h));
    if (hashes.length === 0) return 0;
    const plan = await this.port.plan.plan({ hashes });
    return hashes.filter((h) => plan.verdict(h)?.stored !== true).length;
  }

  /** File hashes per open-for-review passage, in the order the app offers them; null for someone who cannot review. */
  private async reviewOrder(): Promise<string[][] | null> {
    if (!this.platform.canReview(this.languageId)) return null;
    const passages = openForReviewOf(this.port.client.passageLines(), buildIndexes(this.port.client.getState()).passages);
    if (passages.length === 0) return [];
    const plan = await this.port.plan.plan({ units: passages });
    return passages.map((u) => [...(plan.idx.own.get(u) ?? [])]);
  }

  /**
   * This language's marks with their groups and copies worked out now (`nearbyGroupOf`), so a
   * backup in a passage this person is later asked to review is needed, and a file open for
   * review is a backup once someone has checked it. Written back when anything moved, so another
   * language's session can free them from the mark alone.
   */
  private async freshMarks(holdings?: Holdings): Promise<{ marks: NearbyMark[]; plan: FilePlan }> {
    const old = this.marksHere();
    const scope = await this.port.scope();
    const plan = await this.port.plan.plan({ units: scope, hashes: old.map((m) => m.hash) });
    const named = new Set(old.map((m) => m.hash).filter((h) => plan.refs.has(h)));
    const offlineScope = scope.size === 0 ? new Set<string>() : forScope(plan, scope).needed;
    const review = new Set((await this.reviewOrder())?.flat() ?? []);
    const copies = copiesOf(holdings ?? await this.holdings());
    const marks = old.map((m) => ({ ...m, group: nearbyGroupOf(m.hash, { named, offlineScope, review }), copies: copies.get(m.hash) ?? 0 }));
    const moved = marks.filter((m, i) => m.group !== old[i]!.group || m.copies !== old[i]!.copies);
    if (moved.length) {
      await this.platform.marks.put(moved);
      for (const m of moved) this.all.set(m.hash, m);
    }
    return { marks, plan };
  }

  /** Level 2, in the order it goes, with this language's groups worked out now. */
  private async level2(): Promise<{ hash: string; format: string }[]> {
    if (this.all.size === 0) return [];
    const { marks, plan } = await this.freshMarks();
    const stored = this.storedHere(plan);
    const fresh = new Map(marks.map((m) => [m.hash, m]));
    // Another language's from its mark alone, as its session last saw it: this one cannot see its verdicts.
    const every = [...this.all.values()].map((m) => fresh.get(m.hash) ?? m);
    return nearbyEvictableOf(every, this.here(), this.files.sizes(), (h) => fresh.has(h) && stored(h));
  }

  /**
   * With `reserve`, level 1 and spare library files alone, keeping that much more free: they give
   * way for a nearby file, and level 2 never does. Library files no kept passage needs go after
   * level 1 and before teammates' recordings (2026-11-24 review, item 24).
   */
  async reclaim(level1: readonly { hash: string; format: string }[], reserve?: number): Promise<number> {
    const spare = await this.librarySpare();
    const first = spare.length ? [level1, spare] : [level1];
    const lists = reserve === undefined ? [...first, await this.level2()] : first;
    if (this.port.closed()) return 0;
    const { limits } = this.port.o;
    const sizes = new Map(this.files.sizes());
    const gone = this.files.reclaim(lists, { ...limits, minFreeBytes: limits.minFreeBytes + (reserve ?? 0), uncapped: this.marked() });
    if (!Array.isArray(gone)) return 0;
    await this.forgotten(gone as string[]);
    return (gone as string[]).reduce((n, h) => n + (sizes.get(h) ?? 0), 0);
  }

  /** The store deleted these: their marks go. */
  private async forgotten(hashes: readonly string[]): Promise<void> {
    const gone = hashes.filter((h) => this.all.has(h));
    if (gone.length === 0) return;
    await this.platform.marks.drop(gone);
    for (const h of gone) this.all.delete(h);
    this.changed();
  }

  private remove(hashes: readonly string[]): readonly string[] {
    const refs = hashes.map((hash) => ({ hash, format: this.files.formatOf(hash) ?? this.all.get(hash)?.format ?? 'm4a' }));
    return this.fetchFile.remove(refs);
  }

  async afterSync(): Promise<void> {
    try {
      await this.settle();
    } catch { /* disk queries can fail on some devices; the next sync tries again */ }
    try {
      await this.findNamers();
    } catch { /* as above */ }
  }

  /**
   * Someone who only views may upload a teammate's file by naming an accepted event that names
   * it (docs/nearby-sync-plan.md section 6, the 5.4 trap on `mayUpload`): the events are read
   * forward from where the last look ended, so a sync with nothing new reads one page.
   */
  private async findNamers(): Promise<void> {
    if (this.port.o.mayUpload?.() ?? true) return;
    const present = this.here();
    const hashes = this.marksHere().map((m) => m.hash).filter((h) => present.has(h));
    if (hashes.length === 0) return;
    const { store, orgId, languageId } = this.port.o;
    // Rows this phone's push or delivery confirmed can sit above events the pull has not brought yet, so the
    // look moves on only as far as the pull: past the cursor it reads those rows again at the next sync.
    const cursor = await store.cursor(orgId, languageId);
    for (let after = this.namedSeq; ;) {
      const page = await store.confirmedAfter(orgId, languageId, after, NAMED_PAGE);
      for (const { event } of page) {
        for (const f of filesNamedBy(event)) if (!this.named.has(f.hash)) this.named.set(f.hash, event.id);
        after = Math.max(after, event.serverSeq ?? 0);
      }
      this.namedSeq = Math.max(this.namedSeq, Math.min(after, cursor));
      if (page.length < NAMED_PAGE) break;
    }
    const redacted = this.port.client.getState().redactions;
    const found = new Map<string, string>();
    for (const hash of hashes) {
      const id = this.named.get(hash);
      if (id !== undefined && redacted[id] !== true) found.set(hash, id);
    }
    const fresh = [...found.keys()].some((h) => !this.namedBy.has(h));
    this.namedBy = found;
    if (fresh) this.port.nudge();
  }

  private async settle(): Promise<void> {
    if (this.marksHere().length === 0) return;
    const holdings = await this.holdings();
    const { marks, plan } = await this.freshMarks(holdings);
    const present = this.here();
    const sizes = this.files.sizes();
    // A backup the server holds at the size held here goes at once, on every phone, whatever the row says.
    const confirmed = backupsConfirmedOf(marks.filter((m) => present.has(m.hash)), (h) => plan.verdict(h), sizes);
    const gone = new Set(this.remove(confirmed));
    // A file open for review falls to level 1 and a needed one stays: they are no longer nearby files.
    const stored = this.storedHere(plan);
    const unmark = marks.filter((m) => !gone.has(m.hash) && (m.group === 'review' || m.group === 'needed') && stored(m.hash)).map((m) => m.hash);
    await this.forgotten([...gone, ...unmark]);
    await this.shed(holdings);
  }

  /** The wanted list with no file left out for being here already. */
  private async wantedAll(holdings: Holdings, choice: HoldChoice): Promise<WantedFile[]> {
    const state = this.port.client.getState();
    // Every file the language names, kept on disk or not: a store query over audio rows, not a walk of memory's plan.
    const plan = await this.port.plan.plan({ units: Object.keys(state.units) });
    const scope = await this.port.scope();
    const refs = [...plan.refs.values()].map((r) => ({ hash: r.hash, format: r.format, confirmed: plan.verdict(r.hash)?.stored === true }));
    return wantedFilesOf({
      refs, offlineScope: scope.size === 0 ? new Set() : forScope(plan, scope).needed, reviewOrder: await this.reviewOrder(),
      copies: copiesOf(holdings), planOrder: [...plan.order.keys()]
    }, choice);
  }

  /** With the row off: what need not be kept (`nearbyShedOf`). With it on or not known, nothing. */
  private async shed(holdings: Holdings): Promise<void> {
    const choice = this.choice();
    if (!choice || choice.hold) return;
    const present = this.here();
    const { marks, plan } = await this.freshMarks(holdings);
    const here = marks.filter((m) => present.has(m.hash));
    if (here.length === 0) return;
    const wanted = new Set((await this.wantedAll(holdings, choice)).map((w) => w.hash));
    const key = this.platform.installKey();
    const out = nearbyShedOf(here, wanted, key ? holdings : new Map(), { key: key ?? '', signedIn: this.port.o.actorId }, this.storedHere(plan));
    await this.forgotten(this.remove(out));
  }

  // ---- the third worker ------------------------------------------------------------

  private jobWork(): BlobRef[] {
    const job = this.job;
    if (!job) return [];
    const present = this.here();
    const left = [...job.byHash.values()].filter((f) => !job.tried.has(f.hash) && !present.has(f.hash));
    if (left.length === 0 || !job.linkUp()) {
      this.noMore(job);
      return [];
    }
    return left.map((f) => ({ hash: f.hash, format: f.format as BlobRef['format'], unitId: '' }));
  }

  /** The job asks for no more files, and ends once those asked for have landed or failed. */
  private noMore(job: Job): void {
    job.over = true;
    if (job.moving.size === 0) job.finish();
  }

  private async fetchOne(ref: BlobRef): Promise<void> {
    const job = this.job;
    const file = job?.byHash.get(ref.hash);
    if (!job || !file || job.over) return;
    if (job.stop(file)) { this.noMore(job); return; }
    if (!job.tried.has(file.hash)) job.left -= 1;
    job.tried.add(file.hash);
    job.moving.set(file.hash, this.port.plan.sizeOf(file.hash) ?? 0);
    let failed: unknown;
    try {
      await (this.sharesRoom(file) ? this.oneAtATime(() => this.move(job, file)) : this.move(job, file));
    } catch (err) {
      failed = err ?? new OfflineError('the link dropped');
    }
    job.moving.delete(file.hash);
    if (failed !== undefined) {
      job.finish(failed);
      throw failed instanceof Error ? failed : new OfflineError('the link dropped');
    }
    // Counted down, not the list walked again after every file: a session of thousands of files did that thousands of times.
    // Not over while another is on its way, or waits its turn (`oneAtATime`).
    if (job.moving.size === 0 && (job.over || job.left <= 0)) job.finish();
  }

  /** One file, from making room for it to its landing. Rejects only when the link went. */
  private async move(job: Job, file: WantedFile): Promise<void> {
    // The job ended while this one waited for another to land.
    if (this.job !== job || job.over) return;
    let stage: Awaited<ReturnType<NearbyFileMoves['fetchFile']>>;
    try {
      stage = await this.stage(file);
    } catch {
      return;
    }
    // A library file never makes room, nor one named by address: with too little, this one waits and the rest go on.
    if (!stage && (file.group === 'reference' || file.group === 'link')) {
      job.short += 1;
      return;
    }
    if (!stage) {
      job.noRoom = true;
      this.noMore(job);
      return;
    }
    await job.fetch(file, stage);
  }

  /**
   * Files named by address, and library files no kept passage needs, share room counted down as
   * each lands (`librarySpareLeft`, the study folder's): two at once could each be told the same
   * room was left, so they come one at a time.
   */
  private sharesRoom(file: WantedFile): boolean {
    return file.group === 'link' || (file.group === 'reference' && !this.libraryNeeded(file.hash));
  }

  private oneAtATime(move: () => Promise<void>): Promise<void> {
    const turn = this.lastAlone.then(move);
    this.lastAlone = turn.catch(() => undefined);
    return turn;
  }

  /**
   * Level 1 gives way first, before a nearby file lands, not after; level 2 never gives way for one.
   * A library file (`reference`) makes no room at all: it lands only while the phone already has
   * the room every file keeps free.
   */
  private async stage(file: WantedFile): Promise<{ stagingUri: string; maxBytes: number; minFreeBytes: number } | null> {
    const { fetchFile } = this;
    const { limits } = this.port.o;
    if (file.group === 'link') return file.url ? this.platform.studyLinks?.stage(file.url) ?? null : null;
    if (file.group === 'reference') {
      const free = fetchFile.freeBytes();
      if (free !== null && free < limits.minFreeBytes) return null;
      // One no kept passage needs comes only within the room spare library files share.
      let maxBytes = MAX_FILE_BYTES;
      if (!this.libraryNeeded(file.hash)) {
        const left = await this.librarySpareLeft();
        if (left !== null) {
          if (left <= 0) return null;
          maxBytes = Math.min(maxBytes, left);
        }
      }
      const stagingUri = fetchFile.stagingUri(file);
      if (!stagingUri) throw new Error('not a file name this store makes');
      return { stagingUri, maxBytes, minFreeBytes: limits.minFreeBytes };
    }
    // Room for this one and for those still landing, since none of theirs may be written yet.
    let landing = 0;
    for (const [hash, size] of this.job?.moving ?? []) if (hash !== file.hash) landing += size;
    const reserve = (this.port.plan.sizeOf(file.hash) ?? 0) + landing;
    // With room to spare, nothing is worked out to free (review P11): level 1 is a query over the language's files, once a file.
    const before = fetchFile.freeBytes();
    const ample = before !== null && before - reserve >= 2 * limits.minFreeBytes;
    const freed = ample ? 0 : await this.reclaim(await this.port.level1(), reserve);
    const free = ample ? before : fetchFile.freeBytes();
    if (free !== null && free + freed - reserve < limits.minFreeBytes) return null;
    const stagingUri = fetchFile.stagingUri(file);
    if (!stagingUri) throw new Error('not a file name this store makes');
    return { stagingUri, maxBytes: MAX_FILE_BYTES, minFreeBytes: limits.minFreeBytes };
  }

  /**
   * The files of the work an inviter gave this newcomer on its join (`lacking`'s `join`), worked out once its session's
   * step 7 begins; null in any other session.
   */
  private joinWork: ReadonlySet<string> | null = null;

  /** Does a kept passage of this phone want this library file: its guide's, a source chapter it lacks, or its join's work's? */
  private libraryNeeded(hash: string): boolean {
    return (this.platform.guideFilesWanted?.().has(hash) ?? false) || (this.platform.sourceAudioWanted?.().has(hash) ?? false)
      || (this.joinWork?.has(hash) ?? false);
  }

  /** Library files here no kept passage needs (`libraryFilesKept`), to go before teammates' recordings; none while that cannot be said. */
  private async librarySpare(): Promise<{ hash: string; format: string }[]> {
    const kept = this.platform.libraryFilesKept?.() ?? null;
    if (!kept) return [];
    const held = await this.referenceHeld([...this.here()]);
    return held.filter((h) => !kept.has(h)).map((hash) => ({ hash, format: this.files.formatOf(hash) ?? 'jpg' }));
  }

  /** The library files the last `reference.held` found passable on: a session serves from it (review P7). */
  private heldNow: Set<string> | null = null;

  /** What is left of `LIBRARY_SPARE_BYTES`, worked out once a session (`reference.lacking` starts one) and counted down as files land. */
  private spareLeft: number | null | undefined;
  private async librarySpareLeft(): Promise<number | null> {
    if (this.spareLeft === undefined) {
      if (!this.platform.libraryFilesKept?.()) this.spareLeft = null;
      // Each by `sizeOf`: just after a phone starts, `sizes` lacks some, and this is worked out once a session.
      else this.spareLeft = LIBRARY_SPARE_BYTES - (await this.librarySpare()).reduce((n, f) => n + (this.files.sizeOf(f.hash) ?? 0), 0);
    }
    return this.spareLeft;
  }

  private linksOf(links: NearbyStudyLinks): NonNullable<NonNullable<NearbyFileMoves['reference']>['links']> {
    return {
      held: async (urls) => links.held(urls),
      // On a join, a guide's files by address come only when the person chose guides (`joinIncludes`).
      lacking: async (urls, o) => (o?.join && this.platform.joinIncludes && !this.platform.joinIncludes()('guides') ? [] : links.lacking(urls, o)),
      serve: async (url) => links.serve(url),
      ...(links.sizeOf ? { sizes: async (urls: readonly string[]) => sizesOf(urls, (u) => links.sizeOf!(u)) } : {}),
      ...(links.refused ? { refused: async (urls: readonly string[]) => links.refused!(urls) } : {}),
      ...(links.noteRefused ? { noteRefused: async (list: readonly { url: string; at: number }[]) => links.noteRefused!(list) } : {})
    };
  }

  private choice(): HoldChoice | null {
    return this.port.o.holdChoice?.() ?? null;
  }

  /**
   * Of these, library files here to pass on: present, known to have come from the library
   * (`LibraryFileOrigins`), not a teammate's recording marked here, and named by no recording in any
   * language kept on this phone (`audio` rows by hash) nor by this language's plan. The record of
   * origins is what holds: a redacted recording, another language's unsent one or one not yet in a
   * checkpoint is in no `audio` row, but never came from the library either (security review,
   * 2026-11-24). Without the record, or a store that can say, it gives none.
   */
  private async referenceHeld(hashes: readonly string[]): Promise<string[]> {
    const present = this.here();
    const here = hashes.filter((h) => present.has(h) && !this.all.has(h));
    const store = this.port.o.store;
    const origins = this.platform.libraryOrigins;
    if (here.length === 0 || !store?.keptIdsAnywhere || !origins) return [];
    const known = await origins.has(here);
    const library = here.filter((h) => known.has(h));
    if (library.length === 0) return [];
    // This language's own, whether or not it is kept on disk, and every language's kept on disk.
    const plan = await this.port.plan.plan({ hashes: library });
    const recordings = await store.keptIdsAnywhere(AUDIO, library);
    return library.filter((h) => !plan.refs.has(h) && !recordings.has(h));
  }

  moves(): NearbyFileMoves {
    const { port, fetchFile, files } = this;
    return {
      wanted: async (holdings) => {
        const present = this.here();
        return (await this.wantedAll(holdings, this.choice() ?? UNKNOWN_CHOICE)).filter((w) => !present.has(w.hash));
      },
      serveFile: async ({ hash, format }) => {
        // Only a file this language names: a redacted event's file is no longer named (5.6).
        const plan = await port.plan.plan({ hashes: [hash] });
        if (!plan.refs.has(hash)) return { no: 'not-referenced' };
        if (!this.here().has(hash)) return { no: 'not-here' };
        const uri = fetchFile.uriOf({ hash, format: files.formatOf(hash) ?? format });
        return uri ? { uri, size: files.sizeOf(hash) ?? 0 } : { no: 'not-here' };
      },
      fetchFile: (file) => this.stage(file),
      landed: async (file, stagingUri, size) => {
        // A file named by address goes to the study folder, under its address.
        if (file.group === 'link') {
          const links = this.platform.studyLinks;
          if (file.url && links) await links.adopt(file.url, stagingUri, size);
          else await fetchFile.discard(stagingUri);
          return;
        }
        // A library file lands with no mark: nothing nearby ever deletes it, and no holdings count it.
        if (file.group === 'reference') {
          if (this.here().has(file.hash)) await fetchFile.discard(stagingUri);
          else {
            await fetchFile.commit(file, stagingUri, size);
            // A teammate passed it on as a library file, so it had come from the library: so has this copy.
            await this.platform.libraryOrigins?.add([file.hash]);
            if (typeof this.spareLeft === 'number' && !this.libraryNeeded(file.hash)) this.spareLeft -= size;
          }
          return;
        }
        // The same bytes are here already, maybe this person's own: no mark can make them deletable.
        if (this.here().has(file.hash) && !this.all.has(file.hash)) {
          await fetchFile.discard(stagingUri);
          return;
        }
        // The mark before the name: a crash between leaves a mark on nothing, never a teammate's file unmarked and so counted as this person's.
        const mark: NearbyMark = { hash: file.hash, format: file.format, languageId: this.languageId, group: file.group as NearbyMark['group'], copies: 0 };
        await this.platform.marks.put([mark]);
        this.all.set(mark.hash, mark);
        await fetchFile.commit(file, stagingUri, size);
        this.changed();
      },
      discard: (stagingUri) => fetchFile.discard(stagingUri),
      // Carl, 2026-12-02: with the spare room nearly used, a phone's radio refused every file after, each one an ask.
      tooBig: async (file) => {
        if (file.group === 'link') return file.url ? this.platform.studyLinks?.tooBig?.(file.url) ?? false : false;
        if (file.group !== 'reference' || this.libraryNeeded(file.hash)) return false;
        // Only when the room left, not the most any file may be, was what it went over.
        const left = await this.librarySpareLeft();
        if (left === null || left >= MAX_FILE_BYTES) return false;
        this.spareLeft = 0;
        return true;
      },
      held: async () => {
        const present = [...this.here()];
        const plan = await port.plan.plan({ hashes: present });
        return present.filter((h) => plan.refs.has(h) && plan.verdict(h)?.stored !== true).sort();
      },
      // What this phone holds now, for the room: a file gained since two teammates finished makes them meet again (2026-11-25).
      // Study files kept by address count too (2026-12-29): a book downloaded here was news no teammate heard.
      fingerprint: () => {
        const links = this.platform.studyLinks?.fingerprint?.();
        return links === undefined ? filesFingerprint(this.here()) : `${filesFingerprint(this.here())}|${links}`;
      },
      // The passages whose own recordings are all here, at least one, for a teammate's Map (`units-held`, 2026-11-30).
      unitsHeld: async () => {
        const units = Object.keys(port.client.getState().units);
        const plan = await port.plan.plan({ units });
        const present = this.here();
        return units.filter((unitId) => {
          const own = plan.idx.own.get(unitId);
          return !!own && own.length > 0 && own.every((hash) => present.has(hash));
        }).sort();
      },
      // The passages kept here whose own recordings are not all here: a teammate holding them whole is worth a session (2026-11-30).
      keptLacking: async () => {
        const units = await port.scope();
        if (units.size === 0) return [];
        const plan = await port.plan.plan({ units });
        const present = this.here();
        return [...units].filter((unitId) => {
          const own = plan.idx.own.get(unitId);
          return !!own && own.length > 0 && !own.every((hash) => present.has(hash));
        }).sort();
      },
      // The library files kept passages need and lack, by hash and by address: a teammate that said it holds one is worth a session (2026-12-01).
      libraryLacking: async () => {
        const present = this.here();
        const byHash = new Set([...(this.platform.guideFilesWanted?.() ?? []), ...(this.platform.sourceAudioWanted?.() ?? [])]);
        return {
          files: [...byHash].filter((hash) => !present.has(hash)).sort(),
          links: [...(this.platform.studyLinks?.neededMissing?.() ?? [])].sort()
        };
      },
      // The files of the passages the person asked to save now, with what they inherit, as keeping them offline wants them (2026-11-30).
      asked: async () => {
        const units = this.platform.asked?.(port.o.orgId, port.o.languageId);
        const library = this.platform.askedLibrary?.(port.o.orgId, port.o.languageId) ?? new Set<string>();
        if (!units || units.size === 0) return new Set(library);
        return new Set([...forScope(await port.plan.plan({ units }), new Set(units)).needed, ...library]);
      },
      holds: () => this.choice()?.hold === true,
      shed: (holdings) => this.shed(holdings),
      take: (job) => this.take(job),
      reference: {
        // What a session's step 7 says it holds is what it serves from, without asking the store again per file (review P7).
        held: async (hashes) => {
          const held = await this.referenceHeld(hashes);
          this.heldNow = new Set(held);
          return held;
        },
        lacking: (wanted: readonly LibraryFile[], o?: { join?: boolean }) => {
          const present = this.here();
          const sources = this.platform.sourceAudioWanted?.() ?? new Set<string>();
          const guides = this.platform.guideFilesWanted?.() ?? new Set<string>();
          // A new session works out the spare room again.
          this.spareLeft = undefined;
          // On a newcomer's join, what the inviter offered is the work it gave them, and key words: all of it the person
          // chose, and the work's files as its kept passages' (no spare room), since the app has not yet worked out what
          // they need.
          if (o?.join) {
            // Only the kinds the person chose to bring (2026-12-11): the rest wait for their download's list.
            const includes = this.platform.joinIncludes?.();
            const typeOf = (f: LibraryFile) => (f.kind === 'source' ? 'bible-audio' : f.kind === 'words' ? 'helps' : f.kind === 'film' ? 'videos' : 'guides');
            const missing = wanted.filter((f) => !present.has(f.hash) && (!includes || includes(typeOf(f))));
            this.joinWork = new Set(missing.filter((f) => f.kind !== 'words').map((f) => f.hash));
            return missing;
          }
          this.joinWork = null;
          // A guide's file only when a kept passage of this phone's needs it, on every phone (Carl, 2026-12-09: a phone
          // that keeps one book is not filled with the others' guides); a source's chapter only when one wants it; a
          // key-word list's audio within the spare room, or as a kept passage's file when its download wants it
          // (2026-12-11), and under a cover only then, so a search finds no more than its own work asks for. A film's
          // phone copy and still picture (2026-12-11) only when a kept passage's download wants them, as a guide's file.
          const worn = this.platform.worn?.() === true;
          const takes = (f: LibraryFile) => (f.kind === 'source' ? sources.has(f.hash) : f.kind === 'words' ? !worn || guides.has(f.hash) : guides.has(f.hash));
          const missing = wanted.filter((f) => !present.has(f.hash) && takes(f));
          // What kept passages' guides need first (2026-11-24 review, item 20).
          return [...missing.filter((f) => guides.has(f.hash)), ...missing.filter((f) => !guides.has(f.hash))];
        },
        settled: (waitedMs) => this.platform.needsSettled?.(waitedMs) ?? true,
        neededLacking: async (named, urls) => {
          const present = this.here();
          if (named.some((f) => !present.has(f.hash) && this.libraryNeeded(f.hash))) return true;
          return this.platform.studyLinks?.neededLacking?.(urls) ?? false;
        },
        serve: async (file) => {
          const known = this.heldNow?.has(file.hash) === true && this.here().has(file.hash) && !this.all.has(file.hash);
          if (!known && (await this.referenceHeld([file.hash])).length === 0) return null;
          const uri = fetchFile.uriOf({ hash: file.hash, format: files.formatOf(file.hash) ?? file.format });
          return uri ? { uri, size: files.sizeOf(file.hash) ?? 0 } : null;
        },
        // Each held file's size from the language's file index, as `serve` says it (`lib-held-sizes`, 2026-12-16).
        sizes: async (hashes) => sizesOf(hashes, (h) => files.sizeOf(h)),
        ...(this.platform.studyLinks ? { links: this.linksOf(this.platform.studyLinks) } : {})
      }
    };
  }

  /** A session's files through the third worker: its backoff and its pause while recording. Resolves when each was tried once, the link went, room ran out or `stop` said so. */
  private take(asked: NearbyFetchJob): Promise<{ noRoom: boolean; short: number }> {
    this.job?.finish(new OfflineError('a later session took over'));
    return new Promise((resolve, reject) => {
      const byHash = new Map(asked.list.map((f) => [f.hash, f]));
      const present = this.here();
      const job: Job = {
        ...asked,
        byHash,
        tried: new Set(),
        noRoom: false,
        short: 0,
        left: [...byHash.keys()].filter((h) => !present.has(h)).length,
        moving: new Map(),
        over: false,
        finish: (error) => {
          if (this.job !== job) return;
          this.job = null;
          if (error === undefined) resolve({ noRoom: job.noRoom, short: job.short });
          else reject(error instanceof Error ? error : new OfflineError(String(error)));
        }
      };
      this.job = job;
      this.worker.trigger();
    });
  }
}
