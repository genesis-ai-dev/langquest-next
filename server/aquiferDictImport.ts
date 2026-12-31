/**
 * The `aquifer-dict` importer's steps (docs/publisher-imports.md): a
 * language's dictionaries, one a step, a lexicon with its verse index, and a
 * video dictionary once its films' copies are in the organization's files
 * (server/aquiferDict.ts builds the documents).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AquiferArticle, AquiferMetadata } from './fiaAquifer';
import { AQUIFER_DICTIONARIES, BIBLICA_KEY_TERMS, biblicaKeyTerms, dictEntry, dictionaryDocs, DICT_REPOS, lexiconEntry, lexiconVerses, VIDEO_COPIES_RELEASE, videoCopiesOf, videoEntry, videoSource, type AquiferDictionary, type VideoCopies, type VideoCopy } from './aquiferDict';
import { allArticles, catalog, folder, getJson, raw, releaseIds } from './aquiferSource';
import { englishVersification, originalVersification, rpc, RunDocs, SourceBusy, sourceFetch } from './importDocs';
import { languoidOf, withLanguoid } from './languoidLink';
import type { Cursor, ImportDeps, ImportedItem, OpenRun } from './publisherImport';

/** The alignment files a folder lists, a book a file, in order ("alignments/json/40.alignment.json"). */
function alignmentFiles(meta: AquiferMetadata): string[] {
  return Object.keys(meta.scripture_burrito?.ingredients ?? {}).filter((f) => /^alignments\/json\/\d+\.alignment\.json$/.test(f)).sort();
}

/**
 * One language's dictionaries (decision 2026-12-07-dictionaries-are-a-kind-of-reference-material):
 * one dictionary a step, a file of its articles at a time, for each one
 * Aquifer's catalog has in the language. Answers the items it made (none
 * when the language has none), or where it got to.
 */
export async function importDictLanguage(sb: SupabaseClient, deps: ImportDeps, run: OpenRun, lang: string): Promise<{ items: ImportedItem[] } | { at: NonNullable<Cursor['at']> }> {
  const editions = await catalog(deps);
  if (!editions) throw new Error('Aquifer\'s catalog did not answer');
  const has = (repo: string) => editions.some((e) => e.resource_code === repo && e.language === lang);
  // The dictionaries, then Biblica's key terms (a key-word list, `biblicaKeyTerms`), one a step.
  const keys: (AquiferDictionary | 'keyTerms')[] = [...(Object.keys(AQUIFER_DICTIONARIES) as AquiferDictionary[]).filter((k) => has(AQUIFER_DICTIONARIES[k].repo)), ...(has(BIBLICA_KEY_TERMS.repo) ? ['keyTerms' as const] : [])];
  if (!keys.length) return { items: [] };
  const lists = { ...(run.cursor.at?.part === lang ? run.cursor.at.lists ?? {} : {}) };
  const next = keys.find((k) => !(k in lists));
  if (next === 'keyTerms') {
    const docs = new RunDocs(sb, run.id);
    const made = biblicaKeyTerms(lang, await englishVersification(sb, docs), await allArticles(await folder(deps, run.source, BIBLICA_KEY_TERMS.repo, lang)));
    lists[next] = made ? { itemId: made.itemId, kind: 'material', name: made.name, description: made.description, docHash: await docs.put(withLanguoid(made.doc, await languoidOf(sb, lang))), count: made.doc.terms!.length, language: lang } : null;
    await docs.flush();
    if (keys.some((k) => !(k in lists))) return { at: { part: lang, books: {}, lists } };
  } else if (next && AQUIFER_DICTIONARIES[next].kind === 'videos') {
    const item = await videoDictionary(sb, deps, run, lang, next);
    if (item === undefined) return { at: { part: lang, books: {}, lists } };
    lists[next] = item;
    if (keys.some((k) => !(k in lists))) return { at: { part: lang, books: {}, lists } };
  } else if (next) {
    const docs = new RunDocs(sb, run.id);
    const d = AQUIFER_DICTIONARIES[next];
    const lexicon = d.kind === 'lexicon';
    // A lexicon's verses are numbered as the Greek or Hebrew text is, by Aquifer's alignments to it.
    const versification = lexicon ? await originalVersification(sb, docs) : await englishVersification(sb, docs);
    // English's Bible dictionary is 21 MB of JSON in 26 files: each file is let go once its articles are kept as markdown.
    const f = await folder(deps, run.source, d.repo, lang);
    // A lexicon's verse index first, a book's alignments at a time (Genesis in BDB is 6 MB), each kept and let go before the next.
    const verses = lexicon && f ? await lexiconVerses((async function* () {
      for (const file of alignmentFiles(f.meta)) yield await getJson<unknown>(deps, raw(run.source, d.repo, `${lang}/${file}`));
    })(), (doc) => docs.put(doc)) : undefined;
    const entries = [];
    // An article at a time as each file arrives: UBS's Hebrew lexicon has a 14 MB file.
    if (f) for await (const a of f.eachArticle()) { const e = lexicon ? lexiconEntry(a) : dictEntry(next, a); if (e) entries.push(e); }
    const made = await dictionaryDocs(next, lang, versification, entries, (doc) => docs.put(doc), verses);
    lists[next] = made ? { itemId: made.itemId, kind: 'material', name: made.name, description: made.description, docHash: await docs.put(withLanguoid(made.dict, await languoidOf(sb, lang))), count: made.dict.words.length, language: lang } : null;
    await docs.flush();
    if (keys.some((k) => !(k in lists))) return { at: { part: lang, books: {}, lists } };
  }
  const items = keys.flatMap((k) => (lists[k] ? [lists[k]!] : []));
  if (items.length) await rpc(sb, 'import_run_put_part', { p_run: run.id, p_part: lang, p_ids: releaseIds(editions, lang, DICT_REPOS) });
  return { items };
}

/** Films copied into the file store a step: each is about 3 MB, read from the release and written to R2 as it arrives. */
export const VIDEOS_PER_STEP = 12;

/** LangQuest's small copies of films (`VideoCopies`); null while there is no list, and then films play from their own address. */
async function videoCopies(deps: ImportDeps): Promise<VideoCopies | null> {
  try {
    return videoCopiesOf(await getJson<unknown>(deps, `${(deps.videoCopies ?? VIDEO_COPIES_RELEASE).replace(/\/$/, '')}/manifest.json`));
  } catch (e) {
    console.warn(`video copies: ${(e as Error).message}`);
    return null;
  }
}

/**
 * Copy into the organization's files (`<org>/_org/<hash>.<ext>`) the films'
 * copies and still pictures it lacks, `VIDEOS_PER_STEP` films at most.
 * Answers how many are left: a film copied for one language is there for the next.
 */
async function copyVideos(deps: ImportDeps, orgId: string, copies: readonly VideoCopy[]): Promise<number> {
  if (!deps.keepFile || !deps.hasFile) throw new Error('this importer has no file store to keep films in');
  const base = (deps.videoCopies ?? VIDEO_COPIES_RELEASE).replace(/\/$/, '');
  let copied = 0;
  let left = 0;
  for (const c of copies) {
    const files = [{ ...c.mp4, format: 'mp4' }, ...(c.jpg ? [{ ...c.jpg, format: 'jpg' }] : [])];
    const missing: typeof files = [];
    for (const f of files) if (!(await deps.hasFile(orgId, f.hash, f.format))) missing.push(f);
    if (!missing.length) continue;
    if (copied >= VIDEOS_PER_STEP) { left++; continue; }
    for (const f of missing) {
      const res = await sourceFetch(deps, `${base}/${f.hash}.${f.format}`);
      if (res.status === 429) throw new SourceBusy('video copies: HTTP 429');
      if (!res.ok || !res.body) throw new Error(`a film's copy ${f.hash}.${f.format}: HTTP ${res.status}`);
      if (deps.meter) deps.meter.requests = (deps.meter.requests ?? 0) + 1;
      await deps.keepFile(orgId, f.hash, { body: res.body, length: f.bytes }, f.format);
    }
    copied++;
  }
  return left;
}

/**
 * One language's video dictionary: its films' copies kept in the
 * organization's files first, over as many steps as that takes, then its
 * articles. Answers the item, null when the language has none, or undefined
 * while films are still to copy.
 */
async function videoDictionary(sb: SupabaseClient, deps: ImportDeps, run: OpenRun, lang: string, key: AquiferDictionary): Promise<ImportedItem | null | undefined> {
  const d = AQUIFER_DICTIONARIES[key];
  const f = await folder(deps, run.source, d.repo, lang);
  if (!f) return null;
  const articles: AquiferArticle[] = [];
  for await (const a of f.eachArticle()) articles.push(a);
  const copies = await videoCopies(deps);
  const copyOf = (a: AquiferArticle) => { const src = videoSource(a); return src ? copies?.videos[src.url] : undefined; };
  const wanted = [...new Map(articles.flatMap((a) => { const c = copyOf(a); return c ? [[c.mp4.hash, c] as const] : []; })).values()];
  if (wanted.length && (await copyVideos(deps, run.orgId, wanted)) > 0) return undefined;
  const folderUrl = raw(run.source, d.repo, `${lang}/json`);
  const entries = articles.map((a) => videoEntry(a, folderUrl, copyOf(a))).filter((e): e is NonNullable<typeof e> => !!e);
  articles.length = 0;
  const docs = new RunDocs(sb, run.id);
  const made = await dictionaryDocs(key, lang, await englishVersification(sb, docs), entries, (doc) => docs.put(doc));
  const item = made ? { itemId: made.itemId, kind: 'material' as const, name: made.name, description: made.description, docHash: await docs.put(withLanguoid(made.dict, await languoidOf(sb, lang))), count: made.dict.words.length, language: lang } : null;
  await docs.flush();
  return item;
}
