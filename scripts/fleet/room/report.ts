import type { RoomResult } from './world';

/** What a run of rooms says, in lines for a terminal. */

const min = (ms: number) => (ms / 60_000).toFixed(1);
const at = (xs: readonly number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))] ?? 0;
};

export function linesOf(r: RoomResult): string[] {
  return [
    `seed ${r.seed}: ${r.complete ? `everyone has everything after ${min(r.ms)} min` : `NOT FINISHED after ${min(r.ms)} min`} (${r.realMs} ms real)`,
    ...r.phones.map((p) => `  ${p.id.padEnd(9)} ${p.completeMs === null ? 'never whole' : `whole at ${min(p.completeMs)}`} (least ${min(p.boundMs)}); got ${p.filesGot} files ${p.recordingsGot} recordings ${p.docsGot} documents, ${Math.round(p.bytesGot / 1e6)} MB; `
      + `waited ${min(p.waitingMs)}, longest ${min(p.longestWaitMs)} (said up to date ${min(p.saidUpToDateMs)}, busy ${min(p.saidBusyMs)}, nothing ${min(p.saidNothingMs)}); `
      + `${p.busyHeard} busy, ${p.cardTaps + p.connectTaps} taps, ${p.restarts} restarts; ${JSON.stringify(p.sessions)}`),
    `  air ${JSON.stringify(r.air)}`,
    ...r.errors.slice(0, 5).map((e) => `  ERROR ${e}`)
  ];
}

/** Over many seeds: the middle and the worst. */
export function summaryOf(rs: readonly RoomResult[]): string[] {
  const done = rs.filter((r) => r.complete);
  const phones = rs.flatMap((r) => r.phones);
  const p = (xs: readonly number[]) => `p50 ${min(at(xs, 0.5))}, p90 ${min(at(xs, 0.9))}, worst ${min(Math.max(...xs))}`;
  const least = rs.map((r) => Math.max(...r.phones.map((x) => x.boundMs)));
  return [
    `${rs.length} rooms of ${rs[0]!.phones.length}: ${done.length} finished${done.length < rs.length ? `, ${rs.length - done.length} DID NOT` : ''}; errors ${rs.reduce((n, r) => n + r.errors.length, 0)}`,
    `  everyone whole, min       ${p(rs.map((r) => r.ms))} (least possible ${min(at(least, 0.5))})`,
    `  a phone's longest wait    ${p(phones.map((x) => x.longestWaitMs))}`,
    `  waited over 5 min         ${Math.round((100 * phones.filter((x) => x.longestWaitMs > 300_000).length) / phones.length)}% of phones`,
    `  "Up to date" untrue, min  ${p(phones.map((x) => x.saidUpToDateMs))}`,
    `  busy answers a room       p50 ${at(rs.map((r) => r.phones.reduce((n, x) => n + x.busyHeard, 0)), 0.5)}, worst ${Math.max(...rs.map((r) => r.phones.reduce((n, x) => n + x.busyHeard, 0)))}`,
    `  taps, restarts a room     ${at(rs.map((r) => r.phones.reduce((n, x) => n + x.cardTaps + x.connectTaps, 0)), 0.5)}, ${at(rs.map((r) => r.phones.reduce((n, x) => n + x.restarts, 0)), 0.5)}; iPhone join questions ${at(rs.map((r) => r.air.joinsAsked), 0.5)}`
  ];
}
