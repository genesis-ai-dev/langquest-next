/**
 * A book of a Bible in USX, the XML that Paratext and the Digital Bible
 * Library write, as USFM: each `style` in it is the name of a USFM marker, so
 * one reader (bible.ts) and one check (check.ts) serve both. After Aquilla
 * (github.com/genesis-ai-dev/aquilla, src/lib/parsers/usx.ts; MIT,
 * LICENSE-aquilla.txt), with tables, figures and sidebars added, and no space
 * put where the file has none.
 */
import { tokens } from '../markup';
import { markerSpec } from './markers';

/** Is this text a book in USX? Its name may end in .xml. */
export const looksLikeUsx = (start: string): boolean => /<usx[\s>]/.test(start.slice(0, 2000));

export function usxToUsfm(xml: string): string {
  let out = '';
  /** What each open element closes with. */
  const ends: { name: string; end: string; char: boolean }[] = [];
  let inPara = 0;
  // Words that hold a backslash would read as a marker.
  const words = (s: string) => { out += s.replace(/\\/g, ''); };
  for (const k of tokens(xml)) {
    if (k.t === 'text') {
      // Between paragraphs there is only the look of the file.
      if (inPara) words(k.text);
      continue;
    }
    if (k.t === 'close') {
      const at = ends.map((e) => e.name).lastIndexOf(k.name);
      if (at < 0) continue;
      for (const e of ends.splice(at).reverse()) { out += e.end; if (PARAS.has(e.name)) inPara--; }
      continue;
    }
    const style = k.attrs['style'] ?? '';
    let end = '', char = false;
    switch (k.name) {
      case 'book': out += `\\id ${k.attrs['code'] ?? ''} `; break;
      // One with only an `eid` says where a chapter or verse ends.
      case 'chapter': if (k.attrs['number']) out += `\n\\c ${k.attrs['number']}\n`; break;
      case 'verse': if (k.attrs['number']) out += `\n\\v ${k.attrs['number']} `; break;
      case 'para': out += `\n\\${style || 'p'} `; break;
      case 'row': out += `\n\\${style || 'tr'} `; break;
      case 'cell': out += `\\${style || 'tc1'} `; end = ' '; break;
      case 'periph': out += `\n\\periph ${k.attrs['alt'] ?? ''}\n`; break;
      case 'sidebar': out += `\n\\${style || 'esb'}\n`; end = '\n\\esbe\n'; break;
      case 'note': out += `\\${style || 'f'} ${k.attrs['caller'] || '+'} `; end = `\\${style || 'f'}*`; break;
      case 'figure': out += '\\fig '; end = '|\\fig*'; char = true; break;
      case 'char': {
        // The parts of a note run to the next one (\fr, \ft); a mark in the text has an end (\nd ... \nd*).
        char = markerSpec(style)?.paired !== false;
        const plus = char && ends.some((e) => e.char) ? '+' : '';
        if (!char && !/\s$/.test(out)) out += ' ';
        out += `\\${plus}${style} `;
        if (char) end = `\\${plus}${style}*`;
        break;
      }
      case 'optbreak': out += '//'; break;
      default:
    }
    if (k.empty) { out += end; continue; }
    ends.push({ name: k.name, end, char });
    if (PARAS.has(k.name)) inPara++;
  }
  return `${out.replace(/[ \t]*\n\s*/g, '\n').trim()}\n`;
}

/** The elements whose words are the book's. */
const PARAS: ReadonlySet<string> = new Set(['book', 'para', 'cell']);
