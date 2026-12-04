/**
 * The Digital Bible Library's public API (library.bible), as an
 * organization's own key opens it
 * (docs/decisions/2026-12-04-an-organization-brings-in-dbl-bibles-with-its-own-key.md,
 * docs/publisher-imports.md, importer `dbl`). DBL documents it at
 * developers.library.bible ("Public API", "Authentication").
 *
 * Every request carries `X-DBL-Authorization`: the key, and an HMAC-SHA1 of
 * the method, the path (with `/v1`, without the query), the `content-type`
 * and `date` headers and any `x-dbl-` header, keyed by the API key, over that
 * text followed by the secret key in lower case. This file sends neither
 * `content-type` nor `date` on a GET, so both sign as empty lines, as DBL's
 * pseudocode allows.
 *
 * The key and its secret are the organization's: they reach this file from
 * the database's Vault for one step or one request, and are never logged,
 * stored elsewhere or sent anywhere but DBL.
 */

/** DBL's public API, version 1. A test or the local stack points elsewhere (`DBL_API_URL`). */
export const DBL_API = 'https://api.library.bible/v1';

/** An organization's key, as DBL's "Generate API key" gives it. */
export interface DblKey { token: string; secret: string }

/** What DBL says of a Bible in a list. */
export interface DblEntry {
  uid: string;
  name: string;
  medium: string;
  language: { isoCode?: string; name?: string };
  latestRevision?: number;
  isObsolete?: boolean;
  isConfidential?: boolean;
  isTranslationResource?: boolean;
  primaryLicensorOrg?: { uid?: string; name?: string };
  providedByOrg?: { uid?: string; name?: string };
}

/** What DBL says of one Bible (`GET /content-entries/{uid}`). */
export interface DblDetails {
  uid: string;
  name?: string;
  nameLocal?: string;
  nameAbbreviation?: string;
  nameAbbreviationLocal?: string;
  copyrightStatement?: string;
  description?: string;
  language?: { isoCode?: string; name?: string; nameLocal?: string; scriptDirection?: string };
  medium?: string;
  revision?: number;
  scope?: string;
  primaryLicensorOrg?: { uid?: string; name?: string };
  providedByOrg?: { uid?: string; name?: string };
}

/** One file of a Bible's release, with a link to it that works for a short while. */
export interface DblFile { fileURI: string; presignedURL: string; checksum?: string; size?: number }

/** DBL refused the key (HTTP 401 or 403). */
export class DblRefused extends Error {}

/** DBL is still preparing the licensed files (HTTP 202): ask again later. */
export class DblPreparing extends Error {}

/** DBL answered "too many requests" (HTTP 429). */
export class DblBusy extends Error {}

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

/** The `X-DBL-Authorization` value for one request (DBL's "Steps to Generate the Authentication Header"). */
export async function dblAuthorization(key: DblKey, method: string, path: string, headers: Record<string, string> = {}): Promise<string> {
  const picked = new Map<string, string>([['content-type', ''], ['date', '']]);
  for (const [name, value] of Object.entries(headers)) {
    const n = name.toLowerCase().replace(/_/g, '-');
    if (n === 'x-dbl-authorization') continue;
    if (n === 'content-type' || n === 'date' || n.startsWith('x-dbl-')) picked.set(n, value.trim());
  }
  let signing = `${method.toUpperCase()} ${path}\n`;
  for (const name of [...picked.keys()].sort()) signing += name.startsWith('x-dbl-') ? `${name}:${picked.get(name)}\n` : `${picked.get(name)}\n`;
  const enc = new TextEncoder();
  const hmac = await crypto.subtle.importKey('raw', enc.encode(key.token), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const signature = hex(await crypto.subtle.sign('HMAC', hmac, enc.encode(signing + key.secret.toLowerCase())));
  return `version=v1,token=${key.token},signature=${signature}`;
}

export interface DblDeps {
  fetch: typeof fetch;
  /** `DBL_API` unless set. */
  base?: string;
}

/** A GET to DBL with the key: the answer's JSON, or null for 404. */
async function dblGet<T>(deps: DblDeps, key: DblKey, path: string, query: Record<string, string | number | boolean> = {}): Promise<{ status: number; body: T | null }> {
  const base = (deps.base ?? DBL_API).replace(/\/+$/, '');
  const url = new URL(base + path);
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, String(v));
  const res = await deps.fetch(url.toString(), {
    headers: { accept: 'application/json', 'x-dbl-authorization': await dblAuthorization(key, 'GET', url.pathname) }
  });
  if (res.status === 401 || res.status === 403) throw new DblRefused(`DBL refused the key (HTTP ${res.status})`);
  if (res.status === 429) throw new DblBusy('DBL: HTTP 429');
  if (res.status === 404) return { status: 404, body: null };
  if (!res.ok) throw new Error(`DBL ${url.pathname}: HTTP ${res.status}`);
  return { status: res.status, body: (await res.json()) as T };
}

/** Whether DBL takes the key: the cheapest call it answers (one entry id). Throws `DblRefused` when it does not. */
export async function checkKey(deps: DblDeps, key: DblKey): Promise<void> {
  await dblGet(deps, key, '/content-entry-ids', { is_licensed_to_my_org: true });
}

/** DBL's page size, at most. */
const PAGE = 1000;
/** Pages read at most: 10,000 entries is more than DBL holds of one medium. */
const MAX_PAGES = 10;

/**
 * Every Bible of a medium the key opens: DBL's default list (open-access
 * entries, those licensed to the organization and those it manages, none
 * archived or in draft), and which of them are licensed to the organization.
 */
export async function listEntries(deps: DblDeps, key: DblKey, medium: 'text' | 'audio'): Promise<{ entries: DblEntry[]; licensed: Set<string> }> {
  const read = async (query: Record<string, string | number | boolean>) => {
    const out: DblEntry[] = [];
    for (let page = 0; page < MAX_PAGES; page++) {
      const { body } = await dblGet<{ items?: DblEntry[]; totalCount?: number }>(deps, key, '/content-entries', { ...query, medium, limit: PAGE, offset: page * PAGE });
      const items = body?.items ?? [];
      out.push(...items);
      if (items.length < PAGE || out.length >= (body?.totalCount ?? 0)) break;
    }
    return out;
  };
  const entries = await read({});
  const licensed = new Set((await read({ is_licensed_to_my_org: true })).map((e) => e.uid));
  return { entries: entries.filter((e) => !e.isObsolete), licensed };
}

/** One Bible's details; null when the key does not open it. */
export async function entryDetails(deps: DblDeps, key: DblKey, uid: string): Promise<DblDetails | null> {
  return (await dblGet<DblDetails>(deps, key, `/content-entries/${encodeURIComponent(uid)}`)).body;
}

/**
 * The files of one Bible's latest release that the key opens, each with a
 * link that works for a short while; null when it opens none. With a
 * licence of the organization's own, DBL lists the licence's publication
 * and its `license.xml`; with only open access, the same; a publication is
 * one way of laying the text out (a Bible with notes, one without). Throws
 * `DblPreparing` while DBL makes the licensed files ready.
 */
export async function entryFiles(deps: DblDeps, key: DblKey, uid: string): Promise<{ revision: number; publications: Record<string, DblFile[]> } | null> {
  const { status, body } = await dblGet<{ latestRevisionNumber?: number; publications?: Record<string, { items?: DblFile[] }> }>(deps, key, `/content-entries/${encodeURIComponent(uid)}/files`);
  if (status === 202) throw new DblPreparing(`DBL is preparing the files of ${uid}`);
  if (!body) return null;
  const publications: Record<string, DblFile[]> = {};
  for (const [name, p] of Object.entries(body.publications ?? {})) publications[name] = (p.items ?? []).filter((f) => typeof f.fileURI === 'string' && typeof f.presignedURL === 'string');
  return { revision: body.latestRevisionNumber ?? 0, publications };
}
