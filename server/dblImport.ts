/**
 * The `dbl` importer's steps (docs/publisher-imports.md): a Bible from the
 * Digital Bible Library a part, with the organization's own key, its text in
 * a step and its recording a few chapters a step into the organization's
 * files (server/dblApi.ts asks DBL, server/dblBibles.ts builds the
 * documents), and which published Bibles DBL has a newer release of.
 */
import { BIBLE_BOOKS, type SourceBookDoc } from '@langquest-next/core';
import type { SupabaseClient } from '@supabase/supabase-js';
import { BOOKS } from './fiaAquifer';
import { lastVersesOfDoc, numberingOf, NUMBERINGS, type Numbering } from './aquiferBibles';
import { DblBusy, DblPreparing, DblRefused, entryDetails, entryFiles, type DblDeps, type DblDetails, type DblKey } from './dblApi';
import { audioFiles, dblLanguage, dblPart, dblSource, numberingOfVrs, textFiles, usxBook, vrsLastVerses, withAudio, type AudioChapterFile, type KeptChapter } from './dblBibles';
import { docsOfBook, ImportProblem, keepVersification, libraryVersification, rpc, RunDocs, runDocs, SourceBusy, sourceFetch } from './importDocs';
import { languoidOf, withLanguoid } from './languoidLink';
import type { BookDoc, CheckJob, Found, ImportDeps, ImportedItem, OpenRun } from './publisherImport';

/** The organization's DBL key, from the database's Vault (`dbl_key_for`); null once an admin removed it. */
async function dblKeyOf(sb: SupabaseClient, org: string): Promise<DblKey | null> {
  const key = await rpc<DblKey | null>(sb, 'dbl_key_for', { p_org: org });
  return key && typeof key.token === 'string' && typeof key.secret === 'string' ? key : null;
}

/** A file of a DBL release by its short-lived link, counted as the source's text is. */
async function dblFile(deps: ImportDeps, url: string): Promise<string> {
  const res = await sourceFetch(deps, url);
  if (res.status === 429) throw new SourceBusy('DBL: HTTP 429');
  if (!res.ok) throw new Error(`a DBL file: HTTP ${res.status}`);
  const text = await res.text();
  if (deps.meter) {
    deps.meter.bytes += text.length;
    deps.meter.requests = (deps.meter.requests ?? 0) + 1;
  }
  return text;
}

/** DBL's answers as the run's: a refused key stops the run; "busy" and "preparing" wait without counting a try. */
async function asRun<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (e) {
    if (e instanceof DblRefused) throw new ImportProblem('The Digital Bible Library refused your organization\'s key. Enter the key again, then import.');
    if (e instanceof DblBusy || e instanceof DblPreparing) throw new SourceBusy(e.message);
    throw e;
  }
}

/**
 * One Bible from the Digital Bible Library, by DBL's id for it, with the
 * organization's own key: its books from the USX files of its latest
 * release, numbered by its versification file when that is one of the
 * library's, else by its text (as Aquifer's Bibles are). Null when DBL has
 * no text of it the key opens, or its numbering is none of the library's
 * (the log says so).
 */
async function dblText(sb: SupabaseClient, deps: ImportDeps, dbl: DblDeps, key: DblKey, uid: string, docs: RunDocs): Promise<{
  details: DblDetails; language: string; v11n: string; revision: number; books: { book: string; name: string; doc: string; chapters: number }[];
} | null> {
  const details = await asRun(() => entryDetails(dbl, key, uid));
  if (!details || (details.medium && details.medium !== 'text')) return null;
  const language = dblLanguage(details.language?.isoCode);
  if (!/^[a-z]{3}$/.test(language)) {
    console.warn(`dbl: ${uid} has no ISO 639-3 language (${String(details.language?.isoCode)}); left out`);
    return null;
  }
  const files = await asRun(() => entryFiles(dbl, key, uid));
  const picked = files ? textFiles(files.publications) : null;
  if (!files || !picked) return null;
  const books: NonNullable<ReturnType<typeof usxBook>>[] = [];
  for (const { file } of picked.books) {
    const b = usxBook(await dblFile(deps, file.presignedURL));
    if (b) books.push(b);
  }
  if (!books.length) return null;
  const systems = {} as Record<Numbering, ReturnType<typeof lastVersesOfDoc>>;
  const found = new Map<Numbering, { hash: string; body: string }>();
  for (const n of NUMBERINGS) {
    const v = await libraryVersification(sb, n);
    if (v) found.set(n, v);
    systems[n] = v ? lastVersesOfDoc(JSON.parse(v.body) as { maxVerses: Record<string, (string | number)[]> }) : {};
  }
  const vrs = picked.versification ? vrsLastVerses(await dblFile(deps, picked.versification.presignedURL)) : null;
  const numbering = (vrs ? numberingOfVrs(vrs, books.map((b) => b.doc.book), systems) : null) ?? numberingOf(books.map((b) => b.doc), systems);
  const versification = numbering ? found.get(numbering) : undefined;
  if (!versification) {
    console.warn(`dbl: ${uid} (${language}) fits none of the library's numberings; left out`);
    return null;
  }
  const v11n = await keepVersification(docs, versification);
  const kept: { book: string; name: string; doc: string; chapters: number }[] = [];
  for (let b = books.shift(); b; b = books.shift()) kept.push({ book: b.doc.book, name: b.name, doc: await docs.put(b.doc), chapters: b.doc.chapters.length });
  return { details, language, v11n, revision: files.revision, books: kept };
}

/** Chapters of a DBL recording a step copies into the organization's files: a chapter is 1 to 10 MB. */
const DBL_CHAPTERS_PER_STEP = 10;
/** A chapter's recording larger than this is left out: a step holds one in memory, and a Worker has 128 MB. */
const DBL_MAX_CHAPTER_BYTES = 60_000_000;

/** What a DBL part keeps between its steps while its recordings are copied (`Cursor.at`). */
interface DblAt {
  part: string;
  books: Record<string, BookDoc | BookDoc[] | null>;
  names?: Record<string, string>;
  v11n?: string;
  ids?: string[];
  language?: string;
  audio?: Record<string, KeptChapter>;
}

/** SHA-256 of bytes, in hex, as the file store names a file. */
async function bytesHash(bytes: Uint8Array): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>));
  return Array.from(d, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Copy a recording's next chapters from DBL's short-lived links into the
 * organization's files (`<org>/_org/<hash>.<ext>`, `ImportDeps.keepFile`),
 * a chapter at a time. Answers how many chapters are left.
 */
async function copyDblChapters(deps: ImportDeps, run: OpenRun, chapters: AudioChapterFile[], kept: Record<string, KeptChapter>): Promise<number> {
  if (!deps.keepFile) throw new Error('this importer has no file store to keep recordings in');
  let copied = 0;
  const left = chapters.filter((c) => !kept[`${c.book} ${c.chapter}`]);
  for (const c of left) {
    if (copied >= DBL_CHAPTERS_PER_STEP) break;
    const res = await sourceFetch(deps, c.file.presignedURL);
    if (res.status === 429) throw new SourceBusy('DBL: HTTP 429');
    if (!res.ok) throw new Error(`a DBL recording: HTTP ${res.status}`);
    const length = Number(res.headers.get('content-length') ?? c.file.size ?? 0);
    if (length > DBL_MAX_CHAPTER_BYTES) {
      await res.body?.cancel().catch(() => undefined);
      console.warn(`dbl: ${c.book} ${c.chapter} is ${length} bytes; left out`);
      kept[`${c.book} ${c.chapter}`] = ['', c.format];
      copied++;
      continue;
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (deps.meter) deps.meter.requests = (deps.meter.requests ?? 0) + 1;
    const hash = await bytesHash(bytes);
    await deps.keepFile(run.orgId, hash, bytes, c.format);
    kept[`${c.book} ${c.chapter}`] = [hash, c.format];
    copied++;
  }
  return left.length - copied;
}

/**
 * One part of a DBL run (`dblPart`): a text Bible, as one step; a text Bible
 * with its recording, or a recording alone, over several steps, since each
 * chapter's recording is copied into the organization's files (DBL's links
 * last minutes). Answers the item, null when DBL gave nothing LangQuest can
 * use, or where the part has got to. Remembers each release, so the daily
 * look can tell when DBL has a newer one.
 */
export async function importDblPart(sb: SupabaseClient, deps: ImportDeps, run: OpenRun, part: string): Promise<{ item: ImportedItem | null } | { at: DblAt }> {
  const key = await dblKeyOf(sb, run.orgId);
  if (!key) throw new ImportProblem('Your organization\'s Digital Bible Library key was removed. Enter it again, then import.');
  const dbl: DblDeps = { fetch: deps.fetch, ...(deps.dblBase ? { base: deps.dblBase } : {}) };
  const p = dblPart(part);
  const docs = new RunDocs(sb, run.id);
  const prior = run.cursor.at?.part === part ? (run.cursor.at as DblAt) : null;
  let audioUid = p.audio;
  let at: DblAt;
  if (prior) {
    // Only a part with a recording takes more than one step.
    at = { ...prior, audio: { ...(prior.audio ?? {}) } };
    audioUid ??= p.lone;
  } else {
    if (p.lone) {
      const lone = await asRun(() => entryDetails(dbl, key, p.lone!));
      if (!lone) return { item: null };
      if (lone.medium === 'audio') audioUid = p.lone;
    }
    if (!audioUid) {
      const text = await dblText(sb, deps, dbl, key, p.lone!, docs);
      if (!text) return { item: null };
      const source = dblSource(text.details, text.language, text.v11n, text.books);
      const docHash = await docs.put(withLanguoid(source.doc, await languoidOf(sb, text.language)));
      await docs.flush();
      await rpc(sb, 'import_run_put_part', { p_run: run.id, p_part: part, p_ids: [`rev.${text.revision}`] });
      return { item: { itemId: source.itemId, kind: 'material', name: source.name, description: source.description, docHash, count: text.books.length, language: text.language } };
    }
    if (p.text) {
      const text = await dblText(sb, deps, dbl, key, p.text, docs);
      if (!text) return { item: null };
      await docs.flush();
      at = {
        part, books: Object.fromEntries(text.books.map((b) => [b.book, { doc: b.doc, rows: b.chapters }])),
        names: Object.fromEntries(text.books.map((b) => [b.book, b.name])), v11n: text.v11n, ids: [`rev.${text.revision}`], language: text.language, audio: {}
      };
      // The text is built: the recordings start in the next step, with the tries counted again.
      return { at };
    }
    // A recording alone is numbered as English Bibles are: it has no text to judge by.
    const english = await libraryVersification(sb, 'eng');
    if (!english) throw new Error('the library has no English numbering');
    at = { part, books: {}, names: {}, v11n: await keepVersification(docs, english), ids: [], audio: {} };
  }
  const audioDetails = await asRun(() => entryDetails(dbl, key, audioUid!));
  if (!audioDetails || audioDetails.medium !== 'audio') {
    if (p.text) throw new ImportProblem(`The Digital Bible Library has no recording ${audioUid} your organization's key opens.`);
    return { item: null };
  }
  const language = at.language ?? dblLanguage(audioDetails.language?.isoCode);
  if (!/^[a-z]{3}$/.test(language)) {
    console.warn(`dbl: ${audioUid} has no ISO 639-3 language (${String(audioDetails.language?.isoCode)}); left out`);
    return { item: null };
  }
  const files = await asRun(() => entryFiles(dbl, key, audioUid!));
  const picked = files ? audioFiles(files.publications) : null;
  if (!files || !picked) {
    if (p.text) throw new ImportProblem(`The Digital Bible Library gave no chapter recordings of ${audioUid}.`);
    return { item: null };
  }
  const left = await copyDblChapters(deps, run, picked.chapters, at.audio!);
  if (left > 0) return { at };
  // Every chapter is kept: each book's document is made again with its recordings.
  const kept = Object.fromEntries(Object.entries(at.audio!).filter(([, [hash]]) => hash));
  const bookIds = [...new Set([...Object.keys(at.books), ...Object.keys(kept).map((k) => k.split(' ')[0]!)])].sort((a, b) => BOOKS.indexOf(a) - BOOKS.indexOf(b));
  const textDocs = await runDocs<SourceBookDoc>(sb, deps, run.id, Object.values(at.books).flatMap((b) => docsOfBook(b).map((d) => d.doc)));
  const books: { book: string; name: string; doc: string }[] = [];
  for (const book of bookIds) {
    const textDoc = docsOfBook(at.books[book])[0];
    const doc = withAudio(book, textDoc ? textDocs.get(textDoc.doc) ?? null : null, kept);
    books.push({ book, name: at.names?.[book] ?? BIBLE_BOOKS[BOOKS.indexOf(book)]?.label ?? book, doc: await docs.put(doc) });
  }
  if (!books.length) return { item: null };
  const textDetails = p.text ? await asRun(() => entryDetails(dbl, key, p.text!)) : null;
  const source = textDetails ? dblSource(textDetails, language, at.v11n!, books, audioDetails) : dblSource(audioDetails, language, at.v11n!, books);
  const docHash = await docs.put(withLanguoid(source.doc, await languoidOf(sb, language)));
  await docs.flush();
  await rpc(sb, 'import_run_put_part', { p_run: run.id, p_part: part, p_ids: [...(at.ids ?? []), `${p.text ? 'audio.' : ''}rev.${files.revision}`] });
  return { item: { itemId: source.itemId, kind: 'material', name: source.name, description: source.description, docHash, count: books.length, language } };
}

/** Each published Bible DBL has a newer release of: its revision number has grown. None without the organization's key. */
export async function dblNews(sb: SupabaseClient, deps: ImportDeps, job: CheckJob): Promise<Found> {
  const found: Found = {};
  const key = await dblKeyOf(sb, job.orgId);
  if (!key) return found;
  const dbl: DblDeps = { fetch: deps.fetch, ...(deps.dblBase ? { base: deps.dblBase } : {}) };
  // A Bible with its recording (`<text>-<audio>`) remembers each release: the recording's as `audio.rev.N`.
  const release = (ids: readonly string[], prefix: string) => Math.max(0, ...ids.map((id) => Number(new RegExp(`^${prefix}rev\\.(\\d+)$`).exec(id)?.[1] ?? 0)));
  for (const [part, before] of Object.entries(job.parts)) {
    const p = dblPart(part);
    const looks: [string, string][] = p.text ? [[p.text, ''], [p.audio!, 'audio\\.']] : [[p.lone!, '']];
    for (const [uid, prefix] of looks) {
      const now = (await entryDetails(dbl, key, uid))?.revision ?? 0;
      if (now > release(before, prefix)) { found[part] = { added: 0, updated: 1 }; break; }
    }
  }
  return found;
}
