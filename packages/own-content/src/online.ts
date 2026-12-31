/**
 * An organization's own website, app or API, read by our code
 * (docs/own-content.md): what is at an address (`look`), and the same lists
 * read whole as files (`gather`), which then go the way of any other file.
 * What is chosen is a small saved list (`SourceList`), so the next time needs
 * no choices. Pure: the caller gives the way to get an address (`Get`), which
 * is the app's Worker, for a browser may not read another site.
 *
 * It knows JSON lists, an API that describes itself (OpenAPI, or an answer
 * that names its lists), WordPress, a website's sitemap or links, and files.
 */
import { extOf, kindOfFile } from './source';
import { htmlTitle, localize, localizeAll, mainOf, pathOf } from './onlineHtml';
import type { GivenFile } from './read';

/** One answer from an address. */
export interface Fetched {
  /** Where the answer came from, after any redirect. */
  url: string;
  status: number;
  /** Its content type. */
  type: string;
  /** How many records there are in all, when the server says so (`x-wp-total`, `x-total-count`). */
  total?: number;
  /** The next page, when the server says so (`link: <…>; rel="next"`). */
  next?: string;
  bytes: Uint8Array<ArrayBuffer>;
}
export type Get = (url: string) => Promise<Fetched>;

/** One list of content at a source: what the admin chooses, and what is saved. */
export interface SourceList {
  /** `records`: JSON records, a table; `pages`: web pages, a document each; `files`: files the page links to. */
  kind: 'records' | 'pages' | 'files';
  /** The list's own address; for pages and files, the sitemap or page that names them. */
  url: string;
  name: string;
  /** Records: where in the answer the list is ("data.items"). */
  at?: string;
  /** Records: the address of one record, `{id}` its id, when the list says little of each. */
  detail?: string;
  /** Pages: only those whose path starts so. */
  under?: string;
  count: number;
  /** There are more than `count`; the server does not say how many. */
  more?: boolean;
}

/** What is at an address: lists, or why there are none. `address`: where a key is needed, for a site may send us on to another. */
export type Looked = { found: SourceList[] } | { needs: 'key'; address: string } | { needs: 'address' };

const MAX_PAGES = 500, MAX_RECORDS = 20_000, MAX_WEB_PAGES = 3_000, AT_ONCE = 5;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);
const text = (f: Fetched) => new TextDecoder().decode(f.bytes);
const okay = (f: Fetched) => f.status >= 200 && f.status < 300;
const isHtml = (f: Fetched) => /html/i.test(f.type) || /^\s*(<!doctype html|<html)/i.test(text(f).slice(0, 200));
const isXml = (f: Fetched) => /xml/i.test(f.type) || /^\s*<\?xml/.test(text(f).slice(0, 100));
const json = (f: Fetched): unknown => {
  if (isHtml(f)) return undefined;
  const s = text(f).trim();
  if (!/^[[{]/.test(s)) return undefined;
  try { return JSON.parse(s) as unknown; } catch { return undefined; }
};
const absolute = (to: string, from: string): string | undefined => { try { const u = new URL(to, from); return /^https?:$/.test(u.protocol) ? u.href : undefined; } catch { return undefined; } };
const sameOrigin = (a: string, b: string) => { try { return new URL(a).origin === new URL(b).origin; } catch { return false; } };

/** What a person typed ("hopebible.org/studies") as an address, or null. */
export function addressOf(typed: string): string | null {
  const s = typed.trim();
  if (!s || /\s/.test(s)) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    return /\.[a-z0-9-]{2,}$/i.test(u.hostname) || u.hostname === 'localhost' ? u.href : null;
  } catch { return null; }
}
export const hostOf = (address: string): string => { try { return new URL(address).host.replace(/^www\./, ''); } catch { return address; } };

/** "study-guides" and "studyGuides" as words. */
const nameOf = (s: string): string => {
  let w = s;
  try { w = decodeURIComponent(s); } catch { /* as it is */ }
  w = w.replace(/\.[a-z0-9]{1,5}$/i, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_+]+/g, ' ').trim().toLowerCase();
  return w ? w[0]!.toUpperCase() + w.slice(1) : '';
};
const lastWord = (url: string): string => {
  const u = new URL(url);
  const parts = u.pathname.split('/').filter((p) => p && !/^(api|rest|json|v\d+(\.\d+)?|index(\.json)?)$/i.test(p));
  return nameOf(parts.at(-1) ?? '') || hostOf(url);
};

/** Runs `job` on each, a few at a time, answers in order. */
export async function eachInOrder<T, R>(list: readonly T[], job: (x: T, i: number) => Promise<R>, at = AT_ONCE): Promise<R[]> {
  const out = new Array<R>(list.length);
  let next = 0, failed = false;
  await Promise.all(Array.from({ length: Math.min(at, list.length) }, async () => {
    while (next < list.length && !failed) { const i = next++; try { out[i] = await job(list[i]!, i); } catch (e) { failed = true; throw e; } }
  }));
  return out;
}

// ---- JSON records ----------------------------------------------------------------------------

interface Found { at: string; records: Record<string, unknown>[] }

/** Every list of records in an answer, by where it is. */
function listsIn(v: unknown, at = '', depth = 0): Found[] {
  if (Array.isArray(v)) { const records = v.filter(isObj); return records.length ? [{ at, records }] : []; }
  if (!isObj(v) || depth > 3) return [];
  return Object.entries(v).filter(([k]) => !/^(_?links|meta|pagination|paging|errors?|facets|filters)$/i.test(k)).flatMap(([k, x]) => listsIn(x, at ? `${at}.${k}` : k, depth + 1));
}
const at = (v: unknown, path: string): unknown => (path ? path.split('.').reduce<unknown>((x, k) => (isObj(x) ? x[k] : undefined), v) : v);

const TOTALS = /^(total|total_?count|count|total_?(items|results|records)|total_?elements|x_total)$/i;
/** How many records an answer says there are. */
function totalOf(f: Fetched, v: unknown): number | undefined {
  if (f.total !== undefined) return f.total;
  if (!isObj(v)) return undefined;
  for (const o of [v, v['meta'], v['pagination'], v['paging'], v['page'], isObj(v['meta']) ? v['meta']['pagination'] : null]) {
    if (isObj(o)) for (const [k, n] of Object.entries(o)) if (TOTALS.test(k) && typeof n === 'number' && Number.isInteger(n)) return n;
  }
  return undefined;
}

/** The address of the page after this one, in the ways that APIs say it. */
function nextOf(f: Fetched, v: unknown, url: string, got: number): string | undefined {
  if (f.next) return absolute(f.next, f.url);
  if (!isObj(v)) return undefined;
  const boxes = [v, v['links'], v['_links'], v['meta'], v['pagination'], v['paging'], isObj(v['meta']) ? v['meta']['pagination'] : null].filter(isObj);
  for (const o of boxes) {
    for (const k of ['next', 'next_page_url', 'nextPageUrl', 'next_url', 'nextUrl', 'nextLink', '@odata.nextLink']) {
      const n = o[k];
      const to = str(n) ?? (isObj(n) ? str(n['href']) ?? str(n['url']) : undefined);
      if (to && /[/?]/.test(to)) return absolute(to, f.url);
    }
  }
  const total = totalOf(f, v);
  for (const o of boxes) {
    const num = (...keys: string[]) => { for (const k of keys) if (typeof o[k] === 'number') return o[k]; return undefined; };
    const u = new URL(url);
    const page = num('page', 'current_page', 'currentPage', 'pageNumber'), pages = num('total_pages', 'totalPages', 'last_page', 'lastPage', 'pages', 'page_count');
    if (page !== undefined && pages !== undefined && page < pages) { u.searchParams.set(o['pageNumber'] !== undefined ? 'pageNumber' : 'page', String(page + 1)); return u.href; }
    if (num('offset') !== undefined && num('limit') !== undefined && total !== undefined && got < total) { u.searchParams.set('offset', String(got)); return u.href; }
  }
  return undefined;
}

/** Does a list say so little of each record that the record's own address is needed? */
const isShort = (records: readonly Record<string, unknown>[]) => !records.slice(0, 5).some((r) => /"[^"]{200,}/.test(JSON.stringify(r)));

/** The address of one record by its own `url` or `self`, as `{key}` of that field, when it stands under the list's. */
function detailIn(records: readonly Record<string, unknown>[], url: string): string | undefined {
  const first = records[0];
  if (!first || !isShort(records)) return undefined;
  for (const [k, v] of [...Object.entries(first), ...(isObj(first['links']) ? Object.entries(first['links']).map(([a, b]) => [`links.${a}`, b] as const) : [])]) {
    if (!/(^|\.)(url|href|self|uri|api_?url|detail)$/i.test(k) || typeof v !== 'string') continue;
    const to = absolute(v, url);
    if (to && sameOrigin(to, url) && new URL(to).pathname.startsWith(`${new URL(url).pathname.replace(/(\.json|\/)$/, '')}/`)) return `{${k}}`;
  }
  return undefined;
}

function recordLists(f: Fetched, v: unknown, url: string, name: string, detail?: string): SourceList[] {
  const lists = listsIn(v);
  return lists.filter((l) => l.records.some((r) => Object.values(r).some((x) => typeof x === 'string' || isObj(x)))).map((l): SourceList => {
    const total = lists.length === 1 ? totalOf(f, v) : undefined;
    const more = total === undefined && lists.length === 1 && !!nextOf(f, v, url, l.records.length);
    const by = isShort(l.records) ? detail ?? detailIn(l.records, f.url) : undefined;
    const own = l.at.split('.').at(-1) ?? '';
    return {
      kind: 'records', url, name: own && !/^(data|items|results|records|value|content|list|rows|entries|docs|_embedded)$/i.test(own) ? nameOf(own) : name,
      ...(l.at ? { at: l.at } : {}), ...(by ? { detail: by } : {}), count: Math.max(total ?? 0, l.records.length), ...(more ? { more } : {})
    };
  });
}

/** An API's description of itself: each list it can be asked for with nothing more to say. */
async function openApiLists(get: Get, f: Fetched, v: Record<string, unknown>): Promise<SourceList[] | null> {
  const paths = v['paths'];
  if (!isObj(paths) || !(v['openapi'] || v['swagger'])) return null;
  const server = Array.isArray(v['servers']) && isObj(v['servers'][0]) ? str(v['servers'][0]['url']) : undefined;
  const base = (absolute(server ?? `${str(v['host']) ? `https://${str(v['host'])}` : ''}${str(v['basePath']) ?? ''}`, f.url) ?? new URL(f.url).origin).replace(/\/$/, '');
  const names = Object.keys(paths);
  const plain = names.filter((p) => {
    const op = isObj(paths[p]) ? paths[p]['get'] : undefined;
    const params = [...(isObj(op) && Array.isArray(op['parameters']) ? op['parameters'] : []), ...(isObj(paths[p]) && Array.isArray(paths[p]['parameters']) ? paths[p]['parameters'] : [])];
    return isObj(op) && !p.includes('{') && !params.some((x) => isObj(x) && x['required'] === true);
  }).slice(0, 40);
  const found = await eachInOrder(plain, async (p) => {
    const one = names.find((n) => n.startsWith(`${p.replace(/\/$/, '')}/{`) && /\}\/?$/.test(n) && n.split('{').length === 2);
    const url = `${base}${p}`;
    const page = await get(url);
    return okay(page) ? recordLists(page, json(page), url, lastWord(url), one ? `${base}${one.replace(/\{[^}]+\}/, '{id}')}` : undefined) : [];
  });
  return found.flat();
}

/** An answer that only names other addresses ({"guides": "https://…/guides"}): what is at each. */
async function namedLists(get: Get, f: Fetched, v: unknown): Promise<SourceList[]> {
  const to = new Map<string, string>();
  const walk = (x: unknown, name: string, depth: number) => {
    if (typeof x === 'string') { if (/^(https?:\/\/|\/)\S+$/.test(x) && !/[{}]/.test(x)) { const u = absolute(x, f.url); if (u && u !== f.url && sameOrigin(u, f.url) && kindOfFile(u) !== 'picture') to.set(u, name); } }
    else if (Array.isArray(x)) x.slice(0, 40).forEach((y) => walk(y, name, depth + 1));
    else if (isObj(x) && depth < 4) for (const [k, y] of Object.entries(x)) walk(y, /^(href|url|self|link)$/i.test(k) ? str(x['name']) ?? str(x['title']) ?? name : k, depth + 1);
  };
  walk(v, '', 0);
  const found = await eachInOrder([...to].slice(0, 30), async ([url, name]) => {
    const page = await get(url);
    return okay(page) ? recordLists(page, json(page), url, nameOf(name) || lastWord(url)) : [];
  });
  return found.flat();
}

// ---- websites --------------------------------------------------------------------------------

/** Kinds of a WordPress site that hold its workings, not its words. */
const WP_OWN = /^(attachment|nav_menu_item|wp_.*|elementor.*|e-.*|custom_css|jet-.*|product_variation|shop_.*)$/;

async function wordPressLists(get: Get, root: string): Promise<SourceList[] | null> {
  const f = await get(`${root}wp/v2/types`);
  const v = okay(f) ? json(f) : undefined;
  if (!isObj(v)) return null;
  const kinds = Object.entries(v).filter(([k, t]) => !WP_OWN.test(k) && isObj(t) && str(t['rest_base']));
  const found = await eachInOrder(kinds, async ([, t]) => {
    const o = t as Record<string, unknown>;
    const url = `${root}${(str(o['rest_namespace']) ?? 'wp/v2')}/${str(o['rest_base'])!}?per_page=50`;
    const page = await get(url);
    const lists = okay(page) ? recordLists(page, json(page), url, str(o['name']) ?? nameOf(str(o['rest_base'])!)) : [];
    return lists.map(({ detail: _one, ...l }) => l);
  });
  return found.flat();
}

interface WebPage { url: string; changed?: string }

/** Every page a sitemap names, and the sitemaps it names. */
async function sitemapPages(get: Get, url: string, seen = new Set<string>()): Promise<WebPage[]> {
  if (seen.has(url) || seen.size >= 40) return [];
  seen.add(url);
  const f = await get(url);
  if (!okay(f) || !isXml(f)) return [];
  const xml = text(f);
  const rows = [...xml.matchAll(/<(url|sitemap)>([\s\S]*?)<\/\1>/g)].map((m) => ({ kind: m[1]!, loc: /<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]\s]+)/.exec(m[2]!)?.[1]?.replace(/&amp;/g, '&'), changed: /<lastmod>\s*([^<\s]+)/.exec(m[2]!)?.[1] }));
  const out: WebPage[] = [];
  for (const r of rows) {
    if (!r.loc || out.length >= MAX_WEB_PAGES) continue;
    const to = absolute(r.loc, url);
    if (!to) continue;
    if (r.kind === 'sitemap') out.push(...await sitemapPages(get, to, seen)); else out.push({ url: to, ...(r.changed ? { changed: r.changed } : {}) });
  }
  return out.slice(0, MAX_WEB_PAGES);
}

/** The pages of the same site, and the files, that a page links to. */
function linksOn(f: Fetched): { pages: WebPage[]; files: string[] } {
  const pages = new Map<string, WebPage>(), files = new Set<string>();
  for (const m of text(f).matchAll(/<a\b[^>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
    const to = absolute((m[1] ?? m[2] ?? '').replace(/&amp;/g, '&'), f.url)?.replace(/#.*$/, '');
    if (!to) continue;
    const path = new URL(to).pathname;
    const kind = kindOfFile(path);
    if (kind !== 'other' && extOf(path) !== 'html') files.add(to);
    else if (sameOrigin(to, f.url) && (!/\.[a-z0-9]{2,5}$/i.test(path) || /\.(html?|php|aspx?)$/i.test(path)) && to !== f.url) pages.set(to, { url: to });
  }
  return { pages: [...pages.values()], files: [...files] };
}

const segment = (url: string) => { const p = new URL(url).pathname.split('/').filter(Boolean); return p.length > 1 ? `/${p[0]}/` : '/'; };
const isUnder = (url: string, under: string) => (under === '/' ? segment(url) === '/' : new URL(url).pathname.startsWith(under));

/** Pages in groups by the first part of their address ("/studies/"): how a site keeps one kind of page together. */
function pageLists(pages: readonly WebPage[], url: string, asked: string): SourceList[] {
  const path = new URL(asked).pathname;
  const mine = path !== '/' ? pages.filter((p) => new URL(p.url).pathname.startsWith(path.replace(/[^/]*$/, ''))) : [];
  // An address inside the site is about that part of it.
  if (mine.length > 1) return [{ kind: 'pages', url, name: nameOf(path.split('/').filter(Boolean).at(-1) ?? ''), under: path.replace(/[^/]*$/, ''), count: mine.length }];
  const groups = new Map<string, number>();
  for (const p of pages) groups.set(segment(p.url), (groups.get(segment(p.url)) ?? 0) + 1);
  return [...groups].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([under, count]) => ({ kind: 'pages', url, name: under === '/' ? hostOf(url) : nameOf(under.slice(1, -1)), under, count }));
}

const pagesOf = async (get: Get, l: Pick<SourceList, 'url'>): Promise<WebPage[]> => {
  if (/\.xml($|\?)/i.test(l.url)) return sitemapPages(get, l.url);
  const f = await get(l.url);
  return isXml(f) ? sitemapPages(get, l.url) : linksOn(f).pages;
};

async function siteLists(get: Get, f: Fetched): Promise<SourceList[]> {
  const html = text(f);
  const root = /<link\b[^>]*rel=["']https:\/\/api\.w\.org\/["'][^>]*href=["']([^"']+)["']/i.exec(html)?.[1] ?? (/\/wp-(content|includes)\//.test(html) ? `${new URL(f.url).origin}/wp-json/` : undefined);
  if (root) {
    const lists = await wordPressLists(get, root.endsWith('/') || root.includes('?') ? root : `${root}/`);
    if (lists?.length) return lists;
  }
  const { pages, files } = linksOn(f);
  const map = `${new URL(f.url).origin}/sitemap.xml`;
  const mapped = await sitemapPages(get, map);
  const same = mapped.filter((p) => sameOrigin(p.url, f.url));
  const lists = same.length > 1 ? pageLists(same, map, f.url) : pages.length ? pageLists(pages, f.url, f.url) : [{ kind: 'pages' as const, url: f.url, name: htmlTitle(html) || hostOf(f.url), under: '', count: 1 }];
  return [...(files.length ? [{ kind: 'files' as const, url: f.url, name: htmlTitle(html) || hostOf(f.url), count: files.length }] : []), ...lists];
}

// ---- the two things it does ------------------------------------------------------------------

/** What is at an address. Throws only when it does not answer at all. */
export async function look(get: Get, address: string): Promise<Looked> {
  const f = await get(address);
  if (f.status === 401 || f.status === 403) return { needs: 'key', address: f.url };
  if (!okay(f)) return { needs: 'address' };
  const v = json(f);
  let found: SourceList[] = [];
  if (v !== undefined) {
    if (isObj(v) && Array.isArray(v['namespaces']) && v['namespaces'].includes('wp/v2')) found = await wordPressLists(get, f.url.endsWith('/') ? f.url : `${f.url}/`) ?? [];
    else if (isObj(v)) found = await openApiLists(get, f, v) ?? [];
    if (!found.length) found = recordLists(f, v, address, lastWord(f.url));
    // A list of links is an index, not content.
    if (!found.length || (found.every((l) => l.count < 40) && isShort(listsIn(v).flatMap((l) => l.records)))) { const named = await namedLists(get, f, v); if (named.length) found = named; }
  } else if (isXml(f)) found = pageLists(await sitemapPages(get, f.url), f.url, new URL(f.url).origin);
  else if (isHtml(f)) found = await siteLists(get, f);
  else if (kindOfFile(new URL(f.url).pathname) !== 'other') found = [{ kind: 'files', url: f.url, name: nameOf(new URL(f.url).pathname.split('/').pop()!), count: 1 }];
  return found.length ? { found } : { needs: 'address' };
}

/** All of a list's records, page after page. */
async function recordsOf(get: Get, l: SourceList, onMore: (n: number) => void): Promise<{ records: unknown[]; from: string }> {
  const out: Record<string, unknown>[] = [];
  const seen = new Set<string>();
  let url: string | undefined = l.url, before = '', from = l.url;
  while (url && !seen.has(url) && seen.size < MAX_PAGES && out.length < MAX_RECORDS) {
    seen.add(url);
    const f = await get(url);
    // Half a list looks like a whole one, so there is none.
    if (!okay(f)) throw new SourceError(f.status);
    from = f.url;
    const v = json(f);
    const list = at(v, l.at ?? '');
    const records = Array.isArray(list) ? list.filter(isObj) : [];
    // A server that does not know "page" answers the first page again.
    const first = JSON.stringify(records[0] ?? null);
    if (!records.length || first === before) break;
    before = first;
    out.push(...records);
    onMore(records.length);
    url = nextOf(f, v, url, out.length);
  }
  if (!l.detail) return { records: out, from };
  const one = /^\{([\w.@]+)\}$/.exec(l.detail)?.[1];
  const records = await eachInOrder(out, async (r) => {
    const id = str(r['id']) ?? (typeof r['id'] === 'number' ? String(r['id']) : undefined) ?? str(r['slug']) ?? str(r['_id']) ?? str(r['uuid']);
    const to = one ? str(at(r, one)) : id ? l.detail!.replace('{id}', encodeURIComponent(id)) : undefined;
    const u = to ? absolute(to, from) : undefined;
    if (!u) return r;
    const f = await get(u);
    if (!okay(f) && f.status !== 404 && f.status !== 410) throw new SourceError(f.status);
    const v = okay(f) ? json(f) : undefined;
    const whole = isObj(v) ? (isObj(v['data']) ? v['data'] : v) : null;
    onMore(0);
    return whole ? { ...r, ...whole } : r;
  });
  return { records, from };
}

/** The address answered, and not with what is there: 401 and 403 ask for a key. */
export class SourceError extends Error {
  constructor(readonly status: number) { super(`the source answered ${status}`); }
}

/** What a source holds changes size as it is read, and a server seldom says it first; 1 is "not known yet, and not empty". */
const UNKNOWN_BYTES = 1;

/**
 * The chosen lists as files: a list of records one table, a page one
 * document, and each picture, recording or video they show a file of its own,
 * read when it is asked for. A file is named by its address, so the rules
 * and the choices of last time fit it.
 */
export async function gather(get: Get, lists: readonly SourceList[], onProgress: (done: number, total: number) => void): Promise<GivenFile[]> {
  const out = new Map<string, GivenFile>();
  const media = new Map<string, string>();
  let done = 0;
  const total = lists.reduce((n, l) => n + l.count, 0);
  const more = (n: number) => { done += n; onProgress(done, Math.max(total, done)); };
  const put = (path: string, body: string) => {
    const bytes = new TextEncoder().encode(body);
    let name = path;
    for (let n = 2; out.has(name); n++) name = path.replace(/(\.[a-z0-9]+)$/i, `-${n}$1`);
    out.set(name, { path: name, bytes: bytes.length, read: () => Promise.resolve(bytes) });
  };
  onProgress(0, total);
  for (const l of lists) {
    if (l.kind === 'records') {
      const { records, from } = await recordsOf(get, l, more);
      const path = pathOf(l.url, 'json').replace(/\.json$/, l.at ? `.${l.at}.json` : '.json');
      put(path, JSON.stringify(localizeAll(records, from, media)));
    } else if (l.kind === 'files') {
      const f = await get(l.url);
      const urls = isHtml(f) ? linksOn(f).files : [f.url];
      for (const url of urls) { const path = pathOf(url); out.set(path, { path, bytes: UNKNOWN_BYTES, read: () => bytesOf(get, url) }); }
      more(urls.length);
    } else {
      const pages = l.under === '' ? [{ url: l.url }] : (await pagesOf(get, l)).filter((p) => isUnder(p.url, l.under ?? '/'));
      const read = await eachInOrder(pages, async (p) => {
        const f = await get(p.url).catch(() => null);
        more(1);
        return { path: pathOf(p.url, 'html'), body: f && okay(f) && isHtml(f) ? localize(mainOf(text(f)), f.url, media) : null };
      });
      // A page that did not come is a file that does not open, so the count has it.
      for (const r of read) if (r.body !== null) put(r.path, r.body); else out.set(r.path, { path: r.path, bytes: UNKNOWN_BYTES, read: () => Promise.reject(new SourceError(0)) });
    }
  }
  for (const [path, url] of media) if (!out.has(path)) out.set(path, { path, bytes: UNKNOWN_BYTES, read: () => bytesOf(get, url) });
  return [...out.values()];
}

/** A picture that is not there any more has no bytes, which the reader shows as a broken file. */
async function bytesOf(get: Get, url: string): Promise<Uint8Array<ArrayBuffer>> {
  const f = await get(url).catch(() => null);
  return f && okay(f) ? f.bytes : new Uint8Array(0);
}

/** What the chosen lists say now, in short: another one another day means that there is something new. Only the first page of each is read. */
export async function fingerprint(get: Get, lists: readonly SourceList[]): Promise<string> {
  const parts = await eachInOrder(lists.slice(0, 20), async (l) => {
    if (l.kind === 'records') {
      const f = await get(l.url);
      if (!okay(f)) throw new SourceError(f.status);
      const v = json(f);
      const records = at(v, l.at ?? '');
      return JSON.stringify([totalOf(f, v) ?? null, (Array.isArray(records) ? records : []).filter(isObj).map(steady)]);
    }
    if (l.kind === 'files') return linksOn(await get(l.url)).files.sort().join('\n');
    return (await pagesOf(get, l)).filter((p) => l.under === '' || isUnder(p.url, l.under ?? '/')).map((p) => `${p.url} ${p.changed ?? ''}`).sort().join('\n');
  }, 3);
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(parts.join('\n\n')));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** A record without what changes when nobody changed it: how often it was read, a link that works for an hour. */
function steady(r: Record<string, unknown>): unknown {
  const said = Object.entries(r).filter(([k]) => /^(_?id|slug|uuid|name|title|heading|modified|updated|changed|revision|version|date)/i.test(k));
  return said.length > 1 ? said : Object.entries(r).filter(([k, v]) => !/view|hits|count|token|signed|expires|_links/i.test(k) && !(typeof v === 'string' && /[?&](token|sig|signature|expires|x-amz)/i.test(v)));
}
