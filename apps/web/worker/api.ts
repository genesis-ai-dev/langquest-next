import { summarizeReports, type OrgReportsResponse } from '@langquest-next/core';
import { handleBible, type BibleDeps } from './bible';
import { handleSourceAudio } from './sourceAudio';
import { handleBlobs, type BlobDeps } from './blobs';
import type { Edge } from './edgeCache';
import { handleHelpAudio } from './helpAudio';
import { handleTutorialVideo } from './tutorialVideos';
import { FIXES_PATH, handleTutorialPicture, handleTutorialReview, PICTURE_PATH, PICTURES_PATH, REVIEW_PATH, TRUTH_PATH, type ReviewDeps } from './tutorialReview';
import { handleOrgExports, type ExportDeps } from './orgExports';
import { handleBackups, isBackupPath, type BackupDeps } from './backups';
import { handleContentAssistant, isAssistantPath, type AssistantDeps } from './contentAssistant';
import { handleContentSources, isSourcePath, type SourceDeps } from './contentSources';
import { handleContentRequests, isContentPath, type ContentDeps } from './contentRequests';
import { handleDbl, type DblDoorDeps } from './dbl';
import { FILMED_PATH, handleTutorialFilmed, type FilmedDeps } from './tutorialFilmed';
import { handleUserIssues, USER_ISSUES_PATH, type UserIssuesDeps } from './userIssues';
import { FLOW_PATH, handleFlow, type FlowDoorDeps } from './flowDoor';
import { handleMapChat, MAP_CHAT_PATH, type MapChatDeps } from './mapChatDoor';
import { CARD_QUESTIONS_PATH, handleCardQuestions, type CardQuestionsDeps } from './cardQuestions';
import { CARD_PICTURES_PATH, handleCardPictures, type CardPicturesDeps } from './cardPictures';
import { handleStuckLook, STUCK_LOOK_PATH, type StuckLookDeps } from './stuckLook';
import { handleIssues, ISSUES_PATH, type IssuesDeps } from './issuesDoor';
import { handleMergeChecks, MERGE_CHECKS_PATH, type MergeChecksDeps } from './mergeChecks';
import { handleTimingJobs, TIMING_JOBS_PATH, type TimingJobsDeps } from './timingJobs';
import { CLAUDE_SESSIONS_PATH, handleClaudeSessions, type ClaudeSessionsDeps } from './claudeSessions';
import { AGENT_RUNS_PATH, handleAgentRuns, type AgentRunsDeps } from './agentRuns';
import { handleHelpRecordings, HELP_RECORDINGS_PATH, type HelpRecordingsDeps } from './helpRecordings';
import { CONTACT_EMAILS_PATH, handleContactEmails, type ContactEmailsDeps } from './contactEmails';
import { handleTimingReview, TIMING_REVIEW_PATH, type TimingReviewDeps } from './timingReview';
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
  /** Where answers that are the same for everyone are kept (edgeCache.ts); without it each is made again. */
  edge?: Edge;
  /** The language explorer's data (`/api/languoids`, languoids.ts); without it that route answers 503. */
  languoids?: LanguoidDeps;
  /** Claude's nightly look at the tutorial videos' feedback (`/api/tutorial-review`, tutorialReview.ts); without it that route answers 503. */
  tutorialReview?: ReviewDeps;
  /** The filming saying its films are in (`/api/tutorial-filmed`, tutorialFilmed.ts); without it that route answers 503. */
  tutorialFilmed?: FilmedDeps;
  /** The organization export's door (`/api/orgs/:org/exports`, `/api/org-exports/`, orgExports.ts, decisions.md 206); without it those routes answer 503. */
  orgExports?: ExportDeps;
  /** Backups uploaded through the web app (`/api/backups`, `/api/backup-files/`, backups.ts); without it those routes answer 503. */
  backups?: BackupDeps;
  /** The Digital Bible Library door (`/api/orgs/:org/dbl/`, dbl.ts): an organization's key and the Bibles it opens; without it those routes answer 503. */
  dbl?: DblDoorDeps;
  /** The files an organization sends to the LangQuest team (contentRequests.ts); without it those routes answer 503. */
  contentRequests?: ContentDeps;
  /** An organization's own website, app or API, read for its admin (contentSources.ts); without it those routes answer 503. */
  contentSources?: SourceDeps;
  /** The assistant that writes the rules of an organization's content (contentAssistant.ts); it says it is off while it has no key. */
  contentAssistant?: AssistantDeps;
  /** The watch for user issues (`/api/user-issues`, userIssues.ts); without it that route answers 503. */
  userIssues?: UserIssuesDeps;
  /** Questions from the ops dashboard's cards (`/api/card-questions`, cardQuestions.ts); without it that route answers 503. */
  cardQuestions?: CardQuestionsDeps;
  /** Claude's look for stuck work (`/api/stuck-look`, stuckLook.ts); without it that route answers 503. */
  stuckLook?: StuckLookDeps;
  /** The pictures of the issue cards (`/api/card-pictures`, cardPictures.ts); without it that route answers 503. */
  cardPictures?: CardPicturesDeps;
  /** The GitHub machine that answers in the chat on the dashboard's map (`/api/map-chat/<id>`, mapChatDoor.ts). */
  mapChat?: MapChatDeps;
  /** The GitHub machine that checks a draft of that map and merges an approved one (`/api/flow/<id>`, flowDoor.ts). */
  flow?: FlowDoorDeps;
  /** The after-merge check of the dashboard's open items (`/api/merge-checks`, mergeChecks.ts); without it that route answers 503. */
  mergeChecks?: MergeChecksDeps;
  /** The team's issues for the jobs on GitHub Actions (`/api/issues`, issuesDoor.ts); without it that route answers 503. */
  issues?: IssuesDeps;
  /** The batch run of verse timings onto the timing job queue (`/api/timing-jobs`, timingJobs.ts); without it that route answers 503. */
  timingJobs?: TimingJobsDeps;
  /** The tokens of each Claude session of the agents (`/api/claude-sessions`, claudeSessions.ts); without it that route answers 503. */
  claudeSessions?: ClaudeSessionsDeps;
  /** What each session of the agents that use the app did (`/api/agent-runs`, agentRuns.ts); without it that route answers 503. */
  agentRuns?: AgentRunsDeps;
  /** The weekly job that records help mode's new words (`/api/help-recordings`, helpRecordings.ts); without it that route answers 503. */
  helpRecordings?: HelpRecordingsDeps;
  /** The emails sent to contact@langquest.org, for the ops dashboard (`/api/contact-emails`, contactEmails.ts); without it that route answers 503. */
  contactEmails?: ContactEmailsDeps;
  /** The samples of that batch run, for a Global Viewer to check by ear (`/api/timing-review`, timingReview.ts); without it, or without `globalViewerOn`, that route answers 503. */
  timingReview?: TimingReviewDeps['rpc'];
  /** Nearby sync's certificates and attestations (`/api/nearby/*`, nearby.ts); without it those routes answer 503. */
  nearby?: NearbyDeps;
  /** Delivery of teammates' signed work (`/api/relay`, relay.ts); without it the route answers 503. */
  relay?: RelayDeps;
  /** A newcomer's first contact (`/api/nearby/join`, nearbyJoin.ts); without it the route answers 503. */
  join?: JoinDeps;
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
  headers.set('access-control-allow-headers', 'authorization, if-none-match, content-type, range, x-backup-size, x-crc32');
  headers.set('access-control-expose-headers', 'etag, x-as-of, content-range, accept-ranges, content-length, x-source');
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
  if (url.pathname.startsWith('/api/help-audio/')) return handleHelpAudio(request, deps.blobs?.bucket, deps.edge);
  if (url.pathname.startsWith('/api/tutorials/')) return handleTutorialVideo(request, deps.blobs);
  if (url.pathname === REVIEW_PATH || url.pathname === FIXES_PATH || url.pathname === TRUTH_PATH || url.pathname.startsWith(PICTURES_PATH)) {
    return deps.tutorialReview ? handleTutorialReview(request, { ...deps.tutorialReview, pictures: deps.blobs?.bucket }) : json(503, { error: 'The tutorial review is not set up here.' });
  }
  if (url.pathname.startsWith(PICTURE_PATH)) return handleTutorialPicture(request, deps.blobs?.bucket, deps.blobs?.serviceKey);
  if (url.pathname === USER_ISSUES_PATH) return deps.userIssues ? handleUserIssues(request, deps.userIssues) : json(503, { error: 'The watch for user issues is not set up here.' });
  if (url.pathname === TIMING_REVIEW_PATH) {
    const gv = deps.globalViewerOn;
    return deps.timingReview && gv ? handleTimingReview(request, { profileOf: deps.profileOf, globalViewerOn: gv, rpc: deps.timingReview }) : json(503, { error: 'The timing samples are not set up here.' });
  }
  if (url.pathname === TIMING_JOBS_PATH) return deps.timingJobs ? handleTimingJobs(request, deps.timingJobs) : json(503, { error: 'The timing job queue is not set up here.' });
  if (url.pathname === CONTACT_EMAILS_PATH) return deps.contactEmails ? handleContactEmails(request, deps.contactEmails) : json(503, { error: 'The contact mailbox is not set up here.' });
  if (url.pathname === CLAUDE_SESSIONS_PATH) return deps.claudeSessions ? handleClaudeSessions(request, deps.claudeSessions) : json(503, { error: 'The Claude sessions record is not set up here.' });
  if (url.pathname === AGENT_RUNS_PATH) return deps.agentRuns ? handleAgentRuns(request, deps.agentRuns) : json(503, { error: 'The record of the agents that use the app is not set up here.' });
  if (url.pathname === HELP_RECORDINGS_PATH || url.pathname.startsWith(`${HELP_RECORDINGS_PATH}/`)) return deps.helpRecordings ? handleHelpRecordings(request, deps.helpRecordings) : json(503, { error: 'The recordings of help are not set up here.' });
  if (url.pathname === ISSUES_PATH) return deps.issues ? handleIssues(request, deps.issues) : json(503, { error: 'The issues door is not set up here.' });
  if (url.pathname === MERGE_CHECKS_PATH) return deps.mergeChecks ? handleMergeChecks(request, deps.mergeChecks) : json(503, { error: 'The after-merge check is not set up here.' });
  if (url.pathname === CARD_QUESTIONS_PATH) return deps.cardQuestions ? handleCardQuestions(request, deps.cardQuestions) : json(503, { error: 'Questions from the ops dashboard are not set up here.' });
  if (url.pathname === CARD_PICTURES_PATH) return deps.cardPictures ? handleCardPictures(request, deps.cardPictures) : json(503, { error: 'The pictures of the issue cards are not set up here.' });
  if (url.pathname === STUCK_LOOK_PATH) return deps.stuckLook ? handleStuckLook(request, deps.stuckLook) : json(503, { error: 'Claude\'s look for stuck work is not set up here.' });
  if (url.pathname.startsWith(MAP_CHAT_PATH)) return deps.mapChat ? handleMapChat(request, deps.mapChat) : json(503, { error: 'The chat on the map is not set up here.' });
  if (url.pathname.startsWith(FLOW_PATH)) return deps.flow ? handleFlow(request, deps.flow) : json(503, { error: 'The approval of a draft is not set up here.' });
  if (url.pathname === FILMED_PATH) return deps.tutorialFilmed ? handleTutorialFilmed(request, deps.tutorialFilmed) : json(503, { error: 'The tutorial intake is not set up here.' });
  if (url.pathname === JOIN_PATH) return deps.join ? handleJoin(request, deps.join) : json(503, { error: 'Nearby sync is not set up here yet.' });
  if (isNearbyPath(url.pathname)) return deps.nearby ? handleNearby(request, deps.nearby) : json(503, { error: 'Nearby sync is not set up here yet.' });
  if (url.pathname === RELAY_PATH) return deps.relay ? handleRelay(request, deps.relay) : json(503, { error: 'Nearby sync is not set up here yet.' });
  if (url.pathname === '/api/languoids') {
    return deps.languoids ? handleLanguoids(request, deps.languoids) : json(503, { error: 'The language list is not set up here.' });
  }
  if (/^\/api\/orgs\/[^/]+\/dbl\//.test(url.pathname)) {
    return deps.dbl ? handleDbl(request, deps.dbl) : json(503, { error: 'The Digital Bible Library is not set up here.' });
  }
  if (isContentPath(url.pathname)) return deps.contentRequests ? handleContentRequests(request, deps.contentRequests) : json(503, { error: 'Content requests are not set up here.' });
  if (isAssistantPath(url.pathname)) return deps.contentAssistant ? handleContentAssistant(request, deps.contentAssistant) : json(200, { on: false });
  if (isSourcePath(url.pathname)) return deps.contentSources ? handleContentSources(request, deps.contentSources) : json(503, { error: 'Content sources are not set up here.' });
  if (isBackupPath(url.pathname)) return deps.backups ? handleBackups(request, deps.backups) : json(503, { error: 'Backups are not set up here.' });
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
  const token = /^Bearer (.+)$/.exec(request.headers.get('authorization') ?? '')?.[1];
  const profileId = token ? await deps.profileOf(token) : null;
  if (!profileId) return json(401, { error: 'Sign in again.' });
  let out: OrgReportsResponse | null;
  try {
    // Membership first, as the token routes do, so nobody wakes an
    // organization's object, or makes it read the database again with
    // fresh=1, by naming it.
    // A Global Viewer whose access is on reads every organization's, every language of it (decisions.md 158).
    const fresh = url.searchParams.get('fresh') === '1';
    out = (await deps.orgsOf(profileId)).includes(orgId) ? await deps.reports(orgId, profileId, fresh)
      : (await deps.globalViewerOn?.(token!)) ? await deps.reports(orgId, profileId, fresh, true)
      : null;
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
