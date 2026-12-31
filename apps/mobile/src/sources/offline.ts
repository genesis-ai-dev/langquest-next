// Sources kept on the phone (docs/reference-material.md, PLAN.md section 14).
//
// Only sources phones may keep are downloaded: a library source whose
// document says `offline: 'allowed'`, or a Bible Brain fileset the Worker
// says `/download` allows (`offline: true` on its audio link). Stream-only
// sources are never written to disk. Chapters are fetched for the passages
// whose reference material is kept (`referenceUnits`: core
// `defaultOfflineScope` plus every unit kept by choice, one by one or a book
// at a time), hashed after download and kept in the app's
// hash-addressed blob store under that hash; playback reads the file when
// it is there and streams otherwise. When the Worker later says a fileset
// may no longer be kept, its files are deleted.
//
// The index (AsyncStorage) says which file holds which chapter: Bible Brain
// files have no hash until downloaded. What a person chose to keep is kept
// until they remove it, and is held back only by the phone's room: no cap
// of its own (docs/offline-content-plan.md section 5; it was 1 GB until
// 2026-12-11). Short of room, files outside the scope go first, oldest
// first, and nothing new is fetched. Each kept passage takes along the
// Bibles its own choice includes (sync/contentChoice.ts), and a Bible
// removed from a choice has its chapters freed. Like every transfer, this
// waits while the microphone is open and while offline. A browser gets the
// files through the Worker (throughWorker.ts, decisions.md 201).
import { choiceIncludes, choiceOfUnit, contentTypeOffered, ORG_STREAM, type SourceDoc } from '@langquest-next/core';
import { classifyTransferFailure, transferFailureCode } from '@langquest-next/sync';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import { BlobStore, getBlobStore, type BlobFile } from '../sync/blobs';
import { referenceUnits } from '../sync/offlineModel';
import { freeIsAsked, readContentChoices, takeFreeAsked } from '../sync/contentChoice';
import { heldDoc, loadDocs } from '../library/docStore';
import { libraryFilesKnown, noteLibraryFiles } from '../library/libraryOrigins';
import { noteExpected } from '../diagnostics/report';
import { timedTransfer, type TransferTimings } from '../diagnostics/diagnostics';
import type { Session } from '../shell/session';
import type { OrgHandle } from '../sync/useOrg';
import type { LanguageHandle } from '../sync/useLanguage';
import { isRecording } from '../recording/recorderState';
import { BibleError } from './bibleBrain';
import { offlineAllowed, sourceEvictions, type SourceOption } from './model';
import {
  audioFormatOf, bbKey, bookHashesFor, keysToFree, libAudioKey, offlineOptions, sourceHashes, textAheadOptions, textWantsByUnit, wantsByUnit,
  type AudioFormat, type Takes, type TextWant, type Want
} from './offlineModel';
import { forgetReference, publishReference, referenceArrived, referenceState, type ReferenceMissing } from '../sync/referenceCounts';
import { bibleTextArrived, forgetBibleText, publishBibleText } from '../sync/bibleTextCounts';
import { bibleBrain, listeners as textKeptNews, loadKeptIndex, textKept, type MyBible } from './store';
import { bibleFilePath, fetchThroughWorker, libraryAudioPath } from './throughWorker';

// The key and format helpers are offlineModel.ts's; other files still import them from here.
export { audioFormatOf, bbKey, libAudioKey };

/** Has this phone room for more reference audio: free space above what recording keeps (`BlobStore.roomBytes`)? A phone that cannot say is not held back. */
function hasRoom(store: BlobStore): boolean {
  const room = store.roomBytes();
  return room === null || room > 0;
}

const INDEX_KEY = 'source-audio:index';
/** Files fetched per pass; the next pass carries on. */
const PER_PASS = 40;

interface Entry {
  hash: string;
  bytes: number;
  /** How the file is named in the store; Bible Brain audio is MP3. */
  format?: AudioFormat;
  /** The Bible Brain fileset it came from, so a withdrawn license removes it. */
  fileset?: string;
  at: number;
}

/** chapter key -> file. Keys: `bb:<fileset>:<book>:<chapter>`, `lib:<hash>`, `url:<url>` (library audio named only by its link). */
let index: Record<string, Entry> | null = null;
const indexListeners = new Set<() => void>();

async function loadIndex(): Promise<Record<string, Entry>> {
  if (index) return index;
  try {
    const raw = await AsyncStorage.getItem(INDEX_KEY);
    index = raw ? (JSON.parse(raw) as Record<string, Entry>) : {};
  } catch {
    index = {};
  }
  return index;
}

async function saveIndex(): Promise<void> {
  if (!index) return;
  await AsyncStorage.setItem(INDEX_KEY, JSON.stringify(index)).catch(() => undefined);
  for (const l of indexListeners) l();
}

/**
 * The chapters of library audio the last pass wanted and did not have, by hash, leaving out what
 * the sources' share has no room for: what a teammate's phone may hand over (2026-11-24,
 * docs/nearby-sync-plan.md 5.12, Library files), exactly what this phone would download online.
 */
let wantedHashes: ReadonlySet<string> = new Set();
export function sourceAudioWanted(): ReadonlySet<string> {
  return wantedHashes;
}

/**
 * Every chapter the sources keep on this phone, by hash, whatever language keeps it: nearby treats
 * these as kept, never as spare library files (2026-11-24 review, item 24). Null until the index
 * is read.
 */
export function sourceAudioKept(): ReadonlySet<string> | null {
  if (!index) { void loadIndex(); return null; }
  return new Set(Object.values(index).map((e) => e.hash));
}

/** Re-render when files arrive or go. */
export function onSourceFiles(l: () => void): () => void {
  indexListeners.add(l);
  return () => { indexListeners.delete(l); };
}

/** A chapter's file on this phone, or null (call `ensureIndex` once first). */
export function keptAudio(store: BlobStore | null, key: string): BlobFile | null {
  const e = index?.[key];
  return e && store?.has(e.hash) ? { hash: e.hash, format: e.format ?? 'mp3' } : null;
}

/** The file a chapter was kept as, by hash, on this device or not; undefined when none was. */
export function audioHash(key: string): string | undefined {
  return index?.[key]?.hash;
}

export function ensureIndex(): Promise<unknown> {
  return loadIndex();
}

/** A URI to play a kept file from. On the web the bytes are read once into an object URL, which takes a moment. */
export async function playableUri(store: BlobStore, ref: BlobFile): Promise<string | null> {
  const now = store.uriFor(ref);
  if (now || Platform.OS !== 'web') return now;
  return new Promise((resolve) => {
    const done = (v: string | null) => { off(); clearTimeout(timer); resolve(v); };
    const off = store.onUrlReady(() => { const u = store.uriFor(ref); if (u) done(u); });
    const timer = setTimeout(() => done(store.uriFor(ref)), 3000);
  });
}

/**
 * A chapter this phone downloaded by its address before its document named it by hash as well (the
 * BSB's chapters, hashed from 2026-11-24): the bytes the address gave hash to what the document now
 * names, so they are the library's.
 */
function downloadedByLink(idx: Record<string, Entry>, w: Want): boolean {
  const old = w.hash && w.url ? idx[`url:${w.url}`] : undefined;
  return !!old && old.hash === w.hash;
}

/**
 * Index a chapter already in the store under the hash its document names. One downloaded by its
 * address (`downloadedByLink`) moves from the address's entry to the hash's, so clearing the old
 * entry never deletes the file the new one plays, and it is noted as the library's: a teammate's
 * phone may be given it (docs/decisions/2026-11-24-library-files-move-between-teammates-as-reference-files.md).
 */
function keepUnderHash(idx: Record<string, Entry>, w: Want, store: BlobStore): void {
  if (!w.hash) return;
  if (downloadedByLink(idx, w)) {
    delete idx[`url:${w.url}`];
    noteLibraryFiles([w.hash]);
  }
  idx[w.key] = { hash: w.hash, bytes: store.sizeOf(w.hash) ?? 0, format: w.format ?? 'mp3', at: Date.now() };
}

/**
 * Fetch one chapter's audio, hash it, and keep it under its hash. A known
 * hash must match. Answers its size. In a browser the Worker fetches it:
 * `webPath`, or else the library link's own route (throughWorker.ts).
 */
export async function download(store: BlobStore, key: string, url: string, opts: { expectHash?: string; fileset?: string; format?: AudioFormat; webPath?: string }): Promise<number> {
  const format = opts.format ?? 'mp3';
  let bytes: Uint8Array<ArrayBuffer>;
  let staged: File | null = null;
  if (Platform.OS === 'web') {
    const res = await fetchThroughWorker(opts.webPath ?? libraryAudioPath(url));
    bytes = new Uint8Array(await res.arrayBuffer());
  } else {
    // A staging name nobody trusts; only a hashed file earns its place in the store.
    staged = new File(Paths.cache, `source-${Crypto.randomUUID()}.${format}.part`);
    await File.downloadFileAsync(url, staged);
    bytes = await staged.bytes();
  }
  const hash = await BlobStore.hashOf(bytes);
  if (opts.expectHash && hash !== opts.expectHash) {
    try { staged?.delete(); } catch { /* the cache directory is the system's to clear */ }
    throw new Error(`hash mismatch for ${key}`);
  }
  const ref: BlobFile = { hash, format };
  if (Platform.OS === 'web') await store.putVerified(ref, bytes);
  else {
    const dest = store.fileFor(ref);
    if (dest.exists) staged!.delete();
    else staged!.moveSync(dest);
    store.markPresent(hash, bytes.byteLength);
  }
  const idx = await loadIndex();
  idx[key] = { hash, bytes: bytes.byteLength, format, ...(opts.fileset ? { fileset: opts.fileset } : {}), at: Date.now() };
  await saveIndex();
  // A library source's chapter, its bytes held to the hash its document names: a teammate may be given it. Never Bible Brain's.
  if (opts.expectHash && !opts.fileset) noteLibraryFiles([hash]);
  return bytes.byteLength;
}

/**
 * Fetch a chapter the organization keeps as its own file (`<org>/_org/<hash>.<ext>`: a DBL Bible's
 * recording) and index it under its hash. The server checks that this person may read it; the
 * bytes are held to the hash. Answers its size.
 */
async function keepOrgFile(store: BlobStore, orgId: string, w: Want, timings: TransferTimings): Promise<number> {
  const ref: BlobFile = { hash: w.hash!, format: w.format ?? 'mp3' };
  // Loaded only for such a chapter: the file transport brings the server client with it.
  const { downloadBlob } = await import('../server/blobTransport');
  await downloadBlob(orgId, ORG_STREAM, ref, store, timings);
  const bytes = store.sizeOf(ref.hash) ?? 0;
  const idx = await loadIndex();
  idx[w.key] = { hash: ref.hash, bytes, format: ref.format, at: Date.now() };
  await saveIndex();
  // The library's file, held to the hash its document names: a teammate may be given it.
  noteLibraryFiles([ref.hash]);
  return bytes;
}

/** The hashes of every chapter the sources keep on this device: files that can go, and that a source can give again. */
export async function sourceAudioHashes(): Promise<ReadonlySet<string>> {
  return new Set(Object.values(await loadIndex()).map((e) => e.hash));
}

/** The reference audio in a language's saved record (`source-audio:wants:…`), by passage and by hash; empty for a record that does not read. */
export async function sourceAudioWants(raw: string | null): Promise<Map<string, string[]>> {
  const idx = await loadIndex();
  try {
    const { wanted } = JSON.parse(raw ?? 'null') as WantsRecord;
    return new Map(wanted.map(([unitId, keys]) => [unitId, keys.flatMap((k) => (idx[k] ? [idx[k].hash] : []))]));
  } catch { return new Map(); }
}

/** A language's saved record without these passages, whose offline content a person removed; null when it says nothing of them. */
export function sourceWantsWithout(raw: string | null, gone: (unitId: string) => boolean): string | null {
  try {
    const record = JSON.parse(raw ?? 'null') as WantsRecord;
    const wanted = record.wanted.filter(([unitId]) => !gone(unitId));
    // The next pass writes its own again, the same or not.
    savedRecord = '';
    return wanted.length === record.wanted.length ? null : JSON.stringify({ ...record, wanted });
  } catch { return null; }
}

/** These files left the store by hand (offlineSpace/removeSpace.ts): the index says so. */
export async function forgetSourceAudio(hashes: ReadonlySet<string>): Promise<void> {
  const idx = await loadIndex();
  const keys = Object.keys(idx).filter((k) => hashes.has(idx[k]!.hash));
  if (keys.length === 0) return;
  for (const k of keys) delete idx[k];
  await saveIndex();
}

/** Delete every file of a fileset phones may no longer keep. */
export async function purgeFileset(store: BlobStore, fileset: string): Promise<number> {
  const idx = await loadIndex();
  const keys = Object.keys(idx).filter((k) => idx[k]!.fileset === fileset);
  if (keys.length === 0) return 0;
  store.remove(keys.map((k) => ({ hash: idx[k]!.hash, format: idx[k]!.format ?? 'mp3' })));
  for (const k of keys) delete idx[k];
  await saveIndex();
  return keys.length;
}

// ---- what the scope needs -------------------------------------------------------------------

const checkedFilesets = new Set<string>();
/** Links that failed this session; not tried again until the app restarts. */
const failedLinks = new Set<string>();
/**
 * Chapters whose connection dropped this session, and how often. A drop leaves its chapter to come, but after
 * `DROPS_ALLOWED` the chapter is taken as failed until the app restarts, as a failed link is: a link that only ever
 * drops (its host down) would otherwise keep a book's download waiting, asked again every 30 seconds.
 */
const drops = new Map<string, number>();
export const DROPS_ALLOWED = 3;
/** Filesets the Worker said this session may be streamed only: nothing of them is wanted on the phone. */
const streamOnly = new Set<string>();

/**
 * Library documents for working out what is wanted: from the server while
 * the device may ask it, else what this device holds. `failed`: the server
 * could not be asked, so a document missing here may still exist.
 */
async function docsFor(orgId: string, hashes: readonly string[], ask: boolean): Promise<{ docs: Map<string, unknown>; failed: boolean }> {
  if (!hashes.length) return { docs: new Map(), failed: false };
  if (ask) {
    try {
      return { docs: await loadDocs(orgId, [...hashes], { deps: false }), failed: false };
    } catch { /* away: what is here below */ }
  }
  const docs = new Map<string, unknown>();
  for (const h of hashes) {
    const d = await heldDoc(h).catch(() => null);
    if (d) docs.set(h, d);
  }
  return { docs, failed: true };
}

/** The chapters a language wanted when its person asked to free what is no longer wanted, by the language's record key, until a pass can free them. */
const freeFrom = new Map<string, Set<string>>();

/** What the passages' reference audio was when last worked out, kept so a phone that opens offline knows at once. */
export const SOURCE_WANTS = 'source-audio:wants:';
const wantsKey = (orgId: string, languageId: string) => `${SOURCE_WANTS}${orgId}/${languageId}`;
interface WantsRecord {
  wanted: [string, string[]][]; known: string[]; missing: [string, ReferenceMissing][];
  /** The passages' Bible text, counted beside their audio (sync/bibleTextCounts.ts); absent in a record written before 2026-12-16. */
  text?: { wanted: [string, string[]][]; wants: TextWant[] };
}
/** The record as last written, with its key, so a pass that learned nothing new writes nothing. */
let savedRecord = '';

/** The Bible text the last pass worked out, so a chapter Bible Brain's text is kept for is counted as it comes. */
let textWantsNow = new Map<string, TextWant>();
textKeptNews.add(() => {
  const kept: string[] = [];
  for (const w of textWantsNow.values()) if ('fileset' in w && textKept(w.fileset, w.book, w.chapter)) kept.push(w.key);
  bibleTextArrived(kept);
});

/** Which of the passages' Bible text is on this device: a library book's document held, a chapter from Bible Brain kept. */
async function textHere(wants: Iterable<TextWant>, docs: ReadonlyMap<string, unknown>): Promise<Set<string>> {
  await loadKeptIndex();
  const here = new Set<string>();
  for (const w of wants) {
    if ('fileset' in w ? textKept(w.fileset, w.book, w.chapter) : docs.has(w.hash) || !!(await heldDoc(w.hash).catch(() => null))) here.add(w.key);
  }
  return here;
}

/**
 * When a language opens: what its passages' reference audio was when last
 * worked out, and which of it is on this device now, so a download button
 * can count it before the next pass, offline too. Nothing is known of a
 * language never worked out here.
 */
export async function restoreReference(orgId: string, languageId: string, store: BlobStore | null): Promise<void> {
  forgetReference();
  forgetBibleText();
  textWantsNow = new Map();
  const raw = await AsyncStorage.getItem(wantsKey(orgId, languageId)).catch(() => null);
  if (!raw) return;
  let record: WantsRecord;
  try { record = JSON.parse(raw) as WantsRecord; } catch { return; }
  const idx = await loadIndex();
  const files = store ?? (await getBlobStore());
  const wanted = new Map(record.wanted);
  const here = new Set([...wanted.values()].flat().filter((k) => { const e = idx[k]; return !!e && files.has(e.hash); }));
  publishReference({ wanted, known: new Set(record.known), here, missing: new Map(record.missing.filter(([k]) => !here.has(k))), coming: new Set() });
  // Its Bible text too, where the record has it: a record from before 2026-12-16 leaves it to the first pass.
  if (!record.text) return;
  textWantsNow = new Map(record.text.wants.map((w) => [w.key, w]));
  publishBibleText({ wanted: new Map(record.text.wanted), known: new Set(record.known), here: await textHere(record.text.wants, new Map()) });
}

/**
 * What a pass left to fetch: files for the next pass at once (`more`, past `PER_PASS`), files a dropped connection
 * left for a pass a little later (`later`, sources/passRunner.ts), or nothing it can fetch now (`done`).
 */
export type PassLeft = 'more' | 'later' | 'done';

/**
 * The connection dropped while a chapter came: its link got no answer (the app's time limit, a network change), or
 * its download stopped coming. Nothing is wrong with the chapter, so it is still to come.
 */
function connectionDropped(e: unknown): boolean {
  return e instanceof BibleError ? e.kind === 'offline' : classifyTransferFailure(e) === 'offline';
}

/**
 * Keep the chapters of reference audio that the passages kept with their
 * reference material want, and say which they are (`referenceCounts.ts`).
 * What is wanted is worked out every time, offline too, from what this
 * device holds; fetching waits for a connection and for the microphone to
 * close. Answers what it left for a later pass (`PassLeft`).
 */
export async function pass(language: LanguageHandle, org: OrgHandle, session: Session): Promise<PassLeft> {
  const state = language.state;
  if (!state || !language.languageId) return 'done';
  const fetching = language.online !== false && !isRecording();
  const store = language.blobs.store ?? (await getBlobStore());
  const idx = await loadIndex();
  // The default scope comes worked out from the phone's table too (decisions.md 143). Reference audio is
  // reference material: it comes with every passage kept on this device (`referenceUnits`).
  const scope = referenceUnits(language.blobs);

  const languageId = language.languageId;
  const mineRaw = await AsyncStorage.getItem(`my-bibles:${session.actorId}:${language.orgId}:${languageId}`).catch(() => null);
  const mine: MyBible[] = mineRaw ? (JSON.parse(mineRaw) as MyBible[]) : [];
  const hashes = [...sourceHashes(org.state, state, mine)];
  const sources = await docsFor(language.orgId, hashes, fetching);
  const docs = sources.docs;
  const getDoc = (h: string) => (docs.get(h) as SourceDoc | undefined) ?? null;
  const options = offlineOptions(org.state, state, mine, getDoc);
  // What each kept passage takes along: its own choice, or the remembered one, of the types the admins offer
  // (docs/offline-content-plan.md sections 2 and 4). A Bible's item id names it in a choice.
  const choices = await readContentChoices(language.orgId, languageId);
  const textOffered = contentTypeOffered(org.state, state, 'bible-text');
  const audioOffered = contentTypeOffered(org.state, state, 'bible-audio');
  const takes: Takes = (unitId, o, what) => (what === 'text' ? textOffered : audioOffered)
    && choiceIncludes(choiceOfUnit(choices.kept, choices.choice, unitId), what === 'text' ? 'bible-text' : 'bible-audio', o.itemId);
  // Only the books the scope's passages are in (a source lists all it has), of the Bibles they take along.
  const books = await docsFor(language.orgId, [...bookHashesFor(scope, options, takes)], fetching);
  for (const [h, d] of books.docs) docs.set(h, d);
  // Bible Brain picks phones may keep (the Worker said so when they were added; it says again at download): their
  // recordings where it allows those, and for their text, every pick (`textAheadOptions` asks of its own).
  const library = [...options];
  const picks: SourceOption[] = [];
  for (const m of mine.filter((x) => x.kind === 'biblebrain' && x.bibleId)) {
    const bible = await bibleBrain?.keptBible(m.bibleId!);
    if (bible) {
      const o: SourceOption = { itemId: m.itemId, kind: 'biblebrain', from: 'mine', name: m.name, abbreviation: m.abbreviation, language: m.language, bible };
      picks.push(o);
      if (offlineAllowed(o)) options.push(o);
    }
  }
  const worked = wantsByUnit(scope, options, docs, { sources: sources.failed && hashes.some((h) => !docs.has(h)), books: books.failed }, takes);
  // A fileset the Worker said may be streamed only is not wanted: like a source whose document says so, nothing of it is kept.
  const wants = worked.wants.filter((w) => !(w.fileset && streamOnly.has(w.fileset)));
  const keep = new Set(wants.map((w) => w.key));
  const wanted = new Map([...worked.perUnit].map(([unitId, keys]) => [unitId, keys.filter((k) => keep.has(k))]));
  const known = new Set([...scope].filter((u) => !worked.unknown.has(u)));
  // Their Bible text, counted beside their audio (sync/bibleTextCounts.ts): a library book's document, which the read
  // above brings, and Bible Brain's chapters, which the text read ahead brings (helps/helpsAhead.ts). Offline, or with
  // no service to send them, Bible Brain's cannot come, since no teammate's phone may hand them on.
  const text = textWantsByUnit(scope, library, textAheadOptions(library, picks), takes);
  textWantsNow = text.wants;
  const textNow = await textHere(text.wants.values(), docs);
  const textAway = [...text.wants.values()].filter((w) => 'fileset' in w && !textNow.has(w.key) && (!bibleBrain || language.online === false));
  publishBibleText({ wanted: text.perUnit, known, here: textNow, unavailable: new Set(textAway.map((w) => w.key)) });
  const present = (key: string) => { const e = idx[key]; return !!e && store.has(e.hash); };
  // A chapter already in the store under the hash its document names (a teammate's phone handed it over, or another
  // language fetched it) is indexed now, offline too: before this, only a pass that could fetch did it.
  let indexed = false;
  // Only a file known to have come from the library (downloaded, or a teammate's library file): never a recording a document names.
  const fromLibrary = await libraryFilesKnown(wants.flatMap((w) => (w.hash && !present(w.key) && store.has(w.hash) ? [w.hash] : [])));
  for (const w of wants) {
    if (!w.hash || present(w.key) || !(fromLibrary.has(w.hash) || downloadedByLink(idx, w))) continue;
    keepUnderHash(idx, w, store);
    indexed = true;
  }
  if (indexed) await saveIndex();
  const missing = new Map<string, ReferenceMissing>();
  const tell = (coming: Set<string>) => publishReference({ wanted, known, here: new Set([...keep].filter(present)), missing: new Map(missing), coming });
  const record: WantsRecord = { wanted: [...wanted], known: [...known], missing: [], text: { wanted: [...text.perUnit], wants: [...text.wants.values()] } };
  const save = async () => {
    const key = wantsKey(language.orgId, languageId);
    const text = JSON.stringify({ ...record, missing: [...missing] });
    if (`${key}\n${text}` === savedRecord) return;
    savedRecord = `${key}\n${text}`;
    await AsyncStorage.setItem(key, text).catch(() => undefined);
  };

  // A Bible's recordings removed from what this person keeps (never a book let go: `askToFree`): the chapters this
  // language wanted before and no passage of it wants now are freed, unless another language on this phone wants them.
  // Only once every passage's wants are known and the language has counted what it keeps: a pass before that knows too
  // little.
  const mineKey = wantsKey(language.orgId, languageId);
  /** The chapters a language's record says it wanted. */
  const wantedIn = async (k: string): Promise<string[]> => {
    try { return (JSON.parse((await AsyncStorage.getItem(k)) ?? 'null') as WantsRecord | null)?.wanted.flatMap(([, keys]) => keys) ?? []; } catch { return []; }
  };
  if (freeIsAsked(language.orgId, languageId)) {
    // What this language wanted when it was asked, gathered before this pass writes what it wants now: a pass that
    // cannot free yet (a passage's wants not known) must not lose what there is to free.
    const before = freeFrom.get(mineKey) ?? new Set<string>();
    for (const k of await wantedIn(mineKey)) before.add(k);
    freeFrom.set(mineKey, before);
  }
  if (freeIsAsked(language.orgId, languageId) && worked.unknown.size === 0 && language.syncStatus.get().keptOffline !== null) {
    takeFreeAsked(language.orgId, languageId);
    const before = freeFrom.get(mineKey) ?? new Set<string>();
    freeFrom.delete(mineKey);
    const others = new Set<string>();
    for (const k of (await AsyncStorage.getAllKeys().catch(() => [] as readonly string[]))) {
      if (k.startsWith(SOURCE_WANTS) && k !== mineKey) for (const key of await wantedIn(k)) others.add(key);
    }
    const free = keysToFree(before, keep, others).filter((k) => idx[k]);
    if (free.length) {
      store.remove(free.map((k) => ({ hash: idx[k]!.hash, format: idx[k]!.format ?? 'mp3' })));
      for (const k of free) delete idx[k];
      await saveIndex();
    }
  }

  if (fetching && !hasRoom(store)) {
    // Short of room: files no kept passage of this language wants go first, oldest first.
    const evict = sourceEvictions(idx, keep, 0);
    if (evict.length) {
      store.remove(evict.map((k) => ({ hash: idx[k]!.hash, format: idx[k]!.format ?? 'mp3' })));
      for (const k of evict) delete idx[k];
      await saveIndex();
    }
  }

  const toFetch = wants.filter((w) => !present(w.key));
  // What cannot come, said before anything is fetched: a link that failed this session, a Bible Brain chapter with
  // no service to send it or, offline, with no way to come at all (no teammate's phone may hand Bible Brain's audio
  // on, docs/nearby-sync-plan.md, so a newcomer let in offline waited for it on every passage, 2026-12-01), and, once
  // the phone has no room left above what recording keeps, everything not here.
  // Offline nothing new can be learned of what may come: a chapter that could not be downloaded when last asked is
  // still said to be so.
  const before = referenceState().missing;
  const offline = language.online === false;
  for (const w of toFetch) {
    if ((w.url && failedLinks.has(w.url)) || (drops.get(w.key) ?? 0) >= DROPS_ALLOWED) missing.set(w.key, 'unavailable');
    else if (w.fileset && (!bibleBrain || offline)) missing.set(w.key, 'unavailable');
    else if (!hasRoom(store)) missing.set(w.key, 'full');
    else if (!fetching && before.get(w.key) === 'unavailable') missing.set(w.key, 'unavailable');
  }
  const coming = new Set(fetching ? toFetch.map((w) => w.key).filter((k) => !missing.has(k)) : []);
  wantedHashes = new Set(toFetch.filter((w) => w.hash && missing.get(w.key) !== 'full').map((w) => w.hash!));
  tell(coming);
  await save();
  if (!fetching) return 'done';

  // Once a session, ask again about filesets with files here: FCBH may have withdrawn offline use.
  if (bibleBrain) {
    for (const e of Object.entries(idx)) {
      const [key, entry] = e;
      if (!entry.fileset || checkedFilesets.has(entry.fileset)) continue;
      checkedFilesets.add(entry.fileset);
      const [, , book, chapter] = key.split(':');
      try {
        const link = await bibleBrain.audio(entry.fileset, book!, Number(chapter), { offline: true });
        if (!link.offline) await purgeFileset(store, entry.fileset);
      } catch (err) {
        if (!(err instanceof BibleError)) throw err;
        if (err.kind !== 'offline') checkedFilesets.delete(entry.fileset);
      }
    }
  }

  let fetched = 0;
  let left: PassLeft = 'done';
  // Tallied for field diagnostics as `source` downloads of the language they are kept for.
  const fetchChapter = (key: string, url: string, opts: Parameters<typeof download>[3]) =>
    timedTransfer('down', { orgId: language.orgId, streamId: languageId, src: 'source' }, () => download(store, key, url, opts));
  const stop = (key: string, why: ReferenceMissing | null) => {
    if (why) missing.set(key, why);
    coming.delete(key);
  };
  for (const w of toFetch) {
    if (!coming.has(w.key)) continue;
    if (fetched >= PER_PASS) { left = 'more'; break; }
    if (isRecording()) break;
    if (!hasRoom(store)) { stop(w.key, 'full'); continue; }
    if (w.fileset && streamOnly.has(w.fileset)) { stop(w.key, null); continue; }
    if (w.hash && store.has(w.hash)) {
      keepUnderHash(idx, w, store);
      await saveIndex();
      referenceArrived(w.key);
      coming.delete(w.key);
      continue;
    }
    try {
      if (w.url) {
        try { await fetchChapter(w.key, w.url, { ...(w.hash ? { expectHash: w.hash } : {}), format: w.format ?? 'mp3' }); }
        catch (e) {
          // A link that failed cannot give its chapter this session; one whose connection dropped is still to come.
          if (!connectionDropped(e)) { failedLinks.add(w.url); stop(w.key, 'unavailable'); }
          throw e;
        }
      } else if (w.orgFile && w.hash) {
        await timedTransfer('down', { orgId: language.orgId, streamId: languageId, src: 'source' }, (timings) => keepOrgFile(store, language.orgId, w, timings));
      } else if (w.fileset && bibleBrain) {
        const link = await bibleBrain.audio(w.fileset, w.book, w.chapter, { offline: true });
        // Stream only from now on: nothing of it stays on the phone, and it is no longer wanted.
        if (!link.offline) {
          streamOnly.add(w.fileset);
          await purgeFileset(store, w.fileset);
          for (const [unitId, keys] of wanted) wanted.set(unitId, keys.filter((k) => !k.startsWith(`bb:${w.fileset}:`)));
          stop(w.key, null);
          continue;
        }
        await fetchChapter(w.key, link.url, { fileset: w.fileset, webPath: bibleFilePath(w.fileset, w.book, w.chapter) });
      } else continue;
      fetched++;
      referenceArrived(w.key);
      coming.delete(w.key);
    } catch (e) {
      // A failure no class places is counted under the platform's own name for it, so the records say what it was (LAN-220).
      if (!(e instanceof BibleError)) noteExpected('sources offline: download', e, transferFailureCode(e));
      // The connection dropped: this chapter and the rest are still to come, in a pass a little later or once
      // connected again. Asking on would only wait out each one's time limit.
      if (connectionDropped(e)) {
        const n = (drops.get(w.key) ?? 0) + 1;
        drops.set(w.key, n);
        if (n >= DROPS_ALLOWED) stop(w.key, 'unavailable');
        left = 'later';
        break;
      }
      // With no service to send them, or signed out of it, the Bible Brain chapters cannot come now (the next pass
      // asks again); the library's still can.
      if (e instanceof BibleError && (e.kind === 'unavailable' || e.kind === 'signed_out')) {
        for (const k of [...coming]) if (k.startsWith('bb:')) stop(k, 'unavailable');
        continue;
      }
      if (e instanceof BibleError) noteExpected('sources offline: download', e, e.kind);
      // A Bible Brain chapter that failed otherwise (no audio for it, a server error, a refused file) cannot come
      // now, and says so: left "to come", the book's download would wait on it with nothing moving (the next pass
      // asks again).
      if (w.fileset) stop(w.key, 'unavailable');
    }
  }
  // Nothing is coming now unless the next pass follows at once.
  if (left !== 'more') coming.clear();
  tell(coming);
  record.wanted = [...wanted];
  await save();
  return left;
}
