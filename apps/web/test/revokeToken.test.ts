import { createClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import { MemoryStore as EventMemoryStore } from '@langquest-next/sync';
import { handleAgentApi, type AgentDeps } from '../worker/agent/http';
import { AgentOrg } from '../worker/agent/org';
import { supabaseAgentStore } from '../worker/agent/store';
import { LanguageRecordsKeeper } from '../worker/languageRecords';
import { MemoryCache, OrgFolder } from '../worker/orgFolder';
import { ORG, T0, world } from './agentWorld';

/**
 * Disconnecting an app when the database fails halfway (decisions.md 72: a
 * link closes with the token it was made with). This runs the store the
 * Worker uses, not agentWorld's map: its writes are separate requests, so
 * any one of them can fail alone. What matters: after a failure the person,
 * or the app, can still disconnect, and then no link it shared plays.
 */

type Row = Record<string, unknown>;

/** The database's REST API as far as these routes ask it: rows by `eq`, `gt` and `is.null`, made, changed and read. */
function database() {
  const tables: Record<string, Row[]> = {
    api_tokens: [], review_links: [], api_webhooks: [],
    org_memberships: ['tr', 'rev'].map((id) => ({ profile_id: id, org_id: ORG, removed: false }))
  };
  const failing = new Set<string>();
  let n = 0;
  const answer = (rows: Row[], headers: Headers) => (headers.get('accept')?.includes('vnd.pgrst.object') ? Response.json(rows[0]) : Response.json(rows, { headers: { 'content-range': `*/${rows.length}` } }));
  const rest: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const table = url.pathname.split('/').at(-1)!;
    const method = init?.method ?? 'GET';
    const headers = new Headers(init?.headers);
    // Fails once, as a statement that ran out of time does.
    if (failing.delete(`${method} ${table}`)) return Response.json({ code: '57014', message: 'canceling statement due to statement timeout' }, { status: 500 });
    const sent = init?.body ? JSON.parse(init.body as string) as Row : {};
    if (method === 'POST') {
      const row = { id: `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`, created_at: new Date(T0).toISOString(), revoked_at: null, last_used_at: null, disabled_at: null, ...sent };
      tables[table]!.push(row);
      return answer([row], headers);
    }
    const asked = [...url.searchParams].filter(([k]) => !['select', 'order', 'limit'].includes(k));
    const rows = tables[table]!.filter((r) => asked.every(([column, is]) => {
      if (is === 'is.null') return r[column] === null;
      if (is.startsWith('gt.')) return String(r[column]) > is.slice(3);
      if (is.startsWith('eq.')) return String(r[column]) === is.slice(3);
      throw new Error(`this database does not know ${column}=${is}`);
    }));
    if (method === 'PATCH') for (const r of rows) Object.assign(r, sent);
    return method === 'HEAD' ? new Response(null, { headers: { 'content-range': `*/${rows.length}` } }) : answer(rows, headers);
  };
  return { tables, rest, failOnce: (what: string) => { failing.add(what); } };
}

/** An app that 'tr' connected, with one review link it shared. */
async function connected() {
  const db = database();
  const log = world();
  const now = () => T0 + 10_000_000;
  const folder = new OrgFolder(log, ORG, new MemoryCache(), now, 0);
  const keeper = new LanguageRecordsKeeper(log, ORG, async () => new EventMemoryStore(), { fillInBackground: false });
  const org = new AgentOrg(folder, ORG, {
    append: (events) => log.append(events), sign: async (key) => ({ url: `https://lq.test/${key}`, expiresAt: now() + 600_000 }), now,
    records: (id) => keeper.records(id), received: (id, keys) => log.received(id, keys)
  });
  const deps: AgentDeps = {
    store: supabaseAgentStore(createClient('https://db.test', 'key', { global: { fetch: db.rest }, auth: { persistSession: false } })),
    profileOf: async (jwt) => (jwt.startsWith('jwt:') ? jwt.slice(4) : null), org: () => org, files: null, saveVoiceNote: null, now
  };
  const call = async (method: string, path: string, auth?: string, body?: unknown) => {
    const res = await handleAgentApi(new Request(`https://lq.test/api/v1${path}`, {
      method, headers: { ...(auth ? { authorization: `Bearer ${auth}` } : {}), 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {})
    }), deps);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { status: res.status, body: await res.json() as any };
  };
  const made = await call('POST', '/session/tokens', 'jwt:tr', { orgId: ORG, name: 'app', scopes: ['read', 'review'] });
  const app = made.body.token as string;
  const link = await call('POST', '/review-links', app, { languageId: 'din', unitId: 'd2', kindId: 'peer', counts: true });
  const listen = `/links/${(link.body.url as string).split('/').at(-1)}`;
  expect((await call('GET', listen)).body.audio).toHaveLength(2);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  return { ...db, call, app, listen, tokenId: made.body.record.id as string };
}

describe('disconnecting an app when the database fails halfway', () => {
  it.each(['review_links', 'api_tokens'])('lets the person revoke again from a page they loaded again, and closes the links (%s fails)', async (table) => {
    const { call, failOnce, listen, tokenId } = await connected();
    failOnce(`PATCH ${table}`);
    expect((await call('POST', `/session/tokens/${tokenId}/revoke`, 'jwt:tr')).status).toBe(502);
    // The connect page shows Revoke only beside a token that is not revoked yet.
    expect((await call('GET', '/session/tokens', 'jwt:tr')).body).toEqual([expect.objectContaining({ id: tokenId, revokedAt: null })]);
    expect((await call('POST', `/session/tokens/${tokenId}/revoke`, 'jwt:tr')).status).toBe(200);
    expect((await call('GET', listen)).status).toBe(410);
  });

  it('lets the app disconnect itself again, and closes the links', async () => {
    const { call, failOnce, app, listen } = await connected();
    failOnce('PATCH review_links');
    expect((await call('DELETE', '/token', app)).status).toBe(502);
    expect((await call('DELETE', '/token', app)).body).toEqual({ revoked: true });
    expect((await call('GET', listen)).status).toBe(410);
    expect((await call('GET', '/me', app)).body.code).toBe('revoked');
  });

  it('has closed the links and ended the token when only stopping its webhooks failed', async () => {
    const { call, failOnce, app, listen, tokenId } = await connected();
    failOnce('PATCH api_webhooks');
    expect((await call('POST', `/session/tokens/${tokenId}/revoke`, 'jwt:tr')).status).toBe(502);
    expect((await call('GET', listen)).status).toBe(410);
    expect((await call('GET', '/me', app)).body.code).toBe('revoked');
  });

  it('closes nothing for someone who names another person\'s token', async () => {
    const { call, listen, tokenId } = await connected();
    expect((await call('POST', `/session/tokens/${tokenId}/revoke`, 'jwt:rev')).status).toBe(404);
    expect((await call('GET', listen)).status).toBe(200);
  });
});
