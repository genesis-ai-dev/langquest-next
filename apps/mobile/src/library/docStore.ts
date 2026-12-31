import { canonicalJson, docHeadOf, validateDoc, withDeps, type DocHead, type LibraryDoc } from '@langquest-next/core';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import { readDirectoryAsync } from 'expo-file-system/legacy';
import { Platform } from 'react-native';
import { noteExpected } from '../diagnostics/report';
import * as server from '../server/library';
import { webFiles } from '../web/webFiles';
import { headsFromDisk, headsToDiskSoon } from './docHeads';
import { RECORDING_RESERVE_BYTES } from '../sync/blobsModel';

/**
 * Library documents on this phone (docs/library.md). A document is named by
 * the SHA-256 of its canonical text, so a file is trusted only once its
 * text hashes to its name; that holds for documents fetched from the server
 * and for ones made here. Documents made here wait in an outbox until the
 * server has them: the event that publishes a version may reach the server
 * first, and the server finishes the job (automatic updates) when the
 * document arrives.
 */

// expo-file-system does not exist on the web; there documents live in the
// browser's file storage under the same names (webFiles.ts), so one made
// here survives a reload while it waits in the outbox.
const WEB = Platform.OS === 'web' ? webFiles('library') : null;
const DIR = WEB ? null : new Directory(Paths.document, 'library');
const memory = new Map<string, LibraryDoc>();
/** A document has come into memory that the screens have not been told of (`notify`). */
let untold = false;

function remember(hash: string, doc: LibraryDoc): void {
  if (!memory.has(hash)) untold = true;
  memory.set(hash, doc);
}

/**
 * What a nearby walk needs of each document read for it (`docHeadOf`): its format and what it
 * refers to. A walk over every guide the language uses reads each once a run and keeps only this,
 * never the document: FIA's English guides alone are 1,525 documents, 65 MB (2026-11-24).
 */
/** Heads read, by their shape (`heldDocHead`'s `keptAs`, '' for the plain one), then by hash. */
const heads = new Map<string, Map<string, DocHead>>();
/**
 * Formats that come by the hundred and are read one passage at a time: a teammate's are kept on
 * disk only, and a screen reads one when it needs it (`useLibraryDocs`), as `loadDocs` leaves a
 * collection's guides and a source's books until a passage reads them.
 */
const READ_WHEN_NEEDED: ReadonlySet<string> = new Set(['study@1', 'study@2', 'sourceBook@1', 'timing@1']);
const listeners = new Set<() => void>();
const outboxKey = (orgId: string) => `library-outbox:${orgId}`;
/**
 * A document made here, in the page's saved keys, where the browser cannot
 * write files: Safari before 26 has no way to write one from a page, and a
 * private window may have no file storage at all (LAN-194). Only documents
 * made here go there, so the outbox can still send them after a reload;
 * fetched ones stay in memory, as the server has them.
 */
const webKey = (hash: string) => `library-doc:${hash}`;

function ensureDir() {
  if (DIR && !DIR.exists) DIR.create({ intermediates: true, idempotent: true });
}

/**
 * The names in the phone's folder, listed once a run, at a nearby walk's first miss (2026-12-23), and added to as documents
 * are written. A walk asks for every document the language uses, and one that is not here was looked for on disk at every
 * walk, four or five a meeting: 7,000 looks where a phone lacked 1,440 guides, each slow on Android. One native call lists
 * them all, off the JS thread. Only a miss is taken from it: a file it names is still looked for, and may be gone.
 */
const written = new Set<string>();
let names: Promise<void> | null = null;
/** The folder is listed. Not before then, nor where it could not be: each document is then looked for by itself. */
let listed = false;

function listNames(dir: Directory): Promise<void> {
  names ??= (async () => {
    try {
      ensureDir();
      for (const name of await readDirectoryAsync(dir.uri)) written.add(name);
      listed = true;
    } catch (e) {
      noteExpected('library: folder not listed', e);
    }
  })();
  return names;
}

/** Known not to be on this phone's disk, without looking for the file. */
const notOnDisk = (hash: string): boolean => listed && !written.has(`${hash}.json`);

/** SHA-256 hex of a document's canonical text. */
export async function hashOf(text: string): Promise<string> {
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, text);
}

/** The canonical text and hash of a new document, with `deps` filled in. Throws when it is not a valid document. */
export async function prepareDoc<T extends LibraryDoc>(doc: T): Promise<{ doc: T; text: string; hash: string }> {
  const full = withDeps(doc);
  const invalid = validateDoc(full);
  if (invalid) throw new Error(invalid);
  const text = canonicalJson(full);
  return { doc: full, text, hash: await hashOf(text) };
}

/** Trust a text only if it hashes to its name and is a valid document. `keep`: keep it in memory, where screens read it. */
async function admit(hash: string, text: string, keep = true): Promise<LibraryDoc | null> {
  if ((await hashOf(text)) !== hash) return null;
  let doc: unknown;
  try { doc = JSON.parse(text); } catch { return null; }
  if (validateDoc(doc)) return null;
  if (keep) remember(hash, doc as LibraryDoc);
  return doc as LibraryDoc;
}

/** A document this phone already holds, without waiting (memory only). */
export function cachedDoc(hash: string | null | undefined): LibraryDoc | null {
  return hash ? memory.get(hash) ?? null : null;
}

async function fromDisk(hash: string, keep = true): Promise<LibraryDoc | null> {
  if (WEB) {
    // A browser that cannot read its files has none of them: the document comes from the server.
    const bytes = await WEB.read(`${hash}.json`).catch(() => null);
    const text = bytes ? new TextDecoder().decode(bytes) : await AsyncStorage.getItem(webKey(hash));
    if (!text) return null;
    const doc = await admit(hash, text, keep);
    if (!doc) {
      await WEB.remove(`${hash}.json`).catch(() => undefined);
      await AsyncStorage.removeItem(webKey(hash));
    }
    return doc;
  }
  if (!DIR) return null;
  ensureDir();
  const file = new File(DIR, `${hash}.json`);
  if (!file.exists) return null;
  const doc = await admit(hash, await file.text(), keep);
  // A damaged file is dropped; the server has the document.
  if (!doc) { try { file.delete(); } catch { /* retried next time */ } }
  return doc;
}

/** Keep a document's text; `made` (made here, not yet on the server) falls back to the page's saved keys on the web. */
/** Less free than the room kept for recording; not known counts as not short. */
function shortOfRoom(): boolean {
  try {
    return Paths.availableDiskSpace < RECORDING_RESERVE_BYTES;
  } catch {
    return false;
  }
}

async function toDisk(hash: string, text: string, made = false): Promise<void> {
  if (WEB) {
    try {
      await WEB.write(`${hash}.json`, new TextEncoder().encode(text));
    } catch (e) {
      if (!made) throw e;
      noteExpected('library document kept in saved keys', e);
      await AsyncStorage.setItem(webKey(hash), text);
    }
    return;
  }
  if (!DIR) return;
  ensureDir();
  const file = new File(DIR, `${hash}.json`);
  if (!file.exists) file.writeSync(text);
  written.add(`${hash}.json`);
}

/** A document's text as kept here, or null: what a starting copy sends a newcomer (docs/nearby-sync-plan.md 14.1, 4). Phones only. */
export async function docText(hash: string): Promise<string | null> {
  if (WEB || !DIR) return null;
  ensureDir();
  const file = new File(DIR, `${hash}.json`);
  if (!file.exists) return null;
  const text = await file.text();
  // Sent to a teammate, not shown here: it stays out of memory. Only its hash is checked (review P6): it validated when it
  // was kept, and the teammate checks it again whole.
  return (await hashOf(text)) === hash ? text : null;
}

/**
 * Documents being read from disk into memory, by hash, and being fetched from the server, by
 * organization and hash (the server gives only what an organization may read): a second read of one
 * waits for the first. New language's hooks asked for every shared template twice, and read them
 * from disk again each time another read finished.
 */
const diskReads = new Map<string, Promise<LibraryDoc | null>>();
const serverReads = new Map<string, Promise<LibraryDoc | null>>();

/** A document from disk, kept in memory: one read of each at a time. */
function readHeld(hash: string): Promise<LibraryDoc | null> {
  const under = diskReads.get(hash);
  if (under) return under;
  const read = fromDisk(hash).finally(() => diskReads.delete(hash));
  diskReads.set(hash, read);
  return read;
}

/** A document this phone holds, from memory or disk, never the server. */
export async function heldDoc(hash: string): Promise<LibraryDoc | null> {
  return memory.get(hash) ?? (await readHeld(hash));
}

/**
 * What a nearby walk needs of a document this phone holds, read from disk once a run and never kept
 * whole (`heads`). `headOf` is the walk's own (core's `nearbyDocHeadOf`, with the files it names),
 * the same on every call.
 */
export async function heldDocHead(hash: string, headOf: (doc: LibraryDoc) => DocHead = docHeadOf, keptAs?: string): Promise<DocHead | null> {
  if (keptAs && DIR) {
    const dir = DIR;
    await headsFromDisk(keptAs, () => { ensureDir(); return dir; }, headsOf(keptAs));
  }
  // Each shape of head apart (the 2026-11-24 review, T5): a plain head read first never stands in for nearby's, with files and links.
  const shape = headsOf(keptAs ?? '');
  const known = shape.get(hash);
  if (known) return known;
  let doc = memory.get(hash) ?? null;
  if (!doc) {
    if (DIR) await listNames(DIR);
    if (notOnDisk(hash)) return null;
    doc = await fromDisk(hash, false);
  }
  if (!doc) return null;
  const head = headOf(doc);
  shape.set(hash, head);
  if (keptAs && DIR) {
    const dir = DIR;
    headsToDiskSoon(keptAs, () => { ensureDir(); return dir; }, hash, head);
  }
  return head;
}

function headsOf(shape: string): Map<string, DocHead> {
  let m = heads.get(shape);
  if (!m) heads.set(shape, (m = new Map()));
  return m;
}


/**
 * Keep a teammate's text as a fetched document: no outbox row, since this phone did not make it.
 * Only once it hashes to its name and validates; the caller has checked the allowlist. A guide, a
 * source's book or its timing goes to disk only (`READ_WHEN_NEEDED`): a teammate may hand over
 * every guide the language uses at once.
 */
export async function keepFetchedDoc(hash: string, text: string, checked = false): Promise<boolean> {
  // A teammate's text nearby code already checked (`admitDoc`: its hash, canonical form and `validateDoc`) is read, not checked again (review P6).
  let doc: LibraryDoc | null;
  if (checked) {
    // A teammate's document waits when the phone is short of the room it keeps for recording (security review, 2026-11-24).
    if (DIR && shortOfRoom()) return false;
    try { doc = JSON.parse(text) as LibraryDoc; } catch { doc = null; }
  } else doc = await admit(hash, text, false);
  if (!doc) return false;
  await toDisk(hash, text);
  if (!READ_WHEN_NEEDED.has(doc.format)) remember(hash, doc);
  notifySoon();
  return true;
}

/**
 * The server's refusal as an error that keeps PostgREST's `code` and the
 * response's `status`, so diagnostics name the cause (`errorCode`,
 * `uploadRefusal`) where the English message is never kept.
 */
function serverError(error: { message: string; code?: string }, status?: number): Error {
  return Object.assign(new Error(error.message), { ...(error.code ? { code: error.code } : {}), ...(status ? { status } : {}) });
}

/** Keep a document made here, and queue it for the server. */
export async function keepNewDoc(orgId: string, text: string, hash: string): Promise<void> {
  if (!(await admit(hash, text))) throw new Error('The document did not match its name.');
  await toDisk(hash, text, true);
  const raw = await AsyncStorage.getItem(outboxKey(orgId));
  const queued: string[] = raw ? JSON.parse(raw) : [];
  if (!queued.includes(hash)) await AsyncStorage.setItem(outboxKey(orgId), JSON.stringify([...queued, hash]));
  notify();
}

/**
 * Send queued documents to the server, dependencies first (the server
 * refuses a document whose dependencies it cannot read). Safe to call often;
 * what fails stays queued.
 */
export async function flushOutbox(orgId: string): Promise<number> {
  const raw = await AsyncStorage.getItem(outboxKey(orgId));
  const queued: string[] = raw ? JSON.parse(raw) : [];
  if (queued.length === 0) return 0;
  const docs = new Map<string, { doc: LibraryDoc; text: string }>();
  for (const h of queued) {
    const doc = memory.get(h) ?? (await fromDisk(h));
    if (doc) docs.set(h, { doc, text: canonicalJson(doc) });
  }
  const sent = new Set<string>();
  const send = async (h: string): Promise<void> => {
    if (sent.has(h) || !docs.has(h)) return;
    const { doc, text } = docs.get(h)!;
    for (const d of doc.format === 'versification@1' ? [] : doc.deps) await send(d);
    const { data, error, status } = await server.putDocument(orgId, text);
    if (error) throw serverError(error, status);
    if (data !== h) throw new Error('The server named the document differently.');
    sent.add(h);
  };
  try {
    for (const h of queued) await send(h);
  } finally {
    // A queued document this device cannot read now stays queued: dropping it
    // would leave the server without a document an event may already name.
    const left = queued.filter((h) => !sent.has(h));
    await AsyncStorage.setItem(outboxKey(orgId), JSON.stringify(left));
  }
  return sent.size;
}

/**
 * The documents for these hashes, and everything they depend on: from
 * memory, then disk, then the server (which gives only what this
 * organization may read). Missing ones are simply absent from the result.
 * A source's books, a collection's guides and a set of notes' books are not
 * followed: each is fetched by its own hash when a passage reads it. `deps: false` fetches
 * only the documents named. `first`: what the person is looking at, so it waits for no longer
 * read that names the same documents (`fromServer`).
 */
/** The browser refused to write a document once: the rest of this visit keeps them in memory only. */
let diskRefused = false;

export async function loadDocs(orgId: string, hashes: (string | null | undefined)[], opts: { deps?: boolean; first?: boolean } = {}): Promise<Map<string, LibraryDoc>> {
  const out = new Map<string, LibraryDoc>();
  let want = [...new Set(hashes.filter((h): h is string => !!h))];
  const seen = new Set<string>();
  // Offline, the server's refusal must not hide what is on disk: keep walking
  // the documents here (and their deps), tell the screens, then report it.
  let failed: Error | null = null;
  while (want.length) {
    const missing: string[] = [];
    for (const h of want) {
      seen.add(h);
      const doc = memory.get(h) ?? (await readHeld(h));
      if (doc) out.set(h, doc);
      else missing.push(h);
    }
    // One refusal is enough to know the server is away this time.
    if (missing.length && !failed) {
      const fetched = fromServer(orgId, missing, opts.first);
      for (let i = 0; i < missing.length; i++) {
        try {
          const doc = await fetched[i]!;
          if (doc) out.set(missing[i]!, doc);
        } catch (e) {
          failed ??= e instanceof Error ? e : new Error(String(e));
        }
      }
    }
    const next = new Set<string>();
    if (opts.deps === false) break;
    for (const doc of out.values()) {
      if (doc.format === 'versification@1' || doc.format === 'sourceBook@1') continue;
      // A source's books (and their timings), a collection's guides and a set of notes' books load
      // when a passage reads them; only the numbering comes along. FIA's English guides alone are
      // 1,525 documents (65 MB); English study notes are 66 books (13 MB).
      // A dictionary's parts and book indexes too: English's Bible dictionary is 100 documents (11 MB).
      const deps = doc.format === 'source@1' || doc.format === 'collection@1' || doc.format === 'helps@1' || doc.format === 'dictionary@1' ? [doc.versification] : doc.deps;
      for (const d of deps) if (!seen.has(d)) next.add(d);
    }
    want = [...next];
  }
  // Only what is new: a screen opening reads documents already here, and telling them all redrew every screen there is.
  if (untold) notify();
  if (failed) throw failed;
  return out;
}

/**
 * Each hash from the server, a hundred to a request, one request after another; a hash another read
 * is already fetching is that read's. After a refusal the rest are not asked: one is enough to know
 * the server is away this time. Null for a hash the server does not give this organization.
 *
 * A `first` read waits only for another `first` read. An opened passage's guide may already be far
 * down a longer read (every kept passage's guides, every Bible others share), and waiting for that
 * kept the guide back for minutes on a slow tablet (Carl, 2026-12-10); so it is asked for at once,
 * and the longer read leaves out what has come meanwhile.
 */
function fromServer(orgId: string, hashes: readonly string[], first = false): Promise<LibraryDoc | null>[] {
  const key = (h: string) => `${first ? 'first|' : ''}${orgId}|${h}`;
  const mine = hashes.filter((h) => !serverReads.has(key(h)));
  const settle = new Map<string, { resolve: (doc: LibraryDoc | null) => void; reject: (e: unknown) => void }>();
  for (const h of mine) {
    const read = new Promise<LibraryDoc | null>((resolve, reject) => settle.set(h, { resolve, reject }));
    serverReads.set(key(h), read);
    void read.then(() => serverReads.delete(key(h)), () => serverReads.delete(key(h)));
  }
  if (mine.length) {
    void (async () => {
      let refused: unknown = null;
      for (let i = 0; i < mine.length; i += 100) {
        const batch = mine.slice(i, i + 100).filter((h) => {
          const here = memory.get(h);
          if (here) settle.get(h)!.resolve(here);
          return !here;
        });
        if (!batch.length) continue;
        if (refused) { for (const h of batch) settle.get(h)!.reject(refused); continue; }
        try {
          const { data, error, status } = await server.getDocuments(orgId, batch);
          if (error) throw serverError(error, status);
          const got = new Map<string, LibraryDoc>();
          for (const row of (data ?? []) as { hash: string; body: string }[]) {
            const doc = await admit(row.hash, row.body);
            if (!doc) continue;
            got.set(row.hash, doc);
            // The copy on disk is for being offline. A browser that cannot write files still shows every
            // document from memory; stopping here showed one Bible of many on New language's step 4 (LAN-194).
            if (!diskRefused) {
              await toDisk(row.hash, row.body).catch((e: unknown) => {
                diskRefused = true;
                noteExpected('library documents on disk', e);
              });
            }
          }
          for (const h of batch) settle.get(h)!.resolve(got.get(h) ?? null);
        } catch (e) {
          refused = e;
          for (const h of batch) settle.get(h)!.reject(e);
        }
      }
    })();
  }
  return hashes.map((h) => serverReads.get(key(h))!);
}

/** How many times the screens have been told. */
let told = 0;

function notify() {
  untold = false;
  told += 1;
  for (const l of listeners) l();
}

/** Moves on each time documents arrive (`onDocs`). */
export const docsTold = (): number => told;

/** How long a teammate's documents wait to be told to the screens together: a session may keep a thousand in a row. */
export const FETCHED_NOTIFY_MS = 500;
let notifyTimer: ReturnType<typeof setTimeout> | null = null;
const teammateListeners = new Set<() => void>();

/** Tells the screens once for every document kept within `FETCHED_NOTIFY_MS`, not once each. */
function notifySoon() {
  if (notifyTimer) return;
  notifyTimer = setTimeout(() => {
    notifyTimer = null;
    notify();
    for (const l of teammateListeners) l();
  }, FETCHED_NOTIFY_MS);
}

/**
 * Be told when documents came from a teammate's phone, and only then: what works out kept passages' files from their
 * documents (sources/useSourceOffline.ts, helps/useHelpsAhead.ts) runs again, as the text of a type switched on offline
 * comes long after the switch (Carl, 2026-12-22). `onDocs` also fires as a pass itself reads documents.
 */
export function onTeammateDocs(listener: () => void): () => void {
  teammateListeners.add(listener);
  return () => { teammateListeners.delete(listener); };
}

/** Is this document on this phone, without reading it? */
export function docHere(hash: string): boolean {
  return memory.has(hash) || (!!DIR && !notOnDisk(hash) && new File(DIR, `${hash}.json`).exists);
}

/** Re-render when documents arrive. */
export function onDocs(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
