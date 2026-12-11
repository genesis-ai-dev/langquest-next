/**
 * The `aquifer-uw` importer's steps (docs/publisher-imports.md):
 * unfoldingWord's Translation Notes, Questions and Words a language, a few
 * books a step (server/aquiferUw.ts builds the documents).
 */
import type { HelpBookDoc } from '@langquest-next/core';
import type { SupabaseClient } from '@supabase/supabase-js';
import { BOOKS, type AquiferArticle } from './fiaAquifer';
import { uwCredit, uwNotesBook, uwNotesSet, uwQuestionsBook, uwQuestionsSet, uwWordsList, UW_REPOS, wordArticle } from './aquiferUw';
import { bookArticles, BOOKS_PER_STEP, catalog, folder, releaseIds } from './aquiferSource';
import { docFits, docsOfBook, englishVersification, MAX_DOC_BYTES, rpc, RunDocs } from './importDocs';
import { languoidOf, withLanguoid } from './languoidLink';
import type { BookDoc, Cursor, ImportDeps, ImportedItem, OpenRun } from './publisherImport';

/** The source's JSON a step of unfoldingWord's notes reads before it saves and lets the next step go on: English Psalms alone is 11 MB. */
const STEP_BYTES = 20_000_000;

/**
 * One language of unfoldingWord's Translation Notes, Words and Questions:
 * the notes and the questions a few books a step (`BOOKS_PER_STEP`, or
 * `STEP_BYTES` of JSON), each book a `helpBook@1` or, when big, several by
 * chapter; then the words in a step of their own; then the language's set of
 * notes, set of questions and key words. Each item credits the publisher
 * Aquifer's catalog names for that language, so a step that cannot read the
 * catalog tries again later. Answers the items it made (none when Aquifer
 * has none of them in that language), or where it got to.
 */
export async function importUwLanguage(sb: SupabaseClient, deps: ImportDeps, run: OpenRun, lang: string): Promise<{ items: ImportedItem[] } | { at: NonNullable<Cursor['at']> }> {
  const editions = await catalog(deps);
  if (!editions) throw new Error('Aquifer\'s catalog did not answer');
  const edition = (code: string) => editions.find((e) => e.resource_code === code && e.language === lang);
  const notesEd = edition(UW_REPOS.notes), wordsEd = edition(UW_REPOS.words), questionsEd = edition(UW_REPOS.questions);
  if (!notesEd && !wordsEd && !questionsEd) return { items: [] };
  const docs = new RunDocs(sb, run.id);
  const versification = await englishVersification(sb, docs);
  const going = run.cursor.at?.part === lang;
  const books = { ...(going ? run.cursor.at!.books : {}) };
  const questions = { ...(going ? run.cursor.at!.questions ?? {} : {}) };
  const at = () => ({ part: lang, books, ...(questionsEd ? { questions } : {}) });
  const read = () => deps.meter?.bytes ?? 0;
  const from = read();
  const kept = async (parts: { doc: HelpBookDoc; chapters?: [number, number] }[]) => {
    const out: BookDoc[] = [];
    for (const p of parts) out.push({ doc: await docs.put(p.doc), rows: p.doc.rows.length, ...(p.chapters ? { chapters: p.chapters } : {}) });
    return out.length ? out : null;
  };
  let built = 0;
  for (const book of notesEd || questionsEd ? BOOKS : []) {
    const notesDue = !(book in books), questionsDue = !!questionsEd && !(book in questions);
    if (!notesDue && !questionsDue) continue;
    if (built >= BOOKS_PER_STEP || read() - from >= STEP_BYTES) {
      await docs.flush();
      return { at: at() };
    }
    built++;
    // One book's JSON at a time, kept only until its documents are built: English Psalms' notes are 11 MB of it.
    if (notesDue) books[book] = notesEd ? await kept(uwNotesBook(book, await bookArticles(deps, run.source, UW_REPOS.notes, lang, book) ?? [])) : null;
    if (questionsDue) questions[book] = await kept(uwQuestionsBook(book, await bookArticles(deps, run.source, UW_REPOS.questions, lang, book) ?? []));
  }
  // The words are a step of their own: English's are 25 files, 17 MB of JSON.
  if (built && wordsEd) {
    await docs.flush();
    return { at: at() };
  }
  const items: ImportedItem[] = [];
  const languoid = await languoidOf(sb, lang);
  const setItem = async (set: ReturnType<typeof uwNotesSet>, present: { rows: number }[]) =>
    items.push({ itemId: set.itemId, kind: 'material', name: set.name, description: set.description, docHash: await docs.put(withLanguoid(set.doc, languoid)), count: present.reduce((n, b) => n + b.rows, 0), language: lang });
  const presentNotes = BOOKS.flatMap((book) => docsOfBook(books[book]).map((d) => ({ book, ...d })));
  if (presentNotes.length) await setItem(uwNotesSet(lang, versification, uwCredit('Translation Notes', lang, notesEd?.publisher_name), presentNotes), presentNotes);
  const presentQuestions = BOOKS.flatMap((book) => docsOfBook(questions[book]).map((d) => ({ book, ...d })));
  if (presentQuestions.length) await setItem(uwQuestionsSet(lang, versification, uwCredit('Translation Questions', lang, questionsEd?.publisher_name), presentQuestions), presentQuestions);
  const articles: AquiferArticle[] = [];
  const wordsFolder = wordsEd ? await folder(deps, run.source, UW_REPOS.words, lang) : null;
  if (wordsFolder) for await (const list of wordsFolder.articles()) articles.push(...list.map(wordArticle));
  const words = wordsEd ? uwWordsList(lang, versification, uwCredit('Translation Words', lang, wordsEd.publisher_name), articles) : null;
  // A list the server would refuse is left out, so the language's notes and questions still come in.
  if (words && !docFits(words.doc)) console.warn(`${words.itemId}: the list is over ${MAX_DOC_BYTES} bytes; left out`);
  else if (words) items.push({ itemId: words.itemId, kind: 'material', name: words.name, description: words.description, docHash: await docs.put(withLanguoid(words.doc, languoid)), count: words.doc.terms!.length, language: lang });
  await docs.flush();
  if (items.length) await rpc(sb, 'import_run_put_part', { p_run: run.id, p_part: lang, p_ids: releaseIds(editions, lang, Object.values(UW_REPOS)) });
  return { items };
}
