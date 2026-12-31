/** A PDF's pages as a document's parts, the same as a Word file's (readWord.ts): a guide does not change when its Word file comes as a PDF. */
import { Runs } from '../inline';
import type { SourcePart, TextPart } from '../source';
import { pdfPagesToParagraphs } from './blocks';
import type { PdfPages, PlacedPicture } from './pages';
import type { PdfParagraph } from './text';

const wordsOf = (p: PdfParagraph, plain: boolean): string => {
  const runs = new Runs();
  for (const r of p.runs ?? [{ text: p.text, marks: new Set<'b' | 'i'>() }]) runs.add(r.text, r.marks.has('b'));
  return runs.text(plain);
};

/** The number a list's own mark says: "3.", "(c)", "1.2.4". */
function numberOf(label: string | undefined): number | undefined {
  const digits = /(\d+)\D*$/.exec(label ?? '')?.[1];
  if (digits) return Number(digits);
  const letter = /^\(?([a-z])[.)]?$/i.exec(label ?? '')?.[1];
  return letter ? letter.toLowerCase().charCodeAt(0) - 96 : undefined;
}

type Words = Omit<TextPart, 'id'>;

function plainPart(p: PdfParagraph): Words {
  const level = p.heading === null ? undefined : p.heading === 'Title' ? 1 : Number(/\d/.exec(p.heading)?.[0] ?? 2);
  const list = p.list && level === undefined ? (p.list.kind === 'number' ? 'number' as const : 'bullet' as const) : undefined;
  const n = list === 'number' ? numberOf(p.list!.label) : undefined;
  const place = p.contents ? 'page_edge' as const : p.drawing ? 'drawing' as const : undefined;
  return {
    kind: 'text', text: wordsOf(p, level !== undefined || !!p.bold), ...(level !== undefined ? { level } : {}), ...(list ? { list } : {}), ...(n !== undefined ? { n } : {}),
    ...(p.bold && level === undefined ? { bold: true } : {}), ...(place ? { place } : {})
  };
}

/** A table's rows as a Word file's are: the first cell bold, the others after it. A table of one column is a box around words. */
function tableParts(rows: PdfParagraph[][]): { from: PdfParagraph; part: Words }[] {
  const cellsOf = (row: PdfParagraph[]) => [...new Map(row.map((p) => [p.at!.cell, row.filter((x) => x.at!.cell === p.at!.cell)])).values()];
  if (!rows.some((r) => cellsOf(r).length > 1)) return rows.flat().map((p) => ({ from: p, part: { ...plainPart(p), style: 'box' } }));
  return rows.map((row) => {
    const [first = '', ...rest] = cellsOf(row).map((c) => c.map((p) => wordsOf(p, true)).join(' '));
    return { from: row[0]!, part: { kind: 'text', list: 'bullet', place: 'table', text: rest.length ? `**${first}**: ${rest.join(' · ')}` : first } };
  });
}

/** `files`: the path of each picture file. */
export function pdfParts(read: PdfPages, files: readonly string[]): Omit<SourcePart, 'id'>[] {
  const { paragraphs, edges } = pdfPagesToParagraphs(read.pages);
  const placed: { from: PdfParagraph; parts: Omit<SourcePart, 'id'>[] }[] = [];
  const note = (text: string): Words => ({ kind: 'text', text, place: 'footnote' });
  for (let i = 0; i < paragraphs.length;) {
    const p = paragraphs[i]!;
    if (!p.at) { placed.push({ from: p, parts: [plainPart(p), ...p.notes.map(note)] }); i++; continue; }
    let to = i;
    const rows: PdfParagraph[][] = [];
    for (; paragraphs[to]?.at?.table === p.at.table; to++) {
      const q = paragraphs[to]!;
      if (rows.at(-1)?.[0]!.at!.row === q.at!.row) rows.at(-1)!.push(q);
      else rows.push([q]);
    }
    for (const { from, part } of tableParts(rows)) placed.push({ from, parts: [part] });
    placed.at(-1)!.parts.push(...paragraphs.slice(i, to).flatMap((q) => q.notes.map(note)));
    i = to;
  }

  // Each picture after the words that start above it, in its own column.
  const before = new Map<number, PlacedPicture[]>();
  for (const x of read.pictures) {
    const here = placed.flatMap(({ from }, i) => (from.page === x.page ? [{ i, box: from.box }] : []));
    const beside = here.filter(({ box }) => box.left < x.box.right && box.right > x.box.left);
    const above = beside.filter(({ box }) => box.top >= x.box.top).at(-1);
    const next = placed.findIndex(({ from }) => from.page > x.page);
    const at = above ? above.i + 1 : (beside[0] ?? here[0])?.i ?? (next < 0 ? placed.length : next);
    before.set(at, [...(before.get(at) ?? []), x]);
  }
  const pictures = (i: number) => (before.get(i) ?? []).sort((a, b) => a.page - b.page || b.box.top - a.box.top)
    .map((x) => ({ kind: 'media' as const, file: files[x.file]!, ...(x.label ? { label: x.label } : {}) }));
  return [
    ...placed.flatMap(({ parts }, i) => [...pictures(i), ...parts]), ...pictures(placed.length),
    // eslint-disable-next-line no-control-regex -- a raised number's marks (blocks.ts)
    ...edges.map((e): Words => ({ kind: 'text', text: e.text.replace(/[\u0001\u0002]/g, ''), place: 'page_edge' }))
  ];
}
