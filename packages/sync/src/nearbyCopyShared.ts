import { isHash } from '@langquest-next/core';
import { askText, isObject, type CopyAsker } from './nearbyCopyPaging';
import { OfflineError } from './types';

/**
 * The most a `shared` answer may be, and the rows it may hold (review item 9): the Bibles other
 * organizations share in a team's languages are a handful, and each row is a line.
 */
export const COPY_SHARED_MAX_CHARS = 512 * 1024;
export const COPY_SHARED_MAX_COUNT = 200;
const SHARED_FIELD_MAX_CHARS = 256;
const SHARED_DESCRIPTION_MAX_CHARS = 1_000;

/** One row of what another organization shares (`shared_library_items`), as the app keeps it (`library-shared:material`). */
export interface NearbySharedRow {
  org_id: string;
  org_name: string;
  item_id: string;
  kind: string;
  name: string;
  description: string;
  subscribable: boolean;
  version_count: number;
  latest_hash: string;
  updated_hlc: string;
}

/**
 * The Bibles other organizations share that this team reads (2026-11-24, review item 9): a team
 * whose language recommends no Bible of its own reads these, from the list this phone keeps of
 * what others share. A teammate's rows are kept only while this phone has no list from the
 * server, and the documents they name travel as the language's own do.
 */
export interface NearbyShared {
  /** The shared Bibles this language reads, by document hash: those in the team's languages, and any not held here to tell. */
  hashes(): Promise<readonly string[]>;
  /** The rows behind them, for a teammate. */
  rows(): Promise<readonly NearbySharedRow[]>;
  /** What this phone keeps came from the server, whose word no teammate's improves: then nothing is asked. */
  fromServer(): Promise<boolean>;
  /** Keep a teammate's rows where this phone has none for that item; what it has stays. */
  keep(rows: readonly NearbySharedRow[]): Promise<void>;
  /** A read or keep that threw: the app notes it in its diagnostics, and the rows are left for another session. */
  failed?(err: unknown): void;
}

/** The shared Bibles' hashes a walk adds (`docsThisLanguageUses`' `shared`); none when the phone keeps no list or it cannot be read. */
export async function sharedHashesOf(shared: NearbyShared | undefined): Promise<readonly string[]> {
  if (!shared) return [];
  try {
    return (await shared.hashes()).filter(isHash).slice(0, COPY_SHARED_MAX_COUNT);
  } catch (err) {
    shared.failed?.(err);
    return [];
  }
}

export const sharedText = (rows: readonly NearbySharedRow[]): string => {
  const out: NearbySharedRow[] = [];
  let chars = 2;
  for (const row of rows) {
    const size = JSON.stringify(row).length + 1;
    if (out.length >= COPY_SHARED_MAX_COUNT || chars + size > COPY_SHARED_MAX_CHARS) break;
    out.push(row);
    chars += size;
  }
  return JSON.stringify(out);
};

/** A teammate's `shared` answer: only rows of the form the app keeps, of material, naming a document by hash, within bounds. Anything else is dropped. */
export function parseShared(text: string): NearbySharedRow[] {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return []; }
  if (!Array.isArray(raw)) return [];
  const field = (v: unknown, max = SHARED_FIELD_MAX_CHARS): v is string => typeof v === 'string' && v.length <= max;
  const out: NearbySharedRow[] = [];
  for (const r of raw.slice(0, COPY_SHARED_MAX_COUNT) as unknown[]) {
    if (!isObject(r)) continue;
    const { org_id, org_name, item_id, kind, name, description, subscribable, version_count, latest_hash, updated_hlc } = r;
    if (!field(org_id) || !org_id || !field(org_name) || !field(item_id) || !item_id || kind !== 'material' || !field(name)
      || !field(description, SHARED_DESCRIPTION_MAX_CHARS) || typeof subscribable !== 'boolean' || !Number.isInteger(version_count)
      || !isHash(latest_hash) || !field(updated_hlc)) continue;
    out.push({ org_id, org_name, item_id, kind, name, description, subscribable, version_count: version_count as number, latest_hash, updated_hlc });
  }
  return out;
}

/**
 * Ask a teammate for the rows of the Bibles other organizations share that this team reads, and keep
 * them (`copy-shared`, 2026-11-24, review item 9), before the documents, so the list the documents
 * are asked from names them. Nothing is asked when this phone's list came from the server. Answers
 * how many rows came. A dropped link throws; any other failure, this phone's own store's among
 * them, answers 0 and is told to `shared.failed`.
 */
export async function takeShared(asker: CopyAsker, shared: NearbyShared): Promise<number> {
  try {
    if (await shared.fromServer()) return 0;
    const got = parseShared(await askText(asker, { part: 'shared' }, COPY_SHARED_MAX_CHARS));
    if (got.length > 0) await shared.keep(got);
    return got.length;
  } catch (err) {
    if (err instanceof OfflineError) throw err;
    try { shared.failed?.(err); } catch { /* the rows wait for another session */ }
    return 0;
  }
}
