// Field diagnostics, read as support (docs/diagnostics.md).
//
//   npm run diag -- find <org or language name or id>
//   npm run diag -- report <org> <language> [--days 14] [--install <id>] [--json]
//   npm run diag -- org <org> [--days 14] [--json]       every member's phones, for people who never open a language
//   npm run diag -- person <profileId> [--days 14]      one account's phones, in no organization or waiting to join
//   npm run diag -- room-test <org> <from> <to>         a test of Share nearby with several phones, scored (UTC, 2026-12-24T02:10)
//   npm run diag -- jobs [--days 2] [--job <name>]      the server's own jobs: push delivery, projections, import, webhooks
//   npm run diag -- inbox <org>                          push delivery for one organization (counts and ages)
//   npm run diag -- v2                                   the v2 import, per project
//   npm run diag -- error <E-XXXXXX>
//   npm run diag -- timeline <installId> [--days 2] [--limit 500]
//   npm run diag -- feedback [--days 30] [--install <id>] [--shot <feedbackId>] [--picture <feedbackId>] [--voice <feedbackId>]
//   npm run diag -- --hosted …    the same against the hosted database
//
// Reads through the `diag` schema only, as `diag_reader` on a hosted
// database (DIAG_DATABASE_URL) or as postgres on the local one. Nothing it
// prints is content: ids, counts, timings, error class names and frames.
// The one exception is `feedback`, which is what people chose to send the
// LangQuest team from help mode (decisions.md 145): their words, and a name,
// an email and a screenshot only where they turned those on.
// --hosted decrypts DIAG_DATABASE_URL from .env.production for this run
// (scripts/diag-access.sh puts it there once).
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { LINES_VERSION, REDUCER_VERSION } from '../packages/core/src/index';
import { batteryWords, buildLabel, jobSignals, notAPerson, OPEN_WAIT_HELD, OPEN_WAIT_RESTS, signals, spentWords, throughput, type InstallSummary, type JobStat, type Member, type LanguageHealth, type NearbyBatteryField, type NearbyCopyField, type NearbyLibraryField, type RpcStat } from '../server/diagSignals';
import { roomScore, roomScoreLines, type RoomPhoneRecords } from '../server/roomTest';

if (process.argv.includes('--hosted')) {
  const rest = process.argv.slice(1).filter((a) => a !== '--hosted');
  if (process.env.DIAG_DATABASE_URL) process.argv = [process.argv[0]!, ...rest];
  else if (process.env.DIAG_HOSTED_RUN) {
    // Decrypted, and still none: never fall back to the local database.
    console.error('x .env.production has no DIAG_DATABASE_URL; run scripts/diag-access.sh once (docs/diagnostics.md)');
    process.exit(1);
  } else {
    const r = spawnSync('npx', ['dotenvx', 'run', '-f', '.env.production', '-fk', '.env.keys', '--strict', '--', 'npx', 'tsx', ...process.argv.slice(1)],
      { stdio: 'inherit', env: { ...process.env, DIAG_HOSTED_RUN: '1' } });
    process.exit(r.status ?? 1);
  }
}

const LOCAL = 'postgresql://postgres:postgres@127.0.0.1:54422/postgres';
const url = process.env.DIAG_DATABASE_URL ?? LOCAL;

/** Run one statement returning a single JSON value. Variables are bound by psql, never spliced. */
function query<T>(sql: string, vars: Record<string, string> = {}): T {
  const args = [url, '-X', '-A', '-t', '-q', '-v', 'ON_ERROR_STOP=1'];
  for (const [k, v] of Object.entries(vars)) args.push('-v', `${k}=${v}`);
  const r = spawnSync('psql', args, { input: `${sql};\n`, encoding: 'utf8' });
  if (r.error) throw new Error(`psql not found or failed to start: ${r.error.message}`);
  if (r.status !== 0) throw new Error(r.stderr.trim());
  return JSON.parse(r.stdout.trim() || 'null') as T;
}

function flag(name: string, fallback?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? fallback : process.argv[i + 1];
}

const positional = process.argv.slice(2).filter((a, i, all) => !a.startsWith('--') && !all[i - 1]?.startsWith('--'));
const [command, ...rest] = positional;
const asJson = process.argv.includes('--json');

interface Found { kind: 'org' | 'language'; org_id: string; language_id: string | null; name: string }

function find(text: string): Found[] {
  return query<Found[]>(`select coalesce(jsonb_agg(f), '[]') from diag.find(:'q') f`, { q: text });
}

/** An org and a language from names or ids; refuses to guess between several. */
function resolve(orgText: string, langText: string): { org: Found; lang: Found } {
  const orgs = find(orgText).filter((f) => f.kind === 'org');
  const org = orgs.find((f) => f.org_id === orgText) ?? (orgs.length === 1 ? orgs[0] : undefined);
  if (!org) throw new Error(orgs.length ? `"${orgText}" matches several orgs:\n${orgs.map((o) => `  ${o.org_id}  ${o.name}`).join('\n')}` : `No org matches "${orgText}".`);
  const langs = find(langText).filter((f) => f.kind === 'language' && f.org_id === org.org_id);
  const lang = langs.find((f) => f.language_id === langText) ?? (langs.length === 1 ? langs[0] : undefined);
  if (!lang) throw new Error(langs.length ? `"${langText}" matches several languages in ${org.name}:\n${langs.map((l) => `  ${l.language_id}  ${l.name}`).join('\n')}` : `No language in ${org.name} matches "${langText}".`);
  return { org, lang };
}

const mb = (b?: number | null) => (b ? `${(b / 1024 / 1024).toFixed(1)} MB` : '0');
const s = (ms?: number | null) => (ms ? `${(ms / 1000).toFixed(1)} s` : '-');

/** What sharing cost the battery on runs that stayed on battery (2026-11-30), when any did; '' when none. */
function battery(x: Partial<Record<NearbyBatteryField, number>>): string {
  const words = batteryWords(x);
  return words ? `; used ${words}` : '';
}

/** Where the sessions' time went and how much moved (2026-12-23), when their app said; '' when it did not. */
function spent(x: Parameters<typeof spentWords>[0]): string {
  const words = spentWords(x);
  return words ? `; ${words}` : '';
}

/** Library documents taken from teammates and library files moved nearby (2026-11-24), when there were any; '' when none. */
function library(x: Partial<Record<NearbyLibraryField | 'libTheirs', number>>): string {
  const n = (k: NearbyLibraryField | 'libTheirs') => x[k] ?? 0;
  if (!n('docsKept') && !n('docsRefused') && !n('docsMissing') && !n('docsCapped') && !n('docsUnreadable') && !n('libGot') && !n('libServed') && !n('libTheirs')) return '';
  return `; library documents ${n('docsKept')} kept, ${n('docsRefused')} refused, ${n('docsMissing')} not given${n('docsCapped') ? `, ${n('docsCapped')} stopped at the cap` : ''}`
    + `${n('docsUnreadable') ? `, ${n('docsUnreadable')} in a format this app cannot read` : ''}`
    + `; library files ${n('libGot')} in${x.libTheirs !== undefined ? ` (of ${n('libTheirs')} usable)` : ''}, ${n('libServed')} out`;
}

/** Joins on Let someone in and starting copies moved (review of 2026-11-24, item 14), when there were any; '' when none. */
function copies(x: Partial<Record<NearbyCopyField, number>>): string {
  const n = (k: NearbyCopyField) => x[k] ?? 0;
  if (!n('granted') && x.copyWhole === undefined && !n('copyParts')) return '';
  const took = x.copyWhole !== undefined
    ? `; copies taken whole ${n('copyWhole')}${n('copyDocsCut') ? ` (${n('copyDocsCut')} cut during the documents)` : ''}, ${n('copyFilled')} passages filled, documents ${n('copyDocsKept')} kept, `
      + `${n('copyDocsMissing')} not given, ${n('copyDocsRefused')} refused${n('copyDocsUnreadable') ? `, ${n('copyDocsUnreadable')} in a format this app cannot read` : ''}`
    : '';
  const skipped = n('exchangeOlder') + n('exchangeNoPieces') + n('exchangeLeft');
  const why = skipped ? ` (not after: an older app ${n('exchangeOlder')}, own language not opened ${n('exchangeNoPieces')}, person left ${n('exchangeLeft')})` : '';
  return `; joins granted ${n('granted')}, the newest work after the copy ${n('exchanged')}${why}${took}${n('copyParts') ? `; copy parts given ${n('copyParts')}, refused ${n('copyNos')}` : ''}`;
}

/**
 * The profile ids that are our own accounts (`diag.our_accounts()`, ops.watch_ignored: the store
 * review account, Claude's test account), so a report marks their phones ("Who hit it",
 * docs/diagnostics.md). Empty on a database without the function.
 */
function ourAccounts(): Set<string> {
  try {
    return new Set(query<string[]>(`select coalesce(jsonb_agg(a), '[]') from diag.our_accounts() a`));
  } catch {
    return new Set();
  }
}

function report(orgText: string, langText: string): void {
  const { org, lang } = resolve(orgText, langText);
  const days = flag('days', '14')!;
  const install = flag('install') ?? '';
  const vars = { org: org.org_id, lang: lang.language_id!, since: `${Number(days)} days`, install };
  const health = { ...query<LanguageHealth>(`select diag.language_health(:'org', :'lang', ${REDUCER_VERSION})`, vars), linesVersion: LINES_VERSION };
  const members = query<Member[]>(`select coalesce(jsonb_agg(m), '[]') from diag.members(:'org', :'lang') m`, vars);
  const summary = query<Record<string, InstallSummary>>(`select diag.summary(:'org', :'lang', :'since'::interval, nullif(:'install', ''))`, vars);
  const rpc = query<RpcStat[]>(`select coalesce(jsonb_agg(r), '[]') from diag.rpc_stats() r`);
  const ours = ourAccounts();
  const found = [...signals(health, members, summary, rpc, { install: install || null, ours }), ...jobSignals(jobStats(`${Number(days)} days`))];
  if (asJson) {
    console.log(JSON.stringify({ org, language: lang, health, members, summary, rpc, signals: found }, null, 2));
    return;
  }
  const out: string[] = [];
  out.push(`# ${org.name} / ${lang.name}`, '', `org ${org.org_id} · language ${lang.language_id} · last ${days} days · reducer ${REDUCER_VERSION}`, '');
  out.push('## Signals', '');
  if (found.length === 0) out.push('Nothing stands out.');
  for (const f of found) out.push(`- **${f.level}**${f.install ? ` [${f.install}]` : ''} ${f.text}`);
  const snap = health.snapshots.find((x) => x.reducerVersion === REDUCER_VERSION);
  out.push('', '## Language stream', '',
    `- ${health.events.events} events (${health.events.events7d} in 7 days), last at ${health.events.lastEventAt ?? 'never'}`,
    `- snapshot for reducer ${REDUCER_VERSION}: ${snap ? `seq ${snap.seq}, ${snap.tail} behind, ${mb(snap.bytes)}, made ${snap.createdAt}, cut ${snap.units ?? '?'} rows` : 'none'}`,
    `- passage lines for LINES_VERSION ${LINES_VERSION}: ${health.lines?.[String(LINES_VERSION)] ? `seq ${health.lines[String(LINES_VERSION)]!.seq}, ${health.lines[String(LINES_VERSION)]!.passages} passages` : 'none'}; last projected ${health.projectedAt ?? 'never'}${health.projectedSeq ? ` (seq ${health.projectedSeq})` : ''}`,
    `- audio: ${health.blobs.count} files, ${mb(health.blobs.bytes)} (largest ${mb(health.blobs.maxBytes)})`,
    `- roles: ${Object.entries(health.roles).map(([r, n]) => `${r} ${n}`).join(', ') || 'none'}`);
  out.push('', '## Members', '', '| profile | roles | last event here | installs with diagnostics |', '|---|---|---|---|');
  for (const m of members) out.push(`| ${m.profile_id} | ${m.roles} | ${m.last_event_at ?? 'never'} | ${m.installs?.join(', ') ?? 'none'} |`);
  for (const [id, x] of Object.entries(summary)) out.push(...installLines(id, x, ours));
  if (rpc.length) {
    out.push('', '## Server RPCs (all orgs, since stats reset)', '', '| rpc | calls | mean ms | max ms | rows/call |', '|---|---|---|---|---|');
    for (const r of rpc) out.push(`| ${r.rpc} | ${r.calls} | ${r.mean_ms} | ${r.max_ms} | ${r.rows_per_call} |`);
  }
  console.log(out.join('\n'));
}

/** `diag.jobs()` over a window; empty on a database without the jobs migration. */
function jobStats(since: string): JobStat[] {
  try {
    return query<JobStat[]>(`select coalesce(jsonb_agg(j), '[]') from diag.jobs(:'since'::interval) j`, { since });
  } catch {
    return [];
  }
}

/** The server's own jobs: which ran, which stopped, which keep failing. */
function jobsReport(): void {
  const since = `${Number(flag('days', '2'))} days`;
  const job = flag('job');
  if (job) {
    console.log(JSON.stringify(query(`select coalesce(jsonb_agg(h), '[]') from diag.job_history(:'job', :'since'::interval) h`, { job, since }), null, 2));
    return;
  }
  const jobs = query<JobStat[]>(`select coalesce(jsonb_agg(j), '[]') from diag.jobs(:'since'::interval) j`, { since });
  const found = jobSignals(jobs);
  if (asJson) {
    console.log(JSON.stringify({ jobs, signals: found }, null, 2));
    return;
  }
  const out = [`# Server jobs, last ${since}`, '', '## Signals', ''];
  if (found.length === 0) out.push('Nothing stands out.');
  for (const f of found) out.push(`- **${f.level}** ${f.text}`);
  out.push('', '| job | every | runs | failed | partial | streak | last | last ok | p95 ms | totals |', '|---|---|---|---|---|---|---|---|---|---|');
  for (const j of jobs) {
    out.push(`| ${j.job}${j.stale ? ' (stale)' : ''} | ${j.every ?? '-'} | ${j.runs} | ${j.failures} | ${j.partials} | ${j.streak} | ${j.last_at ?? 'never'} ${j.last_outcome ?? ''}${j.last_error_class ? ` (${j.last_error_class})` : ''} | ${j.last_ok_at ?? '-'} | ${j.p95_ms ?? '-'} | ${JSON.stringify(j.totals ?? {})} |`);
  }
  console.log(out.join('\n'));
}

/** The phone or browser and the build it ran: "ios 26.0 · build 48 (2026.1030.1319) · OTA update 01a1827 (production)". */
function phoneLine(c: Record<string, string | undefined>): string {
  return [[c.os ?? '?', c.osVersion].filter(Boolean).join(' '), c.model, buildLabel(c)].filter(Boolean).join(' · ');
}

/** One install's section of a report: what it recorded, in the order support reads it. */
function installLines(install: string, x: InstallSummary & { roles?: string; languages?: Record<string, number> | null }, ours: ReadonlySet<string> = new Set()): string[] {
  const c = x.context;
  const who = notAPerson(x, ours);
  const out = ['', `## Install ${install}`, '',
    `profile ${x.profileId}${x.roles ? ` (${x.roles})` : ''} · ${phoneLine(c)} · last seen ${x.lastSeen}${who ? ` · not a person in the field: ${who}` : ''}`];
  if (x.languages) out.push(`- languages recorded: ${Object.entries(x.languages).map(([l, n]) => `${l} (${n})`).join(', ')}`);
  if (x.sync) {
    out.push(`- sync: ${x.sync.count} recorded, ${x.sync.okCount ?? '?'} reached the server: p50 ${s(x.sync.p50Ms)}, p95 ${s(x.sync.p95Ms)}; network ${s((x.sync.pullNetMs ?? 0) + (x.sync.pushNetMs ?? 0))} vs phone ${s(x.sync.applyMs)} (phone-bound ${x.sync.phoneBound ?? '?'}, link-bound ${x.sync.linkBound ?? '?'}); pushed ${x.sync.pushed ?? 0}, pulled ${x.sync.pulled ?? 0}; outcomes ${JSON.stringify(x.sync.outcomes ?? {})}${x.sync.repeats ? `, ${x.sync.repeats} repeats unrecorded` : ''}`);
    const rej = Object.entries(x.sync.rejectedBy ?? {}).filter(([, n]) => n);
    if (rej.length) out.push(`- rejected: ${rej.map(([k, n]) => `${k} ${n}`).join(', ')}`);
    if (x.sync.errorCodes) out.push(`- sync errors: ${Object.entries(x.sync.errorCodes).map(([k, n]) => `${k} ×${n}`).join(', ')}`);
  }
  if (x.orgSync) out.push(`- organization stream: ${x.orgSync.count} syncs, p95 ${s(x.orgSync.p95Ms)}, outcomes ${JSON.stringify(x.orgSync.outcomes ?? {})}${x.orgSync.errorCodes ? `, errors ${JSON.stringify(x.orgSync.errorCodes)}` : ''}`);
  const transfers: [string, Record<string, number | undefined>][] = [
    ...Object.entries(x.transfer ?? {}).map(([dir, t]) => [dir === 'down' ? 'downloads' : 'uploads', t] as [string, Record<string, number | undefined>]),
    ...Object.entries(x.otherTransfer ?? {}).map(([k, t]) => [k, t] as [string, Record<string, number | undefined>])
  ];
  for (const [what, t] of transfers) {
    const rate = throughput(t);
    const fails = Object.entries(t).filter(([k, n]) => k.startsWith('fail') && n).map(([k, n]) => `${k.slice(4)} ${n}`);
    out.push(`- ${what}: ${t.count} files, ${mb(t.bytes)}, ${rate ? `${(rate / 1024).toFixed(1)} KB/s` : '-'}; sign ${s(t.signMs)}, network ${s(t.fetchMs)}, verify ${s(t.verifyMs)}; slowest ${s(t.maxMs)}${fails.length ? `; failed: ${fails.join(', ')}` : ''}`);
  }
  if (x.load) out.push(`- open: ${x.load.count} opens, p50 ${s(x.load.p50Ms)}, p95 ${s(x.load.p95Ms)}, up to ${x.load.maxEvents ?? '?'} events, ${x.load.fromScratch ?? 0} with no checkpoint; read ${s(x.load.readMs)}, fold ${s(x.load.foldMs)}; folds by reason ${JSON.stringify(x.load.reasons ?? {})}`);
  if (x.checkpoints) out.push(`- checkpoints: ${x.checkpoints.count}, p95 ${s(x.checkpoints.p95Ms)}, up to ${x.checkpoints.maxKb ?? '?'} KB, ${x.checkpoints.slowPath ?? 0} the slow way`);
  for (const o of x.opens ?? []) out.push(`- first pull of ${o.streamId}${o.cold === 'yes' ? ' (cold)' : ''}${o.first ? ', a first download' : ''}: ${s(o.ms)}${o.waitMs ? ` (${s(o.waitMs)} of it with no connection)` : ''} over ${(o.sessions ?? 1) > 1 ? `${o.sessions} app sessions (${o.syncs ?? '?'} syncs in the last)` : `${o.syncs ?? '?'} syncs`}, snapshot ${s(o.snapshotMs)}, at ${o.at}`);
  if (x.device) {
    const d = x.device;
    out.push(`- phone: ${d.freeDiskMb ?? '?'} MB free of ${d.totalDiskMb ?? '?'}, audio cache ${d.blobCacheMb ?? '?'} MB, ${d.blobsWanted ?? '?'} files still wanted; ${d.streams ?? '?'} streams, ${d.localEvents ?? '?'} events, database ${d.dbMb ?? '?'} MB`);
    out.push(`- work waiting: ${d.uploadsWaiting ?? '?'} uploads (oldest ${d.oldestUnsentMin ?? '?'} min), ${d.journalPending ?? 0} takes mid-save, ${d.journalFailed ?? 0} not recovered, ${d.lostFiles ?? 0} files lost (${d.lostRecordings ?? 0} unsent recordings); diagnostics queued ${d.diagQueued ?? '?'}, dropped ${x.diagDropped ?? 0}`);
  }
  if (x.audio) {
    const { longestWait, ...counts } = x.audio;
    const lw = longestWait ? `; longest wait ${s(longestWait.ms)}: link ${s(longestWait.linkMs)}, copy ${s(longestWait.copyMs)}, load ${s(longestWait.loadMs)}, busy ${s(longestWait.busyMs)}${longestWait.streamed ? ', streamed' : ''}` : '';
    out.push(`- audio: ${Object.entries(counts).filter(([, n]) => n).map(([k, n]) => `${k} ${k.endsWith('Ms') ? s(n as number) : n}`).join(', ')}${lw}`);
  }
  for (const g of x.auth ?? []) out.push(`- auth ${g.op}${g.action ? `/${g.action}` : ''}: ${g.outcome}${g.code ? ` (${g.code})` : ''} ×${g.count}, last ${g.lastAt}${g.last ? ` ${JSON.stringify(g.last)}` : ''}`);
  if (x.nearby) {
    const n = x.nearby;
    const rt = n.roomTotals ?? {};
    out.push(`- share nearby: ${n.rooms?.length ?? 0} rooms (last ${n.lastAt ?? '?'}), stopped ${(n.rooms ?? []).map((r) => (r.mode === 'open' ? `${r.stop} (open)` : r.stop)).join(', ') || '-'}; heard ${rt.heard ?? 0}, echoed ${rt.echoed ?? 0}, bare adverts ${rt.alone ?? 0}, taps ${rt.taps ?? 0}/${rt.maybe ?? 0}, pipes failed ${rt.pipeFails ?? 0}, strangers ${rt.strangers ?? 0}`);
    const o = n.openTotals;
    if (o?.count) out.push(`- while open: ${o.count} runs, ${o.openMin ?? 0} min (off ${o.pauseMin ?? 0}, scanning ${o.scanMin ?? 0}, syncing ${o.syncMin ?? 0}); met anyone in ${o.met ?? 0}; ${o.done ?? 0} sessions finished, ${o.viaDirect ?? 0} over Wi-Fi Direct; events ${o.events ?? 0} in, ${o.sent ?? 0} out; files ${o.files ?? 0} in, ${o.served ?? 0} out${library(o)}; longest wait to meet ${s(o.maxMeetMs)}${spent(o)}${battery(o)}`);
    const w = n.openWaits;
    if (w?.count) {
      const held = (Object.keys(OPEN_WAIT_HELD) as (keyof typeof OPEN_WAIT_HELD)[]).filter((k) => w[k]).map((k) => `${k} ${s(w[k])}`);
      const rests = (Object.keys(OPEN_WAIT_RESTS) as (keyof typeof OPEN_WAIT_RESTS)[]).filter((k) => w[k]).map((k) => `${k} ${w[k]}`);
      out.push(`- while open, waited a minute or more with the app in front: ${w.count}, ${s(w.waitMs)} in all, longest ${s(w.maxWaitMs)}; held ${held.join(', ') || '-'}; rests ${rests.join(', ') || '-'}${w.why ? ` ${JSON.stringify(w.why)}` : ''}`);
    }
    if (n.refusals) out.push(`- turned away: ${Object.entries(n.refusals).map(([k, c]) => `${k} ×${c}`).join(', ')}`);
    if (n.deliver?.count) out.push(`- delivered teammates' work: ${n.deliver.count} times, ${n.deliver.events ?? 0} of ${n.deliver.sent ?? 0} events new, ${n.deliver.refused ?? 0} refused${n.deliver.stopped ? `, stopped early ${JSON.stringify(n.deliver.stopped)}` : ''}`);
    if (n.sessionTotals) out.push(`- nearby sessions: ${n.sessionTotals.count ?? 0}, ended ${JSON.stringify(n.ends ?? {})}, links ${JSON.stringify(n.links ?? {})}, fallbacks ${n.sessionTotals.fallbacks ?? 0}; events ${n.sessionTotals.events ?? 0} in, ${n.sessionTotals.sent ?? 0} out; files ${n.sessionTotals.files ?? 0} in, ${n.sessionTotals.served ?? 0} out, ${n.sessionTotals.fileFails ?? 0} failed${library(n.sessionTotals)}${copies(n.sessionTotals)}${spent(n.sessionTotals)}`);
    if (n.codes || n.blocked) out.push(`- nearby codes ${JSON.stringify(n.codes ?? {})}${n.blocked ? `, could not run ${JSON.stringify(n.blocked)}` : ''}`);
  }
  for (const e of x.expected ?? []) out.push(`- expected: ${e.count}× "${e.where}" ${e.name}${e.code ? ` (${e.code})` : ''}, last ${e.lastAt}`);
  for (const e of x.errors ?? []) out.push(`- error: ${e.count}× ${e.name}${e.code ? ` (${e.code})` : ''} at "${e.where}"${e.fatal ? `, ${e.fatal} crashed the app` : ''}, first ${e.firstAt ?? '?'}${e.firstUpdate ? ` on OTA update ${e.firstUpdate.slice(0, 7)}` : ''}, latest ${e.lastErrorId}`);
  return out;
}

interface OrgSummary {
  installs: Record<string, InstallSummary & { roles?: string; languages?: Record<string, number> | null }>;
  silent: { profileId: string; roles: string }[];
  /** Members heard from before, with nothing in the window (from 2026-12-04). */
  quiet?: { profileId: string; roles: string; lastSeen: string | null }[];
}

/** Every member's phones in an organization, whatever language they opened, and the members never heard from. */
function orgReport(orgText: string): void {
  const orgs = find(orgText).filter((f) => f.kind === 'org');
  const org = orgs.find((f) => f.org_id === orgText) ?? (orgs.length === 1 ? orgs[0] : undefined);
  if (!org) throw new Error(orgs.length ? `"${orgText}" matches several orgs:\n${orgs.map((o) => `  ${o.org_id}  ${o.name}`).join('\n')}` : `No org matches "${orgText}".`);
  const days = flag('days', '14')!;
  const summary = query<OrgSummary>(`select diag.org_summary(:'org', :'since'::interval)`, { org: org.org_id, since: `${Number(days)} days` });
  const ours = ourAccounts();
  const found = signals(null, [], summary.installs, [], { ours });
  if (asJson) {
    console.log(JSON.stringify({ org, summary, signals: found }, null, 2));
    return;
  }
  const out = [`# ${org.name}`, '', `org ${org.org_id} · last ${days} days · ${Object.keys(summary.installs).length} installs`, '', '## Signals', ''];
  if (found.length === 0) out.push('Nothing stands out.');
  for (const f of found) out.push(`- **${f.level}**${f.install ? ` [${f.install}]` : ''} ${f.text}`);
  for (const m of summary.silent) {
    if (!ours.has(m.profileId)) out.push(`- **watch** Member ${m.profileId} (${m.roles}) has never delivered diagnostics.`);
  }
  for (const m of summary.quiet ?? []) {
    if (!ours.has(m.profileId)) out.push(`- **info** Member ${m.profileId} (${m.roles}) delivered nothing in the window; the last delivery was ${m.lastSeen ?? '?'}: the phone has not reached the server since, or diagnostics went off.`);
  }
  for (const [install, x] of Object.entries(summary.installs)) out.push(...installLines(install, x, ours));
  console.log(out.join('\n'));
}

/**
 * How Share nearby and sharing while LangQuest is open went for an organization's teams, one
 * language each (`diag.nearby_summary`, docs/nearby-sync-plan.md 15.8): for improving the feature,
 * not for one person's report. Counts and codes only; nothing says who met whom.
 */
function nearbyReport(orgText: string): void {
  const orgs = find(orgText).filter((f) => f.kind === 'org');
  const org = orgs.find((f) => f.org_id === orgText) ?? (orgs.length === 1 ? orgs[0] : undefined);
  if (!org) throw new Error(orgs.length ? `"${orgText}" matches several orgs:\n${orgs.map((o) => `  ${o.org_id}  ${o.name}`).join('\n')}` : `No org matches "${orgText}".`);
  const days = flag('days', '14')!;
  const byLanguage = query<Record<string, NearbyTeam>>(`select diag.nearby_summary(:'org', :'since'::interval)`, { org: org.org_id, since: `${Number(days)} days` });
  if (asJson) {
    console.log(JSON.stringify({ org, languages: byLanguage }, null, 2));
    return;
  }
  const out = [`# ${org.name}: nearby sync`, '', `org ${org.org_id} · last ${days} days · ${Object.keys(byLanguage).length} languages with records`];
  for (const [languageId, x] of Object.entries(byLanguage)) {
    out.push('', `## ${languageId}`, '', `- ${x.installs} installs recorded nearby sync`);
    const quiet = x.rooms?.open;
    if (quiet) {
      out.push(`- while open: ${quiet.count} runs on ${quiet.installs} installs, ${quiet.openMin ?? 0} min (off ${quiet.pauseMin ?? 0}, scanning ${quiet.scanMin ?? 0}, syncing ${quiet.syncMin ?? 0}); heard anyone in ${quiet.heardAny}, met anyone in ${quiet.met}; median longest wait to meet ${s(quiet.p50MeetMs)}, longest ${s(quiet.maxMeetMs)}`,
        `  ${quiet.done ?? 0} sessions finished (${quiet.viaDirect ?? 0} over Wi-Fi Direct): events ${quiet.events ?? 0} in, ${quiet.sent ?? 0} out; files ${quiet.files ?? 0} in, ${quiet.served ?? 0} out, ${quiet.fileFails ?? 0} failed${library(quiet)}${spent(quiet)}${battery(quiet)}; stopped ${JSON.stringify(quiet.stops ?? {})}`);
    }
    const screen = x.rooms?.screen;
    if (screen) out.push(`- Share nearby: ${screen.count} rooms on ${screen.installs} installs; heard anyone in ${screen.heardAny}, met anyone in ${screen.met}; ${screen.greets ?? 0} greetings to note a teammate's day; median longest wait to meet ${s(screen.p50MeetMs)}${battery(screen)}; stopped ${JSON.stringify(screen.stops ?? {})}`);
    if (x.sessions) out.push(`- sessions with a record of their own (mode:end:bye:refusal): ${Object.entries(x.sessions).map(([k, c]) => `${k} ×${c}`).join(', ')}`);
    if (x.links) out.push(`- links: ${JSON.stringify(x.links)}`);
    if (x.codes || x.blocked) out.push(`- codes ${JSON.stringify(x.codes ?? {})}${x.blocked ? `, could not run ${JSON.stringify(x.blocked)}` : ''}`);
    if (x.deliver) out.push(`- delivered teammates' work: ${x.deliver.count} times from ${x.deliver.installs} installs, ${x.deliver.events ?? 0} of ${x.deliver.sent ?? 0} events new, ${x.deliver.refused ?? 0} refused`);
  }
  console.log(out.join('\n'));
}

type RoomGroup = Record<string, number | undefined> & { count: number; installs: number; heardAny: number; met: number; p50MeetMs?: number | null; stops?: Record<string, number> | null };

/** One language's team in `diag.nearby_summary`. */
interface NearbyTeam {
  installs: number;
  rooms?: { open?: RoomGroup; screen?: RoomGroup } | null;
  sessions?: Record<string, number> | null;
  links?: Record<string, number> | null;
  codes?: Record<string, number> | null;
  blocked?: Record<string, number> | null;
  deliver?: (Record<string, number | undefined> & { count: number; installs: number }) | null;
  lastAt?: string;
}

/** A test of Share nearby with several phones, between two moments (docs/nearby-stability-plan.md, section 3). */
function roomTestReport(orgText: string, fromText: string, toText: string): void {
  const [from, to] = [fromText, toText].map((x) => Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(x) ? x : `${x}Z`)) as [number, number];
  if (!(from < to)) throw new Error('room-test needs two moments, the first earlier: 2026-12-24T02:10 2026-12-24T03:10 (UTC)');
  const orgs = find(orgText).filter((f) => f.kind === 'org');
  const org = orgs.find((f) => f.org_id === orgText) ?? (orgs.length === 1 ? orgs[0] : undefined);
  if (!org) throw new Error(orgs.length ? `"${orgText}" matches several orgs:\n${orgs.map((o) => `  ${o.org_id}  ${o.name}`).join('\n')}` : `No org matches "${orgText}".`);
  // `diag.timeline` gives a phone's newest records of any kind: only as far back as the test, so a page holds it.
  const since = `${Math.ceil((Date.now() - from) / 60_000)} minutes`;
  const installs = Object.keys(query<OrgSummary>(`select diag.org_summary(:'org', :'since'::interval)`, { org: org.org_id, since }).installs ?? {});
  const phones = installs.map((install): RoomPhoneRecords => {
    const context = query<Record<string, string> | null>(`select i.context from diag.installs i where i.install_id = :'install'`, { install });
    const rows = query<{ at: string; kind: string; n: Record<string, number> | null; t: Record<string, string> | null }[]>(
      `select coalesce(jsonb_agg(x), '[]') from diag.timeline(:'install', :'since'::interval, 2000) x`, { install, since });
    if (rows.length >= 2000 && Date.parse(rows.at(-1)!.at) > from) console.error(`(${install}: only its newest 2000 records, back to ${rows.at(-1)!.at})`);
    return { install, label: `${install.slice(0, 6)} ${phoneLine(context ?? {})}`, records: rows.filter((r) => r.kind === 'nearby') };
  });
  const score = roomScore(phones, from, to);
  console.log(asJson ? JSON.stringify(score, null, 2) : [`# ${org.name}: ${fromText} to ${toText}`, '', ...roomScoreLines(score)].join('\n'));
}

/** One account's phones, whatever organization: someone in none yet, or waiting on a join request. */
function personReport(profileId: string): void {
  const days = flag('days', '14')!;
  const installs = query<Record<string, InstallSummary & { orgs?: string[] | null }>>(`select diag.person(:'p', :'since'::interval)`, { p: profileId, since: `${Number(days)} days` });
  const withProfile = Object.fromEntries(Object.entries(installs).map(([k, v]) => [k, { ...v, profileId }]));
  const found = signals(null, [], withProfile, []);
  // Someone from v2: where each of their projects stands, as Welcome back sees it (LAN-250).
  const v2 = query<V2Project[]>(`select coalesce(jsonb_agg(v), '[]') from diag.v2_person(:'p') v`, { p: profileId });
  if (asJson) {
    console.log(JSON.stringify({ profileId, installs, signals: found, v2 }, null, 2));
    return;
  }
  const out = [`# Profile ${profileId}`, '', `last ${days} days · ${Object.keys(installs).length} installs`, '', '## Signals', ''];
  if (Object.keys(installs).length === 0) out.push('No install has delivered diagnostics for this account.');
  else if (found.length === 0) out.push('Nothing stands out.');
  for (const f of found) out.push(`- **${f.level}**${f.install ? ` [${f.install}]` : ''} ${f.text}`);
  for (const [install, x] of Object.entries(withProfile)) out.push(...installLines(install, { ...x, languages: null }), ...(x.orgs?.length ? [`- organizations: ${x.orgs.join(', ')}`] : []));
  if (v2.length) {
    out.push('', `## LangQuest v2 projects (noted at sign-up ${v2[0]!.arrived_at})`, '', '| project | stands | org | confirmed | last transfer |', '|---|---|---|---|---|');
    for (const p of v2) out.push(`| ${p.project_id} | ${V2_STATES[p.state] ?? p.state} | ${p.org_id ?? ''} | ${p.confirmed_at ?? 'no'} | ${p.last_pass_at ? `${p.last_pass_state} ${p.last_pass_at}` : 'never'} |`);
  }
  console.log(out.join('\n'));
}

interface V2Project {
  project_id: string; state: string; org_id: string | null; language_id: string | null; confirmed_at: string | null;
  last_pass_at: string | null; last_pass_state: string | null; arrived_at: string;
}

/** diag.v2_person's states, as support reads them; all but `here` show on Welcome back as on its way, or not at all. */
const V2_STATES: Record<string, string> = {
  not_on_board: 'not on the transfer board: place and transfer it there',
  not_coming_over: 'Not coming over (not shown to them)',
  unconfirmed: 'on the board, not transferred: press Transfer',
  not_transferred: 'confirmed, waiting for its first transfer',
  not_projected: 'transferred, language not projected yet',
  not_member: 'here, but they are not a member (not shown to them)',
  here: 'here'
};

interface Feedback {
  id: string; created_at: string; kind: 'bug' | 'idea'; body: string; status: string; install_id: string;
  context: Record<string, string>; has_screenshot: boolean; shared_name: string | null; shared_email: string | null;
  voice_format: 'm4a' | 'wav' | null; voice_ms: number | null; has_picture?: boolean;
}

/**
 * Feedback from help mode, newest first; `--shot <id>`, `--picture <id>` and `--voice <id>` save one report's
 * screenshot, chosen picture (LAN-198) or voice note beside you.
 */
function feedbackReport(): void {
  const voice = flag('voice');
  if (voice) {
    const row = query<{ b64: string | null; format: string | null } | null>(
      `select jsonb_build_object('b64', encode(diag.feedback_voice(:'id'::uuid), 'base64'), 'format', (select f.voice_format from diag.feedback('3650 days') f where f.id = :'id'::uuid))`, { id: voice });
    if (!row?.b64) throw new Error(`Feedback ${voice} has no voice note.`);
    const file = `feedback-${voice}.${row.format ?? 'm4a'}`;
    writeFileSync(file, Buffer.from(row.b64.replace(/\s+/g, ''), 'base64'));
    console.log(`saved ${file}`);
    return;
  }
  const picture = flag('picture');
  const shot = picture ?? flag('shot');
  if (shot) {
    const b64 = query<string | null>(`select to_jsonb(encode(diag.feedback_${picture ? 'picture' : 'screenshot'}(:'id'::uuid), 'base64'))`, { id: shot });
    if (!b64) throw new Error(`Feedback ${shot} has no ${picture ? 'picture' : 'screenshot'}.`);
    const file = `feedback-${shot}${picture ? '-picture' : ''}.jpg`;
    writeFileSync(file, Buffer.from(b64.replace(/\s+/g, ''), 'base64'));
    console.log(`saved ${file}`);
    return;
  }
  const rows = query<Feedback[]>(`select coalesce(jsonb_agg(f), '[]') from diag.feedback(:'since'::interval, nullif(:'install', '')) f`,
    { since: `${Number(flag('days', '30'))} days`, install: flag('install', '')! });
  if (asJson) {
    console.log(JSON.stringify(rows, null, 2));
    return;
  }
  if (rows.length === 0) console.log('No feedback in that time.');
  for (const f of rows) {
    const c = f.context;
    const who = f.shared_name || f.shared_email ? ` · ${[f.shared_name, f.shared_email].filter(Boolean).join(' · ')}` : '';
    console.log([
      `## ${f.kind === 'bug' ? 'Problem' : 'Idea'} · ${f.created_at} · ${f.status}${who}`,
      [`id ${f.id}`, `install ${f.install_id}`, c.screen, phoneLine(c), c.uiLanguage, f.has_screenshot ? `screenshot: --shot ${f.id}` : undefined,
        f.has_picture ? `picture: --picture ${f.id}` : undefined,
        f.voice_format ? `voice note ${Math.round((f.voice_ms ?? 0) / 1000)} s: --voice ${f.id}` : undefined]
        .filter(Boolean).join(' · '),
      '',
      f.body || '(said in the voice note)',
      '',
      `diagnostics: npm run diag -- timeline ${f.install_id} --days 2`,
      ''
    ].join('\n'));
  }
}

function main(): void {
  switch (command) {
    case 'find':
      console.table(find(rest.join(' ')));
      return;
    case 'report':
      if (rest.length < 2) throw new Error('usage: npm run diag -- report <org> <language> [--days 14] [--install <id>] [--json]');
      report(rest[0]!, rest[1]!);
      return;
    case 'org':
      if (rest.length < 1) throw new Error('usage: npm run diag -- org <org> [--days 14] [--json]');
      orgReport(rest.join(' '));
      return;
    case 'nearby':
      if (rest.length < 1) throw new Error('usage: npm run diag -- nearby <org> [--days 14] [--json]');
      nearbyReport(rest.join(' '));
      return;
    case 'room-test':
      if (rest.length < 3) throw new Error('usage: npm run diag -- room-test <org> <from> <to> [--json]');
      roomTestReport(rest[0]!, rest[1]!, rest[2]!);
      return;
    case 'person':
      if (rest.length < 1) throw new Error('usage: npm run diag -- person <profileId> [--days 14] [--json]');
      personReport(rest[0]!);
      return;
    case 'jobs':
      jobsReport();
      return;
    case 'inbox': {
      if (rest.length < 1) throw new Error('usage: npm run diag -- inbox <org>');
      const orgs = find(rest.join(' ')).filter((f) => f.kind === 'org');
      const org = orgs.find((f) => f.org_id === rest[0]) ?? (orgs.length === 1 ? orgs[0] : undefined);
      if (!org) throw new Error(`"${rest.join(' ')}" matches ${orgs.length ? 'several orgs' : 'no org'}.`);
      console.log(JSON.stringify(query(`select diag.inbox_health(:'org')`, { org: org.org_id }), null, 2));
      return;
    }
    case 'v2':
      console.log(JSON.stringify(query(`select coalesce(jsonb_agg(v), '[]') from diag.v2_import_status() v`), null, 2));
      return;
    case 'error':
      console.log(JSON.stringify(query(`select diag.error(:'id')`, { id: rest[0] ?? '' }), null, 2));
      return;
    case 'timeline': {
      const limit = Math.min(2000, Number(flag('limit', '500')));
      const vars = { install: rest[0] ?? '', since: `${Number(flag('days', '2'))} days`, limit: String(limit) };
      // Which phone and build first; each record also names the update it was made under.
      const phone = asJson ? null
        : query<{ context: Record<string, string>; lastSeen: string; profileId: string | null } | null>(`select jsonb_build_object('context', i.context, 'lastSeen', i.last_seen, 'profileId', i.profile_id) from diag.installs i where i.install_id = :'install'`, vars);
      // The account names the next step for someone in no organization: `person <profileId>`.
      if (phone) console.log(`# Install ${vars.install} · ${phoneLine(phone.context)} · last seen ${phone.lastSeen}${phone.profileId ? ` · profile ${phone.profileId}` : ''}\n`);
      const rows = query<unknown[]>(`select coalesce(jsonb_agg(x), '[]') from diag.timeline(:'install', :'since'::interval, :'limit'::int) x`, vars);
      console.log(JSON.stringify(rows, null, 2));
      // The newest come first: a full page means older records in the window were left out.
      if (rows.length >= limit) console.error(`(the newest ${limit} records only: narrow --days or raise --limit, up to 2000)`);
      return;
    }
    case 'feedback':
      feedbackReport();
      return;
    default:
      console.log('usage: npm run diag -- find <text> | report <org> <language> | org <org> | nearby <org> | room-test <org> <from> <to> | person <profileId> | jobs | inbox <org> | v2 | error <id> | timeline <installId> | feedback');
  }
}

try {
  main();
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}
