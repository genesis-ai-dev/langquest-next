import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { OrgSnapshot } from './orgSnapshot';
import type { JobRunner } from './jobs';
import type { MapTalks } from './mapChat';
import type { FlowLaunches } from './flowLaunches';
import type { ForwardMailRpc } from './forwardReports';

export interface Env {
  ASSETS: Fetcher;
  ORG_SNAPSHOTS: DurableObjectNamespace<OrgSnapshot>;
  /** The job runner (jobs.ts, decisions.md 141): one object per server job, started by the cron. */
  JOBS: DurableObjectNamespace<JobRunner>;
  /** The questions of the chat on the ops dashboard's map while they are answered (mapChat.ts): one object per question. */
  MAP_TALKS: DurableObjectNamespace<MapTalks>;
  /** The draft of that map that is on its way to be the approved flow (flowLaunches.ts): one object for all. */
  FLOW_LAUNCHES: DurableObjectNamespace<FlowLaunches>;
  /**
   * The ops dashboard's Worker, langquest-next-admin (ops.ts, decisions.md 160).
   * Absent on a local Worker started without it.
   */
  OPS?: Fetcher;
  /**
   * The same Worker's OpsLines entrypoint (apps/admin/src/lines.ts): the
   * dashboard's lines that need a Linear issue, which the watch for user
   * issues hands to Claude (userIssues.ts). Absent where OPS is.
   */
  OPS_LINES?: { lines(): Promise<{ key: string; level: string; text: string; title: string; part: string; link?: string }[]>; named?(): Promise<string[]>; present?(): Promise<{ lines: string[]; parts: string[] }>; shown?(): Promise<{ id: string; level: string; text: string }[]>; counts?(): Promise<Record<string, number> | null>; places?(): Promise<[tutorial: string, language: string, places: string][] | null>; faults?(): Promise<{ line: string; title: string; text: string; link?: string }[]> };
  /**
   * The invite email Worker's ForwardMail entrypoint (apps/invite-email/src/forward.ts): it sends the
   * emails to the team (forwardReports.ts). Absent on a local Worker: without it nothing
   * is copied.
   */
  MAIL?: ForwardMailRpc;
  /** Recordings and guide media (blobs.ts, decisions.md 69). */
  BLOBS: R2Bucket;
  /**
   * Carried builds' APKs (apk.ts, docs/nearby-sync-plan.md 14.4), served at /apk/<name>. Optional:
   * a Worker without it (local development) answers 503 there.
   */
  APKS?: R2Bucket;
  /** Per-address limit on the device endpoints, which anyone may call (agent/http.ts). */
  DEVICE_RATE_LIMIT?: RateLimit;
  /** Per-address limit on review links (agent/links.ts), generous because a WhatsApp group may share one address. */
  LINK_RATE_LIMIT?: RateLimit;
  /** Per-person limit on nearby certificates (nearby.ts), a minute at a time. */
  NEARBY_RATE_LIMIT?: RateLimit;
  /** Per-address limit on a newcomer's first contact (nearbyJoin.ts), which anyone may call signed out. */
  JOIN_RATE_LIMIT?: RateLimit;
  /** Per-address limit on what readers send from the public roadmap (roadmap.ts), signed out. */
  ROADMAP_RATE_LIMIT?: RateLimit;
  /** Per-organization limit on the pages and files read from its own website or API (contentSources.ts). */
  SOURCE_RATE_LIMIT?: RateLimit;
  /** "true" lets the local stack read a site on this machine (scripts/web-dev-vars.ts); never set where the Worker is hosted. */
  CONTENT_SOURCES_LOCAL?: string;
  SUPABASE_URL: string;
  /**
   * Where the job container reaches the database when that differs from the
   * Worker's address: local development, where the Worker runs on the host
   * and the container in Docker (a var in the local config copy,
   * scripts/web-dev-vars.ts). Unset in production.
   */
  JOBS_SUPABASE_URL?: string;
  /** This Worker's own address, where the v2 import puts files (`/api/blobs`). A plain var per environment. */
  API_URL?: string;
  /** The same for the job container in local development (host.docker.internal), like JOBS_SUPABASE_URL. */
  JOBS_API_URL?: string;
  /**
   * "true" runs the v2 import from the job tick (docs/v2-import.md, decisions.md 141);
   * anything else leaves it off. A plain var: the switch Caleb's go-ahead set on GitHub.
   */
  V2_IMPORT_ENABLED?: string;
  /** Files the import copies at once (8 when unset). */
  V2_IMPORT_CONCURRENCY?: string;
  /** v2's publishable key, for reading v2 (secret, optional: `npm run secrets`). */
  V2_SUPABASE_ANON_KEY?: string;
  /** A read-only login on v2's database, for people's names (secret, optional: scripts/v2-access.sh, `npm run secrets`); without it they come over by id. */
  V2_DATABASE_URL?: string;
  /** The public key the app ships with; the connect page signs in with it (agent/connectPage.ts). */
  SUPABASE_ANON_KEY?: string;
  /** Reads every stream; never sent to the browser. */
  SUPABASE_SERVICE_ROLE_KEY: string;
  /**
   * Faith Comes By Hearing's Bible Brain key, for /api/bible/* (bible.ts).
   * Optional: deploys never wait for it (decision 51); the routes answer 503
   * until a person applies it. Never sent to a phone.
   */
  BIBLE_BRAIN_ACCESS_KEY?: string;
  /**
   * Where the Digital Bible Library's API is (server/dblApi.ts): DBL's own
   * address unless set. The local stack points it at a stand-in that answers
   * as DBL's documentation says (e2e/fixtures/fakeDbl.ts).
   */
  /** Where LangQuest's small copies of films are, when not the repository's `video-copies` release: the local stack's (e2e). */
  VIDEO_COPIES_URL?: string;
  DBL_API_URL?: string;
  /**
   * What the database's poke sends (migration 20261013120000_api_webhooks.sql,
   * decisions.md 101). Optional: without it pokes are refused and webhooks
   * wait for the cron, at most ten minutes.
   */
  WEBHOOK_POKE_SECRET?: string;
  /**
   * The OAuth client the tutorial channels are connected with and their
   * videos published (docs/tutorial-videos.md, decisions.md 180). Optional
   * (`npm run secrets`): without them Connect YouTube says it is not set up
   * and the publish job stays off.
   */
  YOUTUBE_CLIENT_ID?: string;
  YOUTUBE_CLIENT_SECRET?: string;
  /**
   * A Linear personal API key (decisions.md 186): a code change accepted on
   * the ops dashboard becomes a Linear issue, filed by the ops action or,
   * when Linear fails then, by the comments job. Optional: without it
   * accepted code changes wait, counted on the dashboard.
   */
  /** The key the store deploys on EAS report to the issues with (issuesDoor.ts), at least 32 characters. */
  ISSUES_DEPLOY_KEY?: string;
  LINEAR_API_KEY?: string;
  /**
   * A fine-grained GitHub token for this repository alone, with only Actions:
   * Read and write (startRun.ts, docs/admin.md): a message to Claude from the
   * ops dashboard starts its workflow at once. Optional: without it the
   * message waits for the workflow's schedule.
   */
  OPS_RUN_GITHUB_TOKEN?: string;
  /**
   * OpenRouter's key, for the assistant that writes the rules of an organization's own content (contentAssistant.ts,
   * docs/own-content.md). Optional (`npm run secrets`): without it the app shows no assistant and everything else of
   * the page works. What each organization may use a day is in the database (content_assistant_limits).
   */
  OPENROUTER_API_KEY?: string;
  /** Another service that answers as OpenRouter does, and the model asked there: plain vars, unset in production. */
  OPENROUTER_URL?: string;
  ASSISTANT_MODEL?: string;
  /**
   * Nearby sync's signing key (nearby.ts, docs/nearby-sync-plan.md 5.12):
   * one compact Ed25519 JWK with its `kid`, made by
   * scripts/nearby-signing-key.sh. Optional (`npm run secrets`): without it,
   * or while NEARBY_CERT_KEYS does not list it, /api/nearby/* answers 503.
   */
  NEARBY_SIGNING_KEY?: string;
  /** The public keys phones trust, `kid:base64url,...`: a plain var, equal to the app's EXPO_PUBLIC_NEARBY_CERT_KEYS. */
  NEARBY_CERT_KEYS?: string;
  /**
   * The server's backup key (docs/backup-files-plan.md section 4): `kid:base64url(x25519 secret ||
   * ML-KEM-768 seed)`, comma-separated, made by scripts/backup-key.sh. Optional (`npm run secrets`):
   * the Worker reads only its key ids, to refuse a backup sealed for a key it does not hold before any
   * byte is uploaded; it hands the whole of it to the backup job's container (jobsModel.ts), which
   * stays off without it.
   */
  BACKUP_SERVER_KEYS?: string;
  /**
   * Backblaze's key for the second copy of the recordings (docs/blobs.md), `<key id>:<application key>`,
   * limited to its bucket and unable to delete, made by scripts/second-copy-key.sh. Optional
   * (`npm run secrets`): the job that copies stays off without it, and the nightly check of R2 asks phones for a file
   * R2 lost instead of Backblaze.
   */
  SECOND_COPY_B2_KEY?: string;
}

let shared: { url: string; key: string; client: SupabaseClient } | undefined;

/**
 * One client per isolate: it holds no session (persistSession off), only the
 * URL and key, so reusing it saves building one per call and lets
 * `getClaims` keep the signing keys it fetched.
 */
export function serviceClient(env: Env): SupabaseClient {
  if (shared?.url === env.SUPABASE_URL && shared.key === env.SUPABASE_SERVICE_ROLE_KEY) return shared.client;
  const client = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
  });
  shared = { url: env.SUPABASE_URL, key: env.SUPABASE_SERVICE_ROLE_KEY, client };
  return client;
}
