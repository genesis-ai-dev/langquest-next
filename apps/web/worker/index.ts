import { handleApi } from './api';
import { agentDeps } from './agent/deps';
import { supabaseAgentStore } from './agent/store';
import { handlePoke } from './poke';
import { ORG_STREAM } from '@langquest-next/core';
import { blobDeps, blobRecorder, r2Bucket } from './r2';
import { exportDeps } from './orgExports';
import { backupDeps, backupJobStart, backupTick, r2BackupBucket, supabaseBackupStore } from './backups';
import { serviceClient, type Env } from './env';
import { claimsVerifier, sessionLiveCheck } from './identity';
import { publishLangQuestTimings } from './timings';
import { checkImports, publishStaffImports, runImports } from '../../../server/publisherImport';
import { documentsLeft, sizeLibraryRun } from '../../../server/librarySizes';
import { RequestTally, timeRequest } from './requestTally';
import { errorClassOf, jobRunSink, type JobRun } from '../../../server/jobRuns';
import { ownsResponse, withSecurityHeaders } from './securityHeaders';
import { liveSessions } from './liveSessions';
import { cachedGlobalViewerOn, cachedIdentityOf, cachedOrgsOf, MAX_ENTRIES, TtlCache, type Identity } from './isolateCache';
import type { TokenRecord } from './agent/store';
import { JOB_TICK, jobsDue, startsRun, type TickResult } from './jobsModel';
import { checkStores, storeCheckDue, versionFloors } from './storeReleases';
import { isOpsPath, toDashboardHost, toOps } from './ops';
import { edgeCached, type Edge } from './edgeCache';
import { pokeInBatches } from './batches';
import { handleDownload, handleWatch, tutorialVideoReads } from './tutorialVideos';
import { githubOidc } from './githubOidc';
import { languoidDeps } from './languoids';
import { contentEmailDeps, sendContentEmails } from './contentEmails';
import { contentDeps, expireContentDeps, expireContentFiles } from './contentRequests';
import { assistantDeps } from './contentAssistant';
import { lookAtSources, lookDeps, sourceDeps } from './contentSources';
import { dblDeps } from './dbl';
import { filmedDeps } from './tutorialFilmedDeps';
import { reviewDeps } from './tutorialReview';
import { nearbyDeps } from './nearby';
import { joinDeps } from './nearbyJoin';
import { relayDeps } from './relay';
import { cardQuestionsDeps } from './cardQuestions';
import { cardPicturesDeps } from './cardPictures';
import { stuckLookDeps } from './stuckLook';
import { flowDoorDeps } from './flowLaunches';
import { mapChatDeps } from './mapChat';
import { issuesDeps } from './issuesDoor';
import { mergeChecksDeps } from './mergeChecks';
import { claudeSessionsDeps } from './claudeSessions';
import { agentRunsDeps } from './agentRuns';
import { helpRecordingsDeps } from './helpRecordings';
import { contactEmailsDeps } from './contactEmails';
import { faultDeps, forwardDeps, forwardReports, keepFaults } from './forwardReports';
import { ownTimingsOf, timingJobsDeps } from './timingJobs';
import { timingReviewRpc } from './timingReview';
import { keepVideoPlaces } from './tutorialPlaces';
import { userIssuesDeps } from './userIssues';
import { agentsTick } from './agentStarts';
import { compareTick, GITHUB_EVENTS_PATH, githubEventsDeps, handleGithubEvents, pullsTick } from './pulls';

export { OrgSnapshot } from './orgSnapshot';
export { JobRunner } from './jobs';
export { FlowLaunches } from './flowLaunches';
export { MapTalks } from './mapChat';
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
/** The media type of a file an import keeps (a DBL recording, a film's copy or its still picture, a picture on verses), by its format. */
const IMPORT_FILE_TYPES: Record<string, string> = { mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', mp4: 'video/mp4', jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' };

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
      await blobRecorder(env)(orgId, ORG_STREAM, hash, size);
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
const tokenCache = new TtlCache<TokenRecord>(MAX_ENTRIES);
/** GitHub's signing keys, kept in the isolate (githubOidc.ts). */
let githubOidcCached: ReturnType<typeof githubOidc> | null = null;

/** The app's Worker: `/api/*` here, everything else is the built page. */
export default {
  async fetch(request, env, ctx) {
    let response: Response;
    try {
      response = await timeRequest(tally, request.method, new URL(request.url).pathname, (bibleBrainCalled) => serve(request, env, ctx, bibleBrainCalled));
    } finally {
      flushTally(env, ctx);
    }
    // The built page gets its headers from the `_headers` file; what the Worker answers itself (the routes in
    // wrangler's run_worker_first) never passes through it, so it is given the same three here.
    return ownsResponse(new URL(request.url), request) ? withSecurityHeaders(response) : response;
  },
  // The Worker's crons (wrangler.jsonc). The job tick, every five minutes,
  // starts the server's heavy jobs in their container (jobs.ts, decisions.md
  // 141): the projection pass each time, the v2 import every 15 minutes. The
  // import tick, every minute, builds organizations' imports (importTurn),
  // reads the repository's pull requests when it is time (pulls.ts) and starts
  // the agents that have work (agentStarts.ts). The
  // other, every ten, publishes verse timings asked for LangQuest's own
  // sources (worker/timings.ts), looks at published imports' sources for what
  // is new, deletes expired device grants and backup uploads past their week,
  // starts the backup job for an upload left waiting (worker/backups.ts), catches up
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
      // The repository's pull requests, for a message of GitHub that got lost (pulls.ts).
      // Then the agents that have work start (agentStarts.ts): a pull request that changed can be what they wait for.
      const kept = (run: JobRun | null) => (run ? sink(run) : undefined);
      ctx.waitUntil(pullsTick(env, event.scheduledTime).then(kept).catch((e: unknown) => console.error('pull requests', e)).then(() => agentsTick(env, event.scheduledTime, sink)));
      // Each night, all of them are compared with the database.
      ctx.waitUntil(compareTick(env).then(kept));
      flushTally(env, ctx);
      return;
    }
    const startedAt = Date.now();
    const n = { documentsSized: 0, sizeLookups: 0, sizeFound: 0, documentsLeft: 0, sizesFailed: 0, timingJobs: 0, timingsPublished: 0, timingsFailed: 0, importChecks: 0, importCheckFailed: 0, grantCleanupFailed: 0, backupsExpired: 0, backupJobStarts: 0, backupExpiryFailed: 0, webhookOrgs: 0, webhookCatchupFailed: 0, storeVersions: 0, storeCheckFailed: 0, appleStatus: 0, applePageStatus: 0, appleFound: 0, appleSource: 0, playStatus: 0, playRedirected: 0, playFound: 0, forwarded: 0, forwardMissed: 0, forwardFailed: 0, faultsNew: 0, faultsFailed: 0, videosMoved: 0, videoPlacesFailed: 0, contentEmails: 0, contentEmailsMissed: 0, contentFilesExpired: 0, contentFailed: 0, contentSourcesLooked: 0, contentSourcesChanged: 0, contentSourcesMissed: 0, contentLookFailed: 0 };
    // Each part's failure in a slot of its own, in the order below, so the run's error class is the first part's, not the first to finish.
    const PARTS = ['timingsFailed', 'importCheckFailed', 'grantCleanupFailed', 'backupExpiryFailed', 'webhookCatchupFailed', 'storeCheckFailed', 'sizesFailed', 'forwardFailed', 'videoPlacesFailed', 'contentFailed', 'contentLookFailed', 'faultsFailed'] as const;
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
    // Backup uploads past their week, with their files and then their rows, and those of a deleted account; and the
    // backup job started for an upload in its week that waits, or that a run left opening when it died: on a timer,
    // since the backup job runs only when someone uploads, and its uploader may never look again.
    const backups = backupTick({ store: supabaseBackupStore(serviceClient(env)), bucket: r2BackupBucket(env.BLOBS), start: backupJobStart(env), now: () => Date.now() })
      .then((r) => {
        n.backupsExpired = r.expired;
        n.backupJobStarts = r.job === 'started' ? 1 : 0;
      })
      .catch(failed('backupExpiryFailed', 'backup expiry'));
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
    // How much each library document brings with it, for a download's sizes (server/librarySizes.ts): up to ten
    // batches of those with no size yet, each file they name without a size looked up in the file store, and how
    // many are left. A count that fails says -1 and fails nothing: the sizes are kept all the same.
    const sizes = sizeLibraryRun(serviceClient(env), { head: async (key) => (await env.BLOBS.head(key))?.size }).then(async (r) => {
      n.documentsSized = r.sized;
      n.sizeLookups = r.lookups;
      n.sizeFound = r.found;
      n.documentsLeft = r.sized === 0 && r.left === 0 ? 0 : await documentsLeft(serviceClient(env)).catch((e: unknown) => {
        console.error('library sizes left', e);
        return -1;
      });
    }).catch(failed('sizesFailed', 'library sizes'));
    // Emails to the team, to each address whose checkmark is set (forwardReports.ts): the urgent faults the dashboard
    // shows are kept first, then what waits goes. forwarded counts the copies that reached every address that wants
    // them, forwardMissed those that missed one or more. A dashboard that does not answer stops no other email.
    const fwd = forwardDeps(env), look = faultDeps(env);
    const faults = look ? keepFaults(look).then((fresh) => { n.faultsNew = fresh; }).catch(failed('faultsFailed', 'urgent faults')) : Promise.resolve();
    const forwards = fwd ? faults.then(() => forwardReports(fwd)).then((r) => {
      n.forwarded = r.sent;
      n.forwardMissed = r.failed;
    }).catch(failed('forwardFailed', 'forward reports')) : faults;
    // Where each tutorial video is now, as the ops dashboard counts it, for the slider on the videos' map
    // (tutorialPlaces.ts): only the videos that moved since the last tick are kept.
    const places = keepVideoPlaces(env.OPS_LINES, serviceClient(env)).then((moved) => { n.videosMoved = moved; }).catch(failed('videoPlacesFailed', 'video places'));
    // LangQuest's answers to organizations' content requests by email, and the requests' files whose time is over.
    const mail = contentEmailDeps(env);
    const content = Promise.all([
      mail ? sendContentEmails(mail).then((r) => { n.contentEmails = r.sent; n.contentEmailsMissed = r.failed; }) : undefined,
      expireContentFiles(expireContentDeps(env)).then((gone) => { n.contentFilesExpired = gone; })
    ]).catch(failed('contentFailed', 'content requests'));
    // Organizations' own websites and APIs, once a day each, where their admin asked for it: is there new content?
    const looks = lookAtSources(lookDeps(env)).then((r) => { n.contentSourcesLooked = r.looked; n.contentSourcesChanged = r.changed; n.contentSourcesMissed = r.missed; })
      .catch(failed('contentLookFailed', 'content sources'));
    const run = Promise.all([timings, checks, cleanup, backups, catchUp, stores, sizes, forwards, places, content, looks]).then((): JobRun => {
      const errors = [...failures].sort(([a], [b]) => a - b).map(([, e]) => e);
      return {
        job: 'worker_cron', startedAt, ms: Date.now() - startedAt, n,
        outcome: errors.length === 0 ? 'ok' : errors.length < PARTS.length ? 'partial' : 'error',
        ...(errors.length ? { errorClass: errorClassOf(errors[0]) } : {})
      };
    });
    ctx.waitUntil(run.then(jobRunSink(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY)));
    flushTally(env, ctx);
  }
} satisfies ExportedHandler<Env>;

/**
 * Everything but the tally: `/api/*` here, everything else is the built page. `bibleBrainCalled` is told when
 * a Bible request waits on Bible Brain, so the tally times it apart (requestTally.ts `timeRequest`).
 */
async function serve(request: Request, env: Env, ctx: ExecutionContext, bibleBrainCalled: () => void): Promise<Response> {
  const url = new URL(request.url);
  const edge: Edge = { cache: caches.default, waitUntil: (p) => ctx.waitUntil(p) };
  const moved = toDashboardHost(request);
  if (moved) return moved;
  // The ops dashboard, a Worker of its own reached through the binding (ops.ts).
  if (isOpsPath(url.pathname)) return toOps(request, env.OPS);
  if (url.pathname === '/connect' && request.method === 'GET') {
    // The pages' words (about 195 KB of JSON) are read only when a page is asked for, not on every cold start.
    const [{ connectPage }, { pageLanguage }] = await Promise.all([import('./agent/connectPage'), import('./i18n/pages')]);
    return connectPage({ supabaseUrl: env.SUPABASE_URL, anonKey: env.SUPABASE_ANON_KEY ?? '' }, pageLanguage(request));
  }
  // Where the person who has the key of an organization's website or API enters it (contentKeyPage.ts).
  if (url.pathname.startsWith('/content-key/')) {
    const { handleKeyPage } = await import('./contentKeyPage');
    return handleKeyPage(request, sourceDeps(env, async () => null));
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
    // A database that cannot say gives the page without its list (tutorialVideoReads logs why).
    return edgeCached(`videos/${language}`, edge, async () => videosPage(language, await tutorialVideoReads(env).list(language).then(pageVideos, () => null)));
  }
  // The videos the help page can link, in the app's language (LAN-244, docs/decisions/2026-11-17-help-page-tutorial-video-links.md): the same list as /videos, as JSON, with each screen's videos.
  if (url.pathname === '/api/tutorial-links' && request.method === 'GET') {
    const [{ pageVideos }, { pageLanguage }, { SCREEN_TUTORIALS }] = await Promise.all([import('./videosPage'), import('./i18n/pages'), import('./tutorialScreens')]);
    const language = pageLanguage(request);
    // Only the language asked for: a language with no approved catalog is answered in English, and its people get no English video (docs/decisions/2026-11-17-help-page-tutorial-video-links.md).
    const exact = url.searchParams.get('lang') === language;
    return edgeCached(`tutorial-links/${language}${exact ? '' : '/none'}`, edge, async () => {
      let data: unknown;
      try {
        data = await tutorialVideoReads(env).list(language);
      } catch {
        return Response.json({ language, videos: [], screens: {} }, { status: 503, headers: { 'cache-control': 'no-store' } });
      }
      const videos = (exact ? pageVideos(data) : []).map((v) => ({ tutorial: v.tutorial, sha256: v.sha256, youtube: v.youtube, title: v.title }));
      // Each screen's videos, best first (tutorialScreens.ts): the table stays here, out of the app's download.
      return Response.json({ language, videos, screens: SCREEN_TUTORIALS }, { headers: { 'cache-control': 'public, max-age=300' } });
    });
  }
  // Each platform's lowest version that may still sync (storeReleases.ts): store versions only, so public; scripts/server-calls.mjs reads it.
  if (url.pathname === '/api/version-floor' && request.method === 'GET') {
    const floors = await versionFloors(serviceClient(env));
    return floors
      ? Response.json({ floors }, { headers: { 'cache-control': 'public, max-age=300' } })
      : Response.json({ floors: null }, { status: 503, headers: { 'cache-control': 'no-store' } });
  }
  // One sample chapter for each language the batch run of verse timings timed, to check by ear (timingReviewPage.ts).
  if (url.pathname === '/timings-review' && request.method === 'GET') {
    const { timingReviewPage } = await import('./timingReviewPage');
    return timingReviewPage({ supabaseUrl: env.SUPABASE_URL, anonKey: env.SUPABASE_ANON_KEY ?? '' });
  }
  // The public roadmap: the page, an item's picture, and what a reader sends (roadmap.ts, docs/roadmap.md).
  if (url.pathname === '/roadmap' || url.pathname.startsWith('/roadmap/')) {
    const { handleRoadmap, roadmapDeps } = await import('./roadmap');
    const answer = await handleRoadmap(request, roadmapDeps(env));
    if (answer) return answer;
  }
  // A tutorial video to download, by a link that lasts (decisions.md 187), linked from its description on YouTube.
  if (url.pathname.startsWith('/v/') && url.pathname.endsWith('.mp4')) {
    return handleDownload(request, tutorialVideoReads(env).download);
  }
  // A tutorial video in another language, linked from each video's description on YouTube.
  if (url.pathname.startsWith('/v/')) {
    return handleWatch(request, tutorialVideoReads(env).watch);
  }
  // A carried build's APK, for a carrier's browser (apk.ts, docs/nearby-sync-plan.md 14.4); anything else under /apk/ is 404.
  if (url.pathname.startsWith('/apk/')) {
    const { serveApk } = await import('./apk');
    return serveApk(request, env.APKS);
  }
  if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
  // The database says an organization's log moved (decisions.md 101); its object looks a few seconds later.
  if (url.pathname === '/api/internal/poke' && request.method === 'POST') {
    return handlePoke(request, {
      secret: env.WEBHOOK_POKE_SECRET,
      wake: (orgId) => ctx.waitUntil(env.ORG_SNAPSHOTS.get(env.ORG_SNAPSHOTS.idFromName(orgId)).webhookPoke(orgId))
    });
  }
  // GitHub says that a pull request or main changed (pulls.ts); the Worker then reads it from GitHub itself.
  if (url.pathname === GITHUB_EVENTS_PATH) {
    return handleGithubEvents(request, githubEventsDeps(env, (p) => ctx.waitUntil(p), jobRunSink(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY)));
  }
  // Verified here against the project's signing keys when it has
  // asymmetric ones (the keys are fetched once and cached); otherwise
  // supabase-js asks Auth, as getUser did.
  // A session signed out since (a lost phone, a deleted account) no longer counts (liveSessions.ts).
  sessionLive ??= liveSessions(sessionLiveCheck(serviceClient(env)));
  // A verified token is remembered for up to a minute (decisions.md 121); its session is asked about every time (118).
  const identityOf = identityOfCached ??= cachedIdentityOf(claimsVerifier(serviceClient(env)), Date.now, (sessionId) => sessionLive!(sessionId));
  const profileOf = async (token: string) => (await identityOf(token))?.profileId ?? null;
  const orgObject = (orgId: string) => env.ORG_SNAPSHOTS.get(env.ORG_SNAPSHOTS.idFromName(orgId));
  const agentStore = supabaseAgentStore(serviceClient(env));
  // GitHub's signing keys, kept in the isolate (githubOidc.ts): the doors GitHub Actions knock on.
  const github = githubOidcCached ??= githubOidc((input, init) => fetch(input, init));
  const relay = relayDeps(env, profileOf);
  const blobs = blobDeps(env, { identityOf, tally: (step, status) => tally.add(step, status) });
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
    edge,
    bible: { key: env.BIBLE_BRAIN_ACCESS_KEY, ...edge, upstream: bibleBrainCalled, ownTimings: ownTimingsOf(env) },
    languoids: languoidDeps(env, ctx),
    blobs,
    agent: agentDeps(env, ctx, { store: agentStore, tokenCache, profileOf, origin: url.origin, files: blobs }),
    // The Digital Bible Library (dbl.ts): an organization's own key, kept in Vault, and the Bibles it opens.
    dbl: dblDeps(env, profileOf),
    // The files an organization sends to the LangQuest team with its request (contentRequests.ts, docs/own-content.md).
    contentRequests: contentDeps(env, profileOf),
    // Its own website, app or API, read for its admin (contentSources.ts).
    contentSources: sourceDeps(env, profileOf),
    // Writes the rules of its content, while OPENROUTER_API_KEY is set (contentAssistant.ts).
    contentAssistant: assistantDeps(env, profileOf),
    // The organization export (orgExports.ts, decisions.md 206): an admin asks, the job container builds one zip in R2.
    orgExports: exportDeps(env, profileOf),
    // The filming saying its films are in: the intake starts, and the publish after it (tutorialFilmed.ts, decisions.md 192).
    tutorialFilmed: filmedDeps(env, github),
    // Claude's nightly look at the tutorial videos' feedback (tutorialReview.ts, decisions.md 186).
    tutorialReview: reviewDeps(env, github),
    // Nearby sync's certificates and attestations (nearby.ts, docs/nearby-sync-plan.md 5.12).
    nearby: nearbyDeps(env, profileOf),
    // A newcomer's first contact (nearbyJoin.ts, docs/nearby-sync-plan.md 14.1), and the account the relay shares with it.
    join: joinDeps(env),
    // Teammates' signed work, delivered by whichever phone reaches the server (relay.ts, docs/nearby-sync-plan.md section 6).
    relay,
    // Backups uploaded through the web app (backups.ts, docs/backup-files-plan.md 6.2): the job container opens them
    // and delivers their signed work through the relay's own checks, as the person who uploaded it.
    backups: backupDeps(env, profileOf, relay),
    // Questions from the ops dashboard's cards, every 5 minutes from GitHub Actions (cardQuestions.ts,
    // docs/decisions/2026-11-23-ask-claude-from-every-dashboard-card.md).
    cardQuestions: cardQuestionsDeps(env, github),
    // The warnings of Claude's look for stuck work, from GitHub Actions (stuckLook.ts, docs/stage-map.md).
    stuckLook: stuckLookDeps(env, github),
    // The pictures of the issue cards, for the job that draws them (cardPictures.ts, docs/card-words.md).
    cardPictures: cardPicturesDeps(env, github),
    // The GitHub machine that answers in the chat on the dashboard's map (mapChat.ts, docs/stage-map.md).
    mapChat: mapChatDeps(env, github),
    // The GitHub machine that checks a draft of that map and merges an approved one (flowLaunches.ts, docs/stage-map.md).
    flow: flowDoorDeps(env, github),
    // The after-merge check of the dashboard's open items, from GitHub Actions (mergeChecks.ts,
    // docs/decisions/2026-12-15-a-merge-check-proves-the-fix-before-it-closes.md).
    mergeChecks: mergeChecksDeps(env, github),
    // The team's issues, for the jobs on GitHub Actions that file and change them (issuesDoor.ts, docs/issues-plan.md).
    issues: issuesDeps(env, github),
    // The tokens of each Claude session of the agents, each hour from GitHub Actions (claudeSessions.ts,
    // docs/decisions/2026-12-17-each-issue-card-shows-its-agents-and-tokens.md).
    claudeSessions: claudeSessionsDeps(env, github),
    // What each session of the agents that use the app did, once a week from GitHub Actions (agentRuns.ts, docs/app-agents.md).
    agentRuns: agentRunsDeps(env, github),
    // The recordings of help mode's new words, once a week from GitHub Actions (helpRecordings.ts, docs/localization.md).
    helpRecordings: helpRecordingsDeps(env, github),
    // The emails sent to contact@langquest.org, every 10 minutes from GitHub Actions (contactEmails.ts,
    // docs/decisions/2026-12-18-the-contact-address-and-its-emails-on-the-dashboard.md).
    contactEmails: contactEmailsDeps(env, github),
    // The batch run of verse timings, from GitHub Actions (timingJobs.ts,
    // docs/decisions/2026-12-16-verse-timings-for-every-bible-brain-recording.md).
    timingJobs: timingJobsDeps(env, github),
    // Its samples, one chapter for each language, for a Global Viewer to check by ear (timingReview.ts).
    timingReview: timingReviewRpc(env),
    // The watch for user issues, every 15 minutes from GitHub Actions (userIssues.ts, decisions.md 202).
    userIssues: userIssuesDeps(env, github)
  });
}
