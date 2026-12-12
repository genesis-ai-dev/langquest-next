/**
 * The pass that works out how much each library document brings with it
 * (docs/offline-content-plan.md section 5, migration
 * 20261211190000_library_document_sizes.sql): for documents with no size yet,
 * core's `documentSizeOf`, with the size of each file the document names
 * without one looked up in the file store. The Worker runs a batch every ten
 * minutes (apps/web/worker/index.ts); `npm run library:sizes` runs it until
 * nothing is left, without the file store.
 */
import { contentFilesOf, documentSizeOf, isHash, SIZES_VERSION, validateDoc, type ContentFile, type DocumentSize, type LibraryDoc } from '@langquest-next/core';
import type { SupabaseClient } from '@supabase/supabase-js';
import { DbError } from './dbError';

export interface SizeDeps {
  /** The size of a file in the store by its key (`<org>/_org/<hash>.<ext>`), or undefined when it is not there. */
  head?: (key: string) => Promise<number | undefined>;
  /** Look-ups in the file store one run may make (a Worker's run has a limit on the calls it makes). */
  maxLookups?: number;
  /** Documents one run takes. */
  limit?: number;
}

/** The organization LangQuest publishes its library under: where its copies of files are kept (apps/web/worker/blobs.ts). */
const LIBRARY_ORG = 'langquest';

interface Unsized { hash: string; body: string; bytes: number; orgs: string[] | null }

/** A document's size where its body does not read: its own bytes, under no type, so the pass does not take it again. */
const unread = (bytes: number): DocumentSize => ({ v: SIZES_VERSION, type: 'setup', text: Math.max(0, bytes), files: [] });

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
 * many it left for the next run (it ran out of look-ups), and the look-ups it made.
 */
export async function sizeLibraryDocuments(sb: SupabaseClient, deps: SizeDeps = {}): Promise<{ sized: number; unread: number; left: number; lookups: number }> {
  const { data, error } = await sb.rpc('library_documents_unsized', { p_v: SIZES_VERSION, p_limit: deps.limit ?? 60 });
  if (error) throw new DbError('library_documents_unsized', error.code, `library_documents_unsized: ${error.message}`);
  const todo = (data ?? []) as Unsized[];
  const rows: { hash: string; v: number; sizes: DocumentSize }[] = [];
  const maxLookups = deps.maxLookups ?? 600;
  let lookups = 0;
  let notRead = 0;
  let left = 0;
  for (const d of todo) {
    const doc = docOf(d.body);
    if (!doc) {
      notRead += 1;
      rows.push({ hash: d.hash, v: SIZES_VERSION, sizes: unread(d.bytes) });
      continue;
    }
    // The files the document names without a size, each looked up where it may be kept.
    const found = new Map<string, number>();
    if (deps.head) {
      const missing = documentSizeOf(doc, d.bytes).files.some((p) => p.unsized > 0);
      if (missing) {
        const wanted = contentFilesOf(doc).filter((f) => f.bytes === undefined && isHash(f.hash));
        if (lookups + wanted.length * 2 > maxLookups && rows.length > 0) { left = todo.length - rows.length; break; }
        for (const file of wanted) {
          for (const key of fileKeys(file, d.orgs ?? [])) {
            lookups += 1;
            const size = await deps.head(key);
            if (size !== undefined && size > 0) { found.set(file.hash!, size); break; }
          }
        }
      }
    }
    rows.push({ hash: d.hash, v: SIZES_VERSION, sizes: documentSizeOf(doc, d.bytes, (f) => (f.hash ? found.get(f.hash) : undefined)) });
  }
  if (rows.length) {
    const put = await sb.rpc('library_document_sizes_put', { p_rows: rows });
    if (put.error) throw new DbError('library_document_sizes_put', put.error.code, `library_document_sizes_put: ${put.error.message}`);
  }
  return { sized: rows.length, unread: notRead, left, lookups };
}
