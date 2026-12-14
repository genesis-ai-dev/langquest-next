/**
 * The `aquifer-ubs` importer's steps (docs/publisher-imports.md): the United
 * Bible Societies' lexicons a language, one a step, then UBS's pictures, read
 * in English once a run and given each language's titles (server/aquiferUbs.ts
 * builds the documents).
 */
import type { HelpBookDoc, HelpsDoc, KeyWordDoc } from '@langquest-next/core';
import type { SupabaseClient } from '@supabase/supabase-js';
import { pictureOfRow, ubsLexiconList, ubsPicture, ubsPictureBooks, ubsPictureBooksIn, ubsPicturesSet, ubsPictureTitles, ubsTerms, UBS_LEXICONS, UBS_PICTURES, UBS_REPOS, type UbsLexicon, type UbsPicture } from './aquiferUbs';
import { catalog, folder, getJson, raw, releaseIds } from './aquiferSource';
import { englishVersification, ImportProblem, rpc, RunDocs, runDocs } from './importDocs';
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
export async function importUbsLanguage(sb: SupabaseClient, deps: ImportDeps, run: OpenRun, lang: string): Promise<({ items: ImportedItem[] } | { at: NonNullable<Cursor['at']> }) & { pictures?: string }> {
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
  let english: string | undefined;
  if (!next && withPictures && !('pictures' in lists)) {
    const r = await ubsPictures(sb, deps, run, lang, docs);
    english = r.english;
    if (r.item === undefined) return { at: at(), ...(english ? { pictures: english } : {}) };
    lists['pictures'] = r.item;
  }
  const kept = english ? { pictures: english } : {};
  if (left()) return { at: at(), ...kept };
  const items = [...keys, 'pictures'].flatMap((k) => (lists[k] ? [lists[k]] : []));
  if (items.length) await rpc(sb, 'import_run_put_part', { p_run: run.id, p_part: lang, p_ids: releaseIds(editions, lang, UBS_REPOS) });
  return { items, ...kept };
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
 */
async function ubsPictures(sb: SupabaseClient, deps: ImportDeps, run: OpenRun, lang: string, docs: RunDocs): Promise<{ english?: string; item?: ImportedItem | null }> {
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
    const books = ubsPictureBooks(pictures);
    if (!books.length) throw new ImportProblem(`${UBS_PICTURES.repo} has no English picture on a verse.`);
    for (const [i, b] of books.entries()) {
      await keep(b);
      if (i % PICTURE_BOOKS === PICTURE_BOOKS - 1) await docs.flush();
    }
    const item = await setItem('eng');
    // English is its own: its set is the run's English pictures.
    return lang === 'eng' ? { english: item.docHash, item } : { english: item.docHash };
  }
  const english = await runDocs<HelpsDoc>(sb, deps, run.id, [run.cursor.pictures]);
  const set = english.get(run.cursor.pictures);
  if (!set?.books) throw new Error('the run\'s English pictures are gone');
  if (lang === 'eng') {
    return { item: { itemId: `${UBS_PICTURES.prefix}.eng`, kind: 'material', name: set.title, description: set.description ?? '', docHash: run.cursor.pictures, count: set.pictures ?? 0, language: 'eng' } };
  }
  const titles = ubsPictureTitles(await getJson<unknown>(deps, raw(run.source, UBS_PICTURES.repo, 'eng/metadata.json')), lang);
  // A few English books at a time (Isaiah's is 0.4 MB), each made over in the language's titles and kept.
  for (let i = 0; i < set.books.length; i += PICTURE_BOOKS) {
    const page = set.books.slice(i, i + PICTURE_BOOKS);
    const got = await runDocs<HelpBookDoc>(sb, deps, run.id, page.map((b) => b.doc));
    for (const b of page) {
      const book = got.get(b.doc);
      if (!book) throw new Error('some of the run\'s English pictures are gone');
      for (const mine of ubsPictureBooksIn([book], titles)) await keep(mine);
    }
    await docs.flush();
  }
  return { item: kept.length ? await setItem(lang) : null };
}

/** How many of the run's English books of pictures a step reads back at once. */
const PICTURE_BOOKS = 8;
