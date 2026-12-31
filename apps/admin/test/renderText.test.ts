import { ASSISTANT_USE_LOGIC } from '../src/pageAssistantUse';
import { CONTENT_REQUESTS_LOGIC } from '../src/pageContentRequests';
import { describe, expect, it } from 'vitest';
import { page } from '../src/page';
import { OPS_RENDER_SCRIPT } from '../src/pageOpsRender';
import { RENDER_SCRIPT } from '../src/pageRender';
import { REPORT_LOGIC, REPORT_MARKS_SCRIPT } from '../src/pageReports';
import { TEAM_EMAILS_LOGIC } from '../src/pageTeamEmails';
import { AGENT_SESSIONS_LOGIC } from '../src/pageAgentSessions';
import { HELP_RECORDINGS_LOGIC } from '../src/pageHelpRecordings';

// Every part of the dashboard draws what came from outside as text, never as page code (LAN-503): feedback, store
// reviews, crash causes, error names, organization and language names, a job's error. Each part is drawn here with a
// tag in every text field, and no tag may reach the page. A part added to RENDER without its data here fails the
// first test, so no part goes unchecked.

/** The page's script between two markers. */
function between(text: string, from: string, to: string): string {
  const a = text.indexOf(from);
  const b = text.indexOf(to, a + from.length);
  expect(a, from).toBeGreaterThanOrEqual(0);
  expect(b, to).toBeGreaterThan(a);
  return text.slice(a, b);
}

const html = await page({ supabaseUrl: 'https://abc.supabase.co', anonKey: 'k' }, 'n').text();
// The page's own helpers, as the browser runs them: esc, num, ms, when, stat, table, short…
const HELPERS = [
  between(html, 'const esc = ', '\nconst KEY'),
  between(html, '// ---- formatting', '// ---- the session'),
  between(html, 'function longTime(t) {', '\n}\n') + '\n}',
  between(html, 'function storeCardId(lane, title) {', '\n'),
  between(html, 'function nearbyTotals(d) {', '\n}\n') + '\n}',
  between(html, 'const SQLSTATE = ', '\n'),
  between(html, 'const wcls = ', '\n'),
  // A message folds to its line as a user issue's card does (pageIssues.ts foldCard), so its words go through the real one.
  between(html, 'function foldCard(c, attrs, pill, body) {', '\n}\n') + '\n}',
  'const issueOpen = new Set();'
].join('\n');

// The parts that hand their data to another drawer, with tests of their own text (issues.test.ts, research.test.ts,
// videoPage.test.ts, reports.test.ts).
const HANDED_ON = ['videos', 'userissues', 'userreports', 'research'];

const draw = new Function(`
  ${HELPERS}
  let VIDEOS = null;
  // A video's name as a link to YouTube (pageVideos.ts videoName): with no videos read, the name as text.
  const videoName = (name) => esc(name);
  const videosHtml = () => '', userIssuesHtml = () => '', liveIssues = (d) => d, userReportsHtml = () => '', researchHtml = () => '';
  let planned = null;
  const planOf = () => planned;
  // The emails' drawer (pageReports.ts contactEmailsHtml), with the page's links as plain text.
  const safeLink = (u) => /^https:\/\//.test(String(u || '')) ? u : null;
  const outLink = (href, words) => '<a href="' + esc(href) + '">' + words + '</a>';
  const prLink = (p) => 'PR ' + esc(p.number);
  const watchSaid = () => 'at about 10:15';
  ${REPORT_LOGIC}
  ${REPORT_MARKS_SCRIPT}
  ${RENDER_SCRIPT}
  ${CONTENT_REQUESTS_LOGIC}
  ${ASSISTANT_USE_LOGIC}
  ${TEAM_EMAILS_LOGIC}
  ${AGENT_SESSIONS_LOGIC}
  ${HELP_RECORDINGS_LOGIC}
  ${OPS_RENDER_SCRIPT}
  return { RENDER, plan: (p) => { planned = p; } };
`)() as { RENDER: Record<string, (d: unknown, now?: unknown) => string>; plan: (p: unknown) => void };

// A field's text: a tag that names the field. Drawn as text, it shows as &lt;x-…; drawn as code, it is a tag.
const drawn = new Set<string>();
const t = (field: string): string => {
  drawn.add(field);
  return `'"><x-${field}>`;
};
/** A field the page shows only the start of (a commit, an id): still a tag, but not looked for whole. */
const cut = (field: string): string => `'"><x-${field}>`;
const AT = '2026-12-01T10:00:00Z';

type Case = [part: string, data: unknown, now?: unknown];
const cases = (): Case[] => [
  ['jobs', { jobs: [
    { job: t('jobs.job'), runs_on: t('jobs.runs_on'), last_at: AT, last_outcome: t('jobs.last_outcome'), last_error_class: t('jobs.last_error_class'), runs: 3, failures: 1, p95_ms: 120, stale: false, streak: 0 },
    { job: 'idle-job', runs_on: 'worker', last_at: AT, last_outcome: 'ok', runs: 1, failures: 0, p95_ms: 5, stale: true, streak: 0 }
  ] }, { [`'"><x-jobs.job>`]: { error: t('jobs.now.error') }, 'idle-job': { running: false, key: t('jobs.now.key') } }],
  ['clients', {
    sync: { [t('clients.sync.outcome')]: { records: 2, installs: 1 }, ok: { records: 5, installs: 2 } },
    errors: [{ name: t('clients.errors.name'), fatal: true, where: t('clients.errors.where'), code: t('clients.errors.code'), lastAt: AT, day: 1, records: 2, installs: 1, errorId: t('clients.errors.errorId') }],
    transfer: { down: { count: 3, failHttp5xx: 1 }, up: { count: 2 } },
    installs: { day: 1, week: 2, all: 3 },
    syncErrors: [{ code: t('clients.syncErrors.code'), records: 1, installs: 1 }],
    device: { reporting: 1, lostRecordings: 0, unsentOverDay: 0, downloadStuckOverDay: 0, lowDisk: 0 },
    auth: [
      { op: t('clients.auth.op'), outcome: t('clients.auth.outcome'), code: t('clients.auth.code'), records: 1, installs: 1, lastAt: AT, class: 'server' },
      { op: t('clients.auth.op.nofault'), outcome: 'refused', records: 1, installs: 1, lastAt: AT, class: 'no_fault' }
    ],
    expected: [{ where: t('clients.expected.where'), name: t('clients.expected.name'), code: t('clients.expected.code'), count: 1, installs: 1, lastAt: AT }],
    audio: { takes: 4, saveFail: 1 },
    platforms: [{ os: t('clients.platforms.os'), installs: 2 }]
  }],
  ['code', {
    live: { build: cut('code.live.build'), url: 'https://app.example.org' }, main: { sha: cut('code.main.sha'), at: AT, title: t('code.main.title') }, behind: 2, appChanged: true,
    runs: [{ url: t('code.runs.url'), workflow: t('code.runs.workflow'), event: t('code.runs.event'), sha: t('code.runs.sha'), conclusion: t('code.runs.conclusion'), at: AT }]
  }],
  ['cloudflare', {
    workers: [{ name: t('cloudflare.workers.name'), requests: 10, errors: 1, errorRate: 0.1, cpuP99: 2000, lastBuild: { outcome: t('cloudflare.lastBuild.outcome'), at: AT, commit: cut('cloudflare.lastBuild.commit') }, statuses: { [t('cloudflare.statuses.key')]: 2, success: 8 } }],
    notes: [t('cloudflare.notes')]
  }],
  ['supabase', { projects: [
    { name: t('supabase.failed.name'), ref: t('supabase.failed.ref'), status: t('supabase.failed.status'), error: t('supabase.failed.error') },
    { name: t('supabase.name'), ref: t('supabase.ref'), status: 'ACTIVE_HEALTHY',
      health: [{ name: t('supabase.health.name'), healthy: false, status: t('supabase.health.status') }],
      logs: { gatewayTotal: 1, gateway5xx: 1, function5xx: 0, postgresErrors: 1, authErrors: 0, errors: [{ source: t('supabase.errors.source'), code: t('supabase.errors.code'), what: t('supabase.errors.what'), n: 1, lastAt: AT }] },
      logsError: t('supabase.logsError'),
      functions: [{ slug: t('supabase.functions.slug'), status: t('supabase.functions.status'), version: 3, updatedAt: AT }] }
  ] }],
  ['database', { connections: 3, maxConnections: 10, stats: { hitRatio: 0.99, since: AT, deadlocks: 0 }, rpcSince: AT,
    rpc: [{ rpc: t('database.rpc.rpc'), calls: 4, mean_ms: 600, max_ms: 900, total_s: 2 }] }],
  ['expo', {
    builds: [{ platform: t('expo.builds.platform'), profile: t('expo.builds.profile'), appVersion: t('expo.builds.appVersion'), runtime: t('expo.builds.runtime'), status: t('expo.builds.status'), at: AT }],
    submissions: [{ platform: t('expo.submissions.platform'), error: t('expo.submissions.error'), status: t('expo.submissions.status'), at: AT }],
    updates: [{ branch: t('expo.updates.branch'), platform: t('expo.updates.platform'), runtime: t('expo.updates.runtime'), group: t('expo.updates.group'), at: AT }]
  }],
  ['googleplay', {
    crash: { userPerceived: 0.02 }, anr: { userPerceived: 0.001 }, freshThrough: t('googleplay.freshThrough'),
    reviews: { lowWeek: 1, average: 3.5, count: 2, since: AT, recent: [{ stars: 1, at: AT, version: t('googleplay.reviews.version'), text: t('googleplay.reviews.text') }] },
    issues: [
      { type: t('googleplay.issues.type'), uri: t('googleplay.issues.uri'), cause: t('googleplay.issues.cause'), location: t('googleplay.issues.location'), reports: 2, users: 1, lastAt: AT },
      { type: 'CRASH', cause: t('googleplay.issues.cause.nolink'), location: t('googleplay.issues.location.nolink'), reports: 1, users: 1, lastAt: AT }
    ],
    notes: [t('googleplay.notes')]
  }],
  ['appstore', {
    versions: [{ version: t('appstore.versions.version'), platform: t('appstore.versions.platform'), state: t('appstore.versions.state'), at: AT }],
    builds: [{ version: t('appstore.builds.version'), build: t('appstore.builds.build'), state: t('appstore.builds.state'), expired: true, uploadedAt: AT }],
    testflightCrashes: { week: 1, recent: [{ device: t('appstore.crashes.device'), os: t('appstore.crashes.os'), at: AT }] },
    reviews: { lowWeek: 1, average: 2, count: 1, since: AT, recent: [{ stars: 2, at: AT, territory: t('appstore.reviews.territory'), title: t('appstore.reviews.title'), text: t('appstore.reviews.text') }] },
    notes: [t('appstore.notes')]
  }],
  ['v2', { states: { done: 1, error: 1 }, projects: [{ project_id: t('v2.projects.project_id'), state: t('v2.projects.state'), step: t('v2.projects.step'), total: 4, done: 2, started_at: AT, failed_7d: 1 }] }],
  ['feedback', { items: [
    { id: t('feedback.id'), kind: t('feedback.kind'), status: t('feedback.status'), created_at: AT, body: t('feedback.body'),
      context: { screen: t('feedback.context.screen'), os: t('feedback.context.os'), appVersion: t('feedback.context.appVersion'), channel: t('feedback.context.channel') },
      voice_format: 'm4a', voice_ms: 4000, shared_name: t('feedback.shared_name'), shared_email: t('feedback.shared_email'),
      install_id: t('feedback.install_id'), has_screenshot: true, has_picture: true },
    { id: t('feedback.done.id'), kind: 'bug', status: 'done', created_at: AT, body: null, context: null }
  ] }],
  ['safety', {
    rejected: [{ day: t('safety.rejected.day'), rejected: 2, invalid: 1, installs: 1, notMember: 0, notAllowed: 0, clockAhead: 0, other: 1, notListed: 0 }],
    arrivals: [{ day: t('safety.arrivals.day'), p95Ms: 4000, futureStamped: 1, newEvents: 5, sampled: 5, p50Ms: 1000, maxMs: 9000, futureInstalls: 1 }],
    canary: [{ at: AT, outcome: t('safety.canary.outcome'), languages: 2, mismatched: 1, stream: t('safety.canary.stream'), org: t('safety.canary.org') }],
    pipeline: {
      lagging: 1,
      lag: [{ name: t('safety.lag.name'), orgId: t('safety.lag.orgId'), behind: 3, head: 9, projectedAt: AT, waitingSince: AT, passesSince: 2, left: true }],
      snapshots: { overdue: 1, oldReducer: 0, noCut: 0, worst: [{ name: null, languageId: t('safety.worst.languageId'), orgId: t('safety.worst.orgId'), behind: 4, ageMinutes: 90 }] },
      largest: [{ name: t('safety.largest.name'), orgId: t('safety.largest.orgId'), events: 100, snapshotBytes: 2048 }]
    },
    copies: {
      total: { snapshots: 2, languages: 1, versions: 1, pieces: 3, chars: 4096 },
      byVersion: [{ reducer: t('safety.copies.reducer'), languages: 1, snapshots: 2, pieces: 3, chars: 4096, newestAt: AT, oldestAt: AT }],
      languages: [{ name: t('safety.copies.name'), orgId: t('safety.copies.orgId'), snapshots: 2, perVersion: [{ reducer: t('safety.copies.perVersion.reducer'), snapshots: 2 }], chars: 4096 }]
    }
  }],
  ['fleet', {
    builds: [{ platform: t('fleet.builds.platform'), version: t('fleet.builds.version'), reducers: t('fleet.builds.reducers'), day: 1, week: 2, fortnight: 3 }],
    updates: [{ update: t('fleet.updates.update'), channel: t('fleet.updates.channel'), runtime: t('fleet.updates.runtime'), installs: 4, crashed: 1, firstSeen: AT }],
    floors: [{ platform: t('fleet.floors.platform'), minVersion: t('fleet.floors.minVersion'), nextMinVersion: t('fleet.floors.nextMinVersion'), nextMinAt: cut('fleet.floors.nextMinAt'), heldBy: t('fleet.floors.heldBy'), heldOs: t('fleet.floors.heldOs') }],
    versions: [{ reducer: t('fleet.versions.reducer'), protocol: t('fleet.versions.protocol'), installs: 2 }],
    web: [{ commit: cut('fleet.web.commit'), installs: 1 }],
    toMap: [{ day: t('fleet.toMap.day'), kind: t('fleet.toMap.kind'), count: 1, p50Ms: 100, p95Ms: 200, waited: 0, waitMaxMs: 300 }],
    firstDownloads: [{ day: t('fleet.firstDownloads.day'), what: 'fallback', reason: t('fleet.firstDownloads.reason'), count: 1, installs: 1 }],
    stuck: [{ install: t('fleet.stuck.install'), unsentMin: 90, stuckMin: 0, freeMb: 400, lostFiles: 1, lostRecordings: 1, at: AT }],
    quiet: {
      count: 1, markedCount: 1,
      accounts: [{ profile: t('fleet.quiet.profile'), quiet: 1, reporting: 1, devices: { [t('fleet.quiet.device')]: 1 }, lastSeen: AT }],
      marked: [{ profile: t('fleet.quiet.marked.profile'), quiet: 1, by: t('fleet.quiet.marked.by'), at: AT }]
    }
  }],
  ['pipeline', {
    repo: t('pipeline.repo'), activeDays: 14,
    lanes: [{ id: 'ios', title: t('pipeline.lane.title'), notes: [t('pipeline.lane.notes')], stages: [
      { title: t('pipeline.stage.title'), cards: [{ tone: t('pipeline.card.tone'), title: t('pipeline.card.title'), version: t('pipeline.card.version'), state: t('pipeline.card.state'), at: AT, updates: [
        { pr: 12, title: t('pipeline.update.title'), at: AT, phones: { on: 1, of: 2 }, waiting: t('pipeline.update.waiting'), copy: 13, needsPerson: true,
          also: [{ pr: 14, title: t('pipeline.update.also.title') }] },
        { copy: 15, title: t('pipeline.copy.title'), at: AT },
        { rollBack: true, at: AT },
        { id: cut('pipeline.update.id'), at: AT }
      ] }] },
      { title: t('pipeline.empty.title'), cards: [], unseen: t('pipeline.stage.unseen') }
    ] }]
  }],
  ['adoption', { activeDays: 14, rows: [{ channel: t('adoption.channel'), platform: t('adoption.platform'), runtime: t('adoption.runtime'),
    newest: { id: t('adoption.newest.id'), rollBackToEmbedded: true, at: AT }, installs: 4, onNewest: 1, older: 2, embedded: 1 }] }],
  ['releases', {
    migrations: { behind: 1, error: t('releases.migrations.error') },
    errorsByDay: [{ day: t('releases.errorsByDay.day'), errors: 2, crashes: 1, installs: 1 }],
    timeline: [{ at: AT, kind: t('releases.timeline.kind'), text: t('releases.timeline.text') }],
    notes: [t('releases.notes')]
  }],
  ['nearby', {
    installs: 2,
    screen: { rooms: 2, met: 1, done: 1, sessions: 2, batterySec: 900, batteryUsed: 2, plugged: 1, onBattery: 1 },
    open: { runs: 3, met: 1, done: 1, sessions: 1, openMin: 5, pauseMin: 1, scanMin: 1, syncMin: 1, events: 4, files: 1, viaDirect: 0 },
    deliver: { taken: 3, refused: 1, times: 2, installs: 1, sent: 4, farAhead: 0, keyRefused: 1 },
    orgs: [{ orgId: t('nearby.orgs.orgId'), name: t('nearby.orgs.name'), nearby: true, join: true, installs: 1, rooms: 2, runs: 1, met: 1, revoked: 1, lastAt: AT }],
    refusals: { [t('nearby.refusals.reason')]: 2, revoked: 1 },
    unfinished: { [t('nearby.unfinished.how')]: 1 }
  }],
  ['cron', { jobs: [{ jobname: t('cron.jobname'), schedule: t('cron.schedule'), active: false, lastRunAt: AT, lastStatus: t('cron.lastStatus'), runs24h: 2, failures24h: 1 }] }],
  ['dbdetail', {
    longestQueryS: 4, oldestXactS: 9,
    longestQuery: { role: t('dbdetail.query.role'), client: t('dbdetail.query.client'), kind: t('dbdetail.query.kind'), waitingOn: t('dbdetail.query.waitingOn') },
    oldestXact: { role: t('dbdetail.xact.role'), client: t('dbdetail.xact.client'), kind: 'client backend', state: t('dbdetail.xact.state') },
    background: [{ kind: t('dbdetail.background.kind'), n: 1, seconds: 3 }],
    tables: [{ name: t('dbdetail.tables.name'), bytes: 4096, rows: 3, deadRatio: 0.4 }],
    indexes: [{ name: t('dbdetail.indexes.name'), table: t('dbdetail.indexes.table'), bytes: 2048 }]
  }],
  ['push', { runs: { [t('push.runs.outcome')]: 2 }, pending: 1, oldestPendingAt: AT, inboxOnly: 0, tokens: 3, membersWithoutToken: 1, errors24h: [{ code: t('push.errors.code'), n: 1 }] }],
  ['worker', { routes: [{ route: t('worker.route'), requests: 5, s5xx: 1, s429: 1, lt100ms: 3, lt1s: 1, lt10s: 0, over10s: 1 }] }],
  ['integrations', {
    tokens: { total: 2, createdWeek: 1, byScope: [{ scope: t('integrations.scope'), n: 2 }] },
    deviceGrants: { pending: 1, createdWeek: 1, approvedWeek: 0 }, webhooks: { active: 1, disabled: [{ reason: t('integrations.webhooks.reason'), n: 1 }] },
    reviewLinks: { active: 1, createdWeek: 0 }, api: { agentApi: 1, mcp: 2 }, dispatch: { [t('integrations.dispatch.outcome')]: 3 }
  }],
  ['storage', {
    backups: { error: t('storage.backups.error') }, r2: { error: t('storage.r2.error') },
    reconcile: { at: AT, outcome: t('storage.reconcile.outcome'), n: { [t('storage.reconcile.key')]: 2 } },
    lostFiles: [{ day: t('storage.lostFiles.day'), installs: 1, files: 2 }]
  }],
  ['people', {
    accounts: { total: 3, suspended: 0, managed: 1, newByDay: [{ day: t('people.newByDay.day'), n: 1 }] },
    activeProfiles: { day: 1, week: 2 }, languages: { total: 4 },
    orgs: { total: 1, top: [{ orgId: t('people.orgs.orgId'), name: t('people.orgs.name'), members: 2, languages: 1, events: 9, pendingRequests: 0, lastProjectedAt: AT }] },
    joining: { pendingRequests: 1, oldestRequestAt: AT, invitesByDay: [{ day: `'"><x-people.newByDay.day>`, issued: 1, redeemed: 1 }] },
    eventsByDay: [{ day: `'"><x-people.newByDay.day>`, events: 4 }]
  }],
  ['support', {
    feedbackOpen: { open: 1, oldestAt: AT }, reports: { open: 1, oldestAt: AT, staffOnly: 0, resolvedWeek: 1 }, suspended: { total: 0 },
    verifications: [{ id: t('support.ver.id'), orgName: t('support.ver.orgName'), orgId: t('support.ver.orgId'), domain: t('support.ver.domain'), emailDomain: t('support.ver.emailDomain'), createdAt: AT, status: 'waiting', decidedAt: AT }],
    languageRequests: [{ id: t('support.lang.id'), name: t('support.lang.name'), languoidCode: t('support.lang.code'), otherNames: [t('support.lang.otherNames')], place: t('support.lang.place'),
      country: t('support.lang.country'), links: 1, createdAt: AT, status: 'waiting', foundCode: t('support.lang.foundCode'), decidedAt: AT }],
    contentRequests: [{ id: t('support.content.id'), orgId: 'o', orgName: t('support.content.orgName'), what: t('support.content.what'), files: 3, bytes: 2048, status: 'making', dueOn: '2027-01-07', sentAt: AT, endedAt: null,
      hasRules: false, filesGone: false, messages: [{ fromTeam: false, body: t('support.content.body'), step: null, dueOn: null, answers: [t('support.content.answer')], at: AT }] }],
    assistant: { limit: 5, again: AT, faults: {}, orgs: [{ orgId: t('support.assistant.orgId'), orgName: t('support.assistant.orgName'), used: 4.5, limit: 5, month: 9, answers: 3, own: true }] },
    deletions: [{ week: t('support.deletions.week'), n: 1 }],
    actions: [{ at: AT, profileId: t('support.actions.profileId'), action: t('support.actions.action'), target: cut('support.actions.target'), result: t('support.actions.result'), detail: t('support.actions.detail') }]
  }],
  ['security', { globalViewers: { active: 1, signedInAal2: 1, revoked: 0 }, limits: { deviceRefused: 1, linksRefused: 0, v2SignInFailures24h: 2, installsAtDiagCap: 0 } }],
  ['expiry', { items: [{ what: t('expiry.what'), note: t('expiry.note'), source: t('expiry.source'), expires: cut('expiry.expires') }], notes: [t('expiry.notes')] }],
  ['capacity', {
    now: { dbBytes: 4096, eventsBytes: 2048, eventsRows: 9 }, limitBytes: 8192, limitFrom: 'setting', dbGrowthPerDay: 10, weeksLeft: 4, history: [{ at: AT }], r2: { bytes: 100, growthPerDay: 1 },
    usage: { since: AT, workersRequests: 2, doRequests: 1, r2ClassA: 1, r2ClassB: 1, allowance: { workersRequests: 1, doRequests: 1, r2ClassA: 1, r2ClassB: 1 }, price: { workersRequests: 0.3 } }
  }],
  ['capacity', { now: null, limitBytes: 8192, dbGrowthPerDay: null, weeksLeft: null, history: [], r2: null, usage: { error: t('capacity.usage.error') } }],
  ['tutorials', {
    channels: [
      { language: t('tutorials.channels.language'), channelId: t('tutorials.channels.channelId'), title: t('tutorials.channels.title'), connectedAt: AT, section: t('tutorials.channels.section'), branded: true, brandFailed: t('tutorials.channels.brandFailed'), videos: 2, held: 1 },
      { language: 'fr', channelId: 'UCx', title: null, connectedAt: null, branded: false, brandFailed: t('tutorials.channels.brandFailed.off'), videos: 0, held: 0 }
    ],
    waiting: [
      { tutorial: t('tutorials.waiting.tutorial'), language: t('tutorials.waiting.language'), sha256: t('tutorials.waiting.sha256'), title: t('tutorials.waiting.title'), playlist: t('tutorials.waiting.playlist'), replaces: t('tutorials.waiting.replaces'), seconds: 75, madeAt: AT, chosenAt: null },
      { tutorial: 'record', language: 'en', sha256: 'abc', title: 'Record', playlist: 'Start', seconds: 60, madeAt: AT, chosenAt: AT, failed: t('tutorials.waiting.failed'), failedAt: AT }
    ]
  }],
  ['videofeedback', {
    open: 1, waiting: 1, unfiled: 0,
    last: { at: AT, looked: 3, suggested: 1, runUrl: t('videofeedback.last.runUrl'), sha: t('videofeedback.last.sha') },
    videos: [{ tutorial: 'record', title: t('videofeedback.videos.title') }],
    inputs: [
      { at: AT, kind: 'comment', language: t('videofeedback.comment.language'), tutorial: 'record', english: t('videofeedback.comment.english'), text: t('videofeedback.comment.text'),
        reply: t('videofeedback.comment.reply'), replyEnglish: t('videofeedback.comment.replyEnglish'), lookedAt: AT, outcome: t('videofeedback.comment.outcome'), youtubeId: t('videofeedback.comment.youtubeId'), ref: t('videofeedback.comment.ref') },
      { at: AT, kind: 'code', tutorial: t('videofeedback.code.tutorial'), text: t('videofeedback.code.text'), pr: 42, lookedAt: null },
      { at: AT, kind: 'note', text: t('videofeedback.note.text'), lookedAt: null }
    ]
  }],
  ['nightly', { runs: [
    { title: t('nightly.title'), run: { url: t('nightly.run.url'), at: AT, sha: t('nightly.run.sha') }, suites: [
      { suite: t('nightly.suite'), broke: t('nightly.broke'), detail: t('nightly.detail'), issues: [{ id: t('nightly.issue.id'), url: cut('nightly.issue.url') }] },
      { suite: 'web', ran: 3, passed: 2, failed: 1, issues: [{ id: t('nightly.issue.linear.id'), url: 'https://linear.app/t/issue/LAN-1' }] }
    ] },
    { title: t('nightly.none.title'), run: null }
  ] }],
  ['agentruns', [
    { run: 7, group: t('agentruns.group'), at: AT, situation: t('agentruns.situation'), findings: [{ title: t('agentruns.finding.title'), issue: 'LAN-1' }, { title: t('agentruns.finding.unfiled'), issue: cut('agentruns.finding.issue') }],
      sessions: [{ n: 1, who: t('agentruns.who'), goal: t('agentruns.goal'), ended: t('agentruns.ended'), steps: 3, minutes: 2, did: t('agentruns.did'), features: [t('agentruns.feature')], finding: 1, picture: t('agentruns.picture'), look: cut('agentruns.look') }] },
    { run: 6, group: 'full-team', at: '2026-11-01T10:00:00Z', situation: null, findings: [], sessions: [{ n: 1, who: t('agentruns.old.who'), goal: 'g', ended: 'done', features: [], finding: null }] }
  ]],
  ['claudeplan', { run: { url: t('claudeplan.run.url'), at: AT } }],
  ['contactemails', {
    total: 1, week: 1,
    mailboxes: [{ mailbox: t('contactemails.mailbox'), readAt: AT, failedAt: '2026-12-01T11:00:00Z', failure: t('contactemails.failure') }],
    emails: [{ id: 1, mailbox: 'contact@langquest.org', receivedAt: AT, sentAt: AT, senderName: t('contactemails.senderName'),
      senderEmail: t('contactemails.senderEmail'), replyEmail: t('contactemails.replyEmail'),
      recipients: [{ name: t('contactemails.recipients.name'), address: t('contactemails.recipients.address') }],
      subject: t('contactemails.subject'), body: t('contactemails.body'), cut: true,
      files: [{ name: t('contactemails.files.name'), type: t('contactemails.files.type'), bytes: 2048 }],
      mark: 'in_progress', markedAt: AT, verdict: 'filed', issue: 'LAN-12', issueUrl: 'https://linear.app/x/issue/LAN-12',
      title: t('contactemails.title'), state: t('contactemails.state'), closedAt: null, fixedBy: null },
    { id: 2, mailbox: 'contact@langquest.org', receivedAt: AT, sentAt: null, senderName: null, senderEmail: null, replyEmail: null, recipients: [],
      subject: '', body: '', cut: false, files: [], mark: null, markedAt: null, verdict: 'noise', note: t('contactemails.noiseNote'), issue: null }]
  }],
  ['forwarding', {
    to: [{ email: t('forwarding.to.email'), addedAt: AT, kinds: ['feedback', 'urgent'] }, { email: 'none@example.org', addedAt: AT, kinds: [] }], sent: 3,
    failed: [{ kind: 'feedback', at: AT, error: t('forwarding.failed.error'), tries: 3, partly: false }, { kind: 'email', at: AT, error: null, tries: 1, partly: true }]
  }],
  ['helprecordings', [
    { run: 7, startedAt: AT, savedAt: AT, finishedAt: AT, usd: 1.5, problem: t('helprecordings.problem'),
      languages: [{ language: 'fr', name: t('helprecordings.language.name'), lines: 9, missing: 3, made: 2, failed: 1, bytes: 9, examples: [['0123456789abcdef', t('helprecordings.words')]] }, { language: t('helprecordings.language.noname'), lines: 9, missing: 0, made: 0, failed: 0, bytes: 0 }] },
    { run: 6, startedAt: AT, savedAt: AT, finishedAt: null, usd: 0, problem: t('helprecordings.earlier.problem'), languages: [] }
  ]],
  ['timings', {
    jobs: { total: 4, waiting: 1, running: 1, finished: 1, failed: 2 }, bibles: 3, languages: 2, languagesDone: 1,
    chapters: { passed: 10, failed: 1 }, remaining: 40, perHour: 2, lastHour: 0, lastSavedAt: AT,
    days: [{ day: t('timings.days.day'), n: 5 }], before: 3, hours: [{ at: AT, n: 4 }, { at: cut('timings.hours.at'), n: 2 }], reviews: { good: 1, close: 1, off: 1 },
    failedJobs: [
      { bibleId: 'ENGESV', bibleName: t('timings.failedJobs.bibleName'), language: t('timings.failedJobs.language'), fileset: t('timings.failedJobs.fileset'), books: 2, error: t('timings.failedJobs.error'), at: AT },
      { bibleId: t('timings.failedJobs.bibleId.noname'), bibleName: null, language: 'eng', fileset: 'ENGESVN1DA', books: 1, error: 'timeout', at: null }
    ]
  }]
];

describe('every part of the dashboard draws what came from outside as text (LAN-503)', () => {
  const all = cases();
  // The week's use of the Claude plan, as pageOverview.ts planOf reads it.
  draw.plan({ used: 0.5, gone: 0.4, resetsAt: AT, readAt: AT, said: t('claudeplan.said'), runsOut: AT });

  it('has the data of each part that draws it itself', () => {
    const parts = Object.keys(draw.RENDER).filter((p) => !HANDED_ON.includes(p)).sort();
    expect([...new Set(all.map(([p]) => p))].sort()).toEqual(parts);
  });

  it.each(all.map(([part, data, now], i) => [`${part} #${i}`, part, data, now] as const))('%s: no tag reaches the page', (_, part, data, now) => {
    const out = draw.RENDER[part]!(data, now);
    // A field drawn as code, in the page or in an attribute: its tag is there whole.
    expect(out.match(/<x-[^>]*>/g) ?? []).toEqual([]);
  });

  it('shows each field as its text, so the test above saw it', () => {
    const out = all.map(([part, data, now]) => draw.RENDER[part]!(data, now)).join('');
    const missing = [...drawn].filter((f) => !out.includes(`&lt;x-${f}&gt;`));
    expect(missing).toEqual([]);
  });
});

// An admin follows a fix from its merge to the phones on the store builds' cards (LAN-564). Each over-the-air update
// says "pull request", as the rest of the dashboard does, and an update with no pull request is named by its time:
// "PR 12", "copy PR 13" and "Update 0123abcd" told the admin nothing, and nothing said whether phones had the fix.
describe('the store builds name pull requests and updates in plain words (LAN-564)', () => {
  const at = new Date(Date.now() - 3 * 3600_000).toISOString();
  const lane = (updates: unknown[]) => ({
    repo: 'genesis-ai-dev/langquest-next', activeDays: 14,
    lanes: [{ id: 'android', title: 'Android', notes: [], stages: [{ title: 'On Google Play', cards: [{ tone: 'live', title: 'build 48', version: null, state: 'live', at, updates }] }] }]
  });
  const text = (updates: unknown[]) => draw.RENDER.pipeline!(lane(updates)).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

  it('says a copy that waits is not on phones yet, and names each pull request in full', () => {
    const out = text([
      { pr: 359, title: 'Fix', copy: 360, also: [], more: 0, at, waiting: 'merges itself when its tests pass', phones: null },
      { pr: 340, title: 'Keep takes', copy: 341, also: [], more: 0, at, phones: null },
      { pr: null, title: 'Catch up', copy: 350, also: [], more: 0, at, phones: null },
      { pr: 260, title: 'One', copy: 351, also: [{ pr: 262, title: null }, { pr: 263, title: null }, { pr: 264, title: null }], more: 2, at, phones: null }
    ]);
    expect(out).toContain('Pull request 359 · Fix');
    expect(out).toContain('Not on phones yet: copy pull request 360 merges itself when its tests pass');
    expect(out).toContain('Pull request 340 · Keep takes');
    expect(out).toContain('copied by pull request 341');
    expect(out).toContain('Copy pull request 350 · Catch up');
    // EAS kept only the start of the copy's message: 2 more than it names.
    expect(out).toContain('2 more pull requests in copy pull request 351');
    expect(out).not.toMatch(/\bPRs?\b/);
    expect(text([{ pr: 270, title: 'Two', copy: 352, also: [], more: 1, at, phones: null }])).toContain('1 more pull request in copy pull request 352');
  });

  it('names an update with no pull request by its time, not by its id', () => {
    const out = text([{ id: 'a1b2c3d4e5f60718', pr: null, title: null, copy: null, also: [], more: 0, at, rollBack: false, phones: null }]);
    const sent = new Date(at).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    expect(out).toContain('Update of ' + sent);
    expect(out).not.toContain('a1b2c3d4');
  });
});

// Caleb (2026-12-21) asked for a line of all chapters the verse timings run timed since it began. The line adds the
// chapters of each hour to those saved before the first hour, stays flat in the hours with none, and ends now.
describe('the Verse timings page draws all chapters timed over time', () => {
  const HR = 3600_000;
  const hour = Math.floor(Date.now() / HR) * HR;
  const at = (hoursAgo: number) => new Date(hour - hoursAgo * HR).toISOString();
  const data = (hours: unknown[]) => ({
    jobs: { total: 1, waiting: 0, running: 1, finished: 0, failed: 0 }, bibles: 1, languages: 1, languagesDone: 0,
    chapters: { passed: 1000, failed: 0 }, remaining: 10, perHour: 1, lastHour: 0, lastSavedAt: at(0),
    days: [], reviews: { good: 0, close: 0, off: 0 }, failedJobs: [], before: 500, hours
  });

  it('ends at all chapters, and a stop of two days keeps the line flat', () => {
    const out = draw.RENDER.timings!(data([{ at: at(72), n: 300 }, { at: at(71), n: 100 }, { at: at(2), n: 100 }]));
    expect(out).toContain('All chapters timed since the run started');
    expect(out).toContain('1,000 now');
    const line = out.match(/<polyline class="ln" points="([^"]+)"/)![1]!.split(' ').map((p) => p.split(',').map(Number));
    // One point at the start and one at the end of each hour from the first to the one now.
    expect(line).toHaveLength(74);
    const ys = line.map(([, y]) => y);
    expect(new Set(ys.slice(2, 71)).size).toBe(1);
    expect(ys[0]).toBeGreaterThan(ys[1]!);
    expect(ys[71]).toBeLessThan(ys[70]!);
    expect(ys[73]).toBe(ys[71]);
    expect(out.replace(/<[^>]+>/g, ' ')).toMatch(/1,000 in all at its end/);
  });

  it('draws no line before the first chapter with a save time', () => {
    expect(draw.RENDER.timings!(data([]))).not.toContain('tmline');
    const { hours: _, before: __, ...old } = data([]);
    expect(draw.RENDER.timings!(old)).not.toContain('tmline');
  });
});
