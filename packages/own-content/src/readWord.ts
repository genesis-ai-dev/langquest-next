/**
 * A Word file (`.docx`: a zip of XML) as parts: its paragraphs with their
 * heading levels, lists, boxes and bold words, its tables a row at a time, its
 * footnotes after the paragraph that names them, the words inside drawings and
 * at the edges of the pages, and its pictures where they stand.
 */
import { Runs } from './inline';
import { tokens } from './markup';
import { INSIDE, kindOfFile, type PartPlace, type SourceFile, type SourcePart, type TextPart } from './source';
import { zipEntries, zipFile } from './zip';

export interface ReadFile { file: SourceFile; /** The files that stand inside it, with their bytes. */ inside: { file: SourceFile; bytes: Uint8Array }[] }

interface Style { name: string; level?: number; based?: string; bold?: boolean; /** The list its paragraphs are in ("List Bullet"). */ numId?: string }

const on = (v: string | undefined) => v === undefined || !['0', 'false', 'none', 'off'].includes(v);

function readStyles(xml: string): Map<string, Style> {
  const out = new Map<string, Style>();
  let id = '', s: Style | null = null;
  for (const k of tokens(xml)) {
    if (k.t === 'open' && k.name === 'w:style') { id = k.attrs['w:styleId'] ?? ''; s = { name: id }; if (!k.empty) out.set(id, s); }
    else if (k.t === 'close' && k.name === 'w:style') s = null;
    else if (s && k.t === 'open') {
      const v = k.attrs['w:val'];
      if (k.name === 'w:name' && v) { s.name = v; const m = /^(?:heading|título|titre|überschrift) (\d)$/i.exec(v); if (m) s.level = Number(m[1]); if (/^title$/i.test(v)) { s.name = 'Title'; s.level = 1; } }
      else if (k.name === 'w:basedOn' && v) s.based = v;
      else if (k.name === 'w:outlineLvl' && v && s.level === undefined && Number(v) < 9) s.level = Number(v) + 1;
      else if (k.name === 'w:numId' && v) s.numId = v;
      else if (k.name === 'w:b' && on(v)) s.bold = true;
    }
  }
  // A style takes what it does not say from the one it is based on.
  for (const st of out.values()) {
    let up = st.based, hops = 0;
    while (up && hops++ < 10) {
      const b = out.get(up);
      if (!b) break;
      if (st.level === undefined && b.level !== undefined) st.level = b.level;
      if (st.numId === undefined && b.numId !== undefined) st.numId = b.numId;
      up = b.based;
    }
  }
  return out;
}

/** Which lists are numbered: list id and depth to whether its marks are numbers. */
function readNumbering(xml: string): (numId: string, depth: number) => boolean {
  const abstract = new Map<string, Map<number, string>>();
  const nums = new Map<string, string>();
  let a: Map<number, string> | null = null, depth = 0, num = '';
  for (const k of tokens(xml)) {
    if (k.t !== 'open') { if (k.t === 'close' && k.name === 'w:abstractNum') a = null; continue; }
    if (k.name === 'w:abstractNum') { a = new Map(); abstract.set(k.attrs['w:abstractNumId'] ?? '', a); }
    else if (k.name === 'w:lvl') depth = Number(k.attrs['w:ilvl'] ?? 0);
    else if (k.name === 'w:numFmt' && a) a.set(depth, k.attrs['w:val'] ?? '');
    else if (k.name === 'w:num') num = k.attrs['w:numId'] ?? '';
    else if (k.name === 'w:abstractNumId' && num) nums.set(num, k.attrs['w:val'] ?? '');
  }
  return (id, d) => { const f = abstract.get(nums.get(id) ?? '')?.get(d); return !!f && f !== 'bullet' && f !== 'none'; };
}

const readRels = (xml: string): Map<string, string> => {
  const out = new Map<string, string>();
  for (const k of tokens(xml)) if (k.t === 'open' && k.name === 'Relationship') out.set(k.attrs['Id'] ?? '', k.attrs['Target'] ?? '');
  return out;
};

/** The color of a box, by name, so that boxes of a color can share a rule; none for white. */
export function colorName(hex: string | undefined): string | null {
  if (!hex || !/^[0-9a-f]{6}$/i.test(hex)) return null;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (min > 0.97) return null;
  if (d < 0.04) return 'gray';
  const h = (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60;
  return h < 20 || h >= 330 ? 'red' : h < 45 ? 'orange' : h < 70 ? 'yellow' : h < 170 ? 'green' : h < 260 ? 'blue' : 'purple';
}

interface Para { runs: Runs; style: string; level?: number; numId?: string; depth: number; box?: string; border?: boolean; sizes: number[]; media: { rel: string; label: string }[]; notes: string[]; inDrawing: boolean }
interface Cell { parts: TextPart[]; media: { rel: string; label: string }[] }
interface Table { rows: { cells: Cell[] }[] }

interface Context { styles: Map<string, Style>; numbered: (numId: string, depth: number) => boolean; rels: Map<string, string>; defaultSize: number }

/** What a piece of WordprocessingML holds, in order; `rel` names a picture by its relationship. */
type Raw = { text: Omit<TextPart, 'id'>; notes: string[] } | { rel: string; label: string };

/** The one picture file a document names twice when its drawing has an older copy for older programs: `mc:Fallback` is passed over. */
function readBody(xml: string, cx: Context, place?: PartPlace): Raw[] {
  const out: Raw[] = [];
  const paras: Para[] = [];
  const tables: Table[] = [];
  const counts = new Map<string, number>();
  let bold = false, size = 0, hidden = false, href: string | undefined, inRunProps = false, inText = false, skip = 0, label = '', inDrawing = 0;

  const emit = (r: Raw) => {
    const cell = tables[tables.length - 1]?.rows.at(-1)?.cells.at(-1);
    if (!cell) { out.push(r); return; }
    if ('rel' in r) cell.media.push(r);
    else cell.parts.push(r.text as TextPart);
  };
  const endPara = (p: Para) => {
    const style = cx.styles.get(p.style);
    const level = p.level ?? style?.level;
    if (!p.runs.empty) {
      const plainStyle = !style || /^(normal|body text|list (paragraph|bullet|number|continue)|default|no spacing)/i.test(style.name);
      const allBold = p.runs.allBold;
      const words = p.runs.text(level !== undefined || allBold);
      const list = p.numId ?? style?.numId;
      const inList = !!list && list !== '0' && level === undefined;
      const number = inList && cx.numbered(list, p.depth);
      let n: number | undefined;
      if (number) { const k = `${list}/${p.depth}`; n = (counts.get(k) ?? 0) + 1; counts.set(k, n); }
      const color = p.box ? `box:${p.box}` : p.border ? 'box' : undefined;
      // Bigger than the document's own size all through: a heading by its look, with no heading style.
      const big = p.sizes.length ? Math.min(...p.sizes) : 0;
      const looks = level === undefined && big >= cx.defaultSize + 4 && words.length < 120 ? `size:${big}` : undefined;
      const toc = /^toc\b/i.test(style?.name ?? '');
      const named = !plainStyle ? style!.name : undefined;
      const where: PartPlace | undefined = toc ? 'page_edge' : p.inDrawing ? 'drawing' : place;
      emit({
        text: {
          kind: 'text', text: words, ...(level !== undefined ? { level } : {}),
          ...(inList ? { list: number ? 'number' as const : 'bullet' as const } : {}), ...(n !== undefined ? { n } : {}),
          ...(color ?? looks ?? named ? { style: color ?? (level === undefined ? looks : undefined) ?? named! } : {}),
          ...(allBold && level === undefined ? { bold: true } : {}), ...(where ? { place: where } : {})
        },
        notes: p.notes
      });
    }
    for (const m of p.media) emit(m);
  };
  const endTable = (t: Table) => {
    const wide = t.rows.some((r) => r.cells.length > 1);
    if (!wide) {
      // One column: a box around words, as many people make one.
      for (const c of t.rows.flatMap((r) => r.cells)) {
        for (const p of c.parts) emit({ text: { ...p, style: p.style?.startsWith('box') ? p.style : 'box' }, notes: [] });
        for (const m of c.media) emit(m);
      }
      return;
    }
    for (const r of t.rows) {
      const cells = r.cells.map((c) => c.parts.map((p) => p.text).join(' ').trim());
      const [first = '', ...rest] = cells.filter(Boolean);
      const bare = first.replace(/\*\*/g, '');
      if (first) emit({ text: { kind: 'text', list: 'bullet', place: 'table', text: rest.length ? `**${bare}**: ${rest.join(' · ')}` : bare }, notes: [] });
      for (const m of r.cells.flatMap((c) => c.media)) emit(m);
    }
  };

  for (const k of tokens(xml)) {
    if (k.t === 'open' && k.name === 'mc:Fallback' && !k.empty) { skip++; continue; }
    if (k.t === 'close' && k.name === 'mc:Fallback') { skip--; continue; }
    if (skip > 0) continue;
    const p = paras[paras.length - 1];
    if (k.t === 'text') { if (inText && p && !hidden) { p.runs.add(k.text, bold, href); if (size && k.text.trim()) p.sizes.push(size); } continue; }
    if (k.t === 'close') {
      switch (k.name) {
        case 'w:t': inText = false; break;
        case 'w:p': { const done = paras.pop(); if (done) endPara(done); break; }
        case 'w:r': bold = false; hidden = false; size = 0; break;
        case 'w:rPr': inRunProps = false; break;
        case 'w:hyperlink': href = undefined; break;
        case 'w:tbl': { const t = tables.pop(); if (t) endTable(t); break; }
        case 'w:txbxContent': inDrawing--; break;
        default:
      }
      continue;
    }
    const v = k.attrs['w:val'];
    switch (k.name) {
      case 'w:p':
        if (!k.empty) paras.push({ runs: new Runs(), style: '', depth: 0, sizes: [], media: [], notes: [], inDrawing: inDrawing > 0 });
        break;
      case 'w:pStyle': if (p && v) p.style = v; break;
      case 'w:outlineLvl': if (p && v && Number(v) < 9) p.level = Number(v) + 1; break;
      case 'w:numId': if (p && v) p.numId = v; break;
      case 'w:ilvl': if (p) p.depth = Number(v ?? 0); break;
      case 'w:shd': if (p && !inRunProps && p.runs.empty) { const c = colorName(k.attrs['w:fill']); if (c && !tables.length) p.box = c; } break;
      case 'w:left': case 'w:top': if (p && k.attrs['w:val'] && k.attrs['w:val'] !== 'nil' && k.attrs['w:sz'] && !tables.length) p.border = true; break;
      case 'w:r': bold = !!cx.styles.get(p?.style ?? '')?.bold && cx.styles.get(p?.style ?? '')?.level === undefined; break;
      case 'w:rPr': inRunProps = !k.empty; break;
      case 'w:b': if (inRunProps) bold = on(v); break;
      case 'w:sz': if (inRunProps) size = Number(v ?? 0); break;
      case 'w:vanish': if (inRunProps) hidden = on(v); break;
      case 'w:t': inText = !k.empty; break;
      case 'w:tab': case 'w:br': case 'w:cr': if (p && !inRunProps) p.runs.add(' ', bold, href); break;
      case 'w:noBreakHyphen': p?.runs.add('-', bold, href); break;
      case 'w:hyperlink': { const to = cx.rels.get(k.attrs['r:id'] ?? ''); href = to && !k.empty ? to : undefined; break; }
      case 'w:footnoteReference': case 'w:endnoteReference': if (p) p.notes.push(`${k.name === 'w:endnoteReference' ? 'e' : 'f'}${k.attrs['w:id'] ?? ''}`); break;
      case 'wp:docPr': label = k.attrs['descr'] || ''; break;
      case 'a:blip': if (p) p.media.push({ rel: k.attrs['r:embed'] ?? k.attrs['r:link'] ?? '', label }); label = ''; break;
      case 'v:imagedata': if (p) p.media.push({ rel: k.attrs['r:id'] ?? '', label: k.attrs['o:title'] ?? '' }); break;
      case 'w:txbxContent': inDrawing++; break;
      case 'w:tbl': tables.push({ rows: [] }); break;
      case 'w:tr': tables[tables.length - 1]?.rows.push({ cells: [] }); break;
      case 'w:tc': tables[tables.length - 1]?.rows.at(-1)?.cells.push({ parts: [], media: [] }); break;
      default:
    }
  }
  return out;
}

/** The footnotes by id ("f2"), each its words in one line. */
function readNotes(xml: string, mark: 'f' | 'e', cx: Context): Map<string, string> {
  const out = new Map<string, string>();
  const tag = mark === 'f' ? 'w:footnote' : 'w:endnote';
  const re = new RegExp(`<${tag}\\s([^>]*)>([\\s\\S]*?)</${tag}>`, 'g');
  for (const m of xml.matchAll(re)) {
    if (/w:type=/.test(m[1]!)) continue;
    const id = /w:id="(-?\d+)"/.exec(m[1]!)?.[1];
    const words = readBody(m[2]!, cx).flatMap((r) => ('text' in r ? [r.text.text] : [])).join(' ');
    if (id && words) out.set(`${mark}${id}`, words);
  }
  return out;
}

export async function readWord(path: string, bytes: Uint8Array<ArrayBuffer>): Promise<ReadFile> {
  const entries = new Map(zipEntries(bytes).map((e) => [e.name, e]));
  const raw = async (name: string) => { const e = entries.get(name); return e ? zipFile(bytes, e) : null; };
  const read = async (name: string) => { const b = await raw(name); return b ? new TextDecoder().decode(b) : ''; };
  const document = await read('word/document.xml');
  if (!document) throw new Error('not a Word file');
  const [stylesXml, numbering, rels, foot, end] = await Promise.all(
    ['word/styles.xml', 'word/numbering.xml', 'word/_rels/document.xml.rels', 'word/footnotes.xml', 'word/endnotes.xml'].map(read)) as [string, string, string, string, string];
  const cx: Context = {
    styles: readStyles(stylesXml), numbered: readNumbering(numbering), rels: readRels(rels),
    defaultSize: Number(/<w:docDefaults>[\s\S]*?<w:sz w:val="(\d+)"/.exec(stylesXml)?.[1] ?? 22)
  };
  const notes = new Map([...readNotes(foot, 'f', cx), ...readNotes(end, 'e', cx)]);

  const parts: SourcePart[] = [];
  const inside: ReadFile['inside'] = [];
  const pictures = new Map<string, string>();
  const id = () => `${path}#${parts.length}`;
  const add = async (rows: Raw[]) => {
    for (const r of rows) {
      if ('text' in r) {
        parts.push({ ...r.text, id: id() });
        for (const n of r.notes) { const words = notes.get(n); if (words) parts.push({ kind: 'text', id: id(), text: words, place: 'footnote' }); }
        continue;
      }
      const target = cx.rels.get(r.rel);
      if (!target) continue;
      if (/^https?:/.test(target)) { parts.push({ kind: 'media', id: id(), file: target, ...(r.label ? { label: r.label } : {}) }); continue; }
      const entry = target.startsWith('/') ? target.slice(1) : `word/${target}`;
      let file = pictures.get(entry);
      if (!file) {
        file = `${path}${INSIDE}${entry.split('/').pop()!}`;
        pictures.set(entry, file);
        const b = await raw(entry);
        const kind = kindOfFile(file);
        // The bytes of a picture alone, not the whole file they were cut from.
        if (b) inside.push({ bytes: b.slice(), file: { path: file, kind, bytes: b.length, parts: [], inside: path, ...(kind === 'other' ? { problem: 'unknown_type' as const } : {}) } });
      }
      parts.push({ kind: 'media', id: id(), file, ...(r.label ? { label: r.label } : {}) });
    }
  };
  await add(readBody(document, cx));

  // What stands at the top and bottom of every page, once each.
  const seen = new Set<string>();
  for (const name of [...entries.keys()].filter((n) => /^word\/(header|footer)\d*\.xml$/.test(n)).sort()) {
    const rows = readBody(await read(name), cx, 'page_edge').filter((r) => 'text' in r && !seen.has(r.text.text) && !!seen.add(r.text.text));
    await add(rows);
  }
  levelsBySize(parts);
  return { file: { path, kind: 'document', bytes: bytes.length, parts, ...(parts.length ? {} : { problem: 'empty' as const }) }, inside };
}

/** A document with no heading styles whose headings are only bigger words: the biggest size is level 1, the next level 2. */
function levelsBySize(parts: SourcePart[]): void {
  const texts = parts.filter((p): p is TextPart => p.kind === 'text');
  const sized = texts.filter((p) => p.style?.startsWith('size:'));
  const named = texts.some((p) => p.level !== undefined);
  const sizes = [...new Set(sized.map((p) => Number(p.style!.slice(5))))].sort((a, b) => b - a);
  for (const p of sized) {
    if (!named) p.level = Math.min(sizes.indexOf(Number(p.style!.slice(5))) + 1, 6);
    delete p.style;
    if (p.level !== undefined) { delete p.bold; p.text = p.text.replace(/\*\*/g, ''); }
  }
}
