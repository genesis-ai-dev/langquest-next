/**
 * The `aquifer-bibles` importer's steps (docs/publisher-imports.md): a
 * language's open Bibles, one a step, numbered by the library versification
 * their text fits (server/aquiferBibles.ts builds the documents).
 */
import { withDeps, type SourceBookDoc } from '@langquest-next/core';
import type { SupabaseClient } from '@supabase/supabase-js';
import { bibleBook, biblesIn, bibleSource, chapterAudio, chapterTimes, lastVersesOfDoc, numberingOf, NUMBERINGS, timingBook, timingDoc, type BibleEdition, type BibleMeta, type Numbering } from './aquiferBibles';
import { catalog, folder, getJson, raw, releaseIds } from './aquiferSource';
import { keepVersification, libraryVersification, rpc, RunDocs, runDocs, SourceBusy, sourceFetch } from './importDocs';
import type { AquiferMetadata } from './fiaAquifer';
import { mp3DurationMs } from './mp3';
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
  const at = run.cursor.at?.part === lang ? run.cursor.at : undefined;
  const lists = { ...(at?.lists ?? {}) };
  const timing = at?.bible;
  const next = (timing && bibles.find((e) => e.resource_code === timing.code)) ?? bibles.find((e) => !(e.resource_code in lists));
  if (next) {
    const r = await importBible(sb, deps, run, next, timing?.code === next.resource_code ? timing : undefined);
    if ('timings' in r) return { at: { part: lang, books: {}, lists, bible: r.timings } };
    lists[next.resource_code] = r.item;
    if (bibles.some((e) => !(e.resource_code in lists))) return { at: { part: lang, books: {}, lists } };
  }
  const items = bibles.flatMap((e) => (lists[e.resource_code] ? [lists[e.resource_code]!] : []));
  if (items.length) await rpc(sb, 'import_run_put_part', { p_run: run.id, p_part: lang, p_ids: releaseIds(editions, lang, bibles.map((e) => e.resource_code)) });
  return { items };
}

/**
 * An Aquifer Bible between steps while its verse timings are made: its
 * books as kept (each book's document is kept again with its chapters'
 * timings once they are all made), its numbering, its timing files a book
 * each, the next one to read, and the timings of that book's chapters made
 * so far (by chapter; '' for one whose recording did not come), with each
 * recording read for them (`[SHA-256, bytes]`, by chapter).
 */
export interface BibleTimings {
  code: string;
  v11n: string;
  kept: { book: string; name: string; doc: string }[];
  withAudio: boolean;
  files: string[];
  next: number;
  times?: Record<string, string>;
  audio?: Record<string, [string, number]>;
}

/** How much of the recordings a step reads to time a Bible's chapters: about a minute's share of the source (`IMPORT_BYTES`). */
export const TIMING_BYTES = 30 * 1024 * 1024;
export const TIMING_CHAPTERS = 40;

/** A file's SHA-256, in hex. */
async function sha256Hex(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(d, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * One Bible: its books a file at a time, each chapter's recording from its
 * book's timing file when it has one, numbered by the library versification
 * its text fits. Null when its folder is gone, it has no verse, or its
 * numbering is none of the library's (it is left out, and the log says so).
 * A Bible with a recording then gets each chapter's verse timings, over as
 * many steps as its recordings take (`timeBible`): it answers where it got to.
 */
async function importBible(sb: SupabaseClient, deps: ImportDeps, run: OpenRun, e: BibleEdition, timing?: BibleTimings): Promise<{ item: ImportedItem | null } | { timings: BibleTimings }> {
  const f = await folder(deps, run.source, e.resource_code, e.language);
  if (!f) return { item: null };
  if (timing) return timeBible(sb, deps, run, e, f.meta, timing);
  const books: NonNullable<ReturnType<typeof bibleBook>>[] = [];
  for await (const list of f.articles()) {
    const b = bibleBook(list);
    if (b) books.push(b);
  }
  if (!books.length) return { item: null };
  let withAudio = false;
  const timed: string[] = [];
  if (e.has_audio) {
    const timings = Object.keys(f.meta.scripture_burrito?.ingredients ?? {}).filter((k) => timingBook(k)).sort();
    for (const file of timings) {
      const b = books.find((x) => x.doc.book === timingBook(file));
      if (!b) continue;
      const audio = chapterAudio(await getJson<unknown>(deps, raw(run.source, e.resource_code, `${e.language}/${file}`)));
      for (const c of b.doc.chapters) {
        const a = audio.get(c.chapter);
        if (a) { c.audio = { url: a.url, format: 'mp3', ...(a.durationMs ? { durationMs: a.durationMs } : {}) }; withAudio = true; }
      }
      if (b.doc.chapters.some((c) => c.audio)) timed.push(file);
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
    return { item: null };
  }
  const docs = new RunDocs(sb, run.id);
  const v11n = await keepVersification(docs, versification);
  const kept: { book: string; name: string; doc: string }[] = [];
  // Each book is let go once kept, so a whole Bible is not held twice, as books and as the bodies RunDocs sends.
  for (let b = books.shift(); b; b = books.shift()) kept.push({ book: b.doc.book, name: b.name, doc: await docs.put(b.doc) });
  await docs.flush();
  if (timed.length) return { timings: { code: e.resource_code, v11n, kept, withAudio, files: timed, next: 0 } };
  return finishBible(sb, e, f.meta, docs, v11n, kept, withAudio);
}

/** A Bible's source once its books are kept. */
async function finishBible(sb: SupabaseClient, e: BibleEdition, metadata: AquiferMetadata, docs: RunDocs, v11n: string,
  kept: { book: string; name: string; doc: string }[], withAudio: boolean): Promise<{ item: ImportedItem }> {
  const meta = (metadata as { resource_metadata?: BibleMeta }).resource_metadata ?? {};
  const source = bibleSource(e, meta, v11n, kept, withAudio);
  const docHash = await docs.put(withLanguoid(source.doc, await languoidOf(sb, e.language)));
  await docs.flush();
  return { item: { itemId: source.itemId, kind: 'material', name: source.name, description: source.description, docHash, count: kept.length, language: e.language } };
}

/**
 * A step of a Bible's verse timings: Aquifer marks where each verse starts
 * in each chapter's MP3, and a library timing names that recording by its
 * SHA-256 and how long it plays, so each MP3 is read once to measure it
 * (`timingDoc`, `mp3DurationMs`). About 30 MB of recordings a step; a book
 * whose chapters are all timed is kept again naming them. Once every book
 * is, the Bible's source is made.
 *
 * The chapter names that recording's SHA-256 and size beside Aquifer's
 * address too, as the seed does for the BSB, so a phone that keeps it can
 * pass it to another by Share nearby and a download can say how large it is
 * (docs/offline-content-plan.md section 8). Nothing is copied: the recording
 * stays on Aquifer's server.
 */
async function timeBible(sb: SupabaseClient, deps: ImportDeps, run: OpenRun, e: BibleEdition, metadata: AquiferMetadata, t: BibleTimings): Promise<{ item: ImportedItem | null } | { timings: BibleTimings }> {
  const docs = new RunDocs(sb, run.id);
  const state: BibleTimings = { ...t, kept: t.kept.map((k) => ({ ...k })), ...(t.times ? { times: { ...t.times } } : {}), ...(t.audio ? { audio: { ...t.audio } } : {}) };
  let bytes = 0;
  let chapters = 0;
  while (state.next < state.files.length) {
    const file = state.files[state.next]!;
    const book = timingBook(file)!;
    const at = state.kept.findIndex((k) => k.book === book);
    const times = at < 0 ? new Map() : chapterTimes(await getJson<unknown>(deps, raw(run.source, e.resource_code, `${e.language}/${file}`)), book);
    const made = state.times ?? {};
    const read = state.audio ?? {};
    for (const [chapter, c] of [...times].sort((a, b) => a[0] - b[0])) {
      if (String(chapter) in made) continue;
      if (bytes >= TIMING_BYTES || chapters >= TIMING_CHAPTERS) {
        await docs.flush();
        return { timings: { ...state, times: made, audio: read } };
      }
      const res = await sourceFetch(deps, c.url);
      if (res.status === 429) throw new SourceBusy(`${c.url}: HTTP 429`);
      if (!res.ok) { made[String(chapter)] = ''; continue; }
      const audio = new Uint8Array(await res.arrayBuffer());
      bytes += audio.length;
      chapters++;
      if (deps.meter) {
        deps.meter.bytes += audio.length;
        deps.meter.requests = (deps.meter.requests ?? 0) + 1;
      }
      const durationMs = mp3DurationMs(audio) ?? c.segments[c.segments.length - 1]!.endMs;
      const sha256 = await sha256Hex(audio);
      made[String(chapter)] = await docs.put(timingDoc(book, chapter, state.v11n, c, { sha256, durationMs, bytes: audio.length }));
      if (audio.length > 0) read[String(chapter)] = [sha256, audio.length];
    }
    // The book's chapters are all timed: its document again, each chapter whose recording is the one timed naming its timing.
    if (at >= 0 && Object.values(made).some(Boolean)) {
      const prior = (await runDocs<SourceBookDoc>(sb, deps, run.id, [state.kept[at]!.doc])).get(state.kept[at]!.doc);
      if (!prior) throw new Error(`aquifer-bibles: ${e.resource_code} ${book} is not among the run's documents`);
      const doc = withDeps({ ...prior, chapters: prior.chapters.map((ch) => {
        const hash = made[String(ch.chapter)];
        if (!hash || !ch.audio || ch.audio.url !== times.get(ch.chapter)?.url) return ch;
        const file = read[String(ch.chapter)];
        return { ...ch, audio: { ...ch.audio, ...(file ? { hash: file[0], bytes: file[1] } : {}) }, timing: hash };
      }) });
      state.kept[at]!.doc = await docs.put(doc);
    }
    state.next++;
    delete state.times;
    delete state.audio;
  }
  return finishBible(sb, e, metadata, docs, state.v11n, state.kept, state.withAudio);
}
