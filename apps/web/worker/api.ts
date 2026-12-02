import { summarizeReports, type OrgReportsResponse } from '@langquest-next/core';
import { handleBible, type BibleDeps } from './bible';
import { handleSourceAudio } from './sourceAudio';
import { handleBlobs, type BlobDeps } from './blobs';
import { handleHelpAudio } from './helpAudio';
import { handleTutorialVideo } from './tutorialVideos';
import { FIXES_PATH, handleTutorialPicture, handleTutorialReview, PICTURE_PATH, PICTURES_PATH, REVIEW_PATH, type ReviewDeps } from './tutorialReview';
import { handleOrgExports, type ExportDeps } from './orgExports';
import { FILMED_PATH, handleTutorialFilmed, type FilmedDeps } from './tutorialFilmed';
import { handleUserIssues, USER_ISSUES_PATH, type UserIssuesDeps } from './userIssues';
import { CARD_QUESTIONS_PATH, handleCardQuestions, type CardQuestionsDeps } from './cardQuestions';
import { handleLanguoids, type LanguoidDeps } from './languoids';
import { handleAgentApi, type AgentDeps } from './agent/http';
import { handleNearby, isNearbyPath, type NearbyDeps } from './nearby';
import { handleRelay, RELAY_PATH, type RelayDeps } from './relay';
import { handleJoin, JOIN_PATH, type JoinDeps } from './nearbyJoin';

export interface ApiDeps {
  /** The profile a Supabase access token belongs to, or null when it is not valid. */
  profileOf(token: string): Promise<string | null>;
  /** The organizations a profile is an active member of (agent/store.ts). */
  orgsOf(profileId: string): Promise<string[]>;
  /**
   * The caller's languages in the organization, or null when they are not in
   * it; with `everyLanguage`, all of them (a Global Viewer, decisions.md 158).
   */
  reports(orgId: string, profileId: string, fresh: boolean, everyLanguage?: boolean): Promise<OrgReportsResponse | null>;
  /**
   * Is this token a Global Viewer's whose access is on (granted, not revoked,
   * an aal2 session)? Without it, nobody is.
   */
  globalViewerOn?(token: string): Promise<boolean>;
  /** Bible Brain (`/api/bible/*`, bible.ts); without it, or without its key, those routes answer 503. */
  bible?: Omit<BibleDeps, 'profileOf'>;
  /** Recordings and guide media (`/api/blobs/*`, `/api/blob-urls/*`, blobs.ts); without it those routes answer 503. */
  blobs?: Omit<BlobDeps, 'profileOf'>;
  /** The access-token API for apps and agents (`/api/v1/*`, agent/http.ts); without it those routes answer 503. */
  agent?: AgentDeps;
  /** The language explorer's data (`/api/languoids`, languoids.ts); without it that route answers 503. */
  languoids?: LanguoidDeps;
  /** Claude's nightly look at the tutorial videos' feedback (`/api/tutorial-review`, tutorialReview.ts); without it that route answers 503. */
  tutorialReview?: ReviewDeps;
  /** The filming saying its films are in (`/api/tutorial-filmed`, tutorialFilmed.ts); without it that route answers 503. */
  tutorialFilmed?: FilmedDeps;
  /** The organization export's door (`/api/orgs/:org/exports`, `/api/org-exports/`, orgExports.ts, decisions.md 206); without it those routes answer 503. */
  orgExports?: ExportDeps;
  /** The watch for user issues (`/api/user-issues`, userIssues.ts); without it that route answers 503. */
  userIssues?: UserIssuesDeps;
  /** Questions from the ops dashboard's cards (`/api/card-questions`, cardQuestions.ts); without it that route answers 503. */
  cardQuestions?: CardQuestionsDeps;
  /** Nearby sync's certificates and attestations (`/api/nearby/*`, nearby.ts); without it those routes answer 503. */
  nearby?: NearbyDeps;
  /** Delivery of teammates' signed work (`/api/relay`, relay.ts); without it the route answers 503. */
  relay?: RelayDeps;
  /** A newcomer's first contact (`/api/nearby/join`, nearbyJoin.ts); without it the route answers 503. */
  join?: JoinDeps;
  /** A reports request of SLOW_REPORTS_MS or more names the step that took most of it (the request tally counts it). */
  slowStep?(step: ReportsStep): void;
  /** The clock the steps are timed by; tests set one. */
  clock?(): number;
}

/**
 * The steps of a reports request: the token and its session (`auth`), the
 * membership and Global Viewer checks (`member`), the organization's object
 * with its catch-up (`object`), or none of them (`other`: they took under
 * half the time).
 */
export type ReportsStep = 'auth' | 'member' | 'object' | 'other';

/** The time from which a reports request is slow, as the ops dashboard counts it (apps/admin/src/sources/ops.ts). */
export const SLOW_REPORTS_MS = 1_000;

/**
 * Times a reports request's steps. A request of SLOW_REPORTS_MS or more
 * tells `slowStep` which step took most of it: the tally said only that
 * some were slow (LAN-319), not whether the time went to the checks before
 * the organization's object or to the object itself.
 */
function stepTimer(deps: ApiDeps) {
  const now = () => (deps.clock ? deps.clock() : Date.now());
  const began = now();
  const spent: Record<Exclude<ReportsStep, 'other'>, number> = { auth: 0, member: 0, object: 0 };
  return {
    async time<T>(step: Exclude<ReportsStep, 'other'>, run: () => Promise<T>): Promise<T> {
      const at = now();
      try {
        return await run();
      } finally {
        spent[step] += now() - at;
      }
    },
    done(): void {
      const total = now() - began;
      if (!deps.slowStep || total < SLOW_REPORTS_MS) return;
      const steps = Object.keys(spent) as Exclude<ReportsStep, 'other'>[];
      const slowest = steps.reduce((a, b) => (spent[b] > spent[a] ? b : a));
      deps.slowStep(steps.reduce((sum, s) => sum + spent[s], 0) * 2 < total ? 'other' : slowest);
    }
  };
}

const NO_STORE = { 'cache-control': 'private, no-store' };

const jsonText = (status: number, text: string, headers: Record<string, string> = {}) =>
  new Response(text, { status, headers: { 'content-type': 'application/json', ...NO_STORE, ...headers } });

const json = (status: number, body: unknown, headers: Record<string, string> = {}) => jsonText(status, JSON.stringify(body), headers);

/** A validator for the rows alone (given as the JSON text of what it covers), so an unchanged answer is a 304 even though `asOf` moved on. */
async function etagOf(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return `"${[...new Uint8Array(digest).slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('')}"`;
}

/**
 * The app on a developer's machine (Metro's web page, a simulator) runs on
 * another origin than the Worker. Hosted, the web app is served from the
 * Worker's own origin and phones need no CORS, so only local origins get it.
 * The token travels in a header, never a cookie, so no credentials are allowed.
 */
const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|10\.0\.2\.2)(:\d+)?$/;

function withCors(request: Request, res: Response): Response {
  const origin = request.headers.get('origin');
  if (!origin || !LOCAL_ORIGIN.test(origin)) return res;
  const headers = new Headers(res.headers);
  headers.set('access-control-allow-origin', origin);
  headers.set('access-control-allow-headers', 'authorization, if-none-match, content-type, range');
  headers.set('access-control-expose-headers', 'etag, x-as-of, content-range, accept-ranges, content-length');
  headers.set('vary', 'origin');
  return new Response(res.body, { status: res.status, headers });
}

/**
 * `GET /api/orgs/:org/reports[?fresh=1][&view=summary]` with
 * `Authorization: Bearer <access token>`. `view=summary` answers each
 * language's progress alone (a phone's overview). Every 200 carries an
 * ETag over its rows and `X-As-Of`; a matching `If-None-Match` gets a 304
 * with the same headers, so a phone keeps what it has and learns how fresh
 * it is without downloading it again.
 */
export async function handleApi(request: Request, deps: ApiDeps): Promise<Response> {
  // Its own CORS: any origin may call it with a token (agent/http.ts).
  const path = new URL(request.url).pathname;
  if (path === '/api/v1' || path.startsWith('/api/v1/')) {
    return deps.agent ? handleAgentApi(request, deps.agent) : json(503, { error: 'The API is not set up here.' });
  }
  if (request.method === 'OPTIONS') return withCors(request, new Response(null, { status: 204, headers: { 'access-control-allow-methods': 'GET, HEAD, PUT, POST' } }));
  return withCors(request, await answer(request, deps));
}

async function answer(request: Request, deps: ApiDeps): Promise<Response> {
  const url = new URL(request.url);
  if (url.pathname.startsWith('/api/bible/')) return handleBible(request, { key: undefined, ...deps.bible, profileOf: deps.profileOf });
  if (url.pathname === '/api/source-audio') return handleSourceAudio(request, { profileOf: deps.profileOf });
  if (url.pathname === '/api/blobs' || url.pathname.startsWith('/api/blobs/') || url.pathname.startsWith('/api/blob-urls/')) {
    return deps.blobs ? handleBlobs(request, { ...deps.blobs, profileOf: deps.profileOf }) : json(503, { error: 'File storage is not set up here.' });
  }
  if (url.pathname.startsWith('/api/help-audio/')) return handleHelpAudio(request, deps.blobs?.bucket);
  if (url.pathname.startsWith('/api/tutorials/')) return handleTutorialVideo(request, deps.blobs);
  if (url.pathname === REVIEW_PATH || url.pathname === FIXES_PATH || url.pathname.startsWith(PICTURES_PATH)) {
    return deps.tutorialReview ? handleTutorialReview(request, { ...deps.tutorialReview, pictures: deps.blobs?.bucket }) : json(503, { error: 'The tutorial review is not set up here.' });
  }
  if (url.pathname.startsWith(PICTURE_PATH)) return handleTutorialPicture(request, deps.blobs?.bucket, deps.blobs?.serviceKey);
  if (url.pathname === USER_ISSUES_PATH) return deps.userIssues ? handleUserIssues(request, deps.userIssues) : json(503, { error: 'The watch for user issues is not set up here.' });
  if (url.pathname === CARD_QUESTIONS_PATH) return deps.cardQuestions ? handleCardQuestions(request, deps.cardQuestions) : json(503, { error: 'Questions from the ops dashboard are not set up here.' });
  if (url.pathname === FILMED_PATH) return deps.tutorialFilmed ? handleTutorialFilmed(request, deps.tutorialFilmed) : json(503, { error: 'The tutorial intake is not set up here.' });
  if (url.pathname === JOIN_PATH) return deps.join ? handleJoin(request, deps.join) : json(503, { error: 'Nearby sync is not set up here yet.' });
  if (isNearbyPath(url.pathname)) return deps.nearby ? handleNearby(request, deps.nearby) : json(503, { error: 'Nearby sync is not set up here yet.' });
  if (url.pathname === RELAY_PATH) return deps.relay ? handleRelay(request, deps.relay) : json(503, { error: 'Nearby sync is not set up here yet.' });
  if (url.pathname === '/api/languoids') {
    return deps.languoids ? handleLanguoids(request, deps.languoids) : json(503, { error: 'The language list is not set up here.' });
  }
  if (/^\/api\/orgs\/[^/]+\/exports(\/|$)/.test(url.pathname) || url.pathname.startsWith('/api/org-exports/')) {
    return deps.orgExports ? handleOrgExports(request, deps.orgExports) : json(503, { error: 'Exports are not set up here.' });
  }
  const match = /^\/api\/orgs\/([^/]+)\/reports$/.exec(url.pathname);
  if (!match) return json(404, { error: 'Not found.' });
  if (request.method !== 'GET') return json(405, { error: 'Only GET is supported.' });
  let orgId: string;
  try {
    orgId = decodeURIComponent(match[1]!);
  } catch {
    return json(400, { error: 'That organization id is not valid.' });
  }
  const steps = stepTimer(deps);
  try {
    return await answerReports(request, url, orgId, deps, steps);
  } finally {
    steps.done();
  }
}

async function answerReports(request: Request, url: URL, orgId: string, deps: ApiDeps, steps: ReturnType<typeof stepTimer>): Promise<Response> {
  const token = /^Bearer (.+)$/.exec(request.headers.get('authorization') ?? '')?.[1];
  const profileId = token ? await steps.time('auth', () => deps.profileOf(token)) : null;
  if (!profileId) return json(401, { error: 'Sign in again.' });
  let out: OrgReportsResponse | null;
  try {
    // Membership first, as the token routes do, so nobody wakes an
    // organization's object, or makes it read the database again with
    // fresh=1, by naming it.
    // A Global Viewer whose access is on reads every organization's, every language of it (decisions.md 158).
    const fresh = url.searchParams.get('fresh') === '1';
    const scope = await steps.time('member', async () => ((await deps.orgsOf(profileId)).includes(orgId) ? 'member'
      : (await deps.globalViewerOn?.(token!)) ? 'everyLanguage' : null));
    out = scope === null ? null
      : await steps.time('object', () => (scope === 'member' ? deps.reports(orgId, profileId, fresh) : deps.reports(orgId, profileId, fresh, true)));
  } catch (e) {
    console.error(`reports ${orgId}:`, e);
    return json(502, { error: 'The server could not read this organization just now. Try again.' });
  }
  if (!out) return json(403, { error: 'You are not a member of this organization.' });
  const body = url.searchParams.get('view') === 'summary' ? summarizeReports(out) : withOverdueZero(out);
  // A language moving out of "being prepared" changes the answer, not only its rows.
  const preparing = 'preparing' in body ? body.preparing ?? [] : [];
  // The rows are the big part: written out once, for the validator and for the answer.
  const rowsText = JSON.stringify(body.rows);
  const headers = { etag: await etagOf(preparing.length ? `{"rows":${rowsText},"preparing":${JSON.stringify(preparing)}}` : rowsText), 'x-as-of': body.asOf };
  if (request.headers.get('if-none-match') === headers.etag) return new Response(null, { status: 304, headers: { ...NO_STORE, ...headers } });
  const { rows: _rows, ...rest } = body;
  const restText = JSON.stringify(rest);
  return jsonText(200, `${restText.slice(0, -1)}${restText === '{}' ? '' : ','}"rows":${rowsText}}`, headers);
}

/**
 * Apps built before due dates were removed (decision 126) still show an
 * "Overdue requests" tile and add up `attention.overdueRequests`; without the
 * field they show NaN. Nothing is overdue any more, so they are told 0.
 */
function withOverdueZero(out: OrgReportsResponse): OrgReportsResponse {
  return { ...out, rows: out.rows.map((r) => ({ ...r, report: { ...r.report, attention: { ...r.report.attention, overdueRequests: 0 } } })) };
}
