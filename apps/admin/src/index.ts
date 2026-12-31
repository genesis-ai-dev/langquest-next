import { access, bearer, keepAlive, type Keep } from './auth';
import { API_BASE, PAGE_PATH } from './paths';
import { ACTION_BYTES, youtubeCallback } from './youtube';
import { diagConnection, withDiag, type Query } from './db';
import { githubVerify, handleRead, READ_PATH, runRead } from './read';
import { handleLogs, LOGS_PATH } from './logs';
import type { Env } from './env';
import { page, SECURITY_HEADERS } from './page';
import { alertId, watchKeyOf } from './alertKinds';
import { LEVELS, settle, type Level, type Section } from './section';
import { cloudflareSection } from './sources/cloudflare';
import { diagSections, errorText, FIX_PICTURE_SQL, lookup, mediaType, PICTURE_SQL, SCREENSHOT_SQL, VOICE_SQL } from './sources/diag';
import { appStoreSection } from './sources/appstore';
import { expoSection } from './sources/expo';
import { googlePlaySection } from './sources/googleplay';
import { codeSection } from './sources/github';
import { videosSection, type Videos } from './sources/videos';
import { videoPlaces } from './sources/videoStages';
import { fixesSection } from './sources/fixes';
import { claudeRun, NOTE_STEPS_SQL, planOf, QUESTION_STEPS_SQL, runAsk } from './sources/claudeRun';
import { askedNumbers, PRS_MAX, prInfos } from './sources/prs';
import { nightlySection } from './sources/nightly';
import { roadmapSection } from './sources/roadmap';
import { agentRunsSection } from './sources/agentRuns';
import { issueWaySection } from './sources/issueWay';
import { ISSUE_FILE_PATH, issueDetail, issueFile, issueFileType, issueNumber, issuesSection } from './sources/issues';
import { timingsSection } from './sources/timings';
import { helpRecordingsSection } from './sources/helpRecordings';
import { claudePlanSection } from './sources/claudePlan';
import { supabaseSection } from './sources/supabase';
import { containerSection } from './sources/container';
import { expirySection } from './sources/expiry';
import { emailHistory, historyAsk, opsSections, orgDetail, userIssuesSection, type OpsSections, type UserReports } from './sources/ops';
import { lineCount, reportOpen, RESOLVES_SQL } from './navCounts';
import { OPS_IDS, SLOW_IDS, SLOW_MS } from './pageOps';
import { releasesSection } from './sources/releases';
import { mapDrafts, mapVersions, stageMapSection } from './sources/stageMap';
import { timelineSection } from './sources/timeline';
import { STAGE_MAP_SCRIPT, STAGE_MAP_VERSION } from './generated/stageMapPage';
import { issueLineSection } from './sources/issueLine';
import { ISSUE, issueFlowSection } from './sources/issueFlow';
import { claudePlanLineSection, planLineDays } from './sources/claudePlanLine';
import { adoptionSection } from './sources/adoption';
import { pipelineSection } from './sources/pipeline';
import { capacitySection, storageSection } from './sources/storage';
import { detail, detailAsk, glance, history, isRange, PART_IDS, RANGES } from './sources/history';

/**
 * The ops dashboard (docs/admin.md, decisions.md 160): the page at
 * /ops-dashboard and its API at /ops/api/*, on app.langquest.org. This
 * Worker has no address of its own; the app's Worker hands it those paths
 * through its OPS service binding (apps/web/worker/ops.ts). Every API call
 * checks the sign-in first. The one write, POST /ops/api/actions, is passed
 * to the app Worker's OpsActions entrypoint with the person's token, which
 * checks it again and acts (decisions.md 162); this Worker writes nowhere.
 */


/** The longest question to the map's chat: the map itself, its numbers and the talk so far. */
const CHAT_BYTES = 600_000;

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...SECURITY_HEADERS } });

/**
 * A provider's answer, kept a minute per isolate so a few people reloading do not spend its rate limit, or 15 when
 * its source changes by the hour or the day (pageOps.ts SLOW_IDS); Refresh skips it. Later requests share it while it runs, so the request that starts it keeps it alive (auth.ts Keep).
 */
const kept = new Map<string, { until: number; value: Promise<Section> }>();
const slow: ReadonlySet<string> = new Set(SLOW_IDS);
function memo(key: string, fresh: boolean, run: () => Promise<Section>, keep?: Keep): Promise<Section> {
  const hit = kept.get(key);
  if (!fresh && hit && hit.until > Date.now()) return hit.value;
  const value = keepAlive(run(), keep);
  kept.set(key, { until: Date.now() + (slow.has(key) ? SLOW_MS : 60_000), value });
  value.then((s) => { if (s.state === 'error') kept.delete(key); }, () => kept.delete(key));
  return value;
}

/**
 * The pull requests that fix an issue, from the database (sources/fixes.ts). Not kept, as the one rule's answers are
 * not: a copy of a minute ago beside an answer of now would say two things of one issue (docs/dashboard-truth.md).
 */
const fixes = (env: Env) => settle('fixes', () => fixesSection(env));

const PROVIDERS: Record<string, (env: Env, keep?: Keep) => Promise<Section>> = {
  code: (env) => codeSection(env),
  cloudflare: (env) => cloudflareSection(env),
  supabase: (env) => supabaseSection(env),
  expo: (env) => expoSection(env),
  googleplay: (env) => googlePlaySection(env),
  appstore: (env) => appStoreSection(env),
  expiry: (env) => expirySection(env),
  storage: (env) => storageSection(env),
  capacity: (env) => capacitySection(env),
  releases: (env) => releasesSection(env),
  adoption: (env) => adoptionSection(env),
  pipeline: (env) => pipelineSection(env),
  container: (env) => containerSection(env),
  videos: (env, keep) => videosSection(env, fetch, () => fixes(env)),
  nightly: (env) => nightlySection(env),
  claudeplan: (env) => claudePlanSection(env),
  roadmap: (env) => roadmapSection(env),
  agentruns: (env) => agentRunsSection(env),
  issues: (env) => issuesSection(env),
  timings: (env) => timingsSection(env),
  helprecordings: (env) => helpRecordingsSection(env)
};

/** The sections read as diag_reader together (db.ts withDiag), with what each says when that connection fails. */
const DIAG_IDS = ['jobs', 'clients', 'database', 'v2', 'feedback'] as const;
// The page's own list (pageOps.ts), so every part the database answers says why when the connection fails.

const unreachable = (e: unknown): Section => ({ state: 'error', alerts: [], error: `Could not reach the database as diag_reader: ${errorText(e)}`, checkedAt: new Date().toISOString() });

async function diagAnswer(env: Env): Promise<Record<string, Section>> {
  try { return { ...(await withDiag(diagConnection(env), diagSections)) }; }
  catch (e) { return Object.fromEntries(DIAG_IDS.map((id) => [id, unreachable(e)])); }
}

async function opsAnswer(env: Env): Promise<Record<string, Section>> {
  try { return { ...(await withDiag<OpsSections>(diagConnection(env), opsSections)) }; }
  catch (e) { return Object.fromEntries(OPS_IDS.map((id) => [id, unreachable(e)])); }
}

/**
 * Every section's alerts in one list, most urgent first: what the page's
 * "Needs attention" shows, as JSON for whatever reads it without the page
 * (docs/ops-dashboard-plan.md 5.1). `id` is the line's name for a pull
 * request that fixes it: "Fixes ops warning: <id>" (alertKinds.ts).
 */
export interface AttentionItem {
  level: Level; text: string; link?: string; section: string; key: string; id: string;
  /** Its key in the watch for user issues, which ties it to its Linear issue (alertKinds.ts watchKeyOf). */
  watchKey: string;
  /** Linear issues the line already names (a nightly failure's). */
  issues?: string[];
  /** How many issues the line is about, when more than one (section.ts Alert count). */
  count?: number;
}

export async function attention(env: Env, fresh: boolean, keep?: Keep): Promise<{ checkedAt: string; urgent: number; problems: number; watch: number; items: AttentionItem[]; answered: string[]; reportsOpen: number | null }> {
  const [diag, ops, ...providers] = await Promise.all([
    diagAnswer(env), opsAnswer(env),
    ...Object.entries(PROVIDERS).map(([id, run]) => memo(id, fresh, () => settle(id, () => run(env, keep)), keep).then((s) => [id, s] as const))
  ]);
  const all: (readonly [string, Section])[] = [...Object.entries(diag), ...Object.entries(ops), ...(providers as (readonly [string, Section])[])];
  const items = all.flatMap(([section, s]) => [
    ...s.alerts.map((a): AttentionItem => ({ level: a.level, text: a.text, ...(a.link ? { link: a.link } : {}), section, key: a.key, id: alertId(a), watchKey: watchKeyOf(a), ...(a.issues?.length ? { issues: a.issues } : {}), ...(lineCount(a) > 1 ? { count: lineCount(a) } : {}) })),
    ...(s.state === 'error' ? [{ level: 'watch' as const, text: `Could not read: ${s.error ?? 'unknown'}`, section, key: 'unreadable', id: alertId({ key: 'unreadable', subject: section }), watchKey: watchKeyOf({ key: 'unreadable', subject: section }) }] : [])
  ]).sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level));
  const count = (level: Level) => items.filter((i) => i.level === level).length;
  // The parts that answered: only those can say a line went (a resolved line's end, lines.ts present).
  const answered = all.filter(([, s]) => s.state === 'ok').map(([section]) => section);
  // The open problems people sent, the number on the User reports menu line (navCounts.ts).
  const reports = all.find(([section]) => section === 'userreports')?.[1];
  const reportsOpen = reports?.state === 'ok' ? ((reports.data as UserReports | undefined)?.reports ?? []).filter(reportOpen).length : null;
  return { checkedAt: new Date().toISOString(), urgent: count('urgent'), problems: count('problem'), watch: count('watch'), items, answered, reportsOpen };
}

/** Where every tutorial video is now, from the same read as the page's; null when it could not be read (lines.ts places). */
export async function videoPlacesNow(env: Env, keep?: Keep): Promise<[string, string, string][] | null> {
  const s = await memo('videos', false, () => settle('videos', () => PROVIDERS['videos']!(env, keep)), keep);
  const places = s.state === 'ok' ? videoPlaces(s.data as Videos) : [];
  return places.length ? places : null;
}

/** Each card's questions to Claude, and its answers (docs/decisions/2026-11-23-ask-claude-from-every-dashboard-card.md; migration 20261123233000_ops_card_questions.sql); before it, the page shows the boxes with no talk. */
const QUESTIONS_SQL = 'select diag.ops_card_questions() as v';
/** Each claimed issue with who claimed it, and Claude's replies to this admin (docs/decisions/2026-11-24-claim-issues-and-see-claudes-replies.md). */
const MINE_SQL = 'select diag.ops_mine($1::uuid) as v';

/**
 * The small reads beside the page's parts, each at its own address; `start` gives them all in one call, which a load
 * of the page makes. The person is the one this Worker checked, never one the page names.
 * - glance: the start page's 14 days of each section's number (decisions.md 254).
 * - questions: read again each minute while a question waits.
 * - resolves: the lines the page hides until their problem comes back (docs/decisions/2026-11-24-a-resolved-line-comes-back-with-its-problem.md).
 * - mine: the claims, and the replies on the cards this admin talked on.
 */
const SMALL_READS: Partial<Record<string, (query: Query, profileId: string) => Promise<unknown>>> = {
  glance,
  questions: (query) => query(QUESTIONS_SQL),
  resolves: (query) => query(RESOLVES_SQL),
  mine: (query, profileId) => query(MINE_SQL, [profileId])
};

/** Every small read by name; one that failed is left out, and the page keeps what it shows there. */
export async function smallReads(query: Query, profileId: string): Promise<Record<string, unknown>> {
  const read = await Promise.all(Object.entries(SMALL_READS).map(async ([name, ask]) => {
    try { return [[name, (await ask!(query, profileId)) ?? null]] as const; } catch { return []; }
  }));
  return Object.fromEntries(read.flat());
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function handle(request: Request, env: Env, keep?: Keep): Promise<Response> {
  const url = new URL(request.url);
  // The read gate checks its own bearer token, not a person's sign-in (read.ts).
  if (url.pathname === LOGS_PATH) {
    return handleLogs(request, {
      env,
      fetcher: (input, init) => fetch(input, init),
      tokenSha256: env.CLAUDE_READ_TOKEN_SHA256,
      verify: githubVerify,
      allowed: async (key) => !env.READ_RATE_LIMIT || (await env.READ_RATE_LIMIT.limit({ key })).success,
      log: (line) => console.log(line),
      now: () => Date.now()
    });
  }
  if (url.pathname === READ_PATH) {
    return handleRead(request, {
      tokenSha256: env.CLAUDE_READ_TOKEN_SHA256,
      verify: githubVerify,
      connection: (login) => (login === 'claude_reader' ? env.READ_CLAUDE : env.READ_AGENT)?.connectionString ?? null,
      run: runRead,
      allowed: async (key) => !env.READ_RATE_LIMIT || (await env.READ_RATE_LIMIT.limit({ key })).success,
      log: (line) => console.log(line),
      now: () => Date.now()
    });
  }
  const acting = url.pathname === `${API_BASE}actions` && request.method === 'POST';
  // The chat with Claude on the map of the videos and the issues (mapChat below): it changes nothing here.
  const asking = url.pathname === `${API_BASE}mapchat` && ['GET', 'POST', 'DELETE'].includes(request.method);
  // "Apply" on that map (mapFlow below): the app's Worker holds it.
  const applying = url.pathname === `${API_BASE}mapflow` && ['GET', 'POST'].includes(request.method);
  if (request.method !== 'GET' && request.method !== 'HEAD' && !acting && !asking && !applying) return json({ error: 'Only GET' }, 405);
  // The map's script holds no data. Its name has its version, so a browser keeps it until the map changes.
  if (url.pathname === `${PAGE_PATH}/stage-map-${STAGE_MAP_VERSION}.js`) {
    return new Response(STAGE_MAP_SCRIPT, { headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'public, max-age=31536000, immutable', ...SECURITY_HEADERS } });
  }
  if (url.pathname === PAGE_PATH || url.pathname.startsWith(PAGE_PATH + '/')) {
    const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
    return page({ supabaseUrl: env.SUPABASE_URL, anonKey: env.SUPABASE_ANON_KEY }, nonce);
  }
  // Only on `npm run admin:dev`: the binding never hands this Worker anything else.
  if (url.pathname === '/') return Response.redirect(new URL(PAGE_PATH, url).toString(), 302);
  if (!url.pathname.startsWith(API_BASE)) return json({ error: 'Not found' }, 404);

  if (env.ADMIN_RATE_LIMIT) {
    const { success } = await env.ADMIN_RATE_LIMIT.limit({ key: request.headers.get('cf-connecting-ip') ?? 'unknown' });
    if (!success) return json({ error: 'Too many requests; wait a minute.' }, 429);
  }
  // Google sends the person back here from Connect YouTube (decisions.md 180), without the page's token.
  if (url.pathname === `${API_BASE}youtube/callback`) return youtubeCallback(url);
  const who = await access(request, env, fetch, keep);
  if (!who.ok) return json({ error: who.error, ...(who.need ? { need: who.need } : {}) }, who.status);

  if (acting) {
    if (!env.APP_ACTIONS) return json({ error: 'Actions are not connected here (APP_ACTIONS).' }, 503);
    const text = await request.text();
    if (text.length > ACTION_BYTES) return json({ error: 'Too large' }, 413);
    let body: unknown;
    try { body = JSON.parse(text); } catch { return json({ error: 'Not JSON' }, 400); }
    const done = await env.APP_ACTIONS.perform(bearer(request) ?? '', body);
    return done.ok ? json(done) : json({ error: done.error }, done.status);
  }
  if (asking) return mapChat(request, url, env, who.profileId);
  if (applying) return mapFlow(request, env);
  const fresh = url.searchParams.get('fresh') === '1';
  const section = url.pathname.slice(API_BASE.length);
  // A part's numbers over a range of days, from the totals only (sources/history.ts, decisions.md 254).
  const range = url.searchParams.get('range');
  if (range !== null) {
    if (!PART_IDS.has(section)) return json({ error: 'Not found' }, 404);
    if (!isRange(range)) return json({ error: `range is one of ${RANGES.join(', ')}` }, 400);
    try {
      return json(await withDiag(diagConnection(env), (query) => history(query, section, range)));
    } catch (e) {
      return json({ error: errorText(e) }, 502);
    }
  }
  // The raw rows behind one bucket of one number, 50 at a time, 90 days at most (sources/history.ts).
  const tapped = /^([a-z0-9_]{1,40})\/detail$/.exec(section);
  if (tapped) {
    if (!PART_IDS.has(tapped[1]!)) return json({ error: 'Not found' }, 404);
    const ask = detailAsk(tapped[1]!, url.searchParams);
    if ('error' in ask) return json(ask, 400);
    try {
      return json(await withDiag(diagConnection(env), (query) => detail(query, ask)));
    } catch (e) {
      return json({ error: errorText(e) }, 502);
    }
  }
  if (section === 'me') return json({ profileId: who.profileId });
  const small = SMALL_READS[section];
  if (small || section === 'start') {
    try {
      return json(await withDiag(diagConnection(env), (query) => (small ? small(query, who.profileId) : smallReads(query, who.profileId))));
    } catch (e) {
      return json({ error: errorText(e) }, 502);
    }
  }
  // The connection itself failing makes every section of the answer say so.
  if (section === 'diag') return json(await diagAnswer(env));
  if (section === 'ops') return json(await opsAnswer(env));
  // The user issues alone, which the page reads each minute while Claude owes an answer: a quarter of what `ops` asks.
  if (section === 'userissues') {
    try {
      return json(await withDiag(diagConnection(env), userIssuesSection));
    } catch (e) {
      return json(unreachable(e));
    }
  }
  if (section === 'attention') return json(await attention(env, fresh, keep));
  const org = /^org\/([^/]{1,200})$/.exec(section);
  if (org) {
    try {
      return json(await withDiag(diagConnection(env), (query) => orgDetail(query, decodeURIComponent(org[1]!))));
    } catch (e) {
      return json(unreachable(e));
    }
  }
  if (section === 'lookup') {
    const q = (url.searchParams.get('q') ?? '').trim();
    if (!q || q.length > 254) return json({ error: 'Type an error code, an install id, an email or a name.' }, 400);
    try {
      return json(await withDiag(diagConnection(env), (query) => lookup(query, q)));
    } catch (e) {
      return json({ error: errorText(e) }, 502);
    }
  }
  // A feedback's screenshot, chosen picture or voice note, kept in the database; its type comes from its bytes, and anything else is refused.
  const file = /^feedback\/([^/]+)\/(screenshot|picture|voice)$/.exec(section);
  if (file) {
    if (!UUID.test(file[1]!)) return json({ error: 'Not a feedback id' }, 400);
    try {
      const bytes = await withDiag(diagConnection(env), (query) => query<Uint8Array | null>(file[2] === 'voice' ? VOICE_SQL : file[2] === 'picture' ? PICTURE_SQL : SCREENSHOT_SQL, [file[1]!]));
      if (!bytes) return json({ error: `No ${file[2]}` }, 404);
      const type = mediaType(bytes);
      if (!type || (file[2] === 'voice') !== type.startsWith('audio/')) return json({ error: 'Not a file this page shows' }, 415);
      return new Response(bytes, { headers: { 'content-type': type, 'cache-control': 'private, max-age=300', ...SECURITY_HEADERS } });
    } catch (e) {
      return json({ error: errorText(e) }, 502);
    }
  }
  // The emails sent to one address of the team, or of one kind, when an admin opens its history (pageTeamEmails.ts).
  if (section === 'team-email-history') {
    const ask = historyAsk(url.searchParams);
    if (!ask) return json({ error: 'to: an address, or kind: a type of email' }, 400);
    try {
      return json(await withDiag(diagConnection(env), (query) => emailHistory(query, ask)));
    } catch (e) {
      return json({ error: errorText(e) }, 502);
    }
  }
  // One issue whole, when an admin opens it on the Issues page (sources/issues.ts).
  const oneIssue = /^issue\/([A-Za-z0-9-]{1,20})$/.exec(section);
  if (oneIssue) {
    const n = issueNumber(oneIssue[1]!);
    if (!n) return json({ error: 'An issue is a number such as LAN-123.' }, 400);
    try {
      const issue = await withDiag(diagConnection(env), (query) => issueDetail(query, n));
      return issue ? json(issue) : json({ error: 'No such issue' }, 404);
    } catch (e) {
      return json({ error: errorText(e) }, 502);
    }
  }
  // A picture or file an issue's text shows, kept by the copy from Linear: a picture or film shows here, by its own
  // first bytes; anything else only downloads, so no file from an issue runs as a page here.
  if (section === 'issue-file') {
    const path = url.searchParams.get('path') ?? '';
    if (!ISSUE_FILE_PATH.test(path) || path.includes('..')) return json({ error: 'Not a file path' }, 400);
    try {
      const file = await withDiag(diagConnection(env), (query) => issueFile(query, path));
      if (!file) return json({ error: 'No such file' }, 404);
      const type = issueFileType(file.bytes);
      const name = (path.split('/').pop() || 'file').replace(/[^A-Za-z0-9._-]/g, '_');
      return new Response(file.bytes, {
        headers: type
          ? { 'content-type': type, 'cache-control': 'private, max-age=3600', ...SECURITY_HEADERS }
          : { 'content-type': 'application/octet-stream', 'content-disposition': `attachment; filename="${name}"`, 'cache-control': 'private, max-age=3600', ...SECURITY_HEADERS }
      });
    } catch (e) {
      return json({ error: errorText(e) }, 502);
    }
  }
  // A display fix of the agent team: the screen before the fix, or after it, from the local test world (docs/agent-team.md).
  const shot = /^user-issue-fix\/([A-Z]{1,10}-[0-9]{1,7})\/(before|after)$/.exec(section);
  if (shot) {
    try {
      const bytes = await withDiag(diagConnection(env), (query) => query<Uint8Array | null>(FIX_PICTURE_SQL, [shot[1]!, shot[2]!]));
      if (!bytes) return json({ error: `No picture ${shot[2]} the fix` }, 404);
      if (mediaType(bytes) !== 'image/jpeg') return json({ error: 'Not a file this page shows' }, 415);
      return new Response(bytes, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=300', ...SECURITY_HEADERS } });
    } catch (e) {
      return json({ error: errorText(e) }, 502);
    }
  }
  // Where Claude is with an admin's instruction on a user issue, live: the stages of its run on GitHub (sources/claudeRun.ts); or with a question on a card.
  if (section === 'run') {
    const ask = runAsk(url.searchParams);
    if ('error' in ask) return json(ask, 400);
    const { issue, since } = ask;
    const of = issue ?? ask.card, sent = new Date(since).toISOString();
    try {
      // Claude's own steps for the message, from the database: the run's stages show without them when the read fails.
      const [run, plan] = await Promise.all([
        claudeRun(env, ask),
        of === null ? null : withDiag(diagConnection(env), (query) => query<unknown>(issue === null ? QUESTION_STEPS_SQL : NOTE_STEPS_SQL, [of, sent])).then(planOf).catch(() => null)
      ]);
      return json({ ...run, plan });
    } catch (e) {
      return json({ error: errorText(e) }, 502);
    }
  }
  // Pull requests that say which lines they fix, for each line's state (sources/fixes.ts).
  if (section === 'fixes') return json(await fixes(env));
  // What each pull request the page names is about, for the box over "PR 596" (sources/prs.ts, pageRefs.ts).
  if (section === 'prs') {
    const numbers = askedNumbers(url.searchParams.get('n'));
    if (!numbers) return json({ error: `n is up to ${PRS_MAX} pull request numbers, comma-separated` }, 400);
    return json({ prs: await prInfos(env, numbers) });
  }
  // The line of merges on the Releases page (sources/timeline.ts): read when that page opens, and not for Needs attention, which it has no line for.
  if (section === 'timeline') return json(await memo('timeline', fresh, () => settle('timeline', () => timelineSection(env), 25_000), keep));
  // Every step of each user issue, for the User issues page's timeline (sources/issueLine.ts): read when the timeline opens.
  if (section === 'issueline') return json(await memo('issueline', fresh, () => settle('issueline', () => issueLineSection(env)), keep));
  // The map of the videos and the issues (sources/stageMap.ts): where each one is, the last 72 hours, and the team's drafts.
  if (section === 'stagemap') {
    // The issues are read each time, with the rule's answers; the videos, which read files on GitHub, are kept a minute.
    return json(await settle('stagemap', () => stageMapSection(env, fixes(env),
      memo('videos', fresh, () => settle('videos', () => PROVIDERS['videos']!(env, keep)), keep)), 40_000));
  }
  // The way that one issue went over that map (sources/issueWay.ts): read when an admin chooses the issue there.
  if (section === 'issueway') {
    const n = issueNumber(url.searchParams.get('issue') ?? '');
    if (!n) return json({ error: 'issue: an issue such as LAN-12' }, 400);
    return json(await memo('issueway:' + n, fresh, () => settle('issueway', () => issueWaySection(env, n)), keep));
  }
  const drafts = /^mapdrafts(?:\/([^/]+))?$/.exec(section);
  if (drafts) {
    if (drafts[1] && !UUID.test(drafts[1])) return json({ error: 'Not a draft id' }, 400);
    try {
      return json(drafts[1] ? await mapVersions(env, drafts[1], who.profileId) : await mapDrafts(env, who.profileId));
    } catch (e) {
      return json({ error: errorText(e) }, 502);
    }
  }
  // The Frontier Claude plan's readings over a time, for the top line's "Claude plan" window on every page (sources/claudePlanLine.ts).
  if (section === 'planline') {
    const days = planLineDays(url.searchParams.get('days'));
    return json(await memo('planline:' + days, fresh, () => settle('planline', () => claudePlanLineSection(env, days)), keep));
  }
  // One issue's flow through the agents, with each Claude session's tokens, for the lanes on its card (sources/issueFlow.ts): read when the lanes open.
  if (section === 'flow') {
    const issue = url.searchParams.get('issue') ?? '';
    if (!ISSUE.test(issue)) return json({ error: 'issue: an issue such as LAN-12' }, 400);
    return json(await memo('flow:' + issue, fresh, () => settle('flow', () => issueFlowSection(env, issue)), keep));
  }
  const provider = PROVIDERS[section];
  if (provider) return json(await memo(section, fresh, () => settle(section, () => provider(env, keep)), keep));
  return json({ error: 'Not found' }, 404);
}

/**
 * The chat with Claude on the map of the videos and the issues (docs/stage-map.md). The app's Worker keeps the question
 * and starts the GitHub machine that answers it (apps/web/worker/mapChat.ts). POST sends a question, GET goes on with
 * an answer whose connection broke (`id`, and `from`, the first line that is missing): both give one JSON value a line,
 * as the answer comes. DELETE is the person's Stop.
 */
async function mapChat(request: Request, url: URL, env: Env, profileId: string): Promise<Response> {
  const app = env.APP_ACTIONS;
  if (!app) return json({ error: 'Claude is not connected here (APP_ACTIONS).' }, 503);
  const token = bearer(request) ?? '';
  const id = url.searchParams.get('id') ?? '';
  if (request.method === 'DELETE') { await app.mapStop(token, id); return json({ ok: true }); }
  let answer: Awaited<ReturnType<typeof app.mapAsk>>;
  if (request.method === 'POST') {
    if (env.CHAT_RATE_LIMIT && !(await env.CHAT_RATE_LIMIT.limit({ key: profileId })).success) return json({ error: 'You sent many messages. Wait one minute.' }, 429);
    const text = await request.text();
    if (text.length > CHAT_BYTES) return json({ error: 'This question is too long. Ask it with fewer words.' }, 413);
    let body: unknown;
    try { body = JSON.parse(text); } catch { return json({ error: 'Not JSON' }, 400); }
    answer = await app.mapAsk(token, body);
  } else answer = await app.mapFollow(token, id, Number(url.searchParams.get('from') ?? 0));
  if (!answer.ok) return json({ error: answer.error }, answer.status);
  return new Response(answer.lines, { headers: { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store', 'x-question': answer.id, ...SECURITY_HEADERS } });
}

/**
 * "Apply" on the map (docs/stage-map.md, "Make a draft the real process"; apps/web/worker/flowLaunches.ts). GET says
 * where the draft is that becomes the approved flow; POST starts a check, approves the change, or stops it.
 */
async function mapFlow(request: Request, env: Env): Promise<Response> {
  if (!env.APP_ACTIONS) return json({ error: 'Claude is not connected here (APP_ACTIONS).' }, 503);
  let body: unknown = null;
  if (request.method === 'POST') {
    const text = await request.text();
    if (text.length > CHAT_BYTES) return json({ error: 'This draft is too large.' }, 413);
    try { body = JSON.parse(text) ?? {}; } catch { return json({ error: 'Not JSON' }, 400); }
  }
  const answer = await env.APP_ACTIONS.mapFlow(bearer(request) ?? '', body);
  return answer.ok ? json({ launch: answer.launch }) : json({ error: answer.error }, answer.status);
}

export default {
  fetch: (request, env, ctx) => handle(request, env, (work) => ctx.waitUntil(work))
} satisfies ExportedHandler<Env>;
