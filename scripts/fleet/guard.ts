/**
 * The nightly fleet's guard (docs/fleet-simulation.md, The nightly guard): runs the guarded
 * scenarios and holds their counts to `scripts/fleet/expected.json`.
 *
 *   npm run fleet:guard                    run them and compare
 *   npm run fleet:guard -- --update        write what they count now as expected
 *   npm run fleet:guard -- --json=out.json also write every report
 *
 * What must always hold is held exactly: every phone agrees with the server, nothing is lost,
 * no errors, every event appended reached the server. What a run costs (syncs, pulls,
 * megabytes, refolds, work lists) may move a little with any change to the sync code: a count
 * fails when it moves more than BAND from what is expected, in either direction. A change that
 * moves one on purpose updates the file in the same pull request, so the change in cost is
 * read in review. Counts are simulated, never CPU or real time, so they are the same on any
 * machine for a seed.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { FleetReport } from '@langquest-next/sync/src/testing';
import { SCENARIOS } from './scenarios';

/** The runs held, each a scenario at its defaults. */
const GUARDED = ['normalDay', 'membership', 'orgWeek', 'nearbyCarry'] as const;

/**
 * What a run's own findings must count as none. `nearbyCarry`: one phone takes the team's work to town, so nothing
 * the team made may be missing from the server after it, nor stay nearby once everyone has synced (PLAN.md invariant 1).
 */
const NONE_OF: Partial<Record<(typeof GUARDED)[number], readonly string[]>> = {
  nearbyCarry: ['eventsMissingFromServer', 'filesMissingFromServer', 'nearbyRowsAfter']
};

/** How far a cost may move from what is expected: this share of it, or at least `floor`. */
const BAND = { share: 0.1, floor: 3 };

const EXPECTED = fileURLToPath(new URL('./expected.json', import.meta.url));

type Counts = Record<string, number | string | boolean>;

/** What must hold exactly. */
function invariants(name: (typeof GUARDED)[number], r: FleetReport, findings: Record<string, unknown>): Counts {
  return {
    // A finding that is gone or renamed is no number: it fails as missing, never passes as none.
    ...Object.fromEntries((NONE_OF[name] ?? []).map((k) => [k, typeof findings[k] === 'number' ? findings[k] : 'missing'])),
    agree: r.agreement?.agree ?? false,
    errors: r.errors.length,
    syncErrors: r.phones.syncErrors,
    eventsNotOnServer: r.audio ? 0 : r.events.appended - r.events.onServer,
    audioLost: r.audio?.lost ?? 0
  };
}

/** What a run costs and does: held within the band. */
function costs(r: FleetReport): Record<string, number> {
  const p = r.phones;
  const out: Record<string, number> = {
    eventsOnServer: r.events.onServer,
    appendCalls: r.server.appendCalls,
    pullCalls: r.server.pullCalls,
    snapshotPieces: r.server.snapshotChunkCalls,
    snapshotsTaken: r.server.snapshotsTaken,
    orgEvents: r.org.events,
    orgSyncs: r.org.syncs,
    notMemberReads: r.org.notMemberReads,
    syncs: p.syncs,
    offlineSyncs: p.offlineSyncs,
    refolds: p.refolds,
    pulled: p.pulled,
    kbDown: Math.round(p.mbDown * 1000),
    pushedDuplicates: p.pushedDuplicates,
    maxPending: p.maxPending,
    workLists: p.workLists,
    offlineCounts: p.offlineCounts,
    opens: p.opens,
    propagationP95Minutes: Math.round(p.propagationMinutes.p95),
    pushDelayP95Minutes: Math.round(p.pushDelayMinutes.p95)
  };
  for (const [why, n] of Object.entries(p.refused)) out[`refused: ${why}`] = n;
  for (const [outcome, n] of Object.entries(p.snapshotOutcomes)) out[`snapshot: ${outcome}`] = n;
  if (r.audio) {
    const a = r.audio;
    Object.assign(out, {
      audioUploads: a.uploads, audioDownloads: a.downloads, audioDownloadsNoRoom: a.downloadsNoRoom,
      audioEvicted: a.evicted, audioRedownloads: a.redownloads, audioInvalidated: a.invalidated
    });
  }
  if (r.nearby) {
    const n = r.nearby;
    Object.assign(out, {
      nearbyPairings: n.pairings, nearbyEventsSent: n.eventsSent, nearbyEventsTaken: n.eventsTaken, nearbyRefused: n.refused, nearbyOverBudget: n.overBudget,
      nearbyFilesGot: n.filesGot, nearbyKbBluetooth: Math.round(n.mbBluetooth * 1000), nearbyKbWifi: Math.round(n.mbWifi * 1000),
      nearbyPropagationP95Minutes: Math.round(n.propagationMinutes.p95)
    });
    for (const [how, times] of Object.entries(n.ended)) out[`nearby ended: ${how}`] = times;
  }
  return out;
}

interface Expected {
  /** When and by what the counts were last written. */
  note: string;
  runs: Record<string, { invariants: Counts; costs: Record<string, number> }>;
}

const args = process.argv.slice(2);
const update = args.includes('--update');
const jsonOut = args.find((a) => a.startsWith('--json='))?.slice('--json='.length);

const runs: Expected['runs'] = {};
const reports: Record<string, unknown> = {};
for (const name of GUARDED) {
  const scenario = SCENARIOS[name]!;
  const started = performance.now();
  const { report, findings } = await scenario.run({ ...scenario.defaults });
  console.log(`${name}: ${Math.round((performance.now() - started) / 1000)} s`);
  runs[name] = { invariants: invariants(name, report, findings), costs: costs(report) };
  reports[name] = { knobs: scenario.defaults, findings, report };
}
if (jsonOut) writeFileSync(jsonOut, JSON.stringify(reports, null, 2));

if (update) {
  const expected: Expected = { note: 'Written by `npm run fleet:guard -- --update`. Counts are simulated: the same on any machine for these seeds.', runs };
  writeFileSync(EXPECTED, JSON.stringify(expected, null, 2) + '\n');
  console.log(`Wrote ${EXPECTED}`);
  process.exit(0);
}

const expected = JSON.parse(readFileSync(EXPECTED, 'utf8')) as Expected;
const failures: string[] = [];
for (const name of GUARDED) {
  const want = expected.runs[name];
  const got = runs[name]!;
  if (!want) { failures.push(`${name}: not in expected.json (run with --update)`); continue; }
  for (const [key, value] of Object.entries(got.invariants)) {
    const should = key === 'agree' ? true : 0;
    if (value !== should) failures.push(`${name}: ${key} is ${value}, must be ${should}`);
  }
  for (const key of new Set([...Object.keys(want.costs), ...Object.keys(got.costs)])) {
    const was = want.costs[key] ?? 0;
    const now = got.costs[key] ?? 0;
    const band = Math.max(BAND.floor, Math.abs(was) * BAND.share);
    if (Math.abs(now - was) > band) failures.push(`${name}: ${key} ${was} -> ${now} (${now > was ? '+' : ''}${was === 0 ? 'new' : `${Math.round(((now - was) / was) * 100)}%`})`);
  }
}
if (failures.length === 0) {
  console.log(`Every guarded run holds: ${GUARDED.join(', ')}.`);
  process.exit(0);
}
console.log(`\nThe fleet moved outside what scripts/fleet/expected.json holds:\n  ${failures.join('\n  ')}`);
console.log('\nIf a change meant this, run `npm run fleet:guard -- --update` and commit expected.json with it; say why in the pull request.');
process.exit(1);
