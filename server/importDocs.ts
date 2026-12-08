/**
 * What every publisher import's steps share (server/publisherImport.ts,
 * server/ebibleImport.ts): calling the database, keeping a run's documents
 * a batch at a time, and LangQuest's own versifications a Bible is numbered
 * by.
 */
import { canonicalJson, type LibraryDoc } from '@langquest-next/core';
import type { SupabaseClient } from '@supabase/supabase-js';
import { DbError } from './dbError';

/** A source answered in a way that will not change by trying again: the run fails with this, in words for the admin. */
export class ImportProblem extends Error {}

/** The source said "too many requests" (HTTP 429): try again later, as if no try was made. */
export class SourceBusy extends Error {}

/** Documents per call (import_run_put_documents takes 500; a guide is 10–40 KB). */
const BATCH = 40;
/** Or this many bytes, whichever comes first: a big book's parts are about 600 KB each. */
const BATCH_BYTES = 8_000_000;

export async function rpc<T>(sb: SupabaseClient, fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await sb.rpc(fn, args);
  // A DbError keeps the SQLSTATE for the Worker's job run (worker_cron), and the same words for the log.
  if (error) throw new DbError(fn, error.code, `${fn}: ${error.message}`);
  return data as T;
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** The most a document may be, in UTF-8 bytes: `import_run_put_documents` refuses a larger one. */
export const MAX_DOC_BYTES = 4 * 1024 * 1024;

/** Whether the server keeps this document: it is no larger than MAX_DOC_BYTES. */
export const docFits = (doc: LibraryDoc) => new TextEncoder().encode(canonicalJson(doc)).length <= MAX_DOC_BYTES;

/** Keeps a run's documents, a batch at a time, checking the server named each as we did. */
export class RunDocs {
  private pending: { text: string; hash: string }[] = [];
  private bytes = 0;
  private kept = new Set<string>();
  constructor(private sb: SupabaseClient, private run: string) {}

  async put(doc: LibraryDoc): Promise<string> {
    const text = canonicalJson(doc);
    const hash = await sha256(text);
    if (!this.kept.has(hash)) { this.kept.add(hash); this.pending.push({ text, hash }); this.bytes += text.length; }
    if (this.pending.length >= BATCH || this.bytes >= BATCH_BYTES) await this.flush();
    return hash;
  }

  async flush(): Promise<void> {
    this.bytes = 0;
    while (this.pending.length) {
      const batch = this.pending.splice(0, BATCH);
      const got = await rpc<string[]>(this.sb, 'import_run_put_documents', { p_run: this.run, p_bodies: batch.map((d) => d.text) });
      batch.forEach((d, i) => { if (got[i] !== d.hash) throw new Error(`the server named a document ${String(got[i])}, not ${d.hash}`); });
    }
  }
}

/** One of LangQuest's own versifications (`langquest.versification.<code>`), as published now; null when it has none. */
export async function libraryVersification(sb: SupabaseClient, code: string): Promise<{ hash: string; body: string } | null> {
  const rows = await rpc<{ hash: string; body: string; is_current: boolean }[]>(sb, 'library_docs_for_publisher', { p_org: 'langquest', p_item: `langquest.versification.${code}` });
  return (rows ?? []).find((r) => r.is_current) ?? null;
}

/** A versification the run keeps a copy of, by its hash. */
export async function keepVersification(docs: RunDocs, v: { hash: string; body: string }): Promise<string> {
  const hash = await docs.put(JSON.parse(v.body) as LibraryDoc);
  if (hash !== v.hash) throw new Error('a versification changed when copied');
  return hash;
}
