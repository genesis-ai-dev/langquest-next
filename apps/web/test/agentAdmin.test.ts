import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { foldOrg, languageOfOrgEvent, privilegeAllows, privilegeFor, privilegesFor, SEED_ROLES, type AnyEvent } from '@langquest-next/core';
import { MemoryStore as EventMemoryStore, type AppendResult } from '@langquest-next/sync';
import { BadDigest } from '../worker/blobs';
import { handleAgentApi, type AgentDeps, type OrgStub } from '../worker/agent/http';
import { AgentOrg } from '../worker/agent/org';
import { DOCUMENTS_PER_HOUR, EVENTS_PER_APPEND, runAdmin, type AdminDeps } from '../worker/agent/admin';
import { HANDLERS } from '../worker/agent/adminBuild';
import { ADMIN_OPS } from '../worker/agent/adminOps';
import { KEYWORDS, problem } from '../worker/agent/adminSchema';
import { adminSchemas } from '../worker/agent/adminSchemas';
import { ADMIN_EVENT_SCOPE, adminScopeOf, LIBRARY_KIND_SCOPE } from '../worker/agent/adminScopes';
import { openApi } from '../worker/agent/openapi';
import { DatabaseRefusal } from '../worker/agent/store';
import { MANAGE_SCOPES, sha256Hex, type Grant } from '../worker/agent/tokens';
import { MemoryCache, OrgFolder } from '../worker/orgFolder';
import { LanguageRecordsKeeper } from '../worker/languageRecords';
import { check, uncovered } from './openapiCheck';
import { Log, MemoryStore, ORG, T0, world } from './agentWorld';

/**
 * The admin controls of the access-token API
 * (docs/decisions/2026-12-01-a-token-can-do-an-admins-work.md). What matters
 * most: a token changes only what its scopes name, only in the languages it
 * reaches, and never more than its person can change in the app; a change
 * is the events the app writes; and the same request sent twice writes once.
 */

const ALL = ['read', ...MANAGE_SCOPES];
const DAY = 86_400_000;

const eng = (() => {
  const raw = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../library/versifications/eng.json'), 'utf8')) as Record<string, unknown>;
  return {
    format: 'versification@1', code: 'eng', name: 'English',
    maxVerses: Object.fromEntries(Object.entries(raw['maxVerses'] as Record<string, string[]>).map(([b, vs]) => [b, vs.map(Number)])),
    mappedVerses: raw['mappedVerses'] ?? {}, excludedVerses: raw['excludedVerses'] ?? [], partialVerses: raw['partialVerses'] ?? {}
  };
})();

const ruthAndJonah = (versification: string, passages = [{ ref: 'RUT 1:1-7' }, { ref: 'RUT 1:8-22', name: 'Ruth stays' }]) => ({
  format: 'template@2', name: 'Ruth and Jonah', description: '', structure: 'bible', levels: [{ name: 'Book' }, { name: 'Passage' }],
  bible: { versification, books: [{ book: 'RUT', name: 'Ruth', divide: 'passages', part: 'Passage', passages }, { book: 'JON', name: 'Jonah', divide: 'chapters', part: 'Chapter' }] }
});

const eldersFlow = {
  format: 'flow@1', name: 'Elders first', description: '',
  kinds: [{ id: 'elder', name: 'Elder review', description: 'The elders listen', usualReviewer: 'Elders' }, { id: 'final', name: 'Final approval', description: '', usualReviewer: '' }],
  steps: [{ stepId: 's1', kindIds: ['elder'] }, { stepId: 's2', kindIds: ['final'], checkpoint: true }]
};

function setup(log: Log = world()) {
  const store = new MemoryStore();
  let now = T0 + 10_000_000;
  const folder = new OrgFolder(log, ORG, new MemoryCache(), () => now, 0);
  const keeper = new LanguageRecordsKeeper(log, ORG, async () => new EventMemoryStore(), { fillInBackground: false });
  const documents = new Map<string, string>();
  /** Each call the Worker made to append_events_for_token. */
  const appends: AnyEvent[][] = [];
  /** The library's files in R2, by key, and what record_blob was told. */
  const stored = new Map<string, Uint8Array>();
  const recorded: string[] = [];
  /** The next calls to append fail this way: the database is down, or a later call of a change is refused. */
  let failAppends: { after: number; error: Error } | null = null;
  const live = (tokenId: string) => {
    const t = store.tokens.find((x) => x.id === tokenId);
    if (!t || t.revokedAt || (t.expiresAt && Date.parse(t.expiresAt) <= now)) throw new DatabaseRefusal('42501', 'this token is unknown, revoked or expired');
    return t;
  };
  /** The database's doors as migration 20261201010000 makes them: the token, its scopes and its reach first, then what its person may do; whole or not at all. */
  const doors: Pick<AdminDeps, 'appendForToken' | 'putDocument' | 'putDocuments' | 'documents'> = {
    appendForToken: async (tokenId, events): Promise<AppendResult[]> => {
      const t = live(tokenId);
      if (failAppends && appends.length >= failAppends.after) throw failAppends.error;
      appends.push(events);
      const org = foldOrg(log.streams.get('_org') ?? []);
      const known = new Set([...log.streams.values()].flat().map((e) => e.id));
      const why = (e: AnyEvent): string | null => {
        if (e.actorId !== t.profileId || e.orgId !== t.orgId || e.deviceId !== `api-${t.id}`) return 'malformed envelope: not this token\'s person, organization and device';
        if (!e.id.startsWith(`by:${t.profileId}:`)) return 'malformed envelope: id names someone else';
        const scope = adminScopeOf(e.type, e.payload);
        if (!scope) return `may not emit ${e.type}: not a change the API makes`;
        if (!t.scopes.includes(scope)) return `may not emit ${e.type}: the token needs the ${scope} scope`;
        const languageId = e.streamId === '_org' ? languageOfOrgEvent(e) : e.streamId;
        if (t.languageIds && (!languageId || !t.languageIds.includes(languageId))) return `may not emit ${e.type}: the token does not reach this language`;
        if (!known.has(e.id) && !privilegeAllows(privilegeFor(e), privilegesFor(org, e.actorId, languageId))) return `may not emit ${e.type}`;
        return null;
      };
      const reasons = events.map(why);
      if (reasons.some((r) => r !== null)) {
        return events.map((e, i) => ({ id: e.id, accepted: false, serverSeq: null, reason: reasons[i] ?? 'not written: another event of this change was refused' }));
      }
      return events.map((e) => {
        if (known.has(e.id)) return { id: e.id, accepted: true, serverSeq: null, reason: 'duplicate' };
        log.push(e);
        known.add(e.id);
        return { id: e.id, accepted: true, serverSeq: 1, reason: null };
      });
    },
    putDocument: async (tokenId, body) => {
      live(tokenId);
      const hash = await sha256Hex(body);
      documents.set(hash, body);
      return hash;
    },
    putDocuments: async (tokenId, bodies) => {
      live(tokenId);
      const hashes = await Promise.all(bodies.map((b) => sha256Hex(b)));
      hashes.forEach((h, i) => documents.set(h, bodies[i]!));
      return hashes;
    },
    documents: async (tokenId, hashes) => {
      live(tokenId);
      return new Map(hashes.filter((h) => documents.has(h)).map((h) => [h, documents.get(h)!]));
    }
  };
  const agent = new AgentOrg(folder, ORG, {
    append: (events) => log.append(events),
    sign: async (key) => ({ url: `https://lq.test/api/blobs/${key}?sig=x`, expiresAt: now + 600_000 }),
    now: () => now,
    records: (id) => keeper.records(id),
    received: async (id, keys) => log.received(id, keys),
    admin: doors
  });
  const deps: AgentDeps = {
    store,
    profileOf: async (jwt) => (jwt.startsWith('jwt:') ? jwt.slice(4) : null),
    org: (orgId) => (orgId === ORG ? agent : { access: async () => null }) as OrgStub,
    saveVoiceNote: null,
    files: {
      // As R2: it takes only bytes that hash to the name they come under.
      bucket: {
        put: async (key, body, length, sha256) => {
          const bytes = new Uint8Array(await new Response(body as BodyInit).arrayBuffer());
          if (bytes.length !== length || (await sha256Hex(bytes)) !== sha256) throw new BadDigest('did not match');
          stored.set(key, bytes);
          return { size: bytes.length };
        },
        get: async () => null, head: async () => null, delete: async () => undefined, list: async () => ({ objects: [] })
      },
      // blob_access for a guide file: whoever manages or fills the library.
      mayUse: async (_key, profileId, write) => write && (['manage_reference', 'fill_reference'] as const).some((p) => privilegesFor(foldOrg(log.streams.get('_org') ?? []), profileId).has(p)),
      record: async (orgId, streamId, hash, size) => { recorded.push(`${orgId}/${streamId}/${hash}:${size}`); }
    },
    now: () => now
  };
  const call = async (method: string, at: string, auth?: string, body?: unknown, key?: string) => {
    const res = await handleAgentApi(new Request(`https://lq.test/api/v1${at}`, {
      method,
      headers: { ...(auth ? { authorization: `Bearer ${auth}` } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(key ? { 'idempotency-key': key } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {})
    }), deps);
    const out = { status: res.status, body: (res.status === 204 ? null : await res.json()) as any };
    // Every exchange must agree with the OpenAPI document (decisions.md 86).
    const bad = check(method, `/api/v1${at}`, out.status, out.body, body);
    if (bad) throw new Error(bad);
    return out;
  };
  /** A call that must work: its body. */
  const ok = async (method: string, at: string, auth: string, body?: unknown, key?: string) => {
    const r = await call(method, at, auth, body, key);
    if (r.status !== 200) throw new Error(`${method} ${at} answered ${r.status}: ${JSON.stringify(r.body)}`);
    return r.body;
  };
  const made = async (profileId: string, spec: Record<string, unknown>) => call('POST', '/session/tokens', `jwt:${profileId}`, { orgId: ORG, name: 'test', ...spec });
  const token = async (profileId: string, spec: Record<string, unknown>) => {
    const r = await made(profileId, spec);
    if (r.status !== 200) throw new Error(JSON.stringify(r.body));
    return r.body.token as string;
  };
  const mcp = async (auth: string, method: string, params?: Record<string, unknown>) => {
    const res = await handleAgentApi(new Request('https://lq.test/api/v1/mcp', {
      method: 'POST', headers: { authorization: `Bearer ${auth}`, 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })
    }), deps);
    return ((await res.json()) as { result: any }).result;
  };
  const events = (streamId: string) => (log.streams.get(streamId) ?? []);
  /** PUT /files/{name}, checked against the OpenAPI document as every call is. */
  const upload = async (auth: string, name: string, bytes: Uint8Array<ArrayBuffer>, length = String(bytes.length)) => {
    const res = await handleAgentApi(new Request(`https://lq.test/api/v1/files/${name}`, { method: 'PUT', headers: { authorization: `Bearer ${auth}`, ...(length ? { 'content-length': length } : {}) }, body: bytes }), deps);
    const out = { status: res.status, body: (await res.json()) as any };
    const bad = check('PUT', `/api/v1/files/${name}`, out.status, out.body, bytes);
    if (bad) throw new Error(bad);
    return out;
  };
  return {
    log, store, call, ok, token, made, mcp, events, appends, documents, agent, doors, stored, recorded, upload,
    advance: (ms: number) => { now += ms; },
    failAppendsAfter: (after: number, error: Error) => { failAppends = { after, error }; },
    appendsWork: () => { failAppends = null; }
  };
}

/** A library with a verse numbering, a content template, a review flow, book names and one reference material, as an admin's token makes them. */
async function library(s: ReturnType<typeof setup>, admin: string) {
  const numbering = (await s.ok('POST', '/library', admin, { kind: 'versification', name: 'English numbering', document: eng })).item;
  const template = (await s.ok('POST', '/library', admin, { kind: 'template', name: 'Ruth and Jonah', description: 'Two short books', document: ruthAndJonah(numbering.current), note: 'First version' })).item;
  const flow = (await s.ok('POST', '/library', admin, { kind: 'flow', name: 'Elders first', document: eldersFlow })).item;
  const names = (await s.ok('POST', '/library', admin, {
    kind: 'names', name: 'Nuer book names', document: { format: 'names@1', name: 'Nuer book names', description: '', language: 'nus', books: [{ book: 'RUT', name: 'Rut' }] }
  })).item;
  const notes = (await s.ok('POST', '/library', admin, { kind: 'material', name: 'Notes on Ruth', document: { format: 'material@1', kind: 'document', title: 'Notes on Ruth', body: 'Ruth was from Moab.' } })).item;
  return { numbering, template, flow, names, notes };
}

describe('a token for an admin\'s work', () => {
  it('ends: 90 days when no end is named, a year at most, and only for what its person can change', async () => {
    const { made, call } = setup();
    const ninety = await made('admin', { scopes: ALL });
    expect(ninety.status).toBe(200);
    expect(Date.parse(ninety.body.record.expiresAt)).toBe(T0 + 10_000_000 + 90 * DAY);
    expect((await made('admin', { scopes: ALL, expiresInDays: 365 })).status).toBe(200);
    const long = await made('admin', { scopes: ALL, expiresInDays: 366 });
    expect(long.status).toBe(400);
    expect(long.body.error).toMatch(/1 to 365/);
    // A token that only reads still needs no end.
    expect((await made('admin', { scopes: ['read'] })).body.record.expiresAt).toBeNull();

    // A reviewer changes no settings in the app, so no token of theirs can.
    const reviewer = await made('rev', { scopes: ['read', 'manage:languages'] });
    expect(reviewer.status).toBe(400);
    expect(reviewer.body.error).toMatch(/manage:languages/);
    // A translator fills reference material and key words, and nothing else here.
    expect((await made('tr', { scopes: ['manage:key_words', 'manage:reference'] })).status).toBe(200);
    expect((await made('tr', { scopes: ['manage:flows'] })).status).toBe(400);

    // What a person may give is what the connect page offers them.
    const orgs = await call('GET', '/session/orgs', 'jwt:tr');
    expect(orgs.body[0].languages[0].manage).toEqual(['manage:reference', 'manage:key_words']);
    expect((await call('GET', '/session/orgs', 'jwt:admin')).body[0].languages[0].manage).toEqual([...MANAGE_SCOPES]);
  });

  it('reads settings with read or any manage scope, and not with read:published alone', async () => {
    const { call, token } = setup();
    const published = await token('admin', { scopes: ['read:published'] });
    const reader = await token('rev', { scopes: ['read'] });
    const keyWords = await token('tr', { scopes: ['manage:key_words'] });
    for (const at of ['/library', '/clusters', '/key-words', '/languages/din/settings', '/languages/din/key-words']) {
      expect((await call('GET', at, published)).body.code, at).toBe('scope');
      expect((await call('GET', at, reader)).status, at).toBe(200);
      expect((await call('GET', at, keyWords)).status, at).toBe(200);
    }
    // A token that reads changes nothing.
    const refused = await call('PATCH', '/languages/din', reader, { name: 'Dinka Bor' });
    expect([refused.status, refused.body.code]).toEqual([403, 'scope']);
    // What it can change shows on the language, and in its settings.
    const languages = (await call('GET', '/languages', keyWords)).body;
    expect(languages.map((l: any) => [l.languageId, l.can.manage])).toEqual([
      ['din', { languages: false, templates: false, flows: false, reference: false, keyWords: true }],
      ['nus', { languages: false, templates: false, flows: false, reference: false, keyWords: true }]
    ]);
    expect((await call('GET', '/languages/din/settings', keyWords)).body.can).toEqual({ languages: false, templates: false, flows: false, reference: false, keyWords: true });
  });
});

describe('the library', () => {
  it('takes a new item with its first version, lists it, gives its document back, and publishes later versions', async () => {
    const s = setup();
    const admin = await s.token('admin', { scopes: ALL });
    const { numbering, template, flow, names, notes } = await library(s, admin);
    expect(template).toMatchObject({ kind: 'template', name: 'Ruth and Jonah', description: 'Two short books', source: 'own', shared: false, archived: false, versionCount: 1 });
    expect(template.itemId).toMatch(/^ruth-and-jonah\.[0-9a-f]{8}$/);
    // The events are the ones the app writes: the item, then its version, as the token's person from the token's own device.
    const written = s.events('_org').filter((e) => (e.payload as { itemId?: string }).itemId === template.itemId);
    expect(written.map((e) => e.type)).toEqual(['v1.LibraryItemDefined', 'v1.LibraryVersionPublished']);
    expect(written.every((e) => e.actorId === 'admin' && e.deviceId === `api-${s.store.tokens[0]!.id}` && e.id.startsWith('by:admin:api-'))).toBe(true);
    expect(written[1]!.payload).toEqual({ itemId: template.itemId, kind: 'template', docHash: template.current, note: 'First version' });
    // LangQuest filled in what the document depends on.
    expect(JSON.parse(s.documents.get(template.current)!).deps).toEqual([numbering.current]);

    const list = await s.ok('GET', '/library', admin);
    expect(list.items.map((i: any) => i.itemId).sort()).toEqual([numbering, template, flow, names, notes].map((i) => i.itemId).sort());
    expect((await s.ok('GET', '/library?kind=flow', admin)).items.map((i: any) => i.name)).toEqual(['Elders first']);
    expect((await s.call('GET', '/library?kind=song', admin)).body.code).toBe('bad_request');

    const detail = await s.ok('GET', `/library/${template.itemId}`, admin);
    expect(detail).toMatchObject({ itemId: template.itemId, version: 1, versions: [{ n: 1, docHash: template.current, note: 'First version' }] });
    expect(detail.document.bible.books.map((b: any) => b.book)).toEqual(['RUT', 'JON']);

    // A second version: one more passage in Ruth.
    const longer = ruthAndJonah(numbering.current, [{ ref: 'RUT 1:1-7' }, { ref: 'RUT 1:8-22', name: 'Ruth stays' }, { ref: 'RUT 2:1-23' }]);
    const stale = await s.call('POST', `/library/${template.itemId}/versions`, admin, { document: longer, ifCurrent: 'f'.repeat(64) });
    expect([stale.status, stale.body.code]).toEqual([409, 'not_current']);
    const second = await s.ok('POST', `/library/${template.itemId}/versions`, admin, { document: longer, ifCurrent: template.current, note: 'Ruth 2' });
    expect(second).toMatchObject({ changed: true, events: 1, item: { versionCount: 2 } });
    expect(second.item.current).not.toBe(template.current);
    // The same document again is not a third version.
    expect(await s.ok('POST', `/library/${template.itemId}/versions`, admin, { document: longer })).toMatchObject({ changed: false, events: 0, item: { versionCount: 2 } });
    expect((await s.ok('GET', `/library/${template.itemId}?version=1`, admin)).document.bible.books[0].passages).toHaveLength(2);
    expect((await s.call('GET', `/library/${template.itemId}?version=9`, admin)).body.code).toBe('no_version');
    expect((await s.call('GET', '/library/nothing.00000000', admin)).body.code).toBe('no_item');
  });

  it('refuses a document that is not what it says, in words that name the trouble', async () => {
    const s = setup();
    const admin = await s.token('admin', { scopes: ALL });
    const post = (body: unknown) => s.call('POST', '/library', admin, body);
    expect((await post({ kind: 'flow', name: 'F', document: { format: 'flow@1', name: 'F', description: '', kinds: [], steps: [{ stepId: 's1', kindIds: ['x'] }] } })).body)
      .toMatchObject({ code: 'bad_document', error: expect.stringContaining('step kind x is not defined in the flow') });
    expect((await post({ kind: 'template', name: 'F', document: eldersFlow })).body).toMatchObject({ code: 'wrong_kind', error: '"document" is a review flow, not a content template.' });
    expect((await post({ kind: 'flow', name: 'F', document: { name: 'no format' } })).body.code).toBe('bad_document');
    expect((await post({ kind: 'flow', name: 'F' })).body).toEqual({ code: 'bad_request', error: '"document" is required.' });
    expect((await post({ kind: 'flow', name: 'F', document: eldersFlow, colour: 'red' })).body).toEqual({ code: 'bad_request', error: '"colour" is not a field of this request.' });
    expect((await post({ kind: 'song', name: 'F', document: eldersFlow })).body.error).toBe('"kind" must be one of template, flow, material, versification, names.');
    // Nothing reached the log.
    expect(s.appends).toEqual([]);
  });

  it('renames an item, shares it, recommends reference material and puts an item away, each only when it differs', async () => {
    const s = setup();
    const admin = await s.token('admin', { scopes: ALL });
    const { notes, flow } = await library(s, admin);
    const before = s.events('_org').length;
    const changed = await s.ok('PATCH', `/library/${notes.itemId}`, admin, { name: 'Ruth: notes', subscribable: true, recommended: true });
    expect(changed).toMatchObject({ changed: true, events: 3, item: { name: 'Ruth: notes', shared: true, subscribable: true, recommended: true, archived: false } });
    expect(s.events('_org').slice(before).map((e) => e.type)).toEqual(['v1.LibraryItemDefined', 'v1.LibrarySharingSet', 'v1.ReferenceRecommended']);
    // Asking again for what is already so writes nothing.
    expect(await s.ok('PATCH', `/library/${notes.itemId}`, admin, { name: 'Ruth: notes', subscribable: true, recommended: true })).toMatchObject({ changed: false, events: 0 });
    expect(s.events('_org')).toHaveLength(before + 3);
    expect((await s.ok('PATCH', `/library/${notes.itemId}`, admin, { archived: true })).item.archived).toBe(true);
    // What other organizations follow, they can see.
    expect((await s.call('PATCH', `/library/${flow.itemId}`, admin, { shared: false, subscribable: true })).body.code).toBe('bad_request');
    expect((await s.call('PATCH', `/library/${flow.itemId}`, admin, { recommended: true })).body).toMatchObject({ code: 'wrong_kind', error: 'Only reference material is recommended to languages.' });
    expect((await s.call('PATCH', `/library/${flow.itemId}`, admin, {})).body).toEqual({ code: 'bad_request', error: 'The request must say what to change.' });
  });

  it('holds each kind to its own scope, and the whole library to a token that reaches every language', async () => {
    const s = setup();
    const admin = await s.token('admin', { scopes: ALL });
    const { template, notes } = await library(s, admin);
    const flowsOnly = await s.token('admin', { scopes: ['manage:flows'] });
    const made = await s.call('POST', '/library', flowsOnly, { kind: 'material', name: 'Notes', document: { format: 'material@1', kind: 'document', title: 'Notes' } });
    expect(made.body).toEqual({ code: 'scope', error: 'This needs the manage:reference scope, which this token was not given.' });
    expect((await s.call('PATCH', `/library/${template.itemId}`, flowsOnly, { name: 'Mine now' })).body).toMatchObject({ code: 'scope', error: expect.stringContaining('manage:templates') });
    expect((await s.call('PATCH', `/library/${notes.itemId}`, flowsOnly, { recommended: true })).body.code).toBe('scope');
    expect((await s.ok('POST', '/library', flowsOnly, { kind: 'flow', name: 'Elders again', document: eldersFlow })).changed).toBe(true);

    const dinkaOnly = await s.token('admin', { scopes: ALL, languageIds: ['din'] });
    expect((await s.call('POST', '/library', dinkaOnly, { kind: 'flow', name: 'F', document: eldersFlow })).body)
      .toEqual({ code: 'reach', error: 'This changes what the whole organization shares, so it needs a token that reaches every language.' });
    // It still reads the library, to choose from it.
    expect((await s.ok('GET', '/library', dinkaOnly)).items.length).toBeGreaterThan(0);
  });
});

describe('files and whole sets (docs/decisions/2026-12-28-the-api-takes-files-and-whole-sets.md)', () => {
  const bytes = (t: string) => new TextEncoder().encode(t);
  const fileOf = async (s: ReturnType<typeof setup>, auth: string, name: string, format: string) => {
    const b = bytes(name);
    const r = await s.upload(auth, `${await sha256Hex(b)}.${format}`, b);
    expect(r.status, name).toBe(200);
    return r.body.file as { hash: string; format: string; bytes: number };
  };

  it('takes pictures, videos and audio, then the guides that show them, then the set as one item', async () => {
    const s = setup();
    const admin = await s.token('admin', { scopes: ALL });
    const numbering = (await s.ok('POST', '/library', admin, { kind: 'versification', name: 'English numbering', document: eng })).item.current;
    const picture = await fileOf(s, admin, 'a well', 'jpg');
    const film = await fileOf(s, admin, 'a walk to the well', 'mp4');
    const audio = await fileOf(s, admin, 'step one, read aloud', 'mp3');
    expect(picture).toEqual({ hash: await sha256Hex(bytes('a well')), format: 'jpg', bytes: 6 });
    // Each is one of the organization's guide files, and the log hears of it.
    expect([...s.stored.keys()]).toEqual([`${ORG}/_org/${picture.hash}.jpg`, `${ORG}/_org/${film.hash}.mp4`, `${ORG}/_org/${audio.hash}.mp3`]);
    expect(s.recorded[0]).toBe(`${ORG}/_org/${picture.hash}:6`);

    const guide = (ref: string) => ({
      format: 'study@2', title: ref, pattern: 'Wells', about: '', source: 'Wells', language: 'eng', ref, versification: numbering,
      steps: [{ id: 's1', title: 'Listen', text: 'Listen.', audio }],
      resources: [{ ref: 'm1', kind: 'media', title: 'The well', media: [
        { id: 'p', kind: 'photo', title: 'A well', caption: '', file: picture }, { id: 'v', kind: 'video', title: 'The walk', caption: '', file: film }
      ] }],
      terms: []
    });
    const before = s.events('_org').length;
    const guides = await s.ok('POST', '/library/documents', admin, { documents: [guide('RUT 1:1-7'), guide('RUT 1:8-22')] });
    expect(guides.documents.map((d: any) => d.format)).toEqual(['study@2', 'study@2']);
    expect(JSON.parse(s.documents.get(guides.documents[1].hash)!)).toMatchObject({ title: 'RUT 1:8-22', deps: [numbering] });
    // On their own they are no change anyone sees.
    expect(s.events('_org')).toHaveLength(before);

    const set = {
      format: 'collection@1', title: 'Wells', description: '', language: 'eng', pattern: 'Wells', versification: numbering,
      entries: [{ ref: 'RUT 1:1-7', title: 'One', doc: guides.documents[0].hash }, { ref: 'RUT 1:8-22', title: 'Two', doc: guides.documents[1].hash }]
    };
    const item = (await s.ok('POST', '/library', admin, { kind: 'material', name: 'Wells', document: set })).item;
    expect(JSON.parse(s.documents.get(item.current)!).deps).toHaveLength(3);
  });

  it('refuses a list with one bad document, naming it, and stores none', async () => {
    const s = setup();
    const admin = await s.token('admin', { scopes: ALL });
    const note = { format: 'material@1', kind: 'document', title: 'Note' };
    expect((await s.call('POST', '/library/documents', admin, { documents: [note, { format: 'material@1', kind: 'document' }] })).body)
      .toMatchObject({ code: 'bad_document', error: expect.stringMatching(/^"documents\[1\]" is not valid/) });
    expect((await s.call('POST', '/library/documents', admin, { documents: [] })).body.code).toBe('bad_request');
    expect((await s.call('POST', '/library/documents', admin, { documents: Array.from({ length: 201 }, () => note) })).body.code).toBe('bad_request');
    const flowsOnly = await s.token('admin', { scopes: ['manage:flows'] });
    expect((await s.call('POST', '/library/documents', flowsOnly, { documents: [eldersFlow, note] })).body).toMatchObject({ code: 'scope', error: expect.stringContaining('manage:reference') });
    expect(s.documents.size).toBe(0);
  });

  it('takes a file only under its own hash, from a token and a person who may add to the library', async () => {
    const s = setup();
    const admin = await s.token('admin', { scopes: ALL });
    const b = bytes('a well');
    const name = `${await sha256Hex(b)}.jpg`;
    const says = async (auth: string, n: string, length?: string) => { const r = await s.upload(auth, n, b, length); return [r.status, r.body.code]; };
    expect(await says(admin, `${'a'.repeat(64)}.jpg`)).toEqual([422, 'wrong_hash']);
    expect(await says(admin, 'well.jpg')).toEqual([400, 'bad_file_name']);
    expect(await says(admin, name.replace('.jpg', '.exe'))).toEqual([400, 'bad_file_name']);
    expect(await says(admin, name, '')).toEqual([411, 'no_length']);
    expect(await says(admin, name, String(51 * 1024 * 1024))).toEqual([413, 'too_large']);
    expect(await says(await s.token('admin', { scopes: ['read', 'manage:flows'] }), name)).toEqual([403, 'scope']);
    expect(await says(await s.token('admin', { scopes: ALL, languageIds: ['din'] }), name)).toEqual([403, 'reach']);
    expect(s.stored.size).toBe(0);
    expect(await says(admin, name)).toEqual([200, undefined]);
    // Sent again, it is the same file.
    expect(await says(admin, name)).toEqual([200, undefined]);
    expect(s.stored.size).toBe(1);
    expect((await s.call('GET', `/files/${name}`, admin)).status).toBe(405);
  });
});

describe('A. languages', () => {
  it('adds a language with its content template and its checks, as the app\'s New language does', async () => {
    const s = setup();
    const admin = await s.token('admin', { scopes: ALL });
    const { template, flow } = await library(s, admin);
    const added = await s.ok('POST', '/languages', admin, { name: 'Shilluk', code: 'SHK', template: { itemId: template.itemId, books: ['RUT'] }, flow: { itemId: flow.itemId } }, 'add-shilluk');
    const languageId = added.settings.languageId as string;
    expect(languageId).toMatch(/^L-shk-[0-9a-f]{6}$/);
    expect(added).toMatchObject({
      changed: true,
      settings: {
        name: 'Shilluk', code: 'shk', readsIn: 'eng', country: null, target: null, clusters: [],
        template: { itemId: template.itemId, docHash: template.current, version: 1, name: 'Ruth and Jonah', books: ['RUT'], hidden: [] },
        flow: { name: 'Elders first', steps: [{ kindIds: ['elder'], checkpoint: false }, { kindIds: ['final'], checkpoint: true }] },
        can: { languages: true, templates: true, flows: true, reference: true, keyWords: true }
      }
    });
    // The organization hears of the language first, then the language's own stream is written.
    expect(s.events('_org').at(-1)).toMatchObject({ type: 'v1.LanguageAdded', payload: { languageId, name: 'Shilluk', code: 'shk', sourceCode: 'eng' }, actorId: 'admin' });
    const own = s.events(languageId);
    expect(own.map((e) => e.type)).toEqual([
      'v1.TemplateSelected', 'v1.UnitAdded', 'v1.UnitAdded', 'v1.UnitAdded',
      'v1.ReviewKindDefined', 'v1.ReviewKindDefined', 'v1.FlowSelected', 'v1.FlowStepSet', 'v1.FlowStepSet'
    ]);
    expect(added.events).toBe(1 + own.length);
    expect(added.settings.template.passages).toBe(3);
    // The checks of the library flow became the language's own.
    expect(added.settings.checks.filter((c: any) => c.inFlow).map((c: any) => [c.kindId, c.name, c.usualReviewer])).toEqual([['final', 'Final approval', ''], ['elder', 'Elder review', 'Elders']]);
    // It is a language like any other now.
    expect((await s.ok('GET', '/languages', admin)).map((l: any) => l.languageId)).toContain(languageId);
    expect((await s.ok('GET', `/languages/${languageId}/passages`, admin)).passages.map((p: any) => p.label)).toEqual(['Ruth 1:1–7', 'Ruth stays']);

    // The same request with the same key adds nothing: not a second language, not a second event.
    const again = await s.ok('POST', '/languages', admin, { name: 'Shilluk', code: 'SHK', template: { itemId: template.itemId, books: ['RUT'] }, flow: { itemId: flow.itemId } }, 'add-shilluk');
    expect(again).toMatchObject({ changed: false, events: 0, settings: { languageId } });
    expect(s.events(languageId)).toHaveLength(own.length);
    // Without the key it is a new request, and so a second language with that name.
    const other = await s.ok('POST', '/languages', admin, { name: 'Shilluk', code: 'shk', template: { itemId: template.itemId } });
    expect(other.settings.languageId).not.toBe(languageId);
    // No review flow named: a flow with no steps, as the app's New language writes, so a recorded passage is done.
    expect(other.settings.flow).toEqual({ flowId: 'custom', itemId: null, name: 'Custom flow', steps: [] });
    expect(other.settings.template.books).toBeNull();
  });

  it('needs every scope the new language uses, and a person who can add languages', async () => {
    const s = setup();
    const admin = await s.token('admin', { scopes: ALL });
    const { template } = await library(s, admin);
    const some = await s.token('admin', { scopes: ['manage:languages', 'manage:templates'] });
    expect((await s.call('POST', '/languages', some, { name: 'Shilluk', code: 'shk', template: { itemId: template.itemId } })).body)
      .toEqual({ code: 'scope', error: 'This needs the manage:languages and manage:templates and manage:flows scopes, and this token was not given them.' });
    expect((await s.call('POST', '/languages', admin, { name: 'Shilluk', code: 'shk', template: { itemId: 'nothing.00000000' } })).body.code).toBe('no_item');
    expect((await s.call('POST', '/languages', admin, { name: 'Shilluk', code: 'shk', template: { itemId: template.itemId, books: ['GEN'] } })).body)
      .toMatchObject({ code: 'bad_request', error: '"books" names GEN, which this content template does not have.' });
    expect(s.events('_org').some((e) => e.type === 'v1.LanguageAdded' && (e.payload as { name: string }).name === 'Shilluk')).toBe(false);
  });

  it('changes a language\'s name, code, country and target, and writes only what differs', async () => {
    const s = setup();
    const admin = await s.token('admin', { scopes: ALL });
    const before = s.events('_org').length;
    const out = await s.ok('PATCH', '/languages/din', admin, {
      name: 'Dinka Bor', country: 'SS', target: { scope: 'nt', startDate: '2026-01-01', targetDate: '2028-12-31' }
    });
    expect(out).toMatchObject({ changed: true, events: 3, settings: { name: 'Dinka Bor', code: 'din', country: 'SS', target: { scope: 'nt', startDate: '2026-01-01', targetDate: '2028-12-31' } } });
    expect(s.events('_org').slice(before).map((e) => e.type)).toEqual(['v1.LanguageRenamed', 'v1.LanguageCountrySet', 'v1.LanguageTargetSet']);
    expect(await s.ok('PATCH', '/languages/din', admin, { name: 'Dinka Bor', country: 'SS' })).toMatchObject({ changed: false, events: 0 });
    expect((await s.ok('PATCH', '/languages/din', admin, { code: 'DIB' })).settings.code).toBe('dib');
    expect((await s.call('PATCH', '/languages/din', admin, { country: 'South Sudan' })).body.code).toBe('bad_request');
    expect((await s.call('PATCH', '/languages/xxx', admin, { name: 'X' })).body).toEqual({ code: 'no_language', error: 'This token cannot open that language.' });
  });

  it('removes a language and restores it, as the bin on its page does, and writes only what differs', async () => {
    // Why: Caleb (2026-12-03) wants a language removed as an organization is, and the API to do what the app does.
    const s = setup();
    const admin = await s.token('admin', { scopes: ALL });
    const before = s.events('_org').length;
    expect((await s.ok('PATCH', '/languages/din', admin, { removed: true })).settings).toMatchObject({ languageId: 'din', removed: true });
    expect(await s.ok('PATCH', '/languages/din', admin, { removed: true })).toMatchObject({ changed: false, events: 0 });
    expect((await s.ok('PATCH', '/languages/din', admin, { removed: false })).settings.removed).toBe(false);
    expect(s.events('_org').slice(before).map((e) => [e.type, (e.payload as { removed: boolean }).removed])).toEqual([['v1.LanguageRemoved', true], ['v1.LanguageRemoved', false]]);
    expect((await s.call('PATCH', '/languages/din', admin, { removed: 'yes' })).body.code).toBe('bad_request');
  });

  it('a change wins over what it read, though a phone\'s clock ran ahead', async () => {
    const s = setup();
    const admin = await s.token('admin', { scopes: ALL });
    // A phone four minutes ahead named the language.
    const ahead = T0 + 10_000_000 + 4 * 60_000;
    s.log.push({ id: 'ahead', type: 'v1.LanguageRenamed', orgId: ORG, streamId: '_org', actorId: 'admin', deviceId: 'phone', hlc: `${String(ahead).padStart(15, '0')}:000000:phone`, payload: { languageId: 'din', name: 'Jieng' } } as AnyEvent);
    expect((await s.ok('GET', '/languages/din/settings', admin)).name).toBe('Jieng');
    expect((await s.ok('PATCH', '/languages/din', admin, { name: 'Dinka Bor' })).settings.name).toBe('Dinka Bor');
  });

  it('puts languages in clusters, and takes them out', async () => {
    const s = setup();
    const admin = await s.token('admin', { scopes: ALL });
    const made = await s.ok('POST', '/clusters', admin, { name: 'Nile', languageIds: ['din', 'nus'] });
    expect(made).toMatchObject({ changed: true, events: 3, cluster: { name: 'Nile', languageIds: ['din', 'nus'] } });
    const clusterId = made.cluster.clusterId as string;
    expect(clusterId).toMatch(/^cl-nile-[0-9a-f]{8}$/);
    // The same name again is the same cluster, as in the app.
    expect(await s.ok('POST', '/clusters', admin, { name: 'nile', languageIds: ['din'] })).toMatchObject({ changed: false, cluster: { clusterId } });
    expect((await s.ok('GET', '/clusters', admin)).clusters).toEqual([{ clusterId, name: 'Nile', languageIds: ['din', 'nus'] }]);
    expect((await s.ok('GET', '/languages/din/settings', admin)).clusters).toEqual([{ clusterId, name: 'Nile' }]);
    const changed = await s.ok('PATCH', `/clusters/${clusterId}`, admin, { name: 'Nile valley', remove: ['nus'] });
    expect(changed).toMatchObject({ changed: true, events: 2, cluster: { name: 'Nile valley', languageIds: ['din'] } });
    expect((await s.call('PATCH', `/clusters/${clusterId}`, admin, { add: ['xxx'] })).body.code).toBe('no_language');
    expect((await s.call('PATCH', '/clusters/cl-none-00000000', admin, { name: 'X' })).body.code).toBe('no_cluster');
    // A token for one language sees only that language in a cluster, and makes none.
    const dinkaOnly = await s.token('admin', { scopes: ALL, languageIds: ['din'] });
    await s.ok('PATCH', `/clusters/${clusterId}`, admin, { add: ['nus'] });
    expect((await s.ok('GET', '/clusters', dinkaOnly)).clusters).toEqual([{ clusterId, name: 'Nile valley', languageIds: ['din'] }]);
    expect((await s.call('POST', '/clusters', dinkaOnly, { name: 'Mine', languageIds: ['din'] })).body.code).toBe('reach');
  });
});

/** A new language on the library's content template, and the ids of its units by label. */
async function shilluk(s: ReturnType<typeof setup>, admin: string, lib: Awaited<ReturnType<typeof library>>, books?: string[]) {
  const made = await s.ok('POST', '/languages', admin, { name: 'Shilluk', code: 'shk', template: { itemId: lib.template.itemId, ...(books ? { books } : {}) } });
  const languageId = made.settings.languageId as string;
  const unitId = (label: string) => {
    const hit = s.events(languageId).find((e) => e.type === 'v1.UnitAdded' && (e.payload as { label: string }).label === label);
    if (!hit) throw new Error(`no unit "${label}"`);
    return (hit.payload as { unitId: string }).unitId;
  };
  const labels = async () => (await s.ok('GET', `/languages/${languageId}/passages`, admin)).passages.map((p: any) => p.label as string);
  return { languageId, unitId, labels };
}

describe('an organization with no language yet', () => {
  it('lets its admin make a token and add the first language, and nobody else', async () => {
    const log = new Log();
    log.add('_org', 'v1.OrgCreated', { name: 'New' });
    for (const r of SEED_ROLES) log.add('_org', 'v1.RoleDefined', { roleId: r.roleId, name: r.name, privileges: r.privileges });
    log.add('_org', 'v1.MemberAdded', { profileId: 'admin', roleId: 'org_admin', scope: { level: 'org' } });
    log.add('_org', 'v1.MemberAdded', { profileId: 'tr', roleId: 'translator', scope: { level: 'org' } });
    log.add('_org', 'v1.MemberAdded', { profileId: 'rev', roleId: 'reviewer', scope: { level: 'org' } });
    const s = setup(log);
    // The connect page lists the organization for whoever can set something up in it.
    expect((await s.call('GET', '/session/orgs', 'jwt:admin')).body).toEqual([{ orgId: ORG, name: 'New', manage: [...MANAGE_SCOPES], languages: [] }]);
    expect((await s.call('GET', '/session/orgs', 'jwt:tr')).body).toMatchObject([{ manage: ['manage:reference', 'manage:key_words'], languages: [] }]);
    expect((await s.call('GET', '/session/orgs', 'jwt:rev')).body).toEqual([]);
    expect((await s.made('rev', { scopes: ['read'] })).status).toBe(400);
    expect((await s.made('tr', { scopes: ['manage:languages'] })).status).toBe(400);
    // Reviews need a language to review in.
    expect((await s.made('admin', { scopes: ['review'] })).status).toBe(400);

    const admin = await s.token('admin', { scopes: ALL });
    expect(await s.ok('GET', '/languages', admin)).toEqual([]);
    const lib = await library(s, admin);
    const { languageId } = await shilluk(s, admin, lib, ['RUT']);
    expect((await s.ok('GET', '/languages', admin)).map((l: any) => [l.languageId, l.can.manage.languages])).toEqual([[languageId, true]]);
    // The translator's token fills shared key words before any language is there.
    const tr = await s.token('tr', { scopes: ['manage:key_words'] });
    expect((await s.ok('POST', '/key-words', tr, { language: 'eng', term: 'grace' })).changed).toBe(true);
  });
});

describe('B. content templates', () => {
  it('uses a newer version of a content template: passages it adds are added, and ones it no longer has are hidden', async () => {
    const s = setup();
    const admin = await s.token('admin', { scopes: ALL });
    const lib = await library(s, admin);
    const { languageId, unitId, labels } = await shilluk(s, admin, lib, ['RUT']);
    const at = `/languages/${languageId}/template`;
    // Version 2: Ruth 1:8-22 goes, and Ruth 2 comes.
    await s.ok('POST', `/library/${lib.template.itemId}/versions`, admin, { document: ruthAndJonah(lib.numbering.current, [{ ref: 'RUT 1:1-7' }, { ref: 'RUT 2:1-23' }]) });
    // A language keeps the version it chose until someone chooses the new one.
    expect((await s.ok('GET', `/languages/${languageId}/settings`, admin)).template.version).toBe(1);

    const before = s.events(languageId).length;
    const moved = await s.ok('PUT', at, admin, { itemId: lib.template.itemId, books: ['RUT'] });
    expect(s.events(languageId).slice(before).map((e) => e.type)).toEqual(['v1.TemplateSelected', 'v1.UnitAdded', 'v1.UnitHidden']);
    expect(moved).toMatchObject({ changed: true, events: 3, settings: { template: { version: 2, books: ['RUT'], passages: 3, hidden: [unitId('Ruth stays')] } } });
    expect(await labels()).toEqual(['Ruth 1:1–7', 'Ruth 2:1–23']);
    // Asking for what is already so writes nothing.
    expect(await s.ok('PUT', at, admin, { itemId: lib.template.itemId, books: ['RUT'] })).toMatchObject({ changed: false, events: 0 });

    // Every book: Jonah and its four chapters come.
    const whole = await s.ok('PUT', at, admin, { itemId: lib.template.itemId });
    expect(whole).toMatchObject({ changed: true, events: 6, settings: { template: { books: null, passages: 8 } } });
    // Back to version 1: what it has again comes back, and what it does not have is hidden. Nothing was deleted.
    const back = await s.ok('PUT', at, admin, { itemId: lib.template.itemId, version: 1 });
    expect(back).toMatchObject({ changed: true, events: 3, settings: { template: { version: 1, hidden: [unitId('Ruth 2:1–23')] } } });

    expect((await s.call('PUT', at, admin, { itemId: lib.flow.itemId })).body).toMatchObject({ code: 'wrong_kind', error: `"${lib.flow.itemId}" is a review flow, not a content template.` });
    expect((await s.call('PUT', at, admin, { itemId: lib.template.itemId, version: 7 })).body.code).toBe('no_version');
    const flowsOnly = await s.token('admin', { scopes: ['manage:flows'] });
    expect((await s.call('PUT', at, flowsOnly, { itemId: lib.template.itemId })).body).toEqual({ code: 'scope', error: 'This needs the manage:templates scope, and this token was not given it.' });
  });

  it('hides and shows passages and books, and says what the language calls its books', async () => {
    const s = setup();
    const admin = await s.token('admin', { scopes: ALL });
    const lib = await library(s, admin);
    const { languageId, unitId, labels } = await shilluk(s, admin, lib);
    const at = `/languages/${languageId}/template`;
    const before = s.events(languageId).length;
    const out = await s.ok('PATCH', at, admin, {
      hide: [unitId('Jonah'), unitId('Ruth stays')], bookNames: [{ book: 'RUT', name: 'Rut nyi Moab' }], bookNamesFrom: { itemId: lib.names.itemId }
    });
    // A book takes its passages with it: Jonah and its four chapters, and the one passage of Ruth.
    expect(s.events(languageId).slice(before).map((e) => e.type)).toEqual([...Array<string>(6).fill('v1.UnitHidden'), 'v1.BookNameSet', 'v1.BookNamesSelected']);
    expect(out).toMatchObject({
      changed: true, events: 8,
      settings: { template: { passages: 2, bookNames: [{ book: 'RUT', name: 'Rut nyi Moab' }], bookNamesFrom: { itemId: lib.names.itemId, docHash: lib.names.current } } }
    });
    expect(out.settings.template.hidden).toEqual([unitId('Jonah'), unitId('Jonah 1'), unitId('Jonah 2'), unitId('Jonah 3'), unitId('Jonah 4'), unitId('Ruth stays')].sort());
    expect(s.events(languageId).at(-1)!.payload).toMatchObject({ language: 'nus', names: { RUT: 'Rut' } });
    expect(await labels()).toEqual(['Ruth 1:1–7']);
    // The same again writes nothing, and showing the book brings its passages back.
    expect(await s.ok('PATCH', at, admin, { hide: [unitId('Jonah')], bookNames: [{ book: 'RUT', name: 'Rut nyi Moab' }], bookNamesFrom: { itemId: lib.names.itemId } })).toMatchObject({ changed: false, events: 0 });
    expect(await s.ok('PATCH', at, admin, { show: [unitId('Jonah')] })).toMatchObject({ changed: true, events: 5, settings: { template: { hidden: [unitId('Ruth stays')] } } });
    expect(await labels()).toEqual(['Ruth 1:1–7', 'Jonah 1', 'Jonah 2', 'Jonah 3', 'Jonah 4']);

    expect((await s.call('PATCH', at, admin, { hide: [unitId('Jonah')], show: [unitId('Jonah 2')] })).body).toEqual({ code: 'bad_request', error: `"hide" and "show" both name ${unitId('Jonah 2')}.` });
    expect((await s.call('PATCH', at, admin, { hide: ['no-such-passage'] })).body).toEqual({ code: 'no_passage', error: 'This language has no passage or book "no-such-passage".' });
    expect((await s.call('PATCH', at, admin, { bookNamesFrom: { itemId: lib.template.itemId } })).body.code).toBe('wrong_kind');
  });

  it('brings a book back with the passages its version has, and not the ones a newer version dropped', async () => {
    const s = setup();
    const admin = await s.token('admin', { scopes: ALL });
    const lib = await library(s, admin);
    const { languageId, unitId, labels } = await shilluk(s, admin, lib, ['RUT']);
    await s.ok('POST', `/library/${lib.template.itemId}/versions`, admin, { document: ruthAndJonah(lib.numbering.current, [{ ref: 'RUT 1:1-7' }, { ref: 'RUT 2:1-23' }]) });
    await s.ok('PUT', `/languages/${languageId}/template`, admin, { itemId: lib.template.itemId, books: ['RUT'] });
    await s.ok('PATCH', `/languages/${languageId}/template`, admin, { hide: [unitId('Ruth')] });
    expect(await labels()).toEqual([]);
    const shown = await s.ok('PATCH', `/languages/${languageId}/template`, admin, { show: [unitId('Ruth')] });
    expect(shown.settings.template.hidden).toEqual([unitId('Ruth stays')]);
    expect(await labels()).toEqual(['Ruth 1:1–7', 'Ruth 2:1–23']);
    // A passage named by itself comes back, whatever the version has.
    expect((await s.ok('PATCH', `/languages/${languageId}/template`, admin, { show: [unitId('Ruth stays')] })).settings.template.hidden).toEqual([]);
  });
});

describe('C. review flows and checks', () => {
  it('copies a review flow from the library, or takes the steps themselves', async () => {
    const s = setup();
    const admin = await s.token('admin', { scopes: ALL });
    const lib = await library(s, admin);
    const before = s.events('din').length;
    const copied = await s.ok('PUT', '/languages/din/flow', admin, { itemId: lib.flow.itemId });
    expect(s.events('din').slice(before).map((e) => e.type)).toEqual(['v1.ReviewKindDefined', 'v1.ReviewKindDefined', 'v1.FlowSelected', 'v1.FlowStepSet', 'v1.FlowStepSet']);
    // The language owns the copy: it is a flow of its own, not a link to the library's.
    expect(copied.settings.flow).toMatchObject({ flowId: 'custom', name: 'Elders first', itemId: null, steps: [{ kindIds: ['elder'], checkpoint: false, links: true }, { kindIds: ['final'], checkpoint: true, links: false }] });

    // The steps themselves: keep the first, and put two checks side by side after it.
    const [first] = copied.settings.flow.steps;
    const own = await s.ok('PUT', '/languages/din/flow', admin, { name: 'Ours', steps: [{ stepId: first.stepId, kindIds: ['elder'] }, { kindIds: ['peer', 'final'], checkpoint: true }] });
    expect(own.changed).toBe(true);
    expect(own.settings.flow).toMatchObject({ name: 'Ours', steps: [{ stepId: first.stepId, kindIds: ['elder'], checkpoint: false }, { kindIds: ['peer', 'final'], checkpoint: true }] });
    // The same steps by their ids are the flow as it is.
    const asIs = { name: 'Ours', steps: own.settings.flow.steps.map((x: any) => ({ stepId: x.stepId, kindIds: x.kindIds, checkpoint: x.checkpoint })) };
    expect(await s.ok('PUT', '/languages/din/flow', admin, asIs)).toMatchObject({ changed: false, events: 0 });
    // No steps: a recorded passage is done.
    expect((await s.ok('PUT', '/languages/din/flow', admin, { steps: [] })).settings.flow.steps).toEqual([]);

    expect((await s.call('PUT', '/languages/din/flow', admin, { steps: [{ kindIds: ['village'] }] })).body).toMatchObject({ code: 'no_check', error: expect.stringContaining('"village"') });
    expect((await s.call('PUT', '/languages/din/flow', admin, { itemId: lib.flow.itemId, steps: [] })).body.error).toBe('Give "itemId" or "steps", not both.');
    expect((await s.call('PUT', '/languages/din/flow', admin, {})).body.code).toBe('bad_request');
    expect((await s.call('PUT', '/languages/din/flow', admin, { itemId: lib.template.itemId })).body.code).toBe('wrong_kind');
  });

  it('adds and changes checks, their reference material, what a step shows, and which steps a link may review', async () => {
    const s = setup();
    const admin = await s.token('admin', { scopes: ALL });
    const lib = await library(s, admin);
    const at = '/languages/nus/checks';
    const steps = (await s.ok('GET', '/languages/nus/settings', admin)).flow.steps;
    expect(steps.map((x: any) => [x.kindIds, x.links])).toEqual([[['peer'], true], [['consultant'], false]]);
    const before = s.events('nus').length;
    const out = await s.ok('PATCH', at, admin, {
      kinds: [{ kindId: 'village', name: 'Village check', usualReviewer: 'The village', withholdsContext: true }],
      helps: [{ kindId: 'village', itemId: lib.notes.itemId, linked: true }],
      shows: [{ kindId: 'village', what: 'bibleText', shown: true }, { kindId: 'record', what: 'terms', shown: false }, { kindId: 'peer', what: 'notes', shown: false, from: 'record' }],
      stepLinks: [{ stepId: steps[1].stepId, allowed: true }]
    });
    expect(s.events('nus').slice(before).map((e) => e.type)).toEqual(['v1.ReviewKindDefined', 'v1.CheckHelpSet', 'v1.CheckShowsSet', 'v1.CheckShowsSet', 'v1.CheckShowsSet', 'v1.FlowStepLinksSet']);
    expect(out).toMatchObject({ changed: true, events: 6 });
    const village = out.settings.checks.find((c: any) => c.kindId === 'village');
    expect(village).toMatchObject({
      name: 'Village check', usualReviewer: 'The village', withholdsContext: true, inFlow: false, helps: [{ itemId: lib.notes.itemId }],
      // It withholds context, so it shows nothing but what was turned on.
      shows: { bibleText: true, bibleAudio: false, notes: false }
    });
    expect(out.settings.recording.shows).toMatchObject({ terms: false, bibleText: true });
    expect(out.settings.flow.steps[1].links).toBe(true);
    // Each part is written only when it differs.
    expect(await s.ok('PATCH', at, admin, {
      kinds: [{ kindId: 'village', name: 'Village check' }], helps: [{ kindId: 'village', itemId: lib.notes.itemId, linked: true }],
      shows: [{ kindId: 'record', what: 'terms', shown: false }], stepLinks: [{ stepId: steps[1].stepId, allowed: true }]
    })).toMatchObject({ changed: false, events: 0 });
    // A shipped check renamed is the language's own from then on.
    expect((await s.ok('PATCH', at, admin, { kinds: [{ kindId: 'peer', name: 'Team check' }] })).settings.checks.find((c: any) => c.kindId === 'peer'))
      .toMatchObject({ name: 'Team check', usualReviewer: 'Another translator' });

    expect((await s.call('PATCH', at, admin, { helps: [{ kindId: 'nobody', itemId: lib.notes.itemId, linked: true }] })).body).toEqual({ code: 'no_check', error: 'This language has no check "nobody".' });
    expect((await s.call('PATCH', at, admin, { helps: [{ kindId: 'peer', linked: true }] })).body.code).toBe('bad_request');
    expect((await s.call('PATCH', at, admin, { helps: [{ kindId: 'peer', itemId: lib.flow.itemId, linked: true }] })).body.code).toBe('wrong_kind');
    expect((await s.call('PATCH', at, admin, { helps: [{ kindId: 'peer', materialId: 'none', linked: true }] })).body.code).toBe('no_material');
    expect((await s.call('PATCH', at, admin, { shows: [{ kindId: 'peer', what: 'terms', shown: false, from: 'record' }] })).body.code).toBe('bad_request');
    expect((await s.call('PATCH', at, admin, { stepLinks: [{ stepId: 'no-step', allowed: true }] })).body.code).toBe('no_step');
    expect((await s.call('PATCH', at, admin, { kinds: [{ kindId: 'record', name: 'Record' }] })).body.code).toBe('bad_request');
  });
});

describe('D. reference material', () => {
  it('chooses the language a team\'s reference material is in, and which library items the team is offered', async () => {
    const s = setup();
    const admin = await s.token('admin', { scopes: ALL });
    const lib = await library(s, admin);
    const at = '/languages/din/reference';
    const before = s.events('din').length;
    const out = await s.ok('PATCH', at, admin, { language: 'fra', alsoLanguages: { add: ['arb'] }, items: [{ itemId: lib.notes.itemId, state: 'recommended' }] });
    expect(s.events('din').slice(before).map((e) => e.type)).toEqual(['v1.ReferenceLanguageSet', 'v1.ReferenceLanguageAdded', 'v1.ReferenceSet']);
    expect(out).toMatchObject({
      changed: true, events: 3,
      settings: { reference: { language: 'fra', alsoLanguages: ['arb'], items: [{ itemId: lib.notes.itemId, organization: false, language: 'recommended', offered: true }] } }
    });
    expect(await s.ok('PATCH', at, admin, { language: 'fra', alsoLanguages: { add: ['arb'] }, items: [{ itemId: lib.notes.itemId, state: 'recommended' }] })).toMatchObject({ changed: false, events: 0 });
    // The organization recommends it to every language, and this language hides it.
    await s.ok('PATCH', `/library/${lib.notes.itemId}`, admin, { recommended: true });
    expect((await s.ok('GET', '/languages/nus/settings', admin)).reference.items).toEqual([{ itemId: lib.notes.itemId, organization: true, language: 'inherit', offered: true }]);
    const hidden = await s.ok('PATCH', at, admin, { alsoLanguages: { remove: ['arb'] }, items: [{ itemId: lib.notes.itemId, state: 'hidden' }] });
    expect(hidden.settings.reference).toMatchObject({ alsoLanguages: [], items: [{ itemId: lib.notes.itemId, organization: true, language: 'hidden', offered: false }] });
    expect((await s.call('PATCH', at, admin, { items: [{ itemId: lib.flow.itemId, state: 'hidden' }] })).body.code).toBe('wrong_kind');
    expect((await s.call('PATCH', at, admin, { language: 'French' })).body.code).toBe('bad_request');
  });

  it('places reference material on one passage, whose id holds slashes, and hides it there', async () => {
    const s = setup();
    const admin = await s.token('admin', { scopes: ALL });
    const lib = await library(s, admin);
    const { languageId, unitId } = await shilluk(s, admin, lib, ['RUT']);
    const passage = unitId('Ruth stays');
    expect(passage).toContain('/');
    const at = `/languages/${languageId}/reference/passages/${passage}`;
    expect(await s.ok('GET', at, admin)).toEqual({ unitId: passage, items: [] });
    const placed = await s.ok('PATCH', at, admin, { items: [{ itemId: lib.notes.itemId, linked: true }] });
    expect(placed).toEqual({ changed: true, events: 1, reference: { unitId: passage, items: [{ itemId: lib.notes.itemId, linked: true }] } });
    expect(s.events(languageId).at(-1)).toMatchObject({ type: 'v1.PassageReferenceLinked', payload: { unitId: passage, itemId: lib.notes.itemId, linked: true } });
    expect(await s.ok('PATCH', at, admin, { items: [{ itemId: lib.notes.itemId, linked: true }] })).toMatchObject({ changed: false, events: 0 });
    // The id URL-encoded is the same passage.
    const encoded = `/languages/${languageId}/reference/passages/${encodeURIComponent(passage)}`;
    expect((await s.ok('PATCH', encoded, admin, { items: [{ itemId: lib.notes.itemId, linked: false }] })).reference.items).toEqual([{ itemId: lib.notes.itemId, linked: false }]);
    expect((await s.ok('GET', encoded, admin)).items).toEqual([{ itemId: lib.notes.itemId, linked: false }]);
    expect((await s.call('GET', `/languages/${languageId}/reference/passages/no/such/passage`, admin)).body.code).toBe('no_passage');
    expect((await s.call('PATCH', at, admin, { items: [] })).body.code).toBe('bad_request');
  });

  it('writes a language\'s own material, and holds a translator\'s token to what a translator writes in the app', async () => {
    const s = setup();
    const admin = await s.token('admin', { scopes: ALL });
    const tr = await s.token('tr', { scopes: ['manage:reference'] });
    const at = '/languages/din/materials';
    const note = await s.ok('POST', at, admin, { kind: 'note', title: 'About Luke', unitId: 'd1', fields: [{ fieldId: 'body', text: 'Luke was a doctor.' }] }, 'luke-note');
    expect(note).toMatchObject({
      changed: true, events: 2,
      material: { kind: 'note', title: 'About Luke', unitId: 'd1', kindId: null, locked: false, createdBy: 'admin', fields: [{ fieldId: 'body', text: 'Luke was a doctor.', audio: false }] }
    });
    const materialId = note.material.materialId as string;
    expect(materialId).toMatch(/^note-[0-9a-f]{20}$/);
    expect(await s.ok('POST', at, admin, { kind: 'note', title: 'About Luke', unitId: 'd1', fields: [{ fieldId: 'body', text: 'Luke was a doctor.' }] }, 'luke-note')).toMatchObject({ changed: false, events: 0, material: { materialId } });
    expect((await s.ok('GET', '/languages/din/settings', admin)).materials.map((m: any) => m.materialId)).toEqual([materialId]);

    // A translator writes the questions of a check, and no other kind of material.
    const questions = await s.ok('POST', at, tr, { kind: 'questions', title: 'Peer questions', kindId: 'peer', fields: [{ fieldId: 'q1', text: 'Who is speaking?' }] });
    expect(questions.material).toMatchObject({ kind: 'questions', kindId: 'peer', unitId: null, createdBy: 'tr' });
    const refused = await s.call('POST', at, tr, { kind: 'note', title: 'Mine' });
    expect([refused.status, refused.body.code]).toEqual([403, 'privilege']);
    expect(refused.body.error).toMatch(/cannot make this change in the app/);
    // A translator fills a material's text, until someone who manages reference material locks it.
    expect((await s.ok('PATCH', `${at}/${materialId}`, tr, { fields: [{ fieldId: 'body', text: 'Luke was a doctor, and wrote Acts.' }] })).material.fields[0].text).toBe('Luke was a doctor, and wrote Acts.');
    expect((await s.call('PATCH', `${at}/${materialId}`, tr, { locked: true })).body.code).toBe('privilege');
    expect(await s.ok('PATCH', `${at}/${materialId}`, admin, { locked: true })).toMatchObject({ changed: true, events: 1, material: { locked: true } });
    expect((await s.call('PATCH', `${at}/${materialId}`, tr, { fields: [{ fieldId: 'body', text: 'Mine now.' }] })).body)
      .toEqual({ code: 'locked', error: 'This material is locked: only people who manage reference material can change it.' });
    expect((await s.ok('PATCH', `${at}/${materialId}`, admin, { fields: [{ fieldId: 'body', text: 'Luke wrote Acts.' }] })).material.fields[0].text).toBe('Luke wrote Acts.');
    // The questions go on their check.
    const onCheck = await s.ok('PATCH', '/languages/din/checks', admin, { helps: [{ kindId: 'peer', materialId: questions.material.materialId, linked: true }] });
    expect(onCheck.settings.checks.find((c: any) => c.kindId === 'peer').helps).toEqual([{ materialId: questions.material.materialId }]);

    expect((await s.call('PATCH', `${at}/none`, admin, { locked: true })).body.code).toBe('no_material');
    expect((await s.call('POST', at, admin, { kind: 'note', title: 'T', unitId: 'nowhere' })).body.code).toBe('no_passage');
    expect((await s.call('POST', at, admin, { kind: 'questions', title: 'T', kindId: 'nobody' })).body.code).toBe('no_check');
  });
});

describe('E. key words', () => {
  it('adds a key word to a language and the ways its team says it, as a translator does in the app', async () => {
    const s = setup();
    const tr = await s.token('tr', { scopes: ['manage:key_words'] });
    const at = '/languages/din/key-words';
    const body = { term: 'grace', meaning: 'Undeserved favour', unitIds: ['d1'], way: 'dhueeŋ', context: 'When God gives', note: 'From the workshop' };
    const added = await s.ok('POST', at, tr, body, 'grace-1');
    expect(added).toMatchObject({
      changed: true, events: 3,
      keyWord: {
        term: 'grace', meaning: 'Undeserved favour', unitIds: ['d1'], ways: [{ way: 'dhueeŋ', context: 'When God gives' }], recordings: 0,
        notes: [{ text: 'From the workshop', by: 'tr' }], values: [], items: [], links: []
      }
    });
    const termId = added.keyWord.termId as string;
    expect(termId).toMatch(/^kt-[0-9a-f]{20}$/);
    expect(s.events('din').slice(-3).map((e) => [e.type, e.actorId])).toEqual([['v1.KeyTermDefined', 'tr'], ['v1.KeyTermRenderingAdded', 'tr'], ['v1.KeyTermAdjusted', 'tr']]);
    // The same request with the same key is the same word.
    expect(await s.ok('POST', at, tr, body, 'grace-1')).toMatchObject({ changed: false, events: 0, keyWord: { termId } });

    const changed = await s.ok('PATCH', `${at}/${termId}`, tr, {
      ways: [{ way: 'dhueeŋ', context: 'When God gives' }, { way: 'path' }], note: 'A second way',
      values: [{ fieldId: 'status', value: 'preferred' }, { fieldId: 'properNoun', value: 'no' }, { fieldId: 'definition', value: 'Favour nobody earned' }],
      items: [{ fieldId: 'otherForms', item: 'graces', on: true }]
    });
    // The way it has already is not added again.
    expect(s.events('din').slice(-6).map((e) => e.type)).toEqual(['v1.KeyTermRenderingAdded', 'v1.KeyTermAdjusted', 'v1.KeyTermValueSet', 'v1.KeyTermValueSet', 'v1.KeyTermValueSet', 'v1.KeyTermItemSet']);
    expect(changed).toMatchObject({
      changed: true, events: 6,
      keyWord: {
        meaning: 'Favour nobody earned', ways: [{ way: 'dhueeŋ' }, { way: 'path', context: '' }], notes: [{ text: 'From the workshop' }, { text: 'A second way' }],
        values: [{ fieldId: 'definition', value: 'Favour nobody earned' }, { fieldId: 'properNoun', value: 'no' }, { fieldId: 'status', value: 'preferred' }],
        items: [{ fieldId: 'otherForms', items: ['graces'] }]
      }
    });
    expect(await s.ok('PATCH', `${at}/${termId}`, tr, { ways: [{ way: 'path' }], values: [{ fieldId: 'status', value: 'preferred' }], items: [{ fieldId: 'otherForms', item: 'graces', on: true }] }))
      .toMatchObject({ changed: false, events: 0 });
    // A note alone is a note on the word.
    expect((await s.ok('PATCH', `${at}/${termId}`, tr, { note: 'Checked with the elders' })).keyWord.notes).toHaveLength(3);
    expect((await s.ok('GET', `${at}/${termId}`, tr)).ways).toHaveLength(2);

    const bad = (b: unknown) => s.call('PATCH', `${at}/${termId}`, tr, b);
    expect((await bad({ values: [{ fieldId: 'status', value: 'maybe' }] })).body).toEqual({ code: 'bad_request', error: '"status" must be one of preferred, inUse, doNotUse, or empty.' });
    expect((await bad({ values: [{ fieldId: 'otherForms', value: 'graces' }] })).body.code).toBe('wrong_field');
    expect((await bad({ items: [{ fieldId: 'definition', item: 'x', on: true }] })).body.code).toBe('wrong_field');
    expect((await bad({ values: [{ fieldId: 'colour', value: 'red' }] })).body.code).toBe('no_field');
    expect((await s.call('PATCH', `${at}/kt-none`, tr, { note: 'x' })).body).toEqual({ code: 'no_key_word', error: 'This language has no key word "kt-none".' });
    expect((await s.call('GET', `${at}/kt-none`, tr)).body.code).toBe('no_key_word');
    expect((await s.call('POST', at, tr, { term: 'mercy', context: 'alone' })).body.error).toBe('"context" goes with "way".');
    expect((await s.call('POST', at, tr, { term: 'mercy', unitIds: ['nowhere'] })).body.code).toBe('no_passage');
  });

  it('says a way instead of an older one, and the passages it names show a key mark until recorded again', async () => {
    // docs/decisions/2026-12-02-key-word-change-flags.md
    const s = setup();
    const tr = await s.token('tr', { scopes: ['manage:key_words', 'read'] });
    const at = '/languages/din/key-words';
    const added = await s.ok('POST', at, tr, { term: 'kingdom', way: 'baai' });
    const termId = added.keyWord.termId as string;
    const old = added.keyWord.ways[0].wayId as string;
    const bad = (b: unknown) => s.call('PATCH', `${at}/${termId}`, tr, b);
    expect((await bad({ ways: [{ way: 'ciɛɛŋ', insteadOf: 'rendering:none' }] })).body.code).toBe('no_way');
    expect((await bad({ ways: [{ way: 'ciɛɛŋ', unitIds: ['d1'] }] })).body.error).toBe('"unitIds" goes with "insteadOf".');
    expect((await bad({ ways: [{ way: 'ciɛɛŋ', insteadOf: old, unitIds: ['nowhere'] }] })).body.code).toBe('no_passage');
    expect((await bad({ ways: [{ way: 'baai', insteadOf: old }] })).body.error).toBe('A way cannot be said instead of itself.');

    const changed = await s.ok('PATCH', `${at}/${termId}`, tr, { ways: [{ way: 'ciɛɛŋ', insteadOf: old, unitIds: ['d1'] }], note: 'Rule, not a place' });
    expect(s.events('din').slice(-3).map((e) => e.type)).toEqual(['v1.KeyTermRenderingAdded', 'v1.KeyTermAdjusted', 'v1.KeyTermWordReplaced']);
    const now = changed.keyWord.ways.find((w: any) => w.way === 'ciɛɛŋ');
    expect(now.insteadOf).toEqual([old]);
    expect(changed.keyWord.ways.find((w: any) => w.wayId === old).insteadOf).toEqual([]);

    const d1 = await s.ok('GET', '/languages/din/passages/d1', tr);
    expect(d1.keyWordFlags).toMatchObject([{ termId, term: 'kingdom', versionN: 1, wordId: now.wayId, word: 'ciɛɛŋ', replacedWordId: old, replacedWord: 'baai' }]);
    expect((await s.ok('GET', '/languages/din/passages/d2', tr)).keyWordFlags).toEqual([]);
    // Saying it again changes nothing.
    expect(await s.ok('PATCH', `${at}/${termId}`, tr, { ways: [{ way: 'ciɛɛŋ', insteadOf: old, unitIds: ['d1'] }] })).toMatchObject({ changed: false, events: 0 });
  });

  it('lists a language\'s key words a page at a time, with the fields its words have', async () => {
    const s = setup();
    const tr = await s.token('tr', { scopes: ['manage:key_words'] });
    for (const term of ['mercy', 'grace', 'altar']) await s.ok('POST', '/languages/din/key-words', tr, { term });
    const first = await s.ok('GET', '/languages/din/key-words?limit=2', tr);
    expect(first.keyWords.map((k: any) => k.term)).toEqual(['altar', 'grace']);
    expect(first.nextAfter).toBe('2');
    expect(first.fields.map((f: any) => f.fieldId)).toEqual(['recording', 'definition', 'picture', 'properNoun', 'status', 'otherForms', 'notes', 'linkNotes', 'history']);
    const second = await s.ok('GET', `/languages/din/key-words?limit=2&after=${first.nextAfter}`, tr);
    expect([second.keyWords.map((k: any) => k.term), second.nextAfter]).toEqual([['mercy'], null]);
    expect((await s.call('GET', '/languages/din/key-words?limit=0', tr)).body.code).toBe('bad_request');
    // Another language's words are its own.
    expect((await s.ok('GET', '/languages/nus/key-words', tr)).keyWords).toEqual([]);
  });

  it('adds fields to every language\'s key words and to one language\'s, and says which fields show', async () => {
    const s = setup();
    const admin = await s.token('admin', { scopes: ALL });
    const before = s.events('_org').length;
    const org = await s.ok('PATCH', '/key-word-fields', admin, {
      add: [{ fieldId: 'domain', name: 'Domain', kind: 'choice', options: [{ optionId: 'worship', label: 'Worship' }, { label: 'Daily life' }] }],
      show: [{ fieldId: 'properNoun', shown: false }]
    });
    expect(s.events('_org').slice(before).map((e) => e.type)).toEqual(['v1.OrgKeyTermFieldDefined', 'v1.OrgKeyTermFieldOptionSet', 'v1.OrgKeyTermFieldOptionSet', 'v1.OrgKeyTermFieldShown']);
    expect(org).toMatchObject({ changed: true, events: 4 });
    const field = (out: any, fieldId: string) => out.fields.find((f: any) => f.fieldId === fieldId);
    expect(field(org, 'domain')).toEqual({
      fieldId: 'domain', name: 'Domain', kind: 'choice', source: 'organization', shown: true, shownBy: 'default', options: [{ optionId: 'worship', label: 'Worship' }, { optionId: 'o2', label: 'Daily life' }]
    });
    expect(field(org, 'properNoun')).toMatchObject({ shown: false, shownBy: 'organization' });
    expect((await s.call('PATCH', '/key-word-fields', admin, { add: [{ fieldId: 'domain', name: 'Domain', kind: 'text' }] })).body.code).toBe('field_exists');
    expect((await s.call('PATCH', '/key-word-fields', admin, { add: [{ fieldId: 'status', name: 'Status', kind: 'text' }] })).body.error).toBe('"status" cannot be a field\'s id.');
    const renamed = await s.ok('PATCH', '/key-word-fields', admin, {
      rename: [{ fieldId: 'domain', name: 'Area of life' }], options: [{ fieldId: 'domain', optionId: 'worship', label: 'Worship', removed: true }, { fieldId: 'domain', label: 'Farming' }]
    });
    expect(renamed.events).toBe(3);
    expect(field(renamed, 'domain')).toMatchObject({ name: 'Area of life', options: [{ optionId: 'o2', label: 'Daily life' }, { label: 'Farming' }] });
    expect(await s.ok('PATCH', '/key-word-fields', admin, { rename: [{ fieldId: 'domain', name: 'Area of life' }], show: [{ fieldId: 'properNoun', shown: false }] })).toMatchObject({ changed: false, events: 0 });
    expect((await s.ok('GET', '/key-words', admin)).fields.map((f: any) => f.fieldId)).toContain('domain');

    // Dinka adds two fields of its own, shows the proper noun field again, and hides the organization's new one.
    const own = await s.ok('PATCH', '/languages/din/key-word-fields', admin, {
      add: [{ name: 'Seen with', kind: 'words' }, { fieldId: 'tone', name: 'Tone', kind: 'text' }],
      show: [{ fieldId: 'properNoun', state: 'shown' }, { fieldId: 'domain', state: 'hidden' }]
    }, 'dinka-fields');
    expect(own).toMatchObject({ changed: true, events: 4 });
    expect(field(own, 'tone')).toMatchObject({ source: 'language', kind: 'text', shown: true });
    expect(field(own, 'properNoun')).toMatchObject({ shown: true, shownBy: 'language' });
    expect(field(own, 'domain')).toMatchObject({ shown: false, shownBy: 'language', source: 'organization' });
    const seenWith = own.fields.find((f: any) => f.name === 'Seen with').fieldId as string;
    expect(seenWith).toMatch(/^f-[0-9a-f]{12}-0$/);
    // The organization's fields change at the organization, and Nuer has none of Dinka's.
    expect((await s.call('PATCH', '/languages/din/key-word-fields', admin, { rename: [{ fieldId: 'domain', name: 'Mine' }] })).body.code).toBe('no_field');
    const nuer = (await s.ok('GET', '/languages/nus/key-words', admin)).fields;
    expect(nuer.map((f: any) => f.fieldId)).toContain('domain');
    expect(nuer.map((f: any) => f.fieldId)).not.toContain('tone');

    // A word takes one of a field's choices, and links to another word of its language.
    const grace = (await s.ok('POST', '/languages/din/key-words', admin, { term: 'grace' })).keyWord.termId;
    const mercy = (await s.ok('POST', '/languages/din/key-words', admin, { term: 'mercy' })).keyWord.termId;
    const filled = await s.ok('PATCH', `/languages/din/key-words/${grace}`, admin, { values: [{ fieldId: 'domain', value: 'o2' }, { fieldId: 'tone', value: 'low' }], items: [{ fieldId: seenWith, item: mercy, on: true }] });
    expect(filled.keyWord).toMatchObject({ values: [{ fieldId: 'domain', value: 'o2' }, { fieldId: 'tone', value: 'low' }], items: [{ fieldId: seenWith, items: [mercy] }] });
    expect((await s.call('PATCH', `/languages/din/key-words/${grace}`, admin, { values: [{ fieldId: 'domain', value: 'worship' }] })).body.code).toBe('bad_request');
    expect((await s.call('PATCH', `/languages/din/key-words/${grace}`, admin, { items: [{ fieldId: seenWith, item: 'kt-none', on: true }] })).body.code).toBe('no_key_word');
    // A translator fills key words, and does not change their fields.
    const tr = await s.token('tr', { scopes: ['manage:key_words'] });
    expect((await s.call('PATCH', '/languages/din/key-word-fields', tr, { add: [{ name: 'Mine', kind: 'text' }] })).body.code).toBe('privilege');
  });

  it('keeps the key words the organization shares, links them across languages, and links a language\'s word to them', async () => {
    const s = setup();
    const admin = await s.token('admin', { scopes: ALL });
    const grace = (await s.ok('POST', '/key-words', admin, { language: 'eng', term: ' grace ', meaning: 'Undeserved favour' }, 'shared-grace')).keyWord;
    expect(grace).toMatchObject({ language: 'eng', term: 'grace', meaning: 'Undeserved favour', archived: false, links: [] });
    expect(grace.termId).toMatch(/^sk-[0-9a-f]{20}$/);
    expect(await s.ok('POST', '/key-words', admin, { language: 'eng', term: 'grace', meaning: 'Undeserved favour' }, 'shared-grace')).toMatchObject({ changed: false, events: 0, keyWord: { termId: grace.termId } });
    const gracia = (await s.ok('POST', '/key-words', admin, { language: 'spa', term: 'gracia' })).keyWord;
    const favour = (await s.ok('POST', '/key-words', admin, { language: 'eng', term: 'favour' })).keyWord;

    const at = `/key-words/${grace.termId}`;
    const linked = await s.ok('PATCH', at, admin, { links: [{ termId: gracia.termId, linked: true }], linkNotes: [{ termId: gracia.termId, text: 'The same word in the Reina-Valera' }] });
    expect(linked).toMatchObject({ changed: true, events: 2, keyWord: { links: [{ termId: gracia.termId, notes: [{ text: 'The same word in the Reina-Valera', by: 'admin' }] }] } });
    expect(s.events('_org').slice(-2).map((e) => e.type)).toEqual(['v1.OrgKeyTermLinked', 'v1.OrgKeyTermLinkNoted']);
    // A link is one link, seen from both words.
    const all = (await s.ok('GET', '/key-words', admin)).keyWords;
    expect(all.find((k: any) => k.termId === gracia.termId).links.map((l: any) => l.termId)).toEqual([grace.termId]);
    expect(await s.ok('PATCH', at, admin, { links: [{ termId: gracia.termId, linked: true }] })).toMatchObject({ changed: false, events: 0 });
    expect((await s.call('PATCH', at, admin, { links: [{ termId: favour.termId, linked: true }] })).body).toEqual({ code: 'same_language', error: 'A link joins two shared words in two languages.' });
    expect((await s.call('PATCH', at, admin, { linkNotes: [{ termId: favour.termId, text: 'Why not?' }] })).body.code).toBe('not_linked');
    expect((await s.call('PATCH', at, admin, { links: [{ termId: 'sk-none', linked: true }] })).body.code).toBe('no_key_word');
    expect(await s.ok('PATCH', `/key-words/${favour.termId}`, admin, { term: 'favor', meaning: 'Kindness', archived: true })).toMatchObject({ changed: true, events: 2, keyWord: { term: 'favor', meaning: 'Kindness', archived: true } });

    // A language's word links to a shared word, with a note on the link.
    const word = (await s.ok('POST', '/languages/din/key-words', admin, { term: 'dhueeŋ' })).keyWord.termId;
    const tied = await s.ok('PATCH', `/languages/din/key-words/${word}`, admin, { links: [{ sharedTermId: grace.termId, linked: true }], linkNotes: [{ sharedTermId: grace.termId, text: 'Used in Luke 1' }] });
    expect(tied.keyWord.links).toMatchObject([{ sharedTermId: grace.termId, notes: [{ text: 'Used in Luke 1', by: 'admin' }] }]);
    expect((await s.call('PATCH', `/languages/din/key-words/${word}`, admin, { links: [{ sharedTermId: 'sk-none', linked: true }] })).body.code).toBe('no_key_word');
    expect((await s.call('PATCH', `/languages/din/key-words/${word}`, admin, { linkNotes: [{ sharedTermId: gracia.termId, text: 'x' }] })).body.code).toBe('not_linked');
    expect((await s.ok('PATCH', `/languages/din/key-words/${word}`, admin, { links: [{ sharedTermId: grace.termId, linked: false }] })).keyWord.links).toEqual([]);

    // A token for one language reads the shared words, changes its own language's, and leaves the shared ones alone.
    const dinkaOnly = await s.token('admin', { scopes: ['manage:key_words'], languageIds: ['din'] });
    expect((await s.ok('GET', '/key-words', dinkaOnly)).keyWords).toHaveLength(3);
    expect((await s.ok('PATCH', `/languages/din/key-words/${word}`, dinkaOnly, { links: [{ sharedTermId: grace.termId, linked: true }] })).changed).toBe(true);
    expect((await s.call('POST', '/key-words', dinkaOnly, { language: 'eng', term: 'mercy' })).body.code).toBe('reach');
    expect((await s.call('POST', '/languages/nus/key-words', dinkaOnly, { term: 'mercy' })).body).toEqual({ code: 'no_language', error: 'This token cannot open that language.' });
  });
});

describe('what holds for every change', () => {
  it('does no more than its person can do in the app today, whatever the token was given', async () => {
    const s = setup();
    // A second admin makes a token for everything.
    s.log.add('_org', 'v1.MemberAdded', { profileId: 'boss', roleId: 'org_admin', scope: { level: 'org' } });
    s.store.orgs.set('boss', [ORG]);
    const boss = await s.token('boss', { scopes: ALL });
    expect((await s.ok('PATCH', '/languages/din', boss, { name: 'Dinka Bor' })).changed).toBe(true);
    // Then they become a translator: the token keeps its scopes, and does a translator's work only.
    s.log.add('_org', 'v1.MemberAdded', { profileId: 'boss', roleId: 'translator', scope: { level: 'org' } });
    const refused = await s.call('PATCH', '/languages/din', boss, { name: 'Jieng' });
    expect(refused.status).toBe(403);
    expect(refused.body).toEqual({ code: 'privilege', error: 'The person this token belongs to cannot make this change in the app in this language (it needs manage_structure), so the token cannot.' });
    expect((await s.ok('GET', '/languages/din/settings', boss)).can).toEqual({ languages: false, templates: false, flows: false, reference: true, keyWords: true });
    expect((await s.ok('POST', '/languages/din/key-words', boss, { term: 'grace' })).changed).toBe(true);
    // Then they leave: the token does nothing more.
    s.log.add('_org', 'v1.MemberRemoved', { profileId: 'boss', scope: { level: 'org' } });
    const gone = await s.call('POST', '/languages/din/key-words', boss, { term: 'mercy' });
    expect([gone.status, gone.body]).toEqual([403, { code: 'refused', error: 'The person this token belongs to is no longer in the organization.' }]);
    expect(s.events('din').filter((e) => e.type === 'v1.KeyTermDefined')).toHaveLength(1);
  });

  it('reaches only the languages its token names', async () => {
    const s = setup();
    const admin = await s.token('admin', { scopes: ALL });
    const lib = await library(s, admin);
    const dinkaOnly = await s.token('admin', { scopes: ALL, languageIds: ['din'] });
    // Its own language: everything a language holds.
    expect((await s.ok('PATCH', '/languages/din', dinkaOnly, { name: 'Dinka Bor' })).changed).toBe(true);
    expect((await s.ok('PUT', '/languages/din/flow', dinkaOnly, { itemId: lib.flow.itemId })).changed).toBe(true);
    expect((await s.ok('PATCH', '/languages/din/reference', dinkaOnly, { items: [{ itemId: lib.notes.itemId, state: 'recommended' }] })).changed).toBe(true);
    // Another language is not there for it, to read or to change.
    for (const [method, at, body] of [
      ['GET', '/languages/nus/settings', undefined], ['GET', '/languages/nus/key-words', undefined], ['PATCH', '/languages/nus', { name: 'Naath' }],
      ['PUT', '/languages/nus/flow', { steps: [] }], ['PATCH', '/languages/nus/checks', { kinds: [{ kindId: 'x', name: 'X' }] }]
    ] as const) {
      const r = await s.call(method, at, dinkaOnly, body);
      expect([r.status, r.body.code], `${method} ${at}`).toEqual([404, 'no_language']);
    }
    // What every language shares needs a token that reaches every language.
    for (const [method, at, body] of [
      ['POST', '/languages', { name: 'Shilluk', code: 'shk', template: { itemId: lib.template.itemId } }], ['POST', '/clusters', { name: 'Nile', languageIds: ['din'] }],
      ['PATCH', `/library/${lib.notes.itemId}`, { recommended: true }], ['PATCH', '/key-word-fields', { show: [{ fieldId: 'status', shown: false }] }]
    ] as const) {
      const r = await s.call(method, at, dinkaOnly, body);
      expect([r.status, r.body.code], `${method} ${at}`).toEqual([403, 'reach']);
    }
    expect(s.events('nus').every((e) => !e.deviceId.startsWith('api-'))).toBe(true);
  });

  it('writes a large change a page at a time, says when it stopped part way, and finishes with the same key', async () => {
    const s = setup();
    const admin = await s.token('admin', { scopes: ALL });
    const lib = await library(s, admin);
    // Six long books, a passage for each chapter: 406 chapters and 6 books.
    const big = {
      format: 'template@2', name: 'Long books', description: '', structure: 'bible', levels: [{ name: 'Book' }, { name: 'Chapter' }],
      bible: { versification: lib.numbering.current, books: ['GEN', 'EXO', 'PSA', 'ISA', 'JER', 'EZK'].map((book) => ({ book, name: book, divide: 'chapters', part: 'Chapter' })) }
    };
    const item = (await s.ok('POST', '/library', admin, { kind: 'template', name: 'Long books', document: big })).item;
    const body = { name: 'Shilluk', code: 'shk', template: { itemId: item.itemId } };
    // The database answers the organization's page and the language's first page, then stops answering.
    const calls = s.appends.length;
    s.failAppendsAfter(calls + 2, new Error('connection lost'));
    const stopped = await s.call('POST', '/languages', admin, body);
    expect([stopped.status, stopped.body.code]).toEqual([502, 'partly_written']);
    expect(stopped.body.error).toMatch(/^Part of this change is written \(401 events\), and the rest is not: the server could not answer just now\. Send the same request again with "Idempotency-Key: auto-[0-9a-f-]{36}" to finish it\. Nothing is written twice\.$/);
    const key = /Idempotency-Key: (auto-[0-9a-f-]{36})/.exec(stopped.body.error)![1]!;
    const languageId = (s.events('_org').at(-1)!.payload as { languageId: string }).languageId;
    expect(s.events(languageId)).toHaveLength(EVENTS_PER_APPEND);

    s.appendsWork();
    const finished = await s.ok('POST', '/languages', admin, body, key);
    // TemplateSelected, 412 units and the flow with no steps: 414 events in the language, of which 400 were there.
    expect(finished).toMatchObject({ changed: true, events: 14, settings: { languageId, template: { passages: 412 } } });
    expect(s.events(languageId)).toHaveLength(414);
    expect(new Set(s.events(languageId).map((e) => e.id)).size).toBe(414);
    expect(s.appends.slice(calls).map((page) => page.length)).toEqual([1, EVENTS_PER_APPEND, 14]);
    // And once more: nothing.
    expect(await s.ok('POST', '/languages', admin, body, key)).toMatchObject({ changed: false, events: 0 });

    // A later page the database refuses is also part way, with its reason.
    const again = { name: 'Anuak', code: 'anu', template: { itemId: item.itemId } };
    s.failAppendsAfter(s.appends.length + 2, new DatabaseRefusal('42501', 'this token is unknown, revoked or expired'));
    const revoked = await s.call('POST', '/languages', admin, again, 'anuak-1');
    expect([revoked.status, revoked.body.code]).toEqual([401, 'partly_written']);
    expect(revoked.body.error).toContain('This token was revoked or has expired.');
  });

  it('writes nothing when the database refuses the first page, and says why', async () => {
    const s = setup();
    const admin = await s.token('admin', { scopes: ALL });
    const before = s.events('_org').length;
    // Revoked between the Worker's look and the database's: the database is the one that decides.
    s.failAppendsAfter(0, new DatabaseRefusal('42501', 'this token is unknown, revoked or expired'));
    const revoked = await s.call('PATCH', '/languages/din', admin, { name: 'Dinka Bor' });
    expect([revoked.status, revoked.body]).toEqual([401, { code: 'revoked', error: 'This token was revoked or has expired.' }]);
    s.failAppendsAfter(0, new Error('connection lost'));
    expect((await s.call('PATCH', '/languages/din', admin, { name: 'Dinka Bor' })).status).toBe(502);
    expect(s.events('_org')).toHaveLength(before);
    s.appendsWork();

    // The database's own reasons come back as the API's codes.
    const said = async (reason: string) => {
      const answer = await runAdmin({
        orgState: async () => foldOrg(s.events('_org')),
        records: (id) => (s.agent as unknown as { deps: { records(id: string): ReturnType<AdminDeps['records']> } }).deps.records(id),
        appendForToken: async (_t, events) => events.map((e, i) => ({ id: e.id, accepted: false, serverSeq: null, reason: i === 0 ? reason : 'not written: another event of this change was refused' })),
        putDocument: s.doors.putDocument, putDocuments: s.doors.putDocuments, documents: s.doors.documents, now: () => T0 + 10_000_000, allowWrite: () => true, allowDocuments: () => true
      }, { tokenId: 'tok1', orgId: ORG, profileId: 'admin', scopes: ALL, languageIds: null } as Grant, {
        op: 'updateLanguage', params: { languageId: 'din' }, query: {}, body: { name: 'Dinka Bor', country: 'SS' }, idempotencyKey: null
      });
      return answer.ok ? null : [answer.status, answer.code];
    };
    expect(await said('may not emit: this account has written 20000 events today')).toEqual([429, 'daily_limit']);
    expect(await said('invalid payload: name too long')).toEqual([400, 'invalid']);
    expect(await said('may not emit v1.LanguageRenamed: the token needs the manage:languages scope')).toEqual([403, 'scope']);
    expect(await said('may not emit v1.LanguageRenamed: the token does not reach this language')).toEqual([403, 'reach']);
    expect(await said('may not emit v1.LanguageRenamed')).toEqual([403, 'refused']);
  });

  it('counts a token\'s writes and the documents it stores, each hour', async () => {
    const s = setup();
    const admin = await s.token('admin', { scopes: ALL });
    const note = (n: number) => ({ format: 'material@1', kind: 'document', title: `Note ${n}`, body: `Text ${n}` });
    for (let page = 0; page < DOCUMENTS_PER_HOUR / 200; page += 1) {
      const r = await s.call('POST', '/library/documents', admin, { documents: Array.from({ length: 200 }, (_, i) => note(page * 200 + i)) });
      expect(r.status, `page ${page}`).toBe(200);
    }
    // The next one is refused before it is stored, on its own or with others.
    const over = await s.call('POST', '/library', admin, { kind: 'material', name: 'One more', document: { format: 'material@1', kind: 'document', title: 'One more', body: 'Text' } });
    expect([over.status, over.body.code]).toEqual([429, 'rate_limited']);
    expect((await s.call('POST', '/library/documents', admin, { documents: [note(-1)] })).body.code).toBe('rate_limited');
    expect(s.documents.size).toBe(DOCUMENTS_PER_HOUR);
    // An hour later it stores again.
    s.advance(3_600_001);
    expect((await s.call('POST', '/library', admin, { kind: 'material', name: 'One more', document: { format: 'material@1', kind: 'document', title: 'One more', body: 'Text' } })).status).toBe(200);
  });

  it('takes an Idempotency-Key of 1 to 200 characters with no spaces, and a JSON object', async () => {
    const s = setup();
    const admin = await s.token('admin', { scopes: ALL });
    expect((await s.call('PATCH', '/languages/din', admin, { name: 'Dinka Bor' }, 'a key')).body).toEqual({ code: 'bad_request', error: 'Idempotency-Key is 1 to 200 characters, with no spaces.' });
    expect((await s.call('PATCH', '/languages/din', admin, { name: 'Dinka Bor' }, 'k'.repeat(201))).body.code).toBe('bad_request');
    expect((await s.call('PATCH', '/languages/din', admin, [{ name: 'Dinka Bor' }])).body.code).toBe('bad_request');
    expect(s.appends).toEqual([]);
    // The same key from another token is another request.
    const other = await s.token('admin', { scopes: ALL });
    const first = await s.ok('POST', '/languages/din/key-words', admin, { term: 'grace' }, 'k1');
    const second = await s.ok('POST', '/languages/din/key-words', other, { term: 'grace' }, 'k1');
    expect(second.keyWord.termId).not.toBe(first.keyWord.termId);
  });
});

describe('the admin controls as AI agent tools (MCP)', () => {
  it('offers a token the tools its scopes allow, and runs them as the HTTP routes do', async () => {
    const s = setup();
    const admin = await s.token('admin', { scopes: ALL });
    const reader = await s.token('rev', { scopes: ['read'] });
    const keyWords = await s.token('tr', { scopes: ['manage:key_words'] });
    const names = async (t: string) => ((await s.mcp(t, 'tools/list')).tools as { name: string }[]).map((x) => x.name);
    const every = ADMIN_OPS.map((op) => op.tool);
    expect(new Set(every).size).toBe(ADMIN_OPS.length);
    expect((await names(admin)).filter((n) => every.includes(n)).sort()).toEqual([...every].sort());
    // A token that reads gets the tools that read.
    expect((await names(reader)).filter((n) => every.includes(n)).sort()).toEqual(ADMIN_OPS.filter((op) => !op.write).map((op) => op.tool).sort());
    const forKeyWords = await names(keyWords);
    expect(forKeyWords).toEqual(expect.arrayContaining(['list_languages', 'list_key_words', 'add_key_word', 'update_key_word', 'add_shared_key_word', 'get_language_settings']));
    expect(forKeyWords).not.toContain('add_language');
    expect(forKeyWords).not.toContain('set_language_flow');
    expect(forKeyWords).not.toContain('list_passages');

    // A tool's input stands alone: no $ref, the address's parameters by name, the body as `body`.
    const tools = (await s.mcp(admin, 'tools/list')).tools as { name: string; inputSchema: any }[];
    const add = tools.find((x) => x.name === 'add_key_word')!;
    expect(JSON.stringify(tools)).not.toContain('$ref');
    expect(add.inputSchema.required).toEqual(['languageId', 'body']);
    expect(Object.keys(add.inputSchema.properties)).toEqual(['languageId', 'body', 'idempotencyKey']);
    expect(add.inputSchema.properties.body.properties.term).toMatchObject({ type: 'string' });

    const made = await s.mcp(keyWords, 'tools/call', { name: 'add_key_word', arguments: { languageId: 'din', body: { term: 'grace', way: 'dhueeŋ' }, idempotencyKey: 'mcp-1' } });
    expect(made.isError).toBe(false);
    const word = JSON.parse(made.content[0].text);
    expect(word).toMatchObject({ changed: true, events: 3, keyWord: { term: 'grace', ways: [{ way: 'dhueeŋ' }] } });
    const again = await s.mcp(keyWords, 'tools/call', { name: 'add_key_word', arguments: { languageId: 'din', body: { term: 'grace', way: 'dhueeŋ' }, idempotencyKey: 'mcp-1' } });
    expect(JSON.parse(again.content[0].text)).toMatchObject({ changed: false, keyWord: { termId: word.keyWord.termId } });
    const page = await s.mcp(keyWords, 'tools/call', { name: 'list_key_words', arguments: { languageId: 'din', limit: 1 } });
    expect(JSON.parse(page.content[0].text).keyWords.map((k: any) => k.term)).toEqual(['grace']);
    // A refusal is the tool's answer, in the API's words.
    const bad = await s.mcp(keyWords, 'tools/call', { name: 'add_key_word', arguments: { languageId: 'din', body: { word: 'grace' } } });
    expect(bad).toMatchObject({ isError: true, content: [{ text: '"term" is required. (bad_request)' }] });
    expect((await s.mcp(keyWords, 'tools/call', { name: 'add_key_word', arguments: { body: { term: 'x' } } })).content[0].text).toBe('languageId is required. (bad_request)');
  });
});

describe('the description of the admin controls', () => {
  it('every operation is exercised above, has what runs it, and names schemas that are there', () => {
    // Each admin operation of the OpenAPI document was called by a test in this file (decisions.md 86).
    expect(uncovered((tags) => tags.includes('Admin'))).toEqual([]);
    const schemas = adminSchemas();
    for (const op of ADMIN_OPS) {
      expect(HANDLERS[op.id], op.id).toBeTypeOf('function');
      expect(schemas[op.result], `${op.id} result`).toBeDefined();
      if (op.body) expect(schemas[op.body], `${op.id} body`).toBeDefined();
      // A change says what it takes; a read takes nothing.
      expect(!!op.body, op.id).toBe(!!op.write);
    }
    expect(Object.keys(HANDLERS).sort()).toEqual(ADMIN_OPS.map((op) => op.id).sort());
    expect(new Set(ADMIN_OPS.map((op) => `${op.method} ${op.path}`)).size).toBe(ADMIN_OPS.length);
  });

  it('uses only the schema keywords the API checks, and names no schema the rest of the API has', () => {
    const schemas = adminSchemas();
    const walk = (s: unknown, at: string): void => {
      if (Array.isArray(s)) return s.forEach((x, i) => walk(x, `${at}[${i}]`));
      if (!s || typeof s !== 'object') return;
      for (const [k, v] of Object.entries(s)) {
        expect(KEYWORDS.has(k), `${at}: ${k}`).toBe(true);
        if (k === 'properties') for (const [name, sub] of Object.entries(v as Record<string, unknown>)) walk(sub, `${at}.${name}`);
        else if (k === 'items' || k === 'oneOf' || k === 'additionalProperties') walk(v, `${at}.${k}`);
        else if (k === '$ref') expect(schemas[(v as string).slice((v as string).lastIndexOf('/') + 1)], `${at}: ${String(v)}`).toBeDefined();
      }
    };
    for (const [name, schema] of Object.entries(schemas)) walk(schema, name);
    const all = (openApi('https://lq.test')['components'] as { schemas: Record<string, unknown> }).schemas;
    // The document holds the admin schemas and the others side by side: none took another's name.
    for (const name of Object.keys(schemas)) expect(all[name], name).toEqual(schemas[name]);
  });

  it('checks a request against its schema, in words that name the field', () => {
    const schemas = adminSchemas();
    const say = (name: string, value: unknown) => problem(schemas[name]!, value, schemas);
    expect(say('LanguagePatch', { name: 'Dinka', country: 'SS', languoidId: null })).toBeNull();
    expect(say('LanguagePatch', {})).toBe('The request must say what to change.');
    expect(say('LanguagePatch', { name: '' })).toBe('"name" must not be empty.');
    expect(say('LanguagePatch', { name: 7 })).toBe('"name" must be text.');
    expect(say('LanguagePatch', { name: 'x'.repeat(121) })).toBe('"name" must be at most 120 characters.');
    expect(say('LanguagePatch', { country: 'South Sudan' })).toBe('"country" is not in the form it must have: ISO 3166-1 alpha-2, such as SS.');
    expect(say('LanguagePatch', { target: { scope: 'nt', startDate: '2026-01-01' } })).toBe('"target.targetDate" is required.');
    expect(say('LanguagePatch', { languoidId: 5 })).toBe('"languoidId" must be text or null.');
    expect(say('ClusterInput', { name: 'Nile', languageIds: [] })).toBe('"languageIds" must not be empty.');
    expect(say('ClusterInput', { name: 'Nile', languageIds: ['din', 'din'] })).toBe('"languageIds" must not repeat an entry.');
    expect(say('ClusterInput', { name: 'Nile', languageIds: ['din', 3] })).toBe('"languageIds[1]" must be text.');
    expect(say('TemplateChoice', { itemId: 'a.1', version: 0 })).toBe('"version" must be at least 1.');
    expect(say('TemplateChoice', { itemId: 'a.1', version: 1.5 })).toBe('"version" must be a whole number.');
    expect(say('FlowChoice', { steps: [{ kindIds: ['peer'], checkpoint: 'yes' }] })).toBe('"steps[0].checkpoint" must be true or false.');
    expect(say('FlowChoice', { steps: Array.from({ length: 31 }, () => ({ kindIds: ['peer'] })) })).toBe('"steps" must have at most 30 entries.');
    expect(say('KeyWordPatch', { values: [{ fieldId: 'status', value: 'preferred', colour: 'red' }] })).toBe('"values[0].colour" is not a field of this request.');
    expect(say('LibraryItemInput', { kind: 'flow', name: 'F', document: [] })).toBe('"document" must be an object.');
    expect(say('LanguageInput', { name: 'S', code: 'shk', template: { itemId: 'a.1' }, flow: { itemId: 'f.1', version: 2 } })).toBeNull();
    expect(problem({ $ref: '#/components/schemas/Nothing' }, 1, schemas)).toBe('The request names a schema that is not here.');
    expect(problem({ oneOf: [{ type: 'string' }, { type: 'null' }] }, 4, {}, 'x')).toBe('"x" must be text.');
    expect(problem({ const: 'a' }, 'b', {}, 'x')).toBe('"x" must be "a".');
  });

  it('holds the same table of scopes as the database', () => {
    const dir = path.resolve(__dirname, '../../../supabase/migrations');
    const sql = fs.readFileSync(path.join(dir, '20261201010000_api_admin.sql'), 'utf8');
    // The newest migration that restates the function is the one in force.
    const newest = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort().map((f) => fs.readFileSync(path.join(dir, f), 'utf8'))
      .filter((text) => text.includes('function public._api_admin_scope')).pop()!;
    const from = newest.indexOf('function public._api_admin_scope');
    const body = newest.slice(from, newest.indexOf('$$;', from));
    const table: Record<string, string> = {};
    for (const m of body.matchAll(/when p_type in \(([^)]*)\) then\s+(?:'([^']+)'|case)/g)) {
      for (const t of m[1]!.matchAll(/'([^']+)'/g)) table[t[1]!] = m[2] ?? 'by_kind';
    }
    expect(table).toEqual(ADMIN_EVENT_SCOPE);
    expect(Object.fromEntries([...body.matchAll(/when '(\w+)' then '([^']+)'/g)].map((m) => [m[1], m[2]]))).toEqual(LIBRARY_KIND_SCOPE);
    // Both of the database's lists of scopes name each one a token can hold.
    for (const scope of MANAGE_SCOPES) expect(sql.split(`'${scope}'`).length - 1, scope).toBeGreaterThanOrEqual(3);
    // Each event the API makes is one the app's own privileges know.
    for (const type of Object.keys(ADMIN_EVENT_SCOPE)) expect(() => privilegeFor({ type, payload: { kind: 'template' } } as AnyEvent), type).not.toThrow();
  });
});
