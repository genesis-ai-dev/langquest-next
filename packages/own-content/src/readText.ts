/**
 * HTML, markdown and plain text as parts. HTML is what most websites and APIs
 * answer with, so a table's cell that holds HTML is read here too (build.ts).
 */
import { Runs } from './inline';
import { tokens } from './markup';
import type { SourcePart, TextPart } from './source';

type Draft = Omit<TextPart, 'id'> | { kind: 'media'; file: string; label?: string };

const BLOCKS = new Set(['p', 'div', 'section', 'article', 'header', 'footer', 'main', 'aside', 'li', 'ul', 'ol', 'blockquote', 'table', 'tr', 'td', 'th', 'figure', 'figcaption', 'dl', 'dt', 'dd', 'pre', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'body', 'nav', 'form', 'details', 'summary']);
const CLASS_WORDS = /\b(note|warning|caution|question|culture|action|callout|info|tip|box|aside|quote)\b/i;

/** Is this text HTML rather than words with a "<" in them? */
export const looksLikeHtml = (s: string): boolean => /<(p|div|h[1-6]|ul|ol|li|br|strong|b|em|i|a|span|img|table|section|article|html|body|figure|audio|video)\b[^>]*>/i.test(s);

/** Where an address in a page leads: another site's as it is, one beside the page by its path. */
export function resolvePath(from: string, to: string): string {
  if (/^[a-z][a-z0-9+.-]*:/i.test(to)) return to;
  if (/^https?:/i.test(from)) { try { return new URL(to, from).href; } catch { return to; } }
  if (to.startsWith('//')) return `https:${to}`;
  const dir = to.startsWith('/') ? [] : from.split('/').slice(0, -1);
  let clean = to.split(/[?#]/)[0]!;
  try { clean = decodeURIComponent(clean); } catch { /* a name with a % of its own */ }
  for (const step of clean.split('/')) { if (step === '..') dir.pop(); else if (step && step !== '.') dir.push(step); }
  return dir.join('/');
}

export function htmlParts(path: string, html: string): SourcePart[] {
  const out: Draft[] = [];
  let runs = new Runs();
  let bold = 0, href: string | undefined, level: number | undefined, quote = 0, style: string | undefined;
  const styles: { name: string; style: string | undefined }[] = [];
  const lists: { ordered: boolean; n: number }[] = [];
  let item = false, row: string[] | null = null;
  const flush = () => {
    if (!runs.empty) {
      const allBold = runs.allBold;
      const text = runs.text(level !== undefined || allBold);
      const list = item ? lists[lists.length - 1] : undefined;
      const look = style ?? (quote > 0 ? 'quote' : undefined);
      if (row) row.push(text);
      else {
        out.push({
          kind: 'text', text, ...(level !== undefined ? { level } : {}), ...(list && level === undefined ? { list: list.ordered ? 'number' as const : 'bullet' as const, ...(list.ordered ? { n: list.n } : {}) } : {}),
          ...(look ? { style: look } : {}), ...(allBold && level === undefined ? { bold: true } : {})
        });
      }
    }
    runs = new Runs();
  };
  const media = (src: string | undefined, label: string | undefined) => {
    if (!src || src.startsWith('data:')) return;
    flush();
    out.push({ kind: 'media', file: resolvePath(path, src), ...(label ? { label } : {}) });
  };
  let skip = 0;
  for (const k of tokens(html, true)) {
    if (k.t === 'open' && ['head', 'script', 'style', 'template', 'noscript', 'svg'].includes(k.name) && !k.empty) { skip++; continue; }
    if (k.t === 'close' && ['head', 'script', 'style', 'template', 'noscript', 'svg'].includes(k.name)) { skip = Math.max(0, skip - 1); continue; }
    if (skip > 0) continue;
    if (k.t === 'text') { runs.add(k.text, bold > 0, href); continue; }
    const block = BLOCKS.has(k.name);
    if (k.t === 'open') {
      if (block) flush();
      const heading = /^h([1-6])$/.exec(k.name);
      if (heading) level = Number(heading[1]);
      if (block && !k.empty) { styles.push({ name: k.name, style }); const c = CLASS_WORDS.exec(k.attrs['class'] ?? '')?.[1]; if (c) style = c.toLowerCase(); }
      switch (k.name) {
        case 'b': case 'strong': bold++; break;
        case 'a': if (k.attrs['href'] && !k.attrs['href'].startsWith('#')) href = resolvePath(path, k.attrs['href']); break;
        case 'br': runs.add(' ', bold > 0, href); break;
        case 'ul': lists.push({ ordered: false, n: 0 }); break;
        case 'ol': lists.push({ ordered: true, n: 0 }); break;
        case 'li': { const l = lists[lists.length - 1]; if (l) { l.n++; item = true; } break; }
        case 'blockquote': quote++; break;
        case 'tr': row = []; break;
        case 'img': media(k.attrs['src'] ?? k.attrs['data-src'], k.attrs['alt']); break;
        case 'audio': case 'video': case 'source': media(k.attrs['src'], k.attrs['title']); break;
        default:
      }
      continue;
    }
    if (block) {
      flush();
      const from = styles.map((s) => s.name).lastIndexOf(k.name);
      if (from >= 0) { style = styles[from]!.style; styles.length = from; }
    }
    switch (k.name) {
      case 'b': case 'strong': bold = Math.max(0, bold - 1); break;
      case 'a': href = undefined; break;
      case 'ul': case 'ol': lists.pop(); item = false; break;
      case 'li': item = false; break;
      case 'blockquote': quote = Math.max(0, quote - 1); break;
      case 'tr': {
        const cells = (row ?? []).filter(Boolean);
        row = null;
        const [first, ...rest] = cells;
        if (first) out.push({ kind: 'text', list: 'bullet', place: 'table', text: rest.length ? `**${first.replace(/\*\*/g, '')}**: ${rest.join(' · ')}` : first });
        break;
      }
      default: if (/^h[1-6]$/.test(k.name)) level = undefined;
    }
  }
  flush();
  return numbered(path, out);
}

const BLOCK_START = /^(#{1,6}\s|[-*+]\s|\d+[.)]\s|>|\||!\[)/;

/** A line's inline marks as the app reads them: `*emphasis*` has none there, so it reads as its words. */
const inlineMarkdown = (s: string) => s.replace(/(^|[^*\w])[*_]([^*_\s][^*_]*)[*_](?![*\w])/g, '$1$2').replace(/`([^`]+)`/g, '$1');

export function markdownParts(path: string, md: string): SourcePart[] {
  const out: Draft[] = [];
  let para: string[] = [];
  const text = (raw: string, more: Partial<Omit<TextPart, 'id' | 'kind' | 'text'>> = {}) => {
    // Pictures in the line come after its words.
    const pictures: Draft[] = [];
    const words = raw.replace(/!\[([^\]]*)\]\(([^)\s]+)[^)]*\)/g, (_all, label: string, src: string) => { pictures.push({ kind: 'media', file: resolvePath(path, src), ...(label ? { label } : {}) }); return ''; }).trim();
    const whole = /^(?:\*\*|__)([^*_]+)(?:\*\*|__)$/.exec(words);
    if (words) out.push({ kind: 'text', text: whole && more.level === undefined ? whole[1]!.trim() : inlineMarkdown(more.level !== undefined ? words.replace(/\*\*|__/g, '') : words), ...more, ...(whole && more.level === undefined ? { bold: true } : {}) });
    out.push(...pictures);
  };
  const flush = () => { if (para.length) text(para.join(' ')); para = []; };
  // A line of its own is a paragraph when nothing in the file has a blank line between.
  const lines = md.replace(/^\ufeff/, '').replace(/^---\n[\s\S]*?\n---\n/, '').split(/\r?\n/);
  const loose = !lines.some((l, i) => !l.trim() && i > 0 && i < lines.length - 1);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) { flush(); continue; }
    if (!BLOCK_START.test(line)) { para.push(line); if (loose) flush(); continue; }
    flush();
    const h = /^(#{1,6})\s+(.*?)\s*#*$/.exec(line);
    const b = /^[-*+]\s+(.*)$/.exec(line);
    const n = /^(\d+)[.)]\s+(.*)$/.exec(line);
    const q = /^>\s?(?:\[!\s*([^\]]+)\]\s*)?(.*)$/.exec(line);
    if (h) text(h[2]!, { level: h[1]!.length });
    else if (b) text(b[1]!, { list: 'bullet' });
    else if (n) text(n[2]!, { list: 'number', n: Number(n[1]) });
    else if (q) { if (q[2]) text(q[2], { style: q[1]?.trim().toLowerCase() || 'quote' }); }
    else if (line.startsWith('|')) {
      const cells = line.replace(/^\||\|$/g, '').split('|').map((c) => c.trim()).filter(Boolean);
      if (cells.every((c) => /^:?-+:?$/.test(c))) continue;
      const [first = '', ...rest] = cells;
      text(rest.length ? `**${first.replace(/\*\*/g, '')}**: ${rest.join(' · ')}` : first, { list: 'bullet', place: 'table' });
    } else text(line);
  }
  flush();
  return numbered(path, out);
}

const numbered = (path: string, rows: Draft[]): SourcePart[] => rows.map((r, i) => ({ ...r, id: `${path}#${i}` }) as SourcePart);
