/**
 * The pass that works out how much each library document brings with it
 * (docs/offline-content-plan.md section 5, migration
 * 20261211190000_library_document_sizes.sql): for documents with no size yet,
 * core's `documentSizeOf`, with the size of each file the document names
 * without one looked up in the file store. Every ten minutes the Worker runs
 * up to `RUN_BATCHES` batches one after another (`sizeLibraryRun`,
 * apps/web/worker/index.ts) and counts what is left (`documentsLeft`);
 * `npm run library:sizes` runs them until nothing is left, without the file
 * store.
 */
import { contentFilesOf, documentSizeOf, isHash, SIZES_VERSION, validateDoc, type ContentFile, type DocumentSize, type LibraryDoc } from '@langquest-next/core';
import type { SupabaseClient } from '@supabase/supabase-js';
import { DbError } from './dbError';

export interface SizeDeps {
  /** The size of a file in the store by its key (`<org>/_org/<hash>.<ext>`), or undefined when it is not there. */
  head?: (key: string) => Promise<number | undefined>;
  /** Look-ups in the file store one run may make (`RUN_LOOKUPS`). */
  maxLookups?: number;
  /** Look-ups this run made before this batch: the run's first document alone may go past `maxLookups`. */
  spent?: number;
  /** Documents one batch takes. */
  limit?: number;
}

/**
 * Batches one Worker run takes, one after another. A batch is 60 documents and at most about 8 MB of their text
 * (`library_documents_unsized`), and its text is let go before the next is read, so a run never holds more than one.
 * Thirty take about 1,800 documents a run, 259,000 a day, when their files name their sizes. Reading and sizing a
 * batch took about 20 ms of CPU a MB of text on a Mac (2026-12-15), so thirty full ones take about 5 s, well inside
 * the 30 s a Worker run on a ten-minute schedule may use by default (developers.cloudflare.com/workers/platform/limits)
 * on a slower CPU too.
 *
 * For now only: three times the run's usual 10, while the library is sized for the first time (Carl, 2026-12-15:
 * within the Worker's config as it is). Once the job runs' `documentsLeft` stays near 0, put it back to 10, and
 * `RUN_LOOKUPS` to 4,000.
 */
export const RUN_BATCHES = 30;

/**
 * Look-ups in the file store one run makes at most. Cloudflare lets a paid Worker's run make 10,000 calls, R2's
 * included (developers.cloudflare.com/workers/platform/limits, 2026-12-15), and apps/web/wrangler.jsonc does not
 * change that. 9,000 leaves 1,000 for the run's other parts: the import checks (one call for each language or entry
 * of up to five sources), a poke for each organization, timings, and two database calls a batch here. A document
 * whose files name no size takes about 20 (2026-12-15), so a run sizes about 450 of them. At `LOOKUPS_AT_ONCE`,
 * about 0.2 s each, 9,000 take about five minutes, inside the ten before the next run and the 15 a scheduled run
 * may take. For now only, as `RUN_BATCHES` says: the usual is 4,000.
 */
export const RUN_LOOKUPS = 9_000;

/** A document's look-ups in flight at once: a Worker keeps six connections open at a time and queues the rest. */
export const LOOKUPS_AT_ONCE = 6;

/** The organization LangQuest publishes its library under: where its copies of files are kept (apps/web/worker/blobs.ts). */
const LIBRARY_ORG = 'langquest';

interface Unsized { hash: string; body: string; bytes: number; orgs: string[] | null }

/** A document's size where its body does not read: its own bytes, under no type, so the pass does not take it again. */
const unread = (bytes: number): DocumentSize => ({ v: SIZES_VERSION, type: 'setup', text: Math.max(0, bytes), files: [] });

/** Runs `f` on each item, at most `n` at a time. */
async function eachAtMost<T>(items: readonly T[], n: number, f: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) await f(items[next++]!);
  }));
}

/** The document a body holds, or null when it is not one this build reads. */
function docOf(body: string): LibraryDoc | null {
  try {
    const doc = JSON.parse(body) as unknown;
    return validateDoc(doc) === null ? (doc as LibraryDoc) : null;
  } catch {
    return null;
  }
}

/** The keys a file may be under: each organization that reads the document, then LangQuest's copy. */
export function fileKeys(file: ContentFile, orgs: readonly string[]): string[] {
  if (!isHash(file.hash) || !file.format) return [];
  return [...new Set([...orgs, LIBRARY_ORG])].map((org) => `${org}/_org/${file.hash}.${file.format}`);
}

/**
 * Work out one batch. Returns how many documents it sized, how many of those did not read, how
 * many it left for the next run (it ran out of look-ups), the look-ups it made and the files they found.
 */
export async function sizeLibraryDocuments(
  sb: SupabaseClient, deps: SizeDeps = {}
): Promise<{ sized: number; unread: number; left: number; lookups: number; found: number }> {
  const { data, error } = await sb.rpc('library_documents_unsized', { p_v: SIZES_VERSION, p_limit: deps.limit ?? 60 });
  if (error) throw new DbError('library_documents_unsized', error.code, `library_documents_unsized: ${error.message}`);
  const todo = (data ?? []) as Unsized[];
  const rows: { hash: string; v: number; sizes: DocumentSize }[] = [];
  const maxLookups = deps.maxLookups ?? RUN_LOOKUPS;
  const spent = deps.spent ?? 0;
  let lookups = 0;
  let foundFiles = 0;
  let notRead = 0;
  let left = 0;
  for (const d of todo) {
    const doc = docOf(d.body);
    if (!doc) {
      notRead += 1;
      rows.push({ hash: d.hash, v: SIZES_VERSION, sizes: unread(d.bytes) });
      continue;
    }
    // The files the document names without a size, each looked up where it may be kept, its places one after
    // another and `LOOKUPS_AT_ONCE` files at a time.
    const found = new Map<string, number>();
    const head = deps.head;
    if (head) {
      const missing = documentSizeOf(doc, d.bytes).files.some((p) => p.unsized > 0);
      if (missing) {
        const wanted = contentFilesOf(doc).filter((f) => f.bytes === undefined && isHash(f.hash));
        if (spent + lookups + wanted.length * 2 > maxLookups && (rows.length > 0 || spent > 0)) { left = todo.length - rows.length; break; }
        await eachAtMost(wanted, LOOKUPS_AT_ONCE, async (file) => {
          for (const key of fileKeys(file, d.orgs ?? [])) {
            lookups += 1;
            const size = await head(key);
            if (size !== undefined && size > 0) { found.set(file.hash!, size); break; }
          }
        });
        foundFiles += found.size;
      }
    }
    rows.push({ hash: d.hash, v: SIZES_VERSION, sizes: documentSizeOf(doc, d.bytes, (f) => (f.hash ? found.get(f.hash) : undefined)) });
  }
  if (rows.length) {
    const put = await sb.rpc('library_document_sizes_put', { p_rows: rows });
    if (put.error) throw new DbError('library_document_sizes_put', put.error.code, `library_document_sizes_put: ${put.error.message}`);
  }
  return { sized: rows.length, unread: notRead, left, lookups, found: foundFiles };
}

/**
 * One run: batches one after another (`RUN_BATCHES`) until one finds nothing to size or the run is out of
 * look-ups, which its batches share. What it sized stays sized when a later batch fails, and the error goes on.
 */
export async function sizeLibraryRun(
  sb: SupabaseClient, deps: Omit<SizeDeps, 'spent'> & { batches?: number } = {}
): Promise<{ sized: number; unread: number; left: number; lookups: number; found: number; batches: number }> {
  const total = { sized: 0, unread: 0, left: 0, lookups: 0, found: 0, batches: 0 };
  const maxLookups = deps.maxLookups ?? RUN_LOOKUPS;
  for (let i = 0; i < (deps.batches ?? RUN_BATCHES); i++) {
    const r = await sizeLibraryDocuments(sb, { ...deps, maxLookups, spent: total.lookups });
    total.sized += r.sized;
    total.unread += r.unread;
    total.lookups += r.lookups;
    total.found += r.found;
    total.left = r.left;
    total.batches += 1;
    if (r.sized === 0 || r.left > 0 || total.lookups >= maxLookups) break;
  }
  return total;
}

/**
 * How many documents have no size of core's version yet: what the pass has left
 * (migration 20261215170000_library_documents_left.sql).
 */
export async function documentsLeft(sb: SupabaseClient): Promise<number> {
  const { data, error } = await sb.rpc('library_documents_unsized_count', { p_v: SIZES_VERSION });
  if (error) throw new DbError('library_documents_unsized_count', error.code, `library_documents_unsized_count: ${error.message}`);
  return Number(data ?? 0);
}
