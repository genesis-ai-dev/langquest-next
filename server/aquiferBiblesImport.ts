/**
 * The `aquifer-bibles` importer's steps (docs/publisher-imports.md): a
 * language's open Bibles, one a step, numbered by the library versification
 * their text fits (server/aquiferBibles.ts builds the documents).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { bibleBook, biblesIn, bibleSource, chapterAudio, lastVersesOfDoc, numberingOf, NUMBERINGS, timingBook, type BibleEdition, type BibleMeta, type Numbering } from './aquiferBibles';
import { catalog, folder, getJson, raw, releaseIds } from './aquiferSource';
import { keepVersification, libraryVersification, rpc, RunDocs, SourceBusy } from './importDocs';
import { languoidOf, withLanguoid } from './languoidLink';
import type { Cursor, ImportDeps, ImportedItem, OpenRun } from './publisherImport';

/**
 * One language's open Bibles: one Bible a step, each a library source
 * (`bibleSource`), for each open Bible Aquifer's catalog has in the language
 * that LangQuest does not offer already (`biblesIn`). Answers the items it
 * made (none when the language has no such Bible), or where it got to.
 */
export async function importBiblesLanguage(sb: SupabaseClient, deps: ImportDeps, run: OpenRun, lang: string): Promise<{ items: ImportedItem[] } | { at: NonNullable<Cursor['at']> }> {
  const editions = await catalog(deps);
  if (!editions) throw new Error('Aquifer\'s catalog did not answer');
  const bibles = biblesIn(editions, lang);
  if (!bibles.length) return { items: [] };
  const lists = { ...(run.cursor.at?.part === lang ? run.cursor.at.lists ?? {} : {}) };
  const next = bibles.find((e) => !(e.resource_code in lists));
  if (next) {
    // A Bible with a recording has each chapter's recording hashed first, a few a step; then it is built in a step of its own.
    const prior = run.cursor.at?.part === lang && run.cursor.at.hashed?.bible === next.resource_code ? run.cursor.at.hashed : undefined;
    if (deps.hashAudio && next.has_audio && !prior?.done) {
      const hashed = await hashChapters(deps, run, next, prior);
      return { at: { part: lang, books: {}, lists, hashed } };
    }
    lists[next.resource_code] = await importBible(sb, deps, run, next, prior?.done ? prior.chapters : undefined);
    if (bibles.some((e) => !(e.resource_code in lists))) return { at: { part: lang, books: {}, lists } };
  }
  const items = bibles.flatMap((e) => (lists[e.resource_code] ? [lists[e.resource_code]!] : []));
  if (items.length) await rpc(sb, 'import_run_put_part', { p_run: run.id, p_part: lang, p_ids: releaseIds(editions, lang, bibles.map((e) => e.resource_code)) });
  return { items };
}

type Hashed = NonNullable<NonNullable<Cursor['at']>['hashed']>;

/** How many chapters' recordings a step hashes: each is held whole while it is hashed, as a DBL chapter is while it is copied. */
const CHAPTERS_PER_STEP = 10;
/** A recording larger than this is named by address alone. */
const CHAPTER_MAX_BYTES = 60_000_000;

/** SHA-256 of bytes, in hex, as the file store names a file. */
async function bytesHash(bytes: Uint8Array): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>));
  return Array.from(d, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Hash a Bible's next chapters' recordings (docs/offline-content-plan.md section 8): a book's timing file at a time,
 * each of its chapters' MP3s downloaded once and hashed, `CHAPTERS_PER_STEP` a step. Nothing is kept: the recording
 * stays at Aquifer's address, and the Bible names its SHA-256 and size beside it, as the seed does for the BSB. A
 * recording that does not come or is too large is marked as tried and keeps its address alone; a busy source stops
 * the step, to be taken up again. Answers what is hashed so far, `done` once every book is.
 */
async function hashChapters(deps: ImportDeps, run: OpenRun, e: BibleEdition, prior: Hashed | undefined): Promise<Hashed> {
  const chapters = { ...(prior?.chapters ?? {}) };
  const books = [...(prior?.books ?? [])];
  const f = await folder(deps, run.source, e.resource_code, e.language);
  // No folder: the build finds the same and leaves the Bible out.
  if (!f) return { bible: e.resource_code, chapters, books, done: true };
  const timings = Object.keys(f.meta.scripture_burrito?.ingredients ?? {}).filter((k) => timingBook(k)).sort();
  let hashed = 0;
  for (const file of timings) {
    const book = timingBook(file)!;
    if (books.includes(book)) continue;
    if (hashed >= CHAPTERS_PER_STEP) return { bible: e.resource_code, chapters, books };
    const audio = chapterAudio(await getJson<unknown>(deps, raw(run.source, e.resource_code, `${e.language}/${file}`)));
    let whole = true;
    for (const [chapter, a] of audio) {
      const key = `${book} ${chapter}`;
      if (chapters[key]) continue;
      if (hashed >= CHAPTERS_PER_STEP) { whole = false; break; }
      hashed++;
      const res = await deps.fetch(a.url);
      if (deps.meter) deps.meter.requests = (deps.meter.requests ?? 0) + 1;
      if (res.status === 429) throw new SourceBusy('Aquifer\'s recordings: HTTP 429');
      const length = Number(res.headers.get('content-length') ?? 0);
      if (!res.ok || length > CHAPTER_MAX_BYTES) {
        await res.body?.cancel().catch(() => undefined);
        console.warn(`aquifer-bibles: ${e.resource_code} ${key} ${res.ok ? `is ${length} bytes` : `answered HTTP ${res.status}`}; named by address alone`);
        chapters[key] = ['', 0];
        continue;
      }
      const bytes = new Uint8Array(await res.arrayBuffer());
      chapters[key] = bytes.length > 0 && bytes.length <= CHAPTER_MAX_BYTES ? [await bytesHash(bytes), bytes.length] : ['', 0];
    }
    if (whole) books.push(book);
  }
  return { bible: e.resource_code, chapters, books, done: true };
}

/**
 * One Bible: its books a file at a time, each chapter's recording from its
 * book's timing file when it has one, numbered by the library versification
 * its text fits. Null when its folder is gone, it has no verse, or its
 * numbering is none of the library's (it is left out, and the log says so).
 * `hashed`: each chapter's recording as `hashChapters` found it, named beside
 * its address.
 */
async function importBible(sb: SupabaseClient, deps: ImportDeps, run: OpenRun, e: BibleEdition, hashed?: Hashed['chapters']): Promise<ImportedItem | null> {
  const f = await folder(deps, run.source, e.resource_code, e.language);
  if (!f) return null;
  const books: NonNullable<ReturnType<typeof bibleBook>>[] = [];
  for await (const list of f.articles()) {
    const b = bibleBook(list);
    if (b) books.push(b);
  }
  if (!books.length) return null;
  let withAudio = false;
  if (e.has_audio) {
    const timings = Object.keys(f.meta.scripture_burrito?.ingredients ?? {}).filter((k) => timingBook(k)).sort();
    for (const file of timings) {
      const b = books.find((x) => x.doc.book === timingBook(file));
      if (!b) continue;
      const audio = chapterAudio(await getJson<unknown>(deps, raw(run.source, e.resource_code, `${e.language}/${file}`)));
      for (const c of b.doc.chapters) {
        const a = audio.get(c.chapter);
        if (!a) continue;
        const h = hashed?.[`${b.doc.book} ${c.chapter}`];
        c.audio = { url: a.url, format: 'mp3', ...(a.durationMs ? { durationMs: a.durationMs } : {}), ...(h && h[0] ? { hash: h[0], bytes: h[1] } : {}) };
        withAudio = true;
      }
    }
  }
  const systems = {} as Record<Numbering, ReturnType<typeof lastVersesOfDoc>>;
  const found = new Map<Numbering, { hash: string; body: string }>();
  for (const n of NUMBERINGS) {
    const v = await libraryVersification(sb, n);
    if (v) found.set(n, v);
    systems[n] = v ? lastVersesOfDoc(JSON.parse(v.body) as { maxVerses: Record<string, (string | number)[]> }) : {};
  }
  const numbering = numberingOf(books.map((b) => b.doc), systems);
  const versification = numbering ? found.get(numbering) : undefined;
  if (!versification) {
    console.warn(`aquifer-bibles: ${e.resource_code} (${e.language}) fits none of the library's numberings; left out`);
    return null;
  }
  const docs = new RunDocs(sb, run.id);
  const v11n = await keepVersification(docs, versification);
  const kept: { book: string; name: string; doc: string }[] = [];
  // Each book is let go once kept, so a whole Bible is not held twice, as books and as the bodies RunDocs sends.
  for (let b = books.shift(); b; b = books.shift()) kept.push({ book: b.doc.book, name: b.name, doc: await docs.put(b.doc) });
  const meta = (f.meta as { resource_metadata?: BibleMeta }).resource_metadata ?? {};
  const source = bibleSource(e, meta, v11n, kept, withAudio);
  const docHash = await docs.put(withLanguoid(source.doc, await languoidOf(sb, e.language)));
  await docs.flush();
  return { itemId: source.itemId, kind: 'material', name: source.name, description: source.description, docHash, count: kept.length, language: e.language };
}
