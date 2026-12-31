/**
 * A PDF as parts: its paragraphs with their headings, lists, tables, bold
 * words and footnotes (pdf/blocks.ts), its pictures where they stand
 * (pdf/pages.ts), and what stands at the edges of its pages. pdf.js opens the
 * file; the host has it (read.ts `ReadHost`), since it is a program of its own.
 */
import { readPages, type OpenedPdf } from './pdf/pages';
import { pdfParts } from './pdf/parts';
import type { ReadFile } from './readWord';
import { INSIDE, type FileProblem, type SourceFile } from './source';

export type OpenPdf = (bytes: Uint8Array<ArrayBuffer>) => Promise<OpenedPdf>;

/** A PDF that cannot be read, and why. */
export class PdfRefused extends Error {
  constructor(readonly problem: Extract<FileProblem, 'pdf_scanned' | 'pdf_locked' | 'pdf_slow' | 'pdf_reader' | 'broken' | 'empty'>, options?: ErrorOptions) {
    super(problem, options);
    this.name = 'PdfRefused';
  }
}

export async function readPdf(path: string, bytes: Uint8Array<ArrayBuffer>, open: OpenPdf | undefined): Promise<ReadFile> {
  if (!open) throw new PdfRefused('pdf_reader');
  // Counted now: the host gives the bytes away.
  const weight = bytes.length;
  const pdf = await open(bytes);
  try {
    const read = await readPages(pdf);
    const inside = (name: string, kind: SourceFile['kind'], size: number): SourceFile => ({ path: `${path}${INSIDE}${name}`, kind, bytes: size, parts: [], inside: path });
    const files = read.files.map((f, i) => ({ file: inside(`image${i + 1}.${f.ext}`, 'picture', f.bytes.length), bytes: f.bytes }));
    const parts = pdfParts(read, files.map((f) => f.file.path)).map((p, i) => ({ ...p, id: `${path}#${i}` }) as SourceFile['parts'][number]);
    if (!parts.some((p) => p.kind === 'text')) throw new PdfRefused(read.scanned.length ? 'pdf_scanned' : 'empty');
    // The admin sees which pages' pictures are missing.
    const lost = read.undrawn.map((n) => ({ file: { ...inside(`page ${n}`, 'picture', 0), problem: 'pdf_pictures' as const }, bytes: new Uint8Array() }));
    return { file: { path, kind: 'document', bytes: weight, parts }, inside: [...files, ...lost] };
  } finally { await pdf.close(); }
}
