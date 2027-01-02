/**
 * The Digital Bible Library door (server/dblApi.ts,
 * docs/decisions/2026-12-04-an-organization-brings-in-dbl-bibles-with-its-own-key.md):
 * an admin gives the organization's DBL key, and lists the Bibles it opens.
 * The import itself is a run, built by the schedule like every importer's
 * (server/publisherImport.ts, importer `dbl`).
 *
 *   POST /api/orgs/:org/dbl/key      { token, secret }: checked with DBL, then kept in Vault; answers { keyEnd }
 *   GET  /api/orgs/:org/dbl/bibles   the text Bibles and recordings the key opens: { bibles: [...], recordings: [...] }
 *
 * Both need a bearer token of someone with Manage Reference at the
 * organization's level. The key never comes back out: removing it is the
 * app's own call (`dbl_key_remove`).
 */
import { checkKey, DblBusy, DblRefused, listEntries, type DblDeps, type DblEntry, type DblKey } from '../../../server/dblApi';
import { dblLanguage } from '../../../server/dblBibles';
import { serviceClient, type Env } from './env';
import { textUpTo } from './requestBody';

export interface DblDoorDeps {
  profileOf(token: string): Promise<string | null>;
  /** Manage Reference at the organization's level (`org_privileges`). */
  mayImport(orgId: string, profileId: string): Promise<boolean>;
  keyOf(orgId: string): Promise<DblKey | null>;
  /** Keeps a checked key and turns the importer on (`dbl_key_put`): the key's last characters. */
  saveKey(orgId: string, profileId: string, key: DblKey): Promise<string>;
  dbl: DblDeps;
}

/** A Bible the key opens, as the import sheet lists it. */
interface DblBible {
  uid: string;
  name: string;
  /** ISO 639-3, as the library keeps it. */
  language: string;
  languageName: string;
  /** Who licenses it: a Bible Society, Biblica, Wycliffe. */
  licensor: string;
  /** Licensed to the organization, not only open to every DBL member. */
  licensed: boolean;
  revision: number;
}

const json = (status: number, body: unknown) => Response.json(body, { status, headers: { 'cache-control': 'private, no-store' } });
const bearer = (r: Request) => /^Bearer (.+)$/.exec(r.headers.get('authorization') ?? '')?.[1];
const KEY_PART = /^[A-Za-z0-9._~+/=-]{8,200}$/;
/** The most bytes the key's request may carry: two parts of at most 200 characters, with room. */
const KEY_BODY_BYTES = 20_000;

/** The list the sheet shows of one medium: licensed Bibles first, then by language and name. */
export function sheetList(entries: readonly DblEntry[], licensed: ReadonlySet<string>, medium: 'text' | 'audio' = 'text'): DblBible[] {
  return entries
    .filter((e) => typeof e.uid === 'string' && /^[0-9a-f]{16}$/i.test(e.uid) && e.medium === medium)
    .map((e) => ({
      uid: e.uid.toLowerCase(), name: (e.name ?? '').trim() || e.uid, language: dblLanguage(e.language?.isoCode), languageName: e.language?.name ?? '',
      licensor: e.primaryLicensorOrg?.name ?? e.providedByOrg?.name ?? '', licensed: licensed.has(e.uid), revision: e.latestRevision ?? 0
    }))
    .filter((b) => /^[a-z]{3}$/.test(b.language))
    .sort((a, b) => Number(b.licensed) - Number(a.licensed) || a.languageName.localeCompare(b.languageName) || a.name.localeCompare(b.name));
}

export async function handleDbl(request: Request, deps: DblDoorDeps): Promise<Response> {
  const m = /^\/api\/orgs\/([^/]+)\/dbl\/(key|bibles)$/.exec(new URL(request.url).pathname);
  if (!m) return json(404, { error: 'Not found.' });
  const orgId = decodeURIComponent(m[1]!);
  const token = bearer(request);
  const profileId = token ? await deps.profileOf(token) : null;
  if (!profileId) return json(401, { error: 'Sign in again.' });
  if (!(await deps.mayImport(orgId, profileId))) return json(403, { error: 'Only someone who manages reference material may do this.' });
  try {
    if (m[2] === 'key') {
      if (request.method !== 'POST') return json(405, { error: 'Only POST is supported.' });
      let body: { token?: unknown; secret?: unknown } | null;
      try { body = JSON.parse(await textUpTo(request, KEY_BODY_BYTES) ?? 'null') as typeof body; } catch { body = null; }
      const key = { token: String(body?.token ?? '').trim(), secret: String(body?.secret ?? '').trim() };
      if (!KEY_PART.test(key.token) || !KEY_PART.test(key.secret)) return json(400, { error: 'bad_key' });
      await checkKey(deps.dbl, key);
      return json(200, { keyEnd: await deps.saveKey(orgId, profileId, key) });
    }
    if (request.method !== 'GET') return json(405, { error: 'Only GET is supported.' });
    const key = await deps.keyOf(orgId);
    if (!key) return json(409, { error: 'no_key' });
    const [text, audio] = await Promise.all([listEntries(deps.dbl, key, 'text'), listEntries(deps.dbl, key, 'audio')]);
    // A recording is offered beside the text Bibles of its language, to import with one (`<text>-<audio>`) or alone.
    return json(200, { bibles: sheetList(text.entries, text.licensed), recordings: sheetList(audio.entries, audio.licensed, 'audio') });
  } catch (e) {
    if (e instanceof DblRefused) return json(400, { error: 'refused' });
    if (e instanceof DblBusy) return json(503, { error: 'busy' });
    console.error('dbl door:', e instanceof Error ? e.message : e);
    return json(502, { error: 'unreachable' });
  }
}

/** The door's database calls with the service role: an organization's own key, kept in Vault (index.ts). */
export function dblDeps(env: Env, profileOf: DblDoorDeps['profileOf']): DblDoorDeps {
  return {
    profileOf,
    mayImport: async (orgId, profileId) => {
      const { data, error } = await serviceClient(env).rpc('org_privileges', { p_org: orgId, p_profile: profileId, p_language: null });
      if (error) throw new Error(`org_privileges: ${error.message}`);
      return Array.isArray(data) && data.includes('manage_reference');
    },
    keyOf: async (orgId) => {
      const { data, error } = await serviceClient(env).rpc('dbl_key_for', { p_org: orgId });
      if (error) throw new Error(`dbl_key_for: ${error.message}`);
      const key = data as { token?: unknown; secret?: unknown } | null;
      return key && typeof key.token === 'string' && typeof key.secret === 'string' ? { token: key.token, secret: key.secret } : null;
    },
    saveKey: async (orgId, profileId, key) => {
      const { data, error } = await serviceClient(env).rpc('dbl_key_put', { p_org: orgId, p_by: profileId, p_token: key.token, p_secret: key.secret });
      if (error) throw new Error(`dbl_key_put: ${error.message}`);
      return String((data as { keyEnd?: unknown } | null)?.keyEnd ?? '');
    },
    dbl: { fetch: (input, init) => fetch(input, init), ...(env.DBL_API_URL ? { base: env.DBL_API_URL } : {}) }
  };
}
