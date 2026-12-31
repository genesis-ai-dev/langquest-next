/**
 * Reading XML and HTML a tag at a time: a Word file's `document.xml`, a
 * sheet's rows, the HTML an API answers with. No parser is on every place this
 * runs (the browser, a Worker, Node), and none is needed: the readers want
 * tags and text in order, never a tree to change.
 */

export type Token =
  | { t: 'open'; name: string; attrs: Record<string, string>; empty: boolean }
  | { t: 'close'; name: string }
  | { t: 'text'; text: string };

const NAMED: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', ndash: '\u2013', mdash: '\u2014', hellip: '\u2026',
  lsquo: '\u2018', rsquo: '\u2019', ldquo: '\u201c', rdquo: '\u201d', laquo: '«', raquo: '»', copy: '©', reg: '®', bull: '•', middot: '·', deg: '°', times: '×', shy: ''
};

export function decodeEntities(s: string): string {
  if (!s.includes('&')) return s;
  return s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|([a-z][a-z0-9]{1,30}));/gi, (all, hex?: string, dec?: string, name?: string) => {
    if (name) return NAMED[name] ?? NAMED[name.toLowerCase()] ?? all;
    const code = hex ? parseInt(hex, 16) : Number(dec);
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : '';
  });
}

const ATTR = /([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+)))?/g;

function attrsOf(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of s.matchAll(ATTR)) out[m[1]!] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
  return out;
}

/** The tags and text of a piece of XML or HTML, in order; comments, declarations and what HTML's script and style hold are passed over. */
export function* tokens(src: string, html = false): Generator<Token> {
  let at = 0;
  const n = src.length;
  while (at < n) {
    const lt = src.indexOf('<', at);
    if (lt < 0) { yield { t: 'text', text: decodeEntities(src.slice(at)) }; return; }
    if (lt > at) yield { t: 'text', text: decodeEntities(src.slice(at, lt)) };
    if (src.startsWith('<!--', lt)) { const end = src.indexOf('-->', lt + 4); at = end < 0 ? n : end + 3; continue; }
    if (src.startsWith('<![CDATA[', lt)) {
      const end = src.indexOf(']]>', lt + 9);
      yield { t: 'text', text: src.slice(lt + 9, end < 0 ? n : end) };
      at = end < 0 ? n : end + 3;
      continue;
    }
    if (html && !/[A-Za-z/!?]/.test(src[lt + 1] ?? '')) { yield { t: 'text', text: '<' }; at = lt + 1; continue; }
    // The tag's end, past any ">" inside a quoted value.
    let gt = lt + 1, quote = '';
    for (; gt < n; gt++) {
      const c = src[gt]!;
      if (quote) { if (c === quote) quote = ''; } else if (c === '"' || c === "'") quote = c; else if (c === '>') break;
    }
    const inner = src.slice(lt + 1, gt);
    at = gt + 1;
    if (inner[0] === '!' || inner[0] === '?') continue;
    if (inner[0] === '/') { yield { t: 'close', name: tagName(inner.slice(1), html) }; continue; }
    const m = /^[^\s/>]+/.exec(inner);
    if (!m) continue;
    const name = tagName(m[0], html);
    const empty = inner.endsWith('/');
    yield { t: 'open', name, attrs: attrsOf(inner.slice(m[0].length, empty ? -1 : undefined)), empty };
    if (html && !empty && (name === 'script' || name === 'style')) {
      const end = src.toLowerCase().indexOf(`</${name}`, at);
      at = end < 0 ? n : end;
    }
  }
}

const tagName = (s: string, html: boolean) => { const t = s.trim(); return html ? t.toLowerCase() : t; };
