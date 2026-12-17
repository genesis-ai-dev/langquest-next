import { DatabaseSync } from 'node:sqlite';
import { decodeHlc, encodeHlc, foldOrg, privilegeAllows, privilegeFor, privilegesFor, SEED_ROLES, type AnyEvent } from '@langquest-next/core';
import type { AppendResult } from '@langquest-next/sync';
import type { AgentStore, DeviceGrant, NewToken, NewWebhook, TokenRecord, WebhookRecord } from '../worker/agent/store';
import type { ReviewLink } from '../worker/agent/view';
import type { Source } from '../worker/orgFolder';

/**
 * The organization the access-token API's tests run against, and the doubles
 * they share: the log as the database keeps it, and the store of tokens.
 * agentApi.test.ts and agentAdmin.test.ts both start from `world()`.
 */

export const ORG = 'org1';
export const T0 = 1_790_000_000_000;

/** How long after its clock an event reaches the server, unless a test keeps the phone offline longer. */
export const ARRIVES_AFTER_MS = 60_000;

export class Log implements Source {
  readonly streams = new Map<string, AnyEvent[]>();
  private seq = 0;
  /** When the server took each event, by id: its `received_at`. */
  readonly arrived = new Map<string, number>();
  /** How long events pushed from now on took to arrive: set it to keep a phone offline. */
  delayMs = ARRIVES_AFTER_MS;
  /** Each question `received_times` was asked: the keys. */
  readonly receivedAsks: string[][] = [];
  /** What the v2 import kept of LangQuest v2's stamps (v2_import.stamps), by language and key. */
  readonly v2Stamps = new Map<string, string>();
  /** The device events added from now on come from: 'v2import' for work the import brings over. */
  device = 'd';

  add(streamId: string, type: string, payload: unknown, actorId = 'admin', id = `e${this.seq + 1}`) {
    this.seq += 1;
    this.push({ id, type, orgId: ORG, streamId, actorId, deviceId: this.device, hlc: encodeHlc(T0 + this.seq * 1000, 0, this.device), payload } as AnyEvent);
  }

  push(e: AnyEvent) {
    const list = this.streams.get(e.streamId) ?? [];
    list.push({ ...e, serverSeq: list.length + 1 } as AnyEvent);
    this.streams.set(e.streamId, list);
    this.arrived.set(e.id, decodeHlc(e.hlc).wallMs + this.delayMs);
  }

  /** received_times as the database answers it (migration 20261029160000): the first publish of a take, an entity's event, an event by id, v2's stamps. */
  async received(streamId: string, keys: readonly string[]): Promise<Map<string, string>> {
    this.receivedAsks.push([...keys]);
    const events = this.streams.get(streamId) ?? [];
    const out = new Map<string, string>();
    for (const key of keys) {
      const [kind, id] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
      if (kind === 'v2') {
        const at = this.v2Stamps.get(`${streamId}\n${id}`);
        if (at) out.set(key, at);
        continue;
      }
      const p = (e: AnyEvent) => e.payload as Record<string, unknown>;
      const hits = events.filter((e) =>
        kind === 'submitted' ? e.type === 'v1.TakeSubmitted' && p(e)['takeId'] === id
          : kind === 'review' ? e.type === 'v1.ReviewRecorded' && p(e)['reviewId'] === id
            : kind === 'request' ? e.type === 'v1.RequestMade' && p(e)['requestId'] === id
              : kind === 'event' && e.id === id);
      if (hits.length) out.set(key, new Date(Math.min(...hits.map((e) => this.arrived.get(e.id)!))).toISOString());
    }
    return out;
  }

  async pull(orgId: string, streamId: string, after: number, limit: number) {
    return (this.streams.get(streamId) ?? []).filter((e) => orgId === ORG && e.serverSeq! > after).slice(0, limit);
  }
  async snapshotMeta() { return null; }
  async snapshotChunk() { return null; }

  /** append_events as far as this API needs it: idempotent by id, and the actor's privileges decide (may_emit). */
  async append(events: AnyEvent[]): Promise<AppendResult[]> {
    const org = foldOrg(this.streams.get('_org') ?? []);
    return events.map((e) => {
      if ([...this.streams.values()].flat().some((x) => x.id === e.id)) return { id: e.id, accepted: true, serverSeq: null, reason: 'duplicate' };
      if (!privilegeAllows(privilegeFor(e), privilegesFor(org, e.actorId, e.streamId))) return { id: e.id, accepted: false, serverSeq: null, reason: 'not allowed' };
      this.push(e);
      return { id: e.id, accepted: true, serverSeq: 1, reason: null };
    });
  }

  reviews(streamId: string) {
    return (this.streams.get(streamId) ?? []).filter((e) => e.type === 'v1.ReviewRecorded')
      .map((e): Record<string, unknown> => ({ actorId: e.actorId, ...(e.payload as Record<string, unknown>) }));
  }
}

export const unit = (unitId: string, label: string, parentUnitId: string | null = 'book') => ({ unitId, parentUnitId, kind: 'passage', label, order: unitId });
export const card = (hash: string, durationMs = 1500) => ({ hash: hash.repeat(64).slice(0, 64), durationMs, format: 'm4a' as const });

/** Record and share a version of a passage; with `approve`, the one step's review passes it. */
export function recorded(log: Log, lang: string, unitId: string, opts: { approve?: boolean; submit?: boolean; take?: string } = {}) {
  const take = opts.take ?? `take-${unitId}`;
  const cards = [card(`${unitId}a`), card(`${unitId}b`, 2500)];
  log.add(lang, 'v1.RecordingAdded', { recordingId: `rec-${take}`, unitId, kind: 'target', cards }, 'tr');
  log.add(lang, 'v1.TakeComposed', { takeId: take, unitId, cardHashes: cards.map((c) => c.hash), parentTakeId: null }, 'tr');
  if (opts.submit === false) return take;
  log.add(lang, 'v1.TakeSubmitted', { takeId: take }, 'tr');
  if (opts.approve) log.add(lang, 'v1.ReviewRecorded', { reviewId: `peer-${take}`, takeId: take, kindId: 'peer', outcome: 'looks_good', via: 'app' }, 'rev');
  return take;
}

/**
 * Dinka (din) with one peer step: d1 approved, d2 in review, d3 a draft, d4
 * not started. Nuer (nus) with peer review then a consultant checkpoint: n1
 * approved, n2 past peer review and waiting at the checkpoint. 'admin' runs
 * the organization, 'rev' reviews and 'tr' translates everywhere, 'dinka'
 * only views Dinka.
 */
export function world() {
  const log = new Log();
  log.add('_org', 'v1.OrgCreated', { name: 'Org' });
  for (const r of SEED_ROLES) log.add('_org', 'v1.RoleDefined', { roleId: r.roleId, name: r.name, privileges: r.privileges });
  log.add('_org', 'v1.LanguageAdded', { languageId: 'din', name: 'Dinka', code: 'din', sourceCode: 'eng' });
  log.add('_org', 'v1.LanguageAdded', { languageId: 'nus', name: 'Nuer', code: 'nus', sourceCode: 'eng' });
  log.add('_org', 'v1.MemberAdded', { profileId: 'admin', roleId: 'org_admin', scope: { level: 'org' } });
  log.add('_org', 'v1.MemberAdded', { profileId: 'rev', roleId: 'reviewer', scope: { level: 'org' } });
  log.add('_org', 'v1.MemberAdded', { profileId: 'tr', roleId: 'translator', scope: { level: 'org' } });
  log.add('_org', 'v1.MemberAdded', { profileId: 'dinka', roleId: 'viewer', scope: { level: 'language', languageId: 'din' } });
  for (const lang of ['din', 'nus']) {
    log.add(lang, 'v1.FlowSelected', { flowId: 'peer_only', name: 'Peer only' });
    log.add(lang, 'v1.FlowStepSet', { stepId: 'peer_only/s1', order: 's00', kindIds: ['peer'], checkpoint: false });
    log.add(lang, 'v1.UnitAdded', unit('book', 'Luke', null));
  }
  // Nuer also has a consultant checkpoint after peer review.
  log.add('nus', 'v1.FlowStepSet', { stepId: 'peer_only/s2', order: 's01', kindIds: ['consultant'], checkpoint: true });
  log.add('din', 'v1.UnitAdded', unit('d1', 'Luke 1'));
  log.add('din', 'v1.UnitAdded', unit('d2', 'Luke 2'));
  log.add('din', 'v1.UnitAdded', unit('d3', 'Luke 3'));
  log.add('din', 'v1.UnitAdded', unit('d4', 'Luke 4'));
  log.add('nus', 'v1.UnitAdded', unit('n1', 'Luke 1'));
  recorded(log, 'din', 'd1', { approve: true });
  recorded(log, 'din', 'd2');
  recorded(log, 'din', 'd3', { submit: false });
  recorded(log, 'nus', 'n1', { approve: true });
  log.add('nus', 'v1.ReviewRecorded', { reviewId: 'consultant-n1', takeId: 'take-n1', kindId: 'consultant', outcome: 'looks_good', via: 'app' }, 'admin');
  log.add('nus', 'v1.UnitAdded', unit('n2', 'Luke 2'));
  recorded(log, 'nus', 'n2', { approve: true });
  return log;
}

export class MemoryStore implements AgentStore {
  readonly tokens: (TokenRecord & { tokenHash: string })[] = [];
  readonly grants: (DeviceGrant & { deviceCodeHash: string })[] = [];
  readonly orgs = new Map<string, string[]>([['admin', [ORG]], ['rev', [ORG]], ['tr', [ORG]], ['dinka', [ORG]]]);
  private n = 0;
  private strip = ({ tokenHash: _h, ...t }: TokenRecord & { tokenHash: string }): TokenRecord => t;
  async tokenByHash(hash: string) { const t = this.tokens.find((x) => x.tokenHash === hash); return t ? this.strip(t) : null; }
  async insertToken(t: NewToken) {
    const row = { ...t, id: `tok${++this.n}`, createdAt: new Date(T0).toISOString(), revokedAt: null, lastUsedAt: null };
    this.tokens.push(row);
    return this.strip(row);
  }
  async tokensOf(orgId: string, profileId: string) { return this.tokens.filter((t) => t.orgId === orgId && t.profileId === profileId).map(this.strip); }
  async revokeToken(id: string, profileId: string) {
    const t = this.tokens.find((x) => x.id === id && x.profileId === profileId && !x.revokedAt);
    if (t) t.revokedAt = new Date(T0).toISOString();
    if (t) for (const l of this.links) if (l.tokenId === id && !l.revokedAt) l.revokedAt = t.revokedAt;
    if (t) for (const w of this.webhooks) if (w.tokenId === id && !w.disabledAt) Object.assign(w, { disabledAt: t.revokedAt, disabledReason: 'token_revoked' });
    return !!t;
  }
  async touchToken(id: string, at: string) { const t = this.tokens.find((x) => x.id === id); if (t) t.lastUsedAt = at; }
  async tokenNames(orgId: string, ids: string[]) {
    return Object.fromEntries(this.tokens.filter((t) => t.orgId === orgId && ids.includes(t.id)).map((t) => [t.id, t.clientName ?? t.name]));
  }
  async insertGrant(g: Parameters<AgentStore['insertGrant']>[0]) {
    const row = { ...g, id: `g${++this.n}`, createdAt: new Date(T0).toISOString(), lastPolledAt: null, approvedAt: null, deniedAt: null, tokenId: null };
    this.grants.push(row);
    return row;
  }
  async grantByUserCode(code: string) { return this.grants.find((g) => g.userCode === code) ?? null; }
  async grantByDeviceHash(hash: string) { return this.grants.find((g) => g.deviceCodeHash === hash) ?? null; }
  async updateGrant(id: string, patch: Partial<DeviceGrant>) { Object.assign(this.grants.find((g) => g.id === id)!, patch); }
  async decideGrant(id: string, d: Partial<DeviceGrant>) {
    const g = this.grants.find((x) => x.id === id)!;
    if (g.approvedAt || g.deniedAt) return false;
    Object.assign(g, d);
    return true;
  }
  async deleteGrantsExpiredBefore(before: string) {
    for (let i = this.grants.length - 1; i >= 0; i -= 1) if (this.grants[i]!.expiresAt < before) this.grants.splice(i, 1);
  }
  async orgsOf(profileId: string) { return this.orgs.get(profileId) ?? []; }
  readonly links: (ReviewLink & { codeHash: string; voiceNotes: number })[] = [];
  async insertLink(l: Omit<ReviewLink, 'id' | 'createdAt' | 'revokedAt'> & { codeHash: string }) {
    const row = { ...l, id: `00000000-0000-4000-8000-${String(++this.n).padStart(12, '0')}`, createdAt: new Date(T0).toISOString(), revokedAt: null, voiceNotes: 0 };
    this.links.push(row);
    return row;
  }
  async linkByCodeHash(hash: string) { return this.links.find((l) => l.codeHash === hash) ?? null; }
  async linksOf(orgId: string, languageId: string, unitId: string) { return this.links.filter((l) => l.orgId === orgId && l.languageId === languageId && l.unitId === unitId); }
  async linkById(id: string) { return this.links.find((l) => l.id === id) ?? null; }
  async openLinkCount(orgId: string, profileId: string, now: string) {
    return this.links.filter((l) => l.orgId === orgId && l.createdBy === profileId && !l.revokedAt && l.expiresAt > now).length;
  }
  async spendLinkVoiceNote(id: string, max: number) {
    const l = this.links.find((x) => x.id === id);
    if (!l || l.voiceNotes >= max) return false;
    l.voiceNotes += 1;
    return true;
  }
  async revokeLink(id: string) {
    const l = this.links.find((x) => x.id === id && !x.revokedAt);
    if (l) l.revokedAt = new Date(T0).toISOString();
    return !!l;
  }
  readonly webhooks: WebhookRecord[] = [];
  async insertWebhook(w: NewWebhook) {
    const row = { ...w, id: `wh${++this.n}`, createdAt: new Date(T0).toISOString(), disabledAt: null, disabledReason: null };
    this.webhooks.push(row);
    return { ...row };
  }
  async webhooksOfToken(tokenId: string) { return this.webhooks.filter((w) => w.tokenId === tokenId).map((w) => ({ ...w })).reverse(); }
  async deleteWebhook(id: string, tokenId: string) {
    const i = this.webhooks.findIndex((w) => w.id === id && w.tokenId === tokenId);
    if (i >= 0) this.webhooks.splice(i, 1);
    return i >= 0;
  }
  async liveWebhooks(orgId: string) {
    return this.webhooks.filter((w) => w.orgId === orgId && !w.disabledAt)
      .map((w) => ({ webhook: { ...w }, token: this.strip(this.tokens.find((t) => t.id === w.tokenId)!) }));
  }
  async webhooksByIds(ids: string[]) { return this.webhooks.filter((w) => ids.includes(w.id)).map((w) => ({ ...w })); }
  async disableWebhooks(ids: string[], reason: string) {
    for (const w of this.webhooks) if (ids.includes(w.id) && !w.disabledAt) Object.assign(w, { disabledAt: new Date(T0).toISOString(), disabledReason: reason });
  }
  async webhookOrgs() { return [...new Set(this.webhooks.filter((w) => !w.disabledAt).map((w) => w.orgId))]; }
}

/** The object's SQLite, as worker.test.ts runs it. */
export function sqlite() {
  const db = new DatabaseSync(':memory:');
  return {
    exec: (query: string, ...bindings: unknown[]) => {
      const statement = db.prepare(query);
      const rows = /^\s*select/i.test(query) ? statement.all(...(bindings as never[])) : (statement.run(...(bindings as never[])), []);
      return { toArray: () => rows as Record<string, unknown>[] };
    },
    transactionSync: <T>(fn: () => T): T => {
      db.exec('begin');
      try { const out = fn(); db.exec('commit'); return out; } catch (e) { db.exec('rollback'); throw e; }
    }
  };
}
