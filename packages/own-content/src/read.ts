/** Any file an organization gives, read into parts (source.ts). */
import { isLexiconHelper, looksLikeLift, looksLikeTbx, readLift, readTbx } from './readLexicon';
import { readCsv, readExcel, readJson } from './readTable';
import { PdfRefused, readPdf, type OpenPdf } from './readPdf';
import { htmlParts, markdownParts } from './readText';
import { readWord } from './readWord';
import { rulesError, type ContentRules } from './rules';
import { looksLikeUsfm, readUsfm } from './usfm/bible';
import { paratextBookNames, paratextSettings } from './usfm/paratext';
import { looksLikeUsx, usxToUsfm } from './usfm/usx';
import { extOf, fileName, isJunkFile, kindOfFile, namedByWords, problemOfType, type SourceFile } from './source';
import { zipEntries, zipFile } from './zip';

export interface GivenFile {
  path: string;
  bytes: number;
  read(): Promise<Uint8Array<ArrayBuffer>>;
  /** The file itself, where the computer has it: a long recording is read a piece at a time. */
  blob?: Blob;
}
/** A file as read, and where to get the bytes of each picture, recording and video. */
export interface ReadResult { files: SourceFile[]; media: Map<string, GivenFile> }

/** What the reader asks of the browser it runs in. */
export interface ReadHost {
  /** Can it draw this picture? One that it cannot is counted, not found when it is published. */
  opens?: (bytes: Uint8Array<ArrayBuffer>) => Promise<boolean>;
  /** Opens a PDF. It throws `PdfRefused` for one that cannot be read. */
  openPdf?: OpenPdf;
}

/** The most one file may weigh (packages/core MAX_FILE_BYTES, the store's own limit). */
export const MAX_GIVEN_BYTES = 50 * 1024 * 1024;

/** The most saved rules may weigh (the database's limit, migration 20261228220000). */
const MAX_RULES_BYTES = 2 * 1024 * 1024;

/** The zip that LangQuest staff download of a request (apps/web/worker/contentRequests.ts), with " (1)" or the like when a browser saved it twice. */
const REQUEST_ZIP = /^content-[0-9a-f]{8}(-\d+)?( ?\(\d+\))?\.zip$/i;

/**
 * The files of a zip archive as files of their own; anything else as it is.
 * A request's zip gives the paths the organization gave, so rules made from
 * it fit the organization's own files.
 */
export async function unpack(given: readonly GivenFile[]): Promise<GivenFile[]> {
  const out: GivenFile[] = [];
  for (const g of given) {
    if (isJunkFile(g.path)) continue;
    if (extOf(g.path) !== 'zip') { out.push(g); continue; }
    let bytes: Uint8Array<ArrayBuffer>;
    try {
      bytes = await g.read();
      const names = zipEntries(bytes).filter((e) => !e.name.endsWith('/') && !isJunkFile(e.name));
      const dir = REQUEST_ZIP.test(g.path) ? '' : `${g.path.replace(/\.zip$/i, '')}/`;
      // Read again when asked, so an archive of recordings is not held inflated.
      for (const e of names) out.push({ path: `${dir}${e.name}`, bytes: e.size, read: async () => { const b = await zipFile(bytes, e); return new Uint8Array(b); } });
    } catch { out.push(g); }
  }
  return out;
}

const words = (b: Uint8Array) => {
  // Windows programs save text as UTF-16 with a mark at its start.
  const enc = b[0] === 0xff && b[1] === 0xfe ? 'utf-16le' : b[0] === 0xfe && b[1] === 0xff ? 'utf-16be' : 'utf-8';
  return new TextDecoder(enc).decode(b);
};

const sha256 = async (b: Uint8Array<ArrayBuffer>) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map((x) => x.toString(16).padStart(2, '0')).join('');

/**
 * One file (not a zip archive), read. A file that cannot be read is a file
 * with a `problem`, never an error.
 */
export async function readGiven(g: GivenFile, host: ReadHost = {}): Promise<ReadResult> {
  const r = await readAny(g, host);
  const files: SourceFile[] = [];
  for (const f of r.files) {
    // The same picture in a document and beside it is one picture.
    const from = f.kind === 'picture' && !f.problem ? r.media.get(f.path) : undefined;
    const bytes = from ? await from.read() : undefined;
    const broken = bytes && host.opens && !(await host.opens(bytes));
    if (broken) r.media.delete(f.path);
    files.push({ ...f, parts: namedByWords(f.path, f.parts), ...(broken ? { problem: 'broken' as const } : bytes ? { hash: await sha256(bytes) } : {}) });
  }
  return { files, media: r.media };
}

/** The saved rules in a file (an admin's or LangQuest's `contentRules@1`), or null when it is content. */
export async function rulesFrom(g: GivenFile): Promise<ContentRules | null> {
  if (extOf(g.path) !== 'json' || g.bytes > MAX_RULES_BYTES) return null;
  try {
    const value: unknown = JSON.parse(words(await g.read()));
    return rulesError(value) === null ? (value as ContentRules) : null;
  } catch { return null; }
}

function bibleFile(base: SourceFile, text: string): SourceFile {
  const bible = readUsfm(looksLikeUsx(text) ? usxToUsfm(text) : text);
  return { ...base, kind: 'bible', bible, ...(bible.pieces.length || bible.code ? {} : { problem: 'empty' as const }) };
}

/** A dictionary or a word list in XML, whatever its name ends with; null for any other file. */
const lexiconFile = (path: string, bytes: number, text: string): SourceFile | null =>
  (looksLikeLift(text) ? readLift(path, bytes, text) : looksLikeTbx(text) ? readTbx(path, bytes, text) : null);

/** A file whose name does not say what it is: a project's settings, or a book under an ending Paratext was told to use. */
async function readOther(g: GivenFile, base: SourceFile): Promise<SourceFile> {
  if (isLexiconHelper(g.path)) return { ...base, helper: true };
  const problem = problemOfType(g.path);
  if (problem !== 'unknown_type' || g.bytes > MAX_GIVEN_BYTES) return { ...base, problem };
  try {
    const text = words(await g.read());
    if (looksLikeUsfm(text) || looksLikeUsx(text)) return bibleFile(base, text);
    const lexicon = lexiconFile(g.path, g.bytes, text);
    if (lexicon) return lexicon;
    const settings = /^(settings\.xml|.+\.ssf)$/i.test(fileName(g.path)) ? paratextSettings(text) : null;
    if (settings) return { ...base, project: settings, helper: true };
    const names = /^booknames\.xml$/i.test(fileName(g.path)) ? paratextBookNames(text) : null;
    if (names) return { ...base, bookNames: names, helper: true };
  } catch { return { ...base, problem: 'broken' }; }
  return { ...base, problem };
}

/**
 * The files of a Paratext project, told from content: what Paratext keeps
 * beside the books (its settings, notes, word lists, print pages) is no part
 * of an organization's Bible, so nobody is told that it is missing.
 */
export function settleParatext(files: readonly SourceFile[]): SourceFile[] {
  const dirs = files.flatMap((f) => (f.project ? [f.path.slice(0, f.path.length - fileName(f.path).length)] : []));
  if (!dirs.length) return [...files];
  return files.map((f) => {
    // A project given with no folder around it stands beside whatever else was given.
    if (f.kind === 'bible' || f.helper || !dirs.some((d) => (d ? f.path.startsWith(d) : f.kind === 'other'))) return f;
    return { path: f.path, kind: f.kind, bytes: f.bytes, parts: [], helper: true, ...(f.inside ? { inside: f.inside } : {}) };
  });
}

async function readAny(g: GivenFile, host: ReadHost): Promise<ReadResult> {
  const kind = kindOfFile(g.path);
  const media = new Map<string, GivenFile>();
  const base: SourceFile = { path: g.path, kind, bytes: g.bytes, parts: [] };
  if (kind === 'other') return { files: [await readOther(g, base)], media };
  if (g.bytes > MAX_GIVEN_BYTES) return { files: [{ ...base, problem: 'too_big' }], media };
  if (g.bytes === 0) return { files: [{ ...base, problem: 'empty' }], media };
  if (kind !== 'document' && kind !== 'table' && kind !== 'bible') { media.set(g.path, g); return { files: [base], media }; }
  try {
    const bytes = await g.read();
    const ext = extOf(g.path);
    if (ext === 'docx' || ext === 'pdf') {
      const r = ext === 'pdf' ? await readPdf(g.path, bytes, host.openPdf) : await readWord(g.path, bytes);
      for (const m of r.inside) if (!m.file.problem) media.set(m.file.path, { path: m.file.path, bytes: m.bytes.length, read: async () => new Uint8Array(m.bytes) });
      return { files: [r.file, ...r.inside.map((m) => m.file)], media };
    }
    if (ext === 'xlsx') return { files: await readExcel(g.path, bytes), media };
    const text = words(bytes);
    if (kind === 'bible' || (ext === 'txt' && looksLikeUsfm(text))) return { files: [bibleFile(base, text)], media };
    if (ext === 'lift' || ext === 'tbx') return { files: [lexiconFile(g.path, g.bytes, text) ?? { ...base, problem: 'broken' }], media };
    if (ext === 'json') return { files: readJson(g.path, g.bytes, JSON.parse(text)), media };
    if (ext === 'csv' || ext === 'tsv') return { files: [readCsv(g.path, g.bytes, text)], media };
    const parts = ext === 'html' ? htmlParts(g.path, text) : markdownParts(g.path, text);
    return { files: [{ ...base, parts, ...(parts.length ? {} : { problem: 'empty' as const }) }], media };
  } catch (e) {
    return { files: [{ ...base, problem: e instanceof PdfRefused ? e.problem : 'broken' }], media };
  }
}
