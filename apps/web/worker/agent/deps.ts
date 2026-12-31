import type { Env } from '../env';
import type { TtlCache } from '../isolateCache';
import { blobRecorder, r2Bucket } from '../r2';
import type { AgentDeps, OrgStub } from './http';
import type { AgentStore, TokenRecord } from './store';
import { sha256Hex } from './tokens';

/** One organization's Durable Object as the API calls it; `origin` is the address links and files are named under. */
export function orgStub(env: Env, orgId: string, origin: string): OrgStub {
  const object = env.ORG_SNAPSHOTS.get(env.ORG_SNAPSHOTS.idFromName(orgId));
  // Durable Object stubs wrap answers in RPC types; the values are plain data.
  const plain = <T>(p: Promise<unknown>) => p as Promise<T>;
  return {
    read: (grant, q) => plain(object.agentRead(orgId, grant, q, origin)),
    write: (grant, w) => plain(object.agentWrite(orgId, grant, w, origin)),
    admin: (grant, call) => plain(object.agentAdmin(orgId, grant, call)),
    access: (profileId) => plain(object.agentAccess(orgId, profileId)),
    spend: (key) => plain(object.agentSpend(orgId, key)),
    spendFile: (key) => plain(object.agentSpendFile(orgId, key)),
    spendWrite: (key) => plain(object.agentSpendWrite(orgId, key)),
    linkOpen: (link) => plain(object.agentLinkOpen(orgId, link)),
    mayRevokeLink: (profileId, link) => plain(object.agentMayRevokeLink(orgId, profileId, link)),
    checkLink: (profileId, spec) => plain(object.agentCheckLink(orgId, profileId, spec)),
    linkInfo: (link) => plain(object.agentLinkInfo(orgId, link, origin)),
    linkReview: (link, input) => plain(object.agentLinkReview(orgId, link, input)),
    changes: (grant, languageId, after, limit) => plain(object.agentChanges(orgId, grant, languageId, after, limit)),
    scanWebhooks: () => plain(object.agentScanWebhooks(orgId)),
    webhooksEnded: (webhooks) => plain(object.agentWebhooksEnded(orgId, webhooks)),
    pingWebhook: (webhook) => plain(object.agentPingWebhook(orgId, webhook)),
    webhookDeliveries: (webhookId) => plain(object.agentWebhookDeliveries(orgId, webhookId))
  };
}

/**
 * The access-token API's Worker wiring (index.ts): the organizations' Durable Objects, the
 * per-address limits, and R2 for voice notes and the library's files. Here and not in http.ts, which server/ type-checks
 * without Cloudflare's types (listeningDemo.ts).
 */
export function agentDeps(
  env: Env,
  ctx: ExecutionContext,
  shared: { store: AgentStore; tokenCache: TtlCache<TokenRecord>; profileOf: AgentDeps['profileOf']; origin: string; files: AgentDeps['files'] }
): AgentDeps {
  return {
    store: shared.store,
    tokenCache: shared.tokenCache,
    waitUntil: (p) => ctx.waitUntil(p),
    profileOf: shared.profileOf,
    org: (orgId) => orgStub(env, orgId, shared.origin),
    publicAllowed: async (req, what) => {
      const limiter = what === 'device' ? env.DEVICE_RATE_LIMIT : env.LINK_RATE_LIMIT;
      if (!limiter) return true;
      const { success } = await limiter.limit({ key: req.headers.get('cf-connecting-ip') ?? 'unknown' });
      return success;
    },
    files: shared.files,
    // Named by its hash like every file (decision 69); R2 checks the bytes against it.
    saveVoiceNote: async (orgId, languageId, bytes, format) => {
      const hash = await sha256Hex(bytes);
      const { size } = await r2Bucket(env.BLOBS).put(`${orgId}/${languageId}/${hash}.${format}`, bytes, bytes.length, hash, format === 'm4a' ? 'audio/mp4' : 'audio/wav');
      await blobRecorder(env)(orgId, languageId, hash, size);
      return hash;
    }
  };
}
