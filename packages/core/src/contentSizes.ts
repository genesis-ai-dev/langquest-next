import { CONTENT_TYPES, contentFilesOf, contentTypeOfFormat, type ContentFile, type ContentTypeId } from './contentTypes';
import type { LibraryDoc } from './libraryDocs';

/**
 * How much one library document brings with it, by type
 * (docs/offline-content-plan.md section 5): its own text, and the files it
 * names. A document never changes, so its size is worked out once: the
 * server keeps it (`library_document_sizes`) and a phone asks for the sizes
 * of a request's documents in one call, before it fetches any of them. A
 * phone that has the document works out the same answer itself.
 */
export interface DocumentSize {
  /** The shape's version: a phone and the server's pass agree on what a row means. */
  v: typeof SIZES_VERSION;
  /** The type the document's own text is (`contentTypeOfFormat`). */
  type: ContentTypeId | 'setup';
  /** The document's own bytes. */
  text: number;
  /** The files it names, by type, and by chapter where one document holds a book's chapters. */
  files: SizePart[];
}

export interface SizePart {
  type: ContentTypeId;
  /** A source book's chapter, so a request for some chapters counts only theirs. */
  chapter?: number;
  /** The bytes of the files whose size is known. */
  bytes: number;
  /** How many files. */
  files: number;
  /** How many of them have no known size: the sum is then "at least". */
  unsized: number;
}

/** Bumped when what a row means changes: the server's pass then works every document out again. */
export const SIZES_VERSION = 1;

/**
 * A document's size. `textBytes` is the stored document's length in bytes. `sizeOf` may give
 * the size of a file the document names without one (the server's pass looks them up in the
 * file store); a size the document names itself wins. `have` leaves a file out altogether: a
 * phone that holds the document counts only what it still lacks.
 */
export function documentSizeOf(
  doc: LibraryDoc, textBytes: number, sizeOf?: (file: ContentFile) => number | undefined, have?: (file: ContentFile) => boolean
): DocumentSize {
  const parts = new Map<string, SizePart>();
  for (const file of contentFilesOf(doc)) {
    if (have?.(file)) continue;
    const key = `${file.type}:${file.chapter ?? ''}`;
    let part = parts.get(key);
    if (!part) parts.set(key, (part = { type: file.type, ...(file.chapter !== undefined ? { chapter: file.chapter } : {}), bytes: 0, files: 0, unsized: 0 }));
    const found = file.bytes ?? sizeOf?.(file);
    const bytes = typeof found === 'number' && Number.isInteger(found) && found > 0 ? found : undefined;
    part.files += 1;
    if (bytes === undefined) part.unsized += 1;
    else part.bytes += bytes;
  }
  // A format this build gives no type is a later build's: its text counts as setup, which always comes.
  return { v: SIZES_VERSION, type: contentTypeOfFormat(doc.format) ?? 'setup', text: Math.max(0, Math.trunc(textBytes)), files: [...parts.values()] };
}

/** Does this read as a `DocumentSize` of this build's version? What a server row is held to before it is believed. */
export function isDocumentSize(value: unknown): value is DocumentSize {
  if (typeof value !== 'object' || value === null) return false;
  const s = value as Partial<DocumentSize>;
  const count = (n: unknown) => typeof n === 'number' && Number.isInteger(n) && n >= 0;
  return s.v === SIZES_VERSION && typeof s.type === 'string' && count(s.text) && Array.isArray(s.files)
    && s.files.every((p) => typeof p === 'object' && p !== null && typeof p.type === 'string' && count(p.bytes) && count(p.files) && count(p.unsized)
      && (p.chapter === undefined || count(p.chapter)));
}

/** A type's share of a request. */
export interface TypeSize {
  /** Bytes known: the documents' text and the files whose size is known. */
  bytes: number;
  /** Files named. */
  files: number;
  /** Files with no known size: `bytes` is then at least the size, not the size. */
  unsized: number;
}

const none = (): TypeSize => ({ bytes: 0, files: 0, unsized: 0 });

/**
 * The size of some documents, by type. `chapters` limits a document that holds a book by
 * chapter (a source book's recordings) to those chapters; its text comes whole either way,
 * since the document does. A type of a later build's is left out: this build could not show it.
 */
export function sizeByType(sizes: Iterable<DocumentSize>, chapters?: ReadonlySet<number>): Record<ContentTypeId, TypeSize> {
  const out = Object.fromEntries(CONTENT_TYPES.map((t) => [t.id, none()])) as Record<ContentTypeId, TypeSize>;
  const at = (type: string): TypeSize | undefined => (Object.prototype.hasOwnProperty.call(out, type) ? out[type as ContentTypeId] : undefined);
  for (const size of sizes) {
    const text = at(size.type);
    if (text) text.bytes += size.text;
    for (const part of size.files) {
      if (chapters && part.chapter !== undefined && !chapters.has(part.chapter)) continue;
      const to = at(part.type);
      if (!to) continue;
      to.bytes += part.bytes;
      to.files += part.files;
      to.unsized += part.unsized;
    }
  }
  return out;
}
