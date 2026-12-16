/**
 * The `aquifer-notes` importer's steps (docs/publisher-imports.md): Aquifer
 * Open Study Notes a language a few books a step, then its set of notes and
 * its people (server/aquiferNotes.ts builds the documents).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { BOOKS } from './fiaAquifer';
import { AOSN_REPOS, peopleList, studyNotesBook, studyNotesSet } from './aquiferNotes';
import { allArticles, bookArticles, BOOKS_PER_STEP, catalog, folder, releaseIds } from './aquiferSource';
import { docsOfBook, englishVersification, rpc, RunDocs } from './importDocs';
import { languoidOf, withLanguoid } from './languoidLink';
import type { Cursor, ImportDeps, ImportedItem, OpenRun } from './publisherImport';

/**
 * One language of Aquifer Open Study Notes, `BOOKS_PER_STEP` books a step:
 * each book's notes, introduction and summary as a `helpBook@1`. Once every
 * book is built, the language's set of notes and its people. Answers the
 * items it made (none when Aquifer has no notes in that language), or where
 * it got to, for the next step.
 */
export async function importNotesLanguage(sb: SupabaseClient, deps: ImportDeps, run: OpenRun, lang: string): Promise<{ items: ImportedItem[] } | { at: NonNullable<Cursor['at']> }> {
  const docs = new RunDocs(sb, run.id);
  const versification = await englishVersification(sb, docs);
  const going = run.cursor.at?.part === lang;
  if (!going) {
    // A language Aquifer has no notes in is passed over in one look at its catalog, not 198 files that are not there.
    const editions = await catalog(deps);
    if (editions && !releaseIds(editions, lang).some((id) => !id.startsWith(`${AOSN_REPOS.profiles}@`))) return { items: [] };
  }
  const books = { ...(going ? run.cursor.at!.books : {}) };
  let built = 0;
  for (const book of BOOKS) {
    if (book in books) continue;
    if (built >= BOOKS_PER_STEP) {
      await docs.flush();
      return { at: { part: lang, books } };
    }
    const [notes, intros, summaries] = await Promise.all([
      bookArticles(deps, run.source, AOSN_REPOS.notes, lang, book),
      bookArticles(deps, run.source, AOSN_REPOS.intros, lang, book),
      bookArticles(deps, run.source, AOSN_REPOS.summaries, lang, book)
    ]);
    built++;
    const doc = studyNotesBook(book, notes ?? [], intros ?? [], summaries ?? []);
    books[book] = doc ? { doc: await docs.put(doc), rows: doc.rows.length } : null;
  }
  const present = BOOKS.flatMap((book) => docsOfBook(books[book]).map((d) => ({ book, ...d })));
  if (!present.length) return { items: [] };
  const items: ImportedItem[] = [];
  const languoid = await languoidOf(sb, lang);
  const set = studyNotesSet(lang, versification, present);
  items.push({ itemId: set.itemId, kind: 'material', name: set.name, description: set.description, docHash: await docs.put(withLanguoid(set.doc, languoid)), count: present.reduce((n, b) => n + b.rows, 0), language: lang });
  const people = peopleList(lang, versification, await allArticles(await folder(deps, run.source, AOSN_REPOS.profiles, lang)));
  if (people) items.push({ itemId: people.itemId, kind: 'material', name: people.name, description: people.description, docHash: await docs.put(withLanguoid(people.doc, languoid)), count: people.doc.terms!.length, language: lang });
  await docs.flush();
  // What the language took, so a later look at Aquifer's catalog can tell what is new.
  await rpc(sb, 'import_run_put_part', { p_run: run.id, p_part: lang, p_ids: releaseIds(await catalog(deps) ?? [], lang) });
  return { items };
}
