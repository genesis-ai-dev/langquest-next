import { createClient } from '@supabase/supabase-js';
import { SupabaseTransport } from '@langquest-next/sync';
import { handleApi } from './api';
import type { OrgStub } from './agent/http';
import { supabaseAgentStore } from './agent/store';
import { sha256Hex } from './agent/tokens';
import { ORG_STREAM } from '@langquest-next/core';
import { r2Bucket } from './r2';
import { r2ExportBucket, supabaseExportStore } from './orgExports';
import { serviceClient, type Env } from './env';
import { claimsVerifier, sessionLiveCheck } from './identity';
import { publishLangQuestTimings } from './timings';
import { checkImports, publishStaffImports, runImports } from '../../../server/publisherImport';
import { RequestTally, routeClass, untimed, watchIgnored } from './requestTally';
import { errorClassOf, jobRunSink, type JobRun } from '../../../server/jobRuns';
import { DbError } from '../../../server/dbError';
import { PLAN_TRIES } from '../../../server/userIssues';
import { dueWithNow, type Checked } from '../../../server/lineResolves';
import { ownsResponse, withSecurityHeaders } from './securityHeaders';
import { liveSessions } from './liveSessions';
import { cachedBlobAccess, cachedGlobalViewerOn, cachedIdentityOf, cachedOrgsOf, MAX_ENTRIES, TtlCache, type Identity } from './isolateCache';
import type { TokenRecord } from './agent/store';
import { JOB_TICK, jobsDue, startsRun, type TickResult } from './jobsModel';
import { checkStores, storeCheckDue } from './storeReleases';
import { isOpsPath, toOps } from './ops';
import { pokeInBatches } from './batches';
import { handleDownload, handleWatch } from './tutorialVideos';
import { githubOidc } from './githubOidc';
import { fileSuggestion } from './fileSuggestion';
import { nearbySigner, parseCertKeys, subtleSha256, subtleVerify, type NearbySigner } from './nearbyKeys';
import type { AccountDeps } from './nearbyJoin';

export { OrgSnapshot } from './orgSnapshot';
export { JobRunner } from './jobs';
export { JobStatus } from './jobStatus';
export { OpsActions } from './opsActions';

/**
 * A job tick: start each job due (jobsModel.ts jobsDue), never waiting for a
 * run. Its job run counts what started, what was found still running, what
 * is switched off and what could not start, and names the first failure.
 */
async function startJobs(env: Env, scheduledTime: number): Promise<JobRun> {
  const startedAt = Date.now();
  // In the order they were due, so the run's error class is the same first failure each time (jobsModel.ts startsRun).
  const results = await Promise.all(jobsDue(scheduledTime).map(({ key, all }): Promise<TickResult> =>
    env.JOBS.get(env.JOBS.idFromName(key)).tick(all ? { all } : {})
      .then((answer) => ({ key, answer }), (error: unknown) => {
        console.error(`job ${key} did not start`, error);
        return { key, error };
      })));
  return startsRun(results, startedAt, Date.now());
}

/** How long a schedule spends on imports: well inside a scheduled run's 15 minutes. */
const IMPORT_BUDGET_MS = 8 * 60_000;

/**
 * The import tick (wrangler.jsonc triggers): every minute, so an import goes
 * on as soon as the last turn let it go. A turn stops at IMPORT_BYTES of
 * the source's JSON, about a minute of work, so the Worker's memory and CPU
 * per turn are as before; at ten minutes the imports waited nine of every
 * ten (Caleb Koster, 2026-12-04, decision 174 amended).
 */
// Not exported: the Worker's entry module may export only handlers and classes (workerd refuses a string).
const IMPORT_TICK = '* * * * *';

/**
 * One import turn: steps until the budget is spent, then LangQuest's own runs
 * that are ready are published. A turn with nothing to do leaves no job run,
 * so the record holds a row a minute only while an import is building.
 */
/** The media type of a file an import keeps (a DBL recording, a film's copy or its still picture), by its format. */
const IMPORT_FILE_TYPES: Record<string, string> = { mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', mp4: 'video/mp4', jpg: 'image/jpeg' };

async function importTurn(env: Env): Promise<JobRun | null> {
  const startedAt = Date.now();
  const n = { importSteps: 0, importFailed: 0, importsPublished: 0, importPublishFailed: 0 };
  const errors: unknown[] = [];
  // Organizations' imports of their own material (decisions.md 174).
  await runImports(serviceClient(env), {
    fetch: (input, init) => fetch(input, init), ...(env.DBL_API_URL ? { dblBase: env.DBL_API_URL } : {}),
    // A DBL recording or a film's copy, kept where the organization's guide files are; R2 checks the bytes against the hash.
    keepFile: async (orgId, hash, bytes, format) => {
      const [body, length] = bytes instanceof Uint8Array ? [bytes, bytes.length] : [bytes.body, bytes.length];
      const { size } = await r2Bucket(env.BLOBS).put(`${orgId}/${ORG_STREAM}/${hash}.${format}`, body, length, hash, IMPORT_FILE_TYPES[format] ?? 'application/octet-stream');
      const { error } = await serviceClient(env).rpc('record_blob', { p_org: orgId, p_stream: ORG_STREAM, p_hash: hash, p_size: size });
      if (error) throw new Error(`record_blob: ${error.message}`);
    },
    hasFile: async (orgId, hash, format) => !!(await r2Bucket(env.BLOBS).head(`${orgId}/${ORG_STREAM}/${hash}.${format}`)),
    ...(env.VIDEO_COPIES_URL ? { videoCopies: env.VIDEO_COPIES_URL } : {})
  }, IMPORT_BUDGET_MS).then((r) => {
    n.importSteps = r.steps;
    // The first step's own error, so the run names what failed (its SQLSTATE, a source's status), not "Error".
    if (r.errors) throw r.firstError ?? new Error(`${r.errors} import step failed`);
  }).catch((e: unknown) => { n.importFailed = 1; errors.push(e); console.error('imports', e); });
  // Then LangQuest's own runs that staff asked for, once ready: its organization has no admin in the app to publish them.
  await publishStaffImports(serviceClient(env), { fetch: (input, init) => fetch(input, init) }).then((published) => {
    n.importsPublished = published;
    if (published) console.log(`imports: ${published} of LangQuest's runs published`);
  }).catch((e: unknown) => { n.importPublishFailed = 1; errors.push(e); console.error('import publish', e); });
  if (!errors.length && !n.importSteps && !n.importsPublished) return null;
  return {
    job: 'worker_cron', startedAt, ms: Date.now() - startedAt, n,
    outcome: errors.length === 0 ? 'ok' : n.importSteps || n.importsPublished ? 'partial' : 'error',
    ...(errors.length ? { errorClass: errorClassOf(errors[0]) } : {})
  };
}

/** Compared by digest, so the time taken says nothing about the secret. */
async function sameSecret(given: string, expected: string): Promise<boolean> {
  const [a, b] = await Promise.all([sha256Hex(given), sha256Hex(expected)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** This isolate's request counts (requestTally.ts), written as a job run at most once a minute. */
const tally = new RequestTally();

/** Write the tally when a minute has passed, after the response, never holding it up. */
function flushTally(env: Env, ctx: ExecutionContext): void {
  const run = tally.take();
  if (run) ctx.waitUntil(jobRunSink(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY)(run));
}

/** One per isolate, so its answers outlive a request. */
let sessionLive: ((sessionId: string) => Promise<boolean>) | null = null;
/** This isolate's token and file-access caches (isolateCache.ts); an isolate's secrets do not change, so the first request's env serves them all. */
let identityOfCached: ((token: string) => Promise<Identity | null>) | null = null;
let globalViewerOnCached: ((profileId: string, aal: string | undefined) => Promise<boolean>) | null = null;
let orgsOfCached: ((profileId: string) => Promise<string[]>) | null = null;
/** The accounts the watch for user issues leaves out, kept in the isolate (requestTally.ts `watchIgnored`). */
let watchIgnoredCached: ((profileId: string) => Promise<boolean>) | null = null;
const tokenCache = new TtlCache<TokenRecord>(MAX_ENTRIES);
/** GitHub's signing keys, kept in the isolate (githubOidc.ts). */
let githubOidcCached: ReturnType<typeof githubOidc> | null = null;
let blobAccessCached: ((key: string, profileId: string, write: boolean, aal?: string) => Promise<boolean>) | null = null;
/** Nearby sync's key, imported once per isolate (nearbyKeys.ts), and its callers' identity with the session asked every time. */
let nearbySignerCached: Promise<NearbySigner | null> | null = null;
let nearbyCallerCached: ((token: string) => Promise<Identity | null>) | null = null;
/** The public keys phones trust, read once per isolate: a batch's chain is checked against them (relay.ts). */
let nearbyRootKeysCached: Map<string, string> | null = null;

/** Never shown or stored anywhere, as `join` makes one: a newcomer signs in by key, then by a helper's code. */
function randomPassword(): string {
  return [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** A newcomer's account in the database and Auth (nearbyJoin.ts), for the join route and the relay alike. */
function newcomerAccounts(env: Env): Omit<AccountDeps, 'rootKeys' | 'verify' | 'sha256'> {
  return {
    // `p_made_at` only for a link that has one, so a link from an older build still reaches a database before it (decision 240 as amended).
    state: async ({ profileId, key, salt, pass, roleId, madeAt }) => await serviceClient(env).rpc('nearby_join_state', {
      p_profile: profileId, p_key: key, p_salt: salt, p_pass: pass, p_role: roleId, ...(madeAt !== undefined ? { p_made_at: madeAt } : {})
    }),
    finish: async ({ profileId, key, salt, deviceId, name, pass, roleId, token, madeAt }) => await serviceClient(env).rpc('nearby_join_finish', {
      p_profile: profileId, p_key: key, p_salt: salt, p_install: deviceId, p_name: name, p_pass: pass, p_role: roleId, p_token: token ?? null,
      ...(madeAt !== undefined ? { p_made_at: madeAt } : {})
    }),
    preview: async (token) => await serviceClient(env).rpc('preview_invite', { p_token: token }),
    // `managed` makes it a looked-after account to the server, and `chain_key` says which key reaches it; only the service role writes app_metadata.
    createUser: async ({ id, email, chainKey }) => {
      const made = await serviceClient(env).auth.admin.createUser({
        id, email, password: randomPassword(), email_confirm: true, user_metadata: { has_password: false }, app_metadata: { managed: true, chain_key: chainKey }
      });
      return { error: made.error ? { message: made.error.message } : null };
    },
    random: () => crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32
  };
}

/** The app's Worker: `/api/*` here, everything else is the built page. */
export default {
  async fetch(request, env, ctx) {
    const route = routeClass(request.method, new URL(request.url).pathname);
    let response: Response;
    const began = Date.now();
    try {
      response = await serve(request, env, ctx);
    } catch (e) {
      if (route) tally.add(route, 500, Date.now() - began);
      flushTally(env, ctx);
      throw e;
    }
    if (route) tally.add(route, response.status, untimed.has(request) ? undefined : Date.now() - began);
    flushTally(env, ctx);
    // The built page gets its headers from the `_headers` file; what the Worker answers itself (the routes in
    // wrangler's run_worker_first) never passes through it, so it is given the same three here.
    return ownsResponse(new URL(request.url), request) ? withSecurityHeaders(response) : response;
  },
  // The Worker's crons (wrangler.jsonc). The job tick, every five minutes,
  // starts the server's heavy jobs in their container (jobs.ts, decisions.md
  // 141): the projection pass each time, the v2 import every 15 minutes. The
  // import tick, every minute, builds organizations' imports (importTurn). The
  // other, every ten, publishes verse timings asked for LangQuest's own
  // sources (worker/timings.ts), looks at published imports' sources for what
  // is new, deletes expired device grants, catches up
  // webhooks, and once an hour records the app version live in the stores
  // (worker/storeReleases.ts). Each part's failure is caught on its own, so one does not stop
  // the others, and each tick leaves a job run (diag.jobs `job_starts`,
  // `worker_cron`) saying which failed and how; an import tick only when it built,
  // published or failed.
  async scheduled(event, env, ctx) {
    if (event.cron === JOB_TICK) {
      ctx.waitUntil(startJobs(env, event.scheduledTime).then(jobRunSink(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY)));
      flushTally(env, ctx);
      return;
    }
    if (event.cron === IMPORT_TICK) {
      const sink = jobRunSink(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY);
      ctx.waitUntil(importTurn(env).then((run) => (run ? sink(run) : undefined)));
      flushTally(env, ctx);
      return;
    }
    const startedAt = Date.now();
    const n = { timingJobs: 0, timingsPublished: 0, timingsFailed: 0, importChecks: 0, importCheckFailed: 0, grantCleanupFailed: 0, webhookOrgs: 0, webhookCatchupFailed: 0, storeVersions: 0, storeCheckFailed: 0, appleStatus: 0, applePageStatus: 0, appleFound: 0, appleSource: 0, playStatus: 0, playRedirected: 0, playFound: 0 };
    // Each part's failure in a slot of its own, in the order below, so the run's error class is the first part's, not the first to finish.
    const PARTS = ['timingsFailed', 'importCheckFailed', 'grantCleanupFailed', 'webhookCatchupFailed', 'storeCheckFailed'] as const;
    const failures = new Map<number, unknown>();
    const failed = (key: typeof PARTS[number], what: string) => (e: unknown) => {
      n[key] = 1;
      failures.set(PARTS.indexOf(key), e);
      console.error(what, e);
    };
    const timings = publishLangQuestTimings(serviceClient(env)).then((r) => {
      n.timingJobs = r.jobs;
      n.timingsPublished = r.published;
      if (r.jobs) console.log(`timings: ${r.published} of ${r.jobs} jobs published`);
    }).catch(failed('timingsFailed', 'timings'));
    // Organizations' imports are built by the import tick, every minute (importTurn).
    // What is new at the sources of published imports, once a day each, for the importers' rows in the app.
    const checks = checkImports(serviceClient(env), { fetch: (input, init) => fetch(input, init), ...(env.DBL_API_URL ? { dblBase: env.DBL_API_URL } : {}) }).then((r) => {
      n.importChecks = r.checked;
      if (r.errors) throw r.firstError ?? new Error(`${r.errors} import check failed`);
    }).catch(failed('importCheckFailed', 'import checks'));
    // App requests for a token, a day after they lapsed: anyone may make one, so they must not pile up.
    const cleanup = supabaseAgentStore(serviceClient(env)).deleteGrantsExpiredBefore(new Date(Date.now() - 86_400_000).toISOString())
      .catch(failed('grantCleanupFailed', 'device grant cleanup'));
    // A poke the database lost, or never sent (no secret yet), waits at most this long (decisions.md 101).
    const catchUp = supabaseAgentStore(serviceClient(env)).webhookOrgs()
      .then((orgs) => {
        n.webhookOrgs = orgs.length;
        return pokeInBatches(orgs, (orgId) => env.ORG_SNAPSHOTS.get(env.ORG_SNAPSHOTS.idFromName(orgId)).webhookPoke(orgId));
      })
      .catch(failed('webhookCatchupFailed', 'webhook catch-up'));
    // Which app version is live in the stores, once an hour (storeReleases.ts, decisions.md 154).
    const stores = storeCheckDue(event.scheduledTime)
      ? checkStores(serviceClient(env)).then(({ live, counts, problems }) => {
          n.storeVersions = live.length;
          Object.assign(n, counts);
          if (problems.length) throw new Error(problems.join('; '));
        }).catch(failed('storeCheckFailed', 'store check'))
      : Promise.resolve();
    const run = Promise.all([timings, checks, cleanup, catchUp, stores]).then((): JobRun => {
      const errors = [...failures].sort(([a], [b]) => a - b).map(([, e]) => e);
      return {
        job: 'worker_cron', startedAt, ms: Date.now() - startedAt, n,
        outcome: errors.length === 0 ? 'ok' : errors.length < 5 ? 'partial' : 'error',
        ...(errors.length ? { errorClass: errorClassOf(errors[0]) } : {})
      };
    });
    ctx.waitUntil(run.then(jobRunSink(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY)));
    flushTally(env, ctx);
  }
} satisfies ExportedHandler<Env>;

/** Everything but the tally: `/api/*` here, everything else is the built page. */
async function serve(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  // The ops dashboard, a Worker of its own reached through the binding (ops.ts).
  if (isOpsPath(url.pathname)) return toOps(request, env.OPS);
  if (url.pathname === '/connect' && request.method === 'GET') {
    // The pages' words (about 195 KB of JSON) are read only when a page is asked for, not on every cold start.
    const [{ connectPage }, { pageLanguage }] = await Promise.all([import('./agent/connectPage'), import('./i18n/pages')]);
    return connectPage({ supabaseUrl: env.SUPABASE_URL, anonKey: env.SUPABASE_ANON_KEY ?? '' }, pageLanguage(request));
  }
  // A shared review link (agent/links.ts); the page checks the code with the API.
  const review = /^\/r\/([A-Za-z0-9_-]{22})\/?$/.exec(url.pathname);
  if (review && request.method === 'GET') {
    const [{ reviewPage }, { pageLanguage }] = await Promise.all([import('./agent/reviewPage'), import('./i18n/pages')]);
    return reviewPage(review[1]!, pageLanguage(request));
  }
  // The tutorial videos in the reader's language, to play or download (videosPage.ts, decisions.md 187).
  if (url.pathname === '/videos' && request.method === 'GET') {
    const [{ videosPage, pageVideos }, { pageLanguage }] = await Promise.all([import('./videosPage'), import('./i18n/pages')]);
    const language = pageLanguage(request);
    const { data, error } = await serviceClient(env).rpc('ops_tutorial_list', { p_language: language });
    if (error) console.error(`ops_tutorial_list ${language}:`, error.message);
    return videosPage(language, error ? null : pageVideos(data));
  }
  // The videos the help page can link, in the app's language (LAN-244, docs/decisions/2026-11-17-help-page-tutorial-video-links.md): the same list as /videos, as JSON, with each screen's videos.
  if (url.pathname === '/api/tutorial-links' && request.method === 'GET') {
    const [{ pageVideos }, { pageLanguage }, { SCREEN_TUTORIALS }] = await Promise.all([import('./videosPage'), import('./i18n/pages'), import('./tutorialScreens')]);
    const language = pageLanguage(request);
    const { data, error } = await serviceClient(env).rpc('ops_tutorial_list', { p_language: language });
    if (error) {
      console.error(`ops_tutorial_list ${language}:`, error.message);
      return Response.json({ language, videos: [], screens: {} }, { status: 503, headers: { 'cache-control': 'no-store' } });
    }
    // Only the language asked for: a language with no approved catalog is answered in English, and its people get no English video (docs/decisions/2026-11-17-help-page-tutorial-video-links.md).
    const exact = url.searchParams.get('lang') === language;
    const videos = (exact ? pageVideos(data) : []).map((v) => ({ tutorial: v.tutorial, sha256: v.sha256, youtube: v.youtube, title: v.title }));
    // Each screen's videos, best first (tutorialScreens.ts): the table stays here, out of the app's download.
    return Response.json({ language, videos, screens: SCREEN_TUTORIALS }, { headers: { 'cache-control': 'public, max-age=300' } });
  }
  // The public roadmap: the page, an item's picture, and what a reader sends (roadmap.ts, docs/roadmap.md).
  if (url.pathname === '/roadmap' || url.pathname.startsWith('/roadmap/')) {
    const [{ handleRoadmap }, { pageLanguage }] = await Promise.all([import('./roadmap'), import('./i18n/pages')]);
    const answer = await handleRoadmap(request, {
      list: async () => {
        const { data, error } = await serviceClient(env).rpc('ops_roadmap_list');
        if (error) throw new Error(error.message);
        return data;
      },
      picture: async (id) => {
        const { data, error } = await serviceClient(env).rpc('ops_roadmap_picture', { p_id: id });
        if (error) throw new Error(error.message);
        return typeof data === 'string' ? data : null;
      },
      send: async (row) => {
        const { data, error } = await serviceClient(env).rpc('ops_roadmap_send', {
          p_item: row.item, p_importance: row.importance, p_words: row.words, p_email: row.email, p_language: row.language
        });
        if (error) throw new Error(error.message);
        return String(data);
      },
      allowed: async (req) => !env.ROADMAP_RATE_LIMIT || (await env.ROADMAP_RATE_LIMIT.limit({ key: req.headers.get('cf-connecting-ip') ?? 'unknown' })).success,
      language: pageLanguage
    });
    if (answer) return answer;
  }
  // A tutorial video to download, by a link that lasts (decisions.md 187), linked from its description on YouTube.
  if (url.pathname.startsWith('/v/') && url.pathname.endsWith('.mp4')) {
    return handleDownload(request, async (tutorial, language) => {
      const { data, error } = await serviceClient(env).rpc('ops_tutorial_download', { p_tutorial: tutorial, p_language: language });
      if (error) throw new Error(error.message);
      return typeof data === 'string' ? data : null;
    });
  }
  // A tutorial video in another language, linked from each video's description on YouTube.
  if (url.pathname.startsWith('/v/')) {
    return handleWatch(request, async (tutorial, language) => {
      const { data, error } = await serviceClient(env).rpc('ops_tutorial_watch', { p_tutorial: tutorial, p_language: language });
      if (error) throw new Error(error.message);
      return typeof data === 'string' ? data : null;
    });
  }
  // A carried build's APK, for a carrier's browser (apk.ts, docs/nearby-sync-plan.md 14.4); anything else under /apk/ is 404.
  if (url.pathname.startsWith('/apk/')) {
    const { serveApk } = await import('./apk');
    return serveApk(request, env.APKS);
  }
  if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
  // The database says an organization's log moved (decisions.md 101); its object looks a few seconds later.
  if (url.pathname === '/api/internal/poke' && request.method === 'POST') {
    if (!env.WEBHOOK_POKE_SECRET || !(await sameSecret(request.headers.get('x-poke-secret') ?? '', env.WEBHOOK_POKE_SECRET))) return new Response(null, { status: 401 });
    const orgId = ((await request.json().catch(() => null)) as { orgId?: unknown } | null)?.orgId;
    if (typeof orgId !== 'string' || !orgId) return new Response(null, { status: 400 });
    ctx.waitUntil(env.ORG_SNAPSHOTS.get(env.ORG_SNAPSHOTS.idFromName(orgId)).webhookPoke(orgId));
    return new Response(null, { status: 202 });
  }
  // Verified here against the project's signing keys when it has
  // asymmetric ones (the keys are fetched once and cached); otherwise
  // supabase-js asks Auth, as getUser did.
  // A session signed out since (a lost phone, a deleted account) no longer counts (liveSessions.ts).
  sessionLive ??= liveSessions(sessionLiveCheck(serviceClient(env)));
  // A verified token is remembered for up to a minute (decisions.md 121); its session is asked about every time (118).
  const identityOf = identityOfCached ??= cachedIdentityOf(claimsVerifier(serviceClient(env)), Date.now, (sessionId) => sessionLive!(sessionId));
  const profileOf = async (token: string) => (await identityOf(token))?.profileId ?? null;
  const recordBlob = async (orgId: string, streamId: string, hash: string, size: number) => {
    const { error } = await serviceClient(env).rpc('record_blob', { p_org: orgId, p_stream: streamId, p_hash: hash, p_size: size });
    if (error) throw new Error(`record_blob: ${error.message}`);
  };
  const orgObject = (orgId: string) => env.ORG_SNAPSHOTS.get(env.ORG_SNAPSHOTS.idFromName(orgId));
  const agentStore = supabaseAgentStore(serviceClient(env));
  return handleApi(request, {
    profileOf,
    orgsOf: (orgsOfCached ??= cachedOrgsOf((profileId) => agentStore.orgsOf(profileId))),
    reports: (orgId, profileId, fresh, everyLanguage) => orgObject(orgId).reports(orgId, profileId, fresh, everyLanguage),
    // A Global Viewer reads every organization's reports, on an aal2 session only (decisions.md 158).
    globalViewerOn: async (token) => {
      const who = await identityOf(token);
      if (!who) return false;
      globalViewerOnCached ??= cachedGlobalViewerOn(async (profileId) => {
        const { data, error } = await serviceClient(env).rpc('_gv_on', { p_profile: profileId, p_aal: 'aal2' });
        if (error) throw new Error(`_gv_on: ${error.message}`);
        return data === true;
      });
      return globalViewerOnCached(who.profileId, who.aal);
    },
    bible: {
      key: env.BIBLE_BRAIN_ACCESS_KEY, cache: caches.default, waitUntil: (p) => ctx.waitUntil(p),
      // The team's own accounts' Bible requests are counted, not timed (requestTally.ts `untimed`, LAN-382).
      caller: async (profileId) => {
        watchIgnoredCached ??= watchIgnored(async () => {
          const { data, error } = await serviceClient(env).rpc('watch_ignored_profiles');
          if (error) throw new Error(`watch_ignored_profiles: ${error.message}`);
          return Array.isArray(data) ? data.filter((x): x is string => typeof x === 'string') : [];
        });
        if (await watchIgnoredCached(profileId)) untimed.add(request);
      }
    },
    languoids: {
      load: async () => {
        const { data, error } = await serviceClient(env).rpc('languoid_explorer');
        if (error) throw new Error(`languoid_explorer: ${error.message}`);
        return data;
      },
      cache: caches.default,
      waitUntil: (p) => ctx.waitUntil(p)
    },
    blobs: {
      bucket: r2Bucket(env.BLOBS),
      serviceKey: env.SUPABASE_SERVICE_ROLE_KEY,
      // Remembered per person, stream and mode for a minute (decisions.md 121).
      identityOf,
      // A Global Viewer reads only on aal2 (decisions.md 158), so the level goes with the question. Only
      // aal2 is sent: any other level answers as an unknown one does, and the call keeps working on a
      // database the Worker reaches before the migration that added p_aal.
      mayUse: blobAccessCached ??= cachedBlobAccess(async (key, profileId, write, aal) => {
        const { data, error } = await serviceClient(env).rpc('blob_access', {
          p_name: key, p_profile: profileId, p_write: write, ...(aal === 'aal2' ? { p_aal: aal } : {})
        });
        if (error) throw new Error(`blob_access: ${error.message}`);
        return data === true;
      }),
      record: recordBlob,
      // Asked every time, never through cachedBlobAccess, which remembers per person and stream: one file allowed
      // by naming an event would open the whole stream for a minute (docs/nearby-sync-plan.md section 6, Files).
      namedBy: async (key, profileId, eventId) => {
        const { data, error } = await serviceClient(env).rpc('blob_named_by', { p_name: key, p_profile: profileId, p_event: eventId });
        if (error) throw new Error(`blob_named_by: ${error.message}`);
        return data === true;
      },
      tally: (step, status) => tally.add(step, status)
    },
    agent: {
      store: agentStore,
      tokenCache,
      waitUntil: (p) => ctx.waitUntil(p),
      profileOf,
      org: (orgId): OrgStub => {
        const object = orgObject(orgId);
        // Durable Object stubs wrap answers in RPC types; the values are plain data.
        const plain = <T>(p: Promise<unknown>) => p as Promise<T>;
        return {
          read: (grant, q) => plain(object.agentRead(orgId, grant, q, url.origin)),
          write: (grant, w) => plain(object.agentWrite(orgId, grant, w, url.origin)),
          admin: (grant, call) => plain(object.agentAdmin(orgId, grant, call)),
          access: (profileId) => plain(object.agentAccess(orgId, profileId)),
          spend: (key) => plain(object.agentSpend(orgId, key)),
          spendWrite: (key) => plain(object.agentSpendWrite(orgId, key)),
          linkOpen: (link) => plain(object.agentLinkOpen(orgId, link)),
          mayRevokeLink: (profileId, link) => plain(object.agentMayRevokeLink(orgId, profileId, link)),
          checkLink: (profileId, spec) => plain(object.agentCheckLink(orgId, profileId, spec)),
          linkInfo: (link) => plain(object.agentLinkInfo(orgId, link, url.origin)),
          linkReview: (link, input) => plain(object.agentLinkReview(orgId, link, input)),
          changes: (grant, languageId, after, limit) => plain(object.agentChanges(orgId, grant, languageId, after, limit)),
          scanWebhooks: () => plain(object.agentScanWebhooks(orgId)),
          webhooksEnded: (webhooks) => plain(object.agentWebhooksEnded(orgId, webhooks)),
          pingWebhook: (webhook) => plain(object.agentPingWebhook(orgId, webhook)),
          webhookDeliveries: (webhookId) => plain(object.agentWebhookDeliveries(orgId, webhookId))
        };
      },
      // Named by its hash like every file (decision 69); R2 checks the bytes against it.
      publicAllowed: async (req, what) => {
        const limiter = what === 'device' ? env.DEVICE_RATE_LIMIT : env.LINK_RATE_LIMIT;
        if (!limiter) return true;
        const { success } = await limiter.limit({ key: req.headers.get('cf-connecting-ip') ?? 'unknown' });
        return success;
      },
      saveVoiceNote: async (orgId, languageId, bytes, format) => {
        const hash = await sha256Hex(bytes);
        const { size } = await r2Bucket(env.BLOBS).put(`${orgId}/${languageId}/${hash}.${format}`, bytes, bytes.length, hash, format === 'm4a' ? 'audio/mp4' : 'audio/wav');
        await recordBlob(orgId, languageId, hash, size);
        return hash;
      }
    },
    // The Digital Bible Library (dbl.ts): an organization's own key, kept in Vault, and the Bibles it opens.
    dbl: {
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
    },
    // The organization export (orgExports.ts, decisions.md 206): an admin asks, the job container builds one zip in R2.
    orgExports: {
      serviceKey: env.SUPABASE_SERVICE_ROLE_KEY,
      profileOf,
      // Organization-scope Manage roles: the Organization Admin role, and no other (core `SEED_ROLES`).
      mayExport: async (orgId, profileId) => {
        const { data, error } = await serviceClient(env).rpc('org_privileges', { p_org: orgId, p_profile: profileId, p_language: null });
        if (error) throw new Error(`org_privileges: ${error.message}`);
        return Array.isArray(data) && data.includes('manage_roles');
      },
      languagesOf: async (orgId) => {
        const { data, error } = await serviceClient(env).from('stream_cursors').select('stream_id').eq('org_id', orgId);
        if (error) throw new Error(`stream_cursors: ${error.message}`);
        return (data as { stream_id: string }[]).map((r) => r.stream_id);
      },
      store: supabaseExportStore(serviceClient(env)),
      bucket: r2ExportBucket(env.BLOBS),
      start: () => env.JOBS.get(env.JOBS.idFromName('org-export')).run({ again: true }),
      now: () => Date.now()
    },
    // The filming saying its films are in: the intake starts, and the publish after it (tutorialFilmed.ts, decisions.md 192).
    tutorialFilmed: {
      verify: githubOidcCached ??= githubOidc((input, init) => fetch(input, init)),
      intake: () => env.JOBS.get(env.JOBS.idFromName('tutorial-intake')).run({ again: true }),
      languages: async () => {
        const { data, error } = await serviceClient(env).rpc('ops_tutorial_filming_languages');
        if (error) throw new Error(`ops_tutorial_filming_languages: ${error.message}`);
        return (data as string[]) ?? [];
      }
    },
    // Claude's nightly look at the tutorial videos' feedback (tutorialReview.ts, decisions.md 186).
    tutorialReview: {
      verify: githubOidcCached ??= githubOidc((input, init) => fetch(input, init)),
      state: async () => {
        const { data, error } = await serviceClient(env).rpc('ops_tutorial_review_state');
        if (error) throw new DbError('ops_tutorial_review_state', error.code, `ops_tutorial_review_state: ${error.message}`);
        return data;
      },
      reviewed: async (review) => {
        const { data, error } = await serviceClient(env).rpc('ops_tutorial_reviewed', { p: review });
        if (error) throw new DbError('ops_tutorial_reviewed', error.code, `ops_tutorial_reviewed: ${error.message}`);
        return data;
      },
      fixes: async (limit) => {
        const { data, error } = await serviceClient(env).rpc('ops_tutorial_fixes', { p_limit: limit });
        if (error) throw new Error(`ops_tutorial_fixes: ${error.message}`);
        return data;
      },
      fixed: async (u, runUrl) => {
        const { data, error } = await serviceClient(env).rpc('ops_tutorial_fixed', { p_id: u.id, p_state: u.state, p_pr: u.pr, p_run: runUrl, p_note: u.note });
        if (error) throw new Error(`ops_tutorial_fixed: ${error.message}`);
        if (data !== 'ok' || !u.app) return data as string;
        // The cause is in the app: the agent team fixes it, as if the admin who said yes had tapped Fix it.
        const handed = await serviceClient(env).rpc('ops_tutorial_fix_to_app', { p_id: u.id });
        if (handed.error) throw new Error(`ops_tutorial_fix_to_app: ${handed.error.message}`);
        if (handed.data !== 'handed') return `ok:${String(handed.data)}`;
        // Filed in Linear now, as Fix it on the card does; without a key, or when Linear fails, the comments job files it at night.
        await fileSuggestion(serviceClient(env), env.LINEAR_API_KEY, u.id).catch((e: unknown) => console.error(`tutorial fix to app: ${e instanceof Error ? e.name : 'unknown'}`));
        return 'ok:handed';
      },
      refilmed: async (r) => {
        const { data, error } = await serviceClient(env).rpc('ops_tutorial_app_refilmed', { p_id: r.id, p_pr: r.pr });
        if (error) throw new Error(`ops_tutorial_app_refilmed: ${error.message}`);
        return data as string;
      },
      fixedElsewhere: async (r) => {
        const { data, error } = await serviceClient(env).rpc('ops_tutorial_fixed_elsewhere', { p_id: r.id, p_pr: r.pr, p_merged_at: r.mergedAt, p_file: r.file });
        if (error) throw new Error(`ops_tutorial_fixed_elsewhere: ${error.message}`);
        return data as string;
      },
      record: jobRunSink(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY),
      now: () => Date.now()
    },
    // Nearby sync's certificates and attestations (nearby.ts, docs/nearby-sync-plan.md 5.12).
    nearby: {
      signer: () => (nearbySignerCached ??= nearbySigner(env.NEARBY_SIGNING_KEY, env.NEARBY_CERT_KEYS)),
      // Not liveSessions: its 30-second cache would let a phone whose sessions were just ended make a new key, and it
      // takes a database it cannot reach as a yes. sessionLiveCheck asks every time and throws then.
      certificateCaller: async (token) => {
        nearbyCallerCached ??= cachedIdentityOf(claimsVerifier(serviceClient(env)), Date.now, sessionLiveCheck(serviceClient(env)));
        return (await nearbyCallerCached(token))?.profileId ?? null;
      },
      profileOf,
      allowed: async (profileId) => !env.NEARBY_RATE_LIMIT || (await env.NEARBY_RATE_LIMIT.limit({ key: profileId })).success,
      facts: async (profileId, deviceId, publicKey, languages) => await serviceClient(env).rpc('nearby_certificate_facts', {
        p_profile: profileId, p_install: deviceId, p_key: publicKey, p_languages: languages
      }),
      nearbyOn: async (orgId) => await serviceClient(env).rpc('_org_feature_on', { p_org: orgId, p_feature: 'nearby' }),
      // The caller's own token, so pull_events' can_read_stream decides; mapped as every phone maps a pull.
      pullAs: (token, orgId, streamId, afterSeq, limit) => {
        if (!env.SUPABASE_ANON_KEY) throw new Error('SUPABASE_ANON_KEY is not set');
        const asCaller = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
          global: { headers: { authorization: `Bearer ${token}` } },
          auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
        });
        return new SupabaseTransport(asCaller).pull(orgId, streamId, afterSeq, limit);
      },
      now: () => Date.now(),
      verify: subtleVerify,
      sha256: subtleSha256
    },
    // A newcomer's first contact (nearbyJoin.ts, docs/nearby-sync-plan.md 14.1), and the account the relay shares with it.
    join: {
      ...newcomerAccounts(env),
      rootKeys: () => (nearbyRootKeysCached ??= parseCertKeys(env.NEARBY_CERT_KEYS)),
      allowed: async (address) => !env.JOIN_RATE_LIMIT || (await env.JOIN_RATE_LIMIT.limit({ key: address })).success,
      // Supabase's own one-time sign-in token, made and used here and never sent anywhere (supabase/functions/_shared/session.ts).
      signIn: async (email) => {
        if (!env.SUPABASE_ANON_KEY) throw new Error('SUPABASE_ANON_KEY is not set');
        const link = await serviceClient(env).auth.admin.generateLink({ type: 'magiclink', email });
        const tokenHash = link.data?.properties?.hashed_token;
        if (link.error || !tokenHash) throw new Error(link.error?.message ?? 'no sign-in token');
        const anon = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
        const { data, error } = await anon.auth.verifyOtp({ token_hash: tokenHash, type: 'magiclink' });
        if (error || !data.session) throw new Error(error?.message ?? 'no session');
        return { access_token: data.session.access_token, refresh_token: data.session.refresh_token };
      },
      verify: subtleVerify,
      sha256: subtleSha256
    },
    // Teammates' signed work, delivered by whichever phone reaches the server (relay.ts, docs/nearby-sync-plan.md section 6).
    relay: {
      accounts: newcomerAccounts(env),
      rootKeys: () => (nearbyRootKeysCached ??= parseCertKeys(env.NEARBY_CERT_KEYS)),
      profileOf,
      mayRead: async (orgId, streamId, profileId) => await serviceClient(env).rpc('can_read_stream', { p_org: orgId, p_stream: streamId, p_profile: profileId }),
      append: async (author, key, events, clientVersion) => await serviceClient(env).rpc('relay_append_events', {
        p_author: author, p_key: key, p_events: events, p_client_version: clientVersion
      }),
      verify: subtleVerify,
      sha256: subtleSha256
    },
    // Questions from the ops dashboard's cards, every 5 minutes from GitHub Actions (cardQuestions.ts,
    // docs/decisions/2026-11-23-ask-claude-from-every-dashboard-card.md).
    cardQuestions: {
      verify: githubOidcCached ??= githubOidc((input, init) => fetch(input, init)),
      waiting: async () => {
        const { data, error } = await serviceClient(env).rpc('ops_card_questions_waiting');
        if (error) throw new Error(`ops_card_questions_waiting: ${error.message}`);
        return data ?? [];
      },
      done: async (answered) => {
        const { data, error } = await serviceClient(env).rpc('ops_card_questions_done', { p: answered });
        if (error) throw new Error(`ops_card_questions_done: ${error.message}`);
        return data as { taken: number; answered: number };
      },
      // Resolved lines for Claude to check, each with its line's words now
      // (docs/decisions/2026-11-24-a-resolved-line-comes-back-with-its-problem.md).
      ...(env.OPS_LINES?.shown ? {
        dueResolves: async () => {
          const { data, error } = await serviceClient(env).rpc('ops_line_resolves_due');
          if (error) throw new Error(`ops_line_resolves_due: ${error.message}`);
          if (!Array.isArray(data) || !data.length) return [];
          return dueWithNow(data, (await env.OPS_LINES?.shown?.()) ?? []);
        },
        checked: async (checked: Checked) => {
          const { data, error } = await serviceClient(env).rpc('ops_line_resolves_checked', { p: checked });
          if (error) throw new Error(`ops_line_resolves_checked: ${error.message}`);
          return { checked: Number(data) || 0 };
        }
      } : {})
    },
    // The watch for user issues, every 15 minutes from GitHub Actions (userIssues.ts, decisions.md 202).
    userIssues: {
      verify: githubOidcCached ??= githubOidc((input, init) => fetch(input, init)),
      watch: async () => {
        // The dashboard's lines that need a Linear issue; without them the watch still reads the records.
        // Before the admin Worker has OpsLines, the call fails: the watch goes on without them.
        const lines = await Promise.resolve().then(() => env.OPS_LINES?.lines() ?? []).catch((e: unknown) => {
          console.error(`ops lines: ${e instanceof Error ? e.name : 'unknown'}`);
          return [];
        });
        const { data, error } = await serviceClient(env).rpc('ops_user_issue_watch', { p_lines: lines });
        if (error) throw new DbError('ops_user_issue_watch', error.code, `ops_user_issue_watch: ${error.message}`);
        // A resolved line whose problem went from the page ends, so it shows when the problem comes back
        // (docs/decisions/2026-11-24-a-resolved-line-comes-back-with-its-problem.md). A failure here never stops the watch.
        await Promise.resolve().then(async () => {
          const seen = await env.OPS_LINES?.present?.();
          if (!seen) return;
          const ended = await serviceClient(env).rpc('ops_line_resolves_seen', { p_lines: seen.lines, p_parts: seen.parts });
          if (ended.error) console.error(`ops_line_resolves_seen: ${ended.error.code ?? 'unknown'}`);
        }).catch((e: unknown) => console.error(`ops lines present: ${e instanceof Error ? e.name : 'unknown'}`));
        // Each dashboard page's count of lines now, kept as the day's value for the menu's small lines
        // (docs/decisions/2026-11-18-ops-dashboard-menu-and-overview.md). A failure here never stops the watch.
        await Promise.resolve().then(async () => {
          const counts = await env.OPS_LINES?.counts?.();
          if (!counts) return;
          const kept = await serviceClient(env).rpc('ops_nav_counts_seen', { p: counts });
          if (kept.error) console.error(`ops_nav_counts_seen: ${kept.error.code ?? 'unknown'}`);
        }).catch((e: unknown) => console.error(`ops nav counts: ${e instanceof Error ? e.name : 'unknown'}`));
        // The issues an admin left an instruction on. Before its migration is there, the watch goes on without them.
        const notes = await serviceClient(env).rpc('ops_user_issue_notes_waiting');
        if (notes.error) console.error(`ops_user_issue_notes_waiting: ${notes.error.code ?? 'unknown'}`);
        // The research's issues that wait for the fix team (docs/agent-team.md). Before its migration is there, none.
        const research = await serviceClient(env).rpc('ops_research_waiting');
        if (research.error) console.error(`ops_research_waiting: ${research.error.code ?? 'unknown'}`);
        // The open issues Claude never tried (docs/agent-team.md). Before its migration is there, none.
        const untried = await serviceClient(env).rpc('ops_user_issue_untried');
        if (untried.error) console.error(`ops_user_issue_untried: ${untried.error.code ?? 'unknown'}`);
        // The issues whose plan's time has come (docs/agent-team.md "When the cause is not proven yet"). Before its migration is there, none.
        const due = await serviceClient(env).rpc('ops_user_issue_plans_due', { p_tries: PLAN_TRIES });
        if (due.error) console.error(`ops_user_issue_plans_due: ${due.error.code ?? 'unknown'}`);
        // Every issue that waits for the fix team, the most important first (docs/agent-team.md "Which issue Claude takes first"). Before its migration is there, none: the watch uses the lists above.
        const order = await serviceClient(env).rpc('ops_user_issue_order', { p_tries: PLAN_TRIES });
        if (order.error) console.error(`ops_user_issue_order: ${order.error.code ?? 'unknown'}`);
        // The open issues whose failure is there again now, for the watch to save their logs (docs/agent-team.md
        // "The logs of the moment"). Before its migration is there, none.
        const back = await serviceClient(env).rpc('ops_user_issue_back', { p_lines: lines });
        if (back.error) console.error(`ops_user_issue_back: ${back.error.code ?? 'unknown'}`);
        return { ...data, notes: notes.error ? [] : notes.data, research: research.error ? [] : research.data, untried: untried.error ? [] : untried.data, due: due.error ? [] : due.data, ...(order.error ? {} : { order: order.data }), ...(back.error ? {} : { back: back.data ?? [] }) };
      },
      logs: async (issue) => {
        const { data, error } = await serviceClient(env).rpc('ops_user_issue_logs_of', { p_issue: issue });
        if (error) throw new Error(`ops_user_issue_logs_of: ${error.message}`);
        return Array.isArray(data) ? data : [];
      },
      logsSaved: async (saved) => {
        const { data, error } = await serviceClient(env).rpc('ops_user_issue_logs_saved', { p: saved });
        if (error) throw new Error(`ops_user_issue_logs_saved: ${error.message}`);
        return Number(data) || 0;
      },
      research: async () => {
        const { data, error } = await serviceClient(env).rpc('ops_research_context');
        if (error) throw new Error(`ops_research_context: ${error.message}`);
        return data;
      },
      notes: async (issue) => {
        const { data, error } = await serviceClient(env).rpc('ops_user_issue_notes', { p_issue: issue });
        if (error) throw new Error(`ops_user_issue_notes: ${error.message}`);
        // The manager's last plan, to go on from. Before its migration is there, none.
        const plan = await serviceClient(env).rpc('ops_user_issue_plan', { p_issue: issue });
        if (plan.error) console.error(`ops_user_issue_plan: ${plan.error.code ?? 'unknown'}`);
        // A developer's claim on it: the fix team assists and never merges. Before its migration is there, none.
        const claim = await serviceClient(env).rpc('ops_issue_claimed', { p_issue: issue });
        if (claim.error) console.error(`ops_issue_claimed: ${claim.error.code ?? 'unknown'}`);
        // How the admins decide: the rules learned from their answers, and their last instructions. Before its migration is there, none.
        const choices = await serviceClient(env).rpc('ops_agent_choices');
        if (choices.error) console.error(`ops_agent_choices: ${choices.error.code ?? 'unknown'}`);
        return { ...data, plan: plan.error ? null : plan.data ?? null, claimed: claim.error ? false : claim.data === true, ...(choices.error || !choices.data ? {} : { choices: choices.data }) };
      },
      media: async (id) => {
        const { data, error } = await serviceClient(env).rpc('ops_user_issue_media', { p_id: id });
        if (error) throw new Error(`ops_user_issue_media: ${error.message}`);
        return data;
      },
      phone: async (install, at) => {
        const { data, error } = await serviceClient(env).rpc('ops_user_issue_phone', { p_install: install, p_at: at });
        if (error) throw new Error(`ops_user_issue_phone: ${error.message}`);
        return data;
      },
      looked: async (looked) => {
        const { notes, fixes, research, report, handed, tried, diagrams, plans, priorities, ...rest } = looked;
        const { data, error } = await serviceClient(env).rpc('ops_user_issues_looked', { p: rest });
        if (error) throw new DbError('ops_user_issues_looked', error.code, `ops_user_issues_looked: ${error.message}`);
        // The agent team's record of each fix (docs/agent-team.md). Before its migration is there, the run goes on without it.
        const kept = fixes.length ? await serviceClient(env).rpc('ops_user_issue_fixes_done', { p: { runUrl: looked.runUrl, fixes } }) : null;
        if (kept?.error) console.error(`ops_user_issue_fixes_done: ${kept.error.code ?? 'unknown'}`);
        // Each new issue's diagram for its card. Before its migration is there, the run goes on without it.
        const drawn = diagrams.length ? await serviceClient(env).rpc('ops_user_issue_diagrams_done', { p: { runUrl: looked.runUrl, diagrams } }) : null;
        if (drawn?.error) console.error(`ops_user_issue_diagrams_done: ${drawn.error.code ?? 'unknown'}`);
        // What the manager does next on each issue whose cause it did not prove yet. Before its migration is there, none.
        const planned = plans.length ? await serviceClient(env).rpc('ops_user_issue_plans_done', { p: { runUrl: looked.runUrl, plans } }) : null;
        if (planned?.error) console.error(`ops_user_issue_plans_done: ${planned.error.code ?? 'unknown'}`);
        // What the research team found, its report of the day, and its issues handed to the fix team.
        const found = research.length || handed.length || report ? await serviceClient(env).rpc('ops_research_done', { p: { runUrl: looked.runUrl, research, handed, report } }) : null;
        if (found?.error) throw new Error(`ops_research_done: ${found.error.message}`);
        // When Claude started on each issue, for the dashboard. Before its migration is there, the run goes on without it.
        const started = tried.length ? await serviceClient(env).rpc('ops_user_issue_tried', { p: { runUrl: looked.runUrl, tried } }) : null;
        if (started?.error) console.error(`ops_user_issue_tried: ${started.error.code ?? 'unknown'}`);
        // Each open issue's priority in Linear, for the order the fix team takes them. Before its migration is there, the run goes on without it.
        const ranked = priorities.length ? await serviceClient(env).rpc('ops_user_issue_priorities_done', { p: { runUrl: looked.runUrl, priorities } }) : null;
        if (ranked?.error) console.error(`ops_user_issue_priorities_done: ${ranked.error.code ?? 'unknown'}`);
        const recorded = { tried: started && !started.error ? Number(started.data) || 0 : 0, fixes: kept && !kept.error ? Number(kept.data) || 0 : 0, ...(found?.data ?? {}) };
        if (!notes.length) return { ...data, ...recorded };
        const done = await serviceClient(env).rpc('ops_user_issue_notes_done', { p: { runUrl: looked.runUrl, notes } });
        if (done.error) throw new Error(`ops_user_issue_notes_done: ${done.error.message}`);
        // The rule the manager learned from each answered instruction. Before its migration is there, the run goes on without it.
        const lessons = notes.flatMap((n) => (!n.taken && n.lesson ? [{ text: n.lesson, note: n.id }] : []));
        const learned = lessons.length ? await serviceClient(env).rpc('ops_agent_lessons_done', { p: { runUrl: looked.runUrl, lessons } }) : null;
        if (learned?.error) console.error(`ops_agent_lessons_done: ${learned.error.code ?? 'unknown'}`);
        return { ...data, ...done.data, ...recorded };
      },
      record: jobRunSink(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY),
      now: () => Date.now()
    }
  });
}
