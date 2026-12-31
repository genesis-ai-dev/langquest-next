/**
 * Files given to the wrong upload (docs/own-content.md, Files in the wrong upload): a Bible or a
 * guide among a team's recordings, and a team's recordings among the guides. The page offers to
 * move them to the upload that reads them; the assistant hears what they are.
 */
import { plainWords } from './inline';
import { bare } from './passages';
import { extOf, isSoundFile, kindOfFile, stemOf, type FileKind, type SourceFile } from './source';
import type { Built } from './build';

/** A file among the recordings that is no recording. */
export interface OtherFile {
  path: string;
  kind: FileKind;
  /** What the reader found in it, for the assistant: a book's code, a table's columns, a document's first words. */
  found: string;
  /** It says what the names of the recordings mean, so it is here on purpose. */
  explains: boolean;
}

const wordsOf = (f: SourceFile): string =>
  [f.columns?.join(' | ') ?? '', ...f.parts.map((p) => (p.kind === 'row' ? p.cells.join(' | ') : p.kind === 'text' ? plainWords(p.text) : ''))].filter(Boolean).join('\n');

/** Does it name one of the sound files? "Story 1" in a cell is the file "Story 1.mp3"; a number alone is no name. */
function names(words: string, sounds: readonly string[]): boolean {
  const all = bare(words);
  return sounds.some((path) => { const stem = bare(stemOf(path)); return stem.length > 2 && !/^\d+$/.test(stem) && all.includes(stem); });
}

/** Should a file of this name be opened to know what it is? A Bible's book can be a .txt, or have an ending that Paratext was told to use. */
export const saysNotWhatItIs = (path: string): boolean => kindOfFile(path) === 'other' || extOf(path) === 'txt';

/** What a file among the recordings is. `read`: what the reader made of it, when it was opened. */
export function otherFile(path: string, read: readonly SourceFile[] | null, sounds: readonly string[]): OtherFile {
  // A workbook is read as a file for each sheet, and a document with the pictures inside it.
  const f = read?.find((x) => x.kind !== 'picture') ?? null;
  const kind = f?.helper ? 'bible' : f?.kind ?? kindOfFile(path);
  if (!f) return { path, kind, found: '', explains: false };
  if (f.helper) return { path, kind, found: 'settings that belong to other files', explains: false };
  if (f.bible) return { path, kind, found: `the book ${f.bible.code || 'without a code'}`, explains: false };
  if (f.problem) return { path, kind, found: `cannot be read (${f.problem})`, explains: false };
  if (f.lexicon) return { path, kind, found: `a dictionary with ${f.parts.length} meanings`, explains: false };
  const words = read!.map(wordsOf).join('\n');
  const found = f.columns ? `columns ${JSON.stringify(f.columns)}` : JSON.stringify(words.replace(/\s+/g, ' ').slice(0, 100));
  return { path, kind, found, explains: names(words, sounds) };
}

/** Is it for the other upload, as far as our code can tell? What cannot be read there either is not. */
export const forContent = (f: OtherFile): boolean => f.kind !== 'other' && !f.explains;

/** Among an organization's content, the sound files that no guide and no key word has: they may be a team's own recordings. */
export const looseSounds = (files: readonly SourceFile[], built: Pick<Built, 'trace'>): string[] => files.flatMap((f) => {
  if (f.inside || !isSoundFile(f.path)) return [];
  const t = built.trace.get(f.path);
  return f.kind === 'other' || (t && 'out' in t && t.out === 'no_place') ? [f.path] : [];
});
