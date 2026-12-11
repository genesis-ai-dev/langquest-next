/**
 * Publisher imports (decisions.md 174, docs/publisher-imports.md): the
 * runs organizations' admins ask for, built by the app Worker's schedule.
 * Each step takes the oldest open run (`import_run_next`, which holds it for
 * a while), builds one more part of it, keeps the documents for the run
 * (nobody can read them yet) and saves where it got to; a run with nothing
 * left finishes with the items an admin then publishes from the app. A step
 * that dies leaves the run to the next one, which starts that part again:
 * documents are named by their content, so nothing is kept twice.
 *
 * This file is the run queue; each importer's steps are beside the pure code
 * that builds its documents. The FIA importer (server/fiaImport.ts) builds
 * one language a step, from Bible Aquifer's repositories under the
 * importer's source (server/fiaAquifer.ts). The Aquifer Open Study Notes
 * importer (`aquifer-notes`, server/aquiferNotesImport.ts) builds a language
 * a few books a step, then its set of notes and its people; unfoldingWord's
 * (`aquifer-uw`, server/aquiferUwImport.ts) its Translation Notes the same
 * way, a big book in parts, then its Translation Words; the United Bible
 * Societies' lexicons (`aquifer-ubs`, server/aquiferUbsImport.ts) a lexicon a
 * step, each a key-word list, then UBS's pictures, a set of pictures on
 * verses: the run reads the English pictures once, and each language takes
 * them with its own titles. Aquifer's open Bibles (`aquifer-bibles`,
 * server/aquiferBiblesImport.ts) and dictionaries (`aquifer-dict`,
 * server/aquiferDictImport.ts) come a Bible or a dictionary a step; DBL's
 * Bibles (`dbl`, server/dblImport.ts) and eBible's (`ebible`,
 * server/ebibleImport.ts) a Bible a part. What the Aquifer importers share
 * in reading the source is server/aquiferSource.ts; what every importer
 * shares in keeping a run's documents is server/importDocs.ts.
 *
 * Once a day the same schedule looks at the source of each published import
 * (`checkImports`) and counts what is new since, for the importer's row in
 * the app.
 *
 * LangQuest's own organization has no admin in the app: staff ask for its
 * runs from scripts/publisher-import.ts, and each schedule publishes the
 * ones that are ready (`publishStaffImports`).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { aquiferNews } from './aquiferSource';
import { importBiblesLanguage } from './aquiferBiblesImport';
import { importDictLanguage } from './aquiferDictImport';
import { importNotesLanguage } from './aquiferNotesImport';
import type { KeptPicture } from './aquiferUbs';
import { importUbsLanguage } from './aquiferUbsImport';
import { importUwLanguage } from './aquiferUwImport';
import type { KeptChapter } from './dblBibles';
import { dblNews, importDblPart } from './dblImport';
import { continueEbible, ebibleNews, importEbibleLanguage } from './ebibleImport';
import { fiaNews, importFiaLanguage } from './fiaImport';
import { ImportProblem, rpc, SourceBusy } from './importDocs';

/** What a step was given: the run, as `import_run_next` answers it. */
export interface OpenRun {
  id: string;
  orgId: string;
  importer: string;
  source: string;
  options: { languages?: string[]; entries?: string[] };
  cursor: Cursor;
  done: number;
  total: number | null;
}

/** An item the run made, as the admin's app publishes it. */
export interface ImportedItem { itemId: string; kind: 'material'; name: string; description: string; docHash: string; count: number; language: string }

/** A book of a set of notes as a run keeps it: its document and how many rows it holds; a part of a big book also its chapters. */
export interface BookDoc { doc: string; rows: number; chapters?: [number, number] }

/**
 * Where a run has got to: what each finished part made, the parts its source
 * lacks, failed tries of the part in hand, and how far that part has got when
 * it takes more than one step (`at`: for notes, each book built so far, in
 * parts when it is big, null for a book the language has no notes for).
 */
export interface Cursor {
  items?: ImportedItem[];
  missing?: string[];
  /** The parts finished, for an importer whose parts are not languages (`dbl`: a Bible each). */
  parts?: string[];
  tries?: number;
  /**
   * unfoldingWord's questions keep their books apart from its notes
   * (`questions`); UBS's lexicons and pictures each list or set built so
   * far, null for one with nothing in it (`lists`, by lexicon, the pictures
   * as `pictures`).
   */
  at?: {
    part: string; books: Record<string, BookDoc | BookDoc[] | null>; questions?: Record<string, BookDoc[] | null>; lists?: Record<string, ImportedItem | null>;
    /** A DBL Bible with a recording: its books' names, numbering, releases, language and each chapter's recording kept so far (`[hash, format]`, by "BOOK chapter"). */
    names?: Record<string, string>; v11n?: string; ids?: string[]; language?: string; audio?: Record<string, KeptChapter>;
    /**
     * An open Bible with a recording (`aquifer-bibles`): each chapter's recording hashed so far (`[hash, bytes]`, by
     * "BOOK chapter"; `['', 0]` for one that did not come), the books whose chapters are all tried, and whether every
     * book is. The Bible is built once they are, each chapter named by hash beside its address
     * (docs/offline-content-plan.md section 8).
     */
    hashed?: { bible: string; chapters: Record<string, [hash: string, bytes: number]>; books: string[]; done?: boolean };
  };
  /**
   * The English set of UBS's pictures the run built first, by hash: every
   * language's pictures are built from it with that language's titles, so a
   * run reads Aquifer's 1,054 pictures once, not once a language.
   */
  pictures?: string;
  /**
   * LangQuest's copies of UBS's pictures the run has kept so far, by picture (`KeptPicture`), and whether every
   * picture has been tried: the run copies them a few a step before it builds a language's set, which names each
   * copy beside the picture's address (docs/offline-content-plan.md section 8).
   */
  pictureFiles?: Record<string, KeptPicture>;
  picturesCopied?: boolean;
}

export interface ImportDeps {
  fetch: typeof fetch;
  /** Milliseconds; a test's clock. */
  now?: () => number;
  /**
   * The source's JSON read so far, in characters, and the files asked for: a
   * schedule stops taking new steps past `IMPORT_BYTES` (a Worker's CPU is
   * limited) or `IMPORT_REQUESTS` (so are its requests).
   */
  meter?: { bytes: number; requests?: number };
  /** Where DBL's API is (`DBL_API_URL`); its own address unless set. */
  dblBase?: string;
  /**
   * Keep a file in the organization's files (`<org>/_org/<hash>.<ext>`, the
   * Worker's R2 bucket), named by its SHA-256: a DBL recording, whose links
   * last minutes.
   */
  keepFile?: (orgId: string, hash: string, bytes: Uint8Array | KeptStream, format: string) => Promise<void>;
  /** Whether the organization's files hold this one already: a film copied for one language is not copied again for the next. */
  hasFile?: (orgId: string, hash: string, format: string) => Promise<boolean>;
  /** Where LangQuest's small copies of films are (`VIDEO_COPIES_RELEASE` unless set: a test's, or the local stack's). */
  videoCopies?: string;
  /**
   * Hash each chapter's recording of an open Bible before it is built (`aquifer-bibles`), a few a step, so the Bible
   * names each by SHA-256 beside its address, as the seed does for the BSB: a phone checks what it downloads and may
   * pass a chapter to a teammate's phone. The Worker and a local run say so; off, a Bible names addresses alone.
   */
  hashAudio?: boolean;
}

/** A file kept as it arrives, its length known first (R2 needs it): a film's copy is too big to hold whole in a Worker. */
export interface KeptStream { body: ReadableStream<Uint8Array>; length: number }

/** The importers there are, and what each is called where a person reads it. */
const IMPORTER_WORKS: Record<string, string> = {
  fia: 'FIA', 'aquifer-notes': 'Aquifer Open Study Notes', 'aquifer-uw': 'unfoldingWord® Translation Notes, Words or Questions',
  'aquifer-ubs': 'United Bible Societies lexicons of animals, plants or human-made things, or UBS Images',
  'aquifer-bibles': 'open Bibles', 'aquifer-dict': 'Bible dictionaries',
  dbl: 'Bibles from the Digital Bible Library', ebible: 'Bibles from eBible.org'
};

/** How long a step holds its run: longer than one part takes, short enough that a dead step's run is soon taken up. */
const LEASE_SECONDS = 15 * 60;
/** How often the source of a published import is looked at for what is new. */
const CHECK_EVERY_SECONDS = 24 * 60 * 60;
/** Sources looked at in one schedule, at most. */
const CHECKS_PER_SCHEDULE = 5;
/** A part that fails this many times fails the run. */
export const MAX_TRIES = 3;
/**
 * How long a run waits after GitHub answers "too many requests" (HTTP 429):
 * the try is not counted, since nothing is wrong with the run, and the import
 * tick comes every minute (decision 174, amended 2026-12-04).
 */
export const RATE_LIMIT_WAIT_SECONDS = 10 * 60;
/** The source's JSON a schedule reads before it takes no more steps: parsing and converting it is most of a step's CPU. */
export const IMPORT_BYTES = 40_000_000;
/**
 * The source's files a schedule asks for before it takes no more steps: a
 * Worker may make 10,000 requests a run, and one step of UBS's pictures asks
 * for 1,055.
 */
export const IMPORT_REQUESTS = 5_000;

/** The parts of a run, in order: its languages. */
const partsOf = (run: OpenRun) =>
  (run.importer === 'dbl' ? [...(run.options.entries ?? [])].map((u) => u.toLowerCase()) : IMPORTER_WORKS[run.importer] ? [...(run.options.languages ?? [])] : []);

/**
 * One step of a run: the next part, then where it got to. Answers the run
 * with its new place when parts are left, and null when the run is over
 * (finished, failed, withdrawn).
 */
export async function importStep(sb: SupabaseClient, deps: ImportDeps, run: OpenRun): Promise<OpenRun | null> {
  const parts = partsOf(run);
  const cursor: Cursor = {
    items: [...(run.cursor.items ?? [])], missing: [...(run.cursor.missing ?? [])], tries: run.cursor.tries ?? 0,
    ...(run.cursor.parts ? { parts: [...run.cursor.parts] } : {}),
    ...(run.cursor.at ? { at: run.cursor.at } : {}), ...(run.cursor.pictures ? { pictures: run.cursor.pictures } : {}),
    ...(run.cursor.pictureFiles ? { pictureFiles: run.cursor.pictureFiles } : {}), ...(run.cursor.picturesCopied ? { picturesCopied: true } : {})
  };
  // A DBL run's parts are Bibles, and two may be in one language: it keeps its finished parts by name.
  const done = new Set([...(run.importer === 'dbl' ? cursor.parts ?? [] : cursor.items!.map((i) => i.language)), ...cursor.missing!]);
  const next = parts.find((p) => !done.has(p));
  if (!next) {
    if (!cursor.items!.length) {
      const failure = run.importer === 'dbl'
        ? 'The Digital Bible Library gave no Bible text or recording that LangQuest can use for what you chose.'
        : run.importer === 'ebible' ? `eBible.org has no Bible LangQuest can share in ${cursor.missing!.join(', ')}.`
        : `Bible Aquifer has no ${IMPORTER_WORKS[run.importer] ?? run.importer} in ${cursor.missing!.join(', ')}.`;
      await rpc(sb, 'import_run_fail', { p_run: run.id, p_failure: failure });
      return null;
    }
    await rpc(sb, 'import_run_finish', { p_run: run.id, p_manifest: cursor.items });
    return null;
  }
  // Count the try before making it, so a part that kills its step still counts.
  if (cursor.tries! >= MAX_TRIES) {
    await rpc(sb, 'import_run_fail', { p_run: run.id, p_failure: `The import stopped at ${next} after ${MAX_TRIES} tries.` });
    return null;
  }
  const save = (c: Cursor, n: number, lease = LEASE_SECONDS) =>
    rpc<boolean>(sb, 'import_run_save', { p_run: run.id, p_cursor: c, p_done: n, p_total: parts.length, p_lease_seconds: lease });
  if (!await save({ ...cursor, tries: cursor.tries! + 1 }, done.size)) return null;
  try {
    if (run.importer === 'aquifer-notes' || run.importer === 'aquifer-uw' || run.importer === 'aquifer-ubs' || run.importer === 'aquifer-bibles' || run.importer === 'aquifer-dict' || run.importer === 'ebible') {
      const by = { 'aquifer-notes': importNotesLanguage, 'aquifer-uw': importUwLanguage, 'aquifer-ubs': importUbsLanguage, 'aquifer-bibles': importBiblesLanguage, 'aquifer-dict': importDictLanguage, ebible: importEbibleLanguage }[run.importer];
      const r: Awaited<ReturnType<typeof by>> & { pictures?: string; pictureFiles?: Record<string, KeptPicture>; picturesCopied?: boolean } = await by(sb, deps, { ...run, cursor }, next);
      if (r.pictures) cursor.pictures = r.pictures;
      if (r.pictureFiles) cursor.pictureFiles = r.pictureFiles;
      if (r.picturesCopied) cursor.picturesCopied = true;
      if ('at' in r) {
        // Part of the language is built: the next step goes on from here, and the tries start again.
        const on: Cursor = { ...cursor, tries: 0, at: r.at };
        if (!await save(on, done.size)) return null;
        return { ...run, cursor: on, done: done.size, total: parts.length };
      }
      if (r.items.length) cursor.items!.push(...r.items); else cursor.missing!.push(next);
      delete cursor.at;
    } else if (run.importer === 'dbl') {
      const r = await importDblPart(sb, deps, { ...run, cursor }, next);
      if ('at' in r) {
        // Part of the Bible is kept: the next step goes on from here, and the tries start again.
        const on: Cursor = { ...cursor, tries: 0, at: r.at };
        if (!await save(on, done.size)) return null;
        return { ...run, cursor: on, done: done.size, total: parts.length };
      }
      if (r.item) { cursor.items!.push(r.item); cursor.parts = [...(cursor.parts ?? []), next]; } else cursor.missing!.push(next);
      delete cursor.at;
    } else {
      const item = run.importer === 'fia' ? await importFiaLanguage(sb, deps, run, next) : null;
      if (item) cursor.items!.push(item); else cursor.missing!.push(next);
    }
  } catch (e) {
    if (e instanceof ImportProblem) {
      await rpc(sb, 'import_run_fail', { p_run: run.id, p_failure: e.message });
      return null;
    }
    // The try is given back, and the run waits longer than a failed step's hold.
    if (e instanceof SourceBusy) await save(cursor, done.size, RATE_LIMIT_WAIT_SECONDS);
    throw e;
  }
  cursor.tries = 0;
  if (!await save(cursor, done.size + 1)) return null;
  return { ...run, cursor, done: done.size + 1, total: parts.length };
}

/**
 * Steps until `budgetMs` has gone or no run is open: what the Worker's
 * schedule runs. A run keeps its step until it is over or time is up; then
 * it is let go, for the next schedule to take up. `budgetBytes` and
 * `budgetRequests` are a Worker's share of the source; a build on a local
 * stack, where no next schedule comes, passes `Infinity` for both.
 */
export async function runImports(
  sb: SupabaseClient, deps: ImportDeps, budgetMs: number, budgetBytes = IMPORT_BYTES, budgetRequests = IMPORT_REQUESTS
): Promise<{ steps: number; errors: number; firstError?: unknown }> {
  const now = deps.now ?? Date.now;
  const until = now() + budgetMs;
  const metered: ImportDeps = { ...deps, meter: deps.meter ?? { bytes: 0 } };
  const spent = () => now() >= until || metered.meter!.bytes >= budgetBytes || (metered.meter!.requests ?? 0) >= budgetRequests;
  let steps = 0, errors = 0;
  let firstError: unknown;
  while (!spent()) {
    let run = await rpc<OpenRun | null>(sb, 'import_run_next', { p_lease_seconds: LEASE_SECONDS });
    if (!run) break;
    try {
      while (run) {
        steps++;
        run = await importStep(sb, metered, run);
        if (run && spent()) {
          await rpc(sb, 'import_run_save', { p_run: run.id, p_cursor: run.cursor, p_done: run.done, p_total: run.total, p_lease_seconds: 60 });
          break;
        }
      }
    } catch (e) {
      // Left to a later schedule, once its hold runs out; the tries it counted stop it going round for ever.
      errors++;
      if (errors === 1) firstError = e;
      console.error(`import ${run?.id ?? ''}`, e);
      break;
    }
  }
  return { steps, errors, ...(errors ? { firstError } : {}) };
}

/**
 * Publish LangQuest's own ready runs that staff asked for
 * (`import_publish_staff_runs`): nobody administers its organization in the
 * app, so its imports publish themselves, shared for every organization to
 * follow, then asks for eBible's next languages (`continueEbible`) when
 * `deps` is given. Answers how many runs it published.
 */
export async function publishStaffImports(sb: SupabaseClient, deps?: ImportDeps): Promise<number> {
  const n = await rpc<unknown>(sb, 'import_publish_staff_runs', {});
  const published = typeof n === 'number' ? n : 0;
  // eBible's languages come a run at a time: the next is asked for once one is published. Its failure is logged, and the next schedule tries again.
  if (deps) await continueEbible(sb, deps).catch((e: unknown) => console.error('ebible: asking for the next languages', e));
  return published;
}

/** A source to look at, as `import_check_next` answers it: what the latest published import of each part took. */
export interface CheckJob { orgId: string; importer: string; source: string; parts: Record<string, string[]> }

/** What is new at the source, by part; only parts with something new. */
export type Found = Record<string, { added: number; updated: number }>;

/** What the source has now that the published imports did not take. A part the source no longer has finds nothing. */
async function sourceNews(deps: ImportDeps, job: CheckJob, sb?: SupabaseClient): Promise<Found> {
  if (job.importer === 'dbl') return sb ? dblNews(sb, deps, job) : {};
  if (job.importer === 'aquifer-notes' || job.importer === 'aquifer-uw' || job.importer === 'aquifer-ubs' || job.importer === 'aquifer-bibles' || job.importer === 'aquifer-dict') {
    return aquiferNews(deps, job.importer, job.parts);
  }
  if (job.importer === 'ebible') return ebibleNews(deps, job.parts);
  return job.importer === 'fia' ? fiaNews(deps, job.source, job.parts) : {};
}

/**
 * Looks at the sources of published imports not looked at for a day (or
 * `staleSeconds`), a few a schedule, and saves what is new at each. A look
 * that fails waits for the next day.
 */
export async function checkImports(sb: SupabaseClient, deps: ImportDeps, staleSeconds = CHECK_EVERY_SECONDS): Promise<{ checked: number; errors: number; firstError?: unknown }> {
  let checked = 0, errors = 0;
  let firstError: unknown;
  const seen = new Set<string>();
  for (let i = 0; i < CHECKS_PER_SCHEDULE; i++) {
    const job = await rpc<CheckJob | null>(sb, 'import_check_next', { p_stale_seconds: staleSeconds });
    // Each source once a pass, however short `staleSeconds` is.
    if (!job || seen.has(`${job.orgId} ${job.importer}`)) break;
    seen.add(`${job.orgId} ${job.importer}`);
    try {
      await rpc(sb, 'import_check_save', { p_org: job.orgId, p_importer: job.importer, p_found: await sourceNews(deps, job, sb) });
      checked++;
    } catch (e) {
      errors++;
      if (errors === 1) firstError = e;
      console.error(`import check ${job.orgId} ${job.importer}`, e);
    }
  }
  return { checked, errors, ...(errors ? { firstError } : {}) };
}
