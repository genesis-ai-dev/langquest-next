import { REDUCER_VERSION } from '@langquest-next/core';
import { SNAPSHOT_SCHEDULE } from '@langquest-next/sync/server';
import { isMissing, type Query } from '../db';
import { failed, many, ok, off, type Alert, type Section } from '../section';
import { isEmailKind, type EmailKind } from '../../../../server/teamEmails';
import { CHANNELS, type ChannelLanguage } from '../../../../server/youtube';
import { answersOf, orderAgainstRule, waysOf, type IssueFacts, type Ways, type Why } from '../../../../server/issueWay';
import type { Growth } from './growth';
import type { FeedbackInput, Suggestion } from '../../../../server/tutorialFeedback';
import { shapeProblems, type CardPicture } from '../../../../scripts/card-picture.mjs';

/**
 * The sections the ops dashboard plan added (docs/ops-dashboard-plan.md,
 * section 5), read as diag_reader like the rest: the `diag` tables
 * directly, and everything outside `diag` through the report functions of
 * 20261023100000_ops_dashboard.sql, which return counts, ids, timings and
 * codes, and organization and language names (decision 39). Each statement
 * fails alone: a function a database does not have yet turns its section
 * off, not the page.
 */

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const num = (v: unknown): number => (typeof v === 'number' ? v : Number(v ?? 0)) || 0;

/** A statement's answer, or why it has none: `missing` when the database lacks the function or table. */
type Part<T> = { ok: true; value: T } | { ok: false; missing: boolean; error: string };

async function part<T>(query: Query, sql: string, params: (string | number)[] = []): Promise<Part<T>> {
  try {
    return { ok: true, value: await query<T>(sql, params) };
  } catch (e) {
    return { ok: false, missing: isMissing(e), error: e instanceof Error ? e.message : String(e) };
  }
}

/** The section for parts that must all be there; a missing one turns it off with `setup` when there is one, else it is an error. */
function build<T>(parts: Part<unknown>[], setup: string, make: () => Section<T>): Section {
  const bad = parts.find((p) => !p.ok) as { ok: false; missing: boolean; error: string } | undefined;
  if (bad) return bad.missing && setup ? off(setup) : failed(bad.error);
  return make();
}

/** A part `build` has already checked. */
function val<T>(p: Part<T>): T {
  if (!p.ok) throw new Error(p.error);
  return p.value;
}

const MIGRATION = 'Needs migration 20261023100000_ops_dashboard.sql on this database.';

// ---- phones: builds, versions, stuck and silent ----------------------------------------------

export interface Fleet {
  /** Phones reporting, per platform and app version, as each last reported: over a day, a week and the two weeks this reads. */
  builds: { platform: string; version: string; reducers: string | null; day: number; week: number; fortnight: number }[];
  updates: { update: string; runtime: string | null; channel: string | null; installs: number; crashed: number; firstSeen: string; lastSeen: string }[];
  versions: { reducer: string | null; protocol: string | null; installs: number }[];
  web: { commit: string | null; installs: number }[];
  /**
   * A language's first downloads, per day. `open`: each first download, its
   * time without the wait for a connection; `fill`: a big language, until its
   * Map shows. `slow` are the ones over FIRST_DOWNLOAD_SLOW_MS; `waited` the
   * opens that waited with no connection, and `waitMaxMs` the longest wait
   * (migration 20261118234300_first_download_wait.sql; absent before it).
   */
  toMap: { day: string; kind: 'open' | 'fill'; count: number; p50Ms: number | null; p95Ms: number | null; slow?: number | null; waited?: number | null; waitMaxMs?: number | null }[];
  /**
   * First downloads that went wrong, per day: `fallback` took the whole
   * snapshot and `restart` lost its cut (`reason` from the `fill` record), and
   * `no_snapshot` had none for its reducer (`reason` is that reducer, as the
   * install last reported it; decisions.md 147, 204).
   */
  firstDownloads: { day: string; what: 'fallback' | 'restart' | 'no_snapshot'; reason: string; count: number; installs: number }[];
  stuck: { install: string; unsentMin: number | null; stuckMin: number | null; freeMb: number | null; lostFiles: number | null; lostRecordings: number | null; at: string }[];
  /** Quiet installs by account; null where the database lacks diag.ops_quiet_accounts. */
  quiet: QuietAccounts | null;
  /** When the database made this count (every 10 minutes); absent before migration 20261117200000. */
  countedAt?: string;
  /** Each platform's lowest version that may still sync (diag.ops_version_floor); null where the database lacks it. */
  floors?: VersionFloor[] | null;
}

/**
 * One platform's floor (migration *_version_floor.sql): the lowest version that may still sync, the
 * version that becomes it next and when, and the build it waits at because that build needs a newer
 * OS (`heldOs`) than the floor's own (`floorOs`), until a person raises it past by hand.
 */
export interface VersionFloor {
  platform: 'ios' | 'android';
  minVersion: string;
  nextMinVersion: string | null;
  nextMinAt: string | null;
  heldBy: string | null;
  heldOs: string | null;
  floorOs: string | null;
}

/** How long before the floor rises the dashboard counts the phones it leaves behind (the app's bar shows as long: appVersionModel.ts). */
export const FLOOR_NOTICE_MS = 7 * 24 * 3_600_000;

/** A store version as numbers ('2026.1121.2103 (79)' → [2026, 1121, 2103]); null for anything else. */
function versionNumbers(v: string): number[] | null {
  const m = /^(\d+(?:\.\d+){0,2})(?:\s|$)/.exec(v.trim());
  return m ? m[1]!.split('.').map(Number) : null;
}

/** Whether version a is older than b, as numbers part by part. */
function olderThan(a: number[], b: number[]): boolean {
  for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) < (b[i] ?? 0);
  return false;
}

/** The fleet's lines about the floors: where one waits for a person, and phones it leaves behind within a week. */
function floorAlerts(f: Fleet, now: number): Alert[] {
  const out: Alert[] = [];
  for (const floor of f.floors ?? []) {
    const os = floor.platform === 'ios' ? 'iOS' : 'Android';
    const phones = floor.platform === 'ios' ? 'iPhones' : 'Android phones';
    if (floor.heldBy) {
      out.push({ level: 'watch', key: 'version-floor-held', subject: floor.platform, text: `The lowest ${os} version that may still sync waits at ${floor.minVersion}: build ${floor.heldBy} needs ${os} ${floor.heldOs ?? '?'}, and the builds below it ${floor.floorOs ?? '?'}, so ${phones} on an older ${os} could not update. Once few of them are left, raise server_config.min_version_${floor.platform} to ${floor.heldBy} in a migration, and it rises by itself again from there.` });
    }
    const next = floor.nextMinVersion ? versionNumbers(floor.nextMinVersion) : null;
    const at = floor.nextMinAt ? Date.parse(floor.nextMinAt) : NaN;
    if (!next || !Number.isFinite(at) || at - now > FLOOR_NOTICE_MS) continue;
    const behind = f.builds.filter((b) => b.platform === floor.platform).filter((b) => {
      const v = versionNumbers(b.version);
      return v !== null && olderThan(v, next);
    }).reduce((s, b) => s + b.week, 0);
    if (behind > 0) {
      out.push({ level: 'watch', key: 'version-floor-soon', subject: floor.platform, text: `${plural(behind, 'install')} heard from this week run an ${os} version below ${floor.nextMinVersion}, which becomes the lowest that may still sync on ${new Date(at).toISOString().slice(0, 10)}: from their third day online after that, they receive nothing new from their team until they update.` });
    }
  }
  return out;
}

/** diag.ops_quiet_accounts(): `count` and `accounts` leave out the accounts a person marked not an issue. */
export interface QuietAccounts {
  count: number; markedCount: number;
  accounts: { profile: string; quiet: number; reporting: number; devices: Record<string, number>; lastSeen: string }[];
  marked: { profile: string; quiet: number; by: string; at: string }[];
}

const quietAccountsOf = (row: QuietAccounts): QuietAccounts => ({ ...row, count: num(row.count), markedCount: num(row.markedCount) });

/**
 * Counted by the database every 10 minutes (diag.ops_cache_fill, decisions.md
 * 257), with the stuck phones read at once; `countedAt` says when.
 */
export const FLEET_SQL = `select diag.ops_cached('fleet') as v`;

/** A crash on more than this share of an update's installs is a reason to roll it back. */
export const CRASH_ROLLBACK_SHARE = 0.02;

/** A language's first download over this, without the wait for a connection, is slow (diag.ops_fleet counts them as `slow`). */
const FIRST_DOWNLOAD_SLOW_MS = 15 * 60_000;

export function fleetAlerts(f: Fleet, reducer = REDUCER_VERSION, now = Date.now()): Alert[] {
  const out: Alert[] = [];
  const [latest, before] = f.updates.filter((u) => u.channel !== 'web');
  const crashFree = (u: Fleet['updates'][number]) => (u.installs ? 1 - u.crashed / u.installs : 1);
  if (latest && latest.installs >= 20 && 1 - crashFree(latest) >= CRASH_ROLLBACK_SHARE
    && (!before || crashFree(latest) < crashFree(before))) {
    out.push({ level: 'urgent', key: 'update-crashes', subject: latest.update, text: `Update ${latest.update} crashed on ${plural(latest.crashed, 'install')} of ${latest.installs} (${((1 - crashFree(latest)) * 100).toFixed(1)}%)${before ? `, against ${((1 - crashFree(before)) * 100).toFixed(1)}% for ${before.update}` : ''}. Consider rolling it back on EAS.` });
  }
  const old = f.versions.filter((v) => v.reducer !== null && Number(v.reducer) < reducer).reduce((s, v) => s + v.installs, 0);
  if (old > 0) out.push({ level: 'watch', key: 'old-reducer', text: `${plural(old, 'install')} heard from this week still run an older reducer than ${reducer}: they need a store update.` });
  const lost = f.stuck.filter((s) => num(s.lostRecordings) > 0).length;
  if (lost > 0) out.push({ level: 'urgent', key: 'stuck-lost-recordings', watchKey: 'device:lostRecordings', text: `${plural(lost, 'install')} lost recordings before sending them (Stuck phones).` });
  if (f.quiet && f.quiet.count >= 5) out.push({ level: 'watch', key: 'phones-quiet', text: `${plural(f.quiet.count, 'install')} sent no diagnostics for 3 days while their work still arrives: diagnostics off, or delivery broken (Silent phones).` });
  const recent = f.toMap.filter((d) => d.kind === 'open').slice(-1)[0];
  // The time is the download alone: a phone that opens a language with no connection waits, and that wait is not a slow download.
  if (recent && recent.count >= 5 && num(recent.p95Ms) > FIRST_DOWNLOAD_SLOW_MS) {
    const slow = Math.max(1, num(recent.slow));
    out.push({ level: 'watch', key: 'first-download-slow', text: `${slow} of ${recent.count} first downloads of a language took over ${FIRST_DOWNLOAD_SLOW_MS / 60_000} minutes on ${recent.day}, without the time a phone waited with no connection.` });
  }
  out.push(...floorAlerts(f, now));
  return out;
}

// ---- sync and data safety ---------------------------------------------------------------------

export interface Safety {
  rejected: { day: string; rejected: number; installs: number; notMember: number; notAllowed: number; notListed: number; invalid: number; clockAhead: number; other: number }[];
  arrivals: { day: string; sampled: number; newEvents: number; p50Ms: number | null; p95Ms: number | null; maxMs: number | null; futureStamped: number; futureInstalls: number }[];
  canary: { at: string; outcome: string; languages: number; mismatched: number; errorClass: string | null; org: string | null; stream: string | null }[];
  pipeline: Pipeline | null;
  copies: SnapshotCopies | null;
}

/** How many copies of each language's snapshot the server holds: `diag.ops_snapshot_copies` (decisions.md 88, 204). */
interface SnapshotCopies {
  total: { snapshots: number; languages: number; versions: number; pieces: number; chars: number };
  byVersion: { reducer: number; languages: number; snapshots: number; pieces: number; chars: number; newestAt: string; oldestAt: string }[];
  languages: { orgId: string; languageId: string; name: string | null; versions: number; snapshots: number; chars: number; perVersion: { reducer: number; snapshots: number }[] }[];
}

/** A language whose stream is past its projection mark (diag.ops_pipeline). */
export interface LagRow {
  orgId: string; languageId: string; name: string | null; head: number; projectedSeq: number; behind: number; projectedAt: string | null;
  /** When the oldest event the pass has not projected arrived. Absent before migration 20261118051742_projection_passes_since.sql. */
  waitingSince?: string | null;
  /** Projection passes that started after that and have ended. Absent before the same migration. */
  passesSince?: number;
  /** That many passes left it behind (`leftBehind`), for the page. */
  left?: boolean;
}

/**
 * How many projection passes must leave a language behind before it is a
 * line. A language behind the pass is normal for one pass: the pass runs
 * every five minutes, and an import can append a thousand events between
 * two of them (Bhujel, 2026-11-18: 988 events, projected within six minutes).
 * A pass that started after a language's oldest waiting event arrived, and
 * ended without it, left it behind. One alone can be a pass a deploy
 * stopped, or an append that committed as the pass began, so it takes two.
 */
const PASSES_LEFT_BEHIND = 2;

/** Did the projection passes leave this language behind, rather than not reach it yet? */
const leftBehind = (l: LagRow): boolean => num(l.passesSince) >= PASSES_LEFT_BEHIND;

export interface Pipeline {
  lagging: number;
  lag: LagRow[];
  snapshots: { overdue: number; oldReducer: number; noCut: number; worst: { orgId: string; languageId: string; name: string | null; behind: number; ageMinutes: number | null }[] };
  largest: { orgId: string; languageId: string; name: string | null; events: number; snapshotBytes: number | null }[];
}

const REJECTED_SQL = `select coalesce(jsonb_agg(to_jsonb(x) order by x.day), '[]'::jsonb) as v from (
  select to_char(date_trunc('day', received_at), 'YYYY-MM-DD') as day, sum((n->>'rejected')::numeric) as rejected,
         count(distinct install_id) as installs,
         coalesce(sum((n->>'rejNotMember')::numeric), 0) as "notMember", coalesce(sum((n->>'rejNotAllowed')::numeric), 0) as "notAllowed",
         coalesce(sum((n->>'rejNotListed')::numeric), 0) as "notListed", coalesce(sum((n->>'rejInvalid')::numeric), 0) as invalid,
         coalesce(sum((n->>'rejClockAhead')::numeric), 0) as "clockAhead", coalesce(sum((n->>'rejOther')::numeric), 0) as other
  from diag.records where kind = 'sync' and received_at > now() - interval '7 days' and (n->>'rejected')::numeric > 0
  group by 1) x`;

/**
 * The projection pass's sample of what arrived since its last run
 * (server/arrivals.ts), by day. Only runs that took the sample count: a day
 * before it began is left out rather than shown as no events.
 */
const ARRIVALS_SQL = `select coalesce(jsonb_agg(to_jsonb(x) order by x.day), '[]'::jsonb) as v from (
  select to_char(date_trunc('day', started_at), 'YYYY-MM-DD') as day,
         coalesce(sum((n->>'arrivalsSampled')::numeric), 0) as sampled, coalesce(sum((n->>'newEvents')::numeric), 0) as "newEvents",
         max((n->>'maxUploadDelayP50Ms')::numeric) as "p50Ms", max((n->>'maxUploadDelayP95Ms')::numeric) as "p95Ms",
         max((n->>'maxUploadDelayMs')::numeric) as "maxMs",
         coalesce(sum((n->>'futureStamped')::numeric), 0) as "futureStamped", coalesce(sum((n->>'futureStampedInstalls')::numeric), 0) as "futureInstalls"
  from diag.job_runs where job = 'projection' and n ? 'newEvents' and started_at > now() - interval '7 days' group by 1) x`;

const CANARY_SQL = `select coalesce(jsonb_agg(jsonb_build_object('at', started_at, 'outcome', outcome,
    'languages', coalesce((n->>'languages')::numeric, 0), 'mismatched', coalesce((n->>'mismatched')::numeric, 0),
    'errorClass', error_class, 'org', org_id, 'stream', stream_id) order by started_at desc), '[]'::jsonb) as v
  from (select * from diag.job_runs where job = 'fold_canary' order by started_at desc limit 14) c`;

export function safetyAlerts(s: Safety): Alert[] {
  const out: Alert[] = [];
  const today = s.rejected.slice(-1)[0];
  if (today && today.invalid > 0) out.push({ level: 'urgent', key: 'events-invalid', text: `The server refused ${plural(today.invalid, 'event')} as invalid on ${today.day}: a phone wrote work the server's rules do not accept, so it may never arrive.` });
  if (today && today.installs >= 3 && today.rejected > today.invalid) {
    out.push({ level: 'watch', key: 'work-refused', text: `Work was refused from ${plural(today.installs, 'install')} on ${today.day} (${today.rejected} events: ${[['not a member', today.notMember], ['not allowed', today.notAllowed], ['clock ahead', today.clockAhead], ['not listed', today.notListed], ['other', today.other]].filter(([, n]) => Number(n) > 0).map(([w, n]) => `${w} ${n}`).join(', ')}).` });
  }
  const mismatch = s.canary.find((c) => c.mismatched > 0 || c.errorClass === 'mismatch');
  if (mismatch && s.canary[0] === mismatch) out.push({ level: 'urgent', key: 'fold-canary-mismatch', text: `The fold canary found a language whose fresh fold differs from its stored snapshot (${mismatch.stream ?? 'unnamed'} in ${mismatch.org ?? '?'}). Snapshots or the fold may depend on order.` });
  const arrivals = s.arrivals.slice(-1)[0];
  if (arrivals && num(arrivals.p95Ms) > 24 * 3_600_000 && arrivals.sampled >= 100) {
    out.push({ level: 'watch', key: 'upload-delay', text: `One in twenty events arriving on ${arrivals.day} was made over a day earlier (p95 upload delay ${Math.round(num(arrivals.p95Ms) / 3_600_000)} h).` });
  }
  if (arrivals && arrivals.futureInstalls > 0) out.push({ level: 'watch', key: 'clock-ahead', text: `${plural(arrivals.futureStamped, 'event')} from ${plural(arrivals.futureInstalls, 'install')} were stamped more than 5 minutes ahead of the server's clock on ${arrivals.day}.` });
  const p = s.pipeline;
  if (p) {
    // In the order the database gives them: the most passes first, then the most events.
    const left = p.lag.filter(leftBehind);
    if (left.length) out.push({ level: 'watch', key: 'projection-lag', text: `${plural(left.length, 'language')} still ${left.length === 1 ? 'waits' : 'wait'} after ${PASSES_LEFT_BEHIND} or more projection passes (longest: ${left[0]!.name ?? left[0]!.languageId}, ${plural(num(left[0]!.passesSince), 'pass', 'passes')}, ${plural(left[0]!.behind, 'event')} behind).` });
    if (p.snapshots.overdue >= 5) out.push({ level: 'watch', key: 'snapshots-overdue', text: `${plural(p.snapshots.overdue, 'language')} have a snapshot older than decision 88 allows.` });
    if (p.snapshots.oldReducer > 0) out.push({ level: 'watch', key: 'snapshots-old-reducer', text: `${plural(p.snapshots.oldReducer, 'language')} have no snapshot from the current reducer yet.` });
  }
  return out;
}

// ---- nearby sync ------------------------------------------------------------------------------

/**
 * diag.ops_nearby() (20261124110000_ops_nearby.sql): the phones' nearby records that arrived in
 * the last 7 days, across every organization, and the organizations with a nearby feature on.
 * Counts and codes, organizations by name, never a language, a person or who met whom (decision
 * 235, as amended 2026-11-24).
 */
/**
 * What rooms cost the battery (2026-11-30, docs/decisions/2026-11-30-share-nearby-records-the-battery.md): the percent
 * used and the seconds run by rooms on battery at both ends, and how many rooms were on battery or on power at either.
 * Absent from a database before the migration that sums them.
 */
interface NearbyBattery {
  batteryUsed: number; batterySec: number; onBattery: number; plugged: number;
}

export interface Nearby {
  installs: number;
  screen: { rooms: number; installs: number; heardAny: number; met: number; sessions: number; done: number; greets: number } & Partial<NearbyBattery>;
  open: {
    runs: number; installs: number; met: number; sessions: number; done: number; openMin: number; pauseMin: number; scanMin: number; syncMin: number;
    events: number; files: number; viaDirect: number;
  } & Partial<NearbyBattery>;
  /** Sessions that did not finish, by `end` or `end:bye`. */
  unfinished: Record<string, number>;
  /** Why this phone turned a phone away: window, revoked, org, expired, pass-expired, other. */
  refusals: Record<string, number>;
  links: Record<string, number>;
  /** Teammates' work a phone carried to the server. */
  deliver: { times: number; installs: number; sent: number; taken: number; refused: number; farAhead: number; keyRefused: number };
  /** The last day: installs whose Find failed for a fault (diag.ops_nearby_fault_codes), installs by every Find code, and carried work refused as stamped ahead. */
  day: { findFaultInstalls: number; findCodes: Record<string, number>; farAhead: number; farAheadInstalls: number };
  revoked: { orgId: string; name: string | null; refusals: number; installs: number; lastAt: string }[];
  orgs: { orgId: string; name: string | null; nearby: boolean; join: boolean; open: boolean; installs: number; rooms: number; runs: number; met: number; revoked: number; lastAt: string | null }[];
}

/** Installs whose Find failed for a fault in one day before it is a line: one phone is a field report (npm run diag), several a release. */
export const NEARBY_FIND_FAILING_INSTALLS = 3;

/**
 * Nearby sync's lines (docs/ops-dashboard-plan.md 5.4): only what a person acts on, never a radio
 * link that dropped (decision 235). Find failing on several phones at once, as a release might
 * break it; work a phone carried for a teammate refused as stamped ahead, which waits until its
 * author's own phone reaches the server; and a phone whose key was revoked trying to share with a
 * team, which is for a person to raise with the organization.
 */
export function nearbyAlerts(d: Nearby): Alert[] {
  const out: Alert[] = [];
  const day = d.day;
  if (num(day.findFaultInstalls) >= NEARBY_FIND_FAILING_INSTALLS) {
    const codes = Object.entries(day.findCodes ?? {}).sort((a, b) => num(b[1]) - num(a[1])).map(([code, n]) => `${code} on ${plural(num(n), 'install')}`).join(', ');
    out.push({ level: 'problem', key: 'nearby-find-failing', text: `Share nearby could not start finding phones on ${plural(num(day.findFaultInstalls), 'install')} in the last day (${codes}). A release or a phone maker's change may have broken Find: the codes say where, and npm run diag -- nearby names the organizations.` });
  }
  if (num(day.farAhead) > 0) {
    out.push({ level: 'watch', key: 'nearby-carried-ahead', text: `${plural(num(day.farAhead), 'event')} a phone carried to the server for a teammate ${num(day.farAhead) === 1 ? 'was' : 'were'} refused in the last day as stamped too far ahead, from ${plural(num(day.farAheadInstalls), 'install')}. The author's clock is wrong: that work waits until the author's own phone reaches the server.` });
  }
  for (const r of d.revoked ?? []) {
    out.push({ level: 'watch', key: 'nearby-revoked-near', subject: r.orgId, text: `A phone whose key was revoked tried to share with ${r.name ?? r.orgId}'s phones ${plural(num(r.refusals), 'time')} this week, and was turned away. Ask the organization whether that phone is lost or its member was removed, and whether the team knows.` });
  }
  return out;
}

// ---- uploads ----------------------------------------------------------------------------------

/**
 * diag.ops_uploads() (20261211194500_ops_uploads.sql): recordings and files from every organization
 * and language, from the LangQuest Next app and from LangQuest v2 through the v2 import, counted
 * every 10 minutes (docs/decisions/2026-12-11-ops-dashboard-uploads-page.md). Days are UTC.
 * Organizations and languages by name; people only as a count.
 */
export interface UploadDay {
  day: string; arrived: number; app: number; recorded: number; files: number; bytes: number;
  /** Recorded on that day in the LangQuest Next app. Absent before migration 20261216053000_ops_uploads_by_source.sql. */
  recordedApp?: number;
}
export interface UploadLanguage {
  orgId: string; org: string | null; languageId: string; name: string | null;
  /** Recordings from the LangQuest Next app, and from v2 through the import. */
  app: boolean; v2: boolean;
  /** Arrived in the last 7 days, and a week of the 4 before on average. */
  w0: number; avg4: number;
  lastArrivedAt: string | null; lastMadeAt: string | null;
  /** People who added a recording in the last 7 days. */
  people: number;
  /** Arrived, a week each, the oldest first: 8 weeks ending today. */
  weeks: number[];
  /** Recorded, a day each, the oldest first: 42 days ending today. */
  recorded: number[];
  /** Arrived, a day each, the oldest first: 56 days ending today. Absent before migration 20261215233000_ops_uploads_arrived_days.sql. */
  arrivedDays?: number[];
  /** Arrived from the LangQuest Next app, a day each, as arrivedDays; only for a language the app sent to. Absent before migration 20261216053000_ops_uploads_by_source.sql. */
  appDays?: number[];
  /** Recorded in the last 42 days, by the hour of the day (UTC). */
  hours: number[];
}
export interface Uploads {
  countedAt: string | null;
  /** Events the count has not reached yet: the first runs count the whole log. */
  behind: number;
  days: UploadDay[];
  week: { arrived: number; prior4: number; app: number; files: number; bytes: number; people: number; peopleApp: number; languages: number; orgs: number; languagesAll: number; orgsAll: number };
  /** Recordings that arrived in the last 28 days, by how many days after they were made: 0, 1 (1-2), 3 (3-6), 7 (7-13), 14 (14 or more). */
  lag: Record<string, number>;
  langs: UploadLanguage[];
}

/** A language's usual week, in recordings, before the page marks a fall to under half of it: smaller ones come and go. */
export const UPLOADS_USUAL_WEEK = 100;
/** Events the count may still have to reach before the page says its numbers are not whole yet. */
export const UPLOADS_BEHIND = 50000;

// ---- people and organizations -----------------------------------------------------------------

interface People {
  accounts: { total: number; suspended: number; managed: number; newByDay: { day: string; n: number }[] };
  activeProfiles: { day: number; week: number };
  orgs: { total: number; newByWeek: { week: string; n: number }[] | null };
  languages: { total: number; newByWeek: { week: string; n: number }[] | null };
  joining: { pendingRequests: number; oldestRequestAt: string | null; invitesByDay: { day: string; issued: number; redeemed: number }[] };
  globalViewers: { active: number; revoked: number; signedInAal2: number };
}

interface OrgRow { orgId: string; name: string | null; members: number; languages: number; events: number; lastProjectedAt: string | null; pendingRequests: number }

const EVENTS_BY_DAY_SQL = `select coalesce(jsonb_agg(to_jsonb(x) order by x.day), '[]'::jsonb) as v from (
  select to_char(date_trunc('day', started_at), 'YYYY-MM-DD') as day, coalesce(sum((n->>'newEvents')::numeric), 0) as events
  from diag.job_runs where job = 'projection' and n ? 'newEvents' and started_at > now() - interval '14 days' group by 1) x`;

function peopleAlerts(p: People): Alert[] {
  const out: Alert[] = [];
  const hours = p.joining.oldestRequestAt ? (Date.now() - Date.parse(p.joining.oldestRequestAt)) / 3_600_000 : 0;
  if (p.joining.pendingRequests > 0 && hours >= 72) out.push({ level: 'watch', key: 'join-requests-waiting', ...many(p.joining.pendingRequests), text: `${plural(p.joining.pendingRequests, 'join request')} waiting, the oldest for ${Math.round(hours / 24)} days.` });
  return out;
}

// ---- the server: cron, database detail, push, the app Worker, integrations ---------------------

interface Cron { jobs: { jobname: string; schedule: string; active: boolean; runs24h: number; failures24h: number; lastRunAt: string | null; lastStatus: string | null }[] }
/** A query or transaction now: whose, never its text (migration 20261026160000_ops_database_who). */
interface Activity {
  seconds: number; role: string | null; client: string | null; kind: string;
  /** The query's wait (`Lock` is blocked by another), or the transaction's state (`idle in transaction`). */
  waitingOn?: string | null; state?: string | null;
}
export interface DbDetail {
  bytes: number; connections: number; longestQueryS: number | null; oldestXactS: number | null;
  /** Whose the two above are; absent before migration 20261026160000. */
  longestQuery?: Activity | null; oldestXact?: Activity | null;
  /** Background work left out of them (Supabase's own, always running), by kind. */
  background?: { kind: string; n: number; seconds: number | null }[];
  tables: { name: string; bytes: number; rows: number; deadRatio: number | null }[];
  indexes: { name: string; table: string; bytes: number }[];
}
interface Push {
  /** Waiting for a recipient with a push token: what push delivery should send. */
  pending: number; oldestPendingAt: string | null;
  /** Waiting for a recipient with no push token: never pushed, only in their Inbox (migration 20261023160000). Absent before it. */
  inboxOnly?: number;
  errors24h: { code: string; n: number }[]; tokens: number; membersWithoutToken: number;
  /** When notifications last went, last arrived on a phone and last failed, and how many failed since. Absent before migration 20261231200000_dashboard_numbers.sql. */
  sends?: { lastSentAt: string | null; lastArrivedAt: string | null; lastFailedAt: string | null; failedSince: number };
  runs: Record<string, number>;
}
interface Integrations {
  tokens: { total: number; createdWeek: number; byScope: { scope: string; n: number }[] };
  deviceGrants: { pending: number; createdWeek: number; approvedWeek: number };
  webhooks: { active: number; disabled: { reason: string | null; n: number }[] };
  reviewLinks: { active: number; createdWeek: number };
  dispatch: Record<string, number>;
  api: { agentApi: number; mcp: number; errors: number };
}

/** The app Worker's request tally over a day (apps/web/worker/requestTally.ts), summed by diag.totals. */
const TOTALS_SQL = `select coalesce(diag.totals(array_agg(n)), '{}'::jsonb) as v from diag.job_runs where job = $1 and started_at > now() - interval '1 day'`;

const ROUTES = ['reports', 'blobs_get', 'blobs_put', 'blob_access', 'r2_put', 'record_blob', 'agent_api', 'agent_list', 'mcp', 'device', 'links', 'nearby', 'tutorials', 'webhook', 'jobs', 'bible', 'bible_brain', 'reads', 'ops', 'other'] as const;

interface RouteRow { route: string; requests: number; s4xx: number; s5xx: number; s429: number; lt100ms: number; lt1s: number; lt10s: number; over10s: number }

/** The tally's flat keys (`reports_2xx`, `reports_lt1s`) as one row per route that saw requests. */
export function routeRows(totals: Record<string, number>): RouteRow[] {
  const get = (route: string, key: string) => num(totals[`${route}_${key}`]);
  return ROUTES.map((route) => ({
    route,
    requests: get(route, '2xx') + get(route, '3xx') + get(route, '4xx') + get(route, '5xx'),
    s4xx: get(route, '4xx'), s5xx: get(route, '5xx'), s429: get(route, '429'),
    lt100ms: get(route, 'lt100ms'), lt1s: get(route, 'lt1s'), lt10s: get(route, 'lt10s'), over10s: get(route, 'over10s')
  })).filter((r) => r.requests > 0);
}

/**
 * Routes whose time is no sign that the app is slow: their failures still warn, their time does not.
 * `agent_list`, a page of a language's passages: a partner paging through every language of its
 * organization makes the organization's Durable Object open each language from its own storage,
 * 2 to 19 s a page in the nightly bulk read of 2026-11-17 (making it faster: LAN-292).
 * `jobs`, the doors only the team's GitHub workflows use: the watch's read waits for this dashboard's whole
 * answer, as `ops` does, 7 to 20 s since 2026-11-17 (LAN-328). Its time shows as the `user_issue_watch` job run.
 * `bible_brain`, a Bible request that waited on Bible Brain, an outside service: 1.3 to 2.3 s for a Bible list
 * or a Bible's details not yet in our cache, 0.17 to 0.32 s from it (2026-12-12 and 2026-12-15). `bible`, the answers from our
 * cache, still warns when slow (LAN-382).
 * `reads`, the agent team's read gate: a log read waits on the provider it asks, up to 20 s (LAN-327).
 */
const SLOW_BY_DESIGN: ReadonlySet<string> = new Set(['agent_list', 'jobs', 'bible_brain', 'reads']);

export function workerAlerts(rows: RouteRow[]): Alert[] {
  const out: Alert[] = [];
  // The ops dashboard's own route waits on the providers it asks (Cloudflare, Supabase, Expo): slow by design, and not the app's.
  for (const r of rows.filter((x) => x.route !== 'ops')) {
    const timed = r.lt100ms + r.lt1s + r.lt10s + r.over10s;
    if (!SLOW_BY_DESIGN.has(r.route) && timed >= 50 && (r.lt10s + r.over10s) / timed >= 0.05) {
      out.push({ level: 'watch', key: 'route-slow', subject: r.route, text: `${r.route}: ${(((r.lt10s + r.over10s) / timed) * 100).toFixed(1)}% of ${timed} timed requests took a second or more in the last day.` });
    }
    if (r.requests >= 50 && r.s5xx / r.requests >= 0.02) out.push({ level: 'problem', key: 'route-5xx', subject: r.route, watchKey: `worker:${r.route}:5xx`, text: `${r.route}: ${r.s5xx} of ${r.requests} requests failed on the server in the last day.` });
  }
  return out;
}

function cronAlerts(c: Cron): Alert[] {
  return c.jobs.filter((j) => j.active && j.failures24h > 0)
    .map((j): Alert => ({ level: j.failures24h >= 3 ? 'problem' : 'watch', key: 'pg-cron-failed', subject: j.jobname, text: `pg_cron job ${j.jobname} failed ${plural(j.failures24h, 'time')} in the last day.` }));
}

/** Whose a query or transaction is, as the page says it: `authenticator (PostgREST 14.5)`. */
const whose = (a: Activity | null | undefined): string =>
  a ? `${a.role ?? 'an unknown role'}${a.client ? ` (${a.client})` : ''}` : '';

/** A transaction open longer than this, or a query running longer, is a line; the Database pictures draw each against it (pageMeters.ts). */
export const LONG_XACT_S = 3600;
export const LONG_QUERY_S = 300;
/** A table with this share of dead rows, of at least this many rows, is a line. */
export const DEAD_ROWS_SHARE = 0.3;
export const DEAD_ROWS_MIN = 10_000;
/**
 * Tables that a job fills and then empties all at once. The snapshot job stages a cut's rows in
 * public.snapshot_units_staged and deletes them all when the cut ends (put_snapshot), so from that
 * moment until the next autovacuum round, about a minute later, every row is dead. That is normal,
 * not "autovacuum is behind": production showed a vacuum about a minute after each cut (LAN-313).
 * The dead-rows line leaves these tables out; a queue that vacuum stopped cleaning still shows as
 * a table that grows, among the largest tables.
 */
export const QUEUE_TABLES: readonly string[] = ['public.snapshot_units_staged'];
/** Whether a table's dead rows are a line (the Database pictures draw the same rule, pageMeters.ts). */
const deadRowsLine = (t: DbDetail['tables'][number]): boolean =>
  num(t.deadRatio) >= DEAD_ROWS_SHARE && t.rows >= DEAD_ROWS_MIN && !QUEUE_TABLES.includes(t.name);

export function dbDetailAlerts(d: DbDetail): Alert[] {
  const out: Alert[] = [];
  if (num(d.oldestXactS) > LONG_XACT_S) {
    const x = d.oldestXact;
    out.push({ level: 'watch', key: 'long-transaction', text: `A database transaction${x ? ` by ${whose(x)}` : ''}${x?.state && x.state !== 'active' ? `, ${x.state},` : ''} has been open for ${Math.round(num(d.oldestXactS) / 60)} minutes: it holds back vacuum.` });
  }
  if (num(d.longestQueryS) > LONG_QUERY_S) {
    const q = d.longestQuery;
    out.push({ level: 'watch', key: 'long-query', text: `A query${q ? ` by ${whose(q)}` : ''} has been running for ${Math.round(num(d.longestQueryS) / 60)} minutes${q?.waitingOn === 'Lock' ? ', blocked by a lock' : ''}.` });
  }
  for (const t of d.tables) if (deadRowsLine(t)) out.push({ level: 'watch', key: 'dead-rows', subject: t.name, text: `${t.name} is ${Math.round(num(t.deadRatio) * 100)}% dead rows: autovacuum is behind.` });
  return out;
}

function pushAlerts(p: Push): Alert[] {
  const out: Alert[] = [];
  const hours = p.oldestPendingAt ? (Date.now() - Date.parse(p.oldestPendingAt)) / 3_600_000 : 0;
  if (p.pending > 0 && hours >= 1) out.push({ level: 'problem', key: 'push-waiting', text: `${plural(p.pending, 'notification')} waiting to be pushed, the oldest for ${Math.round(hours)} h.` });
  const errors = p.errors24h.reduce((s, e) => s + e.n, 0);
  if (errors >= 20) out.push({ level: 'watch', key: 'push-errors', text: `Pushes failed ${errors} times in the last day (${p.errors24h.slice(0, 3).map((e) => `${e.code} ${e.n}`).join(', ')}).` });
  return out;
}

function integrationAlerts(i: Integrations): Alert[] {
  const out: Alert[] = [];
  const disabled = i.webhooks.disabled.reduce((s, d) => s + d.n, 0);
  if (disabled > 0) out.push({ level: 'watch', key: 'webhooks-off', ...many(disabled), text: `${plural(disabled, 'webhook')} switched off (${i.webhooks.disabled.map((d) => `${d.reason ?? 'no reason'} ${d.n}`).join(', ')}).` });
  if (num(i.dispatch.failed) >= 10) out.push({ level: 'watch', key: 'webhook-failures', text: `Webhook deliveries failed ${num(i.dispatch.failed)} times in the last day.` });
  return out;
}

// ---- support's queue, security and limits -----------------------------------------------------

export interface Support {
  reports: { open: number; oldestAt: string | null; staffOnly: number; resolvedWeek: number };
  suspended: { total: number; week: number };
  deletions: { week: string; n: number }[];
  /** Null when it could not be read (before migration 20261026120000). */
  feedbackOpen: { open: number; oldestAt: string | null } | null;
  /** What staff did from the page (ops.actions, decisions.md 162). */
  actions: { at: string; profileId: string; action: string; target: string; result: string; detail: string | null }[];
  /**
   * Organizations asking for a blue check, and the last month's decisions (decisions.md 173): names and domains only,
   * the confirmed address shown as its domain (decision 39). Null when it could not be read (before migration 20261027000000).
   */
  verifications: VerificationRow[] | null;
  /**
   * Languages someone asked to add to the language list, pending until staff decide, and the last month's answers
   * (docs/languoids.md): the language and how many organization languages link to it, never who asked. Missing before
   * migration 20261208231500.
   */
  languageRequests?: LanguageRequestRow[] | null;
  /**
   * Organizations that sent their own files for the LangQuest team to bring in, open or ended in the last 30 days
   * (docs/own-content.md): the organization, its words and ours, never who by name. Missing before migration 20261229001500.
   */
  contentRequests?: ContentRequestRow[] | null;
  /** What the assistant of Bring in our own content cost each organization today, in dollars (docs/own-content.md). Missing before migration 20261229040000. */
  assistant?: AssistantUse | null;
}

/** From this share of its limit an organization is near it: the app's bar turns amber there too (apps/mobile/src/ownContent/assistantModel.ts). */
export const ASSISTANT_NEAR = 0.8;

export interface AssistantUse {
  limit: number; again: string;
  /** Answers that failed today, by kind: the service's status, `timeout`, `rules`. */
  faults: Record<string, number>;
  orgs: { orgId: string; orgName: string | null; used: number; limit: number; month: number; answers: number; own: boolean }[];
}

export interface ContentRequestRow {
  id: string; orgId: string; orgName: string | null; what: string; files: number; bytes: number; status: 'sent' | 'making' | 'ready' | 'done' | 'closed';
  dueOn: string; sentAt: string; endedAt: string | null; hasRules: boolean; filesGone: boolean;
  messages: { fromTeam: boolean; body: string; step: string | null; dueOn: string | null; answers: string[]; at: string }[];
}

interface LanguageRequestRow {
  id: string; name: string; otherNames: string[]; place: string; country: string | null; links: number;
  status: 'waiting' | 'added' | 'found' | 'declined'; createdAt: string; decidedAt: string | null; languoidCode: string | null; foundCode: string | null;
}

interface VerificationRow {
  id: string; orgId: string; orgName: string | null; domain: string; emailDomain: string;
  status: 'waiting' | 'granted' | 'declined'; createdAt: string; confirmedAt: string | null; decidedAt: string | null; verified: boolean;
}

/** The Terms of Use promise action on a report within 24 hours (decision 48); this leaves time to act. */
export const REPORT_DUE_HOURS = 20;

export function supportAlerts(s: Support, now = Date.now()): Alert[] {
  const out: Alert[] = [];
  const hours = s.reports.oldestAt ? (now - Date.parse(s.reports.oldestAt)) / 3_600_000 : 0;
  const waiting = (s.verifications ?? []).filter((v) => v.status === 'waiting').length;
  if (waiting) out.push({ level: 'watch', key: 'blue-check-waiting', ...many(waiting), text: `${plural(waiting, 'organization')} waiting for a blue check (Support, Blue check requests).` });
  const languages = (s.languageRequests ?? []).filter((r) => r.status === 'waiting').length;
  if (languages) out.push({ level: 'watch', key: 'language-request-waiting', ...many(languages), text: `${plural(languages, 'pending language')} waiting for a check (Support, Language requests).` });
  // Ours to do: a request with no answer, one past its day, and one whose last words are the organization's.
  const asked = (s.contentRequests ?? []).filter((r) => !r.endedAt);
  const late = asked.filter((r) => (r.status === 'sent' || r.status === 'making') && now > Date.parse(`${r.dueOn}T23:59:59Z`)).length;
  const waits = asked.filter((r) => r.status === 'sent' || r.messages.at(-1)?.fromTeam === false).length;
  if (late) out.push({ level: 'problem', key: 'content-request-late', ...many(late), text: `${plural(late, 'content request')} past the day we gave the organization (Support, Content requests).` });
  else if (waits) out.push({ level: 'watch', key: 'content-request-waiting', ...many(waits), text: `${plural(waits, 'organization')} waiting for our answer about their content (Support, Content requests).` });
  if (s.assistant) {
    const { faults, orgs } = s.assistant;
    const noKey = num(faults['401']) + num(faults['403']), noMoney = num(faults['402']);
    if (noKey || noMoney) out.push({ level: 'problem', key: 'assistant-key', text: noMoney ? 'The content assistant has no credit left at OpenRouter: add credit there.' : 'OpenRouter refused the key of the content assistant (OPENROUTER_API_KEY).' });
    const near = orgs.filter((o) => num(o.used) >= ASSISTANT_NEAR * num(o.limit) && num(o.used) > 0).length;
    if (near) out.push({ level: 'watch', key: 'assistant-limit', ...many(near), text: `${plural(near, 'organization')} near or at the assistant's limit for today (Support, Assistant use today).` });
  }
  if (s.reports.open > 0 && hours >= REPORT_DUE_HOURS) {
    out.push({ level: 'problem', key: 'content-report-due', text: `A content report has waited ${Math.round(hours)} hours; the Terms promise action within 24 (npm run moderation -- --hosted).` });
  } else if (s.reports.staffOnly > 0) {
    out.push({ level: 'watch', key: 'staff-only-reports', ...many(s.reports.staffOnly), text: `${plural(s.reports.staffOnly, 'open report')} only LangQuest staff can act on (about someone who moderates).` });
  }
  return out;
}

export interface Security {
  globalViewers: People['globalViewers'] | null;
  limits: { v2SignInFailures24h: number; installsAtDiagCap: number; deviceRefused: number; linksRefused: number };
  credentials: { tokensWeek: number; deviceGrantsWeek: number; approvedWeek: number; webhooksDisabled: number } | null;
}

export function securityAlerts(s: Security): Alert[] {
  const out: Alert[] = [];
  if (s.limits.deviceRefused >= 100) out.push({ level: 'watch', key: 'device-code-limit', text: `The device-code rate limit refused ${s.limits.deviceRefused} requests in the last day: someone may be guessing codes.` });
  if (s.limits.linksRefused >= 300) out.push({ level: 'watch', key: 'review-link-limit', text: `The review-link rate limit refused ${s.limits.linksRefused} requests in the last day.` });
  if (s.limits.v2SignInFailures24h >= 100) out.push({ level: 'watch', key: 'v2-sign-in-failures', text: `${s.limits.v2SignInFailures24h} failed v2 sign-ins in the last day.` });
  if (s.limits.installsAtDiagCap > 0) out.push({ level: 'watch', key: 'diag-cap', text: `${plural(s.limits.installsAtDiagCap, 'install')} hit the diagnostics cap today: a loop on the phone, or a flood.` });
  return out;
}

const DELETIONS_SQL = `select coalesce(jsonb_agg(to_jsonb(x) order by x.week), '[]'::jsonb) as v from (
  select to_char(date_trunc('week', started_at), 'YYYY-MM-DD') as week, count(*) as n
  from diag.job_runs where job = 'account_delete' and started_at > now() - interval '8 weeks' group by 1) x`;

/** Feedback not done, and since when (migration 20261026120000_ops_feedback_and_since): diag_reader may not read diag.feedback itself. */
const FEEDBACK_OPEN_SQL = `select diag.ops_feedback_open() as v`;

// ---- tutorial videos on YouTube (decisions.md 180) ---------------------------------------------

export interface Tutorials {
  /** Every app language's channel, connected or not (server/youtube.ts CHANNELS). */
  channels: {
    language: ChannelLanguage; channelId: string; title: string | null; connectedAt: string | null; section: string | null;
    /** Whether the publish job has put its description, language and banner on (server/youtube.ts brandChannel), and why its last try failed. */
    branded: boolean; brandFailed: string | null;
    /** Comments the channel holds for review, as the publish job last counted them; null before it has. */
    held: number | null; videos: number; latestAt: string | null;
  }[];
  /** Each video's newest version not up yet: ready to choose, or chosen and waiting for the job. */
  waiting: {
    tutorial: string; language: string; sha256: string; title: string; playlist: string; seconds: number; madeAt: string;
    chosenAt: string | null; failed: string | null; failedAt: string | null; replaces: string | null;
  }[];
}

interface TutorialsRow {
  channels: { channelId: string; language: string; title: string; connectedAt: string; section: string | null; branded?: boolean; brandFailed?: string | null; held?: number | null }[];
  waiting: Tutorials['waiting'];
  published: { language: string; videos: number; latestAt: string }[];
}

/** One film of the upload order (diag.ops_tutorial_queue); `place` is null when it uses no upload, as a viewer sees no difference. */
export interface UploadPlace { tutorial: string; language: string; sha256: string; place: number | null }

/** Every channel in CHANNELS's order with what the database knows of each. */
export function tutorialsOf(row: TutorialsRow): Tutorials {
  const languages = Object.keys(CHANNELS) as ChannelLanguage[];
  return {
    channels: languages.map((language) => {
      const c = row.channels.find((x) => x.channelId === CHANNELS[language]);
      const p = row.published.find((x) => x.language === language);
      return {
        language, channelId: CHANNELS[language], title: c?.title ?? null, connectedAt: c?.connectedAt ?? null, section: c?.section ?? null,
        branded: c?.branded ?? false, brandFailed: c?.brandFailed ?? null, held: c?.held ?? null, videos: num(p?.videos), latestAt: p?.latestAt ?? null
      };
    }),
    waiting: row.waiting
  };
}

/** Codes that mean a channel must be connected again before its videos can go up. */
const RECONNECT = /^youtube_(invalid_grant|not_connected|unauthorized|forbidden)/;
/** YouTube's limit for the day ended the upload: the film waits its turn, and nothing is wrong with it. */
const DAY_ENDED = /^youtube_(quotaExceeded|dailyLimitExceeded|uploadLimitExceeded)/;
/**
 * A chosen video still not up after this long is stuck when its channel put
 * none up in that time and it should have had its turn: the job put nothing up
 * on any channel, its own upload failed, or YouTube has no film of it, which
 * goes first.
 */
const PUBLISH_DUE_HOURS = 30;
/**
 * A new version of a video that is up waits its turn by its score, which goes
 * by the channel's views, so a channel with few views is passed over for days
 * (docs/decisions/2026-12-28-the-upload-order-is-a-score.md). It is stuck once
 * its channel has put none up for this long: that decision's "Reverse if" is a
 * channel with no upload for weeks.
 */
const QUIET_CHANNEL_DAYS = 14;

export function tutorialAlerts(t: Tutorials, order: UploadPlace[], now = Date.now()): Alert[] {
  const out: Alert[] = [];
  const ready = t.waiting.filter((w) => !w.chosenAt).length;
  if (ready) out.push({ level: 'watch', key: 'videos-ready', ...many(ready), text: `${plural(ready, 'tutorial video')} ready to publish (Tutorial videos).` });
  const reconnect = [...new Set([
    ...t.waiting.filter((w) => w.chosenAt && w.failed && RECONNECT.test(w.failed)).map((w) => w.language),
    ...t.channels.filter((c) => c.brandFailed && RECONNECT.test(c.brandFailed)).map((c) => c.language)
  ])];
  if (reconnect.length) out.push({ level: 'problem', key: 'youtube-refused', ...many(reconnect.length), text: `YouTube refused the ${reconnect.join(', ')} ${reconnect.length === 1 ? 'channel' : 'channels'}: connect again (Tutorial videos).` });
  const due = PUBLISH_DUE_HOURS * 3_600_000;
  const latest = new Map<string, number>(t.channels.map((c) => [c.language, c.latestAt ? Date.parse(c.latestAt) : 0]));
  const uploading = [...latest.values()].some((at) => now - at <= due);
  const film = (v: Omit<UploadPlace, 'place'>) => `${v.tutorial}/${v.language}/${v.sha256}`;
  const noUpload = new Set(order.filter((o) => o.place === null).map(film));
  const stuck = t.waiting.filter((w) => {
    if (!w.chosenAt || now - Date.parse(w.chosenAt) <= due || (w.failed && RECONNECT.test(w.failed)) || noUpload.has(film(w))) return false;
    const waitsItsTurn = uploading && w.replaces !== null && (!w.failed || DAY_ENDED.test(w.failed));
    return now - (latest.get(w.language) ?? 0) > (waitsItsTurn ? QUIET_CHANNEL_DAYS * 24 * 3_600_000 : due);
  }).length;
  const held = t.channels.reduce((n, c) => n + (c.held ?? 0), 0);
  if (held) out.push({ level: 'watch', key: 'comments-held', ...many(held), text: `${plural(held, 'comment')} held for review on YouTube: approve or remove in YouTube Studio (Tutorial videos).` });
  if (stuck) out.push({ level: 'problem', key: 'videos-stuck', ...many(stuck), text: `${plural(stuck, 'tutorial video')} chosen more than ${PUBLISH_DUE_HOURS} hours ago ${stuck === 1 ? 'is' : 'are'} still not on YouTube (Tutorial videos).` });
  return out;
}

const TUTORIALS_MIGRATION = 'Needs migrations 20261028090000_tutorial_videos.sql and 20261228193000_tutorial_upload_score.sql on this database.';

// ---- feedback on the tutorial videos (decisions.md 186) ------------------------------------------

/**
 * What came in about the videos (comments on YouTube, changes merged into
 * main, the team's notes) and what Claude's nightly look suggests doing
 * about it, for a person to accept, edit or reject (server/tutorialFeedback.ts).
 */
export interface Feedback {
  /** Waiting for a person first, then those answered in the last 30 days (at most 300). */
  suggestions: Suggestion[];
  /** Not looked at yet, and those looked at in the last 30 days with nothing to suggest (at most 300), newest first. */
  inputs: FeedbackInput[];
  /** Inputs not looked at yet; suggestions waiting; accepted code changes not in Linear yet. */
  waiting: number; open: number; unfiled: number;
  last: { at: string; sha: string; runUrl: string; looked: number; suggested: number; code: number } | null;
  /** Each video's English title, for a note. */
  videos: { tutorial: string; title: string; about?: string | null }[];
}

export function feedbackOf(row: Feedback): Feedback {
  return { ...row, waiting: num(row.waiting), open: num(row.open), unfiled: num(row.unfiled) };
}

export function feedbackAlerts(f: Feedback): Alert[] {
  const out: Alert[] = [];
  if (f.open) out.push({ level: 'watch', key: 'suggestions-wait', ...many(f.open), text: `${plural(f.open, 'suggestion')} for the tutorial videos ${f.open === 1 ? 'waits' : 'wait'} for a yes or no (Tutorial videos).` });
  if (f.unfiled) out.push({ level: 'watch', key: 'changes-not-filed', ...many(f.unfiled), text: `${plural(f.unfiled, 'accepted code change')} not issues yet (Tutorial videos).` });
  return out;
}

const FEEDBACK_MIGRATION = 'Needs migration 20261029120000_tutorial_feedback.sql on this database.';

// ---- the watch for user issues (decisions.md 202) ------------------------------------------------

/** One Linear issue the watch filed or commented on, or one kind it found already fixed (no issue). */
interface UserIssueRow {
  issue: string | null; issueUrl: string | null; title: string | null; verdict: 'filed' | 'known' | 'fixed';
  /** Its state in Linear as last read, and when it closed there. */
  state: string | null; closedAt: string | null;
  /** The pull request on main that fixed it, and when it merged. */
  fixedBy: number | null; fixedAt: string | null;
  keys: string[]; people: number; firstAt: string; lookedAt: string;
  /**
   * The issue in three lines, as Claude wrote them when the watch filed it (decisions.md 202, amended 2026-11-18):
   * what the person was doing, what goes wrong, and what would fix it. Absent before migration
   * 20261118070000_user_issue_words.sql, and null for an issue filed before it.
   */
  context?: string | null; problem?: string | null; solution?: string | null;
  /** What the records show and what they do not (migration 20261121231500_user_issue_known.sql), or the cause the manager found (withCards). */
  known?: string | null;
  /** The lines are the issue manager's card, written once it knew the cause (withCards), not the watch's first guess. */
  carded?: boolean;
  /** The manager's line "Also found": what else stands between the person and what they expected (withCards). */
  also?: string | null;
}

/**
 * What the watch decided about one kind a dashboard line names (an `ops:` line, a server job, a
 * Worker route): its Linear issue, or noise (docs/decisions/2026-11-17-each-ops-line-has-a-linear-issue.md).
 */
interface UserIssueLine {
  key: string; verdict: 'filed' | 'known' | 'fixed' | 'noise'; issue: string | null; issueUrl: string | null; title: string | null;
  state: string | null; closedAt: string | null; fixedBy: number | null; fixedAt: string | null; lookedAt: string;
}

/**
 * What an admin told Claude to do with an issue from its card, and Claude's answer
 * (docs/decisions/2026-11-18-an-admin-tells-claude-what-to-do-with-a-user-issue.md). Never who wrote it.
 */
interface UserIssueNote {
  at: string; text: string;
  /** waiting: no run took it yet; working: a run has it; answered; stopped: two runs took it and neither answered. */
  state: 'waiting' | 'working' | 'answered' | 'stopped';
  answeredAt: string | null; result: 'changed' | 'answered' | 'none' | null; answer: string | null; pr: number | null; runUrl: string | null;
  /** A developer's Claude thread wrote it: the GitHub login that sent it (migration 20261214223000_thread_notes.sql). */
  thread?: string | null;
  /** Claude's look at the tutorial films wrote it: a fault of the app that a film shows (migration 20261223010000_film_faults_to_the_app_team.sql). */
  claude?: boolean;
}

/**
 * The agent team's record of one issue's fix (docs/agent-team.md, server/userIssues.ts FixRecord): what the
 * gate decided and why, the team's reasoning in its own words, and which problems sent from help mode among
 * the issue's kinds came with a screenshot or a picture (the page asks for each file by its id).
 */
/**
 * diag.ops_user_issue_plans(): what Claude does next on an issue whose cause it did not prove yet, and when the
 * watch hands it back (docs/agent-team.md "When the cause is not proven yet"). Absent before migration
 * 20261121235200_user_issue_plans.sql.
 */
/** One issue in the order the fix team takes them (server/userIssues.ts OrderedIssue). */
/**
 * One check of an item after a merge, or an admin's "is it still a problem?" (migration 20261216003000_ops_merge_checks.sql):
 * finding null while it waits for its proof.
 */
export interface MergeCheck {
  pr: number | null; mergedAt: string | null; finding: 'fixed' | 'gone' | 'still' | 'wait' | 'not' | 'unproven' | 'closed' | null;
  proof: string | null; missing: string | null; foundPr: number | null; checkAt: string | null; tries: number; firstAt: string; at: string; runUrl: string | null;
}

interface UserIssueOrdered { issue: string; from: 'plan' | 'research' | 'untried' | 'again'; /** A person sent it from help mode: it goes first (migration 20261124061500_user_reports.sql). */ sent?: boolean; priority: number; people: number; kinds: number; places: number; times: number; firstAt: string | null }

interface UserIssuePlan { next: string; steps: string | null; nextAt: string; tries: number; at: string }

/**
 * Each issue's fix record only when it is about the issue as it is now: a record written before the issue last
 * opened again in Linear (its newest step `reopened`) is about the problem before it came back, so the card does
 * not show it as what Claude says now; the card's Steps keep it
 * (docs/decisions/2026-11-26-the-live-check-decides-and-linear-follows.md).
 */
export function currentFixes(fixes: Record<string, UserIssueFix>, steps: Record<string, IssueStep[]>): Record<string, UserIssueFix> {
  const reopenedAt = (issue: string) => Math.max(-Infinity, ...(steps[issue] ?? []).filter((s) => s.kind === 'reopened').map((s) => Date.parse(s.at)).filter(Number.isFinite));
  return Object.fromEntries(Object.entries(fixes).filter(([issue, f]) => !(Date.parse(f.at) < reopenedAt(issue))));
}

/** Each fix record with its issue's plan, when the record waits because the cause is not proven yet, or for the plan's timing. */
function withPlans(fixes: Record<string, UserIssueFix>, plans: Record<string, UserIssuePlan>): Record<string, UserIssueFix> {
  return Object.fromEntries(Object.entries(fixes).map(([issue, f]) => [issue, plans[issue] ? { ...f, plan: plans[issue] } : f]));
}

interface UserIssueFix {
  decision: 'merge' | 'waits' | 'none'; reason: string | null; why: string | null; pr: number | null;
  verdict: string | null; model: string | null; effort: string | null;
  summary: string | null; cause: string | null; proof: string | null; review: string | null; twins: string | null;
  runUrl: string | null; at: string;
  pictures: { id: string; screenshot: boolean; picture: boolean }[];
  /** The record holds a picture of the screen where the problem shows, as it is without the fix. */
  before?: boolean;
  /** It also holds the picture of the same screen with the fix (a display fix's proof). */
  beforeAfter?: boolean;
  /** What Claude does next to prove the cause, and when (withPlans). */
  plan?: UserIssuePlan;
  /**
   * The card the issue manager wrote once it knew the cause (server/userIssues.ts IssueCard). It replaces the
   * watch's first words on the card (withCards). Absent before migration 20261204170000_user_issue_fix_card.sql.
   */
  card?: { title: string | null; context: string | null; problem: string | null; known: string | null; solution: string | null; also?: string | null; proven?: string | null; causeProof?: string | null; notProven?: string | null; beforeSays?: string | null; afterSays?: string | null } | null;
}

/**
 * Each issue's row with the card its manager wrote once it knew the cause, in place of the lines the watch wrote
 * when it filed the issue, before anyone read the code (docs/decisions/2026-12-04-the-issue-manager-writes-the-card.md).
 * The title stays Linear's: the manager's title goes to Linear, and comes back from there.
 */
export function withCards(rows: UserIssueRow[], fixes: Record<string, UserIssueFix>): UserIssueRow[] {
  return rows.map((r) => {
    const c = r.issue ? fixes[r.issue]?.card : null;
    // A card with only the fix line (migration 20261215221500, for a record from before the managers wrote cards) is
    // not the manager's card: the watch's other lines stay, and the page does not read them as the proven cause.
    return c ? { ...r, context: c.context ?? r.context ?? null, problem: c.problem ?? r.problem ?? null, known: c.known ?? r.known ?? null, solution: c.solution ?? r.solution ?? null, also: c.also ?? null, carded: !!c.problem } : r;
  });
}

/**
 * What goes wrong, from the first paragraph of an issue that another agent filed: whole sentences, or null for a text that
 * does not start with a sentence (a nightly test's starts with its path or with the test's own steps, and its title says more).
 * The watch takes such an issue with no lines of its own, so its card said only its title until the fix team wrote one
 * (docs/card-words.md "Every card has words").
 */
export function wordsOfIssue(text: string | null | undefined): string | null {
  const said = (String(text ?? '').replace(/\r/g, '').trim().split(/\n\s*\n/)[0] ?? '').replace(/\s+/g, ' ').trim();
  if (!/^["'“‘]?[A-Z]/.test(said)) return null;
  if (said.length <= WORDS_MAX) return said;
  const end = Math.max(...['. ', '! ', '? '].map((e) => said.lastIndexOf(e, WORDS_MAX - 1)));
  return end > 0 ? said.slice(0, end + 1) : null;
}
/** As long as a line of a card that Claude writes (server/userIssues.ts LINE_MAX). */
const WORDS_MAX = 300;
/** The open issues whose card has no words of its own: neither the watch nor the fix team wrote any. */
const wordless = (rows: readonly UserIssueRow[]) => rows.filter((r) => r.issue && !r.closedAt && !r.problem);
/** The most issues whose text one read of the page takes. */
const WORDLESS_MAX = 40;
/** The start of each issue's text, by its id, from the door of one issue (sources/issues.ts issueDetail). */
const TEXTS_SQL = `select coalesce(jsonb_object_agg('LAN-' || n, left(diag.ops_issue(n)->>'description', 2000)), '{}') as v from unnest(string_to_array($1, ',')::int[]) n`;

/** One step of an issue's diagram (server/userIssues.ts DiagramStep): where, what happens, and whether it goes wrong. */
interface DiagramStep { where: string | null; text: string; wrong: boolean }

/**
 * One thing the research team found (docs/research-team.md, server/userIssues.ts ResearchItem): the same
 * mistake as a fixed issue in another place (`like`), or what a scout of the day found looking ahead (`beat`,
 * `kind`, `severity` and the rest; absent before migration 20261121030000_research_team_reports.sql).
 */
interface ResearchItem {
  tag: string; title: string; like: string | null; found: string; why: string; places: string[]; steps?: DiagramStep[] | null;
  decision: 'recommend' | 'watch' | 'reject'; action: 'fix' | 'ask' | 'none';
  issue: string | null; issueUrl: string | null; handedAt: string | null; firstAt: string; at: string; runUrl: string | null;
  beat?: string | null; kind?: string | null; severity?: 'critical' | 'high' | 'medium' | 'low' | 'info' | null; links?: string[];
  package?: string | null; from?: string | null; to?: string | null; deadline?: string | null;
  /**
   * Its issue's state now, when it closed, and where the item stands with it. Absent before migration
   * 20261231200000_dashboard_numbers.sql.
   */
  state?: string | null; closedAt?: string | null; stands?: 'open' | 'fixed' | 'dropped' | 'watch' | 'reject';
  /** A choice the team asks of a developer: why, and 2 to 4 choices, the team's pick first. */
  ask?: { why: string; choices: { label: string; then: string | null }[] } | null;
}

/** One scout's line in a day's report: what it looked at and what came of it. */
interface ResearchBeatLine { id: string; title: string; model: string; checked: string; result: 'clear' | 'found' | 'failed' | 'skipped'; note: string | null }

/** The research team's report of one run (ops.research_reports). */
interface ResearchReport {
  day: string; at: string; runUrl: string; headline: string; summary: string[]; beats: ResearchBeatLine[]; lead: 'ok' | 'failed';
  minutes: number | null; turns: number | null;
  counts: { found: number; recommended: number; rejected: number; watching: number; toFix: number; toAsk: number };
  facts: { packages: number; advisories: number; outdated: number; actions: number } | null;
}

/** diag.ops_research(), with each item's fix record and instructions: the Research page. */
export interface Research {
  /** Every open item, and the newest 150 of the 90 days. */
  items: ResearchItem[]; lastAt: string | null;
  /** The closed items of the 90 days that the list leaves out, by where they stand; absent before migration 20261231200000_dashboard_numbers.sql, as the three counts below. */
  unlisted?: Partial<Record<'fixed' | 'dropped' | 'watch' | 'reject', number>>;
  open?: number; recommended?: number; fixedMonth?: number;
  /** The reports of the last 14 days, the newest first. Absent before migration 20261121030000_research_team_reports.sql. */
  reports?: ResearchReport[];
  notes?: Record<string, UserIssueNote[]>;
  fixes?: Record<string, UserIssueFix>;
}

/**
 * The recommended items that wait on a person's answer, as the page shows them (pageResearch.ts researchWay): both read
 * the one rule's answer for the item's issue (server/issueWay.ts).
 */
export function researchWaiting(r: Research, ways: Ways): ResearchItem[] {
  return r.items.filter((i) => i.decision === 'recommend' && !!i.issue && answersOf([ways[i.issue]].filter((w) => w !== undefined)) > 0);
}

/** What goes on by itself to its merge, or is merged: it waits for nobody's fix. */
const GOES: ReadonlySet<Why> = new Set(['merges', 'day', 'repairs', 'deploys']);
export function researchAlerts(r: Research, ways: Ways = {}): Alert[] {
  const out: Alert[] = [];
  const holes = r.items.filter((i) => i.decision === 'recommend' && i.kind === 'vulnerability' && (i.severity === 'critical' || i.severity === 'high') && i.stands !== 'fixed' && i.stands !== 'dropped' && !GOES.has(ways[i.issue ?? '']?.why ?? 'new'));
  if (holes.length) out.push({ level: 'problem', key: 'research-security-hole', ...many(holes.length), text: `${plural(holes.length, 'serious security hole')} in the packages ${holes.length === 1 ? 'waits' : 'wait'} for a fix (Research).` });
  // One pull request can fix several items: it is one answer.
  const waiting = answersOf(researchWaiting(r, ways).map((i) => ways[i.issue!]!));
  if (waiting) out.push({ level: 'watch', key: 'research-waits', ...many(waiting), text: `${plural(waiting, 'research item')} ${waiting === 1 ? 'waits' : 'wait'} for a developer (Research).` });
  const newest = r.reports?.[0];
  // The run is each Sunday at 13:23 UTC: 8 days with no new report means it stopped. Before its first report there
  // is nothing to say (a failed run is the workflow's own line).
  if (newest && Date.now() - Date.parse(newest.at) > 8 * 86_400_000) out.push({ level: 'watch', key: 'research-stopped', text: 'The research team wrote no report in 8 days (Research).' });
  return out;
}

/**
 * One entry of a card's record (diag.ops_card_record, docs/decisions/2026-11-21-every-dashboard-tap-shows-its-state.md):
 * when, who (an admin's display name, or Claude), what (the tap's action, or suggested, fix, answered), its result and
 * detail, the card it belongs to (a Linear id, or '<tutorial>/<language>'), the words it was about and a pull request.
 */
export interface CardRecord {
  at: string; who: string; what: string; result: 'ok' | 'refused' | 'error'; detail: string | null; key: string; words: string | null; pr: number | null;
}

/** One step on a user issue (ops.user_issue_steps): its kind, the record's facts and Claude's words in detail, a pull request and the run. */
interface IssueStep { at: string; kind: string; detail: Record<string, unknown>; pr: number | null; run: string | null }

/** An issue's picture (docs/card-words.md "The picture on a card"), and whether the issue is open, so that its first scene is still so today. */
interface IssuePicture { picture: CardPicture; open: boolean }
/** Pure: the pictures the page can draw, from diag.ops_issue_pictures(): one that breaks a rule of scripts/card-picture.mjs is left out. */
export function picturesOf(value: unknown): Record<string, IssuePicture> {
  const entries = value && typeof value === 'object' ? Object.entries(value as Record<string, Partial<IssuePicture> | null>) : [];
  return Object.fromEntries(entries.flatMap(([issue, p]) => (p?.picture && !shapeProblems(p.picture).length ? [[issue, { picture: p.picture, open: p.open === true }]] : [])));
}

/** diag.ops_user_issues(): the last 90 days, open issues first; counts; the last look; each dashboard line's decision. */
/** One rule the issue manager learned from an admin's answer (diag.ops_agent_lessons). */
interface AgentLesson { id: string; at: string; issue: string | null; text: string }

export interface UserIssues {
  issues: UserIssueRow[];
  /**
   * diag.ops_agent_lessons(): the rules the issue manager learned from the admins' answers, the newest first
   * (docs/decisions/2026-12-04-the-agent-team-learns-from-the-admins-answers.md). Absent before migration 20261204180000.
   */
  lessons?: AgentLesson[];
  /** Each item's checks after a merge, the newest first (diag.ops_merge_checks). */
  mergeChecks?: Record<string, MergeCheck[]>;
  /** diag.ops_user_issue_notes(): each issue's last instructions, the oldest first. Absent before migration 20261118073000_user_issue_notes.sql. */
  notes?: Record<string, UserIssueNote[]>;
  /** diag.ops_user_issue_fixes(): each issue's fix record. Absent before migration 20261119234117_user_issue_fix_record.sql. */
  fixes?: Record<string, UserIssueFix>;
  /** diag.ops_user_issue_diagrams(): each issue's diagram. Absent before migration 20261119234541_user_issue_diagrams.sql. */
  diagrams?: Record<string, DiagramStep[]>;
  /** The picture of each issue whose card still has the words it was drawn from (picturesOf). Absent before migration 20261231054500_issue_pictures.sql. */
  pictures?: Record<string, IssuePicture>;
  /** Absent before migration 20261117213500_ops_lines_linear.sql. */
  lines?: UserIssueLine[];
  /** diag.ops_user_issue_tries(): when a run last handed each issue to the fix jobs. Absent before migration 20261121221500_user_issue_tries.sql. */
  tries?: Record<string, string>;
  /**
   * diag.ops_user_issue_order(): every issue that waits for the fix team, the most important first, with the facts
   * the order used (docs/agent-team.md "Which issue Claude takes first"). Absent before migration 20261122044500_user_issue_order.sql.
   */
  order?: UserIssueOrdered[];
  /**
   * diag.ops_user_issue_steps(): each issue's last 25 steps, the newest first: what the watch and Claude's agent team did, with
   * the run (docs/decisions/2026-11-24-each-issue-card-shows-its-steps.md). Absent before migration 20261124193000_user_issue_steps.sql.
   */
  steps?: Record<string, IssueStep[]>;
  /** diag.ops_card_record('issue'): who did what on each issue's card, and Claude's answers; newest first. Absent before migration 20261121213000_ops_card_record.sql. */
  records?: CardRecord[];
  open: number; closed: number; fixed: number; noiseWeek: number;
  /** Kinds the newest watch left past its 20 a run, for later runs. Absent before migration 20261121031500_user_issue_watch_gaps.sql. */
  waiting?: number;
  last: { at: string; outcome: string; n: Record<string, number> | null } | null;
  /**
   * Where each open issue is and who acts next, by its id: the one rule (server/issueWay.ts) over diag.ops_issue_facts().
   * Every page reads this one answer. Absent before migration 20261231213000_one_issue_list.sql.
   */
  ways?: Ways;
  /** diag.ops_number_faults(): facts of the dashboard that do not agree with each other. Absent before migration 20261231200000_dashboard_numbers.sql. */
  faults?: NumberFault[];
  /** What the comparison with GitHub found last night (diag.ops_github_differences). */
  github?: { comparedAt: string | null; items: GithubDifference[] };
}

/** One rule of the dashboard's numbers that does not hold, how many issues break it, and at most 10 of them. */
export interface NumberFault { rule: string; n: number; issues: string[] }
/** Each rule in words, after its issues: what the dashboard says wrong. */
const FAULT_SAID: Record<string, string> = {
  'user-issue-state': 'User issues shows another state than Issues',
  'research-open-missing': 'Research does not list the open finding',
  'research-closed-open': 'Research lists the closed finding as open',
  'fix-merges-late': 'the page says for more than 3 days that the fix merges by itself',
  'order-against-rule': 'an agent takes it next, and the page says that Claude does not have it'
};
const MERGES_LATE_MS = 3 * 86_400_000;
/**
 * What the dashboard says wrong now: the rules the database checks, and one the page's own data shows, a fix that
 * "merges by itself" for days. The watch reads this line every 15 minutes and files it for the fix team
 * (docs/decisions/2026-12-31-the-dashboard-checks-its-own-numbers.md).
 */
export function numberFaults(u: Pick<UserIssues, 'fixes' | 'faults' | 'ways'>, now = Date.now()): NumberFault[] {
  const late = Object.entries(u.ways ?? {}).filter(([issue, w]) => {
    const f = w.why === 'merges' || w.why === 'repairs' ? u.fixes?.[issue] : undefined;
    return !!f && f.pr === w.pr && now - Date.parse(f.at) > MERGES_LATE_MS;
  }).map(([issue]) => issue);
  return [...(u.faults ?? []), ...(late.length ? [{ rule: 'fix-merges-late', n: late.length, issues: late.slice(0, 10) }] : [])];
}

/** One thing that the dashboard said and GitHub does not (docs/dashboard-truth.md "The comparison with GitHub each night"). */
export interface GithubDifference { what: string; pull?: number; issue?: string; ours: string; theirs: string }
/** The most differences with a line, and so an issue, of their own: one cause can make many. */
const DIFFERENCES_MAX = 5;
const DIFFERENCE_SAID: Record<string, (d: GithubDifference) => string> = {
  'pull-missing': (d) => `The dashboard did not have PR ${d.pull}, which is ${d.theirs} on GitHub. The comparison last night added it.`,
  'pull-state': (d) => `The dashboard said that PR ${d.pull} is ${d.ours}, and GitHub says ${d.theirs}. The comparison last night corrected it.`,
  'pull-draft': (d) => `The dashboard said that PR ${d.pull} is ${d.ours}, and GitHub says ${d.theirs}. The comparison last night corrected it.`,
  'pull-issues': (d) => `The dashboard said that PR ${d.pull} is for ${d.ours}, and GitHub says ${d.theirs}. The comparison last night corrected it.`,
  'merged-not-moved': (d) => `${d.issue} is still ${d.ours} on the dashboard, but its fix, PR ${d.pull}, ${d.theirs}.`,
  'moved-not-merged': (d) => `${d.issue} is ${d.ours} on the dashboard, but none of its pull requests merged (${d.theirs}).`,
  'closed-with-fix': (d) => `PR ${d.pull} is open on GitHub, but its issues are closed (${d.ours}).`
};
/** A line for each difference, so that the watch files an issue for each. */
function githubAlerts(items: readonly GithubDifference[]): Alert[] {
  return items.slice(0, DIFFERENCES_MAX).map((d, i) => ({ level: 'watch', key: 'github-difference', subject: d.what.startsWith('pull-') || !d.issue ? `PR ${d.pull}` : d.issue,
    text: (DIFFERENCE_SAID[d.what]?.(d) ?? `The dashboard says ${d.ours}, and GitHub says ${d.theirs}.`) + (i === DIFFERENCES_MAX - 1 && items.length > DIFFERENCES_MAX ? ` ${items.length - DIFFERENCES_MAX} more differences were found with it.` : '') }));
}

export function userIssuesOf(row: UserIssues): UserIssues {
  return { ...row, open: num(row.open), closed: num(row.closed), fixed: num(row.fixed), noiseWeek: num(row.noiseWeek) };
}

export function userIssueAlerts(u: UserIssues): Alert[] {
  const out: Alert[] = [];
  if (u.open) out.push({ level: 'watch', key: 'user-issues-open', ...many(u.open), text: `${plural(u.open, 'user issue')} open (User issues).` });
  if (num(u.waiting) > 0) out.push({ level: 'watch', key: 'user-issues-waiting', ...many(num(u.waiting)), text: `${plural(num(u.waiting), 'problem')} the watch found ${num(u.waiting) === 1 ? 'waits' : 'wait'} for a later run: it looks at 20 each run (User issues).` });
  const faults = numberFaults(u);
  if (faults.length) out.push({ level: 'watch', key: 'dashboard-numbers', ...many(faults.reduce((n, f) => n + num(f.n), 0)), text: `The dashboard shows wrong facts. ${faults.map((f) => `${f.issues.join(', ')}${num(f.n) > f.issues.length ? ` and ${num(f.n) - f.issues.length} more` : ''}: ${FAULT_SAID[f.rule] ?? f.rule}.`).join(' ')}` });
  out.push(...githubAlerts(u.github?.items ?? []));
  if (u.last && u.last.outcome !== 'ok') out.push({ level: 'problem', key: 'user-issue-watch-failed', text: 'The watch for user issues failed to look at or file what it found (User issues).' });
  return out;
}

/**
 * One report a person sent from help mode in the app (diag.ops_user_reports, docs/decisions/2026-11-24-user-reports-have-their-own-page-and-go-first.md):
 * a problem or an idea, what it says and from which screen, what the watch decided about it, and the state of its Linear issue.
 * Never a name, an address, an install or an account.
 */
interface UserReport {
  id: string; at: string; kind: 'bug' | 'idea'; says: string; screen: string | null; os: string | null;
  screenshot: boolean; picture: boolean; voiceMs: number | null;
  /** What the watch decided: filed (a new issue), known (added to an issue), fixed (already fixed), noise; null before it looked. */
  verdict: 'filed' | 'known' | 'fixed' | 'noise' | null; note: string | null; lookedAt: string | null;
  issue: string | null; issueUrl: string | null; title: string | null; state: string | null;
  closedAt: string | null; fixedBy: number | null; fixedAt: string | null;
  problem: string | null; known: string | null; solution: string | null;
  /** Linear's priority as the watch last read it: 0 none, 1 Urgent, 2 High, 3 Medium, 4 Low. */
  priority: number | null;
  /** A staff member's newest mark and when (ops.report_marks); absent or null for none, and before migration 20261221170000. */
  mark?: ReportMark | null; markedAt?: string | null;
}
/** A mark staff give a report or an email on the User reports page; open is none (migration 20261221170000_report_marks.sql). */
export type ReportMark = 'open' | 'in_progress' | 'resolved' | 'archived';
/** diag.ops_user_reports(): the reports of the last 90 days, the newest first, and how many came from test accounts. */
export interface UserReports { reports: UserReport[]; test: number }

/**
 * One email sent to contact@langquest.org (diag.ops_contact_emails,
 * docs/decisions/2026-12-18-the-contact-address-and-its-emails-on-the-dashboard.md): who sent it, to whom, its subject,
 * its text and its files' names. Unlike the reports above, it names the sender: staff answer them from the mailbox.
 */
export interface ContactEmail {
  id: number; mailbox: string; receivedAt: string; sentAt: string | null;
  senderName: string | null; senderEmail: string | null; replyEmail: string | null;
  recipients: { name: string | null; address: string }[];
  subject: string; body: string; cut: boolean; files: { name: string; type: string; bytes: number }[];
  /**
   * A staff member's newest mark, and what the watch for user issues decided about the email (as a report's verdict),
   * with its Linear issue and the issue's state. Absent before migration 20261221170000_report_marks.sql.
   */
  mark?: ReportMark | null; markedAt?: string | null;
  verdict?: 'filed' | 'known' | 'fixed' | 'noise' | null; note?: string | null; lookedAt?: string | null;
  issue?: string | null; issueUrl?: string | null; title?: string | null; state?: string | null; closedAt?: string | null; fixedBy?: number | null;
}
/** When the job last read a mailbox, and why it last could not (contact-emails.yml). */
export interface ContactMailbox { mailbox: string; readAt: string | null; failedAt: string | null; failure: string | null }
/** diag.ops_contact_emails(): the emails of the last 90 days, the newest first (at most 200), and each mailbox's last read. */
export interface ContactEmails { emails: ContactEmail[]; total: number; week: number; mailboxes: ContactMailbox[] }

/** The job reads every 10 minutes; GitHub can start a scheduled run late. */
export const CONTACT_LATE_MS = 2 * 60 * 60_000;

/**
 * The job's failure (scripts/contact-emails.mjs failureOf) as the staff who read this page need it: what went wrong,
 * then who does what next. The job's public log names the mailbox's GitHub secret for a developer; this page names no
 * secret, and says that a developer sets the password (LAN-560). Words already said this way stay as they are.
 */
export function contactFailureSaid(failure: string | null): string | null {
  if (!failure) return failure;
  if (/password|sign-in/i.test(failure)) {
    const what = /refused/i.test(failure) ? 'The mail server refused the sign-in.' : 'The job has no password for the mailbox.';
    return `${what} A developer gives the job the mailbox's password in GitHub.`;
  }
  if (/run's log/i.test(failure)) return "Reading the mailbox failed. A developer reads the job's log on GitHub for the cause.";
  return failure;
}

export function contactEmailAlerts(c: ContactEmails, now = Date.now()): Alert[] {
  const out: Alert[] = [];
  for (const m of c.mailboxes) {
    const read = m.readAt ? Date.parse(m.readAt) : 0;
    const failed = m.failedAt ? Date.parse(m.failedAt) : 0;
    if (failed > read) {
      out.push({ level: 'problem', key: 'contact-mailbox-failed', subject: m.mailbox, text: `Emails to ${m.mailbox} do not reach this page: ${contactFailureSaid(m.failure) ?? 'the job could not read the mailbox'} (User reports).`, link: 'https://github.com/genesis-ai-dev/langquest-next/actions/workflows/contact-emails.yml' });
    } else if (read && now - read > CONTACT_LATE_MS) {
      out.push({ level: 'watch', key: 'contact-mailbox-late', subject: m.mailbox, text: `The job last read ${m.mailbox} ${Math.round((now - read) / 3_600_000)} hours ago: newer emails are not on this page yet (User reports).`, link: 'https://github.com/genesis-ai-dev/langquest-next/actions/workflows/contact-emails.yml' });
    }
  }
  return out;
}

/**
 * diag.ops_forwarding(): the addresses that get emails to the team, each with its kinds (server/teamEmails.ts), and the
 * emails of the last 7 days (docs/decisions/2026-12-29-each-address-chooses-which-emails-it-gets.md). A failed one
 * missed every address 3 times, or (partly) went to some and missed the others; error is Cloudflare's code.
 */
export interface Forwarding {
  to: { email: string; addedAt: string; kinds: EmailKind[] }[];
  sent: number;
  failed: { kind: EmailKind; at: string; error: string | null; tries: number; partly: boolean }[];
}
/**
 * diag.ops_forward_history(): the emails to one address, or of one kind, the newest 200 of the last year
 * (docs/decisions/2026-12-30-each-email-to-the-team-is-kept-for-its-history.md). title: what it was about, null when
 * the thing itself is deleted; error: why it did not go.
 */
export interface EmailHistory { total: number; sends: { kind: EmailKind; to: string; at: string; error: string | null; title: string | null }[] }
/** What a history asks for: one address or one kind; null for anything else. */
export function historyAsk(params: URLSearchParams): { to: string | null; kind: EmailKind | null } | null {
  const to = params.get('to'), kind = params.get('kind');
  if (to !== null) return kind === null && to.length <= 254 && /^[^\s@]+@[^\s@]+$/.test(to) ? { to, kind: null } : null;
  return isEmailKind(kind) ? { to: null, kind } : null;
}
export const emailHistory = (query: Query, ask: { to: string | null; kind: EmailKind | null }) =>
  query<EmailHistory>("select diag.ops_forward_history(nullif($1::text, ''), nullif($2::text, '')) as v", [ask.to ?? '', ask.kind ?? '']);
/** What an address got before it had checkmarks (migration 20261229213000_team_emails.sql). */
const KINDS_BEFORE: EmailKind[] = ['feedback', 'email'];
export function forwardingAlerts(f: Forwarding): Alert[] {
  if (!f.failed.length) return [];
  const n = f.failed.length;
  return [{ level: 'problem', key: 'forward-failed', text: `${n} ${n === 1 ? 'email' : 'emails'} to the team did not reach every address on the list in the last 7 days: ${f.failed[0]!.error ?? 'no reason'} (Emails to the team).` }];
}

const CONTACT_EMAILS_MIGRATION = 'Needs migration 20261218190000_contact_emails.sql on this database.';
const FORWARDING_MIGRATION = 'Needs migration 20261218220000_forward_reports.sql on this database.';
const USER_ISSUES_MIGRATION = 'Needs migration 20261103204500_user_issues_fixed.sql on this database.';
const USER_REPORTS_MIGRATION = 'Needs migration 20261124061500_user_reports.sql on this database.';
const RESEARCH_MIGRATION = 'Needs migration 20261119234319_agent_research.sql on this database.';
const NEARBY_MIGRATION = 'Needs migration 20261124110000_ops_nearby.sql on this database.';
const GROWTH_MIGRATION = 'Needs migration 20261226213700_ops_growth.sql on this database.';
const UPLOADS_MIGRATION = 'Needs migration 20261211194500_ops_uploads.sql on this database.';

// ---- one load ---------------------------------------------------------------------------------

export interface OpsSections {
  fleet: Section; safety: Section; people: Section; cron: Section; dbdetail: Section;
  push: Section; worker: Section; integrations: Section; support: Section; security: Section; tutorials: Section; videofeedback: Section;
  userissues: Section; userreports: Section; contactemails: Section; forwarding: Section; research: Section; nearby: Section; uploads: Section; growth: Section;
}

/** What the User issues part is made of, each read on its own. */
async function userIssueReads(query: Query) {
  const [userissues, notes, fixes, diagrams, records, tries, plans, order, steps, lessons, mergeChecks, pictures, faults, facts, github] = await Promise.all([
    part<UserIssues>(query, `select diag.ops_user_issues() as v`),
    part<Record<string, UserIssueNote[]>>(query, `select diag.ops_user_issue_notes() as v`),
    part<Record<string, UserIssueFix>>(query, `select diag.ops_user_issue_fixes() as v`),
    part<Record<string, DiagramStep[]>>(query, `select diag.ops_user_issue_diagrams() as v`),
    part<CardRecord[]>(query, `select diag.ops_card_record('issue') as v`),
    part<Record<string, string>>(query, `select diag.ops_user_issue_tries() as v`),
    part<Record<string, UserIssuePlan>>(query, `select diag.ops_user_issue_plans() as v`),
    part<UserIssueOrdered[]>(query, `select diag.ops_user_issue_order() as v`),
    part<Record<string, IssueStep[]>>(query, `select diag.ops_user_issue_steps() as v`),
    part<AgentLesson[]>(query, `select diag.ops_agent_lessons() as v`),
    // What the after-merge check found for each item of the dashboard (pageMergeChecks.ts). Before its migration, nothing.
    part<Record<string, MergeCheck[]>>(query, `select diag.ops_merge_checks() as v`),
    // The picture on each issue's card (pageCardPicture.ts). Before its migration, or when it fails, the cards show without one.
    part<unknown>(query, `select diag.ops_issue_pictures() as v`),
    part<NumberFault[]>(query, `select diag.ops_number_faults() as v`),
    part<IssueFacts[]>(query, `select diag.ops_issue_facts() as v`),
    part<UserIssues['github']>(query, `select diag.ops_github_differences() as v`)
  ]);
  // The text of each open issue that nobody wrote a card for, so that its card says what goes wrong (wordsOfIssue).
  const silent = userissues.ok ? wordless(userissues.value?.issues ?? []).map((r) => r.issue!).filter((i) => /^LAN-\d+$/.test(i) && !(fixes.ok && fixes.value?.[i]?.card?.problem)).slice(0, WORDLESS_MAX) : [];
  const texts = silent.length ? await part<Record<string, string | null>>(query, TEXTS_SQL, [silent.map((i) => i.slice(4)).join(',')]) : null;
  if (userissues.ok && texts?.ok && texts.value) userissues.value = { ...userissues.value, issues: userissues.value.issues.map((r) => (r.issue && silent.includes(r.issue) ? { ...r, problem: wordsOfIssue(texts.value[r.issue]) } : r)) };
  const ways = facts.ok && Array.isArray(facts.value) ? waysOf(facts.value) : undefined;
  const against = ways && facts.ok ? orderAgainstRule(facts.value, ways) : [];
  if (faults.ok && Array.isArray(faults.value) && against.length) faults.value = [...faults.value, { rule: 'order-against-rule', n: against.length, issues: against.slice(0, 10) }];
  return { userissues, notes, fixes, diagrams, records, tries, plans, order, steps, lessons, mergeChecks, pictures, faults, github, ways };
}

/** The records about the issues as they are now, with their plans: the same on User issues and on Research. */
function fixesNow({ fixes, plans, steps }: Pick<Awaited<ReturnType<typeof userIssueReads>>, 'fixes' | 'plans' | 'steps'>): Record<string, UserIssueFix> {
  return fixes.ok ? currentFixes(withPlans(fixes.value, plans.ok ? plans.value : {}), steps.ok && steps.value ? steps.value : {}) : {};
}

function userIssuesOfReads({ userissues, notes, fixes, diagrams, records, tries, plans, order, steps, lessons, mergeChecks, pictures, faults, github, ways }: Awaited<ReturnType<typeof userIssueReads>>): Section {
  return build([userissues], USER_ISSUES_MIGRATION, () => {
    // Before its migration the cards show without the box, and without the agent team's record.
    const u = { ...userIssuesOf(val(userissues)), ...(notes.ok ? { notes: notes.value } : {}), ...(fixes.ok ? { fixes: fixesNow({ fixes, plans, steps }) } : {}), ...(diagrams.ok ? { diagrams: diagrams.value } : {}), ...(records.ok ? { records: records.value } : {}), ...(tries.ok ? { tries: tries.value } : {}), ...(steps.ok ? { steps: steps.value } : {}), ...(order.ok && Array.isArray(order.value) ? { order: order.value } : {}), ...(lessons.ok && Array.isArray(lessons.value) ? { lessons: lessons.value } : {}), ...(mergeChecks.ok && mergeChecks.value ? { mergeChecks: mergeChecks.value } : {}), ...(pictures.ok ? { pictures: picturesOf(pictures.value) } : {}), ...(faults.ok && Array.isArray(faults.value) ? { faults: faults.value } : {}), ...(github.ok && github.value ? { github: github.value } : {}), ...(ways ? { ways } : {}) };
    if (u.fixes) u.issues = withCards(u.issues, u.fixes);
    return ok(u, userIssueAlerts(u));
  });
}

/** The User issues part by itself, the same as in opsSections, for the page's read each minute while Claude owes an answer. */
export const userIssuesSection = async (query: Query): Promise<Section> => userIssuesOfReads(await userIssueReads(query));

/** Every section above in one answer (db.ts withDiag); each statement fails alone, and a missing function turns off only its section. */
export async function opsSections(query: Query): Promise<OpsSections> {
  const issueReads = userIssueReads(query);
  const [fleet, rejected, arrivals, canary, pipeline, copies, people, orgs, eventsByDay, cron, dbdetail, push, pushRuns,
    workerTotals, integrations, dispatch, support, deletions, feedbackOpen, limits, actions, verifications, tutorials, videofeedback, quiet, research, userreports, contactemails, forwarding, nearby, languageRequests, contentRequests, assistant, floors, uploads, growth, uploadOrder] = await Promise.all([
    part<Omit<Fleet, 'quiet'>>(query, FLEET_SQL),
    part<Safety['rejected']>(query, REJECTED_SQL),
    part<Safety['arrivals']>(query, ARRIVALS_SQL),
    part<Safety['canary']>(query, CANARY_SQL),
    part<Pipeline>(query, `select diag.ops_pipeline($1::int, $2::int, $3::bigint) as v`, [REDUCER_VERSION, SNAPSHOT_SCHEDULE.minNewEvents, SNAPSHOT_SCHEDULE.maxAgeMs]),
    part<SnapshotCopies>(query, `select diag.ops_snapshot_copies() as v`),
    part<People>(query, `select diag.ops_people() as v`),
    part<{ orgs: OrgRow[] }>(query, `select diag.ops_orgs(20) as v`),
    part<{ day: string; events: number }[]>(query, EVENTS_BY_DAY_SQL),
    part<Cron>(query, `select diag.ops_cron() as v`),
    part<DbDetail>(query, `select diag.ops_database() as v`),
    part<Omit<Push, 'runs'>>(query, `select diag.ops_push() as v`),
    part<Record<string, number>>(query, TOTALS_SQL, ['push_delivery']),
    part<Record<string, number>>(query, TOTALS_SQL, ['worker_requests']),
    part<Omit<Integrations, 'dispatch' | 'api'>>(query, `select diag.ops_integrations() as v`),
    part<Record<string, number>>(query, TOTALS_SQL, ['webhook_dispatch']),
    part<Omit<Support, 'deletions' | 'feedbackOpen'>>(query, `select diag.ops_support() as v`),
    part<Support['deletions']>(query, DELETIONS_SQL),
    part<{ open: number; oldestAt: string | null }>(query, FEEDBACK_OPEN_SQL),
    part<{ v2SignInFailures24h: number; installsAtDiagCap: number }>(query, `select diag.ops_limits() as v`),
    part<Support['actions']>(query, `select diag.ops_actions(15) as v`),
    part<VerificationRow[]>(query, `select diag.org_verification_requests() as v`),
    part<TutorialsRow>(query, `select diag.ops_tutorials() as v`),
    part<Feedback>(query, `select diag.ops_tutorial_feedback() as v`),
    part<QuietAccounts>(query, `select diag.ops_quiet_accounts() as v`),
    part<Research>(query, `select diag.ops_research() as v`),
    part<UserReports>(query, `select diag.ops_user_reports() as v`),
    part<ContactEmails>(query, `select diag.ops_contact_emails() as v`),
    part<Forwarding>(query, `select diag.ops_forwarding() as v`),
    part<Nearby>(query, `select diag.ops_nearby() as v`),
    part<LanguageRequestRow[]>(query, `select diag.languoid_requests() as v`),
    part<ContentRequestRow[]>(query, `select diag.ops_content_requests() as v`),
    part<AssistantUse>(query, `select diag.ops_content_assistant() as v`),
    part<VersionFloor[]>(query, `select diag.ops_version_floor() as v`),
    part<Uploads>(query, `select diag.ops_uploads() as v`),
    part<Growth>(query, `select diag.ops_growth() as v`),
    part<UploadPlace[]>(query, `select diag.ops_tutorial_queue() as v`)
  ]);

  const issues = await issueReads;
  const routes = workerTotals.ok ? routeRows(workerTotals.value) : [];
  const route = (name: string) => routes.find((r) => r.route === name);
  const integrationsValue = integrations.ok ? integrations.value : null;

  const safetyParts = [rejected, arrivals, canary];
  return {
    fleet: build([fleet], 'Needs migration 20261117200000_ops_phone_counts.sql on this database.', () => {
      const f: Fleet = { ...val(fleet), quiet: quiet.ok ? quietAccountsOf(quiet.value) : null, floors: floors.ok ? floors.value : null };
      return ok(f, fleetAlerts(f));
    }),
    safety: build(safetyParts, '', () => {
      const s: Safety = {
        rejected: rejected.ok ? rejected.value : [], arrivals: arrivals.ok ? arrivals.value : [],
        canary: canary.ok ? canary.value : [], copies: copies.ok ? copies.value : null,
        pipeline: pipeline.ok ? { ...pipeline.value, lag: pipeline.value.lag.map((l) => ({ ...l, left: leftBehind(l) })) } : null
      };
      return ok(s, safetyAlerts(s));
    }),
    people: build([people, orgs], MIGRATION, () => {
      const p = val(people);
      return ok({ ...p, orgs: { ...p.orgs, top: val(orgs).orgs }, eventsByDay: eventsByDay.ok ? eventsByDay.value : [] }, peopleAlerts(p));
    }),
    cron: build([cron], MIGRATION, () => ok(val(cron), cronAlerts(val(cron)))),
    nearby: build([nearby], NEARBY_MIGRATION, () => ok(val(nearby), nearbyAlerts(val(nearby)))),
    // No lines: each language's trend is on the page (docs/decisions/2026-12-16-uploads-by-source-and-language-trends.md).
    growth: build([growth], GROWTH_MIGRATION, () => ok(val(growth), [])),
    uploads: build([uploads], UPLOADS_MIGRATION, () => ok(val(uploads), [])),
    dbdetail: build([dbdetail], MIGRATION, () => ok(val(dbdetail), dbDetailAlerts(val(dbdetail)))),
    push: build([push], MIGRATION, () => {
      const p: Push = { ...val(push), runs: pushRuns.ok ? pushRuns.value : {} };
      return ok(p, pushAlerts(p));
    }),
    worker: build([workerTotals], '', () => ok({ routes }, workerAlerts(routes))),
    integrations: build([integrations], MIGRATION, () => {
      const i: Integrations = {
        ...val(integrations), dispatch: dispatch.ok ? dispatch.value : {},
        api: {
          agentApi: (route('agent_api')?.requests ?? 0) + (route('agent_list')?.requests ?? 0), mcp: route('mcp')?.requests ?? 0,
          errors: (route('agent_api')?.s5xx ?? 0) + (route('agent_list')?.s5xx ?? 0) + (route('mcp')?.s5xx ?? 0)
        }
      };
      return ok(i, integrationAlerts(i));
    }),
    support: build([support], MIGRATION, () => {
      const s: Support = { ...val(support), deletions: deletions.ok ? deletions.value : [], feedbackOpen: feedbackOpen.ok ? { open: num(feedbackOpen.value.open), oldestAt: feedbackOpen.value.oldestAt } : null, actions: actions.ok ? actions.value : [],
        verifications: verifications.ok ? verifications.value : null, languageRequests: languageRequests.ok ? languageRequests.value : null, contentRequests: contentRequests.ok ? contentRequests.value : null, assistant: assistant.ok ? assistant.value : null };
      return ok(s, supportAlerts(s));
    }),
    security: build([limits], MIGRATION, () => {
      const s: Security = {
        globalViewers: people.ok ? people.value.globalViewers : null,
        limits: { ...val(limits), deviceRefused: route('device')?.s429 ?? 0, linksRefused: route('links')?.s429 ?? 0 },
        credentials: integrationsValue ? {
          tokensWeek: integrationsValue.tokens.createdWeek, deviceGrantsWeek: integrationsValue.deviceGrants.createdWeek,
          approvedWeek: integrationsValue.deviceGrants.approvedWeek, webhooksDisabled: integrationsValue.webhooks.disabled.reduce((n, d) => n + d.n, 0)
        } : null
      };
      return ok(s, securityAlerts(s));
    }),
    // Without the upload order the section says so: a count that cannot leave out the films with no upload would be a false warning.
    tutorials: build([tutorials, uploadOrder], TUTORIALS_MIGRATION, () => {
      const t = tutorialsOf(val(tutorials));
      return ok(t, tutorialAlerts(t, val(uploadOrder)));
    }),
    videofeedback: build([videofeedback], FEEDBACK_MIGRATION, () => {
      const f = feedbackOf(val(videofeedback));
      return ok(f, feedbackAlerts(f));
    }),
    userissues: userIssuesOfReads(issues),
    // No line of its own: each open report is a user issue already, and the User issues part has the lines (alertKinds.ts).
    userreports: build([userreports], USER_REPORTS_MIGRATION, () => {
      const u = val(userreports);
      return ok({ reports: Array.isArray(u.reports) ? u.reports : [], test: num(u.test) }, []);
    }),
    contactemails: build([contactemails], CONTACT_EMAILS_MIGRATION, () => {
      const c = val(contactemails);
      const v: ContactEmails = { emails: Array.isArray(c.emails) ? c.emails : [], total: num(c.total), week: num(c.week), mailboxes: Array.isArray(c.mailboxes) ? c.mailboxes.map((m: ContactMailbox) => ({ ...m, failure: contactFailureSaid(m.failure) })) : [] };
      return ok(v, contactEmailAlerts(v));
    }),
    forwarding: build([forwarding], FORWARDING_MIGRATION, () => {
      const f = val(forwarding);
      const v: Forwarding = { to: (Array.isArray(f.to) ? f.to : []).map((a) => ({ ...a, kinds: Array.isArray(a.kinds) ? a.kinds.filter(isEmailKind) : KINDS_BEFORE })), sent: num(f.sent), failed: Array.isArray(f.failed) ? f.failed : [] };
      return ok(v, forwardingAlerts(v));
    }),
    research: build([research], RESEARCH_MIGRATION, () => {
      const r: Research = { ...val(research), ...(issues.notes.ok ? { notes: issues.notes.value } : {}), ...(issues.fixes.ok ? { fixes: fixesNow(issues) } : {}) };
      return ok(r, researchAlerts(r, issues.ways));
    })
  };
}

// ---- one organization -------------------------------------------------------------------------

const ORG_SYNC_ERRORS_SQL = `select coalesce(jsonb_agg(to_jsonb(x) order by x.n desc), '[]'::jsonb) as v from (
  select install_id as install, count(*) as n, (array_agg(coalesce(t->>'phase', '?') || ':' || coalesce(t->>'code', t->>'error', '?') order by received_at desc))[1] as "lastCode",
         max(received_at) as "lastAt"
  from diag.records where org_id = $1 and kind = 'sync' and t->>'outcome' = 'error' and received_at > now() - interval '7 days'
  group by 1 order by 2 desc limit 20) x`;

/** An organization's page: diag.ops_org, and its installs whose syncs failed this week. */
export async function orgDetail(query: Query, orgId: string): Promise<Section> {
  const [org, errors] = await Promise.all([
    part<Record<string, unknown> | null>(query, `select diag.ops_org($1) as v`, [orgId]),
    part<unknown[]>(query, ORG_SYNC_ERRORS_SQL, [orgId])
  ]);
  if (!org.ok) return org.missing ? off(MIGRATION) : failed(org.error);
  if (!org.value) return failed('No organization has that id.');
  return ok({ ...org.value, syncErrors: errors.ok ? errors.value : [] });
}
