/**
 * What an opened PDF's pages hold: their pieces of text, their tags, and
 * their pictures where they stand. The host opens the PDF with pdf.js
 * (apps/mobile/src/ownContent/pdfReader.web.ts) and gives it here; only what
 * this file asks of it is typed.
 */
import { fontLook, isPiece, type Box, type PdfFontLook, type PdfPageContent, type PdfPageItem, type PdfStructNode } from './text';

interface Store { has(id: string): boolean; get(id: string, then?: (value: unknown) => void): unknown }
export interface PdfPage {
  view: number[];
  rotate: number;
  getTextContent(o: { includeMarkedContent: boolean }): Promise<{ items: unknown[] }>;
  getOperatorList(): Promise<{ fnArray: number[]; argsArray: unknown[] }>;
  getStructTree(): Promise<unknown>;
  objs: Store;
  commonObjs: Store;
  cleanup(): void;
}
export interface PdfDocument { numPages: number; getPage(n: number): Promise<PdfPage> }

/** A picture's points as pdf.js decodes them: 1 = one bit a point, 2 = red, green and blue, 3 = those and how solid it is. */
export interface PdfImage { width: number; height: number; kind: 1 | 2 | 3; data: Uint8Array | Uint8ClampedArray }

export interface OpenedPdf {
  doc: PdfDocument;
  /** pdf.js's names of the drawing steps. */
  ops: Readonly<Record<string, number>>;
  /** Waits for pdf.js, for as long as one page or the whole file may take; it throws when that is over. */
  within<T>(work: Promise<T>): Promise<T>;
  /** A page starts: it has its own time from now. */
  startPage(): void;
  /** A picture's points as a file; null when the host cannot make one. */
  toFile(image: PdfImage): Promise<{ bytes: Uint8Array<ArrayBuffer>; ext: 'png' | 'jpg' } | null>;
  close(): Promise<void>;
}

export interface PlacedPicture { page: number; box: Box; /** Which of `files` it is. */ file: number; label?: string }
export interface PdfPages {
  pages: PdfPageContent[];
  pictures: PlacedPicture[];
  files: { bytes: Uint8Array<ArrayBuffer>; ext: 'png' | 'jpg' }[];
  /** Pages that are a picture of words, not words. */
  scanned: number[];
  /** Pages whose pictures could not be read. */
  undrawn: number[];
}

type Matrix = [number, number, number, number, number, number];
const times = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]
];
const isMatrix = (v: unknown): v is Matrix => !!v && typeof v === 'object' && (v as ArrayLike<unknown>).length === 6;

/** A page is read as it is shown: one that is turned on its side is turned back. */
const TURNS: Record<number, Matrix> = { 0: [1, 0, 0, 1, 0, 0], 90: [0, -1, 1, 0, 0, 0], 180: [-1, 0, 0, -1, 0, 0], 270: [0, 1, -1, 0, 0, 0] };
const turnOf = (page: PdfPage): Matrix => TURNS[((page.rotate % 360) + 360) % 360] ?? TURNS[0]!;
const placed = (m: Matrix, [x0, y0, x1, y1]: readonly [number, number, number, number]) => {
  const xs = [x0, x1].flatMap((x) => [y0, y1].map((y) => m[0] * x + m[2] * y + m[4]));
  const ys = [x0, x1].flatMap((x) => [y0, y1].map((y) => m[1] * x + m[3] * y + m[5]));
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
};

interface RawItem { str?: string; transform?: number[]; width?: number; height?: number; hasEOL?: boolean; dir?: string; type?: string; id?: string; tag?: string; fontName?: string }

function toPageItems(items: readonly RawItem[], turn: Matrix): PdfPageItem[] {
  const out: PdfPageItem[] = [];
  for (const it of items) {
    if (it.type === 'beginMarkedContent' || it.type === 'beginMarkedContentProps') out.push({ mc: 'begin', id: it.id ?? null, tag: it.tag ?? null });
    else if (it.type === 'endMarkedContent') out.push({ mc: 'end' });
    else if (typeof it.str === 'string' && isMatrix(it.transform)) {
      const m = times(turn, it.transform);
      out.push({ s: it.str, x: m[4], y: m[5], b: m[1], w: it.width ?? 0, h: it.height ?? 0, eol: !!it.hasEOL, dir: it.dir ?? 'ltr', ...(it.fontName ? { font: it.fontName } : {}) });
    }
  }
  return out;
}

const got = (store: Store, id: string) => new Promise<unknown>((ok) => { store.get(id, ok); });
const isImage = (v: unknown): v is PdfImage => { const i = v as PdfImage | null; return !!i && !!i.data && i.width > 0 && i.height > 0 && [1, 2, 3].includes(i.kind); };

/** What a page draws, in order: each picture, where it stands, and the marked content it is in. */
function* drawn(ops: OpenedPdf['ops'], list: { fnArray: number[]; argsArray: unknown[] }, turn: Matrix) {
  let at = turn, unseen = false, mask = 0;
  const kept: Matrix[] = [], groups: boolean[] = [], marks: (number | null)[] = [];
  for (const [i, fn] of list.fnArray.entries()) {
    const args = (list.argsArray[i] ?? []) as unknown[];
    switch (fn) {
      case ops['save']: kept.push(at); break;
      case ops['restore']: case ops['paintFormXObjectEnd']: at = kept.pop() ?? at; break;
      case ops['transform']: { const m = isMatrix(args) ? args : args[0]; if (isMatrix(m)) at = times(at, m); break; }
      case ops['paintFormXObjectBegin']: kept.push(at); if (isMatrix(args[0])) at = times(at, args[0]); break;
      // What is drawn only to say how solid something else is (a shadow) is no picture.
      case ops['beginGroup']: { const m = !!(args[0] as { smask?: unknown } | undefined)?.smask; groups.push(m); if (m) mask++; break; }
      case ops['endGroup']: if (groups.pop()) mask--; break;
      case ops['setTextRenderingMode']: unseen = args[0] === 3; break;
      case ops['showText']: if (!mask) yield { kind: 'text' as const, unseen }; break;
      case ops['beginMarkedContent']: marks.push(null); break;
      case ops['beginMarkedContentProps']: marks.push(typeof args[1] === 'number' ? args[1] : null); break;
      case ops['endMarkedContent']: marks.pop(); break;
      case ops['paintImageXObject']: case ops['paintInlineImageXObject']:
        if (!mask) yield { kind: 'picture' as const, of: args[0], box: placed(at, [0, 0, 1, 1]), mark: marks.filter((m) => m !== null).at(-1) ?? null };
        break;
      default:
    }
  }
}

/** The words a tagged page has for its pictures, by the marked content each is drawn in. */
function labelsOf(tree: PdfStructNode | null): Map<number, string> {
  const out = new Map<number, string>();
  const visit = (n: PdfStructNode, alt: string | undefined) => {
    const words = n.alt?.trim() || alt;
    const id = /_mc(\d+)$/.exec(n.id ?? '')?.[1];
    if (id && words) out.set(Number(id), words);
    for (const c of n.children ?? []) visit(c, words);
  };
  if (tree) visit(tree, undefined);
  return out;
}

/** Smaller than a line of words, in points: an ornament or a rule, not a picture. */
const SMALL = 16;

const nameOf = (i: PdfImage) => {
  let h = 0x811c9dc5;
  for (let k = 0; k < i.data.length; k++) h = Math.imul(h ^ i.data[k]!, 0x01000193);
  return `${i.width}x${i.height}:${h >>> 0}`;
};

const lookOf = (font: { name?: unknown; bold?: unknown; italic?: unknown } | null): PdfFontLook => {
  const look = fontLook(typeof font?.name === 'string' ? font.name : '');
  return { bold: font?.bold === true || look.bold, italic: font?.italic === true || look.italic, smallCaps: look.smallCaps };
};

/**
 * Every page's words first, then what it draws: its pictures, and its fonts'
 * names, which say what is bold. When the time runs out or a page cannot be
 * drawn, the words already read are kept, and the page is named.
 */
export async function readPages(pdf: OpenedPdf, onPage?: (page: number, pages: number) => void): Promise<PdfPages> {
  const { doc, within } = pdf;
  const pages: PdfPageContent[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    onPage?.(n, doc.numPages);
    pdf.startPage();
    const page = await within(doc.getPage(n));
    try {
      const turn = turnOf(page);
      const items = toPageItems((await within(page.getTextContent({ includeMarkedContent: true }))).items as RawItem[], turn);
      const tree = (await within(page.getStructTree().catch(() => null))) as PdfStructNode | null;
      pages.push({ n, box: placed(turn, page.view as [number, number, number, number]), items, tree });
    } finally { page.cleanup(); }
  }

  const out: PdfPages = { pages, pictures: [], files: [], scanned: [], undrawn: [] };
  const words = pages.some((p) => p.items.some((it) => isPiece(it) && it.s.trim()));
  const looks = new Map<string, PdfFontLook>();
  const known = new Map<string, number | null>();
  for (const p of pages) {
    try {
      pdf.startPage();
      const page = await within(doc.getPage(p.n));
      try {
        const list = await within(page.getOperatorList());
        for (const f of new Set(p.items.flatMap((it) => (isPiece(it) && it.font ? [it.font] : [])))) {
          if (!looks.has(f)) looks.set(f, lookOf(page.commonObjs.has(f) ? page.commonObjs.get(f) as Parameters<typeof lookOf>[0] : null));
        }
        const steps = [...drawn(pdf.ops, list, turnOf(page))];
        const pieces = p.items.filter(isPiece).filter((it) => it.s.trim());
        const seen = steps.some((s) => s.kind === 'text' && !s.unseen);
        const labels = labelsOf(p.tree);
        const area = (p.box.x1 - p.box.x0) * (p.box.y1 - p.box.y0);
        for (const s of steps) {
          if (s.kind === 'text') continue;
          const w = s.box.x1 - s.box.x0, h = s.box.y1 - s.box.y0;
          if (Math.min(w, h) < SMALL) continue;
          // A scan with the words a program read off it laid under it, unseen: the words are the page.
          if (pieces.length && !seen && w * h > area / 2) continue;
          const image = await within(typeof s.of === 'string' ? got(s.of.startsWith('g_') ? page.commonObjs : page.objs, s.of) : Promise.resolve(s.of));
          if (!isImage(image)) { if (!out.undrawn.includes(p.n)) out.undrawn.push(p.n); continue; }
          if (!pieces.length && w * h > area / 2 && !out.scanned.includes(p.n)) out.scanned.push(p.n);
          // Not one word in the whole file: it is a scan, and nothing is made of it.
          if (!words) return out;
          const name = nameOf(image);
          let file = known.get(name);
          if (file === undefined) {
            const made = await pdf.toFile(image);
            file = made ? out.files.push(made) - 1 : null;
            known.set(name, file);
          }
          if (file === null) { if (!out.undrawn.includes(p.n)) out.undrawn.push(p.n); continue; }
          const label = s.mark === null ? undefined : labels.get(s.mark);
          out.pictures.push({ page: p.n, box: { left: s.box.x0, right: s.box.x1, top: s.box.y1 }, file, ...(label ? { label } : {}) });
        }
      } finally { page.cleanup(); }
    } catch { out.undrawn.push(p.n); }
  }
  for (const p of pages) {
    p.items = p.items.map((it) => { const look = isPiece(it) && it.font ? looks.get(it.font) : undefined; return look ? { ...it, ...look } : it; });
  }
  out.pictures = withoutEdges(out, doc.numPages);
  return out;
}

/** A mark that stands at the top or foot of three pages or more (a logo) belongs to the printed page, as in a Word file. */
function withoutEdges({ pages, pictures }: PdfPages, count: number): PlacedPicture[] {
  const boxes = new Map(pages.map((p) => [p.n, p.box]));
  const atEdge = (x: PlacedPicture) => { const b = boxes.get(x.page)!; const h = b.y1 - b.y0; return x.box.top < b.y0 + h * 0.15 || x.box.top > b.y1 - h * 0.1; };
  const times = new Map<number, Set<number>>();
  for (const x of pictures) if (atEdge(x)) times.set(x.file, (times.get(x.file) ?? new Set()).add(x.page));
  return pictures.filter((x) => !atEdge(x) || times.get(x.file)!.size < 3 || count < 3);
}

