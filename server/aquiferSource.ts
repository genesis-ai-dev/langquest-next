/**
 * Reading Bible Aquifer for the publisher imports (docs/publisher-imports.md):
 * its catalog of each resource's release in each language, a language's folder
 * of a repository on GitHub and its articles, a file at a time or an article at
 * a time, and what is new at the source since a published import, for the
 * importers that look at the catalog (server/aquiferNotesImport.ts and the
 * other aquifer*Import.ts files, `checkImports` in server/publisherImport.ts).
 */
import { contentFiles, type AquiferArticle, type AquiferMetadata } from './fiaAquifer';
import { ImportProblem, SourceBusy, sourceFetch } from './importDocs';
import { AOSN_REPOS, bookFile } from './aquiferNotes';
import { biblesIn, type BibleEdition } from './aquiferBibles';
import { DICT_REPOS } from './aquiferDict';
import { UBS_REPOS } from './aquiferUbs';
import { UW_REPOS } from './aquiferUw';
import type { Found, ImportDeps } from './publisherImport';

/** Aquifer's catalog: each resource's release in each language, and how many articles it has. */
export const AQUIFER_CATALOG = 'https://catalog.aquifer.bible/api/catalog';
/** Books of Aquifer's notes a step builds: three files each, about 0.2 MB a book in English. */
export const BOOKS_PER_STEP = 12;

/** JSON at `url`, counted in the schedule's meter; null on 404. A 429 waits (`SourceBusy`). */
export async function getJson<T>(deps: ImportDeps, url: string): Promise<T | null> {
  const res = await sourceFetch(deps, url, { headers: { accept: 'application/json' } });
  if (res.status === 404) return null;
  if (res.status === 429) throw new SourceBusy(`${url}: HTTP 429`);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const text = await res.text();
  if (deps.meter) {
    deps.meter.bytes += text.length;
    deps.meter.requests = (deps.meter.requests ?? 0) + 1;
  }
  return JSON.parse(text) as T;
}

/**
 * The items of a JSON array at `url`, one at a time as the response arrives:
 * a big file (UBS's Hebrew lexicon has a 14 MB one) never sits whole in a
 * Worker's 128 MB, as text or as objects. Only the array's own items are cut
 * out (depth 1); each is parsed alone. Null on 404.
 */
export async function* jsonArrayItems<T>(deps: ImportDeps, url: string): AsyncGenerator<T> {
  const res = await sourceFetch(deps, url, { headers: { accept: 'application/json' } });
  if (res.status === 404) return;
  if (res.status === 429) throw new SourceBusy(`${url}: HTTP 429`);
  if (!res.ok || !res.body) throw new Error(`${url}: HTTP ${res.status}`);
  if (deps.meter) deps.meter.requests = (deps.meter.requests ?? 0) + 1;
  const decoder = new TextDecoder();
  const reader = res.body.getReader();
  let depth = 0; let inString = false; let escaped = false; let started = false;
  let item: string[] = []; let from = -1;
  for (;;) {
    const { done, value } = await reader.read();
    const text = done ? decoder.decode() : decoder.decode(value, { stream: true });
    if (deps.meter && value) deps.meter.bytes += value.length;
    for (let i = 0; i < text.length; i++) {
      const c = text[i]!;
      if (inString) {
        if (escaped) escaped = false;
        else if (c === '\\') escaped = true;
        else if (c === '"') inString = false;
        continue;
      }
      if (c === '"') { inString = true; if (depth === 1 && from < 0) from = i; continue; }
      if (c === '[' || c === '{') {
        if (!started) { if (c !== '[') throw new ImportProblem(`${url} is not a list.`); started = true; depth = 1; continue; }
        if (depth === 1) from = i;
        depth++;
      } else if (c === ']' || c === '}') {
        depth--;
        if (depth === 0 && from >= 0) { item.push(text.slice(from, i)); const last = item.join('').trim(); if (last) yield JSON.parse(last) as T; item = []; from = -1; }
        else if (depth === 1 && from >= 0) { item.push(text.slice(from, i + 1)); yield JSON.parse(item.join('')) as T; item = []; from = -1; }
      } else if (depth === 1 && from < 0 && c !== ',' && c.trim()) from = i;
      else if (depth === 1 && from >= 0 && c === ',') { item.push(text.slice(from, i)); yield JSON.parse(item.join('')) as T; item = []; from = -1; }
    }
    if (from >= 0) { item.push(text.slice(from)); from = 0; }
    if (done) break;
  }
  if (depth !== 0 || !started) throw new ImportProblem(`${url} ended before its list did.`);
}

/** A file of a repository on GitHub, as it is on `main`. */
export const raw = (owner: string, repo: string, path: string) => `https://raw.githubusercontent.com/${owner}/${repo}/main/${path}`;

/** Every article in one language's folder of one repository; null when the repository has no such language. */
export async function folder(deps: ImportDeps, owner: string, repo: string, lang: string): Promise<{ meta: AquiferMetadata; articles: () => AsyncGenerator<AquiferArticle[]>; eachArticle: () => AsyncGenerator<AquiferArticle> } | null> {
  const meta = await getJson<AquiferMetadata>(deps, raw(owner, repo, `${lang}/metadata.json`));
  if (!meta) return null;
  return {
    meta,
    async *articles() {
      for (const file of contentFiles(meta)) {
        const list = await getJson<AquiferArticle[]>(deps, raw(owner, repo, `${lang}/${file}`));
        if (!Array.isArray(list)) throw new ImportProblem(`${repo}/${lang}/${file} is not a list of articles.`);
        yield list;
      }
    },
    /** Each article of every file, one at a time as it arrives (`jsonArrayItems`). */
    async *eachArticle() {
      for (const file of contentFiles(meta)) yield* jsonArrayItems<AquiferArticle>(deps, raw(owner, repo, `${lang}/${file}`));
    }
  };
}

/** Every article of a folder, or none when there is no folder. */
export async function allArticles(f: Awaited<ReturnType<typeof folder>>): Promise<AquiferArticle[]> {
  const out: AquiferArticle[] = [];
  if (f) for await (const list of f.articles()) out.push(...list);
  return out;
}

/** One book's articles in a repository that keeps one file a book; null when that language or book has none. */
export async function bookArticles(deps: ImportDeps, owner: string, repo: string, lang: string, book: string): Promise<AquiferArticle[] | null> {
  const file = bookFile(book);
  const list = file ? await getJson<AquiferArticle[]>(deps, raw(owner, repo, `${lang}/${file}`)) : null;
  if (list !== null && !Array.isArray(list)) throw new ImportProblem(`${repo}/${lang}/${file} is not a list of articles.`);
  return list;
}

/** One catalog row: a resource in a language. */
export interface CatalogEdition extends BibleEdition { resource_code: string; language: string; release_tag?: string; article_count?: number; publisher_name?: string }

/** Aquifer's catalog, or null when it does not answer: what is new at the source is then looked at another day. */
export async function catalog(deps: ImportDeps): Promise<CatalogEdition[] | null> {
  try {
    const c = await getJson<{ editions?: CatalogEdition[] }>(deps, AQUIFER_CATALOG);
    return Array.isArray(c?.editions) ? c.editions : null;
  } catch {
    return null;
  }
}

/** What a language took from Aquifer's notes, as each resource's release and size ("AquiferOpenStudyNotes@v2026-11-30#16923"). */
export function releaseIds(editions: readonly CatalogEdition[], lang: string, resources: readonly string[] = Object.values(AOSN_REPOS)): string[] {
  const repos = new Set<string>(resources);
  return editions.filter((e) => e.language === lang && repos.has(e.resource_code))
    .map((e) => `${e.resource_code}@${e.release_tag ?? ''}#${e.article_count ?? 0}`).sort();
}

/**
 * What is new in a language since an import took `before`: articles added
 * (the resources' sizes grown), and resources at a new release. Nothing when
 * the import's releases were not known.
 */
export function releaseChanges(before: readonly string[], now: readonly string[]): { added: number; updated: number } {
  const read = (ids: readonly string[]) => new Map(ids.flatMap((id) => {
    const m = /^([^@]+)@([^#]*)#(\d+)$/.exec(id);
    return m ? [[m[1]!, { tag: m[2]!, count: Number(m[3]) }] as const] : [];
  }));
  const was = read(before), is = read(now);
  if (!was.size) return { added: 0, updated: 0 };
  let added = 0, updated = 0;
  for (const [code, r] of is) {
    const old = was.get(code);
    if (!old) { added += r.count; continue; }
    if (old.tag !== r.tag) updated++;
    added += Math.max(0, r.count - old.count);
  }
  return { added, updated };
}

/**
 * What is new in each published language of an importer that reads Aquifer's
 * catalog: articles added and resources at a new release (`releaseChanges`),
 * for `checkImports`. Only languages with something new.
 */
export async function aquiferNews(deps: ImportDeps, importer: string, parts: Record<string, string[]>): Promise<Found> {
  const found: Found = {};
  const editions = await catalog(deps);
  if (!editions) throw new Error('Aquifer\'s catalog did not answer');
  const repos = importer === 'aquifer-uw' ? Object.values(UW_REPOS) : importer === 'aquifer-ubs' ? UBS_REPOS : importer === 'aquifer-dict' ? DICT_REPOS : undefined;
  for (const [lang, before] of Object.entries(parts)) {
    const c = releaseChanges(before, releaseIds(editions, lang, importer === 'aquifer-bibles' ? biblesIn(editions, lang).map((e) => e.resource_code) : repos));
    if (c.added || c.updated) found[lang] = c;
  }
  return found;
}
