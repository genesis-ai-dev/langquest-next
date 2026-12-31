/**
 * What an organization gave us, read into one shape whatever file it came in
 * (docs/own-content.md): each file is a list of parts (a paragraph, a row, a
 * picture), in the order the file has them. The saved rules (rules.ts) say
 * what each part becomes, and the count (count.ts) goes through the same
 * parts to say which of them the app shows. Nothing is dropped here: a part
 * the reader finds and cannot use is still a part, so the count sees it.
 */

import type { BibleBook } from './usfm/bible';
import type { ParatextProject } from './usfm/paratext';

/** `bible`: a book of a Bible in USFM or USX. */
export type FileKind = 'bible' | 'document' | 'table' | 'picture' | 'recording' | 'video' | 'other';

/**
 * Why a whole file could not be read. `pdf_scanned`: its pages are pictures of
 * words. `pdf_slow`: it was not read in the time a file has. `pdf_reader`: the
 * program that reads PDF files did not arrive, which says nothing about the file.
 * `pdf_pictures`: a page of a PDF whose words were read and whose pictures were not.
 */
export type FileProblem = 'pdf_scanned' | 'pdf_locked' | 'pdf_slow' | 'pdf_reader' | 'pdf_pictures' | 'old_office' | 'unknown_type' | 'broken' | 'too_big' | 'empty';

/** Where in a document a paragraph stood, when that is not its running text. */
export type PartPlace = 'page_edge' | 'drawing' | 'footnote' | 'table';

export interface TextPart {
  kind: 'text';
  id: string;
  /** Inline markdown, as a study step's text: `**bold**`, `[label](address)`. */
  text: string;
  /** A heading's level, 1 the largest. */
  level?: number;
  list?: 'bullet' | 'number';
  /** Its number in a numbered list. */
  n?: number;
  /** The name its program gives its look ("Intense Quote"), when it is not the plain one. */
  style?: string;
  /** The whole paragraph is bold. */
  bold?: boolean;
  place?: PartPlace;
}

/** A picture, recording or video that stands in a document at this place; `file` is the path of its own `SourceFile`. */
export interface MediaPart {
  kind: 'media';
  id: string;
  file: string;
  /** What the document says about it (its alternative text). */
  label?: string;
}

/** A row of a table file, its cells in the order of the file's `columns`. */
export interface RowPart {
  kind: 'row';
  id: string;
  cells: string[];
}

export type SourcePart = TextPart | MediaPart | RowPart;

/** One way a dictionary's rows make key words: for someone who reads `language`, the columns that hold what. */
export interface Lexicon { language: string; columns: Partial<Record<'id' | 'term' | 'gloss' | 'body' | 'match' | 'picture' | 'recording', string>> }

export interface SourceFile {
  /** Its path as it was given, "Luke/Luke 01.docx"; a sheet "Notes.xlsx › Luke"; a picture inside a document "Luke 01.docx › image1.png". */
  path: string;
  kind: FileKind;
  bytes: number;
  parts: SourcePart[];
  /** A table file's column names. */
  columns?: string[];
  /** A dictionary or word list (readLexicon.ts) says itself what its columns are; its rows with the same word are one key word. The first way is the file's own language's. */
  lexicon?: Lexicon[];
  /** The SHA-256 of a picture's, recording's or video's bytes, when the reader worked it out: the same file twice is one file. */
  hash?: string;
  /** A picture that stands inside this document. */
  inside?: string;
  problem?: FileProblem;
  /** A USFM file's book. Its parts are the book's own (usfm/bible.ts), so `parts` is empty. */
  bible?: BibleBook;
  /** A Paratext project's settings, and what it calls the books. */
  project?: ParatextProject;
  bookNames?: Record<string, string>;
  /** A file Paratext keeps for itself beside the books: not content. */
  helper?: boolean;
}

/**
 * Each part named by its own words, not by its place in the file: what an
 * admin left out or put somewhere stays so when the file comes again with a
 * paragraph more above it. The same words twice are told apart in order.
 */
export function namedByWords(under: string, parts: readonly SourcePart[]): SourcePart[] {
  const seen = new Map<string, number>();
  return parts.map((p) => {
    const words = p.kind === 'text' ? p.text : p.kind === 'media' ? p.file : p.cells.join('\t');
    // FNV-1a: short, the same on every device, and good enough within one file.
    let h = 0x811c9dc5;
    for (let i = 0; i < words.length; i++) h = Math.imul(h ^ words.charCodeAt(i), 0x01000193);
    const name = `${p.kind[0]}${(h >>> 0).toString(36)}`;
    const n = (seen.get(name) ?? 0) + 1;
    seen.set(name, n);
    return { ...p, id: `${under}#${name}${n > 1 ? `.${n}` : ''}` };
  });
}

/** Between a file and what is inside it. No file name has it. */
export const INSIDE = ' › ';

export const fileName = (path: string): string => path.split(INSIDE).pop()!.split('/').pop()!;
export const stemOf = (path: string): string => fileName(path).replace(/\.[A-Za-z0-9]{1,5}$/, '');
export const extOf = (path: string): string => (/\.([A-Za-z0-9]{1,5})$/.exec(fileName(path))?.[1] ?? '').toLowerCase().replace(/^jpeg$/, 'jpg').replace(/^htm$/, 'html');

const KINDS: Record<string, FileKind> = {
  usfm: 'bible', sfm: 'bible', usx: 'bible',
  docx: 'document', pdf: 'document', md: 'document', markdown: 'document', txt: 'document', html: 'document',
  xlsx: 'table', csv: 'table', tsv: 'table', json: 'table', lift: 'table', tbx: 'table',
  jpg: 'picture', png: 'picture', webp: 'picture', gif: 'picture',
  mp3: 'recording', m4a: 'recording', wav: 'recording', ogg: 'recording', aac: 'recording',
  mp4: 'video', webm: 'video'
};

/** The endings of each kind of file, as `KINDS` has them. */
export const ENDINGS = Object.entries(KINDS).reduce<Record<FileKind, string[]>>((all, [ending, kind]) => { all[kind].push(ending); return all; }, { bible: [], document: [], table: [], picture: [], recording: [], video: [], other: [] });

/** What a file is, by its name. */
export const kindOfFile = (path: string): FileKind => KINDS[extOf(path)] ?? 'other';

/** Sound that a phone does not play, and that the browser makes into what it plays when it is a team's own recording (WhatsApp's voice notes are .opus). */
const MORE_SOUND = ['flac', 'opus', 'oga', 'mka'];
/** The endings of the files that can be a team's own recording. */
export const SOUND_ENDINGS = [...ENDINGS.recording, ...MORE_SOUND];
export const isSoundFile = (path: string): boolean => SOUND_ENDINGS.includes(extOf(path));

/** Why a file of a type the reader does not take is not read. */
export function problemOfType(path: string): FileProblem {
  const ext = extOf(path);
  return ['doc', 'xls', 'ppt', 'pptx', 'rtf', 'odt', 'ods', 'pages', 'numbers'].includes(ext) ? 'old_office' : 'unknown_type';
}

/** Files a computer adds to a folder by itself: nobody's content. */
export const isJunkFile = (path: string): boolean =>
  path.split('/').some((p) => p.startsWith('.') || p.startsWith('~$') || p === '__MACOSX' || p === 'Thumbs.db' || p === 'desktop.ini');
