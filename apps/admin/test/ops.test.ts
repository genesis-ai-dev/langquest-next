import { describe, expect, it, vi } from 'vitest';
import { forgetSignIns } from '../src/auth';
import type { Query } from '../src/db';
import { handle } from '../src/index';
import { containerAlerts, containerSection } from '../src/sources/container';
import { lookup } from '../src/sources/diag';
import { expiryAlerts, expirySection, keptByHand } from '../src/sources/expiry';
import {
  FLEET_SQL, currentFixes, withCards, dbDetailAlerts, feedbackAlerts, feedbackOf, fleetAlerts, NEARBY_FIND_FAILING_INSTALLS, nearbyAlerts, opsSections, routeRows, safetyAlerts, supportAlerts, tutorialAlerts,
  tutorialsOf, userIssueAlerts, userIssuesOf, userIssuesSection, wordsOfIssue, workerAlerts, type DbDetail, type Feedback, type Fleet, type LagRow, type Nearby, type Pipeline, type QuietAccounts, type Safety,
  type Support, type Tutorials, type UserIssues, type VersionFloor
} from '../src/sources/ops';
import { KINDS, watchKeyOf, watchLines } from '../src/alertKinds';
import { CHANNELS } from '../../../server/youtube';
import { isMerge, migrationsBehind, releaseAlerts, type Releases } from '../src/sources/releases';
import { ALLOWANCE, PRICE_USD, capacityAlerts, capacitySection, extraUsd, growthPerDay, latestBackup, r2ByClass, storageAlerts, type Capacity, type Storage } from '../src/sources/storage';

/** The sections the ops dashboard plan added (docs/ops-dashboard-plan.md 5): what each calls a problem. */

const NOW = Date.parse('2026-10-22T12:00:00Z');
const hoursAgo = (h: number) => new Date(NOW - h * 3_600_000).toISOString();

const quiet = (over: Partial<QuietAccounts> = {}): QuietAccounts => ({ count: 0, markedCount: 0, accounts: [], marked: [], ...over });

const fleet = (over: Partial<Fleet> = {}): Fleet => ({
  updates: [], versions: [], web: [], builds: [], toMap: [], firstDownloads: [], stuck: [], quiet: quiet(), ...over
});

describe('builds and stuck phones', () => {
  it('asks for a rollback when the newest update crashes more than the one before', () => {
    const alerts = fleetAlerts(fleet({ updates: [
      { update: 'new', runtime: '1', channel: 'production', installs: 100, crashed: 5, firstSeen: hoursAgo(10), lastSeen: hoursAgo(1) },
      { update: 'old', runtime: '1', channel: 'production', installs: 100, crashed: 0, firstSeen: hoursAgo(100), lastSeen: hoursAgo(1) }
    ] }));
    expect(alerts).toEqual([expect.objectContaining({ level: 'urgent', text: expect.stringContaining('rolling it back') })]);
  });

  it('stays quiet for a crash on a few installs, and ignores web commits', () => {
    expect(fleetAlerts(fleet({ updates: [{ update: 'new', runtime: '1', channel: 'production', installs: 10, crashed: 3, firstSeen: hoursAgo(1), lastSeen: hoursAgo(1) }] }))).toEqual([]);
    expect(fleetAlerts(fleet({ updates: [{ update: 'abc', runtime: 'abc', channel: 'web', installs: 100, crashed: 50, firstSeen: hoursAgo(1), lastSeen: hoursAgo(1) }] }))).toEqual([]);
  });

  it('says a language\'s first download was slow from its download time, with counts, never from the wait for a connection', () => {
    // 18 November 2026: one phone opened a language with no connection for 21 minutes; the download took 0.2 s.
    const waited = fleet({ toMap: [{ day: '2026-11-18', kind: 'open', count: 6, p50Ms: 900, p95Ms: 5200, slow: 0, waited: 1, waitMaxMs: 1_281_078 }] });
    expect(fleetAlerts(waited)).toEqual([]);
    const slow = fleet({ toMap: [
      { day: '2026-11-17', kind: 'open', count: 9, p50Ms: 900, p95Ms: 1_200_000, slow: 3, waited: 0, waitMaxMs: null },
      { day: '2026-11-18', kind: 'fill', count: 2, p50Ms: 4000, p95Ms: 4000, slow: 0, waited: null, waitMaxMs: null },
      { day: '2026-11-18', kind: 'open', count: 8, p50Ms: 900, p95Ms: 1_080_000, slow: 2, waited: 1, waitMaxMs: 60_000 }
    ] });
    expect(fleetAlerts(slow)).toEqual([{ level: 'watch', key: 'first-download-slow', text: '2 of 8 first downloads of a language took over 15 minutes on 2026-11-18, without the time a phone waited with no connection.' }]);
    // Under 5 first downloads a day says too little, and a database before the migration still gives a count.
    expect(fleetAlerts(fleet({ toMap: [{ day: '2026-11-18', kind: 'open', count: 4, p50Ms: 900, p95Ms: 1_080_000, slow: 1 }] }))).toEqual([]);
    expect(fleetAlerts(fleet({ toMap: [{ day: '2026-11-18', kind: 'open', count: 5, p50Ms: 900, p95Ms: 1_080_000 }] }))[0]!.text).toContain('1 of 5 first downloads');
  });

  it('names installs on an older reducer and lost recordings', () => {
    const alerts = fleetAlerts(fleet({
      versions: [{ reducer: '18', protocol: '1', installs: 4 }, { reducer: '19', protocol: '1', installs: 40 }],
      stuck: [{ install: 'i', unsentMin: null, stuckMin: null, freeMb: 900, lostFiles: 1, lostRecordings: 1, at: hoursAgo(1) }]
    }), 19);
    expect(alerts.map((a) => a.level).sort()).toEqual(['urgent', 'watch']);
    expect(alerts.find((a) => a.level === 'watch')!.text).toContain('4 installs');
  });

  it('says where the lowest version that may sync waits for a person, and counts phones it leaves behind within a week', () => {
    const floor = (over: Partial<VersionFloor> = {}): VersionFloor => ({
      platform: 'ios', minVersion: '2026.1101.900', nextMinVersion: null, nextMinAt: null, heldBy: null, heldOs: null, floorOs: '16.4', ...over
    });
    const builds: Fleet['builds'] = [
      { platform: 'ios', version: '2026.1022.1830 (40)', reducers: '20', day: 1, week: 3, fortnight: 3 },
      { platform: 'ios', version: '2026.1120.900 (52)', reducers: '22', day: 9, week: 30, fortnight: 30 },
      { platform: 'android', version: '2026.1022.1830 (40)', reducers: '20', day: 1, week: 5, fortnight: 5 }
    ];
    const keys = (f: Fleet) => fleetAlerts(f, 99, NOW).map((a) => `${a.key}:${a.subject}`);
    // Held at a build that needs iOS 17: named, with what a person does.
    const held = fleetAlerts(fleet({ floors: [floor({ heldBy: '2026.1201.900', heldOs: '17.0' })] }), 99, NOW);
    expect(held).toEqual([expect.objectContaining({ key: 'version-floor-held', subject: 'ios', text: expect.stringContaining('build 2026.1201.900 needs iOS 17.0, and the builds below it 16.4') })]);
    expect(held[0]!.text).toContain('server_config.min_version_ios');
    // The next floor in 3 days: the 3 iPhones below it this week, not the 30 on it, nor Android's.
    const soon = fleetAlerts(fleet({ builds, floors: [floor({ nextMinVersion: '2026.1120.900', nextMinAt: hoursAgo(-72) })] }), 99, NOW);
    expect(soon).toEqual([expect.objectContaining({ key: 'version-floor-soon', subject: 'ios', text: expect.stringMatching(/^3 installs .* below 2026\.1120\.900, .* on 2026-10-25/) })]);
    // Over a week away, nothing below it, or a database without the floors: no line.
    expect(keys(fleet({ builds, floors: [floor({ nextMinVersion: '2026.1120.900', nextMinAt: hoursAgo(-8 * 24) })] }))).toEqual([]);
    expect(keys(fleet({ builds, floors: [floor({ nextMinVersion: '2026.1001.900', nextMinAt: hoursAgo(-72) })] }))).toEqual([]);
    expect(keys(fleet({ builds, floors: null }))).toEqual([]);
  });

  it('warns about quiet installs only from 5 on accounts nobody marked not an issue', () => {
    const text = (f: Fleet) => fleetAlerts(f).map((a) => a.text);
    expect(text(fleet({ quiet: quiet({ count: 5 }) }))).toEqual(['5 installs sent no diagnostics for 3 days while their work still arrives: diagnostics off, or delivery broken (Silent phones).']);
    expect(text(fleet({ quiet: quiet({ count: 4, markedCount: 40 }) }))).toEqual([]);
    expect(text(fleet({ quiet: null }))).toEqual([]);
  });
});

describe('sync and data safety', () => {
  const safety = (over: Partial<Safety> = {}): Safety => ({ rejected: [], arrivals: [], canary: [], pipeline: null, copies: null, ...over });
  const day = { day: '2026-10-22', rejected: 0, installs: 0, notMember: 0, notAllowed: 0, notListed: 0, invalid: 0, clockAhead: 0, other: 0 };

  it('calls work refused as invalid urgent, since it may never arrive', () => {
    expect(safetyAlerts(safety({ rejected: [{ ...day, rejected: 2, installs: 1, invalid: 2 }] }))[0]).toMatchObject({ level: 'urgent' });
  });

  it('watches refusals on several installs, naming the reasons', () => {
    const [a] = safetyAlerts(safety({ rejected: [{ ...day, rejected: 9, installs: 3, notMember: 7, clockAhead: 2 }] }));
    expect(a).toMatchObject({ level: 'watch' });
    expect(a!.text).toContain('not a member 7');
    expect(a!.text).toContain('clock ahead 2');
  });

  it('calls the newest canary run finding a mismatch urgent, and an old one nothing', () => {
    const bad = { at: hoursAgo(5), outcome: 'error', languages: 3, mismatched: 1, errorClass: 'mismatch', org: 'o', stream: 's' };
    const good = { ...bad, mismatched: 0, errorClass: null, outcome: 'ok', at: hoursAgo(1) };
    expect(safetyAlerts(safety({ canary: [bad] }))[0]).toMatchObject({ level: 'urgent', text: expect.stringContaining('s in o') });
    expect(safetyAlerts(safety({ canary: [good, bad] }))).toEqual([]);
  });

  it('watches events stamped ahead of the clock and long upload delays', () => {
    const alerts = safetyAlerts(safety({ arrivals: [{ day: '2026-10-22', sampled: 500, newEvents: 900, p50Ms: 1000, p95Ms: 30 * 3_600_000, maxMs: 1, futureStamped: 3, futureInstalls: 1 }] }));
    expect(alerts).toHaveLength(2);
  });

  // What diag.ops_pipeline answers: Bhujel on 2026-11-18, 988 events from one v2 import between two passes.
  const lag = (over: Partial<LagRow> = {}): LagRow => ({
    orgId: 'o', languageId: 'l', name: 'Bhujel', head: 174220, projectedSeq: 173232, behind: 988,
    projectedAt: '2026-11-18T04:45:58Z', waitingSince: '2026-11-18T04:51:10Z', passesSince: 0, ...over
  });
  const pipeline = (rows: LagRow[]): Pipeline => ({ lagging: rows.length, lag: rows, snapshots: { overdue: 0, oldReducer: 0, noCut: 0, worst: [] }, largest: [] });

  it('says nothing of a language that waits for its first projection pass, however many events it has', () => {
    expect(safetyAlerts(safety({ pipeline: pipeline([lag()]) }))).toEqual([]);
    // One pass since can be a pass that a deploy stopped before it reached the language.
    expect(safetyAlerts(safety({ pipeline: pipeline([lag({ passesSince: 1 })]) }))).toEqual([]);
    // A database before the migration does not count passes: no line, rather than a guess.
    const { waitingSince: _w, passesSince: _p, ...before } = lag();
    expect(safetyAlerts(safety({ pipeline: pipeline([before]) }))).toEqual([]);
  });

  it('names the languages that two or more projection passes left behind, however few their events', () => {
    const alerts = safetyAlerts(safety({ pipeline: pipeline([lag({ name: 'Koro', passesSince: 7, behind: 3 }), lag({ passesSince: 2 }), lag()]) }));
    expect(alerts).toEqual([{ level: 'watch', key: 'projection-lag', text: '2 languages still wait after 2 or more projection passes (longest: Koro, 7 passes, 3 events behind).' }]);
    expect(safetyAlerts(safety({ pipeline: pipeline([lag({ name: null, languageId: 'l-9', passesSince: 2, behind: 1 })]) }))[0]!.text)
      .toBe('1 language still waits after 2 or more projection passes (longest: l-9, 2 passes, 1 event behind).');
  });
});

describe('the app Worker and support', () => {
  it('turns the tally\'s flat keys into one row per route that saw requests', () => {
    const rows = routeRows({ reports_2xx: 90, reports_5xx: 10, reports_lt100ms: 80, reports_over10s: 20, device_4xx: 30, device_429: 30, blobs_get_2xx: 0 });
    expect(rows.map((r) => r.route)).toEqual(['reports', 'device']);
    expect(rows[0]).toMatchObject({ requests: 100, s5xx: 10, over10s: 20 });
    expect(rows[1]).toMatchObject({ s429: 30 });
    expect(workerAlerts(rows).map((a) => a.level).sort()).toEqual(['problem', 'watch']);
    // The dashboard's own requests wait on the providers it asks; they are no sign the app is slow.
    expect(workerAlerts(routeRows({ ops_2xx: 100, ops_lt1s: 50, ops_lt10s: 50 }))).toEqual([]);
    // A partner paging through every language waits seconds a page by design (2026-11-17); a page that fails still warns.
    expect(workerAlerts(routeRows({ agent_list_2xx: 100, agent_list_lt1s: 40, agent_list_lt10s: 50, agent_list_over10s: 10 }))).toEqual([]);
    expect(workerAlerts(routeRows({ agent_list_2xx: 90, agent_list_5xx: 10 })).map((a) => a.level)).toEqual(['problem']);
    // The team's workflows wait for this dashboard's whole answer (LAN-328); a door that fails still warns.
    expect(workerAlerts(routeRows({ jobs_2xx: 100, jobs_lt1s: 40, jobs_lt10s: 50, jobs_over10s: 10 }))).toEqual([]);
    expect(workerAlerts(routeRows({ jobs_2xx: 90, jobs_5xx: 10 })).map((a) => a.level)).toEqual(['problem']);
    // The agent team's read gate waits on the provider it asks (LAN-327); its failures still warn, under its own name.
    expect(workerAlerts(routeRows({ reads_2xx: 100, reads_lt1s: 40, reads_lt10s: 50, reads_over10s: 10 }))).toEqual([]);
    expect(workerAlerts(routeRows({ reads_2xx: 90, reads_5xx: 10 })).map((a) => a.watchKey)).toEqual(['worker:reads:5xx']);
    // Bible Brain's wait is counted as its own route and still warns under its own name, not as people's pages (LAN-328).
    expect(workerAlerts(routeRows({ bible_2xx: 100, bible_lt1s: 80, bible_lt10s: 20, other_2xx: 100, other_lt100ms: 60, other_lt1s: 40 })).map((a) => a.subject)).toEqual(['bible']);
    // A Bible request that waited on Bible Brain, an outside service, is no sign our server is slow (LAN-382);
    // one that fails still warns, under its own name.
    expect(workerAlerts(routeRows({ bible_brain_2xx: 100, bible_brain_lt1s: 40, bible_brain_lt10s: 60, bible_2xx: 100, bible_lt100ms: 30, bible_lt1s: 70 }))).toEqual([]);
    expect(workerAlerts(routeRows({ bible_brain_2xx: 90, bible_brain_5xx: 10 })).map((a) => [a.level, a.subject])).toEqual([['problem', 'bible_brain']]);
    // The API's quick calls still warn when slow.
    expect(workerAlerts(routeRows({ agent_api_2xx: 100, agent_api_lt1s: 90, agent_api_lt10s: 10 })).map((a) => a.level)).toEqual(['watch']);
  });

  it('warns before a content report passes the 24 hours the Terms promise', () => {
    const s: Support = { reports: { open: 1, oldestAt: hoursAgo(21), staffOnly: 0, resolvedWeek: 0 }, suspended: { total: 0, week: 0 }, deletions: [], feedbackOpen: { open: 0, oldestAt: null }, actions: [], verifications: null };
    expect(supportAlerts(s, NOW)[0]).toMatchObject({ level: 'problem' });
    expect(supportAlerts({ ...s, reports: { ...s.reports, oldestAt: hoursAgo(2) } }, NOW)).toEqual([]);
    expect(supportAlerts({ ...s, reports: { ...s.reports, oldestAt: hoursAgo(2), staffOnly: 1 } }, NOW)[0]).toMatchObject({ level: 'watch' });
  });

  it('says when organizations wait for a blue check (decisions.md 173), and not for decided ones', () => {
    const s = { reports: { open: 0, oldestAt: null, staffOnly: 0, resolvedWeek: 0 }, suspended: { total: 0, week: 0 }, deletions: [], feedbackOpen: { open: 0, oldestAt: null }, actions: [] };
    const row = (status: 'waiting' | 'granted' | 'declined') => ({ id: 'r', orgId: 'o', orgName: 'Org', domain: 'org.example', emailDomain: 'org.example', status, createdAt: hoursAgo(3), confirmedAt: hoursAgo(3), decidedAt: null, verified: false });
    expect(supportAlerts({ ...s, verifications: [row('waiting'), row('waiting'), row('granted')] }, NOW)).toEqual([{ level: 'watch', key: 'blue-check-waiting', count: 2, text: '2 organizations waiting for a blue check (Support, Blue check requests).' }]);
    const asked = (over: object) => ({ id: 'r', orgId: 'o', orgName: 'Hope', what: 'x', files: 1, bytes: 1, status: 'sent' as const, dueOn: '2999-01-01', sentAt: '', endedAt: null, hasRules: false, filesGone: false, messages: [], ...over });
    const talk = (fromTeam: boolean) => [{ fromTeam, body: 'x', step: null, dueOn: null, answers: [], at: '' }];
    expect(supportAlerts({ ...s, verifications: [], contentRequests: [asked({}), asked({ status: 'making', messages: talk(false) }), asked({ status: 'making', messages: talk(true) }), asked({ endedAt: 'x' })] }, NOW))
      .toEqual([{ level: 'watch', key: 'content-request-waiting', count: 2, text: '2 organizations waiting for our answer about their content (Support, Content requests).' }]);
    expect(supportAlerts({ ...s, verifications: [], contentRequests: [asked({ dueOn: '2020-01-01' }), asked({ status: 'ready', dueOn: '2020-01-01' })] }, NOW).map((a) => a.key)).toEqual(['content-request-late']);
    expect(supportAlerts({ ...s, verifications: [row('declined')] }, NOW)).toEqual([]);
    const use = (used: number, faults = {}) => ({ limit: 5, again: '', faults, orgs: [{ orgId: 'o', orgName: 'Hope', used, limit: 5, month: used, answers: 1, own: false }] });
    expect(supportAlerts({ ...s, verifications: [], assistant: use(3.9, { timeout: 2 }) }, NOW)).toEqual([]);
    expect(supportAlerts({ ...s, verifications: [], assistant: use(4) }, NOW)).toEqual([{ level: 'watch', key: 'assistant-limit', text: "1 organization near or at the assistant's limit for today (Support, Assistant use today)." }]);
    expect(supportAlerts({ ...s, verifications: [], assistant: use(0, { 402: 1 }) }, NOW).map((a) => [a.level, a.key])).toEqual([['problem', 'assistant-key']]);
    expect(supportAlerts({ ...s, verifications: null }, NOW)).toEqual([]);
  });
});

describe('expiry dates', () => {
  it('warns at 30 days, calls 7 or fewer a problem, and past it urgent', () => {
    const items = [
      { what: 'a', expires: new Date(NOW + 20 * 86_400_000).toISOString(), source: 'x' },
      { what: 'b', expires: new Date(NOW + 3 * 86_400_000).toISOString(), source: 'x' },
      { what: 'c', expires: new Date(NOW - 86_400_000).toISOString(), source: 'x' },
      { what: 'd', expires: new Date(NOW + 90 * 86_400_000).toISOString(), source: 'x' },
      { what: 'e', expires: null, source: 'x' }
    ];
    expect(expiryAlerts({ items, notes: [] }, NOW).map((a) => [a.level, a.text[0]])).toEqual([['watch', 'a'], ['problem', 'b'], ['urgent', 'c']]);
  });

  it('reads a Cloudflare token\'s end date whether a user or an account owns it', async () => {
    const fetcher = (async (url: RequestInfo | URL) => String(url).includes('/user/tokens/verify')
      ? new Response('{}', { status: 401 })
      : Response.json({ result: { expires_on: '2027-01-01T00:00:00Z' } })) as typeof fetch;
    const s = await expirySection({ ADMIN_CLOUDFLARE_TOKEN: 't', CLOUDFLARE_ACCOUNT_ID: 'acc', GITHUB_REPO: 'o/r' }, fetcher, NOW);
    expect(s.data!.items.find((i) => i.what === 'ADMIN_CLOUDFLARE_TOKEN')).toMatchObject({ expires: '2027-01-01T00:00:00Z', note: expect.stringContaining('account token') });
    expect(s.data!.notes).toEqual([]);
  });

  it('keeps the hand-kept rows it can read, a missing date as no date', () => {
    expect(keptByHand([{ what: 'x', expires: '2027-01-01' }, { what: 'y', expires: null, note: 'n' }, { expires: '2027-01-01' }, 'junk']))
      .toEqual([{ what: 'x', expires: '2027-01-01T00:00:00.000Z', source: 'apps/admin/expiry.json' }, { what: 'y', expires: null, source: 'apps/admin/expiry.json', note: 'n' }]);
  });
});

describe('storage, capacity and releases', () => {
  const storage = (over: Partial<Storage> = {}): Storage => ({ backups: null, r2: null, lostFiles: [], reconcile: null, secondCopy: null, ...over });

  it('calls an old backup with no point-in-time recovery urgent, and recordings R2 lacks', () => {
    expect(storageAlerts(storage({ backups: { pitr: false, latest: hoursAgo(48), count: 3 } }), NOW)[0]).toMatchObject({ level: 'urgent' });
    expect(storageAlerts(storage({ backups: { pitr: true, latest: hoursAgo(48), count: 3 } }), NOW)).toEqual([]);
    expect(storageAlerts(storage({ reconcile: { at: hoursAgo(3), outcome: 'partial', n: { missing: 2 } } }), NOW)[0]).toMatchObject({ level: 'urgent', text: expect.stringContaining('2 recordings') });
  });

  it('says how many of the recordings R2 lacks Backblaze gave no answer about, and nothing of the ones it brought back', () => {
    const night = (n: Record<string, number>) => storageAlerts(storage({ reconcile: { at: hoursAgo(3), outcome: 'partial', n } }), NOW).map((a) => a.text);
    expect(night({ missing: 5, restored: 2, marked: 1, not_asked: 4 })).toEqual([expect.stringContaining('Backblaze gave no answer about 4 of them')]);
    expect(night({ missing: 5, restored: 2, marked: 5, not_asked: 0 })).toEqual([expect.not.stringContaining('Backblaze')]);
    expect(night({ missing: 0, restored: 2, marked: 0, not_asked: 0 })).toEqual([]);
  });

  it('raises a line when it cannot read the backups, which could be missing or old', () => {
    const failed = { pitr: null, latest: null, count: 0, error: 'Supabase backups: HTTP 403. The token needs read access to database backups.' };
    expect(storageAlerts(storage({ backups: failed }), NOW))
      .toEqual([{ level: 'watch', key: 'backup-unread', text: expect.stringContaining('HTTP 403') }]);
    expect(storageAlerts(storage({ backups: { pitr: false, latest: hoursAgo(2), count: 3 } }), NOW)).toEqual([]);
    expect(storageAlerts(storage(), NOW)).toEqual([]);
  });

  it('says to watch recordings the R2 reconciliation copied to the file type the log names, which are safe', () => {
    expect(storageAlerts(storage({ reconcile: { at: hoursAgo(3), outcome: 'ok', n: { missing: 0, repaired: 45 } } }), NOW))
      .toEqual([{ level: 'watch', key: 'r2-repaired', text: expect.stringContaining('copied 45 recordings') }]);
    expect(storageAlerts(storage({ reconcile: { at: hoursAgo(3), outcome: 'ok', n: { missing: 0, repaired: 0 } } }), NOW)).toEqual([]);
  });

  it('raises a line for files of the second copy whose bytes are wrong, and none for a copy that is not done yet', () => {
    const copy = (n: Record<string, number>) => storageAlerts(storage({ secondCopy: { at: hoursAgo(1), outcome: 'partial', n } }), NOW);
    expect(copy({ read_back: 25, read_back_bad: 1, corrupt: 2 })).toEqual([{ level: 'urgent', key: 'second-copy-bad', text: expect.stringContaining('3 files') }]);
    expect(copy({ read_back: 25, read_back_bad: 0, corrupt: 0, left: 400_000 })).toEqual([]);
  });

  it('takes the newest backup from the daily list or, with point-in-time recovery, from the physical one', () => {
    expect(latestBackup({ pitr_enabled: true, backups: [], physical_backup_data: { latest_physical_backup_date_unix: 1792695536 } }))
      .toEqual({ pitr: true, latest: new Date(1792695536 * 1000).toISOString(), count: 1 });
    expect(latestBackup({ pitr_enabled: false, backups: [{ inserted_at: '2026-10-21T03:00:00Z', status: 'COMPLETED' }, { inserted_at: '2026-10-22T03:00:00Z', status: 'FAILED' }] }))
      .toEqual({ pitr: false, latest: '2026-10-21T03:00:00Z', count: 1 });
  });

  it('works out growth only from a week or more of history', () => {
    expect(growthPerDay([{ at: '2026-10-01', bytes: 0 }, { at: '2026-10-03', bytes: 100 }])).toBeNull();
    expect(growthPerDay([{ at: '2026-10-01', bytes: 0 }, { at: '2026-10-11', bytes: 1000 }])).toBe(100);
  });

  it('warns as the database nears its disk, and calls 90% of it a problem', () => {
    const base: Capacity = { now: null, limitBytes: 64 * 1024 ** 3, dbGrowthPerDay: null, weeksLeft: 3, history: [], r2: null, usage: null };
    expect(capacityAlerts(base)[0]).toMatchObject({ level: 'problem' });
    expect(capacityAlerts({ ...base, weeksLeft: 10 })[0]).toMatchObject({ level: 'watch' });
    const size = (gb: number) => ({ dbBytes: gb * 1024 ** 3, eventsBytes: 0, eventsRows: 0, snapshotsBytes: 0 });
    // October 2026: 13 GB of a 64 GB disk is nothing to say.
    expect(capacityAlerts({ ...base, weeksLeft: null, now: size(13) })).toEqual([]);
    expect(capacityAlerts({ ...base, weeksLeft: null, now: size(60) })).toEqual([{ level: 'problem', key: 'db-disk-full', text: expect.stringMatching(/^The database \(60 GB\) fills 94% of its 64 GB disk/) }]);
  });

  describe('the disk the database is measured against', () => {
    const GB = 1024 ** 3;
    // 23 GB, growing 0.8 GB a day: under 12 weeks on 64 GB, far over it on 256 GB.
    const history = [{ at: '2026-10-24T04:00:00Z', dbBytes: 13.4 * GB }, { at: '2026-11-05T04:00:00Z', dbBytes: 23 * GB }];
    const diag = <T>(fn: (q: Query) => Promise<T>) => fn((async (text: string) => (text.includes('ops_sizes') ? { dbBytes: 23 * GB, eventsBytes: 0, eventsRows: 0, snapshotsBytes: 0 } : history)) as Query);
    const env = { ADMIN_SUPABASE_TOKEN: 'token', SUPABASE_PROJECTS: 'abc:LangQuest Next', CLOUDFLARE_ACCOUNT_ID: 'a', R2_BUCKET: 'b', SUPABASE_DB_LIMIT_GB: '64' };
    const answering = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

    it('is the size Supabase says, so a resized disk needs no change here', async () => {
      const fetcher = answering({ attributes: { size_gb: 256, type: 'gp3' }, last_modified_at: '2026-11-01T00:00:00Z' });
      const s = await capacitySection(env, fetcher, NOW, diag);
      expect(fetcher).toHaveBeenCalledWith('https://api.supabase.com/v1/projects/abc/config/disk', expect.anything());
      expect(s.data).toMatchObject({ limitBytes: 256 * GB, limitFrom: 'supabase' });
      expect(s.alerts).toEqual([]);
    });

    it('is the setting when the token may not read the disk, and the section says so', async () => {
      const s = await capacitySection(env, answering({ message: 'forbidden' }, 403), NOW, diag);
      expect(s.data).toMatchObject({ limitBytes: 64 * GB, limitFrom: 'setting' });
      expect(s.alerts[0]).toMatchObject({ level: 'watch', text: expect.stringContaining('64 GB disk') });
    });
  });

  it('raises an overage only once it costs five dollars this month', () => {
    const base: Capacity = { now: null, limitBytes: 64 * 1024 ** 3, dbGrowthPerDay: null, weeksLeft: null, history: [], r2: null, usage: null };
    // October 2026: Durable Object requests 4% over (under a cent), R2 class A 2.5 times over (about $6.72).
    const usage = { workersRequests: 8_533_015, doRequests: 1_039_481, r2ClassA: 2_493_954, r2ClassB: 686_235, allowance: ALLOWANCE, price: PRICE_USD };
    const alerts = capacityAlerts({ ...base, usage });
    expect(alerts).toHaveLength(1);
    expect(alerts[0]!.text).toMatch(/^R2 class A operations .* about \$6\.72 so far\.$/);
    expect(extraUsd(1_039_481, 1_000_000, PRICE_USD.doRequests)).toBeLessThan(0.01);
  });

  it('counts R2 writes and lists as class A, deletes as free, the rest as class B', () => {
    expect(r2ByClass([
      { sum: { requests: 5 }, dimensions: { actionType: 'PutObject' } }, { sum: { requests: 2 }, dimensions: { actionType: 'ListObjects' } },
      { sum: { requests: 9 }, dimensions: { actionType: 'GetObject' } }, { sum: { requests: 4 }, dimensions: { actionType: 'DeleteObject' } }
    ])).toEqual({ classA: 7, classB: 9 });
  });

  it('puts pull requests landing on main in the timeline, not merges of main into a branch', () => {
    expect(isMerge('Merge pull request #203 from genesis-ai-dev/claude/deck2-support', 2)).toBe(true);
    expect(isMerge('npm scripts, grouped (#193)', 1)).toBe(true);
    expect(isMerge("Merge remote-tracking branch 'origin/main' into caleb/swipe-hint", 2)).toBe(false);
    expect(isMerge('Merge origin/main (PR 178): this change\'s decision is now 146', 2)).toBe(false);
    expect(isMerge("Merge branch 'carl/global-viewers-server' into carl/global-viewers-app", 2)).toBe(false);
    expect(isMerge('Fix a typo', 1)).toBe(false);
  });

  it('counts migrations on main the hosted database has not applied', () => {
    const files = ['20261020210000_global_viewers.sql', '20261023100000_ops_dashboard.sql', 'README.md'];
    expect(migrationsBehind('20261020210000', files)).toEqual({ main: '20261023100000', behind: 1 });
    expect(migrationsBehind('20261023100000', files)).toEqual({ main: '20261023100000', behind: 0 });
  });

  it('calls a hosted database behind main a problem, and a jump in crashes', () => {
    const r: Releases = { timeline: [], errorsByDay: [], migrations: { applied: 'a', main: 'b', behind: 2 }, notes: [] };
    expect(releaseAlerts(r)[0]!.text).toContain('2 migrations behind');
    const days = Array.from({ length: 7 }, (_, i) => ({ day: `d${i}`, errors: 2, crashes: 1, installs: 1 }));
    expect(releaseAlerts({ ...r, migrations: { applied: 'b', main: 'b', behind: 0 }, errorsByDay: [...days, { day: 'today', errors: 40, crashes: 30, installs: 20 }] })[0]!.text).toContain('Crashes jumped');
  });
});

describe('the job container', () => {
  it('calls a run long past its limit a problem', () => {
    const job = { key: 'projection', job: 'projection', running: true, startedAt: new Date(NOW - 80 * 60_000).toISOString(), timeLimitMs: 45 * 60_000, all: false };
    expect(containerAlerts([job], NOW)[0]).toMatchObject({ level: 'problem' });
    expect(containerAlerts([{ ...job, startedAt: new Date(NOW - 10 * 60_000).toISOString() }], NOW)).toEqual([]);
  });

  it('asks only the read-only entrypoint, and says so when it is not bound', async () => {
    expect((await containerSection({})).state).toBe('off');
    const jobs = [{ key: 'projection', job: 'projection', running: false, startedAt: null, timeLimitMs: 1, all: false }];
    expect((await containerSection({ APP_JOBS: { jobs: async () => jobs } })).data).toEqual({ jobs });
  });
});

/** A database that answers each statement by a fragment of its text, and lacks every function it is not given. */
function fakeQuery(answers: [string, unknown][]): Query {
  return (async (text: string) => {
    const hit = answers.find(([fragment]) => text.includes(fragment));
    if (!hit) throw Object.assign(new Error('function does not exist'), { code: '42883' });
    return hit[1];
  }) as Query;
}

describe('reading as diag_reader', () => {
  it('turns off only the sections whose functions a database lacks', async () => {
    const s = await opsSections(fakeQuery([
      ['ops_cached(\'fleet\')', fleet()],
      ['rejNotMember', []], ['arrivalsSampled', []], ['fold_canary', []], ['totals', {}]
    ]));
    expect(s.fleet.state).toBe('ok');
    expect(s.safety.state).toBe('ok');
    // Before its migration the rest of the section still shows.
    expect((s.safety.data as Safety).copies).toBeNull();
    expect((s.safety.data as Safety).pipeline).toBeNull();
    expect(s.worker.state).toBe('ok');
    for (const id of ['people', 'cron', 'dbdetail', 'push', 'integrations', 'support', 'security'] as const) {
      expect(s[id]).toMatchObject({ state: 'off', setup: expect.stringContaining('20261023100000_ops_dashboard.sql') });
    }
    expect(s.tutorials).toMatchObject({ state: 'off', setup: expect.stringContaining('20261028090000_tutorial_videos.sql') });
    expect(s.videofeedback).toMatchObject({ state: 'off', setup: expect.stringContaining('20261029120000_tutorial_feedback.sql') });
    expect(s.userissues).toMatchObject({ state: 'off', setup: expect.stringContaining('20261103204500_user_issues_fixed.sql') });
    expect(s.nearby).toMatchObject({ state: 'off', setup: expect.stringContaining('20261124110000_ops_nearby.sql') });
  });

  it('reads the user issues by themselves as it reads them with the rest, and nothing else', async () => {
    const asked: string[] = [];
    const answers = fakeQuery([['ops_user_issues()', { issues: [], open: 2, closed: 0, fixed: 0, noiseWeek: 0, last: null }], ['ops_user_issue_notes', { 'LAN-9': [] }]]);
    const alone = await userIssuesSection((async (text: string) => { asked.push(text); return answers(text); }) as Query);
    const { userissues } = await opsSections(answers);
    expect(alone).toEqual({ ...userissues, checkedAt: alone.checkedAt });
    expect(alone.alerts.map((a) => a.key)).toEqual(['user-issues-open']);
    expect(asked.every((text) => /ops_user_issue|ops_card_record|ops_agent_lessons|ops_merge_checks|ops_issue_pictures|ops_number_faults|ops_issue_facts|ops_github_differences/.test(text))).toBe(true);
  });

  // LAN-771, 2027-01-01: an issue that an agent filed had no lines, so its card said only its title.
  it('gives an open issue with no card the first words of its own text, and asks for no other text', async () => {
    const row = (issue: string, more: object = {}) => ({ issue, title: 'T', problem: null, closedAt: null, keys: [], ...more });
    const asked: unknown[][] = [];
    const answers = fakeQuery([
      ['ops_user_issues()', { issues: [row('LAN-1'), row('LAN-2', { problem: 'The watch wrote this.' }), row('LAN-3', { closedAt: hoursAgo(1) }), row('LAN-4'), row('LAN-5')], open: 4, closed: 1, fixed: 0, noiseWeek: 0, last: null }],
      ['ops_user_issue_fixes', { 'LAN-4': { at: hoursAgo(1), decision: 'waits', card: { problem: 'The manager wrote this.' } } }],
      ['ops_issue(n)', { 'LAN-1': 'A translator sees English digits. They slow the translator.\n\n**What shows it:** apps/x.ts', 'LAN-5': null }]
    ]);
    const s = await userIssuesSection((async (text: string, params?: unknown[]) => { if (text.includes('ops_issue(n)')) asked.push(params ?? []); return answers(text); }) as Query);
    expect((s.data as { issues: { problem: string | null }[] }).issues.map((r) => r.problem)).toEqual(['A translator sees English digits. They slow the translator.', 'The watch wrote this.', null, 'The manager wrote this.', null]);
    expect(asked).toEqual([['1,5']]);
  });

  it('takes whole sentences of an issue\'s text, and none from code, a path or a test\'s steps', () => {
    for (const text of [null, '', '`e2e/ui/a.spec.ts:1` failed in the nightly run', '**What went wrong:** The flow tapped it.', '```\nError\n```']) expect(wordsOfIssue(text)).toBeNull();
    const long = wordsOfIssue('A reviewer waits a long time here. '.repeat(20))!;
    expect(long.length).toBeLessThanOrEqual(300);
    expect(long.endsWith('here.')).toBe(true);
  });

  it('marks for the page the languages that the projection passes left behind', async () => {
    const row = { orgId: 'o', name: 'Bhujel', head: 10, projectedSeq: 4, behind: 6, projectedAt: null, waitingSince: hoursAgo(1) };
    const s = await opsSections(fakeQuery([
      ['rejNotMember', []], ['arrivalsSampled', []], ['fold_canary', []],
      ['ops_pipeline', { lagging: 2, lag: [{ ...row, languageId: 'a', passesSince: 12 }, { ...row, languageId: 'b', passesSince: 0 }], snapshots: { overdue: 0, oldReducer: 0, noCut: 0, worst: [] }, largest: [] }]
    ]));
    expect((s.safety.data as Safety).pipeline!.lag.map((l) => [l.languageId, l.left])).toEqual([['a', true], ['b', false]]);
    expect(s.safety.alerts.map((a) => a.key)).toEqual(['projection-lag']);
  });

  it('reads the builds from the count the database makes every 10 minutes, and says which migration it lacks', async () => {
    const s = await opsSections(fakeQuery([['rejNotMember', []], ['arrivalsSampled', []], ['fold_canary', []], ['totals', {}]]));
    expect(s.fleet).toMatchObject({ state: 'off', setup: expect.stringContaining('20261117200000_ops_phone_counts.sql') });
    expect(FLEET_SQL).toBe(`select diag.ops_cached('fleet') as v`);
  });

  it('looks a person up by email and answers with their id and installs, never the address', async () => {
    const r = await lookup(fakeQuery([['lookup_email', { profileId: 'p1' }], ['from diag.installs where profile_id', [{ install: 'i1' }]]]), ' Someone@Example.org ');
    expect(r).toEqual({ kind: 'person', result: { profileId: 'p1', installs: [{ install: 'i1' }] } });
    expect(JSON.stringify(r)).not.toContain('Example');
    expect(await lookup(fakeQuery([['lookup_email', null]]), 'nobody@example.org')).toEqual({ kind: 'person', result: null });
  });
});

describe('acting from the page', () => {
  const env = { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_ANON_KEY: 'anon', DIAG: { connectionString: 'postgresql://x@127.0.0.1:1/p' } };
  /** Supabase saying the token is a Global Viewer on an aal2 session (`on`), or not. */
  const supabase = (state: string) => (async (url: RequestInfo | URL) => String(url).endsWith('get_user_state')
    ? Response.json({ globalViewer: state }) : Response.json({ id: 'p1' })) as typeof fetch;
  const post = (body: unknown, path = '/ops/api/actions') => new Request(`https://next.langquest.org${path}`, {
    method: 'POST', headers: { authorization: 'Bearer tok', 'content-type': 'application/json' }, body: JSON.stringify(body)
  });

  it('passes the action and the person\'s own token to the app Worker, which checks it again', async () => {
    forgetSignIns();
    vi.stubGlobal('fetch', supabase('on'));
    const seen: unknown[] = [];
    const APP_ACTIONS = { perform: async (token: string, action: unknown) => { seen.push([token, action]); return { ok: true as const, result: 'started' }; } };
    const res = await handle(post({ kind: 'run', key: 'projection' }), { ...env, APP_ACTIONS } as never);
    expect(await res.json()).toEqual({ ok: true, result: 'started' });
    expect(seen).toEqual([['tok', { kind: 'run', key: 'projection' }]]);
    vi.unstubAllGlobals();
  });

  it('refuses someone who is not a Global Viewer before asking the app Worker', async () => {
    forgetSignIns();
    vi.stubGlobal('fetch', supabase('revoked'));
    const perform = vi.fn();
    expect((await handle(post({ kind: 'run', key: 'projection' }), { ...env, APP_ACTIONS: { perform } } as never)).status).toBe(403);
    expect(perform).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('takes a Publish of every video in every language, and nothing much larger', async () => {
    forgetSignIns();
    vi.stubGlobal('fetch', supabase('on'));
    const perform = vi.fn(async () => ({ ok: true as const, result: 'started' }));
    const items = Array.from({ length: 47 * 15 }, (_, i) => [`tutorial-number-${i}`, 'zh-Hans', 'a'.repeat(64)]);
    expect((await handle(post({ kind: 'tutorials-publish', items }), { ...env, APP_ACTIONS: { perform } } as never)).status).toBe(200);
    expect(perform).toHaveBeenCalledTimes(1);
    expect((await handle(post({ kind: 'tutorials-publish', items: [...items, ...items, ...items, ...items] }), { ...env, APP_ACTIONS: { perform } } as never)).status).toBe(413);
    vi.unstubAllGlobals();
  });

  it('hands what Google sent back from Connect YouTube to the page, after the #, without a sign-in', async () => {
    const back = await handle(new Request('https://next.langquest.org/ops/api/youtube/callback?state=p.1.sig&code=4/0AVG-code&scope=x'), env as never);
    expect(back.status).toBe(302);
    expect(back.headers.get('location')).toBe('/ops-dashboard#youtube-code=4%2F0AVG-code&youtube-state=p.1.sig');
    expect(back.headers.get('referrer-policy')).toBe('no-referrer');
    const refused = await handle(new Request('https://next.langquest.org/ops/api/youtube/callback?error=access_denied&state=p.1.sig'), env as never);
    expect(refused.headers.get('location')).toBe('/ops-dashboard#youtube-error=access_denied');
  });

  it('takes POST on the actions path only, and says when actions are not connected', async () => {
    forgetSignIns();
    vi.stubGlobal('fetch', supabase('on'));
    expect((await handle(post({}, '/ops/api/diag'), env as never)).status).toBe(405);
    expect((await handle(post({ kind: 'run', key: 'projection' }), env as never)).status).toBe(503);
    vi.unstubAllGlobals();
  });
});

describe('the longest query and oldest transaction', () => {
  const db = (over: Partial<DbDetail>): DbDetail => ({ bytes: 1, connections: 10, longestQueryS: null, oldestXactS: null, tables: [], indexes: [], ...over });

  it('says whose they are, never what they ran', () => {
    const alerts = dbDetailAlerts(db({
      longestQueryS: 540, longestQuery: { seconds: 540, role: 'authenticator', client: 'PostgREST 14.5', kind: 'client backend', waitingOn: 'Lock' },
      oldestXactS: 4000, oldestXact: { seconds: 4000, role: 'postgres', client: 'psql', kind: 'client backend', state: 'idle in transaction' }
    }));
    expect(alerts.map((a) => a.text)).toEqual([
      'A database transaction by postgres (psql), idle in transaction, has been open for 67 minutes: it holds back vacuum.',
      'A query by authenticator (PostgREST 14.5) has been running for 9 minutes, blocked by a lock.'
    ]);
  });

  it('still reads a database from before the migration, which named no one', () => {
    expect(dbDetailAlerts(db({ longestQueryS: 600 }))).toEqual([{ level: 'watch', key: 'long-query', text: 'A query has been running for 10 minutes.' }]);
  });
  it('leaves out the staging table, which is all dead rows from the end of each cut until its vacuum (LAN-313)', () => {
    // Production at the end of a cut: 0 live rows and 52,000 dead ones, a minute before autovacuum cleans them.
    const tables = [
      { name: 'public.snapshot_units_staged', bytes: 140_000_000, rows: 52_000, deadRatio: 1 },
      { name: 'public.snapshot_units', bytes: 8_000_000_000, rows: 1_771_000, deadRatio: 0.45 }
    ];
    expect(dbDetailAlerts(db({ tables })).map((a) => a.subject)).toEqual(['public.snapshot_units']);
  });
});

describe('tutorial videos (decisions.md 180)', () => {
  const waiting = (over: Partial<Tutorials['waiting'][number]> = {}): Tutorials['waiting'][number] => ({
    tutorial: 'record-a-passage', language: 'es', sha256: 'a'.repeat(64), title: 'Grabar un pasaje', playlist: 'Traductores', seconds: 80,
    madeAt: hoursAgo(50), chosenAt: null, failed: null, failedAt: null, replaces: null, ...over
  });

  it('lists all 16 channels, connected or not, with the count up on each', () => {
    const t = tutorialsOf({
      channels: [{ channelId: CHANNELS.es, language: 'es', title: 'LangQuest - Español', connectedAt: hoursAgo(1), section: 'made' }],
      waiting: [], published: [{ language: 'es', videos: 3, latestAt: hoursAgo(2) }]
    });
    expect(t.channels).toHaveLength(16);
    expect(t.channels[0]).toMatchObject({ language: 'en', title: null, connectedAt: null, videos: 0 });
    expect(t.channels.find((c) => c.language === 'es')).toMatchObject({ title: 'LangQuest - Español', videos: 3, section: 'made', branded: false, held: null });
  });

  it('says how many comments wait for review, and which channel Google stopped letting in', () => {
    const t = tutorialsOf({
      channels: [
        { channelId: CHANNELS.es, language: 'es', title: 'LangQuest - Español', connectedAt: hoursAgo(1), section: 'made', branded: true, brandFailed: null, held: 2 },
        { channelId: CHANNELS.fr, language: 'fr', title: 'LangQuest - Français', connectedAt: hoursAgo(1), section: 'made', branded: false, brandFailed: 'youtube_invalid_grant', held: null },
        { channelId: CHANNELS.sw, language: 'sw', title: 'LangQuest - Kiswahili', connectedAt: hoursAgo(1), section: 'made', branded: true, brandFailed: null, held: 1 }
      ],
      waiting: [], published: []
    });
    expect(t.channels.find((c) => c.language === 'es')).toMatchObject({ branded: true, held: 2 });
    expect(tutorialAlerts(t, [], NOW)).toEqual([
      { level: 'problem', key: 'youtube-refused', text: 'YouTube refused the fr channel: connect again (Tutorial videos).' },
      { level: 'watch', key: 'comments-held', count: 3, text: '3 comments held for review on YouTube: approve or remove in YouTube Studio (Tutorial videos).' }
    ]);
  });

  it('asks for a Publish, a Connect again, or a look, each when it is due', () => {
    const t = (w: Tutorials['waiting']): Tutorials => ({ channels: [], waiting: w });
    expect(tutorialAlerts(t([]), [], NOW)).toEqual([]);
    expect(tutorialAlerts(t([waiting(), waiting({ language: 'fr' })]), [], NOW)).toEqual([{ level: 'watch', key: 'videos-ready', count: 2, text: '2 tutorial videos ready to publish (Tutorial videos).' }]);
    expect(tutorialAlerts(t([waiting({ chosenAt: hoursAgo(2), failed: 'youtube_invalid_grant' })]), [], NOW)).toEqual([
      { level: 'problem', key: 'youtube-refused', text: 'YouTube refused the es channel: connect again (Tutorial videos).' }
    ]);
    // A day's limit is no problem until the video has waited past a day and more.
    expect(tutorialAlerts(t([waiting({ chosenAt: hoursAgo(10), failed: 'youtube_uploadLimitExceeded' })]), [], NOW)).toEqual([]);
    expect(tutorialAlerts(t([waiting({ chosenAt: hoursAgo(31), failed: 'youtube_uploadLimitExceeded' })]), [], NOW)).toEqual([
      { level: 'problem', key: 'videos-stuck', text: '1 tutorial video chosen more than 30 hours ago is still not on YouTube (Tutorial videos).' }
    ]);
    // A long queue on a channel that put videos up today is waiting its turn, not stuck.
    const es = { language: 'es', channelId: CHANNELS.es, title: null, connectedAt: hoursAgo(50), section: 'made', branded: true, brandFailed: null, held: 0, videos: 10 } as const;
    expect(tutorialAlerts({ channels: [{ ...es, latestAt: hoursAgo(5) }], waiting: [waiting({ chosenAt: hoursAgo(31) })] }, [], NOW)).toEqual([]);
    expect(tutorialAlerts({ channels: [{ ...es, latestAt: hoursAgo(31) }], waiting: [waiting({ chosenAt: hoursAgo(31) })] }, [], NOW)).toHaveLength(1);
  });

  describe('while the upload order passes over a channel with few views (LAN-300)', () => {
    /** The dashboard's own section, from what its two statements answer: Burmese got today's uploads, Portuguese none for `quietH` hours. */
    const stuck = async (film: Partial<Tutorials['waiting'][number]> = {}, { quietH = 72, runH = 5, place = 200 as number | null } = {}) => {
      const pt = waiting({ language: 'pt', chosenAt: agoNow(60), replaces: 'dQw4w9WgXcQ', ...film });
      const s = await opsSections(fakeQuery([
        ['ops_tutorials()', {
          channels: [], waiting: [pt],
          published: [{ language: 'my', videos: 50, latestAt: agoNow(runH) }, { language: 'pt', videos: 50, latestAt: agoNow(quietH) }]
        }],
        ['ops_tutorial_queue()', [{ tutorial: pt.tutorial, language: pt.language, sha256: pt.sha256, place }]]
      ]));
      expect(s.tutorials.state).toBe('ok');
      return (s.tutorials.alerts ?? []).filter((a) => a.key === 'videos-stuck').length;
    };
    const agoNow = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

    it('gives no warning for a new version that waits its turn', async () => {
      expect(await stuck()).toBe(0);
      // The video at which YouTube's day ended has its turn on a later day too.
      expect(await stuck({ failed: 'youtube_quotaExceeded' })).toBe(0);
    });

    it('still warns when the job puts nothing up, when a video failed, and when YouTube has no film of it', async () => {
      expect(await stuck({}, { runH: 31 })).toBe(1);
      expect(await stuck({ failed: 'youtube_backendError' })).toBe(1);
      expect(await stuck({ replaces: null })).toBe(1);
    });

    it('warns once a channel has had no upload for two weeks', async () => {
      expect(await stuck({}, { quietH: 13 * 24 })).toBe(0);
      expect(await stuck({}, { quietH: 15 * 24 })).toBe(1);
    });

    it('never counts a film that gets no upload, as a viewer sees no difference', async () => {
      expect(await stuck({}, { quietH: 15 * 24, runH: 31, place: null })).toBe(0);
    });

    it('says that the upload order could not be read, not a false count', async () => {
      const rest = fakeQuery([['ops_tutorials()', { channels: [], waiting: [], published: [] }]]);
      const query = ((text: string) => (text.includes('ops_tutorial_queue()') ? Promise.reject(new Error('canceling statement due to statement timeout')) : rest(text))) as Query;
      expect((await opsSections(query)).tutorials.state).toBe('error');
    });
  });
});

describe('feedback on the tutorial videos (decisions.md 186)', () => {
  const feedback = (over: Partial<Feedback> = {}): Feedback => ({ suggestions: [], inputs: [], waiting: 0, open: 0, unfiled: 0, last: null, videos: [], ...over });

  it('counts what the database sends as numbers', () => {
    expect(feedbackOf({ ...feedback(), waiting: '3' as unknown as number, open: null as unknown as number })).toMatchObject({ waiting: 3, open: 0, unfiled: 0 });
  });

  it('says when suggestions wait for a yes or no, and when accepted code changes are not in Linear', () => {
    expect(feedbackAlerts(feedback({ waiting: 12 }))).toEqual([]);
    expect(feedbackAlerts(feedback({ open: 1 }))).toEqual([{ level: 'watch', key: 'suggestions-wait', text: '1 suggestion for the tutorial videos waits for a yes or no (Tutorial videos).' }]);
    expect(feedbackAlerts(feedback({ open: 4, unfiled: 2 }))).toEqual([
      { level: 'watch', key: 'suggestions-wait', count: 4, text: '4 suggestions for the tutorial videos wait for a yes or no (Tutorial videos).' },
      { level: 'watch', key: 'changes-not-filed', count: 2, text: '2 accepted code changes not issues yet (Tutorial videos).' }
    ]);
  });

  it('reads diag.ops_tutorial_feedback into its section', async () => {
    const row = feedback({ open: 1, videos: [{ tutorial: 'record-a-passage', title: 'Record a passage' }] });
    const s = await opsSections(fakeQuery([['ops_tutorial_feedback', row]]));
    expect(s.videofeedback).toMatchObject({ state: 'ok', data: { open: 1, videos: row.videos } });
  });
});

describe('quiet installs by account (decisions.md 162)', () => {
  const row = {
    count: '3', markedCount: '34',
    accounts: [{ profile: '11111111-1111-4111-8111-111111111111', quiet: 3, reporting: 1, devices: { OnePlus8Pro: 2, ios: 1 }, lastSeen: hoursAgo(90) }],
    marked: [{ profile: '22222222-2222-4222-8222-222222222222', quiet: 34, by: '0857d1bc-0000-4000-8000-000000000001', at: hoursAgo(1) }]
  };

  it('reads diag.ops_quiet_accounts into the fleet section, and counts what the database sends as numbers', async () => {
    const s = await opsSections(fakeQuery([['ops_cached(\'fleet\')', { ...fleet(), quiet: undefined }], ['ops_quiet_accounts', row]]));
    expect(s.fleet).toMatchObject({ state: 'ok', data: { quiet: { count: 3, markedCount: 34, accounts: row.accounts, marked: row.marked } } });
  });

  it('keeps the fleet section when a database lacks the function, without a quiet count', async () => {
    const s = await opsSections(fakeQuery([['ops_cached(\'fleet\')', { ...fleet(), quiet: undefined }]]));
    expect(s.fleet).toMatchObject({ state: 'ok', data: { quiet: null } });
  });
});

describe('the watch for user issues (decisions.md 202)', () => {
  const issues = (over: Partial<UserIssues> = {}): UserIssues => ({ issues: [], open: 0, closed: 0, fixed: 0, noiseWeek: 0, last: null, ...over });
  const closed = {
    issue: 'LAN-220', issueUrl: 'https://linear.app/frontierrandd/issue/LAN-220', title: 'Play all stops after a few recordings', verdict: 'fixed' as const,
    state: 'Live', closedAt: hoursAgo(1), fixedBy: 312, fixedAt: hoursAgo(20), keys: ['error:NotAllowedError@playAll:-'], people: 0,
    firstAt: hoursAgo(30), lookedAt: hoursAgo(1)
  };

  it('counts what the database sends as numbers', () => {
    expect(userIssuesOf({ ...issues(), open: '2' as unknown as number, fixed: null as unknown as number })).toMatchObject({ open: 2, closed: 0, fixed: 0 });
  });

  it('says how many issues are open in Linear, and when a look failed', () => {
    expect(userIssueAlerts(issues({ closed: 3, fixed: 1, last: { at: hoursAgo(1), outcome: 'ok', n: { looked: 2 } } }))).toEqual([]);
    expect(userIssueAlerts(issues({ open: 1 }))).toEqual([{ level: 'watch', key: 'user-issues-open', text: '1 user issue open (User issues).' }]);
    expect(userIssueAlerts(issues({ open: 3, last: { at: hoursAgo(1), outcome: 'error', n: null } }))).toEqual([
      { level: 'watch', key: 'user-issues-open', count: 3, text: '3 user issues open (User issues).' },
      { level: 'problem', key: 'user-issue-watch-failed', text: 'The watch for user issues failed to look at or file what it found (User issues).' }
    ]);
  });

  it('says how many problems wait past the 20 the watch looks at each run', () => {
    expect(userIssueAlerts(issues({ waiting: 0 }))).toEqual([]);
    expect(userIssueAlerts(issues({ waiting: 1 }))).toEqual([{ level: 'watch', key: 'user-issues-waiting', text: '1 problem the watch found waits for a later run: it looks at 20 each run (User issues).' }]);
    expect(userIssueAlerts(issues({ waiting: '7' as unknown as number }))).toEqual([{ level: 'watch', key: 'user-issues-waiting', count: 7, text: '7 problems the watch found wait for a later run: it looks at 20 each run (User issues).' }]);
  });

  it('reads diag.ops_user_issues into its section, with the pull request that fixed each', async () => {
    const s = await opsSections(fakeQuery([['ops_user_issues', issues({ issues: [closed], closed: 1 })]]));
    expect(s.userissues).toMatchObject({ state: 'ok', data: { closed: 1, issues: [{ issue: 'LAN-220', fixedBy: 312, state: 'Live' }] } });
  });

  it('adds each issue\'s instructions from an admin, and shows the issues without them before their migration', async () => {
    const notes = { 'LAN-220': [{ at: hoursAgo(2), text: 'Wait for the passage first.', state: 'answered', answeredAt: hoursAgo(1), result: 'changed', answer: 'I moved the wait.', pr: 512, runUrl: null }] };
    const s = await opsSections(fakeQuery([['ops_user_issues', issues({ issues: [closed], closed: 1 })], ['ops_user_issue_notes', notes]]));
    expect(s.userissues).toMatchObject({ state: 'ok', data: { closed: 1, notes } });
    const before = await opsSections(fakeQuery([['ops_user_issues', issues({ issues: [closed], closed: 1 })]]));
    expect(before.userissues.state).toBe('ok');
    expect((before.userissues.data as { notes?: unknown }).notes).toBeUndefined();
  });

  it('adds the agent team\'s record of each fix, and shows the issues without it before its migration', async () => {
    const fixes = { 'LAN-220': { decision: 'waits', reason: 'paths', why: 'It changes sync.', pr: 512, verdict: 'fix', model: 'opus', effort: 'high', summary: 'The save waits.', cause: 'The file went first.', proof: 'A test.', review: null, twins: null, runUrl: null, at: hoursAgo(1), pictures: [] } };
    const s = await opsSections(fakeQuery([['ops_user_issues', issues({ issues: [closed], closed: 1 })], ['ops_user_issue_fixes', fixes]]));
    expect(s.userissues).toMatchObject({ state: 'ok', data: { fixes } });
    const before = await opsSections(fakeQuery([['ops_user_issues', issues({ issues: [closed], closed: 1 })]]));
    expect((before.userissues.data as { fixes?: unknown }).fixes).toBeUndefined();
  });

  // docs/decisions/2026-11-26-the-live-check-decides-and-linear-follows.md 5: what Claude said before the problem came back is history.
  it('keeps only the fix records newer than their issue\'s last opening in Linear', async () => {
    const rec = (at: string) => ({ decision: 'merge' as const, reason: null, why: null, pr: 640, verdict: 'fix', model: null, effort: null, summary: 'The build passes.', cause: null, proof: null, review: null, twins: null, runUrl: null, at, pictures: [] });
    const step = (at: string, kind: string) => ({ at, kind, detail: {}, pr: null, run: null });
    const fixes = { 'LAN-312': rec(hoursAgo(50)), 'LAN-220': rec(hoursAgo(2)), 'LAN-221': rec(hoursAgo(50)) };
    const steps = { 'LAN-312': [step(hoursAgo(1), 'reopened'), step(hoursAgo(60), 'reopened')], 'LAN-220': [step(hoursAgo(3), 'reopened')], 'LAN-221': [step(hoursAgo(1), 'filed')] };
    expect(Object.keys(currentFixes(fixes, steps)).sort()).toEqual(['LAN-220', 'LAN-221']);
    expect(currentFixes(fixes, {})).toEqual(fixes);
    const s = await opsSections(fakeQuery([['ops_user_issues', issues({ issues: [closed], closed: 1 })], ['ops_user_issue_fixes', fixes], ['ops_user_issue_steps', steps]]));
    expect(Object.keys((s.userissues.data as UserIssues).fixes ?? {}).sort()).toEqual(['LAN-220', 'LAN-221']);
  });

  // docs/decisions/2026-12-04-the-issue-manager-writes-the-card.md: the manager's card, written once it knew the cause, replaces the watch's first words.
  it('shows the card the issue manager wrote in place of the lines the watch wrote first', () => {
    const row = { issue: 'LAN-381', issueUrl: null, title: 'T', verdict: 'filed' as const, state: null, closedAt: null, fixedBy: null, fixedAt: null, keys: [], people: 1, firstAt: hoursAgo(5), lookedAt: hoursAgo(1),
      context: 'The watch\'s first guess.', problem: 'The watch\'s problem.', known: 'The watch\'s known.', solution: 'The watch\'s fix.' };
    const rec = { decision: 'waits' as const, reason: 'review', why: null, pr: 923, verdict: 'review', model: null, effort: null, summary: null, cause: null, proof: null, review: null, twins: null, runUrl: null, at: hoursAgo(1), pictures: [] };
    const card = { title: null, context: 'The Kabwa team opens More Bibles.', problem: 'The list shows only English Bibles.', known: null, solution: 'Show the Bibles of each team language.' };
    expect(withCards([row], { 'LAN-381': { ...rec, card } })[0]).toMatchObject({ ...card, title: 'T', known: 'The watch\'s known.' });
    expect(withCards([row], { 'LAN-381': rec })[0]).toBe(row);
    expect(withCards([{ ...row, issue: null }], { 'LAN-381': { ...rec, card } })[0]?.problem).toBe('The watch\'s problem.');
    expect(withCards([row], { 'LAN-381': { ...rec, card } })[0]?.carded).toBe(true);
    // Only the fix line, written later for a record from before the managers wrote cards: the watch's lines stay, not as the manager's card.
    const only = { title: null, context: null, problem: null, known: null, solution: 'A translator sees the Bibles of each team language.' };
    expect(withCards([row], { 'LAN-381': { ...rec, card: only } })[0]).toMatchObject({ problem: 'The watch\'s problem.', solution: only.solution, carded: false });
  });
});

// Nearby sync in Work safety (docs/ops-dashboard-plan.md 5.4, decision 235 as amended 2026-11-24): a line only
// for what a person acts on, never for a radio link that dropped.
describe('nearby sync', () => {
  const quiet = (over: Partial<Nearby['day']> = {}, revoked: Nearby['revoked'] = []): Nearby => ({
    installs: 4, screen: { rooms: 3, installs: 2, heardAny: 3, met: 2, sessions: 4, done: 3, greets: 1 },
    open: { runs: 9, installs: 3, met: 4, sessions: 12, done: 11, openMin: 300, pauseMin: 70, scanMin: 30, syncMin: 12, events: 80, files: 6, viaDirect: 5 },
    unfinished: { dropped: 2 }, refusals: { window: 1 }, links: { 'wifi-direct': 3 },
    deliver: { times: 2, installs: 1, sent: 40, taken: 38, refused: 0, farAhead: 0, keyRefused: 0 },
    day: { findFaultInstalls: 0, findCodes: {}, farAhead: 0, farAheadInstalls: 0, ...over }, revoked, orgs: []
  });

  it('says nothing for a week of ordinary use, dropped links and a teammate past the two weeks included', () => {
    expect(nearbyAlerts(quiet())).toEqual([]);
    // One phone with Bluetooth off, or a fault on fewer phones than the line's mark, is a field report.
    expect(nearbyAlerts(quiet({ findFaultInstalls: NEARBY_FIND_FAILING_INSTALLS - 1, findCodes: { SCAN_FAILED: 2, BLUETOOTH_OFF: 5 } }))).toEqual([]);
  });

  it('raises Find failing on several phones at once as a problem, with the codes', () => {
    const [a] = nearbyAlerts(quiet({ findFaultInstalls: NEARBY_FIND_FAILING_INSTALLS, findCodes: { SCAN_FAILED: 3, BLUETOOTH_OFF: 1 } }));
    expect(a).toMatchObject({ level: 'problem', key: 'nearby-find-failing' });
    expect(a!.text).toMatch(/^Share nearby could not start finding phones on 3 installs in the last day \(SCAN_FAILED on 3 installs, BLUETOOTH_OFF on 1 install\)\. /);
  });

  it('raises carried work refused as stamped ahead, and a revoked phone near a team once for each organization, which a person decides', () => {
    const lines = nearbyAlerts(quiet({ farAhead: 4, farAheadInstalls: 1 }, [
      { orgId: 'org-a', name: "Carl's Org", refusals: 2, installs: 1, lastAt: hoursAgo(2) },
      { orgId: 'org-b', name: null, refusals: 1, installs: 1, lastAt: hoursAgo(30) }
    ]));
    expect(lines.map((l) => [l.key, l.subject ?? null, l.level])).toEqual([
      ['nearby-carried-ahead', null, 'watch'], ['nearby-revoked-near', 'org-a', 'watch'], ['nearby-revoked-near', 'org-b', 'watch']
    ]);
    expect(lines[0]!.text).toMatch(/^4 events a phone carried to the server for a teammate were refused in the last day as stamped too far ahead, from 1 install\. /);
    expect(lines[1]!.text).toContain("Carl's Org's phones 2 times this week");
    expect(lines[2]!.text).toContain("org-b's phones 1 time this week");
    // A revoked phone near a team is for a person to raise with the organization, not a Linear issue.
    expect(KINDS['nearby-revoked-near'].person).toBe(true);
    const watched = watchLines(lines.map((l) => ({ ...l, section: 'nearby', watchKey: watchKeyOf(l) }))).map((l) => l.key);
    expect(watched).toEqual(['ops:nearby-carried-ahead']);
  });

  it('reads the part from diag.ops_nearby', async () => {
    const s = await opsSections(fakeQuery([['ops_nearby', quiet({ farAhead: 1, farAheadInstalls: 1 })]]));
    expect(s.nearby.state).toBe('ok');
    expect(s.nearby.alerts.map((a) => a.key)).toEqual(['nearby-carried-ahead']);
  });
});

