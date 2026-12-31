import { createHash } from 'node:crypto';
import { blobKey, type LostFile, type SecondCopyAnswer } from '@langquest-next/sync/server';
import { B2Error, type B2File, type B2Store } from './b2';
import { errorClassOf } from './jobRuns';

/**
 * The second copy of the recordings (docs/blobs.md, The second copy;
 * docs/decisions/2026-12-29-a-second-copy-of-the-recordings-at-backblaze.md): what R2 holds and Backblaze does not is
 * copied there, and nothing is ever deleted there. Both sides are read in the order of their names and walked side by
 * side, a page of each in memory, so 1.2 million names cost no more memory than two thousand. No list of what was
 * copied is kept: the bucket itself is the list, so a run cut short leaves nothing to repair and the next goes on.
 */

/** `<org>/<stream>/<sha256>.<ext>`: a recording or a guide's file. Exports, uploaded backups, requests' files and tutorial films, which the same bucket holds, are not copied: each is deleted after a while or can be made again. */
const COPIED = /^[^/]+\/[^/]+\/([0-9a-f]{64})\.([a-z0-9]{2,5})$/;
export const hashOf = (key: string): string | null => COPIED.exec(key)?.[1] ?? null;

/** Where the files are read from: R2, through the app's Worker. */
export interface FirstCopy {
  pages(prefix?: string): AsyncGenerator<B2File[]>;
  get(key: string): Promise<Uint8Array>;
}

export interface CopyReport {
  /** Files in R2 that belong in the second copy. */
  objects: number;
  /** Of them, already at Backblaze when the run came to them. */
  there: number;
  copied: number;
  copiedBytes: number;
  /** Not copied yet: the run's time was up. The next run goes on. */
  left: number;
  /** Could not be read or stored after their retries; the next run tries again. */
  failed: number;
  /** R2's bytes do not hash to their name. Never copied. */
  corrupt: number;
  /** Files read back from Backblaze and hashed, and those whose bytes were wrong or could not be read. */
  readBack: number;
  readBackBad: number;
  /** At Backblaze but not in R2: what a restore would bring back (server/secondCopyRestore.ts). */
  onlyThere: number;
}
export const emptyReport = (): CopyReport => ({ objects: 0, there: 0, copied: 0, copiedBytes: 0, left: 0, failed: 0, corrupt: 0, readBack: 0, readBackBad: 0, onlyThere: 0 });

export interface CopyOptions {
  report?: CopyReport;
  /** No new file is copied once this says so; the walk goes on and counts what is left. */
  timeUp?: () => boolean;
  /** Stop everything (SIGTERM). */
  shouldStop?: () => boolean;
  atOnce?: number;
  /** Bytes in memory at once: a guide's film is up to 50 MB. */
  maxBytes?: number;
  /** How many files to read back at the end. */
  samples?: number;
  random?: () => number;
  log?: (line: string) => void;
}

export const AT_ONCE = 48;
export const MAX_BYTES_AT_ONCE = 512 * 1024 * 1024;
export const SAMPLES = 25;
/** So many failures in a row mean one side is down, not that these files are bad. */
export const GIVE_UP_AFTER = 100;

export const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const order = (a: string, b: string) => Buffer.compare(Buffer.from(a), Buffer.from(b));

/** One side's names, and a check that they come in order: out of order, the walk would miss files without a word. */
async function* inOrder(side: string, pages: AsyncGenerator<B2File[]>): AsyncGenerator<B2File> {
  let before: string | null = null;
  for await (const page of pages) {
    for (const file of page) {
      if (before !== null && order(before, file.key) >= 0) throw Object.assign(new Error(`${side} listed its files out of order`), { name: 'second_copy_order' });
      before = file.key;
      yield file;
    }
  }
}

/** Both sides at once: each name with the size it has on either. */
export async function* sideBySide(first: AsyncGenerator<B2File[]>, second: AsyncGenerator<B2File[]>): AsyncGenerator<{ key: string; first: number | null; second: number | null }> {
  const a = inOrder('R2', first);
  const b = inOrder('Backblaze', second);
  let [x, y] = await Promise.all([a.next(), b.next()]);
  while (!x.done || !y.done) {
    const by = x.done ? 1 : y.done ? -1 : order(x.value.key, y.value.key);
    if (by === 0) {
      yield { key: x.value!.key, first: x.value!.size, second: y.value!.size };
      [x, y] = await Promise.all([a.next(), b.next()]);
    } else if (by < 0) {
      yield { key: x.value!.key, first: x.value!.size, second: null };
      x = await a.next();
    } else {
      yield { key: y.value!.key, first: null, second: y.value!.size };
      y = await b.next();
    }
  }
}

/** Runs work a few at a time, within a number of bytes. `add` waits for room; the first error `run` throws ends it. */
export function pool(atOnce: number, maxBytes: number) {
  const going = new Set<Promise<void>>();
  let bytes = 0;
  let error: { e: unknown } | null = null;
  const settle = () => { if (error) throw error.e; };
  return {
    async add(size: number, run: () => Promise<void>) {
      settle();
      while (going.size > 0 && (going.size >= atOnce || bytes + size > maxBytes)) {
        await Promise.race(going);
        settle();
      }
      bytes += size;
      const p: Promise<void> = run().catch((e: unknown) => { error ??= { e }; }).finally(() => { bytes -= size; going.delete(p); });
      going.add(p);
    },
    async done() {
      await Promise.all(going);
      settle();
    }
  };
}

const MIME: Readonly<Record<string, string>> = {
  wav: 'audio/wav', m4a: 'audio/mp4', mp3: 'audio/mpeg', ogg: 'audio/ogg', aac: 'audio/aac',
  jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', mp4: 'video/mp4', webm: 'video/webm'
};

/** One pass: copies what is missing, then reads some files back. Throws when one side cannot be listed, Backblaze refuses the account, or everything fails; `report` then holds what was done. */
export async function copyRecordings(first: FirstCopy, second: B2Store, o: CopyOptions = {}): Promise<CopyReport> {
  const r = o.report ?? emptyReport();
  const stop = () => o.shouldStop?.() === true;
  const random = o.random ?? Math.random;
  const samples = o.samples ?? SAMPLES;
  const work = pool(o.atOnce ?? AT_ONCE, o.maxBytes ?? MAX_BYTES_AT_ONCE);
  let failedInARow = 0;

  // Every file that is there has the same chance to be read back, however many there are.
  const picked: string[] = [];
  let seen = 0;
  const mayPick = (key: string) => {
    seen += 1;
    if (picked.length < samples) picked.push(key);
    else {
      const at = Math.floor(random() * seen);
      if (at < samples) picked[at] = key;
    }
  };

  const copy = async (key: string) => {
    try {
      const bytes = await first.get(key);
      if (sha256(bytes) !== hashOf(key)) {
        r.corrupt += 1;
        return;
      }
      await second.put(key, bytes, MIME[COPIED.exec(key)![2]!] ?? 'application/octet-stream');
      r.copied += 1;
      r.copiedBytes += bytes.length;
      failedInARow = 0;
      mayPick(key);
      if (r.copied % 10_000 === 0) o.log?.(`${r.copied} files copied, ${Math.round(r.copiedBytes / 1e9)} GB`);
    } catch (e) {
      r.failed += 1;
      failedInARow += 1;
      // A cap on the account, or a side that is down: every next file would fail as well.
      if ((e instanceof B2Error && e.capped) || failedInARow >= GIVE_UP_AFTER) throw e;
    }
  };

  for await (const f of sideBySide(first.pages(), second.pages())) {
    if (stop()) break;
    if (hashOf(f.key) === null) continue;
    if (f.first === null) {
      r.onlyThere += 1;
      continue;
    }
    r.objects += 1;
    if (f.second === f.first) {
      r.there += 1;
      mayPick(f.key);
    } else if (o.timeUp?.()) r.left += 1;
    else await work.add(f.first, () => copy(f.key));
  }
  await work.done();

  for (const key of picked) {
    if (stop()) break;
    r.readBack += 1;
    const good = await second.get(key).then((bytes) => sha256(bytes) === hashOf(key), () => false);
    if (!good) r.readBackBad += 1;
  }
  return r;
}

/** What `diag.job_runs` keeps of a run: numbers alone, never a name. */
export const countsOf = (r: CopyReport): Record<string, number> => ({
  objects: r.objects, there: r.there, copied: r.copied, copied_mb: Math.round(r.copiedBytes / 1e6), left: r.left, failed: r.failed,
  corrupt: r.corrupt, read_back: r.readBack, read_back_bad: r.readBackBad, only_there: r.onlyThere
});

/** `ok` only when every file has its second copy and each one read back was right. */
export const outcomeOf = (r: CopyReport, error: unknown, stopped: boolean): 'ok' | 'partial' | 'error' =>
  error !== undefined ? (r.copied > 0 ? 'partial' : 'error') : stopped || r.left > 0 || r.failed > 0 || r.corrupt > 0 || r.readBackBad > 0 ? 'partial' : 'ok';

export interface RestoreReport { missing: number; restored: number; failed: number; bytes: number }

/** R2 as files are put back into it: through the app's Worker, which checks and confirms each as it does a phone's upload. */
type PutBack = Pick<FirstCopy, 'pages'> & { put(key: string, bytes: Uint8Array): Promise<void> };

/** Backblaze's bytes do not hash to their name: it has no good copy of the file. */
class BadCopy extends Error {}

/** Puts one file from Backblaze into R2, its bytes checked against its name first; `to` when R2 wants it in another format. Answers its size. */
async function putBack(first: Pick<PutBack, 'put'>, second: B2Store, key: string, to = key): Promise<number> {
  const bytes = await second.get(key);
  if (sha256(bytes) !== hashOf(key)) throw new BadCopy('its bytes do not hash to its name');
  await first.put(to, bytes);
  return bytes.length;
}

/** So many files in a row with no answer mean that Backblaze or the Worker is down: each waits about two minutes (server/b2.ts), and a night of them would take hours. */
const NO_ANSWERS = 3;

/**
 * How the nightly check of R2 (server/reconcileJob.ts) asks Backblaze for a file R2 lost, and puts it back
 * (docs/decisions/2026-12-31-a-lost-recording-comes-back-from-the-second-copy-first.md). It answers `none`, after which
 * phones are asked for the file, only on Backblaze's own word: it lists no file of that name, or its bytes are wrong.
 * A refused key, a cap on the account, or either side down is `no answer`; at a cap, or after a few in a row, it asks
 * nothing more. It signs in at the first lost file, so on most nights not at all. `log` gets no names.
 */
export function askSecondCopy(first: Pick<PutBack, 'put'>, signIn: () => Promise<B2Store>, log: (line: string) => void): (file: LostFile) => Promise<SecondCopyAnswer> {
  let store: Promise<B2Store> | undefined;
  let inARow = 0;
  let over = false;
  return async ({ orgId, streamId, hash, format }) => {
    if (over) return 'no answer';
    try {
      const second = await (store ??= signIn());
      const there: string[] = [];
      for await (const page of second.pages(`${orgId}/${streamId}/${hash}.`)) there.push(...page.map((f) => f.key).filter((key) => hashOf(key) === hash));
      const named = format ? blobKey(orgId, streamId, hash, format) : undefined;
      // Under the log's name first; the same bytes may be there under another format too (`repairFormats`).
      there.sort((a, b) => Number(b === named) - Number(a === named));
      let size: number | undefined;
      for (const key of there) {
        size = await putBack(first, second, key, named).catch((e: unknown) => { if (e instanceof BadCopy) return undefined; throw e; });
        if (size !== undefined) break;
      }
      inARow = 0;
      return size === undefined ? 'none' : { size };
    } catch (e) {
      inARow += 1;
      over ||= (e instanceof B2Error && e.capped) || inARow >= NO_ANSWERS;
      log(`no answer from the second copy: ${errorClassOf(e)}${over ? '; it is not asked again in this run' : ''}`);
      return 'no answer';
    }
  };
}

/** The way back: files Backblaze has and R2 does not, put into R2. Without `apply` it only counts them. */
export async function restoreRecordings(
  first: PutBack, second: B2Store, o: { apply: boolean; prefix?: string; atOnce?: number }
): Promise<RestoreReport> {
  const r: RestoreReport = { missing: 0, restored: 0, failed: 0, bytes: 0 };
  const work = pool(o.atOnce ?? 16, MAX_BYTES_AT_ONCE);
  for await (const f of sideBySide(first.pages(o.prefix), second.pages(o.prefix))) {
    if (f.first !== null || hashOf(f.key) === null) continue;
    r.missing += 1;
    r.bytes += f.second!;
    if (!o.apply) continue;
    await work.add(f.second!, async () => {
      try {
        await putBack(first, second, f.key);
        r.restored += 1;
      } catch (e) {
        r.failed += 1;
        console.error(`not restored: ${f.key}: ${e instanceof Error ? e.message : String(e)}`);
      }
    });
  }
  await work.done();
  return r;
}
