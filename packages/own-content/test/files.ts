/** Small Word and Excel files made in code, so a test says what is in them. */
import type { GivenFile } from '../src/index';

const crcTable = Array.from({ length: 256 }, (_x, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b: Uint8Array) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 255]! ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

export function zip(files: Record<string, string | Uint8Array>): Uint8Array<ArrayBuffer> {
  const enc = new TextEncoder();
  const out: number[] = [], dir: number[] = [];
  const u16 = (n: number) => [n & 255, (n >> 8) & 255], u32 = (n: number) => [...u16(n & 0xffff), ...u16(n >>> 16)];
  const list = Object.entries(files);
  for (const [name, data] of list) {
    const n = enc.encode(name), b = typeof data === 'string' ? enc.encode(data) : data;
    const head = [...u16(20), ...u16(0x800), ...u16(0), ...u32(0), ...u32(crc(b)), ...u32(b.length), ...u32(b.length), ...u16(n.length), ...u16(0)];
    dir.push(...u32(0x02014b50), ...u16(20), ...head, ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(out.length), ...n);
    out.push(...u32(0x04034b50), ...head, ...n, ...b);
  }
  const at = out.length;
  return new Uint8Array([...out, ...dir, ...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(list.length), ...u16(list.length), ...u32(dir.length), ...u32(at), ...u16(0)]);
}

export const given = (path: string, data: string | Uint8Array): GivenFile => {
  const b = new Uint8Array(typeof data === 'string' ? new TextEncoder().encode(data) : data);
  return { path, bytes: b.length, read: async () => b };
};

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
/** A paragraph: `style` is a style's id, `**bold**` words are bold. */
export const p = (text: string, style?: string, more = '') =>
  `<w:p><w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ''}${more}</w:pPr>${text.split(/(\*\*[^*]+\*\*)/).filter(Boolean).map((r) => (r.startsWith('**')
    ? `<w:r><w:rPr><w:b/></w:rPr><w:t>${esc(r.slice(2, -2))}</w:t></w:r>` : `<w:r><w:t xml:space="preserve">${esc(r)}</w:t></w:r>`)).join('')}</w:p>`;
export const picture = (rel: string, label = '') => `<w:p><w:r><w:drawing><wp:docPr id="1" descr="${label}"/><a:blip r:embed="${rel}"/></w:drawing></w:r></w:p>`;
export const table = (rows: string[][]) => `<w:tbl>${rows.map((r) => `<w:tr>${r.map((c) => `<w:tc>${p(c)}</w:tc>`).join('')}</w:tr>`).join('')}</w:tbl>`;

const STYLES = `<w:styles><w:docDefaults><w:rPrDefault><w:rPr><w:sz w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults>
<w:style w:styleId="Title"><w:name w:val="Title"/></w:style><w:style w:styleId="H1"><w:name w:val="heading 1"/></w:style><w:style w:styleId="H2"><w:name w:val="heading 2"/></w:style>
<w:style w:styleId="Q"><w:name w:val="Question Box"/></w:style><w:style w:styleId="B"><w:name w:val="List Bullet"/><w:pPr><w:numPr><w:numId w:val="1"/></w:numPr></w:pPr></w:style></w:styles>`;
const NUMBERING = '<w:numbering><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum><w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num></w:numbering>';

export function word(path: string, body: string[], more: { pictures?: Record<string, Uint8Array>; header?: string; footnotes?: string } = {}): GivenFile {
  const pictures = Object.entries(more.pictures ?? {});
  return given(path, zip({
    'word/document.xml': `<?xml version="1.0"?><w:document><w:body>${body.join('')}</w:body></w:document>`, 'word/styles.xml': STYLES, 'word/numbering.xml': NUMBERING,
    'word/_rels/document.xml.rels': `<Relationships>${pictures.map(([n], i) => `<Relationship Id="r${i + 1}" Target="media/${n}"/>`).join('')}<Relationship Id="web" Target="https://example.org/more"/></Relationships>`,
    ...Object.fromEntries(pictures.map(([n, b]) => [`word/media/${n}`, b])),
    ...(more.header ? { 'word/header1.xml': `<w:hdr>${p(more.header)}</w:hdr>` } : {}),
    ...(more.footnotes ? { 'word/footnotes.xml': `<w:footnotes>${more.footnotes}</w:footnotes>` } : {})
  }));
}

/** An Excel file: its sheets by name; `time:` before a value makes it the time of day Excel turns "3:16" into. */
export function excel(path: string, sheets: Record<string, string[][]>): GivenFile {
  const names = Object.keys(sheets);
  const cell = (v: string, r: number, c: number) => {
    const at = `${String.fromCharCode(65 + c)}${r + 1}`;
    if (v.startsWith('time:')) { const [h, m] = v.slice(5).split(':').map(Number) as [number, number]; return `<c r="${at}" s="1"><v>${(h * 60 + m) / 1440}</v></c>`; }
    return v ? `<c r="${at}" t="inlineStr"><is><t>${esc(v)}</t></is></c>` : '';
  };
  return given(path, zip({
    'xl/workbook.xml': `<workbook><sheets>${names.map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="r${i + 1}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships>${names.map((_n, i) => `<Relationship Id="r${i + 1}" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>`,
    'xl/styles.xml': '<styleSheet><cellXfs><xf numFmtId="0"/><xf numFmtId="20"/></cellXfs></styleSheet>',
    ...Object.fromEntries(names.map((n, i) => [`xl/worksheets/sheet${i + 1}.xml`, `<worksheet><sheetData>${sheets[n]!.map((r, y) => `<row r="${y + 1}">${r.map((v, x) => cell(v, y, x)).join('')}</row>`).join('')}</sheetData></worksheet>`]))
  }));
}
