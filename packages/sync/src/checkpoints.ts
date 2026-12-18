import type { LanguageState, Snapshot } from '@langquest-next/core';
import type { FillRows, KeptFill } from './keptFill';
import { SnapshotRows, SPLIT_MAPS } from './keptLanguage';
import { stateSplitter } from './stateSplit';
import { OfflineError, type EventStore, type KeptRecord, type WriteBatch } from './types';

/**
 * The local checkpoint of a language kept on disk is not the whole language:
 * its passages' records are in the phone's `kept_rows` (decisions.md 143). It is
 * tagged `reducerVersion * 100 + KEPT_CHECKPOINT_FORMAT`, which no build that
 * holds the whole checkpoint matches, so such a build (an update rolled back)
 * drops it with the stream's cursor, as for another reducer (decisions.md 110),
 * and takes the server's snapshot, instead of reading it as the whole
 * language and saving that. Raise the format whenever what a kept checkpoint
 * leaves out changes (the server's cut, option F, does); server snapshots keep
 * the plain reducer version.
 */
export const KEPT_CHECKPOINT_FORMAT = 2;

/**
 * Kept formats this build reads. 1 (decision 143): every passage's rows are
 * on disk. 2 (decision 147): some passages' rows may still be on the server,
 * and the fill's record (`fill:<org>/<stream>`) says which; a build that
 * reads only format 1 would take such a checkpoint for the whole language.
 */
const KEPT_FORMATS_READ: readonly number[] = [1, 2];

/** The version a kept language's local checkpoint carries, for this reducer. */
export function keptCheckpointVersion(reducerVersion: number, format = KEPT_CHECKPOINT_FORMAT): number {
  return reducerVersion * 100 + format;
}

/** Kept records written per commit while a snapshot is read: bounded memory, few transactions. */
const KEPT_ROWS_PER_COMMIT = 2_000;

/** The meta row that marks a stream's checkpoint as a teammate's starting copy, until the server's first download replaces it. */
export function startingCopyKey(orgId: string, streamId: string): string {
  return `startingCopy:${orgId}/${streamId}`;
}

/**
 * Does this store hold a teammate's starting copy of the stream, with no client open (2026-11-24,
 * review item 26)? The app holds over-the-air updates while one is held, since a build with
 * another reducer cannot read it and offline only a teammate could give it again.
 */
export async function startingCopyHeldIn(store: Pick<EventStore, 'meta'>, orgId: string, streamId: string): Promise<boolean> {
  return !!(await store.meta(startingCopyKey(orgId, streamId)));
}

/**
 * A stream's local checkpoint as the store keeps it (PLAN.md invariant 10): its rows, its seq beside it, and
 * which tags this client reads. Cold start takes the server's; afterwards the device rolls its own.
 */
export class Checkpoints {
  /** What this client's local checkpoint is tagged with: the reducer version, or a kept language's format (`keptCheckpointVersion`). */
  readonly version: number;

  constructor(
    private readonly host: {
      store: EventStore; orgId: string; streamId: string; reducerVersion: number; keptOnDisk: boolean; keptFormat: number | undefined;
      /** The client's writer (`SyncClient.commit`). */
      commit(batch: WriteBatch): Promise<void>;
    }
  ) {
    this.version = host.keptOnDisk ? keptCheckpointVersion(host.reducerVersion, host.keptFormat) : host.reducerVersion;
  }

  snapshotKey(): string {
    return `snapshot:${this.host.orgId}/${this.host.streamId}`;
  }

  /**
   * The checkpoint's reducer version and seq (`12:4810`), kept beside it in
   * the same commit, so a sync learns the seq without parsing the whole
   * language (performance-audit.md item 3). '' when there is no checkpoint.
   */
  snapshotSeqKey(): string {
    return `snapshotSeq:${this.host.orgId}/${this.host.streamId}`;
  }

  /** What writes a checkpoint: the snapshot and, beside it, its seq; and how long the snapshot's text is, for diagnostics. */
  snapshotMeta(given: Snapshot, stateText?: string): { meta: Record<string, string>; chars: number } {
    // Every local checkpoint carries this client's tag: a kept language's format, not the server's reducer version (`readable`).
    const snap = given.reducerVersion === this.version ? given : { ...given, reducerVersion: this.version };
    // `stateText` is `snap.state` as the server sent it: the row is built around it, byte for byte what
    // `JSON.stringify(snap)` writes, without serializing the language again.
    const text = stateText === undefined
      ? JSON.stringify(snap)
      : `{"orgId":${JSON.stringify(snap.orgId)},"streamId":${JSON.stringify(snap.streamId)},"reducerVersion":${snap.reducerVersion},"serverSeq":${snap.serverSeq},"state":${stateText}}`;
    return { meta: { [this.snapshotKey()]: text, [this.snapshotSeqKey()]: `${snap.reducerVersion}:${snap.serverSeq}` }, chars: text.length };
  }

  /**
   * Can this client read a local checkpoint tagged `version`? Its own tag; and, for a language kept on
   * disk, a whole checkpoint of the same reducer, written before the language was kept on disk (or by a
   * build rolled back to), which `refold` moves onto disk the first time it opens.
   */
  readable(version: number): boolean {
    if (version === this.version) return true;
    if (!this.host.keptOnDisk) return false;
    // A whole checkpoint of this reducer, or a kept one of a format this build reads (a format-1 one is filled).
    return version === this.host.reducerVersion || KEPT_FORMATS_READ.some((f) => f <= (this.host.keptFormat ?? KEPT_CHECKPOINT_FORMAT) && version === keptCheckpointVersion(this.host.reducerVersion, f));
  }

  /**
   * Was a checkpoint with this tag written by a build that held the whole language in memory? Such a
   * one carries the plain reducer version; every checkpoint a language kept on disk writes, its own
   * and a teammate's starting copy alike, carries a kept format (`keptCheckpointVersion`), and holds
   * besides the shared language only entries whose passage could not be found yet.
   */
  whole(version: number): boolean {
    return version === this.host.reducerVersion;
  }

  /** The local checkpoint's seq, or null when there is none for this reducer. */
  async checkpointSeq(): Promise<number | null> {
    const kept = await this.host.store.meta(this.snapshotSeqKey());
    if (kept === undefined) {
      // A checkpoint from an app that did not keep the seq: read it once, keep the seq.
      const raw = await this.host.store.meta(this.snapshotKey());
      if (!raw) return null;
      const snap = JSON.parse(raw) as Snapshot;
      await this.host.commit({ meta: { [this.snapshotSeqKey()]: `${snap.reducerVersion}:${snap.serverSeq}` } });
      return this.readable(snap.reducerVersion) ? snap.serverSeq : null;
    }
    const [version, seq] = kept.split(':');
    return kept !== '' && this.readable(Number(version)) ? Number(seq) : null;
  }

  minSnapshotKey(): string {
    return `snapshotMinSeq:${this.host.orgId}/${this.host.streamId}`;
  }

  /** The local checkpoint, whichever reducer wrote it. */
  async storedCheckpoint(): Promise<Snapshot | null> {
    const raw = await this.host.store.meta(this.snapshotKey());
    return raw ? (JSON.parse(raw) as Snapshot) : null;
  }

  async localSnapshot(): Promise<Snapshot | null> {
    const snap = await this.storedCheckpoint();
    return snap && this.readable(snap.reducerVersion) ? snap : null;
  }
}

/** A server snapshot's pieces, kept in the store while it downloads, so a link that drops resumes from those here. */
export class SnapshotPieces {
  constructor(
    private readonly host: {
      store: EventStore; orgId: string; streamId: string;
      /** A write past the client's writer (`SyncClient.storeWrite`): pieces are bookkeeping, not state. */
      write(batch: WriteBatch): Promise<void>;
    }
  ) {}

  /** Index of saved pieces: which snapshot (seq and reducer version) they belong to and how many there are. */
  chunkKey(): string {
    return `snapchunks:${this.host.orgId}/${this.host.streamId}`;
  }

  /** One piece, stored on its own so saving piece N never rewrites pieces 0..N-1. */
  chunkPieceKey(serverSeq: number, index: number): string {
    return `${this.chunkKey()}:${serverSeq}:${index}`;
  }

  /**
   * Which of a snapshot's pieces are saved here, from one read of their keys: their text is not read (LAN-524).
   * A language kept on disk reads the text once, after the last piece comes (`readKept`).
   */
  async heldPieces(serverSeq: number, chunks: number): Promise<Set<number>> {
    const prefix = `${this.chunkKey()}:${serverSeq}:`;
    const held = new Set<number>();
    for (const key of await this.host.store.metaKeysHeld(prefix)) {
      const rest = key.slice(prefix.length);
      const i = Number(rest);
      if (/^\d+$/.test(rest) && i < chunks) held.add(i);
    }
    return held;
  }

  /** Forget pieces kept from a whole-snapshot download. */
  async dropChunks(): Promise<void> {
    try {
      const parsed = JSON.parse((await this.host.store.meta(this.chunkKey())) || '{}') as { seq?: number; chunks?: number };
      if (typeof parsed.seq === 'number' && typeof parsed.chunks === 'number') await this.clearChunks({ seq: parsed.seq, chunks: parsed.chunks });
    } catch { /* nothing to clear */ }
    await this.host.write({ meta: { [this.chunkKey()]: '' } });
  }

  /** Where a fresh snapshot's kept records are written until its checkpoint switches to them. */
  incomingStream(): string {
    return `${this.host.streamId}#incoming`;
  }

  /**
   * Read a downloaded snapshot back one piece at a time, writing each
   * passage's records and the file verdicts to disk as they pass
   * (decisions.md 143). Returns what the whole language shares, which is
   * what memory keeps. The records go under a stream id of their own, and
   * the checkpoint that follows moves them in, so a phone that dies part-way
   * still has the language it had.
   */
  async readKept(serverSeq: number, chunks: number, streamId: string): Promise<LanguageState> {
    const incoming = { orgId: this.host.orgId, streamId };
    await this.host.write({ kept: { ...incoming, clear: true } });
    let rows: KeptRecord[] = [];
    const placing = new SnapshotRows();
    const splitter = stateSplitter(SPLIT_MAPS, (map, id, json) => { rows.push(...placing.entry(map, id, json)); });
    for (let i = 0; i < chunks; i++) {
      const text = await this.host.store.meta(this.chunkPieceKey(serverSeq, i));
      if (!text) throw new Error(`snapshot piece ${i} of ${chunks} is missing`);
      splitter.push(text);
      if (rows.length >= KEPT_ROWS_PER_COMMIT) {
        await this.host.write({ kept: { ...incoming, upsert: rows } });
        rows = [];
      }
    }
    const lite = JSON.parse(splitter.end()) as LanguageState;
    // What waited for what it hangs on finds its passage now; what has none stays with the language.
    rows.push(...placing.end(lite));
    for (let i = 0; i < rows.length; i += KEPT_ROWS_PER_COMMIT) await this.host.write({ kept: { ...incoming, upsert: rows.slice(i, i + KEPT_ROWS_PER_COMMIT) } });
    return lite;
  }

  async clearChunks(index: { seq: number; chunks: number }): Promise<void> {
    const meta: Record<string, string> = {};
    for (let i = 0; i < index.chunks; i++) meta[this.chunkPieceKey(index.seq, i)] = '';
    if (index.chunks > 0) await this.host.write({ meta });
  }
}

/**
 * Whether a stream's checkpoint is a teammate's starting copy (docs/nearby-sync-plan.md 14.1), and whether the stream
 * was downloaded to the server's newest. A newcomer with no server takes a teammate's checkpoint as its own, with the
 * cursor at 0 and a marker, until the server's first download replaces it.
 */
export class CopyMark {
  /** A teammate's starting copy is this client's checkpoint (`startingCopy:` row); null until read. */
  private copyHeld: boolean | null = null;

  constructor(
    private readonly host: {
      store: EventStore; orgId: string; streamId: string; fill: KeptFill | null;
      /** `nearbyClaimed:<org>/<stream>`: claims resume above a copy's seq. */
      claimedKey: string;
    }
  ) {}

  /** What `heldCopy` last set; null until read. */
  get held(): boolean | null {
    return this.copyHeld;
  }

  copyKey(): string {
    return startingCopyKey(this.host.orgId, this.host.streamId);
  }

  /**
   * `downloaded:<org>/<stream>` (2026-11-24, review item 27): '1' once a pull here reached the
   * server's newest since the cursor last went back to 0, '0' from the start of a download from 0
   * (and while a starting copy is held) until then. Absent on a stream from a build before it,
   * which reads as downloaded once it holds anything from the server, as that build gave copies.
   */
  downloadedKey(): string {
    return `downloaded:${this.host.orgId}/${this.host.streamId}`;
  }

  /** `copyLost:<org>/<stream>`: '1' when a checkpoint another reducer could not read was a teammate's starting copy (review item 26). */
  copyLostKey(): string {
    return `copyLost:${this.host.orgId}/${this.host.streamId}`;
  }

  /** Has this stream been downloaded right up to the server's newest (`downloadedKey`)? */
  async downloadedHere(): Promise<boolean> {
    const mark = await this.host.store.meta(this.downloadedKey());
    if (mark === '1') return true;
    if (mark === '0') return false;
    // A build before the mark: anything from the server counts, as it did then.
    return (await this.host.store.cursor(this.host.orgId, this.host.streamId)) > 0;
  }

  /** While a copy is held, a fill reads only a teammate's link: never the server, whose rows would join a stand-in. */
  readonly noCopyRows: FillRows = () => Promise.reject(new OfflineError('a starting copy fills only from a teammate'));

  heldCopy(held: boolean): void {
    this.copyHeld = held;
    this.host.fill?.rowsFrom(held ? this.noCopyRows : null);
  }

  async holdsStartingCopy(): Promise<boolean> {
    if (this.copyHeld === null) this.heldCopy(!!(await this.host.store.meta(this.copyKey())));
    return this.copyHeld!;
  }

  /**
   * What a commit that replaces this stream's checkpoint writes about a starting copy: the marker
   * cleared, and while one is held, `nearbyClaimed` at the new cursor. A copy's seq is only what a
   * teammate said, so a forged one would otherwise hold claims above the server's head for good.
   */
  async copyGone(cursor: number): Promise<Record<string, string>> {
    return { [this.copyKey()]: '', ...((await this.holdsStartingCopy()) ? { [this.host.claimedKey]: String(cursor) } : {}) };
  }
}
