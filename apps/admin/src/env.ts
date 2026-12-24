import type { JobStatusRpc } from './sources/container';

/** An answer's lines as they come (apps/web/worker/mapTalk.ts MapLine). */
type MapAnswer = { ok: true; id: string; lines: ReadableStream<Uint8Array> } | { ok: false; status: number; error: string };

export interface Env {
  SUPABASE_URL: string;
  /** The public key every app build carries; the page signs in with it, and the Worker checks sign-ins with it. */
  SUPABASE_ANON_KEY: string;
  /** `ref:name` pairs, comma-separated: the projects the Supabase section reports on. */
  SUPABASE_PROJECTS: string;
  CLOUDFLARE_ACCOUNT_ID: string;
  /** Worker names, comma-separated, for the Cloudflare section. */
  CLOUDFLARE_WORKERS: string;
  /** The web app; its /version.json says which commit it runs. */
  APP_URL: string;
  /** The recordings bucket, for its size in the storage and capacity sections. */
  R2_BUCKET: string;
  /** The database's size limit on the Supabase plan, in GB, for the weeks left at the current growth. */
  SUPABASE_DB_LIMIT_GB: string;
  /** owner/name on GitHub. */
  GITHUB_REPO: string;
  EXPO_PROJECT_ID: string;
  GOOGLE_PLAY_PACKAGE: string;
  /** The app's Apple id in App Store Connect (eas.json submit.production.ios.ascAppId). */
  APP_STORE_APP_ID: string;

  /**
   * diag_reader's connection (scripts/diag-access.sh: reads `diag` and nothing
   * else, and cannot write), through Hyperdrive (db.ts diagConnection). Its
   * config holds the login; this Worker never sees it.
   */
  DIAG?: Hyperdrive;
  /**
   * The read gate's two logins (read.ts, docs/production-reads.md), each in
   * a Hyperdrive config of its own that `npm run secrets -- production`
   * makes: claude_reader for CLAUDE_READ_TOKEN, agent_reader for the agent
   * teams' workflows. Absent until then; the gate says so.
   */
  READ_CLAUDE?: Hyperdrive;
  READ_AGENT?: Hyperdrive;
  /** SHA-256 of CLAUDE_READ_TOKEN, hex: the token itself is never on the Worker. */
  CLAUDE_READ_TOKEN_SHA256?: string;
  /** Questions a minute to Claude on the map of the videos and the issues, per person. */
  CHAT_RATE_LIMIT?: RateLimit;
  /** Statements a minute through the read gate, per login. */
  READ_RATE_LIMIT?: RateLimit;

  // Optional, each read only by its own section (docs/admin.md says how to make one).
  /** Account Analytics Read, Workers Scripts Read, Workers CI Read. */
  ADMIN_CLOUDFLARE_TOKEN?: string;
  /**
   * Workers Logs for the log gate (logs.ts): a user token whose only grant
   * is the Workers role Metadata Read-Only, which reads logs, metrics and
   * settings but not code or secrets, and changes nothing.
   */
  ADMIN_CLOUDFLARE_LOGS_TOKEN?: string;
  /** A Supabase access token: project health, Edge Functions and log counts. */
  ADMIN_SUPABASE_TOKEN?: string;
  /** Read-only, for Actions runs; without it GitHub's anonymous limit applies, which a Worker shares. */
  ADMIN_GITHUB_TOKEN?: string;
  /** An Expo robot's access token, for builds, submissions and updates. */
  ADMIN_EXPO_TOKEN?: string;
  /** A Google service account's key file (JSON) that Play Console lets view app information. */
  ADMIN_GOOGLE_PLAY_KEY?: string;
  /** An App Store Connect API key as JSON: issuerId, keyId and the .p8 privateKey. */
  ADMIN_APP_STORE_KEY?: string;

  ADMIN_RATE_LIMIT?: RateLimit;
  /** The app Worker's JobStatus entrypoint (apps/web/worker/jobStatus.ts): read-only, one method. */
  APP_JOBS?: JobStatusRpc;
  /**
   * The app Worker's OpsActions entrypoint (apps/web/worker/opsActions.ts):
   * it checks the person's own token again and acts with its own key, so
   * this Worker still holds no writer's key (decisions.md 162).
   */
  APP_ACTIONS?: {
    perform(token: string, action: unknown): Promise<{ ok: true; result: string } | { ok: false; status: number; error: string }>;
    /** The chat on the map of the videos and the issues: a question, the rest of an answer, and Stop. */
    mapAsk(token: string, question: unknown): Promise<MapAnswer>;
    mapFollow(token: string, id: string, from: number): Promise<MapAnswer>;
    mapStop(token: string, id: string): Promise<void>;
    /** "Apply" on that map: where the draft is that becomes the approved flow, or a check, an approval, a stop. */
    mapFlow(token: string, input: unknown): Promise<{ ok: true; launch: unknown } | { ok: false; status: number; error: string }>;
  };
}

/** A comma-separated var as trimmed, non-empty items. */
export const list = (value: string | undefined): string[] =>
  (value ?? '').split(',').map((s) => s.trim()).filter(Boolean);
