/**
 * Sheets as rows: an Excel file (`.xlsx`, one table a sheet), text with commas
 * or tabs between its cells, and JSON as an API answers it (every list of
 * records in it is a table). The first row with two cells or more names the
 * columns.
 */
import { tokens } from './markup';
import { INSIDE, stemOf, type SourceFile } from './source';
import { zipEntries, zipFile } from './zip';

function table(path: string, bytes: number, rows: string[][]): SourceFile {
  const filled = rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some(Boolean));
  const at = Math.max(0, filled.findIndex((r) => r.filter(Boolean).length >= 2));
  const head = filled[at] ?? [];
  const width = Math.max(0, ...filled.map((r) => r.length));
  const seen = new Map<string, number>();
  const columns = Array.from({ length: width }, (_v, i) => {
    const name = head[i] || `(${letters(i)})`;
    const n = (seen.get(name) ?? 0) + 1;
    seen.set(name, n);
    return n > 1 ? `${name} (${n})` : name;
  });
  const parts = filled.slice(at + 1).map((r, i) => ({ kind: 'row' as const, id: `${path}#${i}`, cells: columns.map((_c, j) => r[j] ?? '') }));
  return { path, kind: 'table', bytes, columns, parts, ...(parts.length ? {} : { problem: 'empty' as const }) };
}

function letters(i: number): string { let s = '', n = i + 1; while (n > 0) { s = String.fromCharCode(65 + ((n - 1) % 26)) + s; n = Math.floor((n - 1) / 26); } return s; }
const columnOf = (ref: string): number => [...ref.replace(/\d+$/, '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

/** The cell formats that show a time of day: Excel turns a typed "3:16" into one, and it must read as the verse it was. */
function timeFormats(xml: string): Set<number> {
  const custom = new Map<number, string>();
  const out = new Set<number>();
  let inCells = false, i = 0;
  for (const k of tokens(xml)) {
    if (k.t === 'open' && k.name === 'numFmt') custom.set(Number(k.attrs['numFmtId']), k.attrs['formatCode'] ?? '');
    else if (k.t !== 'text' && k.name === 'cellXfs') inCells = k.t === 'open';
    else if (inCells && k.t === 'open' && k.name === 'xf') {
      const id = Number(k.attrs['numFmtId'] ?? 0);
      if ((id >= 18 && id <= 21) || (id >= 45 && id <= 47) || (/h/i.test(custom.get(id) ?? '') && !/[dy]/i.test(custom.get(id) ?? ''))) out.add(i);
      i++;
    }
  }
  return out;
}

const asTime = (v: string) => { const m = Math.round(Number(v) * 1440); return `${Math.floor(m / 60)}:${m % 60}`; };

export async function readExcel(path: string, bytes: Uint8Array<ArrayBuffer>): Promise<SourceFile[]> {
  const entries = new Map(zipEntries(bytes).map((e) => [e.name, e]));
  const read = async (name: string) => { const e = entries.get(name); return e ? new TextDecoder().decode(await zipFile(bytes, e)) : ''; };
  const workbook = await read('xl/workbook.xml');
  if (!workbook) throw new Error('not an Excel file');
  const rels = new Map<string, string>();
  for (const k of tokens(await read('xl/_rels/workbook.xml.rels'))) if (k.t === 'open' && k.name === 'Relationship') rels.set(k.attrs['Id'] ?? '', k.attrs['Target'] ?? '');
  const times = timeFormats(await read('xl/styles.xml'));
  const shared: string[] = [];
  let item: string | null = null, inText = false, phonetic = false;
  for (const k of tokens(await read('xl/sharedStrings.xml'))) {
    if (k.t === 'text') { if (item !== null && inText && !phonetic) item += k.text; continue; }
    const open = k.t === 'open' && !k.empty;
    if (k.name === 'si') { if (open) item = ''; else { shared.push(item ?? ''); item = null; } }
    else if (k.name === 't') inText = open;
    else if (k.name === 'rPh') phonetic = open;
  }
  const sheets = [...tokens(workbook)].flatMap((k) => (k.t === 'open' && k.name === 'sheet' && k.attrs['state'] !== 'hidden' ? [{ name: k.attrs['name'] ?? '', rel: k.attrs['r:id'] ?? '' }] : []));
  const out: SourceFile[] = [];
  for (const s of sheets) {
    const target = rels.get(s.rel) ?? '';
    const xml = await read(target.startsWith('/') ? target.slice(1) : `xl/${target}`);
    const rows: string[][] = [];
    let row: string[] = [], col = 0, type = '', style = 0, value = '', inValue = false;
    for (const k of tokens(xml)) {
      if (k.t === 'text') { if (inValue) value += k.text; continue; }
      if (k.t === 'open') {
        if (k.name === 'row') { row = []; col = -1; }
        else if (k.name === 'c') { col = k.attrs['r'] ? columnOf(k.attrs['r']) : col + 1; type = k.attrs['t'] ?? 'n'; style = Number(k.attrs['s'] ?? 0); value = ''; }
        else if (k.name === 'v' || k.name === 't') inValue = !k.empty;
        continue;
      }
      if (k.name === 'v' || k.name === 't') inValue = false;
      else if (k.name === 'c') {
        while (row.length < col) row.push('');
        row[col] = type === 's' ? shared[Number(value)] ?? '' : type === 'n' && value && times.has(style) && Number(value) < 42 ? asTime(value) : type === 'e' ? '' : value;
      } else if (k.name === 'row') rows.push(row);
    }
    const t = table(sheets.length > 1 ? `${path}${INSIDE}${s.name}` : path, bytes.length, rows);
    if (!t.problem || sheets.length === 1) out.push(t);
  }
  return out;
}

/** Cells between commas, semicolons or tabs, with quotes around those that hold one. */
export function readCsv(path: string, bytes: number, text: string): SourceFile {
  const src = text.replace(/^\ufeff/, '');
  const first = src.slice(0, src.indexOf('\n') < 0 ? undefined : src.indexOf('\n'));
  const by = ['\t', ';', ','].map((d) => ({ d, n: first.split(d).length })).sort((a, b) => b.n - a.n)[0]!.d;
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) { if (c !== '"') cell += c; else if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false; continue; }
    if (c === '"' && !cell) quoted = true;
    else if (c === by) { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return table(path, bytes, rows);
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const NAME_KEYS = /^(title|name|heading|label)$/i;

/** One value of a record as a cell: words as they are, a list of records as headings with their words under them. */
function cellOf(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string') return v;
  if (typeof v !== 'object') return String(v);
  if (Array.isArray(v)) {
    if (!v.some(isObj)) return v.map(cellOf).filter(Boolean).join(', ');
    return v.map((r) => {
      if (!isObj(r)) return cellOf(r);
      const title = Object.entries(r).find(([k, x]) => NAME_KEYS.test(k) && typeof x === 'string')?.[1] as string | undefined;
      const rest = Object.entries(r).filter(([k, x]) => !(NAME_KEYS.test(k) && x === title) && !/^_|(^|_)id$/i.test(k)).map(([, x]) => cellOf(x)).filter(Boolean);
      return [title ? `<h2>${title}</h2>` : '', ...rest.map((x) => (/^\s*</.test(x) ? x : `<p>${x.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</p>`))].join('\n');
    }).join('\n');
  }
  return cellOf(Object.values(v));
}

/** A record's values by name, one inside another as "content.html". */
function flat(r: Record<string, unknown>, prefix = '', out: Record<string, string> = {}): Record<string, string> {
  for (const [k, v] of Object.entries(r)) {
    if (isObj(v) && prefix.split('.').length < 4) flat(v, `${prefix}${k}.`, out);
    else out[prefix + k] = cellOf(v);
  }
  return out;
}

/** Every list of records in a JSON answer, a table each; one record alone is a table of one row. */
export function readJson(path: string, bytes: number, value: unknown): SourceFile[] {
  const lists: { at: string; rows: Record<string, unknown>[] }[] = [];
  const look = (v: unknown, at: string, depth: number) => {
    if (Array.isArray(v)) { const rows = v.filter(isObj); if (rows.length) lists.push({ at, rows }); return; }
    if (isObj(v) && depth < 4) for (const [k, x] of Object.entries(v)) look(x, at ? `${at}.${k}` : k, depth + 1);
  };
  look(value, '', 0);
  // A record that has words of its own as well as lists (one guide in one file) is the record, not its lists.
  if (isObj(value)) {
    const words = Object.entries(value).filter(([, v]) => typeof v === 'string' && v.length > 0);
    if (words.some(([k]) => NAME_KEYS.test(k)) || !lists.length) lists.splice(0, lists.length, { at: '', rows: [value] });
  }
  if (!lists.length) return [{ path, kind: 'table', bytes, columns: [stemOf(path)], parts: [], problem: 'empty' }];
  return lists.map(({ at, rows }): SourceFile => {
    const records = rows.map((r) => flat(r));
    const columns = [...new Set(records.flatMap((r) => Object.keys(r)))];
    const p = lists.length > 1 && at ? `${path}${INSIDE}${at}` : path;
    return { path: p, kind: 'table', bytes, columns, parts: records.map((r, i) => ({ kind: 'row', id: `${p}#${i}`, cells: columns.map((c) => r[c] ?? '') })) };
  });
}
