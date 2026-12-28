/**
 * The `aquifer-ubs` importer's steps (docs/publisher-imports.md): the United
 * Bible Societies' lexicons a language, one a step, then UBS's pictures, read
 * in English once a run and given each language's titles (server/aquiferUbs.ts
 * builds the documents).
 */
import type { HelpBookDoc, HelpsDoc, KeyWordDoc } from '@langquest-next/core';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  pictureFormat, pictureOfRow, picturesOfBooks, ubsLexiconList, ubsPicture, ubsPictureBooks, ubsPictureBooksIn, ubsPicturesSet, ubsPictureTitles, ubsTerms, withPictureFiles, ubsPictureCredits, UBS_PICTURE_CREDITS, withPictureCredits,
  UBS_LEXICONS, UBS_PICTURES, UBS_REPOS, type KeptPicture, type UbsLexicon, type UbsPicture
} from './aquiferUbs';
import { catalog, folder, getJson, raw, releaseIds } from './aquiferSource';
import { englishVersification, ImportProblem, rpc, RunDocs, runDocs, SourceBusy, sourceFetch } from './importDocs';
import { languoidOf, withLanguoid } from './languoidLink';
import type { Cursor, ImportDeps, ImportedItem, OpenRun } from './publisherImport';

/**
 * One language of the United Bible Societies' lexicons (animals, plants,
 * human-made things) and pictures: one lexicon a step, each a key-word list,
 * for each lexicon Aquifer's catalog has in the language; then its pictures,
 * a set of pictures on verses (`ubsPictures`). Answers the items it made
 * (none when Aquifer has none of them in that language), or where it got to,
 * with the run's English pictures once it has read them.
 */
export async function importUbsLanguage(sb: SupabaseClient, deps: ImportDeps, run: OpenRun, lang: string): Promise<({ items: ImportedItem[] } | { at: NonNullable<Cursor['at']> }) & UbsKept> {
  const editions = await catalog(deps);
  if (!editions) throw new Error('Aquifer\'s catalog did not answer');
  const has = (repo: string) => editions.some((e) => e.resource_code === repo && e.language === lang);
  const keys = (Object.keys(UBS_LEXICONS) as UbsLexicon[]).filter((k) => has(UBS_LEXICONS[k].repo));
  const withPictures = has(UBS_PICTURES.repo);
  if (!keys.length && !withPictures) return { items: [] };
  const docs = new RunDocs(sb, run.id);
  const lists = { ...(run.cursor.at?.part === lang ? run.cursor.at.lists ?? {} : {}) };
  const at = () => ({ part: lang, books: {}, lists });
  const left = () => keys.some((k) => !(k in lists)) || (withPictures && !('pictures' in lists));
  const next = keys.find((k) => !(k in lists));
  if (next) {
    const versification = await englishVersification(sb, docs);
    // A file of a lexicon at a time, kept only as its entries: English's human-made things are 6 MB of JSON in 145 files.
    const terms: KeyWordDoc[] = [];
    const lexicon = await folder(deps, run.source, UBS_LEXICONS[next].repo, lang);
    if (lexicon) for await (const list of lexicon.articles()) terms.push(...ubsTerms(next, list));
    const list = ubsLexiconList(next, lang, versification, terms);
    lists[next] = list ? { itemId: list.itemId, kind: 'material', name: list.name, description: list.description, docHash: await docs.put(withLanguoid(list.doc, await languoidOf(sb, lang))), count: list.doc.terms!.length, language: lang } : null;
    await docs.flush();
    if (left()) return { at: at() };
  }
  let kept: UbsKept = {};
  if (!next && withPictures && !('pictures' in lists)) {
    const r = await ubsPictures(sb, deps, run, lang, docs);
    kept = { ...(r.english ? { pictures: r.english } : {}), ...(r.files ? { pictureFiles: r.files } : {}), ...(r.copied ? { picturesCopied: true } : {}) };
    if (r.item === undefined) return { at: at(), ...kept };
    lists['pictures'] = r.item;
  }
  if (left()) return { at: at(), ...kept };
  const items = [...keys, 'pictures'].flatMap((k) => (lists[k] ? [lists[k]] : []));
  if (items.length) await rpc(sb, 'import_run_put_part', { p_run: run.id, p_part: lang, p_ids: releaseIds(editions, lang, UBS_REPOS) });
  return { items, ...kept };
}

/** What a step of the pictures hands the run to keep (`Cursor.pictures`, `pictureFiles`, `picturesCopied`). */
interface UbsKept { pictures?: string; pictureFiles?: Record<string, KeptPicture>; picturesCopied?: boolean }

/** How many pictures a step copies into LangQuest's files: each is a request and a few hundred kilobytes held whole to hash. */
const PICTURES_PER_STEP = 40;
/** A picture larger than this stays at its address alone: the Worker holds each whole while it hashes it. */
const PICTURE_MAX_BYTES = 12_000_000;

/** SHA-256 of bytes, in hex, as the file store names a file. */
async function bytesHash(bytes: Uint8Array): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>));
  return Array.from(d, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Copy the next pictures into the organization's files (`<org>/_org/<hash>.<ext>`, `ImportDeps.keepFile`;
 * LangQuest's, where the Worker finds a file for any organization that may read a set naming it), each named by its
 * SHA-256, `PICTURES_PER_STEP` at most. A picture Aquifer does not answer for, of a format the file store does not
 * keep, or too large is marked as tried and keeps its address alone; a busy source stops the step, to be taken up
 * again. Answers how many are left.
 */
async function copyPictures(deps: ImportDeps, orgId: string, pictures: ReadonlyMap<string, string>, kept: Record<string, KeptPicture>): Promise<number> {
  if (!deps.keepFile) throw new Error('this importer has no file store to keep pictures in');
  let copied = 0;
  const left = [...pictures].filter(([id]) => !kept[id]);
  for (const [id, url] of left) {
    if (copied >= PICTURES_PER_STEP) break;
    copied++;
    const format = pictureFormat(url);
    if (!format) { kept[id] = ['', '', 0]; continue; }
    const res = await sourceFetch(deps, url);
    if (deps.meter) deps.meter.requests = (deps.meter.requests ?? 0) + 1;
    if (res.status === 429) { delete kept[id]; throw new SourceBusy('UBS Images: HTTP 429'); }
    const length = Number(res.headers.get('content-length') ?? 0);
    if (!res.ok || length > PICTURE_MAX_BYTES) {
      await res.body?.cancel().catch(() => undefined);
      console.warn(`aquifer-ubs: picture ${id} ${res.ok ? `is ${length} bytes` : `answered HTTP ${res.status}`}; left at its address`);
      kept[id] = ['', '', 0];
      continue;
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length === 0 || bytes.length > PICTURE_MAX_BYTES) { kept[id] = ['', '', 0]; continue; }
    const hash = await bytesHash(bytes);
    await deps.keepFile(orgId, hash, bytes, format);
    kept[id] = [hash, format, bytes.length];
  }
  return left.length - copied;
}

/**
 * One language's UBS pictures. The run reads Aquifer's English pictures
 * once, a file each (1,054), into the English set, and answers its hash
 * (`english`) for the next step to go on from; each language then takes the
 * English set's pictures and places with its own titles, from the English
 * folder's `metadata.json`. The few pictures a language has that English
 * has not are left out. Its item is null when the language has none with a
 * title, and none yet when the step read the English pictures for another
 * language (the next step goes on).
 *
 * Where the importer has a file store, the run then copies each picture into
 * LangQuest's files, a few a step (`copyPictures`), before any language's set
 * is built; every set, English too, then names each copy beside the
 * picture's address (`withPictureFiles`, docs/offline-content-plan.md
 * section 8). With no file store the sets name addresses alone, as before
 * 2026-12-11.
 */
async function ubsPictures(sb: SupabaseClient, deps: ImportDeps, run: OpenRun, lang: string, docs: RunDocs): Promise<{ english?: string; item?: ImportedItem | null; files?: Record<string, KeptPicture>; copied?: boolean }> {
  const versification = await englishVersification(sb, docs);
  // Each book is kept as it is made, so a step holds one book of a language at a time, not the whole set.
  const kept: { book: string; doc: string; rows: number }[] = [];
  const shown = new Set<string>();
  const keep = async (b: HelpBookDoc) => {
    kept.push({ book: b.book, doc: await docs.put(b), rows: b.rows.length });
    for (const r of b.rows) shown.add(pictureOfRow(r));
  };
  const setItem = async (language: string) => {
    const set = ubsPicturesSet(language, versification, kept, shown.size);
    const docHash = await docs.put(withLanguoid(set.doc, await languoidOf(sb, language)));
    await docs.flush();
    return { itemId: set.itemId, kind: 'material' as const, name: set.name, description: set.description, docHash, count: shown.size, language };
  };
  if (!run.cursor.pictures) {
    const english = await folder(deps, run.source, UBS_PICTURES.repo, 'eng');
    if (!english) throw new ImportProblem(`${UBS_PICTURES.repo} has no English folder to take its pictures from.`);
    const pictures: UbsPicture[] = [];
    for await (const list of english.articles()) pictures.push(...list.flatMap((a) => ubsPicture(a) ?? []));
    // Each picture's own credit and licence from UBS's list; without it the set's credit covers them, as before.
    const books = withPictureCredits(ubsPictureBooks(pictures), await pictureCredits(deps));
    if (!books.length) throw new ImportProblem(`${UBS_PICTURES.repo} has no English picture on a verse.`);
    for (const [i, b] of books.entries()) {
      await keep(b);
      if (i % PICTURE_BOOKS === PICTURE_BOOKS - 1) await docs.flush();
    }
    const item = await setItem('eng');
    // English is its own: its set is the run's English pictures, unless their copies are still to make.
    return lang === 'eng' && !deps.keepFile ? { english: item.docHash, item } : { english: item.docHash };
  }
  const english = await runDocs<HelpsDoc>(sb, deps, run.id, [run.cursor.pictures]);
  const set = english.get(run.cursor.pictures);
  if (!set?.books) throw new Error('the run\'s English pictures are gone');
  // The run's English books, a few at a time (Isaiah's is 0.4 MB).
  const pages = async function* (): AsyncGenerator<HelpBookDoc> {
    for (let i = 0; i < set.books.length; i += PICTURE_BOOKS) {
      const page = set.books.slice(i, i + PICTURE_BOOKS);
      const got = await runDocs<HelpBookDoc>(sb, deps, run.id, page.map((b) => b.doc));
      for (const b of page) {
        const book = got.get(b.doc);
        if (!book) throw new Error('some of the run\'s English pictures are gone');
        yield book;
      }
    }
  };
  const files = { ...(run.cursor.pictureFiles ?? {}) };
  if (deps.keepFile && !run.cursor.picturesCopied) {
    // Their copies first, a few a step: only their addresses are held, not the books.
    const pictures = new Map<string, string>();
    for await (const book of pages()) for (const [id, url] of picturesOfBooks([book])) if (!pictures.has(id)) pictures.set(id, url);
    const left = await copyPictures(deps, run.orgId, pictures, files);
    if (left > 0) return { files };
    return { files, copied: true };
  }
  const named = Object.values(files).some((f) => f[0] !== '');
  if (lang === 'eng' && !named) {
    return { item: { itemId: `${UBS_PICTURES.prefix}.eng`, kind: 'material', name: set.title, description: set.description ?? '', docHash: run.cursor.pictures, count: set.pictures ?? 0, language: 'eng' } };
  }
  const titles = lang === 'eng' ? null : ubsPictureTitles(await getJson<unknown>(deps, raw(run.source, UBS_PICTURES.repo, 'eng/metadata.json')), lang);
  // Each English book made over in the language's titles, with each picture's copy named, and kept.
  let n = 0;
  for await (const book of pages()) {
    for (const mine of withPictureFiles(titles ? ubsPictureBooksIn([book], titles) : [book], files)) await keep(mine);
    if (++n % PICTURE_BOOKS === 0) await docs.flush();
  }
  await docs.flush();
  return { item: kept.length ? await setItem(lang) : null };
}

/** UBS's credit for each picture; none when the list cannot be read (the run goes on with the set's credit). */
async function pictureCredits(deps: ImportDeps): Promise<Map<string, string>> {
  try {
    const res = await deps.fetch(UBS_PICTURE_CREDITS);
    if (!res.ok) return new Map();
    const xml = await res.text();
    if (deps.meter) {
      deps.meter.bytes += xml.length;
      deps.meter.requests = (deps.meter.requests ?? 0) + 1;
    }
    return ubsPictureCredits(xml);
  } catch {
    return new Map();
  }
}

/** How many of the run's English books of pictures a step reads back at once. */
const PICTURE_BOOKS = 8;
