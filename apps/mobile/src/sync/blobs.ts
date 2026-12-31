import type { FileLedger, LostFile } from '@langquest-next/sync';
import type { BlobRef } from '@langquest-next/core';
import { Directory, File, Paths } from 'expo-file-system';
import { readDirectoryAsync } from 'expo-file-system/legacy';
import { Platform } from 'react-native';
import { getFileLedger } from '../storage/store';
import { hashOf, isStoredFormat, mimeOf, type StoredFile, type StoredFormat } from '../storage/storedFile';
import { RECORDING_RESERVE_BYTES, toFreeOf } from './blobsModel';
import { onWake } from './wake';
import { webFiles, type WebFiles } from '../web/webFiles';
import { noteExpected, reportError } from '../diagnostics/report';

/**
 * Content-addressed local blob store (PLAN.md section 14, rules 9 and 11).
 * The on-disk path is a pure function of the hash; no table maps names to
 * paths. The index is built from one directory listing at startup and kept
 * current additively by every writer. On a phone that listing is names alone;
 * each file's size is read a moment later, or when it is asked for, and
 * nothing is freed until all are known.
 *
 * A file at its final name is trusted because only two writers create one,
 * and both hash first: `ingest` hashes before naming, and downloads land in
 * a `.part` staging name that is renamed only after its hash matches.
 * Startup discards leftover staging files, so an interrupted download can
 * never be mistaken for a verified one. A file from a teammate's phone lands
 * in a staging name of its own (`<hash>.<format>.nearby.part`), since a
 * download deletes any `.part` of the same name. Deletion happens in
 * `reclaim` and `remove`, for files the caller has proven the server can give
 * back, or, on Android, for teammates' files the ledger marks as nearby: when
 * space runs short, when the server confirms one, or when its person chose not
 * to hold them (docs/nearby-sync-plan.md 5.6). A file with no mark, such as
 * this person's own unsent recording, is never one of those.
 *
 * Some phones claim more storage than they have and delete files behind
 * the app's back (decisions.md 92). So every file kept is also written down
 * in a ledger (`FileLedger`), and the folder is compared with it: at
 * startup against the ledger, and while the app is in use against the index,
 * when new files arrive or the app comes back on screen, at most every
 * `RECHECK_MS`. A file the store deletes itself is crossed out of the ledger
 * before it is deleted, so a crash between the two can never look like a
 * loss. What is found missing is taken off the index (so kept passages
 * download it again) and kept as lost until someone has seen the alert.
 * Phones only: the web keeps no ledger (see `getBlobStore`).
 *
 * On the web there is no expo-file-system: files live in the browser's
 * origin private file system (webFiles.ts) under the same names, so a
 * recording that has not uploaded survives a reload, as it survives a
 * restart on a phone. Writes there commit whole, so no staging name is
 * needed. Playing one needs an object URL, made from its bytes on first
 * ask and kept for the most recent files.
 */
const DIR_NAME = 'blobs';
const STAGING_SUFFIX = '.part';

/** What the store needs to name a file; the unit is sync's concern, not disk's. MP3 is a source's chapter audio (sources/offline.ts), never a recording. */
export type BlobFile = { hash: string; format: BlobRef['format'] | 'mp3' };
/** A recording's file: always one of the formats the recorder makes. */
export type RecordingFile = Pick<BlobRef, 'hash' | 'format'>;

const WEB = Platform.OS === 'web';
/** Object URLs kept for playback on the web, most recently used last. */
const URLS_KEPT = 64;
/**
 * A hash from an event is any non-empty text to core, and becomes part of a path here: only the 64 hex
 * characters of a SHA-256 and a format from the list are ever a file name. Anything else (`../x`, a slash,
 * a stray extension) is a file the store does not have and will not make, read or delete.
 */
const HASH_NAME = /^[0-9a-f]{64}$/;
const safeRef = (ref: { hash: string; format: string }): ref is StoredFile => HASH_NAME.test(ref.hash) && isStoredFormat(ref.format);
const nameOf = (ref: StoredFile) => {
  if (!safeRef(ref)) throw new Error('not a file name this store makes');
  return `${ref.hash}.${ref.format}`;
};
/** While the app is in use, the folder is listed again at most this often. */
const RECHECK_MS = 10 * 60 * 1000;
/** New files are written down together, this long after the first of them. */
const KEEP_DELAY_MS = 1000;
/** A phone's files are sized this long after startup, so the first language opens first, then a few at a time with a rest between, so taps and drawing go ahead of it however many files there are. */
const SIZES_AFTER_MS = 1500;
const SIZES_AT_ONCE = 32;
const SIZES_REST_MS = 25;
/** Missing files checked one by one before a listing is believed: a listing that is wrong about one of these is not trusted. */
const SPOT_CHECKS = 100;

/** A file name in the folder as hash and extension; staging names and strays are not files of the store. */
/** Files found lost (decisions.md 92), as field diagnostics count it: no names, no hashes. */
class FilesLost extends Error {
  override name = 'FilesLost';
}

function parseName(name: string): StoredFile | null {
  if (name.endsWith(STAGING_SUFFIX)) return null;
  const [hash, ext, more] = name.split('.');
  return hash && HASH_NAME.test(hash) && isStoredFormat(ext) && more === undefined ? { hash, format: ext } : null;
}

// Kept free for recording; in blobsModel.ts, so study files (study/studyFiles.ts) read it without this store.
export { RECORDING_RESERVE_BYTES };

export class BlobStore {
  /** Null on web, where `files` holds them instead. */
  private readonly dir: Directory | null;
  private readonly files: WebFiles | null;
  /** Web: object URLs for playback, and loads under way. */
  private readonly urls = new Map<string, string>();
  private readonly loading = new Set<string>();
  private readonly present = new Set<string>();
  /** Bumped whenever a file joins or leaves `present`, so a reader can tell a copy is still current. */
  private versionNow = 0;
  private readonly sizeByHash = new Map<string, number>();
  /** Files the listing at startup found whose size has not been read yet, and the name of each. A phone's only: a size is a call to the disk for each file. */
  private readonly unsized = new Map<string, string>();
  /** The format each present file was stored as: its name's extension. */
  private readonly formatByHash = new Map<string, StoredFormat>();
  private listeners = new Set<() => void>();
  private urlListeners = new Set<() => void>();
  private lostListeners = new Set<() => void>();
  private readonly ledger: Promise<FileLedger | null>;
  /** Ledger work, one piece at a time, so a check never sees half a removal. */
  private chain: Promise<void> = Promise.resolve();
  /** Arrived and not yet written down. */
  private readonly toKeep = new Map<string, StoredFormat>();
  private keepTimer: ReturnType<typeof setTimeout> | null = null;
  /** Off the index, not yet deleted from disk: never counted as lost. */
  private readonly removing = new Set<string>();
  /** Files that arrived while the folder was being listed: missing from that listing for a good reason. */
  private arrivedDuringListing: Set<string> | null = null;
  private lastCheck = 0;

  constructor(files: WebFiles | null = WEB ? webFiles(DIR_NAME) : null, ledger: Promise<FileLedger | null> | FileLedger | null = null) {
    this.files = files;
    this.dir = files ? null : new Directory(Paths.document, DIR_NAME);
    // A ledger that will not open costs the alert, never the store; reported, since lost files then go
    // unnoticed and the `device` record's count reads 0.
    this.ledger = Promise.resolve(ledger).catch((e: unknown) => { reportError('files: ledger open', e); return null; });
  }

  /** One listing at startup. Additive after that, apart from the checks for lost files. */
  async init(): Promise<void> {
    await this.listAll();
    if (this.unsized.size > 0) setTimeout(() => { void this.readSizes(); }, SIZES_AFTER_MS);
    this.lastCheck = Date.now();
    this.enqueue(() => this.compareWithLedger());
  }

  private async listAll(): Promise<void> {
    if (this.files) {
      for (const { name, size } of await this.files.list()) {
        const [hash, ext] = name.split('.');
        // An empty file is a write that never finished: the browser makes the file when a write starts and
        // fills it only when the write closes, so a reload in between (picking another language reloads the
        // page) leaves it empty. Taken as kept, it would never be downloaded again, and its size would make
        // it an upload the server refuses, so signing out would wait for it forever (WEB-023, 2026-10-14).
        if (hash && size === 0) { await this.files.remove(name).catch(() => undefined); continue; }
        if (hash && HASH_NAME.test(hash)) {
          this.present.add(hash);
          this.sizeByHash.set(hash, size);
          if (isStoredFormat(ext)) this.formatByHash.set(hash, ext);
        }
      }
      return;
    }
    if (!this.dir) return;
    if (!this.dir.exists) this.dir.create({ intermediates: true, idempotent: true });
    // Names alone: a native object and a size for each file held up every launch, longer the more files are kept.
    for (const name of await this.listNames()) {
      if (name.endsWith(STAGING_SUFFIX)) {
        // An unfinished download from before the last exit. Never trusted.
        try { new File(this.dir, name).delete(); } catch { /* retried next launch */ }
        continue;
      }
      const [hash, ext] = name.split('.');
      if (hash && HASH_NAME.test(hash)) {
        this.present.add(hash);
        this.unsized.set(hash, name);
        if (isStoredFormat(ext)) this.formatByHash.set(hash, ext);
      }
    }
  }

  private async readSizes(): Promise<void> {
    while (this.unsized.size > 0) {
      let n = 0;
      for (const hash of this.unsized.keys()) {
        this.readSize(hash);
        if (++n === SIZES_AT_ONCE) break;
      }
      await new Promise<void>((resolve) => setTimeout(resolve, SIZES_REST_MS));
    }
    // What waited for them: uploads whose size differs from the server's, and room to free.
    for (const l of this.listeners) l();
  }

  private readSize(hash: string): void {
    const name = this.unsized.get(hash);
    this.unsized.delete(hash);
    if (name === undefined || !this.dir) return;
    try {
      const { size } = new File(this.dir, name);
      if (size !== null) this.sizeByHash.set(hash, size);
    } catch { /* gone since the listing: no size, as a file that was never here */ }
  }

  /**
   * Byte sizes of present files, for the size check against confirmations:
   * the live map, read at once and never kept or changed. The work lists and
   * reclaim ask after every file that lands, and a copy of 61,000 entries each
   * time made a download quadratic (performance-audit-2026-10-26.md item 3).
   * For a moment after a phone starts it lacks some (`readSizes`), and a
   * file with none is not yet checked.
   */
  sizes(): ReadonlyMap<string, number> {
    return this.sizeByHash;
  }

  sizeOf(hash: string): number | undefined {
    if (this.unsized.has(hash)) this.readSize(hash);
    return this.sizeByHash.get(hash);
  }

  /**
   * The format this file is stored as here, whatever the log says: a voice
   * note a browser recorded as WAV is `<hash>.wav` before any event says so
   * (decisions.md 77).
   */
  formatOf(hash: string): StoredFormat | undefined {
    return this.formatByHash.get(hash);
  }

  /** Its name here: a file this store holds keeps the format it was stored as. */
  private here(ref: StoredFile): StoredFile {
    const format = this.formatByHash.get(ref.hash);
    return format && format !== ref.format ? { hash: ref.hash, format } : ref;
  }

  /** Is the size of every file here known? Not for a moment after a phone starts, when a total would be short. */
  get sized(): boolean {
    return this.unsized.size === 0;
  }

  /** Bytes on disk across every present file, less any in `uncapped` (teammates' files, which the cap leaves alone). */
  totalBytes(uncapped?: ReadonlySet<string>): number {
    let total = 0;
    for (const [hash, n] of this.sizeByHash) if (!uncapped?.has(hash)) total += n;
    return total;
  }

  /** SHA-256 hex of bytes: the name a file must have to be trusted. */
  static hashOf(bytes: Uint8Array): Promise<string> {
    return hashOf(bytes);
  }

  has(hash: string): boolean {
    return this.present.has(hash);
  }

  /** A copy of the present hashes, for what is kept or handed to React. */
  snapshot(): ReadonlySet<string> {
    return new Set(this.present);
  }

  /**
   * The live set of present hashes, without a copy: for a reader that uses it
   * at once and neither keeps nor changes it (work lists, reclaim). A copy
   * per arriving file made a download of 61,000 files quadratic.
   */
  presentView(): ReadonlySet<string> {
    return this.present;
  }

  /** Changes whenever a file joins or leaves. */
  get version(): number {
    return this.versionNow;
  }

  /** Whether this file is stored. On the web the index is the truth: it is marked only after a write commits. */
  exists(ref: StoredFile): boolean {
    if (!safeRef(ref)) return false;
    return this.dir ? this.fileFor(ref).exists : this.present.has(ref.hash);
  }

  /** Its size as stored; ask `exists` first. */
  storedSize(ref: StoredFile): number {
    return this.dir ? this.fileFor(ref).size : this.sizeByHash.get(ref.hash) ?? 0;
  }

  /** Native only: the file on disk. Throws for a name the store does not make (the caller's transfer fails and is tried or dropped as any failure is). */
  fileFor(ref: StoredFile): File {
    return new File(this.disk(), nameOf(ref));
  }

  /** Native only: where a download lands before its bytes are verified; a file from a teammate's phone has a name of its own. */
  stagingFor(ref: StoredFile, nearby = false): File {
    return new File(this.disk(), `${nameOf(ref)}${nearby ? '.nearby' : ''}${STAGING_SUFFIX}`);
  }

  /** Web only: the bytes to upload. */
  async readBytes(ref: StoredFile): Promise<Uint8Array<ArrayBuffer> | null> {
    if (!safeRef(ref)) return null;
    return this.web().read(nameOf(this.here(ref)));
  }

  /** Web only: keep downloaded bytes the caller has verified against their hash. */
  async putVerified(ref: StoredFile, bytes: Uint8Array<ArrayBuffer>): Promise<void> {
    if (!safeRef(ref)) return;
    if (!this.present.has(ref.hash)) await this.web().write(nameOf(ref), bytes);
    this.markPresent(ref.hash, bytes.byteLength, ref.format);
  }

  private disk(): Directory {
    if (!this.dir) throw new Error('No expo-file-system on the web; files are in webFiles there.');
    return this.dir;
  }

  private web(): WebFiles {
    if (!this.files) throw new Error('webFiles is the web store only.');
    return this.files;
  }

  /**
   * Promote a verified staging file to its trusted name (an atomic rename on
   * the same volume) and index it. Callers verify first; this does not.
   */
  commitStaged(ref: StoredFile, size: number, nearby = false): void {
    this.place(this.stagingFor(ref, nearby), ref, size);
  }

  /**
   * A whole file to its own name, and indexed. `moveSync`: `move` answers before the file is there, and a move that
   * failed would be indexed as here and never told.
   */
  private place(from: File, ref: StoredFile, size: number): void {
    const dest = this.fileFor(ref);
    if (dest.exists) from.delete();
    else from.moveSync(dest);
    this.markPresent(ref.hash, size, ref.format);
  }

  /**
   * Room for more files on this device, with what recording keeps free
   * (`RECORDING_RESERVE_BYTES`) taken off; null in a browser, which reports
   * no free space synchronously, and on a device whose disk will not say
   * (some refuse the question). Asked before a whole book is kept offline,
   * so a download that cannot fit is never offered (LAN-316).
   */
  roomBytes(): number | null {
    const free = this.freeBytes();
    return free === null ? null : Math.max(0, free - RECORDING_RESERVE_BYTES);
  }

  /**
   * Free space on this device's disk, all of it; null as for `roomBytes`.
   * A recording that cannot fit is not downloaded (`LanguageSession`): the
   * download writes as its bytes come, so a full phone fetched it again at
   * every retry and failed each time.
   */
  freeBytes(): number | null {
    if (!this.dir) return null;
    try {
      return Paths.availableDiskSpace;
    } catch {
      return null;
    }
  }

  /** The whole of that disk, in use or not; null as for `roomBytes`. */
  diskBytes(): number | null {
    if (!this.dir) return null;
    try {
      return Paths.totalDiskSpace;
    } catch {
      return null;
    }
  }

  /**
   * Delete files from these lists, in their order and each used up before
   * the next, until at least `minFreeBytes` is free on the volume and the
   * store holds at most `maxTotalBytes`. The caller decides eligibility and
   * order (docs/nearby-sync-plan.md 5.6): level 1 first, files the server
   * still has, largest first so the fewest go; then level 2, teammates'
   * files. The cap frees from the first list only and leaves `uncapped` out
   * of the total, so taking a teammate's file pushes out no level 1 file and
   * the cap alone never deletes one. What to free is worked out once, up
   * front, for every list: the files themselves go a moment later
   * (`discard`), so a second call would still see the disk short.
   */
  reclaim(lists: readonly (readonly StoredFile[])[], opts: { minFreeBytes: number; maxTotalBytes: number; uncapped?: ReadonlySet<string> }): string[] {
    return this.discard(toFreeOf(lists, { ...this.needs(opts), present: this.present, sizes: this.sizeByHash }));
  }

  /** Would `reclaim` look for anything to free? Teammates' files count in the total here, so it says yes a little sooner. */
  short(opts: { minFreeBytes: number; maxTotalBytes: number }): boolean {
    const { short, over } = this.needs(opts);
    return short > 0 || over > 0;
  }

  /** How many bytes the volume lacks, and how many the store holds past its cap; nothing to do when neither is above 0. */
  private needs(opts: { minFreeBytes: number; maxTotalBytes: number; uncapped?: ReadonlySet<string> }): { short: number; over: number } {
    // A size not read yet would count as nothing freed, and more files would go than need to: none go until all are known.
    if (!this.sized) return { short: 0, over: 0 };
    // The browser reports no free space synchronously; on the web the total alone is bounded.
    return { short: this.dir ? opts.minFreeBytes - Paths.availableDiskSpace : 0, over: this.totalBytes(opts.uncapped) - opts.maxTotalBytes };
  }

  /**
   * Delete these files whatever the space: a source's audio whose license
   * no longer lets phones keep it, or one the sources cache evicts
   * (sources/offline.ts), and on Android a teammate's recording the server
   * confirmed or its person chose not to hold. This person's own recordings
   * come through here only when they remove offline content by hand, each one
   * confirmed by the server at its size here (core `removableOf`).
   */
  remove(refs: readonly StoredFile[]): string[] {
    return this.discard(refs);
  }

  /**
   * Take files off the index now; then cross them out of the ledger, and
   * only then delete them, so a crash in between leaves a stray file (listed
   * and kept again at the next start) rather than a false alarm.
   */
  private discard(refs: readonly StoredFile[]): string[] {
    const gone: StoredFile[] = [];
    for (const ref of refs) {
      if (!safeRef(ref) || !this.present.has(ref.hash) || this.removing.has(ref.hash)) continue;
      // By the name it is stored under, which the index forgets next.
      gone.push(this.here(ref));
      this.unindex(ref.hash);
      this.removing.add(ref.hash);
      this.toKeep.delete(ref.hash);
    }
    if (gone.length === 0) return [];
    this.enqueue(async () => {
      await (await this.ledger)?.forget(gone.map((r) => r.hash)).catch(() => undefined);
      for (const ref of gone) {
        // Downloaded again while waiting: the file on disk is the same bytes, so it stays.
        if (this.present.has(ref.hash)) this.queueKeep(ref.hash, this.formatByHash.get(ref.hash) ?? ref.format);
        else if (this.dir) { try { this.fileFor(ref).delete(); } catch { /* listed and kept again at the next start */ } }
        else await this.web().remove(nameOf(ref)).catch(() => undefined);
        this.removing.delete(ref.hash);
      }
    });
    for (const l of this.listeners) l();
    return gone.map((r) => r.hash);
  }

  /** Off the index: not present, no size, no format, no playback URL. */
  private unindex(hash: string): void {
    this.present.delete(hash);
    this.versionNow++;
    this.unsized.delete(hash);
    this.sizeByHash.delete(hash);
    this.formatByHash.delete(hash);
    const url = this.urls.get(hash);
    if (url) URL.revokeObjectURL(url);
    this.urls.delete(hash);
  }

  // ---- lost files (decisions.md 92) ----

  /** Ledger work runs in order; a failure is counted and dropped, and the next check tries again. */
  private enqueue(work: () => Promise<void>): void {
    this.chain = this.chain.then(work).catch((e: unknown) => { noteExpected('files: ledger work', e); });
  }

  /** Write down a file that just arrived, with others that arrive soon after. */
  private queueKeep(hash: string, format: StoredFormat): void {
    this.toKeep.set(hash, format);
    if (this.keepTimer) return;
    this.keepTimer = setTimeout(() => this.flushKeeps(), KEEP_DELAY_MS);
  }

  private flushKeeps(): void {
    if (this.keepTimer) clearTimeout(this.keepTimer);
    this.keepTimer = null;
    this.enqueue(async () => {
      const files = [...this.toKeep].map(([hash, format]) => ({ hash, format }));
      this.toKeep.clear();
      await (await this.ledger)?.keep(files);
    });
  }

  /**
   * At startup: files the ledger says were kept that the listing did not
   * find went while the app was closed. Files on disk the ledger lacks are
   * written down (everything, the first time a phone runs this).
   */
  private async compareWithLedger(): Promise<void> {
    const ledger = await this.ledger;
    if (!ledger) return;
    const kept = await ledger.kept();
    const missing: StoredFile[] = [];
    for (const [hash, format] of kept) {
      if (!this.present.has(hash) && !this.removing.has(hash) && HASH_NAME.test(hash) && isStoredFormat(format)) missing.push({ hash, format });
    }
    const fresh: StoredFile[] = [];
    for (const hash of this.present) {
      const format = this.formatByHash.get(hash);
      if (format && !kept.has(hash) && !this.toKeep.has(hash)) fresh.push({ hash, format });
    }
    if (fresh.length) await ledger.keep(fresh);
    // i18n-ignore: a diagnostics label (noteExpected), never shown
    if (missing.length && this.believable(missing)) await this.lose(ledger, missing.map((r) => r.hash), 'files: lost at start');
  }

  /**
   * While the app is in use: list the folder again and compare it with the
   * index. Names only, read off the JS thread on a phone; the ledger is
   * written only when something is missing. At most every `RECHECK_MS`
   * unless `now`.
   */
  recheck(now = false): void {
    if (!now && Date.now() - this.lastCheck < RECHECK_MS) return;
    this.lastCheck = Date.now();
    this.enqueue(async () => {
      const arrived = new Set<string>();
      this.arrivedDuringListing = arrived;
      let names: string[];
      try {
        names = await this.listNames();
      } finally {
        this.arrivedDuringListing = null;
      }
      const listed = new Set<string>();
      for (const name of names) { const f = parseName(name); if (f) listed.add(f.hash); }
      const missing: StoredFile[] = [];
      for (const hash of this.present) {
        if (listed.has(hash) || arrived.has(hash) || this.removing.has(hash)) continue;
        const format = this.formatByHash.get(hash);
        if (format) missing.push({ hash, format });
      }
      if (missing.length === 0 || !this.believable(missing)) return;
      for (const ref of missing) { this.unindex(ref.hash); this.toKeep.delete(ref.hash); }
      for (const l of this.listeners) l();
      const ledger = await this.ledger;
      // i18n-ignore: a diagnostics label (noteExpected), never shown
      if (ledger) await this.lose(ledger, missing.map((r) => r.hash), 'files: lost in use');
    });
  }

  /** Every name in the folder. On a phone, one native call that returns strings, off the JS thread. */
  private async listNames(): Promise<string[]> {
    if (!this.dir) return (await this.web().list()).map((f) => f.name);
    try {
      return await readDirectoryAsync(this.dir.uri);
    } catch (e) {
      // The whole folder gone is the worst loss of all, not a failed check.
      if (this.dir.exists) throw e;
      this.dir.create({ intermediates: true, idempotent: true });
      return [];
    }
  }

  /**
   * A listing says these are gone; ask the disk about some of them one by
   * one before believing it. If any is there after all, the listing was
   * wrong and nothing is reported (the next check looks again).
   */
  private believable(missing: readonly StoredFile[]): boolean {
    if (!this.dir) return true;
    for (const ref of missing.slice(0, SPOT_CHECKS)) {
      try { if (this.fileFor(ref).exists) return false; } catch { return false; }
    }
    return true;
  }

  /**
   * Write down a loss and raise the alert. Field diagnostics count each
   * check that found one (`expected`, code `lost`); how many files are
   * waiting for someone to see the alert is the `device` record's (lostFiles.tsx).
   */
  private async lose(ledger: FileLedger, hashes: readonly string[], where: string): Promise<void> {
    noteExpected(where, new FilesLost(), 'lost');
    await ledger.markLost(hashes, Date.now());
    for (const l of this.lostListeners) l();
  }

  /** Write down what is waiting now, and resolve once every piece of ledger work so far has finished. */
  async settle(): Promise<void> {
    if (this.keepTimer) this.flushKeeps();
    await this.chain;
  }

  /** Files lost that nobody has seen the alert for yet, oldest first. */
  async lostFiles(): Promise<LostFile[]> {
    return (await (await this.ledger)?.lost()) ?? [];
  }

  /** The alert for these was seen. */
  async lostSeen(hashes: readonly string[]): Promise<void> {
    await (await this.ledger)?.clearLost(hashes);
    for (const l of this.lostListeners) l();
  }

  /** Hear when files are found lost, or the alert for them was seen. */
  onLost(l: () => void): () => void {
    this.lostListeners.add(l);
    return () => this.lostListeners.delete(l);
  }

  /**
   * Where to play it from. On the web the first ask starts reading the file
   * and answers null; listeners hear when its URL is ready, by which time a
   * screen that asked while drawing has it for the tap.
   */
  uriFor(asked: StoredFile): string | null {
    if (!safeRef(asked) || !this.present.has(asked.hash)) return null;
    if (this.dir) return this.fileFor(asked).uri;
    const ref = this.here(asked);
    const url = this.urls.get(ref.hash);
    if (url) {
      this.urls.delete(ref.hash);
      this.urls.set(ref.hash, url);
      return url;
    }
    if (!this.loading.has(ref.hash)) {
      this.loading.add(ref.hash);
      void this.web().read(nameOf(ref)).then((bytes) => {
        if (bytes) this.keepUrl(ref, bytes);
      }).catch(() => undefined).finally(() => this.loading.delete(ref.hash));
    }
    return null;
  }

  /** Would `uriFor` answer now? On the web a file here is read first. */
  isPlayable(hash: string): boolean {
    return this.present.has(hash) && (this.dir !== null || this.urls.has(hash));
  }

  private keepUrl(ref: StoredFile, bytes: Uint8Array<ArrayBuffer>): void {
    if (!this.urls.has(ref.hash)) this.urls.set(ref.hash, URL.createObjectURL(new Blob([bytes], { type: mimeOf(ref.format) })));
    while (this.urls.size > URLS_KEPT) {
      const [oldest, url] = this.urls.entries().next().value!;
      URL.revokeObjectURL(url);
      this.urls.delete(oldest);
    }
    for (const l of this.urlListeners) l();
  }

  /** Web: hear when a file asked for by `uriFor` can be played, so the screen that asked draws again. */
  onUrlReady(l: () => void): () => void {
    this.urlListeners.add(l);
    return () => this.urlListeners.delete(l);
  }

  /**
   * Ingest a freshly recorded file: hash its bytes, move it to its
   * content-addressed name, and return the ref. Idempotent: the same bytes
   * land on the same name.
   */
  async ingest(sourceUri: string, format: BlobRef['format'], beforeMove?: (ref: RecordingFile, size: number) => Promise<void>): Promise<{ ref: RecordingFile; size: number }> {
    if (!this.dir) return this.ingestOnWeb(sourceUri, format, beforeMove);
    const src = new File(sourceUri);
    const bytes = await src.bytes();
    const hash = await BlobStore.hashOf(bytes);
    const ref: RecordingFile = { hash, format };
    await beforeMove?.(ref, bytes.byteLength);
    this.place(src, ref, bytes.byteLength);
    return { ref, size: bytes.byteLength };
  }

  /** Web: the recorder hands over a blob: URL; read it, store the bytes under their hash, let the URL go. */
  private async ingestOnWeb(sourceUri: string, format: BlobRef['format'], beforeMove?: (ref: RecordingFile, size: number) => Promise<void>): Promise<{ ref: RecordingFile; size: number }> {
    const bytes = new Uint8Array(await (await fetch(sourceUri)).arrayBuffer());
    const hash = await BlobStore.hashOf(bytes);
    const ref: RecordingFile = { hash, format };
    await beforeMove?.(ref, bytes.byteLength);
    if (!this.present.has(hash)) await this.web().write(nameOf(ref), bytes);
    if (sourceUri.startsWith('blob:')) URL.revokeObjectURL(sourceUri);
    this.markPresent(hash, bytes.byteLength, format);
    this.keepUrl(ref, bytes);
    return { ref, size: bytes.byteLength };
  }

  /**
   * Keep bytes picked or made on this device (a picture, its phone copy, an
   * audio file for a guide): hashed first, so the name is trusted like a
   * recording's. Idempotent.
   */
  async ingestBytes(bytes: Uint8Array<ArrayBuffer>, format: StoredFormat): Promise<StoredFile & { size: number }> {
    const hash = await BlobStore.hashOf(bytes);
    const ref: StoredFile = { hash, format };
    if (this.files) {
      if (!this.present.has(hash)) await this.files.write(nameOf(ref), bytes);
      this.keepUrl(ref, bytes);
    } else {
      const dest = this.fileFor(ref);
      if (!dest.exists) {
        dest.create({ overwrite: true });
        dest.writeSync(bytes);
      }
    }
    this.markPresent(hash, bytes.byteLength, format);
    return { ...ref, size: bytes.byteLength };
  }

  /** Called by the downloader once a file is on disk and verified. */
  markPresent(hash: string, size?: number, format?: StoredFormat): void {
    if (!HASH_NAME.test(hash)) return;
    if (size !== undefined) {
      this.sizeByHash.set(hash, size);
      this.unsized.delete(hash);
    }
    if (this.present.has(hash)) return;
    if (format) this.formatByHash.set(hash, format);
    this.present.add(hash);
    this.versionNow++;
    this.arrivedDuringListing?.add(hash);
    const stored = this.formatByHash.get(hash);
    if (stored) this.queueKeep(hash, stored);
    for (const l of this.listeners) l();
    // New files are what fill a phone that has less room than it says: look again now and then.
    this.recheck();
  }

  onChange(l: () => void): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }
}

let store: Promise<BlobStore> | undefined;
/** The device's one store, opened and listed once; it checks for lost files when the app comes back on screen. */
export function getBlobStore(): Promise<BlobStore> {
  store ??= (async () => {
    // Phones only: the browser's SQLite keeps six files open at most, and the two databases fill them (decisions.md 92).
    const s = new BlobStore(undefined, WEB ? null : getFileLedger());
    await s.init();
    onWake(() => s.recheck());
    return s;
  })().catch((e: unknown) => { store = undefined; throw e; });
  return store;
}
