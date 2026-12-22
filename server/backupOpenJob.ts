import { CLIENT_PROTOCOL_VERSION, MAX_FILE_BYTES, type AnyEvent } from '@langquest-next/core';
import { parseBackupEvents, utf8Decode, type BackupCrypto, type BackupEvents, type BackupPiece, type BackupServerSecret } from '@langquest-next/core/backup';
import { bytesToHex, filesNamedBy } from '@langquest-next/core/nearby';
import { rejectCodeOf } from '@langquest-next/sync';
import { openBackupUpload, type BackupReadable, type OpenedBackup } from '@langquest-next/sync/backup';

/**
 * The backup job's work, apart from where its pieces live (server/backupOpen.ts wires the
 * database and the Worker in): open each uploaded part with the server's backup key, deliver its
 * work, and say what came of it (docs/backup-files-plan.md 6.2).
 *
 * - Signed batches go through the relay as the person who uploaded the file, exactly as a phone
 *   carrying them would send them (apps/web/worker/relay.ts): their language rule, their name on
 *   each refusal, each author's own checks.
 * - Unsigned events go only when the uploader is their author, as that person's push
 *   (`backup_append_events`): anyone can seal a file for the server, since its key is public, so
 *   an unsigned event proves nothing about who wrote it. Someone else's wait for their author.
 * - A file is stored only when an event now on the server names it and the database says the
 *   uploader may carry it for that event (`blob_named_by`, the relay's rule for files). That event
 *   may be one this backup held, or one that had reached the server before (`eventsNaming`): a
 *   phone sends a change before the recordings it names, so a backup often holds the recording
 *   alone. A file no event there names waits, and is counted so.
 *
 * The result holds counts and fixed words, never content. The index's `savedBy` is who saved the
 * backup, not who uploaded it: only the uploader's own unsigned work goes as theirs.
 */

/** One uploaded part, as the job claimed it. */
export interface ClaimedUpload {
  id: string;
  backupId: string;
  part: number;
  uploadedBy: string;
  orgIds: string[];
  sizeBytes: number;
}

/** One event's answer, as `append_events` words it. */
export interface Verdict {
  id: string;
  accepted: boolean;
  reason: string | null;
}

/** The relay's answer for one batch: refused whole, or a verdict for each event it tried. */
export interface BatchAnswer {
  refused?: string;
  verdicts?: Verdict[];
}

/** One relay request, as a phone sends it. */
export interface DeliverBody {
  orgId: string;
  streamId: string;
  clientVersion: number;
  batches: { manifest: string; sig: string; chain: unknown[]; events: AnyEvent[] }[];
}

export interface OpenDeps {
  crypto: BackupCrypto;
  secrets: readonly BackupServerSecret[];
  /** The uploaded file, read at any offset. */
  file(upload: ClaimedUpload): BackupReadable;
  /** One signed batch through the relay, as the uploader (`POST /api/backup-files/:id/deliver`). */
  deliver(upload: ClaimedUpload, body: DeliverBody): Promise<BatchAnswer>;
  /** The uploader's own unsigned events as their push (`backup_append_events`), at most APPEND_EVENTS at a time. */
  append(author: string, events: AnyEvent[], clientVersion: number): Promise<Verdict[]>;
  /** `blob_named_by`: may this person carry the file under this name, because this event, now on the server, names it so? */
  namedBy(name: string, profileId: string, eventId: string): Promise<boolean>;
  /** `backup_file_events`: the events on the server that name each of these files, by hash, at most a few each. */
  eventsNaming(orgId: string, streamId: string, hashes: string[]): Promise<{ hash: string; eventId: string }[]>;
  /** Whether the file store holds this name already. */
  hasFile(name: string): Promise<boolean>;
  /** Puts the file in the store under its name; false when the store refused it (not its hash, too big, a name it does not keep). */
  putFile(name: string, bytes: Uint8Array): Promise<boolean>;
  /** The protocol version the job speaks; CLIENT_PROTOCOL_VERSION unless a test says. */
  clientVersion?: number;
  /** Asked between pieces: true when the job must stop (SIGTERM). */
  shouldStop?(): boolean;
}

/** What one author's work in one language came to. */
export interface AuthorResult {
  orgId: string;
  streamId: string;
  actorId: string;
  /** Appended now. */
  delivered: number;
  /** The server had it already. */
  already: number;
  /** Refused, by a fixed code: append_events' (sync `rejectCodeOf`), or the relay's for a batch refused whole. */
  refused: Record<string, number>;
  /** Someone else's unsigned work: only its author can deliver it. */
  waiting: number;
}

export interface BackupResult {
  byAuthor: AuthorResult[];
  files: {
    stored: number;
    already: number;
    /** No event on the server names it for the uploader: its events were refused, or wait for their author. */
    waiting: number;
    damaged: number;
  };
  /** Events pieces that failed their seal, their hash or their reading. */
  damaged: number;
}

/** A fixed code for a part that could not be opened at all. */
export type OpenFailure = 'no-key' | 'damaged' | 'unfinished' | 'not-a-backup' | 'newer' | 'wrong-password' | 'mismatch';

export type OpenOutcome = { result: BackupResult } | { error: OpenFailure };

/** What `backup_append_events` and `append_events` take at once. */
export const APPEND_EVENTS = 500;
/** How many files `backup_file_events` is asked about at once. */
export const NAMING_FILES = 100;
/** Events that name one file, each asked of the database, before the file counts as waiting. */
const NAMING_TRIES = 5;

/** The job was stopped (SIGTERM) between pieces: what it opened goes back to the queue. */
export class Stopped extends Error {
  override name = 'Stopped';
}

/** The code for a batch the relay refused whole: its words are fixed in relay.ts, but a code keeps the result small and the screen's words in one place. */
function batchRefusalCode(why: string): string {
  if (why === 'you cannot read this language') return 'CANNOT_READ';
  if (why.startsWith('not yet')) return 'NOT_YET';
  return 'BAD_BATCH';
}

/** An events piece, or null when it fails its seal, its hash, its reading, or is not what its index entry says. */
async function eventsOf(opened: OpenedBackup, entry: BackupPiece): Promise<BackupEvents | null> {
  const bytes = await opened.piece(entry);
  const text = bytes ? utf8Decode(bytes) : null;
  if (text === null) return null;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  const piece = parseBackupEvents(value);
  return piece && piece.orgId === entry.orgId && piece.streamId === entry.streamId ? piece : null;
}

const sameIds = (a: readonly string[], b: readonly string[]) => a.length === b.length && [...a].sort().join('\n') === [...b].sort().join('\n');

/** Counts for one part, per author and language. */
class Tally {
  private authors = new Map<string, AuthorResult>();
  files = { stored: 0, already: 0, waiting: 0, damaged: 0 };
  damaged = 0;

  of(orgId: string, streamId: string, actorId: string): AuthorResult {
    const key = `${orgId}\u0000${streamId}\u0000${actorId}`;
    let a = this.authors.get(key);
    if (!a) this.authors.set(key, (a = { orgId, streamId, actorId, delivered: 0, already: 0, refused: {}, waiting: 0 }));
    return a;
  }

  result(): BackupResult {
    const byAuthor = [...this.authors.values()].sort((a, b) => a.orgId.localeCompare(b.orgId) || a.streamId.localeCompare(b.streamId) || a.actorId.localeCompare(b.actorId));
    return { byAuthor, files: { ...this.files }, damaged: this.damaged };
  }
}

const refuse = (a: AuthorResult, code: string) => { a.refused[code] = (a.refused[code] ?? 0) + 1; };

/**
 * Opens the parts of one backup a person uploaded, together, and delivers what each holds:
 * every part's events first, then every part's files, so a file can be stored for an event
 * another part holds. A part that does not open fails alone. Throws `Stopped` when told to stop,
 * and whatever a call to the server threw: delivering again is harmless, since the server answers
 * an event it has as already there.
 */
export async function openUploads(uploads: readonly ClaimedUpload[], deps: OpenDeps): Promise<Map<string, OpenOutcome>> {
  const clientVersion = deps.clientVersion ?? CLIENT_PROTOCOL_VERSION;
  const stopHere = () => { if (deps.shouldStop?.()) throw new Stopped('stopped'); };
  const out = new Map<string, OpenOutcome>();
  const open: { upload: ClaimedUpload; opened: OpenedBackup; tally: Tally }[] = [];
  for (const upload of [...uploads].sort((a, b) => a.part - b.part)) {
    stopHere();
    // A backup file, or a kept folder the browser packed into one.
    const opened = await openBackupUpload(deps.file(upload), deps.crypto, { secrets: deps.secrets });
    if ('error' in opened) {
      out.set(upload.id, { error: opened.error });
      continue;
    }
    // The file must be the one whose head the Worker checked: the same backup, part and organizations.
    const { header } = opened;
    if (header.id !== upload.backupId || header.part !== upload.part || !sameIds(header.orgIds, upload.orgIds)) {
      out.set(upload.id, { error: 'mismatch' });
      continue;
    }
    open.push({ upload, opened, tally: new Tally() });
  }

  // The files each event now on the server names: `org/stream/hash` to the events and the format they give.
  const named = new Map<string, { eventId: string; format?: string }[]>();
  const onServer = (e: AnyEvent) => {
    for (const f of filesNamedBy(e)) {
      const key = `${e.orgId}/${e.streamId}/${f.hash}`;
      named.set(key, [...(named.get(key) ?? []), { eventId: e.id, ...(f.format ? { format: f.format } : {}) }]);
    }
  };
  const count = (tally: Tally, piece: BackupEvents, event: AnyEvent, v: Verdict | undefined, batchRefused?: string) => {
    const a = tally.of(piece.orgId, piece.streamId, event.actorId);
    if (batchRefused !== undefined) refuse(a, batchRefusalCode(batchRefused));
    // The relay leaves out an event its batch's manifest does not name.
    else if (!v) refuse(a, 'NOT_SIGNED');
    else if (v.accepted) {
      if (v.reason === 'duplicate') a.already += 1;
      else a.delivered += 1;
      onServer(event);
    } else refuse(a, rejectCodeOf(v.reason ?? undefined));
  };

  for (const { upload, opened, tally } of open) {
    for (const entry of opened.index.pieces) {
      if (entry.kind !== 'events') continue;
      stopHere();
      const piece = await eventsOf(opened, entry);
      if (!piece) {
        tally.damaged += 1;
        continue;
      }
      const { batch } = piece;
      if (batch) {
        // Every row of the batch, whatever its status on the phone: the relay decides.
        let chain: unknown;
        try {
          chain = JSON.parse(batch.chain);
        } catch {
          chain = null;
        }
        const events = piece.rows.map((r) => r.event);
        const answer: BatchAnswer = Array.isArray(chain)
          ? await deps.deliver(upload, { orgId: piece.orgId, streamId: piece.streamId, clientVersion, batches: [{ manifest: batch.manifest, sig: batch.sig, chain, events }] })
          : { refused: 'not a batch' };
        const verdicts = new Map((answer.verdicts ?? []).map((v) => [v.id, v]));
        for (const e of events) count(tally, piece, e, verdicts.get(e.id), answer.refused);
        continue;
      }
      const own = piece.rows.filter((r) => r.event.actorId === upload.uploadedBy).map((r) => r.event);
      for (const r of piece.rows) if (r.event.actorId !== upload.uploadedBy) tally.of(piece.orgId, piece.streamId, r.event.actorId).waiting += 1;
      for (let at = 0; at < own.length; at += APPEND_EVENTS) {
        const slice = own.slice(at, at + APPEND_EVENTS);
        const verdicts = new Map((await deps.append(upload.uploadedBy, slice, clientVersion)).map((v) => [v.id, v]));
        for (const e of slice) count(tally, piece, e, verdicts.get(e.id) ?? { id: e.id, accepted: false, reason: null });
      }
    }
  }

  // Recordings whose changes this backup does not hold, or whose own were not taken: the server may have the change from before.
  const loose = new Map<string, { orgId: string; streamId: string; hashes: Set<string> }>();
  for (const { opened } of open) {
    for (const { kind, orgId, streamId, hash } of opened.index.pieces) {
      if (kind !== 'file' || named.has(`${orgId}/${streamId}/${hash}`)) continue;
      const at = loose.get(`${orgId}/${streamId}`) ?? { orgId, streamId, hashes: new Set() };
      at.hashes.add(hash);
      loose.set(`${orgId}/${streamId}`, at);
    }
  }
  for (const { orgId, streamId, hashes } of loose.values()) {
    const all = [...hashes];
    for (let at = 0; at < all.length; at += NAMING_FILES) {
      stopHere();
      for (const { hash, eventId } of await deps.eventsNaming(orgId, streamId, all.slice(at, at + NAMING_FILES))) {
        const key = `${orgId}/${streamId}/${hash}`;
        named.set(key, [...(named.get(key) ?? []), { eventId }]);
      }
    }
  }

  for (const { upload, opened, tally } of open) {
    for (const entry of opened.index.pieces) {
      if (entry.kind !== 'file') continue;
      stopHere();
      const name = `${entry.orgId}/${entry.streamId}/${entry.hash}.${entry.format}`;
      const naming = (named.get(`${entry.orgId}/${entry.streamId}/${entry.hash}`) ?? []).filter((n) => n.format === undefined || n.format === entry.format);
      let carried = false;
      for (const n of naming.slice(0, NAMING_TRIES)) {
        if (await deps.namedBy(name, upload.uploadedBy, n.eventId)) {
          carried = true;
          break;
        }
      }
      if (!carried) {
        tally.files.waiting += 1;
        continue;
      }
      if (await deps.hasFile(name)) {
        tally.files.already += 1;
        continue;
      }
      // The store takes no file larger, so no phone keeps one: a piece that says it is larger was not made by the app.
      if (entry.size > MAX_FILE_BYTES) {
        tally.files.damaged += 1;
        continue;
      }
      // Held in memory a file at a time, at most MAX_FILE_BYTES (50 MB), and checked against its name before it goes.
      const chunks: Uint8Array[] = [];
      const whole = await opened.file(entry, async (plain) => { chunks.push(plain); });
      const bytes = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
      let at = 0;
      for (const c of chunks) {
        bytes.set(c, at);
        at += c.length;
      }
      if (!whole || bytes.length !== entry.size || bytesToHex(await deps.crypto.sha256(bytes)) !== entry.hash) {
        tally.files.damaged += 1;
        continue;
      }
      if (await deps.putFile(name, bytes)) tally.files.stored += 1;
      else tally.files.damaged += 1;
    }
    out.set(upload.id, { result: tally.result() });
  }
  return out;
}

/**
 * A file on the Worker read in ranges, one window at a time: the reader asks for a head, a
 * trailer, an index and then each piece in order, so a window of a few megabytes serves most
 * reads with one request.
 */
export function rangeReadable(size: number, fetchRange: (offset: number, length: number) => Promise<Uint8Array>, windowBytes = 8 * 1024 * 1024): BackupReadable {
  let at = 0;
  let held: Uint8Array = new Uint8Array(0);
  return {
    size,
    async read(offset, length) {
      const end = Math.min(size, offset + Math.max(0, length));
      if (offset >= end) return new Uint8Array(0);
      if (offset >= at && end <= at + held.length) return held.subarray(offset - at, end - at);
      const want = Math.min(size - offset, Math.max(end - offset, windowBytes));
      held = await fetchRange(offset, want);
      at = offset;
      if (held.length < end - offset) throw new Error(`backup file: asked for ${end - offset} bytes at ${offset}, got ${held.length}`);
      return held.subarray(0, end - offset);
    }
  };
}
