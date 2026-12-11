/**
 * The `aquifer-bibles` importer's steps (docs/publisher-imports.md): a
 * language's open Bibles, one a step, numbered by the library versification
 * their text fits (server/aquiferBibles.ts builds the documents).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { bibleBook, biblesIn, bibleSource, chapterAudio, lastVersesOfDoc, numberingOf, NUMBERINGS, timingBook, type BibleEdition, type BibleMeta, type Numbering } from './aquiferBibles';
import { catalog, folder, getJson, raw, releaseIds } from './aquiferSource';
import { keepVersification, libraryVersification, rpc, RunDocs } from './importDocs';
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
    lists[next.resource_code] = await importBible(sb, deps, run, next);
    if (bibles.some((e) => !(e.resource_code in lists))) return { at: { part: lang, books: {}, lists } };
  }
  const items = bibles.flatMap((e) => (lists[e.resource_code] ? [lists[e.resource_code]!] : []));
  if (items.length) await rpc(sb, 'import_run_put_part', { p_run: run.id, p_part: lang, p_ids: releaseIds(editions, lang, bibles.map((e) => e.resource_code)) });
  return { items };
}

/**
 * One Bible: its books a file at a time, each chapter's recording from its
 * book's timing file when it has one, numbered by the library versification
 * its text fits. Null when its folder is gone, it has no verse, or its
 * numbering is none of the library's (it is left out, and the log says so).
 */
async function importBible(sb: SupabaseClient, deps: ImportDeps, run: OpenRun, e: BibleEdition): Promise<ImportedItem | null> {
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
        if (a) { c.audio = { url: a.url, format: 'mp3', ...(a.durationMs ? { durationMs: a.durationMs } : {}) }; withAudio = true; }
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
