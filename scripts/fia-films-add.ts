/**
 * Add FIA's films to the FIA guides published now, and change nothing else in them
 * (`npm run library:fia-films`, library/README.md "Films in the published FIA guides").
 *
 *   npm run library:fia-films -- [--dry-run] [--hosted] [--fia-dir <dir>]... [--files <dir>] [--only <itemId>]...
 *
 * Until 2026-12-08 the seed read only a picture's size from FIA's material, so every guide it
 * published left FIA's films out. A full re-seed puts the films in, but it builds every guide again
 * from a full download of FIA's material, and publishes FIA's text and recordings as that download
 * has them. This adds only the films: it reads FIA's media items now (from FIA's API with
 * `FIA_ACCESS_KEY`, else from the pericopes in `--fia-dir`), finds each film's passages, and puts
 * the film into each published guide for those passages, where FIA puts it among the pictures, with
 * LangQuest's phone copy beside it (scripts/fia-films.ts). Steps, text, recordings, pictures, maps
 * and key words stay as published. Each guide that gains a film becomes a new document, and its
 * collection a new version, which every organization that follows it with automatic updates takes.
 *
 * As the seed, it reads and writes with the service role key, so a hosted project needs `--hosted`,
 * even with `--dry-run`, and publishes only from a checkout with main's seed (scripts/seed-guards.ts).
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { canonicalJson, kindOfDoc, validateDoc, withDeps, type CollectionDoc, type LibraryDoc, type StudyDoc2 } from '@langquest-next/core';
import { workerBlobs } from '@langquest-next/sync/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { fiaFilmFile, fiaPericope, fiaRef, filmAddress, inLanguage, type ByLanguage, type Edges, type FiaPericopeJson } from './fia-adapter';
import { FILES_ORG, uploadFiaFiles } from './fia-files';
import { filmsWithoutCopies, keepCopies, type FiaFilmOf } from './fia-films';
import { fiaFiles, publishedDoc, publishedDocs, SEED_ORG, seedEvents } from './library-seed';
import { isLocalUrl, LOCAL_URL, supabaseKey } from './local-supabase';
import { compareCollections, compareReport } from './seed-compare';
import { seedBehindMain } from './seed-guards';

type Words = ByLanguage & { title: string; description: string | null };

/** One of FIA's media items that holds a film: the guide shows it as resource `m<id>`. */
export interface FiaFilmGroup {
  id: string;
  translations: Edges<Words>;
  /** Every asset's id in FIA's order, pictures too, so a film goes where FIA puts it. */
  order: string[];
  films: { id: string; url: string; translations: Edges<Words> }[];
}

/** FIA's film groups by the passage they belong to, as a guide names it ("LUK 13:10-17"). */
export type FilmsByRef = Map<string, FiaFilmGroup[]>;

type FiaAsset = {
  id: string;
  assetType: { id: string };
  attachment: { url720p?: string | null; url480p?: string | null; urlOriginal?: string | null; url500?: string | null } | null;
  mediaAssetTranslations: Edges<Words>;
};
type FiaRange = Pick<FiaPericopeJson, 'book' | 'startChapter' | 'startVerse' | 'startPortion' | 'endChapter' | 'endVerse' | 'endPortion'>;

/** FIA's media item as the API's `mediaItems` answers it, with the passages it belongs to. */
export interface FiaMediaItem {
  id: string;
  mediaItemTranslations: Edges<Words>;
  mediaAssets: Edges<FiaAsset>;
  pericopes: Edges<FiaRange>;
}

/** The media item as a film group, or null when it holds no film. */
function filmGroup(item: Pick<FiaMediaItem, 'id' | 'mediaItemTranslations' | 'mediaAssets'>): FiaFilmGroup | null {
  const assets = item.mediaAssets.edges.map((e) => e.node);
  const films = assets.flatMap((a) => {
    const url = a.assetType.id === 'video' ? filmAddress(a.attachment) : undefined;
    return url ? [{ id: a.id, url, translations: a.mediaAssetTranslations }] : [];
  });
  return films.length ? { id: item.id, translations: item.mediaItemTranslations, order: assets.map((a) => a.id), films } : null;
}

const addTo = (out: FilmsByRef, ref: string, group: FiaFilmGroup) => {
  const groups = out.get(ref) ?? [];
  if (!groups.some((g) => g.id === group.id)) out.set(ref, [...groups, group]);
};

/** The film groups of FIA's media items, by each passage each belongs to. */
export function filmsOfMediaItems(items: readonly FiaMediaItem[]): FilmsByRef {
  const out: FilmsByRef = new Map();
  for (const item of items) {
    const group = filmGroup(item);
    if (group) for (const { node } of item.pericopes.edges) addTo(out, fiaRef(node), group);
  }
  return out;
}

/** The film groups of FIA's pericopes, as `get_pericope.py` downloads them (`--fia-dir`). */
export function filmsOfPericopes(pericopes: Iterable<unknown>): FilmsByRef {
  const out: FilmsByRef = new Map();
  for (const json of pericopes) {
    const p = fiaPericope(json);
    for (const { node } of p.mediaItems.edges) {
      const group = filmGroup(node as unknown as FiaMediaItem);
      if (group) addTo(out, fiaRef(p), group);
    }
  }
  return out;
}

/** Every film these groups name, each once. */
export function filmsNamed(byRef: FilmsByRef, refs?: ReadonlySet<string>): Set<string> {
  const out = new Set<string>();
  for (const [ref, groups] of byRef) if (!refs || refs.has(ref)) for (const g of groups) for (const f of g.films) out.add(f.url);
  return out;
}

type Resource = StudyDoc2['resources'][number];
type Media = NonNullable<Resource['media']>[number];

/**
 * The guide with FIA's films for its passage, each in its group where FIA puts it: after the asset
 * FIA puts before it, among those the guide has. A group the guide lacks (FIA added it after the
 * guide was published) comes after the guide's last picture group. A film the guide has already is
 * named again with its copy. Null when nothing changes. Nothing else in the guide changes.
 */
export function addFilms(doc: StudyDoc2, groups: readonly FiaFilmGroup[], filmOf: FiaFilmOf): { doc: StudyDoc2; films: number; groups: number } | null {
  const lang = doc.language ?? 'eng';
  const resources: Resource[] = doc.resources.map((r) => ({ ...r, ...(r.media ? { media: [...r.media] } : {}) }));
  let films = 0;
  let added = 0;
  for (const g of groups) {
    const filmMedia = (f: FiaFilmGroup['films'][number]): Media => {
      const t = inLanguage(f.translations, lang);
      return { id: f.id, kind: 'video', title: t?.title ?? '', caption: t?.description ?? '', file: fiaFilmFile(f.url, filmOf) };
    };
    const at = resources.findIndex((r) => r.ref === `m${g.id}`);
    if (at < 0) {
      const t = inLanguage(g.translations, lang);
      const lastGroup = resources.map((r) => r.kind).lastIndexOf('media');
      resources.splice(lastGroup + 1, 0, { ref: `m${g.id}`, kind: 'media', title: t?.title || 'Pictures', ...(t?.description ? { description: t.description } : {}), media: g.films.map(filmMedia) });
      films += g.films.length;
      added++;
      continue;
    }
    const media = resources[at]!.media ?? [];
    for (const f of g.films) {
      const next = filmMedia(f);
      const had = media.findIndex((m) => m.id === f.id);
      if (had >= 0) {
        if (canonicalJson(media[had]) !== canonicalJson(next)) { media[had] = next; films++; }
        continue;
      }
      const before = g.order.slice(0, g.order.indexOf(f.id));
      let place = 0;
      media.forEach((m, i) => { if (before.includes(m.id)) place = i + 1; });
      media.splice(place, 0, next);
      films++;
    }
    resources[at] = { ...resources[at]!, media };
  }
  if (!films) return null;
  return { doc: withDeps<StudyDoc2>({ ...doc, resources }), films, groups: added };
}

const hashOf = (doc: LibraryDoc) => createHash('sha256').update(canonicalJson(doc)).digest('hex');

export interface FilmedCollection {
  next: CollectionDoc;
  /** The new guides, each with its hash. */
  documents: { hash: string; body: LibraryDoc }[];
  guides: number;
  films: number;
  groups: number;
  /** Passages whose guide is `study@1`, which names no file by hash and so takes no film. */
  older: string[];
}

/** The collection with each guide that gains a film replaced by the new one; null when no guide changes. */
export function filmCollection(
  live: CollectionDoc, guide: (hash: string) => LibraryDoc | undefined, byRef: FilmsByRef, filmOf: FiaFilmOf
): FilmedCollection | null {
  const documents: FilmedCollection['documents'] = [];
  const out: FilmedCollection = { next: live, documents, guides: 0, films: 0, groups: 0, older: [] };
  const entries = live.entries.map((e) => {
    const groups = byRef.get(e.ref);
    if (!groups?.length) return e;
    const doc = guide(e.doc);
    if (doc?.format === 'study@1') out.older.push(e.ref);
    if (doc?.format !== 'study@2') return e;
    const added = addFilms(doc, groups, filmOf);
    if (!added) return e;
    const invalid = validateDoc(added.doc);
    if (invalid) throw new Error(`${e.ref}: the guide with its films is not a valid study@2 (${invalid}); nothing was published`);
    const hash = hashOf(added.doc);
    documents.push({ hash, body: added.doc });
    out.guides++;
    out.films += added.films;
    out.groups += added.groups;
    return { ...e, doc: hash };
  });
  if (!documents.length) return null;
  out.next = withDeps<CollectionDoc>({ ...live, entries });
  documents.push({ hash: hashOf(out.next), body: out.next });
  return out;
}

// ---- FIA's API ------------------------------------------------------------------------

const AUTH_URL = 'https://auth.fiaproject.org/token';
const API_URL = 'https://api.fiaproject.org/graphql';

/** Every media item, a page at a time, with its assets' film sizes and the passages it belongs to. */
const MEDIA_ITEMS = `query FiaFilms($after: String) {
  mediaItems(first: 25, after: $after) {
    pageInfo { hasNextPage endCursor }
    edges { node {
      id
      mediaItemTranslations(first: 50) { edges { node { title description language { id } } } }
      mediaAssets(first: 50) { edges { node {
        id
        assetType { id }
        attachment { ... on VideoAttachment { url720p url480p urlOriginal } }
        mediaAssetTranslations(first: 50) { edges { node { title description language { id } } } }
      } } }
      pericopes(first: 100) { edges { node { startChapter startVerse startPortion endChapter endVerse endPortion book { id } } } }
    } }
  }
}`;

/**
 * FIA's media items now, from its API. The access key is swapped for a token that lasts 15 minutes
 * (auth.fiaproject.org), so a token is asked for again after 10.
 */
export async function fiaMediaItems(key: string, opts: { get?: typeof fetch; log?: (line: string) => void } = {}): Promise<FiaMediaItem[]> {
  const get = opts.get ?? fetch;
  let token = '';
  let since = 0;
  const auth = async () => {
    const res = await get(AUTH_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: key }) });
    const body = (await res.json().catch(() => ({}))) as { access_token?: string };
    if (!res.ok || !body.access_token) throw new Error(`FIA did not give a token for FIA_ACCESS_KEY (HTTP ${res.status}); nothing was read`);
    token = body.access_token;
    since = Date.now();
  };
  const out: FiaMediaItem[] = [];
  let after: string | null = null;
  for (;;) {
    if (!token || Date.now() - since > 10 * 60_000) await auth();
    const res = await get(API_URL, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ query: MEDIA_ITEMS, variables: { after } })
    });
    const body = (await res.json().catch(() => ({}))) as {
      data?: { mediaItems: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; edges: { node: FiaMediaItem }[] } };
      errors?: { message: string }[];
    };
    if (!res.ok || body.errors?.length || !body.data) {
      throw new Error(`FIA's API answered HTTP ${res.status}${body.errors?.length ? `: ${body.errors.map((e) => e.message).join('; ')}` : ''}; nothing was published`);
    }
    out.push(...body.data.mediaItems.edges.map((e) => e.node));
    opts.log?.(`  FIA: ${out.length} media items read`);
    const page = body.data.mediaItems.pageInfo;
    if (!page.hasNextPage || !page.endCursor) return out;
    after = page.endCursor;
  }
}

// ---- running it ---------------------------------------------------------------------------

const WITH_VALUE = ['fia-dir', 'files', 'only'];
const SWITCHES = ['dry-run', 'hosted'];

/** What in the arguments this would not read; null when it reads all of them. */
export function filmArgsProblem(argv: readonly string[]): string | null {
  const problems: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    const name = a.startsWith('--') ? a.slice(2) : null;
    if (name !== null && WITH_VALUE.includes(name)) {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith('--')) problems.push(`${a} needs a value`);
      else i++;
    } else if (name === null || !SWITCHES.includes(name)) {
      problems.push(`it does not know ${a}`);
    }
  }
  return problems.length ? `${problems.join('; ')}. Nothing was read or published (the options are in library/README.md).` : null;
}

/** The FIA guide collections LangQuest publishes (`langquest.fia.<language>`), not the key-word lists. */
async function fiaCollections(db: SupabaseClient): Promise<string[]> {
  const { data, error } = await db.from('library_versions').select('item_id').eq('org_id', SEED_ORG.id).like('item_id', 'langquest.fia.%');
  if (error) throw new Error(`reading LangQuest's FIA guide collections: ${error.message}`);
  return [...new Set(((data ?? []) as { item_id: string }[]).map((r) => r.item_id))].sort();
}

async function main(argv: string[]) {
  const problem = filmArgsProblem(argv);
  if (problem) throw new Error(problem);
  const values = (name: string) => argv.flatMap((a, i) => (a === `--${name}` && argv[i + 1] !== undefined ? [argv[i + 1]!] : []));
  const dryRun = argv.includes('--dry-run');
  const url = process.env['SUPABASE_URL'] ?? LOCAL_URL;
  if (!isLocalUrl(url) && !argv.includes('--hosted')) throw new Error(`${url} is not local; adding films to a hosted project needs --hosted and the owner's go-ahead`);
  if (!isLocalUrl(url) && !dryRun) {
    const behind = seedBehindMain((args) => execFileSync('git', args, { cwd: fileURLToPath(new URL('..', import.meta.url)), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));
    if (behind.length) throw new Error(`this checkout lacks ${behind.length} change${behind.length === 1 ? '' : 's'} main has made to the seed (${behind.slice(0, 5).join('; ')}); nothing was published. Run it from main, up to date.`);
  }

  // 1. FIA's films now, and the passages each belongs to.
  const dirs = values('fia-dir');
  let byRef: FilmsByRef;
  if (dirs.length) {
    byRef = filmsOfPericopes(fiaFiles(dirs).values());
    console.log(`FIA: films read from ${dirs.join(', ')}`);
  } else {
    const key = process.env['FIA_ACCESS_KEY'];
    if (!key) throw new Error('give FIA_ACCESS_KEY to read FIA\'s films from its API now, or --fia-dir with FIA\'s download; nothing was read');
    byRef = filmsOfMediaItems(await fiaMediaItems(key, { log: (l) => console.log(l) }));
  }
  console.log(`FIA: ${filmsNamed(byRef).size} films in ${byRef.size} passages`);

  // 2. The guides published now.
  const { createClient } = await import('@supabase/supabase-js');
  const db = createClient(url, supabaseKey('SUPABASE_SERVICE_ROLE_KEY', url), { auth: { persistSession: false } });
  const only = values('only');
  const itemIds = (await fiaCollections(db)).filter((id) => !only.length || only.includes(id));
  for (const id of only) if (!itemIds.includes(id)) throw new Error(`${url} publishes no FIA guide collection ${id}; nothing was published`);
  const live = new Map<string, CollectionDoc>();
  for (const id of itemIds) {
    const doc = await publishedDoc(db, id);
    if (doc?.format === 'collection@1') live.set(id, doc);
  }
  const refs = new Set([...live.values()].flatMap((c) => c.entries.map((e) => e.ref)));

  // 3. LangQuest's phone copy of each film, from the video-copies release.
  const shown = filmsNamed(byRef, refs);
  const dir = values('files')[0] ?? join(tmpdir(), 'langquest-fia-film-copies');
  const copies = await keepCopies(shown, dir, { log: (l) => console.log(l) });
  console.log(`films: ${shown.size} in the published guides' passages, ${shown.size - copies.without.length} with a phone copy`);
  if (copies.without.length) console.warn(filmsWithoutCopies(copies.without));

  // 4. Each collection with its guides' films.
  const documents: { hash: string; body: LibraryDoc }[] = [];
  const items: { itemId: string; kind: ReturnType<typeof kindOfDoc>; name: string; description: string; docHash: string }[] = [];
  const changes: Parameters<typeof compareReport>[0][number][] = [];
  for (const [itemId, collection] of live) {
    const guides = await publishedDocs(db, collection.entries.filter((e) => byRef.has(e.ref)).map((e) => e.doc));
    const filmed = filmCollection(collection, (h) => guides.get(h), byRef, copies.films);
    if (filmed?.older.length) console.warn(`${itemId}: ${filmed.older.length} guides name FIA's addresses alone (study@1) and take no film: ${filmed.older.slice(0, 6).join(', ')}`);
    if (!filmed) {
      console.log(`${itemId}: no guide gains a film`);
      continue;
    }
    console.log(`${itemId}: ${filmed.films} films into ${filmed.guides} of ${collection.entries.length} guides${filmed.groups ? ` (${filmed.groups} new film groups)` : ''}`);
    documents.push(...filmed.documents);
    items.push({ itemId, kind: kindOfDoc(filmed.next), name: '', description: '', docHash: filmed.documents.at(-1)!.hash });
    const byHash = new Map(filmed.documents.map((d) => [d.hash, d.body]));
    changes.push({ itemId, change: compareCollections(collection, (h) => guides.get(h), filmed.next, (h) => byHash.get(h) ?? guides.get(h)) });
  }
  const report = compareReport(changes);
  console.log(report.text);
  if (report.blocking) throw new Error(`${report.blocking} steps would lose their recording or passages be left out; nothing was published`);
  if (!items.length) {
    console.log('nothing to publish');
    return;
  }
  if (dryRun) return;

  // 5. The copies before the guides that name them, so a phone that finds a guide finds its film.
  const api = process.env['API_URL'] ?? 'http://127.0.0.1:8787';
  if (isLocalUrl(api) !== isLocalUrl(url)) throw new Error(`API_URL (${api}) must be the Worker in front of ${url}, where the copies go to ${FILES_ORG}/_org; nothing was published`);
  const up = await uploadFiaFiles(copies.copyFiles, dir, workerBlobs(api, supabaseKey('SUPABASE_SERVICE_ROLE_KEY', url)), { log: (l) => console.log(l) });
  console.log(`copies: ${up.uploaded} uploaded to ${FILES_ORG}/_org, ${up.had} there already`);
  for (const d of documents) {
    const { data, error } = await db.rpc('library_seed_document', { p_org: SEED_ORG.id, p_body: canonicalJson(d.body) });
    if (error) throw new Error(`library_seed_document ${d.hash}: ${error.message}`);
    if (data !== d.hash) throw new Error(`the server named ${d.body.format} ${d.hash} ${String(data)}`);
  }
  console.log(`documents: ${documents.length} stored`);
  // Only the new versions: each item's name, description and sharing stay as published.
  const events = seedEvents({ documents, items }, Date.now()).filter((e) => e.type === 'v1.LibraryVersionPublished')
    .map((e) => ({ id: e.id, type: e.type, actorId: e.actorId, payload: e.payload }));
  const { data, error } = await db.rpc('library_seed_events', { p_org: SEED_ORG.id, p_events: events });
  if (error) throw new Error(`library_seed_events: ${error.message}`);
  console.log(`versions: ${events.length} sent, ${Number(data ?? 0)} new`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
