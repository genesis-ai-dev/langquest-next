/** A web page as a document of ours (online.ts): its own words without the site's menus, and its pictures by the paths they get here. */
import { decodeEntities } from './markup';
import { kindOfFile } from './source';

/** An address as a file's path: "hopebible.example/studies/luke-10.html". */
export function pathOf(url: string, ext?: string): string {
  const u = new URL(url);
  let p = u.pathname;
  try { p = decodeURIComponent(p); } catch { /* as it is */ }
  p = p.replace(/\/+$/, '').replace(/›/g, '-');
  // An address that says what it is by its query ("?type=notes") is another file.
  const q = ext ? [...u.searchParams].filter(([k]) => !/^(per_page|page|limit|offset|page_?size)$/i.test(k)).map(([k, v]) => `-${k}-${v}`).join('').replace(/[^\p{L}\p{N}-]+/gu, '_').slice(0, 80) : '';
  if (ext) p = `${p.replace(/\.(html?|php|aspx?|json)$/i, '') || '/index'}${q}.${ext}`;
  return `${u.host.replace(/^www\./, '').replace(/:/g, '-')}${p}`;
}

/** The page's name: what it says of itself for sharing, else its title without the site's name. */
export function htmlTitle(html: string): string {
  const og = /<meta\b[^>]*property=["']og:title["'][^>]*content=["']([^"']+)["']/i.exec(html)?.[1];
  const title = og ?? /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]?.split(/\s+[|–—]\s+|\s+-\s+(?=[^-]*$)/)[0];
  return decodeEntities(title ?? '').replace(/\s+/g, ' ').trim();
}

/** From the first `<tag` to the last `</tag>`. */
const between = (html: string, tag: string): string | null => {
  const from = html.search(new RegExp(`<${tag}\\b`, 'i')), to = html.toLowerCase().lastIndexOf(`</${tag}>`);
  return from >= 0 && to > from ? html.slice(from, to + tag.length + 3) : null;
};
const without = (html: string, tags: readonly string[]): string => tags.reduce((h, t) => {
  // From the inside out, so one inside another goes with it.
  const one = new RegExp(`<${t}\\b[^>]*>(?:(?!<${t}\\b)[\\s\\S])*?</${t}>`, 'gi');
  for (let i = 0, was = ''; i < 6 && was !== h; i++) { was = h; h = h.replace(one, ''); }
  return h;
}, html);

/** The part of a page that is about its subject, under the page's name when it has no heading of its own. */
export function mainOf(html: string): string {
  const clean = without(html, ['script', 'style', 'noscript', 'template', 'nav', 'aside', 'form', 'dialog']);
  const articles = clean.match(/<article\b/gi)?.length ?? 0;
  const main = (articles === 1 ? between(clean, 'article') : null) ?? between(clean, 'main') ?? without(between(clean, 'body') ?? clean, ['header', 'footer']);
  const title = htmlTitle(html);
  return /<h1\b/i.test(main) || !title ? main : `<h1>${title.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</h1>\n${main}`;
}

/** The path a picture, recording or video at this address gets, kept with its address; null for anything else. */
function mediaPath(to: string, from: string, media: Map<string, string>): string | null {
  let u: URL;
  try { u = new URL(decodeEntities(to), from); } catch { return null; }
  if (!/^https?:$/.test(u.protocol) || !['picture', 'recording', 'video'].includes(kindOfFile(u.pathname))) return null;
  const path = pathOf(u.href);
  if (!media.has(path)) media.set(path, u.href);
  return path;
}

/** HTML whose pictures, recordings and videos are named by the path they get here, from the top ("/hopebible.example/img/road.jpg"). */
export function localize(html: string, from: string, media: Map<string, string>): string {
  return html
    // A page that loads its pictures late has a blank one in `src`.
    .replace(/<img\b[^>]*>/gi, (tag) => (/\bdata-(?:lazy-)?src=/i.test(tag) ? tag.replace(/\ssrc=("[^"]*"|'[^']*')/i, '').replace(/\bdata-(?:lazy-)?src=/i, 'src=') : tag))
    .replace(/(\s(?:src|href)\s*=\s*)("([^"]*)"|'([^']*)')/gi, (all, name: string, _q: string, a: string | undefined, b: string | undefined) => {
      const path = mediaPath(a ?? b ?? '', from, media);
      return path ? `${name}"/${path.replace(/%/g, '%25').replace(/"/g, '%22')}"` : all;
    });
}

/** The same in every value of an API's records; a value that is only such an address becomes its path. */
export function localizeAll(v: unknown, from: string, media: Map<string, string>): unknown {
  if (typeof v === 'string') {
    if (/^(https?:\/\/|\/)\S+$/.test(v)) { const path = mediaPath(v, from, media); return path ? `/${path}` : v; }
    return /<[a-z][^>]*\s(src|href)\s*=/i.test(v) ? localize(v, from, media) : v;
  }
  if (Array.isArray(v)) return v.map((x) => localizeAll(x, from, media));
  if (typeof v === 'object' && v !== null) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, localizeAll(x, from, media)]));
  return v;
}
