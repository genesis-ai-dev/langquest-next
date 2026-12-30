/**
 * The `ebible` importer's steps (docs/publisher-imports.md,
 * docs/decisions/2026-12-08-ebible-bibles-come-in-with-their-licences.md):
 * a language a part, a Bible a step, as `aquifer-bibles` builds its Bibles.
 * A step reads eBible's list of Bibles (kept for a few minutes, so a
 * schedule reads it once, not once a Bible), the Bible's copyright page for
 * its licence, and its zip of USFM books; it numbers the Bible by the library
 * versification its text fits. A Bible with no licence that lets LangQuest
 * share it, no book of the 66, or a numbering none of the library's is left
 * out, and the log says why.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { lastVersesOfDoc, numberingOf, NUMBERINGS, type Numbering } from './aquiferBibles';
import {
  EBIBLE_AGENT, EBIBLE_CATALOG, ebibleCatalog, ebibleChunk, ebibleCopyright, ebibleLicence, ebibleRelease, ebiblesIn, ebibleSource, ebibleZip, numberingByOverruns, usfmBook, type EbibleRow
} from './ebibleBibles';
import { docFits, keepVersification, libraryVersification, rpc, RunDocs, SourceBusy, sourceFetch } from './importDocs';
import { languoidOf, withLanguoid } from './languoidLink';
import type { Cursor, ImportDeps, ImportedItem, OpenRun } from './publisherImport';
import type { LastVerses } from './bibleNumberings';
import { zipEntries, zipFile } from '@langquest-next/own-content/zip';

/** How long a step keeps eBible's list of Bibles (0.7 MB) before reading it again. */
const EBIBLE_CATALOG_MS = 10 * 60 * 1000;
/** A Bible's zip larger than this is left out: eBible's biggest, with every word's Strong's number, are under 10 MB. */
const EBIBLE_MAX_ZIP_BYTES = 40_000_000;

let catalogKept: { at: number; rows: EbibleRow[] } | null = null;

/** Forget the list of Bibles a step kept: a test's next run reads it again. */
export function forgetEbibleCatalog(): void { catalogKept = null; }

/** A file from eBible, with the importer's name on the request; null when eBible has none. */
async function ebibleGet(deps: ImportDeps, url: string): Promise<Uint8Array<ArrayBuffer> | null> {
  const res = await sourceFetch(deps, url, { headers: { 'user-agent': EBIBLE_AGENT } });
  if (res.status === 404) return null;
  if (res.status === 429) throw new SourceBusy(`${url}: HTTP 429`);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (deps.meter) {
    deps.meter.bytes += bytes.length;
    deps.meter.requests = (deps.meter.requests ?? 0) + 1;
  }
  return bytes;
}

/** eBible's list of Bibles, read again once it is older than EBIBLE_CATALOG_MS. */
async function ebibleRows(deps: ImportDeps): Promise<EbibleRow[]> {
  const now = (deps.now ?? Date.now)();
  if (catalogKept && now - catalogKept.at < EBIBLE_CATALOG_MS) return catalogKept.rows;
  const bytes = await ebibleGet(deps, EBIBLE_CATALOG);
  if (!bytes) throw new Error('eBible.org has no list of Bibles');
  const rows = ebibleCatalog(new TextDecoder().decode(bytes));
  if (!rows.length) throw new Error('eBible.org\'s list of Bibles is empty');
  catalogKept = { at: now, rows };
  return rows;
}

/**
 * One language: the next of its Bibles, then where it got to. Answers the
 * items it made once every Bible is done (none when it has no Bible to
 * bring in), with each Bible's release kept for the daily look for news.
 */
export async function importEbibleLanguage(sb: SupabaseClient, deps: ImportDeps, run: OpenRun, lang: string): Promise<{ items: ImportedItem[] } | { at: NonNullable<Cursor['at']> }> {
  const bibles = ebiblesIn(await ebibleRows(deps), lang);
  if (!bibles.length) return { items: [] };
  const key = (b: EbibleRow) => b.id.toLowerCase();
  const lists = { ...(run.cursor.at?.part === lang ? run.cursor.at.lists ?? {} : {}) };
  const next = bibles.find((b) => !(key(b) in lists));
  if (next) {
    const same = (x: EbibleRow) => x.title.trim().toLowerCase();
    lists[key(next)] = await importEbible(sb, deps, run, next, bibles.some((o) => o !== next && same(o) === same(next)));
    if (bibles.some((b) => !(key(b) in lists))) return { at: { part: lang, books: {}, lists } };
  }
  const items = bibles.flatMap((b) => (lists[key(b)] ? [lists[key(b)]!] : []));
  if (items.length) await rpc(sb, 'import_run_put_part', { p_run: run.id, p_part: lang, p_ids: bibles.map(ebibleRelease) });
  return { items };
}

/** Why a Bible is left out, in the Worker's log. */
const leftOut = (b: EbibleRow, why: string): null => { console.warn(`ebible: ${b.id} (${b.language}) ${why}; left out`); return null; };

/** One Bible: its licence, its books from its zip, numbered by the library versification its text fits; a `twin` shares its title with another of its language. Null when it is left out. */
async function importEbible(sb: SupabaseClient, deps: ImportDeps, run: OpenRun, b: EbibleRow, twin: boolean): Promise<ImportedItem | null> {
  const page = await ebibleGet(deps, ebibleCopyright(b.id));
  const licence = page ? ebibleLicence(new TextDecoder().decode(page)) : null;
  if (!licence) return leftOut(b, 'has no licence that lets LangQuest share it');
  const zip = await ebibleGet(deps, ebibleZip(b.id));
  if (!zip) return leftOut(b, 'has no USFM zip');
  if (zip.length > EBIBLE_MAX_ZIP_BYTES) return leftOut(b, `has a zip of ${zip.length} bytes`);
  let entries;
  try { entries = zipEntries(zip); } catch { return leftOut(b, 'has a zip that cannot be read'); }
  const books: NonNullable<ReturnType<typeof usfmBook>>[] = [];
  for (const e of entries.filter((x) => /\.(usfm|sfm)$/i.test(x.name)).sort((x, y) => x.name.localeCompare(y.name))) {
    const text = new TextDecoder().decode(await zipFile(zip, e));
    if (deps.meter) deps.meter.bytes += text.length;
    const book = usfmBook(text);
    if (!book || books.some((x) => x.doc.book === book.doc.book)) continue;
    if (!docFits(book.doc)) { console.warn(`ebible: ${b.id} ${book.doc.book} is too big for one document; left out`); continue; }
    books.push(book);
  }
  if (!books.length) return leftOut(b, 'has no book of the 66');
  const systems = {} as Record<Numbering, LastVerses>;
  const found = new Map<Numbering, { hash: string; body: string }>();
  for (const n of NUMBERINGS) {
    const v = await libraryVersification(sb, n);
    if (v) found.set(n, v);
    systems[n] = v ? lastVersesOfDoc(JSON.parse(v.body) as { maxVerses: Record<string, (string | number)[]> }) : {};
  }
  const numbering = numberingOf(books.map((x) => x.doc), systems) ?? numberingByOverruns(books.map((x) => x.doc), systems);
  const versification = numbering ? found.get(numbering) : undefined;
  if (!versification) return leftOut(b, 'fits none of the library\'s numberings');
  const docs = new RunDocs(sb, run.id);
  const v11n = await keepVersification(docs, versification);
  const kept: { book: string; name: string; doc: string }[] = [];
  // Each book is let go once kept, so a whole Bible is not held twice.
  for (let x = books.shift(); x; x = books.shift()) kept.push({ book: x.doc.book, name: x.name, doc: await docs.put(x.doc) });
  const source = ebibleSource(b, licence, v11n, kept, twin);
  const docHash = await docs.put(withLanguoid(source.doc, await languoidOf(sb, b.language)));
  await docs.flush();
  return { itemId: source.itemId, kind: 'material', name: source.name, description: source.description, docHash, count: kept.length, language: b.language };
}

/**
 * What eBible has now that the published import of each language did not
 * take: a Bible new to the language (added), or one eBible changed since
 * (updated: its date moved). A language with nothing new is not in the answer.
 */
export async function ebibleNews(deps: ImportDeps, parts: Record<string, string[]>): Promise<Record<string, { added: number; updated: number }>> {
  const rows = await ebibleRows(deps);
  const found: Record<string, { added: number; updated: number }> = {};
  const idOf = (release: string) => release.slice(0, release.lastIndexOf('@'));
  for (const [lang, before] of Object.entries(parts)) {
    const had = new Map(before.map((r) => [idOf(r), r]));
    let added = 0, updated = 0;
    for (const now of ebiblesIn(rows, lang).map(ebibleRelease)) {
      const was = had.get(idOf(now));
      if (was === undefined) added++; else if (was !== now) updated++;
    }
    if (added || updated) found[lang] = { added, updated };
  }
  return found;
}

/** A run of LangQuest's own `ebible` importer, as `continueEbible` reads them. */
export interface EbibleRun { options: { languages?: string[] } | null; requested_at: string; requested_by: string; accepted_at: string | null; failed_at: string | null; withdrawn_at: string | null }

/** How long after a run is published the next is asked for: a failed try is tried again each schedule till then, and then the chain rests. */
export const EBIBLE_NEXT_MS = 60 * 60 * 1000;

/**
 * The languages LangQuest's `ebible` runs took or are taking: those of a run
 * that is open, finished or published. A failed or withdrawn run's
 * languages are not, so asking again takes them up. Null while a run is
 * open or waits to be published: one run at a time.
 */
export function ebibleCovered(runs: readonly EbibleRun[]): Set<string> | null {
  const covered = new Set<string>();
  for (const r of runs) {
    if (r.failed_at || r.withdrawn_at) continue;
    if (!r.accepted_at) return null;
    for (const l of r.options?.languages ?? []) covered.add(l);
  }
  return covered;
}

/**
 * Languages with a Bible the first reader of USFM got wrong: verses missing
 * (one right after a heading), words missing (a table's numbers, a list's
 * first line) or words too many (a Hebrew letter's name in Psalm 119). Every
 * Bible eBible had on 2026-12-30 was read both ways to find them: 72 Bibles.
 * They come in again, once
 * (docs/decisions/2026-12-30-ebible-bibles-are-read-as-an-organizations-own.md).
 */
export const EBIBLE_AGAIN: readonly string[] = [
  'app', 'asm', 'ben', 'bsj', 'ceb', 'cmn', 'cth', 'dnv', 'eng', 'epo', 'fra', 'gaz', 'gnn', 'hat', 'hil', 'hne', 'ita',
  'jpn', 'kan', 'kij', 'lin', 'lit', 'lug', 'mal', 'mar', 'mdy', 'mkw', 'mya', 'nag', 'nya', 'ory', 'pol', 'pon', 'por',
  'rhg', 'rki', 'rus', 'spa', 'sus', 'tam', 'tel', 'tha', 'tiw', 'tur', 'tvn', 'twi', 'uig', 'ulk', 'urd', 'yon', 'yor'
];
/** When the reader that gets them right came: a run asked for after this has read a language again. */
export const EBIBLE_AGAIN_SINCE = Date.parse('2026-12-30T22:00:00Z');

/** The languages of EBIBLE_AGAIN no run has read again, or null while a run is open. */
export function ebibleToReadAgain(runs: readonly EbibleRun[]): Set<string> | null {
  const done = ebibleCovered(runs.filter((r) => Date.parse(r.requested_at) >= EBIBLE_AGAIN_SINCE));
  return done && new Set(EBIBLE_AGAIN.filter((l) => !done.has(l)));
}

/**
 * Each schedule, after LangQuest's runs are published: when staff started
 * eBible's languages, the latest run was published less than EBIBLE_NEXT_MS
 * ago and none is under way, ask for the next ones, as the person who asked
 * for the latest did. The languages to read again (EBIBLE_AGAIN) go first,
 * however long ago the latest run was. Answers the languages asked for, or
 * none. Reads eBible's list only when a run was just published or a language
 * is to be read again.
 */
export async function continueEbible(sb: SupabaseClient, deps: ImportDeps): Promise<string[]> {
  const { data, error } = await sb.from('import_runs').select('options, requested_at, requested_by, accepted_at, failed_at, withdrawn_at')
    .eq('org_id', 'langquest').eq('importer', 'ebible').order('requested_at', { ascending: true });
  if (error) throw new Error(`import_runs: ${error.message}`);
  const runs = (data ?? []) as EbibleRun[];
  const latest = runs.at(-1);
  // Only a chain staff started, whose latest run was published.
  if (!latest?.accepted_at || !latest.requested_by.startsWith('staff: ')) return [];
  const again = ebibleToReadAgain(runs);
  if (!again?.size && (deps.now ?? Date.now)() - Date.parse(latest.accepted_at) > EBIBLE_NEXT_MS) return [];
  const covered = ebibleCovered(runs);
  if (!again || !covered) return [];
  const rows = await ebibleRows(deps);
  const next = again.size ? ebibleChunk(rows.filter((r) => again.has(r.language)), new Set()) : ebibleChunk(rows, covered);
  if (!next.length) return [];
  const answer = await rpc<{ ok: boolean; reason?: string }>(sb, 'import_request_staff', {
    p_org: 'langquest', p_importer: 'ebible', p_options: { languages: next }, p_by: latest.requested_by.slice('staff: '.length)
  });
  if (!answer?.ok) { console.warn(`ebible: the next run was not asked for (${answer?.reason ?? 'no answer'})`); return []; }
  return next;
}
